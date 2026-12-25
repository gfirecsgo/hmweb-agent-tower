/** HMWEB: small pieces shared by the project queue and the employee panel. */
import { useId, useState, type ReactNode } from 'react';
import type { WorkAction, WorkError } from '../../shared/building.ts';
import { sendWork } from '../data/work.ts';
import { useT } from '../i18n/index.ts';
import { cx } from './ui.tsx';

/** Sends an action and keeps the reason when it is refused. */
export function useWork() {
  const [error, setError] = useState<WorkError | null>(null);
  const [sending, setSending] = useState(false);
  const send = async (action: WorkAction): Promise<boolean> => {
    if (sending) return false;
    setSending(true);
    const reason = await sendWork(action);
    setSending(false);
    setError(reason);
    return reason === null;
  };
  return { send, sending, error };
}

export function WorkFailure({ error }: { error: WorkError | null }) {
  const t = useT();
  return (
    <p role="alert" className={cx('text-xs text-state-error', !error && 'hidden')}>
      {error && t(`work.error.${error}`)}
    </p>
  );
}

const TONES = {
  main: 'border-brand bg-brand text-ink-950 hover:bg-brand/85',
  plain: 'border-ink-600 text-ink-200 hover:border-ink-400 hover:text-ink-100',
  danger: 'border-state-error/50 text-state-error hover:bg-state-error/10',
} as const;

export function Action({ tone = 'plain', type = 'button', ...rest }: { tone?: keyof typeof TONES; type?: 'button' | 'submit'; onClick?: () => void; disabled?: boolean; children: ReactNode }) {
  return <button type={type} {...rest} className={cx('min-h-8 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40', TONES[tone])} />;
}

const BOX = 'w-full min-w-0 rounded-md border border-ink-700 bg-ink-950 px-2.5 py-1.5 text-sm text-ink-100 placeholder:text-ink-400 focus:border-brand/70';

export function TextBox({ label, hint, value, onChange, rows = 1, max }: { label: string; hint?: string; value: string; onChange: (v: string) => void; rows?: number; max: number }) {
  const id = useId();
  const props = { id, value, maxLength: max, className: BOX, 'aria-describedby': hint ? `${id}-h` : undefined, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-ink-300">
        {label}
      </label>
      {rows > 1 ? <textarea rows={rows} {...props} /> : <input type="text" autoComplete="off" {...props} />}
      {hint && (
        <p id={`${id}-h`} className="mt-1 text-[11px] text-ink-400">
          {hint}
        </p>
      )}
    </div>
  );
}

export function Choice({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-ink-300">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cx(BOX, 'truncate')}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
