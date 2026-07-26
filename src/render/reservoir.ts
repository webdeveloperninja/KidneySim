/**
 * The bladder as a reservoir: fill at the sim's urine flow, void at capacity.
 *
 * Pure — no pixi, no clock reads — so the fill/void cycle can be tested without a
 * renderer. It lives on the render side rather than in sim/model.ts on purpose:
 * the model is golden-tested and nothing downstream of it depends on a stored
 * volume, so putting a reservoir in there would be inventing physiology to serve
 * a picture.
 */

/** Adult functional capacity — the level at which the urge becomes the event. */
export const CAPACITY_ML = 400;
/**
 * Real bladders fill over hours. At rest (1 mL/min) that is ~6.7 h of screen
 * time, so the reservoir runs compressed: ~48 s to full at rest, while the
 * hydration slider still visibly speeds it up or stalls it.
 */
export const TIME_SCALE = 500;
export const VOID_SECONDS = 1.8;
/**
 * The scene opens with the bladder already part full. An empty one reads as an
 * empty sac rather than a reservoir, and the level then has somewhere visible to
 * climb from in the first seconds of watching.
 */
export const START_ML = 90;

export class Reservoir {
  /** mL currently held. */
  volumeMl: number;
  /** seconds left in the void, 0 when filling */
  voidT = 0;

  constructor(startMl = 0) {
    this.volumeMl = startMl;
  }

  get voiding(): boolean {
    return this.voidT > 0;
  }

  /** 0..1 — how full, for the level and the gauge. */
  get level(): number {
    return clamp(this.volumeMl / CAPACITY_ML, 0, 1);
  }

  /** Advance by `dt` seconds against a urine flow in mL/min. */
  step(dt: number, urineFlowMlPerMin: number) {
    if (this.voidT > 0) {
      this.voidT -= dt;
      if (this.voidT <= 0) {
        this.voidT = 0;
        this.volumeMl = 0;
      } else {
        this.volumeMl = CAPACITY_ML * (this.voidT / VOID_SECONDS);
      }
      return;
    }
    this.volumeMl += (Math.max(0, urineFlowMlPerMin) / 60) * TIME_SCALE * dt;
    if (this.volumeMl >= CAPACITY_ML) {
      this.volumeMl = CAPACITY_ML;
      this.voidT = VOID_SECONDS;
    }
  }
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
