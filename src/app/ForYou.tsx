/** HMWEB: "Esperando você". The one place where every decision is taken. */
import type { ReactNode } from 'react';
import { agentKeyOf } from '../../shared/building.ts';
import { answerChatAsk } from '../data/chat.ts';
import { useLocale, useT } from '../i18n/index.ts';
import { useOfficeStore } from '../state/store.ts';
import { AskCard } from './AskCard.tsx';
import { ChainCard } from './ChainCard.tsx';
import { TaskCard } from './EmployeeWork.tsx';
import { useDecisions, type Decision } from './forYou.ts';

export function ForYou({ onPicked }: { onPicked?: () => void }) {
  const t = useT();
  const list = useDecisions();
  return (
    <section aria-label={t('work.forYou')}>
      <h3 className="text-sm font-semibold text-ink-100">
        {t('work.forYou')} {list.length > 0 && <span className="text-state-waiting">({list.length})</span>}
      </h3>
      <p className="mt-0.5 mb-2 text-xs text-ink-400">{t(list.length ? 'work.forYou.intro' : 'work.forYou.none')}</p>
      {list.length > 0 && (
        <ul className="space-y-3">
          {list.map((d) => (
            <li key={d.id}>
              <DecisionCard decision={d} onPicked={onPicked} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DecisionCard({ decision: d, onPicked }: { decision: Decision; onPicked?: () => void }) {
  const locale = useLocale();
  const building = useOfficeStore((s) => s.building);
  const agents = useOfficeStore((s) => s.agents);
  if (d.kind === 'chain') return <ChainCard chain={d.chain} tasks={building?.tasks ?? []} employees={building?.employees ?? []} />;
  if (d.kind === 'task') {
    const employee = building?.employees.find((e) => e.profile === d.task.owner);
    if (!employee) return null;
    return (
      <>
        <Who agentKey={agentKeyOf(employee.profile)} onPicked={onPicked}>
          {employee.name[locale]}
        </Who>
        <TaskCard task={d.task} employee={employee} deciding />
      </>
    );
  }
  const name = agents[d.key]?.name ?? building?.employees.find((e) => agentKeyOf(e.profile) === d.key)?.name[locale] ?? '';
  return (
    <>
      <Who agentKey={d.key} onPicked={onPicked}>
        {name}
      </Who>
      <AskCard ask={d.ask} agentName={name} onAnswer={(answer) => answerChatAsk(d.key, d.ask.id, answer)} />
    </>
  );
}

function Who({ agentKey, onPicked, children }: { agentKey: string; onPicked?: () => void; children: ReactNode }) {
  const select = useOfficeStore((s) => s.select);
  return (
    <button
      type="button"
      onClick={() => {
        select(agentKey);
        onPicked?.();
      }}
      className="mb-1 text-xs font-medium text-brand hover:underline"
    >
      {children}
    </button>
  );
}
