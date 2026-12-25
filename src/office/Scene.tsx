import { useMemo } from 'react';
import { FLOORS, type FloorId } from '../../shared/building.ts';
import { useT } from '../i18n/index.ts';
import { floorOf, useOfficeStore } from '../state/store.ts';
import { Building } from './building/Building.tsx';
import { BuildingLights } from './building/BuildingLights.tsx';
import { FloorTags } from './building/FloorTags.tsx';
import { WallPanels } from './building/WallPanels.tsx';
import { CameraRig } from './camera/CameraRig.tsx';
import { Characters } from './characters/Characters.tsx';
import { PostFX } from './effects/PostFX.tsx';
import { AgentMonitor } from './fp/AgentMonitor.tsx';
import { FirstPersonRig } from './fp/FirstPersonRig.tsx';
import { BACKGROUND } from './materials.ts';
import { useScene } from './runtime.ts';

const TOP = FLOORS[FLOORS.length - 1];

/** The whole building. Must be rendered inside <Canvas> with a SceneContext provider. */
export function Scene() {
  const { config, variant } = useScene();
  const app = variant === 'app';
  const floor = useOfficeStore((s) => s.floor);
  const whole = useOfficeStore((s) => s.wholeBuilding) || !app;
  const outside = useOfficeStore((s) => s.viewMode === 'overview');
  // One floor from above, with the ones over it taken off. Walking around, the building is complete.
  const open = !whole && outside ? floor : null;

  const pick = (f: FloorId) => {
    const st = useOfficeStore.getState();
    if (st.viewMode !== 'overview') return;
    if (st.wholeBuilding || f !== st.floor) st.setFloor(f);
    else st.select(null);
  };

  return (
    <>
      <color attach="background" args={[BACKGROUND]} />
      <BuildingLights config={config} />
      <CameraRig floor={whole ? null : floor} />
      <Building detail={config.detail} glow={config.glow} open={open} onPick={app ? pick : undefined} doors={app && whole && outside} />
      <WallPanels upTo={open ?? TOP} glow={config.glow} />
      <Characters upTo={open ?? TOP} only={whole && outside ? null : floor} />
      {app && whole && outside && <Tags />}
      {app && <FirstPersonRig />}
      {app && <AgentMonitor />}
      {config.postFx && <PostFX vignette={app} />}
    </>
  );
}

function Tags() {
  const t = useT();
  const agents = useOfficeStore((s) => s.agents);
  const setFloor = useOfficeStore((s) => s.setFloor);
  const waiting = useMemo(() => new Set(Object.values(agents).filter((a) => a.state === 'waiting').map(floorOf)), [agents]);
  return (
    <FloorTags
      onOpen={setFloor}
      tag={(f) => {
        const name = t(`floor.${f}`);
        const wait = waiting.has(f);
        return { name, waiting: wait, label: [t('floor.go', { n: FLOORS.indexOf(f) + 1, name }), wait && t('floor.waiting')].filter(Boolean).join(', ') };
      }}
    />
  );
}
