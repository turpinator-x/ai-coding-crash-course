// Analytics constants and URL tokens live here rather than in analyticsService
// so that client components can import them without pulling the database driver
// into the browser bundle.

/** The platform's share of every sale. Display only: nothing is paid out. */
export const PLATFORM_FEE_RATE = 0.2;

export const ANALYTICS_RANGES = ["7d", "30d", "90d", "all"] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export const DEFAULT_ANALYTICS_RANGE: AnalyticsRange = "30d";

export const ANALYTICS_RANGE_LABELS: Record<AnalyticsRange, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  all: "All time",
};

export const ANALYTICS_TABS = ["overview", "course"] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];
export const DEFAULT_ANALYTICS_TAB: AnalyticsTab = "overview";

/** Reads a `range` search param, falling back when it is missing or unknown. */
export function parseAnalyticsRange(value: string | null): AnalyticsRange {
  return (
    ANALYTICS_RANGES.find((range) => range === value) ?? DEFAULT_ANALYTICS_RANGE
  );
}

/** Reads a `tab` search param, falling back when it is missing or unknown. */
export function parseAnalyticsTab(value: string | null): AnalyticsTab {
  return ANALYTICS_TABS.find((tab) => tab === value) ?? DEFAULT_ANALYTICS_TAB;
}

/**
 * The page's search params with one of them changed and the rest kept, so
 * changing the range does not lose the tab. An empty value removes the param.
 * Changing instructor also drops the course, which may belong to someone else.
 */
export function withAnalyticsParam(
  current: URLSearchParams,
  name: "tab" | "range" | "instructor" | "course",
  value: string
): URLSearchParams {
  const next = new URLSearchParams(current);

  if (value) next.set(name, value);
  else next.delete(name);
  if (name === "instructor") next.delete("course");

  return next;
}
