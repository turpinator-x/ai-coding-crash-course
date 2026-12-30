import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import {
  rateCourse,
  getUserRating,
  getRatingSummary,
  getRatingSummaries,
} from "./ratingService";

describe("ratingService", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  it("has no rating or summary before anyone rates", () => {
    expect(getUserRating(base.user.id, base.course.id)).toBeNull();
    expect(getRatingSummary(base.course.id)).toBeNull();
    expect(getRatingSummaries([]).size).toBe(0);
  });

  it("averages ratings from different users", () => {
    rateCourse(base.user.id, base.course.id, 5);
    rateCourse(base.instructor.id, base.course.id, 2);

    expect(getRatingSummary(base.course.id)).toEqual({
      average: 3.5,
      count: 2,
    });
  });

  it("replaces a user's earlier rating instead of adding one", () => {
    rateCourse(base.user.id, base.course.id, 1);
    rateCourse(base.user.id, base.course.id, 4);

    expect(getUserRating(base.user.id, base.course.id)).toBe(4);
    expect(getRatingSummary(base.course.id)).toEqual({ average: 4, count: 1 });
  });

  it.each([0, 6])("rejects a rating of %i", (rating) => {
    expect(() => rateCourse(base.user.id, base.course.id, rating)).toThrow();
    expect(getRatingSummary(base.course.id)).toBeNull();
  });
});
