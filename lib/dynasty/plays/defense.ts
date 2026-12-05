// Defensive calls: a front (every defender's alignment by technique and his run fit), a coverage
// (zones with match rules, or man by receiver number) and a pressure or stunt. Coverages and
// pressures are written for coverage roles (the strong corner, the apex players, the middle
// backer) that each front fills with its own spots, so a call works from every front it fits.
import type {
  Alignment,
  DefenseAlign,
  DefenseAssignment,
  DefenseSpot,
  Fit,
  Formation,
  FrontKind,
  Gap,
  Label,
  LiveCall,
  Match,
  Position,
  Side,
  Spot,
  StrengthRule,
  Tech,
  Zone,
} from '../live/football';
import * as DM from '../det-math';
import { SPLIT } from './formations';

/** Coverage roles: corners, safeties, the strong apex, the middle backer, the weak apex, and a
 *  fourth rusher who is not a lineman (an odd front's edge backer). */
export type CoverRole = 'CS' | 'CW' | 'FS' | 'SS' | 'AS' | 'M' | 'AW' | 'R4';

type FrontPlayer = {
  spot: DefenseSpot;
  align: DefenseAlign;
  fit: Fit;
  rush?: Gap;
  /** His job when the coverage names no role for him. */
  job?: DefenseAssignment;
};
export type Front = {
  id: string;
  name: string;
  structure: LiveCall['structure'];
  kind: FrontKind;
  strength: StrengthRule;
  /** Linemen and backers by spot. */
  players: FrontPlayer[];
  roles: Record<Exclude<CoverRole, 'R4'>, DefenseSpot> & { R4?: DefenseSpot };
  /** Fronts with their own coverage (goal line, prevent). */
  only?: string[];
};

const fit = (gap: Fit['gap'], side: Side, more: Partial<Fit> = {}): Fit => ({ gap, side, ...more });
/** How far off the ball a down lineman sets, yards. @play */
export const DOWN_DEPTH = 1;
const tech = (t: Tech, side: Side, depth = DOWN_DEPTH): DefenseAlign => ({
  by: 'tech',
  tech: t,
  side,
  depth,
});
const stack = (over: Tech, side: Side, depth = 4.5): DefenseAlign => ({
  by: 'stack',
  over,
  side,
  depth,
});
const apex = (side: Side, depth = 5): DefenseAlign => ({ by: 'apex', side, depth }); // @play
const dl = (
  spot: DefenseSpot,
  t: Tech,
  side: Side,
  gap: Gap,
  gapSide: Side = side,
): FrontPlayer => ({
  spot,
  align: tech(t, side),
  fit: fit(gap, gapSide),
  rush: gap,
});
const lb = (spot: DefenseSpot, align: DefenseAlign, f: Fit): FrontPlayer => ({
  spot,
  align,
  fit: f,
});

const EVEN_ROLES = {
    CS: 'RC',
    CW: 'LC',
    FS: 'FS',
    SS: 'SS',
    AS: 'SAM',
    M: 'MIKE',
    AW: 'WILL',
  } as const,
  NICKEL_ROLES = { ...EVEN_ROLES, AS: 'STAR' } as const;

export const FRONTS: Front[] = [
  {
    id: 'over',
    name: '4-3 Over',
    structure: 'even',
    kind: 'even',
    strength: 'tight-end',
    players: [
      dl('E', '5', 'strong', 'C'),
      dl('T', '3', 'strong', 'B'),
      dl('N', '1', 'weak', 'A'),
      dl('R', '5', 'weak', 'C'),
      lb(
        'SAM',
        { by: 'tech', tech: '9', side: 'strong', depth: 2 },
        fit('D', 'strong', { spill: true }),
      ),
      lb('MIKE', stack('1', 'strong'), fit('A', 'strong')),
      lb('WILL', stack('3', 'weak'), fit('B', 'weak')),
    ],
    roles: EVEN_ROLES,
  },
  {
    id: 'under',
    name: '4-3 Under',
    structure: 'even',
    kind: 'even',
    strength: 'tight-end',
    players: [
      dl('E', '5', 'strong', 'C'),
      dl('N', '1', 'strong', 'A'),
      dl('T', '3', 'weak', 'B'),
      dl('R', '5', 'weak', 'C'),
      lb('SAM', { by: 'tech', tech: '9', side: 'strong', depth: 1 }, fit('D', 'strong')),
      lb('MIKE', stack('3', 'strong'), fit('B', 'strong')),
      lb('WILL', stack('1', 'weak'), fit('A', 'weak')),
    ],
    roles: EVEN_ROLES,
  },
  {
    id: 'wide-9',
    name: 'Wide 9',
    structure: 'even',
    kind: 'even',
    strength: 'tight-end',
    players: [
      dl('E', '9', 'strong', 'D'),
      dl('T', '3', 'strong', 'B'),
      dl('N', '1', 'weak', 'A'),
      dl('R', '9', 'weak', 'C'),
      lb('SAM', stack('5', 'strong', 4), fit('C', 'strong')),
      lb('MIKE', stack('1', 'strong'), fit('A', 'strong')),
      lb('WILL', stack('3', 'weak'), fit('B', 'weak')),
    ],
    roles: EVEN_ROLES,
  },
  {
    id: 'stack',
    name: '4-3 Stack',
    structure: 'even',
    kind: 'even',
    strength: 'field',
    players: [
      dl('E', '5', 'strong', 'C'),
      dl('T', '1', 'strong', 'A'),
      dl('N', '3', 'weak', 'B'),
      dl('R', '5', 'weak', 'C'),
      lb('SAM', stack('5', 'strong'), fit('D', 'strong')),
      lb('MIKE', stack('1', 'strong'), fit('B', 'strong')),
      lb('WILL', stack('3', 'weak'), fit('A', 'weak')),
    ],
    roles: EVEN_ROLES,
  },
  {
    id: 'bear',
    name: 'Bear',
    structure: 'bear',
    kind: 'bear',
    strength: 'tight-end',
    players: [
      dl('T', '3', 'strong', 'B'),
      dl('N', '0', 'weak', 'A'),
      dl('D', '3', 'weak', 'B'),
      dl('R', '5', 'weak', 'C'),
      lb('SAM', { by: 'tech', tech: '7', side: 'strong', depth: 1 }, fit('C', 'strong')),
      lb('MIKE', stack('1', 'strong', 4), fit('A', 'strong')),
      lb('WILL', stack('5', 'weak', 4), fit('force', 'weak')),
    ],
    roles: EVEN_ROLES,
  },
  {
    id: 'nickel-over',
    name: '4-2-5 Over',
    structure: 'nickel',
    kind: 'even',
    strength: 'passing',
    players: [
      dl('E', '5', 'strong', 'C'),
      dl('T', '3', 'strong', 'B'),
      dl('N', '1', 'weak', 'A'),
      dl('R', '5', 'weak', 'C'),
      lb('MIKE', stack('1', 'strong'), fit('A', 'strong')),
      lb('WILL', stack('3', 'weak'), fit('B', 'weak')),
      lb('STAR', apex('strong'), fit('force', 'strong')),
    ],
    roles: NICKEL_ROLES,
  },
  {
    id: 'nickel-under',
    name: '4-2-5 Under',
    structure: 'nickel',
    kind: 'even',
    strength: 'passing',
    players: [
      dl('E', '5', 'strong', 'C'),
      dl('N', '1', 'strong', 'A'),
      dl('T', '3', 'weak', 'B'),
      dl('R', '5', 'weak', 'C'),
      lb('MIKE', stack('3', 'strong'), fit('B', 'strong')),
      lb('WILL', stack('1', 'weak'), fit('A', 'weak')),
      lb('STAR', apex('strong'), fit('force', 'strong')),
    ],
    roles: NICKEL_ROLES,
  },
  {
    id: 'dime',
    name: '4-1-6 Dime',
    structure: 'dime',
    kind: 'even',
    strength: 'passing',
    players: [
      dl('E', '5', 'strong', 'C'),
      dl('T', '3', 'strong', 'B'),
      dl('N', '1', 'weak', 'A'),
      dl('R', '5', 'weak', 'C'),
      lb('MIKE', stack('1', 'strong', 5.5), fit('A', 'strong')),
      lb('STAR', apex('strong', 6), fit('force', 'strong')),
      lb('DIME', apex('weak', 6), fit('B', 'weak')),
    ],
    roles: { ...NICKEL_ROLES, AW: 'DIME' },
  },
  {
    id: 'okie',
    name: '3-4 Okie',
    structure: 'odd',
    kind: 'odd',
    strength: 'tight-end',
    players: [
      { ...dl('N', '0', 'strong', 'A'), fit: fit('A', 'strong', { spill: false }) },
      dl('E', '5', 'strong', 'C'),
      dl('R', '5', 'weak', 'C'),
      lb('SAM', { by: 'tech', tech: '9', side: 'strong', depth: 1 }, fit('D', 'strong')),
      {
        ...lb('JACK', { by: 'tech', tech: '9', side: 'weak', depth: 1 }, fit('force', 'weak')),
        rush: 'D',
      },
      lb('MIKE', stack('3', 'strong'), fit('B', 'strong')),
      lb('WILL', stack('2', 'weak'), fit('A', 'weak')),
    ],
    roles: { CS: 'RC', CW: 'LC', FS: 'FS', SS: 'SS', AS: 'SAM', M: 'MIKE', AW: 'WILL', R4: 'JACK' },
  },
  {
    id: 'tite',
    name: '3-4 Tite',
    structure: 'odd',
    kind: 'tite',
    strength: 'tight-end',
    players: [
      dl('N', '0', 'strong', 'A'),
      dl('E', '4i', 'strong', 'B'),
      dl('R', '4i', 'weak', 'B'),
      lb('SAM', { by: 'tech', tech: '9', side: 'strong', depth: 1 }, fit('force', 'strong')),
      {
        ...lb('JACK', { by: 'tech', tech: '7', side: 'weak', depth: 1 }, fit('C', 'weak')),
        rush: 'C',
      },
      lb('MIKE', stack('5', 'strong'), fit('C', 'strong')),
      lb('WILL', stack('1', 'weak'), fit('A', 'weak')),
    ],
    roles: { CS: 'RC', CW: 'LC', FS: 'FS', SS: 'SS', AS: 'SAM', M: 'MIKE', AW: 'WILL', R4: 'JACK' },
  },
  {
    id: 'odd-under',
    name: '3-4 Under',
    structure: 'odd',
    kind: 'odd',
    strength: 'tight-end',
    players: [
      dl('N', '1', 'strong', 'A'),
      dl('E', '5', 'strong', 'C'),
      dl('R', '3', 'weak', 'B'),
      lb('SAM', { by: 'tech', tech: '9', side: 'strong', depth: 1 }, fit('D', 'strong')),
      {
        ...lb('JACK', { by: 'tech', tech: '5', side: 'weak', depth: 1 }, fit('C', 'weak')),
        rush: 'C',
      },
      lb('MIKE', stack('3', 'strong'), fit('B', 'strong')),
      lb('WILL', stack('1', 'weak'), fit('A', 'weak')),
    ],
    roles: { CS: 'RC', CW: 'LC', FS: 'FS', SS: 'SS', AS: 'SAM', M: 'MIKE', AW: 'WILL', R4: 'JACK' },
  },
  {
    id: 'tite-nickel',
    name: '3-3-5 Tite',
    structure: 'nickel',
    kind: 'tite',
    strength: 'field',
    players: [
      dl('N', '0', 'strong', 'A'),
      dl('E', '4i', 'strong', 'B'),
      dl('R', '4i', 'weak', 'B'),
      {
        ...lb('JACK', { by: 'tech', tech: '5', side: 'weak', depth: 1 }, fit('C', 'weak')),
        rush: 'C',
      },
      lb('MIKE', stack('5', 'strong'), fit('C', 'strong')),
      lb('WILL', stack('1', 'weak'), fit('A', 'weak')),
      lb('STAR', apex('strong'), fit('force', 'strong')),
    ],
    roles: { ...NICKEL_ROLES, R4: 'JACK' },
  },
  {
    id: 'stack-nickel',
    name: '3-3-5 Stack',
    structure: 'nickel',
    kind: 'odd',
    strength: 'field',
    players: [
      dl('N', '0', 'strong', 'A'),
      dl('E', '5', 'strong', 'C'),
      dl('R', '5', 'weak', 'C'),
      { ...lb('JACK', stack('5', 'weak', 3), fit('B', 'weak')), rush: 'B' },
      lb('MIKE', stack('0', 'weak'), fit('A', 'weak')),
      lb('WILL', stack('5', 'strong'), fit('B', 'strong')),
      lb('STAR', apex('strong'), fit('force', 'strong')),
    ],
    roles: { ...NICKEL_ROLES, AW: 'WILL', R4: 'JACK' },
  },
  {
    id: 'dime-odd',
    name: '3-2-6 Dime',
    structure: 'dime',
    kind: 'tite',
    strength: 'passing',
    players: [
      dl('N', '0', 'strong', 'A'),
      dl('E', '4i', 'strong', 'B'),
      dl('R', '4i', 'weak', 'B'),
      {
        ...lb('JACK', { by: 'tech', tech: '7', side: 'weak', depth: 1 }, fit('C', 'weak')),
        rush: 'C',
      },
      lb('MIKE', stack('5', 'strong', 5), fit('C', 'strong')),
      lb('STAR', apex('strong', 6), fit('force', 'strong')),
      lb('DIME', apex('weak', 6), fit('A', 'weak')),
    ],
    roles: { ...NICKEL_ROLES, AW: 'DIME', R4: 'JACK' },
  },
  {
    id: 'goal-line',
    name: '5-3 Goal Line',
    structure: 'goal-line',
    kind: 'bear',
    strength: 'tight-end',
    players: [
      dl('E', '6', 'strong', 'C'),
      dl('T', '3', 'strong', 'B'),
      { ...dl('N', '0', 'strong', 'A') },
      dl('D', '3', 'weak', 'B'),
      dl('R', '5', 'weak', 'C'),
      lb('SAM', { by: 'tech', tech: '9', side: 'strong', depth: 1 }, fit('force', 'strong')),
      lb('MIKE', stack('1', 'weak', 3), fit('A', 'weak')),
      lb('WILL', { by: 'tech', tech: '9', side: 'weak', depth: 1 }, fit('force', 'weak')),
    ],
    roles: { CS: 'RC', CW: 'LC', FS: 'SS', SS: 'SS', AS: 'SAM', M: 'MIKE', AW: 'WILL' },
    only: ['goal-line-man'],
  },
  {
    id: 'six-two',
    name: '6-2',
    structure: 'goal-line',
    kind: 'bear',
    strength: 'tight-end',
    players: [
      dl('N', '1', 'strong', 'A'),
      dl('D', '1', 'weak', 'A'),
      dl('T', '4i', 'strong', 'B'),
      dl('R', '4i', 'weak', 'B'),
      {
        ...lb('SAM', { by: 'tech', tech: '7', side: 'strong', depth: 1 }, fit('C', 'strong')),
        rush: 'C',
      },
      {
        ...lb('JACK', { by: 'tech', tech: '7', side: 'weak', depth: 1 }, fit('C', 'weak')),
        rush: 'C',
      },
      lb('MIKE', apex('strong', 3), fit('force', 'strong')),
      lb('WILL', apex('weak', 3), fit('force', 'weak')),
    ],
    roles: { CS: 'RC', CW: 'LC', FS: 'FS', SS: 'FS', AS: 'MIKE', M: 'MIKE', AW: 'WILL' },
    only: ['goal-line-man'],
  },
  {
    id: 'prevent',
    name: '3-1-7 Prevent',
    structure: 'prevent',
    kind: 'odd',
    strength: 'passing',
    players: [
      dl('N', '0', 'strong', 'A'),
      dl('E', '5', 'strong', 'C'),
      dl('R', '5', 'weak', 'C'),
      lb('MIKE', stack('0', 'weak', 7), fit('A', 'weak')),
      lb('STAR', apex('strong', 8), fit('B', 'strong')),
      lb('DIME', apex('weak', 8), fit('B', 'weak')),
      {
        ...lb(
          'DOLLAR',
          { by: 'deep', spot: 'middle', side: 'strong', depth: 14 },
          fit('cutback', 'weak'),
        ),
        job: { do: 'zone', zone: 'deep-middle', eyes: ['S3', 'W2', 'S2'] },
      },
    ],
    roles: { CS: 'RC', CW: 'LC', FS: 'FS', SS: 'SS', AS: 'STAR', M: 'MIKE', AW: 'DIME' },
    only: ['prevent'],
  },
];
export const FRONT = Object.fromEntries(FRONTS.map((f) => [f.id, f])) as Record<string, Front>;

// ---------------------------------------------------------------------------------------------
// Coverages, by role

type RoleJob = { a: DefenseAssignment; align?: DefenseAlign };
export type Coverage = {
  id: string;
  name: string;
  roles: Partial<Record<CoverRole, RoleJob>>;
  /** Run fits the secondary takes. */
  fits?: Partial<Record<CoverRole, Fit>>;
};

const m = (on: Match['on'], more: Omit<Match, 'on'> = {}): Match => ({ on, ...more });
const man = (on: Label[], technique: 'press' | 'off' | 'trail' | 'bail' = 'off', more = {}) =>
  ({ do: 'man', on, technique, ...more }) as DefenseAssignment;
const zone = (z: Zone, eyes: Label[], side?: Side, match?: Match[]) =>
  ({
    do: 'zone',
    zone: z,
    eyes,
    ...(side ? { side } : {}),
    ...(match ? { match } : {}),
  }) as DefenseAssignment;
const press = (label: Label): DefenseAlign => ({
    by: 'over',
    label,
    leverage: 'outside',
    depth: 1,
  }),
  off = (
    label: Label,
    depth = 7,
    leverage: 'inside' | 'outside' | 'head-up' = 'outside',
  ): DefenseAlign => ({
    by: 'over',
    label,
    leverage,
    depth,
  }),
  hash = (side: Side, depth = 12): DefenseAlign => ({ by: 'deep', spot: 'hash', side, depth }),
  middle = (depth = 13): DefenseAlign => ({ by: 'deep', spot: 'middle', side: 'strong', depth }),
  down = (label: Label, depth = 7): DefenseAlign => ({
    by: 'over',
    label,
    leverage: 'inside',
    depth,
  });

const j = (a: DefenseAssignment, align?: DefenseAlign): RoleJob => (align ? { a, align } : { a });

/** Cover 1 underneath: corners on #1, the strong apex on #2, a safety on #3 or the weak slot,
 *  the middle backer on the back. */
const ONE = (tech: 'press' | 'off' = 'off') => ({
  CS: j(man(['S1'], tech, { help: 'over' }), tech === 'press' ? press('S1') : off('S1')),
  CW: j(man(['W1'], tech, { help: 'over' }), tech === 'press' ? press('W1') : off('W1')),
  AS: j(man(['S2'], tech)),
  SS: j(man(['S3', 'W2'], 'off'), down('S2', 8)),
  M: j(man(['B', 'W2'], 'off')),
  FS: j(zone('deep-middle', ['S2', 'W2']), middle()),
});
const THREE_DEEP = {
  CS: j(zone('deep-third', ['S1', 'S2'], 'strong', [m('S1', { vertical: 'carry' })]), off('S1', 8)),
  CW: j(zone('deep-third', ['W1', 'W2'], 'weak', [m('W1', { vertical: 'carry' })]), off('W1', 8)),
  FS: j(zone('deep-middle', ['S2', 'W2', 'S3']), middle()),
};
const TWO_DEEP_SAFETIES = {
  SS: j(zone('deep-half', ['S1', 'S2'], 'strong'), hash('strong')),
  FS: j(zone('deep-half', ['W1', 'W2'], 'weak'), hash('weak')),
};
const QUARTERS_STRONG = {
  CS: j(
    zone('deep-quarter', ['S1'], 'strong', [m('S1', { vertical: 'carry', in: 'pass-off' })]),
    off('S1', 7),
  ),
  SS: j(
    zone('deep-quarter', ['S2', 'S1'], 'strong', [
      m('S2', { vertical: 'carry', out: 'pass-off' }),
      m('S1', { in: 'carry' }),
    ]),
    hash('strong', 10),
  ),
  AS: j(zone('curl-flat', ['S2', 'S1'], 'strong', [m('S2', { out: 'carry', vertical: 'wall' })])),
};
const QUARTERS_WEAK = {
  CW: j(
    zone('deep-quarter', ['W1'], 'weak', [m('W1', { vertical: 'carry', in: 'pass-off' })]),
    off('W1', 7),
  ),
  FS: j(
    zone('deep-quarter', ['W2', 'W1'], 'weak', [
      m('W2', { vertical: 'carry', out: 'pass-off' }),
      m('W1', { in: 'carry' }),
    ]),
    hash('weak', 10),
  ),
  AW: j(zone('curl-flat', ['W2', 'W1'], 'weak', [m('W2', { out: 'carry', vertical: 'wall' })])),
};
const TWO_WEAK = {
  CW: j(zone('flat', ['W1', 'W2'], 'weak'), off('W1', 5)),
  FS: j(zone('deep-half', ['W1', 'W2'], 'weak'), hash('weak')),
  AW: j(zone('hook-curl', ['W2', 'B'], 'weak')),
};

export const COVERAGES: Coverage[] = [
  // One deep
  { id: 'cover-1', name: 'Cover 1', roles: { ...ONE(), AW: j(zone('hole', ['B', 'S3', 'W2'])) } },
  {
    id: 'cover-1-robber',
    name: 'Cover 1 Robber',
    roles: {
      ...ONE(),
      SS: j(zone('robber', ['S2', 'S3', 'W2']), down('S2', 10)),
      AW: j(man(['S3', 'W2'], 'off')),
    },
    fits: { SS: fit('alley', 'strong') },
  },
  {
    id: 'cover-1-lurk',
    name: 'Cover 1 Lurk',
    roles: { ...ONE(), M: j(zone('deep-hole', ['S3', 'W2', 'B'])), AW: j(man(['B', 'W2'], 'off')) },
  },
  {
    id: 'cover-1-press',
    name: 'Cover 1 Press',
    roles: { ...ONE('press'), AS: j(man(['S2'], 'press')), AW: j(zone('hole', ['B', 'S3', 'W2'])) },
  },
  {
    id: 'cover-1-spy',
    name: 'Cover 1 Spy',
    roles: { ...ONE(), AW: j({ do: 'spy', fit: fit('cutback', 'weak') }) },
  },
  // Three deep
  {
    id: 'cover-3-sky',
    name: 'Cover 3 Sky',
    roles: {
      ...THREE_DEEP,
      SS: j(zone('curl-flat', ['S2', 'S1'], 'strong'), hash('strong', 11)),
      AS: j(zone('hook-curl', ['S2', 'S3'], 'strong')),
      M: j(zone('middle-hook', ['S3', 'B'])),
      AW: j(zone('curl-flat', ['W2', 'W1', 'B'], 'weak')),
    },
    fits: { SS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'cover-3-cloud',
    name: 'Cover 3 Cloud',
    roles: {
      ...THREE_DEEP,
      CS: j(zone('cloud', ['S1', 'S2'], 'strong'), press('S1')),
      SS: j(
        zone('deep-third', ['S1', 'S2'], 'strong', [m('S1', { vertical: 'carry' })]),
        hash('strong'),
      ),
      AS: j(zone('hook-curl', ['S2', 'S3'], 'strong')),
      M: j(zone('middle-hook', ['S3', 'B'])),
      AW: j(zone('curl-flat', ['W2', 'W1', 'B'], 'weak')),
    },
    fits: { CS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'cover-3-buzz',
    name: 'Cover 3 Buzz',
    roles: {
      ...THREE_DEEP,
      SS: j(zone('hook-curl', ['S2', 'S3'], 'strong'), down('S2', 9)),
      AS: j(zone('curl-flat', ['S2', 'S1'], 'strong')),
      M: j(zone('hook', ['B', 'W2'], 'weak')),
      AW: j(zone('curl-flat', ['W2', 'W1'], 'weak')),
    },
    fits: { SS: fit('alley', 'strong'), AS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'cover-3-seam',
    name: 'Cover 3 Seam',
    roles: {
      ...THREE_DEEP,
      SS: j(zone('curl-flat', ['S1', 'S2'], 'strong'), hash('strong', 11)),
      AS: j(
        zone('seam', ['S2', 'S3'], 'strong', [m('S2', { vertical: 'carry', out: 'pass-off' })]),
      ),
      M: j(zone('middle-hook', ['S3', 'B'])),
      AW: j(zone('seam', ['W2', 'B'], 'weak', [m('W2', { vertical: 'carry', out: 'pass-off' })])),
    },
    fits: { SS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'cover-3-match',
    name: 'Cover 3 Match',
    roles: {
      ...THREE_DEEP,
      SS: j(
        zone('curl-flat', ['S2', 'S1'], 'strong', [m('S2', { vertical: 'carry', out: 'carry' })]),
        down('S2', 9),
      ),
      AS: j(
        zone('hook-curl', ['S3', 'S2'], 'strong', [m('S3', { vertical: 'carry', in: 'carry' })]),
      ),
      M: j(zone('hook', ['B', 'S3'], 'weak', [m('B', { out: 'carry' })])),
      AW: j(
        zone('curl-flat', ['W2', 'W1'], 'weak', [m('W2', { vertical: 'carry', out: 'carry' })]),
      ),
    },
    fits: { SS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'mable',
    name: 'Mable',
    roles: {
      ...THREE_DEEP,
      CW: j(man(['W1'], 'press'), press('W1')),
      SS: j(
        zone('curl-flat', ['S2', 'S1'], 'strong', [m('S2', { vertical: 'carry', out: 'carry' })]),
        down('S2', 9),
      ),
      AS: j(zone('hook-curl', ['S3', 'S2'], 'strong', [m('S3', { vertical: 'carry' })])),
      M: j(zone('middle-hook', ['S3', 'B'])),
      AW: j(man(['B', 'W2'], 'off')),
    },
    fits: { SS: fit('force', 'strong'), AW: fit('force', 'weak') },
  },
  {
    id: 'cover-3-spy',
    name: 'Cover 3 Spy',
    roles: {
      ...THREE_DEEP,
      SS: j(zone('curl-flat', ['S2', 'S1'], 'strong'), hash('strong', 11)),
      AS: j(zone('hook-curl', ['S2', 'S3'], 'strong')),
      M: j({ do: 'spy', fit: fit('cutback', 'weak') }),
      AW: j(zone('curl-flat', ['W2', 'W1', 'B'], 'weak')),
    },
    fits: { SS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  // Two deep
  {
    id: 'cover-2',
    name: 'Cover 2',
    roles: {
      ...TWO_DEEP_SAFETIES,
      CS: j(zone('flat', ['S1', 'S2'], 'strong'), press('S1')),
      CW: j(zone('flat', ['W1', 'W2'], 'weak'), press('W1')),
      AS: j(zone('hook-curl', ['S2', 'S3'], 'strong')),
      M: j(zone('middle-hook', ['S3', 'B'])),
      AW: j(zone('hook-curl', ['W2', 'B'], 'weak')),
    },
    fits: { CS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'tampa-2',
    name: 'Tampa 2',
    roles: {
      ...TWO_DEEP_SAFETIES,
      CS: j(zone('flat', ['S1', 'S2'], 'strong'), press('S1')),
      CW: j(zone('flat', ['W1', 'W2'], 'weak'), press('W1')),
      AS: j(zone('hook-curl', ['S2', 'S3'], 'strong')),
      M: j(zone('deep-hole', ['S3', 'W2', 'B'])),
      AW: j(zone('hook-curl', ['W2', 'B'], 'weak')),
    },
    fits: { CS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'two-man',
    name: '2 Man',
    roles: {
      ...TWO_DEEP_SAFETIES,
      CS: j(man(['S1'], 'press', { help: 'over' }), press('S1')),
      CW: j(man(['W1'], 'press', { help: 'over' }), press('W1')),
      AS: j(man(['S2'], 'trail')),
      M: j(man(['B', 'W2'], 'trail')),
      AW: j(man(['S3', 'W2', 'B'], 'trail')),
    },
    fits: { AS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'two-read',
    name: 'Cover 2 Read',
    roles: {
      ...QUARTERS_STRONG,
      ...TWO_WEAK,
      M: j(zone('middle-hook', ['S3', 'B'])),
      AS: j(zone('curl-flat', ['S2', 'S1'], 'strong', [m('S2', { out: 'carry' })])),
    },
    fits: { AS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'cover-2-invert',
    name: 'Cover 2 Invert',
    roles: {
      CS: j(zone('deep-half', ['S1', 'S2'], 'strong'), off('S1', 8)),
      CW: j(zone('deep-half', ['W1', 'W2'], 'weak'), off('W1', 8)),
      SS: j(zone('flat', ['S1', 'S2'], 'strong'), hash('strong', 10)),
      FS: j(zone('flat', ['W1', 'W2'], 'weak'), hash('weak', 10)),
      AS: j(zone('hook-curl', ['S2', 'S3'], 'strong')),
      M: j(zone('middle-hook', ['S3', 'B'])),
      AW: j(zone('hook-curl', ['W2', 'B'], 'weak')),
    },
    fits: { SS: fit('force', 'strong'), FS: fit('force', 'weak') },
  },
  {
    id: 'cover-2-roll',
    name: 'Cover 2 Roll',
    roles: {
      SS: j(zone('deep-half', ['S1', 'S2'], 'strong'), down('S2', 8)),
      FS: j(zone('deep-half', ['W1', 'W2'], 'weak'), middle()),
      CS: j(zone('flat', ['S1', 'S2'], 'strong'), off('S1', 6)),
      CW: j(zone('flat', ['W1', 'W2'], 'weak'), off('W1', 6)),
      AS: j(zone('hook-curl', ['S2', 'S3'], 'strong')),
      M: j(zone('middle-hook', ['S3', 'B'])),
      AW: j(zone('hook-curl', ['W2', 'B'], 'weak')),
    },
    fits: { CS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  // Quarters family
  {
    id: 'cover-4',
    name: 'Cover 4 Match',
    roles: {
      ...QUARTERS_STRONG,
      ...QUARTERS_WEAK,
      M: j(zone('hook', ['S3', 'B'], undefined, [m('S3', { vertical: 'wall' }), m('B')])),
    },
    fits: {
      SS: fit('alley', 'strong'),
      FS: fit('alley', 'weak'),
      AS: fit('force', 'strong'),
      AW: fit('force', 'weak'),
    },
  },
  {
    id: 'palms',
    name: 'Cover 4 Palms',
    roles: {
      ...QUARTERS_STRONG,
      ...QUARTERS_WEAK,
      CS: j(
        zone('deep-quarter', ['S2', 'S1'], 'strong', [
          m('S2', { out: 'carry' }),
          m('S1', { vertical: 'carry' }),
        ]),
        off('S1', 6),
      ),
      CW: j(
        zone('deep-quarter', ['W2', 'W1'], 'weak', [
          m('W2', { out: 'carry' }),
          m('W1', { vertical: 'carry' }),
        ]),
        off('W1', 6),
      ),
      AS: j(zone('hook-curl', ['S3', 'S2'], 'strong')),
      AW: j(zone('hook-curl', ['W2', 'B'], 'weak')),
      M: j(zone('middle-hook', ['S3', 'B'])),
    },
    fits: {
      CS: fit('force', 'strong'),
      CW: fit('force', 'weak'),
      SS: fit('alley', 'strong'),
      FS: fit('alley', 'weak'),
    },
  },
  {
    id: 'cover-6',
    name: 'Cover 6',
    roles: { ...QUARTERS_STRONG, ...TWO_WEAK, M: j(zone('middle-hook', ['S3', 'B'])) },
    fits: { SS: fit('alley', 'strong'), AS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'cover-7',
    name: 'Cover 7 Bracket',
    roles: {
      ...QUARTERS_WEAK,
      CS: j(man(['S1'], 'trail', { help: 'over' }), press('S1')),
      SS: j(
        zone('deep-quarter', ['S1', 'S2'], 'strong', [
          m('S1', { vertical: 'carry' }),
          m('S2', { vertical: 'carry' }),
        ]),
        hash('strong', 10),
      ),
      AS: j(man(['S2'], 'off')),
      M: j(zone('hook', ['S3', 'B'], undefined, [m('S3'), m('B')])),
    },
    fits: { AS: fit('force', 'strong'), AW: fit('force', 'weak'), FS: fit('alley', 'weak') },
  },
  {
    id: 'cover-9',
    name: 'Cover 9',
    roles: {
      ...QUARTERS_WEAK,
      CS: j(zone('deep-third', ['S1'], 'strong', [m('S1', { vertical: 'carry' })]), off('S1', 8)),
      SS: j(
        zone('deep-middle', ['S2', 'S3'], 'strong', [m('S2', { vertical: 'carry' })]),
        hash('strong'),
      ),
      AS: j(zone('curl-flat', ['S2', 'S1'], 'strong', [m('S2', { out: 'carry' })])),
      M: j(zone('hook', ['S3', 'B'], 'strong', [m('S3', { vertical: 'carry', in: 'carry' })])),
    },
    fits: { AS: fit('force', 'strong'), AW: fit('force', 'weak'), FS: fit('alley', 'weak') },
  },
  {
    id: 'stubbie',
    name: 'Stubbie',
    roles: {
      ...QUARTERS_STRONG,
      CW: j(man(['W1'], 'press'), press('W1')),
      FS: j(
        zone('deep-hole', ['S3', 'W1'], undefined, [m('S3', { vertical: 'carry' })]),
        hash('weak'),
      ),
      M: j(zone('hook', ['S3', 'B'], 'strong', [m('S3', { in: 'carry', out: 'carry' })])),
      AW: j(zone('hook-curl', ['B', 'W2'], 'weak', [m('B', { out: 'carry' })])),
    },
    fits: { AS: fit('force', 'strong'), AW: fit('force', 'weak'), SS: fit('alley', 'strong') },
  },
  {
    id: 'stump',
    name: 'Stump',
    roles: {
      ...QUARTERS_STRONG,
      AS: j(zone('seam', ['S3', 'S2'], 'strong', [m('S3', { vertical: 'carry', out: 'carry' })])),
      CW: j(man(['W1'], 'off'), off('W1')),
      FS: j(zone('deep-half', ['W1', 'S2'], 'weak'), hash('weak')),
      M: j(zone('hook', ['B', 'S2'], undefined, [m('B', { out: 'carry' })])),
      AW: j(zone('curl-flat', ['W2', 'B'], 'weak')),
    },
    fits: { SS: fit('alley', 'strong'), AW: fit('force', 'weak'), CS: fit('force', 'strong') },
  },
  // Pressure coverages and the special packages
  {
    id: 'cover-0',
    name: 'Cover 0',
    roles: {
      CS: j(man(['S1'], 'press'), press('S1')),
      CW: j(man(['W1'], 'press'), press('W1')),
      AS: j(man(['S2'], 'press')),
      SS: j(man(['S3', 'W2'], 'off'), down('S2', 7)),
      FS: j(man(['B', 'W2', 'S3'], 'off'), down('W2', 8)),
      M: j(man(['B'], 'off', { peel: true })),
    },
  },
  {
    id: 'fire-zone',
    name: 'Fire Zone',
    roles: {
      ...THREE_DEEP,
      SS: j(zone('curl-flat', ['S2', 'S1'], 'strong'), hash('strong', 11)),
      M: j(zone('hook', ['S3', 'B'], undefined, [m('S3'), m('B')])),
      AW: j(zone('curl-flat', ['W2', 'W1', 'B'], 'weak')),
    },
    fits: { SS: fit('force', 'strong'), CW: fit('force', 'weak') },
  },
  {
    id: 'goal-line-man',
    name: 'Goal Line Man',
    roles: {
      CS: j(man(['S1', 'S2'], 'press'), press('S1')),
      CW: j(man(['W1', 'W2'], 'press'), press('W1')),
      SS: j(man(['S2', 'S3', 'W2'], 'off'), down('S2', 4)),
      M: j(man(['B'], 'off', { peel: true })),
      AW: j(man(['W2', 'B2', 'W1'], 'off', { peel: true })),
      AS: j(man(['S3', 'S2', 'B2'], 'off', { peel: true })),
    },
    fits: { CS: fit('force', 'strong'), CW: fit('force', 'weak'), SS: fit('alley', 'strong') },
  },
  {
    id: 'prevent',
    name: 'Prevent',
    roles: {
      CS: j(zone('deep-quarter', ['S1'], 'strong'), off('S1', 12)),
      CW: j(zone('deep-quarter', ['W1'], 'weak'), off('W1', 12)),
      SS: j(zone('deep-quarter', ['S2', 'S1'], 'strong'), hash('strong', 18)),
      FS: j(zone('deep-quarter', ['W2', 'W1'], 'weak'), hash('weak', 18)),
      AS: j(zone('curl-flat', ['S2', 'S1'], 'strong')),
      M: j(zone('middle-hook', ['S3', 'B'])),
      AW: j(zone('curl-flat', ['W2', 'W1', 'B'], 'weak')),
    },
    fits: { AS: fit('force', 'strong'), AW: fit('force', 'weak') },
  },
];
export const COVERAGE = Object.fromEntries(COVERAGES.map((c) => [c.id, c])) as Record<
  string,
  Coverage
>;

// ---------------------------------------------------------------------------------------------
// Pressures and stunts

type Rusher = { role: CoverRole | DefenseSpot; gap: Gap; side: Side; delay?: boolean };
export type Pressure = {
  id: string;
  name: string;
  kind: 'fire-zone' | 'sim' | 'man' | 'run' | 'stunt';
  blitz: Rusher[];
  /** Linemen who drop instead of rushing, and the zone they take. */
  drop?: { spot: DefenseSpot; zone: Zone; eyes: Label[] }[];
  /** Stunts: a lineman's first gap and the gap he loops to. */
  loops?: { spot: DefenseSpot; gap: Gap; side: Side; loop?: Gap }[];
  /** The coverage behind it, and any role whose job changes from that coverage. */
  coverage?: string;
  cover?: Partial<Record<CoverRole, DefenseAssignment>>;
  align?: Partial<Record<CoverRole, DefenseAlign>>;
};

const z3 = (zz: Zone, eyes: Label[], side?: Side) => zone(zz, eyes, side);
export const PRESSURES: Pressure[] = [
  // Fire zones: five rush, three deep, three under
  {
    id: 'cat',
    name: 'Cat Fire',
    kind: 'fire-zone',
    blitz: [{ role: 'CS', gap: 'D', side: 'strong' }],
    coverage: 'fire-zone',
    cover: {
      SS: zone('deep-third', ['S1', 'S2'], 'strong', [m('S1', { vertical: 'carry' })]),
      AS: z3('curl-flat', ['S1', 'S2'], 'strong'),
    },
    align: { CS: { by: 'over', label: 'S1', leverage: 'inside', depth: 5 } },
  },
  {
    id: 'boundary-cat',
    name: 'Boundary Cat',
    kind: 'fire-zone',
    blitz: [{ role: 'CW', gap: 'D', side: 'weak' }],
    coverage: 'fire-zone',
    cover: {
      FS: zone('deep-third', ['W1', 'W2'], 'weak', [m('W1', { vertical: 'carry' })]),
      SS: zone('deep-middle', ['S2', 'W2', 'S3']),
      CS: zone('deep-third', ['S1', 'S2'], 'strong', [m('S1', { vertical: 'carry' })]),
      AS: z3('curl-flat', ['S2', 'S1'], 'strong'),
      AW: z3('curl-flat', ['W1', 'W2', 'B'], 'weak'),
    },
    align: { CW: { by: 'over', label: 'W1', leverage: 'inside', depth: 5 } },
  },
  {
    id: 'star-fire',
    name: 'Apex Fire',
    kind: 'fire-zone',
    blitz: [{ role: 'AS', gap: 'C', side: 'strong' }],
    coverage: 'fire-zone',
  },
  {
    id: 'double-a-fire',
    name: 'Double A Fire',
    kind: 'fire-zone',
    blitz: [
      { role: 'M', gap: 'A', side: 'strong' },
      { role: 'AW', gap: 'A', side: 'weak' },
    ],
    drop: [{ spot: 'E', zone: 'hook', eyes: ['S3', 'B'] }],
    coverage: 'fire-zone',
    cover: {
      AS: z3('curl-flat', ['S2', 'S1'], 'strong'),
      SS: z3('curl-flat', ['W2', 'W1', 'B'], 'weak'),
    },
  },
  {
    id: 'edge-drop',
    name: 'Edge Fire',
    kind: 'fire-zone',
    blitz: [
      { role: 'AW', gap: 'B', side: 'weak' },
      { role: 'M', gap: 'B', side: 'strong' },
    ],
    drop: [{ spot: 'R', zone: 'curl-flat', eyes: ['W2', 'W1', 'B'] }],
    coverage: 'fire-zone',
    cover: { AS: z3('curl-flat', ['S2', 'S1'], 'strong'), SS: z3('hook', ['S3', 'B']) },
  },
  {
    id: 'safety-insert',
    name: 'Safety Insert',
    kind: 'fire-zone',
    blitz: [{ role: 'SS', gap: 'B', side: 'strong', delay: true }],
    coverage: 'fire-zone',
    cover: { AS: z3('curl-flat', ['S2', 'S1'], 'strong') },
    align: { SS: { by: 'over', label: 'S2', leverage: 'inside', depth: 8 } },
  },
  {
    id: 'will-fire',
    name: 'Will Fire',
    kind: 'fire-zone',
    blitz: [{ role: 'AW', gap: 'B', side: 'weak' }],
    coverage: 'fire-zone',
    cover: {
      AS: z3('curl-flat', ['S2', 'S1'], 'strong'),
      SS: z3('curl-flat', ['W2', 'W1', 'B'], 'weak'),
    },
    align: { SS: { by: 'deep', spot: 'hash', side: 'weak', depth: 10 } },
  },
  // Simulated pressures: four rush, one of them a backer or a back, a lineman drops
  {
    id: 'creeper-mike',
    name: 'Mike Creeper',
    kind: 'sim',
    blitz: [{ role: 'M', gap: 'A', side: 'strong' }],
    drop: [{ spot: 'E', zone: 'hook', eyes: ['S3', 'B'] }],
    coverage: 'cover-3-match',
  },
  {
    id: 'creeper-apex',
    name: 'Apex Creeper',
    kind: 'sim',
    blitz: [{ role: 'AS', gap: 'C', side: 'strong' }],
    drop: [{ spot: 'E', zone: 'curl-flat', eyes: ['S2', 'S1'] }],
    coverage: 'cover-3-match',
  },
  {
    id: 'creeper-will',
    name: 'Will Creeper',
    kind: 'sim',
    blitz: [{ role: 'AW', gap: 'B', side: 'weak' }],
    drop: [{ spot: 'R', zone: 'curl-flat', eyes: ['W2', 'W1', 'B'] }],
    coverage: 'cover-3-match',
  },
  {
    id: 'creeper-safety',
    name: 'Safety Creeper',
    kind: 'sim',
    blitz: [{ role: 'SS', gap: 'C', side: 'strong' }],
    drop: [{ spot: 'N', zone: 'hole', eyes: ['S3', 'B'] }],
    coverage: 'cover-3-match',
    cover: { FS: zone('deep-middle', ['S2', 'W2']), AS: z3('curl-flat', ['S2', 'S1'], 'strong') },
    align: { SS: { by: 'over', label: 'S2', leverage: 'inside', depth: 6 } },
  },
  {
    id: 'sim-quarters',
    name: 'Quarters Creeper',
    kind: 'sim',
    blitz: [{ role: 'M', gap: 'A', side: 'weak' }],
    drop: [{ spot: 'R', zone: 'curl-flat', eyes: ['W2', 'W1', 'B'] }],
    coverage: 'cover-4',
    cover: { AW: z3('hook', ['B', 'S3']) },
  },
  // Man pressures
  {
    id: 'double-a',
    name: 'Double A',
    kind: 'man',
    blitz: [{ role: 'AW', gap: 'A', side: 'weak' }],
    coverage: 'cover-1',
    cover: { M: man(['B'], 'off', { peel: true }), SS: man(['S3', 'W2'], 'off') },
    align: {
      M: { by: 'stack', over: '0', side: 'strong', depth: 2 },
      AW: { by: 'stack', over: '1', side: 'weak', depth: 2 },
    },
  },
  {
    id: 'overload',
    name: 'Boundary Overload',
    kind: 'man',
    blitz: [
      { role: 'AW', gap: 'B', side: 'weak' },
      { role: 'SS', gap: 'D', side: 'weak' },
    ],
    coverage: 'cover-0',
    cover: { FS: man(['S3', 'W2'], 'off'), SS: undefined },
    align: { SS: { by: 'over', label: 'W1', leverage: 'inside', depth: 5 } },
  },
  {
    id: 'zero',
    name: 'Zero Blitz',
    kind: 'man',
    blitz: [
      { role: 'M', gap: 'A', side: 'strong' },
      { role: 'AW', gap: 'B', side: 'weak' },
    ],
    coverage: 'cover-0',
    cover: { FS: man(['B', 'W2', 'S3'], 'off') },
  },
  {
    id: 'mike-dog',
    name: 'Mike Dog',
    kind: 'man',
    blitz: [{ role: 'M', gap: 'A', side: 'strong' }],
    coverage: 'cover-1',
    cover: { AW: man(['B', 'W2'], 'off') },
  },
  {
    id: 'will-dog',
    name: 'Will Dog',
    kind: 'man',
    blitz: [{ role: 'AW', gap: 'B', side: 'weak' }],
    coverage: 'cover-1',
  },
  {
    id: 'apex-dog',
    name: 'Apex Dog',
    kind: 'man',
    blitz: [{ role: 'AS', gap: 'C', side: 'strong' }],
    coverage: 'cover-1',
    cover: { SS: man(['S2'], 'off'), M: man(['S3', 'B'], 'off'), AW: man(['W2', 'B'], 'off') },
  },
  // Run blitzes
  {
    id: 'run-blitz',
    name: 'Mike Run Blitz',
    kind: 'run',
    blitz: [{ role: 'M', gap: 'B', side: 'strong' }],
    coverage: 'cover-3-sky',
    cover: { AW: z3('hook-curl', ['B', 'W2'], 'weak') },
  },
  {
    id: 'slant-strong',
    name: 'Slant Strong',
    kind: 'run',
    blitz: [{ role: 'AW', gap: 'A', side: 'weak' }],
    loops: [
      { spot: 'R', gap: 'C', side: 'weak', loop: 'B' },
      { spot: 'N', gap: 'A', side: 'weak', loop: 'A' },
    ],
    coverage: 'cover-1',
  },
  // Line stunts: four rush, any coverage
  {
    id: 'te-stunt',
    name: 'T-E',
    kind: 'stunt',
    blitz: [],
    loops: [
      { spot: 'T', gap: 'C', side: 'strong', loop: 'C' },
      { spot: 'E', gap: 'C', side: 'strong', loop: 'B' },
    ],
  },
  {
    id: 'et-stunt',
    name: 'E-T',
    kind: 'stunt',
    blitz: [],
    loops: [
      { spot: 'E', gap: 'B', side: 'strong', loop: 'B' },
      { spot: 'T', gap: 'B', side: 'strong', loop: 'C' },
    ],
  },
  {
    id: 'tt-twist',
    name: 'Tackle Twist',
    kind: 'stunt',
    blitz: [],
    // the three technique crashes the strong A gap and the nose loops behind him to B
    loops: [
      { spot: 'T', gap: 'A', side: 'strong' },
      { spot: 'N', gap: 'A', side: 'strong', loop: 'B' },
    ],
  },
  {
    id: 'pirate',
    name: 'Pirate',
    kind: 'stunt',
    blitz: [],
    loops: [
      { spot: 'E', gap: 'C', side: 'strong', loop: 'D' },
      { spot: 'T', gap: 'B', side: 'strong', loop: 'C' },
      { spot: 'N', gap: 'A', side: 'weak', loop: 'A' },
      { spot: 'R', gap: 'C', side: 'weak', loop: 'B' },
    ],
  },
  {
    id: 'long-stick',
    name: 'Long Stick',
    kind: 'stunt',
    blitz: [],
    loops: [
      { spot: 'R', gap: 'C', side: 'weak', loop: 'A' },
      { spot: 'N', gap: 'A', side: 'weak', loop: 'C' },
    ],
  },
];
export const PRESSURE = Object.fromEntries(PRESSURES.map((p) => [p.id, p])) as Record<
  string,
  Pressure
>;

// ---------------------------------------------------------------------------------------------
// Building a call

const POSITION: Record<DefenseSpot, Position> = {
  E: 'DL',
  T: 'DL',
  N: 'DL',
  R: 'DL',
  D: 'DL',
  SAM: 'LB',
  MIKE: 'LB',
  WILL: 'LB',
  JACK: 'LB',
  BUCK: 'LB',
  STAR: 'CB',
  DIME: 'S',
  DOLLAR: 'S',
  LC: 'CB',
  RC: 'CB',
  FS: 'S',
  SS: 'S',
};
/** How far off a lineman's middle a down man shaded on him sets, yards: inside, on his inside
 *  shoulder; outside, on his outside shoulder and the gap past it. @play */
export const INSIDE_SHADE = 0.3,
  OUTSIDE_SHADE = 0.6;
/** How far out a backer or a nickel apexes the end man and the slot, yards. @play */
export const APEX = 6;
/** Where each technique sets from the ball, yards: on the center and each lineman (a split
 *  apart, `SPLIT`), head up or shaded on him. @play */
const TECH_Z: Record<Tech, number> = {
  '0': 0,
  '1': 0.7,
  '2i': SPLIT - INSIDE_SHADE,
  '2': SPLIT,
  '3': SPLIT + OUTSIDE_SHADE,
  '4i': 2 * SPLIT - INSIDE_SHADE,
  '4': 2 * SPLIT,
  '5': 2 * SPLIT + OUTSIDE_SHADE,
  '6': 3 * SPLIT,
  '7': 3.5,
  '9': 4.8,
};
/** Where receivers stand in the drawing formation (a pro set with a slot each side). */
const REF: Partial<Record<Label, number>> = { S1: 14, S2: 9, S3: 5.5, W1: -14, W2: -9, B: 0 };
/** Where a defender stands against the drawing formation. */
export function place(a: DefenseAlign): Spot {
  const s = (side: Side) => (side === 'strong' ? 1 : -1);
  switch (a.by) {
    case 'tech':
      return { x: a.depth, z: s(a.side) * TECH_Z[a.tech] };
    case 'stack':
      return { x: a.depth, z: s(a.side) * TECH_Z[a.over] };
    case 'apex':
      return { x: a.depth, z: s(a.side) * APEX };
    case 'over': {
      const z = REF[a.label] ?? 0,
        lev =
          a.leverage === 'head-up'
            ? 0
            : (a.leverage === 'inside' ? -1 : 1) * Math.sign(z || 1) * 0.8;
      return { x: a.depth, z: z + lev };
    }
    case 'deep':
      return { x: a.depth, z: a.spot === 'middle' ? 0 : s(a.side) * (a.spot === 'hash' ? 6.5 : 9) };
  }
}

/**
 * Where each defender stands against the formation in front of him: a man over a receiver over
 * that receiver, an apex backer halfway between the end of the line and the #2 receiver. Linemen
 * and deep players keep their spots, which the line and the hashes fix.
 */
export function alignAgainst(call: LiveCall, f: Formation): Alignment[] {
  const at = (l: Label) => {
      const spot = f.labels[l];
      return spot ? f.players.find((p) => p.spot === spot)?.at : undefined;
    },
    // the end of the line on a side: an attached tight end, or the tackle
    edge = (s: 1 | -1) =>
      Math.max(
        2.6,
        ...f.players
          .filter((p) => p.at.x > -2 && Math.sign(p.at.z) === s && Math.abs(p.at.z) <= 5)
          .map((p) => Math.abs(p.at.z)),
      );
  return call.players.map((p) => {
    const a = call.align[p.spot as DefenseSpot],
      job = call.assignments[p.spot as DefenseSpot];
    // a man defender lines up on the man he draws in this formation (the first of his labels it
    // has), not where the call draws him against the drawing formation: a safety whose #3 isn't
    // there and who takes the weak slot walks over to him. A man on a back stays in the box
    if (job?.do === 'man') {
      const label = job.on.find((l) => at(l)),
        r = label ? at(label) : undefined,
        back = r && r.x <= -1.5 && Math.abs(r.z) <= edge(r.z < 0 ? -1 : 1) + 1;
      if (r && !back && !(a?.by === 'over' && a.label === label)) {
        const depth = a?.by === 'over' ? a.depth : POSITION[p.spot as DefenseSpot] === 'LB' ? 4 : 5,
          leverage = a?.by === 'over' ? a.leverage : 'inside',
          lev =
            leverage === 'head-up'
              ? 0
              : (leverage === 'inside' ? -1 : 1) * Math.sign(r.z || 1) * 0.8;
        return { ...p, at: { x: depth, z: r.z + lev } };
      }
    }
    if (a?.by === 'over') {
      const r = at(a.label);
      if (!r) return p;
      const lev =
        a.leverage === 'head-up'
          ? 0
          : (a.leverage === 'inside' ? -1 : 1) * Math.sign(r.z || 1) * 0.8;
      return { ...p, at: { x: a.depth, z: r.z + lev } };
    }
    if (a?.by === 'apex') {
      const s = a.side === 'strong' ? 1 : -1,
        two = at(s > 0 ? 'S2' : 'W2'),
        end = edge(s);
      return {
        ...p,
        at: {
          x: a.depth,
          z: s * (two && Math.abs(two.z) > end + 2 ? (end + Math.abs(two.z)) / 2 : end + 1.5),
        },
      };
    }
    return p;
  });
}

const DEFAULT_ALIGN: Record<'CS' | 'CW' | 'FS' | 'SS', DefenseAlign> = {
  CS: { by: 'over', label: 'S1', leverage: 'outside', depth: 6 },
  CW: { by: 'over', label: 'W1', leverage: 'outside', depth: 6 },
  SS: { by: 'deep', spot: 'hash', side: 'strong', depth: 11 },
  FS: { by: 'deep', spot: 'hash', side: 'weak', depth: 11 },
};

/** A front with a coverage and a pressure: every defender's alignment and job, or null if the
 *  pressure needs a lineman the front doesn't have. */
export function buildCall(front: Front, coverageId: string, pressureId?: string): LiveCall | null {
  const p = pressureId ? PRESSURE[pressureId] : undefined,
    cov = COVERAGE[p?.coverage ?? coverageId];
  if (!cov) return null;
  const spots = new Map<DefenseSpot, { align: DefenseAlign; a?: DefenseAssignment }>(),
    roleSpot = (r: CoverRole | DefenseSpot): DefenseSpot | undefined =>
      r in front.roles
        ? front.roles[r as CoverRole]
        : front.players.some((x) => x.spot === r)
          ? (r as DefenseSpot)
          : undefined;
  for (const x of front.players) spots.set(x.spot, { align: x.align });
  for (const s of ['RC', 'LC', 'FS', 'SS'] as DefenseSpot[])
    if (Object.values(front.roles).includes(s) && !spots.has(s))
      spots.set(s, {
        align: DEFAULT_ALIGN[Object.entries(front.roles).find(([, v]) => v === s)![0] as 'CS'],
      });
  const fitOf = (s: DefenseSpot) => front.players.find((x) => x.spot === s)?.fit;
  // linemen and edge rushers
  for (const x of front.players)
    if (x.rush)
      spots.get(x.spot)!.a = {
        do: 'rush',
        gap: x.rush,
        side: (x.align as { side: Side }).side ?? 'strong',
        ...(x.spot === 'R' || x.spot === 'E' || x.spot === 'JACK' ? { contain: true } : {}),
      };
  // the coverage
  for (const [role, job] of Object.entries(cov.roles) as [CoverRole, RoleJob][]) {
    const s = roleSpot(role);
    if (!s || !spots.has(s)) continue;
    const at = spots.get(s)!;
    if (at.a?.do === 'rush' && role !== 'R4') continue;
    const f = cov.fits?.[role] ?? fitOf(s);
    at.a = withFit(job.a, f);
    if (job.align && !front.players.some((x) => x.spot === s)) at.align = job.align;
  }
  // the pressure
  if (p) {
    for (const b of p.blitz) {
      const s = roleSpot(b.role);
      if (!s || !spots.has(s)) return null;
      spots.get(s)!.a = {
        do: 'blitz',
        gap: b.gap,
        side: b.side,
        ...(b.delay ? { delay: true } : {}),
      };
    }
    for (const d of p.drop ?? []) {
      const at = spots.get(d.spot);
      if (!at || at.a?.do !== 'rush') return null;
      at.a = { ...at.a, drop: d.zone, eyes: d.eyes };
    }
    for (const l of p.loops ?? []) {
      const at = spots.get(l.spot);
      if (!at || at.a?.do !== 'rush') return null;
      at.a = { do: 'rush', gap: l.gap, side: l.side, ...(l.loop ? { loop: l.loop } : {}) };
    }
    for (const [role, a] of Object.entries(p.cover ?? {}) as [
      CoverRole,
      DefenseAssignment | undefined,
    ][]) {
      const s = roleSpot(role);
      if (!s || !spots.has(s) || !a) continue;
      if (spots.get(s)!.a?.do === 'blitz') continue;
      spots.get(s)!.a = withFit(a, cov.fits?.[role] ?? fitOf(s));
    }
    for (const [role, al] of Object.entries(p.align ?? {}) as [CoverRole, DefenseAlign][]) {
      const s = roleSpot(role);
      if (s && spots.has(s)) spots.get(s)!.align = al;
    }
  }
  for (const [s, x] of spots)
    if (!x.a)
      // a front player the coverage has no job for (a fifth backer): he plays his fit
      x.a = front.players.find((y) => y.spot === s)?.job ?? {
        do: 'fit',
        fit: fitOf(s) ?? fit('cutback', 'weak'),
      };
  fitTheRun(spots, fitOf);
  const assignments: LiveCall['assignments'] = {},
    align: LiveCall['align'] = {},
    players: Alignment[] = [];
  for (const [s, x] of spots) {
    assignments[s] = x.a!;
    align[s] = x.align;
    players.push({
      spot: s,
      position: POSITION[s],
      at: place(x.align),
      stance:
        POSITION[s] === 'DL' || (x.align.by === 'tech' && x.align.depth <= 1.5)
          ? 'three-point'
          : 'two-point',
    });
  }
  const count = (pos: Position[]) => players.filter((x) => pos.includes(x.position)).length;
  const name = p ? front.name + ' ' + p.name : front.name + ' ' + cov.name;
  return {
    id: front.id + '--' + (p ? p.id : cov.id),
    name,
    side: 'defense',
    front: front.id,
    coverage: cov.id,
    ...(p ? { pressure: p.id } : {}),
    personnel: count(['DL']) + '–' + count(['LB']) + '–' + count(['CB', 'S']),
    structure: front.structure,
    strength: front.strength,
    players,
    align,
    assignments,
    systems: {},
  };
}
/** Deep-third, deep-middle and deep-half players stay deep against the run: they take no fit. */
const DEEP: Zone[] = ['deep-third', 'deep-middle', 'deep-half'];
/** The gaps every call fills on both sides: A, B and C, and the force outside them. */
const RUN_GAPS: ('A' | 'B' | 'C' | 'force')[] = ['A', 'B', 'C', 'force'];
const GAP_AT: Record<'A' | 'B' | 'C' | 'D' | 'force', number> = {
  A: 0.65,
  B: 1.95,
  C: 3.4,
  D: 4.8,
  force: 7,
};
/** Zones whose players still come down on the run: underneath drops, a robber or quarters safety, and a half-field safety as the last force. */
const FITS_FROM: Zone[] = [
  'flat',
  'cloud',
  'curl-flat',
  'hook-curl',
  'hook',
  'middle-hook',
  'seam',
  'hole',
  'robber',
  'deep-hole',
  'deep-quarter',
  'deep-half',
];

/**
 * Gap integrity: every gap on both sides and both forces get one owner. Rushers and blitzers own
 * the gap they go through (a stunt the gap it loops to). The rest of the defense keeps the fit
 * its front or coverage gave it while that gap is still open, then fills what is left, nearest
 * man first: box players take the gaps, and the force can come from an overhang, a flat or
 * quarters player, or an edge rusher's contain. Deep thirds, halves and the middle stay deep, and
 * a man on a receiver stays on him.
 */
function fitTheRun(
  spots: Map<DefenseSpot, { align: DefenseAlign; a?: DefenseAssignment }>,
  frontFit: (s: DefenseSpot) => Fit | undefined,
) {
  const key = (gap: string, side: Side) => gap + ':' + side,
    owned = new Set<string>(),
    sides: Side[] = ['strong', 'weak'],
    LANES: Gap[] = ['A', 'B', 'C', 'D'],
    extra = (f?: Fit) => !!f && (f.gap === 'alley' || f.gap === 'cutback' || f.gap === 'D');
  // blitzers own their gaps; a lineman whose gap a blitzer took slants to the nearest open one
  // blitzers own their gaps (off the edge, the force too)
  for (const [, x] of spots) {
    const a = x.a!;
    if (a.do !== 'blitz') continue;
    owned.add(key(a.gap, a.side));
    if (a.gap === 'D' || a.contain) {
      x.a = { ...a, contain: true };
      owned.add(key('force', a.side));
    }
  }
  for (const [, x] of spots) {
    const a = x.a!;
    if (a.do !== 'rush' || a.drop) continue;
    const lane = a.loop ?? a.gap;
    // an edge rusher the front makes the force keeps it
    for (const [spot, y] of spots)
      if (y === x && frontFit(spot)?.gap === 'force') owned.add(key('force', frontFit(spot)!.side));
    if (!owned.has(key(lane, a.side))) {
      owned.add(key(lane, a.side));
      continue;
    }
    const i = LANES.indexOf(lane),
      // the line slants inside first, toward the ball
      open = LANES.map((g, j) => [g, Math.abs(j - i) + (j > i ? 0.5 : 0)] as const)
        .filter(([g]) => !owned.has(key(g, a.side)))
        .sort((p, q) => p[1] - q[1])[0];
    // nothing open inside him: the line slants away from the blitz, the man in his A gap across
    // the center to the other A, and he takes the A gap left behind
    const other: Side = a.side === 'strong' ? 'weak' : 'strong',
      inA = [...spots.values()].find(
        (y) =>
          y !== x &&
          y.a?.do === 'rush' &&
          !y.a.drop &&
          (y.a.loop ?? y.a.gap) === 'A' &&
          y.a.side === a.side,
      );
    if ((!open || LANES.indexOf(open[0]) > i) && inA && !owned.has(key('A', other))) {
      const y = inA.a as Extract<DefenseAssignment, { do: 'rush' }>;
      inA.a = { do: 'rush', gap: 'A', side: other, ...(y.contain ? { contain: true } : {}) };
      owned.add(key('A', other));
      x.a = { do: 'rush', gap: 'A', side: a.side, ...(a.contain ? { contain: true } : {}) };
      continue;
    }
    if (!open) continue;
    x.a = { do: 'rush', gap: open[0], side: a.side, ...(a.contain ? { contain: true } : {}) };
    owned.add(key(open[0], a.side));
  }
  type Fitter = {
    s: DefenseSpot;
    x: { align: DefenseAlign; a?: DefenseAssignment };
    wants: Fit[];
    at: Spot;
    gaps: boolean;
  };
  const fitters: Fitter[] = [];
  for (const [s, x] of spots) {
    const a = x.a!;
    if ((a.do === 'rush' && !a.drop) || a.do === 'blitz') continue;
    if (a.do === 'zone' && !FITS_FROM.includes(a.zone)) {
      if ('fit' in a && a.fit) x.a = { ...a, fit: undefined };
      continue;
    }
    // a man on a wide receiver stays on him; a man on a back, a slot or the tight end fits the run
    if (a.do === 'man' && a.on.every((l) => l === 'S1' || l === 'W1')) {
      if (a.fit) x.a = { ...a, fit: undefined };
      continue;
    }
    const at = place(x.align),
      own = 'fit' in a ? a.fit : undefined,
      front = frontFit(s);
    // a quarters safety is the eighth man in the box; a quarters corner only turns the run in
    fitters.push({
      s,
      x,
      wants: [own, front].filter((f): f is Fit => !!f),
      at,
      gaps: at.x <= 10 && Math.abs(at.z) <= 9,
    });
  }
  // the force comes from a man on that side of the ball, never across the formation
  const onSide = (f: Fitter, side: Side) => f.at.z * (side === 'strong' ? 1 : -1) > -0.6;
  const done = new Set<Fitter>(),
    give = (f: Fitter, fit: Fit) => {
      f.x.a = { ...f.x.a!, fit } as DefenseAssignment;
      done.add(f);
    },
    free = (f: Fitter) => !done.has(f) || extra('fit' in f.x.a! ? f.x.a.fit : undefined);
  // the gaps the front and the coverage asked for while they are open, then the forces
  for (const pass of ['gap', 'force'] as const)
    for (const f of fitters) {
      if (done.has(f)) continue;
      const w = f.wants.find(
        (w) =>
          (pass === 'force' ? w.gap === 'force' : w.gap !== 'force' && !extra(w)) &&
          !owned.has(key(w.gap, w.side)) &&
          (w.gap === 'force' ? onSide(f, w.side) : f.gaps),
      );
      if (!w) continue;
      owned.add(key(w.gap, w.side));
      give(f, w);
    }
  for (const f of fitters) if (!done.has(f) && extra(f.wants[0])) give(f, f.wants[0]);
  // the open gaps, inside out, to the nearest man still free
  for (const gap of RUN_GAPS)
    for (const side of sides) {
      if (owned.has(key(gap, side))) continue;
      // a gap goes to a man with nothing else to do first; the force to whoever gets there
      // soonest, an alley player folding up into it before a corner deep off the ball
      const z = (side === 'strong' ? 1 : -1) * GAP_AT[gap],
        pick = fitters
          .filter((f) => free(f) && (gap === 'force' ? onSide(f, side) : f.gaps))
          .sort(
            (a, b) =>
              (gap === 'force' ? 0 : Number(done.has(a)) - Number(done.has(b))) ||
              DM.hypot(a.at.z - z, a.at.x - 1) - DM.hypot(b.at.z - z, b.at.x - 1),
          )[0];
      if (!pick) continue;
      owned.add(key(gap, side));
      give(pick, { gap, side });
    }
  // an edge rusher keeping contain is the force when nobody else is
  for (const side of sides)
    if (!owned.has(key('force', side)))
      for (const [, x] of spots) {
        const a = x.a!;
        if (
          a.do === 'rush' &&
          !a.drop &&
          a.side === side &&
          (a.contain || a.gap === 'C' || a.gap === 'D')
        ) {
          x.a = { ...a, contain: true };
          owned.add(key('force', side));
          break;
        }
      }
  // anyone left with a fit the others took stays home for the cutback
  for (const f of fitters)
    if (!done.has(f) && 'fit' in f.x.a! && f.x.a.fit)
      f.x.a = {
        ...f.x.a,
        fit: { gap: 'cutback', side: f.at.z < 0 ? 'weak' : 'strong' },
      } as DefenseAssignment;
}

function withFit(a: DefenseAssignment, f?: Fit): DefenseAssignment {
  if (!f || a.do === 'rush' || a.do === 'blitz' || a.do === 'fit') return a;
  if (a.do === 'zone' && DEEP.includes(a.zone)) return a;
  return { ...a, fit: f } as DefenseAssignment;
}
