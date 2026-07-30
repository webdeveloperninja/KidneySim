import type { SimModule } from '../../engine/sim';
import { BodyRoot } from './Root';

export const body: SimModule = {
  id: 'body',
  name: 'One Body',
  title: 'One Body',
  kicker: 'Specimen · live',
  tagline: 'Heart, lungs and kidney on one circuit. Break any of them and watch the other two answer.',
  accent: '#d1344b',
  Root: BodyRoot,
};
