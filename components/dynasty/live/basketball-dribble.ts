import type { HoopsFrame, HoopsPlayerFrame } from '../../../lib/dynasty/live/hoops';
import { dribbleBeat, HOOPS_MOVES, type HOOPS_DRIBBLE_BEATS } from '../../../lib/dynasty/live/hoops';
import { smooth } from '../../../lib/dynasty/live/pose-history';
import { BALL_R } from '../../../lib/dynasty/live/hoops-ball';

const transfers = {
  crossover: 0.6,
  // Give the trailing foot room without diverting the ball sideways at floor contact.
  'between-legs': 0.27,
  'behind-back': -0.52,
  'spin-move': -0.42,
} as const;
type TransferMove = keyof typeof HOOPS_DRIBBLE_BEATS;
type Hand = NonNullable<HoopsPlayerFrame['dribble']>['hand'];
const receiveFollowThrough = 4;

export function aroundTheBack(move: string) {
  return move === 'behind-back' || move === 'spin-move';
}

export const backTransferPocket = { forward: 0.18, width: 0.55 };

/** Turn on the planted step, continuing through the catch into the exit stride. */
export function dribbleSpinYaw(cursor: number, side: number) {
  const { ticks, markers } = HOOPS_MOVES['spin-move'];
  const start = markers!.release! - 3;
  return -side * 2 * Math.PI * smooth((cursor - start) / (ticks - 2 - start));
}

export type DribbleTransfer = {
  slot: number;
  id: string;
  move: TransferMove;
  sending: Hand;
  receiving: Hand;
  start: number;
  floor: number;
  secure: number;
  fromY: number;
  worker: boolean;
};

export type DribbleView = { transfer?: DribbleTransfer };

export function readDribbleTransfer(
  frame: HoopsFrame,
  before: HoopsFrame | undefined,
  shownY: number | undefined,
  prior: DribbleTransfer | undefined,
): DribbleTransfer | undefined {
  const { ball, tick } = frame;
  if (ball.state !== 'dribble') return;
  const player = frame.players[ball.controller];
  const bounce = player?.dribble;
  if (!bounce) return;
  if (
    prior?.id === player.id &&
    prior.slot === player.slot &&
    prior.receiving === bounce.hand &&
    (bounce.push === prior.start ||
      (bounce.push <= prior.secure && tick <= prior.secure + receiveFollowThrough))
  )
    return prior;

  const move = player.move;
  const beat = dribbleBeat(move);
  if (bounce.transfer && beat) {
    return {
      slot: player.slot,
      id: player.id,
      move: move as TransferMove,
      sending: beat.switchHand ? (bounce.hand === 'left' ? 'right' : 'left') : bounce.hand,
      receiving: bounce.hand,
      start: bounce.push,
      floor: bounce.push + bounce.floor,
      secure: bounce.push + bounce.period,
      fromY: bounce.transfer.fromY,
      worker: true,
    };
  }

  if (!before || before.ball.state !== 'dribble' || before.ball.controller !== player.slot) return;
  const previous = before.players[player.slot];
  if (previous.id !== player.id || !previous.dribble || previous.dribble.hand === bounce.hand)
    return;

  const markers = HOOPS_MOVES[move].markers;
  const release = markers?.release;
  const secure = markers?.secure;
  const madeMove =
    beat?.switchHand &&
    release !== undefined &&
    secure !== undefined &&
    previous.instance === player.instance &&
    previous.cursor < release &&
    player.cursor >= release;
  // An ordinary push can also switch sides when the handler shields the ball.
  if (!madeMove && bounce.push !== tick) return;
  const remaining = Math.ceil(bounce.push + bounce.period - tick);
  const duration = madeMove ? Math.max(3, secure - player.cursor) : Math.max(3, remaining);
  const share = move === 'between-legs' ? 0.55 : 0.5;
  const floor = madeMove
    ? Math.round(duration * share)
    : Math.min(duration - 1, Math.max(2, Math.round(bounce.floor)));
  return {
    slot: player.slot,
    id: player.id,
    move: madeMove ? (move as TransferMove) : 'crossover',
    sending: previous.dribble.hand,
    receiving: bounce.hand,
    start: tick,
    floor: tick + floor,
    secure: tick + duration,
    fromY: shownY ?? before.ball.y,
    worker: false,
  };
}

export function transferY(t: DribbleTransfer, tick: number, y: number) {
  if (tick <= t.floor) {
    const fall = Math.min(1, Math.max(0, (tick - t.start) / (t.floor - t.start)));
    return t.fromY + (BALL_R - t.fromY) * fall * (0.5 + 0.5 * fall);
  }
  return BALL_R + (y - BALL_R) * smooth((tick - t.floor) / (t.secure - t.floor));
}

export function transferLane(t: DribbleTransfer, tick: number) {
  const outbound = smooth((tick - t.start) / (t.floor - t.start));
  const inbound = smooth((tick - t.floor) / (t.secure - t.floor));
  const around = outbound * (1 - inbound);
  const across =
    t.sending === t.receiving ? 1 : tick <= t.floor ? outbound / 2 : (1 + inbound) / 2;
  return { around, across, forward: transfers[t.move as keyof typeof transfers] ?? 0 };
}

export function transferGrip(t: DribbleTransfer, tick: number) {
  const arrive = Math.min(8, t.secure - t.floor);
  return {
    push: 1 - smooth((tick - t.start) / Math.min(5, t.floor - t.start)),
    catch:
      smooth((tick - (t.secure - arrive)) / arrive) *
      (1 - smooth((tick - t.secure) / receiveFollowThrough)),
  };
}

/** Ease out of a held pocket through the initial push, with the guide leaving first. */
export function firstDribbleGrip(age: number, fromHold: boolean) {
  if (!fromHold || age < 0 || age >= 4) return;
  return { guide: 1 - smooth(age / 3), push: 1 - smooth(age / 4) };
}

/** The receiving arm starts to shape the catch while the ball is still on its way up. */
export function transferArmBlend(t: DribbleTransfer, tick: number) {
  const sending = 1 - smooth((tick - t.start) / (t.floor - t.start));
  const shape = t.start + (t.floor - t.start) * 0.65;
  const receiving = smooth((tick - shape) / (t.secure - shape));
  return { sending, receiving };
}
