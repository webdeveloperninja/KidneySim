/**
 * The two vessels that fill from urine flow:
 *
 *   Reservoir — the bladder. Fills always, voids at capacity, starts over.
 *   Collector — the graduated cylinder. Fills only while the user has collection
 *               running, and stops dead at capacity rather than voiding.
 *
 * Both are pure — no pixi, no clock reads — so their fill behaviour is tested
 * without a renderer. They live on the render side rather than in sim/model.ts on
 * purpose: the model is golden-tested and nothing downstream of it depends on a
 * stored volume, so putting a vessel in there would be inventing physiology to
 * serve a picture.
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

/** Graduated cylinder capacity — one minute of watching at rest, near enough. */
export const BEAKER_CAPACITY_ML = 500;

/**
 * The specimen beaker. Unlike the bladder it only runs when the user says so,
 * and it keeps a tally of how much REAL time its contents represent: at ×500 a
 * full 500 mL cylinder is over eight hours of kidney output, and that number is
 * the point of collecting into it.
 */
export class Collector {
  volumeMl = 0;
  collecting = false;
  /** minutes of real physiological time the contents represent */
  simMinutes = 0;

  get level(): number {
    return clamp(this.volumeMl / BEAKER_CAPACITY_ML, 0, 1);
  }

  get full(): boolean {
    return this.volumeMl >= BEAKER_CAPACITY_ML;
  }

  start() {
    if (!this.full) this.collecting = true;
  }

  stop() {
    this.collecting = false;
  }

  /** Tip it out. Leaves the run/stop state alone so you can keep collecting. */
  empty() {
    this.volumeMl = 0;
    this.simMinutes = 0;
  }

  /** Advance by `dt` seconds against a urine flow in mL/min. */
  step(dt: number, urineFlowMlPerMin: number) {
    if (!this.collecting) return;
    this.volumeMl += (Math.max(0, urineFlowMlPerMin) / 60) * TIME_SCALE * dt;
    this.simMinutes += (dt * TIME_SCALE) / 60;
    if (this.volumeMl >= BEAKER_CAPACITY_ML) {
      this.volumeMl = BEAKER_CAPACITY_ML;
      this.collecting = false; // stop at the mark rather than overflowing
    }
  }
}

/** "45 min" / "8.3 h" — what the collected volume is worth in real time. */
export function realTimeLabel(simMinutes: number): string {
  if (simMinutes < 90) return `${Math.round(simMinutes)} min`;
  return `${(simMinutes / 60).toFixed(1)} h`;
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
