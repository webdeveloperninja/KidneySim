/**
 * The instrument strip under the stage: one card per reported quantity, colour
 * banded by what family it belongs to. Shared by every sim so the numbers always
 * live in the same place on screen.
 */
export interface Stat<S> {
  label: string;
  /** CSS colour for the card's top band — use the palette vars. */
  hue: string;
  unit: string;
  note: string;
  value: (s: S) => string;
  /** optional alarm state, for values that can go clinically wrong */
  alarm?: (s: S) => boolean;
}

export function StatGrid<S>({ stats, snap }: { stats: readonly Stat<S>[]; snap: S }) {
  return (
    <section className="readouts" aria-label="Readouts" aria-live="off">
      <div className="stat-grid" style={{ ['--stat-count' as string]: stats.length }}>
        {stats.map((st) => (
          <div
            className={st.alarm?.(snap) ? 'stat is-alarm' : 'stat'}
            key={st.label}
            style={{ ['--hue' as string]: st.hue }}
          >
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
