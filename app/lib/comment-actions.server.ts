import { data } from "react-router";
import { z } from "zod";
import { resolveCountry } from "~/lib/country.server";
import { checkPppAccess } from "~/lib/ppp";
import { getCurrentUserId } from "~/lib/session";
import { parseFormData } from "~/lib/validation";
import {
  CommentError,
  createComment,
  deleteComment,
  editComment,
  getCommentAccess,
} from "~/services/commentService";
import type { getCourseBySlug } from "~/services/courseService";
import { isUserEnrolled } from "~/services/enrollmentService";
import { getLessonById } from "~/services/lessonService";
import { getModuleById } from "~/services/moduleService";
import { findPurchase } from "~/services/purchaseService";

const commentSchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("comment-create"),
    body: z.string(),
    parentId: z.coerce.number().int().optional(),
  }),
  z.object({
    intent: z.literal("comment-edit"),
    body: z.string(),
    commentId: z.coerce.number().int(),
  }),
  z.object({
    intent: z.literal("comment-delete"),
    commentId: z.coerce.number().int(),
  }),
]);

// Every rule is enforced here, not just hidden in the page
export async function handleCommentIntent(
  request: Request,
  formData: FormData,
  course: NonNullable<ReturnType<typeof getCourseBySlug>>,
  lessonId: number
) {
  const fail = (error: string, status: number) => data({ error }, { status });

  const userId = await getCurrentUserId(request);
  const lesson = getLessonById(lessonId);
  const mod = lesson && getModuleById(lesson.moduleId);
  if (!mod || mod.courseId !== course.id) {
    return fail("Lesson not found in this course.", 404);
  }

  if (!userId) {
    return fail("You've been signed out. Sign in to continue.", 401);
  }

  const access = getCommentAccess(userId, course.id);
  if (!access) {
    return fail("You don't have access to this discussion.", 403);
  }

  if (isUserEnrolled(userId, course.id)) {
    const purchase = findPurchase(userId, course.id);
    const { blocked } = checkPppAccess(
      course.price,
      course.pppEnabled,
      purchase?.country ?? null,
      await resolveCountry(request)
    );
    if (blocked) {
      return fail("This course isn't available from your location.", 403);
    }
  }

  const parsed = parseFormData(formData, commentSchema);
  if (!parsed.success) {
    return fail("Invalid comment request.", 400);
  }

  const input = parsed.data;
  try {
    if (input.intent === "comment-create") {
      createComment(userId, lessonId, input.body, input.parentId ?? null);
    } else if (input.intent === "comment-edit") {
      editComment(userId, lessonId, input.commentId, input.body);
    } else {
      deleteComment(userId, lessonId, input.commentId, access.canModerate);
    }
  } catch (error) {
    if (error instanceof CommentError) {
      return fail(error.message, error.status);
    }
    throw error;
  }
  return { success: true };
}
