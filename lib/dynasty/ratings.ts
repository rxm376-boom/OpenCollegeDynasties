// Football player ratings. Every player carries the same full set of ratings: physical ones
// (speed, strength), mental ones (awareness, play recognition) and skills (accuracy, route
// running, pass rush). The ratings are the truth about a player: they are stored, they grow and
// the editor sets them. The game reads them only through the skills below (a deep ball reads
// deep accuracy, a corner staying with a receiver reads his man or zone coverage), each
// position's job is the skills it asks for, and his overall (`ability`) is that job's blend of
// his ratings, so the overall counts exactly what the game reads. It is never set on its own.
import type { Player } from './engine';
import { seeded } from './engine';
import * as RC from './rating-core';

export const FOOTBALL_RATINGS = [
  ['SPD', 'Speed'],
  ['ACC', 'Acceleration'],
  ['AGI', 'Agility'],
  ['STR', 'Strength'],
  ['AWR', 'Awareness'],
  ['JMP', 'Jumping'],
  ['THP', 'Throw Power'],
  ['SAC', 'Short Accuracy'],
  ['MAC', 'Medium Accuracy'],
  ['DAC', 'Deep Accuracy'],
  ['TOR', 'Throw on the Run'],
  ['BSC', 'Ball Security'],
  ['VIS', 'Vision'],
  ['ELU', 'Elusiveness'],
  ['BTK', 'Break Tackle'],
  ['CTH', 'Catching'],
  ['RTE', 'Route Running'],
  ['CIT', 'Catch in Traffic'],
  ['RBK', 'Run Block'],
  ['PBK', 'Pass Block'],
  ['PRS', 'Pass Rush'],
  ['BSH', 'Block Shedding'],
  ['TAK', 'Tackling'],
  ['PUR', 'Pursuit'],
  ['PRC', 'Play Recognition'],
  ['MCV', 'Man Coverage'],
  ['ZCV', 'Zone Coverage'],
  ['KPW', 'Kick Power'],
  ['KAC', 'Kick Accuracy'],
  ['STA', 'Stamina'],
] as const;
export type RatingKey = (typeof FOOTBALL_RATINGS)[number][0];
export const RATING_COUNT = FOOTBALL_RATINGS.length;
export const RATING_LABELS: string[] = FOOTBALL_RATINGS.map((r) => r[1]);
/** Each rating's slot, by key: R.SPD, R.DAC and so on. */
export const R = Object.fromEntries(FOOTBALL_RATINGS.map(([k], i) => [k, i])) as Record<
  RatingKey,
  number
>;

type Row = Partial<Record<RatingKey, number>>;
const parts = (row: Row): RC.Parts =>
  FOOTBALL_RATINGS.flatMap(([k], i) => (row[k] ? [[i, row[k]] as [number, number]] : []));
const FOOTBALL_POSITIONS = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'];

/**
 * What each moment of a game asks of a player, as the blend of ratings it is about. The game
 * reads players only through these, and each position's overall is built from the ones its job
 * asks for.
 */
const SKILL_ROWS = {
  shortAccuracy: { SAC: 1 },
  mediumAccuracy: { MAC: 1 },
  deepAccuracy: { DAC: 1 },
  armStrength: { THP: 1 },
  /** Reading the defense: disguises, the open man, getting rid of it before the sack. */
  reading: { AWR: 1 },
  /** Getting out of a collapsing pocket and throwing on the move. */
  escape: { TOR: 0.4, AGI: 0.3, SPD: 0.3 },
  /** Getting going and changing direction in space. */
  burst: { SPD: 0.4, ACC: 0.3, AGI: 0.15, ELU: 0.15 },
  speed: { SPD: 1 },
  /** Finding the hole and making the first man miss. */
  vision: { VIS: 0.6, ELU: 0.4 },
  /** Running through contact. */
  power: { BTK: 0.7, STR: 0.3 },
  ballSecurity: { BSC: 1 },
  /** Getting open: the route, the break and finding the soft spot. */
  routes: { RTE: 0.7, AGI: 0.1, ACC: 0.1, AWR: 0.1 },
  hands: { CTH: 1 },
  /** Catching in a tight window: hands in traffic and going up for the ball. */
  contested: { CIT: 0.7, JMP: 0.3 },
  /** Run blocking: the push and the angles. */
  runBlock: { RBK: 0.6, STR: 0.2, AWR: 0.1, AGI: 0.05, ACC: 0.05 },
  /** Pass protection: holding up, reading the rush, anchoring and sliding with it. */
  passBlock: { PBK: 0.6, AWR: 0.2, STR: 0.1, AGI: 0.05, ACC: 0.05 },
  passRush: { PRS: 0.65, ACC: 0.25, STR: 0.1 },
  /** Stopping the run at the point of attack: shedding the block, reading the play, the fit. */
  runStop: { BSH: 0.35, PRC: 0.2, AWR: 0.1, PUR: 0.15, STR: 0.15, ACC: 0.05 },
  /** Finishing a play: wrapping up, the angle and the speed to get there. */
  tackle: { TAK: 0.5, PUR: 0.35, SPD: 0.15 },
  /** Running the ball carrier down from the second level. */
  pursuit: { PUR: 0.7, SPD: 0.3 },
  manCoverage: { MCV: 0.55, SPD: 0.25, AGI: 0.1, ACC: 0.1 },
  zoneCoverage: { ZCV: 0.6, PRC: 0.2, AWR: 0.1, SPD: 0.1 },
  /** Turning a defended pass into an interception: hands and reading the throw. */
  ballSkills: { CTH: 0.5, PRC: 0.3, JMP: 0.2 },
  kickPower: { KPW: 1 },
  kickAccuracy: { KAC: 1 },
  /** Lasting through a drive: how fast energy drains with effort and comes back on the sideline. */
  stamina: { STA: 1 },
} satisfies Record<string, Row>;
export type Skill = keyof typeof SKILL_ROWS;
export const SKILLS = Object.fromEntries(
  Object.entries(SKILL_ROWS).map(([k, row]) => [k, parts(row)]),
) as Record<Skill, RC.Parts>;
/** A skill from plain ratings, with no game-day lift. */
export const skillOf = (ratings: number[], skill: Skill) =>
  SKILLS[skill].reduce((n, [i, x]) => n + ratings[i] * x, 0);
/** The ratings a body is built from (live/body.ts, live/football-contest.ts inputsOf): how fast,
 *  quick, strong and springy he is, how long he lasts, and how soon he reacts to what he sees. */
const BODY = new Set<number>([R.SPD, R.ACC, R.AGI, R.STR, R.JMP, R.STA, R.AWR, R.PRC]);
/**
 * The technique in a skill: its blend without the ratings the body is built from, for a game
 * that plays those through the body, so a fast man is fast once (his legs) and a quick reader
 * reads quickly once (his reactions), not again in every contest. A skill that is all body
 * (speed, the passer's reading) stays whole.
 */
export function techniqueOf(ratings: number[], skill: Skill) {
  let n = 0,
    w = 0;
  for (const [i, x] of SKILLS[skill])
    if (!BODY.has(i)) {
      n += ratings[i] * x;
      w += x;
    }
  return w > 0 ? n / w : skillOf(ratings, skill);
}

/** Each position's job: the skills it asks for and how much each counts. */
const JOBS: Record<string, Partial<Record<Skill, number>>> = {
  QB: {
    shortAccuracy: 0.2,
    reading: 0.2,
    mediumAccuracy: 0.16,
    armStrength: 0.13,
    deepAccuracy: 0.12,
    escape: 0.09,
    burst: 0.04,
    vision: 0.03,
    power: 0.03,
    ballSecurity: 0.03,
    stamina: 0.02,
  },
  RB: {
    burst: 0.2,
    vision: 0.2,
    power: 0.16,
    ballSecurity: 0.12,
    speed: 0.1,
    hands: 0.08,
    routes: 0.07,
    passBlock: 0.07,
    stamina: 0.03,
  },
  WR: {
    routes: 0.26,
    hands: 0.2,
    speed: 0.16,
    contested: 0.12,
    burst: 0.1,
    power: 0.04,
    ballSecurity: 0.06,
    runBlock: 0.1,
    stamina: 0.03,
  },
  TE: {
    runBlock: 0.22,
    hands: 0.18,
    routes: 0.14,
    contested: 0.12,
    passBlock: 0.1,
    burst: 0.08,
    speed: 0.06,
    power: 0.05,
    ballSecurity: 0.05,
    stamina: 0.03,
  },
  OL: { runBlock: 0.485, passBlock: 0.485, stamina: 0.03 },
  DL: { passRush: 0.44, runStop: 0.39, tackle: 0.14, stamina: 0.03 },
  LB: {
    runStop: 0.28,
    tackle: 0.24,
    pursuit: 0.16,
    zoneCoverage: 0.12,
    passRush: 0.08,
    manCoverage: 0.06,
    ballSkills: 0.06,
    stamina: 0.03,
  },
  CB: {
    manCoverage: 0.32,
    zoneCoverage: 0.26,
    speed: 0.12,
    tackle: 0.1,
    ballSkills: 0.1,
    pursuit: 0.05,
    stamina: 0.03,
  },
  S: {
    zoneCoverage: 0.3,
    tackle: 0.18,
    manCoverage: 0.12,
    pursuit: 0.12,
    ballSkills: 0.1,
    speed: 0.1,
    stamina: 0.03,
  },
  K: { kickPower: 0.5, kickAccuracy: 0.5 },
  P: { kickPower: 0.5, kickAccuracy: 0.5 },
};
/** How much each rating counts toward a position's overall: its job's skills, spread over the
 * ratings they blend. Each row adds up to 1. */
export const POSITION_WEIGHTS: Record<string, number[]> = Object.fromEntries(
  FOOTBALL_POSITIONS.map((pos) => [pos, RC.jobWeights(RATING_COUNT, SKILLS, JOBS[pos])]),
);
/** Ratings a position's job never asks for sit this far below his overall. */
const UNUSED = -32;
/** Where a position's speed and acceleration sit against his overall: the backs, receivers and
 *  corners the fastest men on the field, then the safeties and backers, the passers, tight ends
 *  and ends, and the linemen slowest. */
const SPEED_SHAPE: Record<string, number> = {
  RB: 18,
  WR: 18,
  CB: 18,
  S: 15,
  LB: 10,
  QB: -1,
  TE: 5,
  DL: 1,
  OL: -11,
};
/** How much wider than other ratings a position's speed spreads from man to man: passers run
 *  from the statue in the pocket to the quickest man on the field. */
const SPEED_WIDTH: Record<string, number> = { QB: 3 };
/** Speed is mostly what a man has at eighteen: a year of college adds about a point of it (none
 *  to two, a third with a training focus on it), where his overall climbs about this much. */
export const SPEED_GROWTH = 1;
const CLASS_GROWTH = 3.5;
/** Speed and acceleration follow a man's overall only part of the way: a better player is
 *  faster, but an elite tackle is still a tackle. Each point of overall above or below the
 *  average starter's moves them this much. */
const SPEED_TRACK = 0.5;
const STARTER_LEVEL = 69;
/** Where speed and acceleration sit off the overall at this level (`SPEED_TRACK`). */
const legsAt = (i: number, level: number) =>
  i === R.SPD || i === R.ACC ? (SPEED_TRACK - 1) * (level - STARTER_LEVEL) : 0;
const SHAPES: Record<string, number[]> = Object.fromEntries(
  FOOTBALL_POSITIONS.map((pos) => {
    const shape = RC.jobShape(POSITION_WEIGHTS[pos], UNUSED);
    if (pos in SPEED_SHAPE) shape[R.SPD] = shape[R.ACC] = SPEED_SHAPE[pos];
    return [pos, shape];
  }),
);
/** A position's ratings that count toward its overall, most important first. */
export const KEY_RATINGS: Record<string, number[]> = Object.fromEntries(
  FOOTBALL_POSITIONS.map((pos) => [
    pos,
    POSITION_WEIGHTS[pos]
      .map((x, i) => [x, i] as const)
      .filter(([x]) => x > 0)
      .sort((a, b) => b[0] - a[0] || a[1] - b[1])
      .map(([, i]) => i),
  ]),
);
export const weightsOf = (position: string) => POSITION_WEIGHTS[position] || POSITION_WEIGHTS.WR;
export const keyRatings = (position: string) => KEY_RATINGS[position] || KEY_RATINGS.WR;
export const shapeOf = (position: string) => SHAPES[position] || SHAPES.WR;

/** Typical playing weight by position: a heavier player is stronger and a step slower. */
const TYPICAL_WEIGHT: Record<string, number> = {
  QB: 215,
  RB: 210,
  WR: 195,
  TE: 245,
  OL: 310,
  DL: 285,
  LB: 232,
  CB: 190,
  S: 205,
  K: 195,
  P: 205,
};
const cap = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** How far one player's ratings spread around his position's shape, and the most they stray. */
const SPREAD = 5;
const MOST_SPREAD = 14;
/** How his build moves his physical ratings: weight adds strength and costs a little speed. */
function build(position: string, weight?: number) {
  const out = new Array(RATING_COUNT).fill(0);
  if (!weight) return out;
  const extra = weight - (TYPICAL_WEIGHT[position] ?? 210);
  out[R.SPD] = cap(-extra / 7, -6, 6);
  out[R.ACC] = cap(-extra / 9, -5, 5);
  out[R.AGI] = cap(-extra / 8, -5, 5);
  out[R.STR] = cap(extra / 5, -6, 6);
  // carrying more weight than the position's typical build tires a man sooner
  out[R.STA] = cap(-extra / 8, -5, 5);
  return out;
}
/** A position's blend of these ratings, unrounded. */
export const overallOf = (position: string, ratings: number[]) =>
  RC.blend(weightsOf(position), ratings);
/** A player's overall: his position's blend of his ratings. */
export const overall = (position: string, ratings: number[]) =>
  Math.round(overallOf(position, ratings));
/**
 * The ratings of a new player at this position and level: the position's shape, his build and
 * his own spread, drawn from `key`, with the blend placed at `level`.
 */
/** `years` is the years of growth still ahead of him: a man's speed is already near where it
 *  will be when he leaves, so a young player's sits ahead of his overall by the growth to come. */
export function generate(key: string, position: string, level: number, weight?: number, years = 0) {
  const r = seeded(key),
    shape = shapeOf(position),
    body = build(position, weight),
    wide = SPEED_WIDTH[position] ?? 1,
    raw = shape.map((s, i) => {
      const k = i === R.SPD ? wide : 1,
        legs = legsAt(i, level),
        ahead = i === R.SPD ? years * (CLASS_GROWTH * SPEED_TRACK - SPEED_GROWTH) : 0;
      return (
        s +
        legs +
        ahead +
        body[i] +
        cap(RC.gauss(r) * SPREAD * k, -MOST_SPREAD * k, MOST_SPREAD * k)
      );
    });
  return RC.place(raw, weightsOf(position), level, 1);
}
/** A typical player of this position, overall and build, with no spread of his own. */
export function typical(position: string, level: number, weight?: number) {
  const body = build(position, weight);
  return RC.place(
    shapeOf(position).map((s, i) => s + legsAt(i, level) + body[i]),
    weightsOf(position),
    level,
    1,
  );
}
/** The ratings and the overall they make, for a new player record. */
export const rated = (position: string, ratings: number[]) => ({
  ratings,
  ability: overall(position, ratings),
});
/** Sets a player's ratings and the overall they make. */
export function setRatings(p: Pick<Player, 'position' | 'ratings' | 'ability'>, ratings: number[]) {
  p.ratings = ratings;
  p.ability = overall(p.position, ratings);
}
/** The ratings the facility's extra muscle builds. */
export const MUSCLE = [R.STR, R.RBK, R.PBK, R.BSH, R.BTK];
