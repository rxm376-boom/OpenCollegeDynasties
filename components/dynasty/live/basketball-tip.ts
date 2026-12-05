import { TICK_HZ, type OfficialFrame } from '../../../lib/dynasty/live/core';
import type { HoopsFrame, HoopsPlayerFrame, OfficialMove } from '../../../lib/dynasty/live/hoops';
import { smooth } from '../../../lib/dynasty/live/pose-history';

export type CourtOfficialMove = OfficialMove | 'ref-tip-ready' | 'ref-tip-toss';
export const TIP_WINDUP = 24;
const releaseAfter = 90;
const releaseAgainAfter = 60;
const finish = 15;
const retreatTime = 85;
const startZ = -0.58;

export type TipPresentation = {
  start: number;
  release: number;
  slot: number;
  jumpers: [number, number];
};

/** Follow the official's hands up to the starting point of the engine's tip flight. */
export function tipBallAt(cursor: number): [number, number, number] {
  const dip = smooth(cursor / 9);
  const lift = Math.max(0, Math.min(1, (cursor - 9) / (TIP_WINDUP - 9))) ** 2;
  return [0, 1.19 - 0.22 * dip + 0.53 * lift, -0.21 - 0.04 * dip + 0.25 * lift];
}

export function followTip(frame: HoopsFrame, before?: HoopsFrame, tip?: TipPresentation) {
  const inCircle =
    frame.phase === 'set' && !frame.inbound && !frame.possession && frame.ball.state === 'dead';
  if (tip) {
    if (inCircle && before?.ball.segment === 0 && frame.ball.segment !== 0)
      return { ...tip, release: frame.tick };
    // A missed jump ball resets the engine ball to the center for another toss.
    if (
      inCircle &&
      before &&
      frame.tick > tip.release &&
      before.ball.segment !== 0 &&
      frame.ball.segment === 0 &&
      Math.hypot(frame.ball.x, frame.ball.z) < 0.03 &&
      Math.abs(frame.ball.y - 1.5) < 0.03
    )
      return { ...tip, start: frame.tick, release: frame.tick + releaseAgainAfter };
    if (inCircle || frame.tick < tip.release + finish + retreatTime) return tip;
  }
  if (
    !inCircle ||
    frame.ball.segment !== 0 ||
    Math.hypot(frame.ball.x, frame.ball.z) >= 0.03 ||
    Math.abs(frame.ball.y - 1.5) >= 0.03
  )
    return;

  const nearest = (people: readonly { x: number; z: number }[]) =>
    people.reduce(
      (best, p, i) =>
        best < 0 || Math.hypot(p.x, p.z) < Math.hypot(people[best].x, people[best].z) ? i : best,
      -1,
    );
  const home = nearest(frame.players.slice(0, 5));
  const away = nearest(frame.players.slice(5, 10));
  return {
    start: frame.tick,
    release: frame.tick + releaseAfter,
    slot: nearest(frame.officials),
    jumpers: [home, away + 5] as [number, number],
  };
}

export function presentOpeningTip(frame: HoopsFrame, tip: TipPresentation) {
  const official = frame.officials[tip.slot];
  const clear = tip.release + finish;
  const tick = frame.tick;
  let players: HoopsPlayerFrame[] = frame.players;
  if (frame.phase === 'set' && !frame.possession && !frame.inbound) {
    players = players.map((p) => {
      const waiting = p.move === 'tip-off-wait' || (p.move === 'idle' && tick < tip.release);
      if (!waiting) return p;
      const move = tip.jumpers.includes(p.slot) ? 'tip-off-wait' : 'idle';
      return {
        ...p,
        move,
        since: tip.start,
        cursor: tick - tip.start,
        blend: null,
        facing: Math.atan2(-p.z, -p.x),
      };
    });
  }
  if (!official || tick >= clear + retreatTime) return { frame: { ...frame, players } };
  const windup = tip.release - TIP_WINDUP;
  const progress = Math.max(0, Math.min(1, (tick - clear) / retreatTime));
  const retreat = smooth(progress);
  const speed = (6 * progress * (1 - progress) * TICK_HZ) / retreatTime;
  const x = official.x * retreat;
  const z = startZ + (official.z - startZ) * retreat;
  const toss = tick >= windup;
  const move: CourtOfficialMove =
    tick >= clear ? 'ref-run' : toss ? 'ref-tip-toss' : 'ref-tip-ready';
  const since = tick >= clear ? clear : toss ? windup : tip.start;
  const turn = official.facing - Math.PI / 2;
  const facing = Math.PI / 2 + Math.atan2(Math.sin(turn), Math.cos(turn)) * retreat;
  const officials: OfficialFrame<CourtOfficialMove>[] = frame.officials.slice();
  officials[tip.slot] = {
    ...official,
    x,
    z,
    facing,
    vx: retreat * official.vx + speed * official.x,
    vz: retreat * official.vz + speed * (official.z - startZ),
    move,
    cursor: tick - since,
    since,
    instance: since,
    blend: null,
    aim: null,
  };
  if (tick >= tip.release) return { frame: { ...frame, players }, officials };
  const [bx, y, bz] = tipBallAt(Math.max(0, tick - windup));
  return { frame: { ...frame, players, ball: { ...frame.ball, x: bx, y, z: bz } }, officials };
}
