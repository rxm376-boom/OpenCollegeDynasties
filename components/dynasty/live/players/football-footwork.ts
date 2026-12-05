import { Vector3 } from 'three';
import { FOOT_PLANT_LOOKBACK, plantFrame, smooth } from '../../../../lib/dynasty/live/pose-history';
export { smooth };
import {
  footballForwardPair,
  isFootballForwardGait,
} from '../../../../lib/dynasty/live/football-gait';
import { MOVES } from '../../../../lib/dynasty/live/football';
import type { FootballFootFrame } from '../../../../lib/dynasty/live/football-reel';
import { footballLoopSeam, footballStrideTake } from './football-binding';
import measuredPlants from './football-foot-plants.json';

export type Foot = 'left' | 'right';
export type FootballFootHistory = (tick: number, slot: number) => FootballFootFrame | undefined;

type Plant = { foot: string; start: number; end: number; ankle: number[] };
const plants: Readonly<Partial<Record<string, Plant[]>>> = measuredPlants;
const defs: Readonly<Record<string, { ticks: number }>> = MOVES;
const mix = (a: number, b: number, weight: number) => a + (b - a) * weight;

function stridePlants(body: Pick<FootballFootFrame, 'vx' | 'vz' | 'id'>) {
  const { slow, fast, fasterWeight } = footballForwardPair(Math.hypot(body.vx, body.vz));
  return {
    slow,
    fast,
    fasterWeight,
    short: plants[footballStrideTake(slow, body.id)]!,
    long: plants[footballStrideTake(fast, body.id)]!,
  };
}

function strideHistory(
  history: FootballFootHistory,
  player: FootballFootFrame,
  slot: number,
  tick: number,
) {
  let since = player.since;
  // Gait changes keep the same unwrapped cycle. Project earlier samples to the
  // current clip's units so an already planted shoe survives a change of speed.
  while (since > tick - FOOT_PLANT_LOOKBACK) {
    const prior = history(since - 1, slot);
    if (prior?.id !== player.id || !isFootballForwardGait(prior.move) || prior.since >= since)
      break;
    since = prior.since;
  }
  return {
    body: { ...player, since },
    read: (at: number, slot: number) => {
      const frame = history(at, slot);
      if (at < since || frame?.id !== player.id || !isFootballForwardGait(frame.move)) return;
      return {
        ...frame,
        since,
        move: player.move,
        instance: player.instance,
        dir: player.dir,
        cursor: (frame.cursor / defs[frame.move].ticks) * defs[player.move].ticks,
      };
    },
  };
}

/** Derives the same anchored shoe from the live tape and an arbitrary replay seek. */
export function footballFootTargets(
  history: FootballFootHistory,
  player: FootballFootFrame,
  slot: number,
  cursor: number,
  tick: number,
  scale: number,
) {
  const gait = isFootballForwardGait(player.move) ? stridePlants(player) : undefined;
  const footwork = player.move === 'dropback' ? 'backpedal' : player.move;
  const windows = gait?.short ?? plants[footwork];
  if (!windows || player.y > 0.04) return [];
  const ticks = defs[player.move].ticks;
  const cycle = Math.floor(cursor / ticks);
  const phase = cursor / ticks - cycle;
  const seamWeight = (move: string) => {
    const duration = defs[move].ticks;
    return footballLoopSeam(move, phase * duration, duration)?.current ?? 1;
  };
  const primary = gait
    ? mix(seamWeight(gait.slow), seamWeight(gait.fast), gait.fasterWeight)
    : seamWeight(footwork);
  const continuous = gait ? strideHistory(history, player, slot, tick) : undefined;
  const targets: { foot: Foot; target: Vector3; weight: number }[] = [];
  for (const [i, plant] of windows.entries()) {
    const end = gait ? mix(plant.end, gait.long[i].end, gait.fasterWeight) : plant.end;
    const edge = Math.min(0.052, (end - plant.start) * 0.27);
    const weight = primary * smooth((phase - plant.start) / edge) * smooth((end - phase) / edge);
    if (weight <= 0) continue;
    const stamp = plantFrame(
      continuous?.read ?? history,
      continuous?.body ?? player,
      slot,
      tick,
      (cycle + plant.start) * ticks,
    );
    if (!stamp || stamp.y > 0.04) continue;
    const { facing } = stamp;
    if (Math.cos(facing - player.facing) < 0.6) continue;
    const ankle = new Vector3().fromArray(plant.ankle);
    if (gait) {
      const landed = stridePlants(stamp);
      ankle.fromArray(landed.short[i].ankle);
      ankle.lerp(new Vector3().fromArray(landed.long[i].ankle), landed.fasterWeight);
    }
    const mirror = player.dir < 0;
    const authored = plant.foot as Foot;
    const foot = mirror ? (authored === 'left' ? 'right' : 'left') : authored;
    if (mirror) ankle.z *= -1;
    ankle.multiplyScalar(scale).applyAxisAngle(new Vector3(0, 1, 0), -facing);
    ankle.x += stamp.x;
    ankle.z += stamp.z;
    targets.push({ foot, target: ankle, weight });
  }
  return targets;
}
