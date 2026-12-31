import type {
  getCourseProgress,
  listCourses,
} from "~/services/analyticsService";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

// ─── Course Detail ───
// One course's completion figures and lesson drop-off funnel. Plain HTML bars:
// a funnel is a long list of labelled rows. The arithmetic lives in
// analyticsService; only bar widths are worked out here.

type Courses = ReturnType<typeof listCourses>;
type CourseProgress = NonNullable<ReturnType<typeof getCourseProgress>>;

function Headline({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label} · all time</CardDescription>
        <CardTitle className="text-3xl tabular-nums">{value}</CardTitle>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardHeader>
    </Card>
  );
}

function DropOffFunnel({ progress }: { progress: CourseProgress }) {
  const { students, modules } = progress;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lesson drop-off · all time</CardTitle>
        <CardDescription>
          Students who got at least as far as each lesson, out of {students}{" "}
          enrolled. The red figure is how many were lost since the lesson
          before.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {modules.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            This course has no lessons yet.
          </p>
        ) : (
          modules.map((courseModule) => (
            <section key={courseModule.id}>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 border-b pb-1">
                <h3 className="font-medium">{courseModule.title}</h3>
                <p className="text-xs text-muted-foreground">
                  {courseModule.reached} reached this module ·{" "}
                  {courseModule.drop} lost
                </p>
              </div>
              <ul className="space-y-2">
                {courseModule.lessons.map((lesson) => (
                  <li
                    key={lesson.id}
                    className="grid grid-cols-[1fr_3rem_3rem] items-center gap-3 text-sm sm:grid-cols-[16rem_1fr_3rem_3rem]"
                  >
                    <span className="col-span-3 truncate sm:col-span-1">
                      {lesson.title}
                    </span>
                    <div
                      className="h-2 overflow-hidden rounded-full bg-muted"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{
                          width: `${(lesson.reached / students) * 100}%`,
                        }}
                      />
                    </div>
                    <span className="text-right tabular-nums">
                      {lesson.reached}
                      <span className="sr-only"> students reached</span>
                    </span>
                    <span className="text-right tabular-nums text-destructive">
                      {lesson.drop > 0 && (
                        <>
                          −{lesson.drop}
                          <span className="sr-only"> lost</span>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </CardContent>
    </Card>
  );
}

export function CourseDetailPanel({
  courses,
  courseId,
  progress,
  onSelectCourse,
}: {
  courses: Courses;
  courseId: number | null;
  progress: CourseProgress | null;
  onSelectCourse: (courseId: string) => void;
}) {
  if (courseId === null || progress === null) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          There are no courses to show yet.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Select value={String(courseId)} onValueChange={onSelectCourse}>
        <SelectTrigger className="w-full sm:w-96" aria-label="Course">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {courses.map((course) => (
            <SelectItem key={course.id} value={String(course.id)}>
              {course.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {progress.students === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            No one is enrolled in this course yet. Progress and drop-off will
            appear once someone is.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Headline
              label="Average progress"
              value={
                progress.averageProgress === null
                  ? "—"
                  : `${progress.averageProgress}%`
              }
              hint="Lessons completed, averaged over enrolled students"
            />
            <Headline
              label="Students finished"
              value={progress.finished}
              hint="Completed every lesson, or marked complete"
            />
          </div>
          <DropOffFunnel progress={progress} />
        </>
      )}
    </div>
  );
}
