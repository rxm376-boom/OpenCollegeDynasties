import { TICK_HZ } from '../../../lib/dynasty/live/core';
import {
  METRES_PER_YARD,
  MOVES,
  type Frame,
  type PlayerFrame,
} from '../../../lib/dynasty/live/football';
import {
  footballForwardCycleMeters,
  isFootballForwardGait,
} from '../../../lib/dynasty/live/football-gait';

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const turn = (from: number, to: number, k: number) =>
  from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

/** A presentation path. The authoritative lineup still comes from the next snap's first frame. */
export function planFootballHuddle(
  from: Frame,
  targets: PlayerFrame[],
  nextFrame = from,
  swapSides = false,
) {
  const jog = MOVES.jog.cycleSpeed!;
  const previous: PlayerFrame[] = from.players;
  const previousById = new Map(previous.map((p) => [p.id, p]));
  const kept = new Set(targets.map((p) => p.id));
  const replaced = previous.filter((p) => !kept.has(p.id));
  const paths = targets.map((to) => {
    const slot = (to.slot + (swapSides ? 11 : 0)) % 22;
    const substitute = replaced.findIndex((p) => p.slot === slot);
    const sameTeam = (p: PlayerFrame) => p.slot < 11 === slot < 11;
    const replacement = substitute >= 0 ? substitute : replaced.findIndex(sameTeam);
    const p =
      previousById.get(to.id) ??
      (replacement >= 0 ? replaced.splice(replacement, 1)[0] : previous[slot]);
    const dx = to.x - p.x,
      dz = to.z - p.z,
      distance = Math.hypot(dx, dz),
      heading = distance > 0.05 ? Math.atan2(dz, dx) : p.facing,
      rise =
        p.move === 'get-up'
          ? Math.max(0, MOVES['get-up'].ticks - p.cursor) / TICK_HZ
          : p.down
            ? MOVES['get-up'].ticks / TICK_HZ
            : 0,
      duration = Math.max(0.22, distance / (jog * 1.25) + 0.25),
      ramp = Math.min(0.28, duration / 2),
      speed = distance / (duration - ramp);
    const strideRate =
      (MOVES.jog.ticks * METRES_PER_YARD) / footballForwardCycleMeters(speed, to.id);
    return { p, to, dx, dz, distance, heading, rise, duration, ramp, speed, strideRate };
  });
  const end = Math.max(...paths.map(({ rise, duration }) => rise + duration));

  return {
    end,
    at(seconds: number, frame = nextFrame, tick = frame.tick): Frame {
      const players = paths.map<PlayerFrame>(
        ({ p, to, dx, dz, distance, heading, rise, duration, ramp, speed, strideRate }) => {
          const livePlayers: PlayerFrame[] = frame.players;
          const target = frame === from ? to : livePlayers[to.slot];
          const t = seconds - rise;
          if (t >= duration) return target;
          if (t < 0) {
            const start = p.move === 'get-up' ? p.cursor : 0;
            return {
              ...to,
              x: p.x,
              y: p.y * (1 - clamp(seconds / rise)),
              z: p.z,
              facing: p.facing,
              vx: 0,
              vz: 0,
              move: 'get-up' as const,
              cursor: start + seconds * TICK_HZ,
              since: tick - seconds * TICK_HZ,
              blend:
                p.move === 'get-up'
                  ? p.blend
                  : {
                      from: p.move,
                      cursor: p.cursor,
                      dir: p.dir,
                      instance: p.instance,
                      vel: [p.vx, p.vz],
                      start: tick - seconds * TICK_HZ,
                      ticks: 0.18 * TICK_HZ,
                    },
            };
          }
          const start = clamp(t / ramp),
            stop = clamp((duration - t) / ramp);
          // Integrate the two speed ramps so the jog decelerates to a standing pose at the mark.
          const travelled = speed * (t - (ramp / 2) * (start * (2 - start) + (1 - stop) ** 2));
          const k = distance > 0.05 ? clamp(travelled / distance) : clamp(t / duration);
          const stride = distance > 0.35;
          const stopping = t > duration - ramp;
          const outgoing = stopping && stride ? 'jog' : rise ? 'get-up' : p.move;
          const phase = isFootballForwardGait(p.move)
            ? (p.cursor / MOVES[p.move].ticks) * MOVES.jog.ticks
            : (to.slot % 11) * 7;
          const jogCursor = (d: number) => d * strideRate + phase;
          const blendSeconds = stopping ? t - (duration - ramp) : t;
          const move = !stopping && stride ? 'jog' : target.move;
          const walkingFacing = turn(p.facing, heading, start);
          return {
            ...target,
            x: p.x + dx * k + (target.x - to.x) * k,
            y: p.y * (1 - start),
            z: p.z + dz * k + (target.z - to.z) * k,
            facing: stride
              ? turn(walkingFacing, target.facing, 1 - stop)
              : turn(p.facing, target.facing, k),
            vx: Math.cos(heading) * speed * start * stop,
            vz: Math.sin(heading) * speed * start * stop,
            move,
            since: tick - blendSeconds * TICK_HZ,
            cursor: move === 'jog' ? jogCursor(travelled) : target.cursor,
            instance: target.instance + (stopping ? 2 : 1),
            dir: move === 'jog' ? 0 : target.dir,
            partner: -1,
            blend:
              blendSeconds < ramp
                ? {
                    from: outgoing,
                    cursor:
                      stopping && stride
                        ? jogCursor(distance - speed * (ramp / 2))
                        : rise
                          ? MOVES['get-up'].ticks
                          : p.cursor,
                    dir: outgoing === 'jog' || rise ? 0 : p.dir,
                    instance: p.instance,
                    vel:
                      stopping && stride
                        ? [Math.cos(heading) * speed, Math.sin(heading) * speed]
                        : [p.vx, p.vz],
                    start: tick - blendSeconds * TICK_HZ,
                    ticks: ramp * TICK_HZ,
                  }
                : target.blend,
          };
        },
      );
      return { ...frame, tick, players };
    },
  };
}

export function huddleMarks(from: Frame, x: number, z: number, attack: number, swapped: boolean) {
  return from.players.map((p) => {
    const side = p.slot < 11 !== swapped ? -1 : 1;
    const cx = x + side * attack * 8;
    const angle = ((p.slot % 11) / 11) * Math.PI * 2;
    return {
      ...p,
      x: cx + Math.cos(angle) * 1.15,
      z: z + Math.sin(angle) * 1.15,
      y: 0,
      facing: angle + Math.PI,
      vx: 0,
      vz: 0,
      move: 'huddle' as const,
      cursor: 0,
      blend: null,
      dir: 0 as const,
      partner: -1,
      ball: false,
      controlled: false,
      down: false,
    };
  });
}
