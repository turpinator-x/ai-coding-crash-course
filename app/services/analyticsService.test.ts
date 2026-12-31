import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import {
  getRevenueOverview,
  hasPublishedCourses,
} from "~/services/analyticsService";

function addInstructor(email: string) {
  return testDb
    .insert(schema.users)
    .values({ name: email, email, role: schema.UserRole.Instructor })
    .returning()
    .get();
}

function addCourse(
  instructorId: number,
  slug: string,
  status = schema.CourseStatus.Published
) {
  return testDb
    .insert(schema.courses)
    .values({
      title: slug,
      slug,
      description: slug,
      salesCopy: slug,
      instructorId,
      categoryId: base.category.id,
      status,
    })
    .returning()
    .get();
}

function sell(
  courseId: number,
  amountPaid: number,
  createdAt = new Date().toISOString()
) {
  testDb
    .insert(schema.purchases)
    .values({ userId: base.user.id, courseId, amountPaid, createdAt })
    .run();
}

beforeEach(() => {
  testDb = createTestDb();
  base = seedBaseData(testDb);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-15T12:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getRevenueOverview", () => {
  it("counts only sales of the instructor's own courses", () => {
    const other = addInstructor("other@example.com");
    const otherCourse = addCourse(other.id, "other-course");
    sell(base.course.id, 5000);
    sell(base.course.id, 3000);
    sell(otherCourse.id, 9900);

    expect(getRevenueOverview(base.instructor.id, "all")).toMatchObject({
      gross: 8000,
      fee: 1600,
      net: 6400,
    });
  });

  it("rounds a fee below the half cent down", () => {
    sell(base.course.id, 1001);

    // 20% of 1001 is 200.2
    expect(getRevenueOverview(base.instructor.id, "all")).toMatchObject({
      fee: 200,
      net: 801,
    });
  });

  it("spans every instructor when none is given", () => {
    const other = addInstructor("other@example.com");
    const otherCourse = addCourse(other.id, "other-course");
    sell(base.course.id, 5000);
    sell(otherCourse.id, 9900);

    expect(getRevenueOverview(null, "all").gross).toBe(14900);
  });

  it("rounds the fee to the nearest cent and leaves net as the remainder", () => {
    sell(base.course.id, 1003);

    // 20% of 1003 is 200.6
    expect(getRevenueOverview(base.instructor.id, "all")).toMatchObject({
      gross: 1003,
      fee: 201,
      net: 802,
    });
  });
});

describe("getRevenueOverview ranges", () => {
  beforeEach(() => {
    sell(base.course.id, 1, "2026-06-14T00:00:00.000Z"); // yesterday
    sell(base.course.id, 10, "2026-05-30T00:00:00.000Z"); // 16 days ago
    sell(base.course.id, 100, "2026-04-01T00:00:00.000Z"); // 75 days ago
    sell(base.course.id, 1000, "2025-09-01T00:00:00.000Z"); // 287 days ago
  });

  it.each([
    ["7d", 1],
    ["30d", 11],
    ["90d", 111],
    ["all", 1111],
  ] as const)("counts the sales inside %s", (range, gross) => {
    expect(getRevenueOverview(base.instructor.id, range).gross).toBe(gross);
  });
});

describe("getRevenueOverview range cutoff", () => {
  it.each([
    ["7d", "2026-06-08T12:00:00.000Z", "2026-06-08T11:59:59.999Z"],
    ["30d", "2026-05-16T12:00:00.000Z", "2026-05-16T11:59:59.999Z"],
    ["90d", "2026-03-17T12:00:00.000Z", "2026-03-17T11:59:59.999Z"],
  ] as const)(
    "%s counts a sale exactly on the cutoff but not one just before it",
    (range, onCutoff, justBefore) => {
      sell(base.course.id, 5000, onCutoff);
      sell(base.course.id, 70, justBefore);

      expect(getRevenueOverview(base.instructor.id, range).gross).toBe(5000);
    }
  );
});

describe("getRevenueOverview series", () => {
  it("gives one point per day of the range, including days with no sales", () => {
    sell(base.course.id, 200, "2026-06-10T09:00:00.000Z");
    sell(base.course.id, 300, "2026-06-10T23:00:00.000Z");
    sell(base.course.id, 40, "2026-06-15T01:00:00.000Z");

    // The window opens at midday on the 8th, so that day is the first point.
    expect(getRevenueOverview(base.instructor.id, "7d").series).toEqual([
      { date: "2026-06-08", gross: 0 },
      { date: "2026-06-09", gross: 0 },
      { date: "2026-06-10", gross: 500 },
      { date: "2026-06-11", gross: 0 },
      { date: "2026-06-12", gross: 0 },
      { date: "2026-06-13", gross: 0 },
      { date: "2026-06-14", gross: 0 },
      { date: "2026-06-15", gross: 40 },
    ]);
  });

  it("gives one point per month for all time, from the first sale to now", () => {
    sell(base.course.id, 700, "2026-03-31T23:00:00.000Z");
    sell(base.course.id, 20, "2026-05-01T00:00:00.000Z");
    sell(base.course.id, 5, "2026-05-20T00:00:00.000Z");

    expect(getRevenueOverview(base.instructor.id, "all").series).toEqual([
      { date: "2026-03", gross: 700 },
      { date: "2026-04", gross: 0 },
      { date: "2026-05", gross: 25 },
      { date: "2026-06", gross: 0 },
    ]);
  });
});

describe("getRevenueOverview with no data", () => {
  it("returns zeros and an empty all-time series", () => {
    const idle = addInstructor("idle@example.com");

    expect(getRevenueOverview(idle.id, "all")).toEqual({
      gross: 0,
      fee: 0,
      net: 0,
      series: [],
    });
  });

  it("zero-fills a bounded range", () => {
    const idle = addInstructor("idle@example.com");

    const overview = getRevenueOverview(idle.id, "7d");

    expect(overview).toMatchObject({ gross: 0, fee: 0, net: 0 });
    expect(overview.series.map((point) => point.gross)).toEqual(
      Array(8).fill(0)
    );
  });
});

describe("hasPublishedCourses", () => {
  it("is true for an instructor with a published course", () => {
    expect(hasPublishedCourses(base.instructor.id)).toBe(true);
  });

  it("is false for an instructor with only draft or archived courses", () => {
    const other = addInstructor("other@example.com");
    addCourse(other.id, "draft", schema.CourseStatus.Draft);
    addCourse(other.id, "archived", schema.CourseStatus.Archived);

    expect(hasPublishedCourses(other.id)).toBe(false);
  });

  it("is false for an instructor with no courses at all", () => {
    const idle = addInstructor("idle@example.com");

    expect(hasPublishedCourses(idle.id)).toBe(false);
  });

  it("looks across every instructor when none is given", () => {
    testDb
      .update(schema.courses)
      .set({ status: schema.CourseStatus.Draft })
      .run();
    expect(hasPublishedCourses(null)).toBe(false);

    addCourse(addInstructor("other@example.com").id, "other-course");
    expect(hasPublishedCourses(null)).toBe(true);
  });
});
