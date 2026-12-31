import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";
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
  getAudienceCounts,
  getAverageRevenuePerStudent,
  getCourseProgress,
  getInstructorOptions,
  getQuizPassRates,
  getRatings,
  getRevenueByCountry,
  getRevenueOverTime,
  getRevenueSummary,
  getTeamSeatCounts,
  getTopBuyers,
  getUnansweredQuestionCounts,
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

    it("plots nothing when every checkout was free", () => {
      createSale(base.course.id, 0);

      expect(getRevenueOverTime(base.instructor.id, "all").points).toEqual([]);
    });
  });

  // ─── Fixtures for buyers, students and team seats ───

  function createStudent(name: string) {
    return testDb
      .insert(schema.users)
      .values({
        name,
        email: `${name.toLowerCase().replaceAll(" ", ".")}@example.com`,
        role: schema.UserRole.Student,
      })
      .returning()
      .get();
  }

  function buy(
    userId: number,
    courseId: number,
    amountPaid: number,
    createdAt = new Date().toISOString(),
    country: string | null = null
  ) {
    return testDb
      .insert(schema.purchases)
      .values({ userId, courseId, amountPaid, createdAt, country })
      .returning()
      .get();
  }

  function enroll(
    userId: number,
    courseId: number,
    enrolledAt = new Date().toISOString()
  ) {
    testDb
      .insert(schema.enrollments)
      .values({ userId, courseId, enrolledAt })
      .run();
  }

  /**
   * One purchase with one coupon per seat. Each seat names the student who
   * redeemed it, who is enrolled as well, or null while it is unclaimed.
   */
  function buyTeam(
    userId: number,
    courseId: number,
    amountPaid: number,
    seats: (number | null)[],
    createdAt = new Date().toISOString()
  ) {
    const purchase = buy(userId, courseId, amountPaid, createdAt);
    const team = testDb.insert(schema.teams).values({}).returning().get();

    seats.forEach((redeemedByUserId, seat) => {
      testDb
        .insert(schema.coupons)
        .values({
          teamId: team.id,
          courseId,
          purchaseId: purchase.id,
          code: `P${purchase.id}-S${seat}`,
          redeemedByUserId,
          redeemedAt: redeemedByUserId === null ? null : createdAt,
        })
        .run();
      if (redeemedByUserId !== null) {
        enroll(redeemedByUserId, courseId, createdAt);
      }
    });
  }

  describe("getAudienceCounts", () => {
    it("counts a team purchase as one buyer and each redeemed seat as a student", () => {
      const manager = createStudent("Purchasing Manager");
      const ana = createStudent("Ana");
      const ben = createStudent("Ben");
      buyTeam(manager.id, base.course.id, 40_000, [ana.id, ben.id, null, null]);

      expect(getAudienceCounts(base.instructor.id, "all")).toEqual({
        buyers: 1,
        students: 2,
      });
    });

    it("counts a person once however many courses they buy or join", () => {
      const second = createCourse(base.instructor.id, "second");
      for (const course of [base.course, second]) {
        buy(base.user.id, course.id, 1_000);
        enroll(base.user.id, course.id);
      }

      expect(getAudienceCounts(base.instructor.id, "all")).toEqual({
        buyers: 1,
        students: 1,
      });
    });

    it("counts only the given instructor's people, or everyone's for null", () => {
      const other = createInstructor("Other Instructor");
      const theirs = createCourse(other.id, "theirs");
      const ana = createStudent("Ana");
      buy(base.user.id, base.course.id, 1_000);
      enroll(base.user.id, base.course.id);
      buy(ana.id, theirs.id, 1_000);
      enroll(ana.id, theirs.id);

      const one = { buyers: 1, students: 1 };
      expect(getAudienceCounts(base.instructor.id, "all")).toEqual(one);
      expect(getAudienceCounts(null, "all")).toEqual({
        buyers: 2,
        students: 2,
      });
    });

    it("counts someone who checked out a free course as a student, not a buyer", () => {
      buy(base.user.id, base.course.id, 0);
      enroll(base.user.id, base.course.id);

      expect(getAudienceCounts(base.instructor.id, "all")).toEqual({
        buyers: 0,
        students: 1,
      });
    });

    it("dates buyers by purchase and students by enrolment", () => {
      setNow("2026-06-30T15:00:00.000Z");
      const ana = createStudent("Ana");
      buy(ana.id, base.course.id, 1_000, "2026-06-23T23:59:59.999Z");
      enroll(ana.id, base.course.id, "2026-06-24T00:00:00.000Z");

      expect(getAudienceCounts(base.instructor.id, "7d")).toEqual({
        buyers: 0,
        students: 1,
      });
    });
  });

  describe("getAverageRevenuePerStudent", () => {
    it("credits a redeemed seat with its share of the team purchase", () => {
      const manager = createStudent("Purchasing Manager");
      const ana = createStudent("Ana");
      const ben = createStudent("Ben");
      // $100 a seat. The two unclaimed seats belong to no student.
      buyTeam(manager.id, base.course.id, 40_000, [ana.id, ben.id, null, null]);
      buy(base.user.id, base.course.id, 7_000);
      enroll(base.user.id, base.course.id);

      // ($100 + $100 + $70) / 3 students
      expect(getAverageRevenuePerStudent(base.instructor.id, "all")).toBe(
        9_000
      );
    });

    it("traces each seat to its own purchase when a buyer has several", () => {
      const manager = createStudent("Purchasing Manager");
      const ana = createStudent("Ana");
      const ben = createStudent("Ben");
      buyTeam(manager.id, base.course.id, 10_000, [ana.id, null]);
      buyTeam(manager.id, base.course.id, 4_000, [ben.id, null, null, null]);

      // ($50 + $10) / 2 students
      expect(getAverageRevenuePerStudent(base.instructor.id, "all")).toBe(
        3_000
      );
    });

    it("credits a team buyer who takes a seat with that seat only", () => {
      const manager = createStudent("Purchasing Manager");
      buyTeam(manager.id, base.course.id, 40_000, [
        manager.id,
        null,
        null,
        null,
      ]);

      expect(getAverageRevenuePerStudent(base.instructor.id, "all")).toBe(
        10_000
      );
    });

    it("averages over students, adding up everything each one paid", () => {
      const second = createCourse(base.instructor.id, "second");
      buy(base.user.id, base.course.id, 5_000);
      buy(base.user.id, second.id, 3_000);
      enroll(base.user.id, base.course.id);
      enroll(base.user.id, second.id);
      enroll(createStudent("Guest").id, base.course.id);

      // $80 from one student and nothing from the other
      expect(getAverageRevenuePerStudent(base.instructor.id, "all")).toBe(
        4_000
      );
    });

    it("rounds to a whole cent", () => {
      const manager = createStudent("Purchasing Manager");
      const ana = createStudent("Ana");
      buyTeam(manager.id, base.course.id, 10_000, [ana.id, null, null]);

      expect(getAverageRevenuePerStudent(base.instructor.id, "all")).toBe(
        3_333
      );
    });

    it("ranges by enrolment, keeping a payment made just before it", () => {
      setNow("2026-06-30T15:00:00.000Z");
      const earlier = createStudent("Earlier");
      buy(earlier.id, base.course.id, 90_000, "2026-06-01T09:00:00.000Z");
      enroll(earlier.id, base.course.id, "2026-06-01T09:00:00.000Z");
      buy(base.user.id, base.course.id, 7_000, "2026-06-23T23:59:59.999Z");
      enroll(base.user.id, base.course.id, "2026-06-24T00:00:00.000Z");

      expect(getAverageRevenuePerStudent(base.instructor.id, "7d")).toBe(7_000);
    });

    it("covers only the given instructor's courses, or all for null", () => {
      const other = createInstructor("Other Instructor");
      const theirs = createCourse(other.id, "theirs");
      buy(base.user.id, base.course.id, 5_000);
      enroll(base.user.id, base.course.id);
      buy(base.user.id, theirs.id, 2_000);
      enroll(base.user.id, theirs.id);

      expect(getAverageRevenuePerStudent(other.id, "all")).toBe(2_000);
      expect(getAverageRevenuePerStudent(null, "all")).toBe(7_000);
    });

    it("is null, not zero, when nobody enrolled", () => {
      expect(getAverageRevenuePerStudent(base.instructor.id, "all")).toBeNull();
    });
  });

  describe("getTopBuyers", () => {
    it("ranks buyers by total spend across the instructor's courses", () => {
      const second = createCourse(base.instructor.id, "second");
      const ana = createStudent("Ana");
      buy(ana.id, base.course.id, 6_000);
      buy(base.user.id, base.course.id, 4_000);
      buy(base.user.id, second.id, 5_000);

      const buyers = getTopBuyers(base.instructor.id, "all");

      expect(buyers.map(({ name, spent }) => ({ name, spent }))).toEqual([
        { name: base.user.name, spent: 9_000 },
        { name: "Ana", spent: 6_000 },
      ]);
    });

    it("adds up a team buyer's seats and the unredeemed ones without inflating their spend", () => {
      const manager = createStudent("Purchasing Manager");
      const ana = createStudent("Ana");
      const ben = createStudent("Ben");
      buyTeam(manager.id, base.course.id, 25_000, [
        ana.id,
        ben.id,
        null,
        null,
        null,
      ]);
      buyTeam(manager.id, base.course.id, 8_000, [null, null]);
      buy(manager.id, base.course.id, 1_000);

      // The manager never enrolled, and is still the one buyer listed.
      expect(getTopBuyers(base.instructor.id, "all")).toEqual([
        {
          userId: manager.id,
          name: "Purchasing Manager",
          avatarUrl: null,
          spent: 34_000,
          seats: 7,
          unredeemedSeats: 5,
        },
      ]);
    });

    it("gives no seats to someone who only bought for themselves", () => {
      buy(base.user.id, base.course.id, 1_000);

      expect(getTopBuyers(base.instructor.id, "all")[0]).toMatchObject({
        seats: 0,
        unredeemedSeats: 0,
      });
    });

    it("has no unredeemed seats once every seat is claimed", () => {
      const manager = createStudent("Purchasing Manager");
      buyTeam(manager.id, base.course.id, 5_000, [base.user.id]);

      expect(getTopBuyers(base.instructor.id, "all")[0]).toMatchObject({
        seats: 1,
        unredeemedSeats: 0,
      });
    });

    it("stops at the ten biggest", () => {
      for (let i = 1; i <= 11; i++) {
        buy(createStudent(`Buyer ${i}`).id, base.course.id, i * 100);
      }

      const spends = getTopBuyers(base.instructor.id, "all").map(
        (buyer) => buyer.spent
      );

      expect(spends).toEqual([
        1_100, 1_000, 900, 800, 700, 600, 500, 400, 300, 200,
      ]);
    });

    it("counts only sales and seats bought inside the range", () => {
      setNow("2026-06-30T15:00:00.000Z");
      const manager = createStudent("Purchasing Manager");
      const courseId = base.course.id;
      buyTeam(
        manager.id,
        courseId,
        9_000,
        [null, null],
        "2026-06-23T23:59:59.999Z"
      );
      buyTeam(manager.id, courseId, 4_000, [null], "2026-06-24T00:00:00.000Z");

      expect(getTopBuyers(base.instructor.id, "7d")).toMatchObject([
        { spent: 4_000, seats: 1, unredeemedSeats: 1 },
      ]);
    });

    it("counts only spend with the given instructor, or all of it for null", () => {
      const other = createInstructor("Other Instructor");
      buy(base.user.id, base.course.id, 1_000);
      buy(base.user.id, createCourse(other.id, "theirs").id, 500);

      expect(getTopBuyers(other.id, "all")).toMatchObject([{ spent: 500 }]);
      expect(getTopBuyers(null, "all")).toMatchObject([{ spent: 1_500 }]);
    });

    it("leaves out people who only checked out free courses", () => {
      buy(createStudent("Ana").id, base.course.id, 0);
      buy(base.user.id, base.course.id, 1_000);

      expect(getTopBuyers(base.instructor.id, "all")).toMatchObject([
        { name: base.user.name, spent: 1_000 },
      ]);
    });

    it("is empty when nothing has sold", () => {
      expect(getTopBuyers(base.instructor.id, "all")).toEqual([]);
    });
  });

  describe("getTeamSeatCounts", () => {
    it("adds up every team's seats and the unredeemed ones, however old the purchase", () => {
      const manager = createStudent("Purchasing Manager");
      const lead = createStudent("Team Lead");
      const ana = createStudent("Ana");
      const second = createCourse(base.instructor.id, "second");
      buyTeam(
        manager.id,
        base.course.id,
        30_000,
        [ana.id, null, null],
        "2020-01-05T09:00:00.000Z"
      );
      buyTeam(lead.id, second.id, 20_000, [null, ana.id]);
      buy(base.user.id, base.course.id, 10_000);

      expect(getTeamSeatCounts(base.instructor.id)).toEqual({
        seats: 5,
        unredeemed: 3,
      });
    });

    it("counts only seats on the given instructor's courses, or all for null", () => {
      const other = createInstructor("Other Instructor");
      const theirs = createCourse(other.id, "theirs");
      buyTeam(base.user.id, base.course.id, 20_000, [null, null]);
      buyTeam(base.user.id, theirs.id, 10_000, [null]);

      expect(getTeamSeatCounts(other.id)).toEqual({ seats: 1, unredeemed: 1 });
      expect(getTeamSeatCounts(null)).toEqual({ seats: 3, unredeemed: 3 });
    });

    it("is zero when no team has bought seats", () => {
      buy(base.user.id, base.course.id, 10_000);

      expect(getTeamSeatCounts(base.instructor.id)).toEqual({
        seats: 0,
        unredeemed: 0,
      });
    });
  });

  describe("getUnansweredQuestionCounts", () => {
    function ask(courseId: number, createdAt: string) {
      const module = testDb
        .insert(schema.modules)
        .values({ courseId, title: "Module", position: 1 })
        .returning()
        .get();
      const lesson = testDb
        .insert(schema.lessons)
        .values({ moduleId: module.id, title: "Lesson", position: 1 })
        .returning()
        .get();
      return testDb
        .insert(schema.comments)
        .values({
          lessonId: lesson.id,
          userId: base.user.id,
          body: "Why?",
          createdAt,
        })
        .returning()
        .get();
    }

    it("counts questions asked in the range beside all that are still waiting", () => {
      setNow("2026-06-30T15:00:00.000Z");
      ask(base.course.id, "2025-01-10T09:00:00.000Z");
      ask(base.course.id, "2026-06-23T23:59:59.999Z");
      ask(base.course.id, "2026-06-24T00:00:00.000Z");

      expect(getUnansweredQuestionCounts(base.instructor.id, "7d")).toEqual({
        inRange: 1,
        allTime: 3,
      });
      expect(getUnansweredQuestionCounts(base.instructor.id, "all")).toEqual({
        inRange: 3,
        allTime: 3,
      });
    });

    it("drops a question once the instructor replies", () => {
      const question = ask(base.course.id, "2026-06-24T00:00:00.000Z");
      testDb
        .insert(schema.comments)
        .values({
          lessonId: question.lessonId,
          userId: base.instructor.id,
          parentId: question.id,
          body: "Because.",
        })
        .run();

      expect(getUnansweredQuestionCounts(base.instructor.id, "all")).toEqual({
        inRange: 0,
        allTime: 0,
      });
    });

    it("counts only the given instructor's courses, or all for null", () => {
      const other = createInstructor("Other Instructor");
      ask(base.course.id, "2026-06-24T00:00:00.000Z");
      ask(createCourse(other.id, "theirs").id, "2026-06-24T00:00:00.000Z");

      const waiting = (instructorId: number | null) =>
        getUnansweredQuestionCounts(instructorId, "all").allTime;

      expect(waiting(other.id)).toBe(1);
      expect(waiting(null)).toBe(2);
    });
  });

  describe("getRatings", () => {
    function rate(
      userId: number,
      courseId: number,
      rating: number,
      updatedAt = new Date().toISOString(),
      createdAt = updatedAt
    ) {
      testDb
        .insert(schema.courseRatings)
        .values({ userId, courseId, rating, createdAt, updatedAt })
        .run();
    }

    it("averages every rating overall, and each course on its own", () => {
      const second = createCourse(base.instructor.id, "second");
      createCourse(base.instructor.id, "unrated");
      const ana = createStudent("Ana");
      const ben = createStudent("Ben");
      for (const { id } of [base.user, ana, ben]) rate(id, base.course.id, 5);
      rate(ana.id, second.id, 2);

      // (5 + 5 + 5 + 2) / 4 = 4.25. Averaging the two courses would give 3.5.
      expect(getRatings(base.instructor.id, "all")).toEqual({
        average: 4.3,
        count: 4,
        courses: [
          {
            courseId: base.course.id,
            title: base.course.title,
            average: 5,
            count: 3,
          },
          { courseId: second.id, title: "second", average: 2, count: 1 },
        ],
      });
    });

    it("dates a rating by when it was last changed", () => {
      setNow("2026-06-30T15:00:00.000Z");
      const ana = createStudent("Ana");
      const ben = createStudent("Ben");
      const lastYear = "2025-06-01T09:00:00.000Z";
      rate(ana.id, base.course.id, 5, "2026-06-23T23:59:59.999Z");
      rate(ben.id, base.course.id, 4, "2026-06-24T00:00:00.000Z");
      rate(
        base.user.id,
        base.course.id,
        1,
        "2026-06-25T09:00:00.000Z",
        lastYear
      );

      // Ben's 4 and the base student's changed rating of 1.
      expect(getRatings(base.instructor.id, "7d")).toMatchObject({
        average: 2.5,
        count: 2,
      });
    });

    it("covers only the given instructor's courses, or all for null", () => {
      const other = createInstructor("Other Instructor");
      rate(base.user.id, base.course.id, 5);
      rate(base.user.id, createCourse(other.id, "theirs").id, 1);

      expect(getRatings(other.id, "all")).toMatchObject({
        average: 1,
        count: 1,
      });
      expect(getRatings(null, "all")).toMatchObject({ average: 3, count: 2 });
    });

    it("has no average when there are no ratings", () => {
      expect(getRatings(base.instructor.id, "all")).toEqual({
        average: null,
        count: 0,
        courses: [],
      });
    });
  });

  describe("getInstructorOptions", () => {
    it("lists instructors, with or without courses, and anyone else who owns one", () => {
      const newcomer = createInstructor("New Instructor");
      const former = createStudent("Former Instructor");
      createCourse(former.id, "first");
      createCourse(former.id, "second");
      createStudent("Only A Student");

      expect(getInstructorOptions()).toEqual([
        { id: base.instructor.id, name: base.instructor.name },
        { id: newcomer.id, name: "New Instructor" },
        { id: former.id, name: "Former Instructor" },
      ]);
    });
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

  // ─── Fixtures for one course's lessons and students ───

  /** Adds one module per entry, each with that many lessons, in order. */
  function createLessons(courseId: number, lessonsPerModule: number[]) {
    return lessonsPerModule.flatMap((lessonCount, moduleIndex) => {
      const module = testDb
        .insert(schema.modules)
        .values({
          courseId,
          title: `Module ${moduleIndex + 1}`,
          position: moduleIndex + 1,
        })
        .returning()
        .get();

      return Array.from({ length: lessonCount }, (_, lessonIndex) =>
        testDb
          .insert(schema.lessons)
          .values({
            moduleId: module.id,
            title: `Lesson ${moduleIndex + 1}.${lessonIndex + 1}`,
            position: lessonIndex + 1,
          })
          .returning()
          .get()
      );
    });
  }

  let studentCount = 0;

  function enrollStudent(courseId: number, completedAt?: string) {
    studentCount += 1;
    const student = createStudent(`Student ${studentCount}`);
    testDb
      .insert(schema.enrollments)
      .values({ userId: student.id, courseId, completedAt })
      .run();
    return student;
  }

  function recordProgress(
    userId: number,
    lessons: { id: number }[],
    status = schema.LessonProgressStatus.Completed
  ) {
    for (const lesson of lessons) {
      testDb
        .insert(schema.lessonProgress)
        .values({ userId, lessonId: lesson.id, status })
        .run();
    }
  }

  describe("getCourseProgress", () => {
    it("averages progress over everyone enrolled, separately from who finished", () => {
      const lessons = createLessons(base.course.id, [2, 2]);
      recordProgress(enrollStudent(base.course.id).id, lessons);
      recordProgress(enrollStudent(base.course.id).id, lessons.slice(0, 3));
      recordProgress(enrollStudent(base.course.id).id, lessons.slice(0, 1));
      enrollStudent(base.course.id);

      // 100%, 75%, 25% and 0% average to 50%, but only 1 of 4 (25%) finished.
      expect(getCourseProgress(base.course.id)).toMatchObject({
        enrolled: 4,
        averageProgress: 0.5,
        finished: 1,
      });
    });

    it("counts lessons equally, however long they are", () => {
      const [short, long] = createLessons(base.course.id, [2]);
      for (const [lesson, durationMinutes] of [
        [short, 1],
        [long, 99],
      ] as const) {
        testDb
          .update(schema.lessons)
          .set({ durationMinutes })
          .where(eq(schema.lessons.id, lesson.id))
          .run();
      }
      recordProgress(enrollStudent(base.course.id).id, [short]);

      expect(getCourseProgress(base.course.id).averageProgress).toBe(0.5);
    });

    it("does not count lessons in progress as completed", () => {
      const lessons = createLessons(base.course.id, [2]);
      const student = enrollStudent(base.course.id);
      recordProgress(student.id, lessons.slice(0, 1));
      recordProgress(
        student.id,
        lessons.slice(1),
        schema.LessonProgressStatus.InProgress
      );

      expect(getCourseProgress(base.course.id)).toMatchObject({
        averageProgress: 0.5,
        finished: 0,
      });
    });

    it("counts an enrolment marked complete as finished", () => {
      const lessons = createLessons(base.course.id, [2]);
      const marked = enrollStudent(base.course.id, "2026-06-01T09:00:00.000Z");
      recordProgress(marked.id, lessons.slice(0, 1));

      expect(getCourseProgress(base.course.id)).toMatchObject({
        averageProgress: 0.5,
        finished: 1,
      });
    });

    it("ignores other courses, people no longer enrolled, and repeated rows", () => {
      const lessons = createLessons(base.course.id, [2]);
      const otherCourse = createCourse(base.instructor.id, "second");
      const otherLessons = createLessons(otherCourse.id, [3]);
      const student = enrollStudent(base.course.id);
      recordProgress(student.id, lessons.slice(0, 1));
      recordProgress(student.id, lessons.slice(0, 1));
      recordProgress(student.id, otherLessons);
      testDb
        .insert(schema.enrollments)
        .values({ userId: student.id, courseId: base.course.id })
        .run();
      // Unenrolling leaves lesson progress behind.
      recordProgress(base.user.id, lessons);

      expect(getCourseProgress(base.course.id)).toMatchObject({
        enrolled: 1,
        averageProgress: 0.5,
        finished: 0,
      });
    });

    it("has no average for a course with no students or no lessons", () => {
      expect(getCourseProgress(base.course.id)).toMatchObject({
        enrolled: 0,
        averageProgress: null,
        finished: 0,
      });

      enrollStudent(base.course.id);

      expect(getCourseProgress(base.course.id)).toMatchObject({
        enrolled: 1,
        averageProgress: null,
        finished: 0,
      });
    });

    /** Enrols a student whose furthest lesson is `lessons[lessonNumber - 1]`. */
    function enrollStoppedAt(
      courseId: number,
      lessons: { id: number }[],
      lessonNumber: number
    ) {
      const student = enrollStudent(courseId);
      recordProgress(student.id, lessons.slice(0, lessonNumber));
      return student;
    }

    function getFunnel(courseId: number) {
      const { modules, largestDropLessonId } = getCourseProgress(courseId);
      const lessons = modules.flatMap((module) => module.lessons);
      return {
        modules,
        lessons,
        largestDropLessonId,
        reached: lessons.map((lesson) => lesson.reached),
        drops: lessons.map((lesson) => lesson.drop),
      };
    }

    it("counts who got at least as far as each lesson, and who was lost entering it", () => {
      const lessons = createLessons(base.course.id, [2, 2]);
      for (const stop of [0, 1, 3, 4]) {
        enrollStoppedAt(base.course.id, lessons, stop);
      }

      const { reached, drops } = getFunnel(base.course.id);

      expect(reached).toEqual([3, 2, 2, 1]);
      // The first drop is the student who never started.
      expect(drops).toEqual([1, 1, 0, 1]);
    });

    it("does not register a skipped lesson as a drop", () => {
      const lessons = createLessons(base.course.id, [2, 2]);
      const student = enrollStudent(base.course.id);
      recordProgress(student.id, [lessons[0], lessons[3]]);

      const { reached, drops } = getFunnel(base.course.id);

      expect(reached).toEqual([1, 1, 1, 1]);
      expect(drops).toEqual([0, 0, 0, 0]);
    });

    it("counts a lesson in progress as reached, but not one marked not started", () => {
      const lessons = createLessons(base.course.id, [3]);
      const student = enrollStudent(base.course.id);
      const { InProgress, NotStarted } = schema.LessonProgressStatus;
      recordProgress(student.id, lessons.slice(0, 1));
      recordProgress(student.id, lessons.slice(1, 2), InProgress);
      recordProgress(student.id, lessons.slice(2), NotStarted);

      expect(getFunnel(base.course.id).reached).toEqual([1, 1, 0]);
    });

    it("subtotals each module by who reached it but not the next", () => {
      const lessons = createLessons(base.course.id, [2, 2]);
      for (const stop of [0, 1, 2, 3, 4]) {
        enrollStoppedAt(base.course.id, lessons, stop);
      }

      // Stalling on a module's last lesson counts against that module.
      expect(getFunnel(base.course.id).modules).toMatchObject([
        { title: "Module 1", reached: 4, drop: 2 },
        { title: "Module 2", reached: 2, drop: 1 },
      ]);
    });

    it("measures the last module by who reached it without finishing", () => {
      const lessons = createLessons(base.course.id, [1, 2]);
      // Marked complete without reaching module 2, so not one of its students.
      const marked = enrollStudent(base.course.id, "2026-06-01T09:00:00.000Z");
      recordProgress(marked.id, lessons.slice(0, 1));
      // Reached the end but skipped a lesson, so has not finished.
      const skipper = enrollStudent(base.course.id);
      recordProgress(skipper.id, [lessons[0], lessons[2]]);

      expect(getFunnel(base.course.id).modules.at(-1)).toMatchObject({
        reached: 1,
        drop: 1,
      });
    });

    it("follows course order by position, and leaves out modules with no lessons", () => {
      const [later] = createLessons(base.course.id, [1, 0]);
      testDb
        .update(schema.modules)
        .set({ position: 9 })
        .where(eq(schema.modules.id, later.moduleId))
        .run();
      const earlier = testDb
        .insert(schema.modules)
        .values({ courseId: base.course.id, title: "Intro", position: 0 })
        .returning()
        .get();
      const [second, first] = [2, 1].map((position) =>
        testDb
          .insert(schema.lessons)
          .values({
            moduleId: earlier.id,
            title: `Intro ${position}`,
            position,
          })
          .returning()
          .get()
      );
      enrollStoppedAt(base.course.id, [first, second, later], 2);

      const { modules, lessons, reached } = getFunnel(base.course.id);

      expect(modules.map(({ title }) => title)).toEqual(["Intro", "Module 1"]);
      expect(lessons.map(({ number, title }) => [number, title])).toEqual([
        [1, "Intro 1"],
        [2, "Intro 2"],
        [3, "Lesson 1.1"],
      ]);
      expect(reached).toEqual([1, 1, 0]);
    });

    it("singles out no lesson when the largest drop is shared or nobody dropped", () => {
      const lessons = createLessons(base.course.id, [3]);
      enrollStoppedAt(base.course.id, lessons, 3);
      expect(getFunnel(base.course.id).largestDropLessonId).toBeNull();

      enrollStoppedAt(base.course.id, lessons, 1);
      expect(getFunnel(base.course.id).largestDropLessonId).toBe(lessons[1].id);

      enrollStoppedAt(base.course.id, lessons, 2);
      expect(getFunnel(base.course.id).largestDropLessonId).toBeNull();
    });

    // The cliffs described under "PLANTED DROP-OFF CLIFFS" in scripts/seed.ts,
    // rebuilt here because importing the seed would wipe the local database.
    // `stops` is [furthest lesson, students]; 0 means never started.
    it.each([
      {
        course: "Introduction to TypeScript",
        lessonsPerModule: [3, 4, 4, 5, 3],
        // prettier-ignore
        stops: [
          [0, 1], [2, 1], [3, 1], [4, 1], [5, 1], [8, 9], [12, 1], [13, 4],
          [16, 1], [18, 1], [19, 6],
        ],
        // prettier-ignore
        reached: [
          26, 26, 25, 24, 23, 22, 22, 22, 13, 13, 13, 13, 12, 8, 8, 8, 7, 7, 6,
        ],
        moduleDrops: [2, 2, 9, 6, 1],
        cliffs: [
          { number: 9, drop: 9 },
          { number: 14, drop: 4 },
        ],
      },
      {
        course: "Building REST APIs with Node.js",
        lessonsPerModule: [4, 4, 4, 3, 5],
        // prettier-ignore
        stops: [
          [0, 2], [1, 1], [2, 1], [4, 1], [7, 1], [8, 1], [11, 1], [12, 8],
          [15, 1], [20, 6],
        ],
        // prettier-ignore
        reached: [
          21, 20, 19, 19, 18, 18, 18, 17, 16, 16, 16, 15, 7, 7, 7, 6, 6, 6, 6, 6,
        ],
        moduleDrops: [3, 2, 9, 1, 0],
        cliffs: [{ number: 13, drop: 8 }],
      },
      {
        course: "Testing JavaScript Applications",
        lessonsPerModule: [3, 4, 3],
        // prettier-ignore
        stops: [[0, 2], [3, 7], [5, 1], [6, 1], [8, 2], [10, 6]],
        reached: [17, 17, 17, 10, 10, 9, 8, 8, 6, 6],
        moduleDrops: [7, 2, 2],
        cliffs: [{ number: 4, drop: 7 }],
      },
    ])(
      "finds the cliffs planted in $course",
      ({ lessonsPerModule, stops, reached, moduleDrops, cliffs }) => {
        const lessons = createLessons(base.course.id, lessonsPerModule);
        for (const [lessonNumber, students] of stops) {
          for (let i = 0; i < students; i++) {
            enrollStoppedAt(base.course.id, lessons, lessonNumber);
          }
        }

        const funnel = getFunnel(base.course.id);

        expect(funnel.reached).toEqual(reached);
        for (let i = 1; i < funnel.reached.length; i++) {
          expect(funnel.reached[i]).toBeLessThanOrEqual(funnel.reached[i - 1]);
        }
        expect(funnel.modules.map(({ drop }) => drop)).toEqual(moduleDrops);

        const largestFirst = [...funnel.lessons].sort(
          (a, b) => b.drop - a.drop
        );
        expect(largestFirst.slice(0, cliffs.length)).toMatchObject(cliffs);
        expect(funnel.largestDropLessonId).toBe(largestFirst[0].id);
      }
    );
  });

  describe("getQuizPassRates", () => {
    function createQuiz(lessonId: number, title: string, passingScore = 0.7) {
      return testDb
        .insert(schema.quizzes)
        .values({ lessonId, title, passingScore })
        .returning()
        .get();
    }

    function attempt(
      userId: number,
      quiz: { id: number; passingScore: number },
      score: number,
      attemptedAt = new Date().toISOString()
    ) {
      testDb
        .insert(schema.quizAttempts)
        .values({
          userId,
          quizId: quiz.id,
          score,
          passed: score >= quiz.passingScore,
          attemptedAt,
        })
        .run();
    }

    it("counts a student who failed and later passed once, as a pass", () => {
      const [lesson] = createLessons(base.course.id, [1]);
      const quiz = createQuiz(lesson.id, "Basics");
      const retaker = enrollStudent(base.course.id);
      attempt(retaker.id, quiz, 0.3);
      attempt(retaker.id, quiz, 1);
      attempt(enrollStudent(base.course.id).id, quiz, 0.5);

      // Two students, one passed. By attempts it would be 1 of 3.
      expect(getQuizPassRates(base.course.id, "all")).toEqual([
        {
          id: quiz.id,
          title: "Basics",
          lessonTitle: "Lesson 1.1",
          passingScore: 0.7,
          students: 2,
          passed: 1,
          passRate: 0.5,
        },
      ]);
    });

    it("judges each quiz against its own passing score, whatever the attempt recorded", () => {
      const [first, second] = createLessons(base.course.id, [2]);
      const strict = createQuiz(first.id, "Strict", 0.8);
      const lenient = createQuiz(second.id, "Lenient", 0.6);
      const student = enrollStudent(base.course.id);
      attempt(student.id, strict, 0.7);
      // Exactly the passing score is a pass.
      attempt(student.id, lenient, 0.6);
      // Recorded as a fail, before the instructor lowered the bar to 0.6.
      attempt(
        enrollStudent(base.course.id).id,
        { ...lenient, passingScore: 0.9 },
        0.7
      );

      expect(getQuizPassRates(base.course.id, "all")).toMatchObject([
        { title: "Strict", students: 1, passed: 0, passRate: 0 },
        { title: "Lenient", students: 2, passed: 2, passRate: 1 },
      ]);
    });

    it("has no pass rate for a quiz nobody has attempted", () => {
      const [lesson] = createLessons(base.course.id, [1]);
      createQuiz(lesson.id, "Untouched");
      enrollStudent(base.course.id);

      expect(getQuizPassRates(base.course.id, "all")).toMatchObject([
        { title: "Untouched", students: 0, passed: 0, passRate: null },
      ]);
    });

    it("uses the best attempt made inside the range", () => {
      setNow("2026-06-30T15:00:00.000Z");
      const [lesson] = createLessons(base.course.id, [1]);
      const quiz = createQuiz(lesson.id, "Basics");
      const student = enrollStudent(base.course.id);
      attempt(student.id, quiz, 1, "2026-06-23T23:59:59.999Z");
      attempt(student.id, quiz, 0.2, "2026-06-24T00:00:00.000Z");

      const passed = (range: AnalyticsRange) =>
        getQuizPassRates(base.course.id, range).map(({ students, passed }) => [
          students,
          passed,
        ]);

      expect(passed("7d")).toEqual([[1, 0]]);
      expect(passed("30d")).toEqual([[1, 1]]);
    });

    it("leaves out people no longer enrolled, and counts a repeated enrolment once", () => {
      const [lesson] = createLessons(base.course.id, [1]);
      const quiz = createQuiz(lesson.id, "Basics");
      const student = enrollStudent(base.course.id);
      testDb
        .insert(schema.enrollments)
        .values({ userId: student.id, courseId: base.course.id })
        .run();
      attempt(student.id, quiz, 1);
      attempt(base.user.id, quiz, 0);

      expect(getQuizPassRates(base.course.id, "all")).toMatchObject([
        { students: 1, passed: 1 },
      ]);
    });

    it("lists only this course's quizzes, in course order", () => {
      const other = createCourse(base.instructor.id, "second");
      createQuiz(createLessons(other.id, [1])[0].id, "Elsewhere");
      const lessons = createLessons(base.course.id, [1, 2]);
      createQuiz(lessons[2].id, "Third");
      createQuiz(lessons[0].id, "First");
      createQuiz(lessons[1].id, "Second");

      expect(
        getQuizPassRates(base.course.id, "all").map(({ title }) => title)
      ).toEqual(["First", "Second", "Third"]);
    });

    it("is empty for a course with no quizzes", () => {
      createLessons(base.course.id, [2]);

      expect(getQuizPassRates(base.course.id, "all")).toEqual([]);
    });
  });

  describe("getRevenueByCountry", () => {
    function sellIn(
      country: string | null,
      amountPaid: number,
      {
        userId = base.user.id,
        courseId = base.course.id,
        createdAt,
      }: { userId?: number; courseId?: number; createdAt?: string } = {}
    ) {
      buy(userId, courseId, amountPaid, createdAt, country);
    }

    it("adds up revenue and distinct buyers per country, highest first", () => {
      const ana = enrollStudent(base.course.id);
      sellIn("IN", 2_000);
      sellIn("US", 5_000);
      sellIn("IN", 1_000);
      sellIn("IN", 500, { userId: ana.id });

      expect(getRevenueByCountry(base.course.id, "all").countries).toEqual([
        {
          country: "US",
          name: "United States",
          tier: 1,
          buyers: 1,
          gross: 5_000,
        },
        { country: "IN", name: "India", tier: 3, buyers: 2, gross: 3_500 },
      ]);
    });

    it("keeps sales with no recorded country apart from full-price countries", () => {
      sellIn("US", 5_000);
      sellIn(null, 3_000);

      const { countries, regions } = getRevenueByCountry(base.course.id, "all");

      expect(countries).toEqual([
        {
          country: "US",
          name: "United States",
          tier: 1,
          buyers: 1,
          gross: 5_000,
        },
        { country: null, name: "Unknown", tier: null, buyers: 1, gross: 3_000 },
      ]);
      expect(regions).toMatchObject({
        fullPrice: { gross: 5_000 },
        unknown: { gross: 3_000 },
      });
    });

    it("totals the discounted tiers together, with each region's share", () => {
      sellIn("US", 5_000);
      sellIn("PL", 2_500);
      sellIn("IN", 1_500);
      sellIn("NG", 500);
      sellIn(null, 500);

      expect(getRevenueByCountry(base.course.id, "all")).toMatchObject({
        gross: 10_000,
        regions: {
          fullPrice: { gross: 5_000, share: 0.5 },
          discounted: { gross: 4_500, share: 0.45 },
          unknown: { gross: 500, share: 0.05 },
        },
      });
    });

    it("lists a country without a tier of its own by code, at full price as checkout does", () => {
      sellIn("IT", 1_000);

      expect(
        getRevenueByCountry(base.course.id, "all").countries
      ).toMatchObject([{ country: "IT", name: "IT", tier: 1 }]);
    });

    it("counts only this course's sales, inside the range", () => {
      setNow("2026-06-30T15:00:00.000Z");
      const other = createCourse(base.instructor.id, "second");
      sellIn("US", 1_000, { createdAt: "2026-06-23T23:59:59.999Z" });
      sellIn("US", 200, { createdAt: "2026-06-24T00:00:00.000Z" });
      sellIn("US", 30, { courseId: other.id });

      expect(getRevenueByCountry(base.course.id, "7d").gross).toBe(200);
      expect(getRevenueByCountry(base.course.id, "all").gross).toBe(1_200);
    });

    it("leaves free checkouts out of the buyers, and out of the list when a country has no others", () => {
      const ana = enrollStudent(base.course.id);
      sellIn("US", 5_000);
      sellIn("US", 0, { userId: ana.id });
      sellIn("IN", 0, { userId: ana.id });

      expect(getRevenueByCountry(base.course.id, "all")).toMatchObject({
        gross: 5_000,
        countries: [{ country: "US", buyers: 1, gross: 5_000 }],
      });
    });

    it("lists no countries for a course with no sales", () => {
      expect(getRevenueByCountry(base.course.id, "all")).toMatchObject({
        gross: 0,
        countries: [],
        regions: { discounted: { gross: 0, share: 0 } },
      });
    });
  });
});
