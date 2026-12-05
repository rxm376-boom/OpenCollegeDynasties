// FCS football's season around the games: the FCS part of each recruiting class, the weekly FCS
// poll, the FCS playoff (24 teams unless the FCS conferences vote another size), the Legacy Classic and the FCS awards.
// The FCS playoff follows the real format: champions of conferences with six or more members get
// automatic bids (the Delta and Mid-Atlantic champions meet in the Legacy Classic instead),
// at-large teams fill the field, and the seeds above a power-of-two bracket get first-round byes.
// Seeds host until the neutral-site final.
import type { World, Recruit } from './engine';
import { region, seasonWeeks } from './engine';
import * as R from './recruiting';
import * as PS from './postseason';
import calibration from './recruiting-calibration.json';
import competition from './competition';
import { divisionOf } from './divisions';
import { conferenceOrigin } from './universe';

export type FcsSeason = {
  year: number;
  /** The playoff seeds, best first. */
  field: string[];
  automatic: string[];
  picks: Record<string, { winner: string; pair: string }>;
  polls: PS.Poll[];
  awards: PS.Award[];
  celebration?: PS.PostGame;
};
export type FcsHistory = {
  champion?: string;
  poll: string[];
  awards: PS.Award[];
  celebration?: [name: string, winner: string, loser: string, winScore: number, loseScore: number];
};
/** Field sizes the FCS conferences can vote for; 24 until they change it. */
export const PLAYOFF_SIZES = [12, 16, 24] as const;
export type FcsPlayoffSize = (typeof PLAYOFF_SIZES)[number];
export const playoffSize = (w: World): FcsPlayoffSize =>
  (PLAYOFF_SIZES as readonly number[]).includes(Number(w.settings?.fcsPlayoffSize))
    ? (w.settings!.fcsPlayoffSize as FcsPlayoffSize)
    : 24;
/** Conferences whose champions meet in the Legacy Classic rather than enter the playoff, by
 * conference id (a universe file may rename them). */
export const CELEBRATION_CONFERENCES = ['Delta', 'Mid-Atlantic'];
export const BOWL_NAME = 'Legacy Classic';
export const celebrates = (name: string) =>
  CELEBRATION_CONFERENCES.includes(conferenceOrigin(name));
export const emptySeason = (year: number): FcsSeason => ({
  year,
  field: [],
  automatic: [],
  picks: {},
  polls: [],
  awards: [],
});
/** This season's FCS state, reset lazily at the start of each year. */
export function fcsSeason(w: World) {
  if (!w.fcs) return undefined;
  if (w.fcs.year !== w.year) w.fcs = emptySeason(w.year);
  return w.fcs;
}

// ---------------------------------------------------------------------------------------------
// Recruiting

const FCS = (
  calibration as unknown as {
    fcs: {
      trackedPerYear: number;
      signeesPerSchool: number;
      cells: { state: string; position: string; tier: number; count: number }[];
    };
  }
).fcs;
const totalTracked = FCS.cells.reduce((n, c) => n + c.count, 0);
function cell(r: () => number) {
  let pick = r() * totalTracked;
  return FCS.cells.find((c) => (pick -= c.count) <= 0) || FCS.cells[FCS.cells.length - 1];
}
/**
 * The FCS part of a class: 17 prospects per FCS school. About a third are the prospects
 * 247Sports tracks into FCS programs (half 3-star, half 2-star), drawn from the real
 * state, position and star mix; the rest are the unrated prospects that fill out FCS classes.
 */
export function prospects(
  w: World,
  schools: number,
  start: number,
  make: (i: number) => Omit<Recruit, 'ratings'>,
  r: () => number,
  rate: (p: Omit<Recruit, 'ratings'>, level: number) => Recruit,
): Recruit[] {
  const count = schools * FCS.signeesPerSchool,
    tracked = Math.round((FCS.trackedPerYear * schools) / 128),
    out: Recruit[] = [];
  for (let k = 0; k < count; k++) {
    const p = make(start + k),
      c = cell(r),
      tier = k < tracked ? c.tier : 2,
      // FCS signees sit in the lower part of their star band.
      quality = r() * (tier >= 3 ? 0.55 : 0.75),
      ability = R.incomingAbility(p.id, tier, r, quality);
    p.state = c.state;
    p.position = c.position;
    p.stars = tier;
    p.rating = R.tierRating(tier, quality);
    p.potential = ability.potential;
    p.preferences.region = region(p.state);
    out.push(rate(p, ability.ability));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Poll

/** The weekly FCS poll after `week`, on the same resume model as the FBS media poll. */
export function recordWeek(w: World, week: number) {
  const f = fcsSeason(w);
  if (!f) return;
  if (!f.polls.length) f.polls.push(PS.preseasonPoll(w, 'FCS'));
  f.polls = f.polls.filter((p) => p.week !== week);
  f.polls.push(
    PS.mediaPoll(w, week, week > seasonWeeks(w) ? 'Championship week' : 'Week ' + week, 'FCS'),
  );
}
export function latestPoll(w: World) {
  const f = fcsSeason(w);
  return f?.polls.length ? f.polls[f.polls.length - 1] : PS.preseasonPoll(w, 'FCS');
}

// ---------------------------------------------------------------------------------------------
// Playoff

/** Members a conference needs for its champion's automatic bid, as the NCAA requires. */
export const AUTO_BID_MEMBERS = 6;
export const earnsAutoBid = (c: { name: string; teams: string[] }) =>
  c.teams.length >= AUTO_BID_MEMBERS && !celebrates(c.name);
/** Selection: automatic bids for qualifying conference champions, then at-large by the committee. */
export function selectField(w: World) {
  const order = PS.committeeOrder(w, true, 'FCS').map((r) => r.team),
    place = new Map(order.map((t, i) => [t, i])),
    confs = new Map(w.season.conferences.map((c) => [c.id, c])),
    autos = [...PS.champions(w, 'FCS').entries()]
      .filter(([c]) => confs.has(c) && earnsAutoBid(confs.get(c)!))
      .map(([, t]) => t)
      .sort((a, b) => place.get(a)! - place.get(b)!),
    size = playoffSize(w),
    chosen = new Set(autos.slice(0, size));
  for (const t of order) if (chosen.size < size && !legacyClassic(w, t)) chosen.add(t);
  return {
    seeds: order.filter((t) => chosen.has(t)),
    automatic: autos.filter((t) => chosen.has(t)),
  };
}
/** How many of a conference's teams sit inside the playoff field in the latest FCS poll. */
export function conferenceBids(w: World, c: { teams: string[] }) {
  const top = latestPoll(w).teams.slice(0, playoffSize(w));
  return top.filter((t) => c.teams.includes(t)).length;
}
/** Delta and Mid-Atlantic members play for the Legacy Classic, not the playoff. */
function legacyClassic(w: World, team: string) {
  const c = w.season.conferences.find((c) => c.teams.includes(team));
  return !!c && celebrates(c.name);
}
export type FcsBracketGame = {
  id: string;
  a: string | null;
  b: string | null;
  bye: boolean;
  winner: string | null;
  pair: string;
};
type FcsBracket = { rounds: FcsBracketGame[][]; champion: string | null; completed: number };
export function bracket(w: World): FcsBracket {
  const f = fcsSeason(w);
  if (!f?.field.length) return { rounds: [], champion: null, completed: 0 };
  return competition.bracket(f.field, f.picks) as FcsBracket;
}
/** Calendar week of an FCS playoff round: the first round falls on championship week. */
export const roundWeek = (w: World, round: number) => seasonWeeks(w) + 1 + round;
export const gameId = (id: string) => 'fcs:' + id;
/** The FCS bracket's next round with games left to play, or -1. */
export function openRound(w: World) {
  return bracket(w).rounds.findIndex((r) => r.some((g) => g.a && g.b && !g.bye && !g.winner));
}
/** Sets the playoff field at the end of the regular season. */
export function openPlayoff(w: World) {
  const f = fcsSeason(w);
  if (!f || f.field.length) return;
  const { seeds, automatic } = selectField(w);
  f.field = seeds;
  f.automatic = automatic;
  f.picks = {};
}
/** The Mid-Atlantic and Delta champions meet in the Legacy Classic, after the Delta title game. */
export function scheduleCelebration(w: World) {
  const f = fcsSeason(w);
  if (!f) return;
  const names = new Map(w.season.conferences.map((c) => [conferenceOrigin(c.name), c.id])),
    champs = PS.champions(w, 'FCS'),
    [meac, swac] = CELEBRATION_CONFERENCES.slice()
      .reverse()
      .map((n) => champs.get(names.get(n) || '')),
    week = seasonWeeks(w) + 2;
  if (meac && swac)
    f.celebration = {
      id: 'fcs:celebration',
      name: BOWL_NAME,
      site: 'Atlanta, GA',
      kind: 'bowl',
      week,
      home: meac,
      away: swac,
      neutral: true,
      payout: 1000000,
      winner: null,
    };
}
/** Home team of an FCS playoff game: the better seed hosts until the neutral-site final. */
export function playoffGame(w: World, round: number, g: { id: string; a: string; b: string }) {
  const rounds = bracket(w).rounds.length;
  return {
    id: gameId(g.id),
    home: g.a,
    away: g.b,
    week: roundWeek(w, round),
    kind: 'playoff',
    winner: null,
    neutral: round === rounds - 1,
  };
}
export function pick(w: World, id: string, winner: string) {
  const f = fcsSeason(w)!;
  f.picks = competition.pickBracket(f.field, f.picks, id.replace(/^fcs:/, ''), winner);
}
export const champion = (w: World) => bracket(w).champion;
/** Whether the school is in this season's FCS playoff or Legacy Classic. */
export function inPostseason(w: World, name: string) {
  const f = fcsSeason(w);
  return (
    !!f && (f.field.includes(name) || [f.celebration?.home, f.celebration?.away].includes(name))
  );
}

// ---------------------------------------------------------------------------------------------
// Awards and history

export const AWARD_NAMES: Record<string, string> = {
  'fcs-offense': 'FCS Offensive Player of the Year',
  'fcs-defense': 'FCS Defensive Player of the Year',
  'fcs-freshman': 'FCS Freshman of the Year',
  'fcs-coach': 'FCS Coach of the Year',
};
export function presentAwards(w: World) {
  const f = fcsSeason(w);
  if (!f) return [];
  const awards: PS.Award[] = [];
  for (const [id, race] of [
    ['fcs-offense', 'poy'],
    ['fcs-defense', 'def'],
    ['fcs-freshman', 'fr'],
  ] as const) {
    const list = PS.awardRace(w, race, 4, 'FCS');
    if (list.length) awards.push({ id, name: AWARD_NAMES[id], winner: list[0], finalists: list });
  }
  const coach = PS.coachOfYear(w, 'FCS');
  if (coach) awards.push({ ...coach, id: 'fcs-coach', name: AWARD_NAMES['fcs-coach'] });
  f.awards = awards;
  return awards;
}
export function archive(w: World): FcsHistory | undefined {
  const f = fcsSeason(w);
  if (!f) return undefined;
  const g = f.celebration,
    final = PS.finalPoll(w, champion(w), 'FCS');
  f.polls = f.polls.filter((p) => p.label !== 'Final');
  f.polls.push(final);
  return {
    ...(champion(w) ? { champion: champion(w)! } : {}),
    poll: final.teams,
    awards: f.awards,
    ...(g?.winner
      ? {
          celebration: [
            g.name,
            g.winner,
            g.winner === g.home ? g.away : g.home,
            Math.max(g.homeScore ?? 0, g.awayScore ?? 0),
            Math.min(g.homeScore ?? 0, g.awayScore ?? 0),
          ] as FcsHistory['celebration'],
        }
      : {}),
  };
}
/** Playoff and Legacy Classic money for the settled season: a share per game played. */
export function payouts(w: World): [string, number][] {
  const f = fcsSeason(w);
  if (!f) return [];
  const out: [string, number][] = [];
  for (const round of bracket(w).rounds)
    for (const g of round) if (g.a && g.b && !g.bye) out.push([g.a, 150000], [g.b, 150000]);
  if (f.celebration) out.push([f.celebration.home, 1000000], [f.celebration.away, 1000000]);
  return out;
}
export const fcsTeam = (w: World, name: string) => divisionOf(w, name) === 'FCS';
