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
import { cn } from "~/lib/utils";
import type { getCourseProgress } from "~/services/analyticsService";

type CourseProgress = ReturnType<typeof getCourseProgress>;
type FunnelModule = CourseProgress["modules"][number];
type FunnelLesson = FunnelModule["lessons"][number];

interface CourseOption {
  id: number;
  title: string;
  status: CourseStatus;
}

export interface CourseDetailData {
  courses: CourseOption[];
  /** Null only when there are no courses to choose from. */
  selected: { course: CourseOption; progress: CourseProgress } | null;
}

const STATUS_SUFFIX: Record<CourseStatus, string> = {
  [CourseStatus.Draft]: " (draft)",
  [CourseStatus.Published]: "",
  [CourseStatus.Archived]: " (archived)",
};

export function CourseDetailTab({
  data,
  onCourseChange,
}: {
  data: CourseDetailData;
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
    </div>
  );
}
