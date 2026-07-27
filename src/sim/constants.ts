/**
 * Reference values and model constants — every value carries units and a source.
 *
 * Primary sources:
 *   [GH]  Guyton & Hall, Textbook of Medical Physiology, 14th ed. (2021),
 *         chs. 14 (cardiac output), 26–27 (glomerular filtration, RBF).
 *   [BB]  Boron & Boulpaep, Medical Physiology, 3rd ed. (2017), ch. 33–34.
 *   [KDIGO] KDIGO 2012 CKD staging (eGFR bands).
 *
 * The resting healthy-adult targets in §4 of the brief are reproduced exactly by
 * these constants (see golden.test.ts). Off-baseline behaviour is directionally
 * faithful; where a v1 simplification is made it is flagged INLINE with WHY.
 */

import {
  bpm,
  fraction,
  kf,
  mgPerDl,
  ml,
  mlPerMin,
  mmHg,
  resistance,
  type Resistance,
} from './units';

// ── Heart ────────────────────────────────────────────────────────────────────
export const HR_REST = bpm(70); // resting heart rate [GH ch.9]
/** Stroke volume at baseline contractility. HR_REST × SV_REST = 5.0 L/min. [GH ch.14] */
export const STROKE_VOLUME_REST = ml(71.43); // mL/beat  (70 × 71.43 = 5000 mL/min)

// ── Systemic circulation ─────────────────────────────────────────────────────
export const MAP_REST = mmHg(93); // mean arterial pressure [GH ch.14]
export const CVP = mmHg(4); // central venous pressure, downstream of the kidney [GH ch.15]
/** Systemic vascular resistance implied by MAP_REST at resting CO (mmHg·min/L). */
export const SVR_REST = resistance((93 - 4) / 5.0); // = 17.8

// ── Renal vasculature ────────────────────────────────────────────────────────
// Poiseuille: R = 8ηL / (π r⁴). We do not model η, L, r absolutely — we anchor the
// baseline resistances to the measured pressure profile and scale them by r⁴ when
// arteriolar tone changes (see model.ts). The r⁴ dependence IS the lesson, so a
// tone slider moving radius by 20% changes resistance by ~2×. [GH ch.27]
export const P_RENAL_VENOUS = mmHg(8); // renal venous / peritubular downstream pressure [BB ch.33]
export const RBF_TARGET = mlPerMin(1100); // renal blood flow, ~22% of CO [GH ch.27]
export const P_GC_REST = mmHg(60); // glomerular capillary hydrostatic pressure [GH ch.27]

// Baseline afferent/efferent resistances derived from the pressure profile:
//   afferent drop  = MAP  − P_GC        = 93 − 60 = 33 mmHg over 1100 mL/min
//   efferent drop  = P_GC − P_venous    = 60 − 8  = 52 mmHg over 1100 mL/min
export const R_AFFERENT_REST = resistance((93 - 60) / 1100); // = 0.03000
export const R_EFFERENT_REST = resistance((60 - 8) / 1100); //  = 0.04727

/** Arteriolar radius travel for a full tone-slider sweep (dilated↔constricted). */
export const ARTERIOLE_RADIUS_RANGE = 0.32; // r_rel ∈ [1−0.32, 1+0.32] → R spans ~5× via r⁴

// ── Nephron population ───────────────────────────────────────────────────────
/**
 * Nephrons across both kidneys at 100% health — ~1 million each. [GH ch.26]
 *
 * The model is whole-kidney everywhere else; this constant exists so the nephron
 * view can divide down to single-nephron scale. At rest that is
 * 125 mL/min ÷ 2e6 ≈ 62 nL/min per nephron.
 */
export const NEPHRON_COUNT = 2_000_000;

// ── Blood composition ────────────────────────────────────────────────────────
export const HEMATOCRIT = fraction(0.45); // → plasma fraction 0.55 [GH ch.33]

// ── Glomerular filtration (Starling forces) ──────────────────────────────────
// Guyton's canonical resting numbers: P_GC 60, P_Bowman 18, π_GC 32 → NFP 10.
// NFP × Kf = 10 × 12.5 = 125 mL/min. [GH ch.27, Table 27-1]
export const P_BOWMAN = mmHg(18); // Bowman's space hydrostatic pressure [GH ch.27]
export const KF_TOTAL_REST = kf(12.5); // whole-kidney filtration coefficient [GH ch.27]

// Colloid osmotic (oncotic) pressure rises along the glomerular capillary as
// protein-free filtrate leaves and plasma protein concentrates. We model the MEAN
// oncotic pressure as a linear function of filtration fraction:
//     π_mean = PI_A + PI_GAIN · FF
// Calibrated so baseline FF 0.20 → π 32 mmHg. This feedback is what keeps GFR from
// running away when the efferent arteriole is constricted (an honest self-limit,
// standing in for the full capillary-length integration we defer to a later
// version). [BB ch.34, filtration-equilibrium discussion]
// PI_A solved so the oncotic fixed point lands exactly on GFR 125 at RPF 605:
//   π_mean = 32 at FF = 125/605 = 0.2066  ⇒  PI_A = 32 − 60·0.2066 = 19.60.
export const PI_A = mmHg(19.6); // oncotic at the afferent end (FF → 0)
export const PI_GAIN = 60; // mmHg per unit FF
export const FF_MAX = fraction(0.6); // filtration equilibrium ceiling; GFR cannot exceed this·RPF

// ── Tubular reabsorption ─────────────────────────────────────────────────────
// Of ~125 mL/min filtered, ~124 is reabsorbed; ~1 mL/min becomes urine (99.2%).
// Hydration shifts the fractional reabsorption. Dry → conserve (toward 99.7%),
// overloaded → dump (toward ~95%). The full ADH/countercurrent machinery is
// deferred (§7); this single term is its v1 stand-in. [GH ch.28]
export const REABS_FRACTION_REST = fraction(0.992);
export const REABS_FRACTION_DRY = fraction(0.9968); // urine ≈ 0.4 mL/min at GFR_rest
export const REABS_FRACTION_WET = fraction(0.955); // urine ≈ 5.6 mL/min at GFR_rest
export const URINE_MIN = mlPerMin(0.3); // obligatory minimum [GH ch.28]

// Urine concentration → colour. Osmolality tracks how hard water is being
// reabsorbed; we express it as a 0..1 "concentration" for the straw→amber ramp.
export const URINE_FLOW_DILUTE = mlPerMin(10); // pale, water-diuresis
export const URINE_FLOW_CONCENTRATED = mlPerMin(0.5); // deep amber

// ── Creatinine / eGFR ────────────────────────────────────────────────────────
// Steady state: production = GFR × plasma[Cr]. Anchor GFR 125 → Cr 0.9 mg/dL.
// [GH ch.27; CKD-EPI intuition]
export const CREATININE_REST = mgPerDl(0.9);
export const CREATININE_K = 0.9 * 125; // = 112.5  (mg/dL · mL/min)
/** eGFR is reported per 1.73 m² BSA; at rest true GFR 125 ≈ eGFR 100. */
export const EGFR_PER_GFR = 100 / 125; // = 0.8

// ── Autoregulation ───────────────────────────────────────────────────────────
// Myogenic + tubuloglomerular feedback adjust AFFERENT tone with perfusion
// pressure to hold RBF (and thus GFR) roughly flat across ~80–180 mmHg. Modelled
// as a plateau window (product of two logistics) that blends afferent resistance
// toward the value which holds RBF at target; outside the window the mechanism is
// exhausted and pressure passes straight through. A logistic is explicitly
// sanctioned for v1 (§4). [GH ch.27, autoregulation curve]
export const AUTOREG_LOW_MID = 70; // mmHg, lower knee
export const AUTOREG_LOW_WIDTH = 8; // mmHg
export const AUTOREG_HIGH_MID = 200; // mmHg, upper knee
export const AUTOREG_HIGH_WIDTH = 10; // mmHg

// ── First-order lag time constants (τ, seconds) ──────────────────────────────
// x += (target − x) · dt/τ. Different τ per quantity is what makes it feel alive:
// pressure snaps within a beat, urine lags seconds, kidney adaptation is slowest.
export const TAU = {
  cardiacOutput: 0.4,
  map: 0.6,
  renalBloodFlow: 0.8,
  pGC: 0.7,
  gfr: 1.0,
  filtrationFraction: 1.0,
  urineFlow: 4.0, // bladder filling lags noticeably
  urineConcentration: 6.0,
  creatinine: 12.0, // stands in for the true days-long timescale, compressed
} as const;

/** Clamp helper shared across the model. */
export const clamp = (x: number, lo: number, hi: number): number =>
  x < lo ? lo : x > hi ? hi : x;

/** Scale a baseline resistance by relative radius using Poiseuille's r⁴ law. */
export const scaleResistanceByRadius = (base: Resistance, rRel: number): Resistance =>
  ((base as number) / (rRel * rRel * rRel * rRel)) as Resistance;
