import type { ReactNode } from "react";
import { RevenueChart } from "~/components/analytics/revenue-chart";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";
import {
  ANALYTICS_RANGE_LABELS,
  PLATFORM_FEE_RATE,
  type AnalyticsRange,
} from "~/lib/analytics";
import { formatMoney } from "~/lib/utils";
import type {
  getRevenueOverTime,
  getRevenueSummary,
} from "~/services/analyticsService";

export interface OverviewData {
  revenue: ReturnType<typeof getRevenueSummary>;
  revenueOverTime: ReturnType<typeof getRevenueOverTime>;
}

function MoneyCard({
  label,
  amount,
  children,
}: {
  label: string;
  amount: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-2">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl font-bold tabular-nums">
          {amount}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        {children}
      </CardContent>
    </Card>
  );
}

export function OverviewTab({
  data,
  range,
}: {
  data: OverviewData;
  range: AnalyticsRange;
}) {
  const { revenue, revenueOverTime } = data;
  const { interval, points } = revenueOverTime;
  const feePercent = `${Math.round(PLATFORM_FEE_RATE * 100)}%`;
  const rangeLabel = ANALYTICS_RANGE_LABELS[range];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <MoneyCard label="Gross revenue" amount={formatMoney(revenue.gross)}>
          Everything buyers paid, before the platform fee
        </MoneyCard>
        <MoneyCard
          label={`Platform fee (${feePercent})`}
          amount={formatMoney(revenue.fee)}
        >
          The platform&apos;s share of gross revenue
        </MoneyCard>
        <MoneyCard label="Net earnings" amount={formatMoney(revenue.net)}>
          Gross revenue minus the platform fee. Not a payout.
        </MoneyCard>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Revenue over time</h2>
          </CardTitle>
          <CardDescription>
            {rangeLabel}, gross revenue per {interval} (UTC)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {points.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center text-center">
              <p className="font-medium">
                {range === "all" ? "No sales yet" : "No sales in this range"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {range === "all"
                  ? "Revenue appears here after the first sale."
                  : "Choose a longer range to look further back."}
              </p>
            </div>
          ) : (
            <RevenueChart interval={interval} points={points} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i} className="gap-2">
            <CardHeader>
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-8 w-36" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-5 w-full max-w-60" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-5 w-64 max-w-full" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    </div>
  );
}
