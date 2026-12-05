import finishBanks from '../../../../public/assets/players/basketball/finish-clips.json';
import { rimFinishes } from '../../../../lib/dynasty/live/basketball-rim-finishes.mjs';
import type { Binding, Space } from '../../../../lib/dynasty/live/clips';
import type { BasketballStyle } from '../../../../lib/dynasty/hoops/player-styles';
import type { Marker } from '../../../../lib/dynasty/live/core';
import { HOOPS_MOVES, type HOOPS_DRIBBLE_BEATS, type HoopsMove } from '../../../../lib/dynasty/live/hoops';

/** Authored clips face +X at neutral, matching the court's facing convention. */
export const basketballRig = {
  model: '/assets/players/basketball/models/player-high.glb',
  clips: '/assets/players/basketball/animations/live-player.glb',
  nodePrefix: 'basketball_player_Hips_',
  arms: {
    left: ['LArm', 'LForearm', 'LHand', 'LHandBallSnap'],
    right: ['RArm', 'RForearm', 'RHand', 'RHandBallSnap'],
  },
};

export const mirroredBasketballClip = (clip: string) => clip + '-mirror';

export const basketballFreeThrowWalk = 'free-throw-walk';

// Short source windows for the load into the first step and the two-foot recovery after braking.
export const basketballGaitTakes = {
  start: {
    clip: '2uMwNv',
    from: 0.035,
    to: 0.36,
    ticks: 21,
    contacts: [{ foot: 'left', from: 0.07, to: 0.26, ankle: [0.519, 0.141, -0.373] }],
  },
  brake: {
    clip: '4KKXVi',
    from: 0.28,
    to: 1,
    ticks: 29,
    contacts: [
      { foot: 'right', from: 0.3, to: 0.46, ankle: [0.465, 0.136, 0.028] },
      { foot: 'left', from: 0.64, to: 0.94, ankle: [0.234, 0.127, -0.434] },
    ],
  },
} as const;

const locomotion: Space = {
  moves: ['walk', 'jog', 'run', 'sprint', 'jog-back'],
  // The three cycles start on the same foot.
  samples: [
    { clip: 'idle:0', speed: 0, angle: 0 },
    { clip: 'walk:0', speed: 1.4, angle: 0 },
    { clip: '3LG1A4', speed: 3.5, angle: 0 },
    { clip: '38Az33', speed: 5.5, angle: 0 },
    { clip: '2tvIGf', speed: 7.5, angle: 0 },
  ],
};

/** These clips keep the ball in the source hand while the feet move. */
export const basketballSameHandMoves: ReadonlySet<string> = new Set([
  'dribble-protect',
  'hesitation',
  'in-and-out',
  'retreat-dribble',
  'step-back',
  'size-up',
]);

export type Phase = {
  clip: string;
  end: number;
  from?: number;
  to?: number;
  /** Reflect this source to normalize its authored side before applying the worker's dir. */
  mirror?: boolean;
  /** Ease from the previous phase's last pose over this many local ticks. */
  blend?: number;
  /** This source phase has baked lift even when used for a grounded release. */
  airborne?: boolean;
  /** Play the source window from its end back to its beginning. */
  reverse?: boolean;
};

type Take = string | Phase[];
const end = (move: HoopsMove) => HOOPS_MOVES[move].ticks;

function anchorTick(move: HoopsMove, name: string) {
  const key = HOOPS_MOVES[move].ball?.findLast(([, anchor]) => anchor === name);
  if (!key) throw new Error(`Missing basketball anchor ${move}.${name}`);
  return key[0];
}

function marker(move: HoopsMove, name: Marker) {
  const tick = HOOPS_MOVES[move].markers?.[name];
  if (tick === undefined) throw new Error(`Missing basketball marker ${move}.${name}`);
  return tick;
}

function cue(
  move: HoopsMove,
  clip: string,
  at: Marker,
  seconds: number,
  to?: number,
  from = 0,
): Phase[] {
  return [
    { clip, end: marker(move, at), from, to: seconds },
    { clip, end: end(move), from: seconds, to },
  ];
}

const hold = (move: HoopsMove, clip: string, from: number, to = from, mirror = false): Phase[] => [
  { clip, end: end(move), from, to, mirror },
];

function dribbleTransfer(
  move: keyof typeof HOOPS_DRIBBLE_BEATS,
  clip: string,
  release: number,
  bounce: number,
  secure: number,
  mirror = false,
  recover = secure + 0.15,
  prepare = Math.max(0, release - 0.15),
): Phase[] {
  return [
    { clip, end: marker(move, 'release'), from: prepare, to: release, mirror },
    { clip, end: marker(move, 'bounce'), from: release, to: bounce, mirror },
    { clip, end: marker(move, 'secure'), from: bounce, to: secure, mirror },
    { clip, end: end(move), from: secure, to: recover, mirror },
  ];
}

const jumpReleases = [
  {
    setup: '2Emyxh',
    release: '2Emyxi',
    at: 11,
    end: 12,
    follow: '2dtPFC',
    land: '2dtPFD',
    feet: 2,
    recover: 14,
  },
  {
    setup: '2XBh0p',
    release: '2XBh0q',
    at: 9,
    end: 12,
    follow: '2LjXgW',
    land: '2LjXgX',
    feet: 11,
    recover: 17,
  },
  {
    setup: '2Emyxh',
    release: '4FJQ0u',
    at: 6,
    end: 9,
    follow: 'O590z',
    land: 'O5910',
    feet: 4,
    recover: 9,
  },
] as const;

function jumpShots(
  move: 'jumper' | 'three' | 'pull-up',
  load = '2dsCIW',
  loadFrom = 0.31,
): Phase[][] {
  const leave = marker(move, 'leave');
  const release = marker(move, 'release');
  const land = marker(move, 'land');
  return jumpReleases.map((take) => [
    { clip: load, end: leave, from: loadFrom },
    { clip: take.setup, end: leave + 3, blend: 2 },
    {
      clip: take.release,
      end: release,
      to: take.at / 60,
      blend: take.release === '4FJQ0u' ? 2 : 0,
    },
    // Keep the shooter's recorded wrist and guide-hand follow-through on both sides of release.
    {
      clip: take.release,
      end: release + take.end - take.at,
      from: take.at / 60,
      to: take.end / 60,
    },
    { clip: take.follow, end: land - 4 },
    { clip: take.land, end: land, to: take.feet / 60 },
    { clip: take.land, end: end(move), from: take.feet / 60, to: take.recover / 60 },
  ]);
}

function jumpRelease(
  move: HoopsMove,
  setup: string,
  delivery: string,
  releaseSeconds: number,
  recovery = '2dtPFD',
  at: Marker = 'release',
): Phase[] {
  const release = marker(move, at);
  return [
    { clip: setup, end: marker(move, 'leave') },
    { clip: delivery, end: release, to: releaseSeconds, blend: 2 },
    { clip: recovery, end: end(move), blend: 3, ...(recovery === '2dtPFD' ? { to: 0.42 } : {}) },
  ];
}

function twoHandDunkLanding(move: 'dunk-two-hand' | 'dunk-alley-oop', releaseAt: number): Phase[] {
  const release = marker(move, 'release');
  const land = marker(move, 'land');
  return [
    { clip: '435atW', end: release + 2, from: releaseAt },
    // Take the short follow-through. The rest of this source hangs from the rim,
    // which would tuck the legs and hold both hands in the air while the player falls.
    { clip: '435atX', end: release + 9, to: 0.18 },
    { clip: '3p8oyP', end: land, to: 0.16, blend: 5 },
    { clip: '3p8oyP', end: end(move), from: 0.16, to: 0.25 },
  ];
}

function contestJump(
  move: 'block' | 'contest' | 'tip-off-jump',
  recovery = '3p8oyP',
  setup = '35lSSz',
): Phase[] {
  const leave = marker(move, 'leave');
  const peak = HOOPS_MOVES[move].markers?.contact ?? 27;
  const land = marker(move, 'land');
  return [
    { clip: setup, end: leave, from: 0.27, to: 0.5 },
    { clip: '19tnGf', end: peak, to: 0.11, blend: 4 },
    { clip: recovery, end: land, to: 0.11, blend: 6 },
    { clip: recovery, end: end(move), from: 0.11, to: 0.25 },
  ];
}

function chaseBlock(): Phase[] {
  const move = 'block-chase';
  return [
    { clip: '4B11ZE', end: marker(move, 'leave'), to: 11 / 60 },
    { clip: '4B11ZE', end: marker(move, 'contact'), from: 11 / 60, to: 33 / 60 },
    { clip: '4B11ZE', end: marker(move, 'land'), from: 33 / 60, to: 45 / 60 },
    { clip: '4B11ZE', end: end(move), from: 45 / 60, to: 54 / 60 },
  ];
}

function fadeaway(): Phase[] {
  const move = 'fadeaway';
  const leave = marker(move, 'leave');
  const release = marker(move, 'release');
  const land = marker(move, 'land');
  return [
    { clip: '2dsCIW', end: leave, from: 0.31 },
    { clip: '3RvYQU', end: leave + 5, blend: 2 },
    { clip: '3p8oyN', end: release, to: 5 / 60 },
    { clip: '3p8oyN', end: release + 6, from: 5 / 60 },
    { clip: '3p8oyO', end: land - 3 },
    { clip: '3p8oyP', end: land, to: 0.07 },
    { clip: '3p8oyP', end: end(move), from: 0.07, to: 0.18 },
  ];
}

function reboundJump(
  move: 'rebound-jump' | 'rebound-rise',
  reach: string,
  to: number,
  landing: string,
  recover: number,
): Phase[] {
  const land = marker(move, 'land');
  return [
    { clip: '35lSSz', end: marker(move, 'leave'), from: 0.27, to: 0.49 },
    { clip: reach, end: marker(move, 'secure'), to, blend: 4 },
    {
      clip: landing,
      end: land,
      from: reach === landing ? to : 0,
      to: recover,
      blend: reach === landing ? 0 : 6,
    },
    { clip: landing, end: end(move), from: recover, to: recover + 0.08 },
  ];
}

function directionalStep(clip: string, move: 'walk' | 'walk-to-bench'): Phase[] {
  return [
    { clip, end: end(move) / 2 },
    { clip, end: end(move), mirror: true, blend: 8 },
  ];
}

function bouncePass(push: string, releaseSeconds: number, recovery: string): Phase[] {
  const release = marker('bounce-pass', 'release');
  const handoff = release + 2;
  // The recovery starts on the throw's last frame. Keep that step at its
  // authored pace and remove the filmed lift for a pass thrown on the floor.
  return [
    { clip: push, end: release, from: 0.28, to: releaseSeconds, airborne: true },
    { clip: push, end: handoff, from: releaseSeconds, airborne: true },
    {
      clip: recovery,
      end: end('bounce-pass'),
      to: (end('bounce-pass') - handoff) / 60,
      blend: 0,
      airborne: true,
    },
  ];
}

function lobPass(move: 'lob-pass' | 'alley-oop-throw'): Phase[] {
  const release = marker(move, 'release');
  return [
    { clip: '1SfbY7', end: release - 4, from: 0.15 },
    { clip: '3reIqH', end: release, to: 16 / 60, blend: 2, airborne: true },
    { clip: '3reIqH', end: release + 1, from: 16 / 60, airborne: true },
    { clip: '2cWIHg', end: end(move), to: (end(move) - release - 1) / 60, airborne: true },
  ];
}

function overheadPass(move: 'overhead-pass' | 'entry-pass'): Phase[] {
  const release = marker(move, 'release');
  return [
    { clip: '1SfbY7', end: release, to: 23 / 60 },
    { clip: '1SfbY7', end: release + 1, from: 23 / 60 },
    { clip: '38oZJi', end: end(move) },
  ];
}

function looseBallDive(securesBall: boolean): Phase[] {
  const move = 'dive-loose-ball';
  const land = marker(move, 'land');
  const reach: Phase[] = [
    { clip: '35lSSz', end: marker(move, 'leave'), from: 0.27, to: 0.5 },
    { clip: '7k4T1', end: marker(move, 'secure'), from: 0.2, to: 0.387, blend: 3 },
    { clip: '7k4T1', end: land, from: 0.387, to: 0.416 },
    { clip: '2C6qWz', end: 23, from: 0, to: 0, blend: 7, airborne: false },
  ];
  return securesBall
    ? [
        ...reach,
        { clip: '2C6qWz', end: 37, from: 0.69, to: 1.333, blend: 6, airborne: false },
        { clip: '4gLfVu', end: end(move), from: 0.02, to: 0.08, blend: 3, airborne: false },
      ]
    : [...reach, { clip: '2C6qWz', end: end(move), from: 0, to: 0, airborne: false }];
}

const takes: Record<HoopsMove, Take[]> = {
  idle: [
    hold('idle', '18uDHw', 0, 1.4),
    hold('idle', '1p0MZd', 0, 1.26),
    hold('idle', '1HXn4m', 0, 0.24),
  ],
  walk: [directionalStep('4a7SSL', 'walk')],
  jog: ['3LG1A4'],
  run: ['38Az33'],
  sprint: ['2tvIGf'],
  backpedal: ['3QRtEE'],
  slide: ['1nhYK8'],
  'stance-defense': ['3mZiqI', '2csIrV'],
  'stance-deny': ['3mZiqI'],
  'hands-up': [hold('hands-up', '18qVr2', 5 / 60, 6 / 60)],
  'triple-threat': ['3mZiqI'],
  'post-up': [hold('post-up', '3mZiqI', 0.0657)],
  'post-front': ['3mZiqI'],
  'box-out': [hold('box-out', '2c99Yh', 0.9)],
  'set-screen': [hold('set-screen', '1mzhRE', 0.9)],
  'call-for-ball': [hold('call-for-ball', 'UjYKB', 0.083, 0.2159)],
  // The play calls one directional plant while the legs carry on down the cut.
  cut: [hold('cut', 'XQLq2', 17 / 60, 31 / 60)],
  'close-out': [hold('close-out', '4BoFoj', 0.11, 0.42)],
  stumble: ['3OEs5n'],
  'dribble-protect': ['nIPFn'],
  crossover: [
    dribbleTransfer('crossover', '20sjuA', 0.1, 0.24, 0.38, true, 0.59),
    dribbleTransfer('crossover', '1g6gsv', 0.0333, 0.16, 0.26, true, 0.46),
  ],
  'between-legs': [
    dribbleTransfer('between-legs', '3PJfxC', 0.2, 0.54, 0.72, false, 0.91),
    dribbleTransfer('between-legs', '4Lh2dk', 0.05, 0.134, 0.2167, false, 0.36),
  ],
  'behind-back': [dribbleTransfer('behind-back', '1KX318', 0.25, 0.35, 0.4333, false, 0.55)],
  hesitation: [dribbleTransfer('hesitation', '4Irzoh', 0.1, 0.24, 0.49, true, 0.64)],
  'in-and-out': [
    dribbleTransfer('in-and-out', '4Irzoh', 0.77, 0.91, 1.11, true, 1.32, 0.61),
  ],
  'retreat-dribble': [
    dribbleTransfer('retreat-dribble', '2TFRqT', 0.05, 0.18, 0.34, false, 0.433),
  ],
  'spin-move': [dribbleTransfer('spin-move', '1vlZpk', 0.12, 0.23, 0.38, false, 0.49)],
  'step-back': [dribbleTransfer('step-back', '2TFRqT', 0.025, 0.16, 0.31, false, 0.433)],
  'euro-step': [
    [
      { clip: '1vlZpk', end: marker('euro-step', 'plant'), to: 0.4793 },
      { clip: '1nhYK8', end: end('euro-step'), from: 0.0167, to: 0.5, blend: 3 },
    ],
  ],
  'size-up': [dribbleTransfer('size-up', '4Irzoh', 0.74, 0.88, 1.06, true, 1.31, 0.58)],
  'hop-step': [cue('hop-step', 'Jjxbs', 'plant', 0.8667)],
  'jab-step': ['3pnsHy'],
  'pump-fake': ['smq7o'],
  'rip-through': [hold('rip-through', '3mZiqI', 0.25)],
  'swing-through': [
    [
      { clip: '1SfbY7', end: anchorTick('swing-through', 'overhead'), to: 0.34 },
      { clip: '38oZJi', end: anchorTick('swing-through', 'swing-high'), to: 0.08, blend: 2 },
      { clip: '38oZJi', end: end('swing-through'), from: 0.08, to: 0.13 },
    ],
  ],
  'pass-fake': [
    [
      { clip: '2p3wS3', end: anchorTick('pass-fake', 'pass-release'), to: 5 / 60 },
      {
        clip: '2p3wS3',
        end: anchorTick('pass-fake', 'two-hands-chest'),
        to: 5 / 60,
        reverse: true,
      },
      { clip: '2p3wS3', end: end('pass-fake'), to: 0 },
    ],
  ],
  pivot: ['1vQP3K'],
  'post-drop-step': ['1vlZpk'],
  'post-hook-step': [hold('post-hook-step', '21hiNN', 0, 0.5833)],
  'up-and-under': [
    [
      { clip: '1vlZpk', end: marker('up-and-under', 'plant'), to: 0.4793 },
      { clip: '1Hm5cQ', end: end('up-and-under'), to: 0.13, blend: 3 },
    ],
  ],
  'gather-ball': [cue('gather-ball', '3mzb0P', 'secure', 0.11, 0.235)],
  'pick-up-dribble': [hold('pick-up-dribble', '3mzb0P', 0.04, 0.23)],
  jumper: jumpShots('jumper'),
  three: jumpShots('three'),
  'pull-up': jumpShots('pull-up', '1Hm5cQ', 0.11),
  fadeaway: [fadeaway()],
  floater: [jumpRelease('floater', '3mXJSa', '3mXJSb', 11 / 60)],
  hook: [jumpRelease('hook', '21hiNN', '3BD06P', 10 / 60)],
  layup: [jumpRelease('layup', '2t2Q4U', '2t2Q4V', 8 / 60, '4KKXVh')],
  'reverse-layup': [jumpRelease('reverse-layup', '2t2Q4U', '1eZxCn', 11 / 60, '4KKXVh')],
  'finger-roll': [jumpRelease('finger-roll', '2t2Q4U', '1UBk7k', 10 / 60, '4KKXVh')],
  'dunk-one-hand': [
    [
      { clip: '4N6Xqc', end: marker('dunk-one-hand', 'leave') },
      { clip: '4He3rz', end: marker('dunk-one-hand', 'release'), to: 0.35 },
      { clip: '4He3rz', end: marker('dunk-one-hand', 'release') + 2, from: 0.35 },
      { clip: '4He3s0', end: marker('dunk-one-hand', 'release') + 9, to: 0.12 },
      { clip: '4He3s2', end: marker('dunk-one-hand', 'land'), to: 0.32, blend: 5 },
      { clip: '4He3s2', end: end('dunk-one-hand'), from: 0.32, to: 0.4 },
    ],
  ],
  'dunk-two-hand': [
    [
      { clip: '1wc94R', end: marker('dunk-two-hand', 'leave') },
      { clip: '435atW', end: marker('dunk-two-hand', 'release'), to: 0.2667 },
      ...twoHandDunkLanding('dunk-two-hand', 0.2667),
    ],
  ],
  'dunk-alley-oop': [
    [
      { clip: '1wc94R', end: marker('dunk-alley-oop', 'leave') },
      { clip: 'Vwh69', end: marker('dunk-alley-oop', 'secure'), to: 10 / 60, blend: 2 },
      { clip: '435atW', end: marker('dunk-alley-oop', 'release'), to: 0.2692, blend: 2 },
      ...twoHandDunkLanding('dunk-alley-oop', 0.2692),
    ],
  ],
  // Native rebound redirect: gather, redirect, descend and recover on the same planted foot.
  'tip-in': [
    [
      { clip: 'L4SZI', end: marker('tip-in', 'leave'), from: 0, to: 10 / 60 },
      { clip: '19tnGf', end: marker('tip-in', 'release'), from: 0, to: 3 / 60 },
      { clip: '19tnGf', end: 34, from: 3 / 60, to: 12 / 60 },
      { clip: '19tnGg', end: marker('tip-in', 'land') - 2, from: 0, to: 16 / 60 },
      { clip: '19tnGh', end: marker('tip-in', 'land'), from: 0, to: 2 / 60 },
      { clip: '19tnGh', end: end('tip-in'), from: 2 / 60, to: 14 / 60 },
    ],
  ],
  putback: [
    [
      { clip: '35lSSz', end: marker('putback', 'leave') },
      { clip: '27QKc0', end: marker('putback', 'secure') },
      { clip: '3wQJjx', end: marker('putback', 'release'), to: 0.2106, blend: 2 },
      { clip: '27QKc2', end: end('putback'), blend: 3 },
    ],
  ],
  'free-throw': [
    [
      { clip: '34DyxN', end: marker('free-throw', 'release') },
      { clip: '1LgZo0', end: end('free-throw'), to: 0.6 },
    ],
  ],
  'chest-pass': [cue('chest-pass', '2p3wS3', 'release', 5 / 60, 0.23)],
  'dribble-pass': [cue('dribble-pass', '2aF47g', 'release', 5 / 60)],
  'side-pass': [cue('side-pass', 'udUFs', 'release', 15 / 60)],
  'bounce-pass': [bouncePass('4TgmVt', 23 / 60, '2t69JQ'), bouncePass('4TgmYJ', 25 / 60, '2t6AWQ')],
  'overhead-pass': [overheadPass('overhead-pass')],
  'lob-pass': [lobPass('lob-pass')],
  'no-look-pass': [
    [
      { clip: '2SyL7T', end: marker('no-look-pass', 'release'), to: 8 / 60 },
      { clip: '2SyL7T', end: end('no-look-pass') - 5, from: 8 / 60 },
      { clip: '1TWddG', end: end('no-look-pass'), to: 5 / 60 },
    ],
  ],
  'behind-back-pass': [
    cue('behind-back-pass', '1KX318', 'release', 0.1667, 0.44).map((phase) => ({
      ...phase,
      mirror: true,
    })),
  ],
  'outlet-pass': [
    [
      { clip: '1SfbY7', end: anchorTick('outlet-pass', 'outlet-cock'), to: 0.38 },
      {
        clip: '3reIqH',
        end: marker('outlet-pass', 'release'),
        from: 0.08,
        to: 0.2667,
        blend: 2,
        airborne: true,
      },
      { clip: '2aF47g', end: end('outlet-pass'), blend: 3 },
    ],
  ],
  'entry-pass': [overheadPass('entry-pass')],
  'alley-oop-throw': [lobPass('alley-oop-throw')],
  'hand-off': [cue('hand-off', '2p3wS3', 'transfer', 0.1, 0.25)],
  'take-hand-off': [cue('take-hand-off', '3u811n', 'transfer', 0.15)],
  catch: [cue('catch', 'QDrZG', 'secure', 4 / 60)],
  'catch-low': [
    [
      { clip: '4ZRPFr', end: marker('catch-low', 'secure'), to: 0.2333 },
      { clip: '4ZRPFr', end: 9, from: 0.2333 },
      { clip: '14kH6M', end: end('catch-low') },
    ],
  ],
  'catch-shoot': [cue('catch-shoot', 'QDrZG', 'secure', 4 / 60)],
  'catch-high': [
    [
      { clip: '2zLT4B', end: marker('catch-high', 'secure'), to: 0.1603 },
      { clip: '2zLT4B', end: marker('catch-high', 'land') - 8, from: 0.1603 },
      { clip: '3b5sP4', end: end('catch-high'), blend: 2 },
    ],
  ],
  'catch-alley-oop': [
    [
      { clip: '35lSSz', end: marker('catch-alley-oop', 'leave') },
      { clip: 'Vwh69', end: marker('catch-alley-oop', 'secure'), to: 10 / 60, blend: 2 },
      { clip: '27QKc2', end: end('catch-alley-oop'), blend: 3 },
    ],
  ],
  contest: [contestJump('contest'), contestJump('contest', '1dTtAt')],
  block: [contestJump('block'), contestJump('block', '1dTtAt')],
  'block-chase': [chaseBlock()],
  'steal-reach': [cue('steal-reach', 'VATUF', 'contact', 7 / 30, 1 / 3, 0.1)],
  deflect: [
    [
      // This reaction starts on the actual deflection. Continue the outward hand past contact.
      { clip: '18dt4U', end: 5, from: 15 / 60, to: 20 / 60 },
      { clip: '2VHotL', end: end('deflect'), to: 9 / 60 },
    ],
  ],
  'take-charge': [cue('take-charge', '3GLllY', 'contact', 0.05)],
  charge: [cue('charge', '129tYI', 'contact', 0)],
  'fight-over-screen': [
    [
      { clip: '1sKmk5', end: 13, to: 0.75 },
      { clip: 'oFlRk', end: end('fight-over-screen'), blend: 3 },
    ],
  ],
  'go-under-screen': [
    [
      { clip: '1sKmk5', end: 16, to: 0.75, mirror: true },
      { clip: 'oFlRk', end: end('go-under-screen'), blend: 3 },
    ],
  ],
  'hedge-screen': [
    [
      { clip: '4KRc5V', end: 11, to: 0.5061 },
      { clip: '4KKXVi', end: end('hedge-screen'), from: 0.2333, to: 1.0333, blend: 3 },
    ],
  ],
  'screened-off': [cue('screened-off', '1JCbop', 'contact', 12 / 60, 32 / 60, 6 / 60)],
  'screen-hit': [cue('screen-hit', '1mzhRE', 'contact', 0.9)],
  'rebound-jump': [
    reboundJump('rebound-jump', '2B1pf0', 0.16, '2B1pf0', 0.47),
    reboundJump('rebound-jump', '27QKc0', 0.075, '1Zt21K', 0.23),
  ],
  'rebound-rise': [reboundJump('rebound-rise', '27QKc0', 0.075, '1Zt21K', 0.23)],
  'rebound-tip': [jumpRelease('rebound-tip', '35lSSz', '19tnGf', 0.05, '3p8oyP', 'contact')],
  'rebound-secure': [cue('rebound-secure', '1UKiPo', 'secure', 0.3379, undefined, 0.17)],
  'dive-loose-ball': [looseBallDive(false), looseBallDive(true)],
  'save-ball': [
    [
      { clip: '35lSSz', end: marker('save-ball', 'leave'), to: 0.29 },
      { clip: '2aF47g', end: marker('save-ball', 'contact'), to: 8 / 60, blend: 2 },
      { clip: '7LNYb', end: end('save-ball'), blend: 3 },
    ],
  ],
  'scoop-loose-ball': [cue('scoop-loose-ball', '3EsyBR', 'secure', 0.378)],
  'fouled-shooting': [cue('fouled-shooting', '25YJoj', 'contact', 4.8167, undefined, 4.55)],
  'shooting-foul': [cue('shooting-foul', '18dt4U', 'contact', 0.2667)],
  'and-one-landing': [hold('and-one-landing', '2dtPFD', 0, 0.7)],
  fouled: [cue('fouled', '3OEs5n', 'contact', 0.15)],
  'absorb-bump': [cue('absorb-bump', '1JCbop', 'contact', 0.4, 0.61, 0.31)],
  'body-up': [cue('body-up', '1mzhRE', 'contact', 0.9, 1.21, 0.8)],
  'tie-up': [cue('tie-up', '2p3wS3', 'contact', 0.0833, 0.1333)],
  'on-floor': [hold('on-floor', 'xrRDm', 0.5833), hold('on-floor', '2C6qWz', 0)],
  'get-up': [
    'xrRDn',
    [
      { clip: '2C6qWz', end: 28, to: 1.0 },
      { clip: '2C6qWz', end: 41, from: 1.0, to: 1.333 },
      { clip: '1p0MZd', end: end('get-up'), to: 0.14, blend: 4 },
    ],
  ],
  'help-up': [cue('help-up', '4ZRPFr', 'contact', 0.1333)],
  'helped-up': [cue('helped-up', '2z6X7Z', 'contact', 1.05)],
  'tip-off-jump': [contestJump('tip-off-jump')],
  'tip-off-wait': ['3mZiqI'],
  'free-throw-routine': ['2dRvcL', '29LdLh', '2dBDjL', '2dbs8q'],
  'lane-wait': [hold('lane-wait', '1p0MZd', 0, 0.24), hold('lane-wait', '1HXn4m', 0, 0.24)],
  'stand-inbound': [hold('stand-inbound', '4gLfVu', 0, 0.4167)],
  'arms-up-foul': [hold('arms-up-foul', 'yI6FS', 0, 1.5)],
  'point-to-bench': [hold('point-to-bench', '9LqZ1', 1.1, 3.6333)],
  'high-five': [
    [
      { clip: '1zpsZX', end: marker('high-five', 'contact'), to: 0.48 },
      { clip: '1zpsZX', end: end('high-five'), to: 0.48, reverse: true },
    ],
  ],
  'chest-bump': [
    [
      // Use the squat and rise of a two-foot landing in reverse. The worker
      // supplies the lift and the renderer brings the chests together at contact.
      { clip: '1E0Dck', end: marker('chest-bump', 'leave'), from: 0.16, to: 0.38, reverse: true },
      { clip: '1E0Dck', end: marker('chest-bump', 'contact'), to: 0.16, reverse: true },
      { clip: '1E0Dck', end: marker('chest-bump', 'land'), to: 0.1 },
      { clip: '1E0Dck', end: end('chest-bump'), from: 0.1, to: 0.38 },
    ],
  ],
  celebrate: [hold('celebrate', '4LEDkm', 0, 1.48)],
  'celebrate-big': [
    [
      { clip: '1zpsZX', end: 24, to: 0.75 },
      { clip: 'yI6FS', end: end('celebrate-big'), blend: 4 },
    ],
  ],
  dejected: ['1HXn4m', '1BA9gh'],
  'jog-back': ['3LG1A4'],
  'walk-to-bench': [directionalStep('4a7SSL', 'walk-to-bench')],
};

export const basketballPhases: Record<string, readonly Phase[]> = {
  // A two-step window before the authored stop. Forty-eight ticks at the
  // worker's 1.4 m/s walk clock cover this take's 1.12 m of travel.
  [basketballFreeThrowWalk]: [{ clip: 'WSCkO', end: 48, from: 4 / 60, to: 49 / 60 }],
};
const moves: Record<string, { clips: string[] }> = {};
for (const [move, variants] of Object.entries(takes)) {
  moves[move] = {
    clips: variants.map((take, index) => {
      if (typeof take === 'string') return take;
      const id = `${move}:${index}`;
      basketballPhases[id] = take;
      return id;
    }),
  };
}
export const basketballBinding: Pick<Binding, 'moves' | 'spaces'> = {
  spaces: { locomotion },
  moves,
};

// These windows keep both feet down and the hands relaxed. The same footage continues
// across the arena open and the player closeups.
export const basketballLineup = [
  { clip: '18uDHw', from: 0, to: 1.4 },
  { clip: '1HXn4m', from: 0, to: 0.26 },
  { clip: '9LqZ1', from: 0, to: 0.14 },
] as const;

// The windows mark hand contact, the ball's floor contact, and arrival back at the palm.
export const basketballDribble = {
  stationary: [
    { clip: 'dO7B3', push: 0.028, floor: 0.304, receive: 0.553 },
    { clip: 'nIPFn', push: 0, floor: 0.275, receive: 0.523 },
  ],
  protect: [{ clip: '4BWFms', push: 0.0, floor: 0.25, receive: 0.53 }],
  moving: [
    { clip: 'oFlRk', push: 0.24, floor: 0.65, receive: 0.24 },
    { clip: '3snpbe', push: 10 / 60, floor: 22 / 60, receive: 10 / 60 },
    { clip: '3Rx4nS', push: 4 / 60, floor: 21 / 60, receive: 4 / 60 },
  ],
};

export const basketballStyleMoves = {
  crossover: ['crossover'],
  betweenLegs: ['between-legs'],
  jumper: ['jumper', 'three', 'pull-up'],
  freeThrow: ['free-throw-routine'],
  bouncePass: ['bounce-pass'],
  defense: ['stance-defense'],
  contest: ['contest', 'block'],
  rebound: ['rebound-jump'],
  idle: ['idle'],
  lane: ['lane-wait'],
  dejected: ['dejected'],
} as const satisfies Record<
  Exclude<BasketballStyle, 'stationary' | 'moving' | 'layup' | 'dunk'>,
  readonly HoopsMove[]
>;

export const basketballFinishBankForClip: Readonly<Record<string, string>> = finishBanks;
export const basketballFinishBanks = [...new Set(Object.values(basketballFinishBankForClip))];
export type BasketballFinish = (typeof rimFinishes)[number];
export const basketballFinishById = new Map<string, BasketballFinish>(
  rimFinishes.map((f) => [f.id, f]),
);

/** Slice the original take at its own lift, release and touchdown. Both sides of each slice
 * then meet at the worker's exact marker, even when the source and move run at different speeds. */
function finishPhases(finish: BasketballFinish): Phase[] {
  const move = HOOPS_MOVES[finish.move as HoopsMove];
  const { leave, release, land } = move.markers!;
  const duration = finish.phases.reduce((n, p) => n + p.to - p.from, 0);
  const times = finish.cues as { leave: number; contact: number; land: number; secure?: number };
  const knots = [
    [0, 0],
    [times.leave, leave!],
  ];
  if (times.secure !== undefined && move.markers?.secure !== undefined)
    knots.push([times.secure, move.markers.secure]);
  knots.push(
    [times.contact, release!],
    [Math.min(duration, times.land), land!],
    [duration, move.ticks],
  );
  const phases: Phase[] = [];
  for (let i = 1; i < knots.length; i++) {
    const [a, first] = knots[i - 1],
      [b, last] = knots[i];
    if (b - a < 1e-6) {
      // Some cropped takes start at liftoff or stop at touchdown. Hold that boundary
      // pose in the worker's gather or recovery instead of retiming the release.
      const source = i === 1 ? finish.phases[0] : finish.phases.at(-1)!;
      const time = i === 1 ? source.from : source.to;
      phases.push({ clip: source.clip, from: time, to: time, end: last, blend: 0 });
      continue;
    }
    let cursor = 0;
    for (const source of finish.phases) {
      const end = cursor + source.to - source.from;
      const lo = Math.max(cursor, a),
        hi = Math.min(end, b);
      if (hi > lo + 1e-7) {
        const startTick = first + (last - first) * ((lo - a) / (b - a));
        const endTick = first + (last - first) * ((hi - a) / (b - a));
        // Finish a seam blend before the next contact and sample grip cues at full weight.
        const splice = lo === cursor && phases.length > 0 && (lo > a + 1e-6 || first === 0);
        phases.push({
          clip: source.clip,
          from: source.from + lo - cursor,
          to: source.from + hi - cursor,
          end: endTick,
          blend: splice ? Math.min(3, (endTick - startTick) / 2) : 0,
        });
      }
      cursor = end;
    }
  }
  if (phases.length) phases[phases.length - 1].end = move.ticks;
  return phases;
}

export const basketballFinishPhases: Record<string, readonly Phase[]> = Object.fromEntries(
  rimFinishes.map((finish) => [finish.id, finishPhases(finish)]),
);

export function basketballClipSources() {
  const sources = new Map<string, { mirror: boolean; airborne: boolean }>();
  const add = (clip: string, mirror: boolean, airborne: boolean) => {
    const previous = sources.get(clip);
    sources.set(clip, {
      mirror: mirror || !!previous?.mirror,
      airborne: airborne || !!previous?.airborne,
    });
  };
  for (const [move, variants] of Object.entries(takes)) {
    const def = HOOPS_MOVES[move as HoopsMove];
    const airborne = def.markers?.leave !== undefined;
    for (const [index, take] of variants.entries()) {
      const sided =
        def.sided ||
        basketballSameHandMoves.has(move) ||
        move === 'high-five' ||
        (index === 1 && (move === 'get-up' || move === 'on-floor'));
      if (typeof take === 'string') add(take, sided, airborne);
      else
        for (const phase of take)
          add(phase.clip, sided || !!phase.mirror, phase.airborne ?? airborne);
    }
  }
  for (const { clip } of locomotion.samples) if (!basketballPhases[clip]) add(clip, false, false);
  for (const { clip } of basketballPhases[basketballFreeThrowWalk]) add(clip, false, false);
  for (const { clip } of Object.values(basketballGaitTakes)) add(clip, true, false);
  for (const { clip } of Object.values(basketballDribble).flat()) add(clip, true, false);
  for (const { clip } of basketballLineup) add(clip, false, false);
  return sources;
}
