import { localVelocity, spacePhase } from '../../../../lib/dynasty/live/clips';
import { TICK, type Blend } from '../../../../lib/dynasty/live/core';
import {
  FOOTBALL_FORWARD_GAITS,
  footballForwardPair,
  footballForwardCycleMeters,
  footballGaitCycleMeters,
} from '../../../../lib/dynasty/live/football-gait';
import { METRES_PER_YARD, MOVES } from '../../../../lib/dynasty/live/football';
import { smooth } from '../../../../lib/dynasty/live/pose-history';
import type { FramePose } from '../../../../lib/dynasty/live/pose-layers';

const strides = [...FOOTBALL_FORWARD_GAITS, 'jog-off', 'backpedal', 'shuffle'] as const;
type Velocity = Blend<string>['vel'];

export function hasFieldingGait(move: string) {
  return move === 'fair-catch' || move === 'catch-kick';
}

function shuffleWeight(right: number, speed: number) {
  return smooth((Math.abs(right) / speed - 0.38) / 0.5);
}

export function lowerBodyGaitMix(velocity: Velocity) {
  const [forward, right] = velocity;
  const speed = Math.hypot(forward, right);
  const weight = smooth((speed - 0.35) / 1.35);
  if (weight <= 0) return;
  const across = shuffleWeight(right, speed);
  const along = 1 - across;
  const { slow, fast, fasterWeight } = footballForwardPair(speed);
  const parts: { move: string; mirror: boolean; weight: number }[] =
    forward < 0
      ? [{ move: 'backpedal', mirror: false, weight: along }]
      : [{ move: slow, mirror: false, weight: along * (1 - fasterWeight) }];
  if (forward >= 0 && fasterWeight)
    parts.push({ move: fast, mirror: false, weight: along * fasterWeight });
  parts.push({ move: 'shuffle', mirror: right < 0, weight: across });
  return { weight, parts };
}

/** Continue the previous stride through a wave and catch with the same movement-driven clock. */
export function lowerBodyGaitPhase(
  pose: FramePose,
  cursor: number,
  time: number,
  velocity: Velocity,
  history: (at: number) => FramePose | undefined,
  scale = 1,
) {
  const prior = history(pose.since - 1);
  let at = pose.since;
  // A catch can interrupt the wave. Keep its gait rather than starting another step.
  if (prior && prior.id === pose.id && hasFieldingGait(pose.move) && hasFieldingGait(prior.move))
    at = prior.since;
  const start = history(at);
  const before = history(at - 1);
  const gait = start?.blend?.from ?? before?.move;
  const move = strides.find((entry) => entry === gait);
  let phase = move ? spacePhase(MOVES[move], start?.blend?.cursor ?? before?.cursor ?? 0) : 0;
  const id = pose.id ?? '';
  if (!start) return phase + Math.max(0, cursor) * advanceGait(velocity, id, scale);
  const whole = Math.floor(time);
  for (let tick = at; tick < whole; tick++) {
    const sample = history(tick + 1);
    phase += advanceGait(sample ? localVelocity(sample) : velocity, id, scale);
  }
  return phase + (time - whole) * advanceGait(velocity, id, scale);
}

function advanceGait(velocity: Velocity, id: string, scale: number) {
  const [forward, right] = velocity;
  const speed = Math.hypot(forward, right);
  if (!speed) return 0;
  const across = shuffleWeight(right, speed);
  const along =
    forward < 0 ? footballGaitCycleMeters('backpedal', id) : footballForwardCycleMeters(speed, id);
  const side = footballGaitCycleMeters('shuffle', id);
  return (speed * METRES_PER_YARD * TICK) / ((along * (1 - across) + side * across) * scale);
}
