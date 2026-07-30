import { describe, expect, it } from 'vitest';
import { computeTargets, DEFAULT_INPUTS, REST_STATE, type Inputs, type State } from './model';
import * as C from './constants';
import { NEPHRON_GRAPH, remainingAt, singleNephronGFR, workingNephrons } from './nephron';

/**
 * computeTargets() returns only the algebraic half of State — the haemodynamic
 * and renal quantities. The gases are integrated stores and have no target to
 * compute, so they come from rest here. Everything the lens reads is in the
 * algebraic half, which is why this substitution is safe.
 */
const withInput = (p: Partial<Inputs>): State =>
  ({ ...REST_STATE, ...computeTargets({ ...DEFAULT_INPUTS, ...p }) });
const rest = withInput({});

/**
 * The lens shows no new physiology — it re-expresses State at single-nephron
 * scale. These tests pin the re-expression, not the model.
 */
describe('single-nephron view', () => {
  it('resting single-nephron GFR ≈ 62 nL/min', () => {
    // 125 mL/min ÷ 2e6 nephrons = 62.5 nL/min
    expect(singleNephronGFR(rest)).toBeCloseTo(62.5, 0);
  });

  it('counts every nephron at full health, half at 50%', () => {
    expect(workingNephrons(rest)).toBe(C.NEPHRON_COUNT);
    expect(workingNephrons(withInput({ nephronFraction: 0.5 }))).toBe(C.NEPHRON_COUNT / 2);
  });

  /**
   * THE payoff the lens exists to show: lose half the nephrons and whole-kidney
   * GFR falls, while each SURVIVING nephron filters harder. Two numbers moving in
   * opposite directions, from one slider. Compensatory hyperfiltration.
   */
  it('halving nephrons LOWERS whole-kidney GFR but RAISES per-nephron GFR', () => {
    const half = withInput({ nephronFraction: 0.5 });
    expect(half.gfr).toBeLessThan(rest.gfr);
    expect(singleNephronGFR(half)).toBeGreaterThan(singleNephronGFR(rest) * 1.25);
  });

  it('per-nephron GFR keeps climbing as more nephrons are lost', () => {
    const fractions = [1, 0.7, 0.5, 0.3, 0.1];
    const perNephron = fractions.map((f) => singleNephronGFR(withInput({ nephronFraction: f })));
    for (let i = 1; i < perNephron.length; i++) {
      expect(perNephron[i]).toBeGreaterThan(perNephron[i - 1]);
    }
  });
});

/**
 * The tubule's volume profile is a fixed anatomical shape rebased in log space so
 * its endpoint always equals the sim's live reabsorption. These pin both halves:
 * the shape at rest, and the endpoint under any hydration.
 */
describe('tubule volume profile', () => {
  it('reproduces the textbook remaining fractions at rest', () => {
    expect(remainingAt(rest, 'bowman')).toBeCloseTo(1, 3);
    expect(remainingAt(rest, 'proximal')).toBeCloseTo(0.35, 2);
    expect(remainingAt(rest, 'descending')).toBeCloseTo(0.2, 2);
    expect(remainingAt(rest, 'distal')).toBeCloseTo(0.15, 2);
  });

  it('the loop reabsorbs no VOLUME — the ascending limb is water-impermeable', () => {
    for (const s of [rest, withInput({ hydration: -1 }), withInput({ hydration: 1 })]) {
      expect(remainingAt(s, 'loopBend')).toBeCloseTo(remainingAt(s, 'descending'), 6);
      expect(remainingAt(s, 'ascending')).toBeCloseTo(remainingAt(s, 'descending'), 6);
    }
  });

  it('the profile always ends on the sim\'s own urine fraction', () => {
    for (const h of [-1, -0.5, 0, 0.5, 1]) {
      const s = withInput({ hydration: h });
      expect(remainingAt(s, 'collecting')).toBeCloseTo(s.urineFlow / s.gfr, 6);
    }
  });

  it('hydration moves the collecting duct\'s share, not the proximal tubule\'s', () => {
    const dry = withInput({ hydration: -1 });
    const wet = withInput({ hydration: 1 });
    // the proximal tubule is a fixed 65% either way…
    expect(remainingAt(dry, 'proximal')).toBeCloseTo(remainingAt(wet, 'proximal'), 2);
    // …while what survives the duct differs by an order of magnitude
    expect(remainingAt(wet, 'collecting')).toBeGreaterThan(remainingAt(dry, 'collecting') * 5);
  });

  it('is monotonically non-increasing down the tubule', () => {
    const order = ['bowman', 'proximal', 'descending', 'loopBend', 'ascending', 'distal', 'collecting'] as const;
    for (const s of [rest, withInput({ hydration: 1 }), withInput({ nephronFraction: 0.2 })]) {
      for (let i = 1; i < order.length; i++) {
        expect(remainingAt(s, order[i])).toBeLessThanOrEqual(remainingAt(s, order[i - 1]) + 1e-9);
      }
    }
  });
});

describe('nephron flow graph', () => {
  it('every route target is a real segment (or REMOVE)', () => {
    const ids = Object.keys(NEPHRON_GRAPH.segments);
    for (const id of ids) {
      // sweep the RNG so both branches of every probabilistic split are taken
      for (const r of [0, 0.5, 0.999]) {
        const next = NEPHRON_GRAPH.route(id, rest, () => r);
        if (next !== 'REMOVE') expect(ids).toContain(next);
      }
    }
  });

  it('spawns somewhere real, and every segment has positive length', () => {
    expect(NEPHRON_GRAPH.segments[NEPHRON_GRAPH.spawn]).toBeDefined();
    for (const seg of NEPHRON_GRAPH.list) expect(seg.path.length).toBeGreaterThan(0);
  });

  it('never divides by zero when the kidney is barely filtering', () => {
    const s = withInput({ targetMAP: 60, afferentTone: 1, nephronFraction: 0.1 });
    for (const seg of NEPHRON_GRAPH.list) {
      expect(Number.isFinite(seg.flow(s))).toBe(true);
      expect(seg.refFlow).toBeGreaterThan(0);
    }
    expect(Number.isFinite(singleNephronGFR(s))).toBe(true);
  });
});
