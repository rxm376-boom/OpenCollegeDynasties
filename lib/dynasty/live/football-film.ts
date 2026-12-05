/**
 * The coaches' answer: what every staff knows of how each kind of call goes against each kind
 * of defense before it has seen a snap today (and each kick against each return unit). Each
 * play starts from real college football (football-baseline.json: the carry, catch and sack
 * spreads and the completion, sack and pick rates) and the matchup moves it the way any coach
 * knows it: a run is better against a light box and worse against a loaded one, the quick game
 * and screens beat pressure, crossers and verticals beat man, the flood and the dig beat zone,
 * play-action beats a loaded box, prevent gives up the underneath. Written once from football
 * sense, never filmed: no engine run feeds it.
 */
import type { Defense, Play } from '../playbook';
import BASE from '../football-baseline.json';

/** The kinds of situation a staff knows its calls in apart, each filmed from one down,
 *  distance and spot (yards from the offense's own goal): a first and ten in the open field,
 *  a third and short, a first and ten in the red zone, and a goal to go at the goal line. */
export const SITUATIONS = {
  open: { down: 1, distance: 10, spot: 35 },
  short: { down: 3, distance: 2, spot: 50 },
  red: { down: 1, distance: 10, spot: 85 },
  goal: { down: 1, distance: 3, spot: 97 },
} as const;
export type Situation = keyof typeof SITUATIONS;
export const SITUATION_KINDS = Object.keys(SITUATIONS) as Situation[];
/** The kind of situation a down is: by how near the goal it is, then by the yards to go. */
export function situationOf(toGo: number, toGoal: number): Situation {
  if (toGoal <= 5) return 'goal';
  if (toGoal <= 20) return 'red';
  return toGo <= 3 ? 'short' : 'open';
}

/** The kind of call a play is for its film: its family, a heavy short-yardage set's run or
 *  pass, or the sneak. */
export function offenseClass(p: Pick<Play, 'kind' | 'family' | 'use' | 'concept'>) {
  if (p.concept === 'qb-sneak') return 'sneak';
  if (p.use === 'short-yardage') return p.kind === 'run' ? 'short-run' : 'short-pass';
  return p.family;
}
/** The kind of defense a call is for its film: the goal-line or prevent package, a pressure
 *  with a loaded or light box, or the box and the coverage. */
export function defenseClass(d: Pick<Defense, 'structure' | 'family' | 'box' | 'coverage'>) {
  if (d.structure === 'goal-line' || d.structure === 'prevent') return d.structure;
  const box = d.box >= 7 ? 'loaded' : 'light';
  return d.family === 'pressure' ? `pressure-${box}` : `${box}-${d.coverage}`;
}
/** A cell's counts: the snaps by gain bin, then turned over, stopped the clock, and in all. A
 *  kick's: where the receiving side starts by KICK_BINS, where the kicking side does when it
 *  kept the ball, then the returns for a score and the kicks in all. A fake's (`FAKE_FILM`, each
 *  fake from its kick's set against each unit set for the kick) is a snap's. */
export type Reel = number[];
/** The spots a kick's result is counted at: every five yards from the goal line. */
export const KICK_BINS = 21;
export const kickBin = (spot: number) => Math.max(0, Math.min(KICK_BINS - 1, Math.round(spot / 5)));

/** The gains a snap is counted at, yards (a snap is counted at the nearest). @code */
export const GAIN_BINS = [
  -8, -5, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 70, 99,
];
/** The bin a gain is counted in. */
export function binOf(gain: number) {
  let best = 0;
  for (let i = 1; i < GAIN_BINS.length; i++)
    if (Math.abs(GAIN_BINS[i] - gain) < Math.abs(GAIN_BINS[best] - gain)) best = i;
  return best;
}

/** How many snaps each cell of the answer counts as. @code: the share's denominator */
const SNAPS = 64;
/** Real college football's spreads, yards: every carry, every catch, every sack's loss. */
const spread = (h: number[][]) => {
  const all = h.reduce((n, [, c]) => n + c, 0);
  return h.map(([y, c]) => [y, c / all] as const);
};
const CARRY = spread(BASE.histograms.rushEventYards),
  CATCH = spread(BASE.histograms.completionYards),
  SACK = spread(BASE.histograms.sackYardsLost),
  REAL = BASE.rates;

/** Runs, by kind of call: the rest are throws. */
const RUNS = new Set(['draw', 'gap', 'option', 'perimeter', 'power', 'zone', 'short-run']);
/**
 * A throw by kind of call against the usual defense: how much more often it is caught (share
 * of throws), how far a catch goes (times the usual), how often the passer is sacked (times the
 * usual), and how much more often it is picked (share of throws). @play: football sense
 */
const THROWS: Record<string, [number, number, number, number]> = {
  quick: [0.08, 0.6, 0.5, 0],
  screen: [0.15, 0.6, 0.3, 0],
  rpo: [0.05, 0.8, 0.5, 0],
  'short-pass': [0.05, 0.6, 0.8, 0],
  cross: [0, 1, 1, 0],
  dig: [0, 1, 1, 0],
  flood: [0, 1, 1, 0],
  'play-action': [-0.03, 1.4, 1.2, 0],
  vertical: [-0.15, 1.8, 1.4, 0.01],
};
/** What a defense takes away and gives up, as any coach knows it. @play: football sense */
function matchup(c: string, d: string) {
  const run = RUNS.has(c),
    man = d.endsWith('-man'),
    zone = d.endsWith('-zone'),
    loaded = d.startsWith('loaded'),
    light = d.startsWith('light'),
    pressure = d.startsWith('pressure'),
    quick = c === 'quick' || c === 'screen' || c === 'rpo' || c === 'short-pass';
  // a run: yards more or fewer a carry
  let yards = 0;
  // a throw: caught more often, a catch longer, sacked more often, picked more often
  let caught = 0,
    longer = 1,
    sacked = 1,
    picked = 0;
  if (run) {
    if (light) yards += 1;
    if (loaded) yards -= 1;
    if (pressure) yards += c === 'draw' ? 2 : d === 'pressure-loaded' ? -1.5 : 0.5;
    if (d === 'prevent') yards += 3;
    if (d === 'goal-line') yards -= 1.5;
  } else {
    if (man && (c === 'cross' || c === 'vertical')) caught += c === 'cross' ? 0.08 : 0.05;
    if (zone && (c === 'flood' || c === 'dig' || c === 'quick')) caught += 0.05;
    if (zone && c === 'vertical') caught -= 0.05;
    if (loaded && (c === 'play-action' || c === 'vertical')) caught += 0.08;
    if (pressure) {
      if (quick) {
        caught += 0.06;
        longer *= 1.3;
      } else sacked *= 2;
      picked += 0.005;
    }
    if (d === 'prevent') {
      if (quick) caught += 0.1;
      if (c === 'vertical') caught -= 0.2;
      longer *= 0.7;
    }
    if (d === 'goal-line') caught += c === 'play-action' ? 0.1 : 0.05;
  }
  return { yards, caught, longer, sacked, picked };
}
/** A reel from shares of each gain (`gains`, yards and share), turned over and clock stopped. */
function reelOf(gains: Iterable<readonly [number, number]>, lost: number, stops: number): Reel {
  const reel = new Array(GAIN_BINS.length + 3).fill(0);
  for (const [y, share] of gains) reel[binOf(y)] += share * SNAPS;
  reel[GAIN_BINS.length] = lost * SNAPS;
  reel[GAIN_BINS.length + 1] = stops * SNAPS;
  reel[GAIN_BINS.length + 2] = SNAPS;
  return reel;
}
/** How short the field is in each kind of situation: near the goal the defense has only the
 *  yards in front of it to cover, so throws are caught less and carries gain less. @play */
const TIGHT: Record<Situation, number> = { open: 0, short: 0, red: 0.4, goal: 1 };
const OFFENSE = [...RUNS, 'sneak', ...Object.keys(THROWS)],
  DEFENSE = [
    'light-man',
    'light-zone',
    'loaded-man',
    'loaded-zone',
    'pressure-light',
    'pressure-loaded',
    'prevent',
  ];
/** The defenses a staff meets in each kind of situation: at the goal line the goal-line package,
 *  the loaded boxes and the loaded blitz. */
const faces = (at: Situation) =>
  at === 'goal' ? ['loaded-man', 'loaded-zone', 'pressure-loaded', 'goal-line'] : DEFENSE;
const meanOf = (s: readonly (readonly [number, number])[]) => s.reduce((n, [y, x]) => n + y * x, 0);
const CATCH_YARDS = meanOf(CATCH),
  SACK_YARDS = meanOf(SACK);
/** A throw's parts: sacked, picked, caught, thrown, and how far a catch goes (times the usual). */
function throwOf(c: string, d: string, at: Situation, level = 1) {
  const m = matchup(c, d),
    [caught0, longer0, sacked0, picked0] = THROWS[c] ?? THROWS.cross,
    sack = Math.min(0.5, REAL.sackPerDropback * sacked0 * m.sacked), // @code: a share
    pick = REAL.interceptionPerAttempt + picked0 + m.picked,
    caught = Math.min(0.9, Math.max(0.2, REAL.completion + caught0 + m.caught - 0.12 * TIGHT[at])); // @code: a share; @play: the short field
  return { sack, pick, caught, throws: 1 - sack, longer: longer0 * m.longer * level };
}
/** The level that keeps the open field's throws, every kind against every defense, at real
 *  college football's yards a dropback: the matchups move throws against each other, not all of
 *  them up or down. */
const PASS_LEVEL = (() => {
  let caught = 0,
    sacked = 0,
    n = 0;
  for (const c of Object.keys(THROWS))
    for (const d of DEFENSE) {
      const t = throwOf(c, d, 'open');
      caught += t.throws * t.caught * CATCH_YARDS * t.longer;
      sacked += t.sack * SACK_YARDS;
      n++;
    }
  const real =
    (1 - REAL.sackPerDropback) * REAL.completion * CATCH_YARDS - REAL.sackPerDropback * SACK_YARDS;
  return (real * n + sacked) / caught;
})();
/** The same for a run: its matchups against the open field's defenses, on the whole, move it
 *  neither up nor down from real college football's carry. */
const runLevel = (c: string) =>
  DEFENSE.reduce((n, d) => n + matchup(c, d).yards, 0) / DEFENSE.length;
/** The coaches' answer for a kind of call against a kind of defense in a kind of situation. */
function answer(c: string, d: string, at: Situation): Reel {
  if (c === 'sneak') {
    // a push behind the center: a yard or two, seldom more, seldom nothing
    const push = d === 'goal-line' || d.startsWith('loaded') ? 0.6 : 0.7; // @play
    return reelOf(
      [
        [0, 0.9 - push],
        [1, push * 0.6],
        [2, push * 0.4],
        [4, 0.1],
      ],
      0.01, // @play: a fumbled snap
      0.05, // @play
    );
  }
  if (RUNS.has(c)) {
    const fumble = 0.01, // @play: about one carry in a hundred
      out = 0.1, // @play: carries that end out of bounds
      by = matchup(c, d).yards - runLevel(c) - TIGHT[at]; // @play: a yard less at the goal line
    return reelOf(
      CARRY.map(([y, s]) => [y + by, s * (1 - fumble)] as const),
      fumble,
      out,
    );
  }
  const { sack, pick, caught, throws, longer } = throwOf(c, d, at, PASS_LEVEL);
  const gains: [number, number][] = [];
  for (const [y, s] of SACK) gains.push([-y, s * sack]);
  for (const [y, s] of CATCH) gains.push([y * longer, s * throws * caught]);
  gains.push([0, throws * Math.max(0, 1 - caught - pick)]);
  // a throw not caught stops the clock, and a catch now and then goes out of bounds
  return reelOf(gains, throws * pick, throws * (1 - caught) + throws * caught * CAUGHT_OUT);
}
/** The share of catches that end out of bounds, stopping the clock. @play */
const CAUGHT_OUT = 0.2;
/** A real college snap in each kind of situation, before any matchup: a run as often as real
 *  offenses run (football-baseline.json), a carry from the real spread, a dropback from the real
 *  completion, sack and pick rates and the real catch spread, the field as short as it is
 *  there. The staff's sense of a snap before it has seen any today. */
export const USUAL = Object.fromEntries(
  SITUATION_KINDS.map((at) => {
    const runs = BASE.counts.rushEvents / (BASE.counts.rushEvents + BASE.counts.dropbacks),
      fumble = BASE.counts.fumbleEvents / BASE.counts.rushEvents,
      sack = REAL.sackPerDropback,
      pick = REAL.interceptionPerAttempt,
      caught = REAL.completion - 0.12 * TIGHT[at], // @play: the short field, as `throwOf`
      out = new Array<number>(GAIN_BINS.length + 1).fill(0);
    for (const [y, s] of CARRY) out[binOf(y - TIGHT[at])] += runs * (1 - fumble) * s;
    out[GAIN_BINS.length] += runs * fumble;
    const passes = 1 - runs;
    for (const [y, s] of SACK) out[binOf(-y)] += passes * sack * s;
    for (const [y, s] of CATCH) out[binOf(y)] += passes * (1 - sack) * caught * s;
    out[binOf(0)] += passes * (1 - sack) * (1 - caught - pick);
    out[GAIN_BINS.length] += passes * (1 - sack) * pick;
    return [at, out];
  }),
) as Record<Situation, number[]>;
/**
 * A real college dropback in the open field (the real completion, sack and pick rates and the
 * real catch and sack spreads): the snap an offense in a hurry calls against the clock. Its
 * yards (`gain`, a sack's loss and a pick's none counted in) and how often it stops the clock
 * (`stops`: a throw not caught, a catch out of bounds).
 */
export const HURRY_THROW = (() => {
  const sack = REAL.sackPerDropback,
    caught = REAL.completion,
    mean = (h: readonly (readonly [number, number])[]) => h.reduce((n, [y, s]) => n + y * s, 0);
  return {
    gain: (1 - sack) * caught * mean(CATCH) - sack * mean(SACK),
    stops: (1 - sack) * (1 - caught + caught * CAUGHT_OUT),
  };
})();
/** The coaches' answer for every kind of call against every defense it meets, in every kind of
 *  situation. */
export const FILM = Object.fromEntries(
  SITUATION_KINDS.map((at) => [
    at,
    Object.fromEntries(
      OFFENSE.map((c) => [c, Object.fromEntries(faces(at).map((d) => [d, answer(c, d, at)]))]),
    ),
  ]),
) as Record<Situation, Record<string, Record<string, Reel>>>;

/** A kick's reel from where the receiving side starts (yards from its own goal, and share),
 *  where the kicking side starts when it keeps the ball, and the returns for a score. */
function kickReel(theirs: [number, number][], kept: [number, number][], scores: number): Reel {
  const reel = new Array(2 * KICK_BINS + 2).fill(0);
  for (const [spot, s] of theirs) reel[kickBin(spot)] += s * SNAPS;
  for (const [spot, s] of kept) reel[KICK_BINS + kickBin(spot)] += s * SNAPS;
  reel[2 * KICK_BINS] = scores * SNAPS;
  reel[2 * KICK_BINS + 1] = SNAPS;
  return reel;
}
/** The coaches' answer for a kick unit against a return unit. @play: football sense */
function kickAnswer(unit: string, ret: string): Reel {
  const hands = ret === 'hands-team',
    score = 0.005;
  if (unit.startsWith('onside')) {
    // seldom back against the hands team waiting for it, more often against a return unit
    const back = unit === 'onside-surprise' ? (hands ? 0.1 : 0.4) : hands ? 0.12 : 0.25;
    return kickReel([[55, 1 - back]], [[45, back]], 0);
  }
  if (unit === 'squib')
    return kickReel(
      [
        [30, 0.6],
        [35, 0.4],
      ],
      [],
      0,
    );
  if (unit === 'sky') return kickReel([[30, 0.97]], [[55, 0.03]], 0);
  if (unit === 'kickoff-mortar')
    return kickReel(
      [
        [20, 0.5],
        [25, 0.5],
      ],
      [],
      score,
    );
  // a deep kick: most are touchbacks, the rest returned to about the same
  const tb = unit === 'kickoff' ? 0.6 : 0.55,
    back = hands ? 0.2 : 0;
  return kickReel(
    [
      [25, tb + (1 - tb) * back],
      [20, (1 - tb) * (1 - back) * 0.3],
      [30, (1 - tb) * (1 - back) * 0.5],
      [40, (1 - tb) * (1 - back) * 0.2 - score],
    ],
    [],
    score,
  );
}
/** A punt from the kicking side's `at` against a return unit. @play: football sense */
function puntAnswer(unit: string, at: number, ret: string): Reel {
  const block = ret === 'punt-block' ? 0.02 : 0.005,
    // a return set: a few yards more on the return; a block or a safe set: a few fewer
    back =
      ret === 'punt-return-left' || ret === 'punt-return-right'
        ? 2
        : ret === 'punt-return'
          ? 0
          : -3,
    // the net: about forty, a rugby punt a little less returned, a pooch short and high
    net = unit === 'punt-pooch' ? (at >= 50 ? 32 : 30) : unit === 'punt-rugby' ? 38 : 40,
    lands = 100 - at - net + back,
    score = 0.005;
  if (lands < 10) {
    // pinned deep, or a touchback at the 20
    const tb = unit === 'punt-pooch' ? 0.1 : 0.3;
    return kickReel(
      [
        [20, tb * (1 - block)],
        [Math.max(5, lands), (1 - tb) * (1 - block) - score],
        [100 - at + 8, block],
      ],
      [],
      score,
    );
  }
  return kickReel(
    [
      [lands, 0.6 * (1 - block)],
      [lands - 5, 0.2 * (1 - block)],
      [lands + 8, 0.2 * (1 - block) - score],
      [100 - at + 8, block],
    ],
    [],
    score,
  );
}
const KICKOFFS = [
    'kickoff',
    'kickoff-left',
    'kickoff-right',
    'kickoff-mortar',
    'squib',
    'sky',
    'onside',
    'onside-bounce',
    'onside-surprise',
  ],
  RETURNS = ['return-middle', 'return-left', 'return-right', 'return-reverse', 'hands-team'],
  PUNT_RETURNS = [
    'punt-return',
    'punt-return-left',
    'punt-return-right',
    'punt-safe',
    'punt-block',
  ];
/** The coaches' answer for every kick against every return (a punt from its side's 30 and its
 *  60, `unit@spot`). */
export const KICK_FILM: Record<string, Record<string, Reel>> = Object.fromEntries([
  ...KICKOFFS.map((u) => [u, Object.fromEntries(RETURNS.map((r) => [r, kickAnswer(u, r)]))]),
  ...['punt', 'punt-rugby', 'punt-pooch'].flatMap((u) =>
    [30, 60].map((at) => [
      `${u}@${at}`,
      Object.fromEntries(PUNT_RETURNS.map((r) => [r, puntAnswer(u, at, r)])),
    ]),
  ),
]);
/** A fake that works gains what it needs and some; one that doesn't is stopped for nothing or
 *  thrown for a loss (it once had a stopped fake gaining a yard: a fourth and one taken every
 *  time). */
function fakeAnswer(works: number): Reel {
  return reelOf(
    [
      [4, works * 0.5],
      [8, works * 0.35],
      [15, works * 0.15],
      [0, (1 - works) * 0.6],
      [-3, (1 - works) * 0.4],
    ],
    0,
    0.2, // @play
  );
}
/** The coaches' answer for a fake against the unit set for the kick. @play: football sense */
export const FAKE_FILM: Record<string, Record<string, Reel>> = {
  'fake-punt': Object.fromEntries(
    PUNT_RETURNS.map((r) => [
      r,
      fakeAnswer(r === 'punt-safe' ? 0.25 : r === 'punt-block' ? 0.6 : 0.5),
    ]),
  ),
  'fake-field-goal': {
    'fg-block-edge': fakeAnswer(0.5),
    'fg-block-middle': fakeAnswer(0.4),
  },
};
