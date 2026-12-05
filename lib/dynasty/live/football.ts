// The football live game contract, on the shared core (core.ts): one snap at a time, with all
// 22 players moving, blocking, covering and tackling, and a person controlling any player on
// their side. This file adds football's moves, buttons, playbook and the snap in and out.
//
// Units: yards and seconds. Positions are field coordinates, the same ones the broadcast stadium
// uses (FIELD in broadcast.ts): x runs down the field with 0 at midfield and ±50 the goal lines,
// z runs across it with 0 the middle and ±FIELD.width/2 the sidelines.
import type { Athlete, PlayEvent } from '../football';
import type { Adjust } from '../presnap';
import type { Weather } from '../weather';
import type { SideSeen } from './football-value';
import * as C from './core';
import { loop, once, pair, type Align, type Anchor, type MoveDef } from './core';
import { variant } from './pose-history';

export const METRES_PER_YARD = 0.9144; // @rule: the yard's definition

// ---------------------------------------------------------------------------------------------
// Where the ball sits in a player's hands (core.ts Anchor), in yards from his root.

export const ANCHORS = {
  'carry-right': { at: [0.12, 1.15, 0.22], hand: 'right' },
  'carry-left': { at: [0.12, 1.15, -0.22], hand: 'left' },
  'two-hands-chest': { at: [0.3, 1.25, 0], hand: 'both' },
  'two-hands-high': { at: [0.2, 2.15, 0], hand: 'both' },
  'throw-set': { at: [-0.05, 1.75, 0.25], hand: 'right' },
  'snap-ground': { at: [0.25, 0.12, 0], hand: 'right' },
  'handoff-pocket': { at: [0.45, 1.1, 0], hand: 'both' },
  'hold-spot': { at: [0.55, 0.25, 0.1], hand: 'right' },
  'handoff-take': { at: [0.15, 1.1, 0], hand: 'both' },
  'throw-release': { at: [0.35, 2, 0.3], hand: 'right' },
  'snap-release': { at: [-0.35, 0.5, 0], hand: 'right' },
  'pitch-release': { at: [0.45, 1, 0.35], hand: 'both' },
  'punt-drop': { at: [0.55, 1.12, 0], hand: 'both' },
  'punt-strike': { at: [0.55, 0.8, 0], hand: 'both' },
  'two-hands-low': { at: [0.45, 0.55, 0], hand: 'both' },
  'over-shoulder': { at: [0.1, 1.45, 0.3], hand: 'both' },
  // one hand out to his side for a ball two can't get to: the arm straight out from the
  // shoulder, the ball in the palm
  'one-hand': { at: [0.25, 1.6, 0.75], hand: 'right' },
  'spike-release': { at: [0.45, 1.3, 0.2], hand: 'right' },
  // a man on the ground with a loose ball covered up under him
  'ground-cover': { at: [0.3, 0.15, 0], hand: 'both' },
} satisfies Record<string, Anchor>;
/**
 * How the game clock goes on after a snap, the college way: it keeps running (a carrier tackled
 * in bounds), starts again on the referee's ready signal (out of bounds before the last two
 * minutes of a half, a first down inside them, a foul), or waits for the next snap (an
 * incompletion, a score, a change of possession, out of bounds inside the last two minutes).
 * `as-was`: a foul before the snap leaves it as it stood, running from the ready signal if it was
 * running, else from the snap.
 */
export type ClockStart = 'running' | 'ready' | 'snap' | 'as-was';
export type AnchorName = keyof typeof ANCHORS;

// How tacklers, blockers and the handoff line up (core.ts Align). The partner's root is at
// `offset` from this player's root; `facing` is his facing relative to this player's.
const FRONT: Align = {
  offset: [0.8, 0, 0],
  facing: Math.PI,
  distance: 0.7,
  angle: 1.0,
  closing: 14,
  broken: ['missed-tackle', 'stumble'],
};
const BEHIND: Align = {
  offset: [0.8, 0, 0],
  facing: 0,
  distance: 0.7,
  angle: 1.0,
  closing: 8,
  broken: ['missed-tackle', 'stumble'],
};
const SIDE: Align = {
  offset: [0.7, 0, 0],
  facing: Math.PI / 2,
  distance: 0.7,
  angle: 1.0,
  closing: 12,
  broken: ['missed-tackle', 'stumble'],
};
const DIVE: Align = {
  offset: [1.6, 0, 0],
  facing: Math.PI,
  distance: 0.5,
  angle: 0.8,
  closing: 10,
  broken: ['missed-tackle', 'stumble'],
};
const ENGAGE: Align = {
  offset: [0.7, 0, 0],
  facing: Math.PI,
  distance: 0.5,
  angle: 1.1,
  closing: 8,
  broken: ['shed', 'stumble'],
};
export const PASS_BLOCK_STRIKE = { ticks: 18, contact: 8 };
export const PASS_BLOCK_STRIDE = 27;
const BLOCK_STEP = { ticks: 40, cycleSpeed: 1.5 };
const HELP_UP: Align = {
  offset: [0.8, 0, 0],
  facing: Math.PI,
  distance: 0.18,
  angle: 0.32,
  closing: 2,
};
const HELP_UP_TIMING = { ticks: 46, contact: 20 };
const CUT: Align = { offset: [0.9, 0, 0], facing: Math.PI, distance: 0.4, angle: 0.8, closing: 6 };
const HANDOFF: Align = {
  offset: [0.45, 0, -0.15],
  facing: Math.PI / 2,
  distance: 0.3,
  angle: 0.8,
  closing: 6,
};

// ---------------------------------------------------------------------------------------------
// Moves: football's animation clip list, with their motion data (core.ts). Contact markers on
// a pair sit on the same tick in both moves, and a handoff's transfer moves holder, controller
// and anchor in one tick once both players' anchors meet.

/** Durations are first targets in ticks (60 a second); the animation track tunes them once. */
/** The most ticks a receiver holds his hands out waiting on a ball still coming to him (a
 *  second): past it the ball has gone by or come down. */
const CATCH_WAIT = 60;
/** A carrier going down (`tackled-*`, `sacked`, `stripped`, `shoved-out`): the ball in his arm
 *  at the hit, and on the ground under him by the end of the fall. */
const FALL_BALL = (contact: number, ticks: number): [number, string][] => [
  [contact, 'carry-right'],
  [ticks, 'ground-cover'],
];
// Both roles reach contact together. The grapple advances this shared phase as the
// carrier leans into the hold, then releases it when the bodies commit to a fall.
function tackleTiming(contact: number, ticks: number) {
  return { markers: { contact }, hold: [contact, ticks] as [number, number], holdMax: Infinity };
}
function tackleFall(ticks: number, contact: number, sided = false) {
  return once(ticks, sided, { ...tackleTiming(contact, ticks), ball: FALL_BALL(contact, ticks) });
}
export const MOVES = {
  // Before the snap
  huddle: loop(),
  'break-huddle': once(30),
  'stance-three': loop(),
  'stance-two': loop(),
  'stance-qb-center': loop(),
  'stance-qb-gun': loop(),
  'stance-receiver': loop(),
  'stance-back': loop(),
  'stance-linebacker': loop(),
  'stance-db': loop(),
  'stance-press': loop(),
  'stance-kicker': loop(),
  'stance-holder': loop(),
  'stance-returner': loop(),
  /** Pointing out a protection or a coverage change. */
  'call-out': once(45),
  shift: once(40, true),

  // Moving (all blend by speed, with or without the ball)
  idle: loop(),
  walk: loop(false, { ticks: 70, cycleSpeed: 1.6, rates: [0.6, 1.8] }),
  jog: loop(false, { ticks: 40, cycleSpeed: 4, rates: [0.7, 1.4] }),
  run: loop(false, { ticks: 32, cycleSpeed: 6.5, rates: [0.75, 1.3] }),
  sprint: loop(false, { ticks: 28, cycleSpeed: 9, rates: [0.8, 1.3] }),
  backpedal: loop(false, { ticks: 36, cycleSpeed: 3.5, rates: [0.5, 1.5] }),
  shuffle: loop(true, { ticks: 36, cycleSpeed: 2.5, rates: [0.5, 1.5] }),
  /** The cross-over turn a defensive back makes to run with a receiver. Made in stride: he
   *  steers on through it (his body limits the turn and the speed), and can leave it to play
   *  the ball or make a tackle. */
  'turn-run': once(14, true, { cancelUntil: 14 }),
  /** A hard plant and change of direction, made in stride like the turn. */
  cut: once(10, true, { cancelUntil: 10 }),
  stumble: once(30),
  /** Startled out of his stance by a man who moved (or moving himself early): the jerk and the
   *  catch of himself, his feet back under him. */
  flinch: once(20),
  /** A carrier's stutter: chopped feet for a beat to freeze the man in front of him or let a
   *  block set, then on. His feet keep him moving; the plant is where he can go again. */
  hesitation: once(14, false, { markers: { plant: 9 }, cancelUntil: 0 }),
  /** The ball moved to the other arm in stride (the arm away from the men coming at him). */
  'tuck-left': once(10, false, { ball: [[8, 'carry-left']], cancelUntil: 10 }),
  'tuck-right': once(10, false, { ball: [[8, 'carry-right']], cancelUntil: 10 }),

  // The snap and the exchange
  snap: once(10, false, {
    markers: { release: 4 },
    ball: [
      [0, 'snap-ground'],
      [4, 'snap-release'],
    ],
  }),
  'long-snap': once(14, false, {
    markers: { release: 6 },
    ball: [
      [0, 'snap-ground'],
      [6, 'snap-release'],
    ],
  }),
  'take-snap': once(10, false, { markers: { secure: 5 }, ball: [[5, 'two-hands-chest']] }),
  // his hands out at his chest for a snap, as far as he can take one without leaving his spot
  'catch-snap': once(12, false, {
    markers: { secure: 4 },
    reach: [{ from: 0, to: 8, at: [0.3, 1.25, 0], radius: 0.75 }],
    ball: [[4, 'two-hands-chest']],
  }),
  dropback: loop(false, { ticks: 36, cycleSpeed: 3, rates: [0.6, 1.4] }),
  'handoff-give': pair(16, 'handoff-take', true, {
    markers: { transfer: 8 },
    ball: [
      [0, 'two-hands-chest'],
      [4, 'handoff-pocket'],
      [8, 'handoff-pocket'],
    ],
    align: HANDOFF,
  }),
  'handoff-take': once(16, true, {
    markers: { transfer: 8 },
    // his arms open at his belly, and the passer's arms bring the ball the rest of the way
    reach: [{ from: 6, to: 10, at: [0.15, 1.1, 0], radius: 0.75 }],
    ball: [
      [8, 'handoff-take'],
      [14, 'carry-right'],
    ],
  }),
  /** Play action and an option keep: the ball goes out to the back's belly and comes back. */
  'fake-handoff': once(18, false, {
    ball: [
      [0, 'two-hands-chest'],
      [7, 'handoff-pocket'],
      [14, 'two-hands-chest'],
    ],
  }),
  pitch: once(14, true, {
    markers: { release: 7 },
    ball: [
      [0, 'two-hands-chest'],
      [7, 'pitch-release'],
    ],
    cancelUntil: 6,
  }),
  // his arms reach for a pitch all round him, out to their length, back as well as ahead
  'catch-pitch': once(12, false, {
    markers: { secure: 5 },
    reach: [{ from: 0, to: 8, at: [0, 1.1, 0], radius: 1.0 }],
  }),
  'option-keep': once(12, false, {
    ball: [
      [0, 'handoff-pocket'],
      [10, 'carry-right'],
    ],
  }),

  // Throwing
  throw: once(24, false, {
    markers: { release: 14 },
    ball: [
      [0, 'two-hands-chest'],
      [6, 'throw-set'],
      [14, 'throw-release'],
    ],
    cancelUntil: 12,
    hold: [6, 10],
    holdMax: 30,
  }),
  'throw-run': once(22, true, {
    markers: { release: 12 },
    ball: [
      [0, 'two-hands-chest'],
      [5, 'throw-set'],
      [12, 'throw-release'],
    ],
    cancelUntil: 10,
  }),
  'throw-away': once(20, false, {
    markers: { release: 11 },
    ball: [
      [0, 'throw-set'],
      [11, 'throw-release'],
    ],
  }),
  'pump-fake': once(18),
  /** The throws by kind: the same arm to the release (the reads time every throw by it), the
   *  ball's flight set by how he lets it go, the follow-through his own. A touch throw opens up
   *  and floats it; a lob lifts it high over the coverage, the arm finishing up. */
  'throw-touch': once(26, false, {
    markers: { release: 14 },
    ball: [
      [0, 'two-hands-chest'],
      [6, 'throw-set'],
      [14, 'throw-release'],
    ],
    cancelUntil: 12,
    hold: [6, 10],
    holdMax: 30,
  }),
  'throw-lob': once(30, false, {
    markers: { release: 14 },
    ball: [
      [0, 'two-hands-chest'],
      [6, 'throw-set'],
      [14, 'throw-release'],
    ],
    cancelUntil: 12,
    hold: [6, 10],
    holdMax: 30,
  }),
  /** Off his back foot with a man on him: no step into it, the body falling away as the arm
   *  comes through. The same arm to the release; he goes down off it. */
  'throw-off-platform': once(26, true, {
    markers: { release: 14 },
    ball: [
      [0, 'two-hands-chest'],
      [6, 'throw-set'],
      [14, 'throw-release'],
    ],
    cancelUntil: 12,
  }),
  spike: once(30, false, {
    markers: { release: 12 },
    ball: [
      [0, 'two-hands-chest'],
      [12, 'spike-release'],
    ],
  }),
  kneel: once(40),

  // Catching. A catch on his feet holds its hands out (`hold`, before the hands close) while the
  // ball is still coming to him: started early, he waits on it rather than closing on nothing
  'catch-chest': once(12, false, {
    markers: { secure: 6 },
    reach: [{ from: 0, to: 8, at: [0.35, 1.2, 0], radius: 0.75 }],
    ball: [[6, 'two-hands-chest']],
    hold: [3, 5],
    holdMax: CATCH_WAIT,
  }),
  'catch-high': once(18, false, {
    markers: { secure: 9 },
    reach: [{ from: 2, to: 12, at: [0.2, 2.1, 0], radius: 0.7 }],
    ball: [[9, 'two-hands-high']],
    hold: [5, 8],
    holdMax: CATCH_WAIT,
  }),
  'catch-low': once(16, false, {
    markers: { secure: 8 },
    hold: [4, 7],
    holdMax: CATCH_WAIT,
    reach: [{ from: 2, to: 11, at: [0.45, 0.55, 0], radius: 0.7 }],
    ball: [
      [8, 'two-hands-low'],
      [15, 'two-hands-chest'],
    ],
  }),
  /** Over the shoulder, running away from the throw: the ball comes down over his near side. */
  'catch-shoulder': once(16, true, {
    markers: { secure: 8 },
    hold: [4, 7],
    holdMax: CATCH_WAIT,
    reach: [{ from: 2, to: 11, at: [0.1, 1.45, 0.3], radius: 0.7 }],
    ball: [
      [8, 'over-shoulder'],
      [15, 'two-hands-chest'],
    ],
  }),
  'catch-leap': once(30, false, {
    markers: { leave: 6, secure: 15, land: 26 },
    reach: [{ from: 8, to: 20, at: [0.2, 2.6, 0], radius: 0.7 }],
    ball: [
      [15, 'two-hands-high'],
      [26, 'two-hands-chest'],
    ],
  }),
  'catch-dive': once(36, true, {
    markers: { leave: 4, secure: 16, land: 22 },
    reach: [{ from: 14, to: 20, at: [1.02, 0.66, 0], radius: 0.32 }],
    root: {
      path: [
        [0, 0, 0],
        [22, 2.2, 0],
      ],
      slack: 0.4,
    },
    ball: [
      [26, 'two-hands-low'],
      [32, 'ground-cover'],
    ],
  }),
  'catch-sideline': once(30, true, {
    markers: { secure: 12 },
    hold: [8, 11],
    holdMax: CATCH_WAIT,
    reach: [{ from: 6, to: 16, at: [0.35, 1.5, 0.3], radius: 0.65 }],
    ball: [[12, 'two-hands-chest']],
  }),
  /** A catch on the run: hands out in stride, no wait on it, the ball into his arm as his feet
   *  carry on. */
  'catch-run': once(10, true, {
    markers: { secure: 6 },
    reach: [{ from: 0, to: 8, at: [0.35, 1.2, 0], radius: 0.75 }],
    ball: [
      [6, 'two-hands-chest'],
      [10, 'carry-right'],
    ],
  }),
  /** One hand out to his side for a ball two hands can't get to, pulled in after. */
  'catch-one-hand': once(18, true, {
    markers: { secure: 9 },
    reach: [{ from: 3, to: 12, at: [0.25, 1.6, 0.75], radius: 0.4 }],
    ball: [
      [9, 'one-hand'],
      [17, 'two-hands-chest'],
    ],
  }),
  /** A ball off his hands still over them: his eyes on it, his hands after it again. */
  bobble: once(8, false, { cancelUntil: 8 }),
  /** The second go at a ball he bobbled: hands to it wherever it is in front of him. */
  'catch-juggle': once(14, false, {
    markers: { secure: 7 },
    reach: [{ from: 0, to: 10, at: [0.3, 1.35, 0], radius: 0.65 }],
    ball: [[7, 'two-hands-chest']],
  }),
  drop: once(20),
  /** Two players going up for the same ball. */
  'jump-ball': once(30, false, {
    markers: { leave: 6, secure: 15, land: 26 },
    reach: [{ from: 8, to: 20, at: [0.2, 2.7, 0], radius: 0.75 }],
    ball: [[15, 'two-hands-high']],
  }),
  /** Playing through the hands: a defender knocks the ball away at contact, chopping down
   *  through the receiver's hands on a ball at his chest or below. */
  swat: once(16, true, {
    markers: { contact: 8 },
    reach: [{ from: 4, to: 11, at: [0.45, 1.05, 0.3], radius: 0.75 }],
  }),
  /** Up at a ball over the receiver's head. */
  'swat-high': once(16, true, {
    markers: { contact: 8 },
    reach: [{ from: 4, to: 11, at: [0.45, 2.1, 0.3], radius: 0.7 }],
  }),
  'dive-ball': once(36, true),
  'scoop-ball': once(20),
  /** A cover man on a punt nobody fielded: down over it and a hand on it, dead where he has it. */
  'down-punt': once(24, false, { markers: { secure: 10 }, ball: [[10, 'two-hands-low']] }),

  // Ball carrier moves
  juke: once(16, true, {
    markers: { plant: 5 },
    root: {
      path: [
        [0, 0, 0],
        [5, 0.8, 0],
        [16, 2.2, 1.4],
      ],
      slack: 0.3,
    },
  }),
  spin: once(24, true, {
    markers: { plant: 6 },
    root: {
      path: [
        [0, 0, 0],
        [24, 2.5, 0.8],
      ],
      slack: 0.3,
    },
  }),
  'stiff-arm': once(22, true, {
    markers: { contact: 8 },
    reach: [{ from: 4, to: 14, at: [0.7, 1.3, 0.4], radius: 0.5 }],
  }),
  truck: once(20),
  /** Up over a man at his legs: half a second in the air, as high as his spring takes him. */
  hurdle: once(36, false, { markers: { leave: 4, land: 34 } }),
  'dive-forward': once(30, false, {
    markers: { leave: 5, land: 18 },
    ball: [
      [5, 'carry-right'],
      [18, 'ground-cover'],
    ],
    root: {
      path: [
        [0, 0, 0],
        [18, 2, 0],
      ],
      slack: 0.2,
    },
  }),
  slide: once(36),
  'protect-ball': loop(false, {
    ticks: 32,
    cycleSpeed: 6.5,
    rates: [0.6, 1.4],
    ball: [[0, 'two-hands-chest']],
  }),
  /** Going out of bounds on purpose. */
  'step-out': once(16, true),

  // Blocking and rushing
  'block-engage': loop(false, {
    ...BLOCK_STEP,
    align: ENGAGE,
    reach: [{ from: 0, to: Infinity, at: [0.5, 1.2, 0], radius: 0.5 }],
  }),
  'block-drive': loop(false, { ...BLOCK_STEP, align: ENGAGE, rates: [0.3, 1.5] }),
  'pass-block-fit': loop(true, { ticks: PASS_BLOCK_STRIKE.ticks, blendIn: 5 }),
  'pass-rush-fit': loop(true, { ticks: PASS_BLOCK_STRIKE.ticks, blendIn: 5 }),
  'pass-block-drive': loop(true, { ticks: PASS_BLOCK_STRIDE, blendIn: 7 }),
  'pass-block-yield': loop(true, { ticks: PASS_BLOCK_STRIDE, blendIn: 7 }),
  'pass-block-release': once(16, true, { blendIn: 8, cancelUntil: 16 }),
  'block-reach': once(18, true),
  'block-pass-set': loop(),
  'block-cut': pair(30, 'cut-down', false, { markers: { contact: 10 }, align: CUT }),
  pancake: pair(36, 'pancaked', false, { markers: { contact: 8 }, align: ENGAGE }),
  // the six rush moves: the hands and upper body beating the blocker's (through him, around the
  // edge, under or over his arms, spinning off him); his legs carry him past the man, at his own
  // speed and push (the AI steering him round, `defense`), never the move's own travel
  'rush-bull': once(22),
  'rush-club': once(18, true),
  'rush-rip': once(18, true),
  'rush-swim': once(18, true),
  'rush-speed': once(20, true),
  'rush-spin': once(24, true),
  // the hands knock the blocker's off while the legs drive on past him: he steers through it
  shed: once(16, true, { cancelUntil: 16 }),
  /** Coverage off the line: a press corner's two-hand punch into the receiver's chest as he
   *  comes off the ball, his feet going with him; the receiver's swipe and rip through the hands
   *  on him, to the side he gets free. */
  'press-jam': once(16, false, {
    markers: { contact: 5 },
    reach: [{ from: 2, to: 9, at: [0.45, 1.3, 0], radius: 0.35 }],
    cancelUntil: 16,
  }),
  'jam-release': once(14, true, { markers: { plant: 7 }, cancelUntil: 14 }),
  /** A beaten cover man's hand on the jersey of the man getting away from him: the reach, the
   *  grab and the tug. */
  'jersey-grab': once(18, true, {
    markers: { contact: 4 },
    reach: [{ from: 2, to: 12, at: [0.5, 1.3, 0.25], radius: 0.3 }],
    cancelUntil: 18,
  }),
  /** A receiver's arm into the man on him as he goes up for the ball, to make room. */
  'push-off': once(8, true, {
    markers: { contact: 4 },
    reach: [{ from: 2, to: 6, at: [0.35, 1.3, -0.3], radius: 0.3 }],
  }),
  'cut-down': once(30, false, { markers: { contact: 10 } }),
  pancaked: once(36, false, { markers: { contact: 8 } }),

  // Tackling: each tackle plays with its ball carrier move
  'tackle-wrap': pair(42, 'tackled-front', false, { ...tackleTiming(8, 42), align: FRONT }),
  'tackle-hit': pair(42, 'tackled-hit', false, { ...tackleTiming(6, 42), align: FRONT }),
  'tackle-dive': pair(40, 'tackled-legs', false, {
    ...tackleTiming(10, 40),
    markers: { leave: 2, contact: 10 },
    align: DIVE,
  }),
  'tackle-behind': pair(42, 'tackled-back', false, { ...tackleTiming(8, 42), align: BEHIND }),
  'tackle-side': pair(40, 'tackled-side', true, { ...tackleTiming(8, 40), align: SIDE }),
  'tackle-shove': pair(30, 'shoved-out', true, { ...tackleTiming(6, 30), align: SIDE }),
  'tackle-sack': pair(42, 'sacked', false, { ...tackleTiming(8, 42), align: FRONT }),
  'tackle-strip': pair(42, 'stripped', false, { ...tackleTiming(8, 42), align: BEHIND }),
  /** A tackler arriving at a play that is already going down. */
  'pile-on': once(30),
  // a carrier taken down: whatever hands he had the ball in (a catch up high, the passer's two
  // hands), it is in his arm by the hit and covered up under him on the ground by the end
  'tackled-front': tackleFall(42, 8),
  'tackled-hit': tackleFall(42, 6),
  'tackled-legs': tackleFall(40, 10),
  'tackled-back': tackleFall(42, 8),
  'tackled-side': tackleFall(40, 8, true),
  'shoved-out': tackleFall(30, 6, true),
  sacked: tackleFall(42, 8),
  stripped: tackleFall(42, 8),
  'missed-tackle': once(30, true),

  // Kicking
  'kick-off': once(30, false, { markers: { contact: 18 } }),
  'kick-onside': once(26, false, { markers: { contact: 15 } }),
  punt: once(30, false, {
    markers: { release: 10, contact: 17 },
    ball: [
      [0, 'two-hands-chest'],
      [10, 'punt-drop'],
      [17, 'punt-strike'],
    ],
  }),
  'kick-field-goal': once(30, false, { markers: { contact: 16 } }),
  /** The holder catches the snap and puts it down; he holds it on the spot (the hold range)
   *  until the kicker gets to it. */
  hold: once(30, false, {
    markers: { secure: 6, release: 14 },
    hold: [8, 12],
    holdMax: 150,
    ball: [
      [6, 'hold-spot'],
      [14, 'hold-spot'],
    ],
  }),
  'fair-catch': once(24),
  'catch-kick': once(20, false, {
    markers: { secure: 10 },
    reach: [{ from: 2, to: 14, at: [0.3, 1.3, 0], radius: 0.7 }],
    ball: [[10, 'two-hands-chest']],
  }),

  // On the ground and after the whistle
  'on-ground': loop(false, { ball: [[0, 'ground-cover']] }),
  'get-up': once(45, false, {
    ball: [
      [0, 'ground-cover'],
      [45, 'carry-right'],
    ],
  }),
  celebrate: once(90),
  'celebrate-big': once(150),
  'celebrate-team': once(120),
  dejected: once(90),
  'help-up': pair(HELP_UP_TIMING.ticks, 'helped-up', true, {
    markers: { contact: HELP_UP_TIMING.contact },
    align: HELP_UP,
  }),
  'helped-up': once(HELP_UP_TIMING.ticks, true, {
    markers: { contact: HELP_UP_TIMING.contact },
    ball: [
      [0, 'ground-cover'],
      [HELP_UP_TIMING.ticks, 'carry-right'],
    ],
  }),
  'jog-off': loop(false, { ticks: 40, cycleSpeed: 4, rates: [0.6, 1.4] }),
} satisfies Record<string, MoveDef>;
export type Move = keyof typeof MOVES;

/** Every ball-carrier half of a tackle, including the special outcomes. */
export const TACKLE_REACTIONS = {
  'tackled-front': 'tackle-wrap',
  'tackled-hit': 'tackle-hit',
  'tackled-legs': 'tackle-dive',
  'tackled-back': 'tackle-behind',
  'tackled-side': 'tackle-side',
  'shoved-out': 'tackle-shove',
  sacked: 'tackle-sack',
  stripped: 'tackle-strip',
} satisfies Partial<Record<Move, Move>>;

export function isTackleReaction(move: string): move is keyof typeof TACKLE_REACTIONS {
  return Object.hasOwn(TACKLE_REACTIONS, move);
}

/** The first chest-wrap take and both sides of a sideline push finish standing. */
export function tackleEndsStanding(move: string, id: string, instance: number) {
  return (
    move === 'tackle-shove' ||
    move === 'shoved-out' ||
    (move === 'tackle-wrap' && variant(id, instance, 3) === 0)
  );
}

export function pairedPassBlockMove(move: string) {
  return (
    move === 'pass-block-fit' ||
    move === 'pass-rush-fit' ||
    move === 'pass-block-drive' ||
    move === 'pass-block-yield'
  );
}

export function blockMove(move: string) {
  return move === 'block-engage' || move === 'block-drive' || pairedPassBlockMove(move);
}

/** The officials' moves, their own body's: standing at their spots, running with the play, and
 *  their signals. */
export const OFFICIAL_MOVES = {
  'official-stand': loop(),
  'official-run': loop(false, { ticks: 34, cycleSpeed: 7, rates: [0.2, 1.2] }),
  /** The flag out of his belt and thrown toward the foul's spot. */
  'flag-throw': once(30, true, { markers: { release: 12 } }),
  /** Both arms straight up. */
  'signal-touchdown': once(90),
  /** Arms swung across each other low, out and back. */
  'signal-incomplete': once(90),
  /** The arm out toward the goal the offense is going to, after the spot. */
  'signal-first-down': once(75, true),
  /** An arm waved over his head: out of bounds, the clock stopped. */
  'signal-stop-clock': once(75),
  /** Palms together over his head. */
  'signal-safety': once(90),
  /** An arm waved side to side over his head, the ball dead behind the goal line. */
  'signal-touchback': once(90),
} satisfies Record<string, MoveDef>;
export type OfficialMove = keyof typeof OFFICIAL_MOVES;

// ---------------------------------------------------------------------------------------------
// What the engine hands the screen every tick

/** One player on one tick. Slots 0–10 are the offense (or kicking team), 11–21 the defense. */
export type PlayerFrame = C.PlayerFrame<Move> & {
  /** Down by contact, out of the play or on the ground. */
  down: boolean;
  /** Authored footwork selected at the start of a running throw. */
  throwFootwork?: ThrowFootwork;
  /** Whether the center hands the snap directly into the quarterback's hands. */
  underCenterSnap?: boolean;
};

const THROW_FOOTWORK = { forward: 0, left: 1, right: 2, retreat: 3 } as const;
export type ThrowFootwork = (typeof THROW_FOOTWORK)[keyof typeof THROW_FOOTWORK];

/** Motion relative to the throw's facing. Travel direction never changes the throwing hand. */
export function runningThrowFootwork(forward: number, right: number): ThrowFootwork {
  if (Math.abs(right) >= Math.abs(forward) && right !== 0)
    return right < 0 ? THROW_FOOTWORK.left : THROW_FOOTWORK.right;
  return forward < 0 ? THROW_FOOTWORK.retreat : THROW_FOOTWORK.forward;
}

export type FootballBallSpin = 'spiral' | 'snap' | 'punt' | 'pitch' | 'tumble';

export type BallFrame = C.BallFrame<
  /** Snap, pass, pitch and kick are in flight; loose is on the ground and live. */
  'held' | 'snap' | 'pass' | 'pitch' | 'kick' | 'loose' | 'dead'
> & {
  /** Spin and its clock for this flight segment, including a restart after a deflection. */
  spin?: { mode: FootballBallSpin; since: number };
};

/** Where the snap stands: the screen picks cameras and graphics from this. */
export type SnapPhase = 'huddle' | 'set' | 'live' | 'whistle' | 'over';

/**
 * A kick under a person's control: the meter the screen draws, run by the engine tick by tick so
 * it plays the same on every device. `aim` while the kicker lines it up; `power` while the button
 * is held (the arc fills); `accuracy` once it is let go (the needle swings back across the band);
 * `struck` once the needle is stopped. Power and the needle are 0 to 1; the needle's center is 0.5.
 */
export type KickMeter = {
  stage: 'aim' | 'power' | 'accuracy' | 'struck';
  /** Where the kick is aimed: field x and z of the landing spot (the uprights' middle on a try). */
  aimX: number;
  aimZ: number;
  power: number;
  /** The power this kick needs to reach its aim. */
  mark: number;
  needle: number;
  /** Half the width of the good band and of the perfect band around the needle's center. */
  band: number;
  perfect: number;
  /** The game rides on the kick (it would tie or win it with a drive or so left, or it was iced). */
  pressure: boolean;
  /** How the strike graded, once struck. */
  grade: 'perfect' | 'good' | 'hook' | 'slice' | 'short' | null;
};

/** Everything on the field on one tick: exactly 22 players, by slot. */
export type Frame = C.BaseFrame<Move, BallFrame['state']> & {
  players: PlayerFrame[];
  ball: BallFrame;
  phase: SnapPhase;
  /** The direction the offense is going: +1 toward +x, -1 toward -x. */
  attack: 1 | -1;
  /** Line of scrimmage and the line to gain, as field x. */
  scrimmage: number;
  toGain: number;
  /** Seconds left on the play clock. */
  playClock: number;
  /** What the snap is: a scrimmage play or one of the kicks. */
  kind: SnapKind;
  /** The side with the ball: the offense or kicking team (0) until it changes hands. */
  poss: 0 | 1;
  /** The offense's eligible receivers by the button that throws to each (target1 first), left
   *  to right across the formation as the quarterback sees it. */
  eligible: number[];
  /** The snap waits on a person: true once the offense is set and the ball can be snapped. */
  ready: boolean;
  /** A route or a job the controlled players should see drawn on the field before the snap:
   *  points in field x and z (a receiver's route, a defender's man or zone landmark). */
  paths: { slot: number; points: [number, number][]; man: number }[];
  /** The kick meter while a person kicks, or null. */
  kick: KickMeter | null;
  /** Where the play stands, for the camera: the ball being snapped and handed off or the read
   *  at the mesh (`mesh`), a passer looking to throw (`pocket`), a pass in the air (`air`), a
   *  runner at the line (`press`, `lane`) or in the open (`open`), a kick in the air (`kick`). */
  read: 'mesh' | 'pocket' | 'air' | 'press' | 'lane' | 'open' | 'kick';
  /** The man running with the ball, or -1 (a passer in the pocket isn't one). */
  carrier: number;
  /** The carrier still taking steps through a wrap, then starting the fall. */
  grapple?: { slot: number; lead: number; fallAt?: number };
  /** The receiver a pass in the air was thrown to, or -1. */
  target: number;
  /** Each player's spot a second from now on what he is doing now (by slot), field x and z. */
  ahead: [number, number][];
  /** The quarterback left the pocket to run or to throw on the move. */
  scramble: boolean;
  /** The defender an option reads (the dive key at the mesh, the pitch key after), or -1. */
  key: number;
  /** The seven officials, in crew order: referee, umpire, down judge, line judge, side judge,
   *  field judge, back judge. */
  officials: OfficialFrame[];
};

/** An official on one tick (`C.OfficialFrame`): where he is, the move he is in and the way a
 *  pointing signal points. */
export type OfficialFrame = C.OfficialFrame<OfficialMove>;

/** Things that happen on a tick, for sound, the crowd, captions, cameras and replays. */
export type LiveEvent = C.Stamped<
  | { t: 'snap' }
  | { t: 'handoff' | 'pitch'; from: number; to: number }
  | { t: 'throw'; from: number; target: number }
  | { t: 'catch' | 'drop' | 'bobble' | 'deflect' | 'interception'; by: number }
  | { t: 'kick'; by: number; kind: 'kickoff' | 'onside' | 'punt' | 'field-goal' }
  | { t: 'block'; by: number; on: number }
  | { t: 'shed' | 'missed-tackle' | 'broken-tackle'; by: number; on: number }
  /** A block over with the ball gone by: the man let go to chase it, not beaten. */
  | { t: 'released'; by: number; on: number }
  | { t: 'big-hit' | 'tackle' | 'sack'; by: number; on: number }
  | { t: 'fumble'; by: number; forcedBy: number }
  | { t: 'recovery'; by: number }
  | { t: 'first-down' | 'touchdown' | 'safety' | 'touchback' | 'out-of-bounds' }
  | { t: 'flag'; foul: string; on: number }
  | { t: 'whistle' }
  | {
      t: 'kick-good' | 'kick-missed' | 'kick-blocked' | 'fair-catch' | 'muff' | 'downed';
      by: number;
    }
  | { t: 'pump-fake' | 'call-ball'; by: number }
  | { t: 'carrier-move'; by: number; move: Move }
  /** A change at the line a person made (PRESNAP): by the offense (0) or the defense (1). */
  | { t: 'presnap'; side: 0 | 1; code: number; arg: number }
>;

// ---------------------------------------------------------------------------------------------
// What a person hands the engine

/** Buttons, as bits (core.ts Input.held). The screen maps keys, gamepad buttons and touch to these. */
export const BUTTON = {
  /** Snap the ball; on defense, dive or tackle; on a kick, kick. */
  action: 1 << 0,
  sprint: 1 << 1,
  /** Change to the player nearest the ball (defense) or cycle (before the snap). */
  switch: 1 << 2,
  juke: 1 << 3,
  spin: 1 << 4,
  stiffArm: 1 << 5,
  truck: 1 << 6,
  hurdle: 1 << 7,
  /** QB slide, or give yourself up. */
  slide: 1 << 8,
  /** Go up for the ball: a catch on offense, a swat or a pick on defense. */
  catch: 1 << 9,
  /** Protect the ball as a carrier; strip it as a tackler. */
  ball: 1 << 10,
  /** Throw to receiver 1–5, or pitch on an option. */
  target1: 1 << 11,
  target2: 1 << 12,
  target3: 1 << 13,
  target4: 1 << 14,
  target5: 1 << 15,
  /** Throw it away. */
  throwAway: 1 << 16,
  /** Pass rush or block moves for a lineman under control. */
  power: 1 << 17,
  finesse: 1 << 18,
  /** Fair catch on a kick. */
  fairCatch: 1 << 19,
  /** With a receiver's button: a touch pass over the first level, or a lob with air under it.
   *  Neither is a bullet. */
  touch: 1 << 20,
  lob: 1 << 21,
  /** The quarterback shows a throw and keeps the ball. */
  pumpFake: 1 << 22,
  /** A possession catch: both hands, tucked at once, no fight for extra yards. `catch` is the
   *  aggressive one that goes up and fights for the ball. */
  secure: 1 << 23,
  /** A receiver under control calls for the ball: the passer looks to him next. */
  callBall: 1 << 24,
} as const;
export type Button = keyof typeof BUTTON;

/**
 * Changes before the snap (core.ts Input.cmd): the code in the high byte, its argument in the
 * low one. The screen builds them with `presnap`; the engine takes one only while the offense is
 * set and only from the side it belongs to.
 */
export const PRESNAP = {
  /** Offense: change the play to the setup's audible list entry `arg` (same formation). */
  audible: 1,
  /** Offense: receiver `arg >> 4` (his icon, 0 to 4) runs hot route `arg & 15` (HOT_ROUTES). */
  hot: 2,
  /** Offense: receiver `arg` (his icon) goes in motion across the formation. */
  motion: 3,
  /** Offense: slide the protection to the left (0) or the right (1). */
  slide: 4,
  /** Offense: flip the play to the other side. */
  flip: 5,
  /** A person's kick in one gesture (a stick pulled back and pushed through, a swipe): the
   *  power in the high four bits (0 to 15, of the kicker's full leg) and how straight it went in
   *  the low four (8 straight, lower hooks, higher slices). Taken while the meter is on aim (the
   *  power from the gesture) or filling (the power the meter reached). */
  strike: 6,
  /** Defense: the line slants left (0) or right (1), pinches (2) or spreads (3). */
  line: 10,
  /** Defense: linebackers shift to the strength (0) or away (1), show blitz (2) or back off (3). */
  backers: 11,
  /** Defense: the corners press (0) or play off (1), shade inside (2) or outside (3). */
  corners: 12,
  /** Defense: the safeties show one high (1) or two high (2). */
  safeties: 13,
} as const;
export type PresnapCode = keyof typeof PRESNAP;
export const presnap = (code: PresnapCode, arg = 0) => (PRESNAP[code] << 8) | (arg & 0xff);
/** The routes a hot route can change a receiver to, in the order of their argument. */
export const HOT_ROUTES = ['go', 'slant', 'out', 'in', 'curl', 'block'] as const;
export type HotRoute = (typeof HOT_ROUTES)[number];

// ---------------------------------------------------------------------------------------------
// The playbook: what every player does on a play. `lib/dynasty/plays/` holds the data; the engine
// runs it; the ratings sim reads each play's summary (`playbook.ts`), which is worked out from
// these assignments, so there is one playbook. Nothing here is a fixed drawing: routes, blocks
// and drops are rules the engine applies to where everyone actually lines up.

/**
 * A point relative to the ball at the snap, in yards: x downfield toward the defense (the
 * offense lines up at x below 0), z across. Every play is drawn to its formation's strength on
 * the right (z above 0); a flipped call mirrors z. Splits are drawn for a ball in the middle of
 * the field: on a hash, receivers to the boundary keep their distance from the sideline instead.
 */
export type Spot = { x: number; z: number };

/** Roster positions (`ratings.ts`): who may line up at a spot. */
export type Position = 'QB' | 'RB' | 'WR' | 'TE' | 'OL' | 'DL' | 'LB' | 'CB' | 'S' | 'K' | 'P';

/**
 * The spot each offensive player lines up at, unique within a formation. Linemen are LT LG C RG
 * RT. Skill spots: X the split end (off the strength), Z the flanker, Y the tight end or slot to
 * the strength, H the second tight end or slot, F the second back (fullback, H-back, slotback),
 * T the tailback, J a third tight end or extra lineman.
 */
export type OffenseSpot =
  | 'QB'
  | 'LT'
  | 'LG'
  | 'C'
  | 'RG'
  | 'RT'
  | 'X'
  | 'Z'
  | 'Y'
  | 'H'
  | 'F'
  | 'T'
  | 'J';

/**
 * The spot each defender lines up at, unique within a call. Line: E the strong end, T the
 * tackle (3 technique), N the nose, R the rush end; in odd fronts E and R are the ends on the
 * tackles and the outside backers stand up as SAM and JACK. Backers SAM, MIKE, WILL and BUCK (a
 * fifth backer in short yardage). STAR the nickel, DIME the sixth back, DOLLAR the seventh, LC and RC the corners
 * (left and right as the defense sees the offense's strength on its right), FS and SS.
 */
export type DefenseSpot =
  | 'E'
  | 'T'
  | 'N'
  | 'R'
  | 'D'
  | 'SAM'
  | 'MIKE'
  | 'WILL'
  | 'JACK'
  | 'BUCK'
  | 'STAR'
  | 'DIME'
  | 'DOLLAR'
  | 'LC'
  | 'RC'
  | 'FS'
  | 'SS';

/** Kicking units: the kicker or punter, the snapper, the holder, and the lane players. */
export type SpecialSpot =
  | 'K'
  | 'P'
  | 'LS'
  | 'HLD'
  | 'PP'
  | 'KR'
  | 'PR'
  | 'L1'
  | 'L2'
  | 'L3'
  | 'L4'
  | 'L5'
  | 'R1'
  | 'R2'
  | 'R3'
  | 'R4'
  | 'R5'
  | 'U1'
  | 'U2'
  | 'U3'
  | 'U4'
  | 'U5'
  | 'U6'
  | 'G1'
  | 'G2'
  | 'G3'
  | 'W1'
  | 'W2'
  | 'W3';
export type PlaySpot = OffenseSpot | DefenseSpot | SpecialSpot;

/**
 * Receivers by number, the way concepts and coverages are written: S for the strong side and W
 * for the weak side, counted from the sideline in (S1 the widest to the strength). B is the
 * first back in the backfield (the tailback when there is one), B2 and B3 the others. Each formation works these out from where its
 * eligibles stand, so one concept fits every formation with the numbers it needs.
 */
export type Label = 'S1' | 'S2' | 'S3' | 'S4' | 'W1' | 'W2' | 'W3' | 'B' | 'B2' | 'B3';

export type Stance =
  | 'two-point'
  | 'three-point'
  | 'four-point'
  | 'gun'
  | 'under-center'
  | 'pistol'
  | 'backfield'
  | 'kick';

/** Where one player lines up. */
export type Alignment = {
  spot: PlaySpot;
  position: Position;
  at: Spot;
  stance: Stance;
  /** On the line of scrimmage (seven must be for the offense; ends of the line are eligible). */
  onLine?: boolean;
};

/** An offensive formation: personnel (backs then tight ends), eleven spots, and its strength. */
export type Formation = {
  id: string;
  name: string;
  personnel: '10' | '11' | '12' | '13' | '20' | '21' | '22' | '23' | '30' | '31' | '32';
  /** The quarterback's depth: under center, pistol or shotgun. */
  set: 'under-center' | 'pistol' | 'gun';
  players: Alignment[];
  /** Receiver numbers by spot (S1 S2 W1 B…), worked out from the alignment. */
  labels: Partial<Record<Label, OffenseSpot>>;
  /** Receivers to each side, strong first (3 and 1 is Trips). */
  split: [number, number];
};

// ---------------------------------------------------------------------------------------------
// Offense

/**
 * One leg of a route, measured from the receiver's own alignment: x downfield, z toward his
 * sideline (a back in the middle runs his routes toward the play's side). `cut` is how he
 * breaks into the leg; `settle` means he sits in the first window he finds.
 */
export type RouteLeg = { to: Spot; cut?: 'sharp' | 'round' | 'speed'; settle?: boolean };

/** A route with its conversions: what it becomes against man, zone, press, a blitz (hot). */
export type Route = {
  name: string;
  legs: RouteLeg[];
  vsMan?: RouteLeg[];
  vsZone?: RouteLeg[];
  /** Against two deep safeties (a fade that bends into the hole, a seam that splits them). */
  vsTwoHigh?: RouteLeg[];
  vsPress?: RouteLeg[];
  /** A blitz from his side turns the route into a quick throw. */
  hot?: RouteLeg[];
  /** A choice route: break away from the defender's leverage at the last leg. */
  option?: boolean;
  /** His catch starts the play rather than ending it: he pitches it back to the man trailing
   *  him (the hook and lateral). */
  pitch?: boolean;
  /** He blocks first (checks for the blitz, or sells the screen) and releases late. */
  late?: boolean;
  /** Its legs behind the line are from the line of scrimmage too, not from where he lined up
   *  (a back's screen, set up where its blockers will be wherever he started). */
  fromLine?: boolean;
  /** Its legs after the first go across from the tackle on his side, not from where he lined
   *  up (a tunnel screen, caught a few yards outside its tackle however wide he split). */
  fromTackle?: boolean;
  /** Where the throw is meant to land, for the summary and the quarterback's timing. */
  depth: number;
};

/** A defender picked by the offense's count: the nth on or outside a lineman, on a side. */
/** A defender a play reads or blocks: counted out from an offensive spot to a side, on the line
 *  or behind it, or (`off`) only among the men off the ball. */
export type Key = {
  side: 'play' | 'back';
  from: 'C' | 'G' | 'T' | 'E' | 'Y';
  count: 1 | 2 | 3;
  off?: boolean;
};

/**
 * Blocking rules, the words line coaches use. The engine picks the defender each rule means
 * against the front it sees: zone and reach step to the play side and take the man in their gap;
 * a combo doubles a down lineman with `with` and one climbs to `climb`; down blocks the inside
 * gap; back blocks the gap a puller left; pulls kick out the end, wrap up through the hole or
 * lead outside; arc releases to the force player; crack and stalk are receivers on the edge.
 */
export type BlockRule =
  | 'zone'
  | 'reach'
  | 'combo'
  | 'down'
  | 'back'
  | 'base'
  /** a draw's: a pass set on the man over him till the handoff, then base on him */
  | 'draw'
  | 'double'
  | 'scoop'
  | 'cutoff'
  | 'hinge'
  | 'pull-kick'
  | 'pull-wrap'
  | 'pull-lead'
  | 'trap'
  | 'kick-out'
  | 'lead'
  | 'insert'
  | 'wham'
  | 'arc'
  | 'seal'
  | 'crack'
  | 'stalk'
  | 'climb'
  | 'release'
  | 'fold'
  | 'pin'
  | 'cut'
  | 'kick';

/** The front families line rules are written against: four down, odd (a nose on the center),
 *  tite (4i-0-4i), bear (both guards and the center covered) and shade (four down with the man
 *  nearest the ball shaded on the center's play side, in the play-side A gap). */
export type FrontKind = 'even' | 'odd' | 'tite' | 'bear' | 'shade';

/** Second-level targets a combo or climb looks for, named by where they stand. */
export type Climb = 'play-backer' | 'mike' | 'back-backer' | 'safety' | 'force' | 'alley';

/** Pass protection rules: slide toward a side, man on a numbered rusher, the gap, a run look for
 *  play action, a pull to the edge a boot runs to, or a soft set before releasing on a screen. */
export type ProtectRule =
  | 'slide'
  | 'man'
  | 'gap'
  | 'hinge'
  | 'quick'
  | 'sell-run'
  | 'pull'
  | 'screen-set';

export type OptionKind =
  | 'zone-read'
  | 'midline'
  | 'veer'
  | 'triple'
  | 'speed'
  | 'load'
  | 'power-read'
  | 'shovel';

/** What one offensive player is told to do. */
export type OffenseAssignment =
  | {
      do: 'route';
      route: Route;
      motion?: Motion;
      /** He converts to his hot route when a blitz comes from his side. */
      hot?: boolean;
      /** For a back lined up behind the quarterback: which side his route breaks to. */
      toward?: 'strong' | 'weak';
    }
  | {
      do: 'block';
      rule: BlockRule;
      /** The partner on a combo or double. */
      with?: OffenseSpot;
      climb?: Climb;
      /** The defender a kick-out, wham, insert or lead goes for. */
      on?: Key;
      /** Line rules by front: what this blocker does instead against an odd, tite or bear front,
       *  or (`three`) with a down man on his outside, play-side shoulder. */
      vs?: Partial<
        Record<FrontKind | 'three', { rule: BlockRule; with?: OffenseSpot; climb?: Climb }>
      >;
    }
  | {
      do: 'protect';
      rule: ProtectRule;
      side?: 'strong' | 'weak';
      check?: 'release' | 'stay' | 'chip';
    }
  | {
      do: 'carry';
      /** The back's path from his alignment and his aiming point (both relative to the ball). */
      path: Spot[];
      aim: Spot;
      read: 'bang-bounce-bend' | 'press-cut' | 'follow' | 'downhill' | 'bounce' | 'lane';
      /** The blocker he reads or follows (a pulling guard, the lead back). */
      key?: OffenseSpot;
      motion?: Motion;
    }
  | {
      do: 'hand';
      to: OffenseSpot;
      /** A pitch to a back on the edge instead of a handoff. */
      toss?: boolean;
      /** The quarterback's action after the handoff: a boot fake, a fake pass, nothing. */
      after?: 'boot' | 'fake-pass' | 'carry-out';
    }
  | {
      do: 'option';
      kind: OptionKind;
      give: OffenseSpot;
      /** The defender read for give or keep, and on a triple or speed option the pitch key. */
      read: Key;
      pitch?: OffenseSpot;
      pitchKey?: Key;
    }
  | {
      do: 'pass';
      drop: 0 | 1 | 3 | 5 | 7;
      /** The progression, first look first. */
      reads: OffenseSpot[];
      launch: 'pocket' | 'boot' | 'sprint' | 'naked' | 'rollout';
      /** Play action: who he fakes to. */
      fake?: OffenseSpot;
      /** Reads a defender instead of the coverage (high-low, stick's flat defender). */
      key?: Key;
      /** Mirrored concept: pick a side before the snap by leverage. */
      choose?: boolean;
    }
  | {
      do: 'rpo';
      give: OffenseSpot;
      /** The conflict defender: if he fits the run, throw; if he widens, hand off. */
      key: Key;
      reads: OffenseSpot[];
      /** Decided before the snap from the box count instead of after it. */
      presnap?: boolean;
    }
  | { do: 'kneel' | 'spike' | 'sneak' };

/** Motion before the snap: jet, orbit, return, short across, fly. */
export type Motion = { kind: 'jet' | 'orbit' | 'return' | 'short' | 'fly' | 'shift'; to: Spot };

// ---------------------------------------------------------------------------------------------
// Defense

/** Gaps between offensive linemen, strong or weak side: A beside the center, out to D. */
export type Gap = 'A' | 'B' | 'C' | 'D';
export type Side = 'strong' | 'weak';
/** Line techniques: the number on an offensive lineman (0 head up on the center, 9 wide of the end). */
export type Tech = '0' | '1' | '2i' | '2' | '3' | '4i' | '4' | '5' | '6' | '7' | '9';

/**
 * How a defender lines up by rule. A lineman by technique; a backer stacked, at the apex between
 * the box and the slot, or over a receiver; a back by depth over a receiver or the hash. The
 * engine places him against the formation in front of him; `at` in the call is where he stands
 * against a standard pro set, for drawing.
 */
export type DefenseAlign =
  | { by: 'tech'; tech: Tech; side: Side; depth: number }
  | { by: 'stack'; over: Tech; side: Side; depth: number }
  | { by: 'apex'; side: Side; depth: number }
  | { by: 'over'; label: Label; leverage: 'inside' | 'outside' | 'head-up'; depth: number }
  | { by: 'deep'; spot: 'middle' | 'hash' | 'half'; side: Side; depth: number };

/** Which way a front sets its strength. */
export type StrengthRule = 'tight-end' | 'field' | 'passing' | 'back';

/** Spot-drop zones; match rules turn them into man once routes declare. */
export type Zone =
  | 'deep-half'
  | 'deep-third'
  | 'deep-quarter'
  | 'deep-middle'
  | 'flat'
  | 'curl-flat'
  | 'hook-curl'
  | 'hook'
  | 'middle-hook'
  | 'seam'
  | 'robber'
  | 'hole'
  | 'deep-hole'
  | 'cloud';

/**
 * A match rule: the receiver a zone player keys and what he does by that receiver's release.
 * "S2 vertical carry" holds the seam with #2; "S2 out flat" drives on #2 to the flat.
 */
export type Match = {
  on: Label;
  vertical?: 'carry' | 'wall' | 'pass-off';
  out?: 'carry' | 'sink' | 'pass-off';
  in?: 'carry' | 'wall' | 'pass-off';
};

/** Run fits: the gap a defender owns, and whether he spills the run wide or squeezes it inside. */
export type Fit = { gap: Gap | 'force' | 'alley' | 'cutback'; side: Side; spill?: boolean };

export type DefenseAssignment =
  | {
      do: 'rush';
      gap: Gap;
      side: Side;
      contain?: boolean;
      /** A stunt: loop to this gap after the first step. */
      loop?: Gap;
      /** Drops instead of rushing (a simulated pressure or a fire zone), and whom he reads. */
      drop?: Zone;
      eyes?: Label[];
      /** A dropping lineman still fits his gap when the play is a run. */
      fit?: Fit;
    }
  | { do: 'blitz'; gap: Gap; side: Side; delay?: boolean; contain?: boolean }
  | {
      do: 'man';
      /** The first of these receivers who is in the formation. */
      on: Label[];
      technique: 'press' | 'off' | 'trail' | 'bail';
      help?: 'inside' | 'outside' | 'over' | 'under';
      fit?: Fit;
      /** Rushes if his man stays in to block. */
      peel?: boolean;
    }
  | { do: 'zone'; zone: Zone; side?: Side; eyes: Label[]; match?: Match[]; fit?: Fit }
  | { do: 'spy'; fit?: Fit }
  | { do: 'fit'; fit: Fit };

// ---------------------------------------------------------------------------------------------
// Special teams

export type SpecialAssignment =
  | {
      do: 'kick';
      kind:
        | 'kickoff'
        | 'squib'
        | 'sky'
        | 'mortar'
        | 'onside'
        | 'punt'
        | 'rugby'
        | 'pooch'
        | 'field-goal';
      /** Where it is aimed: z across, x downfield from the ball (a punt leaves x out: as far as
       *  his leg carries it). */
      aim: { x?: number; z: number };
    }
  | { do: 'snap'; to: SpecialSpot }
  | { do: 'hold' }
  | { do: 'cover'; lane: number; contain?: boolean; safety?: boolean }
  | { do: 'return'; lane: number }
  | { do: 'wall'; to: number; on: SpecialSpot | 'any' }
  | { do: 'wedge'; to: number }
  | { do: 'hands' }
  | { do: 'protect-kick'; gap: Gap | 'shield'; side: Side }
  | { do: 'block-kick'; gap: Gap | 'edge'; side: Side }
  | { do: 'hold-up'; on: SpecialSpot | 'gunner' | 'any' }
  | { do: 'fake'; play: string };

export type Assignment = OffenseAssignment | DefenseAssignment | SpecialAssignment;

// ---------------------------------------------------------------------------------------------
// A play

/** The play summary the ratings sim reads, worked out from the assignments (`playbook.ts`). */
export type PlaySummary = {
  family: string;
  kind: 'run' | 'pass' | 'special';
  depth: number;
  side: number;
  complexity: number;
};

/** An offensive play: a formation, every player's job, the quarterback's action. */
export type LivePlay = {
  id: string;
  /** Formation and call together, unique in the playbook ("Gun Trips Stick"). */
  name: string;
  /** The call alone ("Stick"), shown under its formation. */
  call: string;
  side: 'offense';
  formation: Formation;
  assignments: Partial<Record<OffenseSpot, OffenseAssignment>>;
  /** The protection a pass play is called with. */
  protection?: string;
  /** Concept or scheme id (one concept runs from many formations). */
  concept: string;
  /** The offensive systems whose call sheet has it, with how often each calls it. */
  systems: Partial<Record<string, number>>;
};

/** A defensive call: front, coverage and pressure, with every defender's alignment and job. */
export type LiveCall = {
  id: string;
  name: string;
  side: 'defense';
  front: string;
  coverage: string;
  pressure?: string;
  personnel: string;
  structure: 'even' | 'odd' | 'nickel' | 'dime' | 'bear' | 'goal-line' | 'prevent';
  strength: StrengthRule;
  players: Alignment[];
  align: Partial<Record<DefenseSpot, DefenseAlign>>;
  assignments: Partial<Record<DefenseSpot, DefenseAssignment>>;
  systems: Partial<Record<string, number>>;
};

/** A kicking unit: kickoff, return, punt, punt return, field goal, block. */
export type LiveUnit = {
  id: string;
  name: string;
  side: 'special';
  unit: 'kickoff' | 'kick-return' | 'punt' | 'punt-return' | 'field-goal' | 'field-goal-block';
  players: Alignment[];
  assignments: Partial<Record<SpecialSpot | OffenseSpot, SpecialAssignment | OffenseAssignment>>;
};

// ---------------------------------------------------------------------------------------------
// One snap, from the game to the engine and back

export type SnapKind =
  | 'scrimmage'
  | 'kickoff'
  | 'onside'
  | 'punt'
  | 'field-goal'
  | 'extra-point'
  | 'two-point';

/** Everything the engine needs to play one snap. */
export type SnapSetup = {
  kind: SnapKind;
  /** The game tick the snap's huddle starts on: the tick the last snap ended on (core.ts). */
  tick: number;
  /** The snap's own luck, from the match seed and the snap number. */
  seed: string;
  offense: string;
  defense: string;
  /** The home school, the score and the quarter, for the play event. */
  home: string;
  score: Record<string, number>;
  quarter: number;
  /** The play's number in the game, for the play event. */
  n: number;
  /** The ball, in the offense's yards (0 own goal line, 100 the other) and across (z). */
  spot: number;
  /** Where the ball really sits past the whole yard of `spot`, toward the goal it attacks: the
   *  inches a run or a catch left it, kept for the next down of the same series (a ball inches
   *  short of the line to gain stays inches short). */
  mark: number;
  /** Where the line to gain really is past the whole yard of `spot + distance`: the chains are
   *  set ten yards from the ball itself when a series starts, so they carry its inches. */
  line: number;
  /** The defense's fouls in a row that have halved the distance to its goal (`halving`): from
   *  the second the referee has warned it, and the next one is an unfair act. */
  halving?: number;
  hash: number;
  attack: 1 | -1;
  down: number;
  distance: number;
  clock: number;
  playClock: number;
  /** The seconds from the last whistle to the offense set at the line, its huddle in them
   *  (`FB.HUDDLE`, less when hurrying). None or too few to gather: the snap starts at the line. */
  huddle?: number;
  offensePlay: string;
  defensePlay: string;
  adjust?: Adjust;
  /** Plays a person on offense can audible to at the line (PRESNAP.audible), from the same
   *  formation. */
  audibles?: string[];
  /** The kick is iced: the other side called a timeout to make the kicker wait. */
  iced?: boolean;
  /** The eleven on each side, by the spot each lines up at in the called formation or unit, with
   *  the energy each has left in this game (1 fresh; fresh when not given). */
  lineups: Record<string, { athlete: Athlete; spot: PlaySpot; number: number; energy?: number }[]>;
  /** The game's weather (weather.ts): the footing, the air the ball flies through, the wind. */
  weather: Weather;
  /** How loud the crowd is for the offense, 0 to 1 (football-contest crowdNoise): 0 at home or
   *  on a neutral field. */
  noise: number;
  /** Schools a person controls on this device or over the wire. Everyone else is the engine's. */
  people: string[];
  /** The drives the game has left, both sides', as the staffs reckon them at a usual drive's
   *  pace (`FB.drivesToAnswer`): what a kick that would tie or win it rides on. */
  drivesLeft: number;
  /** What each school's staff has seen today and knows of the kickers (football-value): of its
   *  own side, and of the other; what every down is worth to it comes from them. */
  seen: Record<string, { own: SideSeen; them: SideSeen }>;
  /** Which way each school's staff wants the clock this snap (`FB.staffClockWant`): 1 stopped,
   *  -1 running, 0 at its own pace. Not given: neither. */
  clockWants?: Record<string, -1 | 0 | 1>;
};

/**
 * How the snap ended. The engine turns it into the same PlayEvent the ratings sim writes, so the
 * box score, stats, standings and broadcast captions read a live snap and a simmed snap alike.
 */
/** How deep a passer's drop of so many steps (a play's `drop`) takes him, yards: under center,
 *  behind the line; in the gun, back from where he caught the snap (a drop step covers most of
 *  a yard without the turn from the center). */
export const DROP_UNDER = { 0: -1.5, 1: -3, 3: -5, 5: -7, 7: -9 } as const,
  DROP_GUN = { 0: 0, 1: 1, 3: 2.5, 5: 4, 7: 5.5 } as const;

/** The fouls the live engine calls. */
export type Foul =
  | 'false-start'
  | 'offside'
  | 'holding'
  | 'defensive-holding'
  | 'pass-interference'
  | 'offensive-pass-interference'
  | 'personal-foul'
  | 'targeting'
  | 'face-mask'
  | 'horse-collar'
  | 'block-in-back'
  | 'below-waist'
  | 'kick-catch-interference'
  | 'roughing-kicker'
  | 'roughing-passer'
  | 'running-into-kicker'
  | 'intentional-grounding'
  | 'illegal-forward-pass'
  | 'illegal-formation'
  | 'ineligible-downfield'
  | 'illegal-touching'
  | 'kick-out-of-bounds'
  | 'illegal-motion'
  | 'illegal-shift';
/** Yards walked off, to the half yard the way the referee gives them ("2½ yards", "½ yard"). */
export const yardsText = (y: number) => {
  const r = Math.round(y * 2) / 2, // @rule: the referee's half yards
    whole = Math.floor(r);
  return `${r === whole ? r : `${whole || ''}½`} ${r <= 1 ? 'yard' : 'yards'}`;
};
export const FOUL_NAME: Record<Foul | 'delay-of-game' | 'offsetting', string> = {
  'false-start': 'False Start',
  offside: 'Offside',
  holding: 'Holding',
  'defensive-holding': 'Defensive Holding',
  'pass-interference': 'Pass Interference',
  'offensive-pass-interference': 'Offensive Pass Interference',
  'personal-foul': 'Personal Foul',
  targeting: 'Targeting',
  'face-mask': 'Face Mask',
  'horse-collar': 'Horse Collar',
  'block-in-back': 'Illegal Block in the Back',
  'below-waist': 'Illegal Block Below the Waist',
  'kick-catch-interference': 'Kick Catch Interference',
  'roughing-kicker': 'Roughing the Kicker',
  'roughing-passer': 'Roughing the Passer',
  'running-into-kicker': 'Running Into the Kicker',
  'intentional-grounding': 'Intentional Grounding',
  'illegal-forward-pass': 'Illegal Forward Pass',
  'ineligible-downfield': 'Ineligible Downfield',
  'illegal-touching': 'Illegal Touching',
  'kick-out-of-bounds': 'Kickoff Out of Bounds',
  'illegal-motion': 'Illegal Motion',
  'illegal-shift': 'Illegal Shift',
  'illegal-formation': 'Illegal Formation',
  'delay-of-game': 'Delay of Game',
  offsetting: 'Offsetting Fouls',
};
/**
 * How each foul is enforced, the one table every flag goes by. `yards` is the walk-off (half the
 * distance to the goal when that is less; interference is from where it happened, up to this);
 * `first` gives the offense a first down whatever the yards (a defense's foul); `lossOfDown`
 * costs the offense the down. `when`: `before` the snap kills it; `during` the play wipes it out
 * and is walked off from where it started, the other side choosing; `after` is at the tackle, the
 * play stands and it is walked off from where the play ended, or carried over to the try or the
 * kickoff when the play scored.
 */
export const FOUL_RULE: Record<
  Foul,
  { yards: number; first: boolean; lossOfDown: boolean; when: 'before' | 'during' | 'after' }
> = {
  'false-start': { yards: 5, first: false, lossOfDown: false, when: 'before' },
  offside: { yards: 5, first: false, lossOfDown: false, when: 'during' },
  holding: { yards: 10, first: false, lossOfDown: false, when: 'during' },
  'defensive-holding': { yards: 10, first: false, lossOfDown: false, when: 'during' },
  'pass-interference': { yards: 15, first: true, lossOfDown: false, when: 'during' },
  'offensive-pass-interference': { yards: 15, first: false, lossOfDown: false, when: 'during' },
  'personal-foul': { yards: 15, first: true, lossOfDown: false, when: 'after' },
  targeting: { yards: 15, first: true, lossOfDown: false, when: 'after' },
  'face-mask': { yards: 15, first: true, lossOfDown: false, when: 'after' },
  'horse-collar': { yards: 15, first: true, lossOfDown: false, when: 'after' },
  'block-in-back': { yards: 10, first: false, lossOfDown: false, when: 'during' },
  'below-waist': { yards: 15, first: false, lossOfDown: false, when: 'during' },
  'kick-catch-interference': { yards: 15, first: false, lossOfDown: false, when: 'during' },
  'roughing-kicker': { yards: 15, first: true, lossOfDown: false, when: 'during' },
  'roughing-passer': { yards: 15, first: true, lossOfDown: false, when: 'during' },
  'running-into-kicker': { yards: 5, first: false, lossOfDown: false, when: 'during' },
  'intentional-grounding': { yards: 0, first: false, lossOfDown: true, when: 'during' },
  'illegal-forward-pass': { yards: 5, first: false, lossOfDown: true, when: 'during' },
  'illegal-formation': { yards: 5, first: false, lossOfDown: false, when: 'during' },
  'ineligible-downfield': { yards: 5, first: false, lossOfDown: false, when: 'during' },
  'illegal-touching': { yards: 0, first: false, lossOfDown: true, when: 'during' },
  'kick-out-of-bounds': { yards: 5, first: false, lossOfDown: false, when: 'during' },
  'illegal-motion': { yards: 5, first: false, lossOfDown: false, when: 'during' },
  'illegal-shift': { yards: 5, first: false, lossOfDown: false, when: 'during' },
};
/**
 * A flag on a snap. `accept` is the snap with the foul enforced; the result's own event is the
 * play as it stood, what declining keeps. A foul before the snap and offsetting fouls are
 * enforced with no choice (`choice` null, and the result's event is `accept`).
 */
export type Penalty = {
  foul: Foul | 'delay-of-game' | 'offsetting';
  /** The school flagged (the offense, for offsetting fouls). */
  on: string;
  player: string;
  yards: number;
  /** The school that accepts or declines it, or null when it is enforced. */
  choice: string | null;
  accept: PlayEvent;
  /** Each school flagged and its yards, for the team's penalties when it is enforced. */
  counts: { on: string; yards: number }[];
  /** Taken from where the run ended, so the next snap is at its side of the field. */
  fromEnd?: boolean;
  /** Half the distance to a goal walked off to the inch: how far past `accept.afterSpot` the
   *  next snap's ball sits (`SnapSetup.mark`). */
  mark?: number;
};

/** A foul that can be walked off after the play (`SnapResult.after`). */
export type LateFoul =
  | 'personal-foul'
  | 'targeting'
  | 'face-mask'
  | 'horse-collar'
  | 'roughing-passer'
  | 'holding'
  | 'block-in-back';
export type SnapResult = {
  event: PlayEvent;
  /** A flag on the snap. */
  penalty?: Penalty;
  /** Fouls walked off after the play as it stands, in turn (`applyLateFoul`): after the whistle,
   *  after the defense gained the ball, or on a touchdown (to the try or the kickoff). A live
   *  foul in a return carries where it happened (`at`), from the goal of the side bringing it
   *  back. */
  after?: { foul: LateFoul; on: string; player: string; at?: number }[];
  /** Players disqualified on the snap for targeting, by id: out of the game whatever becomes of
   *  the flag. */
  ejected?: string[];
  /** Seconds the snap took, whistle to whistle, for the game clock. */
  seconds: number;
  /** How the game clock goes on after the whistle (`ClockStart`). */
  clock: ClockStart;
  /** The energy each player on the field had left at the whistle, by id. */
  energy: Record<string, number>;
  /** Seconds from the offense standing set to the ball going, on a snap off a count. */
  count?: number;
};

/** Football's live engine: one snap from setup to result. */
export type LiveEngine = C.LiveEngine<SnapSetup, Frame, LiveEvent, SnapResult>;
