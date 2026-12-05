'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Sheet } from './overlay';
import { ActionSlotProvider } from './ui';

/** Wide enough for a list and its detail panel side by side. */
const WIDE = '(min-width: 1101px)';

export function useWide() {
  const [wide, setWide] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches,
  );
  useEffect(() => {
    const m = window.matchMedia?.(WIDE);
    if (!m) return;
    const on = () => setWide(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * A list with a detail panel for the picked row: the table on the left and the panel on the right
 * on a wide screen, the panel as a sheet on a phone. The detail's buttons (`PanelActions`) sit in
 * the panel's heading row, or the sheet's footer on a phone. With nothing picked the panel shows
 * `empty`.
 */
export function ListDetail({
  list,
  detail,
  title,
  close,
  empty,
  heading,
}: {
  list: ReactNode;
  /** The picked row's detail, or null. */
  detail: ReactNode | null;
  /** The picked row's name, for the panel and the phone sheet. */
  title: string;
  close: () => void;
  /** What the panel says before a row is picked. */
  empty: ReactNode;
  /** The panel's heading on a wide screen (the row's logo or icon and name); a phone's sheet
   * carries the title instead, so the detail never repeats it. */
  heading?: ReactNode;
}) {
  const wide = useWide(),
    [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div className="list-detail">
      <div className="list-detail-list">{list}</div>
      {wide ? (
        <aside className="section-card list-detail-panel" aria-label={title || 'Details'}>
          <div className="list-detail-head">
            {detail && heading && <h3 className="named-sport list-detail-heading">{heading}</h3>}
            <span ref={setSlot} className="list-detail-actions" />
            {detail && (
              <button
                type="button"
                className="icon-btn list-detail-close"
                aria-label={'Close ' + title}
                onClick={close}
              >
                <X size={18} />
              </button>
            )}
          </div>
          <ActionSlotProvider value={slot}>
            {detail || <div className="list-detail-empty">{empty}</div>}
          </ActionSlotProvider>
        </aside>
      ) : (
        detail && (
          <Sheet title={title} close={close}>
            <div className="list-detail-sheet">{detail}</div>
          </Sheet>
        )
      )}
    </div>
  );
}
