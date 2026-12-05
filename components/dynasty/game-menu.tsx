'use client';
import type { ReactNode } from 'react';
import { ChevronRight, Pencil } from 'lucide-react';
import { useGameSound } from './experience';

/** One row of the pause menu: a label (and an optional line under it) on the left, the current
 * value and a chevron on the right. A row with `on` is a switch. Rows that can't be used right now
 * are left out by the caller, never shown greyed out. */
export type MenuRow = {
  label: string;
  hint?: string;
  icon?: ReactNode;
  value?: ReactNode;
  on?: boolean;
  href?: string;
  onClick?: () => void;
};
export type MenuGroup = { title: string; rows: (MenuRow | false | null | undefined)[] };

function Row({ row }: { row: MenuRow }) {
  const body = (
    <>
      {row.icon && (
        <span className="menu-row-icon" aria-hidden="true">
          {row.icon}
        </span>
      )}
      <span className="menu-row-text">
        <b>{row.label}</b>
        {row.hint && <small>{row.hint}</small>}
      </span>
      {row.on !== undefined ? (
        <span className="menu-row-switch" data-on={row.on} aria-hidden="true" />
      ) : (
        <>
          {row.value && <span className="menu-row-value">{row.value}</span>}
          <ChevronRight className="menu-row-chevron" size={18} aria-hidden="true" />
        </>
      )}
    </>
  );
  if (row.href)
    return (
      <a className="menu-row" href={row.href} target="_top">
        {body}
      </a>
    );
  return (
    <button
      type="button"
      className="menu-row"
      onClick={row.onClick}
      {...(row.on !== undefined ? { role: 'switch', 'aria-checked': row.on } : {})}
    >
      {body}
    </button>
  );
}

/** The dynasty pause menu: what you're playing on top, then short labelled groups of rows. */
export function GameMenu({ head, groups }: { head?: ReactNode; groups: MenuGroup[] }) {
  return (
    <div className="game-menu">
      {head && <div className="game-menu-head">{head}</div>}
      {groups.map((g) => {
        const rows = g.rows.filter((r): r is MenuRow => !!r);
        if (!rows.length) return null;
        return (
          <section key={g.title} className="game-menu-group" aria-label={g.title}>
            <h3>{g.title}</h3>
            <div className="game-menu-rows">
              {rows.map((r) => (
                <Row key={r.label} row={r} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Sound on or off, live, for the Sound & music row. */
export function SoundValue() {
  const { prefs } = useGameSound();
  return <>{prefs.enabled ? 'On' : 'Off'}</>;
}
/** The dynasty's name at the top of the menu, renamed in place: tap, type, done. */
export function DynastyName({ name, rename }: { name: string; rename: (name: string) => void }) {
  function commit(input: HTMLInputElement) {
    const next = input.value.trim();
    if (!next) input.value = name;
    else if (next !== name) rename(next);
  }
  return (
    <label className="game-menu-name">
      <span className="sr-only">Dynasty name</span>
      <input
        defaultValue={name}
        maxLength={80}
        enterKeyHint="done"
        onBlur={(e) => commit(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <Pencil size={15} aria-hidden="true" />
    </label>
  );
}
