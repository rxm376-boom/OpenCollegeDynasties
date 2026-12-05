import { blendWeight, localVelocity } from './clips';
import type { Blend, OfficialFrame } from './core';

export type FramePose = Pick<
  OfficialFrame<string>,
  'move' | 'since' | 'instance' | 'dir' | 'cursor' | 'facing' | 'vx' | 'vz'
> & { id?: string; blend?: Blend<string> | null };

export type PoseLayer = Omit<Blend<string>, 'start' | 'ticks'> & { at?: number; weight: number };

// An interrupted blend contributes the earlier layers that were still visible at the switch.
// Fold a sub-percent tail into the last layer to bound the number of sampled actions.
const MAX_POSE_LAYERS = 48;
const MIN_POSE_TAIL_WEIGHT = 0.004;

/** Rebuilds the pose stack from the same published frames during live play and replay. */
export function framePoseLayers(
  shown: FramePose,
  cursor: number,
  vel: Blend<string>['vel'],
  tick: number,
  history?: (tick: number) => FramePose | undefined,
  transition?: (pose: FramePose, tick: number) => Blend<string> | undefined,
): PoseLayer[] {
  const layers: PoseLayer[] = [];
  let pose = shown;
  let at: number | undefined;
  let clock = tick;
  let left = 1;

  while (layers.length < MAX_POSE_LAYERS - 1) {
    const blend = transition?.(pose, at ?? Math.floor(clock)) ?? pose.blend;
    const weight = blend ? blendWeight(blend, clock) : 1;
    layers.push({
      from: pose.move,
      dir: pose.dir,
      instance: pose.instance,
      cursor,
      vel,
      at,
      weight: left * weight,
    });
    if (!blend || weight >= 1) return layers;

    left *= 1 - weight;
    if (left < MIN_POSE_TAIL_WEIGHT) {
      layers[layers.length - 1].weight += left;
      return layers;
    }
    clock = blend.start;
    at = clock - 1;
    const prior = history?.(at);
    if (!prior || prior.id !== shown.id) {
      layers.push({
        from: blend.from,
        dir: blend.dir,
        instance: blend.instance,
        cursor: blend.cursor,
        vel: blend.vel,
        at,
        weight: left,
      });
      return layers;
    }

    // A worker can start several moves in a tick. Restore the one it actually published.
    const matches =
      prior.move === blend.from && prior.instance === blend.instance && prior.dir === blend.dir;
    cursor = matches ? blend.cursor : prior.cursor;
    vel = matches ? blend.vel : localVelocity(prior);
    pose = prior;
  }

  layers.push({
    from: pose.move,
    dir: pose.dir,
    instance: pose.instance,
    cursor,
    vel,
    at,
    weight: left,
  });
  return layers;
}
