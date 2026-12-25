// @vitest-environment jsdom
/** HMWEB: the team request as the director sees it. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chain, Employee, Task, WorkAction } from '../../shared/building.ts';
import { useOfficeStore } from '../state/store.ts';
import { ProjectsTab } from './ProjectsTab.tsx';

const sent = vi.hoisted(() => [] as WorkAction[]);
vi.mock('../data/work.ts', () => ({ sendWork: async (a: WorkAction) => (sent.push(a), null) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const both = (s: string) => ({ 'pt-BR': s, en: s });
const person = (profile: string, kind: Employee['kind'], name: string, hired = true): Employee => ({
  profile, kind, hired, floor: 'comando', name: both(name), role: both(''), mission: both(''), input: both(''), delivery: both(''), limit: both(''),
});
const TEAM = [person('ceo', 'priority', 'Coordenação'), person('development', 'build', 'Desenvolvimento'), person('revisao', 'review', 'Revisão')];
const task = (id: string, owner: string, kind: Task['kind'], fields: Task['fields'], over: Partial<Task> = {}): Task => ({
  id, owner, kind, fields, projectId: '', title: 'Site da padaria', request: '', status: 'passed', chainId: 'c', createdAt: 1, updatedAt: 1, ...over,
});
const TASKS = [
  task('p', 'ceo', 'priority', { priority: 'Página', next: 'Criar', decision: 'Nenhuma' }, { status: 'waiting' }),
  task('b', 'development', 'build', { plan: 'x', tests: 'Nenhum teste executado', result: 'Página criada' }),
  task('r', 'revisao', 'review', { verdict: 'approved', reasons: 'Texto claro' }),
];
const CHAIN: Chain = {
  id: 'c', title: 'Site da padaria', request: '', projectId: '', locale: 'pt-BR', stage: 'decision', status: 'waiting', tasks: { plan: 'p', build: 'b', review: 'r' },
  fixes: 0, runs: 3, verdict: 'approved', outcome: 'approved', files: [{ name: 'index.html', size: 120 }], createdAt: 1, updatedAt: 1,
};

let container: HTMLDivElement;
let root: Root;
const show = (chain: Partial<Chain> | null, tasks = TASKS, employees = TEAM) =>
  act(() => {
    useOfficeStore.getState().updateSettings({ locale: 'pt-BR' });
    useOfficeStore.getState().setBuilding({ employees, projects: [], tasks: chain ? tasks : [], chains: chain ? [{ ...CHAIN, ...chain }] : [] });
    root.render(<ProjectsTab />);
  });
const text = () => container.textContent ?? '';
const click = async (label: string) => {
  const b = [...container.querySelectorAll('button')].find((x) => x.textContent === label);
  if (!b) throw new Error(`button "${label}" not found`);
  await act(async () => b.click());
};

beforeEach(() => {
  sent.length = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('team request', () => {
  it('shows the result once, with what Review said and the real files, and sends the approval', async () => {
    show({});
    expect(text()).toContain('Texto claro');
    expect(text()).toContain('index.html');
    expect(text()).not.toContain('Nada espera a sua decisão');
    expect(container.querySelectorAll('article')).toHaveLength(1);
    await click('Aprovar entrega');
    expect(sent).toEqual([{ type: 'chain.approve', id: 'c' }]);
  });

  it('warns when Review did not approve and when nothing was written', () => {
    show({ outcome: 'limit', verdict: 'do_not_publish', files: [] });
    expect(text()).toContain('Aprovar mesmo assim');
    expect(text()).toContain('Nenhum arquivo foi gravado');
  });

  it.each([
    ['doubt', 'não apontou nada para mudar'],
    ['unresolved', 'não mudou nenhum arquivo na última correção'],
  ] as const)('warns before approving when the outcome is %s', (outcome, words) => {
    show({ outcome, verdict: 'do_not_publish' });
    expect(text()).toContain(words);
    expect(text()).toContain('Aprovar mesmo assim');
    expect(text()).not.toContain('Aprovar entrega');
  });

  it('shows what the office compared, and keeps old problems apart', () => {
    show({
      report: {
        compared: true,
        changes: [{ name: 'index.html', kind: 'changed', added: 1, removed: 1, diff: '@ 8\n- <h1>Antes</h1>\n+ <h1>Depois</h1>' }],
        checks: [
          { file: 'index.html', code: 'secret', line: 9, detail: 'github' },
          { file: 'index.html', code: 'lang', old: true },
        ],
      },
    });
    expect(text()).toContain('index.html: 1 linha mudou, o resto está igual.');
    expect(text()).toContain('Era: <h1>Antes</h1>');
    expect(text()).toContain('Ficou: <h1>Depois</h1>');
    expect(text()).toContain('index.html, linha 9: há uma senha ou chave escrita no arquivo');
    expect(text()).toContain('Já existia antes deste pedido (1)');
    expect([...container.querySelectorAll('details')].every((d) => !d.open)).toBe(true);
  });

  it('says when there was nothing to compare with', () => {
    show({ report: { compared: false, changes: [{ name: 'a.css', kind: 'unknown', added: 0, removed: 0 }], checks: [] } });
    expect(text()).toContain('Não há cópia de antes');
    expect(text()).toContain('não achou nada novo');
  });

  it('says that the folder was not read', () => {
    show({ files: undefined });
    expect(text()).toContain('viu só o resumo');
  });

  it('shows the approval of Development inside the request', () => {
    const tasks = TASKS.map((x) => (x.id === 'b' ? { ...x, status: 'working' as const, ask: { id: 'a', kind: 'approval' as const, text: 'Gravar index.html' } } : x));
    show({ stage: 'build', status: 'working', verdict: undefined }, tasks);
    expect(text()).toContain('Desenvolvimento precisa da sua resposta');
    expect(text()).toContain('Gravar index.html');
  });

  it('explains why it stopped and offers to continue from there', async () => {
    show({ stage: 'build', status: 'blocked', blocked: 'daily_limit', verdict: undefined });
    expect(text()).toContain('chamadas grátis do dia acabaram');
    await click('Continuar de Desenvolvimento');
    expect(sent).toEqual([{ type: 'chain.resume', id: 'c' }]);
  });

  it('says who still has to be hired', () => {
    show(null, [], [TEAM[0], TEAM[1], person('revisao', 'review', 'Revisão', false)]);
    expect(text()).toContain('ainda falta contratar: Revisão');
  });
});
