import type { SimModule } from '../engine/sim';

/**
 * The library switcher. Sits at the top of every sim's rail, above its title,
 * so moving between simulations is one click from wherever you are.
 */
export function SimPicker({
  sims, activeId, onSelect,
}: {
  sims: readonly SimModule[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <nav className="sim-picker" aria-label="Simulations">
      <span className="sim-picker-label">Model library</span>
      <div className="sim-picker-list">
        {sims.map((s) => (
          <button
            key={s.id}
            type="button"
            className={s.id === activeId ? 'sim-chip is-active' : 'sim-chip'}
            style={{ ['--accent' as string]: s.accent }}
            aria-current={s.id === activeId ? 'page' : undefined}
            onClick={() => onSelect(s.id)}
          >
            <span className="sim-chip-dot" aria-hidden="true" />
            {s.name}
          </button>
        ))}
      </div>
    </nav>
  );
}
