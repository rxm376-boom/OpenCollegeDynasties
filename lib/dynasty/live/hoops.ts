// The basketball live game contract, on the shared core (core.ts). Basketball doesn't stop
// between plays, so the engine plays a stretch: from a restart (the tip, an inbound, a free
// throw) until the ball is next dead (a score, a foul, a violation, out of bounds, a timeout or
// the end of a period). Steals, rebounds and blocks change possession without stopping it. All 10
// players move every tick, and a person controls any player on their team. This file adds
// basketball's moves, buttons, play sets and the stretch in and out.
//
// Units: meters and seconds, the ones the arena scene already uses (COURT below, which the
// arena's court texture paints): x runs the length of the court with 0 at half court
// and ±COURT.w/2 the baselines, z runs across it with ±COURT.h/2 the sidelines. The rims are
// at x = ±HOOP_X and y = RIM_HEIGHT.
import type { HPlayer, Pos } from '../hoops/types';
import * as C from './core';
import { loop, once, pair, type Align, type Anchor, type MoveDef } from './core';
import type { Mover } from './hoops-run';

/** The playing court, baseline to baseline (w) and sideline to sideline (h), in meters. The arena
 *  scene paints this court. */
export const COURT = { w: 28.65, h: 15.24 };
/** Where the rims hang: the center of the ring 5 ft 3 in (1.6 m) in from each baseline (the
 *  backboard face 4 ft in, the ring 6 in out from it, 18 in across), 3.05 m up. */
export const HOOP_X = COURT.w / 2 - 1.6002;
export const RIM_HEIGHT = 3.05;
/**
 * The basket at the +x end (the other end its mirror), in meters. The ball bounces off these
 * (hoops-ball.ts `surfaces`) and the arena draws them (campus/arena.ts) from these same numbers,
 * so the iron the ball meets is the iron on the screen. The ring: its radius to the middle of
 * the iron (18 in across) and the iron's own. The glass: rim center to its face (6 in off it plus
 * the ring's radius), its half-width, its bottom and top edges, its thickness. What holds it up
 * is out of bounds: an arm straight back out of the glass, a boom from its end down to the
 * padded base on the floor behind the end line (`boomFoot`: behind the end line and up), and
 * the base (from and to behind the end line, its height and half-width).
 */
export const BASKET = {
  rim: 0.2286,
  tube: 0.009,
  gap: 0.381,
  glassHalf: 0.915,
  glassLow: 2.9,
  glassHigh: 3.97,
  glassT: 0.05,
  armLen: 1.5,
  armY: 3.6,
  armHalf: 0.15,
  boomFoot: [1.6, 1.2] as const,
  boomR: 0.2,
  baseFrom: 0.8,
  baseTo: 3.2,
  baseHigh: 1.3,
  baseHalf: 1.1,
};
/**
 * What is round the court, in meters, which the ball meets out of bounds (hoops-ball.ts
 * `surfaces`) and the arena draws (campus/arena.ts) from these same numbers. Along the sideline
 * at -z: the scorer's table and the two benches (from and to along the court, how far out past
 * the sideline they start and end, how high). The stands: their front wall runs round the court
 * on a rounded rectangle (half-lengths `hx`, `hz` and corner radius `r`), `wallT` thick and
 * `wall` above the first row's height; behind it the rows step up `rowRise` every `rowDepth`
 * from `firstRow`, the seated fans' heads `fan` above their row.
 */
export const COURTSIDE = {
  table: { x0: -6, x1: 6, out0: 1.6, out1: 2.4, high: 0.9 },
  benches: [
    { x0: -13, x1: -5, out0: 1.8, out1: 2.4, high: 0.5 },
    { x0: 5, x1: 13, out0: 1.8, out1: 2.4, high: 0.5 },
  ],
  stands: {
    hx: 12,
    hz: 5,
    r: 10,
    wallT: 0.3,
    wall: 0.9,
    firstRow: 0.18,
    rowDepth: 0.85,
    rowRise: 0.32,
    fan: 1.21,
  },
};
/** The college shot clock, seconds. */
/** How near the rim a help man stands at the deepest (a step in front of it, where he can still
 *  go up at anything there): where help meets a drive (hoops-ai.ts meetDrive, hoops-engine.ts
 *  helpChance). */
export const UNDER = 1;
export const SHOT_CLOCK = 30;
/** Seconds in a half. */
export const HALF = 20 * 60;
/** The last minute of the second half and of overtime (`period` 1 the first half, `clock`
 *  seconds left):
 *  the clock stops on a make (engine clockRunsOnRestart), a staff draws up a play for a
 *  throw-in (engine pickInbound) and a defense denies it (hoops-ai.ts offSpot). */
export function lateGame(period: number, clock: number) {
  return period >= 2 && clock < 60;
}
/** An overtime period, seconds. */
export const OVERTIME = 5 * 60;
/** Fouls to foul out. */
export const FOUL_OUT = 5;
/** Fouls a college team commits a game (Sports Reference team totals: hoops-data.json
 *  mbb.calib.pf, checked by a kept test), and a man on the floor's share of them a second: the
 *  rate a staff reads a man's chance of fouling out at (hoops-ai.ts outChance). */
export const TEAM_FOULS_A_GAME = 17.09;
export const MAN_FOULS_A_SECOND = TEAM_FOULS_A_GAME / (2 * HALF) / 5;
/** The three-point line: 6.75 m from the rim, 6.6 m in the corners. */
export const ARC = 6.75,
  CORNER = 6.6;
/** At the rim: a shot let go this close (from the rim, on the floor) is a layup or a dunk, for
 *  the man taking it and for the referee judging it. */
export const AT_RIM = 1.8;
/** How low a standing man's hands get to a ball going by (lower, it is at his feet). */
export const LOW_HANDS = 0.3;
/** The free throw line, out from the baseline, and the restricted-area arc under the rim. */
export const FT_LINE = 5.79,
  RESTRICTED = 1.22;
/** The shooter's standing mark puts his toes behind the free throw line. */
export const FT_SHOOTER_LINE = FT_LINE + 0.2;
/** The lane is 12 feet wide; a man of the team with the ball may stand in it three seconds. */
export const LANE_HALF = 1.83,
  LANE_SECONDS = 3;
/** A player of average size (78 inches), in meters: anchors are made for him. */
export const AVERAGE_HEIGHT = 78 * 0.0254;
/** Where a man's hands are held up over him on his feet (hands-up), for the average body:
 *  forward, up, to his right (metres). */
export const HANDS_UP_AT: [number, number, number] = [0.3, 2.3, 0.15];
export const GRAVITY = 9.81;

// ---------------------------------------------------------------------------------------------
// Where the ball sits in a player's hands (core.ts Anchor), in meters from his root, standing:
// a jump lifts the root, so no hand is ever above his standing reach (about 2.6 m for a man of
// average size with his arm straight up). A dribble
// has no anchor on its way down and up: the engine bounces the ball between the hand and the
// floor (BallFrame state 'dribble', holder -1, controller the dribbler), the hand meets it at
// the top of each bounce, and a defender's reach can take it anywhere along the way.

export const ANCHORS = {
  'triple-threat': { at: [0.25, 1, 0.2], hand: 'both' },
  'two-hands-chest': { at: [0.3, 1.3, 0], hand: 'both' },
  overhead: { at: [0.1, 2.35, 0], hand: 'both' },
  'shot-set': { at: [0.2, 2.05, 0.12], hand: 'right' },
  'hook-high': { at: [0, 2.3, 0.45], hand: 'right' },
  'layup-high': { at: [0.25, 2.06, 0.16], hand: 'right' },
  'dunk-high': { at: [0.35, 2.5, 0], hand: 'both' },
  'hand-off-pocket': { at: [0.45, 1.15, 0], hand: 'both' },
  'dribble-top-right': { at: [0.3, 0.95, 0.3], hand: 'right' },
  'dribble-top-left': { at: [0.3, 0.95, -0.3], hand: 'left' },
  // Ball centers relative to the shooter's root. A jump adds the body's lift.
  'shot-release': { at: [0.3, 2.19, 0.12], hand: 'right' },
  'fadeaway-release': { at: [0.27, 2.31, -0.08], hand: 'right' },
  'free-throw-release': { at: [0.3, 2.4, 0.12], hand: 'right' },
  'floater-release': { at: [0.325, 2.19, 0.18], hand: 'right' },
  'hook-release': { at: [0.29, 2.19, 0.39], hand: 'right' },
  'layup-release': { at: [0.325, 2.19, 0.18], hand: 'right' },
  'dunk-release': { at: [0.5, 2.5, 0], hand: 'both' },
  'pass-release': { at: [0.6, 1.3, 0], hand: 'both' },
  // a push pass off the bounce: the ball let go out in front of him off the dribbling hand
  'push-release': { at: [0.6, 1.1, 0.2], hand: 'right' },
  'side-pass-cock': { at: [0.18, 1.19, 0.34], hand: 'right' },
  'side-pass-release': { at: [0.45, 1.49, 0.64], hand: 'right' },
  'overhead-release': { at: [0.45, 2.3, 0], hand: 'both' },
  // the ball in both hands taken away from a man's reach, to the side the move goes: ripped
  // through low across to his hip, or swung through high over his head
  'rip-low': { at: [0.15, 0.6, 0.35], hand: 'both' },
  'swing-high': { at: [0.05, 2.05, 0.3], hand: 'both' },
  // a pass behind his back (its side the side of him the man is on): the ball taken back to his
  // far hip in the throwing hand, swung round behind him and let go out toward the man
  'behind-back-cock': { at: [-0.1, 1.0, -0.2], hand: 'left' },
  'behind-back-release': { at: [-0.15, 1.0, 0.05], hand: 'left' },
  // an outlet thrown like a baseball: the ball cocked back behind his ear in his throwing hand
  'outlet-cock': { at: [-0.3, 2.1, 0.3], hand: 'right' },
} satisfies Record<string, Anchor>;
export type AnchorName = keyof typeof ANCHORS;

/** How far his hands carry the ball from one anchor to another (m, an average man). */
const carried = (a: AnchorName, b: AnchorName) => {
  const [x, y, z] = ANCHORS[b].at.map((v, i) => v - ANCHORS[a].at[i]);
  return Math.sqrt(x * x + y * y + z * z);
};
/** Ticks to bring the ball up from his chest over his head in both hands for a throw from up
 *  there: as fast as a jump shot brings it up from his chest to its set point (`jumper`'s ball
 *  keys, ticks 6 to 16), over that much farther. A ball already up there starts the throw there
 *  (hoops-engine.ts raisedAt). */
export const RAISE = Math.round(
  ((16 - 6) * carried('two-hands-chest', 'overhead')) / carried('two-hands-chest', 'shot-set'),
);
/** Ticks to take the ball off the dribble into both hands at his chest (`pick-up-dribble`'s ball
 *  key, a jump shot's the same): every two-handed throw starts with it, done already with the
 *  ball in his hands (hoops-engine.ts doneAt). Only the push off the bounce (`dribble-pass`)
 *  throws it without. */
export const GATHER = 6;
/** Ticks for a one-handed push off the top of the bounce to let it go: as fast as a chest pass's
 *  push carries the ball, over that push's own length. */
const PUSH_OFF = Math.round(
  (7 * carried('dribble-top-right', 'push-release')) / carried('two-hands-chest', 'pass-release'),
);

// How paired and engaged players line up (core.ts Align).
const HAND_OFF: Align = {
  offset: [0.9, 0, 0],
  facing: Math.PI,
  distance: 0.25,
  angle: 0.9,
  closing: 4,
};
const CHARGE: Align = {
  offset: [0.7, 0, 0],
  facing: Math.PI,
  distance: 0.3,
  angle: 0.5,
  closing: 8,
};
const SCREEN: Align = {
  offset: [0.6, 0, 0],
  facing: Math.PI,
  distance: 0.3,
  angle: 1,
  closing: 7,
  broken: ['fight-over-screen', 'set-screen'],
};
const FACE: Align = { offset: [0.8, 0, 0], facing: Math.PI, distance: 0.3, angle: 0.8, closing: 3 };
const HELP_UP: Align = {
  offset: [0.8, 0, 0],
  facing: Math.PI,
  distance: 0.3,
  angle: 0.8,
  closing: 2,
};
const CONTACT: Align = {
  offset: [0.7, 0, 0],
  facing: Math.PI,
  distance: 0.35,
  angle: 0.9,
  closing: 8,
};
const POST: Align = { offset: [-0.6, 0, 0], facing: 0, distance: 0.3, angle: 0.9, closing: 3 };
const BOX_OUT: Align = { offset: [-0.5, 0, 0], facing: 0, distance: 0.3, angle: 1, closing: 3 };

// ---------------------------------------------------------------------------------------------
// Moves: basketball's animation clip list, with their motion data (core.ts). A shot gathers,
// leaves the floor, releases and lands; a held shoot button keeps the cursor in `hold` (the set
// point) until it is let go or `holdMax` runs out. Before release a block, a foul or a strip
// cancels the shot; after release the ball is its own and can be blocked while the shooter
// follows through. A block or a tip knocks the ball free; it never hands control to the blocker.

/** Durations are first targets in ticks (60 a second); the animation track tunes them once. */
/** A throw leaves his hands only within this much of the way he faces (radians): a pass to a
 *  man farther round than that waits on his turn to him. */
export const PASS_ARC = 0.8;
/** The longest a throw waits on his turn (ticks): half a turn at the slowest turning. */
const TURN_HOLD = 24;

/** The bounce lanes for authored handles, in the player's frame before the move.
 *  Lateral offsets are positive toward the opposite hand. The move's bounce
 *  marker is the floor hit, between release and secure. */
export const HOOPS_DRIBBLE_BEATS = {
  crossover: { switchHand: true, forward: 0.54, across: 0 },
  'between-legs': { switchHand: true, forward: 0.08, across: 0 },
  'behind-back': { switchHand: true, forward: -0.39, across: 0 },
  // Carry the bounce behind the pivot on the original side until the hips turn.
  'spin-move': { switchHand: true, forward: -0.29, across: -0.43 },
  hesitation: { switchHand: false, forward: 0.34, across: -0.46 },
  'in-and-out': { switchHand: false, forward: 0.48, across: -0.51 },
  'retreat-dribble': { switchHand: false, forward: 0.35, across: -0.43 },
  'step-back': { switchHand: false, forward: 0.45, across: -0.34 },
  'size-up': { switchHand: false, forward: 0.38, across: -0.42 },
} as const;

export function dribbleBeat(move: string) {
  return Object.hasOwn(HOOPS_DRIBBLE_BEATS, move)
    ? HOOPS_DRIBBLE_BEATS[move as keyof typeof HOOPS_DRIBBLE_BEATS]
    : undefined;
}

export const HOOPS_MOVES = {
  // Standing and moving (all blend by speed; with the ball the screen dribbles or holds it)
  idle: loop(),
  walk: loop(false, { ticks: 70, cycleSpeed: 1.4, rates: [0.6, 1.8] }),
  jog: loop(false, { ticks: 40, cycleSpeed: 3.5, rates: [0.7, 1.4] }),
  run: loop(false, { ticks: 32, cycleSpeed: 5.5, rates: [0.75, 1.3] }),
  sprint: loop(false, { ticks: 28, cycleSpeed: 7.5, rates: [0.8, 1.3] }),
  backpedal: loop(false, { ticks: 36, cycleSpeed: 3, rates: [0.5, 1.5] }),
  /** The defensive slide, sideways in a stance with his hands up. */
  slide: loop(true, {
    ticks: 30,
    cycleSpeed: 2.5,
    rates: [0.4, 1.4],
    // (his hands up as he slides, the stance's own)
    reach: [{ from: 0, to: Infinity, at: HANDS_UP_AT, radius: 0.3 }],
  }),
  'stance-defense': loop(),
  'stance-deny': loop(true),
  /** Arms up without leaving the floor: on a shooter, or in the lane to the ball. His hands
   *  stay up over him the whole time, where a shot or a pass meets them. */
  'hands-up': loop(true, { reach: [{ from: 0, to: Infinity, at: HANDS_UP_AT, radius: 0.3 }] }),
  'triple-threat': loop(false, { ball: [[0, 'triple-threat']] }),
  'post-up': loop(false, { align: POST }),
  'post-front': loop(false, { align: POST }),
  'box-out': loop(false, { align: BOX_OUT }),
  'set-screen': loop(false, {
    reach: [{ from: 0, to: Infinity, at: [0.15, 1.1, 0], radius: 0.45 }],
  }),
  /** Hands up waiting for a pass. */
  'call-for-ball': loop(),
  cut: once(10, true),
  // chop steps with a hand up: he can go up to contest out of it any time
  'close-out': once(24, false, { cancelUntil: 24 }),
  stumble: once(30),

  // Handling the ball
  'dribble-protect': loop(),
  crossover: once(22, true, { markers: { release: 5, bounce: 10, secure: 17, plant: 9 } }),
  'between-legs': once(28, true, { markers: { release: 6, bounce: 12, secure: 21, plant: 12 } }),
  'behind-back': once(26, true, { markers: { release: 6, bounce: 12, secure: 20, plant: 11 } }),
  hesitation: once(24, true, { markers: { release: 6, bounce: 11, secure: 19, plant: 15 } }),
  /** The ball taken out across him and back to the same hand (it never changes hands), the cut
   *  off the plant: it stays on his outside, away from the man's hands. */
  'in-and-out': once(24, true, { markers: { release: 6, bounce: 12, secure: 19, plant: 13 } }),
  /** Two hard drop steps back on the dribble, away from the man on him: space to see the floor. */
  'retreat-dribble': once(24, true, {
    markers: { release: 5, bounce: 11, secure: 19, plant: 16 },
    root: {
      path: [
        [0, 0, 0],
        [17, -1.3, 0],
      ],
      slack: 0.2,
    },
  }),
  'spin-move': once(34, true, {
    markers: { release: 7, bounce: 15, plant: 10, secure: 26 },
    root: {
      path: [
        [0, 0, 0],
        [10, 0.1, 0.32],
        [23, 0.66, 0.64],
        [34, 1.15, 0.58],
      ],
      slack: 0.25,
    },
  }),
  'step-back': once(22, true, {
    markers: { release: 4, bounce: 9, secure: 16, plant: 12 },
    root: {
      path: [
        [0, 0, 0],
        [12, -1, 0],
      ],
      slack: 0.2,
    },
  }),
  'euro-step': once(26, true, {
    markers: { gather: 2, plant: 12 },
    ball: [[6, 'two-hands-chest']],
    root: {
      path: [
        [0, 0, 0],
        [12, 0.9, -0.6],
        [26, 1.8, 0.4],
      ],
      slack: 0.2,
    },
  }),
  /** Rhythm dribbles in place, sizing his man up: the next move comes out quicker. */
  'size-up': once(28, true, { markers: { release: 6, bounce: 12, secure: 21 } }),
  /** A two-foot jump stop on the way to the rim, before the finish. */
  'hop-step': once(16, false, {
    markers: { gather: 2, plant: 10 },
    ball: [[6, 'two-hands-chest']],
    root: {
      path: [
        [0, 0, 0],
        [10, 0.9, 0],
      ],
      slack: 0.2,
    },
  }),
  'jab-step': once(14, true),
  /** With the ball in his hands and a man's hand coming to it: ripped through low across his
   *  body to his far hip (its side), where his first push goes from if he puts it down. */
  'rip-through': once(12, true, {
    ball: [
      [0, 'triple-threat'],
      [8, 'rip-low'],
    ],
  }),
  /** The same away from a low hand: swung through high over his head to his far side. */
  'swing-through': once(14, true, {
    ball: [
      [0, 'triple-threat'],
      [7, 'overhead'],
      [12, 'swing-high'],
    ],
  }),
  /** A pass shown and not thrown: the ball out to the release and back, turned to the man (its
   *  aim). The defense reads a pass coming until the ball doesn't leave his hands. */
  'pass-fake': once(16, false, {
    ball: [
      [0, 'two-hands-chest'],
      [7, 'pass-release'],
      [13, 'two-hands-chest'],
    ],
  }),
  // (the ball comes up to his set point by the top of the fake, never in one snap, and back
  // down to his triple threat by its end)
  'pump-fake': once(18, false, {
    ball: [
      [9, 'shot-set'],
      [18, 'triple-threat'],
    ],
    hold: [6, 9],
    holdMax: 40,
  }),
  // a pivot on his planted foot with the ball in both hands: he can pass or shoot out of it
  pivot: once(16, true, { cancelUntil: 16 }),
  'post-drop-step': once(20, true),
  /** Out of a pump fake in the post with his man up on it: the step through round him to the
   *  rim on his far side (out past his hip, then up), the ball in both hands; the finish comes
   *  out of it. Sent toward the rim (its aim). */
  'up-and-under': once(20, true, {
    markers: { gather: 2, plant: 12 },
    ball: [[0, 'two-hands-chest']],
    root: {
      path: [
        [0, 0, 0],
        [6, 0, 0.8],
        [12, 0.7, 0.9],
      ],
      slack: 0.2,
    },
  }),
  'post-hook-step': once(18, true),
  // a loose ball bouncing at his waist, gathered in both hands
  'gather-ball': once(10, false, {
    markers: { secure: 5 },
    reach: [{ from: 0, to: 7, at: [0.4, 1.0, 0], radius: 0.55 }],
    ball: [[5, 'two-hands-chest']],
  }),
  // both hands bring the ball in off the bounce to his chest
  'pick-up-dribble': once(8, false, { cancelUntil: 8, ball: [[GATHER, 'two-hands-chest']] }),

  // Shooting
  // the jumps: a move's air time sets how high it goes (run.ts springOf: a full jump is about
  // 0.78 s in the air and 0.75 m up for the average body; a jump shot about two thirds of that
  // time, let go just before the top)
  jumper: once(46, false, {
    markers: { gather: 2, leave: 10, release: 25, land: 44 },
    // (he plants and goes up once his run is out: a pull-up off a hop, never a long jump)
    stop: 9,
    ball: [
      [6, 'two-hands-chest'],
      [16, 'shot-set'],
      [25, 'shot-release'],
    ],
    cancelUntil: 24,
    hold: [21, 23],
    holdMax: 27,
  }),
  three: once(48, false, {
    markers: { gather: 2, leave: 12, release: 27, land: 46 },
    stop: 11,
    ball: [
      [6, 'two-hands-chest'],
      [18, 'shot-set'],
      [27, 'shot-release'],
    ],
    cancelUntil: 26,
    hold: [23, 25],
    holdMax: 29,
  }),
  'pull-up': once(46, false, {
    markers: { gather: 2, leave: 10, release: 25, land: 44 },
    stop: 9,
    ball: [
      [6, 'two-hands-chest'],
      [16, 'shot-set'],
      [25, 'shot-release'],
    ],
    cancelUntil: 24,
    hold: [21, 23],
    holdMax: 27,
  }),
  fadeaway: once(50, false, {
    markers: { gather: 2, leave: 10, release: 26, land: 46 },
    ball: [
      [6, 'two-hands-chest'],
      [17, 'shot-set'],
      [26, 'fadeaway-release'],
    ],
    cancelUntil: 25,
    hold: [22, 24],
    holdMax: 28,
    root: {
      path: [
        [0, 0, 0],
        [46, -0.8, 0],
      ],
      slack: 0.15,
    },
  }),
  floater: once(40, false, {
    markers: { gather: 2, leave: 8, release: 20, land: 38 },
    ball: [
      [5, 'two-hands-chest'],
      [13, 'shot-set'],
      [20, 'floater-release'],
    ],
    cancelUntil: 19,
  }),
  hook: once(42, true, {
    markers: { gather: 2, leave: 10, release: 23, land: 40 },
    ball: [
      [6, 'two-hands-chest'],
      [15, 'hook-high'],
      [23, 'hook-release'],
    ],
    cancelUntil: 22,
    hold: [19, 21],
    holdMax: 25,
  }),
  // a layup goes up off one foot, most of a full jump, let go on the way up
  layup: once(54, true, {
    markers: { gather: 2, leave: 10, release: 24, land: 48 },
    ball: [
      [6, 'two-hands-chest'],
      [16, 'layup-high'],
      [24, 'layup-release'],
    ],
    cancelUntil: 23,
  }),
  'reverse-layup': once(56, true, {
    markers: { gather: 2, leave: 10, release: 26, land: 48 },
    ball: [
      [6, 'two-hands-chest'],
      [17, 'layup-high'],
      [26, 'layup-release'],
    ],
    cancelUntil: 25,
  }),
  'finger-roll': once(52, true, {
    markers: { gather: 2, leave: 10, release: 24, land: 48 },
    ball: [
      [6, 'two-hands-chest'],
      [16, 'layup-high'],
      [24, 'layup-release'],
    ],
    cancelUntil: 23,
  }),
  // a dunk is thrown down at the top of a full jump (run.ts springOf: a move's air time is the
  // animation's, its height the body's; a full jump is in the air about 0.78 s)
  'dunk-one-hand': once(62, false, {
    markers: { gather: 2, leave: 10, release: 33, land: 57 },
    ball: [
      [6, 'two-hands-chest'],
      [22, 'dunk-high'],
      [33, 'dunk-release'],
    ],
    cancelUntil: 32,
  }),
  'dunk-two-hand': once(62, false, {
    markers: { gather: 2, leave: 10, release: 33, land: 57 },
    ball: [
      [6, 'two-hands-chest'],
      [22, 'dunk-high'],
      [33, 'dunk-release'],
    ],
    cancelUntil: 32,
  }),
  'dunk-alley-oop': once(58, false, {
    markers: { leave: 6, secure: 20, release: 29, land: 53 },
    reach: [{ from: 12, to: 24, at: [0.3, 2, 0], radius: 0.6 }],
    ball: [
      [20, 'dunk-high'],
      [29, 'dunk-release'],
    ],
  }),
  'tip-in': once(56, false, {
    markers: { leave: 4, release: 25, land: 51 },
    reach: [{ from: 12, to: 30, at: [0.3, 2.2, 0], radius: 0.4 }],
  }),
  putback: once(58, false, {
    markers: { leave: 5, secure: 20, release: 28, land: 52 },
    reach: [{ from: 12, to: 24, at: [0.3, 2.1, 0], radius: 0.5 }],
    ball: [
      [20, 'layup-high'],
      [28, 'layup-release'],
    ],
  }),
  /** A person shooting holds at the set point (hold) and lets go at the top of it. */
  'free-throw': once(60, false, {
    markers: { release: 34 },
    ball: [
      [0, 'shot-set'],
      [34, 'free-throw-release'],
    ],
    cancelUntil: 0,
    hold: [28, 30],
    holdMax: 40,
  }),

  // Passing and catching
  // (every two-handed throw takes the ball off a dribble into his hands first, `GATHER`, done
  // already with it in them; one from over his head brings it up there next, `RAISE`)
  'chest-pass': once(GATHER + 14, false, {
    markers: { release: GATHER + 7 },
    // (held short of letting it go until he has turned to throw it: engine holding)
    hold: [GATHER + 6, GATHER + 6],
    holdMax: TURN_HOLD,
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + 7, 'pass-release'],
    ],
    cancelUntil: GATHER + 5,
  }),
  'bounce-pass': once(GATHER + 14, false, {
    markers: { release: GATHER + 7 },
    // (held short of letting it go until he has turned to throw it: engine holding)
    hold: [GATHER + 6, GATHER + 6],
    holdMax: TURN_HOLD,
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + 7, 'pass-release'],
    ],
    cancelUntil: GATHER + 5,
  }),
  /** A push pass off the bounce: the dribbling hand (its side) meets the ball at the top of the
   *  bounce and pushes it on to the man in front of him in one motion, never taking it into both
   *  hands. Thrown only to a man he faces (no turn: engine PUSHED), one-handed (engine
   *  throwSpeed). */
  'dribble-pass': once(PUSH_OFF + 7, true, {
    markers: { release: PUSH_OFF },
    ball: [
      [0, 'dribble-top-right'],
      [PUSH_OFF, 'push-release'],
    ],
    cancelUntil: PUSH_OFF,
  }),
  'side-pass': once(GATHER + 22, true, {
    markers: { release: GATHER + 14 },
    hold: [GATHER + 13, GATHER + 13],
    holdMax: TURN_HOLD,
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + 4, 'side-pass-cock'],
      [GATHER + 14, 'side-pass-release'],
    ],
    cancelUntil: GATHER + 12,
  }),
  'overhead-pass': once(GATHER + RAISE + 16, false, {
    markers: { release: GATHER + RAISE + 9 },
    // (held short of letting it go until he has turned to throw it: engine holding)
    hold: [GATHER + RAISE + 8, GATHER + RAISE + 8],
    holdMax: TURN_HOLD,
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + RAISE, 'overhead'],
      [GATHER + RAISE + 9, 'overhead-release'],
    ],
    cancelUntil: GATHER + RAISE + 6,
  }),
  'lob-pass': once(GATHER + RAISE + 18, false, {
    markers: { release: GATHER + RAISE + 10 },
    // (held short of letting it go until he has turned to throw it: engine holding)
    hold: [GATHER + RAISE + 9, GATHER + RAISE + 9],
    holdMax: TURN_HOLD,
    // up over his head and over the man in front of him
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + RAISE, 'overhead'],
      [GATHER + RAISE + 10, 'overhead-release'],
    ],
    cancelUntil: GATHER + RAISE + 7,
  }),
  'no-look-pass': once(GATHER + 14, true, {
    markers: { release: GATHER + 7 },
    // (held short of letting it go until he has turned to throw it: engine holding)
    hold: [GATHER + 6, GATHER + 6],
    holdMax: TURN_HOLD,
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + 7, 'pass-release'],
    ],
    cancelUntil: GATHER + 5,
  }),
  /** Round his back to a man beside or behind him, without turning to him or looking: it shows
   *  nothing coming. Sent to the side the man is on (its side: the hand it goes round with). */
  'behind-back-pass': once(GATHER + 14, true, {
    markers: { release: GATHER + 8 },
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + 4, 'behind-back-cock'],
      [GATHER + 8, 'behind-back-release'],
    ],
    cancelUntil: GATHER + 3,
  }),
  'outlet-pass': once(GATHER + RAISE + 18, false, {
    markers: { release: GATHER + RAISE + 10 },
    // (held cocked back short of letting it go until he has turned to throw it: engine holding)
    hold: [GATHER + RAISE + 7, GATHER + RAISE + 7],
    holdMax: TURN_HOLD,
    // up over his head, back behind his ear and out: thrown like a baseball, the whole arm
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + RAISE, 'overhead'],
      [GATHER + RAISE + 7, 'outlet-cock'],
      [GATHER + RAISE + 10, 'overhead-release'],
    ],
    cancelUntil: GATHER + RAISE + 7,
  }),
  'entry-pass': once(GATHER + RAISE + 16, false, {
    markers: { release: GATHER + RAISE + 9 },
    // (held short of letting it go until he has turned to throw it: engine holding)
    hold: [GATHER + RAISE + 8, GATHER + RAISE + 8],
    holdMax: TURN_HOLD,
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + RAISE, 'overhead'],
      [GATHER + RAISE + 9, 'overhead-release'],
    ],
    cancelUntil: GATHER + RAISE + 6,
  }),
  'alley-oop-throw': once(GATHER + 18, false, {
    markers: { release: GATHER + 10 },
    // (held short of letting it go until he has turned to throw it: engine holding)
    hold: [GATHER + 9, GATHER + 9],
    holdMax: TURN_HOLD,
    ball: [
      [GATHER, 'two-hands-chest'],
      [GATHER + 10, 'pass-release'],
    ],
    cancelUntil: GATHER + 7,
  }),
  'hand-off': pair(16, 'take-hand-off', false, {
    markers: { transfer: 8 },
    ball: [
      [0, 'two-hands-chest'],
      [4, 'hand-off-pocket'],
      [8, 'hand-off-pocket'],
    ],
    align: HAND_OFF,
  }),
  'take-hand-off': once(16, false, {
    markers: { transfer: 8 },
    ball: [
      [8, 'hand-off-pocket'],
      [12, 'two-hands-chest'],
    ],
  }),
  catch: once(10, false, {
    markers: { secure: 5 },
    reach: [{ from: 0, to: 7, at: [0.35, 1.25, 0], radius: 0.55 }],
    ball: [[5, 'two-hands-chest']],
  }),
  'catch-shoot': once(10, false, {
    markers: { secure: 5 },
    reach: [{ from: 0, to: 7, at: [0.35, 1.3, 0], radius: 0.5 }],
    ball: [[5, 'shot-set']],
  }),
  'catch-high': once(46, false, {
    markers: { leave: 3, secure: 20, land: 43 },
    reach: [{ from: 8, to: 28, at: [0.2, 2.05, 0], radius: 0.55 }],
    ball: [[20, 'overhead']],
  }),
  // bent at the knees and waist for a ball coming by under his standing hands (a low pass, a
  // bounce pass coming up short): his hands down in front of his knees, the ball pulled in to
  // his chest; a defender in the lane takes one this way as the man it is thrown to does
  'catch-low': once(16, false, {
    markers: { secure: 7 },
    reach: [{ from: 3, to: 11, at: [0.4, 0.7, 0], radius: 0.5 }],
    ball: [[7, 'two-hands-chest']],
  }),
  'catch-alley-oop': once(54, false, {
    markers: { leave: 3, secure: 24, land: 50 },
    reach: [{ from: 10, to: 30, at: [0.3, 2, 0], radius: 0.6 }],
    ball: [[24, 'dunk-high']],
  }),

  // Defense
  // (a jump at a shot loads from his stance before it leaves the floor: about a fifth of a
  // second down and up into it, as a shooter's own takes, never a hop off nothing; a man who sees
  // the shot go up a reaction late and loads then is too late for a quick release, so he gets a
  // hand to it by reading it early, a shot blocker leaving on a finisher's gather)
  contest: once(52, true, {
    markers: { leave: 12, land: 48 },
    reach: [{ from: 18, to: 42, at: [0.3, 2.45, 0.15], radius: 0.35 }],
    cancelUntil: 12,
  }),
  block: once(64, true, {
    markers: { leave: 12, contact: 34, land: 59 },
    reach: [{ from: 22, to: 44, at: [0.3, 2.5, 0.15], radius: 0.4 }],
  }),
  'block-chase': once(66, true, {
    markers: { leave: 14, contact: 36, land: 61 },
    reach: [{ from: 24, to: 46, at: [0.35, 2.5, 0.15], radius: 0.4 }],
  }),
  'steal-reach': once(16, true, {
    markers: { contact: 7 },
    reach: [{ from: 4, to: 10, at: [0.6, 0.8, 0.25], radius: 0.3 }],
  }),
  deflect: once(14, true),
  'take-charge': pair(48, 'charge', false, { markers: { contact: 8 }, align: CHARGE }),
  charge: once(48, false, { markers: { contact: 8 } }),
  // the ways through a screen play over his steps: he can contest or reach out of them any time
  'fight-over-screen': once(24, true, { cancelUntil: 24 }),
  'go-under-screen': once(24, true, { cancelUntil: 24 }),
  'hedge-screen': once(24, true, { cancelUntil: 24 }),
  'screened-off': pair(20, 'screen-hit', true, { markers: { contact: 4 }, align: SCREEN }),
  'screen-hit': once(20, false, { markers: { contact: 4 } }),

  // Rebounds and loose balls
  'rebound-jump': once(56, false, {
    markers: { leave: 5, secure: 27, land: 52 },
    reach: [{ from: 13, to: 36, at: [0.3, 2.05, 0], radius: 0.55 }],
    ball: [[27, 'overhead']],
  }),
  // a quick leap at a rebound with a man fighting him for it: the same jump, his hands on the
  // ball on the way up rather than at the top, so he gets up to it a beat sooner and takes it
  // over the other man rather than waiting for it to come down to his chest
  'rebound-rise': once(56, false, {
    markers: { leave: 5, secure: 15, land: 52 },
    reach: [{ from: 11, to: 36, at: [0.3, 2.05, 0], radius: 0.55 }],
    ball: [[15, 'overhead']],
  }),
  'rebound-tip': once(54, true, {
    markers: { leave: 4, contact: 26, land: 51 },
    reach: [{ from: 14, to: 34, at: [0.3, 2.15, 0.2], radius: 0.45 }],
  }),
  // a rebound that comes to him at his chest, taken in both hands without leaving the floor
  'rebound-secure': once(18, false, {
    markers: { secure: 6 },
    reach: [{ from: 0, to: 8, at: [0.35, 1.3, 0], radius: 0.55 }],
    ball: [[6, 'two-hands-chest']],
  }),
  // laid out for a ball on the floor: his hands as far out in front as he is tall, the ball
  // pulled in to his chest as he slides out on the floor, never in one snap
  'dive-loose-ball': once(40, true, {
    markers: { leave: 3, secure: 12, land: 16 },
    reach: [{ from: 6, to: 16, at: [1.6, 0.3, 0], radius: 0.45 }],
    ball: [[24, 'two-hands-chest']],
  }),
  /** A ball in the air over the line, headed out off his team: a leap out from inside for it,
   *  thrown back in to a man of his on the contact before he comes down out there (he lands out
   *  and gets up). */
  'save-ball': once(40, true, {
    markers: { leave: 3, contact: 10, land: 18 },
    reach: [{ from: 5, to: 14, at: [1.2, 1.1, 0], radius: 0.5 }],
  }),
  'scoop-loose-ball': once(20, false, {
    markers: { secure: 9 },
    reach: [{ from: 3, to: 14, at: [0.6, 0.35, 0], radius: 0.6 }],
    ball: [[9, 'two-hands-chest']],
  }),

  // Contact and the floor
  'fouled-shooting': pair(36, 'shooting-foul', false, { markers: { contact: 10 }, align: CONTACT }),
  'shooting-foul': once(36, false, { markers: { contact: 10 } }),
  'and-one-landing': once(40),
  /** Fouled away from a shot: the contact as the whistle goes (one it took him off his balance
   *  with is a stumble). The fouler's arms go up (arms-up-foul). */
  fouled: once(30, false, { markers: { contact: 2 } }),
  /** A man with the ball bumped by the man on him and playing on: his shoulder takes it, his
   *  dribble goes on; he can go into anything out of it. */
  'absorb-bump': pair(14, 'body-up', true, {
    markers: { contact: 2 },
    align: CONTACT,
    cancelUntil: 14,
  }),
  /** The man on him meeting him chest first and staying with him, his hands up as in his slide. */
  'body-up': once(14, false, {
    markers: { contact: 2 },
    reach: [{ from: 0, to: 14, at: HANDS_UP_AT, radius: 0.3 }],
    cancelUntil: 14,
  }),
  /** A held ball: two men with their hands on it at once, neither pulling it away, tied up over
   *  it until the whistle sorts it out. */
  'tie-up': pair(40, 'tie-up', false, { markers: { contact: 4 }, align: FACE }),
  'on-floor': loop(),
  'get-up': once(45),
  'help-up': pair(60, 'helped-up', false, { markers: { contact: 20 }, align: HELP_UP }),
  'helped-up': once(60, false, { markers: { contact: 20 } }),

  // Dead balls and the bench
  'tip-off-jump': once(58, false, {
    markers: { leave: 6, contact: 28, land: 53 },
    reach: [{ from: 16, to: 36, at: [0.2, 2.15, 0], radius: 0.45 }],
  }),
  'tip-off-wait': loop(),
  'free-throw-routine': once(180),
  'lane-wait': loop(),
  'stand-inbound': loop(),
  'arms-up-foul': once(30),
  'point-to-bench': once(40),
  'high-five': pair(24, 'high-five', false, { markers: { contact: 12 }, align: FACE }),
  'chest-bump': pair(30, 'chest-bump', false, {
    markers: { leave: 6, contact: 14, land: 22 },
    align: FACE,
  }),
  celebrate: once(90),
  'celebrate-big': once(150),
  dejected: once(90),
  'jog-back': loop(false, { ticks: 40, cycleSpeed: 3.5, rates: [0.6, 1.4] }),
  'walk-to-bench': loop(false, { ticks: 70, cycleSpeed: 1.4, rates: [0.6, 1.4] }),
} satisfies Record<string, MoveDef>;
export type HoopsMove = keyof typeof HOOPS_MOVES;

/** Walking pace for a referee moving between dead-ball stations, in meters per second. */
export const OFFICIAL_WALK_SPEED = 1.5;
/** Hand delivery begins while everyone is on the line and releases on this local tick. */
export const FREE_THROW_FEED_RELEASE = 15;
export const FREE_THROW_FEED_GRIP = {
  hold: [0.34, 1.08, 0],
  release: [0.61, 1.18, 0],
} as const;
export const INBOUND_HANDOVER_TICKS = 18;
export const OFFICIAL_PICKUP = { secure: 16, ticks: 36 } as const;

/** Release and gather frames of each authored free-throw routine, in style order. */
const freeThrowBounces = [
  [[31, 59], [62, 89], [92, 120]],
  [[22, 48], [60, 87]],
  [[81, 110], [111, 139], [143, 169]],
  [[62, 90], [91, 123], [126, 160]],
] as const;

export function freeThrowBounceAt(style: number, cursor: number) {
  return freeThrowBounces[style]?.find(([push, gather]) => cursor > push && cursor < gather);
}

export type OfficialDelivery = {
  slot: number;
  feedAt: number;
  arrivesAt?: number;
  collecting?: boolean;
  pickupAt?: number;
};

/**
 * The officials' moves (their own list: an official is no man on either team). He stands or runs
 * the floor (one loop blended by his speed), and each call has its signal off the whistle: a foul
 * (whistle, fist up, then the call to the table), a held ball (both thumbs up), the ball out or a
 * violation (pointing the way it goes), a three tried (an arm up, three fingers) and a three that
 * goes in (both arms up).
 */
export const OFFICIAL_MOVES = {
  'ref-stand': loop(),
  'ref-run': loop(false, { ticks: 32, cycleSpeed: 5.5, rates: [0.4, 1.3] }),
  'ref-foul': once(90, false, { markers: { whistle: 2, signal: 40 } }),
  'ref-held-ball': once(60, false, { markers: { whistle: 2, signal: 12 } }),
  'ref-point': once(50, false, { markers: { whistle: 2, signal: 10 } }),
  'ref-three': once(40, false, { markers: { signal: 4 } }),
  'ref-good': once(50, false, { markers: { signal: 6 } }),
} satisfies Record<string, MoveDef>;
export type OfficialMove = keyof typeof OFFICIAL_MOVES;
/** An official on the floor: where he stands and runs, the way he faces (to the play he
 *  watches) and the move he is in (`OFFICIAL_MOVES`, `cursor` ticks into it since `since`, each
 *  move he starts counted in `instance` and blended from the last, as a player's); `dir` the
 *  side as a player's, `aim` the way a pointing signal points (radians), or null. */
export interface Official {
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  move: OfficialMove;
  cursor: number;
  since: number;
  instance: number;
  blend: C.Blend<OfficialMove> | null;
  dir: -1 | 0 | 1;
  aim: number | null;
}
/** A man going for a pass on his feet stops this many of his arm's lengths off its line, his arm
 *  out to it (hoops-ai.ts jumpLane, and the passer's read of it, hoops-engine.ts laneOf). */
export const LANE_STOP = 0.8;
/** How far out in front of him an average man's hands are, up in the air for a pass
 *  (catch-high reach). */
export const JUMP_OUT =
  HOOPS_MOVES['catch-high'].reach![0].at[0] + HOOPS_MOVES['catch-high'].reach![0].radius;

// ---------------------------------------------------------------------------------------------
// What the engine hands the screen every tick

/** One player on one tick. Slots 0–4 are the home team on the floor, 5–9 the away team. */
export type HoopsPlayerFrame = C.PlayerFrame<HoopsMove> & {
  /** Fouls so far tonight, for the screen's foul trouble marks. */
  fouls: number;
  /** Energy left tonight, 0–1: tired players react later and get smaller shot windows. */
  energy: number;
  driveReaction?: import('./hoops-contact').DriveReaction;
  /** The authored finish playing for this move instance, and the hand the ball leaves. */
  finishVariant?: string;
  finishHand?: 'left' | 'right' | 'both';
  /** World-space exit velocity the active ballhandling plant is pushing toward (m/s). */
  cut?: { x: number; z: number };
  /** The dribble under way, or null: the tick of the last push from the hand, the bounce's
   *  length and floor contact in ticks, player-relative top height, hand, and whether the
   *  player is protecting the ball. The arm follows this, not the legs' loop. The dribble is a
   *  real bounce: pushed down from the hand, off the hardwood, back up into the hand once every
   *  two of his steps (hoops-ball.ts dribbleOf); each push, floor bounce and catch at the top is a
   *  new ball segment, and a defender's reach can take the ball anywhere on the way. */
  dribble: {
    push: number;
    period: number;
    floor: number;
    top: number;
    hand: 'right' | 'left';
    guard: boolean;
    /** A hand change has its own floor contact, between this push and the receiving hand. */
    transfer?: { fromY: number; floorX: number; floorZ: number };
  } | null;
};

export type HoopsBallFrame = C.BallFrame<
  /** Pass and shot are in flight; rim is bouncing on the rim; loose is live on the floor. */
  'dribble' | 'held' | 'pass' | 'shot' | 'rim' | 'loose' | 'dead'
>;

/** Where the stretch stands: the screen picks cameras and graphics from this. */
export type HoopsPhase = 'set' | 'live' | 'free-throw' | 'whistle' | 'over';

/** The committed ball action as it passes through the simulated hands and flight. */
export type HoopsActionFrame = {
  kind: 'pass' | 'catch' | 'shot' | 'recovery';
  phase: 'gather' | 'windup' | 'flight' | 'secure' | 'recover';
  by: number;
  to: number;
  move: string;
  instance: number;
  side: -1 | 0 | 1;
  /** Fixed simulation ticks for the action's start and current phase's onset. */
  start: number;
  at: number;
  /** World-space ball position at the phase transition and its current destination. */
  source: readonly [number, number, number];
  target: readonly [number, number, number];
  /** The ball key used by the releasing or receiving hand pose. */
  anchor: string | null;
  arrive?: number;
  receive?: { at: number; move: string };
};

/** Where a hand actually touched the ball, independent of the pending pass/shot or its holder. */
export type HoopsHandContact = {
  by: number;
  instance: number;
  at: number;
  point: readonly [number, number, number];
  hand: 'left' | 'right';
};

/** Everything on the court on one tick: exactly 10 players, by slot. */
export type HoopsFrame = C.BaseFrame<HoopsMove, HoopsBallFrame['state']> & {
  players: HoopsPlayerFrame[];
  /** The three officials, where they stand and the signal each is in. */
  officials: C.OfficialFrame<OfficialMove>[];
  /** The administering official carries and feeds the ball before the shot clock at the line starts. */
  freeThrow?: {
    shooter: number;
    receivedAt?: number;
    official?: OfficialDelivery;
  };
  ball: HoopsBallFrame;
  /** Published when an action is active. Live display and replays read the same record. */
  action?: HoopsActionFrame;
  handContact?: HoopsHandContact;
  /** Physical body contacts and their shared reaction clocks. */
  contacts?: readonly Readonly<import('./hoops-contact').PairedContact>[];
  phase: HoopsPhase;
  /** The team with the ball (a school), or '' while it is loose or in the air off a shot. */
  possession: string;
  /** The team in control of the ball (a school): held, or on a pass between teammates (team
   *  control goes on through a pass; a try or a loose ball ends it), and before a throw in the team
   *  throwing it in. '' for nobody. */
  control: string;
  /** The team whose try is up (a school), and the man who let it go (his slot): from the shot
   *  until it comes off the ring or the glass, or drops. '' and -1 otherwise. */
  shooting: string;
  shooter: number;
  /** Which way each team attacks: +1 toward +x, -1 toward -x. */
  attack: Record<string, 1 | -1>;
  /** Seconds left on the shot clock. */
  shotClock: number;
  period: number;
  score: Record<string, number>;
  /** Team fouls this half, for the bonus. */
  teamFouls: Record<string, number>;
  /** A person's shot or free throw being timed, for the meter over the shooter: the tick it
   *  began, the tick the perfect release falls on, the half-width of the perfect window and of
   *  the on-time window in ticks, and once he lets go, how it was timed. Null otherwise. */
  meter: Meter | null;
  /** The inbound: the inbounder and the tick his five-second count began (-1 before it). */
  inbound: { by: number; count: number; official?: OfficialDelivery } | null;
  /** Each team's calls as they stand, for the screen's call menus. */
  calls: Record<string, Calls>;
  /** Confirmed box score credits for this stretch, including the current tick. */
  stats?: Pick<StretchResult, 'credits' | 'teamCredits' | 'seconds'> & { startTick: number };
};

/** How a release was timed, best first. */
export type Release = 'perfect' | 'good' | 'early' | 'late' | 'very-early' | 'very-late';
export type Meter = {
  by: number;
  start: number;
  ideal: number;
  perfect: number;
  good: number;
  grade: Release | null;
  /** The tick he let go, or -1 while he holds. */
  at: number;
};

/** Things that happen on a tick, for sound, the crowd, captions, cameras and replays. */
/** How a hand came to a try the basket has (a goaltend or interference): the move and how far
 *  into it, the ball's state, height and speed down. */
export type BasketTouch = { move: string; cursor: number; ball: string; y: number; vy: number };
/** A man in the book's snapshots of a shot (`up`, `flight`, `iron`): his slot, metres from where
 *  the miss comes down, his move, whom he boxes out, a defender's box-out pick, how far off him and
 *  whether in front (1) or behind (0), his speed (m/s), a defender's man and how far off him, and
 *  a shooting man's job or a defender's `into`. */
export type BoardMan = [
  number,
  number,
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
  number,
  string,
];
/** The ball as the book has it on a board line: where it is and its state. */
export type BoardBall = [number, number, number, string];
/** For the book: where a man is (m), how high his feet are, how fast he is going each way
 *  (m/s), how far inside the nearest line he is (m) and the spot his legs are taking him to
 *  (x, z, the speed he wants there). */
export type BodyBook = {
  at: [number, number];
  y: number;
  vel: [number, number];
  line: number;
  toward?: [number, number, number];
};
/** For the book: how the man with the ball got it: his move, where, how fast each way, how
 *  high. */
export type GotBook = { move: string; at: [number, number]; v: [number, number]; y: number };
/** For the book: the man a pass is thrown to as it leaves the hand: where he is, how fast each
 *  way, what his legs were asked, his move and his job. */
export type PassBody = {
  at: [number, number];
  v: [number, number];
  want: [number, number];
  move: string;
  job?: string;
};
/** For the book: the man a pass is thrown to during its flight: ticks after the throw, where he
 *  is, his speed, his move, what his play has him do, the spot he goes to for it and how far he
 *  is from where it comes down. */
export type PassRow = [number, number, number, number, string, string, [number, number], number];
/** For the book: where a pass was led and thrown, when his catch started (ticks after the
 *  throw, his hands' gap to the ball then), and his run through the flight. */
export type PassTrack = {
  lead?: [number, number];
  aim?: [number, number];
  start?: [number, number] | null;
  track?: PassRow[];
};
export type HoopsEvent = C.Stamped<
  | { t: 'tip'; won: number }
  | {
      t: 'pass';
      from: number;
      to: number;
      move?: string;
      /** Where the passer's read has the man thrown to when it gets to him (engine meetOf). */
      meet?: [number, number];
      risk?: number;
      lost?: number;
      ours?: number;
      /** How far it goes (metres), and the man of theirs nearest its line as it is let go: how
       *  far along it, how far off it, and whom he guards. */
      len?: number;
      near?: { d: number; k: number; off: number; on: string };
      picked?: boolean;
      throwIn?: boolean;
      /** Why the man with the ball threw it (his look, hoops-ai.ts): what he read the pass, keeping
       *  it, and the trip going on worth, and whether his dribble was used. */
      why?: {
        path: string;
        give?: number;
        keep?: number;
        playOn?: number;
        /** His IQ's error and the play's bonus on it. */
        noise?: number;
        bonus?: number;
        used: boolean;
      };
      /** What the passer read it worth as he started it, what the catch brings clean, what a
       *  pick-off costs, and the ticks from the start of the throw to its release. */
      v?: number;
      caught?: number;
      stolen?: number;
      windup?: number;
      /** The men of theirs the read of it pictured in the lane. */
      pictured?: number[];
      /** Where it was led to meet him, where the passer's error threw it, that error's spread,
       *  the man it is thrown to as it goes, where it comes to him, its ticks in the air, and
       *  the catch he goes into and the ticks until it starts. */
      lead?: [number, number];
      aim?: [number, number];
      spread?: number;
      body?: PassBody;
      land?: [number, number];
      flies?: number;
      catchMove?: string;
      catchAt?: number;
    }
  /** A shot comes to the iron: every man, his distance (m) from where the miss comes down, his
   *  move and, boxing out, whom. For the book. */
  | { t: 'iron'; men: BoardMan[]; ball: BoardBall }
  /** For the book: a shooter's feet leave the floor: what the shot counts from where they last
   *  were, how far behind the line that is (m), his speed (m/s), how far he went from where the
   *  shot started (m) and the ticks since. */
  | {
      t: 'takeoff';
      by: number;
      points: 2 | 3;
      at: [number, number];
      line: number;
      v: number;
      moved: number;
      after: number;
    }
  /** For the book: the man with the ball comes down with it: his move, his body, how he got it
   *  and the ticks since. */
  | ({ t: 'landed'; by: number; move: string; got?: GotBook; after: number } & BodyBook)
  | { t: 'up'; men: BoardMan[]; ball: BoardBall }
  | { t: 'flight'; after: number; men: BoardMan[]; ball: BoardBall }
  | { t: 'screen'; by: number; on: number }
  | {
      t: 'shot';
      by: number;
      points: 2 | 3;
      contestedBy: number;
      /** His move; where he is as he starts it and how far behind the three-point line (m,
       *  less than nothing inside it); the same at the release the read pictured. */
      move?: string;
      at?: [number, number];
      line?: number | null;
      relAt?: [number, number];
      relLine?: number | null;
      /** For the book: the choice that took it (his look, a drive, the count...), what it was
       *  worth against keeping it and his other choices; the shot clock and the trip (s); the
       *  man of theirs nearest him and the man guarding him, each with how far off (m). */
      why?: string;
      q?: number | null;
      keep?: number | null;
      also?: (number | null)[];
      /** His dribble used when he chose it; the points the shot scores itself as he lets it go
       *  and its make (with free throws), as the look reads it. */
      picked?: boolean;
      pickedIn?: string;
      pickedAgo?: number | null;
      pts?: number | null;
      make?: number | null;
      clock?: number;
      trip?: number;
      nearest?: [number, number] | null;
      guard?: [number, number] | null;
      /** The release the read pictured: his speed going up (m/s), seconds to it, off the
       *  dribble (1) or set (0). */
      rel?: [number | null, number | null, number];
      /** The hands the shot's read pictured on it: all of them and the block, and each man's
       *  (slot, cover, block, 1 for staying with his own, 1 for going up; going up, x and z where
       *  he leaves the floor and where his jump has him at his swing's middle). */
      seen?: {
        c: number | null;
        block: number | null;
        hands: (number | null)[][];
      };
    }
  | { t: 'make'; by: number; points: 1 | 2 | 3; assist: number }
  | { t: 'miss' | 'airball'; by: number }
  | {
      t: 'block' | 'steal' | 'held-ball';
      by: number;
      on: number;
      /** A block: off his hand or his body, his move, the ball's height, how far out from the
       *  rim and the seconds since it left the hand (for the book). */
      how?: { off: string; move: string; y: number; out: number; after: number };
      /** A pass picked off: how his hand got to it (for the book). */
      touch?: {
        move: string;
        depth: number;
        need: number;
        saw: boolean;
        after: number;
        guards: string;
      };
      /** A ball come loose that the defense came up with: how it came loose (a reach, a tie-up
       *  ripped, a catch dropped, a pass off a man's hands, a pass tipped), the poking man's move
       *  and the seconds from it coming loose to the steal (for the book). */
      loose?: { how: string; move: string; after: number };
    }
  /** A reach at the ball by the man on it (for the book): how often he read his hand getting to
   *  it, how far his hand was short of it and his read's spread (m), the dribble or the held ball,
   *  the protecting dribble and the hand, the gap between their bodies (m), the cushion he plays,
   *  whether his man is a shooter and in the arc, and a drive under way. */
  | {
      t: 'reach';
      by: number;
      on: number;
      ball: number;
      gap: number;
      spread: number;
      /** Ticks until his hand gets there. */
      ahead: number;
      dribbling: boolean;
      protect: boolean;
      hand: string;
      apart: number;
      cushion: number;
      shooter: boolean;
      inArc: boolean;
      drive: boolean;
    }
  /** A ball knocked loose off a man (a tipped pass, a poke, a fumble) got back by his own team. */
  | { t: 'recover'; by: number; on: number; kind?: string }
  | ({ t: 'pass-uncaught'; by: number; to?: number; move?: string; gap?: number } & PassTrack)
  /** For the book: a pass caught by the man it was thrown to: ticks after the throw, where, how
   *  far from where it was led and thrown, and his run to it. */
  | ({
      t: 'caught';
      by: number;
      after: number;
      at: [number, number];
      offLead: number;
      offAim: number;
    } & PassTrack)
  /** A ball in the air tipped on to a teammate, never held. */
  | { t: 'tip-pass'; by: number }
  /** A ball headed out of bounds thrown back in from the air before he lands out. */
  | { t: 'save'; by: number }
  /** A defender's hand on a shot coming down over the rim: the basket counts. */
  | ({ t: 'goaltending'; by: number } & BasketTouch)
  /** An offensive player's hand on a shot coming down over the rim: no basket, the defense's
   *  ball. */
  | ({ t: 'basket-interference'; by: number } & BasketTouch)
  /** A basket waved off: the shooter charged into a man as he came down. */
  | { t: 'no-basket'; by: number }
  /** A free-throw violation: into the lane early, over the line, or ten seconds at it. */
  | { t: 'violation'; by: number; kind: 'lane' | 'free-throw-ten' }
  /** A pass a defender's foot or leg stopped: the offense keeps it. */
  | ({
      t: 'rebound';
      by: number;
      offensive: boolean;
      /** Where he got it: metres from the rim, his move, and how many men of each team were
       *  within a stride and a reach of him (his team's, the other's), and whether a man of
       *  the other team had him boxed out. */
      from?: number;
      move?: string;
      near?: [number, number];
      boxed?: boolean;
      /** The ticks box outs on him started on this shot. */
      boxOn?: number[];
      /** The men of the other team within a stride and a reach of him: each one's slot, move,
       *  how high his feet were off the floor (m), his board skill and his height (m). */
      rivals?: [number, string, number, number, number][];
      /** Each fight for the spot rolled on the shot: going to the glass, boxing, 1 got round. */
      rounds?: [number, number, number][];
      /** His board skill and his height (m). */
      his?: [number, number];
    } & Partial<BodyBook>)
  | {
      t: 'turnover';
      by: number;
      kind:
        | 'bad-pass'
        | 'lost-ball'
        | 'travel'
        | 'out'
        | 'shot-clock'
        | 'five-seconds'
        | 'backcourt'
        | 'charge'
        | 'three-seconds'
        | 'closely-guarded'
        | 'held-ball'
        | 'illegal-screen'
        | 'offensive-foul'
        | 'double-dribble'
        | 'free-throw'
        | 'violation';
      /** A violation's man: the move he was in and the job he had (`do`), for the book. */
      move?: string;
      job?: string;
      /** A travel's steps: the speed he gathered it at (m/s), the ground his feet covered since
       *  (m), and his speed when it was called. */
      steps?: [number, number, number];
    }
  | {
      t: 'foul';
      by: number;
      on: number;
      kind:
        | 'shooting'
        | 'personal'
        | 'offensive'
        | 'loose-ball'
        | 'technical'
        | 'flagrant'
        | 'double';
      /** What the contact was (a common foul's), and the move the fouler was in, for the book. */
      how?: 'reach' | 'grab' | 'forced-out' | 'block' | 'bump';
      move?: string;
      /** A block on the man with the ball: whether the defender was set, his speed into the man
       *  (m/s), and whose run made the contact. */
      set?: boolean;
      into?: number;
      mover?: 'defender' | 'holder';
    }
  | { t: 'free-throw'; by: number; made: boolean }
  | { t: 'and-one' | 'dunk' | 'alley-oop'; by: number }
  | { t: 'timeout'; team: string }
  /** His fifth foul: he is out of the game once the stretch ends. */
  | { t: 'fouled-out'; by: number }
  | { t: 'whistle' | 'buzzer' }
  /** The ball out of bounds: off the man who touched it last (-1: nobody's), thrown in by `ball`;
   *  how (`how`: his feet on or over the line with it, his dribble's bounce, a man out of bounds
   *  touching it, off the back of the glass, or a loose ball landing out) and the move he was
   *  in, where it went out (`at`), how hard he or the ball was going (`v`, m/s) and how many
   *  ticks the man with it had had it (`held`), for the book. */
  | {
      t: 'out';
      by: number;
      ball: string;
      how?: 'feet' | 'dribble' | 'touched' | 'behind' | 'loose';
      move?: string;
      at?: [number, number];
      v?: number;
      held?: number;
      /** A body the man with it met the tick it went out (his slot). */
      bumped?: number;
      /** The man with it: his body as it went out (`BodyBook`) and how he got it. */
      y?: number;
      vel?: [number, number];
      line?: number;
      toward?: [number, number, number];
      got?: GotBook;
    }
  /** A try as it leaves his hands: the defender most on it (-1: nobody) and how much of the rim
   *  the defense's hands and bodies take from him (`cover`, 0 to 1: engine contest). */
  | {
      t: 'contest';
      by: number;
      on: number;
      cover: number;
      /** Each man's body and hands on it as it goes (slot, press, hands), for the book. */
      hands?: [number, number, number][];
      /** Each man of theirs at it, for the book (engine jumpsAt): slot, his call, how late his
       *  hand gets to his swing's middle (s), his feet from the shooter's (m), how high he is (m),
       *  his hand into the ball (m), his hand from the shooter's arm (m), and the gap between
       *  their bodies where he lands (m). */
      jumps?: [number, string, number, number, number, number, number, number][];
      /** The shot as it goes, for the book: its make chance with the cover on it, his speed
       *  (m/s), off the dribble (1), the knock on him, his steadiness, and a fingertip on it (1). */
      went?: {
        chance: number;
        body: number;
        dribble: number;
        knock: number;
        steady: number;
        tip: number;
      };
    }
  /** A person's release, and how it was timed (the meter's flash). */
  | { t: 'release'; by: number; grade: Release }
  /** A dribble move that left his man a step behind. */
  | { t: 'beat'; by: number; on: number }
  /** A call made from the controls. */
  | { t: 'call'; team: string; call: string }
>;

// ---------------------------------------------------------------------------------------------
// What a person hands the engine (core.ts Input)

/** Buttons, as bits (core.ts Input.held). The screen maps keys, gamepad buttons and touch to
 *  these; the same bit means one thing on offense and another on defense where the two never
 *  meet (shoot and steal never share a possession). */
export const HOOPS_BUTTON = {
  /** Shoot: hold and let go at the top of the jump. A tap is a pump fake; driving to the rim,
   *  a layup, with sprint a dunk, with the move direction a euro step or hop step. */
  shoot: 1 << 0,
  /** Pass to the man the stick points at; with a target button, to that man. */
  pass: 1 << 1,
  /** Lob it: an alley-oop when a teammate is cutting to the rim, a lob pass otherwise. */
  lob: 1 << 2,
  sprint: 1 << 3,
  /** Change to the player nearest the ball on defense. */
  switch: 1 << 4,
  /** Dribble moves, each fired by the screen from the device's own gesture. */
  crossover: 1 << 5,
  spinMove: 1 << 6,
  stepBack: 1 << 7,
  /** A bounce pass, aimed like a pass. */
  bounce: 1 << 8,
  hesitation: 1 << 9,
  /** Stance: protect the ball or post up with it; slide, deny or box out on defense. */
  stance: 1 << 10,
  /** Call for a ball screen: from the nearest big, or held with a target button, from him. */
  screen: 1 << 11,
  /** Pass to (with sprint, lob to) teammate 1–4; on defense, take defender 1–4. Teammates are
   *  numbered by slot, leaving out the person's own player (hoops-engine.ts `targets`). */
  target1: 1 << 12,
  target2: 1 << 13,
  target3: 1 << 14,
  target4: 1 << 15,
  /** Defense: reach for a steal. */
  steal: 1 << 16,
  /** Defense: jump to block or contest; anyone: go up for a rebound. */
  jump: 1 << 17,
  /** Defense: plant and take a charge. */
  charge: 1 << 18,
  /** Defense: foul the ball handler on purpose. */
  foul: 1 << 19,
  /** Hands up in the passing lane or on a shooter without jumping. */
  handsUp: 1 << 20,
  /** Call a timeout: with the ball, or at a dead ball. */
  timeout: 1 << 21,
  betweenLegs: 1 << 22,
  behindBack: 1 << 23,
  /** Rhythm dribbles standing: the next move comes out quicker. */
  sizeUp: 1 << 24,
  /** Defense: send the nearest helper to trap the ball while held. */
  double: 1 << 25,
} as const;
export type HoopsButton = keyof typeof HOOPS_BUTTON;

// ---------------------------------------------------------------------------------------------
// Play sets: what every player does on a set or in a defense. The playbook track fills these in;
// the engine runs them. The ratings sim reads its summary from the same sets, so there is one
// playbook.

/** A spot on the half court the team attacks: x meters out from the rim's baseline, z across
 *  (toward the strong side when the set is flipped). */
export type CourtSpot = { x: number; z: number };

/** The five places on the floor, by job in the set: 1 the point through 5 the center. */
export type Spot5 = 1 | 2 | 3 | 4 | 5;

/** One player's action in a step of a set. */
export type HoopsAction =
  | { do: 'move'; to: CourtSpot }
  | { do: 'cut'; to: CourtSpot; kind: 'back' | 'curl' | 'flare' | 'basket' | 'v' | 'shallow' }
  | {
      do: 'screen';
      for: Spot5;
      at: CourtSpot;
      kind: 'ball' | 'down' | 'back' | 'flare' | 'cross' | 'stagger';
    }
  | { do: 'roll' | 'pop'; to: CourtSpot }
  | { do: 'hand-off'; to: Spot5 }
  | { do: 'post'; block: 'low' | 'high' }
  | { do: 'pass'; to: Spot5 }
  | { do: 'drive'; side: -1 | 1 }
  | { do: 'space'; to: CourtSpot }
  | { do: 'crash' }
  | { do: 'get-back' };

/** What starts a step: the men of the step before getting where it sent them, a pass to a spot,
 *  the screen arriving, or a read (the defender going under, switching, helping, the pass to a man
 *  coming open or being taken away). */
export type HoopsTrigger =
  | { on: 'start' }
  | { on: 'arrived' }
  | { on: 'pass-to'; spot: Spot5 }
  | { on: 'screen-set'; by: Spot5 }
  | { on: 'read'; of: Spot5; sees: 'switch' | 'help' | 'denied' | 'open' };

export type HoopsStep = { when: HoopsTrigger; actions: Partial<Record<Spot5, HoopsAction>> };

/**
 * An inbound play under the basket or from the side, in the front court: where the four men
 * without the ball line up and where each goes on the count, in court terms with the ball's side
 * as +z. The four are taken in spot order, leaving out the inbounder.
 */
export type HoopsInbound = {
  id: string;
  name: string;
  from: 'baseline' | 'side';
  start: [CourtSpot, CourtSpot, CourtSpot, CourtSpot];
  /** Each man's moves in order: on the slap, or once the move `after` (an index here) has got
   *  where it was going (a screen once it is set); a screen holds its spot. */
  moves: { who: 0 | 1 | 2 | 3; to: CourtSpot; screen?: boolean; after?: number }[];
};

/** An offensive set: where the five start and the steps that follow, with branches by read. */
export type HoopsSet = {
  id: string;
  name: string;
  /** Where each spot starts. */
  start: Record<Spot5, CourtSpot>;
  steps: HoopsStep[];
  /** Who the set wants the shot for, best first. */
  looks: Spot5[];
  /** What it is drawn against: a man defense or a zone. */
  against: 'man' | 'zone';
  summary: { family: string; shot: 'three' | 'mid' | 'rim' | 'post'; complexity: number };
};

/** A defense: man with its rules, a zone with its spots, or a press with its traps. */
export type HoopsDefense = {
  id: string;
  name: string;
  kind: 'man' | 'zone' | 'press';
  /** Man: how to play screens and how far help comes. */
  screens?: 'switch' | 'over' | 'under' | 'hedge' | 'ice' | 'drop' | 'trap';
  help?: 'pack' | 'standard' | 'deny';
  /** Zone: each spot's home (2-3, 3-2, 1-3-1), on the half court. */
  zone?: Record<Spot5, CourtSpot>;
  /** A matchup zone: each man takes the player in his area as man to man until he leaves it. */
  matchup?: boolean;
  /** Press: full or three-quarter court, where it traps, and when it falls back. */
  press?: {
    depth: 'full' | 'three-quarter' | 'half';
    traps: CourtSpot[];
    fallBack: HoopsDefense['id'];
  };
  summary: { family: string; pressure: number; complexity: number };
};

// ---------------------------------------------------------------------------------------------
// One stretch, from the game to the engine and back

export type Restart =
  | 'tip'
  | 'inbound-baseline'
  | 'inbound-side'
  | 'inbound-backcourt'
  | 'after-make'
  | 'free-throw';

/** A team's calls: the set for its next half-court possession, its defense, and the sets its
 *  staff call from after that. A person can change any of them from the controls, and add the
 *  coverage on ball screens, how tight the help plays, the pace and the player the sets go to;
 *  left out, the defense's own rules and the staff's read stand. */
export type Calls = {
  set: string;
  defense: string;
  /** The call sheet: the sets the staff runs, called in turn (hoops-ai.ts callSet). */
  sets: string[];
  /** Overrides the defense's screen coverage. */
  coverage?: NonNullable<HoopsDefense['screens']>;
  /** Overrides the defense's help rule: pack is Back Off, deny is Deny. */
  pressure?: NonNullable<HoopsDefense['help']>;
  pace?: 'push' | 'normal' | 'milk';
  /** The staff's tempo: the possessions a game its style plays at (hoops/types.ts HStyle.pace).
   *  A faster team brings it up quicker and looks for its shot sooner. */
  tempo: number;
  /** The spot the sets look for first. */
  goTo?: Spot5;
  /** Who guards whom: each defender's spot to the spot of the man he takes. Left out, spot
   *  guards spot. */
  matchups?: Partial<Record<Spot5, Spot5>>;
  /** The other team's spots to face-guard (denied everywhere) and to sag off (left to shoot). */
  faceGuard?: Spot5[];
  sagOff?: Spot5[];
  /** What each man of the staff's five gives it over the man of its bench who stands in for him,
   *  a trip each way (hoops-ai.ts ratedSwap): what fouling out costs it a trip. */
  edges?: Record<string, number>;
};
/** A staff's verdict on a swap (hoops-ai.ts verdictOf): its chance of winning with
 *  the man coming in less with the man it has (`gain`); `settled` when neither moves it (a game
 *  decided either way); and what decided it. */
export type SwapVerdict = {
  out: string;
  in: string;
  gain: number;
  settled: boolean;
  why: 'tired' | 'fouls' | 'better';
};
export const COVERAGES = ['switch', 'hedge', 'drop', 'over', 'under', 'ice', 'trap'] as const;
export const PRESSURES = ['pack', 'standard', 'deny'] as const;
export const PACES = ['push', 'normal', 'milk'] as const;

/**
 * How a trip begins: inbounding after the other team scored (`make`), off its missed shot
 * (`board`), with the ball taken off it in play (`steal`), or from a dead ball it lost otherwise
 * (`dead`: out of bounds, a violation, an offensive foul, the opening tip).
 */
export type Start = 'make' | 'board' | 'steal' | 'dead';
export const STARTS: readonly Start[] = ['make', 'board', 'steal', 'dead'];

/** Everything the engine needs to play from a restart to the next dead ball. */
export type StretchSetup = {
  restart: Restart;
  /** The game tick the stretch starts on: the tick the last one ended on (core.ts). */
  tick: number;
  /** The stretch's own luck, from the game seed and the stretch number. */
  seed: string;
  /** The game's seed: what lasts the whole game (how each man reads another, engine `glance`). */
  game: string;
  home: string;
  away: string;
  /** The team putting the ball in play (the shooter's team on a free throw). */
  ball: string;
  /** Where the restart happens, in the inbounding team's court terms (CourtSpot: x out from the
   *  baseline it attacks, so the baseline it defends is x = COURT.w): the spot the ball went
   *  out, or the line for free throws. After a make it is on the baseline the team defends. The
   *  inbounder stands just outside the line nearest the spot. */
  at: CourtSpot;
  /** Free throws to shoot, and by whom (a player id). After a technical or a flagrant foul they
   *  are shot with the lane empty and play then goes on with `then` (a restart in its team's
   *  court terms) whether the last goes in or not. */
  freeThrows?: {
    shooter: string;
    count: 1 | 2 | 3;
    oneAndOne: boolean;
    then?: { restart: 'inbound-side' | 'inbound-baseline'; ball: string; at: CourtSpot };
    /** A free throw of these was goaltended: the team owed a Class B technical's free throw
     *  once they are shot (shot before `then`). */
    owed?: string;
  };
  /** A jump ball again for a held ball before the arrow is set: the two men tied up jump it
   *  (player ids). Otherwise each team's man who gets his hand highest jumps. */
  jumpers?: string[];
  attack: Record<string, 1 | -1>;
  period: number;
  clock: number;
  /** Whether the game clock is running as the stretch starts: the last stretch's
   *  `after.clockRuns`, decided by the rule when the ball went dead (after a made basket it runs,
   *  except in the last minute of the second half and of overtime). False after a whistle, a
   *  timeout or a new period: it starts when the ball is touched in bounds. */
  clockRuns: boolean;
  shotClock: number;
  /** Seconds of the ten-second count already used in the backcourt when the same team keeps
   *  the ball for a backcourt throw-in (a timeout, a ball knocked out by the defense); 0 for a
   *  new count. */
  backcourt?: number;
  score: Record<string, number>;
  teamFouls: Record<string, number>;
  /** Each player's fouls so far (player id to fouls). */
  fouls: Record<string, number>;
  /** Each player's Flagrant 1 fouls so far (a third disqualifies him); none when absent. */
  flagrants?: Record<string, number>;
  /** The five on the floor for each team, by spot, with their energy (0–1: stamina tonight). */
  lineups: Record<
    string,
    { player: HPlayer; pos: Pos; spot: Spot5; number: number; energy: number }[]
  >;
  /** Each team's men on the bench who can still play, with their energy: the men its staff
   *  weighs a swap with (hoops-ai.ts staffSwap). */
  bench: Record<string, { player: HPlayer; pos: Pos; number: number; energy: number }[]>;
  /** Seconds each player has played so far (player id to seconds). */
  played: Record<string, number>;
  /** Each team's called set and defense, and the call sheet its staff call the next sets from
   *  as play goes on (hoops-plays.ts callSheet). */
  calls: Record<string, Calls>;
  /** Schools a person controls on this device or over the wire. Everyone else is the engine's. */
  people: string[];
  /** Timeouts each team has left; a team with none can't call one. */
  timeouts?: Record<string, number>;
  /** The team the possession arrow points to, for a held ball ('' before the tip). */
  arrow?: string;
  /** Of those, the schools whose person has idle help on: a defender he stops steering is played
   *  by the AI until he moves again. */
  idleHelp?: string[];
  /**
   * The stretch before as it ended (its result's `last`), for a restart with no break in play
   * (after a made basket, a sideline or baseline inbound, free throws). Every player carries on
   * exactly as the engine left him: spot, facing, lift, move, cursor, instance, blend and the
   * markers already fired, so nothing jumps and nothing fires twice. The restart decides the
   * ball: it goes to the team in `ball` at `at` on a new segment, and the inbounder or shooter
   * walks there in the `set` phase, as do players lining the lane for free throws. Absent after a
   * timeout, a substitution or a new period: then players start in their set spots and the
   * screen cuts to the new picture.
   */
  from?: Carry;
};

/** What a quick restart carries across: the last frame, for the screen to draw from, and every
 *  player's body and move as the engine left them. */
export type Carry = { frame: HoopsFrame; bodies: Mover[] };

/**
 * How the stretch ended. Credits use the box score's stat slots (hoops/types.ts PTS, FGA, AST,
 * and so on), so the box score, standings and recap read a live stretch and a simmed game alike.
 */
export type StretchResult = {
  /** [player id, stat slot, amount] for everything the stretch produced. */
  credits: [string, number, number][];
  /** [school, stat slot, amount] for what no one man is credited with (a team turnover). */
  teamCredits: [string, number, number][];
  /** Seconds off the game clock. */
  seconds: number;
  /** Each player's energy after the stretch (player id to 0–1). */
  energy: Record<string, number>;
  /** What happens next: the restart, who has the ball and where. */
  next: Pick<StretchSetup, 'restart' | 'ball' | 'at' | 'freeThrows' | 'jumpers'> | null;
  /** The game state after the stretch, so the next setup is built from it and never re-derived. */
  after: Pick<
    StretchSetup,
    | 'period'
    | 'clock'
    | 'clockRuns'
    | 'shotClock'
    | 'backcourt'
    | 'score'
    | 'teamFouls'
    | 'fouls'
    | 'flagrants'
  >;
  /** How the stretch ended, for a quick restart (StretchSetup.from). */
  last: Carry;
  /** The period ended on this stretch. */
  periodOver: boolean;
  /** The team whose timeout ended the stretch, or ''. */
  timeout: string;
  /** The team that won the opening tip on this stretch, or ''. */
  tip: string;
  /** A held ball on this stretch went the arrow's way: the arrow turns. */
  arrowed: boolean;
  /** Whether substitutes may come in at the dead ball it ended on, by the rules (a timeout or a
   *  break lets them in besides). */
  subs: boolean;
  /** Each team's calls for the next stretch: the staff has called its next set. */
  calls: Record<string, Calls>;
  /** Each team's staff's verdicts on the swaps it finished reading at this dead ball (one for
   *  each man of its five), if it did. */
  swaps: Record<string, SwapVerdict[] | null>;
};

/** Basketball's live engine: one stretch from a restart to the next dead ball. */
export type HoopsLiveEngine = C.LiveEngine<StretchSetup, HoopsFrame, HoopsEvent, StretchResult>;
