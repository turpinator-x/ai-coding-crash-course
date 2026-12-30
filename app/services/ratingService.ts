import { and, avg, count, eq, inArray } from "drizzle-orm";
import { db } from "~/db";
import { courseRatings } from "~/db/schema";

// ─── Rating Service ───
// Star ratings (1–5) on courses. One rating per user per course.
// Uses positional parameters (project convention).

export type RatingSummary = { average: number; count: number };

/** Creates the user's rating, or replaces it if they already rated. */
export function rateCourse(userId: number, courseId: number, rating: number) {
  return db
    .insert(courseRatings)
    .values({ userId, courseId, rating })
    .onConflictDoUpdate({
      target: [courseRatings.userId, courseRatings.courseId],
      set: { rating, updatedAt: new Date().toISOString() },
    })
    .returning()
    .get();
}

export function getUserRating(userId: number, courseId: number) {
  const row = db
    .select({ rating: courseRatings.rating })
    .from(courseRatings)
    .where(
      and(
        eq(courseRatings.userId, userId),
        eq(courseRatings.courseId, courseId)
      )
    )
    .get();
  return row?.rating ?? null;
}

/** Summaries for many courses in one query. Unrated courses are absent. */
export function getRatingSummaries(courseIds: number[]) {
  const summaries = new Map<number, RatingSummary>();
  if (courseIds.length === 0) return summaries;

  const rows = db
    .select({
      courseId: courseRatings.courseId,
      average: avg(courseRatings.rating),
      count: count(),
    })
    .from(courseRatings)
    .where(inArray(courseRatings.courseId, courseIds))
    .groupBy(courseRatings.courseId)
    .all();

  for (const row of rows) {
    summaries.set(row.courseId, {
      average: Number(row.average),
      count: row.count,
    });
  }
  return summaries;
}

export function getRatingSummary(courseId: number) {
  return getRatingSummaries([courseId]).get(courseId) ?? null;
}
