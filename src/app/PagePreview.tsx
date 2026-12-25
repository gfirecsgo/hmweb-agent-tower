/**
 * HMWEB: a page made by an agent, shown without trusting it. The frame has an opaque origin and no permission at all
 * (no scripts, forms, popups or navigation of the office), and its own policy stops every request, even to the office.
 */
import { useRef, useState } from 'react';
import type { Task } from '../../shared/building.ts';
import type { ChatPage } from '../../shared/chat.ts';
import { useT } from '../i18n/index.ts';
import { isolated } from './fileFacts.ts';
import { cx } from './ui.tsx';

const WIDE = 1280;
const button = 'rounded-md border px-3 py-1.5 text-xs font-medium';

export function PagePreview({ page, label }: { page: ChatPage; label: string }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
        className={cx(button, 'mt-2 border-ink-600 text-ink-100')}
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        aria-label={t('chat.ask.page.title', { name: page.name })}
        onClose={() => setOpen(false)}
        // The office has single-key shortcuts and its own Esc.
        onKeyDown={(e) => e.stopPropagation()}
        onKeyUp={(e) => e.stopPropagation()}
        className="m-auto h-[94dvh] max-h-none w-[96vw] max-w-none flex-col overflow-hidden rounded-xl border border-ink-600 bg-ink-900 p-0 text-ink-100 backdrop:bg-black/70 open:flex"
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-700 p-3">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{t('chat.ask.page.title', { name: page.name })}</p>
          {[false, true].map((p) => (
            <button key={String(p)} type="button" aria-pressed={phone === p} onClick={() => setPhone(p)} className={cx(button, phone === p ? 'border-brand/70 text-brand' : 'border-ink-700 text-ink-300')}>
              {t(p ? 'chat.ask.page.mobile' : 'chat.ask.page.desktop')}
            </button>
          ))}
          <button type="button" onClick={() => dialog.current?.close()} className={cx(button, 'border-ink-600 text-ink-100')}>
            {t('chat.ask.page.close')}
          </button>
        </div>
        <p className="px-3 py-1.5 text-[11px] text-ink-300">{t('chat.ask.page.note')}</p>
        {open && <Frame page={page} className={cx('min-h-0 flex-1 bg-white', phone ? 'mx-auto w-[390px] max-w-full' : 'w-full')} />}
      </dialog>
    </>
  );
}

function Frame({ page, className, inert }: { page: ChatPage; className?: string; inert?: boolean }) {
  const t = useT();
  return <iframe sandbox="" srcDoc={isolated(page.content)} title={t('chat.ask.page.title', { name: page.name })} referrerPolicy="no-referrer" className={cx('border-0', className)} inert={inert} />;
}

/** The end of the work: how many writes the approval covered, and the page as it is on disk. Never called ready when the work was cut short. */
export function Written({ written: { count, page }, unfinished }: { written: NonNullable<Task['written']>; unfinished?: boolean }) {
  const t = useT();
  return (
    <div className={cx('mt-2 w-full rounded-lg border bg-ink-950 p-3 text-sm', unfinished ? 'border-state-waiting/50' : 'border-state-delivered/50')}>
      {page && (
        <>
          <p className={cx('font-medium break-words', unfinished ? 'text-state-waiting' : 'text-state-delivered')}>{t(unfinished ? 'chat.ask.page.unfinished' : 'chat.ask.page.ready', { name: page.name })}</p>
          <Thumbnail page={page} />
        </>
      )}
      <p className={cx('text-xs text-ink-300', page && 'mt-2')}>{count === 1 ? t('chat.ask.written.one') : t('chat.ask.written.many', { n: count })}</p>
      {page && <PagePreview page={page} label={t('chat.ask.page.open')} />}
    </div>
  );
}

/** The page at the width of a computer, made small. */
function Thumbnail({ page }: { page: ChatPage }) {
  return (
    <div className="@container mt-2 aspect-[16/10] overflow-hidden rounded bg-white" aria-hidden="true">
      <div className="origin-top-left" style={{ width: WIDE, height: WIDE / 1.6, transform: `scale(calc(100cqw / ${WIDE}px))` }}>
        <Frame page={page} inert className="size-full" />
      </div>
    </div>
  );
}
