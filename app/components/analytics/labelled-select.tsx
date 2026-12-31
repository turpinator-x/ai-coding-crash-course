import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

export function LabelledSelect({
  label,
  value,
  onChange,
  className,
  children,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  className?: string;
  /** The `<option>` elements. */
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex w-full flex-col gap-1 text-sm font-medium",
        className
      )}
    >
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 rounded-md border border-input bg-background px-3 text-sm font-normal ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
      </select>
    </label>
  );
}
