import { Sparkline } from './Sparkline';

/**
 * One live trace in the right-hand column: title, current value, the sparkline,
 * and a footer saying what normal looks like. The footer is doing real teaching
 * work — a number is meaningless until you know what it should be.
 */
export function GraphCard({
  title, value, unit, hue, line, samplesRef, baseline, min, max, foot, alarm = false,
}: {
  title: string;
  value: string;
  unit: string;
  /** CSS colour for the card's top band — a `var(--…)` is fine here. */
  hue: string;
  /** Literal hex for the trace: it is drawn on a canvas, which can't read CSS vars. */
  line: string;
  samplesRef: React.MutableRefObject<number[]>;
  /** dashed reference line at the healthy value */
  baseline?: number;
  /** bottom of the y axis — leave unset for quantities that start at zero */
  min?: number;
  /** top of the y axis */
  max: number;
  foot: string;
  alarm?: boolean;
}) {
  return (
    <div className={alarm ? 'graph-card is-alarm' : 'graph-card'} style={{ ['--hue' as string]: hue }}>
      <div className="graph-head">
        <span className="graph-title">{title}</span>
        <span className="graph-val">{value}<i>{unit}</i></span>
      </div>
      <Sparkline samplesRef={samplesRef} color={line} baseline={baseline} min={min} max={max} />
      <div className="graph-foot">{foot}</div>
    </div>
  );
}
