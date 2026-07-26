/**
 * Vessel centerlines + arc-length lookup tables.
 *
 * A vessel is authored as a list of anchor points; we smooth them through a
 * Catmull-Rom spline (so the anatomy reads as curves, not kinks), flatten to a
 * dense polyline, and precompute a cumulative arc-length table. That table is the
 * point of this file: it lets a particle advance by a real distance-per-frame
 * (velocity in px/s) instead of by Bézier parameter t — without it, particles
 * bunch on tight curves and the flow looks subtly wrong everywhere.
 *
 * Pure geometry. No pixi, no DOM.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface Sample {
  x: number;
  y: number;
  angle: number; // tangent direction, radians
}

const FLATTEN_PER_SEGMENT = 24; // samples per Catmull-Rom span

export class Path {
  readonly pts: Pt[]; // flattened polyline
  readonly cum: number[]; // cumulative arc length, cum[0] = 0
  readonly length: number;

  constructor(polyline: Pt[]) {
    this.pts = polyline;
    this.cum = new Array(polyline.length);
    this.cum[0] = 0;
    for (let i = 1; i < polyline.length; i++) {
      const dx = polyline[i].x - polyline[i - 1].x;
      const dy = polyline[i].y - polyline[i - 1].y;
      this.cum[i] = this.cum[i - 1] + Math.hypot(dx, dy);
    }
    this.length = this.cum[this.cum.length - 1];
  }

  /** Sample the path at arc-length distance `s` (px), clamped to [0, length]. */
  at(s: number): Sample {
    const L = this.length;
    if (s <= 0) return this.sampleIndex(0, 1, 0);
    if (s >= L) return this.sampleIndex(this.pts.length - 2, this.pts.length - 1, 1);

    // binary search the cumulative table
    let lo = 0;
    let hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const segLen = this.cum[hi] - this.cum[lo] || 1;
    const t = (s - this.cum[lo]) / segLen;
    return this.sampleIndex(lo, hi, t);
  }

  private sampleIndex(i: number, j: number, t: number): Sample {
    const a = this.pts[i];
    const b = this.pts[j];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  }
}

/**
 * Build a Path from anchor points via a centripetal Catmull-Rom spline.
 * `closed` loops the spline (used for the organ outlines, not flow paths).
 */
export function pathFromAnchors(anchors: Pt[], closed = false): Path {
  if (anchors.length < 2) return new Path(anchors.slice());
  const poly: Pt[] = [];
  const n = anchors.length;
  const idx = (i: number) =>
    closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i));

  const spanCount = closed ? n : n - 1;
  for (let i = 0; i < spanCount; i++) {
    const p0 = anchors[idx(i - 1)];
    const p1 = anchors[idx(i)];
    const p2 = anchors[idx(i + 1)];
    const p3 = anchors[idx(i + 2)];
    for (let k = 0; k < FLATTEN_PER_SEGMENT; k++) {
      const t = k / FLATTEN_PER_SEGMENT;
      poly.push(catmullRom(p0, p1, p2, p3, t));
    }
  }
  if (!closed) poly.push(anchors[n - 1]);
  return new Path(poly);
}

function catmullRom(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}
