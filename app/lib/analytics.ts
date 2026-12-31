// Analytics constants and types live here rather than in analyticsService so
// that client components can import them without pulling the database driver
// into the browser bundle.

/** The platform's cut of every sale. Display only — no money moves. */
export const PLATFORM_FEE_RATE = 0.2;

export const ANALYTICS_RANGES = ["7d", "30d", "90d", "all"] as const;

export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

/** Cents to dollars. Unlike formatPrice, zero is "$0.00" rather than "Free". */
export function formatMoney(cents: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

/** Cents to dollars without forced decimals, for chart axis ticks: 25000 → "$250". */
export function formatAxisMoney(cents: number) {
  return `$${(cents / 100).toLocaleString("en-US")}`;
}
