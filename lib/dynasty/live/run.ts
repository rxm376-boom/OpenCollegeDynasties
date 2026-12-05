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
/** A draw off a bell curve of one standard measure: three rolls summed, close to a normal draw
 *  and never past three measures. */
export function normal(l: Luck) {
  return (roll(l) + roll(l) + roll(l) - 1.5) * 2;
}

// ---------------------------------------------------------------------------------------------
// Geometry in the x–z plane. Facing 0 points toward +x and turns toward +z; a player's right is
// +z when he faces +x (core.ts Local).

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const len = (x: number, z: number) => Math.sqrt(x * x + z * z);
export const heading = (x: number, z: number) => DM.atan2(z, x);
export function wrap(a: number) {
  while (a > PI) a -= 2 * PI;
  while (a < -PI) a += 2 * PI;
  return a;
}
/** A point forward and to the right of a root, in the field. */
export function toWorld(x: number, z: number, facing: number, f: number, r: number) {
  const c = DM.cos(facing),
    s = DM.sin(facing);
  return [x + f * c - r * s, z + f * s + r * c] as [number, number];
}
/** A field offset in a player's own frame: forward and right. */
export function toLocal(dx: number, dz: number, facing: number) {
  const c = DM.cos(facing),
    s = DM.sin(facing);
  return [dx * c + dz * s, -dx * s + dz * c] as [number, number];
}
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
   * Where the ball sat in his frame when his hands took it, and the move's cursor and loop cycle
   * then (cursor -1 when the move began with the ball): the ball eases from here to the move's
   * next keyframe, or to its anchor in a move without keyframes.
   */
  grab: { at: Local; cursor: number; cycle: number } | null;
  controlled: boolean;
  /** Speed the bodies he has met in this move knocked off its travel (body.ts collide): over
   *  the move's length it would put him that far off its path, and past the travel's slack the
   *  move no longer carries him. */
  knock: number;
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
  // The fields that carry fractions are laid down as doubles (-0 is a heap number) and only then
  // given their values: a field first stored as a small integer has to change kind the first time a
  // fraction lands in it, which throws away every compiled path through a mover and stalls the
  // opening snaps of a game. The values are set again right after so nothing reads a -0.
  const m: Mover = {
    ...build,
    id,
    slot,
    number,
    x: -0,
    z: -0,
    y: -0,
    vx: -0,
    vz: -0,
    vy: -0,
    facing: -0,
    move,
    since: tick,
    cursor: -0,
    rate: -0,
    instance: 0,
    blend: null,
    dir: 0,
    partner: -1,
    held: 0,
    origin: [x, z, facing],
    fired: [],
    cycle: 0,
    grab: null,
    controlled: false,
    knock: -0,
  };
  m.x = x;
  m.z = z;
  m.facing = facing;
  m.y = m.vx = m.vz = m.vy = m.cursor = m.knock = 0;
  m.rate = 1;
  return m;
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
  o: { dir?: -1 | 0 | 1; partner?: number; rate?: number; force?: boolean } = {},
) {
  const def = defs[move];
  if (m.move === move && def.kind === 'loop') {
    if (o.dir !== undefined) m.dir = def.sided ? o.dir : 0;
    if (o.partner !== undefined) m.partner = o.partner;
    return true;
  }
  if (!o.force && !free(m, defs)) return false;
  // a second move started on the same tick blends from the one the screen last showed
  m.blend =
    m.blend && m.blend.start === tick
      ? { ...m.blend, ticks: def.blendIn }
      : {
          from: m.move,
          cursor: m.cursor,
          dir: m.dir,
          instance: m.instance,
          vel: toLocal(m.vx, m.vz, m.facing),
          start: tick,
          ticks: def.blendIn,
        };
  m.move = move;
  m.since = tick;
  m.cursor = 0;
  m.rate = o.rate ?? legRate(def, m.top);
  m.instance++;
  m.dir = def.sided ? (o.dir ?? 1) : 0;
  m.partner = o.partner ?? -1;
  m.held = 0;
  m.origin = [m.x, m.z, m.facing];
  m.fired = [];
  m.cycle = 0;
  m.grab = null;
  m.knock = 0;
  return true;
}

/**
 * The rate a move plays at so its own travel is never quicker than the body's legs: no faster
 * than his top speed, and for a move his own legs drive (a carrier's cut) at each point of it no
 * faster than the speed he came into it with and what his legs add by then. A move made for a
 * quicker man plays slower on a slower one, and a cut made at a jog is a jog's cut (1 for a
 * move with no travel, or within him).
 */
export function legRate(def: MoveDef, top: number, speed = top, accel = Infinity) {
  if (def.root === 'stick') return 1;
  const p = def.root.path;
  let rate = 1;
  for (let i = 1; i < p.length; i++) {
    const v =
        len(p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]) /
        Math.max(TICK, (p[i][0] - p[i - 1][0]) * TICK),
      t = p[i][0] * TICK;
    if (v <= 0) continue;
    // played at rate r the stretch goes at v·r, reached t/r into the move: v·r ≤ speed + accel·t/r
    const legs =
      accel === Infinity
        ? Infinity
        : (speed + Math.sqrt(speed * speed + 4 * v * accel * t)) / (2 * v);
    rate = Math.min(rate, top / v, legs);
  }
  return rate;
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
 * arc that time in the air gives under gravity, so a longer jump is a higher one. Out of that
 * window a body still off the ground (a jump broken by contact) falls back down.
 */
function lift(m: Mover, def: MoveDef, gravity: number) {
  const up = def.markers?.leave,
    down = def.markers?.land;
  if (
    def.kind !== 'loop' &&
    up !== undefined &&
    down !== undefined &&
    m.cursor > up &&
    m.cursor < down
  ) {
    const k = springOf(m, gravity);
    m.y = liftAt(def, m.cursor, gravity, k);
    m.vy = k * gravity * (((down - up) * TICK) / 2 - (m.cursor - up) * TICK);
    return;
  }
  if (m.y > 0) {
    m.vy -= gravity * TICK;
    m.y = Math.max(0, m.y + m.vy * TICK);
    if (m.y === 0) m.vy = 0;
  } else m.vy = 0;
}
/**
 * How high this body jumps against the 0.75 m an average one does (body.ts): a move's air time is
 * the animation's, its height the body's. A mover without a body jumps the move's own height.
 */
export function springOf(m: Mover, gravity: number) {
  const v = (m as Mover & { spring?: number }).spring;
  return v === undefined ? 1 : (v * v * 9.81) / (1.5 * gravity * gravity);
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
 * while the button is down; a standing loop by one; a moving loop by speed over the speed its
 * cycle was made for), applies the move's own travel and lift, ends a finished blend, and returns
 * the markers crossed this tick.
 */
export function advance(
  m: Mover,
  defs: Record<string, MoveDef>,
  tick: number,
  gravity: number,
  holding = false,
  strideRate?: number,
): readonly Marker[] {
  const def = defs[m.move];
  if (m.blend && tick - m.blend.start >= m.blend.ticks) m.blend = null;
  if (m.since >= tick) {
    lift(m, def, gravity);
    return NO_MARKERS;
  }
  const before = m.cursor;
  if (def.kind === 'loop') {
    m.cursor += strideRate ?? (def.cycleSpeed ? speedOf(m) / def.cycleSpeed : 1);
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
    m.held < (def.holdMax ?? 0)
  )
    m.held++;
  else m.cursor = Math.min(def.ticks, m.cursor + m.rate);
  if (
    def.root !== 'stick' &&
    m.cursor !== before &&
    // knocked off his path past its slack, the move no longer carries him: his legs and the
    // bodies he met do
    m.knock * (def.ticks / Math.max(m.rate, 1e-6)) * TICK <= def.root.slack
  ) {
    const [f0, r0] = travelAt(def, before),
      [f1, r1] = travelAt(def, m.cursor),
      side = m.dir || 1,
      [dx, dz] = toWorld(0, 0, m.origin[2], f1 - f0, (r1 - r0) * side);
    m.x += dx;
    m.z += dz;
    m.vx = dx / TICK;
    m.vz = dz / TICK;
  }
  lift(m, def, gravity);
  let out: Marker[] | null = null;
  const phase = def.kind === 'loop' ? m.cursor - m.cycle * def.ticks : m.cursor,
    list = markersOf(def);
  for (let i = 0; i < list.length; i++) {
    const k = list[i][0];
    if (!m.fired.includes(k) && phase >= list[i][1]) {
      m.fired.push(k);
      (out ??= []).push(k);
    }
  }
  return out ?? NO_MARKERS;
}
/** What `advance` gives back when no marker fired: shared, never written to. */
const NO_MARKERS: readonly Marker[] = Object.freeze([]) as readonly Marker[];
const MARKER_LISTS = new WeakMap<MoveDef, [Marker, number][]>();
/** A move's markers in the order they are listed, worked out once a move. */
function markersOf(def: MoveDef) {
  let list = MARKER_LISTS.get(def);
  if (!list)
    MARKER_LISTS.set(def, (list = Object.entries(def.markers || {}) as [Marker, number][]));
  return list;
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
  /** Out of the backpedal into a run: the hips open first (a defensive back's turn and run). */
  turn?: string;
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
  const v = speedOf(m),
    [f, r] = toLocal(m.vx, m.vz, m.facing);
  let move = gait(m, defs, g.ladder, idle),
    dir: -1 | 0 | 1 = 0;
  if (v > g.min && f < -0.55 * v) move = g.back;
  else if (across && v > g.min && v < g.sideMax && Math.abs(r) > 0.7 * v) {
    move = g.side;
    dir = r > 0 ? 1 : -1;
  } else if (g.turn && m.move === g.back && move !== idle && f < 0.3 * v) {
    // still going away from where he faces, he opens his hips that way before he runs
    move = g.turn;
    dir = r > 0 ? 1 : -1;
  }
  start(m, defs, move, tick, { dir });
}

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

/**
 * Pushes overlapping bodies apart, the lighter one more, and takes out the speed into each other.
 * A man `around` picks out runs into the other and steps around him instead of stopping: the
 * speed he had into him goes off along the other's side, on the side of him his own path already
 * passes, so he slides by his shoulder and keeps going.
 */
export function separate(
  ms: Mover[],
  skip: (a: Mover, b: Mover) => boolean,
  around: (m: Mover) => boolean = () => false,
  onTouch?: (a: Mover, b: Mover) => void,
) {
  for (let i = 0; i < ms.length; i++)
    for (let j = i + 1; j < ms.length; j++) {
      const a = ms[i],
        b = ms[j];
      const dx = b.x - a.x,
        dz = b.z - a.z,
        d = len(dx, dz),
        min = a.radius + b.radius;
      if (d >= min || d < 1e-6 || skip(a, b)) continue;
      onTouch?.(a, b);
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
        // what each loses of his own speed into the other, before it is taken out
        const intoA = Math.min(-closing * wa, Math.max(0, a.vx * nx + a.vz * nz)),
          intoB = Math.min(-closing * wb, Math.max(0, -(b.vx * nx + b.vz * nz)));
        a.vx += nx * closing * wa;
        a.vz += nz * closing * wa;
        b.vx -= nx * closing * wb;
        b.vz -= nz * closing * wb;
        if (around(a)) stepAround(a, -nz, nx, intoA);
        if (around(b)) stepAround(b, nz, -nx, intoB);
      }
    }
}
/**
 * Men on the ground are in the way of the men on their feet: a man coming onto one can't run
 * through his body, so he is moved off it and his speed into it is turned along its side, the
 * way his path already leans (`stepAround`), as a man picks his way round a body lying in his
 * path. The man on the ground doesn't move for it. `lying` says who is down; `skip` the pairs the
 * play has together.
 */
export function overBodies(
  ms: Mover[],
  lying: (m: Mover) => boolean,
  skip: (up: Mover, down: Mover) => boolean,
) {
  for (const b of ms) {
    if (!lying(b)) continue;
    for (const a of ms) {
      if (a === b || lying(a)) continue;
      const dx = b.x - a.x,
        dz = b.z - a.z,
        d = len(dx, dz),
        min = a.radius + b.radius;
      if (d >= min || d < 1e-6 || skip(a, b)) continue;
      const nx = dx / d,
        nz = dz / d;
      a.x -= nx * (min - d);
      a.z -= nz * (min - d);
      const into = a.vx * nx + a.vz * nz;
      if (into <= 0) continue;
      a.vx -= nx * into;
      a.vz -= nz * into;
      stepAround(a, -nz, nx, into);
    }
  }
}
/** A man's lost speed into another turned off along the other's side (`tx`, `tz`, one way along
 *  it): the way his own path already leans, or that way when it runs dead at the man's middle.
 *  Turned, not added: his pace along it is his whole pace, the speed he had into the man and
 *  along him together, never more (two bodies either side of him can't spin him up). */
function stepAround(m: Mover, tx: number, tz: number, speed: number) {
  if (speed <= 0) return;
  const along = m.vx * tx + m.vz * tz,
    side = along < 0 ? -1 : 1,
    by = side * Math.sqrt(along * along + speed * speed) - along;
  m.vx += tx * by;
  m.vz += tz * by;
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
    /** The air it flies through (`airAt`, the one law of a ball in the air): none, a plain arc. */
    air?: Air;
    /**
     * A flight worked out to an end (the ground, the posts): its position on every tick after
     * `start` (x, y, z flattened), on the same law, worked out once at release.
     */
    path?: number[];
  } | null;
};

export function ball(x: number, y: number, z: number, state: string): Ball {
  // Laid down as doubles (-0) and then filled, like a mover's fields (see mover), with its landing
  // spot already in place so a throw never adds a field to it.
  const b: Ball = {
    x: -0,
    y: -0,
    z: -0,
    vx: -0,
    vy: -0,
    vz: -0,
    holder: -1,
    controller: -1,
    anchor: null,
    segment: 0,
    state,
    flight: null,
    landX: undefined,
    landZ: undefined,
  };
  b.x = x;
  b.y = y;
  b.z = z;
  b.vx = b.vy = b.vz = 0;
  return b;
}

/** An anchor's point in the field for a player, scaled by his height. */
export function anchorPoint(m: Mover, a: Local, avgHeight: number, dir: -1 | 0 | 1 = 0) {
  const k = m.height / avgHeight,
    [x, z] = toWorld(m.x, m.z, m.facing, a[0] * k, a[2] * k * (dir || 1));
  return [x, m.y + a[1] * k, z] as [number, number, number];
}
/** The ball's point in a player's own frame, at average size. */
export function localOf(m: Mover, b: Ball, avgHeight: number): Local {
  const k = m.height / avgHeight,
    [f, r] = toLocal(b.x - m.x, b.z - m.z, m.facing);
  return [f / k, (b.y - m.y) / k, r / k];
}

/** Gives a player the ball: a new segment, nobody's flight. */
function take(b: Ball, m: Mover, anchor: string, state: string) {
  b.holder = m.slot;
  b.controller = m.slot;
  b.anchor = anchor;
  b.segment++;
  b.state = state;
  b.flight = null;
  // (written over, not deleted: a deleted field throws the ball out of its shape, and every
  // piece of code compiled for it with it)
  b.landX = undefined;
  b.landZ = undefined;
}

/**
 * Hands take the ball where they meet it (a catch, a rebound, a recovery): it stays where it is
 * and the move's ball keyframes bring it in from there, so a secure never snaps it.
 */
export function attach(b: Ball, m: Mover, anchor: string, avgHeight: number, state = 'held') {
  take(b, m, anchor, state);
  m.grab = { at: localOf(m, b, avgHeight), cursor: m.cursor, cycle: m.cycle };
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
  m.grab = { at: anchors[anchor].at, cursor: m.cursor, cycle: m.cycle };
  [b.x, b.y, b.z] = anchorPoint(m, anchors[anchor].at, avgHeight);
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
 * next keyframe or the move's blend, as the pose does. Hands that take the ball after the move's
 * last keyframe bring it to that anchor over the move's blend. A move with no keyframes keeps the
 * ball at its anchor, and hands that take it during one bring it there over the blend too.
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
    // a loop's keyframe is where it keeps the ball every cycle (a man on the ground covers it)
    if (keys.length) b.anchor = keys[0][1];
    local = b.anchor ? anchors[b.anchor].at : localOf(m, b, avgHeight);
    // from where it sat as the move began, or where hands took it during the move, it comes in
    // to the anchor over the move's blend
    const grab = (m.grab ??= { at: localOf(m, b, avgHeight), cursor: m.cursor, cycle: m.cycle }),
      t = (m.cycle - grab.cycle) * def.ticks + m.cursor - Math.max(0, grab.cursor);
    if (t < def.blendIn) local = mix(grab.at, local, ease(t / Math.max(1, def.blendIn)));
  } else {
    const grab = (m.grab ??= { at: localOf(m, b, avgHeight), cursor: -1, cycle: m.cycle });
    const t = m.cursor,
      g = grab.cursor,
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
        const span = Math.min(def.blendIn, keys.length > 1 ? keys[1][0] : def.blendIn);
        if (t < span) local = mix(grab.at, local, ease(t / span));
      }
    }
  }
  const [x, y, z] = anchorPoint(m, local, avgHeight);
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
export function inReach(m: Mover, def: MoveDef, b: Ball, avgHeight: number) {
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
/**
 * Whether the ball passed through one of the move's live reach shapes on its way here from
 * `from` (where it was a tick ago): a ball and a body closing fast cross most of a hand's width
 * in a tick, so a check of where it is now alone can step over the hands.
 */
export function sweptReach(
  m: Mover,
  def: MoveDef,
  b: Ball,
  from: [number, number, number],
  avgHeight: number,
) {
  if (!def.reach?.length) return true;
  const k = m.height / avgHeight,
    ux = b.x - from[0],
    uy = b.y - from[1],
    uz = b.z - from[2],
    uu = ux * ux + uy * uy + uz * uz;
  for (const r of def.reach) {
    if (m.cursor < r.from || m.cursor > r.to) continue;
    const [x, y, z] = anchorPoint(m, r.at, avgHeight, m.dir),
      t =
        uu > 0
          ? clamp(((x - from[0]) * ux + (y - from[1]) * uy + (z - from[2]) * uz) / uu, 0, 1)
          : 1,
      dx = from[0] + ux * t - x,
      dy = from[1] + uy * t - y,
      dz = from[2] + uz * t - z;
    if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= r.radius * k) return true;
  }
  return false;
}
/** Where a player's root should be for his move's reach to be over a point on the floor: short
 *  of it by the reach's forward offset, on his way there. */
export function reachSpot(m: Mover, def: MoveDef, x: number, z: number, avgHeight: number) {
  const r = def.reach?.[0];
  if (!r) return [x, z] as [number, number];
  const d = len(x - m.x, z - m.z),
    f = r.at[0] * (m.height / avgHeight);
  if (d <= f) return [m.x, m.z] as [number, number];
  return [x - ((x - m.x) / d) * f, z - ((z - m.z) / d) * f] as [number, number];
}
/**
 * Whether a move started now would have the ball in its hands: the ball where it will be on the
 * move's secure tick, inside the reach he will have then if he stays where he is (his lift
 * included).
 */
export function readyFor(
  m: Mover,
  def: MoveDef,
  b: Ball,
  tick: number,
  avgHeight: number,
  gravity: number,
) {
  const secure = def.markers?.secure ?? 0,
    r = def.reach?.[0];
  if (!r) return true;
  const at = b.flight ? arcAt(b, Math.min(b.flight.arrive, tick + secure)) : [b.x, b.y, b.z],
    [x, y, z] = anchorPoint(m, r.at, avgHeight),
    k = m.height / avgHeight,
    dx = at[0] - x,
    dy = at[1] - (y - m.y + liftAt(def, secure, gravity, springOf(m, gravity))),
    dz = at[2] - z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) <= r.radius * k * 0.9;
}
/** The tick to start a catch so its secure marker lands as the ball arrives. */
export function catchTick(b: Ball, def: MoveDef, tick: number) {
  return Math.max(tick, (b.flight?.arrive ?? tick) - (def.markers?.secure ?? 0));
}

/**
 * Releases the ball from where it is to arrive at a point after `seconds` through this air
 * (`aim`, the one law of a ball in the air: none, a plain arc).
 */
export function launch(
  b: Ball,
  to: [number, number, number],
  seconds: number,
  tick: number,
  gravity: number,
  state: string,
  air: Air = STILL_AIR,
) {
  // (on the spot on the tick it arrives: its time a whole number of ticks)
  const n = Math.max(1, Math.round(seconds / TICK)),
    v = aim([b.x, b.y, b.z], to, n * TICK, gravity, air);
  b.flight = {
    from: [b.x, b.y, b.z],
    v,
    start: tick,
    arrive: tick + n,
    gravity,
    air,
  };
  b.holder = -1;
  b.anchor = null;
  b.segment++;
  b.state = state;
  b.landX = to[0];
  b.landZ = to[2];
  [b.vx, b.vy, b.vz] = v;
}
/**
 * Lets the ball go from where it is at this velocity through this air, on down to `floor`: it
 * arrives where the law brings it down there, on the tick nearest (`airDown`).
 */
export function toss(
  b: Ball,
  v: [number, number, number],
  floor: number,
  tick: number,
  gravity: number,
  state: string,
  air: Air = STILL_AIR,
) {
  // (where it is on the tick it arrives)
  const from: [number, number, number] = [b.x, b.y, b.z],
    n = Math.max(1, Math.round(airDown(v, Math.max(0, b.y - floor), air, gravity) / TICK)),
    [lx, , lz] = airAt(from, v, air, gravity, n * TICK);
  b.flight = {
    from,
    v: [v[0], v[1], v[2]],
    start: tick,
    arrive: tick + n,
    gravity,
    air,
  };
  b.holder = -1;
  b.anchor = null;
  b.segment++;
  b.state = state;
  b.landX = lx;
  b.landZ = lz;
  [b.vx, b.vy, b.vz] = v;
}
/** How long a ball let go at `v` through this air takes to come down `drop` below where it was
 *  let go, going down: in still air gravity's own (`downIn`); through the air its fall halved
 *  down to a hundredth of a tick past its top. */
export function airDown(v: readonly number[], drop: number, air: Air, gravity: number) {
  if (!air.drag) return downIn(v[1], drop, gravity);
  const c = wholeRate(v, air),
    y = (t: number) => v[1] * wholeGone(c, t) - gravity * wholeFall(c, t),
    top = airTop(v, air, gravity);
  let lo = top,
    hi = top + 1;
  // @code: out till it is under, then halved
  while (y(hi) > -drop) hi += hi - lo;
  while (hi - lo > TICK / 100) {
    const mid = (lo + hi) / 2;
    if (y(mid) > -drop) lo = mid;
    else hi = mid;
  }
  return hi;
}
/** How long a ball let go at `v` through this air takes to reach the top of its flight (none
 *  going down), closed form: vy ⁄ g, or ln(1 + c·vy ⁄ g) ⁄ c through the air. */
export function airTop(v: readonly number[], air: Air, gravity: number) {
  const vy = Math.max(0, v[1]);
  if (!air.drag) return vy / gravity;
  const c = wholeRate(v, air);
  return c > 0 ? DM.log1p((vy * c) / gravity) / c : vy / gravity;
}
/** How long a ball going up at `vy` takes to come down `drop` below where it is: gravity alone
 *  moves it up and down (`airAt`). */
export const downIn = (vy: number, drop: number, gravity: number) =>
  (vy + Math.sqrt(Math.max(0, vy * vy + 2 * gravity * drop))) / gravity;
/** Moves a ball in flight to where its law puts it on this tick. Exact from the launch, so a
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
  const t = (tick - f.start) * TICK,
    air = f.air ?? STILL_AIR;
  [b.x, b.y, b.z] = airAt(f.from, f.v, air, f.gravity, t);
  [b.vx, b.vy, b.vz] = airVelocity(f.v, air, f.gravity, t);
}
/** Where a ball in flight will be at a later tick. */
export function arcAt(b: Ball, tick: number): [number, number, number] {
  const f = b.flight!;
  if (f.path) return pathAt(f.path, tick - f.start);
  return airAt(f.from, f.v, f.air ?? STILL_AIR, f.gravity, (tick - f.start) * TICK);
}

// ---------------------------------------------------------------------------------------------
// A ball through the air: one law, the same for the ball flown and every read of it, a throw
// as much as a kick. Gravity brings it down, and the air drags on its whole flight through it,
// up and down as much as along: the drag on it is the push of its pace through the air (its
// velocity less the wind's) as it leaves, k·|u0|·u, so every part of its velocity through the
// air falls as e^(−c·t) with c = k·|u0|, the wind carries it w·t besides, and gravity pulls it
// toward its fall through the air, −g ⁄ c. Closed form both ways: where it is at any time, and
// the start that puts it on a spot at a time (`aim`).

export type Air = {
  /** Drag over mass on the ball through the air, per unit (ρ·Cd·A / 2m). */
  drag: number;
  /** The wind's velocity along the ground (unit/s, x and z). */
  wind: [number, number];
};
export const STILL_AIR: Air = { drag: 0, wind: [0, 0] };

/** The drag rate of a ball let go at `v` through this air: its drag times its pace through the
 *  air as it leaves, per second (`Air`). */
export function wholeRate(v: readonly number[], air: Air) {
  const ux = v[0] - air.wind[0],
    uz = v[2] - air.wind[1];
  return air.drag * Math.sqrt(ux * ux + v[1] * v[1] + uz * uz);
}
/** How far through the air a ball goes `t` seconds on at a unit pace as the drag rate `c` slows
 *  it, (1 − e^(−c·t)) ⁄ c; and how far short of gravity's own fall it comes, as a
 *  share of g, (e^(−c·t) − 1 + c·t) ⁄ c² (t²⁄2 in still air). */
const wholeGone = (c: number, t: number) => (c * t < 1e-9 ? t : -DM.expm1(-c * t) / c);
const wholeFall = (c: number, t: number) => {
  const x = c * t;
  return x < 1e-4 ? (t * t) / 2 - (c * t * t * t) / 6 : (DM.expm1(-x) + x) / (c * c);
};
/** Where a ball let go at `from` with velocity `v` is `t` seconds on through this air. */
export function airAt(
  from: readonly number[],
  v: readonly number[],
  air: Air,
  gravity: number,
  t: number,
): [number, number, number] {
  const c = wholeRate(v, air),
    e = wholeGone(c, t);
  return [
    from[0] + air.wind[0] * t + (v[0] - air.wind[0]) * e,
    from[1] + v[1] * e - gravity * wholeFall(c, t),
    from[2] + air.wind[1] * t + (v[2] - air.wind[1]) * e,
  ];
}
/** `airAt` written into `out` (a row the caller keeps: nothing new a call). */
export function airAtInto(
  out: number[],
  from: readonly number[],
  v: readonly number[],
  air: Air,
  gravity: number,
  t: number,
) {
  const c = wholeRate(v, air),
    e = wholeGone(c, t);
  out[0] = from[0] + air.wind[0] * t + (v[0] - air.wind[0]) * e;
  out[1] = from[1] + v[1] * e - gravity * wholeFall(c, t);
  out[2] = from[2] + air.wind[1] * t + (v[2] - air.wind[1]) * e;
  return out;
}
/** `airVelocity` written into `out` (a row the caller keeps: nothing new a call). */
export function airVelocityInto(
  out: number[],
  v: readonly number[],
  air: Air,
  gravity: number,
  t: number,
) {
  const c = wholeRate(v, air),
    f = DM.exp(-c * t);
  out[0] = air.wind[0] + (v[0] - air.wind[0]) * f;
  out[1] = v[1] * f - gravity * wholeGone(c, t);
  out[2] = air.wind[1] + (v[2] - air.wind[1]) * f;
  return out;
}
/** A ball's velocity `t` seconds after it was let go at `v` through this air (`airAt`). */
export function airVelocity(
  v: readonly number[],
  air: Air,
  gravity: number,
  t: number,
): [number, number, number] {
  const c = wholeRate(v, air),
    f = DM.exp(-c * t);
  return [
    air.wind[0] + (v[0] - air.wind[0]) * f,
    v[1] * f - gravity * wholeGone(c, t),
    air.wind[1] + (v[2] - air.wind[1]) * f,
  ];
}

/** What a surface does to the ball between ticks: returns true when the flight is over (the
 *  ball comes to rest or leaves play). */
export type Collider = (
  p: [number, number, number],
  v: [number, number, number],
  t: number,
) => boolean;

/**
 * The ball's position on every tick from now, from where it is and its velocity, through the air
 * (`airAt`), for at most `ticks` ticks or till `collide` says its flight is over.
 */
export function simulate(
  from: [number, number, number],
  v0: [number, number, number],
  gravity: number,
  air: Air,
  ticks: number,
  collide?: Collider,
) {
  const out = [from[0], from[1], from[2]];
  for (let i = 1; i <= ticks; i++) {
    const t = i * TICK,
      p = airAt(from, v0, air, gravity, t);
    out.push(p[0], p[1], p[2]);
    if (collide && collide(p, airVelocity(v0, air, gravity, t), t)) break;
  }
  return out;
}
/** A flight's position `k` ticks after it started (its last one after it ends). */
export function pathAt(path: number[], k: number): [number, number, number] {
  const n = path.length / 3 - 1,
    i = clamp(Math.round(k), 0, n) * 3;
  return [path[i], path[i + 1], path[i + 2]];
}
/**
 * The velocity that puts a ball from a point on another in `seconds` through this air, exactly
 * (`airAt` turned round): the wind's carry taken off the way, the rest through the air, with
 * gravity's fall short of its own put back up, over the share (1 − e^(−c·T)) ⁄ c the drag leaves
 * of each part of its start.
 */
export function aim(
  from: readonly number[],
  to: readonly number[],
  seconds: number,
  gravity: number,
  air: Air,
): [number, number, number] {
  return aimInto([0, 0, 0], from, to, seconds, gravity, air);
}
/** `aim` written into `out` (a row the caller keeps: nothing new a call). */
export function aimInto<T extends number[]>(
  out: T,
  from: readonly number[],
  to: readonly number[],
  seconds: number,
  gravity: number,
  air: Air,
): T {
  const T = Math.max(TICK, seconds),
    dx = to[0] - from[0] - air.wind[0] * T,
    dz = to[2] - from[2] - air.wind[1] * T,
    dy = to[1] - from[1];
  // every part of it through the air goes (1 − e^(−c·T)) ⁄ c a unit of its start, and the
  // rate c is its own start's pace through the air: from the still-air start, the rate that
  // agrees with its own answer, the rate each answer gives (`rateOf`) closed on by secant steps
  const ux = dx / T,
    uy = (dy + 0.5 * gravity * T * T) / T,
    uz = dz / T;
  let c0 = air.drag * Math.sqrt(ux * ux + uy * uy + uz * uz),
    h0 = rateOf(c0, dx, dy, dz, T, gravity, air) - c0,
    c = c0 + h0;
  // @code: till the rate settles
  for (let i = 0; i < 40 && Math.abs(c - c0) >= 1e-12; i++) {
    const h = rateOf(c, dx, dy, dz, T, gravity, air) - c,
      slope = (h - h0) / (c - c0);
    c0 = c;
    h0 = h;
    // (a step the secant can't take: the rate's own answer)
    const next = slope !== 0 && Number.isFinite(slope) ? c - h / slope : c + h;
    c = next >= 0 ? next : c + h;
  }
  const e = wholeGone(c, T);
  out[0] = air.wind[0] + dx / e;
  out[1] = (dy + gravity * wholeFall(c, T)) / e;
  out[2] = air.wind[1] + dz / e;
  return out;
}
/** The drag rate of the start that puts a ball through (dx, dy, dz) in `T` at drag rate `c`
 *  (`aimInto`). */
function rateOf(
  c: number,
  dx: number,
  dy: number,
  dz: number,
  T: number,
  gravity: number,
  air: Air,
) {
  const e = wholeGone(c, T),
    v1 = (dy + gravity * wholeFall(c, T)) / e,
    ux = dx / e,
    uz = dz / e;
  return air.drag * Math.sqrt(ux * ux + v1 * v1 + uz * uz);
}
/** The row `aimSpeed` works its aim out in (read through before the next ask). */
const aimRow: [number, number, number] = [0, 0, 0];
/** How fast a ball leaves to be on a spot in `seconds` through this air (`aim`). */
export function aimSpeed(
  from: readonly number[],
  to: readonly number[],
  seconds: number,
  gravity: number,
  air: Air,
) {
  const v = aimInto(aimRow, from, to, seconds, gravity, air);
  return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
}
/** The step the last `soonest` that stepped out found its answer in: where it started, and the
 *  two ends of the step (the same floating sums every stepping out from that start makes). */
const soonestAt = { from: -1, lo: -1, hi: -1 };
/** Steps the soonest arrival within an arm is looked for in, seconds, and the most it hangs. */
const SOONEST_STEP = 0.05,
  SOONEST_MOST = 8;
/**
 * The soonest a ball can be on a spot, from `seconds` on, leaving no faster than `top` through
 * this air (`aim`): the time it takes falls the longer it hangs, to the slowest throw that gets
 * there, then climbs; found stepping out from `seconds` then halved down to a hundredth of a
 * tick. Null when even the slowest that gets there is faster than `top` (out of reach).
 */
export function soonest(
  from: readonly number[],
  to: readonly number[],
  seconds: number,
  gravity: number,
  air: Air,
  top: number,
): number | null {
  let lo = Math.max(TICK, seconds),
    hi = -1;
  // the step the last ask found it in, from the same start: the speed a ball needs falls the
  // longer it hangs, to the slowest throw that gets there, then climbs, so a step where it is
  // falling from over his arm to within it is the first such step on the way out, the one the
  // stepping out would find (`soonestAt`: the asks a read makes in a row are of spots near one
  // another, and mostly land in the same step)
  const was = soonestAt;
  if (was.from === lo && was.lo > 0) {
    const a = aimSpeed(from, to, was.lo, gravity, air);
    if (a > top) {
      const b = aimSpeed(from, to, was.hi, gravity, air);
      if (b <= top && b < a) {
        lo = was.lo;
        hi = was.hi;
      }
    }
  }
  if (hi < 0) {
    let need = aimSpeed(from, to, lo, gravity, air);
    if (need <= top) return lo;
    for (let t = lo + SOONEST_STEP; t <= SOONEST_MOST; t += SOONEST_STEP) {
      const n = aimSpeed(from, to, t, gravity, air);
      if (n <= top) {
        hi = t;
        break;
      }
      // slower and slower to get there no more: out of his reach
      if (n >= need) return null;
      [lo, need] = [t, n];
    }
    if (hi < 0) return null;
    was.from = Math.max(TICK, seconds);
    was.lo = lo;
    was.hi = hi;
  }
  while (hi - lo > TICK / 100) {
    const mid = (lo + hi) / 2;
    if (aimSpeed(from, to, mid, gravity, air) <= top) hi = mid;
    else lo = mid;
  }
  return hi;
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
type Unstamped<L> = L extends unknown ? Omit<L, 'id' | 'tick'> : never;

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
