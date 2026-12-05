// The athletic calendar: one dated year (July to June) shared by every sport a dynasty plays.
// A football-only dynasty keeps its phase-by-phase steps and only reads its dates from here, so
// its results never change. A dynasty with basketball steps week by week instead: each sport
// says when its next step is due, and advancing runs everything due before moving the date on.
import type { World } from './engine';
import * as E from './engine';
import * as PS from './postseason';
import * as FCS from './fcs';
import { hoopsStepper, hoopsEntries, playBeforeDay } from './hoops';
import { FOOTBALL_START, PLAYOFF_FINAL_WEEK, yearStart, earlySigningWeek } from './schedule-rules';
import type { HSport } from './hoops/types';
import * as HSE from './hoops/season';

export type Sport = 'football' | 'mbb';
export const SPORTS: Sport[] = ['football', 'mbb'];
export const SPORT_LABEL: Record<Sport, string> = {
  football: 'Football',
  mbb: 'Basketball',
};
/** One name per sport everywhere: the short form is the full name. */
export const SPORT_SHORT: Record<Sport, string> = SPORT_LABEL;
/** Weeks in an athletic year. Week 0 starts on the Monday of the week holding July 1. */
export const WEEKS = 52;

/** Sports a new dynasty or league can choose. */
export const AVAILABLE_SPORTS: Sport[] = ['football', 'mbb'];
export const sportsOf = (w: Pick<World, 'sports'>): Sport[] =>
  w.sports?.length ? w.sports : ['football'];
export const hasSport = (w: Pick<World, 'sports'>, s: Sport) => sportsOf(w).includes(s);
/** Whether this dynasty steps by calendar week (any sport besides football is on). */
export const calendarMode = (w: Pick<World, 'calendar'>) => !!w.calendar;

export function validSports(list: unknown): Sport[] {
  if (!Array.isArray(list) || !list.length || list.length > 2) throw Error('Choose a sport.');
  const out = SPORTS.filter((s) => list.includes(s));
  if (out.length !== list.length) throw Error('Choose football or basketball.');
  return out;
}

// ---- Dates ------------------------------------------------------------------------------------

// Dates are UTC noon, so every device gets the same calendar whatever its time zone, and the
// local date shown from them is the same day everywhere between UTC-11 and UTC+11.
const DAY = 864e5;
export { yearStart };
export const weekStart = (year: number, week: number) =>
  new Date(+yearStart(year) + week * 7 * DAY);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = (d: Date) => MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate();
/** "Week of Aug 31" style label. */
export const weekLabel = (year: number, week: number) =>
  'Week of ' + shortDate(weekStart(year, week));
/** Saturday of a calendar week: game day, and the date the calendar lists a week under. */
export const weekDay = (year: number, week: number) => new Date(+weekStart(year, week) + 5 * DAY);
/** The date a football game is played: its day within its calendar week (Saturday unless set). */
export const gameDate = (year: number, g: { week: number; day?: number }) =>
  new Date(+weekStart(year, footballWeek(g.week)) + (g.day ?? 5) * DAY);
/** Month (0-11) a calendar week is listed under: its Saturday's. */
export const weekMonth = (year: number, week: number) => weekDay(year, week).getUTCMonth();
export const abs = (year: number, week: number) => year * WEEKS + week;
/** Absolute calendar week a date falls in. */
export function weekOf(d: Date) {
  let year = d.getUTCFullYear();
  if (d < yearStart(year)) year--;
  return abs(year, Math.floor(Math.round((+d - +yearStart(year)) / DAY) / 7));
}
export const fromAbs = (n: number) => ({ year: Math.floor(n / WEEKS), week: n % WEEKS });

// ---- Football on the calendar -----------------------------------------------------------------

/** Football's fixed offseason dates, in weeks from the start of the athletic year. */
export const FOOTBALL_DATES = {
  /** Season settles and seniors leave once the title game is played. */
  settle: 30,
  /** The portal opens the week after the title game. */
  departures: 30,
  /** Transfer portal decisions, on the deadline day of the week February begins. Each
   * football turn needs its own date, so this comes a week after the season settles. */
  transfers: 31,
  development: 31,
  /** National signing day, early February. */
  final: 32,
};
/** Calendar week of football's regular-season week k. Week 1 is the last week of August. */
export const footballWeek = (k: number) => FOOTBALL_START + k;

function playoffRounds(w: World) {
  return E.bracket(w).rounds;
}
/** Calendar week of a playoff round, counting back from the title game in mid-January. */
export function playoffRoundWeek(w: World, round: number) {
  const n = playoffRounds(w).length,
    champ = footballWeek(E.seasonWeeks(w)) + 1;
  return Math.max(champ + 2 + round, PLAYOFF_FINAL_WEEK - (n - 1 - round));
}
/** Calendar week the bowl season opens. */
const bowlSeasonWeek = (w: World) => {
  const dated = (PS.postseasonOf(w)?.bowls || []).filter((g) => g.at !== undefined);
  return dated.length ? Math.min(...dated.map((g) => g.at!)) : footballWeek(E.seasonWeeks(w)) + 2;
};
/** Calendar week of the next unplayed bowl (each bowl has its own date), or of the bowl season's
 * opening Saturday before the bowls are set. */
const bowlWeek = (w: World) => {
  const open = (PS.postseasonOf(w)?.bowls || []).filter((g) => !g.winner && g.at !== undefined);
  return open.length ? Math.min(...open.map((g) => g.at!)) : footballWeek(E.seasonWeeks(w)) + 2;
};
const openRound = (w: World) =>
  playoffRounds(w).findIndex((r) => r.some((g) => g.a && g.b && !g.bye && !g.winner));

/** Calendar week the football season settles: the week after the title game. */
export const footballSettleWeek = (w: World) =>
  Math.max(FOOTBALL_DATES.settle, playoffRoundWeek(w, playoffRounds(w).length - 1) + 1);
/** [year, calendar week] football's offseason review closes: the turn of the athletic year. */
export const reviewCloses = (w: World): [number, number] => [w.year + 1, 0];
/** [year, calendar week] the basketball season settles: its awards, the next ones ahead. */
export function hoopsSettles(w: World): [number, number] {
  const s = w.hoops?.mbb;
  if (!s) return [w.year, FOOTBALL_DATES.settle];
  const list = HSE.events('mbb'),
    at = list.findIndex((e) => e.key === 'awards');
  return [s.step > at ? s.year + 1 : s.year, list[at].wk];
}
/** A [year, calendar week] date as "Jan 24": the Saturday of that week. */
export const dateOf = ([year, week]: [number, number]) => shortDate(weekDay(year, week));
/** Absolute week football's next step is due. */
export function footballDue(w: World): number {
  const base = w.year * WEEKS,
    weeks = E.seasonWeeks(w);
  switch (w.phase) {
    case 'regular':
    case 'early':
      return base + footballWeek(Math.min(w.week, weeks + 1));
    case 'championship':
      return base + footballWeek(weeks) + 1;
    case 'playoff': {
      const bowls = PS.postseasonOf(w)?.bowls || [];
      const round = openRound(w);
      const dates = [];
      if (bowls.some((g) => !g.winner)) dates.push(base + bowlWeek(w));
      if (round >= 0) dates.push(base + playoffRoundWeek(w, round));
      return dates.length ? Math.min(...dates) : base + footballSettleWeek(w);
    }
    case 'departures':
      return base + FOOTBALL_DATES.departures;
    case 'transfers':
      return base + FOOTBALL_DATES.transfers;
    case 'development':
      return base + FOOTBALL_DATES.development;
    case 'final':
      return base + FOOTBALL_DATES.final;
    case 'review':
      return (w.year + 1) * WEEKS;
  }
}
/** Football steps that settle the user's own decisions, so the dynasty stops to review them. A
 * commissioner signs no one: the member schools decide these, so for them they are events. */
export const footballDeadline = (w: World) =>
  !w.commissioner && ['early', 'transfers', 'final'].includes(w.phase);

/** One football step in calendar mode. Unlike the classic flow, the user's playoff game is
 * simulated when its week runs if it wasn't coached, the way regular-season games are. */
function footballStep(w: World) {
  if (w.phase === 'playoff') {
    const now = footballDue(w),
      bowls = PS.postseasonOf(w)?.bowls || [];
    if (bowls.some((g) => !g.winner) && now >= w.year * WEEKS + bowlWeek(w)) {
      E.playBowls(w, now - w.year * WEEKS);
      return;
    }
    // FCS rounds play alongside the FBS rounds; any left after the FBS final play next.
    if (openRound(w) >= 0 || FCS.openRound(w) >= 0) {
      E.playPlayoffRound(w, true);
      return;
    }
  }
  E.advance(w, w.week + 1);
}

// ---- Stepping ---------------------------------------------------------------------------------

/** A sport's place on the calendar: when its next step is due and whether it needs the user. */
export type Stepper = {
  sport: Sport;
  due: (w: World) => number;
  deadline: (w: World) => boolean;
  /** Whether a deadline falls later in this week, after steps that come before it. */
  deadlineAhead?: (w: World, now: number) => boolean;
  step: (w: World) => void;
};
const FOOTBALL: Stepper = {
  sport: 'football',
  due: footballDue,
  deadline: footballDeadline,
  step: footballStep,
};
// Basketball's steppers live in hoops/index.ts and are looked up when needed.
const steppers: Partial<Record<Sport, Stepper>> = { football: FOOTBALL };
const active = (w: World) =>
  sportsOf(w)
    .map((s) => steppers[s] ?? (s === 'football' ? undefined : hoopsStepper(s)))
    .filter((s): s is Stepper => !!s);

export const today = (w: World) =>
  w.calendar ? abs(w.calendar.year, w.calendar.week) : footballDue(w);
export const todayDate = (w: World) => fromAbs(today(w));
/** Day of the current week the calendar stands on, 0 Monday to 6 Sunday. */
export const todayDay = (w: World) => w.calendar?.day ?? 0;

/** Sports whose next step falls on or before today and that wait on the user's decisions. */
export function deadlinesToday(w: World): Sport[] {
  if (!w.calendar) return footballDeadline(w) ? ['football'] : [];
  const now = today(w);
  return active(w)
    .filter((s) => s.due(w) <= now && s.deadline(w))
    .map((s) => s.sport);
}

const MAX_STEPS = 400;
/**
 * Runs everything due by the current week. Deadlines that were already waiting when the step
 * began are resolved (the user has had the chance to review them); a sport that reaches a new
 * deadline during the step stops there while the other sports finish what they can, so the
 * date stops once with every new deadline waiting together and doesn't move.
 * Returns true when every sport finished its work for the week.
 */
function runWeek(w: World): boolean {
  const now = today(w),
    waiting = new Set(deadlinesToday(w));
  for (let guard = 0; guard < MAX_STEPS; guard++) {
    const due = active(w)
      .map((s) => ({ s, at: s.due(w) }))
      .filter((x) => x.at <= now)
      .sort((a, b) => a.at - b.at || SPORTS.indexOf(a.s.sport) - SPORTS.indexOf(b.s.sport));
    const next = due.find((x) => !x.s.deadline(w) || waiting.has(x.s.sport));
    if (!next) return !due.length;
    if (next.s.deadline(w)) waiting.delete(next.s.sport);
    next.s.step(w);
  }
  throw Error('The calendar could not finish this week.');
}
/**
 * On a new date, each sport with a deadline later this week plays the steps before it (the
 * week's games before signing day), so every sport's decisions for the date wait together and
 * the date takes a single stop.
 */
function reachDeadlines(w: World) {
  const now = today(w);
  for (const s of active(w))
    if (s.deadlineAhead?.(w, now))
      for (let i = 0; i < MAX_STEPS && !s.deadline(w) && s.due(w) <= now; i++) s.step(w);
}
/** Whether anything at all happens in an absolute week: a step falls due for some sport. */
function busyWeek(w: World, at: number) {
  return active(w).some((s) => s.due(w) <= at);
}
/**
 * The advance that plays one game and stops right after it, in every sport: the calendar runs
 * through the game's day (`at` is its absolute week, `day` its day) and stops the next morning,
 * so a Sim Game plays that game and nothing past it, from wherever the calendar stands.
 */
export function throughGame(at: number, day: number) {
  const t = at * 7 + day + 1;
  return { type: 'advance' as const, to: Math.floor(t / 7), day: t % 7 };
}
/**
 * Advances the calendar: finishes the current week, then moves to the next week that has
 * anything in it, skipping empty weeks. With `until: 'event'` it keeps going until a deadline
 * waits on the user or the athletic year turns over; with an absolute week it keeps going until
 * that week, stopping early the same way.
 */
export function advanceCalendar(w: World, until: 'week' | 'event' | number = 'week', day?: number) {
  if (!w.calendar) throw Error('This dynasty steps by phase.');
  const startYear = w.calendar.year;
  if (typeof until === 'number' && today(w) >= until) return playBeforeToday(w, day);
  for (let guard = 0; guard < WEEKS * 2; guard++) {
    if (!runWeek(w)) return;
    let next = today(w) + 1;
    const soonest = Math.min(...active(w).map((s) => s.due(w)));
    if (!busyWeek(w, next)) next = Math.max(next, soonest);
    if (typeof until === 'number') next = Math.min(next, Math.max(until, today(w) + 1));
    Object.assign(w.calendar, fromAbs(next));
    delete w.calendar.day;
    reachDeadlines(w);
    if (until === 'week' || deadlinesToday(w).length || w.calendar.year !== startYear) return;
    if (typeof until === 'number' && today(w) >= until) return playBeforeToday(w, day);
  }
}
/**
 * Plays on to the next playoff date and through it: the week of the next round (or the bowls),
 * so the calendar reaches January along with the bracket. Stops early at a deadline.
 */
export function playNextRound(w: World) {
  const at = () =>
    [
      w.phase,
      openRound(w),
      FCS.openRound(w),
      (PS.postseasonOf(w)?.bowls || []).filter((g) => !g.winner).length,
    ].join();
  const start = at();
  for (let i = 0; i < WEEKS && at() === start; i++) {
    advanceCalendar(w, 'week');
    if (deadlinesToday(w).length) return;
  }
}
/** A postseason bracket a player can sim through: the FBS playoff, the FCS playoff or the
 * basketball tournament. */
export type PostseasonBracket = 'fbs' | 'fcs' | 'mbb';
type RoundGame = { round: number; a: string | null; b: string | null; done: boolean };
/** Every game of a bracket with its round, whether both teams are in, and whether it's played. */
export function bracketGames(w: World, which: PostseasonBracket): RoundGame[] {
  if (which === 'mbb') {
    const s = w.hoops?.mbb;
    return (s?.post.ncaa?.games || []).map((g) => ({
      round: g.round,
      a: g.a,
      b: g.b,
      done: !!g.w,
    }));
  }
  const b = which === 'fcs' ? FCS.bracket(w) : E.bracket(w);
  return b.rounds.flatMap((r, round) =>
    r.filter((g) => !g.bye).map((g) => ({ round, a: g.a, b: g.b, done: !!g.winner })),
  );
}
/** Whether a bracket has reached round `round`: every game before it is played. `Infinity`
 * means the champion is crowned. */
export function bracketReached(w: World, which: PostseasonBracket, round: number) {
  const games = bracketGames(w, which);
  return games.length > 0 && games.every((g) => g.round >= round || g.done);
}
/**
 * Plays the calendar on until a bracket reaches a round, the way Sim to Day does: every game of
 * every sport dated before it plays too. Stops early at a deadline that needs the player, or at
 * the end of the athletic year. A football-only dynasty plays its playoff round by round.
 */
export function simulateTo(w: World, which: PostseasonBracket, round: number) {
  if (!bracketGames(w, which).length) throw Error('The bracket isn’t set yet.');
  if (bracketReached(w, which, round)) throw Error('The bracket is already there.');
  const year = w.calendar?.year;
  for (let i = 0; i < WEEKS && !bracketReached(w, which, round); i++) {
    if (!w.calendar) {
      if (w.phase !== 'playoff') return;
      E.playPlayoffRound(w, true);
      continue;
    }
    advanceCalendar(w, 'week');
    if (deadlinesToday(w).length || w.calendar.year !== year) return;
  }
}
/** Plays the calendar on until every bowl is played, with everything else dated before them. */
export function playThroughBowls(w: World) {
  const year = w.calendar!.year,
    left = () => (PS.postseasonOf(w)?.bowls || []).some((g) => !g.winner);
  for (let i = 0; i < WEEKS && left() && w.phase === 'playoff'; i++) {
    advanceCalendar(w, 'week');
    if (deadlinesToday(w).length || w.calendar!.year !== year) return;
  }
}
/**
 * A sim that stops on a day partway through the current week: plays every game before that day
 * (0 Monday) and leaves that day's games and anything later. Deadlines still wait for the week.
 */
function playBeforeToday(w: World, day = 0) {
  if (day <= (w.calendar?.day ?? 0)) return;
  w.calendar!.day = day;
  // Football plays on Saturday, so a Sunday stop plays its week first.
  if (day > 5 && hasSport(w, 'football'))
    for (let i = 0; i < MAX_STEPS && footballDue(w) <= today(w) && !footballDeadline(w); i++)
      footballStep(w);
  for (const s of SPORTS)
    if (s !== 'football' && hasSport(w, s)) playBeforeDay(w, s as HSport, day);
}

/**
 * Football alone, phase by phase: plays on until the absolute week `to`, stopping early at a
 * signing deadline that needs the user or at the end of the athletic year.
 */
export function advanceFootballTo(w: World, to: number) {
  const year = w.year;
  for (let i = 0; i < MAX_STEPS; i++) {
    if (footballDue(w) >= to || w.year !== year || w.phase === 'review') return;
    if (i && footballDeadline(w)) return;
    footballStep(w);
  }
}

/** Puts a dynasty on the calendar, starting the week before football's next step. */
export function startCalendar(w: World) {
  const due = footballDue(w);
  w.calendar = fromAbs(Math.max(abs(w.year, 0), due - 1));
}

// ---- What the calendar screen shows -----------------------------------------------------------

export type CalendarEntry = {
  /** Absolute week. */
  at: number;
  sport: Sport | 'school';
  kind: 'game' | 'deadline' | 'event' | 'postseason';
  title: string;
  /** A game's opponent, drawn with its logo. */
  opponent?: string;
  detail?: string;
  /** Screen to open for it. */
  destination?: 'team' | 'recruiting' | 'school' | 'world' | 'home';
  /** Section of that screen to open, so a link never lands on whatever tab was open last. */
  section?: string;
  /** Day of its week, 0 Monday to 6 Sunday. Saturday (game day) when left out. */
  day?: number;
  /** One of the player's own games, drawn as a matchup tile. */
  game?: CalendarGame;
};
/**
 * Where a calendar entry opens for a commissioner: school events the TV and payout books, the
 * membership window Expansion, and anything on World stays there. A commissioner's calendar holds
 * no program entries (signing days, the portal, a team's offseason): see `entries`.
 */
export function officeDestination(e: Pick<CalendarEntry, 'destination' | 'section'>): {
  view: 'members' | 'conference' | 'world';
  section?: string;
} {
  if (e.destination === 'school') return { view: 'conference', section: 'media' };
  if (e.section === 'membership') return { view: 'members', section: 'expansion' };
  return { view: 'world', section: e.section };
}
/** What a matchup tile shows: where it is played, what kind of game, the opponent's poll rank
 * going in and, once played, the result. */
export type CalendarGame = {
  site: 'home' | 'away' | 'neutral';
  /** Rivalry, Conference, Non-conference, or the event or round's name. */
  tag?: string;
  /** The opponent's current poll rank, for a game still to play. */
  rank?: number;
  result?: 'W' | 'L';
  /** The player's score first. */
  score?: string;
};
const GAME_TAG: Record<string, string> = {
  conference: 'Conference',
  nonconference: 'Non-conference',
  rivalry: 'Rivalry',
  bowl: 'Bowl',
  playoff: 'Playoff',
  championship: 'Championship',
};
/** Signing days and other deadlines fall on a Wednesday. */
export const DEADLINE_DAY = 2;
/** The date an entry falls on. */
export function entryDate(e: Pick<CalendarEntry, 'at' | 'day'>) {
  const { year, week } = fromAbs(e.at);
  return new Date(+weekStart(year, week) + (e.day ?? 5) * DAY);
}

function footballEntries(w: World, year: number): CalendarEntry[] {
  const base = year * WEEKS,
    out: CalendarEntry[] = [],
    weeks = E.seasonWeeks(w),
    current = year === w.year,
    office = officeTeams(w);
  // A commissioner follows the conference: one line a week for its conference games.
  if (current && office)
    for (const [week, games] of byWeek(
      w.season.games.filter((g) => office.has(g.home) && office.has(g.away)),
      (g) => g.week,
    ))
      out.push({
        at: base + footballWeek(week),
        sport: 'football',
        kind: 'game',
        title: conferenceGamesTitle(w, games.length),
        detail: games
          .map((g) =>
            g.winner && g.homeScore !== undefined
              ? g.away + ' ' + g.awayScore + ', ' + g.home + ' ' + g.homeScore
              : g.away + ' at ' + g.home,
          )
          .join(' · '),
        destination: 'world',
        section: 'season',
      });
  else if (current) {
    const ranks = PS.rankMap(w);
    for (const g of w.season.games.filter((g) => g.home === w.user || g.away === w.user)) {
      const home = g.home === w.user,
        opp = home ? g.away : g.home,
        played = !!g.winner && g.homeScore !== undefined,
        rank = ranks.get(opp),
        result =
          g.winner && g.homeScore !== undefined
            ? (g.winner === w.user ? 'W ' : 'L ') +
              (home ? g.homeScore + '–' + g.awayScore : g.awayScore + '–' + g.homeScore)
            : undefined;
      out.push({
        at: base + footballWeek(g.week),
        day: g.day ?? 5,
        sport: 'football',
        kind: 'game',
        title: (home ? 'vs ' : 'at ') + opp,
        opponent: opp,
        detail:
          result ??
          'Week ' +
            g.week +
            (g.kind && g.kind !== 'conference' && g.kind !== 'nonconference' ? ' · ' + g.kind : ''),
        destination: 'world',
        section: 'season',
        game: {
          site: g.neutral ? 'neutral' : home ? 'home' : 'away',
          tag: E.isRivalry(w, w.user, opp)
            ? 'Rivalry'
            : (GAME_TAG[g.kind] ??
              (g.kind ? g.kind[0].toUpperCase() + g.kind.slice(1) : undefined)),
          rank: !played && rank && rank <= 25 ? rank : undefined,
          result: played ? (g.winner === w.user ? 'W' : 'L') : undefined,
          score: played
            ? home
              ? g.homeScore + '–' + g.awayScore
              : g.awayScore + '–' + g.homeScore
            : undefined,
        },
      });
    }
  }
  const early = earlySigningWeek(year, weeks);
  out.push(
    {
      at: base + footballWeek(early),
      sport: 'football',
      kind: 'deadline',
      title: 'Early signing day',
      day: DEADLINE_DAY,
      destination: 'recruiting',
    },
    {
      at: base + footballWeek(weeks) + 1,
      sport: 'football',
      kind: 'postseason',
      title: 'Conference title games',
      destination: 'world',
      section: 'playoff',
    },
    {
      at: base + bowlSeasonWeek(w),
      sport: 'football',
      kind: 'postseason',
      title: 'Bowl season',
      destination: 'world',
      section: 'playoff',
    },
    {
      at: base + 29,
      sport: 'football',
      kind: 'postseason',
      title: 'National championship',
      destination: 'world',
      section: 'playoff',
    },
    {
      at: base + FOOTBALL_DATES.departures,
      sport: 'football',
      kind: 'event',
      title: 'Departures and the transfer portal',
      day: 0,
      destination: 'team',
    },
    {
      at: base + FOOTBALL_DATES.transfers,
      sport: 'football',
      kind: 'deadline',
      title: 'Transfer portal decisions',
      day: DEADLINE_DAY,
      destination: 'recruiting',
    },
    {
      at: base + FOOTBALL_DATES.development,
      sport: 'football',
      kind: 'event',
      title: 'Spring development',
      day: 0,
      destination: 'team',
    },
    {
      at: base + FOOTBALL_DATES.final,
      sport: 'football',
      kind: 'deadline',
      title: 'National signing day',
      day: DEADLINE_DAY,
      destination: 'recruiting',
    },
  );
  return out;
}
/** The members of the conference a commissioner runs, or undefined for an athletic director. */
export function officeTeams(w: World) {
  if (!w.commissioner) return undefined;
  const c = w.conferences.find((c) => c.id === w.commissioner!.conference);
  return c ? new Set(c.teams) : undefined;
}
export function byWeek<G>(games: G[], week: (g: G) => number) {
  const out = new Map<number, G[]>();
  for (const g of games) out.set(week(g), [...(out.get(week(g)) || []), g]);
  return out;
}
export function conferenceGamesTitle(w: World, n: number) {
  const c = w.conferences.find((c) => c.id === w.commissioner?.conference);
  return n + ' ' + (c?.name ?? 'conference') + ' game' + (n === 1 ? '' : 's');
}
function schoolEntries(w: World, year: number): CalendarEntry[] {
  const base = year * WEEKS;
  return [
    {
      at: base,
      sport: 'school',
      kind: 'event',
      title: 'Fiscal year opens',
      // July 1 itself.
      day: (new Date(Date.UTC(year, 6, 1, 12)).getUTCDay() + 6) % 7,
      detail: 'Budgets, sponsors and the new season’s plans.',
      destination: 'school',
    },
    {
      at: base + FOOTBALL_DATES.final + 1,
      sport: 'school',
      kind: 'event',
      title: 'Membership window',
      day: 0,
      detail: w.commissioner
        ? 'Invitations, applications and votes on new members.'
        : 'Conference invitations and moves for the next season.',
      destination: 'world',
      section: 'membership',
    },
  ];
}
/** Everything on the calendar for an athletic year, in date order. A commissioner runs the
 * conference, not a program, so their calendar leaves out the programs' own entries: signing
 * days, the portal and a team's offseason. */
export function entries(w: World, year = todayDate(w).year): CalendarEntry[] {
  const list = [
    ...(hasSport(w, 'football') ? footballEntries(w, year) : []),
    ...schoolEntries(w, year),
    ...hoopsEntries(w, year),
  ].filter((e) => !w.commissioner || (e.destination !== 'team' && e.destination !== 'recruiting'));
  return list.sort(
    (a, b) =>
      a.at - b.at ||
      (a.day ?? 5) - (b.day ?? 5) ||
      ['school', ...SPORTS].indexOf(a.sport) - ['school', ...SPORTS].indexOf(b.sport),
  );
}
