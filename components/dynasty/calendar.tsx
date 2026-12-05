'use client';
import { FrameContext, PageFrame } from './page-frame';
import { useContext, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AlarmClock,
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Square,
  X,
} from 'lucide-react';
import * as E from '../../lib/dynasty/engine';
import * as CAL from '../../lib/dynasty/calendar';
import * as STOP from '../../lib/dynasty/stops';
import './styles/calendar.css';
import { Facts, Segmented } from './ui';
import { SportIcon } from './sport-icon';
import { MenuTile, MenuTileGrid } from './menu-tile';
import { SchoolLogo, SchoolName } from './school-logo';
import { schoolStyle } from './showcase';
import { contrast, schoolColors } from '../../lib/dynasty/school-colors';

type Destination = NonNullable<CAL.CalendarEntry['destination']>;

/** Months of the athletic year, July first. */
const MONTH_ORDER = [6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dayKey = (d: Date) => d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate();

/** An entry's title; a game names its opponent with the school's logo. */
function EntryTitle({ e, size = 16 }: { e: CAL.CalendarEntry; size?: number }) {
  if (!e.opponent || !e.title.endsWith(e.opponent)) return <>{e.title}</>;
  return (
    <>
      {e.title.slice(0, e.title.length - e.opponent.length)}
      <SchoolName name={e.opponent} size={size} />
    </>
  );
}

/**
 * One of the player's games as a matchup tile in the opponent's colors: their logo, home or
 * away, what kind of game, their rank going in, and the result once it is played.
 */
function MatchupTile({
  e,
  state,
  showSport,
  onOpen,
}: {
  e: CAL.CalendarEntry & { game: CAL.CalendarGame; opponent: string };
  /** past, today or ahead; `fresh` marks a result that came in during a watched sim */
  state: string;
  showSport: boolean;
  onOpen?: () => void;
}) {
  const g = e.game,
    // the tile names a game only when it's special (a rivalry, a bowl), never a plain league game
    tag = g.tag && !/^(non-?)?conference$/i.test(g.tag) ? g.tag : undefined,
    { ink } = schoolColors(e.opponent),
    // the tile deepens away from its text, so the text only gains contrast toward the bottom
    lightInk = contrast(ink, '#000000') > contrast(ink, '#ffffff');
  return (
    <button
      className={
        'calendar-matchup ' + state + (g.result ? ' result-' + g.result.toLowerCase() : '')
      }
      style={
        {
          ...schoolStyle(e.opponent),
          '--matchup-deep': lightInk ? 'var(--shade)' : 'var(--logo-disc)',
        } as CSSProperties
      }
      title={
        e.title + (g.tag ? ' · ' + g.tag : '') + (g.score ? ' · ' + g.result + ' ' + g.score : '')
      }
      disabled={!onOpen}
      onClick={onOpen}
    >
      <span className="calendar-matchup-logo" aria-hidden="true">
        <SchoolLogo name={e.opponent} size={40} />
      </span>
      <span className="calendar-matchup-text">
        <span className="calendar-matchup-site">
          {showSport && e.sport !== 'school' && <SportIcon sport={e.sport} size={12} />}
          {g.site === 'away' ? 'at' : g.site === 'neutral' ? 'Neutral' : 'vs'}
          {g.rank ? <i className="calendar-matchup-rank">{`#${g.rank}`}</i> : null}
        </span>
        <b>{e.opponent}</b>
        {/* a rivalry, a bowl, or the event a neutral-site game belongs to */}
        {tag && <small>{tag}</small>}
      </span>
      {g.result && (
        <span className={'calendar-matchup-result ' + g.result.toLowerCase()}>
          <b>{g.result}</b>
          {g.score}
        </span>
      )}
    </button>
  );
}
const isMatchup = (
  e: CAL.CalendarEntry,
): e is CAL.CalendarEntry & { game: CAL.CalendarGame; opponent: string } =>
  !!e.game && !!e.opponent;

export function SportTag({ sport }: { sport: CAL.Sport | 'school' }) {
  return (
    <span className={'sport-tag sport-' + sport}>
      {sport !== 'school' && <SportIcon sport={sport} size={14} />}
      {sport === 'school' ? 'School' : CAL.SPORT_SHORT[sport]}
    </span>
  );
}

/**
 * The athletic year as a month calendar: a full grid of games and deadlines on wide screens, and
 * a small month grid over that month's list on phones. Opens on today's month.
 * Any later day can be picked and simmed to; the calendar then walks there a day at a time.
 */
export default function CalendarPage({
  world: w,
  go,
  sim,
  watching = null,
  stop,
  busy = false,
}: {
  world: E.World;
  go: (destination: Destination, section?: string, sport?: CAL.CalendarEntry['sport']) => void;
  /** Plays on to a day: an absolute week and its day (0 Monday). Left out where the player
   * can't advance (leagues). */
  sim?: (to: number, day: number) => Promise<void>;
  /** A sim in progress: the day on screen and the day it's headed for, as week × 7 + day. */
  watching?: { at: number; to: number } | null;
  stop?: () => void;
  busy?: boolean;
}) {
  const realNow = CAL.today(w) * 7 + CAL.todayDay(w),
    // the day the calendar stands on, as week × 7 + day; a watched sim moves it
    now = watching ? watching.at : realNow,
    today = Math.floor(now / 7),
    { year } = CAL.fromAbs(CAL.today(w)),
    sports = CAL.sportsOf(w),
    all = CAL.entries(w, year),
    monthOf = (at: number) =>
      MONTH_ORDER.indexOf(
        new Date(
          +CAL.weekStart(year, Math.floor(at / 7) % CAL.WEEKS) + (at % 7) * 864e5,
        ).getMonth(),
      ),
    current = Math.max(0, monthOf(now)),
    // the calendar opens on today's month, where the next deadline is; the player turns it from there
    [page, setPage] = useState(current),
    [picked, setPicked] = useState<Date | null>(null),
    [target, setTarget] = useState<number | null>(null),
    [followed, setFollowed] = useState(now),
    // where a watched sim began: results from there on came in while the player watched
    [runFrom, setRunFrom] = useState<number | null>(null),
    month = MONTH_ORDER[page],
    monthYear = page < 6 ? year : year + 1;
  // A watched sim turns the page as it reaches a new month.
  if (watching && runFrom === null) setRunFrom(watching.at);
  if (!watching && runFrom !== null) setRunFrom(null);
  if (watching && followed !== now) {
    setFollowed(now);
    if (current !== page) setPage(current);
  }
  // Leaving the calendar stops a sim at the day it reached.
  useEffect(() => () => stop?.(), [stop]);
  // A sim that stopped short names the deadline that stopped it.
  const stoppedShort = target !== null && !watching && !busy && realNow < target,
    stoppedBy = stoppedShort ? all.filter((e) => e.at === today && e.kind === 'deadline') : [];
  if (target !== null && !watching && !busy && realNow >= target) setTarget(null);
  const inMonth = all
      .map((e) => ({ e, date: CAL.entryDate(e) }))
      .filter(({ date }) => date.getMonth() === month && date.getFullYear() === monthYear),
    byDay = new Map<number, CAL.CalendarEntry[]>();
  for (const { e, date } of inMonth)
    byDay.set(dayKey(date), [...(byDay.get(dayKey(date)) || []), e]);
  const dayIndex = (d: Date) => (d.getDay() + 6) % 7,
    weekday = (d: Date) => WEEKDAYS[dayIndex(d)],
    posOf = (d: Date) => CAL.weekOf(d) * 7 + dayIndex(d),
    entryPos = (e: CAL.CalendarEntry) => e.at * 7 + (e.day ?? 5),
    state = (e: CAL.CalendarEntry) =>
      (entryPos(e) < now ? 'past' : entryPos(e) === now ? 'today' : 'ahead') +
      (runFrom !== null && entryPos(e) >= runFrom && entryPos(e) < now ? ' fresh' : ''),
    // any later day of this athletic year
    simmable = (d: Date) =>
      !!sim && !watching && posOf(d) > now && CAL.fromAbs(CAL.weekOf(d)).year === year,
    pick = (d: Date, busyDay: boolean) => {
      if (!simmable(d)) return;
      setPicked(picked && dayKey(picked) === dayKey(d) ? null : d);
      setTarget(null);
      if (busyDay && window.matchMedia('(max-width: 760px)').matches)
        document
          .getElementById('cal-day-' + dayKey(d))
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    nowDate = new Date(+CAL.weekStart(year, today % CAL.WEEKS) + (now % 7) * 864e5),
    daysAway = picked ? posOf(picked) - now : 0;
  // Six rows at most: Monday on or before the 1st through the end of the month.
  const first = new Date(monthYear, month, 1, 12),
    start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const days: Date[] = [];
  for (
    let d = new Date(start);
    days.length % 7 || d < first || d.getMonth() === month;
    d.setDate(d.getDate() + 1)
  )
    days.push(new Date(d));
  const thisWeek = (d: Date) => CAL.weekOf(d) === today;
  return (
    <div className="calendar-page">
      <PageFrame title={'Calendar'} detail={<>{`${year}–${String(year + 1).slice(2)}`}</>} />
      <div className="calendar-bar">
        <h2 aria-live="polite">
          {`${MONTH_NAMES[month]} `}
          <span>{monthYear}</span>
        </h2>
        <div className="calendar-nav" role="group" aria-label="Month navigation">
          <button
            className="icon-btn"
            aria-label="Previous month"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button className="small" disabled={page === current} onClick={() => setPage(current)}>
            Today
          </button>
          <button
            className="icon-btn"
            aria-label="Next month"
            disabled={page === 11}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      {sim && (picked || watching || stoppedShort) && (
        <div className={'calendar-sim' + (watching ? ' running' : '')} aria-live="polite">
          {watching ? (
            <>
              <span className="calendar-sim-where">
                <span className="calendar-sim-live" aria-hidden="true" />
                <b>{`${weekday(nowDate)}, ${CAL.shortDate(nowDate)}`}</b>
                <small>
                  {`${Math.max(0, watching.to - watching.at)} ${watching.to - watching.at === 1 ? 'day' : 'days'} to go`}
                </small>
              </span>
              <span className="calendar-sim-actions">
                <button onClick={stop}>
                  <Square size={14} /> Stop
                </button>
              </span>
            </>
          ) : picked ? (
            <>
              <span className="calendar-sim-where">
                <b>{`Sim to ${weekday(picked)}, ${CAL.shortDate(picked)}`}</b>
                <small>{`${daysAway} ${daysAway === 1 ? 'day' : 'days'}`}</small>
              </span>
              <span className="calendar-sim-actions">
                <button className="icon-btn" aria-label="Cancel" onClick={() => setPicked(null)}>
                  <X size={18} />
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    const to = posOf(picked);
                    setPicked(null);
                    setTarget(to);
                    void sim(Math.floor(to / 7), to % 7);
                  }}
                >
                  Sim to Day <ArrowRight size={16} />
                </button>
              </span>
            </>
          ) : (
            <>
              <span className="calendar-sim-where">
                <AlarmClock size={18} aria-hidden="true" />
                <b>Stopped for a deadline</b>
                <small className="named-sport">
                  {stoppedBy.length
                    ? stoppedBy.map((e, i) => (
                        <span key={i} className="named-sport">
                          {sports.length > 1 && e.sport !== 'school' && (
                            <SportIcon sport={e.sport} size={14} />
                          )}
                          {e.title}
                        </span>
                      ))
                    : 'A decision needs you'}
                </small>
              </span>
              <span className="calendar-sim-actions">
                <button onClick={() => setTarget(null)}>OK</button>
              </span>
            </>
          )}
        </div>
      )}
      <div
        className="calendar-grid"
        role="grid"
        aria-label={MONTH_NAMES[month] + ' ' + monthYear}
        data-watching={watching ? true : undefined}
      >
        <div className="calendar-weekdays" role="row">
          {WEEKDAYS.map((d) => (
            <span key={d} role="columnheader">
              {d}
            </span>
          ))}
        </div>
        {Array.from({ length: days.length / 7 }, (_, r) => {
          const row = days.slice(r * 7, r * 7 + 7);
          return (
            <div
              key={r}
              role="row"
              className={'calendar-week' + (thisWeek(row[0]) ? ' this-week' : '')}
            >
              {row.map((d) => {
                const list = d.getMonth() === month ? byDay.get(dayKey(d)) || [] : [],
                  out = d.getMonth() !== month,
                  isToday = !out && posOf(d) === now,
                  canSim = !out && simmable(d),
                  isPicked = !!picked && dayKey(picked) === dayKey(d),
                  inRun = !!watching && !out && posOf(d) > now && posOf(d) <= watching.to;
                return (
                  <div
                    key={dayKey(d)}
                    role="gridcell"
                    className={
                      'calendar-day' +
                      (out ? ' outside' : '') +
                      (list.length ? ' busy' : '') +
                      (isToday ? ' is-today' : '') +
                      (canSim ? ' can-sim' : '') +
                      (isPicked ? ' picked' : '') +
                      (inRun ? ' in-run' : '') +
                      (!out && posOf(d) < now ? ' gone' : '')
                    }
                    // the whole square picks its day; games and deadlines in it keep their links
                    onClick={(ev) => {
                      if (!(ev.target as HTMLElement).closest('.calendar-events button'))
                        pick(d, list.length > 0);
                    }}
                  >
                    {!out && (canSim || list.length) ? (
                      <button
                        className="calendar-daynum"
                        aria-pressed={isPicked}
                        aria-current={isToday ? 'date' : undefined}
                        aria-label={
                          CAL.shortDate(d) +
                          (list.length ? ': ' + list.map((e) => e.title).join(', ') : '')
                        }
                      >
                        {d.getDate()}
                      </button>
                    ) : (
                      <span className="calendar-daynum" aria-current={isToday ? 'date' : undefined}>
                        {d.getDate()}
                      </span>
                    )}
                    {list.length > 0 && (
                      <span className="calendar-dots" aria-hidden="true">
                        {list
                          .slice(0, 3)
                          .map((e, i) =>
                            isMatchup(e) ? (
                              <SchoolLogo key={i} name={e.opponent} size={18} />
                            ) : (
                              <i key={i} className={'sport-' + e.sport} />
                            ),
                          )}
                      </span>
                    )}
                    <ul className="calendar-events">
                      {list.map((e, i) => (
                        <li key={i}>
                          {isMatchup(e) ? (
                            <MatchupTile
                              e={e}
                              state={state(e)}
                              showSport={sports.length > 1}
                              onOpen={
                                e.destination && !watching
                                  ? () => go(e.destination!, e.section, e.sport)
                                  : undefined
                              }
                            />
                          ) : (
                            <button
                              className={
                                'calendar-chip sport-' +
                                e.sport +
                                ' kind-' +
                                e.kind +
                                ' ' +
                                state(e)
                              }
                              title={e.detail ? e.title + ' · ' + e.detail : e.title}
                              disabled={!e.destination || !!watching}
                              onClick={() => e.destination && go(e.destination, e.section, e.sport)}
                            >
                              <b>
                                {e.kind === 'deadline' ? (
                                  <AlarmClock
                                    className="calendar-chip-deadline"
                                    size={14}
                                    aria-label="Deadline"
                                  />
                                ) : (
                                  sports.length > 1 &&
                                  e.sport !== 'school' && <SportIcon sport={e.sport} size={14} />
                                )}
                                <span>
                                  <EntryTitle e={e} />
                                </span>
                              </b>
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {inMonth.length ? (
        <ol className="calendar-list">
          {inMonth.map(({ e, date }, i) => (
            <li
              key={i}
              id={
                i === inMonth.findIndex((x) => dayKey(x.date) === dayKey(date))
                  ? 'cal-day-' + dayKey(date)
                  : undefined
              }
              className={
                'calendar-entry ' + state(e) + ' kind-' + e.kind + (isMatchup(e) ? ' is-game' : '')
              }
            >
              <span className="calendar-date">
                {`${weekday(date)} ${date.getDate()}`}
                {state(e) === 'today' && <b>Today</b>}
              </span>
              {(sports.length > 1 || e.sport === 'school') && <SportTag sport={e.sport} />}
              {isMatchup(e) ? (
                <span className="calendar-what">
                  <MatchupTile
                    e={e}
                    state={state(e)}
                    showSport={false}
                    onOpen={
                      e.destination && !watching
                        ? () => go(e.destination!, e.section, e.sport)
                        : undefined
                    }
                  />
                </span>
              ) : (
                <span className="calendar-what">
                  <b>
                    <EntryTitle e={e} size={20} />
                  </b>
                  {e.detail && <small>{e.detail}</small>}
                </span>
              )}
              {e.destination && !isMatchup(e) && (
                <button
                  className="icon-btn"
                  aria-label={'Open ' + e.title}
                  disabled={!!watching}
                  onClick={() => go(e.destination!, e.section, e.sport)}
                >
                  <ArrowRight size={16} />
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <div className="empty-state calendar-empty">
          <CalendarDays size={28} />
          {` Nothing on the calendar in ${MONTH_NAMES[month]}.`}
        </div>
      )}
    </div>
  );
}

/** Switches which sport's team the screens show. Only appears when a dynasty plays more than one. */
export function SportSwitch({
  world: w,
  sport,
  setSport,
  off = false,
}: {
  world: E.World;
  sport: CAL.Sport;
  setSport: (s: CAL.Sport) => void;
  /** Greyed out on a screen that shows every sport (the Calendar). */
  off?: boolean;
}) {
  const sports = CAL.sportsOf(w),
    due = CAL.deadlinesToday(w);
  if (sports.length < 2) return null;
  return (
    <div className={'sport-switch' + (off ? ' off' : '')} role="group" aria-label="Sport">
      {sports.map((s) => (
        <button
          key={s}
          aria-pressed={!off && s === sport}
          className={'sport-' + s + (!off && s === sport ? ' selected' : '')}
          disabled={off}
          onClick={() => setSport(s)}
        >
          <SportIcon sport={s} size={18} />
          {CAL.SPORT_SHORT[s]}
          {due.includes(s) && <span className="sport-due" aria-label="Decision due" />}
        </button>
      ))}
    </div>
  );
}

/** Which sports a dynasty or league plays, as one card per sport in its color. At least one
 * sport stays on. */
export function SportPicker({
  value,
  onChange,
  hideLegend = false,
  commissioner = false,
  consoleTiles = false,
}: {
  /** Worded for a commissioner, who runs a conference rather than a team. */
  commissioner?: boolean;
  value: CAL.Sport[];
  onChange: (sports: CAL.Sport[]) => void;
  /** Inside a section headed Sports, the legend is for screen readers only. */
  hideLegend?: boolean;
  consoleTiles?: boolean;
}) {
  const footballOn = value.includes('football'),
    hoopsOn = value.includes('mbb'),
    set = (next: CAL.Sport[]) => onChange(CAL.SPORTS.filter((s) => next.includes(s))),
    pickFootball = () => set(footballOn ? ['mbb'] : ['football', ...value]),
    pickHoops = () => set(hoopsOn ? ['football'] : [...value, 'mbb']),
    footballFeatures = commissioner
      ? ['Members’ seasons', 'Title games', 'Bowls', 'FBS and FCS playoffs']
      : ['Recruiting', 'Bowls', 'FBS and FCS playoffs'],
    hoopsFeatures = commissioner
      ? ['Conference tournaments', 'Bracket bids', 'National tournament']
      : ['15-man rosters', 'Conference tournaments', 'National tournament'];
  if (consoleTiles)
    return (
      <MenuTileGrid page="sports">
        <MenuTile
          cover="football"
          title="Football"
          pressed={footballOn}
          disabled={footballOn && !hoopsOn}
          line={<SportFeatures items={footballFeatures} />}
          onClick={pickFootball}
        />
        {CAL.AVAILABLE_SPORTS.includes('mbb') && (
          <MenuTile
            cover="basketball"
            title="Basketball"
            pressed={hoopsOn}
            disabled={hoopsOn && !footballOn}
            line={<SportFeatures items={hoopsFeatures} />}
            onClick={pickHoops}
          />
        )}
      </MenuTileGrid>
    );
  return (
    <fieldset className="choice-group sport-picker">
      <legend className={hideLegend ? 'sr-only' : undefined}>Sports</legend>
      <div className="sport-options">
        <button
          type="button"
          className="sport-parent sport-card sport-football"
          aria-pressed={footballOn}
          disabled={footballOn && !hoopsOn}
          onClick={pickFootball}
        >
          <b className="named-sport">
            <SportIcon sport="football" size={32} />
            Football
          </b>
          <SportFeatures items={footballFeatures} />
        </button>
        {CAL.AVAILABLE_SPORTS.includes('mbb') && (
          <button
            type="button"
            className="sport-parent sport-card sport-mbb"
            aria-pressed={hoopsOn}
            disabled={hoopsOn && !footballOn}
            onClick={pickHoops}
          >
            <b className="named-sport">
              <SportIcon sport="mbb" size={32} />
              Basketball
            </b>
            <SportFeatures items={hoopsFeatures} />
          </button>
        )}
      </div>
    </fieldset>
  );
}

/** What a sport brings, one item per line. */
function SportFeatures({ items }: { items: string[] }) {
  return (
    <span className="sport-features">
      {items.map((t) => (
        <span key={t}>{t}</span>
      ))}
    </span>
  );
}

/** The calendar's advance control: one week, or on to the next decision. Shared by every
 * sport's home screen. */
/** What waits on the person before they advance: each item and how many are left. */
export function AdvanceChecklist({ world: w }: { world: E.World }) {
  const items = E.advanceChecklist(w);
  if (!items.length) return null;
  return (
    <Facts
      items={items.map((x) => ({
        label: x.label,
        value: x.waiting ? x.waiting + ' Waiting' : 'Done',
      }))}
    />
  );
}
/** A stop or deadline the advance bar names: a link to the calendar wherever there is one. */
function StopLink({
  open,
  className,
  title,
  children,
}: {
  open?: () => void;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  return open ? (
    <button
      type="button"
      className={'text-link' + (className ? ' ' + className : '')}
      title={title}
      onClick={open}
    >
      {children}
    </button>
  ) : (
    <span className={className} title={title}>
      {children}
    </span>
  );
}
export function CalendarAdvance({
  world: w,
  busy,
  readOnly,
  run,
}: {
  world: E.World;
  busy: boolean;
  readOnly: boolean;
  run: (a: E.Action) => Promise<void>;
}) {
  const [target, setTarget] = useState<'next' | 'event'>('next'),
    // a stop or deadline named here opens the calendar, where its day and link are
    { calendar } = useContext(FrameContext);
  if (!w.calendar) return null;
  const due = CAL.deadlinesToday(w),
    next = STOP.nextStop(w),
    now = CAL.today(w),
    year = CAL.fromAbs(now).year,
    deadlines = [...CAL.entries(w, year - 1), ...CAL.entries(w, year)].filter(
      (e) => e.kind === 'deadline' && e.at <= now,
    ),
    // each due sport's deadline by name; sports sharing one deadline share its line
    named: { title: string; sports: CAL.Sport[] }[] = [];
  for (const s of due) {
    const title = deadlines.filter((e) => e.sport === s).at(-1)?.title || CAL.SPORT_LABEL[s],
      line = named.find((n) => n.title === title);
    if (line) line.sports.push(s);
    else named.push({ title, sports: [s] });
  }
  // the date is in the header; the bar says what's due or where the next stop is
  return (
    <>
      {(due.length > 0 || next) && (
        <div className="week-advance-note">
          <b>{due.length ? 'Deadline This Week' : 'Next Stop'}</b>
          {due.length ? (
            <div className="sport-names">
              {named.map((n) => (
                <StopLink
                  key={n.title}
                  open={calendar}
                  className="named-sport"
                  title={n.sports.map((s) => CAL.SPORT_LABEL[s]).join(', ')}
                >
                  {n.sports.map((s) => (
                    <SportIcon key={s} sport={s} size={14} />
                  ))}
                  {n.title}
                </StopLink>
              ))}
            </div>
          ) : (
            <StopLink open={calendar}>{next?.title}</StopLink>
          )}
          <AdvanceChecklist world={w} />
        </div>
      )}
      <div className="week-advance-actions">
        <Segmented
          label="How far to advance"
          value={target}
          onChange={setTarget}
          options={[
            ['next', 'One week'],
            ['event', 'To next stop'],
          ]}
        />
        <button
          className="primary"
          disabled={busy || readOnly}
          onClick={() => run({ type: 'advance', until: target === 'event' ? 'event' : 'week' })}
        >
          {due.length ? 'Resolve and advance' : 'Advance'}
          <ArrowRight size={17} />
        </button>
      </div>
    </>
  );
}
