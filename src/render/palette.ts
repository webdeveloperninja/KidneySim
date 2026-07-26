/**
 * The one palette, shared by pixi (numbers) and CSS (mirrored in styles.css).
 *
 * Retuned for a white specimen-stage ground. Every hue encodes a quantity — the
 * legend states which — so this table is also the legend's source of truth.
 *   arterial = oxygenated blood · venous = deoxygenated blood
 *   filtrate = plasma in the nephron · urine = the excretory ramp (dilute→concentrated)
 *   tissue   = eosin-stained organ
 */

import type { FlowKind } from './anatomy';

export const PALETTE = {
  paper: 0xffffff,
  ink: 0x2a2233, // hematoxylin-dark text, kept in the family
  tissue: 0xe7b9c6, // eosin pink organ fill
  tissueEdge: 0xc98098,

  arterial: 0xd1344b, // oxygenated (eosin red)
  venous: 0x6a5aa6, // deoxygenated (hematoxylin violet)
  filtrate: 0xcf9a1e, // straw plasma in the tubule
  urineDilute: 0xe6cf6a,
  urineMid: 0xc8841e,
  urineConc: 0x9c5410,
} as const;

/** Saturated particle tint per flow kind (reads on white). */
export const KIND_TINT: Record<FlowKind, number> = {
  arterial: PALETTE.arterial,
  venous: PALETTE.venous,
  filtrate: PALETTE.filtrate,
  urine: PALETTE.urineMid,
};

/** Pale lumen tint for the static vessel ground under the particles. */
export const LUMEN: Record<FlowKind, number> = {
  arterial: 0xf2ccd3,
  venous: 0xdad5ec,
  filtrate: 0xefe0b0,
  urine: 0xecdcae,
};

/** Blend two RGB ints by t∈[0,1]. Used for the urine dilute→concentrated ramp. */
export function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** Map a urine concentration 0..1 to a tint along the straw→amber→deep ramp. */
export function urineTint(concentration: number): number {
  return concentration < 0.5
    ? mix(PALETTE.urineDilute, PALETTE.urineMid, concentration * 2)
    : mix(PALETTE.urineMid, PALETTE.urineConc, (concentration - 0.5) * 2);
}
