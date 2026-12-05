import * as OFFICE from './office';
import * as MK from './market';
import baseline from './media-baseline.json';
import type { World, Conference, Game } from './engine';
import {
  schoolOf,
  schoolFact,
  originOf,
  conferenceOf,
  strength,
  seeded,
  grade,
  gradeValue,
  isGrade,
  isHuman,
  humanConference,
  fanSupportLift,
} from './engine';
import { isRivalry, gateSignature, gateRevenue } from './matchups';
import { rivalryWeight } from './heritage';
import { has } from './school-tree';
import { isFcsNow, isFcsTier } from './divisions';
import { bundleRights } from './hoops/actions';
import * as DM from './det-math';
/** A conference's per-school TV money before it signs its own agreement. */
const defaultMedia = (tier?: string) =>
  tier === 'power' ? 35000000 : isFcsTier(tier) ? 300000 : 7000000;

export type Audience = {
  marketId: string;
  market: string;
  population: number;
  alumni: number;
  sampleGames: number;
  sampleAverage: number | null;
  baseViewers: number;
  fanSupport: number;
  nationalAppeal: number;
  growthPotential: number;
  marketReach: number;
  penetration: number;
  history: { year: number; audience: number; performance: number }[];
};
export type PayoutWeights = { equal: number; audience: number; performance: number };
export type TVContract = {
  annual: number;
  start: number;
  end: number;
  partner: 'broadcast' | 'cable' | 'digital';
  reach: number;
  weights: PayoutWeights;
  expansion: 'fixed' | 'value';
  expansionFactor: number;
  members: string[];
  signingValue: number;
  /** The pool the deal was signed at; with `raised` and `moved` it adds up to `annual`. */
  signed: number;
  /** What escalator raises have added since signing. */
  raised: number;
  /** What schools joining and leaving have added (or taken) since signing. */
  moved: number;
};
/** A deal's pool from the day it is signed: no raises or membership changes yet. */
export function setDeal(tv: TVContract, annual: number) {
  tv.annual = annual;
  tv.signed = annual;
  tv.raised = 0;
  tv.moved = 0;
}
/** What makes up a deal's pool today: what it was signed at, then each change that isn't zero. */
export function poolParts(tv: TVContract) {
  return [
    { label: 'Signed at', amount: tv.signed },
    { label: 'Raises', amount: tv.raised },
    { label: 'Membership changes', amount: tv.moved },
  ].filter((p, i) => i === 0 || p.amount);
}
/** Moves a deal's pool for a raise or a membership change, keeping its parts adding up. */
export function movePool(tv: TVContract, annual: number, part: 'raised' | 'moved') {
  tv[part] += annual - tv.annual;
  tv.annual = annual;
}
export type Telecast = {
  signature: string;
  viewers: number;
  expected: number;
  slot: string;
  reach: number;
  homeDraw: number;
  awayDraw: number;
};
export type MediaSettlement = {
  year: number;
  payouts: Record<string, number>;
  audience: Record<string, number>;
  performance: Record<string, number>;
};
const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
export const MEDIA_BASELINE = baseline;
const facts = baseline.schools as Record<
  string,
  {
    marketId: string;
    market: string;
    marketPopulation: number;
    sampleGames: number;
    sampleAverage: number | null;
    windowAdjustedSample: number | null;
    controlledEstimate?: number;
  }
>;
export function initializeMedia(w: World) {
  for (const s of w.schools) {
    if (s.audience) continue;
    const f = facts[originOf(s.name)],
      reference = schoolFact(s.name),
      brand = s.attributes.appeal,
      // FCS games draw a small fraction of FBS audiences, mostly on streaming.
      prior = isFcsNow(w, s.name)
        ? 12000 + DM.pow(brand / 100, 3) * 200000
        : 90000 + DM.pow(brand / 100, 3) * 3000000,
      n = f?.sampleGames || 0,
      weight = n / (n + 12),
      adjusted = f?.windowAdjustedSample || prior,
      baseViewers =
        f?.controlledEstimate ??
        Math.round(prior * (1 - weight) + clamp(adjusted, 40000, 9000000) * weight);
    const population = f?.marketPopulation || Math.max(50000, (reference.enrollment || 10000) * 8),
      // every school's alumni base follows its enrollment, the same way for all
      alumni = Math.round((reference.enrollment || 10000) * 12),
      potential = clamp(
        35 + DM.log10(population / 10000) * 10 + DM.log10(Math.max(1, alumni) / 10000) * 10,
      );
    s.audience = {
      marketId: f?.marketId || reference.state,
      market: f?.market || reference.state,
      population,
      alumni,
      sampleGames: n,
      sampleAverage: f?.sampleAverage ?? null,
      baseViewers,
      // the program's brand, then what its fans really spend on football
      fanSupport: clamp(brand + fanSupportLift(s.name)),
      nationalAppeal: clamp(brand * 0.8 + DM.log10(Math.max(1, baseViewers) / 50000) * 10),
      growthPotential: Math.round(potential),
      marketReach: clamp(35 + DM.log10(population / 100000) * 22),
      penetration: clamp(brand * 0.55, 5, 90),
      history: [],
    };
  }
  for (const c of w.conferences) {
    if (c.tv) continue;
    const annual = Math.round((c.media ?? defaultMedia(c.tier)) * c.teams.length);
    c.tv = {
      annual,
      start: w.year,
      end: c.mediaEnd ?? w.year,
      partner: 'cable',
      reach: 1,
      weights: { equal: 100, audience: 0, performance: 0 },
      expansion: 'value',
      expansionFactor: 1,
      members: [...c.teams],
      signingValue: annual,
      signed: annual,
      raised: 0,
      moved: 0,
    };
    c.treasury ??= 0;
  }
}
export function audience(w: World, name: string) {
  return schoolOf(w, name).audience!;
}
export function schoolDraw(w: World, name: string) {
  const a = audience(w, name),
    s = schoolOf(w, name),
    quality =
      0.75 + strength(w, name) / 250 + (s.attributes.recentSuccess ?? s.attributes.coaching) / 500,
    brand = 0.5 + a.fanSupport / 200 + a.nationalAppeal / 200,
    localPotential = Math.sqrt(a.population) * 25 * (a.penetration / 100) * (a.marketReach / 100),
    alumniPotential = Math.sqrt(a.alumni) * 130;
  return Math.max(
    20000,
    (a.baseViewers * 0.65 + localPotential * 0.15 + alumniPotential * 0.2) *
      brand *
      quality *
      (has(w, name, 'national-campaign') ? 1.06 : 1),
  );
}
export function intrinsicViewers(w: World, g: Game, byTeam?: Map<string, Game[]>) {
  const a = audience(w, g.home),
    b = audience(w, g.away),
    home = schoolDraw(w, g.home),
    away = schoolDraw(w, g.away),
    overlap = a.marketId === b.marketId ? 0.18 : 0,
    decided = (x: Game) => x.week < g.week && !!x.winner,
    prior = byTeam
      ? [
          ...(byTeam.get(g.home) || []).filter(decided),
          ...(byTeam.get(g.away) || []).filter(
            (x) => decided(x) && x.home !== g.home && x.away !== g.home,
          ),
        ]
      : w.season.games.filter(
          (x) => decided(x) && [g.home, g.away].some((n) => [x.home, x.away].includes(n)),
        ),
    wins = prior.filter((x) => [g.home, g.away].includes(x.winner!)).length,
    stakes = 1 + (g.week >= 9 ? 0.06 : 0) + (prior.length ? (wins / prior.length) * 0.12 : 0.06),
    rivalry = isRivalry(w, g.home, g.away)
      ? (1 + 0.18 * rivalryWeight(w, g.home, g.away)) *
        (has(w, g.home, 'rivalry-protection') || has(w, g.away, 'rivalry-protection') ? 1.1 : 1)
      : 1;
  return {
    viewers: Math.round((100000 + (home + away) * 0.65 * (1 - overlap)) * stakes * rivalry),
    home,
    away,
  };
}
const windows = [
  { slot: 'Prime time', reach: 1.18 },
  { slot: 'Afternoon', reach: 1.12 },
  { slot: 'Noon', reach: 1.02 },
];
// Each school's games, so a week's projection reads only the records it needs.
function gamesByTeam(w: World) {
  const byTeam = new Map<string, Game[]>();
  for (const g of w.season.games)
    for (const n of [g.home, g.away]) {
      const list = byTeam.get(n);
      if (list) list.push(g);
      else byTeam.set(n, [g]);
    }
  return byTeam;
}
export function projectWeek(
  w: World,
  week: number,
  reachOverrides?: Record<string, number>,
  byTeam = gamesByTeam(w),
) {
  return weekSlots(w, week, byTeam).map((x) => telecast(w, x, reachOverrides));
}
/** A week's games ranked into TV windows. Reach overrides change only each game's final
 * audience, so the slots can be shared by every what-if projection of the same week. */
function weekSlots(w: World, week: number, byTeam: Map<string, Game[]>) {
  const ranked = w.season.games
    .filter((g) => g.week === week)
    .map((g) => ({
      g,
      draw: intrinsicViewers(w, g, byTeam),
      // Marquee scheduling moves a school's home games up the line for TV windows.
      rank: has(w, g.home, 'marquee-weeks') ? 1.15 : 1,
    }))
    .sort((a, b) => b.draw.viewers * b.rank - a.draw.viewers * a.rank || DM.byText(a.g.id, b.g.id));
  const assigned = ranked.map((r, i) => {
    const west = schoolFact(r.g.home).longitude < -110,
      late = west && i >= 9 && i < 17,
      fallback = late
        ? { slot: 'Late national', reach: 0.9 }
        : i < 12
          ? windows[i % 3]
          : i < 25
            ? { slot: 'Cable', reach: 0.63 }
            : { slot: 'Regional / streaming', reach: 0.28 },
      slot = r.g.tvSlot || fallback.slot,
      reach =
        slot === 'Prime time'
          ? 1.18
          : slot === 'Afternoon'
            ? 1.12
            : slot === 'Noon'
              ? 1.02
              : slot === 'Late national'
                ? 0.9
                : slot === 'Cable'
                  ? 0.63
                  : 0.28;
    return { ...r, slot, reach };
  });
  // Viewer counts are whole numbers, so a slot's total less this game's own is exact.
  const slotViewers = new Map<string, number>();
  for (const x of assigned)
    slotViewers.set(x.slot, (slotViewers.get(x.slot) ?? 0) + x.draw.viewers);
  return assigned.map((r) => {
    const other = slotViewers.get(r.slot)! - r.draw.viewers;
    return { ...r, competition: 1 - (0.18 * other) / Math.max(1, other + r.draw.viewers) };
  });
}
function telecast(
  w: World,
  r: ReturnType<typeof weekSlots>[number],
  reachOverrides?: Record<string, number>,
) {
  if (r.g.telecast?.signature === gateSignature(r.g)) return { game: r.g, ...r.g.telecast };
  const reach = r.reach * (reachOverrides?.[r.g.home] ?? conferenceOf(w, r.g.home)?.tv?.reach ?? 1),
    expected = Math.round(r.draw.viewers * reach * r.competition),
    played = r.g.week < w.week,
    noise = played ? 0.94 + seeded(w.seed + ':tv:' + w.year + ':' + r.g.id)() * 0.12 : 1;
  return {
    game: r.g,
    signature: gateSignature(r.g),
    viewers: Math.max(5000, Math.round(expected * noise)),
    expected,
    slot: r.slot,
    reach,
    homeDraw: r.draw.home,
    awayDraw: r.draw.away,
  };
}
const inventories = new WeakMap<
  World,
  { stamp: string; rows: ReturnType<typeof projectWeek>; slots: ReturnType<typeof weekSlots> }
>();
export function clearMediaCache(w: World) {
  inventories.delete(w);
  payoutCache.delete(w);
}
export function mediaInventory(w: World) {
  return seasonSlots(w).rows;
}
function seasonSlots(w: World) {
  const stamp = [
      w.year,
      w.week,
      w.phase,
      w.revision,
      w.season.games.length,
      w.conferences.map((c) => c.id + ':' + c.teams.join(',') + ':' + c.tv?.reach).join(';'),
    ].join('|'),
    old = inventories.get(w);
  if (old?.stamp === stamp) return old;
  const byTeam = gamesByTeam(w),
    slots = Array.from({ length: Number(w.season.config.weeks) || 14 }, (_, i) =>
      weekSlots(w, i + 1, byTeam),
    ).flat(),
    held = { stamp, slots, rows: slots.map((x) => telecast(w, x)) };
  inventories.set(w, held);
  return held;
}
export function bookWeek(w: World, week: number) {
  clearMediaCache(w);
  for (const r of projectWeek(w, week)) {
    const { game, ...receipt } = r;
    game.telecast = {
      ...receipt,
      viewers: Math.max(
        5000,
        Math.round(
          receipt.expected * (0.94 + seeded(w.seed + ':tv:' + w.year + ':' + game.id)() * 0.12),
        ),
      ),
    };
  }
  clearMediaCache(w);
}
export function packageValue(w: World, c: Conference, members = c.teams) {
  if (!members.length) return 0;
  const set = new Set(members),
    rows = mediaInventory(w).filter((r) => set.has(r.game.home)),
    markets = new Set(members.map((n) => audience(w, n).marketId)),
    diversity = 0.92 + (0.08 * markets.size) / Math.max(1, members.length),
    inventory = rows.reduce(
      (n, r) =>
        n + DM.pow(r.expected / ((conferenceOf(w, r.game.home)?.tv?.reach ?? 1) * 1000000), 1.5),
      0,
    ),
    reachValue = members.reduce((n, name) => n + schoolDraw(w, name), 0) / 1000000;
  return Math.round(Math.max(1000000, inventory * 2600000 * diversity + reachValue * 700000));
}
/**
 * What the networks price a conference's rights at. They price a package once when its market
 * opens and hold it: a new season, a change of members or a new schedule reprices it, a week of
 * games or a visit to the screen does not. `priceMarkets` keeps each conference's price after
 * every step; a world between steps reads the price its key still matches, or prices it fresh.
 */
const quoteKey = (w: World, c: Conference) =>
  w.year + '|' + [...c.teams].sort().join(',') + '|' + w.season.games.length;
export function marketValue(w: World, c: Conference) {
  return c.quote?.key === quoteKey(w, c) ? c.quote.value : packageValue(w, c);
}
/** Prices each conference whose market a real event reopened (see marketValue). */
export function priceMarkets(w: World) {
  for (const c of w.conferences) {
    const key = quoteKey(w, c);
    if (c.quote?.key !== key) c.quote = { key, value: packageValue(w, c) };
  }
}
export function mediaProposals(w: World, c: Conference) {
  const value = marketValue(w, c) * (c.teams.some((n) => has(w, n, 'tv-negotiator')) ? 1.03 : 1);
  return ([3, 5, 7] as const).flatMap((years) =>
    (['broadcast', 'cable', 'digital'] as const).map((partner) => {
      const term = years === 3 ? 0.97 : years === 5 ? 1.03 : 1.09,
        mult = partner === 'broadcast' ? 0.96 : partner === 'digital' ? 1.1 : 1,
        reach = partner === 'broadcast' ? 1.12 : partner === 'digital' ? 0.82 : 1;
      return {
        years,
        partner,
        reach,
        annual: Math.round(value * term * mult * MK.offerFactor(w, c, partner, years)),
        value,
      };
    }),
  );
}
function currentPerformance(w: World, name: string) {
  const games = w.season.games.filter((g) => [g.home, g.away].includes(name)),
    wins = games.reduce(
      (n, g) =>
        n +
        (g.winner
          ? Number(g.winner === name)
          : 1 /
            (1 +
              DM.exp((strength(w, g.home === name ? g.away : g.home) - strength(w, name)) / 10))),
      0,
    ),
    sos = games.length
      ? games.reduce((n, g) => n + strength(w, g.home === name ? g.away : g.home), 0) / games.length
      : 50,
    post = Object.values(w.picks).filter((p) => p.winner === name).length;
  return 1 + (wins / Math.max(1, games.length)) * 5 + sos / 35 + post * 0.5;
}
export function payoutMetrics(w: World, c: Conference, members = c.teams, reachOverride?: number) {
  const override = reachOverride !== undefined || members.some((n) => !c.teams.includes(n)),
    overrides = override
      ? Object.fromEntries(members.map((n) => [n, reachOverride ?? c.tv!.reach]))
      : undefined,
    inventory = overrides
      ? seasonSlots(w).slots.map((x) => telecast(w, x, overrides))
      : mediaInventory(w);
  const set = new Set(members),
    draw = Object.fromEntries(members.map((n) => [n, 0]));
  for (const r of inventory) {
    if (!set.has(r.game.home)) continue;
    const ratio = set.has(r.game.away) ? r.homeDraw / Math.max(1, r.homeDraw + r.awayDraw) : 1;
    draw[r.game.home] += r.viewers * ratio;
    if (set.has(r.game.away)) draw[r.game.away] += r.viewers * (1 - ratio);
  }
  return members.map((name) => {
    const a = audience(w, name),
      old = a.history.filter((h) => h.year < w.year).slice(-4),
      performance = currentPerformance(w, name);
    return {
      name,
      currentAudience: draw[name],
      currentPerformance: performance,
      audience:
        ((draw[name] + old.reduce((n, h) => n + h.audience, 0)) / (old.length + 1)) *
        (has(w, name, 'audience-analytics') ? 1.08 : 1),
      performance:
        ((performance + old.reduce((n, h) => n + h.performance, 0)) / (old.length + 1)) *
        (has(w, name, 'media-committee') ? 1.08 : 1),
    };
  });
}
const payoutCache = new WeakMap<World, Map<string, Record<string, number>>>();
export function distributePool(
  w: World,
  c: Conference,
  annual = c.tv!.annual,
  members = c.teams,
  reachOverride?: number,
) {
  let cache = payoutCache.get(w);
  if (!cache) {
    cache = new Map();
    payoutCache.set(w, cache);
  }
  const key = [
      c.id,
      annual,
      members.join(','),
      JSON.stringify(c.tv!.weights),
      c.office ? c.office.cut + ':' + c.office.need + ':' + JSON.stringify(c.office.retention) : '',
      reachOverride,
      w.week,
      w.phase,
    ].join('|'),
    cached = cache.get(key);
  if (cached) return cached;
  const weights = c.tv!.weights,
    metrics = payoutMetrics(w, c, members, reachOverride),
    views = metrics.reduce((n, m) => n + m.audience, 0),
    results = metrics.reduce((n, m) => n + m.performance, 0),
    order = members.slice().sort(),
    amounts: Record<string, number> = {};
  let remaining = annual;
  for (const [i, name] of order.entries()) {
    const m = metrics.find((m) => m.name === name)!,
      fraction =
        (weights.equal / Math.max(1, members.length) +
          weights.audience * (views ? m.audience / views : 1 / Math.max(1, members.length)) +
          weights.performance *
            (results ? m.performance / results : 1 / Math.max(1, members.length))) /
        100,
      amount = i === order.length - 1 ? remaining : Math.round(annual * fraction);
    amounts[name] = amount;
    remaining -= amount;
  }
  const out = OFFICE.adjustPayouts(w, c, amounts, annual);
  cache.set(key, out);
  return out;
}
export function annualPayout(w: World, name: string, offset = 0) {
  if (!offset && w.season.mediaSettlement?.year === w.year)
    return w.season.mediaSettlement.payouts[name] ?? 0;
  const c = conferenceOf(w, name);
  if (!c?.tv) return c?.media ?? defaultMedia(c?.tier);
  const pool =
    offset > 0 && c.tv.end <= w.year + offset
      ? mediaProposals(w, c).find((p) => p.years === 5 && p.partner === 'cable')!.annual
      : c.tv.annual;
  return distributePool(w, c, pool)[name] ?? 0;
}
export function contractPayouts(w: World, c: Conference) {
  return distributePool(w, c, c.tv!.annual);
}
/** Schools other than `except` with an open offer to join `target` this window: invited, or
 * approved and waiting on their answer. */
export const pendingJoins = (w: World, target: Conference, except: string) => [
  ...new Set(
    (w.membership?.responses || [])
      .filter(
        (r) =>
          r.year === w.year &&
          r.to === target.id &&
          r.school !== except &&
          !target.teams.includes(r.school) &&
          (r.status === 'invited' || r.status === 'approved'),
      )
      .map((r) => r.school),
  ),
];
/**
 * What a move does to both conferences' TV money. `others` are schools joining the target at the
 * same time: the target's members are compared today against the conference with all of them,
 * so a second invitation shows what the two together do, not each one alone.
 */
export function movePreview(w: World, name: string, target: Conference, others: string[] = []) {
  const current = conferenceOf(w, name)!,
    destination = [
      ...target.teams,
      ...others.filter((n) => !target.teams.includes(n) && n !== name),
      ...(target.teams.includes(name) ? [] : [name]),
    ],
    source = current.teams.filter((n) => n !== name),
    // FBS media deals carry pro-rata clauses: a school moving up from the FCS adds one member's
    // share to its new conference's pool, so the incumbents keep theirs.
    promotion = isFcsTier(current.tier) && !isFcsTier(target.tier),
    change = (c: Conference, members: string[]) => {
      const before = packageValue(w, c),
        after = packageValue(w, c, members),
        delta = Math.max(
          c.tv!.expansion === 'value' ? valueGrowth(c, before, after) : 0,
          promotion && c === target && members.length > c.teams.length
            ? Math.round(c.tv!.annual / Math.max(1, c.teams.length))
            : 0,
        ),
        pool = members.length ? Math.max(0, c.tv!.annual + delta) : 0,
        old = distributePool(w, c, c.tv!.annual),
        next = distributePool(w, c, pool, members);
      return {
        beforePool: c.tv!.annual,
        afterPool: pool,
        beforeValue: before,
        afterValue: after,
        rows: members.map((n) => {
          // a school coming in brings its payout from the conference it plays in today
          const home = conferenceOf(w, n),
            was = c.teams.includes(n)
              ? (old[n] ?? 0)
              : home?.tv
                ? (contractPayouts(w, home)[n] ?? 0)
                : (home?.media ?? 0);
          return { name: n, before: was, after: next[n], change: next[n] - was };
        }),
        poolDelta: delta,
      };
    },
    to = change(target, destination),
    from = change(current, source),
    before = contractPayouts(w, current)[name] ?? 0,
    after = to.rows.find((r) => r.name === name)?.after ?? 0,
    exitFee =
      Math.round(before * (has(w, name, 'exit-terms') ? 0.05 : 0.1)) +
      MK.rightsFee(w, current, before),
    incumbents = to.rows.filter((r) => target.teams.includes(r.name) && r.name !== name),
    memberGain = incumbents.length
      ? incumbents.reduce((n, r) => n + r.change, 0) / incumbents.length
      : 0;
  return {
    name,
    current: current.id,
    target: target.id,
    before,
    after,
    gain: after - before,
    exitFee,
    memberGain,
    /** The other schools counted as joining with it. */
    joining: others.filter((n) => !target.teams.includes(n) && n !== name),
    to,
    from,
  };
}
/**
 * What a deal's yearly pool gains or loses when its members change, under a value clause: the
 * same share of the deal as the change is of the package's value, at the deal's expansion
 * factor. A school worth an average member's share of the package brings a full member's share
 * of the deal at a factor of 1, so the incumbents keep theirs; a stronger draw raises every
 * share and a weaker one lowers them.
 */
export function valueGrowth(c: Conference, before: number, after: number) {
  return Math.round(
    (c.tv!.annual * (after - before) * c.tv!.expansionFactor) / Math.max(1, before),
  );
}
/** A preview of a school joining `target` alongside every other school with an open offer to
 * join it: what every screen and every member weighs before an invitation. */
export const joinPreview = (w: World, name: string, target: Conference) =>
  movePreview(w, name, target, pendingJoins(w, target, name));
/** Moves a school; `exitFee` false when its conference removed it, so it owes nothing. */
export function applyMembership(w: World, name: string, target: Conference, exitFee = true) {
  const current = conferenceOf(w, name)!,
    p = movePreview(w, name, target);
  movePool(current.tv!, p.from.afterPool, 'moved');
  movePool(target.tv!, p.to.afterPool, 'moved');
  if (exitFee) OFFICE.book(w, current, 'Exit fee from ' + name, p.exitFee);
  current.teams = current.teams.filter((n) => n !== name);
  current.groups?.forEach((g) => (g.teams = g.teams.filter((n) => n !== name)));
  target.teams.push(name);
  if (target.groups?.length)
    target.groups
      .slice()
      .sort((a, b) => a.teams.length - b.teams.length)[0]
      .teams.push(name);
  for (const c of [current, target]) {
    c.media = Math.round(c.tv!.annual / Math.max(1, c.teams.length));
  }
  clearMediaCache(w);
  return p;
}
export type MediaProposal = ReturnType<typeof mediaProposals>[number];
/** One of today's listed offers, by its term and partner. */
export function mediaProposal(w: World, c: Conference, years: number, partner: string) {
  const proposal = mediaProposals(w, c).find((p) => p.years === years && p.partner === partner);
  if (!proposal) throw Error('Choose a listed TV proposal.');
  return proposal;
}
export function signMedia(w: World, c: Conference, years: number, partner: string) {
  return signDeal(w, c, mediaProposal(w, c, years, partner));
}
/** Signs an offer on its own terms: a deal members voted on keeps the figure they saw. */
export function signDeal(w: World, c: Conference, proposal: MediaProposal) {
  const years = proposal.years;
  if (c.tv && c.tv.end > w.year) throw Error('The conference media agreement is still active.');
  const prior = c.tv!;
  c.tv = {
    ...prior,
    annual: proposal.annual,
    start: w.year,
    end: w.year + years,
    partner: proposal.partner,
    reach: proposal.reach,
    members: [...c.teams],
    signingValue: proposal.value,
    signed: proposal.annual,
    raised: 0,
    moved: 0,
  };
  c.media = Math.round(proposal.annual / Math.max(1, c.teams.length));
  c.mediaEnd = c.tv.end;
  bundleRights(w, c, years);
  clearMediaCache(w);
  return proposal;
}
/** The offer a computer-run office picks: the most money, with room to grow for a rising
 * conference and a premium on reach. */
export function cpuPick(w: World, c: Conference) {
  const growth =
      c.teams.reduce((n, name) => n + audience(w, name).growthPotential, 0) /
      Math.max(1, c.teams.length),
    scored = mediaProposals(w, c)
      .map((p) => {
        const upside = Math.max(0, growth - 50) / 1000,
          flexibility = (8 - p.years) * upside;
        return { ...p, score: p.annual * (1 + flexibility) + (p.reach - 1) * p.value * 0.7 };
      })
      .sort((a, b) => b.score - a.score);
  return scored[0];
}
export function cpuMedia(w: World, c: Conference) {
  c.tv!.weights = cpuDistribution(w, c);
  clearMediaCache(w);
  const pick = cpuPick(w, c);
  return signMedia(w, c, pick.years, pick.partner);
}
export function settleMedia(w: World) {
  if (w.season.mediaSettlement?.year === w.year) return;
  const payouts: Record<string, number> = {},
    viewers: Record<string, number> = {},
    performance: Record<string, number> = {};
  for (const c of w.conferences) {
    Object.assign(payouts, annualPayoutsForSettlement(w, c));
    for (const m of payoutMetrics(w, c)) {
      viewers[m.name] = Math.round(m.currentAudience);
      performance[m.name] = m.currentPerformance;
    }
  }
  w.season.mediaSettlement = { year: w.year, payouts, audience: viewers, performance };
  for (const s of w.schools) {
    const a = s.audience!;
    a.history.push({
      year: w.year,
      audience: viewers[s.name] || 0,
      performance: performance[s.name] || 1,
    });
    a.history = a.history.slice(-5);
    const upside = (1 - a.penetration / 100) * (a.growthPotential / 100),
      success = clamp((s.attributes.recentSuccess ?? s.attributes.coaching) - 45, 0, 55) / 55,
      exposure = conferenceOf(w, s.name)?.tv?.reach ?? 1,
      raw = clamp(upside * success * exposure * 1.8 - 0.15, -0.3, 1.5),
      delta = raw > 0 && has(w, s.name, 'digital-studio') ? raw * 1.5 : raw;
    // Market growth only; fan support itself follows results in fans.ts.
    a.penetration = clamp(a.penetration + delta, 5, 95);
    a.nationalAppeal = clamp(a.nationalAppeal + delta * 0.5);
    a.baseViewers = Math.round(a.baseViewers * (1 + delta / 100));
    a.alumni = Math.round(
      a.alumni +
        (schoolFact(s.name).enrollment || 10000) * (has(w, s.name, 'alumni-network') ? 0.4 : 0.2),
    );
  }
  clearMediaCache(w);
}
function annualPayoutsForSettlement(w: World, c: Conference) {
  const pool = c.tv!.annual;
  return distributePool(w, c, pool);
}
export function audienceGrades(w: World, name: string) {
  const a = audience(w, name);
  return {
    marketReach: grade(a.marketReach),
    fanSupport: grade(a.fanSupport),
    nationalAppeal: grade(a.nationalAppeal),
    growthPotential: grade(a.growthPotential),
  };
}
export function updateAudience(w: World, name: string, values: Record<string, unknown>) {
  const a = audience(w, name);
  for (const k of ['marketReach', 'fanSupport', 'nationalAppeal', 'growthPotential'] as const) {
    if (values[k] !== undefined) {
      if (!isGrade(values[k])) throw Error('Choose a valid audience grade.');
      a[k] = gradeValue(String(values[k]));
    }
  }
  for (const [k, max] of [
    ['population', 50000000],
    ['alumni', 10000000],
    ['baseViewers', 15000000],
  ] as const) {
    if (values[k] !== undefined) {
      const n = Number(values[k]);
      if (!Number.isFinite(n) || n < 1 || n > max) throw Error('Enter a valid audience estimate.');
      a[k] = Math.round(n);
    }
  }
  clearMediaCache(w);
}

/**
 * The split a computer-run conference settles on. The brands that bring the audience push for
 * the split that pays them most (they carry the room, since they could leave), but a split needs
 * two thirds of the members to accept it: a member accepts one that pays it at least an equal
 * share, and a member short of cash only one that pays it a little more.
 */
export function cpuDistribution(w: World, c: Conference): PayoutWeights {
  const metrics = payoutMetrics(w, c, c.teams),
    n = Math.max(1, metrics.length),
    views = metrics.reduce((t, m) => t + m.audience, 0) || 1,
    results = metrics.reduce((t, m) => t + m.performance, 0) || 1,
    share = (wt: PayoutWeights, m: (typeof metrics)[number]) =>
      wt.equal / 100 / n +
      (wt.audience / 100) * (m.audience / views) +
      (wt.performance / 100) * (m.performance / results),
    say = (i: number) => (metrics[i].audience / views) * n,
    floor = (i: number) => (schoolOf(w, c.teams[i]).cash < 3000000 ? 1.02 : 1),
    need = Math.ceil((n * 2) / 3);
  let best = CPU_SPLITS[0],
    top = -Infinity;
  for (const wt of CPU_SPLITS) {
    const accept = metrics.filter((m, i) => share(wt, m) * n >= floor(i) - 1e-9).length;
    if (accept < need) continue;
    const backing = metrics.reduce((t, m, i) => t + say(i) * (share(wt, m) * n - 1), 0);
    if (backing > top + 1e-9) {
      top = backing;
      best = wt;
    }
  }
  return { ...best };
}
/** The splits computer-run conferences choose between, most equal first. */
const CPU_SPLITS: PayoutWeights[] = [
  { equal: 90, audience: 5, performance: 5 },
  { equal: 75, audience: 5, performance: 20 },
  { equal: 75, audience: 20, performance: 5 },
  { equal: 60, audience: 30, performance: 10 },
  { equal: 50, audience: 30, performance: 20 },
];
export function optimizeCpuSchedule(w: World) {
  const games = w.season.games.filter(
      (g) =>
        g.kind === 'nonconference' &&
        !g.winner &&
        !isHuman(w, g.home) &&
        !isHuman(w, g.away) &&
        !['locked', 'pinned', 'protected', 'protectedWeek'].some((k) =>
          Boolean((g as unknown as Record<string, unknown>)[k]),
        ),
    ),
    utility = (g: Game) => {
      const gate = gateRevenue(w, g),
        tv = DM.pow(intrinsicViewers(w, g).viewers / 1000000, 1.12) * 1800000;
      return gate.tickets + gate.extras + tv;
    };
  let swaps = 0;
  for (const a of games) {
    if (swaps >= 12) break;
    const candidates = games.filter(
      (b) =>
        b.id > a.id && b.week === a.week && new Set([a.home, a.away, b.home, b.away]).size === 4,
    );
    for (const b of candidates) {
      if (
        conferenceOf(w, a.home)?.id === conferenceOf(w, b.away)?.id ||
        conferenceOf(w, b.home)?.id === conferenceOf(w, a.away)?.id
      )
        continue;
      if (
        w.season.games.some(
          (g) =>
            g.id !== a.id &&
            g.id !== b.id &&
            (([g.home, g.away].includes(a.home) && [g.home, g.away].includes(b.away)) ||
              ([g.home, g.away].includes(b.home) && [g.home, g.away].includes(a.away))),
        )
      )
        continue;
      const aa = { ...a, away: b.away },
        bb = { ...b, away: a.away },
        before = utility(a) + utility(b),
        after = utility(aa) + utility(bb),
        risk =
          Math.abs(strength(w, a.home) - strength(w, aa.away)) +
          Math.abs(strength(w, b.home) - strength(w, bb.away)),
        oldRisk =
          Math.abs(strength(w, a.home) - strength(w, a.away)) +
          Math.abs(strength(w, b.home) - strength(w, b.away));
      if (after - before < 150000 || risk > oldRisk + 12) continue;
      [a.away, b.away] = [b.away, a.away];
      a.id = [a.home, a.away].sort().join('|');
      b.id = [b.home, b.away].sort().join('|');
      swaps++;
      break;
    }
  }
  clearMediaCache(w);
  return swaps;
}

export function reconcileAlignment(w: World, next: Conference[]) {
  for (const c of next) {
    const old = w.conferences.find((x) => x.id === c.id);
    if (!old?.tv) continue;
    const delta =
      old.tv.expansion === 'value'
        ? valueGrowth(old, packageValue(w, old), packageValue(w, old, c.teams))
        : 0;
    c.tv = structuredClone(old.tv);
    movePool(c.tv, c.teams.length ? Math.max(0, old.tv.annual + delta) : 0, 'moved');
    c.media = Math.round(c.tv.annual / Math.max(1, c.teams.length));
    c.mediaEnd = c.tv.end;
    c.treasury = old.treasury || 0;
    if (old.office) c.office = old.office;
  }
  w.conferences = next;
  initializeMedia(w);
  clearMediaCache(w);
}

export function mediaQuote(w: World, c: Conference, years = 5) {
  return Math.round(
    (mediaProposals(w, c).find((p) => p.years === years && p.partner === 'cable')?.annual ?? 0) /
      Math.max(1, c.teams.length),
  );
}
export function bootstrapMedia(w: World) {
  for (const c of w.conferences) {
    if (!c.teams.length || c.tv!.end > w.year) continue;
    if (humanConference(w, c)) openingBridge(w, c);
    else cpuMedia(w, c);
  }
}
/** A person's conference starts at the table: a market-rate bridge until they pick an agreement. */
function openingBridge(w: World, c: Conference) {
  const proposal = mediaProposals(w, c).find((p) => p.years === 5 && p.partner === 'cable')!;
  setDeal(c.tv!, proposal.annual);
  c.media = Math.round(proposal.annual / c.teams.length);
  clearMediaCache(w);
}
/**
 * Hands a conference a person now runs the opening TV choice its CPU office made when the world
 * was built, so every commissioner in a league starts at the table the way the host does.
 */
export function reopenOpeningDeal(w: World, c: Conference) {
  const tv = c.tv;
  if (!tv || !c.teams.length || tv.start !== w.year || tv.end <= w.year) return;
  c.tv = {
    ...tv,
    end: w.year,
    partner: 'cable',
    reach: 1,
    members: [...c.teams],
  };
  c.mediaEnd = w.year;
  openingBridge(w, c);
  c.tv.signingValue = c.tv.annual;
}

export function proposalPayout(w: World, c: Conference, annual: number, reach: number) {
  return distributePool(w, c, annual, c.teams, reach);
}
