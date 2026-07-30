/**
 * The shared vocabulary of a flow graph.
 *
 * A flow graph is a set of directed segments plus a routing rule that decides,
 * for a particle reaching the end of a segment, which segment it enters next.
 * Every graph in the library implements this interface, at wildly different
 * scales:
 *
 *   cardiorenal/anatomy.ts    — the whole-body circulation, drawn over a torso
 *   cardiorenal/nephron.ts    — ONE nephron, ~10⁵× larger than life, in the lens
 *   respiratory/anatomy.ts    — the pulmonary + systemic loop across the thorax
 *
 * ParticleField is written against this interface and knows about none of them.
 * That separation is what lets a new simulation reuse the particle machinery
 * instead of growing its own copy.
 *
 * The graph is generic in its simulation state `S`: a segment's flow, and the
 * routing decision at its end, are read live from whatever State that sim's
 * model produces. Nothing in this file knows what a kidney or a lung is.
 */

import type { Path } from './paths';

/**
 * A flow kind names a *substance* — 'arterial', 'filtrate', 'urine', 'deoxy'.
 * It is a free string: each graph declares its own kinds plus the matching
 * `styles` entry that says how they draw.
 */
export type FlowKind = string;

/** How one flow kind renders: particle colour and size, and its vessel lumen. */
export interface KindStyle<S> {
  /**
   * Particle tint. A function is re-evaluated ONCE per frame (not per particle),
   * which is what lets a kind's colour track the sim — urine darkening as it
   * concentrates, blood dusking as it desaturates.
   */
  tint: number | ((s: S) => number);
  /** Particle radius, as a scale on the shared 8px dot texture. */
  radius: number;
  /** Pale lumen tint for the static vessel drawn under the particles. */
  lumen: number;
}

export interface Segment<S> {
  id: string;
  path: Path;
  /** relative vessel calibre; velocity ∝ flow / width */
  width: number;
  kind: FlowKind;
  /** live flow through this segment — drives particle velocity */
  flow: (s: S) => number;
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
  /**
   * Optional per-position tint, overriding the kind's flat colour. `t` is the
   * grain's normalised position along this segment, 0 at entry → 1 at exit.
   *
   * This exists for exchange beds, where the substance CHANGES as it crosses:
   * blood reddening along an alveolar capillary is one continuous gradient, not
   * a colour that snaps at a segment boundary.
   */
  tintAlong?: (t: number, s: S) => number;
}

export type Route = string | 'REMOVE';

export interface FlowGraph<S> {
  segments: Record<string, Segment<S>>;
  list: Segment<S>[];
  route: (segId: string, s: S, rnd: () => number) => Route;
  /** where recycled particles (those routed to REMOVE) re-enter */
  spawn: string;
  /** draw rules per flow kind — every `kind` used by a segment needs an entry */
  styles: Record<FlowKind, KindStyle<S>>;
}
