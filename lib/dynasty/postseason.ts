// The college season around the games: a weekly media poll, selection committee rankings,
// conference championship games, playoff selection and seeding, bowl games and annual awards.
// Rankings are a transparent resume model (margin-capped ratings, record and schedule), not an
// official poll. Bowl and award names are generic so the game ships without licensed marks.
import * as MK from './market';
import type { World, Game, Player } from './engine';
import {
  seeded,
  standings,
  strength,
  schoolOf,
  seasonWeeks,
  bracket,
  playoffNeutral,
  playoffWeek,
} from './engine';
import * as ST from './statistics';
import competition from './competition';
import { staffOf } from './staff';
import { boothSeries, boothTradition, seriesView, overallRecords } from './heritage';
import { isRivalry } from './matchups';
import type { ShowContext } from './broadcast-show';
import { divisionOf, isFcsTier, type Division } from './divisions';
import { conferenceOrigin } from './universe';
import * as SEL from './selection';
import * as DM from './det-math';
import * as PM from './poll-memory';
import { FOOTBALL_START, yearStart } from './schedule-rules';

export const PLAYOFF_SIZES = [4, 8, 12, 16, 24] as const;
export type PlayoffSize = (typeof PLAYOFF_SIZES)[number];
export const playoffSize = (w: World): PlayoffSize =>
  (PLAYOFF_SIZES as readonly number[]).includes(Number(w.settings?.playoffSize))
    ? (w.settings!.playoffSize as PlayoffSize)
    : 24;
export const BOWL_ELIGIBLE_WINS = 6;

export type PostGame = {
  id: string;
  name: string;
  site: string;
  kind: 'championship' | 'bowl';
  week: number;
  home: string;
  away: string;
  /** False only for a title game the higher seed hosts. */
  neutral: boolean;
  conference?: string;
  payout?: number;
  winner: string | null;
  homeScore?: number;
  awayScore?: number;
  /** A bowl's date: its calendar week in the athletic year and day of that week (Monday 0). */
  at?: number;
  day?: number;
};
export type Poll = {
  label: string;
  week: number;
  teams: string[];
  points: number[];
  first: number[];
};
export type Rankings = {
  year: number;
  prior: Record<string, number>;
  polls: Poll[];
  committee: Poll[];
  /** Selection committee ballots filed this season (see selection.ts). */
  ballots?: SEL.Ballot[];
  /** A mid-season drop-in's real poll, carried into later polls: each team's lift (or drop)
   * from the computed score and its games at the time, so the lift fades as games are played. */
  anchor?: Record<string, [lift: number, games: number]>;
};
export type AwardWinner = {
  id?: string;
  name: string;
  position?: string;
  school: string;
  detail: string;
  points?: number;
  first?: number;
};
export type Award = { id: string; name: string; winner: AwardWinner; finalists: AwardWinner[] };
export type AllAmerican = [id: string, name: string, position: string, school: string];
export type Postseason = {
  year: number;
  titleGames: PostGame[];
  bowls: PostGame[];
  awards: Award[];
  allAmerica: AllAmerican[];
};
export type HistoryPostseason = {
  poll?: string[];
  champions?: Record<string, string>;
  /** How each conference's champion won it, by conference name: see `titleWonBy`. */
  wonBy?: Record<string, string>;
  bowls?: [name: string, winner: string, loser: string, winScore: number, loseScore: number][];
  awards?: Award[];
  allAmerica?: AllAmerican[];
};

// Neutral-site bowls in prestige order: [name, site, payout to each participant].
export const BOWLS: [string, string, number][] = [
  ['Pacific Sunset Bowl', 'Pasadena, CA', 4000000],
  ['Gulf Coast Classic', 'New Orleans, LA', 4000000],
  ['Lone Star Classic', 'Arlington, TX', 4000000],
  ['Desert Sun Bowl', 'Glendale, AZ', 4000000],
  ['Sunshine State Bowl', 'Miami Gardens, FL', 4000000],
  ['Southern Pines Bowl', 'Atlanta, GA', 4000000],
  ['Citrus Coast Bowl', 'Orlando, FL', 2250000],
  ['Blue Ridge Bowl', 'Charlotte, NC', 2250000],
  ['Bluegrass Bowl', 'Louisville, KY', 2250000],
  ['River City Bowl', 'Jacksonville, FL', 2250000],
  ['Alamo City Classic', 'San Antonio, TX', 2250000],
  ['Music Row Bowl', 'Nashville, TN', 2250000],
  ['Bayou City Bowl', 'Houston, TX', 2250000],
  ['Rocky Mountain Bowl', 'Denver, CO', 2250000],
  ['Bay Area Bowl', 'Santa Clara, CA', 2250000],
  ['Empire State Bowl', 'New York, NY', 2250000],
  ['Gateway Bowl', 'St. Louis, MO', 1100000],
  ['Liberty Bell Bowl', 'Philadelphia, PA', 1100000],
  ['Motor City Classic', 'Detroit, MI', 1100000],
  ['Tidewater Bowl', 'Norfolk, VA', 1100000],
  ['Emerald City Bowl', 'Seattle, WA', 1100000],
  ['Silver State Bowl', 'Las Vegas, NV', 1100000],
  ['Crossroads Bowl', 'Indianapolis, IN', 1100000],
  ['Heartland Bowl', 'Kansas City, MO', 1100000],
  ['Steel City Bowl', 'Pittsburgh, PA', 1100000],
  ['Great Lakes Bowl', 'Cleveland, OH', 1100000],
  ['Lowcountry Bowl', 'Charleston, SC', 1100000],
  ['Red River Bowl', 'Shreveport, LA', 1100000],
  ['Ozark Bowl', 'Little Rock, AR', 1100000],
  ['Azalea Bowl', 'Mobile, AL', 1100000],
  ['Capital Classic', 'Washington, DC', 1100000],
  ['Space Coast Bowl', 'Melbourne, FL', 1100000],
  ['Island Bowl', 'Honolulu, HI', 1100000],
  ['High Desert Bowl', 'Albuquerque, NM', 1100000],
  ['Treasure Valley Bowl', 'Boise, ID', 1100000],
  ['Valley of the Sun Bowl', 'Phoenix, AZ', 1100000],
  ['Palm Beach Bowl', 'Boca Raton, FL', 1100000],
  ['Frontier Bowl', 'Frisco, TX', 1100000],
  ['Magnolia State Bowl', 'Biloxi, MS', 1100000],
  ['Coastal Plains Bowl', 'Montgomery, AL', 1100000],
];
export const BOWL_COUNT = BOWLS.length;
export const BOWL_NAMES = BOWLS.map((b) => b[0]);

// ---------------------------------------------------------------------------------------------
// Results and ratings

type Result = {
  home: string;
  away: string;
  winner: string;
  margin: number;
  neutral: boolean;
};
const HOME_EDGE = 2.5;
const MARGIN_CAP = 28;
/** Rating points for about a 73% favourite: how a rating gap turns into a win chance. */
const SOR_SCALE = 7;
const scoreMargin = (h?: number, a?: number) =>
  h !== undefined && a !== undefined && h !== a ? Math.abs(h - a) : 7;

export const postseasonOf = (w: World) =>
  w.postseason?.year === w.year ? w.postseason : undefined;
export const rankingsOf = (w: World) => (w.rankings?.year === w.year ? w.rankings : undefined);

/** Completed games: the regular season, plus title games for selection, plus everything. */
type Scope = 'regular' | 'selection' | 'all';
function results(w: World, scope: Scope = 'all', level: Division = 'FBS'): Result[] {
  const out: Result[] = [];
  // in the order played, so head-to-head reads the latest meeting last
  for (const g of w.season.games.slice().sort((a, b) => a.week - b.week))
    if (g.winner)
      out.push({
        home: g.home,
        away: g.away,
        winner: g.winner,
        margin: scoreMargin(g.homeScore, g.awayScore),
        neutral: !!g.neutral,
      });
  if (scope === 'regular') return out;
  const ps = postseasonOf(w);
  for (const g of [...(ps?.titleGames || []), ...(scope === 'all' ? ps?.bowls || [] : [])])
    if (g.winner)
      out.push({
        home: g.home,
        away: g.away,
        winner: g.winner,
        margin: scoreMargin(g.homeScore, g.awayScore),
        neutral: g.neutral,
      });
  if (scope === 'all' && level === 'FCS' && w.fcs?.field.length) {
    const rounds = competition.bracket(w.fcs.field, w.fcs.picks).rounds as {
      id: string;
      a: string | null;
      b: string | null;
      bye: boolean;
      winner: string | null;
    }[][];
    rounds.forEach((round, i) => {
      for (const g of round) {
        if (g.bye || !g.a || !g.b || !g.winner) continue;
        const box = w.statistics?.boxes['fcs:' + g.id];
        out.push({
          home: g.a,
          away: g.b,
          winner: g.winner,
          margin: scoreMargin(box?.homeScore, box?.awayScore),
          neutral: i === rounds.length - 1,
        });
      }
    });
    const c = w.fcs.celebration;
    if (c?.winner)
      out.push({
        home: c.home,
        away: c.away,
        winner: c.winner,
        margin: scoreMargin(c.homeScore, c.awayScore),
        neutral: true,
      });
  }
  if (scope === 'all' && w.field.length)
    bracket(w).rounds.forEach((round, i) => {
      for (const g of round) {
        if (g.bye || !g.a || !g.b || !g.winner) continue;
        const box = w.statistics?.boxes['playoff:' + g.id];
        out.push({
          home: g.a,
          away: g.b,
          winner: g.winner,
          margin: scoreMargin(box?.homeScore, box?.awayScore),
          neutral: playoffNeutral(w, i),
        });
      }
    });
  return out;
}

export type TeamRating = {
  team: string;
  wins: number;
  losses: number;
  games: number;
  rating: number;
  score: number;
  quality: number;
  bad: number;
  /** Schedule strength: the average rating of the FBS and FCS teams played. */
  sos: number;
  /** Strength of record (poll-memory.ts): each result against what a ranked team would do. */
  sor: number;
};

/** Margin-capped strength of record, solved iteratively, plus wins, losses and schedule. */
function rate(w: World, rs: Result[], prior?: Record<string, number>): Map<string, TeamRating> {
  const teams = w.schools.map((s) => s.name),
    out = new Map<string, TeamRating>(
      teams.map((t) => [
        t,
        {
          team: t,
          wins: 0,
          losses: 0,
          games: 0,
          rating: 0,
          score: 0,
          quality: 0,
          bad: 0,
          sos: 0,
          sor: 0,
        },
      ]),
    ),
    // [opponent, site-adjusted margin, site edge, won]
    edges = new Map<string, [string, number, number, boolean][]>(teams.map((t) => [t, []]));
  for (const r of rs) {
    const loser = r.winner === r.home ? r.away : r.home,
      m = Math.min(MARGIN_CAP, Math.max(1, r.margin)),
      edge = r.neutral ? 0 : HOME_EDGE,
      homeView = (r.winner === r.home ? m : -m) - edge;
    edges.get(r.home)?.push([r.away, homeView, edge, r.winner === r.home]);
    edges.get(r.away)?.push([r.home, -homeView, -edge, r.winner === r.away]);
    const a = out.get(r.winner),
      b = out.get(loser);
    if (a) {
      a.wins++;
      a.games++;
    }
    if (b) {
      b.losses++;
      b.games++;
    }
  }
  let rating = new Map(teams.map((t) => [t, 0]));
  for (let i = 0; i < 40; i++) {
    const next = new Map<string, number>();
    for (const t of teams) {
      const list = edges.get(t)!;
      let sum = 0;
      for (const [o, m] of list) sum += m + rating.get(o)!;
      // Phantom games keep early-season ratings from swinging on a single result: one average
      // game, or the voters' preseason view of the team worth PRIOR_GAMES games.
      if (prior)
        next.set(
          t,
          (sum + PRIOR_GAMES * PRIOR_POINTS * (prior[t] ?? 0)) / (list.length + PRIOR_GAMES),
        );
      else next.set(t, sum / (list.length + 1));
    }
    const mean = [...next.values()].reduce((a, b) => a + b, 0) / teams.length;
    for (const t of teams) next.set(t, next.get(t)! - mean);
    rating = next;
  }
  for (const t of teams) {
    const row = out.get(t)!,
      played = edges.get(t)!;
    row.rating = rating.get(t)!;
    row.sos = played.length ? played.reduce((a, [o]) => a + rating.get(o)!, 0) / played.length : 0;
    // Each loss beyond two costs more: voters and the committee rarely rank four-loss teams.
    row.score =
      0.55 * row.rating +
      (18 * (row.wins - row.losses)) / Math.max(1, row.games) -
      1.5 * DM.pow(Math.max(0, row.losses - 2), 1.5);
  }
  // The bar is the 25th-best rating in each division: what a ranked team would be expected to do.
  const levelOf = new Map(teams.map((t) => [t, divisionOf(w, t)])),
    bars = {
      FBS: PM.barOf(teams.filter((t) => levelOf.get(t) === 'FBS').map((t) => rating.get(t)!)),
      FCS: PM.barOf(teams.filter((t) => levelOf.get(t) === 'FCS').map((t) => rating.get(t)!)),
    };
  for (const t of teams) {
    const row = out.get(t)!,
      games = edges.get(t)!.map(([o, , edge, won]) => ({ opp: rating.get(o)!, edge, won }));
    row.sor = PM.strengthOfRecord(games, bars[levelOf.get(t)!], SOR_SCALE);
  }
  // Places count within each division: an FCS team that beats an FBS team has a quality win,
  // and an FBS team that loses to an FCS team has a bad loss.
  const ordered = [...out.values()].sort((a, b) => b.score - a.score),
    level = new Map(teams.map((t) => [t, divisionOf(w, t)])),
    place = new Map<string, number>(),
    seen = { FBS: 0, FCS: 0 };
  for (const r of ordered) place.set(r.team, ++seen[level.get(r.team)!]);
  for (const r of rs) {
    const loser = r.winner === r.home ? r.away : r.home,
      upset = level.get(r.winner) === 'FCS' && level.get(loser) === 'FBS';
    if (!out.has(r.winner) || !out.has(loser)) continue;
    if (place.get(loser)! <= 25 || upset) out.get(r.winner)!.quality++;
    if (place.get(r.winner)! > 70 || upset) out.get(loser)!.bad++;
  }
  return out;
}

/** Preseason expectation on the same scale as the in-season resume score. */
function priorScores(w: World): Record<string, number> {
  const last = w.history.find((h) => h.year === w.year - 1)?.poll || [],
    raw = w.schools.map((s) => {
      const at = last.indexOf(s.name),
        tradition = s.attributes.tradition ?? s.attributes.appeal;
      return strength(w, s.name) + (tradition - 60) * 0.06 + (at >= 0 ? (25 - at) * 0.1 : 0);
    }),
    mean = raw.reduce((a, b) => a + b, 0) / raw.length,
    sd = Math.sqrt(raw.reduce((a, b) => a + DM.pow(b - mean, 2), 0) / raw.length) || 1;
  return Object.fromEntries(
    w.schools.map((s, i) => [s.name, Math.round(((raw[i] - mean) / sd) * 13 * 10) / 10]),
  );
}

export function initializeRankings(w: World) {
  if (w.rankings?.year !== w.year)
    w.rankings = { year: w.year, prior: priorScores(w), polls: [], committee: [] };
  return w.rankings;
}

// Poll voters keep a preseason view worth about six games of evidence: a team they rated highly
// keeps much of that rating through an early loss, and its own games take over by midseason.
const PRIOR_GAMES = 6;
/** Rating points per point of the preseason view (13 a standard deviation; ratings spread about 10). */
const PRIOR_POINTS = 0.77;
/**
 * A team's resume as everyone who ranks teams reads it, the committee and the media voters alike
 * (poll-memory.ts): its record against who it played first, so a soft schedule's unbeaten record
 * earns less than one against ranked teams and a loss to a strong team costs less than one to a
 * weak team; then its margin-capped rating; and a conference title.
 */
function resumeScore(r: TeamRating, champs: Set<string>) {
  return (
    PM.resumeRating(r.rating, r.sor, r.games, PRIOR_GAMES, r.losses) +
    (champs.has(r.team) ? 1.5 : 0)
  );
}
const VOTERS = 62;
function mediaScores(
  w: World,
  rs: Result[],
  prior: Record<string, number>,
  anchored = true,
  champs = new Set<string>(),
) {
  const rated = rate(w, rs, prior),
    anchor = anchored ? w.rankings?.anchor : undefined;
  return new Map(
    [...rated.values()].map((r) => {
      const a = anchor?.[r.team];
      return [
        r.team,
        resumeScore(r, champs) + (a ? (a[0] * (a[1] + PRIOR_GAMES)) / (r.games + PRIOR_GAMES) : 0),
      ];
    }),
  );
}
/**
 * The results a poll dated `week` reads: the regular season through that week, the title games
 * on selection day (the week after the season), and each playoff round from its week. Bowls
 * count in the final poll alone.
 */
function pollList(w: World, week: number): Result[] {
  const weeks = seasonWeeks(w);
  if (week <= weeks) return pollResults(w, week);
  const list = results(w, 'selection');
  if (week === weeks + 1 || !w.field.length) return list;
  bracket(w).rounds.forEach((round, i) => {
    if (playoffWeek(w, i) > week) return;
    for (const g of round) {
      if (g.bye || !g.a || !g.b || !g.winner) continue;
      const box = w.statistics?.boxes['playoff:' + g.id];
      list.push({
        home: g.a,
        away: g.b,
        winner: g.winner,
        margin: scoreMargin(box?.homeScore, box?.awayScore),
        neutral: playoffNeutral(w, i),
      });
    }
  });
  return list;
}
/** Played regular-season results through `week`, as the media poll reads them. */
function pollResults(w: World, week: number): Result[] {
  return w.season.games
    .filter((g) => g.winner && g.week <= week)
    .sort((a, b) => a.week - b.week)
    .map((g) => ({
      home: g.home,
      away: g.away,
      winner: g.winner!,
      margin: scoreMargin(g.homeScore, g.awayScore),
      neutral: !!g.neutral,
    }));
}
/**
 * Carries a real poll (best first) into the polls that follow: the teams it ranks take the
 * computed poll's scores in its order, and teams it leaves out drop just below them. The lift
 * fades as each team's own games come in, the way the preseason view does.
 */
export function anchorPoll(w: World, teams: string[], level: Division) {
  const rk = initializeRankings(w),
    rated = rate(w, pollResults(w, w.week - 1)),
    raw = mediaScores(w, pollResults(w, w.week - 1), rk.prior, false),
    pool = [...raw.entries()]
      .filter(([t]) => divisionOf(w, t) === level)
      .sort((a, b) => b[1] - a[1] || DM.byText(a[0], b[0])),
    ranked = teams.filter((t) => raw.has(t)),
    target = new Map(ranked.map((t, i) => [t, pool[i][1]])),
    floor = pool[Math.max(0, ranked.length - 1)][1] - 0.5;
  pool
    .filter(([t, v]) => !target.has(t) && v > floor)
    .forEach(([t], i) => target.set(t, floor - 0.01 * (i + 1)));
  const anchor = { ...(rk.anchor ?? {}) };
  for (const [t, v] of target)
    anchor[t] = [Math.round((v - raw.get(t)!) * 100) / 100, rated.get(t)?.games ?? 0];
  rk.anchor = anchor;
}
function gauss(r: () => number) {
  return Math.sqrt(-2 * DM.log(Math.max(1e-9, r()))) * DM.cos(2 * Math.PI * r());
}
/** Simulated ballots from 62 voters with individual noise; 25 points for first, 1 for 25th. */
function ballots(
  w: World,
  scores: Map<string, number>,
  label: string,
  champion?: string,
  level: Division = 'FBS',
): Poll {
  const r = seeded(w.seed + ':poll:' + w.year + ':' + label + (level === 'FCS' ? ':fcs' : '')),
    pool = [...scores.entries()]
      .filter(([t]) => divisionOf(w, t) === level)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 45),
    points = new Map<string, number>(),
    first = new Map<string, number>();
  for (let v = 0; v < VOTERS; v++) {
    const ballot = pool
      .map(([t, s]) => [t, s + gauss(r) * 1.6 + (t === champion ? 1000 : 0)] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25);
    ballot.forEach(([t], i) => points.set(t, (points.get(t) || 0) + 25 - i));
    first.set(ballot[0][0], (first.get(ballot[0][0]) || 0) + 1);
  }
  const teams = [...points.keys()]
    .sort((a, b) => points.get(b)! - points.get(a)! || scores.get(b)! - scores.get(a)!)
    .slice(0, 25);
  return {
    label,
    week: 0,
    teams,
    points: teams.map((t) => points.get(t)!),
    first: teams.map((t) => first.get(t) || 0),
  };
}

export function preseasonPoll(w: World, level: Division = 'FBS'): Poll {
  const rk = initializeRankings(w);
  return {
    ...ballots(w, new Map(Object.entries(rk.prior)), 'Preseason', undefined, level),
    week: 0,
  };
}
/** Media poll after `week` (0 is preseason). Stored polls are history; this recomputes. */
export function mediaPoll(
  w: World,
  week: number,
  label = 'Week ' + week,
  level: Division = 'FBS',
): Poll {
  const rk = initializeRankings(w);
  if (week <= 0) return preseasonPoll(w, level);
  // once the title games are played, voters credit the champions the way the committee does
  const final = week > seasonWeeks(w),
    list = pollList(w, week),
    scores = mediaScores(
      w,
      list,
      rk.prior,
      true,
      final ? new Set(champions(w, level).values()) : undefined,
    );
  return { ...ballots(w, voted(w, list, scores, level), label, undefined, level), week };
}
/** The results a poll read, as [home, away, winner]. */
const played = (list: Result[]) =>
  list.map((r) => [r.home, r.away, r.winner] as [string, string, string]);
/**
 * The computed voters' ballot scores: each team's whole resume this week, ordered with
 * head-to-head among teams side by side (poll-memory.ts). Only the computed media voters work
 * this way; ballots people file (the selection committee) are their own.
 */
function voted(w: World, list: Result[], scores: Map<string, number>, level: Division) {
  const own = new Map([...scores].filter(([t]) => divisionOf(w, t) === level));
  return PM.placeScores(playoffOrder(w, PM.voterOrder(own, PM.weekOf(played(list))), level));
}
/** The playoff field ordered by how far each team got (PM.bracketOrder). */
function playoffOrder(w: World, place: Map<string, number>, level: Division) {
  if (level !== 'FBS' || !w.field.length) return place;
  const out = new Map<string, number>();
  bracket(w).rounds.forEach((round, i) => {
    for (const g of round)
      if (!g.bye && g.a && g.b && g.winner) out.set(g.winner === g.a ? g.b : g.a, i);
  });
  return PM.bracketOrder(place, w.field, out);
}

/** Record the poll (and, late in the season, committee rankings) after a completed week. */
export function recordWeek(w: World, week: number) {
  const rk = initializeRankings(w);
  if (!rk.polls.length) rk.polls.push(preseasonPoll(w));
  rk.polls = rk.polls.filter((p) => p.week !== week);
  rk.polls.push(mediaPoll(w, week, week > seasonWeeks(w) ? 'Championship week' : 'Week ' + week));
  // The selection-day ranking after championship week is recorded with the playoff field.
  if (week >= committeeStart(w) && week <= seasonWeeks(w)) {
    rk.committee = rk.committee.filter((p) => p.week !== week);
    rk.committee.push(committeePoll(w, 'Week ' + week, week));
  }
}
export const committeeStart = (w: World) => SEL.committeeStart(w);
/** The final poll's week: the one after the last playoff round. */
export const finalWeek = (w: World) => playoffWeek(w, competition.roundCount(playoffSize(w)));
/**
 * Records a media poll after each finished playoff round, so the poll keeps moving from
 * selection day to the final one. Idempotent: a round already polled is left alone.
 */
export function recordPlayoffPolls(w: World) {
  const rk = rankingsOf(w);
  if (!rk || !w.field.length) return;
  const names = competition.roundNames(w.field.length) as string[];
  bracket(w).rounds.forEach((round, i) => {
    const week = playoffWeek(w, i),
      done = round.every((g) => g.bye || !g.a || !g.b || !!g.winner),
      live = round.some((g) => !g.bye && g.a && g.b);
    if (!done || !live || rk.polls.some((p) => p.week === week)) return;
    // the championship's poll is the final one
    if (i === bracket(w).rounds.length - 1) return;
    rk.polls.push(mediaPoll(w, week, 'After the ' + names[i]));
    rk.polls.sort((a, b) => a.week - b.week);
  });
}

/**
 * Full committee order of a division's schools. Conference champions get a small final bump. The
 * FBS order for a committee week (or selection day) is reordered by the committee's ballots
 * unless `raw` asks for the computed order alone.
 */
export function committeeOrder(
  w: World,
  final = false,
  level: Division = 'FBS',
  raw = false,
  week?: number,
): TeamRating[] {
  const list = results(w, 'selection'),
    rated = rate(w, list),
    champs = final ? new Set(champions(w, level).values()) : new Set<string>(),
    at = final ? seasonWeeks(w) + 1 : week;
  const scored = [...rated.values()]
    .filter((r) => divisionOf(w, r.team) === level)
    .map((r) => ({ ...r, score: resumeScore(r, champs) }));
  // The committee reads the same resume the voters do, without a preseason view.
  const place = voted(w, list, new Map(scored.map((r) => [r.team, r.score])), level),
    order = scored.sort(
      (a, b) => place.get(b.team)! - place.get(a.team)! || DM.byText(a.team, b.team),
    );
  return raw || level !== 'FBS' || at === undefined ? order : SEL.blend(w, order, at);
}
/** The committee's top 25 for a week: the order its ballots set, with their points and the
 * seats that ranked each team first, as basketball's committee publishes. */
export function committeePoll(w: World, label: string, week: number, final = false): Poll {
  const at = final ? seasonWeeks(w) + 1 : week,
    order = committeeOrder(w, final, 'FBS', false, week).slice(0, 25),
    room = SEL.ballotRoom(w, at);
  return {
    label,
    week,
    teams: order.map((r) => r.team),
    points: order.map((r) => room.points.get(r.team) ?? 0),
    first: order.map((r) => room.first.get(r.team) ?? 0),
  };
}

/** The most recent media poll, or the preseason poll before any week is played. */
export function latestPoll(w: World): Poll {
  const rk = rankingsOf(w);
  return rk?.polls.length ? rk.polls[rk.polls.length - 1] : preseasonPoll(w);
}
/** The poll ranks as they stood after a regular-season week: the latest poll taken by then. */
export function rankMapAt(w: World, week: number): Map<string, number> {
  const poll = [...(rankingsOf(w)?.polls ?? [])].reverse().find((p) => p.week <= week);
  return new Map((poll ?? preseasonPoll(w)).teams.map((t, i) => [t, i + 1]));
}
export function rankMap(w: World): Map<string, number> {
  return new Map(latestPoll(w).teams.map((t, i) => [t, i + 1]));
}
/** A school's overall record this season: every game it has played, regular season, title
 * game, bowl and playoff. One count for every screen (heritage.ts overallRecords). */
export function record(w: World, team: string) {
  const [wins, losses] = overallRecords(w).get(team) ?? [0, 0];
  return { wins, losses };
}

/** What the broadcast booth knows going into a game: top-25 ranks, records and the stakes. */
export function boothContext(
  w: World,
  home: string,
  away: string,
  extra: { rivalry?: boolean; playoff?: boolean; neutral?: boolean; week?: number } = {},
) {
  const ranks = rankMap(w),
    teams = [home, away];
  return {
    ranks: Object.fromEntries(
      teams.filter((t) => (ranks.get(t) || 99) <= 25).map((t) => [t, ranks.get(t)!]),
    ),
    records: Object.fromEntries(
      teams.map((t) => {
        const r = record(w, t);
        return [t, [r.wins, r.losses] as [number, number]];
      }),
    ),
    ...(extra.rivalry ? { series: boothSeries(w, home, away) } : {}),
    tradition:
      extra.neutral || extra.playoff ? undefined : boothTradition(w, home, !!extra.rivalry),
    ...extra,
  };
}

/** What the broadcast's open and close know about a finished game, as of kickoff: the stage
 * (bowl, title game, playoff round), records and ranks going in, and any trophy at stake.
 * Records and ranks are only known for the current season. */
export function showContext(
  w: World,
  g: { id: string; year: number; week: number; home: string; away: string; playoff?: boolean },
): ShowContext {
  const ps = postseasonOf(w),
    current = g.year === w.year,
    post = current
      ? [...(ps?.titleGames || []), ...(ps?.bowls || [])].find(
          (p) => p.id === g.id || (p.home === g.home && p.away === g.away && p.week === g.week),
        )
      : undefined,
    game = current ? w.season.games.find((x) => x.id === g.id) : undefined;
  let stage: ShowContext['stage'] = 'regular';
  if (g.playoff) {
    const rounds = competition.roundCount(playoffSize(w)) as number,
      round = g.week - (seasonWeeks(w) + 2);
    stage =
      !current || round < 0
        ? 'playoff'
        : round >= rounds - 1
          ? 'championship'
          : round === rounds - 2
            ? 'semifinal'
            : 'playoff';
  } else if (post) stage = post.kind === 'bowl' ? 'bowl' : 'title';
  else if (game?.neutral) stage = 'neutral';
  const out: ShowContext = { stage, seed: g.id + ':' + g.year };
  if (post) out.event = post.name;
  if (current) {
    const records: Record<string, [number, number]> = { [g.home]: [0, 0], [g.away]: [0, 0] };
    for (const x of [...w.season.games, ...(ps?.titleGames || []), ...(ps?.bowls || [])])
      if (x.winner && x.id !== g.id && x.week < g.week)
        for (const t of [x.home, x.away]) if (records[t]) records[t][x.winner === t ? 0 : 1]++;
    out.records = records;
    const polls = rankingsOf(w)?.polls || [],
      poll = [...polls].reverse().find((p) => p.week < g.week) || preseasonPoll(w),
      ranks: Record<string, number> = {};
    for (const t of [g.home, g.away]) {
      const i = poll.teams.indexOf(t);
      if (i >= 0 && i < 25) ranks[t] = i + 1;
    }
    out.ranks = ranks;
  }
  if (isRivalry(w, g.home, g.away)) {
    const v = seriesView(w, g.home, g.away),
      before = v.last.filter((m) => m.year < g.year),
      gap = before[0] ? g.year - before[0].year : 0;
    out.rivalry = true;
    out.trophy = v.trophy;
    out.intensity = v.intensity;
    out.renewed = gap >= 3;
    if (before[0]?.winner) out.holder = before[0].winner;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Conference championships

/** The tiebreakers a conference's standings are ordered by, in order, as the player sees them. */
export const TIEBREAKERS = [
  'Conference record',
  'Conference wins',
  'Head-to-head',
  'Overall record',
  'Strength of schedule',
  'Team rating',
  'Draw',
] as const;
export type Tiebreaker = (typeof TIEBREAKERS)[number];

/**
 * The tiebreak steps for a set of standings rows, each a number per team (higher ranks first),
 * so the order is the same however the rows are compared. Head-to-head is the record among the
 * teams tied on conference record: a mini-standings that holds for two tied teams or ten.
 */
function tiebreakKeys(w: World, confId: string, rows: ReturnType<typeof standings>) {
  const rated = rate(w, results(w, 'regular')),
    draw = (t: string) => seeded(w.seed + ':tiebreak:' + w.year + ':' + confId + ':' + t)(),
    tieGroup = (r: (typeof rows)[number]) => r.cw + ':' + r.cl,
    groups = new Map<string, Set<string>>();
  for (const r of rows) {
    const g = groups.get(tieGroup(r)) ?? new Set<string>();
    g.add(r.team);
    groups.set(tieGroup(r), g);
  }
  const h2h = new Map<string, number>();
  for (const r of rows) {
    const mates = groups.get(tieGroup(r))!;
    let net = 0;
    for (const g of w.season.games)
      if (
        g.kind === 'conference' &&
        g.winner &&
        [g.home, g.away].includes(r.team) &&
        mates.has(g.home === r.team ? g.away : g.home)
      )
        net += g.winner === r.team ? 1 : -1;
    h2h.set(r.team, net);
  }
  type Row = (typeof rows)[number];
  // each step: positive when b ranks above a
  return [
    (a: Row, b: Row) => b.cpct - a.cpct,
    (a: Row, b: Row) => b.cw - a.cw,
    (a: Row, b: Row) => h2h.get(b.team)! - h2h.get(a.team)!,
    (a: Row, b: Row) => b.pct - a.pct,
    (a: Row, b: Row) => b.sos - a.sos,
    (a: Row, b: Row) => rated.get(b.team)!.score - rated.get(a.team)!.score,
    (a: Row, b: Row) => draw(b.team) - draw(a.team) || DM.byText(a.team, b.team),
  ];
}

/** A conference's standings order with its tiebreakers: the order its title game is picked by. */
export function conferenceOrder(w: World, confId: string, teams?: string[]) {
  const rows = standings(w).filter(
      (r) => r.confId === confId && (!teams || teams.includes(r.team)),
    ),
    keys = tiebreakKeys(w, confId, rows);
  rows.sort((a, b) => {
    // teams that haven't played a game have nothing to break: they read in name order
    if (!(a.w + a.l) && !(b.w + b.l)) return DM.byText(a.team, b.team);
    for (const k of keys) {
      const d = k(a, b);
      if (d) return d;
    }
    return 0;
  });
  return rows.map((r) => r.team);
}

/**
 * When the top of a conference (or group) is tied on conference record: the teams tied with the
 * leader and the tiebreaker that put the leader first. Null when the leader is alone on top.
 */
export function leaderTiebreak(
  w: World,
  confId: string,
  teams?: string[],
): { leader: string; tied: string[]; rule: Tiebreaker } | null {
  const rows = new Map(standings(w).map((r) => [r.team, r])),
    order = conferenceOrder(w, confId, teams).map((t) => rows.get(t)!);
  if (order.length < 2 || order[0].cw + order[0].cl === 0) return null;
  const top = order[0],
    tied = order.filter((r) => r.cw === top.cw && r.cl === top.cl);
  if (tied.length < 2) return null;
  const keys = tiebreakKeys(
    w,
    confId,
    standings(w).filter((r) => r.confId === confId && (!teams || teams.includes(r.team))),
  );
  // the first tiebreaker that separates the leader from every other team tied with it
  for (let i = 2; i < keys.length; i++)
    if (tied.slice(1).every((r) => keys.slice(2, i + 1).some((k) => k(r, top) > 0)))
      return { leader: top.team, tied: tied.slice(1).map((r) => r.team), rule: TIEBREAKERS[i] };
  return { leader: top.team, tied: tied.slice(1).map((r) => r.team), rule: 'Draw' };
}
const officeOf = (w: World, id: string) => w.conferences.find((c) => c.id === id)?.office;
// FCS conferences crown their champion on the regular season, except the Delta, which plays a
// title game, and any FCS conference whose commissioner adds one.
// A commissioner who picks a format plays it however small the conference; left on its default,
// a conference needs six members for a title game.
/** Whether a conference plays a football title game this season: its office's format, else
 * its members' vote, else its own call. */
export function hostsTitleGame(w: World, c: World['season']['conferences'][number]) {
  const format = officeOf(w, c.id)?.title,
    voted = w.conferences.find((x) => x.id === c.id)?.titleGame;
  if (format === 'none' || c.teams.length < 3) return false;
  if (format === 'top2' || format === 'groups') return true;
  if (!format && voted !== undefined) return voted && c.teams.length >= 4;
  // A power conference left to its own choice skips the title game when the playoff is big
  // enough (12 or more) that its top two are in anyway: the game can only cost a bid or a seed.
  // With 4 or 8 teams the title is the way in, so it plays one.
  if (!format && c.tier === 'power' && playoffSize(w) >= 12) return false;
  return (
    c.teams.length >= 6 && (!isFcsTier(c.tier) || conferenceOrigin(c.name) === 'Delta' || !!format)
  );
}
function titleMatchup(w: World, c: World['season']['conferences'][number]) {
  const structure = w.settings?.rules.conferenceRules?.[c.id]?.structure,
    format = officeOf(w, c.id)?.title;
  if (format === 'none') return [];
  if (
    format !== 'top2' &&
    c.groups?.length === 2 &&
    structure !== 'pods' &&
    c.groups.every((g) => g.teams.length)
  )
    return c.groups.map((g) => conferenceOrder(w, c.id, g.teams)[0]).filter(Boolean);
  return conferenceOrder(w, c.id).slice(0, 2);
}

/** What a conference title win earns under the league's playoff rule, in plain words. */
export function bidLine(w: World) {
  const rule = w.settings?.bidRule || 'at-large';
  return rule === 'all-champions'
    ? 'Every conference champion earns an automatic playoff bid.'
    : rule === 'power-plus-one'
      ? 'Power conference champions and the best-ranked other champion earn automatic playoff bids.'
      : 'There are no automatic bids: the committee ranking picks the whole playoff field.';
}
/** Where the title games are played and who meets in them, for this season's conferences. */
export function titleGameLine(w: World) {
  const hosted = w.season.conferences.some((c) => officeOf(w, c.id)?.site === 'host');
  return (
    'Most conferences match their top two teams, or their division winners, the week after the ' +
    'regular season' +
    (hosted
      ? ', at a neutral site unless the conference has the higher seed host.'
      : ', at a neutral site.')
  );
}

export function initializePostseason(w: World) {
  if (w.postseason?.year !== w.year)
    w.postseason = { year: w.year, titleGames: [], bowls: [], awards: [], allAmerica: [] };
  return w.postseason;
}

/** Schedule title games for the week after the regular season. Returns how many were made. */
export function scheduleTitleGames(w: World) {
  const ps = initializePostseason(w);
  ps.titleGames = [];
  for (const c of w.season.conferences) {
    if (!hostsTitleGame(w, c)) continue;
    const pair = titleMatchup(w, c);
    if (pair.length !== 2 || pair[0] === pair[1]) continue;
    // The better conference seed is the designated home team at a neutral site.
    const [home, away] = pair,
      hosted = officeOf(w, c.id)?.site === 'host';
    ps.titleGames.push({
      id: 'title:' + c.id,
      name: c.name + ' Championship',
      site: hosted ? home + ' (higher seed hosts)' : 'Neutral site',
      kind: 'championship',
      week: seasonWeeks(w) + 1,
      home,
      away,
      neutral: !hosted,
      conference: c.id,
      winner: null,
    });
  }
  return ps.titleGames.length;
}

/** Conference id → champion: the title game winner, otherwise the conference leader. */
/** A conference's champion: its title game's winner, else its leader after the tiebreakers.
 * The one source every screen, moment and headline names. */
export function championOf(w: World, confId: string) {
  const g = postseasonOf(w)?.titleGames.find((g) => g.conference === confId);
  return g?.winner || conferenceOrder(w, confId)[0];
}
/**
 * Whether a school has won its conference this season: its title game, or with no title game,
 * first place once the regular season is over (when its title moment plays).
 */
export function wonConference(w: World, school: string) {
  const c = w.season.conferences.find((x) => x.teams.includes(school));
  if (!c) return false;
  const g = postseasonOf(w)?.titleGames.find((x) => x.conference === c.id);
  if (g) return g.winner === school;
  if (hostsTitleGame(w, c) || w.phase === 'regular' || w.phase === 'early') return false;
  return conferenceOrder(w, c.id)[0] === school;
}
export function champions(w: World, level: Division = 'FBS'): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of w.season.conferences) {
    if (isFcsTier(c.tier) !== (level === 'FCS')) continue;
    const leader = championOf(w, c.id);
    if (leader) out.set(c.id, leader);
  }
  return out;
}

/**
 * How a conference's champion won the title: its title game, an outright regular-season finish,
 * or the tiebreaker that settled a tie on top (and who it was tied with).
 */
export function titleWonBy(w: World, confId: string) {
  const g = postseasonOf(w)?.titleGames.find((g) => g.conference === confId);
  if (g?.winner) return { how: 'Title Game', tied: [] as string[] };
  const tie = leaderTiebreak(w, confId);
  return tie
    ? { how: 'Tiebreaker: ' + tie.rule, tied: tie.tied }
    : { how: 'Outright', tied: [] as string[] };
}

// ---------------------------------------------------------------------------------------------
// Playoff selection

/** Committee seeding: automatic bids by rule, at-large fill, then straight seeding by ranking. */
export function selectField(
  w: World,
  size: number = playoffSize(w),
  rule = w.settings?.bidRule || 'at-large',
) {
  const order = committeeOrder(w, true).map((r) => r.team),
    place = new Map(order.map((t, i) => [t, i])),
    tiers = new Map(w.season.conferences.map((c) => [c.id, c.tier])),
    champs = [...champions(w).entries()].sort((a, b) => place.get(a[1])! - place.get(b[1])!);
  let autos: string[] = [];
  if (rule === 'all-champions') autos = champs.map(([, t]) => t);
  else if (rule === 'power-plus-one')
    autos = [
      ...champs.filter(([c]) => tiers.get(c) === 'power').map(([, t]) => t),
      ...champs
        .filter(([c]) => tiers.get(c) !== 'power')
        .slice(0, 1)
        .map(([, t]) => t),
    ];
  autos = [...new Set(autos)].sort((a, b) => place.get(a)! - place.get(b)!).slice(0, size);
  const chosen = new Set(autos);
  for (const t of order) if (chosen.size < size) chosen.add(t);
  return {
    seeds: order.filter((t) => chosen.has(t)),
    automatic: autos,
  };
}

// ---------------------------------------------------------------------------------------------
// Bowls

/**
 * A team's regular-season record as bowl eligibility counts it: under the NCAA rule only one
 * win over an FCS team a season counts. A conference title game doesn't count either way.
 */
export function bowlRecord(w: World, team: string) {
  let fbs = 0,
    fcs = 0,
    losses = 0;
  for (const g of w.season.games) {
    if (!g.winner || (g.home !== team && g.away !== team)) continue;
    const other = g.home === team ? g.away : g.home;
    if (g.winner !== team) losses++;
    else if (divisionOf(w, other) === 'FCS') fcs++;
    else fbs++;
  }
  return { wins: fbs + Math.min(1, fcs), losses };
}
/** Six counted wins and a record of .500 or better. */
export function bowlEligible(w: World, team: string) {
  const r = bowlRecord(w, team);
  return r.wins >= BOWL_ELIGIBLE_WINS && r.wins >= r.losses;
}
/**
 * Pair bowl-eligible teams outside the playoff, best available first, avoiding rematches. When
 * there are more eligible teams than places, the best records go. When
 * eligible teams can't fill every bowl, or leave one team without an opponent, 5-7 teams fill the
 * open places in order of their academic standing, as the NCAA picks them by APR.
 */
export function scheduleBowls(w: World) {
  const ps = initializePostseason(w),
    field = new Set(w.field),
    order = committeeOrder(w, true),
    confOf = new Map(w.season.conferences.flatMap((c) => c.teams.map((t) => [t, c.id] as const))),
    played = new Set(w.season.games.map((g) => competition.pair(g.home, g.away))),
    pool = order.filter((r) => !field.has(r.team) && bowlEligible(w, r.team)).map((r) => r.team),
    places = BOWLS.length * 2;
  if (pool.length < places) {
    const academics = (t: string) => schoolOf(w, t).attributes.academics ?? 0,
      reserves = order
        .filter((r) => {
          if (field.has(r.team) || pool.includes(r.team)) return false;
          const rec = bowlRecord(w, r.team);
          return rec.wins === BOWL_ELIGIBLE_WINS - 1;
        })
        .map((r) => r.team)
        .sort((a, b) => academics(b) - academics(a) || DM.byText(a, b));
    while (pool.length < places && reserves.length) pool.push(reserves.shift()!);
  }
  // More eligible teams than places: the bowls take the best records first (a team's ranking
  // only breaks a tie), so an eight-win team is never left home for a six-win one.
  if (pool.length > places) {
    const rank = new Map(pool.map((t, i) => [t, i])),
      rec = new Map(pool.map((t) => [t, bowlRecord(w, t)])),
      pct = (t: string) => rec.get(t)!.wins / Math.max(1, rec.get(t)!.wins + rec.get(t)!.losses),
      kept = new Set(
        [...pool]
          .sort(
            (a, b) =>
              pct(b) - pct(a) || rec.get(b)!.wins - rec.get(a)!.wins || rank.get(a)! - rank.get(b)!,
          )
          .slice(0, places),
      );
    pool.splice(0, pool.length, ...pool.filter((t) => kept.has(t)));
  }
  // Still odd with no 5-7 team left: the bowls take an even number, so the last team waits.
  if (pool.length % 2) pool.pop();
  const bowls: PostGame[] = [],
    week = seasonWeeks(w) + 2,
    open = BOWLS.slice(),
    add = (a: string, b: string, [name, site, payout]: [string, string, number]) =>
      bowls.push({
        id: 'bowl:' + bowls.length,
        name,
        site,
        kind: 'bowl',
        week,
        home: a,
        away: b,
        neutral: true,
        payout,
        winner: null,
      });
  // A commissioner's bowl tie-ins take the conference's best eligible members first.
  // In a commissioner league a bowl two conferences tied into goes to the first one listed.
  for (const tie of MK.tieIns(w))
    for (const bowl of open.filter((b) => tie.bowls.includes(b[0]))) {
      const a = pool.find((t) => tie.conference.teams.includes(t));
      if (!a) break;
      const rest = pool.filter((t) => t !== a && !tie.conference.teams.includes(t)),
        b =
          rest.find((t) => !played.has(competition.pair(a, t))) ??
          pool.find((t) => t !== a && !played.has(competition.pair(a, t)));
      if (!b) break;
      pool.splice(pool.indexOf(a), 1);
      pool.splice(pool.indexOf(b), 1);
      open.splice(open.indexOf(bowl), 1);
      add(a, b, bowl);
    }
  while (pool.length >= 2 && open.length) {
    const a = pool.shift()!;
    let at = pool.findIndex(
      (b, i) => i < 8 && confOf.get(b) !== confOf.get(a) && !played.has(competition.pair(a, b)),
    );
    if (at < 0) at = pool.findIndex((b, i) => i < 8 && !played.has(competition.pair(a, b)));
    if (at < 0) at = 0;
    add(a, pool.splice(at, 1)[0], open.shift()!);
  }
  dateBowls(w, bowls);
  ps.bowls = bowls;
  return bowls.length;
}
const DAY = 864e5;
/** The six biggest bowls' dates: two on New Year's Eve, three on New Year's Day, one on Jan 2. */
const NEW_YEAR = [
  [11, 31],
  [11, 31],
  [0, 1],
  [0, 1],
  [0, 1],
  [0, 2],
] as const;
/** Bowls a day can hold: more on Saturdays, as the real bowl schedule stacks them. */
const perDay = (d: Date) => (d.getUTCDay() === 6 ? 4 : 2);
/**
 * Bowl dates. The bowl season opens the Saturday after championship week and runs into January:
 * the six biggest bowls are on New Year's Eve, New Year's Day and January 2, and the rest fill
 * the December days before them, the smaller bowls first, never on Christmas Eve or Christmas.
 */
export function dateBowls(w: World, bowls: PostGame[]) {
  const start = +yearStart(w.year),
    first = start + ((FOOTBALL_START + seasonWeeks(w) + 2) * 7 + 5) * DAY,
    rank = (g: PostGame) => BOWL_NAMES.indexOf(g.name),
    ordered = [...bowls].sort((a, b) => rank(a) - rank(b)),
    put = (g: PostGame, t: number) => {
      const days = Math.round((t - start) / DAY);
      g.at = Math.floor(days / 7);
      g.day = days % 7;
    };
  ordered.slice(0, NEW_YEAR.length).forEach((g, i) => {
    const [month, date] = NEW_YEAR[i];
    put(g, Date.UTC(month === 11 ? w.year : w.year + 1, month, date, 12));
  });
  const rest = ordered.slice(NEW_YEAR.length).reverse(),
    last = Date.UTC(w.year, 11, 30, 12),
    slots: number[] = [];
  // places from Dec 30 back to the opening Saturday; with more bowls than places, days take more
  for (let extra = 0; slots.length < rest.length; extra++) {
    slots.length = 0;
    for (let t = last; t >= first && slots.length < rest.length; t -= DAY) {
      const d = new Date(t);
      if (d.getUTCMonth() === 11 && [24, 25].includes(d.getUTCDate())) continue;
      for (let k = 0; k < perDay(d) + extra && slots.length < rest.length; k++) slots.push(t);
    }
    if (first > last) for (let k = slots.length; k < rest.length; k++) slots.push(last);
  }
  // the smallest bowls take the earliest dates
  slots.sort((a, b) => a - b);
  rest.reverse().forEach((g, i) => put(g, slots[rest.length - 1 - i]));
}

export const isPostseasonId = (id: string) => /^(title|bowl):|^fcs:celebration$/.test(id);
export function findGame(w: World, id: string) {
  const ps = postseasonOf(w),
    celebration = w.fcs?.year === w.year ? w.fcs.celebration : undefined;
  return [
    ...(ps?.titleGames || []),
    ...(ps?.bowls || []),
    ...(celebration ? [celebration] : []),
  ].find((g) => g.id === id);
}
export const userBowl = (w: World) =>
  postseasonOf(w)?.bowls.find((g) => [g.home, g.away].includes(w.user));
export const userTitleGame = (w: World) =>
  postseasonOf(w)?.titleGames.find((g) => [g.home, g.away].includes(w.user));
export const asGame = (g: PostGame): Game => ({
  id: g.id,
  home: g.home,
  away: g.away,
  week: g.week,
  kind: g.kind,
  winner: g.winner,
  homeScore: g.homeScore,
  awayScore: g.awayScore,
  neutral: g.neutral,
});

// ---------------------------------------------------------------------------------------------
// Awards

type Line = ST.Line;
const s = (v: ST.Vector, k: ST.Stat) => ST.stat(v, k);
const passing = (v: ST.Vector) =>
  s(v, 'passYards') * 0.045 + s(v, 'passTD') * 4 - s(v, 'passINT') * 3;
const rushing = (v: ST.Vector) => s(v, 'rushYards') * 0.1 + s(v, 'rushTD') * 6;
const receiving = (v: ST.Vector) =>
  s(v, 'recYards') * 0.1 + s(v, 'recTD') * 6 + s(v, 'receptions') * 0.3;
const defense = (v: ST.Vector) =>
  s(v, 'tackles') * 0.9 +
  s(v, 'sacks') * 6 +
  s(v, 'interceptions') * 9 +
  s(v, 'defTD') * 10 +
  s(v, 'fumbleRecoveries') * 4;
const kicking = (v: ST.Vector) =>
  s(v, 'fieldGoals') * 3 -
  (s(v, 'fieldGoalAttempts') - s(v, 'fieldGoals')) * 2.5 +
  s(v, 'xp') * 0.5 -
  (s(v, 'xpAttempts') - s(v, 'xp')) * 2;
const punting = (v: ST.Vector) =>
  s(v, 'punts') ? (s(v, 'puntYards') / s(v, 'punts')) * 2 + s(v, 'punts') * 0.2 : 0;
const offense = (v: ST.Vector) => passing(v) + rushing(v) + receiving(v);
function describe(position: string, v: ST.Vector) {
  const n = (k: ST.Stat) => s(v, k).toLocaleString('en-US');
  if (position === 'QB')
    return `${n('passYards')} pass yds, ${n('passTD')} TD, ${n('passINT')} INT · ${n('rushYards')} rush yds`;
  if (position === 'RB')
    return `${n('rushYards')} rush yds, ${n('rushTD')} TD · ${n('recYards')} rec yds`;
  if (['WR', 'TE'].includes(position))
    return `${n('receptions')} rec, ${n('recYards')} yds, ${n('recTD')} TD`;
  if (position === 'RET') return `${n('returnYards')} return yds, ${n('returnTD')} TD`;
  if (position === 'K') return `${n('fieldGoals')}/${n('fieldGoalAttempts')} FG, ${n('xp')} XP`;
  if (position === 'P')
    return `${n('punts')} punts, ${s(v, 'punts') ? (s(v, 'puntYards') / s(v, 'punts')).toFixed(1) : '0'} avg`;
  if (position === 'OL') return 'Anchored the offensive front';
  return `${n('tackles')} tackles, ${n('sacks')} sacks, ${n('interceptions')} INT`;
}

type Candidate = { line: Line; player?: Player; score: number };
function candidates(w: World, award: string, level: Division = 'FBS'): Candidate[] {
  const players = new Map(w.players.map((p) => [p.id, p])),
    rated = rate(w, results(w, 'selection')),
    order = [...rated.values()]
      .filter((r) => divisionOf(w, r.team) === level)
      .sort((a, b) => b.score - a.score),
    place = new Map(order.map((r, i) => [r.team, i + 1])),
    team = (school: string) => {
      const r = rated.get(school)!,
        at = place.get(school)!;
      return r.wins * 3 - r.losses * 2 + (at <= 25 ? (26 - at) * 1.5 : 0);
    },
    ability = (l: Line) => players.get(l[0])?.ability ?? 60,
    rows = ST.seasonStats(w).filter((l) => place.has(l[3]));
  const score = (l: Line): number => {
    const v = l[4],
      pos = l[2];
    switch (award) {
      case 'poy':
        return ['QB', 'RB', 'WR', 'TE'].includes(pos)
          ? offense(v) + team(l[3])
          : ['DL', 'LB', 'CB', 'S'].includes(pos)
            ? defense(v) * 0.55 + team(l[3]) * 0.6
            : -1;
      case 'qb':
        return pos === 'QB' ? passing(v) + rushing(v) + team(l[3]) * 0.3 : -1;
      case 'rb':
        return pos === 'RB' ? rushing(v) + receiving(v) * 0.6 + team(l[3]) * 0.2 : -1;
      case 'wr':
        return pos === 'WR' ? receiving(v) + team(l[3]) * 0.2 : -1;
      case 'te':
        return pos === 'TE' ? receiving(v) + team(l[3]) * 0.2 : -1;
      case 'def':
        return ['DL', 'LB', 'CB', 'S'].includes(pos) ? defense(v) + team(l[3]) * 0.25 : -1;
      case 'dl':
        return pos === 'DL' ? defense(v) + s(v, 'sacks') * 4 + team(l[3]) * 0.2 : -1;
      case 'lb':
        return pos === 'LB' ? defense(v) + team(l[3]) * 0.2 : -1;
      case 'db':
        return ['CB', 'S'].includes(pos)
          ? defense(v) + s(v, 'interceptions') * 6 + team(l[3]) * 0.2
          : -1;
      case 'ret':
        return s(v, 'returnYards') * 0.1 + s(v, 'returnTD') * 12 || -1;
      case 'k':
        return pos === 'K' ? kicking(v) : -1;
      case 'p':
        return pos === 'P' ? punting(v) : -1;
      case 'fr':
        return players.get(l[0])?.year === 0
          ? ['DL', 'LB', 'CB', 'S'].includes(pos)
            ? defense(v) * 0.7
            : ['QB', 'RB', 'WR', 'TE'].includes(pos)
              ? offense(v)
              : -1
          : -1;
      default:
        return -1;
    }
  };
  const out = rows
    .map((line) => ({ line, player: players.get(line[0]), score: score(line) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || ability(b.line) - ability(a.line));
  return out;
}
/** Linemen have no individual counting stats; ability and team success decide. */
function linemen(w: World, n: number, level: Division = 'FBS') {
  const rated = rate(w, results(w, 'selection'));
  return w.players
    .filter((p) => p.position === 'OL' && !p.redshirt && divisionOf(w, p.school) === level)
    .map((p) => ({ p, score: p.ability + (rated.get(p.school)?.wins || 0) * 0.6 }))
    .sort((a, b) => b.score - a.score || DM.byText(a.p.id, b.p.id))
    .slice(0, n);
}
const winnerOf = (c: Candidate, award = ''): AwardWinner => ({
  id: c.line[0],
  name: c.line[1],
  position: c.line[2],
  school: c.line[3],
  detail: describe(award === 'ret' ? 'RET' : c.line[2], c.line[4]),
});

/** National player of the year: 870 simulated voters rank three players (3-2-1 points). */
function playerOfYear(w: World): Award | null {
  const pool = candidates(w, 'poy').slice(0, 10);
  if (!pool.length) return null;
  const r = seeded(w.seed + ':awards:' + w.year),
    spread = Math.max(4, pool[0].score * 0.07),
    points = new Map<string, number>(),
    first = new Map<string, number>();
  for (let v = 0; v < 870; v++) {
    const ballot = pool
      .map((c) => [c.line[0], c.score + gauss(r) * spread] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    ballot.forEach(([id], i) => points.set(id, (points.get(id) || 0) + 3 - i));
    first.set(ballot[0][0], (first.get(ballot[0][0]) || 0) + 1);
  }
  const finalists = pool
    .map((c) => ({
      ...winnerOf(c),
      points: points.get(c.line[0]) || 0,
      first: first.get(c.line[0]) || 0,
    }))
    .sort((a, b) => b.points - a.points)
    .slice(0, 4);
  return { id: 'poy', name: 'National Player of the Year', winner: finalists[0], finalists };
}

export const AWARD_NAMES: Record<string, string> = {
  poy: 'National Player of the Year',
  qb: 'Quarterback of the Year',
  rb: 'Running Back of the Year',
  wr: 'Receiver of the Year',
  te: 'Tight End of the Year',
  def: 'Defensive Player of the Year',
  dl: 'Defensive Lineman of the Year',
  lb: 'Linebacker of the Year',
  db: 'Defensive Back of the Year',
  ret: 'Return Specialist of the Year',
  ol: 'Lineman of the Year',
  k: 'Kicker of the Year',
  p: 'Punter of the Year',
  fr: 'Freshman of the Year',
  coach: 'Coach of the Year',
  oc: 'Offensive Coordinator of the Year',
  dc: 'Defensive Coordinator of the Year',
};

/** Live award race for in-season display. */
export function awardRace(w: World, award = 'poy', n = 5, level: Division = 'FBS'): AwardWinner[] {
  if (award === 'ol')
    return linemen(w, n, level).map(({ p }) => ({
      id: p.id,
      name: p.name,
      position: p.position,
      school: p.school,
      detail: describe('OL', []),
    }));
  return candidates(w, award, level)
    .slice(0, n)
    .map((c) => winnerOf(c, award));
}

export function coachOfYear(w: World, level: Division = 'FBS'): Award | null {
  const polls = level === 'FCS' ? w.fcs?.polls : rankingsOf(w)?.polls,
    pre = new Map((polls?.find((p) => p.week === 0)?.teams || []).map((t, i) => [t, i + 1])),
    rated = [...rate(w, results(w, 'selection')).values()]
      .filter((r) => divisionOf(w, r.team) === level)
      .sort((a, b) => b.score - a.score),
    rows = rated
      .map((r, i) => ({
        r,
        gain: (pre.get(r.team) ?? 45) - (i + 1) + r.wins * 1.5 - r.losses * 1.5,
        at: i + 1,
      }))
      .filter((x) => x.at <= 25)
      .sort((a, b) => b.gain - a.gain || a.at - b.at)
      .slice(0, 4);
  if (!rows.length) return null;
  const finalists = rows.map(({ r, at }) => ({
    name: schoolOf(w, r.team).coach.name,
    school: r.team,
    detail: `${r.wins}–${r.losses} · ${pre.has(r.team) ? 'preseason No. ' + pre.get(r.team) : 'unranked in preseason'} → No. ${at}`,
  }));
  return { id: 'coach', name: AWARD_NAMES.coach, winner: finalists[0], finalists };
}

/**
 * Coordinators of the best offense and defense by points per game, weighted toward winning
 * teams so a coordinator on a 3–9 team does not win for a fast pace alone.
 */
function coordinatorOfYear(w: World, role: 'OC' | 'DC'): Award | null {
  const rated = rate(w, results(w, 'selection')),
    points = new Map<string, { for: number; against: number; games: number }>();
  for (const g of w.season.games) {
    if (!g.winner) continue;
    for (const [team, own, opp] of [
      [g.home, g.homeScore!, g.awayScore!],
      [g.away, g.awayScore!, g.homeScore!],
    ] as const) {
      const t = points.get(team) || { for: 0, against: 0, games: 0 };
      t.for += own;
      t.against += opp;
      t.games++;
      points.set(team, t);
    }
  }
  const rows = [...points.entries()]
    .filter(([team, t]) => t.games >= 6 && divisionOf(w, team) === 'FBS')
    .map(([team, t]) => {
      const coach = staffOf(w, team)[role],
        r = rated.get(team);
      return {
        team,
        coach,
        ppg: t.for / t.games,
        papg: t.against / t.games,
        wins: r?.wins ?? 0,
        losses: r?.losses ?? 0,
      };
    })
    .filter((x) => x.coach)
    .map((x) => ({ ...x, score: (role === 'OC' ? x.ppg : 45 - x.papg) + x.wins * 0.8 }))
    .sort((a, b) => b.score - a.score || DM.byText(a.team, b.team))
    .slice(0, 3);
  if (!rows.length) return null;
  const finalists = rows.map((x) => ({
    name: x.coach!.name,
    school: x.team,
    detail:
      (role === 'OC' ? 'Offensive coordinator' : 'Defensive coordinator') +
      ` · ${x.wins}–${x.losses} · ` +
      (role === 'OC'
        ? x.ppg.toFixed(1) + ' points scored per game'
        : x.papg.toFixed(1) + ' points allowed per game'),
  }));
  const id = role.toLowerCase();
  return { id, name: AWARD_NAMES[id], winner: finalists[0], finalists };
}

const ALL_AMERICA: [string, string, number][] = [
  ['QB', 'qb', 1],
  ['RB', 'rb', 2],
  ['WR', 'wr', 3],
  ['TE', 'te', 1],
  ['OL', 'ol', 5],
  ['DL', 'dl', 4],
  ['LB', 'lb', 3],
  ['CB', 'db', 2],
  ['S', 'db', 2],
  ['K', 'k', 1],
  ['P', 'p', 1],
];

/** Annual awards, announced after championship week and before the bowls and playoff. */
export function presentAwards(w: World) {
  const ps = initializePostseason(w),
    awards: Award[] = [];
  const poy = playerOfYear(w);
  if (poy) awards.push(poy);
  for (const id of ['qb', 'rb', 'wr', 'te', 'ol', 'def', 'dl', 'lb', 'db', 'fr', 'k', 'p', 'ret']) {
    const list = awardRace(w, id, 3);
    if (list.length) awards.push({ id, name: AWARD_NAMES[id], winner: list[0], finalists: list });
  }
  for (const award of [coachOfYear(w), coordinatorOfYear(w, 'OC'), coordinatorOfYear(w, 'DC')])
    if (award) awards.push(award);
  const team: AllAmerican[] = [];
  for (const [position, award, n] of ALL_AMERICA) {
    const picks =
      position === 'OL'
        ? linemen(w, n).map(({ p }) => [p.id, p.name, p.position, p.school] as AllAmerican)
        : candidates(w, award)
            .filter((c) => c.line[2] === position)
            .slice(0, n)
            .map((c) => [c.line[0], c.line[1], c.line[2], c.line[3]] as AllAmerican);
    team.push(...picks);
  }
  ps.awards = awards;
  ps.allAmerica = team;
  return awards;
}

// ---------------------------------------------------------------------------------------------
// Season close

export function finalPoll(w: World, champion: string | null, level: Division = 'FBS'): Poll {
  const rk = initializeRankings(w),
    list = results(w, 'all', level),
    scores = mediaScores(w, list, rk.prior);
  return {
    ...ballots(w, voted(w, list, scores, level), 'Final', champion || undefined, level),
    week: finalWeek(w),
  };
}

/** Archive this season's rankings, champions, bowls and awards into a history entry. */
export function archive(w: World, champion: string | null): HistoryPostseason {
  const rk = initializeRankings(w),
    ps = postseasonOf(w),
    final = finalPoll(w, champion);
  rk.polls = rk.polls.filter((p) => p.label !== 'Final');
  rk.polls.push(final);
  const names = new Map(w.season.conferences.map((c) => [c.id, c.name]));
  return {
    poll: final.teams,
    champions: Object.fromEntries(
      [...champions(w).entries()].map(([id, t]) => [names.get(id) || id, t]),
    ),
    wonBy: Object.fromEntries(
      [...champions(w).keys()].map((id) => [names.get(id) || id, titleWonBy(w, id).how]),
    ),
    bowls: (ps?.bowls || [])
      .filter((g) => g.winner)
      .map((g) => {
        const homeWon = g.winner === g.home,
          hs = g.homeScore ?? 0,
          as = g.awayScore ?? 0;
        return [g.name, g.winner!, homeWon ? g.away : g.home, homeWon ? hs : as, homeWon ? as : hs];
      }),
    awards: ps?.awards || [],
    allAmerica: ps?.allAmerica || [],
  };
}

/** Bowl payouts per school for the settled season. */
export function bowlPayouts(w: World): [string, number][] {
  const ps = postseasonOf(w);
  return (ps?.bowls || []).flatMap((g) =>
    g.payout
      ? [[g.home, g.payout] as [string, number], [g.away, g.payout] as [string, number]]
      : [],
  );
}
