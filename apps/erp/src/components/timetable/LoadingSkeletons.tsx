import { cn } from "@nkps/shared/lib/utils";

const BLOCK = "animate-pulse rounded bg-gray-200 dark:bg-muted";

/** Stands in for the class and teacher card lists. */
export function CardGridSkeleton({ cardClassName }: { cardClassName: string }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className={cn("erp-table-container p-3", cardClassName)}>
          <div className={cn(BLOCK, "h-4 w-2/5")} />
          <div className={cn(BLOCK, "mt-2 h-3 w-3/5")} />
          <div className={cn(BLOCK, "mt-3 h-1.5 w-full rounded-full")} />
        </div>
      ))}
    </div>
  );
}

/** Stands in for a timetable: one day's list on a phone, the week from `sm`. */
export function WeekGridSkeleton() {
  const periods = Array.from({ length: 8 }, (_, i) => i);
  const days = Array.from({ length: 6 }, (_, i) => i);
  return (
    <>
      <div className="sm:hidden">
        <div className={cn(BLOCK, "mb-3 h-21 rounded-xl")} />
        <div className="space-y-2">
          {periods.map((p) => (
            <div key={p} className="flex items-start gap-3">
              <div className="w-14 shrink-0 pt-2">
                <div className={cn(BLOCK, "h-4 w-8")} />
              </div>
              <div className={cn(BLOCK, "h-14 flex-1 rounded-lg")} />
            </div>
          ))}
        </div>
      </div>
      <div className="erp-table-container hidden sm:block">
        <div className="h-11 bg-gray-50 dark:bg-muted" />
        {periods.map((p) => (
          <div
            key={p}
            className="flex items-center gap-2 border-t border-gray-100 px-3 py-1 dark:border-border"
          >
            <div className="w-16 shrink-0">
              <div className={cn(BLOCK, "h-4 w-8")} />
            </div>
            {days.map((d) => (
              <div key={d} className={cn(BLOCK, "h-14 flex-1 rounded-lg")} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
