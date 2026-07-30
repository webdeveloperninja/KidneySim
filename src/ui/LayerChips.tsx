/**
 * Toggle chips for what's drawn on the stage.
 *
 * Deliberately the same shape as the library switcher above them, because they
 * behave the same way — click a chip, the view changes — but each one is
 * independently on or off rather than one-of-many, so an off chip is drawn
 * hollow and struck through rather than merely unselected.
 */
export interface ChipDef<T extends string> {
  id: T;
  name: string;
  hue: string;
}

export function LayerChips<T extends string>({
  label, note, chips, visible, onToggle, onAll,
}: {
  label: string;
  /** One line under the chips, for saying what toggling does NOT do. */
  note?: string;
  chips: readonly ChipDef<T>[];
  visible: Record<T, boolean>;
  onToggle: (id: T) => void;
  /** Show-everything reset, offered only when something is hidden. */
  onAll?: () => void;
}) {
  const anyHidden = chips.some((c) => !visible[c.id]);

  return (
    <section className="layer-chips" aria-label={label}>
      <div className="layer-chips-head">
        <span className="layer-chips-label">{label}</span>
        {anyHidden && onAll && (
          <button className="layer-chips-all" type="button" onClick={onAll}>
            show all
          </button>
        )}
      </div>
      <div className="layer-chips-list">
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            className={visible[c.id] ? 'layer-chip is-on' : 'layer-chip'}
            style={{ ['--accent' as string]: c.hue }}
            aria-pressed={visible[c.id]}
            onClick={() => onToggle(c.id)}
          >
            <span className="layer-chip-dot" aria-hidden="true" />
            {c.name}
          </button>
        ))}
      </div>
      {note && <p className="layer-chips-note">{note}</p>}
    </section>
  );
}
