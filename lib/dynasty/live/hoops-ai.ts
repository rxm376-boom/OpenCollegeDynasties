// Live basketball's team-plan dispatcher, restart and staff calls, and shared basketball actions.
// The team modules assign jobs. The live engine and its forecasts share the movement, timing,
// and contact rules that carry out those jobs.
import { TICK, TICK_HZ, type MoveDef } from './core';
import * as H from './hoops';
import type { HoopsLive, Job, Player, Possession, Screen } from './hoops-engine';
import {
  advanceOffense,
  choosePossessionSet,
  newOffensePlan,
  playOffense,
} from './hoops-team-offense';
import {
  advanceDefense,
  assignedDefender,
  defenseIntent,
  playDefense,
  selectHelp,
} from './hoops-team-defense';
import { DEFENSES, INBOUNDS, PLACES, SETS, baseDefense } from './hoops-plays';
import * as K from './hoops-run';
import * as B from './hoops-body';
import * as DM from '../det-math';
import { skillOf } from '../hoops/skills';
import type { HPlayer, Pos } from '../hoops/types';
import {
  SIGNAL,
  chase,
  onRun,
  coastGo,
  brakeOf,
  ballClear,
  contestSpot,
  moveRun,
  push,
  steer,
  FLOOR,
  highHang,
  holdRun,
  NO_PLAY,
  shownAs,
} from './hoops-move';
import * as P from './hoops-controls';
import * as O from './hoops-odds';
import * as HB from './hoops-ball';

const MOVES = H.HOOPS_MOVES as Record<string, MoveDef>;
/** Bent down for a ball under his standing hands (catch-low): his hands' reach, and the tick
 *  into it they take the ball. */
const LOW = MOVES['catch-low'].reach![0],
  LOW_SECURE = MOVES['catch-low'].markers!.secure as number;
const BASE = H.COURT.w / 2;
/** How near the rim a help man stands at the deepest (hoops.ts UNDER). */
const UNDER = H.UNDER;
/** How many ticks a man takes to take the floor in again: his reaction. */
export function readEvery(p: Player) {
  return Math.max(2, Math.round(B.reactionOf(p) / TICK));
}
/** How long the man with the ball sticks with what he chose before he weighs it all again
 *  (seconds), unless something on the floor changes first (`interrupt`). */
export const COMMIT = 0.25;
/** Ticks until the man with the ball looks again after a choice: his commit, never quicker than
 *  his reaction lets him (`readEvery`). */
export function commitOf(p: Player) {
  return Math.max(readEvery(p), Math.round(COMMIT * TICK_HZ));
}
/** Something on the floor that changes his look (a second man sent at him, help stepping in,
 *  a screen set for him): the man with the ball weighs it all again on his next beat, his
 *  commit to what he chose broken. A catch breaks it the same way (engine catch). */
export function interrupt(e: HoopsLive, h: Player | null | undefined) {
  if (!h || e.st.ball.controller !== h.slot) return;
  const t = tick(e);
  e.later(() => (h.think = Math.min(h.think, t + 1)));
}
/** A defender this near a shooter goes up at the shot. */
export const CONTEST_RANGE = 3;
/** Nearer the rim than this a shot gets a block try, farther out a contest. */
export const BLOCK_RANGE = 2.5;
/** Seconds of his three-second count he keeps in hand when he steps out of the lane: his read
 *  of the count is no closer than that. */
const LANE_SPARE = 0.5;
/** Where a man plays from in the set his team runs next (its start spot), on his end. */
export function nextSpot(e: HoopsLive, p: Player): [number, number] {
  const s = e.st,
    id = s.lastSet[p.team] ?? s.u.calls[p.team]?.set ?? 'four-out',
    sp = setOf(id).start[p.spot] ?? { x: 6, z: 0 };
  return world(e, p.team, sp);
}
/** The loops a player holds in place for his job: the AI keeps them while he stands. */
const HELD = ['set-screen', 'post-up', 'box-out', 'stance-deny', 'call-for-ball'];
/** Where the five spread out when they play off reads, in court terms. */
const SPACING: H.CourtSpot[] = [
  PLACES.top,
  PLACES.wingR,
  PLACES.wingL,
  PLACES.cornerR,
  PLACES.cornerL,
  PLACES.slotR,
  PLACES.slotL,
];
const BIG_SPOTS: H.CourtSpot[] = [
  PLACES.dunkerR,
  PLACES.dunkerL,
  PLACES.blockR,
  PLACES.blockL,
  PLACES.highPost,
];

/** The defense a team is in, with a person's coverage and pressure calls laid over its rules. */
export function defenseOf(e: HoopsLive, team: string): H.HoopsDefense {
  const c = e.st.u.calls[team],
    d = DEFENSES[c?.defense] ?? DEFENSES['man-over'];
  return c?.coverage || c?.pressure ? { ...d, ...overrides(c) } : d;
}
/** The half-court defense a team plays (a press's fall back), with the same calls laid over. */
export function playing(e: HoopsLive, team: string): H.HoopsDefense {
  const c = e.st.u.calls[team],
    d = baseDefense(DEFENSES[c?.defense] ?? DEFENSES['man-over']);
  return c?.coverage || c?.pressure ? { ...d, ...overrides(c) } : d;
}
function overrides(c: H.Calls) {
  const o: Partial<H.HoopsDefense> = {};
  if (c.coverage) o.screens = c.coverage;
  if (c.pressure) o.help = c.pressure;
  return o;
}
export const setOf = (id: string) => SETS[id] ?? SETS['four-out'];

/** A new possession, before its set is called. */
export function possession(team: string, set: string, tick: number, early: boolean): Possession {
  return {
    offense: newOffensePlan(team, set, tick, early),
    inbound: null,
    crashers: null,
    team,
    set,
    personSet: false,
    step: 0,
    stepAt: tick,
    flip: 1,
    started: false,
    flow: false,
    early,
    push: early,
    since: tick,
    front: -1,
    caught: { spot: 0, tick: -1 },
    called: -1,
    pressed: false,
    arrived: -1,
    entering: false,
    lanes: [],
    lanesOut: false,
  };
}

/** A spot in a team's court terms to court coordinates, and back. */
const world = (e: HoopsLive, team: string, sp: H.CourtSpot) => e.court(team, sp.x, sp.z);
function courtOf(e: HoopsLive, team: string, x: number, z: number): H.CourtSpot {
  const a = e.st.attack[team];
  return { x: BASE - a * x, z: a * z };
}
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  K.len(a.x - b.x, a.z - b.z);
/** The man a pass is thrown to goes and gets it (`offBall`, and a person's man whose stick is
 *  let be, hoops-controls.ts move). */
export function goGet(e: HoopsLive, p: Player) {
  const s = e.st,
    b = s.ball,
    left = Math.max(0, (b.flight ? b.flight.arrive : tick(e)) - tick(e)) * TICK;
  // (his run, fixed the first tick he goes for it: the spot it meets him at and his pace
  // through it, `getRun`; the spot he steers through now that far short of it at that pace)
  const g = fixGetting(e, p),
    { x, z, vx, vz } = g,
    tx = x - vx * left,
    tz = z - vz * left;
  // (on his legs like any run: a backpedal or a slide as slow as it is, round the bodies in his
  // way, inside the lines). A ball thrown over his head he turns and runs under, looking over
  // his shoulder, while he has the time to turn back to it for the catch: a backpedal is no run
  // to a ball that hangs for seconds; with that time no longer his, he faces it
  const toBall = K.heading(b.x - p.x, b.z - p.z),
    // (the spot it meets him at, not the point he steers through now: a man on his pace to it
    // steers through where he already is)
    away = Math.abs(K.wrap(K.heading(x - p.x, z - p.z) - toBall)) > K.PI / 2,
    turnBack = K.PI / p.turn + MOVES[s.catchMove || 'catch'].ticks * TICK,
    face = away && left > turnBack && K.len(x - p.x, z - p.z) > 1 ? null : toBall;
  // on the floor his legs run the run he set off on, its own plan (engine gettingTo): where it
  // has him after this tick's legs is where they take him, the run every read of him reads
  // (engine catcherNow, laneOf); in the air he goes on as he left the floor
  const t = (tick(e) - g.t0 + 1) * TICK;
  if (p.y <= 0.05 && !p.up && t > g.plan[0]) {
    const r = e.gettingTo(p, x, z, vx, vz, g.left, t, g.plan);
    // (on the run to it, not the one he planned on his last look: every read of him reads this
    // one, engine catcherNow)
    p.run = null;
    return onRun(p, r[0], r[1], r[2], r[3], face);
  }
  chase(e.floor, p, tx, tz, vx, vz, p.top, face);
}
/** The run of the man a pass is thrown to (`getRun`), fixed the first tick he goes for it, from
 *  his body then: the play's (`goGet`, engine think the tick he goes) and every read of him. */
export function fixGetting(e: HoopsLive, p: Player) {
  const s = e.st,
    b = s.ball,
    g = p.getting;
  if (g && g.for === s.passTick) return g;
  const left = Math.max(0, (b.flight ? b.flight.arrive : tick(e)) - tick(e)) * TICK,
    [x, z] = e.catchSpot(p),
    r = getRun(e, p, x, z, left),
    plan = B.newStopPlan();
  e.gettingPlan(p, x, z, r[2], r[3], left, plan);
  return (p.getting = {
    for: s.passTick,
    x,
    z,
    vx: r[2],
    vz: r[3],
    t0: tick(e),
    left,
    plan: Array.from(plan),
  });
}
/**
 * The run `goGet` steers a man thrown to on, from his body `p` as it is, `left` seconds before
 * the ball gets to the spot it meets him at (`x`, `z`): through that spot, carrying his speed
 * into the catch: where he is headed, at his pace, gets him there as it does; never faster than
 * he can stop from inside the lines once he has it, nor back over half court from a catch in the
 * front court. A man not on the move (`CARRY_FROM`) stops there for it. Worked out once, the
 * first tick he goes for it, and held to: a pace read again as his legs pick it up would be a
 * run no read of him has. The point he steers through then and how it goes (x, z, vx, vz): the
 * play's (`goGet`) and every read of where he goes for it (engine gettingTo).
 */
export function getRun(
  e: HoopsLive,
  p: Player,
  x: number,
  z: number,
  left: number,
): [number, number, number, number] {
  const v = K.len(p.vx, p.vz),
    ux = v > 1e-6 ? p.vx / v : 0,
    uz = v > 1e-6 ? p.vz / v : 0,
    // (a catch in the front court never carries him back over half court: the line is as far as
    // his feet go, as the sidelines are)
    a = e.st.attack[p.team],
    back = x * a > 0 && ux * a < 0 ? (x * a) / (-ux * a) : Infinity,
    // (from the spot to the nearest line whichever way: he comes onto the spot from where he
    // is, and what he still has going as he goes up he takes with him, not only the way he
    // was headed when he set off for it)
    room = Math.min(H.COURT.w / 2 - Math.abs(x), H.COURT.h / 2 - Math.abs(z), back),
    // (a ball over his reach he goes up for, and nobody stops in the air: what he carries up
    // with him he drifts the whole of his hang, and his plant stops him from it once he is down,
    // all of it inside the lines, as the throw led him: engine passLead)
    inside = Math.max(0, room - p.radius - 0.1),
    carry = v < CARRY_FROM ? 0 : Math.min(v, B.carrySpeed(p, inside, highHang(p), FLOOR)),
    vx = ux * carry,
    vz = uz * carry;
  return [x - vx * left, z - vz * left, vx, vz];
}

/** A man thrown to keeps going as he was (`offBall`): on to the spot he was going to as his
 *  steering takes him there, braking onto it; with none, on at the run he last asked his legs
 *  for. Every read of him the same (engine meetOf, passLead: body.ts goneTo, onCourse). */
export function holdCourse(e: HoopsLive, p: Player) {
  if (holdRun(e.floor, p)) return;
  const t = p.toward,
    w = p.ask ?? p.want;
  if (t) return void steer(e.floor, p, t[0], t[1], t[2]);
  if (w) push(e.floor, p, w[0], w[1]);
}
/** A man going at least this fast (m/s) as a pass comes to him catches it on his way. */
const CARRY_FROM = 0.5;
const tick = (e: HoopsLive) => e.st.tick;

// ---------------------------------------------------------------------------------------------
// Possessions and the staff's calls

/** The stretch begins: the team with the ball has its called set, and everyone knows his spot. */
export function begin(e: HoopsLive) {
  const s = e.st,
    u = s.u,
    // a dead ball in the back court is a chance to press and a walk up the floor; a front-court
    // inbound goes straight into the set
    back = u.restart === 'after-make' || u.restart === 'tip' || u.at.x >= BASE;
  newPossession(e, u.ball, back && u.restart !== 'free-throw');
  s.poss.pressed = back && u.restart !== 'free-throw';
}

/** A team gains the ball: its staff calls the set and everybody drops what he was doing. */
export function newPossession(e: HoopsLive, team: string, early: boolean) {
  const s = e.st;
  const person = !!s.called[team] && !!SETS[s.called[team]];
  s.poss = possession(team, choosePossessionSet(e, team), s.tick, early);
  s.poss.personSet = person;
  // freelance, and a person's team with no set called: the five play off reads, no set at all
  if (s.called[team] === 'freelance') {
    delete s.called[team];
    s.poss.flow = true;
  } else if (!person && s.pads.some((d) => d.side === team)) s.poss.flow = true;
  s.crash = false;
  for (const p of s.players) {
    p.job = null;
    p.cover = -1;
    p.through = null;
    p.rise = null;
    p.settled = -1;
    if (p.team === team) p.home = setOf(s.poss.set).start[p.spot];
  }
}
/** The calls the next stretch starts with: each staff's next set, and at the dead ball its
 *  defense and its swaps from its men's and the other team's ratings (`ratedDefense`,
 *  `ratedSwap`), the whole game through. A person's team keeps the defense it has. */
export function nextCalls(e: HoopsLive, next: H.StretchResult['next']) {
  const s = e.st,
    calls: Record<string, H.Calls> = {},
    swaps: Record<string, H.SwapVerdict[] | null> = {};
  for (const team of [s.u.home, s.u.away]) {
    const c = s.u.calls[team];
    if (!c) continue;
    const called = s.called[team],
      person = s.pads.some((d) => d.side === team),
      swap = ratedSwap(e, team, next);
    calls[team] = {
      ...c,
      sets: [...c.sets],
      set: called && SETS[called] ? called : (s.lastSet[team] ?? c.set),
      defense: person ? c.defense : ratedDefense(e, team),
      edges: { ...c.edges, ...swap.edges },
    };
    swaps[team] = swap.verdicts;
  }
  return { calls, swaps };
}
/** The defense a staff plays now. */
function plays(e: HoopsLive, team: string) {
  return e.st.u.calls[team]?.defense ?? 'man-over';
}
/** The defenses of a defense's family a staff weighs it against: every one of its family but a
 *  press, itself among them (in the order of the book). */
function familyOf(id: string) {
  const family = DEFENSES[id].summary.family;
  return Object.keys(DEFENSES).filter(
    (k) => DEFENSES[k].summary.family === family && DEFENSES[k].kind !== 'press',
  );
}
/** How a man from the bench fits a spot, as the staff's depth chart has it: his overall, more
 *  for the spot's own position and one next to it, and his stamina. */
/**
 * The spot in the sets each of a five plays (1 to 5, in the order given), from their ratings,
 * worked out afresh each time the five changes: the creator (the best with the ball: handle and
 * passing) at 1; the rim runner (finishing, the offensive glass, screening) at 5; the post hub
 * (finishing, passing, screening) at 4; the two best shooters left, spacing, at 2 and 3.
 */
export function roleSpots(five: HPlayer[]): H.Spot5[] {
  const r = (p: HPlayer, k: Parameters<typeof skillOf>[1]) => skillOf(p.r, k),
    left = five.map((_, i) => i),
    spots: H.Spot5[] = five.map(() => 1),
    take = (spot: H.Spot5, by: (p: HPlayer) => number) => {
      let best = left[0];
      for (const i of left) if (by(five[i]) > by(five[best])) best = i;
      left.splice(left.indexOf(best), 1);
      spots[best] = spot;
    };
  take(1, (p) => r(p, 'handle') + r(p, 'pass'));
  take(5, (p) => r(p, 'finish') + r(p, 'oreb') + r(p, 'screen'));
  take(4, (p) => r(p, 'finish') + r(p, 'pass') + r(p, 'screen'));
  take(2, (p) => r(p, 'three'));
  take(3, () => 0);
  return spots;
}
export function standInFit(pos: Pos, b: HPlayer) {
  return fitAt(pos, b.pos, b.ovr, skillOf(b.r, 'stamina'));
}
/** `standInFit` from a man's position, overall and stamina. */
function fitAt(pos: Pos, his: Pos, ovr: number, stamina: number) {
  const same =
    his === pos ? 8 : Math.abs(POS_ORDER.indexOf(his) - POS_ORDER.indexOf(pos)) === 1 ? 3 : 0;
  return ovr + same + stamina * 0.02;
}
const POS_ORDER: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];
/** What a man gives his staff at a spot by his ratings: his fit there (`standInFit`), as much
 *  of it as his legs have left (hoops-body.ts freshness). */
export function ratedWorth(pos: Pos, p: HPlayer | Player, energy: number) {
  const fit = 'r' in p ? standInFit(pos, p) : fitAt(pos, p.pos, p.ovr, p.skill.stamina);
  return fit * B.freshness({ balance: 1, energy, signal: 0 });
}
/**
 * A staff's swaps at a dead ball, the whole game, from ratings, fatigue and
 * fouls: each man of its five against the man of its bench worth most at his spot
 * (`ratedWorth`), its verdict on each as `verdictOf` gives it (never after a make); and what
 * each man gives over him (`edges`, a trip each way): his share by worth of what a trip each way
 * is worth (engine tripWorth), less the other man's.
 */
export function ratedSwap(
  e: HoopsLive,
  team: string,
  next: H.StretchResult['next'],
): { verdicts: H.SwapVerdict[] | null; edges?: Record<string, number> } {
  const s = e.st,
    bench = s.u.bench[team] ?? [],
    five = e.team(team);
  if (!bench.length || !five.length) return { verdicts: null };
  const worth = five.map((p) => ratedWorth(p.pos, p, p.energy)),
    // (worth in points: a trip each way split over the five by it)
    k = (2 * e.tripWorth()) / (worth.reduce((a, b) => a + b, 0) || 1),
    pairs = five.map((p, j) => {
      const by = bench.reduce((x, y) =>
        ratedWorth(p.pos, y.player, y.energy) > ratedWorth(p.pos, x.player, x.energy) ? y : x,
      );
      return {
        p,
        in: by.player.id,
        has: k * worth[j],
        gets: k * ratedWorth(p.pos, by.player, by.energy),
      };
    }),
    edges = Object.fromEntries(pairs.map((x) => [x.p.id, x.has - x.gets]));
  if (!next || next.restart === 'after-make') return { verdicts: null, edges };
  return { verdicts: pairs.map((x) => verdictOf(e, team, x.p, x.in, x.has, x.gets)), edges };
}
/**
 * A staff's defense at a dead ball, the whole game, from the other team's five's
 * ratings: shooters who rate above their finishers draw the plainest defense of its family that
 * presses most (over screens, the 3-2), finishers above their shooters the plainest that presses
 * least (under screens, the 2-3), each only over one that presses less (or more) than it; even,
 * or a press, it keeps the one it plays.
 */
export function ratedDefense(e: HoopsLive, team: string) {
  const now = plays(e, team),
    def = DEFENSES[now],
    other = e.other(team);
  if (!def?.summary.family || def.kind === 'press') return now;
  const them = e.team(other);
  if (!them.length) return now;
  const three = them.reduce((a, p) => a + p.skill.three, 0),
    finish = them.reduce((a, p) => a + p.skill.finish, 0);
  if (three === finish) return now;
  const press = (id: string) => DEFENSES[id].summary.pressure ?? 0,
    plain = familyOf(now).filter((id) => DEFENSES[id].summary.complexity === 1);
  if (!plain.length) return now;
  const more = three > finish,
    pick = plain.reduce((x, y) => ((more ? press(y) > press(x) : press(y) < press(x)) ? y : x));
  return (more ? press(pick) > press(now) : press(pick) < press(now)) ? pick : now;
}
/**
 * A swap's verdict (`swapVerdict`, `ratedSwap`): what the five has with the man `o` (`has`)
 * against with the man of the bench `inId` in his place (`gets`), each less the risk of its man
 * fouling out over the trips left, as its gain in the staff's chance of winning.
 */
function verdictOf(
  e: HoopsLive,
  team: string,
  o: Player,
  inId: string,
  has: number,
  gets: number,
): H.SwapVerdict {
  const s = e.st,
    other = e.other(team),
    sw = { out: o.id, in: inId },
    pair = e.tripPair(),
    left = gameLeft(e),
    trips = left / pair,
    hisRisk = outChance(o.fouls, pair),
    inRisk = outChance(s.u.fouls[sw.in] ?? 0, pair),
    lead = (s.score[team] ?? 0) - (s.score[other] ?? 0),
    ball = s.possession === team,
    mHas = has - hisRisk * (has - gets) * trips,
    mGets = gets - inRisk * (gets - has) * trips,
    // (what a point is worth to its chance of winning now, either way of the lead it has)
    point = (e.winChance(team, lead + 1, left, ball) - e.winChance(team, lead - 1, left, ball)) / 2,
    tired = (s.u.bench[team] ?? []).find((b) => b.player.id === sw.in)!.energy > o.energy;
  return {
    out: sw.out,
    in: sw.in,
    gain: (mGets - mHas) * point,
    settled: point === 0,
    why: has >= gets && mGets > mHas ? 'fouls' : tired ? 'tired' : 'better',
  };
}
/** The chance a man fouls out over `over` seconds on the floor: as many fouls as he has left
 *  coming, or more (a Poisson count), at the rate a college man fouls (H.MAN_FOULS_A_SECOND).
 *  His own count so far is in `fouls`, not in the rate: two quick ones are no sign of more. */
export function outChance(fouls: number, over: number) {
  if (fouls >= H.FOUL_OUT) return 1;
  return O.atLeast(H.MAN_FOULS_A_SECOND * over, H.FOUL_OUT - fouls);
}
/** Seconds of the game left: the rest of this half and the second's in the first. */
export function gameLeft(e: HoopsLive) {
  const s = e.st;
  return K.secondsOf(s.clock) + (s.period === 1 ? H.HALF : 0);
}

/** A pass is caught (or a hand-off taken): the set may be waiting for it, the help resets and
 *  the defense recovers to its men. */
export function caught(e: HoopsLive, p: Player) {
  const s = e.st;
  s.poss.caught = { spot: p.spot, tick: s.tick };
  // the man who threw it looks the floor over now: a cut to the rim for it back (the give and
  // go) is best the moment it is caught, before his man turns to the ball
  const passer = s.passer >= 0 ? s.players[s.passer] : null;
  if (passer && passer !== p && passer.team === p.team) {
    passer.looked = -Infinity;
    s.poss.caught.from = {
      slot: passer.slot,
      x: passer.x,
      z: passer.z,
      room: defenderRoom(e, passer),
    };
  }
  if (p.job && (p.job.act.do === 'cut' || p.job.act.do === 'roll' || p.job.act.do === 'pop'))
    p.job.done = true;
  s.helping = {};
  s.helpAt = -1;
}

/** The shot is up: each man plays it once he sees it go (`readShot`), the offense to the glass
 *  or back, the defense to a man to box out. */
export function shotUp(e: HoopsLive) {
  const s = e.st;
  s.crash = true;
  s.poss.crashers = null;
  s.drive = -1;
  s.helping = {};
  for (const p of s.players) {
    p.through = null;
    // (a call from a shot before this one is no read of this one)
    const job = p.job?.act.do;
    if (job === 'crash' || job === 'get-back') p.job = null;
  }
}
/** The most of the shooting team who go to the glass on a shot (the maintainer's one to three); the rest
 *  get back. */
const CRASHERS = 3; // @scale: the maintainer's one, two or three to the glass
/** Give the glass and floor balance assignments to the five on the same shot read. */
function assignGlass(e: HoopsLive) {
  const s = e.st;
  if (!s.crash || !s.shot || s.poss.crashers !== null) return;
  const [x, z] = e.missDown() ?? e.rim(s.possession);
  const left = downIn(e);
  const ranked = e.team(s.possession).map((p) => ({
    p,
    time: B.timeTo(p, x, z) + (s.shot?.by === p.slot ? B.airLeft(p) : 0),
  }));
  ranked.sort((a, b) => a.time - b.time || a.p.slot - b.p.slot);
  const inTime = ranked.filter(({ time }) => time <= left);
  inTime.sort((a, b) => b.p.skill.oreb - a.p.skill.oreb || a.time - b.time || a.p.slot - b.p.slot);
  s.poss.crashers = (inTime.length ? inTime : ranked.slice(0, 1))
    .slice(0, CRASHERS)
    .map(({ p }) => p.slot);
}

/** React to the shot once his own eyes can see it and carry out his team's assignment. */
function readShot(e: HoopsLive, p: Player) {
  const s = e.st,
    shot = s.shot,
    b = s.ball;
  if (!shot) return true;
  // the shooter knows his own shot: he plays it, the same weighing as the rest, once he is down
  // out of it
  const own = shot.by === p.slot;
  if (own && (p.y > 0.05 || !K.free(p, MOVES))) return false;
  // (one who saw it go up, his reaction after it showed, engine shows, has; anyone else his
  // reaction after it left the hand)
  if (
    !own &&
    b.state === 'shot' &&
    b.flight &&
    e.shows(p, s.players[shot.by]) !== SIGNAL.shot &&
    (tick(e) - b.flight.start) * TICK < B.reactionOf(p)
  )
    return false;
  if (p.team !== s.possession) return true;
  const job = p.job?.act.do;
  if (job === 'crash' || job === 'get-back') return true;
  assignGlass(e);
  const back = !s.poss.crashers?.includes(p.slot);
  p.job = { act: { do: back ? 'get-back' : 'crash' }, at: s.tick, to: null, set: -1, done: false };
  return true;
}

/** Seconds till the miss comes down (engine missNow): what a man must get to it in, to be in on
 *  it. */
function downIn(e: HoopsLive) {
  const m = e.missNow();
  return m ? (m.tick - tick(e)) * TICK : 0;
}

/** An offensive rebound: the set is over, the five reset and play off reads. */
export function reset(e: HoopsLive) {
  const s = e.st;
  s.crash = false;
  s.poss.offense = newOffensePlan(s.poss.team, s.poss.set, s.tick, false, true);
  s.poss.flow = true;
  s.poss.started = true;
  s.poss.early = false;
  for (const p of s.players) {
    p.job = null;
    p.through = null;
    if (p.team === s.possession) p.home = courtOf(e, p.team, p.x, p.z);
  }
}

/** The AI keeps a held loop (a screen, a post seal) while the player stands. A box out moves
 *  with the man it is on: it holds as long as it still boxes him out (`boxesOut`, the same test
 *  that starts it) and the ball is nobody's, at any speed; walking or jogging never takes it
 *  from him under the man he is sealing. */
export function holds(e: HoopsLive, p: Player) {
  if (p.move === 'box-out') {
    const s = e.st,
      man = p.partner >= 0 ? s.players[p.partner] : null,
      at = e.missDown() ?? e.rim(s.possession);
    // (a miss down on the floor has no box out left: everyone goes for it, `rebound`)
    return !!man && s.ball.controller < 0 && !e.onFloor() && boxesOut(p, man, at[0], at[1]);
  }
  return HELD.includes(p.move) && K.speedOf(p) < 1.2;
}

// ---------------------------------------------------------------------------------------------
// Each tick, for the whole floor

export function team(e: HoopsLive) {
  const s = e.st;
  if (s.ball.state === 'shot' || s.ball.state === 'rim') assignGlass(e);
  if (s.phase !== 'live' && s.phase !== 'set') return;
  advanceDefense(e, s.teamDefense);
  if (s.phase === 'live') advanceOffense(e, s.poss.offense);
  else advanceInbound(e);
}
/** A man's best shot by his ratings: from three, the mid-range or at the rim. */
const scorer = (p: Player) => Math.max(p.skill.three, p.skill.mid, p.skill.finish);
/** The man a staff sends to trap the man with the ball (`staffDouble`): with him their best
 *  scorer on the floor, the one guarding the worst shooter of the rest; null when he isn't. */
export function doubleFrom(e: HoopsLive, team: string, h: Player, guard: Player | null) {
  const five = e.team(h.team);
  if (five.some((o) => o !== h && scorer(o) > scorer(h))) return null;
  const rest = five
    .filter((o) => o !== h)
    .sort((a, b) => a.skill.three - b.skill.three || a.slot - b.slot);
  for (const m of rest) {
    const d = e.team(team).find((o) => o !== guard && manOf(e, o) === m);
    if (d) return d;
  }
  return null;
}
/**
 * Seconds until he is at a spot his part in a set or an inbound play sends him to (`job`,
 * `inboundPlay`), his reaction first, as it steers him there: arriving stopped (`steer`), at the
 * pace it runs (`paced`: `paceTo`) or all out. What the set's reads of when its men get there
 * time (`arrived`, `arriveIn`, `inboundLook`).
 */
export function jobTime(e: HoopsLive, p: Player, x: number, z: number, atPace: boolean) {
  return B.timeToStop(p, x, z, true, p.load ?? 1, 1, atPace ? paceTo(e, p, x, z) : Infinity);
}

/** What the push gives the man with the ball now, as his team reads the floor: his own look
 *  (his shot or taking his man to the rim) and each teammate's with the pass got to him, each
 *  read on this tick's floor (engine tripRead) (`runSet`). */
export function breakWorth(e: HoopsLive, h: Player) {
  // the best look the push gives now, or the trip played on in the flow after it when none is
  // taken (engine carryOn), as a pass is priced
  let best = e.carryOn();
  for (const o of e.team(h.team)) best = Math.max(best, e.tripRead(o).look);
  return best;
}

/** A person with the ball pushes it for as long as he brings it at his rim at a run or faster
 *  (the run loop's pace); once he pulls up, the push is given up and the half court starts
 *  (`runSet`). His teammates run their lanes off what he does, never off a read of his look. */
export function pushes(e: HoopsLive, h: Player) {
  const [rx, rz] = e.rim(h.team),
    d = K.len(rx - h.x, rz - h.z) || 1;
  return (h.vx * (rx - h.x) + h.vz * (rz - h.z)) / d >= MOVES.run.cycleSpeed!;
}

/** A defender is back on his man when he gets in his way to the rim before the man gets there. */
export function back(e: HoopsLive, d: Player, m: Player) {
  return between(e, m, d);
}
/** Ticks until his look at the floor comes due: his reaction alone sets it, never how busy the
 *  tick is. */
function lookIn(e: HoopsLive, p: Player) {
  // (his look is on his beat, engine deal: the man with the ball's comes when he wants it)
  return e.holdsBeat(p) ? 0 : Math.max(1, p.think - tick(e));
}
/** Whether a read or a choice of his comes round again: on each of his beats (engine deal: as
 *  often as his reaction lets him). Every read and every choice he has a reason to make is made
 *  afresh on the beat, all of them on the same one; none waits its turn behind another. */
function due(e: HoopsLive, p: Player) {
  return e.holdsBeat(p);
}
/** The man a defender is playing: his rotation or transition pick-up, else his own man. */
export function manOf(e: HoopsLive, d: Player) {
  const s = e.st,
    assigned = assignedDefender(e, d, s.teamDefense),
    slot = d.cover >= 0 ? d.cover : d.mark;
  if (assigned !== undefined) return assigned;
  if (playing(e, d.team).kind === 'zone' && d.cover < 0) return zoneMan(e, d);
  return slot >= 0 ? s.players[slot] : null;
}

// ---------------------------------------------------------------------------------------------
// Each player

/**
 * A defender's man to meet rather than step around (`into`, hoops-move.ts around), the same for a
 * person's man as the computer's: the man with the ball when he is guarding him, stepping in front
 * of his drive, or the nearest of the defense to him on his way to the rim (he is the one on the
 * ball, whoever he was set to guard); a man posting him up.
 */
export function meets(e: HoopsLive, p: Player) {
  const s = e.st,
    b = s.ball,
    h = b.controller >= 0 ? s.players[b.controller] : null,
    m = manOf(e, p);
  let on = false;
  if (h && h.team !== p.team) {
    const [rx, rz] = e.rim(h.team);
    const intent = defenseIntent(e, p, s.teamDefense);
    on =
      s.helping[p.slot] !== undefined ||
      intent?.mode === 'stop' ||
      m === h ||
      (e.nearestFoe(h) === p && K.len(rx - p.x, rz - p.z) < K.len(rx - h.x, rz - h.z));
  }
  p.into = on ? h!.slot : m && m.move === 'post-up' && m.partner === p.slot ? m.slot : -1;
}
export function player(e: HoopsLive, p: Player, busy: boolean) {
  const s = e.st,
    b = s.ball,
    h = b.controller >= 0 ? s.players[b.controller] : null;
  // (for the book: what his board play has him do this tick, if any, `rebound`)
  p.boardWhy = busy ? 'busy' : '';
  // (for the book: what his play has him do with a pass on its way to him, `catchWhy`)
  p.catchWhy = busy ? 'busy' : '';
  // the man he means to meet rather than step around: on defense `meets`; the man with it, the
  // man he decided to drive into (drive)
  if (p.team !== s.possession) meets(e, p);
  else if (h !== p || s.drive < 0) p.into = -1;
  if (s.phase === 'free-throw') return lane(e, p, busy);
  if (s.phase === 'set') {
    if (p.slot === s.inbounder) return e.inboundTick(p, busy);
    return p.team === s.possession
      ? inboundOffense(e, p, busy)
      : playDefense(e, p, busy, s.teamDefense);
  }
  if (p.team === s.possession || b.controller === p.slot || b.holder === p.slot)
    return playOffense(e, p, busy, s.poss.offense);
  playDefense(e, p, busy, s.teamDefense);
}

/** Momentum while a move he can't leave plays out. */
export function coast(e: HoopsLive, p: Player) {
  // his legs brake what he carries as hard as his plant does (hoops-move.ts coastGo); he stays
  // turned the way the move has him (a shooter squared to the rim doesn't turn to his drift)
  if (MOVES[p.move].root !== 'stick') return;
  const shooting = e.st.shot?.by === p.slot || e.st.pend?.by === p.slot;
  if (shooting) {
    // The gather brakes the momentum he brought in. It cannot continue his old dribble route.
    p.run = null;
    p.pushOff = 0;
    p.cutTo = null;
  }
  push(e.floor, p, 0, 0, p.facing, false, shooting);
}

/** How far outside the lane a man walking to his free-throw place keeps. */
const LANE_CLEAR = 0.5;
/** Free throws: everyone to his lane space; once the last one is up, the lane goes for it. */
function lane(e: HoopsLive, p: Player, busy: boolean) {
  const s = e.st;
  if (busy) return coast(e, p);
  const shooter = s.players[s.ft!.shooter];
  // the men on the lane go once it leaves his hands; the shooter and the rest once it touches
  // the ring
  if (s.crash && (e.ftTouched() || (p !== shooter && e.lined(p)))) return rebound(e, p);
  const l = e.ftSpot(p),
    [rx, rz] = e.rim(shooter.team),
    me = courtOf(e, shooter.team, p.x, p.z),
    // the shooter beside the lane walks out around the men lining it, then in to the line
    around = p.slot === shooter.slot && me.x < l.x + 0.6 && Math.abs(me.z) > 0.8,
    // the rest keep out of the lane on the way to their places: out of it to the side of theirs,
    // or around its corner at the line
    side = (l.z >= 0 ? 1 : -1) * (H.LANE_HALF + LANE_CLEAR),
    lane =
      Math.abs(me.z) < H.LANE_HALF + LANE_CLEAR / 2 &&
      l.x < H.FT_LINE &&
      Math.abs(l.z) > H.LANE_HALF,
    // a man going out behind the line to his place doesn't walk through the men lining the lane
    // or coming to it: from in the lane, up it past the line; from beside it, out past the row
    // of lane spaces first, as far out as two of him and a step (so two men going opposite ways
    // there never meet head on, each stopping for the other), then up outside the row past the
    // line (never back in toward his place before then, to be sent out again)
    rowZ = Math.abs(e.laneSpot(shooter.team, shooter.team, 1).z) + 2 * p.radius + LANE_CLEAR,
    out =
      p.slot !== shooter.slot && !e.lined(p) && me.x < H.FT_LINE
        ? Math.abs(me.z) < H.LANE_HALF
          ? { x: H.FT_LINE + LANE_CLEAR, z: me.z }
          : Math.abs(me.z) < rowZ - LANE_CLEAR / 2
            ? { x: me.x, z: (me.z >= 0 ? 1 : -1) * rowZ }
            : { x: H.FT_LINE + LANE_CLEAR, z: (me.z >= 0 ? 1 : -1) * rowZ }
        : null,
    // (in the lane, up or down it to his own space first, then out beside it there: never
    // out between two men already on their spaces, where there is no room for him; level with
    // his own once nearer it than the next space along)
    between =
      Math.abs(
        e.laneSpot(shooter.team, shooter.team, 1).x -
          e.laneSpot(shooter.team, e.other(shooter.team), 0).x,
      ) / 2,
    way =
      p.slot !== shooter.slot && lane
        ? me.x < H.FT_LINE
          ? { x: l.x, z: Math.abs(me.x - l.x) > between ? me.z : side }
          : { x: H.FT_LINE + LANE_CLEAR, z: side }
        : out,
    [x, z] = world(e, shooter.team, around ? { x: l.x + 1.4, z: me.z } : (way ?? l)),
    distance = K.len(x - p.x, z - p.z),
    // Walk toward each waypoint, then turn to watch the shooter from the assigned space.
    settled = !around && !way && distance < 0.33 && K.speedOf(p) < 0.4;
  steer(
    e.floor,
    p,
    x,
    z,
    distance > 3 ? 2.4 : 1.65,
    settled ? K.heading(rx - p.x, rz - p.z) : null,
  );
}

export type InboundPlan = {
  thrower: number;
  nextRead: number;
  outlets: number[];
  targets: Partial<Record<number, [number, number]>>;
};

/** Reserve a near outlet, an opposite outlet against pressure, and space for the other routes. */
function advanceInbound(e: HoopsLive) {
  const s = e.st;
  if (s.inbounder < 0 || s.inPlay || s.ball.state === 'pass') return;
  const from = s.players[s.inbounder],
    last = s.poss.inbound;
  if (
    (s.ball.state === 'held' && s.ball.holder === from.slot) ||
    (last?.thrower === from.slot && s.tick < last.nextRead)
  )
    return;
  const mates = e.mates(from).sort((a, b) => a.spot - b.spot),
    [x, z] = e.inboundSpot(),
    attack = s.attack[from.team],
    front = e.inFront(from.team, x),
    press = !front && pressOn(e, e.other(from.team)),
    defense = e.team(e.other(from.team)),
    points: InboundPlan['targets'] = {},
    relief = s.inboundAt >= 0 && s.tick - s.inboundAt >= 1.25 * TICK_HZ,
    outlets = mates.slice(0, press ? (relief ? 3 : 2) : 1),
    chosen: [number, number][] = [];
  for (const [index, p] of mates.entries()) {
    const side = (index % 2 ? 1 : -1) * attack;
    if (!outlets.includes(p)) {
      points[p.slot] = front
        ? nextSpot(e, p)
        : e.court(
            from.team,
            index < 2 ? BASE + 1.5 : BASE - 2.5,
            side * attack * (index < 2 ? 5 : 3.5),
          );
      continue;
    }
    // The third outlet cuts back through the middle once the split guards have had time.
    const near = x + attack * (front ? -1 : 1) * (index === 2 ? 4.5 : 3.1 + index * 1.8),
      center = z * 0.35 + (index === 2 ? 0 : side * (2.3 + index * 0.4)),
      picks = [
        last?.outlets.includes(p.slot) ? last.targets[p.slot] : undefined,
        [near, center],
        [near, center + side * 1.6],
        [near - attack, center - side * 1.7],
      ],
      limit = H.COURT.h / 2 - 0.75;
    let value = -Infinity;
    for (const pick of picks) {
      if (!pick) continue;
      const tx = K.clamp(pick[0], -BASE + 0.75, BASE - 0.75),
        tz = K.clamp(pick[1], -limit, limit);
      const dx = tx - x,
        dz = tz - z,
        length = dx * dx + dz * dz || 1;
      let room = 3,
        lane = 1.25;
      for (const d of defense) {
        room = Math.min(room, K.len(d.x - tx, d.z - tz));
        const share = ((d.x - x) * dx + (d.z - z) * dz) / length;
        if (share > 0.12 && share < 0.88)
          lane = Math.min(lane, K.len(d.x - x - dx * share, d.z - z - dz * share));
      }
      const occupied = chosen.some(([ox, oz]) => K.len(tx - ox, tz - oz) < 2),
        q = room + lane - K.len(p.x - tx, p.z - tz) * 0.23 - (occupied ? 4 : 0);
      if (q <= value) continue;
      value = q;
      points[p.slot] = [tx, tz];
    }
    const target = points[p.slot];
    if (target) chosen.push(target);
  }
  s.poss.inbound = {
    thrower: from.slot,
    nextRead: s.tick + Math.round(TICK_HZ * 0.28),
    outlets: outlets.map((p) => p.slot),
    targets: points,
  };
}

/** Candidates share the same reservations as the receivers. The clock can open up an emergency outlet. */
export function inboundReceivers(e: HoopsLive, p: Player, late: boolean) {
  const s = e.st,
    mates = e.mates(p),
    plan = s.poss.inbound;
  if (late || s.inPlay || !plan?.outlets.length) return mates;
  return mates.filter((o) => plan.outlets.includes(o.slot));
}

/** Follow the common inbound routes, or run the authored motions after the ball is ready. */
function inboundOffense(e: HoopsLive, p: Player, busy: boolean) {
  const s = e.st,
    b = s.ball;
  if (busy) return coast(e, p);
  // his three-second count runs on a throw in in the front court once the ball is the
  // inbounder's (engine rules): with no more of it left than getting out takes, out of the lane
  // ahead of his part in the play, as off the ball (`offBall`; a throw on its way that he has
  // with his count still running he waits for)
  const coming =
      s.receiver === p.slot && b.state === 'pass' && b.flight
        ? e.laneLeft(p, (b.flight.arrive - s.tick) * TICK) > 0
        : false,
    out = coming ? null : laneDue(e, p);
  if (out) return (void (p.catchWhy = 'lane-out'), steer(e.floor, p, out[0], out[1], p.top));
  const [ix, iz] = e.inboundSpot();
  // the pass is in the air to him: go get it, there as it gets there (`goGet`)
  if (p.slot === s.receiver && s.ball.state === 'pass')
    return (void (p.catchWhy = 'go'), goGet(e, p));
  // thrown to, through the windup: on as he was going, the way the throw leads him (`offBall`)
  if (p.slot === s.receiver && b.state === 'held' && b.holder === s.inbounder)
    return (void (p.catchWhy = 'held'), holdCourse(e, p));
  const ip = s.inPlay,
    role = ip ? ip.men.indexOf(p.slot) : -1;
  if (ip && role >= 0) return inboundPlay(e, p, role);
  const plan = s.poss.inbound,
    [x, z] = plan?.targets[p.slot] ?? nextSpot(e, p);
  p.open = plan?.outlets.includes(p.slot) ? [x, z] : null;
  steer(e.floor, p, x, z, p.top, K.heading(ix - p.x, iz - p.z));
}

/**
 * What a front-court inbound play is drawn to give: each man's cut ends at a spot, the ball
 * thrown in to him there as long from now as his walk to his start, the count and his cut take,
 * read by the shot model with the defense closing all that time; each look taken as it comes if
 * it beats what passing it up leaves, the looks after it and then playing on with the shot clock
 * it has: the best of them or the trip going on. `from`: thrown in from another spot (a timeout's
 * inbound, engine staffTimeout) by `by`, rather than the one the restart gives. None: -Infinity.
 */
export function inboundLook(
  e: HoopsLive,
  team: string,
  id: string,
  from?: { at: [number, number]; by: Player },
) {
  const s = e.st,
    play = INBOUNDS[id],
    thrower = from ? from.by.slot : s.inbounder,
    men = e
      .team(team)
      .filter((p) => p.slot !== thrower)
      .sort((a, b) => a.spot - b.spot),
    [ix, iz] = from ? from.at : e.inboundSpot(),
    side = from ? (from.at[1] >= 0 ? 1 : -1) : s.u.at.z >= 0 ? 1 : -1,
    // (the man throwing it in, or the one who will: the one who isn't on the floor's plays)
    inbounder = s.players[thrower] ?? e.team(team).find((p) => !men.includes(p)) ?? men[0];
  const looks: { v: number; t: number }[] = [];
  // each move goes on the slap or once the one it waits on is there, from where the man's move
  // before left him (his start spot, got to first)
  const there: number[] = [],
    start = play.start.map((sp) => world(e, team, { x: sp.x, z: sp.z * side })),
    // (walked to at the pace the play runs, then each move run all out: `inboundPlay`)
    ready = men.map((o, i) => (o ? jobTime(e, o, start[i][0], start[i][1], true) : 0));
  play.moves.forEach((m, k) => {
    const o = men[m.who];
    if (!o) return void (there[k] = Infinity);
    const [fx, fz] = start[m.who],
      [x, z] = world(e, team, { x: m.to.x, z: m.to.z * side }),
      go = Math.max(ready[m.who], m.after === undefined ? 0 : there[m.after]);
    there[k] = go + jobTime(e, { ...o, x: fx, z: fz, vx: 0, vz: 0, want: [0, 0] }, x, z, false);
    start[m.who] = [x, z];
    ready[m.who] = there[k];
    if (m.screen) return;
    const t = there[k] + e.flyOf('chest-pass', K.len(x - ix, z - iz), o, inbounder);
    looks.push({ v: e.lookFrom(o, x, z, t), t });
  });
  if (!looks.length) return -Infinity;
  // (the clock runs from the catch: playing on after the play has all of it)
  looks.sort((a, b) => a.t - b.t);
  // (each look taken if it beats holding it: the best of them and the trip going on)
  return Math.max(e.goingOn(team, e.clockLeft()), ...looks.map((l) => l.v));
}

/**
 * Where the men the inbounder may throw to are going, and how long from now (s) each gets there:
 * a man coming to the ball to the spot he is getting open at (`openSpot`); in a front-court
 * inbound play, each cut that hasn't got there yet, as `inboundPlay` runs them and `inboundLook`
 * times them: each move on the slap or once the one it waits on is there, all out from where his
 * move before leaves him (his first from where he is). Screens are set, never thrown to. What the
 * inbounder waits on (engine `inboundTick`).
 */
export function inboundCuts(e: HoopsLive) {
  const s = e.st,
    ip = s.inPlay,
    cuts: { p: Player; x: number; z: number; t: number }[] = [];
  // (a man coming to the ball for it, `inboundOffense`: to the spot he is getting open at,
  // `openSpot`, all out)
  for (const o of e.team(s.u.ball))
    if (o.open && o.slot !== s.inbounder && !ip?.men.includes(o.slot))
      cuts.push({
        p: o,
        x: o.open[0],
        z: o.open[1],
        t: jobTime(e, o, o.open[0], o.open[1], false),
      });
  if (!ip) return cuts;
  const play = INBOUNDS[ip.id],
    there: number[] = [],
    left = new Map<number, { x: number; z: number; t: number }>();
  play.moves.forEach((m, k) => {
    const o = s.players[ip.men[m.who]];
    if (!o) return void (there[k] = Infinity);
    if (ip.there[k] >= 0) return void (there[k] = 0);
    const [x, z] = world(e, o.team, { x: m.to.x, z: m.to.z * ip.side }),
      prev = left.get(m.who),
      go = Math.max(prev?.t ?? 0, m.after === undefined ? 0 : there[m.after]),
      from = prev
        ? { ...o, x: prev.x, z: prev.z, vx: 0, vz: 0, want: [0, 0] as [number, number] }
        : o;
    there[k] = go + jobTime(e, from, x, z, false);
    left.set(m.who, { x, z, t: there[k] });
    if (!m.screen) cuts.push({ p: o, x, z, t: there[k] });
  });
  return cuts;
}

/** A man in a front-court inbound play: to his spot, then on the count his move; a screener
 *  plants where his screen is. */
function inboundPlay(e: HoopsLive, p: Player, role: number) {
  const s = e.st,
    ip = s.inPlay!,
    play = INBOUNDS[ip.id],
    since = s.inboundAt >= 0 ? tick(e) - s.inboundAt : -1;
  let to = play.start[role],
    moving = false,
    screen = false,
    on = -1;
  // his moves in order: each on the slap, or once the move it waits on has got there
  for (let k = 0; k < play.moves.length; k++) {
    const m = play.moves[k];
    if (m.who !== role) continue;
    if (ip.went[k] < 0) {
      if (since < 0 || (m.after !== undefined && ip.there[m.after] < 0)) break;
      const t = tick(e);
      e.later(() => (ip.went[k] < 0 ? (ip.went[k] = t) : 0));
    }
    to = m.to;
    moving = true;
    screen = !!m.screen;
    on = k;
  }
  const [x, z] = world(e, p.team, { x: to.x, z: to.z * ip.side }),
    far = K.len(x - p.x, z - p.z),
    ball = K.heading(s.ball.x - p.x, s.ball.z - p.z),
    inb = s.players[s.inbounder];
  // the inbounder still walking out to the line: out of his way
  if (since < 0 && dist(inb, p) < 1.5) {
    const l = dist(inb, p) || 1;
    return steer(
      e.floor,
      p,
      p.x + ((p.x - inb.x) / l) * 1.5,
      p.z + ((p.z - inb.z) / l) * 1.5,
      3,
      ball,
    );
  }
  if (
    on >= 0 &&
    ip.there[on] < 0 &&
    (screen ? far < 0.6 && screenReady(p) : jobTime(e, p, x, z, !moving) <= readEvery(p) * TICK)
  ) {
    const t = tick(e);
    e.later(() => (ip.there[on] < 0 ? (ip.there[on] = t) : 0));
  }
  if (screen && far < 0.4) {
    steer(e.floor, p, x, z, 0.4, p.facing);
    if (p.y <= 0.05 && K.speedOf(p) < 2) K.start(p, MOVES, 'set-screen', tick(e));
    return;
  }
  steer(e.floor, p, x, z, moving ? p.top : paceTo(e, p, x, z), far < 1.2 ? ball : null);
}

// ---------------------------------------------------------------------------------------------
// The offense

/** Where he steps out of the lane when his three-second count is running out; null while there
 *  is time. Once he goes he keeps going, each tick the quickest way out as the bodies stand then,
 *  around the first one in his way. */
export function laneDue(e: HoopsLive, p: Player): [number, number] | null {
  if (p.lane <= 0) return (p.exit = null);
  // (a man in a move he can't leave goes once it is over: that much sooner)
  const out = laneExit(e, p),
    stuck = e.committed(p);
  if (!p.exit && p.lane < (H.LANE_SECONDS - out.t - stuck - LANE_SPARE) * TICK_HZ) return null;
  // once he has picked his way out he keeps to it, his legs going round whatever body steps
  // across it (`steer`); a man who turns back for another way every time the bodies shift never
  // gets out. Only the way he is on no longer getting him out before his count does turns him,
  // and only to one that still does: with none left that does, he keeps going the way he is going
  const left = (H.LANE_SECONDS - LANE_SPARE) * TICK_HZ - p.lane;
  if (!p.exit || (timeOut(p, p.exit) * TICK_HZ > left && out.t * TICK_HZ <= left)) p.exit = out.at;
  return p.exit;
}
/** Seconds until he is out of the lane going for a point past its line (`laneExit`): his time
 *  there, given (body.ts timeTo, on his legs from how he is moving now). */
function timeOut(p: Player, x: readonly number[]) {
  return B.timeTo(p, x[0], x[1], false);
}
/** Whether his three-second count leaves him less of it than getting out of the lane takes: no
 *  getting out, only going up with it (the allowance). The man with it shoots then (`handler`),
 *  as the pass to him read the catch (engine passValue). */
export function laneStuck(e: HoopsLive, p: Player) {
  return e.laneLeft(p, 0) < laneOut(e, p);
}
/** Seconds it takes him to get out of the lane, the quickest way (`laneExit`). */
export function laneOut(e: HoopsLive, p: Player) {
  return laneExit(e, p).t;
}
/**
 * His quickest way out of the lane, and how long it takes (`timeOut`): out either side or up past
 * the free throw line, at points along the lines either way of him. One read a tick for each
 * floor it is read on (the real one, or a what-if's: `trialNow`), for wherever he is on it.
 */
function laneExit(e: HoopsLive, p: Player) {
  const key = `${tick(e)}:${e.trialNow()}:${p.slot}:${p.x}:${p.z}:${p.vx}:${p.vz}`,
    had = LANE_EXIT_READ.get(e);
  // (kept against the state it was read from, so a restored state never reads another's legs)
  if (had?.st === e.st && had.key === key) return had.out;
  const out = laneExitNow(e, p);
  LANE_EXIT_READ.set(e, { st: e.st, key, out });
  return out;
}
const LANE_EXIT_READ = new WeakMap<
  HoopsLive,
  { st: object; key: string; out: { at: [number, number]; t: number } }
>();
function laneExitNow(e: HoopsLive, p: Player) {
  const c = courtOf(e, p.team, p.x, p.z);
  let at = null as [number, number] | null,
    t = Infinity;
  const way = (x: [number, number]) => {
    const tx = timeOut(p, x);
    if (tx < t) [t, at] = [tx, x];
  };
  for (const d of LANE_EXITS) {
    const along = K.clamp(c.x + d, 0.5, H.FT_LINE);
    way(e.court(p.team, along, H.LANE_HALF + 0.5));
    way(e.court(p.team, along, -H.LANE_HALF - 0.5));
    way(e.court(p.team, H.FT_LINE + 0.5, K.clamp(c.z + d, -H.LANE_HALF, H.LANE_HALF)));
  }
  return { at: at!, t };
}
/** How far either way along the lane lines (and across the top) he looks for a way out. */
const LANE_EXITS = [0, -1, 1, -2, 2];

/** What the set's next pass is worth on top of what the pass itself is (half points): the
 *  play's bonus, so the offense runs its set unless a look clearly beats it (`handler`). */
export const SET_BONUS = 0.075; // @rule: the maintainer's shoot/pass/drive values (Nov 25): +0.15 points
/**
 * Whether a pass from the man with the ball to `o` is the next pass of a play he runs without
 * anyone calling it, worth the play's bonus on top (`SET_BONUS`), as the set's next pass is:
 * the pick and roll or pick and pop (the screener rolling or popping off the ball screen he set
 * for him, since he came off it with the ball), and the drive and kick or drive and dish (on his
 * drive, the man whose defender has left him to help on it).
 */
export function playPass(e: HoopsLive, p: Player, o: Player) {
  const s = e.st,
    j = o.job;
  if (j && j.off === p.slot && j.at >= p.got && (j.act.do === 'roll' || j.act.do === 'pop'))
    return true;
  // (a drive under way is the man with the ball's: `drive` is the tick it started)
  return (
    s.drive >= 0 &&
    s.ball.controller === p.slot &&
    e.team(e.other(p.team)).some((d) => s.helping[d.slot] !== undefined && manOf(e, d) === o)
  );
}
/** Whether he has a ball screen set for him to use: using it is the play (`SET_BONUS`). */
export function screenUp(e: HoopsLive, p: Player) {
  return e.st.screens.some((x) => x.for === p.slot && x.set >= 0 && x.kind === 'ball');
}

function defenderRoom(e: HoopsLive, p: Player) {
  const defender = e.nearestFoe(p);
  return defender ? dist(p, defender) : Infinity;
}

/** How far off his read of each thing he could do a man is, one standard deviation in half
 *  points (`misread`): `MISREAD_AT` at an IQ of `MISREAD_IQ`, each point of IQ under it
 *  `MISREAD_PER` more, never under `MISREAD_LEAST`. */
const MISREAD_AT = 0.01, // @rule: the maintainer's shoot/pass/drive values (Nov 25): a 90 about ±0.02 pts
  MISREAD_IQ = 90, // @rule
  MISREAD_PER = 0.00075, // @rule: a 50 about ±0.08 points
  MISREAD_LEAST = 0.005; // @rule
/** How close to the best of his reads another has to be for him to take it now and then
 *  instead (`choose`, half points): this much with 10 seconds or more to shoot, down to none
 *  by `SLACK_UNTIL` seconds left, when he takes the cleanest look he has. */
const SLACK = 0.05, // @rule: the maintainer's shoot/pass/drive values (Nov 25): about ±0.1 points early
  SLACK_FROM = 10, // @rule
  SLACK_UNTIL = 5; // @rule
/** One thing the man with the ball could do and what he reads it worth (`handler`). */
type Option = {
  kind: 'shot' | 'drive' | 'pass' | 'set' | 'move';
  v: number;
  to?: Player | null;
};
/** How far off a man's read of one thing he could do is on this look (`handler`): his IQ sets
 *  how far, his luck on the look which way; the same look read again reads the same. */
export function misread(e: HoopsLive, p: Player, kind: Option['kind']) {
  const sd = Math.max(MISREAD_LEAST, MISREAD_AT + MISREAD_PER * (MISREAD_IQ - p.skill.iq)),
    k = ['shot', 'drive', 'pass', 'set', 'move'].indexOf(kind);
  return HB.gauss(K.luckAt(e.st.eye, p.slot, p.got, p.think, k)) * sd;
}
/**
 * Which of the things he could do he takes (`handler`): of those he reads worth at least holding
 * it (`keep`), the best, or now and then one close to it, as close as the clock leaves room
 * for (`SLACK`): picked by how near the best each is, the nearer the likelier. None: he holds it.
 */
export function choose(e: HoopsLive, p: Player, options: Option[], keep: number) {
  const ok = options.filter((o) => o.v > NO_PLAY && o.v >= keep);
  if (!ok.length) return null;
  const top = Math.max(...ok.map((o) => o.v)),
    slack = SLACK * K.clamp((e.clockLeft() - SLACK_UNTIL) / (SLACK_FROM - SLACK_UNTIL), 0, 1);
  if (slack <= 1e-9) return ok.find((o) => o.v === top)!;
  // (each by how near the best he reads it, half as likely each half of the slack off it)
  const near = ok.filter((o) => o.v >= top - slack),
    w = near.map((o) => DM.pow(2, (o.v - top) / (slack / 2))),
    sum = w.reduce((a, b) => a + b, 0);
  let r = K.roll(K.luckAt(e.st.eye, p.slot, p.got, p.think, 7)) * sum;
  for (let i = 0; i < near.length; i++) if ((r -= w[i]) <= 0) return near[i];
  return near[near.length - 1];
}

/** Whether the drive under way goes on (`handler`): unless his three-second count is running out
 *  in the lane (`out`, `laneDue`) with the drive no longer taking him at the rim. */
export function drivesOn(e: HoopsLive, p: Player, out: [number, number] | null) {
  return e.st.drive >= 0 && (!out || e.goingUp(p));
}
/** The moves on the dribble that work on a man (the step-back is weighed by its own jumper). */
export const DRIBBLE_MOVES = [
  'hesitation',
  'crossover',
  'in-and-out',
  'between-legs',
  'behind-back',
  'spin-move',
  'retreat-dribble',
];

/** Whether a move that carries him somewhere leaves him in bounds and in the front court, with
 *  nobody where it takes him by the time he gets there (a man coming at him keeps coming); with
 *  the ball in his hands (held, or picked up for it: a post step), on the steps he has left
 *  (engine stepsLeft: the ground his feet cover through it, every step, the play's travel). */
export function lands(e: HoopsLive, p: Player, mv: string, way?: number, face = p.facing) {
  const root = MOVES[mv].root,
    path = root && root !== 'stick' ? root.path : null,
    b = e.st.ball,
    held = (b.state === 'held' && b.holder === p.slot) || POST_STEPS.includes(mv),
    steps = held ? e.stepsLeft(p) : Infinity;
  // (in place, his legs stopping under him: `plant`)
  if (!path?.length) return coastsClear(e, p, mv) && (!held || stopIn(p) <= steps);
  const def = MOVES[mv],
    // a sided move goes the way it is sent, or the way his dribble hand sends it
    // (hoops-controls.ts dribbleMove)
    side = !def.sided ? 1 : (way ?? ((p.dribble?.hand ?? 'right') === 'right' ? -1 : 1)),
    end = path[path.length - 1][0],
    // where his legs take him through it from the way he is going (hoops-move.ts moveRun)
    run = (at: number) => {
      const [dx, dz] = moveRun(p, def, face, side, p.vx, p.vz, at);
      return [p.x + dx, p.z + dz];
    },
    [x, z] = run(end),
    clear = (px: number, pz: number) => inRoom(e, p, px, pz);
  if (!clear(x, z)) return false;
  let walked = 0,
    [wx, wz] = [p.x, p.z];
  // every few ticks along the way, not only where it ends: a move that carries him through a
  // man runs him into him, and one that bows out over a line takes him over it
  for (let at = 0; at <= end; at += Math.min(3, end - at) || 1) {
    const [px, pz] = run(at),
      t = at / TICK_HZ;
    if (!clear(px, pz)) return false;
    walked += K.len(px - wx, pz - wz);
    [wx, wz] = [px, pz];
    if (walked > steps) return false;
    if (
      e.st.players.some((o) => {
        if (o === p) return false;
        // (going on as he is: the play's legs, engine carried)
        const [ox, oz] = e.carried(o, t, t);
        return K.len(ox - px, oz - pz) <= o.radius + p.radius + 0.2;
      })
    )
      return false;
    if (at === end) break;
  }
  return true;
}
/** The post steps by his man: the ball comes up into his hands as he goes (`post`). */
const POST_STEPS = ['post-hook-step', 'post-drop-step'];
/** Whether a man with the ball at (x, z) has his feet and the ball beside him clear of the half
 *  line and of the lines round the floor (as his legs keep them, hoops-move.ts lined): every
 *  move with the ball that takes him somewhere asks this one (`lands`, `coastsClear`). */
export function inRoom(e: HoopsLive, p: Player, x: number, z: number) {
  const a = e.st.attack[p.team],
    room = ballClear(p);
  return x * a > room && Math.abs(x) <= H.COURT.w / 2 - room && Math.abs(z) <= H.COURT.h / 2 - room;
}
/** A move that doesn't carry him (a hesitation, a crossover, a pump or pass fake) has him
 *  coasting on what he carries into it until he plants (`coast`, hoops-move.ts coastGo): nobody
 *  where that takes him by the time he gets there, a man coming at him still coming, or he runs
 *  into him; and in bounds all the way to where his coast stops him (`inRoom`: in a move, his
 *  legs only brake, the lines' law is his run's, so a coast that carries him over a line takes
 *  him over it). */
/** Whether a throw he starts now keeps his feet inside the lines while the ball is still his:
 *  in it his legs only brake what he carries (`coast`), so a pass let go late on his way at a
 *  line takes him over it with the ball. Once it's out of his hands (its release) the lines are
 *  nothing to him. The staff throws only one that doesn't (engine pass). */
export function coastsIn(p: Player, mv: string) {
  const v = K.speedOf(p);
  if (v < 0.1) return true;
  // (out the way the referee has him: his body over a line, engine `outside`)
  const def = MOVES[mv],
    room = p.radius,
    ux = p.vx / v,
    uz = p.vz / v,
    end = (def.markers?.release as number | undefined) ?? def.ticks,
    inside = (x: number, z: number) =>
      Math.abs(x) <= H.COURT.w / 2 - room && Math.abs(z) <= H.COURT.h / 2 - room;
  for (let at = 0; at <= end; at += Math.min(3, end - at) || 1) {
    const go = coastGo(p, v, at)[0];
    if (!inside(p.x + ux * go, p.z + uz * go)) return false;
    if (at === end) break;
  }
  return true;
}
/** The ground he covers stopping from his speed now, braking the whole way (`coastsClear`). */
function stopIn(p: Player) {
  const v = K.speedOf(p);
  return v < 0.1 ? 0 : coastGo(p, v, Math.ceil(v / brakeOf(p)))[0];
}
function coastsClear(e: HoopsLive, p: Player, mv: string) {
  const def = MOVES[mv],
    v = K.speedOf(p);
  if (v < 0.1) return true;
  const end = (def.markers?.plant as number | undefined) ?? def.ticks,
    ux = p.vx / v,
    uz = p.vz / v,
    // (where his coast stops him: braking the whole way)
    stops = Math.ceil(v / brakeOf(p)),
    [all] = coastGo(p, v, stops);
  if (!inRoom(e, p, p.x + ux * all, p.z + uz * all)) return false;
  for (let at = 0; at <= end; at += Math.min(3, end - at) || 1) {
    const go = coastGo(p, v, at)[0],
      px = p.x + ux * go,
      pz = p.z + uz * go,
      t = at / TICK_HZ;
    if (!inRoom(e, p, px, pz)) return false;
    if (
      e.st.players.some((o) => {
        if (o === p) return false;
        // (going on as he is: the play's legs, engine carried)
        const [ox, oz] = e.carried(o, t, t);
        return K.len(ox - px, oz - pz) <= o.radius + p.radius + 0.2;
      })
    )
      return false;
    if (at === end) break;
  }
  return true;
}
/** The way a handler cuts out of a move: onto the drive the move is weighed opening (engine
 *  driveLine, as `moveValue` prices it), past his man and on to his finish in front of the rim;
 *  a man already under it cuts back out to that finish, never on past it. */
export function cutFrom(e: HoopsLive, p: Player): [number, number] {
  const line = e.driveLine(p),
    [tx, tz] = line.past ?? line.rim,
    l = K.len(tx - p.x, tz - p.z) || 1;
  return [(tx - p.x) / l, (tz - p.z) / l];
}

/** Whether a defender is between a man and the rim: he gets to the man's line to it, where it
 *  passes nearest him, before the man does. A man who sags off is still in the way. */
export function between(e: HoopsLive, p: Player, man: Player | null) {
  if (!man) return false;
  const [rx, rz] = e.rim(p.team),
    ax = rx - p.x,
    az = rz - p.z,
    d2 = ax * ax + az * az || 1,
    k = K.clamp(((man.x - p.x) * ax + (man.z - p.z) * az) / d2, 0, 1),
    x = p.x + ax * k,
    z = p.z + az * k;
  return k > 0 && B.timeTo(man, x, z, false) <= B.timeTo(p, x, z, false);
}

/** Whether his drive's line (its first point, `to`: engine driveLine) goes the way of the ball
 *  screen set for him, the screener's side of him: off the screener's hip. The other way he
 *  rejects it. */
export function usesScreen(e: HoopsLive, p: Player, scr: Player, to: [number, number]) {
  const a = e.st.attack[p.team],
    screen = Math.sign((scr.z - p.z) * a),
    goes = Math.sign((to[1] - p.z) * a);
  return screen === 0 || goes === 0 || screen === goes;
}
/**
 * The side a man drives with a ball screen set for him: the side he would go (`side`), or the
 * other, whichever his read of the drive has worth more (`attackValue`, each side's line past
 * the man in front of him and on to the rim: engine driveLine). Toward the screen he uses it;
 * away from it he rejects it, the way a man shading the screen leaves open. With no screen set
 * for him, `side`.
 */
export function driveSideOf(e: HoopsLive, p: Player, side: -1 | 1): -1 | 1 {
  const s = e.st;
  if (!s.screens.some((x) => x.for === p.slot && x.set >= 0 && x.kind === 'ball')) return side;
  const was = s.driveSide;
  try {
    s.driveSide = side;
    const go = e.attackValue(p);
    s.driveSide = -side as -1 | 1;
    return e.attackValue(p) > go ? (-side as -1 | 1) : side;
  } finally {
    s.driveSide = was;
  }
}
/**
 * Where a drive heads now on its line (engine driveLine): past the man in front of him, or at the
 * rim; with a ball screen set for him that the line uses, tight off the screener's hip until he
 * is past him (`screen`). What the play steers him at (`drive`) and what its forecast runs him at
 * (engine attackOn).
 */
export function driveTo(
  e: HoopsLive,
  p: Player,
  line: { past: [number, number] | null; rim: [number, number] },
): { at: [number, number]; screen: boolean } {
  const s = e.st,
    a = s.attack[p.team],
    [rx, rz] = e.rim(p.team),
    at = line.past ?? line.rim,
    sc = s.screens.find(
      (x) =>
        x.for === p.slot &&
        x.set >= 0 &&
        x.kind === 'ball' &&
        usesScreen(e, p, s.players[x.by], at),
    );
  if (!sc) return { at, screen: false };
  const scr = s.players[sc.by];
  // tight off the screener's hip until past him
  if (K.len(rx - p.x, rz - p.z) < K.len(rx - scr.x, rz - scr.z) - 0.3) return { at, screen: true };
  const [hx, hz] = K.toWorld(scr.x, scr.z, K.heading(rx - scr.x, rz - scr.z), -0.2, 0),
    side = Math.sign((scr.z - p.z) * a || s.driveSide);
  return { at: [hx, hz + side * 0.9 * a], screen: true };
}

/** Calls a man up for a ball screen: the one named, or the nearest big. A call replaces one
 *  already on its way. */
export function callScreen(e: HoopsLive, p: Player, screener?: Player) {
  const s = e.st;
  const big =
    screener ??
    e
      .team(p.team)
      .filter((o) => o.slot !== p.slot && o.spot >= 4)
      .sort((a, b) => dist(a, p) - dist(b, p))[0];
  if (!big || big.slot === p.slot || big.team !== p.team) return;
  // (the man himself takes the call, not him as the caller sees him; it lands once every man
  // has decided, `later`)
  const by = big.slot,
    t = tick(e),
    side = courtOf(e, p.team, p.x, p.z).z >= 0 ? 1 : -1,
    flip = s.poss.flip;
  e.later(() => {
    for (const sc of s.screens)
      if (sc.for === p.slot && sc.kind === 'ball' && sc.set < 0) sc.until = t;
    s.poss.called = t;
    s.players[by].job = {
      // a job's action is drawn like the set's, before the mirror to the ball's side
      act: { do: 'screen', for: p.spot, at: { x: 8.2, z: side * 0.9 * flip }, kind: 'ball' },
      at: t,
      to: { x: 8.2, z: side * 0.9 },
      set: -1,
      done: false,
    };
    s.screens.push({
      by,
      for: p.slot,
      kind: 'ball',
      x: 0,
      z: 0,
      aimed: false,
      set: -1,
      until: Number.MAX_SAFE_INTEGER,
      played: '',
      playedBy: [],
      guard: -1,
    });
  });
}
/** The ball screen on its way flips to the handler's other side. */
export function flipScreen(e: HoopsLive, p: Player) {
  const s = e.st,
    sc = s.screens.find(
      (x) => x.for === p.slot && x.kind === 'ball' && x.set < 0 && x.until >= tick(e),
    );
  if (!sc) return;
  const big = s.players[sc.by],
    j = big.job;
  if (!j || j.act.do !== 'screen' || !j.to) return;
  const t = tick(e);
  e.later(() => {
    const k = s.players[sc.by].job;
    if (!k || k.act.do !== 'screen' || !k.to) return;
    s.players[sc.by].job = {
      ...k,
      act: { ...k.act, at: { x: k.act.at.x, z: -k.act.at.z } },
      to: { x: k.to.x, z: -k.to.z },
    };
    sc.aimed = false;
    s.poss.called = t;
  });
}
/** Give and go: the passer cuts hard to the rim for the ball back, to whichever side of it he
 *  gets to with more room from the defense (`roomAt`, rated: nothing re-read there). */
export function giveAndGo(e: HoopsLive, p: Player) {
  const s = e.st,
    c = s.ball.controller >= 0 ? s.ball.controller : s.receiver,
    h = c >= 0 ? s.players[c] : null,
    worth = (sp: H.CourtSpot) => (h && h !== p ? roomAt(e, p, ...world(e, p.team, sp)) : 0),
    to = worth(RIM_CUT_L) >= worth(RIM_CUT_R) ? { ...RIM_CUT_L } : { ...RIM_CUT_R };
  p.job = { act: { do: 'cut', to, kind: 'basket' }, at: tick(e), to, set: -1, done: false };
  p.home = to;
  e.later(() => (s.drive = -1));
}

/**
 * The man who comes to meet a teammate holding the ball with his dribble used (live, in the
 * front court, not on his way up with it): the nearest of the rest to him, read once a tick.
 * Null otherwise.
 */
export function outletOf(e: HoopsLive, h: Player): Player | null {
  const s = e.st;
  if (OUTLET.s === s && OUTLET.tick === s.tick && OUTLET.h === h.slot) return OUTLET.to;
  let to: Player | null = null;
  if (
    h.picked &&
    s.ball.controller === h.slot &&
    s.ball.state === 'held' &&
    s.phase === 'live' &&
    !s.shot &&
    e.inFront(h.team, h.x)
  ) {
    let near = Infinity;
    for (const o of e.team(h.team)) {
      if (o === h) continue;
      const l = dist(o, h);
      if (l < near) [near, to] = [l, o];
    }
  }
  OUTLET.s = s;
  OUTLET.tick = s.tick;
  OUTLET.h = h.slot;
  OUTLET.to = to;
  return to;
}
const OUTLET = { s: null as unknown, tick: -1, h: -1, to: null as Player | null };

export function screenReady(p: Player) {
  return p.move === 'set-screen' && p.y <= 0.05 && K.speedOf(p) < 2;
}

/** Setting a screen: to the spot (beside the ball handler's defender for a ball screen), picked
 *  once he is a reaction from it, where that defender is going by then as he sees him go
 *  (`screenAim`): he sets it where the defender is coming rather than chasing a spot that moves
 *  with him; then jump-stopped there, planted and still, until the man has come off it or isn't
 *  coming. */
export function screenJob(
  e: HoopsLive,
  p: Player,
  j: Job,
  act: Extract<H.HoopsAction, { do: 'screen' }>,
) {
  const s = e.st,
    t = tick(e),
    sc = s.screens.find((x) => x.by === p.slot && x.until >= t);
  const user = e.team(p.team).find((o) => o.spot === act.for);
  // a ball screen is for the man with the ball; once he has given it up it is off
  if (!sc || !user || (act.kind === 'ball' && s.ball.controller !== user.slot && j.set < 0)) {
    if (sc) e.later(() => (sc.until = t));
    return void (j.done = true);
  }
  if (j.set >= 0) {
    // planted: he holds until the man is by, or isn't coming (the ball gone from him on a ball
    // screen; off the ball, the man going away from it out of reach of it)
    steer(e.floor, p, sc.x, sc.z, 0.5, p.facing);
    K.start(p, MOVES, 'set-screen', t);
    const reach = p.radius + user.radius + p.arm,
      by = dist(user, p) > reach && sc.played !== '',
      away = (p.x - user.x) * user.vx + (p.z - user.z) * user.vz < 0,
      // (a ball screen he drives away from, out of its reach, is rejected: it is over too)
      gone =
        act.kind === 'ball'
          ? s.ball.controller !== user.slot || (s.drive >= 0 && away && dist(user, p) > reach)
          : away && dist(user, p) > reach;
    // a ball screen his man got over or under and is back between him and the rim, the man with
    // the ball not by it nor gone, both of them a reaction on from it: he turns and sets it again
    // on the other side of that man, once
    const guard = act.kind === 'ball' ? e.nearestFoe(user) : null;
    if (
      guard &&
      !by &&
      !gone &&
      !sc.again &&
      sc.played !== '' &&
      s.drive < 0 &&
      (t - j.set) * TICK > B.reactionOf(user) + B.reactionOf(p) &&
      between(e, user, guard)
    ) {
      p.job = {
        ...j,
        act: { ...act, at: { x: act.at.x, z: -act.at.z } },
        to: j.to ? { x: j.to.x, z: -j.to.z } : null,
        set: -1,
      };
      e.later(() =>
        Object.assign(sc, { aimed: false, set: -1, played: '', playedBy: [], again: true }),
      );
      return;
    }
    if (by || gone) {
      j.done = true;
      e.later(() => (sc.until = t));
      // a ball screener rolls or pops, whichever look the coverage leaves him the better (his
      // look at the end of each, the defense closing on the way); an off-ball screener slips to
      // space
      const c = courtOf(e, p.team, p.x, p.z),
        lookAt = (sp: H.CourtSpot) => {
          const [x, z] = world(e, p.team, sp);
          return e.thinking(p, () => e.lookFrom(p, x, z, B.timeTo(p, x, z)));
        };
      let to: H.CourtSpot | null = null,
        roll = false;
      if (act.kind === 'ball') {
        // the spots the floor gives him: down his line to the rim, and out behind the arc at his
        // angle and either side of it, each looked at from there as the defense closes
        let best = -Infinity;
        for (const sp of rollPop(c)) {
          const v = lookAt(sp.at);
          if (v > best) [best, to, roll] = [v, sp.at, sp.roll];
        }
      }
      to ??= nearestOpen(e, p, p.spot >= 4 ? BIG_SPOTS : SPACING);
      p.job = {
        act: { do: roll ? 'roll' : 'pop', to },
        at: t,
        to,
        set: -1,
        done: false,
        ...(act.kind === 'ball' ? { off: user.slot } : {}),
      };
      p.home = to;
    }
    return;
  }
  let x: number,
    z: number,
    ud: Player | null = null;
  if (sc.aimed) [x, z] = [sc.x, sc.z];
  else if (act.kind === 'ball') {
    // beside the handler's defender, on the side the handler will go
    // the man on his teammate, where he sees him
    const on = e.nearestFoe(user);
    ud = on ? on : null;
    const side = Math.sign(act.at.z * s.poss.flip - courtOf(e, p.team, user.x, user.z).z) || 1;
    const [rx, rz] = e.rim(p.team);
    const along = ud ? K.heading(rx - ud.x, rz - ud.z) : K.heading(rx - user.x, rz - user.z);
    // (a man sagging off the ball has to come up through the screen to get to it: it goes no
    // farther off the ball than a man plays it from before he has weighed him, `cushionOf`)
    const most = ud ? armOff(ud, user, CUSHIONS[CUSHIONS.length >> 1]) : 0,
      off = ud ? K.len(ud.x - user.x, ud.z - user.z) : 0,
      ref =
        ud && off > most
          ? {
              x: user.x + ((ud.x - user.x) / off) * most,
              z: user.z + ((ud.z - user.z) / off) * most,
            }
          : (ud ?? user);
    // (facing the rim a man's right is the court's +z at either end, so `side` is his right)
    [x, z] = K.toWorld(ref.x, ref.z, along, 0.1, side * 0.75);
  } else {
    [x, z] = world(e, p.team, j.to!);
    const on = e.nearestFoe(user);
    ud = on ? on : null;
    if (ud) {
      x += (ud.x - x) * 0.3;
      z += (ud.z - z) * 0.3;
    }
  }
  if (!sc.aimed) {
    const aim = screenAim(p, x, z, ud);
    if (aim) {
      [x, z] = aim;
      e.later(() => Object.assign(sc, { x: aim[0], z: aim[1], aimed: true }));
    }
  }
  const far = K.len(x - p.x, z - p.z);
  // he keeps to the man he is screening until he jump-stops into it: that is his spot
  const face = K.heading(user.x - p.x, user.z - p.z) + K.PI;
  steer(e.floor, p, x, z, p.top * 0.85, far < 1 ? face : null);
  // he jump-stops into it; still moving when the man hits it is a moving screen
  if (far < 0.6 && p.y <= 0.05 && K.speedOf(p) < 2 && K.start(p, MOVES, 'set-screen', t)) {
    j.set = t;
    // the man on his teammate as he sees it, for the read of a switch
    const [px, pz] = [p.x, p.z],
      guard = e.nearestFoe(user)?.slot ?? -1;
    e.later(() => Object.assign(sc, { x: px, z: pz, set: t, guard, aimed: true }));
    if (sc.kind === 'ball') interrupt(e, user);
  }
}

/** The spot a screener commits to (`screenJob`): once his legs get him to the spot beside the
 *  defender within a reaction, that spot led by where the defender is going by then, as he sees
 *  him go; null while he is farther off than that. */
export function screenAim(p: Player, x: number, z: number, ud: Player | null) {
  const t = B.timeTo(p, x, z);
  if (t > B.reactionOf(p)) return null;
  if (!ud) return [x, z] as [number, number];
  // (where the defender's legs have him by then, on his ratings: body.ts goneTo)
  const g = B.goneTo(ud, t);
  return [x + g[0] - ud.x, z + g[1] - ud.z] as [number, number];
}
const RIM_CUT_R: H.CourtSpot = { x: 1.3, z: 1 },
  RIM_CUT_L: H.CourtSpot = { x: 1.3, z: -1 };
/**
 * Where he goes in the flow, textbook spacing with nothing pictured: a big to the nearest open
 * spot round the rim (the dunker spots, the blocks, the high post), everyone else to the nearest
 * open spacing spot (`nearestOpen`); a man whose man is above him, farther from the rim than he
 * is as he sees him, cuts behind him to the rim on his side.
 */
export function flowSpot(e: HoopsLive, p: Player, _h: Player): H.CourtSpot | null {
  const s = e.st,
    guard = s.players.find((o) => o.team !== p.team && manOf(e, o) === p) ?? null,
    [rx, rz] = e.rim(p.team),
    me = courtOf(e, p.team, p.x, p.z);
  if (guard && me.x >= H.FT_LINE - 1e-9) {
    if (K.len(guard.x - rx, guard.z - rz) > K.len(p.x - rx, p.z - rz)) {
      const cut = me.z >= 0 ? RIM_CUT_R : RIM_CUT_L;
      if (!e.team(p.team).some((o) => o !== p && dist(courtOf(e, o.team, o.x, o.z), cut) < 2))
        return cut;
    }
  }
  return nearestOpen(e, p, p.spot >= 4 ? BIG_SPOTS : SPACING);
}

/** The open spot nearest him: one no teammate is standing in or headed to, away from the ball,
 *  and one he gets to without running past the ball on the way (a spot across the ball from him
 *  is someone else's to fill: he never crosses through the man with it and his defender). */
function nearestOpen(e: HoopsLive, p: Player, spots: H.CourtSpot[]) {
  const s = e.st,
    ballC = courtOf(e, p.team, s.ball.x, s.ball.z),
    me = courtOf(e, p.team, p.x, p.z);
  let best = p.home,
    score = Infinity;
  for (const sp of spots) {
    if (dist(sp, ballC) < BALL_ROOM || crossesBall(me, sp, ballC)) continue;
    const taken = e
      .team(p.team)
      .some(
        (o) =>
          o.slot !== p.slot && (dist(courtOf(e, o.team, o.x, o.z), sp) < 2 || dist(o.home, sp) < 1),
      );
    if (taken) continue;
    const c = dist(sp, me);
    if (c < score) {
      score = c;
      best = sp;
    }
  }
  return best;
}

/** How far from the ball a spacing spot stands (m): about a pass and a step off it. */
const BALL_ROOM = 3;
/** Whether the straight way from `a` to `b` runs past the ball: somewhere along it, short of
 *  either end, he would come within the ball's room of it (court terms). */
function crossesBall(a: H.CourtSpot, b: H.CourtSpot, ball: H.CourtSpot) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    l2 = dx * dx + dz * dz;
  if (l2 < 1e-9) return false;
  const u = ((ball.x - a.x) * dx + (ball.z - a.z) * dz) / l2;
  if (u <= 0 || u >= 1) return false;
  return K.len(a.x + u * dx - ball.x, a.z + u * dz - ball.z) < BALL_ROOM;
}
/** How fast a man goes to a spot off the ball: there by when the ball could first come to him
 *  there (the next look of the man with it, or the throw in, and the pass's flight), never faster
 *  than his legs; with the ball not his team's, as fast as they go. */
function paceTo(e: HoopsLive, p: Player, x: number, z: number) {
  const s = e.st,
    c = s.ball.controller >= 0 ? s.ball.controller : s.inbounder,
    h = c >= 0 ? s.players[c] : null;
  if (!h || h === p || h.team !== p.team) return p.top;
  const t = Math.max(0, lookIn(e, h)) * TICK + e.flyOf('chest-pass', K.len(x - h.x, z - h.z), h, p),
    load = p.load ?? 1,
    at = (v: number) => B.timeToStop(p, x, z, false, load, 1, v);
  // (the pace whose run there, his legs picking up to it and braking onto the spot as his
  // steering has them, `timeToStop`, gets him there then: all out if even that is later)
  let hiAt = at(p.top);
  if (hiAt >= t) return p.top;
  let lo = 0,
    hi = p.top,
    loAt = Infinity;
  for (let i = 0; i < PACE_TRIES; i++) {
    const mid = (lo + hi) / 2,
      m = at(mid);
    if (m > t) {
      lo = mid;
      loAt = m;
    } else {
      hi = mid;
      hiAt = m;
    }
  }
  // (the pace between the last two that gets him there on time, never one halving's step off it:
  // a pace that jumped a step from one tick to the next would be a course no read of him holds)
  return loAt < Infinity && loAt > hiAt ? hi - ((hi - lo) * (t - hiAt)) / (loAt - hiAt) : hi;
}
/** How many halvings find the pace that gets him to a spot on time (`paceTo`). */
const PACE_TRIES = 6;

/** How much sooner he gets to a spot than the first of theirs (s), rated (body.ts timeTo, each
 *  from where he is and the way he is going): the room a spot gives him, read with nobody moved
 *  or played on. */
function roomAt(e: HoopsLive, p: Player, x: number, z: number) {
  let theirs = Infinity;
  for (const o of e.team(e.other(p.team))) theirs = Math.min(theirs, B.timeTo(o, x, z));
  return theirs - B.timeTo(p, x, z);
}
/** Whether he gets to a point before every man of the other team, each where he sees him. */
function beatsTheirs(e: HoopsLive, p: Player, at: { x: number; z: number }) {
  const mine = B.timeTo(p, at.x, at.z);
  return e.team(e.other(p.team)).every((o) => B.timeTo(o, at.x, at.z) > mine);
}
/** Whether one of a team's men gets his hands on a ball knocked loose off no try before every
 *  man of theirs, on its flight as it goes (engine looseFirst, the chase in play): the same for
 *  every man of the team, so read once a tick. */
function oursLoose(e: HoopsLive, team: string) {
  const s = e.st;
  if (looseRead.s !== s || looseRead.tick !== s.tick || looseRead.trial !== e.trialNow())
    looseRead = { s, tick: s.tick, trial: e.trialNow(), teams: {} };
  return (looseRead.teams[team] ??= e.looseFirst(team) < e.looseFirst(e.other(team)));
}
let looseRead: {
  s: HoopsLive['st'] | null;
  tick: number;
  trial: number;
  teams: Record<string, boolean>;
} = { s: null, tick: -1, trial: 0, teams: {} };
function firstTo(e: HoopsLive, p: Player, at: { x: number; z: number }) {
  const mine = B.timeTo(p, at.x, at.z);
  return e.team(p.team).every((o) => o.slot === p.slot || B.timeTo(o, at.x, at.z) >= mine);
}
/**
 * A shot is up or the ball is loose. Once he has read where it is going (engine boardSpot: where
 * his hands can first meet it, standing, reaching or in the air) a man near enough goes there and
 * goes up for it on time; until then the offense crashes its side of the rim or gets back, and the
 * defense finds a man and puts a body on him.
 */
/**
 * The man a defender puts a body on when a shot goes up (`rebound`): of the men going to the
 * glass he is the nearest defender to, the one who gets there first. Every crasher gets the one
 * defender nearest him. A man is going there
 * when the defender gets to him before the man gets to where the miss comes down on average (`g`,
 * engine missDown), or the man gets there before the defender does (in under the rim already, the
 * inside is his), each man as `see` has him (where the defender sees him; a forecast's floor).
 * Null: nobody. What the play's box out takes and every read of one (engine boxOut, the carom
 * races).
 */
export function boxOutPick(e: HoopsLive, p: Player, g: { x: number; z: number }): Player | null {
  // (his own run to where the miss comes down, once; and when it comes down)
  const mine = B.timeTo(p, g.x, g.z),
    left = downIn(e),
    going = (v: Player) => {
      const there = B.timeTo(v, g.x, g.z);
      // (he steers onto the spot in front of the man, arriving stopped; the man crashes all out;
      // a man who gets there before he does, one in under the rim already, has the inside on him
      // and is his to put a body on too; and so is one whose way there comes through him, his
      // body on the man's line to it, nearer it than the man: the inside is his already;
      // and one who gets there by the time it comes down, standing near it or not: he is in on
      // it, the way his own side reads a man in on it, `readShot`). A man he would only get to
      // first is going only once he heads in: one standing out at the arc is no man to leave the
      // glass for)
      return (
        there <= left ||
        (v.vx * (g.x - v.x) + v.vz * (g.z - v.z) > 0 && B.timeToStop(p, v.x, v.z) < there) ||
        there < mine ||
        inWay(p, v, g)
      );
    },
    // (a man going there is his to take when he is the nearest of his to him: every crasher
    // gets the one defender nearest him, never two, his own man or not)
    free = (o: Player) => !e.team(p.team).some((d) => d.slot !== p.slot && dist(d, o) < dist(p, o));
  // (of the men going there that are his, the one who gets there first: a crasher on his back
  // before a man still a sprint away)
  let pick: Player | null = null,
    first = Infinity;
  for (const o of e.team(e.other(p.team))) {
    if (!going(o) || !free(o)) continue;
    const there = B.timeTo(o, g.x, g.z);
    if (there < first) [pick, first] = [o, there];
  }
  return pick;
}
/** The man a defender boxes out on the shot up: the one he picks (`boxOutPick`), held for the
 *  shot once he has picked him, the way a man finds his body and stays with it however the man
 *  moves after. The play's box out and every read of it (engine boxOut) the same. */
export function boxOutFor(
  e: HoopsLive,
  p: Player,
  g: { x: number; z: number },
  // (his own pick in the play is his for good; a read leaves the shot's picks be)
  keep = false,
): Player | null {
  const sh = e.st.shot,
    held = sh?.picks[p.slot];
  if (held !== undefined) return e.st.players[held];
  const pick = boxOutPick(e, p, g);
  if (keep && pick && sh) sh.picks[p.slot] = pick.slot;
  return pick;
}
/** Whether a man's way to a point comes through `p` (`boxOutPick`): `p` nearer it than he is,
 *  and within a body's width of the line from him to it. */
function inWay(p: Player, v: Player, g: { x: number; z: number }) {
  const ax = g.x - v.x,
    az = g.z - v.z,
    l2 = ax * ax + az * az;
  if (l2 < 1e-9 || dist(p, g) >= Math.sqrt(l2)) return false;
  const k = K.clamp(((p.x - v.x) * ax + (p.z - v.z) * az) / l2, 0, 1);
  return K.len(v.x + ax * k - p.x, v.z + az * k - p.z) <= p.radius + v.radius;
}
/**
 * Where a defender boxing out `man` stands (`rebound`): a body's width in front of him on his way
 * to the ball, his back to him, wherever he goes. A man on the move is on his way where he is
 * going (as the defender sees him); one standing, to where the miss comes down (`mx`, `mz`). He
 * stays on him: a crasher who drifts off to a long carom has him in his way still, to go through
 * or all the way round. The play's spot and every read of one (engine boxOut).
 */
export function boxSpot(
  p: Player,
  man: { x: number; z: number; vx?: number; vz?: number; radius: number },
  mx: number,
  mz: number,
): [number, number] {
  const v = K.len(man.vx ?? 0, man.vz ?? 0),
    moving = v > BOX_MOVING,
    l = K.len(mx - man.x, mz - man.z),
    // (a man standing right where it comes down: on him from his own side)
    pl = K.len(p.x - man.x, p.z - man.z) || 1,
    ux = moving ? man.vx! / v : l > 1e-6 ? (mx - man.x) / l : (p.x - man.x) / pl,
    uz = moving ? man.vz! / v : l > 1e-6 ? (mz - man.z) / l : (p.z - man.z) / pl,
    at = p.radius + man.radius;
  return [man.x + ux * at, man.z + uz * at];
}
/**
 * Whether a man puts his body on `man` now, boxing him out from where the miss comes down
 * (`mx`, `mz`): level with him or in his way to it (never from behind him: that is over his
 * back) and on him, within a step of their bodies meeting. The hit comes first and the turn and
 * the seal in front of him after, in the box out (`rebound`, a person's box out alike,
 * hoops-controls.ts).
 */
export function boxesOut(
  p: { x: number; z: number; radius: number },
  man: { x: number; z: number; radius: number },
  mx: number,
  mz: number,
) {
  return (
    K.len(man.x - p.x, man.z - p.z) <= p.radius + man.radius + BOX_REACH &&
    (p.x - man.x) * (mx - man.x) + (p.z - man.z) * (mz - man.z) >= 0
  );
}
/** How often a man going to the glass gets round an even man boxing him out, and how many
 *  rating points of offensive boarding over the boxer's defensive boarding take that chance
 *  about one logistic unit up (`getsRound`). */
export const BOX_BEAT = 0.25,
  BOX_SPREAD = 12;
/** Whether a man going to the glass wins the fight for the spot against the man who would box
 *  him out on this shot: a rated roll, his offensive boarding against the boxer's defensive
 *  boarding (each with strength and leap in it), once a shot for the pair. A box out is a
 *  contest of ratings, never a collision (hoops-move.ts around). */
export function getsRound(e: HoopsLive, o: Player, p: Player) {
  const sh = e.st.shot;
  if (!sh) return false;
  const edge = (O.boardOf(o, true) - O.boardOf(p, false)) / BOX_SPREAD,
    chance = 1 / (1 + DM.exp(-(DM.log(BOX_BEAT / (1 - BOX_BEAT)) + edge)));
  return K.roll(K.luckAt(e.st.eye, o.slot, p.slot, sh.upAt, 11)) < chance;
}
/** How far apart (m) two bodies may be for one to put his on the other: a step. */
const BOX_REACH = 0.4; // @scale: a step
/** A man going faster than this (m/s) is on his way somewhere: a man boxing him out stands in
 *  it (`boxSpot`); slower, he is standing and the way to the ball is to where the miss comes
 *  down. */
const BOX_MOVING = 0.5; // @scale: a step's drift, under a walk

export function rebound(e: HoopsLive, p: Player): boolean | void {
  // until he sees it go up he plays on as he was going
  if (!readShot(e, p)) return (void (p.boardWhy = 'unread'), coast(e, p));
  const s = e.st,
    b = s.ball,
    t = tick(e),
    back = p.team === s.possession && p.job?.act.do === 'get-back',
    spot = b.state === 'rim' || b.state === 'loose' ? e.boardSpot(p) : null;
  // he goes after it when his legs get him there by the time it comes down there, or when he
  // gets there first of his team; the man getting back, only then. A ball down on the floor has
  // no box out left to win: it is anyone's who gets to it, so every man not getting back goes
  // for it (`onFloor`), and a loose one every man who still gets there before the quickest of
  // theirs (as he sees them)
  if (
    spot &&
    ((!back && (e.onFloor() || B.timeTo(p, spot.x, spot.z) <= (spot.tick - t) * TICK)) ||
      firstTo(e, p, spot) ||
      (b.state === 'loose' && beatsTheirs(e, p, spot)))
  ) {
    // (his feet stay inside the lines: at the line he reaches for it from there, engine
    // meetsAt, the way a man a pass comes to stands for it, engine catchSpot)
    const def = MOVES[spot.move],
      [sx, sz] = K.reachSpot(p, def, spot.x, spot.z, H.AVERAGE_HEIGHT),
      [x, z] = e.inside({ ...p, x: sx, z: sz });
    const aim = K.free(p, MOVES) ? e.boardReady(p, spot.move) : null;
    // (for the book: going for it, up now or on his way to it)
    p.boardWhy = (aim !== null ? 'up ' : 'go ') + spot.move;
    if (aim !== null) return void e.startBallMeet(p, spot.move, aim);
    return steer(e.floor, p, x, z, p.top, K.heading(spot.x - p.x, spot.z - p.z), true);
  }
  // a ball knocked loose off no try (a poke, a pass off a man) has no glass to crash or box out
  // for: the men out of its race play the trip that follows from who they read getting it, the
  // side that has it spreading to its places, the other getting back (`backSpot`). The trip is
  // the offense's until one of the defense has the ball, so the defense's men out of the race
  // go on defending it as they were (false: the caller plays his defense)
  if (!s.shot && b.state === 'loose') {
    if (p.team !== s.possession) return false;
    const ours = oursLoose(e, p.team),
      face = K.heading(b.x - p.x, b.z - p.z);
    if (!ours) {
      const [x, z] = backSpot(e, p);
      return steer(e.floor, p, x, z, p.top, face);
    }
    const [hx, hz] = world(e, p.team, p.home);
    return steer(e.floor, p, hx, hz, p.top, face);
  }
  const shooting = s.possession,
    [rx, rz] = e.rim(shooting);
  if (p.team === shooting) {
    if (p.job?.act.do === 'get-back') {
      p.boardWhy = 'back';
      const [x, z] = backSpot(e, p);
      // (at a sprint: the trip the other way starts the moment they have it)
      return steer(e.floor, p, x, z, p.top, K.heading(rx - p.x, rz - p.z));
    }
    // to where the miss is going to come down; off the iron with no flight left to read, to the
    // ball
    // (his feet inside the lines, `inside`)
    p.boardWhy = 'crash';
    const g = e.caromFor(p) ?? b,
      [gx, gz] = e.inside({ ...p, x: g.x, z: g.z });
    return steer(e.floor, p, gx, gz, p.top, K.heading(rx - p.x, rz - p.z));
  }
  // the defense: put a body on his own man if he is going to the glass, otherwise on the nearest
  // man nobody nearer has. A man is his to box out when he gets to him before the man gets to
  // where he reads the miss coming down (the rim, before he has read it), each man where and
  // going as he sees him: one running back down the floor never gets there first
  const [mx, mz] = e.missDown() ?? [rx, rz],
    pick = boxOutFor(e, p, { x: mx, z: mz }, true),
    // (a man who wins the fight for the spot gets round him: then it is a race to the ball)
    round = !!pick && getsRound(e, pick, p),
    man = pick && !round ? pick : null;
  // (for the book: each pair's fight once a shot)
  const sh = s.shot;
  if (pick && sh && !sh.rounds.some(([a, b]) => a === pick.slot && b === p.slot))
    sh.rounds.push([pick.slot, p.slot, round ? 1 : 0]);
  if (!man) {
    p.boardWhy = 'nobody';
    // nobody to put a body on: to where the miss comes down that he gets to first
    // (his feet inside the lines, `inside`)
    const g = e.caromFor(p) ?? b,
      [gx, gz] = e.inside({ ...p, x: g.x, z: g.z });
    return steer(e.floor, p, gx, gz, p.top, K.heading(rx - p.x, rz - p.z));
  }
  // between him and where he reads the miss coming down (`missDown`: the rim before he has read
  // it), a body's width in front of him; never farther from it than he already is: he holds his
  // ground and lets a man who drifts away from it go
  // the box out starts on the hit: in his way and on him, he puts his body on him and turns his
  // back to him from there (`boxesOut`), never waiting to be square first (a man not yet boxed
  // out steps round him like any body, hoops-move.ts around)
  const [x, z] = boxSpot(p, man, mx, mz),
    face = K.heading(mx - man.x, mz - man.z);
  if (boxesOut(p, man, mx, mz)) {
    p.boardWhy = 'box';
    if (p.move !== 'box-out' && K.start(p, MOVES, 'box-out', tick(e), { partner: man.slot }))
      // (for the book: on whom, and the tick)
      s.shot?.boxOns.push([man.slot, tick(e)]);
    // (his feet as quick as his stance lets them go, squared up to the rim: body.ts capToward)
    return steer(e.floor, p, x, z, p.top, face);
  }
  // not on him yet: in his way to it, level with him or beside him (up to a body behind his
  // shoulder), he steps into him where they meet (his man's way as he sees it, a run of his own
  // on: no braking onto a spot in front of him, which a man running to the glass is past before
  // he gets there); the hit starts the box out. From farther behind him, round to the spot in
  // front of him
  const ml = K.len(mx - man.x, mz - man.z) || 1,
    ahead =
      ((p.x - man.x) * (mx - man.x) + (p.z - man.z) * (mz - man.z)) / ml >=
      -(p.radius + man.radius);
  if (ahead) {
    // (him he meets body to body, never stepping round him: hoops-move around, `into`)
    p.into = man.slot;
    p.boardWhy = 'meet';
    // (all out at where he meets him, never braking onto it: the man is past a spot he slows to
    // stop on before he gets there. His body on the man's he closes no faster than he can stop
    // at the brace, hoops-move around: a hit, never a run into him)
    // (where the man's legs have him by the time his own get there, on their ratings: body.ts
    // timeTo, goneTo)
    const lead = B.timeTo(p, man.x, man.z, false),
      g = B.goneTo(man, lead),
      tx = g[0],
      tz = g[1],
      // (a meeting point under his feet: straight at the man)
      [ax, az] =
        K.len(tx - p.x, tz - p.z) > p.radius ? [tx - p.x, tz - p.z] : [man.x - p.x, man.z - p.z],
      al = K.len(ax, az) || 1;
    return push(
      e.floor,
      p,
      (ax / al) * p.top,
      (az / al) * p.top,
      K.heading(man.x - p.x, man.z - p.z),
    );
  }
  // (the spot in front of him goes with him: there moving as he moves, `chase`, never braking
  // onto where it was)
  p.boardWhy = 'round';
  chase(e.floor, p, x, z, man.vx, man.vz, p.top, K.len(x - p.x, z - p.z) < 1 ? face : null);
}

/**
 * Where a man getting back on a shot goes: on the line from the rim he defends to the shot's rim,
 * as far up it as he still gets to before any of theirs could (to slow the outlet), back at the
 * rim when he gets nowhere first.
 */
function backSpot(e: HoopsLive, p: Player): [number, number] {
  const [hx, hz] = e.rim(e.other(p.team)),
    [rx, rz] = e.rim(p.team),
    l = K.len(rx - hx, rz - hz) || 1,
    foes = e.team(e.other(p.team));
  let at: [number, number] = [
    hx + ((rx - hx) / l) * BACK_DEPTH[0],
    hz + ((rz - hz) / l) * BACK_DEPTH[0],
  ];
  for (const d of BACK_DEPTH) {
    const x = hx + ((rx - hx) / l) * d,
      z = hz + ((rz - hz) / l) * d,
      mine = B.timeTo(p, x, z);
    if (foes.every((o) => B.timeTo(o, x, z) > mine)) at = [x, z];
  }
  return at;
}
/** How far up the floor from the rim he defends a man getting back may stop (m). */
const BACK_DEPTH = [2, 6, 10, 14, 18];

// ---------------------------------------------------------------------------------------------
// The defense

/** A press is on while the ball is in its part of the floor: once the offense has it past, the
 *  defense is back in its half court. */
export function pressOn(e: HoopsLive, team: string) {
  const s = e.st,
    def = defenseOf(e, team);
  if (def.kind !== 'press' || !def.press) return false;
  const off = e.other(team),
    ballC = courtOf(e, off, s.ball.x, s.ball.z);
  if (def.press.depth === 'half') return ballC.x < 10;
  if (!s.poss.pressed) return false;
  return ballC.x > (def.press.depth === 'full' ? BASE - 1 : BASE - 4);
}

/**
 * A shot going up as he reads it: the man with the ball shows it, he sees it once it has shown
 * as long as his reaction (engine shows), and he reads
 * it as the real thing (`reads`), whether it is or a pump fake. He makes his call, staying with
 * his own man for the board or going at it, and going at it, times his jump on the shot as he
 * sees it so his hand is at its highest when the ball would leave: at the rim a block try, out
 * on the floor a contest. Nothing he doesn't see goes into it: a fake he buys gets the jump a
 * shot would have, and leaves him in the air.
 */
function contestShot(e: HoopsLive, p: Player) {
  const s = e.st,
    b = s.ball;
  if (p.y > 0.05 || !K.free(p, MOVES) || b.flight) return false;
  if (b.holder < 0) return b.controller >= 0 && meetFinish(e, p, s.players[b.controller]);
  const sh = s.players[b.holder];
  if (sh.team === p.team) return false;
  if (e.shows(p, sh) !== SIGNAL.shot || !reads(e, p, sh)) {
    if (p.onShot?.man === sh.slot) p.onShot = null;
    return false;
  }
  // the shot as it shows: a pump fake is the jumper it shows until it parts from it
  // (hoops-move.ts shownAs), so he times his jump on the shot it shows
  const seen = sh,
    move = shownAs(sh.move),
    shDef = MOVES[move],
    release = shDef?.markers?.release;
  if (release === undefined) return false;
  // seconds until it leaves his hands, his jump hanging as long as he springs (run.ts timeAt)
  const shHang = K.hangOf(sh, H.GRAVITY),
    toGo = Math.max(
      0,
      K.timeAt(shDef, release, shHang, seen.rate) - K.timeAt(shDef, seen.cursor, shHang, seen.rate),
    );
  // one call: down with his hands up at the spot in front of him (or, not his man, with his own
  // for the board), or one jump at it (a swing at the rim, from behind him the chase-down):
  // whichever leaves the shot worth least, the board he gives up and the foul his run carries
  // him into counted, the call the shooter's read of him makes (engine risesAt)
  // (weighed the moment he sees it go up, then again each reaction while he is still down: a man
  // running at him gets there)
  const first = p.onShot?.man !== sh.slot || p.onShot.shown !== sh.shownAt;
  if (first) {
    p.onShot = { man: sh.slot, shown: sh.shownAt, went: false };
  } else if (!due(e, p)) return false;
  // (a man whose legs and reach can't get a hand to it by then makes no call: the forecast
  // leaves him out the same, engine outOfReach)
  const at = e.releaseOf(seen, move);
  if (e.outOfReach(seen, p, at, toGo * TICK)) return (void (p.onShot!.call = 'out'), false);
  const how = e.risesAt(seen, p, at, toGo * TICK);
  // (his call, for the book)
  p.onShot!.call = !how ? 'out' : how.home ? 'home' : how.rise ? 'up' : 'stay';
  if (!how || how.home) return false;
  p.onShot!.went = true;
  if (!how.rise) return false;
  const mv = how.move,
    r = MOVES[mv].reach![0],
    hang = K.hangOf(p, H.GRAVITY),
    rise = (K.timeAt(MOVES[mv], r.from, hang) + K.timeAt(MOVES[mv], r.to, hang)) / 2,
    // (his read of when it goes is off by as much as he doesn't read ahead, engine timingSlip:
    // his eye's error on this look, from the eye's own luck, never the game's)
    off =
      (HB.gauss(K.luckAt(s.eye, 0x4000 + p.slot * 16 + sh.slot, tick(e))) * e.timingSlip(p)) / TICK;
  p.rise = {
    move: mv,
    at: tick(e) + Math.max(0, Math.round(toGo - rise + off)),
    // (a block: from where his arm gets into the ball, engine blockSpot)
    ...(mv === 'contest' ? {} : { to: e.blockSpot(p, seen, at) }),
  };
  return true;
}

/**
 * A drive he sees coming at his rim: he reads where and when it goes up the way the driver does
 * (engine finishWay, on the driver as he sees him), and once a block at it would have to start
 * within a reaction he times his jump on that read (engine risesAt), off by as much as he doesn't
 * read ahead, as he would a shot he sees go up: a shot blocker leaves on the gather, not a
 * reaction after the ball is on its way. Going early on a read is his to be beaten on: a pull-up or a
 * kick goes by him in the air.
 */
function meetFinish(e: HoopsLive, p: Player, h: Player) {
  const s = e.st;
  if (h.team === p.team || h.team !== s.possession) return false;
  if (e.shows(p, h) !== SIGNAL.drive || !reads(e, p, h)) return false;
  // (nobody farther from the rim than a block's reach and what his legs cover in the window)
  const [rx, rz] = e.rim(h.team),
    def = MOVES.block,
    r = def.reach![0],
    hang = K.hangOf(p, H.GRAVITY),
    rise = (K.timeAt(def, r.from, hang) + K.timeAt(def, r.to, hang)) / 2,
    window = rise * TICK + B.reactionOf(p);
  if (K.len(p.x - rx, p.z - rz) > BLOCK_RANGE + p.arm + p.top * B.legsLeft(p) * window)
    return false;
  if (!due(e, p)) return false;
  const seen = h,
    f = e.finishWay(seen);
  if (!f.r || f.t > window) return false;
  const how = e.risesAt(seen, p, f.r, f.t);
  if (!how || how.home || !how.rise) return false;
  const mv = how.move,
    m = MOVES[mv],
    q = m.reach![0],
    up = (K.timeAt(m, q.from, hang) + K.timeAt(m, q.to, hang)) / 2,
    off =
      (HB.gauss(K.luckAt(s.eye, 0x4000 + p.slot * 16 + h.slot, tick(e))) * e.timingSlip(p)) / TICK;
  p.onShot = { man: h.slot, shown: h.shownAt, went: true, call: 'up' };
  p.rise = {
    move: mv,
    at: tick(e) + Math.max(0, Math.round(f.t / TICK - up + off)),
    ...(mv === 'contest' ? {} : { to: e.blockSpot(p, seen, f.r) }),
  };
  return true;
}
/** Whether a swing started now gets his hand up (the middle of its reach) only after the ball
 *  in the air has topped out: a swing only goes at it on its way up (engine swingsAt), so it
 *  would only go by it. */
function late(e: HoopsLive, p: Player, move: string) {
  const b = e.st.ball,
    f = b.flight!,
    def = MOVES[move],
    r = def.reach![0],
    hang = K.hangOf(p, H.GRAVITY),
    up = e.st.tick + (K.timeAt(def, r.from, hang) + K.timeAt(def, r.to, hang)) / 2;
  for (let t = e.st.tick; t < up && t < f.arrive; t++)
    if (e.flightSeen(p, t + 1)[1] < e.flightSeen(p, t)[1]) return true;
  return false;
}
/** The way a man turns so the hand his swing puts up in front of him (to his right) lines up
 *  with a point. */
function aimSwing(p: Player, move: string, at: { x: number; z: number }) {
  const r = MOVES[move].reach![0],
    k = p.height / H.AVERAGE_HEIGHT,
    toward = K.heading(at.x - p.x, at.z - p.z);
  let best = toward,
    miss = Infinity;
  const was = p.facing;
  for (const turn of [0, -1, 1]) {
    p.facing = K.wrap(toward + turn * DM.atan2(r.at[2] * k, r.at[0] * k));
    const [x, , z] = K.anchorPoint(p, r.at, H.AVERAGE_HEIGHT, 1),
      d = K.len(x - at.x, z - at.z);
    if (d < miss) {
      miss = d;
      best = p.facing;
    }
  }
  p.facing = was;
  return best;
}

/**
 * A pass in the air, once he has seen it (his reaction): if he can get a hand to a point on its
 * way before it gets there, where it goes by between his ankles and his reach, he goes for it,
 * facing the ball, so it comes into his hands (engine touch). Where he would go for it is
 * `laneSpotOf`, the passer's read of him the same (hoops-engine.ts laneOf); whether he does is
 * `goesFor`, his call on his beat.
 */
function jumpLane(e: HoopsLive, p: Player) {
  const s = e.st,
    b = s.ball,
    f = b.flight;
  if (!f || s.passer < 0 || s.players[s.passer].team === p.team) return false;
  if (!e.seesPass(p)) return false;
  // (the man he reads it going to: on his run to get it, or going on as he is, engine carried)
  const to = e.passReadFor(p),
    // (how hard it is going as he weighs it, `goesFor`)
    speed = DM.hypot(b.vx, b.vy, b.vz),
    // (on his run to get it once he is on it, `goGet`, and into his catch, as far as the tick he
    // takes it: engine catcherNow, worked out once a tick)
    got = to && to.team !== p.team ? e.catcherNow(to) : null,
    last = got ? got.last : f.arrive - s.tick;
  const catcher: CatcherAt =
      !to || to.team === p.team
        ? () => null
        : got
          ? (j) => {
              const r = got.at(j);
              return [r[0], r[1], to.radius];
            }
          : (j) => {
              const [mx, mz] = e.carried(to, j * TICK, j * TICK);
              return [mx, mz, to.radius];
            },
    c = laneSpotOf(e, p, (j) => e.flightSeen(p, s.tick + j), last, catcher, speed);
  // (for the book, on the beat he weighs it: his spot on its true way, his eye's miss on it
  // aside, the way the passer's read has it)
  if (p.laidFor !== s.passTick && due(e, p)) {
    const sure = laneSpotOf(e, p, (j) => K.arcAt(b, s.tick + j), last, catcher, speed);
    p.laidSure = sure ? O.pickChance(p, speed, false, sure.depth) : -1;
    p.laidSureLook = laneLook(p, speed, sure);
  }
  if (!c || !goesFor(e, p, c, speed)) return false;
  if (c.kind === 'reach') steer(e.floor, p, c.x, c.z, p.top, K.heading(b.x - p.x, b.z - p.z));
  // (his steering brings him onto that spot stopped, bent down or up in the air for it on time,
  // from this tick on: `underPass`)
  else {
    p.rise = {
      move: c.kind === 'low' ? 'catch-low' : 'catch-high',
      at: s.tick + c.j - c.up,
      x: c.x,
      z: c.z,
    };
    underPass(e, p);
  }
  return true;
}
/** Up for a pass (`jumpLane`): his steering onto the spot he goes for it from, stopped there,
 *  facing the ball, until his move for it is due, then the move. Every tick from his call on,
 *  the tick of the call too: a man with no legs asked of him on a tick doesn't move on it. */
function underPass(e: HoopsLive, p: Player) {
  const b = e.st.ball,
    r = p.rise!,
    t = tick(e);
  if (t >= r.at) {
    K.start(p, MOVES, r.move, t, { aim: K.heading(b.x - p.x, b.z - p.z) });
    p.rise = null;
  } else steer(e.floor, p, r.x!, r.z!, p.top, K.heading(b.x - p.x, b.z - p.z));
}
/** Where a man goes for a pass (`laneSpotOf`): how (bent down for it, catch-low; his arm out to
 *  it on his feet; up in the air for it, catch-high), the tick of it he meets (`j` from now) and
 *  the spot he takes for it, how deep his hands get into it there, how much more than enough
 *  his legs have to get him there (m), and the ticks before then he starts the move for it. */
export type LaneSpot = {
  kind: 'low' | 'reach' | 'high';
  j: number;
  x: number;
  z: number;
  depth: number;
  margin: number;
  up: number;
};
/** The ball `j` ticks from now as a man sees it, and the man it is going to then (x, z, his
 *  body's size; null when nobody of theirs). */
type Seen = (j: number) => readonly [number, number, number] | readonly number[];
type CatcherAt = (j: number) => readonly [number, number, number] | null;
/**
 * The one decision of where a man goes for a pass, the play's (`jumpLane`) and the passer's read
 * of him (hoops-engine.ts laneOf) alike: from his body `p` as it is, the ball `see(j)` ticks on
 * up to its getting there (`last`) going `speed` as he weighs it, the man it goes to
 * `catcher(j)`. The first point of its way his hands can get to and come up with it more often
 * than not (`laneGoes`), where it goes by between his ankles and his reach, on his feet (every
 * other tick, `laneSpotAt`); failing that, over his raised hands, up in the air for it
 * (`highSpotAt`). A point he gets only fingertips to is no reason to pass up the clean one he
 * jumps for: with none he comes up with, the surest he gets to (his stay: `laneGoes`). Null if
 * he can get to none of it.
 */
export function laneSpotOf(
  e: HoopsLive,
  p: Player,
  see: Seen,
  last: number,
  catcher: CatcherAt,
  speed: number,
) {
  const got = { c: null as LaneSpot | null, pick: -1 };
  // (his hands on it there, `pick`: the first he comes up with ends the look)
  const takes = (c: LaneSpot | null) => {
    if (!c) return false;
    const pick = O.pickChance(p, speed, false, c.depth);
    if (pick > got.pick) [got.c, got.pick] = [c, pick];
    return laneGoes(pick);
  };
  for (let j = 1; j <= last; j += 2)
    if (takes(laneSpotAt(e, p, see, last, catcher, j))) return got.c;
  if (p.y > 0.05 || !K.free(p, MOVES)) return got.c;
  for (let j = 1; j <= last; j++) if (takes(highSpotAt(e, p, see, catcher, j))) return got.c;
  return got.c;
}
/** Going for a pass on his feet at its point `j` ticks on (`laneSpotOf`), or null. */
export function laneSpotAt(
  e: HoopsLive,
  p: Player,
  see: Seen,
  last: number,
  catcher: CatcherAt,
  j: number,
): LaneSpot | null {
  const [x, y, z] = see(j);
  if (y < H.LOW_HANDS || y > p.reach) return null;
  const l = K.len(x - p.x, z - p.z) || 1,
    stop = Math.min(l, p.arm * H.LANE_STOP),
    // under his standing hands: bent down for it, his hands out in front of his knees onto it,
    // timed to meet it as they take it (catch-low)
    k = p.height / H.AVERAGE_HEIGHT,
    bent = LOW.radius * k - Math.abs(y - LOW.at[1] * k),
    standing = e.laneDepth(p, stop, y);
  if (bent > 0 && bent > standing) {
    // (a point he can't get down to in time is no point to stand and reach for: his standing
    // hands are over it, and he goes for the next he can bend to)
    if (j < LOW_SECURE) return null;
    const out = Math.min(l, LOW.at[0] * k),
      bx = x - ((x - p.x) / l) * out,
      bz = z - ((z - p.z) / l) * out;
    // (farther off than his legs go in that time at the most: no spot, his run never read,
    // body.ts coverMost)
    if (l - out > B.coverMost(p, j * TICK)) return null;
    // (his steering brings him onto that spot stopped: `defend`, his rise)
    const margin = B.coverInStop(p, bx, bz, j * TICK, false) - (l - out);
    if (margin < 0 || intoCatcher(p, bx, bz, catcher(j))) return null;
    return {
      kind: 'low',
      j,
      x: bx,
      z: bz,
      depth: Math.max(bent, laneDeep(e, p, see, last, bx, bz, 'catch-low', j)),
      margin,
      up: LOW_SECURE,
    };
  }
  const need = l - p.arm - p.radius;
  if (need > B.coverMost(p, j * TICK)) return null;
  const sx = x - ((x - p.x) / l) * stop,
    sz = z - ((z - p.z) / l) * stop,
    // (steered onto the spot short of it, arriving stopped there)
    margin = need > 0 ? B.coverInStop(p, sx, sz, j * TICK, false) - need : -need;
  // a body there with his arm out to it, if it is worth leaving his man for
  if (margin < 0 || intoCatcher(p, sx, sz, catcher(j))) return null;
  return {
    kind: 'reach',
    j,
    x: sx,
    z: sz,
    depth: Math.max(standing, laneDeep(e, p, see, last, sx, sz, p.move, j)),
    margin,
    up: 0,
  };
}
/** A pass coming over his raised hands at its point `j` ticks on: his hands meet it going up for
 *  it (hoops-engine.ts goUpAt), from a spot he can be standing on when he has to leave the floor
 *  (`laneSpotOf`), or null. */
export function highSpotAt(
  e: HoopsLive,
  p: Player,
  see: Seen,
  catcher: CatcherAt,
  j: number,
): LaneSpot | null {
  const [x, y, z] = see(j);
  if (y <= p.reach) return null;
  const up = e.goUpAt(p, y);
  if (up < 0 || up > j) return null;
  const k = p.height / H.AVERAGE_HEIGHT,
    out = H.JUMP_OUT * k,
    l = K.len(x - p.x, z - p.z) || 1,
    need = l - p.radius - out;
  if (need > B.coverMost(p, (j - up) * TICK)) return null;
  const stand = Math.min(l, out),
    sx = x - ((x - p.x) / l) * stand,
    sz = z - ((z - p.z) / l) * stand,
    // (steered onto where he goes up from, arriving stopped there)
    margin = need > 0 ? B.coverInStop(p, sx, sz, (j - up) * TICK, false) - need : -need;
  if (margin < 0 || intoCatcher(p, sx, sz, catcher(j))) return null;
  // (his jump timed to put his hands through it)
  return {
    kind: 'high',
    j,
    x: sx,
    z: sz,
    depth: MOVES['catch-high'].reach![0].radius * k,
    margin,
    up,
  };
}
/** How deep his hands get into a pass he goes for from a spot (`x`, `z`), in a move, facing the
 *  ball: where he meets it `j` ticks from now, on over the ticks after as it keeps coming at
 *  him, as he sees it, the deepest (the play's `closest`, hoops-engine.ts deepIn). */
function laneDeep(
  e: HoopsLive,
  p: Player,
  see: Seen,
  last: number,
  x: number,
  z: number,
  move: string,
  j: number,
) {
  const m = { ...p },
    [ax, , az] = see(j);
  m.x = x;
  m.z = z;
  m.move = move;
  m.facing = K.heading(ax - x, az - z);
  return e.deepIn(m, see, j, last);
}
/** Whether the spot he would take to get a hand on a pass is in the body of the man it is going
 *  to (`catcher`, where he is carried on to by then): getting there goes through his back, a foul
 *  and never a play on the ball, so it is no spot to go for it from. */
function intoCatcher(p: Player, x: number, z: number, c: readonly [number, number, number] | null) {
  return !!c && K.len(c[0] - x, c[1] - z) < p.radius + c[2];
}
/**
 * Whether he goes for a pass, on his feet or up in the air: weighed once a pass, on his beat
 * (`due`), and held to till it is gone; until he has weighed it he plays his man (`laneGoes`,
 * the passer's read of him the same). `speed`: the ball's speed as he weighs it.
 */
function goesFor(e: HoopsLive, p: Player, c: LaneSpot, speed: number) {
  const s = e.st;
  if (p.laidFor === s.passTick) return p.laidGo;
  if (!due(e, p)) return false;
  p.laidFor = s.passTick;
  p.laidPick = O.pickChance(p, speed, false, c.depth);
  p.laidGo = laneGoes(p.laidPick);
  p.laidMargin = c.margin;
  p.laidLook = laneLook(p, speed, c);
  return p.laidGo;
}
/** For the book: what a lane call weighed (the play's, `goesFor`, and the passer's read of it,
 *  engine laneOf): where he is and how he is going, his facing, how high off the floor, free to
 *  go up for it, the ball's speed as he weighs it, and his spot (its kind, 0 low, 1 reach, 2
 *  high, -1 none; its tick; x, z; how deep his hands get; his legs' margin). */
export function laneLook(
  p: {
    x: number;
    z: number;
    vx: number;
    vz: number;
    facing: number;
    y: number;
    move: string;
    cursor: number;
  },
  speed: number,
  c: LaneSpot | null,
) {
  return [
    p.x,
    p.z,
    p.vx,
    p.vz,
    p.facing,
    p.y,
    K.free(p as Player, MOVES) ? 1 : 0,
    speed,
    c ? LOOK_KINDS.indexOf(c.kind) : -1,
    c?.j ?? -1,
    c?.x ?? 0,
    c?.z ?? 0,
    c?.depth ?? 0,
    c?.margin ?? 0,
  ];
}
const LOOK_KINDS: LaneSpot['kind'][] = ['low', 'reach', 'high'];
/** A defender leaves his man for a pass only when he comes up with it more often than not: his
 *  hands as far onto it as he gets where he goes for it (`LaneSpot` depth), by his rating
 *  (hoops-odds.ts pickChance, `pick`; the passer reads him the same, hoops-engine.ts laneOf). A
 *  gamble he would lose leaves his man open for nothing. */
export const GO_FOR = 0.5; // @scale: better than even (the maintainer: "the proper steal fix")
export function laneGoes(pick: number) {
  return pick > GO_FOR;
}
export function defenseReaction(e: HoopsLive, p: Player, busy: boolean): boolean {
  const s = e.st,
    b = s.ball,
    t = tick(e);
  // (for the book: what he plays this tick, set where he plays it, and where it steers him)
  p.defWhy = '';
  p.defAim = null;
  if (p.rise && p.rise.x !== undefined) {
    // up for a pass: under it until he leaves the floor, unless somebody has it already
    if (b.state !== 'pass') p.rise = null;
    else {
      underPass(e, p);
      return true;
    }
  }
  // a shot he sees going up: his rise is timed now, and goes this tick if it is due
  if (!p.rise) contestShot(e, p);
  // staying down on the shot he reads: to the spot in front of him, hands up, while the man
  // still has it (where he sees him)
  const on = p.onShot,
    shooter = on?.went && !p.rise && b.holder === on.man ? s.players[on.man] : null;
  if (shooter && !busy) {
    const [rx, rz] = e.rim(shooter.team),
      [cx, cz] = contestSpot(p, shooter, rx, rz);
    steer(e.floor, p, cx, cz, p.top, K.heading(shooter.x - p.x, shooter.z - p.z));
    return true;
  }
  if (p.rise) {
    const man = on ? s.players[on.man] : manOf(e, p);
    // the ball already gone and his swing would only get there after it tops out: going up now
    // is a hand on it on the way down (goaltending), so he stays down
    if (t >= p.rise.at && b.state === 'shot' && b.flight && late(e, p, p.rise.move)) p.rise = null;
    // read as a fake when it is time to go, he holds until he sees it for real or the shooter
    // leaves the floor (`reads`)
    else if (
      t >= p.rise.at &&
      on &&
      man &&
      man.y < 0.05 &&
      b.holder === man.slot &&
      !reads(e, p, man)
    )
      steer(e.floor, p, p.x, p.z, p.top, K.heading(man.x - p.x, man.z - p.z));
    else if (t >= p.rise.at) {
      // he goes up square to where the ball will be, so the swing puts his hand on it
      const aim =
        on && man && MOVES[man.move]?.markers?.release !== undefined
          ? aimSwing(p, p.rise.move, e.releaseOf(man, shownAs(man.move)))
          : man
            ? K.heading(man.x - p.x, man.z - p.z)
            : undefined;
      K.start(p, MOVES, p.rise.move, t, { dir: 1, aim });
      p.rise = null;
    } else if (man) {
      // (a block from where his arm gets into the ball, a contest from his contest spot)
      const [rx, rz] = e.rim(man.team),
        [cx, cz] = p.rise.to ?? contestSpot(p, man, rx, rz);
      // (there and stopped, square to him)
      steer(e.floor, p, cx, cz, p.top, K.heading(man.x - p.x, man.z - p.z));
    }
    return true;
  }
  if (busy) {
    coast(e, p);
    return true;
  }
  // committed to a reach: he coasts into it, turned to where the ball was going to be
  if (p.move === 'steal-reach' && !K.free(p, MOVES)) {
    push(e.floor, p, 0, 0, p.facing);
    return true;
  }
  if (
    (s.crash || b.state === 'shot' || b.state === 'rim' || b.state === 'loose') &&
    rebound(e, p) !== false
  )
    return true;
  if (b.state === 'pass' && jumpLane(e, p)) {
    p.defWhy = 'lane';
    return true;
  }
  return false;
}

/** Reaction to fakes and steals while the team's assignment keeps a defender on the ball. */
export function defensePressure(e: HoopsLive, p: Player, ball: Player) {
  readFake(e, p, ball);
  guarding(e, p, ball);
  onBallPressure(e, p, ball);
}

/**
 * In transition, the man who stops the ball: nobody while the ball's own defender is back in
 * front of it (`back`); otherwise, of the men back in front of it, whichever gets in front of it
 * first. He has it only until its own man gets back, then goes back to his own: nobody trades
 * men. The defense's call, on the floor as it is (one voice: "I've got ball").
 */
export function stopper(e: HoopsLive, team: string): Player | null {
  const s = e.st,
    h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null;
  if (!h || h.team === team) return null;
  const own = e.team(team).find((d) => manOf(e, d)?.slot === h.slot);
  if (own && back(e, own, h)) return null;
  const [rx, rz] = e.rim(h.team),
    [x, z] = frontOf(h, rx, rz);
  let best: Player | null = null,
    bt = Infinity;
  for (const d of e.team(team)) {
    if (d === own || d.cover >= 0 || !back(e, d, h)) continue;
    const t = B.timeTo(d, x, z);
    if (t < bt) [best, bt] = [d, t];
  }
  return best;
}
/** A step and a half in front of a man toward the rim (`PICK_IN`), the rim's step (`UNDER`)
 *  when he is nearer it. */
export function frontOf(m: { x: number; z: number }, rx: number, rz: number): [number, number] {
  const l = K.len(rx - m.x, rz - m.z),
    k = l > PICK_IN + UNDER ? PICK_IN / l : Math.max(0, (l - UNDER) / (l || 1));
  return [m.x + (rx - m.x) * k, m.z + (rz - m.z) * k];
}
/** How far in front of a man toward the rim a man getting back to him in transition gets (m). */
const PICK_IN = 1.2; // @scale: a step and a half

/** Whether a man at `x` is caught up the floor behind the ball at `bx` (`team` the offense): it
 *  is more than `BEHIND` past him toward their rim (`defend`, his getting back first; the
 *  passer's read of him the same, hoops-engine.ts laneOf). */
export function behind(e: HoopsLive, team: string, x: number, bx: number) {
  return courtOf(e, team, x, 0).x > courtOf(e, team, bx, 0).x + BEHIND;
}
export const BEHIND = 1.5; // @scale: a stride and a half

/** Whether he is back in front of his man (`back`) as he plays getting back: read on his beat
 *  (`due`), and at once on a man new to him or when he takes it up again after a tick off it;
 *  held between his beats, so a close race never has him flipping between getting back and his
 *  man tick to tick. The passer's read of him the same (hoops-engine.ts laneOf, `playAt`). */
export function backNow(e: HoopsLive, p: Player, m: Player) {
  const t = tick(e),
    held = p.backed;
  // (a new record each time: a what-if's copy of him shares the one he has)
  if (held.man === m.slot && held.at >= t - 1 && !due(e, p)) {
    if (held.at !== t) p.backed = { at: t, man: held.man, back: held.back };
    return held.back;
  }
  p.backed = { at: t, man: m.slot, back: back(e, p, m) };
  return p.backed.back;
}
/**
 * Where a man coming off a screen set for him away from the ball ends his cut (court spots), as
 * he reads the man on him there: the set's own spot; a curl tight round the screener down to the
 * rim (his man trailing him over the top); or a fade out behind the arc at the screener's angle
 * (his man cheating under it): each looked at from there as the defense closes (engine
 * lookFrom), the best of them, the screener's roll and pop spots from the screen (`rollPop`).
 * Once read, null: the spot is his to run to. Null with no screen for him.
 */
export function offScreenEnd(e: HoopsLive, p: Player, j: Job): H.CourtSpot | null {
  const s = e.st,
    sc = s.screens.find((x) => x.for === p.slot && x.kind !== 'ball' && x.until >= tick(e));
  if (!sc || j.read) return null;
  const scr = s.players[sc.by],
    k = scr.job,
    at = sc.aimed ? { x: sc.x, z: sc.z } : null,
    [sx, sz] = at ? [at.x, at.z] : k?.to ? world(e, p.team, k.to) : [scr.x, scr.z],
    lookAt = (sp: H.CourtSpot) => {
      const [x, z] = world(e, p.team, sp);
      return e.thinking(p, () => e.lookFrom(p, x, z, B.timeTo(p, x, z)));
    };
  j.read = true;
  let to = j.to!,
    best = lookAt(to);
  for (const sp of rollPop(courtOf(e, p.team, sx, sz))) {
    const v = lookAt(sp.at);
    if (v > best) [best, to] = [v, sp.at];
  }
  return to === j.to ? null : to;
}
/** Where a ball screener can go once his man is by (court spots): down his line to the rim, a
 *  third, two thirds and all the way to a step in front of it; or out behind the arc at his own
 *  angle from the rim and a little either side of it (never past the sideline). */
function rollPop(c: H.CourtSpot): { at: H.CourtSpot; roll: boolean }[] {
  const rimX = BASE - H.HOOP_X,
    front = rimX + 1,
    out: { at: H.CourtSpot; roll: boolean }[] = [];
  for (const k of [1 / 3, 2 / 3, 1])
    out.push({ at: { x: c.x + (front - c.x) * k, z: c.z * (1 - k) }, roll: true });
  const a = DM.atan2(c.z, c.x - rimX);
  for (const da of [-POP_TURN, 0, POP_TURN]) {
    const r = H.ARC + POP_BEHIND,
      z = K.clamp(r * DM.sin(a + da), -H.CORNER - POP_BEHIND, H.CORNER + POP_BEHIND),
      x = Math.max(POP_BEHIND, rimX + r * DM.cos(a + da));
    out.push({ at: { x, z }, roll: false });
  }
  return out;
}
/** A pop goes this far behind the arc, at his angle or this far round it either way (radians). */
const POP_BEHIND = 0.4,
  POP_TURN = 0.4;

/** Man to man: between his man and the rim, tight on the ball, sagging into help off it or
 *  denying one pass away, as the defense's help rule says; through screens as it calls them;
 *  stepping in front of a drive as the help; closing out on the catch. */
/** Steps along a drive's line the help weighs where to meet it (m). */
const MEET_STEP = 0.4;
/**
 * The man of theirs who helps on a drive, one rule for the defense playing it (`helpDefense`) and
 * the driver reading it (engine attackValue): of `men` (the men off the ball who can go), those
 * who get to the paint a step in front of the rim on the drive's line before the driver does,
 * and of them the one off the weak side, his own man farthest from the ball (help from the
 * strong side leaves a shooter one pass away). Nobody when none of them gets there first.
 */
export function helperOf(e: HoopsLive, h: Player, men: readonly Player[]): Player | null {
  if (
    e.st.teamDefense.team === e.other(h.team) &&
    e.st.teamDefense.possessionAt === e.st.poss.since
  )
    return selectHelp(e, h, men);
  const [rx, rz] = e.rim(h.team),
    l = K.len(rx - h.x, rz - h.z) || 1,
    x = rx - ((rx - h.x) / l) * UNDER,
    z = rz - ((rz - h.z) / l) * UNDER;
  let pick: Player | null = null,
    weak = -Infinity;
  for (const d of men) {
    if (d.team === h.team) continue;
    if (B.timeTo(d, x, z) > B.timeTo(h, x, z, false)) continue;
    const own = manOf(e, d),
      far = own ? K.len(own.x - h.x, own.z - h.z) : 0;
    if (far > weak) [pick, weak] = [d, far];
  }
  return pick;
}
/**
 * Where a man getting back gets in front of a drive he sees: the first spot on its line to the
 * rim that his legs get him to before the driver's get there (body.ts timeTo, each as he is going), a step in front of the rim
 * at the deepest.
 */
export function meetDrive(
  e: HoopsLive,
  p: Player,
  man: Player,
  rx: number,
  rz: number,
): [number, number] {
  const h = man,
    l = K.len(rx - h.x, rz - h.z) || 1,
    ux = (rx - h.x) / l,
    uz = (rz - h.z) / l,
    deep = Math.max(0, l - UNDER);
  for (let a = MEET_STEP; a < deep; a += MEET_STEP) {
    const x = h.x + ux * a,
      z = h.z + uz * a;
    if (B.timeTo(p, x, z) <= B.timeTo(h, x, z, false)) return [x, z];
  }
  return [h.x + ux * deep, h.z + uz * deep];
}
/** Whether a man off the ball `back` and `ball` metres off his man `m` denies him (`offBall`): in
 *  the lane, more toward the ball than off him, or up on the inbounder. */
function denies(e: HoopsLive, m: Player, back: number, ball: number) {
  return ball > back || (m === throwIn(e) && back < 1);
}
/** The way a man off the ball at (`x`, `z`) faces (`offBall`, every tick, and the passer's read of
 *  him, hoops-engine.ts laneOf): his man at (`mx`, `mz`) where he denies him, otherwise the ball
 *  at (`bx`, `bz`). */
export function offFace(
  e: HoopsLive,
  m: Player,
  back: number,
  ball: number,
  x: number,
  z: number,
  mx: number,
  mz: number,
  bx: number,
  bz: number,
) {
  return denies(e, m, back, ball) ? K.heading(mx - x, mz - z) : K.heading(bx - x, bz - z);
}
/** Whether a man off the ball is at his spot and it is staying put (`SETTLE`, m, and `QUIET`,
 *  m/s): a man already still keeps still while it stays within the wider of them. */
export function settled(
  p: { x: number; z: number; vx: number; vz: number },
  x: number,
  z: number,
  vx: number,
  vz: number,
) {
  const still = K.len(p.vx, p.vz) < QUIET;
  return K.len(vx, vz) < QUIET && K.len(x - p.x, z - p.z) < (still ? SETTLE_OUT : SETTLE);
}
/** How near his spot a man off the ball settles at it, and how far it can then drift before he
 *  moves again (m); and how slow it and he are going for that (m/s). */
const SETTLE = 0.2,
  SETTLE_OUT = 0.3;
export const QUIET = 0.5;
/** How far on (s) a spot's going is read from (`offMoving`). */
export const AHEAD = 0.1;
/** Where a spot off his man is played (`sagAt`, from his man at x, z): in the back court a
 *  defense that isn't pressing is back in its own half. */
function offPlace(
  e: HoopsLive,
  team: string,
  mx: number,
  mz: number,
  back: number,
  ball: number,
  inside = 0,
  b: { x: number; z: number } = e.ballSpot(),
): [number, number] {
  const [sx, sz] = sagFrom(e, team, mx, mz, back, ball, inside, b);
  return e.inFront(team, mx) ? [sx, sz] : (halfCourt(e, team, sx, sz, BASE - 1) ?? [sx, sz]);
}

/**
 * The spots off his man he weighs (`offSpot`): `back` metres from his man toward the rim (never
 * past a step in front of it, `UNDER`) and `ball` metres toward the ball, from up on him to deep in
 * the gap, from straight behind him to in the passing lane. The defense's scheme narrows them: a
 * pack line keeps every man inside it away from the ball and never denies, a man told to deny
 * plays the lane one pass away.
 */
export const SAG_BACK = [0.4, 1, 1.8, 2.8, 4],
  SAG_BALL = [0, 0.6, 1.2];
/** A pack line: how far from the rim it runs, and how near the ball it lets a man come out of
 *  it. */
const PACK_LINE = 5.2,
  PACK_BALL = 4;
function sagSpots(
  e: HoopsLive,
  m: Player,
  rule: 'pack' | 'standard' | 'deny',
  lane: boolean,
  // (the ball where the defense plays it from, engine ballSpot: now, or where a read has it)
  b: { x: number; z: number } = e.ballSpot(),
) {
  const out: [number, number][] = [];
  for (const back of SAG_BACK)
    for (const ball of SAG_BALL) {
      if (rule === 'pack' && ball >= 1.2 && back < 1) continue;
      if (rule === 'deny' && lane && (ball < 0.6 || back > 1)) continue;
      // (a pack line never takes a man more than a step off a shooter, his own rating: those
      // spots stay his however far out his man is, `offPick`)
      if (rule === 'pack' && !(back <= SAG_BACK[1] && shooter(m))) {
        const [x, z] = sagFrom(e, m.team, m.x, m.z, back, ball, 0, b),
          [rx, rz] = e.rim(m.team);
        if (K.len(x - rx, z - rz) > PACK_LINE && K.len(b.x - m.x, b.z - m.z) > PACK_BALL) continue;
      }
      out.push([back, ball]);
    }
  // (a man so far out that none of them is inside the pack line plays as deep off him as any)
  if (!out.length) for (const ball of SAG_BALL) out.push([SAG_BACK[SAG_BACK.length - 1], ball]);
  return out;
}
/** Where a spot off his man is on the floor (`sagSpots`). */
export function sagAt(
  e: HoopsLive,
  m: Player,
  back: number,
  ball: number,
  inside = 0,
): [number, number] {
  return sagFrom(e, m.team, m.x, m.z, back, ball, inside);
}
/** How far in front of him his raised hands reach (hands-up): on the inbounder, the most of him
 *  that comes toward the line he stands up on him at. */
export function upOut(p: Player) {
  const r = MOVES['hands-up'].reach![0];
  return (r.at[0] + r.radius) * (p.height / H.AVERAGE_HEIGHT);
}
/** `sagAt` off a man of `team` at (mx, mz). */
function sagFrom(
  e: HoopsLive,
  team: string,
  mx: number,
  mz: number,
  back: number,
  ball: number,
  // (on the man throwing it in: the spot kept in from the line by this much, so no part of the
  // man up on him comes through the boundary's plane; up on him is just inside it)
  inside = 0,
  // (the ball where the defense plays it from: where it is now, or where a read has it)
  b: { x: number; z: number } = e.ballSpot(),
): [number, number] {
  const [rx, rz] = e.rim(team),
    l = K.len(rx - mx, rz - mz) || 1,
    bl = K.len(b.x - mx, b.z - mz) || 1,
    k = Math.min(back, Math.max(0, l - UNDER)),
    f = Math.min(ball, bl);
  const x = mx + ((rx - mx) / l) * k + ((b.x - mx) / bl) * f,
    z = mz + ((rz - mz) / l) * k + ((b.z - mz) / bl) * f;
  if (inside <= 0) return [x, z];
  const xs = H.COURT.w / 2 - inside,
    zs = H.COURT.h / 2 - inside;
  return [K.clamp(x, -xs, xs), K.clamp(z, -zs, zs)];
}
/** What `offSpot` has him play off his man (`back`, `ball`) on the floor as it is: the spot he
 *  keeps (his own while the defense's scheme still has it, the middle one new) and the textbook
 *  spot he takes on his beat (`due`), null where he takes none then (nobody of his man's holding
 *  it, or nothing to choose from). The play and the passer's read of him (hoops-engine.ts laneOf,
 *  each of his beats through the throw) read the same: the read on the floor as it has it then,
 *  his man `m` and the man with it `h` where it has them, the ball where the defense plays it
 *  from (`ball`, engine ballSpot), the spot off him he has by then (`sag`). */
export function offPick(
  e: HoopsLive,
  p: Player,
  m: Player,
  rule: 'pack' | 'standard' | 'deny' = ruleOf(e, p, m, playing(e, p.team)),
  floor?: {
    h: Player | null;
    ball: { x: number; z: number };
    sag: { man: number; back: number; ball: number };
  },
): { kept: [number, number]; pick: [number, number] | null } {
  const s = e.st,
    b = s.ball,
    inb = throwIn(e),
    // (before a throw-in, the inbounder with it)
    h = floor ? floor.h : b.controller >= 0 ? s.players[b.controller] : inb,
    at = floor ? floor.ball : e.ballSpot(),
    // (the man with it the inbounder)
    fromInb = !!h && !!inb && h.slot === inb.slot,
    lane = !!h && h.team === m.team && h.slot !== m.slot && dist(h, m) < 7,
    // (on the inbounder, no part of him may come through the boundary's plane: a spot with his
    // reach over the line is no spot)
    within = (k: number, f: number) => {
      const out = upOut(p),
        [x, z] = sagFrom(e, m.team, m.x, m.z, k, f, out, at);
      return Math.abs(x) <= H.COURT.w / 2 - out + 1e-9 && Math.abs(z) <= H.COURT.h / 2 - out + 1e-9;
    },
    all = sagSpots(e, m, rule, lane, at),
    upOn = fromInb && h!.slot === m.slot,
    legal = upOn ? all.filter(([k, f]) => within(k, f)) : all,
    spots = legal.length ? legal : all.slice(-1);
  const sag = floor ? floor.sag : p.sag,
    kept: [number, number] =
      sag.man === m.slot && spots.some(([k, f]) => k === sag.back && f === sag.ball)
        ? [sag.back, sag.ball]
        : newSpot(spots, m);
  if (spots.length < 2 || !h || h.team !== m.team || (h.slot === m.slot && !fromInb))
    return { kept, pick: null };
  const last = SAG_BACK.length - 1,
    // two passes away: his man on the other side of the floor from the ball, and not near it
    // (within a stride either side of the line down the middle (`MIDDLE`), on neither side)
    side = (x: number, z: number) => {
      const c = courtOf(e, m.team, x, z).z;
      return Math.abs(c) < MIDDLE ? 0 : Math.sign(c);
    },
    help = !lane && side(m.x, m.z) * side(at.x, at.z) < 0,
    // as deep as his man's shot lets him, the help side's depth at most; one pass away a step
    // off him, in the lane. Off a shooter (`shooter`, his own rating) never more than that step,
    // help side too; off a man who isn't, as deep as the help side plays
    shot = shooter(m) ? 1 : last,
    // a throw-in it isn't pressing, outside the last minute (`H.lateGame`), the defense lets go
    // in: nobody up on the inbounder, nobody in a lane, every man in his place off his man
    routine = fromInb && !pressOn(e, p.team) && !H.lateGame(s.period, K.secondsOf(s.clock)),
    wantBack = upOn ? SAG_BACK[routine ? last : 0] : SAG_BACK[Math.min(help ? last : 1, shot)],
    wantBall = upOn || routine ? 0 : SAG_BALL[SAG_BALL.length - 1],
    // (letting it go in, the man on a man it may go to keeps out of the throw's lane: no spot
    // within his reach of the line from the inbounder to his man, `clearOf`)
    clear = routine && !upOn ? spots.filter(([k, f]) => clearOf(e, p, h, m, k, f)) : spots,
    [back, ball] = (clear.length ? clear : spots).reduce((x, y) =>
      Math.abs(y[0] - wantBack) + Math.abs(y[1] - wantBall) <
      Math.abs(x[0] - wantBack) + Math.abs(x[1] - wantBall)
        ? y
        : x,
    );
  return { kept, pick: [back, ball] };
}
/** The spot off a man new to him (`sagSpots`' `spots`, never empty): the middle one of them, and
 *  never deeper off him than his man's shot lets him (`shooter`, his own rating: a step off a
 *  shooter), as every spot he picks is (`offPick`). */
function newSpot(spots: [number, number][], m: Player): [number, number] {
  const near = shooter(m) ? spots.filter(([k]) => k <= SAG_BACK[1]) : spots,
    from = near.length ? near : spots;
  return from[Math.floor(from.length / 2)];
}
/** How a man off the ball plays his man by his defense's calls (`man`): face guarded, sagged
 *  off, or as the defense's help plays. */
function ruleOf(e: HoopsLive, p: Player, m: Player, def: H.HoopsDefense) {
  const calls = e.st.u.calls[p.team];
  return calls?.faceGuard?.includes(m.spot)
    ? 'deny'
    : calls?.sagOff?.includes(m.spot)
      ? 'pack'
      : (def.help ?? 'standard');
}
/**
 * A defender with a pass in the air, the ball nobody's, short of going for it (`jumpLane`) or
 * closing out on the catch (`closeOut`): what `defend` has him play then, read once for the
 * throw (hoops-engine.ts laneOf, the passer's read of him). His man off the ball (`man`,
 * `offSpot`: with nobody holding it he keeps the spot off him he has, its middle one new); in a
 * zone the man in his area played the same way (`zone`), or with nobody in it his area sunk
 * toward the ball. Null for a man the defense has on nobody. `flightSpot` puts it on the floor.
 * `had`: the spot off him he has by then (his beat through the windup, `offPick`), his own now
 * otherwise.
 */
export function flightPlan(
  e: HoopsLive,
  p: Player,
  had?: [number, number],
  // (his man once it is out of the hands, and whether his zone has him: the men the help left
  // crossed over then, `crossOver`; his own now otherwise)
  m = manOf(e, p),
  zoned = playing(e, p.team).kind === 'zone' && p.cover < 0,
) {
  const def = playing(e, p.team);
  if (!m) return zoned ? { m: null, back: 0, ball: 0, zoned, def } : null;
  // (the one he has until his beat, `offSpot`; the middle one off a man new to him)
  if (had) return { m, back: had[0], ball: had[1], zoned, def };
  if (p.sag.man === m.slot) return { m, back: p.sag.back, ball: p.sag.ball, zoned, def };
  const spots = sagSpots(e, m, zoned ? 'standard' : ruleOf(e, p, m, def), false),
    [back, ball] = newSpot(spots, m);
  return { m, back, ball, zoned, def };
}
/** Where a defender's `flightPlan` has him, his man at (`mx`, `mz`) and the ball at (`bx`,
 *  `bz`): the spot `man` or `zone` steers him to then. */
export function flightSpot(
  e: HoopsLive,
  p: Player,
  plan: NonNullable<ReturnType<typeof flightPlan>>,
  mx: number,
  mz: number,
  bx: number,
  bz: number,
): [number, number] {
  const b = { x: bx, z: bz };
  if (!plan.m) {
    const off = e.other(p.team);
    return world(e, off, zoneHome(plan.def, p, courtOf(e, off, bx, bz), ZONE_SINK.length >> 1));
  }
  return plan.zoned
    ? sagFrom(e, plan.m.team, mx, mz, plan.back, plan.ball, 0, b)
    : offPlace(e, plan.m.team, mx, mz, plan.back, plan.ball, 0, b);
}
/** The spot a close-out runs to, the catch at (`cx`, `cz`): his cushion off it toward the rim
 *  (`closeOut`; the passer's read of him, hoops-engine.ts laneOf). */
export function closeSpot(
  e: HoopsLive,
  p: Player,
  m: Player,
  cx: number,
  cz: number,
  gap = cushionOf(e, p, m),
) {
  const [rx, rz] = e.rim(m.team),
    l = K.len(rx - cx, rz - cz) || 1;
  return [cx + ((rx - cx) / l) * gap, cz + ((rz - cz) / l) * gap] as [number, number];
}
/** Whether a spot off his man (`sagAt`) keeps the man on him out of the throw's lane: farther
 *  than his reach (body and arm) from the line the ball takes from the inbounder `h` to `m`. */
export function clearOf(e: HoopsLive, p: Player, h: Player, m: Player, back: number, ball: number) {
  const [x, z] = sagAt(e, m, back, ball),
    dx = m.x - h.x,
    dz = m.z - h.z,
    l2 = dx * dx + dz * dz || 1,
    u = K.clamp(((x - h.x) * dx + (z - h.z) * dz) / l2, 0, 1);
  return K.len(x - h.x - dx * u, z - h.z - dz * u) > p.radius + p.arm;
}
/** The inbounder before a throw-in, with the ball in his hands at the line or on his way to it;
 *  null otherwise. */
function throwIn(e: HoopsLive) {
  const s = e.st;
  return s.phase === 'set' &&
    s.inbounder >= 0 &&
    (s.ball.state === 'dead' || s.ball.state === 'held') &&
    !s.ft &&
    !s.tip
    ? s.players[s.inbounder]
    : null;
}

/** The lines (m from the offense's baseline) a man defense that isn't pressing picks the ball up
 *  at, from its least pressure to its most. */
const PICK_UP = [BASE - 2, BASE + 1, BASE + 4, BASE + 7];
/** The line a man defense picks the ball up at (`PICK_UP`): by the pressure its call plays. */
export function pickUpLine(def: H.HoopsDefense) {
  return PICK_UP[Math.round(K.clamp(def.summary?.pressure ?? 0.5, 0, 1) * (PICK_UP.length - 1))];
}
/** A spot pulled back to `line` (metres from the offense's baseline) when it is past it, or null
 *  when it isn't. */
function halfCourt(e: HoopsLive, off: string, x: number, z: number, line: number) {
  const c = courtOf(e, off, x, z);
  return c.x > line ? e.court(off, line, c.z) : null;
}

/**
 * Where the man on the ball guards him from, and how it is going (the spot he chases, `man`): his
 * man where he is (or where a fake he bought said he was going, `readFake`), his cushion off him
 * toward the rim (`cushionOf`); against ice shaded to the screen's side, his body between his
 * man and it; coming up the floor, a defense that isn't pressing at the line its call picks him
 * up at (`PICK_UP`), giving ground as fast as the man comes at the rim (as he sees him: a man
 * waiting flat footed is gone by; once the man slows, so does he). In a zone, the man in his area
 * at the cushion, standing (`zone`). The play's spot, and the passer's read of the man on him
 * (engine laneOf).
 */
export function ballGuardSpot(
  e: HoopsLive,
  p: Player,
  m: Player,
  def = playing(e, p.team),
  zoned = def.kind === 'zone' && p.cover < 0,
  // (his man where he is, or where the passer's read has him as he lets the ball go, and the
  // tick that is: engine laneOf)
  mp: { x: number; z: number; vx: number; vz: number } = m,
  t = tick(e),
  // (the cushion he plays then: the passer's read has the one his beat in the windup gives him,
  // `cushionPick`)
  gap = cushionOf(e, p, m),
) {
  const s = e.st,
    [rx, rz] = e.rim(m.team);
  if (zoned) {
    const l = K.len(rx - mp.x, rz - mp.z) || 1;
    return { x: mp.x + ((rx - mp.x) / l) * gap, z: mp.z + ((rz - mp.z) / l) * gap, vx: 0, vz: 0 };
  }
  const at = p.lag && t < p.lag.until ? p.lag : mp,
    al = K.len(rx - at.x, rz - at.z) || 1,
    // (a drive he reads goes on as he sees it go while he reads it so, the picture taken afresh
    // each tick, `readFake`; once it stops coming, his picture is a spot: he goes to it and
    // stops there, a reaction ahead of where the drive was, until his reaction to the stop is up)
    held = at === p.lag && p.lag.at < t,
    vx = held ? 0 : at.vx,
    vz = held ? 0 : at.vz;
  let x = at.x + ((rx - at.x) / al) * gap,
    z = at.z + ((rz - at.z) / al) * gap;
  // ice: shade to the screen's side, so he can't use it: his body between his man and it
  const sc = s.screens.find((x2) => x2.for === m.slot && x2.kind === 'ball' && x2.set < 0);
  if (def.screens === 'ice' && sc) {
    const scr = s.players[sc.by],
      sl = K.len(scr.x - mp.x, scr.z - mp.z) || 1,
      w = p.radius + m.radius;
    x += ((scr.x - mp.x) / sl) * w;
    z += ((scr.z - mp.z) / sl) * w;
  }
  if (!e.inFront(m.team, mp.x)) {
    const ux = (rx - at.x) / al,
      uz = (rz - at.z) / al,
      come = Math.max(0, vx * ux + vz * uz),
      [wx, wz] = halfCourt(e, m.team, x, z, pickUpLine(def)) ?? [x, z];
    if (wx !== x || wz !== z) return { x: wx, z: wz, vx: ux * come, vz: uz * come };
  }
  return { x, z, vx, vz };
}
/** The tick each man last played a man from his guarding spot or closed out to it on the catch
 *  (`ballGuardSpot`, `closeOut`), and that man's slot, by his slot: the state's `guarding`. */
function guarding(e: HoopsLive, p: Player, m: Player) {
  const g = e.st.guarding;
  g[p.slot] = tick(e);
  g[16 + p.slot] = m.slot;
}
/** Whether he is the man on the ball playing it from his guarding spot as the play has him now
 *  (this tick or the last: `ballGuardSpot`), or closing out to it on the man's catch (`closeOut`,
 *  his spot off where the man caught it). */
export function guardsBall(e: HoopsLive, p: Player, m: Player) {
  const g = e.st.guarding;
  return tick(e) - g[p.slot] <= 1 && g[16 + p.slot] === m.slot;
}

/**
 * How far off his man he plays him with the ball, between him and the rim, by the book with
 * nothing pictured: an arm's length off him, a shooter or not, inside the arc; behind it an arm's
 * length off a shooter (`shooter`), well off a man who isn't (the deepest of `CUSHIONS`). Read
 * each time he takes the floor in (`due`). The shooter's forecast of a closeout reads the same
 * cushion.
 */
export function cushionOf(e: HoopsLive, p: Player, m: Player) {
  const { kept, pick } = cushionPick(p, m, e);
  if (!due(e, p)) {
    if (p.cushion.man !== m.slot) p.cushion = { at: -Infinity, man: m.slot, gap: kept };
    return kept;
  }
  p.cushion = { at: tick(e), man: m.slot, gap: pick };
  return pick;
}
/** The cushion `cushionOf` has him play off his man (m, centre to centre): the one he keeps (his
 *  own on this man, the middle one new) and the one he takes on his beat (`due`). The play and
 *  the passer's read of him through the throw (hoops-engine.ts laneOf) read the same. */
export function cushionPick(p: Player, m: Player, e: HoopsLive) {
  return {
    kept: p.cushion.man === m.slot ? p.cushion.gap : armOff(p, m, CUSHIONS[CUSHIONS.length >> 1]),
    pick: armOff(p, m, e.isThree(m) && !shooter(m) ? CUSHIONS[CUSHIONS.length - 1] : 0),
  };
}
/** Whether a man is a shooter to the defense: his open three (hoops-odds.ts openThreeChance, from
 *  his own rating) worth the trip, a point (`SHOOTER_POINTS`) or more. A coach's label from the
 *  man's own shot, never his place among his teammates. */
export function shooter(m: Player) {
  const k = `${m.id}:${m.skill.three}:${m.height}`;
  let v = SHOOTERS.get(k);
  if (v === undefined) SHOOTERS.set(k, (v = 3 * O.openThreeChance(m) >= SHOOTER_POINTS));
  return v;
}
const SHOOTER_POINTS = 1; // @rule: a man whose open three is worth the trip (a point) is a shooter
/** (each man's label, read once from his ratings) */
const SHOOTERS = new Map<string, boolean>();
/** How far a man plays off another, centre to centre: an arm's length (his hand gets to the
 *  man's body: their two bodies and his arm between them) and `cushion` more. */
export function armOff(d: Player, m: Player, cushion = 0) {
  return d.radius + m.radius + d.arm + cushion;
}
/** The cushions he plays, past an arm's length off him (any nearer is a hand on him, which the
 *  rules call a foul): up on him to well off him. */
export const CUSHIONS = [0, 0.3, 0.65, 1.05, 1.5];
/** How far either side of the line down the middle of the floor a man or the ball is in the
 *  middle, on neither side of it (`offPick`'s help side), in metres: a stride. */
export const MIDDLE = 1; // @scale: a stride

/** Whether the help plants for the charge at his spot on the drive's line: there set before
 *  the driver gets there, as the referee calls it (`legalGuard`, engine setWhenMet). */
export function plantFor(e: HoopsLive, p: Player, h: Player, x: number, z: number) {
  return e.legalGuard(p, h, x, z, e.setWhenMet(h, p, x, z)) ? ([x, z] as [number, number]) : null;
}

/** Whether he has a pass to his man coming: he reads the throw once he sees it (his reaction),
 *  and has it still once it is in the air (`sawThrow`); or the ball in the air once his reaction
 *  to the release is up. */
export function passComing(e: HoopsLive, p: Player, h: Player | null) {
  const s = e.st;
  if (s.ball.state === 'pass') return e.seesPass(p) || e.sawThrow(p);
  return !!h && h.team !== p.team && e.shows(p, h) === SIGNAL.pass;
}

/**
 * The motion a man shows, as a defender reads it: what has parted from its twin by what he sees
 * of it a reaction late (hoops-move.ts tellOf), through his eye's error on it, drawn once the
 * first time he sees the motion (engine readNoise). Until the two part it is his guess; the
 * longer he watches the surer he is. Nothing to read in a pass or in nothing.
 */
function reads(e: HoopsLive, p: Player, m: Player) {
  const signal = e.shows(p, m);
  if (signal !== p.heard) {
    p.heard = signal;
    p.noise = signal ? e.readNoise(p, m) : 0;
  }
  return signal !== 0 && signal !== SIGNAL.pass && m.tell + p.noise > 0;
}
/**
 * The motion his man shows him, as he reads it (`reads`), for as long as he reads it so: one way
 * of playing each read, whatever the man is really doing. A shot read as real he contests, timed
 * on the shot as he sees it (`contestShot`), a pump fake the same until he sees it for one. A
 * drive read as real he goes with, to where it would have his man by the time he could see
 * otherwise (a reaction at his man's speed: a jab sells him that far, a real drive he is with);
 * a stop read as real he stops his feet with his man. Read as a fake he holds where he is: a real
 * drive goes by him until he sees it for what it is, a reaction later.
 */
function readFake(e: HoopsLive, p: Player, m: Player) {
  const real = reads(e, p, m),
    signal = e.shows(p, m),
    t = tick(e);
  if (!signal || signal === SIGNAL.pass || signal === SIGNAL.shot) return;
  if (!real) {
    // (where he stopped to hold, for a reaction past when he sees it go)
    if (signal === SIGNAL.drive) {
      const held = p.lag && t < p.lag.until ? p.lag : p;
      p.lag = { at: t, until: t + B.reactionOf(p) / TICK, x: held.x, z: held.z, vx: 0, vz: 0 };
    }
    return;
  }
  // with it while he reads it so, and a reaction after: the spot a reaction ahead of a drive,
  // going as fast as he sees his man go, so he slides with it rather than braking to stop on a
  // spot the drive runs on from
  const drive = signal === SIGNAL.drive,
    lean = drive ? m.top * B.legsLeft(m) * B.reactionOf(p) : 0;
  p.lag = {
    at: t,
    until: t + B.reactionOf(p) / TICK,
    x: m.x + DM.cos(m.facing) * lean,
    z: m.z + DM.sin(m.facing) * lean,
    vx: drive ? m.vx : 0,
    vz: drive ? m.vz : 0,
  };
}

/** On the ball: a reach at the dribble (or a ball he holds) when he sees it coming into his hand
 *  by the time the reach gets there, if what a strip wins (the ball: his team's possession, and the one the
 *  offense loses) beats what a miss costs (he lunged, and the handler goes by a reach late). */
function onBallPressure(e: HoopsLive, p: Player, m: Player) {
  const s = e.st,
    t = tick(e);
  // (how near he has to be is his reach's own: the gap his hand is short of it, engine reachOdds)
  if (s.ball.controller !== m.slot) return;
  if (takeFoul(e, p, m)) return;
  // one swipe a touch: once he has reached at the ball this man has had since he got it, he
  // plays him with his feet until the ball is someone else's (`swiped`)
  if (p.swiped.on === m.slot && p.swiped.got === m.got) return;
  // (no hand-check: a hand on the man with the ball is a foul in college, never his defense)
  // the dribble where the bounce will have it, or a ball he holds where his hands carry it, and
  // how often his hand gets to it there (engine reachOdds, the same read the man with the ball
  // makes of it: engine holdOn)
  const r = e.reachOdds(p, m);
  if (!r) return;
  // the reach is weighed on his beat (`due`): until then he plays the ball as he is
  if (!due(e, p)) return;
  // (what a strip wins against what a miss costs: engine reachGoes)
  if (!e.reachGoes(p, m, r)) return;
  if (
    K.start(p, MOVES, 'steal-reach', t, {
      dir: 1,
      aim: e.reachAim(p, 'steal-reach', r.at, r.ahead),
    })
  ) {
    p.swiped = { on: m.slot, got: m.got };
    e.bookReach(p, m, r);
  }
}
/**
 * Beaten (his man has the better of him on the way to the rim), he takes the foul: his hand on
 * the ball and his arm on the man (`grab`, a play on the ball), when what the offense gets from it
 * (the foul as often as the referee calls it, what the rules give for it now, `fouledValue`; let go, the man slowed and playing on
 * again) is worth less to it than letting him go.
 */
function takeFoul(e: HoopsLive, p: Player, m: Player) {
  const ahead = MOVES['steal-reach'].markers!.contact as number,
    // where the ball will be when his hand gets there (on the dribble, where the bounce has it)
    at = e.dribbleAhead(m, ahead, m.vx, m.vz),
    [rx, rz] = e.rim(m.team);
  // beaten: no longer between him and the rim, as he reads the man
  if (K.len(rx - p.x, rz - p.z) < K.len(rx - m.x, rz - m.z)) return false;
  if (e.grabGap(p, m, at) > 0) return false;
  const gap = e.reachGap(p, 'steal-reach', at, ahead, m);
  if (!Number.isFinite(gap)) return false;
  // weighed on his beat (`due`), like any choice of his: until then he plays on
  if (!due(e, p)) return false;
  const keep = e.carryOn(),
    go = e.attackValue(m);
  if (go <= keep) return false;
  // his hand finds the ball as often as the man can't take it away in the time it takes (as
  // on a reach, onBallPressure); without it the grab is no play on the ball, and if it comes
  // in far past a foul it is flagrant: two shots and the ball
  const lag = B.reactionOf(p) + ahead * TICK,
    spread = e.bounceSpread(m, ahead, lag),
    onBall = O.reachAwayChance(p, 'take', gap, spread),
    hard = e.grabHit(p, m),
    call = e.holdSeen(m, p) ? 1 : 0,
    // (a foul on purpose: what the rules give them for it now, `fouledValue`)
    common = e.fouledValue(p, m),
    flagrant = e.pastFlagrant(hard) ? O.freeThrowChance(m) + e.freshValue(m.team) : common,
    held = call * (onBall * common + (1 - onBall) * flagrant) + (1 - call) * keep;
  if (held >= go) return false;
  e.grab(p, m, at);
  return true;
}

/** Each zone man's area as one of them (`by`) reads the ball: shifted toward it. */
function zoneHomes(e: HoopsLive, team: string, def: H.HoopsDefense, by: Player) {
  const ballC = zoneBall(e, e.other(team), by),
    homes = new Map<number, H.CourtSpot>();
  for (const d of e.team(team)) homes.set(d.slot, zoneHome(def, d, ballC, ZONE_SINK.length >> 1));
  return homes;
}
/** A zone man's area, sunk toward the ball (court terms): the scheme's spot for it, that share
 *  of the way to the ball (`ZONE_SINK`, by index). */
function zoneHome(def: H.HoopsDefense, d: Player, ballC: H.CourtSpot, i: number): H.CourtSpot {
  const h = def.zone![d.spot],
    f = ZONE_SINK[i];
  return { x: Math.max(1, h.x + (ballC.x - h.x) * f), z: h.z + (ballC.z - h.z) * f };
}
/** A zone's sink toward the ball or the man in his area, as shares of the way there: the
 *  middle one is the textbook spot (`textbook`). */
const ZONE_SINK = [0, 0.15, 0.3, 0.45];
/** Whether a pass is in the air. */
const passing = (e: HoopsLive) => e.st.ball.state === 'pass' && e.st.ball.landX !== undefined;
/** Where a zone plays the ball, in court terms: where a pass in the air is going, so the zone
 *  shifts to the catch while the ball flies rather than following it through the air. */
function zoneBall(e: HoopsLive, off: string, by: Player) {
  const b = e.st.ball,
    // a pass, once he has read it (a reaction after it leaves the passer's hands, his own):
    // where it is going
    read = passing(e) && e.seesPass(by);
  return read ? courtOf(e, off, ...e.landSeen(by)) : courtOf(e, off, b.x, b.z);
}
/** A zone defender's man: the ball when it is in his area; otherwise the threat his area is
 *  nearest of the ones still unclaimed, so every man in range has the area he stands in. */
function zoneMan(e: HoopsLive, d: Player) {
  return zoneMatch(e, d.team, d).get(d.slot) ?? null;
}
/** Farther than this from the rim (metres) a man is no threat a zone goes out to. */
const ZONE_REACH = 8.5;
/** What leaving a man in range with no area costs the matching: a run longer than any on the
 *  floor (squared metres). */
const LEFT_OPEN = 400;
/** This tick's matchups as each zone man reads them, worked out once per man and what-if: kept
 *  against the state they were read from, so a restored state never reads another's players. */
const zoneMemo = new WeakMap<
  HoopsLive,
  { st: object; tick: number; maps: Map<string, Map<number, Player>> }
>();
/** The zone's matchups as one of its men (`by`) reads them, from where the offense is: the area
 *  nearest the ball takes it; then each man in range goes
 *  to an area so that no area has a long run to its man (the least sum of squared runs). With
 *  more men than areas one is left (the zone's weak spot); with fewer, an area guards its spot. */
function zoneMatch(e: HoopsLive, team: string, by: Player) {
  let memo = zoneMemo.get(e);
  if (!memo || memo.st !== e.st || memo.tick !== e.st.tick) {
    memo = { st: e.st, tick: e.st.tick, maps: new Map() };
    zoneMemo.set(e, memo);
  }
  const mk = `${team}:${by.slot}:${e.trialNow()}`,
    had = memo.maps.get(mk);
  if (had) return had;
  const s = e.st,
    def = playing(e, team),
    homes = zoneHomes(e, team, def, by),
    off = e.other(team),
    b = s.ball,
    // a pass in the air belongs to the area it is going into, with the man catching it
    ballC = zoneBall(e, off, by),
    // (a pass in the air: the man it is going to as he reads it)
    h = passing(e) ? e.passReadFor(by) : b.controller >= 0 ? s.players[b.controller] : null,
    map = new Map<number, Player>();
  if (h && h.team === off) {
    let owner = -1,
      near = Infinity;
    for (const [slot, at] of homes) {
      const l = dist(at, ballC);
      if (l < near) {
        near = l;
        owner = slot;
      }
    }
    map.set(owner, h);
  }
  // the rest by the matching that leaves no area a long run: the least sum of squared runs
  const men = e
      .team(off)
      .filter((o) => !(h && o.slot === h.slot))
      .map((o) => ({ o, v: o, c: courtOf(e, off, o.x, o.z) }))
      // (in range of the zone where he sees him)
      .filter(({ v }) => K.len(e.rim(off)[0] - v.x, e.rim(off)[1] - v.z) <= ZONE_REACH),
    areas = [...homes].filter(([slot]) => !map.has(slot)),
    used = new Array<boolean>(areas.length).fill(false),
    pick = new Array<number>(men.length).fill(-1);
  let best = Infinity,
    bestPick: number[] = [];
  // a man may also go unguarded when there are more men than areas (the zone's weak spot)
  const search = (i: number, cost: number) => {
    if (cost >= best) return;
    if (i === men.length) {
      best = cost;
      bestPick = pick.slice();
      return;
    }
    const spare = areas.length - used.filter(Boolean).length < men.length - i;
    for (let j = 0; j < areas.length; j++) {
      if (used[j]) continue;
      const r = dist(areas[j][1], men[i].c);
      used[j] = true;
      pick[i] = j;
      search(i + 1, cost + r * r);
      used[j] = false;
    }
    if (spare) {
      pick[i] = -1;
      search(i + 1, cost + LEFT_OPEN);
    }
  };
  search(0, 0);
  bestPick.forEach((j, i) => {
    if (j >= 0) map.set(areas[j][0], s.players[men[i].o.slot]);
  });
  memo.maps.set(mk, map);
  return map;
}
