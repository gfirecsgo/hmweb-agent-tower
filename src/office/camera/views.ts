/** Framings of the camera: the whole building, or one floor seen from above its open corner. */
import type { FloorId } from '../../../shared/building.ts';
import { BUILDING_H, storeyY } from '../building/plan.ts';

export const FOV = 24;
const rad = Math.PI / 180;

export interface View {
  target: [number, number, number];
  /** Azimuth and polar angle, radians. */
  az: number;
  polar: number;
  dist: number;
  /** Box the target may be moved in. */
  bounds: { x: [number, number]; y: [number, number]; z: [number, number] };
  minPolar: number;
  maxPolar: number;
}

/** The two back walls are solid: from behind them there is nothing to see. */
export const MIN_AZ = -4 * rad;
export const MAX_AZ = 86 * rad;

/** Width of the building and its tower as seen in the opening view, in meters. */
const WHOLE_W = 18.2;
/** Room for the names of the floors, in pixels. */
const NAMES_PX = 235;

/** Distance at which a w × h meters frame fits the viewport. */
function fit(w: number, h: number, aspect: number): number {
  const t = Math.tan((FOV * rad) / 2);
  return Math.max(h / 2 / t, w / 2 / (t * aspect));
}

export function viewOf(floor: FloorId | null, width: number, height: number): View {
  const aspect = width / Math.max(1, height);
  const tall = aspect < 0.9;
  if (!floor) {
    // From tablets up the names of the floors stand on the left, tied to the building.
    const names = width >= 640 ? NAMES_PX : 0;
    const dist = names ? fit((WHOLE_W * width) / (width - names), 22.2, aspect) : fit(18.5, 24, aspect);
    const meters = (2 * Math.tan((FOV * rad) / 2) * dist) / height;
    // How far the building moves to the right to leave them room.
    const aside = names ? Math.max(0, names * meters + (WHOLE_W - width * meters) / 2) : 0;
    return {
      target: [1.25 - aside * Math.cos(41 * rad), names ? 8.2 : 8.0, aside * Math.sin(41 * rad)],
      az: 41 * rad,
      polar: 81 * rad,
      dist,
      bounds: { x: [-9, 9], y: [0, BUILDING_H], z: [-6, 7] },
      minPolar: 40 * rad,
      maxPolar: 88 * rad,
    };
  }
  const y = storeyY(floor);
  return {
    // A little to the side on wide screens: the list of floors covers the left corner.
    target: tall ? [0, y + 0.4, 0.2] : [-0.55, y + 0.85, 0.5],
    az: 41 * rad,
    polar: 69 * rad,
    dist: tall ? fit(15.5, 10, aspect) : fit(16.4, 8.6, aspect),
    bounds: { x: [-6, 6], y: [y, y + 2], z: [-4.5, 4.5] },
    minPolar: 20 * rad,
    maxPolar: 84 * rad,
  };
}
