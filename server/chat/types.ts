/**
 * Agent chat adapters: how a message typed in the office reaches an agent and how its reply
 * streams back. One adapter per provider (Claude Code today; Codex / Antigravity / … later).
 * See docs/agent-chat.md.
 */
import type { ChatErrorCode, ChatStreamEvent, ChatTurn } from '../../shared/chat.ts';
import type { AgentSnapshot } from '../../shared/protocol.ts';

export interface ChatRequest {
  agent: AgentSnapshot;
  message: string;
  history: ChatTurn[];
  locale: 'en' | 'pt-BR';
  /** Separate conversation of the same agent, e.g. one per task. Default: its office conversation. */
  thread?: string;
}

export interface AgentChatAdapter {
  /** Provider id this adapter talks to (matches AgentSnapshot.provider when implemented). */
  id: string;
  displayName: string;
  /** false = listed as "coming soon", never used. */
  implemented: boolean;
  /**
   * Send one message and stream the reply through `emit`. Must never throw: failures are
   * reported as `{ type: 'error', code }`. Must stop (and kill any process) when `signal` aborts.
   */
  send(req: ChatRequest, emit: (e: ChatStreamEvent) => void, signal: AbortSignal): Promise<void>;
  /** Answer a pending `ask` of this agent. False when it is no longer waiting for that id. */
  respond?(agentKey: string, id: string, answer: string): Promise<boolean>;
  /** Profiles with a turn in progress, also from before a restart of the office. */
  running?(): string[];
  /** Emergency: stop every turn. Resolves with the profiles whose stop was not confirmed. */
  stopAll?(): Promise<string[]>;
  /** The person lifted the emergency: turns that were never confirmed are no longer followed. */
  forget?(): void;
}

export type { ChatErrorCode };
