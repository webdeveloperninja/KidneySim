/**
 * What it takes to be a simulation in this library.
 *
 * A simulation is a self-contained package under src/sims/<id>/ that owns its
 * model (pure, deterministic, testable), its scene (a FlowGraph + pixi drawing),
 * and its controls/readouts. It reaches into src/engine/ for the machinery it
 * shares with every other sim — paths, particles, palette, layout — and exports
 * exactly one of these descriptors from its index.ts.
 *
 * The shell (src/app/App.tsx) knows nothing else about it. Adding a simulation
 * is: write the package, add one line to sims/registry.ts.
 *
 * Note what is NOT in this contract: no shared State or Inputs type, no common
 * step() signature. Two simulations have genuinely nothing in common at the
 * model level, and forcing them into one interface would only produce a union
 * of every field either of them needs. What they DO share is chrome, so the
 * contract is scoped to that: identity, and a component to mount.
 */

import type { ComponentType, ReactNode } from 'react';

export interface SimRootProps {
  /**
   * The library switcher, injected by the shell and rendered by the sim at the
   * top of its rail. It is passed down rather than positioned by the shell so
   * each sim keeps full control of its own layout.
   */
  picker: ReactNode;
}

export interface SimModule {
  /** Stable id — also the directory name under src/sims/. */
  id: string;
  /** Short name for the switcher. */
  name: string;
  /** Full title, shown in the rail header. */
  title: string;
  /** Small caps line above the title. */
  kicker: string;
  /** One sentence under the title: what dragging things here teaches. */
  tagline: string;
  /** CSS colour the switcher tints this sim with. */
  accent: string;
  Root: ComponentType<SimRootProps>;
}
