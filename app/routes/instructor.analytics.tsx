import {
  Link,
  data,
  redirect,
  isRouteErrorResponse,
  useNavigation,
  useRouteLoaderData,
  useSearchParams,
} from "react-router";
import type { Route } from "./+types/instructor.analytics";
import type { loader as appLayoutLoader } from "./layout.app";
import {
  CourseDetailSkeleton,
  CourseDetailTab,
  type CourseDetailData,
} from "~/components/analytics/course-detail-tab";
import {
  OverviewSkeleton,
  OverviewTab,
  type OverviewData,
} from "~/components/analytics/overview-tab";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { CourseStatus, UserRole } from "~/db/schema";
import { requireInstructorOrAdmin } from "~/lib/access.server";
import {
  ANALYTICS_RANGES,
  ANALYTICS_RANGE_LABELS,
  parseAnalyticsRange,
  parseAnalyticsTab,
  withAnalyticsParam,
  type AnalyticsRange,
} from "~/lib/analytics";
import { cn } from "~/lib/utils";
import {
  getAudienceCounts,
  getAverageRevenuePerStudent,
  getCourseProgress,
  getInstructorOptions,
  getQuizPassRates,
  getRatings,
  getRevenueByCountry,
  getRevenueOverTime,
  getRevenueSummary,
  getTeamSeatCounts,
  getTopBuyers,
  getUnansweredQuestionCounts,
  needsFirstCourse,
} from "~/services/analyticsService";
import {
  getAllCourses,
  getCoursesByInstructor,
} from "~/services/courseService";
import { AlertTriangle, GraduationCap } from "lucide-react";

// ─── Instructor Analytics ───
// Tab, range, instructor and course all live in the URL, so any view can be
// bookmarked or shared. The loader reads them, analyticsService does the
// arithmetic, and only the active tab's data is loaded.

export function meta() {
  return [{ title: "Analytics — Cadence" }];
}

function loadOverview(
  instructorId: number | null,
  range: AnalyticsRange
): OverviewData {
  return {
    revenue: getRevenueSummary(instructorId, range),
    revenueOverTime: getRevenueOverTime(instructorId, range),
    audience: getAudienceCounts(instructorId, range),
    averageRevenuePerStudent: getAverageRevenuePerStudent(instructorId, range),
    teamSeats: getTeamSeatCounts(instructorId),
    topBuyers: getTopBuyers(instructorId, range),
    questions: getUnansweredQuestionCounts(instructorId, range),
    ratings: getRatings(instructorId, range),
  };
}

/**
 * The Course detail tab for the course in the URL. With none there, it redirects
 * to the first published one, so the URL always names the course on screen.
 */
function loadCourseDetail(
  instructorId: number | null,
  range: AnalyticsRange,
  searchParams: URLSearchParams
): CourseDetailData {
  const courses = (
    instructorId === null
      ? getAllCourses()
      : getCoursesByInstructor(instructorId)
  ).map(({ id, title, status, pppEnabled }) => ({
    id,
    title,
    status,
    pppEnabled,
  }));
  const requested = searchParams.get("course");

  if (!requested) {
    const first =
      courses.find(({ status }) => status === CourseStatus.Published) ??
      courses.at(0);
    if (!first) return { courses, selected: null };

    const params = withAnalyticsParam(searchParams, "course", String(first.id));
    throw redirect(`/instructor/analytics?${params}`);
  }

  // Someone else's course gets the same answer as one that doesn't exist.
  const course = courses.find(({ id }) => String(id) === requested);
  if (!course) throw data("Course not found.", { status: 404 });

  return {
    courses,
    selected: {
      course,
      progress: getCourseProgress(course.id),
      quizzes: getQuizPassRates(course.id, range),
      revenue: getRevenueByCountry(course.id, range),
    },
  };
}

export async function loader({ request, url }: Route.LoaderArgs) {
  const { userId, isAdmin } = await requireInstructorOrAdmin(request);
  const tab = parseAnalyticsTab(url.searchParams.get("tab"));
  const range = parseAnalyticsRange(url.searchParams.get("range"));

  // Only admins may look at someone else; for an instructor the param is
  // ignored. A null instructorId means every instructor.
  const instructors = isAdmin ? getInstructorOptions() : [];
  const requested = isAdmin ? url.searchParams.get("instructor") : null;
  const selected = instructors.find(({ id }) => String(id) === requested);

  // Falling back to platform-wide figures here would pass them off as one
  // instructor's.
  if (requested && !selected) {
    throw data("Instructor not found.", { status: 404 });
  }

  const instructorId = isAdmin ? (selected?.id ?? null) : userId;
  const showEmptyState =
    instructorId !== null && needsFirstCourse(instructorId);

  return {
    tab,
    range,
    isAdmin,
    instructors,
    selectedInstructor: selected ?? null,
    showEmptyState,
    overview:
      tab === "overview" && !showEmptyState
        ? loadOverview(instructorId, range)
        : null,
    courseDetail:
      tab === "course" && !showEmptyState
        ? loadCourseDetail(instructorId, range, url.searchParams)
        : null,
  };
}

function RangeControl({
  range,
  params,
}: {
  range: AnalyticsRange;
  params: URLSearchParams;
}) {
  return (
    <nav
      aria-label="Time range"
      className="flex w-fit rounded-lg bg-muted p-1 text-muted-foreground"
    >
      {ANALYTICS_RANGES.map((option) => (
        <Link
          key={option}
          to={{ search: `?${withAnalyticsParam(params, "range", option)}` }}
          preventScrollReset
          aria-current={option === range ? "true" : undefined}
          aria-label={ANALYTICS_RANGE_LABELS[option]}
          className={cn(
            "rounded-md px-2.5 py-1 text-sm font-medium whitespace-nowrap",
            option === range
              ? "bg-background text-foreground shadow-sm"
              : "hover:text-foreground"
          )}
        >
          {ANALYTICS_RANGE_LABELS[option].replace("Last ", "")}
        </Link>
      ))}
    </nav>
  );
}

function NoPublishedCoursesState({
  instructorName,
}: {
  /** Set when an admin is looking at someone else's page. */
  instructorName: string | null;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <GraduationCap className="mb-4 size-12 text-muted-foreground/50" />
      <h2 className="text-lg font-medium">
        {instructorName
          ? `${instructorName} has no published courses`
          : "You have no published courses"}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {instructorName
          ? "Their revenue and student analytics appear here once a course is published."
          : "Publish a course to see its revenue and student analytics here."}
      </p>
      {!instructorName && (
        <Button asChild className="mt-4">
          <Link to="/instructor">Go to My Courses</Link>
        </Button>
      )}
    </div>
  );
}

export default function InstructorAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const {
    isAdmin,
    instructors,
    selectedInstructor,
    showEmptyState,
    overview,
    courseDetail,
  } = loaderData;
  const [searchParams, setSearchParams] = useSearchParams();
  const navigation = useNavigation();

  // While a new view loads, the controls already show what was picked and the
  // panel shows its skeleton.
  const pendingParams =
    navigation.state === "loading" &&
    navigation.location.pathname === "/instructor/analytics"
      ? new URLSearchParams(navigation.location.search)
      : null;
  const params = pendingParams ?? searchParams;
  const tab = parseAnalyticsTab(params.get("tab"));
  const range = parseAnalyticsRange(params.get("range"));

  function changeParam(name: "tab" | "instructor" | "course", value: string) {
    setSearchParams(withAnalyticsParam(params, name, value), {
      preventScrollReset: true,
    });
  }

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        {/* /instructor is instructor-only, so admins go back to their own list. */}
        <Link
          to={isAdmin ? "/admin/courses" : "/instructor"}
          className="hover:text-foreground"
        >
          {isAdmin ? "Manage Courses" : "My Courses"}
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Analytics</span>
      </nav>

      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Analytics</h1>
          <p className="mt-1 text-muted-foreground">
            {!isAdmin
              ? "How your courses are doing"
              : selectedInstructor
                ? `How ${selectedInstructor.name}'s courses are doing`
                : "How courses are doing across every instructor"}
          </p>
        </div>
        {isAdmin && (
          <label className="flex w-full flex-col gap-1 text-sm font-medium sm:w-64">
            Instructor
            <select
              value={params.get("instructor") ?? ""}
              onChange={(event) =>
                changeParam("instructor", event.target.value)
              }
              className="h-10 rounded-md border border-input bg-background px-3 text-sm font-normal ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All instructors</option>
              {instructors.map((instructor) => (
                <option key={instructor.id} value={instructor.id}>
                  {instructor.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {showEmptyState && !pendingParams ? (
        <NoPublishedCoursesState
          instructorName={selectedInstructor?.name ?? null}
        />
      ) : (
        <Tabs
          value={tab}
          onValueChange={(value) => changeParam("tab", value)}
          // Arrow keys move focus only; loading a tab takes Enter or Space.
          activationMode="manual"
          className="gap-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="course">Course detail</TabsTrigger>
            </TabsList>
            <RangeControl range={range} params={params} />
          </div>

          <TabsContent value="overview">
            {pendingParams || !overview ? (
              <OverviewSkeleton />
            ) : (
              <OverviewTab data={overview} range={range} />
            )}
          </TabsContent>
          <TabsContent value="course">
            {pendingParams || !courseDetail ? (
              <CourseDetailSkeleton />
            ) : (
              <CourseDetailTab
                data={courseDetail}
                range={range}
                onCourseChange={(courseId) => changeParam("course", courseId)}
              />
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

export function HydrateFallback() {
  const [searchParams] = useSearchParams();
  // The page's own data has not arrived, but the layout knows who is signed in.
  const layoutData =
    useRouteLoaderData<typeof appLayoutLoader>("routes/layout.app");
  const isAdmin = layoutData?.currentUser?.role === UserRole.Admin;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <Skeleton className="mb-6 h-5 w-40" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Skeleton className="mb-1 h-9 w-48" />
          <Skeleton className="h-6 w-64" />
        </div>
        {isAdmin && (
          <div className="w-full space-y-1 sm:w-64">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-10 w-full" />
          </div>
        )}
      </div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-9 w-72" />
      </div>
      {parseAnalyticsTab(searchParams.get("tab")) === "course" ? (
        <CourseDetailSkeleton />
      ) : (
        <OverviewSkeleton />
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading your analytics.";
  // Anyone can open the catalogue; /instructor would refuse students and admins.
  let link = { to: "/courses", label: "Browse Courses" };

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
      link = { to: "/instructor/analytics", label: "Back to Analytics" };
    }
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <Button asChild>
          <Link to={link.to}>{link.label}</Link>
        </Button>
      </div>
    </div>
  );
}
