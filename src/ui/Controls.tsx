import type { Inputs } from '../sim/model';

interface Field {
  key: keyof Inputs;
  label: string;
  min: number;
  max: number;
  step: number;
  /** left / right pole captions for bipolar sliders */
  poles?: [string, string];
  /** format the live value shown beside the label */
  fmt: (v: number) => string;
  /** what dragging this teaches */
  help: string;
}

const FIELDS: Field[] = [
  {
    key: 'heartRate', label: 'Heart rate', min: 40, max: 180, step: 1,
    fmt: (v) => `${Math.round(v)} bpm`,
    help: 'Beats per minute. More beats → more cardiac output → more flow everywhere.',
  },
  {
    key: 'targetMAP', label: 'Blood pressure', min: 60, max: 200, step: 1,
    fmt: (v) => `${Math.round(v)} mmHg`,
    help: 'Mean arterial pressure, set through vascular resistance. The push behind every downstream flow.',
  },
  {
    key: 'hydration', label: 'Hydration', min: -1, max: 1, step: 0.02,
    poles: ['dry', 'overloaded'],
    fmt: (v) => (v < -0.15 ? 'dry' : v > 0.15 ? 'overloaded' : 'euvolemic'),
    help: 'How much water the body is holding. Sets how much filtrate is reabsorbed vs. passed as urine.',
  },
  {
    key: 'afferentTone', label: 'Afferent arteriole', min: -1, max: 1, step: 0.02,
    poles: ['dilated', 'constricted'],
    fmt: (v) => (v < -0.15 ? 'dilated' : v > 0.15 ? 'constricted' : 'neutral'),
    help: 'The vessel INTO the filter. Constrict it and both blood flow and filtration fall.',
  },
  {
    key: 'efferentTone', label: 'Efferent arteriole', min: -1, max: 1, step: 0.02,
    poles: ['dilated', 'constricted'],
    fmt: (v) => (v < -0.15 ? 'dilated' : v > 0.15 ? 'constricted' : 'neutral'),
    help: 'The vessel OUT of the filter. Constrict it and pressure in the filter rises — filtration climbs while blood flow drops.',
  },
  {
    key: 'nephronFraction', label: 'Kidney health', min: 0.1, max: 1, step: 0.01,
    fmt: (v) => `${Math.round(v * 100)}% nephrons`,
    help: 'Fraction of working nephrons. Fewer nephrons → lower GFR, rising creatinine. The chronic-kidney-disease story.',
  },
];

export function Controls({
  inputs, onChange,
  children,
}: {
  inputs: Inputs;
  onChange: (patch: Partial<Inputs>) => void;
  /** Slotted under the title, above the sliders — the rail's action block. */
  children?: React.ReactNode;
}) {
  return (
    <section className="controls" aria-label="Controls">
      <header className="rail-head">
        <span className="rail-kicker">Specimen · live</span>
        <h1 className="rail-title">Cardiorenal Simulator</h1>
        <p className="rail-sub">Drag a value. Watch blood split at the filter and understand why.</p>
      </header>

      {children}

      {FIELDS.map((f) => {
        const v = inputs[f.key] as number;
        return (
          <div className="ctl" key={f.key}>
            <label className="ctl-row" htmlFor={f.key}>
              <span className="ctl-label">{f.label}</span>
              <span className="ctl-value">{f.fmt(v)}</span>
            </label>
            <input
              id={f.key}
              className={f.poles ? 'slider bipolar' : 'slider'}
              type="range"
              min={f.min}
              max={f.max}
              step={f.step}
              value={v}
              onChange={(e) => onChange({ [f.key]: Number(e.target.value) } as Partial<Inputs>)}
              aria-describedby={`${f.key}-help`}
            />
            {f.poles && (
              <div className="poles" aria-hidden="true">
                <span>{f.poles[0]}</span>
                <span>{f.poles[1]}</span>
              </div>
            )}
            <p className="ctl-help" id={`${f.key}-help`}>{f.help}</p>
          </div>
        );
      })}

      <label className="toggle">
        <input
          type="checkbox"
          checked={inputs.autoregulation}
          onChange={(e) => onChange({ autoregulation: e.target.checked })}
        />
        <span className="toggle-box" aria-hidden="true" />
        <span className="toggle-text">
          <strong>Autoregulation</strong>
          <span>Kidney holds GFR steady across 80–180 mmHg. Turn it off and watch the plateau collapse.</span>
        </span>
      </label>
    </section>
  );
}
