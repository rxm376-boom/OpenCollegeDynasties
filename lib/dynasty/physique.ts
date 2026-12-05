// Strength and nutrition: players fill out as they age, and a school's strength and nutrition
// facility (levels 0–3) adds to that program-wide in both sports: two more pounds of muscle a
// year for every level; height almost never changes, at most an inch for a young player once in
// his career. The extra muscle lifts the ratings that size helps, a little.
import { blend } from './rating-core';

/** Extra pounds of muscle a year for each facility level, on top of a player's natural gain. */
export const STRENGTH_GAIN = 2;
/** The facility's levels. */
export const STRENGTH_LEVELS = 3;
/** Chance a freshman or sophomore grows an inch this year, by facility level. */
export const heightChance = (level: number) => 0.06 + 0.03 * level;
/** A year's weight gain: what he'd add on his own, and the facility's share on top. */
export function weightGain(natural: number, level: number) {
  const extra = STRENGTH_GAIN * level;
  return { gain: Math.max(0, natural) + extra, extra };
}
/** The most a football player at each position grows to; anyone already heavier keeps his weight. */
export const FOOTBALL_MAX_WEIGHT: Record<string, number> = {
  QB: 245,
  RB: 235,
  WR: 225,
  TE: 270,
  OL: 345,
  DL: 320,
  LB: 255,
  CB: 205,
  S: 220,
  K: 220,
  P: 230,
};
/** Football positions whose ratings the facility's extra muscle lifts. */
export const FOOTBALL_SIZE_POSITIONS = new Set(['OL', 'DL', 'LB', 'TE', 'RB']);
/** Rating points for each pound of the facility's extra muscle. */
export const SIZE_LIFT = 0.25;
/**
 * The facility's extra muscle, in both sports: each strength rating rises by SIZE_LIFT a pound,
 * in whole points, as far as his ceiling allows (his overall stays at or under `ceiling`).
 */
export function addMuscle(
  ratings: number[],
  weights: number[],
  muscle: number[],
  added: number,
  ceiling: number,
  lo: number,
) {
  const share = muscle.reduce((n, i) => n + weights[i], 0),
    room = ceiling - blend(weights, ratings),
    lift = Math.max(
      0,
      Math.min(Math.round(added * SIZE_LIFT), share ? Math.floor(room / share) : Infinity),
    );
  return ratings.map((x, i) => (muscle.includes(i) ? Math.max(lo, Math.min(99, x + lift)) : x));
}

/** Basketball: playing weight for a height, and the most a player that tall fills out to. */
export const hoopsBaseWeight = (ht: number) => Math.max(160, 195 + (ht - 76) * 7);
/** A generated playing weight stays in a believable range. */
export const hoopsWeightRange = (wt: number) => Math.round(Math.min(330, Math.max(150, wt)));
export const hoopsMaxWeight = (ht: number) => hoopsBaseWeight(ht) + 30;
/** Pounds a basketball player adds on his own going into each year (So, Jr, Sr, Gr). */
export const HOOPS_NATURAL_GAIN = [6, 4, 3, 2, 1];
