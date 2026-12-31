import type { ReactNode } from "react";
import { Link } from "react-router";
import { RevenueChart } from "~/components/analytics/revenue-chart";
import { StarRating } from "~/components/star-rating";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";
import { UserAvatar } from "~/components/user-avatar";
import {
  ANALYTICS_RANGE_LABELS,
  PLATFORM_FEE_RATE,
  type AnalyticsRange,
} from "~/lib/analytics";
import { cn, formatMoney } from "~/lib/utils";
import type {
  getAudienceCounts,
  getAverageRevenuePerStudent,
  getRatings,
  getRevenueOverTime,
  getRevenueSummary,
  getTeamSeatCounts,
  getTopBuyers,
  getUnansweredQuestionCounts,
} from "~/services/analyticsService";

export interface OverviewData {
  revenue: ReturnType<typeof getRevenueSummary>;
  revenueOverTime: ReturnType<typeof getRevenueOverTime>;
  audience: ReturnType<typeof getAudienceCounts>;
  /** In cents, or null when nobody enrolled in the range. */
  averageRevenuePerStudent: ReturnType<typeof getAverageRevenuePerStudent>;
  teamSeats: ReturnType<typeof getTeamSeatCounts>;
  topBuyers: ReturnType<typeof getTopBuyers>;
  questions: ReturnType<typeof getUnansweredQuestionCounts>;
  ratings: ReturnType<typeof getRatings>;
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

function PanelEmpty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-6 text-center">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

const LONGER_RANGE_HINT = "Choose a longer range to look further back.";

function TopBuyersCard({
  buyers,
  range,
}: {
  buyers: OverviewData["topBuyers"];
  range: AnalyticsRange;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Top buyers</h2>
        </CardTitle>
        <CardDescription>
          {ANALYTICS_RANGE_LABELS[range]}, up to ten people by total spend,
          enrolled or not
        </CardDescription>
      </CardHeader>
      <CardContent>
        {buyers.length === 0 ? (
          <PanelEmpty
            title={
              range === "all" ? "No buyers yet" : "No buyers in this range"
            }
            hint={
              range === "all"
                ? "Your biggest customers are listed here after the first paid sale."
                : LONGER_RANGE_HINT
            }
          />
        ) : (
          <ol className="divide-y divide-border">
            {buyers.map((buyer, index) => (
              <li
                key={buyer.userId}
                className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
              >
                <span className="w-5 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                  {index + 1}
                </span>
                <UserAvatar
                  name={buyer.name}
                  avatarUrl={buyer.avatarUrl}
                  className="shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium break-words">
                      {buyer.name}
                    </span>
                    {buyer.seats > 0 && (
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                        Team
                      </span>
                    )}
                  </div>
                  {buyer.seats > 0 && (
                    <p className="text-sm text-muted-foreground">
                      Bought {buyer.seats}{" "}
                      {buyer.seats === 1 ? "seat" : "seats"},{" "}
                      {buyer.unredeemedSeats === 0 ? (
                        "all claimed"
                      ) : (
                        <span className="font-medium whitespace-nowrap text-foreground">
                          {buyer.unredeemedSeats} unused
                        </span>
                      )}
                    </p>
                  )}
                </div>
                <span className="shrink-0 font-medium tabular-nums">
                  {formatMoney(buyer.spent)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function QuestionsCard({
  questions,
  range,
}: {
  questions: OverviewData["questions"];
  range: AnalyticsRange;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Unanswered questions</h2>
        </CardTitle>
        <CardDescription>
          Student questions with no reply from the instructor or an admin
        </CardDescription>
      </CardHeader>
      <CardContent>
        {questions.allTime === 0 ? (
          <PanelEmpty
            title="No questions waiting"
            hint="Questions students ask on lessons are counted here until they get a reply."
          />
        ) : (
          <>
            <dl className="flex flex-wrap gap-x-10 gap-y-4">
              {range !== "all" && (
                <div className="flex flex-col-reverse">
                  <dt className="text-sm text-muted-foreground">
                    Asked in the {ANALYTICS_RANGE_LABELS[range].toLowerCase()}
                  </dt>
                  <dd className="text-3xl font-bold tabular-nums">
                    {questions.inRange}
                  </dd>
                </div>
              )}
              <div className="flex flex-col-reverse">
                <dt className="text-sm text-muted-foreground">
                  Still waiting, all time
                </dt>
                <dd className="text-3xl font-bold tabular-nums">
                  {questions.allTime}
                </dd>
              </div>
            </dl>
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link to="/instructor/questions">Go to Questions</Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function RatingsCard({
  ratings,
  range,
}: {
  ratings: OverviewData["ratings"];
  range: AnalyticsRange;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Course ratings</h2>
        </CardTitle>
        <CardDescription>
          {range === "all"
            ? "All time, courses with at least one rating"
            : `Given or changed in the ${ANALYTICS_RANGE_LABELS[range].toLowerCase()}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {ratings.count === 0 ? (
          <PanelEmpty
            title={
              range === "all" ? "No ratings yet" : "No ratings in this range"
            }
            hint={
              range === "all"
                ? "Star ratings from students appear here."
                : LONGER_RANGE_HINT
            }
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border pb-3">
              <span className="font-medium">Overall</span>
              <StarRating
                average={ratings.average}
                count={ratings.count}
                size="md"
              />
            </div>
            <ul className="space-y-3 pt-3">
              {ratings.courses.map((course) => (
                <li
                  key={course.courseId}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm"
                >
                  <span className="min-w-0 break-words">{course.title}</span>
                  <StarRating average={course.average} count={course.count} />
                </li>
              ))}
            </ul>
          </>
        )}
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
  const {
    revenue,
    revenueOverTime,
    audience,
    averageRevenuePerStudent,
    teamSeats,
  } = data;
  const { interval, points } = revenueOverTime;
  const feePercent = `${Math.round(PLATFORM_FEE_RATE * 100)}%`;
  const rangeLabel = ANALYTICS_RANGE_LABELS[range];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard label="Gross revenue" value={formatMoney(revenue.gross)}>
          Everything buyers paid, before the platform fee
        </StatCard>
        <StatCard
          label={`Platform fee (${feePercent})`}
          value={formatMoney(revenue.fee)}
        >
          The platform&apos;s share of gross revenue
        </StatCard>
        <StatCard label="Net earnings" value={formatMoney(revenue.net)}>
          Gross revenue minus the platform fee. Not a payout.
        </StatCard>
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
            <div className="flex h-64 items-center justify-center">
              <PanelEmpty
                title={
                  range === "all"
                    ? "No paid sales yet"
                    : "No paid sales in this range"
                }
                hint={
                  range === "all"
                    ? "Revenue appears here after the first paid sale."
                    : LONGER_RANGE_HINT
                }
              />
            </div>
          ) : (
            <RevenueChart interval={interval} points={points} />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Buyers"
          value={audience.buyers.toLocaleString("en-US")}
        >
          {audience.buyers > 0
            ? "People who paid. A team purchase counts as one buyer."
            : range === "all"
              ? "Nobody has paid for a course yet."
              : "Nobody paid for a course in this range."}
        </StatCard>
        <StatCard
          label="Students enrolled"
          value={audience.students.toLocaleString("en-US")}
        >
          {audience.students > 0
            ? "People who joined a course, including on a team seat."
            : range === "all"
              ? "Nobody has enrolled yet."
              : "Nobody enrolled in this range."}
        </StatCard>
        <StatCard
          label="Average revenue per student"
          value={
            averageRevenuePerStudent === null
              ? "–"
              : formatMoney(averageRevenuePerStudent)
          }
        >
          {averageRevenuePerStudent === null
            ? "Needs at least one enrolled student."
            : "What each enrolled student paid, plus their share of any team purchase. Before the platform fee."}
        </StatCard>
        <StatCard
          label="Unused team seats (all time)"
          value={teamSeats.unredeemed.toLocaleString("en-US")}
        >
          {teamSeats.seats === 0
            ? "No team has bought seats yet."
            : teamSeats.unredeemed === 0
              ? "Every seat bought by a team has been claimed."
              : `Not claimed yet, of ${teamSeats.seats.toLocaleString("en-US")} seats bought by teams.`}
        </StatCard>
      </div>

      <TopBuyersCard buyers={data.topBuyers} range={range} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <QuestionsCard questions={data.questions} range={range} />
        <RatingsCard ratings={data.ratings} range={range} />
      </div>
    </div>
  );
}

function StatCardsSkeleton({
  count,
  className,
}: {
  count: number;
  className: string;
}) {
  return (
    <div className={cn("grid gap-4", className)}>
      {Array.from({ length: count }).map((_, i) => (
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
  );
}

function PanelSkeleton({ height }: { height: string }) {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-5 w-64 max-w-full" />
      </CardHeader>
      <CardContent>
        <Skeleton className={cn("w-full", height)} />
      </CardContent>
    </Card>
  );
}

export function OverviewSkeleton() {
  return (
    <div className="space-y-6">
      <StatCardsSkeleton count={3} className="md:grid-cols-3" />
      <PanelSkeleton height="h-64" />
      <StatCardsSkeleton count={4} className="sm:grid-cols-2 xl:grid-cols-4" />
      <PanelSkeleton height="h-96" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <PanelSkeleton height="h-28" />
        <PanelSkeleton height="h-28" />
      </div>
    </div>
  );
}
