// The transfer portal's decision to leave. Players weigh playing time first (games started and
// where they sit on the depth chart), then winning, a coaching change and pay, the way real
// portal entries cluster among capable backups. Before departures are processed a school can
// answer with a promise of a bigger role or a raise; a promise that is not kept costs trust.
import type { World, Player, Action } from './engine';
import { roster, isHuman, staffRuns, financialBidRoom, money, conferenceOf } from './engine';
import { divisionOf } from './divisions';
import { graduating } from './draft';
import { staffOf } from './staff';
import { has } from './school-tree';
import type { Match } from './football';
import { byDepthPreference } from './schemes';
import * as DM from './det-math';
import * as PAY from './player-pay';

export type PortalRole = 'starter' | 'rotation' | 'backup' | 'buried';
export type PortalReason = { label: string; factor: number };
export type PortalRisk = {
  chance: number;
  role: PortalRole;
  depth: number;
  starts: number;
  games: number;
  reasons: PortalReason[];
};
/** Starters at each position, matching the lineup used for strength and the game engine. */
export const STARTERS: Record<string, number> = {
  QB: 1,
  RB: 1,
  WR: 3,
  TE: 1,
  OL: 5,
  DL: 4,
  LB: 3,
  CB: 2,
  S: 2,
  K: 1,
  P: 1,
};
/** Regular rotation behind the starters: snaps on most game days without starting. */
const ROTATION: Record<string, number> = {
  QB: 0,
  RB: 1,
  WR: 2,
  TE: 1,
  OL: 2,
  DL: 2,
  LB: 1,
  CB: 1,
  S: 1,
  K: 0,
  P: 0,
};
const BASE: Record<PortalRole, number> = {
  starter: 0.02,
  rotation: 0.07,
  backup: 0.15,
  buried: 0.26,
};
/** A school's level: power FBS, the rest of FBS, or FCS. */
const levelOf = (w: World, school: string) =>
  divisionOf(w, school) === 'FCS' ? 2 : conferenceOf(w, school)?.tier === 'power' ? 0 : 1;
const levelBars = new WeakMap<Player[], number[]>();
/**
 * The typical starter one level up, for each level: what a player has to be to start at a
 * bigger program. Power schools have no level above them.
 */
function barAbove(w: World, school: string) {
  let bars = levelBars.get(w.players);
  if (!bars) {
    const by: number[][] = [[], [], []];
    for (const p of w.players) by[levelOf(w, p.school)].push(p.ability);
    const mid = by.map((a) => (a.sort((x, y) => x - y), a[Math.floor(a.length * 0.6)] ?? 100));
    bars = [Infinity, mid[0], mid[1]];
    levelBars.set(w.players, bars);
  }
  return bars[levelOf(w, school)];
}
const starBars = new WeakMap<Player[], number[]>();
/**
 * Transfer stars on the same scale as the whole sport's players: five stars for the top half of
 * one percent, four for the top five percent, three for the top forty, two below.
 */
export function transferStars(w: World, ability: number) {
  let bars = starBars.get(w.players);
  if (!bars) {
    const all = w.players.map((p) => p.ability).sort((a, b) => b - a),
      at = (f: number) => all[Math.min(all.length - 1, Math.floor(all.length * f))] ?? 100;
    bars = [at(0.005), at(0.05), at(0.4)];
    starBars.set(w.players, bars);
  }
  return ability >= bars[0] ? 5 : ability >= bars[1] ? 4 : ability >= bars[2] ? 3 : 2;
}
export const ROLE_LABELS: Record<PortalRole, string> = {
  starter: 'Starter',
  rotation: 'Rotation player',
  backup: 'Backup',
  buried: 'Deep reserve',
};
/** Promises of a bigger role each school can make in one offseason. */
export const PROMISES = 5;
export const retentionOpen = (w: World) =>
  ['championship', 'playoff', 'departures'].includes(w.phase);
/**
 * Where keeping a player stands on the calendar: talks (raises and promises) run from the end of
 * the regular season until the portal opens; in the transfer window a player who left is kept
 * only with a portal offer; from then until the next regular season ends nothing is open.
 */
export function retentionStage(
  w: World,
): 'Open' | 'Through the Portal' | 'After the Regular Season' {
  if (retentionOpen(w)) return 'Open';
  if (w.phase === 'transfers') return 'Through the Portal';
  return 'After the Regular Season';
}

type Context = {
  depth: Map<string, number>;
  ahead: Map<string, number>;
  games: number;
  starts: boolean;
  pct: number;
  newCoach: boolean;
  /** The typical starter one level up. */
  bar: number;
};
function context(w: World, school: string, leaving: (p: Player) => boolean): Context {
  const ps = roster(w, school).filter((p) => !leaving(p)),
    plan = w.football?.teams[school],
    depth = new Map<string, number>(),
    ahead = new Map<string, number>();
  for (const pos of Object.keys(STARTERS)) {
    const prefs = plan?.depth?.[pos] || [],
      compare = byDepthPreference(prefs),
      group = ps
        .filter((p) => p.position === pos)
        .sort((a, b) => compare(a, b) || DM.byText(a.id, b.id)),
      starters = group.slice(0, STARTERS[pos]),
      weakest = starters.length ? Math.min(...starters.map((p) => p.ability)) : 0;
    group.forEach((p, i) => {
      depth.set(p.id, i);
      ahead.set(p.id, weakest);
    });
  }
  let wins = 0,
    games = 0;
  for (const g of w.season.games)
    if (g.winner && (g.home === school || g.away === school)) {
      games++;
      if (g.winner === school) wins++;
    }
  const head = staffOf(w, school).HC;
  return {
    depth,
    ahead,
    games,
    starts: ps.some((p) => (p.starts ?? 0) > 0),
    pct: games ? wins / games : 0.5,
    newCoach: !!head && head.since === w.year && w.history.some((h) => h.year < w.year),
    bar: barAbove(w, school),
  };
}
const contexts = new WeakMap<World, Map<string, Context>>();
function cached(w: World, school: string) {
  let map = contexts.get(w);
  if (!map) contexts.set(w, (map = new Map()));
  let c = map.get(school);
  if (!c) map.set(school, (c = context(w, school, graduating)));
  return c;
}
const markets = new WeakMap<Player[], number[]>();
/** Median pay for players of each ability, league-wide, as the going rate. */
export function marketPay(w: World, ability: number) {
  let table = markets.get(w.players);
  if (!table) {
    const buckets: number[][] = Array.from({ length: 21 }, () => []);
    for (const p of w.players)
      if (p.salary > 0) buckets[Math.min(20, Math.floor(p.ability / 5))].push(p.salary);
    // a better player never goes for less: a band no paid player sits in yet (the very top, in a
    // world where no one is rated that high) takes the rate of the band below it
    table = [];
    for (const b of buckets) {
      b.sort((x, y) => x - y);
      table.push(Math.max(table.at(-1) ?? 0, b[Math.floor(b.length / 2)] ?? 0));
    }
    markets.set(w.players, table);
  }
  return table[Math.min(20, Math.max(0, Math.floor(ability / 5)))];
}
function risk(w: World, p: Player, c: Context): PortalRisk {
  const rank = c.depth.get(p.id) ?? 99,
    n = STARTERS[p.position] ?? 1,
    byDepth: PortalRole =
      rank < n
        ? 'starter'
        : rank < n + (ROTATION[p.position] ?? 0)
          ? 'rotation'
          : rank < 2 * n + (ROTATION[p.position] ?? 0)
            ? 'backup'
            : 'buried',
    starts = p.starts ?? 0,
    share = c.games ? starts / c.games : 0,
    role: PortalRole = !c.starts
      ? byDepth
      : share >= 0.5
        ? 'starter'
        : byDepth === 'starter' || share >= 0.15
          ? 'rotation'
          : byDepth,
    reasons: PortalReason[] = [];
  let chance = BASE[role];
  const apply = (label: string, factor: number) => {
    chance *= factor;
    reasons.push({ label, factor });
  };
  reasons.push({
    label:
      ROLE_LABELS[role] +
      (c.starts
        ? ` · ${starts} of ${c.games} games started`
        : ` · No. ${rank + 1} on the depth chart`),
    factor: BASE[role] / BASE.rotation,
  });
  if (role !== 'starter' && p.ability >= (c.ahead.get(p.id) ?? 100) - 2)
    apply('As good as a starter ahead of him', 1.5);
  if (role !== 'starter' && role !== 'rotation' && (p.entryStars ?? 0) >= 4)
    apply('Former blue-chip recruit wants to play', 1.3);
  // Good players at smaller programs move up, the way the real portal's best entries do.
  if ((role === 'starter' || role === 'rotation') && p.ability >= c.bar + 2)
    apply('Good enough to start at a bigger program', role === 'starter' ? 5 : 2.5);
  if (has(w, p.school, 'degree-completion')) apply('Degree-completion program', 0.5);
  if (p.redshirt) apply('Redshirting this season', 0.6);
  if (p.year === 0) apply('First-year player still settling in', 0.8);
  if (c.pct < 0.35) apply('Losing season', 1.35);
  else if (c.pct >= 0.75) apply('Winning program', 0.8);
  if (c.newCoach) apply('New head coach', 1.3);
  const market = marketPay(w, p.ability);
  if (p.raised === w.year) apply('Received a retention raise', PAY.RAISE_FACTOR);
  else if (PAY.payFactor(p.salary, market) > 1)
    apply('Paid below the going rate', PAY.payFactor(p.salary, market));
  else if (PAY.payFactor(p.salary, market) < 1)
    apply('Paid above the going rate', PAY.payFactor(p.salary, market));
  // A promise renewed this year does not wipe out last year's broken one: it still counts, and
  // a second promise from the same staff carries less weight than the first.
  const last = p.promised === w.year ? p.promisedBefore : p.promised,
    broken = last === w.year - 1 && role !== 'starter';
  if (broken) apply('Promised role last year did not come', 1.6);
  if (p.promised === w.year)
    apply(
      broken ? 'Promised a bigger role again' : 'Promised a bigger role',
      broken ? 0.75 : PAY.PROMISE_FACTOR,
    );
  return {
    chance: Math.max(0.005, Math.min(0.6, chance)),
    role,
    depth: rank + 1,
    starts,
    games: c.games,
    reasons,
  };
}
/** Whether a player still under contract might enter the portal after this season. */
export const atRisk = (w: World, p: Player) =>
  p.end > w.year + 1 && !graduating(p) && !transferUsed(w, p);
/** Under the one-transfer rule, a player who already moved schools can't enter the portal again. */
export const transferUsed = (w: World, p: Player) =>
  w.settings?.transferRule === 'once' && (p.transfers ?? 0) > 0;
export function portalRisk(w: World, p: Player, patch: Partial<Player> = {}) {
  return risk(w, { ...p, ...patch }, cached(w, p.school));
}
/** A school's players under contract who might leave, most likely first. */
export function portalWatch(w: World, school = w.user) {
  return roster(w, school)
    .filter((p) => atRisk(w, p))
    .map((p) => ({ player: p, risk: portalRisk(w, p) }))
    .filter((x) => x.risk.chance >= 0.05)
    .sort((a, b) => b.risk.chance - a.risk.chance || b.player.ability - a.player.ability);
}
/** The fields a new role promise sets, keeping the previous promise so a broken one still counts. */
export const promiseRole = (w: World, p: Player): Partial<Player> => ({
  promised: w.year,
  promisedBefore: p.promised,
});
export const promisesUsed = (w: World, school = w.user) =>
  roster(w, school).filter((p) => p.promised === w.year).length;
/** Smallest raise that registers with a player: a tenth of his pay or $10K. */
export const minimumRaise = (p: Player) => PAY.minimumRaise(p.salary);
/** Contract years a raise would cover, counted from next season. */
export const raiseYears = (w: World, p: Player) => Math.max(0, p.end - (w.year + 1));
export function raiseRoom(w: World, p: Player) {
  let room = Infinity;
  for (let i = 0; i < raiseYears(w, p); i++)
    room = Math.min(room, financialBidRoom(w, p.school, i));
  return room === Infinity ? 0 : Math.max(0, room);
}
/** How much likelier a player out of contract is to enter the portal than one still under it. */
const EXPIRING = 2;
/**
 * Portal entries for one offseason, decided before eligibility years turn over. CPU schools and
 * delegated users first spend their promises on the best players they might lose.
 */
export function portalEntries(w: World, leaving: Set<string>, r: () => number) {
  const out = new Set<string>(),
    gone = (p: Player) => graduating(p) || leaving.has(p.id);
  for (const s of w.schools) {
    const c = context(w, s.name, gone),
      ps = roster(w, s.name).filter((p) => !gone(p) && atRisk(w, p));
    if (staffRuns(w, s.name)) {
      const used = ps.filter((p) => p.promised === w.year).length;
      ps.map((p) => ({ p, chance: risk(w, p, c).chance }))
        .filter((x) => x.chance >= 0.1 && x.p.promised !== w.year)
        .sort((a, b) => b.p.ability - a.p.ability)
        .slice(0, Math.max(0, PROMISES - used))
        .forEach((x) => Object.assign(x.p, promiseRole(w, x.p)));
    }
    for (const p of ps) if (r() < risk(w, p, c).chance) out.add(p.id);
    // At CPU schools a player whose deal runs out weighs the same things, only more readily;
    // the rest re-sign where they are (see departures in engine.ts).
    if (!isHuman(w, s.name))
      for (const p of roster(w, s.name))
        if (!gone(p) && p.end <= w.year + 1 && !transferUsed(w, p))
          if (r() < Math.min(0.6, risk(w, p, c).chance * EXPIRING)) out.add(p.id);
  }
  return out;
}
/** Counts the lineup that took the field, for playing-time decisions later. */
export function recordStarts(w: World, m: Match) {
  for (const s of [m.home, m.away]) {
    const t = m.teams[s];
    if (!t) continue;
    const prefs = t.plan.depth || {},
      byId = new Map(roster(w, s).map((p) => [p.id, p]));
    for (const [pos, n] of Object.entries(STARTERS)) {
      const order = prefs[pos] || [];
      t.players
        .filter((p) => p.position === pos)
        .sort(byDepthPreference(order))
        .slice(0, n)
        .forEach((a) => {
          const p = byId.get(a.id);
          if (p) p.starts = Math.min(30, (p.starts ?? 0) + 1);
        });
    }
  }
}
/** Promise a bigger role, or give a raise, to a player who might enter the portal. */
export function portalAction(w: World, a: Action) {
  if (a.type !== 'promiseRole' && a.type !== 'retentionRaise') return false;
  const p = w.players.find((p) => p.id === a.id && p.school === w.user);
  if (!p) throw Error('Player not found.');
  if (!retentionOpen(w))
    throw Error('Retention talks happen after the regular season, before departures.');
  if (!atRisk(w, p)) throw Error('This player is not under contract for next season.');
  if (a.type === 'promiseRole') {
    if (p.promised === w.year) throw Error('You already promised this player a bigger role.');
    if (promisesUsed(w) >= PROMISES)
      throw Error(`You can promise a bigger role to ${PROMISES} players a year.`);
    Object.assign(p, promiseRole(w, p));
    return true;
  }
  const amount = Math.round(Number(a.amount));
  if (p.raised === w.year) throw Error('This player already received a raise this year.');
  if (!Number.isFinite(amount) || amount < minimumRaise(p))
    throw Error('A raise must be at least ' + money(minimumRaise(p)) + ' a year.');
  if (amount > raiseRoom(w, p))
    throw Error('That raise does not fit the player budget for every remaining contract year.');
  p.salary += amount;
  p.raised = w.year;
  return true;
}
