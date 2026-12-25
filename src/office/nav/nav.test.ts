import { describe, expect, it } from 'vitest';
import { FLOORS } from '../../../shared/building.ts';
import { DESK_COUNT } from '../../../shared/protocol.ts';
import { PLAN, STOREYS } from '../building/plan.ts';
import { placeOf, type Place, type Vec2 } from '../place.ts';
import { AGENT_RADIUS } from './grid.ts';
import { astarCells, findPath } from './astar.ts';

function insideObstacle(place: Place, p: Vec2): string | null {
  for (const o of place.obstacles) if (p.x > o.minX && p.x < o.maxX && p.z > o.minZ && p.z < o.maxZ) return o.tag;
  return null;
}

/** Sample a polyline every 2 cm: nobody may walk through furniture or glass. */
function assertClear(place: Place, start: Vec2, pts: Vec2[], label: string) {
  let prev = start;
  for (const p of pts) {
    const steps = Math.max(1, Math.ceil(Math.hypot(p.x - prev.x, p.z - prev.z) / 0.02));
    for (let i = 0; i <= steps; i++) {
      const at = { x: prev.x + ((p.x - prev.x) * i) / steps, z: prev.z + ((p.z - prev.z) * i) / steps };
      const hit = insideObstacle(place, at);
      if (hit) expect.fail(`${label}: enters ${hit} at (${at.x.toFixed(2)}, ${at.z.toFixed(2)})`);
    }
    prev = p;
  }
}

const targetsOf = (place: Place): { label: string; p: Vec2 }[] => [
  ...place.desks.map((d) => ({ label: `desk ${d.index} seat`, p: d.seat })),
  ...place.desks.map((d) => ({ label: `desk ${d.index} side`, p: d.side })),
  ...place.pois.map((p) => ({ label: `poi ${p.id}`, p: p.approach })),
  ...place.exits.map((p, i) => ({ label: `exit ${i}`, p })),
];

describe.each(FLOORS)('floor %s', (floor) => {
  const place = placeOf(floor);
  const { grid, door } = place;
  const targets = targetsOf(place);

  it('draws every piece inside the plan', () => {
    for (const o of place.obstacles) {
      expect(o.minX, o.tag).toBeGreaterThan(PLAN.minX - 0.05);
      expect(o.maxX, o.tag).toBeLessThan(PLAN.maxX + 0.05);
      expect(o.minZ, o.tag).toBeGreaterThan(PLAN.minZ - 0.05);
      expect(o.maxZ, o.tag).toBeLessThan(PLAN.maxZ + 0.05);
    }
  });

  it('has somewhere to work and somewhere to be for whoever comes', () => {
    expect(place.desks).toHaveLength(floor === 'comando' ? 1 : 6);
    expect(place.exits.length).toBeGreaterThanOrEqual(3);
    expect(place.pois.filter((p) => p.wander).length).toBeGreaterThanOrEqual(6);
    // desks and seats for guests; whoever comes after that waits standing
    expect(place.desks.length + place.pois.length).toBeGreaterThanOrEqual(DESK_COUNT);
  });

  it('keeps every target walkable, apart from each other and reachable from the elevator', () => {
    expect(new Set(place.pois.map((p) => p.id)).size).toBe(place.pois.length);
    expect(grid.isWalkable(door.spawn.x, door.spawn.z)).toBe(true);
    for (const t of targets) {
      expect(grid.isWalkable(t.p.x, t.p.z), `${t.label} at (${t.p.x.toFixed(2)}, ${t.p.z.toFixed(2)})`).toBe(true);
      const res = findPath(grid, door.spawn, t.p);
      expect(res, `no path to ${t.label}`).not.toBeNull();
      const last = res!.points.at(-1)!;
      expect(Math.hypot(last.x - t.p.x, last.z - t.p.z)).toBeLessThan(1e-6);
      assertClear(place, door.spawn, res!.points, t.label);
    }
    const spots = [...place.pois.map((p) => ({ id: p.id, ...(p.seat ?? p.approach) })), ...place.desks.map((d) => ({ id: `desk ${d.index}`, ...d.seat }))];
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id} and ${b.id}`).toBeGreaterThan(AGENT_RADIUS * 2)));
  });

  it('finds paths between arbitrary targets and back to the elevator', () => {
    targets.forEach((a, i) => {
      const b = targets[(i * 7 + 3) % targets.length];
      const res = findPath(grid, a.p, b.p);
      expect(res, `${a.label} -> ${b.label}`).not.toBeNull();
      assertClear(place, a.p, res!.points, `${a.label} -> ${b.label}`);
      expect(findPath(grid, b.p, door.spawn), `${b.label} -> door`).not.toBeNull();
    });
  });

  it('stops people at the glass, except in the doorway', () => {
    const g = STOREYS[floor].glass;
    if (!g) return;
    expect(grid.isWalkable(g.minX, -2)).toBe(false);
    expect(grid.isWalkable((g.door[1] + g.maxX) / 2, g.maxZ)).toBe(false);
    expect(grid.isWalkable((g.door[0] + g.door[1]) / 2, g.maxZ)).toBe(true);
  });
});

describe('A* navigation', () => {
  const { grid, desks, door } = placeOf('desenvolvimento');

  it('moves cell by cell without cutting corners or entering blocked cells', () => {
    for (const t of targetsOf(placeOf('desenvolvimento'))) {
      const cells = astarCells(grid, grid.colOf(door.spawn.x), grid.rowOf(door.spawn.z), grid.colOf(t.p.x), grid.rowOf(t.p.z))!;
      cells.forEach((idx, i) => {
        expect(grid.blocked[idx]).toBe(0);
        if (!i) return;
        const [c, r] = [idx % grid.cols, Math.floor(idx / grid.cols)];
        const [pc, pr] = [cells[i - 1] % grid.cols, Math.floor(cells[i - 1] / grid.cols)];
        expect(Math.max(Math.abs(c - pc), Math.abs(r - pr))).toBe(1);
        if (c !== pc && r !== pr) expect(grid.isFreeCell(c, pr) && grid.isFreeCell(pc, r)).toBe(true);
      });
    }
  });

  it('recovers when the start point is inside a blocked cell', () => {
    expect(findPath(grid, { x: desks[0].piece.x, z: desks[0].piece.z }, door.spawn)).not.toBeNull();
  });

  it('returns null for unreachable goals outside the floor', () => {
    expect(astarCells(grid, 0, 0, grid.cols + 5, 0)).toBeNull();
  });
});
