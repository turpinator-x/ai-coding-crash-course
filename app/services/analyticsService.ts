import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { db } from "~/db";
import {
  coupons,
  courseRatings,
  courses,
  CourseStatus,
  enrollments,
  lessonProgress,
  LessonProgressStatus,
  lessons,
  modules,
  purchases,
  quizAttempts,
  quizzes,
  UserRole,
  users,
} from "~/db/schema";
import { PLATFORM_FEE_RATE, type AnalyticsRange } from "~/lib/analytics";
import { COUNTRIES, getTierForCountry, type PppTier } from "~/lib/ppp";
import { getUnansweredQuestions } from "~/services/commentService";

// ─── Analytics Service ───
// Aggregate queries behind the instructor analytics page. Do not loop over
// per-student helpers from other services: aggregate in SQL. Unanswered
// questions are the exception, counted from the list commentService returns.
//
// An instructorId of null means "all instructors" (the admin view).
// Uses positional parameters (project convention).

const RANGE_DAYS: Record<Exclude<AnalyticsRange, "all">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

/**
 * The first instant inside a range, or null for all time. Ranges are whole UTC
 * days ending with today, so they line up with the chart's daily bars. Compare
 * with >=: a row exactly on the cutoff is inside the range.
 */
function getRangeCutoff(range: AnalyticsRange): Date | null {
  if (range === "all") return null;

  const cutoff = new Date();
  cutoff.setUTCHours(0, 0, 0, 0);
  cutoff.setUTCDate(cutoff.getUTCDate() - (RANGE_DAYS[range] - 1));
  return cutoff;
}

/** Limits a query to one instructor's courses. Null leaves it unlimited. */
function taughtBy(instructorId: number | null) {
  return instructorId === null
    ? undefined
    : eq(courses.instructorId, instructorId);
}

/** Limits a query to rows whose timestamp is inside the range. */
function inRange(timestamp: SQLiteColumn, range: AnalyticsRange) {
  const cutoff = getRangeCutoff(range);
  return cutoff ? gte(timestamp, cutoff.toISOString()) : undefined;
}

/**
 * The order a course's lessons are taught in. Everything that lists or numbers
 * lessons uses it, because the drop-off funnel depends on them agreeing.
 */
function courseLessonOrder() {
  return [modules.position, modules.id, lessons.position, lessons.id];
}

/**
 * A free course still records a purchase at checkout. Nobody paid for it, so it
 * is not a sale and does not make its student a buyer.
 */
function isPaid() {
  return gt(purchases.amountPaid, 0);
}

/** Which sales count: paid, for the instructor's own courses, in the range. */
function salesFilter(instructorId: number | null, range: AnalyticsRange) {
  return and(
    isPaid(),
    taughtBy(instructorId),
    inRange(purchases.createdAt, range)
  );
}

/** Gross sales, the platform's fee, and what is left, in cents. */
export function getRevenueSummary(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const row = db
    .select({ gross: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)` })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(salesFilter(instructorId, range))
    .get();

  const gross = row?.gross ?? 0;
  const fee = Math.round(gross * PLATFORM_FEE_RATE);

  return { gross, fee, net: gross - fee };
}

/**
 * Gross revenue per UTC day, or per UTC month for all time. Periods with no
 * sales are included as zero so quiet stretches stay visible. When nothing
 * sold in the range there are no points at all.
 */
export function getRevenueOverTime(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const interval: "day" | "month" = range === "all" ? "month" : "day";
  // Length of the ISO timestamp prefix naming the period: 2026-01 or 2026-01-31.
  const periodLength = interval === "month" ? 7 : 10;
  const period = sql<string>`substr(${purchases.createdAt}, 1, ${sql.raw(String(periodLength))})`;

  const rows = db
    .select({ period, gross: sql<number>`sum(${purchases.amountPaid})` })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(salesFilter(instructorId, range))
    .groupBy(period)
    .orderBy(period)
    .all();

  if (rows.length === 0) return { interval, points: [] };

  const grossByPeriod = new Map(rows.map((row) => [row.period, row.gross]));
  const cursor = getRangeCutoff(range) ?? new Date(`${rows[0].period}-01`);
  const now = new Date();
  const points: { period: string; gross: number }[] = [];

  while (cursor <= now) {
    const key = cursor.toISOString().slice(0, periodLength);
    points.push({ period: key, gross: grossByPeriod.get(key) ?? 0 });

    if (interval === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return { interval, points };
}

/** Which enrolments count: in the instructor's own courses, inside the range. */
function enrollmentsFilter(instructorId: number | null, range: AnalyticsRange) {
  return and(taughtBy(instructorId), inRange(enrollments.enrolledAt, range));
}

/**
 * Distinct people who paid, and distinct people enrolled. Neither contains the
 * other: a team purchase is one buyer with several seats, and redeeming a seat
 * or joining a free course enrols a student who never paid.
 */
export function getAudienceCounts(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const buyers = db
    .select({ count: countDistinct(purchases.userId) })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(salesFilter(instructorId, range))
    .get();

  const students = db
    .select({ count: countDistinct(enrollments.userId) })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(enrollmentsFilter(instructorId, range))
    .get();

  return { buyers: buyers?.count ?? 0, students: students?.count ?? 0 };
}

/**
 * Seats per team purchase, one row per purchase. Always join this rather than
 * the coupons themselves: one row per seat would multiply the amount paid. A
 * purchase missing from here is a personal one.
 */
function seatsByPurchase() {
  return db
    .select({
      purchaseId: coupons.purchaseId,
      seats: count().as("seats"),
      unredeemed:
        sql<number>`sum(case when ${coupons.redeemedByUserId} is null then 1 else 0 end)`.as(
          "unredeemed"
        ),
    })
    .from(coupons)
    .groupBy(coupons.purchaseId)
    .as("purchase_seats");
}

/**
 * Average paid per student enrolled in the range, in cents, or null when there
 * are none. Each enrolment is credited with the student's own purchases of that
 * course plus an equal share of the team purchase behind any seat they
 * redeemed. Shares of unclaimed seats go to nobody.
 *
 * The range applies to the enrolment, so a payment made just before it counts.
 */
export function getAverageRevenuePerStudent(
  instructorId: number | null,
  range: AnalyticsRange
): number | null {
  // Distinct, because the schema does not stop someone being enrolled twice.
  const enrolled = db
    .selectDistinct({
      userId: enrollments.userId,
      courseId: enrollments.courseId,
    })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(enrollmentsFilter(instructorId, range))
    .as("enrolled");

  const purchaseSeats = seatsByPurchase();
  const personal = db
    .select({
      userId: purchases.userId,
      courseId: purchases.courseId,
      amount: sql<number>`sum(${purchases.amountPaid})`.as("personal_amount"),
    })
    .from(purchases)
    .leftJoin(purchaseSeats, eq(purchaseSeats.purchaseId, purchases.id))
    .where(isNull(purchaseSeats.purchaseId))
    .groupBy(purchases.userId, purchases.courseId)
    .as("personal");

  const redeemed = db
    .select({
      userId: coupons.redeemedByUserId,
      courseId: coupons.courseId,
      amount:
        sql<number>`sum(1.0 * ${purchases.amountPaid} / ${purchaseSeats.seats})`.as(
          "redeemed_amount"
        ),
    })
    .from(coupons)
    .innerJoin(purchases, eq(coupons.purchaseId, purchases.id))
    .innerJoin(purchaseSeats, eq(purchaseSeats.purchaseId, purchases.id))
    .where(isNotNull(coupons.redeemedByUserId))
    .groupBy(coupons.redeemedByUserId, coupons.courseId)
    .as("redeemed");

  const row = db
    .select({
      students: countDistinct(enrolled.userId),
      revenue: sql<number>`coalesce(sum(coalesce(${personal.amount}, 0) + coalesce(${redeemed.amount}, 0)), 0)`,
    })
    .from(enrolled)
    .leftJoin(
      personal,
      and(
        eq(personal.userId, enrolled.userId),
        eq(personal.courseId, enrolled.courseId)
      )
    )
    .leftJoin(
      redeemed,
      and(
        eq(redeemed.userId, enrolled.userId),
        eq(redeemed.courseId, enrolled.courseId)
      )
    )
    .get();

  if (!row || row.students === 0) return null;
  return Math.round(row.revenue / row.students);
}

const TOP_BUYERS_LIMIT = 10;

/**
 * The biggest buyers by total spend, whether or not they ever enrolled. Seats
 * are the ones on their team purchases, so 0 means they bought only for
 * themselves; an unredeemed seat is one nobody has claimed yet.
 */
export function getTopBuyers(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const purchaseSeats = seatsByPurchase();
  const spent = sql<number>`sum(${purchases.amountPaid})`;

  return db
    .select({
      userId: users.id,
      name: users.name,
      avatarUrl: users.avatarUrl,
      spent,
      seats: sql<number>`coalesce(sum(${purchaseSeats.seats}), 0)`,
      unredeemedSeats: sql<number>`coalesce(sum(${purchaseSeats.unredeemed}), 0)`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .innerJoin(users, eq(purchases.userId, users.id))
    .leftJoin(purchaseSeats, eq(purchaseSeats.purchaseId, purchases.id))
    .where(salesFilter(instructorId, range))
    .groupBy(users.id)
    .orderBy(desc(spent), users.id)
    .limit(TOP_BUYERS_LIMIT)
    .all();
}

/**
 * Seats bought by teams and how many nobody has claimed, whoever the buyer.
 * All time only: a seat stays unclaimed however long ago it was bought.
 */
export function getTeamSeatCounts(instructorId: number | null) {
  const row = db
    .select({
      seats: count(),
      unredeemed: sql<number>`count(case when ${coupons.redeemedByUserId} is null then 1 end)`,
    })
    .from(coupons)
    .innerJoin(courses, eq(coupons.courseId, courses.id))
    .where(taughtBy(instructorId))
    .get();

  return { seats: row?.seats ?? 0, unredeemed: row?.unredeemed ?? 0 };
}

/**
 * Student questions with no staff reply: those asked inside the range, and
 * every one still waiting, so a narrow range cannot hide the oldest.
 */
export function getUnansweredQuestionCounts(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const cutoff = getRangeCutoff(range)?.toISOString();
  const waiting = getUnansweredQuestions(instructorId);
  const recent = cutoff
    ? waiting.filter((question) => question.createdAt >= cutoff)
    : waiting;

  return { inRange: recent.length, allTime: waiting.length };
}

/**
 * Star ratings overall and per rated course, most rated first, with averages
 * to one decimal place. Changing a rating replaces it, so each one is dated by
 * its last change.
 */
export function getRatings(instructorId: number | null, range: AnalyticsRange) {
  const total = sql<number>`sum(${courseRatings.rating})`;

  const rows = db
    .select({
      courseId: courses.id,
      title: courses.title,
      total,
      count: count(),
    })
    .from(courseRatings)
    .innerJoin(courses, eq(courseRatings.courseId, courses.id))
    .where(and(taughtBy(instructorId), inRange(courseRatings.updatedAt, range)))
    .groupBy(courses.id)
    .orderBy(desc(count()), courses.title)
    .all();

  const toAverage = (stars: number, ratings: number) =>
    Math.round((stars / ratings) * 10) / 10;
  const stars = rows.reduce((sum, row) => sum + row.total, 0);
  const ratings = rows.reduce((sum, row) => sum + row.count, 0);

  return {
    average: ratings === 0 ? null : toAverage(stars, ratings),
    count: ratings,
    courses: rows.map(({ courseId, title, total, count }) => ({
      courseId,
      title,
      average: toAverage(total, count),
      count,
    })),
  };
}

/**
 * Everyone an admin can pick: people with the instructor role, and anyone else
 * who owns a course, since changing a role does not move the courses.
 */
export function getInstructorOptions() {
  return db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(
      or(
        eq(users.role, UserRole.Instructor),
        inArray(users.id, db.select({ id: courses.instructorId }).from(courses))
      )
    )
    .orderBy(users.id)
    .all();
}

/**
 * Whether an instructor has nothing to analyse yet: no published course, and
 * no purchases either (free ones included), so someone who has archived
 * everything keeps their history.
 */
export function needsFirstCourse(instructorId: number): boolean {
  const activeCourse = db
    .select({ id: courses.id })
    .from(courses)
    .leftJoin(purchases, eq(purchases.courseId, courses.id))
    .where(
      and(
        eq(courses.instructorId, instructorId),
        or(eq(courses.status, CourseStatus.Published), isNotNull(purchases.id))
      )
    )
    .limit(1)
    .get();

  return activeCourse === undefined;
}

/**
 * How far each enrolled student has got, one row per student. Lessons are
 * counted course-wide from 1, so `furthest` is comparable across modules; it is
 * 0 for someone who has not started.
 */
function getStudentStandings(courseId: number) {
  const courseLessons = db
    .select({
      id: lessons.id,
      number:
        sql<number>`row_number() over (order by ${sql.join(courseLessonOrder(), sql`, `)})`.as(
          "number"
        ),
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(eq(modules.courseId, courseId))
    .as("course_lessons");

  return db
    .select({
      completed: sql<number>`count(distinct case when ${lessonProgress.status} = ${LessonProgressStatus.Completed} then ${courseLessons.id} end)`,
      furthest: sql<number>`coalesce(max(case when ${lessonProgress.status} in (${LessonProgressStatus.InProgress}, ${LessonProgressStatus.Completed}) then ${courseLessons.number} end), 0)`,
      markedComplete: sql<number>`max(${enrollments.completedAt} is not null)`,
    })
    .from(enrollments)
    .leftJoin(lessonProgress, eq(lessonProgress.userId, enrollments.userId))
    .leftJoin(courseLessons, eq(courseLessons.id, lessonProgress.lessonId))
    .where(eq(enrollments.courseId, courseId))
    .groupBy(enrollments.userId)
    .all();
}

/**
 * Whether a course's enrolled students are finishing it, and where they stop.
 * All time only: lesson progress has no start date, so it cannot be limited to
 * a range.
 *
 * - averageProgress is a fraction from 0 to 1, or null when there are no
 *   students or no lessons to average.
 * - finished counts students with every lesson completed, or whose enrolment is
 *   marked complete.
 * - A lesson's `reached` counts students who got at least that far, so it only
 *   ever descends. Its `drop` is how many of the previous lesson's students
 *   (for the first lesson, of everyone enrolled) did not reach it.
 * - A module's `drop` is how many reached it but not the next module or, for
 *   the last one, have not finished the course.
 * - largestDropLessonId is null when no single lesson has the largest drop.
 */
export function getCourseProgress(courseId: number) {
  const courseLessons = db
    .select({
      id: lessons.id,
      title: lessons.title,
      moduleId: modules.id,
      moduleTitle: modules.title,
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(eq(modules.courseId, courseId))
    .orderBy(...courseLessonOrder())
    .all();
  const lessonCount = courseLessons.length;

  const students = getStudentStandings(courseId).map((standing) => ({
    ...standing,
    finished:
      standing.markedComplete === 1 ||
      (lessonCount > 0 && standing.completed === lessonCount),
  }));
  const enrolled = students.length;
  const completedLessons = students.reduce(
    (total, { completed }) => total + completed,
    0
  );

  const funnelLessons = courseLessons.map((lesson, index) => ({
    ...lesson,
    number: index + 1,
    reached: students.filter(({ furthest }) => furthest > index).length,
    drop: students.filter(({ furthest }) => furthest === index).length,
  }));

  // From the lessons rather than the modules table, so a module with no lessons
  // is left out: nobody can reach it.
  const lessonsByModule = [
    ...new Set(funnelLessons.map(({ moduleId }) => moduleId)),
  ].map((id) => funnelLessons.filter(({ moduleId }) => moduleId === id));
  const funnelModules = lessonsByModule.map((moduleLessons, index) => {
    const [first] = moduleLessons;
    const next = lessonsByModule[index + 1]?.[0];

    return {
      id: first.moduleId,
      title: first.moduleTitle,
      reached: first.reached,
      drop: next
        ? first.reached - next.reached
        : students.filter(
            ({ furthest, finished }) => furthest >= first.number && !finished
          ).length,
      lessons: moduleLessons.map(({ id, title, number, reached, drop }) => ({
        id,
        title,
        number,
        reached,
        drop,
      })),
    };
  });

  const largestDrop = Math.max(0, ...funnelLessons.map(({ drop }) => drop));
  const largestDropLessons = funnelLessons.filter(
    ({ drop }) => drop > 0 && drop === largestDrop
  );

  return {
    enrolled,
    averageProgress:
      enrolled > 0 && lessonCount > 0
        ? completedLessons / (enrolled * lessonCount)
        : null,
    finished: students.filter(({ finished }) => finished).length,
    modules: funnelModules,
    largestDropLessonId:
      largestDropLessons.length === 1 ? largestDropLessons[0].id : null,
  };
}

/**
 * How enrolled students do on each of a course's quizzes, in course order.
 * Someone who retook a quiz counts once, by their best attempt inside the
 * range, judged against the quiz's current passing score. passRate is a
 * fraction from 0 to 1, or null when nobody attempted the quiz in the range.
 */
export function getQuizPassRates(courseId: number, range: AnalyticsRange) {
  const bestAttempts = db
    .select({
      quizId: quizAttempts.quizId,
      score: sql<number>`max(${quizAttempts.score})`.as("best_score"),
    })
    .from(quizAttempts)
    .where(
      and(
        inArray(
          quizAttempts.userId,
          db
            .select({ userId: enrollments.userId })
            .from(enrollments)
            .where(eq(enrollments.courseId, courseId))
        ),
        inRange(quizAttempts.attemptedAt, range)
      )
    )
    .groupBy(quizAttempts.quizId, quizAttempts.userId)
    .as("best_attempts");

  return db
    .select({
      id: quizzes.id,
      title: quizzes.title,
      lessonTitle: lessons.title,
      passingScore: quizzes.passingScore,
      students: sql<number>`count(${bestAttempts.score})`,
      passed: sql<number>`count(case when ${bestAttempts.score} >= ${quizzes.passingScore} then 1 end)`,
    })
    .from(quizzes)
    .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .leftJoin(bestAttempts, eq(bestAttempts.quizId, quizzes.id))
    .where(eq(modules.courseId, courseId))
    .groupBy(quizzes.id)
    .orderBy(...courseLessonOrder(), quizzes.id)
    .all()
    .map((quiz) => ({
      ...quiz,
      passRate: quiz.students > 0 ? quiz.passed / quiz.students : null,
    }));
}

/**
 * Where a course's revenue comes from, highest-earning country first.
 *
 * A country's tier is its purchasing-power tier today, which is not proof of
 * what a buyer paid: prices change, and a course can turn the discount off.
 * Sales with no recorded country have a null country and tier, and are kept
 * apart from the full-price countries. Shares are fractions of the total.
 */
export function getRevenueByCountry(courseId: number, range: AnalyticsRange) {
  const gross = sql<number>`sum(${purchases.amountPaid})`;

  const countries = db
    .select({
      country: purchases.country,
      buyers: sql<number>`count(distinct ${purchases.userId})`,
      gross,
    })
    .from(purchases)
    .where(
      and(
        isPaid(),
        eq(purchases.courseId, courseId),
        inRange(purchases.createdAt, range)
      )
    )
    .groupBy(purchases.country)
    .orderBy(desc(gross), asc(purchases.country))
    .all()
    .map((row) => ({
      ...row,
      name:
        row.country === null
          ? "Unknown"
          : (COUNTRIES.find(({ code }) => code === row.country)?.name ??
            row.country),
      tier: row.country === null ? null : getTierForCountry(row.country),
    }));

  const total = countries.reduce((sum, row) => sum + row.gross, 0);

  function sumRegion(includes: (tier: PppTier | null) => boolean) {
    const regionGross = countries
      .filter(({ tier }) => includes(tier))
      .reduce((sum, row) => sum + row.gross, 0);
    return { gross: regionGross, share: total > 0 ? regionGross / total : 0 };
  }

  return {
    gross: total,
    countries,
    regions: {
      fullPrice: sumRegion((tier) => tier === 1),
      discounted: sumRegion((tier) => tier !== null && tier > 1),
      unknown: sumRegion((tier) => tier === null),
    },
  };
}
