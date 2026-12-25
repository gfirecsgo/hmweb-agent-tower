/** The building's fixed parts: structure, furniture and the painted surfaces over them. */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { FLOORS, type FloorId } from '../../../shared/building.ts';
import type { ThreeEvent } from '@react-three/fiber';
import { useOfficeStore, type Locale } from '../../state/store.ts';
import { roadmapTexture } from './roadmap.ts';
import { FLOOR_STYLES } from '../floors.ts';
import { Kit } from './kit.ts';
import { canvasTexture, skyTexture } from '../textures.ts';
import { Flags } from './Flags.tsx';
import { PLAN, ROOM_H, SLAB_H, STOREYS, storeyY, type StoreyPlan, type WallItem } from './plan.ts';
import { buildRoof, buildShell, buildStorey, TOWER } from './shell.ts';
import { artTexture, boardTexture, circuitRugTexture, panoramaTexture, towerSignTexture, washTexture, oakTexture } from './textures.ts';

const W = PLAN.maxX - PLAN.minX;
const D = PLAN.maxZ - PLAN.minZ;

function useKit(make: (kit: Kit) => void, detail: boolean, glow: number, key: string): THREE.InstancedMesh[] {
  const meshes = useMemo(() => {
    const kit = new Kit({ detail, glow });
    make(kit);
    return kit.build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, glow, key]);
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);
  return meshes;
}

export interface BuildingProps {
  detail: boolean;
  glow: number;
  /** Seen from above with the storeys over it taken off, or null for the whole building. */
  open: FloorId | null;
  /** A click on a room (floor or walls), whoever is in it not included. */
  onPick?: (floor: FloorId) => void;
  /** Rooms react to the pointer: a click opens the floor. */
  doors: boolean;
}

export function Building({ detail, glow, open, onPick, doors }: BuildingProps) {
  const roof = useKit(buildRoof, detail, glow, 'roof');
  const shell = useKit(buildShell, detail, glow, 'shell');
  return (
    <group name="building">
      {shell.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
      {!open && roof.map((m) => <primitive key={m.uuid} object={m} />)}
      <TowerSign glow={glow} />
      <City />
      {FLOORS.map((f, i) => {
        const above = open !== null && i > FLOORS.indexOf(open);
        return (
          <group key={f} position={[0, storeyY(f), 0]} name={`storey:${f}`} visible={!above}>
            <Storey floor={f} detail={detail} glow={glow} ceiling={f !== open} onPick={above ? undefined : onPick} doors={doors} />
          </group>
        );
      })}
    </group>
  );
}

function Storey({ floor, detail, glow, ceiling, onPick, doors }: { floor: FloorId; ceiling: boolean } & Pick<BuildingProps, 'detail' | 'glow' | 'onPick' | 'doors'>) {
  const locale = useOfficeStore((s) => s.settings.locale);
  const plan = STOREYS[floor];
  const top = floor === FLOORS[FLOORS.length - 1];
  const meshes = useKit((kit) => buildStorey(kit, plan, FLOOR_STYLES[floor].accent, top), detail, glow, floor);
  return (
    <>
      {meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
      <Surfaces plan={plan} glow={glow} ceiling={ceiling && !top} locale={locale} onPick={onPick} doors={doors} />
    </>
  );
}

type SurfacesProps = { plan: StoreyPlan; ceiling: boolean; locale: Locale } & Pick<BuildingProps, 'glow' | 'onPick' | 'doors'>;

function Surfaces({ plan, glow, ceiling, locale, onPick, doors }: SurfacesProps) {
  const mats = useMemo(() => {
    const wood = oakTexture();
    return {
      floor: new THREE.MeshStandardMaterial({ map: wood, color: '#d8c4ad', roughness: 0.5, metalness: 0.02 }),
      wash: new THREE.MeshBasicMaterial({ map: washTexture(), color: '#ff9f4d', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: true }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#a9cfe6', transparent: true, opacity: 0.1, roughness: 0.04, metalness: 0, side: THREE.DoubleSide, depthWrite: false }),
      rug: new THREE.MeshStandardMaterial({ map: circuitRugTexture(), roughness: 1 }),
      ceiling: new THREE.MeshStandardMaterial({ color: '#5a514b', emissive: '#6b4f3a', emissiveIntensity: 0.22, roughness: 0.95, side: THREE.DoubleSide }),
    };
  }, []);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  // Handlers sit on the floor and the walls: whatever is in front of them leads to the same room.
  const pick = onPick && {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.delta < 6) onPick(plan.floor);
    },
    ...(doors && {
      onPointerOver: (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        document.body.style.cursor = 'pointer';
      },
      onPointerOut: () => {
        document.body.style.cursor = '';
      },
    }),
  };
  useEffect(
    () => () => {
      document.body.style.cursor = '';
    },
    [doors],
  );
  const g = plan.glass;
  const gh = ROOM_H - 0.04;
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} material={mats.floor} receiveShadow {...pick}>
        <planeGeometry args={[W, D]} />
      </mesh>
      {ceiling && (
        <mesh rotation-x={Math.PI / 2} position={[0, ROOM_H - 0.002, 0]} material={mats.ceiling}>
          <planeGeometry args={[W, D]} />
        </mesh>
      )}
      <mesh position={[0, ROOM_H / 2, PLAN.minZ + 0.012]} material={mats.wash} renderOrder={2} {...pick}>
        <planeGeometry args={[W, ROOM_H]} />
      </mesh>
      <mesh position={[PLAN.minX + 0.012, ROOM_H / 2, 0]} rotation-y={Math.PI / 2} material={mats.wash} renderOrder={2} {...pick}>
        <planeGeometry args={[D, ROOM_H]} />
      </mesh>
      {plan.rugs.map((r, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[r.x, 0.006 + i * 0.002, r.z]} material={mats.rug} receiveShadow>
          <planeGeometry args={[r.w, r.d]} />
        </mesh>
      ))}
      {plan.walls.map((w, i) => (
        <WallFace key={i} item={w} locale={locale} glow={glow} seed={i + FLOORS.indexOf(plan.floor) * 3} />
      ))}
      {g && (
        <>
          <mesh material={mats.glass} position={[(g.minX + g.door[0]) / 2, gh / 2, g.maxZ]} renderOrder={5}>
            <planeGeometry args={[g.door[0] - g.minX, gh]} />
          </mesh>
          <mesh material={mats.glass} position={[(g.door[1] + g.maxX) / 2, gh / 2, g.maxZ]} renderOrder={5}>
            <planeGeometry args={[g.maxX - g.door[1], gh]} />
          </mesh>
          <mesh material={mats.glass} position={[g.minX, gh / 2, (g.minZ + g.maxZ) / 2]} rotation-y={Math.PI / 2} renderOrder={5}>
            <planeGeometry args={[g.maxZ - g.minZ, gh]} />
          </mesh>
        </>
      )}
      {plan.pieces.filter((p) => p.kind === 'flags').map((p) => <Flags key="flags" x={p.x} z={p.z} />)}
    </group>
  );
}

/** The painted face of a wall item: city, whiteboard, art. Panels are drawn by <WallPanels/>, from live data. */
function WallFace({ item, glow, seed, locale }: { item: WallItem; glow: number; seed: number; locale: Locale }) {
  const mat = useMemo(() => {
    if (item.kind === 'window') {
      const m = new THREE.MeshBasicMaterial({ map: skyTexture(20 + seed, item.w / item.h), toneMapped: false });
      m.color.setScalar(glow > 1 ? 1.15 : 0.95);
      return m;
    }
    if (item.kind === 'board') return new THREE.MeshStandardMaterial({ map: boardTexture(seed), roughness: 0.4 });
    if (item.kind === 'roadmap') return new THREE.MeshBasicMaterial({ map: roadmapTexture(locale), toneMapped: false });
    if (item.kind === 'art') return new THREE.MeshStandardMaterial({ map: artTexture(seed), roughness: 0.6, emissive: '#ffffff', emissiveMap: artTexture(seed), emissiveIntensity: 0.35 });
    return null;
  }, [item, glow, seed, locale]);
  useEffect(() => () => mat?.dispose(), [mat]);
  if (!mat) return null;
  const off = item.kind === 'window' ? -0.06 : 0.045;
  return item.wall === 'back' ? (
    <mesh position={[item.u, item.y, PLAN.minZ + off]} material={mat}>
      <planeGeometry args={[item.w, item.h]} />
    </mesh>
  ) : (
    <mesh position={[PLAN.minX + off, item.y, item.u]} rotation-y={Math.PI / 2} material={mat}>
      <planeGeometry args={[item.w, item.h]} />
    </mesh>
  );
}

function TowerSign({ glow }: { glow: number }) {
  const mat = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ map: towerSignTexture(), transparent: true, toneMapped: false });
    m.color.setScalar(glow > 1 ? 1.35 : 1);
    return m;
  }, [glow]);
  useEffect(() => () => mat.dispose(), [mat]);
  const w = TOWER.maxX - TOWER.minX;
  return (
    <mesh position={[(TOWER.minX + TOWER.maxX) / 2, TOWER.h - 2.45, TOWER.maxZ + 0.02]} material={mat}>
      <planeGeometry args={[w * 0.92, (w * 0.92 * 1024) / 768]} />
    </mesh>
  );
}

function softGround(): THREE.CanvasTexture {
  return canvasTexture('soft-ground', 256, 256, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

/** Night city all around, and the dark ground that fades into it. */
function City() {
  const parts = useMemo(() => {
    const map = panoramaTexture();
    map.wrapS = THREE.RepeatWrapping;
    map.repeat.set(3, 1);
    const sky = new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, toneMapped: false, depthWrite: false, fog: false });
    const ground = new THREE.MeshBasicMaterial({ color: '#050a14', toneMapped: false, map: softGround(), transparent: true, depthWrite: false });
    return { sky, ground };
  }, []);
  useEffect(
    () => () => {
      parts.sky.dispose();
      parts.ground.dispose();
    },
    [parts],
  );
  return (
    <>
      <mesh material={parts.sky} position={[0, 6, 0]} renderOrder={-10}>
        <cylinderGeometry args={[95, 95, 74, 64, 1, true]} />
      </mesh>
      <mesh material={parts.ground} rotation-x={-Math.PI / 2} position={[0, -SLAB_H - 0.9, 0]}>
        <circleGeometry args={[34, 64]} />
      </mesh>
    </>
  );
}
