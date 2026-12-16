"use client"

import { Button } from "@nkps/shared/components/ui/button"
import { cn } from "@nkps/shared/lib/utils"

/**
 * A button that becomes its own progress bar while the work runs.
 *
 * Pass `progress` (0-100) only when it is real: files done out of files total.
 * Leave it out for work of unknown length and a sweep runs instead. An
 * invented percentage is worse than none.
 */
export function ProgressButton({
  pending,
  progress,
  pendingLabel,
  children,
  disabled,
  className,
  ...props
}: React.ComponentProps<typeof Button> & {
  pending: boolean
  progress?: number
  pendingLabel: React.ReactNode
}) {
  const known = typeof progress === "number"
  const pct = known ? Math.min(100, Math.max(0, progress)) : 0

  return (
    <Button
      disabled={pending || disabled}
      aria-busy={pending || undefined}
      className={cn(
        "relative isolate overflow-hidden",
        pending && "disabled:opacity-100",
        className
      )}
      {...props}
    >
      {pending && (
        <span
          {...(known
            ? { role: "progressbar", "aria-valuenow": Math.round(pct), "aria-valuemin": 0, "aria-valuemax": 100, "aria-label": "Progress" }
            : { "aria-hidden": true })}
          className="absolute inset-0 -z-10"
        >
          <span
            className={cn(
              "block h-full bg-current opacity-25",
              known
                ? "w-full origin-left transition-transform duration-300 ease-glide"
                : "w-1/3 animate-progress-sweep"
            )}
            style={known ? { transform: `scaleX(${pct / 100})` } : undefined}
          />
        </span>
      )}
      {pending ? <span className="tabular-nums">{pendingLabel}</span> : children}
    </Button>
  )
}
