import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "~/components/ui/chart";
import { formatMoney } from "~/lib/utils";

const chartConfig = {
  gross: { label: "Gross revenue", color: "var(--chart-2)" },
} satisfies ChartConfig;

// Periods are UTC, so format them as UTC: a viewer behind UTC would otherwise
// see every label one day (or one month) early.
const dayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const axisMoneyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

// ChartContainer's own tick colour targets a class name Recharts 3.8 no longer
// uses, which would leave the labels a fixed dark grey in both themes.
const axisTick = { fill: "var(--muted-foreground)" };

export function RevenueChart({
  interval,
  points,
}: {
  interval: "day" | "month";
  points: { period: string; gross: number }[];
}) {
  const format = interval === "month" ? monthFormat : dayFormat;
  const formatPeriod = (period: string) => format.format(new Date(period));

  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full">
      <BarChart data={points} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="period"
          tick={axisTick}
          tickFormatter={formatPeriod}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
        />
        <YAxis
          tick={axisTick}
          tickFormatter={(cents: number) => axisMoneyFormat.format(cents / 100)}
          tickLine={false}
          axisLine={false}
          width={48}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) =>
                formatPeriod(String(payload[0]?.payload.period))
              }
              formatter={(value) => (
                <>
                  <span className="text-muted-foreground">Gross revenue</span>
                  <span className="ml-auto font-medium tabular-nums">
                    {formatMoney(Number(value))}
                  </span>
                </>
              )}
            />
          }
        />
        <Bar
          dataKey="gross"
          fill="var(--color-gross)"
          radius={[3, 3, 0, 0]}
          maxBarSize={48}
        />
      </BarChart>
    </ChartContainer>
  );
}
