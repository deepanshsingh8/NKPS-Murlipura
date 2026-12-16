"use client"

import { useLayoutEffect, useRef } from "react"

import { cn } from "@nkps/shared/lib/utils"

/**
 * The sliding "you are here" mark for a hand-rolled strip: segmented
 * controls, filter chips, link tabs. Real tablists get this from `TabsList`.
 *
 * Put it inside the strip and mark the active item:
 *
 *   <div className="relative isolate flex ...">
 *     <GlideIndicator activeKey={value} className="rounded-lg bg-white" />
 *     <button data-glide-active={value === "a" || undefined}>…</button>
 *   </div>
 *
 * The strip must be `relative isolate`: `relative` makes it what the item
 * offsets are measured from, `isolate` lets the mark sit behind the labels
 * but in front of the strip's own background.
 *
 * It slides only when `activeKey` changes. If the strip itself rearranges
 * (tabs arriving late, a count changing), the mark moves with it at once.
 * Pass `layoutKey` when items are added or removed while the key stays put.
 */
export function GlideIndicator({
  activeKey,
  layoutKey,
  variant = "pill",
  className,
}: {
  activeKey: string | number | null | undefined
  layoutKey?: string | number
  variant?: "pill" | "underline"
  className?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const placedKey = useRef<typeof activeKey>(undefined)

  useLayoutEffect(() => {
    const mark = ref.current
    const strip = mark?.parentElement
    if (!mark || !strip) return

    const place = (glide: boolean) => {
      const item = strip.querySelector<HTMLElement>("[data-glide-active]")
      if (!item || item.offsetWidth === 0) {
        mark.style.opacity = "0"
        delete mark.dataset.ready
        return
      }
      const next: Record<string, string> = {
        left: `${item.offsetLeft}px`,
        width: `${item.offsetWidth}px`,
      }
      if (variant === "pill") {
        next.top = `${item.offsetTop}px`
        next.height = `${item.offsetHeight}px`
      }
      const moved = Object.keys(next).some(
        (k) => mark.style.getPropertyValue(k) !== next[k]
      )
      if (moved) {
        // The first placement never slides in from the corner. A resize that
        // lands mid-slide bends the slide instead of cutting it short.
        const slide =
          Boolean(mark.dataset.ready) &&
          (glide || mark.getAnimations().length > 0)
        if (!slide) mark.style.transition = "none"
        for (const k in next) mark.style.setProperty(k, next[k])
        if (!slide) {
          void mark.offsetWidth
          mark.style.transition = ""
        }
      }
      mark.style.opacity = "1"
      mark.dataset.ready = "true"
    }

    place(placedKey.current !== activeKey)
    placedKey.current = activeKey
    // Labels carry counts that arrive late, and any of them can move the rest.
    const observer = new ResizeObserver(() => place(false))
    observer.observe(strip)
    for (const child of strip.children) {
      if (child !== mark) observer.observe(child)
    }
    return () => observer.disconnect()
  }, [activeKey, layoutKey, variant])

  return (
    <span
      ref={ref}
      aria-hidden
      className={cn(
        "pointer-events-none absolute -z-10 opacity-0 transition-[left,top,width,height] duration-300 ease-glide",
        variant === "underline" && "bottom-0 h-0.5",
        className
      )}
    />
  )
}
