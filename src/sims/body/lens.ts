/**
 * The nephron magnifier — a scale break, drawn the way an anatomy plate draws one.
 *
 * A nephron is ~50 mm long and there are a million per kidney. You cannot put one
 * truthfully in the same coordinate space as a torso, so the lens does what a
 * textbook does: dims the body, marks the spot on the kidney, and opens a framed
 * panel showing that spot at ~10⁵×.
 *
 * It adds NO physiology. Every value on the panel is already computed by
 * model.ts every frame and, until now, had nowhere to be shown — most of all
 * `netFiltrationPressure`, the number the entire filtration chain turns on.
 *
 * The panel lives inside the scene's `world` container rather than in the DOM, so
 * it inherits the existing fit-to-stage scaling and stays composed at any size.
 */

import {
  Container, Graphics, Text, TextStyle, type Renderer, type TextStyleFontWeight,
} from 'pixi.js';
import { SCENE } from './anatomy';
import {
  GLOM, CAPSULE_R, MEDULLA_Y, NEPHRON, NEPHRON_GRAPH, NEPHRON_SEGMENT_LIST,
  remainingAt, singleNephronGFR, workingNephrons,
} from './nephron';
import { ParticleField } from '../../engine/particles';
import { LUMEN, PALETTE } from './palette';
import * as C from './constants';
import { REST_STATE, type State } from './model';

/**
 * Panel rectangle in SCENE space. Sits left of the kidney and clear of it, and
 * is deliberately wide enough to cover the specimen beaker — a column of stray
 * graduation numbers peeking out beside the panel reads as part of it.
 *
 * w/h must stay in NEPHRON's 520×720 ratio, or the mask crops the drawing.
 */
const FRAME = { x: 34, y: 46, w: 546, h: 756, r: 14 };

/** The spot on the kidney the panel is magnifying. */
const SOURCE = { x: 655, y: 470, r: 34 };

const INNER_SCALE = FRAME.w / NEPHRON.width; // 480 / 520

const LENS_PARTICLES = 900;
/** Grains are authored for body scale; the lens draws much larger vessels. */
const GRAIN_SCALE = 1.6;

const INK_2 = 0x6f6478;

// ── type ─────────────────────────────────────────────────────────────────────
type Weight = TextStyleFontWeight;

const sans = (size: number, weight: Weight, fill: number) => new TextStyle({
  fontFamily: 'IBM Plex Sans, system-ui, sans-serif', fontSize: size, fontWeight: weight, fill,
});
const mono = (size: number, weight: Weight, fill: number, letterSpacing = 0) => new TextStyle({
  fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
  fontSize: size, fontWeight: weight, fill, letterSpacing,
});

const LABEL = sans(11, '700', PALETTE.ink);
const KICKER = mono(8.5, '700', INK_2, 0.9);
const TINY = mono(9, '600', INK_2);
const BIG = mono(23, '900', PALETTE.filtrate);
const TITLE = sans(15, '800', PALETTE.ink);

// ── static labels ────────────────────────────────────────────────────────────
interface LabelDef { text: string; at: { x: number; y: number }; to: { x: number; y: number } }

const LABELS: LabelDef[] = [
  { text: 'Afferent', at: { x: 100, y: 102 }, to: { x: 20, y: 60 } },
  { text: 'Efferent', at: { x: 206, y: 122 }, to: { x: 250, y: 78 } },
  { text: 'Glomerulus', at: { x: 152, y: 122 }, to: { x: 18, y: 168 } },
  { text: "Bowman's capsule", at: { x: 150, y: 166 }, to: { x: 18, y: 206 } },
  { text: 'Proximal tubule', at: { x: 200, y: 228 }, to: { x: 18, y: 262 } },
  { text: 'Descending', at: { x: 229, y: 414 }, to: { x: 94, y: 470 } },
  { text: 'Loop of Henle', at: { x: 266, y: 518 }, to: { x: 88, y: 570 } },
  { text: 'Ascending', at: { x: 302, y: 470 }, to: { x: 316, y: 548 } },
  { text: 'Distal tubule', at: { x: 350, y: 204 }, to: { x: 402, y: 188 } },
  { text: 'Collecting duct', at: { x: 384, y: 492 }, to: { x: 402, y: 508 } },
  { text: 'Peritubular capillary', at: { x: 172, y: 496 }, to: { x: 214, y: 648 } },
];

/** The volume ladder in the right margin: how much filtrate is left, station by station. */
const LADDER: { key: Parameters<typeof remainingAt>[1] | 'urine'; label: string }[] = [
  { key: 'proximal', label: 'proximal' },
  { key: 'descending', label: 'descending' },
  { key: 'ascending', label: 'loop' },
  { key: 'distal', label: 'distal' },
  { key: 'urine', label: 'URINE' },
];
const LADDER_X = 400;
const LADDER_TOP = 306;
const LADDER_ROW = 26;

/** The four Starling terms, in the box top-right. */
const STARLING = { x: 330, y: 44, w: 180, h: 124 };
const BAR_MAX_MMHG = 70;

export class NephronLens {
  readonly container = new Container();

  private panel = new Container();
  private inner = new Container();
  private field: ParticleField<State>;

  private bars = new Graphics();
  private starlingValues: Text[] = [];
  private ladderValues: Text[] = [];
  private ladderBars = new Graphics();
  private snGfr: Text;
  private snRatio: Text;
  private snCount: Text;
  private ductNote: Text;

  private open = false;
  private reveal = 0;
  private reduceMotion: boolean;

  /** Set by Scene; fired when the scrim or the × is tapped. */
  onRequestClose?: () => void;

  constructor(renderer: Renderer, reduceMotion = false) {
    this.reduceMotion = reduceMotion;

    // ── scrim: dims the body, and swallows taps to close ──
    // Drawn well outside the design space: `world` is fitted to the stage's
    // smaller dimension, so on a wide stage the visible area runs far past
    // SCENE's bounds and a scrim sized to SCENE alone leaves bright margins.
    const scrim = new Graphics()
      .rect(-2 * SCENE.width, -2 * SCENE.height, 5 * SCENE.width, 5 * SCENE.height)
      .fill({ color: PALETTE.ink, alpha: 0.58 });
    scrim.eventMode = 'static';
    scrim.cursor = 'pointer';
    scrim.on('pointertap', () => this.onRequestClose?.());
    this.container.addChild(scrim);

    // ── the zoom callout: ring on the kidney + cone to the panel ──
    const callout = new Graphics();
    drawCallout(callout);
    this.container.addChild(callout);

    // ── the panel ──
    const frame = new Graphics();
    drawFrame(frame);
    this.panel.addChild(frame);

    // Nothing inside the panel may spill past its rounded edge.
    const mask = new Graphics()
      .roundRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h, FRAME.r)
      .fill({ color: 0xffffff });
    this.panel.addChild(mask);
    this.inner.mask = mask;

    this.inner.position.set(FRAME.x, FRAME.y);
    this.inner.scale.set(INNER_SCALE);
    this.panel.addChild(this.inner);
    this.container.addChild(this.panel);

    // ── inner content, bottom layer up ──
    const bands = new Graphics();
    drawBands(bands);

    const ground = new Graphics();
    drawTubules(ground);

    const capsule = new Graphics();
    drawGlomerulus(capsule);

    this.field = new ParticleField(renderer, LENS_PARTICLES, NEPHRON_GRAPH, REST_STATE, GRAIN_SCALE);

    const overlay = new Graphics(); // capsule outline + duct outlet, over the grains
    drawGlomerulusOver(overlay);

    this.inner.addChild(bands, ground, capsule, this.field.container, overlay);

    // ── static furniture ──
    this.inner.addChild(buildHeader(), buildLabels(), buildBandLabels());

    const starlingBox = new Graphics();
    drawPanelBox(starlingBox, STARLING.x, STARLING.y, STARLING.w, STARLING.h);
    this.inner.addChild(starlingBox);
    this.inner.addChild(this.bars);
    this.inner.addChild(...buildStarlingLabels(this.starlingValues));

    this.inner.addChild(this.ladderBars);
    this.inner.addChild(...buildLadder(this.ladderValues));

    // ── the CKD readout ──
    const gfrBox = new Graphics();
    drawPanelBox(gfrBox, 20, 592, 190, 98);
    this.inner.addChild(gfrBox);
    const gfrKicker = new Text({ text: 'SINGLE-NEPHRON GFR', style: KICKER });
    gfrKicker.position.set(32, 604);
    this.snGfr = new Text({ text: '', style: BIG });
    this.snGfr.position.set(32, 620);
    this.snRatio = new Text({ text: '', style: mono(10, '800', PALETTE.arterial) });
    this.snRatio.position.set(32, 652);
    this.snCount = new Text({ text: '', style: TINY });
    this.snCount.position.set(32, 668);
    this.inner.addChild(gfrKicker, this.snGfr, this.snRatio, this.snCount);

    this.ductNote = new Text({ text: '', style: mono(9.5, '700', PALETTE.urineConc) });
    this.ductNote.anchor.set(0, 0.5);
    this.ductNote.position.set(402, 536);
    this.inner.addChild(this.ductNote);

    // ── close affordance ──
    const close = buildClose();
    close.on('pointertap', () => this.onRequestClose?.());
    this.inner.addChild(close);

    this.container.visible = false;
    this.container.alpha = 0;
    this.update(0, REST_STATE);
  }

  setOpen(open: boolean) {
    this.open = open;
  }

  update(dt: number, state: State) {
    // reveal ramp — also gates the work, so a closed lens costs one comparison
    const target = this.open ? 1 : 0;
    if (this.reduceMotion || dt === 0) {
      this.reveal = target;
    } else {
      this.reveal += (target - this.reveal) * Math.min(1, dt / 0.12);
      if (Math.abs(target - this.reveal) < 0.002) this.reveal = target;
    }
    this.container.visible = this.reveal > 0.002;
    if (!this.container.visible) return;
    this.container.alpha = this.reveal;
    this.panel.y = (1 - this.reveal) * 14;

    if (this.open) this.field.update(dt, state);

    this.drawStarling(state);
    this.drawLadder(state);

    const sn = singleNephronGFR(state);
    const restSn = singleNephronGFR(REST_STATE);
    this.snGfr.text = `${sn.toFixed(0)} nL/min`;
    const ratio = sn / restSn;
    this.snRatio.text = `${ratio.toFixed(2)}× normal per nephron`;
    this.snRatio.style.fill = ratio > 1.05 ? PALETTE.arterial : INK_2;
    this.snCount.text = `${fmtCount(workingNephrons(state))} nephrons working`;

    this.ductNote.text = `${state.urineFlow.toFixed(1)} mL/min out`;
  }

  /** The Starling forces, as four live bars. Out minus in equals the net. */
  private drawStarling(s: State) {
    const oncotic = (C.PI_A as number) + C.PI_GAIN * s.filtrationFraction;
    const rows: [number, number][] = [
      [s.pGC, PALETTE.arterial],
      [C.P_BOWMAN as number, INK_2],
      [oncotic, PALETTE.venous],
      [Math.max(0, s.netFiltrationPressure), PALETTE.filtrate],
    ];
    const x = STARLING.x + 44;
    const w = 86;
    this.bars.clear();
    rows.forEach(([v, color], i) => {
      const y = STARLING.y + 34 + i * 18 + (i === 3 ? 8 : 0);
      this.bars.roundRect(x, y, w, 7, 3.5).fill({ color: 0x000000, alpha: 0.06 });
      const len = Math.max(1.5, (Math.min(v, BAR_MAX_MMHG) / BAR_MAX_MMHG) * w);
      this.bars.roundRect(x, y, len, 7, 3.5).fill({ color, alpha: i === 3 ? 1 : 0.85 });
      this.starlingValues[i].text = v.toFixed(0);
    });
    // rule above the net row
    const ruleY = STARLING.y + 34 + 3 * 18 + 1;
    this.bars.moveTo(STARLING.x + 14, ruleY).lineTo(STARLING.x + STARLING.w - 14, ruleY)
      .stroke({ color: PALETTE.ink, width: 1, alpha: 0.22 });
  }

  /** How much filtered volume is still in the lumen, station by station. */
  private drawLadder(s: State) {
    this.ladderBars.clear();
    LADDER.forEach((row, i) => {
      const frac = row.key === 'urine'
        ? (s.gfr > 0 ? s.urineFlow / s.gfr : 0)
        : remainingAt(s, row.key);
      const y = LADDER_TOP + i * LADDER_ROW + 12;
      const w = 84;
      this.ladderBars.roundRect(LADDER_X, y, w, 6, 3).fill({ color: 0x000000, alpha: 0.06 });
      // √ scale: 0.8% would be a single invisible pixel on a linear axis
      const len = Math.max(1.5, Math.sqrt(clamp01(frac)) * w);
      const isUrine = row.key === 'urine';
      this.ladderBars.roundRect(LADDER_X, y, len, 6, 3)
        .fill({ color: isUrine ? PALETTE.urineConc : PALETTE.filtrate, alpha: isUrine ? 1 : 0.8 });
      this.ladderValues[i].text = fmtPct(frac);
    });
  }

  destroy() {
    this.field.destroy();
    this.container.destroy({ children: true });
  }
}

// ── drawing helpers ──────────────────────────────────────────────────────────

function drawCallout(g: Graphics) {
  const right = FRAME.x + FRAME.w;
  // cone from the panel's right edge to the magnified spot
  for (const [fy, ty] of [[FRAME.y + 6, SOURCE.y - SOURCE.r], [FRAME.y + FRAME.h - 6, SOURCE.y + SOURCE.r]]) {
    g.moveTo(right, fy).lineTo(SOURCE.x - SOURCE.r * 0.6, ty)
      .stroke({ color: 0xffffff, width: 2.5, alpha: 0.5 });
  }
  g.circle(SOURCE.x, SOURCE.y, SOURCE.r).fill({ color: 0xffffff, alpha: 0.14 });
  g.circle(SOURCE.x, SOURCE.y, SOURCE.r).stroke({ color: 0xffffff, width: 2.5, alpha: 0.85 });
  g.circle(SOURCE.x, SOURCE.y, SOURCE.r + 6).stroke({ color: 0xffffff, width: 1, alpha: 0.35 });
}

function drawFrame(g: Graphics) {
  g.roundRect(FRAME.x + 3, FRAME.y + 6, FRAME.w, FRAME.h, FRAME.r)
    .fill({ color: 0x000000, alpha: 0.22 });
  g.roundRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h, FRAME.r)
    .fill({ color: PALETTE.paper, alpha: 1 });
  g.roundRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h, FRAME.r)
    .stroke({ color: PALETTE.ink, width: 2, alpha: 0.55 });
}

/** Cortex pale, medulla a shade deeper — the loop's whole point is dipping into it. */
function drawBands(g: Graphics) {
  g.rect(0, 0, NEPHRON.width, MEDULLA_Y).fill({ color: 0xfdf8f9, alpha: 1 });
  g.rect(0, MEDULLA_Y, NEPHRON.width, NEPHRON.height - MEDULLA_Y)
    .fill({ color: 0xf6eaee, alpha: 1 });
  dashed(g, 0, MEDULLA_Y, NEPHRON.width, 7, 6, PALETTE.tissueEdge, 0.5);
}

function drawTubules(g: Graphics) {
  for (const seg of NEPHRON_SEGMENT_LIST) {
    const w = 6 * seg.width + 5;
    strokePath(g, seg, w + 3, PALETTE.tissueEdge, 0.3); // casing
    strokePath(g, seg, w, NEPHRON_GRAPH.styles[seg.kind].lumen, 1); // lumen
  }
}

function strokePath(g: Graphics, seg: (typeof NEPHRON_SEGMENT_LIST)[number], width: number, color: number, alpha: number) {
  const pts = seg.path.pts;
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.stroke({ color, width, cap: 'round', join: 'round', alpha });
}

/** Bowman's space under the grains… */
function drawGlomerulus(g: Graphics) {
  g.circle(GLOM.x, GLOM.y, CAPSULE_R).fill({ color: LUMEN.filtrate, alpha: 0.85 });
  // the tuft: one continuous capillary looping on itself, which is what it is
  const N = 260;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = t * Math.PI * 6;
    const r = GLOM.r * (0.34 + 0.62 * Math.abs(Math.sin(t * Math.PI * 2.5)));
    const x = GLOM.x + Math.cos(a) * r;
    const y = GLOM.y + Math.sin(a) * r * 0.88;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke({ color: PALETTE.arterial, width: 5, cap: 'round', join: 'round', alpha: 0.9 });
}

/** …and the capsule outline over them, so the boundary stays crisp. */
function drawGlomerulusOver(g: Graphics) {
  g.circle(GLOM.x, GLOM.y, CAPSULE_R).stroke({ color: PALETTE.ink, width: 2, alpha: 0.5 });
}

function drawPanelBox(g: Graphics, x: number, y: number, w: number, h: number) {
  g.roundRect(x, y, w, h, 8).fill({ color: 0xffffff, alpha: 0.97 });
  g.roundRect(x, y, w, h, 8).stroke({ color: PALETTE.ink, width: 1.2, alpha: 0.25 });
}

function dashed(g: Graphics, x: number, y: number, w: number, dash: number, gap: number, color: number, alpha: number) {
  for (let i = x; i < x + w; i += dash + gap) {
    g.moveTo(i, y).lineTo(Math.min(i + dash, x + w), y);
  }
  g.stroke({ color, width: 1.4, alpha });
}

// ── furniture builders ───────────────────────────────────────────────────────

function buildHeader(): Container {
  const c = new Container();
  const title = new Text({ text: 'One nephron', style: TITLE });
  title.position.set(20, 18);
  const sub = new Text({ text: 'of ~1,000,000 in each kidney · shown ~10⁵×', style: TINY });
  sub.position.set(20, 38);
  c.addChild(title, sub);
  return c;
}

function buildBandLabels(): Container {
  const c = new Container();
  const cortex = new Text({ text: 'CORTEX', style: KICKER });
  cortex.anchor.set(0, 1);
  cortex.position.set(20, MEDULLA_Y - 5);
  const medulla = new Text({ text: 'MEDULLA', style: KICKER });
  medulla.anchor.set(0, 0);
  medulla.position.set(20, MEDULLA_Y + 5);
  c.addChild(cortex, medulla);
  return c;
}

/** Same plate-and-leader device as the body scene: the ground here is just as busy. */
function buildLabels(): Container {
  const c = new Container();
  const leaders = new Graphics();
  const plates = new Graphics();
  c.addChild(leaders, plates);

  for (const d of LABELS) {
    const t = new Text({ text: d.text, style: LABEL });
    t.anchor.set(0, 0.5);
    t.position.set(d.to.x, d.to.y);
    const r = {
      x: t.x - 6, y: t.y - t.height / 2 - 3,
      w: t.width + 12, h: t.height + 6,
    };
    plates.roundRect(r.x, r.y, r.w, r.h, 4).fill({ color: 0xffffff, alpha: 0.97 });
    plates.roundRect(r.x, r.y, r.w, r.h, 4).stroke({ color: PALETTE.ink, width: 1, alpha: 0.22 });

    // leader from the plate edge to the structure
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const dx = d.at.x - cx, dy = d.at.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    const s = Math.min(
      dx === 0 ? Infinity : (r.w / 2) / Math.abs(dx),
      dy === 0 ? Infinity : (r.h / 2) / Math.abs(dy),
    ) + 2 / len;
    const fx = cx + dx * s, fy = cy + dy * s;
    leaders.moveTo(fx, fy).lineTo(d.at.x, d.at.y)
      .stroke({ color: 0xffffff, width: 3.6, alpha: 0.9, cap: 'round' });
    leaders.moveTo(fx, fy).lineTo(d.at.x, d.at.y)
      .stroke({ color: PALETTE.ink, width: 1.4, alpha: 0.8, cap: 'round' });
    leaders.circle(d.at.x, d.at.y, 2.6).fill({ color: PALETTE.ink, alpha: 0.9 });

    c.addChild(t);
  }
  return c;
}

function buildStarlingLabels(out: Text[]): Text[] {
  const rows = [
    ['P GC', 'pushes out'],
    ['P BS', 'pushes back'],
    ['π', 'pulls back'],
    ['NFP', 'net'],
  ];
  const nodes: Text[] = [];
  const head = new Text({ text: 'FILTRATION PRESSURE  mmHg', style: KICKER });
  head.position.set(STARLING.x + 14, STARLING.y + 12);
  nodes.push(head);

  rows.forEach(([name], i) => {
    const y = STARLING.y + 34 + i * 18 + (i === 3 ? 8 : 0);
    const isNet = i === 3;
    const label = new Text({
      text: name,
      style: mono(9.5, isNet ? '900' : '700', isNet ? PALETTE.ink : INK_2),
    });
    label.anchor.set(0, 0.5);
    label.position.set(STARLING.x + 14, y + 3.5);
    const val = new Text({ text: '', style: mono(10.5, isNet ? '900' : '700', PALETTE.ink) });
    val.anchor.set(1, 0.5);
    val.position.set(STARLING.x + STARLING.w - 12, y + 3.5);
    out.push(val);
    nodes.push(label, val);
  });
  return nodes;
}

function buildLadder(out: Text[]): Text[] {
  const nodes: Text[] = [];
  const head = new Text({ text: 'FILTRATE LEFT', style: KICKER });
  head.position.set(LADDER_X, LADDER_TOP - 12);
  nodes.push(head);

  LADDER.forEach((row, i) => {
    const y = LADDER_TOP + i * LADDER_ROW;
    const isUrine = row.key === 'urine';
    const name = new Text({
      text: row.label,
      style: mono(8.5, isUrine ? '900' : '600', isUrine ? PALETTE.urineConc : INK_2),
    });
    name.position.set(LADDER_X, y);
    const val = new Text({
      text: '',
      style: mono(9, isUrine ? '900' : '700', isUrine ? PALETTE.urineConc : PALETTE.ink),
    });
    val.anchor.set(1, 0);
    val.position.set(LADDER_X + 84, y);
    out.push(val);
    nodes.push(name, val);
  });
  return nodes;
}

function buildClose(): Container {
  const c = new Container();
  const g = new Graphics();
  g.circle(0, 0, 12).fill({ color: 0xffffff, alpha: 1 });
  g.circle(0, 0, 12).stroke({ color: PALETTE.ink, width: 1.2, alpha: 0.35 });
  g.moveTo(-4, -4).lineTo(4, 4).moveTo(4, -4).lineTo(-4, 4)
    .stroke({ color: PALETTE.ink, width: 1.8, alpha: 0.75, cap: 'round' });
  c.addChild(g);
  c.position.set(492, 24);
  c.eventMode = 'static';
  c.cursor = 'pointer';
  c.hitArea = { contains: (x: number, y: number) => x * x + y * y <= 196 };
  return c;
}

// ── formatting ───────────────────────────────────────────────────────────────
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

function fmtPct(frac: number): string {
  const pct = frac * 100;
  if (pct >= 10) return `${pct.toFixed(0)}%`;
  if (pct >= 1) return `${pct.toFixed(1)}%`;
  return `${pct.toFixed(2)}%`;
}

function fmtCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}
