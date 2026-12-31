import type { ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";
import { CourseStatus } from "~/db/schema";
import { ANALYTICS_RANGE_LABELS, type AnalyticsRange } from "~/lib/analytics";
import { cn, formatMoney } from "~/lib/utils";
import type {
  getCourseProgress,
  getQuizPassRates,
  getRevenueByCountry,
} from "~/services/analyticsService";

type CourseProgress = ReturnType<typeof getCourseProgress>;
type FunnelModule = CourseProgress["modules"][number];
type FunnelLesson = FunnelModule["lessons"][number];
type QuizPassRate = ReturnType<typeof getQuizPassRates>[number];
type CountryRevenue = ReturnType<typeof getRevenueByCountry>;

interface CourseOption {
  id: number;
  title: string;
  status: CourseStatus;
  pppEnabled: boolean;
}

export interface CourseDetailData {
  courses: CourseOption[];
  /** Null only when there are no courses to choose from. */
  selected: {
    course: CourseOption;
    progress: CourseProgress;
    quizzes: QuizPassRate[];
    revenue: CountryRevenue;
  } | null;
}

const STATUS_SUFFIX: Record<CourseStatus, string> = {
  [CourseStatus.Draft]: " (draft)",
  [CourseStatus.Published]: "",
  [CourseStatus.Archived]: " (archived)",
};

export function CourseDetailTab({
  data,
  range,
  onCourseChange,
}: {
  data: CourseDetailData;
  range: AnalyticsRange;
  onCourseChange: (courseId: string) => void;
}) {
  const { courses, selected } = data;

  if (!selected) {
    return (
      <EmptyCard title="No courses yet">
        Metrics for a single course appear here once there is one.
      </EmptyCard>
    );
  }

  return (
    <div className="space-y-6">
      <label className="flex w-full flex-col gap-1 text-sm font-medium sm:w-96">
        Course
        <select
          value={selected.course.id}
          onChange={(event) => onCourseChange(event.target.value)}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm font-normal ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {courses.map(({ id, title, status }) => (
            <option key={id} value={id}>
              {title}
              {STATUS_SUFFIX[status]}
            </option>
          ))}
        </select>
      </label>

      <ProgressPanels progress={selected.progress} />
      <QuizPassRates quizzes={selected.quizzes} range={range} />
      <RevenueByCountry
        revenue={selected.revenue}
        pppEnabled={selected.course.pppEnabled}
        range={range}
      />
    </div>
  );
}

function EmptyCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardContent className="py-12 text-center">
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{children}</p>
      </CardContent>
    </Card>
  );
}

function ProgressPanels({ progress }: { progress: CourseProgress }) {
  const { enrolled, averageProgress, finished, modules } = progress;

  if (enrolled === 0) {
    return (
      <EmptyCard title="No students enrolled yet">
        Progress and drop-off appear here once someone enrols in this course.
      </EmptyCard>
    );
  }

  const students = `${enrolled} enrolled ${enrolled === 1 ? "student" : "students"}`;

  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <StatCard
          label="Average progress (all time)"
          value={
            averageProgress === null
              ? "–"
              : `${Math.round(averageProgress * 100)}%`
          }
        >
          Share of lessons completed, averaged over {students}
        </StatCard>
        <StatCard label="Finished (all time)" value={String(finished)}>
          Of {students}: every lesson completed, or enrolment marked complete
        </StatCard>
      </div>

      {modules.length === 0 ? (
        <EmptyCard title="No lessons yet">
          Drop-off appears here once this course has lessons.
        </EmptyCard>
      ) : (
        <DropOffFunnel progress={progress} />
      )}
    </>
  );
}

function StatCard({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-2">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl font-bold tabular-nums">
          {value}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        {children}
      </CardContent>
    </Card>
  );
}

function DropOffFunnel({ progress }: { progress: CourseProgress }) {
  const { enrolled, modules, largestDropLessonId } = progress;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Where students stop</h2>
        </CardTitle>
        <CardDescription>
          All time. Each bar is how many of the {enrolled} enrolled got at least
          as far as that lesson. The drop is how many got to the lesson before
          but not this one; for the first lesson, how many never started.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        {modules.map((module, index) => (
          <section key={module.id}>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b pb-2">
              <h3 className="font-semibold">{module.title}</h3>
              <p className="text-sm text-muted-foreground tabular-nums">
                {module.reached} reached this module, {module.drop}{" "}
                {module.drop === 1 ? "has" : "have"} not{" "}
                {index === modules.length - 1
                  ? "finished the course"
                  : "reached the next"}
              </p>
            </div>
            <ol className="space-y-3 sm:space-y-2">
              {module.lessons.map((lesson) => (
                <LessonRow
                  key={lesson.id}
                  lesson={lesson}
                  enrolled={enrolled}
                  isLargestDrop={lesson.id === largestDropLessonId}
                />
              ))}
            </ol>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

function LessonRow({
  lesson,
  enrolled,
  isLargestDrop,
}: {
  lesson: FunnelLesson;
  enrolled: number;
  isLargestDrop: boolean;
}) {
  const { number, title, reached, drop } = lesson;

  // On a phone the bar wraps onto its own line under the title and numbers.
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_2.5rem_8rem]">
      <span>
        <span className="text-muted-foreground tabular-nums">{number}.</span>{" "}
        {title}
      </span>
      <div className="order-last col-span-3 h-2 rounded-full bg-muted sm:order-none sm:col-span-1">
        <div
          className="h-2 rounded-full bg-primary"
          style={{ width: `${(reached / enrolled) * 100}%` }}
        />
      </div>
      <span className="text-right font-medium tabular-nums">
        {reached}
        <span className="sr-only"> reached</span>
      </span>
      <span
        className={cn(
          "text-right whitespace-nowrap tabular-nums",
          isLargestDrop
            ? "font-semibold text-destructive"
            : "text-muted-foreground"
        )}
      >
        {isLargestDrop ? "Largest drop" : "Drop"} {drop}
      </span>
    </li>
  );
}

function QuizPassRates({
  quizzes,
  range,
}: {
  quizzes: QuizPassRate[];
  range: AnalyticsRange;
}) {
  if (quizzes.length === 0) {
    return (
      <EmptyCard title="No quizzes in this course">
        Quizzes are optional. Pass rates appear here once a lesson has one.
      </EmptyCard>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Quiz pass rates</h2>
        </CardTitle>
        <CardDescription>
          {ANALYTICS_RANGE_LABELS[range]}. Each enrolled student counts once per
          quiz, by their best attempt in this range, so a retake that passes is
          a pass.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-6">
          {quizzes.map((quiz) => (
            <QuizRow key={quiz.id} quiz={quiz} range={range} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function QuizRow({
  quiz,
  range,
}: {
  quiz: QuizPassRate;
  range: AnalyticsRange;
}) {
  const { title, lessonTitle, passingScore, students, passed, passRate } = quiz;

  return (
    <li className="space-y-2 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="font-medium">{title}</h3>
          <p className="text-muted-foreground">
            {lessonTitle}. Pass mark {formatPercent(passingScore)}
          </p>
        </div>
        {passRate !== null && (
          <span className="text-2xl font-bold tabular-nums">
            {formatPercent(passRate)}
          </span>
        )}
      </div>
      {passRate === null ? (
        <p className="text-muted-foreground">
          {range === "all"
            ? "No enrolled student has attempted this quiz yet."
            : "No enrolled student attempted this quiz in this range."}
        </p>
      ) : (
        <>
          <ShareBar share={passRate} />
          <p className="text-muted-foreground tabular-nums">
            {passed} of {students} {students === 1 ? "student" : "students"}{" "}
            passed
          </p>
        </>
      )}
    </li>
  );
}

function RevenueByCountry({
  revenue,
  pppEnabled,
  range,
}: {
  revenue: CountryRevenue;
  /** The course's setting now. It may have been different when a sale was made. */
  pppEnabled: boolean;
  range: AnalyticsRange;
}) {
  const { gross, countries, regions } = revenue;

  if (countries.length === 0) {
    return range === "all" ? (
      <EmptyCard title="No paid sales yet">
        Revenue by country appears here after this course&apos;s first paid
        sale.
      </EmptyCard>
    ) : (
      <EmptyCard title="No paid sales in this range">
        Revenue by country appears here when this course sells. Choose a longer
        range to look further back.
      </EmptyCard>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Revenue by country</h2>
        </CardTitle>
        <CardDescription>
          {ANALYTICS_RANGE_LABELS[range]}, {formatMoney(gross)} gross.{" "}
          {pppEnabled
            ? "Purchasing power parity (PPP) pricing is on for this course, with lower prices offered in tiers 2 to 4."
            : "Purchasing power parity (PPP) pricing is off for this course, so every country is offered the same price."}{" "}
          The tier comes from the buyer&apos;s country and does not show what
          price they were offered when they bought.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <dl className="grid gap-4 border-b pb-6 sm:grid-cols-3">
          <RegionTotal label="PPP tiers 2–4" {...regions.discounted} />
          <RegionTotal label="PPP tier 1" {...regions.fullPrice} />
          {countries.some(({ tier }) => tier === null) && (
            <RegionTotal label="Unknown country" {...regions.unknown} />
          )}
        </dl>
        <ul className="space-y-4 sm:space-y-3">
          {countries.map((row) => (
            <CountryRow
              key={row.country ?? "unknown"}
              row={row}
              total={gross}
            />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function RegionTotal({
  label,
  gross,
  share,
}: {
  label: string;
  gross: number;
  share: number;
}) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">
        <span className="text-2xl font-bold">{formatMoney(gross)}</span>{" "}
        <span className="text-sm text-muted-foreground">
          {formatPercent(share)}
        </span>
      </dd>
    </div>
  );
}

function CountryRow({
  row,
  total,
}: {
  row: CountryRevenue["countries"][number];
  total: number;
}) {
  const { name, tier, buyers, gross } = row;

  // On a phone the bar wraps onto its own line under the name and amount.
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_7rem]">
      <div>
        <p className="font-medium">{name}</p>
        <p className="text-muted-foreground">
          {tier === null ? "No country recorded" : `PPP tier ${tier}`}, {buyers}{" "}
          {buyers === 1 ? "buyer" : "buyers"}
        </p>
      </div>
      <div className="order-last col-span-2 sm:order-none sm:col-span-1">
        <ShareBar share={total > 0 ? gross / total : 0} />
      </div>
      <span className="text-right font-medium tabular-nums">
        {formatMoney(gross)}
      </span>
    </li>
  );
}

function ShareBar({ share }: { share: number }) {
  return (
    <div className="h-2 rounded-full bg-muted">
      <div
        className="h-2 rounded-full bg-primary"
        style={{ width: `${share * 100}%` }}
      />
    </div>
  );
}

function formatPercent(fraction: number) {
  return `${Math.round(fraction * 100)}%`;
}

export function CourseDetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-10 w-full sm:w-96" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <Card key={i} className="gap-2">
            <CardHeader>
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-8 w-20" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-5 w-full max-w-72" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-10 w-full" />
        </CardHeader>
        <CardContent className="space-y-8">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="h-6 w-56 max-w-full" />
              {Array.from({ length: 4 }).map((_, j) => (
                <Skeleton key={j} className="h-5 w-full" />
              ))}
            </div>
          ))}
        </CardContent>
      </Card>
      {[2, 6].map((rows) => (
        <Card key={rows}>
          <CardHeader>
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-10 w-full" />
          </CardHeader>
          <CardContent className="space-y-4">
            {Array.from({ length: rows }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
