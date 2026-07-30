/**
 * Scalar helpers every model needs. Pure, no units, no domain knowledge.
 */

export const clamp = (x: number, lo: number, hi: number): number =>
  x < lo ? lo : x > hi ? hi : x;

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Smooth 0→1 ease, flat at both ends. Used wherever a hard edge would read as a seam. */
export const smoothstep = (t: number): number => {
  const k = clamp01(t);
  return k * k * (3 - 2 * k);
};

/**
 * One step of first-order relaxation toward a target: x += (target − x)·dt/τ.
 *
 * The dt/τ factor is clamped to 1, which makes the step unconditionally stable —
 * a long frame (a backgrounded tab, a slow first paint) lands exactly on the
 * target instead of overshooting into oscillation.
 */
export function relax(current: number, target: number, dt: number, tau: number): number {
  return current + (target - current) * Math.min(1, dt / tau);
}
