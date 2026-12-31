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
  getAudienceCounts,
  getAverageRevenuePerStudent,
  getRatings,
  getUnansweredQuestionCounts,
  getTopBuyers,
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
    createdAt = new Date().toISOString()
  ) {
    return testDb
      .insert(schema.purchases)
      .values({ userId, courseId, amountPaid, createdAt })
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

    it("is empty when nothing has sold", () => {
      expect(getTopBuyers(base.instructor.id, "all")).toEqual([]);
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
