import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeEngine } from '../shared/engine.ts';
import { startServer } from '../server/app.ts';
import { createHermesChat } from '../server/chat/hermes.ts';
import { Emergency } from '../server/control/emergency.ts';
import { FreeCallsReader } from '../server/control/free-calls.ts';
import { CHAT_TOKEN_HEADER, type ChatStreamEvent } from '../shared/chat.ts';
import type { ControlState } from '../shared/control.ts';

let dir: string;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'controle-'))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('emergency stop', () => {
  it('says stopped only after the confirmation, and is not lifted before it', async () => {
    let confirm!: (left: string[]) => void;
    const e = new Emergency({ file: null, running: () => ['ceo', 'ceo', 'development'], stopAll: () => new Promise((r) => (confirm = r)) });
    const done = e.stop();
    expect(e.state).toMatchObject({ active: true, stopping: ['ceo', 'development'], unconfirmed: [] });
    expect(e.release()).toBe(false);
    confirm(['ceo']);
    await done;
    expect(e.state).toMatchObject({ active: true, stopping: [], unconfirmed: ['ceo'] });
    expect(e.release()).toBe(true);
    expect(e.active).toBe(false);
  });

  it('survives a restart, even with a damaged file, until it is lifted', async () => {
    const file = path.join(dir, 'x', 'emergencia.json');
    const make = () => new Emergency({ file, running: () => [], stopAll: async () => [] });
    const e = make();
    await e.stop();
    expect(make().state).toMatchObject({ active: true, since: e.state.since });
    fs.writeFileSync(file, '{');
    const again = make();
    await vi.waitFor(() => expect(again.state).toMatchObject({ active: true, stopping: [] }));
    expect(again.release()).toBe(true);
    expect(make().active).toBe(false);
  });

  it('holds even when it cannot be saved, and says so', async () => {
    fs.writeFileSync(path.join(dir, 'arquivo'), '');
    const e = new Emergency({ file: path.join(dir, 'arquivo', 'emergencia.json'), running: () => ['ceo'], stopAll: () => Promise.reject(new Error('x')) });
    await e.stop();
    expect(e.state).toMatchObject({ active: true, unsaved: true, unconfirmed: ['ceo'] });
  });
});

describe('emergency stop over a real service', () => {
  it('stops the turn in Hermes, blocks new work and approvals, and opens again', async () => {
    let status = 'running';
    let obeys = false;
    const calls: string[] = [];
    let say: ((e: object) => void) | undefined;
    const hermes = http.createServer((req, res) => {
      calls.push(`${req.method} ${req.url}`);
      if (req.url!.endsWith('/events')) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        say = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
        say({ event: 'approval.request', prompt_id: 'p', command: 'rm x', description: '' });
        return;
      }
      if (req.url!.endsWith('/stop') && obeys) {
        status = 'cancelled';
        say?.({ event: 'run.cancelled' });
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ run_id: 'run_1', status }));
    });
    await new Promise<void>((r) => hermes.listen(0, '127.0.0.1', r));
    const env = { HERMES_API_URL: `http://127.0.0.1:${(hermes.address() as AddressInfo).port}`, HERMES_API_KEY_CEO: 'k'.repeat(20) };
    const runsFile = path.join(dir, 'execucoes.json');
    const adapter = createHermesChat({ env, runsFile, confirmMs: 300 });
    const office = await startServer({
      port: 0, token: 't'.repeat(48), staticDir: null, quiet: true, chat: true, chatAdapters: [adapter], emergencyFile: path.join(dir, 'emergencia.json'),
      roster: [{ provider: 'hermes', sessionId: 'ceo', name: 'CEO', role: 'x' }],
    });
    try {
      const url = `http://127.0.0.1:${office.port}/api`;
      const { token } = (await (await fetch(`${url}/chat`)).json()) as { token: string };
      const post = (to: string, body: object, t = token) => fetch(url + to, { method: 'POST', headers: { 'content-type': 'application/json', [CHAT_TOKEN_HEADER]: t }, body: JSON.stringify(body) });
      const state = async () => ((await (await fetch(`${url}/control`)).json()) as ControlState).emergency;
      const talk = post('/chat/hermes%3Aceo', { message: 'oi' }).then((r) => r.text());
      await vi.waitFor(() => expect(adapter.running!()).toEqual(['ceo']));
      await vi.waitFor(() => expect(calls.some((c) => c.endsWith('/events'))).toBe(true));
      expect(JSON.parse(fs.readFileSync(runsFile, 'utf8'))).toEqual([{ profile: 'ceo', id: 'run_1' }]);
      // An office opened after a crash finds the same turn.
      expect(createHermesChat({ env, runsFile }).running!()).toEqual(['ceo']);

      expect((await post('/control', { action: 'stop' }, 'x'.repeat(48))).status).toBe(403);
      expect((await post('/control', { action: 'apagar' })).status).toBe(400);
      expect((await post('/control', { action: 'stop' })).status).toBe(200);
      expect(await state()).toMatchObject({ active: true, stopping: ['ceo'] });
      expect((await post('/control', { action: 'release' })).status).toBe(409);
      expect((await post('/chat/hermes%3Aceo/respond', { id: 'p', answer: 'once' })).status).toBe(423);
      await vi.waitFor(async () => expect(await state()).toMatchObject({ active: true, stopping: [], unconfirmed: ['ceo'] }));

      obeys = true;
      await post('/control', { action: 'stop' });
      await vi.waitFor(async () => expect(await state()).toMatchObject({ active: true, stopping: [], unconfirmed: [] }));
      const events = (await talk).trim().split('\n').map((l) => JSON.parse(l) as ChatStreamEvent);
      expect(events.at(-1)).toEqual({ type: 'error', code: 'aborted' });
      expect((await post('/chat/hermes%3Aceo', { message: 'oi' })).status).toBe(423);
      expect(calls.some((c) => c.endsWith('/approval'))).toBe(false);
      expect((await post('/control', { action: 'release' })).status).toBe(200);
      expect((await state()).active).toBe(false);
      expect(fs.existsSync(path.join(dir, 'emergencia.json'))).toBe(false);
    } finally {
      await office.close();
      hermes.closeAllConnections();
      hermes.close();
    }
  });
});

it('the office opens again, still stopped, with the stop on', async () => {
  const emergencyFile = path.join(dir, 'emergencia.json');
  fs.writeFileSync(emergencyFile, '{"desde":5}');
  const office = await startServer({
    port: 0, token: 't'.repeat(48), staticDir: null, quiet: true, chat: true, emergencyFile,
    chatAdapters: [createHermesChat({ env: { HERMES_API_URL: 'http://127.0.0.1:9', HERMES_API_KEY_CEO: 'k'.repeat(20) } })],
    roster: [{ provider: 'hermes', sessionId: 'ceo', name: 'CEO', role: 'x' }],
  });
  try {
    const control = (await (await fetch(`http://127.0.0.1:${office.port}/api/control`)).json()) as ControlState;
    expect(control.emergency).toMatchObject({ active: true, since: 5, unconfirmed: [] });
    const { agents } = (await (await fetch(`http://127.0.0.1:${office.port}/api/state`)).json()) as { agents: { state: string }[] };
    expect(agents.map((a) => a.state)).toEqual(['stopped']);
  } finally {
    await office.close();
  }
});

it('employees show as stopped only when nothing of theirs may be running', () => {
  const engine = new OfficeEngine();
  engine.hire(['ceo', 'vendas', 'conteudo'].map((id) => ({ provider: 'hermes', sessionId: id, name: id, role: 'x', hired: id !== 'conteudo' })));
  const states = () => Object.fromEntries(engine.snapshot().agents.map((a) => [a.sessionId, a.state]));
  const before = states();
  engine.setHalt({ stopping: ['hermes:ceo'], unconfirmed: [] });
  expect(states()).toMatchObject({ ceo: 'unknown', vendas: 'stopped', conteudo: 'inactive' });
  engine.setHalt({ stopping: [], unconfirmed: ['hermes:ceo'] });
  expect(states()).toMatchObject({ ceo: 'unknown' });
  engine.setHalt({ stopping: [], unconfirmed: [] });
  expect(states()).toMatchObject({ ceo: 'stopped' });
  engine.setWork('hermes:vendas', { state: 'waiting', task: 'Resposta', since: 1 });
  expect(states()).toMatchObject({ vendas: 'waiting' });
  engine.setWork('hermes:vendas', undefined);
  engine.setHalt(undefined);
  expect(states()).toEqual(before);
});

describe('free calls', () => {
  const day = { used: 12, limit: 50, remaining: 38 };
  const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it('shows what OpenRouter says, and never makes up a number', async () => {
    const fetchFn = answer(200, { data: { free_model_daily_requests: day } });
    const r = new FreeCallsReader({ key: 'sk-segredo', fetchFn });
    await r.read();
    expect(r.state).toMatchObject({ last: day });
    expect(JSON.stringify(r.state)).not.toContain('segredo');
    expect(vi.mocked(fetchFn).mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/key');
    for (const [fn, error] of [[answer(200, { data: { is_free_tier: true } }), 'not_reported'], [answer(401, {}), 'refused'], [answer(500, {}), 'offline']] as const) {
      const x = new FreeCallsReader({ key: 'k', fetchFn: fn });
      await x.read();
      expect(x.state).toEqual({ error, last: undefined });
    }
    const none = new FreeCallsReader({ fetchFn });
    await none.read();
    expect(none.state).toEqual({ error: 'no_key', last: undefined });
  });

  it('keeps the last reading, marked as old, when the next one fails', async () => {
    let ok = true;
    const r = new FreeCallsReader({ key: 'k', fetchFn: (async () => (ok ? Response.json({ data: { free_model_daily_requests: day } }) : Promise.reject(new Error('rede')))) as typeof fetch });
    await r.read();
    ok = false;
    await r.read();
    expect(r.state).toMatchObject({ error: 'offline', last: day });
  });
});
