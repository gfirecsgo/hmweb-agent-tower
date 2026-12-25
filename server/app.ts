/**
 * HMWEB Agent Tower local service: node:http + ws, no framework.
 *
 *   GET  /api/health             liveness + metadata
 *   GET  /api/state              current OfficeSnapshot
 *   POST /api/events/:provider   ingest (token + JSON envelope -> adapter -> engine)
 *   GET  /api/chat               is agent chat on? (+ per-run chat token)
 *   POST /api/chat/:agentKey     chat with an agent (opt-in, read-only fork; NDJSON stream)
 *   GET  /api/work               work register: is it on? (+ per-run token)
 *   POST /api/work               change the register (tasks, decisions, projects)
 *   GET  /api/control            emergency stop and free calls of the day
 *   POST /api/control            stop everything, or allow work again (chat token)
 *   WS   /ws                     hello snapshot, then live engine changes
 *   *                            static UI from staticDir with SPA fallback
 *
 * Local-first and hardened: loopback bind by default, Host/Origin checks,
 * constant-time token check, bounded bodies, rate limit, no CORS, strict
 * security headers. Request bodies are never logged or echoed.
 */
import crypto from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OfficeEngine, type EngineOptions, type RosterEntry } from '../shared/engine.ts';
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  PROTOCOL_VERSION,
  TOKEN_HEADER,
  type NormalizedEvent,
  type ProviderId,
} from '../shared/protocol.ts';
import { isControlAction, type ControlState } from '../shared/control.ts';
import { agentKeyOf, workStatusOf, type Employee, type LogEntry, type WorkInfo } from '../shared/building.ts';
import { Emergency } from './control/emergency.ts';
import { FreeCallsReader } from './control/free-calls.ts';
import { CHAT_MAX_BODY_BYTES, CHAT_TOKEN_HEADER, parseChatAnswer, parseChatBody, type ChatInfo, type ChatStreamEvent } from '../shared/chat.ts';
import { getAdapter, listProviders } from './adapters/index.ts';
import { createChatRegistry, type AgentChatAdapter } from './chat/index.ts';
import type { ProviderAdapter } from './adapters/types.ts';
import { readBody } from './core/body.ts';
import { createLogger, type Logger } from './core/log.ts';
import { FixedWindowLimiter } from './core/rate-limit.ts';
import {
  applySecurityHeaders,
  headerValue,
  isAllowedHost,
  isAllowedOrigin,
  isLoopbackBindHost,
  normalizeAllowedHost,
  tokensEqual,
  urlHost,
} from './core/security.ts';
import { createStaticHandler } from './core/static.ts';
import { createWsHub, rejectUpgrade } from './core/ws-hub.ts';
import { rosterOf, type Team } from './employees.ts';
import { folderReader } from './work/files.ts';
import { parseWorkAction, WorkRegisterStore } from './work/register.ts';
import { SERVER_NAME, SERVER_VERSION } from './version.ts';

export const MAX_BODY_BYTES = 64 * 1024;
export const RATE_LIMIT = { limit: 1000, windowMs: 10_000 } as const;
/** Upper bound of events accepted from a single request (adapters normally emit 1). */
const MAX_EVENTS_PER_REQUEST = 100;
const PROVIDER_SEGMENT = /^[a-z0-9][a-z0-9-]{0,31}$/;

export interface StartServerOptions {
  port?: number;
  host?: string;
  token: string;
  /** Secret shared with providers that sign their requests (Hermes). Without it they are refused. */
  webhookSecret?: string;
  /** Permanent employees, seated when the office opens. */
  roster?: readonly RosterEntry[];
  /** HMWEB: the building's team. Takes the place of `roster` and turns the work register on. */
  team?: Team;
  /** Which employees have a real Hermes profile behind them. Default: none. */
  isHired?: (profile: string) => boolean;
  /** Where the work register is saved. Default: memory only. */
  registerFile?: string;
  /** The folder where Development may write. Review receives what changed in it. */
  projectFolder?: string;
  /** Where an emergency stop is saved, so that it survives a restart. Default: memory only. */
  emergencyFile?: string;
  /** Reads the free calls of the day. Its key stays in this process. */
  freeCalls?: { key?: string; fetchFn?: typeof fetch };
  /** Directory with the built UI. Default: <repo>/dist. `null` disables static serving (API only). */
  staticDir?: string | null;
  quiet?: boolean;
  verbose?: boolean;
  /**
   * Allow binding to non-loopback interfaces. The Host check stays on: loopback names,
   * IP literals and `allowedHosts` are accepted; other DNS names are rejected (DNS rebinding).
   */
  allowRemote?: boolean;
  /** Extra Host names accepted with allowRemote (--allowed-host). */
  allowedHosts?: string[];
  /** `npm run dev`: also trust the Vite dev server origin/host on port 5173. Off for `npm start`. */
  devMode?: boolean;
  /** Extra adapters (override/augment the built-in registry; used by tests and future plugins). */
  adapters?: ProviderAdapter[];
  /**
   * Agent chat (POST /api/chat/:key). Off by default ("chat": true in config.json). Never
   * available with allowRemote: only this machine may make an agent answer.
   */
  chat?: boolean;
  /** Extra / replacement chat adapters (tests). */
  chatAdapters?: AgentChatAdapter[];
  /** Max chat requests per minute. Default 30. */
  chatRateLimit?: number;
  /** Engine tuning (tests). */
  engineOptions?: Partial<EngineOptions>;
  /** Ingest rate limit. Default 1000 requests / 10 s. */
  rateLimit?: { limit: number; windowMs: number };
  /** Engine tick interval in ms. Default 1000. */
  tickMs?: number;
  logger?: Logger;
}

export interface RunningServer {
  port: number;
  host: string;
  url: string;
  close(): Promise<void>;
  engine: OfficeEngine;
  /** Agent chat is on (config "chat": true and loopback only). */
  chatEnabled: boolean;
}

/** <repo>/dist relative to this module (works from server/app.ts and from dist-server/server.mjs). */
export function defaultStaticDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
}

type ErrorCode =
  | 'bad_request'
  | 'forbidden_host'
  | 'forbidden_origin'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'method_not_allowed'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'invalid_json'
  | 'invalid_payload'
  | 'rate_limited'
  | 'chat_disabled'
  | 'unknown_agent'
  | 'simulated_agent'
  | 'unsupported_provider'
  | 'busy'
  | 'not_waiting'
  | 'work_refused'
  | 'emergency'
  | 'not_released'
  | 'internal_error';

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const data = JSON.stringify(body);
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(Buffer.byteLength(data)));
  res.end(data);
}

function sendError(res: ServerResponse, status: number, error: ErrorCode, headers: Record<string, string> = {}): void {
  sendJson(res, status, { error }, headers);
}

function isJsonContentType(value: string | undefined): boolean {
  if (!value) return false;
  return value.split(';')[0].trim().toLowerCase() === 'application/json';
}

export async function startServer(opts: StartServerOptions): Promise<RunningServer> {
  if (typeof opts.token !== 'string' || opts.token.length < 16) {
    throw new Error('startServer: a token of at least 16 characters is required.');
  }
  const host = (opts.host ?? DEFAULT_HOST).trim() || DEFAULT_HOST;
  const allowRemote = Boolean(opts.allowRemote);
  const devMode = Boolean(opts.devMode);
  const allowedHosts = (opts.allowedHosts ?? [])
    .map((h) => normalizeAllowedHost(h))
    .filter((h): h is string => h !== null);
  const hostCheck = { allowRemote, allowedHosts, devMode };
  if (!allowRemote && !isLoopbackBindHost(host)) {
    throw new Error(
      `Refusing to listen on "${host}": HMWEB Agent Tower only binds to loopback (127.0.0.1) by default. ` +
        'Pass --allow-remote if you really want to expose it on your network.',
    );
  }
  const requestedPort = opts.port ?? DEFAULT_PORT;
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
    throw new Error(`Invalid port: ${String(opts.port)}`);
  }

  const logger = opts.logger ?? createLogger({ quiet: opts.quiet, verbose: opts.verbose });
  const token = opts.token;
  const webhookSecret = opts.webhookSecret ?? '';
  if (webhookSecret && webhookSecret.length < 16) {
    throw new Error('startServer: webhookSecret needs at least 16 characters.');
  }
  const team = opts.team;
  const isHired = opts.isHired ?? (() => false);
  const engine = new OfficeEngine({ codeFloor: team ? 'desenvolvimento' : undefined, ...opts.engineOptions });
  engine.hire(team ? rosterOf(team, isHired) : (opts.roster ?? []));
  const staticHandler = createStaticHandler(opts.staticDir === undefined ? defaultStaticDir() : opts.staticDir);
  const rate = opts.rateLimit ?? RATE_LIMIT;
  const limiter = new FixedWindowLimiter(rate.limit, rate.windowMs);
  const startedAt = Date.now();

  const extraAdapters = new Map<string, ProviderAdapter>();
  for (const a of opts.adapters ?? []) extraAdapters.set(a.id, a);
  const resolveAdapter = (id: string): ProviderAdapter | undefined => {
    const extra = extraAdapters.get(id);
    if (extra) return extra.implemented ? extra : undefined;
    return getAdapter(id);
  };
  const providers = (): ProviderId[] => {
    const set = new Set<ProviderId>(listProviders());
    for (const a of extraAdapters.values()) if (a.implemented) set.add(a.id);
    return [...set];
  };

  let boundPort = requestedPort;

  /* ------------------------------- chat state ------------------------------ */
  const chatEnabled = Boolean(opts.chat) && !allowRemote;
  // A fresh token per run: the page fetches it from GET /api/chat (same-origin only, no CORS).
  const chatToken = crypto.randomBytes(24).toString('hex');
  const chatAdapter = createChatRegistry(opts.chatAdapters);
  const chatLimiter = new FixedWindowLimiter(opts.chatRateLimit ?? 30, 60_000);
  const activeChats = new Map<string, AbortController>();
  const MAX_ACTIVE_CHATS = 3;

  /* ------------------------------ work register ---------------------------- */
  const slotOf = (provider: string, sessionId: string) => `${provider}:${sessionId}`;
  const employees: Employee[] = (team?.employees ?? []).map((e) => ({ ...e, hired: isHired(e.profile) }));
  let logSeq = 0;
  const noteWork = (entry: LogEntry) => {
    const levels = { allowed: 'success', wrote: 'success', denied: 'warning', expired: 'warning', approved: 'success', submitted: 'warning', blocked: 'error', returned: 'warning' } as const;
    // Project changes belong to whoever runs the queue.
    const owner = entry.owner || employees.find((e) => e.kind === 'priority')?.profile || '';
    engine.note(agentKeyOf(owner), `w${entry.ts.toString(36)}-${logSeq++}`, entry.ts, `activity.work.${entry.kind}`, [entry.title, entry.file].filter(Boolean).join(': '), levels[entry.kind as keyof typeof levels] ?? 'info');
  };
  const syncWork = () => {
    const now = Date.now();
    for (const e of employees) engine.setWork(agentKeyOf(e.profile), register && workStatusOf(register.list, e.profile, now));
  };
  const hermes = chatEnabled ? chatAdapter('hermes') : undefined;

  /* ------------------------- emergency stop, free calls --------------------- */
  // An emergency from before a restart speaks while the office is still being put together.
  let opened = false;
  function sendControl(): void {
    const control = opened ? controlState() : undefined;
    if (!control) return;
    showHalt(control.emergency);
    hub.broadcast({ type: 'control', control });
  }
  let shown: string | undefined;
  function showHalt({ active, stopping, unconfirmed }: ControlState['emergency']): void {
    const halt = active ? { stopping: stopping.map(agentKeyOf), unconfirmed: unconfirmed.map(agentKeyOf) } : undefined;
    // The free calls speak through here too, and say nothing about the employees.
    if (shown === (shown = JSON.stringify(halt))) return;
    engine.setHalt(halt);
  }
  const calls = hermes && opts.freeCalls ? new FreeCallsReader({ ...opts.freeCalls, onChange: () => sendControl() }) : undefined;
  const emergency = hermes?.stopAll
    ? new Emergency({
        file: opts.emergencyFile ?? null,
        running: () => hermes.running?.() ?? [],
        stopAll: () => hermes.stopAll!(),
        onChange: () => sendControl(),
      })
    : undefined;
  const controlState = (): ControlState | undefined => emergency && { emergency: emergency.state, calls: calls?.state };
  // The register may hold client data, so it does not exist when the office is open to the network.
  const register: WorkRegisterStore | undefined = employees.length && !allowRemote
    ? new WorkRegisterStore({
        file: opts.registerFile ?? null,
        employees,
        seed: team?.projects,
        readFiles: opts.projectFolder ? folderReader(opts.projectFolder) : undefined,
        warn: (m) => logger.warn(m),
        isHalted: () => emergency?.active ?? false,
        isBusy: (e) => activeChats.has(slotOf('hermes', e.profile)) || activeChats.size >= MAX_ACTIVE_CHATS,
        answer: async (e, id, answer) => (answer === 'deny' || !emergency?.active) && ((await hermes?.respond?.(agentKeyOf(e.profile), id, answer)) ?? false),
        runner: hermes && (async (e, task, prompt, locale, emit, signal) => {
          const agent = engine.getAgent(agentKeyOf(e.profile));
          if (!agent) return;
          // One conversation per employee at a time, shared with the chat.
          const slot = slotOf('hermes', e.profile);
          const ac = new AbortController();
          signal.addEventListener('abort', () => ac.abort(), { once: true });
          activeChats.set(slot, ac);
          try {
            await hermes.send({ agent, message: prompt, history: [], locale, thread: `tarefa-${task.id}` }, emit, ac.signal);
          } finally {
            activeChats.delete(slot);
            calls?.afterWork();
          }
        }),
        onLog: noteWork,
        onChange: () => {
          syncWork();
          if (register) hub.broadcast({ type: 'building', building: register.state() });
        },
      })
    : undefined;
  for (const entry of [...(register?.log ?? [])].reverse()) noteWork(entry);
  syncWork();

  async function handleWork(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'GET') {
      const info: WorkInfo = register ? { enabled: true, token: chatToken } : { enabled: false };
      return sendJson(res, 200, info);
    }
    if (req.method !== 'POST') return sendError(res, 405, 'method_not_allowed', { Allow: 'GET, POST' });
    if (!register) return sendJson(res, 403, { error: 'work_refused', reason: 'disabled' });
    const provided = headerValue(req.headers[CHAT_TOKEN_HEADER]);
    if (!provided) return sendError(res, 401, 'unauthorized');
    if (!tokensEqual(provided, chatToken)) return sendError(res, 403, 'forbidden');
    if (!isJsonContentType(headerValue(req.headers['content-type']))) return sendError(res, 415, 'unsupported_media_type');
    if (!limiter.take()) return sendError(res, 429, 'rate_limited', { 'Retry-After': String(limiter.retryAfterSeconds()) });
    const body = await readBody(req, MAX_BODY_BYTES);
    if (!body.ok) {
      if (body.reason === 'too_large') sendError(res, 413, 'payload_too_large', { Connection: 'close' });
      else res.destroy();
      return;
    }
    let parsed: ReturnType<typeof parseWorkAction>;
    try {
      parsed = parseWorkAction(JSON.parse(body.body.toString('utf8')));
    } catch {
      return sendError(res, 400, 'invalid_json');
    }
    if (!parsed) return sendJson(res, 400, { error: 'work_refused', reason: 'invalid' });
    const reason = await register.apply(parsed.action, parsed.locale);
    if (reason) return sendJson(res, 409, { error: 'work_refused', reason });
    sendJson(res, 200, { ok: true });
  }

  async function handleControl(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!emergency) return sendError(res, 404, 'not_found');
    if (req.method === 'GET') return sendJson(res, 200, controlState());
    if (req.method !== 'POST') return sendError(res, 405, 'method_not_allowed', { Allow: 'GET, POST' });
    const provided = headerValue(req.headers[CHAT_TOKEN_HEADER]);
    if (!provided) return sendError(res, 401, 'unauthorized');
    if (!tokensEqual(provided, chatToken)) return sendError(res, 403, 'forbidden');
    if (!isJsonContentType(headerValue(req.headers['content-type']))) return sendError(res, 415, 'unsupported_media_type');
    // No rate limit here: the stop has to work when everything else is out of hand.
    const body = await readBody(req, MAX_BODY_BYTES);
    if (!body.ok) return void res.destroy();
    let action: unknown;
    try {
      action = (JSON.parse(body.body.toString('utf8')) as { action?: unknown } | null)?.action;
    } catch {
      return sendError(res, 400, 'invalid_json');
    }
    if (!isControlAction(action)) return sendError(res, 400, 'invalid_payload');
    if (action === 'stop') {
      logger.warn('emergency stop: on');
      void emergency.stop();
      register?.emergency();
    } else {
      if (!emergency.release()) return sendError(res, 409, 'not_released');
      hermes?.forget?.();
      logger.warn('emergency stop: off');
    }
    sendJson(res, 200, controlState());
  }

  /* ------------------------------- API routes ------------------------------ */

  async function handleIngest(req: IncomingMessage, res: ServerResponse, providerId: string): Promise<void> {
    if (req.method !== 'POST') {
      sendError(res, 405, 'method_not_allowed', { Allow: 'POST' });
      return;
    }
    if (!limiter.take()) {
      sendError(res, 429, 'rate_limited', { 'Retry-After': String(limiter.retryAfterSeconds()) });
      return;
    }
    const adapter = PROVIDER_SEGMENT.test(providerId) ? resolveAdapter(providerId) : undefined;
    const signed = adapter?.signatureHeader !== undefined && adapter.verifySignature !== undefined;
    const provided = headerValue(req.headers[signed ? adapter.signatureHeader! : TOKEN_HEADER]);
    if (provided === undefined || provided === '' || (signed && !webhookSecret)) {
      sendError(res, 401, 'unauthorized');
      return;
    }
    if (!signed && !tokensEqual(provided, token)) {
      sendError(res, 403, 'forbidden');
      return;
    }
    if (!adapter) {
      sendError(res, 404, 'not_found');
      return;
    }
    if (!isJsonContentType(headerValue(req.headers['content-type']))) {
      sendError(res, 415, 'unsupported_media_type');
      return;
    }
    const body = await readBody(req, adapter.maxBodyBytes ?? MAX_BODY_BYTES);
    if (!body.ok) {
      if (body.reason === 'too_large') sendError(res, 413, 'payload_too_large', { Connection: 'close' });
      else res.destroy();
      return;
    }
    if (signed && !adapter.verifySignature!(body.body, provided, webhookSecret)) {
      sendError(res, 403, 'forbidden');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.body.toString('utf8'));
    } catch {
      sendError(res, 400, 'invalid_json');
      return;
    }
    const receivedAt = Date.now();
    let events: NormalizedEvent[];
    try {
      events = adapter.normalize(parsed, receivedAt);
    } catch {
      logger.warn(`${adapter.id} adapter rejected a payload`);
      sendError(res, 400, 'invalid_payload');
      return;
    }
    if (!Array.isArray(events)) events = [];
    let accepted = 0;
    const kinds: string[] = [];
    for (const ev of events.slice(0, MAX_EVENTS_PER_REQUEST)) {
      try {
        engine.ingest(ev);
        accepted += 1;
        kinds.push(ev.kind);
      } catch {
        logger.warn('engine failed to ingest an event (ignored)');
      }
    }
    logger.debug(`ingest ${adapter.id}: ${accepted} event(s)${kinds.length ? ` [${kinds.join(', ')}]` : ''}`);
    sendJson(res, 202, { accepted });
  }

  function chatInfo(): ChatInfo {
    if (chatEnabled) return { enabled: true, token: chatToken };
    return { enabled: false, reason: allowRemote && opts.chat ? 'remote' : 'disabled' };
  }

  async function handleChat(req: IncomingMessage, res: ServerResponse, agentKey: string, answering: boolean): Promise<void> {
    if (req.method !== 'POST') return sendError(res, 405, 'method_not_allowed', { Allow: 'POST' });
    if (!chatEnabled) return sendError(res, 403, 'chat_disabled');
    const provided = headerValue(req.headers[CHAT_TOKEN_HEADER]);
    if (!provided) return sendError(res, 401, 'unauthorized');
    if (!tokensEqual(provided, chatToken)) return sendError(res, 403, 'forbidden');
    if (!isJsonContentType(headerValue(req.headers['content-type']))) return sendError(res, 415, 'unsupported_media_type');
    if (!answering && !chatLimiter.take()) return sendError(res, 429, 'rate_limited', { 'Retry-After': String(chatLimiter.retryAfterSeconds()) });
    const body = await readBody(req, CHAT_MAX_BODY_BYTES);
    if (!body.ok) {
      if (body.reason === 'too_large') sendError(res, 413, 'payload_too_large', { Connection: 'close' });
      else res.destroy();
      return;
    }
    let parsed: ReturnType<typeof parseChatBody> = null;
    let reply: ReturnType<typeof parseChatAnswer> = null;
    try {
      const json: unknown = JSON.parse(body.body.toString('utf8'));
      if (answering) reply = parseChatAnswer(json);
      else parsed = parseChatBody(json);
    } catch {
      return sendError(res, 400, 'invalid_json');
    }
    if (!parsed && !reply) return sendError(res, 400, 'invalid_payload');
    const agent = engine.snapshot().agents.find((a) => a.key === agentKey);
    if (!agent) return sendError(res, 404, 'unknown_agent');
    if (agent.simulated) return sendError(res, 409, 'simulated_agent');
    const adapter = chatAdapter(agent.provider);
    if (!adapter) return sendError(res, 400, 'unsupported_provider');
    if (emergency?.active && agent.provider === 'hermes' && reply?.answer !== 'deny') return sendError(res, 423, 'emergency');
    if (reply) {
      register?.answering(reply.id, reply.answer);
      const ok = (await adapter.respond?.(agentKey, reply.id, reply.answer)) ?? false;
      if (!ok) register?.notAnswered(reply.id);
      return ok ? sendJson(res, 200, { ok: true }) : sendError(res, 409, 'not_waiting');
    }
    if (!parsed) return;
    // Subagents share their session: one conversation per session at a time.
    const slot = slotOf(agent.provider, agent.sessionId);
    if (activeChats.has(slot) || activeChats.size >= MAX_ACTIVE_CHATS) return sendError(res, 429, 'busy');

    const ac = new AbortController();
    activeChats.set(slot, ac);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.on('close', () => {
      if (!res.writableFinished) ac.abort();
    });
    const record = employees.some((e) => agentKeyOf(e.profile) === agentKey) ? register?.watchChat(agent.sessionId) : undefined;
    const emit = (e: ChatStreamEvent) => {
      record?.(e);
      if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(e)}\n`);
    };
    logger.debug(`chat ${agent.provider}: message for ${agent.shortId}`);
    try {
      await adapter.send({ agent, message: parsed.message, history: parsed.history, locale: parsed.locale }, emit, ac.signal);
    } catch {
      emit({ type: 'error', code: 'agent_failed' });
    } finally {
      activeChats.delete(slot);
      if (agent.provider === 'hermes') calls?.afterWork();
      if (!res.writableEnded) res.end();
    }
  }

  async function handleApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    const origin = headerValue(req.headers.origin);
    if (!isAllowedOrigin(origin, boundPort, { allowRemote, devMode, hostHeader: req.headers.host })) {
      sendError(res, 403, 'forbidden_origin');
      return;
    }
    if (pathname === '/api/health') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(res, 405, 'method_not_allowed', { Allow: 'GET, HEAD' });
      sendJson(res, 200, {
        ok: true,
        name: SERVER_NAME,
        version: SERVER_VERSION,
        protocol: PROTOCOL_VERSION,
        uptimeMs: Date.now() - startedAt,
        agents: engine.size,
        providers: providers(),
      });
      return;
    }
    if (pathname === '/api/state') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(res, 405, 'method_not_allowed', { Allow: 'GET, HEAD' });
      sendJson(res, 200, engine.snapshot());
      return;
    }
    if (pathname === '/api/chat') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(res, 405, 'method_not_allowed', { Allow: 'GET, HEAD' });
      sendJson(res, 200, chatInfo());
      return;
    }
    if (pathname === '/api/work') return handleWork(req, res);
    if (pathname === '/api/control') return handleControl(req, res);
    const chatMatch = /^\/api\/chat\/([^/]+?)(\/respond)?$/.exec(pathname);
    if (chatMatch) {
      let key: string;
      try {
        key = decodeURIComponent(chatMatch[1]);
      } catch {
        return sendError(res, 404, 'not_found');
      }
      if (key.length > 300) return sendError(res, 404, 'not_found');
      return handleChat(req, res, key, chatMatch[2] !== undefined);
    }
    const m = /^\/api\/events\/([^/]+)$/.exec(pathname);
    if (m) {
      let providerId: string;
      try {
        providerId = decodeURIComponent(m[1]);
      } catch {
        return sendError(res, 404, 'not_found');
      }
      return handleIngest(req, res, providerId);
    }
    sendError(res, 404, 'not_found');
  }

  /* ----------------------------- request handler --------------------------- */

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    applySecurityHeaders(res);
    if (!isAllowedHost(req.headers.host, boundPort, hostCheck)) {
      res.setHeader('Connection', 'close');
      sendError(res, 403, 'forbidden_host');
      return;
    }
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    } catch {
      sendError(res, 400, 'bad_request');
      return;
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) return handleApi(req, res, pathname);
    if (pathname === '/ws') {
      res.setHeader('Cache-Control', 'no-store');
      sendJson(res, 426, { error: 'upgrade_required' }, { Upgrade: 'websocket' });
      return;
    }
    return staticHandler.serve(req, res, pathname);
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch(() => {
      logger.error('unexpected error while handling a request');
      if (!res.headersSent) sendError(res, 500, 'internal_error');
      else res.destroy();
    });
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.on('clientError', handleClientError);

  const hub = createWsHub({
    engine,
    serverVersion: SERVER_VERSION,
    providers,
    logger,
    greeting: () => {
      const control = controlState();
      return [...(register ? [{ type: 'building' as const, building: register.state() }] : []), ...(control ? [{ type: 'control' as const, control }] : [])];
    },
  });

  server.on('upgrade', (req: IncomingMessage, socket, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    try {
      if (!isAllowedHost(req.headers.host, boundPort, hostCheck)) return rejectUpgrade(socket, 403, 'Forbidden');
      let pathname: string;
      try {
        pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      } catch {
        return rejectUpgrade(socket, 400, 'Bad Request');
      }
      if (pathname !== '/ws') return rejectUpgrade(socket, 404, 'Not Found');
      // Browsers always send Origin; a missing Origin means a local non-browser client.
      const origin = headerValue(req.headers.origin);
      if (!isAllowedOrigin(origin, boundPort, { allowRemote, devMode, hostHeader: req.headers.host })) {
        logger.debug('rejected a WebSocket connection from a foreign origin');
        return rejectUpgrade(socket, 403, 'Forbidden');
      }
      hub.handleUpgrade(req, socket, head);
    } catch {
      rejectUpgrade(socket, 500, 'Internal Server Error');
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.removeListener('listening', onListening);
      hub.close();
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(requestedPort, host);
  });

  boundPort = (server.address() as AddressInfo).port;
  server.on('error', (err) => logger.error(`server error: ${err.message}`));

  opened = true;
  if (emergency) showHalt(emergency.state);
  calls?.start();
  const ticker = setInterval(() => {
    try {
      engine.tick();
      syncWork();
    } catch {
      logger.warn('engine tick failed (ignored)');
    }
  }, opts.tickMs ?? 1000);
  ticker.unref();

  let closing: Promise<void> | null = null;
  const close = (): Promise<void> => {
    if (closing) return closing;
    closing = new Promise<void>((resolve) => {
      clearInterval(ticker);
      calls?.stop();
      register?.close();
      for (const ac of activeChats.values()) ac.abort();
      hub.close();
      server.close(() => resolve());
      server.closeAllConnections();
    });
    return closing;
  };

  const url = `http://${urlHost(host)}:${boundPort}`;
  return { port: boundPort, host, url, close, engine, chatEnabled };
}

/**
 * Malformed requests get a 400. A connection that never sent a request and timed out (browsers
 * open spare "preconnect" sockets) is closed silently: a 400 written there would be read by the
 * browser as the answer to its next request on that socket and show up as "HTTP ERROR 400".
 */
export function handleClientError(err: NodeJS.ErrnoException, socket: { writable: boolean; end: (data: string) => void; destroy: () => void }): void {
  if (!socket.writable || err.code === 'ERR_HTTP_REQUEST_TIMEOUT' || err.code === 'ECONNRESET') {
    socket.destroy();
    return;
  }
  socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
}
