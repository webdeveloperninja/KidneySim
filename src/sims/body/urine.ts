/**
 * The excretory path, made unmistakable: collecting duct → ureter → bladder.
 *
 * Everything upstream of here is blood, and it all looks like blood. This layer
 * exists so the ONE thing the kidney actually produces reads instantly:
 *
 *   • the duct is drawn as a lit amber pipe (halo + white casing + tinted core)
 *     so it separates from the body art instead of vanishing into it
 *   • chevrons march down it, kidney → bladder, at a speed set by urine flow —
 *     that is the direction cue, and it is honest: speed ∝ state.urineFlow
 *   • a peristaltic bolus runs the pipe, as a real ureter does, so the path is
 *     legible even at rest when only a trickle of particles is in it
 *   • the bladder fills. Level, colour and rate all come from the sim; at
 *     capacity it voids and starts again.
 *
 * Bladder volume lives HERE, not in sim/model.ts — the model is pure and
 * golden-tested, and a filling reservoir is a rendering flourish, not physiology
 * the rest of the chain depends on.
 */

import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { SEGMENTS, OUTLINES } from './anatomy';
import { Path, type Pt } from '../../engine/paths';
import { PALETTE, mix, urineTint } from './palette';
import { CAPACITY_ML, Reservoir, START_ML } from './reservoir';
import type { State } from './model';

/**
 * The concentration ramp is honest but dark at its top end (deep amber reads
 * brown), and a brown pipe disappears against the body art. The lumen is drawn
 * as a LIT tube: the same tint pulled toward a straw highlight. It still tracks
 * concentration — dry runs darker, water-loaded runs paler — just in the yellow
 * family the eye expects.
 */
const HIGHLIGHT = 0xffe9a8;
const litLumen = (tint: number) => mix(tint, HIGHLIGHT, 0.45);

const CHEVRON_SPACING = 27;
const BOLUS_LENGTH = 58;
/** px/s the chevrons march at resting urine flow. */
const MARCH_BASE = 34;

export class UrinePath {
  /** Duct body — belongs under the particle field so grains ride inside it. */
  readonly under = new Container();
  /** Flow cues, bladder liquid and gauge — above the particles. */
  readonly over = new Container();

  /** The bladder itself — pure arithmetic, tested in reservoir.test.ts. */
  readonly bladder = new Reservoir(START_ML);

  private path: Path;
  private core = new Graphics(); // lumen, re-tinted per frame
  private fx = new Graphics(); // chevrons + bolus, redrawn per frame
  private liquid = new Graphics(); // bladder contents, redrawn per frame
  private stream = new Graphics(); // void stub, redrawn per frame
  private gauge = new Graphics();
  private gaugeText: Text;
  private bounds: { left: number; right: number; top: number; bottom: number };

  private chevronPhase = 0;
  private bolus = -BOLUS_LENGTH;
  private wobble = 0;
  private originPulse = 0;
  private entryPulse = 0;

  constructor() {
    // one continuous centreline from inside the kidney to inside the bladder
    this.path = new Path([...SEGMENTS.collecting.path.pts, ...SEGMENTS.ureter.path.pts]);
    this.bounds = boundsOf(OUTLINES.bladder.pts);

    const duct = new Graphics();
    drawDuct(duct, this.path);
    strokePath(this.core, this.path.pts, 0xffffff, 11, 1);
    const sheen = new Graphics(); // specular line, so the duct reads as a tube
    strokePath(sheen, this.path.pts, 0xffffff, 3.4, 0.34);
    this.under.addChild(duct, this.core, sheen);

    const rim = new Graphics();
    outline(rim, OUTLINES.bladder.pts);
    rim.stroke({ color: PALETTE.urineMid, width: 2.6, alpha: 0.6 });

    // the liquid is clipped to the bladder wall, so the level can be a plain
    // wavy polygon instead of a shape that has to follow the organ outline
    const mask = new Graphics();
    outline(mask, OUTLINES.bladder.pts);
    mask.fill({ color: 0xffffff });
    this.liquid.mask = mask;

    this.gaugeText = new Text({
      text: '',
      style: new TextStyle({
        fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
        fontSize: 12,
        fontWeight: '800',
        fill: PALETTE.ink,
        letterSpacing: 0.4,
      }),
    });
    this.gaugeText.anchor.set(0.5);
    this.gaugeText.position.set(GAUGE.x, GAUGE.y + GAUGE.h / 2);

    this.over.addChild(this.stream, mask, this.liquid, rim, this.fx, this.gauge, this.gaugeText);
  }

  update(dt: number, state: State) {
    const tint = urineTint(state.urineConcentration);
    this.core.tint = litLumen(tint);

    // flow relative to the resting 1 mL/min — drives every rate in this layer
    const rel = clamp(state.urineFlow / 1.0, 0.2, 8);
    this.chevronPhase = (this.chevronPhase + MARCH_BASE * Math.sqrt(rel) * dt) % CHEVRON_SPACING;
    this.wobble += dt * 2.4;

    // peristaltic bolus: kidney → bladder, wrapping
    this.bolus += (this.path.length / 2.6) * Math.sqrt(rel) * dt;
    if (this.bolus - BOLUS_LENGTH > this.path.length) {
      this.bolus = -BOLUS_LENGTH;
      this.originPulse = 1;
      this.entryPulse = 1;
    }
    this.originPulse = Math.max(0, this.originPulse - dt * 1.6);
    this.entryPulse = Math.max(0, this.entryPulse - dt * 1.6);

    this.bladder.step(dt, state.urineFlow);
    this.drawFlow(tint);
    // the bladder wall is pale cream, so its contents are lifted much less than
    // the duct is — the level needs to read against the empty volume above it
    this.drawLiquid(mix(tint, HIGHLIGHT, 0.16));
    this.drawGauge();
  }

  private drawFlow(tint: number) {
    const g = this.fx;
    g.clear();

    // marching chevrons — the direction cue
    for (let s = this.chevronPhase; s < this.path.length; s += CHEVRON_SPACING) {
      const p = this.path.at(s);
      // fade the ones sitting inside the kidney and inside the bladder
      const edge = Math.min(s, this.path.length - s);
      const a = 0.85 * clamp(edge / 26, 0, 1);
      if (a <= 0.01) continue;
      chevron(g, p.x, p.y, p.angle, 6.4, 0xffffff, a);
    }

    // peristaltic bolus
    const head = clamp(this.bolus + BOLUS_LENGTH, 0, this.path.length);
    const tail = clamp(this.bolus, 0, this.path.length);
    if (head - tail > 4) {
      strokePath(g, this.sample(tail, head), HIGHLIGHT, 20, 0.42);
      const midA = tail + (head - tail) * 0.28;
      const midB = tail + (head - tail) * 0.9;
      strokePath(g, this.sample(midA, midB), 0xfffbe8, 10.5, 0.9);
      const h = this.path.at(head);
      g.circle(h.x, h.y, 6).fill({ color: 0xffffff, alpha: 0.9 });
    }

    // "made here" ripple at the renal pelvis, and the arrival ripple at the bladder
    ripple(g, this.path.at(0), this.originPulse, tint);
    ripple(g, this.path.at(this.path.length), this.entryPulse, tint);
  }

  /** Points along the centreline between two arc lengths. */
  private sample(a: number, b: number): Pt[] {
    const out: Pt[] = [];
    const steps = Math.max(2, Math.ceil((b - a) / 5));
    for (let i = 0; i <= steps; i++) out.push(this.path.at(a + ((b - a) * i) / steps));
    return out;
  }

  private drawLiquid(tint: number) {
    const g = this.liquid;
    g.clear();
    const { left, right, top, bottom } = this.bounds;
    const level = this.bladder.level;

    if (level > 0.004) {
      const surface = bottom - (bottom - top) * level;
      const wave = (x: number) => surface + Math.sin(this.wobble + x * 0.09) * 1.8;
      g.moveTo(left, bottom);
      for (let x = left; x <= right; x += 4) g.lineTo(x, wave(x));
      g.lineTo(right, bottom);
      g.closePath();
      g.fill({ color: tint, alpha: 0.92 });

      g.moveTo(left, wave(left));
      for (let x = left; x <= right; x += 4) g.lineTo(x, wave(x));
      g.stroke({ color: 0xfff4d2, width: 2, alpha: 0.9 });
    }

    // void stub: a short jet at the bladder neck while it empties
    this.stream.clear();
    if (this.bladder.voiding) {
      const a = level; // the jet fades as the reservoir empties
      const x = (left + right) / 2;
      this.stream
        .moveTo(x, bottom - 2)
        .lineTo(x, bottom + 30)
        .stroke({ color: tint, width: 6, alpha: 0.55 * a, cap: 'round' });
      this.stream.circle(x, bottom + 34 + (1 - a) * 8, 3.4).fill({ color: tint, alpha: 0.5 * a });
    }
  }

  private drawGauge() {
    const g = this.gauge;
    g.clear();
    const level = this.bladder.level;
    const voiding = this.bladder.voiding;

    g.roundRect(GAUGE.x - GAUGE.w / 2, GAUGE.y, GAUGE.w, GAUGE.h, GAUGE.h / 2)
      .fill({ color: 0xffffff, alpha: 0.98 });
    if (level > 0.005) {
      g.roundRect(GAUGE.x - GAUGE.w / 2, GAUGE.y, GAUGE.w * level, GAUGE.h, GAUGE.h / 2)
        .fill({ color: PALETTE.urineDilute, alpha: voiding ? 0.55 : 0.85 });
    }
    g.roundRect(GAUGE.x - GAUGE.w / 2, GAUGE.y, GAUGE.w, GAUGE.h, GAUGE.h / 2)
      .stroke({ color: PALETTE.urineMid, width: 1.6, alpha: 0.75 });

    this.gaugeText.text = voiding
      ? 'VOIDING'
      : `BLADDER  ${Math.round(this.bladder.volumeMl)} / ${CAPACITY_ML} mL`;
  }

  destroy() {
    this.under.destroy({ children: true });
    this.over.destroy({ children: true });
  }
}

const GAUGE = { x: 520, w: 214, y: 790, h: 16 };

// ── drawing helpers ──────────────────────────────────────────────────────────
function drawDuct(g: Graphics, path: Path) {
  strokePath(g, path.pts, PALETTE.urineMid, 26, 0.12); // glow
  strokePath(g, path.pts, 0xffffff, 15, 0.95); // casing, so it clears the body art
  strokePath(g, path.pts, PALETTE.urineConc, 13.5, 0.45); // wall
}

function strokePath(g: Graphics, pts: Pt[], color: number, width: number, alpha: number) {
  if (pts.length < 2) return;
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.stroke({ color, width, cap: 'round', join: 'round', alpha });
}

function outline(g: Graphics, pts: Pt[]) {
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.closePath();
}

/** A ">" pointing along `angle`, apex at (x, y). */
function chevron(g: Graphics, x: number, y: number, angle: number, size: number, color: number, alpha: number) {
  const spread = 0.72;
  g.moveTo(x + Math.cos(angle + Math.PI - spread) * size, y + Math.sin(angle + Math.PI - spread) * size)
    .lineTo(x, y)
    .lineTo(x + Math.cos(angle + Math.PI + spread) * size, y + Math.sin(angle + Math.PI + spread) * size)
    .stroke({ color, width: 2.6, alpha, cap: 'round', join: 'round' });
}

function ripple(g: Graphics, at: Pt, t: number, color: number) {
  if (t <= 0.01) return;
  g.circle(at.x, at.y, 8 + (1 - t) * 20).stroke({ color, width: 3 * t, alpha: 0.7 * t });
}

function boundsOf(pts: Pt[]) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const p of pts) {
    if (p.x < left) left = p.x;
    if (p.x > right) right = p.x;
    if (p.y < top) top = p.y;
    if (p.y > bottom) bottom = p.y;
  }
  return { left, right, top, bottom };
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
