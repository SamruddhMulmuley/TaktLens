import { useTweenMap } from './useTween';

/** A number that counts smoothly to its new value, e.g. 300 → 350 units. */
export function AnimatedNumber({ value, format }: { value: number; format: (v: number) => string }) {
  const { v } = useTweenMap({ v: Number.isFinite(value) ? value : 0 });
  if (!Number.isFinite(value)) return <>{format(value)}</>;
  // Round to the precision of the final text so intermediate frames don't flicker extra decimals.
  return <>{format(v)}</>;
}
