/**
 * Illustrative DTOs only. All timing, geometry and IDs are provisional.
 * These are independent scenarios, not a simulation or an approved motion set.
 */
import type {
  ActionInstance,
  AthleteState,
  BallState,
  InteractionState,
  MotionProfile,
  PairDefinition,
  RenderFrame,
  TransformCurve,
} from './contract';

const identity = [0, 0, 0, 1] as const;
const zero = [0, 0, 0] as const;

const shotAnchor: TransformCurve = {
  interpolation: 'linear-position-shortest-slerp-rotation',
  keys: [
    { localSeconds: 0, position: [0, 1.5, -0.3], rotation: identity },
    { localSeconds: 0.4, position: [0, 2, -0.4], rotation: identity },
    { localSeconds: 1, position: [0, 1.5, -0.3], rotation: identity },
  ],
};

export const provisionalShotProfile = {
  id: 'basketball.shot.stationary.example',
  actionId: 'basketball.shot',
  sport: 'basketball',
  readiness: 'provisional',
  compatibleBodyProfiles: ['basketball.adult.example'],
  mode: 'once',
  durationSeconds: 1,
  allowedClockRate: [1, 1],
  phases: [
    { id: 'prepare', fromSeconds: 0, toSeconds: 0.4 },
    { id: 'follow-through', fromSeconds: 0.4, toSeconds: 1 },
  ],
  markers: [
    { id: 'release', localSeconds: 0.4, meaning: 'release-window' },
    { id: 'complete', localSeconds: 1, meaning: 'complete' },
  ],
  movement: 'controller',
  trajectory: null,
  anchors: { 'ball.both': shotAnchor },
  contacts: [],
  interruptions: [{ fromSeconds: 0, toSeconds: 0.4, reasons: ['block', 'lost-ball'] }],
} satisfies MotionProfile;

const shot: ActionInstance = {
  id: 'shot-1',
  profileId: provisionalShotProfile.id,
  startedAt: 0,
  clock: { referenceTime: 0, localSecondsAtReference: 0, rate: 1 },
  entry: null,
  interaction: null,
};

function athlete(
  id: string,
  action: ActionInstance,
  position: AthleteState['root']['position'] = zero,
  facingYaw = 0,
): AthleteState {
  return {
    id,
    teamId: id === 'defender' ? 'away' : 'home',
    bodyProfileId: 'basketball.adult.example',
    bodyScale: 1,
    appearanceKey: 'placeholder',
    root: {
      position,
      facingYaw,
      velocity: zero,
      yawVelocity: 0,
      ground: { heightM: 0, normal: [0, 1, 0], supported: true },
    },
    action,
  };
}

const defenderAction: ActionInstance = {
  id: 'contest-1',
  profileId: 'basketball.contest.example',
  startedAt: 0,
  clock: { referenceTime: 0, localSecondsAtReference: 0, rate: 1 },
  entry: null,
  interaction: null,
};

function basketballFrame(
  sequence: number,
  time: number,
  shooterAction: ActionInstance,
  ball: BallState,
  events: RenderFrame['events'] = [],
  kind: RenderFrame['kind'] = 'critical-transition',
): RenderFrame {
  return {
    matchId: 'basketball-example',
    sequence,
    time,
    tickIndex: Math.floor(time * 60 + 1e-9),
    kind,
    athletes: [
      athlete('shooter', shooterAction),
      athlete('defender', defenderAction, [0, 0, -0.8], Math.PI),
    ],
    ball,
    interactions: [],
    events,
    discontinuities: [],
  };
}

/** At local 0.3 the linear anchor is [0, 1.875, -0.375]. */
export const beforeRelease = basketballFrame(
  1,
  0.3,
  shot,
  {
    id: 'ball',
    collisionProfileId: 'basketball.ball.example',
    pose: { position: [0, 1.875, -0.375], rotation: identity },
    velocity: [0, 1.25, -0.25],
    angularVelocity: zero,
    possession: { teamId: 'home', athleteId: 'shooter' },
    constraint: {
      kind: 'attached',
      athleteId: 'shooter',
      actionInstanceId: shot.id,
      anchorId: 'ball.both',
    },
  },
  [],
  'tick-boundary',
);

const blockedReaction: ActionInstance = {
  id: 'reaction-1',
  profileId: 'basketball.blocked-reaction.example',
  startedAt: 0.35,
  clock: { referenceTime: 0.35, localSecondsAtReference: 0, rate: 1 },
  entry: null,
  interaction: null,
};

/** Alternate scenario A: interrupt before release; no release event is emitted. */
export const preReleaseBlock = basketballFrame(
  2,
  0.35,
  blockedReaction,
  {
    ...beforeRelease.ball,
    pose: { position: [0, 1.9375, -0.3875], rotation: identity },
    velocity: [2, -1, 0],
    possession: null,
    constraint: { kind: 'free', flightId: 'loose-1' },
  },
  [
    {
      sequence: 1,
      at: 0.35,
      kind: 'action.interrupted',
      athleteId: 'shooter',
      actionInstanceId: shot.id,
      reason: 'block',
      replacementInstanceId: blockedReaction.id,
    },
    {
      sequence: 2,
      at: 0.35,
      kind: 'ball.deflected',
      ballId: 'ball',
      byAthleteId: 'defender',
      newFlightId: 'loose-1',
    },
    {
      sequence: 3,
      at: 0.35,
      kind: 'action.started',
      athleteId: 'shooter',
      actionInstanceId: blockedReaction.id,
    },
  ],
);

/** Alternate scenario B: release succeeds first, then the free ball is blocked. */
export const releasedShot = basketballFrame(
  2,
  0.4,
  shot,
  {
    ...beforeRelease.ball,
    pose: { position: [0, 2, -0.4], rotation: identity },
    velocity: [0, 4, -5],
    possession: { teamId: 'home', athleteId: null },
    constraint: { kind: 'free', flightId: 'shot-flight-1' },
  },
  [
    {
      sequence: 1,
      at: 0.4,
      kind: 'ball.released',
      ballId: 'ball',
      actionInstanceId: shot.id,
      markerId: 'release',
      cycle: 0,
    },
  ],
);

export const postReleaseBlock = basketballFrame(
  3,
  0.45,
  shot,
  {
    ...releasedShot.ball,
    // Illustrative contact position, not a trajectory integration example.
    pose: { position: [0, 2.1877375, -0.65], rotation: identity },
    velocity: [2, -2, 1],
    possession: null,
    constraint: { kind: 'free', flightId: 'deflected-1' },
  },
  [
    {
      sequence: 2,
      at: 0.45,
      kind: 'ball.deflected',
      ballId: 'ball',
      byAthleteId: 'defender',
      newFlightId: 'deflected-1',
    },
  ],
);

export const provisionalTacklePair = {
  id: 'football.tackle.front.example',
  roleProfiles: {
    carrier: 'football.tackle.front.carrier.example',
    tackler: 'football.tackle.front.tackler.example',
  },
  entry: {
    carrier: { localPosition: [0, 0, 0], localYaw: 0 },
    tackler: { localPosition: [0, 0, -0.8], localYaw: Math.PI },
  },
  maximumAlignmentDistanceM: 0.05,
  maximumAlignmentYawRadians: 0.1,
  maximumRelativeEntrySpeedMps: 0.5,
} satisfies PairDefinition;

const interaction: InteractionState = {
  id: 'tackle-1',
  definitionId: provisionalTacklePair.id,
  participants: { carrier: 'carrier', tackler: 'tackler' },
  anchor: { position: zero, yaw: 0 },
  clock: { referenceTime: 1, localSecondsAtReference: 0, rate: 1 },
  status: 'active',
};

function footballRole(role: 'carrier' | 'tackler'): AthleteState {
  const entry = provisionalTacklePair.entry[role];
  return {
    ...athlete(
      role,
      {
        id: `${role}-action-1`,
        profileId: provisionalTacklePair.roleProfiles[role],
        startedAt: 1,
        clock: interaction.clock,
        entry: null,
        interaction: { id: interaction.id, role },
      },
      entry.localPosition,
      entry.localYaw,
    ),
    teamId: role === 'carrier' ? 'home' : 'away',
    bodyProfileId: 'football.adult.example',
  };
}

/** Pair entry has already been aligned by logic; renderer does not snap actors. */
export const pairedFootballEntry = {
  matchId: 'football-example',
  sequence: 1,
  time: 1,
  tickIndex: 60,
  kind: 'tick-boundary',
  athletes: [footballRole('carrier'), footballRole('tackler')],
  ball: {
    id: 'ball',
    collisionProfileId: 'football.ball.example',
    pose: { position: [0.25, 1.1, -0.2], rotation: identity },
    velocity: zero,
    angularVelocity: zero,
    possession: { teamId: 'home', athleteId: 'carrier' },
    constraint: {
      kind: 'attached',
      athleteId: 'carrier',
      actionInstanceId: 'carrier-action-1',
      anchorId: 'ball.right',
    },
  },
  interactions: [interaction],
  events: [
    {
      sequence: 1,
      at: 1,
      kind: 'interaction.changed',
      interactionId: interaction.id,
      status: 'active',
    },
  ],
  discontinuities: [],
} satisfies RenderFrame;
