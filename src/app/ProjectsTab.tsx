/** HMWEB: the queue kept by Coordination. What waits for the director first, then every project. */
import { useState } from 'react';
import { agentKeyOf, isOpen, type Employee, type Project, type Task } from '../../shared/building.ts';
import { useLocale, useT } from '../i18n/index.ts';
import { useOfficeStore } from '../state/store.ts';
import { Chains } from './ChainCard.tsx';
import { ForYou } from './ForYou.tsx';
import { isTest } from './forYou.ts';
import { cx, Tag } from './ui.tsx';
import { Action, Choice, TextBox, useWork, WorkFailure } from './work.tsx';

const HEADING = 'mb-2 text-sm font-semibold text-ink-100';

export function ProjectsTab({ onPicked }: { onPicked?: () => void }) {
  const t = useT();
  const building = useOfficeStore((s) => s.building);
  const [editing, setEditing] = useState<string | null>(null);

  if (!building) return <p className="p-4 text-sm text-ink-300">{t('work.off')}</p>;
  const { employees, projects, tasks } = building;
  const openIn = (p: Project) => tasks.filter((x) => x.projectId === p.id && isOpen(x.status)).length;
  // Projects with something real to show come first; the others stay, folded.
  const weight = (p: Project) => (p.role === 'main' ? 0 : p.role === 'company' ? 1 : openIn(p) ? 2 : 3);
  const real = projects.filter((p) => p.role || p.next || p.owner || p.last || openIn(p) || editing === p.id).sort((x, y) => weight(x) - weight(y));
  const rest = projects.filter((p) => !real.includes(p));
  const item = (p: Project) => (
    <li key={p.id} className="py-3 first:pt-0">
      {editing === p.id ? <ProjectForm project={p} removable={openIn(p) === 0} onDone={() => setEditing(null)} /> : <ProjectItem project={p} open={openIn(p)} employees={employees} onEdit={() => setEditing(p.id)} />}
    </li>
  );

  return (
    <div className="space-y-6 px-3 py-4">
      <ForYou onPicked={onPicked} />
      <Chains chains={building.chains ?? []} tasks={tasks} employees={employees} />

      <section>
        <h3 className={HEADING}>{t('work.queue')}</h3>
        {projects.length === 0 && <p className="text-xs text-ink-400">{t('work.project.none')}</p>}
        <ul className="divide-y divide-ink-700">{real.map(item)}</ul>
        {rest.length > 0 && (
          <details className="mb-3" open={real.length === 0}>
            <summary className="cursor-pointer text-xs text-ink-300 hover:text-ink-100">{t('work.project.rest', { n: rest.length })}</summary>
            <ul className="mt-3 divide-y divide-ink-700">{rest.map(item)}</ul>
          </details>
        )}
        {editing === 'new' ? <NewProject onDone={() => setEditing(null)} /> : <Action onClick={() => setEditing('new')}>{t('work.project.add')}</Action>}
      </section>

      <SafeTest tasks={tasks} employees={employees} main={projects.find((p) => p.role === 'main')?.id} onPicked={onPicked} />
    </div>
  );
}

function ProjectItem({ project: p, open, employees, onEdit }: { project: Project; open: number; employees: readonly Employee[]; onEdit: () => void }) {
  const t = useT();
  const locale = useLocale();
  const nameOf = (profile: string) => employees.find((e) => e.profile === profile)?.name[locale];
  const last =
    p.last &&
    [`${new Date(p.last.ts).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}, ${t(`activity.work.${p.last.kind}`)}`, p.last.title !== p.name && p.last.title]
      .filter(Boolean)
      .join(': ');
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <h4 className="min-w-0 text-sm font-medium break-words text-ink-100">
          {p.name} {p.role && <Tag tone={p.role === 'main' ? 'brand' : 'muted'}>{t(`work.project.${p.role}`)}</Tag>}
        </h4>
        <button type="button" onClick={onEdit} aria-label={t('work.project.edit', { name: p.name })} className="shrink-0 text-xs text-brand hover:underline">
          {t('work.project.edit', { name: '' }).trim()}
        </button>
      </div>
      {open > 0 && <p className="text-xs text-ink-300">{t('work.project.open', { n: open })}</p>}
      <dl className="mt-1.5 space-y-1 text-xs">
        <Row label={t('work.project.next')} value={p.next} none={t('work.project.undefined')} />
        <Row label={t('work.project.owner')} value={nameOf(p.owner)} none={t('work.project.nobody')} />
        <Row label={t('work.project.decision')} value={p.decision} none={t('work.project.undefined')} />
        <Row label={t('work.project.last')} value={last} none={t('work.project.last.none')} />
        <Row label={t('work.project.location')} value={p.location} none={t('work.project.undefined')} />
      </dl>
    </>
  );
}

/** A real task, in the test folder, marked as a test everywhere. Nothing starts by itself. */
function SafeTest({ tasks, employees, main, onPicked }: { tasks: readonly Task[]; /** The project the office itself belongs to. */ main?: string; employees: readonly Employee[]; onPicked?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const select = useOfficeStore((s) => s.select);
  const { send, sending, error } = useWork();
  const builder = employees.find((e) => e.kind === 'build');
  if (!builder?.hired) return null;
  const name = builder.name[locale];
  const open = tasks.find((x) => x.owner === builder.profile && !x.chainId && isOpen(x.status) && isTest(x.title));
  const go = () => {
    select(agentKeyOf(builder.profile));
    onPicked?.();
  };
  return (
    <section>
      <h3 className={HEADING}>{t('work.test.title')}</h3>
      <p className="mb-2 text-xs text-ink-300">{t(!open ? 'work.test.body' : open.status === 'queued' ? 'work.test.open' : 'work.test.running', { name })}</p>
      {open ? (
        <Action onClick={go}>{t('work.test.go')}</Action>
      ) : (
        <Action disabled={sending} onClick={() => void send({ type: 'task.create', owner: builder.profile, title: t('work.test.task'), request: t('work.test.request'), ...(main ? { projectId: main } : {}) }).then((ok) => ok && go())}>
          {t('work.test.do')}
        </Action>
      )}
      <WorkFailure error={error} />
    </section>
  );
}

function Row({ label, value, none }: { label: string; value?: string; none: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 text-ink-400">{label}</dt>
      <dd className={cx('min-w-0 break-words', value ? 'text-ink-200' : 'text-ink-400')}>{value || none}</dd>
    </div>
  );
}

function ProjectForm({ project: p, removable, onDone }: { project: Project; removable: boolean; onDone: () => void }) {
  const t = useT();
  const locale = useLocale();
  const employees = useOfficeStore((s) => s.building)?.employees ?? [];
  const { send, sending, error } = useWork();
  const [next, setNext] = useState(p.next);
  const [owner, setOwner] = useState(p.owner);
  const [decision, setDecision] = useState(p.decision);
  const [location, setLocation] = useState(p.location);
  return (
    <form
      className="space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void send({ type: 'project.update', id: p.id, next, owner, decision, location }).then((ok) => ok && onDone());
      }}
    >
      <h4 className="text-sm font-medium text-ink-100">{p.name}</h4>
      <TextBox label={t('work.project.next')} value={next} onChange={setNext} max={300} />
      <Choice
        label={t('work.project.owner')}
        value={owner}
        onChange={setOwner}
        options={[{ value: '', label: t('work.project.nobody') }, ...employees.map((e) => ({ value: e.profile, label: e.name[locale] }))]}
      />
      <TextBox label={t('work.project.decision')} value={decision} onChange={setDecision} max={300} />
      <TextBox label={t('work.project.location')} value={location} onChange={setLocation} max={300} />
      <WorkFailure error={error} />
      <div className="flex flex-wrap gap-2">
        <Action type="submit" tone="main" disabled={sending}>
          {t('work.save')}
        </Action>
        <Action onClick={onDone}>{t('work.cancelEdit')}</Action>
        {removable && (
          <Action tone="danger" disabled={sending} onClick={() => void send({ type: 'project.remove', id: p.id })}>
            {t('work.project.remove')}
          </Action>
        )}
      </div>
    </form>
  );
}

function NewProject({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { send, sending, error } = useWork();
  const [name, setName] = useState('');
  return (
    <form
      className="space-y-2.5 pt-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send({ type: 'project.create', name }).then((ok) => ok && onDone());
      }}
    >
      <TextBox label={t('work.project.name')} value={name} onChange={setName} max={60} />
      <WorkFailure error={error} />
      <div className="flex gap-2">
        <Action type="submit" tone="main" disabled={sending || !name.trim()}>
          {t('work.project.add')}
        </Action>
        <Action onClick={onDone}>{t('work.cancelEdit')}</Action>
      </div>
    </form>
  );
}
