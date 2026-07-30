/**
 * One body. Pure, DOM-free, deterministic.
 *
 *   step(state, dt, inputs) → state
 *
 * No randomness, no clock reads. Same (state, dt, inputs) always yields the same
 * result — which is what lets this run headless for fitting and validation.
 *
 * ── The chain ───────────────────────────────────────────────────────────────
 * Heart:
 *   HR, stroke volume        → cardiac output
 *   CO, vascular resistance  → MAP
 * Lungs (carrying that same cardiac output):
 *   RR, tidal volume, dead space → alveolar ventilation
 *   VCO₂ in, V̇A·PaCO₂ out        → PaCO₂
 *   FiO₂ in, VO₂ out             → alveolar PO₂ → PaO₂ → SaO₂
 *   SaO₂, VO₂, cardiac output    → SvO₂
 * Kidney (perfused by that same pressure):
 *   MAP, afferent/efferent R → renal blood flow      (Poiseuille r⁴)
 *   RBF, hematocrit          → renal plasma flow
 *   MAP, afferent/efferent R → P_GC
 *   P_GC − P_BS − π          → net filtration pressure
 *   NFP × Kf × nephronCount  → GFR
 *   GFR / RPF                → filtration fraction    (drives the particle split)
 *   GFR, hydration           → reabsorption → urine flow + concentration
 *   GFR                      → creatinine, eGFR
 * Both, arguing:
 *   GFR                      → renal acid handling → HCO₃⁻
 *   HCO₃⁻, PaCO₂             → pH
 *   pH, PaCO₂, PaO₂          → chemoreceptor drive → ventilation
 *
 * ── Why it is one model and not two ─────────────────────────────────────────
 * Four couplings do the work, and each is a place where breaking one organ shows
 * up in another:
 *
 *   1. ONE cardiac output. The heart's output IS pulmonary blood flow and IS
 *      what perfuses the kidney. Drop the heart rate and mixed venous blood
 *      darkens — the tissues extract more from slower blood — while renal flow
 *      and GFR fall at the same time.
 *
 *   2. The kidney sets bicarbonate. Renal compensation for a respiratory
 *      disturbance scales with surviving GFR, and a failing kidney additionally
 *      cannot excrete its daily acid load. So chronic kidney disease drops the
 *      pH with perfectly normal lungs, and a CKD patient handles a ventilation
 *      problem far worse than a healthy one.
 *
 *   3. Chemoreceptors close the loop. Because the kidney can now cause an
 *      acidosis, the lungs get to compensate for it — deep fast breathing driven
 *      by pH, not by CO₂. That is Kussmaul respiration, and it only exists
 *      because both organs are in the same model.
 *
 *   4. Saturation colours the whole circulation, renal artery included. Hold
 *      your breath and the kidney's blood supply goes dusky on screen.
 *
 * Two computational styles live here on purpose. The haemodynamic and renal
 * quantities are computed as algebraic TARGETS each frame and relaxed toward
 * with a first-order lag. The two gases are STORES integrated by mass balance,
 * because the interesting case — a breath-hold — has zero ventilation and no
 * defined steady state to relax toward. Their steady states are still the
 * textbook equations; only the dynamics differ.
 *
 * ── What is NOT modelled (v1) ───────────────────────────────────────────────
 * No baroreflex: heart rate and pressure are commanded, never reflexive, so the
 * circulatory half has no equivalent of the chemoreceptor loop. No V̇/Q̇ scatter
 * (the A-a gradient is constant), no Bohr shift, no CO₂ dissociation curve, no
 * potassium, and no hypoxic renal injury — severe hypoxia starves the kidney of
 * oxygen on the readouts but never damages it.
 */

import * as C from './constants';
import { clamp, clamp01, lerp, relax, smoothstep } from '../../engine/math';

// ── Inputs ───────────────────────────────────────────────────────────────────
export interface Inputs {
  // Whole body
  /** 1 resting … 4 hard exercise — scales VO₂ and VCO₂, and stroke volume with them */
  metabolicRate: number;

  // Heart
  /** 40–180 bpm */
  heartRate: number;
  /** 60–200 mmHg — the "blood pressure" slider, acting through systemic resistance */
  targetMAP: number;

  // Lungs
  /** 4–40 breaths/min */
  respiratoryRate: number;
  /** 200–900 mL per breath */
  tidalVolume: number;
  /** 0.10 hypoxic mix … 0.21 room air … 1.00 pure oxygen */
  fio2: number;
  /** breath-hold: ventilation stops, metabolism does not */
  holding: boolean;
  /** chemoreceptors modulate ventilation instead of obeying the sliders exactly */
  chemoreceptors: boolean;

  // Kidney
  /** −1 dry … 0 euvolemic … +1 overloaded */
  hydration: number;
  /** −1 dilated … 0 baseline … +1 constricted */
  afferentTone: number;
  /** −1 dilated … 0 baseline … +1 constricted */
  efferentTone: number;
  /** 0.10 … 1.00 — fraction of functioning nephrons (CKD) */
  nephronFraction: number;
  /** renal autoregulation engaged */
  autoregulation: boolean;
}

export const DEFAULT_INPUTS: Inputs = {
  metabolicRate: 1,
  heartRate: 70,
  targetMAP: 93,
  respiratoryRate: C.RR_REST,
  tidalVolume: C.TIDAL_VOLUME_REST,
  fio2: C.FIO2_AIR as number,
  holding: false,
  chemoreceptors: true,
  hydration: 0,
  afferentTone: 0,
  efferentTone: 0,
  nephronFraction: 1,
  autoregulation: true,
};

// ── State: every reported quantity, in SI-ish display units ──────────────────
export interface State {
  // Whole body
  vo2: number; // mL/min — oxygen consumed
  vco2: number; // mL/min — carbon dioxide produced
  oxygenDelivery: number; // mL/min — CO × arterial O₂ content

  // Heart
  cardiacOutput: number; // L/min
  strokeVolume: number; // mL
  map: number; // mmHg
  heartRate: number; // bpm

  // Lungs
  minuteVentilation: number; // L/min — everything the chest moves
  alveolarVentilation: number; // L/min — the part that reaches an alveolus
  ventilationDrive: number; // ×, what the chemoreceptors are doing to your effort
  paco2: number; // mmHg
  alveolarO2: number; // mmHg — PAO₂
  pao2: number; // mmHg — arterial, after the A-a gradient
  sao2: number; // 0..1 — arterial saturation. THE colour driver.
  svo2: number; // 0..1 — mixed venous, after the tissues take their cut
  urge: number; // 0..1 — chemoreceptor drive to breathe
  holding: boolean;
  holdSeconds: number; // simulated seconds of the current breath-hold
  breathPhase: number; // 0..1 through one breath, real time
  inflation: number; // 0 at FRC … 1 at end-inspiration — drives the chest

  // Kidney
  renalBloodFlow: number; // mL/min
  renalPlasmaFlow: number; // mL/min
  renalOxygenDelivery: number; // mL/min — RBF × arterial O₂ content
  pGC: number; // mmHg — glomerular capillary pressure
  netFiltrationPressure: number; // mmHg
  gfr: number; // mL/min
  filtrationFraction: number; // 0..1 — THE split ratio
  urineFlow: number; // mL/min
  urineConcentration: number; // 0 pale … 1 amber
  creatinine: number; // mg/dL
  egfr: number; // mL/min/1.73m²
  nephronFraction: number; // 0.1..1 — the nephron view divides GFR by the count
  autoregWeight: number; // 0..1, how much the plateau is engaging (for the toggle viz)

  // Shared between them
  hco3: number; // mEq/L
  renalOffset: number; // mEq/L — the slow renal contribution to HCO₃⁻
  renalAcidCapacity: number; // 0..1 — how much acid–base work the kidney can still do
  ph: number;
}

// ═══ Pure sub-models, each independently testable ════════════════════════════

// ── Ventilation ──────────────────────────────────────────────────────────────
/** Alveolar ventilation (L/min): only the part of each breath past the dead space. */
export function commandedAlveolarVentilation(input: Inputs): number {
  if (input.holding) return 0;
  const rr = clamp(input.respiratoryRate, 4, 40);
  const tv = clamp(input.tidalVolume, 200, 900);
  return Math.max(0, (rr * (tv - C.DEAD_SPACE)) / 1000);
}

export function commandedMinuteVentilation(input: Inputs): number {
  if (input.holding) return 0;
  return (clamp(input.respiratoryRate, 4, 40) * clamp(input.tidalVolume, 200, 900)) / 1000;
}

/** Inspired PO₂ once the gas has been humidified in the airway. */
export const inspiredO2 = (fio2: number) => clamp(fio2, 0.1, 1) * C.P_DRY;

/**
 * The oxyhaemoglobin dissociation curve — Severinghaus' fit to the standard
 * curve at pH 7.4, 37 °C. [SEV]
 *
 * This sigmoid is the single most important shape in the simulation. It is flat
 * on top, so PaO₂ can fall from 100 to 60 and saturation barely moves: that is
 * why a breath-hold feels fine right up until it doesn't. Then it falls off a
 * cliff. The Bohr shift is not modelled in v1.
 */
export function saturationFromPO2(po2: number): number {
  const p = Math.max(po2, 1);
  return clamp01(1 / (23400 / (p * p * p + 150 * p) + 1));
}

/** Henderson–Hasselbalch. */
export function phFrom(hco3: number, paco2: number): number {
  const acid = C.CO2_SOLUBILITY * Math.max(paco2, 1);
  return C.PK + Math.log10(Math.max(hco3, 0.1) / acid);
}

/** O₂ carried per minute (mL) by a flow (L/min) of blood at a given saturation. */
export const oxygenFlux = (flowLPerMin: number, sat: number) =>
  flowLPerMin * 10 * C.HB * C.HUFNER * sat;

/**
 * How much acid–base housekeeping the kidney can still do, 0..1.
 *
 * Keyed to surviving GFR rather than to the nephron slider directly, because
 * compensatory hyperfiltration means a kidney at 50% nephrons still delivers
 * ~69% of normal GFR — and it is the filtration that does the work.
 */
export function renalAcidCapacity(gfr: number): number {
  const fraction = clamp01(gfr / (C.GFR_REST as number));
  return Math.pow(fraction, C.RENAL_ACID_CAPACITY_EXP);
}

/**
 * Ventilatory drive as a multiplier on whatever you asked for.
 *
 * Two sensors: arterial pH, which covers acidosis and alkalosis from any cause
 * in one signed term, and the carotid bodies, which stay quiet until PaO₂ is
 * genuinely low. Exactly 1 at the resting anchor, so switching this on changes
 * nothing until something else goes wrong.
 */
export function ventilatoryDrive(ph: number, pao2: number): number {
  const acid = C.DRIVE_PH_GAIN * (C.PH_REST - ph);
  const hypoxic =
    C.DRIVE_HYPOXIC_GAIN * clamp01(((C.HYPOXIC_DRIVE_PAO2 as number) - pao2) / 25);
  return clamp(1 + acid + hypoxic, 0.25, C.DRIVE_MAX);
}

/**
 * Chest excursion through one breath: 0 at functional residual capacity, 1 at
 * end-inspiration. Inspiration is active and quick, expiration is elastic recoil
 * and slower — hence the asymmetry, and hence the I:E ratio near 1:1.5.
 */
export function inflationCurve(phase: number): number {
  const f = C.INSPIRATORY_FRACTION;
  return phase < f ? smoothstep(phase / f) : 1 - smoothstep((phase - f) / (1 - f));
}

// ═══ The algebraic targets: haemodynamics and the kidney ═════════════════════

/** The subset of State that is computed algebraically each frame. */
type Targets = Pick<
  State,
  'cardiacOutput' | 'strokeVolume' | 'map' | 'heartRate' | 'renalBloodFlow'
  | 'renalPlasmaFlow' | 'pGC' | 'netFiltrationPressure' | 'gfr' | 'filtrationFraction'
  | 'urineFlow' | 'urineConcentration' | 'creatinine' | 'egfr' | 'nephronFraction'
  | 'autoregWeight'
>;

export function computeTargets(input: Inputs): Targets {
  const heartRate = clampInput(input.heartRate, 40, 180);
  const hydration = clampInput(input.hydration, -1, 1);
  const afferentTone = clampInput(input.afferentTone, -1, 1);
  const efferentTone = clampInput(input.efferentTone, -1, 1);
  const nephronFraction = clampInput(input.nephronFraction, 0.1, 1);
  const metabolic = clampInput(input.metabolicRate, 1, 4);

  // 1 ── HR, contractility → cardiac output (L/min).
  // Stroke volume carries the Frank–Starling reserve: demand raises venous
  // return and contractility, so exercise is not rate alone. At rest the gain
  // term is exactly zero and this is the plain HR × SV of the original model.
  const strokeVolume =
    (C.STROKE_VOLUME_REST as number) * (1 + C.SV_METABOLIC_GAIN * (metabolic - 1));
  const cardiacOutput = (heartRate * strokeVolume) / 1000;

  // 2 ── CO, vascular resistance → MAP.
  // The slider names a target MAP; we realise it as a systemic resistance
  // anchored at the reference CO, so changing HR then genuinely moves pressure.
  const svr = (clampInput(input.targetMAP, 60, 200) - (C.CVP as number)) / 5.0;
  const map = cardiacOutput * svr + (C.CVP as number);

  // 3 ── MAP, arteriolar tone → renal blood flow (Poiseuille, r⁴).
  const rRelAff = 1 - C.ARTERIOLE_RADIUS_RANGE * afferentTone; // constricted → smaller r
  const rRelEff = 1 - C.ARTERIOLE_RADIUS_RANGE * efferentTone;
  const rAffManual = C.scaleResistanceByRadius(C.R_AFFERENT_REST, rRelAff) as number;
  const rEff = C.scaleResistanceByRadius(C.R_EFFERENT_REST, rRelEff) as number;

  // Autoregulation nudges AFFERENT tone toward the value that holds RBF at
  // target, but only inside the myogenic plateau window; outside it, pressure
  // passes through.
  const autoTargetAff = C.clamp(
    (map - (C.P_RENAL_VENOUS as number)) / (C.RBF_TARGET as number) - (C.R_EFFERENT_REST as number),
    (C.R_AFFERENT_REST as number) * 0.25,
    (C.R_AFFERENT_REST as number) * 4,
  );
  const w = input.autoregulation ? plateauWindow(map) : 0;
  const rAff = rAffManual + (autoTargetAff - rAffManual) * w;

  const renalBloodFlow = Math.max(0, (map - (C.P_RENAL_VENOUS as number)) / (rAff + rEff));

  // 4 ── RBF, hematocrit → renal plasma flow
  const renalPlasmaFlow = renalBloodFlow * (1 - (C.HEMATOCRIT as number));

  // 5 ── MAP, tone → glomerular capillary pressure
  const pGC = map - renalBloodFlow * rAff;

  // 6–8 ── Starling forces → NFP → GFR → filtration fraction.
  // Oncotic pressure rises with FF, so we solve the little fixed point (damped).
  //
  // Note this makes GFR SUBLINEAR in nephronFraction, not proportional: RBF/RPF
  // are set by pressure and arteriolar tone, not by nephron count, so losing
  // nephrons lowers whole-kidney FF → lowers mean oncotic pressure → raises NFP
  // → the survivors filter harder. e.g. 50% nephrons → ~69% of normal GFR. That
  // is compensatory hyperfiltration emerging from the Starling physics, and it
  // is why creatinine stays near-normal until a large fraction of kidney is lost.
  let ff = 0.2;
  let gfr = 0;
  let nfp = 0;
  for (let i = 0; i < 8; i++) {
    const pi = (C.PI_A as number) + C.PI_GAIN * ff;
    nfp = pGC - (C.P_BOWMAN as number) - pi;
    const gfrRaw = Math.max(0, nfp * (C.KF_TOTAL_REST as number) * nephronFraction);
    // Filtration-equilibrium ceiling: GFR cannot exceed FF_MAX · RPF.
    gfr = Math.min(gfrRaw, (C.FF_MAX as number) * renalPlasmaFlow);
    const ffNew = renalPlasmaFlow > 0 ? gfr / renalPlasmaFlow : 0;
    ff += 0.5 * (ffNew - ff); // relaxation for stability
  }
  const filtrationFraction = C.clamp(ff, 0, C.FF_MAX as number);

  // 9 ── GFR, hydration → reabsorption → urine flow + concentration
  const reabsFrac =
    hydration < 0
      ? lerp(C.REABS_FRACTION_REST as number, C.REABS_FRACTION_DRY as number, -hydration)
      : lerp(C.REABS_FRACTION_REST as number, C.REABS_FRACTION_WET as number, hydration);
  const urineFlow = Math.max(C.URINE_MIN as number, gfr * (1 - reabsFrac));
  const urineConcentration = concentrationFromFlow(urineFlow);

  // 10 ── GFR → creatinine, eGFR
  const creatinine = C.CREATININE_K / Math.max(gfr, 1); // steady-state inverse
  const egfr = gfr * (C.EGFR_PER_GFR as number);

  return {
    cardiacOutput,
    strokeVolume,
    map,
    heartRate,
    renalBloodFlow,
    renalPlasmaFlow,
    pGC,
    netFiltrationPressure: nfp,
    gfr,
    filtrationFraction,
    urineFlow,
    urineConcentration,
    creatinine,
    egfr,
    nephronFraction,
    autoregWeight: w,
  };
}

/**
 * The resting steady state, solved from the constants rather than typed in, so
 * the anchors in golden.test.ts test the model and not a copy of itself.
 */
export const REST_STATE: State = restState();

function restState(): State {
  const t = computeTargets(DEFAULT_INPUTS);
  const va = C.VA_REST;
  const paco2 = (C.VENT_K * (C.VCO2_REST as number)) / va;
  const alveolarO2 = inspiredO2(C.FIO2_AIR as number) - (C.VENT_K * (C.VO2_REST as number)) / va;
  const pao2 = alveolarO2 - (C.AA_GRADIENT as number);
  const sao2 = saturationFromPO2(pao2);
  const hco3 = C.HCO3_REST;
  return {
    ...t,
    vo2: C.VO2_REST as number,
    vco2: C.VCO2_REST as number,
    oxygenDelivery: oxygenFlux(t.cardiacOutput, sao2),
    minuteVentilation: (C.RR_REST * C.TIDAL_VOLUME_REST) / 1000,
    alveolarVentilation: va,
    ventilationDrive: 1,
    paco2,
    alveolarO2,
    pao2,
    sao2,
    svo2: sao2 - (C.VO2_REST as number) / oxygenFlux(t.cardiacOutput, 1),
    urge: 0,
    holding: false,
    holdSeconds: 0,
    breathPhase: 0,
    inflation: 0,
    renalOxygenDelivery: oxygenFlux(t.renalBloodFlow / 1000, sao2),
    hco3,
    renalOffset: 0,
    renalAcidCapacity: renalAcidCapacity(t.gfr),
    ph: phFrom(hco3, paco2),
  };
}

// ═══ The step ════════════════════════════════════════════════════════════════
/**
 * @param dt seconds of REAL time elapsed. Gas exchange runs at C.TIME_SCALE ×
 *           this; haemodynamics, the kidney and the breathing animation run at
 *           exactly this. Splitting them is deliberate — see TIME_SCALE.
 */
export function step(state: State, dt: number, input: Inputs): State {
  const target = computeTargets(input);
  const T = C.TAU;
  const gasDt = dt * C.TIME_SCALE;
  const metabolic = clamp(input.metabolicRate, 1, 4);

  // ── Heart and kidney: relax toward the algebraic targets ───────────────────
  const cardiacOutput = relax(state.cardiacOutput, target.cardiacOutput, dt, T.cardiacOutput);
  const renalBloodFlow = relax(state.renalBloodFlow, target.renalBloodFlow, dt, T.renalBloodFlow);
  const gfr = relax(state.gfr, target.gfr, dt, T.gfr);
  const urineFlow = relax(state.urineFlow, target.urineFlow, dt, T.urineFlow);

  // ── Ventilation: what you asked for, and what the body does about it ───────
  // COUPLING 3. The drive is evaluated against LAST frame's blood gas, which
  // makes this an explicit feedback loop — and keeps it stable, since the
  // correction always arrives one step behind the disturbance it is correcting.
  const driveTarget = input.chemoreceptors ? ventilatoryDrive(state.ph, state.pao2) : 1;
  const ventilationDrive = relax(state.ventilationDrive, driveTarget, gasDt, C.TAU_DRIVE);
  const va = commandedAlveolarVentilation(input) * ventilationDrive;

  const vco2 = (C.VCO2_REST as number) * metabolic;
  const vo2 = (C.VO2_REST as number) * metabolic;

  // ── CO₂ store: production in, ventilation out ──────────────────────────────
  // At steady state V̇A·PaCO₂/K = VCO₂, which rearranges to the alveolar
  // ventilation equation. With V̇A = 0 the outflow term vanishes and PaCO₂ just
  // climbs at VCO₂/store — the breath-hold, falling out of the same equation.
  const co2Out = (va * state.paco2) / C.VENT_K;
  const paco2 = clamp(state.paco2 + ((vco2 - co2Out) / C.CO2_STORE) * (gasDt / 60), 10, 150);

  // ── O₂ store: ventilation in, consumption out ──────────────────────────────
  // Setting the bracket to zero gives PAO₂ = PIO₂ − K·VO₂/V̇A, the alveolar gas
  // equation. Apnoea again drops the inflow term and the store simply drains.
  const pio2 = inspiredO2(input.fio2);
  const o2Net = va * (pio2 - state.alveolarO2) - C.VENT_K * vo2;
  const alveolarO2 = clamp(
    state.alveolarO2 + ((o2Net * 1000) / C.O2_STORE) * (gasDt / 60),
    5,
    700,
  );

  const pao2 = Math.max(1, alveolarO2 - (C.AA_GRADIENT as number));
  const sao2 = saturationFromPO2(pao2);

  // ── Mixed venous: what the tissues left behind ─────────────────────────────
  // COUPLING 1. The extraction denominator is the HEART's output, so bradycardia
  // darkens venous blood exactly as exercise does — less flow for the same
  // demand is indistinguishable, to a tissue, from the same flow for more.
  const extraction = vo2 / Math.max(oxygenFlux(cardiacOutput, 1), 1);
  const svo2 = clamp01(sao2 - extraction);

  // ── Acid–base: fast chemistry, the slow kidney, and what it can still do ───
  // COUPLING 2. Both renal terms are gated on how much filtration survives:
  // the compensation the kidney can offer, and the acidosis it causes when it
  // cannot keep up with the body's daily acid production.
  const capacity = renalAcidCapacity(gfr);
  const acute = C.HCO3_REST + C.HCO3_ACUTE_SLOPE * (paco2 - (C.PACO2_REST as number));
  const renalOffset = relax(
    state.renalOffset,
    C.HCO3_RENAL_SLOPE * (paco2 - (C.PACO2_REST as number)) * capacity,
    gasDt,
    C.TAU_RENAL,
  );
  const uremicDeficit = C.HCO3_UREMIC_DEFICIT * (1 - capacity);
  const hco3 = clamp(acute + renalOffset - uremicDeficit, C.HCO3_MIN, C.HCO3_MAX);
  const ph = phFrom(hco3, paco2);

  // ── Chemoreceptors: what they are shouting, separately from what they do ───
  const co2Drive = clamp01(
    (paco2 - (C.URGE_ONSET as number))
      / ((C.BREAKPOINT_PACO2 as number) - (C.URGE_ONSET as number)),
  );
  const hypoxicUrge = clamp01(((C.HYPOXIC_DRIVE_PAO2 as number) - pao2) / 25);
  const urge = Math.max(co2Drive, hypoxicUrge);

  // ── The breath itself, in real time ────────────────────────────────────────
  const breathPhase = input.holding
    ? 0
    : (state.breathPhase + dt * (clamp(input.respiratoryRate, 4, 40) / 60)) % 1;
  const inflation = relax(
    state.inflation,
    input.holding ? C.HOLD_INFLATION : inflationCurve(breathPhase),
    dt,
    C.TAU_INFLATION,
  );

  return {
    vo2,
    vco2,
    oxygenDelivery: oxygenFlux(cardiacOutput, sao2),

    cardiacOutput,
    strokeVolume: target.strokeVolume,
    map: relax(state.map, target.map, dt, T.map),
    heartRate: target.heartRate, // pass-through; the beat follows immediately

    minuteVentilation: commandedMinuteVentilation(input) * ventilationDrive,
    alveolarVentilation: va,
    ventilationDrive,
    paco2,
    alveolarO2,
    pao2,
    sao2,
    svo2,
    urge,
    holding: input.holding,
    holdSeconds: input.holding ? state.holdSeconds + gasDt : 0,
    breathPhase,
    inflation,

    renalBloodFlow,
    // RPF and eGFR are algebraic functions of already-lagged quantities, so they
    // inherit the lag rather than carrying one of their own.
    renalPlasmaFlow: renalBloodFlow * (1 - (C.HEMATOCRIT as number)),
    // COUPLING 4's readout: the kidney is a 20%-of-cardiac-output organ, and
    // what it actually needs from that blood is the oxygen in it.
    renalOxygenDelivery: oxygenFlux(renalBloodFlow / 1000, sao2),
    pGC: relax(state.pGC, target.pGC, dt, T.pGC),
    netFiltrationPressure: relax(
      state.netFiltrationPressure, target.netFiltrationPressure, dt, T.gfr,
    ),
    gfr,
    filtrationFraction: relax(
      state.filtrationFraction, target.filtrationFraction, dt, T.filtrationFraction,
    ),
    urineFlow,
    urineConcentration: relax(
      state.urineConcentration, target.urineConcentration, dt, T.urineConcentration,
    ),
    creatinine: relax(state.creatinine, target.creatinine, dt, T.creatinine),
    egfr: gfr * (C.EGFR_PER_GFR as number),
    nephronFraction: target.nephronFraction, // pass-through; it IS the slider
    autoregWeight: relax(state.autoregWeight, target.autoregWeight, dt, T.map),

    hco3,
    renalOffset,
    renalAcidCapacity: capacity,
    ph,
  };
}

// ── helpers ──────────────────────────────────────────────────────────────────
function clampInput(x: number, lo: number, hi: number): number {
  return C.clamp(x, lo, hi);
}

/** Product of two logistics: ~1 across the autoregulatory plateau, →0 at the knees. */
function plateauWindow(map: number): number {
  const low = 1 / (1 + Math.exp(-(map - C.AUTOREG_LOW_MID) / C.AUTOREG_LOW_WIDTH));
  const high = 1 / (1 + Math.exp((map - C.AUTOREG_HIGH_MID) / C.AUTOREG_HIGH_WIDTH));
  return low * high;
}

/** Map urine flow (mL/min) to a 0 (pale) … 1 (amber) concentration, log-spaced. */
function concentrationFromFlow(urineFlow: number): number {
  const hi = Math.log(C.URINE_FLOW_DILUTE as number);
  const lo = Math.log(C.URINE_FLOW_CONCENTRATED as number);
  const v = (hi - Math.log(Math.max(urineFlow, 1e-3))) / (hi - lo);
  return C.clamp(v, 0, 1);
}
