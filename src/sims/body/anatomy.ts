/**
 * The scene: a front-view torso with the organs where they actually sit — lungs
 * filling the thorax, heart between them, the diaphragm beneath, one kidney at
 * the lumbar level (patient's left → viewer's right), bladder in the pelvis. The
 * left renal vein crosses the midline to the vena cava, as it does in the body.
 *
 * Everything is authored in a fixed 1040×840 design space and scaled to fit at
 * render time. The flow graph is a set of directed segments; `route()` decides,
 * for a particle reaching the end of a segment, which segment it enters next.
 *
 * ── One circuit ─────────────────────────────────────────────────────────────
 * There is exactly one loop, and every grain runs the whole of it:
 *
 *   right heart → lungs → left heart → aorta ─┬→ kidney ─┐
 *                                             └→ body ───┴→ vena cava → back
 *
 * That closure is the point. Before the lungs existed, the vena cava returned
 * straight to the aorta and blood silently re-oxygenated itself between frames.
 * Now it has to go somewhere to get red again, and if the lungs aren't working
 * it doesn't.
 *
 * ── Where the physiology becomes visible ────────────────────────────────────
 *   • at the pulmonary bifurcation, grains pick a lung
 *   • across the alveolar bed, they change colour by SaO₂ (a gradient, not a
 *     switch — `tintAlong` on the segment)
 *   • at the aortic branch, ~22% peel to the kidney (RBF/CO)
 *   • at the glomerulus, ~FF of those peel into the nephron (filtration fraction)
 *   • along the tubule, ~99% peel back to the blood; a trickle goes on
 *   • across the systemic bed, they hand the oxygen back
 *
 * Every split fraction and every colour is read live from sim State. None are
 * constants.
 */

import { pathFromAnchors, type Pt } from '../../engine/paths';
import type { FlowGraph, Route, Segment } from '../../engine/flow';
import { BODY_STYLES, EXCHANGE_TINT } from './palette';
import type { State } from './model';

export const SCENE = { width: 1040, height: 840 };

export type { FlowKind, Route } from '../../engine/flow';

/**
 * Everything renal was authored against a chest that had no lungs in it. Adding
 * them pushed the kidney down below the diaphragm, where it belongs — so rather
 * than retype forty anchors, the whole renal block is defined exactly as it was
 * and shifted once, here. Change this and the kidney, its vessels, the ureter,
 * the bladder and all their labels move together.
 */
export const RENAL_SHIFT = { x: 0, y: 26 };

const down = (pts: Pt[]): Pt[] =>
  pts.map((p) => ({ x: p.x + RENAL_SHIFT.x, y: p.y + RENAL_SHIFT.y }));

// ── anchor geometry (design space) ───────────────────────────────────────────
const A = {
  // ── pulmonary circuit ────────────────────────────────────────────────────
  // The right heart's outflow, hidden behind the heart artwork.
  rightHeart: [
    { x: 508, y: 286 }, { x: 498, y: 272 }, { x: 490, y: 258 },
  ],
  pulmTrunk: [
    { x: 490, y: 258 }, { x: 486, y: 232 }, { x: 484, y: 212 },
  ],
  // to the viewer-left (patient's right) lung — the right pulmonary artery
  // really is the shorter of the two
  pulmArteryR: [
    { x: 484, y: 212 }, { x: 474, y: 220 }, { x: 464, y: 232 }, { x: 452, y: 246 },
  ],
  // to the viewer-right (patient's left) lung, sweeping over the heart
  pulmArteryL: [
    { x: 484, y: 212 }, { x: 518, y: 196 }, { x: 556, y: 200 }, { x: 578, y: 220 },
    { x: 588, y: 244 },
  ],
  // The alveolar capillary beds: a serpentine through each lung, deliberately
  // long and deliberately slow, because this is where blood changes colour.
  capR: [
    { x: 452, y: 246 }, { x: 424, y: 264 }, { x: 410, y: 296 }, { x: 422, y: 334 },
    { x: 450, y: 354 }, { x: 472, y: 336 },
  ],
  capL: [
    { x: 588, y: 244 }, { x: 616, y: 264 }, { x: 630, y: 296 }, { x: 618, y: 334 },
    { x: 590, y: 354 }, { x: 568, y: 336 },
  ],
  // both veins land on the same point at the left atrium
  pulmVeinR: [
    { x: 472, y: 336 }, { x: 492, y: 314 }, { x: 506, y: 292 }, { x: 514, y: 276 },
  ],
  pulmVeinL: [
    { x: 568, y: 336 }, { x: 550, y: 314 }, { x: 530, y: 292 }, { x: 514, y: 276 },
  ],
  leftHeart: [
    { x: 514, y: 276 }, { x: 534, y: 268 }, { x: 550, y: 258 },
  ],

  // ── systemic circuit ─────────────────────────────────────────────────────
  // aorta: leaves the left heart, arches over the pulmonary bifurcation, and
  // descends the mediastinum to the renal branch below the diaphragm
  aorta: [
    { x: 550, y: 258 }, { x: 562, y: 222 }, { x: 578, y: 216 }, { x: 586, y: 248 },
    { x: 582, y: 322 }, { x: 574, y: 412 }, { x: 566, y: 478 }, { x: 556, y: 484 },
  ],
  renalArtery: down([
    { x: 556, y: 458 }, { x: 584, y: 466 }, { x: 612, y: 480 },
  ]),
  // "the rest of the body" — ~78% of CO down to the lower body and back to the IVC
  body: down([
    { x: 556, y: 458 }, { x: 556, y: 542 }, { x: 542, y: 612 }, { x: 512, y: 628 },
    { x: 474, y: 566 }, { x: 428, y: 512 }, { x: 386, y: 500 },
  ]),

  // ── the nephron, in situ ─────────────────────────────────────────────────
  afferent: down([
    { x: 612, y: 480 }, { x: 632, y: 466 }, { x: 648, y: 454 },
  ]),
  efferent: down([
    { x: 656, y: 452 }, { x: 682, y: 464 }, { x: 692, y: 488 },
  ]),
  filtrate: down([
    { x: 648, y: 462 }, { x: 644, y: 484 }, { x: 662, y: 498 },
  ]),
  tubuleLoop: down([
    { x: 662, y: 498 }, { x: 692, y: 510 }, { x: 678, y: 536 },
    { x: 652, y: 548 }, { x: 668, y: 562 },
  ]),
  tubuleDistal: down([
    { x: 668, y: 562 }, { x: 700, y: 548 }, { x: 710, y: 520 },
  ]),
  collecting: down([
    { x: 710, y: 520 }, { x: 716, y: 544 }, { x: 704, y: 566 }, { x: 692, y: 580 },
  ]),
  peritubular: down([
    { x: 692, y: 488 }, { x: 714, y: 508 }, { x: 698, y: 538 },
    { x: 658, y: 546 }, { x: 620, y: 516 }, { x: 606, y: 492 },
  ]),
  // left renal vein crosses the midline to reach the vena cava
  renalVein: down([
    { x: 606, y: 492 }, { x: 546, y: 500 }, { x: 470, y: 502 },
    { x: 410, y: 498 }, { x: 382, y: 496 },
  ]),
  // Up the mediastinum to the right heart. It runs medial to the lungs where it
  // can, and behind the heart artwork where it cannot.
  venaCava: [
    { x: 382, y: 522 }, { x: 400, y: 476 }, { x: 434, y: 438 }, { x: 478, y: 404 },
    { x: 506, y: 356 }, { x: 512, y: 316 }, { x: 508, y: 286 },
  ],
  ureter: down([
    { x: 692, y: 580 }, { x: 644, y: 628 }, { x: 578, y: 668 }, { x: 538, y: 692 },
  ]),
} satisfies Record<string, Pt[]>;

const P = (a: Pt[]) => pathFromAnchors(a);

// ── segment table (flow drivers unchanged from the schematic version) ─────────
/** Cardiac output in mL/min — the circuit is in series, so this is most flows. */
const wholeOutput = (s: State) => s.cardiacOutput * 1000;
/** One lung's share. */
const halfOutput = (s: State) => s.cardiacOutput * 500;

/**
 * Blood crawls through a capillary compared with an artery: a red cell spends
 * about three quarters of a second in an alveolar capillary against a fraction
 * of that in the trunk. Slowing the grains here is honest AND it is what makes
 * the colour change readable — a recolour you cannot follow is just a flicker.
 */
const BED_SPEED = 0.42;

export const SEGMENTS: Record<string, Segment<State>> = {
  // ── pulmonary: every drop of cardiac output goes through here ────────────
  rightHeart: { id: 'rightHeart', path: P(A.rightHeart), kind: 'venous', width: 2.0, refFlow: 5000, flow: wholeOutput },
  pulmTrunk: { id: 'pulmTrunk', path: P(A.pulmTrunk), kind: 'venous', width: 2.2, refFlow: 5000, flow: wholeOutput },
  pulmArteryR: { id: 'pulmArteryR', path: P(A.pulmArteryR), kind: 'venous', width: 1.5, refFlow: 2500, flow: halfOutput },
  pulmArteryL: { id: 'pulmArteryL', path: P(A.pulmArteryL), kind: 'venous', width: 1.5, refFlow: 2500, flow: halfOutput },
  capR: {
    id: 'capR', path: P(A.capR), kind: 'alveolarBed', width: 0.9,
    refFlow: 2500, flow: halfOutput, speedScale: BED_SPEED,
    tintAlong: EXCHANGE_TINT.acrossAlveolus,
  },
  capL: {
    id: 'capL', path: P(A.capL), kind: 'alveolarBed', width: 0.9,
    refFlow: 2500, flow: halfOutput, speedScale: BED_SPEED,
    tintAlong: EXCHANGE_TINT.acrossAlveolus,
  },
  pulmVeinR: { id: 'pulmVeinR', path: P(A.pulmVeinR), kind: 'arterial', width: 1.5, refFlow: 2500, flow: halfOutput },
  pulmVeinL: { id: 'pulmVeinL', path: P(A.pulmVeinL), kind: 'arterial', width: 1.5, refFlow: 2500, flow: halfOutput },
  leftHeart: { id: 'leftHeart', path: P(A.leftHeart), kind: 'arterial', width: 2.0, refFlow: 5000, flow: wholeOutput },

  // ── systemic ─────────────────────────────────────────────────────────────
  aorta: { id: 'aorta', path: P(A.aorta), kind: 'arterial', width: 2.4, refFlow: 5000, flow: (s) => s.cardiacOutput * 1000 },
  renalArtery: { id: 'renalArtery', path: P(A.renalArtery), kind: 'arterial', width: 1.5, refFlow: 1100, flow: (s) => s.renalBloodFlow },
  // Every tissue bed outside the kidney, in one. This is where the oxygen the
  // lungs just loaded actually gets used, so it recolours in reverse.
  body: {
    id: 'body', path: P(A.body), kind: 'tissueBed', width: 2.0,
    refFlow: 3900, flow: (s) => s.cardiacOutput * 1000 - s.renalBloodFlow,
    speedScale: 0.8, tintAlong: EXCHANGE_TINT.acrossTissue,
  },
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
export const GLOMERULUS = { x: 651, y: 451 + RENAL_SHIFT.y, r: 18 };
export const BLADDER_CENTER = { x: 520, y: 702 + RENAL_SHIFT.y };
export const HEART_CENTER = { x: 524, y: 262 };

// ── thorax: the lungs, the airway that fills them, the muscle that pulls ─────

/**
 * Lung artwork slot.
 *
 * Drop a transparent PNG of BOTH lungs at public/lungs.png and it replaces the
 * vector pair below, exactly as public/kidney.png replaces the schematic bean.
 * Frame it so the lungs fill the box described here — apices at the top edge,
 * bases at the bottom, cardiac notch roughly centred — and the capillary beds,
 * alveoli, vessels and labels all land in the right place without moving.
 *
 * The sprite scales about `pivot`, near the carina, so the breath expands it
 * down and outward from the hila the way a real chest fills.
 */
export const LUNG_ART = {
  url: '/lungs.png',
  cx: 524,
  cy: 254,
  width: 283, // design-space px; lungs land at x 394–659, y 125–396
  pivot: { x: 524, y: 180 },
  /**
   * Set when the artwork already draws the trachea and bronchi, as the current
   * asset does. The vector airway is then suppressed so there is only one of
   * each — but the airflow chevrons keep marching along the paths below, now
   * over the painted tubes instead of drawn ones.
   */
  includesAirway: true,
};

/**
 * Vector lung outlines, closed — the fallback until LUNG_ART loads.
 *
 * The viewer-right lung's medial border carries the cardiac notch: the bite the
 * heart takes out of the patient's left lung, which is why that lung has two
 * lobes to the right lung's three. Deliberately rough; they exist so the scene
 * is never empty, not to be admired.
 */
export const LUNGS = {
  right: {
    // patient's right = viewer's left: larger, and sits a little higher
    outline: pathFromAnchors(
      [
        { x: 470, y: 128 }, { x: 492, y: 176 }, { x: 498, y: 244 }, { x: 494, y: 316 },
        { x: 480, y: 370 }, { x: 448, y: 394 }, { x: 416, y: 378 }, { x: 396, y: 314 },
        { x: 394, y: 228 }, { x: 428, y: 162 },
      ],
      true,
    ),
    /** Scaling pivot: the hilum, so the lung expands down and out from its root. */
    pivot: { x: 486, y: 200 },
    /** Oblique and horizontal fissures — three lobes on this side. */
    fissures: [
      [{ x: 396, y: 238 }, { x: 446, y: 296 }, { x: 480, y: 364 }],
      [{ x: 428, y: 276 }, { x: 464, y: 270 }, { x: 496, y: 266 }],
    ],
    alveoli: [
      { x: 462, y: 240, r: 13 }, { x: 438, y: 254, r: 15 }, { x: 420, y: 284, r: 16 },
      { x: 418, y: 318, r: 15 }, { x: 438, y: 350, r: 14 }, { x: 468, y: 366, r: 13 },
      { x: 486, y: 348, r: 11 }, { x: 466, y: 288, r: 14 }, { x: 448, y: 312, r: 12 },
      { x: 480, y: 308, r: 11 }, { x: 486, y: 270, r: 11 },
    ],
  },
  left: {
    outline: pathFromAnchors(
      [
        { x: 578, y: 128 }, { x: 626, y: 162 }, { x: 658, y: 228 }, { x: 654, y: 314 },
        { x: 626, y: 376 }, { x: 594, y: 394 }, { x: 562, y: 370 }, { x: 584, y: 314 },
        { x: 550, y: 244 }, { x: 556, y: 176 },
      ],
      true,
    ),
    pivot: { x: 562, y: 200 },
    /** One oblique fissure — two lobes, because the heart took the third. */
    fissures: [
      [{ x: 654, y: 238 }, { x: 610, y: 296 }, { x: 570, y: 364 }],
    ],
    alveoli: [
      { x: 586, y: 240, r: 13 }, { x: 610, y: 254, r: 15 }, { x: 628, y: 284, r: 16 },
      { x: 628, y: 318, r: 15 }, { x: 608, y: 350, r: 14 }, { x: 582, y: 366, r: 13 },
      { x: 568, y: 352, r: 11 }, { x: 594, y: 288, r: 14 }, { x: 610, y: 312, r: 12 },
      { x: 582, y: 336, r: 11 }, { x: 576, y: 264, r: 11 },
    ],
  },
};

/** Trachea and the bronchial tree. Drawn, not flowed — see drawAirflow in scene. */
export const AIRWAY = {
  trachea: pathFromAnchors([
    { x: 524, y: 106 }, { x: 524, y: 140 }, { x: 524, y: 172 },
  ]),
  bronchi: [
    pathFromAnchors([
      { x: 524, y: 172 }, { x: 508, y: 190 }, { x: 494, y: 212 }, { x: 478, y: 236 },
    ]),
    pathFromAnchors([
      { x: 524, y: 172 }, { x: 540, y: 190 }, { x: 554, y: 212 }, { x: 570, y: 236 },
    ]),
  ],
  /** Decorative further generations, so the tree doesn't stop at two branches. */
  twigs: [
    pathFromAnchors([{ x: 494, y: 212 }, { x: 470, y: 230 }, { x: 452, y: 254 }]),
    pathFromAnchors([{ x: 478, y: 236 }, { x: 478, y: 268 }, { x: 466, y: 296 }]),
    pathFromAnchors([{ x: 488, y: 222 }, { x: 458, y: 268 }, { x: 450, y: 306 }]),
    pathFromAnchors([{ x: 554, y: 212 }, { x: 578, y: 230 }, { x: 596, y: 254 }]),
    pathFromAnchors([{ x: 570, y: 236 }, { x: 570, y: 268 }, { x: 582, y: 296 }]),
    pathFromAnchors([{ x: 560, y: 222 }, { x: 590, y: 268 }, { x: 598, y: 306 }]),
  ],
};

/**
 * The diaphragm, as a quadratic through a moving control point. At rest it domes
 * up into the chest; on inspiration it flattens and descends, which is what
 * actually pulls air in — the lungs are passive, they follow. It is also the
 * line that divides this diagram: lungs above it, kidney below.
 */
export const DIAPHRAGM = {
  left: { x: 372, y: 412 },
  right: { x: 676, y: 412 },
  /** Control-point y at full expiration → full inspiration. */
  domeY: 376,
  flatY: 434,
};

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
    down([
      { x: 664, y: 400 }, { x: 710, y: 414 }, { x: 726, y: 462 }, { x: 724, y: 520 },
      { x: 700, y: 560 }, { x: 664, y: 574 }, { x: 628, y: 556 }, { x: 612, y: 520 },
      { x: 600, y: 486 }, { x: 614, y: 448 }, { x: 636, y: 416 },
    ]),
    true,
  ),
  bladder: pathFromAnchors(
    down([
      { x: 520, y: 668 }, { x: 484, y: 680 }, { x: 474, y: 708 }, { x: 496, y: 732 },
      { x: 520, y: 740 }, { x: 544, y: 732 }, { x: 566, y: 708 }, { x: 556, y: 680 },
    ]),
    true,
  ),
};

// ── routing: where a particle goes at the end of each segment ─────────────────

// reabsorption is spread over these three tubule segments so particles peel back
// to the blood gradually rather than all at one node.
const REABS_SEGMENTS = 3;

export function route(segId: string, s: State, rnd: () => number): Route {
  switch (segId) {
    // ── pulmonary: no branch has a choice except which lung ────────────────
    case 'rightHeart':
      return 'pulmTrunk';
    case 'pulmTrunk':
      // The lungs take roughly half the output each. Real perfusion favours the
      // larger right lung and the gravity-dependent bases — a V̇/Q̇ story this
      // version doesn't tell.
      return rnd() < 0.5 ? 'pulmArteryR' : 'pulmArteryL';
    case 'pulmArteryR':
      return 'capR';
    case 'pulmArteryL':
      return 'capL';
    case 'capR':
      return 'pulmVeinR';
    case 'capL':
      return 'pulmVeinL';
    case 'pulmVeinR':
    case 'pulmVeinL':
      return 'leftHeart';
    case 'leftHeart':
      return 'aorta';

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
      // Where the two halves meet. Before the lungs existed this went straight
      // back to the aorta, which quietly assumed blood re-oxygenated itself.
      return 'rightHeart';
    case 'ureter':
      return 'REMOVE'; // reaches the bladder → recycled as fresh blood
    default:
      return 'rightHeart';
  }
}

function reabsorb(s: State, rnd: () => number): boolean {
  const reabsFrac = s.gfr > 0 ? 1 - s.urineFlow / s.gfr : 0;
  const perSeg = 1 - Math.pow(1 - clamp01(reabsFrac), 1 / REABS_SEGMENTS);
  return rnd() < perSeg;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Where recycled particles re-enter.
 *
 * A grain leaving in the urine is water the body has lost, so it re-enters as
 * fresh venous return rather than as arterial blood — it has to go through the
 * lungs like everything else before it is red again.
 */
export const SPAWN_SEGMENT = 'venaCava';

/** The whole-body circulation, packaged for ParticleField. */
export const BODY_GRAPH: FlowGraph<State> = {
  segments: SEGMENTS,
  list: SEGMENT_LIST,
  route,
  spawn: SPAWN_SEGMENT,
  styles: BODY_STYLES,
};
