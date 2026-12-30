import { useFetcher } from "react-router";
import { Star } from "lucide-react";
import { cn } from "~/lib/utils";
import type { RatingSummary } from "~/services/ratingService";

const STARS = [1, 2, 3, 4, 5];

function starClass(filled: boolean) {
  return filled ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40";
}

export function AverageRating({ summary }: { summary: RatingSummary | null }) {
  if (!summary) {
    return <span className="text-muted-foreground">No ratings yet</span>;
  }

  return (
    <span
      className="inline-flex items-center gap-1"
      aria-label={`Rated ${summary.average.toFixed(1)} out of 5 by ${summary.count}`}
    >
      {STARS.map((star) => (
        <Star
          key={star}
          className={cn(
            "size-4",
            starClass(star <= Math.round(summary.average))
          )}
        />
      ))}
      <span className="font-medium">{summary.average.toFixed(1)}</span>
      <span className="text-muted-foreground">({summary.count})</span>
    </span>
  );
}

export function RateCourse({ userRating }: { userRating: number | null }) {
  const fetcher = useFetcher<{ error?: string }>();
  // Show the clicked value while the request is still in flight
  const pending = fetcher.formData?.get("rating");
  const shown = pending ? Number(pending) : (userRating ?? 0);

  return (
    <fetcher.Form method="post">
      <p className="mb-1 text-sm font-medium">
        {userRating ? "Your rating" : "Rate this course"}
      </p>
      <div className="flex gap-1">
        {STARS.map((star) => (
          <button
            key={star}
            type="submit"
            name="rating"
            value={star}
            aria-label={`Rate ${star} out of 5`}
            aria-pressed={star === shown}
            className="cursor-pointer rounded p-0.5 hover:bg-muted"
          >
            <Star className={cn("size-6", starClass(star <= shown))} />
          </button>
        ))}
      </div>
      {fetcher.data?.error && (
        <p className="mt-1 text-sm text-destructive">{fetcher.data.error}</p>
      )}
    </fetcher.Form>
  );
}
