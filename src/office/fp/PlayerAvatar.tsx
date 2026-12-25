/**
 * The first-person player's body: a person like the others, labelled "VOCÊ"/"YOU". It is visible
 * from the agent's eyes and during the camera blends, and hidden while the camera sits inside its head.
 */
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AgentSnapshot } from '../../../shared/protocol.ts';
import { useT } from '../../i18n/index.ts';
import { useOfficeStore } from '../../state/store.ts';
import { AgentSim } from '../characters/crowd.ts';
import { Character } from '../characters/Character.tsx';
import { placeOf } from '../place.ts';
import { EYE_HEIGHT, PLAYER_COLOR, PLAYER_KEY } from './player.ts';
import { fp, playerHidden } from './runtime.ts';

const eye = new THREE.Vector3();

export function PlayerAvatar({ shadows }: { shadows: boolean }) {
  const t = useT();
  const showLabels = useOfficeStore((s) => s.settings.showLabels);
  const name = t('fp.you');
  const agent = useMemo<AgentSnapshot>(
    () => ({
      key: PLAYER_KEY,
      provider: 'demo',
      kind: 'main',
      sessionId: 'player',
      shortId: 'you',
      name,
      color: PLAYER_COLOR,
      deskIndex: -1,
      state: 'available',
      stateSince: 0,
      createdAt: 0,
      lastEventAt: 0,
      toolCount: 0,
      errorCount: 0,
      recent: [],
      simulated: false,
    }),
    [name],
  );
  const sim = useMemo(() => {
    const s = new AgentSim<AgentSnapshot>(agent);
    s.appear = 1;
    s.phase = 'idle';
    s.activity = 'idle';
    return s;
  }, [agent]);

  // Runs before the character reads its pose (the crowd step uses priority -1 as well).
  useFrame(({ camera }, delta) => {
    const p = fp.player;
    sim.x = p.x;
    sim.z = p.z;
    sim.yaw = p.yaw;
    const moving = p.speed > 0.05;
    sim.walk += ((moving ? Math.min(1, p.speed / 2.4) : 0) - sim.walk) * Math.min(1, delta * 10);
    sim.walkPhase = p.walkPhase;
    sim.phase = moving ? 'walking' : 'idle';
    // Fades as the camera comes close, so a blend never passes through the inside of the head.
    const { floor } = useOfficeStore.getState();
    const away = camera.position.distanceTo(eye.set(p.x, placeOf(floor).y + EYE_HEIGHT, p.z));
    sim.fade = playerHidden() ? 0 : Math.min(1, Math.max(0, (away - 0.8) / 1.2));
  }, -1);

  return <Character sim={sim} agent={agent} showLabel={showLabels && !playerHidden()} shadows={shadows} interactive={false} />;
}
