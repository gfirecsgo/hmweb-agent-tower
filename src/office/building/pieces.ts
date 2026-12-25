/** Furniture of the building, drawn from the plan with the instancing Kit. */
import type { Kit } from './kit.ts';
import { PALETTE } from '../materials.ts';
import { mulberry32 } from '../util/random.ts';
import { DESK, type Piece } from './plan.ts';

const TOP = '#a97c52';
const TOP_DARK = '#5a4030';
const BODY = '#26334c';
const BODY_SOFT = '#324161';
const SEAT = '#26344f';
const BRASS = '#b99763';
const WARM = '#ffcf94';
const LEAF = ['#3f7a45', '#4f8d4e', '#2f6a3c', '#5e9a55', '#38703f'];
const LEATHER = '#2c4168';

/** Ergonomic task chair, facing local +z. */
export function taskChair(kit: Kit, big = false): void {
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    kit.box('satin', '#2a303c', 0.045, 0.03, 0.3, Math.sin(a) * 0.15, 0.075, Math.cos(a) * 0.15, { ry: a, cast: false });
    kit.sphere('satin', '#0b0e14', 0.032, 0.032, 0.032, Math.sin(a) * 0.29, 0.034, Math.cos(a) * 0.29, { seg: 8, cast: false, detail: true });
  }
  kit.cyl('metal', '#8b919c', 0.026, 0.026, 0.32, 0, 0.24, 0, { seg: 10 });
  kit.rbox('fabric', SEAT, 0.5, 0.09, 0.48, 0.04, 0, 0.42, 0.0);
  kit.box('satin', '#2a303c', 0.05, 0.36, 0.03, 0, 0.6, -0.29);
  const h = big ? 0.72 : 0.56;
  kit.rbox('fabric', SEAT, big ? 0.52 : 0.46, h, 0.07, 0.035, 0, 0.56 + h / 2, -0.28, { rx: -0.1 });
  if (big) kit.rbox('fabric', '#242c3b', 0.34, 0.18, 0.07, 0.03, 0, 1.24, -0.3, { rx: -0.06 });
  for (const s of [-1, 1]) {
    kit.box('satin', '#2a303c', 0.03, 0.22, 0.04, s * 0.27, 0.54, -0.06, { detail: true });
    kit.rbox('satin', '#0f131b', 0.07, 0.03, 0.27, 0.012, s * 0.27, 0.66, -0.02, { detail: true });
  }
}

/** Screens stand to the user's far side, so the camera still sees who is working. */
export interface ScreenSpec {
  x: number;
  y: number;
  z: number;
  ry: number;
  w: number;
  h: number;
}
export function deskScreens(p: Piece): ScreenSpec[] {
  if (p.kind === 'ceoDesk') return [{ x: -0.78, y: 1.03, z: 0.1, ry: -0.6, w: 0.62, h: 0.36 }];
  // Facing the camera: screens on the left half. Facing away: a pair in front.
  if (Math.abs(p.yaw ?? 0) < 0.1) return [{ x: -0.42, y: 1.03, z: 0.16, ry: -0.42, w: 0.6, h: 0.35 }];
  return [
    { x: -0.32, y: 1.05, z: 0.17, ry: -0.16, w: 0.6, h: 0.35 },
    { x: 0.32, y: 1.05, z: 0.17, ry: 0.16, w: 0.6, h: 0.35 },
  ];
}

function screenBody(kit: Kit, m: ScreenSpec, top: number): void {
  kit.push(m.x, 0, m.z, m.ry);
  kit.rbox('metal', '#2a303c', 0.22, 0.012, 0.16, 0.005, 0, top + 0.006, 0.03);
  kit.box('metal', '#2a303c', 0.035, m.y - top, 0.025, 0, (top + m.y) / 2, 0.04);
  kit.rbox('satin', '#0a0d14', m.w, m.h, 0.024, 0.01, 0, m.y, 0);
  kit.pop();
}

/** Local +z points from the user to the screens; the user sits at -z. */
function desk(kit: Kit, p: Piece): void {
  const { w, d, h } = DESK;
  kit.rbox('satin', TOP, w, 0.045, d, 0.012, 0, h - 0.022, 0);
  for (const s of [-1, 1]) {
    kit.rbox('satin', BODY, 0.36, h - 0.06, d - 0.1, 0.012, s * (w / 2 - 0.22), (h - 0.06) / 2, 0.02);
    for (let i = 0; i < 3; i++) kit.box('metal', '#5a6270', 0.16, 0.01, 0.012, s * (w / 2 - 0.22), 0.16 + i * 0.2, -d / 2 + 0.062, { cast: false, detail: true });
  }
  kit.box('satin', BODY_SOFT, w - 0.7, 0.36, 0.025, 0, h - 0.25, d / 2 - 0.07);
  for (const m of deskScreens(p)) screenBody(kit, m, h);
  kit.rbox('satin', '#10141c', 0.44, 0.018, 0.14, 0.006, 0, h + 0.009, -0.17);
  kit.rbox('satin', '#10141c', 0.06, 0.025, 0.1, 0.012, 0.34, h + 0.012, -0.16);
  const v = p.v ?? 0;
  const rng = mulberry32(31 + v);
  kit.cyl('ceramic', ['#e8e4da', '#1c2432', '#2f6796', '#b5935a'][v % 4], 0.04, 0.036, 0.095, 0.56, h + 0.048, -0.1, { seg: 14 });
  if (v % 2) {
    kit.cyl('ceramic', '#e8e4da', 0.06, 0.045, 0.09, 0.66, h + 0.045, 0.2, { seg: 12 });
    leaves(kit, rng, 0.66, h + 0.09, 0.2, 0.17, 9);
  } else {
    kit.box('matte', '#24324c', 0.2, 0.025, 0.27, 0.62, h + 0.013, 0.16, { ry: 0.2 });
    kit.box('matte', '#c8bfae', 0.19, 0.02, 0.26, 0.62, h + 0.036, 0.16, { ry: 0.05 });
  }
  kit.push(0, 0, -(d / 2 + DESK.seatGap));
  taskChair(kit);
  kit.pop();
}

function ceoDesk(kit: Kit, p: Piece): void {
  const h = DESK.h;
  kit.rbox('gloss', '#1b2130', p.w, 0.06, p.d, 0.015, 0, h - 0.03, 0);
  kit.rbox('gloss', '#c9c6c0', 0.95, 0.008, p.d - 0.16, 0.003, 0.05, h + 0.003, 0, { cast: false });
  for (const s of [-1, 1]) kit.rbox('satin', BODY, 0.48, h - 0.08, p.d - 0.12, 0.015, s * (p.w / 2 - 0.3), (h - 0.08) / 2, 0);
  kit.box('satin', TOP_DARK, p.w - 0.9, h - 0.2, 0.04, 0, (h - 0.2) / 2 + 0.12, p.d / 2 - 0.12);
  kit.box('glow', '#37c8ff', p.w - 0.1, 0.012, 0.012, 0, h - 0.072, p.d / 2 - 0.02);
  for (const m of deskScreens(p)) screenBody(kit, m, h);
  kit.rbox('satin', '#10141c', 0.44, 0.018, 0.14, 0.006, 0, h + 0.009, -0.26);
  // lamp, pen holder, books
  kit.cyl('metal', BRASS, 0.08, 0.09, 0.02, 0.95, h + 0.01, 0.1, { seg: 18 });
  kit.box('metal', BRASS, 0.014, 0.36, 0.014, 0.95, h + 0.19, 0.1, { rx: 0.2 });
  kit.cyl('metal', BRASS, 0.05, 0.1, 0.09, 0.95, h + 0.38, 0.03, { seg: 16, rx: 0.5 });
  kit.sphere('glow', WARM, 0.035, 0.035, 0.035, 0.95, h + 0.35, 0.01, { seg: 8 });
  kit.cyl('metal', '#2a303c', 0.035, 0.035, 0.1, 0.72, h + 0.05, 0.25, { seg: 12 });
  kit.box('matte', '#24324c', 0.22, 0.03, 0.3, -0.35, h + 0.015, 0.22, { ry: 0.25 });
  kit.push(0, 0, -(DESK.d / 2 + DESK.seatGap));
  taskChair(kit, true);
  kit.pop();
}

/** Upholstered meeting chair, facing local +z. */
function chair(kit: Kit): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.cyl('satin', TOP, 0.014, 0.012, 0.4, sx * 0.19, 0.2, sz * 0.18, { seg: 8, rx: sz * 0.12, rz: -sx * 0.12 });
  kit.rbox('fabric', LEATHER, 0.52, 0.1, 0.5, 0.05, 0, 0.42, 0);
  kit.rbox('fabric', LEATHER, 0.54, 0.42, 0.09, 0.045, 0, 0.66, -0.23, { rx: -0.14 });
  for (const s of [-1, 1]) kit.rbox('fabric', LEATHER, 0.08, 0.24, 0.42, 0.04, s * 0.25, 0.54, -0.04);
}

function roundTable(kit: Kit, p: Piece): void {
  const r = p.w / 2;
  kit.cyl(p.v ? 'gloss' : 'satin', p.v ? '#241c1a' : TOP, r, r - 0.02, 0.05, 0, 0.73, 0, { seg: 40 });
  kit.cyl('satin', BODY, 0.2, 0.34, 0.66, 0, 0.36, 0, { seg: 24 });
  kit.cyl('metal', BRASS, 0.36, 0.38, 0.02, 0, 0.02, 0, { seg: 24, cast: false });
  kit.rbox('metal', '#8b919c', 0.3, 0.014, 0.21, 0.005, -0.3, 0.765, 0.2, { ry: 0.5 });
  kit.box('satin', '#0a0d14', 0.3, 0.2, 0.01, -0.36, 0.86, 0.1, { ry: 0.5, rx: -0.25 });
  kit.box('matte', '#e4ded2', 0.21, 0.004, 0.29, 0.32, 0.758, 0.16, { ry: -0.4, cast: false });
  kit.cyl('ceramic', '#1c2432', 0.07, 0.05, 0.09, 0.1, 0.8, -0.1, { seg: 14 });
  leaves(kit, mulberry32(5), 0.1, 0.84, -0.1, 0.16, 9);
}

function sofa(kit: Kit, p: Piece): void {
  const { w, d } = p;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.cyl('metal', BRASS, 0.018, 0.014, 0.14, sx * (w / 2 - 0.12), 0.07, sz * (d / 2 - 0.1), { seg: 8, cast: false });
  kit.rbox('fabric', LEATHER, w, 0.2, d, 0.05, 0, 0.24, 0);
  const n = 3;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.2 + ((i + 0.5) * (w - 0.4)) / n;
    kit.rbox('fabric', '#2b3b58', (w - 0.44) / n, 0.15, d - 0.22, 0.05, x, 0.4, 0.07);
    kit.rbox('fabric', '#2b3b58', (w - 0.44) / n, 0.42, 0.18, 0.07, x, 0.62, -0.24, { rx: -0.16 });
  }
  kit.rbox('fabric', LEATHER, w, 0.52, 0.16, 0.06, 0, 0.5, -d / 2 + 0.08);
  for (const s of [-1, 1]) kit.rbox('fabric', LEATHER, 0.18, 0.38, d, 0.06, s * (w / 2 - 0.09), 0.42, 0);
  kit.rbox('fabric', '#7fb9cf', 0.4, 0.36, 0.13, 0.06, 0.8, 0.64, -0.08, { rx: -0.3, rz: 0.12 });
  kit.rbox('fabric', '#8d95a5', 0.38, 0.34, 0.13, 0.06, -0.85, 0.63, -0.08, { rx: -0.3, rz: -0.15 });
}

function armchair(kit: Kit): void {
  const c = '#a7744a';
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.cyl('satin', TOP_DARK, 0.02, 0.016, 0.18, sx * 0.32, 0.09, sz * 0.3, { seg: 8, cast: false });
  kit.rbox('fabric', c, 0.82, 0.18, 0.78, 0.07, 0, 0.27, 0);
  kit.rbox('fabric', '#b98558', 0.56, 0.14, 0.6, 0.06, 0, 0.4, 0.06);
  kit.rbox('fabric', c, 0.82, 0.56, 0.17, 0.08, 0, 0.56, -0.32, { rx: -0.12 });
  for (const s of [-1, 1]) kit.rbox('fabric', c, 0.15, 0.34, 0.74, 0.07, s * 0.35, 0.44, 0.02);
}

function marbleTable(kit: Kit, p: Piece): void {
  const r = p.w / 2;
  kit.cyl('gloss', '#10141c', r, r, 0.045, 0, 0.4, 0, { seg: 40 });
  kit.torus('metal', BRASS, r, 0.012, 0, 0.4, 0, { rx: Math.PI / 2, cast: false });
  kit.cyl('metal', BRASS, 0.28, 0.34, 0.36, 0, 0.19, 0, { seg: 24 });
  kit.box('matte', '#e4ded2', 0.26, 0.035, 0.2, -0.2, 0.44, 0.1, { ry: 0.3 });
  kit.box('matte', '#24324c', 0.23, 0.03, 0.18, -0.2, 0.472, 0.1, { ry: 0.15 });
  kit.cyl('ceramic', '#e8e4da', 0.05, 0.04, 0.08, 0.25, 0.462, 0.12, { seg: 14 });
  kit.cyl('ceramic', '#1c2432', 0.08, 0.06, 0.09, 0.08, 0.468, -0.22, { seg: 14 });
  leaves(kit, mulberry32(9), 0.08, 0.51, -0.22, 0.2, 10);
}

/** Lit shelves against a wall (local +z faces the room). v = 1: trophies. */
function shelf(kit: Kit, p: Piece): void {
  const { w, d } = p;
  const h = 2.35;
  kit.box('satin', TOP_DARK, w, h, 0.03, 0, h / 2, -d / 2 + 0.015);
  for (const s of [-1, 1]) kit.box('satin', TOP, 0.045, h, d, s * (w / 2 - 0.022), h / 2, 0);
  const rows = 5;
  const cols = p.v ? 3 : 2;
  const rng = mulberry32(Math.round(p.x * 17 + p.z * 91) + 7);
  for (let i = 0; i <= rows; i++) {
    const y = 0.04 + (i * (h - 0.08)) / rows;
    kit.box('satin', TOP, w - 0.06, 0.035, d, 0, y, 0);
    if (i > 0) kit.box('glow', WARM, w - 0.14, 0.01, 0.012, 0, y - 0.024, -d / 2 + 0.05);
    if (i === rows) break;
    for (let c = 0; c < cols; c++) {
      const x = -w / 2 + ((c + 0.5) * w) / cols;
      if (p.v && (i + c) % 2 === 0) trophy(kit, x, y + 0.018, 0.02, 0.9 + rng() * 0.3);
      else if (rng() < 0.25) {
        kit.cyl('ceramic', '#e8e4da', 0.07, 0.05, 0.1, x, y + 0.068, 0.02, { seg: 12 });
        leaves(kit, rng, x, y + 0.12, 0.02, 0.18, 9);
      } else {
        const n = 4 + Math.floor(rng() * 4);
        for (let b = 0; b < n; b++) {
          const bh = 0.2 + rng() * 0.09;
          kit.box('matte', ['#24324c', '#5a3d2b', '#c8bfae', '#1f4569', '#2b2f38', '#8a6a3c'][Math.floor(rng() * 6)], 0.04, bh, 0.17, x - (n * 0.045) / 2 + b * 0.045, y + 0.018 + bh / 2, 0, { cast: false });
        }
      }
    }
  }
}

function trophy(kit: Kit, x: number, y: number, z: number, k: number): void {
  const g = '#d9ad55';
  kit.box('satin', '#10141c', 0.11 * k, 0.05 * k, 0.11 * k, x, y + 0.025 * k, z);
  kit.cyl('metal', g, 0.015 * k, 0.03 * k, 0.09 * k, x, y + 0.09 * k, z, { seg: 10 });
  kit.cyl('metal', g, 0.075 * k, 0.03 * k, 0.13 * k, x, y + 0.2 * k, z, { seg: 16 });
  for (const s of [-1, 1]) kit.torus('metal', g, 0.035 * k, 0.007 * k, x + s * 0.075 * k, y + 0.21 * k, z, { cast: false });
}

/** Server racks side by side; the LEDs blink in <RackLeds/>. */
function rack(kit: Kit, p: Piece): void {
  const n = Math.max(1, Math.round(p.w / 0.65));
  const cw = p.w / n;
  for (let i = 0; i < n; i++) {
    const x = -p.w / 2 + (i + 0.5) * cw;
    kit.rbox('satin', '#0a0e16', cw - 0.02, 2.1, p.d, 0.015, x, 1.05, 0);
    kit.box('gloss', '#111827', cw - 0.09, 1.96, 0.012, x, 1.05, p.d / 2 + 0.002, { cast: false });
    const rng = mulberry32(i * 77 + Math.round(p.x * 10));
    for (let r = 0; r < 14; r++) {
      const y = 0.18 + r * 0.135;
      kit.box('satin', '#1b2434', cw - 0.13, 0.1, 0.02, x, y, p.d / 2 + 0.008, { cast: false });
      for (let l = 0; l < 6; l++) if (rng() < 0.6) kit.box('glow', rng() < 0.85 ? '#37c8ff' : '#62d694', 0.022, 0.014, 0.006, x - cw / 2 + 0.12 + l * 0.05, y + (rng() - 0.5) * 0.04, p.d / 2 + 0.02);
    }
    kit.box('glow', '#1c86c4', 0.012, 1.9, 0.012, x - cw / 2 + 0.03, 1.05, p.d / 2 + 0.012);
  }
}

function cabinet(kit: Kit, p: Piece): void {
  kit.rbox('satin', BODY, p.w, 0.8, p.d, 0.02, 0, 0.4, 0);
  kit.box('glow', WARM, p.w - 0.1, 0.01, 0.012, 0, 0.03, p.d / 2 + 0.004);
  trophy(kit, -p.w / 2 + 0.25, 0.8, 0, 1.2);
  kit.cyl('ceramic', '#e8e4da', 0.08, 0.06, 0.13, p.w / 2 - 0.25, 0.865, 0, { seg: 14 });
  leaves(kit, mulberry32(12), p.w / 2 - 0.25, 0.93, 0, 0.26, 12);
}

function counter(kit: Kit, p: Piece): void {
  kit.rbox('satin', BODY, p.w, 0.88, p.d - 0.04, 0.012, 0, 0.44, 0);
  kit.rbox('satin', TOP, p.w + 0.04, 0.045, p.d, 0.012, 0, 0.9, 0);
  kit.box('glow', WARM, p.w - 0.1, 0.012, 0.012, 0, 0.85, p.d / 2 - 0.04);
  kit.rbox('metal', '#3a4150', 0.34, 0.38, 0.32, 0.03, -0.7, 1.11, -0.04);
  kit.box('glow', '#37c8ff', 0.1, 0.012, 0.006, -0.7, 1.22, 0.125);
  for (let i = 0; i < 4; i++) kit.cyl('ceramic', i % 2 ? '#1c2432' : '#e8e4da', 0.036, 0.032, 0.085, -0.25 + i * 0.1, 0.965, 0.05 + (i % 2) * 0.06, { seg: 12 });
  kit.cyl('ceramic', '#e8e4da', 0.09, 0.07, 0.14, 0.75, 0.99, 0, { seg: 14 });
  leaves(kit, mulberry32(3), 0.75, 1.06, 0, 0.26, 12);
}

/** Poles of the three flags (the cloth is drawn by <Flags/>). */
export const FLAG_XS = [-0.85, 0, 0.85] as const;
function flags(kit: Kit): void {
  for (const x of FLAG_XS) {
    kit.cyl('metal', BRASS, 0.13, 0.15, 0.04, x, 0.02, 0, { seg: 20 });
    kit.cyl('metal', BRASS, 0.011, 0.013, 2.3, x, 1.17, 0, { seg: 8 });
    kit.sphere('metal', BRASS, 0.032, 0.032, 0.032, x, 2.34, 0, { seg: 12 });
  }
}

function arcLamp(kit: Kit): void {
  kit.cyl('metal', BRASS, 0.16, 0.17, 0.03, 0, 0.015, 0, { seg: 20 });
  kit.cyl('metal', BRASS, 0.012, 0.012, 1.7, 0, 0.86, 0, { seg: 8 });
  kit.torus('metal', BRASS, 0.35, 0.012, -0.35, 1.7, 0, { arc: Math.PI, cast: false });
  kit.sphere('glow', '#ffd9a8', 0.13, 0.13, 0.13, -0.7, 1.62, 0, { seg: 18 });
}

/** Content studio: backdrop, soft boxes, camera on a tripod, stool. */
function studio(kit: Kit): void {
  kit.box('matte', '#c9d3df', 2.5, 2.3, 0.03, 0.1, 1.2, -1.3);
  kit.box('matte', '#c9d3df', 2.5, 0.012, 1.4, 0.1, 0.012, -0.6, { cast: false });
  for (const s of [-1, 1]) {
    kit.push(s * 1.35, 0, 0.1, s > 0 ? -2.5 : 2.5);
    for (let i = 0; i < 3; i++) kit.cyl('metal', '#2a303c', 0.01, 0.01, 0.6, Math.sin(i * 2.09) * 0.17, 0.25, Math.cos(i * 2.09) * 0.17, { seg: 6, rx: Math.cos(i * 2.09) * -0.6, rz: Math.sin(i * 2.09) * 0.6 });
    kit.cyl('metal', '#2a303c', 0.012, 0.012, 1.4, 0, 1.1, 0, { seg: 6 });
    kit.rbox('satin', '#10141c', 0.62, 0.62, 0.14, 0.03, 0, 1.85, 0);
    kit.box('glow', '#ffe9cf', 0.54, 0.54, 0.01, 0, 1.85, 0.08);
    kit.pop();
  }
  kit.push(0.1, 0, 1.0);
  for (let i = 0; i < 3; i++) kit.cyl('satin', '#1a202c', 0.012, 0.014, 1.25, Math.sin(i * 2.09) * 0.2, 0.6, Math.cos(i * 2.09) * 0.2, { seg: 6, rx: Math.cos(i * 2.09) * -0.3, rz: Math.sin(i * 2.09) * 0.3 });
  kit.rbox('satin', '#0a0d14', 0.17, 0.16, 0.24, 0.02, 0, 1.33, 0);
  kit.cyl('gloss', '#0a0d14', 0.05, 0.06, 0.16, 0, 1.33, -0.19, { seg: 16, rx: Math.PI / 2 });
  kit.box('glow', '#ff5f5f', 0.015, 0.015, 0.006, 0.05, 1.38, 0.122);
  kit.pop();
  kit.cyl('satin', TOP, 0.18, 0.18, 0.04, 0.1, 0.66, -0.55, { seg: 20 });
  for (let i = 0; i < 4; i++) kit.cyl('metal', '#2a303c', 0.012, 0.012, 0.66, 0.1 + Math.sin(i * 1.57 + 0.78) * 0.14, 0.33, -0.55 + Math.cos(i * 1.57 + 0.78) * 0.14, { seg: 6 });
}

/** Tuft of pointed leaves arching out of (x, y, z). */
export function leaves(kit: Kit, rng: () => number, x: number, y: number, z: number, len: number, n: number, up = 0.55): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng() * 0.5;
    const tilt = up * (0.45 + rng() * 0.9);
    const l = len * (0.75 + rng() * 0.5);
    kit.push(x, y, z, a);
    kit.sphere('foliage', LEAF[Math.floor(rng() * LEAF.length)], l * 0.2, l / 2, l * 0.035, 0, (Math.cos(tilt) * l) / 2, (Math.sin(tilt) * l) / 2, { seg: 7, rx: tilt, cast: len > 0.3 });
    kit.pop();
  }
}

/** Potted plants: broad leaves, tall blades, small tree. */
function plant(kit: Kit, p: Piece): void {
  const v = p.v ?? 0;
  const rng = mulberry32(Math.round(p.x * 100 + p.z * 7) + 1000);
  const pot = ['#d8d4ca', '#1c2432', '#cfc6b6'][v % 3];
  kit.cyl('ceramic', pot, 0.22, 0.16, 0.42, 0, 0.21, 0, { seg: 22 });
  kit.cyl('matte', '#2a1d15', 0.2, 0.2, 0.02, 0, 0.41, 0, { seg: 18, cast: false });
  if (v % 3 === 1) {
    leaves(kit, rng, 0, 0.4, 0, 1.05, 14, 0.4);
    return;
  }
  const stems = v % 3 === 0 ? 5 : 3;
  for (let i = 0; i < stems; i++) {
    const a = (i / stems) * Math.PI * 2 + rng();
    const h = 0.55 + rng() * 0.75;
    const lean = 0.12 + rng() * 0.14;
    const tx = Math.sin(a) * lean * h;
    const tz = Math.cos(a) * lean * h;
    kit.push(0, 0.4, 0, a);
    kit.cyl('satin', '#4a5a34', 0.008, 0.013, h, 0, h / 2, (lean * h) / 2, { seg: 6, rx: lean, cast: false });
    kit.pop();
    leaves(kit, rng, tx, 0.4 + h, tz, 0.42, 7, 1.1);
    leaves(kit, rng, tx * 0.6, 0.4 + h * 0.6, tz * 0.6, 0.36, 5, 1.2);
  }
}

function planter(kit: Kit, p: Piece): void {
  kit.rbox('satin', BODY_SOFT, p.w, 0.6, p.d, 0.02, 0, 0.3, 0);
  kit.box('glow', WARM, p.w - 0.1, 0.012, 0.012, 0, 0.03, p.d / 2 + 0.004);
  const rng = mulberry32(77);
  const n = Math.round(p.w / 0.3);
  for (let i = 0; i < n; i++) leaves(kit, rng, -p.w / 2 + ((i + 0.5) * p.w) / n, 0.58, 0, 0.42 + rng() * 0.2, 9, 0.8);
}

const DRAW: Record<Piece['kind'], (kit: Kit, p: Piece) => void> = { desk, ceoDesk, roundTable, chair, sofa, armchair, marbleTable, shelf, rack, plant, planter, cabinet, flags, arcLamp, studio, counter };

export function drawPiece(kit: Kit, p: Piece): void {
  kit.push(p.x, 0, p.z, p.yaw ?? 0);
  DRAW[p.kind](kit, p);
  kit.pop();
}

/** Ceiling lamps hang from the slab above. */
export function pendant(kit: Kit, kind: 'bar' | 'globe', x: number, z: number, ceiling: number, yaw = 0): void {
  kit.push(x, 0, z, yaw);
  if (kind === 'bar') {
    const y = 2.45;
    for (const s of [-1, 1]) kit.cyl('metal', '#2a303c', 0.004, 0.004, ceiling - y, s * 0.8, (ceiling + y) / 2, 0, { seg: 4, cast: false });
    kit.rbox('satin', '#10141c', 2.1, 0.05, 0.07, 0.015, 0, y, 0, { cast: false });
    kit.box('glow', '#ffe0b5', 2.04, 0.012, 0.05, 0, y - 0.03, 0);
  } else {
    const y = 2.15;
    kit.cyl('metal', BRASS, 0.004, 0.004, ceiling - y, 0, (ceiling + y) / 2, 0, { seg: 4, cast: false });
    kit.cyl('metal', BRASS, 0.05, 0.16, 0.08, 0, y + 0.12, 0, { seg: 20, cast: false });
    kit.sphere('glow', '#ffd9a8', 0.14, 0.14, 0.14, 0, y, 0, { seg: 18 });
  }
  kit.pop();
}

export { PALETTE };
