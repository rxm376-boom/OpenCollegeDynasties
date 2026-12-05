// How media poll voters rank teams, in every sport. Each voter's rating of a team is its whole
// resume: its record read against who it played (strength of record), with how well it played
// (its margin-capped rating) behind that, and the preseason expectation blended in until the
// team's own games outweigh it. Nothing moves a team a set number of places. A loss costs what
// that result says about the season: little to a strong opponent on its floor, much to a weak
// one at home, and less the more games a team has already won, so one loss on a good resume is
// never a free fall. A team whose record turns bad has a resume that no longer ranks, so it
// leaves the poll however high it started. Last week's ballot isn't carried: the rating already
// holds every game, so a team only moves when its resume or the teams around it change.
// Head-to-head orders teams the resume puts side by side.

import * as DM from './det-math';

/** A team's games over a stretch, and whether it won its latest game against each opponent. */
export type PollWeek = {
  won: number;
  lost: number;
  beat: string[];
  lostTo: string[];
  last: Record<string, boolean>;
};

/** One game from a team's side: the opponent's rating, the site edge in the team's favour (home
 * positive) and the result. Ratings are points better than an average team. */
export type ResumeGame = { opp: number; edge: number; won: boolean };

/**
 * Strength of record: for each game, the result minus the chance a team good enough to rank high
 * (rating `bar`) would have had of winning it, summed. Beating a strong team earns a lot and
 * beating a weak one little; losing to a strong team costs little and losing to a weak one a lot.
 * `scale` turns a rating gap into a win chance (points for about a 73% favourite).
 */
export function strengthOfRecord(games: ResumeGame[], bar: number, scale: number) {
  let sum = 0;
  for (const g of games) sum += (g.won ? 1 : 0) - 1 / (1 + DM.exp(-(bar + g.edge - g.opp) / scale));
  return sum;
}

/** Rating points each unit of strength of record is worth. */
const RECORD_WEIGHT = 10;
/** How hard a share of losses weighs (see `resumeRating`). */
const LOSS_SHARE = 8;
/** The standard a ranked team is held to: the rating of the team at this place. */
const BAR_PLACE = 10;

/**
 * A team's resume on one scale in every sport, in rating points:
 * - how good it has shown it is: its margin-capped rating, which starts from the preseason view
 *   and moves off it as games come in;
 * - what it has done: strength of record, counted in full once the team's games outweigh the
 *   preseason view (`priorGames`), so one early result can't undo what voters expected while a
 *   season's worth of results decides where a team ends up;
 * - its share of losses, which grows with each loss and shrinks with each win: one loss among
 *   many wins costs almost nothing, while a losing record weighs heavily from the first weeks on.
 *   This is what keeps a team with more losses than wins out of the poll, however strong its
 *   schedule or its preseason view.
 */
export function resumeRating(
  rating: number,
  sor: number,
  games: number,
  priorGames: number,
  losses: number,
) {
  const evidence = games / (games + priorGames),
    share = losses / Math.max(1, games);
  return rating + RECORD_WEIGHT * sor * evidence - LOSS_SHARE * losses * share * share;
}

/** The rating of the team at BAR_PLACE: what a team good enough to rank high would do. */
export function barOf(ratings: number[]) {
  const sorted = [...ratings].sort((a, b) => b - a);
  return sorted[Math.min(BAR_PLACE, sorted.length) - 1] ?? 0;
}

/** Voters' order: best resume score first, then head-to-head among teams side by side. */
export function voterOrder(scores: Map<string, number>, season: Map<string, PollWeek>) {
  const order = [...scores.keys()].sort(
    (a, b) => scores.get(b)! - scores.get(a)! || DM.byText(a, b),
  );
  return new Map(headToHead(order, season).map((t, i) => [t, i]));
}

/**
 * Voters move a team ahead of a team it beat this season unless that team has a better record.
 * When the two split their games, the latest meeting (a title game after a regular-season loss)
 * is the one that counts.
 * Results are read the way tiebreakers read them: teams caught in a loop of such wins (A over B
 * over C over A) cancel each other out and keep their order from the rest of the resume. A team
 * passes the teams it beat that sit right ahead of it, one at a time; it doesn't jump teams it
 * never beat, so a team that keeps winning is only ever passed by a team that beat it. Among teams
 * no result orders, the resume order stands.
 */
export function headToHead(order: string[], season: Map<string, PollWeek>) {
  const at = new Map(order.map((t, i) => [t, i])),
    losses = (t: string) => season.get(t)?.lost ?? 0,
    beat = (a: string, b: string) => season.get(a)?.beat.filter((o) => o === b).length ?? 0,
    owns = (a: string, b: string) =>
      beat(a, b) > beat(b, a) || (beat(a, b) === beat(b, a) && season.get(a)?.last[b] === true),
    // a -> b: a has to sit ahead of b
    ahead = new Map(
      order.map((a) => [
        a,
        [...new Set(season.get(a)?.beat ?? [])].filter(
          (b) => at.has(b) && b !== a && owns(a, b) && losses(a) <= losses(b),
        ),
      ]),
    );
  // loops of wins: strongly connected groups (Tarjan)
  const group = new Map<string, number>(),
    index = new Map<string, number>(),
    low = new Map<string, number>(),
    stack: string[] = [],
    onStack = new Set<string>();
  let next = 0,
    groups = 0;
  const visit = (t: string) => {
    index.set(t, next);
    low.set(t, next++);
    stack.push(t);
    onStack.add(t);
    for (const u of ahead.get(t)!) {
      if (!index.has(u)) {
        visit(u);
        low.set(t, Math.min(low.get(t)!, low.get(u)!));
      } else if (onStack.has(u)) low.set(t, Math.min(low.get(t)!, index.get(u)!));
    }
    if (low.get(t) === index.get(t)) {
      let u: string;
      do {
        u = stack.pop()!;
        onStack.delete(u);
        group.set(u, groups);
      } while (u !== t);
      groups++;
    }
  };
  for (const t of order) if (!index.has(t)) visit(t);
  // Each team moves up past the teams right ahead of it that it beat, one at a time, and stops at
  // the first one it didn't beat: a team is only ever passed by a team that beat it, never by one
  // that jumps a run of teams that kept winning. Results inside a loop cancel out.
  const out: string[] = [];
  for (const t of order) {
    let k = out.length;
    while (k > 0 && group.get(out[k - 1]) !== group.get(t) && ahead.get(t)!.includes(out[k - 1]))
      k--;
    out.splice(k, 0, t);
  }
  return out;
}
/** Games since the last poll, from finished games in the order played, as [home, away, winner]. */
export function weekOf(played: [string, string, string][]) {
  const out = new Map<string, PollWeek>();
  const row = (t: string) =>
    out.get(t) ?? out.set(t, { won: 0, lost: 0, beat: [], lostTo: [], last: {} }).get(t)!;
  for (const [h, a, w] of played) {
    const loser = w === h ? a : h,
      win = row(w),
      lose = row(loser);
    win.won++;
    win.beat.push(loser);
    win.last[loser] = true;
    lose.lost++;
    lose.lostTo.push(w);
    lose.last[w] = false;
  }
  return out;
}

/**
 * Once a postseason bracket is under way, voters rank its field by how far each team got, as they
 * crown the champion, in both sports: a team still alive is never behind one already out, and a
 * team out in a later round is ahead of one out earlier. The field keeps the places it holds in
 * the resume order and only trades them among itself; every other team keeps its place.
 * `out` is each eliminated team's round of elimination.
 */
export function bracketOrder(
  place: Map<string, number>,
  field: string[],
  out: Map<string, number>,
) {
  if (!out.size) return place;
  const teams = field.filter((t) => place.has(t)),
    reach = (t: string) => out.get(t) ?? Infinity,
    slots = teams.map((t) => place.get(t)!).sort((a, b) => a - b),
    order = [...teams].sort((a, b) => reach(b) - reach(a) || place.get(a)! - place.get(b)!),
    next = new Map(place);
  order.forEach((t, i) => next.set(t, slots[i]));
  return next;
}

/**
 * Ballot scores from voters' places (0 is first): higher is better, spaced so voters' own noise
 * swaps neighbours on single ballots but rarely in the total.
 */
export const placeScores = (place: Map<string, number>) =>
  new Map([...place].map(([t, p]) => [t, 200 - p * 4]));
