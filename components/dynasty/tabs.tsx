'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * The one way to switch sections. Each level has its own look so stacked rows never read alike:
 * level 1 is the screen's game-style tabs (a slanted plate on the pick), level 2 a segmented
 * switch inside a section, level 3 round chips for a pick within that (playoff rounds, years).
 * Rows scroll sideways on narrow screens, with a fade at whichever edge has more.
 */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  label,
  level = 1,
}: {
  items: readonly (readonly [K, React.ReactNode])[];
  value: K;
  onChange: (key: K) => void;
  label: string;
  level?: 1 | 2 | 3;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [edges, setEdges] = useState({ start: false, end: false });
  const measure = () => {
    const el = ref.current;
    if (!el) return;
    setEdges({
      start: el.scrollLeft > 2,
      end: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
    });
  };
  useEffect(() => {
    const el = ref.current;
    const selected = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && selected && el.scrollWidth > el.clientWidth)
      el.scrollTo({ left: selected.offsetLeft - el.clientWidth / 2 + selected.offsetWidth / 2 });
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [value]);
  const move = (e: React.KeyboardEvent, index: number) => {
    const last = items.length - 1,
      next =
        e.key === 'ArrowRight'
          ? index === last
            ? 0
            : index + 1
          : e.key === 'ArrowLeft'
            ? index === 0
              ? last
              : index - 1
            : e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? last
                : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(items[next][0]);
    ref.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div
      className={
        'tabs' +
        (level === 2 ? ' tabs-sub' : level === 3 ? ' tabs-chips' : ' level-1') +
        (edges.start ? ' fade-start' : '') +
        (edges.end ? ' fade-end' : '')
      }
    >
      <div ref={ref} className="tabs-list" role="tablist" aria-label={label} onScroll={measure}>
        {items.map(([key, text], i) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={value === key}
            tabIndex={value === key ? 0 : -1}
            className={value === key ? 'selected' : ''}
            onClick={() => onChange(key)}
            onKeyDown={(e) => move(e, i)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
