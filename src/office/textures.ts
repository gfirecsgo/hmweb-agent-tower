/**
 * Procedural CanvasTextures (no downloaded assets, no network).
 * Textures are cached module-level and created lazily in the browser.
 * Text textures draw immediately with fallback fonts and redraw once the page fonts
 * ('Space Grotesk Variable' / 'JetBrains Mono Variable', bundled via @fontsource) are ready.
 */
import * as THREE from 'three';
import { BRAND } from './materials.ts';
import { mulberry32 } from './util/random.ts';

export const SANS = '"Space Grotesk Variable", "Space Grotesk", ui-sans-serif, system-ui, sans-serif';
export const MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Consolas, monospace';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

const cache = new Map<string, THREE.CanvasTexture>();

let fontsPromise: Promise<void> | null = null;
/** Resolves when the bundled web fonts are usable in canvas (never rejects). */
export function fontsReady(): Promise<void> {
  if (fontsPromise) return fontsPromise;
  if (typeof document === 'undefined' || !document.fonts) {
    fontsPromise = Promise.resolve();
    return fontsPromise;
  }
  const loads = [
    document.fonts.load('700 64px "Space Grotesk Variable"'),
    document.fonts.load('500 64px "Space Grotesk Variable"'),
    document.fonts.load('500 32px "JetBrains Mono Variable"'),
    document.fonts.load('700 32px "JetBrains Mono Variable"'),
  ];
  fontsPromise = Promise.allSettled(loads)
    .then(() => document.fonts.ready)
    .then(
      () => undefined,
      () => undefined,
    );
  return fontsPromise;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Create (or reuse) a cached canvas texture. `text` textures redraw after fonts load. */
export function canvasTexture(key: string, w: number, h: number, draw: Draw, opts: { text?: boolean; repeat?: [number, number]; anisotropy?: number; srgb?: boolean; art?: Promise<unknown> } = {}): THREE.CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = opts.anisotropy ?? 4;
  if (opts.repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  const redraw = () => {
    ctx.clearRect(0, 0, w, h);
    draw(ctx, w, h);
    tex.needsUpdate = true;
  };
  if (opts.text) void fontsReady().then(redraw);
  // Without the picture (offline, damaged file) the drawing stays as it is.
  opts.art?.then(redraw, () => {});
  cache.set(key, tex);
  return tex;
}

/* ------------------------------ Soft sprites ------------------------------ */

export function blobShadowTexture(): THREE.CanvasTexture {
  return canvasTexture(
    'blob-shadow',
    128,
    128,
    (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,0.85)');
      g.addColorStop(0.45, 'rgba(0,0,0,0.45)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    { srgb: false },
  );
}

/** Ring gradient for selection / status rings on the floor. */
export function ringTexture(): THREE.CanvasTexture {
  return canvasTexture('ring', 256, 256, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, w * 0.28, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.25)');
    g.addColorStop(0.78, 'rgba(255,255,255,1)');
    g.addColorStop(0.86, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

/** City at night seen through the windows: navy sky, moon haze, two rows of lit towers. */
export function skyTexture(seed: number, aspect: number): THREE.CanvasTexture {
  const h = 512;
  const w = Math.min(2048, Math.round((h * aspect) / 2) * 2);
  return canvasTexture(`city-${seed}`, w, h, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#050a18');
    g.addColorStop(0.5, '#0e2140');
    g.addColorStop(0.82, '#274a72');
    g.addColorStop(1, '#6a5a5c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const rng = mulberry32(900 + seed);
    for (let i = 0; i < w / 14; i++) {
      ctx.fillStyle = `rgba(220,235,255,${0.2 + rng() * 0.5})`;
      ctx.fillRect(rng() * w, rng() * h * 0.45, 1.6, 1.6);
    }
    const rows = [
      { min: 0.3, max: 0.62, body: '#12233f', lit: 0.3, cell: 9, alpha: 0.55 },
      { min: 0.18, max: 0.52, body: '#0a1427', lit: 0.42, cell: 13, alpha: 0.95 },
    ];
    for (const row of rows) {
      let x = -rng() * 30;
      while (x < w) {
        const bw = Math.round(3 + rng() * 5) * row.cell + 6;
        const bh = (row.min + rng() * (row.max - row.min)) * h;
        const y = h - bh;
        ctx.globalAlpha = 1;
        ctx.fillStyle = row.body;
        ctx.fillRect(x, y, bw, bh);
        // one building in four has a lit crown, one in five an antenna with a red light
        if (rng() < 0.25) {
          ctx.fillStyle = BRAND;
          ctx.globalAlpha = row.alpha;
          ctx.fillRect(x, y, bw, 3);
        }
        if (rng() < 0.2) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = row.body;
          ctx.fillRect(x + bw / 2 - 1, y - 34, 2, 34);
          ctx.fillStyle = '#ff5f5f';
          ctx.fillRect(x + bw / 2 - 2, y - 37, 4, 4);
        }
        const warm = rng() < 0.7;
        for (let wy = y + 10; wy < h; wy += row.cell * 1.25) {
          for (let wx = x + 5; wx < x + bw - row.cell * 0.6; wx += row.cell) {
            if (rng() > row.lit) continue;
            ctx.globalAlpha = row.alpha * (0.45 + rng() * 0.55);
            ctx.fillStyle = warm ? (rng() < 0.85 ? '#ffd596' : '#fff3da') : '#a9d8ff';
            ctx.fillRect(wx, wy, row.cell * 0.55, row.cell * 0.65);
          }
        }
        x += bw + rng() * row.cell;
      }
    }
    ctx.globalAlpha = 1;
  });
}

/* --------------------------------- Badges --------------------------------- */

export type BadgeKind = 'waiting' | 'error' | 'unknown' | 'done' | 'toolError';

const BADGE_STYLE: Record<BadgeKind, { bg: string; fg: string }> = {
  waiting: { bg: '#ffc84a', fg: '#3a2a00' },
  error: { bg: '#ff5f5f', fg: '#ffffff' },
  unknown: { bg: '#b39dff', fg: '#1f1440' },
  done: { bg: '#77dd77', fg: '#0d2a0d' },
  toolError: { bg: '#ff7a59', fg: '#ffffff' },
};

/** Round status badge (sprite) with a symbol. */
export function badgeTexture(kind: BadgeKind): THREE.CanvasTexture {
  return canvasTexture(
    `badge-${kind}`,
    160,
    160,
    (ctx, w, h) => {
      const { bg, fg } = BADGE_STYLE[kind];
      const cx = w / 2;
      const cy = h / 2;
      ctx.clearRect(0, 0, w, h);
      // glow
      const g = ctx.createRadialGradient(cx, cy, 40, cx, cy, 80);
      g.addColorStop(0, bg);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, 56, 0, Math.PI * 2);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.strokeStyle = fg;
      if (kind === 'done') {
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 26, cy + 2);
        ctx.lineTo(cx - 6, cy + 22);
        ctx.lineTo(cx + 28, cy - 20);
        ctx.stroke();
      } else if (kind === 'waiting') {
        // hourglass
        ctx.lineWidth = 7;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 22, cy - 30);
        ctx.lineTo(cx + 22, cy - 30);
        ctx.lineTo(cx + 3, cy);
        ctx.lineTo(cx + 22, cy + 30);
        ctx.lineTo(cx - 22, cy + 30);
        ctx.lineTo(cx - 3, cy);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 13, cy + 24);
        ctx.lineTo(cx + 13, cy + 24);
        ctx.lineTo(cx, cy + 10);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx - 12, cy - 22);
        ctx.lineTo(cx + 12, cy - 22);
        ctx.lineTo(cx, cy - 10);
        ctx.closePath();
        ctx.fill();
      } else {
        const sym = kind === 'unknown' ? '?' : '!';
        ctx.font = `700 78px ${SANS}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sym, cx, cy + 4);
      }
    },
    { text: true },
  );
}

export type FlagId = 'brasil' | 'espirito-santo' | 'espanha';

/** Drawings too fine to make in code: the arms of Spain, and the sky of Brazil with its 27 stars and motto. See ATTRIBUTIONS.md. */
const FLAG_ART: Partial<Record<FlagId, string>> = { brasil: 'ceu-brasil', espanha: 'escudo-espanha' };

/** The three flags in the CEO room, all in the 10:7 ratio of the Brazilian flag. */
export function flagTexture(id: FlagId): THREE.CanvasTexture {
  const art = FLAG_ART[id] ? new Image() : undefined;
  if (art) art.src = `${import.meta.env.BASE_URL}bandeiras/${FLAG_ART[id]}.svg`;
  return canvasTexture(
    `flag-${id}`,
    1200,
    840,
    (ctx, w, h) => {
      const drawArt = (x: number, y: number, width: number, height: number) => {
        if (art?.naturalWidth) ctx.drawImage(art, x, y, width, height);
      };
      if (id === 'espanha') {
        ctx.fillStyle = '#ad1519';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fabd00';
        ctx.fillRect(0, h / 4, w, h / 2);
        // By law (Royal Decree 441/1981) the arms are 2/5 of the flag's height, centered half that height from the pole.
        const arms = (h * 2) / 5;
        const wide = (arms * 180) / 196;
        drawArt((h - wide) / 2, (h - arms) / 2, wide, arms);
        return;
      }
      if (id === 'espirito-santo') {
        ['#4a90d9', '#ffffff', '#f29ac0'].forEach((c, i) => {
          ctx.fillStyle = c;
          ctx.fillRect(0, (i * h) / 3, w, h / 3 + 1);
        });
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // A little darker than the stripe, or the thin letters fade from afar.
        ctx.fillStyle = '#2b6cb8';
        ctx.font = `700 96px ${SANS}`;
        arcText(ctx, 'TRABALHA E CONFIA', w / 2, h * 1.5, h, 67.5);
        return;
      }
      const m = w / 20;
      ctx.fillStyle = '#009739';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fedd00';
      ctx.beginPath();
      ctx.moveTo(1.7 * m, h / 2);
      ctx.lineTo(w / 2, 1.7 * m);
      ctx.lineTo(w - 1.7 * m, h / 2);
      ctx.lineTo(w / 2, h - 1.7 * m);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#012169';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 3.5 * m, 0, Math.PI * 2);
      ctx.fill();
      drawArt(w / 2 - 3.5 * m, h / 2 - 3.5 * m, 7 * m, 7 * m);
    },
    { text: id === 'espirito-santo', anisotropy: 8, art: art ? art.decode() : undefined },
  );
}

/** Letters along a circle around (cx, cy), `step` px apart, centered at the top. */
function arcText(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, r: number, step: number): void {
  [...text].forEach((l, i) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(((i - (text.length - 1) / 2) * step) / r);
    ctx.fillText(l, 0, -r);
    ctx.restore();
  });
}
