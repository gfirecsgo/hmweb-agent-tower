/** HMWEB: what the office itself found on disk after the work, and the link of the delivery when there is one. */
import type { Task } from '../../shared/building.ts';
import { useLocale, useT } from '../i18n/index.ts';
import { formatBytes } from './fileFacts.ts';

const isUrl = (v?: string) => !!v && /^https?:\/\/\S+$/.test(v.trim());

export function Proof({ task: x }: { task: Task }) {
  const t = useT();
  const locale = useLocale();
  // Only Development writes files. For the others the text of the delivery is all there is.
  if (x.kind !== 'build') return null;
  const link = isUrl(x.fields.link) ? x.fields.link.trim() : undefined;
  return (
    <div className="mt-2 text-xs">
      <p className="text-ink-400">{t(x.proof?.files.length ? 'work.proof.files' : 'work.proof')}</p>
      {x.proof?.files.length ? (
        <ul className="mt-0.5 space-y-0.5 text-ink-200">
          {x.proof.files.map((f) => (
            <li key={f.name} className="break-all">
              {f.name} <span className="text-ink-400">({formatBytes(f.size, locale)})</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-0.5 text-ink-300">{t(x.proof ? 'work.proof.none' : x.by === 'agent' ? 'work.proof.unknown' : 'work.proof.missing')}</p>
      )}
      {link && (
        <a href={link} target="_blank" rel="noreferrer" className="mt-0.5 block break-all text-brand hover:underline">
          {link}
        </a>
      )}
    </div>
  );
}
