/**
 * Agent chat ("E para conversar") — contract shared by the local service and the browser.
 *
 *   GET  /api/chat           → ChatInfo (is chat on? + the per-run chat token)
 *   POST /api/chat/:agentKey → body ChatRequestBody, header CHAT_TOKEN_HEADER;
 *                              response: NDJSON stream of ChatStreamEvent (one JSON per line)
 *
 * The reply comes from a temporary, read-only copy of the agent's session (Claude Code:
 * `claude -p --resume <session> --fork-session --no-session-persistence`): it remembers the
 * agent's work, but nothing said here reaches the agent running in the terminal.
 * Off by default; enable with `"chat": true` in ~/.agent-office-3d/config.json.
 */

export const CHAT_TOKEN_HEADER = 'x-agent-office-chat';
export const CHAT_MAX_MESSAGE = 2000;
export const CHAT_MAX_HISTORY = 8;
export const CHAT_MAX_BODY_BYTES = 40 * 1024;

export type ChatRole = 'user' | 'agent';

export interface ChatTurn {
  role: ChatRole;
  text: string;
}

export interface ChatRequestBody {
  message: string;
  /** Earlier turns of this side chat (oldest first), so the fork keeps the conversation. */
  history?: ChatTurn[];
  locale?: 'en' | 'pt-BR';
}

export interface ChatInfo {
  enabled: boolean;
  /** Present only when enabled. Random per service run; required by POST /api/chat/:key. */
  token?: string;
  /** Why chat is off: 'disabled' (config) or 'remote' (--allow-remote never allows chat). */
  reason?: 'disabled' | 'remote';
}

export type ChatErrorCode =
  | 'disabled'
  | 'unknown_agent'
  | 'simulated_agent'
  | 'unsupported_provider'
  | 'no_project'
  | 'busy'
  | 'cli_not_found'
  | 'timeout'
  | 'agent_failed'
  /** The free calls of the day are over. */
  | 'daily_limit'
  /** The model is overloaded for the moment. */
  | 'rate_limited'
  /** The provider has no key or address for this agent. */
  | 'not_configured'
  /** The provider could not be reached, or the connection dropped. */
  | 'offline'
  /** The emergency stop is on. */
  | 'emergency'
  | 'aborted';

/** Why a command cannot be approved here: the person would not be seeing all of it. */
export type ChatDenyOnly = 'empty' | 'too_long' | 'unreadable';

/** HMWEB: a file the agent wants to write. Approving it covers the task in progress, only inside `root`. */
export interface ChatFileAsk {
  path: string;
  name: string;
  /** The only folder this approval opens. */
  root: string;
  rootName: string;
  /** new: the file does not exist yet. replace: its whole content is lost. edit: part of it changes. */
  action: 'new' | 'replace' | 'edit';
  /** It is an HTML page. */
  page: boolean;
  /** Bytes on disk now. Absent when the file does not exist or could not be read. */
  before?: number;
  /** Bytes after writing. Absent when an edit could not be worked out beforehand. */
  size?: number;
  lines?: { added: number; removed: number };
  /** The whole file after writing. */
  content?: string;
  /** edit: the text taken out and the one put in its place. */
  from?: string;
  to?: string;
  all?: boolean;
  /** Hermes hid part of the content (it looked like a key), so this is not exactly what will be written. */
  hidden?: boolean;
}

/** HMWEB: a page read back from disk after the agent wrote it. */
export interface ChatPage {
  name: string;
  content: string;
}

/** Invisible and direction-changing characters could make a text read as another one: show them as codes. */
export function visible(s: string): string {
  return s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === '\n' || c === '\t' ? c : `\\u{${c.codePointAt(0)!.toString(16)}}`));
}

export type ChatStreamEvent =
  | { type: 'start' }
  | { type: 'delta'; text: string }
  /** `tokens` only when the provider reported them. */
  | { type: 'done'; text: string; tokens?: number }
  /**
   * The agent stopped and needs the person: approve a command, or answer a question.
   * Answer with POST /api/chat/:agentKey/respond { id, answer } (approval: 'once' | 'deny').
   */
  | { type: 'ask'; id: string; kind: 'approval' | 'question'; text: string; reason?: string; options?: string[]; denyOnly?: ChatDenyOnly; file?: ChatFileAsk }
  | { type: 'ask.closed'; id: string }
  /** Files written under an approval in this turn, and the page to judge when one of them is HTML. */
  | { type: 'written'; count: number; page?: ChatPage }
  | { type: 'error'; code: ChatErrorCode };

/** Validate and normalize a request body. Returns null when invalid. */
export function parseChatBody(raw: unknown): { message: string; history: ChatTurn[]; locale: 'en' | 'pt-BR' } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.message !== 'string') return null;
  const message = cleanText(r.message, CHAT_MAX_MESSAGE);
  if (!message) return null;
  const history: ChatTurn[] = [];
  if (r.history !== undefined) {
    if (!Array.isArray(r.history)) return null;
    for (const h of r.history.slice(-CHAT_MAX_HISTORY)) {
      if (!h || typeof h !== 'object') return null;
      const t = h as Record<string, unknown>;
      if ((t.role !== 'user' && t.role !== 'agent') || typeof t.text !== 'string') return null;
      const text = cleanText(t.text, CHAT_MAX_MESSAGE);
      if (text) history.push({ role: t.role, text });
    }
  }
  const locale = r.locale === 'pt-BR' ? 'pt-BR' : 'en';
  return { message, history, locale };
}

/** Validate the body of POST /api/chat/:agentKey/respond. */
export function parseChatAnswer(raw: unknown): { id: string; answer: string } | null {
  const r = raw as { id?: unknown; answer?: unknown } | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.answer !== 'string') return null;
  const answer = cleanText(r.answer, CHAT_MAX_MESSAGE);
  return r.id && r.id.length <= 128 && answer ? { id: r.id, answer } : null;
}

/** Strip control / bidi characters (keep newlines and tabs) and cap the length. */
export function cleanText(s: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const out = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, '').trim();
  return out.length > max ? out.slice(0, max) : out;
}
