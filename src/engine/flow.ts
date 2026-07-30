/**
 * The shared vocabulary of a flow graph.
 *
 * A flow graph is a set of directed segments plus a routing rule that decides,
 * for a particle reaching the end of a segment, which segment it enters next.
 * Two graphs implement this interface at wildly different scales:
 *
 *   anatomy.ts  — the whole-body circulation, drawn over a torso
 *   nephron.ts  — ONE nephron, drawn ~10⁵× larger than life inside the lens
 *
 * ParticleField is written against this interface and knows about neither. That
 * separation is the whole reason the lens can reuse the particle machinery
 * instead of growing a second copy of it.
 */

import type { Path } from './paths';
import type { State } from '../sim/model';

export type FlowKind = 'arterial' | 'filtrate' | 'venous' | 'urine';

export interface Segment {
  id: string;
  path: Path;
  /** relative vessel calibre; velocity ∝ flow / width */
  width: number;
  kind: FlowKind;
  /** live flow through this segment (mL/min) — drives particle velocity */
  flow: (s: State) => number;
  /** resting flow, the reference that normalises velocity to ~1 at rest */
  refFlow: number;
  /**
   * Multiplier on particle speed, default 1.
   *
   * Filtrate in a tubule genuinely moves far slower than blood in a vessel —
   * seconds of glomerular transit against minutes down the nephron — so this is
   * physiology, not a fudge. It also happens to raise grain density in the
   * tubule, which is what makes the lens readable at all.
   */
  speedScale?: number;
}

export type Route = string | 'REMOVE';

export interface FlowGraph {
  segments: Record<string, Segment>;
  list: Segment[];
  route: (segId: string, s: State, rnd: () => number) => Route;
  /** where recycled particles (those routed to REMOVE) re-enter */
  spawn: string;
}
