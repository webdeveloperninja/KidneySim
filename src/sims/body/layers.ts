/**
 * Which parts of the body are on screen.
 *
 * Purely a view: hiding a layer changes nothing in the model. A hidden kidney is
 * still filtering, still setting your bicarbonate, still showing up in the
 * readouts — it just isn't drawn. That distinction matters enough that the rail
 * says so out loud, because "hide kidney" and "kidney health 0%" are two very
 * different things sitting two inches apart.
 *
 * What it IS good for: stripping the diagram down to one system at a time. Turn
 * off everything but the lungs and you have a clean respiratory plate; turn off
 * the labels too and you have something you can screenshot.
 */

export type LayerId = 'body' | 'heart' | 'lungs' | 'kidney' | 'urinary' | 'beaker' | 'labels';

export interface LayerDef {
  id: LayerId;
  name: string;
  hue: string;
}

export const LAYERS: readonly LayerDef[] = [
  { id: 'body', name: 'Figure', hue: 'var(--ink-2)' },
  { id: 'heart', name: 'Heart', hue: 'var(--arterial)' },
  { id: 'lungs', name: 'Lungs', hue: 'var(--air)' },
  { id: 'kidney', name: 'Kidney', hue: 'var(--filtrate)' },
  { id: 'urinary', name: 'Bladder', hue: 'var(--urine)' },
  { id: 'beaker', name: 'Beaker', hue: 'var(--urine)' },
  { id: 'labels', name: 'Labels', hue: 'var(--ink-2)' },
];

export type LayerVisibility = Record<LayerId, boolean>;

export const ALL_VISIBLE: LayerVisibility = {
  body: true, heart: true, lungs: true, kidney: true,
  urinary: true, beaker: true, labels: true,
};

/**
 * Which layer owns each flow segment — vessels, and the grains riding them, hide
 * with the organ they serve.
 *
 * The great vessels are deliberately absent from this table. The aorta, the vena
 * cava and the systemic bed belong to no single organ and are the spine the rest
 * of the diagram hangs off; hiding them would leave the remaining organs floating
 * unconnected. Anything not listed here is always drawn.
 */
export const SEGMENT_LAYER: Readonly<Record<string, LayerId>> = {
  // pulmonary circuit
  pulmTrunk: 'lungs',
  pulmArteryR: 'lungs',
  pulmArteryL: 'lungs',
  capR: 'lungs',
  capL: 'lungs',
  pulmVeinR: 'lungs',
  pulmVeinL: 'lungs',
  // renal circuit and the nephron
  renalArtery: 'kidney',
  afferent: 'kidney',
  efferent: 'kidney',
  filtrate: 'kidney',
  tubuleLoop: 'kidney',
  tubuleDistal: 'kidney',
  collecting: 'kidney',
  peritubular: 'kidney',
  renalVein: 'kidney',
  // excretory
  ureter: 'urinary',
};

/** Segment ids to suppress, given what's currently visible. */
export function hiddenSegments(visible: LayerVisibility): Set<string> {
  const out = new Set<string>();
  for (const [segId, layer] of Object.entries(SEGMENT_LAYER)) {
    if (!visible[layer]) out.add(segId);
  }
  return out;
}
