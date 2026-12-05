import { localVelocity } from '../../../lib/dynasty/live/clips';
import { HOOPS_MOVES as MOVES } from '../../../lib/dynasty/live/hoops';
import type { HoopsBallFrame, HoopsFrame, HoopsPlayerFrame } from '../../../lib/dynasty/live/hoops';
import { smooth } from '../../../lib/dynasty/live/pose-history';
import {
  readDribbleTransfer,
  transferY,
  type DribbleTransfer,
  type DribbleView,
} from './basketball-dribble';
import { followTip, presentOpeningTip, type TipPresentation } from './basketball-tip';
import { basketballSlideReversal, basketballStrideOffset } from './players/basketball-footwork';
import { nextGaitTransition, type GaitView } from './players/basketball-gait';

export type CourtFrameHistory = (tick: number) => HoopsFrame | undefined;

const gait = new Set(['walk', 'jog', 'run', 'sprint', 'jog-back']);
const wrapPhase = (phase: number) => ((phase % 1) + 1) % 1;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
type CutExitFoot = (p: HoopsPlayerFrame, cursor: number) => 'left' | 'right' | undefined;

function alignStride(
  p: HoopsPlayerFrame,
  prior: HoopsPlayerFrame,
  shown: HoopsPlayerFrame,
  cutExitFoot?: CutExitFoot,
) {
  let cursor = p.cursor;
  let blend = p.blend;
  if (p.move === 'slide' && prior.move === 'slide' && p.instance === prior.instance) {
    cursor += shown.cursor - prior.cursor;
    // Mirroring changes which foot is down. Match the other measured contact before flipping.
    if (p.dir < 0 !== prior.dir < 0) cursor = basketballSlideReversal(cursor);
  } else if (gait.has(p.move) && gait.has(prior.move)) {
    if (p.move === prior.move && p.instance === prior.instance) {
      cursor += shown.cursor - prior.cursor;
    } else {
      const outgoing =
        blend?.from === prior.move && blend.instance === prior.instance
          ? blend.cursor
          : prior.cursor;
      const phase = (outgoing + shown.cursor - prior.cursor) / MOVES[prior.move].ticks;
      cursor +=
        wrapPhase(
          phase +
            basketballStrideOffset(prior.move) -
            basketballStrideOffset(p.move) -
            cursor / MOVES[p.move].ticks,
        ) * MOVES[p.move].ticks;
    }
  } else if (gait.has(p.move) && Math.hypot(p.vx, p.vz) > 0.7) {
    const outgoing =
      blend?.from === prior.move && blend.instance === prior.instance ? blend.cursor : shown.cursor;
    const foot = cutExitFoot?.(prior, outgoing);
    if (foot) {
      // Begin with the free leg's next step, just before its first ground contact.
      const phase = foot === 'left' ? 0.42 : 0.015;
      cursor = wrapPhase(phase - basketballStrideOffset(p.move)) * MOVES[p.move].ticks;
    }
  }
  if (blend) {
    if (blend.start === shown.blend?.start && blend.instance === shown.blend.instance)
      blend = shown.blend;
    else if (
      blend.from === prior.move &&
      blend.instance === prior.instance &&
      shown.cursor !== prior.cursor
    )
      blend = { ...blend, cursor: blend.cursor + shown.cursor - prior.cursor };
  }
  return cursor === p.cursor && blend === p.blend ? p : { ...p, cursor, blend };
}

function pose(
  p: HoopsPlayerFrame,
  shown: HoopsPlayerFrame,
  move: HoopsPlayerFrame['move'],
  tick: number,
  rate = 1,
): HoopsPlayerFrame {
  if (shown.move === move)
    return {
      ...p,
      move,
      since: shown.since,
      instance: shown.instance,
      cursor: shown.cursor + rate,
      blend: shown.blend,
    };
  return {
    ...p,
    move,
    cursor: 0,
    since: tick,
    instance: p.instance,
    dir: 0,
    blend: {
      from: shown.move,
      cursor: shown.cursor,
      dir: shown.dir,
      instance: shown.instance,
      vel: localVelocity(shown),
      start: tick,
      ticks: 6,
    },
  };
}

type Scoop = { slot: number; tick: number; ball: HoopsBallFrame };
type LastBounce = {
  slot: number;
  tick: number;
  ball: HoopsBallFrame;
  floor: number;
  catchAt: number;
  hand: 'left' | 'right';
};
type BounceDrop = { slot: number; tick: number; fromY: number; toY: number; floor?: number };
const whistleBounceTop = 0.94;

export type CourtPicture = {
  frame: HoopsFrame;
  officials?: ReturnType<typeof presentOpeningTip>['officials'];
  tip?: TipPresentation;
  scoop?: Scoop;
  lastBounce?: LastBounce;
  drop?: BounceDrop;
  transfer?: DribbleTransfer;
};

function completeBounce(bounce: LastBounce, p: HoopsPlayerFrame, tick: number): HoopsBallFrame {
  const age = tick - bounce.tick;
  const inHand = age >= bounce.catchAt;
  const side = bounce.hand === 'left' ? -1 : 1;
  const forward = inHand ? 0.26 : 0.42;
  const across = inHand ? 0 : side * 0.31;
  const cx = p.x + Math.cos(p.facing) * forward - Math.sin(p.facing) * across;
  const cz = p.z + Math.sin(p.facing) * forward + Math.cos(p.facing) * across;
  const k = smooth(age / bounce.catchAt);
  const floor = 0.12;
  const top = p.y + whistleBounceTop;
  const lowest = bounce.floor > 0 ? floor : bounce.ball.y;
  const y = inHand
    ? lerp(top, p.y + 1.23, smooth((age - bounce.catchAt) / 8))
    : age < bounce.floor
      ? lerp(bounce.ball.y, floor, smooth(age / bounce.floor))
      : lerp(lowest, top, smooth((age - bounce.floor) / (bounce.catchAt - bounce.floor)));
  return {
    ...bounce.ball,
    x: lerp(bounce.ball.x, cx, k),
    y,
    z: lerp(bounce.ball.z, cz, k),
    vx: 0,
    vy: 0,
    vz: 0,
    state: inHand ? 'dead' : 'dribble',
    holder: inHand ? p.slot : -1,
    controller: inHand ? -1 : p.slot,
    anchor: inHand ? 'two-hands-chest' : null,
  };
}

/** Project display data from frames without feeding the results back to the simulation. */
export function courtPicture(
  now: HoopsFrame,
  before?: HoopsFrame,
  prior?: CourtPicture,
  cutExitFoot?: CutExitFoot,
): CourtPicture {
  const tick = now.tick;
  const rawBall = now.ball;
  let ball = rawBall;
  let scoop = prior?.scoop;
  let lastBounce = prior?.lastBounce;
  let drop = prior?.drop;
  const by = now.inbound?.by ?? -1;
  const scooper = now.players[rawBall.holder];
  const oldBall = prior?.frame.ball ?? before?.ball;
  if (
    before &&
    oldBall &&
    before.ball.holder < 0 &&
    scooper?.move === 'scoop-loose-ball' &&
    oldBall.y < 0.45
  )
    scoop = { slot: scooper.slot, tick, ball: oldBall };
  if (scoop) {
    const age = tick - scoop.tick;
    if (rawBall.holder !== scoop.slot || age >= 10) scoop = undefined;
    else {
      const k = smooth(age / 10);
      ball = {
        ...ball,
        x: lerp(scoop.ball.x, ball.x, k),
        y: lerp(scoop.ball.y, ball.y, k),
        z: lerp(scoop.ball.z, ball.z, k),
      };
    }
  }
  const transfer = readDribbleTransfer(now, before, oldBall?.y, prior?.transfer);
  if (transfer) {
    if (!transfer.worker && tick <= transfer.secure)
      ball = { ...ball, y: transferY(transfer, tick, ball.y) };
    drop = undefined;
  }
  const handler = now.players[rawBall.controller];
  const earlier = before?.players[rawBall.controller];
  const bounce = handler?.dribble;
  if (
    !transfer &&
    oldBall &&
    rawBall.state === 'dribble' &&
    bounce &&
    (before?.ball.state !== 'dribble' || bounce.push !== earlier?.dribble?.push)
  ) {
    if (before?.ball.holder === handler.slot) {
      drop = {
        slot: handler.slot,
        tick,
        fromY: oldBall.y,
        toY: handler.y + bounce.top,
        floor: bounce.floor,
      };
    } else if (before?.ball.controller === handler.slot && Math.abs(oldBall.y - ball.y) > 0.14) {
      drop = { slot: handler.slot, tick, fromY: oldBall.y, toY: ball.y };
    }
  }
  if (drop) {
    const age = tick - drop.tick;
    // A transfer can arrive at floor height already rising. Keep the floor
    // contact visible, then catch up to the rising ball before the next catch.
    const floorContact = drop.toY < 0.2 && drop.toY < drop.fromY;
    if (
      rawBall.state !== 'dribble' ||
      rawBall.controller !== drop.slot ||
      age >= (drop.floor ?? 10)
    )
      drop = undefined;
    else if (drop.floor !== undefined) {
      // The first simulated push may begin below the held ball. Blend that height
      // difference away by floor contact so the ball comes from the player's grip.
      const correction = (drop.fromY - drop.toY) * (1 - smooth(age / drop.floor));
      ball = { ...ball, y: age === 0 ? drop.fromY : Math.max(0.12, ball.y + correction) };
    } else if (floorContact) {
      const y =
        age <= 4
          ? lerp(drop.fromY, drop.toY, (age / 4) ** 2)
          : lerp(drop.toY, ball.y, smooth((age - 4) / 6));
      ball = { ...ball, y };
    } else {
      const correction = (drop.fromY - drop.toY) * Math.max(0, 1 - age / 7) ** 2;
      ball = { ...ball, y: Math.max(0.12, ball.y + correction) };
    }
  }

  const stopped = lastBounce && now.players[lastBounce.slot];
  if (
    now.phase !== 'whistle' ||
    rawBall.state !== 'dead' ||
    rawBall.holder >= 0 ||
    (stopped && (stopped.y > 0.05 || /floor|fall|stumble/.test(stopped.move)))
  )
    lastBounce = undefined;
  else if (before?.ball.state === 'dribble' && oldBall) {
    const slot = before.ball.controller;
    const p = now.players[slot];
    if (p && p.y < 0.05 && !/floor|fall|stumble/.test(p.move)) {
      const floor = before.ball.vy < -0.1 && oldBall.y > 0.17 ? 5 : 0;
      const hand = before.players[slot]?.dribble?.hand ?? 'right';
      lastBounce = { slot, tick, ball: oldBall, floor, catchAt: floor + 13, hand };
    }
  }

  let players: (HoopsPlayerFrame & DribbleView & GaitView)[] = now.players;
  if (before && prior) {
    const previous: HoopsPlayerFrame[] = before.players;
    const visible: (HoopsPlayerFrame & GaitView)[] = prior.frame.players;
    players = players.map((p) => {
      const old = previous[p.slot];
      const shown = visible[p.slot];
      if (shown?.id !== p.id || old?.id !== p.id) return p;
      if (lastBounce?.slot === p.slot) {
        const age = tick - lastBounce.tick - lastBounce.catchAt;
        const dribble = {
          push: lastBounce.tick,
          period: lastBounce.catchAt,
          floor: lastBounce.floor,
          top: whistleBounceTop,
          hand: lastBounce.hand,
          guard: false,
        };
        if (age < 0) return { ...p, dribble };
        return {
          ...pose(
            p,
            shown,
            age < MOVES['pick-up-dribble'].ticks ? 'pick-up-dribble' : 'idle',
            tick,
          ),
          dribble: age < MOVES['pick-up-dribble'].ticks ? dribble : null,
        };
      }
      if (by === p.slot && p.move === 'stand-inbound') {
        const speed = Math.hypot(p.vx, p.vz);
        const walking = speed > (shown.move === 'walk' ? 0.25 : 0.48);
        if (walking || shown.move === 'walk')
          return pose(
            p,
            shown,
            walking ? 'walk' : 'stand-inbound',
            tick,
            Math.max(0.35, speed / 1.4),
          );
      }
      if (p.blend?.from === old.move && p.blend.start === tick && shown.move !== old.move)
        return { ...p, blend: pose(p, shown, p.move, tick).blend };
      const stride = alignStride(p, old, shown, cutExitFoot);
      const gaitTransition =
        now.phase === 'live' && before.phase === 'live'
          ? nextGaitTransition(p, old, shown, tick)
          : undefined;
      return gaitTransition ? { ...stride, gaitTransition } : stride;
    });
  }
  if (transfer) {
    if (players === now.players) players = players.slice();
    players[transfer.slot] = { ...players[transfer.slot], transfer };
  }
  const stopping = lastBounce && players[lastBounce.slot];
  if (lastBounce && stopping) ball = completeBounce(lastBounce, stopping, tick);
  const frame = ball === rawBall && players === now.players ? now : { ...now, ball, players };
  const tip = followTip(now, before, prior?.tip);
  const opening = tip ? presentOpeningTip(frame, tip) : undefined;
  return {
    frame: opening?.frame ?? frame,
    officials: opening?.officials,
    tip,
    scoop,
    lastBounce,
    drop,
    transfer,
  };
}

export class BasketballPresentation {
  private readonly pictures = new WeakMap<HoopsFrame, CourtPicture>();

  constructor(private readonly cutExitFoot?: CutExitFoot) {}

  read(frame: HoopsFrame, history: CourtFrameHistory): CourtPicture {
    const cached = this.pictures.get(frame);
    if (cached) return cached;
    const pending = [frame];
    let before = history(frame.tick - 1);
    let prior = before && this.pictures.get(before);
    while (before && !prior && pending.length < 64) {
      pending.push(before);
      before = history(before.tick - 1);
      prior = before && this.pictures.get(before);
    }
    for (let i = pending.length - 1; i >= 0; i--) {
      const raw = pending[i];
      prior = courtPicture(raw, before, prior, this.cutExitFoot);
      this.pictures.set(raw, prior);
      before = raw;
    }
    return this.pictures.get(frame)!;
  }
}
