import { useState, type ReactNode } from 'react';

/**
 * The chrome every simulation wears: control rail, stage, live-trace column and
 * the readout strip beneath. It owns the responsive behaviour too — below 940px
 * the rail becomes a drawer with its own tab and scrim.
 *
 * Sims fill the slots and otherwise stay out of the layout's way, which is what
 * makes two very different simulations feel like one instrument.
 */
export function SimLayout({
  picker, viewChips, kicker, title, tagline, controls, graphs, stage, panel,
}: {
  /** The library switcher, from the shell. */
  picker: ReactNode;
  /**
   * View toggles, sitting with the switcher above the title because they are the
   * same kind of control: they change what you are looking at, not what the
   * model is doing.
   */
  viewChips?: ReactNode;
  kicker: string;
  title: string;
  tagline: string;
  /** Rail body: sliders, toggles, whatever this sim is driven by. */
  controls: ReactNode;
  /** Right-hand column of live traces. */
  graphs: ReactNode;
  /** The canvas, plus any overlays it wants (legend, zoom tab). */
  stage: ReactNode;
  /** The readout strip under the stage. */
  panel: ReactNode;
}) {
  const [railOpen, setRailOpen] = useState(false);

  return (
    <div className={railOpen ? 'app controls-open' : 'app'}>
      <button
        className="controls-tab"
        type="button"
        aria-controls="simulation-controls"
        aria-expanded={railOpen}
        onClick={() => setRailOpen(true)}
      >
        <span aria-hidden="true" />
        Controls
      </button>
      <button
        className="rail-scrim"
        type="button"
        aria-label="Close controls"
        onClick={() => setRailOpen(false)}
      />

      <aside className="rail" id="simulation-controls">
        <button
          className="rail-close"
          type="button"
          aria-label="Close controls"
          onClick={() => setRailOpen(false)}
        >
          ×
        </button>

        {picker}
        {viewChips}

        <header className="rail-head">
          <span className="rail-kicker">{kicker}</span>
          <h1 className="rail-title">{title}</h1>
          <p className="rail-sub">{tagline}</p>
        </header>

        {controls}
      </aside>

      <aside className="graphs-col">{graphs}</aside>

      <main className="stage">{stage}</main>

      <footer className="panel">{panel}</footer>
    </div>
  );
}
