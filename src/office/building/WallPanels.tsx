/** The live wall panels: who works on the floor and the task queue, from the same data as the side panel. */
import { useMemo } from 'react';
import { FLOORS, isOpen, type FloorId, type TaskStatus } from '../../../shared/building.ts';
import type { AgentState } from '../../../shared/protocol.ts';
import { useT } from '../../i18n/index.ts';
import { floorOf, useOfficeStore } from '../../state/store.ts';
import { FLOOR_STYLES } from '../floors.ts';
import type { PanelData } from './panel.ts';
import { STOREYS, storeyY } from './plan.ts';
import { WallPanel } from './WallPanel.tsx';

export const STATE_COLOR: Record<AgentState, string> = {
  available: '#77dd77',
  working: '#7fb8ff',
  waiting: '#ffd166',
  done: '#77dd77',
  error: '#ff6b6b',
  disconnected: '#8195b3',
  blocked: '#ff9a62',
  delivered: '#a3e8a3',
  inactive: '#8195b3',
  stopped: '#ff8a8a',
  unknown: '#b8a1ff',
};
const TASK_COLOR: Record<TaskStatus, string> = {
  queued: '#9db4cf',
  working: STATE_COLOR.working,
  waiting: STATE_COLOR.waiting,
  blocked: STATE_COLOR.blocked,
  paused: '#8195b3',
  delivered: STATE_COLOR.delivered,
  cancelled: '#8195b3',
  passed: '#9db4cf',
};
/** What needs the director comes first. */
const ORDER: TaskStatus[] = ['waiting', 'blocked', 'working', 'queued', 'paused'];

export function WallPanels({ upTo, glow }: { upTo: FloorId; glow: number }) {
  const t = useT();
  const agents = useOfficeStore((s) => s.agents);
  const building = useOfficeStore((s) => s.building);
  const data = useMemo(() => {
    const out = {} as Record<FloorId, PanelData>;
    for (const f of FLOORS) {
      // The command floor sees the whole company.
      const all = f === 'comando';
      const team = Object.values(agents).filter((a) => all || floorOf(a) === f);
      const owners = new Set(building?.employees.filter((e) => all || e.floor === f).map((e) => e.profile));
      const tasks = (building?.tasks ?? []).filter((k) => isOpen(k.status) && owners.has(k.owner)).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
      out[f] = {
        title: t(`floor.${f}`),
        accent: FLOOR_STYLES[f].accent,
        peopleTitle: t('panel.team'),
        people: team.map((a) => ({ name: a.name, state: t(`state.${a.state}`), color: STATE_COLOR[a.state] })),
        queueTitle: t('panel.queue'),
        queue: tasks.map((k) => ({ title: k.title, status: t(`work.status.${k.status}`), color: TASK_COLOR[k.status] })),
        none: t(building ? 'work.tasks.none' : 'panel.offline'),
      };
    }
    return out;
  }, [agents, building, t]);
  return (
    <>
      {FLOORS.map((f, i) => (
        <group key={f} position-y={storeyY(f)} visible={i <= FLOORS.indexOf(upTo)}>
          {STOREYS[f].walls.map((w, k) => w.kind === 'panel' && <WallPanel key={k} item={w} data={data[f]} glow={glow} />)}
        </group>
      ))}
    </>
  );
}
