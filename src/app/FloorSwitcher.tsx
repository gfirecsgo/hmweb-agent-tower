/**
 * HMWEB: the building's elevator. A column with the top floor first on larger screens; on
 * phones a row where only the current floor spells its name. Keys 1 to 5 do the same,
 * and 0 steps back to the whole building.
 */
import { useMemo } from 'react';
import { IconBuilding } from './icons.tsx';
import { FLOORS, type FloorId } from '../../shared/building.ts';
import { useT } from '../i18n/index.ts';
import { floorOf, useOfficeStore } from '../state/store.ts';
import { cx } from './ui.tsx';

export function FloorSwitcher({ className }: { className?: string }) {
  const t = useT();
  const floor = useOfficeStore((s) => s.floor);
  const whole = useOfficeStore((s) => s.wholeBuilding && s.viewMode === 'overview');
  const showBuilding = useOfficeStore((s) => s.showBuilding);
  const setFloor = useOfficeStore((s) => s.setFloor);
  const agents = useOfficeStore((s) => s.agents);
  const info = useMemo(() => {
    const out = Object.fromEntries(FLOORS.map((f) => [f, { people: 0, waiting: false }])) as Record<FloorId, { people: number; waiting: boolean }>;
    for (const a of Object.values(agents)) {
      const f = out[floorOf(a)];
      if (a.state !== 'disconnected') f.people += 1;
      if (a.state === 'waiting') f.waiting = true;
    }
    return out;
  }, [agents]);

  return (
    <nav aria-label={t('floor.label')} className={cx('pointer-events-auto', className)}>
      <ul className="flex gap-1 rounded-xl border border-ink-700 bg-ink-950/85 p-1 backdrop-blur-sm sm:flex-col-reverse">
        {FLOORS.map((f, i) => {
          const on = !whole && f === floor;
          const name = t(`floor.${f}`);
          const { people, waiting } = info[f];
          return (
            <li key={f} className={cx(on ? 'min-w-0 flex-1' : 'shrink-0', 'sm:flex-none')}>
              <button
                type="button"
                onClick={() => setFloor(f)}
                aria-current={on ? 'true' : undefined}
                aria-label={[t('floor.go', { n: i + 1, name }), t('floor.people', { n: people }), waiting && t('floor.waiting')].filter(Boolean).join(', ')}
                title={`${name} (${i + 1})`}
                className={cx(
                  'flex h-10 w-full items-center gap-2 rounded-lg px-1.5 text-left text-sm transition-colors sm:h-8',
                  on ? 'bg-brand/15 text-ink-100' : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100',
                )}
              >
                <span
                  className={cx(
                    'relative grid size-7 shrink-0 place-items-center rounded-md border font-semibold sm:size-6 sm:text-xs',
                    on ? 'border-brand bg-brand text-ink-950' : 'border-ink-600',
                  )}
                >
                  {i + 1}
                  {waiting && <span className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-ink-950 bg-state-waiting" />}
                </span>
                <span className={cx('min-w-0 sm:truncate sm:pr-1 max-sm:pr-1 max-sm:text-[11px] max-sm:leading-tight', !on && 'max-sm:hidden')}>{name}</span>
              </button>
            </li>
          );
        })}
        <li className={cx(whole ? 'min-w-0 flex-1' : 'shrink-0', 'max-sm:order-first sm:flex-none')}>
          <button
            type="button"
            onClick={showBuilding}
            aria-current={whole ? 'true' : undefined}
            aria-label={t('floor.building')}
            title={`${t('floor.building')} (0)`}
            className={cx(
              'flex h-10 w-full items-center gap-2 rounded-lg px-1.5 text-left text-sm transition-colors sm:h-8',
              whole ? 'bg-brand/15 text-ink-100' : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100',
            )}
          >
            <span className={cx('grid size-7 shrink-0 place-items-center rounded-md border sm:size-6', whole ? 'border-brand bg-brand text-ink-950' : 'border-ink-600')}>
              <IconBuilding size={14} />
            </span>
            <span className={cx('min-w-0 sm:truncate sm:pr-1 max-sm:pr-1 max-sm:text-[11px] max-sm:leading-tight', !whole && 'max-sm:hidden')}>{t('floor.building')}</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
