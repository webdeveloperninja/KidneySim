import type { SimModule } from '../engine/sim';
import { body } from './body';

/**
 * The library. Order here is the order in the switcher.
 *
 * There is one entry today — the whole body, with the heart, lungs and kidney on
 * a single circuit. The scaffolding stays because the next simulations are not
 * more organs (those belong IN this body) but different subjects entirely: a
 * drug washing through and being cleared, a meal and its glucose, a neuron.
 *
 * Adding one is one import and one entry — everything else about it lives inside
 * its own package under src/sims/<id>/.
 */
export const SIMS: readonly SimModule[] = [body];

export const DEFAULT_SIM_ID = SIMS[0].id;

export function findSim(id: string): SimModule {
  return SIMS.find((s) => s.id === id) ?? SIMS[0];
}
