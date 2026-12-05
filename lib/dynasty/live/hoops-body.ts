// Basketball's copy of body.ts: the two sports' versions moved apart while each engine was
// reworked, and the football engine plays on body.ts as it is. Folding them back into one is
// open work; until then the basketball engine runs on this one.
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
import { clamp, heading, len, PI, toLocal, wrap, type Build, type Mover } from './hoops-run';

export const G = 9.81;

/** The ground a sport plays on and its length unit. */
export type Field = {
  /** Metres to one of the sport's units (1 for basketball, 0.9144 for football's yards). */
  unit: number;
  /** Grip: the most horizontal force the feet hold as a share of body weight (1 dry hardwood,
   *  about 0.9 dry grass in cleats, less when wet). */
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
  /** The energy an all-out second costs him (a share of a full tank), by his stamina. */
  drain: number;
};

/** A body as it lives in the game: its physique and what is happening to it now. */
export type BodyState = {
  /** 1 on balance, falling at `FALL`, stumbling under `STUMBLE`. */
  balance: number;
  /** The body his steering last bent him round (its slot; -1 or none: nobody) and the side it
   *  took him (+1 left of his run, -1 right), kept while the meeting lasts (`avoid`). */
  bendSlot?: number;
  bendSide?: number;
  /** His move's jump has him off the floor (the sport sets it each tick, run.ts upIn): his legs
   *  push on nothing then, whatever his height (`stride`). */
  up?: boolean;
  /** 1 fresh, 0 spent. */
  energy: number;
  /** What he is showing the others this tick (a fake, a shot, a cut); the sport names the codes,
   *  0 is nothing. */
  signal: number;
  /** The share of his speed and first step he has to himself (1 free): a ball he is carrying or
   *  dribbling takes some, by the sport and his handle. */
  load?: number;
  /** A defender who has won his stay-in-front roll on the man with the ball (hoops-engine
   *  stayInFront): his slide and backpedal go as fast as that man does (m/s), up to his run. */
  keepUp?: number;
  /** The speed his legs gained him this tick (unit/s²), for the work it costs him: slowing down
   *  and holding a speed gain nothing, nor does the air. */
  gain?: number;
  /** The velocity his legs were last asked to work toward, as far as his hips let him go that way
   *  as they face now (`stride`). */
  want?: [number, number];
  /** The same as far as they let him once his hips are round to where they are turning, and the
   *  seconds that turn still takes (`stride`; every read of where he goes, `carry`). */
  ask?: [number, number];
  turnIn?: number;
  /** The point he is going to and stopping at, at what speed, when that is what his legs were
   *  last asked (the sport's steering): `goneTo` stops him at it. */
  toward?: [number, number, number] | null;
  /** Ticks left of a planted foot pushing off into a cut: it drives him as hard as it plants
   *  (`legs`), the way he cut. */
  pushOff?: number;
  /** The run he planned on his last look and his legs are running (the sport's steering,
   *  hoops-move.ts `planned`): every read of him on his course reads it (`onCourse`, `plannedAt`). */
  run?: Run | null;
};

/**
 * A run a man planned when he last took in the floor (his beat): worked out once (`stopPlan`, or
 * `withPlan` for a spot on the move) and run by his legs every tick until his next look, never
 * re-aimed between. `kind` 0: to a spot (`x`, `z`) and stopped there, at no more than `want`;
 * 1: onto a spot on the move, (`x`, `z`) as he planned it going (`vx`, `vz`). `t0` the tick he
 * planned it on. Where it had him after his last tick on it (`ex`, `ez`, `evx`, `evz`), `el`
 * seconds into it; and where it had him the tick before that (`px`.., `pel`), for reads of him
 * as the tick found him while his own legs' tick on it waits to go in.
 */
export type Run = {
  plan: Float64Array;
  kind: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  want: number;
  t0: number;
  last: number;
  el: number;
  ex: number;
  ez: number;
  evx: number;
  evz: number;
  pel: number;
  px: number;
  pz: number;
  pvx: number;
  pvz: number;
  /** How each man went as it was planned (slot, vx, vz, for `n` of them): a man going otherwise
   *  since is one it never planned round (hoops-move meets). */
  seen: Float64Array;
  n: number;
};
/** Seconds into his planned run (`Run`) that have him where he is now, going as he is: -1 when
 *  he is off it (bodies moved him, a move of his own carried him). */
export function runSince(b: Body) {
  const r = b.run;
  if (!r) return -1;
  if (r.ex === b.x && r.ez === b.z && r.evx === b.vx && r.evz === b.vz) return r.el;
  if (r.px === b.x && r.pz === b.z && r.pvx === b.vx && r.pvz === b.vz) return r.pel;
  return -1;
}
/** His planned run (`Run`) `t` seconds into it: into `RUN_TO` (x, z, vx, vz). */
export function plannedAt(r: Run, t: number) {
  if (r.kind === 1) {
    stopAt(r.plan, t);
    RUN_TO[0] += r.x + r.vx * t;
    RUN_TO[1] += r.z + r.vz * t;
    RUN_TO[2] += r.vx;
    RUN_TO[3] += r.vz;
    return RUN_TO;
  }
  return stopAt(r.plan, t);
}

export type Body = Mover & Physique & BodyState;

export const STUMBLE = 0.55;
export const FALL = 0.2;

// ---------------------------------------------------------------------------------------------
// Building a body

const IN = 0.0254;

/**
 * A physique from what a player is. Facts about people it rests on: standing reach is about 85%
 * of height plus 45% of wingspan; college players top out between about 7 m/s (a slow center)
 * and 9.6 m/s (the quickest guard), a rating of 40 at 7.3 and of 90 at 9.6, and get going at 5.5 to
 * 10 m/s² from a standstill; a defensive slide runs at 40% to 56% of a sprint and a backpedal at
 * 50% to 65%; a hard plant stops a body at 7 to 12 m/s² and never more than the footing holds;
 * standing verticals run from 16 to 37 inches (combine testing) and a running jump adds about 20%; simple reaction
 * times run from 0.1 to 0.3 seconds.
 */
export function physique(i: BodyInputs, f: Field): Physique {
  const u = 1 / f.unit,
    r = (k: number) => clamp(k, 0, 99),
    kg = i.weight * 0.4536,
    h = i.height * IN,
    // a heavy body for its strength turns and stops worse; a strong one for its weight better
    frame = clamp(1 + (r(i.strength) - 50) * 0.003 - (i.weight - 200) * 0.0012, 0.72, 1.2),
    top = 5.5 + r(i.speed) * 0.045,
    vertical = 0.4 + r(i.vertical) * 0.0055,
    spring = Math.sqrt(2 * G * vertical);
  return {
    height: h * u,
    radius: (0.135 + 0.155 * Math.sqrt(i.weight / 200)) * u,
    mass: i.weight,
    kg,
    top: top * u,
    accel: (5.5 + r(i.firstStep) * 0.045) * frame * u,
    turn: 9 + r(i.agility) * 0.05,
    reach: (0.85 * i.height + 0.45 * i.wingspan) * IN * u,
    arm: (i.wingspan * 0.5 - i.height * 0.13) * IN * u,
    backpedal: top * (0.5 + r(i.lateral) * 0.0015) * u,
    slide: top * (0.38 + r(i.lateral) * 0.0018) * u,
    plant: (7 + r(i.agility) * 0.05) * frame * u,
    spring: spring * u,
    springRun: spring * 1.1 * u,
    react: 18 - r(i.awareness) * 0.12,
    read: r(i.awareness) / 99,
    power: 0.55 + r(i.strength) * 0.0045,
    steady: (0.9 + r(i.strength) * 0.006 + (i.weight - 200) * 0.002) * u,
    // an all-out minute costs 15% of his tank at no stamina, about 8.6% at 50 and 5% at 99
    drain: (0.15 / 60) * DM.pow(1 / 3, r(i.stamina) / 99),
  };
}

export const freshState = (): BodyState => ({ balance: 1, energy: 1, signal: 0 });

// ---------------------------------------------------------------------------------------------
// Fatigue: one curve for everything a tired body does worse

/** How much of his body a spent man has left (`freshness`). */
const SPENT = 0.7;
/**
 * How much of his body he has left: 1 while fresh, down evenly with every bit of his tank he
 * spends to 70% when spent, so he feels it from the first. Only what his body does scales by
 * it: speed, first step, plants (cuts and stops), jump and strength. His eyes, his reactions,
 * his shot, his free throws and his passes are his own however tired he is.
 */
export function freshness(b: BodyState) {
  return 1 - (1 - SPENT) * (1 - clamp(b.energy, 0, 1));
}
/** How unsteady he is: 1 on balance, down to 40% speed and power while stumbling. */
export const steadiness = (b: BodyState) =>
  b.balance >= STUMBLE ? 1 : 0.4 + 0.6 * clamp((b.balance - FALL) / (STUMBLE - FALL), 0, 1);
/** The share of his legs he has now, as tired and steady as he is: what his top speed, first
 *  step and plants are scaled by in play (`stride`), and so in every read of them. */
export const legsLeft = (b: BodyState) => freshness(b) * steadiness(b);

/**
 * Energy spent over one tick on the floor: effort from 0 (standing) to 1 (all out), squared so a
 * sprint costs far more than a jog and a walk next to nothing, plus the work of contact (0–1),
 * all out as hard as a sprint. An all-out minute costs 5% (99 stamina) to 15% (none) of his
 * tank. Nothing on the floor gives it back, walking and standing included: only the bench, a
 * timeout and the half do (hoops-game.ts).
 */
export function tire(b: Body, effort: number, contact = 0) {
  const e = clamp(effort, 0, 1),
    c = clamp(contact, 0, 1);
  b.energy = clamp(b.energy - TICK * b.drain * Math.min(1, e * e + c * c), 0, 1);
}
/**
 * How hard he works this tick, 0–1 (for `tire`): the share of his top speed he runs at, more as
 * his legs gain him speed (the work is the push times the speed, so a first step from a
 * standstill is little and getting going his hardest at half speed three quarters), and all out
 * in the air. Slowing down and holding a speed are no extra work.
 */
export const effortOf = (b: Body, f: Field) =>
  b.y > OFF_FLOOR / f.unit || b.up
    ? 1
    : clamp((len(b.vx, b.vz) / b.top) * (1 + (b.gain ?? 0) / b.accel), 0, 1);

/** Balance comes back on its own, quicker for the agile and strong. */
export function settle(b: Body) {
  if (b.balance < 1) b.balance = Math.min(1, b.balance + TICK * (0.9 + b.turn * 0.04));
}

// ---------------------------------------------------------------------------------------------
// Moving

/** The fastest he can go in a direction relative to where he faces (radians, 0 ahead): an
 *  ellipse between his run, his slide and his backpedal. */
export function capToward(b: Physique, rel: number) {
  // (straight ahead: his run)
  if (rel === 0) return b.top;
  const c = DM.cos(rel),
    s = DM.sin(rel),
    f = c >= 0 ? b.top : b.backpedal;
  return 1 / Math.sqrt((c * c) / (f * f) + (s * s) / (b.slide * b.slide));
}

/** As much of a run (wx, wz) as his legs allow that way, the way he faces now (`capToward`), as
 *  fresh and steady as he is and as free as what he carries lets him go. */
export function allowed(b: Body, wx: number, wz: number): [number, number] {
  return allowedAt(b, b.facing, freshness(b) * steadiness(b), b.load ?? 1, wx, wz);
}
/** `allowed` facing `facing`, as fresh (`fresh`, steadiness in it) and free (`load`) as given. */
function allowedAt(
  b: Physique,
  facing: number,
  fresh: number,
  load: number,
  wx: number,
  wz: number,
): [number, number] {
  allowInto(b, facing, fresh, load, wx, wz);
  return [GOT[0], GOT[1]];
}
/** What `allowedAt` and `legs` give, written here (`GOT`: x, z) for the play's tick. */
const GOT = new Float64Array(2);
function allowInto(
  b: Physique,
  facing: number,
  fresh: number,
  load: number,
  wx: number,
  wz: number,
  // (the way of (wx, wz), when the caller has it already: the same angle, not worked out twice)
  way = NaN,
  // (a defender staying in front, `keepUp`: his stance goes as fast as the man he is on)
  keep = 0,
) {
  const want = len(wx, wz);
  GOT[0] = wx;
  GOT[1] = wz;
  if (want <= 0) return;
  const cap = Math.max(
    capToward(b, wrap((way === way ? way : heading(wx, wz)) - facing)) * fresh * load,
    Math.min(keep, b.top * fresh * load),
  );
  if (want > cap) {
    GOT[0] = (wx * cap) / want;
    GOT[1] = (wz * cap) / want;
  }
}
/** How fast his hips swing (radians a second) going `v`: slower at speed. */
const spinOf = (b: Physique, v: number, fresh: number) =>
  b.turn * (1 - 0.5 * clamp(v / b.top, 0, 1)) * fresh;
/**
 * His hips `dt` seconds on from facing `from`, turning toward `goal` as `stride` turns them every
 * tick (`spinOf` at the speed he is going, the most they swing in that time), into `b` going
 * (b.vx, b.vz) and asking his legs for (`wx`, `wz`), as `stride` is asked: his facing then, how
 * long the rest of the turn still takes him (`turnIn`), and what he asks of his legs once round
 * (`ask`, into `ask` when given), his ask then (b.want). The passer's read of a man's body on his
 * legs (hoops-engine.ts laneOf).
 */
export function hipsOn(
  b: Body,
  from: number,
  goal: number,
  dt: number,
  wx: number,
  wz: number,
  ask: [number, number] = [0, 0],
) {
  const fresh = freshness(b) * steadiness(b),
    spin = spinOf(b, len(b.vx, b.vz), fresh),
    d = wrap(goal - from),
    most = spin * Math.max(0, dt),
    load = b.load ?? 1,
    keep = b.keepUp ?? 0;
  b.facing = wrap(from + clamp(d, -most, most));
  b.turnIn = Math.abs(wrap(goal - b.facing)) / Math.max(1e-6, spin);
  allowInto(b, goal, fresh, load, wx, wz, NaN, keep);
  ask[0] = GOT[0];
  ask[1] = GOT[1];
  b.ask = ask;
  allowInto(b, b.facing, fresh, load, wx, wz, NaN, keep);
  // (into his own ask, `want`: nothing made for a look)
  if (b.want) {
    b.want[0] = GOT[0];
    b.want[1] = GOT[1];
  } else b.want = [GOT[0], GOT[1]];
}
/**
 * One tick of the legs: the body works toward a wanted velocity (unit/s) and turns toward a facing
 * (where it is going when none is given). How fast it may go depends on which way it faces, so
 * going back the other way means turning the hips first; speeding up comes easy from a standstill
 * and harder near top speed; slowing down and turning use a plant, which the footing caps; a tired
 * or stumbling body gets less of all of it.
 */
export function stride(b: Body, wx: number, wz: number, face: number | null, f: Field) {
  const fresh = freshness(b) * steadiness(b),
    grip = (f.footing * G) / f.unit,
    v = len(b.vx, b.vz),
    want = len(wx, wz);
  // the body turns first, slower at speed (the hips swing a moving body less)
  const way = want > 0 ? heading(wx, wz) : NaN,
    goal = face ?? (want > 0.4 / f.unit ? way : b.facing),
    spin = spinOf(b, v, fresh),
    d = wrap(goal - b.facing),
    most = spin * TICK;
  // what he asks of his legs, as far as they let him go that way once his hips are round to
  // where they are turning (`ask`), and how long that turn still takes him (`turnIn`): every
  // read of where he goes carries him on at what his hips allow now until then, and at that
  // after (`carry`)
  allowInto(b, goal, fresh, b.load ?? 1, wx, wz, way, b.keepUp ?? 0);
  b.ask = [GOT[0], GOT[1]];
  b.facing = wrap(b.facing + clamp(d, -most, most));
  b.turnIn = Math.abs(wrap(goal - b.facing)) / Math.max(1e-6, spin);
  // what the legs allow that way now
  allowInto(b, b.facing, fresh, b.load ?? 1, wx, wz, way, b.keepUp ?? 0);
  wx = GOT[0];
  wz = GOT[1];
  b.want = [wx, wz];
  const [dx, dz] = legs(b, b.vx, b.vz, wx, wz, fresh, grip, b.load ?? 1, b.pushOff);
  if (b.pushOff) b.pushOff--;
  // in the air his legs have nothing to push on: he goes on the way he left the floor (off it
  // once his move's jump has him up, `up`, or still coming down)
  if (b.y <= OFF_FLOOR / f.unit && !b.up) {
    const was = len(b.vx, b.vz);
    b.vx += dx;
    b.vz += dz;
    b.gain = Math.max(0, len(b.vx, b.vz) - was) / TICK;
  } else b.gain = 0;
  b.x += b.vx * TICK;
  b.z += b.vz * TICK;
}
/**
 * The change one tick of his legs makes to a velocity (vx, vz) working toward (wx, wz), along the
 * way he asks to go and across it: speeding up that way comes easy from a standstill and harder
 * near top speed; slowing down, what he has going against it and what he has going across it
 * he kills at a plant, which the footing caps (`grip`).
 */
function legs(
  b: Physique,
  vx: number,
  vz: number,
  wx: number,
  wz: number,
  fresh: number,
  grip: number,
  free: number,
  pushOff: number | undefined,
) {
  legsInto(b, vx, vz, wx, wz, fresh, grip, free, pushOff);
  return [GOT[0], GOT[1]] as const;
}
function legsInto(
  b: Physique,
  vx: number,
  vz: number,
  wx: number,
  wz: number,
  fresh: number,
  grip: number,
  free: number,
  pushOff: number | undefined,
) {
  const w = len(wx, wz),
    v = len(vx, vz);
  // the way he is asked to go (asked to stop: the way he is going), and what he has going along
  // it and across it
  let ux: number, uz: number;
  if (w > 1e-9) {
    ux = wx / w;
    uz = wz / w;
  } else if (v > 1e-6) {
    ux = vx / v;
    uz = vz / v;
  } else {
    GOT[0] = 0;
    GOT[1] = 0;
    return;
  }
  const along = vx * ux + vz * uz,
    across = -vx * uz + vz * ux,
    // (off a planted foot he drives as hard as it plants)
    go =
      Math.max(
        b.accel * 0.12,
        b.accel * (1 - Math.max(0, along) / (b.top * free * fresh)),
        pushOff ? b.plant : 0,
      ) *
      fresh *
      free,
    stop = Math.min(b.plant * fresh, grip),
    // along it: faster than he asks he brakes at his plant, what he has going against it he kills
    // at his plant, and slower he speeds up; across it he kills what he has at his plant (the
    // read's carry, `runAt`, the same law)
    da =
      along > w
        ? Math.max(w - along, -stop * TICK)
        : along < 0
          ? -along >= stop * TICK
            ? stop * TICK
            : // (killed inside the tick: speeding up the way he asks for what is left of it)
              -along + Math.min(w, Math.min(go, grip) * TICK * (1 + along / (stop * TICK)))
          : Math.min(w - along, Math.min(go, grip) * TICK),
    dc = clamp(-across, -stop * TICK, stop * TICK);
  GOT[0] = da * ux - dc * uz;
  GOT[1] = da * uz + dc * ux;
}
/** Feet this far off the floor (metres) are in the air. */
export const OFF_FLOOR = 0.05;

/**
 * The most speed a brake of `a` (per second, a second) still stops within `d`, as the legs play a
 * tick: each tick takes `a`·TICK off his speed and then moves him on at what is left, so from `v`
 * he covers v·TICK this tick and v²/2a − v·TICK/2 after it, v²/2a + v·TICK/2 in all. And never
 * more than takes him the whole way this tick: he gets there and stops on it.
 */
export function brakeSpeed(a: number, d: number) {
  if (d <= 0) return 0;
  const h = (a * TICK) / 2;
  return Math.min(d / TICK, Math.sqrt(h * h + 2 * a * d) - h);
}
/** How far a brake of `a` takes to stop him from speed `v`, as the legs play it (`brakeSpeed`). */
export const brakeIn = (a: number, v: number) => (v * v) / (2 * a) + (Math.abs(v) * TICK) / 2;
/** His plant's brake: as hard as his legs plant, as fresh and steady as he is, no harder than
 *  the footing holds (`legsInto`). */
const plantOf = (b: Body, f: Field) =>
  Math.min(b.plant * freshness(b) * steadiness(b), (f.footing * G) / f.unit);
/** The speed he can still stop from over a distance with a plant. */
export const stopSpeed = (b: Body, d: number, f: Field) => brakeSpeed(plantOf(b, f), d);

/** How far his plant takes to stop him from speed `v`: the distance `stopSpeed` stops him in. */
export const stopIn = (b: Body, v: number, f: Field) => brakeIn(plantOf(b, f), v);
/** The most speed he can carry `hang` seconds through the air and still stop within `d` once his
 *  feet are back down: what he drifts up there and what his plant takes to stop him after
 *  (`stopIn`) together no more than `d` (none up there: `stopSpeed`). */
export function carrySpeed(b: Body, d: number, hang: number, f: Field) {
  if (d <= 0) return 0;
  const a = plantOf(b, f),
    k = Math.max(0, hang) + TICK / 2;
  return a * (Math.sqrt(k * k + (2 * d) / a) - k);
}

/**
 * The most speed toward a line he can carry while going `along` it at the same time and still
 * stop within `d` of it: `hang` seconds of drift in the air first (none on the floor), then his
 * plant braking all of his speed at once, straight back along the way he is going, as his legs
 * stop him (`stride` asked for a standstill): the share of his speed that is toward the line is
 * the share of his stop that is (`stopIn`), so a man going along the line as well takes farther
 * to stop at it than one going straight at it. Nothing along it: `carrySpeed`.
 */
export function lineSpeed(b: Body, d: number, along: number, hang: number, f: Field) {
  let u = carrySpeed(b, d, hang, f);
  if (hang <= 0) u = Math.min(u, d / TICK);
  if (u <= 0 || along < 1e-6) return u;
  // (the share of his stop toward the line grows with his speed toward it: worked back from the
  // straight-at-it speed, which is more than he can carry, each step nearer the answer)
  const a = plantOf(b, f),
    k = Math.max(0, hang) + TICK / 2;
  for (let i = 0; i < 8; i++) {
    const s = Math.sqrt(u * u + along * along),
      over = u * k + (u * s) / (2 * a) - d;
    if (over <= 1e-6) break;
    u -= over / (k + (s + (u * u) / s) / (2 * a));
  }
  return Math.max(0, u);
}

/** Where `aimTo` and `aimWith` put their answer: one for every caller, read at once. */
const AIM: [number, number] = [0, 0];
/** The velocity that takes him to a point and stops him there (into `AIM`). */
export function aimTo(b: Body, tx: number, tz: number, want: number, f: Field): [number, number] {
  const dx = tx - b.x,
    dz = tz - b.z,
    d = len(dx, dz);
  AIM[0] = AIM[1] = 0;
  if (d < 1e-9) return AIM;
  const s = Math.min(want, stopSpeed(b, d, f));
  AIM[0] = (dx / d) * s;
  AIM[1] = (dz / d) * s;
  return AIM;
}
/**
 * The velocity that takes him to a moving point and keeps him moving with it: the point's own
 * going, and on to it along the line to it (never asking his legs for more than `want` in all,
 * so he holds the line his legs can run: cutting it off) no faster than he stops on it. A point
 * going faster than he can stay on the line to, he goes with as hard as he can. Into `AIM`.
 */
export function aimWith(
  b: Body,
  tx: number,
  tz: number,
  tvx: number,
  tvz: number,
  want: number,
  f: Field,
): [number, number] {
  const dx = tx - b.x,
    dz = tz - b.z,
    d = len(dx, dz);
  AIM[0] = tvx;
  AIM[1] = tvz;
  if (d < 1e-9) return AIM;
  const ux = dx / d,
    uz = dz / d,
    s = Math.max(0, Math.min(withLine(want, tvx, tvz, ux, uz), stopSpeed(b, d, f)));
  AIM[0] += ux * s;
  AIM[1] += uz * s;
  return AIM;
}
/** The most a man going no faster than `top` in all closes on a point going (`vx`, `vz`) along
 *  the line (ux, uz) to it: what is left of his top beside its going across the line, less its
 *  going along it (`aimWith`; `runWith` reads it the same). */
const withLine = (top: number, vx: number, vz: number, ux: number, uz: number) => {
  const across = -vx * uz + vz * ux;
  return Math.sqrt(Math.max(0, top * top - across * across)) - (vx * ux + vz * uz);
};
/** Goes to a point and arrives stopped. */
export function goTo(b: Body, tx: number, tz: number, want: number, face: number | null, f: Field) {
  const [wx, wz] = aimTo(b, tx, tz, want, f);
  stride(b, wx, wz, face, f);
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
  const [wx, wz] = aimWith(b, tx, tz, tvx, tvz, want, f);
  stride(b, wx, wz, face, f);
}

/** A body another steers around, where he sees it; one he holds his ground against (`hold`) he
 *  doesn't close on faster than he can stop, but doesn't step around either. */
export type Obstacle = {
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  hold?: boolean;
  /** Felt wherever it is, not only where he can see it (a box out's man at his back). */
  felt?: boolean;
  /** The man it is (his slot), -1 or none for a ball. */
  slot?: number;
  /** A body that goes where the play takes him off the man whose run is read (the man guarding
   *  him, his spot off him going as he goes): put into `at` where he would be with the runner at
   *  (`x`, `z`) `on` seconds from now, true when it did; false leaves him on as he is going. None
   *  for any other: on as it is going (the engine sets it, as it puts the bodies together for the
   *  tick, `DODGE.of`). */
  go?: ((x: number, z: number, at: Obstacle, on: number) => boolean) | null;
  /** Whether he holds his ground on it `on` seconds from now, as the play will have him then
   *  (`hold` changing as the read's throw has it, the engine's heldOf); none: `hold`. */
  holdAt?: ((on: number) => boolean) | null;
};
/** The space a body keeps off another's when it can see it coming, in metres. */
export const ROOM = 0.1;
/** What `avoid` leaves of a run (x, z), written here: no array a call. */
export const AVOIDED = new Float64Array(2);
/** When the meeting `avoid` last steered round hardest comes, seconds on (Infinity: none), how
 *  much nearer than touching it has them then, the man it was with (his slot, -1 none or a
 *  ball) and the man whose closing it cut hardest (-1 none). */
export const AVOID_MEET = new Float64Array(4);
/**
 * The bodies a man steers round as the play has them now (hoops-move `around`), for every read
 * of his run: `of(b)` points `list` at them and gives how many (0: none to read, or nobody set
 * it). The engine sets it.
 */
export const DODGE: {
  of: ((b: Body) => number) | null;
  list: readonly Obstacle[];
  /** Seconds from now the run being read sets off at (a read of him from a picture of him
   *  later: the bodies are read on to then). */
  from: number;
  /** Which of the bodies `of` gives him he has now: the number `made` gave when it last put them
   *  together for him, -1 when it has none for him yet this tick (the engine sets it). */
  version: ((b: Body) => number) | null;
  /** Counted on each time the bodies for a man are put together (`version`). */
  made: number;
  /** The throw being read (0: none), counted on for each read of one, and the man it goes to
   *  (his slot): inside it a body goes with a man only as that throw has him, the man it goes to
   *  (Obstacle `go`, the engine sets it). */
  throw: number;
  throwTo: number;
  /** Whether a man's bodies go as the throw being read has them (the man it goes to, a man whose
   *  bodies change once it is out of the hands): his reads kept for that throw alone. */
  byThrow: ((b: Body) => boolean) | null;
  /** The man the run being read gets back in front of (his slot; -1 none): a body he runs round
   *  like any other, not one he holds his ground on (hoops-move ROUND_OWN). */
  roundOwn: number;
  /** The run being read goes for the ball loose at his feet: no body to keep off of then
   *  (hoops-move around, `forBall`). */
  forBall: boolean;
} = {
  of: null,
  list: [],
  from: 0,
  version: null,
  made: 0,
  throw: 0,
  throwTo: -1,
  byThrow: null,
  roundOwn: -1,
  forBall: false,
};
/** The spot a read's run is worked out in the frame of (`inFrame`): where it is and how it goes.
 *  None: the floor's own. */
const FRAME = new Float64Array(4);
const PLAN_HEAD = 2,
  PLAN_LEG = 26,
  PLAN_LEGS = 4,
  PLAN_SIZE = PLAN_HEAD + PLAN_LEGS * PLAN_LEG;
/**
 * Reads of a man's legs shared inside a tick: the same read of the same man, from the same place
 * going the same way, with the same legs left, asked the same, round the same bodies, in the same
 * frame, is the same answer, so it is worked out once and kept (`Shared`) for every caller that
 * tick. The key is everything the read reads (`legsKey`), so a kept answer is always the one a
 * fresh read would give: nothing near, nothing old.
 */
export const SHARED = {
  /** The tick the kept reads are for (the engine counts it on every tick). */
  tick: 0,
  /** Every kept read worked out afresh as well and held to it (the kept tests). */
  check: false,
  /** How many reads were answered from what was kept. */
  hits: 0,
};
const KEY_MAX = 44,
  KEY = new Float64Array(KEY_MAX),
  KEY_WORDS = new Uint32Array(KEY.buffer);
let keyN = 0;
const bodyIds = new WeakMap<object, number>();
let bodySeq = 0;
/** A planned run's own number in a read's key (`legsKey`). */
const runIds = new WeakMap<Run, number>();
let runSeq = 0;
function runId(r: Run) {
  let id = runIds.get(r);
  if (id === undefined) runIds.set(r, (id = ++runSeq));
  return id;
}
/** A missing ask (`want`, `ask`) in a key: no number a body has. */
const NONE = Infinity;
/** The bodies a man steers round in a read's key: which of them he has (`DODGE.version`) and
 *  the throw read, where they go as it has them (`DODGE.throw`). */
function dodgeKey(b: Body) {
  const v = DODGE.version ? DODGE.version(b) : 0;
  // (in a throw's read every man whose bodies go as they are going has them the same in every
  // throw; the man it goes to, and a man whose bodies change once it is out of the hands, has
  // them as that throw has them, `DODGE.byThrow`)
  // (and the man he runs round getting back in front of him, `roundOwn`)
  // (and whether the run goes for the ball loose at his feet, `forBall`)
  const r = (DODGE.roundOwn + 1) * 2 + (DODGE.forBall ? 1 : 0);
  if (!DODGE.throw) return v * THROWS * ROUNDS + r;
  const own = DODGE.byThrow ? DODGE.byThrow(b) : (b as { slot?: number }).slot === DODGE.throwTo;
  if (!own) return (v * THROWS + 1) * ROUNDS + r;
  return (v * THROWS + 2 + (DODGE.throw % (THROWS - 2))) * ROUNDS + r;
}
/** How many men a key tells apart as the one run round getting back, twice over for a run at a
 *  loose ball (`dodgeKey`). */
const ROUNDS = 64;
/** How many throws read apart a key tells (`dodgeKey`): far more than any tick reads. */
const THROWS = 1 << 20;
/** The first of a read's key (`KEY`): the read, the man, the tick, the bodies he steers round,
 *  the frame, and everything about him his legs' reads read; the read's own inputs go after. */
function legsKey(kind: number, b: Body) {
  // (the man by what is his for the game, his ratings, so every copy a read makes of him reads
  // as him: a copy differs from him only in the fields below, all of them in the key; a body
  // with none of its own by the body itself)
  const own = (b as { skill?: object }).skill ?? b;
  let id = bodyIds.get(own);
  if (id === undefined) bodyIds.set(own, (id = ++bodySeq));
  KEY[0] = kind;
  KEY[1] = id;
  KEY[2] = SHARED.tick;
  KEY[3] = dodgeKey(b);
  KEY[4] = FRAME[0];
  KEY[5] = FRAME[1];
  KEY[6] = FRAME[2];
  KEY[7] = FRAME[3];
  KEY[8] = DODGE.from;
  KEY[9] = b.x;
  KEY[10] = b.z;
  KEY[11] = b.vx;
  KEY[12] = b.vz;
  KEY[13] = b.y;
  KEY[14] = b.vy ?? 0;
  KEY[15] = b.facing;
  KEY[16] = b.energy;
  KEY[17] = b.balance;
  KEY[18] = b.load ?? 1;
  KEY[19] = b.want ? b.want[0] : NONE;
  KEY[20] = b.want ? b.want[1] : NONE;
  KEY[21] = b.ask ? b.ask[0] : NONE;
  KEY[22] = b.ask ? b.ask[1] : NONE;
  KEY[23] = b.turnIn ?? 0;
  KEY[24] = b.bendSlot ?? -1;
  KEY[25] = b.bendSide ?? 0;
  // (which man he is on the floor, the man he means to meet on it, `dodge`, and the legs his
  // ratings give him)
  KEY[26] = (b as { slot?: number }).slot ?? -1;
  KEY[27] = (b as { into?: number }).into ?? -1;
  KEY[28] = b.top;
  KEY[29] = b.plant;
  KEY[30] = b.accel;
  // (the run he planned and how far into it he is, which every read of him going on as he is
  // reads, `heldOn`)
  const on = runSince(b);
  KEY[31] = on < 0 ? -1 : runId(b.run!);
  KEY[32] = on;
  keyN = 33;
}
const SHARED_BITS = 13,
  SHARED_SLOTS = 1 << SHARED_BITS;
/** The slot a key goes in: its words hashed. */
function slotOf(n: number, words: Uint32Array, at: number) {
  let h = 0x811c9dc5 ^ n;
  for (let i = at * 2, e = at * 2 + n * 2; i < e; i++)
    h = Math.imul(h ^ words[i], 0x01000193) ^ (h >>> 15);
  return (Math.imul(h, 0x9e3779b1) >>> (32 - SHARED_BITS)) & (SHARED_SLOTS - 1);
}
/** One read's kept answers (`width` numbers each), in a fixed table of slots: each key has one
 *  slot, and a key worked out there takes it over. */
class Shared {
  readonly keys = new Float64Array(SHARED_SLOTS * KEY_MAX);
  readonly words = new Uint32Array(this.keys.buffer);
  readonly lens = new Uint8Array(SHARED_SLOTS);
  readonly vals: Float64Array;
  /** The keys of the reads being worked out now (one inside another), until they are kept. */
  private readonly held = new Float64Array(8 * KEY_MAX);
  private readonly heldWords = new Uint32Array(this.held.buffer);
  private readonly heldN = new Uint8Array(8);
  private depth = 0;
  constructor(readonly width: number) {
    this.vals = new Float64Array(SHARED_SLOTS * width);
  }
  /** Where the answer to the key now in `KEY` is kept (in `vals`), or -1: then the key is held
   *  for `keep`, once the read is worked out. */
  find() {
    const n = keyN,
      slot = slotOf(n, KEY_WORDS, 0),
      o = slot * KEY_MAX;
    // (word for word: a zero and its negative, which can turn a heading round, never the same)
    if (this.lens[slot] === n) {
      const w = this.words,
        ow = o * 2,
        m = n * 2;
      let i = 0;
      while (i < m && w[ow + i] === KEY_WORDS[i]) i++;
      if (i === m) {
        SHARED.hits++;
        return slot * this.width;
      }
    }
    const d = this.depth++;
    if (d >= 8) throw Error('Shared leg reads nested too deep.');
    for (let i = 0; i < n; i++) this.held[d * KEY_MAX + i] = KEY[i];
    this.heldN[d] = n;
    return -1;
  }
  /** The read just worked out (`find` gave -1), kept under its key: the bodies he steers round
   *  as he has them now (`version`, they may have been put together for the read). */
  keep(b: Body) {
    const d = --this.depth,
      n = this.heldN[d],
      h = d * KEY_MAX;
    this.held[h + 3] = dodgeKey(b);
    const slot = slotOf(n, this.heldWords, h),
      o = slot * KEY_MAX;
    for (let i = 0; i < n; i++) this.keys[o + i] = this.held[h + i];
    this.lens[slot] = n;
    return slot * this.width;
  }
  /** A read being worked out gave up (it threw): its held key let go. */
  drop() {
    this.depth--;
  }
}
const TIME_TO = new Shared(1),
  STOP_PLAN = new Shared(PLAN_SIZE);
/** A kept answer that a fresh read doesn't give (`SHARED.check`). */
function mismatch(what: string, kept: ArrayLike<number>, fresh: ArrayLike<number>) {
  for (let i = 0; i < fresh.length; i++)
    if (!Object.is(kept[i], fresh[i]))
      throw Error(
        `A kept ${what} is not what a fresh one gives: at ${i}, ${kept[i]} kept, ${fresh[i]} fresh.`,
      );
}
/** The body a read's steering last bent him round and the side it took him (`avoid`'s
 *  bendSlot, bendSide), carried from check to check of one read of his run as the play carries
 *  them from tick to tick: the man's own at the read's first check (`dodge`). */
const READ_BEND = new Float64Array(2);
/** The bodies as `dodge` reads them, on at what they are going: no list a call. */
const DODGE_AT: Obstacle[] = [];
const DODGE_FIELD: Field = { unit: 1, footing: 1 };
/** `dodge`'s answer: the way (ux, uz) and speed his steering asks, the seconds until the
 *  meeting it steers round (Infinity: none, the run as it was), and the soonest a body not yet
 *  near enough to steer round could be (Infinity: none), when his run is looked at again. */
export const DODGED = new Float64Array(5);
/**
 * The play's steering round the bodies in his way (`avoid`, the same function) for a read of his
 * run, at the point the read has its run re-aimed: him at (x, z) going (vx, vz) `t` seconds from
 * now (in the frame of `FRAME`), his legs asked for `ask` m/s the way (ux, uz), the bodies where
 * they are now on at what they are going (as avoid itself reads them). Into `DODGED`.
 */
function dodge(
  b: Body,
  x: number,
  z: number,
  vx: number,
  vz: number,
  t: number,
  ux: number,
  uz: number,
  ask: number,
  footing: number,
  first: boolean,
) {
  DODGED[0] = ux;
  DODGED[1] = uz;
  DODGED[2] = ask;
  DODGED[3] = Infinity;
  DODGED[4] = Infinity;
  if (first) {
    READ_BEND[0] = b.bendSlot ?? -1;
    READ_BEND[1] = b.bendSide ?? 0;
  }
  const n = DODGE.of && ask > 1e-6 ? DODGE.of(b) : 0;
  // (nobody to steer round, or no run asked: nothing he bends round after it, as `avoid` has it)
  if (!n) return ((READ_BEND[0] = -1), (READ_BEND[1] = 0), DODGED);
  const list = DODGE.list,
    on = DODGE.from + t,
    // (where he is on the floor then)
    hx = x + FRAME[0] + FRAME[2] * t,
    hz = z + FRAME[1] + FRAME[3] * t,
    run = len(ux * ask + FRAME[2], uz * ask + FRAME[3]);
  let m = 0;
  for (let i = 0; i < n; i++) {
    const o = list[i];
    // (going for the ball loose at his feet: it is no body in his way, hoops-move around)
    if (DODGE.forBall && (o.slot ?? -1) < 0) continue;
    const a = (DODGE_AT[m] ??= { x: 0, z: 0, vx: 0, vz: 0, radius: 0, hold: false, felt: false });
    m++;
    a.x = o.x + o.vx * on;
    a.z = o.z + o.vz * on;
    a.vx = o.vx;
    a.vz = o.vz;
    // (the man on him where his spot off him has gone with him: the play's own spot, engine
    // dodgeOf, followOf)
    if (o.go && o.go(hx, hz, a, on)) {
      a.vx = vx + FRAME[2];
      a.vz = vz + FRAME[3];
    }
    // (one too far off for his steering to look at yet, as `avoid` skips it: the soonest the
    // gap could close to where it looks, both going as fast as they can be going)
    const most = run + len(a.vx, a.vz),
      far = b.radius + o.radius + ROOM + most * AVOID_AHEAD,
      gap = len(a.x - hx, a.z - hz);
    if (gap > far && most > 1e-6) DODGED[4] = Math.min(DODGED[4], (gap - far) / most);
    a.radius = o.radius;
    a.slot = o.slot;
    // (his own man getting back in front of him: held only when he means to meet him,
    // hoops-move around)
    a.hold =
      DODGE.roundOwn >= 0 && o.slot === DODGE.roundOwn
        ? (b as { into?: number }).into === o.slot
        : o.holdAt
          ? o.holdAt(on)
          : o.hold;
    a.felt = o.felt;
  }
  const ox = b.x,
    oz = b.z,
    ovx = b.vx,
    ovz = b.vz,
    of = b.facing,
    // (the side his steering holds round a body: the read's own, never his changed by it)
    obs = b.bendSlot,
    obd = b.bendSide,
    wx = ux * ask + FRAME[2],
    wz = uz * ask + FRAME[3];
  // (on the floor itself: where the spot's frame has him then, going as it goes too; turned the
  // way he runs once his run is aimed again, as his steering turns him)
  b.x = hx;
  b.z = hz;
  b.vx = vx + FRAME[2];
  b.vz = vz + FRAME[3];
  if (!first) b.facing = heading(wx, wz);
  DODGE_FIELD.footing = footing;
  b.bendSlot = READ_BEND[0];
  b.bendSide = READ_BEND[1];
  try {
    avoid(b, wx, wz, DODGE_AT, DODGE_FIELD, m);
    READ_BEND[0] = b.bendSlot;
    READ_BEND[1] = b.bendSide ?? 0;
  } finally {
    b.x = ox;
    b.z = oz;
    b.vx = ovx;
    b.vz = ovz;
    b.facing = of;
    b.bendSlot = obs;
    b.bendSide = obd;
  }
  if (AVOID_MEET[0] === Infinity) return DODGED;
  const ax = AVOIDED[0] - FRAME[2],
    az = AVOIDED[1] - FRAME[3],
    l = len(ax, az),
    w = len(wx, wz),
    // (how fast the bend takes him off the way he was asked: his steering bends him only until
    // the meeting no longer has them touching, `avoid`, so as long as that takes him at it, and
    // never past the meeting itself)
    side = w > 1e-6 ? Math.abs(-wz * AVOIDED[0] + wx * AVOIDED[1]) / w : 0;
  if (l > 1e-6) {
    DODGED[0] = ax / l;
    DODGED[1] = az / l;
  }
  DODGED[2] = l;
  DODGED[3] = side > 1e-6 ? Math.min(AVOID_MEET[0], AVOID_MEET[1] / side) : AVOID_MEET[0];
  return DODGED;
}
/**
 * A moving body keeps off the bodies it sees and doesn't mean to run into: for each one its way would
 * bring within touching in the next moment (at the speeds both are going), it bends its way
 * around that body, harder and slower the sooner and closer they would meet. What it is left
 * with is the velocity it wants (`AVOIDED`). The first `n` of `others` are the bodies.
 */
export function avoid(
  b: Body,
  wx: number,
  wz: number,
  others: readonly Obstacle[],
  f: Field,
  n = others.length,
  horizon = AVOID_AHEAD,
) {
  const want = len(wx, wz);
  AVOIDED[0] = wx;
  AVOIDED[1] = wz;
  AVOID_MEET[0] = Infinity;
  AVOID_MEET[2] = -1;
  AVOID_MEET[3] = -1;
  if (want < 0.3 / f.unit) {
    b.bendSlot = -1;
    return;
  }
  let ax = 0,
    az = 0,
    slow = 0,
    cut = 0,
    bendSide = 0;
  // what he can see: ahead of him and to the sides, wider for a man who reads the floor, and a
  // glance the way he is moving; any other body behind him he runs into
  const brake = plantOf(b, f),
    view = VIEW + VIEW_READ * b.read,
    // moving, he glances the way he is going even when he faces elsewhere (a backpedal, a slide)
    moving = len(b.vx, b.vz) > GLANCE_SPEED / f.unit;
  let way = NaN;
  for (let i = 0; i < n; i++) {
    const o = others[i];
    if (o === b) continue;
    const rx = o.x - b.x,
      rz = o.z - b.z,
      min = b.radius + o.radius + ROOM / f.unit,
      gap2 = rx * rx + rz * rz;
    // (a body too far off to touch his way: no closing on it he can't stop for, and no meeting
    // it within his horizon, at the most either of them can be going; it changes nothing. The
    // brake's stop (`brakeSpeed` at least `most`) is the gap the brake takes from `most`,
    // `brakeIn`, and a tick's run at it: both against the gap squared, no root taken)
    const most = want + len(o.vx, o.vz),
      far = Math.max(
        min + most * horizon,
        b.radius + o.radius + BRACE / f.unit + Math.max(most * TICK, brakeIn(brake, most)),
      );
    if (gap2 >= far * far) continue;
    const gap = Math.sqrt(gap2);
    if (moving && way !== way) way = heading(b.vx, b.vz);
    const at = heading(rx, rz);
    // (a man he is body to body with he feels wherever he is: a box out's man at his back)
    if (
      !o.felt &&
      Math.abs(wrap(at - b.facing)) > view &&
      !(moving && Math.abs(wrap(at - way)) < GLANCE)
    )
      continue;
    // no closing on him faster than the room left lets him stop with a plant, short of a brace
    // gap, so a man coming fast starts slowing as far out as he needs to
    if (gap > 1e-6) {
      const ux = rx / gap,
        uz = rz / gap,
        closing = (wx - o.vx) * ux + (wz - o.vz) * uz,
        room = Math.max(0, gap - b.radius - o.radius - BRACE / f.unit),
        most = brakeSpeed(brake, room);
      if (closing > most) {
        wx -= ux * (closing - most);
        wz -= uz * (closing - most);
        if (closing - most > cut) {
          cut = closing - most;
          AVOID_MEET[3] = o.slot ?? -1;
        }
      }
    }
    if (o.hold) continue;
    const vx = wx - o.vx,
      vz = wz - o.vz,
      v2 = vx * vx + vz * vz;
    if (v2 < 1e-6) continue;
    const t = clamp((rx * vx + rz * vz) / v2, 0, horizon);
    if (t <= 0) continue;
    const mx = rx - vx * t,
      mz = rz - vz * t,
      m = len(mx, mz);
    if (m >= min) continue;
    const urgency = (1 - m / min) * Math.sqrt(1 - t / horizon);
    let sx = -mx,
      sz = -mz,
      sl = len(sx, sz);
    // (a man going across his way, by more before they meet than the miss: he goes behind him,
    // the way the man is coming from, every tick the same side; a miss that side of the man
    // moves with the man, and bending off it would have them both stepping the same way)
    const vl = Math.sqrt(v2),
      nx = -vz / vl,
      nz = vx / vl,
      across = o.vx * nx + o.vz * nz,
      // (round the body he bent round last tick, the side he took then: `bendSide`)
      held =
        o.slot !== undefined && o.slot >= 0 && o.slot === b.bendSlot && (b.bendSide ?? 0) !== 0,
      // (behind him, the side the man is coming from)
      behind = across > 0 ? -1 : 1,
      // (holding the other side round him from the tick before, in front of him: he goes over
      // behind only once the man's going across is well past the miss, `CROSS_SWITCH` times it,
      // never back and forth on a hair either side of where the two rules meet)
      past = held && b.bendSide !== behind ? CROSS_SWITCH : 1;
    if (Math.abs(across) * t > m * past) {
      const k = behind;
      sx = nx * k;
      sz = nz * k;
      sl = 1;
    } else {
      if (sl < 1e-6) {
        sx = -vz;
        sz = vx;
        sl = Math.sqrt(v2);
      }
      // (round the body he bent round last tick, the side he took then: a meeting near head on
      // never has him flipping sides tick to tick, the miss swinging over as he bends)
      const on = sx * nx + sz * nz;
      if (held && on * (b.bendSide as number) < 0) {
        sx -= 2 * on * nx;
        sz -= 2 * on * nz;
      }
    }
    ax += (sx / sl) * want * urgency;
    az += (sz / sl) * want * urgency;
    if (urgency > slow) {
      AVOID_MEET[0] = t;
      AVOID_MEET[1] = min - m;
      AVOID_MEET[2] = o.slot ?? -1;
      bendSide = sx * nx + sz * nz >= 0 ? 1 : -1;
    }
    slow = Math.max(slow, urgency);
  }
  const k = 1 - 0.5 * slow;
  AVOIDED[0] = (wx + ax) * k;
  AVOIDED[1] = (wz + az) * k;
  b.bendSlot = AVOID_MEET[0] === Infinity ? -1 : AVOID_MEET[2];
  b.bendSide = bendSide;
}
/** How far past the miss a man's going across has to be (times it) to take a man already
 *  steering in front of him over to behind him (`avoid`). */
const CROSS_SWITCH = 2; // @scale: twice the miss
/** How far ahead (seconds) a moving body sees a collision coming, and the gap he means to stop
 *  short of another body: he never closes on it faster than he could stop before it. */
const AVOID_AHEAD = 1;
export const BRACE = 0.1;
/** How far around from where he faces a man sees a body coming (radians each side), and how much
 *  wider his court sense makes it. */
const VIEW = 1.4,
  VIEW_READ = 0.6;
/** Moving faster than this, he glances this far either side of the way he is going. */
const GLANCE_SPEED = 1,
  GLANCE = 0.6;

/** A body's legs between ticks: where he is, how he is moving, the way he faces, the ticks of
 *  push-off he has left and the seconds until his feet are back on the floor. */
type Legs = {
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  pushOff: number;
  air: number;
};

/** Seconds until his feet are back on the floor from a jump (none on it). */
export function airLeft(b: Body) {
  if (b.y <= OFF_FLOOR) return 0;
  const up = b.vy ?? 0;
  return (up + Math.sqrt(Math.max(0, up * up + 2 * G * (b.y - OFF_FLOOR)))) / G;
}
/** His reaction time (seconds): how long something another man shows takes him to react to. */
export const reactionOf = (b: Body) => b.react * TICK;
/** How long he goes on as he is before he goes: his reaction (`true`), none (`false`), or as
 *  long as given; never before his feet are back on the floor. */
const lagOf = (b: Body, react: boolean | number) =>
  Math.max(airLeft(b), react === true ? reactionOf(b) : react === false ? 0 : Math.max(0, react));
/**
 * The AI's reads of how a man gets somewhere are rated, in closed form, never his legs played
 * forward (the play's own legs, `stride`, are the real thing): through his reaction he carries
 * on as he is going; then he kills what he has going the wrong way, across the way to the point
 * or away from it, at his plant; then he runs at it, his first step fading as he nears his top
 * speed (`legs`: accel × (1 − v ⁄ top)), all of it as fresh, steady and free (`load`) as he
 * is and no quicker than his footing holds. Arriving stopped (his steering's, `aimTo`), he
 * brakes at his plant over the last of it.
 */
type Rate = { top: number; acc: number; plant: number; cap: number; k: number; going: number };
// (each caller its own record, filled in place: nothing is made for it)
const newRate = (): Rate => ({ top: 1, acc: 1, plant: 1, cap: 1, k: 0, going: 0 });
const RATE_TO = newRate(),
  RATE_GAP = newRate(),
  RATE_OVER = newRate(),
  RATE_COVER = newRate(),
  RATE_STOP = newRate();
function rateOf(
  b: Body,
  load: number,
  footing: number,
  cap: number,
  r: Rate,
  going = 0,
  across = 0,
): Rate {
  const f = freshness(b) * steadiness(b),
    grip = footing * G,
    top = Math.max(1e-6, b.top * f * load);
  r.acc = Math.max(1e-6, Math.min(b.accel * f * load, grip));
  r.plant = Math.max(1e-6, Math.min(b.plant * f, grip));
  // (how fast his speed-up closes on his top, as the legs play it a tick at a time: each tick
  // takes its share of what is left, `legs`)
  r.k = -DM.log(1 - Math.min(0.99, (r.acc * TICK) / top)) / TICK;
  // (his first step fades as he nears his top, `legs`, whatever he asks; he goes no faster
  // than he asks, `cap`. Run in a frame going `going` his way and `across` it (`runWith`), what
  // is left to gain there is what his top closes along the line, `withLine`, his speed-up
  // closing on it as fast)
  r.top = Math.max(
    1e-6,
    across === 0 ? top - going : Math.sqrt(Math.max(0, top * top - across * across)) - going,
  );
  r.cap = Math.max(1e-6, Math.min(cap, r.top));
  r.going = going;
  return r;
}
/** A run the way (ux, uz) from going (vx, vz): what he has going across it he kills at his plant
 *  as he goes (the legs turn him and speed him up at once, `legs`), so it costs him no time;
 *  what he has going away from it he kills first at his plant, carried on back meanwhile. Written
 *  into `SET`: the time that kill takes, how far back it carries him, and the speed he has the
 *  right way to run on from. */
const SET = new Float64Array(3);
/**
 * The legs play a tick at a time (`stride`): his speed changes, then he moves on at what it is
 * now. So over any stretch the run they play is ahead of the smooth one by this many seconds of
 * the speed he gained over it (behind by as much of what he lost): every closed form of his run
 * takes it in, and reads him where his legs have him.
 */
const STEP = TICK / 2;
function setOff(r: Rate, vx: number, vz: number, ux: number, uz: number) {
  // (in a frame going `going` his way, `runWith`: what he kills is what he has going away on the
  // floor, the frame going on meanwhile, and he runs on from standing on the floor)
  const g = r.going,
    along = vx * ux + vz * uz,
    away = Math.max(0, -(along + g));
  SET[0] = away / r.plant;
  SET[1] = Math.max(0, (away * away) / (2 * r.plant) - STEP * away) + g * SET[0];
  SET[2] = Math.min(Math.max(-g, along), (r.top + g) * 1.5 - g);
}
/** How far the run has him `t` seconds after setting off from `v0`, and how fast he is going. */
function runFar(r: Rate, v0: number, t: number) {
  if (t <= 0) return 0;
  // (a tick at a time, as the legs play it: `STEP`)
  return smoothFar(r, v0, t) + STEP * (runSpeed(r, v0, t) - v0);
}
function smoothFar(r: Rate, v0: number, t: number) {
  // (going faster than he asks: braking down to it at his plant, as the legs do, `legs`, and
  // the carry, `runAt`)
  if (v0 >= r.cap) {
    const kb = Math.min(t, (v0 - r.cap) / r.plant);
    return v0 * kb - (r.plant * kb * kb) / 2 + r.cap * (t - kb);
  }
  // (speeding up toward his top, till he goes as fast as he asks: `capAt`, then on at it)
  const k = r.k,
    tc = capAt(r, v0),
    u = Math.min(t, tc),
    far = r.top * u - ((r.top - v0) * (1 - DM.exp(-k * u))) / k;
  return t <= tc ? far : far + r.cap * (t - tc);
}
/** Seconds from `v0` until his speed-up has him as fast as he asks (never, asking his top). */
function capAt(r: Rate, v0: number) {
  if (r.cap >= r.top - 1e-9) return Infinity;
  return DM.log((r.top - v0) / (r.top - r.cap)) / r.k;
}
const runSpeed = (r: Rate, v0: number, t: number) =>
  v0 >= r.cap
    ? Math.max(r.cap, v0 - r.plant * Math.max(0, t))
    : Math.min(r.cap, r.top - (r.top - v0) * DM.exp(-r.k * Math.max(0, t)));
/** Seconds after setting off from `v0` until the run has him `d` along. */
function runTime(r: Rate, v0: number, d: number) {
  if (d <= 0) return 0;
  let t = d / Math.max(r.cap, v0);
  for (let i = 0; i < 8; i++) {
    const miss = runFar(r, v0, t) - d;
    if (Math.abs(miss) < 1e-6) break;
    t = Math.max(0, t - miss / Math.max(1e-6, runSpeed(r, v0, t)));
  }
  return t;
}
/** The read's mode: braking onto the point (`arriving`) and the most speed asked of his legs. */
const ARRIVE = { on: false, cap: Infinity };
/** How far the right way he is `t` seconds into a run set off as `SET` has it, and how fast.
 *  (Killing what he has going away from it only while there is any to kill: a man already going
 *  the right way is on his run from its first moment, going as fast as he is.) */
function setFar(r: Rate, t: number) {
  if (t < SET[0]) {
    const away = SET[0] * r.plant;
    return -away * t + (r.plant * t * t) / 2 + STEP * r.plant * t - r.going * t;
  }
  return runFar(r, SET[2], t - SET[0]) - SET[1];
}
const setSpeed = (r: Rate, t: number) =>
  t < SET[0] ? -SET[0] * r.plant + r.plant * t - r.going : runSpeed(r, SET[2], t - SET[0]);
/** How fast a run set off as `SET` has him speeding up `t` seconds in (unit/s²). */
function setAcc(r: Rate, t: number) {
  if (t < SET[0]) return r.plant;
  const v0 = SET[2],
    v = runSpeed(r, v0, t - SET[0]);
  if (v0 >= r.cap) return v > r.cap + 1e-12 ? -r.plant : 0;
  return v >= r.cap - 1e-12 ? 0 : r.k * (r.top - v);
}
/** The most Newton steps `arriveFar` takes for when his braking starts (each a halving where a
 *  step would leave the bracket). */
const ARRIVE_STEPS = 24;
/** Seconds to cover `d` the way (ux, uz) from going (vx, vz) (a run, then braking when arriving). */
function rateTime(r: Rate, vx: number, vz: number, ux: number, uz: number, d: number) {
  setOff(r, vx, vz, ux, uz);
  const t = SET[0] + runTime(r, SET[2], d + SET[1]);
  return t + (ARRIVE.on ? setSpeed(r, t) / (2 * r.plant) : 0);
}
/** How far the way (ux, uz) he gets in `t` seconds from going (vx, vz), toward a point `d` off
 *  (arriving: braking onto it, `arriveFar`). */
function rateFar(r: Rate, vx: number, vz: number, ux: number, uz: number, t: number, d = Infinity) {
  if (t <= 0) return 0;
  setOff(r, vx, vz, ux, uz);
  return ARRIVE.on ? arriveFar(r, t, d) : setFar(r, t);
}
/** How fast he is going the right way at the end of the last `arriveFar`. */
let ARRIVED = 0;
/**
 * How far a run set off as `SET` has him `t` seconds in, arriving stopped at a point `d` along, as
 * his steering takes him there (`aimTo`: never asking more than his plant stops him in,
 * `brakeSpeed`): his run as it goes until it is as fast as that still stops him short of it
 * (`stops`), from then braking at his plant onto it, a tick at a time (`STEP`). How fast he is
 * going then into `ARRIVED`.
 */
function arriveFar(r: Rate, t: number, d: number, kept = -1) {
  const p = r.plant,
    // (from going `v` now, the ticks after this moment take v²/2p − STEP·v to stop him: each
    // brakes first, then moves him on)
    stops = (v: number) => Math.max(0, (v * v) / (2 * p) - STEP * v),
    over = (u: number) => setFar(r, u) + stops(Math.max(0, setSpeed(r, u))) - d;
  if (!(d < Infinity) || over(t) <= 0) {
    ARRIVED = setSpeed(r, t);
    return setFar(r, t);
  }
  // (the same run onto the same point read again at another time, as a planned run is
  // (`stopPlan`): his braking starts when it did)
  if (kept >= 0) return braked(r, t, d, (BRAKE_AT = kept));
  // (when his braking starts: the first moment his run would carry him past it braking from then,
  // solved on Newton's step from his speed and speed-up there, kept inside the bracket: halving
  // wherever a step would leave it)
  let lo = 0,
    hi = t,
    u = t;
  if (over(0) < 0) {
    let f = over(u);
    for (let i = 0; i < ARRIVE_STEPS && Math.abs(f) > 1e-7 && hi - lo > 1e-9; i++) {
      if (f < 0) lo = u;
      else hi = u;
      const v = Math.max(0, setSpeed(r, u)),
        slope = v + (v * v > 2 * p * STEP * v ? (v / p - STEP) * setAcc(r, u) : 0),
        n = slope > 1e-9 ? u - f / slope : NaN;
      u = n > lo && n < hi ? n : (lo + hi) / 2;
      f = over(u);
    }
    // (met to the step's tolerance on either side: it starts there, never a whole bracket later
    // because the last step landed a hair short)
    if (f < -1e-7) lo = u;
    else hi = u;
  } else hi = 0;
  return braked(r, t, d, (BRAKE_AT = hi));
}
/** When the braking of the last `arriveFar` that braked started (seconds into its run). */
let BRAKE_AT = -1;
/** `arriveFar` from his braking's start `tb`: braking at his plant onto the point. */
function braked(r: Rate, t: number, d: number, tb: number) {
  const p = r.plant,
    sb = setFar(r, tb),
    vb = Math.max(0, setSpeed(r, tb)),
    k = Math.min(t - tb, vb / p);
  ARRIVED = vb - p * k;
  return Math.min(d, sb + vb * k - (p * k * k) / 2 - STEP * p * k);
}
/**
 * His reaction's carry (`carry`): he carries on with what his legs were last asked (`want`), as
 * the legs play it (`legs`), given in one closed form: what he has going across the run he asks
 * for he kills at his plant; along it, faster than he asks he brakes at his plant down to it,
 * slower he speeds up as a run does (`runFar`: his first step fading as he nears his speed, never
 * past his top or what he asks), and what he has going against it he kills first (`setOff`); all
 * of it as fresh, steady and free as he is, on his footing. With his hips still turning to the
 * way he asks, at what they allow him as they face now until they are round (`turnIn`), then on
 * from there at what he asks (`ask`), as `stride` plays it. Worked out into reused records:
 * nothing is made for it.
 */
const newCarry = () => ({
  vx: 0,
  vz: 0,
  ux: 0,
  uz: 0,
  // (how fast he asks to go, and how fast he is going along that way and across it)
  ask: 0,
  along: 0,
  across: 0,
  rate: newRate(),
  set: new Float64Array(3),
  // (how long he is still in the air: his legs have nothing to push on till he lands)
  air: 0,
  // (his hips still turning to the way he asks: how long that takes, and what he asks once they
  // are round, `stride`; 0 with nothing more to turn)
  turn: 0,
  ax: 0,
  az: 0,
  body: null as Body | null,
  footing: 1,
});
const CARRY = newCarry(),
  // (the run once his hips are round: `carryAt`)
  CARRY_ON = newCarry();
/** Sets a carry going (vx, vz), asked (wx, wz), `air` seconds still off the floor. */
function setCarry(
  c: typeof CARRY,
  b: Body,
  footing: number,
  vx: number,
  vz: number,
  wx: number,
  wz: number,
  air: number,
) {
  const w = len(wx, wz),
    v = len(vx, vz);
  c.vx = vx;
  c.vz = vz;
  c.ask = w;
  // (asked to stop: he brakes along the way he is going)
  if (w > 1e-9) {
    c.ux = wx / w;
    c.uz = wz / w;
  } else if (v > 1e-9) {
    c.ux = vx / v;
    c.uz = vz / v;
  } else {
    c.ux = 1;
    c.uz = 0;
  }
  c.along = vx * c.ux + vz * c.uz;
  c.across = -vx * c.uz + vz * c.ux;
  c.air = air;
  rateOf(b, b.load ?? 1, footing, Math.max(1e-6, w), c.rate);
  setOff(c.rate, c.along, 0, 1, 0);
  c.set.set(SET);
  c.turn = 0;
  c.body = b;
  c.footing = footing;
  return c;
}
function carry(b: Body, footing = 1, wx?: number, wz?: number) {
  // (asked nothing given: what his legs were last asked, at what his hips allow now until they
  // are round, `stride`)
  if (wx === undefined || wz === undefined) {
    const c = setCarry(
      CARRY,
      b,
      footing,
      b.vx,
      b.vz,
      b.want ? b.want[0] : b.vx,
      b.want ? b.want[1] : b.vz,
      airLeft(b),
    );
    if (b.ask && (b.turnIn ?? 0) > 1e-9 && b.want) {
      c.turn = b.turnIn!;
      c.ax = b.ask[0];
      c.az = b.ask[1];
    }
    return c;
  }
  return setCarry(CARRY, b, footing, b.vx, b.vz, wx, wz, airLeft(b));
}
/** Where the carry has him (from where he is) `t` seconds on, and how he is going then: into
 *  `CARRY_AT` (x, z, vx, vz). */
const CARRY_AT = new Float64Array(4);
function carryAt(c: typeof CARRY, all: number) {
  // (his hips round before then: on from there at what he asks of them once they are)
  if (c.turn > 0 && all > c.turn + c.air) {
    const at = runAt(c, c.turn + c.air),
      [x, z, vx, vz] = [at[0], at[1], at[2], at[3]],
      on = runAt(
        setCarry(CARRY_ON, c.body!, c.footing, vx, vz, c.ax, c.az, 0),
        all - c.turn - c.air,
      );
    on[0] += x;
    on[1] += z;
    return on;
  }
  return runAt(c, all);
}
/** One run of a carry (`carryAt`), its hips' turn apart. */
function runAt(c: typeof CARRY, all: number) {
  const r = c.rate,
    p = r.plant,
    // (in the air he goes on as he left the floor; his legs take over once he is down)
    up = Math.min(Math.max(0, all), c.air),
    t = Math.max(0, all - up),
    ox = c.vx * up,
    oz = c.vz * up;
  // across: killed at his plant
  const ka = Math.min(Math.max(0, t), Math.abs(c.across) / p),
    sg = Math.sign(c.across),
    q = c.across * ka - (sg * p * ka * ka) / 2 - STEP * sg * p * ka,
    qv = c.across - sg * p * ka;
  // along: braked to what he asks, or a run up to it
  let s: number, sv: number;
  if (c.along >= c.ask) {
    const kb = Math.min(Math.max(0, t), (c.along - c.ask) / p);
    s = c.along * kb - (p * kb * kb) / 2 + c.ask * Math.max(0, t - kb) - STEP * p * kb;
    sv = c.along - p * kb;
  } else {
    SET.set(c.set);
    s = setFar(r, Math.max(0, t));
    sv = Math.min(c.ask, setSpeed(r, Math.max(0, t)));
  }
  CARRY_AT[0] = ox + s * c.ux - q * c.uz;
  CARRY_AT[1] = oz + s * c.uz + q * c.ux;
  CARRY_AT[2] = sv * c.ux - qv * c.uz;
  CARRY_AT[3] = sv * c.uz + qv * c.ux;
  return CARRY_AT;
}
/** Where his reaction of `lag` seconds leaves him (from where he is, at 0, 0), and how he is
 *  going then: into `into` (a reused record unless one is given to keep). */
function carried(b: Body, lag: number, footing = 1, into: Legs = HELD_END): Legs {
  const at = heldOn(b, carry(b, footing), lag);
  into.x = at[0];
  into.z = at[1];
  into.vx = at[2];
  into.vz = at[3];
  into.facing = b.facing;
  into.pushOff = 0;
  into.air = 0;
  return into;
}
const HELD_END: Legs = { x: 0, z: 0, vx: 0, vz: 0, facing: 0, pushOff: 0, air: 0 };
/**
 * Where his legs have him `t` seconds on going on as he is, from where he is (into `CARRY_AT`:
 * x, z, vx, vz): on the floor on the run he planned on his last look, as his legs run it
 * (`plannedAt`); off it, on with what his legs were last asked (`c`, his `carry`). Every read of
 * him carrying on through a reaction reads this.
 */
function heldOn(b: Body, c: typeof CARRY, t: number) {
  const on = b.y <= OFF_FLOOR && !b.up ? runSince(b) : -1;
  if (on < 0) return carryAt(c, t);
  const r = plannedAt(b.run!, on + t);
  CARRY_AT[0] = r[0] - b.x;
  CARRY_AT[1] = r[1] - b.z;
  CARRY_AT[2] = r[2];
  CARRY_AT[3] = r[3];
  return CARRY_AT;
}
/**
 * Where his legs have him `t` seconds on, given (nothing played a tick at a time): the run he is
 * on turning into the one he asks for at his plant (`carry`), and stopped at the spot he is going
 * to once he gets that far. Going to (x, z) as hard as `speed`, that is the run he asks for and
 * the spot; otherwise the run his legs were last asked for (`want`) and his `toward`. Into
 * `GONE`, from where he is.
 */
export function goneTo(b: Body, t: number, x?: number, z?: number, speed = b.top, footing = 1) {
  // (no spot given: on as he is going, to the spot he is steering to if he is, `onCourse`)
  if (x === undefined || z === undefined) {
    const at = onCourse(b, t, footing);
    GONE[0] = b.x + at[0];
    GONE[1] = b.z + at[1];
    return GONE;
  }
  const d = len(x - b.x, z - b.z),
    k = d > 1e-9 ? speed / d : 0,
    at = carryAt(carry(b, footing, (x - b.x) * k, (z - b.z) * k), t);
  let gx = b.x + at[0],
    gz = b.z + at[1];
  // (no further than the spot he means to stop at: once his run has him up to it along the way
  // there, never sooner, however far what he had going the other way carried him first; stopped
  // on it then, `STOPPED`)
  STOPPED[0] = 0;
  if (d > 1e-9 && ((gx - b.x) * (x - b.x) + (gz - b.z) * (z - b.z)) / d >= d) {
    gx = x;
    gz = z;
    STOPPED[0] = 1;
  }
  GONE[0] = gx;
  GONE[1] = gz;
  return GONE;
}
/** Where `goneTo` has him (x, z). */
export const GONE = new Float64Array(2);
/** 1 when `goneTo` last had him stopped on the spot he was going to, else 0. */
export const STOPPED = new Uint8Array(1);

/**
 * How many seconds he needs to get to a point from where he is, moving as he is: through his
 * reaction (`reactionOf`, or `react` seconds given) he carries on as he is going, then he runs at
 * it (`rateTime`). What the AI uses to decide who gets somewhere first, and what a defender's
 * chances rest on.
 */
export function timeTo(
  b: Body,
  x: number,
  z: number,
  react: boolean | number = true,
  load = b.load ?? 1,
  footing = 1,
) {
  // (the same read of the same man this tick: worked out once, `SHARED`)
  legsKey(1, b);
  KEY[keyN++] = x;
  KEY[keyN++] = z;
  KEY[keyN++] = react === true ? -1 : react === false ? -2 : react;
  KEY[keyN++] = load;
  KEY[keyN++] = footing;
  KEY[keyN++] = ARRIVE.on ? 1 : 0;
  KEY[keyN++] = ARRIVE.cap;
  const c = TIME_TO,
    at = c.find();
  if (at >= 0) {
    if (SHARED.check) {
      ONE[0] = timeFresh(b, x, z, react, load, footing);
      mismatch('timeTo', c.vals.subarray(at, at + 1), ONE);
    }
    return c.vals[at];
  }
  let t: number;
  try {
    t = timeFresh(b, x, z, react, load, footing);
  } catch (err) {
    c.drop();
    throw err;
  }
  c.vals[c.keep(b)] = t;
  return t;
}
const ONE = new Float64Array(1);
function timeFresh(
  b: Body,
  x: number,
  z: number,
  react: boolean | number,
  load: number,
  footing: number,
) {
  const dx = x - b.x,
    dz = z - b.z,
    d = len(dx, dz),
    lag = lagOf(b, react),
    r = rateOf(b, load, footing, ARRIVE.cap, RATE_TO);
  if (d < 1e-6) return lag;
  if (lag <= 0) return timeRun(b, x, z, 0, b.vx, b.vz, dx, dz, d, r, load, footing);
  // (on his way through it while he is still reacting: a tick at a time along his carry, the
  // last at his reaction's end)
  const ux = dx / d,
    uz = dz / d;
  if (!ARRIVE.on) {
    const c = carry(b, footing),
      n = Math.floor(lag / TICK + 1e-9);
    let s0 = 0,
      t0 = 0;
    for (let i = 1; i <= n + 1; i++) {
      const t1 = i <= n ? i * TICK : lag,
        at1 = heldOn(b, c, t1),
        s1 = at1[0] * ux + at1[1] * uz;
      if (s1 >= d) return t0 + (t1 - t0) * clamp((d - s0) / Math.max(1e-12, s1 - s0), 0, 1);
      s0 = s1;
      t0 = t1;
    }
  }
  const at = carried(b, lag, footing);
  const rx = dx - at.x,
    rz = dz - at.z,
    rd = len(rx, rz);
  return rd < 1e-6 ? lag : timeRun(b, x, z, lag, at.vx, at.vz, rx, rz, rd, r, load, footing);
}
/** `timeTo`'s run from his reaction's end (`lag` seconds on, `rx`, `rz` from the point, going
 *  vx, vz): straight at it (`rateTime`); with a body in his way there, the way his steering
 *  bends him round it until he is past it (`dodge`, the plan's own bent leg, `stopPlan`), then
 *  straight at it from there. */
function timeRun(
  b: Body,
  x: number,
  z: number,
  lag: number,
  vx: number,
  vz: number,
  rx: number,
  rz: number,
  rd: number,
  r: Rate,
  load: number,
  footing: number,
) {
  const ux = rx / rd,
    uz = rz / rd,
    g = dodge(
      b,
      x - rx,
      z - rz,
      vx,
      vz,
      lag,
      ux,
      uz,
      Math.min(r.cap, brakeSpeed(r.plant, rd)),
      footing,
      true,
    );
  if (!(g[3] < Infinity && g[3] > TICK)) {
    const straight = rateTime(r, vx, vz, ux, uz, rd);
    if (!(g[4] < straight)) return lag + straight;
  }
  // (his run's legs as the plan bends them round a body, `stopPlan`, through the last it bends;
  // from there straight at it. None bent: straight at it from the start)
  const plan = stopPlan(b, x, z, lag, load, footing, ARRIVE.cap, 0, 0, PLAN_TIME);
  let t = lag,
    from = -1;
  for (let leg = 0, u = lag; leg < plan[1] - 1; leg++) {
    const o = PLAN_HEAD + leg * PLAN_LEG;
    u += plan[o + 9];
    if (plan[o + 20]) {
      t = u;
      from = o + PLAN_LEG;
    }
  }
  if (from < 0) return lag + rateTime(r, vx, vz, ux, uz, rd);
  const ex = x - plan[from],
    ez = z - plan[from + 1],
    ed = len(ex, ez);
  return t + (ed < 1e-6 ? 0 : rateTime(r, plan[from + 2], plan[from + 3], ex / ed, ez / ed, ed));
}
/** Where a man's reaction has carried him when he goes (`lag` seconds on), with what a read of
 *  his run from there starts from: worked out once for every point a race reads him at
 *  (`gapFrom`). */
export type HeldRead = { at: Legs; lag: number; fresh: number; load: number; grip: number };
export function heldRead(b: Body, lag: number, load = b.load ?? 1, footing = 1): HeldRead {
  return {
    at: carried(b, lag, footing, { x: 0, z: 0, vx: 0, vz: 0, facing: 0, pushOff: 0, air: 0 }),
    lag,
    fresh: freshness(b) * steadiness(b),
    load,
    grip: footing * G,
  };
}
/** Where he is `t` seconds into a hold of `lag` (`carried`), no later than its end, from where he
 *  is (at 0, 0): across, then along. */
export function heldX(b: Body, lag: number, t: number, footing = 1) {
  return heldOn(b, carry(b, footing), Math.min(t, lag))[0];
}
export function heldZ(b: Body, lag: number, t: number, footing = 1) {
  return heldOn(b, carry(b, footing), Math.min(t, lag))[1];
}
/** Where he is `t` seconds into a hold of `lag` (`carried`), across and along at once (`heldX`,
 *  `heldZ`), from where he is: into a reused record (x, z, vx, vz). */
export function heldXZ(b: Body, lag: number, t: number, footing = 1) {
  return onCourse(b, Math.min(t, lag), footing);
}
/**
 * Where his legs have him `t` seconds on going on as he is (from where he is, and how he is going
 * then: into `CARRY_AT`, x, z, vx, vz): a man steering to a spot (`toward`, the spot and the most
 * he asks) on to it as his steering takes him there, braking onto it (`runToStop`, the play's
 * `aimTo` a tick at a time); any other on with what his legs were last asked (`carry`).
 */
export function onCourse(b: Body, t: number, footing = 1) {
  // (on the run he planned on his last look, as his legs run it: `plannedAt`)
  const on = runSince(b);
  if (on >= 0 && b.y <= OFF_FLOOR && !b.up) {
    const r = plannedAt(b.run!, on + t);
    CARRY_AT[0] = r[0] - b.x;
    CARRY_AT[1] = r[1] - b.z;
    CARRY_AT[2] = r[2];
    CARRY_AT[3] = r[3];
    return CARRY_AT;
  }
  const to = b.toward;
  if (!to) return carryAt(carry(b, footing), t);
  const r = runToStop(b, to[0], to[1], t, 0, b.load ?? 1, footing, to[2]);
  CARRY_AT[0] = r[0] - b.x;
  CARRY_AT[1] = r[1] - b.z;
  CARRY_AT[2] = r[2];
  CARRY_AT[3] = r[3];
  return CARRY_AT;
}
/** `gapIn` read from his reaction's end already worked out (`heldRead`), `t` no sooner than it. */
export function gapFrom(b: Body, h: HeldRead, x: number, z: number, t: number) {
  const at = h.at,
    rx = x - b.x - at.x,
    rz = z - b.z - at.z,
    rd = len(rx, rz);
  if (rd < 1e-6) return 0;
  const r = rateOf(b, h.load, h.grip / G, Infinity, RATE_GAP);
  return Math.max(0, rd - rateFar(r, at.vx, at.vz, rx / rd, rz / rd, t - h.lag, rd));
}
/**
 * How far from a point he still is `t` seconds on, running at it all out after he reacts
 * (`react`, as `coverIn`): his reaction's way counted where it takes him, toward the point or
 * away from it or across, and the run from there. 0 when he gets to it.
 */
export function gapIn(
  b: Body,
  x: number,
  z: number,
  t: number,
  react: boolean | number = true,
  load = b.load ?? 1,
  footing = 1,
) {
  const dx = x - b.x,
    dz = z - b.z,
    d = len(dx, dz),
    lag = lagOf(b, react);
  if (t <= 0) return d;
  if (t < lag) {
    const c = carry(b, footing);
    const at = heldOn(b, c, t);
    return len(dx - at[0], dz - at[1]);
  }
  const at = carried(b, lag, footing),
    rx = dx - at.x,
    rz = dz - at.z,
    rd = len(rx, rz);
  if (rd < 1e-6) return 0;
  const r = rateOf(b, load, footing, ARRIVE.cap, RATE_GAP);
  return Math.max(0, rd - rateFar(r, at.vx, at.vz, rx / rd, rz / rd, t - lag, rd));
}
/** How many seconds he needs to run `d` on the way he is going, from how fast he is going (a
 *  standstill: from it), on his ratings (`rateTime`): a way round a body, a stretch of a line. */
export function timeOver(b: Body, d: number, load = b.load ?? 1, footing = 1) {
  const v = len(b.vx, b.vz),
    [ux, uz] = v > 1e-9 ? [b.vx / v, b.vz / v] : [1, 0];
  return rateTime(
    rateOf(b, load, footing, Infinity, RATE_OVER),
    b.vx,
    b.vz,
    ux,
    uz,
    Math.max(0, d),
  );
}
/** How far he gets in `t` seconds from a standstill, all out, on his ratings (`runFar`). */
export function farFromStill(b: Body, t: number, load = b.load ?? 1, footing = 1) {
  return t <= 0 ? 0 : runFar(rateOf(b, load, footing, Infinity, RATE_OVER), 0, t);
}
/** Where his reaction leaves him, from where he is (`x`, `z`), and how fast he is going then. */
export function heldAt(b: Body, lag: number, _load = 1, footing = 1) {
  // (on his course: a man steering to a spot on to it, as every read of where his legs have him,
  // `onCourse`)
  const at = onCourse(b, lag, footing);
  return { x: at[0], z: at[1], v: len(at[2], at[3]), vx: at[2], vz: at[3] };
}
/** A cell's step: how much faster than he is a read's bound starts him (`reachStart`). */
const RUN_V = 0.5;
/**
 * The farthest he can get from where his reaction leaves him (`heldAt`), tick by tick after it
 * (`reachBy`): from how fast he is going then, as fast as his legs ever let him speed up (his
 * first step, or his plant off a push-off, up the way he goes, and a plant's worth across it),
 * never past his top speed. Every read of him goes no farther.
 */
export function reachStart(b: Body, lag: number, load = b.load ?? 1, footing = 1): ReachRun {
  const at = carried(b, lag, footing),
    fresh = freshness(b) * steadiness(b),
    grip = footing * G,
    v = len(at.vx, at.vz) + RUN_V * 1.5,
    cap = Math.max(b.top * fresh * load, v);
  return {
    s: Math.min(cap, v),
    d: 0,
    k: 0,
    ds: [0],
    push: b.pushOff ?? 0,
    cap,
    across: Math.min(b.plant * fresh, grip) * TICK,
    first: Math.min(b.accel * fresh * load, grip) * TICK,
    plant: Math.min(Math.max(b.accel, b.plant) * fresh * load, grip) * TICK,
    // (the most his going one way changes in a tick: driving or planting along the way he goes,
    // planting across it)
    turn:
      len(
        Math.max(
          Math.min(Math.max(b.accel, b.plant) * fresh * load, grip),
          Math.min(b.plant * fresh, grip),
        ),
        Math.min(b.plant * fresh, grip),
      ) * TICK,
  };
}
/**
 * The farthest he gets one way in `k` ticks after his reaction (`reachStart`), going `u` that
 * way as it leaves him (a cell's step faster): his going that way changes no faster than his
 * legs change it (`turn`), never past his top speed. A man going away from a point has to stop
 * and come back before he gains on it. The most of any time up to then.
 */
export function towardBy(r: ReachRun, u: number, k: number) {
  const u0 = u + RUN_V * 1.5,
    a = r.turn,
    // (the ticks before he is at his top speed that way)
    j = a > 0 ? Math.max(0, Math.min(k, Math.floor((r.cap - u0) / a))) : k;
  // (no less than none: a read of him sooner than `k` ticks, a move whose hands come sooner, has
  // him no farther back than where he starts)
  return Math.max(0, TICK * (j * u0 + (a * j * (j + 1)) / 2 + (k - j) * r.cap));
}
export type ReachRun = {
  s: number;
  d: number;
  k: number;
  /** The farthest he gets by each tick laid out so far (`reachBy`). */
  ds: number[];
  push: number;
  cap: number;
  across: number;
  first: number;
  plant: number;
  turn: number;
};
/** The farthest he gets in `k` ticks after his reaction (`reachStart`): laid out tick by tick
 *  once, so a read of him at any tick, sooner or later than the last, reads it. */
export function reachBy(r: ReachRun, k: number) {
  if (k <= 0) return 0;
  while (r.k < k) {
    const a = r.push > 0 ? r.plant : r.first;
    r.s = Math.min(r.cap, Math.sqrt((r.s + a) * (r.s + a) + r.across * r.across));
    if (r.push > 0) r.push--;
    r.d += r.s * TICK;
    r.k++;
    r.ds.push(r.d);
  }
  return r.ds[k];
}
/**
 * How far he gets toward a point in `t` seconds from now, moving as he is (`timeTo`'s run, the
 * other way round): through his reaction he carries on as he is going, then runs at it. Never
 * past it.
 */
export function coverIn(
  b: Body,
  x: number,
  z: number,
  t: number,
  react: boolean | number = true,
  load = b.load ?? 1,
  footing = 1,
) {
  const dx = x - b.x,
    dz = z - b.z,
    d = len(dx, dz),
    lag = lagOf(b, react);
  if (d < 1e-6 || t <= 0) return 0;
  const ux = dx / d,
    uz = dz / d,
    r = rateOf(b, load, footing, ARRIVE.cap, RATE_COVER);
  if (lag <= 0) return clamp(rateFar(r, b.vx, b.vz, ux, uz, t, d), -d, d);
  if (t < lag) {
    const c = carry(b, footing);
    const at = heldOn(b, c, t);
    return clamp(at[0] * ux + at[1] * uz, -d, d);
  }
  const at = carried(b, lag, footing),
    rx = dx - at.x,
    rz = dz - at.z,
    rd = len(rx, rz);
  if (rd < 1e-6) return d;
  return clamp(d - rd + rateFar(r, at.vx, at.vz, rx / rd, rz / rd, t - lag, rd), -d, d);
}
/** The speed he is going toward a point when he gets to it, running at it all out from how he is
 *  moving now (`timeTo`'s run). */
export function speedAt(b: Body, x: number, z: number, load = b.load ?? 1, footing = 1) {
  const dx = x - b.x,
    dz = z - b.z,
    d = len(dx, dz);
  if (d < 1e-6) return 0;
  const r = rateOf(b, load, footing, Infinity, RATE_OVER),
    t = rateTime(r, b.vx, b.vz, dx / d, dz / d, d);
  return setSpeed(r, t);
}

/** Reads of his run that has him arrive stopped at the point, as his steering takes him to one
 *  (`aimTo`; hoops-move.ts steer): `timeTo`, `coverIn` and `gapIn` braking onto it. */
function arriving<T>(f: () => T, cap = Infinity): T {
  const was = ARRIVE.on,
    had = ARRIVE.cap;
  ARRIVE.on = true;
  ARRIVE.cap = cap;
  try {
    return f();
  } finally {
    ARRIVE.on = was;
    ARRIVE.cap = had;
  }
}
/**
 * Where a man going to (x, z) to stop there is `t` seconds from now, and how he is going then:
 * through `lag` seconds (no less than his time still in the air) he carries on as his legs were
 * last asked (`carry`), then runs at it braking onto it as his steering takes him to a spot
 * (`aimTo`; the run every arriving read has, `rateFar`), going no faster along the last of it
 * than his plant stops him in (`brakeSpeed`). Into `RUN_TO` (x, z, vx, vz), on the floor.
 */
export const RUN_TO = new Float64Array(4);
/** The body his steering holds its bend round where `RUN_TO` has him and the side (bendSlot,
 *  bendSide; -1 none), as his run's read has carried it from check to check (`dodge`): his own
 *  while his reaction carries him. */
export const RUN_BEND = new Float64Array(2);
export function runToStop(
  b: Body,
  x: number,
  z: number,
  t: number,
  lag: number,
  load = b.load ?? 1,
  footing = 1,
  cap = Infinity,
  wx = 0,
  wz = 0,
) {
  const all = Math.max(0, t),
    l = Math.max(airLeft(b), lag);
  if (all <= l) {
    const at = heldOn(b, carry(b, footing), all);
    RUN_BEND[0] = b.bendSlot ?? -1;
    RUN_BEND[1] = b.bendSide ?? 0;
    RUN_TO[0] = b.x + at[0];
    RUN_TO[1] = b.z + at[1];
    RUN_TO[2] = at[2];
    RUN_TO[3] = at[3];
    return RUN_TO;
  }
  return stopAt(stopPlan(b, x, z, l, load, footing, cap, wx, wz, PLAN_ONE), all);
}
/**
 * `runToStop`'s run worked out once into `plan` (`newStopPlan`), past his reaction (`l`
 * seconds, no less than his time still in the air), to be read at any time after it
 * (`stopAt`): a read of the same man's legs at many moments works his run out once. Each leg of
 * it: from where the last has him, along the way there his run braking onto it, as every
 * arriving read has him (`arriveFar`); across it what he has going killed at his plant (the
 * carry's own law, `runAt`); and once it is killed his steering's way at it again from where that
 * has him, as it aims him a tick at a time (`aimTo`), the run going on from how he is going then.
 * In a moving spot's frame, going (`wx`, `wz`): `runWith`.
 */
export function stopPlan(
  b: Body,
  x: number,
  z: number,
  l: number,
  load: number,
  footing: number,
  cap: number,
  wx: number,
  wz: number,
  plan: Float64Array,
) {
  // (the same run of the same man this tick: worked out once, `SHARED`, and copied into the
  // caller's plan as it was worked out, before any read of it solved its braking further)
  legsKey(2, b);
  KEY[keyN++] = x;
  KEY[keyN++] = z;
  KEY[keyN++] = l;
  KEY[keyN++] = load;
  KEY[keyN++] = footing;
  KEY[keyN++] = cap;
  KEY[keyN++] = wx;
  KEY[keyN++] = wz;
  const c = STOP_PLAN,
    kept = c.find();
  if (kept >= 0) {
    const was = c.vals.subarray(kept, kept + PLAN_SIZE);
    if (SHARED.check) {
      // (the legs it has: the records past them are whatever the plan last held)
      const fresh = planFresh(b, x, z, l, load, footing, cap, wx, wz, PLAN_CHECK),
        n = PLAN_HEAD + fresh[1] * PLAN_LEG;
      mismatch('stopPlan', was.subarray(0, n), fresh.subarray(0, n));
    }
    plan.set(was);
    return plan;
  }
  try {
    planFresh(b, x, z, l, load, footing, cap, wx, wz, plan);
  } catch (err) {
    c.drop();
    throw err;
  }
  c.vals.set(plan, c.keep(b));
  return plan;
}
function planFresh(
  b: Body,
  x: number,
  z: number,
  l: number,
  load: number,
  footing: number,
  cap: number,
  wx: number,
  wz: number,
  plan: Float64Array,
) {
  const at = carried(b, l, footing),
    r = rateOf(b, load, footing, cap, RATE_STOP),
    p = r.plant;
  let px = b.x + at.x,
    pz = b.z + at.z,
    vx = at.vx,
    vz = at.vz,
    n = 0;
  plan[0] = l;
  // (the time from now each leg sets off at)
  let at0 = l,
    bent = false;
  for (let leg = 0; leg < PLAN_LEGS; leg++) {
    const o = PLAN_HEAD + leg * PLAN_LEG,
      dx = x - px,
      dz = z - pz,
      d = len(dx, dz);
    n = leg + 1;
    plan[o] = px;
    plan[o + 1] = pz;
    plan[o + 2] = vx;
    plan[o + 3] = vz;
    plan[o + 6] = d;
    if (d < 1e-6) {
      // (there: nothing more of the leg, the rest of its record cleared, so a plan is the same
      // numbers whatever record it was worked out in)
      plan.fill(0, o + 4, o + 6);
      plan.fill(0, o + 7, o + PLAN_LEG);
      // (stood there, his steering bends him round nobody, as `avoid` has a man asked no run)
      plan[o + 24] = -1;
      break;
    }
    let ux = dx / d,
      uz = dz / d,
      meet = Infinity,
      look = Infinity;
    if (wx !== 0 || wz !== 0)
      rateOf(b, load, footing, cap, r, wx * ux + wz * uz, -wx * uz + wz * ux);
    else if (bent) rateOf(b, load, footing, cap, r);
    bent = false;
    // (what his steering asks of him on the spot, the way (ux, uz): his run at it no faster than
    // he stops on it, `aimWith`; bent round a body, as fast as the bend lets him)
    let ask = Math.min(r.cap, brakeSpeed(p, d));
    // his steering round a body in his way as the play steers him (`dodge`): the leg runs the
    // way it bends him, as fast as it lets him, until he is past the meeting it steers round,
    // and his run is aimed again from there (none on the last leg: there he runs on at the spot)
    if (leg < PLAN_LEGS - 1) {
      const g = dodge(
        b,
        px,
        pz,
        vx,
        vz,
        at0,
        ux,
        uz,
        Math.min(r.cap, brakeSpeed(p, d)),
        footing,
        leg === 0,
      );
      look = g[4];
      if (g[3] < Infinity && g[3] > TICK) {
        ux = g[0];
        uz = g[1];
        meet = g[3];
        look = Infinity;
        bent = true;
        const c = Math.min(cap, Math.max(1e-6, g[2]));
        ask = c;
        if (wx !== 0 || wz !== 0)
          rateOf(b, load, footing, c, r, wx * ux + wz * uz, -wx * uz + wz * ux);
        else rateOf(b, load, footing, c, r);
      }
    }
    // (a spot on the move, `runWith`: his steering asks for the spot's own going and his run
    // onto it, on the floor (`aimWith`, round the bodies in his way as `avoid` bends it), and his
    // legs turn him to that on the floor, `stride`: what he has going across it on the floor
    // killed at his plant, along it his run up to it (the carry's own law, `runAt`). A leg of
    // that until it is killed (a tick at the least: his steering asks afresh every tick), or the
    // bend's meeting, his run aimed again from where it has him; the last leg in the spot's own
    // frame, on at it as he goes with it)
    if ((wx !== 0 || wz !== 0) && leg < PLAN_LEGS - 1) {
      const ax = wx + ux * ask,
        az = wz + uz * ask,
        al = len(ax, az);
      if (al > 1e-6) {
        const ex = ax / al,
          ez = az / al,
          fx = vx + wx,
          fz = vz + wz,
          cw = -fx * ez + fz * ex,
          kw = Math.abs(cw) / p,
          rw = rateOf(b, load, footing, al, RATE_FLOOR);
        setOff(rw, fx, fz, ex, ez);
        plan[o + 4] = ex;
        plan[o + 5] = ez;
        plan[o + 7] = cw;
        plan[o + 8] = kw;
        plan[o + 9] = Math.min(Math.max(TICK, kw), meet, Math.max(TICK, look));
        plan[o + 10] = rw.top;
        plan[o + 11] = rw.acc;
        plan[o + 12] = rw.plant;
        plan[o + 13] = rw.cap;
        plan[o + 14] = rw.k;
        plan[o + 15] = rw.going;
        plan[o + 16] = SET[0];
        plan[o + 17] = SET[1];
        plan[o + 18] = SET[2];
        plan[o + 19] = -1;
        plan[o + 20] = bent ? 1 : 0;
        plan[o + 21] = 1;
        plan[o + 22] = wx;
        plan[o + 23] = wz;
        plan[o + 24] = READ_BEND[0];
        plan[o + 25] = READ_BEND[1];
        legAt(plan, o, plan[o + 9]);
        at0 += plan[o + 9];
        px = RUN_TO[0];
        pz = RUN_TO[1];
        vx = RUN_TO[2];
        vz = RUN_TO[3];
        continue;
      }
    }
    const cross = -vx * uz + vz * ux,
      ka = Math.abs(cross) / p;
    setOff(r, vx, vz, ux, uz);
    plan[o + 4] = ux;
    plan[o + 5] = uz;
    plan[o + 7] = cross;
    plan[o + 8] = ka;
    // (a leg ends where what he had going across is killed, his steering aiming him again; the
    // last goes on)
    plan[o + 9] =
      leg < PLAN_LEGS - 1
        ? Math.min(ka > TICK ? ka : Infinity, meet, Math.max(TICK, look))
        : Infinity;
    plan[o + 10] = r.top;
    plan[o + 11] = r.acc;
    plan[o + 12] = r.plant;
    plan[o + 13] = r.cap;
    plan[o + 14] = r.k;
    plan[o + 15] = r.going;
    plan[o + 16] = SET[0];
    plan[o + 17] = SET[1];
    plan[o + 18] = SET[2];
    plan[o + 19] = -1;
    plan[o + 20] = bent ? 1 : 0;
    plan[o + 21] = 0;
    plan[o + 22] = 0;
    plan[o + 23] = 0;
    plan[o + 24] = READ_BEND[0];
    plan[o + 25] = READ_BEND[1];
    if (plan[o + 9] === Infinity) break;
    legAt(plan, o, plan[o + 9]);
    at0 += plan[o + 9];
    px = RUN_TO[0];
    pz = RUN_TO[1];
    vx = RUN_TO[2];
    vz = RUN_TO[3];
  }
  plan[1] = n;
  return plan;
}
/** A planned run (`stopPlan`) `t` seconds from now, past his reaction: into `RUN_TO`. */
export function stopAt(plan: Float64Array, t: number) {
  let left = t - plan[0];
  for (let leg = 0; leg < plan[1]; leg++) {
    const o = PLAN_HEAD + leg * PLAN_LEG,
      span = plan[o + 9];
    RUN_BEND[0] = plan[o + 24];
    RUN_BEND[1] = plan[o + 25];
    if (plan[o + 6] < 1e-6 || left <= 0) {
      RUN_TO[0] = plan[o];
      RUN_TO[1] = plan[o + 1];
      RUN_TO[2] = plan[o + 6] < 1e-6 ? 0 : plan[o + 2];
      RUN_TO[3] = plan[o + 6] < 1e-6 ? 0 : plan[o + 3];
      return RUN_TO;
    }
    if (left < span) return legAt(plan, o, left);
    left -= span;
  }
  // (past the last leg's end: where it ends)
  const o = PLAN_HEAD + (plan[1] - 1) * PLAN_LEG;
  RUN_BEND[0] = plan[o + 24];
  RUN_BEND[1] = plan[o + 25];
  return legAt(plan, o, plan[o + 9]);
}
/** One leg of a planned run `dt` into it, into `RUN_TO`. */
function legAt(plan: Float64Array, o: number, dt: number) {
  const r = RATE_PLAN;
  r.top = plan[o + 10];
  r.acc = plan[o + 11];
  r.plant = plan[o + 12];
  r.cap = plan[o + 13];
  r.k = plan[o + 14];
  r.going = plan[o + 15];
  SET[0] = plan[o + 16];
  SET[1] = plan[o + 17];
  SET[2] = plan[o + 18];
  BRAKE_AT = -1;
  // (a leg on the floor, a spot on the move's: the way his steering asks on the floor, his run
  // up to it along it and what he has going across killed, the spot's going taken off it to have
  // him in its frame, `planFresh`)
  if (plan[o + 21]) {
    const p = r.plant,
      ux = plan[o + 4],
      uz = plan[o + 5],
      cross = plan[o + 7],
      fx = plan[o + 22],
      fz = plan[o + 23],
      along = setFar(r, dt),
      va = setSpeed(r, dt),
      k = Math.min(dt, plan[o + 8]),
      sg = Math.sign(cross),
      q = cross * k - (sg * p * k * k) / 2 - STEP * sg * p * k,
      qv = cross - sg * p * k;
    RUN_TO[0] = plan[o] + ux * along - uz * q - fx * dt;
    RUN_TO[1] = plan[o + 1] + uz * along + ux * q - fz * dt;
    RUN_TO[2] = ux * va - uz * qv - fx;
    RUN_TO[3] = uz * va + ux * qv - fz;
    return RUN_TO;
  }
  const p = r.plant,
    d = plan[o + 6],
    ux = plan[o + 4],
    uz = plan[o + 5],
    cross = plan[o + 7],
    along = Math.min(d, arriveFar(r, dt, d, plan[o + 19])),
    va = along >= d - 1e-6 ? 0 : ARRIVED,
    k = Math.min(dt, plan[o + 8]),
    sg = Math.sign(cross),
    q = cross * k - (sg * p * k * k) / 2 - STEP * sg * p * k,
    qv = cross - sg * p * k;
  // (his braking's start, once solved, kept with the leg)
  if (plan[o + 19] < 0 && BRAKE_AT >= 0) plan[o + 19] = BRAKE_AT;
  RUN_TO[0] = plan[o] + ux * along - uz * q;
  RUN_TO[1] = plan[o + 1] + uz * along + ux * q;
  RUN_TO[2] = ux * va - uz * qv;
  RUN_TO[3] = uz * va + ux * qv;
  return RUN_TO;
}
/** A planned run's record: his reaction and its legs, then each leg's start (x, z, vx, vz), way
 *  (ux, uz), distance, what he has going across and the time it takes to kill, its span, its
 *  rate, how it sets off (`SET`), when its braking starts (-1 until solved), whether his
 *  steering bends it round a body (1, `dodge`), whether it is a leg on the floor of a spot on
 *  the move (1) with the spot's going (x, z), and the body his steering holds its bend round on
 *  it and the side (`READ_BEND`): `planFresh`. */
export const newStopPlan = () => new Float64Array(PLAN_SIZE);
const PLAN_ONE = newStopPlan(),
  PLAN_TIME = newStopPlan(),
  PLAN_CHECK = newStopPlan(),
  RATE_PLAN = newRate(),
  RATE_FLOOR = newRate();
/**
 * Where a man going with a moving spot is `t` seconds from now and how he is going then: the
 * play's `aimWith` (hoops-move.ts chase) is `aimTo` in the spot's frame (the spot's own going,
 * and his run onto it no faster than he stops on it), so this is the arriving run every read has
 * (`runToStop`) in the spot's frame, his legs fading as they near his top on the floor, not on
 * the spot (`legs`: what he has to gain on it is his top less what the spot has going his way).
 * The spot at (`x`, `z`) now, going (`vx`, `vz`). Into `RUN_TO` (x, z, vx, vz).
 */
export function runWith(
  b: Body,
  x: number,
  z: number,
  vx: number,
  vz: number,
  t: number,
  footing = 1,
  plan?: Float64Array,
) {
  const all = Math.max(0, t),
    // (worked out once for a read of him at many moments, `withPlan`)
    run = plan ?? withPlan(b, x, z, vx, vz, footing, PLAN_WITH);
  // (still in the air: on as he left the floor, in the spot's frame)
  if (all <= run[0])
    inFrame(b, x, z, vx, vz, () => runToStop(b, 0, 0, all, 0, b.load ?? 1, footing));
  else stopAt(run, all);
  RUN_TO[0] += x + vx * all;
  RUN_TO[1] += z + vz * all;
  RUN_TO[2] += vx;
  RUN_TO[3] += vz;
  return RUN_TO;
}
/** `runWith`'s run worked out once into `plan` (`newStopPlan`): the arriving run in the spot's
 *  frame (`stopPlan`), read at any moment after with `runWith`. */
export function withPlan(
  b: Body,
  x: number,
  z: number,
  vx: number,
  vz: number,
  footing: number,
  plan: Float64Array,
  cap = Infinity,
) {
  inFrame(b, x, z, vx, vz, () =>
    stopPlan(b, 0, 0, airLeft(b), b.load ?? 1, footing, cap, vx, vz, plan),
  );
  return plan;
}
/** `look` with him in the frame of a spot at (`x`, `z`) going (`vx`, `vz`): where he is from it,
 *  how he goes on it and what his legs were asked on it; back as he was after. */
function inFrame(b: Body, x: number, z: number, vx: number, vz: number, look: () => unknown) {
  const ox = b.x,
    oz = b.z,
    ovx = b.vx,
    ovz = b.vz,
    want = b.want,
    ask = b.ask;
  const f0 = FRAME[0],
    f1 = FRAME[1],
    f2 = FRAME[2],
    f3 = FRAME[3];
  FRAME[0] = f0 + x;
  FRAME[1] = f1 + z;
  FRAME[2] = f2 + vx;
  FRAME[3] = f3 + vz;
  b.x = ox - x;
  b.z = oz - z;
  b.vx = ovx - vx;
  b.vz = ovz - vz;
  if (want) {
    WANT_WITH[0] = want[0] - vx;
    WANT_WITH[1] = want[1] - vz;
    b.want = WANT_WITH;
  }
  if (ask) {
    ASK_WITH[0] = ask[0] - vx;
    ASK_WITH[1] = ask[1] - vz;
    b.ask = ASK_WITH;
  }
  try {
    look();
  } finally {
    FRAME[0] = f0;
    FRAME[1] = f1;
    FRAME[2] = f2;
    FRAME[3] = f3;
    b.x = ox;
    b.z = oz;
    b.vx = ovx;
    b.vz = ovz;
    b.want = want;
    b.ask = ask;
  }
}
const PLAN_WITH = newStopPlan();
/** `runWith`'s asks in the spot's frame, written here: no array a call. */
const WANT_WITH: [number, number] = [0, 0],
  ASK_WITH: [number, number] = [0, 0];
/** `timeTo` arriving stopped; `want`: his steering asking his legs for no more speed than that
 *  (a man walking or jogging to a spot at the pace his part in a play runs). */
export function timeToStop(
  b: Body,
  x: number,
  z: number,
  react: boolean | number = true,
  load = b.load ?? 1,
  footing = 1,
  want = Infinity,
) {
  return arriving(() => timeTo(b, x, z, react, load, footing), want);
}
export function coverInStop(
  b: Body,
  x: number,
  z: number,
  t: number,
  react: boolean | number = true,
  load = b.load ?? 1,
  footing = 1,
) {
  return arriving(() => coverIn(b, x, z, t, react, load, footing));
}
/**
 * The most ground his legs can cover in `t` seconds, any way, by any read of his run (`coverIn`,
 * `coverInStop`, `runToStop`): as fast as he is going or his top, whichever is more, all of it,
 * and the tick-at-a-time lead the legs have over a smooth run (`STEP`) twice over (his carry and
 * his run). Never less than any of them: a point farther off than this he can't get to in that
 * time, and no read of his legs is needed to say so.
 */
export function coverMost(b: Body, t: number) {
  if (t <= 0) return 0;
  const top = b.top * Math.max(1, b.load ?? 1);
  return Math.max(len(b.vx, b.vz), top) * t + 2 * STEP * top;
}
export function gapInStop(
  b: Body,
  x: number,
  z: number,
  t: number,
  react: boolean | number = true,
  load = b.load ?? 1,
  footing = 1,
) {
  return arriving(() => gapIn(b, x, z, t, react, load, footing));
}

/**
 * How fast he leaves the floor on a jump started now (unit/s): his spring, more of his running
 * spring the more of his top speed he carries into it (`running`: as if at full speed), as fresh
 * and steady as he is. The one jump: the jump the sport plays (run.ts springOf, from `takeoff`
 * kept on him) and every forecast of it.
 */
export function takeoff(b: Body, running = false) {
  const carry = running ? 1 : clamp(len(b.vx, b.vz) / Math.max(1e-6, b.top), 0, 1);
  return (b.spring + (b.springRun - b.spring) * carry) * freshness(b) * steadiness(b);
}
/** His takeoff speed off a jump from a standstill, as tired and steady as he is now (`takeoff`
 *  with nothing going): a man steered onto a spot stopped to go up from it leaves the floor on
 *  this. */
export function standingTakeoff(b: Body) {
  return b.spring * freshness(b) * steadiness(b);
}
/** The highest his hand reaches on a jump started now, standing or on the run. */
export function jumpReach(b: Body, f: Field, running = false) {
  const v = takeoff(b, running);
  return b.reach + (v * v) / (2 * (G / f.unit));
}
/** His hand's height at a time after takeoff, and how long he is in the air. */
export function handAt(b: Body, t: number, f: Field, running = false) {
  const v = takeoff(b, running),
    g = G / f.unit,
    air = (2 * v) / g;
  return t <= 0 || t >= air ? b.reach : b.reach + v * t - 0.5 * g * t * t;
}
export const airTime = (b: Body, f: Field, running = false) =>
  (2 * takeoff(b, running)) / (G / f.unit);

// ---------------------------------------------------------------------------------------------
// Races: how sure a read of who gets there first is

/** The logistic curve: 0 to 1, a half at zero. */
export const sigmoid = (x: number) => 1 / (1 + DM.exp(-x));
/**
 * The chance a race comes out his way when he is `z` spreads ahead in it (the margin over how far
 * off a read of the men in it can be): the misreads that add up to it are many small ones, so
 * the margin falls about its read the normal way, Φ(z) (Abramowitz and Stegun 7.1.26).
 */
export function raceChance(z: number) {
  const x = Math.abs(z) / Math.SQRT2,
    t = 1 / (1 + 0.3275911 * x),
    erf =
      1 -
      t *
        (0.254829592 +
          t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
        DM.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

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
export const STANDING: Leverage = { pad: 0.6, set: false, inside: false };

const leverageOf = (l: Leverage) =>
  (1.25 - 0.5 * clamp(l.pad, 0, 1)) * (l.set ? 1.15 : 1) * (l.inside ? 1.2 : 1);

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
 * Two bodies meeting are walls to each other, as in any video game: each one's own going into the
 * other stops there and his going along the other is kept, so he stands at him or slides round
 * him, like a man at a solid block (`wall`). Nobody's going is passed to the other, nobody is
 * knocked off his feet and nobody goes through. Velocities change here; positions stay. The hit
 * says each one's speed change and the closing speed they met at; no balance is lost.
 */
export function collide(a: Body, b: Body): Hit | null {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    d = len(dx, dz);
  if (d < 1e-6) return null;
  const nx = dx / d,
    nz = dz / d,
    closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing <= 0) return null;
  const aIn = Math.max(0, a.vx * nx + a.vz * nz),
    bIn = Math.max(0, -(b.vx * nx + b.vz * nz));
  a.vx -= nx * aIn;
  a.vz -= nz * aIn;
  b.vx += nx * bIn;
  b.vz += nz * bIn;
  return { a: [-nx * aIn, -nz * aIn], b: [nx * bIn, nz * bIn], lossA: 0, lossB: 0, speed: closing };
}

/**
 * Bodies that overlap are put back apart by whoever went into the other, and a body running into
 * another meets a wall (`collide`). `skip` leaves out pairs the sport handles itself (an
 * engagement, a pair move); `hit` hears each hit.
 */
/**
 * A solid block on the floor, `x0`..`x1` along the court by `z0`..`z1` across it: a body in it as
 * far as his radius is put back out at its nearest face, and his speed into that face stops there,
 * so he stands at it or slides along it (his speed along it kept) and goes round it.
 */
export function wall(b: Body, x0: number, x1: number, z0: number, z1: number) {
  const dx = b.x - clamp(b.x, x0, x1),
    dz = b.z - clamp(b.z, z0, z1),
    d = len(dx, dz);
  if (d >= b.radius) return false;
  let nx = 0,
    nz = 0,
    out = 0;
  if (d > 1e-6) [nx, nz, out] = [dx / d, dz / d, b.radius - d];
  else {
    // (his middle inside it: out the nearest face)
    const faces: [number, number, number][] = [
      [b.x - x0, -1, 0],
      [x1 - b.x, 1, 0],
      [b.z - z0, 0, -1],
      [z1 - b.z, 0, 1],
    ];
    const [deep, fx, fz] = faces.reduce((a, f) => (f[0] < a[0] ? f : a));
    [nx, nz, out] = [fx, fz, deep + b.radius];
  }
  b.x += nx * out;
  b.z += nz * out;
  const into = b.vx * nx + b.vz * nz;
  if (into < 0) {
    b.vx -= into * nx;
    b.vz -= into * nz;
  }
  return true;
}

export function bump(
  bodies: Body[],
  skip: (a: Body, b: Body) => boolean,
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
      const h = collide(a, b);
      if (h) hit(a, b, h);
      // (the overlap is put back by the one who went into the other: a wall never gives way; a
      // man stood still is not moved off his spot by a man running into him)
      const aIn = h ? len(h.a[0], h.a[1]) : 0,
        bIn = h ? len(h.b[0], h.b[1]) : 0,
        nx = dx / d,
        nz = dz / d,
        over = min - d,
        wa = aIn + bIn > 1e-9 ? aIn / (aIn + bIn) : b.kg / (a.kg + b.kg),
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
};
export type Engagement = {
  members: Member[];
  /** How the pile is moving. */
  vx: number;
  vz: number;
  /** Who is winning, from -1 (side 1) to 1 (side 0), smoothed over a few ticks. */
  leverage: number;
  since: number;
};
export const engagement = (members: Member[], tick: number): Engagement => ({
  members,
  vx: 0,
  vz: 0,
  leverage: 0,
  since: tick,
});

/**
 * One tick of an engagement. Each member drives toward his goal with the force his strength,
 * weight, leverage, balance and energy give, never more than his footing holds; the pile moves by
 * the sum over its mass, and each member moves with it. The side driving the pile back loses a
 * little balance each tick (a big edge puts a body on the ground). Returns the leverage.
 */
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
    n1 = 0;
  for (const m of e.members) {
    const b = bodies[m.slot];
    if (m.side === 0) {
      cx0 += b.x;
      cz0 += b.z;
      n0++;
    } else {
      cx1 += b.x;
      cz1 += b.z;
      n1++;
    }
  }
  if (!n0 || !n1) return e.leverage;
  cx0 /= n0;
  cz0 /= n0;
  cx1 /= n1;
  cz1 /= n1;
  const ad = len(cx1 - cx0, cz1 - cz0) || 1,
    ax = (cx1 - cx0) / ad,
    az = (cz1 - cz0) / ad;
  for (const m of e.members) {
    const b = bodies[m.slot],
      gx = m.goal[0] - b.x,
      gz = m.goal[1] - b.z,
      gd = len(gx, gz),
      push =
        b.kg * g * Math.min(f.footing, b.power * leverageOf(m.lev)) * freshness(b) * steadiness(b),
      ux = gd > 1e-6 ? gx / gd : 0,
      uz = gd > 1e-6 ? gz / gd : 0;
    fx += ux * push;
    fz += uz * push;
    kg += b.kg;
    const into = (ux * ax + uz * az) * push;
    if (m.side === 0) p0 += Math.max(0, into);
    else p1 += Math.max(0, -into);
  }
  // the feet resist: the pile only moves on what is left over against a share of its weight
  const net = len(fx, fz),
    held = kg * g * 0.35 * f.footing,
    move = Math.max(0, net - held),
    a = net > 1e-6 ? move / kg : 0;
  e.vx = (e.vx + (net > 1e-6 ? (fx / net) * a * TICK : 0)) * 0.9;
  e.vz = (e.vz + (net > 1e-6 ? (fz / net) * a * TICK : 0)) * 0.9;
  const lev = p0 + p1 > 1e-6 ? (p0 - p1) / (p0 + p1) : 0;
  e.leverage += (lev - e.leverage) * 0.2;
  for (const m of e.members) {
    const b = bodies[m.slot];
    b.vx = e.vx;
    b.vz = e.vz;
    b.x += e.vx * TICK;
    b.z += e.vz * TICK;
    const losing = m.side === 0 ? -e.leverage : e.leverage;
    if (losing > 0.35) b.balance = clamp(b.balance - (losing - 0.35) * TICK * 0.9, 0, 1);
  }
  return e.leverage;
}

// ---------------------------------------------------------------------------------------------
// Bodies for movers: the sport keeps its Mover and adds the body

/** A body around an existing mover: its Build becomes the physique's. */
export function embody<M extends Mover>(m: M, p: Physique): M & Physique & BodyState {
  return Object.assign(m, p, freshState());
}

export const RIGHT_ANGLE = PI / 2;
/** Which way he is moving relative to his facing: forward, across or backward. */
export function going(b: Body) {
  const v = len(b.vx, b.vz);
  if (v < 1e-6) return 'still' as const;
  const [f, r] = toLocal(b.vx, b.vz, b.facing);
  return f > 0.7 * v
    ? ('forward' as const)
    : f < -0.6 * v
      ? ('back' as const)
      : r
        ? ('across' as const)
        : ('forward' as const);
}
