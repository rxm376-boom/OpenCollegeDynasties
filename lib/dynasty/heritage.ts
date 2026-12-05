// Program heritage: rivalry series and trophies, rivalry intensity, protected rivalry games,
// traditions, and each program's permanent history (season lines, head coach tenures and a hall
// of fame). Everything is settled once a season and stored compactly, because saves are large
// already: a season line is a short array, a series keeps its last ten meetings and totals, and
// schools only store traditions once their athletic director changes them. See docs/HERITAGE.md.
import type { World, School } from './engine';
import type { HSportState } from './hoops/types';
import { schoolOf, conferenceOf, standings, strength, bracket, news, isHuman } from './engine';
import * as PS from './postseason';
import * as FCS from './fcs';
import { staffOf } from './staff';
import {
  isCurated,
  isAnnual,
  curatedPairs,
  pairKey,
  curatedIntensity,
  trophyFor,
  traditionalWeek,
  TRADITIONS,
  traditionByKey,
  defaultTraditions,
  type TraditionKind,
} from './rivalry-catalog';
import * as DM from './det-math';
import { HOOPS_SPORTS } from './hoops/types';

export { pairKey, TRADITIONS, traditionByKey };

/** [year, winner (0 first school, 1 second, 2 tie), first score, second score, kind]. Kind is
 * r(egular season), c(onference title game), b(owl) or p(layoff). Scores of -1 are unknown. */
export type Meeting = [number, 0 | 1 | 2, number, number, 'r' | 'c' | 'b' | 'p'];
export type Series = {
  /** Wins of the first school (sorted by name), of the second, and ties. */
  w: [number, number, number];
  /** Current streak: [side, length]. */
  s: [number, number];
  /** Longest streak: [side, length, year it ended or last extended]. */
  l: [number, number, number];
  /** Last meetings, newest first. */
  m: Meeting[];
  /** Intensity, 0–100. */
  i: number;
  /** Protection: 1 keeps the game on the schedule across conferences, 0 turns the default off. */
  p?: 0 | 1;
  /** Custom trophy name. */
  t?: string;
  /** Season a rivalry grew out of the dynasty's own games. */
  born?: number;
};
/** [year, wins, losses, final rank (0 unranked), flags, conference, head coach, bowl, playoff
 * wins]. Flags: 1 conference champion, 2 title game, 4 bowl, 8 bowl win, 16 playoff, 32
 * national champion. */
export type SeasonLine = [number, number, number, number, number, string, string, string?, number?];
export const FLAG = { conf: 1, titleGame: 2, bowl: 4, bowlWin: 8, playoff: 16, champion: 32 };
/** [coach, first season, last season, previous school]. */
export type Tenure = [string, number, number, string?];
export type Inductee = {
  id: string;
  name: string;
  /** Position, or HC for head coaches. */
  role: string;
  year: number;
  honors: string[];
};
export type Heritage = {
  version: 1;
  /** Last season settled into the heritage record. */
  settled: number;
  series: Record<string, Series>;
  /** Pairs that are building toward a rivalry (close, ranked or postseason meetings). */
  heat: Record<string, number>;
  seasons: Record<string, SeasonLine[]>;
  coaches: Record<string, Tenure[]>;
  hall: Record<string, Inductee[]>;
  /** Last draft year added to the hall of fame. */
  drafted?: number;
  /** Rivals' last basketball meeting: the year their season ended. */
  met?: Record<string, number>;
  /**
   * Heat each pair has gained since the last yearly cool-down. A pair's year counts once: its
   * biggest meeting in any sport, so football and basketball seasons never stack.
   */
  gained?: Record<string, number>;
};
/** A school's traditions once changed by its AD: [key, strength 0–100, season started]. */
export type TraditionState = [string, number, number][];

const MEETINGS = 10,
  SEASONS = 150,
  HALL = 120,
  HONORS = 12;
export const MAX_TRADITIONS = 3;
export const TRADITION_COST = 1500000;
export const MAX_PROTECTED = 2;
const BORN_AT = 40,
  /** Heat every meeting of two non-rivals adds; heat keeps 80% a year. */
  MEETING_HEAT = 7,
  /** A rivalry that cools below this intensity is over. */
  FADES_AT = 15,
  CUSTOM_INTENSITY = 45,
  BORN_INTENSITY = 42,
  /** Building heat each school keeps: its hottest pairs, the only ones that can become rivals. */
  HEAT_PER_SCHOOL = 12;
const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));

export function heritageOf(w: World): Heritage {
  return (w.heritage ??= {
    version: 1,
    settled: 0,
    series: {},
    heat: {},
    seasons: {},
    coaches: {},
    hall: {},
  });
}
const nameOf = (key: string, side: number) => key.split('|')[side];

// ---------------------------------------------------------------------------------------------
// Rivalry intensity

function baseIntensity(key: string) {
  return isCurated(key) ? curatedIntensity(key) : CUSTOM_INTENSITY;
}
export function intensity(w: World, a: string, b: string) {
  const key = pairKey(a, b);
  return w.heritage?.series[key]?.i ?? baseIntensity(key);
}
/** How strongly a rivalry's effects (demand, viewers, fans, visits) apply: 1 at intensity 60. */
export function rivalryWeight(w: World, a: string, b: string) {
  return clamp(intensity(w, a, b) / 60, 0.6, 1.4);
}
/** Below this intensity a rivalry is over. */
export const FADE_LINE = FADES_AT;
/**
 * How a rivalry is trending, for the heat meter: a warning when the two schools have stopped
 * playing (cooling, then close to fading), otherwise how hot it burns.
 */
export function rivalryTrend(w: World, a: string, b: string) {
  const v = seriesView(w, a, b),
    court = w.heritage?.met?.[pairKey(a, b)],
    last = Math.max(v.lastYear ?? -1, court ?? -1),
    since = last < 0 ? (v.born ?? w.history[0]?.year ?? w.year) : last,
    idle = w.year - since;
  if (idle >= 1 && v.intensity < FADES_AT + 15)
    return { tone: 'fading' as const, text: 'Could fade: not played since ' + since };
  if (idle >= 2) return { tone: 'cooling' as const, text: 'Cooling: not played since ' + since };
  if (v.intensity >= 85) return { tone: 'hot' as const, text: 'Red hot' };
  if (v.intensity >= 70) return { tone: 'heated' as const, text: 'Heated' };
  if (v.intensity >= 50) return { tone: 'strong' as const, text: 'Strong' };
  return { tone: 'mild' as const, text: 'Lukewarm' };
}
/**
 * Pairs building toward a rivalry with `school`, closest first: how far along each is (1 forms
 * the rivalry at the next season's end).
 */
export function buddingRivalries(w: World, school: string) {
  return Object.entries(w.heritage?.heat ?? {})
    .map(([k, v]) => [k.split('|') as [string, string], v] as const)
    .filter(([pair]) => pair.includes(school))
    .map(([pair, v]) => ({
      other: pair[0] === school ? pair[1] : pair[0],
      share: Math.min(1, v / BORN_AT),
    }))
    .sort((x, y) => y.share - x.share || DM.byText(x.other, y.other));
}
export function intensityLabel(i: number) {
  return i >= 85
    ? 'Red hot'
    : i >= 70
      ? 'Heated'
      : i >= 50
        ? 'Strong'
        : i >= 30
          ? 'Cooling'
          : 'Dormant';
}
export function trophyName(w: World, a: string, b: string) {
  return w.heritage?.series[pairKey(a, b)]?.t || trophyFor(a, b);
}

// ---------------------------------------------------------------------------------------------
// Traditions

const defaults = new Map<string, string[]>();
function traditionScore(s: School) {
  return s.attributes.tradition ?? s.attributes.appeal;
}
/** A school's traditions with strengths (0–100). Unchanged schools use their defaults. */
export function traditionsOf(w: World, school: string): TraditionState {
  const s = w.schools.find((x) => x.name === school);
  if (!s) return [];
  if (s.traditions) return s.traditions;
  const score = traditionScore(s),
    n = score >= 80 ? 3 : score >= 60 ? 2 : 1,
    id = school + ':' + n;
  let keys = defaults.get(id);
  if (!keys) defaults.set(id, (keys = defaultTraditions(school, score)));
  const established = Math.round(clamp(50 + score * 0.5, 50, 100));
  return keys.map((k) => [k, established, 0]);
}
/** Combined strength of a school's traditions of one kind, about 0–1.5. */
export function traditionStrength(w: World, school: string, kind: TraditionKind) {
  let n = 0;
  for (const [key, strength] of traditionsOf(w, school))
    if (traditionByKey(key)?.kind === kind) n += strength / 100;
  return Math.min(1.5, n);
}
export function startTradition(w: World, school: string, key: string) {
  const t = traditionByKey(key),
    s = schoolOf(w, school);
  if (!t) throw Error('Choose a tradition.');
  const list = traditionsOf(w, school).map((x) => [...x] as [string, number, number]);
  if (list.some((x) => x[0] === key)) throw Error(t.label + ' is already a tradition here.');
  if (list.length >= MAX_TRADITIONS)
    throw Error('A school keeps at most ' + MAX_TRADITIONS + ' traditions. Retire one first.');
  if (s.cash < TRADITION_COST) throw Error('Starting a tradition costs $1.5M.');
  s.cash -= TRADITION_COST;
  s.ledger.push({ year: w.year, label: 'New tradition: ' + t.label, amount: -TRADITION_COST });
  list.push([key, 15, w.year]);
  s.traditions = list;
  return t;
}
export function retireTradition(w: World, school: string, key: string) {
  const s = schoolOf(w, school),
    list = traditionsOf(w, school);
  if (!list.some((x) => x[0] === key)) throw Error('That is not one of your traditions.');
  s.traditions = list.filter((x) => x[0] !== key).map((x) => [...x] as [string, number, number]);
}
function growTraditions(w: World) {
  for (const s of w.schools)
    if (s.traditions) for (const t of s.traditions) t[1] = Math.min(100, t[1] + 17);
}

// ---------------------------------------------------------------------------------------------
// Series

type Played = {
  key: string;
  year: number;
  home: string;
  away: string;
  winner: string | null;
  hs: number;
  as: number;
  kind: Meeting[4];
};
/** Every finished game this season, including title games, bowls and the playoff. */
export function seasonMeetings(w: World): Played[] {
  const out: Played[] = [],
    push = (
      home: string,
      away: string,
      winner: string | null,
      hs: number | undefined,
      as: number | undefined,
      kind: Meeting[4],
    ) =>
      out.push({
        key: pairKey(home, away),
        year: w.year,
        home,
        away,
        winner,
        hs: hs ?? -1,
        as: as ?? -1,
        kind,
      });
  for (const g of w.season.games)
    if (g.winner) push(g.home, g.away, g.winner, g.homeScore, g.awayScore, 'r');
  const ps = PS.postseasonOf(w);
  for (const g of ps?.titleGames || [])
    if (g.winner) push(g.home, g.away, g.winner, g.homeScore, g.awayScore, 'c');
  for (const g of ps?.bowls || [])
    if (g.winner) push(g.home, g.away, g.winner, g.homeScore, g.awayScore, 'b');
  if (w.field.length)
    for (const g of bracket(w).rounds.flat())
      if (!g.bye && g.a && g.b && g.winner) {
        const box = w.statistics?.boxes['playoff:' + g.id] || w.statistics?.boxes[g.id];
        push(
          g.a,
          g.b,
          g.winner,
          box ? (box.home === g.a ? box.homeScore : box.awayScore) : undefined,
          box ? (box.home === g.a ? box.awayScore : box.homeScore) : undefined,
          'p',
        );
      }
  return out;
}
/** Each school's overall record this season: regular season, title games, bowls and both playoffs. */
export function overallRecords(w: World): Map<string, [wins: number, losses: number]> {
  const out = new Map<string, [number, number]>(),
    add = (a: string, b: string, winner: string) => {
      for (const t of [a, b]) {
        const r = out.get(t) ?? [0, 0];
        r[t === winner ? 0 : 1]++;
        out.set(t, r);
      }
    };
  for (const g of seasonMeetings(w)) if (g.winner) add(g.home, g.away, g.winner);
  if (w.fcs?.year === w.year) {
    if (w.fcs.field.length)
      for (const g of FCS.bracket(w).rounds.flat())
        if (!g.bye && g.a && g.b && g.winner) add(g.a, g.b, g.winner);
    const c = w.fcs.celebration;
    if (c?.winner) add(c.home, c.away, c.winner);
  }
  return out;
}
const blank = (i: number): Series => ({ w: [0, 0, 0], s: [0, 0], l: [0, 0, 0], m: [], i });
function seriesFor(w: World, key: string) {
  const h = heritageOf(w);
  return (h.series[key] ??= blank(baseIntensity(key)));
}
function addMeeting(x: Series, p: Played) {
  const [a] = p.key.split('|'),
    aHome = p.home === a,
    aScore = aHome ? p.hs : p.as,
    bScore = aHome ? p.as : p.hs,
    side: 0 | 1 | 2 = !p.winner ? 2 : p.winner === a ? 0 : 1;
  x.m.unshift([p.year, side, aScore, bScore, p.kind]);
  x.m = x.m.slice(0, MEETINGS);
  x.w[side]++;
  if (side === 2) x.s = [0, 0];
  else x.s = x.s[0] === side && x.s[1] ? [side, x.s[1] + 1] : [side, 1];
  if (x.s[1] && x.s[1] >= x.l[1]) x.l = [x.s[0], x.s[1], p.year];
}

export type SeriesView = {
  a: string;
  b: string;
  trophy: string;
  customTrophy: boolean;
  intensity: number;
  label: string;
  wins: Record<string, number>;
  ties: number;
  meetings: number;
  /** Team that won the last meeting. */
  holder: string | null;
  streak: { team: string; n: number } | null;
  longest: { team: string; n: number; year: number } | null;
  last: { year: number; winner: string | null; score: string; kind: Meeting[4] }[];
  lastYear: number | null;
  protected: boolean;
  /** Why the game is protected, when it is. */
  protectedWhy: string;
  born?: number;
};
/** A series as of now, including this season's finished meetings not yet settled. */
export function seriesView(w: World, a: string, b: string): SeriesView {
  const key = pairKey(a, b),
    stored = w.heritage?.series[key],
    x: Series = stored ? structuredClone(stored) : blank(baseIntensity(key));
  if ((w.heritage?.settled ?? 0) < w.year)
    for (const p of seasonMeetings(w)
      .filter((p) => p.key === key)
      .sort((p, q) => 'rcbp'.indexOf(p.kind) - 'rcbp'.indexOf(q.kind)))
      addMeeting(x, p);
  const [first, second] = key.split('|'),
    team = (side: number) => (side === 0 ? first : second),
    last = x.m.map(([year, side, as, bs, kind]) => ({
      year,
      winner: side === 2 ? null : team(side),
      score: as < 0 || bs < 0 ? '' : Math.max(as, bs) + '–' + Math.min(as, bs),
      kind,
    })),
    explicit = x.p === 1,
    annual = x.p !== 0 && isAnnual(key),
    conference = conferenceOf(w, first)?.id,
    hot = x.p !== 0 && !!conference && conference === conferenceOf(w, second)?.id && x.i >= 60;
  return {
    a: first,
    b: second,
    trophy: x.t || trophyFor(first, second),
    customTrophy: !!x.t,
    intensity: Math.round(x.i),
    label: intensityLabel(x.i),
    wins: { [first]: x.w[0], [second]: x.w[1] },
    ties: x.w[2],
    meetings: x.w[0] + x.w[1] + x.w[2],
    holder: last[0]?.winner ?? null,
    streak: x.s[1] ? { team: team(x.s[0]), n: x.s[1] } : null,
    longest: x.l[1] ? { team: team(x.l[0]), n: x.l[1], year: x.l[2] } : null,
    last,
    lastYear: last[0]?.year ?? null,
    protected: explicit || annual || hot,
    protectedWhy: explicit ? 'Protected' : annual || hot ? 'Played every year' : '',
    born: x.born,
  };
}
/** Every rivalry among `names` (the football schools unless given), hottest first. */
export function allRivalries(w: World, names = new Set(w.schools.map((s) => s.name))) {
  const keys = new Set<string>();
  for (const [a, b] of curatedPairs()) if (names.has(a) && names.has(b)) keys.add(pairKey(a, b));
  for (const o of w.rivalryOverrides || [])
    if (names.has(o.a) && names.has(o.b)) {
      const k = pairKey(o.a, o.b);
      if (o.enabled) keys.add(k);
      else keys.delete(k);
    }
  return [...keys]
    .map((k) => k.split('|') as [string, string])
    .sort((x, y) => intensity(w, ...y) - intensity(w, ...x) || DM.byText(x.join(), y.join()));
}

/** What the broadcast booth knows about a rivalry going in. */
export function boothSeries(w: World, home: string, away: string) {
  const v = seriesView(w, home, away),
    years = v.lastYear ? w.year - v.lastYear : 0;
  return {
    trophy: v.trophy,
    holder: v.holder || undefined,
    streak:
      v.streak && v.streak.n >= 2 ? ([v.streak.team, v.streak.n] as [string, number]) : undefined,
    intensity: v.intensity,
    renewed: years >= 3,
  };
}
/** The tradition the home crowd shows off before kickoff, if any. */
export function boothTradition(w: World, home: string, rivalry: boolean) {
  const list = traditionsOf(w, home).filter(([k, s]) => s >= 40 && traditionByKey(k));
  const pick =
    (rivalry && list.find(([k]) => traditionByKey(k)!.kind === 'rivalry')) ||
    list.find(([k]) => ['gameday', 'fans'].includes(traditionByKey(k)!.kind));
  return pick?.[0];
}

// ---------------------------------------------------------------------------------------------
// Protected rivalry games across conferences

/** Marks rivalries that realignment just split, so the scheduler keeps them. Runs before a new
 * season's schedule is built, while `w.season` still holds last season's conferences. */
export function markRealignmentSplits(w: World) {
  const before = new Map<string, string>(),
    now = new Map<string, string>();
  for (const c of w.season?.conferences || []) for (const t of c.teams) before.set(t, c.id);
  for (const c of w.conferences) for (const t of c.teams) now.set(t, c.id);
  if (!before.size) return;
  for (const [a, b] of allRivalries(w)) {
    if (!before.get(a) || before.get(a) !== before.get(b)) continue;
    if (!now.get(a) || now.get(a) === now.get(b)) continue;
    const key = pairKey(a, b),
      x = seriesFor(w, key);
    if (x.p !== undefined || x.i < 40) continue;
    x.p = 1;
    if ([a, b].includes(w.user))
      news(
        w,
        a + '–' + b + ' stays on the schedule',
        'Realignment split the two into different conferences. The rivalry is protected as an ' +
          'annual nonconference game. Change it under School → Game revenue & rivalries.',
      );
  }
}
type Cfg = {
  year: number;
  games: number;
  weeks: number;
  conferenceGames: number;
  locks: { home: string; away: string; week: number; rivalry?: boolean }[];
  conferenceRules: Record<string, { games: number }>;
};
/** Gives a rivalry its traditional week when neither school already has a game fixed then. */
function datedWeek(cfg: Cfg, taken: Set<string>, a: string, b: string) {
  const week = traditionalWeek(pairKey(a, b), cfg.weeks);
  if (!week || taken.has(a + '|' + week) || taken.has(b + '|' + week)) return 0;
  taken.add(a + '|' + week);
  taken.add(b + '|' + week);
  return week;
}
/** Each school's already fixed weeks, from the saved locks. */
function fixedWeeks(cfg: Cfg) {
  return new Set(
    cfg.locks.filter((l) => l.week).flatMap((l) => [l.home + '|' + l.week, l.away + '|' + l.week]),
  );
}
/** Nonconference rivalry games to lock into a schedule: explicit protections first, then the
 * series played every year, hottest first, at most two per school and never every open date. */
export function protectedLocks(w: World, cfg: Cfg) {
  const conf = new Map<string, string>();
  for (const c of w.conferences) for (const t of c.teams) conf.set(t, c.id);
  const open = (t: string) => {
      const c = conf.get(t)!,
        target = cfg.conferenceRules[c]?.games ?? cfg.conferenceGames,
        locked = cfg.locks.filter((l) => l.home === t || l.away === t).length;
      return Math.min(MAX_PROTECTED, cfg.games - target - 1) - locked;
    },
    used = new Map<string, number>(),
    have = new Set(cfg.locks.map((l) => pairKey(l.home, l.away))),
    candidates = allRivalries(w)
      .filter(([a, b]) => conf.get(a) && conf.get(b) && conf.get(a) !== conf.get(b))
      .map(([a, b]) => {
        const key = pairKey(a, b),
          x = w.heritage?.series[key];
        return {
          a,
          b,
          key,
          rank: x?.p === 1 ? 2 : x?.p !== 0 && isAnnual(key) ? 1 : 0,
          i: x?.i ?? baseIntensity(key),
        };
      })
      .filter((c) => c.rank > 0 && !have.has(c.key))
      .sort((x, y) => y.rank - x.rank || y.i - x.i || DM.byText(x.key, y.key)),
    out: Cfg['locks'] = [],
    taken = fixedWeeks(cfg);
  for (const c of candidates) {
    if ([c.a, c.b].some((t) => (used.get(t) || 0) >= open(t))) continue;
    for (const t of [c.a, c.b]) used.set(t, (used.get(t) || 0) + 1);
    // Home alternates by year; the order of the pair is fixed by its key.
    const [first, second] = c.key.split('|'),
      flip = (cfg.year + (c.key.length % 2)) % 2 === 0;
    out.push({
      home: flip ? first : second,
      away: flip ? second : first,
      week: datedWeek(cfg, taken, c.a, c.b),
      rivalry: true,
    });
  }
  return out;
}
/** Protected rivalry games inside conferences that have no saved schedule rule: the hottest
 * rivalries (intensity 60 and up, or protected by the AD) are played every year instead of
 * rotating off, at most three per school. Conferences with divisions or pods, or with rules the
 * user saved, keep their own rules. */
type DerivedRule = {
  games: number;
  structure: 'none';
  groups: [];
  playGroupAnnually: boolean;
  protected: { a: string; b: string; week: number }[];
};
export function conferenceProtections(w: World, cfg: Cfg) {
  const rules: Record<string, DerivedRule> = {},
    pairs = allRivalries(w),
    taken = fixedWeeks(cfg);
  for (const c of w.conferences) {
    if (cfg.conferenceRules[c.id] || c.groups?.length || c.teams.length < 4) continue;
    const k = Math.min(cfg.conferenceGames, c.teams.length - 1),
      cap = Math.min(3, k - 1),
      members = new Set(c.teams),
      used = new Map<string, number>(),
      chosen: DerivedRule['protected'] = [];
    if (cap < 1) continue;
    const inside = pairs
      .filter(([a, b]) => members.has(a) && members.has(b))
      .map(([a, b]) => {
        const x = w.heritage?.series[pairKey(a, b)];
        return { a, b, p: x?.p, i: x?.i ?? baseIntensity(pairKey(a, b)) };
      })
      .filter((x) => x.p === 1 || (x.p !== 0 && x.i >= 60))
      .sort((x, y) => Number(y.p === 1) - Number(x.p === 1) || y.i - x.i);
    for (const x of inside) {
      if ((used.get(x.a) || 0) >= cap || (used.get(x.b) || 0) >= cap) continue;
      used.set(x.a, (used.get(x.a) || 0) + 1);
      used.set(x.b, (used.get(x.b) || 0) + 1);
      chosen.push({ a: x.a, b: x.b, week: datedWeek(cfg, taken, x.a, x.b) });
    }
    if (chosen.length)
      rules[c.id] = {
        games: k,
        structure: 'none',
        groups: [],
        playGroupAnnually: false,
        protected: chosen,
      };
  }
  return rules;
}
export const isProtected = (w: World, a: string, b: string) =>
  w.heritage?.series[pairKey(a, b)]?.p === 1;
export function setProtected(w: World, a: string, b: string, on: boolean) {
  const key = pairKey(a, b),
    x = seriesFor(w, key);
  x.p = on ? 1 : 0;
}
export function setTrophyName(w: World, a: string, b: string, name: string) {
  const x = seriesFor(w, pairKey(a, b)),
    clean = name.replace(/\s+/g, ' ').trim();
  if (clean.length > 40) throw Error('Keep trophy names to 40 characters.');
  if (clean) x.t = clean;
  else delete x.t;
}

// ---------------------------------------------------------------------------------------------
// Season settlement

function isRival(w: World, a: string, b: string) {
  const o = w.rivalryOverrides?.find((p) => pairKey(p.a, p.b) === pairKey(a, b));
  return o ? o.enabled : isCurated(pairKey(a, b));
}
function sameConference(w: World, a: string, b: string) {
  const c = conferenceOf(w, a);
  return !!c && c === conferenceOf(w, b);
}
function settleRivalries(w: World, poll: string[]) {
  const h = heritageOf(w),
    ranked = new Set(poll.slice(0, 25)),
    meetings = seasonMeetings(w).sort((p, q) => 'rcbp'.indexOf(p.kind) - 'rcbp'.indexOf(q.kind)),
    delta = new Map<string, number>(),
    heat = new Map<string, number>();
  for (const p of meetings) {
    const margin = p.hs >= 0 && p.as >= 0 ? Math.abs(p.hs - p.as) : 10,
      loser = p.winner === p.home ? p.away : p.home,
      upset = !!p.winner && strength(w, p.winner) + 3 < strength(w, loser),
      bothRanked = ranked.has(p.home) && ranked.has(p.away),
      post = p.kind !== 'r';
    if (isRival(w, p.home, p.away)) {
      const x = seriesFor(w, p.key),
        snapped = !!p.winner && x.s[1] >= 3 && nameOf(p.key, x.s[0]) !== p.winner ? 5 : 0,
        lift =
          (margin <= 7 ? 4 : 0) +
          (bothRanked ? 3 : 0) +
          (post ? 6 : 0) +
          (upset ? 3 : 0) +
          snapped -
          (margin >= 28 ? 2 : 0) +
          Math.max(
            traditionStrength(w, p.home, 'rivalry'),
            traditionStrength(w, p.away, 'rivalry'),
          ) -
          3;
      addMeeting(x, p);
      delta.set(p.key, (delta.get(p.key) || 0) + lift * 0.7);
    } else if (!post && sameConference(w, p.home, p.away)) {
      // conference foes meet every year by the schedule alone, so only their title games and
      // other postseason meetings build toward a rivalry
      continue;
    } else
      heat.set(
        p.key,
        Math.max(heat.get(p.key) || 0, meetingHeat(margin <= 7, bothRanked, post, upset)),
      );
  }
  for (const [key, x] of Object.entries(h.series)) {
    if (!delta.has(key)) continue;
    const base = x.born ? BORN_INTENSITY : baseIntensity(key);
    x.i += delta.get(key)!;
    // A one-sided series cools: a long streak makes the game less of a contest.
    if (x.s[1] >= 6) x.i -= Math.min(3, x.s[1] - 5);
    x.i += (base - x.i) * 0.12;
    x.i = Math.round(clamp(x.i, 0, 100) * 10) / 10;
  }
  // a rivalry kept alive on the court this season counts as played
  const court = new Set<string>();
  for (const sport of HOOPS_SPORTS) {
    const s = w.hoops?.[sport];
    if (s?.year === w.year) for (const g of s.games) court.add(pairKey(g.h, g.a));
  }
  rivalryYear(w, (k) => delta.has(k) || court.has(k));
  addHeat(w, heat, meetings);
}

/**
 * Heat a meeting of two non-rivals adds: rivalries are earned. Playing every year builds toward
 * one, close games faster, and games with stakes (ranked, postseason, upsets) fastest. A
 * lopsided yearly game alone never gets there.
 */
const meetingHeat = (close: boolean, bothRanked: boolean, post: boolean, upset: boolean) =>
  MEETING_HEAT + (close ? 3 : 0) + (bothRanked ? 4 : 0) + (post ? 6 : 0) + (upset ? 2 : 0);

/** Every school in the world, in any sport: rivalries are the same in all of them. */
export function rivalSchools(w: World) {
  const out = new Set(w.schools.map((s) => s.name));
  for (const sport of HOOPS_SPORTS)
    for (const t of Object.keys(w.hoops?.[sport]?.programs ?? {})) out.add(t);
  return out;
}

/**
 * Once a year: rivalries that weren't played in any sport cool, building heat cools, and a
 * rivalry that falls under the fade line is over.
 */
function rivalryYear(w: World, played: (key: string) => boolean) {
  const h = heritageOf(w);
  for (const [a, b] of allRivalries(w, rivalSchools(w))) {
    const k = pairKey(a, b);
    if (played(k)) continue;
    // a rivalry that isn't played cools every year, old ones included, until it fades away
    const x = seriesFor(w, k);
    x.i = Math.round(clamp(x.i - 3) * 10) / 10;
  }
  delete h.gained;
  for (const k of Object.keys(h.heat)) {
    h.heat[k] = Math.round(h.heat[k] * 8) / 10;
    if (h.heat[k] < 5) delete h.heat[k];
  }
  trimHeat(h);
  for (const [k, x] of Object.entries(h.series)) {
    const [a, b] = k.split('|');
    if (x.i >= FADES_AT || !isRival(w, a, b)) continue;
    // the series record stays in the books; the rivalry itself is over until it is earned again
    w.rivalryOverrides = (w.rivalryOverrides || []).filter((p) => pairKey(p.a, p.b) !== k);
    if (isCurated(k)) w.rivalryOverrides.push({ a, b, enabled: false });
    if (x.born) delete h.series[k];
    if (h.met) delete h.met[k];
    if ([a, b].includes(w.user) || isHuman(w, a) || isHuman(w, b))
      news(w, 'The ' + a + '–' + b + ' rivalry fades', 'They have not played in years.');
  }
}

/** A school the player follows: their own, another human's, or a commissioner's member. */
const followed = (w: World, n: string) =>
  n === w.user ||
  isHuman(w, n) ||
  (!!w.commissioner &&
    !!w.conferences.find((c) => c.id === w.commissioner!.conference)?.teams.includes(n));

/**
 * Keeps each school's hottest building pairs and drops the rest. Every non-conference meeting in
 * every sport adds heat, so with basketball the list would otherwise hold every pair that met
 * lately (over ten thousand); a pair stays while it is among the hottest for either school.
 */
export function trimHeat(h: Heritage) {
  const bySchool = new Map<string, [string, number][]>();
  for (const [k, v] of Object.entries(h.heat))
    for (const n of k.split('|')) {
      const list = bySchool.get(n);
      if (list) list.push([k, v]);
      else bySchool.set(n, [[k, v]]);
    }
  const keep = new Set<string>();
  for (const list of bySchool.values())
    for (const [k] of list
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, HEAT_PER_SCHOOL))
      keep.add(k);
  for (const k of Object.keys(h.heat)) if (!keep.has(k)) delete h.heat[k];
  if (h.gained) for (const k of Object.keys(h.gained)) if (!keep.has(k)) delete h.gained[k];
}

/** Adds a season's heat; pairs that reach the line become rivalries. */
function addHeat(w: World, heat: Map<string, number>, meetings: Played[]) {
  const h = heritageOf(w),
    schools = rivalSchools(w);
  // a pair's year counts once, at its biggest meeting in any sport
  const gained = (h.gained ??= {});
  for (const [k, g] of heat) {
    const extra = g - (gained[k] || 0);
    if (extra <= 0) continue;
    h.heat[k] = (h.heat[k] || 0) + extra;
    gained[k] = g;
  }
  for (const [k, v] of Object.entries(h.heat)) {
    if (v < BORN_AT) continue;
    const [a, b] = k.split('|');
    if (!schools.has(a) || !schools.has(b)) continue;
    delete h.heat[k];
    w.rivalryOverrides = (w.rivalryOverrides || []).filter((p) => pairKey(p.a, p.b) !== k);
    w.rivalryOverrides.push({ a, b, enabled: true });
    const x = seriesFor(w, k);
    x.i = BORN_INTENSITY;
    x.born = w.year;
    for (const p of meetings.filter((p) => p.key === k)) addMeeting(x, p);
    // the world's news stays for the players' own schools (a commissioner's members); every
    // rivalry shows on its schools' pages
    if (followed(w, a) || followed(w, b))
      news(
        w,
        'A new rivalry: ' + a + ' and ' + b,
        'Big games between them have turned this into a rivalry. They now play for ' +
          trophyFor(a, b) +
          '.',
      );
  }
  trimHeat(h);
}

/**
 * A finished basketball season's meetings, the same way football's go: rivals' games move their
 * intensity (less per game, since basketball plays more of them), and big games between
 * non-rivals build the same heat. Regular-season conference games build none. `yearEnd` (no
 * football in the world, and the year's last basketball season) runs the year's cooling and
 * fading, which football's season end runs otherwise.
 */
export function settleHoopsRivalries(w: World, s: HSportState, yearEnd: boolean) {
  const h = heritageOf(w),
    poll = s.polls.at(-1)?.teams.map((e) => e.t) ?? [],
    rank = new Map(poll.slice(0, 25).map((t, i) => [t, i])),
    delta = new Map<string, number>(),
    heat = new Map<string, number>(),
    // a conference tournament's early rounds are conference games by another name; only its
    // final (each finalist's last tournament game) is a title game
    lastTourney = new Map<string, number>();
  s.games.forEach((g, i) => {
    if (g.k === 't') for (const t of [g.h, g.a]) lastTourney.set(t, i);
  });
  for (const [i, g] of s.games.entries()) {
    if (g.hs == null || g.as == null) continue;
    const key = pairKey(g.h, g.a),
      margin = Math.abs(g.hs - g.as),
      [winner, loser] = g.hs > g.as ? [g.h, g.a] : [g.a, g.h],
      upset = (rank.get(loser) ?? 99) + 10 < (rank.get(winner) ?? 40),
      bothRanked = rank.has(g.h) && rank.has(g.a),
      post = g.k === 't' || g.k === 'x';
    if (isRival(w, g.h, g.a)) {
      const lift =
        (margin <= 5 ? 3 : 0) + (bothRanked ? 2 : 0) + (post ? 5 : 0) + (upset ? 2 : 0) - 2;
      delta.set(key, (delta.get(key) || 0) + lift * 0.35);
      (h.met ??= {})[key] = s.year + 1;
    } else if (
      g.k !== 'c' &&
      (g.k !== 't' || (lastTourney.get(g.h) === i && lastTourney.get(g.a) === i))
    )
      heat.set(
        key,
        Math.max(heat.get(key) || 0, meetingHeat(margin <= 5, bothRanked, post, upset)),
      );
  }
  for (const [key, d] of delta) {
    const x = seriesFor(w, key),
      base = x.born ? BORN_INTENSITY : baseIntensity(key);
    x.i += d;
    x.i += (base - x.i) * 0.06;
    x.i = Math.round(clamp(x.i, 0, 100) * 10) / 10;
  }
  if (yearEnd) {
    const court = new Set<string>();
    for (const sport of HOOPS_SPORTS) {
      const x = w.hoops?.[sport];
      if (x?.year === s.year) for (const g of x.games) court.add(pairKey(g.h, g.a));
    }
    rivalryYear(w, (k) => court.has(k));
  }
  addHeat(w, heat, []);
}

function settleSeasons(
  w: World,
  poll: string[],
  champion: string | null,
  fcsPoll: string[] = [],
  fcsChampion: string | null = null,
) {
  // FCS programs carry their FCS poll rank, playoff and title in the same season lines.
  const h = heritageOf(w),
    ps = PS.postseasonOf(w),
    confChamps = new Set([...PS.champions(w).values(), ...PS.champions(w, 'FCS').values()]),
    titleGame = new Set((ps?.titleGames || []).flatMap((g) => [g.home, g.away])),
    fcsField = new Set(w.fcs?.year === w.year ? w.fcs.field : []),
    celebration = w.fcs?.year === w.year ? w.fcs.celebration : undefined,
    playoffWins = new Map<string, number>(),
    overall = overallRecords(w);
  if (w.field.length)
    for (const g of bracket(w).rounds.flat())
      if (g.winner && !g.bye) playoffWins.set(g.winner, (playoffWins.get(g.winner) || 0) + 1);
  if (fcsField.size)
    for (const g of FCS.bracket(w).rounds.flat())
      if (g.winner && !g.bye) playoffWins.set(g.winner, (playoffWins.get(g.winner) || 0) + 1);
  for (const row of standings(w)) {
    const name = row.team,
      bowl =
        ps?.bowls.find((g) => g.winner && [g.home, g.away].includes(name)) ||
        (celebration?.winner && [celebration.home, celebration.away].includes(name)
          ? celebration
          : undefined),
      rank = (fcsPoll.includes(name) ? fcsPoll : poll).indexOf(name) + 1,
      flags =
        (confChamps.has(name) ? FLAG.conf : 0) |
        (titleGame.has(name) ? FLAG.titleGame : 0) |
        (bowl ? FLAG.bowl : 0) |
        (bowl?.winner === name ? FLAG.bowlWin : 0) |
        (w.field.includes(name) || fcsField.has(name) ? FLAG.playoff : 0) |
        (champion === name || fcsChampion === name ? FLAG.champion : 0),
      s = schoolOf(w, name),
      [wins, losses] = overall.get(name) ?? [row.w, row.l],
      line: SeasonLine = [
        w.year,
        wins,
        losses,
        rank,
        flags,
        conferenceOf(w, name)?.name ?? '',
        s.coach.name,
      ];
    if (bowl || playoffWins.get(name)) line.push(bowl?.name || '', playoffWins.get(name) || 0);
    const list = (h.seasons[name] ??= []);
    if (list.some((l) => l[0] === w.year)) continue;
    list.push(line);
    if (list.length > SEASONS) list.splice(0, list.length - SEASONS);
    const coaches = (h.coaches[name] ??= []),
      last = coaches[coaches.length - 1];
    if (last && last[0] === s.coach.name && last[2] >= w.year - 1) last[2] = w.year;
    else {
      const prev = staffOf(w, name).HC?.former;
      coaches.push(
        prev && prev !== name
          ? [s.coach.name, w.year, w.year, prev]
          : [s.coach.name, w.year, w.year],
      );
    }
  }
}

function induct(w: World, school: string, id: string, name: string, role: string, honor: string) {
  const h = heritageOf(w),
    list = (h.hall[school] ??= []);
  let x = list.find((p) => p.id === id);
  if (!x) {
    x = { id, name, role, year: w.year, honors: [] };
    list.push(x);
    if (list.length > HALL) {
      // Keep the most decorated members when the hall is full.
      list.sort((a, b) => b.honors.length - a.honors.length || a.year - b.year);
      list.length = HALL;
    }
  }
  if (!x.honors.includes(honor)) x.honors = [...x.honors, honor].slice(-HONORS);
}
function settleHall(w: World, champion: string | null) {
  const h = heritageOf(w),
    ps = PS.postseasonOf(w),
    y = String(w.year);
  for (const a of ps?.awards || []) {
    const x = a.winner;
    if (!x.school || !w.schools.some((s) => s.name === x.school)) continue;
    induct(w, x.school, x.id || 'name:' + x.name, x.name, x.position || 'Coach', a.name + ' ' + y);
  }
  for (const [id, name, position, school] of ps?.allAmerica || [])
    if (w.schools.some((s) => s.name === school))
      induct(w, school, id, name, position, 'All-American ' + y);
  if (champion) {
    const hc = staffOf(w, champion).HC;
    induct(
      w,
      champion,
      hc?.id || 'coach:' + schoolOf(w, champion).coach.name,
      schoolOf(w, champion).coach.name,
      'HC',
      'National title ' + y,
    );
  }
  for (const d of w.drafts || [])
    if (d.year > (h.drafted ?? 0)) {
      for (const p of d.picks.filter((p) => p.n <= 10))
        if (w.schools.some((s) => s.name === p.school))
          induct(w, p.school, p.id, p.name, p.position, 'Top-10 pick ' + d.year);
      h.drafted = Math.max(h.drafted ?? 0, d.year);
    }
}

/** Settles the season into the heritage record. Runs once per season after the archive. */
export function settleHeritage(w: World, champion: string | null) {
  const h = heritageOf(w);
  if (h.settled >= w.year) return;
  const entry = w.history.find((x) => x.year === w.year),
    poll = entry?.poll || [];
  settleRivalries(w, poll);
  settleSeasons(w, poll, champion, entry?.fcs?.poll || [], entry?.fcs?.champion || null);
  settleHall(w, champion);
  growTraditions(w);
  h.settled = w.year;
}

// ---------------------------------------------------------------------------------------------
// Program history views

export type ProgramRecord = {
  seasons: number;
  wins: number;
  losses: number;
  conferenceTitles: number[];
  nationalTitles: number[];
  bowlWins: number;
  bowlLosses: number;
  playoffs: number;
  playoffWins: number;
  ranked: number;
  bestRank: number;
  tenWin: number;
  best?: SeasonLine;
};
export function programRecord(w: World, school: string): ProgramRecord {
  const lines = w.heritage?.seasons[school] || [],
    r: ProgramRecord = {
      seasons: lines.length,
      wins: 0,
      losses: 0,
      conferenceTitles: [],
      nationalTitles: [],
      bowlWins: 0,
      bowlLosses: 0,
      playoffs: 0,
      playoffWins: 0,
      ranked: 0,
      bestRank: 0,
      tenWin: 0,
    };
  const score = (l: SeasonLine) =>
    (l[4] & FLAG.champion ? 100 : 0) +
    (l[8] || 0) * 5 +
    l[1] * 2 -
    l[2] * 2 +
    (l[3] ? 26 - l[3] : 0);
  for (const l of lines) {
    r.wins += l[1];
    r.losses += l[2];
    if (l[4] & FLAG.conf) r.conferenceTitles.push(l[0]);
    if (l[4] & FLAG.champion) r.nationalTitles.push(l[0]);
    if (l[4] & FLAG.bowl) {
      if (l[4] & FLAG.bowlWin) r.bowlWins++;
      else r.bowlLosses++;
    }
    if (l[4] & FLAG.playoff) r.playoffs++;
    r.playoffWins += l[8] || 0;
    if (l[3]) {
      r.ranked++;
      r.bestRank = r.bestRank ? Math.min(r.bestRank, l[3]) : l[3];
    }
    if (l[1] >= 10) r.tenWin++;
    if (!r.best || score(l) > score(r.best)) r.best = l;
  }
  return r;
}
export type CoachTenure = {
  name: string;
  from: number;
  to: number;
  prev?: string;
  wins: number;
  losses: number;
  conferenceTitles: number;
  nationalTitles: number;
  current: boolean;
};
export function coachingLineage(w: World, school: string): CoachTenure[] {
  const lines = w.heritage?.seasons[school] || [],
    list = w.heritage?.coaches[school] || [],
    current = schoolOf(w, school).coach.name;
  return list.map(([name, from, to, prev], i) => {
    const mine = lines.filter((l) => l[0] >= from && l[0] <= to && l[6] === name);
    return {
      name,
      from,
      to,
      prev,
      wins: mine.reduce((n, l) => n + l[1], 0),
      losses: mine.reduce((n, l) => n + l[2], 0),
      conferenceTitles: mine.filter((l) => l[4] & FLAG.conf).length,
      nationalTitles: mine.filter((l) => l[4] & FLAG.champion).length,
      current: i === list.length - 1 && name === current,
    };
  });
}
/** Head coaches elsewhere who came from this school: its coaching tree. */
export function coachingTree(w: World, school: string) {
  const out: { name: string; school: string; from: number }[] = [];
  for (const [other, list] of Object.entries(w.heritage?.coaches || {}))
    if (other !== school)
      for (const [name, from, , prev] of list)
        if (prev === school) out.push({ name, school: other, from });
  return out.sort((a, b) => b.from - a.from);
}
export function hallOfFame(w: World, school: string) {
  return [...(w.heritage?.hall[school] || [])].sort(
    (a, b) => b.honors.length - a.honors.length || a.year - b.year,
  );
}
export type ConferenceSeason = { year: number; champion: string[]; members: string[] };
/** A conference's seasons by name: champions and membership, newest first. */
export function conferenceHistory(w: World, conference: string): ConferenceSeason[] {
  const years = new Map<number, ConferenceSeason>();
  for (const [school, lines] of Object.entries(w.heritage?.seasons || {}))
    for (const l of lines)
      if (l[5] === conference) {
        const y = years.get(l[0]) || { year: l[0], champion: [], members: [] };
        y.members.push(school);
        if (l[4] & FLAG.conf) y.champion.push(school);
        years.set(l[0], y);
      }
  return [...years.values()]
    .map((y) => ({ ...y, members: y.members.sort() }))
    .sort((a, b) => b.year - a.year);
}
/** Membership changes between consecutive tracked seasons of a conference. */
export function membershipChanges(seasons: ConferenceSeason[]) {
  const out: { year: number; joined: string[]; left: string[] }[] = [];
  for (let i = 0; i < seasons.length - 1; i++) {
    const now = new Set(seasons[i].members),
      before = new Set(seasons[i + 1].members),
      joined = [...now].filter((t) => !before.has(t)),
      left = [...before].filter((t) => !now.has(t));
    if (joined.length || left.length) out.push({ year: seasons[i].year, joined, left });
  }
  return out;
}
/** Conference names any school has played in during the dynasty. */
export function conferenceNames(w: World) {
  const names = new Set<string>();
  for (const lines of Object.values(w.heritage?.seasons || {}))
    for (const l of lines) names.add(l[5]);
  for (const c of w.conferences) names.add(c.name);
  return [...names].sort();
}
