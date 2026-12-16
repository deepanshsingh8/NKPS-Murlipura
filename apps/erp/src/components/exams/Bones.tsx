import { cn } from "@nkps/shared/lib/utils";

/** One pulsing block of a loading skeleton. */
export function Bone({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded bg-gray-200 dark:bg-muted", className)}
    />
  );
}

/** A table's worth of them: a heading line, then rows. */
export function TableBones({
  rows = 6,
  columns = 5,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <div className="divide-y divide-gray-100 overflow-hidden dark:divide-border">
      {Array.from({ length: rows + 1 }, (_, r) => (
        <div key={r} className="flex h-11 items-center gap-4 px-2">
          {Array.from({ length: columns }, (_, c) => (
            <Bone key={c} className={cn("flex-1", r === 0 ? "h-3" : "h-4")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A label over an input. */
export function FieldBones() {
  return (
    <div className="space-y-1.5">
      <Bone className="h-3.5 w-24" />
      <Bone className="h-10 w-full rounded-lg sm:h-8" />
    </div>
  );
}
