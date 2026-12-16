"use client";

import { useEffect, useRef } from "react";

/**
 * Leans its child in the direction the cursor is moving, by how fast, and
 * settles flat when the cursor stops. For image cards on the public site, not
 * for anything people read closely or work in.
 *
 * Its own element, so it never fights a transform on the child. Mouse only,
 * and off with reduced motion.
 */
export function VelocityTilt({
  children,
  max = 7,
  className,
}: {
  children: React.ReactNode;
  /** Steepest lean, in degrees. */
  max?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last: { x: number; y: number; t: number } | null = null;
    let targetX = 0;
    let targetY = 0;
    let x = 0;
    let y = 0;

    const clamp = (v: number) => Math.max(-max, Math.min(max, v));

    const tick = () => {
      // Speed decays on its own, so a resting cursor means a flat card.
      targetX *= 0.9;
      targetY *= 0.9;
      x += (targetX - x) * 0.15;
      y += (targetY - y) * 0.15;
      const settled =
        Math.abs(x) + Math.abs(y) + Math.abs(targetX) + Math.abs(targetY) < 0.05;
      if (settled) {
        x = y = targetX = targetY = 0;
        el.style.transform = "";
        frame = 0;
        return;
      }
      el.style.transform = `perspective(900px) rotateX(${y.toFixed(2)}deg) rotateY(${x.toFixed(2)}deg)`;
      frame = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || reduced.matches) return;
      if (last) {
        const dt = Math.max(8, e.timeStamp - last.t);
        targetX = clamp(((e.clientX - last.x) / dt) * 8);
        targetY = clamp((-(e.clientY - last.y) / dt) * 8);
        if (!frame) frame = requestAnimationFrame(tick);
      }
      last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    };
    const onLeave = () => {
      last = null;
    };

    el.addEventListener("pointermove", onMove, { passive: true });
    el.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [max]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
