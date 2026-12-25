/** HMWEB: what a file write does, in plain words, before any code. */
import type { ReactNode } from 'react';
import { visible, type ChatFileAsk } from '../../shared/chat.ts';
import { useLocale, useT } from '../i18n/index.ts';
import { PagePreview } from './PagePreview.tsx';
import { formatBytes, outsideHosts, runsScripts } from './fileFacts.ts';

export function FileAsk({ file: f, agentName }: { file: ChatFileAsk; agentName: string }) {
  const t = useT();
  const locale = useLocale();
  const bytes = (n: number) => formatBytes(n, locale);
  const incoming = f.content ?? f.to ?? '';
  const hosts = outsideHosts(incoming);
  const size =
    f.size === undefined ? t('chat.ask.file.size.unknown') : f.before === undefined ? bytes(f.size) : t('chat.ask.file.size.change', { before: bytes(f.before), after: bytes(f.size) });
  return (
    <>
      {f.action === 'replace' && <p className="mt-2 rounded border border-state-error/60 px-2 py-1.5 text-xs font-medium text-state-error">{t('chat.ask.file.overwrite', { name: f.name })}</p>}
      <AskFacts>
        <Row label={t('chat.ask.who')}>{agentName}</Row>
        <Row label={t('chat.ask.action')}>{t(`chat.ask.action.${f.action}`)}</Row>
        <Row label={t('chat.ask.file.name')}>
          <strong className="font-semibold break-all">{f.name}</strong>
        </Row>
        <Row label={t('chat.ask.file.folder')}>
          <span className="break-all" title={f.path}>{f.path.slice(0, -f.name.length) || f.root}</span>
        </Row>
        <Row label={t('chat.ask.file.size')}>{size}</Row>
        <Row label={t('chat.ask.file.change')}>
          {t(f.action === 'edit' && f.all ? 'chat.ask.file.change.editAll' : `chat.ask.file.change.${f.action}`)}
          {f.lines && f.action !== 'new' && ` ${t('chat.ask.file.lines', f.lines)}`}
        </Row>
        <Row label={t('chat.ask.overwrites')}>{t(f.action === 'new' ? 'chat.ask.overwrites.no' : `chat.ask.overwrites.${f.action}`)}</Row>
        <Row label={t('chat.ask.file.risk')}>
          {t(`chat.ask.file.risk.${f.action}`)}
          {runsScripts(incoming) && ` ${t('chat.ask.file.scripts')}`}
          {hosts.length > 0 && ` ${t('chat.ask.file.external', { hosts: hosts.join(', ') })}`}
        </Row>
      </AskFacts>
      {f.hidden && <p className="mt-2 text-xs font-medium text-state-error">{t('chat.ask.file.hidden')}</p>}
      <details className="mt-2">
        <summary className="cursor-pointer text-xs font-medium text-brand">{t('chat.ask.file.showCode')}</summary>
        {f.from !== undefined && <Code label={t('chat.ask.file.before')} text={f.from} />}
        {f.to !== undefined && <Code label={t('chat.ask.file.after')} text={f.to} />}
        {f.content !== undefined && <Code label={f.action === 'edit' ? t('chat.ask.file.whole') : undefined} text={f.content} />}
      </details>
      {f.page && f.content !== undefined && <PagePreview page={{ name: f.name, content: f.content }} label={t('chat.ask.page.preview')} />}
      <p className="mt-3 border-t border-ink-700 pt-2 text-xs text-ink-200">{t('chat.ask.file.scope', { agent: agentName, folder: f.rootName })}</p>
    </>
  );
}

/** The summary of a request, always before any code. */
export function AskFacts({ children }: { children: ReactNode }) {
  return <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">{children}</dl>;
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-400">{label}</dt>
      <dd className="text-ink-100">{children}</dd>
    </>
  );
}

function Code({ label, text }: { label?: string; text: string }) {
  return (
    <figure className="mt-1.5">
      {label && <figcaption className="mb-1 text-[11px] text-ink-300">{label}</figcaption>}
      <pre tabIndex={0} className="max-h-64 overflow-auto rounded bg-ink-800 p-2 font-mono text-xs break-all whitespace-pre-wrap text-ink-100">{visible(text)}</pre>
    </figure>
  );
}
