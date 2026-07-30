/**
 * ONE nephron — the flow graph behind the magnifier lens.
 *
 * Same machinery as anatomy.ts (segments, arc-length paths, a route() that reads
 * live sim State), but authored in its own 520×720 local design space at roughly
 * 10⁵× life size. Nothing here adds physiology: every number displayed in the
 * lens is already computed by model.ts each frame. This file only decides where
 * on the page those numbers live and how a grain travels between them.
 *
 * ── The volume profile, and what IS and ISN'T simulated ─────────────────────
 * model.ts collapses the whole tubule into one term: filtered volume in,
 * `reabsFrac` out, urine left over. It has no per-segment state. But a drawing
 * of a nephron has to put reabsorption SOMEWHERE, so we distribute the live
 * total along the tubule using a fixed anatomical profile of how much filtrate
 * volume remains at the end of each segment:
 *
 *   Bowman's space  100%   everything filtered
 *   proximal         35%   bulk isosmotic reabsorption — the big one
 *   descending       20%   water leaves, solute stays → filtrate concentrates
 *   loop / ascending 20%   NO water leaves here: the limb is water-impermeable.
 *                          Solute is pumped out (the diluting segment) but volume
 *                          does not change, so the grain column does not thin.
 *   distal           15%
 *   collecting     live    ADH territory — this is where hydration lands
 *
 * The upstream stations are fixed and the collecting duct absorbs ALL the live
 * variation, which is the physiology: the proximal tubule takes its 65% whatever
 * your water status, and ADH acts on the duct. So the segments always compose to
 * exactly the sim's `urineFlow / gfr`, and dragging hydration visibly moves the
 * duct's share while leaving the proximal tubule's alone.
 *
 * The honest caveat: those intermediate percentages are textbook constants, not
 * simulated quantities. Giving each segment real state (ADH-gated water
 * permeability, the corticomedullary gradient, tubuloglomerular feedback at the
 * macula densa) is a different and much larger job.
 */

import { pathFromAnchors, type Pt } from '../../engine/paths';
import type { FlowGraph, Route, Segment } from '../../engine/flow';
import { BODY_STYLES } from './palette';
import * as C from './constants';
import type { State } from './model';

/** Local design space for the lens contents. */
export const NEPHRON = { width: 520, height: 720 };

/** The glomerular tuft and the capsule enclosing it. */
export const GLOM = { x: 152, y: 122, r: 30 };
export const CAPSULE_R = 46;

/** Cortex above, medulla below — the loop and most of the duct dip into it. */
export const MEDULLA_Y = 300;

// ── anchor geometry (local space) ────────────────────────────────────────────
const A = {
  // Vessels that continue beyond the nephron run past the local space on purpose:
  // the panel mask clips them at its edge, which reads as "carries on off-frame".
  // Ending them inside the panel leaves a rounded stub floating in white space.
  afferent: [
    { x: -18, y: 80 }, { x: 30, y: 86 }, { x: 76, y: 95 }, { x: 104, y: 104 },
    { x: 126, y: 110 },
  ],
  efferent: [
    { x: 178, y: 132 }, { x: 206, y: 120 }, { x: 230, y: 132 },
  ],
  // out of Bowman's space, into the proximal tubule
  bowman: [
    { x: 158, y: 158 }, { x: 166, y: 180 }, { x: 186, y: 190 },
  ],
  proximal: [
    { x: 186, y: 190 }, { x: 220, y: 184 }, { x: 230, y: 210 }, { x: 202, y: 228 },
    { x: 170, y: 228 }, { x: 166, y: 256 }, { x: 196, y: 272 }, { x: 222, y: 286 },
  ],
  descending: [
    { x: 222, y: 286 }, { x: 226, y: 348 }, { x: 229, y: 414 }, { x: 232, y: 466 },
  ],
  loopBend: [
    { x: 232, y: 466 }, { x: 240, y: 504 }, { x: 266, y: 518 }, { x: 292, y: 502 },
    { x: 298, y: 468 },
  ],
  ascending: [
    { x: 298, y: 468 }, { x: 302, y: 402 }, { x: 304, y: 332 }, { x: 306, y: 264 },
    { x: 304, y: 226 },
  ],
  distal: [
    { x: 304, y: 226 }, { x: 332, y: 198 }, { x: 362, y: 208 }, { x: 368, y: 238 },
    { x: 352, y: 260 },
  ],
  collecting: [
    { x: 352, y: 260 }, { x: 372, y: 322 }, { x: 380, y: 402 }, { x: 384, y: 492 },
    { x: 388, y: 572 }, { x: 390, y: 660 }, { x: 392, y: 742 },
  ],
  // One vessel doing two jobs: peritubular capillaries wrap the convoluted
  // tubules in the cortex, vasa recta parallel the loop in the medulla. Drawing
  // them separately doubles the clutter for no extra lesson, so this single
  // path runs down the corridor between the limbs and back up the outside,
  // collecting reabsorbed grains from every segment that gives them up.
  peritubular: [
    { x: 230, y: 132 }, { x: 258, y: 186 }, { x: 266, y: 258 }, { x: 270, y: 346 },
    { x: 272, y: 434 }, { x: 264, y: 500 }, { x: 238, y: 538 }, { x: 200, y: 540 },
    { x: 172, y: 496 }, { x: 162, y: 412 }, { x: 158, y: 326 }, { x: 146, y: 264 },
    { x: 106, y: 242 }, { x: 58, y: 246 }, { x: 18, y: 250 }, { x: -18, y: 252 },
  ],
} satisfies Record<string, Pt[]>;

const P = (a: Pt[]) => pathFromAnchors(a);

// ── the volume profile ───────────────────────────────────────────────────────

/** Fraction of filtrate leaving the tubule as urine at rest: 1 − 0.992 = 0.008. */
const NOMINAL_END = 1 - (C.REABS_FRACTION_REST as number);

/**
 * Textbook fraction of filtered VOLUME still in the lumen at each station's end.
 *
 * These upstream stations are genuinely near-constant: the proximal tubule
 * reabsorbs its ~65% isosmotically whatever the body's water status, and the
 * ascending limb reabsorbs no volume at all. Only the collecting duct is under
 * ADH control — so it, and it alone, carries the live variation.
 */
const FIXED_REMAINING = {
  bowman: 1,
  proximal: 0.35,
  descending: 0.2,
  loopBend: 0.2, // water-impermeable — volume unchanged through the whole limb
  ascending: 0.2,
  distal: 0.15,
} as const;

type Station = keyof typeof FIXED_REMAINING | 'collecting';

/** Live fraction of filtrate surviving the whole tubule, straight from the sim. */
function endFrac(s: State): number {
  if (s.gfr <= 0) return NOMINAL_END;
  return C.clamp(s.urineFlow / s.gfr, 1e-4, 0.9);
}

/**
 * Fraction of filtered volume still in the lumen at the end of `station`.
 *
 * The upstream stations hold their fixed values and the collecting duct takes
 * whatever the sim says is left — except when the sim's own urine fraction rises
 * above a fixed station (severe CKD can drive it past the distal tubule's 15%,
 * because URINE_MIN is an absolute floor while GFR keeps falling). Clamping to
 * the live fraction keeps the profile monotone: a segment may reabsorb nothing,
 * but it must never invent volume.
 */
export function remainingAt(s: State, station: Station): number {
  const e = endFrac(s);
  return station === 'collecting' ? e : Math.max(FIXED_REMAINING[station], e);
}

/** Flow (mL/min, whole-kidney) leaving `station` — velocity is a ratio, so units cancel. */
const outflow = (station: Station) => (s: State) => s.gfr * remainingAt(s, station);
const outflowRef = (station: Station) =>
  125 * (station === 'collecting' ? NOMINAL_END : FIXED_REMAINING[station]);

/** Probability a grain peels back to the blood while crossing one segment. */
function peel(s: State, from: Station, to: Station): number {
  const before = remainingAt(s, from);
  if (before <= 0) return 0;
  return C.clamp(1 - remainingAt(s, to) / before, 0, 1);
}

// Filtrate crawls compared with blood: whole-nephron transit is minutes against
// seconds for a red cell through the glomerulus. Slower grains also means a
// denser, more readable column — the rare case where accuracy and legibility
// pull the same way.
const TUBULE_SPEED = 0.34;

// ── segment table ────────────────────────────────────────────────────────────
export const NEPHRON_SEGMENTS: Record<string, Segment<State>> = {
  afferent: {
    id: 'afferent', path: P(A.afferent), kind: 'arterial', width: 1.5,
    refFlow: 1100, flow: (s) => s.renalBloodFlow,
  },
  efferent: {
    id: 'efferent', path: P(A.efferent), kind: 'arterial', width: 1.2,
    refFlow: 975, flow: (s) => Math.max(1, s.renalBloodFlow - s.gfr),
  },
  bowman: {
    id: 'bowman', path: P(A.bowman), kind: 'filtrate', width: 1.1,
    refFlow: outflowRef('bowman'), flow: outflow('bowman'), speedScale: TUBULE_SPEED,
  },
  proximal: {
    id: 'proximal', path: P(A.proximal), kind: 'filtrate', width: 1.1,
    refFlow: outflowRef('proximal'), flow: outflow('proximal'), speedScale: TUBULE_SPEED,
  },
  descending: {
    id: 'descending', path: P(A.descending), kind: 'filtrate', width: 0.9,
    refFlow: outflowRef('descending'), flow: outflow('descending'), speedScale: TUBULE_SPEED,
  },
  loopBend: {
    id: 'loopBend', path: P(A.loopBend), kind: 'filtrate', width: 0.9,
    refFlow: outflowRef('loopBend'), flow: outflow('loopBend'), speedScale: TUBULE_SPEED,
  },
  ascending: {
    id: 'ascending', path: P(A.ascending), kind: 'filtrate', width: 1.0,
    refFlow: outflowRef('ascending'), flow: outflow('ascending'), speedScale: TUBULE_SPEED,
  },
  distal: {
    id: 'distal', path: P(A.distal), kind: 'filtrate', width: 0.95,
    refFlow: outflowRef('distal'), flow: outflow('distal'), speedScale: TUBULE_SPEED,
  },
  collecting: {
    // Widest lumen in the lens on purpose: only ~1% of filtrate reaches it, so
    // the duct is genuinely near-empty. Big grains in a wide duct read as the
    // trickle it is; small grains in a narrow one read as a rendering bug.
    id: 'collecting', path: P(A.collecting), kind: 'urine', width: 1.4,
    refFlow: 1, flow: (s) => Math.max(s.urineFlow, 0.05), speedScale: 0.2,
  },
  peritubular: {
    id: 'peritubular', path: P(A.peritubular), kind: 'venous', width: 1.3,
    refFlow: 1099, flow: (s) => Math.max(1, s.renalBloodFlow - s.urineFlow),
  },
};

export const NEPHRON_SEGMENT_LIST = Object.values(NEPHRON_SEGMENTS);

// ── routing ──────────────────────────────────────────────────────────────────
function nephronRoute(segId: string, s: State, rnd: () => number): Route {
  switch (segId) {
    case 'afferent':
      // THE glomerular split, identical to the whole-body scene: filtration
      // fraction is the peel probability. Here you can watch it one grain at a time.
      return rnd() < s.filtrationFraction ? 'bowman' : 'efferent';
    case 'efferent':
      return 'peritubular';
    case 'bowman':
      return 'proximal';
    case 'proximal':
      return rnd() < peel(s, 'bowman', 'proximal') ? 'peritubular' : 'descending';
    case 'descending':
      return rnd() < peel(s, 'proximal', 'descending') ? 'peritubular' : 'loopBend';
    case 'loopBend':
      return 'ascending'; // water-impermeable: nothing leaves the lumen
    case 'ascending':
      return 'distal'; // ditto — solute is pumped out, volume is not
    case 'distal':
      return rnd() < peel(s, 'ascending', 'distal') ? 'peritubular' : 'collecting';
    case 'collecting':
      return rnd() < peel(s, 'distal', 'collecting') ? 'peritubular' : 'REMOVE';
    case 'peritubular':
      return 'REMOVE';
    default:
      return 'afferent';
  }
}

export const NEPHRON_GRAPH: FlowGraph<State> = {
  segments: NEPHRON_SEGMENTS,
  list: NEPHRON_SEGMENT_LIST,
  route: nephronRoute,
  spawn: 'afferent',
  styles: BODY_STYLES,
};

// ── derived readouts (pure views of State — no new physiology) ───────────────

/** Single-nephron GFR in nL/min: whole-kidney GFR shared over surviving nephrons. */
export function singleNephronGFR(s: State): number {
  const working = C.NEPHRON_COUNT * Math.max(s.nephronFraction, 0.01);
  return (s.gfr * 1e6) / working; // mL/min → nL/min
}

/** Working nephrons at the current health setting. */
export function workingNephrons(s: State): number {
  return C.NEPHRON_COUNT * s.nephronFraction;
}
