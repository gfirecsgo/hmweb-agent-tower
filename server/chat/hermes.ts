/**
 * HMWEB: talk to a Hermes employee through the gateway's Runs API.
 *
 *   POST {base}/p/<profile>/v1/runs               start a turn in the employee's office session
 *   GET  {base}/p/<profile>/v1/runs/<id>/events   follow it (SSE)
 *   POST {base}/p/<profile>/v1/runs/<id>/approval | clarify | stop
 *
 * Unlike the Claude Code side chat this is the REAL agent: it can use its tools. So the office only
 * offers "once" or "deny" for approvals, and closing the conversation stops the turn.
 *
 * Keys never reach the browser: one per profile, in $HERMES_API_KEY_<PROFILE> (CEO, DEVELOPMENT...).
 */
import fs from 'node:fs';
import path from 'node:path';
import { visible, type ChatDenyOnly, type ChatErrorCode, type ChatStreamEvent } from '../../shared/chat.ts';
import { PROFILE_RE } from '../employees.ts';
import { parseFileAsk, readPage } from './file-ask.ts';
import type { AgentChatAdapter } from './types.ts';

const DEFAULT_URL = 'http://127.0.0.1:8642';
const MAX_REPLY_CHARS = 20_000;
const MAX_TURN_MS = 30 * 60_000;
/** Hermes sends a keepalive every 10 s: silence for this long means the connection is dead. */
const SILENCE_MS = 45_000;
const REQUEST_MS = 20_000;
/** A command is never cut silently: above this it can only be denied here. */
const MAX_COMMAND_CHARS = 20_000;
/** A longer choice is left out: sending back a cut one would answer something else. */
const MAX_OPTION_CHARS = 1000;
/** File times can be a little behind the clock. */
const CLOCK_SLACK_MS = 100;
/** How long an emergency stop waits for Hermes to say that the turn is over. */
const CONFIRM_MS = 20_000;
const CONFIRM_EVERY_MS = 400;
const OVER = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
const RUN_ID_RE = /^[\w-]{1,128}$/;

export interface HermesChatOptions {
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  maxTurnMs?: number;
  silenceMs?: number;
  confirmMs?: number;
  /** Turns in progress are noted here, so that an emergency stop also finds the ones from before a restart. */
  runsFile?: string;
}

/** A turn that may be going on in Hermes. No `id` while it is being created. */
interface LiveRun {
  profile: string;
  id?: string;
}

const keyName = (profile: string) => `HERMES_API_KEY_${profile.toUpperCase().replace(/-/g, '_')}`;

/** Employees the office can reach: the ones it has a key for. */
export const hermesHired = (profile: string, env: NodeJS.ProcessEnv = process.env): boolean => !!env[keyName(profile)]?.trim();

/** True when at least one employee has a key, i.e. the operator turned the conversation on. */
export function hermesChatConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Object.keys(env).some((k) => /^HERMES_API_KEY_[A-Z0-9_]+$/.test(k) && !!env[k]?.trim());
}

/** Total tokens of a finished run, or undefined when Hermes did not report any. */
function tokensOf(usage: unknown): number | undefined {
  const u = (usage && typeof usage === 'object' ? usage : {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  return n(u.total_tokens) || n(u.input_tokens) + n(u.output_tokens) || undefined;
}

/** Hermes passes on the text of the provider's error. */
function whyFailed(error: unknown): ChatErrorCode {
  const s = str(error, 4000);
  if (/free-models-per-day|per[- ]day|daily limit/i.test(s)) return 'daily_limit';
  return /\b429\b|rate.?limit/i.test(s) ? 'rate_limited' : 'agent_failed';
}

/** Turns noted before a restart of the office. */
function readRuns(file: string | undefined): LiveRun[] {
  if (!file) return [];
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8')) as LiveRun[];
    return list.filter((r) => PROFILE_RE.test(r.profile) && typeof r.id === 'string' && RUN_ID_RE.test(r.id)).map((r) => ({ profile: r.profile, id: r.id }));
  } catch {
    return [];
  }
}

interface PendingAsk {
  id: string;
  kind: 'approval' | 'question';
  generation: unknown;
  denyOnly?: ChatDenyOnly;
  runUrl: string;
  headers: Record<string, string>;
  /** Called just before the yes is sent: the write can be over before Hermes answers the request. */
  onApproved?: () => void;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
/** Like str(), but the reader can tell that something is missing. */
const cut = (v: unknown, max: number) => (typeof v === 'string' && v.length > max ? `${v.slice(0, max)}… [cortado]` : str(v, max));

/** The key travels in every request, so plain http is only accepted inside this machine. */
function apiBase(raw: string | undefined): string {
  const base = (raw?.trim() || DEFAULT_URL).replace(/\/+$/, '');
  const url = URL.canParse(base) ? new URL(base) : undefined;
  const local = url && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url?.protocol !== 'https:' && !(url?.protocol === 'http:' && local)) {
    throw new Error('HERMES_API_URL precisa ser https, ou http em 127.0.0.1: a chave do Hermes não pode viajar sem criptografia.');
  }
  return base;
}

export function createHermesChat(opts: HermesChatOptions = {}): AgentChatAdapter {
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const base = apiBase(env.HERMES_API_URL);
  /** Agent key -> what it is waiting for the person to answer. */
  const asks = new Map<string, PendingAsk>();

  const post = (url: string, headers: Record<string, string>, body: unknown) =>
    fetchFn(url, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_MS),
    });

  const live = new Set<LiveRun>(readRuns(opts.runsFile));
  const note = () => {
    if (!opts.runsFile) return;
    try {
      fs.mkdirSync(path.dirname(opts.runsFile), { recursive: true });
      fs.writeFileSync(opts.runsFile, JSON.stringify([...live].filter((r) => r.id)), { mode: 0o600 });
    } catch {
      // Only costs finding these turns after a restart of the office.
    }
  };

  /** True once Hermes itself says that the turn is over. */
  const confirmStop = async (run: LiveRun): Promise<boolean> => {
    const until = Date.now() + (opts.confirmMs ?? CONFIRM_MS);
    const secret = env[keyName(run.profile)]?.trim();
    const headers = { authorization: `Bearer ${secret}` };
    let told = false;
    while (live.has(run)) {
      if (run.id && secret) {
        const url = `${base}/p/${run.profile}/v1/runs/${run.id}`;
        try {
          const res = await fetchFn(url, { headers, redirect: 'error', signal: AbortSignal.timeout(REQUEST_MS) });
          // 404: this Hermes does not have the turn (any more).
          if (res.status === 404 || (res.ok && OVER.has(String(((await res.json()) as { status?: unknown }).status)))) {
            live.delete(run);
            break;
          }
          if (!told) told = (await post(`${url}/stop`, headers, {})).ok;
        } catch {
          // Hermes may be coming back: keep asking until the time is over.
        }
      }
      if (Date.now() >= until) return false;
      await new Promise((r) => setTimeout(r, CONFIRM_EVERY_MS));
    }
    return true;
  };

  return {
    id: 'hermes',
    displayName: 'Hermes Agent',
    implemented: true,

    async send({ agent, message, thread }, emit, signal) {
      const profile = agent.sessionId;
      // A delegated helper has no session of its own to talk to.
      if (!PROFILE_RE.test(profile) || agent.kind !== 'main') return emit({ type: 'error', code: 'unsupported_provider' });
      const secret = env[keyName(profile)]?.trim();
      if (!secret) return emit({ type: 'error', code: 'not_configured' });
      if (signal.aborted) return emit({ type: 'error', code: 'aborted' });

      const headers = { authorization: `Bearer ${secret}` };
      const run: LiveRun = { profile };
      live.add(run);
      const runs = `${base}/p/${profile}/v1/runs`;
      let runUrl = '';
      try {
        const res = await post(runs, headers, { input: message, session_id: thread ? `${thread}-${profile}` : `escritorio-${profile}` });
        if (!res.ok) {
          const code = res.status === 401 || res.status === 403 || res.status === 404 ? 'not_configured' : res.status === 429 ? 'busy' : 'agent_failed';
          live.delete(run);
          return emit({ type: 'error', code });
        }
        const id = ((await res.json()) as { run_id?: unknown }).run_id;
        if (typeof id !== 'string' || !RUN_ID_RE.test(id)) {
          live.delete(run);
          return emit({ type: 'error', code: 'agent_failed' });
        }
        run.id = id;
        note();
        runUrl = `${runs}/${id}`;
      } catch {
        live.delete(run);
        return emit({ type: 'error', code: 'offline' });
      }

      const stop = () => post(`${runUrl}/stop`, headers, {}).then(() => undefined, () => undefined);
      const local = new AbortController();
      let why: 'aborted' | 'timeout' | 'offline' = 'offline';
      const hangUp = (reason: typeof why) => {
        why = reason;
        local.abort();
      };
      const onAbort = () => hangUp('aborted');
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) onAbort();
      const maxTimer = setTimeout(() => hangUp('timeout'), opts.maxTurnMs ?? MAX_TURN_MS);
      let silence: NodeJS.Timeout | undefined;
      const alive = () => {
        clearTimeout(silence);
        silence = setTimeout(() => hangUp('offline'), opts.silenceMs ?? SILENCE_MS);
      };

      let reply = '';
      let end: ChatStreamEvent | undefined;
      let approved: { root: string; at: number } | undefined;
      let written = 0;
      const closeAsk = () => {
        const ask = asks.get(agent.key);
        if (ask && asks.delete(agent.key)) emit({ type: 'ask.closed', id: ask.id });
      };
      const openAsk = (e: Record<string, unknown>, kind: PendingAsk['kind']) => {
        const id = str(e.prompt_id, 128);
        if (!id) return;
        closeAsk();
        const approval = kind === 'approval';
        const command = approval && typeof e.command === 'string' ? visible(e.command) : '';
        const write = approval ? parseFileAsk(e.command, e.description) : null;
        const denyOnly: ChatDenyOnly | undefined = !approval ? undefined : write ? write.denyOnly : !command.trim() ? 'empty' : command.length > MAX_COMMAND_CHARS ? 'too_long' : undefined;
        const root = write?.file?.root;
        asks.set(agent.key, { id, kind, generation: e.execution_generation, denyOnly, runUrl, headers, onApproved: root === undefined ? undefined : () => (approved ??= { root, at: Date.now() - CLOCK_SLACK_MS }) });
        const text = approval ? cut(command, MAX_COMMAND_CHARS) : cut(e.question, 4000);
        const options = Array.isArray(e.choices) ? e.choices.filter((c): c is string => typeof c === 'string' && c.length <= MAX_OPTION_CHARS).slice(0, 8) : [];
        const reason = write ? undefined : cut(e.description, 2000) || undefined;
        emit({ type: 'ask', id, kind, text, reason, options: approval ? undefined : options, denyOnly, ...(write?.file && { file: write.file }) });
      };
      const onEvent = (e: Record<string, unknown>) => {
        switch (e.event) {
          case 'message.delta': {
            const text = str(e.delta, MAX_REPLY_CHARS - reply.length);
            reply += text;
            if (text) emit({ type: 'delta', text });
            break;
          }
          case 'approval.request':
            openAsk(e, 'approval');
            break;
          case 'clarify.request':
            openAsk(e, 'question');
            break;
          case 'approval.responded':
          case 'clarify.responded':
          case 'tool.started':
            closeAsk();
            break;
          case 'tool.completed':
            if (approved && e.error !== true && (e.tool === 'write_file' || e.tool === 'patch')) written++;
            closeAsk();
            break;
          case 'run.completed':
            end = { type: 'done', text: str(e.output, MAX_REPLY_CHARS) || reply, tokens: tokensOf(e.usage) };
            break;
          case 'run.failed':
            end = { type: 'error', code: whyFailed(e.error) };
            break;
          case 'run.cancelled':
          case 'run.interrupted':
            end = { type: 'error', code: 'aborted' };
            break;
        }
      };

      try {
        emit({ type: 'start' });
        alive();
        const res = await fetchFn(`${runUrl}/events`, { headers, redirect: 'error', signal: local.signal });
        if (!res.ok || !res.body) throw new Error('no event stream');
        const decoder = new TextDecoder();
        let buffer = '';
        for await (const chunk of res.body) {
          alive();
          buffer += decoder.decode(chunk as Uint8Array, { stream: true });
          let nl: number;
          while (!end && (nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trimEnd();
            buffer = buffer.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            try {
              onEvent(JSON.parse(line.slice(5)) as Record<string, unknown>);
            } catch {
              // ignore a malformed line
            }
          }
          if (end) break;
        }
      } catch {
        // aborted, timed out or disconnected: `why` says which
      } finally {
        clearTimeout(maxTimer);
        clearTimeout(silence);
        signal.removeEventListener('abort', onAbort);
      }
      closeAsk();
      // Nobody is watching any more: never leave the employee working unattended because of a lost chat.
      if (!end) await stop();
      else {
        live.delete(run);
        note();
      }
      if (approved && written) emit({ type: 'written', count: written, page: await readPage(approved.root, approved.at) });
      emit(end ?? { type: 'error', code: why });
    },

    running: () => [...live].map((r) => r.profile),

    async stopAll() {
      const left = await Promise.all([...live].map(async (r) => ((await confirmStop(r)) ? undefined : r.profile)));
      note();
      return left.filter((p) => p !== undefined);
    },

    forget() {
      live.clear();
      note();
    },

    async respond(agentKey, id, answer) {
      const ask = asks.get(agentKey);
      if (!ask || ask.id !== id) return false;
      const identity = { request_id: ask.id, execution_generation: ask.generation };
      let res: Response;
      try {
        if (ask.kind === 'approval') {
          if (answer !== 'deny' && (answer !== 'once' || ask.denyOnly)) return false;
          if (answer === 'once') ask.onApproved?.();
          res = await post(`${ask.runUrl}/approval`, ask.headers, { ...identity, choice: answer });
        } else {
          res = await post(`${ask.runUrl}/clarify`, ask.headers, { ...identity, answer });
        }
      } catch {
        return false;
      }
      return res.ok;
    },
  };
}
