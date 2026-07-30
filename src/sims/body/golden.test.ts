import { describe, expect, it } from 'vitest';
import { computeTargets, step, DEFAULT_INPUTS, REST_STATE, type Inputs } from './model';

/**
 * The golden test from brief §4. If the resting state does not land here, nothing
 * downstream matters — fix the model first. Healthy adult, at rest.
 */
describe('golden resting state (healthy adult)', () => {
  const s = computeTargets(DEFAULT_INPUTS);

  it('cardiac output ≈ 5.0 L/min', () => {
    expect(s.cardiacOutput).toBeCloseTo(5.0, 1);
  });
  it('MAP ≈ 93 mmHg', () => {
    expect(s.map).toBeCloseTo(93, 0);
  });
  it('renal blood flow ≈ 1100 mL/min (~22% of CO)', () => {
    expect(s.renalBloodFlow).toBeGreaterThan(1050);
    expect(s.renalBloodFlow).toBeLessThan(1150);
    expect((s.renalBloodFlow / 1000 / s.cardiacOutput)).toBeCloseTo(0.22, 1);
  });
  it('renal plasma flow ≈ 605 mL/min', () => {
    expect(s.renalPlasmaFlow).toBeCloseTo(605, -1);
  });
  it('GFR ≈ 125 mL/min', () => {
    expect(s.gfr).toBeCloseTo(125, 0);
  });
  it('filtration fraction ≈ 0.20 (GFR/RPF = 125/605 = 0.207)', () => {
    expect(s.filtrationFraction).toBeGreaterThanOrEqual(0.2);
    expect(s.filtrationFraction).toBeLessThanOrEqual(0.21);
  });
  it('urine output ≈ 1 mL/min', () => {
    expect(s.urineFlow).toBeCloseTo(1, 0);
  });
  it('P_GC ≈ 60 mmHg and NFP ≈ 10 mmHg', () => {
    expect(s.pGC).toBeCloseTo(60, 0);
    expect(s.netFiltrationPressure).toBeCloseTo(10, 0);
  });
  it('creatinine ≈ 0.9 mg/dL', () => {
    expect(s.creatinine).toBeCloseTo(0.9, 1);
  });
});

/** Directional / mechanism checks — the lessons the app exists to teach. */
describe('mechanisms (directional)', () => {
  const rest = computeTargets(DEFAULT_INPUTS);
  const withInput = (p: Partial<Inputs>) => computeTargets({ ...DEFAULT_INPUTS, ...p });

  it('efferent constriction RAISES filtration fraction but LOWERS blood flow', () => {
    const eff = withInput({ efferentTone: 0.7 });
    expect(eff.filtrationFraction).toBeGreaterThan(rest.filtrationFraction);
    expect(eff.renalBloodFlow).toBeLessThan(rest.renalBloodFlow);
  });

  it('afferent constriction LOWERS both blood flow and GFR', () => {
    const aff = withInput({ afferentTone: 0.7 });
    expect(aff.renalBloodFlow).toBeLessThan(rest.renalBloodFlow);
    expect(aff.gfr).toBeLessThan(rest.gfr);
  });

  it('autoregulation holds GFR roughly flat across 80–180 mmHg', () => {
    const lo = withInput({ targetMAP: 80 });
    const hi = withInput({ targetMAP: 180 });
    // within ~25% of resting GFR across the plateau
    expect(Math.abs(lo.gfr - rest.gfr) / rest.gfr).toBeLessThan(0.25);
    expect(Math.abs(hi.gfr - rest.gfr) / rest.gfr).toBeLessThan(0.25);
  });

  it('WITHOUT autoregulation the plateau collapses (GFR climbs with pressure)', () => {
    const hiOn = withInput({ targetMAP: 170, autoregulation: true });
    const hiOff = withInput({ targetMAP: 170, autoregulation: false });
    expect(hiOff.gfr).toBeGreaterThan(hiOn.gfr * 1.5);
  });

  it('CKD (10% nephrons) drops GFR and raises creatinine', () => {
    const ckd = withInput({ nephronFraction: 0.1 });
    expect(ckd.gfr).toBeLessThan(rest.gfr * 0.25);
    expect(ckd.creatinine).toBeGreaterThan(rest.creatinine * 3);
  });

  it('GFR loss is SUBLINEAR in nephron count (oncotic compensation)', () => {
    // 50% nephrons keeps well above 50% of GFR — surviving nephrons hyperfilter
    const half = withInput({ nephronFraction: 0.5 });
    expect(half.gfr).toBeGreaterThan(rest.gfr * 0.6);
    expect(half.gfr).toBeLessThan(rest.gfr * 0.78);
    expect(half.filtrationFraction).toBeLessThan(rest.filtrationFraction); // FF falls
  });

  it('dehydration concentrates urine; overload dilutes it', () => {
    const dry = withInput({ hydration: -1 });
    const wet = withInput({ hydration: 1 });
    expect(dry.urineFlow).toBeLessThan(rest.urineFlow);
    expect(wet.urineFlow).toBeGreaterThan(rest.urineFlow);
    expect(dry.urineConcentration).toBeGreaterThan(wet.urineConcentration);
  });
});

/** Purity + stability of step(). */
describe('step()', () => {
  it('is pure: same inputs → same output', () => {
    const a = step(REST_STATE, 0.016, DEFAULT_INPUTS);
    const b = step(REST_STATE, 0.016, DEFAULT_INPUTS);
    expect(a).toEqual(b);
  });

  it('at rest, stepping leaves the resting state unchanged (fixed point)', () => {
    const next = step(REST_STATE, 0.016, DEFAULT_INPUTS);
    expect(next.gfr).toBeCloseTo(REST_STATE.gfr, 3);
    expect(next.map).toBeCloseTo(REST_STATE.map, 3);
  });

  it('converges to the new target after a step change', () => {
    let st = REST_STATE;
    const inputs = { ...DEFAULT_INPUTS, heartRate: 120 };
    for (let i = 0; i < 2000; i++) st = step(st, 0.016, inputs);
    const tgt = computeTargets(inputs);
    expect(st.cardiacOutput).toBeCloseTo(tgt.cardiacOutput, 2);
    expect(st.gfr).toBeCloseTo(tgt.gfr, 1);
  });

  it('never produces NaN across the full input space', () => {
    for (const hr of [40, 180])
      for (const map of [60, 200])
        for (const aff of [-1, 1])
          for (const eff of [-1, 1])
            for (const neph of [0.1, 1])
              for (const hyd of [-1, 1])
                for (const met of [1, 4]) {
                  const s = computeTargets({
                    ...DEFAULT_INPUTS,
                    heartRate: hr, targetMAP: map, afferentTone: aff, efferentTone: eff,
                    nephronFraction: neph, hydration: hyd, metabolicRate: met,
                  });
                  for (const v of Object.values(s)) {
                    if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
                  }
                }
  });

  it('never produces NaN when the whole body is driven to its corners', () => {
    for (const hr of [40, 180])
      for (const rr of [4, 40])
        for (const tv of [200, 900])
          for (const fio2 of [0.1, 1])
            for (const neph of [0.1, 1])
              for (const met of [1, 4])
                for (const holding of [false, true]) {
                  let st = REST_STATE;
                  const inputs: Inputs = {
                    ...DEFAULT_INPUTS,
                    heartRate: hr, respiratoryRate: rr, tidalVolume: tv, fio2,
                    nephronFraction: neph, metabolicRate: met, holding,
                  };
                  for (let i = 0; i < 400; i++) st = step(st, 0.016, inputs);
                  for (const [k, v] of Object.entries(st)) {
                    if (typeof v === 'number') {
                      expect(Number.isFinite(v), `${k} went non-finite`).toBe(true);
                    }
                  }
                }
  });
});
