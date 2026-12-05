import historical from './history-baseline.json';
import rates from './game-stat-baseline.json';
import type { World, Player, Game } from './engine';
import { seeded, roster, bracket, playoffWeek, isHuman } from './engine';
import { skillOf, type Skill } from './ratings';
import { byDepthPreference } from './schemes';
import { findGame, isPostseasonId, postseasonOf } from './postseason';
import * as DM from './det-math';
import * as FCS from './fcs';
export const HISTORY_BASELINE = historical;
export const GAME_STAT_BASELINE = rates;
export const STAT_KEYS = [
  'passAttempts',
  'completions',
  'passYards',
  'passTD',
  'passINT',
  'rushAttempts',
  'rushYards',
  'rushTD',
  'receptions',
  'recYards',
  'recTD',
  'tackles',
  'sacks',
  'interceptions',
  'fieldGoals',
  'xp',
  'twoPoints',
  'safeties',
  'punts',
  'puntYards',
  'fumbles',
  'fumblesLost',
  'fumbleRecoveries',
  'defTD',
  'returnTD',
  'returnYards',
  'fieldGoalAttempts',
  'xpAttempts',
  'twoAttempts',
] as const;
export type Stat = (typeof STAT_KEYS)[number];
export type Vector = number[];
export const STAT_LABELS: Record<Stat, string> = {
  passAttempts: 'Pass attempts',
  completions: 'Completions',
  passYards: 'Passing yards',
  passTD: 'Passing TD',
  passINT: 'Interceptions thrown',
  rushAttempts: 'Rush attempts',
  rushYards: 'Rushing yards',
  rushTD: 'Rushing TD',
  receptions: 'Receptions',
  recYards: 'Receiving yards',
  recTD: 'Receiving TD',
  tackles: 'Tackles',
  sacks: 'Sacks',
  interceptions: 'Interceptions',
  fieldGoals: 'Field goals',
  xp: 'Extra points',
  twoPoints: 'Two-point conversions',
  safeties: 'Safeties',
  punts: 'Punts',
  puntYards: 'Punt yards',
  fumbles: 'Fumbles',
  fumblesLost: 'Fumbles lost',
  fumbleRecoveries: 'Fumble recoveries',
  defTD: 'Defensive TD',
  returnTD: 'Return TD',
  returnYards: 'Return yards',
  fieldGoalAttempts: 'Field goal attempts',
  xpAttempts: 'Extra point attempts',
  twoAttempts: 'Two-point attempts',
};
export const RECORD_STATS: Stat[] = [
  'passYards',
  'passTD',
  'rushYards',
  'rushTD',
  'receptions',
  'recYards',
  'recTD',
  'tackles',
  'sacks',
  'interceptions',
  'fieldGoals',
];
export type Scope = 'game' | 'season' | 'career';
export type Line = [id: string, name: string, position: string, school: string, stats: Vector];
export type GameBox = {
  engine?: 'plays-v1';
  plays?: import('./football').PlayEvent[];
  summary?: {
    plays: Record<string, number>;
    possessions: Record<string, number>;
    penalties: Record<string, { count: number; yards: number }>;
    overtime: number;
  };
  id: string;
  year: number;
  week: number;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  playoff: boolean;
  manual: boolean;
  lines: Line[];
  unassigned?: Record<string, Vector>;
  /** Player lines were folded into team totals when the season closed (see compactBoxes). */
  summarized?: boolean;
};
export type Career = {
  id: string;
  name: string;
  position: string;
  school: string;
  years: Record<string, Vector>;
  partial: boolean;
};
export type RecordEntry = [id: string, name: string, first: number, last: number, value: number];
export type Books = Record<string, Partial<Record<Scope, Partial<Record<Stat, RecordEntry[]>>>>>;
export type Statistics = {
  version: 1;
  year: number;
  startYear: number;
  startWeek: number;
  partial: boolean;
  initialPartial?: boolean;
  ignoredPlayoff: Record<string, string>;
  boxes: Record<string, GameBox>;
  /** The closed season's player lines, kept once box scores are summarized. */
  season?: Line[];
  careers: Record<string, Career>;
  books: Books;
  titles: Record<string, number[]>;
  teamRecords: Record<string, { wins: number; losses: number; seasons: number }>;
  settled: number[];
  milestones: Record<string, { rush1000: number; rec1000: number; pass3000: number }>;
};
export const emptyStats = (): Vector => Array(STAT_KEYS.length).fill(0);
const index = Object.fromEntries(STAT_KEYS.map((s, i) => [s, i])) as Record<Stat, number>;
export const stat = (v: Vector | undefined, key: Stat) => v?.[index[key]] || 0;
export function add(a: Vector, b: Vector) {
  for (let i = 0; i < STAT_KEYS.length; i++) a[i] = (a[i] || 0) + (b[i] || 0);
  return a;
}
export const points = (v: Vector) =>
  6 * (stat(v, 'rushTD') + stat(v, 'recTD') + stat(v, 'defTD') + stat(v, 'returnTD')) +
  3 * stat(v, 'fieldGoals') +
  stat(v, 'xp') +
  2 * (stat(v, 'twoPoints') + stat(v, 'safeties'));
const key = (school: string, id: string) => school + '|' + id;
const smallId = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36);
};
const cap = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export function initializeStatistics(w: World) {
  if (!w.statistics) {
    w.statistics = {
      version: 1,
      year: w.year,
      startYear: w.year,
      startWeek: w.week,
      partial: w.season?.games.some((g) => g.winner) || w.phase !== 'regular',
      ignoredPlayoff: Object.fromEntries(
        Object.entries(w.picks || {}).map(([k, v]) => [k, JSON.stringify(v)]),
      ),
      boxes: {},
      careers: {},
      books: {},
      titles: {},
      teamRecords: {},
      settled: [],
      milestones: {},
    };
    for (const h of w.history) {
      (w.statistics.titles[h.champion] ??= []).push(h.year);
    }
    for (const years of Object.values(w.statistics.titles)) years.sort((a, b) => a - b);
  }
  w.statistics.initialPartial ??=
    w.statistics.partial && w.statistics.year === w.statistics.startYear;
  return w.statistics;
}
function weighted<T>(values: T[], weight: (v: T, i: number) => number, r: () => number) {
  if (!values.length) return undefined;
  const ws = values.map(weight),
    total = ws.reduce((n, v) => n + v, 0);
  let x = r() * total;
  return values.find((v, i) => (x -= ws[i]) <= 0) || values[values.length - 1];
}
/** Find a feasible scoring breakdown for the authoritative final score. */
export function scoreParts(score: number) {
  let best = { td: 0, fg: 0, xp: 0, two: 0, safety: 0, cost: Infinity };
  for (let td = 0; td <= Math.floor(score / 6); td++)
    for (let fg = 0; fg <= Math.floor(score / 3); fg++)
      for (let safety = 0; safety <= 2; safety++) {
        const extra = score - 6 * td - 3 * fg - 2 * safety;
        if (extra < 0 || extra > td * 2) continue;
        const two = Math.max(0, extra - td),
          xp = extra - two * 2,
          miss = Math.max(0, td - xp - two),
          cost = safety * 20 + miss * 5 + two * 1.5 + fg * 0.35 + Math.max(0, fg - 3) * 2;
        if (cost < best.cost) best = { td, fg, xp, two, safety, cost };
      }
  if (!Number.isFinite(best.cost))
    throw Error('Final score cannot be reconciled with football scoring.');
  return best;
}
function finalScores(w: World, g: Game) {
  if (g.homeScore !== undefined && g.awayScore !== undefined) return;
  const r = seeded(w.seed + ':box-score:' + w.year + ':' + g.id),
    high = 21 + Math.floor(r() * 24),
    low = 3 + Math.floor(r() * (high - 3));
  g.homeScore = g.winner === g.home ? high : low;
  g.awayScore = g.winner === g.away ? high : low;
}
/** Preserve the statistical sim's mix of positions; each position gives its opportunities
 * to the players in chart order. Unmanaged teams keep their original ability order. */
function statRoster(w: World, school: string) {
  const players = roster(w, school)
    .filter((p) => !p.redshirt)
    .sort((a, b) => b.ability - a.ability);
  for (const [position, order] of Object.entries(w.football?.teams[school]?.depth ?? {})) {
    if (!order.length) continue;
    const group = players.filter((p) => p.position === position).sort(byDepthPreference(order));
    let next = 0;
    for (let i = 0; i < players.length; i++) {
      if (players[i].position === position) players[i] = group[next++];
    }
  }
  return players;
}

/** Statistical allocation model, calibrated to 2025 aggregate play-stat rates; not a drive engine. */
export function makeBox(w: World, g: Game, playoff = false, manual = false): GameBox {
  if (!g.winner) throw Error('A box score needs a completed game.');
  finalScores(w, g);
  const box: GameBox = {
      id: g.id,
      year: w.year,
      week: g.week,
      home: g.home,
      away: g.away,
      homeScore: g.homeScore!,
      awayScore: g.awayScore!,
      playoff,
      manual,
      lines: [],
    },
    r = seeded(w.seed + ':box:' + w.year + ':' + g.id),
    lines = new Map<string, Line>(),
    teams = [g.home, g.away],
    active = new Map(teams.map((n) => [n, statRoster(w, n)]));
  const line = (p: Player | undefined, school: string) => {
      if (!p) {
        box.unassigned ??= {};
        return (box.unassigned[school] ??= emptyStats());
      }
      let row = lines.get(p.id);
      if (!row) {
        row = [p.id, p.name, p.position, school, emptyStats()];
        lines.set(p.id, row);
      }
      return row[4];
    },
    bump = (p: Player | undefined, school: string, k: Stat, n = 1) => {
      line(p, school)[index[k]] += n;
    },
    group = (school: string, positions: string[], limit: number) => {
      const all = active.get(school) || [],
        ps = all.filter((p) => positions.includes(p.position)).slice(0, limit);
      return ps.length ? ps : all.slice(0, Math.min(3, limit));
    },
    choose = (ps: Player[], steep = 0.7) =>
      weighted(ps, (p, i) => DM.exp(-i * steep) * DM.pow(Math.max(15, p.ability) / 70, 2), r),
    rating = (p: Player | undefined, s: Skill) => (p ? skillOf(p.ratings, s) : 25),
    // a passer's accuracy across short, medium and deep throws
    accuracy = (p: Player | undefined) =>
      (rating(p, 'shortAccuracy') + rating(p, 'mediumAccuracy') + rating(p, 'deepAccuracy')) / 3;
  for (const school of teams) {
    const opponent = teams.find((n) => n !== school)!,
      score = school === g.home ? box.homeScore : box.awayScore,
      parts = scoreParts(score),
      qbs = group(school, ['QB'], 2),
      backs = group(school, ['RB'], 3),
      receivers = group(school, ['WR', 'TE', 'RB'], 8),
      defenders = group(opponent, ['DL', 'LB', 'CB', 'S'], 16),
      cover = group(opponent, ['CB', 'S', 'LB'], 9),
      defAbility = defenders.reduce((n, p) => n + p.ability, 0) / Math.max(1, defenders.length),
      qb = qbs[0],
      passCount = cap(
        Math.round(
          rates.passAttemptsMedian + (r() - 0.5) * 20 + (accuracy(qb) - defAbility) * 0.08,
        ),
        15,
        55,
      ),
      rushCount = cap(Math.round(rates.rushAttemptsMedian + (r() - 0.5) * 18), 18, 52),
      completions: { qb: Player | undefined; receiver: Player | undefined }[] = [],
      rushes: (Player | undefined)[] = [];
    for (let i = 0; i < passCount; i++) {
      const passer = r() < 0.96 ? qb : qbs[1] || qb,
        receiver = choose(receivers, 0.32);
      bump(passer, school, 'passAttempts');
      const complete =
        r() < cap(rates.completionRate + (accuracy(passer) - defAbility) * 0.002, 0.38, 0.79);
      if (complete) {
        let yards = Math.round(
          rates.passYardsPerCompletion -
            5 +
            r() * 10 +
            (rating(receiver, 'speed') - defAbility) * 0.05,
        );
        if (r() < 0.045) yards += 12 + Math.floor(r() * 35);
        yards = cap(yards, 1, 80);
        bump(passer, school, 'completions');
        bump(passer, school, 'passYards', yards);
        bump(receiver, school, 'receptions');
        bump(receiver, school, 'recYards', yards);
        completions.push({ qb: passer, receiver });
      } else if (
        r() <
        cap(
          rates.interceptionRate / Math.max(0.1, 1 - rates.completionRate) +
            (defAbility - rating(passer, 'reading')) * 0.001,
          0.02,
          0.14,
        )
      ) {
        bump(passer, school, 'passINT');
        bump(choose(cover, 0.15), opponent, 'interceptions');
      }
    }
    for (let i = 0; i < rushCount; i++) {
      const runner = r() < 0.14 ? qb : choose(backs, 1);
      let yards = Math.round(
        rates.rushYardsPerAttempt - 3 + r() * 6 + ((runner?.ability || 30) - defAbility) * 0.035,
      );
      if (r() < 0.05) yards += 8 + Math.floor(r() * 23);
      if (r() < 0.08) yards = -1 - Math.floor(r() * 5);
      bump(runner, school, 'rushAttempts');
      bump(runner, school, 'rushYards', yards);
      rushes.push(runner);
    }
    const sacks = cap(Math.floor(r() * 5 + (defAbility - rating(qb, 'reading')) * 0.04), 0, 7);
    for (let i = 0; i < sacks; i++) {
      bump(qb, school, 'rushAttempts');
      bump(qb, school, 'rushYards', -(3 + Math.floor(r() * 6)));
      const defender = choose(group(opponent, ['DL', 'LB'], 8), 0.22);
      bump(defender, opponent, 'sacks');
      bump(defender, opponent, 'tackles');
    }
    // Touchdowns are assigned to distinct completed pass/rush events, never beyond opportunities.
    let passTD = 0;
    for (let i = 0; i < parts.td; i++) if (r() < 0.61) passTD++;
    passTD = Math.min(passTD, completions.length);
    const catches = [...completions];
    for (let i = 0; i < passTD; i++) {
      const n = Math.floor(r() * catches.length),
        event = catches.splice(n, 1)[0];
      bump(event.qb, school, 'passTD');
      bump(event.receiver, school, 'recTD');
    }
    for (let i = 0; i < parts.td - passTD; i++) {
      const runner = rushes.splice(Math.floor(r() * rushes.length), 1)[0] || backs[0] || qb;
      bump(runner, school, 'rushTD');
    }
    const kicker = group(school, ['K'], 1)[0] || group(school, ['P'], 1)[0];
    bump(kicker, school, 'fieldGoals', parts.fg);
    bump(kicker, school, 'xp', parts.xp);
    bump(qb, school, 'twoPoints', parts.two);
    bump(choose(group(school, ['DL', 'LB'], 6), 0.25), school, 'safeties', parts.safety);
    const tackleCount = rushCount + completions.length + Math.floor(r() * 12);
    for (let i = 0; i < tackleCount; i++) bump(choose(defenders, 0.04), opponent, 'tackles');
    const punter = group(school, ['P'], 1)[0] || kicker,
      punts = cap(Math.round(7 - score / 12 + (r() - 0.5) * 3), 1, 10);
    bump(punter, school, 'punts', punts);
    bump(
      punter,
      school,
      'puntYards',
      Math.round(punts * (34 + rating(punter, 'kickPower') * 0.1 + (r() - 0.5) * 8)),
    );
  }
  box.lines = [...lines.values()].filter((row) => row[4].some((n) => n !== 0));
  return box;
}
export function boxTotals(box: GameBox, school: string) {
  return box.lines
    .filter((l) => l[3] === school)
    .reduce((v, l) => add(v, l[4]), [...(box.unassigned?.[school] || emptyStats())]);
}
const seasonCache = new WeakMap<World, Line[]>();
export function recordBox(w: World, box: GameBox) {
  seasonCache.delete(w);
  initializeStatistics(w).boxes[box.id] = box;
}
export function trackGame(w: World, g: Game, manual = false) {
  seasonCache.delete(w);
  const s = initializeStatistics(w);
  s.boxes[g.id] = makeBox(w, g, false, manual);
}
export function syncPlayoffStats(w: World) {
  seasonCache.delete(w);
  const s = initializeStatistics(w),
    keep = new Set<string>();
  bracket(w).rounds.forEach((round, i) => {
    for (const g of round) {
      if (g.bye || !g.a || !g.b || !g.winner) continue;
      const id = 'playoff:' + g.id;
      keep.add(id);
      const old = s.boxes[id];
      if (!old && s.ignoredPlayoff[g.id] === JSON.stringify(w.picks[g.id])) continue;
      delete s.ignoredPlayoff[g.id];
      if (
        old &&
        old.home === g.a &&
        old.away === g.b &&
        (old.homeScore > old.awayScore ? g.a : g.b) === g.winner
      )
        continue;
      const game: Game = {
        id,
        home: g.a,
        away: g.b,
        week: playoffWeek(w, i),
        kind: 'playoff',
        winner: g.winner,
      };
      s.boxes[id] = makeBox(w, game, true);
    }
  });
  for (const [id, b] of Object.entries(s.boxes))
    if (b.playoff && id.startsWith('playoff:') && !keep.has(id)) delete s.boxes[id];
}
export function reconcileStatistics(w: World) {
  seasonCache.delete(w);
  const s = initializeStatistics(w);
  if (s.year !== w.year) {
    s.year = w.year;
    s.boxes = {};
    delete s.season;
    s.partial = false;
    s.ignoredPlayoff = {};
  }
  const games = new Map(w.season.games.map((g) => [g.id, g]));
  for (const [id, box] of Object.entries(s.boxes)) {
    if (box.playoff) {
      // FCS playoff games are kept while this season's FCS field stands.
      if (id.startsWith('fcs:') ? !w.fcs?.field.length : !w.field.length) delete s.boxes[id];
      continue;
    }
    if (isPostseasonId(id)) {
      const pg = findGame(w, id);
      if (
        !pg?.winner ||
        pg.home !== box.home ||
        pg.away !== box.away ||
        pg.homeScore !== box.homeScore ||
        pg.awayScore !== box.awayScore
      )
        delete s.boxes[id];
      continue;
    }
    const g = games.get(id);
    if (
      g?.winner &&
      g.home === box.away &&
      g.away === box.home &&
      g.homeScore === box.awayScore &&
      g.awayScore === box.homeScore
    ) {
      [box.home, box.away] = [box.away, box.home];
      [box.homeScore, box.awayScore] = [box.awayScore, box.homeScore];
    }
    if (
      !g?.winner ||
      g.home !== box.home ||
      g.away !== box.away ||
      g.homeScore !== box.homeScore ||
      g.awayScore !== box.awayScore
    )
      delete s.boxes[id];
    else box.week = g.week;
  }
  const known = new Set([...w.players.map((p) => p.id), ...(w.alumni || []).map((p) => p.id)]);
  for (const [k, c] of Object.entries(s.careers)) if (!known.has(c.id)) delete s.careers[k];
}
export function seasonStats(w: World, school?: string) {
  let rows = w.statistics?.season || seasonCache.get(w);
  if (!rows) {
    const out = new Map<string, Line>();
    for (const box of Object.values(w.statistics?.boxes || {}))
      for (const row of box.lines) {
        const k = key(row[3], row[0]);
        let old = out.get(k);
        if (!old) {
          old = [row[0], row[1], row[2], row[3], emptyStats()];
          out.set(k, old);
        }
        add(old[4], row[4]);
      }
    rows = [...out.values()];
    seasonCache.set(w, rows);
  }
  return school ? rows.filter((r) => r[3] === school) : rows;
}
function partialCareer(w: World, id: string, years?: Map<string, number>) {
  const s = initializeStatistics(w),
    age = (years ? years.get(id) : w.players.find((p) => p.id === id)?.year) || 0,
    elapsed = w.year - s.startYear;
  return s.partial || age > elapsed || (!!s.initialPartial && age === elapsed);
}
export function careerStats(w: World, id: string, school?: string) {
  const rows: Career[] = Object.values(w.statistics?.careers || {})
    .filter((c) => c.id === id && (!school || c.school === school))
    .map((c) => ({ ...c, years: { ...c.years } }));
  for (const row of seasonStats(w, school).filter((r) => r[0] === id)) {
    let c = rows.find((c) => c.school === row[3]);
    if (!c) {
      c = {
        id: row[0],
        name: row[1],
        position: row[2],
        school: row[3],
        years: {},
        partial: partialCareer(w, id),
      };
      rows.push(c);
    }
    c.years[String(w.year)] = row[4];
  }
  return rows;
}
export function careerTotal(c: Career) {
  return Object.values(c.years).reduce((v, a) => add(v, a), emptyStats());
}
function put(books: Books, school: string, scope: Scope, metric: Stat, entry: RecordEntry) {
  if (entry[4] <= 0) return;
  const scopes = (books[school] ??= {}),
    stats = (scopes[scope] ??= {}),
    rows = (stats[metric] ??= []);
  const at = rows.findIndex((r) => r[0] === entry[0]);
  // a new entry below a full top ten would be sorted straight back out
  if (at < 0 && rows.length >= 10 && entry[4] < rows[9][4]) return;
  if (at >= 0) rows.splice(at, 1);
  rows.push(entry);
  rows.sort((a, b) => b[4] - a[4] || DM.byText(a[0], b[0]));
  stats[metric] = rows.slice(0, 10);
}
export function settleStatistics(w: World, champion: string) {
  const s = initializeStatistics(w);
  if (s.settled.includes(w.year)) return;
  syncPlayoffStats(w);
  const ages = new Map<string, number>();
  for (const p of w.players) if (!ages.has(p.id)) ages.set(p.id, p.year);
  for (const row of seasonStats(w)) {
    const k = key(row[3], row[0]);
    let c = s.careers[k];
    if (!c)
      c = s.careers[k] = {
        id: row[0],
        name: row[1],
        position: row[2],
        school: row[3],
        years: {},
        partial: partialCareer(w, row[0], ages),
      };
    c.years[String(w.year)] = row[4];
    const years = Object.keys(c.years).map(Number),
      tot = careerTotal(c);
    for (const metric of RECORD_STATS) {
      put(s.books, row[3], 'season', metric, [
        row[0] + ':' + w.year,
        row[1],
        w.year,
        w.year,
        stat(row[4], metric),
      ]);
      put(s.books, row[3], 'career', metric, [
        row[0],
        row[1],
        Math.min(...years),
        Math.max(...years),
        stat(tot, metric),
      ]);
    }
    const m = (s.milestones[row[3]] ??= { rush1000: 0, rec1000: 0, pass3000: 0 });
    if (stat(row[4], 'rushYards') >= 1000) m.rush1000++;
    if (stat(row[4], 'recYards') >= 1000) m.rec1000++;
    if (stat(row[4], 'passYards') >= 3000) m.pass3000++;
  }
  for (const box of Object.values(s.boxes))
    for (const row of box.lines)
      for (const metric of RECORD_STATS)
        put(s.books, row[3], 'game', metric, [
          row[0] + ':' + smallId(box.id) + ':' + w.year,
          row[1],
          w.year,
          w.year,
          stat(row[4], metric),
        ]);
  (s.titles[champion] ??= []).push(w.year);
  for (const school of w.schools) {
    const rec = (s.teamRecords[school.name] ??= { wins: 0, losses: 0, seasons: 0 });
    for (const g of w.season.games.filter(
      (g) => g.winner && [g.home, g.away].includes(school.name),
    ))
      g.winner === school.name ? rec.wins++ : rec.losses++;
    // the FCS's own bowl counts like any bowl
    const celebration = w.fcs?.year === w.year ? w.fcs.celebration : undefined;
    for (const g of [
      ...(postseasonOf(w)?.titleGames || []),
      ...(postseasonOf(w)?.bowls || []),
      ...(celebration ? [celebration] : []),
    ])
      if (g.winner && [g.home, g.away].includes(school.name))
        g.winner === school.name ? rec.wins++ : rec.losses++;
    for (const b of Object.values(s.boxes).filter(
      (b) => b.playoff && !b.id.startsWith('fcs:') && [b.home, b.away].includes(school.name),
    ))
      (b.homeScore > b.awayScore ? b.home : b.away) === school.name ? rec.wins++ : rec.losses++;
    // the FCS playoff counts from its bracket, which holds every result, boxed or not
    if (w.fcs?.year === w.year && w.fcs.field.length)
      for (const g of FCS.bracket(w).rounds.flat())
        if (!g.bye && g.a && g.b && g.winner && [g.a, g.b].includes(school.name))
          g.winner === school.name ? rec.wins++ : rec.losses++;
    rec.seasons++;
  }
  s.settled.push(w.year);
  compactBoxes(w);
}
/**
 * Once a season is settled, careers and record books hold every player line, so box scores of
 * games without a human school keep only team totals. The season's player lines stay in
 * `season`, in the same order, so leaders, awards and the draft read exactly what they did.
 * Human schools keep full box scores until the next season starts; play logs are dropped.
 */
function compactBoxes(w: World) {
  const s = initializeStatistics(w);
  s.season = seasonStats(w);
  seasonCache.delete(w);
  for (const [id, b] of Object.entries(s.boxes)) {
    delete b.plays;
    if (isHuman(w, b.home) || isHuman(w, b.away)) continue;
    if (b.summarized) continue;
    s.boxes[id] = {
      ...b,
      lines: [],
      unassigned: { [b.home]: boxTotals(b, b.home), [b.away]: boxTotals(b, b.away) },
      summarized: true,
    };
  }
}
export type Leader = {
  id: string;
  name: string;
  first: number;
  last: number;
  value: number;
  rank: number;
};
export function recordLeaders(
  w: World,
  school: string,
  scope: Scope,
  metric: Stat,
  includeCurrent = true,
): Leader[] {
  // Record books start with the dynasty: no file brings real players' records.
  const rows: Omit<Leader, 'rank'>[] = [];
  const simulated = new Map<string, RecordEntry>(
    (w.statistics?.books[school]?.[scope]?.[metric] || []).map((r) => [r[0], r]),
  );
  if (includeCurrent) {
    if (scope === 'season')
      for (const row of seasonStats(w, school))
        simulated.set(row[0] + ':' + w.year, [
          row[0] + ':' + w.year,
          row[1],
          w.year,
          w.year,
          stat(row[4], metric),
        ]);
    else if (scope === 'career') {
      const ids = new Set([
        ...Object.values(w.statistics?.careers || {})
          .filter((c) => c.school === school)
          .map((c) => c.id),
        ...seasonStats(w, school).map((r) => r[0]),
      ]);
      for (const id of ids)
        for (const c of careerStats(w, id, school)) {
          const years = Object.keys(c.years).map(Number);
          if (years.length)
            simulated.set(id, [
              id,
              c.name,
              Math.min(...years),
              Math.max(...years),
              stat(careerTotal(c), metric),
            ]);
        }
    } else
      for (const box of Object.values(w.statistics?.boxes || {}))
        for (const row of box.lines.filter((r) => r[3] === school)) {
          const id = row[0] + ':' + smallId(box.id) + ':' + w.year;
          simulated.set(id, [id, row[1], w.year, w.year, stat(row[4], metric)]);
        }
  }
  rows.push(
    ...[...simulated.values()]
      .filter((r) => r[4] > 0)
      .map((r) => ({
        id: r[0],
        name: r[1],
        first: r[2],
        last: r[3],
        value: r[4],
      })),
  );
  rows.sort((a, b) => b.value - a.value || DM.byText(a.id, b.id));
  let rank = 0,
    last: number | undefined;
  return rows.map((r, i) => {
    if (r.value !== last) {
      rank = i + 1;
      last = r.value;
    }
    return { ...r, rank };
  });
}
export function recordStanding(
  w: World,
  school: string,
  scope: Scope,
  metric: Stat,
  value: number,
) {
  const rows = recordLeaders(w, school, scope, metric);
  return {
    rank: 1 + rows.filter((r) => r.value > value).length,
    record: rows[0]?.value ?? null,
    gap: Math.max(0, (rows[0]?.value || 0) - value),
  };
}
