import { useCallback, useEffect, useState } from 'react';
import { BEAKER_CAPACITY_ML, realTimeLabel, type Collector } from '../render/reservoir';

/**
 * Start/stop for the specimen beaker.
 *
 * The Collector is a plain mutable object stepped by the render loop, so this
 * samples it on an interval the way Readouts samples sim state — and re-syncs
 * immediately after a click so the button never lags the press. It also has to
 * poll rather than only react to clicks: the beaker stops itself at capacity,
 * and the button has to notice.
 */
export function Collection({ collector }: { collector: Collector }) {
  const [snap, setSnap] = useState({ volumeMl: 0, collecting: false, full: false, simMinutes: 0 });

  const sync = useCallback(() => {
    setSnap({
      volumeMl: collector.volumeMl,
      collecting: collector.collecting,
      full: collector.full,
      simMinutes: collector.simMinutes,
    });
  }, [collector]);

  useEffect(() => {
    const id = setInterval(sync, 140);
    return () => clearInterval(id);
  }, [sync]);

  const act = (fn: (c: Collector) => void) => () => {
    fn(collector);
    sync();
  };

  const pct = Math.round((snap.volumeMl / BEAKER_CAPACITY_ML) * 100);

  return (
    <section className="collect" aria-label="Urine collection">
      <div className="collect-head">
        <span className="collect-title">Collection</span>
        <span className="collect-vol">
          {Math.round(snap.volumeMl)}
          <i> / {BEAKER_CAPACITY_ML} mL</i>
        </span>
      </div>

      <div
        className="collect-bar"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Beaker fill"
      >
        <span style={{ width: `${pct}%` }} />
      </div>

      <div className="collect-actions">
        {snap.full ? (
          <button
            className="btn btn-primary"
            type="button"
            onClick={act((c) => { c.empty(); c.start(); })}
          >
            Empty &amp; restart
          </button>
        ) : (
          <button
            className="btn btn-primary"
            type="button"
            aria-pressed={snap.collecting}
            onClick={act((c) => (c.collecting ? c.stop() : c.start()))}
          >
            {snap.collecting ? 'Stop collection' : 'Start collection'}
          </button>
        )}
        <button
          className="btn"
          type="button"
          disabled={snap.volumeMl === 0}
          onClick={act((c) => c.empty())}
        >
          Empty
        </button>
      </div>

      <p className="collect-note">
        {snap.volumeMl > 0
          ? `≙ ${realTimeLabel(snap.simMinutes)} of real kidney output`
          : 'Runs at ×500 real time'}
      </p>
    </section>
  );
}
