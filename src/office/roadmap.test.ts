import { describe, expect, it } from 'vitest';
import { roadmapLines } from './building/roadmap.ts';
import { DEFAULT_MAP_ID, MAPS } from './maps/index.ts';

describe('roadmap board + maps registry', () => {
  it('only the office map is playable; the rest are roadmap entries', () => {
    expect(MAPS.filter((m) => m.status === 'available').map((m) => m.id)).toEqual([DEFAULT_MAP_ID]);
    expect(MAPS.filter((m) => m.status === 'planned').map((m) => m.id)).toEqual(['futuristic', 'house', 'spaceship']);
  });

  it('board shows the path of a website, ending with the director', () => {
    const pt = roadmapLines('pt-BR');
    expect(pt).toHaveLength(9);
    expect(pt[0]).toEqual({ who: 'Coordenação', what: 'entende o pedido' });
    expect(pt[8]).toEqual({ who: 'Diretor', what: 'aprova a publicação' });
    expect(roadmapLines('en').every((l) => l.who && l.what)).toBe(true);
  });
});
