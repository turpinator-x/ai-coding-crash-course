import { Card, CardContent } from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";

export function CourseDetailTab() {
  return (
    <Card>
      <CardContent className="py-12 text-center">
        <p className="font-medium">Course detail isn&apos;t available yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Metrics for a single course will appear here.
        </p>
      </CardContent>
    </Card>
  );
}

export function CourseDetailSkeleton() {
  return <Skeleton className="h-48 w-full rounded-xl" />;
}
