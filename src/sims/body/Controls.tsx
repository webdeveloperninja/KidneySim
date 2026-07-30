import { SliderField, type FieldDef } from '../../ui/SliderField';
import * as C from './constants';
import type { Inputs } from './model';

type Key = Exclude<keyof Inputs, 'holding' | 'chemoreceptors' | 'autoregulation'>;

/**
 * The rail, grouped by organ.
 *
 * There are twelve controls now, which is a lot — but they arrive in four
 * labelled blocks, and the grouping is itself part of the teaching: you can see
 * that "metabolic demand" belongs to the whole body while "afferent arteriole"
 * belongs to one vessel in one organ. The interesting drags are the ones that
 * cross a group boundary.
 */
interface Group {
  title: string;
  hue: string;
  blurb: string;
  fields: FieldDef<Key>[];
}

const GROUPS: Group[] = [
  {
    title: 'Whole body',
    hue: 'var(--ink-2)',
    blurb: 'What the tissues are asking for. Everything downstream has to supply it.',
    fields: [
      {
        key: 'metabolicRate', label: 'Metabolic demand', min: 1, max: 4, step: 0.1,
        poles: ['at rest', 'hard exercise'],
        fmt: (v) => (v < 1.15 ? 'at rest' : v < 2.2 ? 'light work' : v < 3.2 ? 'running' : 'hard exercise'),
        help: 'Oxygen burned and CO₂ made. Raise it without breathing more and CO₂ piles up; raise it without a faster heart and the tissues strip the blood bare.',
      },
    ],
  },
  {
    title: 'Heart',
    hue: 'var(--arterial)',
    blurb: 'One output, feeding the lungs and the kidney both.',
    fields: [
      {
        key: 'heartRate', label: 'Heart rate', min: 40, max: 180, step: 1,
        fmt: (v) => `${Math.round(v)} bpm`,
        help: 'Beats per minute. More beats → more cardiac output → more flow through the lungs AND more pressure at the kidney.',
      },
      {
        key: 'targetMAP', label: 'Blood pressure', min: 60, max: 200, step: 1,
        fmt: (v) => `${Math.round(v)} mmHg`,
        help: 'Mean arterial pressure, set through vascular resistance. The push behind every downstream flow.',
      },
    ],
  },
  {
    title: 'Lungs',
    hue: 'var(--air)',
    blurb: 'Where the blood gets its colour back.',
    fields: [
      {
        key: 'respiratoryRate', label: 'Respiratory rate', min: 4, max: 40, step: 1,
        fmt: (v) => `${Math.round(v)} /min`,
        help: 'Breaths per minute. With tidal volume this sets how much fresh air reaches the alveoli — and that alone sets your CO₂.',
      },
      {
        key: 'tidalVolume', label: 'Tidal volume', min: 200, max: 900, step: 10,
        fmt: (v) => `${Math.round(v)} mL`,
        help: `Air per breath. The first ${C.DEAD_SPACE} mL only fills the airway and never reaches an alveolus, so shallow breaths waste most of themselves.`,
      },
      {
        key: 'fio2', label: 'Inspired oxygen', min: 0.1, max: 1, step: 0.01,
        poles: ['hypoxic mix', 'pure O₂'],
        fmt: (v) => `${Math.round(v * 100)}% O₂`,
        help: 'Room air is 21%. Drop it and you are on a mountain; raise it and you are on a mask. Watch how little saturation moves until it suddenly does.',
      },
    ],
  },
  {
    title: 'Kidney',
    hue: 'var(--filtrate)',
    blurb: 'Filter, water balance — and the body\'s only way to move bicarbonate.',
    fields: [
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
        help: 'Fraction of working nephrons. Fewer nephrons → lower GFR and rising creatinine — and a falling pH, because a failing kidney cannot clear the body\'s daily acid load.',
      },
    ],
  },
];

export function Controls({
  inputs, onChange, children,
}: {
  inputs: Inputs;
  onChange: (patch: Partial<Inputs>) => void;
  /** Slotted above the groups — the rail's action block. */
  children?: React.ReactNode;
}) {
  return (
    <section className="controls" aria-label="Controls">
      <BreathHold holding={inputs.holding} onChange={(holding) => onChange({ holding })} />

      {children}

      {GROUPS.map((g) => (
        <div className="ctl-group" key={g.title} style={{ ['--hue' as string]: g.hue }}>
          <h2 className="ctl-group-title">{g.title}</h2>
          <p className="ctl-group-blurb">{g.blurb}</p>

          {g.fields.map((f) => (
            <SliderField
              key={f.key}
              field={f}
              value={inputs[f.key]}
              disabled={
                inputs.holding && (f.key === 'respiratoryRate' || f.key === 'tidalVolume')
              }
              onChange={(key, value) => onChange({ [key]: value } as Partial<Inputs>)}
            />
          ))}

          {g.title === 'Lungs' && (
            <label className="toggle">
              <input
                type="checkbox"
                checked={inputs.chemoreceptors}
                onChange={(e) => onChange({ chemoreceptors: e.target.checked })}
              />
              <span className="toggle-box" aria-hidden="true" />
              <span className="toggle-text">
                <strong>Chemoreceptor drive</strong>
                <span>
                  The body adjusts your breathing to defend its pH — including
                  against an acidosis the kidney caused. Turn it off and the lungs
                  do exactly what you say, and nothing else.
                </span>
              </span>
            </label>
          )}

          {g.title === 'Kidney' && (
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
          )}
        </div>
      ))}
    </section>
  );
}

/**
 * The one control that isn't a slider, kept at the top of the rail because it is
 * the fastest way to break the whole body at once.
 */
function BreathHold({
  holding, onChange,
}: {
  holding: boolean;
  onChange: (holding: boolean) => void;
}) {
  return (
    <div className={holding ? 'hold is-holding' : 'hold'}>
      <div className="hold-head">
        <span className="hold-title">Breath hold</span>
        <span className="hold-clock">{holding ? 'holding' : 'breathing'}</span>
      </div>
      <button
        className="btn btn-hold"
        type="button"
        aria-pressed={holding}
        onClick={() => onChange(!holding)}
      >
        {holding ? 'Breathe again' : 'Hold your breath'}
      </button>
      <p className="hold-note">
        Gas exchange runs at ×{C.TIME_SCALE} real time. Hold along with it — the
        urge to breathe arrives long before the oxygen actually runs out.
      </p>
    </div>
  );
}
