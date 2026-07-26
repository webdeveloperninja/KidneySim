import { describe, expect, it } from 'vitest';
import { CAPACITY_ML, Reservoir, TIME_SCALE, VOID_SECONDS } from './reservoir';

/** Run `seconds` of 60 fps frames at a fixed urine flow. */
function run(r: Reservoir, seconds: number, flow: number) {
  const dt = 1 / 60;
  for (let i = 0; i < Math.round(seconds / dt); i++) r.step(dt, flow);
  return r;
}

describe('bladder reservoir', () => {
  it('fills at the sim urine flow, scaled', () => {
    const r = run(new Reservoir(), 10, 1.0);
    // 1 mL/min × 500 × 10 s = 83.3 mL
    expect(r.volumeMl).toBeCloseTo((1 / 60) * TIME_SCALE * 10, 0);
    expect(r.voiding).toBe(false);
  });

  it('reaches capacity in ~48 s at the resting 1 mL/min', () => {
    const r = new Reservoir();
    run(r, 47, 1.0);
    expect(r.voiding).toBe(false);
    run(r, 2, 1.0);
    expect(r.voiding).toBe(true);
  });

  it('fills faster when urine flow rises', () => {
    const dry = run(new Reservoir(), 5, 0.4).volumeMl;
    const wet = run(new Reservoir(), 5, 8.0).volumeMl;
    expect(wet).toBeGreaterThan(dry * 15);
  });

  it('never exceeds capacity', () => {
    const r = run(new Reservoir(), 30, 40);
    expect(r.volumeMl).toBeLessThanOrEqual(CAPACITY_ML);
  });

  it('voids to empty, then starts filling again', () => {
    const r = new Reservoir();
    run(r, 25, 2.0); // 400 mL at 2 mL/min × 500 takes 24 s → just into the void
    expect(r.voiding).toBe(true);
    const during = r.volumeMl;
    run(r, VOID_SECONDS * 0.5, 2.0);
    expect(r.volumeMl).toBeLessThan(during); // draining, not filling

    run(r, VOID_SECONDS, 2.0);
    expect(r.voiding).toBe(false);
    expect(r.volumeMl).toBeGreaterThan(0); // refilling immediately after
    expect(r.volumeMl).toBeLessThan(CAPACITY_ML * 0.5);
  });

  it('stalls rather than draining when urine flow is zero', () => {
    const r = run(new Reservoir(), 5, 1.0);
    const held = r.volumeMl;
    run(r, 5, 0);
    expect(r.volumeMl).toBe(held);
  });

  it('level tracks volume over 0..1', () => {
    const r = new Reservoir();
    expect(r.level).toBe(0);
    run(r, 24, 1.0);
    expect(r.level).toBeGreaterThan(0.4);
    expect(r.level).toBeLessThan(0.6);
  });
});
