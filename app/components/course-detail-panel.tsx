import type {
  getCountryRevenue,
  getCourseProgress,
  getQuizPassRates,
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
import { formatMoney } from "~/lib/analytics";
import { COUNTRIES } from "~/lib/ppp";
import { Figure } from "~/components/figure";

// ─── Course Detail ───
// One course's completion figures, lesson drop-off funnel, quiz pass rates and
// revenue by country. Plain HTML bars: a funnel is a long list of labelled
// rows. The arithmetic lives in analyticsService; only bar widths are worked
// out here.

type Courses = ReturnType<typeof listCourses>;
type CourseProgress = NonNullable<ReturnType<typeof getCourseProgress>>;

function DropOffFunnel({ progress }: { progress: CourseProgress }) {
  const { students, modules } = progress;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lesson drop-off · all time</CardTitle>
        <CardDescription>
          Students who got at least as far as each lesson, out of {students}{" "}
          enrolled. The red figure is how many were lost since the lesson
          before; on the first lesson, it is those who never started.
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

type QuizRates = NonNullable<ReturnType<typeof getQuizPassRates>>;
type CountryRevenue = NonNullable<ReturnType<typeof getCountryRevenue>>;

const countryNames = new Map(COUNTRIES.map((c) => [c.code, c.name]));

function QuizPanel({ quizzes }: { quizzes: QuizRates }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quiz pass rates</CardTitle>
        <CardDescription>
          Enrolled students, one result each: their best attempt made in this
          period.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {quizzes.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            This course has no quizzes.
          </p>
        ) : (
          <ul className="space-y-3">
            {quizzes.map((quiz) => (
              <li
                key={quiz.quizId}
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <div>
                  <p className="font-medium">{quiz.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {quiz.lessonTitle}
                  </p>
                </div>
                {quiz.passRate === null ? (
                  <span className="text-muted-foreground">
                    No attempts in this period
                  </span>
                ) : (
                  <span className="tabular-nums">
                    <span className="font-semibold">{quiz.passRate}%</span>{" "}
                    <span className="text-muted-foreground">
                      ({quiz.passed} of {quiz.attempted} passed)
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function CountryPanel({ revenue }: { revenue: CountryRevenue }) {
  const { total, pppRevenue, countries, pppEnabled } = revenue;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Revenue by buyer country</CardTitle>
        <CardDescription>
          Gross revenue from sales in this period.
          {!pppEnabled &&
            " Purchasing power parity is currently off for this course."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {countries.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No sales in this period yet.
          </p>
        ) : (
          <>
            <p className="mb-4 text-sm">
              <span className="text-2xl font-semibold tabular-nums">
                {formatMoney(pppRevenue)}
              </span>{" "}
              <span className="text-muted-foreground">
                of {formatMoney(total)} came from countries in a PPP discount
                tier
              </span>
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Country</th>
                    <th className="py-2 pr-4 text-right font-medium">Sales</th>
                    <th className="py-2 text-right font-medium">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {countries.map((row) => (
                    <tr
                      key={row.country ?? "unknown"}
                      className="border-b last:border-0"
                    >
                      <td className="py-2 pr-4">
                        {row.country === null
                          ? "Not recorded"
                          : (countryNames.get(row.country) ?? row.country)}
                        {row.discounted && (
                          <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                            PPP region
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {row.sales}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {formatMoney(row.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function CourseDetailPanel({
  courses,
  courseId,
  progress,
  quizzes,
  countryRevenue,
  onSelectCourse,
}: {
  courses: Courses;
  courseId: number | null;
  progress: CourseProgress | null;
  quizzes: QuizRates | null;
  countryRevenue: CountryRevenue | null;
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
            <Figure
              label="Average progress · all time"
              value={
                progress.averageProgress === null
                  ? "—"
                  : `${progress.averageProgress}%`
              }
              hint="Lessons completed, averaged over enrolled students"
            />
            <Figure
              label="Students finished · all time"
              value={progress.finished}
              hint="Completed every lesson, or marked complete"
            />
          </div>
          <DropOffFunnel progress={progress} />
        </>
      )}

      {/* Outside the branch above: seats can be sold before anyone enrols. */}
      {quizzes && <QuizPanel quizzes={quizzes} />}
      {countryRevenue && <CountryPanel revenue={countryRevenue} />}
    </div>
  );
}
