import type { World, Player, Recruit } from './engine';
import { POSITIONS, roster, seeded } from './engine';
import { FBS_ROSTER_LIMIT } from './divisions';
import * as RT from './ratings';
import { staffOf } from './staff';

export const OFFENSE_SYSTEMS = [
  {
    id: 'balanced',
    label: 'Balanced / pro',
    description:
      'Multiple personnel, inside run and play action; balanced protection and receiving roles.',
  },
  {
    id: 'spread',
    label: 'Spread',
    description:
      'Space, tempo, zone runs and quick-to-intermediate passing; mobile quarterbacks and versatile receivers.',
  },
  {
    id: 'air-raid',
    label: 'Air raid',
    description:
      'Pass-first spacing, crossing routes and vertical stretches; accuracy, protection and receiver separation.',
  },
  {
    id: 'power',
    label: 'Power',
    description:
      'Gap runs and heavier personnel; blocking, strength, downhill runners and complementary play action.',
  },
  {
    id: 'option',
    label: 'Option',
    description:
      'Quarterback run reads and perimeter stress; mobility, vision and blocking carry extra importance.',
  },
] as const;
export const DEFENSE_SYSTEMS = [
  {
    id: 'even',
    label: 'Even front',
    description:
      'Four-down structure; defensive line run control and edge rush with flexible coverage.',
  },
  {
    id: 'odd',
    label: 'Odd front',
    description:
      'Three-down structure; strong interior anchors and versatile linebackers supporting pressure disguise.',
  },
  {
    id: 'nickel',
    label: 'Nickel',
    description:
      'Extra defensive back; coverage and space tackling prioritized against spread personnel.',
  },
] as const;
export type OffenseSystem = (typeof OFFENSE_SYSTEMS)[number]['id'];
/**
 * How common each offense is among head coaches, as in college football: most run spread or a
 * pro style, a few run the air raid or a power game, and only a handful run the option.
 */
const OFFENSE_SHARE: Record<OffenseSystem, number> = {
  balanced: 0.27,
  spread: 0.36,
  'air-raid': 0.15,
  power: 0.17,
  option: 0.05,
};
/** The offense a coach runs, from one uniform draw in [0, 1). */
export function offenseFor(x: number): OffenseSystem {
  let sum = 0;
  for (const o of OFFENSE_SYSTEMS) {
    sum += OFFENSE_SHARE[o.id];
    if (x < sum) return o.id;
  }
  return 'spread';
}
export type DefenseSystem = (typeof DEFENSE_SYSTEMS)[number]['id'];
export type TeamScheme = {
  offense: OffenseSystem;
  defense: DefenseSystem;
  runRate: number;
  tempo: 'slow' | 'normal' | 'hurry';
  aggression: number;
  pressure: number;
  rotation: number;
  practice: 'balanced' | 'offense' | 'defense';
  familiarity: Record<string, number>;
  learnedWeek: string;
  coachOffense: OffenseSystem;
  coachDefense: DefenseSystem;
  coachName?: string;
  coverage?: 'mixed' | 'man' | 'zone';
  depth?: Record<string, string[]>;
};
export type FootballSystems = { version: 1; teams: Record<string, TeamScheme> };
type FootballWorld = World & { football?: FootballSystems };
const cap = (n: number, a = 0, b = 100) => Math.max(a, Math.min(b, n));
const offenses = OFFENSE_SYSTEMS.map((x) => x.id),
  defenses = DEFENSE_SYSTEMS.map((x) => x.id);
const offensive = new Set(['QB', 'RB', 'WR', 'TE', 'OL']);
/**
 * What each system asks more (above 1) or less (below 1) of a position's ratings, on top of what
 * the position always needs. An air raid wants deep accuracy and route running; an option
 * offense wants a quarterback who runs and linemen who drive block.
 */
type Emphasis = Partial<Record<RT.RatingKey, number>>;
const OFFENSE_EMPHASIS: Record<OffenseSystem, Record<string, Emphasis>> = {
  balanced: {
    QB: { AWR: 1.3, MAC: 1.2, TOR: 0.8 },
    RB: { VIS: 1.3, BTK: 1.2, CTH: 1.2 },
    WR: { RTE: 1.3, CIT: 1.2, RBK: 1.2 },
    TE: { CTH: 1.2, RBK: 1.2, PBK: 1.2 },
    OL: { PBK: 1.15, RBK: 1.15, AWR: 1.2 },
  },
  spread: {
    QB: { SAC: 1.4, TOR: 1.4, SPD: 1.5, DAC: 0.8 },
    RB: { SPD: 1.3, AGI: 1.3, ELU: 1.3, STR: 0.6 },
    WR: { SPD: 1.3, AGI: 1.3, RTE: 1.2, RBK: 0.6 },
    TE: { CTH: 1.4, RTE: 1.4, SPD: 1.3, RBK: 0.7 },
    OL: { PBK: 1.3, AGI: 1.5, STR: 0.8 },
  },
  'air-raid': {
    QB: { DAC: 1.5, MAC: 1.4, THP: 1.3, AWR: 1.2, TOR: 0.6, SPD: 0.4 },
    RB: { CTH: 2, PBK: 1.6, BTK: 0.6, STR: 0.5 },
    WR: { RTE: 1.4, CTH: 1.3, SPD: 1.2, RBK: 0.4 },
    TE: { CTH: 1.5, RTE: 1.5, RBK: 0.5 },
    OL: { PBK: 1.6, RBK: 0.5, AWR: 1.2 },
  },
  power: {
    QB: { THP: 1.3, AWR: 1.3, MAC: 1.2, SPD: 0.4, TOR: 0.6 },
    RB: { BTK: 1.5, STR: 1.8, VIS: 1.2, ELU: 0.7, CTH: 0.6 },
    WR: { RBK: 2.2, CIT: 1.3, SPD: 0.8 },
    TE: { RBK: 1.6, STR: 1.3, RTE: 0.6 },
    OL: { RBK: 1.6, STR: 1.3, PBK: 0.6 },
  },
  option: {
    QB: { SPD: 2.5, TOR: 1.6, ELU: 2, BSC: 2, DAC: 0.5, THP: 0.7 },
    RB: { SPD: 1.3, VIS: 1.4, BSC: 1.4, CTH: 0.4 },
    WR: { RBK: 2.5, SPD: 1.2, RTE: 0.6 },
    TE: { RBK: 1.7, STR: 1.3, CTH: 0.6 },
    OL: { RBK: 1.6, AGI: 1.4, PBK: 0.5 },
  },
};
const DEFENSE_EMPHASIS: Record<DefenseSystem, Record<string, Emphasis>> = {
  even: {
    DL: { PRS: 1.3, ACC: 1.3, BSH: 1 },
    LB: { PUR: 1.2, TAK: 1.2, ZCV: 1.1 },
    CB: { ZCV: 1.2, MCV: 1, PRC: 1.2 },
    S: { ZCV: 1.2, TAK: 1.2 },
  },
  odd: {
    DL: { BSH: 1.4, STR: 1.5, PRS: 0.7 },
    LB: { PRS: 2, BSH: 1.3, PRC: 1.2 },
    CB: { MCV: 1.3, SPD: 1.1 },
    S: { TAK: 1.3, PUR: 1.2 },
  },
  nickel: {
    DL: { PRS: 1.5, ACC: 1.4, STR: 0.7 },
    LB: { ZCV: 1.6, MCV: 1.5, SPD: 1.3, BSH: 0.6 },
    CB: { MCV: 1.3, ZCV: 1.2, SPD: 1.2 },
    S: { ZCV: 1.3, MCV: 1.3, SPD: 1.2 },
  },
};
const emphasisCache = new Map<string, number[]>();
/**
 * What a system weighs in a position's ratings, as a share of the whole (adding up to 1, like
 * the position's own weights): the position's weights reshaped by the system.
 */
function emphasisFor(position: string, extra: Emphasis | undefined) {
  const key = position + JSON.stringify(extra ?? {}),
    known = emphasisCache.get(key);
  if (known) return known;
  const weights = RT.weightsOf(position),
    raw = weights.map((x, i) => x * (extra?.[RT.FOOTBALL_RATINGS[i][0]] ?? 1)),
    total = raw.reduce((n, x) => n + x, 0) || 1,
    out = raw.map((x) => x / total);
  emphasisCache.set(key, out);
  return out;
}
/** How much the school's current systems weigh each of a position's ratings (adds up to 1). */
export function schemeEmphasis(w: World, school: string, position: string) {
  if (position === 'K' || position === 'P') return RT.weightsOf(position);
  const plan = teamScheme(w, school);
  return emphasisFor(
    position,
    offensive.has(position)
      ? OFFENSE_EMPHASIS[plan.offense][position]
      : DEFENSE_EMPHASIS[plan.defense][position],
  );
}
export function coachBackground(w: World, school: string) {
  const s = w.schools.find((s) => s.name === school);
  if (!s) throw Error('Unknown school.');
  const r = seeded(w.seed + ':coach-systems:' + s.coach.name);
  return {
    offense: offenseFor(r()),
    defense: defenses[Math.floor(r() * defenses.length)],
    name: s.coach.name,
  };
}
function defaultScheme(w: World, school: string): TeamScheme {
  const coach = coachBackground(w, school),
    r = seeded(w.seed + ':systems:' + school),
    familiarity: Record<string, number> = {};
  for (const id of [...offenses, ...defenses])
    familiarity[id] = id === coach.offense || id === coach.defense ? 75 : 35 + Math.floor(r() * 15);
  return {
    offense: coach.offense,
    defense: coach.defense,
    runRate:
      coach.offense === 'power'
        ? 63
        : coach.offense === 'option'
          ? 72
          : coach.offense === 'air-raid'
            ? 33
            : coach.offense === 'spread'
              ? 46
              : 48,
    tempo:
      coach.offense === 'air-raid' || coach.offense === 'spread'
        ? 'hurry'
        : coach.offense === 'power'
          ? 'slow'
          : 'normal',
    aggression: 42 + Math.floor(r() * 25),
    pressure: 28 + Math.floor(r() * 24),
    rotation: 25 + Math.floor(r() * 20),
    practice: 'balanced',
    familiarity,
    learnedWeek: w.year + ':' + w.week,
    coachOffense: coach.offense,
    coachDefense: coach.defense,
    coachName: coach.name,
    coverage: 'mixed',
    depth: {},
  };
}
export function teamScheme(w: World, school = w.user): TeamScheme {
  return (w as FootballWorld).football?.teams[school] || defaultScheme(w, school);
}
/**
 * A redshirt sits out during the playing season. After the season is archived the
 * redshirt flag only marks a used redshirt until departures clear it, so returning players keep
 * their place in the saved depth preferences through the offseason.
 */
export function footballDepthEligible(w: World, p: Player) {
  return (
    !p.redshirt ||
    !['regular', 'early', 'championship', 'playoff'].includes(w.phase) ||
    w.history.some((h) => h.year === w.year)
  );
}

/** Named players lead in chart order. Unlisted players compete on overall, with stable ties. */
export function byDepthPreference(order: readonly string[]) {
  return (a: { id: string; ability: number }, b: { id: string; ability: number }) => {
    const ai = order.indexOf(a.id),
      bi = order.indexOf(b.id);
    return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi) || b.ability - a.ability;
  };
}
export function footballDepthChart(w: World, position: string, school = w.user) {
  return roster(w, school)
    .filter((p) => p.position === position && footballDepthEligible(w, p))
    .sort(byDepthPreference(w.football?.teams[school]?.depth?.[position] ?? []));
}

function checkDepthOrder(
  w: World,
  school: string,
  position: string,
  ids: unknown,
): asserts ids is string[] {
  if (!POSITIONS.includes(position) || !Array.isArray(ids) || ids.length > FBS_ROSTER_LIMIT)
    throw Error('Choose a valid depth chart for this position.');
  const eligible = new Set(
    roster(w, school)
      .filter((p) => p.position === position && footballDepthEligible(w, p))
      .map((p) => p.id),
  );
  if (new Set(ids).size !== ids.length || ids.some((id) => !eligible.has(id)))
    throw Error('Depth preferences must contain eligible players at their position.');
}

/** Change just this position, preserving every other unit and the rest of the game plan. */
export function setFootballDepth(w: World, position: string, ids: unknown) {
  checkDepthOrder(w, w.user, position, ids);
  const plan = w.football?.teams[w.user] ?? initializeSchemes(w).teams[w.user];
  const depth = (plan.depth ??= {});
  if (ids.length) depth[position] = ids.slice();
  else delete depth[position];
}
export function initializeSchemes(w: World) {
  const f = ((w as FootballWorld).football ??= { version: 1, teams: {} }),
    byId = new Map(w.players.map((p) => [p.id, p]));
  for (const s of w.schools) {
    if (!f.teams[s.name]) f.teams[s.name] = defaultScheme(w, s.name);
    const plan = f.teams[s.name];
    plan.coverage ??= 'mixed';
    plan.depth ??= {};
    for (const [pos, ids] of Object.entries(plan.depth))
      plan.depth[pos] = ids.filter((id) => {
        const p = byId.get(id);
        return !!p && p.school === s.name && p.position === pos && footballDepthEligible(w, p);
      });
  }
  syncSchemeCoaches(w);
  return f;
}
/** Keeps each scheme's coach background on its school's current head coach. */
export function syncSchemeCoaches(w: World) {
  const teams = (w as FootballWorld).football?.teams;
  if (!teams) return;
  for (const s of w.schools) {
    const plan = teams[s.name];
    if (!plan || plan.coachName === s.coach.name) continue;
    const coach = coachBackground(w, s.name);
    plan.coachName = coach.name;
    plan.coachOffense = coach.offense;
    plan.coachDefense = coach.defense;
  }
}
export function applyScheme(w: World, school: string, patch: Partial<TeamScheme>) {
  const f = initializeSchemes(w),
    p = f.teams[school];
  if (!p) throw Error('Unknown school.');
  const allowed = [
    'offense',
    'defense',
    'runRate',
    'tempo',
    'aggression',
    'pressure',
    'rotation',
    'practice',
    'coverage',
    'depth',
  ];
  if (!patch || typeof patch !== 'object' || Object.keys(patch).some((k) => !allowed.includes(k)))
    throw Error('Choose valid game-plan settings.');
  const next = { ...p, ...patch };
  if (
    !offenses.includes(next.offense) ||
    !defenses.includes(next.defense) ||
    !['slow', 'normal', 'hurry'].includes(next.tempo) ||
    !['balanced', 'offense', 'defense'].includes(next.practice) ||
    !['mixed', 'man', 'zone'].includes(next.coverage || 'mixed') ||
    ['runRate', 'aggression', 'pressure', 'rotation'].some(
      (k) =>
        !Number.isInteger(next[k as keyof TeamScheme]) ||
        Number(next[k as keyof TeamScheme]) < 0 ||
        Number(next[k as keyof TeamScheme]) > 100,
    )
  )
    throw Error('Choose valid game-plan settings.');
  if (patch.depth)
    for (const [position, ids] of Object.entries(patch.depth))
      checkDepthOrder(w, school, position, ids);
  f.teams[school] = next;
  return next;
}
export function advancePractice(w: World) {
  const f = initializeSchemes(w),
    stamp = w.year + ':' + w.week;
  for (const s of w.schools) {
    const p = f.teams[s.name];
    if (p.learnedWeek === stamp) continue;
    const [year, week] = p.learnedWeek.split(':').map(Number),
      elapsed = year === w.year ? cap(w.week - week, 0, 24) : 1,
      teaching = cap((s.attributes.development * 0.6 + s.attributes.coaching * 0.4) / 100, 0.25, 1),
      gain = elapsed * teaching * 1.65;
    const staff = staffOf(w, s.name);
    for (const [side, id, coach, coordinator] of [
      ['offense', p.offense, p.coachOffense, staff.OC?.offense],
      ['defense', p.defense, p.coachDefense, staff.DC?.defense],
    ] as const) {
      const focus = p.practice === 'balanced' ? 1 : p.practice === side ? 1.45 : 0.55,
        // A coordinator who has run this system teaches it fastest, more so beside a head coach who has too.
        known = (id === coach ? 1 : 0) + (id === coordinator ? 1 : 0),
        pace = known === 2 ? 1.25 : known === 1 ? 1.1 : 0.85;
      p.familiarity[id] =
        Math.round(cap((p.familiarity[id] ?? 35) + gain * focus * pace, 0, 98) * 10) / 10;
    }
    p.learnedWeek = stamp;
  }
  return f;
}
/** A player's or prospect's ratings, and a typical player's of his position, overall and build
 * (his size counts on its own below). */
function ratingsFor(p: Player | Recruit) {
  const values = p.ratings,
    weight = p.weight ?? ('player' in p ? p.player?.weight : undefined);
  return { values, typical: RT.typical(p.position, RT.overall(p.position, values), weight) };
}
export function schemeFit(w: World, p: Player | Recruit, school = w.user) {
  const plan = teamScheme(w, school),
    attack = offensive.has(p.position),
    system = attack ? plan.offense : plan.defense,
    familiarity = plan.familiarity[system] ?? 35,
    coordinator = staffOf(w, school)[attack ? 'OC' : 'DC'],
    coachFit =
      system === (attack ? plan.coachOffense : plan.coachDefense) ||
      system === (attack ? coordinator?.offense : coordinator?.defense)
        ? 95
        : system === 'balanced'
          ? 75
          : 58;
  if (['K', 'P'].includes(p.position))
    return {
      score: 75,
      role: p.position === 'K' ? 'Placekicker' : 'Punter',
      reasons: ['Specialist execution is shared across systems'],
      coachFit: 85,
      familiarity: 90,
    };
  const { values, typical } = ratingsFor(p),
    weights = RT.weightsOf(p.position),
    emphasis = schemeEmphasis(w, school, p.position),
    // where he beats a typical player of his position, weighted by how much more (or less)
    // the system asks of each rating than the position always does
    relative = values.reduce((n, v, i) => n + (v - typical[i]) * (emphasis[i] - weights[i]), 0),
    best = emphasis.reduce(
      (b, x, i) => (weights[i] && x / weights[i] > emphasis[b] / weights[b] ? i : b),
      RT.keyRatings(p.position)[0],
    );
  let size = 0;
  const weight = p.weight ?? ('player' in p ? p.player?.weight : undefined),
    height = p.height ?? ('player' in p ? p.player?.height : undefined);
  if (weight) {
    if (p.position === 'OL')
      size =
        plan.offense === 'power'
          ? cap((weight - 300) / 8, -2, 2)
          : plan.offense === 'spread'
            ? cap((310 - weight) / 12, -1.5, 1.5)
            : 0;
    if (p.position === 'DL')
      size =
        plan.defense === 'odd'
          ? cap((weight - 280) / 10, -2, 2)
          : plan.defense === 'nickel'
            ? cap((290 - weight) / 15, -1.5, 1.5)
            : 0;
    if (p.position === 'RB' && plan.offense === 'power') size = cap((weight - 210) / 12, -1.5, 1.5);
  }
  if (height && ['WR', 'TE'].includes(p.position) && plan.offense === 'balanced')
    size += cap((height - 73) / 3, -1, 1);
  const score = Math.round(cap(70 + relative * 25 + size, 30, 96)),
    role = roleName(p.position, system);
  return {
    score,
    role,
    reasons: [
      RT.RATING_LABELS[best] + ' emphasized by ' + systemLabel(system),
      relative >= 0
        ? 'Trait balance supports this role'
        : 'Role asks for skills outside the player’s strongest balance',
      ...(size
        ? [
            'Build provides a ' +
              (size > 0 ? 'small favorable' : 'small challenging') +
              ' role adjustment',
          ]
        : []),
    ],
    coachFit,
    familiarity,
  };
}
export function systemLabel(id: string) {
  return [...OFFENSE_SYSTEMS, ...DEFENSE_SYSTEMS].find((x) => x.id === id)?.label || id;
}
function roleName(pos: string, system: string) {
  const roles: Record<string, Record<string, string>> = {
    QB: {
      option: 'Read-option quarterback',
      'air-raid': 'Progression passer',
      spread: 'Space-game quarterback',
      power: 'Play-action quarterback',
      balanced: 'Multiple-system quarterback',
    },
    RB: {
      option: 'Option pitch / dive back',
      power: 'Downhill runner',
      'air-raid': 'Receiving back',
      spread: 'Space runner',
      balanced: 'Three-down back',
    },
    WR: {
      option: 'Perimeter blocker / vertical threat',
      power: 'Run-support receiver',
      'air-raid': 'Separation receiver',
      spread: 'Space receiver',
      balanced: 'Complete receiver',
    },
    TE: {
      option: 'Edge blocker',
      power: 'In-line blocker',
      'air-raid': 'Receiving tight end',
      spread: 'Move tight end',
      balanced: 'Two-way tight end',
    },
    OL: {
      option: 'Movement run blocker',
      power: 'Gap run blocker',
      'air-raid': 'Pass protector',
      spread: 'Space protector',
      balanced: 'Balanced lineman',
    },
    DL: {
      odd: 'Interior anchor / pressure end',
      even: 'Four-down lineman',
      nickel: 'Sub-package rusher',
    },
    LB: {
      odd: 'Versatile pressure linebacker',
      even: 'Run-fit linebacker',
      nickel: 'Coverage linebacker',
    },
    CB: { odd: 'Disguise-support corner', even: 'Outside corner', nickel: 'Space coverage corner' },
    S: { odd: 'Disguise / range safety', even: 'Balanced safety', nickel: 'Coverage safety' },
  };
  return roles[pos]?.[system] || pos;
}
export function validateTeamFootball(w: World) {
  const f = (w as FootballWorld).football;
  if (f === undefined) return true;
  const fail = () => {
    throw Error('Invalid dynasty save: football systems.');
  };
  if (!f || f.version !== 1 || !f.teams || Object.keys(f.teams).length !== w.schools.length) fail();
  for (const s of w.schools) {
    const p = f.teams[s.name];
    if (
      !p ||
      !offenses.includes(p.offense) ||
      !defenses.includes(p.defense) ||
      !offenses.includes(p.coachOffense) ||
      !defenses.includes(p.coachDefense) ||
      !['slow', 'normal', 'hurry'].includes(p.tempo) ||
      !['balanced', 'offense', 'defense'].includes(p.practice) ||
      !['mixed', 'man', 'zone'].includes(p.coverage || 'mixed') ||
      !p.familiarity ||
      Object.keys(p.familiarity).some((id) => ![...offenses, ...defenses].includes(id as never)) ||
      [...offenses, ...defenses].some(
        (id) =>
          !Number.isFinite(p.familiarity[id]) || p.familiarity[id] < 0 || p.familiarity[id] > 100,
      ) ||
      typeof p.learnedWeek !== 'string' ||
      !/^\d{4}:\d{1,2}$/.test(p.learnedWeek) ||
      ['runRate', 'aggression', 'pressure', 'rotation'].some(
        (k) =>
          !Number.isInteger(p[k as keyof TeamScheme]) ||
          Number(p[k as keyof TeamScheme]) < 0 ||
          Number(p[k as keyof TeamScheme]) > 100,
      ) ||
      (p.coachName !== undefined && (typeof p.coachName !== 'string' || p.coachName.length > 160))
    )
      fail();
    if (p.depth)
      for (const [pos, ids] of Object.entries(p.depth))
        if (
          !POSITIONS.includes(pos) ||
          !Array.isArray(ids) ||
          ids.length > FBS_ROSTER_LIMIT ||
          ids.some((id) => typeof id !== 'string' || id.length > 180) ||
          new Set(ids).size !== ids.length
        )
          fail();
  }
  return true;
}

export function practiceDevelopment(w: World, p: Player) {
  const plan = teamScheme(w, p.school);
  if (plan.practice === 'balanced' || ['K', 'P'].includes(p.position)) return 1;
  return (offensive.has(p.position) ? plan.practice === 'offense' : plan.practice === 'defense')
    ? 1.08
    : 0.92;
}
