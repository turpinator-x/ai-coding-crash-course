import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { db } from "~/db";
import {
  coupons,
  courseRatings,
  courses,
  CourseStatus,
  enrollments,
  purchases,
  users,
} from "~/db/schema";
import { PLATFORM_FEE_RATE, type AnalyticsRange } from "~/lib/analytics";
import { getUnansweredQuestions } from "~/services/commentService";

// ─── Analytics Service ───
// Aggregate queries behind the instructor analytics page. Every figure is a
// grouped query; do not loop over per-student helpers from other services.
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

/** Which sales count: the instructor's own courses, inside the range. */
function salesFilter(instructorId: number | null, range: AnalyticsRange) {
  const cutoff = getRangeCutoff(range);

  return and(
    instructorId === null ? undefined : eq(courses.instructorId, instructorId),
    cutoff ? gte(purchases.createdAt, cutoff.toISOString()) : undefined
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
  const cutoff = getRangeCutoff(range);

  return and(
    instructorId === null ? undefined : eq(courses.instructorId, instructorId),
    cutoff ? gte(enrollments.enrolledAt, cutoff.toISOString()) : undefined
  );
}

/**
 * Distinct people who paid, and distinct people enrolled. Neither contains the
 * other: a team purchase is one buyer with several seats, and redeeming a seat
 * enrols a student who never bought anything.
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
 * Student questions with no staff reply: those asked inside the range, and
 * every one still waiting, so a narrow range cannot hide the oldest.
 */
export function getUnansweredQuestionCounts(
  instructorId: number | null,
  range: AnalyticsRange
) {
  const cutoff = getRangeCutoff(range)?.toISOString();
  const waiting = getUnansweredQuestions(instructorId);
  const inRange = cutoff
    ? waiting.filter((question) => question.createdAt >= cutoff)
    : waiting;

  return { inRange: inRange.length, allTime: waiting.length };
}

/**
 * Star ratings overall and per rated course, most rated first, with averages
 * to one decimal place. Changing a rating replaces it, so each one is dated by
 * its last change.
 */
export function getRatings(instructorId: number | null, range: AnalyticsRange) {
  const cutoff = getRangeCutoff(range);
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
    .where(
      and(
        instructorId === null
          ? undefined
          : eq(courses.instructorId, instructorId),
        cutoff ? gte(courseRatings.updatedAt, cutoff.toISOString()) : undefined
      )
    )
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
 * Whether an instructor has nothing to analyse yet: no published course, and
 * no sales either, so someone who has archived everything keeps their history.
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
