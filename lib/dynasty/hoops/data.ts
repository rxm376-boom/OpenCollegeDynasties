// The basketball universe and its measured calibration: league rates, home court, spread of team
// strength, tournament history, rosters and 247Sports recruiting.
import raw from '../hoops-data.json';
import * as U from '../universe';
import type { HSport } from './types';
import type { SportCalib } from './sim';
import type { Grade } from '../grades';

export type HoopsSchoolFact = {
  name: string;
  abbr: string;
  mascot: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  color: string;
  alt: string;
  fbs: boolean;
  private: boolean;
  /** EADA 2025: per sport [revenue, expenses, head coach pay, recruiting spend]; school totals. */
  eada?: { mbb: number[]; total: number[] };
};
/** Per team: fitted rating for the last three seasons (newest first), tradition 0–100,
 * tournament appearances, wins, national semifinal trips and titles since 2003. */
export type TeamFact = [number, number, number, number, number, number, number, number];
export type SportFacts = {
  conferences: { id: string; name: string; short: string; teams: string[] }[];
  teams: Record<string, TeamFact>;
  /** First-round results by seed line, [higher seed wins, losses]. */
  seeds: Record<string, [number, number]>;
  /** Share of each seed reaching the round of 32, Regional Semifinals, Regional Finals, National Semifinals, final, title. */
  reach: Record<string, number[]>;
  tournaments: number;
  calib: Omit<SportCalib, 'k' | 'mo' | 'md'> & { marginSd: number; ratingSd: number };
  roster: {
    perTeam: number;
    heights: Record<'G' | 'F' | 'C', [number, number]>;
    intl: number;
    countries: [string, number][];
    states: [string, number][];
    classes: Record<string, number>;
  };
  recruiting: {
    classes: number[];
    listed: number;
    /** Average composite rating at each national rank. */
    curve: number[];
    /** Average five-, four- and three-star prospects among the ranked players in a class. */
    stars: Record<'3' | '4' | '5', number>;
    positions: Record<string, number>;
    powerShare: number;
    topSchoolsShare: number;
    /** By team class rank 1–25: [commits, five-stars, four-stars, three-stars]. */
    teamCurve: [number, number, number, number][];
  };
};
type Raw = { schools: HoopsSchoolFact[]; mbb: SportFacts; sources: unknown[] };
/** The data as shipped: generic school and conference names. */
const GENERIC = raw as unknown as Raw;
const genericBySchool = new Map(GENERIC.schools.map((s) => [s.name, s]));
/** A school's shipped facts by its id (generic name). */
export const HOOPS_FACT = (id: string) => genericBySchool.get(id);

// The data in the active universe's names, rebuilt whenever the universe changes.
let built = -1,
  view: Raw = GENERIC,
  bySchool = genericBySchool;
function current() {
  if (built === U.universeVersion()) return view;
  built = U.universeVersion();
  const u = U.currentUniverse();
  if (!u && !U.renamed()) {
    view = GENERIC;
    bySchool = genericBySchool;
    return view;
  }
  const founded = U.foundedSchools(),
    gone = U.removedSchools(),
    kept = (id: string) => !gone.has(id);
  const conf = (c: SportFacts['conferences'][number]) => {
    const id = u?.conferences[c.short];
    return {
      ...c,
      name: id ? id.fullName || id.name : c.name,
      short: id ? id.short || id.name : c.short,
      teams: [
        ...c.teams.filter(kept).map(U.active),
        ...founded.filter((f) => f.hoopsConference === c.short).map((f) => f.id),
      ],
    };
  };
  // A founded school starts near the bottom of Division I, a little higher with boosters; a
  // school a universe file adds starts in the middle of its basketball conference.
  const start = (f: U.FoundedSchool): TeamFact => {
    if (!f.plan) {
      const peers = (
          GENERIC.mbb.conferences.find((c) => c.short === f.hoopsConference)?.teams ?? []
        )
          .map((t) => GENERIC.mbb.teams[t])
          .filter(Boolean),
        mid = (i: number) => {
          const xs = peers.map((p) => p[i]).sort((a, b) => a - b);
          return xs.length ? xs[Math.floor(xs.length / 2)] : 0;
        };
      return [mid(0), mid(1), mid(2), 0, 0, 0, 0, 0];
    }
    const r = -16 + (f.plan === 'boosters' ? 4 : 0);
    return [r, r, r, 0, 0, 0, 0, 0];
  };
  const sport = (f: SportFacts): SportFacts => ({
    ...f,
    conferences: f.conferences.map(conf),
    teams: Object.fromEntries([
      ...Object.entries(f.teams)
        .filter(([k]) => kept(k))
        .map(([k, v]) => [U.active(k), v]),
      ...founded.map((s) => [s.id, start(s)]),
    ]),
  });
  view = {
    ...GENERIC,
    schools: GENERIC.schools
      .filter((s) => kept(s.name))
      .map((s) => {
        const id = u?.schools[s.name];
        return {
          ...s,
          name: U.active(s.name),
          abbr: id?.abbr ?? s.abbr,
          mascot: id?.nickname ?? s.mascot,
          color: id?.primary ?? s.color,
          alt: id?.secondary ?? s.alt,
        };
      })
      .concat(
        founded.map((f) => ({
          name: f.id,
          abbr: f.abbr,
          mascot: f.nickname,
          city: f.city,
          state: f.state,
          lat: f.lat,
          lon: f.lon,
          color: f.primary,
          alt: f.secondary,
          fbs: f.division === 'FBS',
          private: false,
        })),
      ),
    mbb: sport(GENERIC.mbb),
  };
  bySchool = new Map(view.schools.map((s) => [s.name, s]));
  return view;
}
export const facts = (sport: HSport) => current()[sport];
export const schoolFact = (name: string) => (current(), bySchool.get(name));
export const allSchools = () => current().schools;
export const isFbsSchool = (name: string) => !!schoolFact(name)?.fbs;

/** Power conferences in basketball, by conference id: the five football powers and the eastern
 * power. */
export const POWER = new Set(['2', '7', '8', '23', '21', '4']);

/** Conference games per school, by sport and conference id, where the conference sets a number;
 * everyone else plays a double round robin up to 20 games, or 18. */
const CONF_GAMES: Record<HSport, Record<string, number>> = {
  mbb: {
    '2': 20,
    '7': 20,
    '8': 20,
    '23': 18,
    '21': 20,
    '4': 20,
    '44': 20,
    '3': 18,
    '29': 18,
    '62': 18,
  },
};
export function conferenceGames(sport: HSport, id: string, size: number) {
  const set = CONF_GAMES[sport][id];
  if (set) return Math.min(set, 2 * (size - 1));
  return 2 * (size - 1) <= 20 ? 2 * (size - 1) : 18;
}

/** Basketball money for a school, in dollars a season: revenue, expenses (before NIL and the
 * coach) and head coach pay. Schools missing from the report use their conference's median. */
export function moneyOf(sport: HSport, name: string, conference?: string[]) {
  const own = schoolFact(name)?.eada?.[sport];
  if (own && own[0] > 0) return { revenue: own[0], expenses: own[1], coach: own[2] };
  const peers = (conference || [])
    .map((n) => schoolFact(n)?.eada?.[sport])
    .filter((x): x is number[] => !!x && x[0] > 0)
    .sort((a, b) => a[0] - b[0]);
  const mid = peers[Math.floor(peers.length / 2)] || [2_500_000, 2_400_000, 250_000];
  return { revenue: mid[0], expenses: mid[1], coach: mid[2] };
}

/** Composite rating (0.80–1.00) at a national rank, from 247Sports' averages for this sport, and
 * a smooth tail past the listed ranks. */
export function compositeAt(sport: HSport, rank: number) {
  const curve = [...facts(sport).recruiting.curve].sort((a, b) => b - a);
  if (rank <= curve.length) return curve[Math.max(0, rank - 1)];
  const last = curve[curve.length - 1];
  return Math.max(0.8, last - (rank - curve.length) * 0.00012);
}

/** Starting rating (points better than average) from the last three real seasons. */
export function startRating(sport: HSport, t: string) {
  const row = facts(sport).teams[t];
  if (!row) return -8;
  return row[0] * 0.6 + row[1] * 0.25 + row[2] * 0.15;
}
/** Recent results on a 0–100 scale, from the starting rating. */
export function startingQuality(sport: HSport, t: string) {
  const rating = startRating(sport, t);
  return Math.max(0, Math.min(100, 50 + rating * (6 / facts(sport).calib.ratingSd) * 8));
}
/** Where a program's prestige settles: recent results and history count the same, as in football. */
export const prestigeTarget = (quality: number, tradition: number) =>
  quality * 0.5 + tradition * 0.5;
/** Results on the 0–100 scale prestige reads, from how many standard deviations better than
 * the rest of Division I a team played. The opening three seasons and every season after use
 * this one scale, so prestige only moves when results do: an average team scores 50 and a title
 * contender (about +2.5) close to 100. */
export const resultsScore = (z: number) => Math.max(0, Math.min(100, 50 + z * 20));
/** The prestige a program opens a dynasty with, 5–99. */
export function startingPrestige(sport: HSport, t: string) {
  const tradition = facts(sport).teams[t]?.[3] ?? 0,
    z = startRating(sport, t) / facts(sport).calib.ratingSd;
  return Math.round(Math.max(5, Math.min(99, prestigeTarget(resultsScore(z), tradition))));
}
/** Share of Division I at or above each opening grade, by standing in starting prestige. No
 * program opens at A+: that is earned. */
const STANDING: [number, Grade][] = [
  [0.04, 'A'],
  [0.08, 'A-'],
  [0.13, 'B+'],
  [0.2, 'B'],
  [0.28, 'B-'],
  [0.38, 'C+'],
  [0.5, 'C'],
  [0.62, 'C-'],
  [0.74, 'D+'],
  [0.86, 'D'],
  [0.95, 'D-'],
];
type Standing = { grade: Grade; rank: number; of: number };
const graded = new WeakMap<SportFacts, Map<string, Standing>>();
/** A program's opening standing in Division I by starting prestige: its rank (programs with the
 * same prestige share the better rank) and the grade that rank earns. */
export function startingStanding(sport: HSport, name: string): Standing | undefined {
  const f = facts(sport);
  let all = graded.get(f);
  if (!all) {
    const teams = Object.keys(f.teams),
      prestige = new Map(teams.map((t) => [t, startingPrestige(sport, t)])),
      ranked = [...prestige.values()].sort((a, b) => b - a);
    all = new Map(
      teams.map((t) => {
        const rank = ranked.indexOf(prestige.get(t)!) + 1,
          grade = STANDING.find(([s]) => rank / ranked.length <= s)?.[1] ?? 'F';
        return [t, { grade, rank, of: ranked.length }];
      }),
    );
    graded.set(f, all);
  }
  return all.get(name);
}
/** The grade a program opens a dynasty with (see `startingStanding`). */
export const startingGrade = (sport: HSport, name: string): Grade | undefined =>
  startingStanding(sport, name)?.grade;
