import { Link, isRouteErrorResponse, useSearchParams } from "react-router";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { z } from "zod";
import type { Route } from "./+types/instructor.analytics";
import { UserRole } from "~/db/schema";
import { requireInstructorOrAdmin } from "~/lib/access.server";
import {
  ANALYTICS_RANGES,
  PLATFORM_FEE_RATE,
  formatMoney,
  type AnalyticsRange,
} from "~/lib/analytics";
import {
  getRevenueOverview,
  hasPublishedCourses,
} from "~/services/analyticsService";
import { getUsersByRole } from "~/services/userService";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "~/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Skeleton } from "~/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { AlertTriangle, BookOpen } from "lucide-react";

// ─── Instructor Analytics ───
// All page state (tab, range, instructor) lives in the URL and is read by the
// loader. The arithmetic lives in analyticsService.

const ALL_INSTRUCTORS = "all";

const RANGE_LABELS: Record<AnalyticsRange, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  all: "All time",
};

const tabSchema = z.enum(["overview", "course"]).catch("overview");
const rangeSchema = z.enum(ANALYTICS_RANGES).catch("30d");

export function meta() {
  return [{ title: "Analytics — Cadence" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const { userId, isAdmin } = await requireInstructorOrAdmin(request);
  const { searchParams } = new URL(request.url);
  const tab = tabSchema.parse(searchParams.get("tab"));
  const range = rangeSchema.parse(searchParams.get("range"));

  const instructors = isAdmin
    ? getUsersByRole(UserRole.Instructor).map(({ id, name }) => ({ id, name }))
    : [];

  // Instructors are always scoped to themselves, whatever the URL says. For
  // admins, null means every instructor.
  const requested = searchParams.get("instructor");
  const instructorId = isAdmin
    ? (instructors.find((i) => String(i.id) === requested)?.id ?? null)
    : userId;

  const revenue = hasPublishedCourses(instructorId)
    ? getRevenueOverview(instructorId, range)
    : null;

  return { tab, range, isAdmin, instructors, instructorId, revenue };
}

type Revenue = ReturnType<typeof getRevenueOverview>;

/** "2026-06-15" → "Jun 15", "2026-06" → "Jun 2026". */
function formatPeriod(date: string) {
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    ...(date.length === 7 ? { year: "numeric" } : { day: "numeric" }),
    timeZone: "UTC",
  });
}

const chartConfig = {
  gross: { label: "Gross revenue", color: "var(--chart-1)" },
} satisfies ChartConfig;

function RevenueFigure({
  label,
  cents,
  hint,
}: {
  label: string;
  cents: number;
  hint: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl tabular-nums">
          {formatMoney(cents)}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardHeader>
    </Card>
  );
}

function RevenuePanel({ revenue }: { revenue: Revenue }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <RevenueFigure
          label="Gross revenue"
          cents={revenue.gross}
          hint="Total paid by buyers"
        />
        <RevenueFigure
          label={`Platform fee (${PLATFORM_FEE_RATE * 100}%)`}
          cents={revenue.fee}
          hint="The platform's cut of gross"
        />
        <RevenueFigure
          label="Net earnings"
          cents={revenue.net}
          hint="Gross minus the platform fee"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Gross revenue over time</CardTitle>
        </CardHeader>
        <CardContent>
          {revenue.gross === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              No sales in this period.
            </p>
          ) : (
            <ChartContainer
              config={chartConfig}
              className="aspect-auto h-72 w-full"
            >
              <BarChart data={revenue.series} accessibilityLayer>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatPeriod}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tickFormatter={(cents) =>
                    `$${(cents / 100).toLocaleString("en-US")}`
                  }
                  tickLine={false}
                  axisLine={false}
                  width={64}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      labelFormatter={(date) => formatPeriod(String(date))}
                      formatter={(cents) => formatMoney(Number(cents))}
                    />
                  }
                />
                <Bar dataKey="gross" fill="var(--color-gross)" radius={4} />
              </BarChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function InstructorAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const { tab, range, isAdmin, instructors, instructorId, revenue } =
    loaderData;
  const [, setSearchParams] = useSearchParams();

  function setParam(key: string, value: string) {
    setSearchParams(
      (params) => {
        params.set(key, value);
        return params;
      },
      { preventScrollReset: true }
    );
  }

  return (
    <div className="mx-auto max-w-5xl p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Analytics</h1>
          <p className="mt-1 text-muted-foreground">
            How your teaching business is doing.
          </p>
        </div>

        {isAdmin && (
          <Select
            value={instructorId ? String(instructorId) : ALL_INSTRUCTORS}
            onValueChange={(value) => setParam("instructor", value)}
          >
            <SelectTrigger className="w-56" aria-label="Instructor">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_INSTRUCTORS}>All instructors</SelectItem>
              {instructors.map((instructor) => (
                <SelectItem key={instructor.id} value={String(instructor.id)}>
                  {instructor.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {revenue === null ? (
        <Card>
          <CardContent className="py-12 text-center">
            <BookOpen className="mx-auto mb-4 size-12 text-muted-foreground" />
            {isAdmin ? (
              <p className="font-medium">No published courses yet</p>
            ) : (
              <>
                <p className="font-medium">Publish your first course</p>
                <p className="mt-1 mb-4 text-sm text-muted-foreground">
                  Your revenue will show up here once a course is live.
                </p>
                <Button asChild>
                  <Link to="/instructor">Go to My Courses</Link>
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <Tabs value={tab} onValueChange={(value) => setParam("tab", value)}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="course">Course detail</TabsTrigger>
            </TabsList>
            <div className="flex gap-1" role="group" aria-label="Time range">
              {ANALYTICS_RANGES.map((option) => (
                <Button
                  key={option}
                  size="sm"
                  variant={option === range ? "default" : "outline"}
                  aria-pressed={option === range}
                  onClick={() => setParam("range", option)}
                >
                  {RANGE_LABELS[option]}
                </Button>
              ))}
            </div>
          </div>

          <TabsContent value="overview">
            <RevenuePanel revenue={revenue} />
          </TabsContent>
          <TabsContent value="course">
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                Per-course metrics are coming soon.
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

export function HydrateFallback() {
  return (
    <div className="mx-auto max-w-5xl p-6 lg:p-8">
      <Skeleton className="mb-2 h-9 w-48" />
      <Skeleton className="mb-6 h-4 w-72" />
      <div className="mb-4 flex flex-wrap justify-between gap-4">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-8 w-96" />
      </div>
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
      <Skeleton className="h-96 w-full" />
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading your analytics.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 401) {
      title = "Sign in required";
      message =
        typeof error.data === "string"
          ? error.data
          : "Please select a user from the DevUI panel.";
    } else if (error.status === 403) {
      title = "Not allowed";
      message =
        typeof error.data === "string"
          ? error.data
          : "You don't have access to this page.";
    } else {
      title = `Error ${error.status}`;
      message = typeof error.data === "string" ? error.data : error.statusText;
    }
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <Button asChild>
          <Link to="/">Go Home</Link>
        </Button>
      </div>
    </div>
  );
}
