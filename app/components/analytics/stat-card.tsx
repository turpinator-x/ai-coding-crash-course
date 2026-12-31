import type { ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";

/** One headline figure, with a sentence saying what it counts. */
export function StatCard({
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

export function StatCardSkeleton() {
  return (
    <Card className="gap-2">
      <CardHeader>
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-9 w-36" />
      </CardHeader>
      <CardContent className="space-y-2">
        <Skeleton className="h-4 w-full max-w-60" />
        <Skeleton className="h-4 w-24" />
      </CardContent>
    </Card>
  );
}
