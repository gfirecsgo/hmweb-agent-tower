/**
 * Shared runtime for the 3D office: scene context (people + quality config) and motion
 * preferences readable from useFrame without React re-renders.
 */
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { AgentSnapshot } from '../../shared/protocol.ts';
import { useOfficeStore, type Quality } from '../state/store.ts';
import { FLOORS, type FloorId } from '../../shared/building.ts';
import { Crowd, type AgentSim } from './characters/crowd.ts';
import { placeOf } from './place.ts';

export interface QualityConfig {
  quality: Quality;
  shadows: boolean;
  shadowMapSize: number;
  postFx: boolean;
  /** Small decorative items. */
  detail: boolean;
  dpr: [number, number];
  /** Emissive multiplier (HDR bloom on high). */
  glow: number;
  pointLights: boolean;
}

export function qualityConfig(q: Quality): QualityConfig {
  switch (q) {
    case 'low':
      return { quality: q, shadows: false, shadowMapSize: 512, postFx: false, detail: false, dpr: [1, 1], glow: 1, pointLights: false };
    case 'medium':
      return { quality: q, shadows: true, shadowMapSize: 1024, postFx: false, detail: true, dpr: [1, 1.5], glow: 1, pointLights: false };
    default:
      return { quality: 'high', shadows: true, shadowMapSize: 2048, postFx: true, detail: true, dpr: [1, 2], glow: 2.4, pointLights: true };
  }
}

export type Variant = 'app' | 'preview';

/** Everyone in the building: one crowd per floor. */
export class People {
  readonly on = Object.fromEntries(FLOORS.map((f) => [f, new Crowd<AgentSnapshot>(placeOf(f))])) as Record<FloorId, Crowd<AgentSnapshot>>;

  /** Where someone is, with the world height of their floor. */
  find(key: string | null): { sim: AgentSim<AgentSnapshot>; crowd: Crowd<AgentSnapshot>; y: number } | undefined {
    if (!key) return undefined;
    for (const f of FLOORS) {
      const sim = this.on[f].get(key);
      if (sim) return { sim, crowd: this.on[f], y: this.on[f].place.y };
    }
    return undefined;
  }
}

export interface SceneCtx {
  people: People;
  config: QualityConfig;
  variant: Variant;
}

export const SceneContext = createContext<SceneCtx | null>(null);

export function useScene(): SceneCtx {
  const ctx = useContext(SceneContext);
  if (!ctx) throw new Error('useScene must be used inside <OfficeCanvas>');
  return ctx;
}

/* ----------------------------- reduced motion ------------------------------ */

const RM_QUERY = '(prefers-reduced-motion: reduce)';
let reduced = false;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia(RM_QUERY);
  reduced = mq.matches;
  mq.addEventListener?.('change', (e) => {
    reduced = e.matches;
    listeners.forEach((l) => l());
  });
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => reduced,
    () => false,
  );
}

/** Animations enabled (setting on and no reduced-motion preference). Safe to call per frame. */
export function animationsOn(): boolean {
  return useOfficeStore.getState().settings.animations && !reduced;
}

/** Global animation speed multiplier (0.5 .. 2). Safe to call per frame. */
export function animSpeed(): number {
  const s = useOfficeStore.getState().settings.animationSpeed;
  return Number.isFinite(s) ? Math.min(2, Math.max(0.5, s)) : 1;
}
