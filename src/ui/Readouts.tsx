import { useEffect, useState } from 'react';
import type { State } from '../sim/model';
import { REST_STATE } from '../sim/model';

interface Stat {
  label: string;
  hue: string;
  value: (s: State) => string;
  unit: string;
  note: string;
}

const STATS: Stat[] = [
  { label: 'Cardiac output', hue: 'var(--arterial)', unit: 'L/min', note: 'blood the heart pumps',
    value: (s) => s.cardiacOutput.toFixed(2) },
  { label: 'Mean art. pressure', hue: 'var(--arterial)', unit: 'mmHg', note: 'the driving pressure',
    value: (s) => Math.round(s.map).toString() },
  { label: 'Renal blood flow', hue: 'var(--arterial)', unit: 'mL/min', note: 'reaching the kidney',
    value: (s) => Math.round(s.renalBloodFlow).toString() },
  { label: 'GFR', hue: 'var(--filtrate)', unit: 'mL/min', note: 'plasma filtered per minute',
    value: (s) => Math.round(s.gfr).toString() },
  { label: 'Filtration fraction', hue: 'var(--filtrate)', unit: '%', note: 'share of plasma filtered',
    value: (s) => (s.filtrationFraction * 100).toFixed(0) },
  { label: 'Urine output', hue: 'var(--urine)', unit: 'mL/min', note: 'what leaves the body',
    value: (s) => s.urineFlow.toFixed(1) },
  { label: 'eGFR', hue: 'var(--venous)', unit: 'mL/min/1.73', note: 'clinical kidney score',
    value: (s) => Math.round(s.egfr).toString() },
];

export function Readouts({
  stateRef,
}: {
  stateRef: React.MutableRefObject<State>;
}) {
  // Sample the mutable sim state at ~7 Hz — smooth, never jittery.
  const [snap, setSnap] = useState<State>(REST_STATE);
  useEffect(() => {
    const id = setInterval(() => setSnap(stateRef.current), 140);
    return () => clearInterval(id);
  }, [stateRef]);

  return (
    <section className="readouts" aria-label="Readouts" aria-live="off">
      <div className="stat-grid">
        {STATS.map((st) => (
          <div className="stat" key={st.label} style={{ ['--hue' as string]: st.hue }}>
            <div className="stat-label">{st.label}</div>
            <div className="stat-figure">
              <span className="stat-value">{st.value(snap)}</span>
              <span className="stat-unit">{st.unit}</span>
            </div>
            <div className="stat-note">{st.note}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
