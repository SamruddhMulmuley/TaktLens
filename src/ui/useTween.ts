import { useEffect, useRef, useState } from 'react';

/** Default length of value transitions. Short enough to never feel like waiting. */
export const TWEEN_MS = 320;

const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Smoothly animates a set of named numbers toward their targets. New keys appear at their target;
 * with `immediate` (e.g. while dragging) or reduced motion, values follow the targets exactly.
 */
export function useTweenMap(targets: Record<string, number>, immediate = false, duration = TWEEN_MS): Record<string, number> {
  const shownRef = useRef<Record<string, number>>(targets);
  const [, force] = useState(0);
  const signature = JSON.stringify(targets);
  const live = immediate || prefersReducedMotion();
  // While live, the shown values are the targets; keep the ref in step so the next tween starts here.
  if (live) shownRef.current = targets;

  useEffect(() => {
    if (live) return;
    const from = { ...shownRef.current };
    const to = targets;
    if (Object.keys(to).every((k) => from[k] === undefined || Math.abs(from[k] - to[k]) < 1e-6)) {
      shownRef.current = to;
      force((x) => x + 1);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const e = easeOutCubic(p);
      const cur: Record<string, number> = {};
      for (const k of Object.keys(to))
        cur[k] = from[k] === undefined || !Number.isFinite(from[k]) ? to[k] : from[k] + (to[k] - from[k]) * e;
      shownRef.current = cur;
      force((x) => x + 1);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, live, duration]);

  if (live) return targets;
  const out: Record<string, number> = {};
  for (const k of Object.keys(targets)) out[k] = shownRef.current[k] ?? targets[k];
  return out;
}
