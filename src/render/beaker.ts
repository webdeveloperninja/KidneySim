/**
 * The specimen cylinder standing beside the figure.
 *
 * The scene already shows urine as a RATE — flow down the ureter, mL/min on a
 * pill. This shows it as an AMOUNT: a graduated vessel that fills while the user
 * has collection running, with the mark it has reached readable off the glass.
 *
 * It is deliberately not plumbed to the bladder. A tube across the frame would
 * cross the whole lower body and fight the anatomy for attention; the cylinder
 * reads as a lab vessel catching output, and drops falling in at the rim carry
 * the connection without a line.
 *
 * Geometry sits in the empty left column of the design space, clear of the
 * "Vena cava" and "Renal vein" label plates that reach to x≈240.
 */

import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { PALETTE, mix, urineTint } from './palette';
import { BEAKER_CAPACITY_ML, realTimeLabel, type Collector } from './reservoir';

const GLASS = { cx: 148, top: 254, bottom: 752, w: 114 };
const WALL = 6;
const MAJOR_ML = 100; // labelled graduations
const MINOR_ML = 25;

const INNER = {
  left: GLASS.cx - GLASS.w / 2 + WALL,
  right: GLASS.cx + GLASS.w / 2 - WALL,
  top: GLASS.top + WALL,
  bottom: GLASS.bottom - WALL,
};

const HIGHLIGHT = 0xffe9a8;
const DROP_FALL = 300; // px/s

interface Drop {
  x: number;
  y: number;
}

export class Beaker {
  readonly container = new Container();

  private liquid = new Graphics(); // level + falling drops, redrawn per frame
  private valueText: Text;
  private pill = new Graphics();
  private pillText: Text;
  private footText: Text;

  private drops: Drop[] = [];
  private dropTimer = 0;
  private wobble = 0;

  constructor() {
    const glass = new Graphics();
    drawGlass(glass);

    const marks = new Graphics();
    const markLabels = drawGraduations(marks);

    // the level is clipped to the inside of the glass, so it can be a plain
    // wavy polygon rather than a shape that tracks the vessel wall
    const mask = new Graphics();
    mask.rect(INNER.left, INNER.top, INNER.right - INNER.left, INNER.bottom - INNER.top);
    mask.fill({ color: 0xffffff });
    this.liquid.mask = mask;

    this.valueText = new Text({
      text: '0 mL',
      style: new TextStyle({
        fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
        fontSize: 27,
        fontWeight: '800',
        fill: PALETTE.ink,
        letterSpacing: 0.2,
      }),
    });
    this.valueText.anchor.set(0.5);
    this.valueText.position.set(GLASS.cx, 206);

    const title = new Text({
      text: 'COLLECTED',
      style: labelStyle(11, PALETTE.ink),
    });
    title.anchor.set(0.5);
    title.alpha = 0.55;
    title.position.set(GLASS.cx, 178);

    this.pillText = new Text({ text: '', style: labelStyle(11, PALETTE.ink) });
    this.pillText.anchor.set(0.5);
    this.pillText.position.set(GLASS.cx, 234);

    this.footText = new Text({ text: '', style: labelStyle(10.5, PALETTE.ink) });
    this.footText.anchor.set(0.5);
    this.footText.alpha = 0.6;
    this.footText.position.set(GLASS.cx, GLASS.bottom + 22);

    this.container.addChild(
      glass, mask, this.liquid, marks, markLabels,
      title, this.valueText, this.pill, this.pillText, this.footText,
    );
  }

  update(dt: number, c: Collector, urineConcentration: number, urineFlow: number) {
    const tint = mix(urineTint(urineConcentration), HIGHLIGHT, 0.16);
    this.wobble += dt * 2.2;

    const surface = INNER.bottom - (INNER.bottom - INNER.top) * c.level;
    this.stepDrops(dt, c, urineFlow, surface);
    this.drawLiquid(tint, surface, c.level);

    this.valueText.text = `${Math.round(c.volumeMl)} mL`;
    this.footText.text = c.volumeMl > 0 ? `≙ ${realTimeLabel(c.simMinutes)} of output` : '×500 real time';
    this.drawPill(c);
  }

  /** Drops entering at the rim while collecting — the inflow cue. */
  private stepDrops(dt: number, c: Collector, urineFlow: number, surface: number) {
    if (c.collecting) {
      const rel = clamp(urineFlow / 1.0, 0.2, 8);
      this.dropTimer -= dt;
      if (this.dropTimer <= 0) {
        this.dropTimer = 0.26 / Math.sqrt(rel);
        // spread across the bore so it reads as a stream, not a single dribble
        this.drops.push({ x: GLASS.cx + (hash(this.drops.length + this.wobble) - 0.5) * 18, y: INNER.top });
      }
    }
    for (const d of this.drops) d.y += DROP_FALL * dt;
    this.drops = this.drops.filter((d) => d.y < surface);
  }

  private drawLiquid(tint: number, surface: number, level: number) {
    const g = this.liquid;
    g.clear();

    if (level > 0.002) {
      const wave = (x: number) => surface + Math.sin(this.wobble + x * 0.16) * 1.6;
      g.moveTo(INNER.left, INNER.bottom);
      for (let x = INNER.left; x <= INNER.right; x += 3) g.lineTo(x, wave(x));
      g.lineTo(INNER.right, INNER.bottom);
      g.closePath();
      g.fill({ color: tint, alpha: 0.95 });

      // meniscus
      g.moveTo(INNER.left, wave(INNER.left));
      for (let x = INNER.left; x <= INNER.right; x += 3) g.lineTo(x, wave(x));
      g.stroke({ color: 0xfff4d2, width: 2, alpha: 0.95 });
    }

    for (const d of this.drops) {
      g.ellipse(d.x, d.y, 3, 4.6).fill({ color: tint, alpha: 0.9 });
    }
  }

  private drawPill(c: Collector) {
    this.pillText.text = c.full ? 'FULL' : c.collecting ? 'COLLECTING' : 'PAUSED';
    const accent = c.full ? PALETTE.urineConc : c.collecting ? PALETTE.urineMid : PALETTE.ink;
    this.pillText.style.fill = accent;

    const w = this.pillText.width + 20;
    const h = this.pillText.height + 9;
    this.pill.clear();
    this.pill
      .roundRect(GLASS.cx - w / 2, this.pillText.y - h / 2, w, h, h / 2)
      .fill({ color: 0xffffff, alpha: 0.96 });
    this.pill
      .roundRect(GLASS.cx - w / 2, this.pillText.y - h / 2, w, h, h / 2)
      .stroke({ color: accent, width: 1.5, alpha: c.collecting || c.full ? 0.8 : 0.3 });
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}

// ── static drawing ───────────────────────────────────────────────────────────
function drawGlass(g: Graphics) {
  const { cx, top, bottom, w } = GLASS;
  const left = cx - w / 2;

  // foot — a plain cylinder floats; a base sits it on the bench
  g.ellipse(cx, bottom + 6, w * 0.62, 9).fill({ color: PALETTE.ink, alpha: 0.1 });

  g.roundRect(left, top, w, bottom - top, 12).fill({ color: 0xffffff, alpha: 0.62 });
  g.roundRect(left, top, w, bottom - top, 12).stroke({ color: PALETTE.ink, width: 2.6, alpha: 0.42 });

  // a highlight down the left wall and a shadow down the right read as glass
  g.moveTo(left + 12, top + 16).lineTo(left + 12, bottom - 16)
    .stroke({ color: 0xffffff, width: 5, alpha: 0.9, cap: 'round' });
  g.moveTo(left + w - 11, top + 20).lineTo(left + w - 11, bottom - 16)
    .stroke({ color: PALETTE.ink, width: 3, alpha: 0.07, cap: 'round' });

  // rim
  g.ellipse(cx, top, w / 2, 6).stroke({ color: PALETTE.ink, width: 2.4, alpha: 0.42 });
}

/** Ticks on the inner left wall, labels outside to the left. */
function drawGraduations(g: Graphics): Container {
  const labels = new Container();
  const span = INNER.bottom - INNER.top;

  for (let ml = MINOR_ML; ml <= BEAKER_CAPACITY_ML; ml += MINOR_ML) {
    const major = ml % MAJOR_ML === 0;
    const y = INNER.bottom - (span * ml) / BEAKER_CAPACITY_ML;
    g.moveTo(INNER.left, y)
      .lineTo(INNER.left + (major ? 22 : 12), y)
      .stroke({ color: PALETTE.ink, width: major ? 1.8 : 1.2, alpha: major ? 0.5 : 0.28 });

    if (!major) continue;
    const t = new Text({ text: `${ml}`, style: labelStyle(11, PALETTE.ink) });
    t.anchor.set(1, 0.5);
    t.alpha = 0.6;
    t.position.set(GLASS.cx - GLASS.w / 2 - 7, y);
    labels.addChild(t);
  }

  const unit = new Text({ text: 'mL', style: labelStyle(10, PALETTE.ink) });
  unit.anchor.set(1, 0.5);
  unit.alpha = 0.45;
  unit.position.set(GLASS.cx - GLASS.w / 2 - 7, INNER.top - 12);
  labels.addChild(unit);

  return labels;
}

const labelStyle = (size: number, fill: number) =>
  new TextStyle({
    fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
    fontSize: size,
    fontWeight: '700',
    fill,
    letterSpacing: 0.6,
  });

/** Cheap deterministic jitter — Math.random would make drops flicker on resize. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
