/**
 * HMWEB: the work register. Projects, tasks, deliveries and decisions, saved in one JSON file
 * outside the package folder (~/.agent-office-3d/registro.json), so updating the office never
 * erases them. Every status comes from something that really happened: a run in Hermes, or a
 * click by the director. Nothing here publishes or sends anything.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  askOf,
  PROJECT_ROLES,
  TASK_FIELDS,
  TASK_KINDS,
  TASK_STATUSES,
  VERDICTS,
  isOpen,
  missingFields,
  type BuildingState,
  type Chain,
  type Employee,
  type LogEntry,
  type LogKind,
  type Project,
  type Task,
  type TaskAsk,
  type WorkAction,
  type WorkError,
} from '../../shared/building.ts';
import { cleanText } from '../../shared/chat.ts';
import type { ChatStreamEvent } from '../../shared/chat.ts';
import type { ProjectSeed } from '../employees.ts';
import { ChainRunner, type ChainOptions, type StepEnd } from './chain.ts';
import { buildPrompt, parseDelivery } from './prompt.ts';
import { redact } from './redact.ts';

const MAX = { title: 120, text: 4000, field: 6000, name: 60, line: 300, proof: 40, projects: 50, tasks: 500, log: 200 } as const;
const PAGES_KEPT = 3;

export { redact };

const text = (v: unknown, max: number) => (typeof v === 'string' ? redact(cleanText(v, max)) : '');
const newId = () => crypto.randomBytes(8).toString('hex');

export type TaskRunner = (
  employee: Employee,
  task: Task,
  prompt: string,
  locale: 'en' | 'pt-BR',
  emit: (e: ChatStreamEvent) => void,
  signal: AbortSignal,
) => Promise<void>;

export interface RegisterOptions extends ChainOptions {
  /** null keeps everything in memory (tests). */
  file: string | null;
  employees: readonly Employee[];
  /** Projects listed the first time, when there is no file yet. */
  seed?: readonly ProjectSeed[];
  /** Runs a task with the real employee. Resolves false-y errors through `emit`. */
  runner?: TaskRunner;
  /** True while the employee is in a conversation or another task. */
  isBusy?: (employee: Employee) => boolean;
  answer?: (employee: Employee, askId: string, answer: string) => Promise<boolean>;
  onChange?: () => void;
  onLog?: (entry: LogEntry) => void;
  now?: () => number;
  warn?: (message: string) => void;
}

type About = Pick<LogEntry, 'owner' | 'title' | 'projectId' | 'file'>;

interface Saved {
  version: 1;
  projects: Project[];
  tasks: Task[];
  /** Absent in files saved before chains existed. */
  chains?: Chain[];
  log: LogEntry[];
  /** The main and the company projects of the config were already offered to this file. */
  roles?: true;
}

export class WorkRegisterStore {
  private projects: Project[] = [];
  private tasks: Task[] = [];
  readonly log: LogEntry[] = [];
  private readonly running = new Map<string, AbortController>();
  private readonly now: () => number;
  private readonly chains: ChainRunner;
  /** Approvals the director answered, by request id. */
  private readonly answered = new Map<string, string>();
  /** The file each employee last asked to write, by profile. */
  private readonly asked = new Map<string, string>();
  /** Task id -> why its last approval did not happen. */
  private readonly refused = new Map<string, StepEnd['refused']>();

  constructor(private readonly opts: RegisterOptions) {
    this.now = opts.now ?? Date.now;
    this.chains = new ChainRunner(
      {
        employees: opts.employees,
        now: this.now,
        task: (id) => this.tasks.find((t) => t.id === id),
        addTask: (owner, over) => this.addTask(owner, over),
        projectName: (id) => this.projects.find((p) => p.id === id)?.name,
        run: (t, locale, prompt) => this.run(t, locale, prompt),
        stop: (t) => this.stop(t),
        commit: (kind, about, undo) => this.commit(kind, about, undo),
        text,
      },
      opts,
    );
    this.load();
  }

  state(): BuildingState {
    return structuredClone({ employees: [...this.opts.employees], projects: this.projects, tasks: this.tasks, chains: this.chains.list });
  }

  /** Read-only view for status calculations. */
  get list(): readonly Task[] {
    return this.tasks;
  }

  /** An approval about to be sent to Hermes, which may close the request before it answers us. */
  answering(askId: string, answer: string): void {
    this.answered.set(askId, answer);
  }

  /** The approval did not reach Hermes. */
  notAnswered(askId: string): void {
    this.answered.delete(askId);
  }

  /** Puts on record the approvals and writes of a conversation, which has no task. */
  watchChat(profile: string): (ev: ChatStreamEvent) => void {
    let ask: TaskAsk | undefined;
    return (ev) => {
      if (ev.type === 'ask') ask = askOf(ev);
      else if (ev.type === 'ask.closed' && ask) {
        this.closed(ask, { owner: profile, title: ask.file ? '' : text(ask.text, MAX.title) });
        ask = undefined;
      } else if (ev.type === 'written') this.commit('wrote', { owner: profile, title: '', file: ev.page?.name ?? this.asked.get(profile) });
    };
  }

  /** The emergency stop was pressed. */
  emergency(): void {
    this.chains.emergency();
  }

  close(): void {
    this.chains.close();
    const all = [...this.running.values()];
    this.running.clear(); // the file keeps "working"; the next start turns it into "restarted"
    for (const ac of all) ac.abort();
  }

  async apply(a: WorkAction, locale: 'en' | 'pt-BR'): Promise<WorkError | null> {
    if (a.type.startsWith('project.')) return this.applyProject(a);
    if (isChainAction(a)) return this.chains.apply(a, locale);
    if (a.type === 'task.create') return this.create(a);
    const t = 'id' in a ? this.tasks.find((x) => x.id === a.id) : undefined;
    if (!t) return 'not_found';
    if (t.chainId && a.type !== 'task.answer') return 'wrong_state';
    const go = (status: Task['status'], kind: LogKind, patch: Partial<Task> = {}) => {
      const before = { ...t };
      Object.assign(t, { blocked: undefined, ask: undefined }, patch, { status, updatedAt: this.now() });
      return this.commit(kind, t, () => Object.assign(t, before));
    };
    switch (a.type) {
      case 'task.run':
        return this.run(t, locale);
      case 'task.answer': {
        const e = this.employee(t.owner);
        if (!t.ask || t.ask.id !== a.askId || !e) return 'wrong_state';
        this.answering(a.askId, a.answer);
        if (await this.opts.answer?.(e, a.askId, a.answer)) return null;
        this.notAnswered(a.askId);
        return 'wrong_state';
      }
      case 'task.fill': {
        if (t.status === 'working' || !isOpen(t.status)) return 'wrong_state';
        const fields = pickFields(t.kind, a.fields);
        if (missingFields(t.kind, fields).length) return 'invalid';
        return go('waiting', 'submitted', { fields, by: 'director', draft: undefined });
      }
      case 'task.approve':
        if (t.status !== 'waiting') return 'wrong_state';
        return go('delivered', 'approved', { note: undefined });
      case 'task.return': {
        const note = text(a.note, MAX.text);
        if (t.status !== 'waiting') return 'wrong_state';
        return note ? go('queued', 'returned', { note }) : 'invalid';
      }
      case 'task.block': {
        const blocked = text(a.note, MAX.line);
        if (t.status !== 'queued' && t.status !== 'paused') return 'wrong_state';
        return blocked ? go('blocked', 'blocked', { blocked }) : 'invalid';
      }
      case 'task.pause':
        if (!isOpen(t.status) || t.status === 'paused') return 'wrong_state';
        this.stop(t);
        return go('paused', 'paused');
      case 'task.resume':
        // A delivery that was waiting for a decision goes back to waiting for it.
        if (t.status !== 'paused' && t.status !== 'blocked') return 'wrong_state';
        return go(t.by && !missingFields(t.kind, t.fields).length && !t.note ? 'waiting' : 'queued', 'resumed');
      case 'task.cancel':
        if (!isOpen(t.status)) return 'wrong_state';
        this.stop(t);
        return go('cancelled', 'cancelled');
    }
    return 'invalid';
  }

  /* ------------------------------------------------------------------------ */

  private employee(profile: string): Employee | undefined {
    return this.opts.employees.find((e) => e.profile === profile);
  }

  private stop(t: Task): void {
    this.running.get(t.id)?.abort();
    this.running.delete(t.id);
  }

  private create(a: Extract<WorkAction, { type: 'task.create' }>): WorkError | null {
    const owner = this.employee(a.owner);
    const title = text(a.title, MAX.title).replace(/\s+/g, ' ');
    if (!owner || !title) return 'invalid';
    if (a.projectId && !this.projects.some((p) => p.id === a.projectId)) return 'not_found';
    if (a.reviewOf) {
      const target = this.tasks.find((t) => t.id === a.reviewOf);
      if (!target) return 'not_found';
      if (owner.kind !== 'review' || missingFields(target.kind, target.fields).length) return 'invalid';
    }
    const before = this.tasks;
    const t = this.addTask(owner, { title, request: text(a.request, MAX.text), projectId: a.projectId ?? '', reviewOf: a.reviewOf || undefined });
    return this.commit('created', t, () => (this.tasks = before));
  }

  private addTask(owner: Employee, over: Pick<Task, 'title' | 'request' | 'projectId' | 'chainId' | 'reviewOf'>): Task {
    const ts = this.now();
    const task: Task = { id: newId(), kind: owner.kind, owner: owner.profile, status: 'queued', fields: {}, ...over, createdAt: ts, updatedAt: ts };
    this.tasks = [task, ...this.tasks];
    // Only closed tasks are ever dropped, oldest first. Steps of an open chain are still needed.
    const inUse = new Set(this.chains.list.filter((c) => isOpen(c.status)).map((c) => c.id));
    for (let i = this.tasks.length - 1; i > 0 && this.tasks.length > MAX.tasks; i--) {
      const t = this.tasks[i];
      if (!isOpen(t.status) && !(t.chainId && inUse.has(t.chainId))) this.tasks.splice(i, 1);
    }
    return task;
  }

  private applyProject(a: WorkAction): WorkError | null {
    const before = structuredClone(this.projects);
    const undo = () => (this.projects = before);
    const ts = this.now();
    if (a.type === 'project.create') {
      const name = text(a.name, MAX.name);
      if (!name || this.projects.length >= MAX.projects) return 'invalid';
      this.projects.push({ id: newId(), name, location: '', next: '', decision: '', owner: '', updatedAt: ts });
      return this.commit('project', { owner: '', title: name, projectId: this.projects.at(-1)!.id }, undo);
    }
    if (a.type !== 'project.update' && a.type !== 'project.remove') return 'invalid';
    const p = this.projects.find((x) => x.id === a.id);
    if (!p) return 'not_found';
    if (a.type === 'project.remove') {
      if ([...this.tasks, ...this.chains.list].some((t) => t.projectId === p.id && isOpen(t.status))) return 'wrong_state';
      this.projects = this.projects.filter((x) => x !== p);
    } else {
      if (a.owner && !this.employee(a.owner)) return 'invalid';
      if (a.owner !== undefined) p.owner = a.owner;
      for (const k of ['location', 'next', 'decision'] as const) if (a[k] !== undefined) p[k] = text(a[k], MAX.line);
      p.updatedAt = ts;
    }
    return this.commit('project', { owner: '', title: p.name, projectId: p.id }, undo);
  }

  private run(t: Task, locale: 'en' | 'pt-BR', chainPrompt?: string): WorkError | null {
    const e = this.employee(t.owner);
    if (!e || (t.status !== 'queued' && t.status !== 'blocked')) return 'wrong_state';
    if (!e.hired || !this.opts.runner) return 'not_hired';
    if (this.opts.isHalted?.()) return 'emergency';
    if (this.opts.isBusy?.(e)) return 'busy';
    const project = this.projects.find((p) => p.id === t.projectId);
    const reviewed = t.reviewOf ? this.tasks.find((x) => x.id === t.reviewOf) : undefined;
    const prompt = chainPrompt ?? buildPrompt(t, project, reviewed, locale);
    const before = { ...t };
    Object.assign(t, { status: 'working', blocked: undefined, draft: undefined, written: undefined, updatedAt: this.now() });
    const failed = this.commit('started', t, () => Object.assign(t, before));
    if (failed) return failed;

    this.refused.delete(t.id);
    const ac = new AbortController();
    this.running.set(t.id, ac);
    const alive = () => this.running.get(t.id) === ac;
    const since = this.now();
    let wrote = false;
    let end: { reply?: string; tokens?: number; error?: string } = { error: 'agent_failed' };
    const emit = (ev: ChatStreamEvent) => {
      if (!alive()) return;
      if (ev.type === 'ask') this.setAsk(t, askOf(ev));
      else if (ev.type === 'written') {
        wrote = true;
        this.setWritten(t, { count: ev.count, page: ev.page });
      }
      else if (ev.type === 'ask.closed') this.setAsk(t, undefined);
      else if (ev.type === 'done') end = { reply: ev.text, tokens: ev.tokens };
      else if (ev.type === 'error') end = { error: ev.code };
    };
    void this.opts
      .runner(e, structuredClone(t), prompt, locale, emit, ac.signal)
      .catch(() => undefined)
      .then(async () => {
        if (alive() && (wrote || t.kind === 'build')) await this.prove(t, since, wrote, alive);
        if (!alive()) return;
        this.running.delete(t.id);
        this.finish(t, end);
      });
    return null;
  }

  /** An approval closed. Returns the answer it had. */
  private closed(ask: TaskAsk, about: About): string | undefined {
    const answer = this.answered.get(ask.id);
    this.answered.delete(ask.id);
    if (ask.kind !== 'approval') return answer;
    const file = ask.file && text(ask.file.name, MAX.line);
    if (file) this.asked.set(about.owner, file);
    this.commit(answer === undefined ? 'expired' : answer === 'deny' ? 'denied' : 'allowed', { owner: about.owner, title: about.title, projectId: about.projectId, file });
    return answer;
  }

  /** What is on disk now, besides what the task had already written. */
  private async prove(t: Task, since: number, wrote: boolean, alive: () => boolean): Promise<void> {
    const files = (await this.opts.readFiles?.(since).catch(() => null)) ?? null;
    if (!alive()) return;
    if (files) {
      files.splice(MAX.proof);
      const all = new Map((t.proof?.files ?? []).map((f) => [f.name, f]));
      for (const { name, size } of files) all.set(name, { name, size });
      t.proof = { files: [...all.values()].sort((a, b) => (a.name < b.name ? -1 : 1)), at: this.now() };
    }
    if (wrote) this.commit('wrote', { owner: t.owner, title: t.title, projectId: t.projectId, file: files?.map((f) => f.name).join(', ').slice(0, MAX.line) || this.asked.get(t.owner) });
  }

  private setAsk(t: Task, ask: TaskAsk | undefined): void {
    const closed = ask ? undefined : t.ask;
    if (closed?.kind === 'approval') {
      const answer = this.closed(closed, t);
      if (answer === 'once') this.refused.delete(t.id);
      else this.refused.set(t.id, answer ? 'denied' : 'unanswered');
    }
    t.ask = ask;
    t.updatedAt = this.now();
    this.opts.onChange?.();
  }

  private setWritten(t: Task, written: NonNullable<Task['written']>): void {
    t.written = written;
    // Pages travel with the whole register, so only the newest ones are kept in memory.
    for (const old of this.tasks.filter((x) => x.written?.page).sort((a, b) => b.updatedAt - a.updatedAt).slice(PAGES_KEPT)) old.written = { count: old.written!.count };
    this.opts.onChange?.();
  }

  private finish(t: Task, end: { reply?: string; tokens?: number; error?: string }): void {
    t.ask = undefined;
    t.updatedAt = this.now();
    if (end.tokens) t.tokens = (t.tokens ?? 0) + end.tokens;
    if (end.reply === undefined) {
      t.status = 'blocked';
      t.blocked = end.error ?? 'agent_failed';
      this.commit('blocked', t);
      this.chains.finished(t, { error: t.blocked });
      return;
    }
    const refused = this.refused.get(t.id);
    const fields = pickFields(t.kind, parseDelivery(t.kind, end.reply));
    t.by = 'agent';
    const missing = missingFields(t.kind, fields);
    if (missing.length) {
      // Never complete an answer for the employee: show what came and say it is incomplete.
      Object.assign(t, { status: 'blocked', blocked: 'incomplete', fields, draft: text(end.reply, MAX.field) });
      this.commit('blocked', t);
      this.chains.finished(t, { missing, refused });
      return;
    }
    if (t.chainId) {
      Object.assign(t, { status: 'passed', fields });
      this.commit('passed', t);
      this.chains.finished(t, { refused });
      return;
    }
    Object.assign(t, { status: 'waiting', fields, note: undefined });
    this.commit('submitted', t);
  }

  private commit(kind: LogKind, { owner, title, projectId, file }: About, undo?: () => void): WorkError | null {
    const entry: LogEntry = { ts: this.now(), kind, owner, title, ...(projectId ? { projectId } : {}), ...(file ? { file } : {}) };
    const project = this.projects.find((p) => p.id === projectId);
    const last = project?.last;
    if (project) project.last = { ts: entry.ts, kind, owner, title };
    this.log.unshift(entry);
    if (this.log.length > MAX.log) this.log.length = MAX.log;
    if (!this.save() && undo) {
      this.log.shift();
      if (project) project.last = last;
      undo();
      return 'save_failed';
    }
    this.opts.onLog?.(entry);
    this.opts.onChange?.();
    return null;
  }

  private save(): boolean {
    const { file } = this.opts;
    if (!file) return true;
    const data: Saved = { version: 1, projects: this.projects, tasks: this.tasks.map(({ ask: _ask, written: _written, ...t }) => t), chains: this.chains.list, log: this.log, roles: true };
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // Write aside and swap, so a power cut never leaves half a file.
      fs.writeFileSync(`${file}.novo`, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(`${file}.novo`, file);
      return true;
    } catch (err) {
      this.opts.warn?.(`não consegui salvar o registro: ${(err as Error).message}`);
      return false;
    }
  }

  private load(): void {
    const { file } = this.opts;
    if (file && fs.existsSync(file)) {
      try {
        this.read(JSON.parse(fs.readFileSync(file, 'utf8')));
        return;
      } catch {
        const copy = `${file}.ilegivel-${this.now()}`;
        fs.copyFileSync(file, copy);
        this.opts.warn?.(`o registro estava ilegível; guardei uma cópia em ${copy} e comecei outro`);
        this.projects = [];
        this.tasks = [];
        this.log.length = 0;
      }
    }
    this.projects = (this.opts.seed ?? []).map((p) => this.planted(p));
  }

  private planted(p: ProjectSeed): Project {
    return { id: newId(), name: text(p.name, MAX.name), location: text(p.location, MAX.line), next: text(p.next, MAX.line), decision: text(p.decision, MAX.line), owner: '', ...(p.role ? { role: p.role } : {}), updatedAt: this.now() };
  }

  /** A register from before the roles existed: mark the projects it has, add the main one, change nothing else. Once, so removing it later sticks. */
  private addRoles(): void {
    for (const seed of this.opts.seed ?? []) {
      if (!seed.role || this.projects.some((p) => p.role === seed.role)) continue;
      const known = this.projects.find((p) => p.name === seed.name || (!!p.location && p.location === seed.location));
      if (known) known.role = seed.role;
      else if (seed.role === 'main' && this.projects.length < MAX.projects) this.projects.unshift(this.planted(seed));
    }
  }

  private read(raw: unknown): void {
    const d = raw as Partial<Saved> | null;
    if (!d || d.version !== 1 || !Array.isArray(d.projects) || !Array.isArray(d.tasks)) throw new Error('formato desconhecido');
    const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    this.projects = d.projects.map((p) => ({
      id: s(p.id, 32) || newId(),
      name: s(p.name, MAX.name),
      location: s(p.location, MAX.line),
      next: s(p.next, MAX.line),
      decision: s(p.decision, MAX.line),
      owner: s(p.owner, 64),
      ...(p.role && PROJECT_ROLES.includes(p.role) ? { role: p.role } : {}),
      updatedAt: n(p.updatedAt),
      last: p.last ? { ts: n(p.last.ts), kind: p.last.kind, owner: s(p.last.owner, 64), title: s(p.last.title, MAX.title) } : undefined,
    }));
    if (!d.roles) this.addRoles();
    this.tasks = d.tasks
      .filter((t) => TASK_KINDS.includes(t.kind) && TASK_STATUSES.includes(t.status) && typeof t.id === 'string')
      .map((t) => {
        // Nobody is running it any more: the office was closed in the middle of the work.
        const cut = t.status === 'working';
        return {
          id: t.id,
          kind: t.kind,
          owner: s(t.owner, 64),
          projectId: s(t.projectId, 32),
          title: s(t.title, MAX.title),
          request: s(t.request, MAX.text),
          status: cut ? 'blocked' : t.status,
          fields: pickFields(t.kind, t.fields),
          by: t.by === 'agent' || t.by === 'director' ? t.by : undefined,
          chainId: s(t.chainId, 32) || undefined,
          reviewOf: s(t.reviewOf, 32) || undefined,
          blocked: cut ? 'restarted' : s(t.blocked, MAX.line) || undefined,
          note: s(t.note, MAX.text) || undefined,
          draft: s(t.draft, MAX.field) || undefined,
          tokens: n(t.tokens) || undefined,
          proof: Array.isArray(t.proof?.files) ? { files: t.proof.files.map((f) => ({ name: s(f.name, MAX.line), size: n(f.size) })), at: n(t.proof.at) } : undefined,
          createdAt: n(t.createdAt),
          updatedAt: n(t.updatedAt),
        } satisfies Task;
      });
    this.chains.load(d.chains);
    if (Array.isArray(d.log)) this.log.push(...d.log.slice(0, MAX.log).map((l) => ({ ts: n(l.ts), kind: l.kind, owner: s(l.owner, 64), title: s(l.title, MAX.title), projectId: s(l.projectId, 32) || undefined, file: s(l.file, MAX.line) || undefined })));
  }
}

const isChainAction = (a: WorkAction): a is Extract<WorkAction, { type: `chain.${string}` }> => a.type.startsWith('chain.');

function pickFields(kind: Task['kind'], raw: unknown): Record<string, string> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const f of TASK_FIELDS[kind]) {
    const v = text(r[f], MAX.field);
    if (!v || (f === 'verdict' && !VERDICTS.includes(v as (typeof VERDICTS)[number]))) continue;
    out[f] = v;
  }
  return out;
}

const STRINGS: Record<WorkAction['type'], { need: string[]; may?: string[] }> = {
  'task.create': { need: ['owner', 'title'], may: ['request', 'projectId', 'reviewOf'] },
  'task.run': { need: ['id'] },
  'task.fill': { need: ['id'] },
  'task.approve': { need: ['id'] },
  'task.return': { need: ['id', 'note'] },
  'task.block': { need: ['id', 'note'] },
  'task.pause': { need: ['id'] },
  'task.resume': { need: ['id'] },
  'task.cancel': { need: ['id'] },
  'task.answer': { need: ['id', 'askId', 'answer'] },
  'chain.create': { need: ['title'], may: ['request', 'projectId'] },
  'chain.answer': { need: ['id', 'note'] },
  'chain.return': { need: ['id', 'note'] },
  'chain.approve': { need: ['id'] },
  'chain.pause': { need: ['id'] },
  'chain.resume': { need: ['id'] },
  'chain.cancel': { need: ['id'] },
  'project.create': { need: ['name'] },
  'project.update': { need: ['id'], may: ['location', 'next', 'decision', 'owner'] },
  'project.remove': { need: ['id'] },
};

/** Validate the body of POST /api/work. Returns null when invalid. */
export function parseWorkAction(raw: unknown): { action: WorkAction; locale: 'en' | 'pt-BR' } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.type !== 'string' || !Object.hasOwn(STRINGS, r.type)) return null;
  const spec = STRINGS[r.type as WorkAction['type']];
  const out: Record<string, unknown> = { type: r.type };
  for (const k of spec.need) {
    if (typeof r[k] !== 'string' || !r[k]) return null;
    out[k] = r[k];
  }
  for (const k of spec.may ?? []) {
    if (r[k] === undefined) continue;
    if (typeof r[k] !== 'string') return null;
    out[k] = r[k];
  }
  if (r.type === 'task.fill') {
    if (!r.fields || typeof r.fields !== 'object' || Array.isArray(r.fields)) return null;
    out.fields = r.fields;
  }
  return { action: out as WorkAction, locale: r.locale === 'en' ? 'en' : 'pt-BR' };
}
