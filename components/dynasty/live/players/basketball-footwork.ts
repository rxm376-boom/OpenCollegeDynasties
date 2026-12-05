import { MathUtils, Vector3 } from 'three';
import {
  localVelocity,
  motionOf,
  spaceFor,
  spacePhase,
  spaceWeights,
} from '../../../../lib/dynasty/live/clips';
import { HOOPS_MOVES, type HoopsMove } from '../../../../lib/dynasty/live/hoops';
import {
  plantFrame,
  smooth,
  type FootFrame,
  type FootHistory,
} from '../../../../lib/dynasty/live/pose-history';
import { dribbleSpinYaw } from '../basketball-dribble';
import { basketballBinding, basketballFreeThrowWalk, basketballPhases } from './basketball-binding';
import { basketballDriveRecovery, DRIVE_STEP_TICKS, isDriveMove } from './basketball-drive-contact';
import measured from './basketball-foot-plants.json';

type Plant = { foot: string; start: number; end: number; ankle: number[] };
const plants: Readonly<Partial<Record<HoopsMove, Plant[]>>> = {
  walk: measured.walk,
  jog: measured.jog,
  run: measured.run,
  sprint: measured.sprint,
  backpedal: measured.backpedal,
  slide: measured.slide,
  'absorb-bump': measured['absorb-bump'],
  'body-up': measured['body-up'],
  'jog-back': measured.jog,
  'walk-to-bench': measured.walk,
};
const stride = new Map([
  ['walk:0', measured.walk],
  ['3LG1A4', measured.jog],
  ['38Az33', measured.run],
  ['2tvIGf', measured.sprint],
]);
const up = new Vector3(0, 1, 0);
type Side = 'left' | 'right';
const cutPlants: Readonly<Record<string, readonly Plant[] | undefined>> = measured.cuts;
export const basketballCutMoves: ReadonlySet<string> = new Set(
  Object.keys(cutPlants).map((clip) => clip.split(':')[0]),
);

export function basketballCutExitFoot(clip: string, cursor: number, mirror: boolean) {
  const plant = cutPlants[clip]?.findLast(({ start }) => start <= cursor);
  if (plant) return (plant.foot === 'left') !== mirror ? 'left' : 'right';
}

export function basketballCutFootTargets(
  history: FootHistory,
  player: FootFrame,
  slot: number,
  tick: number,
  scale: number,
  take: { clip: string; mirror: boolean },
  cursor: number,
) {
  const results: { foot: Side; pos: Vector3; weight: number }[] = [];
  const windows = cutPlants[take.clip];
  if (!windows || player.y > 0.04) return results;
  for (const plant of windows) {
    const edge = Math.min(2, (plant.end - plant.start) / 3);
    const hold = smooth((cursor - plant.start) / edge) * smooth((plant.end - cursor) / edge);
    if (!hold) continue;
    const landing = plantFrame(history, player, slot, tick, plant.start);
    if (!landing || landing.y > 0.04) continue;
    const spin = player.move === 'spin-move';
    const yaw = spin ? dribbleSpinYaw(plant.start, player.dir) : 0;
    const pos = new Vector3().fromArray(plant.ankle);
    const foot = (plant.foot === 'left') !== take.mirror ? 'left' : 'right';
    if (take.mirror) pos.z *= -1;
    pos.multiplyScalar(scale).applyAxisAngle(up, yaw - landing.facing);
    pos.x += landing.x;
    pos.z += landing.z;
    // Fade as the body leaves the plant so a long drive cannot pull the trail leg backwards.
    const travel = Math.hypot(player.x - landing.x, player.z - landing.z);
    const reach = 1 - smooth((travel - 0.15) / 0.35);
    if (reach > 0) results.push({ foot, pos, weight: hold * reach });
  }
  return results;
}

export function basketballCutLoad(move: string, cursor: number, pressure: number) {
  if (!basketballCutMoves.has(move)) return 0;
  const def = HOOPS_MOVES[move as HoopsMove];
  const plant = def.markers?.plant;
  if (plant === undefined) return 0;
  const entry = smooth((cursor + 1) / 4);
  const finish = 1 - smooth((cursor - plant) / Math.max(1, def.ticks - plant));
  // Give the upright hesitation fake its own shape. The pressure on the knees
  // shows on entry and comes back through the first stride, after the defender's read.
  if (move === 'hesitation')
    return (0.065 + 0.035 * pressure) * entry * (1 - smooth((cursor - 2) / (plant - 2)));
  const alreadyLow = move === 'behind-back' || move === 'between-legs';
  return ((alreadyLow ? 0.035 : 0.075) + 0.05 * pressure) * entry * finish;
}

// The walk begins on the opposite foot from the three run cycles.
function strideOffset(clip: string) {
  return clip === 'walk:0' ? 0.5 : 0;
}

/** A common lead foot for the walk and all three running cycles. */
export function basketballStrideOffset(move: string) {
  return move === 'walk' ? 0.5 : 0;
}

export function basketballLocomotionSamples(
  move: string,
  cursor: number,
  velocity: readonly [number, number],
) {
  const space = spaceFor(basketballBinding, move);
  if (!space) return null;
  const { speed, angle } = motionOf(velocity);
  const phase = spacePhase(HOOPS_MOVES[move as HoopsMove], cursor) + basketballStrideOffset(move);
  return Array.from(spaceWeights(space, speed, angle), ([clip, weight]) => {
    // Packed clips take a normalized phase. Authored sequences take engine ticks.
    const length = basketballPhases[clip]?.at(-1)?.end ?? 1;
    return { clip, tick: ((phase + strideOffset(clip)) % 1) * length, length, weight };
  });
}

/** Ground movement can turn the pelvis before the shoulders come around to follow it. */
export function basketballTravelAngles(
  [forward, right]: readonly [number, number],
  [previousForward, previousRight]: readonly [number, number],
  headingChange: number,
  guard: number,
) {
  const speed = Math.hypot(forward, right);
  const previous = Math.hypot(previousForward, previousRight);
  const moving = smooth((speed - 0.45) / 1.7);
  const turn = Math.atan2(Math.sin(headingChange), Math.cos(headingChange));
  const toTravel = Math.atan2(right, Math.max(1.4, Math.abs(forward)));
  return {
    hip: -MathUtils.clamp(toTravel - turn * 0.4, -0.64, 0.64) * moving * (1 - 0.34 * guard),
    bank:
      MathUtils.clamp((right - previousRight) * 0.1 + speed * turn * 0.04, -0.18, 0.18) * moving,
    pitch: MathUtils.clamp((speed - previous) * 0.1, -0.13, 0.16) * moving,
  };
}

export function basketballSlideWeights([forward, right]: readonly number[]) {
  const retreat = Math.max(0, -forward);
  const back = smooth((retreat - Math.abs(right) * 0.65 - 0.18) / 0.85);
  const step = smooth((Math.max(retreat, Math.abs(right)) - 0.25) / 2.5);
  return { back: step * back, sideways: step * (1 - back), ready: 1 - step };
}

/** The arm shading the passing lane follows the ball across the defender's chest. */
export function basketballDenyRightWeight(ballAngle: number) {
  return smooth((ballAngle + 0.28) / 0.56);
}

export function basketballSlideReversal(cursor: number) {
  const def = HOOPS_MOVES.slide;
  const phase = spacePhase(def, cursor);
  const plant = measured.slide.find(({ start, end }) => phase >= start && phase <= end);
  if (!plant) return cursor + def.ticks / 2;
  const opposite = measured.slide.find(({ foot }) => foot !== plant.foot)!;
  const progress = (phase - plant.start) / (plant.end - plant.start);
  const next = opposite.start + progress * (opposite.end - opposite.start);
  return cursor + ((next - phase + 1) % 1) * def.ticks;
}

export function basketballStepWeight(move: string, [forward, right]: readonly number[]) {
  const speed = Math.hypot(forward, right);
  if (move === 'walk') return smooth((speed - 0.38) / 1.02);
  if (move === 'backpedal') return smooth((speed - 0.45) / 1.55);
  return 1;
}

const freeThrowWalkTicks = basketballPhases[basketballFreeThrowWalk][0].end;

export function basketballFreeThrowWalkSample(cursor: number, velocity: readonly [number, number]) {
  return {
    clip: basketballFreeThrowWalk,
    tick: cursor % freeThrowWalkTicks,
    length: freeThrowWalkTicks,
    weight: smooth((Math.hypot(...velocity) - 0.18) / 0.7),
  };
}

export function basketballFootTargets(
  history: FootHistory,
  player: FootFrame,
  slot: number,
  cursor: number,
  tick: number,
  scale: number,
  velocity = localVelocity(player),
  deadBallWalk = false,
) {
  const move = player.move as HoopsMove;
  const windows = plants[move];
  if (!windows || player.y > 0.04) return [];
  const sliding = move === 'slide';
  const reacting = isDriveMove(move);
  const mirrored = HOOPS_MOVES[move].sided && player.dir < 0;
  const sources: {
    windows: Plant[];
    weight: number;
    offset: number;
    mirrored: boolean;
    ticks?: number;
  }[] = [];
  const locomotion = basketballLocomotionSamples(move, cursor, velocity);
  if (deadBallWalk && move === 'walk') {
    const step = basketballFreeThrowWalkSample(cursor, velocity);
    sources.push({
      windows: measured.freeThrowWalk,
      weight: step.weight,
      offset: 0,
      mirrored: false,
      ticks: step.length,
    });
  } else if (locomotion) {
    for (const { clip, weight } of locomotion) {
      if (clip === 'idle:0') continue;
      const contacts = stride.get(clip);
      if (!contacts) throw new Error(`Missing basketball foot plant for ${clip}`);
      sources.push({
        windows: contacts,
        weight,
        offset: strideOffset(clip) + basketballStrideOffset(move),
        mirrored: false,
      });
    }
  } else if (sliding) {
    const { sideways, back } = basketballSlideWeights(velocity);
    const support = 1 - 0.7 * smooth((Math.abs(velocity[1]) - 0.9) / 2);
    sources.push({ windows, weight: sideways * support, offset: 0, mirrored });
    sources.push({ windows: measured.backpedal, weight: back, offset: 0, mirrored: false });
  } else if (reacting) {
    const recovery = basketballDriveRecovery(move, cursor, velocity, mirrored);
    const planted = 1 - 0.58 * smooth((Math.hypot(...velocity) - 0.45) / 1.75);
    sources.push({ windows, weight: (1 - recovery.recovering) * planted, offset: 0, mirrored });
    if (recovery.forward > 0) {
      const steps = basketballLocomotionSamples(
        'run',
        recovery.runPhase * HOOPS_MOVES.run.ticks,
        velocity,
      )!;
      for (const { clip, weight } of steps) {
        const contacts = stride.get(clip);
        if (contacts)
          sources.push({
            windows: contacts,
            weight: weight * recovery.forward,
            offset: recovery.runPhase + strideOffset(clip) - cursor / DRIVE_STEP_TICKS,
            mirrored: false,
            ticks: DRIVE_STEP_TICKS,
          });
      }
    }
    sources.push({
      windows: measured.slide,
      weight: recovery.sideways,
      offset: recovery.slidePhase - cursor / DRIVE_STEP_TICKS,
      mirrored: recovery.slideMirror,
      ticks: DRIVE_STEP_TICKS,
    });
    sources.push({
      windows: measured.backpedal,
      weight: recovery.backward,
      offset: recovery.backPhase - cursor / DRIVE_STEP_TICKS,
      mirrored: false,
      ticks: DRIVE_STEP_TICKS,
    });
  } else {
    sources.push({ windows, weight: basketballStepWeight(move, velocity), offset: 0, mirrored });
  }
  const results: { foot: 'left' | 'right'; pos: Vector3; weight: number }[] = [];
  for (const source of sources) {
    if (source.weight <= 0) continue;
    const ticks = source.ticks ?? HOOPS_MOVES[move].ticks;
    const clock = cursor / ticks + source.offset;
    const cycle = Math.floor(clock);
    const phase = clock - cycle;
    for (const plant of source.windows) {
      const edge = Math.min(sliding || reacting ? 0.11 : 0.05, (plant.end - plant.start) / 3);
      const weight = smooth((phase - plant.start) / edge) * smooth((plant.end - phase) / edge);
      if (!weight) continue;
      const at = (cycle + plant.start - source.offset) * ticks;
      const landing = plantFrame(history, player, slot, tick, source.ticks ? Math.max(0, at) : at);
      if (!landing || landing.y > 0.04) continue;
      const turn = Math.cos(landing.facing - player.facing);
      const beforeLanding = Math.floor(landing.tick) - 1;
      const prior = history(beforeLanding, slot);
      const pivot =
        prior?.id === landing.id && prior.instance === landing.instance
          ? Math.acos(Math.min(1, Math.max(-1, Math.cos(landing.facing - prior.facing)))) /
            (landing.tick - beforeLanding)
          : 0;
      // A pivoting step is already rolling across the sole when it touches down.
      const turnWeight = smooth((turn - 0.5) / 0.38) * (1 - smooth((pivot - 0.055) / 0.08));
      if (turnWeight === 0) continue;
      const pos = new Vector3().fromArray(plant.ankle);
      const foot = (plant.foot === 'left') !== source.mirrored ? 'left' : 'right';
      if (source.mirrored) pos.z *= -1;
      pos.multiplyScalar(scale).applyAxisAngle(up, -landing.facing);
      pos.x += landing.x;
      pos.z += landing.z;
      results.push({ foot, pos, weight: weight * turnWeight * source.weight });
    }
  }
  return results;
}
