// Conference pedigree: what each conference has won, sport by sport, since the dynasty began,
// and how strong it is in each sport today. Seasons are recorded as they finish (football right
// after the heritage record, basketball when its season record is archived), so every
// conference starts the dynasty with an empty trophy case and nothing is invented before it.
import type { World, Conference } from './engine';
import { power, bracket } from './engine';
import { grade } from './grades';
import * as FCS from './fcs';
import { isFcsConference } from './divisions';
import { hasSport } from './calendar';
import { leagueOf } from './hoops/follow';
import type { HConference, HSeasonRecord, HSport, HSportState } from './hoops/types';
import * as DM from './det-math';
import { HOOPS_SPORTS } from './hoops/types';

export type Sport = 'football' | HSport;
export const SPORTS: Sport[] = ['football', 'mbb'];
export const SPORT_LABEL: Record<Sport, string> = {
  football: 'Football',
  mbb: 'Basketball',
};
const CODE: Record<Sport, 0 | 1> = { football: 0, mbb: 1 };

/**
 * One conference season in one sport: year, sport (0 football, 1 basketball), members,
 * national titles, teams in the title game, teams in the final four (playoff semifinals or the
 * National Semifinals), playoff or NCAA berths, wins in those games, top-25 finishes, bowl wins, and 1
 * for an FCS football season.
 */
export type PedigreeLine = [
  number,
  0 | 1,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  0 | 1,
];
/** A conference's seasons by its key: the football conference id, or "h:" and the basketball
 * league name for a league with no football conference. Bonus is pedigree from the office tree. */
export type ConferenceRecord = { name: string; lines: PedigreeLine[]; bonus?: number };
export type Pedigree = Record<string, ConferenceRecord>;
export const MAX_LINES = 300;

/** Pedigree tiers by points, lowest first. */
export const TIERS: [number, string][] = [
  [0, 'New'],
  [1, 'Emerging'],
  [25, 'Established'],
  [75, 'Proud'],
  [160, 'Storied'],
  [300, 'Legendary'],
];
export function tierOf(points: number) {
  let i = 0;
  while (i + 1 < TIERS.length && points >= TIERS[i + 1][0]) i++;
  return { index: i, label: TIERS[i][1], next: TIERS[i + 1]?.[0] };
}

/** Pedigree points for one season: titles weigh most, then deep runs, berths and wins. */
export function seasonPoints(l: PedigreeLine) {
  const [, , , titles, finals, four, berths, wins, top25, bowls] = l;
  return (
    titles * 12 +
    (finals - titles) * 5 +
    (four - finals) * 3 +
    berths +
    wins +
    top25 * 0.5 +
    bowls * 0.5
  );
}

const pedigreeOf = (w: World) => (w.pedigree ??= {});
function record(w: World, key: string, name: string, line: PedigreeLine) {
  const r = (pedigreeOf(w)[key] ??= { name, lines: [] });
  r.name = name;
  r.lines = [...r.lines.filter((l) => l[0] !== line[0] || l[1] !== line[1]), line]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .slice(-MAX_LINES);
}
const conferences = (w: World) => w.conferences.filter((c) => c.teams.length);
const playing = (g: { a: string | null; b: string | null }) =>
  [g.a, g.b].filter((t): t is string => !!t);

/** Records the football season of every conference. Runs after the heritage record. */
export function recordFootball(w: World) {
  const lines = w.heritage?.seasons || {},
    finals = new Set<string>(),
    four = new Set<string>();
  for (const b of [bracket(w), FCS.bracket(w)]) {
    const n = b.rounds.length;
    if (n) b.rounds[n - 1].forEach((g) => playing(g).forEach((t) => finals.add(t)));
    if (n > 1) b.rounds[n - 2].forEach((g) => !g.bye && playing(g).forEach((t) => four.add(t)));
  }
  for (const t of finals) four.add(t);
  const added: Record<string, PedigreeLine> = {};
  for (const c of conferences(w)) {
    const line: PedigreeLine = [
      w.year,
      0,
      c.teams.length,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      isFcsConference(c) ? 1 : 0,
    ];
    for (const t of c.teams) {
      const l = lines[t]?.find((x) => x[0] === w.year);
      if (!l) continue;
      if (l[4] & 32) line[3]++;
      if (finals.has(t)) line[4]++;
      if (four.has(t)) line[5]++;
      if (l[4] & 16) line[6]++;
      line[7] += l[8] || 0;
      if (l[3] > 0 && l[3] <= 25) line[8]++;
      if (l[4] & 8) line[9]++;
    }
    record(w, c.id, c.name, line);
    added[c.id] = line;
  }
  return added;
}

/** The football conference a basketball league belongs to, if any. */
export function footballFor(w: World, hc: HConference) {
  return conferences(w).find((c) => c.id === hc.football || leagueOfAny(w, c) === hc);
}
function leagueOfAny(w: World, c: Conference) {
  for (const sport of HOOPS_SPORTS) {
    const s = w.hoops?.[sport];
    const l = s && leagueOf(s, c);
    if (l && s.conferences.includes(l)) return l;
  }
  return undefined;
}
/** A basketball league's pedigree key: its football conference's, or its own. */
export function hoopsKey(w: World, hc: HConference) {
  return footballFor(w, hc)?.id ?? 'h:' + hc.name;
}

/** Records a finished basketball season for every league. */
export function recordHoops(w: World, sport: HSport, s: HSportState, rec: HSeasonRecord) {
  const top25 = new Set(rec.poll.slice(0, 25)),
    four = new Set(rec.finalFour),
    added: Record<string, PedigreeLine> = {};
  for (const hc of s.conferences) {
    if (!hc.teams.length) continue;
    const line: PedigreeLine = [rec.year, CODE[sport], hc.teams.length, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const t of hc.teams) {
      const x = rec.lines[t];
      if (t === rec.champion) line[3]++;
      if (t === rec.champion || t === rec.runnerUp) line[4]++;
      if (four.has(t)) line[5]++;
      if (x?.[4]) line[6]++;
      line[7] += x?.[5] || 0;
      if (top25.has(t)) line[8]++;
    }
    const f = footballFor(w, hc),
      key = f?.id ?? 'h:' + hc.name;
    record(w, key, f?.name ?? hc.name, line);
    added[key] = line;
  }
  return added;
}

// ---------------------------------------------------------------------------------------------
// Reading

export type SportCase = {
  sport: Sport;
  seasons: number;
  titles: number;
  fcsTitles: number;
  finals: number;
  finalFours: number;
  berths: number;
  wins: number;
  top25: number;
  bowlWins: number;
  lastTitle?: number;
  points: number;
  best?: PedigreeLine;
};
export function sportCase(r: ConferenceRecord | undefined, sport: Sport): SportCase {
  const out: SportCase = {
    sport,
    seasons: 0,
    titles: 0,
    fcsTitles: 0,
    finals: 0,
    finalFours: 0,
    berths: 0,
    wins: 0,
    top25: 0,
    bowlWins: 0,
    points: 0,
  };
  for (const l of r?.lines || []) {
    if (l[1] !== CODE[sport]) continue;
    out.seasons++;
    if (l[10]) out.fcsTitles += l[3];
    else out.titles += l[3];
    if (l[3]) out.lastTitle = l[0];
    out.finals += l[4];
    out.finalFours += l[5];
    out.berths += l[6];
    out.wins += l[7];
    out.top25 += l[8];
    out.bowlWins += l[9];
    const p = seasonPoints(l);
    out.points += p;
    if (!out.best || p > seasonPoints(out.best)) out.best = l;
  }
  out.points = Math.round(out.points);
  return out;
}
/** Total pedigree across every sport, with the office tree's bonus. */
export function pointsOf(w: World, key: string) {
  const r = w.pedigree?.[key];
  return Math.round(SPORTS.reduce((n, s) => n + sportCase(r, s).points, 0) + (r?.bonus ?? 0));
}
export const tierFor = (w: World, key: string) => tierOf(pointsOf(w, key));

/** Short trophy line, e.g. "4 football titles · 2 basketball titles". */
export function trophyLine(w: World, key: string) {
  const r = w.pedigree?.[key],
    parts: string[] = [];
  for (const sport of SPORTS) {
    const x = sportCase(r, sport),
      what = sport === 'football' ? 'football' : 'basketball';
    if (x.titles) parts.push(x.titles + ' ' + what + ' title' + (x.titles > 1 ? 's' : ''));
    if (x.fcsTitles) parts.push(x.fcsTitles + ' FCS football title' + (x.fcsTitles > 1 ? 's' : ''));
  }
  return parts.join(' · ');
}

/** One season in words, e.g. "national champion · 2 semifinalists · 9 tournament bids". */
export function seasonLine(sport: Sport, l: PedigreeLine) {
  const hoops = sport !== 'football',
    n = (k: number, one: string, many = one + 's') => (k ? k + ' ' + (k === 1 ? one : many) : '');
  return (
    [
      l[3] ? 'national champion' : l[4] ? 'reached the title game' : '',
      l[5] - l[4] > 0 ? n(l[5] - l[4], 'more semifinalist') : '',
      n(l[6], hoops ? 'tournament bid' : 'playoff berth'),
      n(l[8], 'top-25 finish', 'top-25 finishes'),
    ]
      .filter(Boolean)
      .join(' · ') || 'a quiet season'
  );
}

// Strength today: each conference against the others in the same sport and division, so a
// strong FCS league grades well among FCS leagues.
const z = (v: number, all: number[]) => {
  const n = all.length || 1,
    mean = all.reduce((a, b) => a + b, 0) / n,
    sd = Math.sqrt(all.reduce((a, b) => a + DM.pow(b - mean, 2), 0) / n) || 1;
  return (v - mean) / sd;
};
const scoreOf = (v: number, all: number[]) =>
  Math.round(Math.max(35, Math.min(99, 76 + 10 * z(v, all))));

function footballLevel(w: World, c: Conference) {
  return c.teams.reduce((n, t) => n + power(w, t), 0) / Math.max(1, c.teams.length);
}
const hoopsLevel = (s: HSportState, hc: HConference) =>
  hc.teams.reduce((n, t) => {
    const p = s.programs[t];
    return n + (p ? p.prestige * 0.4 + (p.past?.[0] ?? p.prestige) * 0.6 : 0);
  }, 0) / Math.max(1, hc.teams.length);

/** Each conference's strength score today, 35–99, by key and sport. */
export function strengthScores(w: World) {
  const out = new Map<string, Partial<Record<Sport, number>>>(),
    set = (key: string, sport: Sport, n: number) =>
      out.set(key, { ...(out.get(key) || {}), [sport]: n });
  if (hasSport(w, 'football')) {
    const list = conferences(w).filter((c) => c.teams.length >= 4);
    for (const fcs of [false, true]) {
      const peers = list.filter((c) => isFcsConference(c) === fcs),
        levels = peers.map((c) => footballLevel(w, c));
      peers.forEach((c, i) => set(c.id, 'football', scoreOf(levels[i], levels)));
    }
  }
  for (const sport of HOOPS_SPORTS) {
    const s = w.hoops?.[sport];
    if (!s) continue;
    const peers = s.conferences.filter((c) => c.teams.length >= 4),
      levels = peers.map((c) => hoopsLevel(s, c));
    peers.forEach((c, i) => set(hoopsKey(w, c), sport, scoreOf(levels[i], levels)));
  }
  return out;
}

export type BoardRow = {
  key: string;
  name: string;
  fcs: boolean;
  scores: Partial<Record<Sport, number>>;
  cases: Record<Sport, SportCase>;
  points: number;
  tier: ReturnType<typeof tierOf>;
  line: string;
};
/** Every conference today with its grades, trophy case and pedigree, best pedigree first. */
export function board(w: World): BoardRow[] {
  const scores = strengthScores(w),
    keys = new Map<string, { name: string; fcs: boolean }>();
  for (const c of conferences(w)) keys.set(c.id, { name: c.name, fcs: isFcsConference(c) });
  for (const sport of HOOPS_SPORTS)
    for (const hc of w.hoops?.[sport]?.conferences || []) {
      const key = hoopsKey(w, hc);
      if (!keys.has(key)) keys.set(key, { name: hc.name, fcs: false });
    }
  return [...keys.entries()]
    .filter(([key]) => scores.has(key) || w.pedigree?.[key])
    .map(([key, x]) => {
      const r = w.pedigree?.[key],
        points = pointsOf(w, key);
      return {
        key,
        name: x.name,
        fcs: x.fcs,
        scores: scores.get(key) || {},
        cases: Object.fromEntries(SPORTS.map((s) => [s, sportCase(r, s)])) as Record<
          Sport,
          SportCase
        >,
        points,
        tier: tierOf(points),
        line: trophyLine(w, key),
      };
    })
    .sort((a, b) => b.points - a.points || avgScore(b) - avgScore(a) || DM.byText(a.name, b.name));
}
const avgScore = (r: Pick<BoardRow, 'scores'>) => {
  const v = Object.values(r.scores);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
};
export const gradeOf = (n?: number) => (n === undefined ? '—' : grade(n));
/** The sports this dynasty plays. */
export const sportsIn = (w: World) =>
  SPORTS.filter((s) => (s === 'football' ? hasSport(w, 'football') : !!w.hoops?.[s]));
/** A conference's key by football conference name or basketball league name. */
export function keyByName(w: World, name: string) {
  const c = w.conferences.find((x) => x.name === name);
  if (c) return c.id;
  for (const sport of HOOPS_SPORTS) {
    const hc = w.hoops?.[sport]?.conferences.find((x) => x.name === name);
    if (hc) return hoopsKey(w, hc);
  }
  return Object.entries(w.pedigree || {}).find(([, r]) => r.name === name)?.[0];
}
