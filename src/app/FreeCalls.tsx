/** HMWEB: free calls left today, exactly as OpenRouter reports them. No reading, no number. */
import { useId, useRef, useState } from 'react';
import type { FreeCalls } from '../../shared/control.ts';
import { useLocale, useT } from '../i18n/index.ts';
import { useOfficeStore } from '../state/store.ts';
import { useOutsideClick } from './hooks.ts';
import { cx } from './ui.tsx';

/** Below this share of the day's calls the number turns yellow. */
const LOW = 0.2;
const DAY_MS = 86_400_000;

/** Today's reading, or nothing. The day of OpenRouter turns at midnight UTC: yesterday's numbers say nothing about today. */
const today = (last?: FreeCalls) => (last && Math.floor(last.at / DAY_MS) === Math.floor(Date.now() / DAY_MS) ? last : undefined);

/** Why there is no number at the top. Shown in the settings. */
export function FreeCallsNote() {
  const t = useT();
  const calls = useOfficeStore((s) => s.control?.calls);
  if (!calls || today(calls.last)) return null;
  return (
    <p className="py-2 text-xs text-ink-300">
      {t('control.calls.unknown')}. {calls.error && t(`control.calls.error.${calls.error}`)}
    </p>
  );
}

export function FreeCallsChip() {
  const t = useT();
  const locale = useLocale();
  const calls = useOfficeStore((s) => s.control?.calls);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  useOutsideClick([root], open, () => setOpen(false));
  const last = today(calls?.last);
  if (!calls || !last) return null;
  const time = (ms: number) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(ms);
  const low = last.remaining <= last.limit * LOW;
  const n = { remaining: last.remaining, limit: last.limit };
  const label = last.remaining === 0 ? t('control.calls.none') : t('control.calls', n);
  return (
    <div
      ref={root}
      className="relative hidden shrink-0 sm:block"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        title={label}
        onClick={() => setOpen(!open)}
        className={cx(
          'h-9 rounded-md border px-2.5 text-xs whitespace-nowrap',
          last.remaining === 0 ? 'border-state-error/60 text-state-error' : low ? 'border-state-waiting/60 text-state-waiting' : 'border-ink-700 text-ink-200',
        )}
      >
        <span className="hidden xl:inline">{label}</span>
        <span className="xl:hidden">{last.remaining === 0 ? label : t('control.calls.short', n)}</span>
      </button>
      <div id={id} hidden={!open} className="absolute top-full right-0 z-50 mt-2 w-72 space-y-2 rounded-lg border border-ink-700 bg-ink-900 p-4 text-xs text-ink-200 shadow-2xl shadow-black/60">
        <p className="text-sm font-semibold text-ink-100">{t('control.calls.title')}</p>
        {calls.error && <p className="text-state-waiting">{t(`control.calls.error.${calls.error}`)}</p>}
        <p>{t('control.calls.what')}</p>
            <p className="text-ink-100">{t('control.calls.used', { used: last.used, limit: last.limit, remaining: last.remaining })}</p>
            <p>{t('control.calls.resets', { time: time(Math.ceil(last.at / DAY_MS) * DAY_MS) })}</p>
            <p>{t('control.calls.low')}</p>
            <p className="text-ink-400">{t(calls.error ? 'control.calls.old' : 'control.calls.read', { time: time(last.at) })}</p>
      </div>
    </div>
  );
}
