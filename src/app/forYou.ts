/** HMWEB: everything that is stopped until the director decides, whichever way it started. */
import type { BuildingState, Chain, Task, TaskAsk } from '../../shared/building.ts';
import { useMemo } from 'react';
import { useOfficeStore, type ChatMessage } from '../state/store.ts';

export type Decision =
  | { kind: 'chain'; id: string; since: number; chain: Chain }
  | { kind: 'task'; id: string; since: number; task: Task }
  | { kind: 'chat'; id: string; since: number; key: string; ask: TaskAsk };

/** True when the chain is stopped until the director does something. */
export const chainNeedsYou = (c: Chain, tasks: readonly Task[]) => c.status === 'waiting' || tasks.some((x) => x.chainId === c.id && x.ask);

/** A running agent is stopped by a question, so those come first; then the oldest. */
export function decisionsOf(building: BuildingState | null, chats: Record<string, readonly ChatMessage[]>): Decision[] {
  const tasks = building?.tasks ?? [];
  const list: Decision[] = [
    ...(building?.chains ?? []).filter((c) => chainNeedsYou(c, tasks)).map((chain) => ({ kind: 'chain' as const, id: chain.id, since: chain.updatedAt, chain })),
    // Steps of a chain are decided in the card of the chain.
    ...tasks.filter((x) => !x.chainId && (x.status === 'waiting' || x.ask)).map((task) => ({ kind: 'task' as const, id: task.id, since: task.updatedAt, task })),
    ...Object.entries(chats).flatMap(([key, messages]) => messages.filter((m) => m.pending && m.ask).map((m) => ({ kind: 'chat' as const, id: m.ask!.id, since: m.ts, key, ask: m.ask! }))),
  ];
  const urgent = (d: Decision) => (d.kind === 'chat' || (d.kind === 'task' && d.task.ask) || (d.kind === 'chain' && tasks.some((x) => x.chainId === d.id && x.ask)) ? 0 : 1);
  return list.sort((a, b) => urgent(a) - urgent(b) || a.since - b.since);
}

export function useDecisions(): Decision[] {
  const building = useOfficeStore((s) => s.building);
  const chats = useOfficeStore((s) => s.chats);
  return useMemo(() => decisionsOf(building, chats), [building, chats]);
}

/** Tests are real work in the test folder, and say so in their title. */
export const isTest = (title: string) => /^\s*\[?(teste|test)\b/i.test(title);
