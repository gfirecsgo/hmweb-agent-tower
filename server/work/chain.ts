/**
 * HMWEB: work in a chain. The director asks once; Coordination plans, Development builds, Review
 * checks, and the result stops at the director.
 *
 * The office passes the work along. The employees get no new power: none of them can call
 * another, and each step is an ordinary task of the register. It always ends: a limited number
 * of corrections, a limited number of requests, and any failure stops the chain where it is.
 */
import crypto from 'node:crypto';
import { CHAIN_OUTCOMES, CHAIN_STAGES, CHAIN_STATUSES, CHECK_CODES, isOpen, type Chain, type ChainReport, type ChainStage, type Employee, type LogEntry, type LogKind, type Task, type TaskKind, type WorkAction, type WorkError } from '../../shared/building.ts';
import { forReview, type FileReader, type WorkFile } from './files.ts';
import { inspect } from './inspect.ts';
import { chainPrompt, missingPrompt, type ChainContext } from './prompt.ts';

/** Corrections Review may ask for before the director has to look. */
export const MAX_FIXES = 2;
/** Requests to the team between two clicks of the director. A full chain with two corrections uses 7. */
const MAX_RUNS = 10;

type Locale = 'en' | 'pt-BR';
const KIND: Record<Exclude<ChainStage, 'decision'>, TaskKind> = { plan: 'priority', build: 'build', review: 'review' };

export interface ChainOptions {
  readFiles?: FileReader;
  /** The emergency stop is on: nobody starts anything. */
  isHalted?: () => boolean;
  maxRuns?: number;
  busyRetryMs?: number;
  busyLimitMs?: number;
}

/** What the chain needs from the register. */
export interface ChainHost {
  employees: readonly Employee[];
  now: () => number;
  task: (id: string | undefined) => Task | undefined;
  addTask: (owner: Employee, over: Pick<Task, 'title' | 'request' | 'projectId' | 'chainId' | 'reviewOf'>) => Task;
  projectName: (id: string) => string | undefined;
  run: (t: Task, locale: Locale, prompt: string) => WorkError | null;
  stop: (t: Task) => void;
  commit: (kind: LogKind, about: Pick<LogEntry, 'owner' | 'title' | 'projectId'>, undo?: () => void) => WorkError | null;
  text: (v: unknown, max: number) => string;
}

/** How a step ended. `refused` when the last approval was denied or expired. */
export interface StepEnd {
  error?: string;
  missing?: string[];
  refused?: 'denied' | 'unanswered';
}

/** Review does not approve, but found nothing that a change in the files would solve. */
const nothingToFix = (s = '') => /^\W*(nenhum[ao]?|nada|none|nothing)(\W*$|\s+(a|para|to)\s+(corrigir|mudar|fix|change)\b)/i.test(s);
const nothingToDecide = (s: string) => /^\W*(nenhum|nada|n[ãa]o h[áa]|none|nothing|n\/a)/i.test(s) && !s.includes('?');

export class ChainRunner {
  list: Chain[] = [];
  private readonly timers = new Map<string, NodeJS.Timeout>();
  /** Chains caught by an emergency stop. Turning the office back on does not free them: only the director, one by one. */
  private readonly caught = new Set<string>();
  /** Files read for Review. Too big for the register, and gone after the step. */
  private readonly contents = new Map<string, WorkFile[] | null>();
  /** The folder before Development touched it. In memory only: after a restart it is taken again, `late`, and the report says so. */
  private readonly before = new Map<string, { files: WorkFile[]; late: boolean }>();
  /** What was on disk at the last check, to notice a correction that changed nothing. */
  private readonly checked = new Map<string, string>();

  constructor(
    private readonly host: ChainHost,
    private readonly opts: ChainOptions,
  ) {}

  close(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  apply(a: Extract<WorkAction, { type: `chain.${string}` }>, locale: Locale): WorkError | null {
    if (a.type === 'chain.create') return this.create(a, locale);
    const c = this.list.find((x) => x.id === a.id);
    if (!c) return 'not_found';
    const plan = this.host.task(c.tasks.plan);
    const deciding = c.status === 'waiting' && c.stage === 'decision';
    switch (a.type) {
      case 'chain.approve':
        if (!deciding) return 'wrong_state';
        return this.change(c, 'approved', () => {
          c.status = 'delivered';
          for (const id of Object.values(c.tasks)) this.mark(this.host.task(id), 'delivered');
        });
      case 'chain.return':
      case 'chain.answer': {
        const note = this.host.text(a.note, 2000);
        if (!note) return 'invalid';
        const answering = a.type === 'chain.answer';
        if (answering ? !(c.status === 'waiting' && c.question) : !deciding) return 'wrong_state';
        if (this.opts.isHalted?.()) return 'emergency';
        const failed = this.change(c, answering ? 'resumed' : 'returned', () => {
          Object.assign(c, { status: 'working', stage: 'build', runs: 0, outcome: undefined, verdict: undefined });
          if (answering) c.answer = note;
          else Object.assign(c, { fixes: 0, note, noteBy: 'director' });
          this.mark(plan, 'passed');
        });
        if (!failed) this.restart(c);
        return failed;
      }
      case 'chain.pause':
        if (c.status !== 'working') return 'wrong_state';
        return this.halt(c, 'paused', 'paused');
      case 'chain.cancel':
        if (!isOpen(c.status)) return 'wrong_state';
        return this.halt(c, 'cancelled', 'cancelled');
      case 'chain.resume': {
        if (c.status !== 'paused' && c.status !== 'blocked') return 'wrong_state';
        if (this.opts.isHalted?.()) return 'emergency';
        const failed = this.change(c, 'resumed', () => Object.assign(c, { status: 'working', blocked: undefined, runs: 0, retried: undefined }));
        if (!failed) this.restart(c);
        return failed;
      }
    }
  }

  /** The emergency stop was pressed. A step in progress only counts as stopped when Hermes ends it. */
  emergency(): void {
    for (const c of this.list) {
      if (c.status !== 'working') continue;
      if (c.waitingFor) this.block(c, 'emergency');
      else this.caught.add(c.id);
    }
  }

  /** A step ended. Decides what comes next. */
  finished(t: Task, end: StepEnd): void {
    const c = this.list.find((x) => x.id === t.chainId);
    if (!c || c.status !== 'working') return;
    const cut = end.error ?? end.refused;
    if (cut) return this.block(c, this.isCaught(c) ? 'emergency' : cut);
    if (end.missing?.length) {
      if (c.retried) return this.block(c, 'incomplete');
      c.retried = true;
      return this.ask(c, t, missingPrompt(t.kind, end.missing));
    }
    c.retried = undefined;
    switch (c.stage) {
      case 'plan': {
        const question = t.fields.decision;
        if (nothingToDecide(question)) return this.next(c, 'build');
        this.settle(c, 'submitted', () => {
          Object.assign(c, { status: 'waiting', question });
          this.mark(t, 'waiting');
        });
        return;
      }
      case 'build':
        return void this.check(c, t);
      case 'review': {
        c.verdict = t.fields.verdict as Chain['verdict'];
        if (c.verdict === 'approved') return this.decide(c, 'approved');
        if (nothingToFix(t.fields.fix)) return this.decide(c, 'doubt');
        if (c.fixes >= MAX_FIXES) return this.decide(c, 'limit');
        Object.assign(c, { fixes: c.fixes + 1, note: t.fields.fix || t.fields.reasons, noteBy: 'review' });
        this.next(c, 'build');
      }
    }
  }

  /** Reads saved chains. Nobody is working any more: the office was closed. */
  load(raw: unknown): void {
    if (!Array.isArray(raw)) return;
    const s = (v: unknown, max = 6000) => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    this.list = (raw as Chain[])
      .filter((c) => c && typeof c.id === 'string' && CHAIN_STAGES.includes(c.stage) && CHAIN_STATUSES.includes(c.status) && typeof c.tasks?.plan === 'string')
      .map((c) => {
        const cut = c.status === 'working';
        return {
          id: c.id,
          title: s(c.title, 120) ?? '',
          request: s(c.request) ?? '',
          projectId: s(c.projectId, 32) ?? '',
          locale: c.locale === 'en' ? 'en' : 'pt-BR',
          stage: c.stage,
          status: cut ? 'blocked' : c.status,
          blocked: cut ? 'restarted' : s(c.blocked, 300),
          tasks: { plan: c.tasks.plan, build: s(c.tasks.build, 32), review: s(c.tasks.review, 32) },
          fixes: n(c.fixes),
          runs: n(c.runs),
          question: s(c.question),
          answer: s(c.answer),
          note: s(c.note),
          noteBy: c.noteBy === 'director' || c.noteBy === 'review' ? c.noteBy : undefined,
          verdict: s(c.verdict, 32) as Chain['verdict'],
          outcome: c.outcome && CHAIN_OUTCOMES.includes(c.outcome) ? c.outcome : undefined,
          files: Array.isArray(c.files) ? c.files.map((f) => ({ name: s(f.name, 300) ?? '', size: n(f.size), ...(f.cut ? { cut: true } : {}) })) : undefined,
          report: readReport(c.report),
          buildSince: n(c.buildSince) || undefined,
          createdAt: n(c.createdAt),
          updatedAt: n(c.updatedAt),
        } satisfies Chain;
      });
    for (const c of this.list) if (c.blocked === 'restarted') this.mark(this.current(c), 'blocked', 'restarted');
  }

  /* ------------------------------------------------------------------------ */

  private create(a: Extract<WorkAction, { type: 'chain.create' }>, locale: Locale): WorkError | null {
    const title = this.host.text(a.title, 120).replace(/\s+/g, ' ');
    if (!title) return 'invalid';
    if (a.projectId && !this.host.projectName(a.projectId)) return 'not_found';
    if (this.opts.isHalted?.()) return 'emergency';
    if (!Object.values(KIND).every((k) => this.employee(k)?.hired)) return 'not_hired';
    // They share one folder: two chains would mix their files.
    if (this.list.some((c) => isOpen(c.status))) return 'chain_open';
    const ts = this.host.now();
    const c: Chain = {
      id: crypto.randomBytes(8).toString('hex'),
      title,
      request: this.host.text(a.request, 4000),
      projectId: a.projectId ?? '',
      locale,
      stage: 'plan',
      status: 'working',
      tasks: { plan: '' },
      fixes: 0,
      runs: 0,
      createdAt: ts,
      updatedAt: ts,
    };
    const before = this.list;
    this.list = [c, ...before].slice(0, 100);
    this.stepTask(c);
    const failed = this.host.commit('created', this.about(c), () => (this.list = before));
    if (!failed) this.begin(c);
    return failed;
  }

  private employee(kind: TaskKind): Employee | undefined {
    return this.host.employees.find((e) => e.kind === kind);
  }

  /** The request as a whole belongs to Coordination. */
  private about(c: Chain): Pick<LogEntry, 'owner' | 'title' | 'projectId'> {
    return { owner: this.employee('priority')?.profile ?? '', title: c.title, projectId: c.projectId };
  }

  private current(c: Chain): Task | undefined {
    return c.stage === 'decision' ? undefined : this.host.task(c.tasks[c.stage]);
  }

  private mark(t: Task | undefined, status: Task['status'], blocked?: string): void {
    if (t) Object.assign(t, { status, blocked, ask: undefined, updatedAt: this.host.now() });
  }

  /** The task of the current step. A correction goes back to the same Development task. */
  private stepTask(c: Chain): Task | undefined {
    if (c.stage === 'decision') return undefined;
    const existing = this.current(c);
    if (existing) return existing;
    const t = this.host.addTask(this.employee(KIND[c.stage])!, {
      title: c.title,
      request: c.stage === 'plan' ? c.request : '',
      projectId: c.projectId,
      chainId: c.id,
      reviewOf: c.stage === 'review' ? c.tasks.build : undefined,
    });
    c.tasks[c.stage] = t.id;
    return t;
  }

  /** Nothing more for the team to do: the director has to look. */
  private decide(c: Chain, outcome: NonNullable<Chain['outcome']>): void {
    this.settle(c, 'submitted', () => {
      Object.assign(c, { status: 'waiting', stage: 'decision', outcome });
      this.mark(this.host.task(c.tasks.plan), 'waiting');
    });
  }

  private async look(since: number): Promise<WorkFile[] | null> {
    return (await this.opts.readFiles?.(since).catch(() => null)) ?? null;
  }

  /** Development finished: is there something new for Review? */
  private async check(c: Chain, t: Task): Promise<void> {
    const files = await this.look(c.buildSince ?? c.createdAt);
    if (c.status !== 'working' || c.stage !== 'build' || t.status !== 'passed') return;
    const seen = files && JSON.stringify(files.map((f) => [f.name, f.size, f.text]));
    // Asking Review again about the same files would only spend calls, and another yes from the director.
    if (seen && c.noteBy === 'review' && c.verdict && this.checked.get(c.id) === seen) return this.decide(c, 'unresolved');
    this.show(c, files);
    this.next(c, 'review');
  }

  /** Prepares what Review and the director will see of the files. */
  private show(c: Chain, files: WorkFile[] | null): void {
    if (files) this.checked.set(c.id, JSON.stringify(files.map((f) => [f.name, f.size, f.text])));
    const part = files && forReview(files);
    this.contents.set(c.id, part);
    c.files = part?.map(({ name, size, cut }) => ({ name, size, ...(cut ? { cut } : {}) }));
    const before = this.before.get(c.id);
    c.report = files ? { ...inspect(before?.files ?? null, files), ...(before?.late ? { late: true } : {}) } : undefined;
  }

  private next(c: Chain, stage: 'build' | 'review'): void {
    c.stage = stage;
    if (stage === 'review') c.tasks.review = undefined; // each check is a new one, so the reasons of the last stay on record
    this.begin(c);
  }

  private isCaught(c: Chain): boolean {
    return this.caught.has(c.id) || (this.opts.isHalted?.() ?? false);
  }

  /** the director asked to go on. */
  private restart(c: Chain): void {
    this.caught.delete(c.id);
    this.begin(c);
  }

  /** Starts the current step. */
  private begin(c: Chain): void {
    const t = this.stepTask(c);
    if (!t) return;
    this.mark(t, 'queued');
    if (c.stage === 'build' && !this.before.has(c.id)) return void this.copyThenAsk(c, t);
    // After a restart the files have to be read again.
    if (c.stage === 'review' && !this.contents.has(c.id)) return void this.readThenAsk(c, t);
    this.ask(c, t);
  }

  private async copyThenAsk(c: Chain, t: Task): Promise<void> {
    const files = await this.look(0);
    if (c.status !== 'working' || c.stage !== 'build' || t.status !== 'queued') return;
    if (files) this.before.set(c.id, { files, late: !!c.buildSince });
    c.buildSince ??= this.host.now();
    this.ask(c, t);
  }

  private async readThenAsk(c: Chain, t: Task): Promise<void> {
    const files = await this.look(c.buildSince ?? c.createdAt);
    if (c.status !== 'working' || c.tasks.review !== t.id || t.status !== 'queued') return;
    this.show(c, files);
    this.ask(c, t);
  }

  private ask(c: Chain, t: Task, prompt?: string, since = this.host.now()): void {
    if (this.isCaught(c)) return this.block(c, 'emergency');
    if (c.runs >= (this.opts.maxRuns ?? MAX_RUNS)) return this.block(c, 'too_many');
    c.runs++;
    c.waitingFor = undefined;
    const refused = this.host.run(t, c.locale, prompt ?? chainPrompt(t, this.context(c)));
    if (!refused) return;
    c.runs--;
    if (refused !== 'busy') return this.block(c, refused);
    // In a conversation with the director, for example. Wait for it, for a while.
    if (this.host.now() - since >= (this.opts.busyLimitMs ?? 10 * 60_000)) return this.block(c, 'busy');
    c.waitingFor = t.owner;
    this.host.commit('waiting', t);
    this.retryLater(c, t, prompt, since);
  }

  private retryLater(c: Chain, t: Task, prompt: string | undefined, since: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(c.id);
      if (c.status !== 'working') return;
      this.ask(c, t, prompt, since);
    }, this.opts.busyRetryMs ?? 5000);
    timer.unref();
    this.timers.set(c.id, timer);
  }

  private context(c: Chain): ChainContext {
    return {
      chain: c,
      project: this.host.projectName(c.projectId),
      plan: this.host.task(c.tasks.plan)?.fields ?? {},
      build: this.host.task(c.tasks.build)?.fields ?? {},
      files: this.contents.get(c.id) ?? null,
    };
  }

  /** A change that already happened. It stays even if the file could not be saved. */
  private settle(c: Chain, kind: LogKind, edit: () => void): void {
    edit();
    c.updatedAt = this.host.now();
    this.host.commit(kind, this.about(c));
  }

  /** A change asked by the director. Undone when it cannot be saved. */
  private change(c: Chain, kind: LogKind, edit: () => void): WorkError | null {
    const tasks = Object.values(c.tasks).map((id) => this.host.task(id)).filter((t) => t !== undefined);
    const before = [c, ...tasks].map((x) => ({ target: x, copy: structuredClone(x) }));
    edit();
    c.updatedAt = this.host.now();
    return this.host.commit(kind, this.about(c), () => {
      for (const { target, copy } of before) {
        for (const k of Object.keys(target)) delete (target as unknown as Record<string, unknown>)[k];
        Object.assign(target, copy);
      }
    });
  }

  private halt(c: Chain, status: 'paused' | 'cancelled', kind: LogKind): WorkError | null {
    this.forgetTimer(c);
    const t = this.current(c);
    if (t) this.host.stop(t);
    return this.change(c, kind, () => {
      Object.assign(c, { status, waitingFor: undefined });
      if (status === 'paused') this.mark(t, 'paused');
      else for (const x of Object.values(c.tasks)) this.mark(this.host.task(x), 'cancelled');
    });
  }

  private forgetTimer(c: Chain): void {
    clearTimeout(this.timers.get(c.id));
    this.timers.delete(c.id);
  }

  private block(c: Chain, reason: string): void {
    this.forgetTimer(c);
    this.mark(this.current(c), 'blocked', reason);
    this.settle(c, 'blocked', () => Object.assign(c, { status: 'blocked', blocked: reason, waitingFor: undefined }));
  }
}

/** A saved report, piece by piece: the file may have been edited by hand. */
function readReport(raw: unknown): ChainReport | undefined {
  const r = raw as Partial<ChainReport> | undefined;
  if (!r || !Array.isArray(r.changes) || !Array.isArray(r.checks)) return undefined;
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    compared: r.compared === true,
    ...(r.late ? { late: true } : {}),
    changes: r.changes
      .filter((x) => ['new', 'changed', 'same', 'unknown'].includes(x?.kind))
      .map((x) => ({ name: s(x.name, 300), kind: x.kind, added: n(x.added), removed: n(x.removed), ...(x.diff ? { diff: s(x.diff, 6000) } : {}), ...(x.cut ? { cut: true } : {}) })),
    checks: r.checks
      .filter((x) => CHECK_CODES.includes(x?.code))
      .map((x) => ({ file: s(x.file, 300), code: x.code, ...(x.line ? { line: n(x.line) } : {}), ...(x.detail ? { detail: s(x.detail, 120) } : {}), ...(x.old ? { old: true } : {}) })),
  };
}
