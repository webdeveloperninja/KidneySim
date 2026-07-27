/**
 * The cardiorenal model. Pure, DOM-free, deterministic.
 *
 *   step(state, dt, inputs) → state
 *
 * No randomness, no clock reads. Same (state, dt, inputs) always yields the same
 * result — which is what lets this run headless for fitting/validation later (§8).
 *
 * The chain (brief §4), in order:
 *   HR, contractility        → cardiac output
 *   CO, vascular resistance  → MAP
 *   MAP, afferent/efferent R → renal blood flow      (Poiseuille r⁴)
 *   RBF, hematocrit          → renal plasma flow
 *   MAP, afferent/efferent R → P_GC
 *   P_GC − P_BS − π          → net filtration pressure
 *   NFP × Kf × nephronCount  → GFR
 *   GFR / RPF                → filtration fraction    (drives the particle split)
 *   GFR, hydration           → reabsorption → urine flow + concentration
 *   GFR                      → creatinine, eGFR
 *
 * Targets are computed algebraically from inputs each frame; actual state then
 * relaxes toward them with a per-quantity first-order lag (τ in constants.ts).
 */

import * as C from './constants';

// ── Inputs: the six sliders + the autoregulation toggle ──────────────────────
export interface Inputs {
  /** 40–180 bpm */
  heartRate: number;
  /** 60–200 mmHg — the "blood pressure" slider, acting through systemic resistance */
  targetMAP: number;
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
  heartRate: 70,
  targetMAP: 93,
  hydration: 0,
  afferentTone: 0,
  efferentTone: 0,
  nephronFraction: 1,
  autoregulation: true,
};

// ── State: every reported quantity, in SI-ish display units ──────────────────
export interface State {
  cardiacOutput: number; // L/min
  map: number; // mmHg
  renalBloodFlow: number; // mL/min
  renalPlasmaFlow: number; // mL/min
  pGC: number; // mmHg — glomerular capillary pressure
  netFiltrationPressure: number; // mmHg
  gfr: number; // mL/min
  filtrationFraction: number; // 0..1 — THE split ratio
  urineFlow: number; // mL/min
  urineConcentration: number; // 0 pale … 1 amber
  creatinine: number; // mg/dL
  egfr: number; // mL/min/1.73m²
  // pass-throughs the renderer wants
  heartRate: number; // bpm
  nephronFraction: number; // 0.1..1 — the nephron view divides GFR by the surviving count
  autoregWeight: number; // 0..1, how much the plateau is engaging (for the toggle viz)
}

/** The exact resting steady state from brief §4. Also the initial state. */
export const REST_STATE: State = computeTargets(DEFAULT_INPUTS);

// ── Target computation: the pure algebraic chain ─────────────────────────────
export function computeTargets(input: Inputs): State {
  const heartRate = clampInput(input.heartRate, 40, 180);
  const hydration = clampInput(input.hydration, -1, 1);
  const afferentTone = clampInput(input.afferentTone, -1, 1);
  const efferentTone = clampInput(input.efferentTone, -1, 1);
  const nephronFraction = clampInput(input.nephronFraction, 0.1, 1);

  // 1 ── HR, contractility → cardiac output (L/min)
  const cardiacOutput = (heartRate * (C.STROKE_VOLUME_REST as number)) / 1000;

  // 2 ── CO, vascular resistance → MAP.
  // The slider names a target MAP; we realise it as a systemic resistance anchored
  // at the reference CO, so changing HR then genuinely moves pressure.
  const svr = (clampInput(input.targetMAP, 60, 200) - (C.CVP as number)) / 5.0;
  const map = cardiacOutput * svr + (C.CVP as number);

  // 3 ── MAP, arteriolar tone → renal blood flow (Poiseuille, r⁴).
  const rRelAff = 1 - C.ARTERIOLE_RADIUS_RANGE * afferentTone; // constricted → smaller r
  const rRelEff = 1 - C.ARTERIOLE_RADIUS_RANGE * efferentTone;
  const rAffManual = C.scaleResistanceByRadius(C.R_AFFERENT_REST, rRelAff) as number;
  const rEff = C.scaleResistanceByRadius(C.R_EFFERENT_REST, rRelEff) as number;

  // Autoregulation nudges AFFERENT tone toward the value that holds RBF at target,
  // but only inside the myogenic plateau window; outside it, pressure passes through.
  const autoTargetAff = C.clamp(
    (map - (C.P_RENAL_VENOUS as number)) / (C.RBF_TARGET as number) - (C.R_EFFERENT_REST as number),
    (C.R_AFFERENT_REST as number) * 0.25,
    (C.R_AFFERENT_REST as number) * 4,
  );
  const w = input.autoregulation ? plateauWindow(map) : 0;
  const rAff = rAffManual + (autoTargetAff - rAffManual) * w;

  const renalBloodFlow = Math.max(
    0,
    (map - (C.P_RENAL_VENOUS as number)) / (rAff + rEff),
  );

  // 4 ── RBF, hematocrit → renal plasma flow
  const renalPlasmaFlow = renalBloodFlow * (1 - (C.HEMATOCRIT as number));

  // 5 ── MAP, tone → glomerular capillary pressure
  const pGC = map - renalBloodFlow * rAff;

  // 6–8 ── Starling forces → NFP → GFR → filtration fraction.
  // Oncotic pressure rises with FF, so we solve the little fixed point (damped).
  //
  // Note this makes GFR SUBLINEAR in nephronFraction, not proportional: RBF/RPF are
  // set by pressure and arteriolar tone, not by nephron count, so losing nephrons
  // lowers whole-kidney FF → lowers mean oncotic pressure → raises NFP → the
  // survivors filter harder. e.g. 50% nephrons → ~69% of normal GFR. That is
  // compensatory hyperfiltration emerging from the Starling physics (surviving
  // nephrons share the same plasma flow), distinct from the hormone/afferent-tone
  // hyperfiltration deferred in §7. It is why creatinine stays near-normal until a
  // large fraction of kidney is lost.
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
    map,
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
    heartRate,
    nephronFraction,
    autoregWeight: w,
  };
}

// ── The step: relax actual state toward the target with per-quantity lag ─────
export function step(state: State, dt: number, input: Inputs): State {
  const target = computeTargets(input);
  const T = C.TAU;

  const renalBloodFlow = relax(state.renalBloodFlow, target.renalBloodFlow, dt, T.renalBloodFlow);
  const gfr = relax(state.gfr, target.gfr, dt, T.gfr);

  return {
    cardiacOutput: relax(state.cardiacOutput, target.cardiacOutput, dt, T.cardiacOutput),
    map: relax(state.map, target.map, dt, T.map),
    renalBloodFlow,
    // RPF and eGFR are algebraic functions of already-lagged quantities, so they
    // inherit the lag rather than carrying one of their own.
    renalPlasmaFlow: renalBloodFlow * (1 - (C.HEMATOCRIT as number)),
    pGC: relax(state.pGC, target.pGC, dt, T.pGC),
    netFiltrationPressure: relax(state.netFiltrationPressure, target.netFiltrationPressure, dt, T.gfr),
    gfr,
    filtrationFraction: relax(state.filtrationFraction, target.filtrationFraction, dt, T.filtrationFraction),
    urineFlow: relax(state.urineFlow, target.urineFlow, dt, T.urineFlow),
    urineConcentration: relax(state.urineConcentration, target.urineConcentration, dt, T.urineConcentration),
    creatinine: relax(state.creatinine, target.creatinine, dt, T.creatinine),
    egfr: gfr * (C.EGFR_PER_GFR as number),
    heartRate: target.heartRate, // pass-through; the beat follows immediately
    nephronFraction: target.nephronFraction, // pass-through; it IS the slider
    autoregWeight: relax(state.autoregWeight, target.autoregWeight, dt, T.map),
  };
}

// ── helpers ──────────────────────────────────────────────────────────────────
function relax(current: number, target: number, dt: number, tau: number): number {
  const k = Math.min(1, dt / tau); // clamp for large dt → unconditionally stable
  return current + (target - current) * k;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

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
