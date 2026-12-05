// The basketball selection committee, run like football's. Twelve conferences sit on it each
// season (the strongest by preseason expectation), along with every conference whose commissioner
// files a ballot and every school whose athletic director is its conference representative.
// From the start of conference play each seat files a weekly top 25, and the ballots' points
// (25 for first, 1 for 25th) make the committee's published top 25 that week. On Selection Day
// each seat files a top 50, whose points reorder the computed board, and that order picks the
// at-large teams and seeds the field. CPU seats file the committee's computed order.
import type { Hoops, HPoll, HSportState } from './types';
export type { HBallot } from './types';
import type { Resume } from './rankings';
import { has } from './tree';
import { WEEK } from './schedule';

/** A weekly ballot ranks the top 25; the Selection Day ballot ranks the top 50, the bubble. */
export const BALLOT_SIZE = 25;
export const SELECTION_BALLOT_SIZE = 50;
export const COMMITTEE_SEATS = 12;
/** The Selection Day ballot's week: the conference tournaments. */
export const SELECTION_WEEK = WEEK.confTourney;
export const ballotSize = (wk: number) =>
  wk >= SELECTION_WEEK ? SELECTION_BALLOT_SIZE : BALLOT_SIZE;
/** Ballots filed for a week. */
export const filedFor = (s: HSportState, wk: number) =>
  (s.post.ballots ?? []).filter((b) => b.wk === wk);
/** The most a voter can move one of its own schools above the computed order. */
export const SELF_LIFT = 5;

/** The committee's own read, best first. */
export const computedOrder = (res: Map<string, Resume>) =>
  [...res.values()].sort((a, b) => b.score - a.score || (a.t < b.t ? -1 : 1)).map((x) => x.t);

/** Schools people run that have a tree node (football's twin counts through linked nodes). */
const holders = (
  s: HSportState,
  h: Hoops | undefined,
  human: (t: string) => boolean,
  key: string,
) => Object.keys(s.programs).filter((t) => human(t) && has(h, t, key));

/** Every voter this season: conference ids and school names. */
export function seats(s: HSportState, h: Hoops | undefined, human: (t: string) => boolean) {
  const strength = (id: string) => {
    const c = s.conferences.find((x) => x.id === id)!;
    return c.teams.reduce((n, t) => n + (s.prior?.[t] ?? 0), 0) / Math.max(1, c.teams.length);
  };
  const out = s.conferences
    .filter((c) => c.teams.length >= 4)
    .map((c) => c.id)
    .sort((a, b) => strength(b) - strength(a) || (a < b ? -1 : 1))
    .slice(0, COMMITTEE_SEATS);
  const add = (by: string | undefined) => by && !out.includes(by) && out.push(by);
  for (const b of s.post.ballots ?? []) add(b.by);
  for (const t of holders(s, h, human, 'h-conference-rep')) add(t);
  return out;
}

/** Each seat's ballot for a week: its own when filed, else the committee's computed order. */
/** A ballot being arranged: the seat's own, standing in for whatever it filed. */
export type Draft = { by: string; teams: string[] };
function ballotsFor(
  s: HSportState,
  h: Hoops | undefined,
  human: (t: string) => boolean,
  base: string[],
  wk: number,
  draft?: Draft,
) {
  const filed = filedFor(s, wk),
    size = ballotSize(wk);
  return seats(s, h, human).map((v) =>
    v === draft?.by
      ? draft.teams.slice(0, size)
      : (filed.find((x) => x.by === v)?.teams ?? cpuBallot(s, v, base, size)),
  );
}
/** A CPU ballot: the committee's computed order, with the seat's own members a place higher
 * (voters give their own the benefit of the doubt). */
function cpuBallot(s: HSportState, by: string, base: string[], size: number) {
  const own = new Set(s.conferences.find((c) => c.id === by)?.teams ?? [by]),
    list = base.slice(0, size + 1);
  for (const t of own) {
    const i = list.indexOf(t);
    if (i > 0 && !own.has(list[i - 1])) list.splice(i - 1, 0, ...list.splice(i, 1));
  }
  return list.slice(0, size);
}

/** Points each team has from every seat's ballot for a week. */
export function ballotPoints(
  s: HSportState,
  h: Hoops | undefined,
  human: (t: string) => boolean,
  base: string[],
  wk: number,
  draft?: Draft,
) {
  const out = new Map<string, number>(),
    size = ballotSize(wk);
  for (const b of ballotsFor(s, h, human, base, wk, draft))
    b.forEach((t, i) => out.set(t, (out.get(t) || 0) + size - i));
  return out;
}
/** The committee's order of `teams`: ballot points decide it, the computed order `base` breaks
 * ties. */
export function ranked(teams: string[], base: string[], points: Map<string, number>) {
  const at = new Map(base.map((t, i) => [t, i]));
  return [...teams].sort(
    (a, b) => (points.get(b) || 0) - (points.get(a) || 0) || at.get(a)! - at.get(b)!,
  );
}

/** The latest week anyone filed a ballot for. */
const latestWeek = (s: HSportState) => Math.max(0, ...(s.post.ballots ?? []).map((b) => b.wk));

/** The résumés with a week's ballots applied (the latest committee meeting by default): the
 * teams on any ballot keep their scores between them, handed out again in ballot-points order,
 * so the rankings, the field and the seeds follow the committee room. */
export function blend(
  s: HSportState,
  h: Hoops | undefined,
  human: (t: string) => boolean,
  res: Map<string, Resume>,
  wk = latestWeek(s),
) {
  if (!seats(s, h, human).length) return res;
  const base = computedOrder(res),
    points = ballotPoints(s, h, human, base, wk),
    board = [...new Set([...base.slice(0, ballotSize(wk)), ...points.keys()])].filter((t) =>
      res.has(t),
    ),
    scores = board.map((t) => res.get(t)!.score).sort((a, b) => b - a),
    order = ranked(board, base, points),
    out = new Map(res);
  order.forEach((t, i) => out.set(t, { ...res.get(t)!, score: scores[i] }));
  return out;
}

/** The committee's top 25 for a week, from the résumés and that week's ballots: points are the
 * ballot points, `first` the seats that ranked a team first. */
export function committeePoll(
  s: HSportState,
  h: Hoops | undefined,
  human: (t: string) => boolean,
  res: Map<string, Resume>,
  wk: number,
  label: string,
): HPoll {
  const base = computedOrder(res),
    order = computedOrder(blend(s, h, human, res, wk)).slice(0, BALLOT_SIZE),
    ballots = ballotsFor(s, h, human, base, wk),
    points = ballotPoints(s, h, human, base, wk);
  return {
    wk,
    label,
    teams: order.map((t) => ({
      t,
      pts: points.get(t) || 0,
      first: ballots.filter((b) => b[0] === t).length,
    })),
  };
}

/** Ballots open with conference play, one each week, and close on Selection Day. */
export const ballotOpen = (s: HSportState, wk: number | undefined) =>
  !s.post.field && wk !== undefined && wk >= WEEK.confStart && wk <= SELECTION_WEEK;

/** Checks a ballot against the computed order and returns the places it lifts the voter's own
 * schools, or throws why it can't be filed. */
export function checkBallot(teams: string[], base: string[], own: Set<string>, size: number) {
  const at = new Map(base.map((t, i) => [t, i]));
  if (teams.length !== size || new Set(teams).size !== size)
    throw Error(`Rank ${size} different teams.`);
  let lift = 0;
  teams.forEach((t, i) => {
    if (!at.has(t)) throw Error(t + ' doesn’t play Division I basketball.');
    const up = at.get(t)! - i;
    if (own.has(t) && up > SELF_LIFT)
      throw Error(
        t + ' can move at most ' + SELF_LIFT + ' places above the computed order on your ballot.',
      );
    if (own.has(t) && up > 0) lift += up;
  });
  return lift;
}
