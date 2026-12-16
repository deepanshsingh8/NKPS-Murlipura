import { cn } from "@nkps/shared/lib/utils";

const BAR = "animate-pulse rounded bg-gray-200 dark:bg-muted";

/** Stands in for a data table while its rows load. */
export function TableSkeleton({
  columns,
  rows = 8,
  toolbar = false,
  className,
}: {
  columns: number;
  rows?: number;
  /** Leave room for the export button that sits above the table. */
  toolbar?: boolean;
  className?: string;
}) {
  const cells = Array.from({ length: columns }, (_, c) => c);
  return (
    <div>
      {toolbar && (
        <div className="mb-3 flex justify-end">
          <div className={cn(BAR, "h-10 w-24 sm:h-8")} />
        </div>
      )}
      <div className={cn("overflow-hidden", className)}>
        <div className="flex h-11 items-center border-b border-gray-100 bg-gray-50/60 dark:border-border dark:bg-muted/50">
          {cells.map((c) => (
            <div key={c} className="min-w-28 flex-1 px-3">
              <div className={cn(BAR, "h-3 w-1/2")} />
            </div>
          ))}
        </div>
        {Array.from({ length: rows }, (_, r) => (
          <div
            key={r}
            className="flex h-13 items-center border-b border-gray-100 last:border-b-0 dark:border-border"
          >
            {cells.map((c) => (
              <div key={c} className="min-w-28 flex-1 px-3">
                <div className={cn(BAR, "h-3.5", (r + c) % 3 === 0 ? "w-3/4" : "w-1/2")} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
