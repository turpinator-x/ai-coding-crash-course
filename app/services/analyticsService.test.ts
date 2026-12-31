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
  getAudience,
  getCourseProgress,
  getCountryRevenue,
  getQuizPassRates,
  getCourseRatings,
  getRevenueOverview,
  getStudentRevenue,
  getTopBuyers,
  getUnansweredQuestionCount,
  hasPublishedCourses,
  listCourses,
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
  createdAt = new Date().toISOString(),
  buyerId = base.user.id
) {
  testDb
    .insert(schema.purchases)
    .values({ userId: buyerId, courseId, amountPaid, createdAt })
    .run();
}

function addStudent(email: string) {
  return testDb
    .insert(schema.users)
    .values({ name: email, email, role: schema.UserRole.Student })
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

/** One purchase covering a seat per entry: a redeemer's id, or null if unclaimed. */
function sellTeam(
  buyerId: number,
  courseId: number,
  amountPaid: number,
  seats: (number | null)[],
  createdAt = new Date().toISOString()
) {
  const team = testDb.insert(schema.teams).values({}).returning().get();
  const purchase = testDb
    .insert(schema.purchases)
    .values({ userId: buyerId, courseId, amountPaid, createdAt })
    .returning()
    .get();
  seats.forEach((redeemedByUserId, i) => {
    testDb
      .insert(schema.coupons)
      .values({
        teamId: team.id,
        courseId,
        purchaseId: purchase.id,
        code: `seat-${purchase.id}-${i}`,
        redeemedByUserId,
      })
      .run();
    if (redeemedByUserId !== null) {
      enroll(redeemedByUserId, courseId, createdAt);
    }
  });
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

describe("getAudience", () => {
  it("counts buyers and students separately where seats are involved", () => {
    const [ann, bob] = ["ann", "bob"].map((n) => addStudent(`${n}@x.com`));
    // One buyer, two students who bought nothing.
    sellTeam(base.user.id, base.course.id, 9000, [ann.id, bob.id, null]);

    expect(getAudience(base.instructor.id, "all")).toMatchObject({
      buyers: 1,
      students: 2,
      unredeemedSeats: 1,
    });
  });

  it("counts a person once across several courses", () => {
    const second = addCourse(base.instructor.id, "second");
    for (const course of [base.course, second]) {
      sell(course.id, 1000);
      enroll(base.user.id, course.id);
    }

    expect(getAudience(base.instructor.id, "all")).toMatchObject({
      buyers: 1,
      students: 1,
    });
  });

  it("respects the range and the instructor", () => {
    const old = "2026-01-01T00:00:00.000Z";
    const ann = addStudent("ann@x.com");
    sellTeam(ann.id, base.course.id, 9000, [null], old);
    enroll(ann.id, base.course.id, old);
    const other = addInstructor("other@example.com");
    const otherCourse = addCourse(other.id, "other-course");
    sellTeam(base.user.id, otherCourse.id, 9000, [null, null]);
    enroll(base.user.id, otherCourse.id);

    expect(getAudience(base.instructor.id, "7d")).toEqual({
      buyers: 0,
      students: 0,
      unredeemedSeats: 0,
      revenuePerStudent: null,
    });
    expect(getAudience(null, "all")).toMatchObject({
      buyers: 2,
      students: 2,
      unredeemedSeats: 3,
    });
  });
});

describe("getStudentRevenue", () => {
  it("traces a redeemed seat back to its share of the team purchase", () => {
    const [ann, bob, cat] = ["ann", "bob", "cat"].map((n) =>
      addStudent(`${n}@x.com`)
    );
    // 9000 over three seats is 3000 each, the unclaimed one included.
    sellTeam(base.user.id, base.course.id, 9000, [ann.id, bob.id, null]);
    sell(base.course.id, 5000);
    enroll(base.user.id, base.course.id); // the buyer's own separate seat
    enroll(cat.id, base.course.id); // added without paying

    expect(getStudentRevenue(base.instructor.id, "all")).toEqual(
      new Map([
        [ann.id, 3000],
        [bob.id, 3000],
        [base.user.id, 5000],
        [cat.id, 0],
      ])
    );
    // (3000 + 3000 + 5000 + 0) / 4
    expect(getAudience(base.instructor.id, "all").revenuePerStudent).toBe(2750);
  });

  it("gives a team buyer who enrolled without a seat none of the team money", () => {
    sellTeam(base.user.id, base.course.id, 9000, [null, null]);
    enroll(base.user.id, base.course.id);

    expect(getStudentRevenue(base.instructor.id, "all")).toEqual(
      new Map([[base.user.id, 0]])
    );
  });

  it("follows a seat to a purchase made before the range", () => {
    const ann = addStudent("ann@x.com");
    sellTeam(
      base.user.id,
      base.course.id,
      9000,
      [null],
      "2026-01-01T00:00:00.000Z"
    );
    testDb.update(schema.coupons).set({ redeemedByUserId: ann.id }).run();
    enroll(ann.id, base.course.id);

    expect(getStudentRevenue(base.instructor.id, "7d")).toEqual(
      new Map([[ann.id, 9000]])
    );
  });

  it("leaves out other instructors' courses", () => {
    const other = addInstructor("other@example.com");
    const otherCourse = addCourse(other.id, "other-course");
    sell(otherCourse.id, 9900);
    enroll(base.user.id, otherCourse.id);

    expect(getStudentRevenue(base.instructor.id, "all")).toEqual(new Map());
  });
});

describe("getTopBuyers", () => {
  it("ranks buyers by total spend across the instructor's courses", () => {
    const second = addCourse(base.instructor.id, "second");
    const ann = addStudent("ann@x.com");
    sell(base.course.id, 3000);
    sell(second.id, 3000);
    sell(base.course.id, 5000, undefined, ann.id);
    const other = addInstructor("other@example.com");
    sell(addCourse(other.id, "other-course").id, 9900, undefined, ann.id);

    expect(getTopBuyers(base.instructor.id, "all")).toMatchObject([
      { userId: base.user.id, spend: 6000 },
      { userId: ann.id, spend: 5000 },
    ]);
  });

  it("flags team buyers, including ones who never enrolled", () => {
    const boss = addStudent("boss@x.com");
    const ann = addStudent("ann@x.com");
    sellTeam(boss.id, base.course.id, 9000, [ann.id, null, null]);
    sellTeam(boss.id, base.course.id, 4000, [null, null]);
    sell(base.course.id, 1000);

    expect(getTopBuyers(base.instructor.id, "all")).toEqual([
      {
        userId: boss.id,
        name: "boss@x.com",
        email: "boss@x.com",
        spend: 13000,
        seats: 5,
        unredeemedSeats: 4,
      },
      {
        userId: base.user.id,
        name: "Test User",
        email: "test@example.com",
        spend: 1000,
        seats: 0,
        unredeemedSeats: 0,
      },
    ]);
  });

  it("stops at the ten biggest", () => {
    for (let i = 1; i <= 12; i++) {
      sell(base.course.id, i * 100, undefined, addStudent(`s${i}@x.com`).id);
    }

    const spends = getTopBuyers(base.instructor.id, "all").map((b) => b.spend);
    expect(spends).toEqual([
      1200, 1100, 1000, 900, 800, 700, 600, 500, 400, 300,
    ]);
  });

  it("counts only spend and seats inside the range", () => {
    sellTeam(
      base.user.id,
      base.course.id,
      9000,
      [null],
      "2026-01-01T00:00:00.000Z"
    );
    sell(base.course.id, 50);

    expect(getTopBuyers(base.instructor.id, "7d")).toMatchObject([
      { spend: 50, seats: 0, unredeemedSeats: 0 },
    ]);
  });
});

function ask(courseId: number, createdAt = new Date().toISOString()) {
  const courseModule = testDb
    .insert(schema.modules)
    .values({ courseId, title: "Module", position: 1 })
    .returning()
    .get();
  const lesson = testDb
    .insert(schema.lessons)
    .values({ moduleId: courseModule.id, title: "Lesson", position: 1 })
    .returning()
    .get();
  return testDb
    .insert(schema.comments)
    .values({ lessonId: lesson.id, userId: base.user.id, body: "?", createdAt })
    .returning()
    .get();
}

describe("getUnansweredQuestionCount", () => {
  it("counts open questions in the range on the instructor's courses", () => {
    const other = addInstructor("other@example.com");
    ask(base.course.id);
    ask(base.course.id, "2026-01-01T00:00:00.000Z");
    ask(addCourse(other.id, "other-course").id);
    const answered = ask(base.course.id);
    testDb
      .insert(schema.comments)
      .values({
        lessonId: answered.lessonId,
        userId: base.instructor.id,
        parentId: answered.id,
        body: "!",
      })
      .run();

    expect(getUnansweredQuestionCount(base.instructor.id, "all")).toBe(2);
    expect(getUnansweredQuestionCount(base.instructor.id, "7d")).toBe(1);
    expect(getUnansweredQuestionCount(null, "all")).toBe(3);
  });
});

describe("getCourseRatings", () => {
  function rate(courseId: number, rating: number, updatedAt?: string) {
    const rater = addStudent(`rater-${courseId}-${rating}@x.com`);
    testDb
      .insert(schema.courseRatings)
      .values({ userId: rater.id, courseId, rating, updatedAt })
      .run();
  }

  it("averages each of the instructor's rated courses inside the range", () => {
    const unrated = addCourse(base.instructor.id, "unrated");
    const other = addInstructor("other@example.com");
    rate(addCourse(other.id, "other-course").id, 1);
    rate(base.course.id, 5);
    rate(base.course.id, 4);
    rate(base.course.id, 1, "2026-01-01T00:00:00.000Z");
    rate(unrated.id, 2, "2026-01-01T00:00:00.000Z");

    expect(getCourseRatings(base.instructor.id, "7d")).toEqual([
      {
        courseId: base.course.id,
        title: "Test Course",
        average: 4.5,
        count: 2,
      },
    ]);
  });

  it("is empty when nothing is rated", () => {
    expect(getCourseRatings(base.instructor.id, "all")).toEqual([]);
  });
});

/** Adds one module per entry, with that many lessons. Returns lesson ids in course order. */
function addLessons(courseId: number, ...perModule: number[]) {
  return perModule.flatMap((lessonCount, m) => {
    const courseModule = testDb
      .insert(schema.modules)
      .values({ courseId, title: `Module ${m + 1}`, position: m + 1 })
      .returning()
      .get();
    return Array.from(
      { length: lessonCount },
      (_, i) =>
        testDb
          .insert(schema.lessons)
          .values({
            moduleId: courseModule.id,
            title: `Lesson ${m + 1}.${i + 1}`,
            position: i + 1,
          })
          .returning()
          .get().id
    );
  });
}

function progress(
  userId: number,
  lessonId: number,
  status = schema.LessonProgressStatus.Completed
) {
  testDb
    .insert(schema.lessonProgress)
    .values({ userId, lessonId, status })
    .run();
}

/** An enrolled student who completed the lessons at these positions. */
function learner(name: string, lessonIds: number[], ...positions: number[]) {
  const student = addStudent(`${name}@x.com`);
  enroll(student.id, base.course.id);
  for (const position of positions) progress(student.id, lessonIds[position]);
  return student;
}

function funnel() {
  return getCourseProgress(base.instructor.id, base.course.id)!.modules.flatMap(
    (m) => m.lessons.map((l) => l.reached)
  );
}

describe("getCourseProgress funnel", () => {
  it("counts students who got at least as far as each lesson, descending", () => {
    const ids = addLessons(base.course.id, 2, 2);
    learner("ann", ids, 0, 1, 2, 3);
    learner("bob", ids, 0);
    learner("cat", ids, 0, 1, 2);
    learner("dan", ids);

    expect(funnel()).toEqual([3, 2, 2, 1]);
  });

  it("does not register a skipped lesson as a drop", () => {
    const ids = addLessons(base.course.id, 3);
    learner("ann", ids, 0, 2);
    learner("bob", ids, 2);

    expect(funnel()).toEqual([2, 2, 2]);
  });

  it("counts a lesson in progress as reached, but not one not started", () => {
    const ids = addLessons(base.course.id, 3);
    const ann = learner("ann", ids, 0);
    progress(ann.id, ids[1], schema.LessonProgressStatus.InProgress);
    progress(ann.id, ids[2], schema.LessonProgressStatus.NotStarted);

    expect(funnel()).toEqual([1, 1, 0]);
  });

  it("orders lessons by module and charges each loss to the module they stalled in", () => {
    const ids = addLessons(base.course.id, 2, 2);
    learner("ann", ids, 0, 1, 2, 3);
    learner("bob", ids, 0);
    learner("cat", ids, 0);
    learner("dan", ids);

    expect(
      getCourseProgress(base.instructor.id, base.course.id)!.modules
    ).toMatchObject([
      {
        title: "Module 1",
        reached: 3,
        drop: 2,
        lessons: [
          { title: "Lesson 1.1", reached: 3, drop: 1 },
          { title: "Lesson 1.2", reached: 1, drop: 2 },
        ],
      },
      {
        title: "Module 2",
        reached: 1,
        drop: 0,
        lessons: [
          { reached: 1, drop: 0 },
          { reached: 1, drop: 0 },
        ],
      },
    ]);
  });

  it("ignores progress from people who are not enrolled", () => {
    const ids = addLessons(base.course.id, 2);
    learner("ann", ids, 0);
    progress(base.user.id, ids[1]);

    expect(funnel()).toEqual([1, 0]);
  });
});

describe("getCourseProgress headline figures", () => {
  it("averages lessons completed, apart from how many finished", () => {
    const ids = addLessons(base.course.id, 4);
    learner("ann", ids, 0, 1, 2, 3);
    learner("bob", ids, 0, 1, 2);
    learner("cat", ids, 0, 1, 2);
    const dan = learner("dan", ids);
    progress(dan.id, ids[0], schema.LessonProgressStatus.InProgress);

    // (100 + 75 + 75 + 0) / 4 = 62.5
    expect(getCourseProgress(base.instructor.id, base.course.id)).toMatchObject(
      { students: 4, averageProgress: 63, finished: 1 }
    );
  });

  it("also counts an enrolment marked complete as finished", () => {
    const ids = addLessons(base.course.id, 2);
    learner("ann", ids, 1);
    testDb
      .update(schema.enrollments)
      .set({ completedAt: "2026-06-01T00:00:00.000Z" })
      .run();

    expect(getCourseProgress(base.instructor.id, base.course.id)).toMatchObject(
      { finished: 1, averageProgress: 50 }
    );
  });

  it("has no average without students or without lessons", () => {
    expect(getCourseProgress(base.instructor.id, base.course.id)).toMatchObject(
      { students: 0, averageProgress: null, finished: 0 }
    );

    enroll(base.user.id, base.course.id);
    expect(getCourseProgress(base.instructor.id, base.course.id)).toMatchObject(
      { students: 1, averageProgress: null, finished: 0 }
    );
  });

  it("is null for a course the instructor does not own", () => {
    const other = addInstructor("other@example.com");

    expect(getCourseProgress(other.id, base.course.id)).toBeNull();
    expect(getCourseProgress(null, base.course.id)).not.toBeNull();
  });
});

describe("listCourses", () => {
  it("lists the instructor's courses, published first then by title", () => {
    addCourse(base.instructor.id, "aaa-draft", schema.CourseStatus.Draft);
    addCourse(base.instructor.id, "zzz");
    addCourse(addInstructor("other@example.com").id, "other-course");

    expect(listCourses(base.instructor.id).map((c) => c.title)).toEqual([
      "Test Course",
      "zzz",
      "aaa-draft",
    ]);
    expect(listCourses(null)).toHaveLength(4);
  });
});

function addQuiz(lessonId: number, title = "Quiz") {
  return testDb
    .insert(schema.quizzes)
    .values({ lessonId, title, passingScore: 0.7 })
    .returning()
    .get();
}

function attempt(
  userId: number,
  quizId: number,
  score: number,
  attemptedAt = new Date().toISOString()
) {
  testDb
    .insert(schema.quizAttempts)
    .values({ userId, quizId, score, passed: score >= 0.7, attemptedAt })
    .run();
}

describe("getQuizPassRates", () => {
  const rates = (range: "7d" | "all" = "all") =>
    getQuizPassRates(base.instructor.id, base.course.id, range);

  it("counts each student once, by their best attempt", () => {
    const [lesson] = addLessons(base.course.id, 1);
    const quiz = addQuiz(lesson);
    const ann = learner("ann", [lesson]);
    const bob = learner("bob", [lesson]);
    const cat = learner("cat", [lesson]);
    attempt(ann.id, quiz.id, 0.4);
    attempt(ann.id, quiz.id, 0.9);
    attempt(bob.id, quiz.id, 0.8);
    attempt(bob.id, quiz.id, 0.2); // a worse retake changes nothing
    attempt(cat.id, quiz.id, 0.5);

    expect(rates()).toEqual([
      {
        quizId: quiz.id,
        title: "Quiz",
        lessonTitle: "Lesson 1.1",
        attempted: 3,
        passed: 2,
        passRate: 67,
      },
    ]);
  });

  it("uses only attempts inside the range", () => {
    const [lesson] = addLessons(base.course.id, 1);
    const quiz = addQuiz(lesson);
    const ann = learner("ann", [lesson]);
    attempt(ann.id, quiz.id, 0.9, "2026-01-01T00:00:00.000Z");
    attempt(ann.id, quiz.id, 0.1);

    expect(rates("7d")).toMatchObject([{ attempted: 1, passed: 0 }]);
    expect(rates("all")).toMatchObject([{ attempted: 1, passed: 1 }]);
  });

  it("lists an unattempted quiz without a rate, in teaching order", () => {
    const [first, second] = addLessons(base.course.id, 1, 1);
    addQuiz(second, "Later");
    addQuiz(first, "Earlier");
    attempt(base.user.id, addQuiz(first, "Outsider").id, 1); // not enrolled

    expect(rates()).toMatchObject([
      { title: "Earlier", attempted: 0, passRate: null },
      { title: "Outsider", attempted: 0, passRate: null },
      { title: "Later", attempted: 0, passRate: null },
    ]);
  });

  it("is empty without quizzes and null for someone else's course", () => {
    const other = addInstructor("other@example.com");

    expect(rates()).toEqual([]);
    expect(getQuizPassRates(other.id, base.course.id, "all")).toBeNull();
  });
});

describe("getCountryRevenue", () => {
  function sellFrom(
    country: string | null,
    amountPaid: number,
    createdAt = new Date().toISOString(),
    courseId = base.course.id
  ) {
    testDb
      .insert(schema.purchases)
      .values({
        userId: base.user.id,
        courseId,
        amountPaid,
        country,
        createdAt,
      })
      .run();
  }

  it("totals revenue by country, biggest first, including unrecorded ones", () => {
    sellFrom("US", 5000);
    sellFrom("IN", 2500);
    sellFrom("IN", 2500);
    sellFrom("NG", 1500);
    sellFrom(null, 700);
    sellFrom("US", 9900, undefined, addCourse(base.instructor.id, "x").id);

    expect(
      getCountryRevenue(base.instructor.id, base.course.id, "all")
    ).toEqual({
      pppEnabled: true,
      total: 12200,
      pppRevenue: 6500,
      countries: [
        { country: "IN", revenue: 5000, sales: 2, discounted: true },
        { country: "US", revenue: 5000, sales: 1, discounted: false },
        { country: "NG", revenue: 1500, sales: 1, discounted: true },
        { country: null, revenue: 700, sales: 1, discounted: false },
      ],
    });
  });

  it("respects the range", () => {
    sellFrom("US", 5000, "2026-01-01T00:00:00.000Z");

    expect(
      getCountryRevenue(base.instructor.id, base.course.id, "7d")
    ).toMatchObject({ total: 0, pppRevenue: 0, countries: [] });
  });

  it("is null for someone else's course", () => {
    const other = addInstructor("other@example.com");

    expect(getCountryRevenue(other.id, base.course.id, "all")).toBeNull();
  });
});
