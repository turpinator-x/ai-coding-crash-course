import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  sql,
  sum,
} from "drizzle-orm";
import { db } from "~/db";
import {
  coupons,
  courses,
  enrollments,
  lessonProgress,
  lessons,
  modules,
  purchases,
  quizAttempts,
  quizzes,
  users,
  CourseStatus,
  LessonProgressStatus,
} from "~/db/schema";
import { getUnansweredQuestions } from "~/services/commentService";
import { getCourseRatingSummaries } from "~/services/courseRatingService";
import { getDiscountForCountry } from "~/lib/ppp";
import { PLATFORM_FEE_RATE, type AnalyticsRange } from "~/lib/analytics";

// ─── Analytics Service ───
// Aggregates for the instructor analytics page. Every query is grouped SQL —
// never a loop over per-student helpers.
//
// A null instructorId means "all instructors" (the admin's platform view).
// Uses positional parameters (project convention).

const DAY_MS = 86_400_000;
const TOP_BUYER_LIMIT = 10;

const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90, all: null } as const;

/** Earliest timestamp inside the range, inclusive. Null means no lower bound. */
function rangeCutoff(range: AnalyticsRange) {
  const days = RANGE_DAYS[range];
  return days === null
    ? null
    : new Date(Date.now() - days * DAY_MS).toISOString();
}

function ownedBy(instructorId: number | null) {
  return instructorId === null
    ? undefined
    : eq(courses.instructorId, instructorId);
}

function purchasedWithin(cutoff: string | null) {
  return cutoff === null ? undefined : gte(purchases.createdAt, cutoff);
}

function enrolledWithin(cutoff: string | null) {
  return cutoff === null ? undefined : gte(enrollments.enrolledAt, cutoff);
}

/** Seats minted by each team purchase. Individual purchases have no row. */
function seatsByPurchase() {
  return db
    .select({
      purchaseId: coupons.purchaseId,
      seats: count().as("seats"),
      unredeemed: sql<number>`sum(${coupons.redeemedByUserId} is null)`.as(
        "unredeemed"
      ),
    })
    .from(coupons)
    .groupBy(coupons.purchaseId)
    .as("seats_by_purchase");
}

/** UTC days (YYYY-MM-DD) or months (YYYY-MM) from start to now, inclusive. */
function periodsSince(start: string, length: 7 | 10) {
  const periods: string[] = [];
  const cursor = new Date(start.slice(0, length));
  const last = new Date().toISOString().slice(0, length);

  while (cursor.toISOString().slice(0, length) <= last) {
    periods.push(cursor.toISOString().slice(0, length));
    if (length === 10) cursor.setUTCDate(cursor.getUTCDate() + 1);
    else cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return periods;
}

/**
 * Gross, platform fee and net earnings in cents, with gross over time: one
 * point per day for a bounded range, one per month for all time. Periods with
 * no sales are included as zero.
 */
export function getRevenueOverview(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const cutoff = rangeCutoff(range);
  const length = cutoff === null ? 7 : 10;
  const period = sql<string>`substr(${purchases.createdAt}, 1, ${sql.raw(String(length))})`;

  const rows = db
    .select({
      date: period,
      gross: sum(purchases.amountPaid).mapWith(Number),
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(and(ownedBy(instructorId), purchasedWithin(cutoff)))
    .groupBy(period)
    .orderBy(period)
    .all();

  const byDate = new Map(rows.map((row) => [row.date, row.gross]));
  const start = cutoff ?? rows[0]?.date;
  const series = start
    ? periodsSince(start, length).map((date) => ({
        date,
        gross: byDate.get(date) ?? 0,
      }))
    : [];

  const gross = rows.reduce((total, row) => total + row.gross, 0);
  const fee = Math.round(gross * PLATFORM_FEE_RATE);
  return { gross, fee, net: gross - fee, series };
}

/**
 * Cents attributable to each student enrolled inside the range: what they paid
 * for themselves, plus an equal share of the team purchase behind any seat they
 * redeemed. The purchase may predate the range. Shares are not rounded.
 */
export function getStudentRevenue(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const enrolled = and(
    ownedBy(instructorId),
    enrolledWithin(rangeCutoff(range))
  );
  const seats = seatsByPurchase();

  const own = db
    .select({
      userId: enrollments.userId,
      // A team purchase pays for seats, not for the buyer as a student.
      revenue: sql<number>`total(case when ${seats.seats} is null then ${purchases.amountPaid} end)`,
    })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .leftJoin(
      purchases,
      and(
        eq(purchases.userId, enrollments.userId),
        eq(purchases.courseId, enrollments.courseId)
      )
    )
    .leftJoin(seats, eq(seats.purchaseId, purchases.id))
    .where(enrolled)
    .groupBy(enrollments.userId)
    .all();

  const redeemed = db
    .select({
      userId: enrollments.userId,
      revenue: sql<number>`total(1.0 * ${purchases.amountPaid} / ${seats.seats})`,
    })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .innerJoin(
      coupons,
      and(
        eq(coupons.redeemedByUserId, enrollments.userId),
        eq(coupons.courseId, enrollments.courseId)
      )
    )
    .innerJoin(purchases, eq(coupons.purchaseId, purchases.id))
    .innerJoin(seats, eq(seats.purchaseId, purchases.id))
    .where(enrolled)
    .groupBy(enrollments.userId)
    .all();

  const revenue = new Map(own.map((row) => [row.userId, row.revenue]));
  for (const row of redeemed) {
    revenue.set(row.userId, (revenue.get(row.userId) ?? 0) + row.revenue);
  }
  return revenue;
}

/**
 * Buyers (people with a purchase) and students (people enrolled) are different
 * sets: a team buyer need not enrol, and a seat redeemer never buys. Unredeemed
 * seats are those never claimed, from purchases inside the range.
 */
export function getAudience(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const cutoff = rangeCutoff(range);
  const inPurchases = and(ownedBy(instructorId), purchasedWithin(cutoff));

  const { buyers } = db
    .select({ buyers: countDistinct(purchases.userId) })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(inPurchases)
    .get()!;

  const { students } = db
    .select({ students: countDistinct(enrollments.userId) })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(and(ownedBy(instructorId), enrolledWithin(cutoff)))
    .get()!;

  const { unredeemedSeats } = db
    .select({ unredeemedSeats: count() })
    .from(coupons)
    .innerJoin(purchases, eq(coupons.purchaseId, purchases.id))
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(and(inPurchases, isNull(coupons.redeemedByUserId)))
    .get()!;

  const attributed = [...getStudentRevenue(instructorId, range).values()];
  const revenuePerStudent = attributed.length
    ? Math.round(
        attributed.reduce((total, cents) => total + cents, 0) /
          attributed.length
      )
    : null;

  return { buyers, students, unredeemedSeats, revenuePerStudent };
}

/**
 * The biggest buyers by total spend inside the range, whether or not they ever
 * enrolled. A buyer with any seats is a team buyer.
 */
export function getTopBuyers(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const seats = seatsByPurchase();
  const spend = sum(purchases.amountPaid).mapWith(Number);

  return db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      spend,
      seats: sql<number>`coalesce(sum(${seats.seats}), 0)`,
      unredeemedSeats: sql<number>`coalesce(sum(${seats.unredeemed}), 0)`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .innerJoin(users, eq(purchases.userId, users.id))
    .leftJoin(seats, eq(seats.purchaseId, purchases.id))
    .where(and(ownedBy(instructorId), purchasedWithin(rangeCutoff(range))))
    .groupBy(users.id)
    .orderBy(desc(spend), asc(users.id))
    .limit(TOP_BUYER_LIMIT)
    .all();
}

/** Questions asked inside the range that still have no staff reply. */
export function getUnansweredQuestionCount(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const cutoff = rangeCutoff(range);
  return getUnansweredQuestions(instructorId).filter(
    (question) => cutoff === null || question.createdAt >= cutoff
  ).length;
}

/** Courses rated inside the range, by title. Unrated courses are left out. */
export function getCourseRatings(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const owned = db
    .select({ id: courses.id, title: courses.title })
    .from(courses)
    .where(ownedBy(instructorId))
    .orderBy(asc(courses.title))
    .all();
  const summaries = getCourseRatingSummaries(
    owned.map((course) => course.id),
    rangeCutoff(range)
  );

  return owned.flatMap(({ id, title }) => {
    const { average, count } = summaries.get(id)!;
    return average === null ? [] : [{ courseId: id, title, average, count }];
  });
}

export function hasPublishedCourses(instructorId: number | null) {
  return (
    db
      .select({ id: courses.id })
      .from(courses)
      .where(
        and(ownedBy(instructorId), eq(courses.status, CourseStatus.Published))
      )
      .limit(1)
      .get() !== undefined
  );
}

/** Every course the instructor owns, published ones first. */
export function listCourses(instructorId: number | null) {
  return db
    .select({ id: courses.id, title: courses.title })
    .from(courses)
    .where(ownedBy(instructorId))
    .orderBy(
      sql`${courses.status} != ${CourseStatus.Published}`,
      asc(courses.title)
    )
    .all();
}

/** The course, if it is one the instructor may see. */
function findCourse(instructorId: number | null, courseId: number) {
  return db
    .select({ id: courses.id, pppEnabled: courses.pppEnabled })
    .from(courses)
    .where(and(eq(courses.id, courseId), ownedBy(instructorId)))
    .get();
}

function enrolledIn(courseId: number) {
  return db
    .select({ userId: enrollments.userId })
    .from(enrollments)
    .where(eq(enrollments.courseId, courseId));
}

/** The course's lessons in teaching order, numbered from 1. */
function orderedLessons(courseId: number) {
  return db
    .select({
      lessonId: sql<number>`${lessons.id}`.as("outline_lesson_id"),
      title: sql<string>`${lessons.title}`.as("lesson_title"),
      moduleId: sql<number>`${modules.id}`.as("module_id"),
      moduleTitle: sql<string>`${modules.title}`.as("module_title"),
      ordinal:
        sql<number>`row_number() over (order by ${modules.position}, ${modules.id}, ${lessons.position}, ${lessons.id})`.as(
          "ordinal"
        ),
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(eq(modules.courseId, courseId))
    .as("ordered_lessons");
}

/**
 * How far enrolled students got through one course, all time: lesson progress
 * has no start timestamp, so it cannot be cut to a range. Null if the course is
 * not the instructor's.
 *
 * A lesson's `reached` counts students who got at least that far (started or
 * completed it, or anything later), so the series only descends. `drop` is how
 * many were lost entering it; for the first lesson, those who never started.
 */
export function getCourseProgress(
  instructorId: number | null,
  courseId: number
) {
  if (!findCourse(instructorId, courseId)) return null;

  const ordered = orderedLessons(courseId);
  const outline = db.select().from(ordered).orderBy(asc(ordered.ordinal)).all();

  const enrolled = db
    .select({
      userId: enrollments.userId,
      completedAt: enrollments.completedAt,
    })
    .from(enrollments)
    .where(eq(enrollments.courseId, courseId))
    .all();

  const perStudent = db
    .select({
      userId: lessonProgress.userId,
      furthest: sql<number>`max(${ordered.ordinal})`,
      completed: sql<number>`count(distinct case when ${lessonProgress.status} = ${LessonProgressStatus.Completed} then ${lessonProgress.lessonId} end)`,
    })
    .from(lessonProgress)
    .innerJoin(ordered, eq(ordered.lessonId, lessonProgress.lessonId))
    .where(
      and(
        inArray(lessonProgress.status, [
          LessonProgressStatus.InProgress,
          LessonProgressStatus.Completed,
        ]),
        inArray(lessonProgress.userId, enrolledIn(courseId))
      )
    )
    .groupBy(lessonProgress.userId)
    .all();

  const byUser = new Map(perStudent.map((row) => [row.userId, row]));
  const markedComplete = new Set(
    enrolled.filter((e) => e.completedAt !== null).map((e) => e.userId)
  );
  const studentIds = [...new Set(enrolled.map((e) => e.userId))];
  const students = studentIds.length;

  const finished = studentIds.filter(
    (id) =>
      markedComplete.has(id) ||
      (outline.length > 0 && byUser.get(id)?.completed === outline.length)
  ).length;

  const completedTotal = perStudent.reduce(
    (total, row) => total + row.completed,
    0
  );
  const averageProgress =
    students && outline.length
      ? Math.round((completedTotal * 100) / (students * outline.length))
      : null;

  const courseModules: {
    id: number;
    title: string;
    reached: number;
    drop: number;
    lessons: { id: number; title: string; reached: number; drop: number }[];
  }[] = [];
  let previous = students;

  for (const lesson of outline) {
    const reached = perStudent.filter(
      (row) => row.furthest >= lesson.ordinal
    ).length;
    const drop = previous - reached;
    previous = reached;

    let current = courseModules.at(-1);
    if (current?.id !== lesson.moduleId) {
      current = {
        id: lesson.moduleId,
        title: lesson.moduleTitle,
        reached,
        drop: 0,
        lessons: [],
      };
      courseModules.push(current);
    }
    current.lessons.push({
      id: lesson.lessonId,
      title: lesson.title,
      reached,
      drop,
    });
  }

  // A module loses those who reached it but not the next one, so stalling on
  // its last lesson counts against it rather than the module that follows.
  courseModules.forEach((courseModule, i) => {
    const survivors =
      courseModules[i + 1]?.reached ?? courseModule.lessons.at(-1)!.reached;
    courseModule.drop = courseModule.reached - survivors;
  });

  return { students, averageProgress, finished, modules: courseModules };
}

/**
 * Each quiz in the course with how many enrolled students attempted it inside
 * the range and how many of them passed, judged on their best attempt. Quizzes
 * come in teaching order. Null if the course is not the instructor's.
 */
export function getQuizPassRates(
  instructorId: number | null,
  courseId: number,
  range: AnalyticsRange
) {
  if (!findCourse(instructorId, courseId)) return null;
  const cutoff = rangeCutoff(range);

  // SQLite takes the bare `passed` from the row that holds max(score).
  const best = db
    .select({
      quizId: quizAttempts.quizId,
      score: sql<number>`max(${quizAttempts.score})`.as("best_score"),
      passed: sql<number>`${quizAttempts.passed}`.as("best_passed"),
    })
    .from(quizAttempts)
    .where(
      and(
        inArray(quizAttempts.userId, enrolledIn(courseId)),
        cutoff === null ? undefined : gte(quizAttempts.attemptedAt, cutoff)
      )
    )
    .groupBy(quizAttempts.quizId, quizAttempts.userId)
    .as("best_attempts");

  return db
    .select({
      quizId: quizzes.id,
      title: quizzes.title,
      lessonTitle: lessons.title,
      attempted: count(best.quizId),
      passed: sql<number>`total(${best.passed})`,
    })
    .from(quizzes)
    .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .leftJoin(best, eq(best.quizId, quizzes.id))
    .where(eq(modules.courseId, courseId))
    .groupBy(quizzes.id)
    .orderBy(
      asc(modules.position),
      asc(modules.id),
      asc(lessons.position),
      asc(lessons.id),
      asc(quizzes.id)
    )
    .all()
    .map((quiz) => ({
      ...quiz,
      passRate: quiz.attempted
        ? Math.round((quiz.passed * 100) / quiz.attempted)
        : null,
    }));
}

/**
 * One course's revenue by buyer country, biggest first. A country is
 * "discounted" if it sits in a PPP tier today; what a past buyer was actually
 * given off is not recorded. Null if the course is not the instructor's.
 */
export function getCountryRevenue(
  instructorId: number | null,
  courseId: number,
  range: AnalyticsRange
) {
  const course = findCourse(instructorId, courseId);
  if (!course) return null;
  const revenue = sum(purchases.amountPaid).mapWith(Number);

  const countries = db
    .select({ country: purchases.country, revenue, sales: count() })
    .from(purchases)
    .where(
      and(eq(purchases.courseId, courseId), purchasedWithin(rangeCutoff(range)))
    )
    .groupBy(purchases.country)
    .orderBy(desc(revenue), asc(purchases.country))
    .all()
    .map((row) => ({
      ...row,
      discounted: getDiscountForCountry(row.country) > 0,
    }));

  const totalOf = (rows: typeof countries) =>
    rows.reduce((total, row) => total + row.revenue, 0);

  return {
    pppEnabled: course.pppEnabled,
    total: totalOf(countries),
    discounted: totalOf(countries.filter((row) => row.discounted)),
    countries,
  };
}
