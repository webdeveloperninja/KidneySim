/**
 * Branded number types.
 *
 * These are compile-time only: a `Branded<number, 'MmHg'>` is a plain number at
 * runtime, but TypeScript will not let you pass an `MlPerMin` where an `MmHg` is
 * expected. That catches the single most common class of physiology bug — mixing
 * a pressure with a flow, or L/min with mL/min — before it ever runs.
 *
 * Construct with the tagged helpers (`mmHg(93)`), read back out with `raw()`.
 * Arithmetic deliberately requires unwrapping, which keeps unit-mixing explicit.
 */

declare const brand: unique symbol;
type Branded<T, B> = T & { readonly [brand]: B };

export type MmHg = Branded<number, 'MmHg'>; // pressure
export type MlPerMin = Branded<number, 'MlPerMin'>; // flow (mL/min)
export type LPerMin = Branded<number, 'LPerMin'>; // flow (L/min)
export type Ml = Branded<number, 'Ml'>; // volume
export type Fraction = Branded<number, 'Fraction'>; // dimensionless 0..1
export type Resistance = Branded<number, 'Resistance'>; // mmHg·min/mL
export type Kf = Branded<number, 'Kf'>; // mL/min/mmHg (filtration coefficient)
export type MgPerDl = Branded<number, 'MgPerDl'>; // concentration
export type Bpm = Branded<number, 'Bpm'>; // beats/min

export const mmHg = (n: number): MmHg => n as MmHg;
export const mlPerMin = (n: number): MlPerMin => n as MlPerMin;
export const lPerMin = (n: number): LPerMin => n as LPerMin;
export const ml = (n: number): Ml => n as Ml;
export const fraction = (n: number): Fraction => n as Fraction;
export const resistance = (n: number): Resistance => n as Resistance;
export const kf = (n: number): Kf => n as Kf;
export const mgPerDl = (n: number): MgPerDl => n as MgPerDl;
export const bpm = (n: number): Bpm => n as Bpm;

/** Unwrap any branded value back to a plain number for arithmetic. */
export const raw = (n: number): number => n as number;

export const mlToL = (v: MlPerMin): LPerMin => (raw(v) / 1000) as unknown as LPerMin;
export const lToMl = (v: LPerMin): MlPerMin => (raw(v) * 1000) as unknown as MlPerMin;
