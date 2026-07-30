/**
 * The particle layer — the thing that makes a flow graph read as flow.
 *
 * A fixed pool of particles circulates a FlowGraph. Each frame a particle
 * advances by (velocity · dt) where velocity ∝ its segment's live flow, measured
 * along the arc-length LUT so motion is physically even on curves. At a segment
 * end it is routed by the graph's route(), whose split probabilities come
 * straight from sim state — so the glomerular split you see IS the filtration
 * fraction, and the lungs a particle picks IS the pulmonary flow split.
 *
 * The graph is injected and generic in its state type, so the same class drives
 * the whole-body circulation, the single nephron behind the lens, and the
 * respiratory circuit — with no knowledge of any of them.
 *
 * Rendered through a single pixi ParticleContainer: one draw call for the lot.
 */

import { Container, Graphics, ParticleContainer, Particle, Texture, type Renderer } from 'pixi.js';
import type { FlowGraph, FlowKind } from './flow';

const BASE_SPEED = 96; // px/s at resting flow
const MIN_REL = 0.04;
const MAX_REL = 4.0;

interface Grain {
  seg: string;
  dist: number;
  kind: FlowKind;
  /** last tint written to the particle — lets us skip redundant colour writes */
  tint: number;
  p: Particle;
}

export class ParticleField<S> {
  readonly container: Container;
  private pc: ParticleContainer;
  private grains: Grain[] = [];
  private tex: Texture;
  private graph: FlowGraph<S>;
  private grainScale: number;
  /** per-kind tint resolved once per frame, so dynamic tints cost one call each */
  private kindTint: Record<FlowKind, number> = {};
  /** segments whose grains are currently not drawn — see setHiddenSegments */
  private hidden: ReadonlySet<string> = new Set();

  /**
   * @param graph      which circulation these grains ride
   * @param restState  the state dynamic tints are resolved against for the very
   *                   first frame. Without it a kind whose colour is a function
   *                   has nothing to evaluate at seed time, and the whole pool
   *                   flashes white for one frame before the first update.
   * @param grainScale multiplies every grain radius — the lens draws its graph
   *                   in a large local space that is then scaled down, so its
   *                   grains need scaling back up to stay visible.
   */
  constructor(
    renderer: Renderer,
    count: number,
    graph: FlowGraph<S>,
    restState: S,
    grainScale = 1,
  ) {
    this.graph = graph;
    this.grainScale = grainScale;
    this.container = new Container();
    this.pc = new ParticleContainer({
      dynamicProperties: { position: true, color: true, scale: false, rotation: false },
    });
    this.container.addChild(this.pc);

    // one shared soft dot texture → every particle is a tinted instance of it
    const g = new Graphics().circle(0, 0, 8).fill({ color: 0xffffff });
    this.tex = renderer.generateTexture(g);
    g.destroy();

    this.resolveTints(restState);
    this.seed(count);
  }

  /**
   * Distribute the pool across segments weighted by (resting flow × transit time).
   * This is only the initial condition — the routing dynamics pull the population
   * to its own steady state within a few seconds either way.
   */
  private seed(count: number) {
    const list = this.graph.list;
    const weights = list.map((s) => (s.refFlow * s.path.length) / (s.speedScale ?? 1));
    const total = weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < count; i++) {
      let r = Math.random() * total;
      let idx = 0;
      while (idx < weights.length - 1 && r > weights[idx]) {
        r -= weights[idx];
        idx++;
      }
      const seg = list[idx];
      this.grains.push(this.makeGrain(seg.id, Math.random() * seg.path.length));
    }
  }

  private makeGrain(segId: string, dist: number): Grain {
    const seg = this.graph.segments[segId];
    const radius = this.radiusFor(seg.kind);
    const tint = this.kindTint[seg.kind];
    const p = new Particle({
      texture: this.tex,
      anchorX: 0.5,
      anchorY: 0.5,
      scaleX: radius,
      scaleY: radius,
      tint,
    });
    this.pc.addParticle(p);
    const grain: Grain = { seg: segId, dist, kind: seg.kind, tint, p };
    this.place(grain);
    return grain;
  }

  private place(grain: Grain) {
    const s = this.graph.segments[grain.seg].path.at(grain.dist);
    grain.p.x = s.x;
    grain.p.y = s.y;
  }

  /**
   * Hide the grains riding these segments.
   *
   * They keep flowing — routing, splitting and timing are untouched — they are
   * simply not drawn, so a grain that crosses a hidden organ reappears on the
   * far side exactly where it should be. Hiding a vessel must not become a way
   * of quietly changing the circulation.
   */
  setHiddenSegments(hidden: ReadonlySet<string>) {
    this.hidden = hidden;
  }

  /** Evaluate every dynamic kind tint once, for one frame's worth of state. */
  private resolveTints(state: S) {
    for (const kind of Object.keys(this.graph.styles)) {
      const t = this.graph.styles[kind].tint;
      this.kindTint[kind] = typeof t === 'function' ? t(state) : t;
    }
  }

  /** Advance every particle by one frame against the live sim state. */
  update(dt: number, state: S) {
    const segments = this.graph.segments;
    this.resolveTints(state);

    for (const grain of this.grains) {
      const seg = segments[grain.seg];
      const rel = clamp(seg.flow(state) / seg.refFlow, MIN_REL, MAX_REL);
      grain.dist += BASE_SPEED * rel * (seg.speedScale ?? 1) * dt;

      // cross segment boundaries — may traverse several short segments per frame
      let guard = 0;
      let removed = false;
      while (grain.dist >= segments[grain.seg].path.length && guard++ < 8) {
        const overflow = grain.dist - segments[grain.seg].path.length;
        const next = this.graph.route(grain.seg, state, Math.random);
        if (next === 'REMOVE') {
          this.respawn(grain);
          removed = true;
          break;
        }
        this.enter(grain, next, overflow);
      }
      if (removed) continue;

      const here = segments[grain.seg];
      const shown = !this.hidden.has(grain.seg);
      if (grain.p.alpha !== (shown ? 1 : 0)) grain.p.alpha = shown ? 1 : 0;
      if (!shown) continue; // nothing else about an invisible grain matters

      // An exchange bed re-tints along its own length (blood reddening across an
      // alveolus); everything else takes its kind's colour for this frame.
      const tint = here.tintAlong
        ? here.tintAlong(clamp(grain.dist / here.path.length, 0, 1), state)
        : this.kindTint[grain.kind];
      if (tint !== grain.tint) {
        grain.tint = tint;
        grain.p.tint = tint;
      }
      this.place(grain);
    }
  }

  private enter(grain: Grain, next: string, dist: number) {
    grain.seg = next;
    grain.dist = dist;
    const kind = this.graph.segments[next].kind;
    if (grain.kind !== kind) {
      grain.kind = kind;
      grain.p.scaleX = grain.p.scaleY = this.radiusFor(kind);
    }
  }

  private respawn(grain: Grain) {
    const spawn = this.graph.spawn;
    grain.seg = spawn;
    grain.dist = Math.random() * 12;
    grain.kind = this.graph.segments[spawn].kind;
    grain.p.scaleX = grain.p.scaleY = this.radiusFor(grain.kind);
  }

  private radiusFor(kind: FlowKind): number {
    return this.graph.styles[kind].radius * this.grainScale;
  }

  destroy() {
    this.pc.destroy();
    this.tex.destroy();
  }
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
