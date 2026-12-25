// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Employee, Task } from '../../shared/building.ts';
import { useOfficeStore } from '../state/store.ts';
import { AskCard } from './AskCard.tsx';
import { FreeCallsChip, FreeCallsNote } from './FreeCalls.tsx';
import { decisionsOf, isTest } from './forYou.ts';
import { ProjectsTab } from './ProjectsTab.tsx';

const both = (v: string) => ({ 'pt-BR': v, en: v });
const employees: Employee[] = [
  { profile: 'development', floor: 'desenvolvimento', kind: 'build', hired: true, name: both('Desenvolvimento'), role: both(''), mission: both(''), input: both(''), delivery: both(''), limit: both('') },
];
const task = (over: Partial<Task>): Task => ({ id: 't1', kind: 'build', owner: 'development', projectId: '', title: 'Página', request: '', status: 'waiting', fields: {}, createdAt: 1, updatedAt: 1, ...over });
const ask = { id: 'q1', kind: 'approval' as const, text: 'rm -rf pasta' };

let host: HTMLElement;
let root: Root;
const text = () => host.textContent ?? '';
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const render = (node: React.ReactNode) => act(async () => root.render(node));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  useOfficeStore.getState().updateSettings({ locale: 'pt-BR' });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  useOfficeStore.setState({ building: null, chats: {}, control: null });
});

describe('what waits for the director', () => {
  it('gathers tasks, team requests and chats, the running ones first', () => {
    const building = {
      employees,
      projects: [],
      tasks: [task({ id: 'late', updatedAt: 1 }), task({ id: 'step', chainId: 'c1' }), task({ id: 'asks', status: 'working', ask, updatedAt: 9 }), task({ id: 'done', status: 'delivered' })],
      chains: [],
    };
    const chats = { k: [{ id: 'm', role: 'agent', text: '', ts: 5, pending: true, ask: { ...ask, id: 'chat' } }] } as never;
    expect(decisionsOf(building, chats).map((d) => d.id)).toEqual(['chat', 'asks', 'late']);
    expect(decisionsOf(null, {})).toEqual([]);
  });

  it('knows a test by its title', () => {
    expect([isTest('TESTE: gravar'), isTest('Test page'), isTest('Contestar'), isTest('Testemunho')]).toEqual([true, true, false, false]);
  });

  it('only lets a command be approved after it was opened', async () => {
    const answer = vi.fn(async () => true);
    await render(<AskCard ask={ask} agentName="Desenvolvimento" onAnswer={answer} />);
    expect(host.querySelector('details')!.open).toBe(false);
    expect(text()).toContain('Quem pedeDesenvolvimento');
    expect(button('Aprovar uma vez').disabled).toBe(true);
    expect(button('Negar').disabled).toBe(false);
    expect(text()).not.toMatch(/sempre/i);
    await act(async () => {
      host.querySelector('details')!.open = true;
      host.querySelector('details')!.dispatchEvent(new Event('toggle'));
    });
    await act(async () => button('Aprovar uma vez').click());
    expect(answer).toHaveBeenCalledOnce();
  });

  it('says plainly when a project has nothing, and shows the proof of a delivery', async () => {
    const project = { id: 'p1', name: 'HMWEB Agent Tower', location: '', next: '', decision: '', owner: '', role: 'main' as const, updatedAt: 1 };
    const show = (tasks: Task[]) => {
      act(() => useOfficeStore.getState().setBuilding({ employees, projects: [project], tasks, chains: [] }));
      return render(<ProjectsTab />);
    };
    await show([]);
    expect(text()).toContain('Nada espera a sua decisão.');
    expect(text()).toContain('Nenhuma registrada ainda');
    await show([task({ by: 'agent', fields: { result: 'ok' }, proof: { files: [{ name: 'teste.html', size: 2048 }], at: 1 } })]);
    expect(text()).toContain('teste.html (2 KB)');
    await show([task({ by: 'agent', proof: { files: [], at: 1 } })]);
    expect(text()).toContain('Nenhum arquivo foi gravado.');
    await show([task({ by: 'agent' })]);
    expect(text()).toContain('não conseguiu conferir a pasta');
  });
});

describe('free calls', () => {
  it('shows a number only with a reading of today, and says why in the settings', async () => {
    const show = (calls: object) => {
      act(() => useOfficeStore.setState({ control: { calls } as never }));
      return render(
        <>
          <FreeCallsChip />
          <FreeCallsNote />
        </>,
      );
    };
    await show({ last: { at: Date.now(), used: 16, limit: 50, remaining: 34 } });
    expect(text()).toContain('Chamadas grátis hoje: restam 34 de 50');
    await show({ last: { at: Date.now() - 86_400_000, used: 16, limit: 50, remaining: 34 }, error: 'offline' });
    expect(text()).not.toContain('34');
    expect(host.querySelector('button')).toBeNull();
    expect(text().length).toBeGreaterThan(10);
  });
});
