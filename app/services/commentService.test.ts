import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;
let lessonId: number;
let otherLessonId: number;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import {
  createComment,
  deleteComment,
  editComment,
  getCommentAccess,
  getCommentThreads,
} from "./commentService";
import { enrollUser } from "./enrollmentService";
import { deleteModule } from "./moduleService";
import { MAX_COMMENT_LENGTH } from "~/lib/comments";

function addUser(name: string, role = schema.UserRole.Student) {
  return testDb
    .insert(schema.users)
    .values({ name, email: `${name}@example.com`, role })
    .returning()
    .get();
}

const threads = () => getCommentThreads(lessonId, base.instructor.id);
const post = (userId: number, body: string, parentId: number | null = null) =>
  createComment(userId, lessonId, body, parentId);

describe("commentService", () => {
  let moduleId: number;

  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
    moduleId = testDb
      .insert(schema.modules)
      .values({ courseId: base.course.id, title: "Module", position: 1 })
      .returning()
      .get().id;
    [lessonId, otherLessonId] = [1, 2].map(
      (position) =>
        testDb
          .insert(schema.lessons)
          .values({ moduleId, title: `Lesson ${position}`, position })
          .returning()
          .get().id
    );
  });

  describe("getCommentAccess", () => {
    it("denies a student who isn't enrolled", () => {
      expect(getCommentAccess(base.user.id, base.course.id)).toBeNull();
    });

    it("lets an enrolled student take part without moderating", () => {
      enrollUser(base.user.id, base.course.id, false, false);
      expect(getCommentAccess(base.user.id, base.course.id)).toEqual({
        canModerate: false,
      });
    });

    it("lets the course instructor and admins moderate", () => {
      const admin = addUser("admin", schema.UserRole.Admin);
      for (const id of [base.instructor.id, admin.id]) {
        expect(getCommentAccess(id, base.course.id)).toEqual({
          canModerate: true,
        });
      }
    });

    it("denies an instructor of some other course", () => {
      const other = addUser("other", schema.UserRole.Instructor);
      expect(getCommentAccess(other.id, base.course.id)).toBeNull();
    });
  });

  it("orders threads newest first and replies oldest first", () => {
    const first = post(base.user.id, "first");
    post(base.user.id, "second");
    post(base.instructor.id, "reply one", first.id);
    post(base.user.id, "reply two", first.id);

    expect(threads().map((t) => t.content?.body)).toEqual(["second", "first"]);
    expect(threads()[1].replies.map((r) => r.content?.body)).toEqual([
      "reply one",
      "reply two",
    ]);
    expect(threads()[1].replies[0].content?.badge).toBe("Instructor");
    expect(threads()[1].content?.badge).toBeNull();
  });

  it("trims the body and counts a CRLF line break as one character", () => {
    const body = "a\r\n".repeat(MAX_COMMENT_LENGTH / 2);
    expect(post(base.user.id, `  ${body}  `).body).not.toContain("\r");
  });

  it.each(["   ", "x".repeat(MAX_COMMENT_LENGTH + 1)])(
    "rejects an empty or oversized body",
    (body) => {
      expect(() => post(base.user.id, body)).toThrow();
      expect(threads()).toEqual([]);
    }
  );

  it("rejects a reply to a reply, or across lessons", () => {
    const top = post(base.user.id, "top");
    const reply = post(base.user.id, "reply", top.id);

    expect(() => post(base.user.id, "nested", reply.id)).toThrow();
    expect(() =>
      createComment(base.user.id, otherLessonId, "elsewhere", top.id)
    ).toThrow();
  });

  it("lets only the author edit, and marks the comment edited", () => {
    const comment = post(base.user.id, "typo");

    expect(() =>
      editComment(base.instructor.id, lessonId, comment.id, "changed")
    ).toThrow("your own");
    editComment(base.user.id, lessonId, comment.id, "fixed");

    expect(threads()[0]).toMatchObject({
      edited: true,
      content: { body: "fixed" },
    });
  });

  it("stops another student deleting, but lets a moderator", () => {
    const comment = post(base.user.id, "mine");
    const other = addUser("other");

    expect(() => deleteComment(other.id, lessonId, comment.id, false)).toThrow(
      "your own"
    );
    deleteComment(base.instructor.id, lessonId, comment.id, true);

    expect(threads()).toEqual([]);
  });

  it("keeps a placeholder for replies, then drops it with the last one", () => {
    const top = post(base.user.id, "secret");
    const reply = post(base.instructor.id, "answer", top.id);
    deleteComment(base.user.id, lessonId, top.id, false);

    expect(threads()[0].content).toBeNull();
    expect(threads()[0].replies).toHaveLength(1);
    expect(
      JSON.stringify(testDb.select().from(schema.lessonComments).all())
    ).not.toContain("secret");
    expect(() => editComment(base.user.id, lessonId, top.id, "back")).toThrow();
    // The conversation can carry on under a placeholder
    const second = post(base.user.id, "follow-up", top.id);

    deleteComment(base.instructor.id, lessonId, reply.id, true);
    expect(threads()).toHaveLength(1);
    deleteComment(base.user.id, lessonId, second.id, false);
    expect(threads()).toEqual([]);
  });

  it("badges an admin's comment", () => {
    post(addUser("admin", schema.UserRole.Admin).id, "hello");
    expect(threads()[0].content?.badge).toBe("Admin");
  });

  it("can't edit or delete through another lesson, or delete twice", () => {
    const top = post(base.user.id, "top");
    post(base.user.id, "reply", top.id);

    expect(() => editComment(base.user.id, otherLessonId, top.id, "x")).toThrow(
      "not found"
    );
    expect(() =>
      deleteComment(base.user.id, otherLessonId, top.id, false)
    ).toThrow("not found");

    deleteComment(base.user.id, lessonId, top.id, false);
    expect(() =>
      deleteComment(base.instructor.id, lessonId, top.id, true)
    ).toThrow("not found");
  });

  it("doesn't block deleting a lesson's module", () => {
    const top = post(base.user.id, "top");
    post(base.user.id, "reply", top.id);

    deleteModule(moduleId);

    expect(testDb.select().from(schema.lessonComments).all()).toEqual([]);
  });
});
