// The rating rules both sports share. A player's ratings are the truth about him. The game
// reads them only through skills (a skill blends the ratings one moment of a game is about), and
// each position's job is the skills it asks for, so a position's overall is computed from the
// same skills the game reads and the two can't disagree. New players are drawn around a level,
// and a year's growth is spread across the ratings his job leans on.
import * as DM from './det-math';

/** A blend of ratings: [slot, share] pairs adding up to 1. */
export type Parts = [number, number][];
/**
 * A position's rating weights from its job: each skill the job asks for, by how much it counts,
 * spread over the ratings that skill blends. They add up to 1.
 */
export function jobWeights(
  count: number,
  skills: Record<string, Parts>,
  job: Record<string, number>,
): number[] {
  const out = new Array(count).fill(0);
  let total = 0;
  for (const [skill, share] of Object.entries(job)) {
    for (const [i, x] of skills[skill]) out[i] += share * x;
    total += share;
  }
  return out.map((x) => x / total);
}
/**
 * Where a typical player's ratings sit against his overall: the ones his job leans on at it,
 * the ones it never asks for `unused` below, and the rest in between by how much it uses them
 * (a rating carrying an even share of the job or more sits at it).
 */
export function jobShape(weights: number[], unused: number): number[] {
  return weights.map((w) => unused * Math.max(0, 1 - w * weights.length));
}

/** A standard normal draw (the same on every device). */
export function gauss(r: () => number) {
  let u = 0;
  while (!u) u = r();
  return Math.sqrt(-2 * DM.log(u)) * DM.cos(2 * Math.PI * r());
}
/** A position's weighted blend of ratings, unrounded. */
export function blend(weights: number[], ratings: number[]) {
  let s = 0;
  for (let i = 0; i < weights.length; i++) s += weights[i] * ratings[i];
  return s;
}
const bound = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
/** Slots in rounding order: the heaviest weight first, so the lightest absorbs the remainder. */
const order = new WeakMap<number[], number[]>();
function byWeight(weights: number[]) {
  let o = order.get(weights);
  if (!o) {
    o = weights
      .map((x, i) => [x, i] as const)
      .sort((a, b) => b[0] - a[0] || a[1] - b[1])
      .map(([, i]) => i);
    order.set(weights, o);
  }
  return o;
}
/**
 * Whole-number ratings, lo–hi, for these target values. Each counted rating rounds up or down,
 * heaviest weight first, whichever keeps the blend closest to the targets' blend, so the
 * overall they make is the targets' overall (less only what the bounds cut off). A rating the
 * overall doesn't count rounds on its own.
 */
export function wholeRatings(target: number[], weights: number[], lo: number, hi = 99) {
  const out = target.map((x) => bound(x, lo, hi));
  let error = 0;
  for (const i of byWeight(weights)) {
    const x = out[i],
      w = weights[i];
    if (!w) {
      out[i] = Math.round(x);
      continue;
    }
    const down = Math.floor(x),
      low = error + w * (down - x),
      high = low + w;
    if (Math.abs(low) <= Math.abs(high) || down + 1 > hi) {
      out[i] = down;
      error = low;
    } else {
      out[i] = down + 1;
      error = high;
    }
  }
  return out;
}
/**
 * Ratings for a new player: his raw profile (position shape, build and his own spread), moved
 * as a whole so its blend sits at `level`.
 */
export function place(raw: number[], weights: number[], level: number, lo: number, hi = 99) {
  const shift = level - blend(weights, raw);
  return wholeRatings(
    raw.map((x) => x + shift),
    weights,
    lo,
    hi,
  );
}
/** How much of a year's growth the position's own ratings take, against every other rating. */
const OWN_LEAN = 4;
/** Every rating improves a little with a year of practice and conditioning. */
const BASE_LEAN = 0.55;
/** A training focus pulls this much extra growth toward its rating. */
const FOCUS_LEAN = 2.5;
/** How far one player's growth in a rating can stray from the usual, either way. */
const SPREAD = 0.6;
/**
 * A year of growth, spread over his ratings. `emphasis` is what his role asks for (his position
 * weights, or a scheme's version of them); a training focus leans further toward one rating;
 * each rating also varies a little by player. The spread is scaled so his overall rises by
 * `gain`, as far as ratings below the top can take it. Ratings in `still` (one that grows on its
 * own, like a football player's speed) take none of it.
 */
export function growRatings(
  ratings: number[],
  weights: number[],
  emphasis: number[],
  gain: number,
  r: () => number,
  focus: number | undefined,
  lo: number,
  hi = 99,
  still: readonly number[] = [],
) {
  const lean = emphasis.map(
      (e, i) =>
        (BASE_LEAN + OWN_LEAN * e + (i === focus ? FOCUS_LEAN : 0)) * (1 + SPREAD * (r() - 0.5)),
    ),
    out = ratings.slice(),
    open = new Set(ratings.map((_, i) => i).filter((i) => ratings[i] < hi && !still.includes(i)));
  // a rating already at the top can't take more, so its share goes to the others: each pass
  // fills the ratings that reach the top and spreads the rest over those still open
  let left = gain;
  while (left > 1e-9 && open.size) {
    let room = 0;
    for (const i of open) room += weights[i] * lean[i];
    if (room <= 0) break;
    const scale = left / room,
      full = [...open].filter((i) => out[i] + scale * lean[i] >= hi);
    if (!full.length) {
      for (const i of open) out[i] += scale * lean[i];
      break;
    }
    for (const i of full) {
      left -= weights[i] * (hi - out[i]);
      out[i] = hi;
      open.delete(i);
    }
  }
  return wholeRatings(out, weights, lo, hi);
}
