"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { cn } from "@nkps/shared/lib/utils"

/**
 * A destructive button that has to be held. Releasing early cancels, and the
 * label says "Hold" for a moment so a plain click does not look broken.
 *
 * Works with a pointer, with Enter/Space held down, and with assistive tech
 * that can only send a plain click (there, the first click arms it and the
 * second commits, since "hold" is not something a screen reader can do).
 */
export function HoldButton({
  onConfirm,
  children,
  duration = 900,
  disabled,
  className,
}: {
  onConfirm: () => void
  children: React.ReactNode
  duration?: number
  disabled?: boolean
  className?: string
}) {
  const [holding, setHolding] = useState(false)
  const [armed, setArmed] = useState(false)
  const [hint, setHint] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const usedPointer = useRef(false)

  const cancel = useCallback(() => {
    if (!timer.current) return
    clearTimeout(timer.current)
    timer.current = null
    setHolding(false)
    setHint(true)
  }, [])

  useEffect(() => {
    if (!hint) return
    const t = setTimeout(() => setHint(false), 1400)
    return () => clearTimeout(t)
  }, [hint])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  function start() {
    if (disabled || timer.current) return
    setArmed(false)
    setHint(false)
    setHolding(true)
    timer.current = setTimeout(() => {
      timer.current = null
      setHolding(false)
      onConfirm()
    }, duration)
  }

  const isHoldKey = (e: React.KeyboardEvent) => e.key === "Enter" || e.key === " "

  return (
    <button
      type="button"
      data-slot="hold-button"
      disabled={disabled}
      onPointerDown={(e) => {
        usedPointer.current = true
        if (e.button === 0) start()
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onBlur={() => {
        cancel()
        setArmed(false)
      }}
      onKeyDown={(e) => {
        if (!isHoldKey(e)) return
        e.preventDefault()
        if (!e.repeat) start()
      }}
      onKeyUp={(e) => {
        if (!isHoldKey(e)) return
        e.preventDefault()
        cancel()
      }}
      onClick={() => {
        // The click that ends a pointer press. The hold already decided.
        if (usedPointer.current) {
          usedPointer.current = false
          return
        }
        if (armed) onConfirm()
        else setArmed(true)
      }}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "relative inline-flex h-11 shrink-0 touch-none items-center justify-center overflow-hidden rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-medium whitespace-nowrap text-red-700 transition-transform outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-3 focus-visible:ring-red-500/30 disabled:pointer-events-none disabled:opacity-50 sm:h-8 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
        holding && "scale-[0.98]",
        className
      )}
    >
      {/* Kept in the layout while hinting, so the button does not resize. */}
      <span className={hint ? "invisible" : undefined}>{children}</span>
      {hint && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center">
          Hold
        </span>
      )}
      {/* The same label in white on red, uncovered left to right. */}
      <span
        aria-hidden
        className="absolute inset-0 flex items-center justify-center bg-red-600 text-white"
        style={{
          clipPath: holding ? "inset(0 0 0 0)" : "inset(0 100% 0 0)",
          transition: `clip-path ${holding ? duration : 200}ms ${holding ? "linear" : "ease-out"}`,
        }}
      >
        {children}
      </span>
      <span role="status" className="sr-only">
        {armed ? "Press again to confirm" : hint ? "Press and hold to confirm" : ""}
      </span>
    </button>
  )
}
