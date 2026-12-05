import { FIELD } from '../../../lib/dynasty/broadcast';
import { localVelocity } from '../../../lib/dynasty/live/clips';
import { TICK_HZ } from '../../../lib/dynasty/live/core';
import { MOVES, type Frame, type Move, type PlayerFrame } from '../../../lib/dynasty/live/football';
import { footballPlayers, type FootballTouchdownMotion } from './players/football-binding';
import { smooth } from './players/football-footwork';

export const TOUCHDOWN_SECONDS = 3.4;

type Position = Pick<PlayerFrame, 'x' | 'z'>;
type Travel = { to: Position; start: number; end: number; move: 'jog' | 'walk' };
type Reaction = { motion: FootballTouchdownMotion; start: number; hold?: boolean };
type Actor = {
  player: PlayerFrame;
  recover: number;
  facing: number;
  travel?: Travel;
  reaction?: Reaction;
};

export type TouchdownMark = {
  reactions: readonly (null | { motion: FootballTouchdownMotion; time: number; weight: number })[];
  carry: number;
};

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);
const angleTo = (a: Position, b: Position) => Math.atan2(b.z - a.z, b.x - a.x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const inBounds = (x: number, z: number) => ({
  x: clamp(x, -FIELD.half - FIELD.endzone + 0.55, FIELD.half + FIELD.endzone - 0.55),
  z: clamp(z, -FIELD.width / 2 + 0.55, FIELD.width / 2 - 0.55),
});
const turn = (a: number, b: number, t: number) =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * smooth(t);

function animate(from: PlayerFrame, move: Move, cursor: number, clock: number, start: number) {
  return {
    move,
    cursor,
    instance: from.instance + (move === from.move ? 0 : 1),
    dir: 0 as const,
    since: start,
    blend:
      move !== from.move && clock < start + 12
        ? {
            from: from.move,
            cursor: from.cursor,
            instance: from.instance,
            dir: from.dir,
            vel: localVelocity(from),
            start,
            ticks: 12,
          }
        : null,
  };
}

function position(actor: Actor, t: number, tick: number): PlayerFrame {
  const { player: p, recover, travel, facing } = actor;
  const now = tick + t * TICK_HZ;
  const base = { ...p, vx: 0, vz: 0, partner: -1, y: p.y * (1 - smooth(t / 0.35)) };
  if (t < recover) {
    return {
      ...base,
      ...animate(p, 'get-up', (t / recover) * MOVES['get-up'].ticks, now, tick),
    };
  }
  const standing = recover
    ? { ...p, move: 'get-up' as const, cursor: MOVES['get-up'].ticks, blend: null, dir: 0 as const }
    : p;
  const direction = travel ? angleTo(p, travel.to) : facing;
  const at = { ...base, down: false, facing: turn(p.facing, direction, (t - recover) / 0.42) };
  if (!travel || t < travel.start) {
    return {
      ...at,
      ...animate(standing, 'idle', (t - recover) * TICK_HZ, now, tick + recover * TICK_HZ),
    };
  }
  const duration = travel.end - travel.start;
  const moved = clamp((t - travel.start) / duration, 0, 1);
  const k = smooth(moved);
  const speed = (6 * moved * (1 - moved)) / duration;
  const stride = {
    x: mix(p.x, travel.to.x, k),
    z: mix(p.z, travel.to.z, k),
    vx: (travel.to.x - p.x) * speed,
    vz: (travel.to.z - p.z) * speed,
  };
  const start = tick + travel.start * TICK_HZ;
  if (moved < 1) {
    const ready = { ...standing, move: 'idle' as const, cursor: 0, blend: null, dir: 0 as const };
    return {
      ...at,
      ...stride,
      ...animate(ready, travel.move, moved * duration * TICK_HZ, now, start),
    };
  }
  const walked = {
    ...standing,
    move: travel.move,
    cursor: duration * TICK_HZ,
    facing: direction,
    vx: (travel.to.x - p.x) / duration,
    vz: (travel.to.z - p.z) / duration,
  };
  return {
    ...at,
    ...stride,
    facing: turn(direction, facing, (t - travel.end) / 0.32),
    ...animate(walked, 'idle', (t - travel.end) * TICK_HZ, now, tick + travel.end * TICK_HZ),
  };
}

/** Stage the post-whistle shot once from the finished snap. Each call only samples that plan. */
export function planTouchdown(frame: Frame, scorerId: string, cameraSide: -1 | 1) {
  const players: PlayerFrame[] = frame.players;
  const scorer = players.find((p) => p.id === scorerId);
  if (!scorer) return null;
  const scoredBy = scorer.slot < 11;
  const cameraAngle = Math.atan2(cameraSide, 0.4);
  const others = players.filter((p) => p.slot !== scorer.slot);
  const nearest = (a: PlayerFrame, b: PlayerFrame) => distance(a, scorer) - distance(b, scorer);
  const allies = others
    .filter((p) => p.slot < 11 === scoredBy && !p.down && distance(p, scorer) < 7)
    .sort(nearest)
    .slice(0, 3);
  const opponents = others.filter((p) => p.slot < 11 !== scoredBy).sort(nearest);
  const reactions = opponents.filter((p) => distance(p, scorer) < 8).slice(0, 3);
  if (!reactions.length && opponents.length) reactions.push(opponents[0]);
  const distantOpponent =
    reactions[0] && distance(reactions[0], scorer) > 5.5 ? reactions[0] : null;
  const endZone = frame.attack * (scoredBy ? 1 : -1);
  const destinations: Position[] = [];
  for (const offset of [-1.24, 1.24, -2.2, 2.2]) {
    const angle = cameraAngle + offset;
    const to = inBounds(scorer.x + 1.85 * Math.cos(angle), scorer.z + 1.85 * Math.sin(angle));
    if (distance(to, scorer) > 1.2 && destinations.every((p) => distance(p, to) > 1.05))
      destinations.push(to);
  }
  const planned = new Map<number, Actor>();

  for (const [i, ally] of allies.entries()) {
    destinations.sort((a, b) => distance(a, ally) - distance(b, ally));
    const to = destinations.shift();
    if (!to) break;
    const start = 0.22 + i * 0.14;
    const end = start + clamp(distance(ally, to) / 3.4, 0.56, 1.9);
    planned.set(ally.slot, {
      player: ally,
      recover: 0,
      facing: turn(angleTo(to, scorer), cameraAngle, 0.28),
      travel: { to, start, end, move: 'jog' },
      reaction: { motion: i === 0 && end < 1.95 ? 'td-jump' : 'td-pump', start: end + 0.04 },
    });
  }

  const deflated = ['td-hands-on-helmet', 'td-hands-on-knees', 'td-hands-on-hips'] as const;
  for (const [i, p] of reactions.entries()) {
    const recover = p.down ? 0.98 : 0;
    planned.set(p.slot, {
      player: p,
      recover,
      facing: turn(p.facing, Math.atan2(cameraSide * 0.3, -endZone), 0.52),
      reaction: { motion: deflated[i], start: recover + 0.25 + i * 0.2, hold: true },
    });
  }
  const recover = scorer.down ? 0.98 : 0;
  planned.set(scorer.slot, {
    player: scorer,
    recover,
    facing: cameraAngle,
    reaction: { motion: 'td-salute', start: recover + 0.12 },
  });

  const actors = players.map((p): Actor => {
    const staged = planned.get(p.slot);
    if (staged) return staged;
    const recover = p.down ? 0.98 : 0;
    if (p.slot < 11 === scoredBy) return { player: p, recover, facing: p.facing };
    const to = inBounds(p.x - endZone * 2.5, p.z + (p.z > 0 ? -0.65 : 0.65));
    const start = recover + 0.45 + (p.slot % 5) * 0.1;
    return {
      player: p,
      recover,
      facing: angleTo(p, to),
      travel: { to, start, end: start + 1.85, move: 'walk' },
    };
  });

  return (t: number) => {
    const cut = distantOpponent && t >= 2.35 ? distantOpponent : null;
    const marks: TouchdownMark = {
      carry: t >= recover ? scorer.slot : -1,
      reactions: actors.map(({ reaction }) => {
        if (!reaction || t < reaction.start) return null;
        const time = t - reaction.start;
        const length = footballPlayers.moves[reaction.motion].ticks / TICK_HZ;
        const settle = reaction.hold ? 1 : smooth((length + 0.16 - time) / 0.34);
        if (!settle) return null;
        return { motion: reaction.motion, time, weight: smooth(time / 0.28) * settle };
      }),
    };
    return {
      frame: {
        ...frame,
        tick: frame.tick + t * TICK_HZ,
        target: -1,
        players: actors.map((actor) => position(actor, t, frame.tick)),
      },
      marks,
      subject: cut?.id ?? scorer.id,
      wide: !cut,
    };
  };
}
