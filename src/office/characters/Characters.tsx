import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { FLOORS, type FloorId } from '../../../shared/building.ts';
import type { AgentSnapshot } from '../../../shared/protocol.ts';
import { floorOf, matchesFilters, useOfficeStore } from '../../state/store.ts';
import { DeskScreens } from '../building/DeskScreens.tsx';
import { fp } from '../fp/runtime.ts';
import { PlayerAvatar } from '../fp/PlayerAvatar.tsx';
import { placeOf } from '../place.ts';
import { animationsOn, animSpeed, useScene } from '../runtime.ts';
import { Character } from './Character.tsx';
import { LabelLayout, LabelLayoutContext } from './labelLayout.ts';

/** Everyone in the building, floor by floor. `upTo` is the highest floor in sight. */
export function Characters({ upTo, only }: { upTo: FloorId; only: FloorId | null }) {
  const { variant, config } = useScene();
  const agents = useOfficeStore((s) => s.agents);
  const filters = useOfficeStore((s) => s.filters);
  const floor = useOfficeStore((s) => s.floor);
  const [labels] = useState(() => new LabelLayout());
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);

  const byFloor = useMemo(() => {
    const out = Object.fromEntries(FLOORS.map((f) => [f, [] as AgentSnapshot[]])) as Record<FloorId, AgentSnapshot[]>;
    for (const a of Object.values(agents)) if (variant === 'preview' || matchesFilters(a, filters)) out[floorOf(a)].push(a);
    return out;
  }, [agents, filters, variant]);

  // Label layout after characters moved (default priority, after the simulation step).
  useFrame((_, delta) => {
    const base = Math.min(size.width / 30, size.height / 18.4);
    const near = (camera as THREE.PerspectiveCamera).userData.closeness as number | undefined;
    labels.update(camera, size.width, size.height, base * (fp.phase === 'off' ? (near ?? 1) : 1), base, Math.min(delta, 0.1));
  });

  return (
    <LabelLayoutContext.Provider value={labels}>
      {FLOORS.map((f, i) => (
        <group key={f} position-y={placeOf(f).y} visible={i <= FLOORS.indexOf(upTo)}>
          <FloorPeople floor={f} list={byFloor[f]} inSight={i <= FLOORS.indexOf(upTo) && (!only || only === f)} />
          {variant === 'app' && f === floor && <PlayerAvatar shadows={config.shadows} />}
        </group>
      ))}
    </LabelLayoutContext.Provider>
  );
}

/**
 * Keeps the crowd of one floor in sync with the store and renders one <Character> per sim.
 * People stay mounted while they walk to the elevator after being removed from the store.
 */
function FloorPeople({ floor, list, inSight }: { floor: FloorId; list: AgentSnapshot[]; inSight: boolean }) {
  const { people, config } = useScene();
  const crowd = people.on[floor];
  const agents = useOfficeStore((s) => s.agents);
  const showLabels = useOfficeStore((s) => s.settings.showLabels);
  const [, setVersion] = useState(0);
  const desks = useMemo(() => crowd.place.desks.map((d) => d.piece), [crowd]);

  useEffect(() => {
    crowd.onListChange = () => setVersion((v) => v + 1);
    return () => {
      crowd.onListChange = null;
    };
  }, [crowd]);

  useEffect(() => {
    const keys = new Set(list.map((a) => a.key));
    // Filtered out (still in the store): hide instantly. Removed from the store: walk out.
    for (const s of crowd.list()) if (!keys.has(s.key) && agents[s.key]) crowd.drop(s.key);
    crowd.sync(list);
  }, [list, agents, crowd]);

  // The simulation step runs before the characters read their poses (negative priority).
  useFrame((_, delta) => {
    crowd.update(delta, { animate: animationsOn(), speed: animSpeed() });
  }, -1);

  const use = useRef((i: number) => {
    const s = crowd.deskOwner(i);
    return s && { state: s.state, color: s.data.color, seated: s.seatedDesk === i };
  });

  return (
    <>
      <DeskScreens desks={desks} use={use.current} glow={config.glow} />
      {crowd.list().map((sim) => (
        <Character key={sim.key} sim={sim} agent={agents[sim.key] ?? sim.data} showLabel={showLabels && inSight} shadows={config.shadows} interactive={inSight} />
      ))}
    </>
  );
}
