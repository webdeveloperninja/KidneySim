import { useCallback, useEffect, useRef, useState } from 'react';
import { Scene } from './render/scene';
import { Controls } from './ui/Controls';
import { Readouts } from './ui/Readouts';
import { LiveGraphs } from './ui/LiveGraphs';
import { Collection } from './ui/Collection';
import { Collector } from './render/reservoir';
import { DEFAULT_INPUTS, REST_STATE, type Inputs, type State } from './sim/model';
import './styles.css';

const MAX_SAMPLES = 160;

const LEGEND = [
  { hue: 'var(--arterial)', label: 'arterial blood' },
  { hue: 'var(--venous)', label: 'venous blood' },
  { hue: 'var(--filtrate)', label: 'filtrate' },
  { hue: 'var(--urine)', label: 'urine' },
];

export default function App() {
  const [inputs, setInputs] = useState<Inputs>(DEFAULT_INPUTS);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [nephronOpen, setNephronOpen] = useState(false);

  // The sim writes here every frame; the readouts sample it at their own cadence.
  const stateRef = useRef<State>(REST_STATE);
  const gfrSamplesRef = useRef<number[]>([]);
  const creatinineSamplesRef = useRef<number[]>([]);
  const ffSamplesRef = useRef<number[]>([]);
  // The beaker is owned here, stepped by the render loop, driven by <Collection/>.
  const collectorRef = useRef<Collector>(new Collector());

  const onState = useCallback((s: State) => { stateRef.current = s; }, []);
  const onBeat = useCallback((s: State) => {
    push(gfrSamplesRef.current, s.gfr);
    push(creatinineSamplesRef.current, s.creatinine);
    push(ffSamplesRef.current, s.filtrationFraction * 100); // plotted as a percentage
  }, []);
  const patch = useCallback((p: Partial<Inputs>) => setInputs((prev) => ({ ...prev, ...p })), []);

  // Escape closes the magnifier — it reads as a modal, so it should behave like one.
  useEffect(() => {
    if (!nephronOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setNephronOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nephronOpen]);

  return (
    <div className={controlsOpen ? 'app controls-open' : 'app'}>
      <button
        className="controls-tab"
        type="button"
        aria-controls="simulation-controls"
        aria-expanded={controlsOpen}
        onClick={() => setControlsOpen(true)}
      >
        <span aria-hidden="true" />
        Controls
      </button>
      <button
        className="rail-scrim"
        type="button"
        aria-label="Close controls"
        onClick={() => setControlsOpen(false)}
      />

      <aside className="rail" id="simulation-controls">
        <button
          className="rail-close"
          type="button"
          aria-label="Close controls"
          onClick={() => setControlsOpen(false)}
        >
          ×
        </button>
        <Controls inputs={inputs} onChange={patch}>
          <Collection collector={collectorRef.current} />
        </Controls>
      </aside>

      <aside className="graphs-col">
        <LiveGraphs
          stateRef={stateRef}
          gfrSamplesRef={gfrSamplesRef}
          creatinineSamplesRef={creatinineSamplesRef}
          ffSamplesRef={ffSamplesRef}
        />
      </aside>

      <main className="stage">
        <div className="legend" aria-label="Colour legend">
          {LEGEND.map((l) => (
            <span className="legend-item" key={l.label}>
              <span className="legend-dot" style={{ background: l.hue }} />
              {l.label}
            </span>
          ))}
        </div>
        <button
          className={nephronOpen ? 'zoom-tab is-open' : 'zoom-tab'}
          type="button"
          aria-pressed={nephronOpen}
          onClick={() => setNephronOpen((v) => !v)}
        >
          {nephronOpen ? 'Close nephron view' : 'Zoom into a nephron'}
        </button>
        <Scene
          inputs={inputs}
          collector={collectorRef.current}
          nephronOpen={nephronOpen}
          onNephronOpenChange={setNephronOpen}
          onState={onState}
          onBeat={onBeat}
        />
      </main>

      <footer className="panel">
        <Readouts stateRef={stateRef} />
      </footer>
    </div>
  );
}

function push(arr: number[], v: number) {
  arr.push(v);
  if (arr.length > MAX_SAMPLES) arr.shift();
}
