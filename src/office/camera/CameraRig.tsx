/**
 * Camera of the building, with OrbitControls.
 * - home framing of the whole building or of one floor (views.ts); going from one to the other is
 *   a smooth move
 * - zoom / rotate / pan with limits (never behind the solid walls, never under the ground)
 * - store camera commands (reset, zoom, rotation, pan) as smooth tweens
 * - follow mode: the orbit target tracks a person while the user can still zoom/rotate
 * - focus command: one smooth move onto a person, then the camera is free (never touches followKey)
 * - gentle sway when auto-rotation is on, always in the landing preview, which has no wheel zoom
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { FloorId } from '../../../shared/building.ts';
import { useOfficeStore } from '../../state/store.ts';
import { useReducedMotion, useScene } from '../runtime.ts';
import { clamp, damp } from '../util/random.ts';
import { FOV, MAX_AZ, MIN_AZ, viewOf, type View } from './views.ts';

/** Distances relative to the home framing. */
const NEAR = 0.16;
const FAR = 1.5;
const FOLLOW = 0.5;
const FOCUS = 0.5;
/** Height of the chest, where the camera looks when it frames someone. */
const CHEST = 1.05;
const SWAY = { angle: THREE.MathUtils.degToRad(11), period: 46 };

interface Shot {
  target: THREE.Vector3;
  az: number;
  polar: number;
  dist: number;
}

interface Tween {
  t: number;
  dur: number;
  /** Person whose live position replaces `to.target` every frame (focus command). */
  track?: string;
  from: Shot;
  to: Shot;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const homeOf = (v: View): Shot => ({ target: new THREE.Vector3(...v.target), az: v.az, polar: v.polar, dist: v.dist });

/** `floor` null: the whole building. */
export function CameraRig({ floor }: { floor: FloorId | null }) {
  const { people, variant } = useScene();
  const preview = variant === 'preview';
  const controls = useRef<OrbitControlsImpl>(null);
  // Captured once: first person temporarily makes another camera the default.
  const getThree = useThree((s) => s.get);
  const [camera] = useState(() => getThree().camera as THREE.PerspectiveCamera);
  const outside = useOfficeStore((s) => s.viewMode === 'overview');
  const size = useThree((s) => s.size);
  const autoRotate = useOfficeStore((s) => s.settings.autoRotate) || preview;
  const followKey = useOfficeStore((s) => s.followKey);
  const cameraCommand = useOfficeStore((s) => s.cameraCommand);
  const reduced = useReducedMotion();

  const view = useRef(viewOf(floor, size.width, size.height));
  const tween = useRef<Tween | null>(null);
  const handledNonce = useRef(useOfficeStore.getState().cameraCommand?.nonce ?? 0);
  const held = useRef(false);
  const sway = useRef(0);
  const tmp = useRef({ v: new THREE.Vector3(), s: new THREE.Spherical() });
  const finePointer = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: fine)').matches : true;

  const shot = (): Shot => {
    const target = controls.current?.target.clone() ?? new THREE.Vector3(...view.current.target);
    const { v, s } = tmp.current;
    s.setFromVector3(v.copy(camera.position).sub(target));
    return { target, az: s.theta, polar: s.phi, dist: s.radius };
  };
  const apply = (p: Shot) => {
    const { bounds: b, minPolar, maxPolar, dist } = view.current;
    p.target.set(clamp(p.target.x, ...b.x), clamp(p.target.y, ...b.y), clamp(p.target.z, ...b.z));
    controls.current?.target.copy(p.target);
    const polar = clamp(p.polar, minPolar, maxPolar);
    camera.position.setFromSphericalCoords(p.dist, polar, clamp(p.az, MIN_AZ, MAX_AZ)).add(p.target);
    camera.lookAt(p.target);
    camera.userData.closeness = dist / p.dist;
  };
  const startTween = (to: Partial<Shot>, dur = 0.7, track?: string) => {
    const from = shot();
    tween.current = { t: 0, dur: reduced ? 0.001 : dur, track, from, to: { ...from, target: from.target.clone(), ...to } };
  };

  useLayoutEffect(() => {
    camera.fov = FOV;
    camera.near = 0.3;
    camera.far = 260;
    camera.updateProjectionMatrix();
    apply(homeOf(view.current));
    controls.current?.update();
    // run once on mount; floors and sizes are handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  // Another floor, or the whole building.
  const shown = useRef(floor);
  useEffect(() => {
    view.current = viewOf(floor, size.width, size.height);
    if (shown.current === floor) return;
    shown.current = floor;
    sway.current = 0;
    const key = useOfficeStore.getState().followKey;
    const { target, ...home } = homeOf(view.current);
    startTween(key ? { target, dist: home.dist * FOLLOW } : { target, ...home }, 1.1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floor]);

  // Keep the framing proportional on resize.
  useEffect(() => {
    const prev = view.current.dist;
    view.current = viewOf(floor, size.width, size.height);
    const k = view.current.dist / prev;
    if (Math.abs(k - 1) < 1e-3) return;
    if (tween.current) tween.current.to.dist *= k;
    else {
      const p = shot();
      apply({ ...p, dist: p.dist * k });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height]);

  // Camera commands from the UI.
  useEffect(() => {
    if (!cameraCommand || cameraCommand.nonce === handledNonce.current) return;
    handledNonce.current = cameraCommand.nonce;
    const now = shot();
    const home = view.current.dist;
    const near = (d: number) => clamp(d, home * NEAR, home * FAR);
    const step = 2 * now.dist * Math.tan(THREE.MathUtils.degToRad(FOV) / 2) * 0.22;
    const right = new THREE.Vector3(Math.cos(now.az), 0, -Math.sin(now.az));
    // Around the building, up and down follow its height; on one floor they walk over it.
    const ahead = floor ? new THREE.Vector3(-Math.sin(now.az), 0, -Math.cos(now.az)) : new THREE.Vector3(0, 1, 0);
    const pan = (dir: THREE.Vector3, k: number) => startTween({ target: now.target.clone().addScaledVector(dir, step * k) }, 0.4);
    switch (cameraCommand.type) {
      case 'reset':
        useOfficeStore.getState().follow(null);
        startTween(homeOf(view.current), 0.9);
        break;
      case 'zoomIn':
        startTween({ dist: near(now.dist / 1.35) }, 0.35);
        break;
      case 'zoomOut':
        startTween({ dist: near(now.dist * 1.35) }, 0.35);
        break;
      case 'rotateLeft':
        startTween({ az: clamp(now.az + Math.PI / 6, MIN_AZ, MAX_AZ) }, 0.5);
        break;
      case 'rotateRight':
        startTween({ az: clamp(now.az - Math.PI / 6, MIN_AZ, MAX_AZ) }, 0.5);
        break;
      case 'panLeft':
        pan(right, -1);
        break;
      case 'panRight':
        pan(right, 1);
        break;
      case 'panUp':
        pan(ahead, 1);
        break;
      case 'panDown':
        pan(ahead, -1);
        break;
      case 'focus': {
        const who = people.find(cameraCommand.key ?? null);
        if (who) startTween({ target: new THREE.Vector3(who.sim.x, who.y + CHEST, who.sim.z), dist: Math.min(now.dist, home * FOCUS), polar: view.current.polar }, 1, who.sim.key);
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraCommand]);

  // Following someone starts a little closer.
  useEffect(() => {
    if (followKey && shot().dist > view.current.dist * (FOLLOW + 0.1)) startTween({ dist: view.current.dist * FOLLOW }, 0.9, followKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followKey]);

  useFrame((_, deltaRaw) => {
    const c = controls.current;
    if (!c) return;
    const delta = Math.min(deltaRaw, 0.1);
    const v = view.current;
    c.minDistance = v.dist * NEAR;
    c.maxDistance = v.dist * FAR;
    c.minPolarAngle = v.minPolar;
    c.maxPolarAngle = v.maxPolar;

    const tw = tween.current;
    if (tw) {
      tw.t += delta;
      const k = ease(clamp(tw.t / tw.dur, 0, 1));
      const who = tw.track ? people.find(tw.track) : undefined;
      if (who) tw.to.target.set(who.sim.x, who.y + CHEST, who.sim.z);
      const mix = (a: number, b: number) => a + (b - a) * k;
      apply({ target: tw.from.target.clone().lerp(tw.to.target, k), az: mix(tw.from.az, tw.to.az), polar: mix(tw.from.polar, tw.to.polar), dist: mix(tw.from.dist, tw.to.dist) });
      if (tw.t >= tw.dur) tween.current = null;
      return;
    }

    const p = shot();
    // Follow someone: the target moves, the angle and the distance stay.
    const who = people.find(useOfficeStore.getState().followKey);
    if (who) {
      p.target.set(damp(p.target.x, who.sim.x, 4, delta), damp(p.target.y, who.y + CHEST, 4, delta), damp(p.target.z, who.sim.z, 4, delta));
      apply(p);
    } else if (autoRotate && !reduced && !held.current && outside) {
      const before = Math.sin(sway.current);
      sway.current += (delta / SWAY.period) * Math.PI * 2;
      apply({ ...p, az: p.az + (Math.sin(sway.current) - before) * SWAY.angle });
    } else {
      const b = v.bounds;
      if (p.target.x < b.x[0] || p.target.x > b.x[1] || p.target.y < b.y[0] || p.target.y > b.y[1] || p.target.z < b.z[0] || p.target.z > b.z[1]) apply(p);
      camera.userData.closeness = v.dist / p.dist;
    }
  });

  return (
    <OrbitControls
      ref={controls}
      camera={camera}
      enabled={outside}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.5}
      zoomSpeed={0.9}
      panSpeed={0.9}
      zoomToCursor={!preview}
      minAzimuthAngle={MIN_AZ}
      maxAzimuthAngle={MAX_AZ}
      enableZoom={!preview}
      enablePan={!preview}
      enableRotate={!preview || finePointer}
      onStart={() => {
        held.current = true;
        tween.current = null;
      }}
      onEnd={() => {
        held.current = false;
      }}
    />
  );
}
