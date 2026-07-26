/**
 * The blood/filtrate/urine particle layer.
 *
 * A fixed pool of particles circulates the flow graph in anatomy.ts. Each frame a
 * particle advances by (velocity · dt) where velocity ∝ its segment's live flow,
 * measured along the arc-length LUT so motion is physically even on curves. At a
 * segment end it is routed by route(), whose split probabilities come straight
 * from sim State — so the glomerular split you see IS the filtration fraction.
 *
 * Rendered through a single pixi ParticleContainer: one draw call for the lot.
 */

import { Container, Graphics, ParticleContainer, Particle, Texture, type Renderer } from 'pixi.js';
import { SEGMENTS, SEGMENT_LIST, route, SPAWN_SEGMENT, type FlowKind } from './anatomy';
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

  constructor(renderer: Renderer, count: number) {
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

  /** Distribute the pool across segments weighted by (resting flow × length). */
  private seed(count: number) {
    const weights = SEGMENT_LIST.map((s) => s.refFlow * s.path.length);
    const total = weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < count; i++) {
      let r = Math.random() * total;
      let idx = 0;
      while (idx < weights.length - 1 && r > weights[idx]) {
        r -= weights[idx];
        idx++;
      }
      const seg = SEGMENT_LIST[idx];
      this.grains.push(this.makeGrain(seg.id, Math.random() * seg.path.length));
    }
  }

  private makeGrain(segId: string, dist: number): Grain {
    const seg = SEGMENTS[segId];
    const radius = grainRadius(seg.kind);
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
    const s = SEGMENTS[grain.seg].path.at(grain.dist);
    grain.p.x = s.x;
    grain.p.y = s.y;
  }

  /** Advance every particle by one frame against the live sim state. */
  update(dt: number, state: State) {
    for (const grain of this.grains) {
      const seg = SEGMENTS[grain.seg];
      const rel = clamp(seg.flow(state) / seg.refFlow, MIN_REL, MAX_REL);
      grain.dist += BASE_SPEED * rel * dt;

      // cross segment boundaries — may traverse several short segments per frame
      let guard = 0;
      let removed = false;
      while (grain.dist >= SEGMENTS[grain.seg].path.length && guard++ < 8) {
        const overflow = grain.dist - SEGMENTS[grain.seg].path.length;
        const next = route(grain.seg, state, Math.random);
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
    const kind = SEGMENTS[next].kind;
    if (grain.kind !== kind) {
      grain.kind = kind;
      grain.p.tint = KIND_TINT[kind];
      grain.p.scaleX = grain.p.scaleY = grainRadius(kind);
    }
  }

  private respawn(grain: Grain) {
    grain.seg = SPAWN_SEGMENT;
    grain.dist = Math.random() * 12;
    grain.kind = SEGMENTS[SPAWN_SEGMENT].kind;
    grain.p.tint = KIND_TINT[grain.kind];
    grain.p.scaleX = grain.p.scaleY = grainRadius(grain.kind);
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
