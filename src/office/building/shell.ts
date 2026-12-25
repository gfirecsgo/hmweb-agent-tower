/** Structure of the building: slabs, walls, tower, plaza and trees (Kit instancing). */
import type { FloorId } from '../../../shared/building.ts';
import type { Kit } from './kit.ts';
import { BRAND } from '../materials.ts';
import { mulberry32 } from '../util/random.ts';
import { drawPiece, leaves, pendant } from './pieces.ts';
import { BUILDING_H, DOOR, LEDGE, PITCH, PLAN, ROOM_H, SLAB_H, type StoreyPlan, type WallItem } from './plan.ts';

export const NAVY = '#14213a';
const FRAME = '#1a2232';
const WALL = '#6f6a66';
const WARM = '#ffc27a';
const W = PLAN.maxX - PLAN.minX;
const D = PLAN.maxZ - PLAN.minZ;
export const TOWER = { minX: PLAN.maxX + LEDGE, maxX: PLAN.maxX + LEDGE + 2.5, minZ: PLAN.minZ - 0.3, maxZ: PLAN.minZ + 2.9, h: BUILDING_H + 0.9 } as const;

/** Wall segments around the windows of one wall, as [from, to, bottom, top]. */
function wallParts(from: number, to: number, windows: WallItem[]): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  let at = from;
  for (const w of [...windows].sort((a, b) => a.u - b.u)) {
    const l = w.u - w.w / 2;
    const r = w.u + w.w / 2;
    if (l > at) out.push([at, l, 0, ROOM_H]);
    out.push([l, r, 0, w.y - w.h / 2], [l, r, w.y + w.h / 2, ROOM_H]);
    at = r;
  }
  if (to > at) out.push([at, to, 0, ROOM_H]);
  return out.filter(([a, b, c, d]) => b - a > 0.01 && d - c > 0.01);
}

/** One storey in its local frame. */
export function buildStorey(kit: Kit, plan: StoreyPlan, accent: string, top: boolean): void {
  const T = 0.18;
  // slab with light on both open edges
  kit.box('satin', NAVY, W + LEDGE * 2, SLAB_H, D + LEDGE * 2, 0, -SLAB_H / 2 - 0.012, 0);
  kit.box('glow', accent, W + LEDGE * 2, 0.022, 0.02, 0, -0.05, PLAN.maxZ + LEDGE + 0.004);
  kit.box('glow', accent, 0.02, 0.022, D + LEDGE * 2 - 3.1, PLAN.maxX + LEDGE + 0.004, -0.05, 1.55);
  // walls
  for (const [a, b, lo, hi] of wallParts(PLAN.minX, PLAN.maxX, plan.walls.filter((i) => i.wall === 'back' && i.kind === 'window'))) kit.box('matte', WALL, b - a, hi - lo, T, (a + b) / 2, (lo + hi) / 2, PLAN.minZ - T / 2);
  const door = { from: DOOR.z - DOOR.w / 2, to: DOOR.z + DOOR.w / 2 };
  for (const [a, b, lo, hi] of [
    [PLAN.minZ - T, door.from, 0, ROOM_H],
    [door.from, door.to, DOOR.h, ROOM_H],
    [door.to, PLAN.maxZ + LEDGE, 0, ROOM_H],
  ])
    kit.box('matte', WALL, T, hi - lo, b - a, PLAN.minX - T / 2, (lo + hi) / 2, (a + b) / 2);
  // post that closes the side wall at the open facade
  kit.box('satin', NAVY, 0.3, PITCH, 0.3, PLAN.minX - 0.12, PITCH / 2 - SLAB_H, PLAN.maxZ + LEDGE - 0.12);
  // elevator: steel leaves, dark frame, call light
  kit.box('metal', '#7d8796', 0.04, DOOR.h, DOOR.w, PLAN.minX - 0.1, DOOR.h / 2, DOOR.z);
  kit.box('satin', '#0a0d14', 0.05, DOOR.h, 0.02, PLAN.minX - 0.085, DOOR.h / 2, DOOR.z);
  for (const s of [-1, 1]) kit.box('satin', FRAME, 0.06, DOOR.h + 0.08, 0.08, PLAN.minX + 0.02, DOOR.h / 2, DOOR.z + s * (DOOR.w / 2 + 0.02));
  kit.box('satin', FRAME, 0.06, 0.1, DOOR.w + 0.16, PLAN.minX + 0.02, DOOR.h + 0.05, DOOR.z);
  kit.box('glow', accent, 0.012, 0.03, 0.34, PLAN.minX + 0.055, DOOR.h + 0.05, DOOR.z);
  // cove light along the ceiling and skirting
  const cy = ROOM_H - 0.09;
  kit.box('satin', '#2a2320', W, 0.1, 0.22, 0, ROOM_H - 0.05, PLAN.minZ + 0.11, { cast: false });
  kit.box('satin', '#2a2320', 0.22, 0.1, D, PLAN.minX + 0.11, ROOM_H - 0.05, 0, { cast: false });
  kit.box('glow', WARM, W - 0.3, 0.018, 0.02, 0.1, cy, PLAN.minZ + 0.235);
  kit.box('glow', WARM, 0.02, 0.018, D - 0.3, PLAN.minX + 0.235, cy, 0.1);
  kit.box('satin', '#201a18', W, 0.09, 0.02, 0, 0.045, PLAN.minZ + 0.01, { cast: false });
  kit.box('satin', '#201a18', 0.02, 0.09, door.from - PLAN.minZ, PLAN.minX + 0.01, 0.045, (door.from + PLAN.minZ) / 2, { cast: false });
  // panel joints on the walls
  for (let x = PLAN.minX + 1.2; x < PLAN.maxX; x += 1.2) kit.box('matte', '#55514e', 0.012, ROOM_H - 0.12, 0.006, x, ROOM_H / 2, PLAN.minZ + 0.003, { cast: false, detail: true });
  for (let z = PLAN.minZ + 1.2; z < door.from; z += 1.2) kit.box('matte', '#55514e', 0.006, ROOM_H - 0.12, 0.012, PLAN.minX + 0.003, ROOM_H / 2, z, { cast: false, detail: true });

  for (const item of plan.walls) wallItem(kit, item, accent);
  if (plan.glass) glassFrames(kit, plan);
  for (const p of plan.pieces) drawPiece(kit, p);
  for (const l of plan.pendants) pendant(kit, l.kind, l.x, l.z, top ? ROOM_H : ROOM_H, l.yaw);
}

function wallItem(kit: Kit, i: WallItem, accent: string): void {
  // local frame: +z into the room
  if (i.wall === 'back') kit.push(i.u, i.y, PLAN.minZ, 0);
  else kit.push(PLAN.minX, i.y, i.u, Math.PI / 2);
  switch (i.kind) {
    case 'window': {
      const n = Math.max(2, Math.round(i.w / 1.25));
      for (let k = 0; k <= n; k++) kit.box('satin', FRAME, 0.055, i.h, 0.12, -i.w / 2 + (k * i.w) / n, 0, -0.03);
      for (const s of [-1, 1]) kit.box('satin', FRAME, i.w + 0.06, 0.06, 0.14, 0, (s * i.h) / 2, -0.03);
      break;
    }
    case 'panel':
      kit.rbox('satin', '#0d121c', i.w + 0.14, i.h + 0.14, 0.09, 0.03, 0, 0, 0.05);
      kit.box('glow', accent, i.w * 0.9, 0.012, 0.012, 0, -i.h / 2 - 0.09, 0.03);
      break;
    case 'board':
    case 'roadmap':
      kit.rbox('satin', '#3a4150', i.w + 0.07, i.h + 0.07, 0.035, 0.012, 0, 0, 0.02);
      break;
    case 'art':
      kit.rbox('satin', '#12100f', i.w + 0.06, i.h + 0.06, 0.04, 0.01, 0, 0, 0.022);
      break;
    case 'slats': {
      const n = Math.round(i.w / 0.11);
      kit.box('satin', '#1d1613', i.w, i.h, 0.02, 0, 0, 0.012);
      for (let k = 0; k < n; k++) {
        const x = -i.w / 2 + ((k + 0.5) * i.w) / n;
        if (k === Math.round(n * 0.12) || k === Math.round(n * 0.88)) kit.box('glow', BRAND, 0.02, i.h - 0.1, 0.02, x, 0, 0.035);
        else kit.box('satin', '#6b4630', 0.062, i.h, 0.045, x, 0, 0.042, { cast: false });
      }
      break;
    }
    case 'sign':
      break;
  }
  kit.pop();
}

/** Black mullions of the glass room; the panes are drawn by <Glass/>. */
function glassFrames(kit: Kit, plan: StoreyPlan): void {
  const g = plan.glass!;
  const h = ROOM_H - 0.02;
  const bar = (x: number, z: number) => kit.box('satin', '#10141c', 0.05, h, 0.05, x, h / 2, z);
  for (const x of [g.minX, g.door[0] - 0.02, g.door[1], (g.door[1] + g.maxX) / 2, g.maxX - 0.02]) bar(x, g.maxZ);
  bar(g.minX, (g.minZ + g.maxZ) / 2);
  for (const y of [0.03, 2.3, h - 0.03]) {
    kit.box('satin', '#10141c', g.maxX - g.minX, 0.05, 0.05, (g.minX + g.maxX) / 2, y === 0.03 ? 0.012 : y, g.maxZ, { cast: false });
    kit.box('satin', '#10141c', 0.05, 0.05, g.maxZ - g.minZ, g.minX, y === 0.03 ? 0.012 : y, (g.minZ + g.maxZ) / 2, { cast: false });
  }
  kit.cyl('metal', '#c8ccd4', 0.012, 0.012, 0.5, g.door[1] - 0.12, 1.05, g.maxZ + 0.05, { seg: 8 });
}

/** Roof line over the walls of the top floor, open above the rooms. In the building's frame. */
export function buildRoof(kit: Kit): void {
  const y = BUILDING_H;
  kit.box('satin', NAVY, W + LEDGE + 0.4, 0.3, 0.75, 0, y - SLAB_H + 0.02, PLAN.minZ - 0.02);
  kit.box('satin', NAVY, 0.75, 0.3, D + LEDGE + 0.4, PLAN.minX - 0.02, y - SLAB_H + 0.02, 0.05);
  kit.box('glow', BRAND, 0.02, 0.022, D + LEDGE, PLAN.minX + 0.36, y - 0.2, 0.05);
  kit.box('glow', BRAND, W + LEDGE, 0.022, 0.02, 0.1, y - 0.2, PLAN.minZ + 0.36);
}

/** Tower and plaza, in the building's frame. */
export function buildShell(kit: Kit): void {
  // tower
  const t = TOWER;
  const tw = t.maxX - t.minX;
  const td = t.maxZ - t.minZ;
  const cx = (t.minX + t.maxX) / 2;
  const cz = (t.minZ + t.maxZ) / 2;
  kit.box('satin', '#1b2a47', tw, t.h, td, cx, t.h / 2 - 0.3, cz);
  for (let k = 1; k < 12; k++) {
    const yy = (k * t.h) / 12 - 0.3;
    kit.box('satin', '#070c16', tw + 0.012, 0.022, td + 0.012, cx, yy, cz, { cast: false });
  }
  for (const s of [-0.18, 0.24]) kit.box('satin', '#070c16', 0.02, t.h, td + 0.012, cx + s * tw, t.h / 2 - 0.3, cz, { cast: false });
  // light lines on the two visible faces
  kit.box('glow', BRAND, 0.03, 9.6, 0.02, cx - 0.62, 7.4, t.maxZ + 0.012);
  kit.box('glow', BRAND, 0.022, 6.2, 0.02, cx + 0.1, 5.4, t.maxZ + 0.012);
  kit.box('glow', BRAND, 0.022, 3.1, 0.02, cx + 0.72, 8.6, t.maxZ + 0.012);
  kit.box('glow', BRAND, 0.02, 12, 0.022, t.maxX + 0.012, 8.4, cz + 0.7);
  kit.box('satin', NAVY, tw + 0.2, 0.18, td + 0.2, cx, t.h - 0.25, cz);

  // plaza: two steps with a light line, planters and trees
  const px = 1.1;
  const pz = 0.6;
  kit.rbox('satin', '#1a2740', 23, 0.3, 17, 0.14, px, -0.55, pz);
  kit.box('glow', BRAND, 20.5, 0.022, 0.02, px, -0.5, pz + 8.505);
  kit.box('glow', BRAND, 0.02, 0.022, 14.5, px + 11.505, -0.5, pz);
  kit.rbox('satin', '#1f2d48', 25.5, 0.3, 19.5, 0.14, px, -0.85, pz);
  const trees: [number, number, number][] = [
    [-7.7, 6.6, 1],
    [-8.9, 4.2, 1.25],
    [-7.9, 1.0, 0.9],
    [10.4, -0.4, 1.15],
    [11.2, 2.2, 0.85],
    [10.6, -3.6, 1.3],
  ];
  trees.forEach(([x, z, k], i) => tree(kit, x, z, k, i));
  const rng = mulberry32(41);
  for (let i = 0; i < 26; i++) {
    const right = i % 2 === 0;
    const x = right ? 9.4 + rng() * 2.4 : -9.4 + rng() * 2.4;
    const z = right ? -4.5 + rng() * 8 : -0.5 + rng() * 8;
    leaves(kit, rng, x, -0.42, z, 0.5 + rng() * 0.45, 9, 0.9);
    if (i % 3 === 0) kit.sphere('glow', '#ffb95e', 0.05, 0.05, 0.05, x + 0.2, -0.3, z + 0.25, { seg: 8 });
  }
}

function tree(kit: Kit, x: number, z: number, k: number, seed: number): void {
  const rng = mulberry32(500 + seed);
  const y = -0.4;
  const h = 2.0 * k;
  kit.cyl('matte', '#4a3524', 0.05 * k, 0.1 * k, h, x, y + h / 2, z, { seg: 9 });
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + rng();
    kit.push(x, y + h * (0.7 + rng() * 0.25), z, a);
    kit.cyl('matte', '#4a3524', 0.02 * k, 0.04 * k, 0.9 * k, 0, 0.36 * k, 0.28 * k, { seg: 6, rx: 0.7 });
    kit.pop();
  }
  // foliage: many small leaves in clumps, warmer where the ground light reaches them
  for (let i = 0; i < 46; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 1.05 * k;
    const yy = y + h + (rng() - 0.2) * 1.7 * k * (1.1 - r / (1.5 * k));
    const low = yy < y + h + 0.3 * k;
    const cx = x + Math.cos(a) * r;
    const cz = z + Math.sin(a) * r;
    for (let j = 0; j < 9; j++) {
      const c = (low ? ['#8a7a35', '#a88a3a', '#6d7433'] : ['#2f5a34', '#3f7040', '#24492b'])[(i + j) % 3];
      kit.sphere('foliage', c, 0.13 * k, 0.03 * k, 0.09 * k, cx + (rng() - 0.5) * 0.5 * k, yy + (rng() - 0.5) * 0.4 * k, cz + (rng() - 0.5) * 0.5 * k, { seg: 6, rx: rng() * 3, ry: rng() * 6, cast: j === 0 });
    }
  }
  kit.sphere('glow', '#ffb95e', 0.07, 0.05, 0.07, x + 0.25, y + 0.06, z + 0.3, { seg: 8 });
}

export type { FloorId };
