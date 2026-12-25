/**
 * HMWEB: the path of a website, from the client's request to the director's approval. It is the
 * planned way of working, and the board says so.
 */
import type * as THREE from 'three';
import { translate } from '../../i18n/index.ts';
import type { Locale } from '../../state/store.ts';
import { BRAND, PALETTE } from '../materials.ts';
import { canvasTexture, SANS } from '../textures.ts';

const TEX_W = 1024;
const TEX_H = 704;

const STEPS = ['ceo', 'coo', 'research', 'design', 'development', 'qa', 'security', 'present', 'director'] as const;

/** Board text for a locale (exported for tests). */
export function roadmapLines(locale: Locale): { who: string; what: string }[] {
  return STEPS.map((step) => {
    const [who, what] = translate(locale, `roadmap.step.${step}`).split('|');
    return { who, what };
  });
}

export function roadmapTexture(locale: Locale): THREE.CanvasTexture {
  return canvasTexture(
    `roadmap-${locale}`,
    TEX_W,
    TEX_H,
    (ctx, w, h) => {
      ctx.fillStyle = '#0b1322';
      ctx.fillRect(0, 0, w, h);
      // header band
      ctx.fillStyle = BRAND;
      ctx.fillRect(0, 0, w, 10);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.font = `700 66px ${SANS}`;
      ctx.fillStyle = BRAND;
      ctx.fillText(translate(locale, 'roadmap.title'), 56, 104);
      ctx.font = `500 30px ${SANS}`;
      ctx.fillStyle = '#9fb0c6';
      ctx.fillText(translate(locale, 'roadmap.subtitle'), 58, 148);

      roadmapLines(locale).forEach((line, i, all) => {
        const y = 214 + i * 55;
        ctx.font = `700 38px ${SANS}`;
        ctx.fillStyle = i === all.length - 1 ? PALETTE.mustard : BRAND;
        ctx.fillText(line.who, 58, y);
        ctx.font = `500 38px ${SANS}`;
        ctx.fillStyle = '#f4f7ff';
        ctx.fillText(line.what, 392, y);
      });
    },
    { text: true, anisotropy: 8 },
  );
}
