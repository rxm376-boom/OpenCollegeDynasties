// The live engine's bodies at the ball: how a player's ratings and body turn into the error of
// what his hands do, and what follows from it. Nothing here is a rate: a shot's release has the
// error his touch (his rating against the league's average player's), the range, his legs, his
// body's speed, a hand in his face and contact through it give it, and the ball flies (hoops-ball
// .ts) and does what it does. A hand that goes to a ball lands off where he puts it by his own
// error (his hands' rating), and what it gets of the ball (all of it, a fingertip, nothing) and
// how hard decides a block, a tip, a strip, a steal, a catch and a rebound. The chances here are
// the same physics read ahead (what a player expects of a shot or a reach before it happens).
// The constants are of human bodies (how far off an average player's release and hands are), not
// measured from any league's results.
import * as DM from '../det-math';
import type { Skill } from '../hoops/skills';
import { TICK, type MoveDef } from './core';
import {
  ANCHORS,
  ARC,
  AVERAGE_HEIGHT,
  COURT,
  FT_LINE,
  GRAVITY,
  HOOP_X,
  HOOPS_MOVES,
  RIM_HEIGHT,
  type AnchorName,
} from './hoops';
import { BALL_RADIUS } from './hoops-move';
import * as HB from './hoops-ball';
import { liftAt, type Luck } from './hoops-run';

export type ShotKind = 'dunk' | 'rim' | 'close' | 'mid' | 'three';
export type Shooter = { skill: Record<Skill, number> };

/** Rating points that halve a player's error: a man this much better lets the ball go, or puts
 *  his hand, half as far off. */
const HALVE = 40;
/** The rating whose error is each skill's own (its spread, its hold, its hand): ratings are read
 *  on one fixed scale, never against the league they are played in. */
const RATED = 50;
/** How far off his error runs against a man rated `RATED`: a higher skill narrows it, a lower
 *  one widens it (`HALVE`). */
export const touchOf = (v: number) => twoTo(-(v - RATED) / HALVE);
/** How far off a man's eye is, as a share of what he reads (how far away a man is and how fast
 *  he goes, when a toss tops out), for an average court sense: everything he sees is off by it
 *  (hoops-engine.ts glance, hoops-controls.ts tip). */
export const EYE_SHARE = 0.05;
/** Rating points that double how quickly a shooter gets from his catch to his jump (his trigger):
 *  a better shooter's set is more compact. */
const QUICKER = 150;
/** The pace a shooter's skill plays his shot's floor part at (1 for a man rated `RATED`). */
export const triggerOf = (v: number) => twoTo((v - RATED) / QUICKER);
/** The skill each shot's trigger comes from. */
export const TRIGGER: Record<string, Skill> = {
  three: 'three',
  jumper: 'mid',
  'pull-up': 'mid',
  fadeaway: 'mid',
  hook: 'finish',
  floater: 'finish',
};
/** How much a man's own rating moves what his body does, as a factor (the inverse of
 *  `touchOf`): a strong handle holds harder, a good shot blocker's hand gets more done. */
const powerOf = (v: number) => twoTo((v - RATED) / HALVE);
/** 2 to a power, kept: a game's men have only so many ratings, read over and over. */
function twoTo(x: number) {
  let v = TWO_TO.get(x);
  if (v === undefined) {
    if (TWO_TO.size >= 1 << 14) TWO_TO.clear();
    v = DM.pow(2, x);
    TWO_TO.set(x, v);
  }
  return v;
}
const TWO_TO = new Map<number, number>();

// ---------------------------------------------------------------------------------------------
// The shot

/**
 * The average player's release error: one standard deviation of the speed he lets it go with, as
 * a share of that speed (a push's noise grows with the force it is made with: the harder he has
 * to put it up, the more it is off), and of its direction (radians), set and unhurried at a speed
 * well inside what he has (an open three from the line by a man rated 75 at it goes in about a
 * third of the time, a top shooter's about half). A one-hand push up on an arc is off long or
 * short about twice as far as it is off to the side at the rim, as a shooter's misses are: front
 * iron and back iron more than left and right, but both. However far off it is, a miss stays on
 * the iron (hoops-ball.ts `shotFlight`): a man who shoots it never throws it clear of it.
 */
const SPEED_ERR = 0.0115,
  DIR_ERR = 0.023;
/** A pass's direction error (radians, the average passer: `throwSpread`): a flat throw at a man,
 *  pushed along its line with both hands, not a one-hand push up on an arc. */
const THROW_ERR = 0.008;
/** The fastest an average man puts a ball up with his legs under it (m/s: about a heave from half
 *  court), and how much more his error grows, long and wide, as a shot asks him for more of it:
 *  (1 + EFFORT·share¹⁶), little inside his range (a three from the line asks under three
 *  quarters of it and costs him about a twentieth more) and fast past it, where his whole body
 *  goes into the throw and his form goes with it (a couple of strides behind the line, about a
 *  third more; from half court, several times). However tired he is, his shot is all his: being
 *  tired takes only what his body does (body.ts freshness). */
const V_MAX = 11.5,
  EFFORT = 8;
/** One standard deviation of when a man lets the ball go against the top of his jump (s, about
 *  a fiftieth of a second): the vertical speed his body still has then goes with the ball,
 *  the most of a short jumper's miss, long or short, so an open short pull-up is no sure thing.
 *  With his push's own error it leaves a three from the line off long or short under twice as
 *  far as to the side, as a shooter's misses are (`SPEED_ERR`, `DIR_ERR`). A shot let go with his
 *  feet on the floor (a free throw, a set shot) has none of it. The same timing is when his hand
 *  lets go along its sweep (`SWEEP`). */
const JUMP_TIMING = 0.024;
/** The share of his body's speed his release fails to take back out of the ball (m/s of error
 *  per m/s he is moving), carried to the rim over the flight. A finish (a layup, a finger roll, a
 *  reverse, a dunk) is the move made to be taken on the run, its hand laying the ball off the run
 *  it has: none of it there (`FINISHED`). */
const MOVE_ERR = 0.04,
  FINISHED: ReadonlySet<ShotKind> = new Set(['rim', 'dunk']);
/** Going up off the dribble, his hands find the ball's seams on the move: this much more error
 *  on a pass thrown on the move, and on a shot let go off the dribble or on the move. */
const GATHER = 0.15;
/** A shooter's three is the shot he has grooved most: his release spread on it is this share of
 *  what his touch alone gives (open off the catch, a 65 shooter makes about three in ten and an
 *  80 a bit over four; off the dribble with a hand on him, about two and three in ten). */
const THREE_GROOVE = 0.77;
/** A free throw is the one shot he takes the same way every time, from the same spot, set and
 *  unhurried: his release spread on it is this share of what his touch alone gives (an average
 *  touch at the line makes about seven in ten, as college shooters do). */
const FT_GROOVE = 0.9; // @measure: about 72% for a college shooter
/** How much of a contact's speed into his shooting hand a hand or a body puts into the ball as he
 *  lets it go: the defender's forearm and hand (about 2.5 kg) into the shooter's arm and the ball
 *  (about 4.6 kg), the share momentum gives (a body's hit comes through his arm the same way). */
export const ARM_SHARE = 2.5 / (2.5 + 4.6);
/**
 * How a move's hand delivers the ball: how fast his hand turns across the ball's line as it lets
 * go (radians a second). A jump shot or a free throw squares the elbow under the ball and pushes
 * it along its line (none); a layup or a finger roll lays it up off a run with the hand turning
 * under it, a reverse comes from under the rim with his hand turning back to it, a floater is
 * pushed high off one foot, a hook swept up and over with a straight arm, a tip-in touched at the
 * top of a jump on a ball still coming, a putback gathered and put up in one turn. A miss in when
 * he lets go (`JUMP_TIMING`) sends it off by as far as his hand has turned in that time.
 */
/** A move that lets the ball go with his body leaning off the line to the rim: a fadeaway falls
 *  back away from it as he shoots, his shoulders behind his hips, so his arm pushes from a frame
 *  that isn't square under the ball. His release is this share as much his own as squared up
 *  (as a knock off his balance takes from it: `steady`). */
const LEAN: Record<string, number> = { fadeaway: 0.85 };
const SWEEP: Record<string, number> = {
  layup: 0.5,
  'finger-roll': 0.5,
  'reverse-layup': 1,
  floater: 0.7,
  hook: 1.6,
  'tip-in': 1.4,
  putback: 0.7,
};
/** The rating a shot of each kind is let go with, and the defender's rating that tells on it. */
const TOUCH: Record<ShotKind, Skill> = {
  dunk: 'dunk',
  rim: 'finish',
  close: 'finish',
  mid: 'mid',
  three: 'three',
};
const GUARD: Record<ShotKind, Skill> = {
  dunk: 'rimD',
  rim: 'rimD',
  close: 'rimD',
  mid: 'contest',
  three: 'contest',
};

/** A shot as it goes up. */
export type ShotMoment = {
  kind: ShotKind;
  /** Where the ball leaves his hand, and the rim it goes at. */
  from: [number, number, number];
  rim: [number, number];
  /** The arc it goes up on (degrees), its loft over the flattest (hoops-ball.ts arcOf) and off
   *  the glass or not. */
  arc: number;
  loft: number;
  bank: boolean;
  /** How fast his body is moving as he lets it go (m/s). */
  body: number;
  /** How much of the rim the hands in his look hide from his eyes as he lets it go (0 all of it
   *  in view, 1 none of it: hoops-move.ts sightCover). */
  contest: number;
  /** The man whose hand hides the most of it, and how much his own hand hides. */
  by: Shooter | null;
  on: number;
  /** Off the dribble or on the move, rather than off the catch and set. */
  offDribble: boolean;
  /** How far off the top of his push a person let it go (seconds, hoops-controls.ts offTop):
   *  0 for the AI, which lets it go at the top. */
  off: number;
  /** Let go on a person's meter: his timing is the timing of it (`off`), in place of a man's own
   *  against the top of his jump (`JUMP_TIMING`). */
  timed?: boolean;
  /** The move it goes up in: how its hand lets go (`SWEEP`). */
  move: string;
  /** The speed a contact put into his shooting hand as he let it go, unlooked for (m/s, from the
   *  hit or the hand on his arm; `ARM_SHARE` of it goes into the ball). */
  knock: number;
  /** A fingertip's push on the ball as it leaves his hand (m/s, `tipPush`): it goes into the
   *  ball's whole flight. */
  tip?: number;
  /** How steady he is as he lets it go (body.ts steadiness): a man knocked off his balance has his
   *  release that much less his own. */
  steady: number;
};

/** The speed a shot needs to get from where it is let go to the rim on its arc, as it is thrown
 *  (hoops-ball.ts shotVel, through the air): what it asks of his body; and its time up there. */
export function shotSpeed(d: number, h: number, arc: number) {
  const [vh, vy] = HB.shotVel(d, h, arc);
  return { T: HB.arcTime(d, h, arc), v: DM.hypot(vh, vy) };
}

/** How far a throw's reach moves for each share of speed it is let go off by (metres, v·dx/dv):
 *  its real flight's (hoops-ball.ts shotReach). A throw that has to climb to the rim is that
 *  much touchier; a dunk thrown down has none of it, its reach only its own length's share. */
function reachPerSpeed(d: number, h: number, arc: number) {
  return arc <= 0 ? 2 * d : Math.max(0, HB.shotReach(d, h, arc));
}
/**
 * How a shot is let go (hoops-ball.ts Release): its arc and glass, and his error carried to the
 * rim. His speed error makes it long or short (`reachPerSpeed`), his direction error over the
 * distance wide; his body's leftover speed over the flight both. His touch for the shot sets both
 * (`touchOf`), the speed it asks of his legs and the top of his jump widen the speed error, and
 * his hand's turn as it lets go (`SWEEP`) widens both. With the rim hidden from his eyes he aims
 * at where he last saw it: off by the part of the hidden rim his aim still takes at the release
 * (`contest`, `SIGHT_LATE`). A contact's knock on
 * his arm goes into the ball over the flight (`ARM_SHARE`), and a man off his balance lets it go
 * that much less his own way (`steady`). A person's timing leaves it short (`meterOf`).
 */
/**
 * The share of a shooter's aim he still takes off the rim at the release (`shotRelease`): his
 * eyes are on it through his gather and he lets it go at where he saw it, so a hand that hides it
 * as the ball leaves costs him that share of what it hides. Fully hidden, a set shot goes in about
 * three times in four as often as open, as a shot over a hand in the face does.
 */
const SIGHT_LATE = 0.35;
/**
 * A shot laid in at the rim or put up close (a layup, a finger roll, a reverse, a hook, a floater,
 * a tip or a putback) leaves a hand that lays it off the glass or over the ring rather than an
 * elbow squared under it: where and how softly it lets go is off by this much (m, an average
 * finisher's spread), however close he is, so a finish is never near sure for its range alone.
 * An average rotation finisher (65) lays one in open off the glass from a stride out about
 * eight times in ten, on the run off the dribble too, as an open break's layup goes in.
 * A hand or a body on him hurries it (`LAY_HURRY` of it more fully covered): about half covered.
 */
const LAY_ERR = 0.12, // @scale: open fastbreak layups were passed up (the maintainer's playtest, Nov 25)
  LAY_HURRY = 0.45;
export function shotRelease(p: Shooter, m: ShotMoment): HB.Release {
  const { d, T, v, reach } = lineOf(m),
    // (off the dribble or on the move his hands find the ball's seams as he goes up, as they do
    // on a pass thrown on the move: `GATHER`; a set shot has them there before the catch)
    touch =
      touchOf(p.skill[TOUCH[m.kind]]) *
      (m.offDribble ? 1 + GATHER : 1) *
      (m.kind === 'three' ? THREE_GROOVE : m.move === 'free-throw' ? FT_GROOVE : 1),
    share = v / V_MAX,
    // his push's own error, and in the air the vertical speed his body has as he lets it go,
    // along the way the ball goes up
    jump = (HOOPS_MOVES as Record<string, MoveDef>)[m.move]?.markers?.leave !== undefined,
    lift =
      jump && !m.timed && m.arc > 0
        ? GRAVITY * JUMP_TIMING * touch * DM.sin((m.arc * Math.PI) / 180)
        : 0,
    // (all he has into it: `EFFORT`)
    s4 = share * share * share * share,
    s8 = s4 * s4,
    effort = 1 + EFFORT * s8 * s8,
    speedErr = DM.hypot(SPEED_ERR * v * touch * effort, lift) / v,
    // his hand's turn through the moment he lets go: off by its angle over the distance
    turn = (SWEEP[m.move] ?? 0) * JUMP_TIMING * touch * d,
    dirErr = DIR_ERR * touch * effort,
    // (leaning off his line: `LEAN`)
    k = 1 / (m.steady * (LEAN[m.move] ?? 1)),
    // the rim he can't see, aimed at where he last saw it: off by the share of his aim he still
    // takes at the release of as much of it as is hidden (`SIGHT_LATE`)
    sight = m.contest * SIGHT_LATE * HB.RIM_R,
    drift = FINISHED.has(m.kind) ? 0 : MOVE_ERR * m.body * T,
    // a knock's speed through the flight, either way across the line or along it
    knock = (ARM_SHARE * m.knock * T) / Math.SQRT2,
    tip = ((m.tip ?? 0) * T) / Math.SQRT2,
    // (laid in: his hand's touch on it, as far off close in as far out, hurried by the cover;
    // his finishing hand rated as every hand of his is, `touchOf`: the tight release that keeps
    // a jumper's misses on the ring is the push's, never the hand laying it in)
    laid =
      m.kind === 'rim' || m.kind === 'close'
        ? LAY_ERR *
          touchOf(p.skill[TOUCH[m.kind]]) *
          (m.offDribble ? 1 + GATHER : 1) *
          k *
          (1 + LAY_HURRY * m.contest)
        : 0,
    long = DM.hypot(k * reach * speedErr, k * drift, k * turn, sight, knock, tip, laid);
  // (let go off the top of his push, the ball's speed short of it by the square of the miss:
  // `meterOf`)
  return {
    arc: m.arc,
    loft: m.loft,
    bank: m.bank,
    long,
    wide: DM.hypot(k * d * dirErr, k * drift, k * turn, sight, knock, tip, laid),
    short: TIMING_CURVE * m.off * m.off * long,
  };
}
/**
 * A person times his release (hoops-controls.ts meter). Near the top of his push the ball's speed
 * flattens out, so a release let go `dt` seconds off it leaves the ball short by the square of
 * the miss; and the timing is part of the same touch as his release spread (`shotRelease`): a man
 * whose release is steady for this shot (a small spread: his touch, set, open, fresh, close in) is
 * as steady in when he lets it go, so the shortfall runs `TIMING_CURVE`·dt² of his spreads. His
 * window for each timing is how far off the top he can let go and keep the ball in the shot's
 * window (hoops-ball.ts windowOf): `perfect` while it lands within an eighth of the window's length
 * of where he meant it, `good` while it stays in the window. Half
 * widths in ticks; a shot nothing goes in from has none.
 */
const TIMING_CURVE = 0.065 / (TICK * TICK);
export function meterOf(p: Shooter, m: ShotMoment, free: boolean) {
  const w = HB.windowOf(m.from, m.rim, m.loft, m.bank);
  if (!w) return { perfect: 0, good: 0 };
  const rel = free ? freeThrowRelease(p, m) : shotRelease(p, { ...m, timed: true }),
    half = (w.hi - w.lo) / 2,
    ticks = (room: number) => Math.sqrt(room / (rel.long * TIMING_CURVE)) / TICK;
  return { perfect: ticks(half / 4), good: ticks(half) };
}
/** The skill a defender's hand at a shot of this kind is put there with. */
export const contestSkill = (kind: ShotKind) => GUARD[kind];
/** How far off the shooter's line a defender's hand can land going up at a shot of this kind
 *  (m): his hand's miss (`handMiss`, with the skill that guards it) as six equal shares of it,
 *  for a forecast to read every way it lands. */
export const contestMisses = (d: Shooter, kind: ShotKind) => {
  const sd = handSpread(d, GUARD[kind]);
  return HALF_NORMAL.map((q) => q * sd);
};
/** What a shot as it goes up is expected to do: the share of his release spread whose flights go
 *  in (hoops-ball.ts makeChance). */
export function shotChance(p: Shooter, m: ShotMoment) {
  return HB.makeChance(m.from, m.rim, shotRelease(p, m));
}
/** A shot's line from where it is let go to the rim: how far, the flight's time and the speed it
 *  needs, and how far its reach moves for its speed (`reachPerSpeed`). */
function lineOf(m: ShotMoment) {
  const d = DM.hypot(m.rim[0] - m.from[0], m.rim[1] - m.from[2]),
    h = RIM_HEIGHT - m.from[1],
    { T, v } = shotSpeed(d, h, m.arc);
  return { d, T, v, reach: reachPerSpeed(d, h, m.arc) };
}

/** How far the free throw line is from the rim, and how much over the flattest arc a free throw
 *  goes up (as a jumper: hoops-engine.ts shotArc). */
const FT_DIST = FT_LINE - (COURT.w / 2 - HOOP_X),
  FT_LOFT = 3;
/** Where a free throw leaves an average man's hands, ahead of the line and above the floor
 *  (the free-throw move's release, his size scaled from it). */
const FT_HAND = (() => {
  const def = HOOPS_MOVES['free-throw'] as MoveDef,
    rel = def.markers?.release ?? 18,
    at = (def.ball?.find(([c]) => c === rel)?.[1] ?? 'shot-release') as AnchorName,
    [f, y] = ANCHORS[at].at;
  return { f, y: y + liftAt(def, rel, GRAVITY) };
})();
/** A free throw as it goes up, for a man of `height`, at the right-hand basket. */
export function freeThrowMoment(height: number, off = 0): ShotMoment {
  const k = height / AVERAGE_HEIGHT,
    across = FT_DIST - FT_HAND.f * k,
    y = FT_HAND.y * k;
  return {
    kind: 'mid',
    from: [HOOP_X - across, y, 0],
    rim: [HOOP_X, 0],
    arc: HB.arcOf(FT_LOFT, y, across),
    loft: FT_LOFT,
    bank: false,
    body: 0,
    contest: 0,
    by: null,
    on: 0,
    offDribble: false,
    off,
    knock: 0,
    steady: 1,
    move: 'free-throw',
  };
}
/** A free throw's release: a set shot with nobody on him, read with his touch at the line. */
export function freeThrowRelease(p: Shooter, m: ShotMoment): HB.Release {
  return shotRelease({ skill: { ...p.skill, mid: p.skill.ft } }, m);
}
/** What a man's free throw is expected to do (`freeThrowRelease`). */
export function freeThrowChance(p: Shooter & { height: number }) {
  // (the same throw asked about again: all it reads is his size and his touch at the line,
  // `FT_KEPT` of them kept)
  const h = p.height,
    ft = p.skill.ft;
  for (let i = 0; i < FT_KEPT; i++) {
    const k = FT_CHANCES[i];
    if (k && k.h === h && k.ft === ft) return k.v;
  }
  const m = freeThrowMoment(h),
    v = HB.makeChance(m.from, m.rim, freeThrowRelease(p, m));
  FT_CHANCES[FT_NEXT] = { h, ft, v };
  FT_NEXT = (FT_NEXT + 1) % FT_KEPT;
  return v;
}
/** A man's open three: set off the catch with nobody on him, straight on at the
 *  top of the arc (his free throw's stance and release, out at the line). How well the men on
 *  the floor can shoot (hoops-engine.ts openLook). */
export function openThreeChance(p: Shooter & { height: number }) {
  const k = p.height / AVERAGE_HEIGHT,
    across = ARC - FT_HAND.f * k,
    y = FT_HAND.y * k,
    m: ShotMoment = {
      ...freeThrowMoment(p.height),
      kind: 'three',
      from: [HOOP_X - across, y, 0],
      arc: HB.arcOf(FT_LOFT, y, across),
      move: 'three',
    };
  return HB.makeChance(m.from, m.rim, shotRelease(p, m));
}
const FT_KEPT = 16,
  FT_CHANCES: ({ h: number; ft: number; v: number } | undefined)[] = [];
let FT_NEXT = 0;

/**
 * How far off a throw at a mark this far away goes, side to side (metres, one standard
 * deviation): his direction error with his passing touch, over the distance; a hand at the ball
 * and throwing on the move widen it as they do a shot (tired legs never do).
 */
export function throwSpread(p: Shooter, dist: number, pressure: number, moving: boolean) {
  return (
    dist * THROW_ERR * touchOf(p.skill.pass) * (1 + PRESSED * pressure) * (moving ? 1 + GATHER : 1)
  );
}

/** A hand at the ball as he throws (pressure 1) spreads his throw this much more (1 + PRESSED). */
const PRESSED = 0.5;
// ---------------------------------------------------------------------------------------------
// Hands at the ball

/** How far off where he puts it an average man's hand lands reaching at a ball another man has
 *  or is putting up (metres, one standard deviation), and his hands meeting a ball coming to him
 *  that he sees all the way (a catch, his own dribble). */
const HAND_ERR = 0.06,
  CATCH_ERR = 0.03;
/** The chance a hand error of spread `sd` comes in under `x` (a half-normal draw). */
export const within = (x: number, sd: number) => (x <= 0 ? 0 : 2 * HB.phi(x / sd) - 1);
/** How far off a man's hand lands, reaching at a ball with his skill `k` (`HAND_ERR`): a reach
 *  or a swing at a shot as tight as his discipline keeps his hands on the ball and off the man. */
export const handSpread = (p: Shooter, k: Skill) =>
  HAND_ERR *
  touchOf(k === 'oreb' || k === 'dreb' ? boardOf(p, k === 'oreb') : p.skill[k]) *
  (k === 'take' || k === 'block' ? touchOf(p.skill.disc) : 1);
/** The half-normal draw `handMiss` takes, as six equal shares (each share's middle quantile). */
const HALF_NORMAL = [0.1046, 0.3186, 0.5485, 0.8122, 1.1503, 1.7317];
/** The chance a count that comes at `mean` a stretch on average (a Poisson count) comes to `n` or
 *  more over it. */
export function atLeast(mean: number, n: number) {
  if (n <= 0) return 1;
  if (mean <= 0) return 0;
  let term = DM.exp(-mean),
    below = 0;
  for (let k = 0; k < n; k++) {
    below += term;
    term *= mean / (k + 1);
  }
  return Math.max(0, 1 - below);
}
/**
 * The chance a reach `gap` metres short of a point gets there (negative: past it), read before it
 * goes: the point can be off where he reads it by a man's change of way (a bell curve of spread
 * `spread`, the logistic standing for it) and his hand lands off where he puts it by his own
 * error (`handMiss`, his skill `k`), the two together.
 */
export function reachChance(p: Shooter, k: Skill, gap: number, spread: number) {
  const sd = handSpread(p, k);
  let sum = 0;
  for (const q of HALF_NORMAL) sum += 1 / (1 + DM.exp((gap + q * sd) / spread));
  return sum / HALF_NORMAL.length;
}
/**
 * The chance a reach `gap` metres short of a ball a man has (negative: past it) gets to it, read
 * before it goes: a man with the ball who changes his way in that time takes it away from a hand
 * coming at it, never into it (he protects it), so the change (as far as `spread`, a bell curve of
 * how far, from nothing) only adds to the gap; and his hand lands off where he puts it by his own
 * error (`handMiss`, his skill `k`). A hand short of where he reads the ball never gets there.
 */
export function reachAwayChance(p: Shooter, k: Skill, gap: number, spread: number) {
  const sd = handSpread(p, k);
  let sum = 0;
  for (const q of HALF_NORMAL) sum += within(-(gap + q * sd), spread);
  return sum / HALF_NORMAL.length;
}
/** His hand's miss, drawn: never nearer than he put it. */
export const handMiss = (l: Luck, p: Shooter, k: Skill) => Math.abs(HB.gauss(l)) * handSpread(p, k);

/**
 * A hand at a shot on its way up: how deep into the ball his hand gets (`depth`, metres past its
 * middle that his reach has to spare, less his hand's miss). Past the middle it is a block, the
 * ball knocked back; short of it but on the ball a fingertip, the shot going on with the touch
 * on it (`tipPush`); off the ball nothing. The chance of a block, from how deep his reach can go
 * against where his hand lands: its own miss, and the ball's travel in the time his read of the
 * release can be off by (`slip`, engine timingSlip).
 */
export function blockChance(d: Shooter, depth: number, slip = 0) {
  // (`slip`: how far off the ball's way his timing can put his hand, his hand's own miss on top)
  return within(depth, DM.hypot(handSpread(d, 'block'), slip));
}
/** How hard a fingertip `depth` short of the middle of the ball (−BALL_RADIUS to 0) pushes a shot
 *  off its line (m/s): a graze barely, a hand nearly onto it a lot. A good shot blocker's skill is
 *  where his hand lands (`handSpread`), never how hard the same touch pushes. */
const TIP_V = 2.5;
export const tipPush = (depth: number) => TIP_V * Math.max(0, 1 + depth / BALL_RADIUS);
/** The chance a hand at a shot as deep as `depth` lands a fingertip on it (short of its middle
 *  but on the ball, `blockChance`'s spread), and the push such a touch gives it on average (a
 *  graze to nearly onto it, as likely one as another). */
export function tipChance(d: Shooter, depth: number, slip = 0) {
  const sd = DM.hypot(handSpread(d, 'block'), slip);
  return within(depth + BALL_RADIUS, sd) - within(depth, sd);
}
export const TIP_MEAN = TIP_V / 2;

/**
 * A swipe at a ball a handler has: his hand meets it `depth` past its edge (0 at the edge, two
 * radii through it) at the speed of his swipe (`swipe`, m/s: his arm's own speed through the
 * reach and the two of them coming together, engine swipeOf), and it comes loose when what he gets
 * of it, at that speed, beats the handler's hold (`grip`, m/s: engine gripOf, how hard his hands
 * keep it, both of them on it or one on a dribble, as strong as he is).
 */
export function loosens(depth: number, swipe: number, grip: number) {
  const share = Math.min(1, Math.max(0, depth / (2 * BALL_RADIUS)));
  return share * swipe > grip;
}
/** How hard an average man's hands keep a ball against a hand through it (m/s of swipe it
 *  stands): both hands on it, or one on top of a dribble. */
export const HOLD_TWO = 3.6,
  HOLD_ONE = 1.6;
/** How well his hands keep it for his handle (a strong handle holds harder). */
export const keepOf = (h: Shooter) => powerOf(h.skill.keep);
/** The chance a swipe knocks it loose (`loosens`), his hand put at the middle of the ball
 *  (`aim`, metres past its edge) and landing off it by his own error. */
export function stripChance(d: Shooter, aim: number, swipe: number, grip: number) {
  const need = (2 * BALL_RADIUS * grip) / swipe;
  return within(aim - need, handSpread(d, 'take'));
}
/** The chance a swipe at a ball in his hands gets onto its middle without knocking it loose
 *  (`stripChance`): both of them on it, a held ball (engine contact). None on a dribble. */
export function heldChance(d: Shooter, aim: number, swipe: number, grip: number) {
  const sd = handSpread(d, 'take');
  return Math.max(0, within(aim - BALL_RADIUS, sd) - stripChance(d, aim, swipe, grip));
}

/**
 * Hands on a pass: caught clean when his hands get to the middle of it (both hands, square to
 * it) or well onto it (one hand reaching), the harder it comes the farther onto it; short of that
 * a tip. `depth` is how far past the middle his reach goes, less his hand's miss: for the chance,
 * how far past it his reach goes where he puts his hand (engine laneDepth), his miss drawn here.
 */
const V_SOFT = 8;
export const snagNeed = (speed: number, square: boolean) =>
  (square ? 0 : BALL_RADIUS) + (BALL_RADIUS * Math.max(0, speed - V_SOFT)) / V_SOFT;
export function pickChance(d: Shooter, speed: number, square: boolean, depth: number) {
  return within(depth - snagNeed(speed, square), handSpread(d, 'steal'));
}

/**
 * A pass coming to the man it is thrown to: he sees it all the way, so his hands land off where
 * he puts them by a catch's error (`CATCH_ERR`), and he holds it on the same terms as a hand on
 * anyone's pass (`snagNeed`): far enough onto it for how hard it comes, square to it or only
 * reaching. Short of that it comes off his hands. `depth` is how far past the ball's middle his
 * reach goes where he puts his hands, before his miss.
 */
export const catchSpread = (p: Shooter) => CATCH_ERR * touchOf(p.skill.keep);
/** A catch's miss, drawn (`catchSpread`). */
export const catchMiss = (l: Luck, p: Shooter) => Math.abs(HB.gauss(l)) * catchSpread(p);
export function catchChance(p: Shooter, speed: number, square: boolean, depth: number) {
  return within(depth - snagNeed(speed, square), catchSpread(p));
}

/** The share of an average man's catches he drops (the man a pass is thrown to, whatever he was
 *  doing as it came: he turns to it and takes it). */
const DROP = 0.01; // @measure: a college catch all but sure, about one in a hundred dropped
/** How likely the man a pass gets to drops it: one roll on his ball security (`keep`), twice as
 *  likely `HALVE` rating points below the average and half as likely above it. */
export const dropChance = (p: Shooter) => DROP * touchOf(p.skill.keep);

/**
 * How far a dribbler's read of his own bounce can be off (each way, metres; wider on a handle
 * below the league's): how sure a hand of theirs can be of where it is. The bounce itself always
 * comes up at his hand.
 */
export const pushSpread = (p: Shooter) => CATCH_ERR * touchOf(p.skill.keep);
/** Two players' hands on a rebound at once: each lands off where he puts it by his error on the
 *  boards; the deeper one has it, and both onto its middle is a tug the stronger, steadier man
 *  wins (or a held ball). */
export const boardSkill = (off: boolean): Skill => (off ? 'oreb' : 'dreb');
/** Rating points off a man's offensive boarding wherever a board is played or read: the defense
 *  has the inside spot on every miss, so the glass favors it at even ratings (`boardOf`). */
export const OREB_EDGE = 8;
/** The rating a man rebounds with, the one every board is played and read on (the box-out roll,
 *  his hands on a miss, the races to a loose carom, the read of the board): his defensive
 *  boarding on his own glass, his offensive boarding less `OREB_EDGE` on the other team's. */
export const boardOf = (p: Shooter, off: boolean) =>
  off ? p.skill.oreb - OREB_EDGE : p.skill.dreb;
/** How upright a man with the ball goes into contact (body.ts Leverage pad, from what his move
 *  has him at): as much as he draws fouls, giving with a bump so that it shows. */
export function drawPad(p: Shooter, pad: number) {
  return Math.min(1, pad * powerOf(p.skill.draw));
}
