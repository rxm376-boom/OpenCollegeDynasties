import { Vector3 } from 'three';
import { localVelocity } from '../../../../lib/dynasty/live/clips';
import { HOOPS_MOVES, type HoopsMove } from '../../../../lib/dynasty/live/hoops';
import {
  smooth,
  variant,
  type FootFrame,
  type FootHistory,
} from '../../../../lib/dynasty/live/pose-history';
import { basketballGaitTakes } from './basketball-binding';

type Gait = keyof typeof basketballGaitTakes;
type Transition = { kind: Gait; at: number; mirror: boolean; interrupted?: number };
export type GaitView = { gaitTransition?: Transition };

const forwardGaits = new Set(['walk', 'jog', 'run', 'sprint', 'jog-back']);
const stand = new Set(['idle', 'stance-defense', 'stance-deny', 'post-front']);
const defensiveSteps = new Set(['slide', 'backpedal']);

/** Detect a change in motion on the presented court frames. The same history is available
 *  when seeking a replay, so starting a step never depends on browser frame rate. */
export function nextGaitTransition(
  p: FootFrame,
  before: FootFrame,
  last: FootFrame & GaitView,
  tick: number,
): Transition | undefined {
  const moving = forwardGaits.has(p.move) || stand.has(p.move);
  const speed = Math.hypot(p.vx, p.vz);
  const oldSpeed = Math.hypot(before.vx, before.vz);
  const previous = last.gaitTransition;
  if (previous && tick - previous.at < basketballGaitTakes[previous.kind].ticks) {
    if (previous.interrupted !== undefined)
      return tick - previous.interrupted < 5 ? previous : undefined;
    const reversed = previous.kind === 'brake' ? speed - oldSpeed > 0.13 : oldSpeed - speed > 0.13;
    const settingDefense = previous.kind === 'brake' && defensiveSteps.has(p.move);
    if (p.y > 0.04 || (!moving && !settingDefense) || reversed)
      return { ...previous, interrupted: tick };
    return previous;
  }
  if (p.y > 0.04 || before.y > 0.04 || (!moving && !defensiveSteps.has(p.move))) return;
  if (!forwardGaits.has(before.move) && !stand.has(before.move)) return;
  const [forward] = localVelocity(p);
  if (forwardGaits.has(p.move) && oldSpeed <= 0.8 && speed > 0.8 && forward > speed * 0.75)
    return { kind: 'start', at: tick, mirror: variant(p.id, p.instance, 2) === 1 };

  if (!forwardGaits.has(before.move) || oldSpeed < 1.8 || oldSpeed - speed < 0.13) return;
  const [oldForward] = localVelocity(before);
  if (oldForward < oldSpeed * 0.75) return;
  const phase =
    (last.cursor / HOOPS_MOVES[before.move as HoopsMove].ticks +
      (before.move === 'walk' ? 0.5 : 0)) %
    1;
  return { kind: 'brake', at: tick, mirror: phase < 0.27 || phase > 0.76 };
}

export function gaitSample(p: GaitView, tick: number) {
  const transition = p.gaitTransition;
  if (!transition || tick < transition.at) return;
  const take = basketballGaitTakes[transition.kind];
  const age = tick - transition.at;
  const interrupted =
    transition.interrupted === undefined ? 1 : smooth((transition.interrupted + 5 - tick) / 5);
  const weight = 0.82 * smooth(age / 4) * smooth((take.ticks - age) / 8) * interrupted;
  if (weight <= 0) return;
  return {
    ...transition,
    clip: take.clip,
    seconds: take.from + (take.to - take.from) * (age / take.ticks),
    weight,
  };
}

type GaitSample = NonNullable<ReturnType<typeof gaitSample>>;
const up = new Vector3(0, 1, 0);

/** Hold the source step at its world-space touch point as the simulated body passes over it. */
export function gaitTransitionFeet(
  sample: GaitSample,
  history: FootHistory,
  player: FootFrame,
  slot: number,
  scale: number,
) {
  const take = basketballGaitTakes[sample.kind];
  const feet: { foot: 'left' | 'right'; pos: Vector3; weight: number }[] = [];
  for (const contact of take.contacts) {
    const weight =
      sample.weight *
      smooth((sample.seconds - contact.from) / 0.04) *
      smooth((contact.to - sample.seconds) / 0.055);
    if (weight <= 0) continue;
    const at = sample.at + ((contact.from - take.from) * take.ticks) / (take.to - take.from);
    const h = history(Math.floor(at), slot),
      next = history(Math.ceil(at), slot);
    if (h?.id !== player.id || next?.id !== player.id || h.y > 0.04 || next.y > 0.04) continue;
    const fraction = at % 1;
    const delta = next.facing - h.facing;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    const pos = new Vector3(...contact.ankle);
    if (sample.mirror) pos.z *= -1;
    pos.multiplyScalar(scale).applyAxisAngle(up, -h.facing - turn * fraction);
    pos.x += h.x + (next.x - h.x) * fraction;
    pos.z += h.z + (next.z - h.z) * fraction;
    const foot = (contact.foot === 'left') !== sample.mirror ? 'left' : 'right';
    feet.push({ foot, pos, weight });
  }
  return feet;
}
