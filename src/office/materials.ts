/**
 * Art direction palette + shared materials.
 * Night-time executive office: walnut, navy and graphite walls, leather and brass, warm practical
 * lamps, and the HMWEB cyan (#37C8FF) used sparingly for LEDs and highlights.
 * Materials are module-level singletons (shared across meshes; three uploads them per renderer).
 */
import * as THREE from 'three';

export const BRAND = '#37C8FF';
export const BACKGROUND = '#070b14';

export const PALETTE = {
  floorWood: '#6b4e3b',
  oak: '#a97e57',
  oakLight: '#c4a27a',
  walnut: '#6d4931',
  walnutDark: '#432c1f',
  wall: '#4a566b',
  wallWarm: '#5a5f6b',
  wallSage: '#3a4a63',
  graphite: '#263042',
  graphiteSoft: '#364257',
  charcoal: '#141c2b',
  cream: '#f4eee2',
  sage: '#5f7896',
  sageDark: '#3d5f86',
  teal: '#2f6796',
  tealDark: '#1f4569',
  mustard: '#b5935a',
  terracotta: '#8f5a43',
  clay: '#7c5244',
  blush: '#c9a79b',
  metal: '#a9b0ad',
  chrome: '#d7dcda',
  plasticWhite: '#f2f1ec',
  screenOff: '#0a101c',
  water: '#8fc7e8',
  foliage: ['#5f8f5a', '#6f9e5f', '#4f7d4f', '#7fae6a', '#57875f', '#8bb874'],
  books: ['#c7714d', '#dba744', '#4e7f78', '#8fa98c', '#e8a99a', '#7fb8ff', '#3b403c', '#f4eee2', '#b39dff', '#37C8FF', '#ff8a8a', '#5f3f2b'],
  brand: BRAND,
} as const;

export type Finish = 'matte' | 'satin' | 'gloss' | 'metal' | 'fabric' | 'foliage' | 'ceramic' | 'glow';

const cache = new Map<Finish, THREE.Material>();

/** White-based materials: per-instance color comes from InstancedMesh.instanceColor. */
export function finishMaterial(f: Finish): THREE.Material {
  let m = cache.get(f);
  if (m) return m;
  switch (f) {
    case 'matte':
      m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0 });
      break;
    case 'satin':
      m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.02 });
      break;
    case 'gloss':
      m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.28, metalness: 0.05 });
      break;
    case 'ceramic':
      m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0 });
      break;
    case 'metal':
      m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.75 });
      break;
    case 'fabric':
      m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.97, metalness: 0 });
      break;
    case 'foliage':
      m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, metalness: 0, flatShading: true });
      break;
    case 'glow':
      m = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
      break;
  }
  cache.set(f, m);
  return m;
}
