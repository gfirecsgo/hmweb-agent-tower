/** HMWEB: one request that goes through the team. Who has it now, what came out, and the director's decision. */
import { useState, type ReactNode } from 'react';
import { isOpen, type Chain, type Employee, type Task } from '../../shared/building.ts';
import { useLocale, useT } from '../i18n/index.ts';
import { useOfficeStore } from '../state/store.ts';
import { chainNeedsYou } from './forYou.ts';
import { AskCard } from './AskCard.tsx';
import { lookupMessage } from './messages.ts';
import { Written } from './PagePreview.tsx';
import { cx, TestTag } from './ui.tsx';
import { WhatChanged } from './WhatChanged.tsx';
import { Action, Choice, TextBox, useWork, WorkFailure } from './work.tsx';

const STAGES = ['plan', 'build', 'review', 'decision'] as const;
const KIND = { plan: 'priority', build: 'build', review: 'review' } as const;
const TONE: Record<Chain['status'], string> = {
  working: 'text-state-working',
  waiting: 'text-state-waiting',
  blocked: 'text-state-blocked',
  paused: 'text-ink-300',
  delivered: 'text-state-delivered',
  cancelled: 'text-ink-400',
};

export function Chains({ chains, tasks, employees }: { chains: readonly Chain[]; tasks: readonly Task[]; employees: readonly Employee[] }) {
  const t = useT();
  const locale = useLocale();
  const [creating, setCreating] = useState(false);
  const open = chains.filter((c) => isOpen(c.status));
  const closed = chains.filter((c) => !isOpen(c.status));
  const missing = STAGES.slice(0, 3)
    .map((s) => employees.find((e) => e.kind === KIND[s as keyof typeof KIND]))
    .filter((e) => e && !e.hired);
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-ink-100">{t('crew.title')}</h3>
      {open.map((c) =>
        chainNeedsYou(c, tasks) ? (
          <p key={c.id} className="text-xs text-ink-300">
            {t('crew.above', { title: c.title })}
          </p>
        ) : (
          <ChainCard key={c.id} chain={c} tasks={tasks} employees={employees} />
        ),
      )}
      {open.length === 0 &&
        (missing.length > 0 ? (
          <p className="text-xs text-ink-300">{t('crew.missing', { names: missing.map((e) => e!.name[locale]).join(', ') })}</p>
        ) : creating ? (
          <NewChain onDone={() => setCreating(false)} />
        ) : (
          <>
            <p className="mb-2 text-xs text-ink-300">{t('crew.intro')}</p>
            <Action tone="main" onClick={() => setCreating(true)}>
              {t('crew.new')}
            </Action>
          </>
        ))}
      {closed.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-ink-300 hover:text-ink-100">{t('crew.history', { n: closed.length })}</summary>
          <div className="mt-2 space-y-2">
            {closed.slice(0, 10).map((c) => (
              <ChainCard key={c.id} chain={c} tasks={tasks} employees={employees} />
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

export function ChainCard({ chain: c, tasks, employees }: { chain: Chain; tasks: readonly Task[]; employees: readonly Employee[] }) {
  const t = useT();
  const locale = useLocale();
  const { send, sending, error } = useWork();
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState('');
  const of = (s: keyof typeof KIND) => tasks.find((x) => x.id === c.tasks[s]);
  const who = (s: (typeof STAGES)[number]) => (s === 'decision' ? t('crew.you') : (employees.find((e) => e.kind === KIND[s])?.name[locale] ?? ''));
  const asking = tasks.find((x) => x.chainId === c.id && x.ask);
  const at = STAGES.indexOf(c.stage);
  const deciding = c.status === 'waiting' && c.stage === 'decision';
  const asked = c.status === 'waiting' && c.stage === 'plan';
  // Review did not approve, and why the request came to the director anyway.
  const warned = c.outcome && c.outcome !== 'approved' ? c.outcome : undefined;
  const showResult = c.stage === 'decision';
  const build = of('build');
  const review = of('review');
  const tokens = tasks.reduce((sum, x) => sum + (x.chainId === c.id ? (x.tokens ?? 0) : 0), 0);
  const waiting = c.waitingFor ? employees.find((e) => e.profile === c.waitingFor)?.name[locale] : undefined;
  const status = asking
    ? t('crew.status.asking', { name: who(c.stage) })
    : waiting
      ? t('crew.status.busy', { name: waiting })
      : c.status === 'working'
        ? t('crew.status.working', { name: who(c.stage) })
        : t(`crew.status.${c.status}`);
  const say = (type: 'chain.answer' | 'chain.return') => (
    <form
      className="mt-3 space-y-2.5"
      onSubmit={(ev) => {
        ev.preventDefault();
        void send({ type, id: c.id, note }).then((ok) => ok && (setReturning(false), setNote('')));
      }}
    >
      <TextBox label={t(type === 'chain.answer' ? 'crew.answer' : 'work.return.note')} value={note} onChange={setNote} rows={2} max={2000} />
      <div className="flex flex-wrap gap-2">
        <Action type="submit" tone="main" disabled={sending || !note.trim()}>
          {t(type === 'chain.answer' ? 'crew.do.answer' : 'work.do.return')}
        </Action>
        {type === 'chain.return' && <Action onClick={() => setReturning(false)}>{t('work.cancelEdit')}</Action>}
      </div>
    </form>
  );

  return (
    <article aria-label={c.title} className="rounded-lg border border-ink-700 bg-ink-850 p-3">
      <h4 className="text-sm font-medium break-words text-ink-100">
        {c.title} <TestTag title={c.title} />
      </h4>
      <p role="status" className={cx('mt-0.5 text-xs', asking ? TONE.waiting : TONE[c.status])}>
        {status}
      </p>
      <ol className="mt-2.5 grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px]">
        {STAGES.map((s, i) => {
          const done = i < at || c.status === 'delivered';
          const now = i === at && isOpen(c.status);
          return (
            <li key={s} aria-current={now ? 'step' : undefined} className={cx('border-t-2 pt-1 break-words', now ? 'border-brand text-ink-100' : done ? 'border-state-delivered text-ink-300' : 'border-ink-700 text-ink-400')}>
              {i + 1}. {who(s)}
              <span className="sr-only"> ({t(done ? 'crew.step.done' : now ? 'crew.step.now' : 'crew.step.next')})</span>
            </li>
          );
        })}
      </ol>
      {c.fixes > 0 && <p className="mt-2 text-xs text-ink-300">{t('crew.fixes', { n: c.fixes })}</p>}
      {c.blocked && <p className="mt-2 text-xs text-state-blocked">{lookupMessage(`work.blocked.${c.blocked}`) ? t(`work.blocked.${c.blocked}`) : c.blocked}</p>}
      {asking?.ask && <AskCard key={asking.ask.id} ask={asking.ask} agentName={who(c.stage)} onAnswer={(answer) => send({ type: 'task.answer', id: asking.id, askId: asking.ask!.id, answer })} />}
      {asked && (
        <>
          <p className="mt-2 text-sm break-words whitespace-pre-wrap text-ink-100">{c.question}</p>
          {say('chain.answer')}
        </>
      )}

      {showResult && build?.written && <Written written={build.written} />}
      {showResult && (
        <dl className="mt-3 space-y-2 border-t border-ink-700 pt-3 text-sm">
          {c.verdict && (
            <Row label={t('crew.verdict')}>
              <span className={cx('block', warned && 'text-state-error')}>{t(`work.verdict.${c.verdict}`)}</span>
              {warned && <span className="block text-xs text-state-waiting">{t(`crew.${warned}`)}</span>}
              <span className="block whitespace-pre-wrap">{review?.fields.reasons}</span>
            </Row>
          )}
          {warned && warned !== 'doubt' && review?.fields.fix && <Row label={t('work.field.review.fix')}>{review.fields.fix}</Row>}
          {c.report && (
            <div>
              <dt className="text-xs text-ink-400">{t('crew.report')}</dt>
              <dd className="mt-0.5 break-words text-ink-200">
                <WhatChanged report={c.report} />
              </dd>
            </div>
          )}
          <Row label={t('work.field.build.result')}>{build?.fields.result}</Row>
          <Row label={t('work.field.build.tests')}>{build?.fields.tests}</Row>
          {build?.fields.link && <Row label={t('crew.where')}>{build.fields.link}</Row>}
          <Row label={t('crew.files')}>
            {c.files?.length ? (
              <>
                <ul>
                  {c.files.map((f) => (
                    <li key={f.name} className="break-all">
                      {f.name} <span className="text-xs text-ink-400">({f.size.toLocaleString(locale)} bytes)</span>
                    </li>
                  ))}
                </ul>
                {c.files.some((f) => f.cut) && <span className="text-xs text-state-waiting">{t('crew.files.cut')}</span>}
              </>
            ) : (
              <span className="text-state-waiting">{t(c.files ? 'crew.files.none' : 'crew.files.unread')}</span>
            )}
          </Row>
        </dl>
      )}
      <PlanAndRequest chain={c} plan={of('plan')} />
      {tokens > 0 && <p className="mt-2 text-[11px] text-ink-400">{t('work.tokens', { n: tokens.toLocaleString(locale) })}</p>}

      {returning && deciding ? (
        say('chain.return')
      ) : (
        isOpen(c.status) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {deciding && (
              <>
                <Action tone="main" disabled={sending} onClick={() => void send({ type: 'chain.approve', id: c.id })}>
                  {t(warned ? 'crew.do.approveAnyway' : 'work.do.approve')}
                </Action>
                <Action onClick={() => setReturning(true)}>{t('work.do.return')}</Action>
              </>
            )}
            {(c.status === 'blocked' || c.status === 'paused') && (
              <Action tone="main" disabled={sending} onClick={() => void send({ type: 'chain.resume', id: c.id })}>
                {t('crew.do.resume', { name: who(c.stage) })}
              </Action>
            )}
            {c.status === 'working' && (
              <Action disabled={sending} onClick={() => void send({ type: 'chain.pause', id: c.id })}>
                {t('work.do.pause')}
              </Action>
            )}
            <Action tone="danger" disabled={sending} onClick={() => void send({ type: 'chain.cancel', id: c.id })}>
              {t('crew.do.cancel')}
            </Action>
          </div>
        )
      )}
      {deciding && !returning && <p className="mt-2 text-[11px] text-ink-400">{t('work.approve.note')}</p>}
      <div className="mt-2 empty:hidden">
        <WorkFailure error={error} />
      </div>
    </article>
  );
}

function PlanAndRequest({ chain: c, plan }: { chain: Chain; plan?: Task }) {
  const t = useT();
  if (!c.request && !plan?.fields.next) return null;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs text-ink-300 hover:text-ink-100">{t('crew.details')}</summary>
      <dl className="mt-2 space-y-2 text-xs">
        {c.request && <Row label={t('crew.request')}>{c.request}</Row>}
        {plan?.fields.priority && <Row label={t('crew.goal')}>{plan.fields.priority}</Row>}
        {plan?.fields.next && <Row label={t('crew.plan')}>{plan.fields.next}</Row>}
        {c.answer && <Row label={c.question ?? ''}>{c.answer}</Row>}
        {c.note && <Row label={t(c.noteBy === 'director' ? 'crew.note.director' : 'crew.note.review')}>{c.note}</Row>}
      </dl>
    </details>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-400">{label}</dt>
      <dd className="mt-0.5 break-words whitespace-pre-wrap text-ink-200">{children}</dd>
    </div>
  );
}

function NewChain({ onDone }: { onDone: () => void }) {
  const t = useT();
  const projects = useOfficeStore((s) => s.building)?.projects ?? [];
  const { send, sending, error } = useWork();
  const [title, setTitle] = useState('');
  const [request, setRequest] = useState('');
  const [projectId, setProjectId] = useState('');
  return (
    <form
      className="space-y-2.5 rounded-lg border border-ink-700 p-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        void send({ type: 'chain.create', title, request, ...(projectId ? { projectId } : {}) }).then((ok) => ok && onDone());
      }}
    >
      <TextBox label={t('crew.new.title')} value={title} onChange={setTitle} max={120} />
      <TextBox label={t('crew.new.request')} hint={t('work.new.request.hint')} value={request} onChange={setRequest} rows={4} max={4000} />
      <Choice label={t('work.new.project')} value={projectId} onChange={setProjectId} options={[{ value: '', label: t('work.new.project.none') }, ...projects.map((p) => ({ value: p.id, label: p.name }))]} />
      <p className="text-[11px] text-ink-400">{t('crew.new.cost')}</p>
      <WorkFailure error={error} />
      <div className="flex gap-2">
        <Action type="submit" tone="main" disabled={sending || !title.trim()}>
          {t('crew.new.send')}
        </Action>
        <Action onClick={onDone}>{t('work.cancelEdit')}</Action>
      </div>
    </form>
  );
}
