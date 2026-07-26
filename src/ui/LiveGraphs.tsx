import { useEffect, useState } from 'react';
import { REST_STATE, type State } from '../sim/model';
import { Sparkline } from './Sparkline';

/**
 * The two live traces, stacked. GFR (filtration) and creatinine (a waste marker
 * the kidney clears) move opposite each other — as GFR falls, creatinine climbs —
 * so stacking them makes the kidney's health legible at a glance.
 */
export function LiveGraphs({
  stateRef, gfrSamplesRef, creatinineSamplesRef,
}: {
  stateRef: React.MutableRefObject<State>;
  gfrSamplesRef: React.MutableRefObject<number[]>;
  creatinineSamplesRef: React.MutableRefObject<number[]>;
}) {
  const [snap, setSnap] = useState<State>(REST_STATE);
  useEffect(() => {
    const id = setInterval(() => setSnap(stateRef.current), 140);
    return () => clearInterval(id);
  }, [stateRef]);

  return (
    <section className="graphs" aria-label="Live graphs">
      <div className="graph-card" style={{ ['--hue' as string]: 'var(--filtrate)' }}>
        <div className="graph-head">
          <span className="graph-title">GFR</span>
          <span className="graph-val">{Math.round(snap.gfr)}<i>mL/min</i></span>
        </div>
        <Sparkline samplesRef={gfrSamplesRef} color="#b9860f" baseline={125} max={200} />
        <div className="graph-foot">healthy ≈ 125 · one point per heartbeat</div>
      </div>

      <div className="graph-card" style={{ ['--hue' as string]: 'var(--venous)' }}>
        <div className="graph-head">
          <span className="graph-title">Creatinine</span>
          <span className="graph-val">{snap.creatinine.toFixed(2)}<i>mg/dL</i></span>
        </div>
        <Sparkline samplesRef={creatinineSamplesRef} color="#6a5aa6" baseline={0.9} max={5} />
        <div className="graph-foot">healthy ≈ 0.9 · rises as GFR falls</div>
      </div>
    </section>
  );
}
