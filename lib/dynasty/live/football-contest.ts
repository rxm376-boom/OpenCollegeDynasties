// Football's contests, shared by the live engine and the ratings sim, on the body layer (body.ts).
// A player's body comes from what he is (height, weight, length and his physical ratings), and
// every contest between two players is decided by the bodies and the hands in it: forces against
// grips (a strike against the hands on him, a wrap against a carrier's drive), speeds against
// reaches, a ball against the hands that close on it. The only chance in any of them is how well a
// man does what he means to, a spread on a physical quantity sized by his skill (where a hand
// lands, when a man goes). The live engine plays the bodies tick by tick and asks these for the
// moments a skill decides; the ratings sim asks the same ones for whole snaps, with the same
// bodies built from the same players.
import * as B from './body';
import * as K from './run';
import { clamp } from './run';
import { TICK } from './core';
import * as DM from '../det-math';
import { R, techniqueOf, type Skill } from '../ratings';
import type { Athlete } from '../football';
import { METRES_PER_YARD } from './football';

/** Metres in a yard: football plays in yards. */
export const YARD = METRES_PER_YARD;
/**
 * A rating gap as the ratings sim weighs it: small gaps count in full and big ones level off,
 * since a man 25 points better at something can't do it more than all the way. (The live game
 * has no such mapping: a rating acts there through the body and the spread of a man's
 * execution.)
 */
export const edge = (gap: number, k = 10) => k * (1 - 2 / (DM.exp((2 * gap) / k) + 1)); // @scale: the ratings sim's rating gap, levelling off past ten points
/** Fingertip to fingertip over height for a football player: his length follows his height. */
export const WINGSPAN = 1.03; // @measure: football players' arm span over height
/** The ball's half length and its half width round the middle, yards (NCAA 1-3-1: 10 7/8 to
 *  11 7/16 inches long, 20 3/4 to 21 1/4 round). @rule */
export const BALL_HALF_LONG = 11 / 2 / 36,
  BALL_HALF_WIDE = 21 / (2 * Math.PI) / 36;
/** How high the middle of a ball lying on the grass is, yards: on its side. */
export const BALL_DOWN = BALL_HALF_WIDE;

/** The ground: grass in cleats holds about 90% of body weight sideways, a wet field less. */
export const fieldOf = (footing: number): B.Field => ({ unit: YARD, footing });

const DEFENSE = new Set(['DL', 'LB', 'CB', 'S']);

/** What a player is, for his body: his size, his length and his physical ratings. */
export function inputsOf(a: Athlete): B.BodyInputs {
  const r = a.ratings,
    height = a.height ?? 74; // @measure: a typical player's height, inches, for one listed without it
  return {
    height,
    weight: a.weight ?? 215, // @measure: a typical player's weight, pounds, for one listed without it
    wingspan: height * WINGSPAN,
    strength: r[R.STR],
    speed: r[R.SPD],
    firstStep: r[R.ACC],
    agility: r[R.AGI],
    // moving across and backward: a slide and a backpedal are footwork and getting going
    lateral: (r[R.AGI] + r[R.ACC]) / 2,
    vertical: r[R.JMP],
    // a defender reads the play with his recognition as much as his awareness
    awareness: DEFENSE.has(a.position) ? (r[R.AWR] + r[R.PRC]) / 2 : r[R.AWR],
    stamina: r[R.STA],
  };
}
/** His body for a game on this field. */
export const physiqueOf = (a: Athlete, f: B.Field) => B.physique(inputsOf(a), f);

/**
 * What a second of a snap costs a man's energy: a second all out, at his top speed or driving in
 * a block, costs an average body a little over one percent, so a usual snap (a lineman's block,
 * a receiver's route) costs two to four percent and a long drive on the field takes a fifth to a
 * third of him, and a long all-out sprint (a punt's coverage, a long run) ten or more; jogging
 * and standing cost next to nothing. `drain` is his stamina's (pace).
 */
export const toll = (drain: number, effort: number, contact: number) => {
  const e = clamp(effort, 0, 1),
    c = clamp(contact, 0, 1);
  return drain * (0.012 * e * e + 0.016 * c * c); // @play: a second all out, and all in contact, as shares of his energy
};
/** Energy spent on one tick of a snap. */
export function exert(b: B.Body, effort: number, contact: number) {
  b.energy = clamp(b.energy - TICK * toll(b.drain, effort, contact), 0, 1);
}
/** A body's drain and recovery from its stamina rating (body.ts), for a player off the field. */
export const pace = (stamina: number) => ({
  drain: B.across(B.STAMINA, stamina),
  recover: B.across([B.STAMINA[1], B.STAMINA[0]], stamina),
});

/** The skills tiredness never touches: a throw is his arm and his eye, not his legs. */
export const UNTIRED: ReadonlySet<Skill> = new Set<Skill>([
  'shortAccuracy',
  'mediumAccuracy',
  'deepAccuracy',
  'armStrength',
]);
/** A skill as tiredness leaves it: a spent player plays a few points below himself. */
export const tired = (skill: number, fresh: number) => skill * (0.7 + 0.3 * fresh); // @scale: a spent man keeps seven tenths of his technique
/** A player's skill with his legs as they are (`tired`), a throw as it always is (`UNTIRED`). */
export const tiredAt = (k: Skill, skill: number, fresh: number) =>
  UNTIRED.has(k) ? skill : tired(skill, fresh);

/** A blend of skills, by weight. */
export const weigh = (w: Partial<Record<Skill, number>>, k: Record<Skill, number>) =>
  Object.entries(w).reduce((n, [x, v]) => n + k[x as Skill] * (v as number), 0);

/** Every skill a contest reads, worked out once from the ratings. */
export const SKILL_LIST: Skill[] = [
  'speed',
  'burst',
  'vision',
  'power',
  'ballSecurity',
  'runBlock',
  'runStop',
  'tackle',
  'pursuit',
  'zoneCoverage',
  'manCoverage',
  'shortAccuracy',
  'mediumAccuracy',
  'deepAccuracy',
  'armStrength',
  'reading',
  'escape',
  'routes',
  'hands',
  'contested',
  'passBlock',
  'passRush',
  'ballSkills',
  'kickPower',
  'kickAccuracy',
  'stamina',
];
/** A player's skills on the field: the technique in each (ratings.ts techniqueOf), since his
 *  body already plays his speed, first step, agility, strength, spring, wind and reactions. */
export const skillsOf = (ratings: number[]) =>
  Object.fromEntries(SKILL_LIST.map((k) => [k, techniqueOf(ratings, k)])) as Record<Skill, number>;

// ---------------------------------------------------------------------------------------------
// Up front: hands, leverage, sheds and the pass rush

/**
 * Where a lineman's pads are: low is strength. Technique keeps them down; a tired body stands
 * up. 0 under the other man's pads, 1 straight up.
 */
/** A technique of no edge either way, for a contest whose technique is read elsewhere. */
export const NEUTRAL_TECHNIQUE = 70; // @scale: a starter's technique on the rating scale
export const padLevel = (technique: number, fresh: number) =>
  clamp(0.66 - (technique - 60) * 0.006 + (1 - fresh) * 1.4, PAD_LOW, 1); // @scale: pad level from technique (60 the middle) and tiredness
/** The lowest a man gets his pads, bent all the way his legs go. */
export const PAD_LOW = 0.15; // @measure: a man bent all the way his legs go

/**
 * A cut block: the blocker dives at the defender's knees, and the defender gets his hands down
 * on him and plays it if he sees it coming in time (his reaction, off by his timing, inside the
 * time the dive takes to get to him); if not, it takes his legs if the blocker's shoulder lands
 * on them (off its aim by his spread; the legs are about 25 cm each way).
 */
export function cutLands(
  blockTech: number,
  defender: B.Physique & B.BodyState,
  defTech: number,
  flight: number,
  l: K.Luck,
) {
  const sees =
    (defender.react * TICK) / B.freshness(defender) + B.slip(handTiming(defTech, blockTech), l);
  if (sees < flight) return false;
  const [a, b] = B.placement(strikeSpread(blockTech, defTech) * 2, l),
    legs = 0.25 / YARD; // @measure: a pair of legs is about 25 cm each way
  return Math.abs(a) <= legs && Math.abs(b) <= legs;
}
/** How far off a man times his hands or his move in a hand fight, seconds (one standard
 *  measure): his read of the other man's hands, about 6 hundredths between two equal men at any
 *  level, on the one scale for skill against skill (body.ts versus). */
export const handTiming = (technique: number, against: number) =>
  0.06 * B.versus(technique, against); // @measure: hand timing between equal men, seconds
/** How fast a man's punch or arm strike comes, m/s: 5 for a weak man to 9 for the strongest. */
/** A punch or arm strike's speed, m/s, from the weakest man to the strongest. @measure */
const STRIKE_SPEED = [5, 9] as const;
export const strikeSpeed = (p: B.Physique) =>
  STRIKE_SPEED[0] +
  (STRIKE_SPEED[1] - STRIKE_SPEED[0]) *
    clamp((p.power - B.STRENGTH[0]) / (B.STRENGTH[1] - B.STRENGTH[0]), 0, 1);
/**
 * When a man's hands land on the other's chest, seconds from now: the gap his arms don't reach
 * yet closes at the speed the two come together, then the punch covers the rest. A longer arm
 * starts it from further off, a stronger man's comes faster.
 */
export function punchAt(p: B.Physique, gap: number, closing: number, unit: number) {
  const fly = strikeSpeed(p) / unit;
  return Math.max(0, gap - p.arm) / Math.max(1, closing) + Math.min(gap, p.arm) / (fly + closing);
}
/** Whether the blocker's hands land inside the defender's: whoever's punch lands first, each
 *  off by his timing. `gap` the yards between their bodies, `closing` how fast they come
 *  together. */
export function insideFirst(
  b: B.Physique,
  bTech: number,
  d: B.Physique,
  dTech: number,
  gap: number,
  closing: number,
  unit: number,
  l: K.Luck,
) {
  return (
    punchAt(b, gap, closing, unit) + B.slip(handTiming(bTech, dTech), l) <
    punchAt(d, gap, closing, unit) + B.slip(handTiming(dTech, bTech), l)
  );
}
/** The share of meetings like this where the blocker's hands land inside first. */
export function insideShare(
  b: B.Physique,
  bTech: number,
  d: B.Physique,
  dTech: number,
  gap: number,
  closing: number,
  unit: number,
) {
  return B.below(
    (punchAt(d, gap, closing, unit) - punchAt(b, gap, closing, unit)) /
      K.len(handTiming(bTech, dTech), handTiming(dTech, bTech)),
  );
}
/** How hard a blocker's hands hold the man he is on, newtons: both hands in the jersey, with
 *  his hands inside all of their grip, from outside the shoulder pads less than half. */
export const blockGrip = (b: B.Physique, inside: boolean) => B.grip(b, 2, 1, inside ? 1 : 0.4); // @measure: hands outside the pads grip with under half
/** What an arm strike (a forearm and hand swung into the other man's arms) weighs, kg, how long
 *  the blow lasts, seconds, and how wide each way the arms it is aimed at are, yards. */
export const STRIKE_KG = 4; // @measure: forearm and hand mass in a strike
/** The share of his weight behind a strike: the shoulder and the turn of his hips drive the
 *  forearm. */
export const STRIKE_BODY = 0.08; // @measure: the share of his weight his hips put behind a strike
export const STRIKE_TIME = 0.016; // @measure: how long the blow lasts, seconds
export const ARM_TARGET = 0.12 / YARD; // @measure: a pair of arms is about 12 cm each way
/** Where an arm strike lands off where it is aimed at the other man's arms, one standard
 *  measure, yards: about 9 cm between equal men, by his technique against the other's
 *  (body.ts versus). */
export const strikeSpread = (technique: number, against: number) =>
  (0.09 / YARD) * B.versus(technique, against); // @measure: a strike's miss between equal men, metres
/** The share of a strike's full force that has to land to knock off hands that grip this hard
 *  (`grip`, newtons), at `push` of his strength (less when he is being driven back); over 1 it
 *  can't. */
export function strikeNeed(p: B.Physique, grip: number, push: number) {
  const full =
    B.impulse(STRIKE_KG + STRIKE_BODY * p.kg, ARMS_KG, strikeSpeed(p) * clamp(push, 0, 1)) /
    STRIKE_TIME;
  return full > 0 ? grip / full : Infinity;
}
/** Whether an arm strike knocks the other man's hands off: it lands off its aim by his spread,
 *  and the share of it squarely on the arms has to beat their grip. */
export function strikes(
  p: B.Physique,
  technique: number,
  against: number,
  grip: number,
  push: number,
  l: K.Luck,
) {
  const [a, b] = B.placement(strikeSpread(technique, against), l),
    share = clamp(1 - Math.max(Math.abs(a), Math.abs(b)) / ARM_TARGET, 0, 1);
  return share >= strikeNeed(p, grip, push);
}
/** How much of his strength a man in a block has for a strike, by the block's leverage from his
 *  side (1 he is driving it, -1 he is being driven back on his heels). */
export const pushOf = (leverage: number) => 0.6 + 0.4 * clamp((leverage + 1) / 2, 0, 1); // @measure: six tenths of his strength on his heels, all of it driving

/** The six pass rush moves. */
export type RushMove = 'bull' | 'club' | 'rip' | 'swim' | 'speed' | 'spin';
export const RUSH_MOVES: RushMove[] = ['bull', 'club', 'rip', 'swim', 'speed', 'spin'];
/**
 * Each rush move: whether it needs the edge, and how far around the blocker it takes him when
 * it beats the blocker's hands (radians off square; a man about a third of the way around,
 * PAST_BLOCK in the engine, is by him). How long a move takes is the rusher's body doing it
 * (`rushRace`). A bull takes him nowhere around: it knocks the blocker back on his heels, the
 * pile going back a step. Every move beats the blocker on the same roll from the two ratings
 * (`rushWin`).
 */
export const RUSH: Record<RushMove, { edge?: boolean }> = {
  bull: {},
  club: {},
  rip: {},
  swim: {},
  speed: { edge: true },
  spin: {},
};
/**
 * How far around the blocker a move that beats his hands takes the rusher, radians off square:
 * how far across his hips its footwork carries him in its own time (`rushRace`), at his
 * acceleration (a spin's swing at his plant), round the two bodies (the angle that arc makes on
 * the circle of their radii). A speed rush carries him the arc round to the spot behind the
 * tackle; a bull rush takes him nowhere round.
 */
export function rushGain(
  m: RushMove,
  r: B.Physique & B.BodyState,
  b: B.Physique & B.BodyState,
  o: RushSpot,
) {
  if (m === 'bull') return 0;
  const fresh = B.freshness(r) * B.steadiness(r),
    t = rushRace(m, r, b, o).move,
    across = m === 'speed' ? ARC * KICK : 0.5 * (m === 'spin' ? r.plant : r.accel) * fresh * t * t;
  return across / (r.radius + b.radius);
}
/** The move a button and a stick direction against the blocker make. */
export const rushFor = (power: boolean, stick: 'at' | 'side' | 'away'): RushMove =>
  power
    ? stick === 'at'
      ? 'bull'
      : stick === 'side'
        ? 'club'
        : 'rip'
    : stick === 'at'
      ? 'swim'
      : stick === 'side'
        ? 'speed'
        : 'spin';

/** How far around the arc a speed rush has to get to the spot behind the tackle (`ARC` times
 *  the blocker's kick-slide back to it, `KICK` yards). */
const ARC = 2.2; // @measure: arc length over the blocker's kick-slide
const KICK = 1.5; // @measure: a tackle's kick-slide back, yards
/** How far across a rusher's hips go to get by a man on a hand move or a spin, yards: half a
 *  man. */
const HIP = 0.4; // @measure: half a man's width
/** The rush options a rusher and a blocker bring. */
export type RushSpot = {
  tried: number;
  set: boolean;
  /** How fast the blocker is going across, toward the side the rusher works, yd/s: a move back
   *  across him has to wait for him to stop. */
  bv: number;
  /** How fast the rusher himself is going that way, yd/s: he has to stop it too to go back. */
  rv: number;
  onEdge: boolean;
  inside: boolean;
  rPad: number;
  bPad: number;
  /** The most the feet push against the ground, unit/s a second (`B.gripOf`). */
  grip: number;
  /** How long the block has held him, seconds (none given: not in it yet). */
  held?: number;
  /** How square the blocker is on his way, 1 right on it to 0 by him (none given: square). */
  square?: number;
};
/**
 * A rush move against one blocker, as the bodies race: how long the rusher needs to finish it
 * and be by the man's hands, and how long the blocker needs to answer it (his reaction, none
 * for a move he has seen this rep, then for a spin back across him the time to stop his feet,
 * then his hands back on him, or on a speed rush his feet to the spot), seconds. A bull rush is
 * no race: it gives the rusher's drive and the blocker's anchor, newtons.
 */
export function rushRace(
  m: RushMove,
  r: B.Physique & B.BodyState,
  b: B.Physique & B.BodyState,
  o: RushSpot,
) {
  const fresh = (x: B.Physique & B.BodyState) => B.freshness(x) * B.steadiness(x),
    // a move he is waiting for (one the rusher showed him this rep) he answers off its first
    // step, with no reaction to see it; any other he has to see first
    answer = o.tried > 0 ? 0 : (b.react * TICK) / B.freshness(b),
    // a spin back across a blocker on the move has to wait for him to stop his feet first
    stop = o.bv / (b.plant * fresh(b)),
    bt = b.slide * fresh(b),
    // the hands a move clears or turns out of come back to punch him as he goes by: his punch
    // over the length of his arm
    hands = punchAt(b, b.arm, 0, YARD);
  // a bull rush is the two bodies' drive and anchor, each by its leverage as any contact
  // weighs it (`B.leverageOf`): his pads, the blocker's pads, set feet and hands inside (the
  // rusher's are inside when the blocker's are not)
  if (m === 'bull')
    return {
      move:
        r.kg *
        B.G *
        r.power *
        fresh(r) *
        B.leverageOf({ pad: o.rPad, set: false, inside: !o.inside }),
      answer:
        b.kg *
        B.G *
        b.power *
        fresh(b) *
        B.leverageOf({ pad: o.bPad, set: o.set, inside: o.inside }),
    };
  if (m === 'speed') {
    const rt = r.top * fresh(r);
    return {
      move: B.runTime(r, ARC * KICK, 0, rt, o.grip),
      answer: answer + B.runTime(b, KICK, 0, bt, o.grip),
    };
  }
  // a spin pivots on his plant foot: he stops his own way across first, then a half turn takes
  // his hips by the man's near hand, as fast as he turns and as fast as his plant swings his
  // hips across. The blocker has to stop his feet the same way, so the spin gains only on a
  // man going across faster than he is
  if (m === 'spin')
    return {
      move:
        o.rv / (r.plant * fresh(r)) +
        Math.max(Math.PI / (r.turn * fresh(r)), Math.sqrt((2 * HIP) / (r.plant * fresh(r)))),
      answer: answer + stop + hands,
    };
  // his hands off him, the hips by in a quick step across: under a taller man's arms (rip),
  // over a shorter one's (swim), or through them (club). They go the way the blocker is going,
  // so his feet already carry him with them (only the spin goes back across a man on the move),
  // and once the blocker feels it his feet slide with him: the step is by only when the hips
  // have gained half a man on the blocker's mirror
  const step = mirrored(
    r.accel * fresh(r),
    b.accel * fresh(b),
    (b.react * TICK) / B.freshness(b),
    HIP,
  );
  return {
    move:
      m === 'rip'
        ? step * (r.height / b.height)
        : m === 'swim'
          ? step * (b.height / r.height)
          : step,
    answer: answer + hands,
  };
}
/**
 * How long a step across takes to gain `gap` yards on a man who mirrors it once he reacts
 * (`react`, seconds), each at his own acceleration (yd/s²), seconds: Infinity if his mirror
 * never lets it. Over a step this short neither gets near his top speed.
 */
function mirrored(mine: number, his: number, react: number, gap: number) {
  const alone = Math.sqrt((2 * gap) / mine);
  if (alone <= react) return alone;
  // 0.5·mine·t² − 0.5·his·(t − react)² = gap
  const a = 0.5 * (mine - his),
    b = his * react,
    c = -(0.5 * his * react * react + gap);
  if (Math.abs(a) < 1e-9) return -c / b;
  const disc = b * b - 4 * a * c; // @code: the quadratic formula
  if (disc < 0) return Infinity;
  const t = (-b + Math.sqrt(disc)) / (2 * a);
  return t > 0 ? t : Infinity;
}
/** Whether a rush move beats the blocker: 1 when it does, -Infinity when not. One roll at the
 *  rating chance by how square the man is (`rushWin`), the same for every move; a speed rush
 *  only off the edge. */
export function rushBeats(
  m: RushMove,
  r: B.Physique & B.BodyState,
  rTech: number,
  b: B.Physique & B.BodyState,
  bTech: number,
  o: RushSpot,
  l: K.Luck,
) {
  if (RUSH[m].edge && !o.onEdge) return -Infinity;
  // every move beats him on one roll at the rating chance, by how square he is (`rushWin`)
  return K.chance(l, rushWin(rTech, bTech, o.held ?? 0, o.square ?? 1)) ? 1 : -Infinity;
}
/** The chance one move beats an even blocker: real college pass rushers win about one rep in
 *  five by two and a half seconds, about four moves. @measure */
const RUSH_EVEN = 0.055;
/** How long a blocker holds a man at his best, seconds: the longer the rep goes, the more each
 *  move beats him (his feet and hands wear on a man who keeps coming), twice as often by this
 *  long, three times by twice it. Nobody holds a man all day. @measure */
const RUSH_HOLD = 2.5;
/**
 * The chance one rush move beats the blocker: the even chance
 * (`RUSH_EVEN`), times the rusher's pass rush over the blocker's pass block to the fourth (ten
 * points better about half again as likely, twenty better about twice as likely), and more the
 * longer the block has held him (`RUSH_HOLD`); and as far as the man is not square on his way
 * (`square`, 1 right on it to 0 by him), that much of the way to a sure win: a man half round
 * him is beaten about half the time, one he is by every time.
 */
export function rushWin(rTech: number, bTech: number, held = 0, square = 1) {
  const q = rTech / Math.max(1, bTech);
  return 1 - (1 - RUSH_EVEN * q * q * q * q * (1 + held / RUSH_HOLD)) * square;
}
/** The share of such moves that get him by, as a rusher reckons his moves: the rating chance
 *  by how square the man is (`rushWin`), none for a speed rush off the edge. */
export function rushShare(
  m: RushMove,
  r: B.Physique & B.BodyState,
  rTech: number,
  b: B.Physique & B.BodyState,
  bTech: number,
  o: RushSpot,
) {
  if (RUSH[m].edge && !o.onEdge) return 0;
  return rushWin(rTech, bTech, o.held ?? 0, o.square ?? 1);
}
/** The rush move that gets a rusher where he is going most often: the share of such moves that
 *  beat the man (`rushShare`), times what one that does gets him (`gets`: round the man, or
 *  for a bull the man driven back into the passer; all of it when not given, as off a run
 *  block). The moves all beat the hands alike (`rushWin`), so of those that get him as far he
 *  goes to the one he has shown least of late. */
export function bestRush(
  r: B.Physique & B.BodyState,
  rTech: number,
  b: B.Physique & B.BodyState,
  bTech: number,
  o: Omit<RushSpot, 'tried'>,
  rushes: readonly string[],
  gets?: (m: RushMove) => number,
) {
  let best: RushMove = 'bull',
    top = -Infinity,
    likeliest = Infinity;
  const at = RUSH_AT;
  at.set = o.set;
  at.bv = o.bv;
  at.rv = o.rv;
  at.onEdge = o.onEdge;
  at.inside = o.inside;
  at.rPad = o.rPad;
  at.bPad = o.bPad;
  at.grip = o.grip;
  at.held = o.held;
  at.square = o.square;
  for (const m of RUSH_MOVES) {
    at.tried = triedOf(rushes, m);
    const share = rushShare(m, r, rTech, b, bTech, at),
      x = share * (gets ? gets(m) : 1);
    // (on a tie, the move he has shown least of late: he mixes them up; and a move that can get
    // him off the man over a bull rush, which only drives him)
    if (
      x > top ||
      (x === top && (at.tried < likeliest || (at.tried === likeliest && best === 'bull')))
    )
      [top, likeliest, best] = [x, at.tried, m];
  }
  return best;
}
/** How many of his moves a blocker has in mind: a move the rusher showed in his last this many
 *  tries is the one he is waiting for. */
export const RUSH_MEMORY = 3; // @measure: the moves a blocker keeps in mind
/** How often move `m` comes among a rusher's last RUSH_MEMORY tries (`rushes`, oldest first). */
export function triedOf(rushes: readonly string[], m: string) {
  let n = 0;
  for (let i = Math.max(0, rushes.length - RUSH_MEMORY); i < rushes.length; i++)
    if (rushes[i] === m) n++;
  return n;
}
/** The spot `bestRush` weighs each move from, written over for each one. */
const RUSH_AT: RushSpot = {
  tried: 0,
  set: false,
  bv: 0,
  rv: 0,
  onEdge: false,
  inside: false,
  rPad: 0,
  bPad: 0,
  grip: 0,
};

// ---------------------------------------------------------------------------------------------
// Fouls: each one is something a body does (a start before the ball, hands still on a man going
// by, a blow from behind) and an official who sees it by how plain it is

/** How far off an official's eye reads how plain a foul is, as a share of plain. */
export const OFFICIAL = 0.35; // @measure: how far off an official reads how plain a foul is
/** Whether the official calls it: what he reads of how plain it is (1 is plain to see). */
export const called = (evident: number, l: K.Luck) => B.percept(evident, OFFICIAL, l) >= 1;
/** How far off an official sees a foul as plainly as it is, yards: farther off, it shows the
 *  less the farther (`sightAt`). */
export const SIGHT = 15; // @measure: an official's clear sight, yards
/** How much of a foul an official sees from this far off, 0 to 1. */
export const sightAt = (yards: number) => Math.min(1, SIGHT / Math.max(yards, 1e-6));
/** How wide an official's eyes take in a play fully around what he is watching (his key),
 *  radians either way of it: about 30 degrees. */
export const FOCUS = Math.PI / 6; // @measure: thirty degrees of focus either way
/** How much of a foul shows out of the corner of an official's eye, well off his key. */
export const CORNER = 0.3; // @measure: the share of a foul seen out of the corner of an eye
/** How much of a foul an official sees by how far off his key it is (radians): all of it in his
 *  focus, falling to the corner of his eye by twice as far off. */
export const attention = (off: number) =>
  off <= FOCUS ? 1 : Math.max(CORNER, 1 - ((1 - CORNER) * (off - FOCUS)) / FOCUS);
/** How much of a foul shows to an official through a man in his line to it. */
export const HIDDEN = 0.5;
/** The change in a man's speed contact has to make to be plain to see, yards a second. */
export const PLAIN = 1;
/** The speed a grab has to take off a man for a hold to be plain, yards a second: a hold is
 *  called on material restriction, the man turned or pulled up, not just slowed by a hand on
 *  him the way every block slows him. */
export const HOLD_PLAIN = 2;
/** How loud a stadium is for the visiting offense, 0 to 1, by the crowd in it: a full big
 *  stadium drowns out the snap count. */
export const crowdNoise = (crowd: number) => clamp(crowd / 100000, 0, 1); // @measure: a full big stadium, people
/** `paceSpread` from the bottom of the rating scale to its top. @scale */
const PACE_SPREAD = [0.3272, 0.05] as const;
/** How far off a chaser judges the pace a carrier will run at, a share of it (one standard
 *  measure): a twentieth for the surest angle, a sixth for a poor one. */
export const paceSpread = (pursuit: number) => B.across(PACE_SPREAD, pursuit);
/** How far off a man sizes up the top speed and burst of a man on the other side, a share of
 *  them (one standard measure), by his reading (AWR): his margin for error on the man's real
 *  ratings, on the same scale as a chaser's read of a carrier's pace (`PACE_SPREAD`). */
export const sizeSpread = (reading: number) => B.across(PACE_SPREAD, reading);
/** `waySpread` from the bottom of the rating scale to its top. @scale */
const WAY_SPREAD = [0.2975, 0.05] as const;
/** How far off a chaser judges the way a carrier is running, radians (one standard measure):
 *  about three degrees for the surest angle, about seventeen for a poor one. */
export const waySpread = (pursuit: number) => B.across(WAY_SPREAD, pursuit);
/** `keySpread` from the bottom of the rating scale to its top. @scale */
const KEY_SPREAD = [0.4665, 0.12] as const;
/** How far off a defender's read of his keys runs on a snap (one standard measure, a share of
 *  the evidence he sees: what shows run looks that much more or less so): about a fifth for a
 *  sure run defender, nearly half for a poor one. */
export const keySpread = (runStop: number) => B.across(KEY_SPREAD, runStop);
/** `worthSpread` from the bottom of the rating scale to its top. @scale */
const WORTH_SPREAD = [0.595, 0.1] as const;
/** How far off a passer's reckoning of what a down is worth runs, a share of it (one standard
 *  measure), by his read of the game. */
export const worthSpread = (reading: number) => B.across(WORTH_SPREAD, reading);
/** `boxSpread` from the bottom of the rating scale to its top. @scale */
const BOX_SPREAD = [1.538, 0.35] as const;
/** How far off a passer places a defender at the line when he counts the box, yards (one
 *  standard measure, depth and width alike): a third of a yard for a sharp reader, a yard and a
 *  half for a poor one. */
export const boxSpread = (reading: number) => B.across(BOX_SPREAD, reading);
/** `judgeSpread` from the bottom of the rating scale to its top. @scale */
const JUDGE_SPREAD = [4.22, 1.25] as const;
/** How far off a returner judges where a kick comes down as it leaves the foot, yards (one
 *  standard measure): a yard and a quarter for the surest hands, about two for a man of 70, more
 *  in a wind (mph) that carries it. He re-reads it all the way down, so what is left of it as his
 *  hands set is small: how far off them the ball comes. */
export const judgeSpread = (hands: number, wind: number) =>
  B.across(JUDGE_SPREAD, hands) * (1 + wind / 15); // @measure: a 15 mph wind doubles the misjudgment
/** `optionSpread` from the bottom of the rating scale to its top. @scale */
const OPTION_SPREAD = [0.377, 0.08] as const;
/** How far off a quarterback judges the time his option key takes to get to him, seconds (one
 *  standard measure): about a tenth for a sharp reader, more than twice that for a poor one. */
export const optionSpread = (reading: number) => B.across(OPTION_SPREAD, reading);
/** `gatherSpread` from the bottom of the rating scale to its top. @scale */
const GATHER_SPREAD = [0.5255, 0.08] as const;
/** How far off a tackler judges the ground he needs to come under control on the man with the
 *  ball, a share of it (one standard measure): a tenth for a sure tackler, more than a third for
 *  a poor one, who comes in too hot to follow a cut or pulls up short of him. */
export const gatherSpread = (tackle: number) => B.across(GATHER_SPREAD, tackle);
/** `closingSpread` from the bottom of the rating scale to its top. @scale */
const CLOSING_SPREAD = [3.77, 0.8] as const;
/** How far off a tackler judges how fast he is closing on the man with the ball, yards a second
 *  (one standard measure): about one for a sure tackler, two and a half for a poor one. */
export const closingSpread = (tackle: number) => B.across(CLOSING_SPREAD, tackle);
/** The kick `judgeSpread` is measured on, yards along the ground. */
export const JUDGED_FLIGHT = 40; // @measure: the kick judgeSpread is measured on, yards
/** How far off a man judges where a ball in the air comes down as it leaves the hand or the
 *  foot, yards (one standard measure): his eye for a ball in flight (`judgeSpread`), over a
 *  flight this long against the kick it is measured on. */
export const flightSpread = (eye: number, wind: number, length: number) =>
  (judgeSpread(eye, wind) * length) / JUDGED_FLIGHT;
/** `startSpread` from the bottom of the rating scale to its top. @scale */
const START_SPREAD = [0.1289, 0.02] as const;
/** How far off a man on the line times his start against the ball, seconds (one standard
 *  measure): about 2 hundredths for the most aware, 6 for one of 60, a little more when he can't
 *  hear the count. */
export const startSpread = (awareness: number, noise: number) =>
  B.across(START_SPREAD, awareness) * (1 + 0.1 * noise); // @measure: a tenth more when he can't hear the count
/** `countSpread` from the bottom of the rating scale to its top. @scale */
const COUNT_TIMING = [0.0595, 0.01] as const;
/** How far off a lineman times his start against his own team's count, seconds (one standard
 *  measure): he and the center go on the same voice in a rhythm he knows, so he misses it by
 *  about 1 hundredth at best and 3 for one of 60. Against a crowd he can't hear it: on a silent
 *  count he times it in his head off the center's cue, as far off it as a man across from him
 *  times the ball (`startSpread`). */
export const countSpread = (awareness: number, noise: number) => {
  const n = clamp(noise, 0, 1);
  return B.across(COUNT_TIMING, awareness) * (1 - n) + startSpread(awareness, noise) * n;
};
/** `beatSpread` from the bottom of the rating scale to its top. @scale */
const BEAT_SPREAD = [0.3574, 0.1] as const;
/** How far off a lineman keeps his place in his passer's cadence, beats (one standard measure):
 *  a tenth of a beat for the most disciplined, a fifth for one of 60. A man who loses it by half
 *  a beat goes on the wrong one (`beatHeard`). */
export const beatSpread = (awareness: number) => B.across(BEAT_SPREAD, awareness);
/** How short of his count a lineman must take a beat of his passer's cadence to go on it, beats:
 *  half a beat on a count he hears, less as a crowd drowns the voice out, and none on a silent
 *  count, where there are no beats to take, only the center's cue (`countSpread`). */
export const beatHeard = (noise: number) => 0.5 * (1 - clamp(noise, 0, 1));
/** How many of his own timing misses (`startSpread`) after the ball a man across the line aims
 *  his start, timing the count's rhythm: as early as he can go without jumping it more than
 *  about once in sixty starts. */
export const JUMP_RISK = 2.4; // @play: about once in sixty
/** How many of his timing misses after the ball a man aims his start when a jump here costs his
 *  side `cost` (a down's worth) and one on first and ten costs `usual`: the same chance of
 *  jumping as `JUMP_RISK` buys him on first and ten, taken as often again as that flag costs
 *  less, and as much more rarely as it costs more. He never aims before the ball itself. */
/** How many of his timing misses after the ball each of `n` men going on one start aims his
 *  own when the whole line together is to be across early no more often than `JUMP_RISK` buys
 *  one man: each takes his share of that chance. */
/** The logistic's slope that lays it closest over a standard bell curve's share below a point
 *  (B.sigmoid(PROBIT * z) against the normal's), the reading back of a share as standard
 *  measures. @code */
const PROBIT = 1.702;
export const lineMargin = (n: number) => {
  const p = B.below(-JUMP_RISK) / Math.max(1, n);
  return -DM.log(p / (1 - p)) / PROBIT;
};
export const jumpMargin = (cost: number, usual: number) => {
  if (!(cost > 0) || !(usual > 0)) return 0;
  const p = Math.min(0.5, (B.below(-JUMP_RISK) * usual) / cost);
  return -DM.log(p / (1 - p)) / PROBIT;
};
/** How much a beat of a passer's cadence looks like the ball going to a man keyed on the ball, 0
 *  to 1 (1: he can't tell it from the ball): a plain beat little; a hard count, barked with a
 *  jerk of the head, about a third for a passer of 60 and a half for the best. A crowd drowns
 *  the voice out. */
export const beatLook = (cadence: number, hard: boolean, noise: number) =>
  (hard ? 0.3 + clamp(cadence - 60, 0, 39) * 0.005 : 0.1) * (1 - clamp(noise, 0, 1)); // @scale: a hard count's look by cadence (60 the middle), a plain beat's
/** `cueSpread` from the bottom of the rating scale to its top. @scale */
const CUE_SPREAD = [0.437, 0.14] as const;
/** How far off a man keyed on the ball tells a cue from the ball going (in `beatLook`'s terms,
 *  one standard measure): about a seventh for the most disciplined, a quarter for one of 60. */
export const cueSpread = (awareness: number) => B.across(CUE_SPREAD, awareness);
/** When a man on the line moves against the ball, seconds after it (before it, below zero): he
 *  means to go a reaction after it (`react`, less the hard count's `draw`), and goes off that by
 *  his timing. */
export const startAt = (react: number, draw: number, spread: number, l: K.Luck) =>
  react - draw + B.slip(spread, l);
/** `alignSpread` from the bottom of the rating scale to its top. @scale */
const ALIGN_SPREAD = [0.278, 0.08] as const;
/** How far off a receiver lines up from his spot on or off the line, yards (one standard
 *  measure): more for a less aware man and when he can't hear the check. */
export const alignSpread = (awareness: number, noise: number) =>
  B.across(ALIGN_SPREAD, awareness) * (1 + 0.3 * noise); // @measure: three tenths more when he can't hear the check
/** How long a man takes to let go of someone he has his hands on once he is beaten, seconds:
 *  his reaction, longer the less disciplined he is (his read), off by about 5 hundredths. */
/** How many reactions the least disciplined man takes to let go (the most disciplined one less
 *  than that), and how far off his timing of it is, seconds. @measure */
const LET_GO = 1.6,
  LET_GO_SPREAD = 0.05;
export const releaseTime = (react: number, read: number, l: K.Luck) =>
  react * (LET_GO - clamp(read, 0, 1)) + B.slip(LET_GO_SPREAD, l);
/** How long a beaten man's hands stay on the man going by, seconds: a beat while the man's hips
 *  are still beside him, less the further past they are (`past`, 0 to 1). A blocker who has not
 *  let go by then has him by the jersey. */
export const handsStayOn = (past: number) => clamp(1 - past, 0, 1) * 0.3; // @measure: a beat's hold on a man going by, seconds
/** The share of beaten men who still have their hands on the man going by. */
export const holdShare = (react: number, read: number, past: number) =>
  1 - B.below((handsStayOn(past) - react * (LET_GO - clamp(read, 0, 1))) / LET_GO_SPREAD);
/** Where a reaching hand lands off where it is meant on another man (a grab at a jersey, a hand
 *  to a ball carrier's chest or the ball), one standard measure, yards: about 12 cm between
 *  equal men, by his skill at it against the other's (body.ts versus). */
export const reachSpread = (skill: number, against: number) =>
  (0.12 / YARD) * B.versus(skill, against); // @measure: a reaching hand's miss between equal men, metres
/** Half the width of a jersey a hand can take hold of, yards. */
export const JERSEY = 0.18 / YARD; // @measure: half a jersey's width a hand can hold
/** The top of a man's shoulder pads standing tall, as a share of his height; and how far his
 *  pad level takes them down from there, from upright (pad level 1) to as low as a man plays
 *  (0), as a share of his height. */
export const SHOULDER = 0.82; // @measure: shoulder pad height over body height
export const PAD_DROP = 0.3; // @measure: how far pad level drops the shoulders, over height
/** The height of the top of a man's shoulder pads, yards: up off the ground by `y` (in the air),
 *  down from standing tall by his pad level. */
export const shoulderAt = (height: number, pad: number, y: number) =>
  y + height * (SHOULDER - PAD_DROP * (1 - clamp(pad, 0, 1)));
/** From the top of the shoulder pads to the bottom of the neck, and how far into the head and
 *  neck a hit lands for it to be as plain as a hit there gets, yards. */
export const NECK_GAP = 0.05 / YARD; // @measure: neck gap above the pads
/** From the top of the shoulder pads down to the middle of the chest, where a hit is aimed. */
export const CHEST_BELOW = 0.2 / YARD; // @measure: chest top below the pads
export const NECK_PLAIN = 0.1 / YARD; // @measure: how far into the neck a hit is plain
/**
 * A hit on a man who can't protect himself (a receiver in his catch, a passer who has let it
 * go): `high` if the hitter's shoulder (`shoulder`, aimed at the man's chest, as low as his pad
 * level gets it, `shoulderAt`) lands at the
 * man's head or neck (above `neck`, the top of his pads at his posture and NECK_GAP), off his
 * aim by his swing (`swing`, standard measures: a tackle's own) times his hit spread, which is
 * targeting; otherwise `late` if he had the time to pull up from it (`could`, seconds, against
 * `late`) and didn't. Either is a foul only as the crew sees it (`sees`, how plain it is to an
 * eye right on it: a tenth of a second past what he could have done is plain). Speed in m/s.
 */
/** How far past the time he had to pull up a hit has to land to be plain, seconds. @measure */
const LATE_PLAIN = 0.1;
/** The speed a hit has to come in at to be a foul, m/s: slower it is a man running into him. @measure */
const HIT_FOUL_SPEED = 3;
export function hitFoul(
  o: {
    speed: number;
    late: number;
    could: number;
    shoulder: number;
    neck: number;
    tackle: number;
    /** A hit after the whistle on a man down: one he was into before he could pull up from it
     *  was on a live runner, as any tackle (no man defenseless yet), and is no foul at all. */
    dead?: boolean;
  },
  swing: number,
  sees: (evident: number) => boolean,
): 'high' | 'late' | null {
  if (o.speed < HIT_FOUL_SPEED || (o.dead && o.late <= o.could)) return null;
  const into = o.shoulder + swing * hitSpread(o.tackle) - o.neck;
  if (into > 0 && sees(into / NECK_PLAIN)) return 'high';
  return o.late > o.could && sees((o.late - o.could) / LATE_PLAIN) ? 'late' : null;
}
/** A tackler's high hand landing on the face mask or in the collar: he reaches for the top of
 *  the chest with it, and it lands off where he means by his reach spread, as far off as his
 *  whole swing is (`swing`, its miss across and up in standard measures, the one the wrap and the
 *  hit land off by); the face mask is 30 cm above that from in front or the side, the back of
 *  the collar 28 cm above it from behind, each a head wide. */
/** Half a helmet's width, and the bands above the top of the chest the face mask's bars (from
 *  in front or the side) and the back collar (from behind) span, yards: a hand landing higher
 *  still goes over his head. */
const HEAD_HALF = 0.1 / YARD, // @measure: half a helmet's width
  MASK_LOW = 0.3 / YARD, // @measure: face mask band above the chest
  MASK_HIGH = 0.5 / YARD,
  COLLAR_LOW = 0.28 / YARD, // @measure: back collar band above the chest
  COLLAR_HIGH = 0.4 / YARD; // @measure: back collar band above the chest
export function tackleHand(tackle: number, angle: TackleAngle, swing: readonly [number, number]) {
  if (angle === 'dive' || angle === 'sack') return null;
  const spread = tackleReach(tackle),
    across = swing[0] * spread,
    up = swing[1] * spread;
  if (Math.abs(across) >= HEAD_HALF) return null;
  if (angle === 'behind') return up > COLLAR_LOW && up < COLLAR_HIGH ? 'collar' : null;
  return up > MASK_LOW && up < MASK_HIGH ? 'mask' : null;
}

// ---------------------------------------------------------------------------------------------
// The ball carrier and the tackle

/** How the tackler meets him. */
export type TackleAngle = 'front' | 'side' | 'behind' | 'dive' | 'sack' | 'shove';

/**
 * How much of a tackler's arms get round a carrier, 0 none to 1 a full wrap: he wraps where he
 * sees the carrier and lands off that by his hit spread, so `miss` (yards across his line from
 * the carrier's middle) is where the carrier really is against where his arms close; past his
 * arm's length he has only air.
 */
export const wrapShare = (miss: number, arm: number) => clamp(1 - Math.abs(miss) / arm, 0, 1);
/** How far off a carrier times his move on a tackler, seconds (one standard measure): his read
 *  of the tackler coming, about 7 hundredths between equal men at any level (body.ts versus). */
export const moveTiming = (skill: number, against: number) => 0.07 * B.versus(skill, against); // @measure: move timing between equal men, seconds
/** How much of a wrap has to get round a carrier for the hands to meet behind him (round both
 *  legs, on a dive). */
export const CLASP = 0.5;
/** Cloth on cloth: a sleeve and a forearm sliding on a jersey. */
export const CLOTH = 0.6; // @measure: cloth on cloth friction
/** How much more hooked fingers hold against a pull than the hand squeezes: a hand hangs a
 *  man's weight it could never crush. */
export const HOOK = 2;
/** How hard a grab holds a man pulling away, newtons: a fist closed round his jersey, the cloth
 *  wrapped in it, hangs on with the fingers' hook rather than the hand's squeeze (`HOOK`); it
 *  comes off only when the cloth tears out of it. */
export const fistGrip = (b: B.Physique) => HOOK * B.handSqueeze(b);
/** How hard a tackler's arms hold a carrier, newtons, by where his hands end up. Met behind him,
 *  the hands hook on each other and hold with the fingers' hang, not by friction; short of that
 *  each is a fist in his jersey, the cloth wrapped in it, as much of it as got round him. Either
 *  way the arms squeeze him against the tackler's chest as far as they are round him, cloth on
 *  cloth. */
export function wrapGrip(t: B.Physique, share: number) {
  const squeeze = B.handSqueeze(t),
    hands = share >= CLASP ? 2 * HOOK * squeeze : 2 * squeeze * (share / CLASP);
  return hands + squeeze * 1.6 * share * CLOTH; // @measure: two arms' squeeze, about one and a half hands' worth
}
/** What a carrier's legs drive with, newtons: up to about his weight's worth by his strength,
 *  less off balance and tired. */
export const legDrive = (c: B.Physique & B.BodyState) =>
  c.kg * B.G * c.power * 0.8 * B.steadiness(c) * B.freshness(c); // @measure: legs drive with up to eight tenths of his weight
/** How hard a man pulls a ball he has his hands on out of another's, newtons: his arms and
 *  his weight leaning back, about half his weight's worth by his strength, less off balance. */
export const armPull = (b: B.Physique & B.BodyState) =>
  b.kg * B.G * b.power * 0.5 * B.steadiness(b) * B.freshness(b);
/** How hard a locked arm drives a man off, newtons: his weight behind a straight arm, a bit
 *  more than a pull by his strength, less off balance and tired. */
export const armPush = (b: B.Physique & B.BodyState) =>
  b.kg * B.G * b.power * 0.6 * B.steadiness(b) * B.freshness(b); // @measure: a straight arm drives with six tenths of his weight
/** How far a tackler's body gives as a carrier's weight comes onto his arms (he turns with him,
 *  his feet slide, he is carried a step), metres. */
export const GIVE = 0.5;
/**
 * Whether a wrap catches a carrier. The arms have to take out the speed the collision left
 * between the two (`rel`, m/s: the carrier's momentum against the tackler's) over as far as they
 * can slide on him before they are off (his arm's length times the share round him) and the
 * tackler's body gives, while the carrier's legs keep driving him out of them for as much of
 * their drive as goes away from the tackler (`away`, 0 running into him to 1 running straight
 * away): the work their hold does over the slide against the energy of the hit and the work of
 * the legs. Caught, the carrier is in the tackler's arms, and the pile takes it from there.
 */
/**
 * The speed a wrap takes out of what it got round, m/s: the work its hold does over the slide
 * (`wrapHolds`), against the carrier's legs driving out of it, as far as it goes against the
 * speed between them. Round his legs on a dive, it is taken out of his legs alone while his body
 * goes on over them: a trip, even when the arms can't hold him.
 */
export function wrapTakes(
  t: B.Physique,
  c: B.Physique & B.BodyState,
  share: number,
  rel: number,
  away: number,
  unit: number,
) {
  if (share <= 0) return 0;
  const mu = (t.kg * c.kg) / (t.kg + c.kg),
    slide = t.arm * unit * (share >= CLASP ? 1 : share) + GIVE,
    work = Math.max(0, (wrapGrip(t, share) - legDrive(c) * clamp(away, 0, 1)) * slide);
  return Math.min(rel, Math.sqrt((2 * work) / mu));
}
export function wrapHolds(
  t: B.Physique,
  c: B.Physique & B.BodyState,
  share: number,
  rel: number,
  away: number,
  unit: number,
) {
  if (share <= 0) return false;
  // hooked behind him the arms can't slide off: they hold over the whole of the arm's give as
  // the tackler is swung round onto him; short of that, as far as they are round him
  const mu = (t.kg * c.kg) / (t.kg + c.kg),
    slide = t.arm * unit * (share >= CLASP ? 1 : share) + GIVE;
  return 0.5 * mu * rel * rel <= (wrapGrip(t, share) - legDrive(c) * clamp(away, 0, 1)) * slide;
}
/** How far a braced man's feet are spread under him to the side over the height of his
 *  weight above them: past that much sideways pull for his weight he goes over. */
export const BRACE = 0.35; // @measure: the share of his weight a man braces with
/** How far back a man hanging on another sits his weight, as the share of it that pulls
 *  sideways (about 15 degrees off upright). */
export const HANG = 0.27; // @measure: the fingers' hang, a share of squeeze
/** How far over a man can lean and still get his feet back under him, radians. */
export const TIP = 0.6; // @measure: the share of weight past which a man tips
/** How high a man's weight is carried, as a share of his height. */
export const HIPS = 0.55; // @measure: hip height over body height
/** How hard a man wrapped on a carrier pulls him over, newtons: his legs driving as far as he
 *  drives where he pulls (`drive`), or his weight sat back hanging on him, whichever is more, as
 *  far as his arms are round him. */
export const pullOver = (t: B.Physique & B.BodyState, share: number, drive: number) =>
  share * Math.max(legDrive(t) * drive, t.kg * B.G * HANG);
/** How hard a carrier stands against being pulled over, newtons: his weight over his braced
 *  feet, less off balance and tired, and less as the arms round his legs bind them (`bound`, 0
 *  to 1). */
export const standUp = (c: B.Physique & B.BodyState, bound: number) =>
  c.kg * B.G * BRACE * (1 - 0.5 * clamp(bound, 0, 1)) * B.steadiness(c) * B.freshness(c);
/** How fast a carrier tips over under a pull, radians a second²: a body pivoting on the edge of
 *  his feet (all his weight at his hips, `height` meters tall), the pull past what he stands
 *  against turning him over, and what he stands against past the pull righting him. */
export const tipping = (pull: number, stand: number, kg: number, height: number) =>
  (pull - stand) / (kg * HIPS * height);

/** How hard a carrier holds the ball, newtons: tucked, his hand over the point and his forearm
 *  squeezing it to his ribs, as tight as his ball security keeps it; both arms over it covering
 *  up; a passer holding it out to throw has only his hand on it; a spin or a hurdle throws it
 *  away from his body; a man who never saw the hit coming isn't squeezing. */
export function carryGrip(
  c: B.Physique,
  o: {
    security: number;
    guard: boolean;
    sack: boolean;
    loose: boolean;
    blind: boolean;
    wet: boolean;
  },
) {
  const tight = B.across(CARRY_TIGHT, o.security) * (o.blind ? BLIND_CARRY : 1);
  if (o.sack) return B.grip(c, 1, friction(o.wet), BLIND_CARRY * tight);
  return B.grip(c, o.guard ? 2 : 1, friction(o.wet), tight, !o.loose);
}
/** How much of his grip a carrier's hand and forearm close on the ball with, the loosest
 *  carrier to the surest; hit from where he can't see it coming (or in a passer's hand as he is
 *  sacked), this share of it. @measure */
const CARRY_TIGHT = [0.7, 0.997] as const,
  BLIND_CARRY = 0.6;
/** What a forearm round the ball weighs, kg, with the ball. */
export const CARRY_KG = 3.5; // @measure: forearm and ball mass
/** Whether a blow on the ball and the arm round it pries it out: the blow's force (a shoulder or
 *  helmet at `speed`, m/s, or a punch at the ball) against the carrier's grip on it. */
export const pried = (gripN: number, punch: boolean, speed: number) =>
  !B.holds(gripN, B.impulse(punch ? HAND_KG : HIT_KG, CARRY_KG, speed), punch ? SLAP : PADDED);
/** How fast a blow that pried the ball out sends it off his arm, m/s: what the blow had left
 *  over what his grip took out of it in the contact, on the ball and the arms round it. */
export const popSpeed = (gripN: number, punch: boolean, speed: number) =>
  Math.max(
    0,
    B.impulse(punch ? HAND_KG : HIT_KG, CARRY_KG, speed) - gripN * (punch ? SLAP : PADDED),
  ) / CARRY_KG;
/** Where the ball is on a carrier, across from his middle toward the arm he carries it in,
 *  yards; and how much of it shows past the arm round it to a blow, each way. */
export const BALL_SIDE = 0.2 / YARD; // @measure: ball's place off the carrier's middle
export const BALL_HALF = 0.08 / YARD; // @measure: ball showing past the arm, each way

// ---------------------------------------------------------------------------------------------
// Routes, coverage and the catch

/** How long a route runner keeps his head and shoulders up the stem after his hips have turned
 *  into the break, seconds: his selling of it. */
/** sellOf from the bottom of the rating scale to its top, seconds. @scale */
const SELL = [0.04, 0.1588] as const;
export const sellOf = (routes: number) => B.across(SELL, routes);
/** How long a cover man is late seeing a receiver's break, seconds: he reads it off the hips as
 *  far as his coverage keeps his eyes there and off the shoulders for the rest, so the sell
 *  fools him that share of its length; his read of it is off by about 4 hundredths. */
export const breakSeen = (routes: number, coverage: number, l: K.Luck) =>
  Math.max(0, B.percept(sellOf(routes) * (1 - clamp(coverage, 0, COVER_TOP) / COVER_TOP), 0.04, l)); // @scale: a read off by 4 hundredths
/** Coverage that reads every break off the hips. */
export const COVER_TOP = 120; // @scale: the top of the rating scale and past it

/** `roomSpread` from the bottom of the rating scale to its top. @scale */
const ROOM_SPREAD = [1.488, 0.3] as const;
/** How far off a man with the ball reads the room a way gives him, yards, one standard measure:
 *  about two thirds of a yard for a starter, a third for the best. He leaves the way he is on
 *  only for one that reads better by more than that. */
export const roomSpread = (vision: number) => B.across(ROOM_SPREAD, vision);
/** How far off a quarterback judges the race he reads at the mesh (which man the key gets to
 *  first, or whether he gets back behind the throw), seconds, one standard measure: about a
 *  third of a second for a starter, a quarter for the best. */
export const readSpread = (reading: number) => 1.13 / (1 + clamp(reading, 0, 120) * 0.04); // @scale: a passer's read spread falling with his reading
/** The skill a man reckons a man of the other side has where he can't know it: he reads bodies
 *  and eyes, not ratings, so every man he faces is a starter to him. */
export const SEEN_SKILL = 70; // @scale: an ordinary man's skill on the rating scale
/** A football's mass, kg. */
export const BALL_KG = 0.42; // @rule: the ball's weight, 14 to 15 ounces
/** How far each way from the middle of a pair of hands the ball can come and still be caught
 *  clean, yards: the basket two hands make, about a hand's span. */
export const POCKET = 0.12 / YARD; // @measure: a pair of hands' pocket, each way
/** How far each way from the middle of a hand the ball can come and still touch it, yards: half
 *  a hand and half the ball. */
export const FINGERTIP = 0.21 / YARD; // @measure: fingertip reach past the pocket
/** How long a man needs the ball in his eyes to get his hands set for it, seconds. */
export const SET_HANDS = 0.4; // @measure: seconds to set the hands
/** The friction of the ball in the hands: leather on a glove, dry and wet. */
export const friction = (wet: boolean) => (wet ? 0.5 : 0.8); // @measure: leather on gloves, wet and dry
/** `handSpread` from the bottom of the rating scale to its top: set so that across the ratings
 *  the balls put on a man's hands drop about as often as college catchable balls do (one in
 *  twenty), a 75 catching about 96 in 100 at the chest and fewer stretched or at the sideline,
 *  the surest hands all but every one. @scale */
const HAND_SPREAD = [0.1, 0.024] as const;
/** Where a man's hands land off where he puts them for a ball, one standard measure, yards:
 *  about 2.4 cm for the surest hands there are, 4.2 for a 75, 6.2 for a 50. */
export const handSpread = (hands: number) => B.across(HAND_SPREAD, hands) / YARD;
/** `closeSpread` from the bottom of the rating scale to its top (as `HAND_SPREAD`). @scale */
const CLOSE_SPREAD = [0.0115, 0.0038] as const;
/** How far off he closes them, seconds: about 3.8 ms for the surest hands, 5.7 for a 75. */
export const closeSpread = (hands: number) => B.across(CLOSE_SPREAD, hands);

/**
 * Each catch: how much harder it is to put the hands right there than at the chest, where they
 * are in front of the eyes (low, over the shoulder, stretched out in the air or diving, the
 * hands work further from the eyes), and how far, metres, the hands can ride back with the ball
 * as they close (into the chest a long way; at full stretch or diving hardly at all).
 */
export const CATCH: Record<string, { spread: number; give: number }> = {
  'catch-chest': { spread: 1, give: 0.3 }, // @measure: hands spread and give by catch
  // in stride: the same hands at the chest, the body running on under them
  'catch-run': { spread: 1, give: 0.3 }, // @measure: hands spread and give by catch
  // one hand at the end of his arm: the eyes far from it, no second hand to trap it
  'catch-one-hand': { spread: 1.9, give: 0.1 }, // @measure: hands spread and give by catch
  // a ball off his hands, played again in front of him with his eyes on it all the way
  'catch-juggle': { spread: 1.2, give: 0.25 }, // @measure: hands spread and give by catch
  'catch-high': { spread: 1.15, give: 0.26 }, // @measure: hands spread and give by catch
  'catch-low': { spread: 1.3, give: 0.22 }, // @measure: hands spread and give by catch
  'catch-shoulder': { spread: 1.35, give: 0.26 }, // @measure: hands spread and give by catch
  'catch-sideline': { spread: 1.4, give: 0.22 }, // @measure: hands spread and give by catch
  'catch-leap': { spread: 1.5, give: 0.2 }, // @measure: hands spread and give by catch
  'jump-ball': { spread: 1.45, give: 0.2 }, // @measure: hands spread and give by catch
  'catch-dive': { spread: 2.2, give: 0.12 }, // @measure: hands spread and give by catch
  'catch-kick': { spread: 0.9, give: 0.4 }, // @measure: hands spread and give by catch
  'catch-pitch': { spread: 0.8, give: 0.35 }, // @measure: hands spread and give by catch
  // a snap: back to him at the chest, his eyes on it all the way from the snapper's hands
  'catch-snap': { spread: 0.7, give: 0.4 }, // @measure: hands spread and give by catch
};
/** Hands put up for a ball out of any other move (a defender's hands in the lane, on the run). */
const HANDS_UP = { spread: 1.5, give: 0.15 }; // @measure: a hand put up, not set for a catch

/** A pair of hands going to a ball. */
export type Hands = {
  /** His hands (a defender's ball skills, a contested ball's contested catching). */
  hands: number;
  move: string;
  /** How far out his hands reach for it, as a share of his catch's reach. */
  off: number;
  wet: boolean;
  /** The ball's speed, yards a second. */
  speed: number;
  /** Seconds he has had it in his eyes; a receiver it was thrown to has had it all the way. */
  seen?: number;
  /** 0 square to where it comes from, 1 his back to it. */
  turned?: number;
};
/** `handsFor`'s answer, written over by each ask (it is asked many times a tick, and each
 *  answer is read before the next ask). */
const HANDS_OUT = { place: 0, window: 0, timing: 0 };
/**
 * His hands' spreads for this ball: where they land (yards, one standard measure each way),
 * how long he has to close them as it comes in (seconds each way, his give over its speed), and
 * how far off he closes them. A ball he has had in his eyes less than SET_HANDS finds his hands
 * still moving to it (a ball knocked off its line, `tipped`, he has had in his eyes on its new
 * line only since the knock: the caller's `seen`); a body turned from it puts them there blind;
 * at the end of his reach the arms are straight, less sure and with no give left; a wet ball
 * squirts out of hands that don't squeeze at once. The kind of catch he makes (attacking it,
 * looking it in) is what his body does round it (an arm into the man on him, the tuck after),
 * not his hands.
 */
/** The share of his hands' give a man loses at the end of his reach: arms out straight have
 *  little left to give with the ball. @measure */
const REACH_GIVE = 0.6;
export function handsFor(o: Hands): {
  readonly place: number;
  readonly window: number;
  readonly timing: number;
} {
  const c = CATCH[o.move] ?? HANDS_UP,
    off = Math.max(0, o.off),
    unset = unsetOf(o.seen),
    turned = 1 + 2 * clamp(o.turned ?? 0, 0, 1),
    give = c.give * (1 - REACH_GIVE * Math.min(1, off));
  const h = HANDS_OUT;
  h.place = handSpread(o.hands) * c.spread * (1 + off * off) * unset * turned;
  // a wet ball slides on in hands that close on it: they stop it in their give only as well as
  // the leather grips, against a dry one
  h.window = ((friction(o.wet) / friction(false)) * give) / (o.speed * YARD);
  h.timing = closeSpread(o.hands) * unset;
  return h;
}
/** How much a ball he has not had in his eyes long enough spreads his hands: 1 set, 3 not
 *  seen at all. */
const unsetOf = (seen = Infinity) => 1 + 2 * clamp(1 - seen / SET_HANDS, 0, 1);
/** Hands closing on a ball: where they landed off it (yards, across and up) and how far off
 *  they closed (seconds), whether it is in the pocket on time (`clean`), and whether it touched
 *  them at all. */
export type Try = { e: [number, number]; t: number; clean: boolean; touch: boolean };
export function handsTry(o: Hands, l: K.Luck): Try {
  const h = handsFor(o),
    e = B.placement(h.place, l),
    t = B.slip(h.timing, l),
    inside = (r: number) => Math.abs(e[0]) <= r && Math.abs(e[1]) <= r;
  return { e, t, clean: inside(POCKET) && Math.abs(t) <= h.window, touch: inside(FINGERTIP) };
}
/** The share of such balls that stick, as a staff or a passer reckons it: in the pocket both
 *  ways and closed in time. */
export function catchShare(o: Hands) {
  const h = handsFor(o),
    p = B.within(0, POCKET, h.place);
  return p * p * B.within(0, h.window, h.timing);
}
/** The share of such balls a hand touches at all. */
export function touchShare(o: Hands) {
  const p = B.within(0, FINGERTIP, handsFor(o).place);
  return p * p;
}

/** `swatSpread` from the bottom of the rating scale to its top. @scale */
const SWAT_SPREAD = [0.051, 0.0114] as const;
/** A hand put up at a ball flying by: how far off its timing is, seconds, a ball met not in his
 *  own catch but crossing in front of him (about 15 ms for the best, 23 for a starter). */
export const swatSpread = (ballSkills: number) => B.across(SWAT_SPREAD, ballSkills);
/** The time each way a ball takes to go by a hand, seconds: across the hand and its own
 *  length. */
export const crossing = (speed: number) =>
  (2 * FINGERTIP * YARD + 2 * BALL_HALF_LONG * YARD) / (2 * speed * YARD);
/**
 * A hand going up at a ball flying by inside his reach (`off` of it out): where it lands is his
 * hands for a ball that far out, as long as he has had it in his eyes, and when is his timing
 * for a ball crossing in front of him. Inside his fingertips while it goes by, he gets a hand on
 * it; in the pocket of his hands, set for it and closed in time, he catches it.
 */
export function laneTry(o: Hands, l: K.Luck): Try {
  const h = handsFor(o),
    e = B.placement(h.place, l),
    t = B.slip(swatSpread(o.hands) * unsetOf(o.seen), l),
    inside = (r: number) => Math.abs(e[0]) <= r && Math.abs(e[1]) <= r,
    touch = inside(FINGERTIP) && Math.abs(t) <= crossing(o.speed);
  return {
    e,
    t,
    touch,
    clean:
      touch &&
      inside(POCKET) &&
      (o.seen ?? Infinity) >= SET_HANDS &&
      Math.abs(t) <= Math.min(h.window, crossing(o.speed)),
  };
}
/** The shares of such balls a hand gets to and catches, as a passer reckons them. */
export function laneShare(o: Hands) {
  const h = handsFor(o),
    timing = swatSpread(o.hands) * unsetOf(o.seen),
    tip = B.within(0, FINGERTIP, h.place),
    pocket = B.within(0, POCKET, h.place);
  return {
    touch: tip * tip * B.within(0, crossing(o.speed), timing),
    caught:
      (o.seen ?? Infinity) >= SET_HANDS
        ? pocket * pocket * B.within(0, Math.min(h.window, crossing(o.speed)), timing)
        : 0,
  };
}

/** What a shoulder or forearm driving into a man weighs in the blow, kg, and his arms with the
 *  ball in them. */
export const HIT_KG = 8; // @measure: helmet and shoulder mass in a hit
export const ARMS_KG = 4; // @measure: a pair of arms' mass
/** How long a blow through pads lasts, seconds; a bare hand on the ball, less. */
export const PADDED = 0.02; // @measure: padded contact time, seconds
export const SLAP = 0.008; // @measure: a slap's contact time, seconds
/** A forearm and hand swung at the ball, kg, and how fast a hand swings, yards a second. */
export const HAND_KG = 2.5; // @measure: a hand's mass in a punch at the ball
export const SWING = 7 / YARD; // @measure: a hand's swing speed
/** How wide the arms and the ball in them are to a blow, each way from the hands, yards. */
export const ARMS_HALF = 0.15 / YARD; // @measure: half a pair of arms' width
/** `hitSpread` from the bottom of the rating scale to its top. @scale */
const HIT_SPREAD = [0.575, 0.08] as const;
/** Where a hit lands off where the hitter aims it on the man as he sees him, one standard
 *  measure, yards: about 8 cm for the surest tackler, 18 for an ordinary one, more the poorer he
 *  is. It is his own execution: how hard the man is to read is already in where he sees him (his
 *  perception of him), and what the man does about the hit (a cut, a spin, a stiff arm, his
 *  hands on the ball) moves him or the ball off it on its own. */
export const hitSpread = (tackle: number) => B.across(HIT_SPREAD, tackle) / YARD;
/** `tackleReach` from the bottom of the rating scale to its top. @scale */
const TACKLE_REACH = [0.3767, 0.05] as const;
/** Where a tackler's free hand lands off where he means it on the man as he sees him, one
 *  standard measure, yards: about 5 cm for the surest tackler, 12 for an ordinary one. */
export const tackleReach = (tackle: number) => B.across(TACKLE_REACH, tackle) / YARD;

/** How much of their squeeze hands closing on a ball have on it yet: a catch's hands aren't
 *  clenched until it is tucked away. */
export const CLOSING = 0.5;
/** Whether a blow on the arms as they close on the ball (a man closing at `speed`, yards a
 *  second) jars the hands apart: the blow's force on the arms and ball against the squeeze of
 *  the two hands on it. */
export const jarred = (holder: B.Physique, wet: boolean, speed: number) =>
  !B.holds(
    B.grip(holder, 2, friction(wet), CLOSING),
    B.impulse(HIT_KG, ARMS_KG + BALL_KG, speed * YARD),
    PADDED,
  );
/** The odds a cover man on the receiver as the ball gets to his hands (in his reach, on the man
 *  or at the ball) wins it from him, between equal men with the ball in his eyes: one in two.
 *  @rule: an even fight at the catch point is a coin flip */
const CONTEST_EVEN = 1;
/** How much of those odds a man with his back to the ball has, timing his hand off the
 *  receiver's going up: he can only play through the hands, half the odds. @rule */
const CONTEST_BLIND = 0.5;
/**
 * The catch point, rated: the chance a cover man on the receiver as the ball gets to his hands
 * (`sees` the ball in his eyes, else timing his hand off the receiver's) wins it, his ball skills
 * against the receiver's contested catching. Even men with the ball in his eyes, one in two
 * (`CONTEST_EVEN`); with his back to it half the odds (`CONTEST_BLIND`), one in three; every
 * `B.VERSUS` points between them doubles or halves the odds. Won, it comes out (his to catch
 * only if he plays the ball, with his own hands on it); lost, it is the receiver's to catch.
 */
export const contestWin = (ballSkills: number, contested: number, sees: boolean) => {
  const o = (sees ? CONTEST_EVEN : CONTEST_EVEN * CONTEST_BLIND) * B.versus(contested, ballSkills);
  return o / (1 + o);
};
/** Whether a hand swung into the ball (`share` of it squarely on the ball, `closing` the
 *  swinger's own speed into it, yards a second) knocks it out of hands that have it (`hands`
 *  of them with `squeeze` of their grip on it, `hug` cradled against the body). */
export const knocksOut = (
  holder: B.Physique,
  hands: number,
  hug: boolean,
  wet: boolean,
  squeeze: number,
  share: number,
  closing: number,
) =>
  !B.holds(
    B.grip(holder, hands, friction(wet), squeeze, hug),
    B.impulse(HAND_KG, BALL_KG, (SWING + Math.max(0, closing)) * YARD * clamp(share, 0, 1)),
    SLAP,
  );
/** How much of a hand is on the ball, by how far from its middle the ball met it. */
export const onHand = (e: [number, number]) =>
  clamp(1 - Math.max(Math.abs(e[0]), Math.abs(e[1])) / FINGERTIP, 0, 1);
/** How far a ball bouncing on the grass hops off where a man reads it will be, yards. */
export const HOP = 0.06 / YARD; // @measure: a hop's height
/** A man running through a loose ball to pick it up: his hands go down to it at a run, twice as
 *  far from his eyes as a ball at the chest, and the ball hops off where he reads it. In the
 *  pocket of his hands he has it clean; off it, it squirts on ahead of him. */
export function scoops(ballSkills: number, l: K.Luck) {
  const spread = K.len(handSpread(ballSkills) * 2, HOP),
    e = B.placement(spread, l);
  return { clean: Math.abs(e[0]) <= POCKET && Math.abs(e[1]) <= POCKET, e };
}

// ---------------------------------------------------------------------------------------------
// The ball through the air

/** A spiral: a light drag (Cd about 0.1 on 0.023 m² for 0.42 kg). Per yard. */
export const SPIRAL = 0.0032 * YARD; // @measure: a spiral's drag
/** A kicked ball tumbling end over end drags about twice as hard. */
export const TUMBLE = 0.0068 * YARD; // @measure: a tumbling ball's drag
/** A punt spiral, between the two. */
export const PUNT_SPIRAL = 0.0045 * YARD; // @measure: a spread punt's drag

/** How fast the ball leaves his hand at full effort, yards a second: a starter about 24 m/s. */
export const armSpeed = (armStrength: number) => (17.5 + armStrength * 0.095) / YARD; // @scale: about 24 m/s for a starter, 27 for the strongest arm
/**
 * The longest a passer throwing at `speed` (yards a second, `armSpeed`) can put a spiral through
 * air of this `density` (weather.ts) with the wind `along` and `across` his way (yards a
 * second), yards along it from his hand to where it comes down to a catch's height: the one law
 * of a ball in the air (run.ts `airAt`, closed form) at each angle, the farthest found by a
 * golden-section search over the angle (worked out once per arm, to the hundredth, and air).
 */
export function throwRange(speed: number, density: number, along = 0, across = 0) {
  const v = Math.round(speed * 100) / 100, // @code: an arm worked out to the hundredth
    wa = Math.round(along * 10) / 10, // @code: wind to the tenth
    wc = Math.round(Math.abs(across) * 10) / 10, // @code: wind to the tenth
    key = `${v}:${density}:${wa}:${wc}`;
  let r = RANGES.get(key);
  if (r === undefined) {
    const k = SPIRAL * density,
      carry = (th: number) =>
        carryAlong(v * DM.cos(th), v * DM.sin(th), k, RELEASE_HIGH - CATCH_HIGH, wa, wc);
    r = Math.max(0, carry(bestAngle(carry)));
    if (RANGES.size > 4096) RANGES.clear(); // @code: cache size
    RANGES.set(key, r);
  }
  return r;
}
const RANGES = new Map<string, number>();
const ORIGIN = [0, 0, 0] as const;
/** A throw's release and a catch's height, yards, for a throw's range (`throwRange`). */
const RELEASE_HIGH = 2, // @measure: a release's height
  CATCH_HIGH = 1.3; // @measure: a catch's height
/**
 * How far along its way a ball let go at `vh` along the ground and `vy` up gets through the air
 * (drag `k`, the wind `along` and `across` its way) by the time it is `drop` below where it was
 * let go, going down (run.ts `airAt` and `airDown`, the one law, closed form); none when it
 * never gets that low.
 */
export function carryAlong(vh: number, vy: number, k: number, drop: number, along = 0, across = 0) {
  const v = [vh, vy, 0],
    air: K.Air = { drag: k, wind: [along, across] },
    top = K.airAt(ORIGIN, v, air, GRAVITY, K.airTop(v, air, GRAVITY));
  if (top[1] < -drop) return 0;
  return K.airAt(ORIGIN, v, air, GRAVITY, K.airDown(v, drop, air, GRAVITY))[0];
}
/** The angle up in (0.05, 1.45) radians at which a carry is longest: golden-section search. */
function bestAngle(carry: (th: number) => number) {
  const phi = (Math.sqrt(5) - 1) / 2; // @code: the golden ratio's share
  let a = 0.05, // @code: the angles searched
    b = 1.45; // @code
  let c = b - phi * (b - a),
    d = a + phi * (b - a),
    fc = carry(c),
    fd = carry(d);
  // @code: to a thousandth of a radian
  while (b - a > 1e-3) {
    if (fc > fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = carry(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = carry(d);
    }
  }
  return (a + b) / 2;
}
/** How fast his foot sends it at full power, yards a second: a starter (70) about 28 m/s, which
 *  carries a place kick over the bar from about 55 and a punt about 57 in the air with a hang
 *  of four and a half seconds (`kickFlight`); the best near 31. */
export const legSpeed = (kickPower: number) => (22 + kickPower * 0.09) / YARD; // @scale: 28 m/s for a starter, 31 for the best
/** How far a kicker's swing sends the ball off the line he means, one standard measure, in
 *  radians: a sure kicker about two and a half degrees, a shaky one past four. */
export const kickSpread = (kickAccuracy: number) => ((6.5 - kickAccuracy * 0.045) * Math.PI) / 180; // @scale: degrees of kick spread by accuracy
/** The share of his leg a kicker's grooved swing uses: past it he is swinging harder than he
 *  can control. */
export const GROOVE = 0.85; // @measure: the share of his leg a grooved swing uses
/** How far past his groove a swing this hard is, from none at the groove to all at his whole leg. */
export const strain = (power: number) => clamp((power - GROOVE) / (1 - GROOVE), 0, 1);
/** How much wider his swing sprays the harder he goes past his groove: half again at all his
 *  leg has. */
export const kickEffort = (power: number) => 1 + 0.5 * strain(power);
/** A swing muscled past the groove catches the ball thin: one standard measure of it, at all his
 *  leg has, costs this share of the speed off the foot and drops the launch this far (radians),
 *  so the kick comes off softer and lower. Within his groove he strikes it clean. */
export const MISHIT = 0.05; // @measure: speed a thin contact costs
export const MISHIT_LOW = 0.06; // @measure: launch a thin contact drops
/** `dropSpread` from the bottom of the rating scale to its top. @scale */
const DROP_SPREAD = [0.496, 0.1] as const;
/** How far off a punter drops the ball to his foot, radians of its nose off the line he means
 *  it to lie on, one standard measure each way (up and down, and across): about 6 degrees for
 *  the surest, 15 for one of 60; half again on a wet ball and with a rusher in his face, and
 *  more as he tires. */
export const dropSpread = (kickAccuracy: number, wet: boolean, hurried: boolean) =>
  B.across(DROP_SPREAD, kickAccuracy) * (wet ? 1.5 : 1) * (hurried ? 1.5 : 1); // @measure: half again wet or hurried

/** The share of the foot's sideways pace across an off-centre contact the ball keeps: its grip
 *  on the boot holds (it never slides at a kick's angles, wet or dry), so a hollow ball keeps
 *  the share its spin leaves, k / (1 + k) with k = 2/3. */
export const BALL_STICK = 0.4; // @measure: the sideways pace a ball keeps off the foot
/** A swing that sends the ball `off` (radians) from where the foot travels met it off its
 *  centre: the ball leaves along the face's normal plus the sideways pace it keeps
 *  (BALL_STICK), so the contact was off by about off / (1 - BALL_STICK), and the ball comes off
 *  at this share of a square strike's speed. */
export function offCentre(off: number) {
  const contact = off / (1 - BALL_STICK);
  return DM.hypot(DM.cos(contact), BALL_STICK * DM.sin(contact));
}

/** A spread punt leaves the foot this steeply (radians), dropped this high (yards). */
export const PUNT_ANGLE = 1.0; // @measure: a spread punt's launch, radians
export const PUNT_HEIGHT = 0.8; // @measure: a spread punt's drop height, yards
/** How far a punter's whole leg carries a spread punt through air of this density with the wind
 *  `wind` along it (yards a second, + behind it), yards (`kickCarry`). */
export const puntReach = (kickPower: number, density: number, wind = 0) =>
  kickCarry(legSpeed(kickPower), PUNT_ANGLE, PUNT_SPIRAL, PUNT_HEIGHT, BALL_DOWN, density, wind);

/** What a kickoff's run-up adds to the ball off the foot, yards a second: the ball leaves about
 *  a fifth faster than the approach's extra pace over a place kick's three steps. */
export const KICKOFF_PACE = 1.2 * (6.5 - 3); // @measure: a run-up's pace over three steps, a fifth faster off the foot
/** A deep kickoff leaves the tee this steeply (radians). */
export const KICKOFF_ANGLE = 0.75; // @measure: a deep kickoff's launch, radians
/** `windSpread` from the bottom of the rating scale to its top. @scale */
const WIND_SPREAD = [0.595, 0.1] as const;
/** How far off a kicker reads what the wind does to his kick, a share of it (one standard
 *  measure): a tenth for a sure kicker, a third for a shaky one. */
export const windSpread = (kickAccuracy: number) => B.across(WIND_SPREAD, kickAccuracy);
/** How far a kicker's whole leg carries a deep kickoff off the tee in still air, yards. */
export const kickoffReach = (kickPower: number, density: number) =>
  kickCarry(
    legSpeed(kickPower) + KICKOFF_PACE,
    KICKOFF_ANGLE,
    TUMBLE,
    PLACE_HEIGHT,
    BALL_DOWN,
    density,
  );

/** Gravity, yards a second squared. */
export const GRAVITY = 9.81 / YARD; // @measure: standard gravity
/** The goalposts: the crossbar's height and half the gap between the uprights, yards. */
export const CROSSBAR = 10 / 3; // @rule: a ten-foot crossbar
export const UPRIGHTS = 18.5 / 6; // @rule: uprights 18 feet 6 inches apart
/** A place kick leaves the hold this high (yards), climbing this steeply (radians). */
export const PLACE_HEIGHT = 0.25; // @measure: the hold's height
export const PLACE_ANGLE = 0.65; // @measure: a place kick's launch
/** Where a kick is let go from, for its flight (`kickFlight`). */
/**
 * A kick leaving the foot this fast at its angle, through air of this density (weather.ts) at
 * its drag, with the wind `along` and `across` its way: how far along the ground it carries
 * before it comes down to its floor (yards; none when it never climbs to it) and how long it is
 * in the air till then (seconds). The one law of a ball in the air, closed form, with the air
 * dragging on its whole flight (run.ts `Air`), the law the kick itself flies on.
 */
export function kickFlight(
  speed: number,
  angle: number,
  drag: number,
  height: number,
  floor: number,
  density: number,
  along = 0,
  across = 0,
) {
  const v = [speed * DM.cos(angle), speed * DM.sin(angle), 0],
    air: K.Air = { drag: drag * density, wind: [along, across] },
    drop = height - floor;
  // one that never climbs to its floor (a place kick under the bar) carries none
  const top = K.airAt(ORIGIN, v, air, GRAVITY, K.airTop(v, air, GRAVITY));
  if (top[1] < -drop) return { carry: 0, T: 0 };
  const T = K.airDown(v, drop, air, GRAVITY);
  return { carry: Math.max(0, K.airAt(ORIGIN, v, air, GRAVITY, T)[0]), T };
}
/** How far a kick carries to its floor (`kickFlight`), yards. */
export const kickCarry = (
  speed: number,
  angle: number,
  drag: number,
  height: number,
  floor: number,
  density: number,
  along = 0,
  across = 0,
) => kickFlight(speed, angle, drag, height, floor, density, along, across).carry;
/** How far a place kicker's leg is off the swing he means, one standard measure, as a share of
 *  his reach: about three hundredths for an ordinary kicker, less for a sure one. */
export const swingSpread = (kickAccuracy: number) =>
  0.05 * (1.4 - clamp(kickAccuracy, 0, 100) / 100); // @scale: a swing's miss by accuracy, about 3 hundredths for an ordinary kicker
/** Points along a standard bell curve and the share of it each stands for (Gauss–Hermite). */
export const BELL: [number, number][] = [
  [-2.857, 0.0113], // @code: Gauss-Hermite points and weights
  [-1.3556, 0.2221], // @code: Gauss-Hermite points and weights
  [0, 0.5333], // @code: Gauss-Hermite points and weights
  [1.3556, 0.2221], // @code: Gauss-Hermite points and weights
  [2.857, 0.0113], // @code: Gauss-Hermite points and weights
];
/**
 * A staff's read of its kicker on a place kick this long (yards from the hold to the posts), as
 * it knows him from practice: the share he puts through in the day's air with the wind along
 * the kick (`wind`, yards a second toward the posts), and the swing he takes for
 * it. He has to carry the bar (past all his leg has he can't). His grooved swing strikes it clean;
 * past it he sprays wider (kickEffort) and can catch it thin (MISHIT), and his leg is a little off
 * the swing he means either way (swingSpread), so a swing right at what the kick needs comes up
 * short half the time. He takes the swing that puts it through most often: the spare over the bar
 * a harder one buys against what it costs him in line and contact. His miss off line, one
 * standard measure, is his kick spread, and it is good while that lands it between the uprights
 * that far away.
 */
export function placeKick(
  kickPower: number,
  kickAccuracy: number,
  yards: number,
  density: number,
  across = 0,
  wind = 0,
) {
  // worked out once for a kicker, a distance (down the field to the posts, and across from the
  // middle of them) and a day's air, to the tenth (the hundredth): the answer is the one for
  // those rounded figures, whatever was asked first
  const p = Math.round(kickPower * 10), // @code: worked out to the tenth
    a = Math.round(kickAccuracy * 10), // @code: worked out to the tenth
    y = Math.round(yards * 10), // @code: worked out to the tenth
    z = Math.round(Math.abs(across) * 10), // @code: worked out to the tenth
    d = Math.round(density * 100), // @code: worked out to the hundredth
    w = Math.round(wind * 10), // @code: worked out to the tenth
    key = `${p}:${a}:${y}:${z}:${d}:${w}`;
  let r = KICKS.get(key);
  if (!r) {
    r = swingFor(p / 10, a / 10, y / 10, z / 10, d / 100, w / 10); // @code: back from tenths and hundredths
    if (KICKS.size > 8192) KICKS.clear(); // @code: cache size
    KICKS.set(key, r);
  }
  return r;
}
const KICKS = new Map<string, { odds: number; power: number; need: number }>();
function swingFor(
  kickPower: number,
  kickAccuracy: number,
  down: number,
  across: number,
  density: number,
  wind: number,
) {
  // from a hash the posts are further off, and the gap between them, seen at an angle, narrower
  const yards = K.len(down, across),
    gap = (UPRIGHTS * down) / Math.max(1e-6, yards),
    top = legSpeed(kickPower),
    carry = placeCarry(density, wind),
    reach = carry(top),
    need = yards / Math.max(1, reach),
    leg = swingSpread(kickAccuracy),
    worst = THIN_MOST;
  if (need > 1) return { odds: 0, power: 1, need };
  // the share of his swings at this power that clear the bar
  const clears = (power: number) => {
    let n = 0;
    for (const [e, w] of BELL) {
      const got = Math.min(1, power + e * leg);
      if (got < need) continue;
      const v = speedFor(got * reach, top, carry),
        hard = strain(got),
        thin = (q: number) => carry(v * (1 - q * hard * MISHIT), q * hard * MISHIT_LOW);
      if (!hard || thin(worst) >= yards) {
        n += w;
        continue;
      }
      let lo = 0,
        hi = worst;
      // @code: bisection steps
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        if (thin(mid) >= yards) lo = mid;
        else hi = mid;
      }
      // a contact is as thin as a half normal measure: the share inside the most it can take
      n += w * (2 * B.sigmoid(PROBIT * lo) - 1);
    }
    return n;
  };
  const through = (power: number) => {
    const sd = kickSpread(kickAccuracy) * kickEffort(power) * yards;
    // the share of a normal spread inside the uprights' half gap (a logistic close to it)
    return (2 * B.sigmoid((PROBIT * gap) / Math.max(1e-6, sd)) - 1) * clears(power);
  };
  const from = Math.max(GROOVE, need);
  let best = { odds: through(from), power: from, need };
  for (let i = 1; i <= SWINGS; i++) {
    const power = from + ((1 - from) * i) / SWINGS,
      odds = through(power);
    if (odds > best.odds) best = { odds, power, need };
  }
  return best;
}
/** The swings weighed between his groove and all his leg has. @code */
const SWINGS = 8;
/** The thinnest contact weighed, standard measures: past four there is no share left. @code */
const THIN_MOST = 4;
/** Place kicks as a kicker knows them in a day's air: how far one carries the bar off the foot
 *  at a speed and a launch dropped this far by a thin contact, with the wind along and across
 *  its way (`kickCarry`, closed form). */
const placeCarry =
  (density: number, along = 0, across = 0) =>
  (v: number, lower = 0) =>
    kickCarry(v, PLACE_ANGLE - lower, TUMBLE, PLACE_HEIGHT, CROSSBAR, density, along, across);
export const placeKickOdds = (
  kickPower: number,
  kickAccuracy: number,
  yards: number,
  density: number,
  across = 0,
  wind = 0,
) => placeKick(kickPower, kickAccuracy, yards, density, across, wind).odds;
/** The speed off the foot that carries the ball this far, up to his top speed. */
export function speedFor(want: number, top: number, carry: (v: number) => number) {
  if (want >= carry(top)) return top;
  let lo = 0,
    hi = top;
  // @code: bisection steps
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (carry(mid) < want) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/** `releaseSpread` from the bottom of the rating scale to its top. @scale */
const RELEASE_SPREAD = [0.112, 0.013] as const;
/**
 * A throw's miss off the line he means at the release, radians (one standard measure), across
 * and up alike, feet set and stepping into it: about two degrees for a starter, one for the best
 * there is. A wet ball slips off the fingers more, by the grip it gives (`friction`).
 */
export const releaseSpread = (accuracy: number, wet: boolean) =>
  B.across(RELEASE_SPREAD, accuracy) * Math.sqrt(friction(false) / friction(wet));
/** `carrySpread` from the bottom of the rating scale to its top. @scale */
const CARRY_SPREAD = [0.22, 0.0517] as const;
/** How much of his own run a passer throwing on the move mis-takes off the throw, a share of his
 *  speed (one standard measure): a tenth for a starter, less the better his touch. */
export const carrySpread = (accuracy: number) => B.across(CARRY_SPREAD, accuracy);
/** A passer's base under a throw, yards: a full stride stepping into it, or with a man where his
 *  step would go, a short one. The release wanders as the base narrows. */
export const STRIDE_BASE = 0.9 / YARD; // @measure: a stride's base length
export const CRAMPED_BASE = 0.5 / YARD;
/** `leadError` from the bottom of the rating scale to its top. @scale */
const LEAD_ERROR = [0.085, 0.0256] as const;
/**
 * How far off a passer's lead on a moving receiver is, as a share of the ground the receiver
 * covers while the ball is in the air (one standard measure): the longer it hangs, the more a
 * small misjudgment of his speed and the ball's time shows. Better accuracy judges it better.
 */
export function leadError(accuracy: number) {
  return B.across(LEAD_ERROR, accuracy);
}
