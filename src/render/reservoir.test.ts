import { describe, expect, it } from 'vitest';
import {
  BEAKER_CAPACITY_ML, CAPACITY_ML, Collector, realTimeLabel, Reservoir, TIME_SCALE, VOID_SECONDS,
} from './reservoir';

/** Run `seconds` of 60 fps frames at a fixed urine flow. */
function run<T extends { step: (dt: number, flow: number) => void }>(
  r: T, seconds: number, flow: number,
): T {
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

describe('specimen collector', () => {
  it('holds at zero until collection is started', () => {
    const c = run(new Collector(), 10, 1.0);
    expect(c.volumeMl).toBe(0);
    expect(c.collecting).toBe(false);
  });

  it('fills at the sim urine flow once started', () => {
    const c = new Collector();
    c.start();
    run(c, 10, 1.0);
    expect(c.volumeMl).toBeCloseTo((1 / 60) * TIME_SCALE * 10, 0);
  });

  it('stops accumulating when stopped, and resumes where it left off', () => {
    const c = new Collector();
    c.start();
    run(c, 5, 1.0);
    const held = c.volumeMl;

    c.stop();
    run(c, 5, 1.0);
    expect(c.volumeMl).toBe(held);

    c.start();
    run(c, 5, 1.0);
    expect(c.volumeMl).toBeGreaterThan(held * 1.9);
  });

  it('stops itself at capacity rather than overflowing', () => {
    const c = new Collector();
    c.start();
    run(c, 120, 2.0);
    expect(c.volumeMl).toBe(BEAKER_CAPACITY_ML);
    expect(c.full).toBe(true);
    expect(c.collecting).toBe(false);
  });

  it('cannot be restarted while full — it has to be emptied first', () => {
    const c = new Collector();
    c.start();
    run(c, 120, 2.0);
    c.start();
    expect(c.collecting).toBe(false);

    c.empty();
    c.start();
    expect(c.collecting).toBe(true);
    expect(c.volumeMl).toBe(0);
  });

  it('empty() leaves the run state alone so collection can continue', () => {
    const c = new Collector();
    c.start();
    run(c, 5, 1.0);
    c.empty();
    expect(c.collecting).toBe(true);
    expect(c.volumeMl).toBe(0);
    expect(c.simMinutes).toBe(0);

    run(c, 2, 1.0);
    expect(c.volumeMl).toBeGreaterThan(0);
  });

  it('tallies the real time its contents represent', () => {
    const c = new Collector();
    c.start();
    run(c, 60, 1.0); // 60 s of watching at x500 = 500 min of real output
    expect(c.simMinutes).toBeCloseTo(500, 0);
  });

  it('only counts real time while actually collecting', () => {
    const c = new Collector();
    run(c, 30, 1.0);
    expect(c.simMinutes).toBe(0);
  });
});

describe('realTimeLabel', () => {
  it('uses minutes below 90 and hours above', () => {
    expect(realTimeLabel(45)).toBe('45 min');
    expect(realTimeLabel(89)).toBe('89 min');
    expect(realTimeLabel(500)).toBe('8.3 h');
  });
});
