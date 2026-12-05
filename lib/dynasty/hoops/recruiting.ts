import { generateBasketballStyles, resolveBasketballStyles } from './player-styles';
// Basketball recruiting and the transfer portal. Like football, it's deadline-centered: offers
// build through the season and prospects decide on early signing day (November), at the portal
// deadline (April) and on spring signing day. Each sport's class follows its own 247Sports
// composite: ratings by national rank, star counts and positions are that sport's averages.
import type { HOffer, HPlayer, HPreferences, HRecruit, HSport, HSportState, Pos } from './types';
import * as T from './types';
import { allSchools, compositeAt, facts, schoolFact } from './data';
import {
  gauss,
  makePlayer,
  overall,
  potentialFor,
  ratingsFor,
  heightFor,
  devTrait,
  weighted,
} from './players';
import { hoopsName } from './names';
import { regionOf } from './program';
import * as DM from '../det-math';
import * as PHY from '../physique';
import * as PAY from '../player-pay';

export const ROSTER_LIMIT = 15;
/** Season NIL a sport's best prospect commands; everyone else scales down from it. */
const TOP_NIL: Record<HSport, number> = { mbb: 2_500_000 };

// ---- Geography --------------------------------------------------------------------------------
let centroids: Map<string, [number, number]> | null = null;
function stateCentroid(st: string): [number, number] | undefined {
  if (!centroids) {
    const sums = new Map<string, [number, number, number]>();
    for (const s of allSchools()) {
      const x = sums.get(s.state) || [0, 0, 0];
      sums.set(s.state, [x[0] + s.lat, x[1] + s.lon, x[2] + 1]);
    }
    centroids = new Map([...sums].map(([k, [a, b, n]]) => [k, [a / n, b / n]]));
  }
  return centroids.get(st);
}
/** Miles between a school and a home state (international players are far from everyone). */
export function distance(school: string, state: string) {
  const s = schoolFact(school),
    c = stateCentroid(state);
  if (!s || !c) return 2500;
  const rad = Math.PI / 180,
    dLat = (c[0] - s.lat) * rad,
    dLon = (c[1] - s.lon) * rad,
    a =
      DM.pow(DM.sin(dLat / 2), 2) +
      DM.cos(s.lat * rad) * DM.cos(c[0] * rad) * DM.pow(DM.sin(dLon / 2), 2);
  return 3959 * 2 * DM.asin(Math.sqrt(a));
}

// ---- Classes ----------------------------------------------------------------------------------
/** Freshman overall at a national rank (the game constants set what a point of overall is
 * worth). */
const RANK_OVR: [number, number][] = [
  [1, 91],
  [10, 88.5],
  [25, 86.5],
  [50, 84.5],
  [100, 81.5],
  [200, 77],
  [400, 74],
  [700, 71],
  [1000, 68.5],
  [1600, 64],
];
export function ovrAtRank(rank: number) {
  const lr = DM.log(rank);
  for (let i = 1; i < RANK_OVR.length; i++)
    if (rank <= RANK_OVR[i][0]) {
      const [r0, v0] = RANK_OVR[i - 1],
        [r1, v1] = RANK_OVR[i],
        t = (lr - DM.log(r0)) / (DM.log(r1) - DM.log(r0));
      return v0 + (v1 - v0) * t;
    }
  return 64;
}
const POS_FROM_247: Record<string, Pos[]> = {
  PG: ['PG'],
  SG: ['SG'],
  CG: ['PG', 'SG'],
  SF: ['SF'],
  WF: ['SF'],
  PF: ['PF'],
  C: ['C'],
};
export function starsAt(sport: HSport, rank: number) {
  const st = facts(sport).recruiting.stars,
    five = Math.round(st['5']),
    four = five + Math.round(st['4']);
  return rank <= five ? 5 : rank <= four ? 4 : rank <= 420 ? 3 : 2;
}
/** How much one thing weighs in a prospect's choice, in words: his preferences are shares of
 * his decision, so each reads against an even split across the six. */
export function prefLevel(share: number) {
  const even = 1 / 6;
  return share >= even * 1.3
    ? 'Top Priority'
    : share >= even * 1.08
      ? 'High'
      : share >= even * 0.85
        ? 'Medium'
        : 'Low';
}
function prefs(r: () => number): HPreferences {
  const raw = [0.8 + r(), 0.8 + r() * 1.2, 0.6 + r(), 0.4 + r() * 1.2, 0.6 + r(), 0.6 + r()],
    sum = raw.reduce((a, b) => a + b, 0);
  const [money, minutes, winning, home, development, prestige] = raw.map((x) => x / sum);
  return { money, minutes, winning, home, development, prestige };
}
/**
 * Most classes hold one prospect well above the rest of the top ten, ready to star as a freshman.
 * He weighs home and playing time over brand, so he can carry a program outside the usual
 * powers to a deep run and change how recruits see it.
 */
function generational(sport: HSport, year: number, out: HRecruit[]) {
  const r = rngFor('base-class:' + sport + ':' + year + ':generational');
  if (out.length < 10 || r() >= 0.7) return;
  const p = out[Math.floor(r() * 5)],
    ratings = ratingsFor(p.pos, ovrAtRank(1) + 7, r);
  p.r = ratings;
  p.ovr = overall(p.pos, ratings);
  p.pot = 99;
  p.dev = 'elite';
  p.stars = 5;
  const raw = {
      ...p.prefs,
      home: p.prefs.home * 1.6,
      minutes: p.prefs.minutes * 1.4,
      prestige: p.prefs.prestige * 0.4,
    },
    sum = raw.money + raw.minutes + raw.winning + raw.home + raw.development + raw.prestige;
  p.prefs = {
    money: raw.money / sum,
    minutes: raw.minutes / sum,
    winning: raw.winning / sum,
    home: raw.home / sum,
    development: raw.development / sum,
    prestige: raw.prestige / sum,
  };
}
/**
 * The high school class signing for the season after `year`: the same base class in every
 * dynasty, like base rosters, so it is seeded by sport and year alone.
 */
export function makeClass(sport: HSport, year: number, count: number): HRecruit[] {
  const f = facts(sport),
    r = rngFor('base-class:' + sport + ':' + year),
    posPool = Object.entries(f.recruiting.positions).flatMap(([k, n]) =>
      (POS_FROM_247[k] || ['SF']).map(
        (p) => [p, n / (POS_FROM_247[k]?.length || 1)] as [Pos, number],
      ),
    ),
    origin = { states: f.roster.states, intl: f.roster.intl * 0.35, countries: f.roster.countries },
    out: HRecruit[] = [];
  for (let rank = 1; rank <= count; rank++) {
    const pos = weighted(posPool, r),
      intl = r() < origin.intl ? weighted(origin.countries, r) : undefined,
      state = intl ? '' : weighted(origin.states, r),
      // scouting misses: true ability spreads around the ranking
      level = ovrAtRank(rank) + gauss(r) * (rank < 50 ? 2.5 : 3.5),
      ratings = ratingsFor(pos, level, r),
      ovr = overall(pos, ratings),
      pot = Math.max(
        potentialFor(ovr, 0, r),
        Math.round(ovr + 8 + (rank < 30 ? 6 : 0) + gauss(r) * 3),
      ),
      id = `${sport}-r-${year}-${rank}`;
    const ht = heightFor(pos, f.roster.heights, r);
    out.push({
      id,
      name: hoopsName(r, intl),
      pos,
      ht,
      wt: PHY.hoopsWeightRange(PHY.hoopsBaseWeight(ht) - 8 + gauss(r) * 8),
      state,
      ...(intl ? { intl } : {}),
      r: ratings,
      pot: Math.min(99, pot),
      ovr,
      stars: starsAt(sport, rank),
      rating: Math.round(compositeAt(sport, rank) * 10000) / 10000,
      rank,
      posRank: 0,
      dev: devTrait(r, pot),
      prefs: prefs(r),
      offers: [],
      interest: [],
      commit: null,
      status: 'open',
    });
  }
  generational(sport, year, out);
  const byPos = new Map<Pos, number>();
  for (const p of out) {
    p.styles = generateBasketballStyles(p.id, p.r);
    byPos.set(p.pos, (byPos.get(p.pos) || 0) + 1);
    p.posRank = byPos.get(p.pos)!;
  }
  return out;
}

// ---- Values and fit ---------------------------------------------------------------------------
export function marketValue(sport: HSport, p: HRecruit) {
  if (p.player) {
    const x = Math.max(0, Math.min(1.2, (p.player.ovr - 69) / 28));
    return Math.round((TOP_NIL[sport] * 1.2 * DM.pow(x, 3)) / 1000) * 1000;
  }
  const x = Math.max(0, (p.rating - 0.8) / 0.2);
  return Math.round((TOP_NIL[sport] * DM.pow(x, 5)) / 1000) * 1000;
}

export type TeamView = {
  /** Team level (rotation's minutes-weighted overall) and strength percentile 0–1. */
  level: number;
  pct: number;
  prestige: number;
  dev: number;
  /** Overalls of returning players by position. */
  depth: Map<Pos, number[]>;
  /** Summer evaluation regions the staff covered. */
  regions?: Set<string>;
  /** How a visit lands (0–1), the discount for broken promises, the recruiting coach. */
  appeal?: number;
  trust?: number;
  rec?: number;
  /** School tree pull: high school recruits, transfers, home-region recruits, offer value. */
  tree?: { hs: number; tr: number; region: number; offer: number };
  homeRegion?: string;
};
export function fit(
  sport: HSport,
  p: HRecruit,
  school: string,
  o: HOffer,
  t: TeamView,
  r: () => number,
) {
  const ovr = p.player?.ovr ?? p.ovr,
    // real dollars, weighed the way every sport's prospects weigh them
    money = PAY.payScore(o.amount * (t.tree?.offer ?? 1)) / 100,
    ahead = (t.depth.get(p.pos) || []).filter((x) => x >= ovr).length,
    open =
      Math.max(0, Math.min(1, (ovr - t.level + 14) / 22)) *
      (ahead === 0 ? 1 : ahead === 1 ? 0.8 : 0.55),
    // a promised starting role counts for most of the playing time a prospect could want
    minutes = o.promise ? Math.max(open, 0.85) : open,
    home = p.intl ? 0.35 : DM.exp(-distance(school, p.state) / 650),
    pr = p.prefs;
  return (
    pr.money * money +
    pr.minutes * minutes +
    pr.winning * t.pct +
    pr.home * home +
    pr.development * (t.dev / 100) +
    pr.prestige * (t.prestige / 100) +
    (pr.favorite === school ? 0.12 : 0) +
    (p.visited?.includes(school) ? 0.02 + 0.07 * (t.appeal ?? 0.5) : 0) +
    (t.regions?.has(regionOf(p)) ? 0.03 : 0) -
    pr.minutes * 2 * (t.trust ?? 0) +
    ((t.rec ?? 70) - 70) / 400 +
    (t.tree
      ? (p.player ? t.tree.tr : t.tree.hs) + (t.homeRegion === regionOf(p) ? t.tree.region : 0)
      : 0) +
    gauss(r) * 0.03
  );
}

// ---- Helpers ----------------------------------------------------------------------------------
export function rngFor(seed: string) {
  // same generator as the football engine (mulberry-style over an FNV hash)
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rosterOf(s: HSportState) {
  const m = new Map<string, HPlayer[]>();
  for (const t of s.conferences.flatMap((c) => c.teams)) m.set(t, []);
  for (const p of s.players) m.get(p.school)?.push(p);
  return m;
}
/** Players on next season's roster: during the season, those with eligibility left; after
 * departures, everyone. */
export const returningIn = (s: HSportState) => (p: HPlayer) =>
  s.offseason ? true : !p.draft && (p.year < 3 || !!p.red);
/** Signed prospects and transfers heading to a school, not yet on its roster. */
export function incoming(s: HSportState, school: string) {
  return [...s.recruits, ...s.transfers].filter(
    (p) => p.status === 'signed' && !p.enrolled && p.commit === school,
  );
}
export function openSpots(s: HSportState, school: string, roster: HPlayer[]) {
  return ROSTER_LIMIT - roster.filter(returningIn(s)).length - incoming(s, school).length;
}
export function payroll(s: HSportState, school: string, roster: HPlayer[]) {
  const next = s.year + 1;
  return (
    roster.filter((p) => returningIn(s)(p) && p.end >= next).reduce((n, p) => n + p.sal, 0) +
    incoming(s, school).reduce(
      (n, p) => n + (p.offers.find((o) => o.school === school)?.amount || 0),
      0,
    )
  );
}

/**
 * The most NIL a school can offer this prospect a season, exactly: its collective's NIL less next
 * season's payroll and what its other open offers hold. The offer controls show this number and
 * the offer action checks it.
 */
export function offerRoom(s: HSportState, school: string, roster: HPlayer[], id: string) {
  const held = [...s.recruits, ...s.transfers]
    .filter((x) => x.status === 'open' && x.id !== id)
    .reduce((n, x) => n + (x.offers.find((o) => o.school === school)?.amount ?? 0), 0);
  return (s.programs[school]?.nil ?? 0) - payroll(s, school, roster) - held;
}
/**
 * A school's open offers if every prospect said yes: they decide best first, each signing uses
 * a spot and NIL budget, and the offers that would no longer fit are listed.
 */
export function offerExposure(s: HSportState, school: string, roster: HPlayer[]) {
  const open = [...s.recruits.slice().sort((a, b) => a.rank - b.rank), ...s.transfers]
    .filter((p) => p.status === 'open')
    .map((p) => ({ p, o: p.offers.find((o) => o.school === school)! }))
    .filter((x) => x.o);
  let spots = openSpots(s, school, roster),
    money = Math.max(0, (s.programs[school]?.nil ?? 0) - payroll(s, school, roster));
  const total = open.reduce((n, x) => n + x.o.amount, 0),
    room = money,
    atRisk: string[] = [];
  for (const { p, o } of open)
    if (spots > 0 && money >= o.amount) {
      spots--;
      money -= o.amount;
    } else atRisk.push(p.name);
  return { offers: open.length, total, room, atRisk };
}

// ---- CPU offers -------------------------------------------------------------------------------
/** CPU programs offer prospects in the band their program can realistically land, by need. */
export function cpuOffers(
  s: HSportState,
  pool: HRecruit[],
  seed: string,
  tag: string,
  views: Map<string, TeamView>,
  rosters: Map<string, HPlayer[]>,
  /** Programs the CPU shops for (everyone but the players, unless they delegate). */
  include: (t: string) => boolean,
  /** A player's staff preparing offers: each at market, enough to lead the bids it can see,
   * and none it can't afford at that price. */
  atMarket = false,
) {
  const r = rngFor(seed + ':hoffers:' + s.sport + ':' + s.year + ':' + tag),
    open = pool.filter((p) => p.status === 'open'),
    schools = [...views.keys()],
    ranked = [...schools].sort(
      (a, b) =>
        views.get(b)!.prestige +
        views.get(b)!.level -
        (views.get(a)!.prestige + views.get(a)!.level),
    ),
    transfer = pool === s.transfers;
  // value order for transfers is by overall
  const order = transfer
    ? [...open].sort((a, b) => (b.player?.ovr ?? 0) - (a.player?.ovr ?? 0))
    : open;
  ranked.forEach((school, tier) => {
    if (!include(school)) return;
    const roster = rosters.get(school) || [],
      spots = openSpots(s, school, roster);
    if (spots <= 0) return;
    const p = s.programs[school],
      budgetLeft = Math.max(0, p.nil - payroll(s, school, roster)),
      count = Math.min(order.length, spots * (transfer ? 4 : 3)),
      // where in the national order this program shops
      center = transfer
        ? (tier / ranked.length) * order.length * 0.9
        : (tier / ranked.length) * Math.min(order.length, 1400),
      spread = Math.max(25, order.length * 0.08);
    const picks = new Set<HRecruit>();
    for (let tries = 0; tries < count * 6 && picks.size < count; tries++) {
      const i = Math.round(center + gauss(r) * spread);
      if (i < 0 || i >= order.length) continue;
      const pr = order[i];
      if (pr.offers.some((o) => o.school === school)) continue;
      picks.add(pr);
    }
    let left = budgetLeft;
    for (const pr of picks) {
      const value = marketValue(s.sport, pr);
      if (atMarket) {
        const top = Math.max(0, ...pr.offers.map((o) => o.amount)),
          amount = Math.ceil(Math.max(value, top * 1.08) / 1000) * 1000;
        if (amount > left) continue;
        left -= amount;
        pr.offers.push({ school, amount, years: transfer ? 1 : 4 });
        continue;
      }
      // the staff's per-player money goes furthest for the best prospects, as in every sport
      const amount =
        Math.round(
          Math.min(
            value * (0.7 + r() * 0.6),
            (budgetLeft / Math.max(1, spots)) * PAY.classOfferWeight(pr.rating * 100),
          ) / 1000,
        ) * 1000;
      pr.offers.push({ school, amount: Math.max(0, amount), years: transfer ? 1 : 4 });
    }
  });
}

/**
 * Decision day: prospects in rank order pick the best offer from a school with room. On early
 * signing day only some decide; the rest wait for spring. Returns the signings.
 */
export function resolve(
  s: HSportState,
  pool: HRecruit[],
  seed: string,
  tag: string,
  stage: 'early' | 'portal' | 'spring',
  views: Map<string, TeamView>,
  rosters: Map<string, HPlayer[]>,
  /** Filled with the prospects each school's offer lapsed for, once its budget or spots ran out. */
  lapsed?: Map<string, string[]>,
  /** The league's transfer limit: the most transfers one school signs a year. */
  limit = Infinity,
) {
  const r = rngFor(seed + ':hsign:' + s.sport + ':' + s.year + ':' + tag),
    transfer = pool === s.transfers,
    taken = new Map<string, number>(),
    room = new Map<string, number>(),
    money = new Map<string, number>(),
    signed: { p: HRecruit; school: string }[] = [];
  for (const school of views.keys()) {
    room.set(school, openSpots(s, school, rosters.get(school) || []));
    money.set(
      school,
      (s.programs[school]?.nil ?? 0) - payroll(s, school, rosters.get(school) || []),
    );
  }
  // transfers already signed this year count toward the limit
  if (transfer)
    for (const school of views.keys())
      taken.set(school, (rosters.get(school) || []).filter((p) => p.transfer).length);
  const order = [...pool.filter((p) => p.status === 'open')].sort((a, b) =>
    pool === s.transfers ? (b.player?.ovr ?? 0) - (a.player?.ovr ?? 0) : a.rank - b.rank,
  );
  for (const p of order) {
    if (stage === 'early' && r() > (p.rank <= 150 ? 0.72 : 0.45)) continue;
    // Each signing uses up a spot and NIL budget; offers that no longer fit lapse. A
    // scholarship-only offer needs just the spot.
    const fits = (o: HRecruit['offers'][number]) =>
      (room.get(o.school) || 0) > 0 &&
      Math.max(0, money.get(o.school) ?? 0) >= o.amount &&
      (!transfer || (taken.get(o.school) ?? 0) < limit);
    for (const o of p.offers)
      if (views.has(o.school) && !fits(o))
        lapsed?.set(o.school, [...(lapsed.get(o.school) || []), p.name]);
    const options = p.offers
      .filter((o) => views.has(o.school) && fits(o))
      .map((o) => ({ o, score: fit(s.sport, p, o.school, o, views.get(o.school)!, r) }))
      .sort((a, b) => b.score - a.score);
    p.interest = options.slice(0, 5).map((x) => x.o.school);
    const best = options[0];
    if (!best) continue;
    p.commit = best.o.school;
    p.status = 'signed';
    if (stage === 'early') p.early = true;
    room.set(best.o.school, room.get(best.o.school)! - 1);
    if (transfer) taken.set(best.o.school, (taken.get(best.o.school) ?? 0) + 1);
    money.set(best.o.school, money.get(best.o.school)! - best.o.amount);
    signed.push({ p, school: best.o.school });
  }
  return signed;
}

/**
 * Where a prospect stands with the schools that offered him: interest shares from the same fit
 * he decides by, without the decision-day noise. Keeps the top three and any `keep` school.
 */
export function standing(
  s: HSportState,
  p: HRecruit,
  views: Map<string, TeamView>,
  keep: (t: string) => boolean,
) {
  const flat = () => 0.5,
    scored = p.offers
      .filter((o) => views.has(o.school))
      .map((o) => ({
        school: o.school,
        f: fit(s.sport, p, o.school, o, views.get(o.school)!, flat),
      }))
      .sort((a, b) => b.f - a.f);
  if (!scored.length) {
    delete p.standing;
    return;
  }
  const top = scored[0].f,
    w = scored.map((x) => DM.exp((x.f - top) / 0.035)),
    sum = w.reduce((a, b) => a + b, 0);
  p.standing = scored
    .map((x, i) => ({ school: x.school, pct: Math.round((w[i] / sum) * 100) }))
    .filter((x, i) => i < 3 || keep(x.school));
}

/** Turns a signed prospect into a player on the school's roster for next season. */
export function enroll(s: HSportState, p: HRecruit): HPlayer {
  p.enrolled = true;
  const offer = p.offers.find((o) => o.school === p.commit)!;
  if (p.player) {
    const pl = p.player;
    pl.styles = resolveBasketballStyles(pl.id, pl.styles, pl.r, p.styles);
    pl.school = p.commit!;
    pl.transfer = true;
    pl.transfers = (pl.transfers ?? 0) + 1;
    pl.sal = offer?.amount || 0;
    pl.end = s.year + 1;
    delete pl.promised;
    if (offer?.promise) pl.promised = s.year + 1;
    return pl;
  }
  return {
    id: p.id.replace('-r-', '-p-'),
    styles: resolveBasketballStyles(p.id, p.styles, p.r),
    ...(p.appearance ? { appearance: p.appearance } : {}),
    name: p.name,
    school: p.commit!,
    pos: p.pos,
    year: 0,
    ht: p.ht,
    wt: p.wt,
    r: [...p.r],
    pot: p.pot,
    ovr: p.ovr,
    state: p.state,
    ...(p.intl ? { intl: p.intl } : {}),
    stars: p.stars,
    rating: p.rating,
    sal: offer?.amount || 0,
    end: s.year + (offer?.years || 4),
    dev: p.dev,
    st: new Array(T.LINE_LENGTH).fill(0),
    ...(offer?.promise ? { promised: s.year + 1 } : {}),
  };
}

/** A walk-on to fill a thin roster after spring signing. */
export function walkOn(s: HSportState, school: string, id: string, level: number, r: () => number) {
  const f = facts(s.sport),
    pos = (['PG', 'SG', 'SF', 'PF', 'C'] as Pos[])[Math.floor(r() * 5)];
  const p = makePlayer({
    id,
    school,
    sport: s.sport,
    pos,
    year: 0,
    level,
    heights: f.roster.heights,
    origin: { states: f.roster.states, intl: 0.05, countries: f.roster.countries },
    home: schoolFact(school)?.state,
    r,
  });
  p.stars = 2;
  return p;
}

/** National order by composite (ties keep the current order) and position ranks after it. */
export function rankHoopsClass(list: HRecruit[]) {
  list.sort((a, b) => b.rating - a.rating || a.rank - b.rank);
  const byPos = new Map<Pos, number>();
  list.forEach((p, i) => {
    p.rank = i + 1;
    byPos.set(p.pos, (byPos.get(p.pos) || 0) + 1);
    p.posRank = byPos.get(p.pos)!;
  });
}
