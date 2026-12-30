import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { setCurrentUserId } from "~/lib/session";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;
let lessonId: number;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import { handleCommentIntent } from "./comment-actions.server";

async function send(
  fields: Record<string, string>,
  {
    userId,
    country = "US",
    lesson = lessonId,
  }: { userId?: number; country?: string; lesson?: number } = {}
) {
  const headers = new Headers({ "CF-IPCountry": country });
  if (userId) {
    const cookie = await setCurrentUserId(new Request("http://test"), userId);
    headers.set("Cookie", cookie.split(";")[0]);
  }
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  const result = await handleCommentIntent(
    new Request("http://test", { method: "POST", headers }),
    formData,
    base.course,
    lesson
  );
  // Failures come back wrapped with a status, successes as a plain object
  return "init" in result ? result.init?.status : 200;
}

const post = { intent: "comment-create", body: "hello" };
const stored = () => testDb.select().from(schema.lessonComments).all();

describe("handleCommentIntent", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
    const moduleId = testDb
      .insert(schema.modules)
      .values({ courseId: base.course.id, title: "Module", position: 1 })
      .returning()
      .get().id;
    lessonId = testDb
      .insert(schema.lessons)
      .values({ moduleId, title: "Lesson", position: 1 })
      .returning()
      .get().id;
  });

  function enrollFromIndia() {
    testDb.update(schema.courses).set({ price: 1000, pppEnabled: true }).run();
    base.course = testDb.select().from(schema.courses).get()!;
    testDb
      .insert(schema.enrollments)
      .values({ userId: base.user.id, courseId: base.course.id })
      .run();
    testDb
      .insert(schema.purchases)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        pricePaid: 500,
        country: "IN",
      })
      .run();
  }

  it("refuses a signed-out visitor and a user without access", async () => {
    expect(await send(post)).toBe(401);
    expect(await send(post, { userId: base.user.id })).toBe(403);
    expect(stored()).toEqual([]);
  });

  it("refuses a lesson outside the course", async () => {
    const userId = base.instructor.id;
    expect(await send(post, { userId, lesson: 999 })).toBe(404);
    expect(stored()).toEqual([]);
  });

  it("blocks a PPP student outside their purchase country", async () => {
    enrollFromIndia();
    const userId = base.user.id;

    expect(await send(post, { userId, country: "US" })).toBe(403);
    expect(stored()).toEqual([]);
    expect(await send(post, { userId, country: "IN" })).toBe(200);
    expect(stored()).toHaveLength(1);
  });

  it("rejects an unknown intent", async () => {
    const userId = base.instructor.id;
    expect(await send({ intent: "comment-pin" }, { userId })).toBe(400);
  });
});
