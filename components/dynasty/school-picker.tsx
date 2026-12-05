'use client';
import type { Sport } from '../../lib/dynasty/calendar';
import type { TeamRatings } from '../../lib/dynasty/team-ratings';
import { Select } from './ui';
// The one school picker: a search box, a conference filter and tiles for schools with their
// logos. New dynasties, online leagues and anywhere else a player picks a school use it.
import { SchoolLogo } from './school-logo';
import { isValidElement, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, Search } from 'lucide-react';
import { Grade } from './app-parts';
import { Sheet } from './overlay';
import { schoolStyle } from './showcase';
import { isGrade } from '../../lib/dynasty/grades';
import { SportHead, SportRatingCards, TeamRatingDials, type SportStanding } from './sport-grade';

export type PickerSchool = {
  id: string;
  name: string;
  /** City and state, or the conference. */
  detail?: string;
  /** Program strength or a short tag. */
  grade?: string;
  logo: ReactNode;
  /** The conference id the filter matches. */
  group?: string;
  /** Another player has it. */
  taken?: boolean;
  /** More words the search finds it by (a mascot). */
  keywords?: string;
  /** Ratings or grades labeled by the caller. */
  stats?: ReactNode[];
  ratings?: TeamRatings;
};

export type SchoolFilter = ReturnType<typeof useSchoolFilter>;

/** Schools in the order a player reads them: by the name on screen. */
export const byName = <T extends { name: string }>(a: T, b: T) => {
  const x = a.name.toLowerCase(),
    y = b.name.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Search and conference filter state, for a screen that also steps through the filtered list. */
export function useSchoolFilter() {
  const [query, setQuery] = useState(''),
    [group, setGroup] = useState('');
  return {
    query,
    setQuery,
    group,
    setGroup,
    matches: (s: { name: string; group?: string; detail?: string; keywords?: string }) =>
      [s.name, s.detail, s.keywords].join(' ').toLowerCase().includes(query.trim().toLowerCase()) &&
      (!group || s.group === group),
  };
}

export function SchoolPicker({
  schools,
  groups,
  value,
  onPick,
  filter,
  search = 'Find a school…',
  columns,
  cardSport,
}: {
  cardSport?: Sport;
  schools: PickerSchool[];
  /** Conferences to filter by; left out when the list is short or isn't schools. */
  groups?: { id: string; name: string }[];
  value: string;
  onPick: (id: string) => void;
  filter?: SchoolFilter;
  search?: string;
  /** Labels for the stats on each school's tile. */
  columns?: string[];
}) {
  const own = useSchoolFilter(),
    f = filter ?? own,
    shown = schools.filter((s) => f.matches(s));
  return (
    <>
      <div className="school-picker-filters">
        <div className="search-control">
          <Search size={17} />
          <input
            aria-label={search}
            placeholder={search}
            value={f.query}
            onChange={(e) => f.setQuery(e.target.value)}
          />
        </div>
        {groups && groups.length > 1 && (
          <Select
            aria-label="Conference"
            value={f.group}
            onChange={(e) => f.setGroup(e.target.value)}
          >
            <option value="">All conferences</option>
            {groups.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <div className="school-picker" data-card-sport={cardSport}>
        {shown.map((s) => {
          const picked = value === s.id;
          const taken = s.taken && !picked;
          const detail = taken ? 'Taken' : s.detail;
          return (
            <button
              type="button"
              className={picked ? 'chosen' : ''}
              aria-pressed={picked}
              key={s.id}
              disabled={taken}
              onClick={() => onPick(s.id)}
            >
              {s.logo}
              <span className="school-tile-name">
                {s.name}
                {detail && <small>{detail}</small>}
              </span>
              {s.ratings && <TeamRatingDials ratings={s.ratings} />}
              {(s.grade || !!s.stats?.length) && (
                <span className="school-tile-stats">
                  {s.grade && (
                    <span className="school-tile-stat" title="Program strength">
                      {gradeOrTag(s.grade)}
                    </span>
                  )}
                  {s.stats?.map((stat, i) => (
                    <span className="school-tile-stat" key={i}>
                      {stat}
                      {columns?.[i] && <span className="school-tile-stat-label">{columns[i]}</span>}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
        {!shown.length && (
          <p role="status" className="empty-state">
            No schools found
          </p>
        )}
      </div>
    </>
  );
}

const gradeOrTag = (g: string) => (isGrade(g) ? <Grade letter={g} /> : g);
/** The list's class: columns headed by sports take the room of the sport's name. */
const listClass = (base: string, columns?: ReactNode[]) =>
  base +
  (columns ? ' has-columns' : '') +
  (columns?.length && columns.every((c) => isValidElement(c) && c.type === SportHead)
    ? ' sport-columns'
    : '');

/**
 * Schools shown, not picked: a conference's members with their ratings, in the picker's rows.
 */
export function SchoolRows({
  schools,
  columns,
  label,
}: {
  schools: Omit<PickerSchool, 'group' | 'taken' | 'keywords'>[];
  /** Headings for each school's `stats`. */
  columns?: ReactNode[];
  label: string;
}) {
  const style = columns ? ({ '--picker-columns': columns.length } as CSSProperties) : undefined;
  return (
    <div
      className={listClass('school-picker school-rows', columns)}
      style={style}
      role="list"
      aria-label={label}
    >
      {columns && (
        <div className="school-picker-head" aria-hidden="true">
          <span>School</span>
          {columns.map((c, i) => (
            <b key={i}>{c}</b>
          ))}
        </div>
      )}
      {schools.map((s) => (
        <div className="school-row" role="listitem" key={s.id}>
          {s.logo}
          <span>
            {s.name}
            {s.detail && <small>{s.detail}</small>}
          </span>
          {s.grade && <b>{gradeOrTag(s.grade)}</b>}
          {s.stats?.map((v, i) => (
            <b key={i}>{v}</b>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The chosen school as a card in its own colors, with what it brings. */
export function SchoolHero({
  school,
  logo,
  name,
  line,
  stats,
  sports,
  style,
  step,
  stepRoom,
  actions,
}: {
  /** The school whose colors the card wears; empty for a neutral card. */
  school: string;
  /** A logo image's address, or the mark to show. */
  logo?: string | ReactNode;
  name: string;
  line?: ReactNode;
  stats?: [string, ReactNode][];
  /** A strength card per sport, above the stats. */
  sports?: SportStanding[];
  /** Colors for a card that isn't one school's (a conference's). */
  style?: CSSProperties;
  /** Arrows that step to the previous or next school in the list. */
  step?: (d: number) => void;
  /** Keep the arrows' room without them, so it lines up beside a card that has them. */
  stepRoom?: boolean;
  /** Buttons on the card, such as opening the full school card. */
  actions?: ReactNode;
}) {
  const room = !!step || stepRoom;
  return (
    <div
      className={'school-hero' + (room ? '' : ' no-steps')}
      style={style ?? (school ? schoolStyle(school) : undefined)}
    >
      {!step && room && <span />}
      {step && (
        <button
          type="button"
          className="school-hero-step"
          aria-label="Previous school"
          onClick={() => step(-1)}
        >
          <ArrowLeft size={18} />
        </button>
      )}
      <div className="school-hero-body" key={school}>
        {typeof logo === 'string' ? (
          <img className="school-logo" src={logo} alt="" width={112} height={112} />
        ) : (
          logo
        )}
        <h2>{name}</h2>
        {line && <p>{line}</p>}
        {!!sports?.length && <SportRatingCards list={sports} />}
        {!!stats?.length && (
          <dl>
            {stats.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {actions && <div className="action-row school-hero-actions">{actions}</div>}
      </div>
      {!step && room && <span />}
      {step && (
        <button
          type="button"
          className="school-hero-step"
          aria-label="Next school"
          onClick={() => step(1)}
        >
          <ArrowRight size={18} />
        </button>
      )}
    </div>
  );
}

/**
 * A school choice inside a form or a filter bar: the picked school, which opens the school picker
 * in a sheet. `none` names the empty choice when there is one ("All schools").
 */
export function SchoolField({
  label,
  value,
  schools,
  onChange,
  none,
  placeholder = 'Choose…',
  detail,
  groups,
  groupOf,
  disabled,
}: {
  label: string;
  /** Shown before anything is picked, when there is no `none` choice. */
  placeholder?: string;
  value: string;
  schools: string[];
  onChange: (school: string) => void;
  none?: string;
  /** A line under each school in the list (its conference). */
  detail?: (school: string) => string | undefined;
  /** Conferences to filter the list by, and each school's conference id. */
  groups?: { id: string; name: string }[];
  groupOf?: (school: string) => string | undefined;
  /** Shown but not changeable (a conference game's opponent). */
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="school-field"
        disabled={disabled}
        aria-label={label + ': ' + (value || none || 'none')}
        onClick={() => setOpen(true)}
      >
        {value ? <SchoolLogo name={value} size={24} /> : null}
        <span>{value || none || placeholder}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <Sheet title={label} close={() => setOpen(false)}>
          {none && (
            <button
              type="button"
              className={'school-field-none' + (value ? '' : ' chosen')}
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              {none}
            </button>
          )}
          <SchoolPicker
            schools={schools
              .map((n) => ({
                id: n,
                name: n,
                detail: detail?.(n),
                group: groupOf?.(n),
                logo: <SchoolLogo name={n} size={36} />,
              }))
              .sort(byName)}
            groups={groups}
            value={value}
            onPick={(id) => {
              onChange(id);
              setOpen(false);
            }}
          />
        </Sheet>
      )}
    </>
  );
}
