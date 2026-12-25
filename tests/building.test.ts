/** HMWEB: the building. Team file, work register, what the engine shows and the API that changes it. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startServer, type RunningServer } from '../server/app.ts';
import type { AgentChatAdapter } from '../server/chat/types.ts';
import { loadTeam, parseTeam, rosterOf } from '../server/employees.ts';
import { buildPrompt, parseDelivery } from '../server/work/prompt.ts';
import { parseWorkAction, WorkRegisterStore, type RegisterOptions } from '../server/work/register.ts';
import { DELIVERED_FOR_MS, FLOORS, TASK_FIELDS, workStatusOf, type BuildingState, type Employee, type WorkAction, type WorkInfo } from '../shared/building.ts';
import { CHAT_TOKEN_HEADER, type ChatStreamEvent } from '../shared/chat.ts';
import { OfficeEngine } from '../shared/engine.ts';
import { rawRequest } from './helpers/http.ts';

const team = loadTeam(path.resolve('config/funcionarios.json'));
const HIRED = new Set(['ceo', 'development']);
const employees: Employee[] = team.employees.map((e) => ({ ...e, hired: HIRED.has(e.profile) }));
const PRIORITY = { priority: 'Exemplo: loja online, porque trava as vendas', next: 'Revisar o login', decision: 'Nenhuma' };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('team file', () => {
  it('has the seven employees on five floors, complete in both languages', () => {
    expect(team.employees.map((e) => e.profile)).toEqual(['ceo', 'development', 'revisao', 'prospeccao', 'vendas', 'conteudo', 'operacao']);
    expect(new Set(team.employees.map((e) => e.floor))).toEqual(new Set(FLOORS));
    expect(new Set(team.employees.map((e) => e.kind))).toEqual(new Set(Object.keys(TASK_FIELDS)));
    expect(team.projects.map((p) => p.name)).toEqual(['Exemplo: projeto principal', 'Exemplo: sua empresa', 'Exemplo: loja online', 'Exemplo: blog', 'Exemplo: aplicativo', 'Exemplo: campanha']);
    // No personal folder name in the repository.
    expect(JSON.stringify(team.projects)).not.toMatch(/C:\\\\Users/i);
  });

  it('rejects mistakes instead of dropping an employee', () => {
    const both = { 'pt-BR': 'x', en: 'x' };
    const ok = { perfil: 'ceo', andar: 'comando', tipo: 'priority', nome: both, cargo: both, missao: both, entrada: both, entrega: both, limite: both };
    const f = (...funcionarios: unknown[]) => () => parseTeam({ funcionarios });
    expect(f(ok)).not.toThrow();
    expect(f({ ...ok, perfil: 'CEO' })).toThrow(/perfil/);
    expect(f({ ...ok, nome: { 'pt-BR': 'x' } })).toThrow(/nome.*en/);
    expect(f({ ...ok, andar: 'subsolo' })).toThrow(/andar/);
    expect(f({ ...ok, tipo: 'outro' })).toThrow(/tipo/);
    expect(f(ok, ok)).toThrow(/repetido/);
    expect(f(...Array.from({ length: 12 }, (_, i) => ({ ...ok, perfil: `p${i}`, andar: 'vendas' })))).toThrow(/lugares/);
  });
});

describe('work register', () => {
  let dir: string;
  let file: string;
  let now: number;
  let emit: (e: ChatStreamEvent) => void;
  let finish: () => void;
  let signal: AbortSignal;
  let prompt: string;
  const runner: RegisterOptions['runner'] = (_e, _t, p, _l, em, sig) =>
    new Promise<void>((resolve) => {
      prompt = p;
      emit = em;
      finish = resolve;
      signal = sig;
    });
  const open = (over: Partial<RegisterOptions> = {}) => new WorkRegisterStore({ file, employees, seed: team.projects, runner, now: () => ++now, ...over });
  const create = async (r: WorkRegisterStore, over: Partial<Extract<WorkAction, { type: 'task.create' }>> = {}) => {
    expect(await r.apply({ type: 'task.create', owner: 'ceo', title: 'Prioridade de hoje', ...over }, 'pt-BR')).toBeNull();
    return r.list[0];
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'registro-'));
    file = path.join(dir, 'sub', 'registro.json');
    now = 1000;
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('starts with the known projects and nothing made up about them', () => {
    const { projects, tasks } = open().state();
    expect(tasks).toEqual([]);
    expect(projects).toHaveLength(6);
    for (const p of projects) expect(p.owner).toBe('');
    expect(projects.map((p) => p.role)).toEqual(['main', 'company', undefined, undefined, undefined, undefined]);
    // Only the main project has a next step written in the config.
    for (const p of projects.slice(1)) expect([p.next, p.decision]).toEqual(['', '']);
  });

  it('adds the main project to an older register once, without touching the others', async () => {
    const old = { version: 1, tasks: [], log: [], projects: [{ id: 'a1', name: 'HMWEB', location: 'exemplo.com.br', next: 'Trocar a capa', decision: '', owner: 'ceo', updatedAt: 1 }] };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(old));
    const r = open();
    const [main, company] = r.state().projects;
    expect(r.state().projects).toHaveLength(2);
    expect(main).toMatchObject({ name: 'Exemplo: projeto principal', role: 'main' });
    expect(company).toMatchObject({ id: 'a1', name: 'HMWEB', next: 'Trocar a capa', owner: 'ceo', role: 'company' });
    expect(await r.apply({ type: 'project.remove', id: main.id }, 'pt-BR')).toBeNull();
    expect(open().state().projects.map((p) => p.name)).toEqual(['HMWEB']);
  });

  it('runs a task with the employee, waits for the director and remembers the approval', async () => {
    const r = open();
    const t = await create(r, { projectId: r.state().projects[2].id });
    expect(await r.apply({ type: 'task.approve', id: t.id }, 'pt-BR')).toBe('wrong_state');
    expect(await r.apply({ type: 'task.run', id: t.id }, 'pt-BR')).toBeNull();
    expect(prompt).toContain('Exemplo: loja online');
    expect(r.list[0].status).toBe('working');
    emit({ type: 'done', text: `Claro!\n${JSON.stringify(PRIORITY)}`, tokens: 321 });
    finish();
    await tick();
    expect(r.list[0]).toMatchObject({ status: 'waiting', by: 'agent', fields: PRIORITY, tokens: 321 });
    expect(await r.apply({ type: 'task.approve', id: t.id }, 'pt-BR')).toBeNull();
    const again = open();
    expect(again.list[0]).toMatchObject({ status: 'delivered', fields: PRIORITY });
    expect(again.log.map((l) => l.kind)).toEqual(['approved', 'submitted', 'started', 'created']);
  });

  it('never completes an answer for the employee', async () => {
    const r = open();
    const t = await create(r);
    await r.apply({ type: 'task.run', id: t.id }, 'pt-BR');
    emit({ type: 'done', text: '{"priority":"só isto"}' });
    finish();
    await tick();
    expect(r.list[0]).toMatchObject({ status: 'blocked', blocked: 'incomplete', fields: { priority: 'só isto' } });
    expect(r.list[0].draft).toContain('só isto');
    expect(r.list[0].tokens).toBeUndefined();
  });

  it('shows a failure as blocked and lets it run again', async () => {
    const r = open();
    const t = await create(r);
    await r.apply({ type: 'task.run', id: t.id }, 'pt-BR');
    emit({ type: 'error', code: 'offline' });
    finish();
    await tick();
    expect(r.list[0]).toMatchObject({ status: 'blocked', blocked: 'offline' });
    expect(await r.apply({ type: 'task.run', id: t.id }, 'pt-BR')).toBeNull();
  });

  it('pausing stops the employee, and a late answer changes nothing', async () => {
    const r = open();
    const t = await create(r);
    await r.apply({ type: 'task.run', id: t.id }, 'pt-BR');
    await r.apply({ type: 'task.pause', id: t.id }, 'pt-BR');
    expect(signal.aborted).toBe(true);
    emit({ type: 'done', text: JSON.stringify(PRIORITY) });
    finish();
    await tick();
    expect(r.list[0]).toMatchObject({ status: 'paused', fields: {} });
    await r.apply({ type: 'task.resume', id: t.id }, 'pt-BR');
    expect(r.list[0].status).toBe('queued');
  });

  it('returns a delivery with what has to change', async () => {
    const r = open();
    const t = await create(r);
    await r.apply({ type: 'task.fill', id: t.id, fields: PRIORITY }, 'pt-BR');
    expect(r.list[0]).toMatchObject({ status: 'waiting', by: 'director' });
    expect(await r.apply({ type: 'task.return', id: t.id, note: ' ' }, 'pt-BR')).toBe('invalid');
    await r.apply({ type: 'task.return', id: t.id, note: 'Falta o prazo' }, 'pt-BR');
    await r.apply({ type: 'task.run', id: t.id }, 'pt-BR');
    expect(prompt).toContain('Falta o prazo');
    expect(prompt).toContain(PRIORITY.priority);
  });

  it('employees without Hermes cannot run, only receive what the director writes', async () => {
    const r = open();
    const t = await create(r, { owner: 'vendas', title: 'Está caro' });
    expect(await r.apply({ type: 'task.run', id: t.id }, 'pt-BR')).toBe('not_hired');
    expect(await r.apply({ type: 'task.fill', id: t.id, fields: { objection: 'Está caro' } }, 'pt-BR')).toBe('invalid');
    expect(r.list[0].status).toBe('queued');
  });

  it('reviews only a real delivery, with one of the three verdicts', async () => {
    const r = open();
    const work = await create(r, { owner: 'development', title: 'Corrigir menu' });
    const review = { type: 'task.create', owner: 'revisao', title: 'Revisar menu', reviewOf: work.id } as const;
    expect(await r.apply(review, 'pt-BR')).toBe('invalid');
    await r.apply({ type: 'task.fill', id: work.id, fields: { plan: 'p', tests: 't', result: 'r' } }, 'pt-BR');
    expect(await r.apply(review, 'pt-BR')).toBeNull();
    const id = r.list[0].id;
    expect(await r.apply({ type: 'task.fill', id, fields: { verdict: 'talvez', reasons: 'x' } }, 'pt-BR')).toBe('invalid');
    expect(await r.apply({ type: 'task.fill', id, fields: { verdict: 'do_not_publish', reasons: 'Chave exposta' } }, 'pt-BR')).toBeNull();
  });

  it('is busy while the employee is in a conversation', async () => {
    const r = open({ isBusy: () => true });
    const t = await create(r);
    expect(await r.apply({ type: 'task.run', id: t.id }, 'pt-BR')).toBe('busy');
    expect(r.list[0].status).toBe('queued');
  });

  it('shows the question of a stopped employee and forwards the answer', async () => {
    const answer = vi.fn(async () => true);
    const r = open({ answer });
    const t = await create(r);
    await r.apply({ type: 'task.run', id: t.id }, 'pt-BR');
    emit({ type: 'ask', id: 'p1', kind: 'approval', text: 'gravar arquivo' });
    expect(workStatusOf(r.list, 'ceo', now)?.state).toBe('waiting');
    expect(fs.readFileSync(file, 'utf8')).not.toContain('gravar arquivo');
    expect(await r.apply({ type: 'task.answer', id: t.id, askId: 'outro', answer: 'once' }, 'pt-BR')).toBe('wrong_state');
    expect(await r.apply({ type: 'task.answer', id: t.id, askId: 'p1', answer: 'deny' }, 'pt-BR')).toBeNull();
    expect(answer).toHaveBeenCalledWith(expect.objectContaining({ profile: 'ceo' }), 'p1', 'deny');
  });

  it('does not claim to be working after the office was closed', async () => {
    const r = open();
    const t = await create(r);
    await r.apply({ type: 'task.run', id: t.id }, 'pt-BR');
    r.close();
    finish();
    await tick();
    expect(open().list[0]).toMatchObject({ status: 'blocked', blocked: 'restarted' });
  });

  it('removes credentials before saving or showing', async () => {
    const r = open();
    const key = `sk-or-v1-${'a1'.repeat(20)}`;
    await create(r, { title: 'Chave', request: `use ${key}` });
    expect(JSON.stringify(r.state())).not.toContain(key);
    expect(fs.readFileSync(file, 'utf8')).not.toContain(key);
  });

  it('keeps a copy of a broken file, and undoes a change it could not save', async () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{ quebrado');
    const warn = vi.fn();
    const r = open({ warn });
    expect(warn).toHaveBeenCalledOnce();
    expect(fs.readdirSync(path.dirname(file)).some((f) => f.includes('ilegivel'))).toBe(true);
    expect(r.state().projects).toHaveLength(6);
    // A file in the place of the folder makes every save fail.
    const stuck = open({ file: path.join(file, 'x', 'registro.json'), warn, seed: [] });
    expect(await stuck.apply({ type: 'project.create', name: 'Novo' }, 'pt-BR')).toBe('save_failed');
    expect(stuck.state().projects.map((p) => p.name)).not.toContain('Novo');
  });

  it('updates a project and refuses an unknown owner', async () => {
    const r = open();
    const { id } = r.state().projects[4];
    expect(await r.apply({ type: 'project.update', id, next: 'Abrir a pasta', owner: 'ninguem' }, 'pt-BR')).toBe('invalid');
    expect(r.state().projects[4].next).toBe('');
    expect(await r.apply({ type: 'project.update', id, next: 'Abrir a pasta', owner: 'ceo' }, 'pt-BR')).toBeNull();
    expect(r.state().projects[4]).toMatchObject({ name: 'Exemplo: aplicativo', next: 'Abrir a pasta', owner: 'ceo' });
  });
});

describe('answers of the employees', () => {
  it('reads lists, code fences and verdicts written in Portuguese', () => {
    expect(parseDelivery('ops', '```json\n{"checklist":["a","b"],"backup":"ok","report":"r"}\n```')).toEqual({ checklist: 'a\nb', backup: 'ok', report: 'r' });
    expect(parseDelivery('review', '{"verdict":"Aprovado com correções","reasons":"x"}').verdict).toBe('approved_with_fixes');
    expect(parseDelivery('review', '{"verdict":"Não publicar ainda","reasons":"x"}').verdict).toBe('do_not_publish');
    expect(parseDelivery('review', '{"verdict":"não aprovado","reasons":"x"}').verdict).toBe('');
    expect(parseDelivery('ops', 'Pronto, fiz tudo.')).toEqual({});
  });

  it('asks for every field of every kind', () => {
    for (const kind of Object.keys(TASK_FIELDS) as (keyof typeof TASK_FIELDS)[]) {
      const p = buildPrompt({ id: '1', kind, owner: 'x', projectId: '', title: 'T', request: '', status: 'queued', fields: {}, createdAt: 0, updatedAt: 0 }, undefined, undefined, 'en');
      for (const f of TASK_FIELDS[kind]) expect(p).toContain(`"${f}"`);
    }
  });

  it('accepts only known actions with text values', () => {
    expect(parseWorkAction({ type: 'task.run', id: 'a', locale: 'en', extra: 1 })).toEqual({ action: { type: 'task.run', id: 'a' }, locale: 'en' });
    for (const bad of [null, [], {}, { type: 'toString' }, { type: 'task.run' }, { type: 'task.run', id: 3 }, { type: 'task.fill', id: 'a', fields: [] }]) expect(parseWorkAction(bad)).toBeNull();
  });
});

describe('what the office shows', () => {
  const T0 = 1_000_000;
  const engine = () => {
    const e = new OfficeEngine({}, () => T0);
    e.hire(rosterOf(team, (p) => HIRED.has(p)));
    return e;
  };
  const stateOf = (e: OfficeEngine, p: string) => e.snapshot().agents.find((a) => a.key === `hermes:${p}`)!;

  it('separates who can work from who is only on the team', () => {
    const e = engine();
    expect(stateOf(e, 'ceo')).toMatchObject({ state: 'available', floor: 'comando', deskIndex: 0, name: 'Coordenação' });
    expect(stateOf(e, 'ceo').names?.en).toBe('Coordination');
    expect(stateOf(e, 'vendas')).toMatchObject({ state: 'inactive', floor: 'vendas' });
    // Every floor fills from the desk that faces whoever looks at the building.
    for (const f of FLOORS) expect(e.snapshot().agents.some((a) => a.floor === f && a.deskIndex === 0), f).toBe(true);
  });

  it('shows the register, but a live turn wins', () => {
    const e = engine();
    e.setWork('hermes:ceo', { state: 'blocked', task: 'Prioridade', since: T0 });
    expect(stateOf(e, 'ceo')).toMatchObject({ state: 'blocked', currentTask: 'Prioridade', stateReason: 'work.blocked' });
    e.ingest({ provider: 'hermes', kind: 'prompt.submit', sessionId: 'ceo', ts: T0 + 1 });
    expect(stateOf(e, 'ceo').state).toBe('working');
    e.setWork('hermes:ceo', undefined);
    e.setWork('hermes:vendas', { state: 'waiting', task: 'Resposta', since: T0 });
    expect(stateOf(e, 'vendas').state).toBe('waiting');
  });

  it('stops celebrating a delivery after a while', () => {
    const t = { id: '1', kind: 'ops', owner: 'operacao', projectId: '', title: 'Backup', request: '', status: 'delivered', fields: {}, createdAt: 0, updatedAt: T0 } as const;
    expect(workStatusOf([t], 'operacao', T0 + 1)?.state).toBe('delivered');
    expect(workStatusOf([t], 'operacao', T0 + DELIVERED_FOR_MS)).toBeUndefined();
  });
});

describe('/api/work', () => {
  const servers: RunningServer[] = [];
  const start = async (over = {}) => {
    const adapter: AgentChatAdapter = {
      id: 'hermes',
      displayName: 'Hermes',
      implemented: true,
      send: async (_req, emit) => emit({ type: 'done', text: JSON.stringify(PRIORITY) }),
      respond: async () => true,
    };
    const s = await startServer({ port: 0, token: 't'.repeat(48), staticDir: null, quiet: true, team, isHired: (p: string) => HIRED.has(p), chat: true, chatAdapters: [adapter], ...over });
    servers.push(s);
    return s;
  };
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((s) => s.close()));
  });
  const post = (s: RunningServer, token: string | undefined, body: unknown, headers = {}) =>
    rawRequest(s.port, { method: 'POST', path: '/api/work', headers: { 'content-type': 'application/json', ...(token ? { [CHAT_TOKEN_HEADER]: token } : {}), ...headers }, body: JSON.stringify(body) });
  const first = (s: RunningServer) =>
    new Promise<BuildingState>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`);
      ws.onerror = () => reject(new Error('ws'));
      ws.onmessage = (m) => {
        const msg = JSON.parse(String(m.data)) as { type: string; building: BuildingState };
        if (msg.type !== 'building') return;
        ws.close();
        resolve(msg.building);
      };
    });

  it('only changes with the token of this run and from this page', async () => {
    const s = await start();
    const { token } = (await rawRequest(s.port, { path: '/api/work' })).json<WorkInfo>();
    const body = { type: 'task.create', owner: 'ceo', title: 'Hoje' };
    expect((await post(s, undefined, body)).status).toBe(401);
    expect((await post(s, 'x'.repeat(48), body)).status).toBe(403);
    expect((await post(s, token, body, { origin: 'https://exemplo.com' })).status).toBe(403);
    expect((await post(s, token, body, { host: 'exemplo.com' })).status).toBe(403);
    expect((await post(s, token, { type: 'apagar' })).status).toBe(400);
    expect((await first(s)).tasks).toHaveLength(0);
    expect((await post(s, token, body)).status).toBe(200);
    const b = await first(s);
    expect(b.tasks).toHaveLength(1);
    expect((await post(s, token, { type: 'task.run', id: b.tasks[0].id })).status).toBe(200);
    await vi.waitFor(async () => expect((await first(s)).tasks[0].status).toBe('waiting'));
    expect(s.engine.snapshot().agents.find((a) => a.key === 'hermes:ceo')).toMatchObject({ state: 'waiting', currentTask: 'Hoje' });
    expect(s.engine.snapshot().activity.map((a) => a.messageKey)).toContain('activity.work.submitted');
    const conflict = await post(s, token, { type: 'task.run', id: b.tasks[0].id });
    expect([conflict.status, conflict.json<{ reason: string }>().reason]).toEqual([409, 'wrong_state']);
  });

  it('does not exist when the office is open to the network', async () => {
    const s = await start({ allowRemote: true });
    const r = await rawRequest(s.port, { path: '/api/work' });
    expect(r.json()).toEqual({ enabled: false });
    expect((await post(s, 'x'.repeat(48), { type: 'project.create', name: 'x' })).status).toBe(403);
  });
});
