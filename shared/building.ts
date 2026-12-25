/**
 * HMWEB: the agents' building. Floors, employees, and the work register (projects, tasks,
 * deliveries, reviews and decisions) shared by the local service and the browser.
 * Free of Node.js and DOM APIs, like the rest of shared/.
 */
import type { ChatDenyOnly, ChatFileAsk, ChatPage, ChatStreamEvent } from './chat.ts';

/** From the street up: floor 1 to floor 5. */
export const FLOORS = ['operacao', 'conteudo', 'vendas', 'desenvolvimento', 'comando'] as const;
export type FloorId = (typeof FLOORS)[number];
/** Where a session that is not one of the employees works. */
export const GUEST_FLOOR: FloorId = 'desenvolvimento';
export const isFloor = (v: unknown): v is FloorId => FLOORS.includes(v as FloorId);

/** Text the person reads, in both languages of the office. */
export interface Bilingual {
  'pt-BR': string;
  en: string;
}

/** What a kind of employee delivers. Each kind has its own fields, below. */
export const TASK_KINDS = ['priority', 'build', 'review', 'prospect', 'sale', 'content', 'ops'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const VERDICTS = ['approved', 'approved_with_fixes', 'do_not_publish'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** Fields of a delivery, in reading order. Labels: `work.field.<kind>.<field>` in src/i18n/building.ts. */
export const TASK_FIELDS: Record<TaskKind, readonly string[]> = {
  priority: ['priority', 'next', 'decision'],
  build: ['plan', 'tests', 'result', 'link'],
  review: ['verdict', 'reasons', 'fix'],
  prospect: ['business', 'signal', 'diagnosis', 'message'],
  sale: ['objection', 'reply', 'followup'],
  content: ['idea', 'movement', 'camera', 'light', 'sound', 'reveal', 'closing', 'check'],
  ops: ['checklist', 'backup', 'report'],
};

/** Fields that may stay empty in a delivery: there is not always a link to show. */
export const OPTIONAL_FIELDS: ReadonlySet<string> = new Set(['link', 'fix']);

export interface Employee {
  /** Hermes profile. Agent key: `hermes:<profile>`. */
  profile: string;
  floor: FloorId;
  kind: TaskKind;
  name: Bilingual;
  role: Bilingual;
  mission: Bilingual;
  input: Bilingual;
  delivery: Bilingual;
  limit: Bilingual;
  /** The office holds a Hermes key for this profile, so it can really work. */
  hired: boolean;
}

export interface Project {
  id: string;
  name: string;
  /** Where the project lives (repository, folder). Empty when unknown. */
  location: string;
  /** Empty means "not defined yet": the office never fills it in by itself. */
  next: string;
  decision: string;
  /** Employee profile, or '' when nobody is responsible yet. */
  owner: string;
  /** The product of this round, or the company itself. Comes from the config, never guessed. */
  role?: ProjectRole;
  updatedAt: number;
  /** The latest thing that really happened in it. Absent when nothing did. */
  last?: Pick<LogEntry, 'ts' | 'kind' | 'owner' | 'title'>;
}

export const PROJECT_ROLES = ['main', 'company'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

/**
 *  queued     registered, nobody is on it
 *  working    the employee is running it in Hermes right now
 *  waiting    there is something for the director to approve or answer
 *  blocked    stopped by a failure or by a reason someone wrote down
 *  paused     the director paused it
 *  delivered  approved by the director
 *  cancelled  dropped by the director
 *  passed     step of a chain: finished and handed to the next colleague, not yet approved
 */
export const TASK_STATUSES = ['queued', 'working', 'waiting', 'blocked', 'paused', 'delivered', 'cancelled', 'passed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const isOpen = (s: TaskStatus) => s !== 'delivered' && s !== 'cancelled' && s !== 'passed';

export interface TaskAsk {
  id: string;
  kind: 'approval' | 'question';
  text: string;
  reason?: string;
  options?: string[];
  denyOnly?: ChatDenyOnly;
  file?: ChatFileAsk;
}

/** The question as the screens keep it, from the event of the running turn. */
export const askOf = ({ type: _type, ...ask }: Extract<ChatStreamEvent, { type: 'ask' }>): TaskAsk => ask;

export interface Task {
  id: string;
  kind: TaskKind;
  owner: string;
  projectId: string;
  title: string;
  request: string;
  status: TaskStatus;
  /** The delivery. Only filled by the employee or by the director. */
  fields: Record<string, string>;
  /** Who wrote the delivery. */
  by?: 'agent' | 'director';
  /** Step of a chain. The chain moves it, not the director directly. */
  chainId?: string;
  /** review: the task under review. */
  reviewOf?: string;
  /** Machine reason ("restarted", "offline"...) or free text of why it is blocked. */
  blocked?: string;
  /** What the director asked to change when returning it. */
  note?: string;
  /** Raw answer of the employee when it did not bring every field. */
  draft?: string;
  /** Tokens reported by Hermes for this task. Absent when Hermes reported none. */
  tokens?: number;
  /** The employee is stopped in the middle of the work, waiting for this answer. Never saved. */
  ask?: TaskAsk;
  /** What the employee wrote on disk in the last run. Never saved. */
  written?: { count: number; page?: ChatPage };
  /** Files found on disk after the work. Empty: nothing was written. Absent: the office could not look. */
  proof?: { files: ProofFile[]; at: number };
  createdAt: number;
  updatedAt: number;
}

/** A file as the office found it on disk. */
export interface ProofFile {
  name: string;
  size: number;
}

/**
 *  allowed    the director approved what the employee asked to do
 *  denied     the director denied it
 *  expired    the request closed without an answer
 *  wrote      the employee wrote files under an approval
 */
export type LogKind = 'allowed' | 'denied' | 'expired' | 'wrote' | 'waiting' | 'passed' | 'created' | 'started' | 'submitted' | 'approved' | 'returned' | 'blocked' | 'paused' | 'resumed' | 'cancelled' | 'project';

export interface LogEntry {
  ts: number;
  kind: LogKind;
  /** Employee profile. */
  owner: string;
  /** Task title or project name. */
  title: string;
  projectId?: string;
  /** The file, when the entry is about one. */
  file?: string;
}

/** One request that goes through the team: plan, build, review, and then the director decides. */
export const CHAIN_STAGES = ['plan', 'build', 'review', 'decision'] as const;
export type ChainStage = (typeof CHAIN_STAGES)[number];
export const CHAIN_STATUSES = ['working', 'waiting', 'blocked', 'paused', 'delivered', 'cancelled'] as const;

export const CHAIN_OUTCOMES = ['approved', 'limit', 'doubt', 'unresolved'] as const;

export interface ChainFile extends ProofFile {
  /** Review did not receive all of it. */
  cut?: boolean;
}

/** What happened to one file, as the office compared it. `diff`: "@ line", then "- " and "+ " lines. */
export interface ChainChange {
  name: string;
  /** unknown: touched, but the office could not compare it. */
  kind: 'new' | 'changed' | 'same' | 'unknown';
  added: number;
  removed: number;
  diff?: string;
  cut?: boolean;
}

export const CHECK_CODES = ['secret', 'title', 'lang', 'viewport', 'unclosed', 'dup_id', 'img_alt', 'broken_link', 'broken_anchor'] as const;
export interface ChainCheck {
  file: string;
  code: (typeof CHECK_CODES)[number];
  line?: number;
  detail?: string;
  /** It was already there before this request. */
  old?: boolean;
}

/** Facts found by the office itself after Development. */
export interface ChainReport {
  /** False: there is no copy from before the work. */
  compared: boolean;
  /** The copy is from the middle of the request, because the office was restarted. */
  late?: boolean;
  changes: ChainChange[];
  checks: ChainCheck[];
}

export interface Chain {
  id: string;
  title: string;
  request: string;
  projectId: string;
  locale: 'en' | 'pt-BR';
  stage: ChainStage;
  status: (typeof CHAIN_STATUSES)[number];
  blocked?: string;
  /** Employee who is busy with something else. The chain waits for them. */
  waitingFor?: string;
  /** Latest task of each step. */
  tasks: { plan: string; build?: string; review?: string };
  /** Corrections asked by Review since the director last spoke. */
  fixes: number;
  /** Requests made to the team since the director last spoke. */
  runs: number;
  /** The current step was already asked to complete its answer. */
  retried?: boolean;
  /** What Coordination could not decide alone, and what the director answered. */
  question?: string;
  answer?: string;
  /** Last correction asked, and by whom. */
  note?: string;
  noteBy?: 'review' | 'director';
  verdict?: Verdict;
  /**
   * limit       Review still does not approve and there are no corrections left
   * doubt       Review does not approve, but asks for nothing that Development could change
   * unresolved  Development was asked to correct and changed no file
   */
  outcome?: (typeof CHAIN_OUTCOMES)[number];
  /** Files changed by Development, as found on disk. Absent when the office could not look. */
  files?: ChainFile[];
  report?: ChainReport;
  buildSince?: number;
  createdAt: number;
  updatedAt: number;
}

export interface WorkRegister {
  /** Newest first. */
  chains: Chain[];
  projects: Project[];
  /** Newest first. */
  tasks: Task[];
}

export interface BuildingState extends WorkRegister {
  employees: Employee[];
}

/** GET /api/work. The token is required to change anything. */
export interface WorkInfo {
  enabled: boolean;
  token?: string;
}

export type WorkAction =
  | { type: 'task.create'; owner: string; title: string; request?: string; projectId?: string; reviewOf?: string }
  | { type: 'task.run'; id: string }
  | { type: 'task.fill'; id: string; fields: Record<string, string> }
  | { type: 'task.approve'; id: string }
  | { type: 'task.return'; id: string; note: string }
  | { type: 'task.block'; id: string; note: string }
  | { type: 'task.pause'; id: string }
  | { type: 'task.resume'; id: string }
  | { type: 'task.cancel'; id: string }
  | { type: 'task.answer'; id: string; askId: string; answer: string }
  | { type: 'chain.create'; title: string; request?: string; projectId?: string }
  | { type: 'chain.answer'; id: string; note: string }
  | { type: 'chain.return'; id: string; note: string }
  | { type: 'chain.approve'; id: string }
  | { type: 'chain.pause'; id: string }
  | { type: 'chain.resume'; id: string }
  | { type: 'chain.cancel'; id: string }
  | { type: 'project.create'; name: string }
  | { type: 'project.update'; id: string; location?: string; next?: string; decision?: string; owner?: string }
  | { type: 'project.remove'; id: string };

export type WorkError =
  | 'invalid'
  | 'not_found'
  /** The action does not apply to the task as it is now. */
  | 'wrong_state'
  | 'not_hired'
  | 'busy'
  /** One chain at a time. */
  | 'chain_open'
  | 'disabled'
  | 'save_failed'
  /** The emergency stop is on. */
  | 'emergency'
  | 'network';

export const agentKeyOf = (profile: string) => `hermes:${profile}`;

/** How long an approved delivery keeps its employee marked as "delivered". */
export const DELIVERED_FOR_MS = 60 * 60_000;

export interface WorkStatus {
  state: 'working' | 'waiting' | 'blocked' | 'delivered';
  task: string;
  since: number;
}

/** What the register says about an employee, or undefined when there is nothing to say (idle). */
export function workStatusOf(tasks: readonly Task[], profile: string, now: number): WorkStatus | undefined {
  const mine = tasks.filter((t) => t.owner === profile);
  const last = (s: TaskStatus) => mine.filter((t) => t.status === s).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  for (const state of ['working', 'waiting', 'blocked'] as const) {
    const t = last(state);
    if (t) return { state: t.ask ? 'waiting' : state, task: t.title, since: t.updatedAt };
  }
  const done = last('delivered');
  if (done && now - done.updatedAt < DELIVERED_FOR_MS) return { state: 'delivered', task: done.title, since: done.updatedAt };
  return undefined;
}

/** Last approved delivery and what comes next for an employee. */
export function agendaOf(tasks: readonly Task[], profile: string): { last?: Task; next?: Task } {
  const mine = tasks.filter((t) => t.owner === profile).sort((a, b) => b.updatedAt - a.updatedAt);
  const order: TaskStatus[] = ['waiting', 'working', 'blocked', 'queued', 'paused'];
  return {
    last: mine.find((t) => t.status === 'delivered'),
    next: order.map((s) => mine.filter((t) => t.status === s).at(-1)).find(Boolean),
  };
}

/** Only a complete delivery can go to the director. */
export function missingFields(kind: TaskKind, fields: Record<string, string>): string[] {
  return TASK_FIELDS[kind].filter((f) => !OPTIONAL_FIELDS.has(f) && !fields[f]?.trim());
}
