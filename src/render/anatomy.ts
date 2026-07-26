/**
 * The scene: a front-view torso with the organs where they actually sit —
 * heart in the upper-left chest, the aorta descending the midline, one kidney at
 * the lumbar level (patient's left → viewer's right), bladder in the pelvis. The
 * left renal vein crosses the midline to the vena cava, as it does in the body.
 *
 * Everything is authored in a fixed 1040×840 design space and scaled to fit at
 * render time. The flow graph is a set of directed segments; `route()` decides,
 * for a particle reaching the end of a segment, which segment it enters next —
 * and THAT is where the physiology becomes visible:
 *
 *   • at the aortic branch, ~22% of particles peel to the kidney (RBF/CO)
 *   • at the glomerulus, ~FF of them peel into the nephron (filtration fraction)
 *   • along the tubule, ~99% peel back to the blood (reabsorption); a trickle goes on
 *
 * The split fractions are read live from sim State — none are constants.
 */

import { pathFromAnchors, type Path, type Pt } from './paths';
import type { State } from '../sim/model';

export const SCENE = { width: 1040, height: 840 };

export type FlowKind = 'arterial' | 'filtrate' | 'venous' | 'urine';

export interface Segment {
  id: string;
  path: Path;
  kind: FlowKind;
  /** relative vessel calibre; velocity ∝ flow / width */
  width: number;
  /** live flow through this segment (mL/min) — drives particle velocity */
  flow: (s: State) => number;
  /** resting flow, the reference that normalises velocity to ~1 at rest */
  refFlow: number;
}

// ── anchor geometry (design space) ───────────────────────────────────────────
const A = {
  // aorta: exits the heart, arches, and descends the midline to the renal branch
  aorta: [
    { x: 532, y: 250 }, { x: 556, y: 208 }, { x: 578, y: 200 },
    { x: 576, y: 254 }, { x: 566, y: 354 }, { x: 558, y: 452 }, { x: 556, y: 458 },
  ],
  renalArtery: [
    { x: 556, y: 458 }, { x: 584, y: 466 }, { x: 612, y: 480 },
  ],
  // "the rest of the body" — ~78% of CO down to the lower body and back to the IVC
  body: [
    { x: 556, y: 458 }, { x: 556, y: 542 }, { x: 542, y: 612 }, { x: 512, y: 628 },
    { x: 474, y: 566 }, { x: 428, y: 512 }, { x: 386, y: 500 },
  ],
  afferent: [
    { x: 612, y: 480 }, { x: 632, y: 466 }, { x: 648, y: 454 },
  ],
  efferent: [
    { x: 656, y: 452 }, { x: 682, y: 464 }, { x: 692, y: 488 },
  ],
  filtrate: [
    { x: 648, y: 462 }, { x: 644, y: 484 }, { x: 662, y: 498 },
  ],
  tubuleLoop: [
    { x: 662, y: 498 }, { x: 692, y: 510 }, { x: 678, y: 536 },
    { x: 652, y: 548 }, { x: 668, y: 562 },
  ],
  tubuleDistal: [
    { x: 668, y: 562 }, { x: 700, y: 548 }, { x: 710, y: 520 },
  ],
  collecting: [
    { x: 710, y: 520 }, { x: 716, y: 544 }, { x: 704, y: 566 }, { x: 692, y: 580 },
  ],
  peritubular: [
    { x: 692, y: 488 }, { x: 714, y: 508 }, { x: 698, y: 538 },
    { x: 658, y: 546 }, { x: 620, y: 516 }, { x: 606, y: 492 },
  ],
  // left renal vein crosses the midline to reach the vena cava
  renalVein: [
    { x: 606, y: 492 }, { x: 546, y: 500 }, { x: 470, y: 502 },
    { x: 410, y: 498 }, { x: 382, y: 496 },
  ],
  venaCava: [
    { x: 382, y: 496 }, { x: 374, y: 428 }, { x: 382, y: 350 },
    { x: 402, y: 300 }, { x: 448, y: 280 }, { x: 502, y: 268 },
  ],
  ureter: [
    { x: 692, y: 580 }, { x: 644, y: 628 }, { x: 578, y: 668 }, { x: 538, y: 692 },
  ],
} satisfies Record<string, Pt[]>;

const P = (a: Pt[]) => pathFromAnchors(a);

// ── segment table (flow drivers unchanged from the schematic version) ─────────
export const SEGMENTS: Record<string, Segment> = {
  aorta: { id: 'aorta', path: P(A.aorta), kind: 'arterial', width: 2.4, refFlow: 5000, flow: (s) => s.cardiacOutput * 1000 },
  renalArtery: { id: 'renalArtery', path: P(A.renalArtery), kind: 'arterial', width: 1.5, refFlow: 1100, flow: (s) => s.renalBloodFlow },
  body: { id: 'body', path: P(A.body), kind: 'arterial', width: 2.0, refFlow: 3900, flow: (s) => s.cardiacOutput * 1000 - s.renalBloodFlow },
  afferent: { id: 'afferent', path: P(A.afferent), kind: 'arterial', width: 1.1, refFlow: 1100, flow: (s) => s.renalBloodFlow },
  efferent: { id: 'efferent', path: P(A.efferent), kind: 'arterial', width: 0.95, refFlow: 975, flow: (s) => Math.max(1, s.renalBloodFlow - s.gfr) },
  filtrate: { id: 'filtrate', path: P(A.filtrate), kind: 'filtrate', width: 0.8, refFlow: 125, flow: (s) => s.gfr },
  tubuleLoop: { id: 'tubuleLoop', path: P(A.tubuleLoop), kind: 'filtrate', width: 0.8, refFlow: 125, flow: (s) => s.gfr },
  tubuleDistal: { id: 'tubuleDistal', path: P(A.tubuleDistal), kind: 'filtrate', width: 0.7, refFlow: 60, flow: (s) => Math.max(s.urineFlow, s.gfr * 0.3) },
  collecting: { id: 'collecting', path: P(A.collecting), kind: 'urine', width: 0.7, refFlow: 3, flow: (s) => Math.max(s.urineFlow, s.gfr * 0.03) },
  peritubular: { id: 'peritubular', path: P(A.peritubular), kind: 'venous', width: 1.2, refFlow: 1099, flow: (s) => Math.max(1, s.renalBloodFlow - s.urineFlow) },
  renalVein: { id: 'renalVein', path: P(A.renalVein), kind: 'venous', width: 1.6, refFlow: 1099, flow: (s) => Math.max(1, s.renalBloodFlow - s.urineFlow) },
  venaCava: { id: 'venaCava', path: P(A.venaCava), kind: 'venous', width: 2.4, refFlow: 5000, flow: (s) => s.cardiacOutput * 1000 },
  ureter: { id: 'ureter', path: P(A.ureter), kind: 'urine', width: 0.7, refFlow: 1, flow: (s) => s.urineFlow },
};

export const SEGMENT_LIST = Object.values(SEGMENTS);

/** The glomerulus tuft (drawn as a small capillary knot) and the split point. */
export const GLOMERULUS = { x: 651, y: 451, r: 18 };
export const BLADDER_CENTER = { x: 520, y: 702 };
export const HEART_CENTER = { x: 517, y: 262 };

// ── organ + body outlines (closed paths, for the anatomical ground) ──────────
export const OUTLINES = {
  body: pathFromAnchors(
    [
      { x: 492, y: 74 }, { x: 372, y: 132 }, { x: 404, y: 212 }, { x: 400, y: 322 },
      { x: 428, y: 452 }, { x: 384, y: 592 }, { x: 412, y: 732 }, { x: 470, y: 808 },
      { x: 520, y: 816 }, { x: 570, y: 808 }, { x: 628, y: 732 }, { x: 656, y: 592 },
      { x: 612, y: 452 }, { x: 640, y: 322 }, { x: 636, y: 212 }, { x: 668, y: 132 },
      { x: 548, y: 74 },
    ],
    true,
  ),
  heart: pathFromAnchors(
    [
      { x: 517, y: 236 }, { x: 491, y: 214 }, { x: 463, y: 232 }, { x: 469, y: 268 },
      { x: 493, y: 296 }, { x: 517, y: 316 }, { x: 541, y: 296 }, { x: 565, y: 268 },
      { x: 571, y: 232 }, { x: 543, y: 214 },
    ],
    true,
  ),
  kidney: pathFromAnchors(
    [
      { x: 664, y: 400 }, { x: 710, y: 414 }, { x: 726, y: 462 }, { x: 724, y: 520 },
      { x: 700, y: 560 }, { x: 664, y: 574 }, { x: 628, y: 556 }, { x: 612, y: 520 },
      { x: 600, y: 486 }, { x: 614, y: 448 }, { x: 636, y: 416 },
    ],
    true,
  ),
  bladder: pathFromAnchors(
    [
      { x: 520, y: 668 }, { x: 484, y: 680 }, { x: 474, y: 708 }, { x: 496, y: 732 },
      { x: 520, y: 740 }, { x: 544, y: 732 }, { x: 566, y: 708 }, { x: 556, y: 680 },
    ],
    true,
  ),
};

// ── routing: where a particle goes at the end of each segment ─────────────────
export type Route = string | 'REMOVE';

// reabsorption is spread over these three tubule segments so particles peel back
// to the blood gradually rather than all at one node.
const REABS_SEGMENTS = 3;

export function route(segId: string, s: State, rnd: () => number): Route {
  switch (segId) {
    case 'aorta': {
      // aortic branch: renal fraction of CO peels to the kidney
      const toKidney = s.cardiacOutput > 0 ? s.renalBloodFlow / (s.cardiacOutput * 1000) : 0;
      return rnd() < toKidney ? 'renalArtery' : 'body';
    }
    case 'renalArtery':
      return 'afferent';
    case 'afferent':
      // THE glomerular split — filtration fraction sets the peel probability.
      return rnd() < s.filtrationFraction ? 'filtrate' : 'efferent';
    case 'efferent':
      return 'peritubular';
    case 'filtrate':
      return 'tubuleLoop';
    case 'tubuleLoop':
      return reabsorb(s, rnd) ? 'peritubular' : 'tubuleDistal';
    case 'tubuleDistal':
      return reabsorb(s, rnd) ? 'peritubular' : 'collecting';
    case 'collecting':
      return reabsorb(s, rnd) ? 'peritubular' : 'ureter';
    case 'peritubular':
      return 'renalVein';
    case 'renalVein':
      return 'venaCava';
    case 'body':
      return 'venaCava';
    case 'venaCava':
      return 'aorta';
    case 'ureter':
      return 'REMOVE'; // reaches bladder → recycled as fresh blood at the aorta
    default:
      return 'aorta';
  }
}

function reabsorb(s: State, rnd: () => number): boolean {
  const reabsFrac = s.gfr > 0 ? 1 - s.urineFlow / s.gfr : 0;
  const perSeg = 1 - Math.pow(1 - clamp01(reabsFrac), 1 / REABS_SEGMENTS);
  return rnd() < perSeg;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Where recycled particles (removed at the bladder) re-enter. */
export const SPAWN_SEGMENT = 'aorta';
