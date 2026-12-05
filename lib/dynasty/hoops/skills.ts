// Basketball skills: what each event of a game asks of a player, as the blend of ratings it is
// about. The game reads players only through these, and each position's job is the skills it
// asks for, so a position's overall is computed from the same skills the game reads.
import type { Pos } from './types';
import * as T from './types';
import * as RC from '../rating-core';

type Key = keyof typeof T.R;
type Row = Partial<Record<Key, number>>;
const KEYS = Object.keys(T.R) as Key[];
const parts = (row: Row): RC.Parts =>
  KEYS.flatMap((k) => (row[k] ? [[T.R[k], row[k]]] : [])) as RC.Parts;

const SKILL_ROWS = {
  three: { THR: 1 },
  mid: { MID: 1 },
  /** Finishing at the rim: close shots, post moves and the dunk. */
  finish: { INS: 0.5, PST: 0.25, DNK: 0.25 },
  dunk: { DNK: 0.6, VRT: 0.4 },
  /** Contesting a jumper. */
  contest: { PER: 0.75, SPD: 0.15, VRT: 0.1 },
  /** Protecting the rim. */
  rimD: { INT: 0.6, BLK: 0.25, VRT: 0.15 },
  /** Keeping the ball: the handle, the decision and the pass out of trouble. */
  keep: { HAN: 0.55, IQ: 0.25, PAS: 0.2 },
  /** Taking it away. */
  take: { STL: 0.5, PER: 0.3, SPD: 0.2 },
  /** Drawing fouls: strength and the drive. */
  draw: { STR: 0.4, INS: 0.3, SPD: 0.3 },
  /** Defending without fouling. */
  disc: { IQ: 0.6, PER: 0.2, INT: 0.2 },
  oreb: { ORB: 0.7, STR: 0.15, VRT: 0.15 },
  dreb: { DRB: 0.7, STR: 0.15, VRT: 0.15 },
  pass: { PAS: 0.75, IQ: 0.25 },
  ft: { FT: 1 },
  block: { BLK: 0.8, VRT: 0.2 },
  steal: { STL: 1 },
  /** Playing heavy minutes without tiring. */
  stamina: { STA: 1 },
  /** Foot speed on the floor: how fast he gets up the court and gets there (the live game). */
  speed: { SPD: 1 },
  /** Moving with the ball: how much of his speed and first step the dribble leaves him (the
   *  live game). */
  handle: { HAN: 1 },
  /** How high he gets off the floor (the live game). */
  leap: { VRT: 1 },
  /** Setting a screen that holds: his strength and when to set it (the live game). */
  screen: { STR: 0.7, IQ: 0.3 },
  /** Reading the floor: how soon he sees the help, the rotation and the open man (the live
   *  game). */
  iq: { IQ: 1 },
} satisfies Record<string, Row>;
export type Skill = keyof typeof SKILL_ROWS;
export const SKILLS = Object.fromEntries(
  Object.entries(SKILL_ROWS).map(([k, row]) => [k, parts(row)]),
) as Record<Skill, RC.Parts>;
export const SKILL_KEYS = Object.keys(SKILLS) as Skill[];
/** A player's skill from his ratings. */
export const skillOf = (r: number[], s: Skill) => SKILLS[s].reduce((n, [i, x]) => n + r[i] * x, 0);

/** Each position's job: the skills it asks for and how much each counts. */
const JOBS: Record<Pos, Partial<Record<Skill, number>>> = {
  PG: {
    keep: 0.18,
    pass: 0.16,
    three: 0.14,
    contest: 0.12,
    mid: 0.08,
    finish: 0.08,
    take: 0.08,
    disc: 0.06,
    ft: 0.04,
    stamina: 0.04,
    dreb: 0.02,
  },
  SG: {
    three: 0.2,
    contest: 0.14,
    mid: 0.1,
    finish: 0.1,
    keep: 0.1,
    pass: 0.08,
    take: 0.08,
    disc: 0.05,
    ft: 0.05,
    dreb: 0.04,
    stamina: 0.04,
    dunk: 0.02,
  },
  SF: {
    three: 0.14,
    contest: 0.13,
    finish: 0.12,
    mid: 0.09,
    dreb: 0.07,
    keep: 0.06,
    pass: 0.06,
    take: 0.05,
    rimD: 0.05,
    dunk: 0.04,
    draw: 0.04,
    disc: 0.04,
    ft: 0.04,
    stamina: 0.04,
    oreb: 0.03,
  },
  PF: {
    finish: 0.16,
    rimD: 0.13,
    dreb: 0.12,
    oreb: 0.08,
    mid: 0.06,
    three: 0.06,
    contest: 0.06,
    draw: 0.06,
    dunk: 0.05,
    block: 0.05,
    pass: 0.04,
    disc: 0.04,
    keep: 0.03,
    ft: 0.03,
    stamina: 0.03,
  },
  C: {
    finish: 0.18,
    rimD: 0.16,
    dreb: 0.13,
    oreb: 0.1,
    block: 0.08,
    draw: 0.07,
    dunk: 0.06,
    pass: 0.04,
    disc: 0.04,
    contest: 0.03,
    ft: 0.03,
    mid: 0.02,
    three: 0.02,
    keep: 0.02,
    stamina: 0.02,
  },
};
/** How much each rating counts toward a position's overall: its job's skills, spread over the
 * ratings they blend. Each row adds up to 1. */
export const POS_WEIGHTS = Object.fromEntries(
  T.POSITIONS.map((pos) => [pos, RC.jobWeights(T.RATING_COUNT, SKILLS, JOBS[pos])]),
) as Record<Pos, number[]>;
/** Ratings a position's job never asks for sit this far below his overall. */
const UNUSED = -30;
/** Where a typical player of each position sits on each rating, against his overall. */
export const POS_SHAPE = Object.fromEntries(
  T.POSITIONS.map((pos) => [pos, RC.jobShape(POS_WEIGHTS[pos], UNUSED)]),
) as Record<Pos, number[]>;
/**
 * How much of the time each position has the ball outside its own shots: its job's share of
 * keeping the ball, against the five positions' average.
 */
export const HANDLE_ROLE: number[] = roleOf('keep');
/** How much each position sets up teammates' shots: its job's share of passing, against the five
 *  positions' average. */
export const PASS_ROLE: number[] = roleOf('pass');
/** Each position's job share of a skill, against the five positions' average. */
function roleOf(skill: Skill) {
  const share = T.POSITIONS.map((pos) => JOBS[pos][skill] ?? 0),
    mean = share.reduce((a, b) => a + b, 0) / share.length;
  return share.map((x) => x / mean);
}
