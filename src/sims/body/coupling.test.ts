import { describe, expect, it } from 'vitest';
import { REST_STATE, computeTargets, renalAcidCapacity, ventilatoryDrive } from './model';
import { run, withInput } from './respiratory.test';
import * as C from './constants';

/**
 * The tests that only exist because the two models are joined.
 *
 * Everything here would be untestable — or meaningless — in either half alone.
 * If a change breaks one of these, it has broken the thing that makes this one
 * body rather than two diagrams sharing a canvas.
 */

describe('coupling 1 — one cardiac output', () => {
  it('the heart, not a proxy, sets pulmonary and renal flow', () => {
    const fast = computeTargets(withInput({ heartRate: 120 }));
    const slow = computeTargets(withInput({ heartRate: 45 }));
    expect(fast.cardiacOutput).toBeGreaterThan(slow.cardiacOutput);
    expect(fast.renalBloodFlow).toBeGreaterThan(slow.renalBloodFlow);
  });

  it('bradycardia darkens venous blood — less flow for the same demand', () => {
    // Open the reflex loop so this measures delivery alone (see the next test
    // for what happens when the loop is closed).
    const slow = run(withInput({ heartRate: 45, chemoreceptors: false }), 60);
    expect(slow.svo2).toBeLessThan(REST_STATE.svo2 - 0.05);
    // …while the arterial side is untouched: this is a delivery problem, not a
    // lung problem, which is exactly the distinction the merged model can draw.
    expect(slow.sao2).toBeCloseTo(REST_STATE.sao2, 2);
  });

  it('bradycardia reaches the lungs by going through the kidney', () => {
    // Nothing respiratory was touched, and yet breathing changes. The chain is
    // the entire argument for merging the models:
    //   slow heart → low MAP → renal hypoperfusion → GFR falls
    //   → the kidney can no longer clear the daily acid load → pH falls
    //   → chemoreceptors drive ventilation up → PaCO₂ falls, PaO₂ rises.
    // That is cardiorenal syndrome producing a respiratory compensation, and
    // neither half of this model could have produced it alone.
    const slow = run(withInput({ heartRate: 45 }), 200);
    expect(slow.gfr).toBeLessThan(REST_STATE.gfr * 0.8);
    expect(slow.renalAcidCapacity).toBeLessThan(0.85);
    expect(slow.hco3).toBeLessThan(REST_STATE.hco3);
    expect(slow.ventilationDrive).toBeGreaterThan(1.02);
    expect(slow.paco2).toBeLessThan(REST_STATE.paco2);
    expect(slow.sao2).toBeGreaterThan(REST_STATE.sao2); // the one silver lining
  });

  it('exercise without a faster heart starves the tissues', () => {
    const lazy = run(withInput({ metabolicRate: 3 }), 90);
    const matched = run(withInput({ metabolicRate: 3, heartRate: 130 }), 90);
    expect(lazy.svo2).toBeLessThan(matched.svo2);
    expect(matched.oxygenDelivery).toBeGreaterThan(lazy.oxygenDelivery);
  });

  it('reports renal oxygen delivery, which needs both organs to compute', () => {
    expect(REST_STATE.renalOxygenDelivery).toBeGreaterThan(0);
    // A breath-hold starves the kidney without touching a single renal input.
    const held = run(withInput({ holding: true }), 35);
    expect(held.renalOxygenDelivery).toBeLessThan(REST_STATE.renalOxygenDelivery * 0.9);
    expect(held.renalBloodFlow).toBeCloseTo(REST_STATE.renalBloodFlow, 0);
  });
});

describe('coupling 2 — the kidney sets bicarbonate', () => {
  it('acid-handling capacity tracks surviving filtration', () => {
    expect(renalAcidCapacity(C.GFR_REST as number)).toBeCloseTo(1, 2);
    expect(renalAcidCapacity(0)).toBe(0);
    expect(renalAcidCapacity(62.5)).toBeCloseTo(0.5, 2);
  });

  it('CKD causes a metabolic acidosis with perfectly normal lungs', () => {
    const ckd = run(withInput({ nephronFraction: 0.1, chemoreceptors: false }), 200);
    expect(ckd.paco2).toBeCloseTo(REST_STATE.paco2, 0); // ventilation never changed
    expect(ckd.hco3).toBeLessThan(18); // but the bicarbonate is gone
    expect(ckd.ph).toBeLessThan(7.3);
  });

  it('the acidosis scales with how much kidney is left', () => {
    const mild = run(withInput({ nephronFraction: 0.6, chemoreceptors: false }), 200);
    const severe = run(withInput({ nephronFraction: 0.1, chemoreceptors: false }), 200);
    expect(mild.hco3).toBeGreaterThan(severe.hco3);
    expect(mild.ph).toBeGreaterThan(severe.ph);
    expect(mild.ph).toBeLessThan(REST_STATE.ph);
  });

  it('a failing kidney cannot rescue a respiratory acidosis', () => {
    // Same hypoventilation, two kidneys. This is the clinical observation the
    // whole merge exists to reproduce: CKD patients decompensate faster.
    const hypo = { respiratoryRate: 6, chemoreceptors: false };
    const healthy = run(withInput(hypo), 500);
    const failing = run(withInput({ ...hypo, nephronFraction: 0.15 }), 500);
    expect(healthy.paco2).toBeCloseTo(failing.paco2, 0); // identical lungs
    expect(failing.hco3).toBeLessThan(healthy.hco3 - 5); // very different buffer
    expect(failing.ph).toBeLessThan(healthy.ph - 0.1); // and a much worse pH
  });

  it('renal compensation still arrives after the disturbance, not with it', () => {
    const input = withInput({ respiratoryRate: 6, chemoreceptors: false });
    const early = run(input, 25);
    expect(early.paco2).toBeGreaterThan(48);
    expect(early.renalOffset).toBeLessThan(2); // the kidney has barely started
    const late = run(input, 500);
    expect(late.hco3).toBeGreaterThan(early.hco3);
    expect(late.ph).toBeGreaterThan(early.ph); // less acidotic than it was
    expect(late.ph).toBeLessThan(7.4); // but never fully corrected
  });
});

describe('coupling 3 — chemoreceptors close the loop', () => {
  it('is exactly neutral at the resting anchor', () => {
    expect(ventilatoryDrive(C.PH_REST, REST_STATE.pao2)).toBeCloseTo(1, 6);
  });

  it('answers a renal acidosis with breathing — Kussmaul respiration', () => {
    const ckd = { nephronFraction: 0.1 };
    const openLoop = run(withInput({ ...ckd, chemoreceptors: false }), 300);
    const closedLoop = run(withInput(ckd), 300);
    // The lungs were never touched; the drive came entirely from pH.
    expect(closedLoop.minuteVentilation).toBeGreaterThan(openLoop.minuteVentilation * 1.2);
    expect(closedLoop.paco2).toBeLessThan(openLoop.paco2 - 5);
    expect(closedLoop.ph).toBeGreaterThan(openLoop.ph); // partially rescued
  });

  it('compensates to roughly what Winter\'s formula predicts', () => {
    const s = run(withInput({ nephronFraction: 0.1 }), 400);
    const winter = 1.5 * s.hco3 + 8;
    expect(s.paco2).toBeGreaterThan(winter - 4);
    expect(s.paco2).toBeLessThan(winter + 4);
  });

  it('resists voluntary hyperventilation instead of obeying it', () => {
    const fast = { respiratoryRate: 30 };
    const openLoop = run(withInput({ ...fast, chemoreceptors: false }), 120);
    const closedLoop = run(withInput(fast), 120);
    expect(closedLoop.ventilationDrive).toBeLessThan(1);
    expect(closedLoop.minuteVentilation).toBeLessThan(openLoop.minuteVentilation);
    expect(closedLoop.paco2).toBeGreaterThan(openLoop.paco2); // less alkalotic
  });

  it('turns a commanded hypoventilation into a compensated CO₂ retainer', () => {
    const s = run(withInput({ respiratoryRate: 6 }), 900);
    expect(s.paco2).toBeGreaterThan(55); // still badly hypercapnic
    expect(s.hco3).toBeGreaterThan(32); // but the kidney has banked bicarbonate
    expect(s.ph).toBeGreaterThan(7.3); // and the pH is nearly normal
    expect(s.ph).toBeLessThan(7.4);
  });

  it('can be switched off, and then nothing pushes back', () => {
    const s = run(withInput({ respiratoryRate: 30, chemoreceptors: false }), 60);
    expect(s.ventilationDrive).toBeCloseTo(1, 2);
    expect(s.minuteVentilation).toBeCloseTo(15, 1); // exactly 30 × 500 mL
  });

  it('stays stable under a feedback loop that could have oscillated', () => {
    // Drive reads last frame's gas, so it is an explicit loop. Walk it into a
    // corner and make sure it converges rather than ringing.
    const s = run(withInput({ nephronFraction: 0.1, respiratoryRate: 6, fio2: 0.14 }), 600);
    const later = run(withInput({ nephronFraction: 0.1, respiratoryRate: 6, fio2: 0.14 }), 640);
    expect(Math.abs(later.paco2 - s.paco2)).toBeLessThan(1.5);
    expect(Math.abs(later.ph - s.ph)).toBeLessThan(0.02);
  });
});

describe('the resting body is a fixed point for every coupling at once', () => {
  // PaCO₂ settles ~0.07 mmHg above the open-loop anchor, because the drive's
  // setpoint is a round pH 7.400 while the anchor's own pH is 7.4001 — so the
  // reflex asks for a hair less ventilation. It is a real offset, it is stable,
  // and it is two orders of magnitude below anything the UI displays.
  it('nothing drifts over five simulated minutes', () => {
    const s = run(withInput({}), 300);
    expect(s.cardiacOutput).toBeCloseTo(REST_STATE.cardiacOutput, 2);
    expect(s.gfr).toBeCloseTo(REST_STATE.gfr, 1);
    expect(s.paco2).toBeCloseTo(REST_STATE.paco2, 0);
    expect(s.sao2).toBeCloseTo(REST_STATE.sao2, 3);
    expect(s.ph).toBeCloseTo(REST_STATE.ph, 2);
    expect(s.hco3).toBeCloseTo(REST_STATE.hco3, 0);
    expect(s.ventilationDrive).toBeCloseTo(1, 2);
    expect(s.renalAcidCapacity).toBeCloseTo(1, 2);
  });
});
