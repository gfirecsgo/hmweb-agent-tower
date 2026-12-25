/** HMWEB: conversation with a Hermes employee, against a fake Runs API with the real event shapes. */
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHermesChat, hermesChatConfigured, type HermesChatOptions } from '../server/chat/hermes.ts';
import { startServer } from '../server/app.ts';
import { CHAT_TOKEN_HEADER, visible, type ChatStreamEvent } from '../shared/chat.ts';
import type { AgentSnapshot } from '../shared/protocol.ts';

const KEY = 'chave-do-ceo-para-teste';
const agent = { key: 'hermes:ceo', provider: 'hermes', kind: 'main', sessionId: 'ceo' } as AgentSnapshot;
const APPROVAL = { event: 'approval.request', prompt_id: 'p1', execution_generation: 3, command: 'rm -rf ./x', description: 'recursive delete', choices: ['once', 'deny', 'session', 'always'] };

let server: http.Server;
let calls: { path: string; auth?: string; body: Record<string, unknown> }[];
let stream: ServerResponse | undefined;
let onStream: (say: (e: Record<string, unknown>) => void) => void;
let createStatus: number;

async function json(req: IncomingMessage) {
  let s = '';
  for await (const c of req) s += String(c);
  return s ? (JSON.parse(s) as Record<string, unknown>) : {};
}

beforeEach(async () => {
  calls = [];
  createStatus = 202;
  stream = undefined;
  server = http.createServer(async (req, res) => {
    calls.push({ path: req.url!, auth: req.headers.authorization, body: await json(req) });
    if (req.url!.endsWith('/events')) {
      stream = res;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': open\n\n');
      onStream((e) => res.write(`id: 1\ndata: ${JSON.stringify(e)}\n\n`));
      return;
    }
    res.writeHead(req.url!.endsWith('/runs') ? createStatus : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ run_id: 'run_1' }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
});

function open(opts: HermesChatOptions = {}, env: NodeJS.ProcessEnv = { HERMES_API_KEY_CEO: KEY }) {
  const chat = createHermesChat({ ...opts, env: { HERMES_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ...env } });
  const events: ChatStreamEvent[] = [];
  const ac = new AbortController();
  const talk = (a = agent) => chat.send({ agent: a, message: 'oi', history: [], locale: 'pt-BR' }, (e) => events.push(e), ac.signal);
  return { chat, events, ac, talk };
}
const paths = () => calls.map((c) => c.path);

describe('hermes chat', () => {
  it('talks to that employee, in a session of its own, and streams the reply', async () => {
    onStream = (say) => {
      say({ event: 'message.delta', delta: 'Ol' });
      say({ event: 'message.delta', delta: 'á' });
      say({ event: 'run.completed', output: 'Olá' });
    };
    const { events, talk } = open();
    await talk();
    expect(calls[0]).toEqual({ path: '/p/ceo/v1/runs', auth: `Bearer ${KEY}`, body: { input: 'oi', session_id: 'escritorio-ceo' } });
    expect(events).toEqual([{ type: 'start' }, { type: 'delta', text: 'Ol' }, { type: 'delta', text: 'á' }, { type: 'done', text: 'Olá' }]);
    expect(paths()).not.toContain('/p/ceo/v1/runs/run_1/stop');
  });

  it('asks for approval and sends the decision with its exact identity, once', async () => {
    let say!: (e: Record<string, unknown>) => void;
    onStream = (s) => (say = s)(APPROVAL);
    const { chat, events, talk } = open();
    const turn = talk();
    await vi.waitFor(() => expect(events).toContainEqual({ type: 'ask', id: 'p1', kind: 'approval', text: 'rm -rf ./x', reason: 'recursive delete', options: undefined, denyOnly: undefined }));
    expect(await chat.respond!('hermes:ceo', 'p1', 'always')).toBe(false);
    expect(await chat.respond!('hermes:ceo', 'outro', 'once')).toBe(false);
    expect(await chat.respond!('hermes:development', 'p1', 'once')).toBe(false);
    expect(paths().filter((p) => p.endsWith('/approval'))).toHaveLength(0);
    expect(await chat.respond!('hermes:ceo', 'p1', 'deny')).toBe(true);
    expect(calls.at(-1)).toMatchObject({ path: '/p/ceo/v1/runs/run_1/approval', body: { request_id: 'p1', execution_generation: 3, choice: 'deny' } });
    say({ event: 'tool.completed', tool: 'terminal' });
    say({ event: 'run.completed', output: 'ok' });
    await turn;
    expect(events).toContainEqual({ type: 'ask.closed', id: 'p1' });
    expect(await chat.respond!('hermes:ceo', 'p1', 'once')).toBe(false);
  });

  it.each([
    ['long', `echo ${'a'.repeat(2100)} && rm -rf /srv/clientes`, undefined],
    ['huge', `echo ${'a'.repeat(20_000)} && rm -rf /srv/clientes`, 'too_long'],
    ['blank', ' \n', 'empty'],
    ['missing', undefined, 'empty'],
  ])('never lets a command be approved unseen: %s', async (_name, command, denyOnly) => {
    onStream = (say) => say({ ...APPROVAL, command });
    const { chat, events, ac, talk } = open();
    const turn = talk();
    await vi.waitFor(() => expect(events.at(-1)?.type).toBe('ask'));
    const ask = events.at(-1) as Extract<ChatStreamEvent, { type: 'ask' }>;
    expect(ask.denyOnly).toBe(denyOnly);
    if (denyOnly === undefined) expect(ask.text).toBe(command);
    if (denyOnly === 'too_long') expect(ask.text).toContain('[cortado]');
    const sent = () => calls.filter((c) => c.path.endsWith('/approval')).map((c) => c.body.choice);
    expect(await chat.respond!('hermes:ceo', 'p1', 'once')).toBe(denyOnly === undefined);
    expect(sent()).toEqual(denyOnly === undefined ? ['once'] : []);
    expect(await chat.respond!('hermes:ceo', 'p1', 'deny')).toBe(true);
    ac.abort();
    await turn;
  });

  it('counts what one approval let the agent write, and says so when the turn ends', async () => {
    let say!: (e: Record<string, unknown>) => void;
    const info = { v: 1, arquivo: '/nao-existe/index.html', pasta: '/nao-existe', antes: null, vale: 'tarefa', acao: 'novo', conteudo: 'x', sha256: 'y' };
    onStream = (s) => {
      say = s;
      say({ event: 'tool.completed', tool: 'write_file', error: false });
      say({ ...APPROVAL, command: '<write_file> (plugin approval rule)', description: `HMWEB-GRAVACAO ${JSON.stringify(info)}` });
    };
    const { chat, events, talk } = open();
    const turn = talk();
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ type: 'ask', file: { name: 'index.html' }, reason: undefined }));
    expect(await chat.respond!('hermes:ceo', 'p1', 'once')).toBe(true);
    say({ event: 'tool.completed', tool: 'write_file', error: false });
    say({ event: 'tool.completed', tool: 'patch', error: false });
    say({ event: 'tool.completed', tool: 'patch', error: true });
    say({ event: 'tool.completed', tool: 'read_file', error: false });
    say({ event: 'run.completed', output: 'ok' });
    await turn;
    expect(events.slice(-2)).toEqual([{ type: 'written', count: 2, page: undefined }, { type: 'done', text: 'ok', tokens: undefined }]);
  });

  it('shows characters that would disguise a command', () => {
    expect(visible('ls \u202e fr- mr\u200b\r\n\tok')).toBe('ls \\u{202e} fr- mr\\u{200b}\\u{d}\n\tok');
  });

  it('refuses to send the key over plain http to another machine', () => {
    for (const url of ['http://hermes:8642', 'http://10.0.0.5:8642', 'http://127.0.0.1.evil.test', 'ftp://127.0.0.1', 'lixo']) {
      expect(() => createHermesChat({ env: { HERMES_API_URL: url } })).toThrow(/HERMES_API_URL/);
    }
    for (const url of ['https://hermes.exemplo', 'http://localhost:8642/', 'http://[::1]:8642', ' ']) {
      expect(() => createHermesChat({ env: { HERMES_API_URL: url } })).not.toThrow();
    }
  });

  it('stops the real agent when the person stops or leaves', async () => {
    onStream = (say) => say({ event: 'message.delta', delta: 'x' });
    const { events, ac, talk } = open();
    const turn = talk();
    await vi.waitFor(() => expect(events).toHaveLength(2));
    ac.abort();
    await turn;
    expect(paths().at(-1)).toBe('/p/ceo/v1/runs/run_1/stop');
    expect(events.at(-1)).toEqual({ type: 'error', code: 'aborted' });
  });

  it('stops the agent when the turn takes too long or the stream dies', async () => {
    onStream = () => undefined;
    for (const [opts, code] of [[{ maxTurnMs: 60 }, 'timeout'], [{ silenceMs: 60 }, 'offline']] as const) {
      const { events, talk } = open(opts);
      await talk();
      expect(events.at(-1)).toEqual({ type: 'error', code });
      expect(paths().at(-1)).toBe('/p/ceo/v1/runs/run_1/stop');
    }
    onStream = () => stream!.end();
    const { events, talk } = open();
    await talk();
    expect(events.at(-1)).toEqual({ type: 'error', code: 'offline' });
  });

  it('explains missing or refused keys and an unreachable Hermes, without leaking the key', async () => {
    const none = open({}, {});
    await none.talk();
    expect(none.events).toEqual([{ type: 'error', code: 'not_configured' }]);
    expect(calls).toHaveLength(0);
    createStatus = 401;
    const refused = open();
    await refused.talk();
    expect(refused.events).toEqual([{ type: 'error', code: 'not_configured' }]);
    const off = open({}, { HERMES_API_KEY_CEO: KEY, HERMES_API_URL: 'http://127.0.0.1:1' });
    await off.talk();
    expect(off.events).toEqual([{ type: 'error', code: 'offline' }]);
    expect(JSON.stringify([refused.events, off.events])).not.toContain(KEY);
  });

  it('never talks to a helper or to an invalid profile', async () => {
    const { events, talk } = open();
    await talk({ ...agent, kind: 'subagent' });
    await talk({ ...agent, sessionId: '../default' });
    expect(events).toEqual([{ type: 'error', code: 'unsupported_provider' }, { type: 'error', code: 'unsupported_provider' }]);
    expect(calls).toHaveLength(0);
  });

  it('is on only when some employee has a key', () => {
    expect(hermesChatConfigured({})).toBe(false);
    expect(hermesChatConfigured({ HERMES_API_KEY_CEO: '' })).toBe(false);
    expect(hermesChatConfigured({ HERMES_API_KEY_CEO: '  ' })).toBe(false);
    expect(hermesChatConfigured({ HERMES_API_KEY_CEO: 'x' })).toBe(true);
  });
});

describe('POST /api/chat/:key/respond', () => {
  it('needs the chat token, a valid body and an agent that is really waiting', async () => {
    onStream = (say) => say(APPROVAL);
    const port = (server.address() as AddressInfo).port;
    const chat = createHermesChat({ env: { HERMES_API_URL: `http://127.0.0.1:${port}`, HERMES_API_KEY_CEO: KEY } });
    const office = await startServer({
      port: 0, token: 't'.repeat(48), staticDir: null, quiet: true, chat: true, chatAdapters: [chat],
      roster: [{ provider: 'hermes', sessionId: 'ceo', name: 'CEO', role: 'x' }],
    });
    try {
      const url = `http://127.0.0.1:${office.port}/api/chat`;
      const { token } = (await (await fetch(url)).json()) as { token: string };
      const send = (path: string, body: unknown, t = token) =>
        fetch(`${url}/hermes%3Aceo${path}`, { method: 'POST', headers: { 'content-type': 'application/json', [CHAT_TOKEN_HEADER]: t }, body: JSON.stringify(body) });
      expect((await send('/respond', { id: 'p1', answer: 'once' })).status).toBe(409);
      const turn = await send('', { message: 'oi' });
      const reader = turn.body!.getReader();
      let seen = '';
      while (!seen.includes('"ask"')) seen += new TextDecoder().decode((await reader.read()).value);
      expect((await send('/respond', { id: 'p1', answer: 'once' }, 'x'.repeat(48))).status).toBe(403);
      expect((await send('/respond', { id: 'p1' })).status).toBe(400);
      expect((await send('/respond', { id: 'p1', answer: 'session' })).status).toBe(409);
      expect((await send('/respond', { id: 'p1', answer: 'once' })).status).toBe(200);
      // Closing the page in the middle of a turn stops the real agent.
      await reader.cancel();
      await vi.waitFor(() => expect(paths().at(-1)).toBe('/p/ceo/v1/runs/run_1/stop'));
    } finally {
      await office.close();
    }
  });
});
