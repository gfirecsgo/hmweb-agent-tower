/**
 * The big wall panel of each floor: who works there and the task queue, exactly as the office
 * knows them. With nothing in the queue it says so; it never shows numbers nobody measured.
 */
import { SANS } from '../textures.ts';

export interface PanelData {
  title: string;
  accent: string;
  peopleTitle: string;
  people: { name: string; state: string; color: string }[];
  queueTitle: string;
  queue: { title: string; status: string; color: string }[];
  /** Shown when the queue is empty. */
  none: string;
}

export const PANEL_W = 1280;

function clip(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

export function drawPanel(ctx: CanvasRenderingContext2D, w: number, h: number, d: PanelData): void {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#0a1526');
  g.addColorStop(1, '#0d1f38');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const pad = 46;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = d.accent;
  ctx.fillRect(pad, 54, 10, 52);
  ctx.font = `700 58px ${SANS}`;
  ctx.fillStyle = '#eef6ff';
  ctx.fillText(clip(ctx, d.title, w - pad * 2 - 30), pad + 28, 102);

  const top = 150;
  const mid = w * 0.45;
  const col = (x: number, cw: number, title: string) => {
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.beginPath();
    ctx.roundRect(x, top, cw, h - top - pad, 20);
    ctx.fill();
    ctx.font = `600 32px ${SANS}`;
    ctx.fillStyle = '#9db4cf';
    ctx.fillText(clip(ctx, title, cw - 60), x + 30, top + 52);
  };
  col(pad, mid - pad - 14, d.peopleTitle);
  col(mid + 14, w - mid - pad - 14, d.queueTitle);

  const rowH = 92;
  const fit = Math.max(1, Math.floor((h - top - pad - 80) / rowH));
  const row = (x: number, cw: number, i: number, a: string, b: string, color: string) => {
    const y = top + 80 + i * rowH;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + 42, y + 34, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `600 36px ${SANS}`;
    ctx.fillStyle = '#eef6ff';
    ctx.fillText(clip(ctx, a, cw - 100), x + 68, y + 36);
    ctx.font = `500 28px ${SANS}`;
    ctx.fillStyle = color;
    ctx.fillText(clip(ctx, b, cw - 100), x + 68, y + 72);
  };
  d.people.slice(0, fit).forEach((p, i) => row(pad, mid - pad - 14, i, p.name, p.state, p.color));
  d.queue.slice(0, fit).forEach((q, i) => row(mid + 14, w - mid - pad - 14, i, q.title, q.status, q.color));
  if (!d.queue.length) {
    ctx.font = `500 32px ${SANS}`;
    ctx.fillStyle = '#7f95b0';
    // two lines at most
    const words = d.none.split(' ');
    const lines = [''];
    for (const word of words) {
      const next = `${lines[lines.length - 1]} ${word}`.trim();
      if (ctx.measureText(next).width > w - mid - pad - 90 && lines[lines.length - 1]) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    lines.slice(0, 3).forEach((l, i) => ctx.fillText(l, mid + 44, top + 118 + i * 42));
  }
}
