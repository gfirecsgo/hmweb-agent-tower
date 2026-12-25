/** HMWEB: the light color that tells one floor of the building from the next. */
import type { FloorId } from '../../shared/building.ts';
import { BRAND } from './materials.ts';

export const FLOOR_STYLES: Record<FloorId, { accent: string }> = {
  comando: { accent: BRAND },
  desenvolvimento: { accent: '#8c9bff' },
  vendas: { accent: '#ffb547' },
  conteudo: { accent: '#ff82ab' },
  operacao: { accent: '#62d694' },
};
