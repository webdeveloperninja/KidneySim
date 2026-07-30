import { GraphCard } from '../../ui/GraphCard';
import { useSampled } from '../../ui/useSampled';
import { REST_STATE, type State } from './model';

/**
 * Three traces, one per organ, chosen so that a single trace tells you which
 * organ is in trouble — and so that a coupling shows up as two of them moving
 * together.
 *
 * SaO₂ is the lung's answer, flat until it suddenly isn't. GFR is the kidney's.
 * pH sits between them because it belongs to neither: CO₂ is an acid the lung
 * controls, bicarbonate is a base the kidney controls, and the trace is the
 * running score. Drop the nephron slider and you will see GFR fall and pH follow
 * it down with the lungs untouched — that is the merge, on a chart.
 */
export function LiveGraphs({
  stateRef, sao2SamplesRef, phSamplesRef, gfrSamplesRef,
}: {
  stateRef: React.MutableRefObject<State>;
  sao2SamplesRef: React.MutableRefObject<number[]>;
  phSamplesRef: React.MutableRefObject<number[]>;
  gfrSamplesRef: React.MutableRefObject<number[]>;
}) {
  const snap = useSampled(stateRef, REST_STATE);

  return (
    <section className="graphs" aria-label="Live graphs">
      <GraphCard
        title="SaO₂" unit="%" hue="var(--arterial)" line="#d1344b"
        value={(snap.sao2 * 100).toFixed(0)}
        samplesRef={sao2SamplesRef} baseline={97} min={50} max={100}
        alarm={snap.sao2 < 0.9}
        foot="healthy ≈ 97% · flat until it isn't"
      />
      <GraphCard
        title="pH" unit="" hue="var(--venous)" line="#6a5aa6"
        value={snap.ph.toFixed(2)}
        samplesRef={phSamplesRef} baseline={7.4} min={7} max={7.7}
        alarm={snap.ph < 7.35 || snap.ph > 7.45}
        foot="7.35–7.45 · CO₂ from the lung, HCO₃⁻ from the kidney"
      />
      <GraphCard
        title="GFR" unit="mL/min" hue="var(--filtrate)" line="#b9860f"
        value={Math.round(snap.gfr).toString()}
        samplesRef={gfrSamplesRef} baseline={125} max={200}
        foot="healthy ≈ 125 · plasma filtered per minute"
      />
    </section>
  );
}
