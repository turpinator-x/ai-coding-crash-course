import { and, eq, gte, sql, sum } from "drizzle-orm";
import { db } from "~/db";
import { courses, purchases, CourseStatus } from "~/db/schema";
import { PLATFORM_FEE_RATE, type AnalyticsRange } from "~/lib/analytics";

// ─── Analytics Service ───
// Aggregates for the instructor analytics page. Every query is grouped SQL —
// never a loop over per-student helpers.
//
// A null instructorId means "all instructors" (the admin's platform view).
// Uses positional parameters (project convention).

const DAY_MS = 86_400_000;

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
    .where(
      and(
        ownedBy(instructorId),
        cutoff === null ? undefined : gte(purchases.createdAt, cutoff)
      )
    )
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
