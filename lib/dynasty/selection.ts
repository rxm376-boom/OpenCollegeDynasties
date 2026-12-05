// The selection committee's ballots. From the season's halfway point every FBS conference has a
// seat on the committee and files a weekly top 25: commissioners the player runs file their own,
// CPU commissioners file the computed order. An athletic director who is their conference's
// representative (school tree) files a ballot of their own. The published ranking is the points
// total of every ballot (25 for first, 1 for 25th), ties broken by the computed order, and it
// publishes those points.
import type { World, Action } from './engine';
import { seasonWeeks, conferenceOf, isHuman } from './engine';
import * as PS from './postseason';
import { has } from './school-tree';
import { isFcsConference } from './divisions';
import { hasSport } from './calendar';
import * as REL from './relations';

/** `lift`: places the voter's own schools sit above the computed order. */
export type Ballot = { by: string; week: number; teams: string[]; lift?: number };
export const BALLOT_SIZE = 25;
/** The most a voter can move one of its own schools above the computed order. */
export const SELF_LIFT = 5;

/** First committee week: the season's halfway point. */
export const committeeStart = (w: World) => Math.max(1, Math.ceil(seasonWeeks(w) / 2));
/** The week a ballot filed now counts for: this week's ranking, or selection day. */
export const ballotWeek = (w: World) => (w.phase === 'championship' ? seasonWeeks(w) + 1 : w.week);
export const ballotOpen = (w: World) =>
  w.phase === 'championship' ||
  (w.phase === 'regular' && w.week >= committeeStart(w) && w.week <= seasonWeeks(w));

/** Conferences on the committee: FBS leagues of four or more. */
const seats = (w: World) =>
  w.conferences.filter((c) => c.teams.length >= 4 && !isFcsConference(c)).map((c) => c.id);
/** Human athletic directors who represent their conference. */
const adSeats = (w: World) =>
  w.commissioner
    ? []
    : w.schools.map((s) => s.name).filter((n) => isHuman(w, n) && has(w, n, 'conference-rep'));

/** Who files the ballot for the person playing: their office, or their school with a seat. */
export function voterOf(w: World) {
  if (!hasSport(w, 'football')) return undefined;
  if (w.commissioner) {
    const id = w.commissioner.conference;
    return seats(w).includes(id) ? id : undefined;
  }
  return has(w, w.user, 'conference-rep') ? w.user : undefined;
}
/** The schools a voter may lift only a little above the computed order. */
function ownSchools(w: World, by: string) {
  return new Set(w.conferences.find((c) => c.id === by)?.teams ?? [by]);
}

const filedFor = (w: World, week: number) =>
  (PS.rankingsOf(w)?.ballots || []).filter((b) => b.week === week);
export const myBallot = (w: World) => {
  const by = voterOf(w);
  return by ? filedFor(w, ballotWeek(w)).find((b) => b.by === by) : undefined;
};

/** A CPU ballot: the computed order, with the seat's own members a place higher (voters give
 * their own the benefit of the doubt), and its allies' schools a place higher too. */
function cpuBallot(w: World, by: string, base: string[]) {
  const list = base.slice(0, BALLOT_SIZE + 1);
  for (const t of ownSchools(w, by)) {
    const i = list.indexOf(t);
    if (i > 0 && !ownSchools(w, by).has(list[i - 1])) list.splice(i - 1, 0, ...list.splice(i, 1));
  }
  // A seat that counts an athletic director as an ally gives their school one place.
  for (const t of REL.allySchools(w, 'c:' + by)) {
    const i = list.indexOf(t);
    if (i > 0) list.splice(i - 1, 0, ...list.splice(i, 1));
  }
  return list.slice(0, BALLOT_SIZE);
}

/**
 * Every seat's ballot for a week, from the computed order `base`: its filed ballot, else its CPU
 * ballot. `draft` stands in for the person's own seat: the ballot they are arranging, so the
 * points move with every change before it is filed.
 */
function ballotsFor(w: World, base: string[], week: number, draft?: string[]) {
  const filed = filedFor(w, week),
    mine = draft && voterOf(w);
  return [...seats(w), ...adSeats(w)].map((v) =>
    v === mine
      ? draft!.slice(0, BALLOT_SIZE)
      : (filed.find((x) => x.by === v)?.teams ?? cpuBallot(w, v, base)),
  );
}
/** Ballot points from a week's ballots: 25 for first down to 1 for 25th. */
function pointsOf(ballots: string[][]) {
  const out = new Map<string, number>();
  for (const b of ballots) b.forEach((t, i) => out.set(t, (out.get(t) || 0) + BALLOT_SIZE - i));
  return out;
}
/** The committee's ranking: ballot points decide it, the computed order `base` breaks ties. */
function ranked<T>(list: T[], team: (x: T) => string, base: string[], points: Map<string, number>) {
  const at = new Map(base.map((t, i) => [t, i]));
  return [...list].sort(
    (a, b) =>
      (points.get(team(b)) || 0) - (points.get(team(a)) || 0) ||
      at.get(team(a))! - at.get(team(b))!,
  );
}
/** The computed committee order reordered by every ballot filed for the week. */
export function blend<T extends { team: string }>(w: World, order: T[], week: number): T[] {
  const base = order.map((r) => r.team);
  return ranked(order, (r) => r.team, base, pointsOf(ballotsFor(w, base, week)));
}
/** A week's committee room: each team's ballot points, the seats that ranked it first and its
 * place in the committee's ranking. With `draft`, the person's seat counts the ballot they are
 * arranging, so its points and places move with every change. */
export function ballotRoom(w: World, week = ballotWeek(w), draft?: string[]) {
  const base = PS.committeeOrder(w, week > seasonWeeks(w), 'FBS', true, week).map((r) => r.team),
    ballots = ballotsFor(w, base, week, draft),
    points = pointsOf(ballots),
    first = new Map<string, number>();
  for (const b of ballots) if (b[0]) first.set(b[0], (first.get(b[0]) || 0) + 1);
  const rank = new Map(
    ranked(
      base.filter((t) => points.has(t)),
      (t) => t,
      base,
      points,
    ).map((t, i) => [t, i + 1]),
  );
  return { points, first, rank };
}
/** The computed committee order a ballot filed now starts from. */
export const computedOrder = (w: World) =>
  PS.committeeOrder(w, ballotWeek(w) > seasonWeeks(w), 'FBS', true, ballotWeek(w));
/** Why a ballot can't be filed now, or ''. */
export function ballotBlocked(w: World) {
  if (!voterOf(w))
    return w.commissioner
      ? 'Only FBS conferences sit on the selection committee.'
      : 'Ballots come with Conference representative, in the school tree’s Conference influence branch.';
  if (!ballotOpen(w))
    return 'Ballots open at the season’s halfway point, week ' + committeeStart(w) + '.';
  return '';
}

export function ballotAction(w: World, a: Action) {
  if (a.type !== 'committeeBallot') return false;
  const why = ballotBlocked(w);
  if (why) throw Error(why);
  const by = voterOf(w)!,
    teams = Array.isArray(a.teams) ? a.teams.map(String) : [],
    computed = computedOrder(w).map((r) => r.team),
    at = new Map(computed.map((t, i) => [t, i])),
    own = ownSchools(w, by);
  if (teams.length !== BALLOT_SIZE || new Set(teams).size !== BALLOT_SIZE)
    throw Error('Rank 25 different teams.');
  teams.forEach((t, i) => {
    if (!at.has(t)) throw Error(t + ' is not an FBS team.');
    if (own.has(t) && i < at.get(t)! - SELF_LIFT)
      throw Error(
        t + ' can move at most ' + SELF_LIFT + ' places above the computed order on your ballot.',
      );
  });
  const rk = PS.initializeRankings(w),
    week = ballotWeek(w),
    lift = teams.reduce((n, t, i) => n + (own.has(t) ? Math.max(0, at.get(t)! - i) : 0), 0),
    before = (rk.ballots || []).find((b) => b.by === by && b.week === week);
  REL.onBallot(w, lift, before ? (before.lift ?? 0) : undefined);
  rk.ballots = [
    ...(rk.ballots || []).filter((b) => !(b.by === by && b.week === week)),
    { by, week, teams, ...(lift ? { lift } : {}) },
  ];
  return true;
}

/** Whether the voter for the person playing still owes this week's ballot. */
export const ballotDue = (w: World) => !ballotBlocked(w) && !myBallot(w);
/** A voter's name for the committee room. */
export function voterName(w: World, by: string) {
  return (
    w.conferences.find((c) => c.id === by)?.name ??
    by + ' (' + (conferenceOf(w, by)?.name ?? 'AD') + ')'
  );
}
