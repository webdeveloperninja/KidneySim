/**
 * This body's view of the house palette.
 *
 * Re-exports the shared stops so the rest of the package has one palette import,
 * and adds the two ramps that only mean something here.
 *
 * The important change from the separate models: arterial and venous are no
 * longer fixed labels painted on a vessel. They are live measurements. "Arterial
 * red" is what fully saturated blood happens to look like — hold your breath and
 * the aorta, the renal artery and the glomerulus all slide toward violet, then
 * toward the dusky blue of real cyanosis. The kidney's blood supply going dark
 * while nothing renal has been touched is the merge, drawn.
 */

import { PALETTE, LUMEN, mix } from '../../engine/palette';
import type { KindStyle } from '../../engine/flow';
import { lerp, smoothstep } from '../../engine/math';
import type { State } from './model';

export { PALETTE, LUMEN, mix };

/** Map a urine concentration 0..1 to a tint along the straw→amber→deep ramp. */
export function urineTint(concentration: number): number {
  return concentration < 0.5
    ? mix(PALETTE.urineDilute, PALETTE.urineMid, concentration * 2)
    : mix(PALETTE.urineMid, PALETTE.urineConc, (concentration - 0.5) * 2);
}

/**
 * Saturation → tint.
 *
 * The break at 0.75 is not arbitrary: it is roughly mixed venous saturation, so
 * the ramp is anchored at the two colours the legend names. Above it, blood
 * reddens toward fully-saturated arterial; below it, it slides past venous into
 * the dusky blue of real cyanosis.
 */
export function oxyTint(sat: number): number {
  return sat >= 0.75
    ? mix(PALETTE.venous, PALETTE.arterial, (sat - 0.75) / 0.25)
    : mix(PALETTE.cyanotic, PALETTE.venous, sat / 0.75);
}

/** Blood crossing an alveolar capillary: venous in, arterial out. */
const acrossAlveolus = (t: number, s: State) => oxyTint(lerp(s.svo2, s.sao2, smoothstep(t)));
/** Blood crossing a tissue bed: the same trade, in reverse. */
const acrossTissue = (t: number, s: State) => oxyTint(lerp(s.sao2, s.svo2, smoothstep(t)));

export const EXCHANGE_TINT = { acrossAlveolus, acrossTissue };

/**
 * How each flow kind draws.
 *
 * Filtrate grains are small — they are plasma inside a microscopic tubule. Urine
 * grains are the largest in the scene on purpose: only ~1% of filtrate survives
 * reabsorption, so the ureter is sparsely populated, and small dots there would
 * read as an empty pipe rather than as the trickle it actually is.
 *
 * The two exchange beds carry a flat placeholder tint because every grain in
 * them is coloured by their segment's `tintAlong` instead; only radius and lumen
 * are read from here.
 */
export const BODY_STYLES: Record<string, KindStyle<State>> = {
  arterial: { tint: (s) => oxyTint(s.sao2), radius: 0.27, lumen: LUMEN.arterial },
  venous: { tint: (s) => oxyTint(s.svo2), radius: 0.27, lumen: LUMEN.venous },
  alveolarBed: { tint: PALETTE.venous, radius: 0.23, lumen: 0xe8e0f0 },
  tissueBed: { tint: PALETTE.venous, radius: 0.23, lumen: 0xeddbdf },
  filtrate: { tint: PALETTE.filtrate, radius: 0.17, lumen: LUMEN.filtrate },
  urine: { tint: (s) => urineTint(s.urineConcentration), radius: 0.42, lumen: LUMEN.urine },
};
