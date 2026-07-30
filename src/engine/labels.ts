/**
 * Anatomical labels: a plate of type, a leader line, an arrowhead on the thing.
 *
 * Every scene in the library labels its structures the same way, because the
 * artwork underneath is always busy — body lines, organ photos, vessels — and
 * type sitting directly on it goes muddy. So a label is an opaque plate with a
 * leader drawn from the plate's edge to the structure, and the leader is drawn
 * UNDER the plates so it emerges from behind rather than crossing them.
 *
 * Pure drawing. Nothing here knows what any of the labels say.
 */

import { Graphics, Text, TextStyle } from 'pixi.js';
import { PALETTE } from './palette';

export interface Anchor {
  x: number;
  y: number;
}

export interface LabelDef {
  text: string;
  /** anatomical anchor — where the arrowhead lands */
  at: Anchor;
  /** text position */
  to: Anchor;
  align?: 'left' | 'right' | 'center';
  /**
   * Optional grouping key, so a caller can hide a label along with whatever it
   * is pointing at. A label for an organ that isn't drawn is worse than no
   * label: it is an arrow into empty space.
   */
  group?: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const PLATE = { padX: 9, padY: 5, radius: 5, fill: 0xffffff, alpha: 0.98 };

export const roleStyle = new TextStyle({
  fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
  fontSize: 16, fontWeight: '800', fill: PALETTE.ink, letterSpacing: 0.2,
});

export const calloutStyle = (color: number, size = 16) => new TextStyle({
  fontFamily: 'IBM Plex Mono, ui-monospace, monospace',
  fontSize: size, fontWeight: '800', fill: color, letterSpacing: 0.1, align: 'center',
});

export function plateFor(t: Text): Rect {
  return {
    x: t.x - t.anchor.x * t.width - PLATE.padX,
    y: t.y - t.anchor.y * t.height - PLATE.padY,
    w: t.width + PLATE.padX * 2,
    h: t.height + PLATE.padY * 2,
  };
}

export function drawPlate(g: Graphics, r: Rect, edge: number, edgeAlpha: number) {
  g.roundRect(r.x, r.y, r.w, r.h, PLATE.radius).fill({ color: PLATE.fill, alpha: PLATE.alpha });
  g.roundRect(r.x, r.y, r.w, r.h, PLATE.radius).stroke({ color: edge, width: 1.4, alpha: edgeAlpha });
}

/** Where a ray from the plate's centre toward `target` crosses the plate edge. */
export function plateExit(r: Rect, target: Anchor, gap: number): Anchor {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = target.x - cx, dy = target.y - cy;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: cx, y: cy };
  const s = Math.min(
    dx === 0 ? Infinity : (r.w / 2) / Math.abs(dx),
    dy === 0 ? Infinity : (r.h / 2) / Math.abs(dy),
  );
  const t = s + gap / len;
  return { x: cx + dx * t, y: cy + dy * t };
}

/** Leader from a label plate to the structure, tipped with a filled arrowhead. */
export function drawLeader(g: Graphics, from: Anchor, to: Anchor) {
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  const head = 13, spread = 0.42;
  // stop the shaft short so the arrowhead, not the line, lands on the target
  const bx = to.x - Math.cos(ang) * head * 0.8;
  const by = to.y - Math.sin(ang) * head * 0.8;
  g.moveTo(from.x, from.y).lineTo(bx, by)
    .stroke({ color: 0xffffff, width: 5.2, alpha: 0.92, cap: 'round' });
  g.moveTo(from.x, from.y).lineTo(bx, by)
    .stroke({ color: PALETTE.ink, width: 2.8, alpha: 0.96, cap: 'round' });
  g.circle(to.x, to.y, 5).fill({ color: 0xffffff, alpha: 0.95 });
  g.circle(to.x, to.y, 3).fill({ color: PALETTE.ink, alpha: 0.9 });
  arrowHead(g, to, ang, head, spread, PALETTE.ink);
}

/** The same leader in a callout's own colour — used for live numbers. */
export function drawCalloutLeader(g: Graphics, from: Anchor, to: Anchor, color: number) {
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  const head = 13, spread = 0.42;
  const bx = to.x - Math.cos(ang) * head * 0.8;
  const by = to.y - Math.sin(ang) * head * 0.8;
  g.moveTo(from.x, from.y).lineTo(bx, by)
    .stroke({ color: 0xffffff, width: 5.5, alpha: 0.94, cap: 'round' });
  g.moveTo(from.x, from.y).lineTo(bx, by)
    .stroke({ color, width: 3, alpha: 0.98, cap: 'round' });
  arrowHead(g, to, ang, head, spread, color);
}

function arrowHead(g: Graphics, to: Anchor, ang: number, head: number, spread: number, color: number) {
  g.moveTo(to.x, to.y)
    .lineTo(to.x + Math.cos(ang + Math.PI - spread) * head, to.y + Math.sin(ang + Math.PI - spread) * head)
    .lineTo(to.x + Math.cos(ang + Math.PI + spread) * head, to.y + Math.sin(ang + Math.PI + spread) * head)
    .closePath()
    .fill({ color, alpha: 0.98 });
}

/**
 * Build the static role labels — the ones whose text never changes.
 *
 * Their text is static but their VISIBILITY isn't, so the plates and leaders are
 * redrawn through `setVisibility` rather than being drawn once. That only runs
 * when a layer is toggled, not per frame.
 */
export function buildRoleLabels(defs: readonly LabelDef[]) {
  const leaders = new Graphics();
  const plates = new Graphics();
  const texts: Text[] = [];
  const rects: Rect[] = [];

  for (const d of defs) {
    const t = new Text({ text: d.text, style: roleStyle });
    t.anchor.set(d.align === 'right' ? 1 : d.align === 'center' ? 0.5 : 0, 0.5);
    t.position.set(d.to.x, d.to.y);
    texts.push(t);
    rects.push(plateFor(t));
  }

  let shows: (group?: string) => boolean = () => true;

  const redraw = () => {
    plates.clear();
    leaders.clear();
    defs.forEach((d, i) => {
      const on = shows(d.group);
      texts[i].visible = on;
      if (!on) return;
      drawPlate(plates, rects[i], PALETTE.ink, 0.28);
      drawLeader(leaders, plateExit(rects[i], d.at, 1), d.at);
    });
  };
  redraw();

  /** Show only the labels whose group passes `pred`. Cheap; call on change. */
  const setVisibility = (pred: (group?: string) => boolean) => {
    shows = pred;
    redraw();
  };

  return { leaders, plates, texts, setVisibility };
}
