import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INPUTS, REST_STATE, commandedAlveolarVentilation, inflationCurve,
  phFrom, saturationFromPO2, step, type Inputs,
} from './model';
import * as C from './constants';

/** Run the model for `seconds` of real time at a fixed 60 Hz. */
export function run(input: Inputs, seconds: number, from = REST_STATE) {
  let s = from;
  const dt = 1 / 60;
  for (let i = 0; i < Math.round(seconds * 60); i++) s = step(s, dt, input);
  return s;
}

export const withInput = (patch: Partial<Inputs>): Inputs => ({ ...DEFAULT_INPUTS, ...patch });

/** Most respiratory tests want the reflex loop OUT, so they measure one thing. */
const open = (patch: Partial<Inputs>) => withInput({ ...patch, chemoreceptors: false });

describe('resting blood gas', () => {
  it('reproduces the textbook values', () => {
    expect(REST_STATE.alveolarVentilation).toBeCloseTo(4.2, 2);
    expect(REST_STATE.paco2).toBeCloseTo(40, 0);
    expect(REST_STATE.pao2).toBeCloseTo(95, 0);
    expect(REST_STATE.sao2).toBeCloseTo(0.974, 3);
    expect(REST_STATE.svo2).toBeCloseTo(0.73, 2);
    expect(REST_STATE.ph).toBeCloseTo(7.4, 2);
    expect(REST_STATE.hco3).toBeCloseTo(24, 1);
  });

  it('holds steady — the default inputs are a fixed point for the gases too', () => {
    const s = run(DEFAULT_INPUTS, 60);
    expect(s.paco2).toBeCloseTo(REST_STATE.paco2, 1);
    expect(s.pao2).toBeCloseTo(REST_STATE.pao2, 1);
    expect(s.ph).toBeCloseTo(REST_STATE.ph, 2);
    expect(s.hco3).toBeCloseTo(REST_STATE.hco3, 1);
  });

  it('leaves the reflex loop at exactly neutral when nothing is wrong', () => {
    const s = run(DEFAULT_INPUTS, 30);
    expect(s.ventilationDrive).toBeCloseTo(1, 2);
    expect(s.minuteVentilation).toBeCloseTo(6, 1);
  });

  it('is deterministic', () => {
    expect(run(withInput({ respiratoryRate: 20 }), 10))
      .toEqual(run(withInput({ respiratoryRate: 20 }), 10));
  });
});

describe('the dissociation curve', () => {
  it('matches known points on the standard curve', () => {
    expect(saturationFromPO2(100)).toBeCloseTo(0.977, 2);
    // the clinical "60 → 90%" rule of thumb; the curve itself says 90.6
    expect(saturationFromPO2(60)).toBeCloseTo(0.9, 1);
    expect(saturationFromPO2(40)).toBeCloseTo(0.75, 2); // mixed venous point
    expect(saturationFromPO2(27)).toBeCloseTo(0.5, 2); // P50
  });

  it('is flat on top, so a big PaO₂ fall barely moves saturation', () => {
    expect(saturationFromPO2(100) - saturationFromPO2(70)).toBeLessThan(0.04);
  });

  it('falls off a cliff once past the shoulder', () => {
    expect(saturationFromPO2(60) - saturationFromPO2(30)).toBeGreaterThan(0.3);
  });
});

describe('ventilation', () => {
  it('subtracts dead space — shallow breathing ventilates badly', () => {
    // Same minute ventilation (6 L/min) split two ways: 12 × 500 vs 30 × 200.
    const deep = commandedAlveolarVentilation(withInput({ respiratoryRate: 12, tidalVolume: 500 }));
    const shallow = commandedAlveolarVentilation(withInput({ respiratoryRate: 30, tidalVolume: 200 }));
    expect(deep).toBeCloseTo(4.2, 2);
    expect(shallow).toBeCloseTo(1.5, 2);
  });

  it('hyperventilation blows off CO₂ and turns the blood alkalotic', () => {
    const s = run(open({ respiratoryRate: 30 }), 60);
    expect(s.paco2).toBeLessThan(30);
    expect(s.ph).toBeGreaterThan(7.45);
  });

  it('hypoventilation retains CO₂ and turns it acidotic', () => {
    const s = run(open({ respiratoryRate: 6 }), 60);
    expect(s.paco2).toBeGreaterThan(55);
    expect(s.ph).toBeLessThan(7.32);
  });

  it('settles on the alveolar ventilation equation', () => {
    const input = open({ respiratoryRate: 20 });
    const expected = (C.VENT_K * (C.VCO2_REST as number)) / commandedAlveolarVentilation(input);
    expect(run(input, 600).paco2).toBeCloseTo(expected, 0);
  });

  it('settles on the alveolar gas equation', () => {
    const input = open({ respiratoryRate: 20 });
    const va = commandedAlveolarVentilation(input);
    const expected = 0.21 * C.P_DRY - (C.VENT_K * (C.VO2_REST as number)) / va;
    expect(run(input, 600).alveolarO2).toBeCloseTo(expected, 0);
  });
});

describe('breath-hold', () => {
  const hold = withInput({ holding: true });

  it('stops ventilation but not metabolism', () => {
    const s = run(hold, 10);
    expect(s.alveolarVentilation).toBe(0);
    expect(s.minuteVentilation).toBe(0);
    expect(s.vo2).toBeGreaterThan(0);
  });

  it('overrides the chemoreceptors — you can hold past the breaking point', () => {
    const s = run(hold, 30); // chemoreceptors on by default
    expect(s.urge).toBeGreaterThan(0.99);
    expect(s.alveolarVentilation).toBe(0); // and still nothing is moving
  });

  it('raises CO₂ before it drops saturation — the urge comes first', () => {
    const s = run(hold, 12);
    expect(s.paco2).toBeGreaterThan(C.URGE_ONSET as number);
    expect(s.urge).toBeGreaterThan(0.5);
    expect(s.sao2).toBeGreaterThan(0.93); // still comfortably saturated
  });

  it('desaturates once the reserve is gone', () => {
    const s = run(hold, 35);
    expect(s.sao2).toBeLessThan(0.85);
    expect(s.ph).toBeLessThan(7.3);
  });

  it('counts simulated hold time and resets on release', () => {
    const held = run(hold, 10);
    expect(held.holdSeconds).toBeCloseTo(10 * C.TIME_SCALE, 0);
    expect(run(DEFAULT_INPUTS, 1, held).holdSeconds).toBe(0);
  });

  it('recovers when you breathe again', () => {
    const held = run(hold, 30);
    const after = run(DEFAULT_INPUTS, 90, held);
    expect(after.sao2).toBeGreaterThan(0.95);
    expect(after.paco2).toBeLessThan(held.paco2);
  });
});

describe('inspired oxygen', () => {
  it('rescues saturation on a hypoxic mix when you breathe harder', () => {
    const thin = run(open({ fio2: 0.12 }), 120);
    expect(thin.sao2).toBeLessThan(0.9);
    expect(run(open({ fio2: 0.12, respiratoryRate: 26 }), 120).sao2).toBeGreaterThan(thin.sao2);
  });

  it('pure oxygen drives PaO₂ far above anything room air can reach', () => {
    const s = run(open({ fio2: 1 }), 240);
    expect(s.pao2).toBeGreaterThan(500);
    expect(s.sao2).toBeCloseTo(1, 2);
  });

  it('hypoxia alone drives breathing, through the carotid bodies', () => {
    // pH is near normal here, so this can only be the hypoxic term.
    const s = run(withInput({ fio2: 0.11 }), 120);
    expect(s.pao2).toBeLessThan(C.HYPOXIC_DRIVE_PAO2 as number);
    expect(s.ventilationDrive).toBeGreaterThan(1.2);
  });
});

describe('helpers', () => {
  it('Henderson–Hasselbalch lands on 7.40 at the resting anchor', () => {
    expect(phFrom(24, 40)).toBeCloseTo(7.4, 2);
  });

  it('the breath curve starts and ends at FRC and peaks once', () => {
    expect(inflationCurve(0)).toBeCloseTo(0, 3);
    expect(inflationCurve(C.INSPIRATORY_FRACTION)).toBeCloseTo(1, 3);
    expect(inflationCurve(0.999)).toBeLessThan(0.01);
  });
});
