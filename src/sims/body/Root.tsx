import { useCallback, useEffect, useRef, useState } from 'react';
import { SimLayout } from '../../ui/SimLayout';
import { LayerChips } from '../../ui/LayerChips';
import type { SimRootProps } from '../../engine/sim';
import { LAYERS, ALL_VISIBLE, type LayerId, type LayerVisibility } from './layers';
import { Scene } from './scene';
import { Controls } from './Controls';
import { Readouts } from './Readouts';
import { LiveGraphs } from './LiveGraphs';
import { Collection } from './Collection';
import { BreathHoldHud } from './BreathHoldHud';
import { Collector } from './reservoir';
import { DEFAULT_INPUTS, REST_STATE, type Inputs, type State } from './model';

const MAX_SAMPLES = 160;

const LEGEND = [
  { hue: 'var(--arterial)', label: 'saturated blood' },
  { hue: 'var(--venous)', label: 'desaturated blood' },
  { hue: 'var(--cyanotic)', label: 'cyanotic' },
  { hue: 'var(--filtrate)', label: 'filtrate' },
  { hue: 'var(--urine)', label: 'urine' },
];

export function BodyRoot({ picker }: SimRootProps) {
  const [inputs, setInputs] = useState<Inputs>(DEFAULT_INPUTS);
  const [nephronOpen, setNephronOpen] = useState(false);
  // Purely a view — the model runs the whole body whatever is drawn.
  const [layers, setLayers] = useState<LayerVisibility>(ALL_VISIBLE);
  const toggleLayer = useCallback(
    (id: LayerId) => setLayers((prev) => ({ ...prev, [id]: !prev[id] })),
    [],
  );

  // The sim writes here every frame; the readouts sample it at their own cadence.
  const stateRef = useRef<State>(REST_STATE);
  const sao2SamplesRef = useRef<number[]>([]);
  const phSamplesRef = useRef<number[]>([]);
  const gfrSamplesRef = useRef<number[]>([]);
  // The beaker is owned here, stepped by the render loop, driven by <Collection/>.
  const collectorRef = useRef<Collector>(new Collector());

  const onState = useCallback((s: State) => { stateRef.current = s; }, []);
  // Sampled on a fixed clock rather than per heartbeat: the traces now carry
  // quantities from three organs, and pegging their x-axis to the heart rate
  // would make a bradycardia look like a slower acidosis.
  const onSample = useCallback((s: State) => {
    push(sao2SamplesRef.current, s.sao2 * 100);
    push(phSamplesRef.current, s.ph);
    push(gfrSamplesRef.current, s.gfr);
  }, []);
  const patch = useCallback((p: Partial<Inputs>) => setInputs((prev) => ({ ...prev, ...p })), []);

  // Escape closes the magnifier — it reads as a modal, so it should behave like one.
  useEffect(() => {
    if (!nephronOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setNephronOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nephronOpen]);

  // Space is the natural key for "hold it" — but only when focus isn't already
  // on a control that owns the spacebar itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const el = document.activeElement;
      if (el instanceof HTMLElement && ['INPUT', 'BUTTON', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return;
      e.preventDefault();
      setInputs((prev) => ({ ...prev, holding: !prev.holding }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <SimLayout
      picker={picker}
      viewChips={
        <LayerChips
          label="Show"
          note="View only — the whole body keeps running either way."
          chips={LAYERS}
          visible={layers}
          onToggle={toggleLayer}
          onAll={() => setLayers(ALL_VISIBLE)}
        />
      }
      kicker="Specimen · live"
      title="One Body"
      tagline="Heart, lungs and kidney on one circuit. Break any of them and watch the other two answer."
      controls={
        <Controls inputs={inputs} onChange={patch}>
          <Collection collector={collectorRef.current} />
        </Controls>
      }
      graphs={
        <LiveGraphs
          stateRef={stateRef}
          sao2SamplesRef={sao2SamplesRef}
          phSamplesRef={phSamplesRef}
          gfrSamplesRef={gfrSamplesRef}
        />
      }
      panel={<Readouts stateRef={stateRef} />}
      stage={
        <>
          <div className="legend" aria-label="Colour legend">
            {LEGEND.map((l) => (
              <span className="legend-item" key={l.label}>
                <span className="legend-dot" style={{ background: l.hue }} />
                {l.label}
              </span>
            ))}
          </div>
          <div className="stage-actions">
            <button
              className={inputs.holding ? 'zoom-tab is-open' : 'zoom-tab'}
              type="button"
              aria-pressed={inputs.holding}
              onClick={() => patch({ holding: !inputs.holding })}
            >
              {inputs.holding ? 'Breathe again' : 'Hold breath (space)'}
            </button>
            <button
              className={nephronOpen ? 'zoom-tab is-open' : 'zoom-tab'}
              type="button"
              aria-pressed={nephronOpen}
              onClick={() => setNephronOpen((v) => !v)}
            >
              {nephronOpen ? 'Close nephron view' : 'Zoom into a nephron'}
            </button>
          </div>
          <BreathHoldHud stateRef={stateRef} />
          <Scene
            inputs={inputs}
            collector={collectorRef.current}
            layers={layers}
            nephronOpen={nephronOpen}
            onNephronOpenChange={setNephronOpen}
            onState={onState}
            onSample={onSample}
          />
        </>
      }
    />
  );
}

function push(arr: number[], v: number) {
  arr.push(v);
  if (arr.length > MAX_SAMPLES) arr.shift();
}
