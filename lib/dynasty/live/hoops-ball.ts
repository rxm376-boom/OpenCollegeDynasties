// The basketball in the air and on the floor (run.ts flights through body-scale physics): its
// gravity arc, the rim, the glass and the hardwood. A shot is let go by the shooter with the error his touch,
// the contest, the range and his legs give him, and flies; the rim and the glass decide what it
// does from there, so a miss comes off long or short, banks, rolls around and out or falls short
// of everything, and the rebound comes off where the ball actually goes. Passes fly the same arc
// and bounce passes the same floor.
//
// Whether a shot goes in is what the ball does: the shooter's release error is drawn once from his
// own spread (hoops-odds.ts shotRelease) and the ball flies; nothing decides it but the flight. The
// chance everyone reads a shot by (`makeChance`) is the share of that spread whose flights go in.
import * as DM from '../det-math';
import { TICK } from './core';
import * as H from './hoops';
import * as S from './hoops-shots';
import * as K from './hoops-run';

export const BALL_R = 0.1195;
export const RIM_R = H.BASKET.rim;
const TUBE = H.BASKET.tube;
/** Rim center to the face of the glass, and the glass itself (hoops.ts BASKET). */
export const BOARD_GAP = H.BASKET.gap,
  BOARD_HALF = H.BASKET.glassHalf;
const BOARD_LOW = H.BASKET.glassLow,
  BOARD_HIGH = H.BASKET.glassHigh,
  /** How thick the glass is in its frame. */
  BOARD_T = H.BASKET.glassT;
/** How much speed a bounce keeps off the rim, the glass and the floor (into the surface), and
 *  the friction of each against the ball's push into it. */
const E_RIM = 0.6,
  E_BOARD = 0.72,
  SLIP_RIM = 0.25,
  SLIP_BOARD = 0.15;
export const E_FLOOR = 0.78,
  SLIP_FLOOR = 0.1;
/** Off padding (the basket's support, the benches), the scorer's table and the front wall of the
 *  stands: they give, and take most of the ball's speed into them. */
const E_PAD = 0.4,
  SLIP_PAD = 0.3;
/** Rolling on the hardwood slows the ball this much (m/s²). */
const ROLL = 0.5;

/** The backspin a shot rolls off the fingertips with (rad/s): about two turns a second. */
const SHOT_SPIN = 12.6;
/** A shot's spin as it leaves the hand: backspin about the level line across its way, what the
 *  rim and glass take it off with (`bounce`). */
function shotSpin(v: [number, number, number]): [number, number, number] {
  const l = K.len(v[0], v[2]);
  // (d × up, with d the way it goes along the floor)
  return l > 1e-6 ? [(-v[2] / l) * SHOT_SPIN, 0, (v[0] / l) * SHOT_SPIN] : [0, 0, 0];
}

/** What a flight did, in seconds from its start (-1 never). */
export type Marks = {
  rim: number;
  board: number;
  made: number;
  floor: number;
  /** Below the rim on the way down without touching anything near the basket. */
  short: number;
  /** Dead: off the back of the glass or anything holding the basket up behind it (out of
   *  bounds), or up through the ring from below (a violation). */
  dead: number;
  /** Out of bounds off something round the court: the scorer's table, a bench, the front wall of
   *  the stands or the crowd in them. */
  off: number;
};
const marks = (): Marks => ({
  rim: -1,
  board: -1,
  made: -1,
  floor: -1,
  short: -1,
  dead: -1,
  off: -1,
});

/** How far from a rim's center (m, along the court and across it) anything of its ring and glass
 *  is: the glass's edges, with the ball's radius. */
const NEAR_X = 1.7,
  NEAR_Z = 1.2;
/** Every basket's rim center on the floor (court coordinates). */
const HOOPS: [number, number][] = [
  [H.HOOP_X, 0],
  [-H.HOOP_X, 0],
];
/** What holds the basket up (hoops.ts BASKET), out from the rim's center along the court at the
 *  +x end: the back of the glass, where the arm out of it ends, and the end line. */
const B = H.BASKET,
  GLASS_BACK = B.gap + B.glassT,
  ARM_END = GLASS_BACK + B.armLen,
  END_LINE = H.COURT.w / 2 - H.HOOP_X,
  /** The stretch behind the glass that anything of the support is in, from the face of the glass
   *  to the back of its base, and the most it is across. */
  SUPPORT_FROM = B.gap,
  SUPPORT_TO = END_LINE + B.baseTo,
  SUPPORT_HALF = Math.max(B.glassHalf, B.baseHalf);

/** Whether a throw from `from` to `to` (along the floor) goes by either basket close enough that
 *  the glass or what holds it up could be in its way. */
export function nearGlass(from: readonly number[], to: readonly number[]) {
  for (let hi = 0; hi < HOOPS.length; hi++) {
    const rx = HOOPS[hi][0],
      rz = HOOPS[hi][1],
      sx = Math.sign(rx),
      gx = rx + sx * ((SUPPORT_FROM + SUPPORT_TO) / 2),
      dx = to[0] - from[0],
      dz = to[2] - from[2],
      l2 = dx * dx + dz * dz,
      k = l2 > 1e-9 ? K.clamp(((gx - from[0]) * dx + (rz - from[2]) * dz) / l2, 0, 1) : 0;
    if (
      K.len(from[0] + dx * k - gx, from[2] + dz * k - rz) <
      K.len((SUPPORT_TO - SUPPORT_FROM) / 2, SUPPORT_HALF) + BALL_R
    )
      return true;
  }
  return false;
}

/**
 * A ball against a solid box (x0..x1, y0..y1, z0..z1, court coordinates): pushed back out of it
 * and bounced off it by `e` and `slip` (`bounce`). Whether it touched it.
 */
function boxOff(
  p: [number, number, number],
  v: [number, number, number],
  w: [number, number, number],
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  e: number,
  slip: number,
) {
  const ex = p[0] - K.clamp(p[0], x0, x1),
    ey = p[1] - K.clamp(p[1], y0, y1),
    ez = p[2] - K.clamp(p[2], z0, z1),
    l = Math.sqrt(ex * ex + ey * ey + ez * ez);
  if (l >= BALL_R) return false;
  let ux = 0,
    uy = 0,
    uz = 0,
    out: number;
  if (l > 1e-9) {
    ux = ex / l;
    uy = ey / l;
    uz = ez / l;
    out = BALL_R - l;
  } else {
    // (its center inside: out through the nearest face)
    const f = [p[0] - x0, x1 - p[0], p[1] - y0, y1 - p[1], p[2] - z0, z1 - p[2]];
    let i = 0;
    for (let j = 1; j < 6; j++) if (f[j] < f[i]) i = j;
    const sign = i % 2 ? 1 : -1;
    if (i < 2) ux = sign;
    else if (i < 4) uy = sign;
    else uz = sign;
    out = f[i] + BALL_R;
  }
  p[0] += ux * out;
  p[1] += uy * out;
  p[2] += uz * out;
  const vn = v[0] * ux + v[1] * uy + v[2] * uz;
  if (vn < 0) bounce(v, ux, uy, uz, vn, e, slip, w);
  return true;
}
/** A ball against a round bar `r` thick from a to b: pushed back off it and bounced (`bounce`).
 *  Whether it touched it. */
function barOff(
  p: [number, number, number],
  v: [number, number, number],
  w: [number, number, number],
  a: readonly number[],
  b: readonly number[],
  r: number,
  e: number,
  slip: number,
) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2],
    k = K.clamp(
      ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) /
        (dx * dx + dy * dy + dz * dz),
      0,
      1,
    ),
    nx = p[0] - (a[0] + dx * k),
    ny = p[1] - (a[1] + dy * k),
    nz = p[2] - (a[2] + dz * k),
    l = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (l >= BALL_R + r || l < 1e-9) return false;
  const ux = nx / l,
    uy = ny / l,
    uz = nz / l,
    out = BALL_R + r - l;
  p[0] += ux * out;
  p[1] += uy * out;
  p[2] += uz * out;
  const vn = v[0] * ux + v[1] * uy + v[2] * uz;
  if (vn < 0) bounce(v, ux, uy, uz, vn, e, slip, w);
  return true;
}
/** Each end's boom, from its foot on the base up to the end of the arm out of the glass. */
const BOOMS = HOOPS.map(([rx]) => {
  const sx = Math.sign(rx);
  return [
    [sx * (H.COURT.w / 2 + B.boomFoot[0]), B.boomFoot[1], 0],
    [rx + sx * ARM_END, B.armY, 0],
  ] as const;
});
/**
 * The ball against what holds up the basket whose rim center is at `rx` (the arm out of the back
 * of the glass, the boom, the padded base): bounced off whatever of it it touches. Whether it
 * touched any of it: all of it is out of bounds.
 */
function support(
  p: [number, number, number],
  v: [number, number, number],
  w: [number, number, number],
  hi: number,
) {
  const rx = HOOPS[hi][0],
    sx = Math.sign(rx),
    back = (p[0] - rx) * sx;
  if (back < GLASS_BACK - BALL_R || Math.abs(p[2]) > SUPPORT_HALF + BALL_R) return false;
  const span = (a: number, b: number): [number, number] =>
    sx > 0 ? [rx + a, rx + b] : [rx - b, rx - a];
  const [ax0, ax1] = span(GLASS_BACK, ARM_END),
    [bx0, bx1] = span(END_LINE + B.baseFrom, END_LINE + B.baseTo);
  let hit = boxOff(
    p,
    v,
    w,
    ax0,
    ax1,
    B.armY - B.armHalf,
    B.armY + B.armHalf,
    -B.armHalf,
    B.armHalf,
    E_PAD,
    SLIP_PAD,
  );
  if (barOff(p, v, w, BOOMS[hi][0], BOOMS[hi][1], B.boomR, E_PAD, SLIP_PAD)) hit = true;
  if (boxOff(p, v, w, bx0, bx1, 0, B.baseHigh, -B.baseHalf, B.baseHalf, E_PAD, SLIP_PAD))
    hit = true;
  return hit;
}
/** Round the court (hoops.ts COURTSIDE): the sideline the scorer's table and benches are along,
 *  and how far in from the stands' wall all of them are out of the ball's reach. */
const CS = H.COURTSIDE,
  ST = CS.stands,
  SIDE_LINE = H.COURT.h / 2,
  NEAR_TABLE = Math.min(CS.table.out0, ...CS.benches.map((n) => n.out0)) - BALL_R,
  CLEAR_X = ST.hx + (ST.r - BALL_R) * Math.SQRT1_2,
  CLEAR_Z = ST.hz + (ST.r - BALL_R) * Math.SQRT1_2,
  WALL_TOP = ST.firstRow + ST.wall;
/** Out of bounds round the court: the ball against the scorer's table, the benches and the
 *  stands' front wall (bounced off them), or into the crowd (it stops there, caught). 0 nothing,
 *  1 off something, 2 in the crowd. */
function courtside(
  p: [number, number, number],
  v: [number, number, number],
  w: [number, number, number],
) {
  let hit = 0;
  if (-p[2] - SIDE_LINE > NEAR_TABLE) {
    const t = CS.table;
    if (
      boxOff(
        p,
        v,
        w,
        t.x0,
        t.x1,
        0,
        t.high,
        -(SIDE_LINE + t.out1),
        -(SIDE_LINE + t.out0),
        E_PAD,
        SLIP_PAD,
      )
    )
      hit = 1;
    for (const n of CS.benches)
      if (
        boxOff(
          p,
          v,
          w,
          n.x0,
          n.x1,
          0,
          n.high,
          -(SIDE_LINE + n.out1),
          -(SIDE_LINE + n.out0),
          E_PAD,
          SLIP_PAD,
        )
      )
        hit = 1;
  }
  const ax = Math.abs(p[0]),
    az = Math.abs(p[2]);
  if (ax < CLEAR_X && az < CLEAR_Z) return hit;
  // how far out past the wall's face it is (`d`), and the way out (nx, nz)
  const qx = ax - ST.hx,
    qz = az - ST.hz;
  let d: number, nx: number, nz: number;
  if (qx > 0 && qz > 0) {
    const l = K.len(qx, qz);
    d = l - ST.r;
    nx = (Math.sign(p[0]) * qx) / l;
    nz = (Math.sign(p[2]) * qz) / l;
  } else if (qx > qz) {
    d = qx - ST.r;
    nx = Math.sign(p[0]);
    nz = 0;
  } else {
    d = qz - ST.r;
    nx = 0;
    nz = Math.sign(p[2]);
  }
  // over the wall: the seated crowd, row on row up from it, has it
  if (
    d > 0 &&
    p[1] - BALL_R < Math.max(WALL_TOP, ST.firstRow + (ST.rowRise * d) / ST.rowDepth + ST.fan)
  ) {
    v[0] = v[1] = v[2] = 0;
    w[0] = w[1] = w[2] = 0;
    return 2;
  }
  // the wall's face
  if (d > -BALL_R && d <= 0 && p[1] < WALL_TOP) {
    p[0] -= nx * (d + BALL_R);
    p[2] -= nz * (d + BALL_R);
    const vn = -(v[0] * nx + v[2] * nz);
    if (vn < 0) bounce(v, -nx, 0, -nz, vn, E_PAD, SLIP_PAD, w);
    return 1;
  }
  return hit;
}

/**
 * The surfaces: both rims and both backboards and what holds them up, the floor (bounces, then a
 * roll that slows to a stop), and round the court the scorer's table, the benches, the stands'
 * wall and the crowd (hoops.ts COURTSIDE). Records into `m` what the ball touched and when; a flight ends when the ball comes to
 * rest.
 */
export function surfaces(m: Marks, w: [number, number, number]): K.Collider {
  let down = false,
    // (in the cylinder over the ring: a ball can only go in from above it)
    over = false;
  return (p, v, t) => {
    for (let hi = 0; hi < HOOPS.length; hi++) {
      const rx = HOOPS[hi][0],
        rz = HOOPS[hi][1];
      const dx = p[0] - rx,
        dz = p[2] - rz;
      // what holds it up behind the glass: off any of it is out of bounds
      if (support(p, v, w, hi) && m.dead < 0) m.dead = t;
      // nothing of its ring, net or glass reaches this far
      if (Math.abs(dx) > NEAR_X || Math.abs(dz) > NEAR_Z) continue;
      const sx = Math.sign(rx),
        d = K.len(dx, dz);
      // through the ring: in from over it, and all of the ball down past the iron inside it, where
      // nothing of the ring can turn it back out (one that dips in and spins out never gets there)
      if (p[1] > H.RIM_HEIGHT && d < RIM_R) over = true;
      if (
        m.made < 0 &&
        over &&
        m.dead < 0 &&
        v[1] < 0 &&
        p[1] < H.RIM_HEIGHT - BALL_R - TUBE &&
        d < RIM_R
      )
        m.made = t;
      // up through the ring from below
      if (
        m.dead < 0 &&
        v[1] > 0 &&
        p[1] >= H.RIM_HEIGHT &&
        p[1] - v[1] * (TICK / 4) < H.RIM_HEIGHT &&
        d < RIM_R
      )
        m.dead = t;
      // a made ball drops through the net (inside it, under the ring): it takes most of the speed
      if (m.made >= 0 && t - m.made < 0.12 && p[1] < H.RIM_HEIGHT && p[1] > H.RIM_HEIGHT - 0.45) {
        v[0] *= 0.8;
        v[2] *= 0.8;
        v[1] = Math.max(v[1] * 0.9, -2.5);
      }
      // the rim: the nearest point of the ring
      if (
        Math.abs(p[1] - H.RIM_HEIGHT) < BALL_R + TUBE + 0.05 &&
        Math.abs(d - RIM_R) < BALL_R + TUBE + 0.05
      ) {
        const cx = d > 1e-6 ? rx + (dx / d) * RIM_R : rx + RIM_R,
          cz = d > 1e-6 ? rz + (dz / d) * RIM_R : rz,
          nx = p[0] - cx,
          ny = p[1] - H.RIM_HEIGHT,
          nz = p[2] - cz,
          l = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (l < BALL_R + TUBE && l > 1e-9) {
          const ux = nx / l,
            uy = ny / l,
            uz = nz / l,
            vn = v[0] * ux + v[1] * uy + v[2] * uz;
          p[0] += ux * (BALL_R + TUBE - l);
          p[1] += uy * (BALL_R + TUBE - l);
          p[2] += uz * (BALL_R + TUBE - l);
          if (vn < 0) bounce(v, ux, uy, uz, vn, E_RIM, SLIP_RIM, w);
          if (m.rim < 0) m.rim = t;
        }
      }
      // the backboard, a slab: its face and its edges are in play and the ball comes off them;
      // the back of it, and the arm holding it up behind it, are out of bounds (`dead`)
      const face = rx + sx * BOARD_GAP,
        rear = face + sx * BOARD_T,
        cx = K.clamp(p[0], Math.min(face, rear), Math.max(face, rear)),
        cy = K.clamp(p[1], BOARD_LOW, BOARD_HIGH),
        cz = K.clamp(p[2], rz - BOARD_HALF, rz + BOARD_HALF),
        ex = p[0] - cx,
        ey = p[1] - cy,
        ez = p[2] - cz,
        l = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (l < BALL_R) {
        // the center inside the glass (a tick's travel past its face): out the side it came in
        const inside = l < 1e-9,
          ux = inside ? (v[0] * sx > 0 ? -sx : sx) : ex / l,
          uy = inside ? 0 : ey / l,
          uz = inside ? 0 : ez / l,
          out = inside
            ? BALL_R + (ux * sx < 0 ? (p[0] - face) * sx : (rear - p[0]) * sx)
            : BALL_R - l;
        p[0] += ux * out;
        p[1] += uy * out;
        p[2] += uz * out;
        const vn = v[0] * ux + v[1] * uy + v[2] * uz;
        if (vn < 0) bounce(v, ux, uy, uz, vn, E_BOARD, SLIP_BOARD, w);
        if (ux * sx > 0.7) {
          if (m.dead < 0) m.dead = t;
        } else if (m.board < 0) m.board = t;
      }
    }
    // round the court: the scorer's table, the benches, the stands
    const off = courtside(p, v, w);
    if (off && m.off < 0) m.off = t;
    if (off === 2) return true;
    if (v[1] < 0) down = true;
    if (
      m.short < 0 &&
      down &&
      m.rim < 0 &&
      m.board < 0 &&
      m.dead < 0 &&
      m.made < 0 &&
      p[1] < H.RIM_HEIGHT - 0.3
    )
      m.short = t;
    // the floor
    if (p[1] < BALL_R) {
      p[1] = BALL_R;
      if (m.floor < 0) m.floor = t;
      if (v[1] < -0.6) bounce(v, 0, 1, 0, v[1], E_FLOOR, SLIP_FLOOR, w);
      else {
        v[1] = 0;
        const s = K.len(v[0], v[2]),
          slow = ROLL * (TICK / 4);
        if (s <= slow) {
          v[0] = v[2] = 0;
          return true;
        }
        v[0] -= (v[0] / s) * slow;
        v[2] -= (v[2] / s) * slow;
        // (rolling: turning with its speed along the floor)
        w[0] = v[2] / BALL_R;
        w[1] = 0;
        w[2] = -v[0] / BALL_R;
      }
    }
    return false;
  };
}
/**
 * Whether a ball at `p` is on the basket (Rule 9-15.2): on the ring or anywhere in the cylinder
 * above it, at the basket whose rim center is `rim`. A hand of either team on it there is basket
 * interference.
 */
export function onBasket(p: readonly number[], rim: [number, number]) {
  const [rx, rz] = rim;
  return p[1] > H.RIM_HEIGHT - BALL_R && K.len(p[0] - rx, p[2] - rz) < RIM_R + BALL_R + TUBE;
}
/**
 * Whether a try at `p` going `v` is nobody's to touch outside the cylinder (Rule
 * 9-15.3, goaltending): on its way down with all of it above the ring, or once it has been off
 * the glass (`glass`) with any of it above the ring, on a line that gets to the ring (straight
 * in, or off the glass). Nobody of either team touches it there (Rule 9-16: by the team that
 * shot, no basket).
 */
export function goaltendable(
  p: readonly number[],
  v: readonly number[],
  rim: [number, number],
  glass = false,
) {
  const [rx, rz] = rim;
  if (glass ? p[1] + BALL_R <= H.RIM_HEIGHT : v[1] >= 0 || p[1] - BALL_R <= H.RIM_HEIGHT)
    return false;
  // where it comes down to the ring's height, off the face of the glass if it gets there first
  const t =
      (v[1] + Math.sqrt(Math.max(0, v[1] * v[1] + 2 * H.GRAVITY * (p[1] - H.RIM_HEIGHT)))) /
      H.GRAVITY,
    sx = Math.sign(rx) || 1,
    glassAt = rx + sx * (BOARD_GAP - BALL_R);
  let x = p[0] + v[0] * t;
  const z = p[2] + v[2] * t;
  if ((x - glassAt) * sx > 0 && Math.abs(z - rz) < BOARD_HALF) x = 2 * glassAt - x;
  return K.len(x - rx, z - rz) < RIM_R + BALL_R + TUBE;
}
/** Whether the basket has a try: on it (`onBasket`) or where the defense may not touch it
 *  (`goaltendable`). Nobody plays a ball there. */
export function basketHas(
  p: readonly number[],
  v: readonly number[],
  rim: [number, number],
  glass = false,
) {
  return onBasket(p, rim) || goaltendable(p, v, rim, glass);
}
/**
 * A bounce off a surface with normal u: the speed into it comes back by `e`, and friction at the
 * point of contact works against the ball's surface sliding over it (its speed along the surface
 * and its spin there), in proportion to how hard the ball hit (Coulomb: `slip` is the friction
 * against the push), never past the point where it rolls: what it takes off the ball's speed it
 * puts into its spin, a hollow ball's (I = ⅔·m·r²). Backspin into the iron takes speed off, and a
 * ball off the glass comes off with the spin the glass gives it. A ball resting on a curved
 * surface keeps sliding off it, so nothing balances on the iron.
 */
function bounce(
  v: [number, number, number],
  ux: number,
  uy: number,
  uz: number,
  vn: number,
  e: number,
  slip: number,
  w: [number, number, number],
) {
  // the ball's surface at the contact, r = -R·u from its center: v + ω × r, less what goes into
  // the surface
  const rx = -BALL_R * ux,
    ry = -BALL_R * uy,
    rz = -BALL_R * uz,
    cx = v[0] + w[1] * rz - w[2] * ry,
    cy = v[1] + w[2] * rx - w[0] * rz,
    cz = v[2] + w[0] * ry - w[1] * rx,
    cn = cx * ux + cy * uy + cz * uz,
    sx = cx - cn * ux,
    sy = cy - cn * uy,
    sz = cz - cn * uz,
    sl = Math.sqrt(sx * sx + sy * sy + sz * sz),
    // (the impulse per kilogram along it: two fifths of the slide stops it sliding, a hollow
    // ball's share, no more than the friction gets)
    j = sl > 1e-9 ? Math.min(0.4 * sl, slip * (1 + e) * -vn) / sl : 0,
    jx = -sx * j,
    jy = -sy * j,
    jz = -sz * j;
  v[0] += jx - (1 + e) * vn * ux;
  v[1] += jy - (1 + e) * vn * uy;
  v[2] += jz - (1 + e) * vn * uz;
  // Δω = (r × J) / I
  const k = 1.5 / (BALL_R * BALL_R);
  w[0] += k * (ry * jz - rz * jy);
  w[1] += k * (rz * jx - rx * jz);
  w[2] += k * (rx * jy - ry * jx);
}

/** How fast a man's feet turn over, in steps a second: a person's step rate rises about in line
 *  with how fast he runs, from near two a second at a walk to past four in a sprint. */
const STEP_RATE = 1.35,
  STEP_PER = 0.35;
/** A dribble pushed down at `down` m/s from `h` metres above where the ball touches the floor:
 *  the seconds to the floor, the speed it comes back up at off the hardwood, and the seconds
 *  back up to the hand (Infinity when it never gets there). */
function bounceOf(h: number, down: number) {
  const v1 = Math.sqrt(down * down + 2 * H.GRAVITY * h),
    t1 = (v1 - down) / H.GRAVITY,
    u = E_FLOOR * v1,
    disc = u * u - 2 * H.GRAVITY * h;
  return { t1, u, t2: disc >= 0 ? (u - Math.sqrt(disc)) / H.GRAVITY : Infinity };
}
/**
 * The dribble of a man going `speed` m/s with his hand `h` metres over where the ball touches
 * the floor: one bounce to every two of his steps (`STEP_RATE`), or pounded (`pound`, the
 * protecting dribble) one in `POUND` seconds whatever his feet do, pushed down as hard as it
 * takes to come back up into his hand by then, and never softer than the softest push that comes
 * back up at all (the hardwood keeps only so much of it). Its ticks from push to hand, the push
 * (m/s) and the tick it hits the floor.
 */
export function dribbleOf(h: number, speed: number, pound = false) {
  // (solved once for each height to the millimetre and speed to the centimetre a second, and
  // kept: what it comes to never depends on what was asked before)
  const hq = Math.round(h * 1000),
    vq = Math.round(Math.max(0, speed) * 100),
    key = (hq * 1e5 + vq) * 2 + (pound ? 1 : 0),
    had = DRIBBLES.get(key);
  if (had) return had;
  if (DRIBBLES.size >= DRIBBLES_KEPT) DRIBBLES.clear();
  const d = solveDribble(hq / 1000, vq / 100, pound);
  DRIBBLES.set(key, d);
  return d;
}
/** Dribbles solved (`dribbleOf`), and how many are kept before starting over. */
const DRIBBLES = new Map<number, { period: number; down: number; floor: number }>(),
  DRIBBLES_KEPT = 16384;
/** How long a pounded dribble takes from his hand to the floor and back (s): a man keeping it
 *  low with a man on him beats it into the floor hard, about four times a second, so it is out
 *  of his hand as little as he can make it. */
const POUND = 0.25;
function solveDribble(h: number, speed: number, pound = false) {
  const want = pound ? POUND : 2 / (STEP_RATE + STEP_PER * Math.max(0, speed)),
    span = (d: number) => {
      const b = bounceOf(h, d);
      return b.t1 + b.t2;
    };
  let lo = Math.sqrt(2 * H.GRAVITY * h * (1 / (E_FLOOR * E_FLOOR) - 1)) + 1e-6,
    hi = lo;
  if (span(lo) > want) {
    hi = 40;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (span(m) > want) lo = m;
      else hi = m;
    }
  }
  const b = bounceOf(h, hi);
  return { period: Math.max(2, Math.round((b.t1 + b.t2) / TICK)), down: hi, floor: b.t1 / TICK };
}
/** How high over where it touches the floor a dribble pushed at `down` from `h` is, `t` seconds
 *  after the push. */
export function dribbleAt(h: number, down: number, t: number) {
  const b = bounceOf(h, down);
  if (t <= b.t1) return Math.max(0, h - down * t - 0.5 * H.GRAVITY * t * t);
  const u = t - b.t1;
  return Math.min(h, Math.max(0, b.u * u - 0.5 * H.GRAVITY * u * u));
}

type DribblePath = NonNullable<H.HoopsPlayerFrame['dribble']> & {
  fx: number;
  fz: number;
  x: number;
  z: number;
  down: number;
};

/** A bounce's position from either the simulated ball or a defender reading its reach. */
export function dribblePoint(d: DribblePath, top: number, t: number): [number, number, number] {
  const k = K.clamp(t / d.period, 0, 1);
  if (!d.transfer)
    return [
      d.fx + (d.x - d.fx) * k,
      BALL_R + dribbleAt(top - BALL_R, d.down, t * TICK),
      d.fz + (d.z - d.fz) * k,
    ];
  const { fromY, floorX, floorZ } = d.transfer;
  const hit = d.floor / d.period;
  const u = k <= hit ? k / hit : (k - hit) / (1 - hit);
  // One arc across the floor point. A hard corner there makes the ball appear to
  // stop moving sideways at impact and then kick out towards the receiving hand.
  const weight = (k * (1 - k)) / (hit * (1 - hit));
  const curve = (a: number, floor: number, b: number) =>
    a + (b - a) * k + (floor - (a + (b - a) * hit)) * weight;
  return [
    curve(d.fx, floorX, d.x),
    k <= hit
      ? fromY + (BALL_R - fromY) * u * (0.35 + 0.65 * u)
      : BALL_R + (top - BALL_R) * u * (2 - u),
    curve(d.fz, floorZ, d.z),
  ];
}

/**
 * Every forecast cache's key: what the forecast reads packed into one number, each input by its
 * exact bits (two 32-bit hashes of them, 53 bits kept), never a string built at each lookup.
 * Names (moves, teams, kinds) go in by a number of their own (`nameId`).
 */
const KEY_BITS = new Float64Array(1),
  KEY_WORDS = new Uint32Array(KEY_BITS.buffer),
  NAME_IDS = new Map<string, number>();
export function nameId(name: string) {
  let id = NAME_IDS.get(name);
  if (id === undefined) NAME_IDS.set(name, (id = NAME_IDS.size + 1));
  return id;
}
const mix32 = (h: number) => {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
// (the two running hashes of a key as its numbers go in, `keyOf`)
let KEY_A = 0,
  KEY_B = 0;
function keyIn(n: number) {
  KEY_BITS[0] = n;
  let a = KEY_A,
    b = KEY_B;
  for (let j = 0; j < 2; j++) {
    const w = KEY_WORDS[j];
    a = Math.imul(a ^ w, 0xcc9e2d51);
    a = (a << 15) | (a >>> 17);
    b = Math.imul(b ^ w, 0x1b873593);
    b = (((b << 13) | (b >>> 19)) + a) | 0;
    a = (a + Math.imul(b, 5) + 0xe6546b64) | 0;
  }
  KEY_A = a;
  KEY_B = b;
}
/** `keyOf` of a list of numbers, any number of them. */
export function keyList(ns: readonly number[]) {
  KEY_A = 0x9e3779b9 | 0;
  KEY_B = 0x85ebca6b | 0;
  for (let i = 0; i < ns.length; i++) keyIn(ns[i]);
  const a = KEY_A;
  return mix32(a ^ ns.length) * 2097152 + (mix32(KEY_B ^ a) >>> 11);
}
/** (up to 18 numbers, taken as they are passed: no array made for them at each lookup; their
 *  values are all in hand before the first goes in, so a key worked out inside one of them is
 *  done by then) */
export function keyOf(
  n0: number,
  n1?: number,
  n2?: number,
  n3?: number,
  n4?: number,
  n5?: number,
  n6?: number,
  n7?: number,
  n8?: number,
  n9?: number,
  n10?: number,
  n11?: number,
  n12?: number,
  n13?: number,
  n14?: number,
  n15?: number,
  n16?: number,
  n17?: number,
) {
  const count = arguments.length;
  if (count > 18) throw Error('A key of more than 18 numbers.');
  KEY_A = 0x9e3779b9 | 0;
  KEY_B = 0x85ebca6b | 0;
  keyIn(n0);
  if (count > 1) keyIn(n1!);
  if (count > 2) keyIn(n2!);
  if (count > 3) keyIn(n3!);
  if (count > 4) keyIn(n4!);
  if (count > 5) keyIn(n5!);
  if (count > 6) keyIn(n6!);
  if (count > 7) keyIn(n7!);
  if (count > 8) keyIn(n8!);
  if (count > 9) keyIn(n9!);
  if (count > 10) keyIn(n10!);
  if (count > 11) keyIn(n11!);
  if (count > 12) keyIn(n12!);
  if (count > 13) keyIn(n13!);
  if (count > 14) keyIn(n14!);
  if (count > 15) keyIn(n15!);
  if (count > 16) keyIn(n16!);
  if (count > 17) keyIn(n17!);
  const a = KEY_A;
  return mix32(a ^ count) * 2097152 + (mix32(KEY_B ^ a) >>> 11);
}
/** The longest any flight is worked out for: a ball still rolling after this sits where it is. */
export const LONGEST = 420;

/** A flight from a point with a velocity and a spin (none: a ball knocked loose, a pass), off
 *  every surface, and what it touched. */
export function fly(
  from: [number, number, number],
  v: [number, number, number],
  ticks = LONGEST,
  spin: [number, number, number] = [0, 0, 0],
  into?: number[],
) {
  const m = marks(),
    w: [number, number, number] = [spin[0], spin[1], spin[2]];
  return {
    path: K.simulate(from, v, H.GRAVITY, ticks, surfaces(m, w), true, into),
    m,
  };
}

/** `fly` to be flown in stretches (hoops-run.ts flyOn): a loose ball (no spin), its path so far
 *  its first point. */
export function flying(from: [number, number, number], v: [number, number, number]) {
  const m = marks(),
    w: [number, number, number] = [0, 0, 0];
  return {
    f: K.flying(from, v, H.GRAVITY, surfaces(m, w)),
    path: [from[0], from[1], from[2]],
    m,
  };
}

/** A standard normal from the stretch's luck. */
export function gauss(l: K.Luck) {
  const a = Math.max(1e-9, K.roll(l)),
    b = K.roll(l);
  return Math.sqrt(-2 * DM.log(a)) * DM.cos(2 * K.PI * b);
}

/**
 * The velocity that carries the ball from a release to a point at a launch angle (degrees above
 * level), on its arc.
 */
export function throwAt(
  from: [number, number, number],
  to: [number, number, number],
  angle: number,
): [number, number, number] {
  const dx = to[0] - from[0],
    dz = to[2] - from[2],
    d = K.len(dx, dz),
    h = to[1] - from[1];
  return K.aim(from, to, arcTime(d, h, angle), H.GRAVITY);
}
/**
 * The velocity a shot `d` m from the rim, `h` m under it, goes up with on an arc of `arc`
 * degrees, as it is thrown in play (`throwAt`): along the floor toward the rim and up. Given:
 * the time the arc takes there (`arcTime`), even along the floor, up what gravity takes back.
 */
export function shotVel(d: number, h: number, arc: number): [number, number] {
  const T = Math.max(TICK, arcTime(d, h, arc));
  return [d / T, (h + 0.5 * H.GRAVITY * T * T) / T];
}
/**
 * How far a shot's reach moves for each share of speed it is let go off by (m, v·dx/dv), given:
 * the shot thrown `k` times as hard comes back down through the rim's height at
 * x(k) = vh·k·(vy·k + √(vy²k² − 2gh))/g, so dx/dk at k = 1 is
 * vh/g · (2vy + S + vy²/S), S = √(vy² − 2gh). A shot that never comes back down that high on its
 * way (S² ≤ 0) moves its reach as its run along the floor to its top does.
 */
export function shotReach(d: number, h: number, arc: number) {
  const [vh, vy] = shotVel(d, h, arc),
    g = H.GRAVITY,
    S2 = vy * vy - 2 * g * h;
  if (S2 <= 1e-9) return (2 * vh * vy) / g;
  const S = Math.sqrt(S2);
  return (vh / g) * (2 * vy + S + (vy * vy) / S);
}
/** Seconds a ball thrown up at `angle` degrees takes to go `d` metres and rise `h`: T² =
 *  2(d·tanθ − h)/g. */
export function arcTime(d: number, h: number, angle: number) {
  const tan = DM.sin((angle * K.PI) / 180) / DM.cos((angle * K.PI) / 180);
  return Math.sqrt(Math.max(0.0064, (2 * (d * tan - h)) / H.GRAVITY));
}

export type ShotPlan = {
  path: number[];
  m: Marks;
  /** Ticks from release to the first touch of iron or glass, to the make, and to the ball coming
   *  down short of everything (-1 when it doesn't). */
  rimAt: number;
  /** Ticks from release to its first touch of the ring itself (-1 when it never touches it). */
  ringAt: number;
  madeAt: number;
  shortAt: number;
};

/** How a shot is let go: the arc it is put up on, whether it goes off the glass, and the spread
 *  of his release error carried to the rim (hoops-odds.ts shotRelease: his touch, the range, his
 *  legs, his body's speed, a hand in his face). */
export type Release = {
  /** Launch angle, degrees (`arcOf`), and how far it is lofted over the flattest (`DUNK` thrown
   *  down): the form the tables read it in. */
  arc: number;
  loft: number;
  /** Off the glass (a layup from the side, a bank shot). */
  bank: boolean;
  /** One standard deviation of where his release sends it at the rim, in metres long-and-short
   *  and side to side. */
  long: number;
  wide: number;
  /** How far short of where he meant it his timing leaves it (metres; a person's meter). */
  short: number;
};

/** Where a shot let go from `from` is thrown to, `el` metres long and `ew` metres to the side of
 *  the middle of the ring at `rim`: the ring itself, or for a bank the spot on the glass that a
 *  bounce sends back to that point (seen from above, the line to its mirror image behind the
 *  glass), a hand above the rim. */
function aimPoint(
  from: [number, number, number],
  rim: [number, number],
  el: number,
  ew: number,
  glass: boolean,
): [number, number, number] {
  const [rx, rz] = rim,
    sx = Math.sign(rx) || 1,
    dx = rx - from[0],
    dz = rz - from[2],
    d = K.len(dx, dz) || 1,
    ux = dx / d,
    uz = dz / d;
  let tx = rx + ux * el - uz * ew,
    tz = rz + uz * el + ux * ew,
    ty = H.RIM_HEIGHT + 0.02;
  if (glass) {
    const bx = rx + sx * (BOARD_GAP - BALL_R),
      gap = (bx - from[0]) * sx,
      k = gap / (gap + BOARD_GAP);
    tz = from[2] + (tz - from[2]) * k;
    tx = bx;
    ty = H.RIM_HEIGHT + 0.3;
  }
  return [tx, ty, tz];
}

/** The velocities that throw a shot `el`/`ew` off the middle of the ring (`aimPoint`), on its
 *  gravity arc at its loft (`throwAt`). */
function aimer(
  from: [number, number, number],
  rim: [number, number],
  rel: { arc: number; bank: boolean },
) {
  return (el: number, ew: number) => throwAt(from, aimPoint(from, rim, el, ew, rel.bank), rel.arc);
}
/** A shot thrown with velocity `v` plus `push` (a fingertip on it on its way). */
function flightOf(
  from: [number, number, number],
  v: [number, number, number],
  push: [number, number, number] | null,
): ShotPlan {
  return flyShot(from, push ? [v[0] + push[0], v[1] + push[1], v[2] + push[2]] : v);
}
/** A shot flying from a point with a velocity, and when it touches what (`ShotPlan`). */
export function flyShot(
  from: [number, number, number],
  v: [number, number, number],
  ticks = LONGEST,
): ShotPlan {
  const { path, m } = fly(from, v, ticks, shotSpin(v)),
    at = (t: number) => (t < 0 ? -1 : Math.max(1, Math.round(t / TICK))),
    first = Math.min(...[m.rim, m.board].filter((x) => x >= 0), Infinity);
  return {
    path,
    m,
    rimAt: first === Infinity ? -1 : at(first),
    ringAt: at(m.rim),
    madeAt: at(m.made),
    shortAt: at(m.short),
  };
}

/**
 * A shot's flight: he puts it at the middle of the throws that go in from there (`aimOf`: a
 * shooter knows where his shot drops), his release error drawn once from his spread (`rel`), and
 * the ball flown through the air and off the iron and the glass. Whether it goes in is what the
 * ball does. `push` is a fingertip that got to it on its way out of his hand.
 */
export function shotFlight(
  l: K.Luck,
  from: [number, number, number],
  rim: [number, number],
  rel: Release,
  push: [number, number, number] | null = null,
): ShotPlan {
  const [el, ew] = aimOf(from, rim, rel),
    al = el - rel.short,
    dl = gauss(l) * rel.long,
    dw = gauss(l) * rel.wide,
    aim = aimer(from, rim, rel),
    at = (k: number) => flightOf(from, aim(al + k * dl, ew + k * dw), push),
    touches = (f: ShotPlan) => f.m.made >= 0 || f.rimAt >= 0;
  const plan = at(1);
  if (touches(plan)) return plan;
  // a man who shoots it never throws it clear of the iron: a throw his error would send clear
  // of it is the one along that error that still catches it, as the ball flies it
  let lo = 0,
    hi = 1,
    best = at(0);
  while (hi - lo > ON_IRON) {
    const k = (lo + hi) / 2,
      f = at(k);
    if (touches(f)) [lo, best] = [k, f];
    else hi = k;
  }
  return best;
}
/** How finely a throw his error would send clear of the iron is brought back to it (`shotFlight`):
 *  a share of the error. */
const ON_IRON = 1 / 64;
/** Where a shooter puts a shot, long and to the side of the middle of the ring: the middle of its
 *  window (`windowOf`), the right way round for the side of the floor he is on. */
function aimOf(from: [number, number, number], rim: [number, number], rel: Release) {
  const w = windowOf(from, rim, rel.loft, rel.bank);
  if (!w) return [0, 0];
  return [w.aim[0], w.aim[1] * mirror(from, rim)];
}
/** The windows are worked out with the shooter on one side of the basket (`windowOf`): -1 when
 *  he is on the other, so that side to side is the other way. */
export const mirror = (from: [number, number, number], rim: [number, number]) =>
  (Math.sign(rim[0]) || 1) * (from[2] - rim[1]) >= 0 ? 1 : -1;

/** The standard normal's cumulative chance (Abramowitz and Stegun 7.1.26, to 1.5e-7). */
export function phi(x: number) {
  // read off a table worked out once (to a millionth), between its two nearest points
  if (!PHI) {
    PHI = new Float64Array(2 * PHI_SPAN * PHI_PER + 2);
    for (let i = 0; i < PHI.length; i++) PHI[i] = phiOf(i / PHI_PER - PHI_SPAN);
  }
  if (x <= -PHI_SPAN) return 0;
  if (x >= PHI_SPAN) return 1;
  const u = (x + PHI_SPAN) * PHI_PER,
    i = Math.floor(u),
    f = u - i;
  return PHI[i] * (1 - f) + PHI[i + 1] * f;
}
/** The standard normal's distribution, worked out (Abramowitz and Stegun 7.1.26). */
function phiOf(x: number) {
  const z = Math.abs(x) / Math.SQRT2,
    t = 1 / (1 + 0.3275911 * z),
    erf =
      1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t *
        DM.exp(-z * z);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
/** How finely a chance worked out from `phi` can be told apart: its table is read to a
 *  millionth, so two chances nearer than this are the same chance. */
export const PHI_PRECISION = 1e-6;
/** `phi`'s table: from -PHI_SPAN to PHI_SPAN standard deviations, PHI_PER points to each. */
const PHI_SPAN = 8,
  PHI_PER = 256;
let PHI: Float64Array | null = null;

// ---------------------------------------------------------------------------------------------
// The shot tables
//
// Where the throws that go in lie, and where the ones that miss come down, are pure physics of
// the shot's geometry. They are flown once, offline, on a fixed grid of geometries
// (scripts/bake-hoops-shots.cjs writes hoops-shots.ts from this file's own flights), and every
// game reads the same numbers: the throw itself and every man sizing a shot up. Nothing about them
// is worked out while a game is played, so a tick never waits on them and a game reads them the
// same however it got where it is.

/** A shot thrown down through the ring from over it, in place of a loft (`arcOf`). */
export const DUNK = -1;
/**
 * The angle a shot goes up at, degrees: the flattest that gets it there for the least push (45°
 * plus half the angle up to the rim from his hand), lofted `loft` degrees over it (a jumper a
 * touch, a hook a little, a floater well over the man); a dunk thrown down through the ring from
 * over it.
 */
export function arcOf(loft: number, y: number, across: number) {
  if (loft === DUNK)
    return (-DM.atan2(Math.max(0.05, y - H.RIM_HEIGHT), Math.max(0.05, across)) * 90) / K.PI;
  const least = 45 + (DM.atan2(H.RIM_HEIGHT - y, Math.max(0.05, across)) * 90) / K.PI;
  return Math.min(80, least + loft);
}

/**
 * Where the throws that go in lie around the middle of the ring, for one shot's geometry, in rows
 * long and short of it (`ROW_EVERY` apart, from `-ROW_REACH` to `ROW_REACH`), `ROW_WIDTH` numbers
 * a row (`rows`, by `R_*`): whether anything goes in it; its main run (centre side to side, then
 * how far to the left and the right of that they go in); the nearest run apart from it to its left
 * and to its right (each its two edges, none when they are the same), the throws that catch the
 * side of the ring and go in round it; and where it ends short and long (how far along the middle
 * of its run throws still go in) where the row beside it that way has no run touching its own
 * (NaN where one does: the run goes on into that row's), with its run half way there (centre,
 * left, right). A throw off the glass trades long for
 * wide, so what goes in is a band slanting across the rows, and well long of the ring a throw can
 * come down off the glass and in: pieces apart along the rows. `lo`, `hi`, `aim`: the piece round
 * the middle of the ring he aims at, its ends long and short and its middle (long, and of its run
 * there). `open`: how many rows have anything in. Empty when nothing goes in.
 */
export type Window = {
  lo: number;
  hi: number;
  aim: [number, number];
  rows: number[];
  open: number;
  /** Its slices, cut the first time they are asked for (`cutsOf`). */
  cuts?: Float64Array;
} | null;
/** How far long and short of the middle the rows go (metres), how far the piece he aims at goes,
 *  how far apart the rows are, and how far to the side throws are flown in each; a row's edges
 *  are found to `WINDOW_STEPS` halvings. */
const ROW_REACH = 1.2,
  AIM_REACH = 0.6,
  ROW_EVERY = 0.04,
  ROW_SIDE = 1.2,
  SIDE_EVERY = 0.02,
  WINDOW_STEPS = 3;
const ROW_N = Math.round(ROW_REACH / ROW_EVERY),
  ROWS = 2 * ROW_N + 1;
/** Where a row's numbers are (`Window` rows). */
const R_OPEN = 0,
  R_MID = 1,
  R_LEFT = 2,
  R_RIGHT = 3,
  R_APART = 4,
  R_SHORT = 8,
  R_LONG = 9,
  R_SHORT_HALF = 10,
  R_LONG_HALF = 13,
  ROW_WIDTH = 16;

/** Knots from `a` to `b` every `by`. */
const knots = (a: number, b: number, by: number) => {
  const out: number[] = [];
  for (let i = 0; a + i * by <= b + 1e-9; i++) out.push(Math.round((a + i * by) * 1000) / 1000);
  return out;
};
/**
 * The grid the windows are flown on. How far out: every ten centimetres in close, where a step
 * changes what the iron does, wider farther out. The angle to the glass, from straight on (0°)
 * round to under it (180°). How high it is let go. Each form a shot goes up in has its own loft,
 * off the glass or not, and the reach and heights it is shot from (a layup isn't shot from the
 * arc, a dunk is let go over the ring); a shot past a form's grid reads its edge.
 */
const D_KNOTS = [
    ...knots(0.1, 2, 0.1),
    ...knots(2.2, 5, 0.2),
    ...knots(5.25, 10, 0.25),
    ...knots(10.5, 14, 0.5),
    ...knots(15, 28, 1),
  ],
  A_STEP = 15;
type Form = {
  loft: number;
  bank: boolean;
  /** The d knots (`D_KNOTS` up to its reach), the angles round from straight on (degrees, every
   *  `A_STEP`, up to `round`) and the heights it is let go from. */
  d: number[];
  a: number[];
  y: number[];
  /** Where its cells start in the table. */
  at: number;
};
const form = (loft: number, bank: boolean, far: number, round: number, y: number[]): Form => ({
  loft,
  bank,
  d: D_KNOTS.filter((d) => d <= far + 1e-9),
  a: knots(0, round, A_STEP).map((a) => (a * K.PI) / 180),
  y,
  at: 0,
});
/** Layups and finger rolls and put-backs (laid up on the flattest arc), the same off the glass,
 *  jumpers and free throws, hooks, floaters, dunks. */
export const FORMS: Form[] = [
  form(0, false, 4.2, 180, knots(2.2, 3.6, 0.2)),
  form(0, true, 4.2, 180, knots(2.2, 3.6, 0.2)),
  form(3, false, 28, 120, knots(2.2, 3.6, 0.2)),
  form(4, false, 6, 120, knots(2.2, 3.6, 0.2)),
  form(12, false, 6, 120, knots(2.2, 3.6, 0.2)),
  form(DUNK, false, 1.6, 180, knots(3.1, 3.7, 0.2)),
];
{
  let at = 0;
  for (const f of FORMS) {
    f.at = at;
    at += f.d.length * f.a.length * f.y.length;
  }
}
/** How many cells the window table has. */
export const CELLS = FORMS.reduce((n, f) => n + f.d.length * f.a.length * f.y.length, 0);
/** How far from the rim a shot of this loft can be let go and still drop in (m): as far as its
 *  form is flown (`FORMS`). */
export function reachOf(loft: number, bank = false) {
  const f = formOf(loft, bank);
  return f.d[f.d.length - 1];
}
/** The form of a shot's loft and glass: its own, or the nearest loft flown (`FORMS`). */
function formOf(loft: number, bank: boolean) {
  let best = FORMS[0],
    gap = Infinity;
  for (const f of FORMS) {
    const g = Math.abs(f.loft - loft) + (f.bank !== bank ? 100 : 0);
    if (g < gap) {
      gap = g;
      best = f;
    }
  }
  return best;
}
/** Where `v` falls along `axis`: the knot below it and how far on to the next (at the ends,
 *  the end). */
function place(axis: number[], v: number): [number, number] {
  const n = axis.length;
  if (n === 1 || v <= axis[0]) return [0, 0];
  if (v >= axis[n - 1]) return [n - 2, 1];
  let lo = 0,
    hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (axis[m] <= v) lo = m;
    else hi = m;
  }
  return [lo, (v - axis[lo]) / (axis[lo + 1] - axis[lo])];
}
/** A shot's geometry at the right-hand basket, seen with the shooter on one side of it: how far
 *  out, and the angle round from straight on. */
function lineTo(from: [number, number, number], rim: [number, number]) {
  const sx = Math.sign(rim[0]) || 1,
    dx = (rim[0] - from[0]) * sx,
    dz = Math.abs(from[2] - rim[1]);
  return { d: K.len(dx, dz), a: DM.atan2(dz, dx) };
}
/** One grid point's shot: let go from there at the right-hand basket, on its form's arc. */
export type Geometry = {
  d: number;
  a: number;
  y: number;
  loft: number;
  bank: boolean;
  arc: number;
  from: [number, number, number];
  rim: [number, number];
};
function geometry(f: Form, d: number, a: number, y: number): Geometry {
  return {
    d,
    a,
    y,
    loft: f.loft,
    bank: f.bank,
    arc: arcOf(f.loft, y, d),
    from: [H.HOOP_X - d * DM.cos(a), y, d * DM.sin(a)],
    rim: [H.HOOP_X, 0],
  };
}
/** Every cell of the window table, in its order (the bake flies each). */
export function windowCells(): Geometry[] {
  const out: Geometry[] = [];
  for (const f of FORMS)
    for (const d of f.d) for (const a of f.a) for (const y of f.y) out.push(geometry(f, d, a, y));
  return out;
}

/** Whether a throw goes in, flown only until it does or can't any more (down past the ring's
 *  reach after it has come down to the basket). */
function dropsIn(from: [number, number, number], v: [number, number, number], ticks: number) {
  const m = marks(),
    w = shotSpin(v),
    hit = surfaces(m, w);
  let made = false;
  K.simulate(
    from,
    v,
    H.GRAVITY,
    ticks,
    (p, u, t) => {
      if (hit(p, u, t)) return true;
      if (m.made >= 0) return (made = true);
      return u[1] < 0 && p[1] < H.RIM_HEIGHT - 0.5;
    },
    false,
  );
  return made;
}
/**
 * The window a shot's throws have to land in to go in (`Window`), found by flying them: each row
 * long and short of the middle of the ring flown across, side to side: the run of throws in it
 * that go in nearest the band the rows round it have, and the nearest other run either side of
 * it, every edge found by halving; the band's ends long and short found by halving along its
 * middle. Flown for every grid point by the bake.
 */
export function flyWindow(g: Geometry): Window {
  const { d, y, arc, bank, from: cf, rim: cr } = g,
    r = { arc, bank },
    ticks = Math.ceil(arcTime(d, H.RIM_HEIGHT - y, Math.abs(arc)) / TICK) + 90,
    throwing = aimer(cf, cr, r),
    goes = (el: number, ew: number) => dropsIn(cf, throwing(el, ew), ticks),
    ns = Math.round(ROW_SIDE / SIDE_EVERY);
  // (one row's runs side to side that go in: each its first and last throw in, by step)
  const runsAt = (el: number) => {
    const made: boolean[] = [];
    for (let k = -ns; k <= ns; k++) made.push(goes(el, k * SIDE_EVERY));
    const runs: [number, number][] = [];
    let start = -1;
    for (let k = 0; k <= made.length; k++) {
      const on = k < made.length && made[k];
      if (on && start < 0) start = k;
      if (!on && start >= 0) {
        runs.push([start - ns, k - 1 - ns]);
        start = -1;
      }
    }
    return runs;
  };
  const all = Array.from({ length: ROWS }, (_, j) => runsAt((j - ROW_N) * ROW_EVERY));
  // the piece he aims at: from the row round the middle with the widest run, row by row out
  // either way, the run touching the last row's nearest its middle; past it, each row's run
  // touching the last row's the same way, or its widest
  let first = -1,
    widest = -1;
  for (let k = 0; k <= ROW_N && first < 0; k++)
    for (const j of k ? [ROW_N - k, ROW_N + k] : [ROW_N])
      for (const run of all[j])
        if (run[1] - run[0] > widest) [first, widest] = [j, run[1] - run[0]];
  if (first < 0) return null;
  const pick: ([number, number] | null)[] = new Array(ROWS).fill(null),
    wide = (run: [number, number]) => run[1] - run[0],
    touches = (a: [number, number] | null, b: [number, number] | null) =>
      !!a && !!b && a[0] - 1 <= b[1] && a[1] + 1 >= b[0],
    widestOf = (runs: [number, number][]) =>
      runs.length ? runs.reduce((a, b) => (wide(b) > wide(a) ? b : a)) : null;
  pick[first] = widestOf(all[first]);
  let short = first,
    long = first;
  for (const dir of [-1, 1]) {
    let last: [number, number] | null = pick[first],
      piece = true;
    for (let j = first + dir; j >= 0 && j < ROWS; j += dir) {
      let best: [number, number] | null = null;
      if (last) {
        const mid = (last[0] + last[1]) / 2;
        for (const run of all[j])
          if (touches(run, last))
            if (
              !best ||
              Math.abs((run[0] + run[1]) / 2 - mid) < Math.abs((best[0] + best[1]) / 2 - mid)
            )
              best = run;
      }
      // (the piece he aims at goes no farther than `AIM_REACH` long or short of the middle: past
      // it a throw is off the glass well over the ring, which goes in only as a miss does)
      if (piece && best && Math.abs(j - ROW_N) * ROW_EVERY <= AIM_REACH + 1e-9) {
        if (dir < 0) short = j;
        else long = j;
      } else piece = false;
      pick[j] = last = best ?? widestOf(all[j]);
    }
  }
  // each run's edges between its last throw in and the first one out, found by halving
  const edge = (el: number, inAt: number, outAt: number) => {
    for (let i = 0; i < WINDOW_STEPS; i++) {
      const m = (inAt + outAt) / 2;
      if (goes(el, m)) inAt = m;
      else outAt = m;
    }
    return (inAt + outAt) / 2;
  };
  const rows = new Array<number>(ROWS * ROW_WIDTH).fill(0);
  let open = 0;
  for (let j = 0; j < ROWS; j++) {
    const run = pick[j],
      el = (j - ROW_N) * ROW_EVERY,
      o = j * ROW_WIDTH;
    rows[o + R_SHORT] = rows[o + R_LONG] = NaN;
    if (!run) continue;
    open++;
    const a = edge(el, run[0] * SIDE_EVERY, (run[0] - 1) * SIDE_EVERY),
      b = edge(el, run[1] * SIDE_EVERY, (run[1] + 1) * SIDE_EVERY),
      c = (a + b) / 2;
    rows[o + R_OPEN] = 1;
    rows[o + R_MID] = c;
    rows[o + R_LEFT] = c - a;
    rows[o + R_RIGHT] = b - c;
    // (the nearest other run either side: its edges, each between its throw in and the one out)
    let left: [number, number] | null = null,
      right: [number, number] | null = null;
    for (const r of all[j]) {
      if (r[1] < run[0] && (!left || r[1] > left[1])) left = r;
      if (r[0] > run[1] && (!right || r[0] < right[0])) right = r;
    }
    [left, right].forEach((r, k) => {
      if (!r) return;
      rows[o + R_APART + 2 * k] = edge(el, r[0] * SIDE_EVERY, (r[0] - 1) * SIDE_EVERY);
      rows[o + R_APART + 2 * k + 1] = edge(el, r[1] * SIDE_EVERY, (r[1] + 1) * SIDE_EVERY);
    });
  }
  // where each run ends short and long that runs into no run in the row beside it: between it and
  // that row, along the middle of its run, found by halving (half a row out past the last row);
  // and its run half way there, out from that middle to its edges, each found by halving
  for (let j = 0; j < ROWS; j++) {
    const o = j * ROW_WIDTH;
    if (!rows[o + R_OPEN]) continue;
    const el = (j - ROW_N) * ROW_EVERY,
      c = rows[o + R_MID] + (rows[o + R_RIGHT] - rows[o + R_LEFT]) / 2;
    for (const dir of [-1, 1]) {
      const n = j + dir;
      if (n >= 0 && n < ROWS && touches(pick[j], pick[n])) continue;
      let at = el + (dir * ROW_EVERY) / 2;
      if (n >= 0 && n < ROWS) {
        let inAt = el,
          outAt = el + dir * ROW_EVERY;
        for (let i = 0; i < WINDOW_STEPS + 1; i++) {
          const m = (inAt + outAt) / 2;
          if (goes(m, c)) inAt = m;
          else outAt = m;
        }
        at = (inAt + outAt) / 2;
      }
      rows[o + (dir < 0 ? R_SHORT : R_LONG)] = at;
      const h = o + (dir < 0 ? R_SHORT_HALF : R_LONG_HALF),
        em = (el + at) / 2;
      if (!goes(em, c)) {
        // (its middle out by then: the run on its line to nothing)
        rows[h] = c;
        rows[h + 1] = rows[o + R_LEFT] / 2;
        rows[h + 2] = rows[o + R_RIGHT] / 2;
        continue;
      }
      const side = (way: number) => {
        let k = 1;
        while (k * SIDE_EVERY < 2 * ROW_SIDE && goes(em, c + way * k * SIDE_EVERY)) k++;
        return edge(em, c + way * (k - 1) * SIDE_EVERY, c + way * k * SIDE_EVERY);
      };
      const a = side(-1),
        b = side(1);
      rows[h] = (a + b) / 2;
      rows[h + 1] = (a + b) / 2 - a;
      rows[h + 2] = b - (a + b) / 2;
    }
  }
  // (its ends: where its last rows end, or half a row on where it goes on past `AIM_REACH`)
  const endOf = (j: number, at: number, dir: number) => {
    const v = rows[j * ROW_WIDTH + at];
    return v === v ? v : (j - ROW_N) * ROW_EVERY + (dir * ROW_EVERY) / 2;
  };
  const lo = endOf(short, R_SHORT, -1),
    hi = endOf(long, R_LONG, 1),
    mid = (lo + hi) / 2,
    // (the middle of the run there: between the rows either side of it in the piece)
    u = Math.max(short, Math.min(long, (mid + ROW_REACH) / ROW_EVERY)),
    j = Math.min(Math.floor(u), long),
    k = Math.min(j + 1, long),
    f = u - j,
    middle = (n: number) =>
      rows[n * ROW_WIDTH + R_MID] +
      (rows[n * ROW_WIDTH + R_RIGHT] - rows[n * ROW_WIDTH + R_LEFT]) / 2;
  return { lo, hi, aim: [mid, middle(j) * (1 - f) + middle(k) * f], rows, open };
}
/**
 * A window cut in slices long and short for its chance (`chanceAt`): `SLICE_PARTS` to each row
 * anything goes in, half towards the row either side; slice `k`'s ends long are written to
 * `SLICE`, and what goes in across it at its middle to `BAND` (`R_*` order, from `R_MID`). Towards
 * a row its run goes on into, its edges on the smooth curve through the rows round them (the
 * runs apart, its own row's); towards one it doesn't, on the curve through its own run, its run
 * half way to its end and nothing at the end, the runs apart narrowing on a line.
 */
function sliceAt(w: NonNullable<Window>, row: number, part: number) {
  const r = w.rows,
    o = row * ROW_WIDTH,
    el = (row - ROW_N) * ROW_EVERY,
    half = SLICE_PARTS / 2,
    dir = part < half ? -1 : 1,
    // (from the row's own line out: the part's ends as shares of the half)
    t0 = dir < 0 ? (half - 1 - part) / half : (part - half) / half,
    t1 = t0 + 1 / half,
    tm = (t0 + t1) / 2,
    end = r[o + (dir < 0 ? R_SHORT : R_LONG)],
    a0 = r[o + R_MID] - r[o + R_LEFT],
    b0 = r[o + R_MID] + r[o + R_RIGHT];
  let narrow = 1,
    reach = ROW_EVERY / 2,
    a: number,
    b: number;
  if (end === end) {
    // (the curve through the row, half way and its end, where its edges meet)
    const hm = o + (dir < 0 ? R_SHORT_HALF : R_LONG_HALF),
      am = r[hm] - r[hm + 1],
      bm = r[hm] + r[hm + 2],
      c0 = (a0 + b0) / 2,
      cm = (am + bm) / 2,
      w0 = (b0 - a0) / 2,
      wm = (bm - am) / 2,
      // (Lagrange weights at the part's middle for the row, half way, and the end's nothing)
      l0 = (2 * tm - 1) * (tm - 1),
      lm = 4 * tm * (1 - tm),
      wide = Math.max(0, l0 * w0 + lm * wm),
      c = tm <= 0.5 ? c0 + (cm - c0) * 2 * tm : cm;
    reach = Math.abs(end - el);
    narrow = 1 - tm;
    a = c - wide;
    b = c + wide;
  } else {
    // (Catmull-Rom through the rows either side, a row with no run going on taken on the line)
    const n = (row + dir) * ROW_WIDTH,
      back = r[o + (dir < 0 ? R_LONG : R_SHORT)] !== r[o + (dir < 0 ? R_LONG : R_SHORT)],
      on = r[n + (dir < 0 ? R_SHORT : R_LONG)] !== r[n + (dir < 0 ? R_SHORT : R_LONG)],
      p = (row - dir) * ROW_WIDTH,
      q = (row + 2 * dir) * ROW_WIDTH,
      f = tm / 2,
      curve = (e: (k: number) => number) => {
        const x1 = e(o),
          x2 = e(n),
          x0 = back ? e(p) : 2 * x1 - x2,
          x3 = on ? e(q) : 2 * x2 - x1;
        return (
          0.5 *
          (2 * x1 +
            (x2 - x0) * f +
            (2 * x0 - 5 * x1 + 4 * x2 - x3) * f * f +
            (3 * x1 - x0 - 3 * x2 + x3) * f * f * f)
        );
      };
    a = curve((k) => r[k + R_MID] - r[k + R_LEFT]);
    b = curve((k) => r[k + R_MID] + r[k + R_RIGHT]);
  }
  SLICE[0] = el + dir * reach * (dir < 0 ? t1 : t0);
  SLICE[1] = el + dir * reach * (dir < 0 ? t0 : t1);
  BAND[R_MID] = (a + b) / 2;
  BAND[R_LEFT] = BAND[R_RIGHT] = Math.max(0, (b - a) / 2);
  for (let s = R_APART; s < R_SHORT; s += 2) {
    const m = (r[o + s] + r[o + s + 1]) / 2,
      h = ((r[o + s + 1] - r[o + s]) / 2) * narrow;
    BAND[s] = m - h;
    BAND[s + 1] = m + h;
  }
}
/** How many slices each row a window has anything in is cut in (`sliceAt`). */
const SLICE_PARTS = 2;
/** What each slice keeps (`cutsOf`): its ends long, its run's edges across, and the runs apart
 *  from it (`R_APART` to `R_SHORT`). */
const CUT_WIDTH = 4 + (R_SHORT - R_APART);
/**
 * A window's slices (`sliceAt`), in order of its rows and their parts, each `CUT_WIDTH` numbers:
 * cut the first time a window is asked for them and kept on it, since they are its own and never
 * change. The share along and across at every spread and aim read them (`alongOf`, `acrossOf`).
 */
function cutsOf(w: NonNullable<Window>) {
  if (w.cuts) return w.cuts;
  const cuts = new Float64Array(w.open * SLICE_PARTS * CUT_WIDTH);
  let k = 0;
  for (let j = 0; j < ROWS; j++)
    if (w.rows[j * ROW_WIDTH + R_OPEN])
      for (let part = 0; part < SLICE_PARTS; part++) {
        sliceAt(w, j, part);
        cuts[k] = SLICE[0];
        cuts[k + 1] = SLICE[1];
        cuts[k + 2] = BAND[R_MID] - BAND[R_LEFT];
        cuts[k + 3] = BAND[R_MID] + BAND[R_RIGHT];
        for (let s = R_APART; s < R_SHORT; s++) cuts[k + 4 + s - R_APART] = BAND[s];
        k += CUT_WIDTH;
      }
  return (w.cuts = cuts);
}
/** Grid point `i`'s window's shares along (at spread `sl` round `mid`) and across (at `sw` round
 *  `aim`) as the kept slices give them (`cutsOf`), and as slices cut afresh for each give them
 *  (`sliceAt`), for holding one to the other (the kept tests). Null when nothing goes in. */
export function sharesAgain(i: number, sl: number, mid: number, sw: number, aim: number) {
  const w = windowAt(i);
  if (!w) return null;
  const n = w.open * SLICE_PARTS,
    along = new Float32Array(n),
    across = new Float32Array(n),
    alongFresh = new Float32Array(n),
    acrossFresh = new Float32Array(n),
    share = (a: number, b: number) => (b > a ? phi((b - aim) / sw) - phi((a - aim) / sw) : 0);
  alongOf(w, sl, mid, along, 0);
  acrossOf(w, sw, aim, across, 0);
  let k = 0;
  for (let j = 0; j < ROWS; j++)
    if (w.rows[j * ROW_WIDTH + R_OPEN])
      for (let part = 0; part < SLICE_PARTS; part++) {
        sliceAt(w, j, part);
        alongFresh[k] = phi((SLICE[1] - mid) / sl) - phi((SLICE[0] - mid) / sl);
        let p = share(BAND[R_MID] - BAND[R_LEFT], BAND[R_MID] + BAND[R_RIGHT]);
        for (let s = R_APART; s < R_SHORT; s += 2) p += share(BAND[s], BAND[s + 1]);
        acrossFresh[k++] = p;
      }
  return { along, across, alongFresh, acrossFresh };
}

/** The last `sliceAt`: the slice's ends long, and what goes in across it. */
const SLICE = new Float64Array(2),
  BAND = new Float64Array(ROW_WIDTH);

/**
 * How a window is kept in the table: its first row and how many rows from there (255 and 0 for
 * none), its ends and aim to a millimetre, then each row: what it has (`F_*`), and when anything
 * goes in it, its run's centre to a centimetre and its sides to 4 mm, each run apart from it it
 * has as how far out from the run's edge it starts and how wide it is, to 4 mm, and where it ends
 * short and long where it does, to 1/255 of the way to the next row, with its run half way there
 * (centre and sides as the row's).
 */
const MID_UNIT = 0.01,
  SIDE_UNIT = 0.004,
  END_UNIT = 0.001,
  NO_WINDOW = 255,
  HEAD_BYTES = 10,
  F_OPEN = 1,
  F_LEFT = 2,
  F_RIGHT = 4,
  F_SHORT = 8,
  F_LONG = 16;
/** The bytes a row with these `F_*` takes. */
const rowBytes = (flags: number) =>
  flags & F_OPEN
    ? 4 +
      (flags & F_LEFT ? 2 : 0) +
      (flags & F_RIGHT ? 2 : 0) +
      (flags & F_SHORT ? 4 : 0) +
      (flags & F_LONG ? 4 : 0)
    : 1;
export function packWindow(w: Window): number[] {
  if (!w) return [NO_WINDOW, 0];
  let first = -1,
    last = -1;
  for (let j = 0; j < ROWS; j++)
    if (w.rows[j * ROW_WIDTH + R_OPEN]) {
      if (first < 0) first = j;
      last = j;
    }
  const out = [first, last - first + 1],
    s16 = (v: number) => {
      const n = Math.max(-32767, Math.min(32767, Math.round(v / END_UNIT))) & 0xffff;
      out.push(n & 255, n >> 8);
    },
    u8 = (v: number, unit: number) => Math.max(0, Math.min(255, Math.round(v / unit)));
  s16(w.lo);
  s16(w.hi);
  s16(w.aim[0]);
  s16(w.aim[1]);
  for (let j = first; j <= last; j++) {
    const r = w.rows,
      o = j * ROW_WIDTH;
    if (!r[o + R_OPEN]) {
      out.push(0);
      continue;
    }
    const c = Math.max(-127, Math.min(127, Math.round(r[o + R_MID] / MID_UNIT))),
      l = u8(r[o + R_LEFT], SIDE_UNIT),
      rr = u8(r[o + R_RIGHT], SIDE_UNIT),
      // (the runs apart from the run's edges as kept; one farther than a byte holds is left out)
      a = c * MID_UNIT - l * SIDE_UNIT,
      b = c * MID_UNIT + rr * SIDE_UNIT,
      gapL =
        r[o + R_APART + 1] > r[o + R_APART] ? Math.round((a - r[o + R_APART + 1]) / SIDE_UNIT) : -1,
      gapR =
        r[o + R_APART + 3] > r[o + R_APART + 2]
          ? Math.round((r[o + R_APART + 2] - b) / SIDE_UNIT)
          : -1,
      hasL = gapL >= 0 && gapL <= 255,
      hasR = gapR >= 0 && gapR <= 255,
      el = (j - ROW_N) * ROW_EVERY,
      sh = r[o + R_SHORT],
      lg = r[o + R_LONG],
      flags =
        F_OPEN |
        (hasL ? F_LEFT : 0) |
        (hasR ? F_RIGHT : 0) |
        (sh === sh ? F_SHORT : 0) |
        (lg === lg ? F_LONG : 0);
    out.push(flags, c & 255, l, rr);
    if (hasL) out.push(gapL, u8(r[o + R_APART + 1] - r[o + R_APART], SIDE_UNIT));
    if (hasR) out.push(gapR, u8(r[o + R_APART + 3] - r[o + R_APART + 2], SIDE_UNIT));
    for (const [at, h, way] of [
      [sh, o + R_SHORT_HALF, -1],
      [lg, o + R_LONG_HALF, 1],
    ])
      if (at === at)
        out.push(
          u8(way * (at - el), ROW_EVERY / 255),
          Math.max(-127, Math.min(127, Math.round(r[h] / MID_UNIT))) & 255,
          u8(r[h + 1], SIDE_UNIT),
          u8(r[h + 2], SIDE_UNIT),
        );
  }
  return out;
}
/** Where each cell's window starts in a table (`packWindow`), and where the last one ends. */
export function windowSpans(t: Uint8Array) {
  const at = new Int32Array(CELLS + 1);
  let o = 0;
  for (let i = 0; i < CELLS && o < t.length; i++) {
    at[i] = o;
    if (t[o] === NO_WINDOW) {
      o += 2;
      continue;
    }
    const n = t[o + 1];
    o += HEAD_BYTES;
    for (let j = 0; j < n; j++) o += rowBytes(t[o]);
  }
  at[CELLS] = o;
  if (o !== t.length) throw Error('The shot tables are damaged.');
  return at;
}
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/**
 * The tables, decoded once as the game's code loads (hoops-shots.ts), the same on any host; no
 * table is no game. Never on a tick: the first shot a man weighs reads a ready table.
 */
const decode = (s: string) => {
  // (each letter's six bits by its character code)
  const bitsOf = new Int8Array(128).fill(-1);
  for (let i = 0; i < 64; i++) bitsOf[BASE64.charCodeAt(i)] = i;
  const clean = s.replace(/=+$/, ''),
    out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0,
    have = 0,
    n = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i),
      v = c < 128 ? bitsOf[c] : -1;
    if (v < 0) throw Error('The shot tables are damaged.');
    bits = ((bits << 6) | v) & 0xffffff;
    have += 6;
    if (have >= 8) {
      have -= 8;
      out[n++] = (bits >> have) & 255;
    }
  }
  if (!n) throw Error('The shot tables are missing.');
  return out;
};
const WINDOW_TABLE = decode(S.WINDOWS);
const WINDOW_AT = windowSpans(WINDOW_TABLE);
const cellWindows: Window[] = [];
/** One cell's window from the table. */
function windowAt(i: number): Window {
  const had = cellWindows[i];
  if (had !== undefined) return had;
  const t = WINDOW_TABLE,
    o = WINDOW_AT[i],
    s16 = (k: number) => {
      const n = t[k] | (t[k + 1] << 8);
      return (n > 32767 ? n - 65536 : n) * END_UNIT;
    };
  let w: Window = null;
  if (t[o] !== NO_WINDOW) {
    const first = t[o],
      n = t[o + 1],
      rows = new Array<number>(ROWS * ROW_WIDTH).fill(0);
    let k = o + HEAD_BYTES,
      open = 0;
    for (let j = 0; j < ROWS; j++)
      rows[j * ROW_WIDTH + R_SHORT] = rows[j * ROW_WIDTH + R_LONG] = NaN;
    for (let j = 0; j < n; j++) {
      const flags = t[k],
        r = (first + j) * ROW_WIDTH,
        el = (first + j - ROW_N) * ROW_EVERY;
      k += rowBytes(flags);
      if (!(flags & F_OPEN)) continue;
      open++;
      let at = k - rowBytes(flags) + 1;
      const c = (t[at] > 127 ? t[at] - 256 : t[at]) * MID_UNIT,
        l = t[at + 1] * SIDE_UNIT,
        rr = t[at + 2] * SIDE_UNIT;
      at += 3;
      rows[r + R_OPEN] = 1;
      rows[r + R_MID] = c;
      rows[r + R_LEFT] = l;
      rows[r + R_RIGHT] = rr;
      if (flags & F_LEFT) {
        rows[r + R_APART + 1] = c - l - t[at] * SIDE_UNIT;
        rows[r + R_APART] = rows[r + R_APART + 1] - t[at + 1] * SIDE_UNIT;
        at += 2;
      }
      if (flags & F_RIGHT) {
        rows[r + R_APART + 2] = c + rr + t[at] * SIDE_UNIT;
        rows[r + R_APART + 3] = rows[r + R_APART + 2] + t[at + 1] * SIDE_UNIT;
        at += 2;
      }
      for (const [f, e, h, way] of [
        [F_SHORT, R_SHORT, R_SHORT_HALF, -1],
        [F_LONG, R_LONG, R_LONG_HALF, 1],
      ]) {
        if (!(flags & f)) continue;
        rows[r + e] = el + way * t[at] * (ROW_EVERY / 255);
        rows[r + h] = (t[at + 1] > 127 ? t[at + 1] - 256 : t[at + 1]) * MID_UNIT;
        rows[r + h + 1] = t[at + 2] * SIDE_UNIT;
        rows[r + h + 2] = t[at + 3] * SIDE_UNIT;
        at += 4;
      }
    }
    w = { lo: s16(o + 2), hi: s16(o + 4), aim: [s16(o + 6), s16(o + 8)], rows, open };
  }
  cellWindows[i] = w;
  return w;
}

/** The grid points around a shot and the share of the blend each takes: the eight around it in
 *  how far out, the angle to the glass and how high it is let go. */
export type Cells = { i: number; w: Window; wt: number }[];
export function cellsOf(
  from: [number, number, number],
  rim: [number, number],
  loft: number,
  bank: boolean,
): Cells {
  const f = formOf(loft, bank),
    { d, a } = lineTo(from, rim),
    [di, td] = place(f.d, d),
    [ai, ta] = place(f.a, a),
    [yi, ty] = place(f.y, from[1]),
    na = f.a.length,
    ny = f.y.length,
    out: Cells = [],
    // (under the glass or not: the edge of the glass is a cliff the grid's steps can't follow,
    // so a release blends only the grid points on its own side of it, where it has any)
    under = underGlass(d, a);
  let mine = 0,
    all = 0;
  for (let k = 0; k < 8; k++) {
    const wt = (k & 1 ? td : 1 - td) * (k & 2 ? ta : 1 - ta) * (k & 4 ? ty : 1 - ty);
    if (wt <= 0) continue;
    const dk = Math.min(f.d.length - 1, di + (k & 1)),
      ak = Math.min(na - 1, ai + ((k >> 1) & 1)),
      i = f.at + ((dk * na + ak) * ny + Math.min(ny - 1, yi + ((k >> 2) & 1)));
    const same = underGlass(f.d[dk], f.a[ak]) === under;
    out.push({ i, w: windowAt(i), wt: same ? wt : -wt });
    all += wt;
    if (same) mine += wt;
  }
  // (none on its side: all of them, as they are)
  for (const c of out) c.wt = mine > 0 ? (c.wt > 0 ? c.wt / mine : 0) : Math.abs(c.wt) / all;
  return out;
}
/** Whether a release `d` out from the rim at angle `a` (from straight on) has the ball under
 *  the glass: behind its face less the ball's width, and within its width. */
function underGlass(d: number, a: number) {
  return -d * DM.cos(a) > BOARD_GAP - BALL_R && d * DM.sin(a) < BOARD_HALF + BALL_R;
}
/**
 * Where a shot is aimed, and the run long and short it goes in over: the blend of its grid
 * points' windows (`cellsOf`), so a step closer or a few degrees round never jumps it, over the
 * grid points any throw goes in from. Null when none does.
 */
export function windowOf(
  from: [number, number, number],
  rim: [number, number],
  loft: number,
  bank: boolean,
): Window {
  let lo = 0,
    hi = 0,
    al = 0,
    aw = 0,
    had = 0;
  for (const { w, wt } of cellsOf(from, rim, loft, bank)) {
    if (!w) continue;
    lo += wt * w.lo;
    hi += wt * w.hi;
    al += wt * w.aim[0];
    aw += wt * w.aim[1];
    had += wt;
  }
  if (had <= 0) return null;
  return { lo: lo / had, hi: hi / had, aim: [al / had, aw / had], rows: [], open: 0 };
}
/** The chance a release goes in over a shot's grid points (`cellsOf`), each point's chance
 *  (`chanceAt`) by its share: the release aimed once, where the flight aims it (`aim`, the
 *  blended window's middle), short of it by his timing (`rel.short`), and each point's window
 *  read around that one aim, as the ball flies it (`shotFlight`). */
export function chanceOver(cells: Cells, rel: Release, aim: [number, number]) {
  let p = 0;
  // worked out at the nearest spreads on a fine log grid (each step `SPREAD_STEP` wider) and
  // the aim to the nearest `AIM_GRAIN`, and kept: the chance moves smoothly with both, a step
  // changing it by less than his read of either is sure of
  const ql = levelOf(rel.long),
    qw = levelOf(rel.wide),
    al = aimLevel(aim[0] - rel.short),
    aw = aimLevel(aim[1]),
    o = lastOver;
  // (the same grid points at the same levels as the last: the same chance)
  if (o.cells === cells && o.ql === ql && o.qw === qw && o.al === al && o.aw === aw) return o.p;
  for (const { i, w, wt } of cells) if (w) p += wt * chanceAt(i, w, ql, qw, al, aw);
  o.cells = cells;
  o.ql = ql;
  o.qw = qw;
  o.al = al;
  o.aw = aw;
  o.p = p;
  return p;
}
/** The last chance `chanceOver` worked out, and what it was worked out at. */
const lastOver = { cells: null as Cells | null, ql: -1, qw: -1, al: -1, aw: -1, p: 0 };
/** The grain an aim is read to (m), and how many grains either side of the middle of the ring. */
const AIM_GRAIN = 0.002,
  AIM_SPAN = 512;
const aimLevel = (x: number) =>
  Math.max(0, Math.min(2 * AIM_SPAN, Math.round(x / AIM_GRAIN) + AIM_SPAN));
const aimAt = (level: number) => (level - AIM_SPAN) * AIM_GRAIN;

/**
 * The chance a shot goes in: the share of his release spread (`rel`), around where he puts it
 * (`windowOf`), that lands where throws go in: along the window, its width where it is
 * (between the points it was found at, the line between them), and the throws long or short of it
 * that go in anyway. What the shooter, and everyone reading the shot, expect of it; the shot
 * itself is the one flight his release gives it.
 */
export function makeChance(from: [number, number, number], rim: [number, number], rel: Release) {
  // (let go from behind the glass, into the back of it or the arm: dead, as the flight has it)
  if (deadFrom(from, rim)) return 0;
  // (the same release read against one hand after another: its grid points found once)
  const l = lastCells;
  if (
    !(
      l.from[0] === from[0] &&
      l.from[1] === from[1] &&
      l.from[2] === from[2] &&
      l.rim[0] === rim[0] &&
      l.rim[1] === rim[1] &&
      l.loft === rel.loft &&
      l.bank === rel.bank
    )
  )
    lastCells = {
      from: [from[0], from[1], from[2]],
      rim: [rim[0], rim[1]],
      loft: rel.loft,
      bank: rel.bank,
      cells: cellsOf(from, rim, rel.loft, rel.bank),
      aim: aimIn(windowOf(from, rim, rel.loft, rel.bank)),
    };
  return chanceOver(lastCells.cells, rel, lastCells.aim);
}
/** Whether a shot let go from `from` can only end dead (`Marks.dead`), as the flight has it:
 *  from behind the back of the glass and within its width, where any way up goes into the back
 *  of it or the arm. Let go wide of the glass behind it, or under the ring or the glass's edge in
 *  front of its back, it can still go in, and the windows read it. */
export function deadFrom(from: readonly [number, number, number], rim: readonly [number, number]) {
  const sx = Math.sign(rim[0]) || 1;
  return (
    (from[0] - rim[0]) * sx > BOARD_GAP + BOARD_T &&
    Math.abs(from[2] - rim[1]) < BOARD_HALF + BALL_R
  );
}
/** Where a shot is aimed in the windows' own terms (long, and to the side before `mirror`): the
 *  middle of its blended window, as the flight aims it (`aimOf`). */
const aimIn = (w: Window): [number, number] => (w ? [w.aim[0], w.aim[1]] : [0, 0]);
let lastCells: {
  from: [number, number, number];
  rim: [number, number];
  loft: number;
  bank: boolean;
  cells: Cells;
  aim: [number, number];
} = { from: [NaN, NaN, NaN], rim: [NaN, NaN], loft: NaN, bank: false, cells: [], aim: [0, 0] };
/** `makeChance` in one grid point's window (cell `i` of the table). */
/** The spreads `chanceOver` works chances out at (m): from the narrowest, each this much wider. */
const SPREAD_MIN = 0.002,
  SPREAD_STEP = 1.01,
  SPREAD_LEVELS = 1024;
let SPREADS: Float64Array | null = null;
/** The level nearest a spread (to the nearer of the two either side of it, by ratio). */
function levelOf(spread: number) {
  if (!SPREADS) {
    SPREADS = new Float64Array(SPREAD_LEVELS);
    for (let q = 0; q < SPREAD_LEVELS; q++) SPREADS[q] = SPREAD_MIN * DM.pow(SPREAD_STEP, q);
  }
  let lo = 0,
    hi = SPREAD_LEVELS - 1;
  if (spread <= SPREADS[0]) return 0;
  if (spread >= SPREADS[hi]) return hi;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (SPREADS[m] <= spread) lo = m;
    else hi = m;
  }
  return spread * spread < SPREADS[lo] * SPREADS[hi] ? lo : hi;
}
/** A cell's chance at spread levels `ql` along and `qw` across (`chanceOver`). */
function chanceAt(
  i: number,
  w: NonNullable<Window>,
  ql: number,
  qw: number,
  al: number,
  aw: number,
) {
  // the long miss and the wide one are apart: the window cut in slices along it, the chance is
  // each slice's share of the long misses times the share of the wide ones its band takes in
  // there, each part kept by its own spread and aim
  const a = sharesAt(ALONG, (i * SPREAD_LEVELS + ql) * AIM_LEVELS + al, w, ql, al, alongOf),
    c = sharesAt(ACROSS, (i * SPREAD_LEVELS + qw) * AIM_LEVELS + aw, w, qw, aw, acrossOf),
    av = ALONG.vals,
    cv = ACROSS.vals;
  let p = 0;
  for (let k = 0, n = w.open * SLICE_PARTS; k < n; k++) p += av[a + k] * cv[c + k];
  return p;
}
/** Each slice's share of the misses long and short at spread `sl` around the aim `mid`
 *  (`sliceAt`), written at `at`. */
function alongOf(w: NonNullable<Window>, sl: number, mid: number, out: Float32Array, at: number) {
  const cuts = cutsOf(w);
  for (let k = 0, n = w.open * SLICE_PARTS; k < n; k++) {
    const c = k * CUT_WIDTH;
    out[at + k] = phi((cuts[c + 1] - mid) / sl) - phi((cuts[c] - mid) / sl);
  }
}
/** Each slice's share of the misses either side at spread `sw` around the aim `aim`: its run and
 *  the runs apart from it at its middle (`sliceAt`), written at `at`. */
function acrossOf(w: NonNullable<Window>, sw: number, aim: number, out: Float32Array, at: number) {
  const share = (a: number, b: number) => (b > a ? phi((b - aim) / sw) - phi((a - aim) / sw) : 0),
    cuts = cutsOf(w);
  for (let k = 0, n = w.open * SLICE_PARTS; k < n; k++) {
    const c = k * CUT_WIDTH;
    let p = share(cuts[c + 2], cuts[c + 3]);
    for (let s = c + 4; s < c + CUT_WIDTH; s += 2) p += share(cuts[s], cuts[s + 1]);
    out[at + k] = p;
  }
}
/**
 * A cell's slice shares at a spread level, kept in a fixed table of slots (`chanceAt`): each key
 * has one slot it can be kept in, and a key worked out there takes it over. The table is fixed,
 * so what is kept is the same whenever it was worked out. Returns where in `vals` they start.
 */
function sharesAt(
  c: Shares,
  key: number,
  w: NonNullable<Window>,
  q: number,
  aim: number,
  work: (
    w: NonNullable<Window>,
    spread: number,
    aim: number,
    out: Float32Array,
    at: number,
  ) => void,
) {
  const lo = key >>> 0,
    hi = Math.floor(key / 4294967296),
    slot =
      (Math.imul(lo ^ Math.imul(hi, 0x85ebca6b), 0x9e3779b1) >>> (32 - SHARE_BITS)) &
      (SHARE_SLOTS - 1),
    at = slot * SHARE_WIDTH;
  if (c.keys[slot] !== key) {
    work(w, SPREADS![q], aimAt(aim), c.vals, at);
    c.keys[slot] = key;
  }
  return at;
}
type Shares = { keys: Float64Array; vals: Float32Array };
/** The aims a share is kept for (`aimLevel`). */
const AIM_LEVELS = 2 * AIM_SPAN + 1;
/** How many cells' shares are kept, each `SHARE_WIDTH` numbers. */
const SHARE_BITS = 12,
  SHARE_SLOTS = 1 << SHARE_BITS,
  SHARE_WIDTH = ROWS * SLICE_PARTS;
const shares = (): Shares => ({
    keys: new Float64Array(SHARE_SLOTS).fill(-1),
    vals: new Float32Array(SHARE_SLOTS * SHARE_WIDTH),
  }),
  ALONG = shares(),
  ACROSS = shares();
