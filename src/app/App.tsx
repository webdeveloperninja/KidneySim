import { useState } from 'react';
import { SimPicker } from '../ui/SimPicker';
import { SIMS, DEFAULT_SIM_ID, findSim } from '../sims/registry';
import '../styles.css';

/**
 * The shell. It owns exactly one thing: which simulation is mounted.
 *
 * The `key` on the root is load-bearing — each sim owns a pixi Application and a
 * running ticker, so switching must fully unmount the old one rather than
 * re-render it with new props.
 */
export default function App() {
  const [simId, setSimId] = useState(DEFAULT_SIM_ID);
  const sim = findSim(simId);
  const Root = sim.Root;

  return (
    <Root
      key={sim.id}
      picker={<SimPicker sims={SIMS} activeId={sim.id} onSelect={setSimId} />}
    />
  );
}
