import { StatGrid, type Stat } from '../../ui/StatGrid';
import { useSampled } from '../../ui/useSampled';
import { REST_STATE, type State } from './model';

/**
 * Eight numbers, in the order the blood meets them: the heart's output, the
 * lung's two gases and the saturation they produce, the pH the whole body
 * argues over, then the kidney's filtration and what it passes.
 *
 * The full state carries far more than this. These are the ones where a change
 * anywhere else in the body shows up.
 */
const STATS: Stat<State>[] = [
  { label: 'Cardiac output', hue: 'var(--arterial)', unit: 'L/min', note: 'feeds lungs and kidney',
    value: (s) => s.cardiacOutput.toFixed(2) },
  { label: 'Mean art. pressure', hue: 'var(--arterial)', unit: 'mmHg', note: 'the driving pressure',
    value: (s) => Math.round(s.map).toString() },
  { label: 'SaO₂', hue: 'var(--arterial)', unit: '%', note: 'haemoglobin saturation',
    value: (s) => (s.sao2 * 100).toFixed(0), alarm: (s) => s.sao2 < 0.9 },
  { label: 'PaCO₂', hue: 'var(--air)', unit: 'mmHg', note: 'set by ventilation alone',
    value: (s) => Math.round(s.paco2).toString(), alarm: (s) => s.paco2 > 50 || s.paco2 < 30 },
  { label: 'pH', hue: 'var(--venous)', unit: '', note: 'lungs vs. kidney',
    value: (s) => s.ph.toFixed(2), alarm: (s) => s.ph < 7.35 || s.ph > 7.45 },
  { label: 'Bicarbonate', hue: 'var(--venous)', unit: 'mEq/L', note: 'the kidney\'s side',
    value: (s) => s.hco3.toFixed(1), alarm: (s) => s.hco3 < 20 || s.hco3 > 30 },
  { label: 'GFR', hue: 'var(--filtrate)', unit: 'mL/min', note: 'plasma filtered per minute',
    value: (s) => Math.round(s.gfr).toString() },
  { label: 'Urine output', hue: 'var(--urine)', unit: 'mL/min', note: 'what leaves the body',
    value: (s) => s.urineFlow.toFixed(1) },
];

export function Readouts({ stateRef }: { stateRef: React.MutableRefObject<State> }) {
  return <StatGrid stats={STATS} snap={useSampled(stateRef, REST_STATE)} />;
}
