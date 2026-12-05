import BASE from './football-baseline.json';
import { isRivalry, gateRevenue } from './matchups';
import { executionAdjustment } from './football-execution';
import { routeAssignment, coverageWindow } from './passing-matchups';
import { appearanceWithoutPortrait, type PlayerAppearance } from './player-appearance';
import type { World, Game } from './engine';
import { roster, seeded, schoolOf, schoolFact } from './engine';
import { dayWind, density, gameWeather, type Weather } from './weather';
import * as FC from './live/football-contest';
import * as FV from './live/football-value';
import { DROP_UNDER, FOUL_NAME, FOUL_RULE, yardsText, type Foul } from './live/football';
import { freshness, rest, versus } from './live/body';
import {
  FILM,
  KICK_FILM,
  FAKE_FILM,
  KICK_BINS,
  HURRY_THROW,
  offenseClass,
  defenseClass,
  situationOf,
  type Situation,
} from './live/football-film';
import { SPECIAL } from './plays';
import { PASS } from './plays/passes';
import { SKILLS, skillOf, type Skill } from './ratings';
import { isFcs } from './divisions';
import type { TeamScheme } from './schemes';
import { byDepthPreference, teamScheme, schemeFit } from './schemes';
import { staffOf, unitGameDay } from './staff';
import {
  FOOTBALL_PLAYS,
  FOOTBALL_DEFENSE,
  playOf,
  callOf,
  playsFor,
  callsFor,
  type Play,
  type Defense,
} from './playbook';
import {
  emptyStats,
  add,
  stat,
  type Vector,
  type Line,
  type GameBox,
  STAT_KEYS,
} from './statistics';
import * as DM from './det-math';
export { FOOTBALL_PLAYS, FOOTBALL_DEFENSE } from './playbook';
export const FOOTBALL_BASELINE = BASE;
export type Athlete = {
  appearance?: PlayerAppearance;
  id: string;
  name: string;
  position: string;
  ability: number;
  /** Every football rating (see ratings.ts), by slot. */
  ratings: number[];
  fit: number;
  height?: number;
  weight?: number;
};
export type SimTeam = {
  name: string;
  coach: number;
  /** Game-day quality of each unit's staff: the coordinator calls it, the head coach oversees. */
  offenseCoach?: number;
  defenseCoach?: number;
  plan: TeamScheme;
  players: Athlete[];
};
export type PlayEvent = {
  credits?: [string, string, number, number][];
  n: number;
  quarter: number;
  clock: number;
  offense: string;
  defense: string;
  spot: number;
  down: number;
  distance: number;
  offenseCall: string;
  defenseCall: string;
  type: string;
  gain: number;
  text: string;
  homeScore: number;
  awayScore: number;
  afterSpot: number;
  afterDown: number;
  afterDistance: number;
  afterPossession: string;
  player?: string;
  target?: string;
};
export type Match = {
  rivalry?: boolean;
  neutral?: boolean;
  version: 1;
  engine: 'plays-v1';
  id: string;
  year: number;
  week: number;
  home: string;
  away: string;
  user: string;
  playoff: boolean;
  seed: string;
  cursor: number;
  homeScore: number;
  awayScore: number;
  quarter: number;
  clock: number;
  /** Live regulation seconds per quarter; older matches use NCAA regulation time. */
  liveQuarter?: 300 | 900;
  possession: string;
  spot: number;
  down: number;
  distance: number;
  phase: 'kickoff' | 'scrimmage' | 'try' | 'final';
  timeouts: Record<string, number>;
  teams: Record<string, SimTeam>;
  stats: Record<string, Line>;
  unassigned: Record<string, Vector>;
  events: PlayEvent[];
  personnel?: Record<string, string[]>;
  /** Live games: yards off the middle of the field the next snap from scrimmage comes from (the
   *  hash or between them, where the last play ended), for the staff's read of a field goal. */
  hash?: number;
  clockRunning: boolean;
  openingReceiver: string;
  halfReceiver: string;
  /** Where the home team attacks in the first quarter: the goal the toss gave it (+x unless the
   *  toss said otherwise; `attackOf`). */
  homeFirst: 1 | -1;
  twoMinute: string[];
  otRound: number;
  otPossessions: number;
  otFirst: string;
  /** Who won the overtime toss (the visitors call it): their choice in the odd periods, the
   *  other's in the even ones. */
  otToss?: string;
  /** The defense's fouls in a row that halved the distance to its goal, and whose (NCAA unfair
   *  acts: warned at the second, the score awarded at the third). */
  halving?: { on: string; n: number };
  tryTeam: string;
  kickTeam: string;
  possessions: Record<string, number>;
  /** The unit both staffs sent out as this drive began (`decided`, weighed in `beginDrive`). */
  bench?: number;
  snaps: Record<string, number>;
  penalties: Record<string, { count: number; yards: number }>;
  untimedDown?: boolean;
  /** Live games: a walk-off after the play left the ball this far past its whole-yard `spot`
   *  (half the distance to a goal is to the inch), for the next snap (`SnapSetup.mark`). */
  mark?: number;
  /** The schools that have called a timeout since the last snap: a school can't call two in
   *  one dead ball. */
  timedOut?: string[];
  readyDelay?: number;
  /** The clock runs again from the referee's ready signal, not from the whistle (live games). */
  onReady?: boolean;
  /** The play clock starts at the ready signal too: 25 seconds from it, after a foul's walk-off
   *  (live games, NCAA's 25-second clock), where it is otherwise 40 from the whistle. */
  shortClock?: boolean;
  pendingCredits?: [string, string, number, number][];
  committed?: boolean;
  /** The next kickoff is the free kick after a safety, from the kicking team's 20. */
  freeKick?: boolean;
  /** Yards a foul carried over from a scoring play moves the next kickoff, toward the receiving
   *  team's goal (back toward the kicking team's own when it was the kicking team's). */
  kickShift?: number;
  /** The league's average starter at each position, skill by skill (`leagueNorms`): what a
   *  rating counts against where no one man stands across from it (a throw, a catch, a kick). */
  norms: Norms;
  /** The game's weather, the same all game. */
  weather: Weather;
  /** The crowd in the stands: how loud it is for the visitors. */
  crowd: number;
  /** Each player's energy left in this game, by id (1 fresh; a player not in it is fresh). */
  energy: Record<string, number>;
  /** The players disqualified in this game (targeting), by id: none of them plays again in it;
   *  and the ones sitting its first half (`sitting`), till the half. */
  ejected: string[];
  /** The players sitting this game's first half for targeting in the second half of their last. */
  sitting?: string[];
  /** The players ejected in this game's second half: they sit the next game's first half. */
  sitNext?: string[];
  /** How worn down each player is this game, by id (0 fresh, missing fresh): the work of the
   *  snaps he has played, which his breath between snaps can't give back (`wearOut`). */
  wear: Record<string, number>;
};
export type Choices = {
  special?: 'onside' | 'deep' | 'squib';
  conversion?: 'one' | 'two' | 'two-run';
  offense?: string;
  defense?: string;
  tempo?: 'slow' | 'normal' | 'hurry';
};
const cap = (x: number, a = 0, b = 100) => Math.max(a, Math.min(b, x));
const yards = (n: number) => n + (n === 1 ? ' yard' : ' yards');
const ix = Object.fromEntries(STAT_KEYS.map((k, i) => [k, i])) as Record<
  (typeof STAT_KEYS)[number],
  number
>;
/** Home field: execution edge for the home offense, worth roughly a 57% home win rate. */
const HOME_EDGE = 0.9;
const other = (m: Match, s = m.possession) => (s === m.home ? m.away : m.home);
const score = (m: Match, s: string) => (s === m.home ? m.homeScore : m.awayScore);
/** Where run-game gaps level off: a line's blocking edge past 6 points adds little; a back's
 * vision, speed and power keep counting further, so a great runner still shows. */
const RUN_EDGE = 6,
  BACK_EDGE = 30,
  /** Where a receiver's separation edge over his defender levels off. */
  PASS_EDGE = 8;
/** How often a clean throw short of 16 yards, by the average starter into the average coverage,
 *  is picked off: deep and pressured throws raise it to the league's 2.3% an attempt. */
const CLEAN_PICK = 0.016;
/** How often a pressured passer who doesn't escape is sacked before he throws, at an even rush
 *  and read: about one dropback in eighteen ends in a sack, as in college. */
const SACKED = 0.22;
/** A rating gap as it shows on the field: the contest table's one mapping (football-contest). */
const edge = FC.edge;
function points(m: Match, s: string, n: number) {
  if (s === m.home) m.homeScore += n;
  else m.awayScore += n;
}
function bump(m: Match, p: Athlete | undefined, s: string, k: (typeof STAT_KEYS)[number], n = 1) {
  let v: Vector;
  if (p) {
    let row = m.stats[p.id];
    if (!row) row = m.stats[p.id] = [p.id, p.name, p.position, s, emptyStats()];
    v = row[4];
  } else v = m.unassigned[s];
  v[ix[k]] = (v[ix[k]] || 0) + n;
  (m.pendingCredits ??= []).push([p?.id || '', s, ix[k], n]);
}
function randPick<T>(a: T[], r: () => number) {
  return a[Math.min(a.length - 1, Math.floor(r() * a.length))];
}
function weighted<T>(a: T[], w: (x: T) => number, r: () => number) {
  let n = r() * a.reduce((n, x) => n + w(x), 0);
  return a.find((x) => (n -= w(x)) <= 0) || a[a.length - 1];
}
/** Whether a person makes this school's choices on the field (everywhere else its staff does). */
const human = (m: Match, s: string) => s === m.user;
/** Each position's average starter, skill by skill. */
export type Norms = Record<string, Partial<Record<Skill, number>>>;
/** The starters a school's level is read from (`schoolLevel`): an offense and a defense. */
const STARTERS: Record<string, number> = {
  QB: 1,
  RB: 1,
  WR: 3,
  TE: 1,
  OL: 5,
  DL: 4,
  LB: 3,
  CB: 2,
  S: 2,
};
/** The starters the league's average is taken over (`leagueNorms`): the eleven on each side
 *  and the kickers. */
const NORM_STARTERS: Record<string, number> = { ...STARTERS, K: 1, P: 1 };
const NORMS = new WeakMap<World['players'], { week: string; norms: Norms }>();
/**
 * The league's average starter at each position, skill by skill: the FBS teams' starters by their
 * depth charts (every team's where the world has no FBS). A throw, a catch, a kick or a return
 * reads its man against this: the average starter plays the real game's rates, and a better or
 * worse man moves them, whatever the ratings' own scale. Worked out once a week.
 */
export function leagueNorms(w: World): Norms {
  const week = w.year + ':' + w.week,
    had = NORMS.get(w.players);
  if (had?.week === week) return had.norms;
  const fbs = w.schools.filter((s) => !isFcs(w, s.name)),
    league = fbs.length ? fbs : w.schools,
    sum: Record<string, Record<string, number>> = {},
    count: Record<string, number> = {},
    skills = Object.keys(SKILLS) as Skill[];
  for (const school of league) {
    const plan = teamScheme(w, school.name),
      players = roster(w, school.name).filter((p) => !p.redshirt);
    for (const [pos, n] of Object.entries(NORM_STARTERS))
      for (const p of players
        .filter((x) => x.position === pos)
        .sort(byDepthPreference(plan.depth?.[pos] || []))
        .slice(0, n)) {
        const at = (sum[pos] ??= {});
        for (const k of skills) at[k] = (at[k] ?? 0) + skillOf(p.ratings, k);
        count[pos] = (count[pos] ?? 0) + 1;
      }
  }
  const norms: Norms = Object.fromEntries(
    Object.entries(sum).map(([pos, at]) => [
      pos,
      Object.fromEntries(Object.entries(at).map(([k, v]) => [k, v / count[pos]])),
    ]),
  );
  NORMS.set(w.players, { week, norms });
  return norms;
}
export function startMatch(w: World, g: Game, playoff = false): Match {
  const seed = w.seed + ':football-v1:' + w.year + ':' + g.id,
    r = seeded(seed + ':coin'),
    receiver = r() < 0.5 ? g.home : g.away,
    teams: Record<string, SimTeam> = {},
    // the men sitting the first half for targeting in the second half of their last game
    sitting = [g.home, g.away].flatMap((name) =>
      roster(w, name)
        .filter((p) => p.sitsHalf)
        .map((p) => p.id),
    );
  for (const name of [g.home, g.away]) {
    const plan = structuredClone(teamScheme(w, name)),
      head = schoolOf(w, name).attributes.coaching,
      staff = staffOf(w, name);
    teams[name] = {
      name,
      coach: head,
      offenseCoach: unitGameDay(head, staff.OC),
      defenseCoach: unitGameDay(head, staff.DC),
      plan,
      players: roster(w, name)
        .filter((p) => !p.redshirt)
        .map((p) => ({
          id: p.id,
          name: p.name,
          position: p.position,
          ability: p.ability,
          height: p.height,
          weight: p.weight,
          ...(p.appearance && {
            appearance: appearanceWithoutPortrait(p.appearance),
          }),
          ratings: p.ratings,
          fit: schemeFit(w, p, name).score,
        })),
    };
  }
  return {
    rivalry: isRivalry(w, g.home, g.away),
    ...(g.neutral ? { neutral: true } : {}),
    version: 1,
    engine: 'plays-v1',
    id: g.id,
    year: w.year,
    week: g.week,
    home: g.home,
    away: g.away,
    user: w.user,
    playoff,
    seed,
    cursor: 0,
    homeScore: 0,
    awayScore: 0,
    quarter: 1,
    clock: NCAA_QUARTER_SECONDS,
    possession: receiver,
    spot: 25,
    down: 1,
    distance: 10,
    phase: 'kickoff',
    timeouts: { [g.home]: 3, [g.away]: 3 },
    teams,
    stats: {},
    unassigned: { [g.home]: emptyStats(), [g.away]: emptyStats() },
    events: [],
    clockRunning: false,
    openingReceiver: receiver,
    halfReceiver: receiver === g.home ? g.away : g.home,
    homeFirst: 1,
    twoMinute: [],
    otRound: 0,
    otPossessions: 0,
    otFirst: g.home,
    tryTeam: '',
    kickTeam: receiver === g.home ? g.away : g.home,
    norms: leagueNorms(w),
    weather: gameWeather(seed, g.home, schoolFact(g.home).latitude, g.week),
    crowd: g.neutral ? 0 : gateRevenue(w, g).attendance,
    energy: {},
    ejected: [...sitting],
    ...(sitting.length ? { sitting } : {}),
    wear: {},
    possessions: { [g.home]: 0, [g.away]: 0 },
    snaps: { [g.home]: 0, [g.away]: 0 },
    penalties: { [g.home]: { count: 0, yards: 0 }, [g.away]: { count: 0, yards: 0 } },
  };
}
/**
 * How well a staff knows a play: its own system's plays fully, a play other systems run as well
 * as the best of those it knows, and anything simple almost as well as its own.
 */
export function conceptFamiliarity(plan: TeamScheme, play: Play) {
  const own = plan.familiarity[plan.offense] || 35;
  if (play.systems[plan.offense] !== undefined) return own;
  return Math.max(
    play.complexity <= 35 ? own * 0.9 : 20,
    ...Object.keys(play.systems).map((s) => plan.familiarity[s] || 35),
  );
}
/** The same for a defensive call and the defense's system. */
function callFamiliarity(plan: TeamScheme, call: Defense) {
  const own = plan.familiarity[plan.defense] || 35;
  if (call.systems[plan.defense] !== undefined) return own;
  return Math.max(20, ...Object.keys(call.systems).map((s) => plan.familiarity[s] || 35));
}
/** The matches being played live: there the players are their ratings, and the day is what
 *  happens on the field, not a number on top of them. */
const LIVE = new WeakSet<Match>();
export const NCAA_QUARTER_SECONDS = 900;
export const LIVE_QUARTER_SECONDS = 300;
export const quarterSeconds = (m: Match) => m.liveQuarter ?? NCAA_QUARTER_SECONDS;
export const liveStatFactor = (m: Match) =>
  m.phase === 'final' ? NCAA_QUARTER_SECONDS / quarterSeconds(m) : 1;

export function playsLive(m: Match, seconds: 300 | 900 = NCAA_QUARTER_SECONDS) {
  LIVE.add(m);
  if (!m.events.length && m.quarter === 1 && m.clock === quarterSeconds(m)) m.clock = seconds;
  m.liveQuarter = seconds;
}
/** One rating of a player on the field today: scheme fit moves it, and in a game nobody plays
 *  live the day's execution. */
function effective(m: Match, p: Athlete | undefined, i: number) {
  return p
    ? cap(
        p.ratings[i] + (p.fit - 70) * 0.04 + (LIVE.has(m) ? 0 : executionAdjustment(m, p)),
        12,
        100,
      )
    : 22;
}
/** A skill as fresh as he can play it. */
function base(m: Match, p: Athlete | undefined, s: Skill) {
  return SKILLS[s].reduce((n, [i, x]) => n + effective(m, p, i) * x, 0);
}
/**
 * A player's skill on the field today: the ratings it blends (ratings.ts), each moved by scheme
 * fit and the day's execution. The game reads players only through skills.
 */
function skill(m: Match, p: Athlete | undefined, s: Skill) {
  const at = base(m, p, s);
  // a tired player plays below himself, as he does live (a throw never tires, `FC.tiredAt`)
  return p
    ? FC.tiredAt(
        s,
        at,
        freshness({ energy: m.energy[p.id] ?? 1, balance: 1, signal: 0, shoved: 0 }),
      )
    : at;
}

/** A man's skill over the league's average starter in the role (`Match.norms`): the kicker's
 *  over the average kicker's, a returner's over the average starter's at his position. */
function overNorm(m: Match, p: Athlete | undefined, s: Skill, role: string) {
  return skill(m, p, s) - (m.norms[role]?.[s] as number);
}
/** How loud it is for a school's offense: its own crowd is quiet for it, a neutral field is
 *  nobody's, and the other side's crowd is as loud as it is big. */
export const crowdNoiseFor = (m: Match, offense: string) =>
  m.neutral || offense === m.home ? 0 : FC.crowdNoise(m.crowd);

/** What a man is worth to his staff on a snap with these legs: his game at his position, as
 *  much of it as his legs leave him (body.ts freshness). */
const worthOn = (p: Athlete, energy: number) =>
  p.ability * freshness({ energy, balance: 1, signal: 0, shoved: 0 });
/** What each man's last live snap cost his legs, as his staff saw him come off it
 *  (`spendLive`): the next one is expected to cost him the same. */
const LAST_TOLL = new WeakMap<Match, Record<string, number>>();
/** His legs after a snap and the time to the next, and after sitting it out, as his staff
 *  expects them: the snap costs him what his last live one did, and before he has played one
 *  what a snap at his position usually works him (`WORK`). */
export function legsAfter(m: Match, p: Athlete, plays: boolean) {
  const { drain, recover } = FC.pace(base(m, p, 'stamina')),
    [e, c] = WORK[p.position] ?? [0.5, 0.3],
    had = m.energy[p.id] ?? 1,
    last = LAST_TOLL.get(m)?.[p.id],
    body = {
      energy: plays ? Math.max(0, had - (last ?? SNAP_SECONDS * FC.toll(drain, e, c))) : had,
      recover,
      balance: 1,
      signal: 0,
      shoved: 0,
    };
  if (!plays) rest(body, SNAP_SECONDS + ownRunoff(m, m.possession));
  return Math.min(body.energy, 1 - (m.wear[p.id] ?? 0));
}
/**
 * Whether a staff sends a fresher man out for this one: what the two snaps ahead are worth with
 * him on now and his man back on the next one, rested, against his man on for both; the next
 * snap counted as much as the game plan's depth rotation looks ahead (none of it, it plays the
 * snap in front of it; all of it, as much as this one).
 */
function spells(m: Match, man: Athlete, sub: Athlete, rotation: number) {
  const ahead = Math.min(1, Math.max(0, rotation / 100)),
    on = m.energy[man.id] ?? 1,
    stays = worthOn(man, on) + ahead * worthOn(man, legsAfter(m, man, true)),
    rests = worthOn(sub, m.energy[sub.id] ?? 1) + ahead * worthOn(man, legsAfter(m, man, false));
  return rests > stays;
}

/**
 * A live snap's toll: the men on the field leave it with the legs the live engine says, and get
 * some back before the next one; everyone else rests through it. Fresh again at the half.
 */
export function spendLive(
  m: Match,
  legs: Record<string, number>,
  seconds: number,
  quarter: number,
) {
  if (quarter <= 2 && m.quarter >= 3) return halftime(m);
  // the time to the next snap: the offense's tempo
  const between = ownRunoff(m, m.possession),
    tolls = LAST_TOLL.get(m) ?? {};
  LAST_TOLL.set(m, tolls);
  for (const s of [m.home, m.away])
    for (const p of m.teams[s].players) {
      const on = legs[p.id],
        had = m.energy[p.id] ?? 1;
      if (on !== undefined) tolls[p.id] = Math.max(0, had - on);
      wearOut(m, p, on === undefined ? 0 : had - on, on === undefined ? seconds + between : 0);
      if (on === undefined) breathe(m, p, had, seconds + between);
      else if (on < 0.999) m.energy[p.id] = Math.round(on * 1000) / 1000;
      else delete m.energy[p.id];
    }
  if (m.quarter !== quarter) breather(m, QUARTER_BREAK);
}
/** How much of what a snap burns stays burnt for the game: about a sixth of his energy by the
 *  end of a game played on every snap (a usual snap's toll), less with a rotation. @play */
const WEAR = 0.1;
/** How long the bench takes to give back half of a man's wear, seconds: a quarter on the
 *  sideline, or halftime, takes most of it away. */
const WEAR_HALF = 600;
/**
 * The slow tank: the work he did this snap wears him down for the game (glycogen, sore legs), and
 * only time on the bench gives it back. His wear is the most of his reserve his breath can bring
 * back between snaps (`breathe`).
 */
function wearOut(m: Match, p: Athlete, spent: number, benched: number) {
  const { recover } = FC.pace(base(m, p, 'stamina'));
  let w = (m.wear[p.id] ?? 0) + WEAR * Math.max(0, spent);
  if (benched > 0) w *= DM.pow(2, -(benched * recover) / WEAR_HALF);
  if (w < 0.001) delete m.wear[p.id];
  else m.wear[p.id] = Math.round(Math.min(1, w) * 1000) / 1000;
}
/** His breath back over this long off the field, or stopped (body.ts rest), up to what his wear
 *  leaves him. A man on the field between snaps gets none back: walking back, the huddle and the
 *  line are no rest, so he runs down over a drive and a series on the bench gives it back. */
function breathe(m: Match, p: Athlete, energy: number, seconds: number) {
  const { recover } = FC.pace(base(m, p, 'stamina')),
    body = { energy, recover, balance: 1, signal: 0, shoved: 0 };
  rest(body, seconds);
  // resting never costs him what he has, it only stops short of his wear
  const e = Math.max(energy, Math.min(body.energy, 1 - (m.wear[p.id] ?? 0)));
  if (e >= 0.999) delete m.energy[p.id];
  else m.energy[p.id] = Math.round(e * 1000) / 1000;
}
/** How long a timeout stops the game, seconds: every man's breath comes back over it. @rule */
const TIMEOUT_REST = 60;
/** How long the break between the first and second quarters (and the third and fourth) is,
 *  seconds. @rule */
const QUARTER_BREAK = 120;
/** A stop in the game (a timeout, the end of a quarter): every man, on the field or not, gets
 *  his breath back over it (`breathe`). */
function breather(m: Match, seconds: number) {
  for (const s of [m.home, m.away])
    for (const p of m.teams[s].players) breathe(m, p, m.energy[p.id] ?? 1, seconds);
}
/** Halftime: twenty minutes in the locker room. Every man gets his breath back, and most of his
 *  wear. */
function halftime(m: Match) {
  m.energy = {};
  for (const id of Object.keys(m.wear)) {
    const w = m.wear[id] * DM.pow(2, -1200 / WEAR_HALF);
    if (w < 0.001) delete m.wear[id];
    else m.wear[id] = Math.round(w * 1000) / 1000;
  }
}

/** The players the sim put on the field this snap, for its fatigue (stepMatch). */
const FIELD = new WeakMap<Match, Set<string>>();
/** How hard a snap works each position in the sim: how much of it at a run and in contact. */
const WORK: Record<string, [effort: number, contact: number]> = {
  QB: [0.4, 0.2],
  RB: [0.75, 0.5],
  WR: [0.75, 0.25],
  TE: [0.6, 0.55],
  OL: [0.45, 0.9],
  DL: [0.5, 0.9],
  LB: [0.65, 0.5],
  CB: [0.75, 0.25],
  S: [0.75, 0.3],
  K: [0.2, 0.05],
  P: [0.2, 0.05],
};
/** Seconds a sim snap runs with the ball live. */
const SNAP_SECONDS = 5;
/**
 * A sim snap's toll, the live game's own: the men who played spend their legs by how hard the
 * snap worked their position and their stamina, and get some back before the next one; everyone
 * else on both sidelines rests. At the half, everyone is fresh again.
 */
function tire(m: Match, on: Set<string>, quarter: number) {
  if (quarter <= 2 && m.quarter >= 3) return halftime(m);
  const between = ownRunoff(m, m.possession);
  for (const s of [m.home, m.away])
    for (const p of m.teams[s].players) {
      const had = m.energy[p.id] ?? 1;
      if (on.has(p.id)) {
        const { drain } = FC.pace(base(m, p, 'stamina')),
          [e, c] = WORK[p.position] ?? [0.5, 0.3],
          left = Math.max(0, had - SNAP_SECONDS * FC.toll(drain, e, c));
        wearOut(m, p, had - left, 0);
        if (left < 0.999) m.energy[p.id] = Math.round(left * 1000) / 1000;
        else delete m.energy[p.id];
      } else {
        wearOut(m, p, 0, SNAP_SECONDS + between);
        breathe(m, p, had, SNAP_SECONDS + between);
      }
    }
  if (m.quarter !== quarter) breather(m, QUARTER_BREAK);
}
/** A group's average at a skill. */
function avg(m: Match, ps: Athlete[], s: Skill) {
  return ps.length ? ps.reduce((n, p) => n + skill(m, p, s), 0) / ps.length : 22;
}
/** A game's crunch time: the fourth quarter or overtime with the game within a score. A staff
 *  keeps its starters on for it, tired or not (`group`). */
const crunch = (m: Match) => m.quarter >= 4 && Math.abs(m.homeScore - m.awayScore) <= ONE_SCORE;
/** The most points one score makes up: a touchdown and a two-point try. @rule */
const ONE_SCORE = 8;
/** The positions whose starter is never spelled for breath (`group`). */
const NO_ROTATION = ['QB', 'K', 'P'];
/** The back who carries in a one-back set: the starter, spelled when his legs make the next man
 *  worth more (`spells`). */
const rotation = (m: Match, s: string) => group(m, s, 'RB', 1, true)[0];
/**
 * The players at a position who take the field, by depth chart. With `allowBackups`, the second
 * unit plays once a game is decided and, with `rotate`, the next man takes a turn on some series.
 */
function group(
  m: Match,
  s: string,
  pos: string,
  n: number,
  allowBackups = false,
  rotate = true,
  mark = true,
): Athlete[] {
  const plan = m.teams[s].plan,
    preferences = plan.depth?.[pos] || [],
    ps = m.teams[s].players
      .filter((p) => p.position === pos && !m.ejected.includes(p.id))
      .sort(byDepthPreference(preferences));
  // Once a game is decided both staffs empty the bench: the whole second unit plays, filled out
  // by starters only where the depth chart runs short.
  const unit = allowBackups ? series(m) : 0;
  if (unit && ps.length > n) {
    const reserves = ps.slice(n * unit, n * (unit + 1)),
      next = reserves.length ? reserves : ps.slice(n, n * 2);
    return [...next, ...ps.slice(0, n - next.length)];
  }
  // a tired man comes out for a breather when the best of the men behind him is worth more to
  // the snaps ahead (`spells`); the depth chart's order on the field. A quarterback, a kicker
  // and a punter never come out for breath: the starter plays every snap of his till the game is
  // decided (or he is put out of it)
  let out = ps.slice(0, n);
  if (allowBackups && rotate && !NO_ROTATION.includes(pos) && !crunch(m)) {
    const bench = ps.slice(n);
    out = out.map((man) => {
      if (preferences.length) {
        // A coach's chart sets the order. A reserve needs a half to a full snap's
        // worth of fresher legs to take over, depending on the team's rotation setting.
        const [effort, contact] = WORK[pos],
          { drain } = FC.pace(base(m, man, 'stamina')),
          spellGap = SNAP_SECONDS * FC.toll(drain, effort, contact) * (1 - plan.rotation / 200),
          energy = m.energy[man.id] ?? 1,
          index = bench.findIndex((p) => (m.energy[p.id] ?? 1) - energy >= spellGap);
        return index < 0 ? man : bench.splice(index, 1)[0];
      }
      const sub = bench
        .slice()
        .sort((a, b) => worthOn(b, m.energy[b.id] ?? 1) - worthOn(a, m.energy[a.id] ?? 1))[0];
      if (!sub || !spells(m, man, sub, plan.rotation)) return man;
      bench.splice(bench.indexOf(sub), 1, man);
      return sub;
    });
    out.sort((a, b) => ps.indexOf(a) - ps.indexOf(b));
  }
  const on = mark ? FIELD.get(m) : undefined;
  if (on) for (const p of out) on.add(p.id);
  return out;
}
/** A defender's coverage in the call's shell. */
function coverage(m: Match, p: Athlete | undefined, man: boolean) {
  return skill(m, p, man ? 'manCoverage' : 'zoneCoverage');
}
/** A receiver getting open: his routes, with speed counting more the deeper he runs. */
function getOpen(m: Match, p: Athlete | undefined, depth: number) {
  const deep = depth > 15 ? 0.35 : depth > 8 ? 0.2 : 0.1;
  return skill(m, p, 'routes') * (1 - deep) + skill(m, p, 'speed') * deep;
}
/** A receiver running after the catch: getting going in space and running through the first hit. */
function afterCatch(m: Match, p: Athlete | undefined) {
  return skill(m, p, 'burst') * 0.6 + skill(m, p, 'power') * 0.4;
}
/** The quarterback's accuracy for a throw this far downfield, over the average starter's. */
function accuracyAt(m: Match, qb: Athlete | undefined, depth: number) {
  return overNorm(
    m,
    qb,
    depth > 19 ? 'deepAccuracy' : depth > 9 ? 'mediumAccuracy' : 'shortAccuracy',
    'QB',
  );
}
function beginDrive(m: Match, s: string, spot = 25) {
  m.possession = s;
  m.spot = cap(Math.round(spot), 1, 99);
  m.down = 1;
  m.distance = Math.min(10, 100 - m.spot);
  m.phase = 'scrimmage';
  delete m.readyDelay;
  m.clockRunning = false;
  m.possessions[s]++;
  m.bench = decided(m);
}
/**
 * An overtime period. Before the first the referee tosses the coin and the visitors call it; the
 * winner chooses to go on offense or defense first, the loser chooses in the even periods. A
 * staff with the choice takes defense: it knows what it needs when its turn comes.
 */
function overtime(m: Match) {
  m.otRound++;
  m.quarter = 4 + m.otRound;
  m.clock = 0;
  m.otPossessions = 0;
  if (m.otRound === 1) m.otToss = seeded(m.seed + ':ot-coin')() < 0.5 ? m.away : m.home;
  m.otFirst = other(m, otChooser(m));
  for (const s of [m.home, m.away]) if (m.otRound <= 3) m.timeouts[s] = 1;
  otTurn(m, m.otFirst);
}
/** The overtime period's first possession (from the third, its two-point play). */
function otTurn(m: Match, s: string) {
  beginDrive(m, s, m.otRound >= 3 ? 97 : 75);
  if (m.otRound >= 3) {
    m.phase = 'try';
    m.tryTeam = m.possession;
  }
}
/** Who chooses this overtime period's order: the toss's winner in the odd periods, the loser in
 *  the even ones. */
export const otChooser = (m: Match) => (m.otRound % 2 === 1 ? m.otToss! : other(m, m.otToss));
/**
 * A person's overtime choice, before the period's first snap: the toss as the visitors called it
 * (first period), and offense or defense first for the side that has the choice.
 */
export function overtimeChoice(m: Match, pick: 'offense' | 'defense', won = m.otToss) {
  if (!m.otRound || m.otPossessions) throw Error('No overtime choice now.');
  m.otToss = won;
  const chooser = otChooser(m),
    first = pick === 'offense' ? chooser : other(m, chooser);
  if (first === m.otFirst) return;
  m.possessions[m.otFirst]--;
  m.otFirst = first;
  otTurn(m, first);
}
function endPossession(m: Match, s = other(m), spot = 25) {
  if (!m.otRound) {
    beginDrive(m, s, spot);
    return;
  }
  m.otPossessions++;
  if (m.otPossessions >= 2) {
    if (m.homeScore !== m.awayScore) {
      m.phase = 'final';
      m.down = 1;
      m.distance = 10;
    } else overtime(m);
  } else {
    otTurn(m, other(m, m.otFirst));
  }
}
function endPeriod(m: Match) {
  if (m.quarter === 2) {
    m.quarter = 3;
    // the first half sat out for a targeting foul last game is over
    if (m.sitting) m.ejected = m.ejected.filter((id) => !m.sitting!.includes(id));
    m.clock = quarterSeconds(m);
    for (const s of [m.home, m.away]) m.timeouts[s] = 3;
    m.possession = m.halfReceiver;
    m.kickTeam = other(m, m.halfReceiver);
    m.phase = 'kickoff';
    m.spot = 25;
    m.down = 1;
    m.distance = 10;
    m.clockRunning = false;
  } else if (m.quarter === 4) {
    if (m.homeScore === m.awayScore) overtime(m);
    else m.phase = 'final';
  } else {
    m.quarter++;
    m.clock = quarterSeconds(m);
    m.clockRunning = false;
  }
}
/** On the last down of the game, a try that can't change who wins (a lead of more than two
 *  either way after the touchdown by `s`) is not played: the clock has run out with no try to
 *  come, so the final whistle goes next, as at any other end of the game. True when it was. */
function tryWaived(m: Match, s: string) {
  if (m.otRound || m.quarter !== 4 || m.clock > 0) return false;
  if (Math.abs(score(m, s) - score(m, other(m, s))) <= 2) return false;
  m.kickTeam = s;
  m.possession = other(m, s);
  m.phase = 'kickoff';
  m.clockRunning = false;
  return true;
}
function touchdown(m: Match, s: string) {
  points(m, s, 6);
  if (m.otRound && m.otPossessions === 1 && score(m, s) > score(m, other(m, s))) {
    m.phase = 'final';
    return;
  }
  if (tryWaived(m, s)) return;
  m.tryTeam = s;
  m.possession = s;
  m.spot = 97;
  m.down = 1;
  m.distance = 3;
  m.phase = 'try';
  m.clockRunning = false;
}
/** A safety for `scorer`: the team that gave it up free-kicks from its own 20. */
function safety(m: Match, scorer: string) {
  points(m, scorer, 2);
  if (m.otRound) m.phase = 'final';
  else {
    m.kickTeam = other(m, scorer);
    m.possession = scorer;
    m.spot = 25;
    m.phase = 'kickoff';
    m.freeKick = true;
    m.clockRunning = false;
  }
}
function scoreKick(m: Match, s: string) {
  if (m.otRound) endPossession(m);
  else {
    m.kickTeam = s;
    m.possession = other(m, s);
    m.spot = 25;
    m.phase = 'kickoff';
    m.clockRunning = false;
  }
}
function event(
  m: Match,
  b: Pick<PlayEvent, 'quarter' | 'clock' | 'offense' | 'defense' | 'spot' | 'down' | 'distance'>,
  type: string,
  gain: number,
  text: string,
  oc = '',
  dc = '',
  player?: string,
  target?: string,
) {
  m.events.push({
    ...b,
    credits: m.pendingCredits || [],
    n: m.events.length + 1,
    type,
    gain,
    text,
    offenseCall: oc,
    defenseCall: dc,
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    afterSpot: m.spot,
    afterDown: m.down,
    afterDistance: m.distance,
    afterPossession: m.possession,
    player,
    target,
  });
  m.pendingCredits = [];
}
/** Whether a school can call a timeout now: one left, the game not over, and none of its own
 *  called already since the last snap. */
export const canCallTimeout = (m: Match, school: string) =>
  m.phase !== 'final' && (m.timeouts[school] ?? 0) > 0 && !m.timedOut?.includes(school);
export function timeout(m: Match, school: string) {
  if (!canCallTimeout(m, school)) throw Error('No timeout is available.');
  const b = before(m);
  m.timeouts[school]--;
  (m.timedOut ??= []).push(school);
  breather(m, TIMEOUT_REST);
  delete m.readyDelay;
  m.clockRunning = false;
  event(m, b, 'timeout', 0, school + ' calls timeout.');
  return m;
}
function before(m: Match) {
  return {
    quarter: m.quarter,
    clock: m.clock,
    offense: m.possession,
    defense: other(m),
    spot: m.spot,
    down: m.down,
    distance: m.distance,
  };
}
/** Each system's call sheet, runs and passes apart, and its defensive calls. */
const SHEETS = new Map<string, { run: Play[]; pass: Play[]; last: Play[] }>();
function sheet(system: string) {
  let x = SHEETS.get(system);
  if (!x) {
    const all = playsFor(system);
    x = {
      run: all.filter((p) => p.kind === 'run'),
      pass: all.filter((p) => p.kind === 'pass' && p.use !== 'last-play'),
      last: all.filter((p) => p.use === 'last-play'),
    };
    SHEETS.set(system, x);
  }
  return x;
}
const DEFENSE_SHEETS = new Map<string, Defense[]>();
function defenseSheet(system: string) {
  let x = DEFENSE_SHEETS.get(system);
  if (!x) DEFENSE_SHEETS.set(system, (x = callsFor(system)));
  return x;
}
const byId = (id: string) => playOf(id)!;
/** The flags a snap can draw, each with its chance a snap: before it, a false start (likelier in
 *  a call the offense knows less well) or an offside; during a run or a pass, a hold either way
 *  and interference either way on a throw down the field (a foul at the tackle comes after the
 *  play, `applyLateFoul`). A kneel or a spike draws none, a kick only the ones before the snap.
 *  Null when the snap is clean. */
function foulOf(play: Play, familiar: number, r: () => number) {
  if (play.id === 'kneel' || play.id === 'spike') return null;
  const pass = play.kind === 'pass',
    scrimmage = play.kind === 'run' || pass,
    downfield = pass && play.depth > 0;
  const fouls: {
    name: string;
    odds: number;
    yards: number;
    defense?: boolean;
    before?: boolean;
    first?: boolean;
    spot?: boolean;
    /** The pass it was called on falls incomplete: the clock waits for the snap. */
    incomplete?: boolean;
  }[] = [
    { name: 'False start', odds: 0.019 + (100 - familiar) * 0.00006, yards: 5, before: true },
    { name: 'Offside', odds: 0.011, yards: 5, defense: true, before: true },
    { name: 'Offensive holding', odds: scrimmage ? 0.017 : 0, yards: 10 },
    { name: 'Defensive holding', odds: scrimmage ? 0.007 : 0, yards: 10, defense: true },
    {
      name: 'Defensive pass interference',
      odds: downfield ? 0.016 : 0,
      yards: 15,
      defense: true,
      first: true,
      spot: true,
      incomplete: true,
    },
    {
      name: 'Offensive pass interference',
      odds: downfield ? 0.0025 : 0,
      yards: 15,
      incomplete: true,
    },
  ];
  let x = r();
  for (const f of fouls) {
    if (x < f.odds) return f;
    x -= f.odds;
  }
  return null;
}
function callOffense(m: Match, r: () => number): Play {
  // a try is no down from scrimmage: no kneel, spike, last-snap kick or fourth down, only a
  // play off the sheet, each worth the two points or nothing (`snapValues`)
  const special = m.phase === 'try' ? null : specialCall(m, r);
  if (special) return special;
  const book = sheet(m.teams[m.possession].plan.offense),
    runs = book.run.filter((x) => fitsDown(m, x)),
    passes = book.pass.filter((x) => fitsDown(m, x));
  // the game won already (no score left in it moves its odds), or a lead it protects (the same
  // lead its pace milks the clock for, `protectLead`): it runs the ball and the clock
  if (wonAlready(m, m.possession) || protectLead(m, m.possession))
    return weighted(runs, offenseWeights(m), r);
  // behind late with the clock in it (`chasing`): it throws, every snap
  if (chasing(m, m.possession) && passes.length) return weighted(passes, offenseWeights(m), r);
  return weighted([...runs, ...passes], offenseWeights(m), r);
}
/** The yards to go a staff calls its short-yardage sets on, and how near the goal line its goal
 *  line ones (the film's short and goal situations, `situationOf`). */
const SHORT_TO_GO = 3,
  GOAL_TO_GO = 5;
/** Whether a call is one for this down: a heavy short-yardage set and the sneak only for a down
 *  that needs a yard or two, or at the goal line. */
const fitsDown = (m: Match, x: Play) =>
  m.distance <= SHORT_TO_GO ||
  100 - m.spot <= GOAL_TO_GO ||
  (x.use !== 'short-yardage' && x.concept !== 'qb-sneak');
/** The staff's read of its kicker's chance on a field goal from here. */
const kickOdds = (m: Match) => seenOf(m, m.possession).fg[100 - m.spot] ?? 0;
/** The snaps from scrimmage a staff counts as how far an offense moves the ball. */
const SNAP_TYPES = new Set(['run', 'completion', 'incomplete', 'interception', 'sack', 'scramble']);
/**
 * What a staff knows of one side's kickers (football-value): its kicker and punter as they are,
 * fresh (a kicker comes on rested), whichever staff is asking. Every down and distance it values
 * by the one general answer, never by today's snaps (football-value).
 */
export function seenOf(m: Match, side: string): FV.SideSeen {
  const k = group(m, side, 'K', 1)[0],
    p = group(m, side, 'P', 1)[0];
  return FV.sideOf(
    { power: base(m, k, 'kickPower'), accuracy: base(m, k, 'kickAccuracy') },
    base(m, p, 'kickPower'),
    density(m.weather),
    m.hash ?? 0,
    windAlong(m, side),
  );
}
/** The way a team attacks: the home team toward `homeFirst` (+x unless the toss said otherwise)
 *  in the first and third quarters, and every overtime possession toward the same end. The teams
 *  change ends at every quarter. */
export function attackOf(m: Match, team: string, homeFirst: 1 | -1 = m.homeFirst): 1 | -1 {
  // overtime: both teams attack the same end, the one the home team had first
  if (m.otRound) return homeFirst;
  const homeUp = m.quarter % 2 === 1;
  return (((team === m.home) === homeUp ? 1 : -1) * homeFirst) as 1 | -1;
}
/** The day's wind along the way a side attacks now, yards a second (+ behind it): what its kicks
 *  and long throws ride on, as its staff knows the day (`dayWind`). */
const windAlong = (m: Match, side: string) =>
  m.weather.indoor ? 0 : dayWind(m.weather)[0] * attackOf(m, side);
/** The logistic curve's scale that lays it over the normal curve. */
const NORMAL_LOGISTIC = 1.702;
/** How a side's drives end, as every staff reckons them: the general answer (football-value's
 *  usual drive), never how today's drives went. */
function drivesOf(_m: Match, _side: string): FV.Drives {
  const usual = FV.usualDrive();
  return { td: usual.td, fg: usual.fg, keep: onsideKeep() };
}
/** The share of its onside kicks a side gets back against the hands team that waits for them,
 *  its best onside unit's as the film has it. */
function onsideKeep() {
  let best = 0;
  for (const unit of KICKOFF_UNITS) {
    if (!unit.startsWith('onside')) continue;
    const reel = KICK_FILM[unit]?.['hands-team'],
      n = reel?.[2 * KICK_BINS + 1];
    if (!reel || !n) continue;
    let kept = 0;
    for (let b = 0; b < KICK_BINS; b++) kept += reel[KICK_BINS + b];
    best = Math.max(best, kept / n);
  }
  return best;
}
/**
 * The drives the game has left, both sides', as the staff reckons them, with `seconds` more off
 * the clock than it has now: at a usual drive's pace (`drivePace`), unless that pace leaves the
 * side behind fewer drives of its own (half of them) than the scores it needs, a touchdown and
 * two each; then it hurries every drive it has (`HURRY` between snaps for the snaps a usual drive
 * runs). Whether it must hurry is the game as it stands, whatever seconds are asked about,
 * so every second off the clock is a drive's share fewer. In overtime, the other side's turn if
 * it has one to come.
 */
function drivesLeft(m: Match, seconds = 0) {
  if (m.otRound) return m.otPossessions === 0 ? 1 : 0;
  const now = Math.max(0, 4 - m.quarter) * quarterSeconds(m) + m.clock;
  return drivesIn(m, Math.max(0, now - seconds), hurries(m));
}
/** The drives `time` seconds of the game hold, both sides': at a usual drive's pace (`drivePace`),
 *  or with the side behind hurrying every drive (`hurry`, `drivesLeft`: a usual drive at the
 *  quickest it can go between snaps). */
function drivesIn(m: Match, time: number, hurry = false) {
  return time / (hurry ? FV.usualDriveSeconds(HURRY) : drivePace(m));
}
/** Whether the day's pace leaves the side behind fewer drives of its own than the scores it
 *  needs, so it must hurry (`drivesLeft`). */
function hurries(m: Match) {
  const n = (Math.max(0, 4 - m.quarter) * quarterSeconds(m) + m.clock) / drivePace(m);
  return n / 2 < scoresBehind(m);
}
/** The scores the side behind needs to catch up, a touchdown and two each (none when level). */
const scoresBehind = (m: Match) =>
  Math.ceil(Math.abs(score(m, m.home) - score(m, m.away)) / (FV.TOUCHDOWN + 1));
/** Whether the clock is in the game: the drives left at the day's pace are too few for the side
 *  behind to get the ball back after the other side's, or too few for the scores it needs, so it
 *  must hurry (`hurries`). */
function clockIn(m: Match) {
  if (m.otRound) return true;
  const n = (Math.max(0, 4 - m.quarter) * quarterSeconds(m) + m.clock) / drivePace(m);
  return n < 2 || hurries(m);
}
/**
 * A side behind in the fourth quarter with the clock in the game (`clockIn`): it plays every
 * snap to score, however far behind it is. It hurries with no huddle, throws, spends its
 * timeouts to save the seconds, spikes when it must, never punts, kicks a field goal only as
 * one of the scores it needs, and kicks onside after a score once the game is down to its last
 * drives. Never a give-up because its odds of winning read as gone. @rule
 */
const chasing = (m: Match, s: string) =>
  !m.otRound && m.quarter === 4 && score(m, s) < score(m, other(m, s)) && clockIn(m);
/** The scores a side `behind` points down needs, a touchdown and two each (none level or
 *  ahead). */
const scoresFor = (behind: number) => (behind > 0 ? Math.ceil(behind / (FV.TOUCHDOWN + 1)) : 0);
/** The seconds a usual drive takes, both sides': the snaps a usual drive runs
 *  (`FV.usualDriveSnaps`), each the snap itself and the two sides' own time between snaps
 *  (`ownRunoff`). The general answer, never the pace drives have taken today. */
function drivePace(m: Match) {
  return FV.usualDriveSeconds((ownRunoff(m, m.home) + ownRunoff(m, m.away)) / 2);
}
/** The drives the game has left as the staffs reckon them (`drivesLeft`): what a kick that would
 *  tie or win it rides on (none left in overtime past this possession's answer). */
export const drivesToAnswer = (m: Match) => drivesLeft(m);
/**
 * A side's odds of winning as its staff reckons them, from its lead and the drives the game has
 * left (`drivesLeft`), with `seconds` more off the game clock than it has now (none: as the game
 * stands), each side's drives ending as a usual drive does (`drivesOf`). In the first half the drives this half
 * has left end at the half, and the second half starts with the side that receives its kickoff.
 */
function winNow(m: Match, s: string, seconds = 0) {
  // worked out once for each side and seconds while the game stands where it is
  const stand = `${m.events.length}:${m.clock}:${m.quarter}:${m.possession}`;
  let memo = WIN_NOW.get(m);
  if (!memo || memo.stand !== stand) WIN_NOW.set(m, (memo = { stand, at: new Map() }));
  const key = `${s}:${seconds}`,
    had = memo.at.get(key);
  if (had !== undefined) return had;
  const v = winLead(m, s, score(m, s) - score(m, other(m, s)), seconds, m.possession !== s);
  memo.at.set(key, v);
  return v;
}
/** `winNow` from a lead of `lead`, the other side's drive next when `theirsNext`. */
function winLead(m: Match, s: string, lead: number, seconds: number, theirsNext: boolean) {
  const [left, then] = drivesAhead(m, s, seconds);
  return FV.winOdds(lead, left, drivesOf(m, s), drivesOf(m, other(m, s)), theirsNext, then);
}
/** The drives a side's staff reckons on still to come with `seconds` more off the clock and
 *  `used` of them spent (`winOdds`' `left` and `then`): in the first half the half's end is a
 *  deadline of its own, the drives this half has left, then the second half's from its kickoff,
 *  the side receiving it first; after it, the game's (`drivesLeft`). */
function drivesAhead(
  m: Match,
  s: string,
  seconds = 0,
  used = 0,
): [number, { left: number; theirsNext: boolean } | undefined] {
  const pace = drivePace(m);
  if (!m.otRound && m.quarter <= 2)
    return [
      Math.max(0, ((2 - m.quarter) * quarterSeconds(m) + m.clock - seconds) / pace - used),
      { left: drivesIn(m, 2 * quarterSeconds(m)), theirsNext: m.halfReceiver !== s },
    ];
  return [Math.max(0, drivesLeft(m, seconds) - used), undefined];
}
const WIN_NOW = new WeakMap<Match, { stand: string; at: Map<string, number> }>();
/** How much a side's odds of winning move with `seconds` more off the clock now: up when the
 *  clock is its friend, down when it is its enemy (none in overtime, which has no clock). */
export const clockSwing = (m: Match, s: string, seconds: number) =>
  m.otRound ? 0 : winNow(m, s, seconds) - winNow(m, s);
/** The least swing in its odds of winning a staff plays the clock for: one the seconds at stake
 *  move less leaves it playing at its own pace. */
const CLOCK_FEEL = 0.01;
/** A clock swing as a staff feels it: as a share of the chance it has at stake, its odds of
 *  winning when behind, of losing when ahead, so a side far behind late feels every second the
 *  clock takes from what little it has left as much as a close one does. */
function feltSwing(m: Match, s: string, seconds: number) {
  const swing = clockSwing(m, s, seconds);
  if (!swing) return 0;
  const w = winNow(m, s);
  return swing / Math.max(1e-9, Math.min(w, 1 - w));
}
/** Two points after a touchdown, where they leave better odds of winning than the kick: the
 *  kick as often as the staff has seen its kicker make it, the try as often as it has seen its
 *  snaps make it there at the low end of what those snaps could mean (`surelyMade`: the kick is
 *  the sure thing it gives up, as on fourth down), each from the lead it leaves with the kickoff
 *  to the other side to come, and in the first half the half's end the deadline it is (`winNow`). */
function goesForTwo(m: Match, s: string, toGo = Math.max(1, 100 - m.spot)) {
  const o = other(m, s),
    lead = score(m, s) - score(m, o),
    w = staffWorth(m, s),
    kick = w.seen.fg[3] ?? 0,
    two = FV.surelyMade(w, toGo, toGo),
    win = (l: number) => winLead(m, s, l, 0, true);
  return (
    two * win(lead + 2) + (1 - two) * win(lead) > kick * win(lead + 1) + (1 - kick) * win(lead)
  );
}
/** What every down is worth to a side, as every staff reckons it (the general answer, with the
 *  two sides' kickers as they are). */
export const staffWorth = (m: Match, side: string, _by = side) =>
  FV.worthOf(seenOf(m, side), seenOf(m, side === m.home ? m.away : m.home));
/** The situation calls a staff makes before any scheme: kneel, spike, and fourth down. */
function specialCall(m: Match, r: () => number): Play | null {
  const s = m.possession,
    p = m.teams[s].plan,
    margin = score(m, s) - score(m, other(m)),
    late = m.quarter === 4 && !m.otRound;
  // ahead late, a knee only when the kneels run the clock out themselves (the other side's
  // timeouts counted); otherwise it runs the ball, however big the lead
  if (late && margin > 0 && kneelsOut(m)) return byId('kneel');
  // the end of the first half: with kneels enough to run it out and no way into its field
  // goal range before the half (`reachesInTime`), it takes a knee rather than risk the ball
  if (
    m.quarter === 2 &&
    !m.otRound &&
    kneelsOut(m) &&
    !reachesInTime(m, s, 100 - m.spot, m.clock, m.timeouts[s] ?? 0)
  )
    return byId('kneel');
  // the last snap of a half, on any down: nothing comes after it, so each choice is only what
  // it scores (`lastSnap`): the field goal its kicker could make from here, a throw into the end
  // zone from too far out for a play to get there (`HAIL_FROM`), or a call off the sheet at the
  // end zone (`snapValues` has it worth only a touchdown)
  const toGoal = 100 - m.spot;
  if (lastSnap(m)) {
    const w = staffWorth(m, s),
      o = other(m),
      lead = score(m, s) - score(m, o),
      // at the half, points; at the end, the game
      worth = (pts: number) =>
        m.quarter === 4 ? FV.winOdds(lead + pts, 0, drivesOf(m, s), drivesOf(m, o)) : pts,
      kick = (w.seen.fg[toGoal] ?? 0) * (worth(3) - worth(0)),
      reach = hailReach(m, s),
      shot = FV.madeOdds(w, toGoal, toGoal) * (worth(FV.TOUCHDOWN) - worth(0)),
      hail =
        toGoal >= HAIL_FROM && toGoal <= reach
          ? sheet(p.offense).last.filter((x) => x.concept === 'hail-mary')
          : // past where a passer can put it in the end zone, the game's last play behind
            // is the hook and lateral: a catch short and pitches back, the ball kept alive
            // till someone breaks free (`gameOnHim` in the live engine)
            toGoal > reach && m.quarter === 4 && lead < 0
            ? sheet(p.offense).last.filter((x) => x.concept === 'hook-lateral')
            : [];
    if (kick > 0 && kick >= shot) return byId('field-goal');
    // (behind with nothing left that wins it, it still plays the last snap for the end zone:
    // the throw there or the laterals from out of range, never a run off the sheet)
    if (hail.length && (shot > 0 || worth(FV.TOUCHDOWN) > worth(0) || lead < 0))
      return hail[Math.floor(r() * hail.length)];
  }
  // behind with the clock running out on it and no timeout to stop it: the spike stops it at the
  // cost of a down, when a snap ending in bounds would leave no time to get the next one off
  // (the spike itself goes off on the clock as it stands at the snap)
  if (
    late &&
    (winNow(m, s) < 0.5 || chasing(m, s)) &&
    m.clockRunning &&
    m.timeouts[s] === 0 &&
    m.down < 4 &&
    !lastSnap(m) &&
    snapClock(m) > 0 &&
    snapClock(m) - SNAP_TAKES < HURRY
  )
    return byId('spike');
  // (on the half's last snap a punt or a kick it didn't take there is nothing: the sheet's call)
  if (m.down === 4 && !lastSnap(m)) {
    const toGoal = 100 - m.spot,
      needsTD = m.otRound > 0 && m.otPossessions === 1 && margin <= -4;
    if (needsTD) return null;
    // behind late with the clock in it (`chasing`): no punt, ever; the field goal only when it
    // is one of the scores it needs (after it, a score fewer still to get) and its kicker makes
    // it from here at least as often as the offense makes the line to gain; otherwise it goes
    // for it
    if (chasing(m, s)) {
      const w = staffWorth(m, s),
        fg = w.seen.fg[toGoal] ?? 0;
      return fg > 0 &&
        scoresFor(-margin - 3) < scoresFor(-margin) &&
        fg >= FV.madeOdds(w, m.distance, toGoal)
        ? byId('field-goal')
        : null;
    }
    // each choice by the points of the next score it leaves the offense, as its staff reckons
    // them by the general answer (football-value): the kick, the punt and going for it, where the staff
    // will go for it at all. A kick or a punt that leaves it odds of winning worse than going
    // for it does, as the staff feels going for it (a miss felt the more, the less nerve it has),
    // by a swing it feels (behind late, the clock gone before it would get the ball back) is off.
    const w = staffWorth(m, s),
      worths = FV.fourthChoices(w, m.distance, toGoal),
      wins = fourthWins(m, w, toGoal),
      nerve = 2 - p.aggression / 100,
      // going for it against a safe choice that leaves these odds of winning, as felt
      felt = (safe: number) =>
        wins.made * (wins.gained - safe) +
        (1 - wins.made) * Math.min(0, wins.failed - safe) * nerve +
        (1 - wins.made) * Math.max(0, wins.failed - safe);
    // overtime: the other side starts at the 25 whatever this possession does, so a punt is no
    // better than failing and there is none; the kick or going for it, by the odds of winning
    // each leaves (`fourthWins`), going for it felt as the staff's nerve has it
    if (m.otRound)
      return (w.seen.fg[toGoal] ?? 0) > 0 && felt(wins.kick) <= 0 ? byId('field-goal') : null;
    // (only once the clock is in it, `clockIn`: a swing it can't make up later)
    // (felt as a share of the chance at stake, as the clock is: `feltSwing`)
    // a game its staff is sure it has won (`protectLead`, the lead it plays the clock out with):
    // nothing it does here changes what it plays for, and it takes the kick or the punt, no
    // gamble and no fake
    const won = protectLead(m, s),
      late4 = clockIn(m) && !won,
      now = late4 ? winNow(m, s) : 0.5,
      stake = Math.max(1e-9, Math.min(now, 1 - now)),
      kickWorth = !late4 || felt(wins.kick) / stake < CLOCK_FEEL ? worths.kick : -Infinity,
      puntWorth = !late4 || felt(wins.punt) / stake < CLOCK_FEEL ? worths.punt : -Infinity,
      desperate = kickWorth === -Infinity && puntWorth === -Infinity,
      // going for it as the staff feels it against the safe choice it gives up: each way the
      // snap can go by how much better or worse than the kick it leaves the offense, the worse
      // ones felt the more, the less nerve (aggression) the staff has
      safe = Math.max(kickWorth, puntWorth),
      // failing would hand the other side the ball where it would kick a field goal rather
      // than punt (as this staff reckons its choices there, its kicker as this staff knows him):
      // no staff goes for it there while a kick or a punt still leaves it the game to play for;
      // only the clock can force it
      theirs = FV.fourthChoices(
        staffWorth(m, other(m), s),
        m.distance,
        Math.min(99, Math.max(1, 100 - toGoal)),
      ),
      handsThemPoints = theirs.kick > theirs.punt,
      goWorth =
        safe > -Infinity
          ? handsThemPoints || won
            ? -Infinity
            : FV.goFor(w, m.distance, toGoal, safe, 2 - p.aggression / 100)
          : worths.go;
    // a fake works only as a surprise: against the unit the other staff sends out for the kick,
    // as its film of each fake against that unit has it, felt as going for it is; once this
    // staff has shown one today the other side is set for it, and it is a plain go
    const fakes = (kick: 'punt' | 'field-goal', kicked: number) => {
      if (desperate || won || fakeShown(m, s)) return null;
      const f = bestFake(m, w, kick, setFor(m, s, kick), toGoal, kicked, nerve);
      return f && f[1] > Math.max(kicked, goWorth) ? f[0] : null;
    };
    if (kickWorth >= Math.max(puntWorth, goWorth))
      return byId(fakes('field-goal', kickWorth) ?? 'field-goal');
    if (puntWorth >= goWorth) return byId(fakes('punt', puntWorth) ?? 'punt');
  }
  return null;
}
/**
 * Whether a fake punt is a threat here to the side receiving it: one of the punting side's fakes
 * against the return this staff would send out (as its film of each fake against it has it)
 * leaves that side better off than the punt, as this staff reckons both from what it has seen
 * of them today (their kickers as it knows them), and they haven't shown a fake today (once
 * they have, nobody is fooled).
 */
function fakeThreat(m: Match) {
  const s = m.possession,
    def = other(m, s),
    toGoal = 100 - m.spot;
  if (fakeShown(m, s) || m.down !== 4) return false;
  const w = FV.worthOf(seenOf(m, s), seenOf(m, def)),
    punt = FV.fourthChoices(w, m.distance, toGoal).punt,
    f = bestFake(m, w, 'punt', setFor(m, s, 'punt'), toGoal, punt, 1);
  return !!f && f[1] > punt;
}
/** Whether a side has run a fake today. */
const fakeShown = (m: Match, side: string) =>
  m.events.some(
    (e) =>
      e.offense === side &&
      (FAKE_UNITS.punt.includes(e.offenseCall) || FAKE_UNITS['field-goal'].includes(e.offenseCall)),
  );
/** The fakes a staff calls from each kick's set. */
const FAKE_UNITS: Record<'punt' | 'field-goal', string[]> = {
  punt: ['fake-punt'],
  'field-goal': ['fake-field-goal'],
};
/** The unit the side receiving a kick sends out when it isn't set for a fake: the return that
 *  does best against the punts that look like it, or the block through its better rusher. */
function setFor(m: Match, kicking: string, kick: 'punt' | 'field-goal') {
  const receiving = other(m, kicking);
  return kick === 'punt'
    ? staffReturn(
        m,
        kicking,
        receiving,
        PUNT_UNITS,
        PUNT_RETURN_UNITS,
        looks('punt'),
        null,
        kicking,
      )
    : fgBlock(m, receiving, kicking);
}
/**
 * The best of a kick's fakes against a unit as a staff feels it (`FV.goFor` against the safe
 * choice, misses felt `aversion` times as much): its snaps from that set against that unit as
 * the fake's film has them. Its unit and that feeling, or null with no film of it.
 */
function bestFake(
  m: Match,
  w: FV.Worth,
  kick: 'punt' | 'field-goal',
  against: string,
  toGoal: number,
  safe: number,
  aversion: number,
): [string, number] | null {
  const bins = FV.GAIN_BINS.length;
  let best: [string, number] | null = null;
  for (const unit of FAKE_UNITS[kick]) {
    const reel = FAKE_FILM[unit]?.[against],
      n = reel?.[bins + 2];
    if (!reel || !n) continue;
    const odds = reel.slice(0, bins + 1).map((x) => x / n),
      v = FV.goFor(w, m.distance, toGoal, safe, aversion, odds, n);
    if (!best || v > best[1]) best = [unit, v];
  }
  return best;
}
/**
 * How much an offense's staff likes each call here: as often as its call sheet has it, its runs
 * and its throws in the shares its game plan runs them (runRate), and each kind of call (film)
 * the more the surer the staff is that it leaves the offense better off here than its calls do
 * on the whole (`tilts`: a game won makes a call that keeps the clock running and the ball safe
 * worth more, `stakes`).
 */
function offenseWeights(m: Match) {
  const s = m.possession,
    p = m.teams[s].plan,
    book = sheet(p.offense),
    // the staff knows its quarterback as a runner next to its back: his share of a run's
    // carries goes by the two of them on the one scale for skill against skill (`versus`)
    runner = (a: Athlete | undefined) =>
      (skill(m, a, 'burst') + skill(m, a, 'vision') + skill(m, a, 'power')) / 3,
    qbRuns = versus(
      runner(group(m, s, 'RB', 1, false, false, false)[0]),
      runner(group(m, s, 'QB', 1, false, false, false)[0]),
    ),
    listed = (x: Play) =>
      (x.systems[p.offense] ?? 0) * (x.concept === 'qb-sneak' ? 1 : 1 - x.keep + x.keep * qbRuns),
    runs = book.run.reduce((n, x) => n + (fitsDown(m, x) ? listed(x) : 0), 0),
    passes = book.pass.reduce((n, x) => n + (fitsDown(m, x) ? listed(x) : 0), 0),
    runShare = cap(p.runRate, 0, 100) / 100,
    usual = (x: Play) =>
      (fitsDown(m, x) ? listed(x) : 0) *
      (x.kind === 'run' ? (runs ? runShare / runs : 0) : passes ? (1 - runShare) / passes : 0),
    kinds = new Map<string, number>();
  for (const x of [...book.run, ...book.pass])
    kinds.set(offenseClass(x), (kinds.get(offenseClass(x)) ?? 0) + usual(x));
  const values = snapValues(m, staffWorth(m, s)),
    against = expectedDefense(m, other(m, s), s),
    stake = stakes(m, s),
    at = situationOf(m.distance, 100 - m.spot),
    worth = new Map<string, Reckoned>();
  for (const c of kinds.keys()) worth.set(c, reckon(values, mixOf(c, against, at), stake));
  const tilt = tilts(worth, kinds);
  return (x: Play) => usual(x) * (tilt.get(offenseClass(x)) ?? 1);
}
/** A kind of call's snaps as a staff reckons them here: what the down they leave is worth to the
 *  offense on the whole (the clock's running in it), and how unsure that is. */
type Reckoned = { v: number; se: number };
/**
 * A kind of call's worth here (football-value): its film against the defense expected (`odds`,
 * standing on KNOWN_SNAPS, never moved by today's snaps); each way it can go by the down it
 * leaves the offense, how far apart those ways are by what the score makes a swing worth, and
 * the clock it runs off (as often as its film has the clock run on), each as `stakes` has them.
 */
function reckon(values: number[], odds: number[], stake: Stakes): Reckoned {
  const bins = FV.GAIN_BINS.length,
    k = FV.KNOWN_SNAPS,
    p = (i: number) => odds[i];
  let v = 0,
    v2 = 0;
  for (let i = 0; i <= bins; i++) {
    const x = values[i];
    v += p(i) * x;
    v2 += p(i) * x * x;
  }
  const stops = odds[bins + 1],
    spread = Math.max(1e-6, v2 - v * v);
  return {
    v: v + stake.swing * spread + (1 - stops) * stake.clock,
    se: Math.sqrt(spread / k),
  };
}
/** Whether this snap is the half's last: its clock runs out before another could follow (in
 *  overtime there is no clock). */
const lastSnap = (m: Match) => {
  if ((m.quarter !== 2 && m.quarter !== 4) || m.otRound) return false;
  const at = snapClock(m);
  return at > 0 && at <= SNAP_TAKES;
};
/** The game clock as the next snap goes, as its offense's staff reckons it: a running clock
 *  loses the seconds the staff takes getting the snap off (`staffRunoff`, the same seconds the
 *  game takes off it). */
const snapClock = (m: Match) => m.clock - (m.clockRunning ? staffRunoff(m, m.possession) : 0);
/** What each way a snap can go (football-value's GAIN_BINS, then turned over) leaves the
 *  offense from this down, as `w` has the downs; on the half's last snap (`lastSnap`) only what
 *  it scores, since no down comes after it. */
function snapValues(m: Match, w: FV.Worth) {
  const toGoal = 100 - m.spot;
  // a two-point try: in the end zone it is two points, short of it nothing, the down over
  if (m.phase === 'try') return [...FV.GAIN_BINS.map((g) => (g >= toGoal ? 2 : 0)), 0];
  if (lastSnap(m)) return [...FV.GAIN_BINS.map((g) => (g >= toGoal ? FV.TOUCHDOWN : 0)), 0];
  return [
    ...FV.GAIN_BINS.map((g) => FV.afterPlay(w, m.down, m.distance, toGoal, g)),
    FV.turnoverWorth(w, toGoal),
  ];
}
/** A kind of call's film against each kind of defense in this kind of situation, as often as
 *  each is expected: by gain bin and turned over (football-value's usual snap there where it
 *  has no film), then the share that stopped the clock. */
function mixOf(c: string, against: Map<string, number>, at: Situation) {
  const bins = FV.GAIN_BINS.length,
    out = new Array(bins + 2).fill(0);
  let had = 0;
  for (const [d, share] of against) {
    const reel = FILM[at][c]?.[d];
    if (!reel || !reel[bins + 2]) continue;
    for (let i = 0; i < bins + 2; i++) out[i] += (share * reel[i]) / reel[bins + 2];
    had += share;
  }
  if (!had) {
    const usual = FV.usualOdds(at);
    return [...usual, 0.5];
  }
  return out.map((x) => x / had);
}
/** The kind of call a snap was, from its offense's call (none for a kick, a kneel or a spike). */
function classOfCall(e: PlayEvent) {
  const x = playOf(e.offenseCall);
  return x && x.kind !== 'special' ? offenseClass(x) : null;
}
/** The kind of defense a snap met, as the other staff sees it on the film between series: only
 *  what the tape shows (`defenseClass`: a goal-line or prevent package, how many stood in the
 *  box, whether five or more came, man or zone behind them), never the call's name or its
 *  assignments. */
function classOfDefense(e: PlayEvent) {
  const d = callOf(e.defenseCall);
  return d ? defenseClass(d) : null;
}
/** The defense a staff expects from the other side: each kind of call as often as its system has
 *  them as film of it shows it (not the other staff's own game plan, its pressure share or its
 *  coverage), never moved by what it has called today. */
function expectedDefense(m: Match, defense: string, offense: string) {
  const p = m.teams[defense].plan,
    calls = defenseSheet(p.defense),
    out = new Map<string, number>();
  let all = 0;
  for (const d of calls) all += d.systems[p.defense] ?? 0;
  for (const d of calls) {
    const k = defenseClass(d);
    out.set(k, (out.get(k) ?? 0) + (d.systems[p.defense] ?? 0) / (all || 1));
  }
  let sum = 0;
  for (const v of out.values()) sum += v;
  for (const [k, v] of out) out.set(k, v / (sum || 1));
  return out;
}
/**
 * How sure a staff is that each kind of call leaves it better off than its calls do on the whole
 * (`kinds`, each as often as it calls it): the gap in worth over how unsure it is of that kind
 * (the normal curve, in its logistic form), doubled so an even read leaves it as often as ever.
 */
function tilts(worth: Map<string, Reckoned>, kinds: Map<string, number>) {
  let mean = 0,
    all = 0;
  for (const [c, n] of kinds) {
    mean += n * (worth.get(c)?.v ?? 0);
    all += n;
  }
  mean /= all || 1;
  const out = new Map<string, number>();
  for (const [c, x] of worth)
    out.set(c, 2 / (1 + DM.exp((-NORMAL_LOGISTIC * (x.v - mean)) / Math.max(1e-6, x.se))));
  return out;
}
/** What the score makes a snap's clock and its swing worth to the side with the ball (`stakes`). */
type Stakes = { clock: number; swing: number };
/**
 * What the score makes a snap worth beyond the points it leaves, in points of the next score, to
 * the side with the ball: the clock running through it (`clock`, the drives the time between
 * snaps takes off the game, one a side, at a usual drive's pace (`drivePace`), by what that does
 * to its odds of winning over what a score's points do to them), and how far apart the ways it
 * can go are (`swing`, a share of their spread: how much more a score's points lose it than
 * they win it). Ahead it wants the clock run and the snap safe; behind, the clock stopped and
 * the long shot.
 */
function stakes(m: Match, s: string): Stakes {
  const st = staked(m, s);
  if (!st) return NO_STAKES;
  const { lead, left, win, now, up, down, point } = st;
  return {
    clock:
      (((win(lead, left - 2) - now) / 2) * (ownRunoff(m, m.possession) / drivePace(m))) / point,
    swing: (up - 2 * now + down) / (FV.TOUCHDOWN * FV.TOUCHDOWN) / point / 2,
  };
}
const NO_STAKES: Stakes = { clock: 0, swing: 0 };
/** The win odds `stakes` reads a snap by, or null when no score left either way moves them (the
 *  game decided) or in overtime. */
function staked(m: Match, s: string) {
  if (m.otRound) return null;
  const o = other(m, s),
    lead = score(m, s) - score(m, o),
    [left, then] = drivesAhead(m, s),
    mine = drivesOf(m, s),
    theirs = drivesOf(m, o),
    win = (l: number, n: number) => FV.winOdds(l, n, mine, theirs, false, then),
    now = win(lead, left),
    up = win(lead + FV.TOUCHDOWN, left),
    down = win(lead - FV.TOUCHDOWN, left),
    // a score's points either way, a point at a time
    point = (up - down) / (2 * FV.TOUCHDOWN);
  return point < 1e-12 ? null : { lead, left, win, now, up, down, point };
}
/** A side ahead with the game decided (`decided`): the side behind needs more scores than it
 *  has drives left, even scoring on every one of them. */
function wonAlready(m: Match, s: string) {
  return score(m, s) > score(m, other(m, s)) && decided(m) > 0;
}
function callDefense(m: Match, r: () => number, against?: Play): Defense {
  return weighted(defenseSheet(m.teams[other(m)].plan.defense), defenseWeights(m, against), r);
}
/**
 * How much a defense's staff likes each call against this offense here: the calls that match the
 * personnel it sees (a defensive back for each receiver past two, as near as its sheet has, and
 * a heavy front against a set with no receiver, wherever it lines up), only its coverage when its game plan
 * plays one; as often as its call sheet has them, its pressures in the share its game plan sends
 * them; and each kind of defense the more the surer the staff is that it leaves the offense
 * worse off here than its calls do on the whole, against the calls it expects from this personnel
 * (the offense's system as film shows it, and what it has called today), each by its film.
 */
function defenseWeights(m: Match, against?: Play) {
  const off = m.possession,
    d = other(m),
    p = m.teams[d].plan,
    op = m.teams[off].plan,
    calls = defenseSheet(p.defense),
    // a defensive back for each receiver past two; against no receiver at all (a heavy set
    // anywhere on the field) the heavy front, with its three
    backs =
      against && against.kind !== 'special'
        ? against.groups.WR === 0
          ? 3
          : Math.min(6, 4 + Math.max(0, against.groups.WR - 2))
        : -1,
    miss = (x: Defense) => (backs < 0 ? 0 : Math.abs(x.groups.CB + x.groups.S - backs)),
    near = Math.min(...calls.map(miss)),
    coverage = p.coverage === 'man' || p.coverage === 'zone' ? p.coverage : null,
    plays = (x: Defense) =>
      miss(x) === near &&
      (!coverage || x.coverage === coverage || !calls.some((y) => y.coverage === coverage)),
    listed = (x: Defense) => (plays(x) ? (x.systems[p.defense] ?? 0) : 0),
    pressures = calls.reduce((n, x) => n + (x.family === 'pressure' ? listed(x) : 0), 0),
    rest = calls.reduce((n, x) => n + (x.family === 'pressure' ? 0 : listed(x)), 0),
    share = cap(p.pressure, 0, 100) / 100,
    usual = (x: Defense) =>
      listed(x) *
      (x.family === 'pressure'
        ? pressures
          ? share / pressures
          : 0
        : rest
          ? (rest && pressures ? 1 - share : 1) / rest
          : 0),
    kinds = new Map<string, number>();
  for (const x of calls) kinds.set(defenseClass(x), (kinds.get(defenseClass(x)) ?? 0) + usual(x));
  // the calls it expects from this personnel: the offense's system as film of it shows it (each
  // call as often as the system has it, not the other staff's own game plan), never moved by
  // its calls today
  const book = sheet(op.offense),
    same = (x: Play) => !against || against.kind === 'special' || x.personnel === against.personnel,
    theirs = [...book.run, ...book.pass].filter(same),
    weight = theirs.reduce((n, x) => n + (x.systems[op.offense] ?? 0), 0),
    expect = new Map<string, number>();
  for (const x of theirs) {
    const c = offenseClass(x),
      v = (x.systems[op.offense] ?? 0) / (weight || 1);
    expect.set(c, (expect.get(c) ?? 0) + v);
  }
  let all = 0;
  for (const v of expect.values()) all += v;
  // the offense's worth as the defense's staff has seen the game, each kind of defense by what
  // the offense's calls do against it: the defense likes it the more the less they do
  const values = snapValues(m, staffWorth(m, off, d)),
    stake = stakes(m, off),
    at = situationOf(m.distance, 100 - m.spot),
    worth = new Map<string, Reckoned>();
  for (const k of kinds.keys()) {
    let v = 0,
      var_ = 0;
    for (const [c, n] of expect) {
      const x = reckon(values, mixOf(c, new Map([[k, 1]]), at), stake);
      v += (n / (all || 1)) * x.v;
      var_ += (n / (all || 1)) * x.se * x.se;
    }
    worth.set(k, { v: -v, se: Math.sqrt(var_) });
  }
  const tilt = tilts(worth, kinds);
  return (x: Defense) => usual(x) * (tilt.get(defenseClass(x)) ?? 1);
}
/**
 * How far down the depth chart a blowout goes: never before the fourth quarter; then the second unit
 * once the side behind needs more scores than the game has drives left (an onside kick after
 * each score) (a touchdown and two on each, at a usual drive's pace) and the
 * side ahead is as sure of winning as when it plays the clock out (`WON`: its odds with the side
 * behind hurrying every drive it has left, onside kicks and all, so a side still playing for it
 * two scores down late plays it with its starters); the third once the side behind needs more
 * than one beyond that. Until then both staffs play their starters.
 */
function decided(m: Match) {
  // nobody benches before the fourth quarter
  if (m.otRound || m.quarter < 4) return 0;
  const margin = Math.abs(score(m, m.home) - score(m, m.away));
  // the side behind with the most it could make of its drives, late in the game every drive
  // left (an onside kick after each score): a touchdown and two on each
  const theirs = drivesLeft(m),
    need = Math.ceil(margin / (FV.TOUCHDOWN + 1));
  // and two scores is still a game while the side behind has a drive left
  if (need <= theirs || (need <= 2 && theirs >= 1)) return 0; // @rule
  // (the side behind hurrying the drives it needs, as `drivesLeft` counts them)
  const ahead = score(m, m.home) > score(m, m.away) ? m.home : m.away,
    behind = other(m, ahead),
    win = FV.winOdds(
      score(m, ahead) - score(m, behind),
      drivesLeft(m),
      drivesOf(m, ahead),
      drivesOf(m, behind),
      m.possession !== ahead,
    );
  if (win < WON) return 0;
  return need > theirs + 1 ? 2 : 1;
}
/** The unit both staffs play on this drive: whether the game is decided (`decided`) is weighed
 *  as a drive begins (before the first, as the game stands), as a staff changes its men between
 *  series and not in the middle of one
 *  (a side behind playing for it keeps its quarterback through the drive it is on). */
function series(m: Match) {
  return m.bench ?? decided(m);
}
/** The seconds between the whistle and the offense at the line, before its play clock use. */
export const HUDDLE = 14;
/** The game clock at the two-minute timeout of the second and fourth quarters, seconds. */
const TWO_MINUTES = 120;
/** Whether the half's two-minute timeout is still to come. */
function twoMinuteDue(m: Match) {
  return (
    !m.otRound && (m.quarter === 2 || m.quarter === 4) && !m.twoMinute.includes(String(m.quarter))
  );
}
/** The two-minute timeout: the clock stops, and starts again on the snap. */
function twoMinuteTimeout(m: Match, b: ReturnType<typeof before>) {
  m.twoMinute.push(String(m.quarter));
  breather(m, TIMEOUT_REST);
  delete m.readyDelay;
  delete m.onReady;
  delete m.shortClock;
  m.clockRunning = false;
  event(m, b, 'two-minute', 0, 'Automatic two-minute timeout.');
}
/** Seconds from the whistle to the referee's ready signal after the officials spot the ball. */
const READY_SPOT = 10;
/** The play clock an offense has once it is at the line, seconds (the forty from the whistle,
 *  less the huddle). */
export const PLAY_CLOCK = 25;
/** The play clock an offense has at the line (`line` seconds after the whistle): all of it, or
 *  on the 25-second clock (`Match.shortClock`, started at the ready signal) what is left of it
 *  once it is there. */
export const lineClock = (m: Match, line = HUDDLE) =>
  PLAY_CLOCK - (m.shortClock && m.clockRunning ? Math.max(0, line - READY_SPOT) : 0);
/**
 * How long a staff's offense lets the clock run between snaps, seconds: hurrying when the clock
 * is its enemy (behind late in the game), the whole play clock when it is protecting a lead, and
 * otherwise its own tempo.
 */
export function staffRunoff(m: Match, off: string) {
  const own = ownRunoff(m, off);
  // behind late with the clock in it: no huddle, every snap (`chasing`)
  if (m.possession === off && chasing(m, off)) return HURRY;
  if (m.quarter === 2 && !m.otRound && m.phase === 'scrimmage' && m.possession === off) {
    const toGoal = 100 - m.spot,
      stops = m.timeouts[off] ?? 0,
      reaches = (between: number, goal: boolean) =>
        reachesInTime(m, off, toGoal, m.clock, stops, between, goal);
    // before the half an offense with no way into its range in the time left runs it out
    if (!reaches(HURRY, false)) return MILK;
    // and one whose own pace leaves it too few snaps to get to the end zone hurries: every
    // second is snaps toward points, its field goal range and on toward the end zone
    if (!reaches(own, true)) return HURRY;
  }
  // with the clock not yet in the game the quickest it goes is an up-tempo offense's pace: the
  // no-huddle sprint to the line (`HURRY`) is for the clock fights above
  return paced(m, off, own, Math.min(own, UP_TEMPO), MILK);
}
/**
 * Which way a staff wants the clock on a snap (`SnapSetup.clockWants`), as it sets its pace by
 * it with the ball (`staffRunoff`): stopped when it hurries, running when it takes the whole
 * play clock (a game won, or a half it can't score in), neither at its own pace. A side without
 * the ball reckons it as if the ball were its own where the snap is (a return of a turnover).
 */
export function staffClockWant(m: Match, s: string): -1 | 0 | 1 {
  if (m.otRound) return 0;
  const w =
      m.possession === s ? m : { ...m, possession: s, spot: 100 - m.spot, down: 1, distance: 10 },
    r = staffRunoff(w, s);
  return r <= HURRY ? 1 : r >= MILK ? -1 : 0;
}
/** The seconds an offense takes between snaps at its own tempo, before the clock moves it. */
function ownRunoff(m: Match, off: string) {
  const tempo = m.teams[off].plan.tempo;
  return FV.TEMPO_BETWEEN[tempo === 'hurry' || tempo === 'slow' ? tempo : 'plain'];
}
/** The fewest and the most seconds an offense can take between snaps with the clock running. */
const HURRY = FV.HURRY,
  MILK = 36,
  /** An up-tempo offense's seconds between snaps (`FV.TEMPO_BETWEEN`). */
  UP_TEMPO = FV.TEMPO_BETWEEN.hurry;
/**
 * The seconds a staff takes between snaps: its own pace (`own`), unless the clock moves its odds
 * of winning by a swing it feels (`feltSwing`, `CLOCK_FEEL`) between that and the quickest it can go (`fast`)
 * or the longest it can take (`slow`): then whichever of those does the most for them. A game
 * already won it plays out with the clock running. `per`: the game clock's seconds in each.
 */
function paced(m: Match, s: string, own: number, fast: number, slow: number, per = 1) {
  if (protectLead(m, s)) return slow;
  const quick = -feltSwing(m, s, (own - fast) * per),
    long = feltSwing(m, s, (slow - own) * per);
  if (Math.max(quick, long) < CLOCK_FEEL) return own;
  return quick > long ? fast : slow;
}
/**
 * A fourth down's choices by the odds of winning each leaves the offense, as its staff reckons
 * them (`winFrom`): going for it (a first down, `gained`, as often as its snaps make the line
 * to gain here, `made`; the ball over on downs otherwise, `failed`), the field goal (made as often as its kicker would,
 * the other side's ball where it was snapped or at the twenty when missed, `FV.missedFieldGoalAt`) and the punt (where its
 * punter's punt comes down, or a touchback).
 */
function fourthWins(m: Match, w: FV.Worth, toGoal: number) {
  const s = m.possession,
    o = other(m),
    made = FV.madeOdds(w, m.distance, toGoal),
    fg = w.seen.fg[toGoal] ?? 0,
    land = toGoal - w.seen.punt,
    // where the other side starts next: in overtime at the 25, whatever this possession does
    next = (toGoal: number) => (m.otRound ? OT_TO_GOAL : toGoal),
    gained =
      m.distance >= toGoal
        ? winFrom(m, s, o, next(KICKOFF_TO_GOAL), FV.TOUCHDOWN)
        : winFrom(m, s, s, toGoal - m.distance),
    missedAt = FV.missedFieldGoalAt(toGoal);
  return {
    made,
    gained,
    failed: winFrom(m, s, o, next(100 - toGoal)),
    kick:
      fg > 0
        ? fg * winFrom(m, s, o, next(KICKOFF_TO_GOAL), 3) +
          (1 - fg) * winFrom(m, s, o, next(missedAt))
        : 0,
    punt: winFrom(m, s, o, next(land <= 0 ? 80 : 100 - land)),
  };
}
/** Where an overtime possession starts, yards from the goal (the 25), before the third. */
const OT_TO_GOAL = 25;
/** Where the other side usually starts after a kickoff, yards from the goal it attacks (a
 *  touchback's). */
const KICKOFF_TO_GOAL = 75;
/** About how long a snap takes from the snap to the whistle, seconds (`FV.SNAP_TAKES`). */
const SNAP_TAKES = FV.SNAP_TAKES;
/** How long a kneel takes from the snap to the whistle, seconds. */
const KNEEL_TAKES = 2;
/** The nearest a last-snap throw into the end zone is thrown from (closer, the offense's own
 *  calls get there), yards from the goal. */
const HAIL_FROM = 30;
/**
 * The farthest from the goal side `s`'s passer can put a throw into the end zone, yards: the
 * longest his arm throws it through the day's air (`FC.throwRange`, as on the field), less the
 * Hail Mary's drop behind the line he throws it from (under center or in the gun, its seven
 * steps take him the same depth). His staff knows his arm.
 */
function hailReach(m: Match, s: string) {
  const qb = group(m, s, 'QB', 1, false, false, false)[0];
  if (!qb) return 0;
  return (
    FC.throwRange(FC.armSpeed(skill(m, qb, 'armStrength')), density(m.weather), windAlong(m, s)) +
    DROP_UNDER[PASS['hail-mary'].drop]
  );
}
/**
 * Whether kneeling on every down left runs the clock out: each kneel's own seconds, and the
 * clock running out to the play clock between them except where the other side has a timeout
 * left to stop it.
 */
function kneelsOut(m: Match) {
  return kneelsLeave(m) <= 0;
}
/** The seconds left once kneeling on every down left has run what it can off the clock
 *  (`kneelsOut`: none). */
function kneelsLeave(m: Match) {
  const kneels = 5 - m.down,
    stopped = Math.min(kneels - 1, m.timeouts[other(m)] ?? 0);
  return m.clock - (kneels * KNEEL_TAKES + (kneels - 1 - stopped) * MILK);
}
/**
 * Whether a side with the ball `toGoal` from the goal reckons it gets into its field goal range
 * (`goal`: into the end zone) in `seconds` with `stops` timeouts: the snaps it has, each
 * `SNAP_TAKES`, with `between` seconds back to the line after each one that leaves the clock
 * running (at a hurry, `HURRY`, unless told) and each timeout saving the time between two, at
 * the yards a throw against the clock gets (`HURRY_THROW`: real college dropbacks, a throw not
 * caught or a catch out of bounds stopping the clock).
 */
function reachesInTime(
  m: Match,
  s: string,
  toGoal: number,
  seconds: number,
  stops: number,
  between = HURRY,
  goal = false,
) {
  const w = staffWorth(m, s);
  let range = 0;
  for (let t = Math.min(99, Math.floor(toGoal)); t >= 1 && !range && !goal; t--)
    if ((w.seen.fg[t] ?? 0) > 0) range = t;
  if (range >= toGoal) return true;
  const { gain, stops: stopped } = HURRY_THROW,
    snaps =
      Math.max(0, seconds + Math.max(0, stops) * between) / (SNAP_TAKES + (1 - stopped) * between);
  return snaps * gain >= toGoal - range;
}
/**
 * Whether a staff ices the other side's field goal with a timeout: one that decides the game (its
 * odds of winning after a miss and after a make more than an even chance apart, the ball its own
 * next either way) with too little time left after it for the timeout to be worth more on a
 * drive of its own.
 */
export function staffIces(m: Match, d: string) {
  const s = other(m, d),
    lead = score(m, d) - score(m, s),
    left = drivesLeft(m),
    after = (l: number) =>
      FV.winOdds(l, Math.max(0, left - 1), drivesOf(m, d), drivesOf(m, s), false);
  return left < 2 && after(lead) - after(lead - 3) > 0.5;
}
/** How sure a staff must be of winning before it plays the clock out, the whole play clock
 *  every snap: past it the seconds left move its odds too little to feel (`feltSwing`). */
const WON = 0.99;
/** A game its staff is sure it has won (`WON`). */
const protectLead = (m: Match, s: string) => !m.otRound && winNow(m, s) >= WON;
/**
 * A staff's timeout with the clock running, where the seconds it saves are worth it and it still
 * has downs to spend them on. At the end of either half a defense the clock works against (to get
 * the ball back with time to use it) stops it once the offense could run it out on the downs it
 * has left. In the second half an offense the clock works against stops it once the time left is
 * no more than its timeouts can cover at a hurry; at the end of the first half (its timeouts
 * don't carry over) an offense still able to score stops it in that time.
 * `staff` names the schools whose staff decides (the rest are a person's call).
 */
function cpuTimeout(m: Match, staff = (_: string) => true) {
  if (m.otRound || !m.clockRunning || m.phase !== 'scrimmage') return;
  const s = m.possession,
    d = other(m),
    // the clock between snaps the offense takes, and the time one snap with it takes
    runoff = staffRunoff(m, s),
    cover = (n: number) => n * (SNAP_TAKES + HURRY) >= m.clock;
  if (m.quarter === 2) {
    const toGoal = 100 - m.spot,
      w = staffWorth(m, s);
    if (
      canCallTimeout(m, s) &&
      staff(s) &&
      cover(m.timeouts[s]) &&
      ((w.seen.fg[toGoal] ?? 0) > 0 || toGoal <= hailReach(m, s))
    )
      return timeout(m, s);
  }
  if (m.quarter < 2) return;
  if (m.quarter === 2) {
    // before the half a defense stops the clock for a drive of its own: when the offense has no
    // way into its range in the time left (it will punt, or kneel), and the seconds saved get
    // the defense into its own range from where the punt leaves it, as they wouldn't without
    if (
      canCallTimeout(m, d) &&
      staff(d) &&
      !reachesInTime(m, s, 100 - m.spot, m.clock, m.timeouts[s])
    ) {
      const ws = staffWorth(m, s),
        land = 100 - m.spot - ws.seen.punt,
        theirs = land <= 0 ? 80 : Math.round(100 - land),
        // the offense's downs to the punt, with the time between them saved by a timeout each
        // as far as the defense's go
        snaps = 5 - m.down,
        stops = Math.min(m.timeouts[d], snaps - 1),
        stopped = m.clock - snaps * SNAP_TAKES - (snaps - 1 - stops) * runoff,
        run = m.clock - snaps * SNAP_TAKES - (snaps - 1) * runoff;
      if (
        reachesInTime(m, d, theirs, stopped, m.timeouts[d] - stops) &&
        !reachesInTime(m, d, theirs, run, m.timeouts[d])
      )
        timeout(m, d);
    }
    return;
  }
  // in the second half, the time left in the game (the third quarter's and the fourth's), not
  // in the quarter: the end of the third is no deadline
  const left = Math.max(0, 4 - m.quarter) * quarterSeconds(m) + m.clock; // @rule: a quarter's seconds
  // (a side behind late with the clock in it, `chasing`, stops it however far behind it is)
  if (
    canCallTimeout(m, d) &&
    staff(d) &&
    (chasing(m, d) || -feltSwing(m, d, runoff) >= CLOCK_FEEL) &&
    (5 - m.down) * (SNAP_TAKES + runoff) >= left
  )
    timeout(m, d);
  else if (
    canCallTimeout(m, s) &&
    staff(s) &&
    (chasing(m, s) || -feltSwing(m, s, runoff) >= CLOCK_FEEL) &&
    m.timeouts[s] * (SNAP_TAKES + HURRY) >= left
  )
    timeout(m, s);
}
const callById = (id: string) => FOOTBALL_DEFENSE_BY_ID.get(id);
const playById = (id: string) => FOOTBALL_PLAYS_BY_ID.get(id);
const FOOTBALL_PLAYS_BY_ID = new Map(FOOTBALL_PLAYS.map((p) => [p.id, p])),
  FOOTBALL_DEFENSE_BY_ID = new Map(FOOTBALL_DEFENSE.map((p) => [p.id, p]));
/** One state transition. Default outcomes emerge from calls, personnel, context and random execution. */
export function stepMatch(m: Match, choices: Choices = {}): Match {
  if (m.phase === 'final') return m;
  const on = new Set<string>(),
    quarter = m.quarter,
    seen = m.events.length;
  FIELD.set(m, on);
  try {
    simSnap(m, choices);
  } finally {
    FIELD.delete(m);
  }
  if (m.events.length > seen && on.size) tire(m, on, quarter);
  return m;
}
function simSnap(m: Match, choices: Choices) {
  if (m.cursor > 1000) throw Error('Football simulation exceeded its play limit.');
  const r = seeded(m.seed + ':event:' + m.cursor++),
    b = before(m),
    off = m.possession,
    def = other(m),
    o = m.teams[off],
    d = m.teams[def];
  if (m.phase !== 'try' && !m.otRound && m.clock === 0 && !m.untimedDown) {
    endPeriod(m);
    event(
      m,
      b,
      'period',
      0,
      (m.phase as string) === 'final'
        ? 'Final whistle.'
        : m.otRound
          ? 'Overtime begins.'
          : 'Period ends.',
    );
    return m;
  }
  if (m.phase !== 'try' && m.phase !== 'kickoff' && !m.otRound) {
    cpuTimeout(m);
    if (twoMinuteDue(m) && m.clock <= TWO_MINUTES) {
      twoMinuteTimeout(m, b);
      return m;
    }
    if (m.clockRunning) {
      const margin = score(m, off) - score(m, def),
        late = m.quarter === 4 && m.clock < 180,
        between =
          off === m.user && choices.tempo === 'hurry'
            ? late && margin < 0
              ? 7
              : 22
            : off === m.user && choices.tempo === 'slow'
              ? 35
              : staffRunoff(m, off),
        // no snap comes before the officials have spotted the ball (`READY_SPOT`), however fast
        // the offense goes; a clock stopped at the whistle and started again on the referee's ready
        // signal (out of bounds, a foul's walk-off) runs only from the ready signal to the snap, as
        // in live games
        runoff = m.readyDelay ?? Math.max(READY_SPOT, between) - (m.onReady ? READY_SPOT : 0);
      delete m.readyDelay;
      delete m.onReady;
      delete m.shortClock;
      if (twoMinuteDue(m) && m.clock > TWO_MINUTES && m.clock - runoff < TWO_MINUTES) {
        m.clock = TWO_MINUTES;
        return m;
      }
      m.clock = Math.max(0, m.clock - runoff);
    }
    if (m.clock === 0 && !m.untimedDown) {
      endPeriod(m);
      event(
        m,
        b,
        'period',
        0,
        (m.phase as string) === 'final'
          ? 'Final whistle.'
          : m.otRound
            ? 'Overtime begins.'
            : 'Period ends.',
      );
      return m;
    }
  }
  b.clock = m.clock;
  if (m.phase === 'kickoff') {
    const receiver = off,
      kicking = m.kickTeam,
      onside =
        human(m, kicking) && choices.special
          ? choices.special === 'onside'
          : m.quarter === 4 &&
            m.clock < 180 &&
            score(m, receiver) - score(m, kicking) > 0 &&
            score(m, receiver) - score(m, kicking) <= 16;
    if (onside) {
      const recovered = r() < 0.13,
        receiving = recovered ? kicking : receiver;
      m.clock = Math.max(0, m.clock - 2);
      beginDrive(m, receiving, recovered ? 45 : 55);
      event(
        m,
        b,
        'onside',
        0,
        kicking + ' attempts an onside kick. ' + receiving + ' recovers.',
        'Onside kick',
        'Hands team',
      );
      return m;
    }
    const k = group(m, kicking, 'K', 1)[0],
      returner = group(m, receiver, 'WR', 2, true)[1] || group(m, receiver, 'RB', 1, true)[0],
      squib = human(m, kicking) && choices.special === 'squib',
      touchback = !squib && r() < cap(0.57 + overNorm(m, k, 'kickPower', 'K') * 0.006, 0.25, 0.9);
    let gain = 0,
      start = 25,
      text = 'Touchback. ' + receiver + ' starts at its own 25.';
    if (!touchback) {
      // a squib bounces to the up-men: no long return, but a shorter field
      const landing = squib
        ? 22 + Math.floor(r() * 8)
        : cap(Math.round(5 - overNorm(m, k, 'kickPower', 'K') * 0.12 + (r() - 0.5) * 10), 0, 12);
      gain = squib
        ? Math.round(3 + r() * 9)
        : Math.round(
            12 + r() * 20 + overNorm(m, returner, 'burst', returner?.position ?? 'WR') * 0.1,
          );
      if (!squib && r() < 0.007) gain = 100 - landing;
      gain = Math.min(100 - landing, gain);
      start = landing + gain;
      bump(m, returner, receiver, 'returnYards', gain);
      m.clock = Math.max(0, m.clock - 5 - Math.floor(r() * 5));
      text =
        (returner?.name || receiver) +
        (squib ? ' fields the squib kick and returns it ' : ' returns the kickoff ') +
        yards(gain) +
        '.';
    }
    beginDrive(m, receiver, start);
    if (start >= 100) {
      bump(m, returner, receiver, 'returnTD');
      touchdown(m, receiver);
      text += ' Touchdown.';
    }
    event(
      m,
      b,
      'kickoff',
      gain,
      text,
      'Kickoff return',
      squib ? 'Squib kick' : 'Kick deep',
      returner?.id,
    );
    return m;
  }
  if (m.phase === 'try') {
    const s = m.tryTeam,
      ds = other(m, s),
      p = m.teams[s].plan,
      k = group(m, s, 'K', 1)[0],
      two =
        m.otRound >= 2 ||
        (human(m, s) && choices.conversion
          ? choices.conversion !== 'one'
          : (m.quarter === 4 && [2, 5, 8, 11, 16].includes(score(m, ds) - score(m, s))) ||
            m.otRound >= 3);
    if (two) {
      const run = human(m, s) && choices.conversion === 'two-run',
        qb = group(m, s, 'QB', 1, true)[0],
        target = run ? group(m, s, 'RB', 1, true)[0] || qb : group(m, s, 'WR', 2, true)[0],
        defenders = [
          ...group(m, ds, 'DL', 4),
          ...(run ? group(m, ds, 'LB', 3) : group(m, ds, 'CB', 3)),
        ],
        // short yardage: drive blocking and breaking tackles against shedding and tackling, or a
        // quick throw and a route against the rush and tight coverage
        adv = run
          ? (avg(m, group(m, s, 'OL', 5), 'runBlock') + skill(m, target, 'power')) / 2 -
            (avg(m, defenders, 'runStop') + avg(m, defenders, 'tackle')) / 2
          : (skill(m, qb, 'shortAccuracy') + getOpen(m, target, 5)) / 2 -
            (avg(m, group(m, ds, 'DL', 4), 'passRush') +
              avg(m, group(m, ds, 'CB', 3), 'manCoverage')) /
              2,
        ok = r() < cap(0.435 + adv * 0.006 + (p.familiarity[p.offense] - 70) * 0.002, 0.16, 0.79);
      const credited = run ? target : qb;
      bump(m, credited, s, 'twoAttempts');
      if (ok) {
        points(m, s, 2);
        bump(m, credited, s, 'twoPoints');
      }
      event(
        m,
        b,
        'try',
        ok ? 3 : 0,
        ok ? 'Two-point conversion succeeds.' : 'Two-point conversion fails.',
        run ? 'Two-point run' : 'Two-point pass',
        'Goal-line coverage',
        credited?.id,
        run ? undefined : target?.id,
      );
    } else {
      const ok = r() < cap(0.93 + overNorm(m, k, 'kickAccuracy', 'K') * 0.002, 0.7, 0.995);
      bump(m, k, s, 'xpAttempts');
      if (ok) {
        points(m, s, 1);
        bump(m, k, s, 'xp');
      }
      event(
        m,
        b,
        'try',
        0,
        ok ? 'Extra point is good.' : 'Extra point misses.',
        'Extra point',
        'Try block',
        k?.id,
      );
    }
    if (m.otRound) endPossession(m);
    else scoreKick(m, s);
    const last = m.events[m.events.length - 1];
    last.afterSpot = m.spot;
    last.afterDown = m.down;
    last.afterDistance = m.distance;
    last.afterPossession = m.possession;
    return m;
  }
  const selected = off === m.user && choices.offense ? playById(choices.offense) : undefined,
    play = selected || callOffense(m, r),
    selectedDef = def === m.user && choices.defense ? callById(choices.defense) : undefined,
    dc = selectedDef || callDefense(m, r);
  if (choices.offense && off === m.user && !selected) throw Error('Choose a valid offensive play.');
  if (choices.defense && def === m.user && !selectedDef)
    throw Error('Choose a valid defensive call.');
  // the eleven on each side, by the positions the formation and the front line up
  const on = play.kind === 'special' ? { RB: 1, WR: 3, TE: 1 } : play.groups;
  const qb = group(m, off, 'QB', 1, true)[0],
    backs = group(m, off, 'RB', Math.max(1, on.RB), true),
    receivers = [...group(m, off, 'WR', on.WR, true), ...group(m, off, 'TE', on.TE, true)],
    ol = group(m, off, 'OL', 5, !!o.plan.depth?.OL?.length),
    dl = group(m, def, 'DL', dc.groups.DL, true),
    lbs = group(m, def, 'LB', dc.groups.LB, true),
    dbs = [...group(m, def, 'CB', dc.groups.CB, true), ...group(m, def, 'S', dc.groups.S, true)],
    defenders = [...dl, ...lbs, ...dbs];
  m.personnel = {
    [off]: [qb, ...backs, ...receivers, ...ol].filter(Boolean).map((p) => p!.id),
    [def]: defenders.map((p) => p.id),
  };
  const familiar = conceptFamiliarity(o.plan, play) - play.complexity * 0.15,
    dfam = callFamiliarity(d.plan, dc),
    teaching =
      // a far better staff wins the chess match, but can't add yards to every snap
      edge((o.offenseCoach ?? o.coach) - (d.defenseCoach ?? d.coach), 12) * 0.05 +
      (familiar - dfam) * 0.025 +
      (off === m.home && !m.neutral ? HOME_EDGE : 0);
  // Fouls, near the rates college officials call them, the same ones the live game calls. A flag
  // takes the place of the snap: the down is replayed from the new spot, or it is a first down
  // where the yards or the foul give one
  const flag = foulOf(play, familiar, r);
  if (flag) {
    const school = flag.defense ? def : off,
      // half the distance to the goal when the yards are more; interference is spotted where
      // it happened down the field
      yards = Math.max(
        1,
        Math.min(
          flag.yards,
          flag.spot ? Math.max(1, play.depth) : flag.yards,
          Math.floor((flag.defense ? 100 - m.spot : m.spot) / 2),
        ),
      ),
      first = flag.defense && (flag.first || yards >= m.distance);
    m.penalties[school].count++;
    m.penalties[school].yards += yards;
    // the walk-off stops the clock; it starts again on the referee's ready signal, as in live
    // games (`clockAfter`): a foul before the snap leaves it as it stood, one on the play starts
    // it on the ready signal unless the play itself stopped it (interference: the pass falls
    // incomplete)
    const restarts = flag.before ? m.clockRunning : !flag.incomplete;
    m.clockRunning = restarts;
    if (restarts) m.onReady = m.shortClock = true;
    if (!flag.before) m.clock = Math.max(0, m.clock - 4);
    if (flag.defense && !flag.before && m.clock === 0 && !m.otRound && halfEnds(m))
      m.untimedDown = true;
    if (flag.defense) {
      m.spot = Math.min(99, m.spot + yards);
      if (first) {
        m.down = 1;
        m.distance = Math.min(10, 100 - m.spot);
      } else m.distance -= yards;
    } else {
      m.spot = Math.max(1, m.spot - yards);
      m.distance += yards;
    }
    event(
      m,
      b,
      'penalty',
      flag.defense ? yards : -yards,
      `${flag.name}: ${school}, ${yards} ${yards === 1 ? 'yard' : 'yards'}. ${
        flag.first ? 'Automatic first down.' : first ? 'First down.' : 'Repeat the down.'
      }`,
      play.name,
      dc.name,
    );
    return m;
  }
  delete m.untimedDown;
  delete m.timedOut;
  delete m.mark;
  delete m.onReady;
  delete m.shortClock;
  const duration = 4 + Math.floor(r() * 5);
  m.clock = Math.max(0, m.clock - duration);
  m.snaps[off]++;
  let gain = 0,
    type = 'run',
    text = '',
    carrier: Athlete | undefined,
    passer: Athlete | undefined,
    target: Athlete | undefined,
    turnover = false,
    dead = false,
    defTD = false,
    first = false;
  if (play.id === 'punt') {
    const p = group(m, off, 'P', 1)[0],
      returner = group(m, def, 'WR', 1, true)[0],
      leg = cap(
        Math.round(
          36 +
            overNorm(m, p, 'kickPower', 'P') * 0.22 +
            // an accurate punter hits his number: fewer shanks and line drives
            (r() - 0.5) * cap(20 - overNorm(m, p, 'kickAccuracy', 'P') * 0.25, 10, 30),
        ),
        22,
        65,
      ),
      // an accurate punter with the end zone in range drops it short to pin the returner deep
      pinned =
        m.spot + leg >= 100 &&
        r() < cap(0.25 + overNorm(m, p, 'kickAccuracy', 'P') / 100, 0.1, 0.6),
      distance = pinned ? Math.max(1, 99 - m.spot - Math.floor(r() * 9)) : leg,
      end = m.spot + distance,
      touchback = end >= 100,
      ret = touchback
        ? 0
        : Math.min(
            end,
            Math.max(
              0,
              Math.floor(
                (r() < 0.018 ? 35 - r() * DM.log(Math.max(0.01, r())) * 22 : r() * 13) +
                  overNorm(m, returner, 'burst', 'WR') * 0.1,
              ),
            ),
          );
    bump(m, p, off, 'punts');
    bump(m, p, off, 'puntYards', Math.min(distance, 100 - m.spot));
    if (ret) bump(m, returner, def, 'returnYards', ret);
    const returnSpot = touchback ? 20 : 100 - end + ret;
    endPossession(m, def, returnSpot);
    if (returnSpot >= 100) {
      points(m, def, 6);
      bump(m, returner, def, 'returnTD');
      if (m.otRound) m.phase = 'final';
      else touchdownAfterCredit(m, def);
    }
    text =
      (p?.name || off) +
      ' punts ' +
      Math.min(distance, 100 - b.spot) +
      ' yards' +
      (touchback
        ? ' for a touchback.'
        : (ret ? ', returned ' + yards(ret) + '.' : ' with no return.') +
          (returnSpot >= 100 ? ' Touchdown.' : ''));
    event(m, b, 'punt', distance, text, play.name, dc.name, p?.id);
    return m;
  }
  if (play.id === 'field-goal') {
    const k = group(m, off, 'K', 1)[0],
      distance = 117 - m.spot,
      prob =
        distance > cap(55 + overNorm(m, k, 'kickPower', 'K') * 0.35, 45, 70)
          ? 0
          : cap(
              // an average kicker: nearly all from inside 30, about seven in ten from the 40s,
              // a little over half from 50 and out, as college kickers make them
              0.98 -
                Math.max(0, distance - 20) * 0.009 -
                Math.max(0, distance - 40) * 0.012 +
                overNorm(m, k, 'kickAccuracy', 'K') * 0.004 +
                overNorm(m, k, 'kickPower', 'K') * Math.max(0, distance - 35) * 0.0002,
              0.01,
              0.98,
            ),
      good = r() < prob;
    bump(m, k, off, 'fieldGoalAttempts');
    if (good) {
      points(m, off, 3);
      bump(m, k, off, 'fieldGoals');
      scoreKick(m, off);
    } else endPossession(m, def, Math.max(20, 100 - b.spot));
    event(
      m,
      b,
      'field-goal',
      0,
      distance + '-yard field goal ' + (good ? 'is good.' : 'misses.'),
      play.name,
      dc.name,
      k?.id,
    );
    return m;
  }
  if (play.id === 'spike') {
    bump(m, qb, off, 'passAttempts');
    m.down++;
    m.clockRunning = false;
    if (m.down > 4) endPossession(m, def, 100 - m.spot);
    event(
      m,
      b,
      'spike',
      0,
      'Quarterback spikes the ball to stop the clock.',
      play.name,
      dc.name,
      qb?.id,
    );
    return m;
  }
  if (play.id === 'kneel') {
    carrier = qb;
    gain = -1;
    text = (qb?.name || off) + ' kneels.';
    type = 'kneel';
    bump(m, qb, off, 'rushAttempts');
    bump(m, qb, off, 'rushYards', gain);
  } else if (play.family === 'fake') {
    // The kicking unit keeps the ball: an up-back run from punt, or the holder's throw on a field goal.
    const punt = play.id === 'fake-punt',
      works =
        r() <
        cap(
          0.52 + (dc.box <= 6 ? 0.08 : 0) - (dc.rush >= 5 ? 0.06 : 0) - (m.distance - 2) * 0.05,
          0.15,
          0.7,
        ),
      longer = works ? Math.floor(r() * 8) + (r() < 0.08 ? 20 + Math.floor(r() * 30) : 0) : 0;
    gain = cap(
      works ? m.distance + longer : Math.floor(r() * Math.max(1, m.distance)),
      0,
      100 - m.spot,
    );
    if (punt) {
      carrier = backs[0] || qb;
      bump(m, carrier, off, 'rushAttempts');
      bump(m, carrier, off, 'rushYards', gain);
      text =
        'Fake punt. ' +
        (carrier?.name || off) +
        (works ? ' takes the snap and gains ' + yards(gain) + '.' : ' is stopped short.');
    } else {
      passer = group(m, off, 'P', 1)[0] || qb;
      target = receivers.find((p) => p.position === 'TE') || receivers[0];
      bump(m, passer, off, 'passAttempts');
      if (works || r() < 0.5) {
        type = 'completion';
        carrier = target;
        bump(m, passer, off, 'completions');
        bump(m, passer, off, 'passYards', gain);
        bump(m, target, off, 'receptions');
        bump(m, target, off, 'recYards', gain);
        text =
          'Fake field goal. The holder finds ' +
          (target?.name || 'an eligible receiver') +
          ' for ' +
          yards(gain) +
          (works ? '.' : ', short of the marker.');
      } else {
        type = 'incomplete';
        dead = true;
        gain = 0;
        text = 'Fake field goal. The holder’s throw falls incomplete.';
      }
    }
  } else if (play.kind === 'run') {
    const keep = play.keep;
    carrier =
      play.carrier === 'WR'
        ? receivers.find((p) => p.position === 'WR') || backs[0]
        : keep >= 1 || (keep > 0 && r() < keep)
          ? qb
          : // the feature back carries most of the load even with two backs in the game
            rotation(m, off) || backs[0];
    const blocking =
        avg(m, ol, 'runBlock') * 0.78 +
        avg(
          m,
          receivers.filter((p) => p.position === (play.side ? 'WR' : 'TE')),
          'runBlock',
        ) *
          0.22,
      front = avg(m, dl, 'runStop') * 0.65 + avg(m, lbs, 'runStop') * 0.35,
      // the box against the blockers the formation brings: five linemen, the tight ends and
      // any extra back (a spread set counts the quarterback's threat as one)
      box = dc.box - Math.max(6, 5 + play.groups.TE + play.groups.RB - 1),
      // the runner: finding the hole and making the first man miss, running through contact,
      // and his speed into the open field
      read = skill(m, carrier, 'vision'),
      power = skill(m, carrier, 'power'),
      speed = skill(m, carrier, 'burst'),
      perimeter = play.family === 'perimeter',
      adv =
        edge(blocking - front, RUN_EDGE) * 0.045 +
        edge(read - avg(m, lbs, 'pursuit'), BACK_EDGE) * 0.04 +
        teaching -
        box * 0.48 +
        (play.family === 'draw' && dc.rush >= 5 ? 1.4 : 0) +
        (play.family === 'option' ? (dc.contain ? -2.4 : 0.6) : 0) +
        (dc.structure === 'prevent' ? 2.2 : 0) +
        // sweeps get outside the box but test the runner's speed against the secondary
        (perimeter ? box * 0.15 + edge(speed - avg(m, dbs, 'speed'), BACK_EDGE) * 0.03 : 0);
    // Who wins up front and how good the runner is decide how often a run is stuffed in the
    // backfield and how often it breaks into the secondary, not just a yard or two either way:
    // a great line and back pile up explosive runs, a great front and fast secondary take them away.
    const runEdge =
        edge(blocking - front, RUN_EDGE) * 0.5 +
        edge(read - avg(m, lbs, 'pursuit'), BACK_EDGE) * 0.3 +
        edge(speed - (avg(m, dbs, 'speed') + avg(m, dbs, 'tackle')) / 2, BACK_EDGE) * 0.2,
      stuffed = cap(0.08 - runEdge * 0.004, 0.03, 0.18),
      breakaway = 1 - cap(0.065 + runEdge * 0.003, 0.025, 0.14),
      x = r();
    gain =
      x < stuffed
        ? -(1 + Math.floor(r() * 4))
        : x < 0.74
          ? Math.floor(r() * 6)
          : x < breakaway
            ? 5 + Math.floor(r() * 8)
            : 13 + Math.floor(-DM.log(Math.max(0.01, r())) * 13);
    gain = Math.round(
      gain +
        adv +
        (x >= breakaway
          ? edge(skill(m, carrier, 'speed') - avg(m, dbs, 'speed'), BACK_EDGE) * 0.15
          : 0) +
        edge(power - avg(m, lbs, 'tackle'), BACK_EDGE) * 0.03,
    );
    // a sneak is a short, sure push behind the center
    if (play.concept === 'qb-sneak')
      gain =
        r() < cap(0.74 + (blocking - front) * 0.006 - (dc.box - 7) * 0.04, 0.45, 0.9)
          ? 1 + Math.floor(r() * 2.4)
          : Math.floor(r() * 1.2);
    gain = cap(gain, Math.max(-10, -m.spot), 100 - m.spot);
    bump(m, carrier, off, 'rushAttempts');
    bump(m, carrier, off, 'rushYards', gain);
    text =
      (carrier?.name || off) +
      (gain > 0
        ? ' gains ' + yards(gain)
        : gain < 0
          ? ' loses ' + yards(-gain)
          : ' is held to no gain') +
      ' on ' +
      play.name +
      '. Run blocking ' +
      (blocking < front
        ? 'is challenged by the front'
        : gain > 0
          ? 'creates room'
          : 'holds, but the defense fills the gap') +
      (dc.contain && play.family === 'option' ? '; contain limits the quarterback read.' : '.');
  } else {
    passer = qb;
    target = weighted(
      [...receivers, ...backs],
      (p) =>
        Math.max(1, p.ability) *
        (p.position === 'RB'
          ? play.family === 'screen'
            ? 5
            : 0.4
          : p.position === 'TE'
            ? play.depth < 14
              ? 1.2
              : 0.6
            : 1),
      r,
    );
    const rush = avg(m, dl, 'passRush') * 0.8 + avg(m, lbs, 'passRush') * 0.2,
      // backs and tight ends kept in to block stand with the line
      kept = [...backs, ...receivers.filter((p) => p.position === 'TE')].slice(0, play.protection),
      protection = avg(m, [...ol, ...kept], 'passBlock'),
      pressure = cap(
        0.27 +
          (rush - protection) * 0.006 +
          (dc.rush - 4) * 0.07 -
          play.protection * 0.035 +
          (play.depth - 10) * 0.003 -
          (play.family === 'screen' ? 0.08 : 0),
        0.06,
        0.65,
      ),
      pressured = r() < pressure;
    let scramble = false;
    if (pressured) {
      const escape = cap(
        0.17 + overNorm(m, qb, 'escape', 'QB') * 0.008 - (dc.contain ? 0.14 : 0),
        0.02,
        0.5,
      );
      scramble = r() < escape;
      if (!scramble && r() < cap(SACKED + (rush - skill(m, qb, 'reading')) * 0.003, 0.1, 0.48)) {
        type = 'sack';
        carrier = qb;
        gain = -Math.min(m.spot, 3 + Math.floor(r() * 7));
        bump(m, qb, off, 'rushAttempts');
        bump(m, qb, off, 'rushYards', gain);
        // the best pass rushers finish most sacks, the way a few edge players lead the country
        const sacker = weighted(
          [...dl, ...lbs],
          (p) => DM.pow(Math.max(1, skill(m, p, 'passRush') - 35), 2),
          r,
        );
        bump(m, sacker, def, 'sacks');
        bump(m, sacker, def, 'tackles');
        text =
          (sacker?.name || def) +
          ' sacks ' +
          (qb?.name || 'the quarterback') +
          '. Pressure beats protection before the route develops.';
      }
    }
    if (scramble) {
      type = 'scramble';
      carrier = qb;
      gain = cap(
        Math.round(
          2 +
            r() * 10 +
            (skill(m, qb, 'burst') - avg(m, lbs, 'pursuit')) * 0.1 -
            (dc.contain ? 4 : 0),
        ),
        Math.max(-3, -m.spot),
        Math.min(30, 100 - m.spot),
      );
      bump(m, qb, off, 'rushAttempts');
      bump(m, qb, off, 'rushYards', gain);
      text =
        (qb?.name || off) +
        (gain > 0
          ? ' escapes pressure and runs for ' + yards(gain) + '.'
          : gain < 0
            ? ' escapes the rush but loses ' + yards(-gain) + '.'
            : ' escapes the rush but is stopped at the line.');
    } else if (type !== 'sack') {
      bump(m, qb, off, 'passAttempts');
      // a receiver's route: the nth at his position runs that position's nth route
      const routeOf = (p: Athlete) =>
        routeAssignment(
          play,
          Math.max(0, [...backs, ...receivers].filter((x) => x.position === p.position).indexOf(p)),
          p.position,
        );
      let cover =
        target?.position === 'RB' || target?.position === 'TE'
          ? weighted(
              [...lbs, ...dbs],
              (p) => Math.max(1, coverage(m, p, dc.coverage !== 'zone')),
              r,
            )
          : weighted(dbs, (p) => Math.max(1, p.ability), r);
      if (
        !pressured &&
        target &&
        r() < cap(0.3 + overNorm(m, qb, 'reading', 'QB') / 100, 0.1, 0.65)
      ) {
        const utility = (p: Athlete) => {
            const route = routeOf(p),
              window = coverageWindow(route, dc, m.spot);
            return (
              // the read goes to the open man; talent only breaks a near tie
              getOpen(m, p, route.depth) * 0.25 +
              window.open * 65 +
              (route.depth >= m.distance && route.depth <= m.distance + 10 ? 4 : 0)
            );
          },
          second = [...receivers, ...backs]
            .filter((p) => p.id !== target!.id)
            .sort((a, b) => utility(b) - utility(a))[0];
        if (second && utility(second) > utility(target) + 3) {
          target = second;
          cover =
            target.position === 'RB' || target.position === 'TE'
              ? randPick([...lbs, ...dbs], r)
              : randPick(dbs, r);
        }
      }
      const assignment = target ? routeOf(target) : routeAssignment(play, 0, 'WR'),
        window = coverageWindow(assignment, dc, m.spot),
        routeDepth = assignment.depth;
      if (dc.coverage === 'zone') {
        const responsible =
          routeDepth >= 16 && window.help
            ? dbs.filter((p) => p.position === 'S')
            : assignment.lane === 'outside'
              ? dbs.filter((p) => p.position === 'CB')
              : lbs;
        if (responsible.length)
          cover = weighted(responsible, (p) => Math.max(1, skill(m, p, 'zoneCoverage')), r);
      }
      const separation = edge(
          getOpen(m, target, routeDepth) - coverage(m, cover, dc.coverage !== 'zone'),
          PASS_EDGE,
        ),
        concept = window.open,
        // the passer and his receiver over the league's average starters at their positions
        read = overNorm(m, qb, 'reading', 'QB'),
        accuracy = accuracyAt(m, qb, routeDepth),
        // a tight window is a contested catch: hands in traffic count as much as hands
        contested = separation < 0 ? 0.5 : 0.2,
        catcher = target?.position ?? 'WR',
        hands =
          overNorm(m, target, 'hands', catcher) * (1 - contested) +
          overNorm(m, target, 'contested', catcher) * contested,
        complete = cap(
          BASE.rates.completion +
            0.13 -
            routeDepth * 0.014 +
            accuracy * 0.0025 +
            separation * 0.003 +
            hands * 0.001 +
            (routeDepth > 15 ? overNorm(m, qb, 'armStrength', 'QB') * 0.002 : 0) +
            concept +
            teaching * 0.009 -
            (pressured ? 0.12 : 0),
          0.18,
          0.9,
        ),
        intChance = cap(
          CLEAN_PICK +
            (routeDepth > 15 ? 0.008 : 0) +
            (pressured ? 0.017 : 0) +
            -read * 0.0006 +
            overNorm(m, cover, 'ballSkills', cover?.position ?? 'CB') * 0.0008,
          0.003,
          0.105,
        ),
        x = r();
      if (x < intChance) {
        type = 'interception';
        bump(m, qb, off, 'passINT');
        bump(m, cover, def, 'interceptions');
        const air = Math.max(0, Math.round(routeDepth + (r() - 0.5) * 10)),
          catchSpot = cap(m.spot + air, 0, 100),
          ret = catchSpot >= 100 ? 0 : Math.min(catchSpot, Math.floor(r() * 16));
        bump(m, cover, def, 'returnYards', ret);
        const newSpot = catchSpot >= 100 ? 20 : 100 - catchSpot + ret;
        turnover = true;
        endPossession(m, def, newSpot);
        if (newSpot >= 100) {
          points(m, def, 6);
          bump(m, cover, def, 'defTD');
          defTD = true;
          if (m.otRound) m.phase = 'final';
          else touchdownAfterCredit(m, def);
        }
        text =
          (cover?.name || def) +
          ' intercepts ' +
          (qb?.name || 'the pass') +
          '. ' +
          (pressured ? 'Pressure disrupts the read.' : 'Coverage closes the throwing window.') +
          (defTD ? ' Returned for a touchdown.' : '');
      } else if (x < intChance + complete) {
        type = 'completion';
        carrier = target;
        const air = Math.round(routeDepth + (r() - 0.5) * (routeDepth > 15 ? 16 : 6)),
          yac = Math.round(
            r() < 0.07
              ? 10 - DM.log(Math.max(0.01, r())) * 19
              : r() * (assignment.screen ? 8 : 4) +
                  window.yac +
                  edge(afterCatch(m, target) - skill(m, cover, 'tackle')) * 0.05,
          );
        gain = cap(air + yac, Math.max(-5, -m.spot), 100 - m.spot);
        bump(m, qb, off, 'completions');
        bump(m, qb, off, 'passYards', gain);
        bump(m, target, off, 'receptions');
        bump(m, target, off, 'recYards', gain);
        text =
          (qb?.name || off) +
          ' finds ' +
          (target?.name || 'an eligible receiver') +
          (gain > 0
            ? ' for ' + yards(gain)
            : gain < 0
              ? ' for a loss of ' + yards(-gain)
              : ' for no gain') +
          ' on ' +
          play.name +
          '. The ' +
          assignment.name +
          ' works against ' +
          dc.name +
          '. ' +
          window.reason;
      } else {
        type = 'incomplete';
        dead = true;
        text =
          (qb?.name || off) +
          ' incomplete on ' +
          play.name +
          '. ' +
          (pressured
            ? 'Pressure forces a hurried throw.'
            : concept < 0
              ? 'The coverage limits this concept.'
              : 'The throw is off the mark.');
      }
    }
  }
  if (!turnover && !dead && type !== 'kneel') {
    // a run stopped at the line is the front's tackle; past it, the second level and the
    // secondary make the play
    const tackler = weighted(
      type === 'run' && gain <= 1 ? [...dl, ...lbs] : [...lbs, ...dbs],
      (p) => Math.max(1, skill(m, p, 'tackle')),
      r,
    );
    if (type !== 'sack') bump(m, tackler, def, 'tackles');
    if (
      r() <
        cap(
          (type === 'sack' ? 0.065 : 0.018) +
            (avg(m, lbs, 'tackle') - skill(m, carrier, 'ballSecurity')) * 0.0002,
          0.004,
          0.035,
        ) &&
      m.spot + gain < 100
    ) {
      bump(m, carrier, off, 'fumbles');
      if (r() < 0.52) {
        bump(m, carrier, off, 'fumblesLost');
        const recoverer = randPick(defenders, r);
        bump(m, recoverer, def, 'fumbleRecoveries');
        turnover = true;
        const ret = Math.min(Math.max(0, m.spot + gain), Math.floor(r() * 9)),
          newSpot = 100 - (m.spot + gain) + ret;
        bump(m, recoverer, def, 'returnYards', ret);
        endPossession(m, def, newSpot);
        if (newSpot >= 100) {
          points(m, def, 6);
          bump(m, recoverer, def, 'defTD');
          if (m.otRound) m.phase = 'final';
          else touchdownAfterCredit(m, def);
        }
        text += ' Fumble recovered by ' + (recoverer?.name || def) + '.';
      } else {
        text += ' Offense recovers its fumble.';
      }
    }
  }
  if (!turnover) {
    m.spot += gain;
    if (m.spot >= 100) {
      if (type === 'completion') {
        bump(m, passer, off, 'passTD');
        bump(m, carrier, off, 'recTD');
      } else bump(m, carrier, off, 'rushTD');
      touchdown(m, off);
      text += ' Touchdown.';
    } else if (m.spot <= 0) {
      points(m, def, 2);
      const defender = randPick(defenders, r);
      bump(m, defender, def, 'safeties');
      if (m.otRound) m.phase = 'final';
      else {
        m.kickTeam = off;
        m.possession = def;
        m.spot = 25;
        m.phase = 'kickoff';
      }
      text += ' Safety.';
    } else {
      first = gain >= m.distance;
      if (first) {
        m.down = 1;
        m.distance = Math.min(10, 100 - m.spot);
      } else {
        m.down++;
        m.distance -= gain;
        if (m.down > 4) {
          endPossession(m, def, 100 - m.spot);
          text += ' Turnover on downs.';
        }
      }
      if (m.phase === 'scrimmage' && m.possession === off) {
        const lateHalf = [2, 4].includes(m.quarter) && m.clock <= 120,
          out = type !== 'kneel' && r() < 0.13;
        // out of bounds stops the clock till the ready signal, till the snap inside the last
        // two minutes of a half (`clockOn` in live games)
        m.clockRunning = !dead && !(out && lateHalf);
        if (m.clockRunning && out) m.onReady = m.shortClock = true;
        if (first && lateHalf && !out && !dead) m.readyDelay = 8;
      }
    }
  }
  event(m, b, type, gain, text, play.name, dc.name, carrier?.id || passer?.id, target?.id);
  // a foul at the tackle: the play stands and the defense's fifteen yards come after it
  if (['run', 'completion', 'scramble', 'sack'].includes(type)) {
    const late = r();
    if (late < 0.0115)
      applyLateFoul(m, {
        foul: late < 0.009 ? 'personal-foul' : 'face-mask',
        on: def,
        player: randPick(defenders, r)?.id ?? '',
      });
  }
  return m;
}
function touchdownAfterCredit(m: Match, s: string) {
  if (tryWaived(m, s)) return;
  m.tryTeam = s;
  m.possession = s;
  m.spot = 97;
  m.down = 1;
  m.distance = 3;
  m.phase = 'try';
  m.clockRunning = false;
}
export function simulateMatch(
  m: Match,
  until: 'play' | 'possession' | 'quarter' | 'game' = 'game',
  choices: Choices = {},
) {
  const possession = m.possession,
    count = m.possessions[possession] + (m.phase === 'kickoff' ? 1 : 0),
    quarter = m.quarter;
  let n = 0;
  do {
    stepMatch(m, choices);
    if (++n > 1005) throw Error('Football simulation failed to terminate.');
  } while (
    m.phase !== 'final' &&
    until !== 'play' &&
    !(until === 'quarter' && m.quarter !== quarter) &&
    !(
      until === 'possession' &&
      (m.possession !== possession || m.possessions[possession] !== count)
    )
  );
  return m;
}
export function matchBox(m: Match, keepLog = true): GameBox {
  if (m.phase !== 'final') throw Error('Finish the game before recording its box score.');
  const factor = liveStatFactor(m);
  const scaled = (v: Vector) => (factor === 1 ? v : v.map((value) => value * factor));
  const lines = Object.values(m.stats).map(
      ([id, name, position, school, v]): Line => [id, name, position, school, scaled(v)],
    ),
    unassigned = Object.fromEntries(
      Object.entries(m.unassigned)
        .filter(([, v]) => v.some(Boolean))
        .map(([s, v]) => [s, scaled(v)]),
    );
  const total = (s: string) =>
    lines
      .filter((l) => l[3] === s)
      .reduce((a, l) => add(a, l[4]), [...(unassigned[s] || emptyStats())]);
  return {
    id: m.id,
    year: m.year,
    week: m.week,
    home: m.home,
    away: m.away,
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    playoff: m.playoff,
    manual: false,
    engine: 'plays-v1',
    lines,
    unassigned,
    ...(keepLog ? { plays: m.events } : {}),
    summary: {
      plays: Object.fromEntries(
        [m.home, m.away].map((s) => {
          const t = total(s);
          return [s, stat(t, 'passAttempts') + stat(t, 'rushAttempts')];
        }),
      ),
      possessions: Object.fromEntries(
        Object.entries(m.possessions).map(([school, count]) => [school, count * factor]),
      ),
      penalties: Object.fromEntries(
        Object.entries(m.penalties).map(([school, { count, yards }]) => [
          school,
          { count: count * factor, yards: yards * factor },
        ]),
      ),
      overtime: m.otRound,
    },
  };
}
export function teamTotal(m: Match, school: string) {
  return Object.values(m.stats)
    .filter((l) => l[3] === school)
    .reduce((a, l) => add(a, l[4]), [...m.unassigned[school]]);
}

// ---------------------------------------------------------------------------------------------
// Live games: the live engine (live/football-engine.ts) plays every snap and hands back the same
// PlayEvent the steps above write; the match keeps the game around the snaps (the score, the
// clock, possessions, periods, overtime and the box score), so a live game and a simmed one
// follow one set of rules.

/** What a live snap is, from the match's phase and the offense's call. */
export type LiveKind =
  | 'scrimmage'
  | 'kickoff'
  | 'onside'
  | 'punt'
  | 'field-goal'
  | 'extra-point'
  | 'two-point';
export const PUNTS = ['punt', 'punt-rugby', 'punt-pooch', 'fake-punt', 'fake-punt-pass'],
  PLACE_KICKS = ['field-goal', 'fake-field-goal', 'fake-field-goal-pass'];
/** The special teams units a side can send out for each kick, the usual one first. */
export const LIVE_UNITS = {
  kickoff: [
    'kickoff',
    'kickoff-left',
    'kickoff-right',
    'kickoff-mortar',
    'squib',
    'sky',
    'onside',
    'onside-bounce',
    'onside-surprise',
  ],
  receive: ['return-middle', 'return-left', 'return-right', 'return-reverse', 'hands-team'],
  punt: PUNTS,
  'punt-return': [
    'punt-return',
    'punt-return-left',
    'punt-return-right',
    'punt-safe',
    'punt-block',
  ],
  'field-goal': PLACE_KICKS,
  'field-goal-block': ['fg-block-middle', 'fg-block-edge', 'fg-safe', 'fg-block-deep'],
} as const;

/** The snap a call makes in the match's phase. */
export function liveKind(m: Match, offenseCall: string): LiveKind {
  if (m.phase === 'kickoff') return offenseCall.startsWith('onside') ? 'onside' : 'kickoff';
  if (m.phase === 'try') return offenseCall === 'extra-point' ? 'extra-point' : 'two-point';
  if (PUNTS.includes(offenseCall)) return 'punt';
  if (PLACE_KICKS.includes(offenseCall)) return 'field-goal';
  return 'scrimmage';
}
/** Who is on the field for the next snap: the kicking team is the offense on a kickoff. */
export function liveSides(m: Match) {
  const offense = m.phase === 'kickoff' ? m.kickTeam : m.phase === 'try' ? m.tryTeam : m.possession;
  return { offense, defense: other(m, offense) };
}
/** Where the ball is for the next snap, in the offense's yards. */
export const liveSpot = (m: Match) =>
  m.phase === 'kickoff' ? (m.freeKick ? 20 : 35) + (m.kickShift ?? 0) : m.spot;

/** The period under way ends a half (the second or the fourth quarter): only those are
 *  extended by an untimed down for a foul on their last snap. */
const halfEnds = (m: Match) => m.quarter === 2 || m.quarter === 4;
/**
 * A period ends before the next snap once its clock has run out (never with a try to play): the
 * same turn of the quarter, half, overtime or final the simmed game takes. True when it did.
 */
export function liveEndPeriod(m: Match) {
  if (m.phase === 'final' || m.phase === 'try' || m.otRound || m.clock > 0 || m.untimedDown)
    return false;
  const b = before(m);
  endPeriod(m);
  event(
    m,
    b,
    'period',
    0,
    (m.phase as string) === 'final'
      ? 'Final whistle.'
      : m.otRound
        ? 'Overtime begins.'
        : 'Period ends.',
  );
  return true;
}

/** Before a live snap's calls: the staffs of the schools no person plays manage the clock. */
export function liveStaffTimeouts(m: Match, people: string[]) {
  if (m.phase === 'scrimmage') cpuTimeout(m, (x) => !people.includes(x));
}

/**
 * The staff's calls for a side a person isn't calling: the offense's play (or its kick and
 * unit), and the defense's call against what lines up across from it (a return team against a
 * punt, a block unit against a field goal).
 */
export function liveStaffOffense(m: Match, luck: string): string {
  const r = seeded(m.seed + ':live-call:' + m.events.length + ':' + luck),
    { offense, defense } = liveSides(m);
  if (m.phase === 'kickoff')
    return staffKick(m, offense, defense, kickoffUnits(m, offense), RETURN_UNITS);
  if (m.phase === 'try') {
    // from the second overtime the try is a play; before, the one that leaves better odds of
    // winning the game as the staff reckons them
    const two = m.otRound >= 2 || goesForTwo(m, offense);
    return two ? callOffense(m, r).id : 'extra-point';
  }
  const call = callOffense(m, r).id;
  if (call === 'punt') return staffKick(m, offense, defense, PUNT_UNITS, PUNT_RETURN_UNITS);
  return call;
}
/** The kickoff units a staff kicks with and the ones a side receives with; the punts and the
 *  punt returns (`KICK_FILM` has each against each). */
const KICKOFF_UNITS = [
    'kickoff',
    'kickoff-left',
    'kickoff-right',
    'kickoff-mortar',
    'squib',
    'sky',
    'onside',
    'onside-bounce',
    'onside-surprise',
  ],
  RETURN_UNITS = ['return-middle', 'return-left', 'return-right', 'return-reverse', 'hands-team'];
/** The punts and the punt returns. */
export const PUNT_UNITS = ['punt', 'punt-rugby', 'punt-pooch'],
  PUNT_RETURN_UNITS = ['punt-return', 'punt-return-left', 'punt-return-right', 'punt-block'];
/** The kickoffs a staff weighs (and the receiving staff expects it to): onside only when it is
 *  dire, the kicking side behind late in the game (fewer than two drives left, the same late as
 *  on fourth down, or fewer drives of its own left than the scores it still needs, so only
 *  getting the ball back wins it), and then always onside, however far behind (a deep kick
 *  hands the other side the clock); never otherwise. */
function kickoffUnits(m: Match, kicking: string) {
  const behind = score(m, other(m, kicking)) - score(m, kicking),
    left = drivesLeft(m),
    dire = behind > 0 && !m.otRound && (left < 2 || left / 2 < scoresFor(behind));
  return KICKOFF_UNITS.filter((u) => u.startsWith('onside') === dire);
}
/** The spots a punt's film was taken from (the kicking side's yards). */
const PUNT_FILMED = [30, 60];
/** What a unit shows the other side before the kick: where its men line up. */
export const kickLook = (unit: string) =>
  JSON.stringify((SPECIAL[unit]?.players ?? []).map((p) => [p.position, p.at.x, p.at.z]).sort());
const looks = kickLook;
/**
 * The odds a side (`s`) wins once `holder` has a first and ten `toGoal` from scoring (with
 * `points` more for `s` on the board by then), as the staff `by` reckons it: that drive
 * scoring as a usual drive does (`drivesOf`) moved by what the spot is worth over a usual
 * start (a touchback's) in touchdowns, then the drives left at a usual drive's pace.
 */
const WINS = new WeakMap<Match, { n: number; at: Map<string, number> }>();
function winFrom(m: Match, s: string, holder: string, toGoal: number, points = 0, by = s) {
  // worked out once a snap for each side, holder, spot and points
  let memo = WINS.get(m);
  if (!memo || memo.n !== m.events.length)
    WINS.set(m, (memo = { n: m.events.length, at: new Map() }));
  const key = `${s}:${holder}:${toGoal}:${points}:${by}`,
    had = memo.at.get(key);
  if (had !== undefined) return had;
  const o = other(m, s),
    lead = score(m, s) - score(m, o) + points,
    [left, then] = drivesAhead(m, s, 0, 1),
    mine = drivesOf(m, s),
    theirs = drivesOf(m, o),
    d = holder === s ? mine : theirs,
    w = staffWorth(m, holder, by),
    td = Math.min(
      1 - d.fg,
      Math.max(0, d.td + (FV.downWorth(w, 1, 10, toGoal) - FV.downWorth(w, 1, 10, 75)) / 7),
    ),
    sign = holder === s ? 1 : -1,
    // (a side still behind after its score with fewer than two drives left kicks onside: the
    // next drive is its own again as often as it gets it back, `FV.Drives.keep`)
    after = (l: number) => {
      const over = FV.winOdds(l, left, mine, theirs, holder === s, then),
        keep = sign * l < 0 && left < 2 && !then ? (d.keep ?? 0) : 0;
      return keep
        ? keep * FV.winOdds(l, left, mine, theirs, holder !== s, then) + (1 - keep) * over
        : over;
    };
  const v =
    td * after(lead + 7 * sign) + d.fg * after(lead + 3 * sign) + (1 - td - d.fg) * after(lead);
  memo.at.set(key, v);
  return v;
}
/** The kicking side's odds of winning after a unit's kick against a return unit, as its film has
 *  the kick leave the ball (a punt's from the nearer of the spots it was filmed at), as the
 *  staff `by` reckons the drives after it; null when it has no film of it. */
function kickWin(
  m: Match,
  kicking: string,
  receiving: string,
  unit: string,
  ret: string,
  by = kicking,
) {
  const at = PUNT_UNITS.includes(unit)
      ? PUNT_FILMED.reduce((a, b) => (Math.abs(b - m.spot) < Math.abs(a - m.spot) ? b : a))
      : 0,
    reel = KICK_FILM[at ? `${unit}@${at}` : unit]?.[ret],
    n = reel?.[2 * KICK_BINS + 1];
  if (!reel || !n) return null;
  // a kick from another spot than its film's: the ball that much farther on
  const shift = at ? m.spot - at : liveSpot(m) - 35;
  let win = 0;
  for (let b = 0; b < KICK_BINS; b++) {
    const spot = b * 5;
    if (reel[b])
      win +=
        reel[b] *
        winFrom(m, kicking, receiving, Math.min(99, Math.max(1, 100 - spot + shift)), 0, by);
    if (reel[KICK_BINS + b])
      win +=
        reel[KICK_BINS + b] *
        winFrom(m, kicking, kicking, Math.min(99, Math.max(1, 100 - spot - shift)), 0, by);
  }
  const o = other(m, kicking),
    [left, then] = drivesAhead(m, kicking, 0, 1);
  win +=
    reel[2 * KICK_BINS] *
    FV.winOdds(
      score(m, kicking) - score(m, o) - 7,
      left,
      drivesOf(m, kicking),
      drivesOf(m, o),
      false,
      then,
    );
  return win / n;
}
/**
 * The receiving staff's mix of units against a kicking unit that shows this look, as shares of
 * `returns`: the even game between the units that line up this way (it can't tell them apart)
 * and its returns, on its film. A return the kicking staff could count on is one it kicks
 * against, so each side answers the other's mix so far with its best, round after round, and the
 * returns sent in the end are the mix (`MIX_ROUNDS`). A return with no film against a unit is
 * reckoned against it as the worst it has seen that return do. Its own reckoning, or the kicking
 * staff's guess at it (`by`) by the kicking staff's.
 */
export function returnMix(
  m: Match,
  kicking: string,
  receiving: string,
  units: string[],
  returns: string[],
  look: string,
  by = receiving,
) {
  const alike = units.filter((u) => looks(u) === look),
    raw = alike.map((u) => returns.map((ret) => kickWin(m, kicking, receiving, u, ret, by))),
    // a return it has film of against any of them
    played = returns.map((_, j) => raw.some((row) => row[j] !== null)),
    worst = returns.map((_, j) => Math.max(...raw.map((row) => row[j] ?? -Infinity))),
    win = raw.map((row) => row.map((x, j) => x ?? worst[j])),
    mix = returns.map(() => 0);
  if (!played.some(Boolean)) {
    mix[0] = 1;
    return mix;
  }
  const kicks = alike.map(() => 0),
    sent = returns.map(() => 0);
  for (let n = 0; n < MIX_ROUNDS; n++) {
    // the return that does best against the kicks so far (the first round: against the worst
    // of them), then the kick that does best against the returns so far
    let j = -1,
      least = Infinity;
    for (let c = 0; c < returns.length; c++) {
      if (!played[c]) continue;
      let v = n ? 0 : -Infinity;
      for (let i = 0; i < alike.length; i++)
        v = n ? v + kicks[i] * win[i][c] : Math.max(v, win[i][c]);
      if (v < least) [j, least] = [c, v];
    }
    sent[j]++;
    let i = 0,
      most = -Infinity;
    for (let u = 0; u < alike.length; u++) {
      let v = 0;
      for (let c = 0; c < returns.length; c++) v += sent[c] * win[u][c];
      if (v > most) [i, most] = [u, v];
    }
    kicks[i]++;
  }
  for (let c = 0; c < returns.length; c++) mix[c] = sent[c] / MIX_ROUNDS;
  return mix;
}
/** How many rounds of answering each other's mix the kick and return game is played out to. */
const MIX_ROUNDS = 200;
/** The receiving staff's unit against a kicking unit that shows this look: drawn from its mix
 *  (`returnMix`) by `r`; with no draw (the kicking staff's guess at it), the one it sends most. */
function staffReturn(
  m: Match,
  kicking: string,
  receiving: string,
  units: string[],
  returns: string[],
  look: string,
  r: (() => number) | null,
  by = receiving,
) {
  const mix = returnMix(m, kicking, receiving, units, returns, look, by);
  let j = 0;
  if (r) {
    let at = r();
    while (j < returns.length - 1 && (at -= mix[j]) >= 0) j++;
  } else for (let c = 1; c < returns.length; c++) if (mix[c] > mix[j]) j = c;
  return returns[j];
}
/** A staff's kick: the unit that leaves it the best odds of winning against the mix of returns
 *  the other staff answers its look with (`returnMix`, as the kicking staff reckons it), as its
 *  film has them. */
function staffKick(
  m: Match,
  kicking: string,
  receiving: string,
  units: string[],
  returns: string[],
) {
  let best = units[0],
    most = -Infinity;
  for (const u of units) {
    const mix = returnMix(m, kicking, receiving, units, returns, looks(u), kicking);
    let v = 0,
      seen = false;
    for (let c = 0; c < returns.length; c++) {
      if (!mix[c]) continue;
      const w = kickWin(m, kicking, receiving, u, returns[c]);
      if (w === null) continue;
      v += mix[c] * w;
      seen = true;
    }
    if (seen && v > most) [best, most] = [u, v];
  }
  return best;
}
export function liveStaffDefense(m: Match, offenseCall: string, luck: string): string {
  const r = seeded(m.seed + ':live-defense:' + m.events.length + ':' + luck),
    kind = liveKind(m, offenseCall),
    { offense, defense } = liveSides(m);
  // against a kickoff: the return that does best against the units that look like the one out
  // there
  if (kind === 'kickoff' || kind === 'onside')
    return staffReturn(
      m,
      offense,
      defense,
      kickoffUnits(m, offense),
      RETURN_UNITS,
      looks(offenseCall),
      r,
    );
  // against a punt: safe for a fake where faking would do better for the punting side than
  // the punt does, as its staff would reckon both (`fakeThreat`); otherwise the return or the
  // rush that does best against the punts that look like the one out there
  if (kind === 'punt')
    return fakeThreat(m)
      ? 'punt-safe'
      : staffReturn(m, offense, defense, PUNT_UNITS, PUNT_RETURN_UNITS, looks(offenseCall), r);
  // against a kick: through its better rusher, its best lineman on the interior or its best
  // linebacker off the edge on the wing (the men blocking them it knows only as usual starters)
  if (kind === 'field-goal' || kind === 'extra-point') return fgBlock(m, defense, defense, kind);
  return callDefense(m, r, playOf(offenseCall)).id;
}

/** A side's block on a place kick: through its better rusher, its best lineman on the interior
 *  or its best linebacker off the edge on the wing; on a field goal long enough that a usual
 *  starter's leg has to go past its groove to get it there (so it can come down short, a live
 *  ball), the middle push with a man back to field it. The other side (`by`) knows its rushers
 *  only as usual starters: it expects the block it has seen it line up in on a place kick today,
 *  and none seen, the middle. */
function fgBlock(
  m: Match,
  defense: string,
  by = defense,
  kind: 'field-goal' | 'extra-point' = 'field-goal',
) {
  if (by !== defense) {
    for (let i = m.events.length - 1; i >= 0; i--) {
      const e = m.events[i];
      if (e.defense === defense && e.defenseCall.startsWith('fg-block')) return e.defenseCall;
    }
    return 'fg-block-middle';
  }
  if (
    kind === 'field-goal' &&
    FC.placeKick(
      FC.SEEN_SKILL,
      FC.SEEN_SKILL,
      100 - m.spot + FV.KICK_BACK,
      density(m.weather),
      m.hash ?? 0,
    ).need > FC.GROOVE
  )
    return 'fg-block-deep';
  const rush = (pos: string) =>
    Math.max(0, ...group(m, defense, pos, 2, true).map((p) => skill(m, p, 'passRush')));
  return rush('LB') > rush('DL') ? 'fg-block-edge' : 'fg-block-middle';
}

/**
 * The eleven a side sends out at the spots a formation or unit names: the depth chart at each
 * position, the next position over where a group runs short, a reserve number on a missing spot.
 */
/** How good a school's men look to another before kickoff, from its film and its name: the mean
 *  ability of the men its depth chart starts. */
export function schoolLevel(m: Match, school: string) {
  const men = Object.entries(STARTERS).flatMap(([pos, n]) =>
    group(m, school, pos, n, false, false, false),
  );
  return men.length ? men.reduce((n, a) => n + a.ability, 0) / men.length : 0;
}
export function liveLineup<S extends string>(
  m: Match,
  school: string,
  spots: { spot: S; position: string }[],
  numberOf: (id: string) => number,
  personnel?: ReadonlyMap<string, string>,
) {
  const NEAR: Record<string, string[]> = {
      QB: ['RB', 'WR'],
      RB: ['WR', 'TE', 'QB'],
      WR: ['RB', 'TE', 'CB'],
      TE: ['WR', 'OL', 'DL'],
      OL: ['DL', 'TE'],
      DL: ['OL', 'LB'],
      LB: ['S', 'DL'],
      CB: ['S', 'WR'],
      S: ['CB', 'LB'],
      K: ['P'],
      P: ['K'],
    },
    used = new Set<string>(),
    need = new Map<string, number>();
  for (const s of spots) need.set(s.position, (need.get(s.position) ?? 0) + 1);
  // the men the staff puts on the field at each position (the unit the game calls for, rested
  // men in), then the rest of the depth chart behind them for a spot the group runs short of
  const depth = (pos: string) => group(m, school, pos, 99, false, false, false),
    pools = new Map(
      [...need].map(([pos, n]) => {
        const on = group(m, school, pos, n, true);
        return [pos, [...on, ...depth(pos).filter((p) => !on.includes(p))]];
      }),
    );
  const fill = (position: string) => {
    const take = (pos: string) => (pools.get(pos) ?? depth(pos)).find((p) => !used.has(p.id));
    const player = take(position) ?? (NEAR[position] ?? []).map(take).find(Boolean);
    if (!player) throw Error(`${school} has nobody to play ${position}.`);
    used.add(player.id);
    return player;
  };
  const starters = spots.map((s) => fill(s.position));
  if (personnel?.size) {
    // Keep the other starters at their own spots. A pin only opens a second vacancy
    // if the same athlete would already have started elsewhere in this formation.
    const pinned = spots.map((s) => {
      const id = personnel.get(s.spot);
      return id ? pools.get(s.position)?.find((p) => p.id === id) : undefined;
    });
    const reserved = new Set(pinned.flatMap((p) => (p ? [p.id] : [])));
    used.clear();
    for (const id of reserved) used.add(id);
    starters.forEach((p, i) => {
      if (!pinned[i] && !reserved.has(p.id)) used.add(p.id);
    });
    starters.forEach((p, i) => {
      if (pinned[i]) starters[i] = pinned[i]!;
      else if (reserved.has(p.id)) starters[i] = fill(spots[i].position);
    });
  }
  return starters.map((athlete, i) => ({
    athlete,
    spot: spots[i].spot,
    number: numberOf(athlete.id),
    energy: m.energy[athlete.id] ?? 1,
  }));
}

/**
 * A foul walked off after the play that drew it has been applied (`FOUL_RULE`; a dead-ball foul,
 * one after the ball changed hands, one on a touchdown): from where the play left the ball,
 * against the side that fouled (half the distance when that is less), with a first down when
 * the side without the ball fouled and the rule gives one. A play that scored carries
 * it over to the try or the kickoff after it, the scoring team's choice for the other side's
 * foul: from that many yards on, or back when the kicking team fouled. In overtime, or once the game is over, there is no kickoff to carry it to.
 */
export function applyLateFoul(
  m: Match,
  foul: { foul: Foul; on: string; player: string; at?: number },
  ball = { mark: 0, line: 0 },
) {
  const rule = FOUL_RULE[foul.foul],
    name = FOUL_NAME[foul.foul],
    b = before(m),
    last = m.events[m.events.length - 1];
  let yards: number,
    text: string,
    moved: number | null = null,
    // the yards it counts against the school: the whole yards the ball moved, from the whole
    // yard it was walked off from to the one it was put down at (the yards walked to the inch,
    // half a yard on half the distance, are the referee's; a box counts whole yards, as the
    // live play's flags do)
    counted: number;
  if (m.phase === 'final' || (m.otRound && m.phase !== 'scrimmage')) return m;
  // the ball to the inch (an earlier walk-off's, or where the play left it), and where the line
  // to gain is past its whole yard
  const mark = m.mark ?? ball.mark,
    line = m.mark !== undefined && m.down === 1 ? m.mark : ball.line,
    at = m.spot + mark,
    // the ball put down at `x`: at its nearest whole yard, short of either goal line, and the
    // inches past it
    place = (x: number) => {
      m.spot = Math.min(99, Math.max(1, Math.round(x)));
      m.mark = x - m.spot;
    },
    half = (x: number) => `half the distance to the goal (${yardsText(x)})`,
    closer = Math.min(rule.yards, (100 - at) / 2); // @rule
  if (
    m.phase === 'try' &&
    foul.on !== m.tryTeam &&
    goesForTwo(m, m.tryTeam, Math.max(1, Math.round(100 - at - closer)))
  ) {
    // the scoring team chooses where the other side's foul goes: on a try it means to run or
    // throw for two the yards count (half the distance to the goal), on a kick they hardly do,
    // and it takes them on the kickoff
    yards = closer;
    const was = m.spot;
    place(at + yards);
    counted = m.spot - was;
    m.distance = 100 - m.spot;
    text = `${name} on ${foul.on}, ${yards >= rule.yards ? `${yards} yards` : half(yards)} on the try.`;
  } else if (m.phase === 'try' || m.phase === 'kickoff') {
    const kicking = m.phase === 'try' ? m.tryTeam : m.kickTeam;
    yards = rule.yards;
    m.kickShift = (m.kickShift ?? 0) + (foul.on === kicking ? -yards : yards);
    counted = yards;
    text = `${name} on ${foul.on}, ${yards} yards on the kickoff.`;
  } else if (m.possession === foul.on) {
    // the side with the ball fouled: back from where the play ended, the down as it stands, or
    // from where it fouled in its return when that is behind the end of it; from its own end
    // zone, a safety
    const from = Math.min(at, foul.at ?? at);
    if (from <= 0) {
      yards = 0;
      text = `${name} on ${foul.on} in the end zone. Safety.`;
      m.penalties[foul.on].count++;
      m.events.push({
        ...last,
        ...b,
        n: m.events.length + 1,
        type: 'penalty',
        gain: -m.spot,
        credits: [],
        text,
        player: foul.player,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
      });
      delete m.mark;
      safety(m, other(m, foul.on));
      const ev = m.events[m.events.length - 1];
      Object.assign(ev, {
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        afterSpot: m.spot,
        afterDown: m.down,
        afterDistance: m.distance,
        afterPossession: m.possession,
      });
      return m;
    }
    yards = Math.min(rule.yards, from / 2); // @rule
    text = `${name} on ${foul.on}, ${yards >= rule.yards ? `${yards} yards` : half(yards)} from ${from < at ? 'the spot of the foul' : 'the end of the play'}.`;
    const was = m.spot;
    place(from - yards);
    moved = m.spot - was;
    counted = (from < at ? Math.round(from) : was) - m.spot;
    // on a play the ball changed hands on (a return), its new series starts where the walk-off
    // puts it: first and ten from there
    if (
      last &&
      (last.offense !== m.possession || last.type === 'kickoff' || last.type === 'onside')
    )
      m.distance = Math.min(10, 100 - m.spot);
    else m.distance -= moved;
  } else {
    // half the distance when that is less, to the inch
    yards = closer;
    const was = m.spot,
      // the line to gain, to the inch
      chains = m.spot + m.distance + line;
    place(at + yards);
    moved = m.spot - was;
    counted = moved;
    const first = rule.first || m.spot + m.mark! >= chains;
    m.down = first ? 1 : m.down;
    m.distance = first ? Math.min(10, 100 - m.spot) : m.distance - (m.spot - was);
    text =
      `${name} on ${foul.on}, ${yards >= rule.yards ? `${yards} yards` : half(yards)} from the end of the play. ${rule.first ? 'Automatic first down.' : first ? 'First down.' : ''}`.trim();
  }
  if (m.mark === 0) delete m.mark;
  // the walk-off stops the clock for itself, and it starts again on the referee's ready signal
  // when the play would have let it run, the 25-second play clock with it; one the play stopped
  // waits for the snap
  if (m.clockRunning) m.onReady = m.shortClock = true;
  m.penalties[foul.on].count++;
  m.penalties[foul.on].yards += counted;
  m.events.push({
    ...last,
    ...b,
    n: m.events.length + 1,
    type: 'penalty',
    gain: moved ?? (m.possession === foul.on ? -yards : yards),
    credits: [],
    text,
    player: foul.player,
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    afterSpot: m.spot,
    afterDown: m.down,
    afterDistance: m.distance,
    afterPossession: m.possession,
  });
  return m;
}
/** The seconds a running clock loses before a live snap: the offense's way back to the line
 *  (`line`: its huddle, or less with no huddle when it hurries) and the play clock it used there,
 *  less the seconds the officials took to spot the ball on a clock started on the ready signal. */
const huddleRunoff = (m: Match, used: number, line = HUDDLE) =>
  Math.max(0, line + Math.round(used) - (m.onReady ? READY_SPOT : 0));
/** The game clock a live snap leaves, before what comes after it (a timeout, the next period). */
export const liveClockLeft = (m: Match, used: number, seconds: number, line = HUDDLE) =>
  Math.max(0, m.clock - (m.clockRunning ? huddleRunoff(m, used, line) : 0) - Math.round(seconds));
/** How a staff's offense spends the seconds between snaps it takes (`staffRunoff`): back to the
 *  line, in a huddle unless it is going faster than a huddle lets it, then at the line. */
export function staffBetween(m: Match, off: string) {
  const all = staffRunoff(m, off),
    line = Math.min(HUDDLE, all);
  return { line, used: Math.min(all - line, lineClock(m, line)) };
}
/** The seconds the 10-second runoff takes off the clock. */
export const RUNOFF = 10;

/**
 * Applies a live snap to the match: the clock (the seconds the offense used before the snap
 * while it ran, and the snap's own), the box score, the score, and what comes next, with the
 * same turns a simmed snap takes (a try after a touchdown, a kickoff after a score, a free kick
 * after a safety, overtime possessions).
 */
export function applyLive(
  m: Match,
  kind: LiveKind,
  ev: PlayEvent,
  play: {
    seconds: number;
    /** How the clock goes on after it: running, from the ready signal or from the snap. */
    clock: 'running' | 'ready' | 'snap';
    used: number;
    /** The seconds from the whistle to the offense at the line (HUDDLE unless it hurried). */
    line?: number;
    /** The flags enforced on the snap: each school's penalties and yards. */
    penalties?: { on: string; yards: number }[];
    /** A live-ball foul was taken: a period whose clock ran out on it gets one more down. */
    untimed?: boolean;
    /** The offended team took the 10-second runoff on a foul in the last minute of a half. */
    runoff?: boolean;
  },
) {
  const { offense, defense } = liveSides(m),
    b = before(m),
    timed = !m.otRound && m.phase !== 'try',
    // a kickoff's place, for a flag that has it kicked again
    free = m.freeKick;
  let stopAfter = false;
  // this snap was the untimed down a period owed; a new dead ball after it for the timeouts
  delete m.untimedDown;
  delete m.timedOut;
  delete m.mark;
  if (timed) {
    // the huddle and the play clock the offense used
    // a clock started on the ready signal misses the seconds the officials took to spot the ball
    if (m.clockRunning) {
      const runoff = huddleRunoff(m, play.used, play.line);
      // reaching two minutes before the snap stops it there for the two-minute timeout
      if (twoMinuteDue(m) && m.clock > TWO_MINUTES && m.clock - runoff <= TWO_MINUTES) {
        m.clock = b.clock = TWO_MINUTES;
        twoMinuteTimeout(m, b);
      } else m.clock = Math.max(0, m.clock - runoff);
    }
    // the snap goes off the clock as it stands once the huddle and the play clock are off it
    b.clock = m.clock;
    delete m.onReady;
    delete m.shortClock;
    const was = m.clock;
    m.clock = Math.max(0, m.clock - Math.round(play.seconds) - (play.runoff ? RUNOFF : 0));
    // a snap that runs the clock under two minutes: the timeout comes once it is over
    if (twoMinuteDue(m) && was > TWO_MINUTES && m.clock <= TWO_MINUTES) {
      m.twoMinute.push(String(m.quarter));
      stopAfter = true;
    }
  }
  for (const [id, s, k, n] of ev.credits ?? []) {
    const p = m.teams[s]?.players.find((x) => x.id === id);
    bump(m, p, s, STAT_KEYS[k], n);
  }
  m.pendingCredits = [];
  for (const f of play.penalties ?? []) {
    m.penalties[f.on].count++;
    m.penalties[f.on].yards += f.yards;
  }
  if (kind === 'scrimmage') m.snaps[offense]++;
  const gained = (s: string) => (s === m.home ? ev.homeScore : ev.awayScore) - score(m, s);
  const byOffense = gained(offense),
    byDefense = gained(defense);
  delete m.freeKick;
  if (kind === 'kickoff' || kind === 'onside') delete m.kickShift;
  if (
    (kind === 'extra-point' || kind === 'two-point') &&
    ev.type === 'penalty' &&
    ev.afterPossession === offense
  ) {
    // a flag on the try, taken: it is tried again from where the flag leaves the ball
    m.spot = ev.afterSpot;
  } else if (kind === 'extra-point' || kind === 'two-point') {
    points(m, offense, Math.max(0, byOffense));
    points(m, defense, Math.max(0, byDefense));
    if (m.otRound) endPossession(m);
    else scoreKick(m, offense);
  } else if (
    (kind === 'kickoff' || kind === 'onside') &&
    ev.type === 'penalty' &&
    ev.afterPossession === offense
  ) {
    // a flag that has the kickoff taken again, from where it leaves the kicking team
    if (free) m.freeKick = true;
    m.kickShift = ev.afterSpot - liveSpot(m);
    if (!m.kickShift) delete m.kickShift;
  } else if (byDefense === 6 && m.otRound) {
    // a defensive score in an extra period ends the game there (no try, and the series the
    // scoring side would have had is never played)
    points(m, defense, 6);
    m.phase = 'final';
  } else if (byOffense === 6 || byDefense === 6) {
    touchdown(m, byOffense === 6 ? offense : defense);
  } else if (byOffense === 3) {
    points(m, offense, 3);
    scoreKick(m, offense);
  } else if (byDefense === 2 || byOffense === 2) {
    safety(m, byDefense === 2 ? defense : offense);
  } else if (
    ev.afterPossession === offense &&
    (kind === 'scrimmage' ||
      ((kind === 'punt' || kind === 'field-goal') &&
        ev.type !== 'punt' &&
        ev.type !== 'field-goal'))
  ) {
    // the same drive goes on: a scrimmage down, or a kick snap that never was kicked (a flag
    // taken, a fake that kept it)
    m.spot = ev.afterSpot;
    m.down = ev.afterDown;
    m.distance = ev.afterDistance;
    m.clockRunning = play.clock !== 'snap';
    if (play.clock === 'ready') m.onReady = true;
  } else if (kind === 'scrimmage' || (kind === 'field-goal' && m.otRound)) {
    endPossession(m, ev.afterPossession, ev.afterSpot);
  } else if (m.otRound && kind === 'punt') {
    endPossession(m);
  } else {
    beginDrive(m, ev.afterPossession, ev.afterSpot);
    m.down = ev.afterDown;
    m.distance = ev.afterDistance;
  }
  // (a runoff that takes the last seconds ends the half: no down is owed; nor is one at the end
  // of the first or third quarter, where the flag's yards simply open the next one)
  if (
    play.untimed &&
    !play.runoff &&
    timed &&
    m.clock === 0 &&
    m.phase === 'scrimmage' &&
    halfEnds(m)
  )
    m.untimedDown = true;
  // the two-minute timeout came during the snap: the clock stays stopped after it
  if (stopAfter) m.clockRunning = false;
  m.events.push({
    ...ev,
    ...b,
    n: m.events.length + 1,
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    afterSpot: m.spot,
    afterDown: m.down,
    afterDistance: m.distance,
    afterPossession: m.possession,
  });
  return m;
}
