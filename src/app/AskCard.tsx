import { useState } from 'react';
import type { TaskAsk } from '../../shared/building.ts';
import { CHAT_MAX_MESSAGE } from '../../shared/chat.ts';
import { useT } from '../i18n/index.ts';
import { askTitle } from './askTitle.ts';
import { AskFacts, FileAsk, Row } from './FileAsk.tsx';
import { cx } from './ui.tsx';

/** From here on the start of the command may be off screen, so the card says how long it is. */
const LONG_COMMAND = 400;
const DENY_ONLY = { empty: 'chat.ask.denyOnly.empty', too_long: 'chat.ask.denyOnly.tooLong', unreadable: 'chat.ask.denyOnly.unreadable' } as const;

/** What the agent is waiting for: a command to approve, or a question to answer. */
export function AskCard({ ask, agentName, onAnswer }: { ask: TaskAsk; agentName: string; onAnswer: (answer: string) => Promise<boolean> }) {
  const t = useT();
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  /** A command has no summary the office can vouch for, so it has to be opened before it can be approved. */
  const [read, setRead] = useState(false);
  const answer = async (value: string) => {
    if (!value.trim() || sending) return;
    setSending(true);
    setFailed(false);
    // On success the card goes away when the agent moves on (ask.closed).
    if (!(await onAnswer(value.trim()))) {
      setSending(false);
      setFailed(true);
    }
  };
  const button = 'rounded-md border px-3 py-1.5 text-xs font-medium disabled:opacity-40';
  const approval = ask.kind === 'approval';
  const file = ask.file;
  const title = t(askTitle(ask));
  return (
    <div role="group" aria-label={title} className="mt-2 w-full rounded-lg border border-state-waiting/60 bg-ink-950 p-3 text-sm">
      <p className="font-medium text-state-waiting">{title}</p>
      {file ? (
        <FileAsk file={file} agentName={agentName} />
      ) : approval ? (
        <>
          <AskFacts>
            <Row label={t('chat.ask.who')}>{agentName}</Row>
            <Row label={t('chat.ask.action')}>{t('chat.ask.action.command')}</Row>
            <Row label={t('chat.ask.target')}>{t('chat.ask.target.command')}</Row>
            <Row label={t('chat.ask.overwrites')}>{t('chat.ask.overwrites.command')}</Row>
            <Row label={t('chat.ask.file.risk')}>{t('chat.ask.risk.command')}</Row>
          </AskFacts>
          <details className="mt-2" onToggle={(e) => e.currentTarget.open && setRead(true)}>
            <summary className="cursor-pointer text-xs font-medium text-brand">{t('chat.ask.file.showCode')}</summary>
            <pre className="mt-1.5 rounded bg-ink-800 p-2 font-mono text-xs break-all whitespace-pre-wrap text-ink-100">{ask.text}</pre>
          </details>
          {!ask.denyOnly && <p className="mt-3 border-t border-ink-700 pt-2 text-xs text-ink-200">{t(read ? 'chat.ask.scope.command' : 'chat.ask.openFirst')}</p>}
        </>
      ) : (
        <p className="mt-1.5 whitespace-pre-wrap text-ink-100">{ask.text}</p>
      )}
      {ask.denyOnly ? (
        <p className="mt-1.5 text-xs font-medium text-state-error">{t(DENY_ONLY[ask.denyOnly])}</p>
      ) : (
        approval && !file && ask.text.length > LONG_COMMAND && <p className="mt-1.5 text-xs font-medium text-state-waiting">{t('chat.ask.long', { n: ask.text.length })}</p>
      )}
      {ask.reason && <p className="mt-1 text-[11px] text-ink-300">{ask.reason}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {approval ? (
          <>
            <button type="button" disabled={sending} onClick={() => void answer('deny')} className={cx(button, 'border-state-error/60 text-state-error')}>
              {t('chat.ask.deny')}
            </button>
            <button type="button" disabled={sending || !!ask.denyOnly || (!file && !read)} onClick={() => void answer('once')} className={cx(button, 'border-brand/70 text-brand')}>
              {t('chat.ask.once')}
            </button>
          </>
        ) : (
          <>
            {ask.options?.map((o) => (
              <button key={o} type="button" disabled={sending} onClick={() => void answer(o)} className={cx(button, 'border-ink-700 text-ink-100')}>
                {o}
              </button>
            ))}
            <input
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, CHAT_MAX_MESSAGE))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void answer(text);
                e.stopPropagation();
              }}
              onKeyUp={(e) => e.stopPropagation()}
              aria-label={t('chat.ask.answer')}
              placeholder={t('chat.ask.answer')}
              className="min-w-0 flex-1 rounded-md border border-ink-700 bg-ink-900 px-2 py-1.5 text-xs text-ink-100"
            />
            <button type="button" disabled={sending || !text.trim()} onClick={() => void answer(text)} className={cx(button, 'border-brand/70 text-brand')}>
              {t('chat.send')}
            </button>
          </>
        )}
      </div>
      {failed && <p className="mt-2 text-xs text-state-error">{t('chat.ask.failed')}</p>}
    </div>
  );
}
