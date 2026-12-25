/** HMWEB: Hermes webhooks -> office. The fixture holds payloads captured from a real Hermes 1.0.6. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHermesAdapter, verifyHermesSignature } from '../server/adapters/hermes/index.ts';
import type { ProviderAdapter } from '../server/adapters/types.ts';
import { startServer, type RunningServer } from '../server/app.ts';
import { OfficeEngine, type RosterEntry } from '../shared/engine.ts';
import { TOKEN_HEADER } from '../shared/protocol.ts';
import { rawRequest } from './helpers/http.ts';

/** Own team, so that hiring in config/funcionarios.json does not change these tests. */
const team = (): RosterEntry[] => [
  { provider: 'hermes', sessionId: 'ceo', name: 'CEO', role: 'Coordenação geral' },
  { provider: 'hermes', sessionId: 'development', name: 'Development', role: 'Sites e sistemas' },
];

type Payload = Record<string, unknown> & { extra: Record<string, unknown> };
const REAL = JSON.parse(fs.readFileSync(new URL('./fixtures/hermes/eventos-reais-v1.0.6.json', import.meta.url), 'utf8')) as Record<string, Payload>;
const T0 = Date.parse('2026-12-24T15:00:00Z');
let n = 0;

function ev(name: string, at = T0, over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Payload {
  n += 1;
  const base = REAL[name];
  return { ...base, delivery_id: `d${n}`, timestamp: new Date(at).toISOString(), ...over, extra: { ...base.extra, ...extra } };
}

describe('hermes adapter', () => {
  let adapter: ProviderAdapter;
  let engine: OfficeEngine;
  const send = (p: Payload, at = Date.parse(p.timestamp as string)) => {
    const events = adapter.normalize(p, at);
    events.forEach((e) => engine.ingest(e));
    return events;
  };
  const dev = () => engine.getAgent('hermes:development')!;

  beforeEach(() => {
    adapter = createHermesAdapter();
    engine = new OfficeEngine({}, () => T0);
    engine.hire(team());
  });

  it('seats the employees before any event, without claiming to know their state', () => {
    expect(engine.snapshot().agents.map((a) => [a.name, a.deskIndex, a.state])).toEqual([
      ['CEO', 0, 'unknown'],
      ['Development', 1, 'unknown'],
    ]);
  });

  it('follows a real turn and keeps name, role and desk', () => {
    send(ev('sessionStart', T0));
    send(ev('streamStart', T0 + 1));
    expect(dev().state).toBe('working');
    send(ev('toolStart', T0 + 2));
    expect(dev().currentTool).toBe('terminal');
    send(ev('toolEnd', T0 + 3));
    send(ev('toolError', T0 + 4));
    expect(dev().errorCount).toBe(1);
    send(ev('turnEnd', T0 + 5));
    expect(dev()).toMatchObject({ state: 'done', name: 'Development', role: 'Sites e sistemas', deskIndex: 1 });
    expect(engine.size).toBe(2);
  });

  it('reports a failed turn as an error of that employee only', () => {
    send(ev('turnFailed', T0));
    expect(engine.getAgent('hermes:ceo')!.state).toBe('error');
    expect(dev().state).toBe('unknown');
  });

  it('waits for approval and resumes', () => {
    const ask = { hook_event_name: 'on_human_input_request', tool_name: null };
    send(ev('streamStart', T0));
    send(ev('toolStart', T0 + 1, ask));
    expect(dev().state).toBe('waiting');
    send(ev('toolStart', T0 + 2, { ...ask, hook_event_name: 'on_human_input_resolved' }, { outcome: 'deny' }));
    expect(dev().state).toBe('working');
  });

  it('is only done when the last parallel session ends', () => {
    send(ev('streamStart', T0, { session_id: 's1' }));
    send(ev('streamStart', T0 + 1, { session_id: 's2' }));
    send(ev('turnEnd', T0 + 2, { session_id: 's1' }));
    expect(dev().state).toBe('working');
    send(ev('turnEnd', T0 + 3, { session_id: 's2' }));
    expect(dev().state).toBe('done');
  });

  it('shows a delegated helper apart from the employee', () => {
    send(ev('streamStart', T0, { session_id: 's1' }));
    send(ev('toolStart', T0 + 1, { hook_event_name: 'subagent_start', session_id: 's1' }, { child_session_id: 'c1' }));
    send(ev('toolStart', T0 + 2, { session_id: 'c1' }));
    send(ev('turnEnd', T0 + 3, { session_id: 'c1' }));
    expect(engine.getAgent('hermes:development:c1')).toMatchObject({ kind: 'subagent', state: 'done', toolCount: 1 });
    expect(dev().state).toBe('working');
  });

  it('never forwards arguments, results, paths or commands', () => {
    const out = JSON.stringify(['toolStart', 'toolEnd', 'toolError', 'turnEnd'].flatMap((k) => adapter.normalize(ev(k), T0)));
    for (const leak of ['wc -c', 'index.html', 'nao-existe', '/projeto']) expect(out).not.toContain(leak);
  });

  it('drops replays, old deliveries and garbage', () => {
    const p = ev('toolStart');
    expect(send(p)).toHaveLength(1);
    expect(send(p)).toHaveLength(0);
    expect(send(ev('toolStart'), T0 + 6 * 60_000)).toHaveLength(0);
    for (const bad of [null, [], 'x', {}, { ...ev('toolStart'), profile: '../x' }]) expect(adapter.normalize(bad, T0)).toEqual([]);
  });

  it('keeps employees after days of silence, but not strangers', () => {
    send(ev('toolStart', T0, { profile: 'visitante' }));
    expect(engine.getAgent('hermes:visitante')!.name).toBe('visitante');
    engine.tick(T0 + 3 * 24 * 60 * 60_000);
    expect(engine.snapshot().agents.map((a) => a.name)).toEqual(['CEO', 'Development']);
  });
});

describe('POST /api/events/hermes', () => {
  const SECRET = 'segredo-de-teste-123';
  const TOKEN = 't'.repeat(48);
  let server: RunningServer;
  let noSecret: RunningServer;
  const sign = (body: string, secret = SECRET) => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
  const post = (body: string, headers: Record<string, string>, s = server) =>
    rawRequest(s.port, { method: 'POST', path: '/api/events/hermes', headers: { 'content-type': 'application/json', ...headers }, body });

  beforeAll(async () => {
    const base = { port: 0, token: TOKEN, staticDir: null, quiet: true };
    server = await startServer({ ...base, webhookSecret: SECRET, roster: team() });
    noSecret = await startServer(base);
  });
  afterAll(async () => {
    await server.close();
    await noSecret.close();
  });

  it('accepts only a valid signature', async () => {
    const body = JSON.stringify(ev('toolStart', Date.now()));
    expect((await post(body, {})).status).toBe(401);
    expect((await post(body, { [TOKEN_HEADER]: TOKEN })).status).toBe(401);
    expect((await post(body, { 'x-hermes-signature-256': sign(body, 'outro-segredo-qualquer') })).status).toBe(403);
    expect((await post(`${body} `, { 'x-hermes-signature-256': sign(body) })).status).toBe(403);
    expect(server.engine.getAgent('hermes:development')!.state).toBe('unknown');
    expect((await post(body, { 'x-hermes-signature-256': sign(body) })).status).toBe(202);
    expect(server.engine.getAgent('hermes:development')!.state).toBe('working');
  });

  it('is closed when no secret is configured', async () => {
    const body = JSON.stringify(ev('toolStart', Date.now()));
    expect((await post(body, { 'x-hermes-signature-256': sign(body, '') }, noSecret)).status).toBe(401);
  });

  it('accepts a large tool result', async () => {
    const body = JSON.stringify(ev('toolEnd', Date.now(), {}, { result: 'x'.repeat(300_000) }));
    expect((await post(body, { 'x-hermes-signature-256': sign(body) })).status).toBe(202);
  });

  it('verifies the raw bytes', () => {
    expect(verifyHermesSignature(Buffer.from('a'), sign('a'), SECRET)).toBe(true);
    expect(verifyHermesSignature(Buffer.from('b'), sign('a'), SECRET)).toBe(false);
    expect(verifyHermesSignature(Buffer.from('a'), undefined, SECRET)).toBe(false);
  });
});
