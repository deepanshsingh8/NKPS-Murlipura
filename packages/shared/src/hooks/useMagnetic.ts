import { useCallback } from "react";

const canPull = () =>
  window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Pulls an element a few pixels toward a nearby cursor. Returns a ref.
 *
 * A ref rather than a wrapper because the main user is position: fixed, and a
 * transformed wrapper would become the thing it is fixed to. It writes the
 * `translate` property, so a hover scale or a `transform` animation on the
 * same element keeps working. Does nothing on touch or with reduced motion.
 */
export function useMagnetic<T extends HTMLElement>({
  reach = 48,
  max = 8,
}: { reach?: number; max?: number } = {}) {
  return useCallback(
    (el: T | null) => {
      if (!el) return;
      let x = 0;
      let y = 0;
      const base = el.style.transition;

      const pull = (nextX: number, nextY: number) => {
        if (nextX === x && nextY === y) return;
        x = nextX;
        y = nextY;
        el.style.translate = x || y ? `${x}px ${y}px` : "";
      };

      const onMove = (e: PointerEvent) => {
        if (!canPull()) return pull(0, 0);
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left - x + r.width / 2);
        const dy = e.clientY - (r.top - y + r.height / 2);
        const limitX = r.width / 2 + reach;
        const limitY = r.height / 2 + reach;
        if (Math.abs(dx) > limitX || Math.abs(dy) > limitY) return pull(0, 0);
        pull((dx / limitX) * max, (dy / limitY) * max);
      };
      const onLeave = () => pull(0, 0);

      el.style.transition =
        "translate 300ms cubic-bezier(0.22, 1, 0.36, 1), scale 200ms, filter 200ms, box-shadow 200ms";
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
      return () => {
        window.removeEventListener("pointermove", onMove);
        document.documentElement.removeEventListener("pointerleave", onLeave);
        el.style.transition = base;
        el.style.translate = "";
      };
    },
    [reach, max]
  );
}
