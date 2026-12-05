import { TICK, TICK_HZ, type MoveDef } from './core';
import * as AI from './hoops-ai';
import * as B from './hoops-body';
import type { HoopsLive, Player, Screen, State } from './hoops-engine';
import { chase, push, ROUND_OWN, steer } from './hoops-move';
import * as K from './hoops-run';
import * as H from './hoops';

const MOVES = H.HOOPS_MOVES as Record<string, MoveDef>;
const ASSIGNMENT_INTERVAL = 8;
const COVERAGE_TIMEOUT = Math.round(TICK_HZ * 1.05);
const BASE = H.COURT.w / 2;
const SIDE = H.COURT.h / 2;

type Point = { x: number; z: number };
type Mode =
  | 'ball'
  | 'man'
  | 'zone'
  | 'back'
  | 'stop'
  | 'help'
  | 'rotate'
  | 'close'
  | 'press'
  | 'screen'
  | 'trap'
  | 'foul'
  | 'inbound';
type Coverage = NonNullable<H.HoopsDefense['screens']>;
type Phase = 'inbound' | 'transition' | 'half-court' | 'press';

export type DefenseIntent = {
  mode: Mode;
  mark: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  face: number | null;
  moving: boolean;
  motionAnchor: number;
  markX: number;
  markZ: number;
  ballX: number;
  ballZ: number;
  markShare: number;
  ballShare: number;
  xBand?: [number, number];
  sag?: [number, number];
  helpAt?: [number, number];
  planted?: [number, number];
  closeAt?: [number, number];
  through?: NonNullable<Player['through']>;
};

type ScreenCoverage = {
  screen: number;
  user: number;
  userGuard: number;
  screenerGuard: number;
  how: Coverage;
  until: number;
};

/** One team decision for the whole floor, stored alongside the possession for rewind and replay. */
export type DefensePlan = {
  team: string;
  possessionAt: number;
  phase: Phase;
  scheme: string;
  /** A zone or press uses reserved assignments instead of each defender’s base matchup. */
  areaCoverage: boolean;
  tick: number;
  assignedAt: number;
  revision: number;
  ball: number;
  onBall: number;
  helper: number;
  rotator: number;
  trap: number;
  safety: number;
  screen: ScreenCoverage | null;
  assignments: number[];
  intents: (DefenseIntent | null)[];
};

export function createDefensePlan(): DefensePlan {
  return {
    team: '',
    possessionAt: -1,
    phase: 'inbound',
    scheme: '',
    areaCoverage: false,
    tick: -1,
    assignedAt: -1,
    revision: 0,
    ball: -1,
    onBall: -1,
    helper: -1,
    rotator: -1,
    trap: -1,
    safety: -1,
    screen: null,
    assignments: [],
    intents: [],
  };
}

const dist = (p: Point, q: Point) => K.len(p.x - q.x, p.z - q.z);
const bearing = (p: Point, q: Point) => K.heading(q.x - p.x, q.z - p.z);
const point = (x: number, z: number): Point => ({ x, z });
const toward = (from: Point, to: Point, by: number): [number, number] => {
  const length = dist(from, to) || 1;
  return [from.x + ((to.x - from.x) * by) / length, from.z + ((to.z - from.z) * by) / length];
};

function currentPlan(s: State, p: Player, plan: DefensePlan) {
  return (
    plan.team === p.team &&
    plan.team !== s.possession &&
    plan.possessionAt === s.poss.since &&
    plan.tick >= s.tick - 1 &&
    (s.phase === 'live' || s.phase === 'set')
  );
}

/** A temporary matchup is visible to live steering, contact rules, and shot and pass reads. */
export function assignedDefender(
  e: HoopsLive,
  p: Player,
  plan: DefensePlan,
): Player | null | undefined {
  const s = e.st;
  if (!currentPlan(s, p, plan)) return undefined;
  const slot = p.cover >= 0 ? p.cover : plan.areaCoverage ? plan.assignments[p.slot] : p.mark;
  return slot === undefined ? undefined : (s.players[slot] ?? null);
}

export function defenseIntent(
  e: HoopsLive,
  p: Player,
  plan: DefensePlan,
): DefenseIntent | undefined {
  return currentPlan(e.st, p, plan) ? (plan.intents[p.slot] ?? undefined) : undefined;
}

/** Keep the same responsibility and shape when projecting a player or the ball forward. */
export function projectDefenseIntent(intent: DefenseIntent, mark?: Point, ball?: Point): Point {
  const x =
    intent.x +
    (mark ? (mark.x - intent.markX) * intent.markShare : 0) +
    (ball ? (ball.x - intent.ballX) * intent.ballShare : 0);
  const z =
    intent.z +
    (mark ? (mark.z - intent.markZ) * intent.markShare : 0) +
    (ball ? (ball.z - intent.ballZ) * intent.ballShare : 0);
  return { x: intent.xBand ? K.clamp(x, ...intent.xBand) : x, z };
}

/** The same responsibility also sets his hips while the forecast moves his target forward. */
export function projectDefenseFacing(
  intent: DefenseIntent,
  x: number,
  z: number,
  mark?: Point,
  ball?: Point,
  screenUser?: Point,
): number | null {
  if (intent.face === null) return null;
  const face =
    intent.mode === 'screen'
      ? (screenUser ?? ball)
      : intent.sag && intent.sag[1] > intent.sag[0]
        ? mark
        : ball;
  return face ? K.heading(face.x - x, face.z - z) : intent.face;
}

/** Resolve the coverage matrix once for the whole defense. Each threat has one owner. */
function allocate(
  defenders: readonly Player[],
  threats: readonly Player[],
  cost: (d: Player, o: Player) => number,
): [number, number][] {
  const byDefender = defenders.length <= threats.length;
  const rows = byDefender ? defenders : threats;
  const columns = byDefender ? threats : defenders;
  if (!rows.length) return [];
  const matrix = rows.map((r) => columns.map((c) => (byDefender ? cost(r, c) : cost(c, r))));
  const order: number[] = [];
  let best = Infinity;
  let choices: number[] = [];
  const search = (depth: number, taken: number, total: number) => {
    if (depth === rows.length) {
      if (total < best) {
        best = total;
        choices = order.slice();
      }
      return;
    }
    for (let j = 0; j < columns.length; j++) {
      if (taken & (1 << j)) continue;
      order[depth] = j;
      search(depth + 1, taken | (1 << j), total + matrix[depth][j]);
    }
  };
  search(0, 0, 0);
  return choices.map((j, i) =>
    byDefender ? [defenders[i].slot, threats[j].slot] : [defenders[j].slot, threats[i].slot],
  );
}

function ensureMatchups(e: HoopsLive, team: string, mine: Player[], theirs: Player[]) {
  if (new Set(mine.map((d) => d.mark)).size === mine.length && mine.every((d) => d.mark >= 0))
    return;
  const matchups = e.st.u.calls[team]?.matchups;
  for (const [d, o] of allocate(mine, theirs, (p, m) => {
    const home = matchups?.[p.spot] ?? p.spot;
    return (m.spot === home ? 0 : 16) + (m.slot === p.mark ? 0 : 4) + Math.abs(p.spot - m.spot);
  }))
    e.st.players[d].mark = o;
}

function area(e: HoopsLive, d: Player, def: H.HoopsDefense, off: string, ball: Point): Point {
  const origin = def.zone?.[d.spot] ?? { x: 5, z: 0 };
  const a = e.st.attack[off];
  const x = BASE - a * ball.x;
  const z = a * ball.z;
  const [wx, wz] = e.court(
    off,
    K.clamp(origin.x + (x - origin.x) * 0.22, 1.7, 9),
    K.clamp(origin.z + (z - origin.z) * 0.25, -SIDE + 0.6, SIDE - 0.6),
  );
  return point(wx, wz);
}

function zoneAssignments(
  e: HoopsLive,
  plan: DefensePlan,
  def: H.HoopsDefense,
  off: string,
  mine: Player[],
  theirs: Player[],
  ball: Point,
  h: Player | null,
) {
  const a = e.st.attack[off];
  const home = mine.map((d) => area(e, d, def, off, ball));
  const prior = plan.assignments;
  const cost = (d: Player, o: Player) => {
    const anchor = home[mine.indexOf(d)];
    const man = dist(anchor, o);
    const travel = dist(d, o);
    const change = prior[d.slot] === o.slot ? 0 : def.matchup ? 1.6 : 0.8;
    const urgency = o === h ? 2.3 : 0.9;
    const inPaint = e.inLane(off, o.x, o.z);
    const fit = inPaint ? d.skill.rimD : d.skill.contest;
    return urgency * man + (o === h ? 0.45 : 0.24) * travel + change - fit * 0.006;
  };
  const threats = theirs.filter((o) => o === h || BASE - a * o.x <= 10.5);
  const matches = allocate(mine, threats, cost);
  for (const d of mine) {
    if (d.slot !== plan.helper && d.slot !== plan.rotator) d.cover = -1;
    plan.assignments[d.slot] = -1;
  }
  for (const [d, o] of matches) plan.assignments[d] = o;
}

function nearestAt(mine: readonly Player[], at: Point, previous: number, against: Player) {
  let best: Player | null = null;
  let soonest = Infinity;
  for (const d of mine) {
    const late = B.timeTo(d, at.x, at.z) + (d.slot === previous ? 0 : 0.12);
    // A trailing player can contest a drive, but an already goal-side teammate has first call.
    const recover = K.len(d.x - against.x, d.z - against.z) > 5 ? 0.12 : 0;
    if (late + recover < soonest) {
      soonest = late + recover;
      best = d;
    }
  }
  return best;
}

function transitionStop(e: HoopsLive, mine: Player[], h: Player, guard: Player | undefined) {
  if (guard && AI.back(e, guard, h)) return guard;
  const [rx, rz] = e.rim(h.team);
  const [x, z] = AI.frontOf(h, rx, rz);
  return (
    nearestAt(
      mine.filter((d) => d !== guard && AI.back(e, d, h)),
      point(x, z),
      -1,
      h,
    ) ?? guard
  );
}

function carrying(e: HoopsLive): Player | null {
  const { ball, players, possession } = e.st;
  const slot = ball.controller >= 0 ? ball.controller : ball.holder;
  const p = players[slot];
  return p?.team === possession ? p : null;
}

function pruneScreens(e: HoopsLive) {
  const s = e.st;
  for (let i = s.screens.length - 1; i >= 0; i--) {
    const sc = s.screens[i];
    const j = s.players[sc.by]?.job;
    if (sc.until < s.tick || j?.act.do !== 'screen' || j.done) s.screens.splice(i, 1);
  }
}

function screenArriving(e: HoopsLive, sc: Screen, user: Player, scr: Player) {
  if (sc.set < 0 || !AI.screenReady(scr)) return false;
  const [rx, rz] = e.rim(user.team);
  const distance = dist(user, scr);
  const contact = user.radius + scr.radius + scr.arm;
  if (distance > contact + 1.1) return false;
  if (distance <= contact) return true;
  const speed = K.speedOf(user);
  if (speed < 0.8) return false;
  const approach = (scr.x - user.x) * user.vx + (scr.z - user.z) * user.vz;
  return approach > speed * Math.min(0.25, distance) && dist(user, point(rx, rz)) < 12;
}

function coverScreen(
  e: HoopsLive,
  plan: DefensePlan,
  mine: Player[],
  h: Player | null,
  def: H.HoopsDefense,
) {
  const s = e.st;
  const current = plan.screen;
  if (current) {
    if (
      current.until >= s.tick &&
      s.screens.some((sc) => sc.by === current.screen && sc.for === current.user) &&
      (current.how === 'over' ||
        current.how === 'under' ||
        current.how === 'switch' ||
        h?.slot === current.user)
    )
      return;
    plan.screen = null;
  }
  for (const sc of s.screens) {
    const scr = s.players[sc.by];
    const user = s.players[sc.for];
    if (!scr || !user || user.team !== s.possession || !screenArriving(e, sc, user, scr)) continue;
    const userGuard = mine.find((d) => plan.assignments[d.slot] === user.slot);
    const scrGuard = mine.find((d) => plan.assignments[d.slot] === scr.slot);
    if (!userGuard || !scrGuard || sc.playedBy.includes(userGuard.slot)) continue;
    let how: Coverage = def.kind === 'zone' ? 'over' : (def.screens ?? 'over');
    if (h !== user && how !== 'under' && how !== 'switch') how = 'over';
    // A switch is a single exchange of live assignments. Leave an existing help rotation in
    // place or play over the screen if a defender is occupied or under human control.
    if (
      how === 'switch' &&
      [userGuard, scrGuard].some(
        (d) =>
          d.controlled ||
          d.cover >= 0 ||
          !K.free(d, MOVES) ||
          d.slot === plan.helper ||
          d.slot === plan.trap ||
          d.slot === s.double?.by,
      )
    )
      how = 'over';
    plan.screen = {
      screen: scr.slot,
      user: user.slot,
      userGuard: userGuard.slot,
      screenerGuard: scrGuard.slot,
      how,
      until: s.tick + COVERAGE_TIMEOUT,
    };
    sc.played = how;
    sc.playedBy.push(userGuard.slot, scrGuard.slot);
    if (how === 'switch') {
      plan.assignments[userGuard.slot] = userGuard.mark = scr.slot;
      plan.assignments[scrGuard.slot] = scrGuard.mark = user.slot;
      userGuard.cover = scrGuard.cover = -1;
      if (plan.ball === user.slot) plan.onBall = scrGuard.slot;
    }
    break;
  }
}

/** Choose one eligible low helper. The first line values arriving in time, the second values
 * the coverage lost by leaving. Reads can call the same decision with their projected bodies. */
export function selectHelp(e: HoopsLive, h: Player, men: readonly Player[]): Player | null {
  const [rx, rz] = e.rim(h.team);
  const l = K.len(rx - h.x, rz - h.z) || 1;
  const [x, z] = toward(point(rx, rz), h, Math.min(H.UNDER, l));
  const arrival = B.timeTo(h, x, z, false);
  let best: Player | null = null;
  let most = -Infinity;
  for (const d of men) {
    if (d.team === h.team) continue;
    const ready = B.timeTo(d, x, z);
    if (ready > arrival) continue;
    // Rotation changes a player's secondary target, but its owner was evaluated before the drive.
    const base = e.st.teamDefense;
    const slot =
      base.team === d.team && base.possessionAt === e.st.poss.since
        ? (base.assignments[d.slot] ?? d.mark)
        : d.mark;
    const m = e.st.players[slot];
    const room = m ? dist(m, h) : 8;
    const takeAway = m && AI.shooter(m) ? 0.45 : 0;
    const worth = room - takeAway + Math.min(0.3, arrival - ready) + 0.004 * d.skill.rimD;
    if (worth > most) {
      best = d;
      most = worth;
    }
  }
  return best;
}

function rotateFrom(e: HoopsLive, plan: DefensePlan, mine: Player[], helper: Player, h: Player) {
  const priority = e.st.players[plan.assignments[helper.slot]];
  if (!priority || priority === h) return -1;
  const ns = mine.filter((d) => d !== helper && d.slot !== plan.onBall && !d.controlled);
  const strongSide = Math.sign(priority.z) === Math.sign(h.z);
  if (!strongSide && !AI.shooter(priority) && !e.inLane(h.team, priority.x, priority.z)) return -1;
  return nearestAt(ns, priority, plan.rotator, h)?.slot ?? -1;
}

function clearHelp(e: HoopsLive, plan: DefensePlan, mine: Player[]) {
  const s = e.st;
  if (s.helpAt >= 0) s.helping = {};
  s.helpAt = -1;
  if (plan.rotator >= 0) s.players[plan.rotator].cover = -1;
  if (plan.helper >= 0) {
    const d = s.players[plan.helper];
    d.cover = -1;
    d.helpAt = null;
    d.planted = null;
  }
  plan.helper = plan.rotator = -1;
  for (const d of mine) if (d.cover >= 0 && s.ball.state !== 'pass') d.cover = -1;
}

function coordinateHelp(
  e: HoopsLive,
  plan: DefensePlan,
  def: H.HoopsDefense,
  mine: Player[],
  h: Player | null,
) {
  const s = e.st;
  if (plan.phase === 'half-court' && (s.ball.state === 'pass' || (h && e.winding(h)))) return;
  if (!h || plan.phase !== 'half-court' || s.ball.controller !== h.slot) {
    clearHelp(e, plan, mine);
    return;
  }
  const guard = s.players[plan.onBall];
  const [rx, rz] = e.rim(h.team);
  const rim = point(rx, rz);
  const gun = def.help === 'pack' ? 8 : def.help === 'deny' ? 5.6 : 7.2;
  const going = ((rx - h.x) * h.vx + (rz - h.z) * h.vz) / (dist(h, rim) || 1) > 0.6;
  const lane = dist(h, rim) < gun && (going || s.drive >= 0 || e.inLane(h.team, h.x, h.z));
  const beaten = !guard || !AI.back(e, guard, h);
  if (!lane || !beaten) {
    clearHelp(e, plan, mine);
    return;
  }
  if (plan.helper < 0 || s.helping[plan.helper] === undefined) {
    const can = mine.filter((d) => d !== guard && K.free(d, MOVES));
    const playerHelper = can.find((d) => {
      if (!d.controlled || !AI.back(e, d, h)) return false;
      const m = s.players[plan.assignments[d.slot]];
      return !m || !AI.back(e, d, m);
    });
    const helper =
      playerHelper ??
      selectHelp(
        e,
        h,
        can.filter((d) => !d.controlled),
      );
    if (!helper) return;
    plan.helper = helper.slot;
    s.helping[helper.slot] = s.tick;
    s.helpAt = s.tick;
    AI.interrupt(e, h);
  }
  if (plan.rotator >= 0) return;
  const helper = s.players[plan.helper];
  const rotate = rotateFrom(e, plan, mine, helper, h);
  if (rotate < 0) return;
  plan.rotator = rotate;
  const next = s.players[rotate];
  next.cover = plan.assignments[helper.slot];
  // Both exits are reserved on the X-out. The helper can recover to the role the rotator left.
  helper.cover = plan.assignments[next.slot];
}

function trapping(
  e: HoopsLive,
  plan: DefensePlan,
  def: H.HoopsDefense,
  mine: Player[],
  h: Player | null,
  ball: Point,
) {
  const s = e.st;
  const called = s.double?.team === plan.team ? s.double : null;
  if (called && (called.on === undefined || called.on === h?.slot)) return called.by;
  if (called && called.on !== undefined) s.double = null;
  if (!h || plan.helper >= 0 || plan.phase === 'inbound') return -1;
  if (plan.screen?.how === 'trap' && plan.screen.user === h.slot) return plan.screen.screenerGuard;
  const trapBy = def.press?.traps.some(
    (sp) => dist(point(...e.court(h.team, sp.x, sp.z)), ball) < 2.25,
  );
  const nearLine = Math.abs(ball.z) > SIDE - 2;
  if (plan.phase !== 'press' || !(trapBy || nearLine || h.picked)) return -1;
  const eligible = mine.filter(
    (d) =>
      d.slot !== plan.onBall &&
      d.slot !== plan.safety &&
      !d.controlled &&
      dist(d, h) < (h.picked ? 5 : 3.6),
  );
  return nearestAt(eligible, ball, plan.trap, h)?.slot ?? -1;
}

function chooseSag(
  e: HoopsLive,
  d: Player,
  mark: Player,
  rule: NonNullable<H.HoopsDefense['help']>,
  due: boolean,
) {
  const { kept, pick } = AI.offPick(e, d, mark, rule);
  return (due ? pick : null) ?? kept;
}

function defenseTarget(
  e: HoopsLive,
  d: Player,
  plan: DefensePlan,
  def: H.HoopsDefense,
  press: H.HoopsDefense,
  off: string,
  rim: Point,
  h: Player | null,
  ball: Point,
  mark: Player | null,
  foulBy: number,
): DefenseIntent {
  const s = e.st;
  const { x: rx, z: rz } = rim;
  const g = s.players[plan.onBall];
  const common = {
    mark: mark?.slot ?? -1,
    motionAnchor: mark?.slot ?? -1,
    markX: mark?.x ?? 0,
    markZ: mark?.z ?? 0,
    ballX: ball.x,
    ballZ: ball.z,
  };
  const target = (
    mode: Mode,
    [x, z]: [number, number],
    face: number | null,
    markShare = 0,
    ballShare = 0,
    vx = 0,
    vz = 0,
  ): DefenseIntent => ({
    ...common,
    mode,
    x,
    z,
    vx,
    vz,
    face,
    markShare,
    ballShare,
    moving: !!(vx || vz),
  });

  // The helper's reserved matchup takes effect at release, after he finishes containing the drive.
  if (mark && d.slot !== plan.helper && AI.passComing(e, d, h) && e.passReadFor(d) === mark) {
    const closeAt =
      s.ball.state === 'pass' && s.ball.landX !== undefined
        ? e.landSeen(d)
        : ([mark.x, mark.z] as [number, number]);
    const { kept, pick } = AI.cushionPick(d, mark, e);
    const at = AI.closeSpot(e, d, mark, closeAt[0], closeAt[1], e.holdsBeat(d) ? pick : kept);
    return {
      ...target('close', at, dist(d, point(...at)) < 2 ? bearing(d, point(...closeAt)) : null, 1),
      closeAt,
    };
  }
  if (h && d.slot === foulBy) return target('foul', [h.x, h.z], bearing(d, h), 0, 1);
  if (h && d.slot === plan.helper) {
    const planted =
      d.planted && dist(h, rim) >= dist(point(...d.planted), rim) ? d.planted : undefined;
    const at = planted ?? (d.helpAt && !e.holdsBeat(d) ? d.helpAt : AI.meetDrive(e, d, h, rx, rz));
    const stop = planted ?? AI.plantFor(e, d, h, at[0], at[1]) ?? undefined;
    return { ...target('help', stop ?? at, bearing(d, h)), helpAt: at, planted: stop };
  }
  if (h && d.slot === plan.trap) {
    const angle = bearing(h, g && g !== d ? g : rim);
    const side = (g ? Math.sign(g.z - h.z) : Math.sign(h.z)) || 1;
    return target('trap', K.toWorld(h.x, h.z, angle, 0.28, -side * 0.9), bearing(d, h), 0, 1);
  }
  const coverage = plan.screen;
  if (coverage && coverage.how !== 'switch') {
    const scr = s.players[coverage.screen];
    const user = s.players[coverage.user];
    const how = coverage.how;
    const through = { how, screen: scr.slot, user: user.slot };
    const anchor = { through, motionAnchor: user.slot, markX: user.x, markZ: user.z };
    if (d.slot === coverage.userGuard && (how === 'under' || how === 'over')) {
      const at = how === 'under' ? toward(scr, rim, 0.95) : toward(user, rim, 0.4);
      return how === 'under'
        ? { ...target('screen', at, bearing(d, user)), through }
        : { ...target('screen', at, bearing(d, user), 1, 0, user.vx, user.vz), ...anchor };
    }
    if (d.slot === coverage.userGuard && how === 'ice')
      return {
        ...target(
          'screen',
          toward(user, scr, d.radius + user.radius),
          bearing(d, user),
          1,
          0,
          user.vx,
          user.vz,
        ),
        ...anchor,
      };
    if (d.slot === coverage.screenerGuard && how !== 'over' && how !== 'under') {
      const at =
        how === 'hedge'
          ? toward(user, scr, 1.05)
          : how === 'ice'
            ? toward(point(...toward(user, scr, -1.8)), rim, 1.2)
            : toward(rim, user, Math.min(3.2, Math.max(1, dist(user, rim) - 1)));
      return { ...target('screen', at, bearing(d, user), 0.65), ...anchor };
    }
  }
  if (h && d.slot === plan.onBall) {
    if (s.phase === 'set' && s.inbounder === h.slot) {
      const tight = plan.phase === 'press' || H.lateGame(s.period, K.secondsOf(s.clock));
      const out = AI.upOut(d);
      const back = tight ? 0.4 : 3.2;
      const [x, z] = AI.sagAt(e, h, back, 0, out);
      return { ...target('inbound', [x, z], bearing(d, h), 0, 1), sag: [back, 0] };
    }
    if (plan.phase === 'press' && press.press) {
      const trap = press.press.traps
        .map((sp) => point(...e.court(off, sp.x, sp.z)))
        .reduce((a, b) => (dist(a, h) <= dist(b, h) ? a : b));
      return target('press', toward(h, trap, -0.86), bearing(d, h), 0, 1, h.vx, h.vz);
    }
    if (plan.phase === 'transition' && mark !== h)
      return target('stop', AI.frontOf(h, rx, rz), bearing(d, h), 0, 1, h.vx, h.vz);
    const { kept, pick } = AI.cushionPick(d, h, e);
    const aim = AI.ballGuardSpot(
      e,
      d,
      h,
      def,
      def.kind === 'zone',
      h,
      s.tick,
      e.holdsBeat(d) ? pick : kept,
    );
    return target('ball', [aim.x, aim.z], bearing(d, h), 0, 1, aim.vx, aim.vz);
  }
  if (plan.phase === 'press') {
    if (d.slot === plan.safety || !mark)
      return target(
        'press',
        toward(rim, ball, Math.min(6.5, dist(ball, rim))),
        bearing(d, ball),
        0,
        0.25,
      );
    return target(
      'press',
      toward(mark, ball, Math.min(1.5, dist(mark, ball) * 0.28)),
      bearing(d, ball),
      0.72,
      0.28,
      mark.vx * 0.72,
      mark.vz * 0.72,
    );
  }
  if (def.kind === 'zone') {
    const home = area(e, d, def, off, ball);
    const up = (def.zone?.[d.spot]?.x ?? 5) >= 4;
    const [x0] = e.court(off, up ? 3.75 : 1.6, 0);
    const [x1] = e.court(off, up ? 9 : 5.25, 0);
    const xBand: [number, number] = [Math.min(x0, x1), Math.max(x0, x1)];
    const safe = ([x, z]: [number, number]): [number, number] => [K.clamp(x, ...xBand), z];
    const share = def.matchup ? 0.62 : 0.37;
    if (!mark)
      return { ...target('zone', safe([home.x, home.z]), bearing(d, ball), 0, 0.22), xBand };
    const at = toward(
      home,
      point(...AI.closeSpot(e, d, mark, mark.x, mark.z, 0.85)),
      Math.min(2.15, dist(home, mark) * share),
    );
    return { ...target('zone', safe(at), bearing(d, ball), share, (1 - share) * 0.22), xBand };
  }
  if (!mark) return target('back', toward(rim, ball, Math.min(6.5, dist(rim, ball))), null);
  const routineInbound = plan.phase === 'inbound' && !H.lateGame(s.period, K.secondsOf(s.clock));
  if (
    !routineInbound &&
    (plan.phase === 'transition' || plan.phase === 'inbound' || AI.behind(e, off, d.x, ball.x)) &&
    !AI.backNow(e, d, mark)
  ) {
    const at = AI.frontOf(mark, rx, rz);
    const stop = dist(rim, point(...at)) <= H.UNDER + 1e-6;
    return {
      ...target('back', at, null, 1, 0, stop ? 0 : mark.vx, stop ? 0 : mark.vz),
      moving: !stop,
    };
  }
  const calls = s.u.calls[d.team];
  const rule = calls?.faceGuard?.includes(mark.spot)
    ? 'deny'
    : calls?.sagOff?.includes(mark.spot)
      ? 'pack'
      : (def.help ?? 'standard');
  const due = e.holdsBeat(d);
  const [back, deny] =
    !due && d.sag.man === mark.slot ? [d.sag.back, d.sag.ball] : chooseSag(e, d, mark, rule, due);
  const flight = { m: mark, zoned: false, back, ball: deny, def };
  const spot = (x: number, z: number) => AI.flightSpot(e, d, flight, x, z, ball.x, ball.z);
  const [x, z] = spot(mark.x, mark.z);
  const [sx, sz] =
    mark.vx || mark.vz ? spot(mark.x + mark.vx * AI.AHEAD, mark.z + mark.vz * AI.AHEAD) : [x, z];
  const face = AI.offFace(e, mark, back, deny, d.x, d.z, mark.x, mark.z, ball.x, ball.z);
  return {
    ...target(
      d.slot === plan.rotator ? 'rotate' : 'man',
      [x, z],
      face,
      1,
      0,
      (sx - x) / AI.AHEAD,
      (sz - z) / AI.AHEAD,
    ),
    sag: [back, deny],
  };
}

/** The two defenders whose reserved X-out becomes their base coverage when a pass releases. */
export function releaseMatchups(e: HoopsLive, plan: DefensePlan): readonly [number, number] | null {
  const hold = e.st.players[plan.helper];
  const rotate = e.st.players[plan.rotator];
  if (
    hold &&
    rotate &&
    AI.playing(e, plan.team).kind !== 'zone' &&
    rotate.cover === hold.mark &&
    hold.mark !== rotate.mark
  )
    return [hold.slot, rotate.slot];
  return null;
}

function rollOffHelp(e: HoopsLive, plan: DefensePlan, mine: Player[]) {
  const swap = releaseMatchups(e, plan);
  if (swap) {
    const [hold, rotate] = swap.map((slot) => e.st.players[slot]);
    [hold.mark, rotate.mark] = [rotate.mark, hold.mark];
  }
  clearHelp(e, plan, mine);
}

function staffTrap(e: HoopsLive, plan: DefensePlan, h: Player | null) {
  const s = e.st;
  const call = s.double?.team === plan.team ? s.double : null;
  // A double called by a person belongs to that person's controls.
  if (call && call.on === undefined) return;
  if (s.ball.state === 'pass' || (h && e.winding(h))) return;
  const guard = s.players[plan.onBall];
  if (
    !h ||
    plan.phase !== 'half-court' ||
    plan.helper >= 0 ||
    plan.screen ||
    s.pads.some((d) => d.side === plan.team) ||
    e.isThree(h)
  ) {
    if (call) s.double = null;
    return;
  }
  if (call?.on === h.slot && call.by !== guard?.slot) return;
  if (call) s.double = null;
  const helper = AI.doubleFrom(e, plan.team, h, guard ?? null);
  if (helper && !helper.controlled && e.holdsBeat(helper)) {
    s.double = { team: plan.team, by: helper.slot, on: h.slot };
    AI.interrupt(e, h);
  }
}

/** Assign the defense before player actions are applied. Only the team update writes the plan. */
export function advanceDefense(e: HoopsLive, plan: DefensePlan) {
  const s = e.st;
  if (s.phase !== 'live' && s.phase !== 'set') return;
  const offense = s.possession;
  const team = e.other(offense);
  const ball = e.ballSpot();
  const rim = point(...e.rim(offense));
  const press = AI.defenseOf(e, team);
  const def = press.kind === 'press' ? AI.playing(e, team) : press;
  const main = carrying(e);
  const inbounder = s.phase === 'set' && s.inbounder >= 0 ? s.players[s.inbounder] : undefined;
  const h = main ?? inbounder ?? null;
  const inFlight = s.ball.state === 'pass';
  const passBound = inFlight || (!!h && e.winding(h));
  const phase: Phase =
    passBound && plan.team === team && plan.possessionAt === s.poss.since
      ? plan.phase
      : press.kind === 'press' && AI.pressOn(e, team)
        ? 'press'
        : inbounder
          ? 'inbound'
          : s.poss.early || !e.inFront(offense, ball.x)
            ? 'transition'
            : 'half-court';
  const mine = e.team(team);
  const theirs = e.team(offense);
  const fresh = plan.team !== team || plan.possessionAt !== s.poss.since;
  const scheme = `${def.id}:${def.screens ?? ''}:${def.help ?? ''}:${press.id}`;
  const shifted = plan.phase !== phase || plan.scheme !== scheme;
  const pastBall = plan.ball;
  const previousGuard = plan.onBall;
  const previousHelper = plan.helper;
  const previousRotate = plan.rotator;
  const previousTrap = plan.trap;
  const previousSafety = plan.safety;
  const previousScreen = plan.screen;
  plan.phase = phase;
  plan.scheme = scheme;
  plan.areaCoverage = phase === 'press' || def.kind === 'zone';
  if (fresh) {
    plan.team = team;
    plan.possessionAt = s.poss.since;
    plan.assignedAt = -1;
    plan.ball = plan.onBall = plan.helper = plan.rotator = plan.trap = plan.safety = -1;
    plan.screen = null;
    plan.assignments = [];
    plan.intents = [];
    ensureMatchups(e, team, mine, theirs);
  }
  const ballChange = !!h && pastBall !== h.slot;
  const reassess =
    fresh || shifted || ballChange || s.tick >= plan.assignedAt + ASSIGNMENT_INTERVAL;
  const previousAssignments = mine.map((d) => plan.assignments[d.slot]);
  plan.tick = s.tick;
  if (h) plan.ball = h.slot;
  if (ballChange && !inbounder && pastBall >= 0 && s.helpAt < 0) {
    rollOffHelp(e, plan, mine);
  }
  // The defense keeps its responsibilities during the windup. At release an X-out makes the
  // reserved coverage permanent, while the new ball carrier is handed off at the catch.
  if (!passBound || fresh) {
    let rematched = false;
    if (plan.areaCoverage) {
      if (reassess) {
        if (plan.phase === 'press') {
          const guard = h && nearestAt(mine, h, previousGuard, h);
          const outlet = mine.filter((d) => d !== guard);
          const shelter = point(...toward(rim, ball, Math.min(6.5, dist(rim, ball))));
          const safety = h && nearestAt(outlet, shelter, plan.safety, h);
          plan.safety = safety?.slot ?? -1;
          const free = outlet.filter((d) => d !== safety);
          const receivers = theirs.filter((m) => m !== h);
          receivers.sort((a, b) => dist(a, ball) - dist(b, ball) || a.slot - b.slot);
          const lanes = receivers.slice(0, free.length);
          for (const d of mine) plan.assignments[d.slot] = -1;
          if (guard && h) plan.assignments[guard.slot] = h.slot;
          for (const [d, m] of allocate(
            free,
            receivers,
            (p, o) => dist(p, o) + (previousAssignments[mine.indexOf(p)] === o.slot ? 0 : 0.9),
          ))
            plan.assignments[d] = m;
        } else {
          plan.safety = -1;
          zoneAssignments(e, plan, def, offense, mine, theirs, ball, h);
        }
      }
    } else {
      plan.safety = -1;
      for (const d of mine) {
        if (plan.assignments[d.slot] !== d.mark) rematched = true;
        plan.assignments[d.slot] = d.mark;
      }
    }
    if (h && (reassess || rematched)) {
      const guard = mine.find((d) => plan.assignments[d.slot] === h.slot);
      plan.onBall =
        (phase === 'transition' ? transitionStop(e, mine, h, guard) : guard)?.slot ?? -1;
    } else if (!h) plan.onBall = -1;
    if (reassess) plan.assignedAt = s.tick;
  }
  pruneScreens(e);
  if (inFlight) {
    if (plan.helper >= 0) {
      rollOffHelp(e, plan, mine);
      if (!plan.areaCoverage) {
        for (const d of mine) plan.assignments[d.slot] = d.mark;
      }
    }
    plan.trap = -1;
    if (plan.screen && (plan.screen.how === 'trap' || plan.screen.until < s.tick))
      plan.screen = null;
  } else if (!passBound) coverScreen(e, plan, mine, h, def);
  coordinateHelp(e, plan, def, mine, h);
  staffTrap(e, plan, h);
  if (!passBound || fresh) plan.trap = trapping(e, plan, press, mine, h, ball);
  const foulBy =
    h && s.phase === 'live' && s.ball.controller === h.slot && e.mustFoul(team)
      ? e.fouler(team, h).slot
      : -1;
  let changed =
    fresh ||
    shifted ||
    pastBall !== plan.ball ||
    previousGuard !== plan.onBall ||
    previousHelper !== plan.helper ||
    previousRotate !== plan.rotator ||
    previousTrap !== plan.trap ||
    previousSafety !== plan.safety ||
    previousScreen !== plan.screen;
  for (const [i, d] of mine.entries()) {
    const mark = d.cover >= 0 ? d.cover : plan.assignments[d.slot];
    const intent = defenseTarget(
      e,
      d,
      plan,
      def,
      press,
      offense,
      rim,
      h,
      ball,
      s.players[mark] ?? null,
      foulBy,
    );
    const prior = plan.intents[d.slot];
    if (
      previousAssignments[i] !== plan.assignments[d.slot] ||
      prior?.mode !== intent.mode ||
      prior.mark !== intent.mark
    )
      changed = true;
    plan.intents[d.slot] = intent;
  }
  if (changed) plan.revision++;
}

function startCoverage(e: HoopsLive, p: Player, current: DefenseIntent) {
  const next = current.through;
  const old = p.through;
  p.through = next ?? null;
  if (!next || (old?.screen === next.screen && old.user === next.user && old.how === next.how))
    return;
  const scr = e.st.players[next.screen];
  const user = e.st.players[next.user];
  if (current.mark !== next.user) {
    if (next.how === 'hedge') K.start(p, MOVES, 'hedge-screen', e.st.tick, { dir: 1 });
    return;
  }
  if (next.how !== 'over' && next.how !== 'under') return;
  const angle = bearing(p, user);
  const [, off] = K.toLocal(scr.x - p.x, scr.z - p.z, angle);
  const side = off > 0 ? -1 : 1;
  K.start(p, MOVES, next.how === 'under' ? 'go-under-screen' : 'fight-over-screen', e.st.tick, {
    dir: (next.how === 'under' ? -side : side) as -1 | 1,
  });
}

/** Turn the assigned job into movement and physical actions using the live engine. */
export function playDefense(e: HoopsLive, p: Player, busy: boolean, plan: DefensePlan) {
  if (AI.defenseReaction(e, p, busy)) return;
  const intent = defenseIntent(e, p, plan);
  if (!intent) return void push(e.floor, p, 0, 0, p.facing);
  const s = e.st;
  const { mode, face, moving } = intent;
  let { x, z, vx, vz } = intent;
  const mark = s.players[intent.mark];
  const carrier = s.players[s.ball.controller];
  const h = carrier?.team === s.possession ? carrier : null;
  const pressure =
    h && (mode === 'ball' || mode === 'trap' || (mode === 'press' && p.slot === plan.onBall));
  if (pressure) {
    const gap = AI.cushionOf(e, p, h);
    const previousLag = p.lag;
    AI.defensePressure(e, p, h);
    if (p.move === 'steal-reach' && !K.free(p, MOVES)) return void push(e.floor, p, 0, 0, p.facing);
    // Deception is perceived by this defender, and can move the shared on-ball geometry the
    // same tick without changing the guard assignment.
    if (mode === 'ball' && previousLag !== p.lag) {
      const scheme = AI.playing(e, p.team);
      ({ x, z, vx, vz } = AI.ballGuardSpot(
        e,
        p,
        h,
        scheme,
        scheme.kind === 'zone',
        h,
        s.tick,
        gap,
      ));
    }
  }
  p.defWhy = mode === 'ball' ? 'man' : mode;
  p.defAim =
    mode === 'close' && intent.closeAt
      ? [x, z, ...intent.closeAt]
      : intent.sag
        ? [x, z, vx, vz, ...intent.sag]
        : [x, z, vx, vz];
  if (mode === 'foul' && h) {
    const at = e.dribbleAhead(h, MOVES['steal-reach'].markers!.contact as number);
    if (e.grabGap(p, h, at) <= 0) return void e.grab(p, h, at);
  }
  if (mode === 'help') {
    p.helpAt = intent.helpAt ?? null;
    p.planted = intent.planted ?? null;
  } else {
    p.helpAt = null;
    p.planted = null;
  }
  if (mark && intent.sag) {
    const beat = e.holdsBeat(p);
    if (p.sag.man !== mark.slot || beat)
      p.sag = {
        man: mark.slot,
        at: beat ? s.tick : -Infinity,
        back: intent.sag[0],
        ball: intent.sag[1],
      };
  }
  if (
    mode === 'inbound' &&
    dist(p, intent) < 0.4 &&
    (plan.phase === 'press' || H.lateGame(s.period, K.secondsOf(s.clock)))
  )
    K.start(p, MOVES, 'hands-up', s.tick, { dir: 1 });
  if (mode === 'close' && mark) {
    AI.cushionOf(e, p, mark);
    s.guarding[p.slot] = s.tick;
    s.guarding[16 + p.slot] = mark.slot;
    if (dist(p, intent) < 1.8 && K.speedOf(p) > 3 && p.move !== 'close-out')
      K.start(p, MOVES, 'close-out', s.tick);
  }
  if (intent.through || p.through) startCoverage(e, p, intent);
  if (mode === 'back') ROUND_OWN.on = true;
  try {
    if ((mode === 'man' || mode === 'rotate') && AI.settled(p, x, z, vx, vz))
      push(e.floor, p, 0, 0, face);
    else if (
      moving ||
      mode === 'stop' ||
      mode === 'man' ||
      mode === 'rotate' ||
      (mode === 'ball' && !plan.areaCoverage)
    )
      chase(e.floor, p, x, z, vx, vz, p.top, face);
    else steer(e.floor, p, x, z, p.top, face);
  } finally {
    if (mode === 'back') ROUND_OWN.on = false;
  }
}
