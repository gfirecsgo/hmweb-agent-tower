/** Painted textures of the building: city, tower sign, wall panels, light washes. */
import * as THREE from 'three';
import { BRAND } from '../materials.ts';
import { canvasTexture, SANS } from '../textures.ts';
import { mulberry32 } from '../util/random.ts';

/** The city around the building: haze, three rows of towers, out-of-focus lights near the ground. */
export function panoramaTexture(): THREE.CanvasTexture {
  return canvasTexture('panorama', 4096, 1024, (page, w, h) => {
    const g = page.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#030712');
    g.addColorStop(0.45, '#071329');
    g.addColorStop(0.68, '#10294e');
    g.addColorStop(0.8, '#1b355a');
    g.addColorStop(1, '#070c18');
    page.fillStyle = g;
    page.fillRect(0, 0, w, h);
    const rng = mulberry32(2027);
    // Each row of towers is painted sharp on its own layer and blurred once.
    const layer = document.createElement('canvas');
    layer.width = w;
    layer.height = h;
    const ctx = layer.getContext('2d')!;
    const base = h * 0.84;
    const rows = [
      { min: 0.1, max: 0.34, body: '#0f2444', lit: 0.2, cell: 5, a: 0.45, blur: 1 },
      { min: 0.12, max: 0.46, body: '#0a1a35', lit: 0.3, cell: 7, a: 0.7, blur: 1.4 },
      { min: 0.06, max: 0.3, body: '#061023', lit: 0.34, cell: 10, a: 0.85, blur: 2.4 },
    ];
    for (const row of rows) {
      ctx.clearRect(0, 0, w, h);
      let x = -20;
      while (x < w) {
        const bw = Math.round(4 + rng() * 7) * row.cell;
        const bh = (row.min + Math.pow(rng(), 1.7) * (row.max - row.min)) * h;
        const y = base - bh;
        ctx.globalAlpha = 1;
        const bg = ctx.createLinearGradient(0, y, 0, base);
        bg.addColorStop(0, row.body);
        bg.addColorStop(1, '#0d1b33');
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, bw, h - y);
        if (rng() < 0.16) {
          ctx.fillStyle = BRAND;
          ctx.globalAlpha = 0.6;
          ctx.fillRect(x, y, bw, 2);
        }
        const warm = rng() < 0.74;
        for (let wy = y + 8; wy < base; wy += row.cell * 1.4)
          for (let wx = x + 3; wx < x + bw - row.cell * 0.5; wx += row.cell) {
            if (rng() > row.lit) continue;
            ctx.globalAlpha = row.a * (0.35 + rng() * 0.65);
            ctx.fillStyle = warm ? '#ffc987' : '#9fd0ff';
            ctx.fillRect(wx, wy, row.cell * 0.5, row.cell * 0.6);
          }
        x += bw + rng() * row.cell * 3;
      }
      page.filter = `blur(${row.blur}px)`;
      page.drawImage(layer, 0, 0);
    }
    page.filter = 'none';
    // out-of-focus lights
    for (let i = 0; i < 420; i++) {
      const x = rng() * w;
      const y = base - 40 + rng() * 130;
      const r = 3 + rng() * 11;
      const c = rng() < 0.72 ? '255,184,110' : rng() < 0.6 ? '110,190,255' : '255,110,90';
      const b = page.createRadialGradient(x, y, 0, x, y, r);
      b.addColorStop(0, `rgba(${c},${0.16 + rng() * 0.3})`);
      b.addColorStop(0.75, `rgba(${c},${0.12 + rng() * 0.16})`);
      b.addColorStop(1, `rgba(${c},0)`);
      page.globalAlpha = 1;
      page.fillStyle = b;
      page.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const f = page.createLinearGradient(0, base - 20, 0, h);
    f.addColorStop(0, 'rgba(6,11,22,0)');
    f.addColorStop(0.7, 'rgba(6,11,22,0.96)');
    f.addColorStop(1, 'rgba(6,11,22,1)');
    page.fillStyle = f;
    page.fillRect(0, base - 20, w, h);
  });
}

/** Tower sign: the HM mark over the wordmark. */
export function towerSignTexture(): THREE.CanvasTexture {
  return canvasTexture(
    'tower-sign',
    768,
    1024,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const s = 400;
      const x = (w - s) / 2;
      const y = 70;
      ctx.beginPath();
      ctx.roundRect(x, y, s, s, 100);
      ctx.fillStyle = '#081120';
      ctx.fill();
      ctx.lineWidth = 18;
      ctx.strokeStyle = BRAND;
      ctx.stroke();
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.font = `700 196px ${SANS}`;
      const hw = ctx.measureText('H').width;
      const hm = ctx.measureText('HM').width;
      ctx.fillStyle = '#f4f9ff';
      ctx.fillText('H', w / 2 - hm / 2, y + s / 2 + 10);
      ctx.fillStyle = BRAND;
      ctx.fillText('M', w / 2 - hm / 2 + hw, y + s / 2 + 10);
      ctx.font = `700 176px ${SANS}`;
      const a = ctx.measureText('HM').width;
      const t = ctx.measureText('HMWEB').width;
      ctx.fillStyle = '#f4f9ff';
      ctx.fillText('HM', w / 2 - t / 2, 640);
      ctx.fillStyle = BRAND;
      ctx.fillText('WEB', w / 2 - t / 2 + a, 640);
      ctx.fillStyle = '#c4d4e8';
      ctx.textAlign = 'center';
      ctx.font = `500 58px ${SANS}`;
      ctx.letterSpacing = '9px';
      ctx.fillText('DIGITAL STUDIO', w / 2 + 4, 780);
      ctx.letterSpacing = '0px';
    },
    { text: true, anisotropy: 8 },
  );
}

/** Soft light falling down a wall from the ceiling cove. */
export function washTexture(): THREE.CanvasTexture {
  return canvasTexture('wash', 64, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.12, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.26)');
    g.addColorStop(1, 'rgba(255,255,255,0.05)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

/** Rug with fine circuit lines in the brand's color. */
export function circuitRugTexture(): THREE.CanvasTexture {
  return canvasTexture('circuit-rug', 1024, 700, (ctx, w, h) => {
    ctx.fillStyle = '#1a2437';
    ctx.fillRect(0, 0, w, h);
    const rng = mulberry32(88);
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = `rgba(${rng() < 0.5 ? '255,255,255' : '0,0,0'},${rng() * 0.06})`;
      ctx.fillRect(rng() * w, rng() * h, 2, 2);
    }
    ctx.strokeStyle = 'rgba(90,170,215,0.42)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 17; i++) {
      let x = rng() * w;
      let y = rng() * h;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        const a = (Math.floor(rng() * 8) * Math.PI) / 4;
        const l = 50 + rng() * 150;
        x += Math.cos(a) * l;
        y += Math.sin(a) * l;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(12,18,30,0.9)';
    ctx.lineWidth = 22;
    ctx.strokeRect(11, 11, w - 22, h - 22);
  });
}

/** Whiteboard with sketches and notes: shapes only, no invented words or numbers. */
export function boardTexture(seed: number): THREE.CanvasTexture {
  return canvasTexture(`board-${seed}`, 768, 460, (ctx, w, h) => {
    const rng = mulberry32(300 + seed);
    ctx.fillStyle = '#eef0ee';
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#46536a';
    const boxes: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const x = 40 + (i % 3) * 150 + rng() * 26;
      const y = 60 + Math.floor(i / 3) * 170 + rng() * 40;
      ctx.beginPath();
      ctx.roundRect(x, y, 104, 62, 10);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 14, y + 24);
      ctx.lineTo(x + 70 + rng() * 20, y + 24);
      ctx.moveTo(x + 14, y + 40);
      ctx.lineTo(x + 50 + rng() * 30, y + 40);
      ctx.stroke();
      boxes.push([x, y]);
    }
    ctx.strokeStyle = '#2b83b5';
    for (let i = 1; i < boxes.length; i++) {
      ctx.beginPath();
      ctx.moveTo(boxes[i - 1][0] + 104, boxes[i - 1][1] + 31);
      ctx.lineTo(boxes[i][0], boxes[i][1] + 31);
      ctx.stroke();
    }
    const notes = ['#f6d66b', '#8fd6e8', '#f3a6b8', '#a9dba0'];
    for (let i = 0; i < 9; i++) {
      ctx.save();
      ctx.translate(540 + (i % 3) * 74, 76 + Math.floor(i / 3) * 104);
      ctx.rotate((rng() - 0.5) * 0.14);
      ctx.fillStyle = notes[Math.floor(rng() * 4)];
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 3;
      ctx.fillRect(-29, -29, 58, 58);
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(30,40,60,0.5)';
      ctx.lineWidth = 2;
      for (let l = 0; l < 3; l++) {
        ctx.beginPath();
        ctx.moveTo(-20, -12 + l * 12);
        ctx.lineTo(2 + rng() * 18, -12 + l * 12);
        ctx.stroke();
      }
      ctx.restore();
    }
  });
}

/** Abstract art in the brand's colors. */
export function artTexture(seed: number): THREE.CanvasTexture {
  return canvasTexture(`art-${seed}`, 1024, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#071126');
    g.addColorStop(1, '#0d2947');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 16) {
        const y = h * 0.55 + Math.sin(x / 190 + seed + i * 0.09) * (110 - i * 2) + Math.cos(x / 90 + i * 0.15) * 22 + (i - 13) * 7;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(${i % 5 === 0 ? '255,194,122' : '55,200,255'},${0.12 + (i % 4) * 0.1})`;
      ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.8;
      ctx.stroke();
    }
  });
}

/** Honey oak planks for every storey. */
export function oakTexture(): THREE.CanvasTexture {
  return canvasTexture(
    'building-oak',
    1024,
    1024,
    (ctx, w, h) => {
      const rng = mulberry32(17);
      const rows = 12;
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        let x = -rng() * 500;
        while (x < w) {
          const len = 420 + rng() * 420;
          const l = 54 + (rng() - 0.5) * 7;
          ctx.fillStyle = `hsl(${31 + rng() * 4} ${36 + rng() * 6}% ${l}%)`;
          ctx.fillRect(x, r * rh, len, rh);
          ctx.strokeStyle = 'rgba(82,52,24,0.13)';
          ctx.lineWidth = 1.1;
          for (let g = 0; g < 8; g++) {
            const gy = r * rh + 5 + rng() * (rh - 10);
            ctx.beginPath();
            ctx.moveTo(x, gy);
            for (let gx = 0; gx <= len; gx += 40) ctx.lineTo(x + gx, gy + Math.sin((gx + g * 23) * 0.017) * 2.2);
            ctx.stroke();
          }
          ctx.fillStyle = 'rgba(48,28,12,0.5)';
          ctx.fillRect(x + len - 1.5, r * rh, 1.5, rh);
          x += len;
        }
        ctx.fillStyle = 'rgba(48,28,12,0.45)';
        ctx.fillRect(0, r * rh, w, 1.5);
      }
    },
    { repeat: [2.4, 1.8], anisotropy: 8 },
  );
}
