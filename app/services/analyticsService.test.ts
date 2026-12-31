import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import type { AnalyticsRange } from "~/lib/analytics";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import {
  getRevenueOverTime,
  getRevenueSummary,
  needsFirstCourse,
} from "./analyticsService";

function createInstructor(name: string) {
  return testDb
    .insert(schema.users)
    .values({
      name,
      email: `${name.toLowerCase().replaceAll(" ", ".")}@example.com`,
      role: schema.UserRole.Instructor,
    })
    .returning()
    .get();
}

function createCourse(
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

function createSale(
  courseId: number,
  amountPaid: number,
  createdAt = new Date().toISOString()
) {
  testDb
    .insert(schema.purchases)
    .values({ userId: base.user.id, courseId, amountPaid, createdAt })
    .run();
}

describe("analyticsService", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setNow(iso: string) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(iso));
  }

  describe("getRevenueSummary", () => {
    it("counts only sales of the instructor's own courses", () => {
      const other = createInstructor("Other Instructor");
      createSale(base.course.id, 10_000);
      createSale(createCourse(base.instructor.id, "second").id, 5_000);
      createSale(createCourse(other.id, "theirs").id, 700);

      expect(getRevenueSummary(base.instructor.id, "all").gross).toBe(15_000);
      expect(getRevenueSummary(other.id, "all").gross).toBe(700);
    });

    it("spans every instructor when no instructor is given", () => {
      const other = createInstructor("Other Instructor");
      createSale(base.course.id, 10_000);
      createSale(createCourse(other.id, "theirs").id, 700);

      expect(getRevenueSummary(null, "all").gross).toBe(10_700);
    });

    it("splits gross into a 20% fee and the net that is left", () => {
      createSale(base.course.id, 10_000);

      expect(getRevenueSummary(base.instructor.id, "all")).toEqual({
        gross: 10_000,
        fee: 2_000,
        net: 8_000,
      });
    });

    it.each([
      // 20% of 9,997 is 1,999.4 and rounds down; 20% of 9,998 is 1,999.6 and rounds up.
      { gross: 9_997, fee: 1_999, net: 7_998 },
      { gross: 9_998, fee: 2_000, net: 7_998 },
    ])("rounds the fee on $gross cents to the nearest cent", (expected) => {
      createSale(base.course.id, expected.gross);

      expect(getRevenueSummary(base.instructor.id, "all")).toEqual(expected);
    });

    it("rounds the fee once on the total, not on each sale", () => {
      // Each 2-cent sale has a 0.4-cent fee, which alone would round to nothing.
      for (let i = 0; i < 5; i++) createSale(base.course.id, 2);

      expect(getRevenueSummary(base.instructor.id, "all")).toEqual({
        gross: 10,
        fee: 2,
        net: 8,
      });
    });

    it("is zero for an instructor with no courses", () => {
      const newcomer = createInstructor("New Instructor");
      createSale(base.course.id, 10_000);

      expect(getRevenueSummary(newcomer.id, "all")).toEqual({
        gross: 0,
        fee: 0,
        net: 0,
      });
    });

    // Mid-afternoon on 30 June, so "7 days" is 24 to 30 June inclusive.
    it.each([
      { range: "7d", firstDay: "2026-06-24", dayBefore: "2026-06-23" },
      { range: "30d", firstDay: "2026-06-01", dayBefore: "2026-05-31" },
      { range: "90d", firstDay: "2026-04-02", dayBefore: "2026-04-01" },
    ] as const)(
      "$range counts a sale exactly on the cutoff and not the one just before",
      ({ range, firstDay, dayBefore }) => {
        setNow("2026-06-30T15:00:00.000Z");
        createSale(base.course.id, 1_000, `${dayBefore}T23:59:59.999Z`);
        createSale(base.course.id, 200, `${firstDay}T00:00:00.000Z`);
        createSale(base.course.id, 30, `${firstDay}T00:00:00.001Z`);

        expect(getRevenueSummary(base.instructor.id, range).gross).toBe(230);
      }
    );

    it("widens with each range, and all time counts everything", () => {
      setNow("2026-06-30T15:00:00.000Z");
      createSale(base.course.id, 1, "2026-06-30T09:00:00.000Z");
      createSale(base.course.id, 10, "2026-06-10T09:00:00.000Z");
      createSale(base.course.id, 100, "2026-04-20T09:00:00.000Z");
      createSale(base.course.id, 1_000, "2024-01-05T09:00:00.000Z");

      const gross = (range: AnalyticsRange) =>
        getRevenueSummary(base.instructor.id, range).gross;

      expect(gross("7d")).toBe(1);
      expect(gross("30d")).toBe(11);
      expect(gross("90d")).toBe(111);
      expect(gross("all")).toBe(1_111);
    });
  });

  describe("getRevenueOverTime", () => {
    it("gives one bar per UTC day in the range, including days with no sales", () => {
      setNow("2026-06-30T15:00:00.000Z");
      createSale(base.course.id, 500, "2026-06-23T23:59:59.999Z");
      createSale(base.course.id, 1_000, "2026-06-24T00:00:00.000Z");
      createSale(base.course.id, 200, "2026-06-27T01:00:00.000Z");
      createSale(base.course.id, 30, "2026-06-27T23:59:59.999Z");

      expect(getRevenueOverTime(base.instructor.id, "7d")).toEqual({
        interval: "day",
        points: [
          { period: "2026-06-24", gross: 1_000 },
          { period: "2026-06-25", gross: 0 },
          { period: "2026-06-26", gross: 0 },
          { period: "2026-06-27", gross: 230 },
          { period: "2026-06-28", gross: 0 },
          { period: "2026-06-29", gross: 0 },
          { period: "2026-06-30", gross: 0 },
        ],
      });
    });

    it.each([
      { range: "30d", days: 30, first: "2026-06-01" },
      { range: "90d", days: 90, first: "2026-04-02" },
    ] as const)("covers $days days for $range", ({ range, days, first }) => {
      setNow("2026-06-30T15:00:00.000Z");
      createSale(base.course.id, 200, "2026-06-27T01:00:00.000Z");

      const { points } = getRevenueOverTime(base.instructor.id, range);

      expect(points).toHaveLength(days);
      expect(points[0].period).toBe(first);
      expect(points.at(-1)?.period).toBe("2026-06-30");
    });

    it("groups all time by month, from the first sale to the current month", () => {
      // The 31st: stepping month by month must not skip a shorter one.
      setNow("2026-03-31T15:00:00.000Z");
      createSale(base.course.id, 1_000, "2025-12-31T23:59:59.999Z");
      createSale(base.course.id, 200, "2026-01-01T00:00:00.000Z");
      createSale(base.course.id, 30, "2026-01-31T12:00:00.000Z");

      expect(getRevenueOverTime(base.instructor.id, "all")).toEqual({
        interval: "month",
        points: [
          { period: "2025-12", gross: 1_000 },
          { period: "2026-01", gross: 230 },
          { period: "2026-02", gross: 0 },
          { period: "2026-03", gross: 0 },
        ],
      });
    });

    it("plots only the given instructor's sales, or everyone's for null", () => {
      setNow("2026-06-30T15:00:00.000Z");
      const other = createInstructor("Other Instructor");
      createSale(base.course.id, 1_000, "2026-06-30T09:00:00.000Z");
      createSale(
        createCourse(other.id, "theirs").id,
        70,
        "2026-06-30T09:00:00.000Z"
      );

      const today = (instructorId: number | null) =>
        getRevenueOverTime(instructorId, "7d").points.at(-1)?.gross;

      expect(today(base.instructor.id)).toBe(1_000);
      expect(today(null)).toBe(1_070);
    });

    it.each(["7d", "30d", "90d", "all"] as const)(
      "has no points for %s when nothing sold in the range",
      (range) => {
        const newcomer = createInstructor("New Instructor");

        expect(getRevenueOverTime(newcomer.id, range).points).toEqual([]);
      }
    );
  });

  describe("needsFirstCourse", () => {
    it("is true for an instructor with no courses", () => {
      expect(needsFirstCourse(createInstructor("New Instructor").id)).toBe(
        true
      );
    });

    it("is true when every course is still a draft", () => {
      const newcomer = createInstructor("New Instructor");
      createCourse(newcomer.id, "draft", schema.CourseStatus.Draft);

      expect(needsFirstCourse(newcomer.id)).toBe(true);
    });

    it("is false once a course is published, even with no sales", () => {
      expect(needsFirstCourse(base.instructor.id)).toBe(false);
    });

    it("is false when only archived courses remain but they have sold", () => {
      const veteran = createInstructor("Veteran Instructor");
      const archived = createCourse(
        veteran.id,
        "archived",
        schema.CourseStatus.Archived
      );
      createSale(archived.id, 5_000, "2024-01-05T09:00:00.000Z");

      expect(needsFirstCourse(veteran.id)).toBe(false);
    });
  });
});
