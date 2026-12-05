// Basketball's live engine on the shared core (run.ts): one stretch, from a restart to the next
// dead ball, with all ten players moving. This file is the referee and the physics: the clocks,
// the ball in hands, in the air, on the rim and on the floor, every shot, pass, steal, block,
// rebound and foul decided from the players' skills (hoops/skills.ts), free throws, and the
// violations that end a stretch. The team offense and defense modules coordinate the AI's jobs.
// hoops-ai.ts connects those jobs to the moves and forecasts. A person controls one
// player on their team: the stick and buttons move him and fire his moves, while the rules run
// for everyone. It hands the screen a frame every tick and ends with box score credits.
import * as DM from '../det-math';
import { bodyInputs } from '../hoops/model';
import { basketballStyleIndex, resolveBasketballStyles } from '../hoops/player-styles';
import {
  chooseFinishTake,
  dunkFamily,
  hasFinishTakes,
  layupFamily,
  type FinishProfile,
  type FinishHand,
} from './hoops-finish';
import { SKILL_KEYS, skillOf, type Skill } from '../hoops/skills';
import * as T from '../hoops/types';
import { HAND_TO_STAFF, TICK, TICK_HZ, type MoveDef } from './core';
import * as H from './hoops';
import * as AI from './hoops-ai';
import {
  createDefensePlan,
  defenseIntent,
  projectDefenseFacing,
  projectDefenseIntent,
  releaseMatchups,
  type DefensePlan,
} from './hoops-team-defense';
import type { OffensePlan } from './hoops-team-offense';
import { INBOUNDS, inboundsFor, SETS } from './hoops-plays';
import * as P from './hoops-controls';
import * as K from './hoops-run';
import * as O from './hoops-odds';
import * as B from './hoops-body';
import {
  advanceContacts,
  createContacts,
  driveContact,
  screenContact,
  type ContactState,
} from './hoops-contact';

import * as HB from './hoops-ball';
import { keyOf, nameId } from './hoops-ball';
import {
  FLOOR,
  runOrFace,
  steer,
  push,
  LINE_GAP,
  contestOf,
  pressOf,
  sightCover,
  EYES,
  contestSpot,
  coastGo,
  handGap,
  reachGap,
  ARM_POINTS,
  BALL_RADIUS,
  type Floor,
  shoulder,
  signalOf,
  tellOf,
  parted,
  partedAt,
  SIGNAL,
  showsPass,
  highHang,
  ballClear,
  NO_PLAY,
  moveLegs,
  moveRun,
  legsBy,
  dribblePlantOf,
  type DribbleFootwork,
  keptIn,
  AT_FEET,
  brakeOf,
  stopWait,
  walkOut,
  aroundInto,
} from './hoops-move';

export const MOVES = H.HOOPS_MOVES as Record<string, MoveDef>;
/** Every move by number, for a what-if's key (`asIf`). */
const MOVE_NAMES = Object.keys(H.HOOPS_MOVES);
const { AVERAGE_HEIGHT, GRAVITY, ARC, CORNER, FT_LINE, RESTRICTED } = H;
/** A defender starting a front-court dead ball is this far inside his man toward the rim (m):
 *  a stride. */
const START_CUSHION = 1;
const BASE = H.COURT.w / 2,
  SIDE = H.COURT.h / 2;
/** The designated throw-in spots in a team's front court (`inboundAt`, Rule 7-3.2): on the end
 *  line this far outside the lane line (3 ft), and on the sideline this far from the end line
 *  (the 28-foot mark), m. */
const END_SPOT = 3 * 0.3048,
  SIDE_MARK = 28 * 0.3048;
/** The designated spot's half width (Rule 7: 3 ft wide, a foot on or over it) and how far back
 *  off the line an inbounder goes for room (m). */
const INBOX_HALF = 1.5 * 0.3048,
  INBOX_BACK = 2;
export const GAITS: K.Gaits = {
  ladder: ['walk', 'jog', 'run', 'sprint'],
  idle: 'idle',
  back: 'backpedal',
  side: 'slide',
  sideMax: 4,
  min: 0.4,
};
/** The man on the ball, near him: giving ground is a step back in his stance, the slide. */
const STANCE_GAITS: K.Gaits = { ...GAITS, back: 'slide' };
const FT_GAITS: K.Gaits = { ...GAITS, min: Infinity };
const AFTER_WHISTLE = 45;
/** Where the benches are: off the near sideline, this far toward each team's own end. */
const BENCH_X = 4,
  BENCH_OFF = 1.5;
/** A final this close is a big win. */
const CLOSE_GAME = 3;
/** Ticks after a make before the ball is out from under the net, while the scorer's moment can
 *  play, and how near a teammate comes over. */
const MOMENT = 90,
  /** How fast the inbounder walks to the ball and the line with the clock stopped (m/s). */
  INBOUND_WALK = 2.2,
  GREET_RANGE = 5;
/** The last seconds of the game in which a basket that ties it or puts a team ahead is a big
 *  one. */
const LATE_GAME = 60;
/** How long the shot meter stays up after the release, so its grade can be read. */
const GRADE_SHOWN = 50;
/** A make is assisted when the pass that set it up came this recently (from the throw to the
 *  shot going up) and he scored off at most two bounces: the scorer's judgment of a pass that led
 *  to the basket (real tracking has assisted makes about two seconds after the pass). */
const ASSIST_TICKS = Math.round(2.5 * TICK_HZ),
  ASSIST_DRIBBLES = 2;
export const LIKELY = 0.5; // @rule: more often than not (the maintainer: a throw-in goes to the point guard unless it "would likely lose the ball")
/** The inbounder has five seconds once the ball is his at the spot. */
const INBOUND_TICKS = 5 * TICK_HZ;
/** How fast an official's toss back to the free throw shooter travels (m/s). */
const FT_TOSS_SPEED = 10;
const OFFICIAL_FETCH_RADIUS = 0.6;
const OFFICIAL_FETCH_HEIGHT = BALL_RADIUS + 0.08;
/** The delivery begins just before the shooter's scheduled turn at the line. */
const FT_FEED_LEAD = 58;
const FT_ROUTINE_DELAY = 28;
/** Where a man's reads of a ball in the air draw their luck from, past every pair's glances. */
const FLIGHT_EYE = 256;
/** Where a man's misjudgment of where a pass comes down draws its luck from, past his flight's
 *  (`landMiss`). */
const LAND_EYE = 1;
/** How near the floor the ball's bottom is to be touching it (m). */
const FLOOR_TOUCH = 0.02;
/** No higher than this a tick after it touched the floor (m): above it, no bounce to look for. */
const BOUNCE_LOW = 0.6;
/** What starting a move sets on a man (run.ts start). */
const MOVE_KEYS = [
  'blend',
  'move',
  'since',
  'cursor',
  'rate',
  'instance',
  'dir',
  'partner',
  'held',
  'aim',
  'origin',
  'fired',
  'cycle',
  'grab',
];
/** What a man's legs running a tick of his choice set on his body (body.ts stride): where he
 *  is, how he is going and turned, and what he asks of his legs. A choice of his that the man
 *  with the ball reads in the same tick (`think`) leaves these as the tick found them. */
/** Whether a man's field is the same after his choice as before it (`think`): the same value,
 *  or a record or list of his made afresh with the same in it, field by field (as deep as
 *  `SAME_DEPTH`; deeper, never the same). Public for the kept tests. */
export function sameValue(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || depth >= SAME_DEPTH)
    return false;
  const aa = Array.isArray(a) || ArrayBuffer.isView(a),
    ba = Array.isArray(b) || ArrayBuffer.isView(b);
  if (aa !== ba) return false;
  if (aa) {
    const x = a as ArrayLike<unknown>,
      y = b as ArrayLike<unknown>;
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (!sameValue(x[i], y[i], depth + 1)) return false;
    return true;
  }
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>;
  let n = 0;
  for (const k in x) {
    if (!(k in y) || !sameValue(x[k], y[k], depth + 1)) return false;
    n++;
  }
  for (const k in y) if (k !== undefined) n--;
  return n === 0;
}
/** How deep `sameValue` looks into a man's records. */
const SAME_DEPTH = 4;
const BODY_KEYS = new Set([
  'x',
  'y',
  'z',
  'vx',
  'vy',
  'vz',
  'facing',
  'turnIn',
  'want',
  'ask',
  'gain',
  'pushOff',
]);
/** Running the end line after a make: the spots along it he weighs, this far apart, a look along
 *  it each reaction of his; not within this of the middle (behind the backboard). */
const RUN_STEP = 1.5,
  BEHIND_BOARD = 1;
const LINE_SPOTS: number[] = [];
for (let z = -SIDE + 0.75; z <= SIDE - 0.75; z += RUN_STEP)
  if (Math.abs(z) >= BEHIND_BOARD) LINE_SPOTS.push(z);
/** Closely guarded: holding the ball in the front court with a man within six feet (1.83 m) of
 *  him for five seconds is a violation. */
const CLOSE_GUARD = 1.83,
  GUARDED_TICKS = 5 * TICK_HZ;
/** Seconds or less left as play resumes from a throw-in or a free throw with which only a tap
 *  can score. */
const TAP_ONLY = 0.3;
/** The last 59.9 seconds of a period (ticks): a whistle right after a touch runs 0.3 seconds. */
const LAST_MINUTE = 60 * TICK_HZ;
/** Ten seconds to get the ball across half court. */
const BACKCOURT_TICKS = 10 * TICK_HZ;
/** The shot clock an offensive board off the iron leaves in the front court (seconds): reset to
 *  it, whatever was left (in the back court, a full clock). */
const ORB_CLOCK = 20;
/** The book's snapshots of a shot's flight (`flight`): how often (ticks) and for how long. */
/** For the book: how often a pass's flight notes the man it is thrown to (ticks), and at most
 *  how many times (`trackPass`). */
const TRACK_EVERY = 6,
  TRACK_MOST = 40;
/** Rounded to the centimetre, for the book. */
const r2 = (v: number) => Math.round(v * 100) / 100;
const FLIGHT_EVERY = 15,
  FLIGHT_MOST = 180;
/** The shot clock a team fouled in its front court throws in with, at the least. */
const FOUL_CLOCK = 20;
/** The shot clock a team that gets the ball throws in with from its front court (the other
 *  team's violation or control foul there). */
const FRONT_CLOCK = 20;
/** How far to either side of where a man faces he sees the ball well enough to get a hand to
 *  it: a quarter turn. */
const SIGHT = Math.PI / 2;
/** How far off another man's quickness an eye starts out (a share of it, at an average court
 *  sense), and the seconds of watching him each step of its shrinking takes (`raceSpread`). */
const REACT_EYE = 0.25,
  REACT_LEARN = 600;
/** How far off an average eye is on an average man's motion (m), and the rating points that
 *  halve or double it (`readSpread`). */
const EYE = 0.3,
  READ_SPREAD = 15;
/** The mean size of a standard normal on one side (√(2/π)): a guess's average error. */
const HALF_NORMAL = 0.798;
/** A reach that has already been at the ball (`handMissOf`): it has had its one strike. */
const STRUCK = Infinity;
/** How much of a ball's speed into a hand comes back off it (a hand gives). */
const HAND_GIVE = 0.3;
/** Ticks the man who let the ball go is clear of it (it leaves his hands off his own body). */
const LET_GO = 10;
/** How far past his arm's length (and past his reach overhead) the man a pass is thrown to takes
 *  it (`pulls`), metres: a step. */
const CATCH_PULL = 0.6;
/** The man a pass is thrown to takes it (`pulls`): within his arm and a step of him, his body at
 *  (`x`, `z`) and up `y`, no higher than his reach and a step, on the tick it is nearest him (no
 *  nearer at its next point, `nx`, `nz`) or at his body. The play's and every read's of when he
 *  has it (`caughtBy`). */
function pullsAt(
  p: Player,
  x: number,
  z: number,
  y: number,
  bx: number,
  by: number,
  bz: number,
  nx: number,
  nz: number,
) {
  const near = K.len(bx - x, bz - z);
  if (near > p.arm + CATCH_PULL || by > y + p.reach + CATCH_PULL) return false;
  return near <= p.radius + BALL_RADIUS || K.len(nx - x, nz - z) >= near;
}
/**
 * A man's body the ball can run into: his two legs up to his hips, set apart across him as his
 * hips are (a ball low between or beside them goes by), his trunk from there up to his shoulders,
 * then his head.
 */
const SHOULDERS = 0.82,
  HIPS = 0.52,
  HEAD_AT = 0.93,
  HEAD_R = 0.065,
  /** How far out from his middle each leg is, and how thick, as shares of his body's radius. */
  LEG_OUT = 0.55,
  LEG_R = 0.3;
/**
 * How far the ball at (x, y, z) is clear of a man's body (m: below zero, how far into it), and
 * the way out of him through the nearest part of it (a unit direction).
 */
export function bodyGap(
  p: Player,
  x: number,
  y: number,
  z: number,
): [number, number, number, number] {
  return bodyGapAt(p, p.x, p.z, x, y, z);
}
/** `bodyGap` for his body standing at (px, pz). */
export function bodyGapAt(
  p: Player,
  px: number,
  pz: number,
  x: number,
  y: number,
  z: number,
): [number, number, number, number] {
  // (his facing's cosine and sine, the same facing asked for over and over through a read)
  K.turnTo(p.facing);
  const hips = p.y + HIPS * p.height,
    top = p.y + SHOULDERS * p.height,
    hy = p.y + HEAD_AT * p.height,
    lx = -K.turnSin() * LEG_OUT * p.radius,
    lz = K.turnCos() * LEG_OUT * p.radius;
  let best = Infinity,
    ox = px,
    oy = hy,
    oz = pz;
  // each part: the nearest point on a line up through (cx, cz) from y0 to y1, of radius r (his
  // two legs, his trunk, his head)
  for (let i = 0; i < 4; i++) {
    const cx = i === 0 ? px + lx : i === 1 ? px - lx : px,
      cz = i === 0 ? pz + lz : i === 1 ? pz - lz : pz,
      y0 = i < 2 ? p.y : i === 2 ? hips : hy,
      y1 = i < 2 ? hips : i === 2 ? top : hy,
      r = i < 2 ? LEG_R * p.radius : i === 2 ? p.radius : HEAD_R * p.height,
      cy = Math.min(y1, Math.max(y0, y)),
      g = dist3(x - cx, y - cy, z - cz) - r - BALL_RADIUS;
    if (g < best) {
      best = g;
      ox = cx;
      oy = cy;
      oz = cz;
    }
  }
  const g = dist3(x - ox, y - oy, z - oz),
    out = GAP_AT;
  out[0] = best;
  if (g < 1e-6) {
    out[1] = 0;
    out[2] = 1;
    out[3] = 0;
  } else {
    out[1] = (x - ox) / g;
    out[2] = (y - oy) / g;
    out[3] = (z - oz) / g;
  }
  return out;
}
/** `bodyGapAt`'s answer, the one array it writes it into: read it before asking again. */
const GAP_AT: [number, number, number, number] = [0, 0, 1, 0];
/**
 * A ball on its way over a tick from (x0, y0, z0) to (x, y, z), where it is inside the body of a
 * man standing at (px, pz) (`bodyGapAt`): it touched him where its way first met his surface, so
 * it comes off him from there, the way out of him there, whatever depth into him the tick finds
 * it at (a glance off his side is as glancing however the ticks fall). Into `TOUCHED` (where,
 * the way out, how far in: nothing, on his surface).
 */
/** A man's body moved to (x, z) going (vx, vz), his steering asking his legs for that and no
 *  spot: a body of its own, or moved into `into`, a copy of the man (a look at him that keeps
 *  nothing). */
const LOOK_WANT: [number, number] = [0, 0];
/** The ask of a look's body (`hipsOn` into it): one for all of them, nothing kept. */
const LOOK_ASK: [number, number] = [0, 0];
function bodyAs(m: Player, x: number, z: number, vx: number, vz: number, into?: Player): Player {
  if (!into) return { ...m, x, z, vx, vz, want: [vx, vz], toward: null, run: null };
  // (`into` a copy of the same man: all else about him as it is)
  into.x = x;
  into.z = z;
  into.vx = vx;
  into.vz = vz;
  LOOK_WANT[0] = vx;
  LOOK_WANT[1] = vz;
  into.want = LOOK_WANT;
  into.toward = null;
  into.run = null;
  return into;
}
function touchAt(
  p: Player,
  px: number,
  pz: number,
  x0: number,
  y0: number,
  z0: number,
  x: number,
  y: number,
  z: number,
) {
  let lo = 0,
    hi = 1;
  // (already in him a tick ago: where it was then)
  if (bodyGapAt(p, px, pz, x0, y0, z0)[0] < 0) hi = 0;
  else
    for (let k = 0; k < TOUCH_STEPS; k++) {
      const m = (lo + hi) / 2;
      if (bodyGapAt(p, px, pz, x0 + (x - x0) * m, y0 + (y - y0) * m, z0 + (z - z0) * m)[0] < 0)
        hi = m;
      else lo = m;
    }
  const tx = x0 + (x - x0) * hi,
    ty = y0 + (y - y0) * hi,
    tz = z0 + (z - z0) * hi,
    g = bodyGapAt(p, px, pz, tx, ty, tz);
  TOUCHED[0] = tx;
  TOUCHED[1] = ty;
  TOUCHED[2] = tz;
  TOUCHED[3] = g[1];
  TOUCHED[4] = g[2];
  TOUCHED[5] = g[3];
  TOUCHED[6] = Math.max(0, -g[0]);
  return TOUCHED;
}
const TOUCHED = [0, 0, 0, 0, 1, 0, 0];
/** A pass's way to a man as the passer reads it (`planPass`): its kind, what it is worth, the
 *  chance it doesn't get there clean and that it is picked off (-1: none read), and the share of
 *  a ball knocked loose his team comes up with. */
/** A pass's way and its worth (`planWays`); `caught` what the catch brings him clean (half points,
 *  for the book). */
type Plan = {
  move: string;
  value: number;
  risk: number;
  lost: number;
  ours: number;
  caught: number;
  /** Value of the shot off the catch, accounting for the pass's risk. */
  shotValue?: number;
  /** Time from starting the pass to the catch, as priced in the selected way. */
  fly?: number;
  /** Where and when the throw meets him as the passer read it (`meetOf`): where it is thrown. */
  meet?: ReturnType<HoopsLive['meetOf']>;
};
/** The catch a ball coming to a man at height `y` has him in: up in the air for one over his
 *  catch's reach (catch-high), bent down for one under it (catch-low), else his catch
 *  (`catchFor`, and every read of a catch: `passRisk`). */
const catchAt = (p: Player, y: number) => {
  const grab = MOVES.catch.reach![0],
    k = p.height / AVERAGE_HEIGHT;
  return y > (grab.at[1] + grab.radius) * k
    ? 'catch-high'
    : y < (grab.at[1] - grab.radius) * k
      ? 'catch-low'
      : 'catch';
};
/** How far off a bounce he has seen pushed a man reads where it will be (m). */
const SEEN_BOUNCE = 0.05;
/** Seconds after a pass leaves the hand that a man has read it (`seesPass`): his reaction
 *  (body.ts reactionOf), two of them after a no-look. Play and every read of a
 *  pass go by this one. */
export const passSeenIn = (p: Player, blind: boolean) => B.reactionOf(p) * (blind ? 2 : 1);
/** Halvings of a tick's way that find where a ball touched a body (`touchAt`): to within a
 *  thousandth of the tick. */
const TOUCH_STEPS = 10;
/**
 * The ball at (x, y, z) into a man's body (`bodyGap`): out of him through where it touches (a
 * unit direction) and how far in it is, or null when it is clear of him.
 */
function bodyHit(p: Player, x: number, y: number, z: number) {
  const [gap, nx, ny, nz] = bodyGap(p, x, y, z);
  return gap < 0 ? ([nx, ny, nz, -gap] as [number, number, number, number]) : null;
}
/**
 * A ball at (x, y, z) going (vx, vy, vz) that has run `depth` into a body, the way out of it
 * (nx, ny, nz): out to the body's surface and off it, its speed into the body coming back by as
 * much as the body gives (`HAND_GIVE`), the rest going on. What the play does to a ball that
 * runs into a man (`offBody`), and every read of one. Into `BOUNCED` (where, how it goes).
 */
function offBodyBall(
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  nx: number,
  ny: number,
  nz: number,
  depth: number,
) {
  const into = Math.min(0, vx * nx + vy * ny + vz * nz) * (1 + HAND_GIVE);
  BOUNCED[0] = x + nx * depth;
  BOUNCED[1] = y + ny * depth;
  BOUNCED[2] = z + nz * depth;
  BOUNCED[3] = vx - into * nx;
  BOUNCED[4] = vy - into * ny;
  BOUNCED[5] = vz - into * nz;
  return BOUNCED;
}
/**
 * A ball at (x, y, z) going (vx, vy, vz) off a hand at (hx, hy, hz) that got `depth` short of
 * its middle (down to a ball's radius off): it bounces off the hand like off any surface, its
 * speed into the hand coming back by a little and the rest going on, the more of it the hand
 * got the more it turns. What the play does (`offHand`), and every read of one. Into `BOUNCED`.
 */
function offHandBall(
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  hx: number,
  hy: number,
  hz: number,
  depth: number,
) {
  const l = dist3(x - hx, y - hy, z - hz) || 1,
    nx = (x - hx) / l,
    ny = (y - hy) / l,
    nz = (z - hz) / l,
    into = Math.min(0, vx * nx + vy * ny + vz * nz),
    got = K.clamp(1 + depth / BALL_RADIUS, 0, 1),
    back = (1 + HAND_GIVE) * into * got;
  BOUNCED[0] = x;
  BOUNCED[1] = y;
  BOUNCED[2] = z;
  BOUNCED[3] = vx - back * nx;
  BOUNCED[4] = vy - back * ny;
  BOUNCED[5] = vz - back * nz;
  return BOUNCED;
}
const BOUNCED = new Float64Array(6);
/** Where a ball let go at `at` with velocity `v` comes down to the floor (its fall, no bounce). */
function dropSpot(at: readonly number[], v: readonly number[]): [number, number] {
  const h = Math.max(0, at[1] - BALL_RADIUS),
    tf = (v[1] + Math.sqrt(v[1] * v[1] + 2 * GRAVITY * h)) / GRAVITY;
  return [at[0] + v[0] * tf, at[2] + v[2] * tf];
}
/** A ball a hand knocks out of a man's hands (`ux`, `uy`, `uz` the way the hand sweeps through
 *  it, `v` as hard as the swipe beat his hold): half his momentum and the hand's sweep. What the
 *  play does to a ball stripped (`reach`), and every read of one. */
function knockedOf(
  h: Player,
  ux: number,
  uy: number,
  uz: number,
  v: number,
): [number, number, number] {
  return [h.vx * 0.5 + ux * v, 0.5 + uy * v, h.vz * 0.5 + uz * v];
}
/** Whether a man (standing at px, pz) is turned to a ball at (x, z): inside his catch's arc of
 *  it (`CATCH_FACING`), his hands can go to it. The play (`touch`, `bodies`) and every read of a
 *  pass or a loose ball ask this one. */
function faces(p: Player, x: number, z: number, px = p.x, pz = p.z) {
  return Math.abs(K.wrap(K.heading(x - px, z - pz) - p.facing)) < CATCH_FACING;
}
/** Whether a man's hands, already out in the move he is in (its reach, live at his cursor), have
 *  a ball at (x, y, z): inside them it is his at once, seen or not (`touch`), and it is not his
 *  body it runs into (`bodies`). A screen's reach is his body set against a man, not hands. The
 *  play asks this, and every read of a loose ball asks the same (`handsOutAt`). */
function handsOut(p: Player, x: number, y: number, z: number) {
  const def = MOVES[p.move];
  return (
    !!def.reach?.length && p.move !== 'set-screen' && K.inReach(p, def, { x, y, z }, AVERAGE_HEIGHT)
  );
}
/** Whether a ball at (x, y, z) going (vx, vy, vz) is going away from a man's hand at `h`: the man
 *  who just let it go or knocked it can't take it back while it is (`touch`; the play's `leaving`
 *  and every read's, `handsOutAt`). */
function goingFrom(
  p: Player,
  h: readonly number[],
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
) {
  return (vx - p.vx) * (x - h[0]) + vy * (y - h[1]) + (vz - p.vz) * (z - h[2]) > 0;
}
/** The point of a man's hands nearest a ball at (x, y, z): of the hands his move has out (its
 *  reach), or his shoulder for a move without one. The play's (`handPoint`) and every read's. */
function handPointOf(d: Player, x: number, y: number, z: number): [number, number, number] {
  const def = MOVES[d.move];
  if (swinging(d)) return swingHand(d, x, y, z);
  if (!def.reach?.length) return shoulder(d);
  let best: [number, number, number] = shoulder(d),
    near = Infinity;
  for (const r of def.reach) {
    const at = K.anchorPoint(d, r.at, AVERAGE_HEIGHT, d.dir),
      g = dist3(x - at[0], y - at[1], z - at[2]);
    if (g < near) {
      near = g;
      best = at;
    }
  }
  return best;
}
/** Whether a man is in a swipe at a shot (`SWIPES`) with its hand out (its reach). */
function swinging(d: Player) {
  if (!SWIPES.includes(d.move)) return false;
  const reach = MOVES[d.move].reach;
  return !!reach?.some((r) => d.cursor >= r.from && d.cursor <= r.to);
}
/** His hand in a swing at a ball at (x, y, z) (`swinging`): it goes to the ball as far as his arm
 *  gets from his shoulder, the way hands go to meet a pass, never a fixed spot off his body. The
 *  play's and every read's. */
function swingHand(d: Player, x: number, y: number, z: number): [number, number, number] {
  return armTo(shoulder(d), d.arm, x, y, z);
}
/** A hand from a shoulder at `sh` toward (x, y, z), as far as an arm of `arm` gets. */
function armTo(
  sh: readonly [number, number, number],
  arm: number,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const [sx, sy, sz] = sh,
    l = dist3(x - sx, y - sy, z - sz),
    k = l > arm ? arm / l : 1;
  return [sx + (x - sx) * k, sy + (y - sy) * k, sz + (z - sz) * k];
}
/** Fouls in a half before the bonus (one and one) and the double bonus; fouls to foul out. */
export const BONUS = 7,
  DOUBLE_BONUS = 10,
  FOUL_OUT = H.FOUL_OUT;
/** The moves a player takes a rebound or a loose ball with. */
const REACHING = [
  'rebound-jump',
  'rebound-rise',
  'rebound-tip',
  'rebound-secure',
  'putback',
  'tip-in',
  'catch',
  'gather-ball',
  'scoop-loose-ball',
];
/** Moves that leave a man on the floor when they play out. */
const DOWN = ['charge', 'stumble', 'dive-loose-ball', 'save-ball'];
/** A man in one of these is off his feet: nobody steers him until he is up. */
const GROUNDED = [...DOWN, 'on-floor', 'get-up', 'helped-up'];
/** A rebound got in the air this near the rim, by the team that shot it, goes straight back up. */
const PUTBACK_FROM = 1.6;
/** How far back (ticks) the ball's changes are kept: past the slowest man's reaction
 *  (hoops-body.ts react). */
const SIGHT_BACK = 24;
const BUTTONS = Object.values(H.HOOPS_BUTTON).reduce((a, b) => a | b, 0);

/**
 * Whether the game clock runs while the ball is put back in play. After a made basket it keeps
 * running, except in the last minute of the second half and of overtime, when it stops on the
 * make and starts again when the ball is touched in bounds. Every other restart comes after a
 * whistle: the clock is already stopped and starts on the touch.
 */
export function clockRunsOnRestart(restart: H.Restart, period: number, clock: number) {
  return restart === 'after-make' && !H.lateGame(period, clock);
}

/** What a timeout does to a team's chance of winning, `lead` up with `left` seconds of the game to
 *  go (`gameLeft`). */
type Effect = (lead: number, left: number) => number;

/** What a player is doing for his set or his team right now (hoops-ai.ts runs it). */
export type Job = {
  act: H.HoopsAction;
  /** The tick it was handed to him. */
  at: number;
  /** Where it takes him, in his team's court terms (already mirrored to the ball's side). */
  to: H.CourtSpot | null;
  /** A screen: the tick he planted it, or -1 until he has. */
  set: number;
  done: boolean;
  /** A cut off a screen: its end read off his man already (hoops-ai.ts offScreenEnd). */
  read?: boolean;
  /** A roll or a pop off a ball screen: the man it was set for (hoops-ai.ts playPass). */
  off?: number;
};

export type Player = B.Body & {
  team: string;
  side: 0 | 1;
  spot: H.Spot5;
  pos: T.Pos;
  skill: Record<Skill, number>;
  /** His overall rating (what a staff weighs a swap by, hoops-ai.ts ratedSwap). */
  ovr: number;
  finishStyle?: FinishProfile;
  freeThrowStyle?: number;
  finishTake?: { variant: string; hand: FinishHand; instance: number };
  /** With the ball on the dribble: the way he was going at his last hard change of way
   *  (`stayInFront`); none while he stands. */
  cutWay?: number;
  /** Guarding the man dribbling: his stay-in-front roll on him since that man's last hard change
   *  of way (`stayInFront`): whom it was on and whether he won it. */
  front?: { on: number; won: boolean };
  /** The actual hit which started the current drive reaction, even after the bodies separate. */
  driveReaction?: H.HoopsPlayerFrame['driveReaction'];
  fouls: number;
  /** His Flagrant 1 fouls: a third disqualifies him. */
  flagrants: number;
  /** Where his feet last touched the floor was out of bounds: a ball he touches before he is
   *  down again inside is out on him. */
  stoodOut: boolean;
  /** How far the bodies he ran into moved him this tick (`bump`): ground his own feet never
   *  covered (`travelled`). */
  shoved: [number, number];
  /** The ball he is dribbling: the tick he pushed it, the ticks until it is back in his hand, how
   *  hard he pushed it down (m/s) and the ticks until it hits the floor (hoops-ball.ts dribbleOf),
   *  the hand, where it left his hand (`fx`, `fz`) and where it comes back up (where his hand
   *  would be by then going on as he was when it left it): his hand has to meet it there. */
  dribble: {
    push: number;
    period: number;
    down: number;
    floor: number;
    /** How high the ball comes back up to his hand this bounce (m): low in the protecting
     *  dribble (`dribbleTopAt`). */
    top: number;
    hand: 'right' | 'left';
    /** In the protecting dribble: low at his hip, his body between it and the nearest of
     *  theirs (`dribbleTopAt`). */
    guard: boolean;
    fx: number;
    fz: number;
    x: number;
    z: number;
    transfer?: NonNullable<H.HoopsPlayerFrame['dribble']>['transfer'];
  } | null;
  /** The hand he last dribbled with: his dribble picked up, the side he turns to on his pivot. */
  lastHand: 'right' | 'left';
  /** The tick his next look at the floor comes due. */
  think: number;
  /** A jump he is timing: a contest or block to a shot, or up for a pass over his raised hands
   *  from the spot he leaves from (`goUpAt`): the move and the tick he goes up. */
  rise: {
    move: string;
    at: number;
    x?: number;
    z?: number;
    /** A block's spot to jump from (engine blockSpot). */
    to?: [number, number];
  } | null;
  /** A shot he has read going up (hoops-ai.ts contestShot): whose, from the tick that man
   *  started showing it, and whether he went to it (up at it or to his spot in front of him). */
  onShot: {
    man: number;
    shown: number;
    went: boolean;
    /** His call at it (risesAt): up at it, down with his hands up, home on his own man, or none
     *  (out of reach). */
    call?: 'up' | 'stay' | 'home' | 'out';
  } | null;
  /** Offense: his job in the set. */
  job: Job | null;
  /** Where he spaces to when he has no job, in his team's court terms. */
  home: H.CourtSpot;
  /** Defense: the slot he guards in a man defense (his matchup), -1 in a zone. */
  mark: number;
  /** The man he means to meet and doesn't steer around (hoops-move.ts around): the man with the
   *  ball he is guarding, a drive he steps in front of, the man he drives through; -1 none. */
  into: number;
  /** For the book: what his board play had him do on his last look at a shot or loose ball
   *  (hoops-ai rebound): go for it, box out, meet his man, round him, the miss, crash, back. */
  boardWhy: string;
  /** For the book: what his play had him do this tick with a pass on its way to him (hoops-ai
   *  offBall, inboundOffense): go get it, step out of the lane, step in from out of bounds, not
   *  seeing it yet, or in a move he can't leave. */
  catchWhy: string;
  /** His reach is a grab: he means to foul the man with the ball (late, behind, or a person
   *  holding the foul button), and takes hold of him when it gets there. */
  grabbing: boolean;
  /** The velocity an AI handler drives toward when he pushes off a plant. */
  cutTo: [number, number] | null;
  cutToInstance?: number;
  /** The entry and exit strides owned by this dribble move's instance. */
  dribbleFootwork: DribbleFootwork | null;
  /** Defense, the help on a drive: the spot on its line he has planted on to take the charge
   *  there, standing his ground; null while he plays it on the move. */
  planted: [number, number] | null;
  /** Defense, the help on a drive: the spot on its line he is going to (`helpSpot`), chosen on
   *  his beat; null when he isn't helping. */
  helpAt: [number, number] | null;
  /** Defense: the slot he picked up in transition or a rotation, until he can get back to his
   *  own man; -1 when he is on his mark. */
  cover: number;
  /** Defense: how he is playing the screen in front of him (its screener), and the man coming
   *  off it (`user`), while the action is on (hoops-ai.ts throughOn). */
  through: {
    how: 'over' | 'under' | 'hedge' | 'drop' | 'trap' | 'ice';
    screen: number;
    user: number;
  } | null;
  /** The tick he last weighed where to be off the ball in flow (hoops-ai.ts flow). */
  looked: number;
  /** Offense, in flow: the tick he came to rest on his spot off the ball (hoops-ai.ts flow: a
   *  man stood there long enough cuts); -1 while he is moving. */
  settled: number;
  /** The takeoff speed his legs have now (body.ts takeoff), kept while his feet are on the floor
   *  and held through the jump: the one jump his forecasts and his real leap both use. */
  takeoff: number;
  /** The way out of the lane he chose once his three-second count ran short, until he is out. */
  exit: [number, number] | null;
  /** Where he is getting open for a throw in, worked out each beat (hoops-ai.ts openSpot). */
  open: [number, number] | null;
  /** The pass (its tick) he last weighed going for, and whether he goes (hoops-ai.ts goesFor). */
  laidFor: number;
  laidGo: boolean;
  /** His chance of coming up with it where he weighed going for it, and how much more than
   *  enough his legs had to get him there (m), for the book (hoops-ai.ts goesFor). */
  laidPick: number;
  laidMargin: number;
  /** His chance where he would have gone for it on its true way, his eye's miss on it aside (-1
   *  with no spot on it), for the book: the passer's read has the true way (hoops-ai.ts
   *  jumpLane, `goesFor`). */
  laidSure: number;
  /** What his lane call weighed, and the same on the ball's true way, for the book (hoops-ai.ts
   *  laneLook). */
  laidLook: number[] | null;
  laidSureLook: number[] | null;
  /** What his defense played this tick, for the book (hoops-ai.ts defend): his man off the ball
   *  or on it (man), the help, a close-out, the pass (lane), stopping the ball, getting back,
   *  his zone, the press; empty for anything else. */
  defWhy: string;
  /** Where his defense steered him this tick, for the book: the spot and how fast the play
   *  reads it going (off the ball, the spot off his man and the one he plays, back and ball;
   *  closing out, the spot and the catch it is off; getting back, the spot and his man's pace);
   *  null for anything else (hoops-ai.ts man, closeOut, getBack). */
  defAim: number[] | null;
  /** His steering this tick, for the book (hoops-move push): the run he asked for (x, z), what
   *  steering round the bodies near him left of it (x, z), when the meeting it bent him round
   *  comes and how near it has them (Infinity, 0: none), the man it was with and the man whose
   *  closing it cut hardest (-1 none); null before his first push. */
  steered: number[] | null;
  /** His run to a pass thrown to him, fixed the first tick he goes for it (hoops-ai.ts goGet,
   *  `getRun`): the pass it is for (its tick), the spot it meets him at and his pace through it
   *  (zero: he stops there for it), and the run itself, worked out once that tick (`t0`) with the
   *  seconds then left before the ball got there (`left`): its plan (engine gettingPlan), which
   *  his legs run on the floor and every read of him reads. */
  getting: {
    for: number;
    x: number;
    z: number;
    vx: number;
    vz: number;
    t0: number;
    left: number;
    plan: number[];
  } | null;
  /** His read of a dribble move: until `until` he plays the spot at x, z going at vx, vz (m/s):
   *  held still where he stood on a fake he bought (a step behind a real drive), or a reaction
   *  ahead of a drive he reads as real, sliding with it. Null when he is with his man. */
  lag: { at: number; until: number; x: number; z: number; vx: number; vz: number } | null;
  /** His feet since he took the ball into his hands (a catch, a rebound, a pick-up): the ground
   *  he has covered, where he was last tick, how fast he was going when he took it, and once the
   *  two steps that speed gives him are spent, the foot he landed on, which is his pivot. Null
   *  without the ball held. */
  gather: Gather | null;
  /** He ended his dribble: dribbling again before a pass, a shot or a fumble is a double
   *  dribble. */
  picked: boolean;
  /** The tick he ended his dribble (-1 before he has): the man on him sees it a reaction later
   *  (`standing`). */
  pickedAt: number;
  /** The move he was in as his dribble went (the book's: how it was used up). */
  pickedIn: string;
  /** Fouled on his shot: he comes down off the contact when he lands. */
  fouled: boolean;
  /** Ticks in a row he has stood in the lane with his team's ball in the front court. */
  lane: number;
  /** The last thing he saw the man he guards show (a hoops-move.ts signal), and his eye's error
   *  reading that motion (m, engine readNoise): drawn once a motion. */
  heard: number;
  noise: number;
  /** The tick he started showing what he shows (`signal`), and how far it has parted from its
   *  twin (hoops-move.ts tellOf). */
  shownAt: number;
  tell: number;
  /** Off the ball, where he plays his man (hoops-ai.ts offSpot): `back` metres toward the rim
   *  and `ball` toward the ball from him, when he last took it. */
  sag: { man: number; back: number; ball: number; at: number };
  /** The tick he last got the ball in his control (`step`): what he reads with it is read since
   *  then (`passesSeen`, `ownLook`), whatever moves he goes into meanwhile. */
  got: number;
  /** On the ball: the touch he last reached at (the man and the tick that man got the ball): one
   *  swipe a touch (hoops-ai.ts onBallPressure). */
  swiped: { on: number; got: number };
  /** With the ball: what he has worked his man with on this touch (`got`): the fakes he has
   *  shown (and 'protect' once he has ripped or swung it through) and how many dribble moves he
   *  has made (hoops-ai.ts bestMove: each once, two moves a touch), and the move he has in mind
   *  (kept on a tie, bestMove). */
  worked: { got: number; shown: string[]; moves: number; mind: string | null };
  /** On the ball (or closing out to it), how far off his man he plays him, when he last
   *  weighed it (hoops-ai.ts cushionOf). */
  cushion: { at: number; man: number; gap: number };
  /** Getting back first: whether he is back in front of the man he has (`man`), as he last read
   *  it, and the tick he last played on it (hoops-ai.ts backNow). */
  backed: { at: number; man: number; back: boolean };
};

export type Shot = {
  by: number;
  points: 2 | 3;
  make: boolean;
  blocked: boolean;
  contestedBy: number;
  /** The defenders whose hands have got to it already: each hand gets one try at a block. */
  swiped: number[];
  /** The men a defender had boxed out as it came to the iron (for the book: `secure`). */
  boxed: number[];
  /** Each box out started on it, for the book: the man boxed out and the tick it started. */
  boxOns: [number, number][];
  /** Each fight for the spot rolled on it, for the book: the man going to the glass, the man
   *  who would box him out, and 1 when he got round him (hoops-ai.ts getsRound). */
  rounds: [number, number, number][];
  /** The man each defender picked to box out on it (by his slot; none yet: undefined), held for
   *  the shot once picked (hoops-ai.ts boxOutFor). */
  picks: number[];
  /** The tick it left his hands (-1: not yet), for the book's snapshots of its flight. */
  upAt: number;
  assist: number;
  /** It missed: off the iron, short of it, or taken away at the rim. */
  rim: boolean;
  /** It hit the ring: the shot clock goes back (an air ball or a block leaves it running). */
  iron: boolean;
  /** A person held on to it in the air past its release: it goes when he lets go (`heldShot`). */
  held?: boolean;
  /** The tick it topped out and started down, -1 until then (a dunk never does). */
  apex: number;
  /** The defender who fouled the shot, or -1. */
  foul: number;
  /** The hardest contact on him from his gather to his release, called or not (m/s into him: his
   *  release's knock, hoops-odds.ts ShotMoment). */
  knock: number;
  /** A miss (or a block) while the shooter is still in the air: it goes in the book once he is
   *  down, and a foul on him before then makes it no try at all (`book`). */
  tried: {
    t: 'miss' | 'airball' | 'block';
    by: number;
    /** A block: off his hand or his body, his move, the ball's height, how far out from the rim
     *  and the seconds since it left the hand (for the book). */
    how?: { off: string; move: string; y: number; out: number; after: number };
  } | null;
  /** The miss is in the book (`book`). */
  booked: boolean;
  /** He has come down from it: contact on him after that (going up again for the rebound) is
   *  no longer the shot's. */
  landed: boolean;
  /** He has left the floor for it; until then, where each man of the other team stood the last
   *  tick his feet were down ([slot, x, z] in turn): who had his spot before he went up. */
  up: boolean;
  spots: number[];
  /** The tick he came down, -1 before: the contact of his landing is still the shot's. */
  down: number;
  /** He charged into a man in his way as he came down (a player-control foul): it is no basket
   *  and no try. */
  void: boolean;
  /** Not a tap, with play resumed on 0.3 seconds or less (`tapOnly`): it can't score. */
  late: boolean;
  /** A person's release, as timed (hoops.ts Meter); null for the AI's shots. */
  timing: H.Release | null;
  /** What kind of shot it was let go as (hoops-odds.ts). */
  kind: O.ShotKind;
  /** Taken off the dribble or on the move. */
  offDribble: boolean;
  /** A miss still on the basket (on the ring, in the cylinder above it, or coming down at it):
   *  the try isn't over until it can't go in (`onBasket`). */
  open: boolean;
  /** A free throw. */
  free: boolean;
  /** How it went up, as everyone saw it leave his hands (null until it does): from where, on
   *  what arc and whether off the glass. What a miss is read off before anyone sees it come off
   *  (`missDown`). */
  went: {
    from: [number, number, number];
    arc: number;
    loft: number;
    bank: boolean;
    long: number;
    wide: number;
  } | null;
};

/** Where a shot leaves his hands, how long from now, where his body is then and the top of his
 *  head (`releaseOf`). */
/** One defender's hands on a shot, rated (`ratedWays`): the contest and the block chance,
 *  whether he goes up, with what, and whether he stays with his own man (`risesAt`). Nobody's
 *  shot is priced on a foul (`shotWorth`). */
/** A man's surest way at a shot (`ratedWays`): up at it when that gets more on it. */
const bestOn = (w: { stay: On; up: On | null }) => {
  const got = (o: On) => 1 - (1 - o.c) * (1 - o.block);
  return w.up && got(w.up) > got(w.stay) ? w.up : w.stay;
};
/** The defense's hands on a shot all together (`ratedContest`): each man's on it, `without` one
 *  of them left out. */
function onsOf(each: Map<Player, On>, without: Player | null, hands = each) {
  let clear = 1,
    clean = 1,
    untipped = 1,
    most = 0,
    by: Player | null = null;
  for (const [o, h] of each) {
    if (o === without) continue;
    clear *= 1 - h.c;
    clean *= 1 - h.block;
    untipped *= 1 - h.tip;
    if (h.c > most) {
      most = h.c;
      by = o;
    }
  }
  return { c: 1 - clear, by, on: most, block: 1 - clean, tip: 1 - untipped, hands };
}
type On = {
  c: number;
  block: number;
  /** The chance his hand gets a fingertip on it (short of a block, the shot going on pushed). */
  tip: number;
  rise: boolean;
  move: string;
  home?: boolean;
  /** Going up: where his run has him leave the floor, and where his jump has him at his swing's
   *  middle. */
  jump?: [number, number, number, number];
};
type Release = {
  x: number;
  y: number;
  z: number;
  t: number;
  bx: number;
  bz: number;
  /** How fast his body is going as he lets it go (m/s). */
  vel: number;
  top: number;
  /** The arc it goes up on and its loft over the flattest (hoops-ball.ts arcOf). */
  arc: number;
  loft: number;
  /** The kind of shot it is from there, and what it counts: from where his feet leave the
   *  floor (`up`). */
  kind: O.ShotKind;
  points: number;
  up: [number, number];
  /** The shot's move, and how far his jump has him dropped `dt` seconds after it goes. */
  move: string;
  drop: (dt: number) => number;
};

/** A screen being set: who sets it for whom, where (in court coordinates; `aimed` once the
 *  screener has picked his spot), when it was planted, and how the defense played it. */
export type Screen = {
  by: number;
  for: number;
  kind: string;
  x: number;
  z: number;
  aimed: boolean;
  set: number;
  until: number;
  played: 'switch' | 'over' | 'under' | 'hedge' | 'drop' | 'ice' | 'trap' | '';
  /** The defenders who have played it (each on his own read of it). */
  playedBy: number[];
  /** The man on the screen's user as the screener saw him when he set it, or -1. */
  guard: number;
  /** A ball screen set again on the other side of the man, once (hoops-ai.ts screenJob). */
  again?: boolean;
};

/** One possession, from the team gaining the ball: the set it runs and how far into it. */
export type Possession = {
  offense: OffensePlan;
  inbound: AI.InboundPlan | null;
  crashers: number[] | null;
  team: string;
  set: string;
  /** A set a person called: run whatever it reads (hoops-ai.ts callSet). */
  personSet: boolean;
  /** The next step of the set to watch for, and the tick the last one started. */
  step: number;
  stepAt: number;
  /** The set mirrored to the ball's side: 1 as drawn, -1 mirrored. */
  flip: 1 | -1;
  /** The set has begun; the set is done or broken and the five play off reads. */
  started: boolean;
  flow: boolean;
  /** Pushing in transition before the set; and whether the push is worth more than playing the
   *  trip on in the half court, as the man with the ball last read it (hoops-ai.ts runSet). */
  early: boolean;
  push: boolean;
  since: number;
  /** The tick the ball crossed half court, or -1. */
  front: number;
  /** The last catch and the passer's position and room when it was secured. */
  caught: {
    spot: number;
    tick: number;
    from?: { slot: number; x: number; z: number; room: number };
  };
  /** The tick the five went into a ball screen off the set, or -1. */
  called: number;
  /** The defense is pressing this possession (it started from a dead ball). */
  pressed: boolean;
  /** The tick the men of the last step all got where it sent them, or -1 (a read waits on them,
   *  then on the reader taking the floor in once more). */
  arrived: number;
  /** The entry to the 1 has begun (the set on from it, `hoops-ai` runSet). */
  entering: boolean;
  /** On the break, the spot each man without the ball runs to (by slot), and whether they are
   *  outlets against a press (hoops-ai.ts laneFor). */
  lanes: number[];
  lanesOut: boolean;
};

/** Free throws under way. */
type FreeThrows = {
  shooter: number;
  left: number;
  /** The front end of a one-and-one: a make earns the second. */
  oneAndOne: boolean;
  /** The tick the shooter goes into his routine. */
  next: number;
  /** The attempt (free throws left) he last went through his routine for. */
  routine: number;
  queuedShot?: boolean;
  /** The defense broke the lane on this attempt: a miss is shot again, a make stands. */
  lane: boolean;
  /** Ticks the official has held this try back for men not yet at their places. */
  waited: number;
  /** The people (by pad) who went to the lane on this try's release (hoops-controls
   *  toTheLane): back to the shooter if it earns another. */
  handed: number[];
  /** The official's toss back to the shooter between tries: the tick it gets to his hands, or
   *  -1 none under way. */
  toss: number;
  /** The lead official returns to his station before feeding the shooter. */
  admin?: RestartDelivery;
  receivedAt?: number;
  /** A technical's or a flagrant's: the lane empty, and the restart after the last. */
  then: NonNullable<NonNullable<H.StretchSetup['freeThrows']>['then']> | null;
  /** The team owed a Class B technical's free throw after these (one of them goaltended), or ''. */
  owed: string;
};

type RestartDelivery = {
  fetch: boolean;
  feedAt: number;
  pickup?: { at: number; from: [number, number, number] };
};

/** What the stretch needs from its setup after it starts: kept in the state, so a restore needs
 *  nothing else. */
type Stretch = Pick<
  H.StretchSetup,
  | 'home'
  | 'away'
  | 'ball'
  | 'restart'
  | 'at'
  | 'calls'
  | 'timeouts'
  | 'backcourt'
  | 'bench'
  | 'played'
  | 'fouls'
  | 'flagrants'
  | 'jumpers'
> & {
  tick: number;
  /** The team the possession arrow points to ('' before the tip decides it). */
  arrow: string;
};

/** A what-if puts a man where it reads him to the grain his read of the floor has (`asIf`): his
 *  spot to this many centimetres, his speed to the tenth of a metre a second, his facing to the
 *  sixty-fourth of a turn. */
const READ_GRAIN = { at: 0.05, speed: 0.1, turn: (2 * Math.PI) / 64 };
function grain(x: number, z: number, vx: number, vz: number, facing: number) {
  const q = (v: number, g: number) => Math.round(v / g) * g;
  return [
    q(x, READ_GRAIN.at),
    q(z, READ_GRAIN.at),
    q(vx, READ_GRAIN.speed),
    q(vz, READ_GRAIN.speed),
    q(facing, READ_GRAIN.turn),
  ] as const;
}
export type State = K.LiveState & {
  u: Stretch;
  phase: H.HoopsPhase;
  period: number;
  /** The game clock and the shot clock, in ticks. */
  clock: number;
  shotClock: number;
  /** The stretch's own number the eye's draws are taken from (`flightMiss`). */
  eye: number;
  /** A defender's hand onto the middle of a held ball, tied up with the handler since `at`
   *  (`tieUp`). */
  tie: { by: number; on: number; at: number } | null;
  clockRuns: boolean;
  shotClockRuns: boolean;
  possession: string;
  /** How the trip of the team with the ball began (hoops.ts Start). */
  from: H.Start;
  attack: Record<string, 1 | -1>;
  score: Record<string, number>;
  teamFouls: Record<string, number>;
  players: Player[];
  ball: K.Ball;
  action: H.HoopsActionFrame | null;
  handContact?: H.HoopsHandContact;
  contacts: ContactState;
  bufferedActions: Record<string, P.BufferedCourtAction>;
  /** The inbound: who throws it, to whom, and the tick the receiver starts his catch. */
  inbounder: number;
  receiver: number;
  catchAt: number;
  /** The tick the inbounder had the ball at his spot, for the five-second count, or -1. */
  inboundAt: number;
  inboundOfficial?: RestartDelivery & { slot: number; station: [number, number]; delivered?: boolean };
  /** After a make, the inbounder's look along the end line (`runLine`): where he runs to throw
   *  it in from (once he has looked it over), the tick he last finished a look, and the look
   *  under way (the next spot, -1 none; the best spot so far and its worth). */
  runTo: { z: number; at: number } | null;
  /** The last player to touch the ball, for out of bounds. */
  touch: number;
  /** A man who touched the ball in play standing out of bounds (`touched`), or -1. */
  outTouch: number;
  /** Each man a defender's contact (a bump, a grab) has carried, by slot: who and
   *  until what tick (his reaction, and his plant taking out the speed it gave him): over a line
   *  before then he was put there, the defender's foul (`rules`, `shoved`). */
  forced: Record<number, { by: number; until: number }>;
  /** The tick the period's end was seen through (its last try down), or -1 (`periodOver`). */
  overAt: number;
  /** The team that last touched the ball in its front court, for going back over half court. */
  frontTouch: string;
  /** Ticks in a row the man holding the ball in the front court has had a man within six feet
   *  of him (closely guarded: five seconds is a violation). */
  guarded: number;
  /** The slot of the man guarding him for that count (the same man the whole five seconds), or -1. */
  guardBy: number;
  /** Play resumed with a throw-in or a free throw on 0.3 seconds or less on the game clock or
   *  the shot clock: only a tap can score (Rule 5-1.19). */
  tapOnly: boolean;
  /** The game clock (ticks) when it last started on a touch, -1 while it is stopped: a whistle
   *  right after a touch in a period's last minute takes 0.3 seconds off it at least. */
  startedAt: number;
  /** The man who came up with his team's own miss, until he puts it on the floor or someone else
   *  has it: going straight back up with it, nobody guarding him is a secondary defender. */
  boarder: number;
  /** The team that just came up with the ball in live play, until its staff has looked at
   *  calling time (`staffTimeout`); '' otherwise. */
  gained: string;
  passer: number;
  passTick: number;
  /** A no-look pass in the air: the defense leaned the way he looked, and reads it a reaction
   *  later (`seesPass`). */
  passBlind: boolean;
  /** The tick the pass in the air began to show where it was going in the passer's windup (a
   *  throw that shows it, hoops-move.ts showsPass), -1 for one that didn't: a man who read it
   *  coming before it left the hand still has it read in the air (`sawThrow`). */
  passShown: number;
  pushes: number;
  /** Passes this possession: the longer the ball moves, the readier a shooter is. */
  passes: number;
  /** A drive under way: the tick it started (-1 none), its side, and the defender who had him
   *  when he went (who stays with it, in a zone too). */
  drive: number;
  driveSide: -1 | 1;
  /** The help: each defender stepping in front of a drive and the tick he went (by slot), and
   *  the tick the drive was first there to help on. */
  helping: Record<number, number>;
  helpAt: number;
  shot: Shot | null;
  /** A reach that knocked the ball loose: who poked it from whom, until someone recovers it. */
  poke: {
    by: number;
    on: number;
    kind: 'lost-ball' | 'bad-pass';
    /** (for the book: how it came loose, the poking man's move, the tick) */
    how?: string;
    move?: string;
    at?: number;
  } | null;
  /** A shot's flight: the ticks it first touches iron or glass, goes through and comes down
   *  short of everything (-1 never), and the tick it was let go. */
  /** The flight of the shot in the air: the ticks it first touches iron or glass, the ring
   *  itself, goes in, comes down short of everything (-1 for never), and was let go. */
  plan: { rim: number; ring: number; made: number; short: number; at: number } | null;
  /** The tick the ball last came free (off the rim, a hand, a tip), from when everyone reads it. */
  loosed: number;
  /** The ball as it has been, each change of it (a new flight, a bounce, a hand on it) from the
   *  tick it was there: what each man reads a reaction late (`ballSeen`). */
  sight: { tick: number; flight: K.Ball['flight']; state: string; controller: number }[];
  /** A held ball used the possession arrow. */
  arrowed: boolean;
  /** The ball went dead on a made last free throw (substitutes may come in: `subsNow`). */
  ftMade: boolean;
  /** The ten-second count goes on through this dead ball (Rule 9-10): the defense put it out,
   *  or the offense kept it on a held ball. */
  countOn: boolean;
  /** Who has the ball in his control as of the end of the last tick (-1 nobody): his `got` is
   *  set when it changes. */
  gotBy: number;
  /** The beats (`deal`): each man's, as often as his reaction lets him take the floor in: who
   *  has one this tick, whether it carries a weighing (else his read and, with the ball, his
   *  look), the tick each man last had one and whether that was a weighing. */
  beat: { by: boolean[]; last: number[] };
  screens: Screen[];
  poss: Possession;
  teamDefense: DefensePlan;
  /** Each team's set called last: the one it runs next, as the other team reads it. */
  lastSet: Record<string, string>;
  /** Pairs of men in contact the referee has judged (pair key): the last tick of the contact, the
   *  hardest of it he has judged (`judgeNow`), and his read of it each way (`called`: one look at
   *  one contact, the lower slot's foul first), until he has taken it. */
  judged: Record<number, { last: number; worst: number }>;
  /** The three officials on the floor (`officiate`). */
  refs: H.Official[];
  /** Players are going for the rebound of the shot in the air. */
  crash: boolean;
  /** The tick each man last played a man from his guarding spot or closed out to it on the catch,
   *  by his slot, and that man's slot at 16 on (hoops-ai.ts `guardsBall`): kept with the state,
   *  so a restored state reads it as the one it was saved from. */
  guarding: number[];
  /** The team whose foul stopped play, or ''. */
  fouled: string;
  ft: FreeThrows | null;
  end: number;
  next: H.StretchResult['next'];
  credits: [string, number, number][];
  teamCredits: [string, number, number][];
  startClock: number;
  /** The schools whose person has idle help on (hoops.ts StretchSetup.idleHelp). */
  idleHelp: string[];
  /** A person's shot or free throw being timed (hoops.ts Meter). */
  meter: H.Meter | null;
  /** A person's jump shot started but not yet a shot: a tap of shoot inside its first ticks is a
   *  pump fake (hoops-controls.ts). */
  pend: { by: number; at: number } | null;
  /** A person's finish under way: what he goes up with once his euro step or hop step lands. */
  finish: {
    by: number;
    at: number;
    sprint: boolean;
    gesture: [number, number] | null;
    stepped: boolean;
  } | null;
  /** Give and go: the passer cutting for the ball back while his person holds pass. */
  giveGo: { by: number; to: number; at: number; armed: boolean } | null;
  /** A double team: the helper sent to trap the ball, while a person holds the button or, sent
   *  by the staff, while that man (`on`) has the ball. */
  double: { team: string; by: number; on?: number } | null;
  /** How far off each man's hand is landing on his go at the ball (`handMissOf`): by slot, the
   *  go it is for and the miss. */
  handMiss: Record<number, [number, number]>;
  /** The tick the ball's flight is dead (hoops-ball.ts Marks `dead`: off the back of the glass,
   *  or up through the ring from below), -1 when it isn't. */
  dead: number;
  /** The tick the ball's flight goes out of bounds off something round the court (hoops-ball.ts
   *  Marks `off`: the scorer's table, a bench, the stands' wall or the crowd), -1 when it doesn't. */
  off: number;
  /** A set a person called that waits for its team's next possession. */
  called: Record<string, string>;
  /** The team that called a timeout to end the stretch, or ''. */
  timeout: string;
  /** The front-court inbound play being run, and its men in order (hoops-plays.ts INBOUNDS). */
  /** A front-court inbound play under way: its men by role, the side, and per move the tick it
   *  went and the tick it got there (-1 until then). */
  inPlay: {
    id: string;
    men: number[];
    side: 1 | -1;
    went: number[];
    there: number[];
  } | null;
  /** The tick a man last sized his man up. */
  sizeUp: number;
  /** The last made basket, for the scorer's moment at the dead ball after it: who, and whether
   *  it was a dunk, an and-one, a three, or a late one that tied it or put his team ahead. */
  made: {
    by: number;
    tick: number;
    kind: 'big' | 'and-one' | 'dunk' | 'three' | '';
    shown: boolean;
  } | null;
  /** Where a person's pass is led: the stick's direction when he threw it, or null. */
  lead: [number, number] | null;
  /** The ball is thrown up for an alley-oop: the receiver goes up to catch it at the rim. */
  oop: boolean;
  /** How the man a pass is thrown to takes it (`catchFor`, or the alley-oop's catch). */
  catchMove: string;
  /** The opening tip: the tick of the toss, the tick the ball tops out, and when each jumper
   *  left the floor (slot to tick). */
  tip: { toss: number; apex: number; jumped: Record<number, number>; won: number } | null;
  /** A dunk's gather taking him in to the rim (`dunkPull`): who, how far each way, over how many
   *  ticks, until which. */
  dunkPull: { by: number; sx: number; sz: number; n: number; until: number } | null;
  /** The team that won the opening tip, for the possession arrow ('' before it). */
  tipped: string;
  /** The opening tip has been tapped and nobody has it yet: no team control, so nothing that
   *  happens to it is anyone's turnover. */
  jumpTap: boolean;
  /** Every body that ran into another this tick, how hard, the speed it changed on each man and
   *  what it took off his feet, and how each was moving just before (for the referee). */
  hits: {
    a: number;
    b: number;
    speed: number;
    lossA: number;
    lossB: number;
    va: [number, number];
    vc: [number, number];
  }[];
};

/** The moves that put a hand up at a shot: where the move puts the hand is where it can get it,
 *  a swing at the ball to block it, or a contest's hand in his eyes that gets a piece of it if
 *  the ball comes through it. */
const SWATS = ['block', 'block-chase', 'contest'];
/** The swats that reach for the ball (a block): the hand goes to it (`swingHand`). A contest is a
 *  hand straight up where the move holds it, in the shooter's eyes. */
const SWIPES = ['block', 'block-chase'];
/** The moves that finish at the rim. */
const FINISHES = [
  'layup',
  'reverse-layup',
  'finger-roll',
  'dunk-one-hand',
  'dunk-two-hand',
  'dunk-alley-oop',
];
const finishFlight = (move: string) =>
  (FINISHES.includes(move) && move !== 'dunk-alley-oop') || move === 'floater';
/** How much higher than the flattest arc each shot is put up (degrees): a jumper a touch above
 *  it for a softer drop, a layup laid up on it, a hook a little over the man, a floater well over
 *  him. */
const JUMPER_LOFT = 3,
  LOFT: Record<string, number> = {
    layup: 0,
    'finger-roll': 0,
    'reverse-layup': 0,
    'tip-in': 0,
    putback: 0,
    hook: 4,
    floater: 12,
  };
/** Ticks after a miss first touches iron or glass that it comes down where the men under it can
 *  get their hands on it. */
/** Two men's pulls on a ball this near even (the stronger this much more, at most): neither
 *  gets it away from the other, a held ball. */
const HELD_EVEN = 0.1;
/** How fast an average man's hand flicks a tip out (m/s along the floor), and how much of that goes
 *  up (his hand coming up under it through his jump). */
const TIP_SWING = 3,
  TIP_UP = 0.6;
/** The man who loses a tug on the ball is pulled off his balance by as much as the other's pull
 *  beat his own. */
const pulledOff = (q: Player, mine: number, theirs: number) => {
  q.balance -= 1 - mine / theirs;
};
/** How hard a man pulls on a ball his hands are `deep` metres into: his strength and weight, as
 *  steady as his balance, the firmer the deeper his grip, and with as many hands as he has on it
 *  (`hands`: a man holding it has both on it, a reach gets one to it). A man pulled past falling
 *  (body.ts FALL) is going down and pulls nothing. */
const pullOn = (q: Player, deep: number, hands = 1) =>
  q.balance < B.FALL ? 0 : hands * q.power * q.kg * q.balance * (1 + deep / BALL_RADIUS);
/** How long a bounce pass can take to get to the floor (s): the quickest throw down at it and
 *  the longest one he would loop at it (`bouncePlan`). */
const BOUNCE_T = [0.06, 1.2] as const,
  /** Halvings that pin his hardest bounce pass's time to the floor (`bouncePlan`): to well under
   *  a millionth of a second. */
  BOUNCE_HALVINGS = 30;
/** How high a bounce pass that can't come up to his hands comes in, the highest it can, each
 *  lower in turn (m). */
const BOUNCE_LOWER = [1, 0.7, 0.4, HB.BALL_R + 0.05];
/** The height a bounce pass that rolls in to a man comes in at (m): off the floor. */
export const BOUNCE_ROLL = HB.BALL_R + 0.05;
/** A bounce pass as it goes: `t1` s from his hands down to the floor `d1` m along, then `t2` s up
 *  off it to the man; how fast it leaves his hands (along the floor, up) and comes off the floor
 *  (along, up); `late` when it gets to him on its way back down. */
type Bounce = {
  t1: number;
  t2: number;
  air: number;
  d1: number;
  vh: number;
  vy0: number;
  vh2: number;
  u: number;
  late: boolean;
};
/**
 * The bounce pass that leaves his hands at `y0` `t1` s before it hits the floor and comes up off
 * it to `y1` at a man `l` m away: the floor gives back its share of the speed into it and its
 * friction takes some of the speed along it (hoops-ball.ts E_FLOOR, SLIP_FLOOR and `bounce`, a
 * ball thrown without spin). Null when it doesn't come up that high. The air is left out
 * (`throwPass` flies the real one).
 */
function bounceAt(t1: number, l: number, y0: number, y1: number, late: boolean): Bounce | null {
  const o = {} as Bounce;
  return bounceInto(o, t1, l, y0, y1, late) ? o : null;
}
/** `bounceAt` written into `o` (true), or false when it doesn't come up that high. */
function bounceInto(o: Bounce, t1: number, l: number, y0: number, y1: number, late: boolean) {
  const R = HB.BALL_R,
    a = y0 - R,
    vy0 = (0.5 * GRAVITY * t1 * t1 - a) / t1,
    vd = a / t1 + 0.5 * GRAVITY * t1,
    u = HB.E_FLOOR * vd,
    disc = u * u - 2 * GRAVITY * (y1 - R);
  if (disc < 0) return false;
  const t2 = (u + (late ? 1 : -1) * Math.sqrt(disc)) / GRAVITY;
  if (t2 <= 0) return false;
  // (the floor's friction against the slide takes the lesser of its share of the push into the
  // floor and two fifths of the speed along it)
  const slide = HB.SLIP_FLOOR * (1 + HB.E_FLOOR) * vd;
  let vh = (l + slide * t2) / (t1 + t2);
  if (slide > 0.4 * vh) vh = l / (t1 + 0.6 * t2);
  o.t1 = t1;
  o.t2 = t2;
  o.air = t1 + t2;
  o.d1 = vh * t1;
  o.vh = vh;
  o.vy0 = vy0;
  o.vh2 = vh - Math.min(0.4 * vh, slide);
  o.u = u;
  o.late = late;
  return true;
}
/** The one bounce a solve for his hardest bounce pass writes each try into (`bouncePlan`). */
const TRIED = {} as Bounce;
/**
 * The bounce pass an arm throwing `speed` throws from `from` to come up into a man's hands at
 * `to`: the throw that gets it there quickest (`bouncePlan`), or one that can't come up that
 * high there the highest it can; thrown down at its spot on the floor in its time to it, then
 * its flight off the floor (hoops-ball.ts fly). The throw in play and the read of it are this one
 * throw (`throwPass`, `airOf`).
 */
/**
 * The bounce pass his arm throws `l` m from `y0` to come up to a man's hands at `y1`, and the
 * height it comes in at: the one he reads and the one he throws (`bounceThrow`, `laneOf`). Coming
 * up to him on its way up (`bounceChoice`); with none, the man farther on by then than the read
 * had him, his hardest that comes down into his hands, as his arm throws it, or that rolls in to
 * him (`bounceTop`); never one slammed into the floor at his feet harder than any arm throws.
 */
export function bouncePick(speed: number, l: number, y0: number, y1: number) {
  const chosen = bounceChoice(speed, l, y0, y1);
  if (chosen) return chosen;
  const down = bounceTop(speed, l, y0, y1);
  if (down) return { plan: down, up: y1 };
  const rolls = bounceTop(speed, l, y0, BOUNCE_ROLL);
  if (rolls) return { plan: rolls, up: BOUNCE_ROLL };
  return { plan: bounceAt(BOUNCE_T[0], l, y0, HB.BALL_R, true)!, up: HB.BALL_R };
}
function bounceThrow(speed: number, from: [number, number, number], to: [number, number, number]) {
  const [tx, ty, tz] = to,
    l = K.len(tx - from[0], tz - from[2]) || 1,
    ux = (tx - from[0]) / l,
    uz = (tz - from[2]) / l,
    { plan, up } = bouncePick(speed, l, from[1], ty),
    v = K.aim(from, [from[0] + ux * plan.d1, HB.BALL_R, from[2] + uz * plan.d1], plan.t1, GRAVITY),
    { path, m } = HB.fly(from, v);
  return { v, path, m, up };
}
/**
 * A pass's way for a read of its lane (`laneOf`), worked out from the throw rather than flown: at
 * each share `k` of the way, its height, the seconds it has been in the air and how it is going,
 * and the share it has come at a time in the air (`k`).
 * A line or an arc goes on at an even pace along the floor, under gravity up and down: as the
 * throw sends it (`v`, `throwVel`: the throw in play), or, with none given, from his hands to the
 * catch in its time (`air`); a bounce pass (`bounce`, its plan) down to the floor its first
 * stretch and up off it to the catch the rest (`bounceAt`).
 */
export function laneFlight(
  bounce: { plan: Bounce; up: number } | null,
  l: number,
  y0: number,
  y1: number,
  air: number,
  v?: readonly [number, number, number],
) {
  const g = GRAVITY,
    T = Math.max(TICK, air);
  if (bounce) {
    const b = bounce.plan,
      R = HB.BALL_R,
      k1 = Math.min(1, b.d1 / l),
      // (up off the floor to where it comes into his hands in the rest of its time)
      up = (bounce.up - R + 0.5 * g * b.t2 * b.t2) / Math.max(TICK, b.t2),
      at = (k: number): [number, number, number, number] => {
        if (k <= k1) {
          const t = (k * l) / Math.max(1e-6, b.vh);
          return [y0 + b.vy0 * t - 0.5 * g * t * t, t, b.vh, b.vy0 - g * t];
        }
        const t = ((k - k1) * l) / Math.max(1e-6, b.vh2);
        return [R + up * t - 0.5 * g * t * t, b.t1 + t, b.vh2, up - g * t];
      };
    // (the share of its way it has come `t` seconds after it leaves his hands: each piece of it
    // goes its way at its own speed, so the share is straight off the time)
    const tUp = (k1 * l) / Math.max(1e-6, b.vh);
    return {
      y: (k: number) => at(k)[0],
      t: (k: number) => at(k)[1],
      k: (t: number) =>
        t <= tUp ? (t * b.vh) / l : k1 + Math.max(0, ((t - b.t1) * Math.max(1e-6, b.vh2)) / l),
      v: (k: number, ux: number, uz: number): [number, number, number] => {
        const [, , h, vy] = at(k);
        return [ux * h, vy, uz * h];
      },
    };
  }
  // (its time over the way: as long as its pace along the floor takes)
  const h = v ? Math.max(1e-6, K.len(v[0], v[2])) : l / T,
    over = v ? l / h : T,
    vy0 = v ? v[1] : (y1 - y0) / T + 0.5 * g * T;
  return {
    y: (k: number) => y0 + vy0 * k * over - 0.5 * g * (k * over) * (k * over),
    t: (k: number) => k * over,
    k: (t: number) => t / over,
    v: (k: number, ux: number, uz: number): [number, number, number] => [
      ux * h,
      vy0 - g * k * over,
      uz * h,
    ],
  };
}
/**
 * The bounce pass his arm throws `l` m to come up to a man's hands at `y1` (`bouncePlan`), and
 * the height it comes in at. One that can't get up that high on its way up comes in lower, the
 * highest it can on its way up (`BOUNCE_LOWER`): the hard throw that comes up to his waist, never
 * one that tops out and hangs for a beat to drop onto his hands.
 */
export function bounceChoice(speed: number, l: number, y0: number, y1: number) {
  const plan = bouncePlan(speed, l, y0, y1);
  if (plan) return { plan, up: y1 };
  for (const y of BOUNCE_LOWER) {
    if (y >= y1) continue;
    const lower = bouncePlan(speed, l, y0, y);
    if (lower) return { plan: lower, up: y };
  }
  return null;
}
/**
 * The bounce pass he throws to a man `l` m away, to come up off the floor into his hands at `y1`
 * on its way up: the hardest throw his arm has (`speed`, `throwSpeed`) down at the floor, which is
 * the quickest there (the sooner it gets to the floor, the harder it comes up and the sooner it
 * gets up to him). Solved for, not looked for: its time to the floor is the one at which the throw
 * is as hard as his arm throws (`BOUNCE_HALVINGS`), or the quickest at all when even that is
 * within his arm. Null when none of his comes up that high that far away: a long bounce pass dies
 * at a man's knees.
 */
function bouncePlan(speed: number, l: number, y0: number, y1: number): Bounce | null {
  // (thrown down at the floor, never up over it first: down there by when it would fall there)
  let lo: number = BOUNCE_T[0],
    hi = Math.min(BOUNCE_T[1], Math.sqrt((2 * (y0 - HB.BALL_R)) / GRAVITY));
  if (!(hi > lo)) return null;
  // (too hard for his arm: the throw down that soon is faster than he throws)
  const hard = (t: number) =>
    bounceInto(TRIED, t, l, y0, y1, false) && K.len(TRIED.vh, TRIED.vy0) > speed;
  let t = lo;
  if (hard(lo)) {
    if (hard(hi)) return null;
    for (let i = 0; i < BOUNCE_HALVINGS; i++) {
      const mid = (lo + hi) / 2;
      if (hard(mid)) lo = mid;
      else hi = mid;
    }
    t = hi;
  }
  const b = bounceAt(t, l, y0, y1, false);
  return b && b.vh > 0 && b.vy0 <= 0 && b.d1 < l && K.len(b.vh, b.vy0) <= speed ? b : null;
}
/**
 * The quickest bounce pass that comes to `y1` at a man `l` m away once none comes up there on its
 * way up (`bounceThrow`): off the floor only as hard as tops it out at that height there (any
 * harder goes up past him and takes longer coming back down), thrown down at the floor no harder
 * than that takes, never harder than his arm throws. Null when even that is past his arm.
 */
export function bounceTop(speed: number, l: number, y0: number, y1: number): Bounce | null {
  const R = HB.BALL_R,
    a = y0 - R,
    // (into the floor as hard as comes up off it to y1 at the top, or a drop from his hands)
    vd = Math.max(
      Math.sqrt((2 * GRAVITY * Math.max(0, y1 - R)) / (HB.E_FLOOR * HB.E_FLOOR)),
      Math.sqrt(2 * GRAVITY * a),
    ),
    // (the time down to the floor thrown down that hard: vd = a/t + g t/2, the throw down)
    disc = vd * vd - 2 * GRAVITY * a,
    t1 = disc > 0 ? (vd - Math.sqrt(disc)) / GRAVITY : Math.sqrt((2 * a) / GRAVITY);
  if (!(t1 > 0)) return null;
  const b =
    bounceAt(t1, l, y0, y1, true) ??
    bounceAt(
      t1,
      l,
      y0,
      Math.min(y1, R + (HB.E_FLOOR * vd * HB.E_FLOOR * vd) / (2 * GRAVITY)) - 1e-6,
      true,
    );
  return b && b.vh > 0 && b.d1 < l && K.len(b.vh, b.vy0) <= speed ? b : null;
}
/** The tick of a flight it gets to a man at (tx, ty, tz): where it passes closest to him. */
function arriveOf(path: number[], tx: number, ty: number, tz: number) {
  let arrive = 1,
    best = Infinity;
  for (let i = 1; i * 3 < path.length; i++) {
    const d = K.len(path[i * 3] - tx, path[i * 3 + 2] - tz) + Math.abs(path[i * 3 + 1] - ty) * 0.5;
    if (d < best) {
      best = d;
      arrive = i;
    }
  }
  return arrive;
}
/** Ticks past its time to him a pass's read flies it (one short of him goes on that far). */
const FLOWN_PAST = 12;
/** Ticks between the points of the book's picture of a man in a lane read (`pictureThrow`). */
const PIC_EVERY = 3;
/** A team's memo of one kind (`what`, under 16) for the tick, as a plain number: the team's
 *  `nameId` and the kind, no hash to work out. */
const teamKey = (team: string, what: number) => nameId(team) * 16 + what;
/** A read for the safest way to get a pass to a man (`passWays`): the least risk of the ways
 *  read so far (to start, what a way has to be under to count at all), and the ways that count. */
/** The most a three can move a game's result (its win chance) and still leave the game's last
 *  trip played for its points (`endPoints`). */
const NO_SWING = 0.01;
/** Where a drive's finish goes up from, in front of the rim. */
const FINISH_FROM = 1.1;
/** A drive goes by the hip of a man in front of him this close ahead: the gap it leaves between
 *  their bodies, and how far up the line past him it aims. */
/** Two drive lines beaten by as much as this (s) are beaten as much: the one the other men there
 *  get to later is his (`driveLine`). */
const DRIVE_TIE = 1e-9;
const IN_FRONT = 3,
  HIP = 0.25,
  /** How wide of a man in front of him a drive can go by him (beyond their two bodies, m). */
  DRIVE_WIDTHS = [0.25, 0.55, 0.9, 1.3];
/** Where a dribble is when a defender gets a body in front of a drive: at the handler's hip on the
 *  side away from him (hoops.ts dribble anchors). */
const DRIBBLE_HIP = H.ANCHORS['dribble-top-right'].at;
/** A man's own records his decisions work on (`think`): copied for him as he decides, so all he
 *  changes in them is kept aside with the rest of his choice until every man has decided. */
const OWN_RECORDS = ['job', 'sag', 'cushion', 'lag', 'home'] as const;
/** A man of theirs playing the ball this close to the handler has him dribble in the hand away
 *  from him (`pushHow`). */
const PROTECT = 2;
/** How high a protecting dribble comes up to his hand (m, for an average man): low, at his knee
 *  to his thigh, where a reach from in front of him has to go down for it. */
const PROTECT_TOP = 0.6;
/** A man this near one who has the ball in his hands, his dribble used, crowds it with his hands up. */
const HANDS_UP = 1.6;
/** The shots short of the rim a man can go up with besides his jumper, each from as far as its
 *  loft flies (`shotsAt`). */
/** In along the baseline: this near the end line and this near the rim's line across the court,
 *  a finish goes up on the far side of the rim (m). */
const REVERSE_BASE = 1.4,
  REVERSE_ALONG = 2.5;
/** Past what rounding can move a look's worth (half points): `lookBound` reads a bound this far
 *  past the best so far as past it. */
const BOUND_EPS = 1e-9;
/** The steps of hand on a shot its chance is worked out at (`chanceUnder`), and how many. */
const HAND_STEP = 0.05,
  HAND_STEPS = 60;
/** A chest pass's speed. */
const CHEST_SPEED = 11.5;
/** How far off the way he faces a ball can come at a man and his hands still go to it (radians):
 *  one turned farther from it takes it off his body until he has turned to it. */
const CATCH_FACING = 1.2;
/** A man is square to a pass when his chest is this near its line (metres across, and up or
 *  down): his whole body behind his hands, which can hold a hard one (passHands). */
const SQUARE_XZ = 0.4,
  SQUARE_Y = 0.5;
/** How far past a pass's middle a defender's hand has to get to knock it off its way (metres):
 *  fingertips that only graze a pass short of its middle leave it going on to the man it was
 *  thrown to. College passes get there: a hand has to be onto the ball to take it off its line
 *  (play's `passHands`, the passer's read in `laneOf`). */
export const TIP_DEPTH = 0;
/** A man's weighings before he has weighed anything. */
const UNWEIGHED_CUSHION = Object.freeze({ at: -Infinity, man: -1, gap: 1 }),
  UNWEIGHED_SAG = Object.freeze({ man: -1, back: 1.8, ball: 0, at: -Infinity });
/** The most ticks ahead a ball in the air is followed to its closest to a hand (`closest`). */
const CLOSING = 8;
/** Seconds from a pass getting to him to his shot off it starting: catch-shoot starts so its
 *  hands secure the ball as it gets there (`pass`, `throwPass`: catchAt), and the shot follows
 *  the rest of it. */
const CATCH_SHOOT =
  (MOVES['catch-shoot'].ticks - (MOVES['catch-shoot'].markers!.secure as number)) * TICK;
/**
 * How each pass goes: how hard he throws a line (m/s out of his hands; a line drive or a bounce
 * pass drops under gravity on the way, so a long one goes up to come down to the man), the height
 * it leaves his hands from (m, average man), the angle an arc goes up at (degrees, which sets its
 * time: hoops-ball.ts arcTime; 0 a line; a bounce pass goes its own way, `bouncePlan`); and the
 * kinds a man picks among to get it to a teammate, the one his man's shot off it is worth
 * most with (`passPlan`). An inbound goes in whichever of these is safest.
 */
export const PASS: Record<string, { from: number; arc: number }> = {
  'chest-pass': { from: 1.3, arc: 0 },
  'no-look-pass': { from: 1.3, arc: 0 },
  'behind-back-pass': { from: 1.0, arc: 0 },
  'bounce-pass': { from: 1.3, arc: 0 },
  'dribble-pass': { from: 1.1, arc: 0 },
  'side-pass': { from: H.ANCHORS['side-pass-release'].at[1], arc: 0 },
  'overhead-pass': { from: 2.3, arc: 0 },
  'outlet-pass': { from: 2.3, arc: 0 },
  'entry-pass': { from: 2.3, arc: 0 },
  'lob-pass': { from: 2.3, arc: 0 },
  'alley-oop-throw': { from: 1.3, arc: 48 },
}; /** How near the time a pass flies to where it meets its man and the time he has to get there
 *  are solved (s), and the most secant steps it takes (`meetOf`). */
const MEET_TOL = TICK / 4,
  MEET_SOLVE = 6;
/** Metres past which a pass from the hands can go up over his head and out, the outlet. */
const OUTLET_FROM = 9;
/** Height over the higher end of a touch pass. Longer lobs carry it farther, not higher. */
const LOB_CLEARANCE = 0.36,
  LOB_CLEARANCE_PER_M = 0.055,
  LOB_CLEARANCE_MAX = 0.86;
/** A side release goes around the nearby defender. A clean lane needs no fallback read. */
const SIDE_PASS_RANGE = 1.6,
  SIDE_PASS_DISTANCE = 6,
  SIDE_PASS_GATHER_SPEED = 2.4,
  SAFE_SIDE_PASS = 0.07;
function lobAir(distance: number, rise: number) {
  const clearance = Math.min(LOB_CLEARANCE_MAX, LOB_CLEARANCE + distance * LOB_CLEARANCE_PER_M);
  const up = clearance + Math.max(0, rise);
  const down = clearance + Math.max(0, -rise);
  return Math.sqrt((2 * up) / GRAVITY) + Math.sqrt((2 * down) / GRAVITY);
}
/** A no-look pass goes wider of its man: he throws it without looking at him. */
const NO_LOOK_SPREAD = 1.5;
/** Where an alley-oop is thrown: this far out in front of the iron. */
const OOP_OUT = 0.8;

/**
 * The share of his top speed and first step a man keeps with the ball on the floor: each bounce
 * his hand is on the ball (`HAND_ON`: a quick handle's touch is short) and that arm is not swinging
 * with his stride, out of the dribble's own bounce at his top speed (`dribbleOf`); the swing of an
 * arm is `ARM_SWING` of a stride's drive.
 */
const dribbleLoad = (p: Player) =>
  1 - (ARM_SWING * handOn(p)) / (dribbleOf(p, p.top).period * TICK);
/** Seconds a hand is on a dribble each bounce, catching it and pushing it back down: from a raw
 *  handle's to a fine one's. */
const handOn = (p: Player) => 0.14 - (0.07 * K.clamp(p.skill.handle, 0, 100)) / 100;
const ARM_SWING = 0.3;
/**
 * Seconds a ball thrown this hard takes over this far, rising `dy` metres, on the flat side of its
 * arc: its speed out of the hand split between along and up so it comes down where it is thrown.
 * Past the farthest he can throw it at that speed, it goes at 45 degrees.
 */
/** Whether this device has played its warm-up (`warmUp`), and how long it plays: past the tip,
 *  the first looks of the man with the ball and a pass or two (about five seconds). */
let warmed = false;
const WARM_TICKS = 300;
/** How far past his arm a hand still contests a shot (hoops-move.ts contestOf: none from 0.9 m). */
const CONTEST_REACH = 0.9;
/** No pass gets there quicker than the push of the throw takes, however short. */
const SHORTEST_PASS = 0.18;
/** The ticks along a flight's path (from its start) where the ball comes off something a man
 *  can't read it off ahead: its fall turns back up off the iron or the glass, or it is knocked
 *  sideways off the glass. Off the flat floor it comes up as he reads it coming down, so a ball
 *  bouncing along the floor is read all the way. Worked out once a path. */
const hopMemo = new WeakMap<number[], number[]>();
function bouncesOf(path: number[]) {
  let hops = hopMemo.get(path);
  if (hops) return hops;
  hops = [];
  for (let i = 1; (i + 1) * 3 < path.length; i++) {
    const dy0 = path[i * 3 + 1] - path[i * 3 - 2],
      dy1 = path[i * 3 + 4] - path[i * 3 + 1],
      dx0 = path[i * 3] - path[i * 3 - 3],
      dx1 = path[i * 3 + 3] - path[i * 3];
    if (((dy0 < 0 && dy1 > 0) || dx0 * dx1 < 0) && path[i * 3 + 1] > BALL_RADIUS * 1.5)
      hops.push(i);
  }
  hopMemo.set(path, hops);
  return hops;
}
/**
 * How a shot comes out, as chances of none to four points, and last the chance it misses and his
 * team gets the board back (the trip goes on, `tripPoints`): in as often as its chance. No shot
 * is priced for a foul on it (`shotWorth`), so none comes out at the line.
 */
function shotOdds(chance: number, points: number, orb: number): number[] {
  const o = [0, 0, 0, 0, 0, 0];
  o[points] += chance;
  o[0] += (1 - chance) * (1 - orb);
  o[5] += (1 - chance) * orb;
  return o;
}
/** A look that scores nothing and ends the trip. */
const NO_POINTS: readonly number[] = [1, 0, 0, 0, 0, 0];
/** How a drive gets to the rim (`attackOn`): the chance he gets there, and the finish he goes up
 *  with there (half points) and how it comes out (`shotOdds`). */
type Drive = { through: number; fin: number; odds: readonly number[] };
/** No drive: he can't put the ball down. */
const NO_DRIVE: Drive = { through: 0, fin: NO_PLAY, odds: NO_POINTS };
/** The man with the ball's own look as he reads it (`ownLook`): his shot (`q`, its `odds`) and
 *  taking his man off the dribble (`drv`, its `drive`). */
type OwnLook = { q: number; odds: readonly number[]; drv: number; drive: Drive };
/** The look a man gives his team next as he reads it (`tripRead`), how it comes out (`odds`)
 *  and his drive in it (off the dribble, or off the catch of the pass to him). */
type TripRead = { look: number; odds: readonly number[]; drive: number };
/**
 * How hard a man throws a pass of this kind (m/s out of his hands): his push on the ball over the
 * length his hands travel through the throw (from the move's first hold of the ball to where it
 * leaves them: a chest push short, an overhead throw from behind his head longer), v = √(2·a·d),
 * his push `a` his strength (`power`) over an average man's, whose two-handed chest push sends it
 * `CHEST_SPEED`, and one arm's half of that (`armsOn`).
 */
function throwSpeed(p: Player, move: string) {
  return (
    CHEST_SPEED *
    Math.sqrt(
      ((p.power / AVERAGE_POWER) * armsOn(move) * handTravel(move)) / handTravel('chest-pass'),
    )
  );
}
/** How hard a line pass `l` m long is thrown (m/s): with touch over a short way, harder the
 *  farther it goes (`PASS_SOFT` out of the hand plus `PASS_PER_M` a meter), never harder than his
 *  arm throws it (`throwSpeed`). The read of a pass and the throw itself both go at this
 *  (`airOf`). */
function passSpeed(p: Player, move: string, l: number) {
  return Math.min(throwSpeed(p, move), PASS_SOFT + PASS_PER_M * l);
}
const PASS_SOFT = 6, // @play: a short pass thrown with touch
  PASS_PER_M = 0.6; // @play: harder each meter longer, full arm by a long skip
/** The share of a two-handed push a throw has behind it: let go from one hand (its release
 *  anchor's), one arm's push, half of both. */
function armsOn(move: string) {
  const keys = MOVES[move]?.ball;
  if (!keys?.length) return 1;
  return H.ANCHORS[keys[keys.length - 1][1] as keyof typeof H.ANCHORS].hand === 'both' ? 1 : 0.5;
}
/** How far an average man's hands carry the ball through a throw (m): its stroke, the last ball
 *  key before it leaves the hands to the one it leaves them at (the move's own anchors); a
 *  baseball outlet's from cocked behind his ear. */
const travels = new Map<string, number>();
function handTravel(move: string) {
  let d = travels.get(move);
  if (d !== undefined) return d;
  const keys = MOVES[move]?.ball ?? MOVES['chest-pass'].ball!,
    a = H.ANCHORS[keys[Math.max(0, keys.length - 2)][1] as keyof typeof H.ANCHORS].at,
    b = H.ANCHORS[keys[keys.length - 1][1] as keyof typeof H.ANCHORS].at;
  d = Math.max(0.05, dist3(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  travels.set(move, d);
  return d;
}
/** An average man's strength (body.ts power at the middle of the rating). */
const AVERAGE_POWER = 0.55 + 50 * 0.0045;
/** Whether his arm gets a line throw of this kind there: thrown as hard as he throws it
 *  (`throwSpeed`), at any angle a line goes out at (`flownThrow`). Past that, a pass would
 *  need a throw no arm has: it falls short of the man. */
function armReaches(by: Player, move: string, l: number, dy: number) {
  const speed = throwSpeed(by, move);
  return flownThrow(speed, l, dy).speed <= speed * ARM_SLACK;
}
/** How near his arm's speed a throw has to be to count as one his arm has (a share over it). */
const ARM_SLACK = 1.01;
/** The steepest a line pass goes up out of the hand and the steepest it goes down (degrees):
 *  lofted higher it is a lob, never a line. */
const LINE_HIGH = 25, // @measure: the highest a chest, overhead or outlet pass goes up out of the hand
  LINE_LOW = -45;
/**
 * A line thrown `l` m along and `dy` m up as hard as an arm throwing `speed` throws it, given (on
 * its arc, `throwVel`): the quickest throw at that speed that gets there, the time t its
 * velocity (l/t, dy/t + gt/2) is that fast at, the smaller root of
 * (g²/4)·t⁴ + (g·dy − speed²)·t² + l² + dy² = 0, and his arm's speed; when no line of his gets
 * there (`speed` Infinity: a pass his arm doesn't have), the seconds the one of his that comes
 * nearest takes, the one that is highest there, which is the throw he makes for it and that falls
 * short.
 */
export function flownThrow(speed: number, l: number, dy: number) {
  const g = GRAVITY,
    s2 = speed * speed,
    b = s2 - g * dy,
    disc = b * b - g * g * (l * l + dy * dy),
    lo = (LINE_LOW * Math.PI) / 180,
    hi = (LINE_HIGH * Math.PI) / 180;
  if (disc >= 0 && b > 0) {
    const t = Math.sqrt((2 * (b - Math.sqrt(disc))) / (g * g)),
      up = DM.atan2(dy / t + 0.5 * g * t, l / t);
    if (up <= hi)
      return up >= lo
        ? { t: Math.max(TICK, t), speed }
        : // (steeper down than a line goes: the steepest line, over the top of it)
          { t: Math.max(TICK, l / (speed * DM.cos(lo))), speed };
  }
  // (the highest at `l` of his lines: thrown at atan(speed²/(g·l)), no higher than a line goes)
  const best = K.clamp(DM.atan2(s2, g * Math.max(l, 1e-6)), lo, hi);
  return { t: Math.max(TICK, l / (speed * DM.cos(best))), speed: Infinity };
}
/**
 * How a throw of this kind leaves his hands at `from` for `to`, `seconds` away: a lob or an
 * alley-oop lofted in the time its read gives it (`airOf`), or a line thrown to
 * get there in its time, never harder than his arm throws it (a man who throws past his reach, a
 * person may, comes up short of his man). The throw in play and the passer's read of it are this
 * one throw (`throwPass`, `laneOf` through `laneFlight`, `glassStops`).
 */
/** A pass thrown on a line, its time in the air set by the throw (`throwVel`). */
const lineThrow = (move: string) =>
  move !== 'bounce-pass' && move !== 'lob-pass' && move !== 'alley-oop-throw' && !PASS[move]?.arc;
export function throwVel(
  p: Player,
  move: string,
  from: [number, number, number],
  to: [number, number, number],
  seconds: number,
): [number, number, number] {
  const way = PASS[move] ?? PASS['chest-pass'];
  // (an arc in the time its read gives it: `airOf`, with its lob ceiling or oop angle)
  if (move === 'lob-pass' || move === 'alley-oop-throw' || way.arc)
    return K.aim(from, to, seconds, GRAVITY);
  const vel = K.aim(from, to, seconds, GRAVITY),
    top = throwSpeed(p, move),
    hard = DM.hypot(...vel);
  return hard > top ? [(vel[0] * top) / hard, (vel[1] * top) / hard, (vel[2] * top) / hard] : vel;
}
const PASS_KINDS = [
  'chest-pass',
  'bounce-pass',
  'dribble-pass',
  'side-pass',
  'overhead-pass',
  'lob-pass',
  'no-look-pass',
  'behind-back-pass',
];
/** The textbook throws to a man (`textbookThrows`), the one he makes first: long, the outlet;
 *  to a man posting up his defender fronts, the lob over him; to a man posting up or cutting, a
 *  bounce pass; otherwise a chest pass. */
const OUTLET_THROWS = ['outlet-pass', 'chest-pass'],
  FRONTED_THROWS = ['lob-pass', 'bounce-pass', 'chest-pass'],
  INSIDE_THROWS = ['bounce-pass', 'chest-pass', 'lob-pass'],
  CHEST_THROWS = ['chest-pass', 'bounce-pass', 'lob-pass'],
  INBOUND_THROWS = ['chest-pass', 'bounce-pass'],
  /** (too far for a touch pass: no lob to fall back on) */
  FAR_INSIDE = INSIDE_THROWS.filter((k) => k !== 'lob-pass'),
  FAR_CHEST = CHEST_THROWS.filter((k) => k !== 'lob-pass');
/** The throws that show nothing coming (he never looks at the man): the defense and the man it
 *  goes to see it out of the hand a reaction later than any other. */
const BLIND = new Set(['no-look-pass', 'behind-back-pass']);
/** The throw that goes round his back: to a man beside or behind him, with no turn to him. */
const UNTURNED = new Set(['behind-back-pass']);
/** The push pass off the bounce: only on the dribble, only to a man in front of him (`PASS_ARC`):
 *  his hand pushes it on the way he is facing, with no turn. */
const PUSHED = new Set(['dribble-pass']);
/** The side a throw round his back goes to: the side of him the man is on (1 his right). */
const sideTo = (by: Player, to: { x: number; z: number }): 1 | -1 =>
  K.toLocal(to.x - by.x, to.z - by.z, by.facing)[1] >= 0 ? 1 : -1;
/** Every throw of the ball to a man. */
const THROWS = new Set([...PASS_KINDS, 'outlet-pass', 'entry-pass', 'alley-oop-throw']);
/** The longest a throw-in's windup takes to let it go (ticks): the inbounder's count leaves him
 *  that long for whichever throw he makes, the ball in his hands at his chest (its gather done,
 *  hoops.ts GATHER). */
const THROW_IN_RELEASE =
  Math.max(
    ...[...PASS_KINDS, 'outlet-pass'].map((k) => (MOVES[k]?.markers?.release as number) ?? 0),
  ) - H.GATHER;
/** Where the ball has to be to throw it down: all of it over the iron, and no farther from the
 *  middle of the ring than his hand can push it in from. */
const DUNK_OVER = BALL_RADIUS;
export const DUNK_IN = HB.RIM_R + 0.15;
/** How far off the rim a dunk's own run can leave him and his gather still take him in to it
 *  (`dunkPull`), metres: a man who can get up over the iron throws it down from a step or two
 *  out, as in any basketball game. */
const DUNK_PULL = 1.8;
/** The dunks. */
const DUNKS: ReadonlySet<string> = new Set(['dunk-one-hand', 'dunk-two-hand']);
/** The moves a man takes a ball with, in the order he means them, each where its hands come to
 *  the ball (`boardSpot`): a loose ball; a board; a board close in for the team that shot it. */
/** Whether a ball at height `y` (`y1`, `y2` the ticks before) is on the floor: resting or rolling
 *  on it, or come down onto it and back up since the tick before, low. */
const onFloorAt = (y: number, y1: number, y2: number) =>
  y <= BALL_RADIUS + FLOOR_TOUCH || (y <= BOUNCE_LOW && y1 < y2 && y > y1);
/** Whether a ball on the floor at (x, z) is out: any of it on or over a line. */
/** How far past where a man's feet stop inside the lines (`inside`) a point is: none inside. */
const pastLine = (p: Player, x: number, z: number) =>
  Math.max(
    0,
    Math.abs(x) - (BASE - p.radius - LINE_GAP),
    Math.abs(z) - (SIDE - p.radius - LINE_GAP),
  );
const outAt = (x: number, z: number) =>
  Math.abs(x) + BALL_RADIUS > BASE || Math.abs(z) + BALL_RADIUS > SIDE;
/** How far out from the rim a miss comes down, as a share of how far out it was shot from: a
 *  long shot, a long rebound (`missSpot`). */
export const REBOUND_LONG = 0.4; // @rule: long shot, long rebound
/** The nearest a miss comes down to the rim: just off the ring, outside the cylinder (m). */
export const REBOUND_NEAR = 1.2; // @scale: a stride off the rim
/** The time from a miss coming off the iron to coming down to hands (s). */
export const DROP_TIME = 0.6; // @scale: up off the iron and down to the hands
/** Where a miss from (`fx`, `fz`) comes down, by the book: off the far side of the rim from the
 *  shooter (the weak side: across the floor's middle from him, out toward the floor), as far out
 *  as `REBOUND_LONG` of the shot's length, never nearer than `REBOUND_NEAR`. */
export function missSpot(fx: number, fz: number, rx: number, rz: number): [number, number] {
  const ox = fx - rx,
    oz = fz - rz,
    d = K.len(ox, oz),
    far = Math.max(REBOUND_NEAR, REBOUND_LONG * d),
    // (his way out from the rim, mirrored across the floor's long axis: straight on, straight
    // back out)
    ux = d > 1e-6 ? ox / d : -Math.sign(rx) || 1,
    uz = d > 1e-6 ? -oz / d : 0;
  return [rx + ux * far, rz + uz * far];
}
/** How much more a defender's pull on the board counts than a shooter's teammate's at the same
 *  spot (`boardShare`): he has his body on him, inside. Set so a set floor's misses read about
 *  the 28% of them the offense gets back in college. */
const BOX_EDGE = 1.5; // @measure: about 28% offensive rebounds off a set floor
/** The other team's next trip, in half points (`handOver`): a flat point, what college teams
 *  score a trip. */
const TRIP_WORTH = 0.5; // @measure: about a point a trip in college
/** How long a trip takes in college, either team's (s: `winChance`). */
const TRIP_SECONDS = 17.6; // @measure: about 68 trips a team over 40 minutes
/** How much one trip swings the margin (points², `winChance`): the spread of what a trip scores
 *  (none, two, three, the free throws). */
const TRIP_SWING = 1.4; // @measure: a college trip's points, about 1 on average, spread about 1.2
/** What a ball taken in play costs the team that loses it, in half points (`runOut`): the
 *  other team's run-out the other way, a point and a half in all. */
const TO_COST = 0.75; // @rule: the maintainer's shoot/pass/drive values (Nov 25): a turnover costs 1.5 points
/** Holding the ball is worth a college trip, a flat point (`TRIP_WORTH`), while this many seconds
 *  or more are left to shoot in; from there down to nothing at the horn (`goingOnNow`). */
const HOLD_FROM = 10; // @rule: the maintainer's shoot/pass/drive values (Nov 25)
/** A drive's rated read (`getByChance`): the share of drives that get by the man on the ball
 *  when the two are rated the same, and how many points of edge in the driver's handle and
 *  speed over the man's perimeter defense and speed make a step of its odds. */
const GET_BY = 0.35, // @rule: the maintainer's shoot/pass/drive values (Nov 25): rated get-by
  GET_BY_SPREAD = 12; // @rule: ten points of edge about doubles the odds
/** What another of theirs in a driver's lane leaves of his get-by (`getByChance`). */
const LANE_BODY = 0.5; // @rule: the maintainer's shoot/pass/drive values (Nov 25): a body in the lane
/** The share of drives that lose the ball on the way at an average handle (`attackValue`). */
const DRIVE_LOSS = 0.05; // @rule: the maintainer's shoot/pass/drive values (Nov 25)
/** The IQ below which a driver reads no kick-out when the help comes, and the IQ at which he
 *  reads every one (`attackValue`). */
const KICK_FROM = 40, // @rule: the maintainer's shoot/pass/drive values (Nov 25): kick-out by IQ
  RATED_IQ = 80; // @rule
/** How far from where a miss comes down a man's pull on the board halves (metres,
 *  `boardShare`): about a stride and a reach. */
const BOARD_NEAR = 1.5; // @scale: a rebounder's step and reach to a carom
/** A man's reach for a loose ball this tick (`looseReach`). */
type Reach = {
  s: State;
  tick: number;
  hands: number;
  secure: number;
  secures: number[];
  ys: Float64Array;
  tols: Float64Array;
};
/** Where a man is carried to (`carried`). */
const CARRIED = new Float64Array(2);
/** How far on a man's carry is kept tick by tick (`carried`), and what it is kept for. */
const CARRY_TICKS = 512,
  CARRY_SIG = 22;
/** 1 when a man's carry signature's field `k` differs from `v` (written over with it), else 0;
 *  NaN, a field not there, the same as NaN. */
function sigOff(g: Float64Array, k: number, v: number) {
  if (g[k] === v || (g[k] !== g[k] && v !== v)) return 0;
  g[k] = v;
  return 1;
}
const LOOSE_MOVES = ['catch', 'gather-ball', 'scoop-loose-ball'],
  BOARD_MOVES = [
    'rebound-jump',
    'rebound-rise',
    'rebound-secure',
    'rebound-tip',
    'scoop-loose-ball',
  ],
  PUTBACK_MOVES = [
    'putback',
    'tip-in',
    'rebound-jump',
    'rebound-rise',
    'rebound-secure',
    'scoop-loose-ball',
  ];
/** A rebound with a man of theirs this near where it comes down (m, a stride and a reach) is a
 *  fight for it: he leaps for it on the way up (`rebound-rise`) rather than letting it come
 *  down to his chest (`boardSpot`). Alone he may wait for it. */
const BOARD_FIGHT = 2;
/** A pivot and each step after a gather: a stride lengthens with speed. */
const PIVOT = 0.5,
  STRIDE = 0.55,
  STRIDE_PER = 0.17;
interface Gather {
  path: number;
  x: number;
  z: number;
  v: number;
  pivot: [number, number] | null;
}
const gatherOf = (p: Player): Gather => ({ path: 0, x: p.x, z: p.z, v: K.speedOf(p), pivot: null });
const LANE_TICKS = H.LANE_SECONDS * TICK_HZ;
/**
 * The referee: contact is a foul by what it did to the man it hit, a clear foul's worth (hoops-
 * odds.ts whistle) being a knock that costs him this much of his balance (more than he can take on
 * his feet: knocked off his line); a bump he takes on his feet and goes on through is play on. On
 * a shooter, a defender coming into him this fast (m/s) is a clear foul's worth. A defender is in guarding position facing the man within
 * this angle, and not moving into him faster than this.
 */
export const CLEAR_LOSS = 0.25,
  SHOOTER_CLEAR = 1.3,
  GUARD_ANGLE = 0.9,
  GUARD_DRIFT = 0.4;
/**
 * The officials: a crew of three, each running (m/s) to his place by the ball: the lead off the
 * end line the ball goes at, working the lane on the ball's side; the trail behind the ball on
 * one sideline; the center at the far free-throw line extended on the other. Each stands this
 * far off the court. The officials are perfect: contact at or past a clear foul is called, and
 * the nearest signals it (`called`).
 */
const REF_SPEED = 6,
  REF_OFF = 0.5,
  REF_FT = 5.8,
  REF_BACK = 3,
  REF_LANE = 3.5,
  /** An official's body (m), how fast he turns his eyes to the ball (rad/s), and how fast he has
   *  to be going to be running rather than standing (m/s). */
  REF_RADIUS = 0.25,
  REF_TURN = 6,
  REF_STILL = 0.3;
/** The turnovers an official points the way of (`signal`): the violations (the ball out has its
 *  own event, turnover or not). A live ball lost has no whistle, and an offensive foul or a held
 *  ball has its own signal. */
const POINTED = new Set([
  'travel',
  'shot-clock',
  'five-seconds',
  'backcourt',
  'three-seconds',
  'closely-guarded',
  'double-dribble',
  'free-throw',
  'violation',
]);
/** A man going this fast (m/s) catches a pass on his way, where it leads him (`catchShot`). */
const MOVING = 0.5;
/** A hard change of way by the man with the ball (radians): a cut this sharp or sharper, or
 *  starting off, has the man on him roll to stay in front (`stayInFront`). */
const HARD_CUT = Math.PI / 3; // @rule: the maintainer's stay-in-front matchup (Nov 26): a hard cut
const CREW_ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];
/** A flagrant foul is contact this many clear fouls' worth (hurt, `referee`) with no play on the
 *  ball; twice it puts him out of the game. */
const FLAGRANT = 4;
/** The contact (in clear fouls' worth) the officials let go before they call it: a playoff
 *  whistle, a bit more physical than the rule's line of one clear foul. */
const CALL_LINE = 1.6; // @measure: a physical college game, most contact played through
/** Flagrant 1 fouls that disqualify a man. */
const FLAGRANT_OUT = 3;
/** An average man's strength (body.ts physique power at a 50 rating): a stronger man's hands
 *  keep a ball that much harder. */
const MID_POWER = 0.55 + 50 * 0.0045;
/** The official hands the shooter the ball once every man is this close to his place (m) and
 *  this nearly still (m/s). */
const FT_SET = 0.6,
  FT_WAIT = 5 * TICK_HZ;
/** A free throw's ten seconds, from when the ball is his at the line. */
const FT_TEN = 10 * TICK_HZ;
/** A screen that takes this much of a defender's balance stops him in his tracks. */
/** On a shooter (a man in the air is owed his space, so it is the defender's own speed into him
 *  that counts, `SHOOTER_CLEAR`): the arm's width a hand can find. */
const ARM_WIDTH = 0.05;
/** How far past the lines the floor runs before the stands. */
const APRON = 2;
/** Each basket's padded base: from this far behind its baseline to this far, and this far to
 *  either side of the middle of the court. */
const PAD_IN = 0.8,
  PAD_OUT = 3.2,
  PAD_HALF = 1.1;
const dist3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

/** The pass read's runs worked out once a throw (`laneOf`, body.ts newStopPlan), reused throw to
 *  throw: nothing made a read. */
const PLANS: Float64Array[] = [];

/** A standing jump's takeoff, one record filled in place for each read of one (`goUpAt`). */
const STANDING = { takeoff: 0 };
export class HoopsLive
  extends K.Live<State, H.HoopsFrame, H.HoopsEvent, H.StretchResult>
  implements H.HoopsLiveEngine
{
  protected readonly buttons = BUTTONS;
  /** (run.ts Live.tickOnly: each a read's own for its tick, holding its functions) */
  protected override readonly tickOnly = [
    'laneSeen',
    'passLane',
    'catchNow',
    // (the bodies each man steers round, with the ticks and what-ifs they were put together for)
    'dodgeBodies',
    'dodgeN',
    'dodgeTick',
    'dodgeTrial',
    'dodgeMade',
  ];

  /** The state, for the AI (hoops-ai.ts). */
  get st() {
    return this.s;
  }

  start(setup: H.StretchSetup) {
    this.fresh();
    // the first stretch this device plays: every read runs once on a throwaway copy of it first,
    // so the code is compiled before the tip, never on a tick of the game (`warmUp`)
    if (!warmed) {
      warmed = true;
      warmUp(setup);
    }
    // the reads the stretch's start makes (who takes it out, who guards whom) are this engine's,
    // on a tick of their own: never the bodies or kept legs of whichever engine played last
    B.DODGE.of = this.dodgeOf;
    B.DODGE.version = this.dodgeVersion;
    B.DODGE.byThrow = this.byThrow;
    B.SHARED.tick++;
    const s: State = {
      tick: setup.tick,
      n: 0,
      luck: K.luck(setup.seed),
      pads: [],
      u: {
        home: setup.home,
        away: setup.away,
        ball: setup.ball,
        restart: setup.restart,
        at: { ...setup.at },
        calls: structuredClone(setup.calls),
        arrow: setup.arrow ?? '',
        timeouts: setup.timeouts ? { ...setup.timeouts } : undefined,
        backcourt: setup.backcourt ?? 0,
        bench: setup.bench,
        played: setup.played,
        fouls: setup.fouls,
        flagrants: setup.flagrants,
        jumpers: setup.jumpers,
        tick: setup.tick,
      },
      phase: setup.restart === 'free-throw' ? 'free-throw' : 'set',
      period: setup.period,
      clock: K.ticksOf(setup.clock),
      shotClock: K.ticksOf(setup.shotClock),
      clockRuns: setup.clockRuns,
      shotClockRuns: false,
      possession: setup.ball,
      from: setup.restart === 'after-make' ? 'make' : 'dead',
      attack: { ...setup.attack },
      score: { ...setup.score },
      teamFouls: { ...setup.teamFouls },
      players: [],
      ball: K.ball(0, 1, 0, 'dead'),
      inbounder: -1,
      receiver: -1,
      catchAt: -1,
      inboundAt: -1,
      runTo: null,
      touch: -1,
      outTouch: -1,
      forced: {},
      overAt: -1,
      frontTouch: '',
      guarded: 0,
      guardBy: -1,
      startedAt: -1,
      tapOnly: setup.restart !== 'tip' && (setup.clock <= TAP_ONLY || setup.shotClock <= TAP_ONLY),
      boarder: -1,
      passer: -1,
      passTick: -1,
      passBlind: false,
      passShown: -1,
      pushes: 0,
      passes: 0,
      drive: -1,
      driveSide: 1,
      helping: {},
      tie: null,
      eye: K.luck(setup.game + ':eye').a,
      helpAt: -1,
      shot: null,
      action: null,
      contacts: createContacts(),
      bufferedActions: {},
      poke: null,
      plan: null,
      loosed: -1,
      sight: [],
      arrowed: false,
      ftMade: false,
      countOn: false,
      gotBy: -1,
      beat: { by: [], last: [] },
      screens: [],
      poss: AI.possession(setup.ball, '', setup.tick, false),
      teamDefense: createDefensePlan(),
      lastSet: {},
      judged: {},
      // (placed at their spots for the restart below)
      refs: [],
      crash: false,
      guarding: new Array(32).fill(-9),
      fouled: '',
      ft: null,
      end: -1,
      next: null,
      credits: [],
      teamCredits: [],
      startClock: K.ticksOf(setup.clock),
      idleHelp: [...(setup.idleHelp ?? [])],
      meter: null,
      pend: null,
      finish: null,
      giveGo: null,
      double: null,
      handMiss: {},
      dead: -1,
      off: -1,
      called: {},
      inPlay: null,
      timeout: '',
      gained: '',
      sizeUp: -999,
      made: null,
      lead: null,
      oop: false,
      catchMove: 'catch',
      tip: null,
      dunkPull: null,
      tipped: '',
      jumpTap: false,
      hits: [],
    };
    this.s = s;
    const shooterId = setup.restart === 'free-throw' ? setup.freeThrows?.shooter : undefined,
      shooterSpot = setup.lineups[setup.ball]?.find((l) => l.player.id === shooterId)?.spot ?? -1;
    for (const [side, team] of [
      [0, setup.home],
      [1, setup.away],
    ] as const) {
      for (const l of [...setup.lineups[team]].sort((a, b) => a.spot - b.spot)) {
        const slot = s.players.length,
          // a quick restart carries every player's body and move across exactly as it was
          body =
            setup.from?.bodies[slot] ??
            K.mover(
              l.player.id,
              slot,
              l.number,
              B.physique(bodyInputs(l.player), FLOOR),
              ...this.startSpot(team, l.spot, l.player.id === shooterId, shooterSpot),
              s.attack[team] === 1 ? 0 : K.PI,
              'idle',
              setup.tick,
            );
        const p = this.newPlayer(s.u, team, side, l, slot, body);
        s.players.push(p);
      }
    }
    // at the tip the man who gets his hand highest stands in the circle (`tipper`)
    if (setup.restart === 'tip' && !setup.from)
      for (const side of [setup.home, setup.away]) {
        const up = this.tipper(side),
          five = this.team(side).find((p) => p.spot === 5);
        if (five && five !== up) [up.x, up.z, five.x, five.z] = [five.x, five.z, up.x, up.z];
      }
    // man to man: each defender takes the man at his own spot
    for (const p of s.players) {
      // the matchups a person set, else spot on spot
      const takes = setup.calls[p.team]?.matchups?.[p.spot] ?? p.spot;
      p.mark = s.players.findIndex((o) => o.team !== p.team && o.spot === takes);
    }
    const team = this.team(setup.ball);
    if (setup.restart === 'free-throw' && setup.freeThrows) {
      const shooter = team.find((p) => p.id === setup.freeThrows!.shooter) ?? team[0];
      s.ft = {
        shooter: shooter.slot,
        left: setup.freeThrows.count,
        oneAndOne: setup.freeThrows.oneAndOne,
        next: setup.tick + (setup.from ? 150 : 40),
        routine: -1,
        lane: false,
        waited: 0,
        handed: [],
        toss: -1,
        admin: { fetch: false, feedAt: -1 },
        then: setup.freeThrows.then ?? null,
        owed: setup.freeThrows.owed ?? '',
      };
      s.inbounder = -1;
      this.touched(shooter.slot);
    } else if (setup.restart === 'tip') {
      // the opening tip: the ball goes up from the referee's hands between the two centers
      s.inbounder = -1;
      s.receiver = -1;
      s.possession = '';
      s.ball = K.ball(0, 1.5, 0, 'dead');
      s.tip = { toss: setup.tick + 90, apex: -1, jumped: {}, won: -1 };
    } else {
      // the ball where the rules have it: after a make where it came through the net, coming
      // down to the floor; otherwise in the official's hands at the spot. The man who takes it
      // out is the one of the team who gets to it first (`inboundTick`: he picks it up or is
      // handed it), and the point guard is the man it goes to unless he is that man
      const front = setup.at.x < BASE,
        [ix, iz] = this.inboundSpot(),
        lies = setup.restart === 'after-make' && setup.from ? setup.from.frame.ball : null,
        [bx, bz] = lies ? [lies.x, lies.z] : [ix, iz],
        inbounder = this.takesOut(team, bx, bz);
      s.inbounder = inbounder.slot;
      s.receiver = (
        team.find((p) => p.spot === 1 && p !== inbounder) ?? team.find((p) => p !== inbounder)!
      ).slot;
      this.touched(inbounder.slot);
      s.ball = K.ball(bx, lies ? lies.y : BALL_RADIUS, bz, 'dead');
      if (lies && lies.y > BALL_RADIUS)
        K.launch(
          s.ball,
          [bx, BALL_RADIUS, bz],
          Math.sqrt((2 * (lies.y - BALL_RADIUS)) / GRAVITY),
          setup.tick,
          GRAVITY,
          'dead',
        );
      s.ball.controller = -1;
      // late in a game (`lateGame`) the staff draws up an inbound play: under its own basket the
      // one worth most; from the side, the play whose look beats what the ball in to the point
      // and the set would come to with the clock left (`goingOn`). Any other time the ball just
      // goes in to the point guard. A person's team gets none drawn up: he calls his own, any
      // time.
      const from =
        setup.restart === 'inbound-baseline'
          ? 'baseline'
          : setup.restart === 'inbound-side'
            ? 'side'
            : null;
      // the play worth most (hoops-ai.ts inboundLook)
      if (
        front &&
        from &&
        !setup.people.includes(setup.ball) &&
        H.lateGame(s.period, K.secondsOf(s.clock))
      )
        this.pickInbound(setup.ball, from);
    }
    // a person with the ball starts with the inbounder, picking who to throw it to (or the
    // shooter), on defense with the man nearest the ball; at the tip, with his center
    for (const side of new Set(setup.people)) {
      if (side !== setup.home && side !== setup.away) continue;
      const center = this.tipper(side),
        first = s.tip ? center.slot : s.ft ? s.ft.shooter : s.inbounder;
      s.pads.push(
        K.pad(
          side,
          s.tip || side === setup.ball ? first : this.nearest(side),
          s.ft || s.tip ? -1 : s.inbounder,
        ),
      );
    }
    for (const pad of s.pads) s.players[pad.slot].controlled = true;
    // (the man with the ball as the stretch starts has had it since it did)
    s.gotBy = s.ball.controller;
    if (s.gotBy >= 0) s.players[s.gotBy].got = s.tick;
    AI.begin(this);
    // the crew is at its spots for the restart when the ball is put in
    const throwEnd = this.refFreeThrowEnd();
    const bx = throwEnd ? throwEnd * (H.COURT.w / 2 - FT_LINE) : (setup.at?.x ?? 0);
    const bz = throwEnd ? 0 : (setup.at?.z ?? 0);
    s.refs = this.crewSpots(throwEnd).map(([x, z]) => {
      return {
        x,
        z,
        vx: 0,
        vz: 0,
        facing: K.heading(bx - x, bz - z),
        move: 'ref-stand' as const,
        cursor: 0,
        since: s.tick,
        instance: 0,
        blend: null,
        dir: 0 as const,
        aim: null,
      };
    });
    if (s.ft) this.holdOfficialBall(s.refs[0], 0);
    else if (s.inbounder >= 0 && setup.restart !== 'after-make')
      this.setInboundOfficial(setup.from?.frame);
    this.begin(s, setup.from?.frame);
  }

  /** The inbound play worth most (hoops-ai.ts inboundLook), from the side or the baseline. */
  private pickInbound(team: string, from: 'side' | 'baseline') {
    let best = '',
      most = from === 'side' ? this.goingOn(team, this.clockLeft()) : -Infinity;
    for (const play of inboundsFor(from)) {
      const v = AI.inboundLook(this, team, play.id);
      if (v > most) {
        most = v;
        best = play.id;
      }
    }
    if (best) this.runInbound(team, best);
  }
  /** This game's floor, as every steer reads it (hoops-move.ts Floor): the bodies themselves. */
  get floor(): Floor {
    const s = this.s;
    const b = s.ball;
    return {
      players: s.players,
      attacking: s.possession,
      now: s.tick,
      dribble:
        b.state === 'dribble' && b.controller >= 0
          ? { x: b.x, z: b.z, vx: b.vx, vz: b.vz, by: b.controller }
          : null,
      loose:
        b.state === 'loose' && b.controller < 0 && b.y < AT_FEET
          ? { x: b.x, z: b.z, vx: b.vx, vz: b.vz }
          : null,
      front: this.frontFor(),
      boards: !!s.shot && (b.state === 'shot' || b.state === 'rim'),
      // (thrown or being thrown to him, to go up for: from the windup on he comes to it so)
      high:
        s.receiver >= 0 && s.catchMove === 'catch-high' && b.controller !== s.receiver
          ? s.receiver
          : -1,
      beat: s.beat.by,
    };
  }
  /** The man with the ball and the way his team attacks, once his team has had it in the front
   *  court and back over the half line would be his violation (`rules`): his legs keep him in
   *  front of it (hoops-move.ts inLines). */
  private frontFor() {
    const s = this.s,
      b = s.ball,
      by = b.state === 'held' ? b.holder : b.state === 'dribble' ? b.controller : -1,
      h = by >= 0 ? s.players[by] : null;
    if (!h || h.team !== s.possession || s.poss.front < 0 || s.frontTouch !== h.team) return null;
    return { by, a: s.attack[h.team] };
  }
  private control(switchBit: number) {
    const s = this.s;
    K.control(
      s.pads,
      s.players,
      s.ball.controller,
      (m) => (m as Player).team,
      (team) => this.nearest(team),
      switchBit,
    );
    // a throw-in: a person plays the man coming to catch it, as in 2K, never the inbounder (the
    // point guard, or the nearest of the rest to the ball); the inbounder throws it in to him
    // when he calls for it, or on his own read (`inboundTick`). Once it is in, control follows
    // the ball as ever
    const ib = s.phase === 'set' && s.inbounder >= 0 ? s.players[s.inbounder] : null;
    if (!ib) return;
    let moved = false;
    for (const pad of s.pads)
      if (pad.side === ib.team && pad.slot === ib.slot) {
        pad.slot = this.catcherFor(ib);
        moved = true;
      }
    if (!moved) return;
    for (const m of s.players) m.controlled = false;
    for (const pad of s.pads) if (pad.slot >= 0) s.players[pad.slot].controlled = true;
  }
  /** The man a person plays on his team's throw-in (`control`): the point guard, or with the
   *  inbounder the point guard, the nearest of the rest to the ball. */
  private catcherFor(ib: Player) {
    const b = this.s.ball,
      rest = this.team(ib.team).filter((o) => o.slot !== ib.slot),
      pg = rest.find((o) => o.spot === 1);
    if (pg) return pg.slot;
    let best = rest[0],
      far = Infinity;
    for (const o of rest) {
      const d = K.len(o.x - b.x, o.z - b.z);
      if (d < far) {
        far = d;
        best = o;
      }
    }
    return best.slot;
  }
  protected mine(side: string, slot: number) {
    return this.s.players[slot]?.team === side;
  }
  /** A team's player nearest the ball. */
  nearest(team: string) {
    const b = this.s.ball;
    let best = -1,
      far = Infinity;
    for (const p of this.team(team)) {
      const d = K.len(p.x - b.x, p.z - b.z);
      if (d < far) {
        far = d;
        best = p.slot;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------------------------
  // The court in each team's terms

  /** A team's five, built once per state (the list never changes after the tip: subs swap in place). */
  /** A man as the engine plays him: his body as it is, his skills, his trigger, his fouls and
   *  his energy, every read and weighing still to come. */
  private newPlayer(
    setup: Stretch,
    team: string,
    side: 0 | 1,
    l: {
      player: H.StretchSetup['lineups'][string][number]['player'];
      pos: H.StretchSetup['lineups'][string][number]['pos'];
      spot: H.Spot5;
      energy: number;
    },
    slot: number,
    body: K.Mover,
  ): Player {
    const skill = K.table(SKILL_KEYS, (k) => skillOf(l.player.r, k));
    const { dunk, layup, freeThrow } = resolveBasketballStyles(l.player.id, l.player.styles, l.player.r);
    return {
      ...B.freshState(),
      ...(structuredClone(body) as B.Body),
      controlled: false,
      team,
      side,
      spot: l.spot,
      pos: l.pos,
      skill,
      ovr: l.player.ovr,
      finishStyle: {
        dunk,
        layup,
        dunkRating: l.player.r[T.R.DNK],
        layupRating: l.player.r[T.R.INS],
      },
      freeThrowStyle: basketballStyleIndex('freeThrow', freeThrow),
      // his trigger: how quickly each shot's floor part goes (run.ts pace)
      pace: Object.fromEntries(
        Object.entries(O.TRIGGER).map(([move, k]) => {
          const [lo, hi] = MOVES[move].rates;
          return [move, Math.min(hi, Math.max(lo, O.triggerOf(skill[k])))];
        }),
      ),
      heard: 0,
      noise: 0,
      shownAt: 0,
      tell: 0,
      sag: { ...UNWEIGHED_SAG },
      got: -1,
      swiped: { on: -1, got: -1 },
      worked: { got: -1, shown: [], moves: 0, mind: null },
      cushion: { ...UNWEIGHED_CUSHION },
      backed: { at: -Infinity, man: -1, back: false },
      energy: l.energy,
      fouls: setup.fouls[l.player.id] ?? 0,
      flagrants: setup.flagrants?.[l.player.id] ?? 0,
      stoodOut: false,
      shoved: [0, 0],
      dribble: null,
      lastHand: 'right',
      // (each on his own beat from the start, `deal`)
      think: setup.tick + slot,
      rise: null,
      onShot: null,
      job: null,
      home: { x: 0, z: 0 },
      mark: -1,
      into: -1,
      boardWhy: '',
      catchWhy: '',
      grabbing: false,
      cutTo: null,
      dribbleFootwork: null,
      planted: null,
      helpAt: null,
      cover: -1,
      through: null,
      looked: -999,
      settled: -1,
      takeoff: B.takeoff({ ...B.freshState(), ...(body as B.Body) }),
      exit: null,
      open: null,
      laidFor: -1,
      laidGo: false,
      laidPick: 0,
      laidMargin: 0,
      laidSure: -1,
      laidLook: null,
      laidSureLook: null,
      defWhy: '',
      defAim: null,
      steered: null,
      getting: null,
      run: null,
      lag: null,
      gather: null,
      picked: false,
      pickedAt: -1,
      pickedIn: '',
      fouled: false,
      lane: 0,
    };
  }
  team(t: string): Player[] {
    const s = this.s;
    const men = s.players;
    if (this.fives?.of !== men || this.fives.size !== men.length) {
      const by: Record<string, Player[]> = {};
      for (const p of men) (by[p.team] ??= []).push(p);
      this.fives = { of: men, size: men.length, by };
    }
    return this.fives.by[t] ?? [];
  }
  private fives: { of: Player[]; size: number; by: Record<string, Player[]> } | null = null;
  other(t: string) {
    return t === this.s.u.home ? this.s.u.away : this.s.u.home;
  }
  /** A spot on the court in a team's court terms (CourtSpot), for a restart's `at`. */
  spotFor(t: string, x: number, z: number): H.CourtSpot {
    const a = this.s.attack[t];
    return {
      x: BASE - a * K.clamp(x, -BASE, BASE),
      z: a * K.clamp(z, -SIDE, SIDE),
    };
  }
  /**
   * Where a team throws in after the ball goes dead at (x, z) (court coordinates), other than
   * out of bounds (thrown in where it went out). In its front court, the designated spot (Rule
   * 7-3.2.b): inside the line from the corner (the end line at the sideline) to the elbow (the
   * free-throw line at the lane), the end line 3 ft outside the lane on that side; outside it,
   * the 28-foot mark on that sideline. In its back court, the nearest line: the end line within a
   * stride of it, otherwise the sideline.
   */
  inboundAt(
    team: string,
    x: number,
    z: number,
  ): { restart: 'inbound-side' | 'inbound-baseline'; at: H.CourtSpot } {
    if (this.inFront(team, x)) {
      const a = this.s.attack[team],
        side = a * z >= 0 ? 1 : -1,
        out = BASE - a * x,
        inside = out <= H.FT_LINE && Math.abs(z) <= SIDE - ((SIDE - H.LANE_HALF) * out) / H.FT_LINE;
      return inside
        ? { restart: 'inbound-baseline', at: { x: 0, z: side * (H.LANE_HALF + END_SPOT) } }
        : { restart: 'inbound-side', at: { x: SIDE_MARK, z: side * SIDE } };
    }
    const baseline = Math.abs(x) > BASE - 1.2;
    return {
      restart: baseline ? 'inbound-baseline' : 'inbound-side',
      at: this.spotFor(team, x, baseline ? z : (z >= 0 ? 1 : -1) * SIDE),
    };
  }
  /** A spot on the half court a team attacks, in court coordinates. */
  court(t: string, x: number, z: number): [number, number] {
    const a = this.s.attack[t];
    return [a * (BASE - x), a * z];
  }
  rim(t: string): [number, number] {
    return [this.s.attack[t] * H.HOOP_X, 0];
  }
  /** Whether a player stands in the front court of the team with the ball. */
  inFront(t: string, x: number) {
    return x * this.s.attack[t] > 0;
  }
  /** Where the inbounder stands: just outside the line nearest the restart's spot, the baseline
   *  for a baseline inbound or after a make, otherwise the sideline. */
  inboundSpot(): [number, number] {
    const u = this.s.u,
      [x, z] = this.court(u.ball, u.at.x, u.at.z);
    // directly behind the backboard, where nobody can throw it in from, a baseline throw in
    // comes from the designated spot 3 ft outside the lane on that side (after a make he may run
    // the line, and starts where the ball is)
    if (u.restart === 'inbound-baseline')
      return [
        (x >= 0 ? 1 : -1) * (BASE + 0.5),
        Math.abs(z) < HB.BOARD_HALF ? (z < 0 ? -1 : 1) * (H.LANE_HALF + END_SPOT) : z,
      ];
    if (u.restart === 'after-make') return [(x >= 0 ? 1 : -1) * (BASE + 0.5), z];
    return [x, (z >= 0 ? 1 : -1) * (SIDE + 0.5)];
  }
  /** Lining the lane for free throws, in the shooting team's court terms: the defense takes the
   *  first spaces on both sides and the third, the offense the second; the rest wait behind the
   *  arc. */
  laneSpot(shooting: string, team: string, rank: number): H.CourtSpot {
    if (team === shooting) {
      const spots = [
        { x: H.FT_SHOOTER_LINE, z: 0 },
        { x: 3.8, z: 2.25 },
        { x: 3.8, z: -2.25 },
        { x: 9, z: 3 },
        { x: 9.5, z: -2.5 },
      ];
      return spots[rank];
    }
    const spots = [
      { x: 2.85, z: 2.25 },
      { x: 2.85, z: -2.25 },
      { x: 4.75, z: 2.25 },
      { x: 8.5, z: -0.5 },
      { x: 11, z: 1 },
    ];
    return spots[rank];
  }
  /** Who jumps the tip for a team: his man tied up on a held ball before the arrow is set (while
   *  he is on the floor), else whoever gets his hand highest. */
  tipper(team: string) {
    const tied = this.team(team).find((p) => this.s.u.jumpers?.includes(p.id));
    if (tied) return tied;
    return this.team(team).reduce((a, c) =>
      B.jumpReach(c, FLOOR) > B.jumpReach(a, FLOOR) ? c : a,
    );
  }
  /** Where everyone starts without a last frame. */
  private startSpot(
    team: string,
    spot: H.Spot5,
    shooter: boolean,
    shooterSpot: number,
  ): [number, number] {
    const a = this.s.attack[team],
      u = this.s.u;
    if (u.restart === 'tip') {
      // the centers face each other in the circle, everyone else around it on his own side
      const around: Record<number, [number, number]> = {
        5: [-a * 0.55, 0],
        4: [-a * 2.2, a * 2.2],
        3: [-a * 2.2, -a * 2.2],
        2: [a * 2.4, a * 3.6],
        1: [-a * 5.5, -a * 0.6],
      };
      return around[spot];
    }
    if (u.restart === 'free-throw') {
      const rank = shooter ? 0 : this.laneRank(team, spot, shooterSpot);
      const l = this.laneSpot(u.ball, team, rank);
      return this.court(u.ball, l.x, l.z);
    }
    // a dead ball in the front court is put in once both teams are down there: the five on the
    // spots of the set they called, each defender a stride inside his man toward the rim
    if (u.at.x < BASE) {
      const set = SETS[u.calls[u.ball]?.set ?? ''] ?? SETS['four-out'],
        own = team === u.ball;
      const sp = set.start[spot],
        [mx, mz] = spot === 3 ? this.inboundSpot() : this.court(u.ball, sp.x, sp.z);
      if (own) return [mx, mz];
      const [rx, rz] = this.rim(u.ball),
        l = K.len(rx - mx, rz - mz) || 1;
      return [mx + ((rx - mx) / l) * START_CUSHION, mz + ((rz - mz) / l) * START_CUSHION];
    }
    if (team === u.ball) {
      if (spot === 5) return this.inboundSpot();
      const back: Record<number, [number, number]> = {
        1: [-a * 10.5, -a * 1.5],
        2: [-a * 5, a * 4.5],
        3: [-a * 6, -a * 4.5],
        4: [-a * 2, a * 1],
        5: [-a * 2, -a * 1],
      };
      return back[spot];
    }
    // the team that just scored is still down at the other end
    const near: Record<number, [number, number]> = {
      1: [-a * 5.5, -a * 0.5],
      2: [-a * 6.5, a * 3.5],
      3: [-a * 7, -a * 4],
      4: [-a * 10, a * 2.5],
      5: [-a * 11, -a * 1],
    };
    return near[spot];
  }
  /** A player's place on the lane for free throws: the bigs inside, guards back. */
  laneRank(team: string, spot: H.Spot5, shooterSpot = -1) {
    const order: H.Spot5[] = team === this.s.u.ball ? [4, 5, 3, 2, 1] : [5, 4, 3, 1, 2];
    if (team !== this.s.u.ball) return order.indexOf(spot);
    return order.filter((o) => o !== shooterSpot).indexOf(spot) + 1;
  }

  // -------------------------------------------------------------------------------------------
  // One tick

  protected play() {
    const s = this.s;
    const leaving = s.pads.length === 1 && s.pads[0].cmd === HAND_TO_STAFF;
    if (leaving) {
      s.pads.length = 0;
      s.bufferedActions = {};
      if (s.ft) s.ft.handed = [];
    }
    s.hits = [];
    B.DODGE.of = this.dodgeOf;
    B.DODGE.version = this.dodgeVersion;
    B.DODGE.byThrow = this.byThrow;
    // (a new tick: the legs' reads kept for the last are never read again, body.ts `SHARED`)
    B.SHARED.tick++;
    {
      this.control(H.HOOPS_BUTTON.switch);
      for (const pad of s.pads) {
        if (pad.call) P.call(this, pad.side, pad.call);
        // a timeout is a short hold, so it never goes by accident
        if (K.heldFor(pad, H.HOOPS_BUTTON.timeout, s.tick) === P.HOLD) this.timeout(pad.side);
      }
      if (s.tip) P.tip(this);

      if (s.clockRuns) s.clock = Math.max(0, s.clock - 1);
      if (s.shotClockRuns) s.shotClock = Math.max(0, s.shotClock - 1);

      this.moveAll();
    }
  }
  private moveAll() {
    const s = this.s;
    const fired = s.players.map((p) =>
      K.advance(
        p,
        MOVES,
        s.tick,
        GRAVITY,
        this.holding(p),
        (m, wx, wz) => moveLegs(m as Player, wx, wz),
        (m) => K.speedOf(m) > brakeOf(m as Player),
      ),
    );
    // (off the floor once his move's jump has him up, his legs pushing on nothing: run.ts upIn)
    for (const p of s.players) {
      const move = MOVES[p.move],
        wasUp = p.up;
      p.up = K.upIn(move, p.cursor);
      if (!p.up || !finishFlight(p.move)) continue;
      // Take off on a plant that leaves room to come down. From here to landing it is one
      // flight, regardless of which player the controller follows after the shot goes up.
      if (!wasUp) {
        const dp = s.dunkPull,
          left = dp?.by === p.slot ? Math.max(0, dp.until - s.tick + 1) / dp.n : 0;
        [p.vx, p.vz] = this.finishLaunch(
          p,
          p.x + (dp ? dp.sx * left : 0),
          p.z + (dp ? dp.sz * left : 0),
          p.vx,
          p.vz,
          this.finishHang(p, move),
        );
      }
      p.x += p.vx * TICK;
      p.z += p.vz * TICK;
    }
    // a dunk's gather taking him in to the rim, a share each tick up to its release
    const dp = s.dunkPull;
    if (dp) {
      const by = s.players[dp.by];
      if (s.tick > dp.until || !DUNKS.has(by.move)) s.dunkPull = null;
      else {
        by.x += dp.sx / dp.n;
        by.z += dp.sz / dp.n;
      }
    }
    // where the defense stood as the shooter left the floor (`legalGuard`)
    const sh = s.shot;
    if (sh && !sh.up) {
      const by = s.players[sh.by];
      if (by.y > 0.05) {
        sh.up = true;
        if (!s.ft) this.tookOff(by, sh.points);
      } else {
        // two or three is where his feet last touched the floor before it went
        if (s.ball.holder === by.slot && !s.ft) {
          sh.points = this.isThree(by) ? 3 : 2;
          this.shotFeet = [by.x, by.z];
        }
        sh.spots = [];
        for (const o of s.players) if (o.team !== by.team) sh.spots.push(o.slot, o.x, o.z);
      }
    }
    // contact first (a reach, a block's swat), then releases and transfers, then catches
    s.players.forEach((p, i) => {
      if (fired[i].includes('contact')) this.contact(p);
    });
    this.tieUp();
    s.players.forEach((p, i) => {
      for (const k of fired[i]) if (k === 'release' || k === 'transfer') this.hands(p, k);
    });
    this.heldShot();
    s.players.forEach((p, i) => {
      for (const k of fired[i]) if (k === 'secure') this.hands(p, k);
    });
    // a dribble move's hand change, cut and beat
    s.players.forEach((p, i) => {
      if (fired[i].length) P.marked(this, p, fired[i]);
    });
    for (const p of s.players) if (K.done(p, MOVES)) this.after(p);

    if (s.phase === 'free-throw') this.freeThrows();
    for (const p of s.players) if (p.lag && s.tick >= p.lag.until) p.lag = null;
    // the spring in his legs is what his run and his tiredness give him while he is on the floor;
    // in the air he is on the jump he took
    for (const p of s.players) if (p.y <= 0.05 && !p.up) p.takeoff = B.takeoff(p);
    this.deal();
    // a drive is the staff's own run to the rim: a person with the ball steers his own way
    if (s.drive >= 0 && s.ball.controller >= 0 && s.players[s.ball.controller].controlled)
      s.drive = -1;
    this.officiate();
    this.stayInFront();
    if (s.phase !== 'whistle' && s.phase !== 'over') this.think();
    else this.settle();
    // (who has the ball in his control, and since when: what he reads with it is read since then)
    if (s.ball.controller !== s.gotBy) {
      s.gotBy = s.ball.controller;
      if (s.gotBy >= 0) {
        const g = s.players[s.gotBy];
        g.got = s.tick;
        // (for the book: the move he got it in, where, how fast and how high)
        this.gotHow = {
          by: g.slot,
          move: g.move,
          at: [Math.round(g.x * 10) / 10, Math.round(g.z * 10) / 10],
          v: [Math.round(g.vx * 100) / 100, Math.round(g.vz * 100) / 100],
          y: Math.round(g.y * 100) / 100,
        };
      }
    }
    // (for the book: the man with the ball coming down with it, `landed`)
    const hb = s.ball.holder;
    if (hb >= 0 && this.upWith === hb && s.players[hb].y <= 0.05) this.landed(s.players[hb]);
    this.upWith = hb >= 0 && s.players[hb].y > 0.05 ? hb : -1;
    // (where each man's own legs have him, before the bodies he ran into move him)
    for (const p of s.players) [p.shoved[0], p.shoved[1]] = [p.x, p.z];
    advanceContacts(
      s.contacts,
      s.players,
      s.tick,
      s.phase === 'live' ? s.possession : null,
      s.ball.state === 'dribble' ? s.ball.controller : -1,
    );
    B.bump(
      s.players,
      // A drive reaction pairs the poses without pairing the roots.
      (a, b) =>
        a.partner === b.slot &&
        b.partner === a.slot &&
        a.move !== 'absorb-bump' &&
        b.move !== 'absorb-bump',
      (a, b, h) => this.hit(a as Player, b as Player, h),
    );
    // nobody leaves the arena: the apron around the floor runs this far past the lines; and
    // where his feet touch the floor is in or out of bounds until they touch it again
    for (const p of s.players) {
      p.x = K.clamp(p.x, -BASE - APRON, BASE + APRON);
      p.z = K.clamp(p.z, -SIDE - APRON, SIDE + APRON);
      // the padded base under each basket, out behind its baseline, is solid
      for (const e of [-1, 1])
        B.wall(
          p,
          e > 0 ? BASE + PAD_IN : -BASE - PAD_OUT,
          e > 0 ? BASE + PAD_OUT : -BASE - PAD_IN,
          -PAD_HALF,
          PAD_HALF,
        );
      p.shoved[0] = p.x - p.shoved[0];
      p.shoved[1] = p.z - p.shoved[1];
      if (p.y < 0.05) p.stoodOut = this.outside(p);
    }
    // contact on a shooter from his gather until he lands; a miss goes in the book once the
    // contact of his landing has been judged (the referee, at the end of the tick)
    if (s.shot && !s.ft) {
      const sh = s.players[s.shot.by];
      if (s.shot.landed) {
        if (s.tick > s.shot.down) this.book();
      } else if (!this.airborne(sh)) {
        s.shot.landed = true;
        s.shot.down = s.tick;
      } else if (s.shot.foul < 0 && (s.phase === 'live' || this.upAfterMake())) this.shooting(sh);
    }
    this.moveBall();
    this.touch();
    this.bodies();
    // a miss on the basket taken off it, or the whistle: the try is over
    if (s.shot?.open) this.onBasket();
    // (for the book: every man four times a second from the shot going up until somebody has it)
    const inAir = s.shot,
      after = inAir && !inAir.free && inAir.upAt >= 0 ? s.tick - inAir.upAt : 0;
    if (
      after > 0 &&
      after % FLIGHT_EVERY === 0 &&
      after <= FLIGHT_MOST &&
      (s.ball.state === 'shot' || s.ball.state === 'rim' || s.ball.state === 'loose')
    )
      this.note({ t: 'flight', after, men: this.boardMen(), ball: this.boardBall() });
    this.trackPass();
    const b = s.ball;
    // (the man with it, on it still: a holder over the line is his own call, `rules`, and the
    // inbounder throwing it in is out of bounds by right)
    if (b.holder >= 0) s.touch = b.holder;
    else if (b.controller >= 0) s.touch = b.controller;
    if (s.touch >= 0 && s.phase === 'live' && b.state !== 'shot' && b.state !== 'rim') {
      const t = s.players[s.touch];
      if (this.inFront(s.possession, b.x)) s.frontTouch = t.team;
    }
    if (s.phase === 'live' || s.phase === 'set') this.rules();
    // his basket in, the airborne shooter's landing is still judged
    else if (this.upAfterMake()) this.referee();
    for (const p of s.players) {
      // the dribble takes some of his legs: a fine handle keeps nearly all of them
      p.load = b.state === 'dribble' && b.controller === p.slot ? dribbleLoad(p) : 1;
      // energy drains with effort, slower with stamina (body.ts effortOf: running, the speed his
      // legs gain him, a jump), and the work of contact, the balance a body he ran into cost him
      const effort = B.effortOf(p, FLOOR);
      let contact = 0;
      for (const h of s.hits)
        if (h.a === p.slot) contact = Math.max(contact, h.lossA);
        else if (h.b === p.slot) contact = Math.max(contact, h.lossB);
      B.tire(p, effort, contact);
      B.settle(p);
    }
    // what each man shows the others this tick, for them to read a reaction after it starts
    // (`shows`)
    for (const p of s.players) {
      const sig = signalOf(p, s.ball.state === 'dribble' && s.ball.controller === p.slot);
      if (sig !== p.signal) p.shownAt = s.tick;
      p.signal = sig;
      p.tell = tellOf(p, s.tick);
    }
    this.recordSight();
    // control follows the ball on the tick it changes hands
    this.control(0);
    // a shot already in the air plays out before the stretch ends
    if (s.phase === 'whistle' && s.tick >= s.end && !this.tryUp()) this.finish();
  }

  /**
   * How a player meets a body that runs into him: low and set in a screen, a post-up or a box out;
   * set in his stance when he has stopped his feet; standing up and moving otherwise. With the ball
   * he goes into it as upright as he draws contact (hoops-odds.ts drawPad): a man who sells it
   * gives with it, and loses more of his feet to it for everyone, the officials too, to see.
   */
  leverage(p: Player): B.Leverage {
    return this.leverageAt(p, p.move, K.speedOf(p), this.s.ball.controller === p.slot);
  }
  /** `leverage` for a man in a move going `v` m/s, with the ball or not: what a forecast of a
   *  meeting reads too (`meetValue`). */
  leverageAt(p: Player, move: string, v: number, ball: boolean): B.Leverage {
    // the held stances sit low and set; otherwise his pads come up with his speed, from his
    // stance standing to upright at his top speed, and his feet are set while he could stop
    // within his own body
    if (move === 'set-screen' || move === 'post-up' || move === 'box-out')
      return { pad: 0.4, set: true, inside: false };
    if (move === 'take-charge') return { pad: 0.5, set: true, inside: false };
    const pad = 0.5 + 0.2 * K.clamp(v / p.top, 0, 1),
      set = p.team !== this.s.possession && B.stopIn(p, v, FLOOR) < p.radius;
    return { pad: ball ? O.drawPad(p, pad) : pad, set, inside: false };
  }
  /** The man fouled away from a shot takes the contact as the whistle goes: off his balance
   *  with it (body.ts STUMBLE), a stumble; otherwise his reaction to it. A man already in a
   *  move of the contact (a charge taken, a screen hit, in the air) plays that. */
  private fouledBy(on: Player, by: Player) {
    if (on.y >= 0.05 || !K.free(on, MOVES)) return;
    const move = on.balance < B.STUMBLE ? 'stumble' : 'fouled';
    K.start(on, MOVES, move, this.s.tick, { partner: by.slot, force: true });
  }
  /**
   * What a man does when a move plays out. Down on the floor (knocked down on a charge, off his
   * feet, after a dive) without the ball: he gets up, or at a dead ball stays down for a
   * teammate to help him up. Fouled on his shot: he comes down off the contact. Otherwise his
   * feet again.
   */
  private after(p: Player) {
    const s = this.s,
      dead = s.phase === 'whistle' || s.phase === 'set' || s.phase === 'free-throw';
    if (DOWN.includes(p.move) && s.ball.holder !== p.slot)
      return void K.start(p, MOVES, dead ? 'on-floor' : 'get-up', s.tick);
    if (p.fouled && p.y < 0.05) {
      p.fouled = false;
      const by = s.players.find((d) => d.move === 'shooting-foul' && d.partner === p.slot);
      return void K.start(p, MOVES, 'fouled-shooting', s.tick, { partner: by?.slot ?? -1 });
    }
    K.start(p, MOVES, K.gait(p, MOVES, GAITS.ladder, GAITS.idle), s.tick);
  }
  /** Two bodies ran into each other: the referee sees it (rules). */
  private hit(a: Player, b: Player, h: B.Hit) {
    const s = this.s;
    // A planted screen records the actual body contact once and shares it with both poses.
    if (
      s.phase === 'live' &&
      a.team !== b.team &&
      (a.move === 'set-screen' || b.move === 'set-screen')
    ) {
      const defender = a.team === s.possession ? b : a;
      const screener = defender === a ? b : a;
      const result = screenContact(s.contacts, screener, defender, h, defender === a, s.tick);
      if (result?.began) this.stamp({ t: 'screen', by: screener.slot, on: defender.slot });
    }
    if (s.phase === 'live' && s.ball.state === 'dribble') {
      const holder = s.ball.controller;
      if (holder === a.slot) driveContact(s.contacts, a, b, h, true, s.tick);
      else if (holder === b.slot) driveContact(s.contacts, b, a, h, false, s.tick);
    }
    // (the one who went into the other carried him: a man who runs into another holding his
    // ground is carried by his own run, not by the other, `shoved`)
    const l = K.len(b.x - a.x, b.z - a.z) || 1,
      nx = (b.x - a.x) / l,
      nz = (b.z - a.z) / l,
      aInto = (a.vx - h.a[0]) * nx + (a.vz - h.a[1]) * nz,
      bInto = -((b.vx - h.b[0]) * nx + (b.vz - h.b[1]) * nz);
    if (aInto > bInto) this.shoved(b, a, K.len(h.b[0], h.b[1]));
    else if (bInto > aInto) this.shoved(a, b, K.len(h.a[0], h.a[1]));
    this.s.hits.push({
      a: a.slot,
      b: b.slot,
      speed: h.speed,
      lossA: h.lossA,
      lossB: h.lossB,
      va: [a.vx - h.a[0], a.vz - h.a[1]],
      vc: [b.vx - h.b[0], b.vz - h.b[1]],
    });
  }

  /** Whether a man going (vx, vz) is carried over a line before he stops: on as he goes until he
   *  reacts, then his plant braking it out (`shoved`'s time, hoops-move.ts coastGo). A defender's
   *  push that does this puts him out, the defender's foul (`rules`); every read of a push asks
   *  this one. */
  carriedOut(p: Player, vx: number, vz: number) {
    const v = K.len(vx, vz);
    if (v < 1e-6) return this.outside(p);
    const go = v * B.reactionOf(p) + coastGo(p, v, Math.ceil(v / brakeOf(p)))[0];
    return this.outside({ ...p, x: p.x + (vx / v) * go, z: p.z + (vz / v) * go } as Player);
  }
  /** Contact from a man of the other team gave him `dv` (m/s): until he has reacted to it and his
   *  plant has taken that speed back out (`brakeOf`), wherever it carries him is the contact's
   *  doing, not his (`forced`). */
  private shoved(p: Player, by: Player, dv: number) {
    const s = this.s;
    if (by.team === p.team || dv <= 0 || s.phase !== 'live') return;
    const until = s.tick + Math.ceil(B.reactionOf(p) / TICK + dv / brakeOf(p));
    if ((s.forced[p.slot]?.until ?? -1) < until) s.forced[p.slot] = { by: by.slot, until };
  }
  /** A shot a person held on to past its release (`hands`): it goes when he lets go of shoot,
   *  or as his jump brings him down to the floor. */
  private heldShot() {
    const s = this.s,
      sh = s.shot;
    if (!sh?.held || s.ball.holder !== sh.by) return;
    const p = s.players[sh.by],
      def = MOVES[p.move],
      land = def.markers?.land ?? def.ticks;
    if (this.holding(p) && p.cursor < land - 2) return;
    sh.held = false;
    K.carry(s.ball, p, def, H.ANCHORS, AVERAGE_HEIGHT);
    this.release(p);
  }
  /** A person holding shoot keeps a held shot's cursor in its hold range. */
  private holding(p: Player) {
    // a throw waits on his turn to where he is throwing it (`PASS_ARC`)
    if (THROWS.has(p.move))
      return (
        this.s.ball.holder === p.slot &&
        p.aim !== null &&
        Math.abs(K.wrap(p.aim - p.facing)) > H.PASS_ARC
      );
    const pad = this.padOf(p);
    return !!pad && (pad.held & H.HOOPS_BUTTON.shoot) !== 0;
  }
  /** The pad steering a player, for the controls (hoops-controls.ts). */
  padFor(p: Player) {
    return this.padOf(p);
  }
  /** Whether the AI plays a person's player this tick: idle help, on defense, once the person
   *  has touched nothing for a moment. */
  idle(p: Player, pad: K.Pad) {
    const s = this.s;
    return (
      s.idleHelp.includes(pad.side) &&
      pad.idle >= P.IDLE &&
      s.phase === 'live' &&
      p.team !== s.possession &&
      s.ball.controller >= 0
    );
  }

  /**
   * A technical foul on a man (his foul and a team foul), or an administrative one on a team (a
   * timeout past the ones it has: no foul on anyone, nor toward its team fouls); two free throws
   * for the other team by its best shooter on the floor with the lane empty; then play goes on
   * where it stopped (`then`).
   */
  technical(
    team: string,
    by: Player | null,
    then: { restart: H.Restart; ball: string; at: H.CourtSpot },
  ) {
    const s = this.s,
      other = this.other(team);
    if (by) {
      this.charge1(by);
      s.teamFouls[team] = (s.teamFouls[team] ?? 0) + 1;
    }
    this.stamp({ t: 'foul', by: by?.slot ?? -1, on: -1, kind: 'technical' });
    this.awardTwo(this.bestShooter(other), then);
  }
  /** The man of a team on the floor likeliest to make a free throw: who shoots a technical's. */
  private bestShooter(team: string) {
    return this.team(team).reduce((a, o) => (O.freeThrowChance(o) > O.freeThrowChance(a) ? o : a));
  }
  /**
   * A Class B technical foul (a free throw goaltended): one free throw for the other team by its
   * best shooter, the lane empty, then play goes on where it stopped (`then`). It is no personal
   * foul and no team foul.
   */
  private classB(team: string, then: { restart: H.Restart; ball: string; at: H.CourtSpot }) {
    this.stamp({ t: 'foul', by: -1, on: -1, kind: 'technical' });
    this.awardTwo(this.bestShooter(this.other(team)), then, 1);
  }
  /**
   * A flagrant foul: contact far past a foul that was no play on the ball (a blow off the ball, a
   * grab at a man with the ball out of reach). His foul and the team's; two free throws for the
   * man fouled with the lane empty, then his team's ball out of bounds nearest the foul. Past
   * twice that (a Flagrant 2), he is gone from the game; his third Flagrant 1 disqualifies him.
   */
  private flagrant(by: Player, on: Player, ejected: boolean) {
    const s = this.s;
    if (s.next || s.phase === 'whistle' || s.phase === 'over') return;
    this.charge1(by);
    s.teamFouls[by.team] = (s.teamFouls[by.team] ?? 0) + 1;
    s.fouled = by.team;
    this.stamp({ t: 'foul', by: by.slot, on: on.slot, kind: 'flagrant' });
    if (!ejected) by.flagrants++;
    if ((ejected || by.flagrants >= FLAGRANT_OUT) && by.fouls < FOUL_OUT) {
      by.fouls = FOUL_OUT;
      this.stamp({ t: 'fouled-out', by: by.slot });
    }
    K.start(by, MOVES, 'arms-up-foul', s.tick, { force: true });
    this.fouledBy(on, by);
    this.awardTwo(on, { ball: on.team, ...this.inboundAt(on.team, on.x, on.z) });
  }
  /** A personal foul charged to a man (a technical's or a flagrant's). */
  private charge1(by: Player) {
    this.credit(by, T.PF);
    by.fouls++;
    if (by.fouls === FOUL_OUT) this.stamp({ t: 'fouled-out', by: by.slot });
  }
  /** Two free throws with the lane empty, then `then`. */
  private awardTwo(
    shooter: Player,
    then: { restart: H.Restart; ball: string; at: H.CourtSpot },
    count: 1 | 2 = 2,
  ) {
    const s = this.s;
    s.drive = -1;
    s.next = {
      restart: 'free-throw',
      ball: shooter.team,
      at: { x: FT_LINE, z: 0 },
      freeThrows: {
        shooter: shooter.id,
        count,
        oneAndOne: false,
        then: {
          restart: then.restart === 'inbound-baseline' ? 'inbound-baseline' : 'inbound-side',
          ball: then.ball,
          at: { ...then.at },
        },
      },
    };
    this.whistle(false, true);
  }
  /**
   * A double foul: two men who both moved into each other, both called. Each is charged, no free
   * throws; the team with the ball keeps it, out of bounds nearest it, and with nobody holding
   * it the arrow decides.
   */
  private doubleFoul(a: Player, c: Player) {
    const s = this.s;
    if (s.next || s.phase === 'whistle' || s.phase === 'over') return;
    for (const p of [a, c]) {
      this.charge1(p);
      s.teamFouls[p.team] = (s.teamFouls[p.team] ?? 0) + 1;
      this.stamp({ t: 'foul', by: p.slot, on: (p === a ? c : a).slot, kind: 'double' });
    }
    const b = s.ball,
      // the team in control keeps it (through a pass too); nobody's ball goes by the arrow
      control = this.controlOf(),
      team = control || this.arrow();
    if (!team) return this.jumpAgain();
    if (!control) s.arrowed = true;
    s.next = { ball: team, ...this.inboundAt(team, b.x, b.z) };
    this.whistle(false, true);
  }
  /** Whether a man is making a play on the ball: he has it, or he is going for it (a reach, a
   *  swipe at a shot, a rebound or a loose ball near him). */
  private onTheBall(p: Player, loose: boolean) {
    const b = this.s.ball;
    return (
      b.controller === p.slot ||
      REACHING.includes(p.move) ||
      SWATS.includes(p.move) ||
      p.move === 'steal-reach' ||
      (loose && this.inThePlay(p))
    );
  }
  /** Whether a team's staff (no person runs it) has a timeout to spend (whether it is worth
   *  spending now is `timeoutKept`'s). */
  canCallTime(team: string) {
    const s = this.s;
    return !s.pads.some((d) => d.side === team) && (s.u.timeouts?.[team] ?? 0) > 0;
  }
  /**
   * The staff's timeout with the ball live, as soon as its man has the ball after coming up with
   * it: when the inbound play the timeout gives (from the sideline nearest the ball, against
   * the defense as it stands, the clocks as they are: `timeoutValue`) is worth more than playing
   * on from here, the man with it reading his floor (`carryOn`), by more than the timeout is worth
   * kept for later (`timeoutKept`; the dead-ball one is `deadBallTimeout`).
   */
  private staffTimeout() {
    const s = this.s,
      b = s.ball,
      team = s.gained;
    if (!team || s.phase !== 'live') return;
    const h = b.controller >= 0 && !b.flight ? s.players[b.controller] : null;
    if (!h) return;
    s.gained = '';
    if (h.team !== team || s.pads.some((d) => d.side === team) || (s.u.timeouts?.[team] ?? 0) <= 0)
      return;
    // at any point of the game: time out when the trip from a set play, the clock stopped for
    // it, is worth more to its chance of winning than playing on from here by more than the
    // timeout is worth kept for the trips after
    const gain = this.timeoutValue(h) - this.carryOn();
    if (this.worthCalling(team, this.pointsGain(team, gain))) this.timeout(team);
  }
  /** What a timeout that makes a team's trip worth `v` half points more does to its chance of
   *  winning, `lead` up with `left` to go: those points on the trip it has. */
  private pointsGain(team: string, v: number): Effect {
    return (lead, left) =>
      this.winChance(team, lead + 2 * v, left, true) - this.winChance(team, lead, left, true);
  }
  /** Whether a timeout is worth more spent now than kept (`timeoutKept`): what it does to the
   *  team's chance of winning now (`effect`, from the score and clock as they are). */
  private worthCalling(team: string, effect: Effect) {
    const s = this.s,
      win = effect((s.score[team] ?? 0) - (s.score[this.other(team)] ?? 0), this.gameLeft());
    // (more than the forecast's own rounding, `HB.PHI_PRECISION`: a timeout that changes
    // nothing is kept)
    return win > HB.PHI_PRECISION && win > this.timeoutKept(team, effect) + HB.PHI_PRECISION;
  }
  /**
   * A staff's timeout at the dead ball that ends the stretch: after a make, with the ball coming to
   * it and the clock running on the inbound, the timeout stops the clock for the seconds the
   * inbound would have run off (its big walking to the end line and the throw to its point guard),
   * worth what those seconds are to its chance of winning; spent when that beats keeping it. Every
   * other dead ball has the clock stopped already. A timeout rests both fives alike.
   */
  private deadBallTimeout(next: State['next']): string {
    const s = this.s;
    if (!next || !clockRunsOnRestart(next.restart, s.period, K.secondsOf(s.clock))) return '';
    const team = next.ball;
    if (!this.canCallTime(team)) return '';
    const [x, z] = this.court(team, next.at.x, next.at.z),
      // (the man who takes it out, as the restart will have it: `takesOut`)
      by = this.takesOut(this.team(team), x, z),
      pg =
        this.team(team).find((p) => p.spot === 1 && p !== by) ??
        this.team(team).find((p) => p !== by);
    if (!pg) return '';
    const saved = B.timeTo(by, x, z) + this.flyOf('chest-pass', K.len(pg.x - x, pg.z - z), pg, by),
      // (the same choice at another moment saves only what the clock runs then: nothing once
      // the clock stops on a make anyway)
      effect: Effect = (lead, left) => {
        const [period, clock] = this.clockAt(left);
        return clockRunsOnRestart('after-make', period, clock)
          ? this.winChance(team, lead, left, true) -
              this.winChance(team, lead, Math.max(0, left - saved), true)
          : 0;
      };
    return this.worthCalling(team, effect) ? team : '';
  }
  /**
   * What a timeout called with `h` holding the ball gives his team: the ball thrown in from the
   * sideline nearest him (`timeout`), by the wing who throws in from the side: late in a game
   * (`lateGame`) with the play from there worth most (hoops-ai.ts inboundLook), else (and in the
   * back court) the ball in to the point and the set, the clocks as they are.
   */
  timeoutValue(h: Player) {
    const team = h.team,
      { at } = this.inboundAt(team, h.x, h.z),
      [x, z] = this.court(team, at.x, at.z),
      from: [number, number] = [x, (z >= 0 ? 1 : -1) * (SIDE + 0.5)],
      by = this.team(team).find((p) => p.spot === (at.x < BASE ? 3 : 5)) ?? h;
    let most = this.goingOn(team, this.clockLeft());
    if (at.x < BASE && H.lateGame(this.s.period, K.secondsOf(this.s.clock)))
      for (const play of inboundsFor('side'))
        most = Math.max(most, AI.inboundLook(this, team, play.id, { at: from, by }));
    return most;
  }
  /**
   * What one of a team's timeouts is worth kept for later (to its chance of winning): a timeout
   * kept is the same choice again (`effect`) on one of its later trips, and its timeouts go on the
   * last of them, so the one it gives up now is the one it would have had `have` trips from the
   * end. There it does what the same choice does then, at each margin the game may have come to
   * by then (a bell curve round the lead as wide as the trips between swing it, `winChance`'s),
   * spent only where it helps. None when it has more timeouts than trips left.
   */
  private timeoutKept(team: string, effect: Effect) {
    const s = this.s,
      have = s.u.timeouts?.[team] ?? 0;
    if (have <= 0) return 0;
    const left = this.gameLeft(),
      cycle = 2 * TRIP_SECONDS,
      later = Math.floor(left / cycle) - 1,
      j = later - have + 1;
    if (j < 1) return 0;
    const lead = (s.score[team] ?? 0) - (s.score[this.other(team)] ?? 0),
      then = left - j * cycle,
      sd = Math.sqrt(TRIP_SWING * 2 * j),
      // (the margins within four spreads of the lead, each by its share of the curve)
      lo = Math.floor(lead - 4 * sd),
      hi = Math.ceil(lead + 4 * sd);
    let kept = 0;
    for (let m = lo; m <= hi; m++) {
      const w = HB.phi((m + 0.5 - lead) / sd) - HB.phi((m - 0.5 - lead) / sd);
      if (w > 0) kept += w * Math.max(0, effect(m, then));
    }
    return kept;
  }
  /** Seconds of the game left: the period's clock, and in the first half the whole second half
   *  after it (overtime's own clock in overtime). */
  gameLeft() {
    const s = this.s;
    return K.secondsOf(s.clock) + (s.period < 2 ? H.HALF : 0);
  }
  /** The period and its clock with `left` seconds of the game to go (`gameLeft`), from this
   *  period on. */
  private clockAt(left: number): [number, number] {
    const s = this.s;
    return s.period < 2 && left > H.HALF
      ? [s.period, left - H.HALF]
      : [Math.max(2, s.period), left];
  }
  /** A timeout: a team with the ball in play, or at any dead ball (the other team's only until
   *  the throw-in starts; before or between free throws). Play comes back as it would have: the inbound by the team
   *  that had it, the free throws still to shoot, or with the ball in play an inbound at the
   *  nearest sideline. */
  timeout(team: string) {
    const s = this.s,
      b = s.ball;
    if (s.next || s.phase === 'whistle' || s.phase === 'over' || s.tip) return;
    const none = (s.u.timeouts?.[team] ?? 1) <= 0;
    // only a person asks for one his team doesn't have; the staff never does
    if (none && (s.phase === 'free-throw' || !s.pads.some((d) => d.side === team))) return;
    const ft = s.ft;
    let next: NonNullable<H.StretchResult['next']>;
    if (s.phase === 'free-throw') {
      const shooter = ft ? s.players[ft.shooter] : null;
      // a ball dropping through the net after a make is already dead
      if (!ft || !shooter || ft.left <= 0 || shooter.move === 'free-throw') return;
      if (b.flight && b.state !== 'dead') return;
      next = {
        restart: 'free-throw',
        ball: shooter.team,
        at: { x: FT_LINE, z: 0 },
        freeThrows: {
          shooter: shooter.id,
          count: ft.left as 1 | 2 | 3,
          oneAndOne: ft.oneAndOne,
          ...(ft.then ? { then: ft.then } : {}),
          ...(ft.owed ? { owed: ft.owed } : {}),
        },
      };
      s.ft = null;
    } else if (s.phase === 'set') {
      // once the ball is at the inbounder's disposal the throw-in has started: no timeout for
      // the other team
      if (s.inboundAt >= 0 && team !== s.u.ball) return;
      // (after a made basket the inbounder keeps the right to run the end line; the clock,
      // stopped for the timeout, starts on the touch)
      next = {
        restart: s.u.restart,
        ball: s.u.ball,
        at: { ...s.u.at },
      };
    } else {
      const holder = b.controller >= 0 ? s.players[b.controller] : null;
      if (holder?.team !== team || b.flight) return;
      next = { ball: team, ...this.inboundAt(team, holder.x, holder.z) };
    }
    s.timeout = team;
    this.stamp({ t: 'timeout', team });
    // a timeout it doesn't have: granted, at the cost of an administrative technical foul; the
    // free throws after it, then play goes on where it stopped
    if (none && next.restart !== 'free-throw') this.technical(team, null, next);
    else {
      s.next = next;
      this.whistle(false, true);
    }
    s.end = s.tick + 20;
  }

  /**
   * A reach lands. His hand gets as far as his arm goes from his shoulder: if the ball is there (a
   * dribble on his side, a ball held out in front) he may knock it loose, his hands against the
   * handle; if it isn't but the handler's body or arms are, that is the arm the referee sees; a
   * reach that finds nothing has him in it to its end (`committed`).
   */
  /** How much contact a hand that lands on a man rather than the ball is (hoops-odds.ts whistle):
   *  the defender's weight coming into him with the reach (the man moving into the hand is not
   *  his doing), and on the arm with the ball, what the hand's own swing does to that arm: his
   *  forearm and hand onto the man's arm, the share momentum gives (hoops-odds.ts `ARM_SHARE`,
   *  as the same hand into a shooting arm knocks the ball). A slap knocks the arm off its line,
   *  a hand left resting on it doesn't, and a hand is a hand's weight, never his body's. */
  handHit(d: Player, p: Player, arm = false, move = d.move) {
    const l = K.len(p.x - d.x, p.z - d.z) || 1,
      into = Math.max(0, ((p.x - d.x) * d.vx + (p.z - d.z) * d.vz) / l);
    return (into + (arm ? O.ARM_SHARE * this.handSpeed(d, move) : 0)) / SHOOTER_CLEAR;
  }
  /** How fast his hand comes in the move he is in (or one he would start, `move`): out from his
   *  shoulder to the middle of its reach in the time the swing takes to get it there (`riseOf`);
   *  none outside a reach. */
  handSpeed(d: Player, move = d.move) {
    const def = MOVES[move];
    if (!def?.reach?.length) return 0;
    return d.arm / Math.max(TICK, this.riseOf(d, move));
  }
  /** A point along the arm a man has the ball in: this share of the way from the ball back to his
   *  shoulder. */
  armAt(h: Player, ball: [number, number, number], k: number): [number, number, number] {
    const [sx, sy, sz] = shoulder(h);
    return [
      ball[0] + (sx - ball[0]) * k,
      ball[1] + (sy - ball[1]) * k,
      ball[2] + (sz - ball[2]) * k,
    ];
  }
  /** How hard a reach comes through a man's ball (m/s): his arm's own speed through the reach
   *  (`handSpeed`, the reach he is in or a reach at it), and the two of them coming together along
   *  the way it goes in (ux, uz; `contact`). */
  swipeOf(d: Player, h: Player, ux: number, uz: number) {
    const l = K.len(ux, uz) || 1,
      move = 'steal-reach';
    return (
      d.arm / Math.max(TICK, this.riseOf(d, move)) +
      Math.max(0, ((d.vx - h.vx) * ux + (d.vz - h.vz) * uz) / l)
    );
  }
  /** How hard a handler's hands keep the ball against a hand through it (m/s of swipe it stands,
   *  hoops-odds.ts loosens): both hands on it or one on top of a dribble, his handle, as strong as
   *  his hands are and as steady as he stands. */
  gripOf(h: Player, dribbling: boolean) {
    return (
      (dribbling ? O.HOLD_ONE : O.HOLD_TWO) * O.keepOf(h) * (h.power / MID_POWER) * B.steadiness(h)
    );
  }
  /**
   * What a ball knocked out of a man's hands by a reach is worth to his team (half points): it
   * comes loose the way the hand sweeps through it from where the reach has his hand
   * (`steal-reach`'s, from where he reaches), off the man's momentum, as hard as the swipe goes
   * through it (`aim` how far onto it the hand gets, to its middle at most), and whoever gets to
   * where it comes down first has it (`firstTo`: rated runs, no flight or race played out); out
   * of bounds off the reach it is still his team's. The ball at `ball`, `t` seconds from now; the
   * two men where they are then: `hx`, `hz` the man with it, `dx`, `dz` the man reaching.
   */
  stripValue(
    d: Player,
    h: Player,
    ball: readonly number[],
    aim = BALL_RADIUS,
    t = 0,
    [hx, hz, dx, dz] = [h.x, h.z, d.x, d.z],
  ) {
    const [bx, by, bz] = ball,
      // (his hand where the play has it in his reach: `handPoint`, in steal-reach at him)
      r = { ...d };
    r.x = dx;
    r.z = dz;
    r.y = 0;
    r.move = 'steal-reach';
    r.cursor = (MOVES['steal-reach'].markers?.contact as number) ?? 0;
    r.facing = K.heading(bx - dx, bz - dz);
    const [px, py, pz] = handPointOf(r, bx, by, bz),
      l = dist3(bx - px, by - py, bz - pz) || 1,
      ux = (bx - px) / l,
      uz = (bz - pz) / l,
      v = this.swipeOf(d, h, ux, uz) * K.clamp(aim / (2 * BALL_RADIUS), 0, 1),
      [x, z] = dropSpot([bx, by, bz], knockedOf(h, ux, (by - py) / l, uz, v)),
      ours = outAt(x, z)
        ? 1
        : this.firstTo(h, h.team, x, z, d, [
            [h, hx, hz],
            [d, dx, dz],
          ]);
    return this.looseValue(h.team, ours, t);
  }
  /**
   * Whether a team gets to a loose ball at (x, z) first, as `from` sees the floor: each man's
   * rated run there (body.ts timeTo) after his reaction to it coming loose (none for `knows`,
   * the man who knocked it), the men `placed` from where they are given. 1 its man first, 0
   * theirs, 0.5 a dead heat. Nothing is flown or raced.
   */
  private firstTo(
    from: Player,
    team: string,
    x: number,
    z: number,
    knows: Player | null,
    placed: [Player, number, number][] = [],
  ) {
    let ours = Infinity,
      theirs = Infinity;
    for (const o of this.s.players) {
      const pl = placed.find(([m]) => m === o),
        m = pl ? { ...o, x: pl[1], z: pl[2] } : o,
        // (his run after his reaction to it, body.ts timeTo; none for the man who knocked it)
        t = B.timeTo(m, x, z, o !== knows);
      if (o.team === team) ours = Math.min(ours, t);
      else theirs = Math.min(theirs, t);
    }
    return ours < theirs ? 1 : ours > theirs ? 0 : 0.5;
  }
  /** How much sooner a team's first man gets to (x, z) than the other team's first (s), as
   *  `firstTo` times them: the room a tip there leaves (`tap`). */
  private roomTo(from: Player, team: string, x: number, z: number) {
    let ours = Infinity,
      theirs = Infinity;
    for (const o of this.s.players) {
      const t = B.timeTo(o, x, z);
      if (o.team === team) ours = Math.min(ours, t);
      else theirs = Math.min(theirs, t);
    }
    return theirs - ours;
  }
  /** A ball loose `t` seconds from now that a team comes up with `ours` of the time: going on
   *  with it (whoever comes up with it has his dribble: the trip on the clock it leaves,
   *  `goingOn`), or theirs in play the other way on a run-out (`runOut`) (half points). */
  looseValue(team: string, ours: number, t = 0) {
    return ours * this.goingOn(team, this.clockLeft() - t) - (1 - ours) * this.runOut(team, t);
  }
  /**
   * What a reach at a man's ball comes to for his team (`contact`), `on` the chance the hand gets
   * to it: knocked loose, or, in his hands, tied up with the hand onto its middle (a held ball,
   * which goes the arrow's way). The share of the time he loses it, and the share the defense
   * has it.
   */
  reachLoss(
    d: Player,
    h: Player,
    on: number,
    dribbling: boolean,
    ux: number,
    uz: number,
    aim = BALL_RADIUS,
  ) {
    const swipe = this.swipeOf(d, h, ux, uz),
      grip = this.gripOf(h, dribbling),
      strip = on * O.stripChance(d, aim, swipe, grip),
      held = dribbling ? 0 : on * O.heldChance(d, aim, swipe, grip);
    if (held <= 0) return strip;
    // tied up, the stronger pull has it, too near even the arrow (`tieUp`): his hand onto the
    // ball anywhere from its edge to its middle, as likely one place as another, and his pull as
    // deep as it is
    const a = pullOn(d, 0),
      c = pullOn(h, BALL_RADIUS, 2),
      past = (pull: number) => K.clamp(2 - pull / a, 0, 1);
    // (a man going down ties nothing up)
    if (a <= 0) return strip;
    const win = past(c * (1 + HELD_EVEN)),
      even = past(c / (1 + HELD_EVEN)) - win;
    return strip + held * (win + (this.arrow() === d.team ? even : 0));
  }
  /**
   * How far off a man's read of where another can get to by a point `t` seconds from now can be
   * (metres): he sees him a reaction late, so the man can have changed his way since by as much
   * speed as his legs give him over that time (a push off or a plant, whichever is more), and what
   * he has changed it by carries on all the way to the point. The races themselves are the
   * bodies'; this is all the forecast can't see.
   */
  raceSpread(obs: Player, d: Player, t: number) {
    const lag = B.reactionOf(obs),
      moved = Math.max(d.accel, d.plant) * B.legsLeft(d) * lag * (0.5 * lag + Math.max(0, t));
    if (obs.slot === d.slot) return Math.max(0.02, moved);
    // and how far off his read of the man's reaction can be (his eye's error on it, shrinking as
    // the game goes on), as far as the man runs in that time
    const eye =
        (REACT_EYE * O.touchOf(obs.skill.iq)) / Math.sqrt(1 + (this.s.tick * TICK) / REACT_LEARN),
      slip = B.reactionOf(d) * eye * d.top * B.legsLeft(d);
    return Math.max(0.02, Math.sqrt(moved * moved + slip * slip));
  }
  /**
   * A man wrapped up by another's arms (an intentional foul's grab): the grabber pulls him in as
   * hard as his legs and arms have it in them (strength and weight on his footing, as tired and as
   * steady as he is) until the man has had a reaction to tear away, and the pull moves each by his
   * own weight. How much contact it was is the speed it changed him by, a clear foul's worth at a
   * shooter's (`SHOOTER_CLEAR`), and no less than his weight coming into him (`handHit`). Arms
   * that wrap a man take hold of him rather than slap through him, so the hand's own swing
   * (`handSpeed`) is no part of it: only a man who comes into him hard or pulls far past a foul's
   * worth is past a common foul.
   */
  grabHit(d: Player, p: Player) {
    return Math.max(this.handHit(d, p), this.grabPull(d, p) / p.kg / SHOOTER_CLEAR);
  }
  /** Whether contact this hard (`grabHit`, in clear fouls) is far enough past a foul to be
   *  flagrant when no play on the ball goes with it. */
  pastFlagrant(severity: number) {
    return severity >= FLAGRANT;
  }
  /** The pull of a grab (N·s, `grabHit`). */
  private grabPull(d: Player, p: Player) {
    return (
      d.kg *
      GRAVITY *
      Math.min(FLOOR.footing, d.power) *
      B.freshness(d) *
      B.steadiness(d) *
      B.reactionOf(p)
    );
  }
  /** A grab's pull on the two of them (`grabPull`), toward each other. */
  private grabbed(d: Player, p: Player) {
    const j = this.grabPull(d, p),
      l = K.len(d.x - p.x, d.z - p.z) || 1,
      ux = (d.x - p.x) / l,
      uz = (d.z - p.z) / l;
    p.vx += (ux * j) / p.kg;
    p.vz += (uz * j) / p.kg;
    d.vx -= (ux * j) / d.kg;
    d.vz -= (uz * j) / d.kg;
    this.shoved(p, d, j / p.kg);
  }
  private contact(p: Player) {
    const s = this.s,
      b = s.ball;
    if (p.move !== 'steal-reach') return;
    // after a shooting foul only the try plays out: nothing more is judged until the ball is dead
    if (s.shot && s.shot.foul >= 0) return;
    const h = b.controller >= 0 ? s.players[b.controller] : null,
      grab = p.grabbing;
    p.grabbing = false;
    if (!h || h.team === p.team || s.phase !== 'live' || b.flight) return;
    // his hand lands off where he puts it by his error, once for the reach; one strike at the
    // ball a reach (`STRUCK` once it has been at it)
    const miss = this.handMissOf(p, p.since, 'take');
    if (miss === STRUCK && !grab) return;
    // (an arm that goes through the man to get there meets him, not the ball: `armThrough`)
    const through = this.armThrough(p, h, [b.x, b.y, b.z], p.x, p.z, h.x, h.z),
      hands = miss === STRUCK || through ? -Infinity : this.grip(p) - miss,
      played = hands > -BALL_RADIUS;
    // the ball inside the reach his move puts his hand through. A man fouling on purpose wraps
    // the man: his hand on the ball is a play on it (no flagrant), never a strip, and his arms
    // on the man are the foul whatever the ball does
    if (played && !grab) {
      s.handMiss[p.slot] = [p.since, STRUCK];
      // his hand's speed into the ball: his swipe, and the two of them coming together
      const [hx, hy, hz] = this.handPoint(p),
        l = dist3(b.x - hx, b.y - hy, b.z - hz) || 1,
        ux = (b.x - hx) / l,
        uz = (b.z - hz) / l,
        swipe = this.swipeOf(p, h, ux, uz);
      if (O.loosens(hands + BALL_RADIUS, swipe, this.gripOf(h, b.state === 'dribble'))) {
        // knocked loose the way his hand swept through it, off the handler's momentum, as hard
        // as his swipe beat the hold
        const v = swipe * K.clamp((hands + BALL_RADIUS) / (2 * BALL_RADIUS), 0, 1);
        if (h.dribble) h.dribble = null;
        this.publishHandContact(p);
        this.loose(knockedOf(h, ux, (b.y - hy) / l, uz, v));
        this.touched(p.slot);
        s.poke = {
          by: p.slot,
          on: h.slot,
          kind: 'lost-ball',
          how: 'reach',
          move: p.move,
          at: s.tick,
        };
        s.drive = -1;
        return;
      }
      // he got a piece of it but the handler kept it: with the ball in both the handler's hands
      // and the defender's hand onto its middle too, the two of them are tied up on it, a
      // struggle (`tieUp`), not yet a held ball. A man fouling on purpose wraps the man, not the
      // ball: his hands go on to the body and it is his foul
      if (b.state !== 'dribble' && hands >= 0) {
        s.tie ??= { by: p.slot, on: h.slot, at: s.tick };
        return;
      }
      return;
    }
    if (played) s.handMiss[p.slot] = [p.since, STRUCK];
    // no ball: the arm he has the ball in (from the ball back toward his shoulder), or his body,
    // if the reach got there
    const def = MOVES[p.move],
      arm = ARM_POINTS.some((k) => {
        const [x, y, z] = this.armAt(h, [b.x, b.y, b.z], k);
        return K.inReach(p, def, { x, y, z }, AVERAGE_HEIGHT);
      }),
      body = arm ? 0 : this.bodyGap(p, h);
    if (body <= 0) {
      // a hand on the man and not the ball: on his arm with the ball, as on a shooting arm
      // (`handHit`)
      const severity = grab ? this.grabHit(p, h) : this.handHit(p, h, arm);
      if (grab) this.grabbed(p, h);
      // the referee judges a pair's contact once a play (`judged`), the shooter's as his shot's
      const pair = Math.min(p.slot, h.slot) * 16 + Math.max(p.slot, h.slot);
      if (!this.judgeNow(pair, severity)) return;
      // arms wrapped round a man are a hold however softly they came in: called when an
      // official sees it (`holdSeen`)
      if (grab ? !this.holdSeen(h, p) : !this.called(severity, h, p)) return;
      // a grab with the ball nowhere in his reach and far past a foul's contact: flagrant (a
      // grab to stop the clock is a common foul, however little of the ball he had)
      if (grab && !played && severity >= FLAGRANT)
        return this.flagrant(p, h, severity >= 2 * FLAGRANT);
      if (this.inShot(h)) return this.callShootingFoul(p, h);
      return this.foul(p, h, 'personal', true, undefined, grab ? 'grab' : 'reach');
    }
  }
  /** How far short of the man's body his hand is when a reach started now gets to its contact
   *  (`bodyGap`), him coasting into it turned to where the man will be (or to `to`, the ball he
   *  plays) and the man going on as he is; 0 when it gets hold of him. */
  grabGap(p: Player, h: Player, to?: [number, number, number]) {
    const r = MOVES['steal-reach'].reach![0],
      k = p.height / AVERAGE_HEIGHT,
      [px, pz, mx, mz] = this.grabAt(p, h),
      face = to ? K.heading(to[0] - px, to[2] - pz) : K.heading(mx - px, mz - pz),
      [x, z] = K.toWorld(px, pz, face, r.at[0] * k, r.at[2] * k);
    return Math.max(0, K.len(mx - x, mz - z) - h.radius - r.radius * k);
  }
  /** Where the two are when a grab started now gets to its contact: him coasting into it, the man
   *  going on as he is. */
  private grabAt(p: Player, h: Player) {
    const ahead = MOVES['steal-reach'].markers!.contact as number,
      v = K.speedOf(p),
      go = v > 1e-6 ? coastGo(p, v, ahead)[0] / v : 0,
      dt = ahead * TICK,
      // (the man going on as he is: the play's legs, `carried`)
      [hx, hz] = this.carried(h, dt, dt);
    return [p.x + p.vx * go, p.z + p.vz * go, hx, hz];
  }
  /** How far a reaching man's hand (his move's reach where it is now) is from another man's body,
   *  0 when it is on him. */
  private bodyGap(p: Player, h: Player) {
    const r = MOVES[p.move].reach?.[0];
    if (!r) return Infinity;
    const k = p.height / AVERAGE_HEIGHT,
      [x, y, z] = K.anchorPoint(p, r.at, AVERAGE_HEIGHT, p.dir || 1);
    if (y > h.y + h.height + r.radius * k) return Infinity;
    return Math.max(0, K.len(h.x - x, h.z - z) - h.radius - r.radius * k);
  }
  /** A man fouling on purpose reaches for the man with the ball to take hold of him (`contact`
   *  judges it), whatever it costs him: he goes at once, turned to where the man will be when
   *  his hand gets there (or to `to`, the ball he plays). */
  grab(p: Player, h: Player, to?: [number, number, number]) {
    // already reaching for him
    if (p.grabbing && p.move === 'steal-reach' && !K.done(p, MOVES)) return;
    const [px, pz, mx, mz] = this.grabAt(p, h);
    K.start(p, MOVES, 'steal-reach', this.s.tick, {
      dir: 1,
      force: true,
      aim: to ? K.heading(to[0] - px, to[2] - pz) : K.heading(mx - px, mz - pz),
    });
    p.grabbing = true;
  }
  /** The defense comes up with it: his steal, the other man's turnover. */
  private steal(by: Player, on: Player, kind: 'lost-ball' | 'bad-pass') {
    this.credit(by, T.STL);
    this.credit(on, T.TOV);
    const touch = this.passTouch?.by === by.slot ? this.passTouch : null,
      pk = this.s.poke,
      loose = pk?.how
        ? {
            how: pk.how,
            move: pk.move ?? '',
            after: Math.round((this.s.tick - (pk.at ?? this.s.tick)) * TICK * 100) / 100,
          }
        : null;
    this.passTouch = null;
    this.stamp({
      t: 'steal',
      by: by.slot,
      on: on.slot,
      ...(touch ? { touch } : {}),
      ...(loose ? { loose } : {}),
    });
    this.stamp({ t: 'turnover', by: on.slot, kind });
  }
  /** The ball comes free with a velocity from where it is: it flies, bounces and rolls (hoops-
   *  ball.ts) until someone gets it. */
  loose(v: [number, number, number], state: 'loose' | 'rim' = 'loose') {
    const s = this.s,
      b = s.ball,
      had = b.state === 'held' || b.state === 'dribble' ? b.controller : -1,
      { path, m } = HB.fly([b.x, Math.max(HB.BALL_R, b.y), b.z], v);
    // knocked out of a man's hands before his shot left them: there is no shot, and nothing he
    // had started with it (a tap, a step into a finish, a meter) goes on
    if (had >= 0) {
      if (s.shot?.by === had && !s.shot.blocked) s.shot = null;
      if (s.pend?.by === had) s.pend = null;
      if (s.finish?.by === had) s.finish = null;
      if (s.meter?.by === had) s.meter = null;
    }
    this.launch(path, m, path.length / 3 - 1, state);
    b.controller = -1;
    b.holder = -1;
    s.receiver = -1;
    s.loosed = s.tick;
    // an inbound knocked loose is a live ball
    this.inPlay();
  }
  /** Puts the ball on a flight (hoops-ball.ts `fly`) arriving `arrive` ticks from now, and keeps
   *  when it is dead (`dead`). */
  private launch(path: number[], m: HB.Marks | null, arrive: number, state: string) {
    const s = this.s;
    K.launchPath(s.ball, path, arrive, s.tick, GRAVITY, state);
    s.dead = m && m.dead >= 0 ? s.tick + Math.max(1, Math.round(m.dead / TICK)) : -1;
    s.off = m && m.off >= 0 ? s.tick + Math.max(1, Math.round(m.off / TICK)) : -1;
  }

  private recordBallAction(
    p: Player,
    kind: H.HoopsActionFrame['kind'],
    phase: H.HoopsActionFrame['phase'],
    target: H.HoopsActionFrame['target'],
    to = -1,
    source?: H.HoopsActionFrame['source'],
    anchor?: string | null,
  ) {
    const s = this.s;
    const { ball, action, tick } = s;
    const continuing =
      phase === 'flight' &&
      action?.by === p.slot &&
      action.kind === kind &&
      action.instance === p.instance;
    s.action = {
      kind,
      phase,
      by: p.slot,
      to,
      move: p.move,
      instance: p.instance,
      side: p.dir,
      start: continuing ? action.start : phase === 'flight' ? p.since : tick,
      at: tick,
      source: source ?? [ball.x, ball.y, ball.z],
      target,
      anchor: anchor === undefined ? ball.anchor : anchor,
      ...(phase === 'flight' && ball.flight ? { arrive: ball.flight.arrive } : {}),
      ...(continuing && action.receive ? { receive: action.receive } : {}),
    };
  }

  private activeBallAction(): H.HoopsActionFrame | undefined {
    const { action, ball, phase, players, tick } = this.s;
    if (!action || phase === 'over') return;
    if (action.phase === 'flight') {
      if (ball.state === action.kind) return action;
      return;
    }
    if (phase === 'whistle' || ball.holder !== action.by) return;
    if (action.phase === 'secure') {
      const elapsed = tick - action.at;
      if (elapsed <= 14) return elapsed < 5 ? action : { ...action, phase: 'recover' };
      return;
    }
    const actor = players[action.by];
    if (actor.instance === action.instance) return action;
    if (
      action.kind === 'shot' &&
      this.s.shot?.by === actor.slot &&
      MOVES[actor.move].markers?.release
    )
      return {
        ...action,
        move: actor.move,
        instance: actor.instance,
        at: actor.since,
        side: actor.dir,
      };
  }

  private publishHandContact(p: Player) {
    const s = this.s;
    const b = s.ball;
    const [, side] = K.toLocal(b.x - p.x, b.z - p.z, p.facing);
    s.handContact = {
      by: p.slot,
      instance: p.instance,
      at: s.tick,
      point: [b.x, b.y, b.z],
      hand: (MOVES[p.move].sided && p.dir !== 0 ? p.dir : side) < 0 ? 'left' : 'right',
    };
  }
  /** The team the possession arrow points to: set by the game once the opening tip is decided,
   *  or in this stretch the team that didn't come up with the opening tip; '' before anyone has. */
  private arrow() {
    const s = this.s;
    return s.u.arrow || (s.tipped ? this.other(s.tipped) : '');
  }
  /** A jump ball again at center before the arrow is set: on a held ball the two men tied up
   *  jump it (`jumpers`). */
  private jumpAgain(jumpers?: Player[]) {
    const s = this.s;
    s.next = {
      restart: 'tip',
      ball: s.possession,
      at: { x: H.COURT.w / 2, z: 0 },
      jumpers: jumpers?.map((p) => p.id),
    };
    this.whistle(false, true);
  }
  /** Two players with their hands on the ball, or the ball lodged on the basket: a held ball. The
   *  possession arrow decides. */
  /**
   * Two men tied up on a held ball (`contact`): the struggle lasts until the handler has had a
   * reaction to answer it (a pass, a shot, the ball pulled out of the other man's reach ends it).
   * Then the stronger, steadier pull takes it, the handler's both hands against the defender's
   * hand as deep as it is (`pullOn`); too near even, neither gets it away and it is a held ball.
   */
  private tieUp() {
    const s = this.s,
      t = s.tie,
      b = s.ball;
    if (!t) return;
    const d = s.players[t.by],
      h = s.players[t.on],
      deep = this.grip(d);
    if (s.phase !== 'live' || b.state !== 'held' || b.holder !== h.slot || s.shot || deep < 0) {
      s.tie = null;
      return;
    }
    if ((s.tick - t.at) * TICK < B.reactionOf(h)) return;
    s.tie = null;
    const a = pullOn(d, Math.min(deep, BALL_RADIUS)),
      c = pullOn(h, BALL_RADIUS, 2);
    // (too near even, both going down among them: neither gets it away)
    if (Math.max(a, c) <= Math.min(a, c) * (1 + HELD_EVEN)) return this.heldBall(d, h);
    if (c > a) {
      pulledOff(d, a, c);
      return;
    }
    // ripped out of his hands: the stronger pull takes it, as on a ball both get hands to
    // (`touch`), and as the steal reach is priced (`reachLoss`): out of his hands (what he had
    // started with it is over) and in the hands of the man who pulled it
    pulledOff(h, c, a);
    this.loose([0, 0, 0]);
    this.touched(d.slot);
    s.poke = { by: d.slot, on: h.slot, kind: 'lost-ball', how: 'tie', move: d.move, at: s.tick };
    this.secure(d);
  }
  private heldBall(a: Player | null, b: Player | null) {
    const s = this.s;
    if (s.next || s.phase === 'whistle' || s.phase === 'over') return;
    if (this.fouledFirst())
      return this.shootingFoul(s.players[s.shot!.by], s.shot!, s.shot!.points);
    const team = this.arrow();
    this.stamp({ t: 'held-ball', by: a?.slot ?? -1, on: b?.slot ?? -1 });
    // the two of them tied up over it as the whistle goes
    if (a && b)
      for (const [p, q] of [
        [a, b],
        [b, a],
      ])
        if (p.y < 0.05) K.start(p, MOVES, 'tie-up', s.tick, { partner: q.slot, force: true });
    // before anyone has had it off the opening tip there is no arrow yet: the two of them jump it
    if (!team) return this.jumpAgain(a && b ? [a, b] : undefined);
    const lost = team !== s.possession;
    // (kept on the arrow: the offense's ten-second count goes on)
    if (!lost) s.countOn = true;
    const holder =
      s.ball.controller >= 0 ? s.players[s.ball.controller] : b && b.team === s.possession ? b : a;
    if (lost && holder) {
      this.credit(holder, T.TOV);
      this.stamp({ t: 'turnover', by: holder.slot, kind: 'held-ball' });
    }
    s.arrowed = true;
    s.next = { ball: team, ...this.inboundAt(team, s.ball.x, s.ball.z) };
    this.whistle(false, true);
  }

  /** The ball reaches or leaves hands on a move's marker: a hand-off, a pass or a shot let go.
   *  Hands take the ball every tick it is in them (`touch`). */
  private hands(p: Player, k: 'release' | 'secure' | 'transfer') {
    const s = this.s,
      b = s.ball;
    // after the whistle the ball is dead: nothing leaves a man's hands that counts
    if (s.phase === 'whistle' || s.phase === 'over') return;
    if (k === 'transfer' && p.move === 'hand-off' && b.holder === p.slot) {
      const to = s.players[p.partner],
        al = MOVES['hand-off'].align!;
      // hand to hand: only a man taking it from him, with his hands there; otherwise he keeps it
      if (
        to.move !== 'take-hand-off' ||
        to.partner !== p.slot ||
        K.len(to.x - p.x, to.z - p.z) > al.offset[0] + al.distance
      )
        return;
      b.holder = to.slot;
      b.controller = to.slot;
      b.segment++;
      this.touched(to.slot);
      s.passer = p.slot;
      s.passTick = s.tick;
      s.passBlind = false;
      s.passShown = -1;
      s.passes++;
      s.pushes = 0;
      to.gather = gatherOf(to);
      to.picked = false;
      this.recordBallAction(to, 'catch', 'secure', [b.x, b.y, b.z]);
      this.stamp({ t: 'pass', from: p.slot, to: to.slot, move: 'hand-off' });
      AI.caught(this, to);
      return;
    }
    if (k !== 'release' || b.holder !== p.slot) return;
    K.carry(b, p, MOVES[p.move], H.ANCHORS, AVERAGE_HEIGHT);
    this.touched(p.slot);
    // (a throw that showed where it was going: since when, for the men who read it in the air)
    s.passShown = p.signal === SIGNAL.pass ? p.shownAt : -1;
    p.signal = 0;
    if (s.ft && p.slot === s.ft.shooter && p.move === 'free-throw') return this.freeThrow(p);
    if (s.shot && s.shot.by === p.slot) {
      // Shots with a hold window can run late. A running finish goes at the move's release.
      if (MOVES[p.move].hold && this.holding(p) && p.y > 0.05) return void (s.shot.held = true);
      return this.release(p);
    }
    if (s.receiver < 0) return;
    this.throwPass(p, s.players[s.receiver]);
  }

  /**
   * A pass leaves his hands for where his man will be: a line drive, a bounce off the floor in
   * front of him, or a lob over the top. How true it goes is the passer's eye against the length
   * of the throw, the hands in his face, throwing on the move and his legs; then the ball flies
   * the real air and floor, and whoever's hands get to it first has it (`touch`).
   */
  private throwPass(p: Player, to: Player) {
    const chosen = this.passCommitment;
    this.passCommitment = null;
    const s = this.s,
      b = s.ball,
      move = p.move,
      oop = move === 'alley-oop-throw',
      bounce = move === 'bounce-pass',
      dist = K.len(to.x - b.x, to.z - b.z),
      // Both selected and explicitly requested throws keep the meeting point from their start.
      met =
        chosen && chosen.by === p.slot && chosen.to === to.slot && chosen.move === move
          ? { ...chosen.meet, at: [...chosen.meet.at] as [number, number] }
          : this.meetOf(p.x, p.z, to, move, p),
      { air: seconds, at: lead } = met;
    // a person's stick leads the pass into his man's path, only as far as he gets to it running
    // half his top speed while it is in the air: always a ball he goes and catches (`pulls`)
    if (s.lead) {
      const room = Math.min(2.5, dist * 0.25, (to.top * B.legsLeft(to) * seconds) / 2);
      lead[0] = K.clamp(lead[0] + s.lead[0] * room, -BASE + 0.4, BASE - 0.4);
      lead[1] = K.clamp(lead[1] + s.lead[1] * room, -SIDE + 0.4, SIDE - 0.4);
      s.lead = null;
    }
    // to the height the pass was read to come to his hands (`catchHeight`): a lob up high over
    // the defense, a bounce pass up off the floor to his waist, an alley-oop at the top of his jump
    const y = this.catchHeight(move, to);
    s.oop = false;
    if (oop) {
      // up to the rim, where he meets it in the air in front of the iron
      const [rx, rz] = this.rim(to.team),
        l = K.len(lead[0] - rx, lead[1] - rz) || 1;
      lead[0] = rx + ((lead[0] - rx) / l) * OOP_OUT;
      lead[1] = rz + ((lead[1] - rz) / l) * OOP_OUT;
      s.oop = true;
    }
    const spread = this.passSpread(p, to, move, dist),
      along = K.heading(lead[0] - b.x, lead[1] - b.z),
      el = HB.gauss(s.luck) * spread,
      ew = HB.gauss(s.luck) * spread,
      ey = HB.gauss(s.luck) * spread * 0.6,
      tx = lead[0] + DM.cos(along) * el - DM.sin(along) * ew,
      tz = lead[1] + DM.sin(along) * el + DM.cos(along) * ew,
      ty = Math.max(0.5, y + ey),
      from: [number, number, number] = [b.x, b.y, b.z];
    // (for the book: where it was led to meet him, where it was thrown after the passer's error,
    // that error's spread, and the man it is thrown to as it leaves the hand)
    this.passTrack = {
      tick: s.tick,
      meet: [r2(met.body[0]), r2(met.body[1])],
      air: seconds,
      led: met.lead,
      to: to.slot,
      lead: [r2(lead[0]), r2(lead[1])],
      aim: [r2(tx), r2(tz)],
      spread: r2(spread),
      body: {
        at: [r2(to.x), r2(to.z)],
        v: [r2(to.vx), r2(to.vz)],
        want: [r2(to.want?.[0] ?? 0), r2(to.want?.[1] ?? 0)],
        move: to.move,
        ...(to.job && !to.job.done ? { job: to.job.act.do } : {}),
      },
      rows: [],
      start: null,
    };
    let vel: [number, number, number],
      path: number[],
      marks: HB.Marks | null = null,
      // (the height it comes up to him at: a bounce pass that can't come up to his waist, or
      // gets there sooner lower, comes in at the height it was thrown to, `bounceChoice`)
      at = ty;
    if (bounce) {
      // down into the floor short of him, to come up off it into his hands (`bounceThrow`, the
      // throw the pass was read as)
      ({ v: vel, path, m: marks, up: at } = bounceThrow(throwSpeed(p, move), from, [tx, ty, tz]));
    } else {
      vel = throwVel(p, move, from, [tx, ty, tz], seconds);
      ({ path, m: marks } = HB.fly(from, vel));
    }
    // it gets to him where it passes closest to the spot it was thrown to
    const releaseAnchor = b.anchor;
    this.launch(path, marks, arriveOf(path, tx, at, tz), 'pass');
    const arrival = b.flight ? K.arcAt(b, b.flight.arrive) : ([tx, at, tz] as const);
    this.recordBallAction(p, 'pass', 'flight', arrival, to.slot, from, releaseAnchor);
    b.controller = -1;
    s.passer = p.slot;
    s.passTick = s.tick;
    s.passBlind = BLIND.has(move);
    s.passes++;
    s.catchMove = s.oop
      ? this.oopReach(to).y - H.RIM_HEIGHT >= DUNK_OVER
        ? 'dunk-alley-oop'
        : 'catch-alley-oop'
      : this.catchFor(to);
    // (hands already on their way up for a catch he saw coming stay on it)
    s.catchAt =
      to.move === s.catchMove && !K.done(to, MOVES)
        ? -1
        : K.catchTick(b, MOVES[s.catchMove], s.tick, K.hangOf(to, GRAVITY));
    s.inboundAt = -1;
    s.drive = -1;
    const read = this.passRead?.by === p.slot && this.passRead.move === move ? this.passRead : null;
    this.passRead = null;
    // (for the book: how far it goes, and the man of theirs nearest its line as it leaves his
    // hands: how far along it, how far off it, and whom he guards)
    const len = K.len(to.x - p.x, to.z - p.z) || 1;
    let near: { d: number; k: number; off: number; on: string } | null = null;
    for (const d of this.team(this.other(p.team))) {
      const k = ((d.x - p.x) * (to.x - p.x) + (d.z - p.z) * (to.z - p.z)) / (len * len),
        u = K.clamp(k, 0, 1),
        off = K.len(p.x + (to.x - p.x) * u - d.x, p.z + (to.z - p.z) * u - d.z);
      if (!near || off < near.off)
        near = {
          d: d.slot,
          k: Math.round(k * 100) / 100,
          off: Math.round(off * 100) / 100,
          on: this.guards(d, p) ? 'passer' : this.guards(d, to) ? 'catcher' : 'other',
        };
    }
    this.stamp({
      t: 'pass',
      from: p.slot,
      to: to.slot,
      move,
      len: Math.round(len * 10) / 10,
      ...(near ? { near } : {}),
      ...(p.picked ? { picked: true } : {}),
      ...(s.phase === 'set' ? { throwIn: true } : {}),
      ...(this.passTrack && this.passTrack.tick === s.tick
        ? {
            lead: this.passTrack.lead,
            meet: this.passTrack.meet,
            aim: this.passTrack.aim,
            // (where it left his hands, and the time it was thrown to be in the air for, against
            // the time the lead was placed for)
            released: [r2(b.x), r2(b.z)],
            air: r2(this.passTrack.air),
            led: r2(this.passTrack.led),
            spread: this.passTrack.spread,
            body: this.passTrack.body,
            land: [r2(b.landX ?? b.x), r2(b.landZ ?? b.z)] as [number, number],
            flies: b.flight ? b.flight.arrive - s.tick : 0,
            catchMove: s.catchMove,
            catchAt: s.catchAt < 0 ? -1 : s.catchAt - s.tick,
          }
        : {}),
      // (for the book: the men of theirs helping on the ball and the men they rotated to, and
      // the man guarding the catch and how far off him he is as it leaves the hand)
      ...(Object.keys(s.helping).length ? { helping: Object.keys(s.helping).map(Number) } : {}),
      ...(() => {
        const rot = this.team(this.other(p.team))
          .filter((d) => d.cover >= 0)
          .map((d) => [d.slot, d.cover]);
        return rot.length ? { covers: rot } : {};
      })(),
      ...(() => {
        const g = this.guardOn(to, s.players);
        return g ? { guard: [g.slot, Math.round(K.len(g.x - to.x, g.z - to.z) * 10) / 10] } : {};
      })(),
      ...(this.passWhy?.by === p.slot
        ? {
            why: {
              path: this.passWhy.path,
              ...(Number.isFinite(this.passWhy.give)
                ? { give: Math.round(this.passWhy.give * 100) / 100 }
                : {}),
              ...(Number.isFinite(this.passWhy.keep)
                ? { keep: Math.round(this.passWhy.keep * 100) / 100 }
                : {}),
              ...(Number.isFinite(this.passWhy.playOn)
                ? { playOn: Math.round(this.passWhy.playOn * 100) / 100 }
                : {}),
              ...(['noise', 'bonus'] as const).reduce(
                (o, k) => {
                  const v = this.passWhy![k];
                  if (v !== undefined && Number.isFinite(v)) o[k] = Math.round(v * 100) / 100;
                  return o;
                },
                {} as Record<string, number>,
              ),
              used: this.passWhy.used,
            },
          }
        : {}),
      // (the chance he read it wouldn't get there clean, that it would be picked off, and that a
      // ball knocked loose would be his team's; what he read it worth, what the catch brings
      // clean, what a pick-off costs, and the ticks from the start of the throw to its release)
      ...(read
        ? {
            risk: Math.round(read.risk * 100) / 100,
            lost: Math.round(read.lost * 100) / 100,
            ours: Math.round(read.ours * 100) / 100,
            v: Math.round(read.value * 100) / 100,
            caught: Math.round(read.caught * 100) / 100,
            stolen: Math.round(this.runOut(p.team) * 100) / 100,
            windup: s.tick - read.at,
            ...(read.seen ? { pictured: read.seen } : {}),
            // (the way the read had it go, from its release to his hands, and each man of
            // theirs where he was as the passer chose it)
            ...(read.line ? { line: read.line.map(r2), taken: read.taken } : {}),
            // (for the book, when it asks: each man of theirs as the read's legs have him every
            // few ticks from the read, and what he plays on each leg from when, and each man of
            // the passer's where the read has him, `pictureThrow`)
            ...(read.pics
              ? {
                  pics: read.pics.map((row) => row.map((x) => (typeof x === 'number' ? r2(x) : x))),
                }
              : {}),
            theirs: read.theirs.map(([d, ...v]) => [d, ...v.map(r2)]),
            ...(read.men
              ? {
                  reads: read.men.map(([d, ...v]) => [
                    d,
                    ...v.map((x) =>
                      x === null
                        ? null
                        : Array.isArray(x)
                          ? x.map((y) => Math.round(y * 100) / 100)
                          : Math.round(x * 100) / 100,
                    ),
                  ]),
                }
              : {}),
          }
        : {}),
    });
    this.passWhy = null;
    this.passTouch = null;
  }
  /** For the book: the pass in the air and the man it is thrown to through its flight
   *  (`trackPass`). */
  private passTrack: {
    tick: number;
    meet: [number, number];
    air: number;
    led: number;
    to: number;
    lead: [number, number];
    aim: [number, number];
    spread: number;
    body: H.PassBody;
    rows: H.PassRow[];
    start: [number, number] | null;
  } | null = null;
  /** For the book: the man a pass is thrown to every `TRACK_EVERY` ticks of its flight (where he
   *  is, his speed, move and what his play has him do, the spot he goes to for it and how far it
   *  is from where it comes down), and the tick his catch starts and his hands' gap then. */
  private trackPass() {
    const s = this.s,
      b = s.ball,
      tr = this.passTrack;
    if (!tr || b.state !== 'pass' || s.receiver !== tr.to) return;
    const p = s.players[tr.to],
      after = s.tick - tr.tick;
    if (!tr.start && p.move === s.catchMove && p.since > tr.tick - 60)
      tr.start = [after, r2(handGap(p, b.x, b.y, b.z))];
    if (after % TRACK_EVERY !== 0 || tr.rows.length >= TRACK_MOST) return;
    const [cx, cz] = this.catchSpot(p);
    tr.rows.push([
      after,
      r2(p.x),
      r2(p.z),
      r2(K.speedOf(p)),
      p.move,
      p.catchWhy,
      [r2(cx), r2(cz)],
      r2(K.len(p.x - (b.landX ?? b.x), p.z - (b.landZ ?? b.z))),
    ]);
  }
  /** The flight's track for the book (`trackPass`). */
  private trackBook(p: Player) {
    const tr = this.passTrack;
    if (!tr || tr.to !== p.slot) return {};
    return { lead: tr.lead, aim: tr.aim, start: tr.start, track: tr.rows };
  }
  /** How a defender's hand got to the last pass he touched (`passHands`), for the book: his
   *  move, how far into it his hand got against what holding it takes, whether he had read the
   *  throw, how long after the release, and whom he guards. */
  private passTouch: {
    by: number;
    move: string;
    depth: number;
    need: number;
    saw: boolean;
    after: number;
    guards: string;
    at: [number, number];
    ball: [number, number, number];
    v: [number, number];
    want: [number, number];
    since: number;
    why: string;
  } | null = null;
  /** The men of theirs each lane read this tick pictured (`laneOf`), for the book: every throw's
   *  own read, by passer, man and kind, never one read over another. */
  private laneSeen: {
    from: number;
    to: number;
    move: string;
    release: [number, number];
    end: [number, number];
    seen: number[];
    men: (number | number[] | null)[][];
    flown: ReturnType<typeof laneFlight>;
    u: [number, number];
    /** The man the read left out (-1 none), and, when the book asks for it (`pictureThrow`),
     *  each man's legs as the read has them (`picturing`). */
    without: number;
    pics: (number | string)[][] | null;
    /** The tick, after the release, the read has the man it is thrown to take it (`caughtBy`). */
    caught: number;
  }[] = [];
  /** The lane read of the throw he chose (`readPass`), for the book's picture of it. */
  private passLane: HoopsLive['laneSeen'][number] | null = null;
  /** Whether the lane read works out its picture of each man for the book (`pictureThrow`). */
  private picturing = false;
  /**
   * For the book, its own time: the read of the throw he chose (`readPass`) worked out again on
   * the same floor, with each man of theirs it read as its legs have him every few ticks from
   * the read to the catch, and what `defend` has him play on each leg from when, and each man of
   * the passer's where the read has him over the same ticks (`laneOf`).
   * Into the throw's record (`throwPass`).
   */
  pictureThrow() {
    const r = this.passRead,
      l = this.passLane,
      s = this.s;
    if (!r || !l) return null;
    this.picturing = true;
    try {
      this.laneOf(
        s.players[l.from],
        s.players[l.to],
        l.move,
        l.without >= 0 ? s.players[l.without] : null,
      );
    } finally {
      this.picturing = false;
    }
    r.pics = this.laneSeen[this.laneSeen.length - 1].pics;
    return r.pics;
  }
  /** The tick `laneSeen` holds the reads of. */
  private laneTick = -1;
  /** How the passer read the throw he is making as he started it (`pass`). */
  private passRead:
    | (Plan & {
        by: number;
        to: number;
        at: number;
        seen: number[] | null;
        men: (number | number[] | null)[][] | null;
        line: number[] | null;
        theirs: number[][];
        taken: number;
        pics?: (number | string)[][] | null;
      })
    | null = null;
  private passCommitment: {
    by: number;
    to: number;
    move: string;
    meet: ReturnType<HoopsLive['meetOf']>;
  } | null = null;

  private resolvePass(p: Player, to: Player, move: string, plan: Plan | null) {
    const chosen = plan?.move === move ? plan : null;
    const flight = chosen?.fly;
    const windup = chosen?.meet && flight !== undefined ? 0 : this.windupOf(p, to, move);
    const meet = chosen?.meet ?? this.meetOf(p.x, p.z, to, move, p, windup);
    return { by: p.slot, to: to.slot, move, meet, fly: flight ?? windup + meet.air };
  }
  /** Why the man with the ball threw his next pass, for the book (hoops-ai.ts, his look). */
  passWhy: {
    by: number;
    path: string;
    give: number;
    keep: number;
    playOn: number;
    used: boolean;
    /** His IQ's error on it and the play's bonus on it, as his look had them (hoops-ai.ts
     *  misread, playOn). */
    noise?: number;
    bonus?: number;
  } | null = null;
  /** Why the man with the ball took his shot, for the book (hoops-ai.ts, his look): what it was
   *  worth against keeping it and his other choices. */
  shotWhy: {
    by: number;
    path: string;
    q: number;
    keep: number;
    also: number[];
    picked: boolean;
  } | null = null;
  /** How he read the throw he makes as he chose it (`passPlan`), for the book (`throwPass`). */
  private readPass(p: Player, to: Player, plan: Plan | null, move: string) {
    // (the lane read of this throw itself, this tick: of him, to that man, of that kind)
    let lane: HoopsLive['laneSeen'][number] | undefined;
    if (this.laneTick === this.s.tick)
      for (let i = this.laneSeen.length - 1; i >= 0 && !lane; i--) {
        const l = this.laneSeen[i];
        if (l.from === p.slot && l.to === to.slot && l.move === move) lane = l;
      }
    this.passLane = lane ?? null;
    this.passRead =
      plan && plan.move === move && plan.risk >= 0
        ? {
            ...plan,
            by: p.slot,
            to: to.slot,
            at: this.s.tick,
            seen: lane ? lane.seen : null,
            men: lane ? lane.men : null,
            line: lane ? [...lane.release, ...lane.end] : null,
            // (the tick after its release the read has the man it is thrown to take it)
            taken: lane ? lane.caught : -1,
            // (where each man of theirs is as he chose it, for the book)
            theirs: this.s.players
              .filter((d) => d.team !== p.team)
              .map((d) => [d.slot, d.x, d.z, d.vx, d.vz]),
          }
        : null;
  }

  /**
   * The ball sent through the air from where it is to `to` in `seconds` (the official's toss, a
   * tap off the jump), through the same air, glass and floor as any throw (hoops-ball.ts fly):
   * one nobody takes comes down, bounces and rolls. It gets there where it passes closest.
   */
  sendTo(to: [number, number, number], seconds: number, state: string) {
    const b = this.s.ball,
      from: [number, number, number] = [b.x, b.y, b.z],
      { path, m } = HB.fly(from, K.aim(from, to, seconds, GRAVITY));
    let arrive = 1,
      best = Infinity;
    for (let i = 1; i * 3 < path.length; i++) {
      const d = dist3(path[i * 3] - to[0], path[i * 3 + 1] - to[1], path[i * 3 + 2] - to[2]);
      if (d < best) [best, arrive] = [d, i];
    }
    this.launch(path, m, arrive, state);
  }

  /**
   * Where a man thrown to is `t` seconds into going to get it, from his body `b` (hoops-ai.ts
   * goGet): his run (`getRun`) to the spot it meets him at (`x`, `z`), `left` seconds before it
   * gets there as he starts: steered onto it stopped, or through it at his pace (`vx`, `vz`), the
   * point he steers through that far short of it (body.ts runToStop, runWith; `plan` his run
   * worked out once for every read of it). Into body.ts RUN_TO. The play's read of him (the man
   * it goes to, hoops-ai.ts jumpLane) and the passer's (laneOf).
   */
  gettingTo(
    b: Player,
    x: number,
    z: number,
    vx: number,
    vz: number,
    left: number,
    t: number,
    plan?: Float64Array | number[],
  ) {
    const pl = plan as Float64Array | undefined;
    if (vx === 0 && vz === 0)
      return !pl || t <= pl[0] ? B.runToStop(b, x, z, t, 0) : B.stopAt(pl, t);
    return B.runWith(b, x - vx * left, z - vz * left, vx, vz, t, 1, pl);
  }
  /** `gettingTo`'s run worked out once into `plan` (body.ts newStopPlan). */
  gettingPlan(
    b: Player,
    x: number,
    z: number,
    vx: number,
    vz: number,
    left: number,
    plan: Float64Array,
  ) {
    return vx === 0 && vz === 0
      ? B.stopPlan(b, x, z, B.airLeft(b), b.load ?? 1, 1, Infinity, 0, 0, plan)
      : B.withPlan(b, x - vx * left, z - vz * left, vx, vz, 1, plan);
  }
  /**
   * The man a pass is thrown to from his body `b` now, `n` ticks on (where his legs have him that
   * tick, how high his catch has him as it starts, how he is going): on his run to get it
   * (`gettingTo`: its spot `x`, `z` and pace `vx`, `vz`, `left` s before the ball gets there,
   * `plan` from `gettingPlan`), his catch (`move`) starting `cs` ticks on (the play's `catchAt`,
   * think; below 0 started that many ticks ago, `b` in it) with his legs still on that run (a
   * catch leaves them free, `goGet`) until its jump has him off the floor (run.ts upIn), then on
   * at what he left it with, as high as its jump has him (run.ts lift: its air at the pace his
   * takeoff gives it, the spring his run left him the tick before he went up, engine moveAll).
   * The play's read of him (`catcherNow`, hoops-ai.ts jumpLane) and the passer's (`laneOf`).
   */
  catchRun(
    b: Player,
    x: number,
    z: number,
    vx: number,
    vz: number,
    left: number,
    plan: Float64Array | number[] | undefined,
    move: string,
    cs: number,
    // (ticks of the run already gone: `b` is him that far into it, and the plan the one made as
    // he set off, `left` before the ball got there then)
    skip = 0,
  ): (n: number) => [number, number, number, number, number] {
    const def = MOVES[move],
      rate = K.paceOf(b, move),
      up = def.markers?.leave,
      jumps = up !== undefined && def.markers?.land !== undefined && def.kind !== 'loop',
      // (the tick he leaves the floor on, from now: his last on it the last his cursor is at or
      // short of its leave, the tick it starts on its first)
      off = !jumps || cs === Infinity ? Infinity : cs + Math.floor(up / rate + 1e-9) + 1,
      // (still in the air he set off in: on as he goes, from where he is now; on the floor, the
      // run's own plan that far into it)
      runAt = (n: number) =>
        skip > 0 && plan && (n + skip) * TICK <= plan[0]
          ? this.gettingTo(b, x, z, vx, vz, left - skip * TICK, n * TICK)
          : this.gettingTo(b, x, z, vx, vz, left, (n + skip) * TICK, plan);
    let lift: [number, number, number, number] | null = null,
      hang = 1;
    return (n: number) => {
      const y = () => {
        if (!jumps || n <= cs) return 0;
        return K.liftAt(def, K.cursorAt(def, n - cs, hang, rate), GRAVITY, hang * hang);
      };
      if (!lift && jumps && off !== Infinity) {
        // (already up in it: on at what he left the floor with, the jump he took)
        if (off <= 0 && b.up) {
          lift = [b.x, b.z, b.vx, b.vz];
          hang = K.hangOf(b, GRAVITY);
        } else {
          const at = Math.max(0, off - 1),
            r = runAt(at);
          lift = [r[0] - r[2] * at * TICK, r[1] - r[3] * at * TICK, r[2], r[3]];
          // (his spring as he goes up: his run the tick before his last on the floor)
          const q = runAt(Math.max(0, at - 1));
          hang = K.hangOf(
            { takeoff: B.takeoff({ ...b, vx: q[2], vz: q[3] }) } as unknown as K.Mover,
            GRAVITY,
          );
        }
      }
      if (n < off || !lift) {
        const r = runAt(n);
        return [r[0], r[1], y(), r[2], r[3]];
      }
      return [lift[0] + lift[2] * n * TICK, lift[1] + lift[3] * n * TICK, y(), lift[2], lift[3]];
    };
  }
  /**
   * The tick, from `from` up to `last`, the man a pass is thrown to takes it as the play does
   * (`pulls`): his body `at(n)` (`catchRun`) against the ball's point `ball(n)` and its next;
   * `last` if it never comes to him by then. The play's read of when he has it (`catcherNow`) and
   * the passer's (`laneOf`).
   */
  caughtBy(
    p: Player,
    at: (n: number) => readonly number[],
    ball: (n: number) => readonly number[],
    from: number,
    last: number,
  ) {
    // (on a tick his body is where his legs had him the tick before, as high as his move has
    // him that tick: legs go in think, after the ball's hands, engine step)
    for (let n = Math.max(1, from); n < last; n++) {
      const c = at(n - 1),
        q = ball(n),
        nq = ball(n + 1);
      if (pullsAt(p, c[0], c[1], at(n)[2], q[0], q[1], q[2], nq[0], nq[2])) return n;
    }
    return last;
  }
  /** The man a pass is thrown to as the defense reads him this tick (hoops-ai.ts jumpLane): on
   *  his run to get it and into his catch from where he is (`catchRun`), and the tick from now he
   *  takes it (`caughtBy`, the ball's own way); worked out once a tick, each of his ticks once.
   *  Null while he is not on his run (`getting`). */
  catcherNow(to: Player) {
    const s = this.s,
      g = to.getting,
      f = s.ball.flight;
    if (!g || g.for !== s.passTick || !f || to.slot !== s.receiver || s.ball.state !== 'pass')
      return null;
    const memo = this.catchNow;
    if (memo && memo.tick === s.tick && memo.pass === s.passTick) return memo;
    // (from him as this tick's legs find him, a tick before they take him on (`think`), on the
    // run he set off on: its own plan, so far into it, hoops-ai.ts goGet)
    const from =
        this.catchBodyAt === s.tick && this.catchBody?.slot === to.slot ? this.catchBody : to,
      skip = s.tick - g.t0;
    // (his catch: due on `catchAt`; started already, since he went into it; none to come)
    const cs =
        s.catchAt >= 0
          ? Math.max(0, s.catchAt - s.tick) + 1
          : to.move === s.catchMove && to.since >= s.passTick
            ? to.since - s.tick + 1
            : Infinity,
      run = this.catchRun(from, g.x, g.z, g.vx, g.vz, g.left, g.plan, s.catchMove, cs, skip),
      seen: [number, number, number, number, number][] = [],
      at = (n: number) => seen[n] ?? (seen[n] = run(n + 1)),
      b = s.ball,
      last = this.caughtBy(to, at, (n) => K.arcAt(b, s.tick + n), 1, f.arrive - s.tick);
    return (this.catchNow = { tick: s.tick, pass: s.passTick, at, last });
  }
  private catchNow: {
    tick: number;
    pass: number;
    at: (n: number) => readonly number[];
    last: number;
  } | null = null;
  private catchBody: Player | null = null;
  private catchBodyAt = -1;
  catchSpot(p: Player): [number, number] {
    const s = this.s,
      b = s.ball;
    if (!b.flight || b.landX === undefined) return [p.x, p.z];
    const grab = MOVES[p.slot === s.receiver ? s.catchMove : 'catch'],
      [x, z] = K.reachSpot(p, grab, b.landX, b.landZ!, AVERAGE_HEIGHT);
    return this.inside({ ...p, x, z });
  }

  /**
   * Hands on the ball, every tick: any man whose reaching move (a catch, a rebound, a scoop, a
   * tip, a deflection) has the ball inside its reach takes it, and a defender a pass goes through
   * gets a hand on it if he saw it coming. Two men's hands on it at once fight for it.
   */
  private touch() {
    const s = this.s,
      b = s.ball;
    // a ball in the air off a pass, the rim or a knock, or one lying on the floor
    if (b.state !== 'pass' && b.state !== 'rim' && b.state !== 'loose') return;
    if (!b.flight && b.state !== 'loose') return;
    if (s.phase === 'whistle' || s.phase === 'over' || s.tip) return;
    // a miss the basket still has is nobody's to take: a hand on it there is `onBasket`'s call,
    // and a swing that has gone by it (`swingsAt`) goes by it here too
    if (b.state === 'rim' && s.shot?.open) return;
    const passer = s.passer >= 0 ? s.players[s.passer] : null,
      on: Player[] = [],
      // his hands take it on the tick it is deepest in them, as deep as it is then: one still
      // coming further into them, his hands still out for it next tick, is his next tick (never
      // taken at the edge of his reach on how deep it is going to get, `closest`)
      [nx, ny, nz] = b.flight ? K.arcAt(b, s.tick + 1) : [b.x, b.y, b.z],
      coming = (p: Player) =>
        !!b.flight && this.outNext(p) && this.gripAt(p, nx, ny, nz) > this.grip(p);
    for (const p of s.players) {
      // the man who just threw it or lost it can't take it back while it is still going away from
      // his hands, in the move it left them in: a move he starts after it is off him (his go at
      // it again, a reaction later) is a new reach like anyone's
      if (
        p.slot === s.touch &&
        p.since <= (b.state === 'pass' ? s.passTick : s.loosed) &&
        this.leaving(p)
      )
        continue;
      // the opening tap is his point guard's alone
      if (s.jumpTap && b.state === 'pass' && p.slot !== s.receiver) continue;
      // a pass meant for him is his: his hands go to it once it is in his reach (`pulls`)
      if (b.state === 'pass' && passer && p.slot === s.receiver && this.pulls(p, nx, nz)) {
        on.push(p);
        continue;
      }
      // (a man boxed out gets no hand to a miss past the man on him: `boxedFrom`)
      if (b.state === 'rim' && this.boxedFrom(p, b.x, b.z)) continue;
      if (handsOut(p, b.x, b.y, b.z)) {
        if (!coming(p)) on.push(p);
        continue;
      }
      // a pass through a defender's reach: his hands go up to it if he saw it coming; the man it
      // is thrown to, who watched it thrown, takes one that gets to his hands before his catch (a
      // teammate lets one by him go on, his hands only to one coming into him: `bodies`)
      // (the man it is thrown to turns to it and takes it whatever he is doing as it comes)
      if (
        b.state === 'pass' &&
        passer &&
        handGap(p, b.x, b.y, b.z) <= 0 &&
        (p.slot === s.receiver ||
          (p.team !== passer.team &&
            this.seesPass(p) &&
            faces(p, b.x, b.z) &&
            p.y < 0.05 &&
            K.free(p, MOVES))) &&
        !coming(p)
      )
        on.push(p);
    }
    if (!on.length) return;
    if (b.state === 'pass') return this.passHands(on);
    // a ball off the rim or loose: each man's hands land off where he puts them by his error
    // (his hands on the boards, or on a loose ball his handle), once for each go he has at it
    // (each move he goes after it with, since it came free: a man who missed it once gets it on
    // his next try as well as his hands have it); the man whose hands are deepest into it has
    // it, onto its middle (a fingertip short of it only turns it), unless another's are onto it
    // too
    const skill = (q: Player): Skill =>
        b.state === 'rim' ? O.boardSkill(q.team === s.possession) : 'keep',
      hands = new Map(
        on.map((q) => [
          q,
          this.closest(q) - this.handMissOf(q, Math.max(s.loosed, q.since), skill(q)),
        ]),
      );
    on.sort((x, y) => hands.get(y)! - hands.get(x)!);
    const first = on[0],
      deep = hands.get(first)!;
    if (deep <= -BALL_RADIUS) return;
    if (deep < 0) {
      // only his fingertips: it comes off them
      this.touched(first.slot);
      return this.loose(this.offHand(first, deep));
    }
    const second = on.find((q) => q.team !== first.team && hands.get(q)! >= 0);
    if (second) {
      // both onto it: a tug, the stronger, steadier pull (his hands' depth into it his grip on
      // it) takes it; too near even, neither gets it away from the other
      const a = pullOn(first, hands.get(first)!),
        c = pullOn(second, hands.get(second)!);
      if (Math.max(a, c) <= Math.min(a, c) * (1 + HELD_EVEN)) return this.heldBall(first, second);
      const w = a > c ? first : second;
      pulledOff(w === first ? second : first, Math.min(a, c), Math.max(a, c));
      return w.move === 'rebound-tip'
        ? this.tap(w, hands.get(w)!)
        : w.move === 'save-ball'
          ? this.saveBall(w)
          : this.secure(w);
    }
    if (first.move === 'rebound-tip') return this.tap(first, deep);
    if (first.move === 'save-ball') return this.saveBall(first);
    this.secure(first);
  }
  /**
   * Whether a man is boxed out from a miss at (x, z): a man of theirs in his box out on him, his
   * body on him and between him and it (hoops-ai.ts boxesOut). His hands don't get past that body
   * to it, over it or round it; the box out holds until the man boxing goes for the ball himself
   * or it comes down on the boxed man's side of him. The play's touch and his read of where he
   * gets to it (`boardSpot`) the same.
   */
  boxedFrom(p: Player, x: number, z: number) {
    for (const q of this.s.players)
      if (
        q.team !== p.team &&
        q.move === 'box-out' &&
        q.partner === p.slot &&
        AI.boxesOut(q, p, x, z)
      )
        return true;
    return false;
  }
  /**
   * The man a pass is thrown to takes it once it is in his reach: within his arm and a step of
   * him (`CATCH_PULL`), no higher than his reach and a step, on the tick it is nearest him (it
   * goes no nearer next tick, `nx`/`nz`) or already at his body. His hands go to it wherever it
   * comes; only a hand of theirs deeper into it first, or a rare drop, keeps it from him
   * (`passHands`).
   */
  private pulls(p: Player, nx: number, nz: number) {
    const b = this.s.ball;
    return pullsAt(p, p.x, p.z, p.y, b.x, b.y, b.z, nx, nz);
  }
  /**
   * The ball in the air against the men on the floor, every tick: a pass, a shot, a miss or a
   * loose ball that runs into a man's body (his legs and trunk, or his head) comes off it like
   * off any surface, the body giving. Hands that got to it took it first (`touch`); the man who
   * just let it go is not in its way yet.
   */
  private bodies() {
    const s = this.s,
      b = s.ball,
      f = b.flight;
    if (!f || s.phase === 'whistle' || s.phase === 'over' || s.tip) return;
    if (b.state !== 'pass' && b.state !== 'loose' && b.state !== 'rim' && b.state !== 'shot')
      return;
    // (two bodies met on one tick: the one it has got deepest into met it first)
    let first: [Player, [number, number, number, number]] | null = null;
    for (const p of s.players) {
      if (p.slot === s.touch && s.tick - f.start < LET_GO) continue;
      // (the opening tap goes through every man to its point guard)
      if (s.jumpTap && b.state === 'pass' && p.slot !== s.receiver) continue;
      if (handsOut(p, b.x, b.y, b.z)) continue;
      const hit = bodyHit(p, b.x, b.y, b.z);
      if (hit && (!first || hit[3] > first[1][3])) first = [p, hit];
    }
    if (!first) return;
    // a man who sees it coming at him (the man a pass is thrown to watched it thrown; anyone
    // else once he has reacted to the throw, or to the ball coming loose), facing it and free
    // to, gets his hands to one that gets to his body: a pass as clean as his hands are near it
    // (`passHands`, hoops-odds.ts fumbles), a loose ball or a miss as his hands land on it
    // (`touch`); only one he couldn't see comes off him
    const [p] = first,
      passer = s.passer >= 0 ? s.players[s.passer] : null,
      facing = faces(p, b.x, b.z),
      free = facing && K.free(p, MOVES);
    if (b.state === 'pass' && passer && p !== passer) {
      // (the man it is thrown to takes it into his body as into his hands, turned to it or not)
      if (p.slot === s.receiver) return this.passHands([p]);
      // (a defender's hands that land off it altogether leave it to come off his body)
      if (free && (p.slot === s.receiver || this.seesPass(p))) {
        this.passHands([p]);
        if (b.state !== 'pass') return;
      }
    }
    // (a miss off the iron every man has watched since the shot went up; a ball knocked loose
    // is seen a reaction after)
    if (
      free &&
      ((b.state === 'rim' && !s.shot?.open) ||
        (b.state === 'loose' && s.loosed >= 0 && (s.tick - s.loosed) * TICK > B.reactionOf(p)))
    ) {
      const deep =
        this.closest(p) -
        this.handMissOf(
          p,
          Math.max(s.loosed, p.since),
          b.state === 'rim' ? O.boardSkill(p.team === s.possession) : 'keep',
        );
      if (deep > -BALL_RADIUS) {
        if (deep >= 0) return this.secure(p);
        this.touched(p.slot);
        return this.loose(this.offHand(p, deep));
      }
    }
    this.offBody(...first);
  }
  /** The ball off a man's body (`n`: out of him through where it touched, and how far in it
   *  is): it bounces off, the body giving; a pass or a shot it stops is over. */
  private offBody(p: Player, _hit: [number, number, number, number]) {
    const s = this.s,
      b = s.ball,
      // (where its way this tick met him: `touchAt`)
      t = touchAt(
        p,
        p.x,
        p.z,
        b.x - b.vx * TICK,
        b.y - b.vy * TICK,
        b.z - b.vz * TICK,
        b.x,
        b.y,
        b.z,
      ),
      o = offBodyBall(t[0], t[1], t[2], b.vx, b.vy, b.vz, t[3], t[4], t[5], t[6]),
      v: [number, number, number] = [o[3], o[4], o[5]];
    b.x = o[0];
    b.y = o[1];
    b.z = o[2];
    const passer = b.state === 'pass' && s.passer >= 0 ? s.players[s.passer] : null,
      shot = b.state === 'shot' ? s.shot : null;
    // a pass off a man of theirs is his deflection; off one of the passer's own, the passer's
    // turnover if the other team comes up with it
    if (passer)
      s.poke = { by: p.team !== passer.team ? p.slot : -1, on: s.passer, kind: 'bad-pass' };
    this.touched(p.slot);
    if (shot) {
      s.plan = null;
      // a fouled shooter's ball off a man: the whistle has the play, his free throws
      if (shot.foul >= 0) {
        shot.blocked = true;
        return this.shootingFoul(s.players[shot.by], shot, shot.points);
      }
      // off a defender it is blocked; off a teammate it is only a miss (it never got to the rim)
      if (p.team !== s.players[shot.by].team) shot.blocked = true;
      this.loose(v);
      this.tried(
        shot.blocked
          ? { t: 'block', by: p.slot, how: this.blockHow('body', p, s.players[shot.by]) }
          : { t: 'miss', by: shot.by },
      );
      return AI.shotUp(this);
    }
    this.loose(v);
  }
  /** How far off a man's hand lands going at a ball (hoops-odds.ts handMiss), drawn once for
   *  each go at it (`key`: the pass, the ball coming free, the reach) and kept through it. */
  private handMissOf(d: Player, key: number, k: Skill | 'catch') {
    const s = this.s,
      had = s.handMiss[d.slot];
    if (had && had[0] === key) return had[1];
    // (the man a pass is thrown to sees it all the way: a catch's error)
    const miss = k === 'catch' ? O.catchMiss(s.luck, d) : O.handMiss(s.luck, d, k);
    s.handMiss[d.slot] = [key, miss];
    return miss;
  }
  /**
   * A rebound tipped with his fingertips at the top of his jump: he can't hold it up there, so
   * he taps it out of the crowd, away from the nearest man of the other team, to come down where
   * he or a teammate can take it.
   */
  private tap(p: Player, deep: number) {
    const s = this.s,
      b = s.ball,
      [rx, rz] = this.rim(s.possession),
      near = this.nearestFoe(p),
      out = K.heading(b.x - rx, b.z - rz),
      away = near ? K.heading(p.x - near.x, p.z - near.z) : out,
      // half out from the rim, half away from him
      a = DM.atan2(DM.sin(out) + DM.sin(away), DM.cos(out) + DM.cos(away)),
      // the flick of his hand: as quick as his strength swings it (`TIP_SWING` an average man's),
      // as much of it into the ball as his hand is (its fingertips only so much)
      v =
        TIP_SWING *
        Math.sqrt(p.power / AVERAGE_POWER) *
        K.clamp(0.5 + deep / (2 * BALL_RADIUS), 0.5, 1);
    // or tipped on to a man of his near him: the safest of them, the one his team gets to where
    // it comes down with the most room on anyone of theirs (`roomTo`, rated runs: nothing raced)
    const at: [number, number, number] = [b.x, b.y, b.z],
      flick = (h: number): [number, number, number] => [DM.cos(h) * v, v * TIP_UP, DM.sin(h) * v],
      room = (h: number) => {
        const [x, z] = dropSpot(at, flick(h));
        return outAt(x, z) ? -Infinity : this.roomTo(p, p.team, x, z);
      };
    let way = a,
      most = room(a);
    for (const m of this.team(p.team)) {
      if (m === p) continue;
      const h = K.heading(m.x - b.x, m.z - b.z),
        ours = room(h);
      if (ours > most) [way, most] = [h, ours];
    }
    if (way !== a) this.stamp({ t: 'tip-pass', by: p.slot });
    this.publishHandContact(p);
    this.touched(p.slot);
    this.loose(flick(way), 'loose');
  }
  /** A save: his hands on a ball over the line in the air, thrown straight back in to a man of
   *  his (`saveVel`) before he comes down. */
  private saveBall(p: Player) {
    const b = this.s.ball;
    this.stamp({ t: 'save', by: p.slot });
    this.publishHandContact(p);
    this.touched(p.slot);
    this.loose(this.saveVel(p, [b.x, b.y, b.z]), 'loose');
  }
  /** The throw back in on a save from `at`: to the man of his nearest it inside the lines, as he
   *  sees him, at his chest, thrown as a chest pass flies that far (`throwVel`, `airOf`); with
   *  nobody, back to the middle of the floor. */
  saveVel(p: Player, at: [number, number, number]): [number, number, number] {
    let to: Player | null = null,
      near = Infinity;
    for (const o of this.team(p.team)) {
      if (o === p) continue;
      const l = K.len(o.x - at[0], o.z - at[2]);
      if (!this.outside(o) && l < near) [to, near] = [o, l];
    }
    const tx = to ? to.x : 0,
      tz = to ? to.z : 0,
      l = K.len(tx - at[0], tz - at[2]),
      y = H.ANCHORS['two-hands-chest'].at[1] * ((to ?? p).height / AVERAGE_HEIGHT);
    return throwVel(p, 'chest-pass', at, [tx, y, tz], this.airOf('chest-pass', l, to ?? p, p));
  }
  /** Where his dribble hand meets the ball at the top of a bounce with him standing at (x, z):
   *  out in front on that hand's side. */
  private handTop(h: Player, x: number, z: number, hand: 'right' | 'left') {
    return K.anchorPoint({ ...h, x, z }, H.ANCHORS[`dribble-top-${hand}`].at, AVERAGE_HEIGHT);
  }
  /**
   * Where he wants the ball at the top of a bounce with him at (x, z): out in front on that
   * hand's side (`handTop`), or in the protecting dribble (`guard`) with a man of theirs close
   * to him there (as he sees him), at his hip on the side away from that man, his body between
   * them (the drive's forecast, `stopped`, has it there too), each man where he will be going
   * on as he is `ahead` seconds from now, when the bounce gets there.
   */
  private dribbleTopAt(
    h: Player,
    x: number,
    z: number,
    hand: 'right' | 'left',
    guard = false,
    ahead = 0,
  ) {
    if (!guard) return this.handTop(h, x, z, hand);
    // A person's crossover decides the hand. Keep a low bounce under that hand even if
    // the defender has changed sides since it was put on the floor.
    if (h.controlled || h.dribble?.transfer)
      return K.anchorPoint(
        { ...h, x, z },
        [0.14, PROTECT_TOP, (hand === 'right' ? 1 : -1) * DRIBBLE_HIP[2]],
        AVERAGE_HEIGHT,
      );
    const [ox, oz, l] = this.nearestSeen(h, x, z, ahead);
    if (l < 1e-6) return this.handTop(h, x, z, hand);
    const k = h.height / AVERAGE_HEIGHT;
    return [
      x - ((ox - x) / l) * DRIBBLE_HIP[2] * k,
      h.y + PROTECT_TOP * k,
      z - ((oz - z) / l) * DRIBBLE_HIP[2] * k,
    ] as [number, number, number];
  }
  /** The man of theirs nearest a point, as a man sees him going on as he is `ahead` seconds
   *  from now: where, and how far. */
  private nearestSeen(h: Player, x: number, z: number, ahead = 0): [number, number, number] {
    let ox = 0,
      oz = 0,
      l = Infinity;
    for (const d of this.s.players) {
      if (d.team === h.team) continue;
      // (going on as he is: the play's legs, `carried`)
      const [px, pz] = this.carried(d, ahead, ahead),
        m = K.len(px - x, pz - z);
      if (m < l) [ox, oz, l] = [px, pz, m];
    }
    return [ox, oz, l];
  }
  /**
   * His next bounce pushed with a hand now: as high as the dribble he wants (low and on the far
   * hip in the protecting dribble, `dribbleTopAt`), as long as that height and his speed make it
   * (`dribbleOf`), and pushed to that hand where his legs have him when it comes back up, given
   * (hoops-move.ts legsBy: his run carried on, stopped at his spot, inside his lines; `pushSpot`).
   */
  nextBounce(h: Player, hand: 'right' | 'left', guard = false) {
    const top = this.dribbleTopAt(h, h.x, h.z, hand, guard, dribbleOf(h).period * TICK)[1] - h.y,
      d = dribbleOf(h, K.speedOf(h), top, guard),
      at = legsBy(this.floor, h, d.period),
      [x, z] = this.pushSpot(h, hand, at[0], at[1], guard);
    return { ...d, top, x, z, guard };
  }
  /** Where a push of his dribble with a hand would send the ball (before his touch's miss): to
   *  that hand with him at (ax, az) when it comes back up, the ball beside him kept inside the
   *  lines (hoops-move.ts ballClear). */
  pushSpot(h: Player, hand: 'right' | 'left', ax: number, az: number, guard = false) {
    const ex = BASE - ballClear(h),
      ez = SIDE - ballClear(h),
      [x, , z] = this.dribbleTopAt(
        h,
        K.clamp(ax, -ex, ex),
        K.clamp(az, -ez, ez),
        hand,
        guard,
        dribbleOf(h).period * TICK,
      );
    return [x, z] as [number, number];
  }
  /**
   * The hand he dribbles with, given (no bounce of his worked out against their hands): the man
   * of theirs playing the ball (`ballMan`) within `PROTECT` has it in the hand away from him,
   * pounded low in the protecting dribble once he is within an arm's reach (hoops-ai.ts armOff);
   * nobody that near, the hand he has, out in front. A steal comes only from a rated reach
   * (`reachGoes`). A person's hand is his own to change (a crossover, hoops-controls.ts marked),
   * and a move on the dribble keeps it where the move has it until it is done (an in-and-out and
   * a hesitation in the hand it was in, a crossover across on its release).
   */
  pushHow(
    h: Player,
    now: 'right' | 'left',
    held = false,
  ): { hand: 'right' | 'left'; guard: boolean } {
    if (h.controlled) {
      const d = this.ballMan(h);
      const stance = !!((this.padOf(h)?.held ?? 0) & H.HOOPS_BUTTON.stance);
      const pressured = !!d && K.len(d.x - h.x, d.z - h.z) <= AI.armOff(d, h);
      return { hand: now, guard: stance || pressured };
    }
    if (AI.DRIBBLE_MOVES.includes(h.move) && !K.done(h, MOVES)) return { hand: now, guard: held };
    const d = this.ballMan(h);
    if (!d) return { hand: now, guard: false };
    const l = K.len(d.x - h.x, d.z - h.z);
    const [rx, , rz] = this.handTop(h, h.x, h.z, 'right'),
      [lx, , lz] = this.handTop(h, h.x, h.z, 'left');
    return {
      hand: K.len(rx - d.x, rz - d.z) >= K.len(lx - d.x, lz - d.z) ? 'right' : 'left',
      guard: l <= AI.armOff(d, h),
    };
  }
  /** The man of theirs he dribbles away from: of those within `PROTECT` of him (as he sees
   *  them), the man on him or the one doubling him first, else the nearest; null with none. */
  ballMan(h: Player): Player | null {
    let best: Player | null = null,
      near = Infinity,
      on = false;
    for (const o of this.s.players) {
      if (o.team === h.team) continue;
      const l = K.len(o.x - h.x, o.z - h.z);
      if (l > PROTECT) continue;
      const plays = this.guards(o, h) || this.s.double?.by === o.slot;
      if ((plays && !on) || (plays === on && l < near)) [best, near, on] = [o, l, plays];
    }
    return best;
  }
  /** Where a held ball will be `ahead` ticks from now: where his move's hands have it then, as
   *  the play puts a ball in hands (run.ts carry: its keyframes, a ball just taken eased in from
   *  where his hands met it), him where his legs have him then on his ratings (body.ts goneTo)
   *  and as far into his move, off the floor as high as its jump has him. Read once a tick for
   *  each man and how far ahead, whoever reads it. */
  heldBallAhead(m: Player, ahead: number): [number, number, number] {
    const s = this.s,
      key = m.slot * 256 + ahead;
    if (this.heldMemo.s !== s || this.heldMemo.tick !== s.tick)
      this.heldMemo = { s, tick: s.tick, at: new Map() };
    const had = this.heldMemo.at.get(key);
    if (had) return had;
    const b = s.ball,
      def = MOVES[m.move],
      g = B.goneTo(m, ahead * TICK),
      hang = K.hangOf(m, H.GRAVITY),
      // (his move's cursor then: a loop on by its ticks, a move on its own clock, held at its end)
      cursor =
        def.kind === 'loop'
          ? m.cursor + ahead
          : Math.min(
              def.ticks,
              K.cursorAt(def, K.timeAt(def, m.cursor, hang, m.rate) + ahead, hang, m.rate),
            ),
      man = {
        ...m,
        x: g[0],
        z: g[1],
        cursor,
        y: K.upIn(def, cursor) ? K.liftAt(def, cursor, H.GRAVITY, hang * hang) : m.y,
      },
      ball = { ...b };
    K.carry(ball, man, def, H.ANCHORS, AVERAGE_HEIGHT);
    const at: [number, number, number] = [ball.x, ball.y, ball.z];
    this.heldMemo.at.set(key, at);
    return at;
  }
  private heldMemo: {
    s: State | null;
    tick: number;
    at: Map<number, [number, number, number]>;
  } = { s: null, tick: -1, at: new Map() };
  /** Where a dribbled ball will be `ahead` ticks from now with the handler going on as he is
   *  (at `vx`, `vz`: as a defender sees him): on its way from his hand to where he pushed it,
   *  down to the floor and back up, and past this bounce at his hand where he will be. */
  dribbleAhead(h: Player, ahead: number, vx = h.vx, vz = h.vz): [number, number, number] {
    // (read once a tick for each man and how far ahead, as he is going, whoever reads it)
    if (vx !== h.vx || vz !== h.vz) return this.dribbleAt(h, ahead, vx, vz);
    const s = this.s,
      key = h.slot * 256 + ahead;
    if (this.dribbleMemo.s !== s || this.dribbleMemo.tick !== s.tick)
      this.dribbleMemo = { s, tick: s.tick, at: new Map() };
    let at = this.dribbleMemo.at.get(key);
    if (!at) this.dribbleMemo.at.set(key, (at = this.dribbleAt(h, ahead, vx, vz)));
    return at;
  }
  private dribbleMemo: {
    s: State | null;
    tick: number;
    at: Map<number, [number, number, number]>;
  } = { s: null, tick: -1, at: new Map() };
  private dribbleAt(h: Player, ahead: number, vx: number, vz: number): [number, number, number] {
    const b = this.s.ball,
      dt = ahead * TICK,
      d = b.state === 'dribble' && b.controller === h.slot ? h.dribble : null,
      t = d ? this.s.tick + ahead - d.push : 0;
    if (d && t <= d.period) return HB.dribblePoint(d, h.y + d.top, t);
    // (the man where his legs have him then, on his ratings, as he is going: body.ts goneTo;
    // as a defender sees him going another way, on at that)
    const own = vx === h.vx && vz === h.vz,
      g = own
        ? d && dribblePlantOf(h, b.controller)
          ? legsBy(this.floor, h, ahead)
          : B.goneTo(h, dt)
        : null,
      gx = g ? g[0] - h.x : vx * dt,
      gz = g ? g[1] - h.z : vz * dt;
    if (!d) return [b.x + gx, b.y, b.z + gz];
    const [x, y, z] = this.dribbleTopAt(h, h.x + gx, h.z + gz, d.hand, d.guard, dt),
      v = (t % d.period) / d.period,
      w = v < 0.5 ? 2 * v : 2 - 2 * v;
    return [x, y - (y - BALL_RADIUS) * w * w, z];
  }

  /** How far a ball at a point will be from the hand a reaching move puts out, `ahead` ticks from
   *  now, him going on as he is and turned to it (0 when it is in his hand's reach); Infinity
   *  when the man with it is in the way, so the arm would go through him. */
  /** How far short of the ball (metres, below 0 into it) his hand gets in a reach started now,
   *  the ball `ahead` ticks on at `at`; Infinity with the man's body in the way. */
  /**
   * The way a reach should turn him so its hand, not his chest, goes at the ball (the hand is off
   * to one side of the way he faces), from where his coast has him when it gets there.
   */
  reachAim(p: Player, move: string, at: readonly number[], ahead: number) {
    const r = MOVES[move].reach![0],
      v = K.speedOf(p),
      go = v > 1e-6 ? coastGo(p, v, ahead)[0] / v : 0;
    return K.heading(at[0] - p.x - p.vx * go, at[2] - p.z - p.vz * go) - DM.atan2(r.at[2], r.at[0]);
  }
  /** The way he faces when a reach started now gets its hand there: turned toward its aim
   *  (`reachAim`) only as far as he turns in that time (run.ts advance). */
  reachFacing(p: Player, move: string, at: readonly number[], ahead: number) {
    const most = p.turn * ahead * TICK,
      d = K.wrap(this.reachAim(p, move, at, ahead) - p.facing);
    return K.wrap(p.facing + K.clamp(d, -most, most));
  }
  reachGap(p: Player, move: string, at: [number, number, number], ahead: number, h?: Player) {
    const r = MOVES[move].reach?.[0];
    if (!r) return Infinity;
    // committed to the reach, he coasts (hoops-move.ts coastGo) and holds the way he turned
    const v = K.speedOf(p),
      go = v > 1e-6 ? coastGo(p, v, ahead)[0] / v : 0,
      k = p.height / AVERAGE_HEIGHT,
      px = p.x + p.vx * go,
      pz = p.z + p.vz * go,
      [hx, hz] = K.toWorld(px, pz, this.reachFacing(p, move, at, ahead), r.at[0] * k, r.at[2] * k),
      hy = p.y + r.at[1] * k;
    // his arm from the shoulder to the ball, against the man's body there
    if (
      h &&
      this.armThrough(p, h, at, px, pz, this.carried(h, ahead * TICK, ahead * TICK)[0], CARRIED[1])
    )
      return Infinity;
    return dist3(at[0] - hx, at[1] - hy, at[2] - hz) - r.radius * k - BALL_RADIUS;
  }
  /** Whether a reaching man's arm, from his shoulder over (`px`, `pz`) to the ball at `at`, goes
   *  through the body of the man with it, him at (`bx`, `bz`): no hand gets to it through him,
   *  in the reach he weighs (`reachGap`) or the one he makes (`contact`). */
  private armThrough(
    p: Player,
    h: Player,
    at: [number, number, number],
    px: number,
    pz: number,
    bx: number,
    bz: number,
  ) {
    const sy = shoulder(p)[1],
      dx = at[0] - px,
      dz = at[2] - pz,
      flat = dx * dx + dz * dz,
      u = flat > 1e-9 ? ((bx - px) * dx + (bz - pz) * dz) / flat : 0;
    return (
      u > 0 &&
      u < 1 &&
      K.len(px + dx * u - bx, pz + dz * u - bz) < h.radius &&
      sy + (at[1] - sy) * u < h.y + h.height
    );
  }
  /** Whether his hands are still out for a ball next tick: his move's reach live then, or his
   *  arm, out whatever he is doing (`gripAt`). */
  private outNext(p: Player) {
    const def = MOVES[p.move];
    return (
      !def.reach?.length || def.reach.some((r) => p.cursor + 1 >= r.from && p.cursor + 1 <= r.to)
    );
  }
  /** How deep his hands are into the ball: how far inside his reach the ball's middle is (his
   *  move's reach, or for a move without one his arm at full stretch from the shoulder). */
  private grip(p: Player) {
    const b = this.s.ball;
    return this.gripAt(p, b.x, b.y, b.z);
  }
  /** How far his hands get into a ball at a point. */
  gripAt(p: Player, bx: number, by: number, bz: number) {
    const def = MOVES[p.move];
    // (a swing at a shot: his arm at full stretch from the shoulder to it, `swingHand`)
    if (!def.reach?.length || swinging(p)) {
      const [sx, sy, sz] = shoulder(p);
      return p.arm - dist3(bx - sx, by - sy, bz - sz);
    }
    const k = p.height / AVERAGE_HEIGHT;
    let best = -Infinity;
    for (const r of def.reach) {
      const [x, y, z] = K.anchorPoint(p, r.at, AVERAGE_HEIGHT, p.dir);
      best = Math.max(best, r.radius * k - dist3(bx - x, by - y, bz - z));
    }
    return best;
  }
  /**
   * How far his hands get into a ball in the air at its closest to them: the ball's flight over
   * the next ticks against where his hands are, until it starts away from them (`CLOSING`). The
   * first tick it is in reach is wherever the tick happened to fall; how squarely hand meets ball
   * is the closest it comes.
   */
  private closest(p: Player) {
    const s = this.s,
      b = s.ball;
    if (!b.flight) return this.grip(p);
    return this.deepIn(p, (k) => (k === 0 ? [b.x, b.y, b.z] : K.arcAt(b, s.tick + k)), 0);
  }
  /** How deep a man's hands (`p` where he is, in his move) get into a ball on its way: from its
   *  point `i0` (`at`, its point each tick) on over the ticks after as it keeps coming at them,
   *  the deepest, until it starts away from them (`CLOSING`), up to its point `last`. The play's
   *  (`closest`) and every read's of a man's hands on a pass. */
  deepIn(
    p: Player,
    at: (i: number) => readonly [number, number, number] | readonly number[],
    i0: number,
    last = Infinity,
  ) {
    let [x, y, z] = at(i0),
      best = this.gripAt(p, x, y, z);
    for (let i = i0 + 1; i <= Math.min(last, i0 + CLOSING); i++) {
      [x, y, z] = at(i);
      const g = this.gripAt(p, x, y, z);
      if (g <= best) break;
      best = g;
    }
    return best;
  }
  /** Whether a man's chest is square to a ball at a point: both hands to it, not one reaching. */
  private squareTo(p: Player, bx: number, by: number, bz: number) {
    const chest = K.anchorPoint(p, H.ANCHORS['two-hands-chest'].at, AVERAGE_HEIGHT);
    return K.len(chest[0] - bx, chest[2] - bz) < SQUARE_XZ && Math.abs(chest[1] - by) < SQUARE_Y;
  }
  /** Hands on a pass: each man's hands land off where he puts them by his error (drawn once for
   *  the pass; the man it is thrown to sees it all the way, a catch's error) and hold it if they
   *  get far enough onto it for how hard it comes, square to it or only reaching (hoops-odds.ts
   *  snagNeed), the same for the man it is thrown to as for a defender; a piece of it comes off
   *  his hand, and hands that miss it altogether leave it to go on. */
  private passHands(on: Player[]) {
    const s = this.s,
      b = s.ball,
      passer = s.players[s.passer],
      r = on.find((p) => p.slot === s.receiver) ?? on.find((p) => p.team === passer.team),
      speed = dist3(b.vx, b.vy, b.vz),
      // how far each man's hands get into it, each landing off where he puts them by his own
      // error: a defender's at it the same moment as the man it is thrown to, the hands deeper
      // into it have it
      into = (p: Player) =>
        this.closest(p) - this.handMissOf(p, s.passTick, p === r ? 'catch' : 'steal'),
      // (his hands went to it: as far into it as a catch takes, `pulls`)
      mine = r ? (r.slot === s.receiver ? Math.max(0, into(r)) : into(r)) : -Infinity,
      // (a defender's fingertips short of its middle leave it going on, `TIP_DEPTH`)
      d = on.find((p) => p.team !== passer.team && into(p) > Math.max(mine, TIP_DEPTH)),
      hands = d ?? r;
    if (!hands) return;
    // the man it is thrown to, no hand of theirs deeper into it, catches it, turned to it or not
    // (he turns as he takes it): only his ball security drops one, a single roll
    // (`dropChance`); a teammate it gets to instead takes it the same
    if (hands === r) {
      if (!K.chance(s.luck, O.dropChance(r))) return this.secure(r);
      s.poke = { by: -1, on: r.slot, kind: 'lost-ball', how: 'drop', move: r.move, at: s.tick };
      this.touched(r.slot);
      return this.loose(this.offHand(r, 0));
    }
    const depth = into(hands);
    if (depth <= -BALL_RADIUS) return;
    if (hands === d && !s.jumpTap)
      s.poke = {
        by: d.slot,
        on: passer.slot,
        kind: 'bad-pass',
        how: 'tip',
        move: d.move,
        at: s.tick,
      };
    // (for the book: how his hand got to it, `steal`)
    if (hands === d)
      this.passTouch = {
        by: d.slot,
        move: d.move,
        depth: Math.round(depth * 100) / 100,
        need: Math.round(O.snagNeed(speed, this.squareTo(d, b.x, b.y, b.z)) * 100) / 100,
        saw: this.seesPass(d),
        after: Math.round((s.tick - s.passTick) * TICK * 100) / 100,
        guards: this.guards(d, s.players[s.receiver] ?? passer)
          ? 'catcher'
          : this.guards(d, passer)
            ? 'passer'
            : 'other',
        // (where he and the ball are as his hand gets to it, how he is going and what his legs
        // are asked, and how long he has been in the move he is in)
        at: [r2(d.x), r2(d.z)],
        ball: [r2(b.x), r2(b.y), r2(b.z)],
        v: [r2(d.vx), r2(d.vz)],
        want: [r2(d.want?.[0] ?? 0), r2(d.want?.[1] ?? 0)],
        since: s.tick - d.since,
        why: d.boardWhy ?? '',
      };
    if (depth >= O.snagNeed(speed, this.squareTo(hands, b.x, b.y, b.z))) return this.secure(hands);
    // a piece of it: it comes off his hand the way a ball bounces off one, harder the more of it
    // he got
    if (hands === d && d.y < 0.05 && MOVES[d.move].kind === 'loop') {
      const [, side] = K.toLocal(b.x - d.x, b.z - d.z, d.facing);
      K.start(d, MOVES, 'deflect', s.tick, { dir: side > 0 ? 1 : -1, force: true });
    }
    if (hands === d) this.publishHandContact(d);
    // (the man it was thrown to, or a teammate it got to instead: it got away from him, his
    // lost ball)
    if (hands !== d)
      s.poke = {
        by: -1,
        on: hands.slot,
        kind: 'lost-ball',
        how: 'off-hands',
        move: hands.move,
        at: s.tick,
      };
    this.touched(hands.slot);
    return this.loose(this.offHand(hands, depth));
  }
  /**
   * A ball that comes off a hand that got a piece of it (`depth` short of its middle, down to a
   * ball's radius off): it bounces off the hand like off any surface, its speed into the hand
   * coming back by a little and the rest going on, the more of it the hand got the more it turns.
   */
  private offHand(d: Player, depth: number): [number, number, number] {
    const b = this.s.ball,
      [hx, hy, hz] = this.handPoint(d),
      o = offHandBall(b.x, b.y, b.z, b.vx, b.vy, b.vz, hx, hy, hz, depth);
    return [o[3], o[4], o[5]];
  }
  /**
   * He has it: the ball goes to his hands and everything that follows from who has it now (the
   * catch, a rebound, a steal, a turnover, the clocks).
   */
  private secure(p: Player) {
    const s = this.s,
      b = s.ball,
      wasPass = b.state === 'pass',
      wasBoard = b.state === 'rim' || b.state === 'loose';
    const anchor = wasPass || p.y <= 0.3 ? 'two-hands-chest' : 'overhead';
    K.attach(b, p, anchor, AVERAGE_HEIGHT);
    if (wasPass || wasBoard)
      this.recordBallAction(
        p,
        wasPass ? 'catch' : 'recovery',
        'secure',
        K.anchorPoint(p, H.ANCHORS[anchor].at, AVERAGE_HEIGHT, p.dir),
      );
    p.gather = gatherOf(p);
    p.picked = false;
    this.touched(p.slot);
    const turnover = p.team !== s.possession;
    if (wasPass) {
      // (for the book: where the man it was thrown to caught it against where it was led and
      // thrown, and how his run to it went)
      const tr = this.passTrack;
      if (tr && tr.to === p.slot)
        this.note({
          t: 'caught',
          by: p.slot,
          after: s.tick - tr.tick,
          at: [r2(p.x), r2(p.z)],
          offLead: r2(K.len(p.x - tr.lead[0], p.z - tr.lead[1])),
          offAim: r2(K.len(p.x - tr.aim[0], p.z - tr.aim[1])),
          ...this.trackBook(p),
        });
      this.passTrack = null;
      if (turnover && s.poke && !s.jumpTap) this.steal(p, s.players[s.poke.on], s.poke.kind);
      s.poke = null;
      this.gain(p);
      s.pushes = 0;
      this.inPlay();
      s.shotClockRuns = true;
      s.receiver = -1;
      // the catch is his first look: a shooter ready for it lets it go off the catch
      p.think = s.tick + 1;
      if (!turnover) AI.caught(this, p);
      // caught in the air for the alley-oop: it goes straight down
      if (p.move === 'dunk-alley-oop' && !turnover) {
        s.oop = false;
        this.commitShot(p);
      }
      return;
    }
    if (!wasBoard) return;
    const offensive = p.team === s.possession;
    if (s.shot && (s.shot.rim || s.shot.blocked)) {
      // a missed or blocked shot: a full clock for the defense; the offense gets 20 seconds off
      // the ring in its front court (a full clock in its back court), and whatever was left off
      // a block, an air ball or the glass alone
      this.credit(p, offensive ? T.ORB : T.DRB);
      const [rx, rz] = this.rim(s.possession);
      this.stamp({
        t: 'rebound',
        by: p.slot,
        offensive,
        from: Math.round(K.len(p.x - rx, p.z - rz) * 10) / 10,
        move: p.move,
        // (where he has it, how high his feet are, how fast he is going each way (m/s), how far
        // inside the nearest line he is, and the spot his legs were taking him to)
        ...this.bodyBook(p),
        near: [
          s.players.filter((q) => q !== p && q.team === p.team && K.len(q.x - p.x, q.z - p.z) < 1.5)
            .length,
          s.players.filter((q) => q.team !== p.team && K.len(q.x - p.x, q.z - p.z) < 1.5).length,
        ],
        // (boxed out as it came to the iron; and the ticks box outs on him started, if any did)
        boxed: s.shot.boxed.includes(p.slot),
        boxOn: s.shot.boxOns.filter((k) => k[0] === p.slot).map((k) => k[1]),
        // (each fight for the spot rolled on the shot: going to the glass, boxing, got round)
        rounds: s.shot.rounds,
        // (his rebounding and his height, and each of theirs near him: his board skill, height)
        his: [p.skill[O.boardSkill(offensive)], Math.round(p.height * 100) / 100],
        rivals: s.players
          .filter((q) => q.team !== p.team && K.len(q.x - p.x, q.z - p.z) < 1.5)
          .map((q): [number, string, number, number, number] => [
            q.slot,
            q.move,
            Math.round(q.y * 100) / 100,
            q.skill[O.boardSkill(!offensive)],
            Math.round(q.height * 100) / 100,
          ]),
      });
      if (offensive) {
        // the try ended team control: control starts again here, a new ten-second count in the
        // backcourt and nothing over and back about getting it there
        s.poss.since = s.tick;
        s.poss.front = this.inFront(p.team, p.x) ? s.tick : -1;
        s.frontTouch = '';
        AI.reset(this);
      }
      s.shotClock = !offensive
        ? H.SHOT_CLOCK * TICK_HZ
        : s.shot.iron
          ? (this.inFront(p.team, p.x) ? ORB_CLOCK : H.SHOT_CLOCK) * TICK_HZ
          : s.shotClock;
    }
    if (s.poke) {
      // a ball knocked loose: a steal and a turnover once the defense comes up with it; a ball
      // he lost on his own is his turnover alone
      const on = s.players[s.poke.on];
      if (s.poke.by < 0) {
        if (p.team !== on.team) {
          this.credit(on, T.TOV);
          this.stamp({ t: 'turnover', by: on.slot, kind: s.poke.kind });
        }
      } else if (p.team === s.players[s.poke.by].team)
        this.steal(s.players[s.poke.by], on, s.poke.kind);
      // (got back by his own team: no turnover, in the book as theirs)
      if (p.team === on.team)
        this.stamp({ t: 'recover', by: p.slot, on: on.slot, kind: s.poke.kind });
      s.poke = null;
    }
    s.shotClockRuns = true;
    this.inPlay();
    this.gain(p);
    if (offensive) s.boarder = p.slot;
    s.receiver = -1;
    s.passer = -1;
    s.plan = null;
    p.think = s.tick + AI.readEvery(p);
    // back up with it from the air: in both hands and laid in on the way down, or tipped
    if (offensive && p.move === 'putback') this.commitShot(p);
    else if (offensive && p.move === 'tip-in') {
      this.publishHandContact(p);
      this.commitShot(p);
      this.release(p);
    }
  }

  /** A pass nobody's hands got to: a loose ball that is the passer's turnover if the other team
   *  comes up with it (or out of bounds off nobody else). */
  private passGone() {
    const s = this.s;
    if (s.jumpTap) return;
    if (!s.poke && s.passer >= 0) s.poke = { by: -1, on: s.passer, kind: 'bad-pass' };
  }

  /** The ball is in play off the inbound: the game clock starts. */
  private inPlay() {
    const s = this.s;
    if (s.phase !== 'set') return;
    s.phase = 'live';
    if (!s.clockRuns) s.startedAt = s.clock;
    s.clockRuns = true;
    s.inboundAt = -1;
    s.inPlay = null;
    // the ten-second count and the press start with the touch, carrying on from where it stood
    // when the same team throws in from its own backcourt
    s.poss.since = s.tick - K.ticksOf(s.u.backcourt ?? 0);
  }

  /** A team gains the ball: possession and its attack follow the holder. */
  private gain(p: Player) {
    const s = this.s;
    // the first team to have it off the opening tip: the other one gets the arrow
    if (s.jumpTap) {
      s.jumpTap = false;
      s.tipped = p.team;
    }
    if (s.possession !== p.team) {
      s.possession = p.team;
      // in play: off a shot of theirs (the board), or taken off them; otherwise a dead ball
      s.from = s.phase !== 'live' ? 'dead' : s.shot ? 'board' : 'steal';
      if (s.phase === 'live') s.gained = p.team;
      s.shotClock = H.SHOT_CLOCK * TICK_HZ;
      s.passes = 0;
      s.drive = -1;
      s.helping = {};
      s.screens = [];
      AI.newPossession(this, p.team, true);
    }
    s.shot = null;
    s.boarder = -1;
  }

  /**
   * The shot leaves his hands. Every defender's hand is where his body put it, landing off where
   * he put it by his own error (hoops-odds.ts handMiss): the deepest past the middle of the ball a
   * block, on the ball short of that a fingertip that pushes the shot off its line, off it nothing; the
   * hands near it are the contest. Contact on the way up is the referee's (`shooting`). His
   * release error is drawn from his spread (hoops-odds.ts shotRelease) and the ball flies: what it
   * does is the make or the miss.
   */
  private release(p: Player) {
    const s = this.s,
      b = s.ball,
      shot = s.shot!,
      kind = this.shotKind(p.move, shot.points === 3),
      men: [number, number, number][] = [],
      look = this.contest(p, b.x, b.y, b.z, kind, true, men);
    // the shot clock runs on while it is in the air: it goes back only if it hits the ring
    if (look.by) shot.contestedBy = look.by.slot;
    const r2 = (v: number) => Math.round(v * 100) / 100,
      book = (went?: {
        chance: number;
        body: number;
        dribble: number;
        knock: number;
        steady: number;
        tip: number;
      }) =>
        this.stamp({
          t: 'contest',
          by: p.slot,
          on: look.by?.slot ?? -1,
          cover: r2(look.c),
          // (each man's body on him and hands on it, as it goes)
          hands: men.map(([slot, press, hand]) => [slot, r2(press), r2(hand)]),
          jumps: this.jumpsAt(p).map(
            ([slot, call, a, b, c, d, e, f]) =>
              [slot, call, r2(a), r2(b), r2(c), r2(d), r2(e), r2(f)] as const,
          ) as [number, string, number, number, number, number, number, number][],
          ...(went ? { went } : {}),
        });
    // a person who held on past his set point let go as the shot went: late, timed like any other
    // (the shot what it is before any hand gets to it)
    const m = s.meter;
    if (m?.by === p.slot && m.at < 0) {
      m.at = s.tick;
      m.grade = P.grade(m, s.tick);
      shot.timing = m.grade;
      this.stamp({ t: 'release', by: p.slot, grade: m.grade });
    }
    shot.kind = kind;
    // every hand on it lands where it lands; the one deepest on the ball is the one that has it
    let push: [number, number, number] | null = null;
    if (shot.foul < 0) {
      const on: [Player, number][] = [];
      for (const d of s.players) {
        if (d.team === p.team || !this.handOn(d, p, true)) continue;
        shot.swiped.push(d.slot);
        on.push([d, this.grip(d) - O.handMiss(s.luck, d, 'block')]);
      }
      let top: [Player, number] | null = null;
      for (const h of on) if (!top || h[1] > top[1]) top = h;
      if (top && top[1] >= 0) return (book(), this.blockShot(top[0], p));
      for (const [d, depth] of on) if (depth > -BALL_RADIUS) push = this.tipOn(d, depth, push);
    }
    const moment = this.momentOf(
      p,
      p.move,
      kind,
      [b.x, b.y, b.z],
      K.speedOf(p),
      look,
      shot.offDribble,
      P.offTop(s.meter, p.slot),
      shot.knock,
    );
    // (for the book: the shot as it goes, read as the look reads one)
    book({
      chance: r2(O.shotChance(p, moment)),
      body: r2(moment.body),
      dribble: moment.offDribble ? 1 : 0,
      knock: r2(moment.knock),
      steady: r2(moment.steady),
      tip: push ? 1 : 0,
    });
    this.shootBall(p, O.shotRelease(p, moment), push);
    // what the ball does is what counts
    shot.make = s.plan!.made >= 0;
    AI.shotUp(this);
    // (for the book: every man as it goes up)
    shot.upAt = s.tick;
    this.note({ t: 'up', men: this.boardMen(), ball: this.boardBall() });
  }
  /**
   * For the book, as a shot leaves his hands: every man of theirs who made a call at it or is in a
   * swing at it, with his call (`onShot`), how late his hand gets to the middle of his swing (s;
   * negative: it got there before the release), how far his feet are from the shooter's (m), how
   * high he is off the floor (m), how deep his hand gets into the ball (m; negative: short of its
   * middle, short of `-BALL_RADIUS` off it), how far his hand is from the shooter's arm (m, 0 on
   * it) and the gap between the two bodies where he comes down (m; 0 on him).
   */
  private jumpsAt(p: Player): [number, string, number, number, number, number, number, number][] {
    const s = this.s,
      b = s.ball,
      [sx, sy, sz] = shoulder(p),
      [hx, hy, hz] = this.shootingHand(p),
      out: [number, string, number, number, number, number, number, number][] = [];
    for (const d of s.players) {
      if (d.team === p.team) continue;
      const mine = d.onShot?.man === p.slot,
        up = SWATS.includes(d.move);
      if (!mine && !up) continue;
      const def = MOVES[up ? d.move : (d.rise?.move ?? 'contest')],
        r = def.reach![0],
        hang = K.hangOf(d, GRAVITY),
        mid = K.timeAt(def, (r.from + r.to) / 2, hang),
        late = up
          ? (mid - K.timeAt(def, d.cursor, hang)) * TICK
          : d.rise
            ? (d.rise.at - s.tick + mid) * TICK
            : NaN,
        air =
          up && def.markers?.land !== undefined
            ? (K.timeAt(def, def.markers.land, hang) - K.timeAt(def, d.cursor, hang)) * TICK
            : 0,
        land =
          K.len(d.x + d.vx * air - (p.x + p.vx * air), d.z + d.vz * air - (p.z + p.vz * air)) -
          d.radius -
          p.radius;
      let arm = Infinity;
      for (const k of ARM_POINTS)
        arm = Math.min(
          arm,
          handGap(d, hx + (sx - hx) * k, hy + (sy - hy) * k, hz + (sz - hz) * k, ARM_WIDTH),
        );
      out.push([
        d.slot,
        mine ? (d.onShot!.call ?? 'none') : 'swing',
        late,
        K.len(d.x - p.x, d.z - p.z),
        d.y,
        this.gripAt(d, b.x, b.y, b.z),
        arm,
        Math.max(0, land),
      ]);
    }
    return out;
  }
  /** A fingertip `depth` short of the middle of a shot (hoops-odds.ts tipPush): the push his hand
   *  gives it, from his hand through the ball, added to any other. */
  private tipOn(
    d: Player,
    depth: number,
    push: [number, number, number] | null,
  ): [number, number, number] {
    this.publishHandContact(d);
    const b = this.s.ball,
      [hx, hy, hz] = this.handPoint(d),
      l = dist3(b.x - hx, b.y - hy, b.z - hz) || 1,
      v = O.tipPush(depth),
      [px, py, pz] = push ?? [0, 0, 0];
    return [px + ((b.x - hx) / l) * v, py + ((b.y - hy) / l) * v, pz + ((b.z - hz) / l) * v];
  }
  /** Where his reaching hand is: the point of his move's reach nearest the ball (his shoulder's
   *  stretch toward it for a move without one). */
  /** Whether the ball is still in his reach and going away from his hand (just off it). */
  private leaving(p: Player) {
    const b = this.s.ball;
    if (this.grip(p) <= -BALL_RADIUS) return false;
    return goingFrom(p, this.handPoint(p), b.x, b.y, b.z, b.vx, b.vy, b.vz);
  }
  private handPoint(d: Player): [number, number, number] {
    const b = this.s.ball;
    return handPointOf(d, b.x, b.y, b.z);
  }
  /**
   * A shot as it goes up (hoops-odds.ts ShotMoment): let go from `from` with his body going
   * `vel`, against the hands in his look, off the dribble or set, his timing, the knock a contact
   * put into his arm and his balance. A flat lay goes off the glass when it goes in off it more for him.
   */
  momentOf(
    p: Player,
    move: string,
    kind: O.ShotKind,
    from: [number, number, number],
    vel: number,
    look: { c: number; by: Player | null; on: number },
    offDribble: boolean,
    off: number,
    knock: number,
  ): O.ShotMoment {
    const [rx, rz] = this.rim(p.team),
      m: O.ShotMoment = {
        kind,
        from,
        rim: [rx, rz],
        arc: this.shotArc(move, kind, from[1], K.len(rx - from[0], rz - from[2])),
        loft: this.loftOf(move, kind),
        bank: false,
        body: vel,
        contest: look.c,
        by: look.by,
        on: look.on,
        offDribble,
        off,
        timed: this.s.meter?.by === p.slot,
        knock,
        // (on his feet his release is his own; only a man stumbling has less of it: body.ts
        // steadiness, as `ShotMoment.steady` reads)
        steady: B.steadiness(p),
        move,
      };
    // a shot laid up flat he puts off the glass when it goes in off it more for him, as he lets
    // it go from there (every other shot has the loft to drop in over the ring)
    if (m.loft === 0 && kind !== 'dunk') {
      const rel = O.shotRelease(p, m);
      m.bank = HB.makeChance(from, m.rim, { ...rel, bank: true }) > HB.makeChance(from, m.rim, rel);
    }
    return m;
  }
  /** How far over the flattest arc a shot goes up, as his move lofts it (`LOFT`), or a dunk
   *  thrown down (hoops-ball.ts DUNK). */
  loftOf(move: string, kind: O.ShotKind) {
    return kind === 'dunk' ? HB.DUNK : (LOFT[move] ?? JUMPER_LOFT);
  }
  /** The angle a shot goes up at, degrees (hoops-ball.ts arcOf, at its loft). */
  shotArc(move: string, kind: O.ShotKind, y: number, across: number) {
    return HB.arcOf(this.loftOf(move, kind), y, across);
  }
  /** Lets the ball go on its flight from where it is: his release error drawn from his spread
   *  (`rel`), a fingertip's push on it (`push`), and the ball does what it does. */
  private shootBall(p: Player, rel: HB.Release, push: [number, number, number] | null = null) {
    const s = this.s,
      b = s.ball,
      [rx, rz] = this.rim(p.team),
      plan = HB.shotFlight(s.luck, [b.x, b.y, b.z], [rx, rz], rel, push);
    if (s.shot)
      s.shot.went = {
        from: [b.x, b.y, b.z],
        arc: rel.arc,
        loft: rel.loft,
        bank: rel.bank,
        long: rel.long,
        wide: rel.wide,
      };
    const releaseAnchor = b.anchor;
    this.launch(plan.path, plan.m, plan.path.length / 3 - 1, 'shot');
    this.recordBallAction(
      p,
      'shot',
      'flight',
      [rx, H.RIM_HEIGHT, rz],
      -1,
      b.flight?.from,
      releaseAnchor,
    );
    b.controller = -1;
    s.plan = {
      rim: plan.rimAt >= 0 ? s.tick + plan.rimAt : -1,
      ring: plan.ringAt >= 0 ? s.tick + plan.ringAt : -1,
      made: plan.madeAt >= 0 ? s.tick + plan.madeAt : -1,
      short: plan.shortAt >= 0 ? s.tick + plan.shortAt : -1,
      at: s.tick,
    };
  }
  /** A shot touched on its way: it flies on from where it is with the push added (`tipOn`), and
   *  does what the ball does. */
  private reflyShot(push: [number, number, number]) {
    const s = this.s,
      b = s.ball,
      plan = HB.flyShot([b.x, b.y, b.z], [b.vx + push[0], b.vy + push[1], b.vz + push[2]]);
    this.launch(plan.path, plan.m, plan.path.length / 3 - 1, 'shot');
    s.plan = {
      rim: plan.rimAt >= 0 ? s.tick + plan.rimAt : -1,
      ring: plan.ringAt >= 0 ? s.tick + plan.ringAt : -1,
      made: plan.madeAt >= 0 ? s.tick + plan.madeAt : -1,
      short: plan.shortAt >= 0 ? s.tick + plan.shortAt : -1,
      at: s.plan?.at ?? s.tick,
    };
    s.shot!.make = plan.madeAt >= 0;
  }
  /** A hand got the ball on its way: it goes back out the way it came, knocked down. */
  private blockShot(d: Player, p: Player) {
    const s = this.s,
      b = s.ball,
      shot = s.shot!;
    // a man already fouled: the ball is knocked away but the whistle has the play, his free
    // throws (a fouled miss is no try, and no block)
    if (shot.foul >= 0) {
      shot.blocked = true;
      s.plan = null;
      return this.shootingFoul(p, shot, shot.points);
    }
    // the ball as it was going (on its way out of his hand, its launch toward the rim on the arc
    // his shot goes up on) comes off the hand, and the swat sends it on from his hand through it
    if (!b.flight) {
      const [rx, rz] = this.rim(p.team),
        across = K.len(rx - b.x, rz - b.z) || 1,
        [vh, vy] = HB.shotVel(
          across,
          H.RIM_HEIGHT - b.y,
          this.shotArc(p.move, this.shotKind(p.move, shot.points === 3), b.y, across),
        );
      b.vx = ((rx - b.x) / across) * vh;
      b.vz = ((rz - b.z) / across) * vh;
      b.vy = vy;
    }
    const [hx, hy, hz] = this.handPoint(d),
      l = dist3(b.x - hx, b.y - hy, b.z - hz) || 1,
      swat = O.tipPush(0),
      [vx, vy, vz] = this.offHand(d, 0);
    shot.blocked = true;
    s.plan = null;
    this.publishHandContact(d);
    this.touched(d.slot);
    this.loose([
      vx + ((b.x - hx) / l) * swat,
      vy + ((b.y - hy) / l) * swat,
      vz + ((b.z - hz) / l) * swat,
    ]);
    this.tried({ t: 'block', by: d.slot, how: this.blockHow('hand', d, p) });
    AI.shotUp(this);
  }
  /**
   * Contact on a shooter, from his gather until he lands: a body run into him (body.ts hits) or a
   * hand that came down on his arm. The referee calls what he sees (hoops-odds.ts whistle).
   */
  /** The whistle on a man for fouling a shooter: the shot plays on (free throws, or one after a
   *  make); the fouler's arm comes through him if his feet are on the floor. */
  private callShootingFoul(d: Player, p: Player) {
    const s = this.s,
      shot = s.shot!;
    shot.foul = d.slot;
    const missed = shot.tried;
    shot.tried = null;
    // the game clock stops at the whistle; the shot plays out
    s.clockRuns = false;
    this.stamp({ t: 'foul', by: d.slot, on: p.slot, kind: 'shooting' });
    p.fouled = true;
    if (d.y < 0.05) K.start(d, MOVES, 'shooting-foul', s.tick, { partner: p.slot, force: true });
    // still in the air after the shot already missed (off the iron, short or blocked): a fouled
    // miss is no field goal try (nor a block), and his free throws come now
    if (missed) this.shootingFoul(p, shot, shot.points);
    // still in the air after it went in: the and-one
    else if (s.made?.by === p.slot && s.next?.restart === 'after-make') {
      s.made.kind = 'and-one';
      this.stamp({ t: 'and-one', by: p.slot });
      this.shootingFoul(p, shot, 1);
    }
  }
  private shooting(p: Player) {
    const s = this.s,
      shot = s.shot,
      b = s.ball;
    if (!shot || shot.by !== p.slot || shot.foul >= 0) return;
    // his shooting arm, from his hand back toward his shoulder: the ball in it until it goes,
    // then the hand up where his shot let it go, following through
    const [sx, sy, sz] = shoulder(p),
      [hx, hy, hz] = this.shootingHand(p);
    for (const d of s.players) {
      if (d.team === p.team) continue;
      const pair = Math.min(p.slot, d.slot) * 16 + Math.max(p.slot, d.slot);
      const l = K.len(p.x - d.x, p.z - d.z) || 1,
        // how hard he is coming into the shooter: a man who goes straight up is entitled to his
        // space, so contact a shooter makes jumping into him is not his foul
        dIn = Math.max(0, ((p.x - d.x) * d.vx + (p.z - d.z) * d.vz) / l),
        hit = s.hits.find(
          (h) => (h.a === p.slot && h.b === d.slot) || (h.b === p.slot && h.a === d.slot),
        );
      // (a man not set where he stood before the shooter went up has all of it, whoever moved)
      let sev = hit
          ? (this.guarding(d, p, [d.vx, d.vz]) ? dIn : Math.max(dIn, hit.speed)) / SHOOTER_CLEAR
          : 0,
        // (what comes into his arm and the ball: the contact's own speed, `ARM_SHARE` of it
        // into the ball in his release, hoops-odds.ts shotRelease)
        knock = sev * SHOOTER_CLEAR;
      // a swipe at it (a block, a reach) that misses the ball and comes through the arm under
      // it: the arm inside what his swing sweeps, and his arm long enough to get there. A hand
      // straight up (a contest) has its verticality, so a shooter's arm that comes into it is no
      // foul on him, unless he went up into the shooter (moving into him as a man in guarding
      // position may not)
      const def = MOVES[d.move],
        vertical = (d.move === 'contest' || d.move === 'hands-up') && dIn < GUARD_DRIFT;
      if (def.reach?.length && !vertical && handGap(d, b.x, b.y, b.z) > 0)
        for (const k of ARM_POINTS) {
          const ax = hx + (sx - hx) * k,
            ay = hy + (sy - hy) * k,
            az = hz + (sz - hz) * k;
          // (a swing at it: his hand comes through wherever his arm gets, `swingHand`)
          if (
            (swinging(d) || K.inReach(d, def, { x: ax, y: ay, z: az }, AVERAGE_HEIGHT)) &&
            handGap(d, ax, ay, az, ARM_WIDTH) <= 0
          ) {
            sev = Math.max(sev, this.handHit(d, p, true));
            knock = Math.max(knock, dIn + this.handSpeed(d));
            break;
          }
        }
      if (sev <= 0) continue;
      // the contact goes into his release if the ball is still in his hands, whistled or not
      if (b.holder === p.slot) shot.knock = Math.max(shot.knock, knock);
      if (!this.judgeNow(pair, sev)) continue;
      if (!this.called(sev, p, d)) continue;
      return this.callShootingFoul(d, p);
    }
  }

  /** A shooter's shooting hand: on the ball while he has it, then where his shot let it go (his
   *  move's last ball key), in the follow-through. */
  private shootingHand(p: Player): [number, number, number] {
    const b = this.s.ball;
    if (b.holder === p.slot) return [b.x, b.y, b.z];
    const keys = MOVES[p.move]?.ball,
      at =
        H.ANCHORS[(keys?.length ? keys[keys.length - 1][1] : 'shot-release') as H.AnchorName]?.at;
    return at ? K.anchorPoint(p, at, AVERAGE_HEIGHT, p.dir) : [b.x, b.y, b.z];
  }
  /** Whether a defender's hand is on the shot: where his move puts it (a swing at it, or any
   *  reach), and not through the shooter's body. */
  private handOn(d: Player, p: Player, swat: boolean) {
    const b = this.s.ball,
      def = MOVES[d.move];
    if (!def.reach?.length || (swat && !SWATS.includes(d.move))) return false;
    // (a swing at it: his hand goes to the ball as far as his arm gets, `swingHand`)
    const on = swinging(d)
      ? this.gripAt(d, b.x, b.y, b.z) >= 0
      : K.inReach(d, def, b, AVERAGE_HEIGHT);
    return on && reachGap(d, p, b.x, b.y, b.z) <= 0;
  }
  /**
   * Every hand in a shooter's look as he lets a ball at (x, y, z) go: how much of the rim each
   * defender's hand hides from his eyes (hoops-move.ts sightCover: a hand behind him or beside his
   * head hides none), and each man's body up on him (hoops-move.ts pressOf), from where the defender's move has that hand now (a reach up at it once the
   * move has it up, otherwise his hands where his stance holds them), every hand of every man
   * looking at it, put together as the share of the rim none of them hides; the man whose hand
   * hides the most and how much it hides.
   */
  contest(
    p: Player,
    x: number,
    y: number,
    z: number,
    kind: O.ShotKind,
    draw = false,
    men?: [number, number, number][],
  ) {
    let by: Player | null = null,
      most = 0,
      clear = 1;
    const [rx, rz] = this.rim(p.team),
      eye: [number, number, number] = [p.x, p.y + p.height * EYES, p.z],
      rim: [number, number, number] = [rx, H.RIM_HEIGHT, rz];
    for (const d of this.s.players) {
      if (d.team === p.team) continue;
      // a hand goes up at a ball he is looking at: a man turned away from it (boxing out, on his
      // way past, screened off) has none on it
      if (Math.abs(K.wrap(K.heading(x - d.x, z - d.z) - d.facing)) > SIGHT) continue;
      // (each hand landing off his line by his hand's own miss: drawn once for the shot as it
      // goes, `draw`; otherwise every way it can land, hoops-odds.ts contestMisses)
      const off = draw
          ? [this.handMissOf(d, p.since, O.contestSkill(kind))]
          : O.contestMisses(d, kind),
        // (his body up on him, whichever side: `pressOf`)
        press = pressOf(K.len(d.x - p.x, d.z - p.z) - d.radius - p.radius, d.arm);
      clear *= 1 - press;
      if (press > most) {
        most = press;
        by = d;
      }
      let hand = 1;
      for (const { at, r } of this.handsOf(d, x, y, z)) {
        const c = this.coverOver(eye, rim, at, r, off);
        clear *= 1 - c;
        hand *= 1 - c;
        if (c > most) {
          most = c;
          by = d;
        }
      }
      // (for the book: each man's body and hands on it)
      if (men && (press > 0 || hand < 1)) men.push([d.slot, press, 1 - hand]);
    }
    return { c: 1 - clear, by, on: most };
  }
  /** How much of the rim a hand hides, read over each way it can land off where he puts it
   *  (`off`, m: one when it is drawn), each as likely (hoops-move.ts sightCover). */
  private coverOver(
    eye: [number, number, number],
    rim: [number, number, number],
    at: [number, number, number],
    r: number,
    off: readonly number[],
  ) {
    let c = 0;
    for (const o of off) c += sightCover(eye, rim, at, r, o);
    return c / off.length;
  }
  /** A defender's hands as they are now: the reach his move has up at this point of it (his
   *  stance holds them up), otherwise his hands at his chest. */
  private handsOf(d: Player, x: number, y: number, z: number) {
    const def = MOVES[d.move],
      k = d.height / AVERAGE_HEIGHT,
      own = (def.reach ?? []).filter((r) => d.cursor >= r.from && d.cursor <= r.to),
      // (a man whose call on this shot is to stay down on it, hoops-ai.ts contestShot: his hands
      // up at it whatever his feet are doing, closing out or set, as every read of him has them,
      // `facingShot`)
      on = d.onShot,
      staying =
        !own.length && !!on?.went && on.call === 'stay' && !d.rise && on.man === this.s.shot?.by,
      up = staying ? MOVES['hands-up'].reach! : own,
      // (a swing at it: his hand where his arm gets it toward the ball, `swingHand`)
      swing = swinging(d);
    return up.length
      ? up.map((r) => ({
          at: swing ? swingHand(d, x, y, z) : K.anchorPoint(d, r.at, AVERAGE_HEIGHT, d.dir),
          r: r.radius * k,
        }))
      : [{ at: K.anchorPoint(d, H.ANCHORS['two-hands-chest'].at, AVERAGE_HEIGHT), r: 0 }];
  }
  /** The kind of shot a move is, the way the box score and the ratings sort them (by the shot,
   *  not a line on the floor; hoops-odds.ts): a three behind the arc; a dunk; a layup or a tip at the
   *  rim; a hook or a floater close in; any jumper (a fadeaway too) a jump shot, each read from
   *  where it is let go. */
  shotKind(move: string, three: boolean): O.ShotKind {
    if (three) return 'three';
    if (move.startsWith('dunk')) return 'dunk';
    if (FINISHES.includes(move) || move === 'tip-in' || move === 'putback') return 'rim';
    if (move === 'hook' || move === 'floater') return 'close';
    return 'mid';
  }

  // -------------------------------------------------------------------------------------------
  // Everyone's decisions: the people's players here, everyone else in hoops-ai.ts

  private think() {
    const s = this.s,
      b = s.ball,
      waitingForOfficial =
        s.phase === 'set' &&
        s.inbounder >= 0 &&
        s.u.restart !== 'after-make' &&
        b.holder < 0 &&
        s.tick - s.u.tick > 5 * TICK_HZ
          ? this.inboundSpot()
          : null;
    // the man a pass is thrown to: his run to get it fixed the tick he goes for it (he sees it
    // coming), before anyone's read of him this tick (hoops-ai.ts fixGetting, jumpLane)
    if (b.state === 'pass' && s.receiver >= 0 && s.passer >= 0) {
      const r = s.players[s.receiver];
      if (r.team === s.players[s.passer].team && (!s.passBlind || this.seesPass(r)))
        AI.fixGetting(this, r);
      // (him as this tick's legs find him, before anyone's go on it: every read of him this
      // tick from there, `catcherNow`)
      this.catchBody = { ...r };
      this.catchBodyAt = s.tick;
    }
    // his hands go to it in time to have it as it gets there; still in a move he can't leave
    // (the end of a cut), they go the first tick he is out of it, if the ball is still coming
    const throwing = b.holder >= 0 && THROWS.has(s.players[b.holder].move);
    // (a no-look's man gets his hands to it only once he has seen it out of the hand: `seesPass`)
    const blind =
      b.state === 'pass' ? s.passBlind : throwing && BLIND.has(s.players[b.holder].move);
    if (
      s.catchAt >= 0 &&
      s.tick >= s.catchAt &&
      s.receiver >= 0 &&
      (b.state === 'pass' || throwing) &&
      (!blind ||
        s.players[s.receiver].team !== s.possession ||
        (b.state === 'pass' && this.seesPass(s.players[s.receiver])))
    ) {
      const r = s.players[s.receiver];
      let went = true;
      // turned to where it will be when his hands close on it: in the air, where its flight
      // gets to him; still in the passer's hands (his throw not yet out), the ball where it is
      const [ax, , az] =
          b.state === 'pass' && b.flight ? K.arcAt(b, b.flight.arrive) : [b.x, b.y, b.z],
        aim = K.heading(ax - r.x, az - r.z);
      if (s.oop && r.team === s.possession) went = this.startBallMeet(r, s.catchMove, aim, true);
      else if (r.move !== 'catch-alley-oop' && r.move !== 'dunk-alley-oop')
        went = K.start(r, MOVES, r.team === s.possession ? s.catchMove : 'catch', s.tick, {
          force: !K.free(r, MOVES) && r.team !== s.possession,
          aim,
        });
      if (went) {
        s.catchAt = -1;
        if (s.action?.kind === 'pass' && s.action.to === r.slot)
          s.action = { ...s.action, receive: { at: r.since, move: r.move } };
      }
    }
    if (s.tip) {
      // the jump ball: everyone stands his spot around the circle until the tap
      for (const p of s.players) {
        if (!K.free(p, MOVES)) continue;
        push(this.floor, p, 0, 0, K.heading(-p.x, -p.z));
        K.start(p, MOVES, 'tip-off-wait', s.tick);
      }
      return;
    }
    P.bufferInputs(this);
    this.staffTimeout();
    if (s.next) return;
    const defenseRevision = s.teamDefense.revision;
    AI.team(this);
    if (s.teamDefense.revision !== defenseRevision) this.forget();
    // every man decides against the floor as the tick found it: what he decided (where his legs
    // take him, the move he starts, his calls) is kept aside until all have decided, then all of
    // it goes in at once, so no man's choice this tick reads another's. What he changed about
    // himself is kept aside here; what he does to the rest of the floor (a screen he calls, a
    // man he sends to double, his step in an inbound play) he asks for (`later`) and it goes in
    // after, in the order asked. The man with the ball decides last, so what he does with it (a
    // pass, a shot, a drive) is seen by the rest from the next tick on, as everything else is (a
    // move another man starts on him, the hand-off he takes, stands over the move his own choice
    // started). His own men's choices this tick go in before he decides: every read of them he
    // makes (where a throw finds each of them, engine laneOf, carried) is of where they are going
    // from now on, what they chose this tick among it, from where they are as the tick found
    // them (their legs' tick on it goes in with the rest, after)
    this.asked = [];
    const mine: [Player, Record<string, unknown>, number][] = [],
      ball = s.ball.controller >= 0 ? s.ball.controller : s.inbounder,
      order = s.players.map((_, i) => i).filter((i) => i !== ball);
    if (ball >= 0) order.push(ball);
    for (const i of order) {
      if (i === ball) {
        let any = false;
        for (const [o, changed, instance] of mine) {
          if (o.team !== s.players[ball].team) continue;
          if (o.instance !== instance) for (const k of MOVE_KEYS) delete changed[k];
          const me = o as unknown as Record<string, unknown>;
          // (what he chose, never the tick his legs then ran on it: his body stays where the tick
          // found it, as every read of him starts him, `BODY_KEYS`)
          for (const k in changed) {
            if (BODY_KEYS.has(k)) continue;
            // (a choice that leaves it as it was, a record of his worked on in a copy and the
            // same again, a run asked to the same spot, changes nothing any read reads)
            if (!any && !sameValue(me[k], changed[k])) any = true;
            me[k] = changed[k];
          }
        }
        // (and what this tick's reads kept of them before they chose, a throw to one of them
        // read in his own look at his shot off it, is read again: kept reads are of the floor
        // as it is, never of a man before his choice)
        if (any) this.forget();
      }
      const p = s.players[i];
      if (p.up && finishFlight(p.move)) continue;
      const me = p as unknown as Record<string, unknown>,
        // (what he was before deciding, field by field in his record's order: nobody's record
        // loses a field, and one he gains comes at the end)
        was = (this.was[i] ??= []);
      let n = 0;
      for (const k in me) was[n++] = me[k];
      // (what he keeps of his own in records of their own, his job, where he plays his man, his
      // weighings, he works on in copies: kept aside with the rest of his choice)
      for (const k of OWN_RECORDS) if (me[k]) me[k] = { ...(me[k] as object) };
      // down on the floor with the ball live: he gets up
      if (p.move === 'on-floor') K.start(p, MOVES, 'get-up', s.tick);
      // a move that lets the stick steer him (a catch, a cut, a contest on the way up) still
      // moves him; one that carries him itself, a body in the air or on the floor, doesn't
      const free = K.free(p, MOVES),
        grounded = GROUNDED.includes(p.move),
        busy = (!free && MOVES[p.move].root !== 'stick') || p.y > 0.05 || grounded,
        returningToCourt =
          s.phase === 'set' && s.inbounder >= 0 && p.slot !== s.inbounder && this.outside(p),
        clearingInbound =
          waitingForOfficial && p.slot !== s.inbounder
            ? this.inboundClearance(p, waitingForOfficial)
            : null,
        held = this.scripted(p) || returningToCourt || clearingInbound ? null : this.padOf(p),
        // idle help: the AI plays a defender his person has stopped steering
        pad = held && !this.idle(p, held) ? held : null;
      this.thinking(p, () => {
        // A quick restart can leave the previous inbounder outside the line, where he could
        // block the new inbounder from reaching the official. Only the new inbounder stays out.
        if ((returningToCourt || clearingInbound) && !busy) {
          const inset = p.radius + 0.25;
          return walkOut(
            this.floor,
            p,
            K.clamp(clearingInbound?.[0] ?? p.x, -BASE + inset, BASE - inset),
            K.clamp(clearingInbound?.[1] ?? p.z, -SIDE + inset, SIDE - inset),
            INBOUND_WALK,
          );
        }
        if (pad && !grounded) {
          p.rise = null;
          if (p.team !== s.possession) AI.meets(this, p);
          P.person(this, p, pad, free);
        } else if (
          !free &&
          REACHING.includes(p.move) &&
          this.chasing(p) &&
          (busy || s.ball.state !== 'pass')
        )
          this.reach(p);
        else AI.player(this, p, busy);
      });
      if (K.free(p, MOVES) && MOVES[p.move].kind === 'loop') this.locomotion(p);
      const changed: Record<string, unknown> = {};
      let j = 0;
      for (const k in me) {
        const old = j < n ? was[j] : undefined;
        j++;
        if (me[k] !== old) {
          changed[k] = me[k];
          me[k] = old;
        }
      }
      mine.push([p, changed, p.instance]);
    }
    for (const [p, changed, instance] of mine) {
      if (p.instance !== instance) for (const k of MOVE_KEYS) delete changed[k];
      Object.assign(p, changed);
    }
    const asked = this.asked;
    this.asked = null;
    for (const f of asked) f();
  }
  /** Each man's record as it was before he decided this tick (`think`), kept from tick to
   *  tick. */
  private was: unknown[][] = [];
  /** What the men deciding this tick have asked to do to the floor beyond themselves (`later`),
   *  null outside their decisions. */
  private asked: (() => void)[] | null = null;
  /** A change a man deciding makes to the floor beyond himself: made once every man has
   *  decided (`think`), so nobody deciding this tick reads it; at once outside the men's
   *  decisions (the staff's calls, the rules). */
  later(f: () => void) {
    if (this.asked) this.asked.push(f);
    else f();
  }

  /** Whether the ball is on the floor this tick: resting or rolling on it, or come down onto it
   *  and back up since the last one (its path's low point between the two). */
  private floored() {
    const b = this.s.ball;
    if (b.y <= BALL_RADIUS + FLOOR_TOUCH) return true;
    if (!b.flight?.path || b.y > BOUNCE_LOW) return false;
    const [, y1] = K.arcAt(b, this.s.tick - 1),
      [, y2] = K.arcAt(b, this.s.tick - 2);
    return onFloorAt(b.y, y1, y2);
  }
  /** Whether a man in the air or reaching is still after a ball nobody has. */
  private chasing(p: Player) {
    const b = this.s.ball;
    return (
      b.controller < 0 &&
      (b.state === 'rim' || b.state === 'loose' || b.state === 'pass') &&
      p.y < 1.5
    );
  }
  /** In a move after a rebound or a loose ball: his legs take him where this move's hands meet
   *  the ball on its own secure tick, the ball where he reads it going (`seenBall`): the same
   *  run `boardReady` started it on. */
  private reach(p: Player) {
    const s = this.s,
      def = MOVES[p.move],
      b = this.seenBall(p),
      hang = K.hangOf(p, GRAVITY),
      secure = (def.markers?.secure ?? def.markers?.contact ?? 0) as number,
      left = Math.max(0, Math.round(K.timeAt(def, secure, hang) - K.timeAt(def, p.cursor, hang))),
      at = b.flight ? K.arcAt(b, Math.min(b.flight.arrive, s.tick + left)) : [b.x, b.y, b.z],
      [x, z] = K.reachSpot(p, def, at[0], at[2], AVERAGE_HEIGHT);
    steer(this.floor, p, x, z, p.top, K.heading(at[0] - p.x, at[2] - p.z), true);
  }

  /** The rules move a player whatever the person does: the inbounder puts the ball in, the
   *  shooter shoots his free throws, and the man a pass is thrown to goes to meet it. */
  scripted(p: Player) {
    const s = this.s;
    return (
      (s.phase === 'set' && p.slot === s.inbounder) ||
      // free throws: every man walks to his place on the lines until the lane goes in (a
      // person's man too; the stick is his again once it does)
      (s.phase === 'free-throw' && (s.ft?.shooter === p.slot || !s.crash)) ||
      (s.receiver === p.slot && s.ball.state === 'pass')
    );
  }

  private locomotion(p: Player) {
    const s = this.s;
    if (p.slot === s.inbounder && s.phase === 'set') {
      if (s.inboundOfficial && s.ball.holder !== p.slot)
        return K.locomotion(p, MOVES, FT_GAITS, s.tick, 'stand-inbound', false);
      return void K.start(p, MOVES, 'stand-inbound', s.tick);
    }
    if (s.phase === 'free-throw') {
      const shooter = p.slot === s.ft?.shooter;
      if (!s.crash)
        return K.locomotion(p, MOVES, FT_GAITS, s.tick, shooter ? 'idle' : 'lane-wait', false);
      if (!shooter && K.speedOf(p) < 0.25) return void K.start(p, MOVES, 'lane-wait', s.tick);
    }
    if (AI.holds(this, p)) return;
    // a person holding stance, hands up or a post keeps that stance while he moves
    if (p.controlled && P.stance(this, p)) return;
    const defense = p.team !== s.possession,
      h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null,
      // the man on the ball gives ground in his stance, hands up (a drop step: the slide), at
      // the speeds a slide goes; any faster he turns and runs
      onBall =
        defense &&
        !!h &&
        this.guards(p, h) &&
        K.len(h.x - p.x, h.z - p.z) <= AI.CONTEST_RANGE &&
        K.speedOf(p) < GAITS.sideMax;
    K.locomotion(
      p,
      MOVES,
      onBall ? STANCE_GAITS : GAITS,
      s.tick,
      this.standing(p),
      defense && s.ball.controller >= 0,
    );
  }
  /**
   * How he stands when he isn't going anywhere. With the ball in his hands, a planted stance
   * brings it back in after the catch or gather. On the bounce he protects it with his body; on defense,
   * hands up on a man who has picked up his dribble, in front of a man posting up when he is
   * between him and the ball, in the passing lane denying a man without it, and otherwise in his
   * stance.
   */
  /** Where the defense plays the ball from: the feet of the man who has it, never the bounce
   *  of his dribble going up and down beside him; the ball itself when nobody has it. */
  ballSpot(): { x: number; z: number } {
    const b = this.s.ball;
    return b.controller >= 0 && !b.flight ? this.s.players[b.controller] : b;
  }
  standing(p: Player): string {
    const s = this.s,
      b = s.ball;
    if (p.team === s.possession) {
      if (b.controller !== p.slot) return 'idle';
      if (b.state === 'held') return 'triple-threat';
      return b.state === 'dribble' && p.dribble?.guard ? 'dribble-protect' : 'idle';
    }
    // a man going up to shoot that he can get a hand into the look of before it goes: his hands
    // up at it (`contest`)
    const sh = s.shot && !b.flight ? s.players[s.shot.by] : null;
    if (sh && sh.team !== p.team) {
      const def = MOVES[sh.move],
        rel = def.markers?.release,
        hang = K.hangOf(sh, GRAVITY),
        left =
          rel === undefined
            ? 0
            : Math.max(
                0,
                K.timeAt(def, rel, hang, sh.rate) - K.timeAt(def, sh.cursor, hang, sh.rate),
              ) * TICK,
        gap = K.len(sh.x - p.x, sh.z - p.z) - p.radius - sh.radius - p.arm;
      if (gap <= 0 || B.coverIn(p, sh.x, sh.z, left) >= gap) return 'hands-up';
    }
    const slot = p.cover >= 0 ? p.cover : p.mark,
      m = slot >= 0 ? s.players[slot] : null;
    if (!m || m.team === p.team) return 'stance-defense';
    const gap = K.len(m.x - p.x, m.z - p.z);
    // (his hands go up once he has seen the man end his dribble, a reaction after he did, as he
    // sees everything the man does)
    if (b.controller === m.slot)
      return m.picked && (s.tick - m.pickedAt) * TICK >= B.reactionOf(p) && gap < HANDS_UP
        ? 'hands-up'
        : 'stance-defense';
    // where he stands on the line from the ball to his man: nearer the ball, within an arm of it
    const o = this.ballSpot(),
      lx = m.x - o.x,
      lz = m.z - o.z,
      l = K.len(lx, lz) || 1,
      along = ((p.x - o.x) * lx + (p.z - o.z) * lz) / l,
      off = Math.abs((p.x - o.x) * lz - (p.z - o.z) * lx) / l;
    if (along <= 0 || along >= l || off > p.arm + p.radius) return 'stance-defense';
    return m.move === 'post-up' && gap < HANDS_UP ? 'post-front' : 'stance-deny';
  }

  /** The inbound: the inbounder walks to the line, a teammate comes to the ball, it goes in to
   *  the most open man in reach. */
  inboundTick(p: Player, busy: boolean) {
    const s = this.s;
    if (s.ball.holder !== p.slot) return this.toTheBall(p, busy);
    const [x, at] = this.inboundSpot(),
      // after a make he may run the end line, to where he can throw it in from
      running = !!s.runTo && s.inboundAt >= 0,
      z = running ? s.runTo!.z : at;
    // (a person plays the man coming to catch it, never the inbounder: `control`)
    const pad = s.pads.find((d) => d.side === p.team),
      face = K.heading(-x, -z),
      there = K.len(x - p.x, z - p.z) < 0.3;
    // (his throw under way turns him to the man it goes to, as any throw does: his legs keep to
    // it, never back round to face the floor, `PASS_ARC`)
    if (busy || (THROWS.has(p.move) && !K.done(p, MOVES))) return;
    // he goes out around the crowd, at the pace his receivers set (`inboundPace`)
    walkOut(
      this.floor,
      p,
      x,
      z,
      running ? p.top * 0.6 : this.inboundPace(p, K.len(x - p.x, z - p.z)),
      K.len(x - p.x, z - p.z) < 0.4 ? face : null,
    );
    // (the five-second count started when the ball was his, `toTheBall`); running the line he
    // can throw it from anywhere along it
    if (!(there || running) || s.ball.state !== 'dead') return;
    // a person's man coming to catch it calls for it with a pass button: it goes in to him then,
    // the throw the button says (a lob, a bounce, or the one the inbounder's read picks for him,
    // `passPlan`), as a person's pass goes in live play; otherwise it goes in on the inbounder's
    // read like the staff's own, to the point guard once read
    const named = pad && P.namedReceiver(this, p, pad);
    if (named) return void this.throwIn(p, named);
    const caller = pad && pad.slot !== p.slot ? s.players[pad.slot] : null;
    if (
      caller &&
      caller.team === p.team &&
      pad!.pressed & (H.HOOPS_BUTTON.pass | H.HOOPS_BUTTON.bounce | H.HOOPS_BUTTON.lob)
    )
      return void this.throwIn(
        p,
        caller,
        pad!.pressed & H.HOOPS_BUTTON.lob
          ? 'lob-pass'
          : pad!.pressed & H.HOOPS_BUTTON.bounce
            ? 'bounce-pass'
            : undefined,
      );
    // (the throw is the person's call, his stick still or not, idle help or not: the inbounder
    // never throws it on his own read, the count running on him meanwhile)
    if (pad) return;
    // Read the team's available outlets on his beat. The final look can use any legal receiver.
    const held = s.inboundAt >= 0 ? s.tick - s.inboundAt : 0,
      beat = AI.readEvery(p),
      throwBy = (INBOUND_TICKS - held - THROW_IN_RELEASE) * TICK,
      late = throwBy < beat * TICK,
      relief = held >= INBOUND_TICKS / 3,
      pressed = AI.pressOn(this, this.other(p.team)),
      pg = this.team(p.team).find((o) => o.spot === 1 && o.slot !== p.slot);
    if (!this.holdsBeat(p) && !late) return;
    const seen = this.passesSeen(p, AI.inboundReceivers(this, p, late || relief));
    let best: Player | null = null,
      score = -Infinity;
    for (const [o, q] of seen)
      if (q > score && (!pressed || late || (q > NO_PLAY && this.passPlan(p, o).lost < LIKELY))) {
        score = q;
        best = o;
      }
    if (!best) return this.runLine(p, held);
    // (with the count leaving him a beat, he holds while a cut the inbound play still has to run
    // gets a man somewhere surer to throw to before the count is up: `holdFor`; out of time he
    // throws on what he sees)
    const keep = late ? -Infinity : this.holdFor(p, best, throwBy);
    // (no play drawn up and no press, the ball is the point guard's, by the book: held while he
    // is still coming to the ball (on his way to his spot, `MOVING`); then to him, unless the
    // throw to him is one he would likely lose (picked off more often than not, `passPlan`'s
    // `lost`; or no way to get it there at all). Then he waits on him to come open while the count
    // leaves him another look, and on his last look (`late`) throws to the best man he reads)
    if (pg && !s.inPlay && !pressed) {
      const pgSeen = seen.find(([o]) => o === pg);
      if (!late && !relief && K.speedOf(pg) >= MOVING) return this.runLine(p, held);
      if (pgSeen && pgSeen[1] > NO_PLAY && this.passPlan(p, pg).lost < LIKELY)
        return void this.throwIn(p, pg);
      if (!late && (!relief || best === pg)) return this.runLine(p, held);
    }
    if (!late && !pressed && this.passPlan(p, best).lost >= LIKELY) return this.runLine(p, held);
    if (score < keep && !late) return this.runLine(p, held);
    // nothing worth throwing and the count about to run out: the staff keeps the ball with a
    // timeout if it has one to spare
    if (late && this.canCallTime(p.team) && this.timeoutSaves(p, score))
      return this.timeout(p.team);
    // a throw worse than the count running out (the ball theirs, dead) he keeps in his hands
    if (score < -this.handOver(p.team)) return this.runLine(p, held);
    this.throwIn(p, best);
  }
  /** Holding the throw-in (`inboundTick`): the throw to his best man as he is now, his run led
   *  as every pass is (`passLead`), nobody played on; or, with his team in an inbound play, the
   *  throw to each man the play still has cutting that gets to the end of his cut before the
   *  count (`throwBy`, s) is up (hoops-ai.ts `inboundCuts`), the same way. */
  private holdFor(p: Player, o: Player, throwBy: number) {
    let keep = this.passValue(p, o);
    for (const c of AI.inboundCuts(this))
      if (c.p.team === p.team && c.t <= throwBy) keep = Math.max(keep, this.passValue(p, c.p));
    return keep;
  }
  /**
   * After a made basket the inbounder may run the end line: with nobody worth throwing to where
   * he stands, he steps along it away from the man on him, by the textbook, never a throw priced
   * from each spot: to the nearest spot two strides that way he gets to with time on the count to
   * throw. Not behind the backboard, which he can't throw through (`LINE_SPOTS`).
   */
  private runLine(p: Player, held: number) {
    const s = this.s;
    if (s.u.restart !== 'after-make' || s.runTo) return;
    const d = this.team(this.other(p.team)).find((o) => this.guards(o, p));
    if (!d) return;
    const away = Math.sign(p.z - d.z) || (p.z >= 0 ? 1 : -1),
      left = (INBOUND_TICKS - held) * TICK - 1;
    let to: number | null = null;
    for (const z of LINE_SPOTS) {
      const gone = (z - p.z) * away;
      if (gone < 2 * RUN_STEP || B.timeToStop(p, p.x, z, false, p.load ?? 1, 1, p.top * 0.6) > left)
        continue;
      if (to === null || gone < (to - p.z) * away) to = z;
    }
    if (to !== null) s.runTo = { z: to, at: s.tick };
  }
  /** Runs an inbound play for the team throwing it in, when the restart is one it fits. */
  runInbound(team: string, id: string) {
    const s = this.s,
      u = s.u,
      play = INBOUNDS[id],
      from =
        u.restart === 'inbound-baseline'
          ? 'baseline'
          : u.restart === 'inbound-side'
            ? 'side'
            : null;
    if (!play || play.from !== from || team !== u.ball || s.phase !== 'set' || u.at.x >= BASE)
      return false;
    if (s.ball.state !== 'dead') return false;
    s.inPlay = {
      id,
      men: this.team(team)
        .filter((p) => p.slot !== s.inbounder)
        .sort((a, b) => a.spot - b.spot)
        .map((p) => p.slot),
      side: u.at.z >= 0 ? 1 : -1,
      went: play.moves.map(() => -1),
      there: play.moves.map(() => -1),
    };
    return true;
  }
  /** The inbound pass to a man: thrown the way whose look is worth most (`passPlan`: a bounce
   *  under the hands, a line, up over them or without looking), as any pass; a person's, the way
   *  his button says. */
  throwIn(p: Player, to: Player, requestedMove?: string) {
    const s = this.s;
    if (s.ball.state !== 'dead') return false;
    const plan = this.passPlan(p, to),
      move = requestedMove ?? plan.move;
    const resolved = this.resolvePass(p, to, move, plan);
    // (how he read this throw's chances as he chose it, for the book: `throwPass`)
    this.readPass(p, to, plan, move);
    if (
      !K.start(p, MOVES, move, s.tick, {
        aim: K.heading(to.x - p.x, to.z - p.z),
        from: this.doneAt(p, move),
      })
    )
      return false;
    this.passCommitment = resolved;
    s.receiver = to.slot;
    s.ball.state = 'held';
    this.recordBallAction(
      p,
      'pass',
      'windup',
      [resolved.meet.at[0], this.catchHeight(move, to), resolved.meet.at[1]],
      to.slot,
    );
    return true;
  }
  /** The man of a team who takes the ball out at a restart: the one who gets to it first, never
   *  the point guard (the throw in is to him, the man who brings it up). */
  takesOut(team: Player[], x: number, z: number) {
    const by = [...team].sort((a, c) => B.timeTo(a, x, z) - B.timeTo(c, x, z));
    return by.find((p) => p.spot !== 1) ?? by[0];
  }
  /** At a delayed restart the official clears a lane so the inbounder can reach the spot. */
  private inboundClearance(p: Player, [x, z]: [number, number]): [number, number] | null {
    const baseline = Math.abs(x) > BASE,
      depth = baseline ? Math.abs(p.x - x) : Math.abs(p.z - z),
      along = baseline ? p.z - z : p.x - x,
      width = 1 + p.radius;
    if (depth > 2.5 || Math.abs(along) > width) return null;
    const spot = baseline ? z : x,
      edge = (baseline ? SIDE : BASE) - p.radius - 0.25,
      room = width + 0.25;
    let shift = along < 0 ? -room : room;
    if (Math.abs(spot + shift) > edge) shift = -shift;
    return baseline ? [p.x, z + shift] : [x + shift, p.z];
  }
  /** Where the inbounder waits, and whether he is there with the ball and the count on. */
  readyToInbound(p: Player) {
    const s = this.s,
      [x, z] = this.inboundSpot();
    return (
      (K.len(x - p.x, z - p.z) < 0.3 || this.inBox(p.x, p.z)) &&
      s.ball.state === 'dead' &&
      s.ball.holder === p.slot
    );
  }
  /**
   * Where the rules let the inbounder throw it in from (Rule 7: a foot on or over the 3-foot-wide
   * designated spot, so half that either way along the line; back off the line as far as he
   * likes, `INBOX_BACK` here; after a made basket anywhere along the end line): (x, z) brought
   * into it.
   */
  boxed(x: number, z: number): [number, number] {
    const [sx, sz] = this.inboundSpot(),
      u = this.s.u,
      line = u.restart === 'inbound-baseline' || u.restart === 'after-make',
      // (along the line: a step either way of the spot; after a make, the end line inside the
      // sidelines, never behind the backboard's support where nobody throws from)
      along = (v: number, c: number, run: boolean) =>
        run ? K.clamp(v, -SIDE + 0.3, SIDE - 0.3) : K.clamp(v, c - INBOX_HALF, c + INBOX_HALF),
      // (off the line: from just outside it back to `INBOX_BACK`)
      back = (v: number, c: number, edge: number) => {
        const g = Math.sign(c),
          d = K.clamp(Math.abs(v) - edge, 0.3, INBOX_BACK);
        return g * (edge + d);
      };
    return line
      ? [back(x, sx, BASE), along(z, sz, u.restart === 'after-make')]
      : [along(x, sx, false), back(z, sz, SIDE)];
  }
  /** Whether (x, z) is where the inbounder may throw it in from (`boxed`). */
  inBox(x: number, z: number) {
    const [bx, bz] = this.boxed(x, z);
    return K.len(bx - x, bz - z) < 0.05;
  }

  private setInboundOfficial(previous?: H.HoopsFrame) {
    const s = this.s;
    const [x, z] = this.inboundSpot();
    const signX = Math.sign(x) || 1,
      signZ = Math.sign(z) || 1;
    const station: [number, number] = s.u.restart === 'inbound-baseline'
      ? [x - signX * 0.23, z - signZ * 0.88]
      : [x - signX * 0.88, z - signZ * 0.23];
    const ref = this.refNear(...station);
    const slot = s.refs.indexOf(ref);
    const ball = previous?.ball;
    // At a short local restart the crew can collect the ball where play actually left it.
    const fetch = !!ball && ball.holder < 0 && ball.y < 2.3 &&
      K.len(ball.x - station[0], ball.z - station[1]) < 3.4;
    const old = fetch ? previous?.officials?.[slot] : undefined;
    if (old && K.len(old.x - station[0], old.z - station[1]) < 2.6)
      [ref.x, ref.z] = [old.x, old.z];
    else [ref.x, ref.z] = station;
    ref.facing = K.heading(x - ref.x, z - ref.z);
    s.inboundOfficial = { slot, station, fetch, feedAt: -1 };
    if (fetch) {
      [s.ball.x, s.ball.y, s.ball.z] = [ball.x, Math.max(BALL_RADIUS, ball.y), ball.z];
      if (ball.y > BALL_RADIUS + 0.03)
        K.launch(s.ball, [ball.x, BALL_RADIUS, ball.z],
          Math.sqrt((2 * (ball.y - BALL_RADIUS)) / GRAVITY), s.tick, GRAVITY, 'dead');
    } else this.holdOfficialBall(ref, 0);
  }

  private receiveInbound(p: Player, busy: boolean) {
    const s = this.s;
    const delivery = s.inboundOfficial!;
    const b = s.ball;
    if (delivery.delivered || b.state !== 'dead') return;
    const ref = s.refs[delivery.slot];
    const [x, z] = this.inboundSpot();
    const gap = K.len(x - p.x, z - p.z);
    if (!busy)
      walkOut(this.floor, p, x, z, this.inboundPace(p, gap), gap < 0.45 ? K.heading(-x, -z) : null);
    if (delivery.fetch && !this.collectOfficialBall(ref, delivery)) return;
    if (delivery.feedAt < 0 && !delivery.pickup && !busy && gap < 0.3 && K.speedOf(p) < 0.45 &&
        K.len(ref.x - delivery.station[0], ref.z - delivery.station[1]) < 0.15)
      delivery.feedAt = s.tick;
    this.holdOfficialBall(ref, 0, delivery);
    if (delivery.feedAt < 0) return;
    const to = K.anchorPoint(p, H.ANCHORS['two-hands-chest'].at, AVERAGE_HEIGHT, p.dir);
    const part = K.clamp((s.tick - delivery.feedAt) / H.INBOUND_HANDOVER_TICKS, 0, 1);
    const ease = part * part * (3 - 2 * part);
    b.x += (to[0] - b.x) * ease;
    b.y += (to[1] - b.y) * ease;
    b.z += (to[2] - b.z) * ease;
    if (part < 1) return;
    K.attach(b, p, 'two-hands-chest', AVERAGE_HEIGHT, 'dead');
    b.controller = -1;
    s.inboundAt = s.tick;
    delivery.delivered = true;
  }

  /**
   * The inbounder before the ball is his: after a make he goes to it where it lies and takes it
   * up off the floor (once it is down); otherwise the official at the spot hands it to him as he
   * gets there. The five-second count starts as it is his: at his disposal.
   */
  private toTheBall(p: Player, busy: boolean) {
    const s = this.s,
      b = s.ball,
      scoop = MOVES['scoop-loose-ball'],
      secure = scoop.markers!.secure as number;
    if (s.inboundOfficial) return this.receiveInbound(p, busy);
    // (down on the floor where it came through the net)
    if (b.flight && !b.flight.path && s.tick >= b.flight.arrive) {
      b.flight = null;
      b.y = BALL_RADIUS;
      b.vx = b.vy = b.vz = 0;
    }
    const take = () => {
      b.flight = null;
      K.place(b, p, 'two-hands-chest', H.ANCHORS, AVERAGE_HEIGHT, 'dead');
      b.controller = -1;
      s.inboundAt = s.tick;
    };
    if (p.move === 'scoop-loose-ball' && p.cursor >= secure) return take();
    if (busy || b.flight) return;
    const low = b.y < BALL_RADIUS * 2,
      [x, z] = low ? K.reachSpot(p, scoop, b.x, b.z, AVERAGE_HEIGHT) : [b.x, b.z],
      d = K.len(x - p.x, z - p.z);
    if (low && d < 0.25) {
      K.start(p, MOVES, 'scoop-loose-ball', s.tick, { aim: K.heading(b.x - p.x, b.z - p.z) });
      return;
    }
    if (!low && K.len(b.x - p.x, b.z - p.z) < p.radius + 0.35) return take();
    // to it and then out to the line, at the pace his receivers set
    const [ix, iz] = this.inboundSpot();
    walkOut(
      this.floor,
      p,
      x,
      z,
      this.inboundPace(p, d + K.len(ix - x, iz - z)),
      d < 0.6 ? K.heading(b.x - p.x, b.z - p.z) : null,
    );
  }
  /**
   * How fast the inbounder goes the `way` (metres) he has left to the ball and out to the line.
   * With the clock stopped the seconds cost nothing: he walks (`INBOUND_WALK`). With it running
   * (after a make) he is there to throw it when the first of his men coming to the ball can be
   * at his catch (hoops-ai.ts openSpot), or by his next look with nobody coming, never faster
   * than his legs: no sooner, no one to throw to; no later, seconds gone for nothing.
   */
  inboundPace(p: Player, way: number) {
    const s = this.s;
    if (!s.clockRuns) return INBOUND_WALK;
    let t = Infinity;
    for (const o of this.team(p.team))
      if (o !== p && o.open) t = Math.min(t, B.timeTo(o, o.open[0], o.open[1]));
    if (t === Infinity) t = 0;
    return Math.min(p.top, way / Math.max(t, AI.readEvery(p) * TICK));
  }

  // -------------------------------------------------------------------------------------------
  // What a player can do: the AI and a person's buttons both come here

  /** Whether he can start something new. He sees his own moves through, and a body's
   *  contact reaction leaves him free to act. */
  can(p: Player) {
    return (
      MOVES[p.move].kind === 'loop' ||
      K.done(p, MOVES) ||
      p.move === 'absorb-bump' ||
      p.move === 'body-up'
    );
  }

  /** A man with the ball going somewhere puts it on the floor before his feet go anywhere with
   *  it (a travel otherwise): while it is still in his hands (his hands bringing it in off a
   *  catch, or down from up high, or a move of his still under way), or with his dribble used,
   *  his legs stop him where he is, facing `face`, his steps counted (`travelled`). True while
   *  he is held there; false once the ball is on the floor (or not his), and he sets off. Every
   *  way a man goes with the ball asks this first (`dribbleTo`, hoops-ai.ts drive). */
  heldHere(p: Player, face: number) {
    if (this.s.ball.holder !== p.slot) return false;
    if (!p.picked) this.dribble(p);
    if (this.s.ball.holder !== p.slot) return false;
    steer(this.floor, p, p.x, p.z, 0, face);
    return true;
  }
  /** Moves the handler and keeps the dribble alive on its own clock. He heads only where his feet
   *  and his bounce at his side stay in (the line is out: `rules`); a bump or his own speed can
   *  still carry him over it. A man who has used his dribble can't go anywhere with it: he holds
   *  his pivot and faces it. */
  dribbleTo(p: Player, x: number, z: number, want: number, face: number | null = null) {
    if (this.heldHere(p, face ?? K.heading(x - p.x, z - p.z))) return;
    const room =
        Math.max(p.radius, Math.abs(DRIBBLE_HIP[2]) * (p.height / AVERAGE_HEIGHT) + BALL_RADIUS) +
        LINE_GAP,
      // in the front court he keeps it there: never a dribble back over the half line
      a = this.s.attack[p.team],
      half = this.inFront(p.team, p.x) ? a * room : -Infinity * a,
      // (and never where the speed he carries toward a line takes him over it before his feet
      // stop him: his plant's stop from it, hoops-body.ts stopIn, as his legs stop him in play)
      stop = (v: number) => B.stopIn(p, v, FLOOR),
      outX = (sign: number) => room + (p.vx * sign > 0 ? stop(p.vx) : 0),
      outZ = (sign: number) => room + (p.vz * sign > 0 ? stop(p.vz) : 0);
    steer(
      this.floor,
      p,
      a > 0
        ? K.clamp(x, Math.max(-BASE + outX(-1), half), BASE - outX(1))
        : K.clamp(x, -BASE + outX(-1), Math.min(BASE - outX(1), half)),
      K.clamp(z, -SIDE + outZ(-1), SIDE - outZ(1)),
      want,
      face,
    );
  }
  /** The hand a man puts the ball on the floor with out of his hands: the one away from the
   *  near sideline's side of the floor. */
  firstHand(p: Player): 'right' | 'left' {
    // (the ball taken to one side of him, ripped or swung through: that side's hand)
    const b = this.s.ball;
    if (b.holder === p.slot && (b.anchor === 'rip-low' || b.anchor === 'swing-high'))
      return K.toLocal(b.x - p.x, b.z - p.z, p.facing)[1] >= 0 ? 'right' : 'left';
    return p.z * this.s.attack[p.team] > 0 ? 'left' : 'right';
  }
  /**
   * The ball in his hands with a man's hand coming to it: ripped through low or swung through
   * high, to whichever side of him leaves it farthest from that hand (the play's own reach,
   * `handGap`, his hands where they are), if that is farther than where it is now. The move and
   * its side, or null.
   */
  protectHeld(p: Player, d: Player): { move: string; dir: 1 | -1 } | null {
    const b = this.s.ball;
    let best: { move: string; dir: 1 | -1 } | null = null,
      far = handGap(d, b.x, b.y, b.z);
    for (const move of ['rip-through', 'swing-through']) {
      const keys = MOVES[move].ball!,
        at = H.ANCHORS[keys[keys.length - 1][1] as H.AnchorName].at;
      for (const dir of [1, -1] as const) {
        const [x, y, z] = K.anchorPoint(p, at, AVERAGE_HEIGHT, dir),
          gap = handGap(d, x, y, z);
        if (gap > far) [best, far] = [{ move, dir }, gap];
      }
    }
    return best;
  }
  /** Whether holding the ball another `ticks` runs the closely-guarded count out on him. */
  guardRunsOut(ticks: number) {
    return this.s.guarded > 0 && this.s.guarded + ticks > GUARDED_TICKS;
  }
  /** A man moving with the ball dribbles it: the bounce runs on its own clock (hoops.ts). */
  dribble(p: Player) {
    const s = this.s,
      b = s.ball;
    if (b.holder === p.slot && MOVES[p.move].kind === 'loop' && s.phase === 'live') {
      if (p.picked) return this.violation(p, 'double-dribble');
      // his hands bring a ball they met elsewhere (a catch overhead, a rebound) in before they
      // put it on the floor: the push goes from his hands, never from where he caught it
      // (hoops-run.ts carry)
      const g = p.grab,
        at = b.anchor ? H.ANCHORS[b.anchor as keyof typeof H.ANCHORS].at : null;
      if (
        g &&
        at &&
        g.cursor >= 0 &&
        p.cursor >= g.cursor &&
        p.cursor - g.cursor < MOVES[p.move].blendIn &&
        dist3(g.at[0] - at[0], g.at[1] - at[1], g.at[2] - at[2]) > BALL_RADIUS / 2
      )
        return;
      // one still up over his chest (held high off a rebound or a catch over his head) his hands
      // bring down to it first
      if (
        b.y >
        p.y + H.ANCHORS['two-hands-chest'].at[1] * (p.height / AVERAGE_HEIGHT) + BALL_RADIUS
      )
        return K.attach(b, p, 'two-hands-chest', AVERAGE_HEIGHT);
      const first = this.firstHand(p);
      p.gather = null;
      b.holder = -1;
      b.anchor = null;
      b.state = 'dribble';
      b.segment++;
      if (s.boarder === p.slot) s.boarder = -1;
      const { hand, guard } = this.pushHow(p, first),
        next = this.nextBounce(p, hand, guard);
      p.dribble = { ...next, push: s.tick, hand, fx: b.x, fz: b.z };
      s.pushes++;
    }
  }

  /** A handler loses his dribble off a bounce his hand couldn't get to: it skips away the way he
   *  was going, nobody's steal. */
  /** The defender nearest a player: who he has to beat, whatever the defense. */
  /** What a man shows another (a shot going up, a drive, a pass): seen once it has shown as long
   *  as the watcher's reaction (body.ts reactionOf), nothing before. */
  shows(by: Player, m: Player) {
    return (this.s.tick - m.shownAt) * TICK >= B.reactionOf(by) ? m.signal : 0;
  }
  /**
   * A ball in the air as a man reads it: where its flight has it `t`, off by his eye's error on
   * it, drawn once for the flight (who looks, which flight: the same through it, so he never
   * chases a read that jumps about) and as large a share of how far it is from his eyes now as
   * his court sense allows, so the read closes in as it comes to him.
   */
  flightSeen(p: Player, t: number): [number, number, number] {
    const b = this.s.ball,
      [x, y, z] = K.arcAt(b, t),
      [ex, ey, ez] = this.flightMiss(p);
    return [x + ex, y + ey, z + ez];
  }
  /** Where a pass in the air comes down, as a man reads it (`flightSeen`): his eye's error on
   *  it drawn once for the throw (the pass it is, `passes`), so the passer's read of the throw
   *  has him misjudge it as he will (engine laneOf, `landMiss`). */
  landSeen(p: Player): [number, number] {
    const b = this.s.ball,
      [ex, ez] = this.landMiss(p, this.s.passes, b.x, b.y, b.z, p.x, p.y, p.z);
    return [(b.landX ?? b.x) + ex, (b.landZ ?? b.z) + ez];
  }
  /** A man at (`px`, `py`, `pz`) misjudging where the `pass`th throw comes down with the ball at
   *  (`bx`, `by`, `bz`): as large a share of how far it is from his eyes as his court sense
   *  allows, the way of it drawn once for that throw (`flightMiss`). */
  landMiss(
    p: Player,
    pass: number,
    bx: number,
    by: number,
    bz: number,
    px: number,
    py: number,
    pz: number,
  ): [number, number] {
    const l = K.luckAt(this.s.eye, FLIGHT_EYE + p.slot, LAND_EYE, pass),
      far =
        dist3(bx - px, by - (py + p.height * EYES), bz - pz) * O.EYE_SHARE * O.touchOf(p.skill.iq),
      ex = HB.gauss(l) * far;
    HB.gauss(l);
    return [ex, HB.gauss(l) * far];
  }
  private flightMiss(p: Player): [number, number, number] {
    const s = this.s,
      b = s.ball,
      l = K.luckAt(s.eye, FLIGHT_EYE + p.slot, b.segment),
      far =
        dist3(b.x - p.x, b.y - (p.y + p.height * EYES), b.z - p.z) *
        O.EYE_SHARE *
        O.touchOf(p.skill.iq);
    return [HB.gauss(l) * far, HB.gauss(l) * far, HB.gauss(l) * far];
  }
  /** The man of `of`'s team nearest `d`, but `of`. */
  nearestMate(d: Player, of: Player) {
    let best: Player | null = null,
      far = Infinity;
    for (const m of this.s.players) {
      if (m.team !== of.team || m === of) continue;
      const l = K.len(m.x - d.x, m.z - d.z);
      if (l < far) [far, best] = [l, m];
    }
    return best;
  }
  /** The man closely guarding him: the nearest defender within six feet, unless another man
   *  stands between them (then nobody is closely guarding him). */
  closeGuard(h: Player) {
    const d = this.nearestFoe(h);
    if (!d) return null;
    const dx = d.x - h.x,
      dz = d.z - h.z,
      l = K.len(dx, dz);
    if (l > CLOSE_GUARD) return null;
    for (const q of this.s.players) {
      if (q === h || q === d) continue;
      const t = ((q.x - h.x) * dx + (q.z - h.z) * dz) / (l * l);
      if (t <= 0 || t >= 1) continue;
      if (K.len(h.x + dx * t - q.x, h.z + dz * t - q.z) < q.radius) return null;
    }
    return d;
  }
  nearestFoe(p: Player) {
    let best: Player | null = null,
      far = Infinity;
    for (const d of this.s.players) {
      if (d.team === p.team) continue;
      const l = K.len(d.x - p.x, d.z - p.z);
      if (l < far) {
        far = l;
        best = d;
      }
    }
    return best;
  }
  /** How much room he has: the distance to the nearest defender. */
  room(p: Player) {
    const d = this.nearestFoe(p);
    return d ? K.len(d.x - p.x, d.z - p.z) : 9;
  }
  /**
   * Where and when a shot started now leaves his hands: the move's release tick, the ball at the
   * anchor it is let go from (out in front of him, his jump under it), carried as far as he still
   * drifts while he gathers. From where he is moving as he is, or from a point at a velocity.
   */
  releaseOf(
    p: Player,
    move: string,
    from: [number, number, number, number] = [p.x, p.z, p.vx, p.vz],
  ) {
    const [x0, z0, vx, vz] = from,
      def = MOVES[move],
      rel = def.markers?.release ?? 18,
      anchor = (def.ball?.find(([c]) => c === rel)?.[1] ?? 'shot-release') as H.AnchorName,
      k = p.height / AVERAGE_HEIGHT,
      at = H.ANCHORS[anchor]?.at ?? [0.3, 2.4, 0],
      // his jump hangs as long as he springs (run.ts timeAt)
      hang = K.hangOf(p, GRAVITY),
      // (a jump shot waits on his stop before he goes up: `stopFor`)
      wait = this.stopFor(p, move, K.len(vx, vz)),
      // (held at his stop on the floor for those ticks, braking, as the play holds it)
      stop: [number, number] | null = def.stop !== undefined && wait > 0 ? [def.stop, wait] : null,
      ticks = K.timeAt(def, rel, hang, K.paceOf(p, move)) + wait,
      t = ticks * TICK,
      y = at[1] * k + K.liftAt(def, rel, GRAVITY, hang * hang),
      // where his legs have him by then (hoops-move.ts moveRun): what he carries into it, braked
      // on his feet into the gather toward the ground the move itself covers (a fadeaway's step
      // back), facing the rim as a shot turns him to it (`shoot`), then on at what he left the
      // floor with
      [rx, rz] = this.rim(p.team),
      face = K.heading(rx - x0, rz - z0),
      // a sided move goes up on the side of his shooting hand (`shoot`), mirrored
      side = def.sided ? this.shotHand(p.team, z0) : 1,
      leave = def.markers?.leave ?? rel,
      up = Math.min(rel, leave),
      upTicks = K.timeAt(def, up, hang, K.paceOf(p, move)) + wait,
      [ux0, uz0, upVx, upVz] = moveRun(
        p,
        def,
        face,
        side,
        vx,
        vz,
        Math.round(upTicks),
        leave,
        0,
        up,
        stop,
      ),
      air = (Math.round(ticks) - Math.round(upTicks)) * TICK,
      finish = finishFlight(move),
      [flyX, flyZ] = finish
        ? this.finishLaunch(p, x0 + ux0, z0 + uz0, upVx, upVz, this.finishHang(p, def))
        : [upVx, upVz],
      // a body of theirs in his way (where he sees it, going on as it is going) is where he goes
      // up: he runs into it there and carries on what the hit leaves him (`blockedAt`)
      [gx0, gz0, ex0, ez0] = this.blockedAt(
        p,
        move,
        x0,
        z0,
        t,
        finish
          ? [ux0 + flyX * air, uz0 + flyZ * air, flyX, flyZ]
          : moveRun(p, def, face, side, vx, vz, Math.round(ticks), leave, 0, rel, stop),
      ),
      gx = gx0,
      gz = gz0,
      vel = K.len(ex0, ez0),
      bx = x0 + gx,
      bz = z0 + gz,
      // the ball where his hands have it then: out in front of him as the shot turned him to
      // the rim, in his shooting hand
      [x, z] = K.toWorld(bx, bz, face, at[0] * k, at[2] * k * side),
      // two or three from where his feet last touched the floor: where he leaves it from (a move
      // that never leaves it, where he lets it go)
      // (where he leaves the floor: short of the body in his way too)
      upCut = K.len(ux0, uz0) > K.len(gx, gz) ? K.len(gx, gz) / (K.len(ux0, uz0) || 1) : 1,
      ux = ux0 * upCut,
      uz = uz0 * upCut,
      three = this.threeAt(p.team, x0 + ux, z0 + uz, p.radius),
      kind = this.shotKind(move, three),
      // a dunk he gets up over the iron for goes down at the rim: his gather takes him in to it
      // from a step or two off (`dunkPull`)
      [pullX, pullZ] = this.dunkPull(p, move, x, z, rx, rz),
      [pull, adjusted] =
        !pullX && !pullZ
          ? [
              [0, 0],
              [0, 0],
            ]
          : this.finishAssist(p, x0, z0, ux, uz, flyX, flyZ, def, air, [pullX, pullZ]);
    return {
      kind,
      points: three ? 3 : 2,
      up: [x0 + ux, z0 + uz] as [number, number],
      move,
      drop: (dt: number) =>
        y -
        (at[1] * k +
          K.liftAt(def, K.cursorAt(def, ticks - wait + dt / TICK, hang), GRAVITY, hang * hang)),
      x: x + pull[0] + adjusted[0],
      y,
      z: z + pull[1] + adjusted[1],
      t,
      // where his body is then, and the top of his head
      bx: bx + pull[0] + adjusted[0],
      bz: bz + pull[1] + adjusted[1],
      vel,
      top: p.height + (y - at[1] * k),
      // the arc it goes up on
      arc: this.shotArc(
        move,
        kind,
        y,
        K.len(rx - x - pull[0] - adjusted[0], rz - z - pull[1] - adjusted[1]),
      ),
      loft: this.loftOf(move, kind),
      pull: pull as [number, number],
    };
  }

  private finishHang(p: Player, def: MoveDef) {
    const { leave = 0, land = leave } = def.markers ?? {};
    return (land - leave) * K.hangOf(p, GRAVITY) * TICK;
  }

  private finishLaunch(
    p: Player,
    x: number,
    z: number,
    vx: number,
    vz: number,
    hang: number,
  ): [number, number] {
    const gap = p.radius + LINE_GAP,
      cap = (at: number, v: number, across: number, edge: number) => {
        const side = Math.sign(v),
          room = edge - gap - at * side;
        if (room > Math.abs(v) * hang + B.stopIn(p, K.len(v, across), FLOOR)) return v;
        return side * Math.min(Math.abs(v), B.lineSpeed(p, room, Math.abs(across), hang, FLOOR));
      };
    return [cap(x, vx, vz, BASE), cap(z, vz, vx, SIDE)];
  }

  /** A controlled dunk can be drawn toward the iron, within the room his feet have to land. */
  private finishAssist(
    p: Player,
    x: number,
    z: number,
    dx: number,
    dz: number,
    vx: number,
    vz: number,
    move: MoveDef,
    air: number,
    [pullX, pullZ]: [number, number],
  ): [[number, number], [number, number]] {
    const launch = this.inside({ ...p, x: x + dx + pullX, z: z + dz + pullZ }),
      sx = launch[0] - x - dx,
      sz = launch[1] - z - dz,
      hang = this.finishHang(p, move),
      [outX, outZ] = this.finishLaunch(p, launch[0], launch[1], vx, vz, hang);
    return [
      [sx, sz],
      [(outX - vx) * air, (outZ - vz) * air],
    ];
  }
  /** How far a dunk's gather takes a person's man on toward the rim from where its own run lets
   *  it go (`x`, `z`): none when that is already over the ring or more than `DUNK_PULL` off it;
   *  otherwise in to over the near half of the ring. The game's help for a person's thumbs: a
   *  computer's man dunks only from where his own legs get the ball over the ring. */
  private dunkPull(
    p: Player,
    move: string,
    x: number,
    z: number,
    rx: number,
    rz: number,
  ): [number, number] {
    if (!DUNKS.has(move) || !p.controlled) return [0, 0];
    const m = K.len(x - rx, z - rz);
    if (m <= DUNK_IN || m > DUNK_IN + DUNK_PULL) return [0, 0];
    const k = (m - HB.RIM_R / 2) / m;
    return [(rx - x) * k, (rz - z) * k];
  }
  /** His run into a shot (`run`: the move's own from `x0`, `z0` over `t` seconds, hoops-move.ts
   *  moveRun) as far as the first body of theirs in his way, where he sees it going on as it is
   *  going, given (the two closing straight on, met where they first touch): how far he got, and
   *  what he carries on from there, what the play's hit leaves him (body.ts collide, each man's
   *  leverage as the play gives it, `leverageAt`). A man he is already against is no wall ahead
   *  of him. */
  private blockedAt(
    p: Player,
    move: string,
    x0: number,
    z0: number,
    t: number,
    out: [number, number, number, number],
  ): [number, number, number, number] {
    const [gx, gz, hvx, hvz] = out;
    let hit: Player | null = null,
      first = Infinity;
    for (const o of this.s.players) {
      if (o.team === p.team) continue;
      const r = o.radius + p.radius,
        rx = o.x - x0,
        rz = o.z - z0,
        c = rx * rx + rz * rz - r * r;
      if (c <= 0) continue;
      // (his run as that man sees it closing: where along it they first touch, that man where
      // his legs have him over it, on his ratings: body.ts goneTo)
      const og = B.goneTo(o, t),
        dx = gx - (og[0] - o.x),
        dz = gz - (og[1] - o.z),
        a = dx * dx + dz * dz,
        bq = dx * rx + dz * rz,
        disc = bq * bq - a * c;
      if (a < 1e-12 || disc < 0) continue;
      const k = (bq - Math.sqrt(disc)) / a;
      if (k >= 0 && k <= 1 && k < first) [first, hit] = [k, o];
    }
    const at = first * t,
      cx = gx * first,
      cz = gz * first;
    const h = hit as Player | null;
    if (!h) return out;
    // (the hit as the play takes it, body.ts collide: the push that stops their closing speed,
    // his share by his weight, at the point they meet)
    // (that man where his legs have him when they meet, and how he is going then, on his
    // ratings: body.ts heldAt)
    const hm = B.heldAt(h, at),
      hx = h.x + hm.x - x0 - cx,
      hz = h.z + hm.z - z0 - cz,
      d = K.len(hx, hz) || 1,
      nx = hx / d,
      nz = hz / d,
      closing = (hvx - hm.vx) * nx + (hvz - hm.vz) * nz,
      // (put back off him by his share of the overlap, the share of whoever went into the
      // other: body.ts bump)
      over = Math.max(0, h.radius + p.radius - d),
      pIn = Math.max(0, hvx * nx + hvz * nz),
      hIn = Math.max(0, -(hm.vx * nx + hm.vz * nz)),
      back = closing > 0 ? (over * pIn) / Math.max(pIn + hIn, 1e-9) : (over * h.kg) / (p.kg + h.kg),
      sx = cx - nx * back,
      sz = cz - nz * back;
    if (closing <= 0) return [sx, sz, hvx, hvz];
    // (that man a wall to him, body.ts collide: his own going into him stops, his going along
    // him kept)
    const dva = Math.max(0, hvx * nx + hvz * nz);
    return [sx, sz, hvx - nx * dva, hvz - nz * dva];
  }
  /** Ticks a move that waits on his stop (a jump shot's plant) holds there, coming in at `v`
   *  (hoops-move.ts stopWait): his legs braking all the way to it. */
  stopFor(p: Player, move: string, v: number) {
    const def = MOVES[move];
    if (def.stop === undefined) return 0;
    return stopWait(
      p,
      v,
      Math.round(K.timeAt(def, def.stop, K.hangOf(p, GRAVITY), K.paceOf(p, move))),
    );
  }
  /** The hand a shot goes up with: the one away from the near sideline's side of the rim, so the
   *  ball is on the open side of his body. */
  shotHand(team: string, z: number): 1 | -1 {
    return z * this.s.attack[team] > 0 ? -1 : 1;
  }
  /** Whether a dunk started from here gets the ball over the ring to throw it down: high enough
   *  over the iron and near enough the middle of it for his hand to put it through. */
  canDunk(p: Player, from?: [number, number, number, number]) {
    return this.dunkReaches(p, this.releaseOf(p, 'dunk-one-hand', from));
  }
  private dunkReaches(p: Player, r: Release) {
    const [rx, rz] = this.rim(p.team);
    return r.y - H.RIM_HEIGHT >= DUNK_OVER && K.len(r.x - rx, r.z - rz) <= DUNK_IN;
  }
  private dunkContested(p: Player, r: Release) {
    return this.team(this.other(p.team)).some((d) => B.timeTo(d, r.bx, r.bz) < r.t);
  }
  /** Normal Shoot takes an open dunk. Sprint commits to an eligible dunk with a defender there. */
  dunkChoice(p: Player, aggressive: boolean) {
    const release = this.releaseOf(p, 'dunk-two-hand');
    if (!this.dunkReaches(p, release)) return null;
    const contested = this.dunkContested(p, release);
    if (contested) return aggressive ? 'dunk-one-hand' : null;
    return dunkFamily(p.finishStyle, this.drivingFinish(p, 'dunk-two-hand'), false);
  }
  /**
   * The defense on a shot let go from `r` in `t` seconds as the AI's reads rate it (the shot, the
   * drive and the pass reads; the contest on the floor is the play's own, `handsOn`): each man's
   * hand where his own call on it has it (`callOf`, the call he makes in play, hoops-ai.ts
   * contestShot: down with his hands up, up at it, or with his own man for the board), all of
   * them on it and the blocks and fingertips (`without`: one man left out). No leg or flight is
   * played forward.
   */
  private ratedContest(p: Player, r: Release, t: number, without: Player | null, starts = 0) {
    const ways = new Map<Player, { stay: On; up: On | null }>(),
      best = new Map<Player, On>();
    for (const o of this.s.players) {
      if (o.team === p.team || o.slot === without?.slot) continue;
      const w = this.ratedWays(p, o, r, t, starts);
      if (!w) continue;
      ways.set(o, w);
      best.set(o, bestOn(w));
    }
    const hands = new Map<Player, On>();
    for (const [o, w] of ways) hands.set(o, this.callOf(p, o, r, t, w, onsOf(best, o)));
    return onsOf(hands, null, hands);
  }
  /**
   * His call on a shot (`risesAt`), what the shooter's read of him has (`ratedContest`) and what
   * he does in play (hoops-ai.ts contestShot): of his ways at it (down with his hands up, up at
   * it; not his own man, home with his man for the board), the one that leaves the shot worth
   * least, the board he gives up and the foul his run carries him into counted, against the rest
   * of the defense on it each at his surest (`rest`).
   */
  private callOf(
    p: Player,
    d: Player,
    r: Release,
    t: number,
    w: { stay: On; up: On | null },
    rest: ReturnType<typeof onsOf>,
  ): On {
    const mine = this.guards(d, p),
      moving = this.offDribble(p, r.move),
      stayed = this.missValue(p, r, t),
      left = mine ? stayed : this.missValue(p, r, t, d),
      worth = (o: On, miss: number) =>
        this.shotWorth(
          p,
          r,
          r.kind,
          {
            c: 1 - (1 - rest.c) * (1 - o.c),
            by: o.c >= rest.on ? d : rest.by,
            on: Math.max(rest.on, o.c),
          },
          moving,
          1 - (1 - rest.block) * (1 - o.block),
          1 - (1 - rest.tip) * (1 - o.tip),
          miss,
          0,
        );
    const ways: [On, number][] = [[w.stay, left]];
    if (w.up) ways.push([w.up, left]);
    if (!mine) {
      const home = this.ratedWays(p, d, r, t, 0, true);
      if (home) ways.push([{ ...home.stay, home: true }, stayed]);
    }
    let pick = ways[0][0],
      least = Infinity;
    for (const [o, miss] of ways) {
      const v = worth(o, miss);
      if (v < least - 1e-9) [least, pick] = [v, o];
    }
    return pick;
  }
  /**
   * His two ways at a shot, rated (`ratedContest`, `risesAt`): a reaction after now (and out of a
   * move he can't leave) his legs take him to his contest spot (hoops-move.ts contestSpot) and
   * stop him there (`runTo`); null for a man who can't get a hand near it (`outOfReach`). Down
   * with his hands up where his run has him, or up at it timed to it (null when he can't go up in
   * time or from there); `stand`: from where he stands, staying with his own man.
   */
  private ratedWays(
    p: Player,
    d: Player,
    r: Release,
    t: number,
    starts = 0,
    stand = false,
  ): { stay: On; up: On | null } | null {
    if (this.outOfReach(p, d, r, t, this.seesShotIn(p, d, starts))) return null;
    const [rx, rz] = this.rim(p.team),
      // (a shot off a catch or a drive still to come, `starts` from now: the man on him goes with
      // him from now; the rest hold where they are until it goes up, `finishAt`)
      wait = this.committed(d) + B.reactionOf(d) + (this.guards(d, p) ? 0 : starts),
      go = stand ? 0 : Math.max(0, t - wait),
      // his way to a spot `g` seconds after he goes: his legs' own run there (body.ts runToStop:
      // through his reaction he carries on as his legs were last asked, then runs at it as tired
      // and steady as he is and brakes onto it, as his steering takes him there, hoops-move.ts
      // steer); standing with his own man, where he is now. Where it has him then, which way and
      // how fast he is going
      runTo = ([cx, cz]: readonly [number, number], g = go) => {
        const dx = cx - d.x,
          dz = cz - d.z,
          l = K.len(dx, dz) || 1;
        if (stand)
          return this.facingShot(
            d,
            p,
            r,
            d.x,
            d.z,
            Math.max(0, (d.vx * dx + d.vz * dz) / l),
            dx / l,
            dz / l,
          );
        const at = B.runToStop(d, cx, cz, wait + g, wait),
          v = K.len(at[2], at[3]);
        return this.facingShot(
          d,
          p,
          r,
          at[0],
          at[1],
          v,
          v > 1e-9 ? at[2] / v : dx / l,
          v > 1e-9 ? at[3] / v : dz / l,
        );
      },
      shooter = { x: r.bx, z: r.bz, radius: p.radius, height: p.height },
      at = runTo(contestSpot(d, shooter, rx, rz));
    const k = d.height / AVERAGE_HEIGHT,
      eye: [number, number, number] = [r.bx, r.top - p.height * (1 - EYES), r.bz],
      rim: [number, number, number] = [rx, H.RIM_HEIGHT, rz],
      misses = O.contestMisses(d, r.kind),
      // (a hand at a point off his body toward the shooter, where his move holds it)
      held = (w: typeof at, a: readonly number[], lift = 0): [number, number, number] => [
        w.sx + w.fx * a[0] * k - w.fz * a[2] * k,
        a[1] * k + lift,
        w.sz + w.fz * a[0] * k + w.fx * a[2] * k,
      ],
      // (staying down: his hands up in his stance, off his body toward the shooter)
      stay: On = {
        c:
          1 -
          (1 -
            this.coverOver(
              eye,
              rim,
              held(at, H.HANDS_UP_AT),
              MOVES['hands-up'].reach![0].radius * k,
              misses,
            )) *
            (1 - pressOf(at.gap, d.arm)),
        block: 0,
        tip: 0,
        rise: false,
        move: '',
      },
      move =
        K.len(rx - r.bx, rz - r.bz) >= AI.BLOCK_RANGE
          ? 'contest'
          : (d.x - p.x) * DM.cos(p.facing) + (d.z - p.z) * DM.sin(p.facing) < 0
            ? 'block-chase'
            : 'block',
      def = MOVES[move],
      swing = def.reach![0],
      hang = K.hangOf(d, GRAVITY),
      mid = (swing.from + swing.to) / 2,
      // (from the start of his jump to his swing's middle, where his hand is as the ball leaves:
      // the play times his jump on it, hoops-ai.ts contestShot)
      rising = ((K.timeAt(def, swing.from, hang) + K.timeAt(def, swing.to, hang)) / 2) * TICK,
      lift = K.liftAt(def, mid, GRAVITY, hang * hang),
      // (a block: run to where his arm gets into the ball, `blockSpot`; a contest: his spot)
      swipe = SWIPES.includes(move),
      tUp = Math.max(0, t - wait),
      // his run there goes until his jump starts, `rising` before the release (or at once, when
      // he can't be up by then); from there his jump carries him on as the play's does, what he
      // brings into it braked out by his plant until he leaves the floor and flown on at what
      // he left it with (hoops-move.ts moveRun), to his swing's middle
      run = stand ? 0 : Math.max(0, tUp - rising),
      w0 = runTo(swipe ? this.blockSpot(d, p, r) : contestSpot(d, shooter, rx, rz), run),
      face = K.heading(r.x - w0.sx, r.z - w0.sz),
      [jx, jz] = moveRun(
        d,
        def,
        face,
        1,
        w0.ux * w0.speed,
        w0.uz * w0.speed,
        Math.round(rising / TICK),
        def.markers?.leave ?? Infinity,
        0,
        mid,
      ),
      w = this.facingShot(d, p, r, w0.sx + jx, w0.sz + jz, 0, w0.ux, w0.uz);
    if (w.gap > AI.CONTEST_RANGE) return { stay, up: null };
    // his hand gets to his swing's middle `late` after the release when he can't be up by then:
    // the play's swing still meets the ball on its way up (`swingsAt`), never once it has topped
    // out; where the ball is then, flown from the release
    const late = Math.max(0, rising - tUp),
      across = K.len(rx - r.x, rz - r.z) || 1e-6,
      [vh, vy] = HB.shotVel(across, H.RIM_HEIGHT - r.y, r.arc);
    if (late > 0 && late * GRAVITY >= vy) return { stay, up: null };
    const ball: [number, number, number] = [
        r.x + ((rx - r.x) / across) * vh * late,
        r.y + vy * late - (GRAVITY * late * late) / 2,
        r.z + ((rz - r.z) / across) * vh * late,
      ],
      // a contest: his hand straight up where the move holds it; a block: his hand goes to the
      // ball as far as his arm gets from his shoulder, up in his jump (the play's `swingHand`)
      sh: [number, number, number] = [w.sx, d.reach - d.arm + lift, w.sz],
      hx = swipe ? armTo(sh, d.arm, ...ball) : held(w, swing.at, lift),
      // (in the shooter's eyes as it goes: his swing there, or, still on his way up, his hands
      // going up as far as he has risen by then)
      hand = late
        ? this.coverOver(
            eye,
            rim,
            held(
              w,
              H.HANDS_UP_AT,
              K.liftAt(def, K.cursorAt(def, tUp / TICK, hang), GRAVITY, hang * hang),
            ),
            MOVES['hands-up'].reach![0].radius * k,
            misses,
          )
        : this.coverOver(eye, rim, hx, swing.radius * k, misses),
      over = swipe
        ? dist3(ball[0] - sh[0], ball[1] - sh[1], ball[2] - sh[2]) - d.arm
        : dist3(ball[0] - hx[0], ball[1] - hx[1], ball[2] - hx[2]) - swing.radius * k,
      slip =
        this.timingSlip(d) * O.shotSpeed(K.len(rx - r.x, rz - r.z), H.RIM_HEIGHT - r.y, r.arc).v,
      up: On = {
        c: 1 - (1 - hand) * (1 - pressOf(w.gap, d.arm)),
        block: O.blockChance(d, -over, slip),
        tip: O.tipChance(d, -over, slip),
        rise: true,
        move,
        jump: [w0.sx, w0.sz, w.sx, w.sz],
      };
    return { stay, up };
  }
  /**
   * Where a man going up to block a shot let go from `r` jumps from: in front of the shooter
   * toward the rim, as near as his arm, up at his swing's middle, gets a ball's width into the
   * ball at the release (`swingHand`), never into the shooter's body (the room bodies keep). The
   * AI runs him there and the shooter's rated read expects him there.
   */
  blockSpot(d: Player, p: Player, r: Release): [number, number] {
    const def = MOVES.block,
      swing = def.reach![0],
      hang = K.hangOf(d, GRAVITY),
      lift = K.liftAt(def, (swing.from + swing.to) / 2, GRAVITY, hang * hang),
      dy = r.y - (d.reach - d.arm + lift),
      arm = d.arm - BALL_RADIUS,
      flat = arm > Math.abs(dy) ? Math.sqrt(arm * arm - dy * dy) : 0,
      [rx, rz] = this.rim(p.team),
      out = K.len(rx - r.bx, rz - r.bz) || 1e-6,
      ux = (rx - r.bx) / out,
      uz = (rz - r.bz) / out,
      // (the ball's way out in front of him toward the rim, and from there his reach)
      ahead = Math.min(
        out,
        Math.max(d.radius + p.radius + B.ROOM, (r.x - r.bx) * ux + (r.z - r.bz) * uz + flat),
      );
    return [r.bx + ux * ahead, r.bz + uz * ahead];
  }
  /** A man at (`sx`, `sz`) at a shot let go from `r` (`ratedWays`): how fast he is going (m/s,
   *  `ux`, `uz` the way), how far his body is off the shooter's, and the way to the shooter. */
  private facingShot(
    d: Player,
    p: Player,
    r: Release,
    sx: number,
    sz: number,
    speed: number,
    ux: number,
    uz: number,
  ) {
    const fl = K.len(r.bx - sx, r.bz - sz) || 1;
    return {
      sx,
      sz,
      speed,
      ux,
      uz,
      gap: K.len(r.bx - sx, r.bz - sz) - d.radius - p.radius,
      fx: (r.bx - sx) / fl,
      fz: (r.bz - sz) / fl,
    };
  }
  /** How far off a man's read of when a shot leaves the hand can be (s): his margin of error, the
   *  part of a reaction his awareness doesn't read ahead (body.ts read). */
  timingSlip(d: Player) {
    return B.reactionOf(d) * (1 - K.clamp(d.read, 0, 1));
  }
  /** Whether a man can't get a hand or a body near a shot let go from `r` in `t` seconds, run as
   *  he might: farther off than his legs carry him by then, his arm and a contest's reach
   *  (hoops-move.ts contestOf) and the two bodies past that. Nothing he does counts on it. He
   *  goes for it only once he sees it (`lag` seconds from now: carrying on as he is until then,
   *  body.ts coverIn); at the shot he has seen (hoops-ai.ts contestShot) he goes now. */
  outOfReach(p: Player, d: Player, r: Release, t: number, lag = 0) {
    const far = K.len(d.x - r.bx, d.z - r.bz) - d.radius - p.radius - d.arm - CONTEST_REACH;
    return far > 0 && far > B.coverIn(d, r.bx, r.bz, Math.max(0, t), lag > 0 ? lag : false);
  }
  /** Seconds from now until a man sees a shot go up (`shows`, a reaction after it shows): one
   *  already showing, from when it did; one still to come `starts` seconds from now, from then. */
  seesShotIn(p: Player, d: Player, starts = 0) {
    return p.signal === SIGNAL.shot
      ? Math.max(0, (p.shownAt - this.s.tick) * TICK + B.reactionOf(d))
      : starts + B.reactionOf(d);
  }
  /** Whether a defender is the one guarding a man: his assignment (hoops-ai.ts manOf), the man
   *  he plays and goes up at a shot of. */
  guards(d: Player, p: Player) {
    return AI.manOf(this, d)?.slot === p.slot;
  }
  /** The man guarding him among these bodies (`guards`), the nearest if more than one. */
  private guardOn(p: Player, floor: readonly Player[]) {
    let best: Player | null = null,
      near = Infinity;
    for (const d of floor) {
      if (d.team === p.team || !this.guards(d, p)) continue;
      const l = K.len(d.x - p.x, d.z - p.z);
      if (l < near) {
        near = l;
        best = d;
      }
    }
    return best;
  }
  /**
   * A defender's call at a shot let go `t` seconds from now, rated as the shooter's read rates
   * him (`ratedWays`): the man on him goes at it, down with his hands up or up at it; any other
   * man may also stay with his own (`home`, his hands from where he stands). Whichever leaves the
   * shot worth least against the rest's rated hands (`ratedContest`), for a man who leaves his
   * own the board he gives up (`missValue`) counted; a shot is worth its make and its miss, never
   * a foul on it (`shotWorth`). Null for
   * a man who can't get a hand near it. Nothing is played forward: his real jump plays it out.
   */
  risesAt(p: Player, d: Player, r: Release, t: number): On | null {
    const w = this.ratedWays(p, d, r, t);
    if (!w) return null;
    // (the rest of the defense each at his surest on it, as the shooter's read has them before
    // their own calls: `callOf`)
    const best = new Map<Player, On>();
    for (const o of this.s.players) {
      if (o.team === p.team || o === d) continue;
      const ow = this.ratedWays(p, o, r, t);
      if (ow) best.set(o, bestOn(ow));
    }
    return this.callOf(p, d, r, t, w, onsOf(best, null));
  }
  /** Whether a shot he takes now is off the dribble (hoops-odds.ts): he has put it on the floor
   *  since he caught it, or he is on the move into it. The forecast and the shot read the same. */
  offDribble(p: Player, move: string) {
    return (this.s.ball.controller === p.slot && this.s.pushes > 0) || this.onTheMove(p, move);
  }
  /** Whether he is shooting on the move: off the dribble, in a move that goes up on the move, or
   *  carrying more speed than his legs stop before he goes up (`setBy`). */
  onTheMove(p: Player, move: string) {
    return (
      this.s.ball.state === 'dribble' ||
      ['pull-up', 'fadeaway', 'step-back', 'floater'].includes(move) ||
      !this.setBy(p, move)
    );
  }
  /** Whether his plant stops the speed he carries by the time the move takes him off the floor
   *  (or lets it go, one that never leaves it): his feet set under him for it. */
  setBy(p: Player, move: string) {
    const v = K.speedOf(p),
      m = MOVES[move]?.markers,
      t = ((m?.leave ?? m?.release ?? 0) * TICK) / K.paceOf(p, move);
    return v <= B.stopSpeed(p, (v * t) / 2, FLOOR);
  }
  /**
   * What the shot he would take here now is worth, in half points (`worth`):
   * what his release is expected to do from where it leaves his hands (hoops-odds.ts shotChance),
   * against the contest the defense can get to it by then.
   */
  quality(p: Player, move: string = this.pickShot(p), without: Player | null = null): number {
    const at = this.releaseOf(p, move);
    return this.lookAt(p, move, at, at.t, this.offDribble(p, move), at.points === 3, without);
  }
  /** Seconds until the shot clock or the half's clock runs out, whichever goes first: a shot
   *  not out of his hands by then counts for nothing. */
  clockLeft() {
    const s = this.s;
    return Math.min(K.secondsOf(s.shotClock), K.secondsOf(s.clock));
  }
  /** A shot's worth let go from a point at a time from now (`quality`); nothing once a clock
   *  has run out on it (`clockLeft`). */
  private lookAt(
    p: Player,
    move: string,
    r: Release,
    t: number,
    moving: boolean,
    three: boolean,
    without: Player | null = null,
    starts = 0,
  ) {
    // (up after the clock: the ball theirs, dead)
    if (t > this.clockLeft()) {
      this.lastOdds = NO_POINTS;
      return -this.handOver(p.team);
    }
    // (the same look read again in a tick, in the same what-if, is the same look)
    const s = this.s,
      key = keyOf(
        this.eyes?.slot ?? -1,
        this.trial,
        (this.trying > 0 ? 1 : 0) +
          (this.driving > 0 ? 2 : 0) +
          (this.ahead > 0 ? 4 : 0) +
          (moving ? 16 : 0) +
          (three ? 32 : 0) +
          (this.finishing > 0 ? 64 : 0),
        p.slot,
        p.x,
        p.z,
        p.vx,
        p.vz,
        nameId(move),
        r.x,
        r.y,
        r.z,
        t,
        without?.slot ?? -1,
        starts,
      );
    // (the tick's memo starts empty, its map used again rather than made anew; each look kept
    // with its odds, one lookup for both)
    if (this.looked.s !== s || this.looked.tick !== s.tick) {
      this.looked.s = s;
      this.looked.tick = s.tick;
      this.looked.map.clear();
    }
    const had = key ? this.looked.map.get(key) : undefined;
    if (had !== undefined) {
      this.lastOdds = had.odds;
      return had.v;
    }
    const v = this.lookOf(p, move, r, t, moving, three, without, starts);
    if (key) this.looked.map.set(key, { v, odds: this.lastOdds });
    return v;
  }
  private looked: {
    s: State | null;
    tick: number;
    map: Map<number, { v: number; odds: readonly number[] }>;
  } = {
    s: null,
    tick: -1,
    map: new Map(),
  };
  /** `lookAt`, worked out. */
  private lookOf(
    p: Player,
    move: string,
    r: Release,
    t: number,
    moving: boolean,
    three: boolean,
    without: Player | null,
    starts: number,
  ) {
    // how far out it is: where he is when he lets it go, as the shot reads it (`release`)
    // (a miss is the ball theirs: the offense prices no board off its own shots)
    const f = this.ratedContest(p, r, t, without, starts),
      miss = this.noBoard(p.team, t),
      orb = 0;
    return this.shotWorth(
      p,
      r,
      this.shotKind(move, three),
      f,
      moving,
      f.block,
      f.tip,
      miss,
      orb,
      t,
    );
  }
  /**
   * What a shot let go from `r` is worth (`worth`) against the hand most on it (`look`) and the
   * chance a hand blocks it: its make and its miss (hoops-odds.ts shotChance); a blocked shot
   * scores nothing and the offense gets it back as it does a miss. Every shot alike, a layup
   * or a three: nobody prices a foul on his shot (the referee still calls the contact there is).
   */
  private shotWorth(
    p: Player,
    r: Release,
    kind: O.ShotKind,
    look: { c: number; by: Player | null; on: number },
    moving: boolean,
    block: number,
    tip: number,
    miss: number,
    orb: number,
    after = 0,
  ) {
    const base = this.baseMoment(p, r, kind, moving),
      // (a fingertip on it pushes it off its line on its way: `release`)
      clean =
        ((1 - tip) * this.chanceUnder(p, base, look) +
          (tip > 1e-6 ? tip * this.chanceUnder(p, this.tippedOf(base), look) : 0)) *
        (1 - block),
      points = kind === 'three' ? 3 : 2;
    this.lastOdds = shotOdds(clean, points, orb);
    return this.worth(p.team, clean, points, miss, after);
  }
  /** What a miss is worth to the offense in its own shot reads (`worth`'s `miss`): the ball
   *  theirs, as a make hands it over; on the game's last trip, nothing (`endPoints`). The board
   *  is the play's, never priced into a shot. */
  private noBoard(team: string, after: number) {
    return this.endPoints(team, after) ? 0 : -this.handOver(team, after);
  }
  /** How the look last read comes out (`shotOdds`): kept with it (`lookAt`), the best of a
   *  man's looks his (`bestShot`). */
  private lastOdds: readonly number[] = NO_POINTS;
  /**
   * A shot's chance with a hand on it (hoops-odds.ts shotChance): the chance moves smoothly with
   * how much hand is on it (`handOf`), so for each shot it is worked out at steps of hand as they
   * are asked for, kept, and read between the two around it.
   */
  private chanceUnder(
    p: Player,
    base: O.ShotMoment,
    look: { c: number; by: Player | null; on: number },
  ) {
    const x = look.c,
      u = Math.min(HAND_STEPS, Math.max(0, x) / HAND_STEP),
      i = Math.min(HAND_STEPS - 1, Math.floor(u)),
      f = u - i;
    return this.handStep(p, base, i) * (1 - f) + this.handStep(p, base, i + 1) * f;
  }
  /** A shot's chance at step `j` of hand on it (`chanceUnder`): worked out once and kept. */
  private handStep(p: Player, base: O.ShotMoment, j: number) {
    let g = this.underHand.get(base);
    if (!g) {
      g = new Float64Array(HAND_STEPS + 1).fill(NaN);
      this.underHand.set(base, g);
    }
    let v = g[j];
    if (Number.isNaN(v))
      v = g[j] = O.shotChance(p, {
        ...base,
        contest: j * HAND_STEP,
        by: null,
        on: 0,
        knock: 0,
      });
    return v;
  }
  /** The best chance a shot has at any step of hand on it (`chanceUnder` reads between two). */
  private chanceTop(p: Player, base: O.ShotMoment) {
    let c = 0;
    for (let j = 0; j <= HAND_STEPS; j++) c = Math.max(c, this.handStep(p, base, j));
    return c;
  }
  /**
   * The most a look (`lookAt`, as `lookOf` works it) can be worth, whatever the hands, block
   * and tip on it come to: its make chance no better than its best at any hand on it, tipped or
   * not (`chanceUnder`), its miss as the offense's reads have it (`noBoard`).
   * `worth` is straight-line in each of those, so its most is at one of their ends. Read only
   * past `most` when a clean look already can't beat it.
   */
  private lookBound(
    p: Player,
    move: string,
    r: Release,
    t: number,
    moving: boolean,
    three: boolean,
    most: number,
  ) {
    const kind = this.shotKind(move, three),
      base = this.baseMoment(p, r, kind, moving),
      tipped = this.tippedOf(base),
      // (the miss as the offense's own reads have it, `noBoard`)
      lo = this.noBoard(p.team, t),
      hi = lo,
      points = kind === 'three' ? 3 : 2,
      // (already past `most` by more than rounding can move it with the chance it has open, a
      // chance no higher than its best: `worth` is straight-line in the chance, so the most at
      // either end of it is past `most` too, and the look is read whatever its best comes to)
      open = this.handStep(p, base, 0);
    for (const chance of [0, open])
      for (const miss of [lo, hi]) {
        const w = this.worth(p.team, chance, points, miss, t);
        if (w > most + BOUND_EPS) return w;
      }
    const c = Math.max(this.chanceTop(p, base), this.chanceTop(p, tipped));
    let top = -Infinity;
    for (const chance of [0, c])
      for (const miss of [lo, hi]) top = Math.max(top, this.worth(p.team, chance, points, miss, t));
    return top;
  }
  private underHand = new WeakMap<O.ShotMoment, Float64Array>();
  /** A release as it goes up with a fingertip on it, the average touch's push (hoops-odds.ts
   *  tipChance): kept with the release it is for. */
  private tippedOf(base: O.ShotMoment) {
    let m = this.tipped.get(base);
    if (!m) this.tipped.set(base, (m = { ...base, tip: O.TIP_MEAN }));
    return m;
  }
  private tipped = new WeakMap<O.ShotMoment, O.ShotMoment>();
  /** Each release's shot as it goes up, before the hands on it (`shotWorth`): the shooter as he
   *  is this tick (his legs, the meter), so worked out again each tick. */
  private moments = {
    s: null as State | null,
    tick: -1,
    map: new Map<number, O.ShotMoment>(),
  };
  /** The shot's line from a release as it goes up, before any hand is on it: the same whoever is
   *  on it, so one moment for it, kept for the tick under exactly what it is (the shooter, his
   *  move, where he lets it go and how fast he is going), so every look at the same release
   *  shares it whatever asked first. Never rounded: at the rim a couple of centimetres is the
   *  difference between a layup that drops and one that doesn't. */
  private baseMoment(p: Player, r: Release, kind: O.ShotKind, moving: boolean) {
    const s = this.s;
    if (this.moments.s !== s || this.moments.tick !== s.tick)
      this.moments = { s, tick: s.tick, map: new Map() };
    const key = keyOf(
      this.eyes?.slot ?? -1,
      p.slot,
      nameId(r.move),
      nameId(kind),
      moving ? 1 : 0,
      r.x,
      r.y,
      r.z,
      r.vel,
    );
    let base = this.moments.map.get(key);
    if (!base) {
      base = this.momentOf(
        p,
        r.move,
        kind,
        [r.x, r.y, r.z],
        r.vel,
        { c: 0, by: null, on: 0 },
        moving,
        0,
        0,
      );
      this.moments.map.set(key, base);
    }
    return base;
  }
  /** His release spread for a shot from a release, open (hoops-odds.ts shotRelease): how far
   *  long and wide his misses go. */
  spreadOf(p: Player, r: Release, moving: boolean) {
    return O.shotRelease(p, this.baseMoment(p, r, r.kind, moving));
  }
  /**
   * What a shot with this chance is worth to the offense, in half points: its points when it goes
   * in; when it doesn't, what the miss is worth to it (`missValue`: the board and what comes of
   * it). No foul on it is priced (`shotWorth`). Its trip ends `after` seconds from now, the shot
   * let go: what it hands the other
   * team is the game as it will be then (`handOver`, `endPoints`), so the same look later in a
   * half leaves them less of it.
   */
  worth(team: string, chance: number, points: number, miss: number, after = 0) {
    const end = this.endPoints(team, after);
    // the game's last trip, a possession from the result: each basket for what it does to it
    // (the miss's board as a two would do it)
    if (end) return (chance * end(points)) / 2 + (1 - chance) * (miss * (end(2) / 2) + end(0) / 2);
    // a basket hands the other team the ball to throw in
    const made = this.handOver(team, after);
    return chance * (points / 2 - made) + (1 - chance) * miss;
  }
  /**
   * On a team's trip with the game clock out before the shot clock (the second half or
   * overtime), points are worth what they do to its chance of winning (two for the whole game):
   * the chance with the points against the chance without, the other team getting the ball with
   * what is left either way (`winChance`), `after` seconds from now when the trip ends then.
   * Otherwise null: points are points.
   */
  endPoints(team: string, after = 0): ((points: number) => number) | null {
    const s = this.s;
    if (s.period < 2 || team !== s.possession || s.clock > s.shotClock) return null;
    const margin = (s.score[team] ?? 0) - (s.score[this.other(team)] ?? 0),
      now = K.secondsOf(s.clock),
      left = Math.max(0, now - after),
      // (against the game as it stands now: the seconds a trip takes are part of what it does)
      none = this.winChance(team, margin, now, false);
    // a game no trip of this one swings (a basket at most, three, moves its result by under
    // `NO_SWING`) is played for its points like any trip: never a heave from where he stands
    // because nothing he does can change the result
    if (this.winChance(team, margin + 3, left, false) - none < NO_SWING) return null;
    return (points) => 2 * (this.winChance(team, margin + points, left, false) - none);
  }
  /**
   * The chance a team `lead` points up with `left` seconds of the game to go wins, as a
   * broadcast's win-probability line reads it: the final margin a bell curve round the lead, the
   * ball worth half a trip's points to whoever has it (`ball`), as wide as the trips left
   * (`TRIP_SECONDS`, both teams') each swing it (`TRIP_SWING`). Tied at the end it goes to
   * overtime, an even game. Nothing is played forward.
   */
  winChance(team: string, lead: number, left: number, ball: boolean): number {
    const trips = Math.max(0, left) / TRIP_SECONDS,
      mean = lead + (ball ? 1 : -1) * TRIP_WORTH * Math.min(1, trips),
      sd = Math.sqrt(TRIP_SWING * trips);
    if (sd < 1e-6) return mean > 0.5 ? 1 : mean < -0.5 ? 0 : 0.5;
    // (ahead by one or more at the end, and half of the even ones, overtime)
    return (HB.phi((mean - 0.5) / sd) + HB.phi((mean + 0.5) / sd)) / 2;
  }
  /** How long a trip each way takes (s): two college trips (`TRIP_SECONDS`). */
  tripPair() {
    return 2 * TRIP_SECONDS;
  }
  /**
   * Seconds a fresh trip of a team's takes to get into its set: each man from his end of the
   * floor (where he stands guarding his spot's man there: his own spot in the set, at the other
   * end) to his spot in it (hoops-ai.ts nextSpot), as his legs run it (body.ts timeTo); the man
   * with the ball once the ball is in to him (the big from the end line, the throw to him) and
   * up the floor on the dribble. The set starts when the last of them is there. Once a tick.
   */
  walkUp(team: string) {
    this.goingNow();
    const key = teamKey(team, 9),
      had = this.going.map.get(key);
    if (had !== undefined) return had;
    const a = this.s.attack[team],
      // a man standing at a point, facing where he goes
      from = (o: Player, x: number, z: number, tx: number, tz: number): Player => ({
        ...o,
        x,
        z,
        vx: 0,
        vz: 0,
        facing: K.heading(tx - x, tz - z),
      }),
      men = this.team(team),
      pg = men.find((o) => o.spot === 1),
      big = men.find((o) => o.spot === 5) ?? men.find((o) => o !== pg);
    // (the ball thrown in from behind the end line at the other end)
    let ballIn = 0;
    if (pg && big) {
      const [px, pz] = AI.nextSpot(this, pg),
        [bx, bz] = AI.nextSpot(this, big),
        ex = -a * (BASE + 0.5);
      ballIn =
        B.timeTo(from(big, -bx, bz, ex, 0), ex, 0) +
        this.flyOf('chest-pass', K.len(-px - ex, pz), pg, big);
    }
    let most = 0;
    for (const o of men) {
      const [x, z] = AI.nextSpot(this, o),
        start = from(o, -x, z, x, z),
        t =
          o === pg
            ? ballIn + B.timeTo(start, x, z, false, dribbleLoad(start))
            : B.timeTo(start, x, z);
      most = Math.max(most, t);
    }
    this.going.map.set(key, most);
    return most;
  }
  /** Seconds the team's quickest trip takes to a shot: brought up into its set (`walkUp`), then
   *  the first shot of it off the catch (`CATCH_SHOOT`). */
  quickTrip(team: string) {
    return this.walkUp(team) + CATCH_SHOOT;
  }
  /** What a possession of this team is worth from its start: playing on with the shot clock the
   *  restart gives it (`shot`, seconds: the whole clock unless said), never more than the game
   *  clock leaves (`goingOn`). */
  freshValue(team: string, shot = H.SHOT_CLOCK) {
    return this.goingOn(team, Math.min(shot, K.secondsOf(this.s.clock)));
  }
  /** What an offensive board off the iron gives: the shot clock reset to `ORB_CLOCK`
   *  (`freshValue`). */
  private boardFresh(team: string) {
    // (a new floor after the board: its touches' looks, never the men open now, `freshValue`)
    return this.goingOn(team, Math.min(ORB_CLOCK, K.secondsOf(this.s.clock)));
  }
  /**
   * What handing the other team the ball `after` seconds from now costs a team, in half points:
   * their trip, a flat point (`TRIP_WORTH`), every way of handing it over the same (a make, a
   * dead ball, a board); a ball they take in play is a run-out (`runOut`); with nothing left on
   * the period's clock, nothing.
   */
  handOver(team: string, after = 0): number {
    return K.secondsOf(this.s.clock) - after <= 0 ? 0 : TRIP_WORTH;
  }
  /** What a ball the other team takes in play `after` seconds from now costs a team, in half
   *  points (a pass picked off, a ball knocked or come loose that they come up with): their
   *  run-out the other way (`TO_COST`); nothing with the period's clock out. */
  runOut(_team: string, after = 0): number {
    return K.secondsOf(this.s.clock) - after <= 0 ? 0 : TO_COST;
  }
  /**
   * Whether the staff spends a timeout to keep the ball with a count running out on `h` and
   * `best` the most he can do with it: what the timeout gives (`timeoutValue`) beats that by more
   * than the timeout is worth kept for later (`timeoutKept`).
   */
  timeoutSaves(h: Player, best: number) {
    return this.worthCalling(h.team, this.pointsGain(h.team, this.timeoutValue(h) - best));
  }
  /**
   * What holding the ball is worth to a team with `secs` left to shoot (half points): a trip's
   * flat point while `HOLD_FROM` or more is left, down to nothing at the horn (`goingOnNow`), less the trip the other team gets
   * back after it (`handOver`). `raw`: the points alone. On the game's last trip, its points for
   * what they do to the result (`endPoints`).
   */
  goingOn(team: string, secs: number, raw = false, ends = true): number {
    // (never past the period's clock: what is left of it is all any trip has)
    secs = Math.min(secs, K.secondsOf(this.s.clock));
    // (the same reads come up at every leaf of a look: once a tick each, to the twentieth of a
    // second, worked out from there)
    const q = Math.round(secs * 20),
      theirs = !!this.eyes && this.eyes.team !== team,
      // (a plain number below every `teamKey`: the team, how it is read, and the twentieths)
      key =
        -1 - ((nameId(team) * 16 + (theirs ? 1 : 0) + (raw ? 2 : 0) + (ends ? 4 : 0)) * 1e6 + q),
      had = this.goingNow().get(key);
    if (had !== undefined) return had;
    const v = this.goingOnNow(team, q / 20, raw, ends);
    this.going.map.set(key, v);
    return v;
  }
  /** This tick's memo of trip values and times (`goingOn`, `walkUp`): made afresh each tick. */
  private goingNow() {
    if (this.going.s !== this.s || this.going.tick !== this.s.tick)
      this.going = { s: this.s, tick: this.s.tick, map: new Map() };
    return this.going.map;
  }
  private going: { s: State | null; tick: number; map: Map<number, number> } = {
    s: null,
    tick: -1,
    map: new Map(),
  };
  private goingOnNow(team: string, secs: number, raw: boolean, ends: boolean): number {
    // holding the ball is worth a college trip, a flat point (`TRIP_WORTH`), while `HOLD_FROM`
    // seconds or more are left; from there down to nothing at the horn: he takes what he has
    const t = Math.max(0, secs),
      points = TRIP_WORTH * Math.min(1, t / HOLD_FROM),
      end = ends ? this.endPoints(team, t) : null;
    // the game's last trip: a basket as often as that point comes to, for what it does to the
    // result, nothing handed over after
    if (end) return ((1 - points) * end(0) + points * end(2)) / 2;
    // the trip the other team gets back after it, once this one's clock is out
    return raw ? points : points - this.handOver(team, t);
  }
  /**
   * Who has a beat this tick. Every man takes the floor in as often as his reaction lets him
   * (hoops-ai.ts readEvery), on his own: however many are due on a tick,
   * each has his. The man with the ball's look comes due too when he wants it (after a catch, on
   * a drive). On his beat everything he reads and every choice he has a reason to make is read
   * afresh off that tick's floor, all of it on the one beat: nothing he read on an earlier beat
   * is kept for it, and nothing waits its turn behind another read.
   */
  private deal() {
    const s = this.s,
      t = s.tick,
      { last, by } = s.beat,
      b = s.ball,
      h = b.controller >= 0 ? s.players[b.controller] : null;
    // (his look comes due only when he is free to act on it: not in a move he can't leave, in
    // the air or down, nor with a shot up; and not again on the tick after one he let go by)
    const look =
      !!h &&
      !h.controlled &&
      h.think <= t &&
      !s.shot &&
      this.can(h) &&
      h.y <= 0.05 &&
      !GROUNDED.includes(h.move) &&
      !(by[h.slot] && h.think < t);
    for (const p of s.players) {
      const every = AI.readEvery(p);
      // (the ten took in the floor last spread over one reaction before the stretch, each on his
      // own from there)
      last[p.slot] ??= t - every + Math.floor((p.slot * every) / s.players.length);
      const due = (look && p === h) || t - last[p.slot] >= every;
      by[p.slot] = due;
      if (due) last[p.slot] = t;
    }
  }
  /** Whether he has a beat this tick (`deal`). */
  holdsBeat(p: Player) {
    return !!this.s.beat.by[p.slot];
  }
  /** What the reads of this tick have read (`ownLook`, `tripRead`): kept for the tick they were
   *  read on (and the what-if, `trial`), never past it. */
  private readsTick: {
    s: State | null;
    tick: number;
    own: Map<number, OwnLook>;
    trip: Map<number, TripRead>;
  } = { s: null, tick: -1, own: new Map(), trip: new Map() };
  private readsOfTick() {
    const s = this.s,
      m = this.readsTick;
    if (m.s !== s || m.tick !== s.tick) {
      m.s = s;
      m.tick = s.tick;
      m.own = new Map();
      m.trip = new Map();
    }
    return m;
  }
  /**
   * The man with the ball's own look, as he reads it on this tick's floor: his shot from where he
   * is (`quality`, its `odds`) and taking his man off the dribble (`attackValue`, its `drive`),
   * both read afresh (his passes, `passesSeen`). Every read of his look on a tick (the team's read
   * of the trip, his decision) is the same look.
   */
  ownLook(p: Player): OwnLook {
    const m = this.readsOfTick(),
      key = this.trial * 16 + p.slot;
    let o = m.own.get(key);
    if (!o) {
      o = this.thinking(p, () => {
        const q = this.quality(p),
          odds = this.lastOdds,
          drv = this.attackValue(p);
        return { q, odds, drv, drive: this.lastDrive };
      });
      m.own.set(key, o);
    }
    return o;
  }
  /**
   * The look a man gives his team next, as he reads it himself on this tick's floor (`tripLook`):
   * read once a tick, so every read of it on a tick (the passes to him, the defense rotating to
   * him, the push) is the same one; read afresh on the next.
   */
  tripRead(p: Player): TripRead {
    const m = this.readsOfTick(),
      key = this.trial * 16 + p.slot;
    let r = m.trip.get(key);
    if (!r) {
      r = this.thinking(p, () => this.tripLook(p));
      m.trip.set(key, r);
    }
    return r;
  }
  /** The safest way to get the ball from `h` to `p` (`passWays`: the first way, then any safer)
   *  and how long it flies; none, the ball lost, with no way to him. */
  private safestPass(
    h: Player,
    p: Player,
  ): [{ risk: number; lost: number; ours?: number }, number] {
    let fly = 0,
      way: { risk: number; lost: number; ours?: number } = { risk: 1, lost: 1 };
    for (const w of this.passWays(h, p))
      if (w.risk < way.risk || fly === 0) {
        way = w;
        fly = w.fly;
      }
    return [way, fly];
  }
  /**
   * The passes of the man with the ball (or the inbounder) as he reads them on a look over the
   * floor: the pass to every one of `mates`, each read now, on this tick's floor (`passValue`).
   */
  passesSeen(p: Player, mates: Player[]): [Player, number][] {
    return mates.map((o) => [o, this.passValue(p, o)]);
  }
  /** Drops what this tick has worked out (the floor it stood on has changed). */
  private forget() {
    this.looked.tick = this.moments.tick = -1;
    this.going.tick = this.trialsTick.tick = -1;
    this.races.tick = -1;
    this.fouling.tick = -1;
    this.readsTick.tick = -1;
    this.heldMemo.tick = this.dribbleMemo.tick = -1;
    this.drives = null;
    this.plans = null;
    this.waysNow = null;
  }
  /**
   * The look a man gives his team next, read on this tick's floor (`tripRead`): with the ball,
   * his own look (`ownLook`); off it, his shot off the pass from the ball, the safest way there is
   * (a pass picked off or knocked away is that touch's look: the ball the other team's, or loose,
   * `passOutcome`), or taking his man off the dribble from the catch, as often as that gets him
   * to the rim (`lookWithDrive`). What trips to come are worth is a trip's flat point
   * (`goingOn`), never a floor that isn't there.
   */
  private tripLook(p: Player): TripRead {
    const s = this.s;
    // (the man throwing it in, out of bounds: no shot and no drive of his own from there, his
    // look nothing)
    if (s.phase === 'set' && p.slot === s.inbounder)
      return { look: 0, odds: NO_POINTS, drive: -Infinity };
    if (p.team !== s.possession) return { look: 0, odds: NO_POINTS, drive: -Infinity };
    const by = s.ball.controller,
      h = by >= 0 ? s.players[by] : s.inbounder >= 0 ? s.players[s.inbounder] : null;
    if (h === p) {
      const own = this.ownLook(p),
        drive = Number.isNaN(own.drv) ? NO_PLAY : own.drv,
        w = this.lookWithDrive(own.q, own.odds, own.drive);
      return { look: w.look, odds: w.odds, drive };
    }
    let fly = 0,
      way: { risk: number; lost: number; ours?: number } = { risk: 0, lost: 0 };
    if (h) [way, fly] = this.safestPass(h, p);
    const jumper = this.lookFrom(p, p.x, p.z, fly),
      jumperOdds = this.lastOdds,
      // (a throw-in being set up: no drive off the catch until the ball is in)
      inbound = s.phase === 'set',
      drive = inbound ? NO_PLAY : this.catchDrive(p, fly),
      w = this.lookWithDrive(jumper, jumperOdds, inbound ? NO_DRIVE : this.lastDrive);
    if (!h) return { look: w.look, odds: w.odds, drive };
    return {
      look: this.passOutcome(p.team, way, w.look, fly),
      // (a pass picked off scores nothing; one that comes loose is the trip going on as often
      // as his team comes up with it)
      odds: w.odds.map(
        (v, k) =>
          (1 - way.risk) * v +
          (k === 0 ? way.lost + (way.risk - way.lost) * (1 - (way.ours ?? 0)) : 0) +
          (k === 5 ? (way.risk - way.lost) * (way.ours ?? 0) : 0),
      ),
      drive,
    };
  }

  /**
   * What keeping the ball is worth to the team that has it, in half points, `after` seconds from
   * now (when something he does first takes time): what its trips come to with the time the
   * clock leaves then (`goingOn`). Never the looks there now: a look is what he chooses among,
   * and one he passes up is gone once the defense gets back to it. A man who has used his
   * dribble plays on only by giving it up (his passes, `fromCatch`): holding a dead ball brings
   * nothing more, and with no time for anything else he is left with his shot as he stands.
   */
  /** Whether the clock leaves the man with it, `after` seconds from now, no time for a pass and
   *  the shot off the catch (`carryOn`): his quickest pass to a man of his (`flyOf`) and that
   *  man's catch and shot (`CATCH_SHOOT`). */
  lastTouch(by: Player, after = 0) {
    const key = teamKey(by.team, 10) + by.slot / 16,
      memo = this.goingNow();
    let quick = memo.get(key);
    if (quick === undefined) {
      quick = Infinity;
      for (const o of this.team(by.team))
        if (o !== by)
          quick = Math.min(quick, this.flyOf('chest-pass', K.len(o.x - by.x, o.z - by.z), o, by));
      memo.set(key, quick);
    }
    return this.clockLeft() - after <= quick + CATCH_SHOOT;
  }
  carryOn(after = 0, team = this.s.possession) {
    const s = this.s,
      b = s.ball,
      by = b.controller >= 0 && team === s.possession ? s.players[b.controller] : null,
      left = this.clockLeft() - after;
    if (!by) return this.goingOn(team, left);
    if (left <= 0) return this.quality(by);
    // (with the clock leaving time for no touch after the next, the next is one of his passes
    // now: playing on is the best of them, as with his dribble used)
    // (a throw-in the same: the trip going on from the pass in, as every read has it)
    if ((!by.picked || b.state === 'dead') && !this.lastTouch(by, after))
      return this.goingOn(team, left);
    // (his dribble used, or the clock all but out: the best of his passes, each the look the man
    // he hits has off the catch and the trip going on from him, `passValue`)
    let most = NO_PLAY;
    for (const o of this.team(team)) if (o !== by) most = Math.max(most, this.passValue(by, o));
    return most;
  }
  /**
   * What the ball is worth in his hands once a pass gets to him `fly` seconds from now, past his
   * own shot off the catch: taking his man off the catch, or playing on with what the shot clock
   * leaves then (what the team's trips have come to from there, `goingOn`, the swing on from him
   * among them): the flat point, every look still to come in it already, as holding it is
   * (`carryOn`).
   */
  fromCatch(o: Player, fly: number, drive?: number) {
    // (his drive off the catch as he reads it himself on this tick's floor, `tripRead`: the
    // same read whoever asks, read once a tick. Inside the forecast of one catch and go, the
    // passes it would kick out are their own look; a man reading the floor reads one play past
    // his own)
    return Math.max(
      this.driving || this.reading ? -Infinity : (drive ?? this.tripRead(o).drive),
      this.goingOn(o.team, this.clockLeft() - fly - CATCH_SHOOT),
    );
  }

  /** Whether a man of `team` standing at (x, z) is in the lane his three-second count runs in
   *  (`lingered`): between the end line and the far edge of the free throw line. A man behind
   *  the end line (the thrower of a throw in) is out of bounds, never in it. */
  inLane(team: string, x: number, z: number) {
    const from = BASE - x * this.s.attack[team];
    return from > 0 && from < FT_LINE && Math.abs(z) < H.LANE_HALF;
  }
  /** Seconds left on a man's three-second count `after` seconds from now (no end to it outside
   *  the lane, `lingered`). */
  laneLeft(o: Player, after: number) {
    return o.lane > 0 ? (LANE_TICKS - o.lane) * TICK - after : Infinity;
  }
  /** Him taking his man off the dribble from the catch of a pass that gets to him `fly` seconds
   *  from now: his man and the rest closing on him all the while (`attackValue`). */
  catchDrive(o: Player, fly: number) {
    // (read to the tick he has it secure, and worked out from that tick: the same drive whatever
    // asked first)
    const s = this.s,
      secure = (MOVES.catch.ticks - (MOVES.catch.markers!.secure as number)) * TICK,
      ticks = Math.round((fly + secure) / TICK),
      wait = ticks * TICK,
      // (each what-if, `asIf`, its own: its bodies aren't where they are)
      key = ((this.trial * 16 + o.slot) * 4096 + ticks) * 16 + (this.eyes?.slot ?? -1) + 1;
    fly = Math.max(0, wait - secure);
    const go = () => {
      this.driving++;
      try {
        return this.attackValue(o, null, wait);
      } finally {
        this.driving--;
      }
    };
    if (this.drives?.s !== s || this.drives.tick !== s.tick)
      this.drives = { s, tick: s.tick, map: new Map() };
    let d = this.drives.map.get(key);
    if (d === undefined) {
      const v = go();
      this.drives.map.set(key, (d = { v, odds: this.lastOdds, drive: this.lastDrive }));
    }
    // (how it comes out, `attackOn`)
    this.lastOdds = d.odds;
    this.lastDrive = d.drive;
    return d.v;
  }
  /** Inside `catchDrive`. */
  private driving = 0;
  /** The foul-or-play call for the team behind (`mustFoul`), made afresh each tick it is asked
   *  on: the tick and the team it was made for. */
  private fouling: { s: State | null; tick: number; team: string; go: boolean } = {
    s: null,
    tick: -1,
    team: '',
    go: false,
  };

  private drives: {
    s: State;
    tick: number;
    map: Map<number, { v: number; odds: readonly number[]; drive: Drive }>;
  } | null = null;
  /**
   * Whether a pass the play calls for (the ball up to the point guard, the set's next pass, out of
   * a trap) is worth throwing now rather than a beat from now, when its lane may have opened: its
   * own risk of losing the ball, against holding it that beat: the beat off the shot clock
   * (`goingOn`).
   */
  passNow(p: Player, to: Player) {
    const w = this.passWay(p, to),
      left = this.clockLeft(),
      beat = B.reactionOf(p);
    return (
      this.passOutcome(p.team, w, this.goingOn(p.team, left - w.fly), w.fly) >=
      this.goingOn(p.team, left - beat - w.fly)
    );
  }
  /** The men guarding the man with the ball, as he sees them, whose reach gets to it now
   *  (`reachOdds`: his reach at where it will be, never short of it): the only ones his hold on
   *  it and a move on his man are weighed against. */
  reachers(p: Player) {
    const out: [Player, Player, NonNullable<ReturnType<HoopsLive['reachOdds']>>][] = [];
    if (this.s.ball.controller !== p.slot) return out;
    for (const o of this.team(this.other(p.team))) {
      const d = o;
      if (!this.guards(d, p)) continue;
      // (only a man near enough to get a hand on the ball: crowding him with his hands up)
      if (K.len(d.x - p.x, d.z - p.z) >= HANDS_UP) continue;
      const r = this.reachOdds(d, p);
      if (r) out.push([o, d, r]);
    }
    return out;
  }
  /**
   * The reach the man on the ball has at it (hoops-ai.ts onBallPressure, and the man with it
   * reading his hold, `holdOn`): the dribble where the bounce will have it when his hand gets
   * there, or a ball he holds where his hands carry it, as he sees the man a reaction late; how
   * far his hand is short of it there (`reachGap`), how far off his read of it can be by then
   * (`bounceSpread`), and how often his hand gets to it before the man takes it away
   * (hoops-odds.ts reachAwayChance), onto it as far as his reach goes past its edge, to its
   * middle at most. Null when his reach can't get to it.
   */
  reachOdds(d: Player, m: Player) {
    const s = this.s,
      b = s.ball,
      dribbling = b.state === 'dribble',
      ahead = (MOVES['steal-reach'].markers?.contact as number | undefined) ?? 7,
      at: [number, number, number] = dribbling
        ? this.dribbleAhead(m, ahead, m.vx, m.vz)
        : this.heldBallAhead(m, ahead),
      gap = this.reachGap(d, 'steal-reach', at, ahead, m);
    if (!Number.isFinite(gap)) return null;
    const lag = B.reactionOf(d) + ahead * TICK,
      spread = this.bounceSpread(m, ahead, lag),
      // (onto it is not out of his hands: the hand has to go far enough into it that its swipe
      // beats his hold, as the play knocks it loose, `contact` with hoops-odds.ts loosens: that
      // far past its edge, his hand coming at it from where he stands)
      ux = at[0] - d.x,
      uz = at[2] - d.z,
      need = (2 * BALL_RADIUS * this.gripOf(m, dribbling)) / this.swipeOf(d, m, ux, uz);
    return {
      dribbling,
      ahead,
      at,
      gap,
      spread,
      ball: O.reachAwayChance(d, 'take', gap + need, spread),
      aim: Math.min(BALL_RADIUS, -gap),
    };
  }
  /**
   * Whether the man on the ball reaches at it (hoops-ai.ts onBallPressure): a rated roll, as the
   * offense's reads are, nothing pictured. Never at a man he sees going up with it or throwing
   * it: a shot he contests, a pass he plays in the lane. At a live dribble or a ball held he goes
   * when his hand gets to it more often than not (`AI.GO_FOR`, as for a pass in his lane: his
   * reach at it against the man taking it away, `reachOdds`), and the ball won (the turnover's
   * worth, `runOut`) beats a hand that finds the arm and not the ball, called as often as the
   * referee's line calls it (`callChance`) at what the rules give for it now (`fouledValue`).
   * Nobody counts fouls.
   */
  reachGoes(d: Player, m: Player, r: NonNullable<ReturnType<HoopsLive['reachOdds']>>) {
    const sig = this.shows(d, m);
    if (sig === SIGNAL.shot || sig === SIGNAL.pass || r.ball < AI.GO_FOR) return false;
    const arm = O.reachChance(
        d,
        'take',
        Math.min(
          ...ARM_POINTS.map((k) =>
            this.reachGap(d, 'steal-reach', this.armAt(m, r.at, k), r.ahead),
          ),
        ),
        r.spread,
      ),
      hit = (1 - r.ball) * arm * this.callChance(this.handHit(d, m, true, 'steal-reach'), m, d);
    return r.ball * this.runOut(m.team) > hit * this.fouledValue(d, m);
  }

  /** For the book: a reach the man on the ball starts (hoops-ai.ts onBallPressure), with his
   *  read of it (`reachOdds`) and how the two of them stood. */
  bookReach(d: Player, m: Player, r: NonNullable<ReturnType<HoopsLive['reachOdds']>>) {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    this.stamp({
      t: 'reach',
      by: d.slot,
      on: m.slot,
      ball: r2(r.ball),
      gap: r2(r.gap),
      spread: r2(r.spread),
      ahead: r.ahead,
      dribbling: r.dribbling,
      protect: !!m.dribble?.guard,
      hand: m.dribble?.hand ?? 'held',
      apart: r2(K.len(d.x - m.x, d.z - m.z) - d.radius - m.radius),
      cushion: r2(d.cushion.man === m.slot ? d.cushion.gap - d.arm : NaN),
      shooter: AI.shooter(m),
      inArc: !this.isThree(m),
      drive: this.s.drive >= 0,
    });
  }
  /**
   * How far off where he reads it the ball can be when his reach gets there (`lag` seconds on
   * from what he has seen): how far the man can change his way in that time, and with a bounce
   * still on its way then, where that change has the man's hand when it comes up (the bounce
   * follows his hand, `moveBall`); never nearer than his eye reads it (`SEEN_BOUNCE`).
   */
  bounceSpread(m: Player, ahead: number, lag: number) {
    const s = this.s,
      d = m.dribble,
      // (how far a man changes his way in a time: as fresh, steady and free as he is)
      go = 0.5 * m.accel * B.legsLeft(m) * (m.load ?? 1),
      t = d ? s.tick + ahead - d.push : Infinity;
    // a bounce still on its way when his hand gets there comes up where the man's hand will be,
    // the spot it goes to following his hand every tick (`moveBall`): the man's change of way
    // carried on to where his legs have him when it comes up, as far of it as the bounce has gone
    if (s.ball.state === 'dribble' && d && t < d.period) {
      const up = lag + (d.period - t) * TICK;
      return Math.max(SEEN_BOUNCE, (t / d.period) * go * up * up);
    }
    return Math.max(SEEN_BOUNCE, go * lag * lag);
  }
  /**
   * What a pass is worth to his team (half points): `v` once it gets to him clean; picked off,
   * the ball theirs in play; a hand on it or thrown off him, a ball loose `t` seconds from now
   * that either team is as likely to come up with as the other (going on, or theirs in play).
   */
  passOutcome(
    team: string,
    w: { risk: number; lost: number; ours?: number },
    v: number,
    t: number,
  ) {
    // (a ball coming loose is the passer's team's as often as its man gets to it first, `laneOf`)
    const stolen = this.runOut(team, t),
      loose = this.looseValue(team, w.ours ?? 0, t);
    return (1 - w.risk) * v + (w.risk - w.lost) * loose - w.lost * stolen;
  }
  /**
   * The offense looks the floor over for what keeping the ball is worth: the man with it taking
   * his man off the dribble; the ball swung to each man the safest way and his shot off the catch,
   * the defense closing while it flies; and swung on again from him to each other man (the passer
   * cutting for it back too), each pass's own risk of being picked off or getting away counted in. Each look
   * is the look itself, with nothing after it. The shot he has now is what he is left with when
   * the clock leaves no time for anything else.
   */

  /** The chance a pass from him gets to the man clean, the safest way there (`passWays`). */
  cleanPass(from: Player, to: Player) {
    return 1 - this.safePass(from, to).risk;
  }
  /** The safest way to get it to him (`passWays`): how likely it doesn't get there clean, and
   *  how likely it is picked off. */
  safePass(from: Player, to: Player) {
    let best = { risk: 1, lost: 1, ours: 0 };
    for (const w of this.passWays(from, to)) if (w.risk < best.risk) best = w;
    return best;
  }
  /**
   * What a miss from his release is worth to his team, in half points: it comes down at the
   * textbook spot (`missSpot`: weak side, out as far as the shot was long), and his team gets the
   * board as often as its men's rebounding and nearness to there say (`boardShare`): the trip
   * going on with the shot clock reset (`boardFresh`), or the ball theirs (`handOver`). No miss is
   * flown and no rebound raced. `leaver`: a defender who leaves his man to go at the shot, counted
   * from where the contest leaves him, in front of the shooter (hoops-move.ts contestSpot).
   */
  missValue(p: Player, r: Release, t: number, leaver: Player | null = null) {
    const [rx, rz] = this.rim(p.team),
      [dx, dz] = missSpot(r.x, r.z, rx, rz),
      share = this.boardShare(p, r, t, dx, dz, leaver);
    return share * this.boardFresh(p.team) - (1 - share) * this.handOver(p.team, t);
  }
  /**
   * The share of a team's misses it gets back: each man's pull on the board, his rebounding
   * (`boardOf`: offensive less its edge for the shooting team, defensive for the other, as
   * `touchOf` scales a rating) and how near
   * he stands to where its misses come down (`dx`, `dz`: `missSpot`; `BOARD_NEAR`), summed for each team, the
   * defense's counted with its inside edge (`BOX_EDGE`). `leaver`: a defender
   * gone at the shot, as far toward his spot in front of the shooter as his legs get him by the
   * time it goes up. No rebound is played out for it.
   */
  private boardShare(
    p: Player,
    r: Release,
    t: number,
    dx: number,
    dz: number,
    leaver: Player | null,
  ) {
    const [rx, rz] = this.rim(p.team);
    let ours = 0,
      theirs = 0;
    for (const q of this.s.players) {
      let x = q.x,
        z = q.z;
      if (leaver && q.slot === leaver.slot) {
        const [cx, cz] = contestSpot(
            q,
            { x: r.bx, z: r.bz, radius: p.radius, height: p.height },
            rx,
            rz,
          ),
          l = K.len(cx - q.x, cz - q.z),
          k = l > 1e-6 ? Math.min(1, B.coverIn(q, cx, cz, t) / l) : 0;
        x = q.x + (cx - q.x) * k;
        z = q.z + (cz - q.z) * k;
      }
      const mine = q.team === p.team,
        pull = 1 / (O.touchOf(O.boardOf(q, mine)) * (1 + K.len(x - dx, z - dz) / BOARD_NEAR));
      if (mine) ours += pull;
      else theirs += pull;
    }
    return ours / (ours + theirs * BOX_EDGE);
  }

  /**
   * The finish at the end of a drive: he gets to the front of the rim when his legs get him
   * there, and goes up with a dunk if he can get it over the iron and it is the better look,
   * otherwise a layup, against every hand that can get there by the time he lets it go: none of
   * them sees it go up until he gets there and does, his own man chasing him to the rim all the
   * while and the rest holding where they are (the drive's race, `attackOn`, is the help that
   * gets in his way before then). `wait`: seconds before he sets off (a pass still on its way to
   * him).
   */
  finishValue(p: Player, wait = 0) {
    return this.finishAt(p, wait).v;
  }
  /**
   * `finishValue`, and the seconds until the ball leaves his hands on it. He goes up where the
   * speed his run carries him (hoops-ai.ts drive runs him through it) lets the ball go where it
   * would leave his hands going up standing in front of the rim: what he carries drifts him on
   * through the gather (`releaseOf`), so the faster he comes the farther out he goes up, never
   * from behind where he is.
   */
  finishAt(p: Player, wait = 0) {
    // (the finish he would go up with is the one for where he is, `finishes`: one, priced)
    const f = this.finishWay(p, wait);
    let best = -Infinity,
      at = Infinity,
      odds = NO_POINTS,
      goes: Release | null = null;
    if (f.move) {
      // (a shot off a move still to come: nobody sees it go up until he does; his
      // own man beaten on the way, `closingOut`)
      const v = this.atFinish(() => this.lookAt(p, f.move!, f.r!, f.t, true, false, null, f.start));
      if (v > best) [best, at, odds, goes] = [v, f.t, this.lastOdds, f.r];
    }
    // (how the finish he would go up with comes out: `shotOdds`)
    this.lastOdds = odds;
    return { v: best, t: at, odds, from: f.from, r: goes };
  }
  /**
   * The finish at the end of a drive of his as a read of the drive prices it: the finish priced
   * as he reads it himself (`finishAt`), on this tick's floor, whoever reads the drive (a reader
   * of the other team or a teammate deciding on his floor): never a shot forecast of their own.
   */
  private finishOf(p: Player, wait: number): { v: number; odds: readonly number[] } {
    const by = this.eyes;
    return by && by.slot !== p.slot
      ? this.thinking(p, () => this.finishAt(p, wait))
      : this.finishAt(p, wait);
  }

  /**
   * Where and when the finish he would go up with goes (`finishAt` without its price): the
   * move, the takeoff spot, the release, the seconds until it leaves his hands and until he takes
   * off (`start`). A block timed
   * on it and his next look on a drive read only these.
   */
  finishWay(p: Player, wait = 0) {
    const [rx, rz] = this.rim(p.team),
      d = K.len(rx - p.x, rz - p.z),
      // (the front of the rim is the floor's side of it: a man in behind it, under the glass,
      // goes up out in front on the line that mirrors his, never from behind the glass, where
      // every way up is into the back of it, `HB.deadFrom`)
      sx = Math.sign(rx) || 1,
      ux = d > 1e-6 ? sx * Math.abs((rx - p.x) / d) : sx,
      uz = d > 1e-6 ? (rz - p.z) / d : 0,
      load = dribbleLoad(p),
      // (how far in front of the rim he is now on that line: in behind it, nowhere in front)
      here = sx * (rx - p.x) >= 0 ? d : -1,
      // a takeoff `out` metres in front of the rim, at the speed his run has there; a man in
      // front already nearer than that goes up from where he is, on what he carries, as the play
      // has him (hoops-ai.ts drive: his look at the rim shoots where he stands), never back out
      spot = (out: number): [number, number, number, number] => {
        if (here >= 0 && here <= out) return [p.x, p.z, p.vx, p.vz];
        const x = rx - ux * out,
          z = rz - uz * out,
          v = B.speedAt(p, x, z, load);
        return [x, z, ux * v, uz * v];
      },
      // how far along his way to the rim a release lands (past its middle, positive)
      past = (r: Release) => (r.x - rx) * ux + (r.z - rz) * uz,
      first = spot(FINISH_FROM),
      move = this.finishes(p, first)[0] as string | undefined;
    if (!move)
      return {
        move: null,
        from: [first[0], first[1]] as [number, number],
        r: null,
        t: Infinity,
        start: wait,
      };
    const still = past(this.releaseOf(p, move, [first[0], first[1], 0, 0])),
      carried = past(this.releaseOf(p, move, first)),
      from = carried > still ? spot(FINISH_FROM + carried - still) : first,
      t = B.timeTo(p, from[0], from[1], false, load),
      r = this.releaseOf(p, move, from);
    return {
      move,
      from: [from[0], from[1]] as [number, number],
      r,
      t: wait + t + r.t,
      start: wait + t,
    };
  }
  /**
   * A gather step on the way to the rim (a euro step across his man, a hop step through him) and
   * the finish off it: where the step lands him facing the rim, `side` the way it goes, and what
   * the layup or dunk he goes up with from there is worth against the hands there by then.
   */
  stepValue(p: Player, step: string, side: number, without: Player | null = null) {
    const def = MOVES[step],
      [rx, rz] = this.rim(p.team),
      face = K.heading(rx - p.x, rz - p.z),
      root = def.root,
      end = root && root !== 'stick' ? root.path[root.path.length - 1] : [0, 0, 0],
      [x, z] = K.toWorld(p.x, p.z, face, end[1], end[2] * side),
      t = def.ticks * TICK,
      // he comes off it at the pace the step's own last stride leaves him, toward the rim
      path = root && root !== 'stick' ? root.path : null,
      last = path && path.length > 1 ? path[path.length - 2] : null,
      v =
        path && last
          ? Math.min(
              p.top,
              K.len(end[1] - last[1], end[2] - last[2]) / (Math.max(1, end[0] - last[0]) * TICK),
            )
          : 0,
      d = K.len(rx - x, rz - z) || 1,
      from: [number, number, number, number] = [x, z, ((rx - x) / d) * v, ((rz - z) / d) * v],
      at = (move: string) => {
        const r = this.releaseOf(p, move, from);
        return this.lookAt(p, move, r, t + r.t, true, false, without);
      },
      layup = at('layup'),
      odds = this.lastOdds;
    if (!this.canDunk(p, from)) return layup;
    // (how the one he goes up with comes out, for the read's odds)
    const dunk = at('dunk-one-hand');
    if (dunk < layup) this.lastOdds = odds;
    return Math.max(layup, dunk);
  }
  /**
   * A drive's line: past the hip of the man in front of him on his open side (the side he isn't
   * shading, or the drive's side), then to the front of the rim. The first point is where he is
   * headed now; null when nobody is in front of him.
   */
  driveLine(
    p: Player,
    foes: readonly Player[] = this.s.players,
  ): { past: [number, number] | null; rim: [number, number] } {
    const s = this.s,
      [rx, rz] = this.rim(p.team),
      a = s.attack[p.team],
      d = K.len(rx - p.x, rz - p.z) || 1,
      ux = (rx - p.x) / d,
      uz = (rz - p.z) / d,
      rim: [number, number] = [rx - a * FINISH_FROM, rz + s.driveSide * 0.5 * a];
    // the nearest man in front of him on his way, and any other there with him (a trap, a
    // hedge with the screener's man): a line past the nearest has to beat each of them to it
    let o: Player | null = null,
      near = Infinity;
    const with_: Player[] = [];
    for (const f of foes) {
      if (f.team === p.team) continue;
      const along = (f.x - p.x) * ux + (f.z - p.z) * uz,
        across = -(f.x - p.x) * uz + (f.z - p.z) * ux,
        wide = f.radius + p.radius + f.arm * 0.5;
      if (along <= 0 || along > IN_FRONT || along > d - FINISH_FROM) continue;
      if (Math.abs(across) <= wide && along < near) {
        if (o) with_.push(o);
        o = f;
        near = along;
      } else if (Math.abs(across) <= wide + f.arm * 0.5 + 2 * p.radius) with_.push(f);
    }
    if (!o) return { past: null, rim };
    const across = -(o.x - p.x) * uz + (o.z - p.z) * ux,
      wall = o.radius + p.radius,
      // by his hip on the side he leaves open; with another man there too, either side of him,
      // between the two of them (a split) or round the outside, whichever beats them both
      open = Math.abs(across) > 0.1 ? -Math.sign(across) : s.driveSide * a * (Math.sign(ux) || 1),
      sides = with_.length ? [open, -open] : [open];
    let past: [number, number] | null = null,
      best = -Infinity,
      bestRest = -Infinity;
    // as wide as beats him best: a wider line takes longer to run but he has farther to slide
    // to get in front of it (two lines the man in front of him gets to as soon: the one the
    // others there get to later, round the outside of them rather than at them)
    for (const side of sides)
      for (const wide of DRIVE_WIDTHS) {
        const by = wall + wide,
          x = o.x - uz * side * by + ux * HIP,
          z = o.z + ux * side * by + uz * HIP,
          tx = o.x - uz * side * wide + ux * HIP,
          tz = o.z + ux * side * wide + uz * HIP;
        // a line out of bounds or round behind the backboard goes nowhere
        if (Math.abs(x) > BASE - 0.6 || Math.abs(z) > SIDE - 0.6 || (x - rx) * a > -0.3) continue;
        const mine = B.timeTo(p, x, z, false, dribbleLoad(p));
        let margin = this.committed(o) + B.timeTo(o, tx, tz) - mine,
          rest = Infinity;
        // (each other man there gets a body to it once he is a body's width from it)
        for (const f of with_) {
          if (margin < best - DRIVE_TIE) break;
          const fl = K.len(f.x - x, f.z - z),
            reach = f.radius + p.radius,
            fx = fl > reach ? x + ((f.x - x) / fl) * reach : f.x,
            fz = fl > reach ? z + ((f.z - z) / fl) * reach : f.z;
          // (help or a trap steering there arriving stopped, hoops-ai.ts man)
          rest = Math.min(rest, this.committed(f) + B.timeToStop(f, fx, fz) - mine);
          margin = Math.min(margin, rest);
        }
        if (margin > best + DRIVE_TIE || (margin >= best - DRIVE_TIE && rest > bestRest)) {
          best = Math.max(best, margin);
          bestRest = rest;
          past = [x, z];
        }
      }
    return { past, rim };
  }
  /** Seconds until a man in a move he can't leave (up in the air on a contest, down on the
   *  floor) is out of it and can go anywhere: his jump hangs as long as he springs. */
  committed(o: Player) {
    if (K.free(o, MOVES)) return 0;
    const def = MOVES[o.move],
      hang = K.hangOf(o, GRAVITY);
    return (
      Math.max(0, K.timeAt(def, def.ticks, hang, o.rate) - K.timeAt(def, o.cursor, hang, o.rate)) *
      TICK
    );
  }
  /**
   * What taking it to the rim is worth from here (half its points), as a rated read: whether he
   * gets by his man (`getByChance`: his handle and speed against the man's perimeter defense and
   * speed, a body in the lane cutting it), whether help gets to the paint in front of him first
   * (`helpChance`), the finish against the defense as it stands (`finishOf`: the play's own make
   * chance, the contest and the whistle) or, with help there, the kick-out as far as he reads
   * one (his IQ, `KICK_FROM`), and the ball lost on the way (`DRIVE_LOSS`, his handle). Cut off,
   * the trip goes on from him (`goingOn`). `late`: a man who bit on a move: beaten. A man
   * holding a ball he has already dribbled can't put it down again: nothing. `helper`: the man
   * the defense sends to help (null: nobody leaves his man); left out, the nearest of theirs
   * who can. `wait`: seconds until he starts (a catch).
   */
  attackValue(
    p: Player,
    late: { o: Player; by: number } | null = null,
    wait = 0,
    helper?: Player | null,
    kickLook?: number,
  ) {
    if (p.picked && this.s.ball.controller === p.slot) {
      this.lastOdds = NO_POINTS;
      this.lastDrive = NO_DRIVE;
      return NO_PLAY;
    }
    const [rx, rz] = this.rim(p.team),
      theirs = this.team(this.other(p.team)).map((o) => o),
      man = late ? late.o : this.guardOn(p, theirs),
      by = late ? 1 : this.getByChance(p, man, theirs, rx, rz, wait),
      help = this.helpChance(p, man, theirs, rx, rz, wait, helper),
      fin = this.finishOf(p, wait),
      // (how long the drive takes him to the rim: the trip goes on from there when he is cut off)
      left = this.clockLeft() - wait - B.timeTo(p, rx, rz),
      hold = this.goingOn(p.team, left),
      // the kick-out when the help comes: the best pass he reads now, as much of it as his IQ
      // sees one; the rest the finish into the help
      kick =
        kickLook !== undefined
          ? Math.max(kickLook, hold)
          : this.s.ball.controller === p.slot
            ? this.passesSeen(p, this.mates(p)).reduce((m, r) => Math.max(m, r[1]), hold)
            : hold,
      sees = K.clamp((p.skill.iq - KICK_FROM) / (RATED_IQ - KICK_FROM), 0, 1),
      helped = Math.max(fin.v, sees * kick + (1 - sees) * fin.v),
      through = (1 - help) * fin.v + help * helped,
      lost = DRIVE_LOSS * O.touchOf(p.skill.keep),
      value = (1 - lost) * (by * through + (1 - by) * hold) - lost * this.runOut(p.team, wait);
    this.lastOdds = fin.odds;
    this.lastDrive = { through: by, fin: fin.v, odds: fin.odds };
    return value;
  }
  /**
   * The chance a driver gets by his man (`attackValue`), as a rated read: already by him (the man
   * not between him and the rim), he is by; otherwise his handle and speed against the man's
   * perimeter defense and speed, even ratings `GET_BY` of the time, each `GET_BY_SPREAD` points of
   * edge a step of the odds; another of theirs in the lane in his way (`LANE_BODY`) cuts it.
   */
  private getByChance(
    p: Player,
    man: Player | null,
    theirs: readonly Player[],
    rx: number,
    rz: number,
    wait = 0,
  ) {
    const ax = rx - p.x,
      az = rz - p.z,
      l2 = ax * ax + az * az || 1,
      // (how far along his way to the rim a man is, and how far off it)
      along = (o: Player) => ((o.x - p.x) * ax + (o.z - p.z) * az) / l2,
      off = (o: Player, k: number) => K.len(p.x + ax * k - o.x, p.z + az * k - o.z);
    if (!man) return 1;
    const k = along(man);
    if (k <= 0 || off(man, K.clamp(k, 0, 1)) > man.radius + p.radius + man.arm) return 1;
    const edge =
        (p.skill.handle + p.skill.speed - man.skill.contest - man.skill.speed) / 2 / GET_BY_SPREAD,
      even = DM.log(GET_BY / (1 - GET_BY));
    // (the roll the play makes on his drive, engine stayInFront: the same odds, `moveBy`)
    let by = 1 / (1 + DM.exp(-(even + edge)));
    // beaten on it he is a step behind on his own legs, and gets back in front of him on the way
    // as often as he wins the race there (`firstInFront`, as help gets there)
    by *= 1 - this.firstInFront(p, man, rx, rz, wait);
    for (const o of theirs) {
      if (o === man) continue;
      const a = along(o);
      if (a > 0 && a < 1 && off(o, a) < o.radius + p.radius + BALL_RADIUS) {
        by *= LANE_BODY;
        break;
      }
    }
    return by;
  }
  /**
   * The chance help gets to the paint in front of a drive before he does (`attackValue`): the
   * man the defense sends by its own rule (hoops-ai.ts helperOf; `helper` when one is named, none
   * when it is null), to the spot a step in front of the rim on his way, by how much sooner, a
   * man's read of a race (body.ts raceChance) a reaction wide.
   */
  private helpChance(
    p: Player,
    man: Player | null,
    theirs: readonly Player[],
    rx: number,
    rz: number,
    wait: number,
    helper?: Player | null,
  ) {
    if (helper === null) return 0;
    // (the man the defense sends, by its own rule, `AI.helperOf`)
    helper ??= AI.helperOf(
      this,
      p,
      theirs.filter((o) => o !== man),
    );
    if (!helper) return 0;
    let most = 0;
    for (const o of theirs) {
      if (o === man || (helper && o.slot !== helper.slot)) continue;
      most = Math.max(most, this.firstInFront(p, o, rx, rz, wait));
    }
    return most;
  }
  /** The chance a man of theirs gets in front of a drive before the driver does: to the spot a
   *  step in front of the rim on his way (`H.UNDER`), by how much sooner, a man's read of a race
   *  (body.ts raceChance) a reaction wide, the man a reaction late on it. The help's
   *  (`helpChance`) and the beaten man's getting back in front (`getByChance`). */
  private firstInFront(p: Player, o: Player, rx: number, rz: number, wait: number) {
    const l = K.len(rx - p.x, rz - p.z) || 1,
      x = rx - ((rx - p.x) / l) * H.UNDER,
      z = rz - ((rz - p.z) / l) * H.UNDER,
      mine = wait + B.timeTo(p, x, z, false);
    return B.raceChance((mine - B.timeTo(o, x, z)) / B.reactionOf(o));
  }
  /** A finish at the end of a drive read (`finishAt`, `closingOut`). */
  private atFinish<T>(look: () => T): T {
    this.finishing++;
    try {
      return look();
    } finally {
      this.finishing--;
    }
  }
  private finishing = 0;
  /** How the last drive forecast (`attackOn`) gets to the rim: the chance he gets there, and the
   *  finish he goes up with when he does and how it comes out. */
  private lastDrive: Drive = NO_DRIVE;
  /**
   * A man's look as one of his team's looks (`tripLook`): a look is what the trip
   * ends on when he takes it, so a drive is one as often as it gets to the rim (`lastDrive`): there,
   * the finish or his shot, whichever is better; stopped short of it, his shot. A drive that gets
   * nowhere adds nothing to his look: the trip going on from it is the team's, not his.
   */
  private lookWithDrive(jumper: number, jumperOdds: readonly number[], d: Drive) {
    const t = d.through,
      fin = d.fin > jumper;
    return {
      look: t * (fin ? d.fin : jumper) + (1 - t) * jumper,
      odds: jumperOdds.map((v, k) => t * (fin ? (d.odds[k] ?? 0) : v) + (1 - t) * v),
    };
  }
  /**
   * What going to work on his man with a move is worth (half points). A fake (a pump fake, a
   * jab, a hesitation): if his man goes with it (`biteOn`, the call his man makes), the drive he
   * starts once the move is done with his man as far behind as it left him; if not, the
   * possession goes on from where it was, the move's time later. A change of hands or a spin: the
   * ball goes past his man's hands (a hand there can knock it away), and it gets him by his man
   * as often as his handle and speed beat the man's defense and speed (`moveBy`): then the drive
   * with his man a reaction behind; if not, the trip going on past it. Out of a size-up the
   * move starts `from` ticks in, its wind-up done, `lead` seconds from now.
   */
  moveValue(p: Player, d: Player, move: string, from = 0, lead = 0) {
    const def = MOVES[move],
      t = (def.ticks - from) * TICK + lead;
    if (move === 'pump-fake' || move === 'jab-step' || move === 'hesitation') {
      const { bites, by } = this.fakeBite(p, d, move, t);
      // with his dribble used there is no drive: a pump fake buys him his shot with his man up
      // in the air past him
      const after = p.picked
        ? move === 'pump-fake'
          ? this.quality(p, this.pickShot(p), d)
          : -1
        : this.attackValue(p, { o: d, by });
      const on = this.carryOn(t, p.team);
      return bites * Math.max(after, on) + (1 - bites) * on;
    }
    // the ball past the man's hands on the way (its keys: a crossover in front of him, through
    // the legs low, behind the back away)
    const side = def.sided ? ((p.dribble?.hand ?? 'right') === 'right' ? -1 : 1) : 1;
    let poke = 0,
      poked = 0;
    // a dribble move (a change of hands, a spin) has no keys of its own: the ball goes on in the
    // dribble, on one hand's side and then the other's (hoops-controls.ts, the hand change); one
    // that keeps it in his hand (an in-and-out, a retreat) on that hand's side only
    const hand = p.dribble?.hand ?? 'right',
      keys: [number, string][] = def.ball?.length
        ? def.ball
        : P.HAND_CHANGE.includes(move)
          ? [
              [0, 'dribble-top-right'],
              [0, 'dribble-top-left'],
            ]
          : [[0, hand === 'right' ? 'dribble-top-right' : 'dribble-top-left']];
    for (const [, anchor] of keys) {
      const at = H.ANCHORS[anchor as H.AnchorName]?.at;
      if (!at) continue;
      const [bx, by, bz] = K.anchorPoint(p, at, AVERAGE_HEIGHT, def.ball?.length ? side : 1),
        gap = handGap(d, bx, by, bz);
      const strip = this.reachLoss(d, p, gap <= 0 ? 1 : 0, true, bx - d.x, bz - d.z);
      if (strip > poke)
        [poke, poked] = [strip, this.stripValue(d, p, [bx, by, bz], BALL_RADIUS, t)];
    }
    // and whether it gets him by his man, rated (`moveBy`: his handle and speed against the
    // man's perimeter defense and speed): by him, the drive with the man a reaction behind; not,
    // the trip going on past the move. Out of a retreat there is no getting by: it buys room.
    const by = move === 'retreat-dribble' ? 0 : this.moveBy(p, d),
      on = this.carryOn(t, p.team),
      after = by > 0 ? this.attackValue(p, { o: d, by: B.reactionOf(d) }) : on;
    return (1 - poke) * (by * Math.max(after, on) + (1 - by) * on) + poke * poked;
  }
  /**
   * Staying in front of the man dribbling, rated, as a video game's on-ball matchup: on each hard
   * change of his way (starting off, or a cut of `HARD_CUT` or more) the man guarding him rolls
   * his perimeter defense and speed against the man's handle and speed (`moveBy`, the same odds
   * every read of a move gives). Won, his stance goes as fast as the man does until the next
   * change (body `keepUp`); lost, he is a step beaten on his own legs, his slide slower than the
   * man's run until he turns and runs. Either way he sees each change a reaction late. One
   * system: a person's defender rolls the same, his own stick steering him.
   */
  private stayInFront() {
    const s = this.s,
      b = s.ball,
      h =
        s.phase === 'live' && b.state === 'dribble' && b.controller >= 0
          ? s.players[b.controller]
          : null,
      v = h ? K.speedOf(h) : 0;
    let cut = false;
    if (h) {
      const way = v >= MOVING ? K.heading(h.vx, h.vz) : null;
      if (way === null) h.cutWay = undefined;
      else if (h.cutWay === undefined || Math.abs(K.wrap(way - h.cutWay)) >= HARD_CUT) {
        h.cutWay = way;
        cut = true;
      }
    }
    for (const d of s.players) {
      if (!h || d.team === h.team || !this.guards(d, h)) {
        d.keepUp = undefined;
        d.front = undefined;
        continue;
      }
      if (cut || d.front?.on !== h.slot)
        d.front = { on: h.slot, won: !K.chance(s.luck, this.moveBy(h, d)) };
      d.keepUp = d.front.won ? v : undefined;
    }
  }
  /** The chance a dribble move gets a man by the man on him, rated: even ratings `GET_BY` of the
   *  time, each `GET_BY_SPREAD` points of edge in his handle and speed over the man's perimeter
   *  defense and speed a step of the odds (as `getByChance`). */
  moveBy(p: Player, d: Player) {
    const edge =
      (p.skill.handle + p.skill.speed - d.skill.contest - d.skill.speed) / 2 / GET_BY_SPREAD;
    return 1 / (1 + DM.exp(-(DM.log(GET_BY / (1 - GET_BY)) + edge)));
  }

  /**
   * Whether his man goes for a fake, and how long it has him going (`by`, seconds past the fake's
   * end `t`): his man's read of it (hoops-ai.ts readFake). On a pump fake, what he has seen of it
   * a reaction late by when a real shot would have him up, and then his jump's time in the air;
   * a jab or a hesitation he is with on sight, a guess, until he sees it part from the real
   * thing (on average his eye's error on the side he guessed), and a reaction after.
   */
  fakeBite(p: Player, d: Player, move: string, t: number) {
    const signal = signalOf({ ...p, move }, true),
      air = K.timeAt(
        MOVES.contest,
        MOVES.contest.markers?.land ?? MOVES.contest.ticks,
        K.hangOf(d, GRAVITY),
      ),
      pump = move === 'pump-fake',
      bites =
        1 -
        this.readsRight(
          d,
          p,
          signal,
          pump ? Math.max(0, this.goesUpAt(d, p) - B.reactionOf(d)) : 0,
        ),
      by = pump
        ? Math.max(0, air * TICK + B.reactionOf(d) - t)
        : Math.max(
            0,
            partedAt(p, signal, HALF_NORMAL * this.readSpread(d, p)) + B.reactionOf(d) - t,
          );
    return { bites, by };
  }
  /**
   * The up-and-under in the post: a pump fake, and if his man goes up on it (`fakeBite`) the step
   * through under him to the rim on the side away from him (`side`), its finish with him up in
   * the air past him (`stepValue`); if he doesn't, playing on from there.
   */
  upUnderValue(p: Player, d: Player, side: number) {
    const fake = MOVES['pump-fake'],
      t = fake.ticks * TICK,
      { bites, by } = this.fakeBite(p, d, 'pump-fake', t),
      step = MOVES['up-and-under'],
      finish = by > step.ticks * TICK ? this.stepValue(p, 'up-and-under', side, d) : -1,
      on = this.carryOn(t, p.team);
    return bites * Math.max(finish, on) + (1 - bites) * on;
  }
  /**
   * A pass fake to the man he would throw to (his best read pass), rated: whether the man
   * guarding that man bites (`fakeBite`: his read of it against how well it is sold), and if he
   * does, what that buys: the drive with him gone from the help (`attackValue`'s helper) or the
   * pass to any of the others; if not, the trip going on past the fake. Nobody is moved or
   * played on for it. The man it is faked to and what it is worth; null with nobody on him.
   */
  passFake(p: Player): { to: Player; value: number } | null {
    const read = this.bestRead(p),
      to = read?.[0];
    if (!to) return null;
    const d = this.team(this.other(p.team)).find((o) => AI.manOf(this, o)?.slot === to.slot);
    if (!d) return null;
    const t = MOVES['pass-fake'].ticks * TICK,
      { bites } = this.fakeBite(p, d, 'pass-fake', t),
      on = this.carryOn(t, p.team),
      helps = AI.helperOf(
        this,
        p,
        this.team(this.other(p.team)).filter((o) => !this.guards(o, p)),
      );
    let open = Math.max(
      on,
      p.picked ? -1 : this.attackValue(p, null, t, helps === d ? null : undefined),
    );
    for (const o of this.team(p.team))
      if (o !== p && o !== to) open = Math.max(open, this.passValue(p, o));
    return { to, value: bites * open + (1 - bites) * on };
  }
  /**
   * How far off a defender's eye is reading a motion his man shows him (m, one standard
   * deviation): a real one and its fake look the same until they part (hoops-move.ts tellOf),
   * and how soon he sees them part is how well he reads the game against how well the man sells
   * it (his court sense against the man's handle; READ_SPREAD rating points halve or double it).
   */
  readSpread(d: Player, m: Player) {
    const edge = d.skill.iq - m.skill.keep;
    return EYE * DM.pow(2, -edge / READ_SPREAD);
  }
  /** How long his swing takes to get his hand up to the middle of its reach (seconds). */
  riseOf(d: Player, move: string) {
    const def = MOVES[move],
      r = def.reach![0],
      hang = K.hangOf(d, GRAVITY);
    return ((K.timeAt(def, r.from, hang) + K.timeAt(def, r.to, hang)) / 2) * TICK;
  }
  /** Seconds into a man's jumper a defender has to go up to have his contest's hand there as it
   *  is let go. */
  goesUpAt(d: Player, m: Player) {
    const def = MOVES.jumper;
    return Math.max(
      0,
      K.timeAt(def, def.markers!.release!, K.hangOf(m, GRAVITY), K.paceOf(m, 'jumper')) * TICK -
        this.riseOf(d, 'contest'),
    );
  }
  /** His eye's error on one motion (m): drawn once, the first time he sees it. */
  readNoise(d: Player, m: Player) {
    // (his eye's own draw for this motion, `glance`'s stream: the same whenever he first reads
    // it, and never the ball's luck)
    const s = this.s;
    return (
      this.readSpread(d, m) * HB.gauss(K.luckAt(s.eye, d.slot * 16 + m.slot, m.shownAt, m.signal))
    );
  }
  /** How likely he is to read a motion right by the time he has seen `e` seconds of it: as
   *  likely as his eye's error is under what has parted by then (`readNoise`). */
  readsRight(d: Player, m: Player, signal: number, e: number) {
    return HB.phi(parted(m, signal, e) / this.readSpread(d, m));
  }
  /** What a step-back is worth: the jumper from where it lands him, his man as far off as the
   *  step took him by the time it goes up. */
  stepBackValue(p: Player, x: number, z: number) {
    const def = MOVES['step-back'],
      t = def.ticks * TICK,
      from: [number, number, number, number] = [x, z, 0, 0],
      // (behind the line where it lands him: the arc, or the straight line in the corner)
      three = this.threeAt(p.team, x, z, p.radius),
      move = three ? 'three' : 'jumper',
      r = this.releaseOf(p, move, from);
    return this.lookAt(p, move, r, t + r.t, true, three);
  }
  /**
   * A drive cut off at a point by a defender who got there first: he still has the ball, unless
   * the man in front of him gets a hand to the dribble at his hip on the far side, and the trip
   * goes on from there (`afterStop`), later by the time the drive took (`wait` seconds later
   * still when he sets off then). Stopped after a clock has run out, nothing.
   */
  stopped(p: Player, o: Player, x: number, z: number, wait = 0) {
    // (the way he was going when he got there)
    const l = K.len(x - p.x, z - p.z) || 1,
      ux = (x - p.x) / l,
      uz = (z - p.z) / l,
      wall = o.radius + p.radius,
      // the defender squared up on the line in front of him, facing him, the dribble at the hip
      // away from him
      ox = x + ux * wall,
      oz = z + uz * wall,
      bx = x - ux * DRIBBLE_HIP[2] * (p.height / AVERAGE_HEIGHT),
      bz = z - uz * DRIBBLE_HIP[2] * (p.height / AVERAGE_HEIGHT),
      by = DRIBBLE_HIP[1] * (p.height / AVERAGE_HEIGHT),
      dx = bx - ox,
      dz = bz - oz,
      dy = by - (o.reach - o.arm),
      gap = Math.sqrt(dx * dx + dy * dy + dz * dz) - o.arm - BALL_RADIUS,
      // (his hand at it if his arm gets there, landing off by his own error: reachLoss)
      strip = this.reachLoss(
        o,
        p,
        gap <= 0 ? 1 : 0,
        true,
        x - ox,
        z - oz,
        Math.min(BALL_RADIUS, -gap),
      ),
      t = wait + B.timeTo(p, x, z, false, dribbleLoad(p));
    if (t > this.clockLeft()) return -this.handOver(p.team);
    // knocked loose there, a race for it from where the two of them are (`stripValue`)
    const poked =
      strip > 0
        ? this.stripValue(o, p, [bx, by, bz], Math.min(BALL_RADIUS, -gap), t, [x, z, ox, oz])
        : 0;
    // every read of a drive reads it as far as where it is stopped: from there the trip goes on
    // (`tripRead`), the driver's own too: he picks what he does there (his pull-up, the kick)
    // once he is stopped, on a look of his then, never planned before he puts it down
    return (1 - strip) * this.afterStop(p.team, t) + strip * poked;
  }
  /**
   * The trip going on from a drive stopped `t` seconds from now: a new floor, the defense
   * collapsed on him and set, so the trip on from there is worth what holding the ball is with
   * the clock it has left (`goingOn`), never the man left open on the floor as it is now. A
   * stopped drive spends the open man it drove past: he is there for the touch now, not for the
   * one after the drive.
   */
  private afterStop(team: string, t: number) {
    return this.goingOn(team, this.clockLeft() - t);
  }
  /**
   * A drive going into a man who got in front of it at a point (`margin` seconds before the
   * driver gets there) rather than stopping short of him (`stop`, what stopping is worth): the
   * man is a wall to him (body.ts collide), so the body stops him there, nobody knocked off his
   * feet and no whistle, the same as stopping. Met after a clock has run out (`wait` seconds
   * before he sets off), nothing.
   */
  meetValue(p: Player, _o: Player, x: number, z: number, stop: number, wait = 0) {
    const t = Math.max(TICK, B.timeTo(p, x, z, false, dribbleLoad(p)));
    if (wait + t > this.clockLeft()) return -this.handOver(p.team);
    return stop;
  }
  /**
   * What a foul by him on a man of the team with the ball, not on a shot, gives it by the rules
   * now (half points): in the bonus the one and one or the two shots at the man's line, otherwise
   * the ball out of bounds and the possession going on, `after` seconds from now. Nobody on the
   * floor plays the foul count: what the half's fouls still to come might bring, or how many a
   * man can still commit, is in no read of a foul.
   */
  fouledValue(by: Player, on: Player, after = 0) {
    const s = this.s,
      fouls = (s.teamFouls[by.team] ?? 0) + 1,
      ft = O.freeThrowChance(on);
    // a foul after a clock has run out is no foul on the possession
    if (after > this.clockLeft()) return -this.handOver(on.team);
    if (fouls < BONUS)
      // short of it: the ball out of bounds with at least FOUL_CLOCK on the shot clock
      return this.goingOn(
        on.team,
        Math.min(
          Math.max(K.secondsOf(s.shotClock) - after, FOUL_CLOCK),
          K.secondsOf(s.clock) - after,
        ),
      );
    // the last free throw in hands the other team the ball to throw in; off the rim (the first
    // of a one and one too), a board the lane's inside spots give them
    const made = this.handOver(on.team, after),
      board = this.handOver(on.team, after),
      lastIn = fouls >= DOUBLE_BONUS ? ft : ft * ft;
    return (
      (fouls >= DOUBLE_BONUS ? ft : (ft * (1 + ft)) / 2) - lastIn * made - (1 - lastIn) * board
    );
  }
  isThree(p: Player) {
    return this.threeAt(p.team, p.x, p.z, p.radius);
  }
  /** Whether a shot from here is a three for this team: his feet (`foot` metres round where he
   *  stands, as far as his body: `outside`) all behind the line, none on it. */
  threeAt(team: string, x: number, z: number, foot: number) {
    const [rx, rz] = this.rim(team),
      a = this.s.attack[team],
      fromBase = BASE - x * a;
    return K.len(rx - x, rz - z) - foot > ARC || (Math.abs(z) - foot > CORNER && fromBase < 4.3);
  }
  /** For the book: how far his feet are behind the three-point line (m, `threeAt`'s own
   *  measure): behind it, more than nothing; on it or inside it, not. */
  private threeGap(team: string, x: number, z: number, foot: number) {
    const [rx, rz] = this.rim(team),
      a = this.s.attack[team],
      arc = K.len(rx - x, rz - z) - foot - ARC;
    return BASE - x * a < 4.3 ? Math.max(arc, Math.abs(z) - foot - CORNER) : arc;
  }
  /** For the book: how far he is inside the nearest line (m; out over it, less than nothing). */
  private lineGap(p: Player) {
    return Math.min(BASE - Math.abs(p.x), SIDE - Math.abs(p.z));
  }
  /**
   * The shot a man gets off the catch at a spot he gets to `t` seconds from now: a layup at the
   * rim, a hook close in, a jumper or a three out from there, against the defense closing on it
   * all that time.
   */
  lookFrom(o: Player, x: number, z: number, t: number) {
    const three = this.threeAt(o.team, x, z, o.radius);
    // (a look at the end of a move to a spot is the move's next play: its miss is the play after,
    // `missValue`)
    this.ahead++;
    try {
      // the shot he goes up with there, as he would pick it (`shotsAt`); off the
      // catch away from the rim his catch-and-shoot shot (`pickShot`)
      const [rx, rz] = this.rim(o.team),
        caught =
          (this.s.ball.controller !== o.slot || this.offCatch(o)) &&
          K.len(rx - x, rz - z) >= H.AT_RIM;
      return this.bestShot(
        caught ? [three ? 'three' : 'jumper'] : this.shotsAt(o, x, z, true),
        (move) => {
          const r = this.releaseOf(o, move, [x, z, 0, 0]);
          return this.lookAt(o, move, r, t + r.t, false, three, null, t);
        },
        (move, most) => {
          const r = this.releaseOf(o, move, [x, z, 0, 0]);
          return this.lookBound(o, move, r, t + r.t, false, three, most);
        },
      );
    } finally {
      this.ahead--;
    }
  }
  /** What a trip is worth (half points): a college trip's flat point (`TRIP_WORTH`), either
   *  team's (hoops-ai.ts ratedSwap splits a trip each way over a five by its men's ratings). */
  tripWorth() {
    return TRIP_WORTH;
  }
  /** Inside a look at the end of a move (`lookFrom`). */
  private ahead = 0;
  /**
   * The ways he can get the ball to a man from here, and how likely each is picked off or tipped:
   * a chest pass on a line, an overhead pass from up top, a bounce pass under the hands. Each
   * defender races the ball to points along its path (hoops-ai.ts jumpLane); a hand that gets to a
   * point before the ball does, where it goes by between his ankles and his reach, is on it. The
   * receiver's hands and body take the last of it.
   */
  passWays(from: Player, to: Player, without: Player | null = null) {
    // each throw to a man read once a tick, every read of it the same read: the passer's choice
    // (`passPlan`), the catcher's own look at the ball coming to him (`tripLook`, `safestPass`),
    // the surest way (`passWay`, `safePass`). Every caller takes the best of the ways by its own
    // measure from the same ways.
    const s = this.s,
      key = ((this.trial * 16 + from.slot) * 16 + to.slot) * 16 + (without ? without.slot + 1 : 0);
    if (this.waysNow?.s !== s || this.waysNow.tick !== s.tick)
      this.waysNow = { s, tick: s.tick, map: new Map() };
    let ways = this.waysNow.map.get(key);
    if (!ways) this.waysNow.map.set(key, (ways = this.readWays(from, to, without)));
    return ways;
  }
  /** Each throw to a man read once a tick (`passWays`). */
  private waysNow: {
    s: State;
    tick: number;
    map: Map<number, ReturnType<HoopsLive['readWays']>>;
  } | null = null;
  /** The ways to get it to him, every one read in full (`passWays`). */
  private readWays(from: Player, to: Player, without: Player | null) {
    // a man standing out of bounds has it out the moment he touches it
    if (this.outside(to)) return [];
    const b = this.s.ball,
      high = b.holder === from.slot && b.anchor === 'overhead',
      l = K.len(to.x - from.x, to.z - from.z) || 1,
      // from up over his head into a man posting up is the entry; a long one from there the
      // outlet
      post = to.move === 'post-up',
      // a long one with the ball in his hands goes up over his head and out (the outlet); a lob
      // is a touch pass up over a man in the way; a long pass over the defense is the outlet
      long = l > OUTLET_FROM && b.holder === from.slot,
      // a throw-in is a chest pass in, a bounce pass under the hands of the man up on him, or
      // the outlet over the top when it is long: never a lob from out of bounds
      inbound = b.state === 'dead' && from.slot === this.s.inbounder,
      throws = high
        ? [long ? 'outlet-pass' : post ? 'entry-pass' : 'overhead-pass']
        : inbound
          ? long
            ? OUTLET_THROWS
            : INBOUND_THROWS
          : this.textbookThrows(from, to, long, l <= OUTLET_FROM, post),
      // his normal pass is the one his hands are in: on the dribble to a man he faces, pushed
      // on off the bounce (`PUSHED`); holding it, or to a man he has to turn to, a chest pass
      pushed =
        b.state === 'dribble' &&
        b.controller === from.slot &&
        Math.abs(K.wrap(K.heading(to.x - from.x, to.z - from.z) - from.facing)) < H.PASS_ARC,
      kinds = pushed ? throws.map((k) => (k === 'chest-pass' ? 'dribble-pass' : k)) : throws;
    const ways = [];
    // the throw he makes is the textbook one (`textbookThrows`), never one priced against the
    // rest: the next of them only when the floor won't let him make the one before, or a flat
    // throw would go through the hands of the man on him (he passes around them, `handsInWay`)
    // (the throw he would make round the hands is his only when it is the surer: thrown round
    // them into the legs of the man on him, or where none of the rest gets it there, the one
    // through the hands is his throw after all)
    let round: { move: string; way: ReturnType<HoopsLive['throwWay']> } | null = null;
    for (let i = 0; i < kinds.length; i++) {
      const move = kinds[i];
      if (!round && i < kinds.length - 1 && lineThrow(move)) {
        const close =
          !inbound && l <= SIDE_PASS_DISTANCE && K.speedOf(from) <= SIDE_PASS_GATHER_SPEED
            ? this.sidePassGuard(from, to, l)
            : undefined;
        if (this.handsInWay(from, to, move, close)) {
          // Check only the hand away from the close defender. With a clean lane there is
          // no need to price a throw through him or the usual bounce fallback.
          const side = close ? this.throwWay(from, to, 'side-pass') : null;
          if (side && side.risk < SAFE_SIDE_PASS) {
            const way = this.roundBack(from, to, { move: side.move, way: side }, without);
            if (way) ways.push(way);
            break;
          }
          round = { move, way: this.throwWay(from, to, move) };
          if (side && (!round.way || side.risk < round.way.risk))
            round = { move: side.move, way: side };
          continue;
        }
      }
      const way = this.throwWay(from, to, move, without);
      if (way === undefined) continue;
      if (way && (!round?.way || way.risk < round.way.risk)) ways.push(way);
      else if (round?.way) {
        const back = this.roundBack(from, to, round, without);
        if (back) ways.push(back);
      }
      round = null;
      break;
    }
    if (round?.way) {
      const back = this.roundBack(from, to, round, without);
      if (back) ways.push(back);
    }
    // up to the rim for a man running at it who can meet it over the iron
    const oop = high || from.team !== to.team ? null : this.oopFor(from, to);
    const risk = oop ? this.passRisk(from, to, 'alley-oop-throw', oop.l, without) : null;
    if (oop && risk) ways.push({ move: 'alley-oop-throw', ...risk, fly: oop.fly });
    return ways;
  }
  /** The throw through the hands, his after all (`passWays`), read as the caller reads it:
   *  without the man it leaves out; read on the whole floor, it is the read already made. */
  private roundBack(
    from: Player,
    to: Player,
    round: { move: string; way: ReturnType<HoopsLive['throwWay']> },
    without: Player | null,
  ) {
    if (!without) return round.way;
    return this.throwWay(from, to, round.move, without);
  }
  /**
   * Whether a flat throw (a chest pass, an outlet, an overhead) from `from` to `to` goes through
   * the hands or into the body of the man on him: its straight line from where it leaves
   * his hands to the man's chest, at each point of it his man stands across, onto it as far as
   * knocks it off its way (`TIP_DEPTH`). A passer throws around the hands up in his face: under
   * them with a bounce, as the textbook has it. Hands in its way further on are its lane's
   * (`laneOf`).
   */
  handsInWay(from: Player, to: Player, move: string, blocker?: Player) {
    const w = PASS[move];
    if (!w || !lineThrow(move)) return false;
    const d = blocker ?? this.s.players.find((o) => o.team !== from.team && this.guards(o, from));
    if (!d) return false;
    const dx = to.x - from.x,
      dz = to.z - from.z,
      l = K.len(dx, dz) || 1,
      along = ((d.x - from.x) * dx + (d.z - from.z) * dz) / l;
    if (along <= 0 || along >= l) return false;
    const y0 = w.from * (from.height / AVERAGE_HEIGHT),
      y1 = this.catchHeight(move, to);
    // (the points of its line within his reach either side of where he stands across it)
    const reach = d.arm + d.radius;
    for (let a = Math.max(0, along - reach); a <= Math.min(l, along + reach); a += BALL_RADIUS) {
      const k = a / l,
        x = from.x + dx * k,
        y = y0 + (y1 - y0) * k,
        z = from.z + dz * k;
      // (his hands onto it, or the rest of him in its way: `bodyGap`)
      if (this.gripAt(d, x, y, z) > TIP_DEPTH || bodyGapAt(d, d.x, d.z, x, y, z)[0] < 0)
        return true;
    }
    return false;
  }
  /** A close body across the lane from the passer, using the aim of the throw. */
  private sidePassGuard(
    from: Player,
    to: { x: number; z: number },
    distance = K.len(to.x - from.x, to.z - from.z),
  ) {
    if (!distance) return undefined;
    const dx = to.x - from.x,
      dz = to.z - from.z,
      ux = dx / distance,
      uz = dz / distance;
    let near = Math.min(distance, SIDE_PASS_RANGE),
      blocker: Player | undefined;
    for (const d of this.s.players) {
      if (d.team === from.team) continue;
      const x = d.x - from.x,
        z = d.z - from.z,
        along = x * ux + z * uz;
      if (along <= 0 || along >= near || Math.abs(x * uz - z * ux) >= d.radius + BALL_RADIUS)
        continue;
      blocker = d;
      near = along;
    }
    return blocker;
  }
  private sidePassDir(by: Player, target: { x: number; z: number }, aim: number): 1 | -1 {
    const guard = this.sidePassGuard(by, target),
      side = guard ? K.toLocal(guard.x - by.x, guard.z - by.z, aim)[1] : 0;
    return Math.abs(side) < 0.05 ? (by.lastHand === 'left' ? -1 : 1) : side > 0 ? -1 : 1;
  }
  /**
   * One throw to a man from here and how likely it is picked off or tipped (`passWays`): none
   * (undefined) when he can't make it to him from here.
   */
  throwWay(from: Player, to: Player, move: string, without: Player | null = null) {
    const b = this.s.ball,
      l = K.len(to.x - from.x, to.z - from.z) || 1,
      chest = H.ANCHORS['two-hands-chest'].at[1] * (to.height / AVERAGE_HEIGHT);
    // (up over his head only from a hold: never off a live dribble, where the ball is at his
    // hip)
    if (move === 'overhead-pass' && b.state === 'dribble' && b.controller === from.slot)
      return undefined;
    // a lob is a front-court throw over a man in the way at the other end: never from or to a
    // man behind half court
    if (move === 'lob-pass' && (!this.inFront(from.team, from.x) || !this.inFront(to.team, to.x)))
      return undefined;
    const windup = this.windupOf(from, to, move),
      meet = this.meetOf(from.x, from.z, to, move, from, windup),
      // (from where he is as it leaves his hands: `throwFrom`)
      [fx, fz] = this.throwFrom(from, windup),
      distance = K.len(meet.at[0] - fx, meet.at[1] - fz);
    if (move === 'lob-pass' && distance > OUTLET_FROM) return undefined;
    // the staff never throws it back over half court: his feet behind it where it meets him
    // (`overAndBack`); a person may
    if (
      !from.controlled &&
      meet.body[0] * this.s.attack[to.team] - to.radius <= 0 &&
      this.overAndBack(from, to, move, meet)
    )
      return undefined;
    // a throw his arm doesn't get there is no way to get it to him (a lob is lofted on its own
    // arc: a touch pass, never a long one), nor a bounce pass none of his brings up off the
    // floor to his hands that far (`bouncePlan`)
    const w = PASS[move] ?? PASS['chest-pass'];
    if (move === 'bounce-pass') {
      const L = distance || 1,
        bp = this.bounceFor(from, to, L)?.plan;
      if (!bp) return undefined;
      // (from out of bounds, one that bounces on or over the line is out on him: no way in)
      if (outAt(fx + ((meet.at[0] - fx) / L) * bp.d1, fz + ((meet.at[1] - fz) / L) * bp.d1))
        return undefined;
    } else if (
      lineThrow(move) &&
      !armReaches(
        from,
        move,
        distance,
        this.catchHeight(move, to) - w.from * (from.height / AVERAGE_HEIGHT),
      )
    )
      return undefined;
    // the glass in the way: a throw the backboard (or the arm behind it) would stop is no way
    // to get it to him, on the flight the throw really takes (a bounce pass goes under it)
    if (
      move !== 'bounce-pass' &&
      this.glassStops(
        from,
        to,
        move,
        meet.at[0],
        move === 'lob-pass' ? this.highCatch(to) : chest,
        meet.at[1],
        meet.air,
      )
    )
      return undefined;
    // (the meeting just worked out: the lane read's own, the same throw from the same spot)
    const risk = this.passRisk(from, to, move, l, without, meet);
    return { move, ...risk, fly: windup + meet.air, meet };
  }
  /**
   * The throws a man makes to a man, by the textbook, the one he makes first: an outlet when it
   * is long; a lob to a man posting up whose defender fronts him (between him and the ball, as
   * the passer sees him); a bounce pass to a man posting up or cutting; a chest pass otherwise.
   * The next only when the one before is no way to get it there (`passWays`), last the lob up
   * over what is in the way when it is near enough for a touch pass. `long`: far
   * enough, with the ball in his hands, for the outlet; `lob`: near enough for a touch pass.
   */
  textbookThrows(from: Player, to: Player, long: boolean, lob: boolean, post: boolean) {
    if (long) return OUTLET_THROWS;
    const inside = lob ? INSIDE_THROWS : FAR_INSIDE;
    if (!post) return to.move === 'cut' ? inside : lob ? CHEST_THROWS : FAR_CHEST;
    const g = lob ? this.s.players.find((d) => d.team !== to.team && this.guards(d, to)) : null;
    return g && K.len(g.x - from.x, g.z - from.z) < K.len(to.x - from.x, to.z - from.z)
      ? FRONTED_THROWS
      : inside;
  }
  /**
   * Whether the backboard or the arm behind it stops a throw of this kind from `from` to
   * (tx, ty, tz) before it gets there: let go where the throw lets it go (its release anchor,
   * turned toward the mark) and flown on its own arc through the glass and the air (`throwPass`,
   * hoops-ball.ts fly). Only a throw that goes by a backboard is flown (`nearGlass`).
   */
  private glassStops(
    from: Player,
    to: Player,
    move: string,
    tx: number,
    ty: number,
    tz: number,
    seconds: number,
  ) {
    const k = from.height / AVERAGE_HEIGHT,
      def = MOVES[move],
      release = (def.markers?.release as number | undefined) ?? 0,
      keys = def.ball ?? [],
      key = [...keys].reverse().find(([t]) => t <= release) ?? keys[0],
      at = key ? H.ANCHORS[key[1] as keyof typeof H.ANCHORS].at : H.ANCHORS['two-hands-chest'].at,
      windup = this.windupOf(from, to, move),
      // (from where he is as it leaves his hands: `throwFrom`)
      [bx, bz] = this.throwFrom(from, windup),
      [rx, rz] = this.releaseAt(
        from,
        tx,
        tz,
        windup,
        [at[0] * k, at[2] * k],
        move,
        bx,
        bz,
        K.heading(to.x - from.x, to.z - from.z),
        to,
      ),
      rel: [number, number, number] = [rx, from.y + at[1] * k, rz];
    if (!HB.nearGlass(rel, [tx, ty, tz])) return false;
    // (the throw he makes, as he makes it in play: `throwVel`; flown as long as it can take to
    // get there, a throw his arm can't get there in its time slower than asked)
    const v = throwVel(from, move, rel, [tx, ty, tz], seconds),
      { path, m } = HB.fly(
        rel,
        v,
        Math.ceil(K.len(tx - rel[0], tz - rel[2]) / Math.max(1, K.len(v[0], v[2])) / TICK) +
          FLOWN_PAST,
      );
    let arrive = 1,
      best = Infinity;
    for (let i = 1; i * 3 < path.length; i++) {
      const d =
        K.len(path[i * 3] - tx, path[i * 3 + 2] - tz) + Math.abs(path[i * 3 + 1] - ty) * 0.5;
      if (d < best) [best, arrive] = [d, i];
    }
    const by = arrive * TICK;
    return (m.dead >= 0 && m.dead <= by) || (m.board >= 0 && m.board <= by);
  }
  /** How likely a pass of this kind doesn't get to him clean (`risk`): a hand on it on the way
   *  (`laneOf`), or thrown far enough off him that his hands can't take it; and how likely it is
   *  picked off outright (`lost`), the rest coming loose. */
  private passRisk(
    from: Player,
    to: Player,
    move: string,
    l: number,
    without: Player | null,
    meet?: ReturnType<HoopsLive['meetOf']>,
  ) {
    const spread = this.passSpread(from, to, move, l),
      // (his hands in the catch the height it comes to him at has him in, as in play: `catchFor`)
      grab =
        MOVES[catchAt(to, this.catchHeight(move, to))].reach![0].radius *
        (to.height / AVERAGE_HEIGHT),
      // off by more than his hands reach, the way a throw's miss spreads around its mark
      wide = DM.exp(-(grab * grab) / (2 * spread * spread));
    const lane = this.laneOf(from, to, move, without, meet);
    // in his hands, one he drops: a single roll on his ball security (the catch, passHands)
    const fumble = O.dropChance(to);
    const miss = wide + fumble;
    // (one thrown off his hands or fumbled is loose: the passer reads it as theirs, as he reads
    // one off a hand in the lane, `laneOf`)
    const ours = miss > 1e-9 ? (lane.hit * lane.ours) / (lane.hit + miss) : lane.ours;
    return {
      risk: 1 - (1 - lane.hit) * (1 - wide) * (1 - fumble),
      lost: lane.picked,
      ours,
    };
  }
  /**
   * How far off a pass may go (the spread of its miss along and across, metres): his throw at a
   * mark that far (hoops-odds.ts throwSpread), wider with a hand at the ball and on the move
   * (never for tired legs). A no-look pass is thrown without looking at him: wider, and at where he was when
   * the passer looked away, so a man on the move is missed by as far as he went during the throw.
   */
  private passSpread(p: Player, to: Player, move: string, l: number) {
    const b = this.s.ball,
      near = this.nearestFoe(p),
      pressure = near ? contestOf(handGap(near, b.x, b.y, b.z)) : 0,
      aim = O.throwSpread(p, l, pressure, this.onTheMove(p, move));
    if (!BLIND.has(move)) return aim;
    // he doesn't see it coming until a reaction after it leaves the hand (hoops-ai.ts offBall):
    // until then he goes on the way he was going
    // (its windup from where he started it: thrown now, since it began; read ahead, from the
    // ball where it is in his hands, `doneAt`)
    const end = MOVES[move].markers!.release as number,
      release =
        p.move === move ? end - p.cursor + (this.s.tick - p.since) : end - this.doneAt(p, move),
      blind =
        K.speedOf(to) *
        Math.min(release * TICK + this.airOf(move, l, to, p), release * TICK + B.reactionOf(to));
    return Math.sqrt(aim * NO_LOOK_SPREAD * (aim * NO_LOOK_SPREAD) + blind * blind);
  }
  /**
   * An alley-oop to him: where it is thrown (out in front of the iron on his way in), how far,
   * and how long it takes to get there. Null unless he is running at the rim, his legs get him
   * there by the time it does, and his jump puts it over the iron.
   */
  oopFor(from: Player, to: Player) {
    const [rx, rz] = this.rim(to.team),
      d = K.len(to.x - rx, to.z - rz) || 1,
      toward = ((rx - to.x) * to.vx + (rz - to.z) * to.vz) / d;
    if (toward < 2 || d > 6 || this.oopReach(to).y - H.RIM_HEIGHT < DUNK_OVER) return null;
    const x = rx + ((to.x - rx) / d) * OOP_OUT,
      z = rz + ((to.z - rz) / d) * OOP_OUT,
      l = K.len(x - from.x, z - from.z),
      fly = this.flyOf('alley-oop-throw', l, to, from),
      reach = MOVES['dunk-alley-oop'].reach![0].radius;
    if (B.coverIn(to, x, z, fly, false) < K.len(x - to.x, z - to.z) - reach) return null;
    return { x, z, l, fly };
  }
  /** How far past a ball's middle his reach goes with his feet set `off` from where it comes by
   *  at height `y`, his arm out from his shoulder to it (touch: a man not in a reach). */
  laneDepth(d: Player, off: number, y: number) {
    return d.arm - K.len(off, y - shoulder(d)[1]);
  }
  /**
   * Going up for a ball over his raised hands (catch-high): how many ticks after he starts the
   * jump his hands meet it at this height on the way up, or -1 if they never get there. The man
   * it is thrown to and the man trying to take it away jump the same way.
   */
  goUpAt(p: Player, y: number) {
    // (off the spot he is steered onto stopped, `highSpotAt`: his legs leave the floor on his
    // standing jump, as the play's takeoff has him there, never the running one he has on his
    // way to it)
    STANDING.takeoff = B.standingTakeoff(p);
    const def = MOVES['catch-high'],
      r = def.reach![0],
      k = p.height / AVERAGE_HEIGHT,
      up = STANDING as unknown as K.Mover,
      spring = K.springOf(up, GRAVITY);
    for (let c = r.from; c <= r.to; c++)
      if (Math.abs(y - (r.at[1] * k + K.liftAt(def, c, GRAVITY, spring))) <= r.radius * k)
        return Math.round(K.timeAt(def, c, K.hangOf(up, GRAVITY)));
    return -1;
  }
  /** How high his hands meet a lob, up in the air for it (catch-high). */
  highCatch(p: Player) {
    const def = MOVES['catch-high'];
    return (
      def.reach![0].at[1] * (p.height / AVERAGE_HEIGHT) +
      K.liftAt(def, def.markers!.secure as number, GRAVITY, K.springOf(p, GRAVITY))
    );
  }
  /** How high his hands meet an alley-oop at the top of his jump for it. */
  oopReach(p: Player) {
    const def = MOVES['dunk-alley-oop'];
    return {
      y:
        def.reach![0].at[1] * (p.height / AVERAGE_HEIGHT) +
        K.liftAt(def, def.markers!.secure as number, GRAVITY, K.springOf(p, GRAVITY)),
    };
  }
  /**
   * How a man takes a pass coming to him: up in the air for one over his catch (catch-high);
   * bent down for one under it (catch-low);
   * into his shot for a shooter whose feet are set where his shot off it beats holding it
   * (catch-shoot); otherwise in both hands at his chest.
   */
  catchFor(p: Player) {
    const b = this.s.ball,
      f = b.flight,
      t = f ? (f.arrive - this.s.tick) * TICK : 0;
    if (f) {
      const by = catchAt(p, K.arcAt(b, f.arrive)[1]);
      if (by !== 'catch') return by;
    }
    if (p.controlled || !this.setBy(p, 'catch-shoot')) return 'catch';
    // (against what the ball is worth in his hands off the catch otherwise: his drive off this
    // catch, read now, or the trip going on, what the pass to him was thrown for, `fromCatch`)
    const from = this.fromCatch(
      p,
      t,
      this.thinking(p, () => this.catchDrive(p, t)),
    );
    return this.catchShot(p, t) >= from ? 'catch-shoot' : 'catch';
  }
  /** The surest way to get it to him, looking at him (an inbound, or whether he is open): the
   *  one least likely picked off, and how likely that is. */
  passWay(from: Player, to: Player, without: Player | null = null) {
    let best = { move: 'chest-pass', risk: 1, lost: 1, fly: 0 };
    for (const w of this.passWays(from, to, without))
      if (!BLIND.has(w.move) && w.move !== 'alley-oop-throw' && w.risk < best.risk) best = w;
    return best;
  }
  laneRisk(from: Player, to: Player, without: Player | null = null) {
    return this.passWay(from, to, without).risk;
  }
  /**
   * The man a pass is going to as `p` reads it: the man it is thrown to, once he has read the
   * throw (a throw shows where it is going, hoops-move.ts SIGNAL; a no-look shows nothing:
   * `shows`, `sawThrow`) or seen it in the air (`seesPass`). The answer, as the pass read has it
   * (laneOf: the man on the catch closes out to him), never the way the thrower happens to face
   * or who stands nearest where it comes down; his eye's miss is in where he sees it come down
   * (`landSeen`). Nobody otherwise: who it is meant for is the thrower's.
   */
  passReadFor(p: Player): Player | null {
    const s = this.s,
      b = s.ball;
    if (b.state === 'pass' && b.landX !== undefined) {
      if (s.passer < 0) return null;
      // (read coming in the windup, or seen once it is in the air: the man it was thrown to,
      // as the passer's read of the throw has him; his eye's miss is where he sees it coming
      // down, never who it is for)
      return this.seesPass(p) || this.sawThrow(p) ? this.thrownTo() : null;
    }
    const h = b.holder >= 0 ? s.players[b.holder] : null;
    if (!h || h.team === p.team) return null;
    if (this.shows(p, h) !== SIGNAL.pass) return null;
    return this.thrownTo();
  }
  /** The man a throw is going to (`passReadFor`: where a throw shows it is going). */
  private thrownTo(): Player | null {
    const r = this.s.receiver;
    return r >= 0 ? this.s.players[r] : null;
  }
  /** Whether a man has read the pass in the air: a reaction after it leaves the hand, two after
   *  a no-look (he went the way the passer looked first), slower as his legs tire
   *  (body.ts reactionOf, the reaction his legs go on: `passSeenIn`). */
  seesPass(p: Player) {
    const s = this.s;
    return (s.tick - s.passTick) * TICK > passSeenIn(p, s.passBlind);
  }
  /** Whether a man read the pass in the air coming before it left the passer's hands: it showed
   *  where it was going for his reaction in the windup (`shows`, `passShown`), so he has it read
   *  from its release on, never losing it as it goes up. */
  sawThrow(p: Player) {
    const s = this.s;
    return s.passShown >= 0 && (s.passTick - s.passShown) * TICK >= B.reactionOf(p);
  }
  /**
   * Seconds from starting a pass of this kind to the ball getting to a man this far away: its
   * windup, then the time it flies to meet him (`meetOf`), the throw's own: thrown from where it
   * leaves the passer's hands to the man as his legs have him then, a man standing for it coming
   * up its line to it. From where the passer stands, as the throw in play goes; from a spot `l`
   * away from the man on the passer's side of him, thrown from there.
   */
  flyOf(move: string, l: number, to: Player, by: Player) {
    const windup = this.windupOf(by, to, move),
      d = K.len(by.x - to.x, by.z - to.z);
    if (Math.abs(l - d) < 1e-6) return windup + this.meetOf(by.x, by.z, to, move, by, windup).air;
    const k = d > 1e-9 ? l / d : 1,
      ux = d > 1e-9 ? by.x - to.x : l,
      uz = d > 1e-9 ? by.z - to.z : 0;
    return windup + this.meetOf(to.x + ux * k, to.z + uz * k, to, move, by).air;
  }
  /** Seconds from starting a throw to it leaving his hands: his turn to the man, as far as the
   *  throw needs it (`PASS_ARC`), and its windup to the release. */
  windupOf(by: Player, to: { x: number; z: number }, move: string) {
    const release =
      (((MOVES[move]?.markers?.release as number) ?? 8) - this.doneAt(by, move)) * TICK;
    // (round his back, or pushed on off the bounce to a man he faces: no turn)
    if (UNTURNED.has(move) || PUSHED.has(move)) return release;
    // he turns to it from the start of the throw (its aim); the throw holds at its hold tick
    // only while he still isn't turned to it, at most its `holdMax` (`holding`, run.ts advance)
    const def = MOVES[move],
      off = Math.abs(K.wrap(K.heading(to.x - by.x, to.z - by.z) - by.facing)) - H.PASS_ARC;
    if (off <= 0 || !def?.hold) return release;
    const toHold = (def.hold[0] - this.doneAt(by, move)) * TICK,
      wait = K.clamp(off / by.turn - toHold, 0, (def.holdMax ?? 0) * TICK);
    return release + wait;
  }
  /** The ticks of a throw already done with the ball where it is in his hands: it starts from
   *  its key there (at his chest the gather off the dribble done, hoops.ts GATHER; up over his
   *  head the raise too, RAISE). Off the dribble every throw is from its start. */
  doneAt(by: Player, move: string) {
    const b = this.s.ball;
    if (b.holder !== by.slot || b.state === 'dribble') return 0;
    return MOVES[move]?.ball?.find(([, at]) => at === b.anchor)?.[0] ?? 0;
  }
  /** The way he faces as a throw at (tx, tz) leaves his hands `windup` seconds from now: turned
   *  toward it from the way he faces now, as far as he turns in that time (hoops-run.ts, a move's
   *  aim; round his back, not at all), and the ball where the throw lets it go in front of him
   *  that way: `at` its release anchor's (forward, side) at his size, to the side the throw goes
   *  (`sideTo` round his back, his right otherwise, as the play starts it). */
  releaseAt(
    by: Player,
    tx: number,
    tz: number,
    windup: number,
    at: readonly [number, number],
    move: string,
    bx = by.x,
    bz = by.z,
    // (the way the throw turns him: its aim as the play starts it, at the man from where each is
    // as it starts, `pass`; a near about-face turns him the way that aim has it, never the way the
    // spot it is thrown to would)
    aim = K.heading(tx - bx, tz - bz),
    target?: { x: number; z: number },
  ) {
    const most = UNTURNED.has(move) ? 0 : by.turn * windup,
      face = by.facing + K.clamp(K.wrap(aim - by.facing), -most, most),
      side = UNTURNED.has(move)
        ? sideTo(by, { x: tx, z: tz })
        : PUSHED.has(move)
          ? // (off the hand he dribbles with: before the throw his dribble's, after it the
            // move's side)
            by.dribble
            ? by.dribble.hand === 'left'
              ? -1
              : 1
            : by.move === move && by.dir
              ? by.dir
              : 1
          : move === 'side-pass'
            ? this.sidePassDir(by, target ?? { x: tx, z: tz }, aim)
            : 1;
    return K.toWorld(bx, bz, face, at[0], at[1] * side) as [number, number];
  }
  /** How high a pass of this kind comes to his hands: an alley-oop at the top of his jump for
   *  it, a lob up over him, a bounce pass up off the floor into the low half of his catch (at his
   *  waist), the rest at his chest. */
  private catchHeight(move: string, to: Player) {
    const grab = MOVES.catch.reach![0];
    return move === 'alley-oop-throw'
      ? this.oopReach(to).y
      : move === 'lob-pass'
        ? this.highCatch(to)
        : move === 'bounce-pass'
          ? (grab.at[1] - grab.radius / 2) * (to.height / AVERAGE_HEIGHT)
          : H.ANCHORS['two-hands-chest'].at[1] * (to.height / AVERAGE_HEIGHT);
  }
  /** The bounce pass `by` throws to `to` `l` m away (`bouncePlan`), or null when none of his
   *  comes up off the floor to his hands that far. */
  bounceFor(by: Player, to: Player, l: number) {
    return bounceChoice(
      throwSpeed(by, 'bounce-pass'),
      l,
      PASS['bounce-pass'].from * (by.height / AVERAGE_HEIGHT),
      this.catchHeight('bounce-pass', to),
    );
  }
  /** Seconds in the air for a pass of this kind this far, from his hands to where it comes to
   *  him: a line thrown as hard as its length asks (`passSpeed`), or an arc thrown up at its
   *  angle (hoops-ball.ts throwAt). */
  private airOf(move: string, l: number, to: Player, by: Player) {
    const w = PASS[move] ?? PASS['chest-pass'],
      // (from his hands where the throw lets it go, his size: `laneOf`, `throwPass`)
      rise = this.catchHeight(move, to) - by.y - w.from * (by.height / AVERAGE_HEIGHT),
      // (a bounce pass down into the floor and up off it, `bouncePlan`)
      bounced = move === 'bounce-pass' ? this.bounceFor(by, to, l) : null;
    // (its time down to the floor and up off it to him, given: `bounceAt`)
    if (bounced) return bounced.plan.air;
    if (move === 'lob-pass') return lobAir(l, rise);
    if (w.arc) return HB.arcTime(l, rise, w.arc);
    // (a line thrown as hard as its length asks, `passSpeed`; one that soft can't get there on a
    // line, as hard as his arm throws it)
    const soft = flownThrow(passSpeed(by, move, l), l, rise);
    return Math.max(
      SHORTEST_PASS,
      (soft.speed === Infinity ? flownThrow(throwSpeed(by, move), l, rise) : soft).t,
    );
  }
  /** Where a pass is thrown for a man it gets to `seconds` after it leaves the hand: where his
   *  legs will have him going on as they are (he catches it on the move), but never past where the speed he
   *  carries into the catch still lets him stop inside the lines (`high`: caught up in the air,
   *  after drifting the whole of his hang first). */
  passLead(to: Player, seconds: number, high = false): [number, number] {
    // (his legs carrying on with what they were last asked, on his ratings: his speed-up to
    // as fast as he asks and no faster than his top, his plant to slow and turn, and stopped
    // at the spot he is going to once he gets there, body.ts onCourse; and how he is going as
    // it gets there: inside the lines by the room he needs to stop from that, never from how he
    // is going now)
    const at = B.onCourse(to, Math.max(0, seconds)),
      x = to.x + at[0],
      z = to.z + at[1],
      vx = at[2],
      vz = at[3],
      hang = high ? highHang(to) : 0,
      inX = to.radius + LINE_GAP + Math.abs(vx) * hang + B.stopIn(to, vx, FLOOR),
      inZ = to.radius + LINE_GAP + Math.abs(vz) * hang + B.stopIn(to, vz, FLOOR);
    return [K.clamp(x, -BASE + inX, BASE - inX), K.clamp(z, -SIDE + inZ, SIDE - inZ)];
  }
  /**
   * Where and how long a pass of this kind, let go from (`fx`, `fz`) `windup` seconds from now,
   * flies to meet a man going on as he is: thrown to his hands where he is after the time the
   * ball takes to reach him where he stands now (`passLead`, his hands out in front of him the
   * way he faces to catch it), its time in the air as far as that is (`airOf`). A man coming to the ball meets it sooner and nearer, one
   * going away later and farther; a man standing for it steps to meet it.
   */
  meetOf(fx: number, fz: number, to: Player, move: string, by: Player, windup = 0) {
    return this.throwRead(to, move, by, windup, () => this.meetNow(fx, fz, to, move, by, windup));
  }
  /** A read of a throw (`meetOf`, `laneOf`) of `move` by `by` to `to`, let go `windup` seconds
   *  from now: the man it goes to steers round the man on him where that throw has him, his spot
   *  off him until he reads the throw and his close-out from then (`followOf`, `throwing`); every
   *  other man has the bodies on as they are going (body.ts `DODGE.throw`). */
  private throwRead<T>(to: Player, move: string, by: Player, windup: number, read: () => T): T {
    const was = B.DODGE.throw,
      wasTo = B.DODGE.throwTo,
      had = this.throwing;
    B.DODGE.throw = ++this.throwSeq;
    B.DODGE.throwTo = to.slot;
    this.throwing = {
      to: to.slot,
      windup,
      start: this.closeStart(move, by, windup),
      after: null,
    };
    try {
      return read();
    } finally {
      B.DODGE.throw = was;
      B.DODGE.throwTo = wasTo;
      this.throwing = had;
    }
  }
  /** The throw being read (`throwRead`): the man it goes to, when it leaves the hands, when each
   *  man of theirs starts on it (`closeStart`), and the man each of theirs holds his ground on
   *  once it is out of the hands (the cross-over's, `laneNow`; null till it is read). */
  private throwing: {
    to: number;
    windup: number;
    start: (d: Player) => number;
    after: ((d: Player) => number) | null;
  } | null = null;
  /** Whether the bodies a man steers round in a throw's read go as that throw has them (body.ts
   *  `DODGE.byThrow`): the man it goes to (his man going with him, `followOf`), and a man of
   *  theirs who has another man to hold his ground on once it is out of the hands, or who meets
   *  the man with it now (`heldOf`). */
  readonly byThrow = (b: B.Body) => {
    const th = this.throwing,
      slot = (b as Player).slot,
      p = typeof slot === 'number' ? this.s.players[slot] : undefined;
    if (!th || !p) return false;
    if (slot === th.to) return true;
    if (!th.after || p.team === this.s.possession) return false;
    return p.into >= 0 || th.after(p) !== (p.cover >= 0 ? p.cover : p.mark);
  };
  /** For a man of the defense (`me`), whether he holds his ground on the body `o` of his bodies
   *  `on` seconds from now (body.ts Obstacle `holdAt`): in a throw's read, once it is out of the
   *  hands, only on the man the cross-over gives him (or a box out's man), nobody's dribble to
   *  meet with the ball in the air (hoops-move.ts around, hoops-ai.ts meets); otherwise as the
   *  play has him now. Null for a man of the offense. */
  private heldOf(me: Player, o: B.Obstacle): ((on: number) => boolean) | null {
    if (me.team === this.s.possession) return null;
    return (on) => {
      const th = this.throwing;
      if (!th?.after || on <= th.windup + 1e-9) return !!o.hold;
      return o.felt || (o.slot ?? -1) === th.after(me);
    };
  }
  private throwSeq = 0;
  /** When a man of theirs starts on a throw of `move` by `by` let go `windup` seconds from now:
   *  in its windup once he sees it coming, his reaction, when it shows where it is going (not a
   *  throw-in's: the ball is nobody's, hoops-ai.ts passComing); otherwise once he sees it in the
   *  air, a no-look a reaction later (`seesPass`). The play's own (hoops-ai.ts passComing). */
  closeStart(move: string, by: Player, windup: number) {
    const blind = BLIND.has(move),
      shows = showsPass(move) && !(this.s.phase === 'set' && by.slot === this.s.inbounder);
    return (d: Player) =>
      shows && B.reactionOf(d) <= windup ? B.reactionOf(d) : windup + passSeenIn(d, blind);
  }
  private meetNow(fx: number, fz: number, to: Player, move: string, by: Player, windup = 0) {
    // (read before the throw: from where the passer is as it leaves his hands, `throwFrom`, to
    // the man as his legs have him then, which is how the throw reads him at its release,
    // `throwPass`: where he is, how he is going, standing or on the move, `atRelease`)
    if (windup > 0) {
      [fx, fz] = this.throwFrom(by, windup);
      to = this.atRelease(to, windup);
    }
    const high = move === 'lob-pass',
      // a man standing for it comes to the ball as it comes to him: from when it leaves the
      // passer's hands (he watched it thrown; a no-look once he sees it, as late as the defense
      // does: `passSeenIn`), as in
      // play (hoops-ai.ts offBall, goGet), as far as his legs take him toward the passer by the
      // time his hands go to it (his catch started in time to have it as it gets there, up in
      // the air for a lob: body.ts coverIn), never more than half the way (the ball has to fly
      // some of it)
      standing = K.speedOf(to) < MOVING,
      lag = BLIND.has(move) ? passSeenIn(to, true) : 0,
      grab = MOVES[high ? 'catch-high' : 'catch'],
      hands = K.timeAt(grab, (grab.markers?.secure as number) ?? 0, K.hangOf(to, GRAVITY)) * TICK,
      // (to his hands, out in front of him the way he faces for it: the way he is going, or to
      // the passer standing)
      out = grab.reach![0].at[0] * (to.height / AVERAGE_HEIGHT),
      v = K.speedOf(to),
      // (how far it has to go to him as it leaves the hands)
      d0 = K.len(fx - to.x, fz - to.z) || 1,
      // (his hands, and where he is: `body`)
      body: [number, number] = [0, 0],
      meet = (t: number): [number, number] => {
        let [x, z] = this.passLead(to, t, high);
        if (!standing) {
          [body[0], body[1]] = [x, z];
          return [x + (to.vx / v) * out, z + (to.vz / v) * out];
        }
        // (his steering brings him to it stopped, goGet: braking onto as far as he comes)
        const k =
          Math.min(
            B.coverInStop(
              to,
              to.x + (fx - to.x) / 2,
              to.z + (fz - to.z) / 2,
              Math.max(0, t - hands),
              lag,
            ),
            d0 / 2,
          ) / d0;
        x += (fx - to.x) * k;
        z += (fz - to.z) * k;
        [body[0], body[1]] = [x, z];
        const l = K.len(fx - x, fz - z) || 1;
        return [
          x + ((fx - x) / l) * Math.min(out, l / 2),
          z + ((fz - z) / l) * Math.min(out, l / 2),
        ];
      };
    // the ball gets there when he does: to a man on the move, a line thrown to be there in that
    // time, as soft as that is and never harder than his arm (one his arm can't get there that
    // soon gets there as soon as it can, `throwVel`); a man standing for it comes up the ball's
    // own line to it, so it is thrown as hard as his arm throws it and meets him on the way
    // (`hold` 0); a lob and a bounce in the time their own throw takes. The answer: the time he
    // has to get there (`lead`) the time it flies to where that has him, from the ball's time to
    // him as he is now, solved on the secant to a quarter tick (`MEET_TOL`): a man coming to it
    // meets it nearer the passer, sooner
    let lead = this.airOf(move, d0, to, by),
      at = meet(lead),
      hold = standing ? 0 : lead,
      air = this.meetAir(move, K.len(at[0] - fx, at[1] - fz), to, by, hold),
      t0 = lead,
      g0 = lead - air,
      t1 = air,
      // (the times either side of the answer met so far, too soon and too late, a step never
      // going outside them: halving when it would; and the nearest of them the answer if it isn't
      // met to the quarter tick)
      lo = g0 < 0 ? t0 : 0,
      hi = g0 > 0 ? t0 : Infinity,
      best = t0,
      bestG = Math.abs(g0);
    for (let i = 0; i < MEET_SOLVE && Math.abs(lead - air) > MEET_TOL; i++) {
      lead = t1;
      at = meet(lead);
      hold = standing ? 0 : lead;
      air = this.meetAir(move, K.len(at[0] - fx, at[1] - fz), to, by, hold);
      const g1 = lead - air;
      if (g1 < 0) lo = Math.max(lo, lead);
      else hi = Math.min(hi, lead);
      if (Math.abs(g1) < bestG) [best, bestG] = [lead, Math.abs(g1)];
      let next = Math.abs(g1 - g0) > 1e-9 ? t1 - (g1 * (t1 - t0)) / (g1 - g0) : air;
      if (!(next > lo && next < hi)) next = hi < Infinity ? (lo + hi) / 2 : Math.max(lo, air);
      [t0, g0, t1] = [t1, g1, next];
    }
    if (Math.abs(lead - air) > bestG) {
      lead = best;
      at = meet(lead);
      hold = standing ? 0 : lead;
      air = this.meetAir(move, K.len(at[0] - fx, at[1] - fz), to, by, hold);
    }
    return { air, at, body, lead, hold };
  }
  /** How long a pass to be in the air `hold` seconds flies to its spot `l` away: a line in that
   *  time (or as soon as his arm gets it there; at once for `hold` 0), a lob or bounce in its own
   *  throw's (`meetOf`; the throw in play and every read of it, `throwPass`, `laneOf`). */
  meetAir(move: string, l: number, to: Player, by: Player, hold: number) {
    const air = this.airOf(move, l, to, by);
    if (!lineThrow(move)) return air;
    // (no longer than a line still goes: lofted no higher out of the hand than `LINE_HIGH`)
    const rise =
        this.catchHeight(move, to) -
        by.y -
        (PASS[move] ?? PASS['chest-pass']).from * (by.height / AVERAGE_HEIGHT),
      up = (LINE_HIGH * Math.PI) / 180,
      most = Math.sqrt(Math.max(0, (2 * ((l * DM.sin(up)) / DM.cos(up) - rise)) / GRAVITY));
    return Math.max(air, Math.min(hold, most));
  }
  /** The man a throw is going to as his legs have him `windup` seconds from now, when it leaves
   *  the passer's hands (`meetOf`): where they have him and how he is going then (stopped at his
   *  spot once there, body.ts onCourse), his hips that much farther round and his feet
   *  back down if he lands by then; on with what his legs were last asked, as he keeps his course
   *  through the windup. One record a read, reused. */
  private atRelease(to: Player, windup: number): Player {
    const g = (this.released ??= { ...to }),
      at = B.onCourse(to, Math.max(0, windup));
    Object.assign(g, to);
    g.x = to.x + at[0];
    g.z = to.z + at[1];
    g.vx = at[2];
    g.vz = at[3];
    g.turnIn = Math.max(0, (to.turnIn ?? 0) - windup);
    if (B.airLeft(to) <= windup) {
      g.y = 0;
      g.vy = 0;
    }
    return g;
  }
  private released: Player | null = null;
  /** Whether his throw is under way with the ball still in his hands: its windup. */
  winding(p: Player) {
    const release = MOVES[p.move]?.markers?.release as number | undefined;
    return (
      release !== undefined &&
      PASS[p.move] !== undefined &&
      this.s.ball.controller === p.slot &&
      p.cursor < release
    );
  }
  /** Where the passer is as his throw leaves his hands `windup` seconds from now: the throw
   *  plants him, his legs braking what he carries as hard as his plant does (hoops-ai.ts coast,
   *  hoops-move.ts coastGo). The throw in play is thrown from there (`throwPass`). */
  throwFrom(p: Player, windup: number): [number, number] {
    const v = K.speedOf(p);
    if (v < 1e-6 || windup <= 0) return [p.x, p.z];
    const go = coastGo(p, v, Math.round(windup / TICK))[0];
    return [p.x + (p.vx / v) * go, p.z + (p.vz / v) * go];
  }
  /** Where a man is `t` seconds from now going on as he is (`B.heldX`/`B.heldZ`: the play's legs,
   *  carrying on with what they were last asked) until he reacts `lag` seconds from now, and on
   *  from there as his reaction leaves him going: into `CARRIED`. */
  carried(m: Player, lag: number, t: number) {
    if (t <= lag) {
      // (a man of the floor going on as he is, a whole number of ticks on: worked out once a
      // tick and shared by every read of him, every throw's lane read among them, `laneOf`; read
      // again the moment anything his legs go on changes)
      const n = t === lag ? Math.round(t / TICK) : -1;
      if (
        n >= 0 &&
        n < CARRY_TICKS &&
        Math.abs(n * TICK - t) < 1e-9 &&
        this.s.players[m.slot] === m
      ) {
        const memo = this.carryMemo(m),
          i = 2 * n;
        if (memo.got[n] !== this.carryStamp) {
          const at = B.heldXZ(m, lag, t);
          memo.at[i] = at[0];
          memo.at[i + 1] = at[1];
          memo.got[n] = this.carryStamp;
        }
        CARRIED[0] = m.x + memo.at[i];
        CARRIED[1] = m.z + memo.at[i + 1];
        return CARRIED;
      }
      const at = B.heldXZ(m, lag, t);
      CARRIED[0] = m.x + at[0];
      CARRIED[1] = m.z + at[1];
    } else {
      const h = B.heldAt(m, lag);
      CARRIED[0] = m.x + h.x + h.vx * (t - lag);
      CARRIED[1] = m.z + h.z + h.vz * (t - lag);
    }
    return CARRIED;
  }
  /** Each man's carry tick by tick (`carried`), kept for the tick and for his body as it is:
   *  anything his legs go on (where he is, how he is going, what they were last asked, his hips'
   *  turn, his air, how fresh and steady he is) changed since, and it is read again. */
  private carryMemos: {
    sig: Float64Array;
    at: Float64Array;
    got: Int32Array;
    stamp: number;
  }[] = [];
  private carryStamp = 0;
  private carryStamps = 0;
  private carryMemo(m: Player) {
    // (one kept for each way the bodies he steers round go: none in a throw's read, in one for
    // every man but the one it goes to, and in one for him, body.ts dodgeKey)
    const way = !B.DODGE.throw ? 0 : this.byThrow(m) ? 2 : 1,
      k = m.slot * 3 + way;
    let c = this.carryMemos[k];
    if (!c)
      c = this.carryMemos[k] = {
        sig: new Float64Array(CARRY_SIG),
        at: new Float64Array(2 * CARRY_TICKS),
        got: new Int32Array(CARRY_TICKS),
        stamp: 0,
      };
    const g = c.sig,
      w = m.want,
      a = m.ask,
      to = m.toward;
    // (field by field, nothing made for it, `sigOff`; the last three the spot he is steering to
    // and the most he asks on the way, `onCourse`)
    const off =
      sigOff(g, 0, this.s.tick) |
      sigOff(g, 1, m.x) |
      sigOff(g, 2, m.z) |
      sigOff(g, 3, m.y) |
      sigOff(g, 4, m.vx) |
      sigOff(g, 5, m.vz) |
      sigOff(g, 6, m.vy ?? 0) |
      sigOff(g, 7, m.facing) |
      sigOff(g, 8, w ? w[0] : NaN) |
      sigOff(g, 9, w ? w[1] : NaN) |
      sigOff(g, 10, a ? a[0] : NaN) |
      sigOff(g, 11, a ? a[1] : NaN) |
      sigOff(g, 12, m.turnIn ?? 0) |
      sigOff(g, 13, m.energy) |
      sigOff(g, 14, m.balance) |
      sigOff(g, 15, m.load ?? 1) |
      sigOff(g, 16, MOVE_NAMES.indexOf(m.move)) |
      sigOff(g, 17, m.cursor) |
      sigOff(g, 18, to ? to[0] : NaN) |
      sigOff(g, 19, to ? to[1] : NaN) |
      sigOff(g, 20, to ? to[2] : NaN) |
      // (the bodies he steers round as the read has them go: in a throw's read the man it goes
      // to has them as that throw has them, body.ts dodgeKey)
      sigOff(g, 21, way === 2 ? B.DODGE.throw : 0);
    const same = c.stamp > 0 && off === 0;
    if (!same) c.stamp = ++this.carryStamps;
    this.carryStamp = c.stamp;
    return c;
  }
  private laneOf(
    from: Player,
    to: Player,
    move: string,
    without: Player | null,
    met?: ReturnType<HoopsLive['meetOf']>,
  ) {
    return this.throwRead(to, move, from, this.windupOf(from, to, move), () =>
      this.laneNow(from, to, move, without, met),
    );
  }
  private laneNow(
    from: Player,
    to: Player,
    move: string,
    without: Player | null,
    met?: ReturnType<HoopsLive['meetOf']>,
  ) {
    // it leaves his hands once his throw gets there (its release), every man going on as he is
    // meanwhile; thrown where the man will be when it gets to him (`passLead`; the caller's own
    // when it has just worked it out)
    const windup = this.windupOf(from, to, move),
      meet = met ?? this.meetOf(from.x, from.z, to, move, from, windup),
      [tx, tz] = meet.at;
    // (each man's runs worked out once for this throw, into records reused throw to throw)
    let plans = 0;
    const planOf = () => {
      if (plans === PLANS.length) PLANS.push(B.newStopPlan());
      return PLANS[plans++];
    };
    const w = PASS[move] ?? PASS['chest-pass'],
      // it leaves his hands out in front of him, where his throw lets it go (its last ball key)
      keys = MOVES[move]?.ball,
      release = keys?.length
        ? H.ANCHORS[keys[keys.length - 1][1] as keyof typeof H.ANCHORS]
        : H.ANCHORS['pass-release'],
      size = from.height / AVERAGE_HEIGHT,
      // (out in front of him the way he faces as it leaves them, turned toward the man as far as
      // his windup turns him: a throw let go off his facing comes out to that side)
      // (from where he is as it leaves his hands: `throwFrom`)
      [bx, bz] = this.throwFrom(from, windup),
      [x0, z0] = this.releaseAt(
        from,
        tx,
        tz,
        windup,
        [release.at[0] * size, release.at[2] * size],
        move,
        bx,
        bz,
        K.heading(to.x - from.x, to.z - from.z),
        to,
      ),
      dx = tx - x0,
      dz = tz - z0,
      l = K.len(dx, dz) || 1,
      y0 = w.from * size,
      y1 = this.catchHeight(move, to),
      // (the time the throw takes in play, the throw's own: `meetOf`)
      air = meet.air,
      // they read it once it is out of his hands (`seesPass`); a no-look a reaction later
      blind = BLIND.has(move),
      // (a throw that shows where it is going, the man on the ball there to read it from: not a
      // throw-in's, where the ball is nobody's, `passComing`)
      shows = showsPass(move) && !(this.s.phase === 'set' && from.slot === this.s.inbounder),
      startOn = this.closeStart(move, from, windup),
      // the ball's height along the way: the throw he makes, flown through the same air and off
      // the same floor as in play (`throwVel`; a bounce pass down to where it comes up into his
      // hands, `bouncePlan`), its height where it has come that far along
      // the way: its height and time and how it is going at each share of it, worked out from
      // the throw (`laneFlight`), no flight flown (the glass that stops one is `glassStops`')
      flown = laneFlight(
        move === 'bounce-pass' ? bouncePick(throwSpeed(from, move), l, from.y + y0, y1) : null,
        l,
        from.y + y0,
        y1,
        air,
        move === 'bounce-pass'
          ? undefined
          : throwVel(from, move, [x0, from.y + y0, z0], [tx, y1, tz], air),
      ),
      heightAt = flown.y,
      timeAt = flown.t,
      ux0 = dx / l,
      uz0 = dz / l;
    // A simple read, the way a passer judges a lane: for each man near its way, how far he is
    // off it against how far his reach and his legs take him before it gets there (his reaction
    // to the throw, his run: `coverIn`); a man who gets there has a hand or his body on it, and
    // of those his hands take it on his steal rating (hoops-odds.ts pickChance). What happens to
    // the ball stays the play's (`touch`, `bodies`, `passHands`): this is only the passer's
    // guess at it. A ball knocked loose he reads as theirs; one a man of his gets to, his.
    // (the points of its way he weighs: the quarters of it and where it meets the catch, at his
    // hands, where it is thrown to (`meetOf`) and caught; the play weighs every point of it up to
    // there, hoops-ai.ts jumpLane)
    const shares = [0.25, 0.5, 0.75, 1],
      // (every one of theirs: a handful of distances each, cheap enough to leave nobody out)
      theirs = this.s.players.filter((d0) => d0.team !== from.team && d0 !== without),
      mates = this.s.players.filter(
        (m0) => m0.team === from.team && m0 !== from && m0 !== to && m0 !== without,
      ),
      // (the man on the passer, playing the ball from his guarding spot as the play has him,
      // hoops-ai.ts ballGuardSpot: off the passer where he lets it go from, the tick he does;
      // on the spot a move of the passer's he bought holds him on until his reaction to it is
      // up, `lag`, and from then off the passer)
      onPasser = this.guardOn(from, theirs),
      guard = onPasser && AI.guardsBall(this, onPasser, from) ? onPasser : null,
      relTick = this.s.tick + Math.round(windup / TICK),
      // (the next of a man's beats, s from now, `deal`: on it he takes his spot and his cushion
      // off his man afresh, hoops-ai.ts offPick, cushionPick)
      beatAt = (d0: Player) =>
        this.holdsBeat(d0)
          ? 0
          : ((this.s.beat.last[d0.slot] ?? this.s.tick) + AI.readEvery(d0) - this.s.tick) * TICK,
      // (his cushion `t` s from now)
      gapAt = (d0: Player, m0: Player, t: number) => {
        const c = AI.cushionPick(d0, m0, this);
        return beatAt(d0) <= t ? c.pick : c.kept;
      },
      gsRel = guard
        ? AI.ballGuardSpot(
            this,
            guard,
            from,
            undefined,
            undefined,
            { x: bx, z: bz, vx: 0, vz: 0 },
            relTick,
            gapAt(guard, from, windup),
          )
        : null,
      lagLeft =
        guard?.lag && guard.lag.until > this.s.tick ? (guard.lag.until - this.s.tick) * TICK : 0,
      gsLag =
        guard && lagLeft > 0 && lagLeft < windup
          ? AI.ballGuardSpot(
              this,
              guard,
              from,
              undefined,
              undefined,
              from,
              this.s.tick,
              gapAt(guard, from, 0),
            )
          : null;
    // (for the book: the men of theirs this read pictured, `throwPass`)
    // (and the throw worked out, `laneFlight`)
    if (this.laneTick !== this.s.tick) {
      this.laneTick = this.s.tick;
      this.laneSeen = [];
    }
    const seenNow: HoopsLive['laneSeen'][number] = {
      from: from.slot,
      to: to.slot,
      move,
      release: [x0, z0],
      end: [tx, tz],
      seen: theirs.map((d0) => d0.slot),
      men: [],
      flown,
      u: [ux0, uz0],
      without: without ? without.slot : -1,
      pics: this.picturing ? [] : null,
      caught: -1,
    };
    this.laneSeen.push(seenNow);
    const men = seenNow.men;
    // (the share of its way the ball has come `t` seconds after it leaves his hands)
    const shareAt = (t: number) => (t <= 0 ? 0 : Math.min(1, flown.k(t)));
    // Each of theirs as the play has him while the throw goes, on his rated legs (`guardRun`),
    // in legs from where he is (each from where the last has him by then: going on as he is, or
    // on to a spot, `to`, the ball then at the share of its way `k`):
    //  - the man on the passer: on to his guarding spot through the windup (`gsLag`, `gsRel`);
    //    once it is out of his hands, nobody's ball, off his man as `defend` plays him then
    //    (hoops-ai.ts flightPlan, flightSpot), the ball where it has come;
    //  - his man's man, the man on the catch: off his man as the rest are until he reads the
    //    throw (from its windup when it shows where it is going, `shows`; otherwise a reaction
    //    after it leaves the hand), then his close-out on the catch (hoops-ai.ts closeOut,
    //    closeSpot);
    //  - every other man: off his man as `defend` plays him (`flightSpot`, the spot off him he
    //    keeps), the ball in the passer's hands through the windup and in the air after it; a man
    //    the defense has on nobody going on as he is.
    // A man goes for it from where his legs have him once he sees it in the air (hoops-ai.ts
    // jumpLane, `seesPass`).
    // (`stop`: steered onto a spot, arriving stopped there, hoops-move.ts steer, body.ts
    // runToStop; otherwise going with a spot that goes with his man, hoops-move.ts chase, body.ts
    // runWith: the spot where it is as the leg starts (`sx`, `sz`) and how it is going then
    // (`svx`, `svz`, over the play's own look ahead, hoops-ai.ts AHEAD, offMoving); settled at
    // it with it going nowhere he stands, `still`, hoops-ai.ts settled)
    type Leg = {
      t0: number;
      b: Player;
      to: ((t: number, k: number) => [number, number]) | null;
      stop: boolean;
      sx: number;
      sz: number;
      svx: number;
      svz: number;
      still: boolean;
      /** His run going with the spot, or standing settled at it, worked out once as the leg
       *  starts (body.ts withPlan, stopPlan). */
      plan: Float64Array | null;
      /** What `defend` has him play on it, for the book: off his man, closing out, the help,
       *  on the ball, the foul, getting back, stopping the ball. */
      what: string;
      /** The way `defend` turns his hips on it (null: the way he runs). */
      face: Face | null;
      /** When its run starts, seconds from now (the first leg's from now itself): the bodies he
       *  steers round on it are read on to then (body.ts `DODGE.from`, dodge). */
      from: number;
      /** The man he gets back in front of on it, run round like any other body (body.ts
       *  `DODGE.roundOwn`); -1 none. */
      round?: number;
    };
    /** A man's legs as the read works them out (`legsOf`): all of them, or his body at `t` s
     *  from now with them worked out only as far as then. */
    type LegsRead = { all: () => Leg[]; bodyAt: (t: number) => Player };
    /** The way `defend` turns a man `t` s on, at (`x`, `z`), his leg's spot then at (`sx`, `sz`):
     *  the heading his hips turn to, or null for the way he runs (body.ts stride). */
    type Face = (t: number, x: number, z: number, sx: number, sz: number) => number | null;
    /** A leg's spot `t` s on, the ball `k` of its way, with the way he faces going to it. */
    type Spot = ((t: number, k: number) => [number, number]) & {
      face?: Face;
      /** How fast the spot goes at `t` as the play reads it to chase it (hoops-ai.ts offMoving,
       *  getBack, stopBall: off how the man it is off is going then). */
      vel?: (t: number, k: number) => [number, number];
    };
    // (how fast a leg's spot goes at `t`: its own as the play reads it, or how far it goes over
    // the play's own look ahead)
    const velOf = (to: Spot, t: number): [number, number] => {
      if (to.vel) return to.vel(t, shareAt(t - windup));
      const s0 = to(t, shareAt(t - windup)),
        s1 = to(t + AI.AHEAD, shareAt(t + AI.AHEAD - windup));
      return [(s1[0] - s0[0]) / AI.AHEAD, (s1[1] - s0[1]) / AI.AHEAD];
    };
    const legAt = (legs: Leg[], t: number) => {
        let g = legs[0];
        for (const x of legs) if (x.t0 <= t) g = x;
        return g;
      },
      // (a stop's leg `dt` into it, onto (`x`, `z`): his run onto it round the bodies in his way
      // where they are by then, `from`; into body.ts RUN_TO)
      stopOn = (g: Leg, x: number, z: number, dt: number) => {
        const was = B.DODGE.from,
          round = B.DODGE.roundOwn;
        B.DODGE.from = g.from;
        B.DODGE.roundOwn = g.round ?? -1;
        try {
          return B.runToStop(g.b, x, z, dt, 0);
        } finally {
          B.DODGE.from = was;
          B.DODGE.roundOwn = round;
        }
      },
      spotOn = (legs: Leg[], t: number, k: number): [number, number] => {
        const g = legAt(legs, t),
          dt = t - g.t0;
        if (!g.to) {
          const c = this.carried(g.b, dt, dt);
          return [c[0], c[1]];
        }
        if (g.stop) {
          const at = stopOn(g, g.sx, g.sz, dt);
          return [at[0], at[1]];
        }
        const at = withSpot(g, dt);
        return [at[0], at[1]];
      },
      // (a leg going with a moving spot, `dt` into it: his run on it as the play's chase has him,
      // the spot going on as it was going as the leg started, the leg aimed again at a check
      // where the spot has gone otherwise (`drifts`); standing where he settled; into body.ts
      // RUN_TO)
      withSpot = (g: Leg, dt: number) => {
        if (g.still) return dt <= g.plan![0] ? stopOn(g, g.sx, g.sz, dt) : B.stopAt(g.plan!, dt);
        return B.runWith(g.b, g.sx, g.sz, g.svx, g.svz, dt, 1, g.plan!);
      },
      // (his body at `t` as his legs have him: a body of its own, or, for a look at him that
      // keeps nothing, moved into `into`)
      bodyOn = (legs: Leg[], t: number, k: number, into?: Player): Player => {
        const g = legAt(legs, t),
          dt = t - g.t0;
        if (!g.to) {
          const h = B.heldAt(g.b, dt),
            b = bodyAs(g.b, g.b.x + h.x, g.b.z + h.z, h.vx, h.vz, into);
          // (on the run he planned on his last look: the bend it holds then, as his legs carry
          // it running it, hoops-move planned)
          if (g.what === 'run') {
            b.bendSlot = B.RUN_BEND[0];
            b.bendSide = B.RUN_BEND[1];
          }
          return hipsAt(g, b, t, b.x, b.z, into);
        }
        const [x, z] = g.stop ? [g.sx, g.sz] : g.to(t, k),
          r = g.stop ? stopOn(g, x, z, dt) : withSpot(g, dt),
          b = bodyAs(g.b, r[0], r[1], r[2], r[3], into);
        // (the bend his steering holds round a body there, as his run's read has carried it from
        // check to check, as the play carries it tick to tick: body.ts RUN_BEND, avoid)
        b.bendSlot = B.RUN_BEND[0];
        b.bendSide = B.RUN_BEND[1];
        return hipsAt(g, b, t, x, z, into);
      },
      // (his hips on his leg `g` at `t`, his body `b` there, the spot at (`sx`, `sz`): turned from
      // the way they faced as the leg started toward what `defend` turns him to on it, or the way
      // his legs are asked to go, as stride turns them (body.ts hipsOn); asked as his steering
      // asks them for the spot, the play's own aim at it (body.ts aimTo for a spot to stop on,
      // aimWith for one going on, as the read's run has it going), or on as he is going on a leg
      // with none)
      hipsAt = (g: Leg, b: Player, t: number, sx: number, sz: number, into?: Player) => {
        let wx = b.vx,
          wz = b.vz;
        if (g.to)
          [wx, wz] =
            g.stop || g.still
              ? B.aimTo(b, sx, sz, b.top, FLOOR)
              : B.aimWith(b, sx, sz, g.svx, g.svz, b.top, FLOOR);
        const goal =
          runOrFace(b, g.face?.(t, b.x, b.z, sx, sz) ?? null, wx, wz) ??
          (K.len(wx, wz) > 0.4 / FLOOR.unit ? K.heading(wx, wz) : g.b.facing);
        B.hipsOn(b, g.b.facing, goal, t - g.t0, wx, wz, into ? LOOK_ASK : [0, 0]);
        return b;
      };
    let recv: {
      t0: number;
      run: (n: number) => [number, number, number, number, number];
    } | null = null;
    const // (where the passer is `t` s from now and how he is going, on his throw's plant through the
      // windup and on through his throw's end, `throwFrom`, hoops-move.ts coastGo)
      passerAt = (t: number): Player => {
        const v = K.speedOf(from),
          n = Math.round(t / TICK),
          [go, left] = v < 1e-6 || n <= 0 ? [0, v] : coastGo(from, v, n),
          ux = v < 1e-6 ? 0 : from.vx / v,
          uz = v < 1e-6 ? 0 : from.vz / v;
        return { ...from, x: from.x + ux * go, z: from.z + uz * go, vx: ux * left, vz: uz * left };
      },
      // (the man it is thrown to: on as he is going through the windup, then (a no-look once he
      // sees it, as late as the defense does, `seesPass`) on his run to get it as the play has
      // him, hoops-ai.ts goGet: to the spot it meets him at where it is thrown (`getRun`) from
      // where his legs have him then, engine gettingTo, worked out once, `recvOf`)
      recvT0 =
        (Math.round(windup / TICK) +
          (blind ? Math.floor(passSeenIn(to, true) / TICK + 1e-9) + 1 : 0)) *
        TICK,
      recvOf = () => {
        if (recv) return recv;
        const t0 = recvT0,
          bodyAt = (t: number) => {
            const c = this.carried(to, t, t),
              o: Player = { ...to, x: c[0], z: c[1], toward: null };
            if (t >= TICK) {
              const p0 = this.carried(to, t - TICK, t - TICK);
              o.vx = (o.x - p0[0]) / TICK;
              o.vz = (o.z - p0[1]) / TICK;
            }
            return o;
          },
          // (his run is fixed from him as the tick he goes finds him, before his legs go on it
          // that tick: engine think, hoops-ai.ts fixGetting)
          n0 = Math.round(t0 / TICK),
          base = Math.max(0, n0 - 1),
          b = bodyAt(base * TICK);
        b.want = [b.vx, b.vz];
        b.ask = [b.vx, b.vz];
        b.turnIn = Math.max(0, (to.turnIn ?? 0) - base * TICK);
        if (B.airLeft(to) <= base * TICK) {
          b.y = 0;
          b.vy = 0;
        }
        // (his catch where it is thrown: an alley-oop's up at the rim, otherwise as high as it
        // comes to him, `catchFor`; the play's spot for it, `catchSpot`)
        const grab =
            move === 'alley-oop-throw'
              ? this.oopReach(to).y - H.RIM_HEIGHT >= DUNK_OVER
                ? 'dunk-alley-oop'
                : 'catch-alley-oop'
              : catchAt(to, y1),
          [sx, sz] = K.reachSpot(b, MOVES[grab], tx, tz, AVERAGE_HEIGHT),
          [x, z] = this.inside({ ...b, x: sx, z: sz }),
          relN = Math.round(windup / TICK),
          arriveN = Math.round((windup + timeAt(1)) / TICK),
          left = (arriveN - n0) * TICK,
          r = AI.getRun(this, b, x, z, left),
          plan = planOf(),
          // (his catch starts as the play times it as the throw leaves the hand, from how he
          // springs then, his takeoff as his legs had him two ticks before, engine moveAll,
          // run.ts catchTick; a no-look's man not before he has seen it, think)
          def = MOVES[grab],
          up = Math.max(
            relN,
            arriveN -
              Math.round(
                K.timeAt(
                  def,
                  def.markers?.secure ?? 0,
                  K.hangOf(
                    {
                      takeoff: B.takeoff(bodyAt(Math.max(0, relN - 2) * TICK)),
                    } as unknown as K.Mover,
                    GRAVITY,
                  ),
                ),
              ),
            n0,
          );
        this.gettingPlan(b, x, z, r[2], r[3], left, plan);
        return (recv = {
          t0: base * TICK,
          run: this.catchRun(b, x, z, r[2], r[3], left, plan, grab, up - base),
        });
      },
      // (him `t` s from now once he goes for it: x, z, how high, how he is going)
      recvAt = (t: number) => {
        const r = recvOf();
        return r.run((t - r.t0) / TICK);
      },
      // (where only, nothing made for it: the passer as `passerAt` has him, the man it is thrown
      // to as `recvAt` does once he goes to get it, any other man as engine carried does, into
      // `WHERE`)
      WHERE: [number, number] = [0, 0],
      whereAt = (m: Player, t: number): [number, number] => {
        if (m === to && t > recvT0 + 1e-9) {
          const r = recvAt(t);
          WHERE[0] = r[0];
          WHERE[1] = r[1];
        } else if (m === from) {
          const v = K.speedOf(from),
            n = Math.round(t / TICK),
            go = v < 1e-6 || n <= 0 ? 0 : coastGo(from, v, n)[0];
          WHERE[0] = from.x + (v < 1e-6 ? 0 : (from.vx / v) * go);
          WHERE[1] = from.z + (v < 1e-6 ? 0 : (from.vz / v) * go);
        } else {
          const c = this.carried(m, t, t);
          WHERE[0] = c[0];
          WHERE[1] = c[1];
        }
        return WHERE;
      },
      // (a man of his `t` s from now going on as he is, and how he is going then: the passer as
      // `passerAt` has him, any other man as engine carried does; each man's one copy for this
      // read, moved there, `SHADOWS`)
      SHADOWS = new Map<Player, Player>(),
      manAt = (m: Player, t: number): Player => {
        let o = SHADOWS.get(m);
        if (!o) SHADOWS.set(m, (o = { ...m }));
        if (m === to && t > recvT0 + 1e-9) {
          const r = recvAt(t);
          o.x = r[0];
          o.z = r[1];
          o.vx = r[3];
          o.vz = r[4];
          return o;
        }
        if (m === from) {
          const v = K.speedOf(from),
            n = Math.round(t / TICK),
            gl = v < 1e-6 || n <= 0 ? null : coastGo(from, v, n),
            go = gl ? gl[0] : 0,
            left = gl ? gl[1] : v,
            ux = v < 1e-6 ? 0 : from.vx / v,
            uz = v < 1e-6 ? 0 : from.vz / v;
          o.x = from.x + ux * go;
          o.z = from.z + uz * go;
          o.vx = ux * left;
          o.vz = uz * left;
          return o;
        }
        const c = this.carried(m, t, t),
          x = c[0],
          z = c[1];
        if (t >= TICK) {
          const p0 = this.carried(m, t - TICK, t - TICK);
          o.vx = (x - p0[0]) / TICK;
          o.vz = (z - p0[1]) / TICK;
        } else {
          o.vx = m.vx;
          o.vz = m.vz;
        }
        o.x = x;
        o.z = z;
        return o;
      },
      // the defense's men as the throw leaves his hands: the men the help left crossed over, each
      // who rotated keeping the man he rotated to and the man he took him from taking his; the
      // help over, nobody covering another's man (hoops-ai.ts helpDefense, crossOver)
      defTeam = this.other(from.team),
      zone = AI.playing(this, defTeam).kind === 'zone',
      teamPlan = this.s.teamDefense,
      coordinated = theirs.some((d) => defenseIntent(this, d, teamPlan) !== undefined),
      marks = new Map<number, number>(),
      covers = new Map<number, number>();
    for (const d0 of this.team(defTeam)) {
      marks.set(d0.slot, (coordinated ? teamPlan.assignments[d0.slot] : undefined) ?? d0.mark);
      covers.set(d0.slot, d0.cover);
    }
    if (coordinated && teamPlan.helper >= 0) {
      const pair = releaseMatchups(this, teamPlan);
      if (pair) {
        const [helper, rotator] = pair;
        marks.set(helper, this.s.players[rotator].mark);
        marks.set(rotator, this.s.players[helper].mark);
      }
      if (teamPlan.rotator >= 0) covers.set(teamPlan.rotator, -1);
    }
    if (!coordinated && !zone)
      for (const d0 of this.team(defTeam)) {
        const c = covers.get(d0.slot)!,
          mk = marks.get(d0.slot)!;
        if (c < 0 || c === mk) continue;
        const o = this.team(defTeam).find((m0) => m0 !== d0 && marks.get(m0.slot) === c);
        if (o) {
          marks.set(o.slot, mk);
          if (covers.get(o.slot) === mk) covers.set(o.slot, -1);
        }
        marks.set(d0.slot, c);
        covers.set(d0.slot, -1);
      }
    if (!coordinated && Object.keys(this.s.helping).length && !this.s.poss.early)
      for (const d0 of this.team(defTeam)) covers.set(d0.slot, -1);
    // (the man each holds his ground on once it is out of the hands, as hoops-move.ts around
    // has it from the cross-over's covers and marks: the bodies of the read go as the throw has
    // them, `heldOf`)
    if (this.throwing)
      this.throwing.after = (d0: Player) => {
        const c = covers.get(d0.slot);
        return c !== undefined && c >= 0 ? c : (marks.get(d0.slot) ?? -1);
      };
    const manThen = (d0: Player) => {
        const c = covers.get(d0.slot)!,
          mk = marks.get(d0.slot)!;
        // (a zone's man on nobody's man: the man in his area, hoops-ai.ts manOf)
        if (zone && c < 0) return AI.manOf(this, d0);
        return c >= 0 ? this.s.players[c] : mk >= 0 ? this.s.players[mk] : null;
      },
      zonedThen = (d0: Player) => zone && covers.get(d0.slot)! < 0,
      // (the rim the offense goes at, the way it attacks, and how long the throw is out)
      [rxO, rzO] = this.rim(from.team),
      attack = this.s.attack[from.team],
      // (in transition or before a throw-in, a man up the floor behind the ball gets back first:
      // hoops-ai.ts defend; the stopper on the ball while it is still in his hands, `stopBall`)
      early = this.s.poss.early,
      setPhase = this.s.phase === 'set',
      // (behind late, the man the defense sends to foul goes at the ball while it is in his
      // hands, hoops-ai.ts defend, engine fouler)
      foulerNow = this.mustFoul(defTeam) ? this.fouler(defTeam, from) : null,
      // (the stopper on the ball while it is in the passer's hands, as `defend` asks every tick,
      // hoops-ai.ts stopper: of the men of theirs on nobody of another's, the one soonest in
      // front of him of those back in front of him, unless the passer's own man is back there;
      // each where his legs have him then. Read at each check, `stopperAt`)
      stopRule = !coordinated && !zone && early && this.s.phase === 'live',
      ownOnBall = stopRule
        ? (theirs.find((d0) => AI.manOf(this, d0)?.slot === from.slot) ?? null)
        : null,
      stopCand = (d0: Player) => stopRule && d0 !== ownOnBall && d0.cover < 0,
      stopKept = new Map<number, Player | null>(),
      stopperAt = (t: number): Player | null => {
        const n = Math.round(t / TICK);
        if (stopKept.has(n)) return stopKept.get(n)!;
        const m = manAt(from, t),
          h = { ...m };
        let best: Player | null = null;
        if (!ownOnBall || !AI.back(this, legsOn(ownOnBall).bodyAt(t), h)) {
          const [fx, fz] = AI.frontOf(h, rxO, rzO);
          let bt = Infinity;
          for (const c of theirs) {
            if (!stopCand(c)) continue;
            const b = legsOn(c).bodyAt(t);
            if (!AI.back(this, b, h)) continue;
            const tt = B.timeTo(b, fx, fz);
            if (tt < bt) [best, bt] = [c, tt];
          }
        }
        stopKept.set(n, best);
        return best;
      },
      // (each man's legs read once for this read and kept: worked out as far as a time is
      // asked of them, for the stopper read on the others' legs at each check)
      legsKept = new Map<Player, LegsRead>(),
      legsOn = (d0: Player) => {
        let k = legsKept.get(d0);
        if (!k) legsKept.set(d0, (k = legsOf(d0)));
        return k;
      };
    // A man's legs, as `defend` plays him from now, a leg each time what he plays changes, each
    // leg from where the last has him then (`add`; `make` gives the way it goes from his body at
    // its start):
    //  - in transition or before a throw-in (or caught up the floor behind the ball), his own man
    //    not yet beaten back to: in front of his man toward the rim, going with him (`getBack`),
    //    until he gets there first (`back`, read on the read's own legs each step); the stopper
    //    in front of the ball while it is in the passer's hands (`stopBall`);
    //  - the man on the passer: on to his guarding spot through the windup (`gsLag`, `gsRel`);
    //  - the help (the help standing through a throw's windup, hoops-ai.ts helpDefense): at his
    //    spot in front of the drive, taken afresh on his beat (`meetDrive`, `plantFor`);
    //  - his man's man, the man on the catch: off his man as the rest are until he reads the
    //    throw (from its windup when it shows where it is going, `shows`; otherwise a reaction
    //    after it leaves the hand), then his close-out: to where the man is while it is in the
    //    hands, then off the catch (hoops-ai.ts closeOut, closeSpot);
    //  - every other man: off his man as `defend` plays him (`flightSpot`, the spot off him he
    //    keeps), the ball in the passer's hands through the windup and in the air after it; a man
    //    the defense has on nobody going on as he is. Once it is out of the hands each plays the
    //    man the cross-over gives him (`manThen`).
    // A man goes for it from where his legs have him once he sees it in the air (hoops-ai.ts
    // jumpLane, `seesPass`).
    type Make = (b: Player, t0: number) => Leg['to'];
    // (toward the passer where he is then: the way the man on the ball, the help, the fouler
    // and the stopper face him, hoops-ai.ts man, stopBall, offBall)
    const toPasser: Face = (t, x, z) => {
      const h = whereAt(from, t);
      return K.heading(h[0] - x, h[1] - z);
    };
    const GETBACK_STEP = 2,
      // (what the read has a man play at a check, `playAt`: his man, stopping the ball, or
      // nothing read yet; getting back first is the slot of the man he has)
      MAN = -1,
      STOP = -2,
      NONE = -3,
      // (for the book: each man's checks, `playSeen`)
      checksOf = new Map<number, number[]>(),
      legsOf = (d: Player): LegsRead => {
        // (the spot off his man he has as the windup ends, kept once it is in the air)
        let sagNow: [number, number] | null = null,
          // (the help once planted for the charge stays planted: nothing taken afresh)
          helpSet: [number, number] | null = null;
        const legs: Leg[] = [],
          // (his body as a look at him has it, moved there each look: nothing kept)
          look = { ...d },
          add = (t0: number, make: Make, stop = false, what = '', round = -1) => {
            const b = legs.length ? bodyOn(legs, t0, shareAt(t0 - windup)) : d,
              to = make(b, t0) as Spot | null,
              g: Leg = {
                t0,
                b,
                to,
                stop,
                sx: 0,
                sz: 0,
                svx: 0,
                svz: 0,
                still: false,
                plan: null,
                what,
                from: legs.length ? t0 : 0,
                round,
                // (the way `defend` turns him on it: what the leg's spot says, else, on the ball,
                // the help, the foul and stopping it, the passer; getting back, the way he runs)
                face:
                  to?.face ??
                  (what === 'ball' || what === 'help' || what === 'foul' || what === 'stop'
                    ? toPasser
                    : null),
              };
            // (a spot he stops on: the one the play has him plan his run to on the beat the leg
            // starts, held until his next, hoops-move planned)
            if (to && stop) {
              const s0 = to(t0, shareAt(t0 - windup));
              g.sx = s0[0];
              g.sz = s0[1];
            }
            if (to && !stop) {
              // (the spot he goes with: where it is and how fast it goes as the leg starts, as the
              // play reads it to chase it (`velOf`), and whether he stands settled at it,
              // hoops-ai.ts offMoving, settled)
              const s0 = to(t0, shareAt(t0 - windup)),
                v0 = velOf(to, t0);
              g.sx = s0[0];
              g.sz = s0[1];
              g.svx = v0[0];
              g.svz = v0[1];
              // (his body as the read has him at `t0`: the bodies he steers round read on to then,
              // body.ts dodge)
              const from = B.DODGE.from,
                was = B.DODGE.roundOwn;
              B.DODGE.from = g.from;
              B.DODGE.roundOwn = round;
              try {
                if (AI.settled(b, g.sx, g.sz, g.svx, g.svz)) {
                  g.still = true;
                  g.sx = b.x;
                  g.sz = b.z;
                  g.plan = B.stopPlan(
                    b,
                    g.sx,
                    g.sz,
                    B.airLeft(b),
                    b.load ?? 1,
                    1,
                    Infinity,
                    0,
                    0,
                    planOf(),
                  );
                } else g.plan = B.withPlan(b, g.sx, g.sz, g.svx, g.svz, 1, planOf());
              } finally {
                B.DODGE.from = from;
                B.DODGE.roundOwn = was;
              }
            }
            legs.push(g);
          },
          fixed =
            (x: number, z: number): Make =>
            () =>
            () => [x, z],
          // (off his man `m` as `defend` plays him: his spot, and from his beat in the windup the
          // one he takes on it, hoops-ai.ts offPick; his man where he is then, and the ball where
          // the defense plays it from then, engine ballSpot: the passer's feet while it is in his
          // hands, as `playAt` has them, and the ball itself once it is out of them: a leg
          // started in the windup has it in his hands through the release, its run onto the
          // spot of then, and one from the release on has it out of them)
          flightOf =
            (plan: ReturnType<typeof AI.flightPlan>): Make =>
            (_b, t0) => {
              if (!plan) return null;
              // (the ball where the defense plays it from at `t`, as below)
              const ballAt = (t: number, k: number): [number, number] => {
                if (t0 < windup - 1e-9 ? t <= windup + 1e-9 : t < windup - 1e-9) {
                  const f = whereAt(from, t);
                  return [f[0], f[1]];
                }
                return [x0 + dx * k, z0 + dz * k];
              };
              const spot: Spot = (t: number, k: number): [number, number] => {
                const m0 = plan.m;
                let mx = bx,
                  mz = bz;
                if (m0) {
                  const c = whereAt(m0, t);
                  [mx, mz] = [c[0], c[1]];
                }
                const [qx, qz] = ballAt(t, k);
                return AI.flightSpot(this, d, plan, mx, mz, qx, qz);
              };
              // (how fast it goes as the play chases it: his man where he is going a look ahead
              // on, the ball where it is, hoops-ai.ts offMoving)
              if (plan.m) {
                const m0 = plan.m;
                spot.vel = (t, k) => {
                  const c = manAt(m0, t),
                    [mx, mz, mvx, mvz] = [c.x, c.z, c.vx, c.vz],
                    [qx, qz] = ballAt(t, k),
                    [x1, z1] = AI.flightSpot(this, d, plan, mx, mz, qx, qz),
                    [x2, z2] = AI.flightSpot(
                      this,
                      d,
                      plan,
                      mx + mvx * AI.AHEAD,
                      mz + mvz * AI.AHEAD,
                      qx,
                      qz,
                    );
                  return [(x2 - x1) / AI.AHEAD, (z2 - z1) / AI.AHEAD];
                };
              }
              // (his hips: his man where he denies him, otherwise the ball, hoops-ai.ts offBall)
              spot.face = (t, x, z) => {
                const [qx, qz] = ballAt(t, shareAt(t - windup));
                if (!plan.m) return K.heading(qx - x, qz - z);
                const c = whereAt(plan.m, t);
                return AI.offFace(this, plan.m, plan.back, plan.ball, x, z, c[0], c[1], qx, qz);
              };
              return spot;
            },
          beatIn = beatAt(d),
          every = AI.readEvery(d) * TICK,
          // (his beats from `t` on, the first of them)
          beatFrom = (t: number) =>
            beatIn >= t ? beatIn : beatIn + Math.ceil((t - beatIn) / every - 1e-9) * every,
          intent = defenseIntent(this, d, teamPlan),
          // Stable scheme roles have a shared live target. Move its anchors with the projected
          // floor through the pass and re-use the same legs and lane/reach test below.
          projectRole: Make | null =
            intent &&
            ['press', 'zone', 'rotate', 'screen', 'inbound', 'trap', 'stop'].includes(intent.mode)
              ? () => {
                  const anchor = (slot: number, t: number) => {
                    const p = this.s.players[slot];
                    if (!p) return undefined;
                    const [x, z] = whereAt(p, t);
                    return { x, z };
                  };
                  const ballAt = (t: number, k: number) => {
                    if (t <= windup) {
                      const [x, z] = whereAt(from, t);
                      return { x, z };
                    }
                    return { x: x0 + dx * k, z: z0 + dz * k };
                  };
                  const spot: Spot = (t, k) => {
                    const at = projectDefenseIntent(
                      intent,
                      anchor(intent.motionAnchor, t),
                      ballAt(t, k),
                    );
                    return [at.x, at.z];
                  };
                  spot.face = (t, x, z) =>
                    projectDefenseFacing(
                      intent,
                      x,
                      z,
                      anchor(intent.mark, t),
                      ballAt(t, shareAt(t - windup)),
                      anchor(intent.through?.user ?? -1, t),
                    );
                  return spot;
                }
              : null,
          manW = AI.manOf(this, d),
          helps = this.s.helping[d.slot] !== undefined,
          manF = manThen(d),
          segs: [number, Make, boolean, string][] = [],
          // (off his man from `t0` to `t1` on `plan`: the spot off him he has, taken again on
          // each of his beats on the floor as the read has it then, hoops-ai.ts offSpot,
          // offPick: his man and the man with it where it has them, the ball where the defense
          // plays it from, the passer's feet while it is in his hands and the ball itself in the
          // air; the one he has at `t1` kept, `sagNow`)
          sagLine = (plan: ReturnType<typeof AI.flightPlan>, t0: number, t1: number) => {
            if (!plan?.m || plan.m === from) {
              segs.push([t0, flightOf(plan), false, 'off']);
              return;
            }
            const m0 = plan.m,
              sag = { man: m0.slot, back: plan.back, ball: plan.ball };
            let first = true;
            for (let bt = beatFrom(t0); bt < t1 - 1e-9; bt += every) {
              const inHands = bt < windup - 1e-9,
                k = shareAt(bt - windup),
                at = inHands ? whereAt(from, bt) : null,
                ball = at ? { x: at[0], z: at[1] } : { x: x0 + dx * k, z: z0 + dz * k },
                // (a zone's man in his area played as the standard man defense plays him, hoops-ai.ts zone)
                { kept, pick } = AI.offPick(
                  this,
                  d,
                  manAt(m0, bt),
                  plan.zoned ? 'standard' : undefined,
                  {
                    h: inHands ? passerAt(bt) : null,
                    ball,
                    sag,
                  },
                ),
                [back, f] = pick ?? kept;
              if (bt <= t0 + 1e-9) {
                sag.back = back;
                sag.ball = f;
                continue;
              }
              if (back === sag.back && f === sag.ball) continue;
              if (first)
                segs.push([
                  t0,
                  flightOf({ ...plan, back: sag.back, ball: sag.ball }),
                  false,
                  'off',
                ]);
              first = false;
              sag.back = back;
              sag.ball = f;
              segs.push([bt, flightOf({ ...plan, back, ball: f }), false, 'off']);
            }
            if (first)
              segs.push([t0, flightOf({ ...plan, back: sag.back, ball: sag.ball }), false, 'off']);
            sagNow = [sag.back, sag.ball];
          },
          // (off his man through the windup, from `t0`, his beats' picks in it)
          offWindup = (t0: number, t1: number) => {
            if (projectRole) segs.push([t0, projectRole, !intent!.moving, intent!.mode]);
            else sagLine(AI.flightPlan(this, d), t0, t1);
          },
          // (his close-out on the catch from `t0`: his cushion off it the one he has until his
          // first beat closing out, when he takes it afresh, `cushionOf`; to where the man is while
          // it is in the hands, then off where it is going)
          closeFrom = (t0: number) => {
            const gaps = AI.cushionPick(d, to, this),
              beat = beatFrom(t0),
              // (where he closes out to: the catch once it is out of the hands, his man before;
              // his leg from `b` at `t0`, its cushion `gap`)
              catchAt = (t: number, b: Player, t0: number, gap: number): [number, number] => {
                if (t > windup + 1e-9) {
                  // (where he sees it coming down: off by his eye's error on the throw, as large
                  // a share of how far the ball is from his eyes then, `landSeen`, his eyes where
                  // his run onto his spot off the catch itself has him then, body.ts runToStop)
                  const k = shareAt(t - windup),
                    [ox, oz] = AI.closeSpot(this, d, to, tx, tz, gap),
                    me = stopOn({ b, from: b === d ? 0 : t0 } as Leg, ox, oz, t - t0),
                    [ex, ez] = this.landMiss(
                      d,
                      this.s.passes + 1,
                      x0 + dx * k,
                      heightAt(k),
                      z0 + dz * k,
                      me[0],
                      0,
                      me[1],
                    );
                  return [tx + ex, tz + ez];
                }
                const m = whereAt(to, t);
                return [m[0], m[1]];
              },
              at =
                (gap: number): Make =>
                (b, t0) => {
                  const spot: Spot = (t: number): [number, number] => {
                    const [cx, cz] = catchAt(t, b, t0, gap);
                    return AI.closeSpot(this, d, to, cx, cz, gap);
                  };
                  // (his hips: toward the catch once he is within two metres of his spot, the way
                  // he runs before, hoops-ai.ts closeOut)
                  spot.face = (t, x, z, sx, sz) => {
                    if (K.len(sx - x, sz - z) >= 2) return null;
                    const [cx, cz] = catchAt(t, b, t0, gap);
                    return K.heading(cx - x, cz - z);
                  };
                  return spot;
                };
            // (the one he takes on each of his beats closing out, as the play takes it then,
            // hoops-ai.ts cushionOf: off the man where the read has him on that beat, a step
            // farther off a man out at the arc who isn't a shooter, `cushionPick`)
            const pickAt = (bt: number) => {
                const [mx, mz] = whereAt(to, bt);
                return AI.armOff(
                  d,
                  to,
                  this.threeAt(to.team, mx, mz, to.radius) && !AI.shooter(to)
                    ? AI.CUSHIONS[AI.CUSHIONS.length - 1]
                    : 0,
                );
              },
              end = windup + timeAt(1);
            let gap = beat <= t0 + 1e-9 ? pickAt(beat) : gaps.kept;
            segs.push([t0, at(gap), true, 'close']);
            let atWindup = t0 >= windup;
            for (let bt = beat; bt <= end + 1e-9; bt += every) {
              // (the throw leaving his hands: his spot from then off where it is going)
              if (!atWindup && bt > windup + 1e-9) {
                segs.push([windup, at(gap), true, 'close']);
                atWindup = true;
              }
              if (bt <= t0 + 1e-9) continue;
              const g = pickAt(bt);
              if (Math.abs(g - gap) > 1e-9 || (!atWindup && Math.abs(bt - windup) < 1e-9)) {
                gap = g;
                segs.push([bt, at(gap), true, 'close']);
              }
              if (Math.abs(bt - windup) < 1e-9) atWindup = true;
            }
            if (!atWindup) segs.push([windup, at(gap), true, 'close']);
          },
          // (the help's spot in front of the drive from `t0`: the one he has, taken afresh on his
          // beat, the passer where he is then, hoops-ai.ts man)
          helpFrom = (t0: number, t1: number) => {
            const pick: Make = (b, t) => {
              if (helpSet) return fixed(helpSet[0], helpSet[1])(b, t);
              const h = passerAt(t),
                at = AI.meetDrive(this, b, h, rxO, rzO),
                planted = AI.plantFor(this, b, h, at[0], at[1]);
              if (planted) helpSet = planted;
              const [x, z] = planted ?? at;
              return () => [x, z];
            };
            const planted =
              d.planted ??
              (d.helpAt && !this.holdsBeat(d)
                ? AI.plantFor(this, d, from, d.helpAt[0], d.helpAt[1])
                : null);
            if (
              planted &&
              K.len(rxO - from.x, rzO - from.z) >= K.len(rxO - planted[0], rzO - planted[1])
            )
              return void segs.push([t0, fixed(planted[0], planted[1]), true, 'help']);
            const start = beatFrom(t0);
            if (!d.helpAt || start <= t0 + 1e-9) segs.push([t0, pick, true, 'help']);
            else segs.push([t0, fixed(d.helpAt[0], d.helpAt[1]), true, 'help']);
            for (let b = start > t0 + 1e-9 ? start : start + every; b < t1; b += every)
              segs.push([b, pick, true, 'help']);
          };
        // (read in the windup when it shows for his reaction before it leaves the hand,
        // `sawThrow`; otherwise once he sees it in the air: `closeStart`)
        const start = startOn(d);
        // through the windup
        if (foulerNow === d)
          segs.push([
            0,
            () => (t: number) => {
              const h = whereAt(from, t);
              return [h[0], h[1]];
            },
            true,
            'foul',
          ]);
        else if (helps) helpFrom(0, windup);
        else if (d === guard && gsRel) {
          if (gsLag) {
            segs.push([0, fixed(gsLag.x, gsLag.z), true, 'ball']);
            segs.push([lagLeft, fixed(gsRel.x, gsRel.z), true, 'ball']);
          } else segs.push([0, fixed(gsRel.x, gsRel.z), true, 'ball']);
        } else if (to !== without && manW === to && start < windup) {
          offWindup(0, start);
          closeFrom(start);
        } else offWindup(0, windup);
        // once it is out of his hands
        if (to !== without && manF === to) {
          if (helps || !(manW === to && start < windup)) {
            if (start > windup)
              sagLine(
                AI.flightPlan(
                  this,
                  d,
                  manF === manW ? (sagNow ?? undefined) : undefined,
                  manF,
                  zonedThen(d),
                ),
                windup,
                start,
              );
            closeFrom(Math.max(start, windup));
          }
        } else if (
          projectRole &&
          intent?.mode !== 'stop' &&
          intent?.mode !== 'trap' &&
          intent?.mode !== 'inbound' &&
          intent?.mode !== 'rotate'
        ) {
          segs.push([windup, projectRole, !intent!.moving, intent!.mode]);
        } else {
          // (his spot off his man as he has it then: the one the windup left him, or his own;
          // the middle one off a man new to him; taken again on his beats in the air,
          // hoops-ai.ts offPick)
          sagLine(
            AI.flightPlan(
              this,
              d,
              manF === manW ? (sagNow ?? undefined) : undefined,
              manF,
              zonedThen(d),
            ),
            windup,
            windup + timeAt(1),
          );
        }
        segs.sort((a, b) => a[0] - b[0]);
        // getting back first (in transition, before a throw-in, or up the floor behind the
        // ball): read on his legs each step, the man he has then
        // the legs as each seg has him, each from its start
        // (the play plans his run afresh on each of his beats and his legs run it until the next,
        // never aimed again between, hoops-move planned: his legs from each beat on, the leg he
        // plays then; before his first, on the run he planned on his last, `hold`; with no plan
        // of his to run now, one planned now. A man the stick steers goes as he is steered,
        // a tick at a time: his legs as each seg has him)
        const total = windup + timeAt(1),
          planned = !d.controlled,
          onPlan = planned && !this.holdsBeat(d) && d.y <= 0.05 && !d.up && B.runSince(d) >= 0,
          beats: number[] = onPlan ? [] : [0];
        if (planned)
          for (let bt = beatFrom(0); bt <= total + 1e-9; bt += every)
            if (bt > 1e-9 || !beats.length) beats.push(bt);
        const hold = (): Leg => ({
          t0: 0,
          b: d,
          to: null,
          stop: false,
          sx: 0,
          sz: 0,
          svx: 0,
          svz: 0,
          still: false,
          plan: null,
          what: 'run',
          face: null,
          from: 0,
        });
        const segOn = (t: number) => {
          let i = 0;
          for (let j = 0; j < segs.length; j++) if (segs[j][0] <= t + 1e-9) i = j;
          return segs[i];
        };
        if (!planned) for (const [t0, make, stop, what] of segs) add(t0, make, stop, what);
        else {
          if (onPlan) legs.push(hold());
          for (const bt of beats) {
            if (!segs.length) break;
            const [, make, stop, what] = segOn(bt);
            add(bt, make, stop, what);
          }
        }
        if (zone || projectRole || !(manW || manF)) return done(legs);
        const checks = new Set<number>(planned ? beats : segs.map((x) => x[0]));
        if (!planned) {
          for (let n = 0; n * TICK <= total; n += GETBACK_STEP) checks.add(n * TICK);
          // (and his beats, where the play reads him back in front of his man afresh,
          // hoops-ai.ts backNow)
          for (let bt = beatFrom(0); bt <= total + 1e-9; bt += every) checks.add(bt);
          checks.add(windup);
        }
        const at = [...checks].filter((t) => t <= total + 1e-9).sort((a, b) => a - b),
          // (his body at `t` as his legs so far have him, for a look that keeps nothing)
          lookAt = (t: number) => (legs.length ? bodyOn(legs, t, shareAt(t - windup), look) : d),
          // (the most he goes on any of his legs: as fast as he is going, or his top)
          reach = Math.max(K.speedOf(d), d.top),
          // (what `defend` has him play at `t` on his legs: his man, `MAN`; stopping the ball,
          // `STOP`; or getting back first, the slot of the man he has. Where his legs have him
          // is read only when it is needed: never with a man of another's to cover or none of his
          // own; outside transition and the set's start only where he is, for the ball being past
          // him, and his body only with it past him)
          playAt = (t: number) => {
            const inHands = t < windup - 1e-9;
            if (inHands && stopCand(d) && stopperAt(t) === d) return ((backHeld = null), STOP);
            const cover = inHands ? d.cover : covers.get(d.slot)!,
              mark = inHands ? d.mark : marks.get(d.slot)!,
              own = mark >= 0 ? this.s.players[mark] : null;
            if (cover >= 0 || !own) return ((backHeld = null), MAN);
            if (!early && !setPhase) {
              // (the ball past him: never where it is short of him by more than his legs can
              // take him by then, at the most he goes, `reach`, his legs not read for it)
              const ballX = inHands ? whereAt(from, t)[0] : pt(Math.round(t / TICK))[0];
              if (attack * (ballX - d.x) + reach * t + 0.5 <= AI.BEHIND)
                return ((backHeld = null), MAN);
              const x = legs.length ? spotOn(legs, t, shareAt(t - windup))[0] : d.x;
              if (!AI.behind(this, from.team, x, ballX)) return ((backHeld = null), MAN);
            }
            // (back in front of him: read on his beat and on a man new to him, held between,
            // hoops-ai.ts backNow)
            if (!backHeld || backHeld.man !== own.slot || Math.abs(beatFrom(t) - t) < 1e-9)
              backHeld = { man: own.slot, back: AI.back(this, lookAt(t), manAt(own, t)) };
            return backHeld.back ? MAN : own.slot;
          };
        // (what he holds of it as the read starts: what he last read, when he played on it this
        // tick or the last, hoops-ai.ts backNow)
        let backHeld: { man: number; back: boolean } | null = null;
        const backStart = () => {
          backHeld =
            d.backed.at >= this.s.tick - 1 ? { man: d.backed.man, back: d.backed.back } : null;
          if (checked) checked.length = 0;
        };
        // (for the book's picture: what the read had him play at each check, and whether he was
        // back in front of his man there, `pictureThrow`)
        const checked: number[] | null = this.picturing ? [] : null,
          playSeen = (t: number) => {
            const want = playAt(t);
            checked?.push(Math.round(t / TICK), want, backHeld ? (backHeld.back ? 1 : 0) : -1);
            return want;
          };
        if (checked) checksOf.set(d.slot, checked);
        // (whether the play would have him settled at his spot at `t` on the leg he is on, or
        // going with it: `defend` asks every tick (hoops-ai.ts offBall's spot, `settled`), and a
        // leg decides it once as it starts (`add`); where the two part, his legs are read again
        // from there, as the play has him start off a spot that moves on or settle at one that
        // stops. Only a leg going with a spot off his man has the call: a stop's leg arrives)
        const parts = (t: number) => {
          const i = segAt(t);
          if (segs[i][2]) return false;
          if (!legs.length) return false;
          const g = legAt(legs, t);
          if (!g.to) return false;
          const s0 = g.to(t, shareAt(t - windup)),
            [svx, svz] = velOf(g.to, t);
          // (a spot on the move never has him settled: no body read for it)
          if (!g.still && K.len(svx, svz) >= AI.QUIET) return false;
          return (
            AI.settled(bodyOn(legs, t, shareAt(t - windup), look), s0[0], s0[1], svx, svz) !==
            g.still
          );
        };
        const segAt = (t: number) => {
          let i = 0;
          for (let j = 0; j < segs.length; j++) if (segs[j][0] <= t + 1e-9) i = j;
          return i;
        };
        // (whether the spot of the leg he is on at `t` has gone otherwise than the leg has it going,
        // where it is or how fast it goes as the play reads it: the play aims his chase every tick
        // at where the spot is then and how it is going (hoops-ai.ts offBall's chase), so his leg
        // is aimed again from there, never dragged along with it. A stop's leg aims itself)
        const drifts = (t: number) => {
          if (!legs.length) return false;
          const g = legAt(legs, t);
          if (!g.to || g.stop || g.still) return false;
          const dt = t - g.t0,
            [x, z] = g.to(t, shareAt(t - windup)),
            [vx, vz] = velOf(g.to, t);
          return (
            Math.abs(x - g.sx - g.svx * dt) > 1e-6 ||
            Math.abs(z - g.sz - g.svz * dt) > 1e-6 ||
            Math.abs(vx - g.svx) > 1e-6 ||
            Math.abs(vz - g.svz) > 1e-6
          );
        };
        // (nothing but his man all the way, and the play settles him, sets him off and aims him
        // just where his legs do: the legs as they are)
        backStart();
        if (
          !stopCand(d) &&
          at.every((t) => playSeen(t) === MAN) &&
          (planned || !at.some((t) => t > 0 && (parts(t) || drifts(t))))
        )
          return done(legs);
        // otherwise read again on his legs each step, the man he has then: getting back first
        // (in transition, before a throw-in, or up the floor behind the ball) until he gets there
        // first, the stopper in front of the ball while it is in the passer's hands
        legs.length = 0;
        if (onPlan) legs.push(hold());
        helpSet = null;
        backStart();
        let mode = NONE,
          seg = -1,
          next = 0;
        // (each check in turn, as far as `upTo`: the stopper's read at a check reads the others'
        // legs as far as it, theirs reading his as far as their own earlier checks)
        const upTo = (end: number) => {
          for (; next < at.length && at[next] < end - 1e-9; next++) check(at[next]);
        };
        const check = (t: number) => {
          const want = playSeen(t);
          if (want === MAN) {
            const i = segAt(t);
            if (planned || mode !== MAN || i !== seg || parts(t) || drifts(t))
              add(t, segs[i][1], segs[i][2], segs[i][3]);
            seg = i;
          } else {
            // (stopping the ball or getting back first: aimed afresh at every check, as the play
            // aims him each tick where the spot is then and how it is going, hoops-ai.ts getBack's
            // chase, never one plan off how it was going when he started)
            // (the spot in front of the man, going as fast as he goes, hoops-ai.ts getBack's and
            // stopBall's chase; at the rim's step he stops on it, getBack's steer)
            const own = want === STOP ? from : this.s.players[want],
              front: Spot = (tt: number) => {
                const m = whereAt(own, tt);
                return AI.frontOf({ x: m[0], z: m[1] }, rxO, rzO);
              };
            front.vel = (tt: number) => {
              const m = manAt(own, tt);
              return [m.vx, m.vz];
            };
            const [fx, fz] = front(t, shareAt(t - windup)),
              under = want !== STOP && K.len(fx - rxO, fz - rzO) <= H.UNDER + 1e-6;
            add(t, () => front, under, want === STOP ? 'stop' : 'back', want === STOP ? -1 : want);
            seg = -1;
          }
          mode = want;
        };
        return {
          all: () => (upTo(Infinity), legs),
          bodyAt: (t: number) => (upTo(t), legs.length ? bodyOn(legs, t, shareAt(t - windup)) : d),
        };
        function done(l: Leg[]): LegsRead {
          return {
            all: () => l,
            bodyAt: (t: number) => (l.length ? bodyOn(l, t, shareAt(t - windup)) : d),
          };
        }
      };
    // (a man of his the way he is read: his best point of its way, the margin of his body in its
    // way there against how far off the passer's read of him can be by then; null where it is
    // over his body, a lob up over him: he never goes for it, his body where going on as he is
    // has him, `bodies`)
    const proj = (x: number, z: number) => K.clamp(((x - x0) * dx + (z - z0) * dz) / (l * l), 0, 1);
    const best = (m: Player) => {
      const reach = m.radius + BALL_RADIUS;
      let top = -Infinity;
      const ks = [...shares, proj(m.x, m.z)],
        kNow = ks[ks.length - 1],
        [cx, cz] = this.carried(m, windup + timeAt(kNow), windup + timeAt(kNow));
      ks.push(proj(cx, cz));
      for (const k of ks) {
        if (heightAt(k) > m.reach) continue;
        const x = x0 + dx * k,
          z = z0 + dz * k,
          t = windup + timeAt(k),
          sd = this.raceSpread(from, m, Math.min(t, B.reactionOf(m))),
          c = this.carried(m, t, t),
          v = (reach - K.len(x - c[0], z - c[1])) / sd;
        if (v > top) top = v;
      }
      return top === -Infinity ? null : { v: top };
    };
    // the ball tick by tick from now (`n`), the throw's own way: from his hands at its release
    // (`rel`, ticks from now) to the catch (`arrive`), as every man of theirs reads it coming
    const rel = Math.round(windup / TICK),
      arrive = Math.round((windup + timeAt(1)) / TICK),
      pts: (readonly [number, number, number])[] = [],
      pt = (n: number) => {
        const i = Math.min(Math.max(0, n), arrive);
        let q = pts[i];
        if (!q) {
          const k = shareAt(i * TICK - windup);
          q = pts[i] = [x0 + dx * k, heightAt(k), z0 + dz * k];
        }
        return q;
      },
      speedAt = (n: number) => {
        const v = flown.v(shareAt(n * TICK - windup), ux0, uz0);
        return dist3(v[0], v[1], v[2]);
      },
      // (the man it is going to: going on as he is, engine carried, then on his run to get it
      // and into his catch, `recvAt`; the tick he takes it as the play has him take it, `caught`)
      recvTick = Math.round(recvT0 / TICK),
      recvSeen: [number, number, number, number, number][] = [],
      recvOn = (n: number): readonly number[] => {
        if (n > recvTick) return recvSeen[n] ?? (recvSeen[n] = recvAt(n * TICK));
        const c = this.carried(to, n * TICK, n * TICK);
        return [c[0], c[1], 0];
      },
      end = this.caughtBy(to, recvOn, pt, rel, arrive),
      // (as a man of theirs reads him on his beat `n`, hoops-ai.ts jumpLane: once he is on his
      // run, on it into his catch, as far as the tick he takes it, engine catcherNow; before
      // then going on as he is, as far as its getting there)
      catcherFrom =
        (n: number) =>
        (j: number): [number, number, number] => {
          if (n >= recvTick) {
            const c = recvOn(n + j);
            return [c[0], c[1], to.radius];
          }
          const t = (n + j) * TICK,
            c = this.carried(to, t, t);
          return [c[0], c[1], to.radius];
        },
      lastFrom = (n: number) => (n >= recvTick ? end : arrive) - n,
      // (where a man is `t` s from now going on as he is: engine carried)
      carriedAt = (m: Player, t: number): [number, number] => {
        const c = this.carried(m, t, t);
        return [c[0], c[1]];
      },
      // (how near its way comes to where he is: a man farther than his legs at full speed and
      // his reach and jump get him in all its time can't get to any of it)
      wayOff = (m: Player) => {
        const u = K.clamp(((m.x - x0) * dx + (m.z - z0) * dz) / (l * l), 0, 1);
        return K.len(m.x - (x0 + dx * u), m.z - (z0 + dz * u));
      };
    seenNow.caught = end - rel;
    let clean = 1,
      kept = 1,
      tips = 0,
      raced = 0;
    for (const d0 of theirs) {
      const arm = d0.arm + BALL_RADIUS,
        // (a man farther off its way than his legs at the most he goes, his reach and his jump
        // get him in all its time can't get to any of it: not read, his legs never worked out;
        // for the book where he is going on as he is, engine carried)
        far =
          wayOff(d0) >
          Math.max(K.speedOf(d0), d0.top) * (windup + timeAt(1)) +
            arm +
            d0.radius +
            H.JUMP_OUT * (d0.height / AVERAGE_HEIGHT),
        legs = far ? null : legsOn(d0).all(),
        total = end * TICK,
        // (for the book: where his play has him as it leaves the hand and as the man it is thrown
        // to takes it)
        relAt = legs ? spotOn(legs, windup, 0) : carriedAt(d0, windup),
        endAt = legs ? spotOn(legs, total, shareAt(total - windup)) : carriedAt(d0, total),
        // (he sees it in the air the tick his reaction is up, `seesPass`)
        seen = rel + Math.floor(passSeenIn(d0, blind) / TICK + 1e-9) + 1,
        // (for the book: how far off his own eye on the ball can be from its release, a share
        // of how far it is from his eyes by his court sense, `flightSeen`)
        eye =
          dist3(x0 - relAt[0], from.y + y0 - d0.height * EYES, z0 - relAt[1]) *
          O.EYE_SHARE *
          O.touchOf(d0.skill.iq);
      // (for the book's picture, `pictureThrow`: each leg's start, ticks after the release, and
      // what it plays; where it has him every few ticks from the read to the catch. First, each
      // man of the passer's as the read has him over the same ticks, `whereAt`: no legs)
      if (seenNow.pics && legs) {
        if (!seenNow.pics.length)
          for (const m of this.team(from.team)) {
            const row: (number | string)[] = [m.slot, 0];
            for (let n = 0; n <= end; n += PIC_EVERY) row.push(...whereAt(m, n * TICK));
            seenNow.pics.push(row);
          }
        // (his checks first: the tick of each from the read, what he plays there, and his call
        // on being back in front of his man, -1 none; then his legs)
        const checks = checksOf.get(d0.slot);
        if (checks?.length) seenNow.pics.push([d0.slot, -2, ...checks]);
        // (each leg as it starts: its tick from the read, the spot it goes with and how fast it
        // goes, his body there and how it goes, and the man he runs round getting back, -1)
        const starts: number[] = [];
        for (const g of legs)
          starts.push(
            Math.round(g.t0 / TICK),
            g.sx,
            g.sz,
            g.svx,
            g.svz,
            g.b.x,
            g.b.z,
            g.b.vx,
            g.b.vz,
            g.round ?? -1,
          );
        seenNow.pics.push([d0.slot, -3, ...starts]);
        const row: (number | string)[] = [d0.slot, legs.length];
        for (const g of legs) row.push(Math.round(g.t0 / TICK) - rel, g.what);
        for (let n = 0; n <= end; n += PIC_EVERY)
          row.push(...spotOn(legs, n * TICK, shareAt(n * TICK - windup)));
        seenNow.pics.push(row);
      }
      if (!legs) {
        men.push([
          d0.slot,
          -1,
          0,
          0,
          -1,
          d0.x,
          d0.z,
          0,
          0,
          -1,
          0,
          d0.x,
          d0.z,
          ...relAt,
          ...endAt,
          eye,
          null,
          null,
        ]);
        continue;
      }
      // Whether he goes for it, the play's own call (hoops-ai.ts jumpLane): on each of his beats
      // once he has seen it (`deal`, his reaction apart), from where his play has him then, the
      // spot he would go for it from (laneSpotOf) and, the first beat he has one, his call on it
      // (laneGoes), held to from then on
      const every = AI.readEvery(d0),
        last = (this.s.beat.last[d0.slot] ?? this.s.tick) - this.s.tick;
      let n = last + Math.max(0, Math.ceil((seen - last) / every)) * every,
        call: { n: number; c: AI.LaneSpot; pick: number; go: boolean; body: Player } | null = null;
      // (for the book: where the read has him on each beat it finds him no spot, ticks after the
      // release, x, z)
      const beats: number[] = [],
        // (his body on each beat, one copy of him moved there beat to beat: nothing made for a
        // beat; the beat of his call is the last it is moved to)
        beatBody: Player = { ...d0 },
        beatWant: [number, number] = [0, 0];
      for (; n < end && !call; n += every) {
        const t = n * TICK,
          body = bodyOn(legs, t, shareAt(t - windup), beatBody);
        beatWant[0] = body.vx;
        beatWant[1] = body.vz;
        body.want = beatWant;
        const speed = speedAt(n),
          c = AI.laneSpotOf(this, body, (j) => pt(n + j), lastFrom(n), catcherFrom(n), speed);
        if (!c) {
          beats.push(n - rel, body.x, body.z);
          continue;
        }
        const pick = O.pickChance(body, speed, false, c.depth);
        call = { n, c, pick, go: AI.laneGoes(pick), body };
      }
      if (call?.go) {
        // going for it: his margin the most his legs have over what it takes, his spot each
        // point of its way from the one he goes for on (the play steers him onto the first he
        // can get to every tick from then, jumpLane), against how far off the passer's read of
        // him can be by his call; his hands on it his pick there
        const { c, body } = call,
          see = (j: number) => pt(call!.n + j),
          catcher = catcherFrom(call.n),
          sd = this.raceSpread(from, d0, Math.min(call.n * TICK, B.reactionOf(d0)));
        let margin = c.margin;
        for (
          let j = c.j + (c.kind === 'high' ? 1 : 2);
          j <= lastFrom(call.n);
          j += c.kind === 'high' ? 1 : 2
        ) {
          const o =
            c.kind === 'high'
              ? AI.highSpotAt(this, body, see, catcher, j)
              : AI.laneSpotAt(this, body, see, lastFrom(call.n), catcher, j);
          if (o && o.margin > margin) margin = o.margin;
        }
        const hit = B.raceChance(margin / sd),
          taken = hit * call.pick;
        // (for the book: goes, 1; his chances of getting there and of taking it, his call's tick
        // after the release, where the read has him then, the read's spread on him, his margin,
        // his call's chance, the share of its way he meets it and his spot for it; where his play
        // has him as it leaves the hand and as it gets there)
        men.push([
          d0.slot,
          1,
          hit,
          call.pick,
          call.n - rel,
          body.x,
          body.z,
          sd,
          margin,
          call.pick,
          shareAt((call.n + c.j) * TICK - windup),
          c.x,
          c.z,
          ...relAt,
          ...endAt,
          eye,
          null,
          // (what its call weighed, as the play's own book has his: hoops-ai.ts laneLook)
          AI.laneLook(body, speedAt(call.n), c),
        ]);
        clean *= 1 - hit;
        kept *= 1 - taken;
        tips += hit - taken;
        continue;
      }
      // staying on his man: the ball against him where his play has him, every tick of it from
      // its release to the catch, as the play touches it (`touch`, `bodies`): into his body at
      // any time (`bodyGapAt`), into hands already out in the move he is in (`handsOut`), and once
      // he has seen it, into his reach facing it (the play's hand from his shoulder at full
      // stretch, hoops-move.ts handGap), turning to it at his turn from then (`defend` faces him
      // to the ball); his margin there against how far off the passer's read of him can be then
      const shoulderY = d0.reach - d0.arm,
        tSeen = seen * TICK,
        out = MOVES[d0.move],
        held = out.reach?.length && d0.move !== 'set-screen' ? { ...d0 } : null,
        handAt = (n: number) => {
          const t = n * TICK,
            k = shareAt(t - windup),
            [bx, by, bz] = pt(n),
            [px, pz] = spotOn(legs, t, k),
            gap = K.len(bx - px, bz - pz),
            sd = this.raceSpread(from, d0, Math.min(t, B.reactionOf(d0))),
            body = -bodyGapAt(d0, px, pz, bx, by, bz)[0];
          let ready: boolean;
          if (n >= seen)
            ready =
              Math.abs(K.wrap(K.heading(bx - px, bz - pz) - d0.facing)) - d0.turn * (t - tSeen) <
              CATCH_FACING;
          else if (held) {
            held.x = px;
            held.z = pz;
            held.cursor = d0.cursor + n;
            ready = K.inReach(held, out, { x: bx, y: by, z: bz }, AVERAGE_HEIGHT);
          } else ready = false;
          const hand = ready ? arm - dist3(gap, by - shoulderY, 0) : -Infinity,
            hands = hand >= body;
          return { v: Math.max(hand, body) / sd, sd, gap, k, px, pz, n, hands };
        };
      let top = handAt(rel),
        at = rel;
      for (let m = rel + 4; m <= end + 3; m += 4) {
        const h = handAt(Math.min(m, end));
        if (h.v > top.v) [top, at] = [h, Math.min(m, end)];
      }
      for (let m = Math.max(rel, at - 3); m <= Math.min(end, at + 3); m++) {
        const h = handAt(m);
        if (h.v > top.v) top = h;
      }
      const hit = B.raceChance(top.v),
        // (his hands onto its middle when he gets there: as far past its middle as his margin
        // goes; square to it when it comes into his chest)
        // (a ball into his body comes off him: only hands take it)
        pick = top.hands
          ? O.pickChance(
              d0,
              speedAt(top.n),
              top.gap < d0.radius,
              Math.max(0, top.v * top.sd - BALL_RADIUS),
            )
          : 0,
        taken = hit * pick;
      // (for the book: stays, 0 having weighed it and -1 with no spot to go for it from; his
      // chances of getting there and of taking it, his call's tick after the release, where the
      // read has him then, the read's spread on him, his call's margin and chance; the share of
      // its way his hands come nearest it and where his play has him then; where his play has
      // him as it leaves the hand and as it gets there)
      men.push([
        d0.slot,
        call ? 0 : -1,
        hit,
        pick,
        call ? call.n - rel : -1,
        call?.body.x ?? d0.x,
        call?.body.z ?? d0.z,
        top.sd,
        call?.c.margin ?? 0,
        call?.pick ?? -1,
        top.k,
        top.px,
        top.pz,
        ...relAt,
        ...endAt,
        eye,
        call ? null : beats,
        // (what its call weighed, as the play's own book has his: hoops-ai.ts laneLook)
        call ? AI.laneLook(call.body, speedAt(call.n), call.c) : null,
      ]);
      clean *= 1 - hit;
      kept *= 1 - taken;
      tips += hit - taken;
    }
    // a man of his in its way: one who gets there has it, his team's ball
    for (const m0 of mates) {
      const r = best(m0);
      if (!r) continue;
      const hit = B.raceChance(r.v);
      clean *= 1 - hit;
      tips += hit;
      raced += hit;
    }
    const ours = tips > 1e-9 ? raced / tips : 0;
    return { hit: 1 - clean, picked: 1 - kept, ours };
  }

  /** The teammate to pass to: the best look on the floor, or, with a person's stick pushed, the
   *  man most in the direction it points. */
  bestPass(p: Player, pad: K.Pad | null = null) {
    const aim = pad && K.len(pad.sx, pad.sz) > 30 ? K.heading(pad.sx, pad.sz) : null,
      seen: [Player, number][] = [];
    for (const o of this.team(p.team)) {
      if (o.slot === p.slot) continue;
      seen.push([
        o,
        aim !== null
          ? DM.cos(K.heading(o.x - p.x, o.z - p.z) - aim) - K.len(o.x - p.x, o.z - p.z) * 0.01
          : this.passValue(p, o),
      ]);
    }
    return this.pickPass(seen);
  }
  /** The best of his passes, each read now (`passesSeen`), and what it is worth to him; `extra`
   *  what each is worth to him on top (the play's next pass, hoops-ai.ts playPass). */
  bestRead(p: Player, extra: (o: Player) => number = () => 0): [Player, number] | null {
    let best: [Player, number] | null = null;
    for (const [o, v] of this.passesSeen(p, this.mates(p)))
      if (!best || v + extra(o) > best[1]) best = [o, v + extra(o)];
    return best;
  }
  /** His teammates on the floor. */
  mates(p: Player) {
    return this.team(p.team).filter((o) => o.slot !== p.slot);
  }
  /** Of the passes he has weighed (each man and what it is worth), the one he throws: the best. */
  pickPass(seen: [Player, number][]) {
    let best: Player | null = null,
      score = -Infinity;
    for (const [o, q] of seen)
      if (q > score) {
        score = q;
        best = o;
      }
    return best;
  }
  /** Whether the closely-guarded count on the man holding the ball is inside its last second. */
  guardDue() {
    return this.s.guarded > GUARDED_TICKS - TICK_HZ;
  }
  /** A pass of this kind from the front court, once the ball has been there (or will be by the
   *  time it leaves his hands: his feet across the line the way he is going through his windup),
   *  to a man whose feet are behind half court where the pass meets him (`meetOf`: a hand-off
   *  where he stands). */
  overAndBack(p: Player, o: Player, move: string, met?: ReturnType<HoopsLive['meetOf']>) {
    const s = this.s,
      a = s.attack[o.team],
      windup = move === 'hand-off' ? 0 : this.windupOf(p, o, move),
      front =
        (s.poss.front >= 0 && this.inFront(p.team, p.x)) ||
        B.goneTo(p, windup)[0] * a - p.radius > 0;
    if (!front) return false;
    const [x] =
      move === 'hand-off' ? [o.x] : (met ?? this.meetOf(p.x, p.z, o, move, p, windup)).body;
    return x * a - o.radius <= 0;
  }
  /**
   * What a pass to him is worth (half points, like a shot's quality): kept clean, the better of
   * his shot off the catch (the defense closing while the ball flies) and keeping the possession
   * going; picked off, nothing. `without`
   * leaves a defender out, for what the pass would be worth once he leaves.
   */
  passValue(p: Player, o: Player, without: Player | null = null) {
    // past his three seconds on his way up (the allowance, `lingered`): a pass out is the
    // violation, no play
    if (p.lane > LANE_TICKS) return NO_PLAY;
    const plan = this.passPlan(p, o, without);
    return plan.value === -Infinity ? NO_PLAY : plan.value;
  }
  /** The way to get it to him whose look is worth most, and that worth (`passValue`). */
  passPlan(p: Player, o: Player, without: Player | null = null) {
    // worked out once a tick for each pair (and man left out): every look at the floor this tick
    // reads the same bodies
    const s = this.s,
      // (as whoever the forecast is for reads it: `eyes`)
      key =
        ((p.slot * 16 + o.slot) * 16 + (without ? without.slot + 1 : 0)) * 16 +
        (this.eyes?.slot ?? -1) +
        1;
    // a what-if (`asIf`) reads bodies that aren't where they are: kept only for that what-if
    if (this.trying) {
      this.trialsNow();
      const k = this.trial * 65536 + key;
      let plan = this.trials.get(k);
      if (!plan) this.trials.set(k, (plan = this.planPass(p, o, without)));
      return plan;
    }
    if (this.plans?.s !== s || this.plans.tick !== s.tick)
      this.plans = { s, tick: s.tick, map: new Map() };
    let plan = this.plans.map.get(key);
    if (!plan) this.plans.map.set(key, (plan = this.planPass(p, o, without)));
    return plan;
  }
  /**
   * What the forecasts make of the floor with one man somewhere else (a defender weighing where
   * to stand): he is put there for the look and put back, and nothing worked out meanwhile is
   * kept for the real floor.
   */
  asIf<T>(
    p: Player,
    x: number,
    z: number,
    look: () => T,
    id = 0,
    vx = 0,
    vz = 0,
    facing = p.facing,
  ): T {
    const [x0, z0, vx0, vz0, f0] = [p.x, p.z, p.vx, p.vz, p.facing],
      outer = this.trial;
    // (put where he goes to the eye's grain: the same spot read from any way of getting there is
    // the same what-if, `READ_GRAIN`)
    [x, z, vx, vz, facing] = grain(x, z, vx, vz, facing);
    p.x = x;
    p.z = z;
    p.vx = vx;
    p.vz = vz;
    p.facing = facing;
    this.trying++;
    // (a defender weighing where to stand reads the offense's next play from there, never the
    // play after it: `fromCatch`)
    const defending = p.team !== this.s.possession;
    if (defending) this.reading++;
    // (numbered by what it is, afresh each tick like every memo they key: the same man put in
    // the same place inside the same what-if is the same what-if, whoever asks, so the work is
    // shared and the numbers are the same whatever asked first)
    // (and in the move he is put in: a man read in his arms-up stance is another what-if)
    this.trial =
      id || this.named(keyOf(outer, p.slot, x, z, vx, vz, facing, MOVE_NAMES.indexOf(p.move)));
    try {
      return look();
    } finally {
      this.trying--;
      if (defending) this.reading--;
      this.trial = outer;
      p.x = x0;
      p.z = z0;
      p.vx = vx0;
      p.vz = vz0;
      p.facing = f0;
    }
  }
  /** Works out a read of his: the floor as he reads it (`eyes`). */
  thinking<T>(p: Player, f: () => T): T {
    const eyes = this.eyes;
    this.eyes = p;
    try {
      return f();
    } finally {
      this.eyes = eyes;
    }
  }
  private trying = 0;
  /** Inside a defender's what-if (`asIf`). */
  private reading = 0;
  /** The what-if being looked at, and what each worked out (`passPlan`). */
  private trial = 0;
  /** Each man's bodies to steer round as the play has them now (hoops-move `aroundInto`), for
   *  the reads of his run (body.ts `DODGE`): worked out once a tick for each what-if. */
  private dodgeBodies: B.Obstacle[][] = [];
  private dodgeN = new Int32Array(16);
  private dodgeTick = new Float64Array(16).fill(-1);
  private dodgeTrial = new Float64Array(16).fill(-1);
  readonly dodgeOf = (b: B.Body) => {
    const slot = (b as Player).slot,
      s = this.s,
      p = typeof slot === 'number' ? s.players[slot] : undefined;
    // (a person's man goes where the stick sends him, round nobody: hoops-move drive)
    if (!p || p.controlled) return 0;
    if (this.dodgeTick[slot] !== s.tick || this.dodgeTrial[slot] !== this.trial) {
      const list = (this.dodgeBodies[slot] ??= []),
        n = (this.dodgeN[slot] = aroundInto(this.floor, p, list));
      for (let i = 0; i < n; i++) {
        list[i].go = this.followOf(p, list[i].slot ?? -1);
        list[i].holdAt = this.heldOf(p, list[i]);
      }
      this.dodgeTick[slot] = s.tick;
      this.dodgeTrial[slot] = this.trial;
      this.dodgeMade[slot] = ++B.DODGE.made;
    }
    B.DODGE.list = this.dodgeBodies[slot];
    return this.dodgeN[slot];
  };
  /** Which bodies `dodgeOf` has for him now (body.ts `DODGE.version`): none to steer round is 0,
   *  none put together yet for this tick and what-if -1. */
  readonly dodgeVersion = (b: B.Body) => {
    const slot = (b as Player).slot,
      s = this.s,
      p = typeof slot === 'number' ? s.players[slot] : undefined;
    if (!p || p.controlled) return 0;
    return this.dodgeTick[slot] === s.tick && this.dodgeTrial[slot] === this.trial
      ? this.dodgeMade[slot]
      : -1;
  };
  private dodgeMade = new Float64Array(16);
  /** The man `slot` on him (`me`), as `defend` has him play him as the tick's bodies are put
   *  together (off him, `man`; closing out on him, `closeOut`; getting back in front of him,
   *  `getBack`), in a read of his run, him at (`x`, `z`) then: where the play's own spot for it
   *  has gone with him (hoops-ai.ts flightSpot, closeSpot, frontOf), into `at` (body.ts Obstacle
   *  `go`). In a throw's read, only for the man it goes to, and as the throw has the man on him
   *  (`throwing`). Null for any other body, on as it is going. Public for the kept tests. */
  followOf(
    me: Player,
    slot: number,
  ): ((x: number, z: number, at: B.Obstacle, on: number) => boolean) | null {
    const s = this.s,
      d = slot >= 0 ? s.players[slot] : undefined;
    if (!d || d.team === me.team || d.team === s.possession || d.controlled) return null;
    // (what he plays as the bodies are put together: kept, as what he plays changes in the tick)
    const why = d.defWhy;
    if (why !== 'man' && why !== 'close' && why !== 'back') return null;
    if (s.ball.controller === me.slot || s.helping[d.slot] !== undefined) return null;
    const plan = why === 'man' ? AI.flightPlan(this, d) : null;
    if (why === 'man' ? plan?.m?.slot !== me.slot : AI.manOf(this, d) !== me) return null;
    const [rx, rz] = this.rim(me.team),
      gap = AI.cushionPick(d, me, this).kept,
      // (where the play has him go with the runner at (x, z): his spot off him, `man`'s; his
      // close-out on him with the ball still in the passer's hands, `closeOut`'s; in front of him
      // getting back, `getBack`'s)
      spotOf = (what: string, x: number, z: number): [number, number] => {
        if (what === 'close') return AI.closeSpot(this, d, me, x, z, gap);
        if (what === 'back') return AI.frontOf({ x, z }, rx, rz);
        const ball = this.ballSpot();
        return AI.flightSpot(this, d, plan!, x, z, ball.x, ball.z);
      },
      // (what the play has him play `on` seconds from now: in a throw's read his spot off him
      // until he starts on it and his close-out from then, none once it is out of the hands,
      // where the close-out runs at the ball and not the man; the same for one closing out now
      // with the ball already in the air)
      playing = (on: number) => {
        const th = this.throwing;
        if (th) {
          if (th.to !== me.slot) return null;
          if (on > th.windup + 1e-9) return null;
          if (why === 'man' && on >= th.start(d) - 1e-9) return 'close';
          return why;
        }
        if (why === 'close' && s.ball.state === 'pass') return null;
        return why;
      };
    // (his spot as the play has it, with the runner where he is then and where he is now: him
    // gone with it that far)
    return (x, z, at, on) => {
      const what = playing(on);
      if (!what || (what !== d.defWhy && what === 'close' && !plan)) return false;
      const [x1, z1] = spotOf(what, x, z),
        [x0, z0] = spotOf(what, me.x, me.z);
      at.x = d.x + x1 - x0;
      at.z = d.z + z1 - z0;
      return true;
    };
  }
  /** The what-if the forecasts are in now (0: the real floor), for caches kept outside. */
  trialNow() {
    return this.trial;
  }
  private trials = new Map<number, Plan>();
  private trialSeq = 0;
  /** What-ifs named by their caller this tick (`named`): the same name, the same what-if. */
  private names = new Map<number, number>();
  private trialsTick: { s: State | null; tick: number } = { s: null, tick: -1 };
  /** What the what-ifs worked out is kept for the tick it was worked out in. */
  private trialsNow() {
    const s = this.s;
    if (this.trialsTick.s === s && this.trialsTick.tick === s.tick) return;
    this.trialsTick = { s, tick: s.tick };
    this.trials = new Map();
    this.names = new Map();
    this.trialSeq = 0;
  }
  private named(name: number) {
    this.trialsNow();
    let id = this.names.get(name);
    if (id === undefined) this.names.set(name, (id = ++this.trialSeq));
    return id;
  }
  private plans: {
    s: State;
    tick: number;
    map: Map<number, Plan>;
  } | null = null;
  planPass(p: Player, o: Player, without: Player | null) {
    let best: Plan = {
      move: 'chest-pass',
      value: -Infinity,
      risk: -1,
      lost: -1,
      ours: 0,
      caught: NaN,
    };
    // what the catch comes to as the passer reads it (`eyes`)
    const eyes = this.eyes;
    this.eyes ??= p;
    try {
      best = this.planWays(p, o, without);
    } finally {
      this.eyes = eyes;
    }
    return best;
  }
  /** The man a forecast is made for, whose read it is: the passer
   *  weighing the catch at the other end, a defender weighing what the offense has. Every cache
   *  of a forecast is kept under whose read it is. */
  private eyes: Player | null = null;
  /** A forecast made as he reads the floor (`eyes`): a defender's weighing is his own read of
   *  what the offense has, never the offense's. */
  seeing<T>(p: Player, f: () => T): T {
    const was = this.eyes;
    this.eyes = p;
    try {
      return f();
    } finally {
      this.eyes = was;
    }
  }

  private planWays(p: Player, o: Player, without: Player | null) {
    let best: Plan = {
        move: 'chest-pass',
        value: -Infinity,
        risk: -1,
        lost: -1,
        ours: 0,
        caught: NaN,
      },
      // what the soonest catch brings: a later one brings no more, the defense closer by then
      soonest = Infinity;
    // (the quickest first: a way whose catch, read as well as the quickest's, can't beat the
    // best already read isn't read)
    const ways = [...this.passWays(p, o, without)].sort((a, b) => a.fly - b.fly);
    for (const w of ways) {
      if (
        w.move !== 'alley-oop-throw' &&
        soonest !== Infinity &&
        this.passOutcome(p.team, w, soonest, w.fly) <= best.value
      )
        continue;
      let shot: number;
      if (w.move === 'alley-oop-throw') {
        // the dunk he throws down from where he meets it
        const oop = this.oopFor(p, o)!,
          def = MOVES['dunk-alley-oop'],
          r = this.releaseOf(o, 'dunk-alley-oop', [oop.x, oop.z, 0, 0]),
          hang = K.hangOf(o, GRAVITY),
          up =
            (K.timeAt(def, def.markers!.release as number, hang) -
              K.timeAt(def, def.markers!.secure as number, hang)) *
            TICK;
        shot = this.lookAt(o, 'dunk-alley-oop', r, w.fly + up, true, false, without, w.fly);
      } else shot = this.catchShot(o, w.fly, without);
      // caught in the lane with his three-second count running out: the shot off the catch, if
      // it is up before the count is, and nothing he has to get out of the lane first for
      const left = this.laneLeft(o, w.fly),
        // (a lob he goes up for and comes down with before he can shoot)
        catching = w.move === 'lob-pass' ? MOVES['catch-high'].ticks * TICK : 0;
      if (left < catching + CATCH_SHOOT) continue;
      const on = left < AI.laneOut(this, o) ? -Infinity : this.fromCatch(o, w.fly),
        // with the defense fouling to get the ball back, the catch is the foul on him there by
        // the man nearest him: his free throws (`fouledValue`), not a look he won't get to take
        near = this.fouledOnCatch(p.team) ? this.nearestFoe(o) : null,
        caught = near ? this.fouledValue(near, o, w.fly) : Math.max(shot, on),
        // picked off, theirs in play; tipped or thrown off him, loose
        value = this.passOutcome(p.team, w, caught, w.fly);
      if (w.move !== 'alley-oop-throw' && soonest === Infinity) soonest = caught;
      if (value > best.value)
        best = {
          move: w.move,
          value,
          risk: w.risk,
          lost: w.lost,
          ours: w.ours ?? 0,
          caught,
          // Keep the same turnover and loose-ball costs. Only the clean catch changes value.
          shotValue: shot > NO_PLAY ? value + (1 - w.risk) * (shot - caught) : NO_PLAY,
          fly: 'meet' in w ? w.fly : undefined,
          meet: 'meet' in w ? w.meet : undefined,
        };
    }
    return best;
  }
  /** His shot off a pass that gets to him `fly` seconds from now, at the spot it meets him
   *  (`passLead`; where he stands when he is): caught into his shot (catch-shoot: a three behind
   *  the line, a set jumper inside it, his finish at the rim) and let go from there against the
   *  rated closeout (`lookAt`, `ratedContest`). Nobody is pictured at the catch. */
  catchShot(o: Player, fly: number, without: Player | null = null) {
    const [x, z] = K.speedOf(o) < MOVING ? [o.x, o.z] : this.passLead(o, fly),
      [rx, rz] = this.rim(o.team),
      three = this.threeAt(o.team, x, z, o.radius),
      move =
        K.len(rx - x, rz - z) >= H.AT_RIM
          ? three
            ? 'three'
            : 'jumper'
          : this.shotsAt(o, x, z, true)[0],
      at = this.releaseOf(o, move, [x, z, 0, 0]);
    return this.lookAt(o, move, at, fly + CATCH_SHOOT + at.t, false, three, without, fly);
  }

  /** The lob button: a lob over the defense, an oop to a cutter, or a long outlet. */
  passOverTop(by: Player, to: Player) {
    if (this.oopFor(by, to)) return 'alley-oop-throw';
    if (K.len(to.x - by.x, to.z - by.z) > OUTLET_FROM) return 'outlet-pass';
    const windup = this.windupOf(by, to, 'lob-pass'),
      { at } = this.meetOf(by.x, by.z, to, 'lob-pass', by, windup),
      [x, z] = this.throwFrom(by, windup);
    return K.len(at[0] - x, at[1] - z) > OUTLET_FROM ? 'outlet-pass' : 'lob-pass';
  }

  /** A pass, the way whose look is worth most (`passPlan`) unless he means a kind. */
  pass(p: Player, to: Player, kind?: string) {
    const s = this.s,
      b = s.ball,
      plan = kind === undefined ? this.passPlan(p, to) : null,
      move = kind ?? plan!.move,
      // (why he throws it, for the book: only a throw that starts keeps it)
      why = this.passWhy;
    this.passWhy = null;
    if (!this.can(p) || !this.inReachOf(p) || (PUSHED.has(move) && b.state !== 'dribble'))
      return false;
    const resolved = this.resolvePass(p, to, move, plan);
    // the staff never throws it back over half court; a person may
    if (!p.controlled && this.overAndBack(p, to, move, resolved.meet)) return false;
    // nor one whose coast takes him over a line with it (hoops-ai.ts coastsIn): he brakes first
    // (the inbounder throws from out of bounds: his lines are the throw-in's)
    if (!p.controlled && !(s.phase === 'set' && p.slot === s.inbounder) && !AI.coastsIn(p, move))
      return false;
    // (how he read this throw's chances as he chose it, for the book: the read his choice was
    // made on, `passPlan`, as his eyes had the floor; `throwPass`)
    this.readPass(p, to, plan, move);
    // (its windup and flight from the ball where it is now: off the dribble, the gather too)
    const aim = K.heading(to.x - p.x, to.z - p.z);
    if (
      !K.start(
        p,
        MOVES,
        move,
        s.tick,
        // (round his back he throws it as he faces, to the side the man is on; off the bounce
        // with the hand he dribbles with; the part of it already done with the ball where it is,
        // `doneAt`)
        UNTURNED.has(move)
          ? { aim: p.facing, dir: sideTo(p, to), from: this.doneAt(p, move) }
          : PUSHED.has(move)
            ? { aim, dir: p.dribble?.hand === 'left' ? -1 : 1 }
            : {
                aim,
                from: this.doneAt(p, move),
                ...(move === 'side-pass' ? { dir: this.sidePassDir(p, to, aim) } : {}),
              },
      )
    )
      return false;
    this.passCommitment = resolved;
    if (b.state === 'dribble') {
      if (PUSHED.has(move)) this.pushOn(p);
      else this.pickUp(p);
    }
    this.recordBallAction(
      p,
      'pass',
      'windup',
      [resolved.meet.at[0], this.catchHeight(move, to), resolved.meet.at[1]],
      to.slot,
    );
    this.passWhy = why;
    s.receiver = to.slot;
    // he sees the throw coming from its windup: his hands go up to have it as it gets to him,
    // a short one too (set again for where it really goes once it leaves the hands, `throwPass`)
    s.catchMove = this.catchFor(to);
    const arrive = s.tick + Math.round(resolved.fly / TICK),
      cdef = MOVES[s.catchMove];
    s.catchAt = Math.max(
      s.tick,
      arrive - Math.round(K.timeAt(cdef, cdef.markers?.secure ?? 0, K.hangOf(to, GRAVITY))),
    );
    return true;
  }
  /** A hand-off: the two meet, the ball goes hand to hand on the transfer tick. */
  handOff(p: Player, to: Player) {
    const s = this.s,
      al = MOVES['hand-off'].align!;
    if (!this.can(p) || !this.inReachOf(p) || !K.aligned(p, to, al) || !K.free(to, MOVES))
      return false;
    if (!p.controlled && this.overAndBack(p, to, 'hand-off')) return false;
    if (!K.start(p, MOVES, 'hand-off', s.tick, { partner: to.slot })) return false;
    if (s.ball.state === 'dribble') this.pickUp(p);
    K.start(to, MOVES, 'take-hand-off', s.tick, { partner: p.slot, force: true });
    this.recordBallAction(p, 'pass', 'windup', [to.x, s.ball.y, to.z], to.slot);
    return true;
  }
  /** Whether the ball is his to take into his hands now: held, or a dribble within his reach
   *  (a bounce out past his arm has to come back to him, or he goes to it, before anything else
   *  starts with it). */
  inReachOf(p: Player) {
    const b = this.s.ball;
    return b.state !== 'dribble' || K.len(b.x - p.x, b.z - p.z) <= p.radius + p.arm;
  }
  /** His dribbling hand meets the ball at the top of the bounce and pushes it on to a man (a
   *  push pass off the bounce): his dribble is over, the ball in that hand only until it leaves
   *  it, never in both. */
  pushOn(p: Player) {
    const b = this.s.ball,
      hand = p.dribble?.hand ?? 'right';
    K.attach(b, p, hand === 'left' ? 'dribble-top-left' : 'dribble-top-right', AVERAGE_HEIGHT);
    p.lastHand = hand;
    p.dribble = null;
    p.gather = gatherOf(p);
    p.picked = true;
    p.pickedAt = this.s.tick;
    p.pickedIn = p.move;
  }
  /** Takes the ball back into both hands from the dribble. */
  pickUp(p: Player) {
    const b = this.s.ball;
    // picked up for its own sake (not into a shot or a pass): both hands onto it
    if (MOVES[p.move].kind === 'loop') K.start(p, MOVES, 'pick-up-dribble', this.s.tick);
    // his hands take it where they meet it, and bring it in to his chest: held at an anchor of
    // his, so it goes where he goes whatever move he is in
    K.attach(b, p, 'two-hands-chest', AVERAGE_HEIGHT);
    if (p.dribble) p.lastHand = p.dribble.hand;
    p.dribble = null;
    p.gather = gatherOf(p);
    p.picked = true;
    p.pickedAt = this.s.tick;
    p.pickedIn = p.move;
  }
  /** A drive: he puts his head down and goes at the rim; each look he weighs the finish, the kick
   *  and pulling it out against going on (hoops-ai.ts drive). */
  startDrive(p: Player, side: -1 | 1) {
    const s = this.s;
    s.drive = s.tick;
    s.driveSide = side;
    s.helping = {};
  }

  /**
   * The shot for where he stands, by the textbook, never priced (`shotsAt`). Off the catch
   * (`offCatch`: the ball in his hands, not put down since he caught it) away from the rim it is
   * his catch-and-shoot shot, a three behind the line and a set jumper inside it.
   */
  pickShot(p: Player, caught = this.offCatch(p)): string {
    if (caught) {
      const [rx, rz] = this.rim(p.team);
      if (K.len(rx - p.x, rz - p.z) >= H.AT_RIM) return this.isThree(p) ? 'three' : 'jumper';
    }
    return this.shotsAt(p, p.x, p.z, this.setBy(p, 'jumper'), [p.vx, p.vz])[0];
  }
  /** The ball in his hands off the catch, not put down since (`pickShot`). */
  offCatch(p: Player) {
    const b = this.s.ball;
    return b.holder === p.slot && b.state === 'held' && !p.picked;
  }
  /**
   * The shot a man goes up with from a spot, by the textbook and never priced against the rest,
   * the same for the shot he takes and every forecast of one: at the rim his finish; behind the
   * line a three; in close a layup as far as its loft drops it in, past that in the lane a
   * floater; anywhere
   * else his jumper (set when his plant stops him before he leaves the floor, otherwise pulled up
   * off a hop). The hook and the fadeaway are post shots (hoops-ai.ts post, the person's
   * post shot).
   */
  shotsAt(p: Player, x: number, z: number, set: boolean, v: [number, number] = [0, 0]) {
    const [rx, rz] = this.rim(p.team),
      d = K.len(rx - x, rz - z);
    if (d < H.AT_RIM) return this.finishes(p, [x, z, v[0], v[1]]);
    if (this.threeAt(p.team, x, z, p.radius)) return ['three'];
    if (d <= HB.reachOf(this.loftOf('layup', 'close'), false)) return ['layup'];
    if (this.inLane(p.team, x, z)) return ['floater'];
    return [set ? 'jumper' : 'pull-up'];
  }
  /** The best of the shots a man can go up with from a spot (`shotsAt`), each worth `value`. */
  private bestShot(
    moves: string[],
    value: (move: string) => number,
    // (the most a shot could be worth, `lookBound`: one that can't beat the best so far isn't
    // read, and couldn't have been picked)
    bound?: (move: string, most: number) => number,
  ) {
    let most = -Infinity,
      odds = NO_POINTS;
    for (const move of moves) {
      if (bound && most > -Infinity && bound(move, most) <= most) continue;
      this.lastOdds = NO_POINTS;
      const v = value(move);
      if (v > most) {
        most = v;
        odds = this.lastOdds;
      }
    }
    // (how the one he would take comes out: `shotOdds`)
    this.lastOdds = odds;
    return most;
  }

  /**
   * The finish he goes up with at the rim from here (or from a point at a velocity), by the
   * textbook, never one priced against the rest: a reverse in along the baseline, with the rim
   * between the ball and the man; a dunk when his jump gets it over the iron; a layup otherwise
   * (`finishMove`'s look for each).
   */
  finishes(p: Player, from?: [number, number, number, number]) {
    const [x, z] = from ?? [p.x, p.z];
    if (this.reverseFrom(p.team, x, z)) return ['reverse-layup'];
    const release = this.releaseOf(p, 'dunk-two-hand', from);
    return [this.finishMove(p, this.dunkReaches(p, release), from, release)];
  }
  /** In along the baseline, where a finish goes up on the far side of the rim (a reverse). */
  reverseFrom(team: string, x: number, z: number) {
    const [, rz] = this.rim(team);
    return BASE - x * this.s.attack[team] < REVERSE_BASE && Math.abs(z - rz) < REVERSE_ALONG;
  }
  /** Whether a player's plant can stop this component of his run before takeoff. */
  private carriesIntoFinish(p: Player, move: string, speed: number) {
    const gather = ((MOVES[move].markers?.leave ?? 0) * TICK) / K.paceOf(p, move);
    return speed > B.stopSpeed(p, (speed * gather) / 2, FLOOR);
  }
  private drivingFinish(p: Player, move: string, from?: [number, number, number, number]) {
    const [x, z, vx, vz] = from ?? [p.x, p.z, p.vx, p.vz],
      [rx, rz] = this.rim(p.team),
      toward = ((rx - x) * vx + (rz - z) * vz) / (K.len(rx - x, rz - z) || 1);
    return this.carriesIntoFinish(p, move, toward);
  }
  finishMove(
    p: Player,
    dunk: boolean,
    from?: [number, number, number, number],
    release?: Release,
  ): string {
    if (dunk) {
      const r = release ?? this.releaseOf(p, 'dunk-two-hand', from);
      return dunkFamily(
        p.finishStyle,
        this.drivingFinish(p, 'dunk-two-hand', from),
        this.dunkContested(p, r),
      );
    }
    return layupFamily(p.finishStyle, this.drivingFinish(p, 'layup', from));
  }
  /** A lob or an offensive board starts without the ball. Select any authored finish at
   * takeoff; the existing reach, secure and release markers still decide the play. */
  startBallMeet(p: Player, move: string, aim: number, force = false) {
    if (!K.start(p, MOVES, move, this.s.tick, { aim, force })) return false;
    this.gatherFinish(p, move);
    return true;
  }
  /** Pick the take once, on the actual gather. The ball and the player's hands follow the
   * family's existing physical anchors and release in both the forecast and the play. */
  private gatherFinish(p: Player, move: string) {
    if (!hasFinishTakes(move)) return;
    const defender = this.nearestFoe(p);
    const gripRoom = defender
      ? Math.max(
          0,
          K.len(defender.x - p.x, defender.z - p.z) - defender.radius - defender.arm - BALL_RADIUS,
        )
      : Infinity;
    const facing = p.aim ?? p.facing;
    const [forward, across] = K.toLocal(p.vx, p.vz, facing);
    const angle = (DM.atan2(across, forward) * 180) / Math.PI;
    // A run across the lane still has momentum even when none of it points at the rim;
    // the take must accommodate that entry or use the family's ordinary animation.
    const speed = K.len(forward, across);
    const side = move === 'dunk-one-hand' ? this.shotHand(p.team, p.z) : p.dir;
    let hand: 'left' | 'right' = side < 0 ? 'left' : 'right';
    // Both regular dunk anchors sit on the body's centerline. Only the unsided one-hand
    // dunk can protect with either hand without moving the forecasted release point.
    if (move === 'dunk-one-hand' && gripRoom <= p.arm && defender) {
      const side = K.toLocal(defender.x - p.x, defender.z - p.z, facing)[1];
      if (Math.abs(side) > BALL_RADIUS) hand = side > 0 ? 'left' : 'right';
    }
    p.finishTake = chooseFinishTake(
      move,
      p.finishStyle,
      p.id,
      p.instance,
      this.carriesIntoFinish(p, move, speed),
      hand,
      gripRoom,
      angle,
      speed,
    );
  }
  /** Picks the shot for where he is and starts it; the man on him rises to contest or block. A
   *  person's jump shot waits to be a shot until he holds it past a tap (`commit: false`). */
  shoot(p: Player, pick?: string, commit = true) {
    const s = this.s,
      b = s.ball,
      [rx, rz] = this.rim(p.team),
      move = pick ?? this.pickShot(p);
    // (a dunk's gather taking him in to the rim, read before he starts it: `dunkPull`)
    const dunk = DUNKS.has(move) ? this.releaseOf(p, move) : null;
    if (
      !this.can(p) ||
      !this.inReachOf(p) ||
      !K.start(p, MOVES, move, s.tick, {
        dir: this.shotHand(p.team, p.z),
        aim: K.heading(rx - p.x, rz - p.z),
      })
    )
      return false;
    this.gatherFinish(p, move);
    s.dunkPull = null;
    if (dunk && (dunk.pull[0] || dunk.pull[1])) {
      const n = Math.max(1, Math.round(dunk.t / TICK));
      s.dunkPull = { by: p.slot, sx: dunk.pull[0], sz: dunk.pull[1], n, until: s.tick + n };
    }
    if (b.state === 'dribble') this.pickUp(p);
    s.drive = -1;
    this.recordBallAction(p, 'shot', 'gather', [rx, H.RIM_HEIGHT, rz]);
    // the defense sees him go up a reaction late and rises to it (hoops-ai.ts contestShot)
    if (commit) this.commitShot(p);
    return true;
  }
  /** Change a committed, grounded finish into a gather step or a floater. Its shot and assist
   *  stay attributed once, but the animation and the ball follow the new move. */
  continueFinish(p: Player, move: 'hop-step' | 'euro-step' | 'floater', dir?: -1 | 1) {
    const s = this.s,
      [rx, rz] = this.rim(p.team);
    if (s.ball.holder !== p.slot || s.shot?.by !== p.slot || p.up || p.y > 0.05) return false;
    if (!K.start(p, MOVES, move, s.tick, { force: true, dir, aim: K.heading(rx - p.x, rz - p.z) }))
      return false;
    s.dunkPull = null;
    this.recordBallAction(p, 'shot', 'gather', [rx, H.RIM_HEIGHT, rz]);
    return true;
  }
  /** Whether a man the referee judges contact on is in his shot: one it has already been called
   *  on, or a person's jumper starting up that he hasn't yet let be a tap (hoops-controls.ts
   *  pend): fouled as he rises, it is his shot, as the computer's is from its start. */
  private inShot(h: Player) {
    const s = this.s;
    if (!s.shot && s.pend?.by === h.slot) {
      s.pend = null;
      this.commitShot(h);
    }
    return !!s.shot && s.shot.by === h.slot && s.shot.foul < 0;
  }
  /** It is a shot: who contests it, who gets the assist, and the call for the screen. */
  commitShot(p: Player) {
    const s = this.s,
      three = this.isThree(p);
    if (s.action?.kind !== 'shot' || s.action.by !== p.slot || s.action.instance !== p.instance) {
      const [x, z] = this.rim(p.team);
      this.recordBallAction(p, 'shot', 'gather', [x, H.RIM_HEIGHT, z]);
    }
    this.shotFrom = { x: p.x, z: p.z, tick: s.tick };
    this.shotFeet = [p.x, p.z];
    // the man who gets to where it leaves his hands first, if he gets there by then (the hands
    // actually on it when it goes are the release's: `release`)
    const r = this.releaseOf(p, p.move);
    let near: Player | null = null,
      first = r.t;
    for (const d of this.team(this.other(p.team))) {
      const t = B.timeTo(d, r.x, r.z);
      if (t < first) [near, first] = [d, t];
    }
    const assist =
      s.passer >= 0 &&
      s.players[s.passer].team === p.team &&
      s.passer !== p.slot &&
      s.tick - s.passTick < ASSIST_TICKS &&
      s.pushes <= ASSIST_DRIBBLES
        ? s.passer
        : -1;
    s.shot = {
      by: p.slot,
      points: three ? 3 : 2,
      make: false,
      blocked: false,
      contestedBy: near ? near.slot : -1,
      swiped: [],
      boxed: [],
      boxOns: [],
      rounds: [],
      picks: [],
      upAt: -1,
      knock: 0,
      assist,
      rim: false,
      iron: false,
      apex: -1,
      foul: -1,
      tried: null,
      booked: false,
      landed: false,
      up: false,
      spots: [],
      down: -1,
      void: false,
      late: s.tapOnly && p.move !== 'tip-in',
      timing: null,
      kind: 'mid',
      offDribble: this.offDribble(p, p.move),
      open: false,
      free: false,
      went: null,
    };
    // (for the book: why he took it, the clocks, and who was on him)
    const why = this.shotWhy?.by === p.slot ? this.shotWhy : null,
      r2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null),
      foes = this.team(this.other(p.team)),
      nearFoe = foes.reduce<Player | null>(
        (a, o) => (!a || K.len(o.x - p.x, o.z - p.z) < K.len(a.x - p.x, a.z - p.z) ? o : a),
        null,
      ),
      his = foes.find((o) => AI.manOf(this, o)?.slot === p.slot) ?? null,
      // (the shot as he lets it go, read as every look reads it: the points it scores itself;
      // the read's own odds put back after)
      kept = this.lastOdds;
    this.quality(p, p.move);
    const read = this.lastOdds,
      own = read[1] + 2 * read[2] + 3 * read[3] + 4 * read[4],
      // (the hands the read rates on it: each man's, how he plays it, `ratedContest`)
      seen = this.ratedContest(p, r, r.t, null);
    this.lastOdds = kept;
    this.shotWhy = null;
    const r1 = (v: number) => Math.round(v * 10) / 10;
    this.stamp({
      t: 'shot',
      by: p.slot,
      // (what it counts as the read has it: where his feet are as he lets it go, `releaseOf`;
      // what it really counts is where they leave the floor, `takeoff`)
      points: r.points === 3 ? 3 : 2,
      contestedBy: s.shot.contestedBy,
      // (his move, where he is as he starts it and how far behind the line (m), and the same
      // where the read pictured his feet leaving the floor)
      move: p.move,
      at: [r1(p.x), r1(p.z)],
      line: r2(this.threeGap(p.team, p.x, p.z, p.radius)),
      relAt: [r1(r.up[0]), r1(r.up[1])],
      relLine: this.threeGap(p.team, r.up[0], r.up[1], p.radius),
      ...(why
        ? {
            why: why.path,
            q: r2(why.q),
            keep: r2(why.keep),
            also: why.also.map((v) => r2(v)),
            picked: why.picked,
            ...(why.picked
              ? { pickedIn: p.pickedIn, pickedAgo: r2((s.tick - p.pickedAt) * TICK) }
              : {}),
          }
        : {}),
      pts: r2(own),
      make: r2(read[r.points === 3 ? 3 : 2]),
      rel: [r2(r.vel), r2(r.t), this.offDribble(p, p.move) ? 1 : 0],
      clock: Math.round(s.shotClock / TICK_HZ),
      trip: Math.round((s.tick - s.poss.since) / TICK_HZ),
      nearest: nearFoe
        ? [nearFoe.slot, Math.round(K.len(nearFoe.x - p.x, nearFoe.z - p.z) * 10) / 10]
        : null,
      guard: his ? [his.slot, Math.round(K.len(his.x - p.x, his.z - p.z) * 10) / 10] : null,
      // the read's hands: all of them on it and the blocks, and each man's (cover, block, 1 for
      // staying with his own, 1 for going up; going up, where he leaves the floor and where his
      // jump has him at his swing's middle)
      seen: {
        c: r2(seen.c),
        block: r2(seen.block),
        hands: [...seen.hands].map(([d, o]) => [
          d.slot,
          r2(o.c),
          r2(o.block),
          o.home ? 1 : 0,
          o.rise ? 1 : 0,
          ...(o.jump ? o.jump.map(r2) : []),
        ]),
      },
    });
  }

  /** For the book: where a man is (m), how high his feet are, how fast he is going each way
   *  (m/s), how far inside the nearest line he is, and the spot his legs are taking him to. */
  private bodyBook(p: Player) {
    const r = (v: number, k = 100) => Math.round(v * k) / k,
      w = p.toward;
    return {
      at: [r(p.x, 10), r(p.z, 10)] as [number, number],
      y: r(p.y),
      vel: [r(p.vx), r(p.vz)] as [number, number],
      line: r(this.lineGap(p)),
      ...(w ? { toward: [r(w[0], 10), r(w[1], 10), r(w[2], 10)] as [number, number, number] } : {}),
    };
  }
  /** How the man with the ball got it (`step`), for the book. */
  private gotHow: {
    by: number;
    move: string;
    at: [number, number];
    v: [number, number];
    y: number;
  } | null = null;
  private gotOf(p: Player) {
    const g = this.gotHow;
    return g && g.by === p.slot ? { move: g.move, at: g.at, v: g.v, y: g.y } : undefined;
  }
  /** The man with the ball last tick in the air (-1: nobody), for the book's `landed`. */
  private upWith = -1;
  /** For the book: the man with the ball lands with it: where, how fast, his move, how far inside
   *  the nearest line, his legs' spot, how he got it and how long ago. */
  private landed(p: Player) {
    this.note({
      t: 'landed',
      by: p.slot,
      move: p.move,
      ...this.bodyBook(p),
      got: this.gotOf(p),
      after: this.s.tick - p.got,
    });
  }
  /** Where the shot went up from and when (`commitShot`), and where his feet last were on the
   *  floor before it left (`step`): for the book's takeoff line. */
  private shotFrom = { x: 0, z: 0, tick: -1 };
  private shotFeet: [number, number] = [0, 0];
  /** For the book: the shooter's feet leave the floor, and what the shot counts from there. */
  private tookOff(p: Player, points: number) {
    const [x, z] = this.shotFeet,
      f = this.shotFrom,
      r = (v: number, k = 10) => Math.round(v * k) / k;
    this.note({
      t: 'takeoff',
      by: p.slot,
      points: points === 3 ? 3 : 2,
      at: [r(x), r(z)],
      line: this.threeGap(p.team, x, z, p.radius),
      v: r(K.speedOf(p), 100),
      moved: r(K.len(x - f.x, z - f.z), 100),
      after: this.s.tick - f.tick,
    });
  }
  /**
   * Whether a team on defense late in the game fouls to get the ball back: behind, and fouling
   * gives it a better chance of catching up than playing the possession out (`catchUp` both ways),
   * unless even that chance is one the staff lets go.
   */
  mustFoul(team: string) {
    const s = this.s;
    if (
      s.period < 2 ||
      (s.phase !== 'live' && s.phase !== 'set') ||
      s.possession === team ||
      s.shot
    )
      return false;
    const behind = (s.score[this.other(team)] ?? 0) - (s.score[team] ?? 0);
    if (behind <= 0) return false;
    const left = K.secondsOf(s.clock),
      c = this.fouling;
    // (made afresh each tick it is asked on, the same call for every ask of that tick)
    if (c.s !== s || c.team !== team || c.tick !== s.tick) {
      const foul = this.catchUp(team, behind, left, true);
      c.s = s;
      c.tick = s.tick;
      c.team = team;
      // (by more than the forecast's own rounding, `HB.PHI_PRECISION`: down too far for the
      // fouls to bring a chance the forecast can tell from none, they play it out, as a timeout
      // that changes nothing is kept, `worthCalling`)
      c.go = foul > this.catchUp(team, behind, left, false) + HB.PHI_PRECISION;
    }
    return c.go;
  }
  /** Whether the team with the ball reads the defense fouling it to get the ball back
   *  (`mustFoul`): every catch is then the foul on the man who makes it. */
  fouledOnCatch(team: string) {
    return this.s.possession === team && this.mustFoul(this.other(team));
  }
  /**
   * The chance a team `behind` with `left` seconds to go catches up, worked out straight from the
   * score, the clock and their free throws (as `winChance` is): its final margin as a bell over
   * the trips the clock leaves, each trip about a point (`TRIP_WORTH`) spread as a college trip's
   * points spread (`TRIP_SWING`), a tie going to overtime at even. Fouling: each foul takes as
   * long as the man guarding the ball takes to get his hands on him (`foulIn`); short of the
   * bonus it only gives them the ball back out of bounds, in the bonus they shoot the one and
   * one, in the double bonus two, by the man of theirs surest at the line (they get it to him;
   * the first foul on the man with it now), and each time the ball comes back for a quick trip
   * of its own (`quickTrip`). Playing it out: they run the shot clock down each trip, then it
   * gets its quick trip back. Nothing is played forward.
   */
  private catchUp(team: string, behind: number, left: number, fouling: boolean) {
    const s = this.s,
      other = this.other(team),
      quick = this.quickTrip(team),
      line = (o: Player) => O.freeThrowChance(o),
      h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null,
      best = Math.max(...this.team(other).map(line)),
      foulIn = this.foulIn(team),
      trip = 2 * TRIP_WORTH;
    let t = left,
      fouls = s.teamFouls[team] ?? 0,
      clock = K.secondsOf(s.shotClock),
      ft = h && h.team === other ? line(h) : best,
      mean = -behind,
      spread = 0;
    while (t > 0) {
      if (fouling) {
        t -= foulIn;
        if (t <= 0) break;
        fouls++;
        // (this foul on the man it lands on; theirs to come on their surest)
        const p = ft;
        ft = best;
        if (fouls < BONUS) continue;
        // two shots, or the one and one (none, one, or both)
        const m = fouls >= DOUBLE_BONUS ? 2 * p : p + p * p,
          sq = fouls >= DOUBLE_BONUS ? 2 * p * (1 - p) + 4 * p * p : p * (1 - p) + 4 * p * p;
        mean -= m;
        spread += sq - m * m;
      } else {
        t -= Math.min(clock, H.SHOT_CLOCK);
        clock = H.SHOT_CLOCK;
        if (t <= 0) break;
        mean -= trip;
        spread += TRIP_SWING;
      }
      mean += trip;
      spread += TRIP_SWING;
      t -= quick;
    }
    const sd = Math.sqrt(spread);
    if (sd < 1e-6) return mean > 0.5 ? 1 : mean < -0.5 ? 0 : 0.5;
    return (HB.phi((mean - 0.5) / sd) + HB.phi((mean + 0.5) / sd)) / 2;
  }
  /** The man of a team fouling to catch up who goes and fouls the man with the ball (`h`): the
   *  one guarding him (`guards`), or with nobody on him the first of them to him (body.ts
   *  timeTo). What the play sends (hoops-ai.ts defend) and what `foulIn` times. */
  fouler(team: string, h: { x: number; z: number; slot?: number }) {
    const men = this.team(team);
    if (h.slot !== undefined) {
      const man = this.s.players[h.slot];
      for (const d of men) if (this.guards(d, man)) return d;
    }
    let best = men[0],
      soon = Infinity;
    for (const d of men) {
      const t = B.timeTo(d, h.x, h.z);
      if (t < soon) {
        soon = t;
        best = d;
      }
    }
    return best;
  }
  /** Seconds until a team fouling to catch up gets its hands on the man with the ball, rated:
   *  the man who goes (`fouler`) reacts, runs at him till his hands are on him (body.ts timeTo,
   *  to within his arm's reach of him) and the grab gets there (its contact); nobody with it
   *  yet, to where the ball is. Never past the shot clock. */
  private foulIn(team: string) {
    const s = this.s,
      b = s.ball,
      h = b.controller >= 0 ? s.players[b.controller] : null,
      at = h ?? { x: b.x, z: b.z },
      d = this.fouler(team, at),
      dx = at.x - d.x,
      dz = at.z - d.z,
      l = K.len(dx, dz),
      reach = d.radius + (h?.radius ?? 0) + d.arm,
      k = l > reach ? (l - reach) / l : 0,
      contact = (MOVES['steal-reach'].markers!.contact as number) * TICK,
      run = k > 0 ? B.timeTo(d, d.x + dx * k, d.z + dz * k) : B.reactionOf(d);
    return Math.max(TICK, Math.min(run + contact, K.secondsOf(s.shotClock)));
  }
  /** For the book: what the fouler was doing as he fouled (his man, helping, on a screen, the
   *  drive, both men's speeds and the gap between them). */
  private foulScene(by: Player, on: Player) {
    const s = this.s,
      r2 = (v: number) => Math.round(v * 100) / 100,
      sc = s.screens.find((x) => x.playedBy.includes(by.slot));
    return {
      man: AI.manOf(this, by)?.slot ?? -1,
      onHisMan: AI.manOf(this, by) === on,
      helping: s.helping[by.slot] !== undefined,
      onBall: s.ball.controller === on.slot,
      drive: s.drive,
      screen: sc ? sc.played : '',
      job: by.job?.act.do ?? '',
      speed: [r2(K.speedOf(by)), r2(K.speedOf(on))],
      gap: r2(K.len(by.x - on.x, by.z - on.z)),
    };
  }
  /** A foul: the whistle, the credit, and the restart the rules give. A shooting foul waits for
   *  the shot to come down (hoops: release and arrive). */
  foul(
    by: Player,
    on: Player,
    kind: 'personal' | 'offensive' | 'loose-ball',
    gesture = true,
    turnover: 'charge' | 'illegal-screen' | 'offensive-foul' = 'offensive-foul',
    how?: 'reach' | 'grab' | 'forced-out' | 'block' | 'bump',
    why?: { set: boolean; into: number; mover: 'defender' | 'holder' },
  ) {
    const s = this.s;
    if (s.next || s.phase === 'whistle' || s.phase === 'over') return;
    this.credit(by, T.PF);
    by.fouls++;
    this.stamp({
      t: 'foul',
      by: by.slot,
      on: on.slot,
      kind,
      ...(how ? { how, move: by.move, ...this.foulScene(by, on) } : {}),
      ...(why ? { ...why, into: Math.round(why.into * 100) / 100 } : {}),
    });
    if (by.fouls === FOUL_OUT) this.stamp({ t: 'fouled-out', by: by.slot });
    s.teamFouls[by.team] = (s.teamFouls[by.team] ?? 0) + 1;
    s.fouled = by.team;
    // the fouler's arms go up, unless the contact itself is what everyone saw
    if (gesture) K.start(by, MOVES, 'arms-up-foul', s.tick, { force: true });
    this.fouledBy(on, by);
    s.drive = -1;
    const holder = s.ball.controller >= 0 ? s.players[s.ball.controller] : null;
    if (kind === 'offensive') {
      this.credit(by, T.TOV);
      this.stamp({ t: 'turnover', by: by.slot, kind: turnover });
      const other = this.other(by.team);
      s.next = { ball: other, ...this.inboundAt(other, by.x, by.z) };
      return this.whistle(false, true);
    }
    // the fouled team: in the bonus it shoots, otherwise it inbounds at the nearest line
    const fouled = on.team,
      fouls = s.teamFouls[by.team];
    if (fouls >= BONUS) {
      s.next = {
        restart: 'free-throw',
        ball: fouled,
        at: { x: FT_LINE, z: 0 },
        freeThrows: {
          shooter: on.id,
          count: fouls >= DOUBLE_BONUS ? 2 : 1,
          oneAndOne: fouls < DOUBLE_BONUS,
        },
      };
    } else {
      const [x, z] = holder ? [holder.x, holder.z] : [on.x, on.z];
      s.next = { ball: fouled, ...this.inboundAt(fouled, x, z) };
    }
    this.whistle(false, true);
  }

  // -------------------------------------------------------------------------------------------
  // Free throws

  /** Both hands carry the dead ball. The delivery pushes it forward underhand. */
  private holdOfficialBall(ref: H.Official, progress: number, delivery?: RestartDelivery) {
    const b = this.s.ball;
    const push = K.clamp(progress, 0, 1);
    const reach = push * push * (3 - 2 * push);
    const { hold, release } = H.FREE_THROW_FEED_GRIP;
    [b.x, b.z] = K.toWorld(ref.x, ref.z, ref.facing, hold[0] + (release[0] - hold[0]) * reach, 0);
    b.y = hold[1] + (release[1] - hold[1]) * reach - 0.72 * push * (1 - push);
    b.vx = b.vy = b.vz = 0;
    b.holder = b.controller = -1;
    b.anchor = null;
    const pickup = delivery?.pickup;
    if (pickup) {
      const { secure, ticks } = H.OFFICIAL_PICKUP;
      const part = K.clamp((this.s.tick - pickup.at - secure) / (ticks - secure), 0, 1);
      const left = 1 - part * part * (3 - 2 * part);
      const [x, y, z] = pickup.from;
      b.x += (x - b.x) * left;
      b.y += (y - b.y) * left;
      b.z += (z - b.z) * left;
      if (part === 1) delivery.pickup = undefined;
    }
  }

  private collectOfficialBall(ref: H.Official, delivery: RestartDelivery) {
    const { ball: b, tick } = this.s;
    if (b.flight && !b.flight.path && tick >= b.flight.arrive) {
      b.flight = null;
      b.y = BALL_RADIUS;
      b.vx = b.vy = b.vz = 0;
    }
    if (b.y > OFFICIAL_FETCH_HEIGHT) {
      if (!b.flight)
        K.launch(b, [b.x, BALL_RADIUS, b.z], Math.sqrt(2 * (b.y - BALL_RADIUS) / GRAVITY), tick, GRAVITY, 'dead');
      return false;
    }
    if (K.len(b.x - ref.x, b.z - ref.z) > OFFICIAL_FETCH_RADIUS) return false;
    delivery.fetch = false;
    delivery.pickup = { at: tick, from: [b.x, b.y, b.z] };
    b.flight = null;
    b.segment++;
    return true;
  }

  /** The lead official collects the dead ball, settles the lane and feeds the shooter. */
  private administerFreeThrow(p: Player, waiting: boolean) {
    const { ft, ball: b, refs, tick } = this.s;
    if (!ft || ft.left <= 0 || b.state !== 'dead' || b.holder === p.slot) return;
    if (ft.toss >= 0) {
      if (tick < ft.toss) return;
      K.fly(b, tick);
      K.attach(b, p, 'two-hands-chest', AVERAGE_HEIGHT, 'dead');
      b.controller = -1;
      ft.next = Math.max(ft.next, tick + 8);
      ft.receivedAt = tick;
      ft.toss = -1;
      ft.admin = undefined;
      return;
    }
    const ref = refs[0];
    const admin = (ft.admin ??= { fetch: true, feedAt: -1 });
    if (admin.fetch && !this.collectOfficialBall(ref, admin)) return;
    if (admin.feedAt < 0 && waiting && !admin.pickup) {
      const [x, z] = this.crewSpots()[0];
      if (K.len(ref.x - x, ref.z - z) < 0.12) admin.feedAt = tick;
    }
    const age = admin.feedAt < 0 ? 0 : tick - admin.feedAt;
    this.holdOfficialBall(ref, age / H.FREE_THROW_FEED_RELEASE, admin);
    if (age < H.FREE_THROW_FEED_RELEASE) return;
    const to = K.anchorPoint(p, H.ANCHORS['two-hands-chest'].at, AVERAGE_HEIGHT, p.dir);
    const flight = Math.max(18, Math.round(K.len(to[0] - b.x, to[2] - b.z) / FT_TOSS_SPEED / TICK));
    K.launch(b, to, flight * TICK, tick, GRAVITY, 'dead');
    ft.toss = b.flight!.arrive;
  }

  /** The shooter steps to the line, goes through his routine and shoots; the lane waits. */
  private freeThrows() {
    const s = this.s,
      ft = s.ft!,
      p = s.players[ft.shooter],
      b = s.ball,
      m = s.meter,
      mine = s.pads.find((d) => d.slot === p.slot);
    if (this.lineRules()) return;
    // a person's free throw: let go at the top of his set point, judged like a jumper
    if (mine && m?.by === p.slot && m.at < 0 && mine.released & H.HOOPS_BUTTON.shoot) {
      m.at = s.tick;
      m.grade = P.grade(m, s.tick);
      this.stamp({ t: 'release', by: p.slot, grade: m.grade });
    }
    // the ball comes back to him once the last one has dropped and everyone is where the lines
    // let him be (the official waits for the men still on their way, a person's among them)
    const waiting =
      ft.left > 0 &&
      b.state === 'dead' &&
      s.tick >= ft.next - FT_FEED_LEAD &&
      (b.holder !== p.slot || s.tick <= ft.next);
    // (a man who can't get to his place, someone standing on it, is waited on only so long)
    const holdLane =
      waiting &&
      ft.waited < FT_WAIT &&
      s.players.some((o) => this.offLine(o, false) || !this.set(o));
    if (holdLane) {
      ft.next++;
      ft.waited++;
    }
    this.administerFreeThrow(p, waiting && !holdLane);
    if (ft.left <= 0 || b.flight || p.move === 'free-throw') return;
    const spot = this.laneSpot(p.team, p.team, 0),
      [x, z] = this.court(p.team, spot.x, spot.z),
      [rx, rz] = this.rim(p.team);
    if (b.holder !== p.slot) return;
    if (s.tick < ft.next || K.len(x - p.x, z - p.z) > 0.25) return;
    // he squares to the rim as he goes into it
    const aim = K.heading(rx - p.x, rz - p.z);
    if (mine && mine.pressed & H.HOOPS_BUTTON.shoot) ft.queuedShot = true;
    if (p.move === 'free-throw-routine' &&
        (!ft.queuedShot || H.freeThrowBounceAt(p.freeThrowStyle ?? 0, p.cursor))) return;
    // A person can shoot straightaway or start during the routine as the ball comes back.
    if (!ft.queuedShot && ft.routine !== ft.left && (!mine || s.tick >= ft.next + FT_ROUTINE_DELAY)) {
      ft.routine = ft.left;
      return void K.start(p, MOVES, 'free-throw-routine', s.tick, { force: true, aim });
    }
    if (mine && !ft.queuedShot) return;
    ft.queuedShot = false;
    K.start(p, MOVES, 'free-throw', s.tick, { force: true, aim });
    if (mine) {
      const meter = (s.meter = P.meterFor(this, p, 'free-throw'));
      if (!(mine.held & H.HOOPS_BUTTON.shoot)) {
        meter.at = s.tick;
        meter.grade = P.grade(meter, s.tick);
        this.stamp({ t: 'release', by: p.slot, grade: meter.grade });
      }
    }
  }
  /**
   * The free-throw lines. Until it leaves his hands the men on the lane stay out of it; until it
   * touches the ring the shooter stays behind his line and everyone else behind the line
   * extended and the arc; and he has ten seconds from when the ball is his. The shooter's side
   * breaking one loses the try at once (no point, and the ball over after the last); the
   * defense's makes a miss a try again. True when the ball went dead.
   */
  private lineRules() {
    const s = this.s,
      ft = s.ft!,
      shooter = s.players[ft.shooter],
      b = s.ball,
      plan = s.plan,
      up = !!b.flight && !!s.shot,
      // the ball is his to shoot: back in his hands at the line
      his = !up && b.holder === shooter.slot && s.tick >= ft.next,
      touched =
        up && !!plan && s.tick >= [plan.ring, plan.rim, plan.made, plan.short].find((k) => k >= 0)!;
    if (!up && !his) return false;
    if (his && s.tick >= ft.next + FT_TEN) return this.lineViolation(shooter, 'free-throw-ten');
    if (touched) return false;
    for (const p of s.players) {
      if (!this.offLine(p, up)) continue;
      if (p.team === shooter.team) return this.lineViolation(p, 'lane');
      if (!ft.lane) {
        ft.lane = true;
        this.stamp({ t: 'violation', by: p.slot, kind: 'lane' });
      }
    }
    return false;
  }
  /** Whether a man is where the free-throw lines don't let him be, before it is up or while it
   *  is in the air short of the ring (`lineRules`). */
  private offLine(p: Player, up: boolean) {
    const shooter = this.s.players[this.s.ft!.shooter],
      c = this.courtSpot(shooter.team, p.x, p.z);
    if (p === shooter) return up && c.x < H.FT_LINE;
    if (this.lined(p)) return !up && c.x < H.FT_LINE && Math.abs(c.z) < H.LANE_HALF;
    // nobody on the lane (a technical's or a flagrant's): everyone behind the line extended
    return c.x < H.FT_LINE || K.len(c.x - (BASE - H.HOOP_X), c.z) < H.ARC;
  }
  /** A man at his place for the free throws (`ftSpot`), settled there. */
  private set(p: Player) {
    const shooter = this.s.players[this.s.ft!.shooter],
      l = this.ftSpot(p),
      [x, z] = this.court(shooter.team, l.x, l.z);
    return K.len(x - p.x, z - p.z) < FT_SET && K.speedOf(p) < FT_SET;
  }
  /** The free throw in the air has touched the ring (or ended): everyone may go for it. */
  ftTouched() {
    const s = this.s,
      plan = s.plan;
    return (
      !s.ft ||
      !plan ||
      !s.ball.flight ||
      s.tick >= [plan.ring, plan.rim, plan.made, plan.short].find((k) => k >= 0)!
    );
  }
  /** Whether a man has a marked space on the lane for these free throws (`laneSpot`); nobody
   *  does for a technical's or a flagrant's. */
  lined(p: Player) {
    const ft = this.s.ft!,
      shooter = this.s.players[ft.shooter],
      rank = this.laneRank(p.team, p.spot, shooter.spot);
    if (ft.then) return false;
    return p.team === shooter.team ? rank === 1 || rank === 2 : rank <= 2;
  }
  /** Where a man stands for these free throws, in the shooting team's court terms: the shooter at
   *  his line, the rest on their lane spaces, or with the lane empty spread out behind the arc. */
  ftSpot(p: Player): H.CourtSpot {
    const s = this.s,
      ft = s.ft!,
      shooter = s.players[ft.shooter];
    if (p === shooter) return this.laneSpot(shooter.team, shooter.team, 0);
    if (ft.then) {
      const i = s.players.filter((o) => o !== shooter).indexOf(p);
      return { x: 9 + (i % 2) * 1.5, z: -4 + i };
    }
    return this.laneSpot(shooter.team, p.team, this.laneRank(p.team, p.spot, shooter.spot));
  }
  /** The shooter's side broke a free-throw line: no point, the ball dead; the next try if there
   *  is one, otherwise the other team's ball out of bounds at the line extended (after a
   *  technical's or a flagrant's, the restart they were always going to have). */
  private lineViolation(by: Player, kind: 'lane' | 'free-throw-ten') {
    const s = this.s,
      ft = s.ft!,
      p = s.players[ft.shooter],
      b = s.ball;
    this.stamp({ t: 'violation', by: by.slot, kind });
    // the try is used: in the book as a miss (a toss back to him is no try yet)
    if (!b.flight || ft.toss >= 0) ft.left--;
    ft.toss = -1;
    this.credit(p, T.FTA);
    this.stamp({ t: 'free-throw', by: p.slot, made: false });
    b.flight = null;
    b.state = 'dead';
    s.plan = null;
    s.shot = null;
    s.crash = false;
    ft.lane = false;
    if (ft.left > 0 && !ft.oneAndOne) {
      b.holder = b.controller = -1;
      b.anchor = null;
      ft.next = s.tick + 75;
      ft.waited = 0;
      return true;
    }
    // a technical's or a flagrant's: play goes on as it was going to after them
    if (ft.then) {
      s.next = { ...ft.then, at: { ...ft.then.at } };
      s.ft = null;
      this.whistle(false, true);
      return true;
    }
    const other = this.other(p.team),
      [, z] = this.court(p.team, H.FT_LINE, 0);
    s.ft = null;
    this.credit(by, T.TOV);
    this.stamp({ t: 'turnover', by: by.slot, kind: 'violation' });
    s.next = {
      restart: 'inbound-side',
      ball: other,
      at: this.spotFor(other, this.court(p.team, H.FT_LINE, 0)[0], (z >= 0 ? 1 : -1) * SIDE),
    };
    this.whistle(false, true);
    return true;
  }
  /** A spot on the floor in a team's court terms (out from the baseline it attacks). */
  courtSpot(t: string, x: number, z: number): H.CourtSpot {
    const a = this.s.attack[t];
    return { x: BASE - a * x, z: a * z };
  }
  /** A free throw leaves his hands: his touch from the line, alone, flown like any shot. */
  private freeThrow(p: Player) {
    const s = this.s,
      ft = s.ft!,
      b = s.ball,
      m = s.meter?.by === p.slot ? s.meter : null;
    // held on past his set point: he let go as it went, late
    if (m && m.at < 0) {
      m.at = s.tick;
      m.grade = P.grade(m, s.tick);
      this.stamp({ t: 'release', by: p.slot, grade: m.grade });
    }
    ft.left--;
    s.shot = {
      by: p.slot,
      points: 2,
      make: false,
      blocked: false,
      contestedBy: -1,
      swiped: [],
      boxed: [],
      boxOns: [],
      rounds: [],
      picks: [],
      upAt: -1,
      knock: 0,
      assist: -1,
      rim: false,
      iron: false,
      apex: -1,
      foul: -1,
      tried: null,
      booked: false,
      landed: false,
      up: true,
      spots: [],
      down: -1,
      void: false,
      late: false,
      timing: m?.grade ?? null,
      kind: 'mid',
      offDribble: false,
      open: false,
      free: true,
      went: null,
    };
    const moment = this.momentOf(
      p,
      'free-throw',
      'mid',
      [b.x, b.y, b.z],
      0,
      { c: 0, by: null, on: 0 },
      false,
      P.offTop(m, p.slot),
      0,
    );
    this.shootBall(p, O.freeThrowRelease(p, moment));
    // what the ball does is what counts, as on a field goal
    s.shot.make = s.plan!.made >= 0;
    // the lane may go in once it leaves his hands on any try whose miss is a live ball (the
    // last, or the front end of a one-and-one), whatever this one does; a person shooting it
    // takes his man on the lane for the rebound
    if (!ft.then && (ft.oneAndOne || ft.left <= 0)) {
      AI.shotUp(this);
      ft.handed = P.toTheLane(this, p.team);
    }
  }
  /** A free throw went in or didn't. */
  private freeThrowDone() {
    const s = this.s,
      b = s.ball,
      ft = s.ft!,
      shot = s.shot!,
      p = s.players[ft.shooter],
      ring = (s.plan?.ring ?? -1) >= 0;
    s.plan = null;
    // the defense in the lane early and it missed: he shoots it again
    if (ft.lane && !shot.make) {
      ft.lane = false;
      ft.left++;
      ft.routine = -1;
      b.state = 'dead';
      ft.next = s.tick + 75;
      ft.waited = 0;
      s.shot = null;
      s.crash = false;
      return;
    }
    ft.lane = false;
    this.credit(p, T.FTA);
    this.stamp({ t: 'free-throw', by: p.slot, made: shot.make });
    if (shot.make) {
      this.credit(p, T.FTM);
      this.credit(p, T.PTS);
      s.score[p.team] = (s.score[p.team] ?? 0) + 1;
      // a made front end of a one-and-one earns the second: the lane goes back to its places,
      // and a person who went to the lane has his shooter again
      if (ft.oneAndOne) {
        ft.left = 1;
        ft.oneAndOne = false;
        s.crash = false;
        for (const i of ft.handed) s.pads[i].slot = ft.shooter;
        ft.handed = [];
      }
    }
    // the last of a personal foul's free throws still to come: substitutes may come in before it
    // (Rule 3-6.2.b), so the ball is dead with it to shoot (`subsNow`)
    if (ft.left === 1 && !ft.then && !ft.oneAndOne) {
      b.state = 'dead';
      s.next = {
        restart: 'free-throw',
        ball: p.team,
        at: { x: FT_LINE, z: 0 },
        freeThrows: { shooter: p.id, count: 1, oneAndOne: false },
      };
      s.ft = null;
      s.shot = null;
      s.crash = false;
      return this.whistle(false, false);
    }
    if (ft.left > 0 && !(ft.oneAndOne && !shot.make)) {
      // the ball comes back to him for the next one once it has dropped
      b.state = 'dead';
      ft.next = s.tick + 75;
      ft.waited = 0;
      s.shot = null;
      return;
    }
    if (ft.then) {
      // a technical's or a flagrant's: his team throws it in, made or missed (the foul was the
      // other team's, for the shot clock it leaves: `finish`); a goaltended one's technical
      // free throw first
      b.state = 'dead';
      s.fouled = this.other(p.team);
      const then = { restart: ft.then.restart, ball: ft.then.ball, at: { ...ft.then.at } };
      s.ft = null;
      if (ft.owed) return this.classB(this.other(ft.owed), then);
      s.next = then;
      return this.whistle(false, false);
    }
    if (shot.make) {
      b.state = 'dead';
      const other = this.other(p.team);
      s.next = { restart: 'after-make', ball: other, at: { x: H.COURT.w, z: 0 } };
      s.ft = null;
      s.ftMade = true;
      return this.whistle(false, false);
    }
    // the last one missed without touching the ring: a violation, the other team's ball out of
    // bounds at the free throw line extended
    if (!ring) {
      s.ft = null;
      const a = s.attack[p.team];
      return this.violation(p, 'free-throw', [a * (BASE - FT_LINE), (p.z >= 0 ? 1 : -1) * SIDE]);
    }
    // the last one missed: a live rebound, once it is off the basket
    s.ft = null;
    shot.rim = true;
    shot.iron = true;
    shot.open = true;
    s.phase = 'live';
    s.clockRuns = false;
    b.state = 'rim';
    s.loosed = s.tick;
  }

  // -------------------------------------------------------------------------------------------
  // The ball in the air, on the rim and on the floor

  private moveBall() {
    const s = this.s,
      b = s.ball;
    if (b.state === 'dribble') {
      const h = s.players[b.controller];
      if (!h || !h.dribble) return;
      // the bounce comes up into his hand wherever his feet take him: where it comes up follows
      // his hand every tick, from where his legs have him when it does (a move that carries him
      // its own way, a spin, from where his run carries him on)
      {
        const left = Math.max(1, h.dribble.push + h.dribble.period - s.tick),
          stick = MOVES[h.move].root === 'stick',
          at = stick ? legsBy(this.floor, h, left) : B.goneTo(h, left * TICK),
          [x, z] = this.pushSpot(h, h.dribble.hand, at[0], at[1], h.dribble.guard);
        h.dribble = { ...h.dribble, x, z };
      }
      const age = s.tick - h.dribble.push,
        u = age / h.dribble.period;
      if (u >= 1) {
        // the hand meets it at the top and pushes again, with the hand that keeps it from them,
        // to where his legs, working the way he is going, have him when it comes back up
        const d = h.dribble,
          { hand, guard } = d.transfer ? d : this.pushHow(h, d.hand, d.guard),
          next = this.nextBounce(h, hand, guard);
        h.dribble = {
          ...next,
          hand,
          push: s.tick,
          fx: d.transfer ? d.x : b.x,
          fz: d.transfer ? d.z : b.z,
        };
        b.segment++;
        s.pushes++;
      } else if (
        s.tick - h.dribble.push >= h.dribble.floor &&
        s.tick - 1 - h.dribble.push < h.dribble.floor
      )
        b.segment++;
      // pushed down from his hand toward where he sent it, off the hardwood and back up: it goes
      // its own way across the floor, his hand only meeting it at the top
      const d = h.dribble,
        [x, y, z] = HB.dribblePoint(d, h.y + d.top, s.tick - d.push);
      b.vx = (x - b.x) / TICK;
      b.vy = (y - b.y) / TICK;
      b.vz = (z - b.z) / TICK;
      b.x = x;
      b.y = y;
      b.z = z;
      // (no body knocks it loose on its way, his or anyone's: only a hand of theirs takes it)
      return;
    }
    if (b.flight) {
      K.fly(b, s.tick);
      if (b.state === 'shot') this.inFlight();
      else if (b.state === 'rim') {
        this.offIron();
        this.onBasket();
      } else if (s.phase === 'whistle' && b.state !== 'dead') b.state = 'dead';
      // a pass nobody caught is a live ball, the passer's turnover if the other team gets it
      if (b.flight && b.state === 'pass' && s.tick > b.flight.arrive + 3) {
        // (for the book: who it was for, what he was doing and how far his hands were off it)
        const r = s.receiver >= 0 ? s.players[s.receiver] : null;
        this.stamp({
          t: 'pass-uncaught',
          by: s.passer,
          ...(r
            ? {
                to: r.slot,
                move: r.move,
                gap: Math.round(handGap(r, b.x, b.y, b.z) * 100) / 100,
                ...this.trackBook(r),
              }
            : {}),
        });
        this.passTrack = null;
        b.state = 'loose';
        // (it goes on along its way until it comes to rest: that is where it gets to now)
        if (b.flight.path) b.flight.arrive = b.flight.start + b.flight.path.length / 3 - 1;
        this.passGone();
        s.receiver = -1;
        s.loosed = s.tick;
        this.inPlay();
      }
      // at rest on the floor
      if (b.flight && b.flight.path && s.tick - b.flight.start >= b.flight.path.length / 3 - 1) {
        b.flight = null;
        b.vx = b.vy = b.vz = 0;
        if (b.state === 'pass') {
          this.passGone();
          s.receiver = -1;
          s.loosed = s.tick;
          this.inPlay();
        }
        if (b.state === 'pass' || b.state === 'rim') b.state = 'loose';
        b.landX = b.x;
        b.landZ = b.z;
        // come to rest up on the basket (wedged between the ring and the glass): a held ball
        if (b.y > H.RIM_HEIGHT - 0.5) this.heldBall(null, null);
      }
      return;
    }
    if (b.holder >= 0) {
      const h = s.players[b.holder];
      K.carry(b, h, MOVES[h.move], H.ANCHORS, AVERAGE_HEIGHT);
      if (s.phase !== 'set' && s.phase !== 'free-throw' && b.state !== 'dead')
        b.controller = h.slot;
    }
  }

  /**
   * A shot in the air. On its way up, or coming down with no chance to go in, a defender's hand
   * can get to it (a block); on or above the ring, or coming down at it, it is the basket's
   * (`HB.basketHas`), and a hand on it there is goaltending, or interference by his own team. It
   * goes in, or hits iron or glass and stays the basket's until it can't go in, or comes down
   * short of everything.
   */
  private inFlight() {
    const s = this.s,
      b = s.ball,
      shot = s.shot,
      plan = s.plan;
    if (!shot || !plan) return;
    const p = s.players[shot.by],
      [rx, rz] = this.rim(p.team),
      untouched = plan.rim < 0 || s.tick < plan.rim,
      at: [number, number, number] = [b.x, b.y, b.z],
      on = HB.onBasket(at, [rx, rz]),
      basket = on || HB.goaltendable(at, [b.vx, b.vy, b.vz], [rx, rz], this.offGlass());
    if (shot.apex < 0 && b.vy < 0 && s.tick - plan.at > 0) shot.apex = s.tick;
    // a ball thrown down through the ring (a dunk) is through before a hand can come to it:
    // a swing at it is judged at his hand, as it goes (`release`)
    const thrown = shot.apex >= 0 && shot.apex <= plan.at + 1;
    if (s.tick > plan.at && !thrown) {
      for (const d of s.players) {
        if (d === p) continue;
        // a swing at a shot (a block, a contest) goes at the ball on its way up: once it has
        // topped out his hand comes down and it goes by, a block or a miss, never a touch on its
        // way down (`swingsAt`)
        if (!this.swingsAt(d, shot)) continue;
        if (basket) {
          // a hand that went at it on the way up and didn't get enough of it is the same swing
          // going through, not a second touch
          if (d.team !== p.team && shot.swiped.includes(d.slot)) continue;
          // (either team's hand: goaltending by the team that shot is a violation too, no
          // basket, Rule 9-16)
          if (this.handOn(d, p, false))
            return d.team === p.team ? this.interfere(d, p) : this.goaltend(d, p);
          continue;
        }
        // a free throw is nobody's to touch before it touches the ring, on its way up or down:
        // goaltending by the defense, a violation by the team shooting it (Rule 9-15.3.b)
        if (shot.free) {
          if (untouched && this.handOn(d, p, false))
            return d.team === p.team ? this.interfere(d, p) : this.goaltend(d, p);
          continue;
        }
        if (d.team === p.team || !untouched) continue;
        // one touch at it from any hand in its way, whatever move put the hand there (a swing at
        // it, a jump for the board, a reach), as deep as that hand gets onto it; a hand that only
        // grazes it is a contest
        if (!shot.swiped.includes(d.slot) && this.handOn(d, p, false)) {
          shot.swiped.push(d.slot);
          const depth = this.closest(d) - O.handMiss(s.luck, d, 'block');
          if (depth >= 0) return this.blockShot(d, p);
          // a fingertip on it: the ball flies on from here off his touch
          if (depth > -BALL_RADIUS) return this.reflyShot(this.tipOn(d, depth, null));
        }
      }
    }
    if (shot.free) {
      if (s.tick === plan.made || (plan.made < 0 && (s.tick === plan.rim || s.tick === plan.short)))
        this.freeThrowDone();
      return;
    }
    if (s.tick === plan.made) {
      b.state = 'dead';
      shot.make = true;
      return this.score(p, shot);
    }
    if (plan.made >= 0) return;
    if (s.tick === plan.rim || (plan.rim < 0 && s.tick === plan.short)) {
      const air = plan.rim < 0;
      if (shot.foul >= 0) {
        // fouled and missed: no field goal try, two or three shots
        b.state = 'dead';
        return this.shootingFoul(p, shot, shot.points);
      }
      shot.rim = true;
      shot.boxed = s.players.filter((q) => q.move === 'box-out').map((q) => q.partner);
      // (for the book: every man as it comes to the iron)
      this.stamp({ t: 'iron', men: this.boardMen(), ball: this.boardBall() });
      // after the whistle or the horn a miss is nobody's to rebound
      if (s.phase === 'whistle') {
        this.tried({ t: air ? 'airball' : 'miss', by: p.slot });
        return void (b.state = 'dead');
      }
      // off the iron or the glass it is still the basket's until it can't go in
      if (air) this.tried({ t: 'airball', by: p.slot });
      else shot.open = true;
      b.state = air ? 'loose' : 'rim';
      s.loosed = s.tick;
      this.offIron();
      this.onBasket();
    }
  }
  /** For the book: every man where the miss comes down and what he is doing; a defender, the
   *  man he reads as his to box out, how far off him he is and whether he is level with him or in
   *  his way to the miss (1) or behind him (0). */
  private boardMen() {
    const s = this.s,
      [mx, mz] = this.missDown() ?? this.rim(s.possession);
    return s.players.map((q): H.BoardMan => {
      // (a defender: the man he reads as his to box out, how far off him he is, and
      // whether he is level with him or in his way to the miss: 1, or behind him: 0)
      const man = q.team !== s.possession ? AI.boxOutFor(this, q, { x: mx, z: mz }) : null,
        mark = q.team !== s.possession ? AI.manOf(this, q) : null;
      return [
        q.slot,
        Math.round(K.len(q.x - mx, q.z - mz) * 10) / 10,
        q.move,
        q.move === 'box-out' ? q.partner : -1,
        man ? man.slot : -1,
        man ? Math.round(K.len(man.x - q.x, man.z - q.z) * 10) / 10 : -1,
        man ? ((q.x - man.x) * (mx - man.x) + (q.z - man.z) * (mz - man.z) >= 0 ? 1 : 0) : -1,
        // (his speed; a defender, the man he guards and how far off him; a man of the team
        // that shot, his job: crashing or getting back; a defender, the man he means to meet)
        Math.round(K.speedOf(q) * 10) / 10,
        mark ? mark.slot : -1,
        mark ? Math.round(K.len(mark.x - q.x, mark.z - q.z) * 10) / 10 : -1,
        q.team === s.possession ? (q.job?.act.do ?? '') : q.into >= 0 ? 'into ' + q.into : '',
        // (how far off the ball he is, along the floor; and what his board play had him do
        // last, hoops-ai rebound `boardWhy`)
        Math.round(K.len(q.x - s.ball.x, q.z - s.ball.z) * 10) / 10,
        q.boardWhy,
      ];
    });
  }
  /** The ball for the book's board lines: where it is (m, to the tenth) and its state. */
  private boardBall(): H.BoardBall {
    const b = this.s.ball,
      r = (v: number) => Math.round(v * 10) / 10;
    return [r(b.x), r(b.y), r(b.z), b.state];
  }
  /** Whether a man's hand can touch a shot now: a swing at it (`SWATS`) only until it tops out
   *  (`Shot.apex`); any other reach (a jump for the board) whenever it is there. */
  swingsAt(d: Player, shot: { apex: number }) {
    return !SWATS.includes(d.move) || shot.apex < 0;
  }
  /**
   * A miss off the iron or the glass while it can still go in (on the ring, in the cylinder above
   * it, or coming down at it): a hand on it is goaltending, or interference by the team that
   * shot. Once it can't go in the try is over, a miss in the book (a missed last free throw is
   * already), and anyone's.
   */
  private onBasket() {
    const s = this.s,
      b = s.ball,
      shot = s.shot;
    if (!shot?.open) return;
    const p = s.players[shot.by],
      [rx, rz] = this.rim(p.team);
    const at: [number, number, number] = [b.x, b.y, b.z],
      on = HB.onBasket(at, [rx, rz]);
    if (
      b.state !== 'rim' ||
      s.phase !== 'live' ||
      !(on || HB.goaltendable(at, [b.vx, b.vy, b.vz], [rx, rz], this.offGlass()))
    ) {
      shot.open = false;
      if (!shot.free) this.tried({ t: 'miss', by: p.slot });
      return;
    }
    for (const d of s.players) {
      const def = MOVES[d.move];
      if (!def.reach?.length || !K.inReach(d, def, b, AVERAGE_HEIGHT)) continue;
      // (off the iron it is on its way down: a swing at the shot has gone by it, `swingsAt`)
      if (!this.swingsAt(d, shot)) continue;
      return d.team === p.team ? this.interfere(d, p) : this.goaltend(d, p);
    }
  }
  /** Whether the try has been off the glass (its first touch the glass, not the ring): from
   *  then any of it above the ring is on its way down (Rule 9-15.3). */
  private offGlass() {
    const plan = this.s.plan;
    return !!plan && plan.rim >= 0 && this.s.tick >= plan.rim && plan.rim !== plan.ring;
  }
  /** A miss coming off: once it touches the ring itself (not the glass alone) the shot clock
   *  goes back when somebody has it; off the glass only, or an air ball, it keeps running. */
  private offIron() {
    const s = this.s,
      shot = s.shot,
      plan = s.plan;
    if (!shot || !plan || shot.iron || plan.ring < 0 || s.tick < plan.ring) return;
    shot.iron = true;
    // the operator resets it as the ball touches the ring and holds it until someone has the ball
    // (`secure`: a full clock, or 20 to the shooting team in its front court)
    s.shotClock = H.SHOT_CLOCK * TICK_HZ;
    s.shotClockRuns = false;
  }
  /** How a hand came to a try the basket has, for the book: the move and how far into it, the
   *  ball's state, height and speed down. */
  private basketTouch(d: Player): H.BasketTouch {
    const b = this.s.ball;
    return {
      move: d.move,
      cursor: Math.round(d.cursor),
      ball: b.state,
      y: Math.round(b.y * 100) / 100,
      vy: Math.round(b.vy * 100) / 100,
    };
  }
  /** Basket interference or goaltending by the team that shot: a hand on it while the basket has
   *  it (on the ring, in the cylinder above it, or coming down at it): no basket, a miss, and the
   *  defense inbounds it from the end line. */
  private interfere(o: Player, p: Player) {
    const s = this.s,
      shot = s.shot!,
      other = this.other(p.team),
      [rx] = this.rim(p.team);
    this.stamp({ t: 'basket-interference', by: o.slot, ...this.basketTouch(o) });
    // a free throw: it is no point, and the free throws left are still his
    if (shot.free && s.ft) {
      s.plan = null;
      s.ball.state = 'dead';
      this.credit(p, T.FTA);
      this.stamp({ t: 'free-throw', by: p.slot, made: false });
      const ft = s.ft;
      s.shot = null;
      if (ft.left > 0) return void (ft.next = s.tick + 75);
      s.ft = null;
    } else if (!shot.free && !shot.booked) {
      // the try is a miss in the book like any other
      this.tried({ t: 'miss', by: p.slot });
      this.book();
    }
    shot.open = false;
    s.ball.state = 'dead';
    s.plan = null;
    shot.rim = true;
    s.next = { restart: 'inbound-baseline', ball: other, at: this.spotFor(other, rx * 1.01, 1.5) };
    this.whistle(false, true);
  }
  /** A hand on a shot coming down over the rim: it counts. */
  private goaltend(d: Player, p: Player) {
    const s = this.s,
      shot = s.shot!;
    this.stamp({ t: 'goaltending', by: d.slot, ...this.basketTouch(d) });
    shot.make = true;
    shot.open = false;
    // a free throw in the air: it counts, and a Class B technical foul on the defense: its free
    // throw after the rest, which are shot with the lane empty (`freeThrowDone`); after the last,
    // play goes on as after a made last free throw
    if (shot.free && s.ft) {
      const ft = s.ft,
        other = this.other(p.team),
        after = { restart: 'inbound-baseline' as const, ball: other, at: { x: H.COURT.w, z: 0 } };
      ft.owed = p.team;
      ft.then ??= after;
      return this.freeThrowDone();
    }
    s.ball.state = 'dead';
    s.plan = null;
    if (shot.free) {
      // a missed last free throw still on the ring: the point counts
      this.credit(p, T.FTM);
      this.credit(p, T.PTS);
      s.score[p.team] = (s.score[p.team] ?? 0) + 1;
      const other = this.other(p.team);
      s.next = { restart: 'after-make', ball: other, at: { x: H.COURT.w, z: 0 } };
      return this.whistle(false, false);
    }
    this.score(p, shot);
  }

  /**
   * Where a man can first get his hands on a ball nobody has, as he reads it, and with what: up in
   * the air for it, at his chest, or off the floor. He reads the ball's flight only once he has
   * seen it come off the rim, the glass or a hand, a reaction time late; until then he goes where
   * a ball off a shot from there tends to come.
   */
  /** Where and when the miss of the shot up comes down, by the book (the maintainer, Nov 25: no bounce
   *  played off the rim, no race to where it lands): off the far side from the shooter, the
   *  weak side, as far out as the shot was long (`missSpot`), as it comes off the iron after its
   *  flight there (hoops-ball.ts arcTime) and a drop to the hands (`DROP_TIME`); once it has come
   *  off the iron, where its own flight has it then. Null with no shot up. */
  missDown(): [number, number] | null {
    const m = this.missNow();
    return m && [m.x, m.z];
  }
  /** Where, when and how far out the miss of the shot up comes down (`missDown`). */
  missNow() {
    const s = this.s,
      shot = s.shot;
    if (!shot) return null;
    const by = s.players[shot.by],
      [rx, rz] = this.rim(by.team),
      up = shot.went,
      f = s.ball.flight,
      r = up ? null : this.releaseOf(by, by.move),
      [fx, fy, fz] = up ? up.from : [r!.x, r!.y, r!.z],
      arc = up ? up.arc : r!.arc,
      d = K.len(fx - rx, fz - rz),
      start = up ? (s.plan?.at ?? f?.start ?? s.tick) : s.tick + Math.round(r!.t / TICK),
      at = start + Math.round((HB.arcTime(d, H.RIM_HEIGHT - fy, Math.abs(arc)) + DROP_TIME) / TICK),
      tick = Math.max(s.tick, at),
      b = s.ball;
    // off the iron it goes its own way: where its flight has it when it comes down (run.ts
    // arcAt, the ball's own flight in play), no longer the book's
    if (b.state === 'rim' && f?.path) {
      const [x, , z] = K.arcAt(b, tick);
      return { x, z, tick, move: 'rebound-jump', d };
    }
    const [x, z] = missSpot(fx, fz, rx, rz);
    return { x, z, tick, move: 'rebound-jump', d };
  }
  /** Whether the ball is down on the floor and nobody's: loose, or a miss that has come off the
   *  rim and hit the floor (its flight down to the floor by now, or at rest). No box out holds
   *  a man off it then: everyone goes for it (hoops-ai.ts rebound, holds). */
  onFloor() {
    const s = this.s,
      b = s.ball;
    if (b.controller >= 0) return false;
    if (b.state === 'loose') return true;
    if (b.state !== 'rim') return false;
    const f = b.flight;
    if (!f?.path) return true;
    if (this.downMemo.s === s && this.downMemo.tick === s.tick && this.downMemo.flight === f)
      return this.downMemo.down;
    const n = Math.min(s.tick - f.start, f.path.length / 3 - 1);
    let down = false;
    for (let i = 0; i <= n && !down; i++) down = f.path[3 * i + 1] <= BALL_RADIUS + FLOOR_TOUCH;
    this.downMemo = { s, tick: s.tick, flight: f, down };
    return down;
  }
  private downMemo: { s: State | null; tick: number; flight: unknown; down: boolean } = {
    s: null,
    tick: -1,
    flight: null,
    down: false,
  };
  /**
   * Where a man going after the miss of the shot up goes, by the book: the nearest point to him on
   * the ring its misses come down on (as far out as `missSpot`'s), on the floor side of the
   * basket and inside the lines, when the miss comes down. Nothing raced or played forward.
   */
  caromFor(p: Player) {
    const m = this.missNow();
    if (!m) return null;
    const [rx, rz] = this.rim(this.s.players[this.s.shot!.by].team),
      ring = K.len(m.x - rx, m.z - rz),
      out = -Math.sign(rx) || 1,
      // (on the floor side of the rim: never behind the glass)
      dx = Math.abs(p.x - rx) < 1e-6 ? out : out * Math.abs(p.x - rx),
      dz = p.z - rz,
      l = K.len(dx, dz) || 1,
      [x, z] = this.inside({ ...p, x: rx + (dx / l) * ring, z: rz + (dz / l) * ring });
    return { x, z, tick: m.tick, move: m.move };
  }
  /** Keeps each change of the ball (a new flight, a bounce, a hand on it) from the tick it
   *  came, as far back as the slowest man reads it (`sight`). */
  private recordSight() {
    const s = this.s,
      b = s.ball,
      last = s.sight[s.sight.length - 1];
    if (
      !last ||
      last.flight !== b.flight ||
      last.state !== b.state ||
      last.controller !== b.controller
    )
      s.sight.push({ tick: s.tick, flight: b.flight, state: b.state, controller: b.controller });
    // (the one each man reads stays: the last change from before the slowest reaction)
    let keep = 0;
    while (keep + 1 < s.sight.length && s.sight[keep + 1].tick <= s.tick - SIGHT_BACK) keep++;
    if (keep) s.sight.splice(0, keep);
  }
  /** The ball as a man reads it: as it was a reaction ago (`sight`), its flight then and whose
   *  it was. Until he sees a change he goes on reading the ball the way he last saw it go. */
  ballSeen(p: Player) {
    // (a reaction late: body.ts reactionOf, as his legs go on it)
    const s = this.s,
      at = s.tick - B.reactionOf(p) / TICK;
    for (let i = s.sight.length - 1; i >= 0; i--) if (s.sight[i].tick <= at) return s.sight[i];
    const b = s.ball;
    return (
      s.sight[0] ?? { tick: s.tick, flight: b.flight, state: b.state, controller: b.controller }
    );
  }
  /** The ball where a man reads it going, as a ball (run.ts arcAt, readyFor): on the flight he
   *  last saw it on, or where it is when he has seen it come to rest. */
  private seenBall(p: Player): K.Ball {
    const b = this.s.ball,
      v = this.ballSeen(p);
    return v.flight === b.flight ? b : { ...b, flight: v.flight };
  }
  boardSpot(p: Player): { x: number; z: number; tick: number; move: string } | null {
    const s = this.s,
      b = s.ball;
    if (b.controller >= 0) return null;
    // the ball as he reads it, a reaction late: a shot still going up as he saw it (or blocked
    // since) he goes after where its misses come down; in a man's hands, he plays on until he
    // sees it come free; loose or off the rim, the flight he last saw it on, until he sees it
    // change (a touch, a body) a reaction after it does
    const v = this.ballSeen(p);
    if (b.state === 'shot' || v.state === 'shot') return this.caromFor(p);
    if (v.controller >= 0 || v.state === 'dribble' || v.state === 'held') return null;
    const f = v.flight;
    if (!f || !f.path) return { x: b.x, z: b.z, tick: s.tick, move: 'scoop-loose-ball' };
    const seen = v.flight === b.flight ? b : { ...b, flight: f };
    // he reads the ball's flight as far as its next bounce off the iron or the glass after the
    // last one he has seen, a reaction ago: past that it is anyone's guess until it comes off and
    // he reads it again (along the floor he reads it all the way, `bouncesOf`)
    const hops = bouncesOf(f.path),
      read = s.tick - B.reactionOf(p) / TICK - f.start,
      next = hops.find((t) => t > read),
      end = f.start + (next ?? f.path.length / 3 - 1),
      [rx, rz] = this.rim(s.possession),
      // a man of the team that shot it, getting to it in the air at the rim, puts it back up:
      // in both hands and up (a putback), or with his fingertips above where he can hold it
      // (a tip)
      mine = p.team === s.possession && v.state === 'rim';
    // the hands he meets it with at each height: at the top of his jump only his fingertips (a
    // tip to keep it alive, or in at the rim), high in both hands in the air, at his chest off
    // the rim or his waist off the floor without leaving it, scooped off the floor
    // (a pass he hasn't yet seen come off a man he still reads on its way, as a ball he takes in
    // his hands as it comes, the way he was going to: never a board move he can't leave once he
    // sees where it really went)
    const loose = v.state !== 'rim',
      race = loose ? this.raceFor(p.team, seen) : Infinity,
      // (off his team last: one that lands out is theirs)
      losing = s.touch >= 0 && s.players[s.touch]?.team === p.team;
    let dive: { x: number; z: number; tick: number; move: string } | null = null;
    const open = !!s.shot?.open,
      [hx, hz] = s.shot ? this.rim(s.players[s.shot.by].team) : [rx, rz];
    for (let t = s.tick + 2; t <= end; t += 2) {
      const [x, y, z] = K.arcAt(seen, t);
      // still the basket's there: nobody of either team may touch it (`onBasket`)
      if (open) {
        const [x1, y1, z1] = K.arcAt(seen, t + 1);
        if (
          HB.basketHas(
            [x, y, z],
            [(x1 - x) / TICK, (y1 - y) / TICK, (z1 - z) / TICK],
            [hx, hz],
            // (off the glass by then: `offGlass` at that tick)
            !!s.plan && s.plan.rim >= 0 && t >= s.plan.rim && s.plan.rim !== s.plan.ring,
          )
        )
          continue;
      }
      // of the moves whose hands come to it at that height (`handsAt`), the one he means: a man
      // of the team that shot it close in puts it back (a tip in, or in both hands and up),
      // anyone else takes it in both hands, with only his fingertips to it a tip to keep it
      // alive; off the floor in his hands as it comes, or scooped
      // over the line in the air, headed out off his team: a leap out from inside to save it
      if (
        losing &&
        outAt(x, z) &&
        this.handsAt(p, 'save-ball', y) &&
        this.meets(p, 'save-ball', x, z, t)
      )
        return { x, z, tick: t, move: 'save-ball' };
      // (boxed out from it there, he can't get it there: `boxedFrom`)
      if (!loose && this.boxedFrom(p, x, z)) continue;
      const close = mine && K.len(x - rx, z - rz) < PUTBACK_FROM,
        // (a man of theirs there to fight him for it: he leaps for it, `BOARD_FIGHT`)
        fight =
          !loose &&
          s.players.some((q) => q.team !== p.team && K.len(q.x - x, q.z - z) < BOARD_FIGHT),
        move = (loose ? LOOSE_MOVES : close ? PUTBACK_MOVES : BOARD_MOVES).find(
          (m) => (fight || m !== 'rebound-rise') && this.handsAt(p, m, y),
        );
      if (!move) continue;
      // on his feet he has it, unless the other man has already beaten him to it and laying out
      // got there first
      if (this.meets(p, move, x, z, t)) return dive && t >= race ? dive : { x, z, tick: t, move };
      // on the floor, where the other man gets to it on his feet first: laid out he gets there
      // before him
      if (
        !dive &&
        move === 'scoop-loose-ball' &&
        t < race &&
        this.meets(p, 'dive-loose-ball', x, z, t)
      )
        dive = { x, z, tick: t, move: 'dive-loose-ball' };
    }
    if (dive && race <= end) return dive;
    const [x, , z] = K.arcAt(seen, end);
    return { x, z, tick: end, move: 'scoop-loose-ball' };
  }

  /**
   * Whether a move after a ball off the rim or loose (`boardSpot`'s), started now aimed at where
   * the ball will be as he reads it, has it in its hands on its secure tick: his body where his
   * legs and the move's own run carry him by then (hoops-move moveRun), or for a move his legs
   * carry him in, where they take him going after it as he will in it (`reach`). The aim to
   * start it with, or null when it isn't time.
   */
  boardReady(p: Player, move: string): number | null {
    const s = this.s,
      b = this.seenBall(p),
      def = MOVES[move],
      secure = (def.markers?.secure ?? def.markers?.contact ?? 0) as number,
      hang = K.hangOf(p, GRAVITY),
      ticks = Math.round(K.timeAt(def, secure, hang)),
      at = b.flight ? K.arcAt(b, Math.min(b.flight.arrive, s.tick + ticks)) : [b.x, b.y, b.z],
      face = K.heading(at[0] - p.x, at[2] - p.z),
      end = (def.markers?.land ?? def.ticks) as number,
      landIn = Math.round(K.timeAt(def, end, hang));
    // where the move has him `n` ticks in, at its cursor `to`, and how he is going then (x, z
    // from where he is)
    let run: (n: number, to: number) => [number, number, number, number];
    if (def.root === 'stick') {
      // (his legs take him as the play steers him in it, onto the spot he reaches for it from,
      // inside the lines, arriving stopped there: hoops-ai.ts rebound, body.ts runToStop, the
      // steering's own `aimTo`; until the move has his feet off the floor, and on from there at
      // what he left it with: nobody steers in the air, body.ts stride)
      const [sx, sz] = K.reachSpot(p, def, at[0], at[2], AVERAGE_HEIGHT),
        [ix, iz] = this.inside({ ...p, x: sx, z: sz }),
        leave = def.markers?.leave as number | undefined,
        up = leave === undefined ? Infinity : Math.round(K.timeAt(def, leave, hang)),
        floor = this.floor;
      run = (n) => {
        const m = Math.min(n, up),
          r = B.runToStop(p, ix, iz, m * TICK, 0),
          vx = r[2],
          vz = r[3],
          e = keptIn(floor, p, [r[0], r[1]]),
          air = (n - m) * TICK;
        return [e[0] + vx * air - p.x, e[1] + vz * air - p.z, vx, vz];
      };
    } else run = (n, to) => moveRun(p, def, face, 1, p.vx, p.vz, n, undefined, 0, to);
    const [cx, cz] = run(ticks, secure);
    // with it in his hands his feet stay in: a jump for it lands where what he carries up with
    // him takes him (nobody stops in the air), a move on the floor ends where its run has him,
    // and from there he stops on his legs at what he still carries. One that would have him over
    // a line with it, he doesn't go in (a save is the one that means to go out); he takes it
    // where his feet stop inside instead (`rebound`)
    if (move !== 'save-ball') {
      const [lx, lz, evx, evz] = run(landIn, end);
      if (!this.stopsIn(p, p.x + lx, p.z + lz, evx, evz)) return null;
    }
    // a hand that comes through it on the way while it is still the basket's is goaltending (or
    // interference by his own team): not time yet (`onBasket`, `inFlight`)
    if (this.touchesBasket(p, move, s.tick, (u) => (b.flight ? K.arcAt(b, u) : [b.x, b.y, b.z])))
      return null;
    return K.readyFor(p, def, b, s.tick, AVERAGE_HEIGHT, GRAVITY, [cx, cz], face) ? face : null;
  }
  /**
   * Whether a move of his started on tick `start` puts a hand on a try while the basket has it
   * (on the ring, in the cylinder over it, or coming down at it: `HB.basketHas`, either team),
   * as play calls it (`inFlight`, `onBasket`: a hand in his move's
   * reach on it is goaltending or interference): each tick of his reach, start to end,
   * the ball where `at` has it then, his hands where the move has them, up as high as it lifts
   * him there, as near the ball across the floor as his reach goes out.
   */
  touchesBasket(p: Player, move: string, start: number, at: (tick: number) => readonly number[]) {
    const s = this.s,
      shot = s.shot,
      plan = s.plan;
    if (!shot || (!shot.open && s.ball.state !== 'shot')) return false;
    // (off the glass by then: `offGlass` at that tick)
    return this.handOnBasket(
      p,
      move,
      start,
      at,
      s.players[shot.by].team,
      (u) => !!plan && plan.rim >= 0 && u >= plan.rim && plan.rim !== plan.ring,
    );
  }
  /** `touchesBasket` on a ball where `at` has it each tick, a try by `team` (its rim), off the
   *  glass by the ticks `glass` says. */
  private handOnBasket(
    p: Player,
    move: string,
    start: number,
    at: (tick: number) => readonly number[],
    team: string,
    glassAt: (tick: number) => boolean,
  ) {
    const def = MOVES[move],
      hang = K.hangOf(p, GRAVITY),
      spring = K.springOf(p, GRAVITY),
      k = p.height / AVERAGE_HEIGHT,
      [rx, rz] = this.rim(team);
    // (all of the reach, as play has it live: a swing's hand past its contact, or a jump's past
    // where it would have secured the ball, still comes through it, `inReach`)
    for (const r of def.reach ?? []) {
      for (let c = r.from; c <= r.to; c++) {
        const u = start + Math.round(K.timeAt(def, c, hang)),
          [x, y, z] = at(u),
          [x1, y1, z1] = at(u + 1),
          v = [(x1 - x) / TICK, (y1 - y) / TICK, (z1 - z) / TICK],
          glass = glassAt(u);
        if (!HB.basketHas([x, y, z], v, [rx, rz], glass)) continue;
        const hy = r.at[1] * k + K.liftAt(def, c, GRAVITY, spring),
          out = K.len(r.at[0], r.at[2]) * k + r.radius * k;
        if (Math.abs(y - hy) <= r.radius * k && K.len(x - p.x, z - p.z) <= out + H.JUMP_OUT * k)
          return true;
      }
    }
    return false;
  }
  /** Whether a move's hands come to a ball at height `y` where they take it (its secure, or its
   *  touch), as near as starting it on time puts them (run.ts readyFor). */
  private handsAt(p: Player, move: string, y: number) {
    const def = MOVES[move],
      r = def.reach?.[0];
    if (!r) return false;
    const k = p.height / AVERAGE_HEIGHT,
      at = (def.markers?.secure ?? def.markers?.contact ?? 0) as number,
      hands = r.at[1] * k + K.liftAt(def, at, GRAVITY, K.springOf(p, GRAVITY));
    return Math.abs(y - hands) <= r.radius * k * 0.9;
  }
  /** Whether his hands in a move started in time get to a point on the ball's way by tick `t`. */
  /** Ticks from starting a move to its hands securing the ball (its secure, or its contact). */
  private secureOf(p: Player, move: string) {
    const def = MOVES[move];
    return K.timeAt(
      def,
      ((def.markers?.secure ?? def.markers?.contact) as number) ?? 0,
      K.hangOf(p, GRAVITY),
    );
  }
  private meets(p: Player, move: string, x: number, z: number, t: number, lag = 0) {
    return this.meetsAt(p, move, x, z, t, lag, this.secureOf(p, move));
  }
  /** `meets`, his ticks to the move's secure (`secureOf`) already worked out. */
  private meetsAt(
    p: Player,
    move: string,
    x: number,
    z: number,
    t: number,
    lag: number,
    secure: number,
  ) {
    const def = MOVES[move],
      r = def.reach?.[0],
      k = p.height / AVERAGE_HEIGHT,
      // (a move started now has his hands there no sooner than its secure: an earlier point is
      // gone before he can take it; and he starts none of it before he sees it, `lag` late)
      lead = t - this.s.tick - secure;
    if (lead < 0 || lead * TICK < lag) return false;
    const tol = r ? (r.at[0] + r.radius * 0.9) * k : 0.4;
    // his feet stop inside the lines (hoops-ai.ts rebound, `inside`): a point farther past
    // where they stop than his hands reach is out of his reach
    if (pastLine(p, x, z) > tol) return false;
    // he gets to where the move's hands come to the point (run.ts reachSpot: the point as far
    // in front of him as they reach), as near as starting it then needs them (readyFor): his
    // run at the point coming within that reach of it, from wherever his reaction carries him,
    // across it or past it as much as toward it, as the play steers him to it from where he is
    return B.gapIn(p, x, z, lead * TICK, lag) <= tol;
  }
  private boardReaches = new WeakMap<Player, Reach>();
  private reaches = new WeakMap<Player, Reach>();
  /** The farthest from a man any loose-ball move's hands get to a ball (`meets`): its reach out
   *  from him and the hands' own reach, or the 0.4 m a move without one takes in. */
  private handsOut(p: Player, moves: readonly string[] = LOOSE_MOVES) {
    const k = p.height / AVERAGE_HEIGHT;
    return Math.max(
      0.4,
      ...moves.map((m) => {
        const r = MOVES[m].reach?.[0];
        return r ? (K.len(r.at[0], r.at[2]) + r.radius) * k : 0.4;
      }),
    );
  }
  /** The first tick a man of the other team than `team` can get his hands on the loose ball on
   *  his feet, on the flight it is read on (`b`): the same for every man of a team reading that
   *  flight, so worked out once a tick for each. */
  /** The first tick a man of `team` can scoop up the loose ball on his feet on its flight
   *  (`raceFor`). */
  looseFirst(team: string) {
    return this.raceFor(this.other(team), this.s.ball);
  }
  private raceFor(team: string, b: K.Ball) {
    const s = this.s,
      f = b.flight;
    if (this.races.s !== s || this.races.tick !== s.tick || this.races.trial !== this.trial)
      this.races = { s, tick: s.tick, trial: this.trial, all: [] };
    const had = this.races.all.find((r) => r.team === team && r.flight === f);
    if (had) return had.first;
    let first = Infinity;
    for (const o of s.players) {
      if (o.team === team || GROUNDED.includes(o.move)) continue;
      if (!f || !f.path) {
        if (this.meets(o, 'scoop-loose-ball', b.x, b.z, s.tick + 9))
          first = Math.min(first, s.tick);
        continue;
      }
      const end = f.start + f.path.length / 3 - 1;
      for (let t = s.tick + 2; t <= Math.min(end, first); t += 2) {
        const [x, y, z] = K.arcAt(b, t),
          // (with whichever loose-ball move's hands come to it there, as he goes after it:
          // `boardSpot`)
          move = LOOSE_MOVES.find((m) => this.handsAt(o, m, y));
        if (move && this.meets(o, move, x, z, t)) {
          first = t;
          break;
        }
      }
    }
    this.races.all.push({ team, flight: f, first });
    return first;
  }
  private races: {
    s: State | null;
    tick: number;
    trial: number;
    all: { team: string; flight: K.Ball['flight']; first: number }[];
  } = { s: null, tick: -1, trial: 0, all: [] };
  private score(p: Player, shot: Shot) {
    const s = this.s;
    // he charged on his way down before it dropped, or play resumed on 0.3 seconds or less and
    // it was no tap: it doesn't count
    if (shot.void || shot.late) return;
    s.score[p.team] = (s.score[p.team] ?? 0) + shot.points;
    this.credit(p, T.PTS, shot.points);
    this.credit(p, T.FGM);
    this.credit(p, T.FGA);
    if (shot.points === 3) {
      this.credit(p, T.TPM);
      this.credit(p, T.TPA);
    }
    if (shot.assist >= 0) this.credit(s.players[shot.assist], T.AST);
    this.stamp({ t: 'make', by: p.slot, points: shot.points, assist: shot.assist });
    if (p.move.startsWith('dunk')) this.stamp({ t: 'dunk', by: p.slot });
    if (p.move === 'dunk-alley-oop') this.stamp({ t: 'alley-oop', by: p.slot });
    const mine = s.score[p.team] ?? 0,
      theirs = s.score[this.other(p.team)] ?? 0,
      late = s.period >= 2 && K.secondsOf(s.clock) < LATE_GAME,
      swung = mine - shot.points <= theirs && mine >= theirs;
    s.made = {
      by: p.slot,
      tick: s.tick,
      kind:
        late && swung
          ? 'big'
          : shot.foul >= 0
            ? 'and-one'
            : p.move.startsWith('dunk')
              ? 'dunk'
              : shot.points === 3
                ? 'three'
                : '',
      shown: false,
    };
    // the and-one: down on his feet off the contact, it went in
    if (shot.foul >= 0 && p.y < 0.05 && (K.free(p, MOVES) || p.move === 'fouled-shooting')) {
      p.fouled = false;
      K.start(p, MOVES, 'and-one-landing', s.tick, { force: true });
    }
    if (shot.foul >= 0) {
      // and one
      this.stamp({ t: 'and-one', by: p.slot });
      return this.shootingFoul(p, shot, 1);
    }
    // released before a whistle or the horn, it counts, and the whistle keeps its restart
    if (s.phase === 'whistle') return;
    // a made basket: the other team inbounds from under the basket it defends, and the rule
    // decides now, at the make, whether the clock keeps running through it
    const other = this.other(p.team);
    s.next = { restart: 'after-make', ball: other, at: { x: H.COURT.w, z: 0 } };
    this.whistle(clockRunsOnRestart('after-make', s.period, K.secondsOf(s.clock)), false);
    // the ball comes out from under the net while the scorer has his moment
    s.end = s.tick + MOMENT;
  }
  /** A shooting foul: the fouler is charged and the shooter goes to the line. */
  private shootingFoul(p: Player, shot: Shot, count: number) {
    const s = this.s,
      d = s.players[shot.foul];
    this.credit(d, T.PF);
    d.fouls++;
    if (d.fouls === FOUL_OUT) this.stamp({ t: 'fouled-out', by: d.slot });
    s.teamFouls[d.team] = (s.teamFouls[d.team] ?? 0) + 1;
    s.fouled = d.team;
    s.next = {
      restart: 'free-throw',
      ball: p.team,
      at: { x: FT_LINE, z: 0 },
      freeThrows: { shooter: p.id, count: count as 1 | 2 | 3, oneAndOne: false },
    };
    this.whistle(false, true);
  }

  /** Whether a man at (x, z) going (vx, vz) stops on his legs with his feet inside the lines
   *  (`outside`): toward each line no faster than he stops short of it, his plant braking all of
   *  his speed at once (body.ts lineSpeed). */
  stopsIn(p: Player, x: number, z: number, vx: number, vz: number) {
    const rx = BASE - p.radius - Math.abs(x),
      rz = SIDE - p.radius - Math.abs(z);
    return (
      rx >= 0 &&
      rz >= 0 &&
      vx * Math.sign(x) <= B.lineSpeed(p, rx, Math.abs(vz), 0, FLOOR) &&
      vz * Math.sign(z) <= B.lineSpeed(p, rz, Math.abs(vx), 0, FLOOR)
    );
  }
  /** Whether a man's feet are on or past a line: his feet reach as far out as his body. */
  outside(p: Player) {
    return Math.abs(p.x) + p.radius > BASE || Math.abs(p.z) + p.radius > SIDE;
  }
  /** The ball touched by a man (the last to touch it): in play, by a man whose feet last
   *  touched the floor out of bounds, it is out on him (`rules`). */
  private touched(slot: number) {
    const s = this.s;
    s.touch = slot;
    if (s.phase !== 'live') return;
    if (s.players[slot]?.stoodOut) s.outTouch = slot;
    // any touch of a live ball starts a stopped game clock (it stopped on a missed last free
    // throw: a tip, a fingertip, a ball off a body as much as hands on it); the shot clock waits
    // for somebody to have it
    if (!s.clockRuns) s.startedAt = s.clock;
    s.clockRuns = true;
  }
  /** The nearest spot with his feet inside the lines, as far in as a man stops (`LINE_GAP`), or
   *  `gap` in (a dribbler with the ball beside him, hoops-move.ts ballClear). */
  inside(p: Player, gap = p.radius + LINE_GAP): [number, number] {
    const ex = BASE - gap,
      ez = SIDE - gap;
    return [K.clamp(p.x, -ex, ex), K.clamp(p.z, -ez, ez)];
  }
  /** The rules that end a stretch: out of bounds, the shot clock, the five-second inbound, the
   *  ten-second backcourt count, going back over half court, contact on a drive and the end of
   *  the period. */
  private rules() {
    const s = this.s,
      b = s.ball;
    if (s.next) return;
    // the horn: the clock ran out as this tick began, so before anything that happens on it
    if (s.clock <= 0) {
      this.stamp({ t: 'buzzer' });
      s.next = null;
      return this.whistle(false, false);
    }
    if (s.phase === 'live') {
      const holder = b.controller >= 0 ? s.players[b.controller] : null,
        fouledUp = this.fouledFirst();
      // on the line is out: a man's feet reach as far out as his body (`outside`), a ball as
      // far as it is round (`outAt`, every read's too)
      // off the back of the glass or the arm behind it is out too, and up through the ring from
      // below a violation: either way the other team's ball at the end line behind it
      const behind = !holder && s.tick === s.dead && b.flight !== null,
        // touched by a man standing out of bounds (in the air off a jump from there too)
        offMan = s.outTouch >= 0 ? s.players[s.outTouch] : null;
      if (
        offMan ||
        (holder && holder.y < 0.05 && this.outside(holder)) ||
        // his dribble's bounce on or over the line is his ball out
        (holder && b.state === 'dribble' && b.y < BALL_RADIUS * 1.5 && outAt(b.x, b.z)) ||
        // a ball nobody has is out once it touches the floor with any of it on or over the line,
        // or anything round the court (the scorer's table, a bench, the stands)
        (!holder &&
          (this.floored() || (s.tick === s.off && b.flight !== null)) &&
          outAt(b.x, b.z)) ||
        behind
      ) {
        if (fouledUp) return this.shootingFoul(s.players[s.shot!.by], s.shot!, s.shot!.points);
        // the man with it put over the line by a defender's contact before he could stop: the
        // contact's foul, not his ball out (a man forced out of bounds is no violation)
        const forced = holder ? s.forced[holder.slot] : undefined;
        if (holder && forced && forced.until >= s.tick)
          return this.foul(s.players[forced.by], holder, 'personal', true, undefined, 'forced-out');
        // the ball goes to the team that didn't touch it last
        const last = offMan ?? holder ?? (s.touch >= 0 ? s.players[s.touch] : null),
          other = this.other(last ? last.team : s.possession),
          [x, z] = offMan
            ? [offMan.x, offMan.z]
            : holder
              ? [holder.x, holder.z]
              : behind
                ? [Math.sign(b.x) * BASE * 1.01, b.z]
                : [b.x, b.z];
        // a try off the back of the glass (or up through the ring) is a miss
        if (behind && s.shot && !s.shot.rim && !s.shot.free) {
          s.shot.rim = true;
          s.shot.open = false;
          this.tried({ t: 'miss', by: s.shot.by });
          s.plan = null;
          b.state = 'dead';
        }
        // a turnover when the team with the ball loses it out; a shot that goes out (off the
        // rim, blocked, or an air ball) just changes hands
        // (and nobody's off the opening tip before anyone has had it: no team control yet)
        const shotLoose = !holder && !!s.shot,
          lost = other !== s.possession && !shotLoose && !s.jumpTap;
        if (holder) this.credit(holder, T.TOV);
        else if (lost)
          if (last) this.credit(last, T.TOV);
          else if (s.possession) this.creditTeam(s.possession, T.TOV);
        this.stamp({
          t: 'out',
          by: last?.slot ?? -1,
          ball: other,
          how: offMan
            ? 'touched'
            : holder
              ? this.outside(holder)
                ? 'feet'
                : 'dribble'
              : behind
                ? 'behind'
                : 'loose',
          ...(last ? { move: last.move } : {}),
          // (where it went out, how hard he or it was going there, and how long he had had it)
          at: [Math.round(x * 100) / 100, Math.round(z * 100) / 100],
          v: Math.round((holder ? K.len(holder.vx, holder.vz) : K.len(b.vx, b.vz)) * 100) / 100,
          ...(holder ? { held: s.tick - holder.got } : {}),
          // (the man with it: where he is going and how high, and how he got it)
          ...(holder ? { ...this.bodyBook(holder), got: this.gotOf(holder) } : {}),
          // (a body he met this tick: what may have put him there)
          ...(holder && s.hits.some((h) => h.a === holder.slot || h.b === holder.slot)
            ? {
                bumped: s.hits
                  .filter((h) => h.a === holder.slot || h.b === holder.slot)
                  .map((h) => (h.a === holder.slot ? h.b : h.a))[0],
              }
            : {}),
        });
        if (lost) this.stamp({ t: 'turnover', by: holder?.slot ?? last?.slot ?? -1, kind: 'out' });
        // (out off the defense: the offense's ten-second count goes on)
        if (other === s.possession) s.countOn = true;
        // thrown in from the line it went out over: the one it (or he) is furthest onto
        s.next = {
          restart: Math.abs(x) - BASE >= Math.abs(z) - SIDE ? 'inbound-baseline' : 'inbound-side',
          ball: other,
          at: this.spotFor(other, x, z),
        };
        return this.whistle(false, true);
      }
      // the horn with a shot in the air is no violation if it hits the ring (off the glass first
      // too: it is called once the try is over without touching it)
      if (s.shotClock <= 0 && b.state !== 'shot' && b.state !== 'rim' && !s.shot?.iron) {
        if (fouledUp) return this.shootingFoul(s.players[s.shot!.by], s.shot!, s.shot!.points);
        const other = this.other(s.possession),
          // (the ball in the air or loose: the last of them to have it, the passer of a pass)
          touched = s.touch >= 0 ? s.players[s.touch] : null,
          by = holder ?? (touched?.team === s.possession ? touched : null);
        if (by) this.credit(by, T.TOV);
        else if (s.possession) this.creditTeam(s.possession, T.TOV);
        this.stamp({ t: 'turnover', by: by?.slot ?? -1, kind: 'shot-clock' });
        // the other team takes it out where the ball was (`inboundAt`)
        s.next = { ball: other, ...this.inboundAt(other, b.x, b.z) };
        return this.whistle(false, true);
      }
      if (holder && holder.team === s.possession) {
        // in the front court once both feet and the ball are (the line is the back court's); back
        // in it the moment a foot or the bounce touches the back court
        const a = s.attack[holder.team],
          bounce = b.state === 'dribble' && b.y < BALL_RADIUS * 1.5,
          front = holder.x * a - holder.radius > 0 && b.x * a > 0,
          back = holder.x * a - holder.radius <= 0 || (bounce && b.x * a <= 0);
        // ten seconds to get it over half court
        if (!front && s.poss.front < 0 && s.tick - s.poss.since > BACKCOURT_TICKS)
          return this.violation(holder, 'backcourt');
        // back over half court after his team had it in the front court
        if (back && s.poss.front >= 0 && s.frontTouch === holder.team)
          return this.violation(holder, 'backcourt');
        // the defense knocked it back over: a new ten seconds to bring it up again
        if (back && s.poss.front >= 0 && s.frontTouch !== holder.team) {
          s.poss.front = -1;
          s.poss.since = s.tick;
        }
        if (front && s.poss.front < 0) s.poss.front = s.tick;
        if (this.travelled(holder)) return this.violation(holder, 'travel');
        // five seconds holding it in the front court guarded by the same man within six feet of
        // him the whole time; a man between them means he isn't closely guarded
        const near = front && b.state === 'held' ? this.closeGuard(holder) : null;
        s.guarded = near ? (near.slot === s.guardBy ? s.guarded + 1 : 1) : 0;
        s.guardBy = near ? near.slot : -1;
        if (s.guarded > GUARDED_TICKS) return this.violation(holder, 'closely-guarded');
      } else {
        s.guarded = 0;
        s.guardBy = -1;
      }
      const lingered = this.lingered();
      if (lingered) return this.violation(lingered, 'three-seconds');
      this.referee();
      if (s.next) return;
    }
    // on a throw in, the three-second count starts once the ball is at the thrower's disposal
    // (Rule 9-9.1), from nothing: the dead ball before it ended his team's control (`whistle`)
    if (s.phase === 'set' && s.inboundAt >= 0) {
      const lingered = this.lingered();
      if (lingered) return this.violation(lingered, 'three-seconds');
    }
    // five seconds to put the ball in once it is the inbounder's at the spot
    if (
      s.phase === 'set' &&
      s.inboundAt >= 0 &&
      s.tick - s.inboundAt > INBOUND_TICKS &&
      b.holder === s.inbounder
    ) {
      const p = s.players[s.inbounder];
      return this.violation(p, 'five-seconds', this.inboundSpot());
    }
  }
  /** A violation: the ball to the other team where it happened. */
  /** A shooter fouled on his way up with the ball not yet out of his hands: the whistle came
   *  first, so nothing after it (his feet down on a line, a travel as he lands, a count, the shot
   *  clock, a tie-up) is a violation: his free throws. */
  private fouledFirst() {
    const s = this.s,
      b = s.ball;
    return (
      !!s.shot &&
      s.shot.foul >= 0 &&
      !s.ft &&
      !(b.flight && b.state === 'shot') &&
      b.controller === s.shot.by
    );
  }
  private violation(
    p: Player,
    kind:
      | 'backcourt'
      | 'five-seconds'
      | 'travel'
      | 'double-dribble'
      | 'three-seconds'
      | 'closely-guarded'
      | 'free-throw',
    at?: [number, number],
  ) {
    const s = this.s,
      other = this.other(p.team),
      [x, z] = at ?? [p.x, p.z];
    if (kind !== 'free-throw' && this.fouledFirst())
      return this.shootingFoul(s.players[s.shot!.by], s.shot!, s.shot!.points);
    this.stamp({
      t: 'turnover',
      by: p.slot,
      kind,
      move: p.move,
      ...(p.job ? { job: p.job.act.do } : {}),
      ...(kind === 'travel' && p.gather
        ? {
            steps: [p.gather.v, p.gather.path, K.speedOf(p)].map(
              (v) => Math.round(v * 100) / 100,
            ) as [number, number, number],
          }
        : {}),
    });
    this.credit(p, T.TOV);
    s.next = { ball: other, ...this.inboundAt(other, x, z) };
    this.whistle(false, true);
  }
  /**
   * A travel: holding the ball, he has spent the two steps his speed gives him (a stride lengthens
   * with speed, and the steps are counted by the ground his feet cover, not how far he ends up)
   * and then lifted his pivot foot off the spot he came down on. A shot or a pass already on its
   * way up is not a travel, nor a man in the air.
   */
  /**
   * The ground his feet may still cover with the ball in his hands before it is a travel
   * (`travelled`, every read of a move with it held: hoops-ai.ts lands): his two steps at the
   * speed he gathered it at (gathering it now, his speed now) less what they have covered since,
   * then his pivot foot's turn; with his pivot foot down, what is left of its turn.
   */
  stepsLeft(p: Player) {
    const b = this.s.ball,
      g = b.state === 'held' && b.holder === p.slot ? p.gather : null;
    if (g?.pivot) return Math.max(0, PIVOT - K.len(p.x - g.pivot[0], p.z - g.pivot[1]));
    const v = g ? g.v : K.speedOf(p);
    return Math.max(0, 2 * (STRIDE + STRIDE_PER * v) - (g?.path ?? 0)) + PIVOT;
  }
  private travelled(p: Player) {
    const s = this.s,
      g = p.gather;
    if (!g || s.ball.state !== 'held' || s.ball.holder !== p.slot) return false;
    // the ground his feet cover, step by step: walking a circle is as many steps as a line; a
    // ball caught in the air has his steps start from where he comes down. A body that ran into
    // him and moved him moved his feet with him: no step of his (contact is the referee's
    // call, `referee`), and his pivot foot goes where it put him; until he has taken out the
    // speed a contact gave him (`forced`, as a man put out of bounds is), all of his way is the
    // contact's
    const f = s.forced[p.slot],
      [sx, sz] = f && f.until >= s.tick ? [p.x - g.x, p.z - g.z] : p.shoved;
    if (p.y <= 0.05) g.path += K.len(p.x - sx - g.x, p.z - sz - g.z);
    if (g.pivot) g.pivot = [g.pivot[0] + sx, g.pivot[1] + sz];
    g.x = p.x;
    g.z = p.z;
    // (his two steps as long as the speed he gathered at makes them, never what he speeds up to
    // with it in his hands)
    if (!g.pivot && g.path > 2 * (STRIDE + STRIDE_PER * g.v)) g.pivot = [p.x, p.z];
    if (p.y > 0.05 || s.shot?.by === p.slot || s.receiver >= 0) return false;
    // his two steps are spent: the foot he came down on stays, and he may only turn on it
    return !!g.pivot && K.len(p.x - g.pivot[0], p.z - g.pivot[1]) > PIVOT;
  }
  /**
   * Three seconds: a man of the team with the ball in the front court standing in the lane under
   * the rim it attacks for more than three seconds. A shot going up clears every count, and a man
   * on his way to the rim with the ball keeps his.
   */
  /** The team in control of the ball: held, or on a pass between teammates (team control goes
   *  on through a pass; a try or a loose ball ends it). '' for nobody. */
  private controlOf() {
    const s = this.s,
      b = s.ball;
    if (b.controller >= 0) return s.players[b.controller].team;
    if (b.state === 'pass' && s.passer >= 0) return s.players[s.passer].team;
    // before a throw in, the team throwing it in (the ball is coming to it)
    return s.phase === 'set' && s.u.restart !== 'tip' ? s.u.ball : '';
  }
  /** The man with the ball going at the rim or up with it: in his shot or his finish, or on
   *  his dribble taking him nearer the rim (the three-second count's allowance). */
  goingUp(p: Player) {
    const s = this.s;
    if (s.pend?.by === p.slot || s.finish?.by === p.slot || s.shot?.by === p.slot) return true;
    if (s.ball.state !== 'dribble') return false;
    const [rx, rz] = this.rim(p.team);
    return (rx - p.x) * p.vx + (rz - p.z) * p.vz > 0;
  }
  private lingered() {
    const s = this.s,
      b = s.ball,
      holder = b.controller >= 0 ? s.players[b.controller] : null,
      // his team has the ball in its front court
      control = this.controlOf();
    let out: Player | null = null;
    for (const p of s.players) {
      const inLane = this.inLane(p.team, p.x, p.z),
        // (team control goes on through a loose ball off a fumble, a deflection or a muffed
        // pass until the other team has it; a try ends it: Rule 4-9)
        ours = control === p.team || (b.state === 'loose' && s.possession === p.team),
        counts = ours && this.inFront(p.team, b.x) && !s.shot;
      if (!inLane || !counts) {
        p.lane = 0;
        continue;
      }
      // the man with it going up with it or dribbling in at the rim: no call while he is (the
      // allowance, Rule 9-9.3), but his count goes on: past it, a pass out instead of the try
      // is the violation, the person's man as the computer's
      p.lane++;
      if (p.slot === holder?.slot && this.goingUp(p)) continue;
      if (p.lane > LANE_TICKS && !out) out = p;
    }
    return out;
  }
  /**
   * The referee sees every body that ran into another this tick (body.ts hits) and calls what
   * the rules make of it. He judges each pair of men once per stretch of contact.
   * - Body contact between the man with the ball and his defender is someone's foul by what it
   *   did (knocked off his line, the balance it cost him): the handler's (a charge) when the
   *   defender
   *   had legal guarding position (feet there, facing him, not moving into him, outside the
   *   restricted arc) and the handler ran into him; the defender's (a block) otherwise.
   * - Away from the ball, contact is a foul by what it did to the man it hit: knocked off his
   *   line or off his feet (the balance it cost him), not the bump itself. Into a man's back going
   *   for a rebound or a loose ball is over the back; a screener still moving is an illegal
   *   screen.
   * How sure he is grows with how hard it was (hoops-odds.ts whistle). Contact on a shooter is the
   * shot's (`shooting`).
   */
  private refFreeThrowEnd() {
    const { phase, ft, players, attack } = this.s;
    return phase === 'free-throw' && ft ? attack[players[ft.shooter].team] : null;
  }

  /** Where the crew works the ball from: lead on the end line, trail behind the ball, centre
   *  across the floor. */
  private crewSpots(throwEnd = this.refFreeThrowEnd()): [number, number][] {
    const s = this.s,
      b = s.ball,
      dir = s.attack[s.possession] ?? 1,
      end = H.COURT.w / 2,
      side = H.COURT.h / 2 + REF_OFF,
      bx = Math.max(-end, Math.min(end, b.x));
    // Hold an unobstructed view of the lane until the free throw is over.
    if (throwEnd)
      return [
        [throwEnd * (end + REF_OFF), throwEnd * REF_LANE],
        [throwEnd * (end - FT_LINE - REF_BACK), throwEnd * side],
        [throwEnd * (end - FT_LINE), -throwEnd * side],
      ];
    return [
      [dir * (end + REF_OFF), Math.max(-REF_LANE, Math.min(REF_LANE, b.z))],
      [Math.max(-end, Math.min(end, bx - dir * REF_BACK)), dir * side],
      [dir * (end - REF_FT), -dir * side],
    ];
  }
  /** Each official takes the nearest crew station, walking while play is stopped. */
  private officiate() {
    const s = this.s,
      throwEnd = this.refFreeThrowEnd(),
      inbound = s.phase === 'set' ? s.inboundOfficial : undefined,
      spots = this.crewSpots(throwEnd);
    let best = CREW_ORDERS[0],
      least = Infinity;
    if (!throwEnd) {
      for (const o of CREW_ORDERS) {
        let d = 0;
        for (let i = 0; i < 3; i++)
          d += K.len(s.refs[i].x - spots[o[i]][0], s.refs[i].z - spots[o[i]][1]);
        if (d < least - 1e-9) [least, best] = [d, o];
      }
    }
    const b = s.ball,
      step =
        (throwEnd || (b.state === 'dead' && !s.tip) ? H.OFFICIAL_WALK_SPEED : REF_SPEED) * TICK,
      bx = throwEnd ? throwEnd * (H.COURT.w / 2 - FT_LINE) : b.x,
      bz = throwEnd ? 0 : b.z;
    for (let i = 0; i < 3; i++) {
      const r = s.refs[i],
        administeringInbound = inbound?.slot === i ? inbound : undefined,
        delivery = administeringInbound ?? (throwEnd && i === 0 ? s.ft?.admin : undefined),
        station = administeringInbound?.station ?? spots[throwEnd ? i : best[i]],
        [tx, tz] = delivery?.pickup
          ? [r.x, r.z]
          : delivery?.fetch
            ? [b.x + b.vx * 0.15, b.z + b.vz * 0.15]
            : station,
        l = K.len(tx - r.x, tz - r.z),
        reach = delivery && delivery.feedAt < 0 && l > 2.2
          ? Math.min(REF_SPEED, 3.5) * TICK
          : step,
        k = l > reach ? reach / l : 1,
        [x0, z0] = [r.x, r.z];
      r.x += (tx - r.x) * k;
      r.z += (tz - r.z) * k;
      // he gives way to the men playing: never into one, he steps off him out of his way
      for (const p of s.players) {
        const dx = r.x - p.x,
          dz = r.z - p.z,
          gap = K.len(dx, dz),
          room = p.radius + REF_RADIUS;
        if (gap >= room) continue;
        const u = gap > 1e-6 ? 1 / gap : 0,
          [ux, uz] = u ? [dx * u, dz * u] : [Math.sign(r.x) || 1, 0];
        r.x = p.x + ux * room;
        r.z = p.z + uz * room;
      }
      r.vx = (r.x - x0) / TICK;
      r.vz = (r.z - z0) / TICK;
      // his eyes on the ball, turned to it as fast as he turns
      const inbounder = administeringInbound && !delivery?.fetch ? s.players[s.inbounder] : null;
      const pickup = delivery?.pickup?.from;
      const most = REF_TURN * TICK,
        d = K.wrap(K.heading((pickup?.[0] ?? inbounder?.x ?? bx) - r.x, (pickup?.[2] ?? inbounder?.z ?? bz) - r.z) - r.facing);
      r.facing = K.wrap(r.facing + K.clamp(d, -most, most));
      // a signal plays out; otherwise he stands or runs the floor
      r.cursor = s.tick - r.since;
      const def = H.OFFICIAL_MOVES[r.move];
      if (def.kind === 'once' && r.cursor < def.ticks) continue;
      const move = K.len(r.vx, r.vz) > REF_STILL ? 'ref-run' : 'ref-stand';
      if (move !== r.move || def.kind === 'once') this.refMove(r, move);
    }
  }
  /** An official goes into a move (`OFFICIAL_MOVES`) the way a player does (hoops-run.ts
   *  start: a new instance, blended from where he was), `aim` the way a signal that points
   *  points. */
  private refMove(r: H.Official, move: H.OfficialMove, aim: number | null = null) {
    const s = this.s;
    r.blend = K.blendFrom(r, s.tick, H.OFFICIAL_MOVES[move].blendIn);
    r.move = move;
    r.since = s.tick;
    r.cursor = 0;
    r.instance++;
    r.dir = 0;
    r.aim = aim;
  }
  /** The official nearest a spot (the one who makes a call on the ball there). */
  private refNear(x: number, z: number) {
    return this.s.refs.reduce((a, r) =>
      K.len(r.x - x, r.z - z) < K.len(a.x - x, a.z - z) ? r : a,
    );
  }
  /**
   * The officials' signals for what the game stamps: the one who had the look at a foul (`caller`,
   * `called`) signals it; the one nearest the ball a held ball, the ball out or a violation (the
   * way it goes: toward the end the team with it next attacks), a three tried and one that goes
   * in.
   */
  private signal(e: K.Unstamped<H.HoopsEvent>) {
    const s = this.s,
      b = s.ball;
    if (!s.refs.length) return;
    const near = () => this.refNear(b.x, b.z);
    if (e.t === 'foul') this.refMove(s.refs[this.caller] ?? near(), 'ref-foul');
    else if (e.t === 'held-ball') this.refMove(near(), 'ref-held-ball');
    else if (e.t === 'out') {
      const r = near();
      this.refMove(r, 'ref-point', K.heading(s.attack[e.ball] ?? 1, 0));
    } else if (e.t === 'violation' || (e.t === 'turnover' && POINTED.has(e.kind))) {
      const r = near(),
        next = s.next?.ball ?? this.other(s.possession);
      this.refMove(r, 'ref-point', K.heading((s.attack[next] ?? 1) * 1, 0));
    } else if (e.t === 'shot' && e.points === 3) {
      const by = s.players[e.by];
      this.refMove(this.refNear(by.x, by.z), 'ref-three');
    } else if (e.t === 'make' && e.points === 3) {
      const by = s.players[e.by];
      this.refMove(this.refNear(by.x, by.z), 'ref-good');
    }
  }
  /** The official who made the last call on contact (`called`, `holdSeen`): the one who signals
   *  the foul. */
  private caller = -1;
  /** Whether the officials call contact (`severity` in clear fouls' worth) by `by` on `on`:
   *  perfect officials, contact at or past their line (`CALL_LINE`) is called, whoever sees it
   *  from where; the nearest one signals it. */
  called(severity: number, on: Player, by: Player) {
    const call = severity >= CALL_LINE;
    if (call) this.caller = this.nearestRef(on, by);
    return call;
  }
  /** The official nearest the contact between two men (`caller`). */
  private nearestRef(a: Player, c: Player) {
    return this.s.refs.indexOf(this.refNear((a.x + c.x) / 2, (a.z + c.z) / 2));
  }
  /**
   * Whether the referee looks at a pair's contact now: contact that goes on tick after tick is
   * one contact, judged as it comes and again whenever it gets harder than he has judged it,
   * with the one look he has had at it (`readOf`); contact that has stopped and starts again is
   * new.
   */
  private judgeNow(pair: number, severity: number) {
    const s = this.s,
      j = s.judged[pair],
      going = !!j && j.last >= s.tick - 1;
    if (going && severity <= j.worst) {
      j.last = s.tick;
      return false;
    }
    s.judged[pair] = { last: s.tick, worst: Math.max(severity, going ? j.worst : 0) };
    return true;
  }
  /** A hold by `by` on `on` (a grab): perfect officials always see it; the nearest signals. */
  holdSeen(on: Player, by: Player) {
    this.caller = this.nearestRef(on, by);
    return true;
  }
  /** Whether the officials call such contact, as a read has it: the same line (`called`). */
  callChance(severity: number, _on: Player, _by: Player) {
    return severity >= CALL_LINE ? 1 : 0;
  }
  private referee() {
    const s = this.s,
      shot = s.shot,
      b = s.ball,
      // a shooter who has let it go is an airborne shooter until he is down: the contact of his
      // landing is still his shot's, even after it has gone in
      air =
        shot &&
        !s.ft &&
        !shot.void &&
        shot.foul < 0 &&
        b.holder !== shot.by &&
        (!shot.landed || shot.down === s.tick)
          ? s.players[shot.by]
          : null,
      madeIt = !!air && s.next?.restart === 'after-make' && s.made?.by === air.slot;
    if (s.next && !madeIt) return;
    // after a shooting foul only the try plays out: nothing more is judged until the ball is dead
    if (shot && shot.foul >= 0) return;
    const shooter = shot && !b.flight ? shot.by : -1,
      holder = b.controller >= 0 && !b.flight ? s.players[b.controller] : null,
      control = this.controlOf(),
      loose = !holder && (b.state === 'rim' || b.state === 'loose' || b.state === 'shot');
    for (const h of s.hits) {
      const a = s.players[h.a],
        c = s.players[h.b],
        pair = Math.min(h.a, h.b) * 16 + Math.max(h.a, h.b);
      if (a.team === c.team) continue;
      if (madeIt && a !== air && c !== air) continue;
      // a shooter on his way up is judged here only as the man with the ball (block or charge);
      // a hand or a body into him is `shooting`'s
      if ((h.a === shooter || h.b === shooter) && !(holder && holder.slot === shooter)) continue;
      // how each was moving into the other just before
      const nx = c.x - a.x,
        nz = c.z - a.z,
        l = K.len(nx, nz) || 1,
        aIn = (h.va[0] * nx + h.va[1] * nz) / l,
        cIn = -(h.vc[0] * nx + h.vc[1] * nz) / l,
        // what it did to him: the balance it cost him, in clear fouls' worth
        lossOf = (p: Player) => (p === a ? h.lossA : h.lossB) / CLEAR_LOSS;
      let [mover, other] = aIn >= cIn ? [a, c] : [c, a],
        owned = false;
      if (air && (air === a || air === c)) {
        // the airborne shooter coming down: into a man who had his spot it is a player-control
        // foul (no basket); a man who came into him is the shooting foul's (`shooting`)
        if (mover !== air) continue;
        const d = air === a ? c : a;
        if (!this.guarding(d, air, d === a ? h.va : h.vc)) {
          // a man who wasn't set under him before he went up: the block, on his shot
          const hurt = lossOf(air);
          if (hurt <= 0 || !this.judgeNow(pair, hurt)) continue;
          if (this.called(hurt, air, d) && shot!.foul < 0) this.callShootingFoul(d, air);
          continue;
        }
        const hurt = lossOf(d);
        if (hurt <= 0 || !this.judgeNow(pair, hurt)) continue;
        if (!this.called(hurt, d, air)) continue;
        return this.playerControl(air, d);
      }
      if (holder && (holder === a || holder === c)) {
        // a bump that does nothing to the man it hit is play on; one that moves him off his path
        // or his pace is judged on who had the right to the spot
        const d = holder === a ? c : a,
          dv = d === a ? h.va : h.vc,
          // (a man with his back to him, not coming back into him, has his spot: run up from
          // behind, the contact is the man with the ball's, `behindHim`)
          legal = this.behindHim(d, holder, dv) || this.guarding(d, holder, dv);
        const hurt = legal && mover === holder ? lossOf(d) : lossOf(holder),
          // (a bump is play on: only contact that puts the man it hit off his feet is a block
          // or a charge, unless it meets a man on his way up to shoot)
          hit = legal && mover === holder ? d : holder;
        if (hit.balance >= B.STUMBLE && !this.inShot(holder)) continue;
        if (hurt <= 0 || !this.judgeNow(pair, hurt)) continue;
        if (legal && mover === holder) {
          if (!this.called(hurt, d, holder)) continue;
          return this.charge(holder, d);
        }
        if (!this.called(hurt, holder, d)) continue;
        // a block on a man on his way up to shoot: he shoots free throws, or one after a make
        if (this.inShot(holder)) {
          this.callShootingFoul(d, holder);
          continue;
        }
        return this.foul(d, holder, 'personal', true, undefined, 'block', {
          set: legal,
          into: d === a ? aIn : cIn,
          mover: mover === holder ? 'holder' : 'defender',
        });
      }
      // going for a ball nobody has: the man nearer where it comes down with the other at his back
      // has the spot (a box out, inside position), and only the man behind can foul him, by
      // moving him off it; side by side, the man who moved into the other
      if (loose) {
        const [lx, lz] =
            b.state === 'loose'
              ? [b.landX ?? b.x, b.landZ ?? b.z]
              : b.state === 'shot'
                ? this.rim(s.possession)
                : [b.x, b.z],
          front = K.len(a.x - lx, a.z - lz) <= K.len(c.x - lx, c.z - lz) ? a : c,
          back = front === a ? c : a;
        if (
          Math.abs(K.wrap(K.heading(back.x - front.x, back.z - front.z) - front.facing)) >
          K.PI / 2
        ) {
          mover = back;
          other = front;
          owned = true;
        }
      }
      // away from the ball a defender has his spot only set in it (`guarding`): one still moving
      // up into a man of the team with the ball gave him no time or distance to stop, so the
      // contact is his, however fast the other was going
      if (control && !loose && mover.team === control && other.team !== control) {
        if (this.upInto(other, other === a ? h.va : h.vc, mover.x, mover.z) >= GUARD_DRIFT)
          [mover, other] = [other, mover];
      }
      const hurt = lossOf(other);
      if (hurt <= 0) continue;
      // running into a man is play on unless it puts him off his feet, going for a ball nobody
      // has too: a box out, a crasher meeting it and the shoving under the rim are the game's;
      // only knocking a man off his feet (over the back, a push from behind) is a foul. His hands
      // on a man are a reach's or a grab's (`contact`)
      if (other.balance >= B.STUMBLE) continue;
      if (!this.judgeNow(pair, hurt)) continue;
      // off the ball (neither man has it or is going for it: a cut, a screen, two men fighting
      // for their spots) it is play on, the two of them keeping their space; only a blow far
      // past a foul is called, the flagrant
      if (!this.onTheBall(mover, loose) && !this.onTheBall(other, loose)) {
        if (hurt >= FLAGRANT && this.called(hurt, other, mover))
          return this.flagrant(mover, other, hurt >= 2 * FLAGRANT);
        continue;
      }
      // both into each other with nobody's spot to keep, and both hurt by it: a double foul
      // when the whistle catches both. What the other man did to him is his share of the
      // closing: coming in slower, less of the knock is his doing.
      const share = Math.min(aIn, cIn) / Math.max(aIn, cIn, 1e-6),
        hurtBack = lossOf(mover) * share,
        both = !control && !owned && Math.min(aIn, cIn) > GUARD_DRIFT && hurtBack > 0;
      const called = this.called(hurt, other, mover);
      if (both && this.called(hurtBack, mover, other)) {
        if (called) return this.doubleFoul(mover, other);
        [mover, other] = [other, mover];
      } else if (!called) continue;
      // far past a foul and no play on the ball: flagrant
      const hard = lossOf(other);
      if (hard >= FLAGRANT && !this.onTheBall(mover, loose))
        return this.flagrant(mover, other, hard >= 2 * FLAGRANT);
      if (mover.move === 'set-screen' && mover.team === s.possession)
        return this.foul(mover, other, 'offensive', true, 'illegal-screen');
      // a foul by the team in control of the ball (held, or on a pass) is a team-control foul:
      // the ball goes over
      if (control && mover.team === control) return this.foul(mover, other, 'offensive', true);
      // over the back: into a man facing away from him, going for the ball
      const back =
        Math.abs(K.wrap(other.facing - K.heading(other.x - mover.x, other.z - mover.z))) < 1.2;
      return this.foul(
        mover,
        other,
        loose && back ? 'loose-ball' : 'personal',
        true,
        undefined,
        'bump',
      );
    }
  }

  /**
   * A defender in legal guarding position on a man as the bodies meet, the way the referee sees
   * it: in front of him and square to him, or standing where he is (a man who got to his spot
   * first is entitled to it), not moving up into him (`upInto`: sliding sideways or back to stay
   * in front is his right, wherever on his body the man meets him), on his feet or straight up
   * off them; on a man in the air, standing where he stood when the man left the floor
   * (`legalGuard`).
   */
  private guarding(d: Player, p: Player, v: [number, number]) {
    const sh = this.s.shot;
    let before = true;
    if (sh && sh.by === p.slot && p.y > 0.05) {
      const i = sh.spots.indexOf(d.slot);
      before =
        i >= 0 && i % 3 === 0 && K.len(sh.spots[i + 1] - d.x, sh.spots[i + 2] - d.z) < d.radius;
    }
    // (off the floor straight up from a spot he had, not into him, he keeps it: verticality)
    return this.legalGuard(d, p, d.x, d.z, this.setFor(d, v, p.x, p.z) && before);
  }
  /** Whether `p` came up behind `d` (Rule 4-37, contact from behind: the man behind is
   *  responsible): `d` with his back to him, not moving back into him going at `v`. */
  behindHim(d: Player, p: Player, v: [number, number]) {
    return (
      Math.abs(K.wrap(d.facing - K.heading(p.x - d.x, p.z - d.z))) > Math.PI / 2 &&
      this.upInto(d, v, p.x, p.z) <= 0
    );
  }
  /** Set as the referee sees it (`guarding`): square to the man's body at (hx, hz) or standing,
   *  and not stepping up into him going at `v`. What every forecast of a charge reads too. */
  setFor(d: Player, v: [number, number], hx: number, hz: number) {
    const facing =
      Math.abs(K.wrap(d.facing - K.heading(hx - d.x, hz - d.z))) < GUARD_ANGLE ||
      K.speedOf(d) < GUARD_DRIFT;
    return facing && this.upInto(d, v, hx, hz) < GUARD_DRIFT;
  }
  /**
   * Whether `o`, gone to (x, z) to meet `p` as a help man goes (hoops-ai.ts man), is set for the
   * charge when `p` gets there, rated: his run there (body.ts timeTo) beats the driver's by a
   * reaction of his, time to be there stopped and square. Nothing is played forward.
   */
  setWhenMet(p: Player, o: Player, x: number, z: number, load = p.load ?? 1) {
    return B.timeTo(o, x, z, false) + B.reactionOf(o) <= B.timeTo(p, x, z, false, load);
  }
  /** How fast a defender was stepping up into a man at (hx, hz) (m/s), going at `v` just before
   *  the bodies met: his speed toward the man, the way the rule reads moving into him. Sideways
   *  and back are his to move in, and so is running alongside a man who comes over into him:
   *  only closing on the man is moving into him, whichever way he faces. */
  upInto(d: Player, v: [number, number], hx: number, hz: number) {
    const l = K.len(hx - d.x, hz - d.z) || 1;
    return Math.max(0, (v[0] * (hx - d.x) + v[1] * (hz - d.z)) / l);
  }
  /**
   * Legal guarding position, the referee's call and every forecast of it alike: set (`set`:
   * square to the man or standing, not moving into him, there before a man in the air left the
   * floor; up in the air straight from that spot too) and, for a help man (a secondary defender:
   * not the man's own), with no part of his feet in the restricted area: a help man can't slide
   * under a man at the rim to take a charge. A help man up in the air straight from a set spot to
   * block the man's shot keeps his spot inside it too, and going straight back up with his own
   * team's miss a man has no secondary defenders (`boarder`).
   */
  legalGuard(d: Player, p: Player, x: number, z: number, set: boolean) {
    if (!set) return false;
    if (AI.manOf(this, d)?.slot === p.slot || this.s.boarder === p.slot) return true;
    if (this.s.shot?.by === p.slot && d.y > 0.05) return true;
    return !this.inRestricted(p.team, x, z, d.radius);
  }
  /** Whether any part of a man's feet (out to `reach` from where he stands) is in the restricted
   *  area under the rim a team attacks: the arc, then straight back to the backboard's face. */
  inRestricted(team: string, x: number, z: number, reach: number) {
    const [rx, rz] = this.rim(team),
      sx = Math.sign(rx),
      back = (x - rx) * sx;
    if (back <= 0) return K.len(x - rx, z - rz) - reach <= RESTRICTED;
    return back - reach <= HB.BOARD_GAP && Math.abs(z - rz) - reach <= RESTRICTED;
  }
  /** A charge: the man who took it goes down with it if he was square to the contact, the man
   *  who ran into him stumbles; the ball goes over. */
  private charge(p: Player, d: Player) {
    const s = this.s;
    if (K.aligned(d, p, MOVES['take-charge'].align!)) {
      K.start(d, MOVES, 'take-charge', s.tick, { partner: p.slot, force: true });
      K.start(p, MOVES, 'charge', s.tick, { partner: d.slot, force: true });
    } else K.start(p, MOVES, 'stumble', s.tick, { force: true });
    return this.foul(p, d, 'offensive', false, 'charge');
  }
  /**
   * An airborne shooter's player-control foul: no basket and no try. A basket that already went
   * in is waved off: its points and its line in the book come back out.
   */
  private playerControl(p: Player, d: Player) {
    const s = this.s,
      shot = s.shot!;
    shot.void = true;
    shot.tried = null;
    if (shot.make && s.made?.by === p.slot) {
      s.score[p.team] -= shot.points;
      this.credit(p, T.PTS, -shot.points);
      this.credit(p, T.FGM, -1);
      this.credit(p, T.FGA, -1);
      if (shot.points === 3) {
        this.credit(p, T.TPM, -1);
        this.credit(p, T.TPA, -1);
      }
      if (shot.assist >= 0) this.credit(s.players[shot.assist], T.AST, -1);
      this.stamp({ t: 'no-basket', by: p.slot });
      shot.make = false;
      s.made = null;
      s.next = null;
      s.phase = 'live';
    }
    return this.charge(p, d);
  }

  /**
   * Whether a man is in the play, so contact on him off the ball changes it: a man who could get a
   * hand on the ball (or where a miss or a loose ball comes down) by the time it can next be
   * played, a reaction on from there, his legs as they are (body.ts coverIn); or the man a pass
   * is going to. A teammate of the man with the ball is in it only as the man it is thrown to:
   * standing near the ball another man has (a rebounder's outlet man) is not playing it. Anyone
   * else is away from the play: contact on him is incidental unless it puts him off his feet (a
   * man cutting or screening included).
   */
  private inThePlay(p: Player) {
    const s = this.s,
      b = s.ball;
    if (s.phase !== 'live') return false;
    const react = B.reactionOf(p),
      gets = (x: number, z: number, t: number) => B.gapIn(p, x, z, t + react) <= p.arm;
    if (b.state === 'shot' || b.state === 'rim' || b.state === 'loose') {
      const [x, z] =
          b.landX !== undefined && b.state === 'loose'
            ? [b.landX, b.landZ!]
            : this.rim(s.possession),
        down = s.plan && s.plan.rim >= s.tick ? (s.plan.rim - s.tick) * TICK : 0;
      return gets(x, z, down) || gets(b.x, b.z, 0);
    }
    // a ball a man has: one of his teammates gets it only by a pass to him (the receiver),
    // never by being near it
    const c = b.controller >= 0 ? s.players[b.controller] : null;
    if (c && c.team === p.team && c !== p) return s.receiver === p.slot;
    return s.receiver === p.slot || gets(b.x, b.z, 0);
  }

  /** The ball is dead. The game clock stops unless this restart lets it run. */
  private whistle(clockRuns: boolean, blow: boolean) {
    const s = this.s;
    // stopped right after a touch started it in the last 59.9 seconds: at least 0.3 seconds
    // come off (Rule 5-10.2.d)
    if (!clockRuns && s.clockRuns && s.startedAt >= 0 && s.startedAt < LAST_MINUTE) {
      const least = s.startedAt - K.ticksOf(TAP_ONLY);
      if (s.clock > least) s.clock = Math.max(0, least);
    }
    if (!clockRuns) s.startedAt = -1;
    s.phase = 'whistle';
    s.bufferedActions = {};
    // a dead ball ends team control: every three-second count starts again from nothing
    for (const p of s.players) p.lane = 0;
    s.clockRuns = clockRuns;
    s.shotClockRuns = false;
    s.end = s.tick + AFTER_WHISTLE;
    if (blow) this.stamp({ t: 'whistle' });
    if (!s.ball.flight) s.ball.state = 'dead';
    // a shot still in his hands never goes up: if he was fouled on the way up, his free throws
    // (the foul came first)
    if (s.shot && !(s.ball.flight && s.ball.state === 'shot') && !s.ft && !this.upAfterMake()) {
      const shot = s.shot;
      if (shot.foul >= 0 && s.next?.restart !== 'free-throw')
        return this.shootingFoul(s.players[shot.by], shot, shot.points);
      s.shot = null;
    }
  }

  /** A try still up: in the air off his hand, the whistle waiting on it. */
  private tryUp() {
    const b = this.s.ball;
    return !!b.flight && b.state === 'shot';
  }
  /**
   * The period over: the horn gone and its last try down, so the score it ends on is the one
   * its men react to. Seen the first tick it is, when the stretch gives them their moment
   * before it ends (`AFTER_WHISTLE`).
   */
  private periodOver() {
    const s = this.s;
    if (s.next || s.clock > 0 || this.tryUp()) return false;
    if (s.overAt < 0) {
      s.overAt = s.tick;
      if (s.phase === 'whistle') s.end = Math.max(s.end, s.tick + AFTER_WHISTLE);
    }
    return true;
  }
  /** A shooter whose basket went in still in the air from his shot: an airborne shooter until
   *  he is down, so the contact of his landing is judged (`referee`, `shooting`) though the ball
   *  is dead. */
  private upAfterMake() {
    const s = this.s,
      shot = s.shot;
    return (
      !!shot &&
      !s.ft &&
      shot.make &&
      !shot.void &&
      !shot.landed &&
      s.made?.by === shot.by &&
      s.next?.restart === 'after-make' &&
      s.ball.holder !== shot.by
    );
  }

  private settle() {
    const s = this.s,
      helping = this.helpUp(),
      greeting = this.moment(),
      // a timeout or the end of a period (its last try down): everyone walks to his bench
      bench = !!s.timeout || this.periodOver();
    // after a make the team taking it out goes about it from the make: the first of them to the
    // ball (`takesOut`, as the restart picks him) to it, the point guard back toward the end line
    // for the throw, the rest up the floor to their spots in the next set (hoops-ai.ts nextSpot)
    const taking = !bench && s.next?.restart === 'after-make' ? s.next.ball : null,
      out = taking ? this.takesOut(this.team(taking), s.ball.x, s.ball.z) : null;
    for (const p of s.players) {
      if (p.up && finishFlight(p.move)) continue;
      if (!K.free(p, MOVES) || GROUNDED.includes(p.move) || helping.has(p.slot)) continue;
      if (greeting.has(p.slot)) continue;
      if (p.team === taking && p !== out && p.spot === 1) {
        const a = s.attack[p.team],
          [x, z] = [-a * (BASE + 0.5) + a * 3.5, 0];
        p.open = [x, z];
        steer(this.floor, p, x, z, p.top, K.heading(-a * BASE - p.x, -p.z));
        if (MOVES[p.move].kind === 'loop') this.locomotion(p);
        continue;
      }
      if (p === out) {
        walkOut(
          this.floor,
          p,
          s.ball.x,
          s.ball.z,
          this.inboundPace(p, K.len(s.ball.x - p.x, s.ball.z - p.z)),
          K.heading(s.ball.x - p.x, s.ball.z - p.z),
        );
        if (MOVES[p.move].kind === 'loop') this.locomotion(p);
        continue;
      }
      if (p.team === taking) {
        const [x, z] = AI.nextSpot(this, p);
        steer(this.floor, p, x, z, MOVES['jog-back'].cycleSpeed!);
        if (MOVES[p.move].kind === 'loop') this.locomotion(p);
        continue;
      }
      // back on defense after a make, to where he meets his man's way up the floor (the first spot
      // on it he gets to ahead of him), at a jog; walking to the bench at a walk; otherwise he stops
      const scored = s.next?.restart === 'after-make' && p.team !== s.next.ball,
        m = p.mark >= 0 ? s.players[p.mark] : null;
      let gait = '';
      if (bench) {
        gait = 'walk-to-bench';
        steer(
          this.floor,
          p,
          -s.attack[p.team] * BENCH_X,
          -SIDE - BENCH_OFF,
          MOVES[gait].cycleSpeed!,
        );
      } else if (scored && m) {
        gait = 'jog-back';
        const [rx, rz] = this.rim(m.team),
          [x, z] = AI.meetDrive(this, p, m, rx, rz);
        steer(this.floor, p, x, z, MOVES[gait].cycleSpeed!);
      } else steer(this.floor, p, p.x, p.z, 0);
      if (MOVES[p.move].kind !== 'loop') continue;
      if (gait && K.speedOf(p) > GAITS.min) K.start(p, MOVES, gait, s.tick);
      else this.locomotion(p);
    }
  }
  /**
   * The moment at a dead ball. At the final horn the winners celebrate (big after a close one)
   * and the losers hang their heads. After a made basket the scorer has his: big for a late one
   * that tied it or put his team ahead, a celebration for an and-one or a dunk, a point to the
   * bench for a three; and the nearest teammate comes over to meet him (a chest bump after an
   * and-one, a high five otherwise). Returns the men greeting him, steered here.
   */
  private moment() {
    const s = this.s,
      greeting = new Set<number>();
    const home = s.score[s.u.home] ?? 0,
      away = s.score[this.other(s.u.home)] ?? 0;
    if (this.periodOver() && s.period >= 2 && home !== away) {
      const won = home > away ? s.u.home : this.other(s.u.home),
        close = Math.abs(home - away) <= CLOSE_GAME;
      for (const p of s.players) {
        if (!K.free(p, MOVES) || p.y > 0.05 || GROUNDED.includes(p.move)) continue;
        const mv = p.team === won ? (close ? 'celebrate-big' : 'celebrate') : 'dejected';
        if (MOVES[p.move].kind === 'loop') K.start(p, MOVES, mv, s.tick);
      }
      return greeting;
    }
    const m = s.made;
    if (!m || !m.kind || s.next?.restart !== 'after-make' || s.tick - m.tick > MOMENT)
      return greeting;
    const by = s.players[m.by];
    if (!m.shown && K.free(by, MOVES) && by.y < 0.05 && MOVES[by.move].kind === 'loop') {
      m.shown = true;
      K.start(
        by,
        MOVES,
        m.kind === 'big' ? 'celebrate-big' : m.kind === 'three' ? 'point-to-bench' : 'celebrate',
        s.tick,
      );
    }
    if (m.kind === 'three') return greeting;
    const mate = this.team(by.team)
      .filter((o) => o !== by && K.free(o, MOVES) && o.y < 0.05 && !GROUNDED.includes(o.move))
      .sort((a, c) => K.len(a.x - by.x, a.z - by.z) - K.len(c.x - by.x, c.z - by.z))[0];
    if (!mate || K.len(mate.x - by.x, mate.z - by.z) > GREET_RANGE) return greeting;
    const mv = m.kind === 'and-one' ? 'chest-bump' : 'high-five',
      al = MOVES[mv].align!;
    greeting.add(mate.slot);
    if (K.aligned(mate, by, al) && K.free(by, MOVES)) {
      K.start(mate, MOVES, mv, s.tick, { partner: by.slot });
      K.start(by, MOVES, mv, s.tick, { partner: mate.slot, force: true });
      s.made = null;
      return greeting;
    }
    const face = K.heading(by.x - mate.x, by.z - mate.z),
      [x, z] = K.alignSpot(by, al, face);
    steer(this.floor, mate, x, z, mate.top * 0.5, face);
    if (MOVES[mate.move].kind === 'loop') this.locomotion(mate);
    return greeting;
  }

  /** At a dead ball a man down on the floor waits for the nearest teammate on his feet, who
   *  comes over and pulls him up. */
  private helpUp() {
    const s = this.s,
      helping = new Set<number>();
    for (const down of s.players) {
      if (down.move !== 'on-floor') continue;
      const mate = this.team(down.team)
        .filter((o) => o !== down && K.free(o, MOVES) && !GROUNDED.includes(o.move))
        .sort((a, c) => K.len(a.x - down.x, a.z - down.z) - K.len(c.x - down.x, c.z - down.z))[0];
      if (!mate) continue;
      helping.add(mate.slot);
      const al = MOVES['help-up'].align!;
      if (K.aligned(mate, down, al)) {
        K.start(mate, MOVES, 'help-up', s.tick, { partner: down.slot });
        K.start(down, MOVES, 'helped-up', s.tick, { partner: mate.slot, force: true });
        continue;
      }
      const face = K.heading(down.x - mate.x, down.z - mate.z),
        [x, z] = K.alignSpot(down, al, face);
      steer(this.floor, mate, x, z, mate.top * 0.5, face);
      if (MOVES[mate.move].kind === 'loop') this.locomotion(mate);
    }
    return helping;
  }

  /** How a block came (for the book): off `off` of the man's, his move, the ball's height, how
   *  far out from the rim and how long after it left the hand. */
  private blockHow(off: string, d: Player, p: Player) {
    const b = this.s.ball,
      [rx, rz] = this.rim(p.team),
      r2 = (v: number) => Math.round(v * 100) / 100;
    return {
      off,
      move: d.move,
      y: r2(b.y),
      out: r2(K.len(b.x - rx, b.z - rz)),
      after: b.flight ? r2((this.s.tick - b.flight.start) * TICK) : 0,
    };
  }
  /** A shot that missed or was blocked: in the book now if the shooter is down, otherwise once
   *  he lands (a foul on him first takes it out; `book`). */
  private tried(t: NonNullable<Shot['tried']>) {
    const shot = this.s.shot!;
    shot.tried = t;
    if (shot.landed && this.s.tick > shot.down) this.book();
  }
  /** The shooter is still in his shot: holding it, or up off the floor. */
  private airborne(p: Player) {
    return this.s.ball.holder === p.slot || p.y > 0.05;
  }
  /** Puts a missed or blocked try in the book: the try, and the block. */
  private book() {
    const s = this.s,
      shot = s.shot,
      t = shot?.tried;
    if (!shot || !t) return;
    shot.tried = null;
    shot.booked = true;
    const p = s.players[shot.by];
    this.credit(p, T.FGA);
    if (shot.points === 3) this.credit(p, T.TPA);
    if (t.t === 'block') {
      this.credit(s.players[t.by], T.BLK);
      this.stamp({ t: 'block', by: t.by, on: p.slot, ...(t.how ? { how: t.how } : {}) });
    } else this.stamp({ t: t.t, by: p.slot });
  }
  /** A line for the book alone (`up`, `flight`): nothing happens with it, so it never books a
   *  try early or moves a referee. */
  private note(e: K.Unstamped<H.HoopsEvent>) {
    super.stamp(e);
  }
  /** Anything that happens after a try is in the air goes in the book after it. */
  protected override stamp(e: K.Unstamped<H.HoopsEvent>) {
    if (this.s.shot?.tried) this.book();
    super.stamp(e);
    this.signal(e);
  }

  credit(p: Player, slot: number, n = 1) {
    this.s.credits.push([p.id, slot, n]);
  }
  /** A team stat no one man is credited with: the box score's team line. */
  creditTeam(team: string, slot: number, n = 1) {
    this.s.teamCredits.push([team, slot, n]);
  }
  event(e: Parameters<HoopsLive['stamp']>[0]) {
    this.stamp(e);
  }

  /**
   * Whether substitutes may come in at the dead ball a stretch ends on (Rule 3-6): any dead ball
   * with the clock stopped, but not after a made field goal (the clock runs on it, and in the
   * last minute it stops only for the clock); after a made last free throw they may. On free
   * throws for a personal foul, only before the last of them (one alone is its own last); on a
   * technical's or a flagrant's, before the first.
   */
  private subsNow(next: H.StretchResult['next']) {
    if (!next) return false;
    if (next.restart === 'after-make') return this.s.ftMade;
    const ft = next.freeThrows;
    if (next.restart === 'free-throw' && ft) return !!ft.then || ft.count === 1;
    return true;
  }
  private finish() {
    this.book();
    const s = this.s,
      next = s.next,
      // the ball never came in: the count stands where it started
      thrown = s.phase !== 'set';
    s.phase = 'over';
    // a tap off the opening tip that no one took before the ball went dead (out of bounds, a
    // whistle): the team given the ball is the first to have it, and the other gets the arrow
    // (a held ball before the arrow is set is jumped again, and nobody has had it yet)
    if (s.jumpTap && next && next.restart !== 'tip') {
      s.jumpTap = false;
      s.tipped = next.ball;
    }
    // the shot clock the next stretch starts with: a full one for a new possession (20 when the
    // team that gets it throws in from its front court: the other team's violation or control
    // foul there), at least 20 after a defensive foul in the front court, 20 off the ring there,
    // otherwise what was left
    let shotClock = K.secondsOf(s.shotClock);
    const thrownIn = next?.restart === 'inbound-side' || next?.restart === 'inbound-baseline';
    if (!next || next.restart === 'after-make') shotClock = H.SHOT_CLOCK;
    else if (next.ball !== s.possession)
      shotClock = thrownIn && next.at.x < BASE ? FRONT_CLOCK : H.SHOT_CLOCK;
    else if (next.restart === 'inbound-side' || next.restart === 'inbound-baseline') {
      // a try that hit the ring and nobody had since (out off the defense, a held ball with the
      // arrow theirs, the defense's foul in the scramble): the shooting team keeps it with 20, as
      // off an offensive rebound (a full clock thrown in from its back court)
      if (s.shot?.iron) shotClock = next.at.x < BASE ? ORB_CLOCK : H.SHOT_CLOCK;
      else if (s.fouled && s.fouled !== next.ball)
        shotClock = next.at.x < BASE ? Math.max(shotClock, FOUL_CLOCK) : H.SHOT_CLOCK;
    }
    // the ten-second count goes on when the same team throws in again in its own backcourt
    // before it got the ball over, only when the defense put it out or the offense kept it on a
    // held ball (`countOn`); every other stoppage, and any timeout it takes, starts a new one
    // (Rule 9-10)
    const back =
      next &&
      next.ball === s.possession &&
      next.restart !== 'after-make' &&
      s.poss.front < 0 &&
      next.at.x > BASE &&
      s.countOn &&
      !s.timeout
        ? thrown
          ? K.secondsOf(s.tick - s.poss.since)
          : (s.u.backcourt ?? 0)
        : 0;
    this.result = {
      credits: s.credits,
      teamCredits: s.teamCredits,
      seconds: Math.round(K.secondsOf(s.startClock - s.clock) * 10) / 10,
      energy: Object.fromEntries(s.players.map((p) => [p.id, p.energy])),
      next,
      after: {
        period: s.period,
        clock: K.secondsOf(s.clock),
        clockRuns: s.clockRuns,
        shotClock,
        backcourt: back,
        score: { ...s.score },
        teamFouls: { ...s.teamFouls },
        fouls: Object.fromEntries(s.players.map((p) => [p.id, p.fouls])),
        flagrants: Object.fromEntries(s.players.map((p) => [p.id, p.flagrants])),
      },
      last: { frame: this.frame(), bodies: structuredClone(s.players) },
      periodOver: s.clock <= 0,
      timeout: s.timeout || this.deadBallTimeout(next),
      tip: s.tipped,
      arrowed: s.arrowed,
      subs: this.subsNow(next),
      ...AI.nextCalls(this, next),
    };
  }

  // -------------------------------------------------------------------------------------------
  // Frames

  protected frame(): H.HoopsFrame {
    const s = this.s,
      b = s.ball,
      action = this.activeBallAction(),
      handContact = s.handContact && s.tick - s.handContact.at < 6 ? s.handContact : undefined;
    return {
      tick: s.tick,
      clock: K.secondsOf(s.clock),
      players: s.players.map((p) => {
        const dribble = b.controller === p.slot && b.state === 'dribble' ? p.dribble : null,
          cut =
            dribble &&
            (dribblePlantOf(p, b.controller)?.exit ??
              (p.pushOff && p.cutToInstance === p.instance ? p.cutTo : null));
        return {
          ...K.frameOf<H.HoopsMove>(p, b),
          fouls: p.fouls,
          ...(p.finishTake && p.finishTake.instance === p.instance
            ? { finishVariant: p.finishTake.variant, finishHand: p.finishTake.hand }
            : {}),
          energy: Math.round(p.energy * 100) / 100,
          ...((p.move === 'absorb-bump' || p.move === 'body-up') &&
          p.driveReaction?.since === p.since
            ? { driveReaction: p.driveReaction }
            : {}),
          dribble: dribble ? { ...dribble } : null,
          ...(cut ? { cut: { x: cut[0], z: cut[1] } } : {}),
        };
      }),
      officials: s.refs.map((r) => ({
        x: r.x,
        z: r.z,
        facing: r.facing,
        vx: r.vx,
        vz: r.vz,
        move: r.move,
        since: r.since,
        cursor: r.cursor,
        instance: r.instance,
        blend: r.blend && { ...r.blend },
        dir: r.dir,
        aim: r.aim,
      })),
      ball: K.ballFrame<H.HoopsBallFrame['state']>(b),
      ...(s.phase === 'free-throw' && s.ft
        ? {
            freeThrow: {
              shooter: s.ft.shooter,
              receivedAt: s.ft.receivedAt,
              ...(s.ft.admin && !s.ft.admin.fetch
                ? { official: {
                    slot: 0,
                    feedAt: s.ft.admin.feedAt,
                    pickupAt: s.ft.admin.pickup?.at,
                    arrivesAt: s.ft.toss >= 0 ? s.ft.toss : undefined,
                  } }
                : {}),
            },
          }
        : {}),
      ...(action ? { action } : {}),
      ...(handContact ? { handContact } : {}),
      ...(s.contacts.active.length && s.phase === 'live'
        ? { contacts: s.contacts.active.map((pair) => ({ ...pair })) }
        : {}),
      phase: s.phase,
      possession: b.controller >= 0 || b.holder >= 0 ? s.possession : '',
      control: this.controlOf(),
      shooting: s.shot && b.state === 'shot' ? s.players[s.shot.by].team : '',
      shooter: s.shot && b.state === 'shot' ? s.shot.by : -1,
      attack: { ...s.attack },
      shotClock: K.secondsOf(s.shotClock),
      period: s.period,
      score: { ...s.score },
      teamFouls: { ...s.teamFouls },
      // the meter shows until a moment after the release, so its grade can be read
      meter:
        s.meter && (s.meter.at < 0 || s.tick - s.meter.at < GRADE_SHOWN) ? { ...s.meter } : null,
      inbound:
        s.phase === 'set' && s.inbounder >= 0
          ? {
              by: s.inbounder,
              count: s.inboundAt,
              ...(s.inboundOfficial && {
                official: {
                  slot: s.inboundOfficial.slot,
                  feedAt: s.inboundOfficial.feedAt,
                  collecting: s.inboundOfficial.fetch,
                  pickupAt: s.inboundOfficial.pickup?.at,
                  arrivesAt: s.inboundOfficial.feedAt < 0
                    ? undefined
                    : s.inboundOfficial.feedAt + H.INBOUND_HANDOVER_TICKS,
                },
              }),
            }
          : null,
      // (shared: a call replaces them, hoops-controls.ts call)
      calls: s.u.calls,
      stats: {
        startTick: s.u.tick,
        seconds: K.secondsOf(s.startClock - s.clock),
        credits: s.credits.slice(),
        teamCredits: s.teamCredits.slice(),
      },
    };
  }
}

/** The engine's own tick, as the class has it. */
const tickOf = HoopsLive.prototype.step;
/**
 * The warm-up: a throwaway copy of the first stretch played on an engine of its own for
 * `WARM_TICKS`, as the stretch begins and before its first tick, so the first time every read
 * runs is here and not on a tick of the game. It leaves the real stretch as it was given.
 */
function warmUp(setup: H.StretchSetup) {
  const w = new HoopsLive();
  w.start(structuredClone(setup));
  for (let i = 0; i < WARM_TICKS && !w.result; i++) tickOf.call(w, []);
}

/** A man's dribble at the speed he is going (hoops-ball.ts dribbleOf), from his own hand's
 *  height: pounded in the protecting dribble (`guard`). */
function dribbleOf(
  p: Player,
  speed = K.speedOf(p),
  top = DRIBBLE_HIP[1] * (p.height / AVERAGE_HEIGHT),
  guard = false,
) {
  return HB.dribbleOf(top - BALL_RADIUS, speed, guard);
}
