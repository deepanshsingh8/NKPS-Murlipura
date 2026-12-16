"use client"

import { useEffect, useState } from "react"

import { cn } from "@nkps/shared/lib/utils"

const FADE_MS = 260

/**
 * Cross-fades a skeleton into the content it stood in for. Content that was
 * ready on first render appears at once, with no animation.
 *
 * `children` is not rendered while loading. If it reads data that may still
 * be null, pass a function so it is not evaluated early.
 */
export function SkeletonHandoff({
  loading,
  skeleton,
  children,
  className,
}: {
  loading: boolean
  skeleton: React.ReactNode
  children: React.ReactNode | (() => React.ReactNode)
  className?: string
}) {
  const [phase, setPhase] = useState<"loading" | "leaving" | "idle">(
    loading ? "loading" : "idle"
  )
  if (loading && phase !== "loading") setPhase("loading")
  if (!loading && phase === "loading") setPhase("leaving")

  useEffect(() => {
    if (phase !== "leaving") return
    const t = setTimeout(() => setPhase("idle"), FADE_MS)
    return () => clearTimeout(t)
  }, [phase])

  return (
    <div className={cn("relative", className)} aria-busy={loading || undefined}>
      {!loading && (
        <div className={phase === "leaving" ? "animate-in fade-in duration-250" : undefined}>
          {typeof children === "function" ? children() : children}
        </div>
      )}
      {(loading || phase === "leaving") && (
        <div
          key="skeleton"
          aria-hidden={!loading || undefined}
          className={
            loading
              ? undefined
              : "pointer-events-none absolute inset-0 overflow-hidden animate-out fade-out fill-mode-forwards duration-250"
          }
        >
          {skeleton}
        </div>
      )}
    </div>
  )
}
