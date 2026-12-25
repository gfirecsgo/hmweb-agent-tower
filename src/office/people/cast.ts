/**
 * Who plays whom. The seven employees have a fixed appearance; any other session gets a stable
 * one from the same cast (never the CEO's). The models are generic characters from Microsoft
 * Rocketbox (MIT, see ATTRIBUTIONS.md).
 */
import { hashString } from '../util/random.ts';

export interface CastMember {
  /** File in public/pessoas, without the extension. */
  model: string;
  /** Which set of movements fits the body. */
  body: 'm' | 'f';
  sunglasses?: boolean;
}

const CAST: Record<string, CastMember> = {
  'hermes:ceo': { model: 'ceo', body: 'm', sunglasses: true },
  'hermes:development': { model: 'desenvolvimento', body: 'm' },
  'hermes:revisao': { model: 'revisao', body: 'f' },
  'hermes:prospeccao': { model: 'prospeccao', body: 'm' },
  'hermes:vendas': { model: 'vendas', body: 'f' },
  'hermes:conteudo': { model: 'conteudo', body: 'f' },
  'hermes:operacao': { model: 'operacao', body: 'm' },
};
const EXTRAS = Object.values(CAST).filter((c) => c.model !== 'ceo');

export function castFor(key: string): CastMember {
  return CAST[key] ?? EXTRAS[hashString(key) % EXTRAS.length];
}
