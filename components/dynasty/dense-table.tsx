'use client';
import { useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, LayoutGrid, Rows3 } from 'lucide-react';
import { SchoolLogo } from './school-logo';
import { ConferenceLogo } from './alignment-board';
import type * as E from '../../lib/dynasty/engine';
import { money as fmtMoney } from '../../lib/dynasty/engine';

/** A sortable column heading for the compact tables. Clicking the active column flips it. */
export function SortHeader({
  label,
  k,
  sort,
  dir,
  onSort,
  title,
  className,
}: {
  label: ReactNode;
  k: string;
  sort: string;
  dir: 'asc' | 'desc';
  onSort: (k: string) => void;
  title?: string;
  /** 'col-wide' hides the column on phones; the row's detail view still shows it. */
  className?: string;
}) {
  const active = sort === k;
  return (
    <th
      className={className}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      <button className={active ? 'sorted' : ''} onClick={() => onSort(k)} title={title}>
        {label}
        {active && (dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  );
}

/** Cards for browsing, a dense table for scanning hundreds of rows. */
export function DensityToggle({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: 'cards' | 'table') => void;
}) {
  return (
    <div className="density-toggle" role="group" aria-label="Layout">
      <button
        className={value !== 'table' ? 'selected' : ''}
        aria-pressed={value !== 'table'}
        onClick={() => onChange('cards')}
      >
        <LayoutGrid size={14} /> Cards
      </button>
      <button
        className={value === 'table' ? 'selected' : ''}
        aria-pressed={value === 'table'}
        onClick={() => onChange('table')}
      >
        <Rows3 size={14} /> Table
      </button>
    </div>
  );
}

/** Compares two values for a column sort; numbers and text, in the chosen direction. */
export function compareBy<T>(get: (x: T) => number | string | null, dir: 'asc' | 'desc') {
  const sign = dir === 'asc' ? 1 : -1;
  return (a: T, b: T) => {
    const x = get(a),
      y = get(b);
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    // plain comparison, not localeCompare: the same order on every device
    return (
      sign * (typeof x === 'number' && typeof y === 'number' ? x - y : x < y ? -1 : x > y ? 1 : 0)
    );
  };
}

/** How each sortable column reads a row: a number or text to order by. */
export type SortKeys<T> = Record<string, (row: T) => number | string | null>;

/**
 * Sortable columns for a data table. Rows keep their own order until a heading is clicked; a
 * number column sorts high to low first, a text column A to Z, and clicking it again flips it.
 * `head` renders the clickable `th`; plain `th`s stay for columns that don't sort. Columns in
 * `asc` (a rank, a pick number, a year) start low to high.
 */
export function useSort<T>(
  rows: readonly T[],
  keys: SortKeys<T>,
  {
    initial,
    asc = [],
    onChange,
  }: { initial?: { key: string; dir: 'asc' | 'desc' }; asc?: string[]; onChange?: () => void } = {},
) {
  const [state, setState] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(initial ?? null),
    get = state && keys[state.key];
  function onSort(k: string) {
    onChange?.();
    const sample = rows.length ? keys[k](rows[0]) : 0;
    setState((s) =>
      s?.key === k
        ? { key: k, dir: s.dir === 'asc' ? 'desc' : 'asc' }
        : { key: k, dir: typeof sample === 'string' || asc.includes(k) ? 'asc' : 'desc' },
    );
  }
  return {
    rows: get && state ? rows.slice().sort(compareBy(get, state.dir)) : rows.slice(),
    head: (label: ReactNode, k: string, className?: string, title?: string): ReactNode => (
      <SortHeader
        label={label}
        k={k}
        sort={state?.key ?? ''}
        dir={state?.dir ?? 'desc'}
        onSort={onSort}
        className={className}
        title={title}
      />
    ),
  };
}

/** A player's contract in words, every sport: a year's amount and the years left. */
export const contractLabel = (amount: number, years: number) =>
  amount ? fmtMoney(amount) + '/yr · ' + Math.max(0, years) + (years === 1 ? ' yr' : ' yrs') : '—';

/** A player's contract in a roster table, every sport. */
export function ContractCell({ amount, years }: { amount: number; years: number }) {
  return <td className="num col-wide">{contractLabel(amount, years)}</td>;
}

/** One of a row's own buttons: its full label on a wide screen, a one-character mark on a phone
 * so the row fits without scrolling. The label stays the button's accessible name. */
export function RowAction({
  label,
  mark,
  primary,
  disabled,
  title,
  onClick,
}: {
  label: string;
  mark: string;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      className={'small' + (primary ? ' primary' : '')}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="row-action-full">{label}</span>
      <span className="row-action-mark" aria-hidden="true">
        {mark}
      </span>
    </button>
  );
}

/** A player's recruiting stars in a roster table, every sport. */
export function StarsCell({ stars }: { stars?: number }) {
  return (
    <td className="recruit-stars col-wide" aria-label={(stars || 0) + ' stars'}>
      {stars ? '★'.repeat(stars) : '—'}
    </td>
  );
}

/** A table cell's school: its logo and name on one line. */
export function SchoolCell({
  name,
  short,
  compactOnPhone,
}: {
  name: string;
  /** Logo only. */ short?: boolean;
  compactOnPhone?: boolean;
}) {
  return (
    <span className="cell-school" title={short || compactOnPhone ? name : undefined}>
      <SchoolLogo name={name} size={20} />
      {!short && (compactOnPhone ? <span className="desktop-only">{name}</span> : name)}
    </span>
  );
}

/** A table cell's conference: its logo, with its name unless `short`. A conference that no longer
 * exists reads as its name. */
export function ConferenceCell({
  world: w,
  name,
  short,
  conferences = w.conferences,
}: {
  world: E.World;
  name: string;
  short?: boolean;
  /** Another sport's conferences (basketball's), when the name is one of theirs. */
  conferences?: E.Conference[];
}) {
  const c = conferences.find((c) => c.name === name);
  if (!name) return <>—</>;
  return (
    <span className="cell-school" title={short ? name : undefined}>
      {c && <ConferenceLogo conference={c} size={20} />}
      {(!short || !c) && name}
    </span>
  );
}

/** A game's result: W or L, the score, the opponent's logo and which game it was. */
export function ResultCell({
  win,
  score,
  opponent,
  game,
}: {
  win: boolean;
  score: string;
  opponent?: string;
  /** The game's name ("Semifinal", a bowl); phones leave it out. */
  game?: string;
}) {
  return (
    <span className="cell-result">
      <b className={win ? 'w' : 'l'}>{win ? 'W' : 'L'}</b>
      {score}
      {opponent && <SchoolLogo name={opponent} size={18} />}
      {game && <span className="cell-result-game">{game}</span>}
    </span>
  );
}
