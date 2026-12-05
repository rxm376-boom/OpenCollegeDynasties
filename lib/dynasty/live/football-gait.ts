import { TICK } from './core';
import { MOVES } from './football';
import { variant } from './pose-history';
import { len } from './run';

export const FOOTBALL_FORWARD_GAITS = ['walk', 'jog', 'run', 'sprint'] as const;
type ForwardGait = (typeof FOOTBALL_FORWARD_GAITS)[number];

// Ground distance per cycle in metres, measured from the supporting sole for
// the in-place clips and from the original root path for the retreating clips.
// The variant order matches the live binding. The worker's gait selection still
// uses the original speed ranges.
const cycleMeters: Record<ForwardGait, readonly number[]> = {
  walk: [1.36],
  jog: [1.46],
  run: [3.02, 2.64],
  sprint: [4.22, 3.17],
};
const directionalMeters: Readonly<Partial<Record<string, number>>> = {
  backpedal: 0.93,
  shuffle: 0.92,
};
const footworkMode = (move: string) => (move === 'dropback' ? 'backpedal' : move);

export function isFootballForwardGait(move: string): move is ForwardGait | 'jog-off' {
  return move === 'jog-off' || Object.hasOwn(cycleMeters, move);
}

export function footballGaitVariant(id: string, variants: number) {
  return variant(id, 0, variants);
}

/** Walk, jog, run and sprint share foot phases and interpolate only their pose and cadence. */
export function footballForwardPair(speed: number) {
  const faster = FOOTBALL_FORWARD_GAITS.findIndex((move) => speed < MOVES[move].cycleSpeed!);
  if (faster <= 0) {
    const gait = faster === 0 ? FOOTBALL_FORWARD_GAITS[0] : FOOTBALL_FORWARD_GAITS.at(-1)!;
    return { slow: gait, fast: gait, fasterWeight: 0 };
  }
  const slow = FOOTBALL_FORWARD_GAITS[faster - 1],
    fast = FOOTBALL_FORWARD_GAITS[faster],
    low = MOVES[slow].cycleSpeed!,
    high = MOVES[fast].cycleSpeed!;
  return { slow, fast, fasterWeight: (speed - low) / (high - low) };
}

type GaitClock = { move: string; cursor: number; cycle: number; dir: number };
const definitions: Readonly<Record<string, { ticks: number }>> = MOVES;
const ownsGaitClock = (move: string) =>
  isFootballForwardGait(move) || Object.hasOwn(directionalMeters, footworkMode(move));

/** A speed change does not start a new step. Keep the entire cycle count for replay foot locks. */
export function carryFootballGaitClock(
  player: GaitClock,
  from: string,
  cursor: number,
  dir: number,
) {
  if (
    !ownsGaitClock(from) ||
    !ownsGaitClock(player.move) ||
    (from === player.move && dir === player.dir)
  )
    return;
  const mirrored = dir < 0 !== player.dir < 0;
  const cycle = cursor / definitions[from].ticks + (mirrored ? 0.5 : 0);
  player.cursor = cycle * definitions[player.move].ticks;
  player.cycle = Math.floor(player.cursor / definitions[player.move].ticks);
}

function forwardMeters(gait: ForwardGait, id: string) {
  const takes = cycleMeters[gait];
  return takes[footballGaitVariant(id, takes.length)];
}

export function footballGaitCycleMeters(move: ForwardGait | 'backpedal' | 'shuffle', id: string) {
  if (move === 'backpedal' || move === 'shuffle') return directionalMeters[move]!;
  return forwardMeters(move, id);
}

export function footballForwardCycleMeters(speed: number, id: string) {
  const { slow, fast, fasterWeight } = footballForwardPair(speed);
  const short = forwardMeters(slow, id);
  const long = forwardMeters(fast, id);
  return short + (long - short) * fasterWeight;
}

/** Move the foot clock by distance travelled, calibrated to each live take and body size. */
export function footballGaitIncrement(
  player: { move: string; id: string; vx: number; vz: number },
  unit: number,
  scale: number,
) {
  const directional = directionalMeters[footworkMode(player.move)];
  if (!ownsGaitClock(player.move)) return;
  const speed = len(player.vx, player.vz);
  const travelled = speed * unit * TICK;
  const ticks = definitions[player.move].ticks;
  if (directional) return (travelled * ticks) / (directional * scale);
  return (travelled * ticks) / (footballForwardCycleMeters(speed, player.id) * scale);
}
