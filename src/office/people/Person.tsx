/**
 * A realistic person: skinned model + recorded movements, blended with short crossfades.
 * The parent decides where the person is; this component only acts.
 */
import { useEffect, useMemo, type RefObject } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CastMember } from './cast.ts';

export type Move = 'walk' | 'idle' | 'look' | 'talk' | 'clap' | 'sit' | 'relax' | 'desk' | 'think' | 'drink' | 'phone' | 'read' | 'type';

/** What the parent wants right now; read every frame, never through React. */
export interface Acting {
  move: Move;
  /** Playback speed (0 freezes the pose). */
  rate: number;
  /** 0..1 */
  opacity: number;
  grey: number;
  /** Extra turn of the head, e.g. towards whoever is talking to them (radians). */
  turn?: number;
}

const base = import.meta.env.BASE_URL;
export const modelUrl = (model: string): string => `${base}pessoas/${model}.glb`;
export const MOVES_URL = `${base}pessoas/movimentos.glb`;

/**
 * Pictures inside the models are read as <img>, which the office's security policy allows, and
 * not with fetch, which it does not.
 */
const asImages = (loader: GLTFLoader) => {
  loader.register((parser) => {
    (parser as unknown as { textureLoader: THREE.TextureLoader }).textureLoader = new THREE.TextureLoader(parser.options.manager);
    return { name: 'as-images' };
  });
};

const FADE = 0.35;
const UP = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Quaternion();
const _q = new THREE.Quaternion();

export function Person({ cast, acting, shadows, seed = 0, name }: { cast: CastMember; acting: RefObject<Acting>; shadows: boolean; seed?: number; name?: string }) {
  const model = useLoader(GLTFLoader, modelUrl(cast.model), asImages);
  const moves = useLoader(GLTFLoader, MOVES_URL);

  const actor = useMemo(() => {
    const root = cloneSkinned(model.scene);
    const mats: THREE.MeshStandardMaterial[] = [];
    root.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      const m = (mesh.material as THREE.MeshStandardMaterial).clone();
      mesh.material = m;
      mats.push(m);
      // The bounding sphere of the T-pose does not follow the movement.
      mesh.frustumCulled = false;
    });
    if (cast.sunglasses) wearSunglasses(root, mats);
    const head = root.getObjectByName('Bip01_Head') ?? null;
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map<Move, THREE.AnimationAction>();
    for (const clip of moves.animations) {
      const [body, name] = clip.name.split('_');
      if (body === cast.body) actions.set(name as Move, mixer.clipAction(clip));
    }
    return { root, head, neck: new THREE.Quaternion(), turned: false, mats, mixer, actions, now: null as Move | null, opacity: 1, grey: 0, color: mats.map((m) => m.color.clone()) };
  }, [model, moves, cast]);

  useEffect(() => {
    actor.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = shadows;
    });
  }, [actor, shadows]);

  useEffect(
    () => () => {
      actor.mixer.stopAllAction();
      // React may run this and mount the same actor again: the next frame starts over.
      actor.now = null;
      actor.mats.forEach((m) => m.dispose());
    },
    [actor],
  );

  useFrame((_, delta) => {
    const a = acting.current;
    // The mixer only writes what changed, so last frame's extra turn is undone first.
    if (actor.turned && actor.head) actor.head.quaternion.copy(actor.neck);
    actor.turned = false;
    if (a.move !== actor.now) {
      const next = actor.actions.get(a.move) ?? actor.actions.get('idle')!;
      const prev = actor.now && actor.actions.get(actor.now);
      next.reset().setEffectiveWeight(1).play();
      // Two people doing the same thing must not move in step.
      next.time = seed * next.getClip().duration;
      if (prev && prev !== next && a.rate > 0) next.crossFadeFrom(prev, FADE, false);
      else if (prev && prev !== next) prev.stop();
      actor.now = a.move;
      actor.mixer.update(0);
    }
    if (a.rate > 0) actor.mixer.update(Math.min(delta, 0.1) * a.rate);
    if (a.turn && actor.head?.parent) {
      actor.neck.copy(actor.head.quaternion);
      actor.turned = true;
      actor.head.parent.getWorldQuaternion(_p);
      actor.head.quaternion.premultiply(_q.setFromAxisAngle(UP, a.turn).multiply(_p)).premultiply(_p.invert());
    }
    if (Math.abs(a.opacity - actor.opacity) > 0.004 || Math.abs(a.grey - actor.grey) > 0.004) {
      actor.opacity = a.opacity;
      actor.grey = a.grey;
      const see = a.opacity < 0.995;
      actor.mats.forEach((m, i) => {
        m.color.copy(actor.color[i]).multiplyScalar(1 - a.grey * 0.55);
        m.opacity = a.opacity;
        if (m.transparent !== see) {
          m.transparent = see;
          m.needsUpdate = true;
        }
      });
    }
  });

  return <primitive object={actor.root} name={name} />;
}

/** The CEO's sunglasses, modeled around the eyes and carried by the head bone. */
function wearSunglasses(root: THREE.Object3D, mats: THREE.MeshStandardMaterial[]): void {
  root.updateMatrixWorld(true);
  const head = root.getObjectByName('Bip01_Head');
  const l = root.getObjectByName('Bip01_LEye');
  const r = root.getObjectByName('Bip01_REye');
  if (!head || !l || !r) return;
  const pl = l.getWorldPosition(new THREE.Vector3());
  const pr = r.getWorldPosition(new THREE.Vector3());
  const mid = pl.clone().add(pr).multiplyScalar(0.5);
  const half = Math.abs(pl.x - pr.x) / 2;
  const lens = new THREE.MeshStandardMaterial({ color: '#05070a', roughness: 0.08, metalness: 0.35, envMapIntensity: 1.6 });
  const frame = new THREE.MeshStandardMaterial({ color: '#0a0b0e', roughness: 0.35 });
  mats.push(lens, frame);
  const g = new THREE.Group();
  g.position.copy(root.worldToLocal(mid));
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    g.add(mesh);
  };
  const shape = new THREE.Shape();
  const w = 0.0285;
  const h = 0.0205;
  shape.moveTo(-w, h * 0.92);
  shape.lineTo(w, h);
  shape.quadraticCurveTo(w * 1.02, -h * 0.7, w * 0.35, -h);
  shape.quadraticCurveTo(-w * 0.75, -h * 1.02, -w, h * 0.92);
  for (const s of [-1, 1]) {
    const sh = new THREE.ExtrudeGeometry(shape, { depth: 0.0025, bevelEnabled: true, bevelSize: 0.0016, bevelThickness: 0.0012, bevelSegments: 2, curveSegments: 10 });
    if (s < 0) sh.scale(-1, 1, 1);
    const m = lens;
    m.side = THREE.DoubleSide;
    add(sh, m, s * (half + 0.0015), -0.001, 0.024, s * 0.16);
    add(new THREE.BoxGeometry(0.003, 0.007, 0.115), frame, s * (half + 0.0385), 0.012, -0.034, s * -0.05);
  }
  add(new THREE.BoxGeometry(0.02, 0.0045, 0.004), frame, 0, 0.011, 0.0285);
  add(new THREE.BoxGeometry(half * 2 + 0.06, 0.004, 0.004), frame, 0, 0.0185, 0.0265);
  root.add(g);
  root.updateMatrixWorld(true);
  head.attach(g);
}
