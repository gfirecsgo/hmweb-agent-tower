/** HMWEB: work in a chain. Coordination plans, Development builds, Review checks, the director decides. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHermesChat } from '../server/chat/hermes.ts';
import { loadTeam } from '../server/employees.ts';
import { folderReader, forReview, type WorkFile } from '../server/work/files.ts';
import { parseWorkAction, WorkRegisterStore, type RegisterOptions } from '../server/work/register.ts';
import { workStatusOf, type Chain, type Employee, type WorkAction } from '../shared/building.ts';
import type { ChatStreamEvent } from '../shared/chat.ts';

const team = loadTeam(path.resolve('config/funcionarios.json'));
const hire = (...on: string[]): Employee[] => team.employees.map((e) => ({ ...e, hired: on.includes(e.profile) }));
const TEAM = hire('ceo', 'development', 'revisao');
const PLAN = { priority: 'Página da padaria', next: 'Criar index.html com cardápio', decision: 'Nenhuma' };
const BUILD = { plan: 'Uma página', tests: 'Nenhum teste executado', result: 'index.html criado', link: 'index.html' };
const OK = { verdict: 'approved', reasons: 'Texto claro' };
const FIX = { verdict: 'do_not_publish', reasons: 'O telefone foi inventado' };
const tick = () => new Promise((r) => setTimeout(r, 0));

interface Turn {
  owner: string;
  taskId: string;
  prompt: string;
  signal: AbortSignal;
  emit: (e: ChatStreamEvent) => void;
  /** Ends the turn: a delivery, a raw text or an error code. */
  reply: (r: object | string) => Promise<void>;
  fail: (code: 'offline' | 'daily_limit') => Promise<void>;
}

let dir: string;
let file: string;
let now: number;
let turns: Turn[];
let written: WorkFile[] | null;
let busy: boolean;
let halted: boolean;
let open: WorkRegisterStore[];
const last = () => turns.at(-1)!;
const chainOf = (r: WorkRegisterStore): Chain => r.state().chains[0];
const runner: RegisterOptions['runner'] = (e, t, prompt, _l, emit, signal) =>
  new Promise<void>((resolve) => {
    const end = async (ev: ChatStreamEvent) => {
      emit(ev);
      resolve();
      await tick();
      await tick();
    };
    turns.push({
      owner: e.profile,
      taskId: t.id,
      prompt,
      signal,
      emit,
      reply: (r) => end({ type: 'done', text: typeof r === 'string' ? r : JSON.stringify(r), tokens: 100 }),
      fail: (code) => end({ type: 'error', code }),
    });
  });
const store = (over: Partial<RegisterOptions> = {}) => {
  const r = new WorkRegisterStore({
    file,
    employees: TEAM,
    seed: team.projects,
    runner,
    answer: async () => true,
    isBusy: () => busy,
    isHalted: () => halted,
    readFiles: async () => written,
    busyRetryMs: 5,
    busyLimitMs: 40,
    now: () => ++now,
    ...over,
  });
  open.push(r);
  return r;
};
const act = (r: WorkRegisterStore, a: WorkAction) => r.apply(a, 'pt-BR');
const start = async (r: WorkRegisterStore, title = 'Site da padaria') => {
  expect(await act(r, { type: 'chain.create', title, request: 'Com cardápio' })).toBeNull();
  return chainOf(r).id;
};
/** What is on disk from now on. */
const page = (text: string) => (written = [{ name: 'index.html', size: text.length, text }]);
const toReview = async (r: WorkRegisterStore) => {
  const id = await start(r);
  await last().reply(PLAN);
  await last().reply(BUILD);
  return id;
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadeia-'));
  file = path.join(dir, 'registro.json');
  now = Date.now();
  turns = [];
  written = [{ name: 'index.html', size: 30, text: '<h1>Padaria</h1>' }];
  busy = false;
  halted = false;
  open = [];
});
afterEach(() => {
  for (const r of open) r.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the chain', () => {
  it('goes from Coordination to Development to Review, and stops for the director', async () => {
    const r = store();
    const id = await start(r);
    expect(last().owner).toBe('ceo');
    expect(last().prompt).toContain('Com cardápio');
    // Seen with the real model: it asked the director for a text that was in the file.
    expect(last().prompt).toContain('o Desenvolvimento lê e altera os arquivos');
    expect(last().prompt).toContain('Não pergunte o que está nos arquivos');
    expect(chainOf(r)).toMatchObject({ stage: 'plan', status: 'working' });

    await last().reply(PLAN);
    expect(last().owner).toBe('development');
    expect(last().prompt).toContain(PLAN.next);
    expect(last().prompt).toContain('Com cardápio');
    // Hermes refuses to overwrite a file that was not read in the same run.
    expect(last().prompt).toContain('read_file');

    await last().reply(BUILD);
    expect(last().owner).toBe('revisao');
    expect(last().prompt).toContain('<h1>Padaria</h1>');

    await last().reply(OK);
    expect(turns).toHaveLength(3);
    expect(chainOf(r)).toMatchObject({ stage: 'decision', status: 'waiting', outcome: 'approved', verdict: 'approved', files: [{ name: 'index.html', size: 30 }] });
    expect(workStatusOf(r.list, 'ceo', now)?.state).toBe('waiting');
    expect(workStatusOf(r.list, 'development', now)).toBeUndefined();

    expect(await act(r, { type: 'chain.approve', id })).toBeNull();
    expect(chainOf(r).status).toBe('delivered');
    expect(workStatusOf(r.list, 'development', now)?.state).toBe('delivered');
    expect(turns).toHaveLength(3);
  });

  it('sends the reasons of Review back to the same Development task', async () => {
    const r = store();
    await toReview(r);
    const build = turns[1].taskId;
    await last().reply(FIX);
    page('<h1>Padaria nova</h1>');
    expect(last()).toMatchObject({ owner: 'development', taskId: build });
    expect(last().prompt).toContain('A Revisão');
    expect(last().prompt).toContain('O telefone foi inventado');
    expect(last().prompt).not.toContain('A direção devolveu');
    await last().reply(BUILD);
    expect(last().owner).toBe('revisao');
    expect(last().prompt).toContain('O telefone foi inventado');
    await last().reply(OK);
    expect(chainOf(r)).toMatchObject({ status: 'waiting', fixes: 1, outcome: 'approved' });
  });

  it('stops after two corrections and says that Review did not approve', async () => {
    const r = store();
    const id = await toReview(r);
    for (let i = 0; i < 2; i++) {
      await last().reply(FIX);
      page(`<h1>Tentativa ${i}</h1>`);
      await last().reply(BUILD);
    }
    await last().reply(FIX);
    expect(turns).toHaveLength(7);
    expect(chainOf(r)).toMatchObject({ stage: 'decision', status: 'waiting', outcome: 'limit', verdict: 'do_not_publish' });

    expect(await act(r, { type: 'chain.return', id, note: 'Tire o telefone' })).toBeNull();
    expect(last().owner).toBe('development');
    expect(last().prompt).toContain('A direção devolveu');
    expect(last().prompt).toContain('Tire o telefone');
    expect(chainOf(r)).toMatchObject({ fixes: 0, status: 'working', outcome: undefined });
  });

  it('asks the director when Coordination cannot plan without an answer, and goes on with the answer', async () => {
    const r = store();
    const id = await start(r);
    await last().reply({ ...PLAN, decision: 'Qual é o nome da padaria?' });
    expect(turns).toHaveLength(1);
    expect(chainOf(r)).toMatchObject({ stage: 'plan', status: 'waiting', question: 'Qual é o nome da padaria?' });
    expect(await act(r, { type: 'chain.approve', id })).toBe('wrong_state');
    expect(await act(r, { type: 'chain.answer', id, note: 'Pão Quente' })).toBeNull();
    await tick();
    expect(last().owner).toBe('development');
    expect(last().prompt).toContain('Pão Quente');
  });

  it('understands "no decision" written in other words', async () => {
    const r = store();
    await start(r);
    await last().reply({ ...PLAN, decision: 'Nenhuma decisão pendente.' });
    expect(last().owner).toBe('development');
  });
});

describe('what Review receives', () => {
  const ORIGINAL = ['<html lang="pt-BR">', '<title>A</title>', '<h1>Sites sob medida</h1>', '<a href="sobre.html">Sobre</a>', '</html>'].join('\n');
  const change = async (r: WorkRegisterStore, to: string) => {
    page(ORIGINAL);
    await start(r);
    await last().reply(PLAN);
    page(to);
    await last().reply(BUILD);
  };

  it('gets the exact change from the office, and is told what is not a defect', async () => {
    const r = store();
    await change(r, ORIGINAL.replace('Sites sob medida', 'Sites'));
    expect(last().owner).toBe('revisao');
    expect(last().prompt).toContain('@ 3\n- <h1>Sites sob medida</h1>\n+ <h1>Sites</h1>');
    expect(last().prompt).toContain('todo o resto é idêntico');
    expect(last().prompt).toContain('completo, 5 linhas');
    expect(last().prompt).toContain('não é motivo para reprovar');
    expect(chainOf(r).report).toMatchObject({ compared: true, changes: [{ name: 'index.html', kind: 'changed', added: 1, removed: 1 }] });
    // Old problems are told apart from new ones.
    expect(chainOf(r).report!.checks.every((c) => c.old)).toBe(true);
    expect(chainOf(r).report!.checks.map((c) => c.code)).toContain('broken_link');
  });

  it('hears about a hidden credential only when there is one, with its kind and line', async () => {
    const r = store();
    await change(r, ORIGINAL);
    expect(last().prompt).not.toContain('segredo removido');
    await act(r, { type: 'chain.cancel', id: chainOf(r).id });
    const root = path.join(dir, 'site');
    fs.mkdirSync(root);
    const key = `sk-or-v1-${'a1'.repeat(20)}`;
    const s = store({ file: null, readFiles: folderReader(root) });
    await start(s);
    await last().reply(PLAN);
    await vi.waitFor(() => expect(last().owner).toBe('development'));
    fs.writeFileSync(path.join(root, 'app.js'), `const a = 1;\nconst k = "${key}";\n`);
    await last().reply(BUILD);
    await vi.waitFor(() => expect(last().owner).toBe('revisao'));
    expect(last().prompt).toContain('app.js, linha 2: chave de serviço de IA');
    expect(last().prompt).not.toContain(key);
    expect(chainOf(s).report!.checks).toEqual([{ file: 'app.js', code: 'secret', line: 2, detail: 'ai' }]);
  });

  it('a refusal with nothing to change goes to the director, without another round', async () => {
    const r = store();
    await toReview(r);
    await last().reply({ verdict: 'do_not_publish', reasons: 'Nenhum teste foi executado', fix: 'Nada a corrigir.' });
    expect(turns).toHaveLength(3);
    expect(chainOf(r)).toMatchObject({ stage: 'decision', status: 'waiting', outcome: 'doubt', fixes: 0 });
  });

  it('a correction that changed no file goes to the director, without asking Review again', async () => {
    const r = store();
    await toReview(r);
    await last().reply({ ...FIX, fix: 'Nenhuma imagem tem alt: acrescente' });
    expect(last().owner).toBe('development');
    expect(last().prompt).toContain('Nenhuma imagem tem alt');
    await last().reply(BUILD);
    expect(turns).toHaveLength(4);
    expect(chainOf(r)).toMatchObject({ stage: 'decision', status: 'waiting', outcome: 'unresolved', verdict: 'do_not_publish', fixes: 1 });
  });

  it('keeps a request saved before these fields, and compares from the correction on', async () => {
    const r = store();
    const id = await toReview(r);
    await last().reply(FIX);
    await last().reply(BUILD);
    r.close();
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete saved.chains[0].report;
    saved.chains[0].outcome = 'limit';
    fs.writeFileSync(file, JSON.stringify(saved));
    const again = store();
    expect(chainOf(again)).toMatchObject({ id, stage: 'decision', status: 'waiting', outcome: 'limit', verdict: 'do_not_publish' });
    expect(await act(again, { type: 'chain.return', id, note: 'Outra frase' })).toBeNull();
    await tick();
    expect(last().prompt).toContain('Outra frase');
    page('<h1>Outra</h1>');
    await last().reply(BUILD);
    expect(last().prompt).toContain('+ <h1>Outra</h1>');
    expect(last().prompt).toContain('reiniciado no meio');
    await last().reply(OK);
    again.close();
    const third = store();
    expect(chainOf(third).report).toEqual(chainOf(again).report);
    expect(chainOf(third).report).toMatchObject({ compared: true, late: true });
    expect(await act(third, { type: 'chain.approve', id })).toBeNull();
  });
});

describe('the chain does not pretend', () => {
  it('tells Review and the director when no file was written', async () => {
    written = [];
    const r = store();
    await toReview(r);
    expect(last().prompt).toContain('nenhum arquivo');
    expect(chainOf(r).files).toEqual([]);
  });

  it('tells Review when the files could not be read', async () => {
    written = null;
    const r = store();
    await toReview(r);
    expect(last().prompt).toContain('não conseguiu ler');
    expect(chainOf(r).files).toBeUndefined();
  });

  it('never sends a credential found in a file to Review', async () => {
    const key = `sk-or-v1-${'a1'.repeat(20)}`;
    written = [{ name: 'app.js', size: 60, text: `const k = "${key}"` }];
    const r = store();
    await toReview(r);
    expect(last().prompt).not.toContain(key);
    expect(last().prompt).toContain('[segredo removido]');
  });

  it('asks once for the missing fields, then stops', async () => {
    const r = store();
    await start(r);
    await last().reply('Claro, vou fazer!');
    expect(turns).toHaveLength(2);
    expect(last().owner).toBe('ceo');
    expect(last().prompt).toContain('priority');
    expect(last().prompt).toContain('exatamente "Nenhuma"');
    await last().reply('Pronto!');
    expect(turns).toHaveLength(2);
    expect(chainOf(r)).toMatchObject({ status: 'blocked', blocked: 'incomplete' });
  });

  it('stops when the free calls are over, and resumes from the same step', async () => {
    const r = store();
    const id = await start(r);
    await last().reply(PLAN);
    await last().fail('daily_limit');
    expect(chainOf(r)).toMatchObject({ stage: 'build', status: 'blocked', blocked: 'daily_limit' });
    expect(turns).toHaveLength(2);
    expect(await act(r, { type: 'chain.resume', id })).toBeNull();
    expect(last()).toMatchObject({ owner: 'development', taskId: turns[1].taskId });
    expect(chainOf(r)).toMatchObject({ status: 'working', blocked: undefined });
  });

  it('stops when the director denies the write, instead of asking again', async () => {
    const r = store();
    await start(r);
    await last().reply(PLAN);
    last().emit({ type: 'ask', id: 'p1', kind: 'approval', text: 'gravar' });
    const task = r.list.find((t) => t.owner === 'development')!;
    expect(await act(r, { type: 'task.answer', id: task.id, askId: 'p1', answer: 'deny' })).toBeNull();
    last().emit({ type: 'ask.closed', id: 'p1' });
    await last().reply(BUILD);
    expect(turns).toHaveLength(2);
    expect(chainOf(r)).toMatchObject({ status: 'blocked', blocked: 'denied' });
  });

  it('stops when an approval expires without an answer', async () => {
    const r = store();
    await start(r);
    await last().reply(PLAN);
    last().emit({ type: 'ask', id: 'p1', kind: 'approval', text: 'gravar' });
    last().emit({ type: 'ask.closed', id: 'p1' });
    await last().reply(BUILD);
    expect(chainOf(r)).toMatchObject({ status: 'blocked', blocked: 'unanswered' });
  });

  it('goes on after an approved write', async () => {
    const r = store();
    await start(r);
    await last().reply(PLAN);
    last().emit({ type: 'ask', id: 'p1', kind: 'approval', text: 'gravar' });
    const task = r.list.find((t) => t.owner === 'development')!;
    await act(r, { type: 'task.answer', id: task.id, askId: 'p1', answer: 'once' });
    last().emit({ type: 'ask.closed', id: 'p1' });
    await last().reply(BUILD);
    expect(last().owner).toBe('revisao');
  });
});

const WRITE = { type: 'ask', id: 'p1', kind: 'approval', text: 'gravar', file: { name: 'index.html' } } as ChatStreamEvent;
const kinds = (r: WorkRegisterStore) => r.log.map((l) => l.kind);

describe('what stays on record', () => {
  const toBuild = async (r: WorkRegisterStore) => {
    await act(r, { type: 'chain.create', title: 'Site', projectId: r.state().projects[0].id });
    await last().reply(PLAN);
    last().emit(WRITE);
    return r.list.find((t) => t.owner === 'development')!;
  };

  it('keeps the approval, the file written and the proof, also after a restart', async () => {
    const r = store();
    const { id } = await toBuild(r);
    await act(r, { type: 'task.answer', id, askId: 'p1', answer: 'once' });
    last().emit({ type: 'ask.closed', id: 'p1' });
    last().emit({ type: 'written', count: 1 });
    await last().reply(BUILD);
    const project = r.state().projects[0];
    expect(r.log.find((l) => l.kind === 'allowed')).toMatchObject({ owner: 'development', title: 'Site', file: 'index.html', projectId: project.id });
    expect(r.log.find((l) => l.kind === 'wrote')).toMatchObject({ owner: 'development', file: 'index.html' });
    expect(kinds(r).indexOf('wrote')).toBeLessThan(kinds(r).indexOf('allowed'));
    const proof = { files: [{ name: 'index.html', size: 30 }], at: expect.any(Number) };
    expect(r.list.find((t) => t.id === id)!.proof).toEqual(proof);
    expect(project.last).toMatchObject({ kind: 'started', owner: 'revisao', title: 'Site' });
    const saved = fs.readFileSync(file, 'utf8');
    expect(saved).not.toContain('<h1>');
    r.close();
    const again = store();
    expect(again.list.find((t) => t.id === id)!.proof).toEqual(proof);
    expect(again.state().projects[0].last).toEqual(project.last);
    expect(again.log.find((l) => l.kind === 'allowed')).toMatchObject({ file: 'index.html', projectId: project.id });
  });

  it('tells a denial from a request that nobody answered', async () => {
    const r = store();
    const { id } = await toBuild(r);
    await act(r, { type: 'task.answer', id, askId: 'p1', answer: 'deny' });
    last().emit({ type: 'ask.closed', id: 'p1' });
    last().emit(WRITE);
    last().emit({ type: 'ask.closed', id: 'p1' });
    expect(kinds(r).slice(0, 2)).toEqual(['expired', 'denied']);
  });

  it('says that nothing was written, or says nothing when it could not look', async () => {
    written = [];
    const r = store();
    const { id } = await toBuild(r);
    await last().reply(BUILD);
    expect(r.list.find((t) => t.id === id)!.proof).toMatchObject({ files: [] });
    expect(kinds(r)).not.toContain('wrote');
    await act(r, { type: 'chain.cancel', id: chainOf(r).id });
    written = null;
    const second = await toBuild(r);
    await last().reply(BUILD);
    expect(r.list.find((t) => t.id === second.id)!.proof).toBeUndefined();
  });

  it('a correction adds to the proof of the same task', async () => {
    const r = store();
    const { id } = await toBuild(r);
    await last().reply(BUILD);
    await last().reply(FIX);
    written = [{ name: 'estilo.css', size: 5, text: 'a{}' }, { name: 'index.html', size: 31, text: 'x' }];
    await last().reply(BUILD);
    expect(r.list.find((t) => t.id === id)!.proof!.files).toEqual([{ name: 'estilo.css', size: 5 }, { name: 'index.html', size: 31 }]);
  });

  it('pausing while the proof is read keeps the pause', async () => {
    let give = (_: WorkFile[]) => {};
    const r = store({ readFiles: () => new Promise<WorkFile[]>((resolve) => (give = resolve)) });
    await act(r, { type: 'task.create', owner: 'development', title: 'Avulsa' });
    const { id } = r.list[0];
    await act(r, { type: 'task.run', id });
    await last().reply(BUILD);
    expect(await act(r, { type: 'task.pause', id })).toBeNull();
    give([]);
    await tick();
    expect(r.list[0].status).toBe('paused');
  });

  it('keeps approvals given in a conversation too', () => {
    const r = store();
    const see = r.watchChat('development');
    see(WRITE);
    r.answering('p1', 'once');
    see({ type: 'ask.closed', id: 'p1' });
    see({ type: 'written', count: 2 });
    expect(r.log.slice(0, 2)).toMatchObject([
      { kind: 'wrote', owner: 'development', file: 'index.html' },
      { kind: 'allowed', owner: 'development', file: 'index.html' },
    ]);
    see({ type: 'ask', id: 'p2', kind: 'approval', text: 'apagar tudo' });
    see({ type: 'ask.closed', id: 'p2' });
    expect(r.log[0]).toMatchObject({ kind: 'expired', title: 'apagar tudo' });
    see({ type: 'ask', id: 'p3', kind: 'question', text: 'Qual cor?' });
    see({ type: 'ask.closed', id: 'p3' });
    expect(r.log[0].kind).toBe('expired');
  });
});

describe('control over the chain', () => {
  it('needs the three employees and accepts one open chain at a time', async () => {
    expect(await act(store({ file: null, employees: hire('ceo', 'development') }), { type: 'chain.create', title: 'x' })).toBe('not_hired');
    const r = store();
    await start(r);
    expect(await act(r, { type: 'chain.create', title: 'Outro' })).toBe('chain_open');
  });

  it('pausing stops who is working, and a late answer moves nothing', async () => {
    const r = store();
    const id = await start(r);
    expect(await act(r, { type: 'chain.pause', id })).toBeNull();
    expect(last().signal.aborted).toBe(true);
    await last().reply(PLAN);
    expect(turns).toHaveLength(1);
    expect(chainOf(r).status).toBe('paused');
    await act(r, { type: 'chain.resume', id });
    expect(turns).toHaveLength(2);
    expect(last().owner).toBe('ceo');
  });

  it('cancelling closes every task and frees the team', async () => {
    const r = store();
    const id = await start(r);
    await last().reply(PLAN);
    expect(await act(r, { type: 'chain.cancel', id })).toBeNull();
    expect(last().signal.aborted).toBe(true);
    expect(r.list.every((t) => t.status === 'cancelled')).toBe(true);
    await start(r, 'Outro');
  });

  it('cancelling while the files are being read starts nobody', async () => {
    let give = (_: WorkFile[]) => {};
    const r = store({ readFiles: () => new Promise<WorkFile[]>((resolve) => (give = resolve)) });
    const id = await start(r);
    await last().reply(PLAN);
    give([]); // the copy from before
    await tick();
    expect(last().owner).toBe('development');
    await last().reply(BUILD);
    give([]); // the proof of the build
    await tick();
    await act(r, { type: 'chain.cancel', id });
    give([]);
    await tick();
    expect(turns).toHaveLength(2);
  });

  it('does not start the next step after the emergency stop', async () => {
    const r = store();
    const id = await start(r);
    halted = true;
    await last().reply(PLAN);
    expect(turns).toHaveLength(1);
    expect(chainOf(r)).toMatchObject({ stage: 'build', status: 'blocked', blocked: 'emergency' });
    expect(await act(r, { type: 'chain.resume', id })).toBe('emergency');
    halted = false;
    expect(await act(r, { type: 'chain.resume', id })).toBeNull();
    expect(last().owner).toBe('development');
  });

  it('a stop in the middle of a step stays stopped after the office is turned back on', async () => {
    const r = store();
    const id = await start(r);
    await last().reply(PLAN);
    halted = true;
    r.emergency();
    expect(chainOf(r).status).toBe('working'); // Hermes has not confirmed yet
    halted = false;
    await last().fail('offline');
    expect(chainOf(r)).toMatchObject({ stage: 'build', status: 'blocked', blocked: 'emergency' });
    expect(turns).toHaveLength(2);
    expect(await act(r, { type: 'chain.resume', id })).toBeNull();
    await last().reply(BUILD);
    expect(last().owner).toBe('revisao');
  });

  it('keeps a step that ended well during the stop, without starting the next', async () => {
    const r = store();
    const id = await start(r);
    halted = true;
    r.emergency();
    halted = false;
    await last().reply(PLAN);
    expect(chainOf(r)).toMatchObject({ stage: 'build', status: 'blocked', blocked: 'emergency' });
    expect(turns).toHaveLength(1);
    await act(r, { type: 'chain.resume', id });
    expect(last().prompt).toContain(PLAN.next);
  });

  it('a stop also ends the wait for a busy colleague', async () => {
    const r = store();
    await start(r);
    busy = true;
    await last().reply(PLAN);
    halted = true;
    r.emergency();
    expect(chainOf(r)).toMatchObject({ status: 'blocked', blocked: 'emergency' });
    expect(chainOf(r).waitingFor).toBeUndefined();
    busy = halted = false;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(turns).toHaveLength(1);
  });

  it('a stop while the files are read does not call Review, even if it is lifted at once', async () => {
    let give = (_: WorkFile[]) => {};
    const r = store({ readFiles: () => new Promise<WorkFile[]>((resolve) => (give = resolve)) });
    await start(r);
    await last().reply(PLAN);
    give([]); // the copy from before
    await tick();
    expect(last().owner).toBe('development');
    await last().reply(BUILD);
    give([]); // the proof of the build
    await tick();
    r.emergency();
    give([]);
    await tick();
    expect(turns).toHaveLength(2);
    expect(chainOf(r)).toMatchObject({ stage: 'review', status: 'blocked', blocked: 'emergency' });
  });

  it('opening the office with the stop on starts nobody', async () => {
    const r = store();
    const id = await start(r);
    r.close();
    halted = true;
    const again = store();
    expect(await act(again, { type: 'chain.resume', id })).toBe('emergency');
    halted = false;
    await tick();
    expect(turns).toHaveLength(1);
    expect(chainOf(again)).toMatchObject({ status: 'blocked', blocked: 'restarted' });
    expect(await act(again, { type: 'chain.resume', id })).toBeNull();
    expect(turns).toHaveLength(2);
  });

  it('waits for a colleague who is in a conversation, but not forever', async () => {
    const r = store();
    const id = await start(r);
    busy = true;
    await last().reply(PLAN);
    expect(chainOf(r)).toMatchObject({ stage: 'build', status: 'working', waitingFor: 'development' });
    busy = false;
    await vi.waitFor(() => expect(last().owner).toBe('development'));
    expect(chainOf(r).waitingFor).toBeUndefined();
    await act(r, { type: 'chain.pause', id });
    busy = true;
    await act(r, { type: 'chain.resume', id });
    await vi.waitFor(() => expect(chainOf(r)).toMatchObject({ status: 'blocked', blocked: 'busy' }));
  });

  it('single tasks of a chain cannot be moved by hand', async () => {
    const r = store();
    await start(r);
    const { id } = r.list[0];
    for (const type of ['task.pause', 'task.cancel', 'task.approve'] as const) expect(await act(r, { type, id })).toBe('wrong_state');
  });

  it('stops for good when it has asked the team too many times', async () => {
    const r = store({ maxRuns: 2 });
    const id = await toReview(r);
    expect(chainOf(r)).toMatchObject({ stage: 'review', status: 'blocked', blocked: 'too_many' });
    await act(r, { type: 'chain.resume', id });
    await tick();
    expect(last().owner).toBe('revisao');
  });
});

describe('the chain survives a restart', () => {
  it('does not stay "working" when the computer refuses to save', async () => {
    const r = store();
    await start(r);
    fs.rmSync(dir, { recursive: true });
    fs.writeFileSync(dir, ''); // a file in the place of the folder: every save fails
    await last().reply({ ...PLAN, decision: 'Qual nome?' });
    expect(chainOf(r)).toMatchObject({ status: 'waiting', question: 'Qual nome?' });
  });

  it('says it was interrupted, and resumes where it stopped', async () => {
    const r = store();
    const id = await start(r);
    await last().reply(PLAN);
    r.close();
    const again = store();
    expect(chainOf(again)).toMatchObject({ id, stage: 'build', status: 'blocked', blocked: 'restarted' });
    expect(turns).toHaveLength(2);
    expect(await act(again, { type: 'chain.resume', id })).toBeNull();
    expect(last().prompt).toContain(PLAN.next);
  });

  it('keeps a result that was waiting for the director', async () => {
    const r = store();
    const id = await toReview(r);
    await last().reply(OK);
    r.close();
    const again = store();
    expect(chainOf(again)).toMatchObject({ status: 'waiting', outcome: 'approved', files: [{ name: 'index.html', size: 30 }] });
    expect(await act(again, { type: 'chain.approve', id })).toBeNull();
  });

  it('opens a file saved before chains existed', () => {
    fs.writeFileSync(file, JSON.stringify({ version: 1, projects: [], tasks: [], log: [] }));
    expect(store().state().chains).toEqual([]);
  });
});

describe('files for Review', () => {
  it('reads only recent text files inside the folder, and never .env or links', async () => {
    const root = path.join(dir, 'site');
    fs.mkdirSync(path.join(root, 'css'), { recursive: true });
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'fora.html'), 'fora');
    fs.writeFileSync(path.join(root, 'index.html'), '<h1>oi</h1>');
    fs.writeFileSync(path.join(root, 'css', 'a.css'), 'a{}');
    fs.writeFileSync(path.join(root, '.env'), 'X=1');
    fs.writeFileSync(path.join(root, 'node_modules', 'x.js'), 'x');
    fs.writeFileSync(path.join(root, 'foto.png'), 'png');
    fs.writeFileSync(path.join(root, 'velho.html'), 'velho');
    fs.utimesSync(path.join(root, 'velho.html'), 1, 1);
    fs.symlinkSync(path.join(dir, 'fora.html'), path.join(root, 'atalho.html'));
    const files = await folderReader(root)(Date.now() - 60_000);
    expect(files!.map((f) => [f.name, f.text])).toEqual([
      ['css/a.css', 'a{}'],
      ['foto.png', undefined],
      ['index.html', '<h1>oi</h1>'],
    ]);
  });

  it('marks what was cut', async () => {
    const root = path.join(dir, 'site');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, 'a.html'), 'x'.repeat(100_000));
    const [f] = forReview((await folderReader(root)(0))!);
    expect(f.cut).toBe(true);
    expect(f.text!.length).toBeLessThan(50_000);
    expect(f.size).toBe(100_000);
  });

  it('says it cannot read a folder that does not exist', async () => {
    expect(await folderReader(path.join(dir, 'nada'))(0)).toBeNull();
  });
});

describe('edges', () => {
  it('checks the body of chain actions', () => {
    expect(parseWorkAction({ type: 'chain.create', title: 'a' })?.action).toEqual({ type: 'chain.create', title: 'a' });
    for (const bad of [{ type: 'chain.create' }, { type: 'chain.approve' }, { type: 'chain.return', id: 'a' }]) expect(parseWorkAction(bad)).toBeNull();
  });

  it.each([
    ['HTTP 429: Rate limit exceeded: free-models-per-day. Add 10 credits', 'daily_limit'],
    ['HTTP 429: Provider returned error, temporarily rate-limited upstream', 'rate_limited'],
    ['something else', 'agent_failed'],
  ])('explains why Hermes failed: %s', async (error, code) => {
    const fetchFn = (async (url: string) =>
      String(url).endsWith('/events')
        ? new Response(`data: ${JSON.stringify({ event: 'run.failed', error })}\n\n`)
        : Response.json({ run_id: 'r1' })) as unknown as typeof fetch;
    const got: ChatStreamEvent[] = [];
    const agent = { key: 'hermes:ceo', sessionId: 'ceo', kind: 'main' } as Parameters<ReturnType<typeof createHermesChat>['send']>[0]['agent'];
    await createHermesChat({ env: { HERMES_API_KEY_CEO: 'k' }, fetchFn }).send({ agent, message: 'oi', history: [], locale: 'pt-BR' }, (e) => got.push(e), new AbortController().signal);
    expect(got.at(-1)).toEqual({ type: 'error', code });
  });
});
