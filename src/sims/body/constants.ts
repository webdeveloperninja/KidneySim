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
} from '../../engine/units';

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
/** Resting whole-kidney GFR: NFP 10 × Kf 12.5. The anchor everything renal is judged against. */
export const GFR_REST = mlPerMin(125); // [GH ch.27]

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

// ═══ RESPIRATORY ═════════════════════════════════════════════════════════════
// Additional sources:
//   [GH] chs. 38–42 (ventilation, gas exchange, transport, regulation).
//   [WEST] West, Respiratory Physiology: The Essentials, 10th ed. (2016).
//   [SEV] Severinghaus JW, J Appl Physiol 46:599 (1979) — the O₂ dissociation fit.

// ── Atmosphere and gas ───────────────────────────────────────────────────────
export const P_ATM = mmHg(760); // sea level [WEST ch.1]
export const P_H2O = mmHg(47); // saturated water vapour at 37 °C [WEST ch.5]
/** Dry inspired pressure: what's left for O₂ and N₂ once the gas is humidified. */
export const P_DRY = 760 - 47; // = 713 mmHg
export const FIO2_AIR = fraction(0.21); // room air [GH ch.40]
/** Respiratory quotient, VCO₂/VO₂ on a mixed diet. [GH ch.40] */
export const RQ = 0.8;
/**
 * The alveolar ventilation constant, PaCO₂ = K · VCO₂ / V̇A.
 * Folds in the STPD→BTPS correction and the mmHg conversion. [WEST ch.5]
 */
export const VENT_K = 0.863;
/**
 * Alveolar–arterial O₂ difference. Real lungs are not perfect exchangers: a
 * little blood bypasses ventilated alveoli and V̇/Q̇ is not uniform top to bottom.
 * Held constant here — making it a function of shunt is the obvious next
 * version. [WEST ch.5]
 */
export const AA_GRADIENT = mmHg(5);

// ── Ventilation at rest ──────────────────────────────────────────────────────
export const RR_REST = 12; // breaths/min [GH ch.38]
export const TIDAL_VOLUME_REST = 500; // mL [GH ch.38]
/**
 * Anatomic dead space — the conducting airways, ventilated but doing no
 * exchange. ~2 mL/kg, so ~150 mL in a 70 kg adult. This is why shallow rapid
 * breathing ventilates so badly: at 200 mL tidal volume, three quarters of every
 * breath never reaches an alveolus. [GH ch.38]
 */
export const DEAD_SPACE = 150; // mL
/** Resting alveolar ventilation: 12 × (500 − 150) = 4.2 L/min. [GH ch.38] */
export const VA_REST = 4.2; // L/min

// ── Metabolism at rest ───────────────────────────────────────────────────────
/** CO₂ production; the 190–200 mL/min range puts resting PaCO₂ at 40. [GH ch.40] */
export const VCO2_REST = mlPerMin(195);
/** O₂ consumption follows from the respiratory quotient: 195 / 0.8. [GH ch.40] */
export const VO2_REST = mlPerMin(195 / RQ); // = 243.75

// ── Blood O₂ carriage ────────────────────────────────────────────────────────
export const HB = 15; // g/dL haemoglobin [GH ch.33]
export const HUFNER = 1.34; // mL O₂ bound per gram of Hb [GH ch.41]

// ── Acid–base ────────────────────────────────────────────────────────────────
export const HCO3_REST = 24; // mEq/L [GH ch.31]
export const PACO2_REST = mmHg(40);
export const PH_REST = 7.4;
/** Henderson–Hasselbalch: pH = 6.1 + log₁₀(HCO₃⁻ / (0.03 · PaCO₂)). [GH ch.31] */
export const PK = 6.1;
export const CO2_SOLUBILITY = 0.03; // mEq/L per mmHg
/**
 * Acute (physicochemical) buffering: haemoglobin and plasma proteins mop up some
 * of an abrupt CO₂ change within seconds, ~1 mEq/L of HCO₃⁻ per 10 mmHg. This is
 * chemistry in the blood, not the kidney. [BB ch.28]
 */
export const HCO3_ACUTE_SLOPE = 0.1; // mEq/L per mmHg
/**
 * Chronic (renal) compensation: the kidney retains bicarbonate and excretes
 * acid, ~3.5 mEq/L per 10 mmHg once fully established. [GH ch.31]
 */
export const HCO3_RENAL_SLOPE = 0.35; // mEq/L per mmHg
export const HCO3_MIN = 5;
export const HCO3_MAX = 45;

// ── Chemoreceptor drive ──────────────────────────────────────────────────────
/** PaCO₂ where the central chemoreceptors start shouting. [GH ch.42] */
export const URGE_ONSET = mmHg(42);
/** The conventional breath-hold breaking point. [GH ch.42] */
export const BREAKPOINT_PACO2 = mmHg(52);
/** Peripheral (carotid body) O₂ drive only really engages below this. [GH ch.42] */
export const HYPOXIC_DRIVE_PAO2 = mmHg(60);

// ── Gas store dynamics ───────────────────────────────────────────────────────
/**
 * The gas-exchange clock. CO₂ and O₂ kinetics run at ×6 real time.
 *
 * The ratios between the CO₂ and O₂ time courses are the real ones — the
 * compression is a single uniform multiplier, not a per-quantity fudge. Without
 * it a breath-hold takes 45 s of sitting still and a slider change takes minutes
 * to settle: honest, and unwatchable. The breath ANIMATION deliberately stays in
 * real time — a chest rising at ×6 reads as panic, not breathing.
 *
 * There is precedent: the collection beaker fills at ×500.
 */
export const TIME_SCALE = 6;
/**
 * Body CO₂ stores, mL of CO₂ per mmHg of PaCO₂.
 *
 * This single number sets BOTH how fast PaCO₂ climbs during apnoea (VCO₂/store =
 * 9.8 mmHg per simulated minute, ≈ the textbook 3–6 once you divide out the
 * clock) and how long a ventilation change takes to settle (τ = K·store/V̇A ≈ 4
 * simulated minutes). They are not independently tunable — that is the physics,
 * and it is why the breath-hold breaking point and the slider lag feel related.
 * Real whole-body stores are larger; this is the fast, well-perfused
 * compartment. [BB ch.31]
 */
export const CO2_STORE = 20; // mL/mmHg
/**
 * Effective O₂ store, mL: the lung's functional residual capacity (~2.5 L) plus
 * the O₂ bound to haemoglobin and myoglobin that re-equilibrates into the
 * alveoli as they empty. That reserve is why apnoeic PaO₂ falls gradually rather
 * than off a cliff, and why desaturation arrives well AFTER the urge to
 * breathe. [WEST ch.6]
 */
export const O2_STORE = 13000; // mL
/**
 * Renal compensation time constant, standing in for the true 2–3 days. [GH ch.31]
 *
 * It has to stay well SLOWER than the CO₂ store's own τ (≈250 s), or the kidney
 * arrives before the disturbance it is meant to be correcting and there is never
 * a visible uncompensated acidosis — which is most of the lesson.
 */
export const TAU_RENAL = 600; // simulated seconds
/** How fast the chest settles into and out of a held breath. */
export const TAU_INFLATION = 0.14; // real seconds
/** Where the chest parks during a breath-hold: near end-inspiration, as people do. */
export const HOLD_INFLATION = 0.85;
/** Fraction of the breath cycle spent inhaling — an I:E ratio near 1:1.5. [GH ch.38] */
export const INSPIRATORY_FRACTION = 0.4;

// ═══ COUPLINGS ═══════════════════════════════════════════════════════════════
// The terms that make this ONE body rather than two models sharing a canvas.
// Every one of them is zero at the resting anchor, so rest stays a fixed point
// (golden.test.ts holds the whole chain to the textbook numbers).

/**
 * Frank–Starling / contractility reserve: stroke volume rises with metabolic
 * demand as venous return and sympathetic drive increase, so exercise doesn't
 * depend on heart rate alone. Real SV climbs 20–50% from rest to hard work.
 * [GH ch.21]
 */
export const SV_METABOLIC_GAIN = 0.25; // per unit of resting metabolism

/**
 * How much of a nephron population is needed to run acid–base housekeeping.
 *
 * Bicarbonate reclamation is proximal-tubule work, and it scales with how much
 * tubule you still have. At full function the kidney compensates a respiratory
 * disturbance fully; at 20% of nephrons it barely compensates at all, which is
 * why a CKD patient with a chest infection decompensates so fast. [GH ch.31]
 */
export const RENAL_ACID_CAPACITY_EXP = 1.0; // linear in surviving GFR fraction

/**
 * Bicarbonate lost, in mEq/L, when the kidney is completely unable to excrete
 * the daily fixed-acid load (~1 mEq/kg/day from protein metabolism).
 *
 * This is the metabolic acidosis of renal failure, and it exists here for one
 * reason: it lets the kidney break the blood gas WITHOUT the lungs doing
 * anything wrong, which is the coupling that makes the merged model worth
 * building. Scaled by (1 − capacity), so it is zero in a healthy kidney.
 * A full uraemic acidosis sits near HCO₃⁻ 15. [GH ch.31, BB ch.28]
 */
export const HCO3_UREMIC_DEFICIT = 11; // mEq/L at zero renal acid capacity

/**
 * Chemoreceptor gain, expressed against ARTERIAL pH.
 *
 * Driving off pH rather than PaCO₂ is the choice that makes this work in all
 * four directions with one term. Hypoventilate and pH falls, so drive rises.
 * Hyperventilate and pH rises, so drive falls and the body resists you. Give the
 * kidney a metabolic acidosis and pH falls with a NORMAL CO₂ — so drive rises
 * anyway, which is Kussmaul breathing and is the whole reason the merged model
 * is worth building. A PaCO₂ term would have fought the pH term in exactly that
 * case, since the hypocapnia of compensating looks like a reason to stop.
 *
 * It is also the honest reduction: both chemoreceptor populations ultimately
 * report a pH, the central ones in CSF and the peripheral ones in arterial
 * blood.
 *
 * At 3.0 the model reproduces Winter's formula — a metabolic acidosis at HCO₃⁻
 * 13 settles near PaCO₂ 29, against Winter's predicted 28 ± 2 — and a chronic
 * respiratory acidosis at a commanded rate of 6/min settles at PaCO₂ 70,
 * HCO₃⁻ 37, pH 7.35, which is a textbook compensated CO₂ retainer. [GH ch.42]
 */
export const DRIVE_PH_GAIN = 3.0; // × resting ventilation per pH unit below 7.40
/**
 * The carotid bodies, which stay quiet until PaO₂ is genuinely low and then
 * shout. Separate from pH because hypoxia drives breathing even when the blood
 * gas is otherwise normal — that is what keeps you alive at altitude. [GH ch.42]
 */
export const DRIVE_HYPOXIC_GAIN = 1.4; // × resting ventilation at full hypoxic drive
export const DRIVE_MAX = 6.0; // ventilation cannot exceed 6× what you asked for
/** How fast reflex ventilation tracks its target. Seconds of breathing. [GH ch.42] */
export const TAU_DRIVE = 6; // simulated seconds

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

/** Re-exported so the model has a single import for constants + scalar helpers. */
export { clamp } from '../../engine/math';

/** Scale a baseline resistance by relative radius using Poiseuille's r⁴ law. */
export const scaleResistanceByRadius = (base: Resistance, rRel: number): Resistance =>
  ((base as number) / (rRel * rRel * rRel * rRel)) as Resistance;
