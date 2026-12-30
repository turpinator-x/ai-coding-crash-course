import { asc, eq } from "drizzle-orm";
import { db } from "~/db";
import { MAX_COMMENT_LENGTH } from "~/lib/comments";
import { courses, lessonComments, users, UserRole } from "~/db/schema";
import { isUserEnrolled } from "~/services/enrollmentService";

// ─── Comment Service ───
// Lesson discussions, threaded one level deep.
// Uses positional parameters (project convention).

export class CommentError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404
  ) {
    super(message);
  }
}

/**
 * What a user may do in a course's discussions. Null means no access at all.
 * PPP blocking depends on the request, so callers check it separately.
 */
export function getCommentAccess(userId: number, courseId: number) {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  const course = db
    .select()
    .from(courses)
    .where(eq(courses.id, courseId))
    .get();
  if (!user || !course) return null;

  const canModerate =
    user.role === UserRole.Admin || course.instructorId === userId;
  if (!canModerate && !isUserEnrolled(userId, courseId)) return null;

  return { canModerate };
}

export type CommentView = {
  id: number;
  createdAt: string;
  edited: boolean;
  /** Null for a deleted placeholder, so nothing about it reaches the client. */
  content: {
    body: string;
    authorId: number;
    authorName: string;
    authorAvatarUrl: string | null;
    badge: "Instructor" | "Admin" | null;
  } | null;
};

export type CommentThread = CommentView & { replies: CommentView[] };

/** Newest threads first; replies within a thread oldest first. */
export function getCommentThreads(lessonId: number, instructorId: number) {
  const rows = db
    .select({
      comment: lessonComments,
      authorName: users.name,
      authorAvatarUrl: users.avatarUrl,
      authorRole: users.role,
    })
    .from(lessonComments)
    .innerJoin(users, eq(lessonComments.userId, users.id))
    .where(eq(lessonComments.lessonId, lessonId))
    .orderBy(asc(lessonComments.id))
    .all();

  const threads = new Map<number, CommentThread>();
  // A parent is always created before its replies, so one pass is enough
  for (const { comment, ...author } of rows) {
    const view: CommentView = {
      id: comment.id,
      createdAt: comment.createdAt,
      edited: comment.editedAt !== null,
      content: comment.deletedAt
        ? null
        : {
            body: comment.body,
            authorId: comment.userId,
            authorName: author.authorName,
            authorAvatarUrl: author.authorAvatarUrl,
            badge:
              comment.userId === instructorId
                ? "Instructor"
                : author.authorRole === UserRole.Admin
                  ? "Admin"
                  : null,
          },
    };
    if (comment.parentId === null) {
      threads.set(comment.id, { ...view, replies: [] });
    } else {
      threads.get(comment.parentId)?.replies.push(view);
    }
  }
  return [...threads.values()].reverse();
}

function cleanBody(body: string) {
  // Forms submit line breaks as \r\n, which would count twice against the limit
  const cleaned = body.replace(/\r\n/g, "\n").trim();
  if (!cleaned) {
    throw new CommentError("Write something first.", 400);
  }
  if (cleaned.length > MAX_COMMENT_LENGTH) {
    throw new CommentError(
      `Comments are limited to ${MAX_COMMENT_LENGTH} characters.`,
      400
    );
  }
  return cleaned;
}

function findComment(lessonId: number, commentId: number) {
  const comment = db
    .select()
    .from(lessonComments)
    .where(eq(lessonComments.id, commentId))
    .get();
  if (!comment || comment.lessonId !== lessonId) {
    throw new CommentError("Comment not found.", 404);
  }
  return comment;
}

/** The caller must have checked getCommentAccess for the lesson's course. */
export function createComment(
  userId: number,
  lessonId: number,
  body: string,
  parentId: number | null
) {
  if (parentId !== null && findComment(lessonId, parentId).parentId !== null) {
    throw new CommentError("You can't reply to a reply.", 400);
  }
  return db
    .insert(lessonComments)
    .values({ userId, lessonId, parentId, body: cleanBody(body) })
    .returning()
    .get();
}

export function editComment(
  userId: number,
  lessonId: number,
  commentId: number,
  body: string
) {
  const comment = findComment(lessonId, commentId);
  if (comment.deletedAt) {
    throw new CommentError("Comment not found.", 404);
  }
  if (comment.userId !== userId) {
    throw new CommentError("You can only edit your own comments.", 403);
  }
  return db
    .update(lessonComments)
    .set({ body: cleanBody(body), editedAt: new Date().toISOString() })
    .where(eq(lessonComments.id, commentId))
    .returning()
    .get();
}

function hasReplies(commentId: number) {
  return !!db
    .select({ id: lessonComments.id })
    .from(lessonComments)
    .where(eq(lessonComments.parentId, commentId))
    .get();
}

function removeComment(commentId: number) {
  db.delete(lessonComments).where(eq(lessonComments.id, commentId)).run();
}

export function deleteComment(
  userId: number,
  lessonId: number,
  commentId: number,
  canModerate: boolean
) {
  const comment = findComment(lessonId, commentId);
  if (comment.deletedAt) {
    throw new CommentError("Comment not found.", 404);
  }
  if (comment.userId !== userId && !canModerate) {
    throw new CommentError("You can only delete your own comments.", 403);
  }

  if (hasReplies(commentId)) {
    // Keep a placeholder for the replies, without the deleted text
    db.update(lessonComments)
      .set({ body: "", deletedAt: new Date().toISOString() })
      .where(eq(lessonComments.id, commentId))
      .run();
    return;
  }

  removeComment(commentId);

  // That may have been the last reply holding up a placeholder
  if (comment.parentId !== null) {
    const parent = findComment(lessonId, comment.parentId);
    if (parent.deletedAt && !hasReplies(parent.id)) {
      removeComment(parent.id);
    }
  }
}
