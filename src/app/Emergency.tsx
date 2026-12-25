/** HMWEB: one click stops everyone. It only says "stopped" after Hermes confirms. */
import { useState } from 'react';
import { agentKeyOf } from '../../shared/building.ts';
import type { ControlAction } from '../../shared/control.ts';
import { sendControl } from '../data/control.ts';
import { useLocale, useT } from '../i18n/index.ts';
import { useOfficeStore } from '../state/store.ts';
import { IconStop } from './icons.tsx';
import { cx } from './ui.tsx';

export function EmergencyButton() {
  const t = useT();
  const control = useOfficeStore((s) => s.control);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!control || control.emergency.active) return null;
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        disabled={busy}
        title={t('control.stop.title')}
        aria-label={t('control.stop.title')}
        onClick={() => {
          setBusy(true);
          setFailed(false);
          void sendControl('stop').then((ok) => {
            setBusy(false);
            setFailed(!ok);
          });
        }}
        className="flex h-9 items-center gap-1.5 rounded-md border border-state-error/60 px-2.5 text-xs font-semibold text-state-error transition-colors hover:bg-state-error hover:text-ink-950 disabled:opacity-50"
      >
        <IconStop size={16} />
        <span className="hidden whitespace-nowrap lg:inline">{t('control.stop')}</span>
      </button>
      {failed && (
        <p role="alert" className="absolute top-full right-0 z-50 mt-2 w-64 rounded-lg border border-state-error/60 bg-ink-900 p-3 text-xs text-state-error shadow-2xl">
          {t('control.failed.stop')}
        </p>
      )}
    </div>
  );
}

export function EmergencyBanner() {
  const t = useT();
  const locale = useLocale();
  const emergency = useOfficeStore((s) => s.control?.emergency);
  const employees = useOfficeStore((s) => s.building?.employees);
  const agents = useOfficeStore((s) => s.agents);
  /** Somebody was told to stop since the button was pressed. */
  const [told, setTold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!emergency?.active) {
    if (told) setTold(false);
    return null;
  }
  const { stopping, unconfirmed } = emergency;
  if (stopping.length > 0 && !told) setTold(true);
  const names = (profiles: string[]) => profiles.map((p) => employees?.find((e) => e.profile === p)?.name[locale] ?? agents[agentKeyOf(p)]?.name ?? p).join(', ');
  const act = (action: ControlAction) => () => {
    setBusy(true);
    setFailed(false);
    void sendControl(action).then((ok) => {
      setBusy(false);
      setFailed(!ok);
    });
  };
  const waiting = stopping.length > 0;
  const button = 'min-h-8 rounded-md border px-3 py-1 text-xs font-semibold disabled:opacity-50';
  return (
    <section
      aria-label={t('control.stop.title')}
      className={cx('flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2.5', waiting || unconfirmed.length ? 'border-state-waiting/60 bg-state-waiting/10' : 'border-state-error/60 bg-state-error/15')}
    >
      <div className="min-w-0 flex-1 basis-64">
        <p role="status" className="text-sm font-semibold text-ink-100">
          {waiting ? t('control.stopping', { names: names(stopping) }) : unconfirmed.length ? t('control.unconfirmed', { names: names(unconfirmed) }) : t(told ? 'control.stopped' : 'control.idle')}
        </p>
        <p className="mt-0.5 text-xs text-ink-300">{t('control.scope')}</p>
        {emergency.unsaved && <p className="mt-0.5 text-xs text-state-waiting">{t('control.unsaved')}</p>}
        {failed && (
          <p role="alert" className="mt-0.5 text-xs text-state-error">
            {t('control.failed.release')}
          </p>
        )}
      </div>
      {!waiting && unconfirmed.length > 0 && (
        <button type="button" disabled={busy} onClick={act('stop')} className={cx(button, 'border-state-waiting/70 text-state-waiting')}>
          {t('control.retry')}
        </button>
      )}
      <button type="button" disabled={busy || waiting} onClick={act('release')} className={cx(button, 'border-ink-400 text-ink-100')}>
        {t('control.release')}
      </button>
    </section>
  );
}
