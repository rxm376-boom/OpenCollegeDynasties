// A person's player in basketball's live engine (hoops-engine.ts): what the stick, the move
// direction and the buttons do (docs/LIVE_GAME.md, Controls and camera). The screen turns every
// device into the same input (core.ts Input), so this file never knows whether it came from a
// gamepad, a keyboard or a phone. Everything here only moves the person's own player, starts his
// moves and makes his team's calls; the engine still decides every outcome from the players'
// skills, and a person's timing only moves a result inside the range those skills allow.
import { TICK, type MoveDef } from './core';
import * as H from './hoops';
import * as AI from './hoops-ai';
import type { HoopsLive, Player } from './hoops-engine';
import { DEFENSES, INBOUNDS, SETS } from './hoops-plays';
import * as K from './hoops-run';
import * as BD from './hoops-body';
import {
  drive,
  dribblePlantOf,
  FLOOR,
  legsBy,
  moveRun,
  push,
  startDribblePlant,
} from './hoops-move';
import * as HB from './hoops-ball';
import * as O from './hoops-odds';

const B = H.HOOPS_BUTTON;
const MOVES = H.HOOPS_MOVES as Record<string, MoveDef>;
const GRAVITY = H.GRAVITY;
/** A basketball's radius. */
const BALL = HB.BALL_R;

/** A shoot button let go within this many ticks is a tap: a pump fake, or on a drive a floater. */
export const TAP = 7;
/** Idle help takes over a defender after this many ticks with nothing on the pad. */
export const IDLE = 30;
/** The ticks of a finish's gather in which a step to the side or toward the rim changes it. */
const GATHER = 8;
/** The short head start for a shot or pass pressed while the player cannot use it yet. */
export const INPUT_BUFFER_TICKS = 16;
/** Keep a follow-up through the move's recovery and the live bounce coming back up. */
const DRIBBLE_BUFFER_TICKS = 60;
/** A crossover, a spin, and a hesitation can be entered on successive ticks. */
const DRIBBLE_BUFFER_LENGTH = 3;
/** A foul or a timeout fires once its button has been held this long (0.3 s). */
export const HOLD = 18;
/** How long a size-up quickens the next move. */
export const SIZED = 90;

const TARGETS = [B.target1, B.target2, B.target3, B.target4];
const PASS_BUTTONS = [B.pass, B.bounce, B.lob];
const DRIBBLE_MOVES: [number, string][] = [
  [B.crossover, 'crossover'],
  [B.betweenLegs, 'between-legs'],
  [B.behindBack, 'behind-back'],
  [B.hesitation, 'hesitation'],
  [B.spinMove, 'spin-move'],
  [B.stepBack, 'step-back'],
  [B.sizeUp, 'size-up'],
];
const DRIBBLE_BUTTONS = DRIBBLE_MOVES.reduce((mask, [bit]) => mask | bit, 0);
/** Moves that switch the ball to the other hand on their release marker. */
export const HAND_CHANGE = Object.keys(H.HOOPS_DRIBBLE_BEATS).filter(
  (move) => H.dribbleBeat(move)?.switchHand,
);
/** The jump shots a person times with the meter: each holds at its set point while shoot is down. */
const TIMED = ['jumper', 'three', 'pull-up', 'fadeaway', 'hook', 'free-throw'];

const unit = (x: number, z: number): [number, number] => {
  const l = K.len(x, z);
  return l > 0 ? [x / l, z / l] : [0, 0];
};
const distTo = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  K.len(a.x - b.x, a.z - b.z);
const toRim = (e: HoopsLive, p: Player) => {
  const [rx, rz] = e.rim(p.team);
  return K.len(rx - p.x, rz - p.z);
};

/** The four teammates a person's target buttons name: his team by slot, leaving out his own
 *  player. The screen numbers the icons over them the same way. */
export function targets(e: HoopsLive, p: Player) {
  return e.team(p.team).filter((o) => o.slot !== p.slot);
}
function targetOf(pad: K.Pad) {
  for (let i = 0; i < 4; i++) if (pad.pressed & TARGETS[i]) return i;
  return -1;
}

export function namedReceiver(e: HoopsLive, passer: Player, pad: K.Pad) {
  const target = targetOf(pad);
  return target < 0 ? undefined : targets(e, passer)[target];
}

type BufferedCourtPress = Pick<K.Pad, 'sx' | 'sz' | 'mx' | 'mz' | 'held'> & {
  by: number;
  to: number;
  bit: number;
  at: number;
  releasedAt: number;
  possessionAt: number;
};

export type BufferedCourtAction = BufferedCourtPress & {
  following?: readonly BufferedCourtPress[];
};

function actionBit(pad: K.Pad) {
  if (pad.pressed & B.shoot) return B.shoot;
  const target = targetOf(pad);
  if (target >= 0) return pad.held & B.screen ? 0 : TARGETS[target];
  for (const bit of PASS_BUTTONS) if (pad.pressed & bit) return bit;
  return 0;
}

function dribbleBit(pad: K.Pad) {
  const bits = pad.pressed & DRIBBLE_BUTTONS;
  return bits & -bits;
}

function rememberAction(e: HoopsLive, p: Player, pad: K.Pad, bit: number) {
  const s = e.st;
  const target = TARGETS.indexOf(bit);
  const { sx, sz, mx, mz, held } = pad;
  const action: BufferedCourtAction = {
    by: p.slot,
    to: target >= 0 ? (targets(e, p)[target]?.slot ?? -1) : -1,
    bit,
    at: s.tick,
    releasedAt: -1,
    possessionAt: s.poss.since,
    sx,
    sz,
    mx,
    mz,
    held,
  };
  const pending = s.bufferedActions[pad.side];
  if (!pending || !(pending.bit & DRIBBLE_BUTTONS) || !(bit & DRIBBLE_BUTTONS)) {
    s.bufferedActions[pad.side] = action;
    return;
  }
  const following = pending.following ?? [];
  if ((following.at(-1) ?? pending).bit !== bit && following.length < DRIBBLE_BUFFER_LENGTH - 1)
    s.bufferedActions[pad.side] = { ...pending, following: [...following, action] };
}

/** Read each pad once before the engine sends scripted catchers to the incoming ball. */
export function bufferInputs(e: HoopsLive) {
  const s = e.st;
  if (!s.pads.length) return;
  if (s.phase !== 'live' || s.next || s.shot) {
    if (s.bufferedActions[s.u.home] || s.bufferedActions[s.u.away]) s.bufferedActions = {};
    return;
  }
  const b = s.ball;
  const incoming = b.state === 'pass';
  const next = s.players[incoming ? s.receiver : b.controller];
  for (const pad of s.pads) {
    const pending = s.bufferedActions[pad.side];
    // Control follows a newly secured ball on the next tick. A locked receiver
    // may already have caught it while the pad still points at the passer.
    const p =
      next?.team === pad.side &&
      s.possession === pad.side &&
      (incoming || (!e.winding(next) && (next.slot === pad.slot || next.slot !== pad.ball)))
        ? next
        : null;
    if (pending) {
      if (
        !p ||
        p.slot !== pending.by ||
        pending.possessionAt !== s.poss.since ||
        s.tick - pending.at >
          (pending.bit & DRIBBLE_BUTTONS ? DRIBBLE_BUFFER_TICKS : INPUT_BUFFER_TICKS)
      )
        delete s.bufferedActions[pad.side];
      else if (pending.bit === B.shoot && pending.releasedAt < 0 && pad.released & B.shoot)
        pending.releasedAt = s.tick;
    }
    if (!p) continue;
    const bit = actionBit(pad) || dribbleBit(pad);
    if (!bit) continue;
    if (s.pend?.by === p.slot || s.finish?.by === p.slot) {
      delete s.bufferedActions[pad.side];
      continue;
    }
    const current = s.bufferedActions[pad.side];
    if (current && (current.bit & DRIBBLE_BUTTONS) && (bit & DRIBBLE_BUTTONS)) {
      rememberAction(e, p, pad, bit);
      continue;
    }
    delete s.bufferedActions[pad.side];
    if (incoming || p.slot !== pad.slot || p.y > 0.05 || !e.can(p) || !e.inReachOf(p))
      rememberAction(e, p, pad, bit);
  }
}

// ---------------------------------------------------------------------------------------------
// The meter

/**
 * The meter for a timed shot starting now: the perfect release is the tick after he reaches his
 * set point (the move's hold), with the room either side of it the shot's own physics leave him
 * (hoops-odds.ts meterOf): the shot from where it leaves his hands, against the hands on it now,
 * off the dribble or on the move, his legs and his touch for it. The AI shoots the same shot with
 * its own spread.
 */
export function meterFor(e: HoopsLive, p: Player, move: string): H.Meter {
  const s = e.st,
    free = move === 'free-throw',
    b = s.ball,
    r = free ? null : e.releaseOf(p, move),
    m = r
      ? e.momentOf(
          p,
          move,
          r.kind,
          [r.x, r.y, r.z],
          r.vel,
          e.contest(p, r.x, r.y, r.z, r.kind),
          e.offDribble(p, move),
          0,
          0,
        )
      : e.momentOf(p, move, 'mid', [b.x, b.y, b.z], 0, { c: 0, by: null, on: 0 }, false, 0, 0),
    { perfect, good } = O.meterOf(p, m, free);
  return {
    by: p.slot,
    start: s.tick,
    // (the top of his push on his own clock: the move at his trigger's pace and his jump's hang,
    // the clock his body and its release run on, run.ts timeAt)
    ideal:
      s.tick +
      Math.round(
        K.timeAt(
          MOVES[move],
          MOVES[move].hold?.[0] ?? 14,
          K.hangOf(p, H.GRAVITY),
          K.paceOf(p, move),
        ),
      ) +
      e.stopFor(p, move, K.speedOf(p)) +
      1,
    perfect,
    good: Math.max(good, perfect),
    grade: null,
    at: -1,
  };
}
/** How a release let go on `at` was timed against the meter. */
export function grade(m: H.Meter, at: number): H.Release {
  const err = at - m.ideal,
    a = Math.abs(err);
  if (a <= m.perfect) return 'perfect';
  if (a <= m.good) return 'good';
  if (a <= m.good + 6) return err < 0 ? 'early' : 'late';
  return err < 0 ? 'very-early' : 'very-late';
}
/** How far off the top of his push a person let his shot go (seconds, hoops-odds.ts ShotMoment
 *  off): what his meter read when he let go. The AI's shots go at the top. */
export function offTop(m: H.Meter | null | undefined, by: number) {
  return m && m.by === by && m.at >= 0 ? (m.at - m.ideal) * TICK : 0;
}

// ---------------------------------------------------------------------------------------------
// Each tick

/** A person's player, every tick his person steers him. */
export function person(e: HoopsLive, p: Player, pad: K.Pad, free: boolean) {
  const s = e.st,
    b = s.ball;
  if (s.tip) return;
  giveAndGo(e, pad);
  // the cut is over, or the ball went elsewhere (it is still his while he throws it)
  const gg = s.giveGo,
    c = s.ball.controller;
  if (gg && !(c === gg.to || ((c < 0 || c === gg.by) && s.receiver === gg.to))) s.giveGo = null;
  shooting(e, p, pad);
  move(e, p, pad, free);
  if (b.controller === p.slot && s.phase === 'live') return withBall(e, p, pad, free);
  if (!free || p.y > 0.05) return;
  if (boards(e, p, pad)) return;
  if (p.team === s.possession) return b.controller >= 0 ? offBall(e, p, pad) : undefined;
  if (s.phase === 'live') defense(e, p, pad);
}

/** A stick pushed less than this share of the way is let be. */
const LET_BE = 0.2;
/** The stick moves him while his move lets it: three quarters of his speed at full tilt, all of
 *  it sprinting. In a stance he slides square to the ball, shields it or backs his man down;
 *  planted for a charge he stands his ground; hands up slows his feet a little. */
function move(e: HoopsLive, p: Player, pad: K.Pad, free: boolean) {
  const s = e.st,
    b = s.ball;
  if (MOVES[p.move].root !== 'stick') return;
  // in his shot his legs only brake what he carries into it, as the computer's do (hoops-ai.ts
  // coast): the stick never drives a shooter
  if (
    (s.shot?.by === p.slot || s.pend?.by === p.slot) &&
    MOVES[p.move].markers?.release !== undefined &&
    p.y <= 0.05
  )
    return AI.coast(e, p);
  if (!free && !dribblePlantOf(p, b.state === 'dribble' ? b.controller : undefined))
    return void push(e.floor, p, p.vx * 0.85, p.vz * 0.85);
  const h = b.controller >= 0 ? s.players[b.controller] : null,
    k = Math.min(1, K.len(pad.sx, pad.sz) / 100);
  // a pass on its way to him: he goes and gets it
  if (s.receiver === p.slot && b.state === 'pass') return AI.goGet(e, p);
  const [ux, uz] = unit(pad.sx, pad.sz),
    stance = (pad.held & B.stance) !== 0;
  let want = p.top * (pad.held & B.sprint ? 1 : 0.75) * k,
    face: number | null = null;
  // a man who has used his dribble moves only on his pivot, as the computer's does (engine
  // dribbleTo): the stick turns him on it, never a step off it
  if (p.picked && b.holder === p.slot)
    return void push(e.floor, p, 0, 0, k >= LET_BE ? K.heading(ux, uz) : null);
  if (b.controller === p.slot) {
    if (stance) want = Math.min(want, p.move === 'post-up' ? 1.3 : p.top * 0.4);
    if (b.state === 'dribble' && k < LET_BE) {
      // Keep the heading while braking, then square to the basket at a standstill.
      // Holding stance leaves the player turned away to protect the ball.
      face = p.facing;
      if (!stance && K.speedOf(p) <= 0.4) {
        const [rx, rz] = e.rim(p.team);
        face = K.heading(rx - p.x, rz - p.z);
      }
    }
  } else if (h && h.team !== p.team) {
    const near = distTo(h, p) < 3;
    if (pad.held & B.charge) {
      want = 0;
      face = K.heading(h.x - p.x, h.z - p.z);
    } else if (stance && near) {
      // the defensive slide: square to the ball, as quick sideways as his feet (body.ts slide)
      want = Math.min(want, p.slide);
      face = K.heading(h.x - p.x, h.z - p.z);
    } else if (stance) face = K.heading(b.x - p.x, b.z - p.z);
    if (pad.held & B.handsUp) want *= 0.9;
  }
  // (his legs go where the stick sends them: hoops-move.ts drive)
  drive(e.floor, p, ux * want, uz * want, face);
}

/** The stance loop a person holds, for the engine's locomotion: hands up, a post-up or a shield
 *  with the ball, a denial or a box out. False lets the gaits run (a slide is a gait). */
export function stance(e: HoopsLive, p: Player) {
  const pad = e.padFor(p);
  if (!pad) return false;
  const s = e.st,
    b = s.ball,
    t = s.tick;
  if (pad.held & B.handsUp && b.controller !== p.slot)
    return K.start(p, MOVES, 'hands-up', t, { dir: 1 });
  if (!(pad.held & B.stance)) return false;
  if (b.controller === p.slot) {
    if (toRim(e, p) < 5.5) {
      const d = e.nearestFoe(p),
        close = d && distTo(d, p) < 1.3 && K.aligned(p, d, MOVES['post-up'].align!);
      return K.start(p, MOVES, 'post-up', t, close ? { partner: d.slot } : {});
    }
    return K.start(p, MOVES, 'dribble-protect', t);
  }
  if (b.state === 'shot' || b.state === 'rim' || (b.state === 'loose' && b.flight)) {
    // a body on the nearest man between him and the rim
    const man = e
      .team(e.other(p.team))
      .filter((o) => distTo(o, p) < 1.2)
      .sort((a, c) => distTo(a, p) - distTo(c, p))[0];
    // (on him and in his way to where it comes down: the hit, then the turn, as the computer's
    // man does, hoops-ai.ts boxesOut)
    const [mx, mz] = e.missDown() ?? e.rim(s.possession);
    if (man && AI.boxesOut(p, man, mx, mz))
      return K.start(p, MOVES, 'box-out', t, { partner: man.slot });
    return false;
  }
  const h = b.controller >= 0 ? s.players[b.controller] : null;
  if (p.team !== s.possession && h && distTo(h, p) >= 3)
    return K.start(p, MOVES, 'stance-deny', t, { dir: 1 });
  return false;
}

// ---------------------------------------------------------------------------------------------
// With the ball

function withBall(e: HoopsLive, p: Player, pad: K.Pad, free: boolean) {
  const s = e.st,
    t = s.tick;
  // the stick taking him somewhere starts his dribble while he has one (a man who used it holds
  // his pivot, engine dribbleTo); let be, he stops on his gather steps with it in his hands and
  // squares up, as the computer's man does off a catch on the move
  if (!p.picked && K.speedOf(p) > 0.3 && K.len(pad.sx, pad.sz) / 100 >= LET_BE) e.dribble(p);
  // give and go: pass still held, let go and it goes back to the cutter
  const gg = s.giveGo;
  if (gg && gg.to === p.slot && gg.armed && pad.released & B.pass) {
    s.giveGo = null;
    if (s.bufferedActions[pad.side]?.bit === B.pass) delete s.bufferedActions[pad.side];
    const cutter = s.players[gg.by];
    if (free && cutter.team === p.team) e.pass(p, cutter);
    return;
  }
  // a tap or a finish started by a man who no longer has the ball is over
  if (s.pend && s.pend.by !== p.slot) s.pend = null;
  if (s.finish && s.finish.by !== p.slot) s.finish = null;
  if (!free || s.pend || s.finish || s.shot) return;
  const buffered = s.bufferedActions[pad.side];
  if (buffered?.by === p.slot) return useBufferedAction(e, p, pad, buffered);
  const command = actionBit(pad);
  if (command) {
    if (!performAction(e, p, pad, command)) rememberAction(e, p, pad, command);
    return;
  }
  const target = targetOf(pad);
  if (target >= 0 && pad.held & B.screen) return void AI.callScreen(e, p, targets(e, p)[target]);
  if (pad.pressed & B.screen) {
    // a second tap flips the screen to the other side
    if (s.poss.called >= 0 && t - s.poss.called < 20) return void AI.flipScreen(e, p);
    return void AI.callScreen(e, p);
  }
  const gesture = dribbleBit(pad);
  if (gesture && !performAction(e, p, pad, gesture)) rememberAction(e, p, pad, gesture);
}

function performDribble(e: HoopsLive, p: Player, pad: K.Pad, bit: number) {
  const s = e.st,
    t = s.tick;
  if (p.move === 'post-up' && bit === B.crossover) return postMove(e, p, pad, 'post-drop-step');
  if (p.move === 'post-up' && bit === B.spinMove) return postMove(e, p, pad, 'pivot');
  const x = pad.mx || pad.mz ? pad.mx : pad.sx,
    z = pad.mx || pad.mz ? pad.mz : pad.sz;
  // the ball in his hands and the man on him up in the air (on his pump fake): the crossover's
  // flick steps through under him to the rim, the way the stick has him going
  const man = e.nearestFoe(p);
  if (bit === B.crossover && s.ball.state === 'held' && man && man.y > 0.05 && distTo(man, p) < 2) {
    const [rx, rz] = e.rim(p.team),
      face = K.heading(rx - p.x, rz - p.z),
      [, r] = K.toLocal(x, z, face);
    return K.start(p, MOVES, 'up-and-under', t, { dir: r >= 0 ? 1 : -1, aim: face });
  }
  // the ball in his hands and stance held: the crossover's flick rips it through low, the spin's
  // swings it through high, to the side the stick has him going
  if (pad.held & B.stance && s.ball.state === 'held' && !p.picked) {
    const way = bit === B.crossover ? 'rip-through' : bit === B.spinMove ? 'swing-through' : '';
    if (way) {
      const [, r] = K.toLocal(x, z, p.facing);
      return K.start(p, MOVES, way, t, { dir: r >= 0 ? 1 : -1 });
    }
  }
  // with stance held (the ball protected), the crossover's flick is the in-and-out, keeping it
  // in his outside hand, and the step-back's the retreat dribble, keeping his dribble
  if (pad.held & B.stance && s.ball.state === 'dribble') {
    if (bit === B.crossover) return dribbleMove(e, p, 'in-and-out', x, z);
    if (bit === B.stepBack) return dribbleMove(e, p, 'retreat-dribble', x, z);
  }
  for (const [button, move] of DRIBBLE_MOVES)
    if (button === bit) return dribbleMove(e, p, move, x, z);
  return false;
}

function performAction(e: HoopsLive, p: Player, pad: K.Pad, bit: number, receiver?: number) {
  if (p.y > 0.05 || !e.can(p) || !e.inReachOf(p)) return false;
  if (bit & DRIBBLE_BUTTONS) return performDribble(e, p, pad, bit);
  if (bit === B.shoot) return shoot(e, p, pad);
  const target = TARGETS.indexOf(bit);
  const to =
    target < 0
      ? e.bestPass(p, pad)
      : receiver === undefined
        ? targets(e, p)[target]
        : e.st.players[receiver];
  if (!to || to === p || to.team !== p.team) return false;
  // With stance held, the ordinary pass button fakes at a man in front. An
  // aimed target button stays a pass, including a lob when sprint is held.
  if (bit === B.pass && pad.held & B.stance && e.st.ball.state === 'held') {
    const aim = K.heading(to.x - p.x, to.z - p.z);
    if (Math.abs(K.wrap(aim - p.facing)) < H.PASS_ARC)
      return K.start(p, MOVES, 'pass-fake', e.st.tick, { aim });
  }
  const kind =
    bit === B.bounce
      ? 'bounce'
      : bit === B.lob || (target >= 0 && pad.held & B.sprint)
        ? 'lob'
        : 'chest';
  return pass(e, p, pad, to, kind);
}

function useBufferedAction(e: HoopsLive, p: Player, pad: K.Pad, action: BufferedCourtAction) {
  const s = e.st;
  const { sx, sz, mx, mz, held, bit, to, releasedAt } = action;
  const press = { ...pad, sx, sz, mx, mz, held, pressed: bit, released: 0 };
  if (!performAction(e, p, press, bit, to)) return;
  const next = action.following?.[0];
  if (next)
    s.bufferedActions[pad.side] = { ...next, at: s.tick, following: action.following!.slice(1) };
  else delete s.bufferedActions[pad.side];
  if (bit !== B.shoot) return;
  // The decision to fake or shoot owes to the original button duration. The meter
  // still begins with the actual gather, so releasing before it starts is early.
  const elapsed = (releasedAt >= 0 ? releasedAt : s.tick) - action.at;
  if (s.pend?.by === p.slot) s.pend.at = s.tick - elapsed;
  if (releasedAt >= 0) {
    const down = pad.down.slice();
    down[31 - Math.clz32(B.shoot)] = s.tick - elapsed;
    shooting(e, p, { ...pad, down, pressed: 0, held: pad.held & ~B.shoot, released: B.shoot });
  }
}

/** A pass to a man: chest (a long one the outlet up over his head), bounce, or over the top (an
 *  alley-oop to a man cutting at the rim).
 *  Picked by his target button with the stick pushed, it is led that way. Holding pass after it
 *  goes sends the passer cutting for a give and go. */
function pass(e: HoopsLive, p: Player, pad: K.Pad, to: Player, kind: 'chest' | 'bounce' | 'lob') {
  const s = e.st,
    move =
      kind === 'bounce'
        ? 'bounce-pass'
        : kind === 'lob'
          ? e.passOverTop(p, to)
          : // with stance held, to a man beside or behind him: round his back
            pad.held & B.stance &&
              Math.abs(K.wrap(K.heading(to.x - p.x, to.z - p.z) - p.facing)) >= H.PASS_ARC
            ? 'behind-back-pass'
            : undefined,
    aimed = targetOf(pad) >= 0 && K.len(pad.sx, pad.sz) > 40;
  if (!e.pass(p, to, move)) return false;
  s.lead = aimed ? unit(pad.sx, pad.sz) : null;
  if (kind !== 'lob') s.giveGo = { by: p.slot, to: to.slot, at: s.tick, armed: false };
  return true;
}

/** Give and go: pass held past a tap after the throw sends the passer cutting; let go before
 *  that, it was just a pass. */
function giveAndGo(e: HoopsLive, pad: K.Pad) {
  const s = e.st,
    gg = s.giveGo;
  if (!gg || gg.armed || pad.side !== s.players[gg.by].team) return;
  if (!(pad.held & B.pass)) return void (s.giveGo = null);
  if (s.tick - gg.at < TAP * 2) return;
  gg.armed = true;
  // (the cutter's run is his own: it goes in once every man has decided)
  e.later(() => AI.giveAndGo(e, s.players[gg.by]));
}

/** Shoot: the shot is the person's, from what he presses, never priced. In the post a hook, a
 *  fadeaway with the stick away from the rim. Anywhere else: the stick away from the rim a
 *  fadeaway; at the rim, or with the stick toward it where a finish's gather takes him in to it,
 *  a finish (a dunk on an open approach if he gets up for it, a reverse in along the baseline,
 *  otherwise a layup), played out. Sprint asks for a dunk through an available contest. Otherwise
 *  the shot for where he is (hoops-engine.ts pickShot: a three
 *  behind the line, a floater in the lane, a jumper standing, a pull-up on the move), timed with
 *  the meter. */
function shoot(e: HoopsLive, p: Player, pad: K.Pad) {
  const s = e.st,
    [rx, rz] = e.rim(p.team),
    dist = toRim(e, p),
    toward = (x: number, z: number) => (x * (rx - p.x) + z * (rz - p.z)) / (dist || 1),
    gesture = K.len(pad.mx, pad.mz) > 50 ? unit(pad.mx, pad.mz) : null,
    travel = K.len(pad.sx, pad.sz) > 50 ? unit(pad.sx, pad.sz) : null,
    direction = gesture ?? travel,
    away = gesture && toward(...gesture) < -0.5;
  if (p.move === 'post-up' || (pad.held & B.stance && dist < 5.5))
    return jumpShot(e, p, away ? 'fadeaway' : 'hook');
  if (away) return jumpShot(e, p, 'fadeaway');
  const sprint = !!(pad.held & B.sprint),
    atRim = dist < H.AT_RIM,
    attackingRim = direction && toward(...direction) > 0.5;
  if (atRim) return e.shoot(p, finishOf(e, p, sprint, true));
  // (a finish only where its gather takes him in to the rim: let go from there)
  if (attackingRim) {
    const finish = finishOf(e, p, sprint, dist < H.AT_RIM + 1.5 && toward(p.vx, p.vz) >= 1.5);
    const r = e.releaseOf(p, finish);
    if (K.len(rx - r.bx, rz - r.bz) < H.AT_RIM) {
      if (!e.shoot(p, finish)) return false;
      s.finish = { by: p.slot, at: s.tick, sprint, gesture, stepped: false };
      return true;
    }
  }
  return jumpShot(e, p, e.pickShot(p));
}

function finishOf(e: HoopsLive, p: Player, sprint: boolean, openAttempt: boolean) {
  const reverse = e.reverseFrom(p.team, p.x, p.z);
  const dunk = sprint || (openAttempt && !reverse) ? e.dunkChoice(p, sprint) : null;
  return dunk ?? (reverse ? 'reverse-layup' : e.finishMove(p, false));
}
/** A jump shot he times: it starts now, and is a shot once he holds it past a tap. A shot with
 *  no meter (the layup, floater or dunk the spot gives him, hoops-engine.ts pickShot) is a shot
 *  the moment it starts, played out as a finish is. */
function jumpShot(e: HoopsLive, p: Player, move: string) {
  const s = e.st;
  if (!TIMED.includes(move)) return e.shoot(p, move);
  if (!e.shoot(p, move, false)) return false;
  s.pend = { by: p.slot, at: s.tick };
  s.meter = meterFor(e, p, move);
  return true;
}

/** Every tick of a person's shot: the release against the meter, the pump fake, the euro step,
 *  hop step or floater out of a finish, and the shot that follows a step back or a step. */
function shooting(e: HoopsLive, p: Player, pad: K.Pad) {
  const s = e.st,
    t = s.tick,
    m = s.meter;
  if (m && m.by === p.slot && m.at < 0) {
    // let go, or the shot went anyway (one he holds on to in the air goes when he lets go, or
    // as he comes down: the engine's heldShot grades that one)
    const gone = !!(pad.released & B.shoot) || (p.fired.includes('release') && !s.shot?.held);
    if (gone) {
      m.at = t;
      m.grade = grade(m, t);
      e.event({ t: 'release', by: p.slot, grade: m.grade });
      if (s.shot?.by === p.slot) s.shot.timing = m.grade;
    }
  }
  const pend = s.pend;
  if (pend && pend.by === p.slot) {
    const leave = MOVES[p.move].markers?.leave ?? 0;
    if (pad.released & B.shoot && t - pend.at <= TAP && p.cursor < leave) return fake(e, p);
    if (t - pend.at > TAP || pad.released & B.shoot || !TIMED.includes(p.move)) {
      s.pend = null;
      if (TIMED.includes(p.move)) {
        e.commitShot(p);
        if (s.meter?.by === p.slot && s.meter.grade) s.shot!.timing = s.meter.grade;
      }
    }
  }
  const f = s.finish;
  if (!f || f.by !== p.slot) return;
  if (s.ball.holder !== p.slot || s.phase !== 'live' || s.shot?.by !== p.slot) {
    s.finish = null;
    return;
  }
  if (f.stepped) {
    // the step landed: up he goes
    if (!e.can(p)) return;
    s.finish = null;
    e.shoot(p, finishOf(e, p, f.sprint, toRim(e, p) < H.AT_RIM), false);
    return;
  }
  if (t - f.at > GATHER || p.up) return void (s.finish = null);
  const gesture = K.len(pad.mx, pad.mz) > 50 ? unit(pad.mx, pad.mz) : null,
    last = f.gesture;
  f.gesture = gesture;
  if (gesture && (!last || gesture[0] * last[0] + gesture[1] * last[1] < 0.8)) {
    const [rx, rz] = e.rim(p.team),
      [tx, tz] = unit(rx - p.x, rz - p.z),
      [mx, mz] = gesture,
      along = mx * tx + mz * tz,
      side = tx * mz - tz * mx > 0 ? 1 : -1,
      aim = K.heading(tx, tz),
      step = along > 0.6 ? 'hop-step' : 'euro-step';
    if (along >= -0.25 && AI.lands(e, p, step, side, aim) && e.continueFinish(p, step, side)) {
      f.stepped = true;
      return;
    }
  }
  const tap = K.tapLength(pad, B.shoot, t);
  if (tap >= 0 && tap <= TAP && toRim(e, p) >= 2.5 && p.move === 'layup') {
    e.continueFinish(p, 'floater');
    s.finish = null;
  }
}

/** A pump fake: the shot never goes up. A man already timing his jump to it read it as the real
 *  thing, and goes up on it. */
function fake(e: HoopsLive, p: Player) {
  const s = e.st;
  K.start(p, MOVES, 'pump-fake', s.tick, { force: true });
  s.pend = null;
  s.meter = null;
}

/** A dribble move: the ball changes hands on its release and he cuts on its plant (`marked`). */
export function dribbleMove(e: HoopsLive, p: Player, mv: string, x = 0, z = 0) {
  const s = e.st,
    b = s.ball,
    t = s.tick;
  // his dribble used, a move is his feet on his pivot: a spin turns him on it, anything else
  // jabs (never a second dribble)
  if (p.picked && b.holder === p.slot) {
    if (mv === 'spin-move')
      return K.start(p, MOVES, 'pivot', t, { dir: p.lastHand === 'left' ? 1 : -1 });
    return mv === 'size-up' || K.start(p, MOVES, 'jab-step', t);
  }
  if (b.holder === p.slot) e.dribble(p);
  if (b.state !== 'dribble' || b.controller !== p.slot) return false;
  const hand = p.dribble?.hand ?? 'right',
    dir = hand === 'right' ? -1 : 1,
    // Start at the first pose even in a combo; the faster beat keeps its weight shift.
    sized = s.sizeUp >= p.got && t - s.sizeUp < SIZED && mv !== 'size-up',
    rate = K.paceOf(p, mv) * (sized ? 1.18 : 1),
    def = MOVES[mv],
    beat = H.dribbleBeat(mv);
  const bounce = p.dribble;
  // Start the step just before the current bounce comes back to the sending hand.
  // Beginning from a held ball already has it in hand on this tick.
  if (bounce && bounce.push !== t && beat) {
    const start = bounce.push + bounce.period - Math.ceil(def.markers!.release! / rate);
    if (Math.abs(t - start) > 1) return false;
  }
  if (!K.start(p, MOVES, mv, t, { dir, rate, aim: p.controlled ? p.facing : undefined }))
    return false;
  p.dribbleFootwork = null;
  if (p.controlled) {
    p.pushOff = 0;
    p.cutTo = null;
    if (def.root === 'stick' && (def.markers?.plant !== undefined || mv === 'size-up')) {
      const held = e.padFor(p)?.held ?? 0,
        directed = K.len(x, z) > 40,
        [ux, uz] =
          mv === 'size-up'
            ? [0, 0]
            : directed
              ? unit(x, z)
              : beat?.switchHand || mv === 'in-and-out'
                ? K.toWorld(0, 0, p.facing, 0, beat?.switchHand ? p.dir : -p.dir)
                : [0, 0],
        pace = p.top * (!directed ? 0.32 : held & B.sprint ? 1 : 0.75);
      startDribblePlant(p, def, ux * pace, uz * pace);
    }
  }
  if (mv === 'size-up') s.sizeUp = t;
  else s.sizeUp = -999;
  return true;
}
function postMove(e: HoopsLive, p: Player, pad: K.Pad, mv: string) {
  const s = e.st,
    [rx] = e.rim(p.team),
    baseline = (pad.mz || pad.sz || p.z) >= 0 ? 1 : -1;
  return K.start(p, MOVES, mv, s.tick, { dir: (Math.sign(rx) * baseline) as 1 | -1 });
}

/** Where a move's own path has his legs take him `ticks` from now (hoops-move.ts moveRun). */
function along(p: Player, def: MoveDef, ticks: number): [number, number] {
  const n = Math.max(0, Math.min(def.ticks, p.cursor + ticks) - p.cursor),
    [dx, dz] = moveRun(
      p,
      def,
      p.origin[2],
      p.dir || 1,
      p.vx,
      p.vz,
      Math.round(n),
      undefined,
      p.cursor,
    );
  return [p.x + dx, p.z + dz];
}
/** A move's markers, for any player in a dribble move: the hand change, the cut and the beat. */
export function marked(e: HoopsLive, p: Player, fired: readonly string[]) {
  const s = e.st,
    b = s.ball;
  if (b.controller !== p.slot) return;
  const beat = fired.includes('release') && H.dribbleBeat(p.move);
  if (beat && p.dribble) {
    // The filmed push, floor hit, and return share these engine ticks.
    const def = MOVES[p.move],
      { bounce, secure } = def.markers!,
      period = Math.max(4, Math.ceil((secure! - p.cursor) / p.rate)),
      floor = K.clamp(Math.ceil((bounce! - p.cursor) / p.rate), 1, period - 1),
      sending = p.dribble.hand,
      hand = beat.switchHand ? (sending === 'right' ? 'left' : 'right') : sending,
      guard = p.dribble.guard || !!((e.padFor(p)?.held ?? 0) & B.stance),
      top = guard === p.dribble.guard ? p.dribble.top : e.nextBounce(p, hand, guard).top,
      stick = def.root === 'stick',
      [endX, endZ] = stick ? legsBy(e.floor, p, period) : along(p, def, period),
      [bounceX, bounceZ] = stick ? legsBy(e.floor, p, floor) : along(p, def, floor),
      [x, z] = e.pushSpot(p, hand, endX, endZ, guard),
      [floorX, floorZ] = K.toWorld(bounceX, bounceZ, p.origin[2], beat.forward, beat.across * p.dir);
    p.dribble = {
      ...p.dribble,
      hand,
      guard,
      top,
      period,
      floor,
      push: s.tick,
      fx: b.x,
      fz: b.z,
      x,
      z,
      transfer: {
        fromY: Math.max(BALL, b.y),
        floorX: K.clamp(floorX, -H.COURT.w / 2 + BALL, H.COURT.w / 2 - BALL),
        floorZ: K.clamp(floorZ, -H.COURT.h / 2 + BALL, H.COURT.h / 2 - BALL),
      },
    };
    b.segment++;
  }
  if (p.controlled || !p.dribble || !fired.includes('plant') || dribblePlantOf(p, b.controller))
    return;
  // The CPU resumes its attack off the plant. A retreat creates room and stops there.
  const [ux, uz] = p.move === 'retreat-dribble' ? [0, 0] : AI.cutFrom(e, p);
  if (ux || uz) {
    const cx = ux * p.top,
      cz = uz * p.top;
    p.pushOff = Math.max(
      1,
      Math.ceil(
        K.len(cx - p.vx, cz - p.vz) / (p.plant * BD.freshness(p) * BD.steadiness(p) * TICK),
      ),
    );
    p.cutTo = [cx, cz];
    p.cutToInstance = p.instance;
  }
}

// ---------------------------------------------------------------------------------------------
// Without the ball

/** Off the ball with his team's ball: pass calls for it. */
function offBall(e: HoopsLive, p: Player, pad: K.Pad) {
  const s = e.st,
    h = s.players[s.ball.controller];
  if (pad.pressed & B.pass && h && !h.controlled && h.team === p.team && e.can(h)) e.pass(h, p);
}

/** Going after a ball off the rim or loose, or a shot on its way down: jump goes up for it. A
 *  defender's jump at a shot still on its way up goes at the shot (`defense`). */
function boards(e: HoopsLive, p: Player, pad: K.Pad) {
  const s = e.st,
    b = s.ball;
  // a ball off the rim or loose: his hands go to it with the move the computer's man would meet
  // it with where it comes to him (engine boardSpot), timed for it. One he takes on his feet (a
  // scoop, a gather, a catch at his chest) he takes as he gets to it; one he has to leave the
  // floor for (a board in the air, a tip, laid out for it), when he presses jump
  if ((b.state === 'rim' || b.state === 'loose') && b.controller < 0 && K.free(p, MOVES)) {
    const spot = e.boardSpot(p),
      def = spot && MOVES[spot.move];
    if (spot && def) {
      const air = def.markers?.leave !== undefined;
      if (air && !(pad.pressed & B.jump)) return false;
      const aim = air ? K.heading(spot.x - p.x, spot.z - p.z) : e.boardReady(p, spot.move);
      if (aim === null) return !!(pad.pressed & B.jump);
      e.startBallMeet(p, spot.move, aim);
      return true;
    }
  }
  if (!(pad.pressed & B.jump)) return false;
  if (!(b.state === 'rim' || b.state === 'loose' || (b.state === 'shot' && b.flight))) return false;
  if (b.state === 'shot' && b.vy > 0 && s.shot && s.players[s.shot.by].team !== p.team)
    return false;
  K.start(p, MOVES, 'rebound-jump', e.st.tick);
  return true;
}

/** Defense: jump contests or blocks, steal reaches, foul fouls, double sends the nearest helper
 *  to trap the ball while it is held. */
function defense(e: HoopsLive, p: Player, pad: K.Pad) {
  const s = e.st,
    b = s.ball,
    t = s.tick,
    h = b.controller >= 0 ? s.players[b.controller] : null;
  if (pad.pressed & B.double && h && h.team !== p.team) {
    // as the staff sends one: the nearest man to the ball who isn't the man on it (nor the
    // person himself, who plays his own man)
    const near = [...e.team(p.team)].sort((a, c) => distTo(a, h) - distTo(c, h)),
      helper = near.filter((o) => o !== near[0] && o.slot !== p.slot)[0];
    if (helper) e.later(() => (s.double = { team: p.team, by: helper.slot }));
  }
  if (s.double?.team === p.team && !(pad.held & B.double)) e.later(() => (s.double = null));
  if (pad.pressed & B.jump) {
    const [rx, rz] = e.rim(e.other(p.team));
    // (at the man with it, or at a shot on its way)
    K.start(p, MOVES, K.len(rx - p.x, rz - p.z) < 2.5 ? 'block' : 'contest', t, {
      dir: 1,
      aim: h
        ? K.heading(h.x - p.x, h.z - p.z)
        : b.state === 'shot'
          ? K.heading(b.x - p.x, b.z - p.z)
          : undefined,
    });
  } else if (pad.pressed & B.steal) {
    // (his hand at the ball where it will be when his hand gets there, as he reads it, the way
    // the computer's reach goes: on the dribble where the bounce has it, in the air where the
    // flight has it, in a man's hands where he carries it, not his chest)
    const ahead = MOVES['steal-reach'].markers!.contact as number,
      at: [number, number, number] = b.flight
        ? e.flightSeen(p, t + ahead)
        : h
          ? e.dribbleAhead(h, ahead, h.vx, h.vz)
          : [b.x, b.y, b.z];
    K.start(p, MOVES, 'steal-reach', t, { dir: 1, aim: e.reachAim(p, 'steal-reach', at, ahead) });
  } else if (K.heldFor(pad, B.foul, t) >= HOLD && h && h.team !== p.team && e.grabGap(p, h) <= 0)
    // held on the way to him, he grabs as soon as he gets there
    e.grab(p, h);
}
/** Whether a person defending is planted for a charge. */
export function planted(e: HoopsLive, d: Player) {
  const pad = e.padFor(d);
  return !!pad && (pad.held & B.charge) !== 0;
}

// ---------------------------------------------------------------------------------------------
// Dead balls

/** A free throw whose miss is live is up: a person shooting takes his best man on the lane for
 *  the rebound. The pads handed over, by index. */
export function toTheLane(e: HoopsLive, team: string) {
  const s = e.st,
    shooter = s.ft ? s.players[s.ft.shooter] : null,
    [rx, rz] = e.rim(team),
    handed: number[] = [];
  s.pads.forEach((pad, i) => {
    if (pad.side !== team || pad.slot !== shooter?.slot) return;
    const big = e
      .team(team)
      .filter((o) => o.slot !== shooter?.slot)
      .sort((a, c) => K.len(a.x - rx, a.z - rz) - K.len(c.x - rx, c.z - rz))[0];
    if (big) {
      pad.slot = big.slot;
      handed.push(i);
    }
  });
  return handed;
}

/**
 * The opening tip. The referee tosses it up a second and a half in; the two centers jump, a
 * person when he presses jump and the AI on its own read of the toss (as late or early as his
 * reaction), and the first hand to get up to the ball as it comes down taps it straight to his
 * point guard. His reach, his spring and his timing are all there is to it. The clock starts on
 * the tap.
 */
/** The tick a center starts his jump to have his hand at its highest just as the tossed ball
 *  comes down to it (his reach, his spring and how long the jump takes to leave the floor). */
export function tipJumpAt(e: HoopsLive, c: Player) {
  const tp = e.st.tip!,
    b = e.st.ball,
    leave = MOVES['tip-off-jump'].markers!.leave as number,
    top = BD.jumpReach(c, FLOOR) + BALL,
    rise = Math.round(BD.airTime(c, FLOOR) / 2 / TICK);
  let meet = tp.apex;
  while (meet < tp.apex + 90 && K.arcAt(b, meet)[1] > top) meet++;
  return meet - rise - leave;
}

/** Ticks after a jump ball nobody got a hand to that the official tosses it again, and how fast
 *  a tap off the fingertips at the top of a jump sends the ball (m/s, a firm pass's speed). */
const RETOSS = 60,
  TAP_SPEED = 8;
export function tip(e: HoopsLive) {
  const s = e.st,
    tp = s.tip!,
    b = s.ball,
    t = s.tick;
  if (tp.won >= 0) return;
  const centers = [s.u.home, s.u.away].map((team) => e.tipper(team));
  if (t === tp.toss) {
    e.sendTo([0, 1.4, 0], 1.6, 'dead');
    b.controller = -1;
    // (it tops out when gravity has taken its speed up)
    tp.apex = t + Math.round(b.vy / GRAVITY / TICK);
  }
  if (t < tp.toss) return;
  for (const c of centers) {
    if (tp.jumped[c.slot] !== undefined) continue;
    const pad = e.padFor(c),
      // he times it off the toss he sees a reaction late, carried on as far as he reads ahead,
      // and his eye reads when it tops out only so well: off by his eye's share of the toss's time
      // to his jump (hoops-odds.ts EYE_SHARE), as much as his court sense lets it, drawn from the
      // eye's own luck
      read = Math.round((BD.reactionOf(c) / TICK) * (1 - c.read)),
      ideal0 = tipJumpAt(e, c),
      eye =
        O.EYE_SHARE *
        O.touchOf(c.skill.iq) *
        Math.max(0, ideal0 - tp.toss) *
        HB.gauss(K.luckAt(s.eye, c.slot, tp.toss)),
      ideal = ideal0 + Math.round(eye);
    if (pad ? pad.pressed & B.jump || t >= ideal + 24 : t >= ideal + read) {
      K.start(c, MOVES, 'tip-off-jump', t, { force: true, aim: K.heading(-c.x, -c.z) });
      tp.jumped[c.slot] = t;
    }
  }
  // the first hand up to the ball takes it; both on the same tick, the one higher on it
  let w: Player | null = null,
    best = -Infinity;
  for (const c of centers) {
    // a hand on it only once it has topped out and is on its way down
    if (tp.jumped[c.slot] === undefined || t < tp.apex) continue;
    const over = c.reach + c.y - (b.y - BALL);
    if (over >= 0 && over > best) {
      best = over;
      w = c;
    }
  }
  if (!w) {
    // nobody got a hand to it: the official tosses it again
    if (t < tp.apex + 90) return;
    tp.toss = t + RETOSS;
    tp.jumped = {};
    s.ball = K.ball(0, 1.5, 0, 'dead');
    return;
  }
  // whoever wins it, the tap goes straight to his point guard's hands, standing behind the
  // circle for it (the tip's set, `startSpot`), and only he takes it (engine touch)
  const mates = e.team(w.team).filter((o) => o.slot !== w.slot),
    to = mates.find((o) => o.spot === 1) ?? openMate(e, w, mates);
  tp.won = w.slot;
  b.flight = null;
  const y = H.ANCHORS['two-hands-chest'].at[1] * (to.height / H.AVERAGE_HEIGHT);
  e.sendTo([to.x, y, to.z], Math.max(0.3, K.len(to.x - b.x, to.z - b.z) / TAP_SPEED), 'pass');
  b.controller = -1;
  s.receiver = to.slot;
  s.catchAt = K.catchTick(b, MOVES.catch, t);
  s.touch = w.slot;
  s.passer = w.slot;
  s.passTick = t;
  s.passBlind = false;
  s.passShown = -1;
  s.possession = w.team;
  s.u.ball = w.team;
  s.jumpTap = true;
  // the tap is a live ball: the clock starts and it is anyone's to go get
  s.phase = 'live';
  s.clockRuns = true;
  s.poss.since = t;
  e.event({ t: 'tip', won: w.slot });
  AI.newPossession(e, w.team, true);
  s.tip = null;
}

/** The teammate a center taps the jump ball to: the one with the most time on the nearest man
 *  of theirs to the spot (their run there against the tap's flight). */
function openMate(e: HoopsLive, w: Player, mates: Player[]) {
  const b = e.st.ball,
    foes = e.team(e.other(w.team));
  let best = mates[0],
    most = -Infinity;
  for (const o of mates) {
    const fly = K.len(o.x - b.x, o.z - b.z) / TAP_SPEED;
    let first = Infinity;
    // (the man who jumped against him is still in the air at the circle: the rest race for it)
    for (const f of foes)
      if (e.st.tip?.jumped[f.slot] === undefined) first = Math.min(first, BD.timeTo(f, o.x, o.z));
    if (first - fly > most) {
      most = first - fly;
      best = o;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Calls

/** A call from the controls (core.ts Input.call): the next set, the defense, its coverage on
 *  ball screens, how tight the help plays, the pace and who the sets go to. */
export function call(e: HoopsLive, team: string, c: string) {
  const s = e.st,
    had = s.u.calls[team],
    at = c.indexOf(':'),
    kind = c.slice(0, at),
    v = c.slice(at + 1);
  if (!had || at < 0) return;
  // a call makes new calls, never changes the ones a frame already shows (engine frame)
  const calls: H.Calls = { ...had, sets: [...had.sets] };
  s.u.calls = { ...s.u.calls, [team]: calls };
  switch (kind) {
    case 'set':
      // a dead ball in the front court: the inbound plays
      if (INBOUNDS[v]) {
        if (!e.runInbound(team, v)) return;
        break;
      }
      // freelance: the five play off reads, now if the set hasn't started, else next time
      if (v === 'freelance') {
        if (s.possession === team && !s.poss.started && s.phase === 'live') s.poss.flow = true;
        else s.called[team] = v;
        break;
      }
      if (!SETS[v]) return;
      // a set called before the ball is back up top is run now; otherwise next time down
      if (s.possession === team && !s.poss.started && !s.poss.early && s.phase === 'live') {
        // (his own call: run, even on a trip begun with no set)
        s.poss.set = v;
        s.poss.personSet = true;
        s.poss.flow = false;
        s.lastSet[team] = v;
        for (const p of e.team(team)) p.home = SETS[v].start[p.spot];
      } else s.called[team] = v;
      break;
    case 'defense':
      if (!DEFENSES[v]) return;
      calls.defense = v;
      break;
    case 'coverage':
      if (!(H.COVERAGES as readonly string[]).includes(v)) return;
      calls.coverage = v as H.Calls['coverage'];
      break;
    case 'pressure':
      if (!(H.PRESSURES as readonly string[]).includes(v)) return;
      calls.pressure = v as H.Calls['pressure'];
      break;
    case 'pace':
      if (!(H.PACES as readonly string[]).includes(v)) return;
      calls.pace = v as H.Calls['pace'];
      break;
    case 'go-to': {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 5) return;
      calls.goTo = n as H.Spot5;
      break;
    }
    default:
      return;
  }
  e.event({ t: 'call', team, call: c });
}
