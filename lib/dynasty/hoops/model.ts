// What a basketball player is, read the same way by the ratings sim (sim.ts) and the live engine
// (live/hoops-engine.ts): his body (height, weight, reach and the athletic ratings that move it,
// for live/body.ts) and his habits (how much of the offense he takes on, where his shots come
// from, how often he goes up for a dunk). Both engines read players only through this and their
// skills (skills.ts), so a player is the same man in a simulated game and a played one.
import type { BodyInputs } from '../live/hoops-body';
import type { HPlayer } from './types';
import * as T from './types';
import type { Skill } from './skills';
import * as DM from '../det-math';

/**
 * Wingspan over height: the college and pro average (about 1.05). Rosters list height and weight
 * only, so every player gets the average; his reach then follows his height.
 */
export const WINGSPAN = 1.05;

/**
 * His body for the live engine. Strength, speed and vertical are his ratings; the first step is
 * the explosive part of his speed and leap; agility (stops, cuts, turns) and lateral quickness
 * (slides, backpedals, flipping the hips) are his speed and his perimeter defense, the rating
 * that is about moving his feet; awareness is his court sense with his reads on defense.
 */
export function bodyInputs(p: Pick<HPlayer, 'ht' | 'wt' | 'r'>): BodyInputs {
  const r = p.r;
  return {
    height: p.ht,
    weight: p.wt,
    wingspan: p.ht * WINGSPAN,
    strength: r[T.R.STR],
    speed: r[T.R.SPD],
    firstStep: 0.6 * r[T.R.SPD] + 0.4 * r[T.R.VRT],
    agility: 0.6 * r[T.R.SPD] + 0.4 * r[T.R.PER],
    lateral: 0.6 * r[T.R.PER] + 0.4 * r[T.R.SPD],
    vertical: r[T.R.VRT],
    awareness: 0.7 * r[T.R.IQ] + 0.15 * r[T.R.PER] + 0.15 * r[T.R.INT],
    stamina: r[T.R.STA],
  };
}

/** How a player plays, from his skills: the same habits in both engines. */
export type Habits = {
  /** How much of the offense runs through him, against an average scorer (1). */
  scorer: number;
  /** His shots that are threes. */
  three: number;
  /** His twos that come at the rim (the rest are floaters, hooks and jumpers). */
  rim: number;
  /** His rim tries that are dunks. */
  dunk: number;
  /** Going to his back to the basket: how often a catch inside is a post-up. */
  post: number;
  /** Putting it on the floor: how often a catch on the perimeter is a drive. */
  drive: number;
};

/**
 * A player's habits. A shooter takes more threes and a finisher gets to the rim more, so getting
 * better at any shot never steers him toward worse ones; the best scorer takes the most shots. A
 * big who finishes and is strong posts up; a quick man with a handle drives.
 */
export function habits(k: Record<Skill, number>, p: Pick<HPlayer, 'ht' | 'r'>): Habits {
  const r = p.r;
  return {
    scorer: DM.exp((Math.max(k.three, k.mid, k.finish) - 60) / 14),
    three: Math.max(0.03, Math.min(0.85, 0.39 + (k.three - 60) / 70)),
    rim: Math.max(0.15, Math.min(0.92, 0.6 + (k.finish - 60) / 50)),
    dunk: Math.max(0.01, Math.min(0.6, 0.12 + (k.dunk - 60) / 60)),
    post: Math.max(
      0,
      Math.min(0.8, (r[T.R.PST] - 50) / 60 + (r[T.R.STR] - 55) / 120 + (p.ht - 79) / 30),
    ),
    drive: Math.max(
      0.05,
      Math.min(0.85, 0.3 + (k.keep - 60) / 80 + (k.speed - 60) / 80 + (k.finish - 60) / 120),
    ),
  };
}
