import { useSampled } from '../../ui/useSampled';
import { REST_STATE, type State } from './model';
import { oxyTint } from './palette';

/**
 * The breath-hold readout: a timer, the two numbers that matter while you are
 * holding, and a bar for the urge to breathe.
 *
 * It lives in the DOM rather than on the canvas, in the stage's bottom-right
 * corner. The canvas version fought the beaker and the bladder gauge for design
 * space and lost; the DOM can just sit in a corner and reflow. It is still in
 * frame for a screenshot, which was the only reason to want it on the canvas.
 *
 * The timer counts SIMULATED seconds — gas exchange runs at ×6 — which is why it
 * moves faster than a stopwatch and why the rail says so.
 */
export function BreathHoldHud({ stateRef }: { stateRef: React.MutableRefObject<State> }) {
  const s = useSampled(stateRef, REST_STATE, 100);
  if (!s.holding) return null;

  const tint = hex(oxyTint(s.sao2));
  const breaking = s.urge > 0.99;

  return (
    <div className="hold-hud" style={{ ['--tint' as string]: tint }} aria-live="polite">
      <div className="hold-hud-time">{formatHold(s.holdSeconds)}</div>
      <div className="hold-hud-stats">
        <span>SaO₂ <b>{(s.sao2 * 100).toFixed(0)}%</b></span>
        <span>PaCO₂ <b>{Math.round(s.paco2)}</b></span>
        <span>pH <b>{s.ph.toFixed(2)}</b></span>
      </div>
      <div className="hold-hud-bar">
        <span style={{ width: `${s.urge * 100}%` }} data-breaking={breaking || undefined} />
      </div>
      <div className="hold-hud-note">
        {breaking ? 'Breaking point — CO₂ is the alarm, not O₂' : 'Urge to breathe'}
      </div>
    </div>
  );
}

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

function formatHold(seconds: number): string {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, '0')}`;
}
