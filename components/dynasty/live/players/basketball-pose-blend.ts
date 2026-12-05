import { localVelocity, spaceFor } from '../../../../lib/dynasty/live/clips';
import type { Blend } from '../../../../lib/dynasty/live/core';
import type { FootFrame, FootHistory } from '../../../../lib/dynasty/live/pose-history';
import { framePoseLayers, type FramePose } from '../../../../lib/dynasty/live/pose-layers';
import { basketballBinding } from './basketball-binding';
export type { PoseLayer } from '../../../../lib/dynasty/live/pose-layers';

type PoseFrame = FootFrame & { blend?: Blend<string> | null };
type PoseClock = PoseFrame & { slot: number };
export type BasketballPoseHistory = FootHistory<PoseFrame>;

const SLIDE_TURN_TICKS = 6;

function slideTurn(
  player: FramePose,
  sampleTick: number,
  history: (tick: number) => PoseFrame | undefined,
): Blend<string> | undefined {
  if (player.move !== 'slide') return;
  const earliest = Math.max(
    player.since + 1,
    (player.blend?.start ?? -1) + 1,
    sampleTick - SLIDE_TURN_TICKS + 1,
  );
  let next = history(sampleTick);
  for (let tick = sampleTick; next && tick >= earliest; tick--) {
    const prior = history(tick - 1);
    if (
      !prior ||
      prior.id !== player.id ||
      prior.move !== 'slide' ||
      prior.instance !== player.instance
    )
      return;
    if (prior.dir < 0 !== next.dir < 0)
      return {
        from: 'slide',
        dir: prior.dir,
        instance: player.instance,
        cursor: prior.cursor,
        vel: localVelocity(prior),
        start: tick,
        ticks: SLIDE_TURN_TICKS,
      };
    next = prior;
  }
}

export function basketballPoseLayers(
  player: PoseClock,
  cursor: number,
  vel: Blend<string>['vel'],
  tick: number,
  history: BasketballPoseHistory,
  live = false,
) {
  const read = (at: number) => history(at, player.slot);
  const layers = framePoseLayers(player, cursor, vel, tick, read, (pose, at) =>
    slideTurn(pose, at, read),
  );
  const space = live && spaceFor(basketballBinding, player.move);
  if (!space || layers.length < 2) return layers;
  // The incoming loop already carries the outgoing lead-foot phase. Sampling the old
  // stride again would hold that leg at the old frame while the body keeps traveling.
  const lead = layers[0];
  let next = 1;
  while (next < layers.length && spaceFor(basketballBinding, layers[next].from) === space)
    lead.weight += layers[next++].weight;
  return next === 1 ? layers : [lead, ...layers.slice(next)];
}
