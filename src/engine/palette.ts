/**
 * The house palette, shared by pixi (numbers) and CSS (mirrored in styles.css).
 *
 * Every hue encodes a quantity, and a hue means the SAME thing in every
 * simulation in the library — arterial red is oxygenated blood whether you are
 * looking at a kidney or a lung. That consistency is why this table lives in the
 * engine and not in a sim.
 *
 *   arterial = oxygenated blood · venous = deoxygenated blood
 *   cyanotic = the far end of the desaturation ramp
 *   filtrate = plasma in the nephron · urine = the excretory ramp
 *   tissue   = eosin-stained organ
 *
 * Anything that means something in ONE simulation only (the urine
 * dilute→concentrated ramp, the oxygen saturation ramp) belongs in that sim's
 * own palette module, built out of these stops.
 */

export const PALETTE = {
  paper: 0xffffff,
  ink: 0x2a2233, // hematoxylin-dark text, kept in the family
  tissue: 0xe7b9c6, // eosin pink organ fill
  tissueEdge: 0xc98098,

  arterial: 0xd1344b, // oxygenated (eosin red)
  venous: 0x6a5aa6, // deoxygenated (hematoxylin violet)
  cyanotic: 0x2f2455, // severely desaturated — the dusky end of the ramp
  filtrate: 0xcf9a1e, // straw plasma in the tubule
  urineDilute: 0xe6cf6a,
  urineMid: 0xc8841e,
  urineConc: 0x9c5410,
  air: 0x8fb8c9, // inspired gas / airway
} as const;

/** Pale lumen tints, the static vessel ground drawn under the particles. */
export const LUMEN = {
  arterial: 0xf2ccd3,
  venous: 0xdad5ec,
  filtrate: 0xefe0b0,
  urine: 0xecdcae,
  air: 0xdcebf1,
} as const;

/** Blend two RGB ints by t∈[0,1]. */
export function mix(a: number, b: number, t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * k);
  const g = Math.round(ag + (bg - ag) * k);
  const bl = Math.round(ab + (bb - ab) * k);
  return (r << 16) | (g << 8) | bl;
}
