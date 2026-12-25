/**
 * What people can do on each floor: desks, seats, places to stand, the door and what blocks the
 * way. Everything is derived from the drawing plan (building/plan.ts), so the furniture on screen
 * and the furniture people walk around are always the same.
 */
import type { FloorId } from '../../shared/building.ts';
import { CEO, DESK, DOOR as DOORWAY, PLAN, STOREYS, storeyY, type Piece } from './building/plan.ts';
import { NavGrid } from './nav/grid.ts';

export interface Vec2 {
  x: number;
  z: number;
}

/** Axis-aligned footprint on the floor plane. */
export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  tag: string;
}

/** Seat height the seated movements were recorded with. */
export const SEAT_Y = 0.47;

export interface DeskSpot {
  /** AgentSnapshot.deskIndex. */
  index: number;
  piece: Piece;
  yaw: number;
  /** Center of the chair. */
  seat: Vec2;
  /** Standing spot beside the desk. */
  side: Vec2;
  sideYaw: number;
}

export type PoiActivity = 'relax' | 'drink' | 'look' | 'read' | 'phone' | 'idle' | 'work';

export interface Poi {
  id: string;
  /** Walkable point people walk to. */
  approach: Vec2;
  seat?: { x: number; z: number; y: number };
  yaw: number;
  activity: PoiActivity;
  /** How long someone stays, in seconds. */
  dwell: [number, number];
  /** Whoever is free may come here. */
  wander: boolean;
  /** Takes whoever has no desk. */
  overflow: boolean;
}

export interface Door {
  /** Just inside the elevator door. */
  spawn: Vec2;
  /** Inside the elevator. */
  outside: Vec2;
}

export interface Place {
  floor: FloorId;
  /** World height of the floor. */
  y: number;
  desks: DeskSpot[];
  pois: Poi[];
  door: Door;
  /** Where whoever lost the connection waits. */
  exits: Vec2[];
  obstacles: Rect[];
  grid: NavGrid;
}

/** Facing direction (unit vector on the floor) for a yaw. */
export const yawDir = (yaw: number): Vec2 => ({ x: Math.sin(yaw), z: Math.cos(yaw) });
/** Yaw that faces from `from` towards `to`. */
export const yawTowards = (from: Vec2, to: Vec2): number => Math.atan2(to.x - from.x, to.z - from.z);

/** Point in a piece's own frame, on the floor. */
function local(p: Piece, x: number, z: number): Vec2 {
  const c = Math.cos(p.yaw ?? 0);
  const s = Math.sin(p.yaw ?? 0);
  return { x: p.x + x * c + z * s, z: p.z - x * s + z * c };
}

function footprint(p: Piece): Rect {
  const c = Math.abs(Math.cos(p.yaw ?? 0));
  const s = Math.abs(Math.sin(p.yaw ?? 0));
  const w = (p.w * c + p.d * s) / 2;
  const d = (p.w * s + p.d * c) / 2;
  return { minX: p.x - w, maxX: p.x + w, minZ: p.z - d, maxZ: p.z + d, tag: p.kind };
}

const GLASS_T = 0.04;

function obstaclesOf(floor: FloorId): Rect[] {
  const plan = STOREYS[floor];
  // Chairs are where people sit, so they do not block the way to themselves.
  const list = plan.pieces
    .filter((p) => p.kind !== 'chair')
    // The CEO's desk is deeper, and its extra depth reaches over the knees of whoever sits there.
    .map((p) => (p.kind === 'ceoDesk' ? footprint({ ...p, ...local(p, 0, (CEO.d - DESK.d) / 2), d: DESK.d }) : footprint(p)));
  const g = plan.glass;
  if (g) {
    list.push(
      { minX: g.minX - GLASS_T, maxX: g.minX + GLASS_T, minZ: g.minZ, maxZ: g.maxZ, tag: 'glass' },
      { minX: g.minX, maxX: g.door[0], minZ: g.maxZ - GLASS_T, maxZ: g.maxZ + GLASS_T, tag: 'glass' },
      { minX: g.door[1], maxX: g.maxX, minZ: g.maxZ - GLASS_T, maxZ: g.maxZ + GLASS_T, tag: 'glass' },
    );
  }
  return list;
}

const DOOR: Door = { spawn: { x: DOORWAY.x + 0.55, z: DOORWAY.z }, outside: { x: DOORWAY.x - 0.5, z: DOORWAY.z } };

function build(floor: FloorId): Place {
  const plan = STOREYS[floor];
  const obstacles = obstaclesOf(floor);
  const grid = new NavGrid({ bounds: PLAN, obstacles });
  /** Nearest place a body fits, or null when there is none close by. */
  const reach = (x: number, z: number, far = 0.7): Vec2 | null => {
    const p = grid.isWalkable(x, z) ? { x, z } : grid.nearestFree(x, z, far);
    return p;
  };

  const desks: DeskSpot[] = plan.pieces
    .filter((p) => p.kind === 'desk' || p.kind === 'ceoDesk')
    .map((piece, index) => {
      const back = -(DESK.d / 2 + DESK.seatGap);
      const w = piece.kind === 'ceoDesk' ? CEO.w : DESK.w;
      const seat = local(piece, 0, back);
      const side = reach(...xz(local(piece, w / 2 - 0.02, back - 0.1))) ?? seat;
      return { index, piece, yaw: piece.yaw ?? 0, seat, side, sideYaw: yawTowards(side, piece) };
    });

  const pois: Poi[] = [];
  const stand = (id: string, x: number, z: number, yaw: number, activity: PoiActivity, dwell: [number, number] = [6, 11]) => {
    const at = reach(x, z);
    if (at) pois.push({ id, approach: at, yaw, activity, dwell, wander: true, overflow: false });
  };
  const sit = (id: string, seat: Vec2, y: number, yaw: number, from: Vec2, activity: PoiActivity, overflow = false) => {
    const at = reach(from.x, from.z);
    if (at) pois.push({ id, approach: at, seat: { ...seat, y }, yaw, activity, dwell: [10, 18], wander: true, overflow });
  };

  let n = 0;
  for (const p of plan.pieces) {
    const yaw = p.yaw ?? 0;
    if (p.kind === 'sofa') {
      for (const s of [-1, 1]) sit(`sofa-${s}`, local(p, s * 0.72, 0.16), 0.46, yaw, local(p, s * 0.72, p.d / 2 + 0.3), 'relax');
    } else if (p.kind === 'armchair') sit('armchair', local(p, 0, 0.12), 0.46, yaw, local(p, 0, p.d / 2 + 0.35), 'relax');
    else if (p.kind === 'chair') {
      const id = `meeting-${++n}`;
      sit(id, p, SEAT_Y, yaw, local(p, 0, -0.42), 'work', true);
    } else if (p.kind === 'shelf') stand(`shelf-${n}`, ...xz(local(p, 0.2, p.d / 2 + 0.45)), yaw + Math.PI, 'read');
    else if (p.kind === 'counter') stand('coffee', ...xz(local(p, 0, p.d / 2 + 0.45)), yaw + Math.PI * 0.75, 'drink');
    else if (p.kind === 'rack') stand(`rack-${n++}`, ...xz(local(p, 0, p.d / 2 + 0.6)), yaw + Math.PI, 'look');
  }
  plan.walls.forEach((w, i) => {
    const at: [number, number] = w.wall === 'back' ? [w.u, PLAN.minZ + 1.2] : [PLAN.minX + 1.3, w.u];
    if (w.kind === 'window') stand(`window-${i}`, w.u + w.w * 0.3, PLAN.minZ + 0.6, Math.PI, 'look');
    else if (w.kind === 'panel' || w.kind === 'board' || w.kind === 'roadmap') stand(`board-${i}`, ...at, w.wall === 'back' ? Math.PI : -Math.PI / 2, 'look');
  });
  stand('front', 1.25, 3.4, 0.6, 'phone');
  stand('middle', 0.35, 0.35, 0.5, 'drink');
  stand('corner', 5.1, 0.35, 0.8, 'idle');
  stand('hall', -4.6, 0.6, 0.9, 'phone');

  const exits: Vec2[] = [];
  for (const [x, z] of [[-5.2, 2.6], [-4.6, 3.9], [-4.6, 3.1], [-5.3, 4.0], [-3.9, 3.7], [-4.4, 2.3]]) {
    const at = reach(x, z, 0.5);
    if (at && exits.every((e) => Math.hypot(e.x - at.x, e.z - at.z) > 0.55)) exits.push(at);
  }
  return { floor, y: storeyY(floor), desks, pois, door: DOOR, exits, obstacles, grid };
}

const xz = (p: Vec2): [number, number] => [p.x, p.z];

const cache = new Map<FloorId, Place>();

export function placeOf(floor: FloorId): Place {
  let p = cache.get(floor);
  if (!p) cache.set(floor, (p = build(floor)));
  return p;
}
