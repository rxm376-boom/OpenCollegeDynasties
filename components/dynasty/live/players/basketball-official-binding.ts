import { loop, once } from '../../../../lib/dynasty/live/core';
import { OFFICIAL_MOVES, type OfficialMove } from '../../../../lib/dynasty/live/hoops';
import type { CourtOfficialMove } from '../basketball-tip';

export const officialRenderMoves = {
  ...OFFICIAL_MOVES,
  'ref-tip-ready': loop(),
  'ref-tip-toss': once(42),
};

export const officialRig = {
  model: '/assets/players/basketball/models/referee-live.glb',
  bank: '/assets/players/basketball/animations/staff/live-officials.glb',
  prefix: 'basketball_staff_',
  // The direction of the extended arm at the possession signal's source cue.
  pointAngle: Math.atan2(-0.7121, 0.7021),
};

// Ground travel of the two authored steps, sampled every five frames from frame 4.
export const officialWalk = {
  clip: 'WSCkO',
  from: 4 / 60,
  to: 49 / 60,
  travel: [0, 0.174, 0.352, 0.52, 0.666, 0.781, 0.877, 0.97, 1.054, 1.122],
};

/** Planted bend to the floor, then rise with the ball at the chest. */
export const officialPickup = { clip: '3EsyBR', contact: 0.276 };

type Hand = 'hifiveShape' | 'fistShape' | 'threeSignalShape' | 'thumbSignalShape';
export type OfficialPhase = {
  clip: string;
  end: number;
  from?: number;
  to?: number;
  blend?: number;
  left?: Hand;
  right?: Hand;
};

function signal(move: OfficialMove) {
  const tick = OFFICIAL_MOVES[move].markers?.signal;
  if (tick === undefined) throw new Error(`Missing official signal marker ${move}`);
  return tick;
}

function atSignal(
  move: OfficialMove,
  clip: string,
  from: number,
  cue: number,
  hands: Pick<OfficialPhase, 'left' | 'right'> = {},
): OfficialPhase[] {
  const end = OFFICIAL_MOVES[move].ticks;
  return [
    { clip, end: signal(move), from, to: cue, ...hands },
    { clip, end, from: cue, ...hands },
  ];
}

const standing = { clip: 'AFSUf', from: 0, to: 0.12 };

export const officialPhases: Readonly<Record<CourtOfficialMove, readonly OfficialPhase[]>> = {
  'ref-stand': [{ ...standing, end: OFFICIAL_MOVES['ref-stand'].ticks }],
  'ref-tip-ready': [{ ...standing, end: officialRenderMoves['ref-tip-ready'].ticks }],
  'ref-tip-toss': [{ ...standing, end: officialRenderMoves['ref-tip-toss'].ticks }],
  'ref-run': [{ clip: 'UNOoC', end: OFFICIAL_MOVES['ref-run'].ticks }],
  'ref-foul': [
    { clip: '1zpsZX', end: signal('ref-foul'), to: 0.8, right: 'fistShape' },
    { clip: '1zpsZX', end: 58, from: 0.8, right: 'fistShape' },
    { clip: '9LqZ1', end: OFFICIAL_MOVES['ref-foul'].ticks, from: 2.0333, blend: 6 },
  ],
  'ref-held-ball': atSignal('ref-held-ball', 'held-ball', 0, 0.24, {
    left: 'thumbSignalShape',
    right: 'thumbSignalShape',
  }),
  'ref-point': atSignal('ref-point', '9LqZ1', 1.1, 1.7333),
  'ref-three': atSignal('ref-three', 'three-point-attempt', 0.34, 0.55, {
    right: 'threeSignalShape',
  }),
  'ref-good': atSignal('ref-good', 'made-three-pointer', 0.34, 0.6, {
    left: 'threeSignalShape',
    right: 'threeSignalShape',
  }),
};
