/** HMWEB: what the office itself compared and checked after Development. No AI in here. */
import type { ChainChange, ChainCheck, ChainReport } from '../../shared/building.ts';
import { visible } from '../../shared/chat.ts';
import { useT } from '../i18n/index.ts';
import { cx } from './ui.tsx';

export function WhatChanged({ report: r }: { report: ChainReport }) {
  const t = useT();
  const fresh = r.checks.filter((c) => !c.old);
  const old = r.checks.filter((c) => c.old);
  return (
    <>
      {!r.compared && <span className="block text-xs text-state-waiting">{t('crew.report.nocopy')}</span>}
      {r.compared && r.late && <span className="block text-xs text-state-waiting">{t('crew.report.late')}</span>}
      {r.changes.map((c) => (
        <Change key={c.name} change={c} />
      ))}
      {fresh.length > 0 ? <Checks label={t('crew.checks')} checks={fresh} /> : <p className="mt-1.5 text-xs text-ink-300">{t('crew.checks.none')}</p>}
      {old.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-xs text-ink-300 hover:text-ink-100">{t('crew.checks.old', { n: old.length })}</summary>
          <Checks checks={old} />
        </details>
      )}
    </>
  );
}

function Change({ change: c }: { change: ChainChange }) {
  const t = useT();
  const n = Math.max(c.added, c.removed);
  return (
    <div className="mt-0.5">
      <p>
        <strong className="font-semibold break-all">{visible(c.name)}</strong>: {t(`crew.change.${c.kind}${(c.kind === 'new' || c.kind === 'changed') && n === 1 ? '.one' : ''}`, { n })}
      </p>
      {c.kind === 'changed' && c.diff && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-medium text-brand">{t('crew.change.show')}</summary>
          <pre tabIndex={0} aria-label={t('crew.change.label', { name: c.name })} className="mt-1 max-h-56 overflow-auto rounded border border-ink-700 bg-ink-900 p-2 font-mono text-[11px] whitespace-pre-wrap break-words text-ink-300">
            {c.diff.split('\n').map((line, i) => (
              <DiffLine key={i} line={line} />
            ))}
          </pre>
          {c.cut && <p className="mt-1 text-xs text-state-waiting">{t('crew.change.cut')}</p>}
        </details>
      )}
    </div>
  );
}

function DiffLine({ line }: { line: string }) {
  const t = useT();
  const text = visible(line.slice(2));
  if (line.startsWith('@ ')) return <span className="block text-ink-400">{t('crew.change.line', { n: text })}</span>;
  const sign = line.startsWith('- ') ? 'was' : line.startsWith('+ ') ? 'now' : undefined;
  if (!sign) return <span className="block">{visible(line)}</span>;
  return (
    <span className={cx('block', sign === 'was' ? 'text-state-error' : 'text-state-delivered')}>
      <span className="font-sans font-medium">{t(`crew.change.${sign}`)} </span>
      {text}
    </span>
  );
}

function Checks({ label, checks }: { label?: string; checks: readonly ChainCheck[] }) {
  const t = useT();
  return (
    <div className="mt-1.5 text-xs">
      {label && <p className="text-state-waiting">{label}</p>}
      <ul className="list-disc pl-4">
        {checks.map((c, i) => (
          <li key={i} className={cx('break-words', c.code === 'secret' && !c.old && 'font-medium text-state-error')}>
            {visible(c.file)}
            {c.line ? `, ${t('crew.change.line', { n: c.line })}` : ''}: {t(`crew.check.${c.code}`, { detail: visible(c.detail ?? '') })}
          </li>
        ))}
      </ul>
    </div>
  );
}
