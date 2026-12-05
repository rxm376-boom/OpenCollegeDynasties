import { generateBasketballStyles } from './player-styles';
// Basketball players: ratings, overall, generation from a team's level, and development.
// Ratings are on one 0–99 scale; the game constants (sim.ts) turn rating gaps into scoring margins.
import type { HPlayer, HSport, Pos, DevTrait } from './types';
import * as T from './types';
import { hoopsName } from './names';
import * as RC from '../rating-core';
import * as PHY from '../physique';
import { POS_WEIGHTS, POS_SHAPE, skillOf } from './skills';

export { POS_WEIGHTS };

const { R } = T;
/** A position's ratings that count toward its overall, most important first. */
export function keyRatings(pos: Pos) {
  return POS_WEIGHTS[pos]
    .map((x, i) => [x, i] as const)
    .filter(([x]) => x > 0)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .map(([, i]) => i);
}

/** A player's overall: his position's blend of his ratings. */
export const overall = (pos: Pos, r: number[]) => Math.round(RC.blend(POS_WEIGHTS[pos], r));
const gauss = RC.gauss;
export { gauss };

/** Where a position's speed sits against his overall: the guards quickest, the bigs slowest. */
const SPEED_SHAPE: Record<Pos, number> = { PG: 8, SG: 5, SF: 1, PF: -5, C: -9 };
/** Speed follows a man's overall only part of the way: a better player is quicker, but an elite
 *  center is still a center. Each point of level above or below the average starter's moves it
 *  this much. */
const SPEED_TRACK = 0.5,
  STARTER_LEVEL = 83;
/** Speed is mostly what a man has at eighteen: a year of college adds none to two points of it
 *  (a third with a training focus on it). */
export const SPEED_GROWTH = 1;

/** Ratings for a player of a position whose overall should land near `level`. */
export function ratingsFor(pos: Pos, level: number, r: () => number) {
  const shape = POS_SHAPE[pos],
    flair = gauss(r) * 3;
  return RC.place(
    shape.map(
      (s, i) =>
        (i === R.SPD
          ? STARTER_LEVEL + SPEED_TRACK * (level - STARTER_LEVEL) + SPEED_SHAPE[pos]
          : level + s) +
        gauss(r) * 6 +
        (i === R.THR ? flair * 2 : 0),
    ),
    POS_WEIGHTS[pos],
    level,
    25,
  );
}

export type HeightTable = Record<'G' | 'F' | 'C', [number, number]>;
const group = (pos: Pos) => (pos === 'PG' || pos === 'SG' ? 'G' : pos === 'C' ? 'C' : 'F');
export function heightFor(pos: Pos, heights: HeightTable, r: () => number) {
  const [m, sd] = heights[group(pos)],
    shift = pos === 'PG' ? -1.6 : pos === 'SG' ? 1 : pos === 'SF' ? -0.9 : pos === 'PF' ? 0.9 : 0;
  return Math.round(m + shift + gauss(r) * sd * 0.8);
}
export const heightLabel = (inches: number) => Math.floor(inches / 12) + "'" + (inches % 12) + '"';

const DEV: DevTrait[] = ['normal', 'impact', 'star', 'elite'];
export function devTrait(r: () => number, pot: number): DevTrait {
  const x = r() + (pot - 87) / 100;
  return x > 1.05 ? DEV[3] : x > 0.9 ? DEV[2] : x > 0.65 ? DEV[1] : DEV[0];
}
/** Potential: how far a player can still grow, by his class. Upperclassmen keep the room
 * recruits still have at that class, so starting rosters look like the ones recruiting builds. */
export function potentialFor(ovr: number, year: number, r: () => number) {
  const room = [16, 12, 10, 8, 6][Math.min(4, year)];
  return Math.min(99, Math.round(ovr + room * (0.5 + r()) + gauss(r) * 2));
}

export type Origin = {
  states: [string, number][];
  intl: number;
  countries: [string, number][];
};
function weighted<T>(pool: [T, number][], r: () => number) {
  const total = pool.reduce((n, [, w]) => n + w, 0);
  let x = r() * total;
  for (const [v, w] of pool) if ((x -= w) < 0) return v;
  return pool[pool.length - 1][0];
}
export { weighted };

/** A new player for a school roster. */
export function makePlayer(input: {
  id: string;
  school: string;
  sport: HSport;
  pos: Pos;
  year: number;
  level: number;
  heights: HeightTable;
  origin: Origin;
  home?: string;
  r: () => number;
}): HPlayer {
  const { r, pos } = input,
    ht = heightFor(pos, input.heights, r),
    intl = r() < input.origin.intl ? weighted(input.origin.countries, r) : undefined,
    state = intl ? '' : input.home && r() < 0.35 ? input.home : weighted(input.origin.states, r),
    ratings = ratingsFor(pos, input.level, r),
    ovr = overall(pos, ratings),
    pot = potentialFor(ovr, input.year, r),
    stars = starsForLevel(input.level - input.year * 4);
  return {
    id: input.id,
    styles: generateBasketballStyles(input.id, ratings),
    name: hoopsName(r, intl),
    school: input.school,
    pos,
    year: input.year,
    ht,
    wt: PHY.hoopsWeightRange(PHY.hoopsBaseWeight(ht) + input.year * 3 + gauss(r) * 8),
    r: ratings,
    pot,
    ovr,
    state,
    ...(intl ? { intl } : {}),
    stars,
    sal: 0,
    end: 0,
    dev: devTrait(r, pot),
    st: new Array(T.LINE_LENGTH).fill(0),
  };
}
/** Rough recruiting stars a player of this level would have had. */
export const starsForLevel = (level: number) =>
  level >= 90 ? 5 : level >= 81 ? 4 : level >= 69 ? 3 : 2;

/** Average overall of the players who develop in a new world's first offseason. */
export const HOOPS_ABILITY_ANCHOR = 76;
/** Whether a player grows this offseason: incoming freshmen wait until they have played. */
export const developsNow = (p: HPlayer) => !(p.year === 0 && !p.st[T.GP] && !p.car && !p.rs);
/**
 * The offseason's league-wide growth scale, like football's: when the players who develop average
 * above the starting level, everyone grows a little less (a little more below it), so the sport
 * does not inflate across a long dynasty.
 */
export function hoopsPull(players: HPlayer[]) {
  let n = 0,
    sum = 0;
  for (const p of players)
    if (developsNow(p)) {
      n++;
      sum += p.ovr;
    }
  return n ? Math.max(0.55, Math.min(1.05, 1 - (sum / n - HOOPS_ABILITY_ANCHOR) * 0.12)) : 1;
}
/** One offseason of growth. The first three class transitions share a baseline. Development
 * traits, coaching and remaining potential determine the actual gain. */
export function develop(p: HPlayer, coachDev: number, r: () => number, pull = 1) {
  const base = p.year <= 3 ? 3.6 : 1.5,
    trait = { normal: 0, impact: 0.6, star: 1.2, elite: 1.9 }[p.dev],
    weights = POS_WEIGHTS[p.pos],
    // his ceiling caps his overall: growth fills what is left under it
    gap = Math.max(0, p.pot - RC.blend(weights, p.r)),
    raw = base + trait + (coachDev - 70) / 25 + gauss(r) * 1.4,
    // players only grow: a bad year means little or no gain, never a loss
    gain = Math.max(0, Math.min(gap, raw * pull));
  const before = p.ovr,
    // his speed on its own: none to two points a year, a third with a training focus on it (the
    // same rule as football's), out of the year's growth
    faster = Math.min(
      99 - p.r[R.SPD],
      Math.round(r() * 2 * SPEED_GROWTH) + (p.focus === R.SPD ? SPEED_GROWTH : 0),
    );
  p.r = p.r.slice();
  p.r[R.SPD] += faster;
  const rest = Math.max(0, gain - weights[R.SPD] * faster),
    speed = p.r[R.SPD];
  if (rest > 0) {
    // growth leans toward the skills the position uses and, with a training focus, mostly
    // toward that one rating (the same rule as football's); the whole-point rounding after it
    // never moves his speed
    p.r = RC.growRatings(p.r, weights, weights, rest, r, p.focus, 25, 99, [R.SPD]);
    p.r[R.SPD] = speed;
  }
  p.ovr = overall(p.pos, p.r);
  return p.ovr - before;
}

/** Minutes a coach gives a rotation, best player first, out of 200 a game. */
export const MINUTE_SHARES = [33, 31, 29, 27, 25, 20, 16, 11, 6, 2];
const SLOTS: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];
/** Starters (one per position where possible) and the bench order, best first. */
export function rotation(players: HPlayer[], order?: string[]) {
  const able = players.filter((p) => !p.red);
  if (order?.length) {
    const byId = new Map(able.map((p) => [p.id, p])),
      chosen = order.map((id) => byId.get(id)).filter((p): p is HPlayer => !!p);
    const rest = able.filter((p) => !chosen.includes(p)).sort((a, b) => b.ovr - a.ovr);
    return [...chosen, ...rest];
  }
  const pool = [...able].sort((a, b) => b.ovr - a.ovr),
    starters: HPlayer[] = [];
  for (const pos of SLOTS) {
    const best = pool.find((p) => p.pos === pos && !starters.includes(p));
    if (best && best.ovr >= (pool[4]?.ovr ?? 0) - 6) starters.push(best);
  }
  for (const p of pool) if (starters.length < 5 && !starters.includes(p)) starters.push(p);
  return [...starters, ...pool.filter((p) => !starters.includes(p))];
}
/** Most minutes a coach plays anyone over a 40-minute night. */
const MOST_MINUTES = 38;
/**
 * Minutes each player in a rotation gets per 40, ordered like the rotation. The rotation spot
 * sets the share; stamina stretches or shrinks it, but never past the minutes of the player
 * ahead of him, so stamina never puts a lower-rated player ahead of a better one.
 */
export function minutesFor(list: HPlayer[]) {
  const starters = list.slice(0, 5).sort((a, b) => b.ovr - a.ovr),
    bench = list.slice(5).sort((a, b) => b.ovr - a.ovr),
    ordered = [...starters, ...bench],
    shares = ordered.map(
      (p, i) =>
        (MINUTE_SHARES[i] ?? 0) *
        Math.max(0.8, Math.min(1.2, 1 + (skillOf(p.r, 'stamina') - 65) / 120)),
    );
  // Each player plays his share, never more than the player ahead of him, and no one more than
  // `most` (a short bench plays everyone more). Scaled by k, a player's minutes are
  // min(most, k × the smallest share down to his), so the k that fills 200 minutes is found by
  // how many players sit at the most.
  const most = Math.max(MOST_MINUTES, 200 / Math.max(1, ordered.length)),
    floor: number[] = [];
  shares.forEach((x, i) => floor.push(i ? Math.min(floor[i - 1], x) : x));
  let k = 0;
  for (let top = 0; top <= floor.length; top++) {
    const rest = floor.slice(top).reduce((a, b) => a + b, 0);
    k = rest ? (200 - top * most) / rest : Infinity;
    if ((top === floor.length || k * floor[top] <= most) && (!top || k * floor[top - 1] >= most))
      break;
  }
  const mins = floor.map((x) => Math.min(most, k * x));
  return ordered.map((p, i) => ({ p, min: mins[i], starter: i < 5 }));
}

/** The editable 40-minute rotation, in lineup order. Return only eligible players. If players
 * leave or redshirt, assign their vacated minutes to the current roster using the coach's shares. */
export function rotationMinutes(
  players: HPlayer[],
  order?: string[],
  targets?: Record<string, number>,
) {
  const list = rotation(players, order);
  const auto = new Map(minutesFor(list.slice(0, 10)).map(({ p, min }) => [p.id, min]));
  const rows = list.map((p, i) => {
    const preferred = auto.get(p.id) ?? 0;
    const saved = targets?.[p.id];
    const min = targets ? (Number.isInteger(saved) ? Number(saved) : 0) : Math.floor(preferred);
    return { p, starter: i < 5, min: Math.max(i < 5 ? 1 : 0, Math.min(40, min)) };
  });
  const total = Math.min(200, rows.length * 40);
  let remaining = total - rows.reduce((sum, row) => sum + row.min, 0);
  // For a normal saved plan the targets already add to 200. For automatic plans the first
  // pass awards the leftover whole minutes by largest remainder.
  while (remaining) {
    const step = Math.sign(remaining);
    let best = -1,
      priority = -Infinity;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (step > 0 ? row.min >= 40 : row.min <= Number(row.starter)) continue;
      const need = step * ((auto.get(row.p.id) ?? 0) - row.min);
      if (need > priority) {
        best = i;
        priority = need;
      }
    }
    if (best < 0) break;
    rows[best].min += step;
    remaining -= step;
  }
  return rows;
}

/** Keep the historical coach simulation for saves without a custom minute plan. */
export function gameRotation(
  players: HPlayer[],
  order?: string[],
  targets?: Record<string, number>,
) {
  return targets
    ? rotationMinutes(players, order, targets)
    : minutesFor(rotation(players, order).slice(0, 10));
}

/** A team's level: its rotation's overalls, weighted by minutes. */
export function teamLevel(players: HPlayer[], order?: string[], targets?: Record<string, number>) {
  return gameRotation(players, order, targets).reduce((n, x) => n + x.p.ovr * x.min, 0) / 200;
}
