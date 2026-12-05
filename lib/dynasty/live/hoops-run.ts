// Basketball's copy of run.ts: the two sports' versions moved apart while each engine was
// reworked, and the football engine plays on run.ts as it is. Folding them back into one is
// open work; until then the basketball engine runs on this one.
// The live core at work: what both sports' live engines run on (core.ts is the contract). Every
// player is a Mover: a body that steers toward where it wants to be within the acceleration,
// top speed and turning its skills allow, and a move with its cursor, instance, blend and
// markers. The ball is held at an anchor that eases between a move's keyframes, or flies on its
// own. Luck comes from the stretch's seed with its state kept in the engine's state, so saving
// and restoring the state replays the same stretch exactly. Everything here counts in whole ticks
// and uses det-math.ts past + - * / and sqrt, so every device plays it the same. `Live` is the
// tick every sport's engine runs: it reads the people's inputs into pads kept in the state, hands
// control to the right player, stamps events and saves and restores the whole state.
import * as DM from '../det-math';
import { hashSeed } from '../broadcast';
import {
  MAX_CATCH_UP,
  TICK,
  TICK_HZ,
  type Align,
  type Anchor,
  type Blend,
  type BallFrame,
  type Input,
  type Local,
  type Marker,
  type MoveDef,
  type PlayerFrame,
} from './core';

export const PI = 3.141592653589793;

// ---------------------------------------------------------------------------------------------
// Luck: one generator per stretch, its state a single number inside the engine's state.

export type Luck = { a: number };
export const luck = (seed: string): Luck => ({ a: hashSeed(seed) });
/** The next number in [0, 1). */
export function roll(l: Luck) {
  l.a = (l.a + 0x6d2b79f5) >>> 0;
  let t = l.a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const chance = (l: Luck, p: number) => roll(l) < p;
/** A generator of its own for one draw of something (`base` the stretch's number, `keys` what is
 *  drawn for), so drawing it never moves the stretch's own luck. */
export function luckAt(base: number, ...keys: number[]): Luck {
  let a = base >>> 0;
  for (const k of keys) {
    a = Math.imul(a ^ (k >>> 0), 0x9e3779b1) >>> 0;
    a = (a ^ (a >>> 16)) >>> 0;
  }
  return { a };
}

// ---------------------------------------------------------------------------------------------
// Geometry in the x–z plane. Facing 0 points toward +x and turns toward +z; a player's right is
// +z when he faces +x (core.ts Local).

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const len = (x: number, z: number) => Math.sqrt(x * x + z * z);
export const heading = (x: number, z: number) => (z === 0 && x > 0 ? 0 : atan2Of(z, x));
/**
 * The angle of (x, y) the way det-math's atan2 has it, on every device the same (only + − × ÷),
 * with one more halving of the angle before its series (det-math stops at tan π/8; this goes on
 * to tan π/16), so 11 terms of it carry it to the last bit det-math's 21 do: the angle every
 * step a man's legs take reads, read in half the work.
 */
function atan2Of(y: number, x: number): number {
  if (y !== y || x !== x) return NaN;
  if (x === 0) return y > 0 ? PI / 2 : y < 0 ? -PI / 2 : 0;
  const a = atanOf(y / x);
  if (x > 0) return a;
  return y >= 0 ? a + PI : a - PI;
}
const TAN_8 = 0.41421356237309503,
  TAN_16 = 0.198912367379658,
  EIGHTH_PI = PI / 8,
  QUARTER = PI / 4,
  /** The series' terms 1/n, n = 21 down to 1. */
  ATAN_N = Float64Array.from({ length: 11 }, (_, i) => 1 / (21 - 2 * i));
function atanOf(x: number): number {
  if (x !== x) return NaN;
  if (x < 0) return -atanOf(-x);
  if (x > 1) return 2 * QUARTER - atanOf(1 / x);
  if (x > TAN_8) return QUARTER + atanNear((x - 1) / (x + 1));
  return atanNear(x);
}
/** atan of x in [−tan π/8, tan π/8]: past tan π/16 by a turn of π/8 first. */
function atanNear(x: number) {
  const n = x < 0;
  let a = n ? -x : x,
    k = 0;
  if (a > TAN_16) {
    a = (a - TAN_8) / (1 + a * TAN_8);
    k = EIGHTH_PI;
  }
  const a2 = a * a;
  let sum = 0;
  for (let i = 0; i < 11; i++) sum = ATAN_N[i] - a2 * sum;
  const r = k + a * sum;
  return n ? -r : r;
}
export function wrap(a: number) {
  while (a > PI) a -= 2 * PI;
  while (a < -PI) a += 2 * PI;
  return a;
}
/** A point forward and to the right of a root, in the field. */
export function toWorld(x: number, z: number, facing: number, f: number, r: number) {
  turnTo(facing);
  const c = TURN_COS,
    s = TURN_SIN;
  return [x + f * c - r * s, z + f * s + r * c] as [number, number];
}
/** A field offset in a player's own frame: forward and right. */
export function toLocal(dx: number, dz: number, facing: number) {
  turnTo(facing);
  const c = TURN_COS,
    s = TURN_SIN;
  return [dx * c + dz * s, -dx * s + dz * c] as [number, number];
}
/** The cosine and sine of a facing (`TURN_COS`, `TURN_SIN`): the last one asked for kept, the
 *  same man's facing asked for over and over through a read. */
let TURN_AT = NaN,
  TURN_COS = DM.cos(NaN),
  TURN_SIN = DM.sin(NaN);
export function turnTo(facing: number) {
  if (Object.is(facing, TURN_AT)) return;
  TURN_AT = facing;
  TURN_COS = DM.cos(facing);
  TURN_SIN = DM.sin(facing);
}
/** `turnTo`'s cosine and sine of the facing last asked for. */
export const turnCos = () => TURN_COS;
export const turnSin = () => TURN_SIN;
/** Smoothstep, the ease the ball uses between keyframes. */
export const ease = (k: number) => {
  const x = clamp(k, 0, 1);
  return x * x * (3 - 2 * x);
};

// ---------------------------------------------------------------------------------------------
// A player's body and move

/** What a player's skills give his body, in the sport's unit and seconds. */
export type Build = {
  /** Height of the player, for anchors and reach. */
  height: number;
  /** Body radius for collisions. */
  radius: number;
  /** Weight in pounds: who gives way in a collision. */
  mass: number;
  /** Top speed, acceleration and turning (radians a second). */
  top: number;
  accel: number;
  turn: number;
};

export type Mover = Build & {
  id: string;
  slot: number;
  number: number;
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  facing: number;
  move: string;
  since: number;
  cursor: number;
  rate: number;
  /** His own pace in some moves (move name to rate): a quick trigger plays the shot's ground
   *  part faster. A move he starts plays at it unless told otherwise. */
  pace?: Partial<Record<string, number>>;
  instance: number;
  blend: Blend<string> | null;
  dir: -1 | 0 | 1;
  partner: number;
  /** Ticks spent standing in the move's hold range. */
  held: number;
  /** Where the move started: travel is measured from here. */
  origin: [number, number, number];
  /** Markers already fired in this move instance (or this loop cycle). */
  fired: Marker[];
  cycle: number;
  /**
   * Where the ball sat in his frame when his hands took it, and the move's cursor then (-1 when
   * the move began with the ball): the ball eases from here to the move's next keyframe.
   */
  grab: { at: Local; cursor: number } | null;
  /**
   * The way his move turns him (a shot squared to the rim, a pass to its man, a reach at the
   * ball), null for none: he turns there at his turning speed while the move plays, never in one
   * snap, and the move's travel goes that way.
   */
  aim: number | null;
  controlled: boolean;
};

export function mover(
  id: string,
  slot: number,
  number: number,
  build: Build,
  x: number,
  z: number,
  facing: number,
  move: string,
  tick: number,
): Mover {
  return {
    ...build,
    id,
    slot,
    number,
    x,
    z,
    y: 0,
    vx: 0,
    vz: 0,
    vy: 0,
    facing,
    move,
    since: tick,
    cursor: 0,
    rate: 1,
    instance: 0,
    blend: null,
    dir: 0,
    partner: -1,
    held: 0,
    origin: [x, z, facing],
    aim: null,
    fired: [],
    cycle: 0,
    grab: null,
    controlled: false,
  };
}

export const speedOf = (m: Mover) => len(m.vx, m.vz);

/**
 * Whether the player's own input or AI may leave his move now (core.ts cancelUntil): a loop, a
 * move that has played out, or one still inside its cancel window.
 */
export function free(m: Mover, defs: Record<string, MoveDef>) {
  const def = defs[m.move];
  return def.kind === 'loop' || m.cursor >= def.ticks || m.cursor < def.cancelUntil;
}

/**
 * Starts a new move instance, if the move under way lets it: only a free move (see `free`) can be
 * left, unless `force` says contact from another player breaks it (a tackle, a block, a foul).
 * Returns whether the move started. Keeping the same loop is not a new move.
 */
export function start(
  m: Mover,
  defs: Record<string, MoveDef>,
  move: string,
  tick: number,
  o: {
    dir?: -1 | 0 | 1;
    partner?: number;
    rate?: number;
    force?: boolean;
    aim?: number;
    /** Ticks into it it starts at (what came before it already did the part before). */
    from?: number;
  } = {},
) {
  const def = defs[move];
  if (m.move === move && def.kind === 'loop') {
    if (o.dir !== undefined) m.dir = def.sided ? o.dir : 0;
    if (o.partner !== undefined) m.partner = o.partner;
    return true;
  }
  if (!o.force && !free(m, defs)) return false;
  m.blend = blendFrom(m, tick, def.blendIn);
  m.move = move;
  m.since = tick;
  m.cursor = o.from ?? 0;
  m.rate = o.rate ?? paceOf(m, move);
  m.instance++;
  m.dir = def.sided ? (o.dir ?? 1) : 0;
  m.partner = o.partner ?? -1;
  m.held = 0;
  m.aim = o.aim ?? null;
  m.origin = [m.x, m.z, o.aim ?? m.facing];
  m.fired = [];
  m.cycle = 0;
  m.grab = null;
  return true;
}

/** The blend into a new move from where a mover (a player or an official) stands in his last
 *  one as it begins: its cursor, side and instance, and his velocity in his own frame. A second
 *  move started on the same tick blends from the one the screen last showed, not the one that
 *  never played. */
export function blendFrom<M extends string>(
  m: {
    move: M;
    cursor: number;
    dir: -1 | 0 | 1;
    instance: number;
    vx: number;
    vz: number;
    facing: number;
    blend: Blend<M> | null;
  },
  tick: number,
  ticks: number,
): Blend<M> {
  if (m.blend && m.blend.start === tick) return { ...m.blend, ticks };
  return {
    from: m.move,
    cursor: m.cursor,
    dir: m.dir,
    instance: m.instance,
    vel: toLocal(m.vx, m.vz, m.facing),
    start: tick,
    ticks,
  };
}

/** A move that has played to its end (loops never end on their own). */
export const done = (m: Mover, defs: Record<string, MoveDef>) =>
  defs[m.move].kind !== 'loop' && m.cursor >= defs[m.move].ticks;

/** A point on a move's travel path at a local tick: forward and right of where it started. */
export function travelAt(def: MoveDef, t: number): [number, number] {
  if (def.root === 'stick') return [0, 0];
  const p = def.root.path;
  if (t <= p[0][0]) return [p[0][1], p[0][2]];
  for (let i = 1; i < p.length; i++)
    if (t <= p[i][0]) {
      const k = (t - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
      return [p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k, p[i - 1][2] + (p[i][2] - p[i - 1][2]) * k];
    }
  const last = p[p.length - 1];
  return [last[1], last[2]];
}

/**
 * Lift (core.ts PlayerFrame.y): between a move's `leave` and `land` markers the body flies the
 * arc its takeoff speed gives under gravity: up as high and in the air as long as he jumps
 * (`hangOf`), the move's air between those markers stretched to it. Out of that window a body
 * still off the ground (a jump broken by contact) falls back down.
 */
function lift(m: Mover, def: MoveDef, gravity: number) {
  if (upIn(def, m.cursor)) {
    const up = def.markers!.leave!,
      down = def.markers!.land!,
      hang = hangOf(m, gravity),
      air = (down - up) * TICK * hang,
      t = (m.cursor - up) * TICK * hang;
    m.y = liftAt(def, m.cursor, gravity, hang * hang);
    m.vy = gravity * (air / 2 - t);
    return;
  }
  if (m.y > 0) {
    m.vy -= gravity * TICK;
    m.y = Math.max(0, m.y + m.vy * TICK);
    if (m.y === 0) m.vy = 0;
  } else m.vy = 0;
}
/** Whether a move's jump has him off the floor at a cursor: past its `leave` marker, short of
 *  its `land` (`lift`). His legs push on nothing from then, whatever his height (hoops-body.ts
 *  stride, hoops-move.ts moveLegs), and every read of a move's run has him off it then
 *  (hoops-move.ts moveRun). */
export function upIn(def: MoveDef, cursor: number) {
  const up = def.markers?.leave,
    down = def.markers?.land;
  return (
    def.kind !== 'loop' && up !== undefined && down !== undefined && cursor > up && cursor < down
  );
}
/**
 * How high this body jumps against the 0.75 m an average one does (body.ts): height goes with the
 * square of his takeoff speed, the one his body has now (body.ts takeoff, kept on him by the sport
 * and held from the moment he leaves the floor) or his spring without it. A mover without a body
 * jumps the move's own height.
 */
export function springOf(m: Mover, gravity: number) {
  const b = m as Mover & { spring?: number; takeoff?: number },
    v = b.takeoff ?? b.spring;
  return v === undefined ? 1 : (v * v * 9.81) / (1.5 * gravity * gravity);
}
/** How long this body stays up against a move's own air time: air time goes with takeoff speed,
 *  so the square root of `springOf`. */
export function hangOf(m: Mover, gravity: number) {
  return Math.sqrt(springOf(m, gravity));
}
/** The rate a body plays a move at by his own pace (1 for a move he has none in). */
export function paceOf(m: { pace?: Partial<Record<string, number>> }, move: string) {
  return m.pace?.[move] ?? 1;
}
/**
 * The ticks from a move's start to a point in it (a cursor, a marker), played at `rate`, for a
 * body that hangs `hang` times the move's own air time: its air between `leave` and `land`
 * stretches to his jump (`lift`). The rate plays the parts on the floor faster or slower; once he
 * is off it, gravity has the time. Everything that times a jump goes through this.
 */
export function timeAt(def: MoveDef, cursor: number, hang = 1, rate = 1) {
  const up = def.markers?.leave,
    down = def.markers?.land;
  if (up === undefined || down === undefined || def.kind === 'loop' || cursor <= up)
    return cursor / rate;
  return (up + Math.max(0, cursor - down)) / rate + (Math.min(cursor, down) - up) * hang;
}
/** Where in a move a body is `ticks` after its start (the inverse of `timeAt`). */
export function cursorAt(def: MoveDef, ticks: number, hang = 1, rate = 1) {
  const up = def.markers?.leave,
    down = def.markers?.land,
    c = ticks * rate;
  if (up === undefined || down === undefined || def.kind === 'loop' || c <= up) return c;
  const air = (down - up) * hang,
    off = ticks - up / rate;
  return off <= air ? up + off / hang : down + (off - air) * rate;
}
/** A move's lift at a local tick: the arc between its leave and land markers. */
export function liftAt(def: MoveDef, cursor: number, gravity: number, spring = 1) {
  const up = def.markers?.leave,
    down = def.markers?.land;
  if (up === undefined || down === undefined || cursor <= up || cursor >= down) return 0;
  const t = (cursor - up) * TICK,
    air = (down - up) * TICK;
  return (spring * gravity * t * (air - t)) / 2;
}

/**
 * Moves the cursor one tick (core.ts: a once move by its rate, standing still in its hold range
 * while the button is down and he is on the floor; a standing loop by one; a moving loop by speed over the speed its
 * cycle was made for), applies the move's own travel and lift, ends a finished blend, and returns
 * the markers crossed this tick.
 */
export function advance(
  m: Mover,
  defs: Record<string, MoveDef>,
  tick: number,
  gravity: number,
  holding = false,
  legs?: (m: Mover, wx: number, wz: number) => [number, number],
  stopping?: (m: Mover) => boolean,
): Marker[] {
  const def = defs[m.move];
  if (m.blend && tick - m.blend.start >= m.blend.ticks) m.blend = null;
  // the way his move turns him, at his turning speed; it lets go of him when the move ends
  if (m.aim !== null) {
    if (def.kind !== 'loop' && m.cursor >= def.ticks) m.aim = null;
    else {
      const d = wrap(m.aim - m.facing),
        most = m.turn * TICK;
      m.facing = wrap(m.facing + clamp(d, -most, most));
    }
  }
  if (m.since >= tick) {
    lift(m, def, gravity);
    return [];
  }
  const before = m.cursor;
  if (def.kind === 'loop') {
    m.cursor += def.cycleSpeed ? speedOf(m) / def.cycleSpeed : 1;
    const cycle = Math.floor(m.cursor / def.ticks);
    if (cycle !== m.cycle) {
      m.cycle = cycle;
      m.fired = [];
    }
  } else if (
    holding &&
    def.hold &&
    m.cursor >= def.hold[0] &&
    m.cursor <= def.hold[1] &&
    m.held < (def.holdMax ?? 0) &&
    // nobody stops in the air: off the floor his jump goes on whatever he holds
    liftAt(def, m.cursor, gravity) === 0
  )
    m.held++;
  else {
    // a tick of time: through his air at the pace of his jump (`timeAt`)
    const hang = hangOf(m, gravity),
      at = timeAt(def, m.cursor, hang, m.rate);
    const next = Math.min(def.ticks, cursorAt(def, at + 1, hang, m.rate));
    // (a move that waits on his stop holds there while his legs still have run to take out)
    m.cursor =
      def.stop !== undefined && stopping && m.cursor <= def.stop && next > def.stop && stopping(m)
        ? Math.max(m.cursor, def.stop)
        : next;
  }
  if (def.root !== 'stick' && m.cursor !== before) {
    const [f0, r0] = travelAt(def, before),
      [f1, r1] = travelAt(def, m.cursor),
      side = m.dir || 1,
      [dx, dz] = toWorld(0, 0, m.origin[2], f1 - f0, (r1 - r0) * side);
    // the move's own path is where his legs take him, from the way he was going (`legs`)
    if (legs) [m.vx, m.vz] = legs(m, dx / TICK, dz / TICK);
    else [m.vx, m.vz] = [dx / TICK, dz / TICK];
    m.x += m.vx * TICK;
    m.z += m.vz * TICK;
  }
  lift(m, def, gravity);
  const out: Marker[] = [];
  const phase = def.kind === 'loop' ? m.cursor - m.cycle * def.ticks : m.cursor;
  for (const [k, t] of Object.entries(def.markers || {}) as [Marker, number][])
    if (!m.fired.includes(k) && phase >= t) {
      m.fired.push(k);
      out.push(k);
    }
  return out;
}

/**
 * Steers a body toward a point: the speed it wants, no faster than its top speed or than it can
 * stop in, changed by no more than its acceleration a tick, so a hard cut costs speed. It turns
 * to face `face` when given (a backpedal, a defender squared up), otherwise where it is going.
 */
export function steer(m: Mover, tx: number, tz: number, want: number, face: number | null = null) {
  const dx = tx - m.x,
    dz = tz - m.z,
    d = len(dx, dz);
  const speed = d < 0.02 ? 0 : Math.min(want, m.top, Math.sqrt(2 * m.accel * d) * 0.95);
  const wx = d < 0.02 ? 0 : (dx / d) * speed,
    wz = d < 0.02 ? 0 : (dz / d) * speed;
  push(m, wx, wz, face);
}
/**
 * Steers toward a point that is itself moving (a partner to line up with, a man to block): match
 * its velocity and close the gap on top of it, so he arrives with it instead of braking behind it.
 */
export function chase(
  m: Mover,
  tx: number,
  tz: number,
  tvx: number,
  tvz: number,
  want: number,
  face: number | null = null,
) {
  const dx = tx - m.x,
    dz = tz - m.z,
    d = len(dx, dz),
    close = d < 0.02 ? 0 : Math.min(want, Math.sqrt(2 * m.accel * d) * 0.95);
  let wx = tvx + (d < 0.02 ? 0 : (dx / d) * close),
    wz = tvz + (d < 0.02 ? 0 : (dz / d) * close);
  const w = len(wx, wz);
  if (w > m.top) {
    wx *= m.top / w;
    wz *= m.top / w;
  }
  push(m, wx, wz, face);
}
/** Changes velocity toward a wanted velocity within the body's acceleration, and moves. */
export function push(m: Mover, wx: number, wz: number, face: number | null = null) {
  let ax = wx - m.vx,
    az = wz - m.vz;
  const a = len(ax, az),
    most = m.accel * TICK;
  if (a > most) {
    ax *= most / a;
    az *= most / a;
  }
  m.vx += ax;
  m.vz += az;
  m.x += m.vx * TICK;
  m.z += m.vz * TICK;
  const s = speedOf(m);
  turn(m, face ?? (s > 0.4 ? heading(m.vx, m.vz) : m.facing));
}
/** Turns toward a facing at the body's turning rate. */
export function turn(m: Mover, to: number) {
  const d = wrap(to - m.facing),
    most = m.turn * TICK;
  m.facing = wrap(m.facing + clamp(d, -most, most));
}

/**
 * Picks the moving loop for a speed: idle when nearly still, otherwise the loop whose supported
 * rates cover the speed, keeping the current one while it still fits so feet never slide.
 */
export function gait(m: Mover, defs: Record<string, MoveDef>, ladder: string[], idle: string) {
  const s = speedOf(m);
  if (s < 0.25) return idle;
  const fits = (k: string) => {
    const d = defs[k],
      r = s / (d.cycleSpeed as number);
    return r >= d.rates[0] && r <= d.rates[1];
  };
  if (ladder.includes(m.move) && fits(m.move)) return m.move;
  for (const k of ladder) if (fits(k)) return k;
  return s < (defs[ladder[0]].cycleSpeed as number) ? ladder[0] : ladder[ladder.length - 1];
}

/** How a sport moves on its feet: its run ladder and the loops for going backward and across. */
export type Gaits = {
  ladder: string[];
  idle: string;
  /** Going backward faster than `min`, mostly backward: the backpedal. */
  back: string;
  /** Moving across, faster than `min` and slower than `sideMax`, mostly sideways: a shuffle or
   *  a defensive slide. */
  side: string;
  sideMax: number;
  min: number;
};
/**
 * Puts a player on the loop that fits how he is moving: the backpedal going backward, the side
 * step going across (when `across` allows it), otherwise the run ladder.
 */
export function locomotion(
  m: Mover,
  defs: Record<string, MoveDef>,
  g: Gaits,
  tick: number,
  idle = g.idle,
  across = true,
) {
  // (a gait he has just gone into he stays in for a step before another: a way or a speed
  // wavering at a line never flicks him back and forth between two)
  if (
    (m.move === g.back || m.move === g.side || (g.ladder.includes(m.move) && m.move !== idle)) &&
    tick - m.since < GAIT_STEP
  )
    return;
  const v = speedOf(m),
    [f, r] = toLocal(m.vx, m.vz, m.facing),
    // (a gait he is in he keeps through small changes, `HOLD_GAIT`: in the backpedal or the
    // slide until he is clearly going another way, standing until he is clearly moving)
    stay = (k: string) => (m.move === k ? HOLD_GAIT : 1);
  let move = m.move === idle && v < GO_FROM ? idle : gait(m, defs, g.ladder, idle),
    dir: -1 | 0 | 1 = 0;
  if (move !== idle) {
    const back = v > g.min * stay(g.back) && f < -0.55 * stay(g.back) * v,
      side =
        across && v > g.min * stay(g.side) && v < g.sideMax && Math.abs(r) > 0.7 * stay(g.side) * v;
    // (the one he is in first, while it still fits)
    if (side && (m.move === g.side || !back)) {
      move = g.side;
      dir = r > 0 ? 1 : -1;
    } else if (back) move = g.back;
  }
  start(m, defs, move, tick, { dir });
}
/** How much looser the lines are for a gait a man is already in (`locomotion`): a share of each,
 *  so a speed or a way hovering at one doesn't flick him between two. */
const HOLD_GAIT = 0.7;
/** Ticks a man stays in a gait he has just gone into before another (`locomotion`): a step. */
const GAIT_STEP = 9; // @scale: a step, about 0.15 s
/** How fast a standing man has to be going before he leaves his stance for a gait (m/s; the
 *  ladder's own idle line is 0.25). */
const GO_FROM = 0.4;

/** Whether a partner lines up for a pair or an engagement (core.ts Align). */
export function aligned(a: Mover, b: Mover, al: Align, dir: -1 | 0 | 1 = 0) {
  const side = dir || 1;
  const [f, r] = toLocal(b.x - a.x, b.z - a.z, a.facing);
  if (len(f - al.offset[0], r - al.offset[2] * side) > al.distance) return false;
  if (Math.abs(wrap(b.facing - a.facing - al.facing * side)) > al.angle) return false;
  const dx = b.x - a.x,
    dz = b.z - a.z,
    d = len(dx, dz) || 1,
    closing = -((b.vx - a.vx) * dx + (b.vz - a.vz) * dz) / d;
  return closing <= al.closing;
}
/** Where a player must stand for a partner to line up with him: the inverse of the offset. */
export function alignSpot(partner: Mover, al: Align, myFacing: number, dir: -1 | 0 | 1 = 0) {
  const side = dir || 1;
  return toWorld(partner.x, partner.z, myFacing, -al.offset[0], -al.offset[2] * side);
}

/** Pushes overlapping bodies apart, the lighter one more, and takes out the speed into each other. */
export function separate(ms: Mover[], skip: (a: Mover, b: Mover) => boolean) {
  for (let i = 0; i < ms.length; i++)
    for (let j = i + 1; j < ms.length; j++) {
      const a = ms[i],
        b = ms[j];
      const dx = b.x - a.x,
        dz = b.z - a.z,
        d = len(dx, dz),
        min = a.radius + b.radius;
      if (d >= min || d < 1e-6 || skip(a, b)) continue;
      const nx = dx / d,
        nz = dz / d,
        over = min - d,
        wa = b.mass / (a.mass + b.mass),
        wb = 1 - wa;
      a.x -= nx * over * wa;
      a.z -= nz * over * wa;
      b.x += nx * over * wb;
      b.z += nz * over * wb;
      const closing = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (closing < 0) {
        a.vx += nx * closing * wa;
        a.vz += nz * closing * wa;
        b.vx -= nx * closing * wb;
        b.vz -= nz * closing * wb;
      }
    }
}

// ---------------------------------------------------------------------------------------------
// The ball

export type Ball = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  holder: number;
  controller: number;
  anchor: string | null;
  segment: number;
  state: string;
  landX?: number;
  landZ?: number;
  /** A ball in flight: where and when it left, its starting velocity and when it arrives. */
  flight: {
    from: [number, number, number];
    v: [number, number, number];
    start: number;
    arrive: number;
    gravity: number;
    /**
     * A flight that bounces or comes off something: its position on every tick after
     * `start` (x, y, z flattened), worked out once at release. A plain arc has none.
     */
    path?: number[];
  } | null;
};

export const ball = (x: number, y: number, z: number, state: string): Ball => ({
  x,
  y,
  z,
  vx: 0,
  vy: 0,
  vz: 0,
  holder: -1,
  controller: -1,
  anchor: null,
  segment: 0,
  state,
  flight: null,
});

/** An anchor's point in the field for a player, scaled by his height. */
export function anchorPoint(m: Mover, a: Local, avgHeight: number, dir: -1 | 0 | 1 = 0) {
  const k = m.height / avgHeight,
    [x, z] = toWorld(m.x, m.z, m.facing, a[0] * k, a[2] * k * (dir || 1));
  return [x, m.y + a[1] * k, z] as [number, number, number];
}
/** The ball's point in a player's own frame, at average size: in a mirrored move's frame for
 *  `dir` (`anchorPoint` mirrors it back), so a point read off the ball and put back is where it
 *  was. */
export function localOf(m: Mover, b: Ball, avgHeight: number, dir: -1 | 0 | 1 = 0): Local {
  const k = m.height / avgHeight,
    [f, r] = toLocal(b.x - m.x, b.z - m.z, m.facing);
  return [f / k, (b.y - m.y) / k, (r / k) * (dir || 1)];
}

/** Gives a player the ball: a new segment, nobody's flight. */
function take(b: Ball, m: Mover, anchor: string, state: string) {
  b.holder = m.slot;
  b.controller = m.slot;
  b.anchor = anchor;
  b.segment++;
  b.state = state;
  b.flight = null;
  b.landX = undefined;
  b.landZ = undefined;
}

/**
 * Hands take the ball where they meet it (a catch, a rebound, a recovery): it stays where it is
 * and the move's ball keyframes bring it in from there, so a secure never snaps it.
 */
export function attach(b: Ball, m: Mover, anchor: string, avgHeight: number, state = 'held') {
  take(b, m, anchor, state);
  m.grab = { at: localOf(m, b, avgHeight, m.dir), cursor: m.cursor };
  b.vx = m.vx;
  b.vy = 0;
  b.vz = m.vz;
}

/** Puts the ball in a player's hands at an anchor before the play (the snap, an inbound). */
export function place(
  b: Ball,
  m: Mover,
  anchor: string,
  anchors: Record<string, Anchor>,
  avgHeight: number,
  state = 'held',
) {
  take(b, m, anchor, state);
  m.grab = { at: anchors[anchor].at, cursor: m.cursor };
  [b.x, b.y, b.z] = anchorPoint(m, anchors[anchor].at, avgHeight, m.dir);
  b.vx = m.vx;
  b.vy = 0;
  b.vz = m.vz;
}

/**
 * Puts the held ball where the holder's move says (core.ts, the ball in hands): exactly at a
 * keyframe's anchor on its tick, eased between keyframes in his own frame, and at the last one
 * after it. The ball eases to the first keyframe still ahead from where his hands took it: where
 * it sat when the move began, or where a catch met it mid-move. A keyframe on tick 0 is where
 * the move expects the ball: when the move starts with the ball elsewhere, it eases there by the
 * next keyframe (the move's blend when there is none). Hands that take the ball after the move's
 * last keyframe bring it to that anchor over the move's blend. A move with no keyframes keeps the
 * ball at its anchor, brought in over the blend from where the hands took it.
 */
export function carry(
  b: Ball,
  m: Mover,
  def: MoveDef,
  anchors: Record<string, Anchor>,
  avgHeight: number,
) {
  const keys = def.ball || [];
  let local: Local;
  if (!keys.length || def.kind === 'loop') {
    // (a loop with a place for the ball, triple threat: there, brought in over the blend from
    // where the last move left it; one without keeps it where it is)
    if (keys.length) b.anchor = keys[0][1];
    local = b.anchor ? anchors[b.anchor].at : localOf(m, b, avgHeight, m.dir);
    // taken partway into it (a steal off a reach, a catch on the run): in from where the hands
    // met it over the blend; a move begun with the ball elsewhere in his hands (still on its way
    // in from a catch) brings it in from there the same way, never in one snap
    m.grab ??= { at: localOf(m, b, avgHeight, m.dir), cursor: m.cursor };
    const g = m.grab.cursor;
    if (g >= 0 && m.cursor >= g && m.cursor - g < def.blendIn)
      local = mix(m.grab.at, local, ease((m.cursor - g) / Math.max(1, def.blendIn)));
  } else {
    const grab = (m.grab ??= { at: localOf(m, b, avgHeight, m.dir), cursor: -1 });
    // (taken as the move starts is taken before it: the windup to its first key brings it in)
    const t = m.cursor,
      g = grab.cursor > 0 ? grab.cursor : -1,
      first = keys.findIndex(([k]) => k > g);
    if (first < 0) {
      // taken after the last keyframe: in to that anchor over the blend
      const last = keys[keys.length - 1][1];
      local = mix(grab.at, anchors[last].at, ease((t - g) / Math.max(1, def.blendIn)));
      b.anchor = last;
    } else {
      let i = keys.findIndex(([k]) => k > t);
      if (i < 0) i = keys.length;
      const prev = i > first ? keys[i - 1] : null,
        next = i < keys.length ? keys[i] : null;
      if (!next) {
        local = anchors[prev![1]].at;
        b.anchor = prev![1];
      } else {
        const from: Local = prev ? anchors[prev[1]].at : grab.at,
          t0 = prev ? prev[0] : Math.max(0, g);
        local = mix(from, anchors[next[1]].at, ease((t - t0) / Math.max(1e-9, next[0] - t0)));
        b.anchor = prev ? prev[1] : next[1];
      }
      if (g < 0 && keys[0][0] === 0) {
        // (by the next keyframe: the windup to it is the time his hands have to get it there)
        const span = keys.length > 1 ? keys[1][0] : def.blendIn;
        if (t < span) local = mix(grab.at, local, ease(t / span));
      }
      // a ball taken partway into the move (a catch, a rebound) comes in from where the hands met
      // it over the blend, never in one snap
      if (g >= 0 && t - g < def.blendIn)
        local = mix(grab.at, local, ease((t - g) / Math.max(1, def.blendIn)));
    }
  }
  // a mirrored move has the ball in the other hand
  const [x, y, z] = anchorPoint(m, local, avgHeight, m.dir);
  b.vx = (x - b.x) / TICK;
  b.vy = (y - b.y) / TICK;
  b.vz = (z - b.z) / TICK;
  b.x = x;
  b.y = y;
  b.z = z;
}
const mix = (a: Local, b: Local, k: number): Local => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

/**
 * Whether the ball is inside one of the move's reach shapes live at its cursor (core.ts Reach),
 * scaled by his size. A catch, a rebound or a scoop only secures the ball when it is. A move with
 * no reach takes the ball hand to hand.
 */
export function inReach(
  m: Mover,
  def: MoveDef,
  b: { x: number; y: number; z: number },
  avgHeight: number,
) {
  if (!def.reach?.length) return true;
  const k = m.height / avgHeight;
  for (const r of def.reach) {
    if (m.cursor < r.from || m.cursor > r.to) continue;
    const [x, y, z] = anchorPoint(m, r.at, avgHeight, m.dir),
      dx = b.x - x,
      dy = b.y - y,
      dz = b.z - z;
    if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= r.radius * k) return true;
  }
  return false;
}
/** Where a player's root should be for his move's reach to be over a point on the floor: short
 *  of it by the reach's forward offset, on the side he is on (a man already nearer than that
 *  steps back off it, or his hands would go past it). */
export function reachSpot(m: Mover, def: MoveDef, x: number, z: number, avgHeight: number) {
  const r = def.reach?.[0];
  if (!r) return [x, z] as [number, number];
  const d = len(x - m.x, z - m.z),
    f = r.at[0] * (m.height / avgHeight);
  // right on it: back off the way he faces
  const [ux, uz] = d > 1e-6 ? [(x - m.x) / d, (z - m.z) / d] : [DM.cos(m.facing), DM.sin(m.facing)];
  return [x - ux * f, z - uz * f] as [number, number];
}
/**
 * Whether a move started now would have the ball in its hands: the ball where it will be on the
 * move's secure tick, inside the reach he will have then (his lift included), where he is or
 * where the move carries him by then (`carry`, his root's travel, the move turned to `face`).
 */
export function readyFor(
  m: Mover,
  def: MoveDef,
  b: Ball,
  tick: number,
  avgHeight: number,
  gravity: number,
  carry: [number, number] = [0, 0],
  face = m.facing,
) {
  // the tick his hands meet it: where he takes it, or for a move that only touches it (a tip)
  // where he gets his hand to it
  const secure = def.markers?.secure ?? def.markers?.contact ?? 0,
    r = def.reach?.[0];
  if (!r) return true;
  const at = b.flight
      ? arcAt(b, Math.min(b.flight.arrive, tick + timeAt(def, secure, hangOf(m, gravity))))
      : [b.x, b.y, b.z],
    [x, y, z] = anchorPoint(
      carry[0] || carry[1] || face !== m.facing
        ? { ...m, x: m.x + carry[0], z: m.z + carry[1], facing: face }
        : m,
      r.at,
      avgHeight,
    ),
    k = m.height / avgHeight,
    dx = at[0] - x,
    dy = at[1] - (y - m.y + liftAt(def, secure, gravity, springOf(m, gravity))),
    dz = at[2] - z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) <= r.radius * k * 0.9;
}
/** The tick to start a catch so its secure marker lands as the ball arrives, for a body that
 *  hangs `hang` times the move's air (`timeAt`). */
export function catchTick(b: Ball, def: MoveDef, tick: number, hang = 1) {
  return Math.max(
    tick,
    (b.flight?.arrive ?? tick) - Math.round(timeAt(def, def.markers?.secure ?? 0, hang)),
  );
}

/** Releases the ball from where it is to arrive at a point after `seconds`, under gravity. */
export function launch(
  b: Ball,
  to: [number, number, number],
  seconds: number,
  tick: number,
  gravity: number,
  state: string,
) {
  const T = Math.max(TICK, seconds),
    v: [number, number, number] = [
      (to[0] - b.x) / T,
      (to[1] - b.y + 0.5 * gravity * T * T) / T,
      (to[2] - b.z) / T,
    ];
  b.flight = {
    from: [b.x, b.y, b.z],
    v,
    start: tick,
    arrive: tick + Math.max(1, Math.round(T / TICK)),
    gravity,
  };
  b.holder = -1;
  b.anchor = null;
  b.segment++;
  b.state = state;
  b.landX = to[0];
  b.landZ = to[2];
  [b.vx, b.vy, b.vz] = v;
}
/** Moves a ball in flight to where its arc puts it on this tick. Exact from the launch, so a
 *  long flight never drifts. */
export function fly(b: Ball, tick: number) {
  const f = b.flight;
  if (!f) return;
  if (f.path) {
    const [x, y, z] = pathAt(f.path, tick - f.start),
      [px, py, pz] = pathAt(f.path, tick - f.start - 1);
    b.vx = (x - px) / TICK;
    b.vy = (y - py) / TICK;
    b.vz = (z - pz) / TICK;
    b.x = x;
    b.y = y;
    b.z = z;
    return;
  }
  const t = (tick - f.start) * TICK;
  b.x = f.from[0] + f.v[0] * t;
  b.z = f.from[2] + f.v[2] * t;
  b.y = f.from[1] + f.v[1] * t - 0.5 * f.gravity * t * t;
  b.vx = f.v[0];
  b.vz = f.v[2];
  b.vy = f.v[1] - f.gravity * t;
}
/** Where a ball in flight will be at a later tick. */
export function arcAt(b: Ball, tick: number): [number, number, number] {
  const f = b.flight!;
  if (f.path) return pathAt(f.path, tick - f.start);
  const t = (tick - f.start) * TICK;
  return [
    f.from[0] + f.v[0] * t,
    f.from[1] + f.v[1] * t - 0.5 * f.gravity * t * t,
    f.from[2] + f.v[2] * t,
  ];
}

// ---------------------------------------------------------------------------------------------
// A ball through the air: gravity alone carries it (the arc a formula gives), and the sport's
// surfaces (a rim, a backboard, the floor) bounce it. The flight is worked out once when it
// leaves a hand, a tick at a time in small steps for the surfaces, each step the arc's own, so
// where it will be is known exactly and every device agrees.

/** Steps within a tick: small enough that a ball never passes through a rim. */
const SUB = 4;

/** What a surface does to the ball between steps: it may move and turn its velocity, and
 *  returns true when the flight is over (the ball comes to rest or leaves play). */
export type Collider = (
  p: [number, number, number],
  v: [number, number, number],
  t: number,
) => boolean;

/**
 * The ball's position on every tick from now, from where it is and its velocity, through the air
 * and off the sport's surfaces, for at most `ticks` ticks (`record` false: only the collider
 * hears of it, and nothing is kept).
 */
export function simulate(
  from: [number, number, number],
  v0: [number, number, number],
  gravity: number,
  ticks: number,
  collide?: Collider,
  record = true,
  into?: number[],
) {
  const p: [number, number, number] = [from[0], from[1], from[2]],
    v: [number, number, number] = [v0[0], v0[1], v0[2]],
    // (laid out at its full length once, cut to where it stops: never grown a point at a time;
    // into `into` when the caller reuses one, a flight it only looks over)
    out: number[] = record ? (into ?? new Array((ticks + 1) * 3)) : [];
  if (record && into) into.length = (ticks + 1) * 3;
  let n = 0;
  if (record) {
    out[0] = p[0];
    out[1] = p[1];
    out[2] = p[2];
    n = 3;
  }
  const end = stepFlight(p, v, gravity, collide, 1, ticks, record ? out : null, n);
  if (record) out.length = end.n;
  return out;
}
/**
 * The flight's ticks `i0` to `ticks` from where the ball is (`p`) and how it is going (`v`), both
 * moved on in place, each tick's point into `out` from `n` on (none kept without one): where
 * the points end and the tick it came to rest on or left play (`at`: the next tick if neither).
 */
function stepFlight(
  p: [number, number, number],
  v: [number, number, number],
  gravity: number,
  collide: Collider | undefined,
  i0: number,
  ticks: number,
  out: number[] | null,
  n: number,
) {
  const h = TICK / SUB,
    // (each step the arc's own: where gravity has it after h, exactly)
    drop = 0.5 * gravity * h * h;
  let over = false,
    i = i0;
  for (; i <= ticks && !over; i++) {
    for (let k = 0; k < SUB && !over; k++) {
      p[0] += v[0] * h;
      p[1] += v[1] * h - drop;
      p[2] += v[2] * h;
      v[1] -= gravity * h;
      if (collide) over = collide(p, v, (i - 1) * TICK + (k + 1) * h);
    }
    if (out) {
      out[n] = p[0];
      out[n + 1] = p[1];
      out[n + 2] = p[2];
      n += 3;
    }
  }
  return { n, over, next: i };
}
/** A flight that can be flown on from where it was left (`flyOn`): the ball where it is and how
 *  it is going, the surfaces it flies off as they are by then, the ticks so far, and whether it
 *  has stopped. */
export type Flying = {
  p: [number, number, number];
  v: [number, number, number];
  gravity: number;
  collide?: Collider;
  next: number;
  over: boolean;
};
/** A flight to be flown in stretches (`flyOn`), from a point with a velocity. */
export function flying(
  from: [number, number, number],
  v0: [number, number, number],
  gravity: number,
  collide?: Collider,
): Flying {
  return {
    p: [from[0], from[1], from[2]],
    v: [v0[0], v0[1], v0[2]],
    gravity,
    collide,
    next: 1,
    over: false,
  };
}
/** `simulate` as a stretch of it: the flight `f` flown on to tick `ticks` (no further once it
 *  has stopped), each tick's point onto `path` (its points so far). The same flight, point for
 *  point, as one `simulate` that long. */
export function flyOn(f: Flying, ticks: number, path: number[]) {
  if (f.over || f.next > ticks) return path;
  const end = stepFlight(f.p, f.v, f.gravity, f.collide, f.next, ticks, path, path.length);
  f.next = end.next;
  f.over = end.over;
  path.length = end.n;
  return path;
}
/** A flight's position `k` ticks after it started (its last one after it ends). */
export function pathAt(path: number[], k: number): [number, number, number] {
  const n = path.length / 3 - 1,
    i = clamp(Math.round(k), 0, n) * 3;
  return [path[i], path[i + 1], path[i + 2]];
}
/** The velocity that carries a ball from a point to another in `seconds` on its arc (no
 *  surfaces): along the floor at an even pace, up as much as gravity takes back by then. */
export function aim(
  from: readonly number[],
  to: readonly number[],
  seconds: number,
  gravity: number,
): [number, number, number] {
  const T = Math.max(TICK, seconds);
  return [
    (to[0] - from[0]) / T,
    (to[1] - from[1] + 0.5 * gravity * T * T) / T,
    (to[2] - from[2]) / T,
  ];
}
/** Sends the ball along a worked-out flight: it arrives (where the sport means it to be caught,
 *  or at the rim) `arrive` ticks from now. */
export function launchPath(
  b: Ball,
  path: number[],
  arrive: number,
  tick: number,
  gravity: number,
  state: string,
) {
  const [x, y, z] = pathAt(path, 0),
    [x1, y1, z1] = pathAt(path, 1),
    [lx, , lz] = pathAt(path, arrive);
  b.flight = {
    from: [x, y, z],
    v: [(x1 - x) / TICK, (y1 - y) / TICK, (z1 - z) / TICK],
    start: tick,
    arrive: tick + Math.max(1, arrive),
    gravity,
    path,
  };
  b.holder = -1;
  b.anchor = null;
  b.segment++;
  b.state = state;
  b.landX = lx;
  b.landZ = lz;
  [b.vx, b.vy, b.vz] = b.flight.v;
}

// ---------------------------------------------------------------------------------------------
// Frames and events

/** A player as the screen sees him (core.ts PlayerFrame). */
export function frameOf<M extends string>(m: Mover, b: Ball): PlayerFrame<M> {
  return {
    id: m.id,
    slot: m.slot,
    number: m.number,
    x: m.x,
    z: m.z,
    y: m.y,
    facing: m.facing,
    vx: m.vx,
    vz: m.vz,
    move: m.move as M,
    since: m.since,
    cursor: m.cursor,
    instance: m.instance,
    blend: m.blend as Blend<M> | null,
    dir: m.dir,
    partner: m.partner,
    ball: b.controller === m.slot,
    controlled: m.controlled,
  };
}

/** The ball as the screen sees it (core.ts BallFrame). */
export function ballFrame<S extends string>(b: Ball): BallFrame<S> {
  return {
    x: b.x,
    y: b.y,
    z: b.z,
    vx: b.vx,
    vy: b.vy,
    vz: b.vz,
    holder: b.holder,
    controller: b.controller,
    anchor: b.anchor,
    segment: b.segment,
    state: b.state as S,
    ...(b.landX !== undefined ? { landX: b.landX, landZ: b.landZ } : {}),
  };
}

/** A skill table: each skill the engine reads, worked out once when the player takes the floor. */
export const table = <K extends string>(keys: readonly K[], of: (k: K) => number) =>
  Object.fromEntries(keys.map((k) => [k, of(k)])) as Record<K, number>;

/** Clocks count whole ticks inside the engine (no drift, no threshold a tick off), and seconds
 *  outside it. */
export const ticksOf = (seconds: number) => Math.round(seconds * TICK_HZ);
export const secondsOf = (ticks: number) => ticks / TICK_HZ;

/**
 * Event ids (core.ts Stamped): the tick times 1000 plus the event's place on that tick. Ticks
 * never reset in a game, so ids never repeat across stretches, and a replay of the same inputs
 * after a rewind gives the same ids. After a rewind with other inputs, an id can come back as a
 * different event: the screen matches an event by its id and its kind.
 */
export type Stamp = { tick: number; n: number };
export type Unstamped<L> = L extends unknown ? Omit<L, 'id' | 'tick'> : never;

// ---------------------------------------------------------------------------------------------
// The people. Each side a person plays keeps a pad in the engine's state: the player they
// control, the stick and buttons for this tick, and the buttons pressed since the last one.

export type Pad = {
  side: string;
  /** The slot the person controls. */
  slot: number;
  sx: number;
  sz: number;
  /** The move direction (core.ts Input.mx, mz). */
  mx: number;
  mz: number;
  held: number;
  /** Buttons pressed this tick: held now and not on the tick before. */
  pressed: number;
  /** Buttons let go this tick: held on the tick before and not now. */
  released: number;
  /** The tick each button was last pressed, by bit position, so a tap and a hold tell apart. */
  down: number[];
  /** Ticks since the person last moved the stick or touched a button. */
  idle: number;
  /** This tick's call, '' for none (core.ts Input.call). */
  call: string;
  /** This tick's command (core.ts Input.cmd), or 0. */
  cmd: number;
  /** The last slot seen controlling the ball, so control can follow it. */
  ball: number;
};
export const pad = (side: string, slot: number, ball: number): Pad => ({
  side,
  slot,
  sx: 0,
  sz: 0,
  mx: 0,
  mz: 0,
  held: 0,
  pressed: 0,
  released: 0,
  down: [],
  idle: 0,
  call: '',
  cmd: 0,
  ball,
});
/** How long a button has been held, in ticks (0 when it isn't). */
export const heldFor = (p: Pad, bit: number, tick: number) =>
  p.held & bit ? tick - (p.down[31 - Math.clz32(bit)] ?? tick) : 0;
/** How long a button let go this tick had been held, in ticks (-1 when it wasn't let go). */
export const tapLength = (p: Pad, bit: number, tick: number) =>
  p.released & bit ? tick - (p.down[31 - Math.clz32(bit)] ?? tick) : -1;

// never -0: an angle read from the stick would turn the other way
const axis = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), -100, 100) || 0 : 0;
const bits = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) >>> 0 : 0;
const whole = (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 0x1000000 ? v : 0;
const slotOf = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : -1);
/**
 * An input the way the engine reads it: whole numbers in range, a call cut to 40 characters,
 * a pick past any team's slots dropped. A replay that keeps this plays exactly the same.
 */
export function cleanInput(i: Input): Input {
  const pick = slotOf(i.pick),
    cmd = whole(i.cmd);
  return {
    tick: i.tick,
    side: String(i.side),
    sx: axis(i.sx),
    sz: axis(i.sz),
    mx: axis(i.mx),
    mz: axis(i.mz),
    held: bits(i.held),
    pick: pick < 64 ? pick : -1,
    // calls are names the sport defines, plain ASCII
    call: typeof i.call === 'string' ? i.call.slice(0, 40).replace(/[^\x20-\x7e]/g, '') : '',
    ...(cmd ? { cmd } : {}),
  };
}

/**
 * Reads one tick of inputs into the pads (core.ts Input), every tick and before anything else, so
 * a press is always found against the tick before. Only an input for this tick and this side
 * counts; the stick is a whole number from -100 to 100, buttons are the sport's own bits, and
 * anything else is dropped. A side with no input this tick holds still with nothing pressed. A
 * pick of one of the side's own players sticks until the next pick, a switch or the ball says
 * otherwise (`control`).
 */
export function readPads(
  pads: Pad[],
  tick: number,
  inputs: readonly Input[],
  mask: number,
  mine: (side: string, slot: number) => boolean,
) {
  for (const p of pads) {
    let input: Input | null = null;
    for (const i of inputs)
      if (i && i.side === p.side && i.tick === tick) {
        input = i;
        break;
      }
    const held = input ? bits(input.held) & mask : 0;
    p.pressed = held & ~p.held;
    p.released = p.held & ~held;
    p.held = held;
    for (let b = p.pressed, i = 0; b; b >>>= 1, i++) if (b & 1) p.down[i] = tick;
    p.sx = input ? axis(input.sx) : 0;
    p.sz = input ? axis(input.sz) : 0;
    p.mx = input ? axis(input.mx) : 0;
    p.mz = input ? axis(input.mz) : 0;
    p.call = input && typeof input.call === 'string' ? input.call.slice(0, 40) : '';
    p.cmd = input ? whole(input.cmd) : 0;
    const pick = input ? slotOf(input.pick) : -1;
    if (pick >= 0 && mine(p.side, pick)) p.slot = pick;
    // the stick past a small dead zone, a button or a pick is the person playing
    p.idle =
      held || p.call || p.cmd || pick >= 0 || len(p.sx, p.sz) > 20 || len(p.mx, p.mz) > 20
        ? 0
        : p.idle + 1;
  }
}

/**
 * Who each person controls this tick. Control follows the ball: when the ball reaches one of a
 * side's players, that side's person takes him; when the other side gains it, the person takes
 * his own player nearest the ball. The switch button does the same on the side without the ball.
 * Otherwise a pick stays.
 */
export function control(
  pads: Pad[],
  ms: Mover[],
  controller: number,
  sideOf: (m: Mover) => string,
  nearest: (side: string) => number,
  switchBit: number,
) {
  for (const p of pads) {
    if (controller >= 0 && controller !== p.ball) {
      const was = p.ball;
      p.ball = controller;
      if (sideOf(ms[controller]) === p.side) p.slot = controller;
      else if (was < 0 || sideOf(ms[was]) === p.side) p.slot = nearest(p.side);
    }
    const ours = controller >= 0 && sideOf(ms[controller]) === p.side;
    if (p.pressed & switchBit && !ours) p.slot = nearest(p.side);
  }
  for (const m of ms) m.controlled = false;
  for (const p of pads) if (p.slot >= 0) ms[p.slot].controlled = true;
}

// ---------------------------------------------------------------------------------------------
// The tick every engine runs

/** What every engine's state holds: the tick, the events stamped on it, the luck and the pads.
 *  Everything a stretch needs after it starts lives in the state, so restoring it is enough. */
export type LiveState = Stamp & { luck: Luck; pads: Pad[] };

export abstract class Live<S extends LiveState, F, Ev extends { id: number; tick: number }, R> {
  protected s!: S;
  before!: F;
  now!: F;
  events: Ev[] = [];
  result: R | null = null;
  /** The sport's button bits: anything else in an input is dropped. */
  protected abstract readonly buttons: number;
  /** Whether a slot is one of this side's players. */
  protected abstract mine(side: string, slot: number): boolean;
  /** One tick of the sport, after the pads are read. */
  protected abstract play(): void;
  protected abstract frame(): F;

  /** core.ts LiveEngine.step: plays exactly one tick with every side's input for it. */
  step(inputs: readonly Input[]) {
    if (this.result) return;
    const s = this.s;
    this.before = this.now;
    this.events = [];
    s.tick++;
    s.n = 0;
    readPads(s.pads, s.tick, inputs, this.buttons, (side, slot) => this.mine(side, slot));
    this.play();
    this.now = this.frame();
  }
  /** Begins a stretch on a fresh state. */
  protected begin(s: S, before?: F) {
    this.s = s;
    this.events = [];
    this.result = null;
    this.now = this.frame();
    this.before = before ?? this.now;
  }
  protected stamp(e: Unstamped<Ev>) {
    const s = this.s;
    this.events.push({ ...e, id: s.tick * 1000 + s.n++, tick: s.tick } as unknown as Ev);
  }
  /** The pad controlling a player, if a person is. */
  protected padOf(m: Mover) {
    return m.controlled ? (this.s.pads.find((p) => p.slot === m.slot) ?? null) : null;
  }
  /**
   * Everything else the engine keeps past a tick (its reads' memories and the caches its reads
   * keep with the state they were read on), saved in the same copy as the state so what was kept
   * for the state is kept for its copy: a restored game plays on exactly as the one it was saved
   * from (an online rewind plays the same ticks again). Caches keyed on the state's own objects
   * (weak maps) and a tick's own reads (`tickOnly`) start afresh on a restore, as a new engine
   * has them.
   */
  private kept() {
    const out: Record<string, unknown> = {},
      skip = new Set(this.tickOnly);
    for (const [k, v] of Object.entries(this))
      if (!NOT_KEPT.has(k) && !skip.has(k) && typeof v !== 'function' && !(v instanceof WeakMap))
        out[k] = v;
    return out;
  }
  /** Every read kept past a tick put back as a new engine has it: a stretch or snap starts on a
   *  clean engine, as its record plays it again (one engine a stretch), whatever came before. */
  protected fresh() {
    const n = new (this.constructor as new () => this)() as unknown as Record<string, unknown>,
      me = this as unknown as Record<string, unknown>;
    // (its own functions stay: each is bound to the engine it was made on)
    for (const k of Object.keys(n))
      if (!NOT_KEPT.has(k) && typeof n[k] !== 'function') me[k] = n[k];
  }
  /** The reads kept for their own tick alone that hold the read's own functions (so no copy of
   *  them can be made), with what says which tick they were put together for: started afresh on
   *  a restore. */
  protected readonly tickOnly: readonly string[] = [];
  save() {
    return structuredClone({
      s: this.s,
      before: this.before,
      now: this.now,
      result: this.result,
      kept: this.kept(),
    });
  }
  restore(state: unknown) {
    const c = structuredClone(state) as {
      s: S;
      before: F;
      now: F;
      result: R | null;
      kept: Record<string, unknown>;
    };
    this.s = c.s;
    this.before = c.before;
    this.now = c.now;
    this.result = c.result;
    this.events = [];
    Object.assign(this, c.kept);
    const fresh = new (this.constructor as new () => this)() as unknown as Record<string, unknown>;
    for (const k of this.tickOnly) (this as unknown as Record<string, unknown>)[k] = fresh[k];
  }
}
/** What `save` copies on its own (the state and the frames) or never keeps (a tick's events). */
const NOT_KEPT = new Set(['s', 'before', 'now', 'result', 'events', 'tickOnly']);

// ---------------------------------------------------------------------------------------------
// The screen's loop (core.ts Time): real time in, whole engine ticks out, and how far between
// the last two ticks to draw.

export type Pace = { acc: number };
export function pace(p: Pace, seconds: number) {
  p.acc += seconds;
  let ticks = Math.floor(p.acc / TICK);
  if (ticks > MAX_CATCH_UP) {
    ticks = MAX_CATCH_UP;
    p.acc = 0;
  } else p.acc -= ticks * TICK;
  return { ticks, alpha: clamp(p.acc / TICK, 0, 1) };
}
