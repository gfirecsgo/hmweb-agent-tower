/** HMWEB: what an employee is for, what they delivered, and the decisions the director can take. */
import { useState, type ReactNode } from 'react';
import { agendaOf, agentKeyOf, isOpen, missingFields, OPTIONAL_FIELDS, TASK_FIELDS, VERDICTS, type Employee, type Task } from '../../shared/building.ts';
import { useLocale, useT } from '../i18n/index.ts';
import { useOfficeStore } from '../state/store.ts';
import { AskCard } from './AskCard.tsx';
import { Written } from './PagePreview.tsx';
import { lookupMessage } from './messages.ts';
import { Proof } from './Proof.tsx';
import { CopyButton, cx, TestTag } from './ui.tsx';
import { Action, Choice, TextBox, useWork, WorkFailure } from './work.tsx';

const STATUS_TEXT: Record<Task['status'], string> = {
  queued: 'text-ink-300',
  working: 'text-state-working',
  waiting: 'text-state-waiting',
  blocked: 'text-state-blocked',
  paused: 'text-ink-300',
  delivered: 'text-state-delivered',
  cancelled: 'text-ink-400',
  passed: 'text-ink-300',
};
/** Texts the director copies to send by hand. */
const COPYABLE = new Set(['message', 'reply']);
const HEADING = 'mb-2 text-sm font-semibold text-ink-100';

export function EmployeeWork({ employee: e }: { employee: Employee }) {
  const t = useT();
  const locale = useLocale();
  const tasks = useOfficeStore((s) => s.building)?.tasks ?? [];
  const [creating, setCreating] = useState(false);
  const mine = tasks.filter((x) => x.owner === e.profile);
  const open = mine.filter((x) => isOpen(x.status));
  const closed = mine.filter((x) => !isOpen(x.status));
  const { last, next } = agendaOf(tasks, e.profile);
  const now = mine.find((x) => x.status === 'working');
  const talking = useOfficeStore((s) => s.agents[agentKeyOf(e.profile)]?.state === 'working');
  const [from, to] = useHandoff(e);

  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-1 text-sm font-semibold text-ink-100">{t('work.mission')}</h3>
        <p className="text-sm leading-relaxed text-ink-200">{e.mission[locale]}</p>
      </section>
      {!e.hired && <p className="rounded-md border border-ink-700 bg-ink-850 p-3 text-xs leading-relaxed text-ink-200">{t('work.notHired')}</p>}
      <dl className="space-y-2.5 text-sm">
        <Fact label={t('work.now')}>{now ? now.title : talking ? t('work.now.chat') : t('work.now.none')}</Fact>
        <Fact label={t('work.next')}>{next ? t(`work.next.${next.ask ? 'waiting' : next.status}`, { title: next.title }) : t('work.next.none')}</Fact>
        <Fact label={t('work.last')}>
          {last ? (
            <>
              {last.title} <span className="text-xs text-ink-400">({formatDay(last.updatedAt, locale)})</span> <TestTag title={last.title} />
              <Proof task={last} />
            </>
          ) : (
            t('work.last.none')
          )}
        </Fact>
      </dl>

      <section>
        <h3 className={HEADING}>{t('work.tasks')}</h3>
        {open.length === 0 && !creating && <p className="mb-2 text-xs text-ink-400">{t('work.tasks.none')}</p>}
        <ul className="space-y-2">
          {open.map((x) => (
            <li key={x.id}>
              {x.chainId ? <StepCard task={x} /> : <TaskCard task={x} employee={e} />}
            </li>
          ))}
        </ul>
        <div className="mt-3">{creating ? <NewTask employee={e} onDone={() => setCreating(false)} /> : <Action onClick={() => setCreating(true)}>{t('work.new')}</Action>}</div>
      </section>

      {closed.length > 0 && (
        <Fold title={t('work.history', { n: closed.length })}>
          <ul className="space-y-2">
            {closed.slice(0, 20).map((x) => (
              <li key={x.id}>
                {x.chainId ? <StepCard task={x} /> : <TaskCard task={x} employee={e} />}
              </li>
            ))}
          </ul>
        </Fold>
      )}

      <dl className="space-y-2.5 border-t border-ink-700 pt-4 text-sm">
        <Fact label={t('work.from')}>{from}</Fact>
        <Fact label={t('work.input')}>{e.input[locale]}</Fact>
        <Fact label={t('work.delivery')}>{e.delivery[locale]}</Fact>
        <Fact label={t('work.to')}>{to}</Fact>
        <Fact label={t('work.limit')}>{e.limit[locale]}</Fact>
      </dl>
    </div>
  );
}

/** Who the work comes from and goes to in a team request. Everyone outside the chain answers to you. */
function useHandoff(e: Employee): [string, string] {
  const t = useT();
  const locale = useLocale();
  const team = useOfficeStore((s) => s.building)?.employees ?? [];
  const name = (kind: Employee['kind']) => team.find((x) => x.kind === kind)?.name[locale] ?? t('work.person.you');
  const you = t('work.person.you');
  if (e.kind === 'priority') return [you, name('build')];
  if (e.kind === 'build') return [name('priority'), name('review')];
  if (e.kind === 'review') return [name('build'), you];
  return [you, you];
}

const formatDay = (ts: number, locale: string) => new Date(ts).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-400">{label}</dt>
      <dd className="mt-0.5 break-words text-ink-200">{children}</dd>
    </div>
  );
}

export function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer text-xs text-ink-300 hover:text-ink-100">{title}</summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** Decisions are taken in one place, so the panel of the employee only points to it. */
function DecideThere() {
  const t = useT();
  const open = useOfficeStore((s) => s.openDecisions);
  return (
    <div className="mt-3">
      <Action tone="main" onClick={open}>
        {t('work.decide')}
      </Action>
    </div>
  );
}

/** A step of a chain: shown here, moved only from the chain. */
function StepCard({ task: x }: { task: Task }) {
  const t = useT();
  const status = x.ask ? 'waiting' : x.status;
  return (
    <article className="rounded-lg border border-ink-700 bg-ink-850 p-3" aria-label={x.title}>
      <h4 className="text-sm font-medium break-words text-ink-100">{x.title}</h4>
      <p className={cx('mt-0.5 text-xs', STATUS_TEXT[status])}>{t(`work.status.${status}`)}</p>
      <p className="mt-1.5 text-xs text-ink-300">{t('crew.part')}</p>
      {x.ask && <DecideThere />}
    </article>
  );
}

/** `deciding`: shown in "Esperando você", with the request and the buttons that answer it. */
export function TaskCard({ task: x, employee, deciding = false }: { task: Task; employee: Employee; deciding?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const building = useOfficeStore((s) => s.building);
  const { send, sending, error } = useWork();
  const [form, setForm] = useState<'fill' | 'return' | 'block' | null>(null);
  const [note, setNote] = useState('');
  const project = building?.projects.find((p) => p.id === x.projectId);
  const reviewed = building?.tasks.find((r) => r.id === x.reviewOf);
  const reviewer = building?.employees.find((r) => r.kind === 'review');
  const underReview = building?.tasks.some((r) => r.reviewOf === x.id && isOpen(r.status));
  const act = (type: 'task.run' | 'task.approve' | 'task.pause' | 'task.resume' | 'task.cancel') => () => void send({ type, id: x.id });
  const filled = TASK_FIELDS[x.kind].filter((f) => x.fields[f]);

  return (
    <article className="rounded-lg border border-ink-700 bg-ink-850 p-3" aria-label={x.title}>
      <h4 className="text-sm font-medium break-words text-ink-100">
        {x.title} <TestTag title={x.title} />
      </h4>
      <p className="mt-0.5 text-xs">
        <span className={STATUS_TEXT[x.ask ? 'waiting' : x.status]}>{t(`work.status.${x.ask ? 'waiting' : x.status}`)}</span>
        {project && <span className="text-ink-400"> ({project.name})</span>}
      </p>
      {reviewed && <p className="mt-1.5 text-xs text-ink-300">{t('work.review.of', { title: reviewed.title })}</p>}
      {x.request && <p className="mt-1.5 text-xs break-words whitespace-pre-wrap text-ink-300">{x.request}</p>}
      {x.blocked && <p className="mt-1.5 text-xs text-state-blocked">{lookupMessage(`work.blocked.${x.blocked}`) ? t(`work.blocked.${x.blocked}`) : x.blocked}</p>}
      {x.note && <p className="mt-1.5 text-xs text-state-waiting">{t('work.note', { note: x.note })}</p>}
      {x.ask && deciding && (
        <AskCard
          key={x.ask.id}
          ask={x.ask}
          agentName={employee.name[locale]}
          onAnswer={(answer) => send({ type: 'task.answer', id: x.id, askId: x.ask!.id, answer })}
        />
      )}
      {x.written && <Written written={x.written} unfinished={x.status === 'blocked' || x.status === 'paused'} />}

      {filled.length > 0 && form !== 'fill' && (
        <dl className="mt-3 space-y-2 border-t border-ink-700 pt-3 text-sm">
          {filled.map((f) => (
            <Fact key={f} label={t(`work.field.${x.kind}.${f}`)}>
              <span className="flex items-start gap-2">
                <span className={cx('min-w-0 flex-1 whitespace-pre-wrap', x.fields[f] === 'do_not_publish' && 'text-state-error')}>
                  {f === 'verdict' ? t(`work.verdict.${x.fields[f]}`) : x.fields[f]}
                </span>
                {COPYABLE.has(f) && <CopyButton text={x.fields[f]} label={t('work.copy')} />}
              </span>
            </Fact>
          ))}
        </dl>
      )}
      {(x.status === 'waiting' || x.status === 'delivered') && !x.ask && <Proof task={x} />}
      {x.by && filled.length > 0 && <p className="mt-2 text-[11px] text-ink-400">{t(`work.by.${x.by}`)}</p>}
      {x.tokens && <p className="mt-1 text-[11px] text-ink-400">{t('work.tokens', { n: x.tokens.toLocaleString(locale) })}</p>}
      {x.draft && (
        <div className="mt-2">
          <Fold title={t('work.draft')}>
            <p className="max-h-48 overflow-y-auto text-xs break-words whitespace-pre-wrap text-ink-300">{x.draft}</p>
          </Fold>
        </div>
      )}

      {(x.ask || x.status === 'waiting') && !deciding && <DecideThere />}
      {form === 'fill' ? (
        <FillForm task={x} onDone={() => setForm(null)} />
      ) : form ? (
        <form
          className="mt-3 space-y-2.5"
          onSubmit={(ev) => {
            ev.preventDefault();
            void send({ type: `task.${form}`, id: x.id, note }).then((ok) => ok && (setForm(null), setNote('')));
          }}
        >
          <TextBox label={t(`work.${form}.note`)} value={note} onChange={setNote} rows={2} max={form === 'block' ? 300 : 2000} />
          <div className="flex gap-2">
            <Action type="submit" tone="main" disabled={sending || !note.trim()}>
              {t(`work.do.${form}`)}
            </Action>
            <Action onClick={() => setForm(null)}>{t('work.cancelEdit')}</Action>
          </div>
        </form>
      ) : (
        isOpen(x.status) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {x.status === 'waiting' && deciding && (
              <>
                <Action tone="main" disabled={sending} onClick={act('task.approve')}>
                  {t('work.do.approve')}
                </Action>
                <Action onClick={() => setForm('return')}>{t('work.do.return')}</Action>
                {reviewer && x.kind !== 'review' && !underReview && (
                  <Action
                    disabled={sending}
                    onClick={() => void send({ type: 'task.create', owner: reviewer.profile, title: t('work.review.title', { title: x.title }), projectId: x.projectId, reviewOf: x.id })}
                  >
                    {t('work.do.review')}
                  </Action>
                )}
              </>
            )}
            {(x.status === 'queued' || x.status === 'blocked') && (
              <>
                {employee.hired && (
                  <Action tone="main" disabled={sending} onClick={act('task.run')}>
                    {x.status === 'blocked' ? t('work.do.runAgain') : t('work.do.run', { name: employee.name[locale] })}
                  </Action>
                )}
                <Action onClick={() => setForm('fill')}>{t('work.do.fill')}</Action>
              </>
            )}
            {(x.status === 'paused' || (x.status === 'blocked' && !employee.hired)) && (
              <Action tone={x.status === 'paused' ? 'main' : 'plain'} disabled={sending} onClick={act('task.resume')}>
                {t('work.do.resume')}
              </Action>
            )}
            {x.status === 'queued' && <Action onClick={() => setForm('block')}>{t('work.do.block')}</Action>}
            {x.status !== 'paused' && (
              <Action disabled={sending} onClick={act('task.pause')}>
                {t('work.do.pause')}
              </Action>
            )}
            <Action tone="danger" disabled={sending} onClick={act('task.cancel')}>
              {t('work.do.cancel')}
            </Action>
          </div>
        )
      )}
      {x.status === 'waiting' && deciding && !form && <p className="mt-2 text-[11px] text-ink-400">{t('work.approve.note')}</p>}
      <div className="mt-2 empty:hidden">
        <WorkFailure error={error} />
      </div>
    </article>
  );
}

/** The delivery written by hand: for employees not hired yet, or when the director did the work. */
function FillForm({ task: x, onDone }: { task: Task; onDone: () => void }) {
  const t = useT();
  const { send, sending, error } = useWork();
  const [fields, setFields] = useState<Record<string, string>>({ ...(x.kind === 'review' ? { verdict: VERDICTS[0] } : {}), ...x.fields });
  const set = (f: string) => (v: string) => setFields((old) => ({ ...old, [f]: v }));
  return (
    <form
      className="mt-3 space-y-2.5 border-t border-ink-700 pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send({ type: 'task.fill', id: x.id, fields }).then((ok) => ok && onDone());
      }}
    >
      {TASK_FIELDS[x.kind].map((f) => {
        const label = t(`work.field.${x.kind}.${f}`);
        return f === 'verdict' ? (
          <Choice key={f} label={label} value={fields[f] ?? ''} onChange={set(f)} options={VERDICTS.map((v) => ({ value: v, label: t(`work.verdict.${v}`) }))} />
        ) : (
          <TextBox key={f} label={OPTIONAL_FIELDS.has(f) ? `${label} (${t('work.optional')})` : label} value={fields[f] ?? ''} onChange={set(f)} rows={f === 'link' || f === 'business' ? 1 : 2} max={6000} />
        );
      })}
      <WorkFailure error={error} />
      <div className="flex gap-2">
        <Action type="submit" tone="main" disabled={sending || missingFields(x.kind, fields).length > 0}>
          {t('work.save')}
        </Action>
        <Action onClick={onDone}>{t('work.cancelEdit')}</Action>
      </div>
    </form>
  );
}

function NewTask({ employee: e, onDone }: { employee: Employee; onDone: () => void }) {
  const t = useT();
  const building = useOfficeStore((s) => s.building);
  const { send, sending, error } = useWork();
  const [title, setTitle] = useState('');
  const [request, setRequest] = useState('');
  const [projectId, setProjectId] = useState('');
  const [reviewOf, setReviewOf] = useState('');
  const review = e.kind === 'review';
  const deliveries = (building?.tasks ?? []).filter((x) => !x.chainId && x.kind !== 'review' && x.status !== 'cancelled' && !missingFields(x.kind, x.fields).length);

  if (review && !deliveries.length)
    return (
      <div className="space-y-2">
        <p className="text-xs text-ink-300">{t('work.new.review.empty')}</p>
        <Action onClick={onDone}>{t('work.cancelEdit')}</Action>
      </div>
    );
  return (
    <form
      className="space-y-2.5 rounded-lg border border-ink-700 p-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        void send({ type: 'task.create', owner: e.profile, title, request, ...(projectId ? { projectId } : {}), ...(reviewOf ? { reviewOf } : {}) }).then((ok) => ok && onDone());
      }}
    >
      <TextBox label={t('work.new.title')} value={title} onChange={setTitle} max={120} />
      {review && (
        <Choice
          label={t('work.new.review')}
          value={reviewOf}
          onChange={setReviewOf}
          options={[{ value: '', label: t('work.new.review.none') }, ...deliveries.map((x) => ({ value: x.id, label: x.title }))]}
        />
      )}
      <TextBox label={t('work.new.request')} hint={t('work.new.request.hint')} value={request} onChange={setRequest} rows={3} max={4000} />
      <Choice
        label={t('work.new.project')}
        value={projectId}
        onChange={setProjectId}
        options={[{ value: '', label: t('work.new.project.none') }, ...(building?.projects ?? []).map((p) => ({ value: p.id, label: p.name }))]}
      />
      <p className="text-[11px] text-ink-400">{t('work.new.note')}</p>
      <WorkFailure error={error} />
      <div className="flex gap-2">
        <Action type="submit" tone="main" disabled={sending || !title.trim() || (review && !reviewOf)}>
          {t('work.new.save')}
        </Action>
        <Action onClick={onDone}>{t('work.cancelEdit')}</Action>
      </div>
    </form>
  );
}
