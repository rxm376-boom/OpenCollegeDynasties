'use client';
// Home's quick views, shared by football, basketball and the league office: the to-do strip,
// scoreboards, the poll and a standings snapshot. Each takes rows that are already decided and
// renders nothing when it has nothing to show.
import { SportIcon } from './sport-icon';
import * as CAL from '../../lib/dynasty/calendar';
import * as E from '../../lib/dynasty/engine';
import * as COMM from '../../lib/dynasty/commissioner';
import { ArrowDown, ArrowUp, Building2, ChevronRight, Newspaper } from 'lucide-react';
import { SchoolLogo } from './school-logo';
import { schoolStyle } from './showcase';
import { useState, type ReactNode } from 'react';
import type { HubGame, HubSide, PollRow, StandingRow } from '../../lib/dynasty/hub';
import './styles/home-hub.css';

export type Mark = (name: string) => ReactNode;
export type HubLink = { label: string; onClick: () => void };

/** A team's poll rank beside its name ("No. 4"), in every sport; nothing when unranked. A
 * `division` names a poll other than the main one ("FCS No. 4"). */
export function PollBadge({
  rank,
  poll,
  division,
}: {
  rank?: number;
  poll: string;
  division?: string;
}) {
  return rank ? (
    <small className="rank-badge" title={poll + ' ranking'}>
      {`${division ? division + ' ' : ''}No. ${rank}`}
    </small>
  ) : null;
}

/**
 * The game on Home's stage, in every sport: the school and its opponent with their logos and poll
 * ranks, VS or AT between them, or the final score once it's played. Tapping a side opens it.
 */
export function MatchupHero({
  school,
  opponent,
  home,
  score,
  rank,
  open,
}: {
  school: string;
  opponent: string;
  home: boolean;
  /** The school's score and the opponent's, once played. */
  score?: [number, number];
  /** A side's poll rank badge (or nothing when unranked). */
  rank: (team: string) => ReactNode;
  open: (team: string) => void;
}) {
  return (
    <div className="matchup-large">
      <button onClick={() => open(school)}>
        <SchoolLogo name={school} size={76} />
        <b>{school}</b>
        {rank(school)}
      </button>
      <span className={'versus' + (score ? ' final' : '')}>
        {score ? score[0] + '–' + score[1] : home ? 'VS' : 'AT'}
      </span>
      <button onClick={() => open(opponent)}>
        <SchoolLogo name={opponent} size={76} />
        <b>{opponent}</b>
        {rank(opponent)}
      </button>
    </div>
  );
}

/** A quick-view card: a header with an eyebrow and a link to the full screen. */
export function HubCard({
  title,
  eyebrow,
  link,
  className,
  children,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  link?: HubLink;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={'panel hub-card' + (className ? ' ' + className : '')}>
      <div className="hub-card-head">
        <div>
          {eyebrow && <span className="hub-eyebrow">{eyebrow}</span>}
          <h2>{title}</h2>
        </div>
        {link && (
          <button className="small" onClick={link.onClick}>
            {link.label}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

export type HubTask = {
  key: string;
  title: string;
  detail: string;
  urgent?: boolean;
  /** The task's sport, tagged with its mark when the list mixes sports; school-wide work says so. */
  sport?: CAL.Sport | 'school';
  onClick?: () => void;
};
/**
 * The week's to-dos for Home, the same list in every sport: football, basketball and school-wide
 * work, each tagged with its sport when the dynasty plays more than one.
 */
export function weekTasks(
  w: E.World,
  go: (destination: string, section?: string, sport?: CAL.Sport) => void,
): HubTask[] {
  const mixed = CAL.sportsOf(w).length > 1;
  // a commissioner runs no school: their list is the office's agenda, in every sport, each
  // sport's item opening that sport's page
  if (w.commissioner)
    return COMM.agenda(w)
      .filter((i) => !i.sport || CAL.hasSport(w, i.sport))
      .map((i) => ({
        key: i.id,
        title: i.title,
        detail: i.detail,
        urgent: i.urgent,
        sport: mixed ? i.sport : undefined,
        onClick: i.go === 'office' ? undefined : () => go(i.go, i.section, i.sport),
      }));
  return E.decisionQueue(w).map((d) => ({
    key: d.title,
    // the sport tag names the sport, so the title doesn't repeat it
    title: d.sport
      ? d.title.replace(/^Basketball: (\w)/, (_, c: string) => c.toUpperCase())
      : d.title,
    detail: d.detail,
    sport: mixed
      ? d.school
        ? ('school' as const)
        : ((d.sport ?? 'football') as CAL.Sport)
      : undefined,
    onClick: () => go(d.destination, d.section, d.school ? undefined : (d.sport ?? 'football')),
  }));
}
/** To-dos a phone shows before "Show All": the urgent ones first. */
const PHONE_TASKS = 3;
/** Home's weekly decisions and advance controls, for a school or a conference. */
export function WeekPanel({ tasks, children }: { tasks: HubTask[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const sorted = [...tasks].sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
  return (
    <section
      className={'hub-tasks' + (open ? ' open' : '') + (tasks.length ? '' : ' quiet')}
      aria-label="This week"
    >
      <div className="week-agenda">
        <div className="hub-tasks-head">
          <h2>This week</h2>
          {tasks.length > 0 && (
            <span>{`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`}</span>
          )}
          {tasks.length > PHONE_TASKS && (
            <button
              className="small mobile-only"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? 'Show Fewer' : 'Show All'}
            </button>
          )}
        </div>
        {tasks.length > 0 && (
          <div className="hub-task-list">
            {sorted.map((t) => {
              const body = (
                <>
                  <span>
                    {t.sport && (
                      <i className="hub-task-tag named-sport">
                        {t.sport === 'school' ? (
                          <Building2 size={14} aria-hidden />
                        ) : (
                          <SportIcon sport={t.sport} size={14} />
                        )}
                        {t.sport === 'school' ? 'School' : CAL.SPORT_LABEL[t.sport]}
                      </i>
                    )}
                    <b>{t.title}</b>
                    <small>{t.detail}</small>
                  </span>
                  {t.onClick && <ChevronRight size={18} />}
                </>
              );
              const cls = 'hub-task' + (t.urgent ? ' urgent' : '');
              return t.onClick ? (
                <button key={t.key} className={cls} onClick={t.onClick}>
                  {body}
                </button>
              ) : (
                <div key={t.key} className={cls}>
                  {body}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="week-advance">{children}</div>
    </section>
  );
}

function Side({ s, g, mark }: { s: HubSide; g: HubGame; mark: Mark }) {
  const lost = !!g.winner && g.winner !== s.name;
  return (
    <span className={'hub-side' + (lost ? ' lost' : '')}>
      <i className="hub-rank">{s.rank ?? ''}</i>
      {mark(s.name)}
      <b>{s.name}</b>
      {s.score !== undefined && <em>{s.score}</em>}
    </span>
  );
}

/** A compact scoreboard: two lines a game, ranks and logos, the winner's line in full ink. */
export function HubScoreboard({ games, mark }: { games: HubGame[]; mark: Mark }) {
  return (
    <ol className="hub-scoreboard">
      {games.map((g) => {
        const status = g.winner ? (g.upset ? 'Upset' : 'Final') : g.neutral ? 'Neutral' : '';
        return (
          <li key={g.id} className={g.mine ? 'mine' : ''}>
            <div className="hub-game">
              <span className="hub-sides">
                <Side s={g.away} g={g} mark={mark} />
                <Side s={g.home} g={g} mark={mark} />
              </span>
              <span className="hub-game-meta">
                {status && <b className={g.upset ? 'upset' : ''}>{status}</b>}
                {g.label && <small>{g.label}</small>}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Move({ n }: { n: number | null }) {
  if (n === null) return <span className="hub-move" />;
  if (n === 0) return <span className="hub-move">–</span>;
  return (
    <span className={'hub-move ' + (n > 0 ? 'up' : 'down')}>
      {n > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
      {Math.abs(n)}
    </span>
  );
}

/** The poll: rank, movement, logo, school and record; the reader's schools highlighted. */
export function HubPoll({
  rows,
  extra,
  mark,
  mine,
}: {
  rows: PollRow[];
  extra: PollRow[];
  mark: Mark;
  mine: string[];
}) {
  const line = (r: PollRow) => (
    <li key={r.name} className={mine.includes(r.name) ? 'mine' : ''}>
      <i className="hub-rank">{r.rank}</i>
      <Move n={r.move} />
      {mark(r.name)}
      <b>{r.name}</b>
      <small>{r.record}</small>
    </li>
  );
  return (
    <ol className="hub-list">
      {rows.map(line)}
      {extra.length > 0 && <li className="hub-gap" aria-hidden="true" />}
      {extra.map(line)}
    </ol>
  );
}

/**
 * A conference standings snapshot. `limit` keeps it short; the reader's own school stays in view
 * when it sits below the cut.
 */
export function HubStandings({
  rows,
  mark,
  limit = 8,
}: {
  rows: StandingRow[];
  mark: Mark;
  limit?: number;
}) {
  const shown = rows.slice(0, limit),
    own = rows.findIndex((r) => r.mine),
    extra = own >= limit ? rows[own] : null;
  const line = (r: StandingRow, i: number) => (
    <li key={r.name} className={r.mine ? 'mine' : ''}>
      <i className="hub-rank">{i + 1}</i>
      {mark(r.name)}
      <b>{r.name}</b>
      <span>{r.conf}</span>
      <small>{r.overall}</small>
    </li>
  );
  return (
    <ol className="hub-list hub-standings">
      <li className="hub-list-head" aria-hidden="true">
        <i />
        <b />
        <span>Conf</span>
        <small>All</small>
      </li>
      {shown.map(line)}
      {extra && <li className="hub-gap" aria-hidden="true" />}
      {extra && line(extra, own)}
    </ol>
  );
}

export type HubNewsItem = { key: string; title: string; detail?: string; school?: string };

/** The school a headline is about: the one it names, the first and longest name winning. */
function newsSchool(n: HubNewsItem, names: readonly string[]) {
  if (n.school) return n.school;
  for (const text of [n.title, n.detail ?? '']) {
    let best: { at: number; name: string } | null = null;
    for (const name of names) {
      const at = text.indexOf(name);
      if (at >= 0 && (!best || at < best.at || (at === best.at && name.length > best.name.length)))
        best = { at, name };
    }
    if (best) return best.name;
  }
  return undefined;
}

/**
 * Headlines, newest first, like a sports network's news wall: the top story large on the colors
 * of the school it is about, the rest as tiles led by that school's logo plate. A headline about
 * no one school wears the paper's own mark on its home school's colors.
 */
export function HubNews({
  items,
  schools = [],
  lead = true,
  home,
}: {
  items: HubNewsItem[];
  /** The paper's own school: a headline about no one school wears its colors. */
  home?: string;
  /** Every school's name, to find the school a headline names. */
  schools?: readonly string[];
  /** The first item as the top story. */
  lead?: boolean;
}) {
  return (
    <ul className={'hub-news' + (lead ? ' has-lead' : '')}>
      {items.map((n, i) => {
        const school = newsSchool(n, schools),
          colors = school ?? home;
        return (
          <li
            key={n.key}
            className={(lead && i === 0 ? 'lead' : '') + (colors ? '' : ' no-school')}
            style={colors ? schoolStyle(colors) : undefined}
          >
            <span className="hub-news-plate" aria-hidden="true">
              {school ? (
                <span className="hub-news-logo">
                  <SchoolLogo name={school} size={lead && i === 0 ? 44 : 30} />
                </span>
              ) : (
                <Newspaper size={lead && i === 0 ? 30 : 22} />
              )}
            </span>
            <span className="hub-news-copy">
              <b>{n.title}</b>
              {n.detail && <small>{n.detail}</small>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
