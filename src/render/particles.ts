/**
 * The blood/filtrate/urine particle layer.
 *
 * A fixed pool of particles circulates a FlowGraph. Each frame a particle
 * advances by (velocity · dt) where velocity ∝ its segment's live flow, measured
 * along the arc-length LUT so motion is physically even on curves. At a segment
 * end it is routed by the graph's route(), whose split probabilities come
 * straight from sim State — so the glomerular split you see IS the filtration
 * fraction.
 *
 * The graph is injected, so the same class drives both the whole-body
 * circulation (anatomy.ts) and the single nephron behind the lens (nephron.ts).
 *
 * Rendered through a single pixi ParticleContainer: one draw call for the lot.
 */

import { Container, Graphics, ParticleContainer, Particle, Texture, type Renderer } from 'pixi.js';
import type { FlowGraph, FlowKind } from './flow';
import { KIND_TINT, urineTint } from './palette';
import type { State } from '../sim/model';

const BASE_SPEED = 96; // px/s at resting flow
const MIN_REL = 0.04;
const MAX_REL = 4.0;

interface Grain {
  seg: string;
  dist: number;
  kind: FlowKind;
  p: Particle;
}

export class ParticleField {
  readonly container: Container;
  private pc: ParticleContainer;
  private grains: Grain[] = [];
  private tex: Texture;
  private graph: FlowGraph;
  private grainScale: number;

  /**
   * @param graph      which circulation these grains ride
   * @param grainScale multiplies every grain radius — the lens draws its graph
   *                   in a large local space that is then scaled down, so its
   *                   grains need scaling back up to stay visible.
   */
  constructor(renderer: Renderer, count: number, graph: FlowGraph, grainScale = 1) {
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
    const p = new Particle({
      texture: this.tex,
      anchorX: 0.5,
      anchorY: 0.5,
      scaleX: radius,
      scaleY: radius,
      tint: KIND_TINT[seg.kind],
    });
    this.pc.addParticle(p);
    const grain: Grain = { seg: segId, dist, kind: seg.kind, p };
    this.place(grain);
    return grain;
  }

  private place(grain: Grain) {
    const s = this.graph.segments[grain.seg].path.at(grain.dist);
    grain.p.x = s.x;
    grain.p.y = s.y;
  }

  /** Advance every particle by one frame against the live sim state. */
  update(dt: number, state: State) {
    const segments = this.graph.segments;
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
      // urine takes its colour from how concentrated it is (straw → amber)
      if (grain.kind === 'urine') grain.p.tint = urineTint(state.urineConcentration);
      this.place(grain);
    }
  }

  private enter(grain: Grain, next: string, dist: number) {
    grain.seg = next;
    grain.dist = dist;
    const kind = this.graph.segments[next].kind;
    if (grain.kind !== kind) {
      grain.kind = kind;
      grain.p.tint = KIND_TINT[kind];
      grain.p.scaleX = grain.p.scaleY = this.radiusFor(kind);
    }
  }

  private respawn(grain: Grain) {
    const spawn = this.graph.spawn;
    grain.seg = spawn;
    grain.dist = Math.random() * 12;
    grain.kind = this.graph.segments[spawn].kind;
    grain.p.tint = KIND_TINT[grain.kind];
    grain.p.scaleX = grain.p.scaleY = this.radiusFor(grain.kind);
  }

  private radiusFor(kind: FlowKind): number {
    return grainRadius(kind) * this.grainScale;
  }

  destroy() {
    this.pc.destroy();
    this.tex.destroy();
  }
}

/**
 * Filtrate grains are small — they are plasma inside a microscopic tubule. Urine
 * grains are the largest in the scene on purpose: only ~1% of filtrate survives
 * reabsorption, so the ureter is sparsely populated, and small dots there would
 * read as an empty pipe rather than as the trickle it actually is.
 */
function grainRadius(kind: FlowKind): number {
  if (kind === 'urine') return 0.42;
  return kind === 'filtrate' ? 0.17 : 0.27;
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
