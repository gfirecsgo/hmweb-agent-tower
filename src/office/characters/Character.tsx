/**
 * One person of the office: the realistic body (people/Person.tsx) placed and directed by its
 * AgentSim, plus what the office says about them (rings on the floor, badge, name tag, speech).
 * Never re-created on store upserts: keyed by agent.key, only its props change.
 */
import { Component, memo, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { AgentSnapshot } from '../../../shared/protocol.ts';
import { useOfficeStore } from '../../state/store.ts';
import { fp } from '../fp/runtime.ts';
import { BRAND } from '../materials.ts';
import { castFor } from '../people/cast.ts';
import { Person, type Acting, type Move } from '../people/Person.tsx';
import { SEAT_Y } from '../place.ts';
import { animationsOn, animSpeed } from '../runtime.ts';
import { badgeTexture, blobShadowTexture, ringTexture, type BadgeKind } from '../textures.ts';
import { angleDelta, approach, clamp } from '../util/random.ts';
import { AgentLabel } from './AgentLabel.tsx';
import { ChatBubble } from './ChatBubble.tsx';
import { Confetti } from './Confetti.tsx';
import { WALK_SPEED, type AgentSim } from './crowd.ts';

/** Top of the head, standing and seated. */
const TALL = 1.82;
const SEATED = 1.36;

/** What the body does for each thing the simulation decided. */
export function moveFor(sim: Pick<AgentSim, 'phase' | 'activity' | 'speed' | 'spot'>): Move {
  const moving = sim.phase === 'walking' || sim.phase === 'entering' || sim.phase === 'exiting';
  if (moving) return sim.speed > 0.08 ? 'walk' : 'idle';
  if (sim.phase === 'rising') return 'idle';
  const seated = !!sim.spot?.seat;
  switch (sim.activity) {
    case 'type':
    case 'laptop':
      return seated ? 'type' : 'phone';
    case 'relax':
      return seated ? 'relax' : 'idle';
    case 'slump':
      return seated ? 'think' : 'idle';
    case 'celebrate':
      return 'clap';
    case 'tap':
    case 'puzzled':
    case 'look':
      return seated ? 'sit' : 'look';
    case 'drink':
    case 'read':
    case 'phone':
      return seated ? 'sit' : sim.activity;
    default:
      return seated ? 'sit' : 'idle';
  }
}

function badgeFor(state: AgentSnapshot['state']): BadgeKind | null {
  switch (state) {
    case 'waiting':
      return 'waiting';
    case 'error':
    case 'blocked':
      return 'error';
    case 'unknown':
      return 'unknown';
    case 'done':
    case 'delivered':
      return 'done';
    default:
      return null;
  }
}

let shared: { plane: THREE.PlaneGeometry; hit: THREE.CylinderGeometry } | null = null;
function geometries() {
  if (!shared) {
    const hit = new THREE.CylinderGeometry(0.36, 0.36, 1.8, 8);
    hit.translate(0, 0.9, 0);
    shared = { plane: new THREE.PlaneGeometry(1, 1), hit };
  }
  return shared;
}

function createMats() {
  const flat = (c: string, opacity: number) => new THREE.MeshBasicMaterial({ color: c, map: ringTexture(), transparent: true, opacity, depthWrite: false, toneMapped: false });
  return {
    shadow: new THREE.MeshBasicMaterial({ color: '#000000', map: blobShadowTexture(), transparent: true, opacity: 0.3, depthWrite: false }),
    selected: flat(BRAND, 0.95),
    hovered: flat('#ffffff', 0.5),
    error: flat('#ff4d4d', 0.9),
    badge: new THREE.SpriteMaterial({ map: badgeTexture('waiting'), transparent: true, depthWrite: false, toneMapped: false }),
    toolBadge: new THREE.SpriteMaterial({ map: badgeTexture('toolError'), transparent: true, depthWrite: false, toneMapped: false }),
  };
}

/** A model that did not load leaves the name tag standing instead of taking the office down. */
class BodyBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    console.error('[agent-office-3d] person model:', error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

interface Props {
  sim: AgentSim<AgentSnapshot>;
  agent: AgentSnapshot;
  showLabel: boolean;
  shadows: boolean;
  /** False for the first-person player and for floors out of sight: no click / hover. */
  interactive?: boolean;
}

export const Character = memo(function Character({ sim, agent, showLabel, shadows, interactive = true }: Props) {
  const key = agent.key;
  const whole = useOfficeStore((st) => st.wholeBuilding && st.viewMode === 'overview');
  const selected = useOfficeStore((s) => s.selectedKey === key);
  const hovered = useOfficeStore((s) => s.hoveredKey === key);
  const chatting = useOfficeStore((s) => s.chatKey === key);
  const cast = useMemo(() => castFor(key), [key]);
  const g = geometries();
  const mats = useMemo(createMats, []);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const above = useRef<THREE.Group>(null);
  const rings = { shadow: useRef<THREE.Mesh>(null), selected: useRef<THREE.Mesh>(null), hovered: useRef<THREE.Mesh>(null), error: useRef<THREE.Mesh>(null) };
  const badge = useRef<THREE.Sprite>(null);
  const toolBadge = useRef<THREE.Sprite>(null);
  const laptop = useRef<THREE.Group>(null);
  const acting = useRef<Acting>({ move: 'idle', rate: 1, opacity: 1, grey: 0, turn: 0 });
  const anim = useRef({ t: 0, talk: 0, badge: null as BadgeKind | null });

  // Reset the hover cursor if we unmount while hovered.
  useEffect(
    () => () => {
      const st = useOfficeStore.getState();
      if (st.hoveredKey === key) {
        st.hover(null);
        document.body.style.cursor = '';
      }
    },
    [key],
  );

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    useOfficeStore.getState().select(key);
  };
  const onOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    useOfficeStore.getState().hover(key);
    document.body.style.cursor = 'pointer';
  };
  const onOut = () => {
    const st = useOfficeStore.getState();
    if (st.hoveredKey === key) st.hover(null);
    document.body.style.cursor = '';
  };

  useFrame((_, deltaRaw) => {
    if (!root.current || !body.current) return;
    const s = sim;
    const st = anim.current;
    const animate = animationsOn();
    const delta = Math.min(deltaRaw, 0.1);
    st.t += animate ? delta * animSpeed() : 0;
    const t = st.t;
    const sit = clamp(s.sit, 0, 1);

    root.current.position.set(s.x, 0, s.z);
    body.current.position.y = sit * (s.seatY - SEAT_Y);

    // facing whoever talks to them in first person: seated people turn a little and move the head
    const talking = useOfficeStore.getState().chatKey === key && (fp.phase === 'fp' || fp.phase === 'enter');
    st.talk = approach(st.talk, talking ? 1 : 0, delta * 3);
    const rel = st.talk > 0.001 ? angleDelta(s.yaw, Math.atan2(fp.player.x - s.x, fp.player.z - s.z)) : 0;
    const turn = clamp(rel, sit > 0.5 ? -0.25 : -1.7, sit > 0.5 ? 0.25 : 1.7);
    root.current.rotation.y = s.yaw + turn * st.talk;

    const a = acting.current;
    a.move = talking && s.phase === 'idle' && !s.spot?.seat ? 'talk' : moveFor(s);
    a.rate = animate ? animSpeed() * (a.move === 'walk' ? clamp(s.speed / WALK_SPEED, 0.5, 2.4) : 1) : 0;
    a.turn = clamp(rel - turn, -0.9, 0.9) * st.talk;
    const fade = clamp(s.fade, 0, 1) * (animate ? clamp(s.appear * 2, 0, 1) : 1);
    a.opacity = fade;
    a.grey = s.grey;
    root.current.visible = fade > 0.01;
    if (laptop.current) laptop.current.visible = s.activity === 'laptop' && sit > 0.9;

    // ---- floor marks ---------------------------------------------------------------
    mats.shadow.opacity = (shadows ? 0.25 : 0.42) * fade;
    const pulse = animate ? Math.sin(t * 4) : 0;
    if (rings.selected.current) {
      rings.selected.current.visible = selected;
      rings.selected.current.scale.setScalar(1.15 + pulse * 0.05);
      mats.selected.opacity = (0.85 + pulse * 0.15) * Math.max(0.4, fade);
    }
    if (rings.hovered.current) rings.hovered.current.visible = hovered && !selected;
    if (rings.error.current) {
      rings.error.current.visible = s.state === 'error';
      rings.error.current.scale.setScalar(1.05 + (pulse * 0.5 + 0.5) * 0.2);
    }

    // ---- above the head --------------------------------------------------------------
    if (above.current) above.current.position.y = TALL + (SEATED - TALL) * sit;
    const kind = badgeFor(s.state);
    if (badge.current) {
      if (kind && kind !== st.badge) {
        mats.badge.map = badgeTexture(kind);
        mats.badge.needsUpdate = true;
      }
      st.badge = kind;
      badge.current.visible = kind !== null;
      badge.current.position.y = 0.24 + (kind === 'waiting' ? pulse * 0.03 : 0);
      mats.badge.opacity = fade;
    }
    if (toolBadge.current) {
      toolBadge.current.visible = s.state !== 'error' && agent.toolErrorUntil !== undefined && agent.toolErrorUntil > Date.now();
      mats.toolBadge.opacity = fade;
    }
  });

  return (
    <group ref={root} name={`agent:${key}`}>
      <mesh ref={rings.shadow} geometry={g.plane} material={mats.shadow} rotation-x={-Math.PI / 2} position-y={0.014} scale={0.85} renderOrder={1} />
      <mesh ref={rings.error} geometry={g.plane} material={mats.error} rotation-x={-Math.PI / 2} position-y={0.018} visible={false} renderOrder={2} />
      <mesh ref={rings.hovered} geometry={g.plane} material={mats.hovered} rotation-x={-Math.PI / 2} position-y={0.02} scale={1.1} visible={false} renderOrder={2} />
      <mesh ref={rings.selected} geometry={g.plane} material={mats.selected} rotation-x={-Math.PI / 2} position-y={0.022} visible={false} renderOrder={3} />

      {/* invisible hit volume for pointer events */}
      {interactive && <mesh geometry={g.hit} visible={false} onClick={onClick} onPointerOver={onOver} onPointerOut={onOut} />}

      <group ref={body}>
        <BodyBoundary>
          <Suspense fallback={null}>
            <Person cast={cast} acting={acting} shadows={shadows} seed={sim.seed} name={`person:${key}`} />
          </Suspense>
        </BodyBoundary>
        <group ref={laptop} position={[0, 0.765, 0.42]} visible={false}>
          <mesh>
            <boxGeometry args={[0.32, 0.016, 0.22]} />
            <meshStandardMaterial color="#8b919c" metalness={0.6} roughness={0.35} />
          </mesh>
          <mesh position={[0, 0.1, 0.13]} rotation-x={0.25}>
            <boxGeometry args={[0.32, 0.21, 0.01]} />
            <meshStandardMaterial color="#8b919c" metalness={0.6} roughness={0.35} />
          </mesh>
        </group>
      </group>

      <group ref={above} position-y={TALL}>
        <sprite ref={badge} material={mats.badge} position={[0, 0.24, 0]} scale={0.32} visible={false} renderOrder={10} />
        <sprite ref={toolBadge} material={mats.toolBadge} position={[0.3, 0.16, 0]} scale={0.2} visible={false} renderOrder={10} />
        {/* Seen from outside, a tag any higher would sit on the floor above. */}
        {showLabel && <AgentLabel agent={agent} sim={sim} selected={selected} hovered={hovered} y={whole ? 0.08 : 0.46} />}
        {chatting && <ChatBubble agentKey={key} y={0.46} headY={-0.1} />}
      </group>
      <Confetti sim={sim} height={1.9} />
    </group>
  );
});
