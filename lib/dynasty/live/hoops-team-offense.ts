// The live offense owns one plan for the five. Routes change when the team observes an
// event on the floor. The individual player drives his assignment through the live engine.
import { TICK, TICK_HZ, type MoveDef } from './core';
import type { HoopsLive, Player, Screen } from './hoops-engine';
import {
  coast,
  driveTo,
  goGet,
  holdCourse,
  interrupt,
  laneDue,
  lands,
  playing,
  pressOn,
  pushes,
  readEvery,
  rebound,
  screenReady,
} from './hoops-ai';
import {
  AT_RIM,
  COURT,
  HOOPS_MOVES,
  type CourtSpot,
  type HoopsAction,
  type HoopsSet,
  type HoopsStep,
  type HoopsTrigger,
} from './hoops';
import { PLACES, SETS } from './hoops-plays';
import { NO_PLAY, steer } from './hoops-move';
import { dribbleMove } from './hoops-controls';
import * as K from './hoops-run';

const MOVES = HOOPS_MOVES as Record<string, MoveDef>;
const HALF_COURT = COURT.w / 2;
const ALIGNED = 1.15;
const ARRIVED = 0.55;
const LATE = 5.2;
const ENDING = 1.2;
const PASS_BEAT = Math.round(0.3 * TICK_HZ);
const SPACE_BEAT = Math.round(1.35 * TICK_HZ);
const SHORT_RETURN = Math.round(2.4 * TICK_HZ);
const NO_PLAYER = -1;
const FORECASTS_PER_LOOK = 2;
const SET_PASS_RISK = 0.34;
/** A settled three needs breathing room and a real edge over playing on. */
const ARC_ROOM = 1.8;
const RETURN_ARC_ROOM = 2.35;
const ARC_EDGE = 0.02;

type Phase = 'transition' | 'entry' | 'set' | 'continuity' | 'late';
type Point = { x: number; z: number };
type Route = {
  action: HoopsAction;
  points: CourtSpot[];
  cursor: number;
  issued: number;
  ready: boolean;
  done: boolean;
  release?: number;
};
type Touch = Point & { slot: number; at: number; leftAt?: number; room: number };

// This record lives inside the game snapshot. Routes use slots, so there are no Player
// references to repair on a rewind, and no private timers or RNG to reset on a replay.
export type OffensePlan = {
  team: string;
  set: string;
  phase: Phase;
  since: number;
  phaseAt: number;
  stage: number;
  stageAt: number;
  side: -1 | 1;
  holder: number;
  touches: Touch[];
  routes: Partial<Record<number, Route>>;
  nextSpaceAt: number;
  entryTo: number;
  outlet: number;
  screenAt: number;
  screenPlayed: Screen['played'];
  reason: string;
};

export function newOffensePlan(
  team: string,
  set: string,
  tick: number,
  early: boolean,
  continuation = false,
): OffensePlan {
  return {
    team,
    set,
    phase: continuation ? 'continuity' : early ? 'transition' : 'entry',
    since: tick,
    phaseAt: tick,
    stage: -1,
    stageAt: tick,
    side: 1,
    holder: NO_PLAYER,
    touches: [],
    routes: {},
    nextSpaceAt: tick,
    entryTo: NO_PLAYER,
    outlet: NO_PLAYER,
    screenAt: -1,
    screenPlayed: '',
    reason: continuation ? 'offensive-board' : 'new-possession',
  };
}

const distance = (a: Point, b: Point) => K.len(a.x - b.x, a.z - b.z);
const space = (to: CourtSpot): HoopsAction => ({ do: 'space', to });
const separation = (e: HoopsLive, p: Player) =>
  distance(p, e.nearestFoe(p) ?? { x: p.x + 9, z: p.z });
const upCourt = (e: HoopsLive, team: string, from: Point, to: Point) =>
  (to.x - from.x) * e.st.attack[team];
const courtOf = (e: HoopsLive, team: string, p: Point): CourtSpot => {
  const attack = e.st.attack[team];
  return { x: HALF_COURT - attack * p.x, z: attack * p.z };
};
const onFloor = (e: HoopsLive, team: string, at: CourtSpot): Point => {
  const [x, z] = e.court(team, at.x, at.z);
  return { x, z };
};
const mirrored = (plan: OffensePlan, at: CourtSpot): CourtSpot => ({
  x: at.x,
  z: at.z * plan.side,
});
function screenOf(e: HoopsLive, slot: number) {
  const { screens, tick } = e.st;
  for (let i = screens.length - 1; i >= 0; i--) {
    const screen = screens[i];
    if (screen.by === slot && screen.until >= tick) return screen;
  }
  return undefined;
}
const playOf = (plan: OffensePlan): HoopsSet => SETS[plan.set] ?? SETS['four-out'];

export function choosePossessionSet(e: HoopsLive, team: string) {
  const s = e.st;
  const called = s.called[team];
  if (called && SETS[called]) {
    delete s.called[team];
    return (s.lastSet[team] = called);
  }
  const staff = s.u.calls[team];
  const coverage = playing(e, e.other(team)).kind === 'zone' ? 'zone' : 'man';
  const matches = (id: string) => SETS[id]?.against === coverage;
  const available = [...new Set(staff?.sets ?? [])].filter(matches);
  const options = available.length ? available : Object.keys(SETS).filter(matches);
  const spotlight = staff?.goTo && options.filter((id) => SETS[id].looks[0] === staff.goTo);
  const sheet = spotlight && spotlight.length ? spotlight : options;
  const prior = sheet.indexOf(s.lastSet[team] ?? staff?.set ?? '');
  return (s.lastSet[team] = sheet[(prior + 1) % sheet.length] ?? 'four-out');
}

function changePhase(e: HoopsLive, plan: OffensePlan, phase: Phase, reason: string) {
  plan.phase = phase;
  plan.phaseAt = e.st.tick;
  plan.reason = reason;
  if (phase !== 'transition') e.st.poss.push = e.st.poss.early = false;
  if (phase === 'entry') {
    plan.stage = -1;
    plan.stageAt = e.st.tick;
    e.st.poss.started = e.st.poss.entering = false;
  }
  if (phase === 'continuity' || phase === 'late') {
    e.st.poss.flow = true;
    plan.nextSpaceAt = e.st.tick;
    plan.entryTo = NO_PLAYER;
  }
}

function installJob(e: HoopsLive, p: Player, route: Route) {
  const at = route.points[route.cursor] ?? null;
  if (at && route.action.do !== 'screen') p.home = route.points[route.points.length - 1];
  p.job = { act: route.action, at: route.issued, to: at, set: -1, done: route.done };
}

function endScreen(e: HoopsLive, p: Player) {
  const sc = screenOf(e, p.slot);
  if (sc) sc.until = e.st.tick - 1;
}

function assign(
  e: HoopsLive,
  plan: OffensePlan,
  p: Player,
  action: HoopsAction,
  points: CourtSpot[],
  release?: number,
) {
  const tick = e.st.tick;
  const route: Route = {
    action,
    points,
    cursor: 0,
    issued: tick,
    done: false,
    ready: false,
    release,
  };
  plan.routes[p.slot] = route;
  if (release === undefined) {
    endScreen(e, p);
    installJob(e, p, route);
  }
  if (action.do !== 'screen') return route;
  const user = e.team(p.team).find((o) => o.spot === action.for);
  if (!user || user === p) return route;
  const at = onFloor(e, p.team, points[0]);
  e.st.screens.push({
    by: p.slot,
    for: user.slot,
    kind: action.kind,
    ...at,
    aimed: action.kind !== 'ball',
    set: -1,
    until: tick + 6 * TICK_HZ,
    played: '',
    playedBy: [],
    guard: NO_PLAYER,
  });
  plan.screenAt = tick;
  plan.screenPlayed = '';
  e.st.poss.called = tick;
  return route;
}

function assignStage(e: HoopsLive, plan: OffensePlan, step: HoopsStep) {
  const members = e.team(plan.team);
  for (const p of members) {
    const action = step.actions[p.spot];
    if (!action) continue;
    const previousScreen = screenOf(e, p.slot);
    const release =
      previousScreen?.set !== undefined &&
      previousScreen.set >= 0 &&
      (action.do === 'roll' || action.do === 'pop')
        ? previousScreen.for
        : undefined;
    const pAt = courtOf(e, p.team, p);
    let points: CourtSpot[] = [];
    switch (action.do) {
      case 'cut': {
        const goal = mirrored(plan, action.to);
        const screen = e.st.screens.find(
          (s) => s.for === p.slot && s.set >= 0 && s.kind !== 'ball' && s.until >= e.st.tick,
        );
        if (screen) {
          const by = courtOf(e, p.team, screen);
          const side = Math.sign(goal.z - by.z) || plan.side;
          if (distance(pAt, by) > 1) points.push({ x: by.x, z: by.z + 0.85 * side });
        }
        points.push(goal);
        break;
      }
      case 'move':
      case 'space':
      case 'roll':
      case 'pop':
        points = [mirrored(plan, action.to)];
        break;
      case 'screen':
        points = [mirrored(plan, action.at)];
        break;
      case 'post':
        points = [mirrored(plan, action.block === 'low' ? PLACES.blockR : { x: 5.7, z: 1.9 })];
        break;
      default:
        points = [];
    }
    assign(e, plan, p, action, points, release);
  }
}

function routeArrived(e: HoopsLive, p: Player, route: Route) {
  const goal = route.points[route.cursor];
  return !!goal && distance(p, onFloor(e, p.team, goal)) <= ARRIVED;
}

function finishScreen(e: HoopsLive, plan: OffensePlan, p: Player, h: Player, sc: Screen) {
  const tick = e.st.tick;
  const user = e.st.players[sc.for];
  const handedOff = sc.kind === 'ball' && user !== h;
  const used =
    sc.set >= 0 &&
    distance(user, sc) > 1.35 &&
    (upCourt(e, p.team, sc, user) > 0.55 || (sc.played !== '' && tick - sc.set > TICK_HZ));
  const waited = sc.set >= 0 && tick - sc.set >= 2.1 * TICK_HZ;
  if (!handedOff && !used && !waited) return false;
  if (sc.played) plan.screenPlayed = sc.played;
  const from = courtOf(e, p.team, p);
  const pop = sc.kind !== 'ball' || (p.skill.three >= 69 && sc.played !== 'switch');
  const side = Math.sign(from.z) || plan.side;
  const goal = pop ? { x: 8.2, z: side * 4.3 } : { x: 2.3, z: side * 1.6 };
  assign(e, plan, p, { do: pop ? 'pop' : 'roll', to: goal }, [goal]);
  if (p.job && sc.kind === 'ball') p.job.off = user.slot;
  return true;
}

function advanceRoutes(e: HoopsLive, plan: OffensePlan, h: Player) {
  const tick = e.st.tick;
  for (const p of e.team(plan.team)) {
    let route = plan.routes[p.slot];
    const sc = screenOf(e, p.slot);
    if (sc && p.job?.act.do === 'screen' && !p.job.done && p.job.at !== route?.issued) {
      const job = p.job;
      if (route?.release === undefined) {
        route = plan.routes[p.slot] = {
          action: job.act,
          points: job.to ? [job.to] : [],
          issued: job.at,
          cursor: 0,
          ready: false,
          done: false,
        };
        plan.screenAt = Math.max(plan.screenAt, job.at);
      }
    }
    if (!route) continue;
    const action = route.action;
    if (route.release !== undefined) {
      if (sc && h.slot === route.release && tick - route.issued < 1.45 * TICK_HZ) {
        const used = upCourt(e, p.team, sc, h) > 0.2 || (sc.played !== '' && e.st.drive >= 0);
        if (!used && distance(h, sc) < 3.6) continue;
      }
      endScreen(e, p);
      route.release = undefined;
      installJob(e, p, route);
      if (p.job) p.job.off = sc?.for;
    }
    if (action.do === 'screen') {
      if (sc && finishScreen(e, plan, p, h, sc)) continue;
      if (!sc) {
        route.done = true;
        if (p.job?.at === route.issued) p.job.done = true;
      }
      continue;
    }
    if (route.done || !route.points.length) continue;
    const attackRun = action.do === 'cut' || action.do === 'roll' || action.do === 'pop';
    if (attackRun && (p === h || tick - route.issued > 3.05 * TICK_HZ)) {
      route.done = true;
      route.ready = p === h;
      if (p.job?.at === route.issued) p.job.done = true;
      continue;
    }
    if (routeArrived(e, p, route)) {
      if (route.cursor + 1 < route.points.length) route.cursor++;
      else route.done = true;
      if (p.job?.at === route.issued) p.job.to = route.points[route.cursor];
    }
    route.ready =
      route.done || (route.cursor === route.points.length - 1 && routePointsReady(e, p, route));
    if (p.job?.at === route.issued && route.done) p.job.done = true;
  }
}

function routePointsReady(e: HoopsLive, p: Player, route: Route) {
  const goal = route.points[route.cursor];
  if (!goal) return true;
  const to = onFloor(e, p.team, goal);
  const movingToward = (to.x - p.x) * p.vx + (to.z - p.z) * p.vz > 0;
  const horizon = route.action.do === 'cut' || route.action.do === 'roll' ? 2.0 : 0.95;
  return distance(p, to) <= (movingToward ? horizon : ARRIVED);
}

function triggerMet(e: HoopsLive, plan: OffensePlan, h: Player, trigger: HoopsTrigger) {
  const s = e.st;
  switch (trigger.on) {
    case 'start':
      return plan.stage < 0;
    case 'arrived':
      return e.team(plan.team).every((p) => {
        const route = plan.routes[p.slot];
        return (
          !route ||
          route.issued !== plan.stageAt ||
          !route.points.length ||
          route.action.do === 'screen' ||
          route.done ||
          route.ready
        );
      });
    case 'pass-to':
      return h.spot === trigger.spot && s.poss.caught.tick >= plan.stageAt;
    case 'screen-set':
      return s.screens.some(
        (sc) =>
          s.players[sc.by].spot === trigger.by &&
          sc.set >= plan.stageAt &&
          sc.until >= s.tick &&
          screenReady(s.players[sc.by]),
      );
    case 'read': {
      const p = e.team(plan.team).find((o) => o.spot === trigger.of);
      if (!p) return false;
      if (trigger.sees === 'open') return p !== h;
      if (trigger.sees === 'denied') return separation(e, p) < 1.05;
      if (trigger.sees === 'switch') return plan.screenPlayed === 'switch';
      return (
        Object.keys(s.helping).length > 0 ||
        plan.screenPlayed === 'trap' ||
        plan.screenPlayed === 'hedge'
      );
    }
  }
}

function readReady(e: HoopsLive, plan: OffensePlan, h: Player, step: HoopsStep) {
  const action = step.actions[h.spot];
  if (action?.do !== 'pass') return true;
  if (!e.holdsBeat(h)) return false;
  const to = e.team(plan.team).find((p) => p.spot === action.to && p !== h);
  if (!to || e.outside(to) || plan.routes[to.slot]?.release !== undefined) return false;
  if (to.job?.act.do === 'screen' && !to.job.done) return false;
  // Use the catch and lane the pass would actually play, even if the receiver is still cutting.
  const pass = e.passPlan(h, to);
  return pass.value > NO_PLAY && pass.risk >= 0 && pass.risk <= SET_PASS_RISK;
}

function advanceSet(e: HoopsLive, plan: OffensePlan, h: Player) {
  const s = e.st;
  const play = playOf(plan);
  for (const sc of s.screens) {
    if (s.players[sc.by].team === h.team && sc.set >= plan.screenAt && sc.played)
      plan.screenPlayed = sc.played;
  }
  for (let i = plan.stage + 1; i < play.steps.length; i++) {
    const step = play.steps[i];
    if (
      triggerMet(e, plan, h, step.when) &&
      (step.when.on !== 'read' || readReady(e, plan, h, step))
    ) {
      plan.stage = s.poss.step = i;
      plan.stageAt = s.poss.stepAt = s.tick;
      assignStage(e, plan, step);
      return;
    }
    // Consecutive defensive reads are alternative branches. Wait for one of the reads
    // to actually appear, instead of letting the first false read block the others.
    if (step.when.on !== 'read') break;
  }
  const age = (s.tick - plan.stageAt) * TICK;
  if (age <= 1.8) return;
  const next = play.steps[plan.stage + 1];
  const routeOpen = e.team(plan.team).some((p) => {
    const route = plan.routes[p.slot];
    return (
      route &&
      !route.done &&
      (route.action.do === 'screen' || route.action.do === 'roll' || route.action.do === 'pop')
    );
  });
  if (age > 4.4 || (!routeOpen && (!next ? age > 1.8 : next.when.on === 'read' && age > 2.5))) {
    const reason = next ? 'action-denied' : 'set-complete';
    changePhase(e, plan, 'continuity', reason);
  }
}

const LANES = [
  PLACES.top,
  { x: 3.2, z: 5.9 },
  { x: 3.8, z: -6 },
  { x: 7.3, z: 3.1 },
  { x: 2.6, z: -1.2 },
] as const;
const SPACE = [
  PLACES.top,
  PLACES.slotL,
  PLACES.slotR,
  PLACES.wingL,
  PLACES.wingR,
  PLACES.cornerL,
  PLACES.cornerR,
  PLACES.shortL,
  PLACES.shortR,
] as const;

function transitionRoutes(e: HoopsLive, plan: OffensePlan, h: Player) {
  const tick = e.st.tick;
  const trapped = pressOn(e, e.other(h.team));
  if (trapped && tick < plan.nextSpaceAt) return;
  if (trapped) plan.nextSpaceAt = tick + PASS_BEAT;
  const at = courtOf(e, h.team, h);
  const side = Math.sign(at.z) || plan.side;
  const outlets = [
    { x: Math.max(8, at.x - 3.4), z: -side * 2.8 },
    { x: Math.max(7, at.x - 4.6), z: side * 5.9 },
    { x: Math.max(7, at.x - 6.3), z: -side * 5.9 },
    { x: Math.max(5.6, at.x - 9.2), z: 0 },
    LANES[4],
  ];
  for (const p of e.team(h.team)) {
    if (p === h || (!trapped && plan.routes[p.slot])) continue;
    const goal = trapped ? outlets[p.spot - 1] : mirrored(plan, LANES[p.spot - 1]);
    const previous = plan.routes[p.slot]?.points[0];
    if (previous && distance(previous, goal) < ALIGNED) continue;
    assign(e, plan, p, space(goal), [goal]);
  }
}

function arrangeEntry(e: HoopsLive, plan: OffensePlan, h: Player) {
  const s = e.st;
  const play = playOf(plan);
  if (plan.nextSpaceAt > s.tick) return;
  const begin = Object.keys(plan.routes).length === 0;
  if (begin) {
    plan.side = courtOf(e, h.team, h).z < -0.6 ? -1 : 1;
    s.poss.flip = plan.side;
    for (const p of e.team(h.team)) {
      const goal = mirrored(plan, play.start[p.spot]);
      assign(e, plan, p, space(goal), [goal]);
    }
  }
  const point = e.team(h.team).find((p) => p.spot === 1) ?? h;
  const lineupReady =
    e
      .team(h.team)
      .filter((p) => distance(p, onFloor(e, p.team, mirrored(plan, play.start[p.spot]))) <= ALIGNED)
      .length >= 4;
  const pastEntry = (s.tick - plan.phaseAt) * TICK;
  plan.entryTo = point === h || h.controlled ? NO_PLAYER : point.slot;
  s.poss.entering = plan.entryTo !== NO_PLAYER;
  if ((h === point || h.controlled) && (lineupReady || pastEntry >= 2.15)) {
    s.poss.entering = false;
    s.poss.started = true;
    plan.entryTo = NO_PLAYER;
    changePhase(e, plan, 'set', 'set-entry');
    plan.stageAt = s.tick;
    advanceSet(e, plan, h);
  } else if (pastEntry >= 3.5) {
    s.poss.entering = false;
    s.poss.started = true;
    changePhase(e, plan, 'continuity', 'entry-denied');
  }
}

/** The spacing spots are reserved by the team together, including active actions' destinations. */
function arrangeSpace(e: HoopsLive, plan: OffensePlan, h: Player) {
  const s = e.st;
  if (s.tick < plan.nextSpaceAt) return;
  plan.nextSpaceAt = s.tick + SPACE_BEAT;
  const members = e.team(h.team);
  const pins = [courtOf(e, h.team, h)];
  const available = members.filter((p) => p !== h && p.slot !== plan.outlet && !p.controlled);
  // One player in a cutting or screening lane. Everybody else has a distinct outlet.
  for (const p of available) {
    const route = plan.routes[p.slot];
    if (route && !route.done && route.action.do !== 'space' && route.points.length) {
      pins.push(route.points[route.points.length - 1]);
    }
  }
  for (const p of available) {
    const route = plan.routes[p.slot];
    if (
      route &&
      (!route.done || s.tick - route.issued < TICK_HZ) &&
      route.action.do !== 'space' &&
      route.points.length
    )
      continue;
    const here = courtOf(e, h.team, p);
    const seen = route?.action.do === 'space' ? route.points[0] : undefined;
    const options = SPACE.filter((at) => pins.every((pin) => distance(at, pin) >= 2.1));
    let goal: CourtSpot | undefined;
    let best = Infinity;
    for (const at of options) {
      const travel = distance(here, at);
      const sameSide = Math.sign(at.z) === Math.sign(here.z || 1);
      const sameSpot = seen?.x === at.x && seen.z === at.z;
      const score = travel + (sameSide ? 0 : 2) + (sameSpot ? -0.5 : 0);
      if (score < best) [goal, best] = [at, score];
    }
    goal ??= PLACES[p.spot % 2 ? 'cornerL' : 'cornerR'];
    pins.push(goal);
    if (!seen || distance(seen, goal) > ARRIVED) assign(e, plan, p, space(goal), [goal]);
  }

  if (plan.phase === 'late' || h.picked || e.st.drive >= 0 || e.clockLeft() <= LATE + 1) return;
  const at = courtOf(e, h.team, h);
  const active = available.filter((p) => {
    const r = plan.routes[p.slot];
    return r && !r.done && ['cut', 'roll', 'screen'].includes(r.action.do);
  });
  if (e.clockLeft() > 16 && (s.tick - plan.phaseAt) * TICK < 2.7) return;
  const foe = playing(e, e.other(h.team));
  const side = at.z < 0 ? -1 : 1;
  if (
    !active.length &&
    foe.kind !== 'zone' &&
    (plan.screenAt < 0 || s.tick - plan.screenAt > 6 * TICK_HZ) &&
    at.x >= 5 &&
    at.x <= 11 &&
    separation(e, h) < 2.4
  ) {
    const screeners = available
      .filter((p) => p.spot >= 4)
      .sort((a, b) => distance(a, h) - distance(b, h) || a.slot - b.slot);
    const big = screeners[0];
    if (big) {
      const goal = { x: at.x - 0.4, z: K.clamp(at.z - side * 0.95, -6.1, 6.1) };
      assign(e, plan, big, { do: 'screen', for: h.spot, at: goal, kind: 'ball' }, [goal]);
      return;
    }
  }
  // A stalled ball screen can coexist with a weak-side cut to a separate lane. Leave
  // the paint to a roller once the handler starts using the screen or drives.
  if (active.some((p) => plan.routes[p.slot]?.action.do !== 'screen')) return;
  const cutter = available.find((p) => {
    const c = courtOf(e, h.team, p);
    const last = plan.touches
      .slice()
      .reverse()
      .find((v) => v.slot === p.slot);
    return (
      !active.includes(p) &&
      c.x <= 10.5 &&
      c.x >= 1 &&
      c.z * side < -2.2 &&
      (last?.at ?? -Infinity) + SHORT_RETURN < s.tick &&
      pins.every((pin) => distance(pin, { x: 1.9, z: -side * 0.8 }) > 1.3)
    );
  });
  if (cutter) {
    const goal = { x: 1.9, z: -side * 0.8 };
    assign(e, plan, cutter, { do: 'cut', kind: 'basket', to: goal }, [goal]);
  }
}

function rememberTouch(e: HoopsLive, plan: OffensePlan, h: Player) {
  if (plan.holder === h.slot) return;
  const tick = e.st.tick;
  const previous = plan.touches[plan.touches.length - 1];
  const from = e.st.poss.caught.from;
  if (previous && from?.slot === previous.slot) {
    previous.x = from.x;
    previous.z = from.z;
    previous.room = from.room;
    previous.leftAt = e.st.passTick >= previous.at ? e.st.passTick : e.st.poss.caught.tick;
  }
  plan.touches.push({ slot: h.slot, at: tick, x: h.x, z: h.z, room: separation(e, h) });
  if (plan.touches.length > 5) plan.touches.shift();
  if (plan.phase === 'transition') {
    delete plan.routes[plan.holder];
    h.job = null;
  }
  plan.holder = h.slot;
  plan.outlet = NO_PLAYER;
}

function pressureOutlet(e: HoopsLive, plan: OffensePlan, h: Player) {
  const s = e.st;
  const trapped = s.double?.on === h.slot && s.double.team !== h.team;
  if (!h.picked && !e.guardDue() && !trapped) {
    plan.outlet = NO_PLAYER;
    return;
  }
  const front = e.inFront(h.team, h.x);
  const available = (p: Player) =>
    p !== h && !p.controlled && !e.outside(p) && (!front || e.inFront(h.team, p.x));
  const current = s.players[plan.outlet];
  if (current && available(current)) return;
  plan.outlet = NO_PLAYER;
  let best = Infinity;
  for (const p of e.team(h.team)) {
    if (!available(p)) continue;
    const score = distance(p, h) - 0.55 * separation(e, p);
    if (score < best) [best, plan.outlet] = [score, p.slot];
  }
  const next = s.players[plan.outlet];
  if (next?.job?.act.do === 'screen') endScreen(e, next);
}

export function advanceOffense(e: HoopsLive, plan: OffensePlan) {
  const s = e.st;
  if (s.phase !== 'live' || s.shot || s.ball.state === 'pass' || s.ball.controller < 0) return;
  const h = s.players[s.ball.controller];
  if (h.team !== plan.team || e.winding(h)) return;
  if (s.screens.some((sc) => sc.until < s.tick))
    s.screens = s.screens.filter((sc) => sc.until >= s.tick);
  if (plan.set !== s.poss.set) {
    plan.set = s.poss.set;
    plan.routes = {};
    changePhase(e, plan, s.poss.early ? 'transition' : 'entry', 'play-call');
  }
  rememberTouch(e, plan, h);
  pressureOutlet(e, plan, h);
  // The referee establishes frontcourt possession when both feet and the ball cross.
  // The player's center can cross first, especially bringing a live bounce up the floor.
  const front = s.poss.front >= 0 && e.inFront(h.team, h.x);
  if (!e.inFront(h.team, h.x) && plan.phase !== 'transition') {
    plan.routes = {};
    changePhase(e, plan, 'transition', 'backcourt-control');
  }
  if (e.clockLeft() <= LATE && plan.phase !== 'late' && front)
    changePhase(e, plan, 'late', 'shot-clock');
  if (plan.phase === 'transition') {
    s.poss.early = true;
    const down = courtOf(e, h.team, h).x;
    const openBreak =
      s.u.calls[h.team]?.pace !== 'milk' &&
      (s.u.calls[h.team]?.pace === 'push' || s.from !== 'dead') &&
      e.team(e.other(h.team)).filter((p) => upCourt(e, h.team, h, p) > 0).length <= 2;
    s.poss.push = h.controlled ? pushes(e, h) : openBreak;
    const running = h.controlled
      ? s.poss.push
      : down > 9.25 && (openBreak || s.tick - s.poss.front < 1.5 * TICK_HZ);
    if (!front || running) {
      transitionRoutes(e, plan, h);
      return;
    }
    plan.routes = {};
    changePhase(e, plan, s.poss.flow ? 'continuity' : 'entry', 'frontcourt');
  }
  if (s.poss.flow && (plan.phase === 'entry' || plan.phase === 'set')) {
    plan.routes = {};
    changePhase(e, plan, 'continuity', 'freelance');
  }
  advanceRoutes(e, plan, h);
  if (plan.phase === 'entry') arrangeEntry(e, plan, h);
  else if (plan.phase === 'set') advanceSet(e, plan, h);
  else arrangeSpace(e, plan, h);
}

type PassReason =
  | 'entry'
  | 'set-pass'
  | 'transition'
  | 'cutter'
  | 'kickout'
  | 'swing'
  | 'escape'
  | 'bailout';
type Candidate = {
  to: Player;
  reason: PassReason;
  score: number;
  returning: boolean;
  openArc: boolean;
};
type Choice = Candidate & { value: number; shot: number };

function setTarget(e: HoopsLive, plan: OffensePlan, h: Player) {
  if (plan.phase === 'entry') return e.st.players[plan.entryTo] ?? null;
  const route = plan.routes[h.slot];
  const action = route?.action;
  return route && action && !route.done && (action.do === 'pass' || action.do === 'hand-off')
    ? (e.team(h.team).find((o) => o.spot === action.to && o !== h) ?? null)
    : null;
}

function toRim(e: HoopsLive, p: Player) {
  const [x, z] = e.rim(p.team);
  return distance(p, { x, z });
}

function recentFrom(plan: OffensePlan, h: Player) {
  const latest = plan.touches[plan.touches.length - 1];
  const last = plan.touches[plan.touches.length - 2];
  return latest?.slot === h.slot &&
    latest.at - (last?.leftAt ?? last?.at ?? -Infinity) < SHORT_RETURN
    ? last
    : undefined;
}

function passCandidates(
  e: HoopsLive,
  plan: OffensePlan,
  h: Player,
  setTo: Player | null,
  urgent: boolean,
) {
  const s = e.st;
  const list: Candidate[] = [];
  const home = e.inFront(h.team, h.x);
  const hardPressure =
    h.picked || e.guardRunsOut(PASS_BEAT) || (s.double?.on === h.slot && s.double.team !== h.team);
  const hRoom = separation(e, h);
  const pressed = hardPressure || hRoom < 1.2;
  const returned = recentFrom(plan, h);
  const repeated = plan.touches[plan.touches.length - 3]?.slot === h.slot;
  const hRim = toRim(e, h);
  const hPos = courtOf(e, h.team, h);
  for (const to of e.team(h.team)) {
    if (to === h || e.outside(to) || (home && !e.inFront(h.team, to.x))) continue;
    const route = plan.routes[to.slot];
    const requested = to === setTo;
    const span = distance(h, to);
    const room = separation(e, to);
    const progress = upCourt(e, h.team, h, to);
    const rim = toRim(e, to);
    const runningCut = route?.action.do === 'roll' || route?.action.do === 'cut';
    const ready = to.controlled || !route || route.ready || routePointsReady(e, to, route);
    const planted = to.job?.act.do === 'screen' && !to.job.done;
    const receiveWindow =
      !planted && (ready || requested || !runningCut) && route?.release === undefined;
    const stretch = Math.abs(hPos.z - courtOf(e, h.team, to).z);
    const openRim = rim < 3.35 && room >= 1.6;
    const cutChanged = returned && upCourt(e, h.team, returned, to) > 1.35 && room >= 1.45;
    const relief = hardPressure && span >= 1.75 && room > hRoom + 1.05;
    const justGave =
      returned?.slot === to.slot &&
      s.tick - (plan.touches[plan.touches.length - 1]?.at ?? s.tick) < SHORT_RETURN;
    const openArc =
      home && receiveWindow && room >= (justGave ? RETURN_ARC_ROOM : ARC_ROOM) && e.isThree(to);

    // A direct return needs a changed floor. A second return in the same exchange needs
    // a genuine shot or cut, even if both guards have a defender close by.
    if (
      justGave &&
      !openRim &&
      !openArc &&
      !cutChanged &&
      !(relief && !repeated) &&
      !(pressed && !repeated && span > 2.5 && room > hRoom + 1.3) &&
      !(urgent && h.picked && !repeated && span > 1.8)
    )
      continue;

    let reason: PassReason;
    let score: number;
    if (relief && (!justGave || !repeated)) {
      reason = 'escape';
      score = 7 + Math.min(room, 4) - 0.18 * span;
    } else if (requested && receiveWindow && span > 1.5) {
      reason = plan.phase === 'entry' ? 'entry' : 'set-pass';
      score = 6 + 0.6 * Math.min(room, 3);
    } else if (plan.phase === 'transition' || !home) {
      if (progress >= 3 && (room >= 1.4 || progress >= 6)) {
        reason = 'transition';
        score = 4 + Math.min(progress, 12) * 0.22 + Math.min(room, 3);
      } else if (pressed && span >= 2 && room >= hRoom + 0.6) {
        reason = 'escape';
        score = 4 + Math.min(room, 4);
      } else if (urgent && h.picked && span >= 1.6) {
        reason = 'bailout';
        score = 1 + room;
      } else continue;
    } else if (receiveWindow && ((runningCut && room >= 1.25) || openRim) && hRim > rim + 0.8) {
      reason = 'cutter';
      score = 7 + Math.min(room, 3) + (3.35 - Math.min(3.35, rim));
    } else if (openArc && span >= 2.3) {
      reason = s.drive >= 0 || hRim < 3.5 ? 'kickout' : 'swing';
      score = 4.8 + Math.min(room, 4) + Math.min(stretch, 7) * 0.12 + (to.skill.three - 65) * 0.04;
    } else if (pressed && (to.slot === plan.outlet || room > hRoom + 0.75) && span >= 2) {
      reason = 'escape';
      score = 5 + Math.min(room, 4) - 0.18 * span;
    } else if (urgent && h.picked && span >= 1.65) {
      reason = 'bailout';
      score = 1 + room - 0.16 * span;
    } else if (
      receiveWindow &&
      plan.phase !== 'entry' &&
      s.drive < 0 &&
      room > hRoom + 0.7 &&
      stretch > 3.65 &&
      span < 8.5 &&
      to.slot !== returned?.slot &&
      (s.tick - h.got) * TICK > 1.7
    ) {
      reason = 'swing';
      score = 2 + Math.min(room, 4);
    } else continue;
    if (justGave && !(relief && reason === 'escape')) score -= 2;
    list.push({ to, reason, score, returning: justGave, openArc });
  }
  return list.sort((a, b) => b.score - a.score || a.to.slot - b.to.slot);
}

function bestPass(e: HoopsLive, plan: OffensePlan, h: Player, keep: number, urgent: boolean) {
  let best: Choice | null = null;
  const committed = setTarget(e, plan, h);
  const candidates = passCandidates(e, plan, h, committed, urgent);
  const kept = committed && candidates.find((c) => c.to === committed);
  if (kept && candidates.indexOf(kept) >= FORECASTS_PER_LOOK)
    candidates[FORECASTS_PER_LOOK - 1] = kept;
  for (const candidate of candidates.slice(0, FORECASTS_PER_LOOK)) {
    const pass = e.passPlan(h, candidate.to);
    const { reason } = candidate;
    if (pass.value <= NO_PLAY || pass.risk < 0 || pass.risk > (urgent ? 0.55 : SET_PASS_RISK))
      continue;
    const shot = pass.shotValue ?? NO_PLAY;
    const meet = pass.meet;
    if (
      reason === 'transition' &&
      meet &&
      upCourt(e, h.team, h, { x: meet.at[0], z: meet.at[1] }) < 2.2
    )
      continue;
    const { to } = candidate;
    const openArc =
      candidate.openArc &&
      (meet ? e.threeAt(to.team, meet.body[0], meet.body[1], to.radius) : e.setBy(to, 'three'));
    const committed = reason === 'set-pass' || reason === 'entry';
    const purposeful = reason === 'transition' || reason === 'escape';
    const hasShot = shot > keep + 0.02;
    const floor = committed ? keep - 0.055 : purposeful ? keep - 0.025 : keep + 0.015;
    if (!urgent && pass.value < floor && !hasShot) continue;
    if (
      candidate.returning &&
      !hasShot &&
      reason !== 'cutter' &&
      reason !== 'transition' &&
      reason !== 'escape' &&
      !urgent
    )
      continue;
    const score = Math.max(pass.value, shot) + (committed ? 0.073 : purposeful ? 0.034 : 0);
    if (!best || score > best.score)
      best = { ...candidate, openArc, score, shot, value: pass.value };
  }
  return best;
}

function moveThrough(e: HoopsLive, p: Player) {
  const route = driveTo(e, p, e.driveLine(p));
  e.dribbleTo(p, route.at[0], route.at[1], p.top * 0.96);
}

function turnCorner(e: HoopsLive, p: Player, side: -1 | 1) {
  e.startDrive(p, side);
  moveThrough(e, p);
}

function hold(e: HoopsLive, p: Player) {
  const [rx, rz] = e.rim(p.team);
  steer(e.floor, p, p.x, p.z, 0, K.heading(rx - p.x, rz - p.z));
}

function bringUp(e: HoopsLive, plan: OffensePlan, p: Player) {
  const here = courtOf(e, p.team, p);
  const ahead = Math.max(8.5, here.x - 2.7);
  const lane = K.clamp(here.z, -4, 4);
  const routes = [-2, 0, 2].map((v) => ({ x: ahead, z: K.clamp(lane + v, -5.4, 5.4) }));
  const opponents = e.team(e.other(p.team));
  let score = -Infinity;
  let goal = routes[1];
  for (const candidate of routes) {
    const floor = onFloor(e, p.team, candidate);
    let nearest = 5;
    for (const defender of opponents) nearest = Math.min(nearest, distance(floor, defender));
    const value = nearest - 0.27 * Math.abs(candidate.z - lane);
    if (value > score) [score, goal] = [value, candidate];
  }
  const final = onFloor(e, p.team, goal);
  const calls = e.st.u.calls[p.team];
  const normal = K.clamp(0.81 + ((calls?.tempo ?? 68) - 68) * 0.012, 0.74, 0.92);
  const speed =
    plan.phase === 'transition' && e.st.poss.push ? 0.96 : calls?.pace === 'milk' ? 0.68 : normal;
  e.dribbleTo(p, final.x, final.z, p.top * speed);
}

function workOnDefender(e: HoopsLive, p: Player, defender: Player, post: boolean) {
  const { tick, ball, drive } = e.st;
  if (p.worked.got !== p.got) p.worked = { got: p.got, shown: [], moves: 0, mind: null };
  const limit = p.skill.handle >= 77 ? 2 : 1;
  if (p.worked.moves >= limit || !K.free(p, MOVES) || !e.inReachOf(p) || p.picked) return false;
  const [rx, rz] = e.rim(p.team);
  const aim = K.heading(rx - p.x, rz - p.z);
  const room = distance(p, defender);
  let move: string;
  if (post && toRim(e, p) < 3.6 && room < 1.45) {
    const [, across] = K.toLocal(defender.x - p.x, defender.z - p.z, aim);
    const side = across > 0 ? -1 : 1;
    move = defender.y >= 0.08 && ball.state === 'held' ? 'up-and-under' : 'post-drop-step';
    if (!lands(e, p, move, side, aim) || !K.start(p, MOVES, move, tick, { dir: side, aim }))
      return false;
    if (ball.state === 'dribble') e.pickUp(p);
  } else if (ball.state === 'held' && room < 2 && toRim(e, p) > 3.25) {
    const [, across] = K.toLocal(defender.x - p.x, defender.z - p.z, p.facing);
    const guard = room < 1.25 ? e.protectHeld(p, defender) : null;
    move = guard?.move ?? 'jab-step';
    const side = guard?.dir ?? (across > 0 ? -1 : 1);
    if (
      p.worked.shown.includes(move) ||
      !lands(e, p, move, side) ||
      !K.start(p, MOVES, move, tick, { dir: side })
    )
      return false;
    p.worked.shown = [...p.worked.shown, move];
  } else if (ball.state === 'dribble' && toRim(e, p) > 3.4 && room < 2.05) {
    const [, shade] = K.toLocal(defender.x - p.x, defender.z - p.z, p.facing);
    const insideHand = (p.dribble?.hand === 'left' ? -1 : 1) * shade > 0;
    move = room < 1.32 || drive >= 0 ? 'retreat-dribble' : insideHand ? 'crossover' : 'hesitation';
    if (p.worked.shown.includes(move) || !lands(e, p, move)) return false;
    const instance = p.instance;
    dribbleMove(e, p, move);
    if (p.instance === instance || p.move !== move) return false;
    if (move === 'hesitation') p.worked.shown = [...p.worked.shown, move];
  } else return false;
  p.worked.moves++;
  p.think = Math.max(p.think, tick + MOVES[move].ticks);
  hold(e, p);
  return true;
}

function startPass(e: HoopsLive, p: Player, choice: Choice, keep: number) {
  e.passWhy = {
    by: p.slot,
    path: choice.reason,
    give: choice.value,
    keep,
    playOn: choice.score,
    used: p.picked,
    noise: 0,
    bonus: choice.score - choice.value,
  };
  return e.pass(p, choice.to);
}

function startShot(
  e: HoopsLive,
  p: Player,
  move: string,
  q: number,
  keep: number,
  path: string,
  others: number[],
) {
  e.shotWhy = { by: p.slot, path, q, keep, also: others, picked: p.picked };
  if (e.shoot(p, move)) return true;
  e.shotWhy = null;
  return false;
}

function handleBall(e: HoopsLive, p: Player, plan: OffensePlan) {
  const s = e.st;
  const tick = s.tick;
  if (s.shot || !e.can(p) || e.winding(p)) return coast(e, p);
  const late = e.clockLeft();
  const home = e.inFront(p.team, p.x);
  const breaking = plan.phase === 'transition' || !home;
  const route = plan.routes[p.slot];
  const handOff = route?.action.do === 'hand-off' && !route.done && setTarget(e, plan, p);
  const clearLane = laneDue(e, p);
  if (clearLane && !p.picked && late > ENDING && s.drive < 0)
    return e.dribbleTo(p, clearLane[0], clearLane[1], p.top);
  if (handOff && !p.picked && late > LATE && distance(p, handOff) < 4.2) {
    if (e.handOff(p, handOff)) return;
    const face = K.heading(handOff.x - p.x, handOff.z - p.z);
    if (distance(p, handOff) > 1.35) return e.dribbleTo(p, handOff.x, handOff.z, 2.1, face);
  }
  const room = separation(e, p);
  const count = e.guardRunsOut(readEvery(p) + 2);
  const trap = s.double?.on === p.slot && s.double.team !== p.team;
  const urgent = late <= ENDING || (p.picked && count);
  const runOut =
    s.period >= 2 &&
    s.shotClock >= s.clock &&
    (s.score[p.team] ?? 0) > (s.score[e.other(p.team)] ?? 0);
  if (runOut && !p.picked && count) return void e.dribble(p);
  if (runOut && room > 1.7) return hold(e, p);
  const driving = s.drive >= 0 && !p.picked;
  const setScreen = s.screens.find(
    (sc) => sc.for === p.slot && sc.kind === 'ball' && sc.set >= 0 && sc.until >= tick,
  );
  const pendingDrive = route?.action.do === 'drive' && !route.done;
  const due = urgent || p.think <= tick;
  if (!due) {
    if (breaking && !p.picked) return bringUp(e, plan, p);
    if (driving) return moveThrough(e, p);
    if (plan.phase === 'entry' && !p.picked && s.ball.state === 'dribble') {
      const goal = route?.points[0];
      if (goal) {
        const to = onFloor(e, p.team, goal);
        return e.dribbleTo(p, to.x, to.z, p.top * 0.65);
      }
    }
    return hold(e, p);
  }
  p.think = tick + Math.max(readEvery(p), PASS_BEAT);
  const keep = e.goingOn(p.team, late);
  const rim = toRim(e, p);
  const canShoot = (home && rim <= 8.75) || late < 2;
  const post = route?.action.do === 'post' && home && rim < 4.2 && room < 1.7;
  let move = e.pickShot(p);
  let q = canShoot ? e.quality(p, move) : NO_PLAY;
  if (post && rim > AT_RIM && late > ENDING) {
    const hook = e.quality(p, 'hook');
    if (hook > q) [move, q] = ['hook', hook];
  }
  const expires = !runOut && late < 2 && e.releaseOf(p, move).t + 0.23 >= late;
  const milk = s.u.calls[p.team]?.pace === 'milk' && late > 10;
  const safeHold = !p.picked && !count && !clearLane;
  const earlyLook = late > 15 && !driving;
  const fast = s.u.calls[p.team]?.pace === 'push' || s.poss.push;
  const elapsed = (tick - plan.since) * TICK;
  const tempo = s.u.calls[p.team]?.tempo ?? 68;
  const entryWindow = (8.25 * 68) / Math.max(tempo, 1);
  const organizing =
    !fast &&
    safeHold &&
    earlyLook &&
    elapsed < entryWindow &&
    (plan.phase === 'entry' || plan.phase === 'set');
  const cushion = earlyLook
    ? fast
      ? 0.065
      : elapsed < 7
        ? 0.16
        : 0.09
    : late > LATE
      ? 0.045
      : -0.06;
  const rimLook = rim <= AT_RIM + 0.65 && room > 1.2;
  // The shot read already prices the gather, fatigue and the defender closing on the release.
  const arcLook = move === 'three' && room >= ARC_ROOM;
  // Let a normal entry develop unless the floor already offers a finish or an open three.
  const margin =
    rimLook && !breaking ? -0.015 : arcLook ? ARC_EDGE : cushion + (organizing ? 0.12 : 0);
  const threshold = keep + (milk ? 0.16 : margin);
  if (
    !runOut &&
    ((expires && canShoot) || q > threshold + 0.13) &&
    startShot(e, p, move, q, keep, expires ? 'clock' : 'clear-shot', [])
  )
    return;

  const pass = bestPass(e, plan, p, keep, urgent || p.picked);
  const passValue = pass?.value ?? NO_PLAY;
  const shotValue = pass?.shot ?? NO_PLAY;
  const passToArcShot = !!pass?.openArc && shotValue > keep + ARC_EDGE;
  let drive = NO_PLAY;
  if (
    !p.picked &&
    home &&
    rim <= 9.8 &&
    (!milk || rim < 3.4) &&
    (!breaking || rim <= 7) &&
    (pendingDrive || setScreen || driving || !safeHold || room > 1.25 || late <= LATE)
  ) {
    drive = e.attackValue(p, null, 0, undefined, Math.max(keep, passValue));
  }

  const passNow =
    pass &&
    (!milk || pass.reason === 'escape' || pass.reason === 'set-pass' || pass.reason === 'entry') &&
    (pass.reason === 'set-pass' ||
      pass.reason === 'entry' ||
      pass.reason === 'transition' ||
      passToArcShot ||
      (pass.reason === 'escape' && (!safeHold || trap || driving || room < 1.2)) ||
      (pass.reason === 'kickout' && (shotValue > threshold || (driving && shotValue > q + 0.04))) ||
      (pass.reason === 'cutter' && (shotValue > keep - 0.03 || passValue > keep + 0.045)) ||
      (pass.reason === 'swing' && (passValue > keep + 0.02 || shotValue > threshold)) ||
      p.picked ||
      (late < LATE && passValue > q));
  const look =
    q > threshold &&
    (!passNow || q >= Math.max(shotValue, passValue - 0.025)) &&
    (q > drive - 0.045 || rimLook || late <= LATE);
  if (
    !runOut &&
    (look || (p.picked && (urgent || q > passValue + 0.07))) &&
    canShoot &&
    startShot(e, p, move, q, keep, driving ? 'finish' : plan.phase, [drive, passValue])
  )
    return;
  if (
    passNow &&
    (passValue > drive - 0.045 ||
      shotValue > threshold ||
      (passToArcShot && shotValue > drive - 0.045) ||
      !safeHold) &&
    startPass(e, p, pass, keep)
  )
    return;

  if (breaking && !p.picked && rim > 5.5) return bringUp(e, plan, p);
  if (driving) {
    if (
      (tick - s.drive) * TICK < 2.65 &&
      !clearLane &&
      ((rim > AT_RIM && drive > keep - 0.14) || (rim > AT_RIM && late < LATE))
    ) {
      return moveThrough(e, p);
    }
    e.later(() => (s.drive = -1));
  } else if (!p.picked && home && !clearLane && (!milk || rim <= 3.4)) {
    const calledSide = route?.action.do === 'drive' && route.action.side * plan.side;
    const screenSide = setScreen ? Math.sign((setScreen.z - p.z) * s.attack[p.team]) : 0;
    const side = (screenSide || calledSide || (courtOf(e, p.team, p).z <= 0 ? 1 : -1)) as -1 | 1;
    const intended = (pendingDrive || setScreen) && drive >= keep - 0.1;
    const driveMargin = organizing ? 0.16 : late > LATE ? 0.04 : -0.13;
    if ((intended || drive > keep + driveMargin) && rim > AT_RIM) {
      if (pendingDrive && route) {
        if (p.job?.at === route.issued) p.job.done = true;
        e.later(() => (route.done = true));
      }
      return turnCorner(e, p, side);
    }
  }
  if (clearLane && !p.picked) return e.dribbleTo(p, clearLane[0], clearLane[1], p.top);
  if (p.picked && pass && startPass(e, p, pass, keep)) return;
  if (
    !runOut &&
    p.picked &&
    canShoot &&
    !clearLane &&
    late < LATE &&
    startShot(e, p, move, q, keep, 'clock', [drive, passValue])
  )
    return;
  if (count && !p.picked) return void e.dribble(p);
  const defender = e.nearestFoe(p);
  if (
    defender &&
    home &&
    !clearLane &&
    !runOut &&
    !milk &&
    late > LATE + 1 &&
    (post || (!pendingDrive && !setScreen && plan.phase !== 'entry')) &&
    workOnDefender(e, p, defender, post)
  )
    return;
  if (plan.phase === 'entry' && !p.picked) {
    const goal = route?.points[0];
    if (goal) {
      const to = onFloor(e, p.team, goal);
      if (distance(p, to) > ALIGNED) return e.dribbleTo(p, to.x, to.z, p.top * 0.67);
    }
  }
  hold(e, p);
}

function moveForScreen(e: HoopsLive, p: Player, sc: Screen) {
  const s = e.st;
  const user = s.players[sc.for];
  if (!user || p.team !== user.team) return hold(e, p);
  if (sc.set >= 0) {
    steer(e.floor, p, sc.x, sc.z, 0.6, p.facing);
    K.start(p, MOVES, 'set-screen', s.tick);
    return;
  }
  const d = e.nearestFoe(user);
  const [rx] = e.rim(p.team);
  const goal = p.job?.to ?? PLACES.top;
  const original = onFloor(e, p.team, goal);
  const side = Math.sign(original.z - user.z) || s.attack[p.team];
  const target = sc.aimed
    ? sc
    : sc.kind !== 'ball'
      ? original
      : {
          x: user.x + ((rx - user.x) / (toRim(e, user) || 1)) * 0.7,
          z: user.z + side * 0.94,
        };
  const face = K.heading(user.x - p.x, user.z - p.z) + K.PI;
  const far = distance(p, target);
  if (!sc.aimed && far <= 1.1)
    e.later(() => Object.assign(sc, { x: target.x, z: target.z, aimed: true }));
  steer(e.floor, p, target.x, target.z, p.top * 0.87, far <= 1.2 ? face : null);
  if (far > 0.63 || K.speedOf(p) > 1.95) return;
  if (!K.start(p, MOVES, 'set-screen', s.tick)) return;
  if (p.job?.act.do === 'screen') p.job.set = s.tick;
  const x = p.x;
  const z = p.z;
  e.later(() => Object.assign(sc, { x, z, aimed: true, set: s.tick, guard: d?.slot ?? NO_PLAYER }));
  if (sc.kind === 'ball') interrupt(e, user);
}

function goToRoute(e: HoopsLive, p: Player, route: Route) {
  const goal = route.points[route.cursor];
  if (!goal) return hold(e, p);
  const at = onFloor(e, p.team, goal);
  const b = e.st.ball;
  const face = distance(p, at) < 1.05 ? K.heading(b.x - p.x, b.z - p.z) : null;
  const moving =
    route.action.do === 'cut' || route.action.do === 'roll' || route.action.do === 'pop';
  const speed = p.top * (moving ? 1 : route.action.do === 'space' ? 0.82 : 0.7);
  if (
    route.action.do === 'cut' &&
    !route.done &&
    distance(p, at) > 1.2 &&
    p.job?.at === route.issued &&
    p.job.set < 0
  ) {
    const [, side] = K.toLocal(at.x - p.x, at.z - p.z, p.facing);
    if (K.start(p, MOVES, 'cut', e.st.tick, { dir: side < 0 ? -1 : 1 })) p.job.set = e.st.tick;
  }
  if (route.action.do === 'post' && route.done) K.start(p, MOVES, 'post-up', e.st.tick);
  steer(e.floor, p, at.x, at.z, speed, face);
}

function withoutBall(e: HoopsLive, p: Player, plan: OffensePlan) {
  const s = e.st;
  const b = s.ball;
  const h = b.controller >= 0 ? s.players[b.controller] : null;
  const receiver = b.state === 'pass' && s.receiver === p.slot;
  const seeking = receiver && b.flight && e.laneLeft(p, (b.flight.arrive - s.tick) * TICK) > 0;
  const clear = seeking ? null : laneDue(e, p);
  if (clear) {
    p.catchWhy = 'lane-out';
    return steer(e.floor, p, clear[0], clear[1], p.top);
  }
  if (e.outside(p)) {
    p.catchWhy = 'step-in';
    const [x, z] = e.inside(p);
    return steer(e.floor, p, x, z, p.top);
  }
  if (receiver) {
    if (!s.passBlind || e.seesPass(p)) {
      p.catchWhy = 'go';
      return goGet(e, p);
    }
    p.catchWhy = 'unseen';
    return holdCourse(e, p);
  }
  if (h && e.winding(h)) return holdCourse(e, p);
  if (s.crash || b.state === 'shot' || b.state === 'rim' || b.state === 'loose')
    return rebound(e, p);
  if (h && plan.outlet === p.slot) {
    const far = distance(p, h);
    const share = far > 3.1 ? 3.1 / far : 1;
    const x = h.x + (p.x - h.x) * share;
    const z = K.clamp(h.z + (p.z - h.z) * share, -6.35, 6.35);
    return steer(e.floor, p, x, z, p.top * 0.88, K.heading(h.x - p.x, h.z - p.z));
  }
  const sc = screenOf(e, p.slot);
  if (sc && p.job?.act.do === 'screen') return moveForScreen(e, p, sc);
  const hj = h && plan.routes[h.slot];
  if (
    hj?.action.do === 'hand-off' &&
    !hj.done &&
    hj.action.to === p.spot &&
    h &&
    distance(h, p) < 5
  ) {
    const [x, z] = K.toWorld(h.x, h.z, h.facing, 0.9, 0);
    return steer(e.floor, p, x, z, p.top * 0.65, h.facing + K.PI);
  }
  let route = plan.routes[p.slot];
  const override =
    p.job?.act.do === 'cut' && p.job.to && !p.job.done && p.job.at !== route?.issued ? p.job : null;
  if (override?.to) {
    const manual: Route = {
      action: override.act,
      points: [override.to],
      cursor: 0,
      issued: override.at,
      ready: true,
      done: distance(p, onFloor(e, p.team, override.to)) < ARRIVED,
    };
    if (manual.done) override.done = true;
    route = manual;
  }
  if (route?.points.length) return goToRoute(e, p, route);
  const home = onFloor(e, p.team, p.home);
  return steer(e.floor, p, home.x, home.z, p.top * 0.77, K.heading(b.x - p.x, b.z - p.z));
}

export function playOffense(e: HoopsLive, p: Player, busy: boolean, plan: OffensePlan) {
  if (busy) return coast(e, p);
  const b = e.st.ball;
  if (b.controller === p.slot || b.holder === p.slot) return handleBall(e, p, plan);
  return withoutBall(e, p, plan);
}
