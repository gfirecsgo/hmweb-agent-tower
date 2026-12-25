/** Brazil, Espírito Santo and Spain in the CEO room: cloth on a pole, moving in a light indoor breeze. */
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { animationsOn, animSpeed } from '../runtime.ts';
import { flagTexture, type FlagId } from '../textures.ts';
import { FLAG_XS } from './pieces.ts';

const FLAGS: FlagId[] = ['brasil', 'espirito-santo', 'espanha'];
const L = 1.07; // along the flag's length, held open enough to read the arms and the mottos
const H = 0.75;
const COLS = 30;
const ROWS = 14;

/**
 * Cloth at time `t` (seconds). `u` goes from the pole (0) to the free end (1), `v` from top to bottom.
 * The hoist never leaves the pole; folds travel to the free end, which also lifts and sways a little.
 */
export function flagPoint(u: number, v: number, t: number, phase: number): [number, number, number] {
  const gust = 0.6 + 0.4 * Math.sin(t * 0.43 + phase);
  const lift = gust * 0.1 * (0.7 + 0.3 * Math.sin(t * 1.1 + phase * 2)) * u * u;
  const free = Math.min(1, u * 2.5);
  const fold = Math.sin(u * 13 + v * 2.2 - t * 2.4 + phase) * (0.028 + 0.022 * gust) * free;
  const sway = Math.sin(t * 0.8 + phase) * 0.05 * u * u;
  return [0.012 + u * 0.8 + lift * 0.3, -(v * H + u * (0.42 - v * 0.08)) + lift, fold + sway];
}

function drape(geo: THREE.BufferGeometry, t: number, phase: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, ...flagPoint(uv.getX(i), 1 - uv.getY(i), t, phase));
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

export function Flags({ x, z }: { x: number; z: number }) {
  const cloth = useMemo(
    () =>
      FLAGS.map((id, i) => {
        const geo = new THREE.PlaneGeometry(L, H, COLS, ROWS);
        const phase = i * 1.9;
        drape(geo, 0, phase);
        // The cloth never goes farther than this, so it is not measured again on every frame.
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.42, -0.55, 0), 1);
        return { geo, phase, mat: new THREE.MeshStandardMaterial({ map: flagTexture(id), side: THREE.DoubleSide, roughness: 0.85 }) };
      }),
    [],
  );
  useEffect(
    () => () =>
      cloth.forEach((c) => {
        c.geo.dispose();
        c.mat.dispose();
      }),
    [cloth],
  );
  const time = useRef(0);
  useFrame((_, delta) => {
    if (!animationsOn()) return;
    time.current += Math.min(delta, 0.1) * animSpeed();
    for (const c of cloth) drape(c.geo, time.current, c.phase);
  });
  return (
    <group position={[x, 2.26, z]}>
      {cloth.map((c, i) => (
        <mesh key={i} geometry={c.geo} material={c.mat} position={[FLAG_XS[i], 0, 0]} castShadow />
      ))}
    </group>
  );
}
