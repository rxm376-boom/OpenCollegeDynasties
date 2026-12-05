// The body layer both sports' live engines stand on. A player's body is worked out once from what
// he is (height, weight, wingspan, and the ratings for strength, speed, first step, agility,
// lateral quickness, vertical, awareness and stamina) and then lives every tick: it moves within
// what its legs allow in the direction it faces (a backpedal and a slide are slower than a run,
// turning the hips takes time, a plant costs speed by weight against the footing), it sees the
// others a reaction time late, it trades momentum when it runs into someone and can lose its
// balance, it can be locked up with one or more others in an engagement that moves by who pushes
// harder, and it tires with effort and contact.
//
// Everything is in the sport's own length unit (`Field.unit` metres to one unit) and seconds, and
// uses only + - * / sqrt and det-math, so every device plays the same. Every number below is a
// physical fact about people (how fast they run, how high they jump, how hard they can push) and
// never a correction to make a league's totals land.
import * as DM from '../det-math';
import { TICK } from './core';
import {
  clamp,
  heading,
  len,
  PI,
  roll,
  toLocal,
  wrap,
  type Build,
  type Luck,
  type Mover,
} from './run';

export const G = 9.81; // @measure

/** The ground a sport plays on and its length unit. */
export type Field = {
  /** Metres to one of the sport's units (1 for basketball, 0.9144 for football's yards). */
  unit: number;
  /** Grip: the most horizontal force the feet hold as a share of body weight (1 dry hardwood,
   *  about 1.3 dry grass in cleats, less when wet). */
  footing: number;
};

/** What a player is, in plain units and 0–99 ratings. */
export type BodyInputs = {
  /** Inches. */
  height: number;
  /** Pounds. */
  weight: number;
  /** Inches, fingertip to fingertip. */
  wingspan: number;
  strength: number;
  speed: number;
  /** Getting going: acceleration from a standstill. */
  firstStep: number;
  /** Changing direction: plants, cuts and turning the body. */
  agility: number;
  /** Moving across and backward: slides, backpedals, flipping the hips. */
  lateral: number;
  vertical: number;
  /** Reading the play: how soon he reacts and how far ahead he reads. */
  awareness: number;
  stamina: number;
};

/** What a body can do, fixed for the game. Lengths in the sport's unit, time in seconds. */
export type Physique = Build & {
  /** Kilograms, for momentum. */
  kg: number;
  /** Standing reach: the fingertips of a raised hand. */
  reach: number;
  /** Arm length from the shoulder, for how far a hand gets from the body. */
  arm: number;
  /** Top speed going backward and going across, facing one way. */
  backpedal: number;
  slide: number;
  /** The hardest a plant stops or turns him (unit/s²), before footing. */
  plant: number;
  /** Takeoff speed of his best standing jump (unit/s), and of a running one. */
  spring: number;
  springRun: number;
  /** Ticks from seeing something to moving on it, and how far ahead he reads (0–1). */
  react: number;
  read: number;
  /** The most force his legs and core can put into another body, as a share of his weight. */
  power: number;
  /** How much a hit can change his speed (unit/s) before he loses his balance. */
  steady: number;
  /** How quickly he tires (1 average) and gets his wind back. */
  drain: number;
  recover: number;
};

/** A body as it lives in the game: its physique and what is happening to it now. */
export type BodyState = {
  /** 1 on balance, falling at `FALL`, stumbling under `STUMBLE`. */
  balance: number;
  /** The most his job asks of his legs, unit/s: a kicker trailing his coverage jogs. Unset:
   *  all his legs have. Every law of his legs, in play and in any read of him, keeps to it; what
   *  he spends is still his speed against his own top (`tire`). */
  jobPace?: number;
  /** 1 fresh, 0 spent. */
  energy: number;
  /** What he is showing the others this tick (a fake, a shot, a cut); the sport names the codes,
   *  0 is nothing. */
  signal: number;
  /** Speed the bodies he has run into or been run into by knocked into him that his legs have
   *  not yet taken up (unit/s): his plant takes it up a tick at a time (`settle`), so one hit
   *  passes and a body that keeps coming adds up past what he stands. */
  shoved: number;
};

export type Body = Mover & Physique & BodyState;

/** The balance under which a body stumbles, and under which it goes down. @measure */
export const STUMBLE = 0.55;
export const FALL = 0.2; // @measure

// ---------------------------------------------------------------------------------------------
// Building a body

/** Inches and pounds in metres and kilograms. @measure */
const IN = 0.0254,
  LB = 0.4536;

/** The top of the rating scale. @scale */
export const RATING_TOP = 99;
/** A rating's place on the scale, 0 at its bottom to 1 at its top. */
export const share = (k: number) => clamp(k, 0, RATING_TOP) / RATING_TOP;
/** A measure that runs from `lo` for the bottom of the scale to `hi` for its top (`share`). */
export const across = (m: readonly [number, number], k: number) => m[0] + (m[1] - m[0]) * share(k);
/** What college players measure, the slowest body on the field to the quickest (the facts
 *  above): a man's ratings put him on them. A speed rating runs from the bottom of the scale
 *  (below any player) to the quickest man in the game at 22.8 mph, so the average starter runs:
 *  tackles and guards (about 60) 16.5 mph, ends and quarterbacks (about 73) 18.5, tight ends
 *  (about 77) 19, backers (about 80) 20, safeties (about 83) 20.3, and backs, receivers and
 *  corners (about 86) 20.7. @measure */
export const SPRINT = [3, 10.2] as const, // top speed, m/s
  START = [8, 14] as const, // first step from a stand, m/s²
  PLANT = [7, 12] as const, // a hard plant, m/s²
  HIPS = [9, 14] as const, // a hip turn, rad/s
  SLIDE = [0.4, 0.56] as const, // a slide, of his sprint
  BACKPEDAL = [0.5, 0.65] as const, // a backpedal, of his sprint
  LEAP = [18, 41] as const, // a standing vertical, inches
  REACT = [0.3, 0.1] as const, // a simple reaction, s
  STRENGTH = [0.55, 1] as const, // his strength, a share of the strongest man's
  STEADY = [0.9, 1.5] as const, // the jolt he stands on his feet at his weight, m/s
  STAMINA = [1.5, 0.5] as const; // how fast he tires, of an average body's
/** A running jump goes this much higher than a standing one. @measure */
const RUN_JUMP = 1.15;
/** Standing reach: these shares of his height and his wingspan. @measure */
const REACH_HEIGHT = 0.85,
  REACH_SPAN = 0.45;
/** How much more jolt a body stands for every pound over the middle weight, m/s. @measure */
const STEADY_LB = 0.002;
/** The middle of the game's bodies: the weight (lb) its build is reckoned against. @scale */
const MID_LB = 200;

/** Ticks from seeing something to moving on it, from 0.3 s for the slowest mind to 0.1 s. */
export const reactTicks = (awareness: number) => Math.round(across(REACT, awareness) / TICK);

/**
 * A physique from what a player is. Facts about people it rests on: standing reach is about 85%
 * of height plus 45% of wingspan; football players top out between 7 and 10.3 m/s (a lineman's
 * 17 mph to a burner's 23) and reach it on the curve v = top·(1 − e^(−t/τ)) with τ about 0.7 to
 * 0.8 s, which is what puts a 40 between 4.3 and 5.3 seconds and a 10-yard split near 1.6, so
 * they get going at 8 to 14 m/s² from a standstill; a defensive slide runs at 40% to 56% of a sprint and a backpedal at
 * 50% to 65%; a hard plant stops a body at 7 to 12 m/s² and never more than the footing holds;
 * standing verticals run from 18 to 41 inches and a running jump adds about 15%; simple reaction
 * times run from 0.1 to 0.3 seconds.
 */
/** How far in from the fingertips of his span his shoulder joint sits, a share of his height:
 *  half his chest's width. @measure */
export const ARM_OFF_HEIGHT = 0.13;
export function physique(i: BodyInputs, f: Field): Physique {
  const u = 1 / f.unit,
    kg = i.weight * LB,
    h = i.height * IN,
    power = across(STRENGTH, i.strength),
    // the measures run from the slowest college body to the quickest, and his ratings put him
    // on them as he is, his build and all: a lineman's weight is already in his speed and his
    // first step, so nothing scales them by weight again
    top = across(SPRINT, i.speed),
    vertical = across(LEAP, i.vertical) * IN,
    spring = Math.sqrt(2 * G * vertical);
  return {
    height: h * u,
    // (his half width at the shoulders: his frame, and his bulk on it) @measure
    radius: (0.135 + 0.155 * Math.sqrt(i.weight / MID_LB)) * u, // @measure
    mass: i.weight,
    kg,
    top: top * u,
    accel: across(START, i.firstStep) * u,
    turn: across(HIPS, i.agility),
    reach: (REACH_HEIGHT * i.height + REACH_SPAN * i.wingspan) * IN * u,
    arm: (i.wingspan / 2 - i.height * ARM_OFF_HEIGHT) * IN * u,
    backpedal: top * across(BACKPEDAL, i.lateral) * u,
    slide: top * across(SLIDE, i.lateral) * u,
    plant: across(PLANT, i.agility) * u,
    spring: spring * u,
    springRun: Math.sqrt(2 * G * vertical * RUN_JUMP) * u,
    react: reactTicks(i.awareness),
    read: share(i.awareness),
    power,
    steady: (across(STEADY, i.strength) + (i.weight - MID_LB) * STEADY_LB) * u,
    drain: across(STAMINA, i.stamina),
    recover: across([STAMINA[1], STAMINA[0]], i.stamina),
  };
}

export const freshState = (): BodyState => ({ balance: 1, energy: 1, signal: 0, shoved: 0 });

// ---------------------------------------------------------------------------------------------
// Fatigue: one curve for everything a tired body does worse

/**
 * How much of his body he has left: 1 fresh, falling off evenly with what he has spent, to 70%
 * when spent. Speed, first step, jump, plants and strength scale by it, and reaction slows by it.
 */
export function freshness(b: BodyState) {
  return 1 - 0.3 * clamp(1 - b.energy, 0, 1); // @measure: to 70% spent
}
/** How unsteady he is: 1 on balance, down to 40% speed and power while stumbling. */
export const steadiness = (b: BodyState) =>
  b.balance >= STUMBLE ? 1 : 0.4 + 0.6 * clamp((b.balance - FALL) / (STUMBLE - FALL), 0, 1); // @measure: down to 40%

/**
 * Energy spent over one tick: effort from 0 (standing) to 1 (all out), squared so a sprint costs
 * far more than a jog, plus the work of contact (0–1). A full-effort minute costs an average body
 * about 13% of its energy.
 */
/** What a second all out costs an average body (about 13% a minute), all in contact on top of
 *  that, and what a second standing or walking gives back; walking is under this effort. @measure */
const ALL_OUT = 0.13 / 60,
  CONTACT_COST = 0.004,
  WIND_BACK = 0.0006,
  WALKING = 0.2;
export function tire(b: Body, effort: number, contact = 0) {
  const e = clamp(effort, 0, 1),
    c = clamp(contact, 0, 1);
  b.energy = clamp(b.energy - TICK * b.drain * (ALL_OUT * e * e + CONTACT_COST * c * c), 0, 1);
  // getting the wind back when the play lets him: standing, walking
  if (e < WALKING && c === 0) b.energy = clamp(b.energy + TICK * WIND_BACK * b.recover, 0, 1);
}
/**
 * Getting the reserve back while he is not working: the body refuels its quick-burning fuel on a
 * clock, half of what he is missing back in about half a minute for an average body (sooner the
 * fitter he is), whether he stands in the huddle or sits on the bench. So the time between snaps
 * gives a man on the field part of his last snap back, and a series on the bench all of it.
 */
export function rest(b: BodyState & { recover: number }, seconds: number) {
  b.energy = clamp(1 - (1 - b.energy) * DM.pow(2, -(seconds * b.recover) / 30), 0, 1); // @measure: half back in half a minute
}

/** Balance comes back on its own, quicker for the agile and strong, and his legs take up the
 *  shove in him as fast as his plant does on this footing. */
export function settle(b: Body, f: Field) {
  if (b.balance < 1) b.balance = Math.min(1, b.balance + TICK * (0.9 + b.turn * 0.04)); // @measure: balance back in about a second
  if (b.shoved > 0) b.shoved = Math.max(0, b.shoved - plantOf(b, f) * TICK);
}
/** The balance a knock of `dv` costs a body still carrying `shoved` of earlier knocks his legs
 *  have not taken up, against the `stands` he takes in one go: what the two together go past
 *  it by, less what the earlier ones already cost him. */
export function shoveLoss(shoved: number, dv: number, stands: number) {
  return (Math.max(0, shoved + dv - stands) - Math.max(0, shoved - stands)) / (2 * stands);
}

// ---------------------------------------------------------------------------------------------
// Moving

/** The fastest he can go in a direction relative to where he faces (radians, 0 ahead): an
 *  ellipse between his run, his slide and his backpedal. */
export function capToward(b: Physique, rel: number) {
  // facing it: his run (the same as the ellipse gives, without the trigonometry)
  if (rel === 0) return 1 / Math.sqrt(1 / (b.top * b.top));
  const c = DM.cos(rel),
    s = DM.sin(rel),
    f = c >= 0 ? b.top : b.backpedal;
  return 1 / Math.sqrt((c * c) / (f * f) + (s * s) / (b.slide * b.slide));
}

/**
 * One tick of the legs: the body works toward a wanted velocity (unit/s) and turns toward a facing
 * (where it is going when none is given). How fast it may go depends on which way it faces, so
 * going back the other way means turning the hips first; speeding up comes easy from a standstill
 * and harder near top speed; slowing down and turning use a plant, which the footing caps; a tired
 * or stumbling body gets less of all of it.
 */
/** How fast the body turns, radians a second: slower at speed (the hips swing a moving body
 *  less) and tired or off balance. */
export function spinRate(b: Body) {
  return b.turn * (1 - 0.5 * clamp(len(b.vx, b.vz) / b.top, 0, 1)) * freshness(b) * steadiness(b); // @measure: half as quick at his top
}
/** His legs' push to speed up at speed v, unit/s a second: easy from a standstill, harder near
 *  his top speed (never under an eighth of it), as tired or unsteady as he is. The one law of
 *  speeding up: `stride` runs on it, and so does every read of how soon a man gets somewhere
 *  (`runTime`, `timeTo`). */
/** The least of his first step his legs push with at any speed: an eighth. @measure */
const LEG_FLOOR = 1 / 8;
export function legPush(b: Physique & BodyState, v: number) {
  return Math.max(b.accel * LEG_FLOOR, b.accel * (1 - v / b.top)) * freshness(b) * steadiness(b);
}
/** The fastest his legs take him straight ahead now, as tired or unsteady as he is. */
export const topOf = (b: Physique & BodyState) =>
  Math.min(b.top * freshness(b) * steadiness(b), b.jobPace ?? Infinity);
/** The most the feet push or plant against the ground, unit/s a second (`Field.footing`). */
export const gripOf = (f: Field) => (f.footing * G) / f.unit;
export function stride(b: Body, wx: number, wz: number, face: number | null, f: Field) {
  // (his freshness and steadiness once for the tick, in the same order every law here takes
  // them: `spinRate`, `legPush`)
  strideAt(b, wx, wz, face, f, freshness(b), steadiness(b));
}
/** `stride` with his freshness and steadiness already taken (`fr`, `st`): the same tick. A copy
 *  of him run on for a read keeps them all the way, as nothing in a stride tires or unsteadies
 *  him. */
function strideAt(
  b: Body,
  wx: number,
  wz: number,
  face: number | null,
  f: Field,
  fr: number,
  st: number,
  // (the footing's grip and his speed now, when the caller has them already)
  grip = gripOf(f),
  v = len(b.vx, b.vz),
) {
  const fresh = fr * st,
    want = len(wx, wz);
  // the body turns first (all the way round to it, when the turn is in his reach this tick)
  const way = want > 0 ? heading(wx, wz) : 0,
    goal = face ?? (want > 0.4 / f.unit ? way : b.facing), // @measure: past a shuffle he faces his way
    spin = b.turn * (1 - 0.5 * clamp(v / b.top, 0, 1)) * fr * st,
    d = wrap(goal - b.facing),
    most = spin * TICK;
  b.facing = Math.abs(d) <= most ? wrap(goal) : wrap(b.facing + clamp(d, -most, most));
  // what the legs allow that way now
  if (want > 0) {
    const cap = Math.min(capToward(b, wrap(way - b.facing)) * fresh, b.jobPace ?? Infinity);
    if (want > cap) {
      wx *= cap / want;
      wz *= cap / want;
    }
  }
  let dx = wx - b.vx,
    dz = wz - b.vz;
  // split the change along and across the way he is going
  let along = 0,
    across = 0,
    ux = 0,
    uz = 0;
  if (v > 1e-6) {
    ux = b.vx / v;
    uz = b.vz / v;
    along = dx * ux + dz * uz;
    across = -dx * uz + dz * ux;
  }
  const go = Math.max(b.accel * LEG_FLOOR, b.accel * (1 - v / b.top)) * fr * st,
    stop = Math.min(b.plant * fresh, grip);
  if (v > 1e-6) {
    along = clamp(along, -stop * TICK, Math.min(go, grip) * TICK);
    across = clamp(across, -stop * TICK, stop * TICK);
    dx = along * ux - across * uz;
    dz = along * uz + across * ux;
  } else {
    const a = len(dx, dz),
      top = Math.min(go, grip) * TICK;
    if (a > top) {
      dx *= top / a;
      dz *= top / a;
    }
  }
  b.vx += dx;
  b.vz += dz;
  b.x += b.vx * TICK;
  b.z += b.vz * TICK;
}

/** The most his plant changes his speed or his way, unit/s a second, as his legs and the
 *  footing allow. */
export const plantOf = (b: Body, f: Field) =>
  Math.min(b.plant * freshness(b) * steadiness(b), (f.footing * G) / f.unit);
/** The speed he can still stop from over a distance with a plant: this tick he moves on at it
 *  (`stride`), and each tick after his plant takes its share off before he moves on, so from s he
 *  covers s·TICK/2 + s²/2a in all. */
export const stopSpeed = (b: Body, d: number, f: Field) => {
  const a = plantOf(b, f);
  return a * (Math.sqrt((TICK * TICK) / 4 + (2 * Math.max(0, d)) / a) - TICK / 2); // @measure: braking
};
/** How far he runs on before he stands from his top speed with a plant (`stopSpeed`'s ground):
 *  a spot a man runs through rather than to lies at least this far past where he aims. */
export const stopRoom = (b: Body, f: Field) => {
  const a = plantOf(b, f);
  return (b.top * TICK) / 2 + (b.top * b.top) / (2 * a);
};
/** Goes to a point and arrives stopped. */
export function goTo(b: Body, tx: number, tz: number, want: number, face: number | null, f: Field) {
  const dx = tx - b.x,
    dz = tz - b.z,
    d = len(dx, dz),
    near = ARRIVED / f.unit;
  const s = d < near ? 0 : Math.min(want, stopSpeed(b, d, f));
  stride(b, d < near ? 0 : (dx / d) * s, d < near ? 0 : (dz / d) * s, face, f);
}
/** Goes to a moving point and arrives moving with it. */
export function goWith(
  b: Body,
  tx: number,
  tz: number,
  tvx: number,
  tvz: number,
  want: number,
  face: number | null,
  f: Field,
) {
  const dx = tx - b.x,
    dz = tz - b.z,
    d = len(dx, dz),
    near = ARRIVED / f.unit,
    close = d < near ? 0 : Math.min(want, stopSpeed(b, d, f));
  stride(
    b,
    tvx + (d < near ? 0 : (dx / d) * close),
    tvz + (d < near ? 0 : (dz / d) * close),
    face,
    f,
  );
}

/**
 * How many seconds he needs to get to a point from where he is, moving as he is: his reaction,
 * then his legs' time given in closed form (`legsTime`). Held to a pace (`want`), he runs it no
 * faster. What the AI uses to decide who gets somewhere first, and what a defender's chances rest
 * on. `within`: till he is that near the point (his hands' or arms' reach of it). `most` is kept
 * for the reads that ask only whether he is there by then; the answer is exact either way.
 */
export function timeTo(
  b: Body,
  x: number,
  z: number,
  f: Field,
  react = true,
  want = Infinity,
  within = 0,
  _most = Infinity,
) {
  const start = react ? b.react * TICK : 0,
    d = len(x - b.x, z - b.z);
  if (d < Math.max(ARRIVED / f.unit, within)) return start;
  return start + legsTime(b, x, z, f, d, want, within);
}
/**
 * Whether his legs might get him to a point within `t` seconds from now (no reaction): no
 * farther than his top speed (or the speed he has, if more) covers in that time and the tick
 * his stride moves him on. A bound only, never short of his given time there (`timeTo`), to
 * keep from working that out for a point he can't make: false means he can't; true that he
 * might. `within`: getting that near it.
 */
export function mightReach(b: Body, x: number, z: number, t: number, f: Field, within = 0) {
  const top = Math.max(b.top * freshness(b) * steadiness(b), len(b.vx, b.vz));
  return len(x - b.x, z - b.z) - Math.max(ARRIVED / f.unit, within) <= top * (t + TICK);
}
/**
 * How long his legs take to get him to a point and set there at `want`, given in closed form,
 * never his legs played forward: what he has going away from it killed first (as `legsTime`),
 * then his run at it (`runFar`) to the speed his plant stops him from in the room left
 * (`plantOf`), then the stop. A man coming at it faster than he can stop in that room runs
 * past it, stops, and comes back to it the same way. `within`: getting set that near it.
 */
export function setTime(
  b: Body,
  x: number,
  z: number,
  f: Field,
  want = Infinity,
  within = 0,
): number {
  const d = len(x - b.x, z - b.z),
    near = Math.max(SET_AT / f.unit, within);
  if (d < near) return 0;
  const fresh = freshness(b) * steadiness(b),
    grip = gripOf(f),
    top = Math.max(1e-6, Math.min(want, b.top * fresh, b.jobPace ?? Infinity)), // @code: never none
    acc = Math.max(1e-6, b.accel * fresh), // @code: never none
    turn = Math.max(1e-6, Math.min(Math.max(b.accel, b.plant) * fresh, grip)), // @code: never none
    stop = Math.max(1e-6, plantOf(b, f)), // @code: never none
    along = (b.vx * (x - b.x) + b.vz * (z - b.z)) / d,
    away = Math.max(0, -along),
    kill = away / turn,
    room = d + (away * away) / (2 * turn),
    v0 = Math.max(0, along),
    // (his stop is at the point itself, as `goTo` brakes for it: he is set on it once he is
    // within `near` of it, the last of the stop, `near` long, still to come)
    tail = Math.sqrt((2 * near) / stop);
  // coming at it too fast to stop in the room: past it, stopped, and back
  if ((v0 * v0) / (2 * stop) >= room) {
    const past = (v0 * v0) / (2 * stop) - room;
    return kill + v0 / stop + Math.max(0, runStop(top, acc, stop, 0, past, grip, b.top) - tail);
  }
  const t = brakeAt(top, acc, stop, v0, room, grip, b.top),
    brake = runSpeed(top, acc, v0, t, grip, b.top) / stop;
  return kill + t + Math.max(0, brake - tail);
}
/** Seconds a run from `v0` that comes to a stop at its end takes over `d`: on (`runFar`) till
 *  the speed it has is all the plant (`stop`) takes off in the ground left (`brakeAt`), then the
 *  stop. */
function runStop(
  top: number,
  acc: number,
  stop: number,
  v0: number,
  d: number,
  grip: number,
  full: number,
) {
  if (d <= 0) return 0;
  const t = brakeAt(top, acc, stop, v0, d, grip, full);
  return t + runSpeed(top, acc, v0, t, grip, full) / stop;
}
/** When a run from `v0` to a stop `d` on puts his plant down: halved till the run and its stop
 *  fill the ground. */
function brakeAt(
  top: number,
  acc: number,
  stop: number,
  v0: number,
  d: number,
  grip: number,
  full: number,
) {
  let lo = 0,
    hi = runFor(top, acc, v0, d, grip, full);
  // @code: halved to well inside a tick
  for (let i = 0; i < 24; i++) {
    const t = (lo + hi) / 2,
      v = runSpeed(top, acc, v0, t, grip, full);
    if (runFar(top, acc, v0, t, grip, full) + (v * v) / (2 * stop) > d) hi = t;
    else lo = t;
  }
  return lo;
}
/**
 * How far short of a point he still is `t` seconds into his run to set there (`setTime`), given
 * in closed form as it reads it: what he has going away killed first, his run, then his stop.
 * 0 once he is set on it.
 */
export function setLeft(b: Body, x: number, z: number, f: Field, want: number, t: number) {
  const d = len(x - b.x, z - b.z);
  if (d < ARRIVED / f.unit) return 0;
  const fresh = freshness(b) * steadiness(b),
    grip = gripOf(f),
    top = Math.max(1e-6, Math.min(want, b.top * fresh, b.jobPace ?? Infinity)), // @code: never none
    acc = Math.max(1e-6, b.accel * fresh), // @code: never none
    turn = Math.max(1e-6, Math.min(Math.max(b.accel, b.plant) * fresh, grip)), // @code: never none
    stop = Math.max(1e-6, plantOf(b, f)), // @code: never none
    along = (b.vx * (x - b.x) + b.vz * (z - b.z)) / d,
    away = Math.max(0, -along),
    kill = away / turn;
  if (t <= kill) return d + away * t - (turn * t * t) / 2;
  const room = d + (away * away) / (2 * turn),
    v0 = Math.max(0, along),
    s = t - kill;
  // coming at it too fast to stop in the room: by it and stopping, then back
  if ((v0 * v0) / (2 * stop) >= room) {
    const by = Math.min(s, v0 / stop);
    if (s <= by) return Math.abs(room - (v0 * by - (stop * by * by) / 2));
    const past = (v0 * v0) / (2 * stop) - room;
    return setLeftOn(top, acc, stop, 0, past, s - by, grip, b.top);
  }
  return setLeftOn(top, acc, stop, v0, room, s, grip, b.top);
}
function setLeftOn(
  top: number,
  acc: number,
  stop: number,
  v0: number,
  d: number,
  s: number,
  grip: number,
  full: number,
) {
  const t1 = brakeAt(top, acc, stop, v0, d, grip, full);
  if (s <= t1) return Math.max(0, d - runFar(top, acc, v0, s, grip, full));
  const v1 = runSpeed(top, acc, v0, t1, grip, full),
    tb = Math.min(s - t1, v1 / stop);
  return Math.max(0, d - runFar(top, acc, v0, t1, grip, full) - v1 * tb + (stop * tb * tb) / 2);
}
/** Near enough a spot to be set on it, metres. */
export const SET_AT = 0.1; // @measure
/**
 * The read of how long his legs take to a point is given, in closed form, never his legs played
 * forward (the play's own legs, `stride`, are the real thing): what he has going away from the
 * point he kills first at his plant, carried on back meanwhile; what he has going across it his
 * legs turn as they speed him up, at no cost; then he runs at it, his first step fading as he
 * nears his top speed (accel × (1 − v ⁄ top)), all of it as fresh and steady as he is and no
 * quicker than the footing holds, no faster than he wants (`want`). `within`: getting that near.
 */
function legsTime(
  b: Body,
  x: number,
  z: number,
  f: Field,
  d: number,
  want: number,
  within: number,
) {
  const fresh = freshness(b) * steadiness(b),
    grip = gripOf(f),
    top = Math.max(1e-6, Math.min(want, b.top * fresh, b.jobPace ?? Infinity)), // @code: never none
    acc = Math.max(1e-6, b.accel * fresh), // @code: never none
    plant = Math.max(1e-6, Math.min(Math.max(b.accel, b.plant) * fresh, grip)), // @code: never none
    along = (b.vx * (x - b.x) + b.vz * (z - b.z)) / d,
    away = Math.max(0, -along),
    kill = away / plant,
    back = (away * away) / (2 * plant);
  return kill + runFor(top, acc, Math.max(0, along), d - within + back, grip, b.top);
}
/** Where a man going (vx, vz) from (x0, z0) is `t` seconds into a straight run at (x, z), given
 *  in closed form as `legsTime` reads it (what he has going away killed at his plant first, then
 *  the run), stopping there: x, z. `out[0]`, when asked: the speed he has along the way to it
 *  then, less than none while what he had going away is not yet killed (he is still going away
 *  from it). */
export function runToward(
  b: Body,
  x0: number,
  z0: number,
  vx: number,
  vz: number,
  x: number,
  z: number,
  t: number,
  f: Field,
  want = Infinity,
  out?: [number],
): [number, number] {
  const d = len(x - x0, z - z0);
  if (out) out[0] = len(vx, vz);
  if (d < ARRIVED / f.unit || t <= 0) return [x0, z0];
  const fresh = freshness(b) * steadiness(b),
    grip = gripOf(f),
    top = Math.max(1e-6, Math.min(want, b.top * fresh, b.jobPace ?? Infinity)), // @code: never none
    acc = Math.max(1e-6, b.accel * fresh), // @code: never none
    plant = Math.max(1e-6, Math.min(Math.max(b.accel, b.plant) * fresh, grip)), // @code: never none
    ux = (x - x0) / d,
    uz = (z - z0) / d,
    along = vx * ux + vz * uz,
    away = Math.max(0, -along),
    kill = away / plant,
    gone =
      t <= kill
        ? -away * t + (plant * t * t) / 2
        : runFar(top, acc, Math.max(0, along), t - kill, grip, b.top) - (away * away) / (2 * plant),
    k = Math.min(d, gone);
  if (out)
    out[0] =
      t <= kill ? plant * t - away : runSpeed(top, acc, Math.max(0, along), t - kill, grip, b.top);
  return [x0 + ux * k, z0 + uz * k];
}
/** How long the push fading toward his top takes him from `v` to `vf` (`runFar`, `runSpeed`,
 *  `runFor`): ln((full − v) ⁄ (full − vf)) ⁄ k. The last two answers are kept, since a read asks
 *  the same run over and over (each tick of a run pictured, each spot on a way). */
let fadeAt = 0;
const fadeKeys = new Float64Array(8), // @code: two answers kept, four keys each
  fadeOut = new Float64Array(2);
fadeKeys.fill(NaN);
function fadeTime(v: number, full: number, vf: number, k: number) {
  for (let i = 0; i < 2; i++) {
    const j = i * 4; // @code: two answers kept, four keys each
    if (
      fadeKeys[j] === v &&
      fadeKeys[j + 1] === full &&
      fadeKeys[j + 2] === vf &&
      fadeKeys[j + 3] === k
    )
      return fadeOut[i];
  }
  const t = DM.log((full - v) / (full - vf)) / k,
    j = fadeAt * 4; // @code: two answers kept, four keys each
  fadeKeys[j] = v;
  fadeKeys[j + 1] = full;
  fadeKeys[j + 2] = vf;
  fadeKeys[j + 3] = k;
  fadeOut[fadeAt] = t;
  fadeAt = 1 - fadeAt;
  return t;
}
/**
 * How far a run from `v0` has him `t` seconds on, given in closed form on the one law of his
 * legs (`legPush`, as `stride` runs it): they push at `acc` × (1 − v ⁄ `full`), his own top
 * speed, never under their least push (`LEG_FLOOR`), and the footing holds any push to its grip
 * (`grip`); he speeds up so to `top` (all he wants, no more than `full`), then runs on at it.
 * Each stretch in its own closed form: held to the grip, then the push fading, then the least
 * push.
 */
export function runFar(
  top: number,
  acc: number,
  v0: number,
  t: number,
  grip = Infinity,
  full = top,
) {
  let v = Math.max(0, v0),
    gone = 0;
  // held to the footing's grip, the push more than it holds
  const vg = Math.min(top, acc > grip ? full * (1 - grip / acc) : 0);
  if (v < vg) {
    const tA = (vg - v) / grip;
    if (t <= tA) return v * t + (grip * t * t) / 2;
    gone = v * tA + (grip * tA * tA) / 2;
    t -= tA;
    v = vg;
  }
  // the push fading as he nears his top speed
  const vf = Math.min(top, full * (1 - LEG_FLOOR)),
    k = acc / full;
  if (v < vf) {
    const t1 = fadeTime(v, full, vf, k);
    if (t <= t1) return gone + full * t - ((full - v) * (1 - DM.exp(-k * t))) / k;
    gone += full * t1 - (vf - v) / k;
    t -= t1;
    v = vf;
  }
  // the legs' least push, as the footing holds it
  if (v < top) {
    const a2 = Math.min(acc * LEG_FLOOR, grip),
      t2 = (top - v) / a2;
    if (t <= t2) return gone + v * t + (a2 * t * t) / 2;
    gone += v * t2 + (a2 * t2 * t2) / 2;
    t -= t2;
  }
  return gone + top * t;
}
/** His speed `t` seconds into that run (`runFar`). */
export function runSpeed(
  top: number,
  acc: number,
  v0: number,
  t: number,
  grip = Infinity,
  full = top,
) {
  let v = Math.max(0, v0);
  const vg = Math.min(top, acc > grip ? full * (1 - grip / acc) : 0);
  if (v < vg) {
    const tA = (vg - v) / grip;
    if (t <= tA) return v + grip * t;
    t -= tA;
    v = vg;
  }
  const vf = Math.min(top, full * (1 - LEG_FLOOR)),
    k = acc / full;
  if (v < vf) {
    const t1 = fadeTime(v, full, vf, k);
    if (t <= t1) return full - (full - v) * DM.exp(-k * t);
    t -= t1;
    v = vf;
  }
  return Math.min(top, v + Math.min(acc * LEG_FLOOR, grip) * t);
}
/** Seconds a run from `v0` (`runFar`) takes him `d`: each phase of it given (the footing's grip
 *  and the legs' least push are even pushes, a square root), the push fading toward his top a few
 *  Newton's steps inside its own phase. */
export function runFor(
  top: number,
  acc: number,
  v0: number,
  d: number,
  grip = Infinity,
  full = top,
) {
  if (d <= 0) return 0;
  let v = Math.max(0, v0),
    t0 = 0,
    left = d;
  // held to the footing's grip, the push more than it holds
  const vg = Math.min(top, acc > grip ? full * (1 - grip / acc) : 0);
  if (v < vg) {
    const tA = (vg - v) / grip,
      dA = v * tA + (grip * tA * tA) / 2;
    if (left <= dA) return (Math.sqrt(v * v + 2 * grip * left) - v) / grip;
    t0 += tA;
    left -= dA;
    v = vg;
  }
  // the push fading as he nears his top speed
  const vf = Math.min(top, full * (1 - LEG_FLOOR)),
    k = acc / full;
  if (v < vf) {
    const t1 = fadeTime(v, full, vf, k),
      d1 = full * t1 - (vf - v) / k;
    if (left <= d1) {
      let t = Math.min(t1, (2 * left) / (v + vf));
      // @code: Newton's steps, settled well inside a tick
      for (let i = 0; i < 8; i++) {
        const e = DM.exp(-k * t),
          miss = full * t - ((full - v) * (1 - e)) / k - left;
        if (Math.abs(miss) < 1e-6) break; // @code: a micron
        t = Math.min(t1, Math.max(0, t - miss / Math.max(1e-6, full - (full - v) * e))); // @code: never none
      }
      return t0 + t;
    }
    t0 += t1;
    left -= d1;
    v = vf;
  }
  // the legs' least push, as the footing holds it
  if (v < top) {
    const a2 = Math.min(acc * LEG_FLOOR, grip),
      t2 = (top - v) / a2,
      d2 = v * t2 + (a2 * t2 * t2) / 2;
    if (left <= d2) return t0 + (Math.sqrt(v * v + 2 * a2 * left) - v) / a2;
    t0 += t2;
    left -= d2;
  }
  return t0 + left / top;
}
/** Near enough to a point to be there, metres. */
const ARRIVED = 0.02; // @measure: two centimetres
/** Facing and moving this close to straight at a point, radians and unit/s, he is running a
 *  line to it. */
export const ALIGNED = 1e-3; // @code
/** The longest a read follows a man's legs before calling the point out of his reach, ticks. */
export const LEGS_TICKS = 1800; // @code
/** A copy of a man for his legs to be run on: what his stride works from (`stride`, `capToward`,
 *  `legPush`, `freshness`, `steadiness`). */
const legsBody = {
  x: 0,
  z: 0,
  vx: 0,
  vz: 0,
  facing: 0,
  top: 0,
  accel: 0,
  turn: 0,
  plant: 0,
  slide: 0,
  backpedal: 0,
  energy: 0,
  balance: 0,
  shoved: 0,
} as Body;
/** Where his legs have him `ticks` from now going to a point to arrive there stopped (`goTo`),
 *  facing a spot as he goes (`look`, within `square` of the point: farther off, or with none,
 *  the way he goes, `faceOn`), run on a copy of him. Only for a man's own play, which his side
 *  knows (a route, a drop); a read of a man of the other side is given (`goneGiven`). */
export function goneTo(
  b0: Body,
  x: number,
  z: number,
  want: number,
  look: [number, number] | null,
  f: Field,
  ticks: number,
  square = Infinity,
): [number, number] {
  const b = legsOf(b0),
    near = ARRIVED / f.unit,
    most = Math.min(ticks, LEGS_TICKS);
  for (let k = 0; k < most; k++) {
    // there and stopped: he stays
    if (len(x - b.x, z - b.z) < near && len(b.vx, b.vz) < ALIGNED) break;
    goTo(b, x, z, want, faceOn(b, x, z, look, square), f);
  }
  return [b.x, b.z];
}
/** A man's way to a point as `goneTo` runs it, kept a tick at a time (`goneOn`): where he is
 *  after each tick of it so far, and whether he is there and stopped. */
export interface Gone {
  b: Body;
  at: number[];
  done: boolean;
}
/** A kept way (`Gone`) started afresh from where a man is now. */
export function goneFrom(g: Gone | null, b0: Body): Gone {
  const into = g ?? { b: { ...b0 }, at: [], done: false };
  legsOf(b0, into.b);
  into.at.length = 0;
  into.at.push(into.b.x, into.b.z);
  into.done = false;
  return into;
}
/** Where `goneTo` has him `ticks` from now on a kept way (`goneFrom`), run on only as far as no
 *  earlier ask has run it: the same ticks of the same legs, so asking for each tick in turn
 *  costs one stride a tick, not the whole way again. */
export function goneOn(
  g: Gone,
  x: number,
  z: number,
  want: number,
  look: [number, number] | null,
  f: Field,
  ticks: number,
  square = Infinity,
): [number, number] {
  const b = g.b,
    at = g.at,
    near = ARRIVED / f.unit,
    most = Math.min(ticks, LEGS_TICKS);
  while (!g.done && at.length / 2 <= most) {
    // there and stopped: he stays
    if (len(x - b.x, z - b.z) < near && len(b.vx, b.vz) < ALIGNED) g.done = true;
    else {
      goTo(b, x, z, want, faceOn(b, x, z, look, square), f);
      at.push(b.x, b.z);
    }
  }
  const i = Math.min(most, at.length / 2 - 1);
  return [at[i * 2], at[i * 2 + 1]];
}
/** Where a man of the other side has got `ticks` from now going to a point, no faster than
 *  `want`, given in closed form (`runToward`), never his legs played forward. */
export function goneGiven(b0: Body, x: number, z: number, want: number, f: Field, ticks: number) {
  return runToward(b0, b0.x, b0.z, b0.vx, b0.vz, x, z, ticks * TICK, f, want);
}
/** The way a man going to (x, z) faces: at `look` once within `square` of it, else the way he
 *  goes (null). */
export function faceOn(
  b: Body,
  x: number,
  z: number,
  look: [number, number] | null,
  square: number,
) {
  return look && len(x - b.x, z - b.z) < square ? heading(look[0] - b.x, look[1] - b.z) : null;
}
/** A copy of a man for his legs to be run on (`legsBody`, or `into`), as he is now: what his
 *  stride works from. */
export function legsOf(b0: Body, into: Body = legsBody) {
  const b = into;
  b.x = b0.x;
  b.z = b0.z;
  b.vx = b0.vx;
  b.vz = b0.vz;
  b.facing = b0.facing;
  b.top = b0.top;
  b.jobPace = b0.jobPace;
  b.accel = b0.accel;
  b.turn = b0.turn;
  b.plant = b0.plant;
  b.slide = b0.slide;
  b.backpedal = b0.backpedal;
  b.energy = b0.energy;
  b.balance = b0.balance;
  b.shoved = b0.shoved;
  return b;
}
/** One tick of his legs along a line (`stride` with nothing across): from `v` along it toward
 *  the speed he wants that way, speeding up by `legPush` and braking (or turning back from
 *  going the other way) by his plant, both no more than the grip holds. */
export function alongStep(b: Physique & BodyState, v: number, want: number, grip: number) {
  return stepAlong(b, v, want, grip, freshness(b), steadiness(b));
}
/** `alongStep` with his freshness and steadiness already taken (`fr`, `st`): the same step. */
export function stepAlong(
  b: Physique & BodyState,
  v: number,
  want: number,
  grip: number,
  fr: number,
  st: number,
) {
  const stop = Math.min(b.plant * fr * st, grip) * TICK,
    dv = want - v,
    push = Math.max(b.accel * LEG_FLOOR, b.accel * (1 - v / b.top)) * fr * st;
  return v + (v < 0 ? Math.min(dv, stop) : clamp(dv, -stop, Math.min(push, grip) * TICK));
}
export function runTime(
  b: Physique & BodyState,
  d: number,
  v0: number,
  want: number,
  grip: number,
  out?: [number],
) {
  const fresh = freshness(b) * steadiness(b),
    top = Math.max(1e-6, Math.min(want, b.top * fresh, b.jobPace ?? Infinity)), // @code: never none
    acc = Math.max(1e-6, b.accel * fresh), // @code: never none
    v = Math.max(0, v0);
  if (out) out[0] = v;
  if (d <= 0) return 0;
  const t = runFor(top, acc, v, d, grip, b.top);
  if (out) out[0] = runSpeed(top, acc, v, t, grip, b.top);
  return t;
}

export function brake(
  b: Physique & BodyState,
  v: number,
  d: number,
  grip: number,
  out: [number, number, number] = [0, 0, 0],
) {
  const a = Math.max(1e-6, Math.min(b.plant * freshness(b) * steadiness(b), grip)), // @code: never none
    v0 = Math.max(0, v),
    stop = (v0 * v0) / (2 * a);
  if (stop > d) {
    const v1 = Math.sqrt(v0 * v0 - 2 * a * d);
    out[0] = v1;
    out[1] = (v0 - v1) / a;
    out[2] = d;
  } else {
    out[0] = 0;
    out[1] = v0 / a;
    out[2] = stop;
  }
  return out;
}
/** How many seconds his legs take to get him from `v0` to `v1` along a line, in closed form;
 *  Infinity past what his legs reach. */
export function speedUpTime(b: Physique & BodyState, v0: number, v1: number, grip: number) {
  const fresh = freshness(b) * steadiness(b),
    top = Math.min(b.top * fresh, b.jobPace ?? Infinity),
    acc = b.accel * fresh,
    full = b.top;
  if (v0 >= v1) return 0;
  if (v1 > top || acc <= 0 || grip <= 0) return Infinity;
  // (as `runFar` runs it: held to the grip, then accel × (1 − v ⁄ his top) down to the legs'
  // least push, then that push)
  let v = Math.max(0, v0),
    t = 0;
  const vg = Math.min(v1, acc > grip ? full * (1 - grip / acc) : 0);
  if (v < vg) {
    t += (vg - v) / grip;
    v = vg;
  }
  const vf = Math.min(v1, full * (1 - LEG_FLOOR));
  if (v < vf) {
    t += (full / acc) * DM.log((full - v) / (full - vf));
    v = vf;
  }
  return t + Math.max(0, v1 - v) / Math.min(acc * LEG_FLOOR, grip);
}

/** The highest his hand reaches on a jump started now, standing or on the run. */
export function jumpReach(b: Body, f: Field, running = false) {
  const v = (running ? b.springRun : b.spring) * freshness(b) * steadiness(b);
  return b.reach + (v * v) / (2 * (G / f.unit));
}
/** His hand's height at a time after takeoff, and how long he is in the air. */
export function handAt(b: Body, t: number, f: Field, running = false) {
  const v = (running ? b.springRun : b.spring) * freshness(b) * steadiness(b),
    g = G / f.unit,
    air = (2 * v) / g;
  return t <= 0 || t >= air ? b.reach : b.reach + v * t - 0.5 * g * t * t;
}
export const airTime = (b: Body, f: Field, running = false) =>
  (2 * (running ? b.springRun : b.spring) * freshness(b) * steadiness(b)) / (G / f.unit);

// ---------------------------------------------------------------------------------------------
// Seeing: every body reads the others as they were a reaction time ago

/** The last ticks of every body: where it was, how it moved and what it showed. */
/** The trail's numbers in one flat typed array: a save copies it in one go. */
export type Trail = { at: number; n: number; d: Float64Array };
export const DEPTH = 32, // @code
  W = 5; // @code
export const trail = (n: number): Trail => ({ at: 0, n, d: new Float64Array(n * DEPTH * W) });

/** Writes this tick into the trail (call once a tick, after everyone moved). */
export function record(t: Trail, bodies: readonly (Mover & { signal?: number })[], tick: number) {
  for (let i = 0; i < t.n && i < bodies.length; i++) recordOne(t, i, bodies[i], tick);
  t.at = tick;
}
/** Writes one body's row for `tick` into the trail (`record`), leaving where it is at alone. */
export function recordOne(t: Trail, i: number, b: Mover & { signal?: number }, tick: number) {
  const o = (i * DEPTH + (tick % DEPTH)) * W;
  t.d[o] = b.x;
  t.d[o + 1] = b.z;
  t.d[o + 2] = b.vx;
  t.d[o + 3] = b.vz;
  t.d[o + 4] = b.signal ?? 0;
}
/** Fills the trail as if every body had stood where it is (a stretch's start). */
export function fill(t: Trail, bodies: readonly (Mover & { signal?: number })[], tick: number) {
  for (let k = DEPTH - 1; k >= 0; k--) record(t, bodies, tick - k);
}

/** A picture of a body: where and how fast, his signal, and how many ticks old what it was drawn
 *  from is (`age`: what the eyes saw that long ago, carried on to now; none, as he is now). */
export type Seen = {
  x: number;
  z: number;
  vx: number;
  vz: number;
  signal: number;
  age?: number;
  /** For a picture kept from a look a while ago: how many of its `age` ticks it was carried on
   *  over when drawn (the rest it has stood), and the pace it was drawn from (`trailAt`). */
  carry?: number;
  ovx?: number;
  ovz?: number;
};
/**
 * Where a watcher believes another body is: what it saw a reaction time ago, carried forward over
 * that time. Everybody carries a body on along the speed it was going (the eyes and brain make up
 * their own delay for steady motion); what sets watchers apart is how much of a change already
 * under way they read on (`read`: the turn of the hips into a cut, the lean into a stop). A cut
 * that has not started yet, or a fake he bought, puts him where the body was going. The change
 * under way he reads on is the body's own: as much of it as legs can make (`legs`, the most any
 * man's legs change his speed in a second); past that, the change was a blow on him, over as soon
 * as it landed, and carries on no further than it already has.
 */
export function perceive(
  t: Trail,
  slot: number,
  delay: number,
  read: number,
  legs = Infinity,
): Seen {
  return perceiveInto({ x: 0, z: 0, vx: 0, vz: 0, signal: 0 }, t, slot, delay, read, legs);
}
/** `perceive`, written into `out` (a picture the caller keeps and reuses). */
/** Where in a trail a body's row from `j` ticks ago starts. */
const trailRow = (t: Trail, slot: number, j: number) =>
  (slot * DEPTH + ((((t.at - j) % DEPTH) + DEPTH) % DEPTH)) * W;
export function perceiveInto(
  out: Seen,
  t: Trail,
  slot: number,
  delay: number,
  read: number,
  legs = Infinity,
) {
  // (no closure: this runs for every pair of men many times a tick)
  const k = clamp(Math.round(delay), 0, DEPTH - 3), // @code
    o = trailRow(t, slot, k),
    b = trailRow(t, slot, k + 2),
    d = k * TICK,
    // the change under way when he saw it, over the two ticks before, as much of it as the
    // body's own legs make
    dx = t.d[o + 2] - t.d[b + 2],
    dz = t.d[o + 3] - t.d[b + 3],
    change = Math.sqrt(dx * dx + dz * dz),
    own = change > legs * 2 * TICK ? (legs * 2 * TICK) / change : 1,
    lean = (clamp(read, 0, 1) * d * own) / (2 * TICK),
    vx = t.d[o + 2] + dx * lean,
    vz = t.d[o + 3] + dz * lean;
  out.x = t.d[o] + ((t.d[o + 2] + vx) / 2) * d;
  out.z = t.d[o + 1] + ((t.d[o + 3] + vz) / 2) * d;
  out.vx = vx;
  out.vz = vz;
  out.signal = t.d[o + 4];
  out.age = k;
  return out;
}
/** Where a body was `ticks` ago and how fast it was going then, as the trail has it (the most it
 *  keeps, `perceive`'s reach). */
export function trailAt(t: Trail, slot: number, ticks: number): [number, number, number, number] {
  const o = trailRow(t, slot, clamp(Math.round(ticks), 0, DEPTH - 3)); // @code
  return [t.d[o], t.d[o + 1], t.d[o + 2], t.d[o + 3]];
}
/** How a watcher reads another body: his own reaction, slowed when tired. */
export const seeOf = (watcher: Body, t: Trail, slot: number) =>
  perceive(t, slot, watcher.react / freshness(watcher), watcher.read);

/** The smooth step from 0 to 1 through x = 0 (the logistic curve). */
export const sigmoid = (x: number) => 1 / (1 + DM.exp(-x));

// ---------------------------------------------------------------------------------------------
// Execution: the only chance in a contest is how well a man does what he means to. A hand lands
// a little off where he puts it, a move goes a little early or late, the eyes read a body a
// little wrong; his skill sets how far off. Everything after that is the bodies and the ball.

/** A draw off a true bell curve of one standard measure (two rolls, Box and Muller's way), so
 *  the rare miss far out on it comes as often as it does in life. */
export function bell(l: Luck) {
  const u = Math.max(1e-12, roll(l)),
    v = roll(l);
  return Math.sqrt(-2 * DM.log(u)) * DM.cos(2 * PI * v);
}
/** The share of a standard bell curve below `x` standard measures (a logistic within a
 *  hundredth of it). */
export const below = (x: number) => sigmoid(1.702 * x); // @code: the logistic's match to the normal
/** Where a hand (or a foot, a hit, a start) lands off where it is meant: one draw per axis off a
 *  bell of this spread, in whatever units the spread is in. */
export function placement(spread: number, l: Luck): [number, number] {
  return [bell(l) * spread, bell(l) * spread];
}
/** One draw off a bell of this spread: a timing error, a misjudged distance. */
export const slip = (spread: number, l: Luck) => bell(l) * spread;
/** The share of placements of this spread, meant `off` from the middle of a target `half` wide
 *  each way along one axis, that land on it. */
export function within(off: number, half: number, spread: number) {
  if (spread <= 1e-9) return Math.abs(off) <= half ? 1 : 0;
  return clamp(below((half - off) / spread) - below((-half - off) / spread), 0, 1);
}
/** What a watcher makes of a quantity he reads by eye: the truth off by a draw of his read's
 *  spread. Every decision is made on a percept, never on the truth. */
export const percept = (truth: number, spread: number, l: Luck) => truth + bell(l) * spread;
/**
 * How a man's execution error against another man scales by their two skills: an aim at a man
 * (a shoulder at his body, a hand at his arms or his jersey) is a read of that man's body, and
 * how hard he is to read is his own skill. Two equal men make the ordinary error at any level of
 * play; every `VERSUS` rating points between them doubles it or halves it.
 */
export const VERSUS = 30; // @scale
export const versus = (mine: number, theirs: number) => {
  const gap = clamp(theirs, 0, RATING_TOP) - clamp(mine, 0, RATING_TOP);
  // whole rating points (as ratings are) read off a table of the same powers; a tired man's
  // fraction of a point on from there by the series for 2^(f/VERSUS), f under a point (its
  // seventh term is under 1e-16 of it)
  const whole = Math.floor(gap),
    x = (gap - whole) * VERSUS_STEP;
  if (x === 0) return VERSUS_AT[whole + 99];
  return (
    VERSUS_AT[whole + 99] *
    (1 + x * (1 + (x / 2) * (1 + (x / 3) * (1 + (x / 4) * (1 + (x / 5) * (1 + x / 6)))))) // @code: the series
  );
};
const VERSUS_STEP = Math.LN2 / VERSUS;
const VERSUS_AT = Array.from({ length: 2 * RATING_TOP + 1 }, (_, i) =>
  DM.pow(2, (i - RATING_TOP) / VERSUS),
);

/**
 * The squeeze of one hand, newtons: about 300 for a weak grown man to 600 for a strong one, by
 * the strength in his frame (`power`).
 */
export const handSqueeze = (b: Pick<Physique, 'power'>) =>
  SQUEEZE[0] +
  (SQUEEZE[1] - SQUEEZE[0]) * clamp((b.power - STRENGTH[0]) / (STRENGTH[1] - STRENGTH[0]), 0, 1);
/** A hand's squeeze, the weakest grown man to a strong one, newtons. @measure */
const SQUEEZE = [300, 600] as const;
/** How hard a grip holds an object against a pull, newtons: the squeeze of the hands on it times
 *  the friction between them (about 0.8 dry leather on a glove, 0.5 wet), by how much of the
 *  hands is on it (0 to 1, a fingertip to a full hand) and how many hands. An arm wrapped round
 *  it against the body (`hug`) holds with the whole arm's squeeze as well. */
export function grip(
  b: Pick<Physique, 'power'>,
  hands: number,
  friction: number,
  share = 1,
  hug = false,
) {
  const squeeze = handSqueeze(b) * hands * clamp(share, 0, 1) * friction;
  return hug ? squeeze + handSqueeze(b) * 1.6 * friction : squeeze; // @measure: an arm's squeeze
}
/** The impulse (newton seconds) a striking mass (kg) closing at a speed (m/s) gives an object
 *  of mass `object` (kg) it hits, with a little bounce: the momentum their meeting changes. */
export const impulse = (
  striker: number,
  object: number,
  speed: number,
  bounce = 0.4, // @measure: a little bounce
) => ((1 + bounce) * striker * object * Math.max(0, speed)) / (striker + object);
/** Whether a grip (newtons) keeps an object through an impulse (newton seconds) delivered over a
 *  contact this long (seconds): the force of the blow against the hold. */
export const holds = (gripN: number, imp: number, contact: number) =>
  imp / Math.max(1e-3, contact) <= gripN;
/** The share of blows of a spread of strength that a grip holds: `imp` is the blow at its
 *  middle, `spread` the share it is off either way, one standard measure. */
export const holdsShare = (gripN: number, imp: number, contact: number, spread: number) =>
  imp <= 1e-9 ? 1 : below(((gripN * Math.max(1e-3, contact)) / imp - 1) / Math.max(1e-6, spread));

// ---------------------------------------------------------------------------------------------
// Contact

/** How a body meets another: low pads win, set feet hold, hands inside control. */
export type Leverage = {
  /** 0 low (under the other's pads) to 1 standing up. */
  pad: number;
  /** Feet set and square to the hit. */
  set: boolean;
  /** Hands inside the other's. */
  inside: boolean;
};
export const STANDING: Leverage = { pad: 0.6, set: false, inside: false }; // @measure: a man standing

export const leverageOf = (l: Leverage) =>
  (1.25 - 0.5 * clamp(l.pad, 0, 1)) * (l.set ? 1.15 : 1) * (l.inside ? 1.2 : 1); // @measure: pads low, feet set, hands inside

export type Hit = {
  /** Velocity change each body takes (unit/s). */
  a: [number, number];
  b: [number, number];
  /** Balance each loses. */
  lossA: number;
  lossB: number;
  /** How hard it was: the closing speed of the two (unit/s). */
  speed: number;
};

/**
 * What two bodies meeting at this closing speed do to each other: the speed each loses (the
 * impulse that stops their closing, with a little bounce, split by their effective masses:
 * leverage and strength make a body hit as if heavier) and the balance each loses, by how much
 * more speed change it takes than it can stand. A man reading a collision before it comes
 * reckons it the same way.
 */
/** How much of their closing speed two bodies in pads bounce off each other with. @measure */
const BODY_BOUNCE = 0.2;
export function impact(a: Body, b: Body, la: Leverage, lb: Leverage, f: Field, closing: number) {
  const ea = a.kg * leverageOf(la) * a.power * steadiness(a),
    eb = b.kg * leverageOf(lb) * b.power * steadiness(b),
    j = ((1 + BODY_BOUNCE) * closing) / (1 / ea + 1 / eb),
    dva = j / ea,
    dvb = j / eb,
    hold = (m: Body, l: Leverage) =>
      m.steady * f.footing * (l.set ? 1.3 : 1) * freshness(m) * (1.15 - 0.3 * clamp(l.pad, 0, 1)); // @measure: feet set, pads low
  return {
    dva,
    dvb,
    lossA: shoveLoss(a.shoved, dva, hold(a, la)),
    lossB: shoveLoss(b.shoved, dvb, hold(b, lb)),
  };
}

/** Relative speed into a contact along the normal from A to B. When a blocker is driven
 * into a teammate, only the block supplies the blow. The teammate's own step into it is
 * redirected by separation; moving away still reduces the incoming blow. */
export function contactClosing(
  avx: number,
  avz: number,
  bvx: number,
  bvz: number,
  nx: number,
  nz: number,
  driver: 'a' | 'b' | 'both' = 'both',
) {
  const relative = (avx - bvx) * nx + (avz - bvz) * nz;
  if (driver === 'a') return Math.min(relative, avx * nx + avz * nz);
  if (driver === 'b') return Math.min(relative, -bvx * nx - bvz * nz);
  return relative;
}

/**
 * Two bodies running into each other trade momentum: the impulse that stops their closing speed
 * (with a little bounce) splits by mass, and each loses balance by how much more speed change it
 * takes than it can stand, given its strength, leverage and footing. A heavier, lower, set body
 * moves the other more and keeps its feet. Velocities change here; positions stay.
 */
export function collide(
  a: Body,
  b: Body,
  la: Leverage,
  lb: Leverage,
  f: Field,
  driver: 'a' | 'b' | 'both' = 'both',
): Hit | null {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    d = len(dx, dz);
  if (d < 1e-6) return null;
  const nx = dx / d,
    nz = dz / d,
    closing = contactClosing(a.vx, a.vz, b.vx, b.vz, nx, nz, driver);
  if (closing <= 0) return null;
  const { dva, dvb, lossA, lossB } = impact(a, b, la, lb, f, closing);
  a.vx -= nx * dva;
  a.vz -= nz * dva;
  b.vx += nx * dvb;
  b.vz += nz * dvb;
  a.knock += dva;
  b.knock += dvb;
  a.shoved += dva;
  b.shoved += dvb;
  a.balance = clamp(a.balance - lossA, 0, 1);
  b.balance = clamp(b.balance - lossB, 0, 1);
  return { a: [-nx * dva, -nz * dva], b: [nx * dvb, nz * dvb], lossA, lossB, speed: closing };
}

/**
 * Bodies that overlap are pushed apart (the lighter one more), and a body running into another
 * hits it (`collide`). `skip` leaves out pairs the sport handles itself (an engagement, a pair
 * move); `leverage` gives each body's leverage against the other; `hit` hears each hit.
 */
export function bump(
  bodies: Body[],
  f: Field,
  skip: (a: Body, b: Body) => boolean,
  leverage: (me: Body, them: Body) => Leverage,
  hit: (a: Body, b: Body, h: Hit) => void,
) {
  for (let i = 0; i < bodies.length; i++)
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i],
        b = bodies[j],
        dx = b.x - a.x,
        dz = b.z - a.z,
        d = len(dx, dz),
        min = a.radius + b.radius;
      if (d >= min || d < 1e-6 || skip(a, b)) continue;
      const h = collide(a, b, leverage(a, b), leverage(b, a), f);
      if (h) hit(a, b, h);
      const nx = dx / d,
        nz = dz / d,
        over = min - d,
        wa = b.kg / (a.kg + b.kg),
        wb = 1 - wa;
      a.x -= nx * over * wa;
      a.z -= nz * over * wa;
      b.x += nx * over * wb;
      b.z += nz * over * wb;
    }
}

// ---------------------------------------------------------------------------------------------
// Engagements: bodies locked up, one or many on a side, moving by who pushes harder

export type Member = {
  slot: number;
  /** 0 or 1. */
  side: 0 | 1;
  /** Where he is trying to move the pile (the sport sets it every tick). */
  goal: [number, number];
  lev: Leverage;
  /** He only holds his ground: his legs stop the pile coming at him from his goal's side, up to
   *  what they can push, and never drive it the other way (a pass set, a box out). */
  anchor?: boolean;
  /** The share of his legs he can put into it (1 if unset): a man facing away from where he
   *  drives, pulling instead of pushing, gets less. */
  drive?: number;
  /** How much of his arms are round the man he holds (a tackle), 0 to 1, how far they have
   *  slipped down him (the sport's unit) and how fast they are slipping (m/s). */
  wrap?: number;
  slip?: number;
  slipV?: number;
  /** A blocker the man's hands are inside on: the tick his own come back to fight for the
   *  inside again (the sport sets it). */
  refight?: number;
};
export type Engagement = {
  members: Member[];
  /** How the pile is moving. */
  vx: number;
  vz: number;
  /** Who is winning, from -1 (side 1) to 1 (side 0), smoothed over a few ticks. */
  leverage: number;
  since: number;
  /** The tick the hands are fought for again, once a move has knocked them off or a man lost
   *  his; -1 while they are on. */
  hands: number;
};
/** Bodies locking up: the pile starts with the momentum they bring into it (`bodies`). */
export function engagement(members: Member[], tick: number, bodies?: Body[]): Engagement {
  let px = 0,
    pz = 0,
    kg = 0;
  if (bodies)
    for (const m of members) {
      const b = bodies[m.slot];
      px += b.kg * b.vx;
      pz += b.kg * b.vz;
      kg += b.kg;
    }
  return {
    members,
    vx: kg ? px / kg : 0,
    vz: kg ? pz / kg : 0,
    leverage: 0,
    since: tick,
    hands: -1,
  };
}

/**
 * One tick of an engagement. Each member drives toward his goal with what his legs give him: his
 * strength for his weight at his leverage, never more than his grip on the ground holds, and a
 * man getting out-leveraged (pads higher, hands outside) has his weight lifted off his feet, so
 * his grip goes with it. The pile speeds up by the sum of the pushes over its mass, never faster
 * than a man can drive another, and each member moves with it. The side being driven back loses
 * balance (a big edge puts a body on the ground). Returns the leverage.
 */
/** The fastest a man's legs churn a pile, m/s. */
const PILE_TOP = 1.6; // @measure
/** The share of its speed a pile keeps each tick (the men's feet dragging on the grass). */
const PILE_KEEP = 0.97; // @measure
/** Feet sliding over the grass grip about this share of what planted feet hold. */
const SLIDE_GRIP = 0.8; // @measure
/** How fast a pile has to move into a man before his feet are sliding rather than set, m/s. */
const SLIDING_FROM = 0.1; // @measure
/** What feet dragging over grass slow a body at, a share of the pull of the earth. @measure */
export const SLIDE_DRAG = 0.6;
/** How much of a man's weight the other side's leverage over his own (`other` against `mine`,
 *  `leverageOf`) lifts off his feet in a pile: up to half of it. */
export const liftOf = (other: number, mine: number) => clamp((other - mine) * 0.35, 0, 0.5); // @measure: up to half his weight
/** How hard a man drives a pile with his legs, a body's weight in units a second² times kg: his
 *  strength for his weight at his leverage (`mine`, against the other side's `other`), as much
 *  as he puts into driving (`drive`), never more than his grip on the ground holds with his
 *  weight lifted off it (`engage`, and a read of how far a pile goes: `pileFar`). */
export function pushOf(b: Body, mine: number, other: number, drive: number, f: Field) {
  const body = b.kg * (G / f.unit) * freshness(b) * steadiness(b) * drive;
  return body * Math.min(f.footing * (1 - liftOf(other, mine)), b.power * mine);
}
/**
 * How far a pile goes along its line in `t` seconds, units, and its speed then (`out[0]`):
 * engage's law in closed form. From `v0` along the line, pushed at `a + b·cos(w·t)` units a
 * second² (what the men drive with over their weight together, the carrier's drive coming and
 * going as he braces), the speed it keeps each tick (`PILE_KEEP`, the men's feet dragging) and
 * past a man's churn (`PILE_TOP`) the drag of feet sliding over the grass on top.
 */
/** The last pile `pileFar` slid down to a man's churn: its start and push, how far out it has
 *  been looked along, and when (and how far on) it got down to it (below zero: not by then). */
const slideKept = { v0: NaN, a: NaN, b: NaN, w: NaN, unit: NaN, footing: NaN, to: 0, at: -1, x: 0 };
export function pileFar(
  v0: number,
  a: number,
  b: number,
  w: number,
  t: number,
  f: Field,
  out?: [number],
) {
  // (per tick the speed goes to (v + a·TICK)·KEEP: a fade at `lam` a second, and a push that
  // settles at the same speed the ticks settle at)
  const lam = -DM.log(PILE_KEEP) / TICK,
    gain = (PILE_KEEP * lam * TICK) / (1 - PILE_KEEP),
    top = PILE_TOP / f.unit,
    drag = SLIDE_DRAG * (G / f.unit) * f.footing;
  // (no swing to the push: it is all in `a`)
  if (w <= 1e-9) {
    a += b;
    b = 0;
    w = 0;
  }
  const A = a * gain,
    Bc = b * gain,
    den = lam * lam + w * w,
    // the speed the push alone settles it at (and how far that goes from s0 to s1, in `run`:
    // (a0 ⁄ lam)·(s1 − s0) + (Bc ⁄ den)·((lam ⁄ w)·(sin w·s1 − sin w·s0) − (cos w·s1 − cos w·s0)))
    vp = (s: number, a0: number) =>
      a0 / lam + (Bc ? (Bc * (lam * DM.cos(w * s) + w * DM.sin(w * s))) / den : 0),
    // from speed `u` at `s0`, on to `s1`: speed, and the ground covered
    run = (u: number, s0: number, s1: number, a0: number): [number, number] => {
      // (the push's swing at each end worked out once: `vp` and `xp` as written above)
      const e = DM.exp(-lam * (s1 - s0));
      if (!Bc) {
        const c = u - a0 / lam;
        return [a0 / lam + c * e, (a0 / lam) * (s1 - s0) + (c * (1 - e)) / lam];
      }
      const c0 = s0 === 0 ? 1 : DM.cos(w * s0),
        n0 = s0 === 0 ? 0 : DM.sin(w * s0),
        c1 = DM.cos(w * s1),
        n1 = DM.sin(w * s1),
        c = u - (a0 / lam + (Bc * (lam * c0 + w * n0)) / den);
      return [
        a0 / lam + (Bc * (lam * c1 + w * n1)) / den + c * e,
        (a0 / lam) * (s1 - s0) +
          (Bc / den) * ((lam / w) * (n1 - n0) - (c1 - c0)) +
          (c * (1 - e)) / lam,
      ];
    };
  let s0 = 0,
    u = v0,
    x = 0;
  if (u > top) {
    // faster than a man churns it, the drag of sliding feet on top, till it is down to that
    // (per tick the drag comes off after the keep: `engage`): the first time it is, looked for
    // tick by tick out from the start and pinned down inside its tick, kept for the same pile
    // asked again further on (`slideKept`: the asks along one pile come in a row)
    const fast = A - (drag / PILE_KEEP) * gain,
      k = slideKept;
    if (
      k.v0 !== v0 ||
      k.a !== a ||
      k.b !== b ||
      k.w !== w ||
      k.unit !== f.unit ||
      k.footing !== f.footing
    ) {
      k.v0 = v0;
      k.a = a;
      k.b = b;
      k.w = w;
      k.unit = f.unit;
      k.footing = f.footing;
      k.to = 0;
      k.at = -1;
      k.x = 0;
    }
    if (k.at < 0 && t > k.to) {
      // (on out to `t`, a step at a time, each as long as it can't get down to his churn inside
      // it: how far above that it is over the most it can fall in the step, its fade off the
      // push's own speed and the push's swing, never less than a quarter of a tick; and `t`)
      const c0 = u - vp(0, fast),
        swing = Bc ? (Math.abs(Bc) * w) / Math.sqrt(den) : 0;
      let lo = k.to;
      for (let s = k.to; s < t; ) {
        const above = run(u, 0, s, fast)[0] - top,
          fall = lam * Math.abs(c0) * DM.exp(-lam * s) + swing,
          s1 = Math.min(t, s + Math.max(TICK / 4, fall > 0 ? above / fall : Infinity)); // @code: a quarter tick the finest step
        if (run(u, 0, s1, fast)[0] <= top) {
          let hi = s1;
          // @code: pinned down to a quarter of a tick
          while (hi - lo > TICK / 4) {
            const mid = (lo + hi) / 2;
            if (run(u, 0, mid, fast)[0] > top) lo = mid;
            else hi = mid;
          }
          k.at = hi;
          k.x = run(u, 0, hi, fast)[1];
          break;
        }
        lo = s = s1;
      }
      k.to = Math.max(k.to, t);
    }
    if (k.at < 0 || t <= k.at) {
      const [v, d] = run(u, 0, t, fast);
      if (out) out[0] = v;
      return d;
    }
    x = k.x;
    s0 = k.at;
    u = top;
  }
  const [v, d] = run(u, s0, t, A);
  // (never faster than a man churns it)
  if (out) out[0] = Math.min(v, top);
  return x + d;
}
export function engage(e: Engagement, bodies: Body[], f: Field) {
  const g = G / f.unit;
  let fx = 0,
    fz = 0,
    kg = 0,
    p0 = 0,
    p1 = 0,
    cx0 = 0,
    cz0 = 0,
    cx1 = 0,
    cz1 = 0,
    n0 = 0,
    n1 = 0,
    l0 = 0,
    l1 = 0;
  for (const m of e.members) {
    const b = bodies[m.slot];
    if (m.side === 0) {
      cx0 += b.x;
      cz0 += b.z;
      l0 += leverageOf(m.lev);
      n0++;
    } else {
      cx1 += b.x;
      cz1 += b.z;
      l1 += leverageOf(m.lev);
      n1++;
    }
  }
  if (!n0 || !n1) return e.leverage;
  cx0 /= n0;
  cz0 /= n0;
  cx1 /= n1;
  cz1 /= n1;
  l0 /= n0;
  l1 /= n1;
  const ad = len(cx1 - cx0, cz1 - cz0) || 1,
    ax = (cx1 - cx0) / ad,
    az = (cz1 - cz0) / ad;
  const anchors: [Member, number, number, number][] = [];
  for (const m of e.members) {
    const b = bodies[m.slot],
      mine = leverageOf(m.lev),
      lift = liftOf(m.side === 0 ? l1 : l0, mine),
      gx = m.goal[0] - b.x,
      gz = m.goal[1] - b.z,
      gd = len(gx, gz),
      body = b.kg * g * freshness(b) * steadiness(b) * (m.drive ?? 1),
      push = pushOf(b, mine, m.side === 0 ? l1 : l0, m.drive ?? 1, f),
      ux = gd > 1e-6 ? gx / gd : 0,
      uz = gd > 1e-6 ? gz / gd : 0;
    kg += b.kg;
    if (m.anchor) {
      // his feet hold the pile still up to what his legs push; once it is moving into him, or
      // with the other man's hands inside his (driving him, nothing to lock out against), his
      // cleats are sliding over the grass and hold only what sliding feet grip, so a man being
      // walked back keeps going till the push on him eases or he wins the hands and sets again
      const into = -(e.vx * ux + e.vz * uz),
        beaten = e.members.some((o) => o.side !== m.side && o.lev.inside),
        hold =
          beaten || into > SLIDING_FROM / f.unit
            ? Math.min(push, body * f.footing * (1 - lift) * SLIDE_GRIP)
            : push;
      anchors.push([m, ux, uz, hold]);
      continue;
    }
    fx += ux * push;
    fz += uz * push;
    const into = (ux * ax + uz * az) * push;
    if (m.side === 0) p0 += Math.max(0, into);
    else p1 += Math.max(0, -into);
  }
  // the men holding their ground take out what comes at them, as far as their legs go
  for (const [m, ux, uz, push] of anchors) {
    const held = clamp(-(fx * ux + fz * uz), 0, push);
    fx += ux * held;
    fz += uz * held;
    const into = (ux * ax + uz * az) * held;
    if (m.side === 0) p0 += Math.max(0, into);
    else p1 += Math.max(0, -into);
  }
  // the pile gives way by what is left over, a man's legs churning it no faster than he can
  // drive another (about 1.6 m/s); faster than that (the momentum the men brought into it) it
  // slows as their feet drag on the ground
  const top = PILE_TOP / f.unit,
    drag = SLIDE_DRAG * g * f.footing;
  e.vx = (e.vx + (fx / kg) * TICK) * PILE_KEEP;
  e.vz = (e.vz + (fz / kg) * TICK) * PILE_KEEP;
  const v = len(e.vx, e.vz);
  if (v > top) {
    const k = Math.max(top, v - drag * TICK) / v;
    e.vx *= k;
    e.vz *= k;
  }
  const lev = p0 + p1 > 1e-6 ? (p0 - p1) / (p0 + p1) : 0;
  e.leverage += (lev - e.leverage) * 0.2; // @measure: the hands' fight settles over a few ticks
  for (const m of e.members) {
    const b = bodies[m.slot];
    b.vx = e.vx;
    b.vz = e.vz;
    b.x += e.vx * TICK;
    b.z += e.vz * TICK;
    const losing = m.side === 0 ? -e.leverage : e.leverage;
    if (losing > 0.35) b.balance = clamp(b.balance - (losing - 0.35) * TICK * 0.9, 0, 1); // @measure: a big edge takes his feet
  }
  return e.leverage;
}

// ---------------------------------------------------------------------------------------------
// Bodies for movers: the sport keeps its Mover and adds the body

/** A body around an existing mover: its Build becomes the physique's. */
export function embody<M extends Mover>(m: M, p: Physique): M & Physique & BodyState {
  // Balance and energy carry fractions, so they are added as doubles (-0) and then filled; added
  // as the integer 1 they would change kind mid-game and throw away the compiled paths through a
  // body (see mover in run.ts).
  const b = Object.assign(m, p, { balance: -0, energy: -0, signal: 0, shoved: -0 });
  b.balance = b.energy = 1;
  return b;
}

export const RIGHT_ANGLE = PI / 2;
/** Which way he is moving relative to his facing: forward, across or backward. */
export function going(b: Body) {
  const v = len(b.vx, b.vz);
  if (v < 1e-6) return 'still' as const;
  const [f, r] = toLocal(b.vx, b.vz, b.facing);
  return f > Math.SQRT1_2 * v
    ? ('forward' as const)
    : f < -Math.SQRT1_2 * v
      ? ('back' as const)
      : r
        ? ('across' as const)
        : ('forward' as const);
}
