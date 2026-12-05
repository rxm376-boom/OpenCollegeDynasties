// Presentation only. The real toss and its choices still belong to the game.
import { TICK_HZ } from '../../../lib/dynasty/live/core';
import { footballGaitIncrement } from '../../../lib/dynasty/live/football-gait';
import {
  METRES_PER_YARD,
  MOVES,
  type Frame,
  type OfficialFrame,
  type PlayerFrame,
} from '../../../lib/dynasty/live/football';
import type { FootballFootHistory } from './players/football-footwork';

export const TUNNEL_SECONDS = 2.8;
const WALK_SECONDS = 3.25;
export const RUNOUT_SECONDS = TUNNEL_SECONDS + WALK_SECONDS;
export const COIN_RELEASE_SECONDS = 0.36;
export const COIN_FLIGHT_SECONDS = 0.86;
export const COIN_TOSS_SECONDS = 1.65;

const captains = Array.from({ length: 22 }, (_, slot) => slot % 11 < 3);
const noPlayers = captains.map(() => false);
const referee: OfficialFrame = {
  x: 0,
  z: 1.26,
  facing: -Math.PI / 2,
  vx: 0,
  vz: 0,
  move: 'official-stand',
  since: 0,
  cursor: 0,
  instance: 0,
  blend: null,
  dir: 0,
  aim: null,
};

function resting(p: PlayerFrame, slot: number, tick: number): PlayerFrame {
  return {
    ...p,
    y: 0,
    vx: 0,
    vz: 0,
    move: 'idle',
    since: 0,
    cursor: tick * (0.84 + (slot % 3) * 0.05) + slot * 11,
    instance: 0,
    blend: null,
    dir: 0,
    partner: -1,
    ball: false,
    controlled: false,
    down: false,
  };
}

function runner(p: PlayerFrame, tick: number): PlayerFrame {
  const slot = p.slot % 11;
  const speed = 6.15 + (slot % 3) * 0.22;
  return {
    ...resting(p, slot, tick),
    x: -58 - Math.floor(slot / 3) * 2.05 + (tick / TICK_HZ) * speed,
    z: -11 + (slot % 3) * 1.48 + Math.floor(slot / 3) * 0.16,
    facing: 0,
    vx: speed,
    move: 'run',
    cursor:
      tick *
        footballGaitIncrement({ id: p.id, move: 'run', vx: speed, vz: 0 }, METRES_PER_YARD, 1)! +
      slot * 8.7,
  };
}

function captain(p: PlayerFrame, tick: number): PlayerFrame {
  const slot = p.slot % 11;
  const side = p.slot < 11 ? -1 : 1;
  const x = side * (slot === 1 ? 1.35 : 1.68);
  const z = (slot - 1) * 1.02 - 0.3;
  const idle = resting(p, p.slot, tick);
  const facing = Math.atan2(referee.z - z, -x);
  const delay = slot * 0.11 + (side === 1 ? 0.08 : 0);
  const t = tick / TICK_HZ - delay;
  const duration = 2.85 - slot * 0.05;
  const direction = side === -1 ? 0 : Math.PI;
  const rate = 1.05 + slot * 0.055;
  const phase = slot * 13 + (side === 1 ? 26 : 0);
  if (t >= duration) return { ...idle, x, z, facing };

  // Most of the approach is at walking speed. Ease into the planted stance over the last step.
  const accelerate = 0.22;
  const settle = 0.42;
  const elapsed = Math.max(0, t);
  const remaining = duration - elapsed;
  const k = Math.min(1, remaining / settle);
  const start = Math.min(1, elapsed / accelerate);
  const speed = MOVES.walk.cycleSpeed! * rate;
  const step = footballGaitIncrement(
    { id: p.id, move: 'walk', vx: speed, vz: 0 },
    METRES_PER_YARD,
    1,
  )!;
  const startLag = (accelerate * (1 - (1 - start) ** 2)) / 2;
  const walkCursor = (time: number) => {
    const lag = (accelerate * (1 - Math.max(0, 1 - time / accelerate) ** 2)) / 2;
    const braking = Math.max(0, 1 - (duration - time) / settle);
    return phase + (time - lag - (braking * braking * settle) / 2) * TICK_HZ * step;
  };
  const distance =
    speed * (Math.max(0, remaining - settle) + (settle * k * k) / 2 - accelerate / 2 + startLag);
  const stopBlend = 0.18;
  const stopping = remaining < stopBlend;
  return {
    ...idle,
    x: x + side * distance,
    z,
    facing:
      direction + Math.atan2(Math.sin(facing - direction), Math.cos(facing - direction)) * (1 - k),
    vx: -side * speed * k * start,
    move: t < 0 || stopping ? 'idle' : 'walk',
    instance: stopping ? 2 : t >= 0 ? 1 : 0,
    since: (delay + (stopping ? duration - stopBlend : 0)) * TICK_HZ,
    cursor: t < 0 || stopping ? idle.cursor : walkCursor(t),
    blend:
      t < 0 || (t >= accelerate && !stopping)
        ? null
        : {
            from: stopping ? 'walk' : 'idle',
            cursor: stopping
              ? walkCursor(duration - stopBlend)
              : resting(p, p.slot, delay * TICK_HZ).cursor,
            dir: 0,
            instance: stopping ? 1 : 0,
            vel: [stopping ? (speed * stopBlend) / settle : 0, 0],
            start: (delay + (stopping ? duration - stopBlend : 0)) * TICK_HZ,
            ticks: (stopping ? stopBlend : accelerate) * TICK_HZ,
          },
  };
}

export function footballPregame(
  f: Frame,
  stage: 'open' | 'runout' | 'toss',
  seconds: number,
  homeFirst: boolean,
) {
  const players: PlayerFrame[] = f.players;
  const tunnel = stage === 'runout' && seconds < TUNNEL_SECONDS;
  const tick =
    (tunnel ? seconds : stage === 'runout' ? seconds - TUNNEL_SECONDS : WALK_SECONDS + seconds) *
    TICK_HZ;
  const visible =
    stage === 'open'
      ? noPlayers
      : tunnel
        ? captains.map((_, slot) => slot < 11 === homeFirst)
        : captains;
  const actor = tunnel ? runner : captain;
  const history: FootballFootHistory | undefined =
    stage === 'runout'
      ? (at, slot) => (visible[slot] ? actor(players[slot], at) : undefined)
      : undefined;
  const frame: Frame = {
    ...f,
    tick,
    players: players.map((p) => (visible[p.slot] ? actor(p, tick) : p)),
    officials: stage === 'toss' || (stage === 'runout' && !tunnel) ? [referee] : [],
    phase: 'over',
    kick: null,
    paths: [],
    target: -1,
    ball: { ...f.ball, state: 'dead', holder: -1, controller: -1, anchor: null },
  };
  return { frame, visible, history };
}
