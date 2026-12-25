/** Number and name of each floor, tied to the building's left edge. Each one is a button that opens the floor. */
import { Overlay } from '../Overlay.tsx';
import { FLOORS, type FloorId } from '../../../shared/building.ts';
import { FLOOR_STYLES } from '../floors.ts';
import { LEDGE, PLAN, storeyY } from './plan.ts';

export interface FloorTag {
  name: string;
  /** Read by screen readers: "Floor 5: Command". */
  label: string;
  /** Something on this floor waits for the director. */
  waiting: boolean;
}

export function FloorTags({ tag, onOpen }: { tag: (floor: FloorId) => FloorTag; onOpen: (floor: FloorId) => void }) {
  return (
    <>
      {FLOORS.map((f, i) => {
        const t = tag(f);
        return (
          <Overlay key={f} position={[PLAN.minX - LEDGE, storeyY(f) + 1.75, PLAN.maxZ + LEDGE]} zIndexRange={[20, 10]}>
            <button type="button" className="floor-tag" style={{ '--accent': FLOOR_STYLES[f].accent } as React.CSSProperties} aria-label={t.label} onClick={() => onOpen(f)}>
              <span className="floor-tag-n">{String(i + 1).padStart(2, '0')}</span>
              <span className="floor-tag-name">{t.name}</span>
              {t.waiting && <span className="floor-tag-wait" aria-hidden />}
              <span className="floor-tag-line" aria-hidden />
            </button>
          </Overlay>
        );
      })}
    </>
  );
}
