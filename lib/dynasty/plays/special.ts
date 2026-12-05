// Kicking units: every player's lane or job on kickoffs, returns, punts, punt returns, field
// goals and blocks. Spots are named by lane: L1 to L5 left of the ball, R1 to R5 right of it, U
// the front line of a return, G the wedge or the gunners, W the vise and the second returner.
import type {
  Alignment,
  LiveUnit,
  OffenseAssignment,
  Position,
  SpecialAssignment,
  SpecialSpot,
} from '../live/football';
import { ROUTES } from './routes';

type Put = [spot: SpecialSpot, position: Position, z: number, x: number];
const players = (list: Put[]): Alignment[] =>
  list.map(([spot, position, z, x]) => ({
    spot,
    position,
    at: { x, z },
    stance: spot === 'K' || spot === 'P' ? 'kick' : 'two-point',
    ...(x > -1.2 && x < 0.2 ? { onLine: true } : {}),
  }));
type Jobs = LiveUnit['assignments'];
const unit = (
  id: string,
  name: string,
  u: LiveUnit['unit'],
  ps: Alignment[],
  a: Jobs,
): LiveUnit => ({
  id,
  name,
  side: 'special',
  unit: u,
  players: ps,
  assignments: a,
});

// Kickoff: the ball on the tee, ten in a line five yards behind it (as far back as the rules let
// them start their run), the kicker behind them
const KICK_LINE: Put[] = [
  ['L5', 'S', -24, -5],
  ['L4', 'CB', -18, -5],
  ['L3', 'LB', -12, -5],
  ['L2', 'LB', -7, -5],
  ['L1', 'LB', -3, -5],
  ['R1', 'LB', 3, -5],
  ['R2', 'LB', 7, -5],
  ['R3', 'LB', 12, -5],
  ['R4', 'CB', 18, -5],
  ['R5', 'S', 24, -5],
  ['K', 'K', 0, -7],
];
const LANES: SpecialSpot[] = ['L5', 'L4', 'L3', 'L2', 'L1', 'R1', 'R2', 'R3', 'R4', 'R5'];
function kickoff(
  id: string,
  name: string,
  kind: 'kickoff' | 'squib' | 'sky' | 'mortar' | 'onside',
  x: number,
  z: number,
  hands: SpecialSpot[] = [],
): LiveUnit {
  const a: Jobs = {};
  LANES.forEach((s, i) => {
    a[s] = hands.includes(s)
      ? { do: 'hands' }
      : {
          do: 'cover',
          lane: i < 5 ? i - 5 : i - 4,
          ...(s === 'L5' || s === 'R5' ? { contain: true } : {}),
        };
  });
  a.K = { do: 'kick', kind, aim: { x, z } } satisfies SpecialAssignment;
  return unit(id, name, 'kickoff', players(KICK_LINE), a);
}

// Kick return: a front line of five, a second line of three set three yards apart (closer, three
// shoulder to shoulder would be an illegal wedge), two up backs and the returner
const RETURN_SET: Put[] = [
  ['U1', 'LB', -15, 11],
  ['U2', 'TE', -7, 11],
  ['U3', 'LB', 0, 11],
  ['U4', 'TE', 7, 11],
  ['U5', 'LB', 15, 11],
  ['G1', 'RB', -8, 32],
  ['G2', 'TE', 0, 32],
  ['G3', 'RB', 8, 32],
  ['W1', 'WR', -6, 52],
  ['W2', 'WR', 6, 52],
  ['KR', 'WR', 0, 63],
];
function kickReturn(id: string, name: string, lane: number, reverse = false): LiveUnit {
  const a: Jobs = {
    KR: { do: 'return', lane: reverse ? -lane : lane },
  };
  (['U1', 'U2', 'U3', 'U4', 'U5'] as SpecialSpot[]).forEach((s, i) => {
    a[s] = { do: 'wall', to: lane * 4, on: LANES[i * 2] };
  });
  (['G1', 'G2', 'G3'] as SpecialSpot[]).forEach((s) => (a[s] = { do: 'wedge', to: lane * 3 }));
  a.W1 = reverse ? { do: 'return', lane: -lane } : { do: 'wall', to: lane * 3, on: 'any' };
  a.W2 = { do: 'wall', to: lane * 3, on: 'any' };
  return unit(id, name, 'kick-return', players(RETURN_SET), a);
}
// Hands team: the front eight up close for an onside kick, the two up backs and the returner
// kept back over the top of them for a kick popped up or skied past the front
const HANDS_DEPTH: Partial<Record<SpecialSpot, number>> = { W1: 25, W2: 25, KR: 32 };
function handsTeam(): LiveUnit {
  const a: Jobs = {};
  for (const [s] of RETURN_SET) a[s] = { do: 'hands' };
  a.KR = { do: 'return', lane: 0 };
  return unit(
    'hands-team',
    'Hands Team',
    'kick-return',
    players(
      RETURN_SET.map(
        ([s, p, z, x]) =>
          [s, p === 'TE' || p === 'LB' ? 'WR' : p, z, Math.min(x, HANDS_DEPTH[s] ?? 14)] as Put,
      ),
    ),
    a,
  );
}

// Spread punt: five down linemen, two gunners, a three-man shield and the punter
const PUNT_SET: Put[] = [
  ['LS', 'OL', 0, -0.7],
  ['L1', 'OL', -1.3, -0.7],
  ['L2', 'LB', -2.6, -0.7],
  ['R1', 'OL', 1.3, -0.7],
  ['R2', 'LB', 2.6, -0.7],
  ['G1', 'CB', -22, -0.7],
  ['G2', 'CB', 22, -0.7],
  ['U1', 'LB', -1.6, -5.5],
  ['PP', 'S', 0, -6],
  ['U2', 'LB', 1.6, -5.5],
  ['P', 'P', 0, -14],
];
function punt(
  id: string,
  name: string,
  kind: 'punt' | 'rugby' | 'pooch',
  z: number,
  fake?: Jobs,
): LiveUnit {
  const a: Jobs = {
    LS: { do: 'snap', to: fake?.PP ? 'PP' : 'P' },
    L1: { do: 'protect-kick', gap: 'A', side: 'weak' },
    R1: { do: 'protect-kick', gap: 'A', side: 'strong' },
    L2: { do: 'protect-kick', gap: 'B', side: 'weak' },
    R2: { do: 'protect-kick', gap: 'B', side: 'strong' },
    G1: { do: 'cover', lane: -4, contain: true },
    G2: { do: 'cover', lane: 4, contain: true },
    U1: { do: 'protect-kick', gap: 'shield', side: 'weak' },
    PP: { do: 'protect-kick', gap: 'shield', side: 'strong' },
    U2: { do: 'protect-kick', gap: 'shield', side: 'strong' },
    P: { do: 'kick', kind, aim: { z } },
    ...fake,
  };
  return unit(id, name, 'punt', players(PUNT_SET), a);
}

// Punt return: six up front, a vise on each gunner, the returner
const PUNT_RETURN_SET: Put[] = [
  ['W1', 'CB', -23, 1],
  ['W2', 'CB', -21, 1.5],
  ['U1', 'LB', -4, 1],
  ['U2', 'DL', -1.5, 1],
  ['U3', 'DL', 0.5, 1],
  ['U4', 'DL', 2.5, 1],
  ['U5', 'LB', 4.5, 1],
  ['U6', 'LB', 2, 5],
  ['W3', 'CB', 21, 1.5],
  ['G1', 'CB', 23, 1],
  ['PR', 'WR', 0, 42],
];
function puntReturn(
  id: string,
  name: string,
  kind: 'return' | 'safe' | 'block',
  lane = 0,
): LiveUnit {
  const a: Jobs = {
    PR: { do: 'return', lane },
    W1: { do: 'hold-up', on: 'gunner' },
    W2: { do: 'hold-up', on: 'gunner' },
    W3: { do: 'hold-up', on: 'gunner' },
    G1: { do: 'hold-up', on: 'gunner' },
  };
  const front: SpecialSpot[] = ['U1', 'U2', 'U3', 'U4', 'U5', 'U6'];
  front.forEach((s, i) => {
    a[s] =
      kind === 'block'
        ? i === 0 || i === 4
          ? { do: 'block-kick', gap: 'edge', side: i === 0 ? 'weak' : 'strong' }
          : { do: 'block-kick', gap: i % 2 ? 'A' : 'B', side: i < 3 ? 'weak' : 'strong' }
        : kind === 'safe'
          ? { do: 'hold-up', on: 'any' }
          : { do: 'wall', to: lane * 4, on: 'any' };
  });
  return unit(id, name, 'punt-return', players(PUNT_RETURN_SET), a);
}

// Field goal and try: a tight line with wings, the holder seven yards deep, the kicker
const FG_SET: Put[] = [
  ['LS', 'OL', 0, -0.7],
  ['L1', 'OL', -1.2, -0.7],
  ['L2', 'OL', -2.4, -0.7],
  ['L3', 'TE', -3.6, -0.7],
  ['L4', 'TE', -4.4, -1.6],
  ['R1', 'OL', 1.2, -0.7],
  ['R2', 'OL', 2.4, -0.7],
  ['R3', 'TE', 3.6, -0.7],
  ['R4', 'TE', 4.4, -1.6],
  ['HLD', 'P', 0, -7],
  ['K', 'K', -1.2, -9.5],
];
function fieldGoal(id: string, name: string, fake?: Jobs): LiveUnit {
  const a: Jobs = {
    LS: { do: 'snap', to: 'HLD' },
    HLD: { do: 'hold' },
    K: { do: 'kick', kind: 'field-goal', aim: { x: 30, z: 0 } },
  };
  (['L1', 'L2', 'L3', 'L4'] as SpecialSpot[]).forEach(
    (s, i) =>
      (a[s] = { do: 'protect-kick', gap: (['A', 'B', 'C', 'D'] as const)[i], side: 'weak' }),
  );
  (['R1', 'R2', 'R3', 'R4'] as SpecialSpot[]).forEach(
    (s, i) =>
      (a[s] = { do: 'protect-kick', gap: (['A', 'B', 'C', 'D'] as const)[i], side: 'strong' }),
  );
  return unit(id, name, 'field-goal', players(FG_SET), { ...a, ...fake });
}
const FG_BLOCK_SET: Put[] = [
  ['U1', 'LB', -5, 1],
  ['U2', 'DL', -2.6, 1],
  ['U3', 'DL', -0.7, 1],
  ['U4', 'DL', 0.7, 1],
  ['U5', 'DL', 2.6, 1],
  ['U6', 'LB', 5, 1],
  ['W1', 'LB', -4, 4],
  ['W2', 'LB', 4, 4],
  ['W3', 'CB', -14, 5],
  ['G1', 'CB', 14, 5],
  ['G2', 'S', 0, 9],
];
// a man back for a long try: deep at his goal line (no deeper, however far off the kick is), where
// a kick that comes down short of it is a live ball he can field and return
const FG_DEEP_SET: Put[] = FG_BLOCK_SET.map((p) => (p[0] === 'G2' ? ['G2', 'S', 0, 60] : p));
function fieldGoalBlock(
  id: string,
  name: string,
  kind: 'middle' | 'edge' | 'safe' | 'deep',
): LiveUnit {
  const a: Jobs = {
    W3: { do: 'hold-up', on: 'any' },
    G1: { do: 'hold-up', on: 'any' },
    G2: kind === 'deep' ? { do: 'return', lane: 0 } : { do: 'hold-up', on: 'any' },
  };
  const rush: [SpecialSpot, 'A' | 'B' | 'C' | 'D' | 'edge', 'weak' | 'strong'][] = [
    ['U1', 'edge', 'weak'],
    ['U2', 'B', 'weak'],
    ['U3', 'A', 'weak'],
    ['U4', 'A', 'strong'],
    ['U5', 'B', 'strong'],
    ['U6', 'edge', 'strong'],
  ];
  for (const [s, gap, side] of rush) a[s] = { do: 'block-kick', gap, side };
  a.W1 =
    kind === 'middle' || kind === 'deep'
      ? { do: 'block-kick', gap: 'A', side: 'weak' }
      : kind === 'edge'
        ? { do: 'block-kick', gap: 'edge', side: 'weak' }
        : { do: 'hold-up', on: 'any' };
  a.W2 =
    kind === 'middle' || kind === 'deep'
      ? { do: 'block-kick', gap: 'A', side: 'strong' }
      : kind === 'edge'
        ? { do: 'block-kick', gap: 'edge', side: 'strong' }
        : { do: 'hold-up', on: 'any' };
  return unit(
    id,
    name,
    'field-goal-block',
    players(kind === 'deep' ? FG_DEEP_SET : FG_BLOCK_SET),
    a,
  );
}

const carry = (z: number): OffenseAssignment => ({
  do: 'carry',
  path: [],
  aim: { x: 3, z },
  read: 'lane',
});

export const SPECIAL_UNITS: LiveUnit[] = [
  kickoff('kickoff', 'Kickoff Deep Middle', 'kickoff', 70, 0),
  kickoff('kickoff-left', 'Kickoff Deep Left', 'kickoff', 66, -15),
  kickoff('kickoff-right', 'Kickoff Deep Right', 'kickoff', 66, 15),
  kickoff('kickoff-mortar', 'Mortar to the Goal Line', 'mortar', 62, 0),
  // a squib comes down short of the return's second line and skips on into it, not over it
  kickoff('squib', 'Squib', 'squib', 28, 0),
  kickoff('sky', 'Sky Kick', 'sky', 45, 10),
  kickoff('onside', 'Onside Pop-Up', 'onside', 12, 16, ['R3', 'R4', 'R5']),
  kickoff('onside-bounce', 'Onside Bouncer', 'onside', 11, 18, ['R3', 'R4', 'R5']),
  kickoff('onside-surprise', 'Surprise Onside', 'onside', 11, -18, ['L3', 'L4', 'L5']),
  kickReturn('return-middle', 'Middle Return', 0),
  kickReturn('return-left', 'Return Left', -3),
  kickReturn('return-right', 'Return Right', 3),
  kickReturn('return-reverse', 'Reverse Return', 3, true),
  handsTeam(),
  punt('punt', 'Spread Punt', 'punt', 0),
  punt('punt-rugby', 'Rugby Punt', 'rugby', 12),
  punt('punt-pooch', 'Pooch Punt', 'pooch', 6),
  punt('fake-punt', 'Fake Punt Run', 'punt', 0, {
    PP: carry(4),
    P: { do: 'fake', play: 'run' },
  }),
  punt('fake-punt-pass', 'Fake Punt Pass', 'punt', 0, {
    P: { do: 'pass', drop: 0, reads: [], launch: 'pocket' },
    G2: { do: 'route', route: ROUTES.out },
  }),
  puntReturn('punt-return-left', 'Punt Return Left', 'return', -3),
  puntReturn('punt-return-right', 'Punt Return Right', 'return', 3),
  puntReturn('punt-return', 'Punt Return Middle', 'return', 0),
  puntReturn('punt-safe', 'Punt Safe', 'safe'),
  puntReturn('punt-block', 'Punt Block', 'block'),
  fieldGoal('field-goal', 'Field Goal'),
  fieldGoal('extra-point', 'Extra Point'),
  fieldGoal('fake-field-goal', 'Fake Field Goal Run', {
    HLD: carry(6),
    K: { do: 'fake', play: 'run' },
  }),
  fieldGoal('fake-field-goal-pass', 'Fake Field Goal Pass', {
    HLD: { do: 'pass', drop: 0, reads: [], launch: 'rollout' },
    R4: { do: 'route', route: ROUTES.flat },
  }),
  fieldGoalBlock('fg-block-middle', 'Middle Push', 'middle'),
  fieldGoalBlock('fg-block-edge', 'Edge Block', 'edge'),
  fieldGoalBlock('fg-safe', 'Field Goal Safe', 'safe'),
  fieldGoalBlock('fg-block-deep', 'Middle Push, Man Back', 'deep'),
];
export const SPECIAL = Object.fromEntries(SPECIAL_UNITS.map((u) => [u.id, u])) as Record<
  string,
  LiveUnit
>;
