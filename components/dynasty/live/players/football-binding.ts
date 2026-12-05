import { pickClip, type Binding } from '../../../../lib/dynasty/live/clips';
import { once, TICK_HZ, type Marker, type MoveDef } from '../../../../lib/dynasty/live/core';
import type { FootballFootFrame } from '../../../../lib/dynasty/live/football-reel';
import { smooth, variant } from '../../../../lib/dynasty/live/pose-history';
import { footballGaitVariant } from '../../../../lib/dynasty/live/football-gait';
import {
  ANCHORS,
  isTackleReaction,
  MOVES,
  OFFICIAL_MOVES,
  PASS_BLOCK_STRIKE,
  tackleEndsStanding,
  TACKLE_REACTIONS,
  type Move,
  type OfficialMove,
  type AnchorName,
  type ThrowFootwork,
} from '../../../../lib/dynasty/live/football';
import { COIN_TOSS_SECONDS } from '../football-pregame';
import tackleTravel from './football-tackle-travel.json';

export const footballRig = {
  model: '/assets/players/football/models/body-variant-high.glb',
  face: '/assets/players/football/models/face.glb',
  clips: '/assets/players/football/animations/live-player.glb',
  prefix: 'football_player_',
};

export const footballOfficialRig = {
  model: '/assets/players/football/referees/models/referee-warm-high.glb',
  clips: '/assets/players/football/animations/staff/live-officials.glb',
  prefix: 'football_staff_',
};

// The source bank has usable strides in these exports, but their first and last poses
// differ. Crossfade their seam while preserving each worker-supplied cycle and cursor.
const seamTicks: Readonly<Record<string, number>> = {
  run: 3,
  sprint: 3,
  backpedal: 3,
  shuffle: 3,
  dropback: 4,
  'protect-ball': 4,
  'block-drive': 5,
  'pass-block-drive': 5,
  'pass-block-yield': 5,
  'block-pass-set': 5,
  'official-run': 3,
};

export function footballLoopSeam(move: string, phase: number, duration: number) {
  const edge = seamTicks[move];
  if (!edge) return;
  if (phase < edge) {
    const weight = smooth((phase + edge) / (2 * edge));
    return { from: duration, to: phase, weight, current: weight };
  }
  if (phase > duration - edge) {
    const weight = smooth((phase - duration + edge) / (2 * edge));
    return { from: phase, to: 0, weight, current: 1 - weight };
  }
}

/** Hands in reaching position for the active flight, including a defender going for a pick. */
export function footballCatchHands(move: Move, dir: -1 | 0 | 1, state: string) {
  switch (move) {
    case 'catch-snap':
      return state === 'snap' ? 'both' : undefined;
    case 'catch-kick':
      return state === 'kick' ? 'both' : undefined;
    case 'catch-pitch':
      return state === 'pitch' ? 'both' : undefined;
    default: {
      if (state !== 'pass' || (!move.startsWith('catch-') && move !== 'jump-ball')) return;
      const def: MoveDef = MOVES[move];
      const anchor = def.ball?.[0][1] as AnchorName | undefined;
      if (move === 'catch-one-hand' && dir < 0) return 'left';
      return anchor ? ANCHORS[anchor].hand : 'both';
    }
  }
}

export type FootballPhase = {
  source: string;
  end: number;
  from: number;
  to?: number;
  mirror?: boolean;
};

const body = (bank: number, clip: number, variant?: number) => {
  const pad = (n: number, places: number) => String(n).padStart(places, '0');
  return `football/body-${pad(bank, 2)}/player/sequence_${pad(clip, 4)}${variant === undefined ? '' : '_variant_' + pad(variant, 2)}`;
};

function slice(def: MoveDef, source: string, from = 0, to?: number): FootballPhase[] {
  return [{ source, end: def.ticks, from, to }];
}

function at(
  def: MoveDef,
  source: string,
  marker: Marker,
  seconds: number,
  from: number,
  to?: number,
): FootballPhase[] {
  const tick = def.markers?.[marker];
  if (tick === undefined || tick <= 0 || tick >= def.ticks)
    throw new Error(`Cannot map the ${marker} marker to ${source}`);
  return [
    { source, end: tick, from, to: seconds },
    { source, end: def.ticks, from: seconds, to },
  ];
}

const window = (move: Move, source: string, from = 0, to?: number) =>
  slice(MOVES[move], source, from, to);
const hold = (move: Move, source: string, seconds: number) =>
  window(move, source, seconds, seconds);
const cue = (move: Move, source: string, marker: Marker, seconds: number, from = 0, to?: number) =>
  at(MOVES[move], source, marker, seconds, from, to);
const contact = (move: Move, source: string, seconds: number, from = 0, to?: number) =>
  cue(move, source, 'contact', seconds, from, to);

function timed(
  move: Move,
  source: string,
  from: number,
  cues: readonly [Marker, number][],
  to: number,
): FootballPhase[] {
  const def: MoveDef = MOVES[move];
  const phases = cues.map(([marker, at], i) => ({
    source,
    end: def.markers![marker]!,
    from: i > 0 ? cues[i - 1][1] : from,
    to: at,
  }));
  return [...phases, { source, end: def.ticks, from: cues.at(-1)![1], to }];
}

const upright = body(13, 14);
const idleShift = body(13, 35);
const linebacker = body(13, 93);
const ground = body(4, 0);
const lowCatch = body(2, 337);
const chestCatch = body(2, 99);
const highCatch = body(1, 334);
const jumpCatch = body(2, 107);
const tuck = body(2, 231);
const pump = body(3, 11);
const centerSnap = body(1, 93);
const shotgunSnap = body(1, 92);
const snapExchangeSeconds = 0.13125;
const snapExchangeTick = MOVES['take-snap'].markers!.secure!;
const carry = body(13, 47);
const protect = body(6, 4, 13);
const jog = body(13, 16);
const run = body(13, 432);
const sprint = body(13, 103);
const cut = body(6, 230, 12);
const pivot = body(1, 483);
const breakRoute = body(1, 420);
// These poses bend the hips and knees while the worker supplies the heading.
export const footballSteeredTurns = new Set([cut, pivot, breakRoute]);
const spin = body(10, 44, 6);
const reachBlock = body(15, 220);
const drive = body(5, 91);
const celebration = body(13, 250);

// The starts of these takes were fitted to the final body and limb positions of the falls.
const recoveryWindows = {
  prone: window('get-up', body(4, 16)),
  pronePush: window('get-up', body(4, 30), 0.16667, 1.26333),
  proneBrace: window('get-up', body(4, 41), 0.16667, 1.23),
  side: window('get-up', body(4, 35), 0.08333, 1.19667),
  sideKneel: window('get-up', body(4, 36), 0.16667, 1.09667),
  backCurl: window('get-up', body(4, 61), 0.25, 1.46333),
  handsUnder: window('get-up', body(4, 60), 0.25, 1.26333),
};

const players = {
  huddle: [hold('huddle', upright, 0.25), hold('huddle', idleShift, 0.25)],
  'break-huddle': [window('break-huddle', body(1, 25), 0, 0.65)],
  'stance-three': [hold('stance-three', body(1, 53), 0), hold('stance-three', body(1, 51), 0)],
  'stance-two': [
    hold('stance-two', body(13, 81), 0.2),
    hold('stance-two', body(13, 39), 0.15),
    hold('stance-two', body(13, 48), 0.15),
  ],
  'stance-qb-center': [hold('stance-qb-center', body(1, 154), 0.42)],
  'stance-qb-gun': [hold('stance-qb-gun', body(13, 357), 0.2)],
  'stance-receiver': [hold('stance-receiver', body(1, 75), 0.08)],
  'stance-back': [hold('stance-back', body(1, 120), 0.7)],
  'stance-linebacker': [hold('stance-linebacker', linebacker, 0.2)],
  'stance-db': [hold('stance-db', body(13, 228), 0.2), hold('stance-db', body(13, 623), 0.2)],
  'stance-press': [hold('stance-press', body(5, 100), 0)],
  'stance-kicker': [hold('stance-kicker', upright, 0.25)],
  'stance-holder': [hold('stance-holder', body(1, 249), 0), hold('stance-holder', body(1, 250), 0)],
  'stance-returner': [hold('stance-returner', linebacker, 0.2)],
  'call-out': [window('call-out', body(1, 98), 1.6, 3.15)],
  shift: [window('shift', body(2, 188), 0, 0.55)],

  idle: [window('idle', upright, 0, 2), window('idle', idleShift, 0, 2)],
  walk: [window('walk', body(13, 760), 0, 0.5333)],
  jog: [window('jog', jog, 0, 0.5333)],
  run: [window('run', run, 0, 0.5333), window('run', body(13, 716), 0, 0.5333)],
  sprint: [window('sprint', sprint, 0, 0.5333), window('sprint', body(13, 717), 0, 0.5333)],
  // These windows are the moving cycles. The source files end with a held pose.
  backpedal: [window('backpedal', body(5, 24), 0, 0.4021)],
  shuffle: [
    window('shuffle', body(6, 140, 5), 0, 0.475).map((phase) => ({ ...phase, mirror: true })),
  ],
  'turn-run': [window('turn-run', cut, 0.12, 0.43), window('turn-run', pivot, 0.22, 0.52)],
  cut: [window('cut', cut, 0.24, 0.49), window('cut', breakRoute, 0.15, 0.4)],
  stumble: [
    window('stumble', body(8, 2, 5), 0.68, 1.45),
    window('stumble', body(6, 31, 9), 0.35, 0.89),
  ],
  flinch: [window('flinch', body(5, 47), 0, 0.35)],
  hesitation: [cue('hesitation', body(17, 164, 4), 'plant', 0.2, 0, 0.43)],
  'tuck-left': [
    window('tuck-left', tuck, 0.7, 0.9833).map((phase) => ({ ...phase, mirror: true })),
  ],
  'tuck-right': [window('tuck-right', tuck, 0.7, 0.9833)],

  snap: [
    // The quarterback's secure tick owns the direct exchange. The authored
    // C006 transfer is a tick after this move's unused airborne release cue.
    cue(
      'snap',
      centerSnap,
      'release',
      (snapExchangeSeconds * MOVES.snap.markers!.release!) / snapExchangeTick,
      0,
      (snapExchangeSeconds * MOVES.snap.ticks) / snapExchangeTick,
    ),
    cue('snap', shotgunSnap, 'release', 0.109375, 0, 0.28),
  ],
  'long-snap': [cue('long-snap', shotgunSnap, 'release', 0.109375, 0, 0.4)],
  'take-snap': [cue('take-snap', body(1, 154), 'secure', 0.6, 0.42, 0.74)],
  'catch-snap': [cue('catch-snap', chestCatch, 'secure', 0.3167, 0.2, 0.51)],
  // The authored chest carry rides the repeatable backward steps in the renderer.
  // The old reach was a block-like pose that put both hands out in front of the passer.
  dropback: [window('dropback', body(2, 0), 0, 0.5333)],
  'handoff-give': [cue('handoff-give', body(15, 176), 'transfer', 0.3333, 0.13, 0.53)],
  'handoff-take': [cue('handoff-take', body(2, 323), 'transfer', 0.2667, 0.09, 0.47)],
  'fake-handoff': [
    [
      { source: body(15, 176), end: 7, from: 0.15, to: 0.28 },
      { source: body(15, 176), end: MOVES['fake-handoff'].ticks, from: 0.28, to: 0.15 },
    ],
  ],
  // Action 116's option pitch sends both hands left in this take. Normalize
  // it to the right before the worker's side selects the mirrored animation.
  pitch: [
    cue('pitch', body(1, 511), 'release', 0.5125, 0.31, 0.76).map((phase) => ({
      ...phase,
      mirror: true,
    })),
  ],
  'catch-pitch': [cue('catch-pitch', body(2, 100), 'secure', 0.46, 0.33, 0.64)],
  'option-keep': [window('option-keep', pump, 0.4, 0.8)],

  // C003 is the release event in the authored throw bank. Keep that source
  // frame on the worker's release tick, including on the move into the pocket.
  throw: [
    cue('throw', body(3, 33), 'release', 0.34375, 0.04, 0.64),
    cue('throw', body(3, 40), 'release', 0.333333, 0.08, 0.6),
    cue('throw', body(3, 25), 'release', 0.35625, 0.05, 0.68),
  ],
  'throw-run': [
    cue('throw-run', body(3, 57), 'release', 0.466667, 0.17, 0.74),
    cue('throw-run', body(3, 27), 'release', 0.375, 0.11, 0.65),
    cue('throw-run', body(3, 43), 'release', 0.316667, 0.07, 0.64),
    cue('throw-run', body(3, 30), 'release', 0.35, 0.08, 0.66),
  ],
  'throw-away': [
    cue('throw-away', body(3, 40), 'release', 0.333333, 0.11, 0.62),
    cue('throw-away', body(3, 5), 'release', 0.514583, 0.29, 0.83),
  ],
  'pump-fake': [
    [
      { source: body(3, 33), end: 8, from: 0.07, to: 0.25 },
      { source: body(3, 33), end: MOVES['pump-fake'].ticks, from: 0.25, to: 0.07 },
    ],
  ],
  'throw-touch': [
    cue('throw-touch', body(3, 40), 'release', 0.333333, 0.01, 0.62),
    cue('throw-touch', body(3, 39), 'release', 0.34375, 0.05, 0.6),
    cue('throw-touch', body(3, 6), 'release', 0.354167, 0.1, 0.64),
  ],
  'throw-lob': [
    cue('throw-lob', body(3, 33), 'release', 0.34375, 0, 0.65),
    cue('throw-lob', body(3, 17), 'release', 0.333333, 0.04, 0.67),
    cue('throw-lob', body(3, 2), 'release', 0.366667, 0.06, 0.59),
  ],
  'throw-off-platform': [
    cue('throw-off-platform', body(3, 38), 'release', 0.366667, 0.13, 0.64),
    cue('throw-off-platform', body(3, 40), 'release', 0.333333, 0.12, 0.64),
  ],
  spike: [cue('spike', body(3, 1), 'release', 0.595833, 0.3, 0.96)],
  kneel: [window('kneel', body(1, 353), 0, 0.6)],

  'catch-chest': [cue('catch-chest', chestCatch, 'secure', 0.3167, 0.2, 0.55)],
  'catch-high': [
    cue('catch-high', highCatch, 'secure', 0.4, 0.17, 0.5333),
    cue('catch-high', body(2, 325), 'secure', 0.4167, 0.17, 0.69),
    cue('catch-high', body(2, 102), 'secure', 0.1463, 0, 0.41),
  ],
  'catch-low': [
    cue('catch-low', lowCatch, 'secure', 0.2626, 0.12, 0.43),
    cue('catch-low', body(2, 336), 'secure', 0.3, 0.13, 0.49),
    cue('catch-low', body(2, 185), 'secure', 0.3333, 0.21, 0.55),
  ],
  'catch-shoulder': [cue('catch-shoulder', body(2, 152), 'secure', 0.4667, 0.27, 0.68)],
  'catch-leap': [
    cue('catch-leap', jumpCatch, 'secure', 0.4833, 0.2, 0.75),
    cue('catch-leap', body(2, 165), 'secure', 0.5333, 0.29, 0.81),
  ],
  'catch-dive': [
    timed(
      'catch-dive',
      body(1, 209),
      0.25,
      [
        ['secure', 0.6097],
        ['land', 0.83],
      ],
      1.45,
    ),
  ],
  'catch-sideline': [cue('catch-sideline', tuck, 'secure', 0.6833, 0.35, 0.9833)],
  'catch-run': [
    cue('catch-run', body(2, 319), 'secure', 0.38, 0.21, 0.56),
    cue('catch-run', body(2, 324), 'secure', 0.6833, 0.51, 0.91),
  ],
  'catch-one-hand': [cue('catch-one-hand', body(1, 264), 'secure', 0.3, 0.14, 0.51)],
  bobble: [window('bobble', body(2, 311), 0.04, 0.15)],
  'catch-juggle': [cue('catch-juggle', chestCatch, 'secure', 0.3167, 0.2, 0.53)],
  drop: [window('drop', body(2, 311), 0.11, 0.32)],
  'jump-ball': [
    cue('jump-ball', jumpCatch, 'secure', 0.4833, 0.2, 0.75),
    cue('jump-ball', body(2, 165), 'secure', 0.5333, 0.29, 0.81),
  ],
  swat: [contact('swat', jumpCatch, 0.4, 0.27, 0.55)],
  'swat-high': [contact('swat-high', highCatch, 0.4, 0.15, 0.5333)],
  'dive-ball': [
    window('dive-ball', body(1, 565), 0.5, 1.19),
    window('dive-ball', body(1, 569), 0.21, 0.78),
  ],
  'scoop-ball': [
    window('scoop-ball', body(1, 567), 0, 0.52),
    window('scoop-ball', body(1, 566), 0, 0.39),
  ],
  'down-punt': [
    cue('down-punt', body(1, 567), 'secure', 0.2631, 0, 0.35),
    cue('down-punt', body(1, 566), 'secure', 0.1, 0, 0.39),
  ],

  juke: [
    cue('juke', body(17, 164, 4), 'plant', 0.2, 0.02, 0.48),
    // This take was filmed towards the other side. Normalize it before applying the input side.
    cue('juke', body(17, 118, 4), 'plant', 0.29, 0.13, 0.5).map((phase) => ({
      ...phase,
      mirror: true,
    })),
  ],
  spin: [cue('spin', spin, 'plant', 0.32, 0.1, 0.79)],
  'stiff-arm': [contact('stiff-arm', body(17, 184, 4), 1.1068, 0.89, 1.36)],
  truck: [window('truck', drive, 0.29, 0.6)],
  hurdle: [
    window('hurdle', body(1, 367), 0, 0.62),
    timed(
      'hurdle',
      body(1, 374),
      0.13,
      [
        ['leave', 0.2],
        ['land', 0.62],
      ],
      0.67,
    ),
  ],
  'dive-forward': [window('dive-forward', body(1, 194), 0.05, 0.7)],
  slide: [window('slide', body(6, 376, 12), 0.6, 1.39)],
  'protect-ball': [window('protect-ball', protect, 0, 0.5)],
  'step-out': [window('step-out', body(5, 47), 0, 0.45)],

  'block-engage': [hold('block-engage', reachBlock, 0.363)],
  'block-drive': [window('block-drive', drive, 0.08, 0.58)],
  // The measured reach-engage pair meets at the same tick on both sides.
  'pass-block-fit': [
    [
      { source: reachBlock, end: PASS_BLOCK_STRIKE.contact, from: 0.23, to: 0.363 },
      { source: reachBlock, end: PASS_BLOCK_STRIKE.ticks, from: 0.363, to: 0.53 },
    ],
  ],
  'pass-rush-fit': [
    [
      { source: body(15, 202), end: PASS_BLOCK_STRIKE.contact, from: 0, to: 0.0667 },
      { source: body(15, 202), end: PASS_BLOCK_STRIKE.ticks, from: 0.0667, to: 0.2333 },
    ],
  ],
  // Sustained-drive fit. The advance and retreat use one cursor and switch
  // roles together when the line actually changes direction.
  'pass-block-drive': [window('pass-block-drive', drive, 0.1, 0.55)],
  'pass-block-yield': [window('pass-block-yield', body(17, 109, 7), 0.05, 0.5)],
  'pass-block-release': [window('pass-block-release', body(6, 215, 2), 0.067, 0.34)],
  'block-reach': [window('block-reach', reachBlock, 0.15, 0.57)],
  'block-pass-set': [
    window('block-pass-set', body(15, 80), 0, 0.7333),
    window('block-pass-set', body(15, 202), 0, 0.61),
  ],
  'block-cut': [contact('block-cut', body(6, 5, 13), 0.5782, 0.34, 0.92)],
  'cut-down': [contact('cut-down', body(6, 30, 9), 0.2667, 0.13, 1.02)],
  pancake: [contact('pancake', drive, 0.5333, 0.34, 0.6)],
  pancaked: [contact('pancaked', body(5, 173), 0.45, 0.23, 1.4)],
  'rush-bull': [
    window('rush-bull', drive, 0.3, 0.6),
    window('rush-bull', body(5, 105), 0.04, 0.55),
  ],
  'rush-club': [window('rush-club', reachBlock, 0.17, 0.58)],
  'rush-rip': [
    window('rush-rip', body(11, 85), 0.49, 0.94),
    window('rush-rip', body(11, 36), 0.12, 0.66),
  ],
  'rush-swim': [window('rush-swim', body(1, 335), 0.11, 0.65)],
  'rush-speed': [window('rush-speed', body(6, 150, 1), 0, 0.55)],
  'rush-spin': [window('rush-spin', spin, 0.12, 0.85)],
  shed: [window('shed', body(6, 214, 2), 0.16, 0.55)],
  'press-jam': [contact('press-jam', body(5, 48), 0.0654, 0, 0.35)],
  'jam-release': [cue('jam-release', body(13, 81), 'plant', 1.9, 1.74, 2)],
  'jersey-grab': [contact('jersey-grab', reachBlock, 0.363, 0.25, 0.58)],
  'push-off': [contact('push-off', body(6, 215, 2), 0.0667, 0, 0.2)],

  'tackle-wrap': [
    contact('tackle-wrap', body(7, 26, 5), 0.2, 0.06, 1),
    contact('tackle-wrap', body(10, 60, 4), 0.1667, 0.04, 1.7),
    contact('tackle-wrap', body(7, 46, 4), 0.0667, 0, 1.45),
  ],
  'tackled-front': [
    contact('tackled-front', body(7, 27, 5), 0.2, 0.06, 1.8),
    contact('tackled-front', body(10, 59, 4), 0.1667, 0.04, 2.15),
    contact('tackled-front', body(7, 45, 4), 0.0667, 0, 2.0333),
  ],
  'tackle-hit': [contact('tackle-hit', body(6, 20, 4), 0.7109, 0.5, 2.05)],
  'tackled-hit': [contact('tackled-hit', body(6, 21, 4), 0.4167, 0.24, 2.3833)],
  'tackle-dive': [
    contact('tackle-dive', body(17, 190, 0), 0.2333, 0.06, 1.3667),
    contact('tackle-dive', body(10, 90, 5), 0.2, 0.04, 1.85),
  ],
  'tackled-legs': [
    contact('tackled-legs', body(17, 191, 0), 0.2333, 0.06, 1.3833),
    contact('tackled-legs', body(10, 89, 5), 0.2, 0.04, 1.85),
  ],
  'tackle-behind': [
    contact('tackle-behind', body(9, 15, 4), 0.2667, 0.1, 1.3),
    contact('tackle-behind', body(10, 8, 5), 0.2, 0.07, 2.0333),
    contact('tackle-behind', body(6, 123, 12), 0.3, 0.11, 1.2833),
  ],
  'tackled-back': [
    contact('tackled-back', body(9, 16, 4), 0.2667, 0.1, 1.65),
    contact('tackled-back', body(10, 9, 5), 0.2, 0.07, 1.8833),
    contact('tackled-back', body(6, 122, 12), 0.3, 0.11, 1.5333),
  ],
  'tackle-side': [contact('tackle-side', body(17, 19, 0), 0.1333, 0, 1.3333)],
  'tackled-side': [contact('tackled-side', body(17, 18, 0), 0.1333, 0, 1.15)],
  'tackle-shove': [contact('tackle-shove', body(9, 51, 1), 0.8333, 0.66, 1.3167)],
  'shoved-out': [contact('shoved-out', body(9, 50, 1), 1.0833, 0.91, 1.3)],
  'tackle-sack': [contact('tackle-sack', body(17, 80, 0), 0.0667, 0, 1.0667)],
  sacked: [contact('sacked', body(17, 81, 0), 0.0667, 0, 1.75)],
  'tackle-strip': [contact('tackle-strip', body(10, 8, 5), 0.2, 0.07, 2.0333)],
  stripped: [contact('stripped', body(10, 9, 5), 0.2, 0.07, 1.8833)],
  'pile-on': [window('pile-on', drive, 0.08, 0.58)],
  'missed-tackle': [window('missed-tackle', body(17, 190, 0), 0.19, 0.79)],

  'kick-off': [contact('kick-off', body(1, 255), 1.6417, 1.24, 1.9)],
  'kick-onside': [contact('kick-onside', body(1, 257), 0.95, 0.64, 1.21)],
  punt: [
    timed(
      'punt',
      body(1, 256),
      0.13,
      [
        ['release', 0.3833],
        ['contact', 0.6667],
      ],
      1.02,
    ),
    timed(
      'punt',
      body(1, 259),
      0.28,
      [
        ['release', 0.4167],
        ['contact', 0.8667],
      ],
      1.2,
    ),
  ],
  'kick-field-goal': [contact('kick-field-goal', body(1, 254), 0.9333, 0.57, 1.2)],
  hold: [cue('hold', body(1, 250), 'secure', 0.65, 0.38, 0.88)],
  'fair-catch': [window('fair-catch', celebration)],
  // A returner fields the drop into his chest without leaving the ground. The
  // ball-fit layer can extend this cradle when the kick arrives high or wide.
  'catch-kick': [cue('catch-kick', chestCatch, 'secure', 0.3, 0.17, 0.55)],

  'on-ground': [hold('on-ground', ground, 0)],
  'get-up': Object.values(recoveryWindows),
  celebrate: [window('celebrate', celebration)],
  'celebrate-big': [window('celebrate-big', body(13, 249)), window('celebrate-big', celebration)],
  'celebrate-team': [window('celebrate-team', celebration)],
  dejected: [window('dejected', body(12, 28), 0, 2), window('dejected', body(12, 33), 0, 2.7)],
  'help-up': [contact('help-up', body(5, 195), 0.6, 0.32, 0.8)],
  'helped-up': [contact('helped-up', body(4, 42), 0.7667, 0.46, 1.11)],
  'jog-off': [window('jog-off', jog, 0, 0.5333)],
} satisfies Record<Move, FootballPhase[][]>;

const ref = (name: string) => `football/referee/referee/referee_${name}`;
const official = (move: OfficialMove, source: string, from = 0, to?: number) =>
  slice(OFFICIAL_MOVES[move], ref(source), from, to);
const coinToss = once(COIN_TOSS_SECONDS * TICK_HZ);
const officialMoves = { ...OFFICIAL_MOVES, 'coin-toss': coinToss };

const officials = {
  'official-stand': [official('official-stand', '619_0000', 0.5, 0.5)],
  'official-run': [official('official-run', '20_0023', 0, 1.0667)],
  'flag-throw': [at(OFFICIAL_MOVES['flag-throw'], ref('20_0039'), 'release', 1.12, 0.75, 1.55)],
  'signal-touchdown': [official('signal-touchdown', '20_0061', 0.24, 2.6)],
  'signal-incomplete': [official('signal-incomplete', '20_0065', 0.5, 2.57)],
  'signal-first-down': [official('signal-first-down', '615_0000', 1.35, 2.9)],
  'signal-stop-clock': [official('signal-stop-clock', '20_0074', 0.37, 2.1667)],
  'signal-safety': [official('signal-safety', '20_0063', 0.2, 2.4667)],
  'signal-touchback': [official('signal-touchback', '20_0062', 0.05, 1.7333)],
  // The planted underhand gesture begins with the referee's throwing hand in front of him.
  'coin-toss': [slice(coinToss, ref('617_0000'), 0.48, 0.48 + COIN_TOSS_SECONDS)],
} satisfies Record<keyof typeof officialMoves, FootballPhase[][]>;

function compile<M extends string>(
  moves: Readonly<Record<M, MoveDef>>,
  recipes: Readonly<Record<M, FootballPhase[][]>>,
) {
  const binding: Binding['moves'] = Object.fromEntries(
    Object.entries<FootballPhase[][]>(recipes).map(([move, takes]) => [
      move,
      { clips: takes.map((_, index) => move + (index ? `-${index + 1}` : '')) },
    ]),
  );
  const phases = new Map<string, FootballPhase[]>();
  const sources = new Map<string, { mirror: boolean; min: number; max: number | undefined }>();
  for (const move of Object.keys(recipes) as M[]) {
    recipes[move].forEach((take, index) => {
      phases.set(binding[move].clips[index], take);
      for (const phase of take) {
        const low = Math.min(phase.from, phase.to ?? phase.from);
        const prev = sources.get(phase.source);
        sources.set(phase.source, {
          mirror: !!(prev?.mirror || moves[move].sided || phase.mirror || move === 'get-up'),
          min: prev ? Math.min(low, prev.min) : low,
          max:
            phase.to === undefined || (prev && prev.max === undefined)
              ? undefined
              : Math.max(phase.from, phase.to, prev?.max ?? 0),
        });
      }
    });
  }
  return { moves, binding: { moves: binding }, phases, sources };
}

const touchdownMoves = {
  'td-salute': once(112),
  'td-pump': once(74),
  'td-jump': once(70),
  'td-hands-on-helmet': once(128),
  'td-hands-on-knees': once(145),
  'td-hands-on-hips': once(85),
};
export type FootballTouchdownMotion = keyof typeof touchdownMoves;

const touchdownClips = {
  'td-salute': [slice(touchdownMoves['td-salute'], celebration)],
  'td-pump': [slice(touchdownMoves['td-pump'], body(13, 251))],
  'td-jump': [slice(touchdownMoves['td-jump'], body(1, 373), 0.03, 1.13)],
  'td-hands-on-helmet': [slice(touchdownMoves['td-hands-on-helmet'], body(12, 1), 0.2, 2.18)],
  'td-hands-on-knees': [slice(touchdownMoves['td-hands-on-knees'], body(12, 20), 0.9, 4.5)],
  'td-hands-on-hips': [slice(touchdownMoves['td-hands-on-hips'], body(12, 32))],
} satisfies Record<FootballTouchdownMotion, FootballPhase[][]>;

export const footballPlayers = compile(
  { ...MOVES, ...touchdownMoves },
  { ...players, ...touchdownClips },
);
export const footballOfficials = compile(officialMoves, officials);
export type FootballClips = typeof footballPlayers | typeof footballOfficials;

export const footballTackleLeads = TACKLE_REACTIONS;
type TackleReaction = keyof typeof footballTackleLeads;
type TackleLead = Pick<FootballFootFrame, 'id' | 'instance' | 'move' | 'partner'>;

/** The two dives approach from different directions. Use the recorded lineup at
 * takeoff so the tackler and runner play the same pair in live play and replay. */
export function footballDiveTake(
  pose: Pick<FootballFootFrame, 'move' | 'since' | 'partner' | 'id'>,
  slot: number,
  history: (tick: number, slot: number) => FootballFootFrame | undefined,
) {
  if (pose.move !== 'tackle-dive' || pose.partner === undefined || pose.partner < 0) return;
  const lead = history(pose.since, slot);
  const carrier = history(pose.since, pose.partner);
  if (!lead || !carrier || lead.id !== pose.id) return;
  const dx = carrier.x - lead.x;
  const dz = carrier.z - lead.z;
  if (dx === 0 && dz === 0) return;
  const approach = Math.atan2(dz, dx);
  const angle = Math.acos(Math.cos(carrier.facing - approach));
  // The same-direction take meets at 0.365 rad, the opposing one at 2.190 rad.
  return angle < (0.365 + 2.19) / 2 ? 0 : 1;
}

/** The carrier starts falling at contact. Use the tackler's recorded take for both halves. */
export function footballTackleReaction(
  move: TackleReaction,
  slot: number,
  lead: TackleLead | undefined,
  selectedTake?: number,
) {
  const clips = footballPlayers.binding.moves[move].clips;
  const take =
    lead?.move === footballTackleLeads[move] && lead.partner === slot
      ? (selectedTake ?? variant(lead.id, lead.instance, clips.length))
      : 0;
  return clips[take];
}

const recoveryClips = Object.fromEntries(
  Object.keys(recoveryWindows).map((pose, i) => [
    pose,
    footballPlayers.binding.moves['get-up'].clips[i],
  ]),
) as Record<keyof typeof recoveryWindows, string>;

const recoveryFits: Readonly<Record<string, readonly [keyof typeof recoveryWindows, boolean?]>> = {
  'on-ground': ['prone', true],
  'tackled-front': ['backCurl', true],
  'tackled-front-2': ['backCurl'],
  'tackled-front-3': ['prone', true],
  'tackled-hit': ['proneBrace', true],
  'tackled-legs': ['backCurl'],
  'tackled-legs-2': ['pronePush', true],
  'tackled-back': ['pronePush'],
  'tackled-back-2': ['side'],
  'tackled-back-3': ['backCurl'],
  'tackled-side': ['side'],
  sacked: ['handsUnder'],
  stripped: ['side'],
  'tackle-wrap-2': ['pronePush', true],
  'tackle-wrap-3': ['pronePush'],
  'tackle-hit': ['pronePush'],
  'tackle-dive': ['proneBrace'],
  'tackle-dive-2': ['side', true],
  'tackle-behind': ['backCurl', true],
  'tackle-behind-2': ['backCurl'],
  'tackle-behind-3': ['pronePush', true],
  'tackle-side': ['pronePush'],
  'tackle-sack': ['pronePush', true],
  'tackle-strip': ['backCurl'],
  'cut-down': ['backCurl'],
  pancaked: ['backCurl', true],
  'catch-dive': ['pronePush', true],
  'dive-forward': ['proneBrace', true],
  slide: ['sideKneel'],
  'dive-ball': ['prone', true],
  'dive-ball-2': ['proneBrace', true],
};

const restingFalls = new Set<Move>([
  'cut-down',
  'pancaked',
  'catch-dive',
  'dive-forward',
  'slide',
  'dive-ball',
]);
type GroundPose = Pick<FootballFootFrame, 'id' | 'since'> & { move: 'get-up' | 'on-ground' };
type GroundHistory = (tick: number, slot: number) => FootballFootFrame | undefined;
type RecoveryPose = { clip: string; mirror: boolean; cursor?: number; yaw?: number };
type TackleRecovery = { clip: string; mirror: boolean; yaw: number };
const tackleRecovery: Readonly<Record<string, { release: number; recovery?: TackleRecovery }>> =
  tackleTravel;

function restingFall(pose: Pick<GroundPose, 'id' | 'since'>, slot: number, history: GroundHistory) {
  const fall = history(pose.since - 1, slot);
  // The terminal pose is published only on the next (on-ground) tick.
  if (
    fall?.id === pose.id &&
    (restingFalls.has(fall.move) ||
      isTackleReaction(fall.move) ||
      (fall.move.startsWith('tackle-') &&
        !tackleEndsStanding(fall.move, fall.id, fall.instance))) &&
    fall.cursor >= MOVES[fall.move].ticks - 1
  )
    return fall;
}

/** Hold a completed fall and pick the recovery from that same recorded take in live and replay. */
export function footballGroundPose(
  pose: GroundPose,
  slot: number,
  history: GroundHistory,
): RecoveryPose | undefined {
  const hold = pose.move === 'on-ground';
  let from = hold ? restingFall(pose, slot, history) : history(pose.since - 1, slot);
  if (from?.id !== pose.id) from = undefined;
  if (from?.move === 'on-ground') from = restingFall(from, slot, history) ?? from;
  const pick =
    from && pickClip(footballPlayers.binding, from.move, from.dir, from.id, from.instance);
  let clip = pick?.clip;
  if (from && isTackleReaction(from.move)) {
    const partner = from.partner ?? -1;
    const lead = history(from.since, partner);
    clip = footballTackleReaction(
      from.move,
      slot,
      lead,
      lead && footballDiveTake(lead, partner, history),
    );
  } else if (from?.move === 'tackle-dive') {
    const dive = footballDiveTake(from, slot, history);
    if (dive !== undefined) clip = footballPlayers.binding.moves[from.move].clips[dive];
  }
  if (hold)
    return from && pick && clip
      ? { clip, mirror: pick.mirror, cursor: MOVES[from.move].ticks }
      : undefined;
  const measured = clip && tackleRecovery[clip]?.recovery;
  if (measured)
    return pick?.mirror ? { ...measured, mirror: !measured.mirror, yaw: -measured.yaw } : measured;
  const fit = clip && recoveryFits[clip];
  if (!fit) return { clip: recoveryClips.prone, mirror: false };
  const [take, mirror = false] = fit;
  return { clip: recoveryClips[take], mirror: mirror !== !!pick?.mirror };
}

export function footballClipName(source: string, mirror: boolean) {
  const [, bank, , clip] = source.split('/');
  return bank + '-' + clip + (mirror ? '-mirror' : '');
}

/** Keep a player's gait coherent while the speed blend moves through run and sprint. */
export function footballStrideTake(move: string, player: string) {
  const clips = footballPlayers.binding.moves[move].clips;
  return clips[footballGaitVariant(player, clips.length)];
}

/** The launch frame chooses footwork once, independent of the throwing hand. */
export function footballRunningThrowTake(footwork: ThrowFootwork) {
  return footballPlayers.binding.moves['throw-run'].clips[footwork];
}

export function footballSnapTake(underCenter: boolean) {
  return footballPlayers.binding.moves.snap.clips[underCenter ? 0 : 1];
}

export const footballCarry = {
  source: carry,
  seconds: 0.25,
  moves: new Set(['idle', 'walk', 'jog', 'run', 'sprint', 'backpedal', 'shuffle', 'jog-off']),
};
footballPlayers.sources.set(carry, {
  mirror: true,
  min: footballCarry.seconds,
  max: footballCarry.seconds,
});
