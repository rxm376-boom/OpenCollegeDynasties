// What the ratings sim reads of the playbook: one summary per play and per defensive call, worked
// out from the assignments in `plays/` (who runs which route, who pulls, who reads whom, who
// drops where). The live engine runs the assignments themselves, so both engines call from one
// playbook.
import type {
  BlockRule,
  DefenseAssignment,
  LiveCall,
  LivePlay,
  OffenseAssignment,
  OffenseSpot,
  Route,
} from './live/football';
import {
  DEFENSE_CALLS,
  FORMATION,
  FRONT,
  OFFENSE_PLAYS,
  OFFENSE_SHEETS,
  PASS,
  PRESSURE,
  RUN,
  SHORT_YARDAGE,
  SPECIAL,
} from './plays';

/** A receiver's job as the sim reads it: where his route goes and how deep. */
export type RouteAssignment = {
  name: string;
  lane: 'inside' | 'outside' | 'seam';
  depth: number;
  crossing?: boolean;
  screen?: boolean;
  /** WR, TE or RB: the roster position lined up there. */
  position: string;
};

export type Play = {
  id: string;
  /** Formation and call ("Gun Trips Stick"). */
  name: string;
  /** The call alone ("Stick"). */
  call: string;
  family: string;
  /** Concept or scheme id, shared by every formation it is called from. */
  concept: string;
  personnel: string;
  formation: string;
  formationId: string;
  kind: 'run' | 'pass' | 'special';
  depth: number;
  side: number;
  complexity: number;
  protection: number;
  /** Share of a run's carries the quarterback keeps. */
  keep: number;
  /** Who takes the ball on a run: a back, the quarterback, or a receiver on a sweep. */
  carrier?: 'QB' | 'RB' | 'WR' | 'TE';
  /** Players on the field by roster position. */
  groups: { RB: number; WR: number; TE: number };
  /** The routes, first read first. */
  targets: RouteAssignment[];
  /** The systems whose call sheet has it, with how often each calls it. */
  systems: Partial<Record<string, number>>;
  /** Saved for short yardage, or for the last play of a half. */
  use?: 'short-yardage' | 'last-play';
};

export type Defense = {
  id: string;
  name: string;
  /** The coverage or pressure alone ("Cover 3 Sky"), shown under its front. */
  call: string;
  family: string;
  personnel: string;
  /** The front's name ("4-2-5 Over"). */
  formation: string;
  front: string;
  coverageId: string;
  pressure?: string;
  structure: LiveCall['structure'];
  kind: 'special';
  depth: number;
  side: number;
  complexity: number;
  /** Defenders committed to a run gap or the alley at the snap. */
  box: number;
  rush: number;
  coverage: 'man' | 'zone';
  /** Deep defenders after the snap. */
  shell: number;
  /** Safeties shown deep before the snap. */
  look: 1 | 2;
  contain: boolean;
  /** How the coverage plays a route (`passing-matchups.ts`). */
  window: {
    base:
      | 'cover-1'
      | 'two-man'
      | 'zero'
      | 'cover-2'
      | 'cover-3'
      | 'quarters'
      | 'fire-zone'
      | 'contain'
      | 'prevent'
      | 'goal-line';
    press: boolean;
    seamCarry: boolean;
    hookSafety: boolean;
    droppedLineman: boolean;
    cornerBlitz: boolean;
  };
  groups: { DL: number; LB: number; CB: number; S: number };
  systems: Partial<Record<string, number>>;
};

// ---------------------------------------------------------------------------------------------
// Offense

const BLOCK_COST: Partial<Record<BlockRule, number>> = {
  zone: 2,
  combo: 3,
  double: 3,
  reach: 5,
  scoop: 5,
  cutoff: 2,
  hinge: 2,
  down: 1,
  back: 1,
  base: 1,
  'pull-kick': 15,
  'pull-wrap': 15,
  'pull-lead': 12,
  trap: 15,
  'kick-out': 6,
  kick: 6,
  wham: 8,
  arc: 5,
  insert: 3,
  lead: 3,
  pin: 4,
  climb: 2,
  crack: 5,
  seal: 3,
};
const OPTION_COST = {
  'zone-read': 18,
  midline: 20,
  veer: 22,
  triple: 32,
  speed: 15,
  load: 18,
  'power-read': 20,
  shovel: 20,
};
const READ_COST = {
  'bang-bounce-bend': 2,
  'press-cut': 4,
  follow: 2,
  downhill: 0,
  bounce: 2,
  lane: 3,
};

/** Where a route ends, across the field, for a receiver lined up at z. */
function endZ(z: number, r: Route, toward: 1 | -1) {
  const out = Math.abs(z) < 1 ? toward : Math.sign(z);
  return z + out * r.legs[r.legs.length - 1].to.z;
}
function lane(z: number, r: Route, toward: 1 | -1): RouteAssignment['lane'] {
  const out = Math.abs(z) < 1 ? toward : Math.sign(z),
    last = r.legs[r.legs.length - 1].to;
  if (last.z * 1 > 1.5) return 'outside';
  if (r.depth >= 15 && Math.abs(last.z) <= 2 && Math.abs(z) < 11) return 'seam';
  if (last.z < -1.5) return 'inside';
  return Math.abs(z + out * last.z) > 11 ? 'outside' : 'inside';
}

function routes(p: LivePlay): RouteAssignment[] {
  const qb = p.assignments.QB,
    reads: OffenseSpot[] = qb && (qb.do === 'pass' || qb.do === 'rpo') ? qb.reads : [],
    runners = (Object.entries(p.assignments) as [OffenseSpot, OffenseAssignment][]).filter(
      ([, a]) => a.do === 'route',
    ),
    order = [...reads, ...runners.map(([s]) => s).filter((s) => !reads.includes(s))];
  return order
    .map((s) => {
      const a = p.assignments[s];
      if (!a || a.do !== 'route') return null;
      const at = p.formation.players.find((x) => x.spot === s)!,
        toward = a.toward === 'weak' ? -1 : 1,
        r = a.route,
        last = r.legs[r.legs.length - 1].to;
      return {
        name: r.name.toLowerCase(),
        lane: lane(at.at.z, r, toward),
        depth: r.depth,
        ...(last.z < -9 ? { crossing: true } : {}),
        ...(r.depth < 0 ? { screen: true } : {}),
        position: at.position,
      } as RouteAssignment;
    })
    .filter((x): x is RouteAssignment => !!x);
}

function summarize(p: LivePlay): Play {
  const f = p.formation,
    concept = p.concept.replace(/-weak$/, ''),
    run = RUN[concept],
    pass = PASS[concept],
    a = p.assignments,
    list = Object.entries(a) as [OffenseSpot, OffenseAssignment][],
    qb = a.QB,
    groups = { RB: 0, WR: 0, TE: 0 };
  for (const x of f.players) if (x.position in groups) groups[x.position as keyof typeof groups]++;
  const base = {
    id: p.id,
    name: p.name,
    call: p.call,
    concept: p.concept,
    personnel: f.personnel,
    formation: f.name,
    formationId: f.id,
    groups,
    systems: p.systems,
    ...(SHORT_YARDAGE.has(f.id) ? { use: 'short-yardage' as const } : {}),
  };
  if (qb?.do === 'kneel' || qb?.do === 'spike')
    return {
      ...base,
      family: qb.do,
      kind: 'special',
      depth: 0,
      side: 0,
      complexity: 0,
      protection: 0,
      keep: 0,
      targets: [],
    };
  let complexity = 10;
  for (const [, x] of list) {
    if (x.do === 'block') complexity += BLOCK_COST[x.rule] ?? 0;
    if (x.do === 'carry') {
      complexity += READ_COST[x.read] + (x.motion ? 5 : 0);
    }
    if (x.do === 'option') complexity += OPTION_COST[x.kind];
    if (x.do === 'route') {
      const r = x.route;
      complexity +=
        (r.vsMan || r.vsZone ? 4 : 0) +
        (r.vsTwoHigh || r.vsPress ? 2 : 0) +
        (r.depth >= 15 ? 3 : 0) +
        (x.hot ? 2 : 0);
    }
    if (x.do === 'pass')
      complexity +=
        x.reads.length * 5 +
        (x.fake ? 10 : 0) +
        (x.launch !== 'pocket' ? 6 : 0) +
        (x.key ? 4 : 0) +
        (x.choose ? 5 : 0);
    if (x.do === 'rpo') complexity += 18 + x.reads.length * 3 - (x.presnap ? 8 : 0);
    if (x.do === 'protect' && x.rule === 'screen-set') complexity += 2;
  }
  if (run) {
    const ball = qb?.do === 'hand' ? qb.to : qb?.do === 'option' ? qb.give : 'QB',
      carry = list.find(([s]) => s === ball);
    const aim = (carry?.[1] as Extract<OffenseAssignment, { do: 'carry' }> | undefined)?.aim ?? {
        x: 1,
        z: 0,
      },
      side = Math.abs(aim.z) < 2.4 ? 0 : Math.sign(aim.z);
    return {
      ...base,
      family: run.family,
      kind: 'run',
      carrier: (f.players.find((x) => x.spot === ball)?.position ?? 'RB') as Play['carrier'],
      depth: 2 + Math.floor(Math.abs(aim.z) / 5),
      side,
      complexity: Math.round(complexity * 1.1),
      protection: 0,
      keep: run.keep,
      targets: [],
    };
  }
  const targets = routes(p),
    reads = qb && (qb.do === 'pass' || qb.do === 'rpo') ? qb.reads : [],
    weights = [0.5, 0.3, 0.2].slice(0, Math.max(1, reads.length)),
    wsum = weights.reduce((n, w) => n + w, 0);
  let depth = 0,
    lean = 0;
  reads.forEach((s, i) => {
    const x = a[s];
    if (!x || x.do !== 'route' || i > 2) return;
    const at = f.players.find((y) => y.spot === s)!;
    depth += (weights[i] / wsum) * x.route.depth;
    lean += (weights[i] / wsum) * Math.sign(endZ(at.at.z, x.route, x.toward === 'weak' ? -1 : 1));
  });
  const protection = list.filter(
    ([s, x]) =>
      x.do === 'protect' &&
      x.check === 'stay' &&
      f.players.find((y) => y.spot === s)?.position !== 'OL',
  ).length;
  return {
    ...base,
    family: pass?.family ?? 'quick',
    kind: 'pass',
    depth: Math.round(depth),
    side: Math.abs(lean) < 0.25 ? 0 : Math.sign(lean),
    complexity: Math.round(complexity),
    protection,
    keep: 0,
    targets,
    ...(pass?.when === 'last-play' ? { use: 'last-play' as const } : {}),
  };
}

/** The kicking plays the sim calls on fourth down. */
function special(id: string, family: string, formation: string): Play {
  const u = SPECIAL[id];
  return {
    id,
    name: u.name === 'Spread Punt' ? 'Punt' : u.name,
    call: u.name,
    family,
    concept: id,
    personnel: 'ST',
    formation,
    formationId: u.unit,
    kind: 'special',
    depth: 0,
    side: 0,
    complexity: 0,
    protection: 0,
    keep: 0,
    groups: { RB: 0, WR: 0, TE: 0 },
    targets: [],
    // on every sheet, called by the situation rather than by weight
    systems: Object.fromEntries(Object.keys(OFFENSE_SHEETS).map((s) => [s, 0])),
  };
}

// ---------------------------------------------------------------------------------------------
// Defense

const DEEP_ZONES = ['deep-half', 'deep-third', 'deep-quarter', 'deep-middle'];
function summarizeCall(c: LiveCall): Defense {
  const list = Object.entries(c.assignments) as [string, DefenseAssignment][],
    rush = list.filter(([, x]) => (x.do === 'rush' && !x.drop) || x.do === 'blitz').length,
    deep = list.filter(([, x]) => x.do === 'zone' && DEEP_ZONES.includes(x.zone)).length,
    coverers = list.filter(
      ([, x]) => x.do === 'man' || (x.do === 'zone' && !DEEP_ZONES.includes(x.zone)),
    ),
    manCount = coverers.filter(([, x]) => x.do === 'man').length,
    man = manCount * 2 >= coverers.length,
    spy = list.some(([, x]) => x.do === 'spy'),
    // the box: defenders standing inside it at the snap (tackle box and a step outside the end,
    // seven and a half yards deep), plus pressure coming into it from outside
    inBox = (at: { x: number; z: number }) => at.x <= 7.5 && Math.abs(at.z) <= 5.5,
    box = c.players.filter(
      (x) => inBox(x.at) || c.assignments[x.spot as keyof typeof c.assignments]?.do === 'blitz',
    ).length,
    look = Math.min(
      2,
      Math.max(1, c.players.filter((p) => p.position === 'S' && p.at.x >= 9).length),
    ) as 1 | 2,
    p = c.pressure ? PRESSURE[c.pressure] : undefined,
    groups = { DL: 0, LB: 0, CB: 0, S: 0 };
  for (const x of c.players) if (x.position in groups) groups[x.position as keyof typeof groups]++;
  const family =
    c.structure === 'goal-line'
      ? 'goal-line'
      : c.structure === 'prevent'
        ? 'prevent'
        : spy
          ? 'contain'
          : p && p.kind !== 'stunt'
            ? 'pressure'
            : man
              ? 'man'
              : 'zone';
  const zones = list
      .filter(([, x]) => x.do === 'zone')
      .map(([, x]) => (x as { zone: string }).zone),
    count = (z: string) => zones.filter((x) => x === z).length,
    base: Defense['window']['base'] =
      c.structure === 'goal-line'
        ? 'goal-line'
        : c.structure === 'prevent'
          ? 'prevent'
          : spy
            ? 'contain'
            : man && deep === 0
              ? 'zero'
              : p && (p.kind === 'fire-zone' || p.kind === 'sim')
                ? 'fire-zone'
                : man
                  ? deep >= 2
                    ? 'two-man'
                    : 'cover-1'
                  : count('deep-quarter') >= 2
                    ? 'quarters'
                    : count('deep-half') >= 2
                      ? 'cover-2'
                      : 'cover-3';
  const corners = list.filter(([s]) => s === 'LC' || s === 'RC').map(([, x]) => x);
  return {
    id: c.id,
    name: c.name,
    call: c.name.slice(FRONT[c.front].name.length + 1),
    family,
    personnel: c.personnel,
    formation: FRONT[c.front].name,
    front: c.front,
    coverageId: c.coverage,
    ...(c.pressure ? { pressure: c.pressure } : {}),
    structure: c.structure,
    kind: 'special',
    depth: 0,
    side: 0,
    complexity:
      25 +
      list.reduce(
        (n, [, x]) =>
          n +
          (x.do === 'zone' ? (x.match?.length ?? 0) * 3 : 0) +
          (x.do === 'blitz' ? 6 : 0) +
          (x.do === 'rush' && (x.loop || x.drop) ? 5 : 0) +
          (x.do === 'man' ? 2 : 0),
        0,
      ),
    box,
    rush,
    coverage: man ? 'man' : 'zone',
    shell: deep,
    look,
    contain: spy,
    window: {
      base,
      press: corners.some((x) => x.do === 'man' && x.technique === 'press'),
      seamCarry:
        list.some(
          ([, x]) =>
            x.do === 'zone' &&
            !!x.match?.some((m) => m.vertical === 'carry') &&
            !DEEP_ZONES.includes(x.zone),
        ) || count('deep-hole') > 0,
      hookSafety: list.some(
        ([s, x]) =>
          (s === 'SS' || s === 'FS') &&
          x.do === 'zone' &&
          (x.zone === 'hook-curl' || x.zone === 'robber'),
      ),
      droppedLineman: list.some(([, x]) => x.do === 'rush' && !!x.drop),
      cornerBlitz: corners.some((x) => x.do === 'blitz'),
    },
    groups,
    systems: c.systems,
  };
}

export const FOOTBALL_PLAYS: Play[] = [
  ...OFFENSE_PLAYS.map(summarize),
  special('punt', 'punt', 'Punt'),
  special('field-goal', 'field-goal', 'Field Goal'),
  special('fake-punt', 'fake', 'Punt'),
  special('fake-field-goal', 'fake', 'Field Goal'),
];
export const FOOTBALL_DEFENSE: Defense[] = DEFENSE_CALLS.map(summarizeCall);

const PLAY_BY_ID = new Map(FOOTBALL_PLAYS.map((p) => [p.id, p])),
  PLAY_BY_NAME = new Map(FOOTBALL_PLAYS.map((p) => [p.name, p])),
  CALL_BY_ID = new Map(FOOTBALL_DEFENSE.map((p) => [p.id, p])),
  CALL_BY_NAME = new Map(FOOTBALL_DEFENSE.map((p) => [p.name, p]));
/** A play by id or by the name a game event recorded. */
export const playOf = (key: string | undefined) =>
  key ? (PLAY_BY_ID.get(key) ?? PLAY_BY_NAME.get(key)) : undefined;
/** A defensive call by id or by the name a game event recorded. */
export const callOf = (key: string | undefined) =>
  key ? (CALL_BY_ID.get(key) ?? CALL_BY_NAME.get(key)) : undefined;
/** The full play with every assignment, for the live engine and the call sheet's drawings. */
const LIVE_PLAY = new Map(OFFENSE_PLAYS.map((p) => [p.id, p])),
  LIVE_CALL = new Map(DEFENSE_CALLS.map((c) => [c.id, c]));
export const livePlay = (id: string) => LIVE_PLAY.get(id);
export const liveCall = (id: string) => LIVE_CALL.get(id);
/** A system's call sheet. */
export const playsFor = (system: string) =>
  FOOTBALL_PLAYS.filter((p) => p.systems[system] !== undefined);
export const callsFor = (system: string) =>
  FOOTBALL_DEFENSE.filter((c) => c.systems[system] !== undefined);
export { FORMATION };
