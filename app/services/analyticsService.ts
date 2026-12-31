import { and, eq, gte, isNotNull, or, sql } from "drizzle-orm";
import { db } from "~/db";
import { courses, CourseStatus, purchases } from "~/db/schema";
import { PLATFORM_FEE_RATE, type AnalyticsRange } from "~/lib/analytics";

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
