// How a basketball player's body moves on the floor (body.ts on hardwood): the AI, the controls
// and the engine all move players through these.
import * as B from './hoops-body';
import { BALL_R } from './hoops-ball';
import * as H from './hoops';
import type { Player } from './hoops-engine';
import * as K from './hoops-run';
import { TICK, type MoveDef } from './core';
import * as DM from '../det-math';

/** What a play there is no way to make is worth (a pass with no way to throw it, engine
 *  passValue; a drive with the dribble used, engine attackValue): below anything a trip can come
 *  to, every outcome on the value scale being a trip's points either way. */
export const NO_PLAY = -10;
/** The floor: metres, and the grip of dry hardwood. */
export const FLOOR: B.Field = { unit: 1, footing: 1 };
/**
 * Everyone on the floor this tick, the team with the ball and the tick: what each player steers
 * around and a handler keeps with his dribble by. Each game hands its own to every steer.
 */
export type Floor = {
  players: readonly Player[];
  attacking: string;
  now: number;
  /** The ball on its dribble, and the man dribbling it (his slot): everyone else keeps his legs
   *  off it as off a body (`around`). */
  dribble?: { x: number; z: number; vx: number; vz: number; by: number } | null;
  /** A loose ball down by men's feet: nobody going anywhere else walks through it (`around`). */
  loose?: { x: number; z: number; vx: number; vz: number } | null;
  /** The man with the ball once his team has had it in the front court (his slot), and the way
   *  his team attacks: the half line is a line he keeps his feet and the ball beside him in front
   *  of, the way every man keeps inside the sidelines (`lined`). */
  front?: { by: number; a: number } | null;
  /** A shot up or on the rim: a man of theirs coming to box him out (his `into`) is met body to
   *  body, never run round (`around`). */
  boards?: boolean;
  /** The man a pass in the air is thrown to who goes up for it (catch-high, his slot): what he
   *  takes up with him he drifts the whole of his hang, so toward a line he goes no faster than
   *  that and his plant stop him inside it (`lined`). */
  high?: number;
  /** Who takes in the floor this tick (engine deal, by slot): a man plans his run on his look and
   *  his legs run it until his next (`planned`). None: his legs go a tick at a time (`push`). */
  beat?: readonly boolean[];
};
/** A stick-root dribble loads the entry stride and pushes from the plant into its exit. */
export type DribbleFootwork = {
  instance: number;
  played: number;
  loadThrough: number;
  pushThrough: number;
  plant: number;
  accel: number;
  top: number;
  exit: [number, number];
  input: [number, number];
};
export function dribblePlantOf(p: Player, handler: number | undefined) {
  const cut = p.dribbleFootwork;
  return handler === p.slot &&
    p.dribble &&
    cut?.instance === p.instance &&
    Number.isFinite(cut.played) &&
    p.cursor < H.HOOPS_MOVES[p.move as H.HoopsMove].ticks
    ? cut
    : null;
}
/** A ball rolling or bouncing this low (m) is down where a man's feet meet it. */
export const AT_FEET = 0.5;
const CONTACT_MOVES = new Set(['box-out', 'post-up', 'post-front', 'set-screen', 'take-charge']);
/**
 * The bodies he keeps off of, those he can see (body.ts avoid: a screen set behind his
 * shoulder he runs into). The man he drives into with the
 * ball (`into`) and his move's partner in a box out, a post-up, a screen or a charge he takes
 * the contact with rather than stepping around; the man a defender means to stay in front of
 * (`into`: the man with the ball he guards, the drive he steps in front of, a man posting him)
 * he holds his ground on, never closing on him faster than he can stop but not stepping aside.
 * Anyone else's mind to meet him (a screen) is his to see and get around; a man boxing him out
 * he meets body to body. Written into `AROUND`; how many of them there are.
 */
/** Set while a defender gets back in front of his man (hoops-ai.ts getBack): he runs round his
 *  own man like any other body on his way, never stalled behind him (`around`). */
export const ROUND_OWN = { on: false };
function around(f: Floor, p: Player, forBall = false) {
  const mine = CONTACT_MOVES.has(p.move) && p.partner >= 0,
    // (a defender's own man, the one he guards or is covering for: never a body to step round,
    // but on his way back in front of him, `ROUND_OWN`)
    own = p.team !== f.attacking && !ROUND_OWN.on ? (p.cover >= 0 ? p.cover : p.mark) : -1,
    brake = Math.min(p.plant * B.legsLeft(p), (FLOOR.footing * B.G) / FLOOR.unit);
  let n = 0;
  for (const o of f.players) {
    if (o === p || o.slot === p.slot) continue;
    // a box out is body to body, never a run into a man: the boxer backing into the man he
    // boxes, the man he boxes against his back, and a man meeting one coming to box him out on
    // a shot (`rebound`, `into`) each hold their ground on the other (no closing faster than
    // he can stop at the brace, body.ts avoid) and never step round him: the way round is
    // through him, a rated fight for the spot, not a collision
    const boxing =
      (p.move === 'box-out' && o.slot === p.partner) ||
      (o.move === 'box-out' && o.partner === p.slot) ||
      (!!f.boards && o.team !== p.team && (o.into === p.slot || p.into === o.slot));
    if (!boxing && mine && o.slot === p.partner) continue;
    // the man he drives into with the ball he goes through; the man a defender guards he holds
    // his ground on
    // the man a defender guards, on the ball or off it, he holds his ground on: he plays off him
    // where his defense has him, closing on him no faster than he can stop, never bending his
    // run round him (every read of his legs has him on his run: engine laneOf)
    const into = boxing || o.slot === p.into || o.slot === own;
    if (!boxing && into && p.team === f.attacking) continue;
    // a man coming at him he stops for, and never backs off from (backing off is where he
    // chooses to go, not his legs giving way): of the other man's approach he gives way to only
    // as much as still leaves him room to stop where he is (body.ts avoid)
    const dx = o.x - p.x,
      dz = o.z - p.z,
      d = K.len(dx, dz) || 1,
      ux = dx / d,
      uz = dz / d,
      at = Math.max(0, -(o.vx * ux + o.vz * uz)),
      room = Math.max(0, d - p.radius - o.radius - B.BRACE / FLOOR.unit),
      most = B.brakeSpeed(brake, room),
      over = Math.max(0, at - most);
    seen(n++, o.x, o.z, o.vx + ux * over, o.vz + uz * over, o.radius, into, boxing, o.slot);
  }
  // nobody means to run into another man's dribble: it is in the way like his body is
  const d = f.dribble;
  if (d && d.by !== p.slot) seen(n++, d.x, d.z, d.vx, d.vz, BALL_RADIUS, false, false);
  // nor walks through a loose ball at his feet on his way somewhere else: it is in his way like
  // a body until he goes for it (`forBall`); a person's man goes where his person sends him
  const l = f.loose;
  if (l && !forBall && !p.controlled) seen(n++, l.x, l.z, l.vx, l.vz, BALL_RADIUS, false, false);
  return n;
}
/** The bodies a man keeps off of (`around`), the first of them written into these, the same
 *  records every steer: no list a man a tick. */
const AROUND: B.Obstacle[] = [];
/** The bodies a man keeps off of as the play has them now (`around`), copied into `into`, for
 *  the reads of his run (body.ts `DODGE`): how many. */
export function aroundInto(f: Floor, p: Player, into: B.Obstacle[]) {
  const n = around(f, p);
  for (let i = 0; i < n; i++) {
    const a = AROUND[i],
      o = (into[i] ??= { x: 0, z: 0, vx: 0, vz: 0, radius: 0, hold: false, felt: false });
    o.x = a.x;
    o.z = a.z;
    o.vx = a.vx;
    o.vz = a.vz;
    o.radius = a.radius;
    o.hold = a.hold;
    o.felt = a.felt;
    o.slot = a.slot;
  }
  return n;
}
function seen(
  i: number,
  x: number,
  z: number,
  vx: number,
  vz: number,
  radius: number,
  hold: boolean,
  felt: boolean,
  slot = -1,
) {
  const o = (AROUND[i] ??= { x: 0, z: 0, vx: 0, vz: 0, radius: 0, hold: false, felt: false });
  o.slot = slot;
  o.x = x;
  o.z = z;
  o.vx = vx;
  o.vz = vz;
  o.radius = radius;
  o.hold = hold;
  o.felt = felt;
}
/**
 * A player goes to a point and arrives stopped there, facing `face` when one is given. A man
 * going far the other way from where he wants to face turns and runs first, then squares up: a
 * slide or a backpedal is slower than a run. He steers around the bodies in his way.
 */
export function steer(
  f: Floor,
  p: Player,
  x: number,
  z: number,
  want: number,
  face: number | null = null,
  forBall = false,
) {
  const cut = dribblePlantOf(p, f.dribble?.by);
  if (cut) return plantStride(f, p, cut, 0, 0);
  if (planned(f, p, 0, x, z, 0, 0, want, face, forBall)) {
    const r = p.run!;
    p.toward = [r.x, r.z, r.want];
    return;
  }
  const [wx, wz] = B.aimTo(p, x, z, want, FLOOR);
  push(f, p, wx, wz, runOrFace(p, face, wx, wz), forBall, true);
  p.toward = [x, z, want];
}
/** The inbounder on his way to the ball and out over the line to throw it in: around the bodies
 *  in his way as every man goes (`steer`), the line no wall to him. */
export function walkOut(
  f: Floor,
  p: Player,
  x: number,
  z: number,
  want: number,
  face: number | null = null,
) {
  // (out over the line is where he means to go: his lines don't hold his run in, `planned`)
  if (planned(f, p, 0, x, z, 0, 0, want, face, false, false)) {
    const r = p.run!;
    p.toward = [r.x, r.z, r.want];
    return;
  }
  const [wx, wz] = B.aimTo(p, x, z, want, FLOOR);
  B.avoid(p, wx, wz, AROUND, FLOOR, around(f, p));
  const ax = B.AVOIDED[0],
    az = B.AVOIDED[1];
  B.stride(p, ax, az, runOrFace(p, face, ax, az), FLOOR);
  p.toward = [x, z, want];
}
/** A player goes to a moving point and arrives moving with it. */
export function chase(
  f: Floor,
  p: Player,
  x: number,
  z: number,
  vx: number,
  vz: number,
  want: number,
  face: number | null = null,
) {
  if (planned(f, p, 1, x, z, vx, vz, want, face)) return;
  const [wx, wz] = B.aimWith(p, x, z, vx, vz, want, FLOOR);
  push(f, p, wx, wz, runOrFace(p, face, wx, wz), false, true);
}
/**
 * His legs on the run he planned when he last took in the floor (body.ts `Run`): on his look (his
 * beat, `Floor.beat`) he plans his run to where he means to go, as every read of a run has it
 * (body.ts `stopPlan`, round the bodies in his way where he sees them going then; onto a spot on
 * the move in its own frame, `withPlan`), and every tick until his next look his legs run that
 * plan (`onRun`), never aimed again between: what he sees in between he takes in on his next
 * look. Off it (bodies moved him, a move of his own carried him, he wasn't on it last tick) he
 * plans again from where he is. `kind` 0: to the spot (`x`, `z`), stopped there, no faster than
 * `want`; 1: onto a spot there going (`vx`, `vz`). A run that has him at a line faster
 * than he stops inside it goes a tick at a time (`lined`) unless `lines` is false (the inbounder
 * out over it). False when his legs go a tick at a time instead (`push`): on a floor with no
 * looks dealt (`Floor.beat`), a man the stick steers, off the floor, in a dribble cut, or at a line.
 */
function planned(
  f: Floor,
  p: Player,
  kind: number,
  x: number,
  z: number,
  vx: number,
  vz: number,
  want: number,
  face: number | null,
  forBall = false,
  lines = true,
  keep = false,
) {
  if (!f.beat || p.controlled || p.y > B.OFF_FLOOR || p.up || (p.pushOff && p.cutTo)) {
    p.run = null;
    return false;
  }
  const now = f.now,
    was0 = p.run ?? null,
    on = was0 && was0.last === now - 1 ? B.runSince(p) : -1;
  let again = !was0 || on < 0 || (!keep && !!f.beat[p.slot]),
    run = again ? fresh(f, p, kind, x, z, vx, vz, want, forBall) : was0!,
    el = (again ? 0 : on) + TICK;
  // (on the ball, the spot he goes with going otherwise than he planned it going: his man's going
  // is the rated matchup's, so he plans again with it, as the matchup is rolled again on his
  // man's hard cut, engine stayInFront; a body about to meet him that he planned round
  // otherwise, or none he saw coming: he sees it and plans again, as a man meeting a body does,
  // `meets`)
  if (!again && (onBallDrift(p, run, vx, vz) || meets(f, p, run, on))) {
    again = true;
    run = fresh(f, p, kind, x, z, vx, vz, want, forBall);
    el = TICK;
  }
  // (where it has him a tick on)
  const at = B.plannedAt(run, el);
  const ax = at[0],
    az = at[1],
    avx = at[2],
    avz = at[3],
    // (the body his run holds its bend round then and the side, as the plan has it: carried
    // tick to tick as his legs run it, so his next look plans on from it, body.ts RUN_BEND, as
    // the read of his legs carries it from leg to leg, engine laneNow bodyOn)
    bendSlot = B.RUN_BEND[0],
    bendSide = B.RUN_BEND[1];
  // (a run that has him at a line faster than he stops inside it: his legs a tick at a time,
  // `lined`, and a new plan from where they leave him)
  if (lines && atLine(f, p, ax, az, avx, avz)) {
    p.run = null;
    return false;
  }
  if (again) p.run = run;
  run.pel = again ? 0 : run.el;
  run.px = p.x;
  run.pz = p.z;
  run.pvx = p.vx;
  run.pvz = p.vz;
  p.bendSlot = bendSlot;
  p.bendSide = bendSide;
  onRun(p, ax, az, avx, avz, face);
  run.el = el;
  run.ex = p.x;
  run.ez = p.z;
  run.evx = p.vx;
  run.evz = p.vz;
  run.last = now;
  return true;
}

/** Follow the run a teammate led with a pass. Contact and the court lines still take priority. */
export function holdRun(f: Floor, p: Player) {
  const run = p.run;
  return (
    !!run &&
    planned(f, p, run.kind, run.x, run.z, run.vx, run.vz, run.want, null, false, true, true)
  );
}
/** A run planned afresh from where he is (`planned`): to the spot, or onto the spot on the
 *  move, round the bodies he sees going as they go now (body.ts stopPlan, withPlan). */
function fresh(
  f: Floor,
  p: Player,
  kind: number,
  x: number,
  z: number,
  vx: number,
  vz: number,
  want: number,
  forBall: boolean,
): B.Run {
  // (no more than his top: his top, as every read of a run asks it, body.ts rateOf)
  const cap = want >= p.top ? Infinity : want,
    plan = B.newStopPlan(),
    // (getting back in front of his own man: round him like any other body, `ROUND_OWN`)
    own = ROUND_OWN.on && p.team !== f.attacking ? (p.cover >= 0 ? p.cover : p.mark) : -1,
    was = [ROUND_OWN.on, B.DODGE.roundOwn, B.DODGE.forBall, B.DODGE.from] as const;
  ROUND_OWN.on = false;
  B.DODGE.roundOwn = own;
  B.DODGE.forBall = forBall && !!f.loose;
  B.DODGE.from = 0;
  try {
    if (kind === 0) B.stopPlan(p, x, z, B.airLeft(p), p.load ?? 1, 1, cap, 0, 0, plan);
    else B.withPlan(p, x, z, vx, vz, 1, plan, cap);
  } finally {
    [ROUND_OWN.on, B.DODGE.roundOwn, B.DODGE.forBall, B.DODGE.from] = was;
  }
  // (how each man goes as he plans it: the run plans round each going so, `meets`)
  const seen = new Float64Array(f.players.length * 3);
  let n = 0;
  for (const o of f.players) {
    if (o === p || o.slot === p.slot) continue;
    seen[n * 3] = o.slot;
    seen[n * 3 + 1] = o.vx;
    seen[n * 3 + 2] = o.vz;
    n++;
  }
  return {
    seen,
    n,
    plan,
    kind,
    x,
    z,
    vx,
    vz,
    want,
    t0: f.now,
    last: f.now - 1,
    el: 0,
    ex: p.x,
    ez: p.z,
    evx: p.vx,
    evz: p.vz,
    pel: 0,
    px: p.x,
    pz: p.z,
    pvx: p.vx,
    pvz: p.vz,
  };
}
/** Whether the run he is on, `on` s into it, brings him into a man's body over the next of it
 *  his steering looks ahead to (`MEET_AHEAD`, body.ts avoid's look ahead), that man going on as
 *  he goes now, closer than they are now: a meeting he sees coming and plans round afresh
 *  (`planned`), as his steering a tick at a time sees it. A run planned round a man going as he
 *  goes meets nobody: only a man gone otherwise since has him plan again. */
function meets(f: Floor, p: Player, run: B.Run, on: number) {
  // (the bodies his steering keeps off of as it has them now, `around`: never the man he means
  // to meet, the man he guards, holds his ground on or boxes, whom his run closes on by its plan)
  // (everybody going as he went: the run planned round each, nobody to look for)
  let unseen = 0;
  for (const o of f.players) if (o.slot !== p.slot && !foreseen(run, o)) unseen |= 1 << o.slot;
  if (!unseen) return false;
  const n = around(f, p);
  for (const k of MEET_AHEAD) {
    const t = k * TICK,
      at = B.plannedAt(run, on + t),
      x = at[0],
      z = at[1];
    for (let i = 0; i < n; i++) {
      const o = AROUND[i];
      if (o.hold || o.slot === undefined || o.slot < 0 || !(unseen & (1 << o.slot))) continue;
      const near = p.radius + o.radius,
        nx = o.x + o.vx * t - x,
        nz = o.z + o.vz * t - z;
      if (nx * nx + nz * nz >= near * near) continue;
      const gx = o.x - p.x,
        gz = o.z - p.z;
      if (nx * nx + nz * nz < gx * gx + gz * gz) return true;
    }
  }
  return false;
}
/** Whether the man in `slot` goes as he went when the run was planned (`Run.seen`, within
 *  `MEET_DRIFT`): one it planned round as he goes, never a meeting it did not see coming. */
function foreseen(run: B.Run, o: Player) {
  for (let i = 0; i < run.n; i++)
    if (run.seen[i * 3] === o.slot)
      return K.len(o.vx - run.seen[i * 3 + 1], o.vz - run.seen[i * 3 + 2]) < MEET_DRIFT;
  return false;
}
/** How much a man's going changes before a run planned round him has not seen him as he goes
 *  (m/s): as quiet as a spot off the ball settles at (hoops-ai.ts QUIET). */
const MEET_DRIFT = 0.5;
/** Whether the man staying in front of the man with the ball (engine stayInFront, `front`) has
 *  the spot he goes with going otherwise than his run was planned on (`ON_BALL_DRIFT`): his
 *  man's going changed. */
function onBallDrift(p: Player, run: B.Run, vx: number, vz: number) {
  return !!p.front && run.kind === 1 && K.len(vx - run.vx, vz - run.vz) >= ON_BALL_DRIFT;
}
/** How much the going of the spot the man on the ball goes with changes before he plans his run
 *  with it again (m/s): as quiet as a spot off the ball settles at (hoops-ai.ts QUIET). */
const ON_BALL_DRIFT = 0.5;
/** The ticks ahead a run is looked along for a man in its way (`meets`): as far on as his
 *  steering looks (body.ts avoid, a second), closer together near. */
const MEET_AHEAD = [1, 3, 6, 10, 15, 22, 30, 40, 50, 60];
/** Whether a man at (x, z) going (vx, vz) is over a line he keeps inside (`keptIn`) or going at
 *  one faster than he stops short of it (`lined`). */
function atLine(f: Floor, p: Player, x: number, z: number, vx: number, vz: number) {
  const ball = f.dribble?.by === p.slot,
    half = f.front?.by === p.slot ? f.front.a : 0,
    gap = ball ? ballClear(p) : p.radius + LINE_GAP,
    ex = H.COURT.w / 2 - gap,
    ez = H.COURT.h / 2 - gap,
    hx = ballClear(p),
    eps = 1e-6;
  if (
    vx * Math.sign(x) > 0 &&
    vx * Math.sign(x) > B.stopSpeed(p, Math.max(0, ex - Math.abs(x)), FLOOR) + eps
  )
    return true;
  if (
    vz * Math.sign(z) > 0 &&
    vz * Math.sign(z) > B.stopSpeed(p, Math.max(0, ez - Math.abs(z)), FLOOR) + eps
  )
    return true;
  if (
    half &&
    -vx * half > 0 &&
    -vx * half > B.stopSpeed(p, Math.max(0, x * half - hx), FLOOR) + eps
  )
    return true;
  return false;
}
/**
 * His legs on a run worked out ahead of him (hoops-ai.ts goGet, the run every read of him has):
 * this tick they take him to (x, z) going (vx, vz), his hips turning as a stride turns them, to
 * `face` or the way he goes (`runOrFace`).
 */
export function onRun(
  p: Player,
  x: number,
  z: number,
  vx: number,
  vz: number,
  face: number | null = null,
) {
  p.toward = null;
  const was = K.len(p.vx, p.vz);
  B.stride(p, vx, vz, p.aim !== null ? p.facing : runOrFace(p, face, vx, vz), FLOOR);
  p.x = x;
  p.z = z;
  p.vx = vx;
  p.vz = vz;
  p.gain = Math.max(0, K.len(vx, vz) - was) / TICK;
  // (for the book: the run he asked for is the run he went, round nobody)
  p.steered = [vx, vz, vx, vz, Infinity, 0, -1, -1];
}
/** How far on a run asked as a pace and a way (`push`) is planned to (m): past where any look
 *  of his takes him before the next. */
const PUSH_FAR = 30;
/** Authored ticks after the plant before steering takes over the next step. */
const CUT_PUSH = 4;
export function startDribblePlant(p: Player, def: MoveDef, vx: number, vz: number) {
  const marker = def.markers?.plant,
    after = (cursor: number) => Math.ceil(cursor / p.rate) - 1,
    free = B.legsLeft(p) * (p.load ?? 1);
  p.dribbleFootwork = {
    instance: p.instance,
    played: 0,
    loadThrough: after(marker ?? def.ticks),
    pushThrough: after(marker === undefined ? def.ticks : marker + CUT_PUSH),
    plant: brakeOf(p),
    accel: Math.min(p.accel * free, B.G * FLOOR.footing) * TICK,
    top: p.top * free,
    exit: [vx, vz],
    input: [0, 0],
  };
}

/** The cut's analytically sampled x, z, vx and vz. Each phase carries current momentum toward
 *  its target speed, with the same summed braking used by a coast. */
const CUT_AT = new Float64Array(4);
function cutSegment(
  f: Floor,
  p: Player,
  cut: DribbleFootwork,
  wx: number,
  wz: number,
  steps: number,
  rate: number,
) {
  if (steps <= 0) return;
  const want = K.len(wx, wz);
  if (want > cut.top) {
    wx *= cut.top / want;
    wz *= cut.top / want;
  }
  const dx = CUT_AT[2] - wx,
    dz = CUT_AT[3] - wz,
    delta = K.len(dx, dz),
    [go, left] = coastBy(delta, rate, steps),
    distance = delta > 0 ? go / delta : 0,
    speed = delta > 0 ? left / delta : 0,
    x = CUT_AT[0] + wx * steps * TICK + dx * distance,
    z = CUT_AT[1] + wz * steps * TICK + dz * distance;
  CUT_AT[0] = x;
  CUT_AT[1] = z;
  CUT_AT[2] = wx + dx * speed;
  CUT_AT[3] = wz + dz * speed;
  keptIn(f, p, CUT_AT);
  if (CUT_AT[2] * (x - CUT_AT[0]) > 0) CUT_AT[2] = 0;
  if (CUT_AT[3] * (z - CUT_AT[1]) > 0) CUT_AT[3] = 0;
}
function cutTravel(f: Floor, p: Player, cut: DribbleFootwork, end: number, ix: number, iz: number) {
  CUT_AT[0] = p.x;
  CUT_AT[1] = p.z;
  CUT_AT[2] = p.vx;
  CUT_AT[3] = p.vz;
  cutSegment(f, p, cut, 0, 0, Math.min(end, cut.loadThrough) - cut.played, cut.plant);
  cutSegment(
    f,
    p,
    cut,
    cut.exit[0],
    cut.exit[1],
    Math.min(end, cut.pushThrough) - Math.max(cut.played, cut.loadThrough),
    cut.plant,
  );
  cutSegment(f, p, cut, ix, iz, end - Math.max(cut.played, cut.pushThrough), cut.accel);
  return CUT_AT;
}
function plantStride(f: Floor, p: Player, cut: DribbleFootwork, ix: number, iz: number) {
  const played = Math.round(p.cursor / p.rate),
    [x, z, vx, vz] = cutTravel(f, p, cut, played, ix, iz),
    face = played <= cut.pushThrough || K.len(ix, iz) < 0.05 ? p.origin[2] : null;
  p.run = null;
  p.into = -1;
  p.aim = face;
  p.dribbleFootwork = { ...cut, played, input: [ix, iz] };
  onRun(p, x, z, vx, vz, face);
}
/** A player's legs work toward a velocity, around the bodies in his way, and never faster at a
 *  line than he could stop short of it: nobody steps out of bounds who doesn't mean to. `tick`:
 *  this tick's push alone, never a planned run (`planned`). */
export function push(
  f: Floor,
  p: Player,
  wx: number,
  wz: number,
  face: number | null = null,
  forBall = false,
  tick = false,
) {
  const cut = dribblePlantOf(p, f.dribble?.by);
  if (cut) return plantStride(f, p, cut, wx, wz);
  // (a run asked of his legs the AI's way: planned on his look as every run is, `planned`; to a
  // stop where he stands, as every read of a man settled has him (engine laneNow, `still`), or on
  // that way at that pace)
  if (!tick && !p.controlled) {
    const w = K.len(wx, wz),
      far = w > 1e-6 ? PUSH_FAR / w : 0,
      [x, z] = w > 1e-6 ? [p.x + wx * far, p.z + wz * far] : [p.x, p.z];
    if (planned(f, p, 0, x, z, 0, 0, w > 1e-6 ? w : Infinity, face, forBall)) {
      p.toward = null;
      return;
    }
  }
  p.toward = null;
  // his move turns him its own way (run.ts advance): his legs don't turn him another
  if (p.aim !== null) face = p.facing;
  if (p.pushOff && p.cutTo) [wx, wz] = p.cutTo;
  B.avoid(p, wx, wz, AROUND, FLOOR, around(f, p, forBall));
  // (for the book: the run he asked for, what his steering left of it, the meeting it bent him
  // round (when, how near, with whom) and the man whose closing it cut hardest)
  p.steered = [
    wx,
    wz,
    B.AVOIDED[0],
    B.AVOIDED[1],
    B.AVOID_MEET[0],
    B.AVOID_MEET[0] === Infinity ? 0 : B.AVOID_MEET[1],
    B.AVOID_MEET[2],
    B.AVOID_MEET[3],
  ];
  // (the way round a body he still takes with the ball, his hips open to run when his stance
  // won't give him the speed it takes; the bounce comes up at his hand wherever he goes)
  if (p.dribble && p.aim === null) face = runOrFace(p, face, B.AVOIDED[0], B.AVOIDED[1]);
  lined(f, p, B.AVOIDED[0], B.AVOIDED[1]);
  B.stride(p, LINED[0], LINED[1], face, FLOOR);
}
/** The gap a defender a person steers keeps off the bodies of the men he plays up on, edge to
 *  edge, metres (`drive`): close enough to have a hand on the ball, not into him. */
const CUSHION = 0.3;
/** A run with every closing on a man of theirs near him cut to what stops him at the cushion
 *  off him (`CUSHION`), the man's own run away taken into it. */
function cushioned(f: Floor, p: Player, wx: number, wz: number): [number, number] {
  for (const o of f.players) {
    if (o.team === p.team) continue;
    const dx = o.x - p.x,
      dz = o.z - p.z,
      l = K.len(dx, dz);
    if (l < 1e-6 || l > 3) continue;
    const nx = dx / l,
      nz = dz / l,
      gap = Math.max(0, l - p.radius - o.radius - CUSHION),
      most = B.stopSpeed(p, gap, FLOOR) + Math.max(0, o.vx * nx + o.vz * nz),
      closing = wx * nx + wz * nz;
    if (closing > most) {
      wx -= (closing - most) * nx;
      wz -= (closing - most) * nz;
    }
  }
  return [wx, wz];
}
/** How square to a line a person's run has to be for him to go over it (cos of the angle off
 *  straight out, about 30 degrees): anything more along it keeps him in (`drive`). */
const HEAD_ON = 0.87;
/**
 * A person's stick on his man's legs: the run it asks for, straight at what it is pointed at. No
 * way round the bodies in his way: he runs into the man he runs at, and the contact, the referee
 * and the rules decide what that is. The lines hold him unless he runs straight out over one.
 * The man he runs at with the ball is the one he means to go through (`into`); his dribble
 * comes up at his hand wherever he goes.
 */
export function drive(f: Floor, p: Player, wx: number, wz: number, face: number | null = null) {
  const cut = dribblePlantOf(p, f.dribble?.by);
  if (cut) return plantStride(f, p, cut, wx, wz);
  p.toward = null;
  if (p.aim !== null) face = p.facing;
  if (p.pushOff && p.cutTo) [wx, wz] = p.cutTo;
  p.into = -1;
  const v = K.len(wx, wz);
  if (v > 0 && p.team === f.attacking) {
    // (the nearest man of theirs whose body the run passes through)
    let near = Infinity;
    for (const o of f.players) {
      if (o.team === p.team) continue;
      const dx = o.x - p.x,
        dz = o.z - p.z,
        along = (dx * wx + dz * wz) / v,
        off = Math.abs(dx * wz - dz * wx) / v;
      if (along > 0 && off < p.radius + o.radius && along < near) {
        near = along;
        p.into = o.slot;
      }
    }
  }
  // a defender playing up on a man stops at a guarding cushion off him (`CUSHION`): never
  // faster at him than he can stop short of it, whatever the man does (a run past him, or
  // round him, the stick still has)
  if (v > 0 && p.team !== f.attacking && !f.boards) [wx, wz] = cushioned(f, p, wx, wz);
  // the lines hold him as they hold every man (`lined`): run along one, or at it on a slant,
  // and he stays in, his feet stopped at the line however fast he came; only a run straight out
  // at one (`HEAD_ON`) takes him over it
  const headX = v > 0 && wx * Math.sign(p.x || wx) >= HEAD_ON * v,
    headZ = v > 0 && wz * Math.sign(p.z || wz) >= HEAD_ON * v;
  if (!headX && !headZ) {
    lined(f, p, wx, wz);
    wx = LINED[0];
    wz = LINED[1];
  }
  if (p.dribble && p.aim === null) face = runOrFace(p, face, wx, wz);
  B.stride(p, wx, wz, face, FLOOR);
  const gap = f.dribble?.by === p.slot ? ballClear(p) : p.radius + LINE_GAP,
    ex = H.COURT.w / 2 - gap,
    ez = H.COURT.h / 2 - gap;
  if (!headX && Math.abs(p.x) > ex && p.vx * p.x > 0) {
    p.x = Math.sign(p.x) * ex;
    p.vx = 0;
  }
  if (!headZ && Math.abs(p.z) > ez && p.vz * p.z > 0) {
    p.z = Math.sign(p.z) * ez;
    p.vz = 0;
  }
}
/** Where his legs have him `ticks` on. The cut's phases use the same closed form as play,
 * with ongoing steer after the move. Outside a cut, carry on with his run (body.ts `goneTo`). */
export function legsBy(f: Floor, p: Player, ticks: number) {
  const cut = dribblePlantOf(p, f.dribble?.by);
  if (cut)
    return cutTravel(f, p, cut, Math.round(p.cursor / p.rate) + ticks, cut.input[0], cut.input[1]);
  const at = B.goneTo(p, ticks * TICK);
  return keptIn(f, p, at);
}
/** A spot (`at`, changed in place) kept inside the lines a man keeps inside on this floor
 *  (`lined`): his feet, and the ball beside him in with them while he dribbles it; the half line
 *  for the man with it in the front court. */
export function keptIn(f: Floor, p: Player, at: Float64Array | [number, number]) {
  const ball = f.dribble?.by === p.slot,
    half = f.front?.by === p.slot ? f.front.a : 0,
    gap = ball ? ballClear(p) : p.radius + LINE_GAP,
    ex = H.COURT.w / 2 - gap,
    ez = H.COURT.h / 2 - gap,
    hx = ballClear(p);
  at[0] = K.clamp(at[0], -ex, ex);
  at[1] = K.clamp(at[1], -ez, ez);
  if (half && at[0] * half < hx) at[0] = half * hx;
  return at;
}
/** How far inside a line a man with the ball keeps the middle of his body: his feet and the ball
 *  beside him clear of it, as far in as a man stops at a line. */
export const ballClear = (p: Player) => p.radius + 2 * BALL_R + LINE_GAP;
/**
 * What the lines leave of a run (ax, az) a man asks his legs for where he is, going as he is
 * going: his feet reach as far out as his body, and he means to stop with them inside the lines;
 * toward each line no faster than he can stop inside it, at or past it only back in. A man
 * dribbling keeps the ball beside him in with his feet (`ballClear`); the man with the ball in
 * the front court (`Floor.front`, the way his team attacks) has the half line as one of his lines
 * too. Into `LINED`.
 */
export function lined(f: Floor, p: Player, ax: number, az: number) {
  const ball = f.dribble?.by === p.slot,
    half = f.front?.by === p.slot ? f.front.a : 0,
    gap = ball ? ballClear(p) : p.radius + LINE_GAP,
    ex = H.COURT.w / 2 - gap,
    ez = H.COURT.h / 2 - gap,
    hx = ballClear(p),
    { x, z, vx, vz } = p,
    // (a man going up for a high pass: his hang's drift as well as his plant; what he asks along
    // the line as well, his stop takes all of: body.ts lineSpeed)
    hang = f.high === p.slot ? highHang(p) : 0,
    mx = B.lineSpeed(p, Math.max(0, ex - Math.abs(x)), Math.abs(az), hang, FLOOR),
    mz = B.lineSpeed(p, Math.max(0, ez - Math.abs(z)), Math.abs(ax), hang, FLOOR),
    mh = half ? B.stopSpeed(p, Math.max(0, x * half - hx), FLOOR) : Infinity;
  if (ax * Math.sign(x || ax) > mx) ax = Math.sign(x || ax) * mx;
  if (az * Math.sign(z || az) > mz) az = Math.sign(z || az) * mz;
  if (-ax * half > mh) ax = -half * mh;
  // already going at a line faster than that: every bit of his plant goes into stopping, none
  // into picking up speed along it
  if (vx * Math.sign(x) > mx || -vx * half > mh) az = K.clamp(az, -Math.abs(vz), Math.abs(vz));
  if (vz * Math.sign(z) > mz) ax = K.clamp(ax, -Math.abs(vx), Math.abs(vx));
  LINED[0] = ax;
  LINED[1] = az;
  return LINED;
}
/** What a man's lines leave of a run (`lined`), written here. */
const LINED = new Float64Array(2);
/** Seconds a man is off the floor going up for a high pass (catch-high), at his own spring's
 *  hang (run.ts hangOf, as his move plays): nobody stops in the air, so what he carries up with
 *  him he drifts the whole of it. */
export function highHang(p: Player) {
  const def = H.HOOPS_MOVES['catch-high'] as MoveDef,
    m = def.markers!,
    hang = K.hangOf(p, H.GRAVITY);
  return (K.timeAt(def, m.land as number, hang) - K.timeAt(def, m.leave as number, hang)) * TICK;
}
/** How far inside the lines a man stops his feet. */
export const LINE_GAP = 0.1;
/**
 * Square to `face` while his stance gives him the speed he wants that way; when it can't (a man
 * going by him, a long way to go the other way) he opens his hips and runs, and squares up again
 * as he slows into his spot: a slide or a backpedal is slower than a run. The way a man asked to
 * face `face` going (`wx`, `wz`) turns his hips (`stride`'s goal), null to run: the play's every
 * steer, and the passer's read of a man's hips (hoops-engine.ts laneOf).
 */
export function runOrFace(p: Player, face: number | null, wx: number, wz: number) {
  if (face === null) return null;
  const want = K.len(wx, wz);
  return want < 0.5 ||
    want <= Math.max(B.capToward(p, K.wrap(K.heading(wx, wz) - face)), p.keepUp ?? 0)
    ? face
    : null;
}

/**
 * How far a coasting man (in a move that doesn't carry him, or committed to a reach) drifts in
 * `ticks`, at `v` m/s now, and how fast he is going then: his legs brake him as hard as his plant
 * does on this floor, as fresh and steady as he is (body.ts stride, asked for a standstill); once
 * his move has him off the floor (`leave` ticks in) he flies on at what he left it with. Given
 * (the braking's sum), nothing played a tick at a time.
 */
export function coastGo(p: Player, v: number, ticks: number, leave = Infinity): [number, number] {
  return coastBy(v, brakeOf(p), ticks, leave);
}
/** `coastGo` at a brake (m/s a tick): `v` less the brake each tick on the floor, never below a
 *  stop, summed in closed form; on at what is left once off the floor. */
function coastBy(v: number, brake: number, ticks: number, leave = Infinity): [number, number] {
  const floor = Math.max(0, Math.min(ticks, leave)),
    // (the ticks still moving: until the brake has taken all of it)
    m = brake > 0 ? Math.min(floor, Math.floor(v / brake)) : floor,
    left = Math.max(0, v - brake * floor),
    go = m * v - (brake * m * (m + 1)) / 2 + left * Math.max(0, ticks - floor);
  return [go * TICK, left];
}

/**
 * A move that carries him its own way (a step-back, a spin, a euro step, a fadeaway's drift): his
 * legs take him the way its path goes (`wx`, `wz`, m/s), from the way he was going, changing it
 * no faster than a planted foot can, as fresh and steady as he is (the brake `coastGo` reads);
 * off the floor he flies on at what he left it with.
 */
export function moveLegs(p: Player, wx: number, wz: number): [number, number] {
  if (p.y > 0.05 || K.upIn((H.HOOPS_MOVES as Record<string, MoveDef>)[p.move], p.cursor))
    return [p.vx, p.vz];
  return legsToward(p, p.vx, p.vz, wx, wz);
}
/** How much a planted foot changes his speed in a tick (m/s), as fresh and steady as he is. */
export const brakeOf = (p: Player) => Math.min(p.plant * B.legsLeft(p), B.G * FLOOR.footing) * TICK;
/** Ticks a move that waits on his stop (`MoveDef.stop`) waits there, coming in at `v` and braking
 *  for `before` ticks on the way to it: until one more tick of his legs stops him. */
export function stopWait(p: Player, v: number, before: number) {
  const b = brakeOf(p),
    left = Math.max(0, v - b * before);
  return left > b ? Math.ceil((left - b) / b) : 0;
}
const legsToward = (
  p: Player,
  vx: number,
  vz: number,
  wx: number,
  wz: number,
): [number, number] => {
  const brake = brakeOf(p),
    ax = wx - vx,
    az = wz - vz,
    a = K.len(ax, az),
    k = a > brake ? brake / a : 1;
  return [vx + ax * k, vz + az * k];
};
/**
 * Where a move started now carries him over its first `ticks`, given (nothing played a tick at a
 * time): the ground its own path covers from cursor `from` to `to`, laid out facing `face` on its
 * side, and what he carries into it beyond the path's own speed, braked out by his plant the way
 * his legs brake it (`coastGo`); off the floor from `leave` on he flies at what he left it with.
 * Returns how far he goes and his velocity then. A move with no path of its own is his coast to a
 * stop. `hold` (cursor, ticks) of those ticks are a move that waits on his stop held at it on the
 * floor, as the play holds it (run.ts advance).
 */
export function moveRun(
  p: Player,
  def: MoveDef,
  face: number,
  side: number,
  vx: number,
  vz: number,
  ticks: number,
  leave = def.markers?.leave ?? Infinity,
  from = 0,
  to = from + ticks,
  hold: [number, number] | null = null,
): [number, number, number, number] {
  if (ticks <= 0) return [0, 0, vx, vz];
  // (the move's cursor from `from` to `to` over those ticks: a jump plays at its own pace; held
  // at the stop for the ticks it waits there)
  const held = hold && hold[0] >= from && hold[0] < to ? Math.min(hold[1], ticks) : 0,
    step = ticks - held > 0 ? (to - from) / (ticks - held) : 1,
    upTo = held ? Math.floor((hold![0] - from) / step) : Infinity,
    at = (i: number) =>
      i <= upTo
        ? from + i * step
        : i <= upTo + held
          ? from + upTo * step
          : from + (i - held) * step,
    // (the ticks his feet are on the floor: the cursor up to his leaving it)
    base = Math.floor((leave - from) / step + 1e-9),
    floor = leave >= to ? ticks : K.clamp(held && base >= upTo ? base + held : base, 0, ticks);
  if (floor === 0) return [vx * ticks * TICK, vz * ticks * TICK, vx, vz];
  // the ground the path covers between two cursors, on the floor
  const way = (c0: number, c1: number) => {
      const [f0, r0] = K.travelAt(def, c0),
        [f1, r1] = K.travelAt(def, c1);
      return K.toWorld(0, 0, face, f1 - f0, (r1 - r0) * side);
    },
    [sx, sz] = way(at(0), at(1)),
    // (what he carries into it beyond the path's own speed, braked out by his plant)
    ex = vx - sx / TICK,
    ez = vz - sz / TICK,
    e = K.len(ex, ez),
    kx = e > 1e-9 ? ex / e : 0,
    kz = e > 1e-9 ? ez / e : 0,
    [extra, left] = coastBy(e, brakeOf(p), floor),
    [px, pz] = way(at(0), at(floor)),
    [lx, lz] = way(at(floor - 1), at(floor)),
    // (off the floor: on at what he left it with)
    ox = lx / TICK + kx * left,
    oz = lz / TICK + kz * left,
    air = (ticks - floor) * TICK;
  return [px + kx * extra + ox * air, pz + kz * extra + oz * air, ox, oz];
}

/** His shoulder: where his arm swings from, lifted with his jump. */
export function shoulder(p: Player): [number, number, number] {
  return [p.x, p.reach - p.arm + p.y, p.z];
}
/**
 * How far his hand is from a point: the gap between the ball's edge and his fingertips with his
 * arm at full stretch toward it from the shoulder (0 when he can get a hand on it). A taller,
 * longer man, or one in the air, has his hand nearer the ball.
 */
/** The points along a man's forearm from the ball (shares of the way back to his shoulder) a
 *  hand can find: what the referee sees as a hand on the arm with the ball. */
export const ARM_POINTS = [0.2, 0.4];
/** The ball's radius, in metres (hoops-ball.ts, the one ball). */
export const BALL_RADIUS = BALL_R;
export function handGap(p: Player, x: number, y: number, z: number, ball = BALL_RADIUS) {
  const [sx, sy, sz] = shoulder(p),
    dx = x - sx,
    dy = y - sy,
    dz = z - sz;
  return Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - p.arm - ball);
}
/**
 * How far a hand reaching from a shoulder at (sx, sy, sz) is from a ball another man has up
 * (fingertips to the ball's edge, 0 when it gets there), when that man's body is in the way: the
 * arm can't go through him, so a ball on his far side is reached for over his head. His body is
 * upright at (bx, bz), `radius` round, its top at `top`.
 */
export function aroundGap(
  sx: number,
  sy: number,
  sz: number,
  arm: number,
  x: number,
  y: number,
  z: number,
  bx: number,
  bz: number,
  top: number,
  radius: number,
  ball = BALL_RADIUS,
) {
  const dx = x - sx,
    dy = y - sy,
    dz = z - sz,
    straight = Math.sqrt(dx * dx + dy * dy + dz * dz),
    flat = dx * dx + dz * dz;
  let reach = straight;
  if (flat > 1e-9) {
    // where the straight reach passes nearest the middle of him, and how high it is there
    const u = K.clamp(((bx - sx) * dx + (bz - sz) * dz) / flat, 0, 1),
      cx = sx + dx * u,
      cz = sz + dz * u,
      cy = sy + dy * u;
    if (u > 0 && u < 1 && K.len(cx - bx, cz - bz) < radius && cy < top) {
      // up over his head and down to it
      const ax = cx - sx,
        ay = top - sy,
        az = cz - sz,
        ex = x - cx,
        ey = y - top,
        ez = z - cz;
      reach = Math.sqrt(ax * ax + ay * ay + az * az) + Math.sqrt(ex * ex + ey * ey + ez * ez);
    }
  }
  return Math.max(0, reach - arm - ball);
}
/** `aroundGap` for a defender's hand at a shooter's ball as they stand now. */
export function reachGap(d: Player, p: Player, x: number, y: number, z: number) {
  const [sx, sy, sz] = shoulder(d);
  return aroundGap(sx, sy, sz, d.arm, x, y, z, p.x, p.z, p.y + p.height, p.radius);
}
/**
 * Where a man contesting a shot runs to: in front of the shooter toward the rim, as far off him as
 * his contest still gets a hand to where the shot is let go (the reach of his `contest` move, the
 * ball out in front of the shooter's face, both at their size), so he doesn't land on him; never
 * into his body (the room bodies keep, body.ts avoid). He gets there and stops, hands up: no
 * contest flies by. The AI runs there and the shooter's rated read of the contest (engine
 * ratedWays) expects him there.
 */
export function contestSpot(
  d: Player,
  p: { x: number; z: number; radius: number; height?: number },
  rx: number,
  rz: number,
) {
  const out = K.len(rx - p.x, rz - p.z) || 1e-6,
    hand = H.HOOPS_MOVES.contest.reach![0],
    kd = d.height / H.AVERAGE_HEIGHT,
    kp = (p.height ?? H.AVERAGE_HEIGHT) / H.AVERAGE_HEIGHT,
    reach = H.ANCHORS['shot-release'].at[0] * kp + (hand.at[0] + hand.radius) * kd + BALL_RADIUS,
    ahead = Math.min(out, Math.max(d.radius + p.radius + B.ROOM, reach)),
    ux = (rx - p.x) / out,
    uz = (rz - p.z) / out;
  return [p.x + ux * ahead, p.z + uz * ahead] as [number, number];
}
/** How far from the ball a hand still crowds a man throwing it (metres). */
const CONTEST_GAP = 0.9;
/** How much a hand crowds a throw (`handGap`): all of it at the ball, nothing `CONTEST_GAP` off
 *  it. */
export const contestOf = (gap: number) => K.clamp(1 - gap / CONTEST_GAP, 0, 1);
/** A man's eyes, as a share of his height up from his feet. */
export const EYES = 0.936;
/**
 * How much a man up on a shooter crowds his release, whichever side of him he is on and whether or
 * not his hand hides any of the rim: a shooter with a body on him hurries it, as much as a hand
 * hiding `PRESS` of the rim with the man against him, easing off to nothing two of the man's arms
 * off (the gap between their bodies). Counted the way a hidden rim is (hoops-odds.ts contest).
 */
export const PRESS = 0.4;
export const pressOf = (gap: number, arm: number) =>
  PRESS * K.clamp(1 - Math.max(0, gap) / (2 * arm), 0, 1);
/**
 * How much of the rim a hand hides from a shooter's eyes (0 none, 1 all of it): the rim as wide
 * as it looks from his eyes, the hand (radius `r`, landing `miss` farther off his line than it is
 * now) as wide as it looks where it is along his look, and how much of the one the other covers. A
 * hand behind him, beside his head or past the rim hides nothing; a hand at his chest has no
 * fingers up to hide it with.
 */
export function sightCover(
  e: readonly [number, number, number],
  rim: readonly [number, number, number],
  h: readonly [number, number, number],
  r: number,
  miss = 0,
) {
  if (r <= 0) return 0;
  const lx = rim[0] - e[0],
    ly = rim[1] - e[1],
    lz = rim[2] - e[2],
    l = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1,
    vx = h[0] - e[0],
    vy = h[1] - e[1],
    vz = h[2] - e[2],
    along = (vx * lx + vy * ly + vz * lz) / l;
  if (along <= 0.05 || along >= l) return 0;
  const k = along / l,
    dx = vx - lx * k,
    dy = vy - ly * k,
    dz = vz - lz * k,
    // (angles from his look: the rim's half width, the hand's middle and its half width)
    rimA = RIM_HALF / l,
    off = (Math.sqrt(dx * dx + dy * dy + dz * dz) + miss) / along,
    handA = r / along,
    covered = Math.min(rimA, off + handA) - Math.max(-rimA, off - handA);
  return K.clamp(covered / (2 * rimA), 0, 1);
}
/** Half the rim's width (m). */
const RIM_HALF = 0.2286;

/**
 * What a man shows the others with his body (body.ts signal), read by them a reaction late: going
 * up to shoot, putting it on the floor, stopping. A fake shows the same thing without meaning it:
 * nothing in what he shows tells them which until the two part (`tellOf`), and a defender reads
 * that a reaction late through his eye's error (engine readNoise).
 */
export const SIGNAL = {
  shot: 1,
  drive: 2,
  pass: 3,
  stop: 4,
} as const;
/** The moves that show a motion without meaning it. */
const FAKES = new Set(['pump-fake', 'jab-step', 'hesitation', 'pass-fake']);
const SHOWS: Record<string, number> = {
  'pump-fake': SIGNAL.shot,
  'pass-fake': SIGNAL.pass,
  'jab-step': SIGNAL.drive,
  hesitation: SIGNAL.stop,
  jumper: SIGNAL.shot,
  three: SIGNAL.shot,
  'pull-up': SIGNAL.shot,
  fadeaway: SIGNAL.shot,
  hook: SIGNAL.shot,
  floater: SIGNAL.shot,
  layup: SIGNAL.shot,
  'reverse-layup': SIGNAL.shot,
  'finger-roll': SIGNAL.shot,
  'dunk-one-hand': SIGNAL.shot,
  'dunk-two-hand': SIGNAL.shot,
  // a throw shows where it is going (he faces his man), all but the no-look
  'chest-pass': SIGNAL.pass,
  'bounce-pass': SIGNAL.pass,
  'dribble-pass': SIGNAL.pass,
  'side-pass': SIGNAL.pass,
  'overhead-pass': SIGNAL.pass,
  'lob-pass': SIGNAL.pass,
  'outlet-pass': SIGNAL.pass,
  'entry-pass': SIGNAL.pass,
  'alley-oop-throw': SIGNAL.pass,
};
/** Whether a throw of this kind shows where it is going as it starts (`SHOWS`): every one but the
 *  no-look kinds. A defender reads it coming from its windup (hoops-ai.ts passComing). */
export const showsPass = (move: string) => SHOWS[move] === SIGNAL.pass;
/** On the dribble faster than this, he is going somewhere; once going, he is on his way until he
 *  is back under a walk. */
const DRIVE_SPEED = 3,
  WALK = 1.5;
/** What his move shows: a shot, a fake, or (on the dribble at speed) a drive. */
export function signalOf(p: Player, dribbling: boolean) {
  return (
    SHOWS[p.move] ??
    (dribbling && K.speedOf(p) > (p.signal === SIGNAL.drive ? WALK : DRIVE_SPEED)
      ? SIGNAL.drive
      : 0)
  );
}
/**
 * How far a motion `e` seconds in has parted from its twin (m): what there is to read, from his
 * own body playing both moves. The jumper and the pump fake bring the ball to the same set; from
 * the jumper's takeoff (at his trigger's pace) he rises on his spring where the fake stays down.
 * The jab and the drive go out the same step; from the jab's plant the drive goes on at his
 * legs' speed where the jab comes back. The hesitation and the stop stop the same; from the
 * hesitation's plant it goes again where the stop stays.
 */
export function parted(p: Player, signal: number, e: number, shot = p.move) {
  if (e <= 0) return 0;
  // (a shot no fake looks like, off the dribble or at the rim, shows itself whole at once)
  if (signal === SIGNAL.shot && SHOWS[shot] === SIGNAL.shot && !TWINNED.has(shot)) return TOLD;
  if (signal === SIGNAL.shot) {
    const def = H.HOOPS_MOVES.jumper as MoveDef,
      hang = K.hangOf(p, H.GRAVITY);
    return K.liftAt(
      def,
      K.cursorAt(def, e / TICK, hang, K.paceOf(p, 'jumper')),
      H.GRAVITY,
      hang * hang,
    );
  }
  const move = signal === SIGNAL.drive ? 'jab-step' : signal === SIGNAL.stop ? 'hesitation' : '';
  if (!move) return 0;
  return goneIn(p, e - plantOf(move));
}
/** The shots a pump fake looks like (it brings the ball to the set they go up from, a held
 *  ball's), and what a shot shows that none of them does (m: past any eye's error). */
const TWINNED = new Set(['pump-fake', 'jumper', 'three', 'fadeaway']),
  TOLD = 1;
/** Seconds into a motion until it has parted `sep` (m) from its twin (`parted`). */
export function partedAt(p: Player, signal: number, sep: number) {
  if (sep <= 0) return 0;
  let lo = 0,
    hi = 2;
  if (parted(p, signal, hi) < sep) return hi;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (parted(p, signal, m) < sep) lo = m;
    else hi = m;
  }
  return hi;
}
/** When a fake's step plants (s): from there it and the real thing part (the hesitation's plant;
 *  the jab's out and back, half way). */
const plantOf = (move: string) => {
  const def = H.HOOPS_MOVES[move as H.HoopsMove] as MoveDef;
  return ((def.markers?.plant as number | undefined) ?? def.ticks / 2) * TICK;
};
/** How far a man gets from a standstill in `t` seconds (m): his legs' speed-up on his ratings
 *  (body.ts farFromStill). */
const goneIn = (p: Player, t: number) => B.farFromStill(p, t);
/** What his body shows of the motion he is in (m): how far it has parted from its twin, the real
 *  thing one way (+) and a fake the other (−). */
export function tellOf(p: Player, tick: number) {
  const sep = parted(p, p.signal, (tick - p.shownAt) * TICK);
  return FAKES.has(p.move) ? -sep : sep;
}
/** Whether a move is a fake (the engine's to know; a defender reads it). */
export const isFake = (move: string) => FAKES.has(move);
/** The move a man is seen in: a pump fake is seen as the jumper it brings the ball up like
 *  (`parted`); the jab and the hesitation are seen as the steps they are, the drive or the stop
 *  they show only in where he goes. Which a motion is, only its tell says (`tellOf`). */
export const shownAs = (move: string) => (move === 'pump-fake' ? 'jumper' : move);
