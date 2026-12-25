/**
 * The building seen as a dollhouse: five storeys stacked behind two open facades.
 *
 * Conventions (every storey uses the same ones, in its own local frame, floor top at y = 0)
 *  - Y is up, units are meters. The plan is x ∈ [-6, 6], z ∈ [-4.5, 4.5].
 *  - Solid walls: LEFT (x = -6) and BACK (z = -4.5). The +x and +z facades are open to the camera.
 *  - yaw = 0 faces +Z, yaw = π/2 faces +X.
 *  - The elevator arrives through the door on the left wall.
 *
 * A plan is only data: `pieces.ts` draws it and the navigation grid blocks the same footprints,
 * so nobody walks through what is on screen.
 */
import type { FloorId } from '../../../shared/building.ts';
import { FLOORS } from '../../../shared/building.ts';

export const PLAN = { minX: -6, maxX: 6, minZ: -4.5, maxZ: 4.5 } as const;
/** Floor-to-floor height, slab included. */
export const PITCH = 3.5;
export const SLAB_H = 0.26;
export const ROOM_H = PITCH - SLAB_H;
/** The slab reaches this far past the open facades. */
export const LEDGE = 0.3;
export const BUILDING_H = FLOORS.length * PITCH;

export const storeyY = (floor: FloorId): number => FLOORS.indexOf(floor) * PITCH;

const PI = Math.PI;

export type PieceKind =
  | 'desk'
  | 'ceoDesk'
  | 'roundTable'
  | 'chair'
  | 'sofa'
  | 'armchair'
  | 'marbleTable'
  | 'shelf'
  | 'rack'
  | 'plant'
  | 'planter'
  | 'cabinet'
  | 'flags'
  | 'arcLamp'
  | 'studio'
  | 'counter';

export interface Piece {
  kind: PieceKind;
  x: number;
  z: number;
  yaw?: number;
  /** Footprint in the piece's own frame (w along x, d along z). */
  w: number;
  d: number;
  /** Variant or size, depending on the piece. */
  v?: number;
}

export interface WallItem {
  wall: 'left' | 'back';
  /** Center along the wall (z for the left wall, x for the back wall) and height. */
  u: number;
  y: number;
  w: number;
  h: number;
  kind: 'window' | 'panel' | 'board' | 'roadmap' | 'art' | 'slats' | 'sign';
}

export interface GlassRoom {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Doorway on the front glass (z = maxZ). */
  door: [number, number];
}

export interface StoreyPlan {
  floor: FloorId;
  pieces: Piece[];
  walls: WallItem[];
  glass: GlassRoom | null;
  rugs: { x: number; z: number; w: number; d: number; round?: boolean }[];
  pendants: { x: number; z: number; kind: 'bar' | 'globe'; yaw?: number }[];
}

export const DOOR = { x: PLAN.minX, z: 3.3, w: 1.3, h: 2.25 } as const;

export const DESK = { w: 1.6, d: 0.75, h: 0.74, seatGap: 0.36 } as const;
export const CEO = { w: 2.4, d: 0.95 } as const;

const desk = (x: number, z: number, yaw: number, v = 0): Piece => ({ kind: 'desk', x, z, yaw, w: DESK.w, d: DESK.d, v });
const plant = (x: number, z: number, v: number): Piece => ({ kind: 'plant', x, z, w: 0.5, d: 0.5, v });
const chairs = (x: number, z: number, r: number, n: number, from = 0): Piece[] =>
  Array.from({ length: n }, (_, i) => {
    const a = from + (i / n) * PI * 2;
    return { kind: 'chair' as const, x: x + Math.sin(a) * r, z: z + Math.cos(a) * r, yaw: a + PI, w: 0.5, d: 0.5 };
  });

/**
 * Six desks shared by the four working floors, in the order the engine hands them out: whoever
 * works on the floor sits near the open facade, facing it; the desks behind show their screens.
 */
const DESKS: Piece[] = [desk(-2.5, 2.35, 0, 0), desk(3.0, 2.35, 0, 1), desk(-3.6, -1.55, PI, 2), desk(-1.35, -1.55, PI, 3), desk(-0.05, 2.35, 0, 4), desk(4.95, 2.35, 0, 5)];
const GLASS: GlassRoom = { minX: 1.35, maxX: 6, minZ: -4.5, maxZ: -0.75, door: [1.6, 2.6] };

const meeting: Piece[] = [{ kind: 'roundTable', x: 3.8, z: -2.55, w: 1.6, d: 1.6, v: 0 }, ...chairs(3.8, -2.55, 1.18, 5, 0.3)];

export const STOREYS: Record<FloorId, StoreyPlan> = {
  comando: {
    floor: 'comando',
    pieces: [
      { kind: 'ceoDesk', x: 3.35, z: 0.75, yaw: 0, w: CEO.w, d: CEO.d },
      { kind: 'sofa', x: -2.3, z: -3.3, yaw: 0, w: 2.7, d: 0.95 },
      { kind: 'armchair', x: -4.55, z: -1.75, yaw: PI / 2, w: 0.85, d: 0.85 },
      { kind: 'marbleTable', x: -2.3, z: -1.75, w: 1.2, d: 1.2 },
      { kind: 'roundTable', x: -2.7, z: 2.05, w: 1.5, d: 1.5, v: 1 },
      ...chairs(-2.7, 2.05, 1.12, 5, 0.6),
      { kind: 'shelf', x: -5.78, z: -3.15, yaw: PI / 2, w: 2.1, d: 0.42, v: 1 },
      { kind: 'flags', x: 2.4, z: -3.95, w: 2, d: 0.4 },
      { kind: 'arcLamp', x: -0.2, z: -3.6, w: 0.4, d: 0.4 },
      { kind: 'cabinet', x: 4.6, z: -4.2, w: 1.7, d: 0.5 },
      plant(0.75, -4.0, 0),
      plant(-5.45, 2.15, 1),
      plant(5.55, -2.2, 2),
      plant(0.6, 3.9, 0),
    ],
    walls: [
      { wall: 'back', u: -2.05, y: 1.72, w: 6.3, h: 2.75, kind: 'window' },
      { wall: 'back', u: 3.55, y: 1.62, w: 4.8, h: 3.1, kind: 'slats' },
      { wall: 'left', u: 0.05, y: 1.75, w: 3.1, h: 1.75, kind: 'panel' },
    ],
    glass: null,
    rugs: [
      { x: -2.5, z: -2.05, w: 4.6, d: 3.1 },
      { x: 3.35, z: 0.35, w: 4.2, d: 3.2 },
    ],
    pendants: [
      { x: -2.7, z: 2.05, kind: 'globe' },
    ],
  },
  desenvolvimento: {
    floor: 'desenvolvimento',
    pieces: [...DESKS, ...meeting, { kind: 'rack', x: -5.6, z: -3.55, yaw: PI / 2, w: 1.5, d: 0.7 }, { kind: 'shelf', x: -5.8, z: 1.55, yaw: PI / 2, w: 1.4, d: 0.36, v: 0 }, plant(0.8, -4.0, 0), plant(-5.5, 0.35, 1), plant(5.55, -0.25, 2)],
    walls: [
      { wall: 'back', u: -2.3, y: 1.8, w: 3.0, h: 1.5, kind: 'panel' },
      { wall: 'back', u: 3.7, y: 1.75, w: 2.0, h: 1.25, kind: 'board' },
      { wall: 'left', u: -1.0, y: 1.75, w: 2.0, h: 1.375, kind: 'roadmap' },
    ],
    glass: GLASS,
    rugs: [],
    pendants: [
      { x: -2.5, z: -1.6, kind: 'bar' },
      { x: -1.3, z: 2.2, kind: 'bar' },
      { x: 3.9, z: 2.2, kind: 'bar' },
      { x: 3.8, z: -2.55, kind: 'globe' },
    ],
  },
  vendas: {
    floor: 'vendas',
    pieces: [...DESKS, ...meeting, { kind: 'shelf', x: -5.8, z: -3.2, yaw: PI / 2, w: 1.8, d: 0.36, v: 0 }, { kind: 'planter', x: -5.72, z: 0.6, yaw: PI / 2, w: 2.4, d: 0.42 }, plant(0.8, -4.0, 1), plant(5.55, -0.25, 2)],
    walls: [
      { wall: 'back', u: -2.3, y: 1.72, w: 5.0, h: 2.3, kind: 'window' },
      { wall: 'back', u: 3.7, y: 1.8, w: 2.5, h: 1.4, kind: 'panel' },
      { wall: 'left', u: 0.6, y: 1.95, w: 2.2, h: 1.1, kind: 'art' },
    ],
    glass: GLASS,
    rugs: [],
    pendants: [
      { x: -2.5, z: -1.6, kind: 'bar' },
      { x: -1.3, z: 2.2, kind: 'bar' },
      { x: 3.9, z: 2.2, kind: 'bar' },
      { x: 3.8, z: -2.55, kind: 'globe' },
    ],
  },
  conteudo: {
    floor: 'conteudo',
    pieces: [...DESKS, { kind: 'studio', x: 3.9, z: -2.7, w: 3.4, d: 2.6 }, { kind: 'shelf', x: -5.8, z: -3.2, yaw: PI / 2, w: 1.8, d: 0.36, v: 0 }, plant(0.8, -4.0, 2), plant(-5.5, 0.35, 0), plant(5.55, -0.25, 2)],
    walls: [
      { wall: 'back', u: -2.3, y: 1.8, w: 3.4, h: 1.5, kind: 'board' },
      { wall: 'left', u: -0.7, y: 1.8, w: 2.4, h: 1.35, kind: 'panel' },
    ],
    glass: GLASS,
    rugs: [],
    pendants: [
      { x: -2.5, z: -1.6, kind: 'bar' },
      { x: -1.3, z: 2.2, kind: 'bar' },
      { x: 3.9, z: 2.2, kind: 'bar' },
    ],
  },
  operacao: {
    floor: 'operacao',
    pieces: [
      ...DESKS,
      { kind: 'rack', x: 3.2, z: -4.0, yaw: 0, w: 2.6, d: 0.7 },
      { kind: 'rack', x: 5.55, z: -3.1, yaw: -PI / 2, w: 1.9, d: 0.7 },
      { kind: 'counter', x: -5.6, z: -1.9, yaw: PI / 2, w: 2.6, d: 0.6 },
      plant(0.8, -4.0, 1),
      plant(-5.45, 0.35, 2),
      plant(5.55, -0.25, 0),
    ],
    walls: [
      { wall: 'back', u: -2.3, y: 1.8, w: 3.6, h: 1.5, kind: 'panel' },
      { wall: 'left', u: -1.9, y: 1.95, w: 2.2, h: 1.0, kind: 'art' },
    ],
    glass: GLASS,
    rugs: [],
    pendants: [
      { x: -2.5, z: -1.6, kind: 'bar' },
      { x: -1.3, z: 2.2, kind: 'bar' },
      { x: 3.9, z: 2.2, kind: 'bar' },
    ],
  },
};
