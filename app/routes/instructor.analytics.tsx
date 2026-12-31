import { Link, isRouteErrorResponse, useSearchParams } from "react-router";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { z } from "zod";
import type { Route } from "./+types/instructor.analytics";
import { UserRole } from "~/db/schema";
import { requireInstructorOrAdmin } from "~/lib/access.server";
import {
  ANALYTICS_RANGES,
  PLATFORM_FEE_RATE,
  formatAxisMoney,
  formatMoney,
  type AnalyticsRange,
} from "~/lib/analytics";
import {
  getAudience,
  getCountryRevenue,
  getCourseProgress,
  getCourseRatings,
  getQuizPassRates,
  getRevenueOverview,
  getTopBuyers,
  getUnansweredQuestionCount,
  hasPublishedCourses,
  listCourses,
} from "~/services/analyticsService";
import { getUsersByRole } from "~/services/userService";
import { CourseDetailPanel } from "~/components/course-detail-panel";
import { Figure } from "~/components/figure";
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
import { StarRating } from "~/components/star-rating";
import { Skeleton } from "~/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { AlertTriangle, BookOpen } from "lucide-react";

// ─── Instructor Analytics ───
// All page state (tab, range, instructor, course) lives in the URL and is read
// by the loader. The arithmetic lives in analyticsService.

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

  const overview = hasPublishedCourses(instructorId)
    ? {
        revenue: getRevenueOverview(instructorId, range),
        audience: getAudience(instructorId, range),
        topBuyers: getTopBuyers(instructorId, range),
        unansweredQuestions: getUnansweredQuestionCount(instructorId, range),
        ratings: getCourseRatings(instructorId, range),
      }
    : null;

  // A course that isn't in the list (someone else's, or left over from another
  // instructor) falls back to the first one.
  const courses = listCourses(instructorId);
  const requestedCourse = searchParams.get("course");
  const courseId =
    (courses.find((c) => String(c.id) === requestedCourse) ?? courses[0])?.id ??
    null;
  const progress =
    courseId === null ? null : getCourseProgress(instructorId, courseId);
  const quizzes =
    courseId === null ? null : getQuizPassRates(instructorId, courseId, range);
  const countryRevenue =
    courseId === null ? null : getCountryRevenue(instructorId, courseId, range);

  return {
    tab,
    range,
    isAdmin,
    instructors,
    instructorId,
    overview,
    courses,
    courseId,
    progress,
    quizzes,
    countryRevenue,
  };
}

type Revenue = ReturnType<typeof getRevenueOverview>;
type Audience = ReturnType<typeof getAudience>;
type TopBuyers = ReturnType<typeof getTopBuyers>;
type CourseRatings = ReturnType<typeof getCourseRatings>;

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

function RevenuePanel({ revenue }: { revenue: Revenue }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Figure
          label="Gross revenue"
          value={formatMoney(revenue.gross)}
          hint="Total paid by buyers"
        />
        <Figure
          label={`Platform fee (${PLATFORM_FEE_RATE * 100}%)`}
          value={formatMoney(revenue.fee)}
          hint="The platform's cut of gross"
        />
        <Figure
          label="Net earnings"
          value={formatMoney(revenue.net)}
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
                  tickFormatter={formatAxisMoney}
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

function AudiencePanel({ audience }: { audience: Audience }) {
  const { buyers, students, unredeemedSeats, revenuePerStudent } = audience;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Figure
        label="Buyers"
        value={buyers}
        hint={
          buyers === 0
            ? "No purchases in this period yet"
            : "People who have paid for a course or seats"
        }
      />
      <Figure
        label="Enrolled students"
        value={students}
        hint={
          students === 0
            ? "No enrolments in this period yet"
            : "People enrolled, including on team seats"
        }
      />
      <Figure
        label="Revenue per student"
        value={
          revenuePerStudent === null ? "—" : formatMoney(revenuePerStudent)
        }
        hint={
          revenuePerStudent === null
            ? "Needs at least one enrolment"
            : "For those enrolled in this period; a team seat counts as its share"
        }
      />
      <Figure
        label="Unredeemed seats"
        value={unredeemedSeats}
        hint={
          unredeemedSeats === 0
            ? "No team seats waiting to be claimed"
            : "Team seats bought but never claimed"
        }
      />
    </div>
  );
}

function TopBuyersPanel({ buyers }: { buyers: TopBuyers }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Top buyers</CardTitle>
        <CardDescription>Up to ten, by total spend</CardDescription>
      </CardHeader>
      <CardContent>
        {buyers.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No buyers in this period yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Buyer</th>
                  <th className="py-2 pr-4 font-medium">Seats</th>
                  <th className="py-2 text-right font-medium">Total spend</th>
                </tr>
              </thead>
              <tbody>
                {buyers.map((buyer) => (
                  <tr key={buyer.userId} className="border-b last:border-0">
                    <td className="py-2 pr-4">
                      <p className="font-medium">{buyer.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {buyer.email}
                      </p>
                    </td>
                    <td className="py-2 pr-4">
                      {buyer.seats === 0 ? (
                        <span className="text-muted-foreground">
                          Individual
                        </span>
                      ) : (
                        <>
                          <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                            Team
                          </span>{" "}
                          {buyer.seats} bought, {buyer.unredeemedSeats} unused
                        </>
                      )}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {formatMoney(buyer.spend)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function QuestionsPanel({ count }: { count: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Unanswered questions</CardTitle>
        <CardDescription>Asked in this period</CardDescription>
      </CardHeader>
      <CardContent>
        {count === 0 ? (
          <p className="text-sm text-muted-foreground">
            No questions from this period are waiting on an answer.
          </p>
        ) : (
          <>
            <p className="mb-4 text-3xl font-semibold tabular-nums">{count}</p>
            <Button asChild variant="outline" size="sm">
              <Link to="/instructor/questions">
                Open the full question queue
              </Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function RatingsPanel({ ratings }: { ratings: CourseRatings }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Course ratings</CardTitle>
        <CardDescription>Ratings given in this period</CardDescription>
      </CardHeader>
      <CardContent>
        {ratings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No ratings in this period yet.
          </p>
        ) : (
          <ul className="space-y-3">
            {ratings.map((rating) => (
              <li
                key={rating.courseId}
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <span className="font-medium">{rating.title}</span>
                <StarRating average={rating.average} count={rating.count} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default function InstructorAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const {
    tab,
    range,
    isAdmin,
    instructors,
    instructorId,
    overview,
    courses,
    courseId,
    progress,
    quizzes,
    countryRevenue,
  } = loaderData;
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

      {overview === null ? (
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
            <div className="flex flex-wrap gap-1" role="group" aria-label="Time range">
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

          <TabsContent value="overview" className="space-y-4">
            <RevenuePanel revenue={overview.revenue} />
            <AudiencePanel audience={overview.audience} />
            <TopBuyersPanel buyers={overview.topBuyers} />
            <div className="grid gap-4 md:grid-cols-2">
              <QuestionsPanel count={overview.unansweredQuestions} />
              <RatingsPanel ratings={overview.ratings} />
            </div>
          </TabsContent>
          <TabsContent value="course">
            <CourseDetailPanel
              courses={courses}
              courseId={courseId}
              progress={progress}
              quizzes={quizzes}
              countryRevenue={countryRevenue}
              onSelectCourse={(value) => setParam("course", value)}
            />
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
      <Skeleton className="mb-4 h-96 w-full" />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
      <Skeleton className="mb-4 h-80 w-full" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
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
