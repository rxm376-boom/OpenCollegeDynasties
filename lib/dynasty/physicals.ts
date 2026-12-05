import baseline from './player-physicals.json';
import geography from './recruiting-calibration.json';
import type { Player, World } from './engine';
import competition from './competition';
import * as DM from './det-math';
import * as PHY from './physique';
import * as RT from './ratings';
export const PHYSICAL_BASELINE = baseline;
export type Physical = {
  height?: number;
  weight?: number;
  physicalVersion?: string;
  hometown?: string;
  physicalAge?: number;
  physicalGrowth?: number;
  physicalRole?: string;
};
type Row = [number, number, number, number, string];
type Identity = {
  id: string;
  position: string;
  stars?: number;
  entryStars?: number;
  year?: number;
};
const data = baseline as unknown as {
  samples: Record<string, Row[]>;
  growth: Record<string, Record<string, number>>;
  schoolTiers: Record<string, Record<string, Record<string, number>>>;
  maturity: number[];
};
const cap = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const rng = (seed: string) => competition.rng(seed) as () => number;
export const formatHeight = (inches?: number) =>
  inches ? `${Math.floor(inches / 12)}′ ${inches % 12}″` : '—';
export const formatSize = (p: Physical) => `${formatHeight(p.height)} · ${p.weight ?? '—'} lb`;
const starsOf = (p: Identity) => p.stars ?? p.entryStars ?? 0;
const maturity = (age: number) => data.maturity[cap(age, 0, 4)];
function growth(position: string, stars: number) {
  return data.growth[position]?.[String(stars)] ?? 0;
}
function weighted<T>(rows: T[], weights: number[]) {
  const cumulative: number[] = [];
  let total = 0;
  for (const w of weights) {
    total += w;
    cumulative.push(total);
  }
  return (r: () => number) => {
    const pick = r() * total;
    let lo = 0,
      hi = rows.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cumulative[m] > pick) hi = m;
      else lo = m + 1;
    }
    return rows[lo];
  };
}
const cache = new Map<string, ReturnType<typeof population>>();
function population(position: string, stars: number, age: number) {
  const all = data.samples[position] || data.samples.WR,
    rated = all.filter((r) => r[3] >= 2),
    own = stars >= 2 ? rated.filter((r) => r[3] === stars) : [],
    pool = stars >= 2 && rated.length ? rated : all,
    weightedAge = (r: Row) => DM.exp(-Math.abs(r[2] - age) * 1.1),
    parentWeights = pool.map(
      (r) => weightedAge(r) * (stars >= 2 ? DM.exp(-Math.abs(r[3] - stars) * 2) : 1),
    ),
    exact = own.length ? weighted(own, own.map(weightedAge)) : null,
    parent = weighted(pool, parentWeights),
    reliability = own.length / (own.length + 15);
  const mean = (rs: Row[], ws: number[]) => {
    const total = ws.reduce((n, x) => n + x, 0);
    return [
      rs.reduce((n, r, i) => n + r[0] * ws[i], 0) / total,
      rs.reduce((n, r, i) => n + (r[1] - growth(position, r[3]) * maturity(r[2])) * ws[i], 0) /
        total,
    ];
  };
  const parentMean = mean(pool, parentWeights),
    means = new Map<number, number[]>();
  for (const tier of [0, 2, 3, 4, 5]) {
    const rs = all.filter((r) => r[3] === tier);
    if (!rs.length) {
      means.set(tier, parentMean);
      continue;
    }
    const raw = mean(
        rs,
        rs.map(() => 1),
      ),
      a = rs.length / (rs.length + 25);
    means.set(
      tier,
      raw.map((v, i) => v * a + parentMean[i] * (1 - a)),
    );
  }
  return {
    all,
    own,
    exact,
    parent,
    reliability,
    means,
    n: stars >= 2 ? own.length : all.length,
    ageN: (stars >= 2 ? own : all).filter((r) => r[2] === age).length,
  };
}
function model(position: string, stars: number, age: number) {
  const key = position + ':' + stars + ':' + age;
  let m = cache.get(key);
  if (!m) {
    m = population(position, stars, age);
    cache.set(key, m);
  }
  return m;
}
/** Paired observations conditioned on entry tier and age, with partial pooling for sparse cells. */
export function generatePhysical(p: Identity, seed: string, incoming = false) {
  const star = starsOf(p),
    age = incoming ? 0 : cap(p.year ?? 0, 0, 4),
    r = rng(seed + ':physical:' + p.id + ':' + p.position),
    m = model(p.position, star, age),
    row = m.exact && r() < m.reliability ? m.exact(r) : m.parent(r),
    target = m.means.get(star)!,
    source = m.means.get(row[3])!,
    shift = star >= 2 && row[3] !== star,
    rate = growth(p.position, star),
    height = cap(Math.round(row[0] + (shift ? target[0] - source[0] : 0)), 60, 88),
    weight = cap(
      Math.round(
        row[1] -
          growth(p.position, row[3]) * maturity(row[2]) +
          rate * maturity(age) +
          (shift ? target[1] - source[1] : 0),
      ),
      130,
      420,
    );
  return {
    height,
    weight,
    physicalVersion: baseline.version,
    physicalAge: age,
    physicalGrowth: rate,
    physicalRole: row[4],
  };
}
export function physicalRange(position: string, incoming = false, stars = 0, age = 0) {
  age = incoming ? 0 : age;
  const m = model(position, stars, age),
    rows = Array.from({ length: 512 }, (_, i) =>
      generatePhysical(
        { id: 'comparison-' + i, position, stars, year: age },
        'position-baseline',
        incoming,
      ),
    ),
    q = (field: 'height' | 'weight', fraction: number) =>
      rows.map((r) => r[field]).sort((a, b) => a - b)[Math.floor((rows.length - 1) * fraction)];
  return {
    n: m.n,
    ageN: m.ageN,
    pooled: m.n < 30,
    height: [q('height', 0.1), q('height', 0.9)],
    weight: [q('weight', 0.1), q('weight', 0.9)],
  };
}
const originalSchools = new Map(
  Object.keys(data.schoolTiers).map((name) => ['p-' + competition.hash(name), name]),
);
/** Initial fictional rosters inherit each school's historical position/tier mix, not a tier guessed from size. */
const nationalTiers = Object.values(data.schoolTiers).reduce<
  Record<string, Record<string, number>>
>((all, school) => {
  for (const [position, tiers] of Object.entries(school)) {
    all[position] ??= {};
    for (const [tier, n] of Object.entries(tiers))
      all[position][tier] = (all[position][tier] || 0) + n;
  }
  return all;
}, {});
/** A school's historical entry-tier mix at one position, or the national mix when it has none. */
export function historicalTiers(school: string, position: string) {
  const own = data.schoolTiers[school]?.[position];
  return own && Object.keys(own).length ? own : nationalTiers[position] || {};
}
/**
 * FCS entry-tier mix at one position: 247Sports-tracked FCS signings, plus the unrated
 * signees the services don't track, which fill out each FCS class as 2-stars.
 */
const fcsCalibration = (
  geography as unknown as {
    fcs: {
      trackedPerYear: number;
      signeesPerSchool: number;
      cells: { position: string; tier: number; count: number }[];
    };
  }
).fcs;
const fcsTierMix: Record<string, Record<string, number>> = {};
{
  const tracked = fcsCalibration.trackedPerYear / (128 * fcsCalibration.signeesPerSchool);
  for (const c of fcsCalibration.cells) {
    const row = (fcsTierMix[c.position] ??= {});
    row[c.tier] = (row[c.tier] || 0) + c.count;
    row[2] = (row[2] || 0) + (c.count * (1 - tracked)) / tracked;
  }
}
export const fcsTiers = (position: string) => fcsTierMix[position] || fcsTierMix.WR;
/** Pooled entry-tier mix of a group of schools at one position. */
export function pooledTiers(schools: string[], position: string) {
  const all: Record<string, number> = {};
  for (const school of schools)
    for (const [tier, n] of Object.entries(data.schoolTiers[school]?.[position] || {}))
      all[tier] = (all[tier] || 0) + n;
  return Object.keys(all).length ? all : nationalTiers[position] || {};
}
export function entryTier(id: string, pool: Record<string, number>, seed: string) {
  const entries = Object.entries(pool);
  if (!entries.length) return 0;
  return Number(
    weighted(
      entries,
      entries.map((e) => e[1]),
    )(rng(seed + ':entry-tier:' + id))[0],
  );
}
function initialStars(p: Player, seed: string) {
  const origin = originalSchools.get(p.id.slice(0, p.id.lastIndexOf('-'))) || p.origin || p.school;
  return entryTier(p.id, historicalTiers(origin, p.position), seed);
}
export function initializePhysicals(w: World) {
  const byId = new Map<string, Player>(),
    levels = new Map(w.schools.map((s) => [s.name, s.strength ?? 0]));
  for (const p of w.players) {
    if (!p.entryStars && p.id.startsWith('p-')) p.entryStars = initialStars(p, w.seed) || undefined;
    if (!p.hometown) {
      const cities = geography.cities.filter((c) => c.state === p.state),
        r = rng(w.seed + ':hometown:' + p.id);
      let pick = r() * cities.reduce((n, c) => n + c.count, 0);
      p.hometown = cities.find((c) => (pick -= c.count) <= 0)?.city || p.state;
    }
    if (p.physicalVersion !== baseline.version || !p.height || !p.weight)
      Object.assign(p, generatePhysical(p, w.seed, p.year === 0));
    else if (p.physicalAge !== undefined && p.year > p.physicalAge) {
      // a year older: he fills out on his own, and the school's strength and nutrition
      // facility adds to it (physique.ts)
      const level = levels.get(p.school) ?? 0,
        natural = (p.physicalGrowth ?? 0) * (maturity(p.year) - maturity(p.physicalAge)),
        { gain, extra } = PHY.weightGain(natural, level),
        most = Math.max(p.weight, PHY.FOOTBALL_MAX_WEIGHT[p.position] ?? 420),
        before = p.weight;
      p.weight = cap(Math.round(p.weight + gain), 130, Math.min(420, most));
      const added = Math.max(0, Math.min(extra, p.weight - before - natural));
      if (added > 0 && PHY.FOOTBALL_SIZE_POSITIONS.has(p.position))
        RT.setRatings(
          p,
          PHY.addMuscle(
            p.ratings,
            RT.weightsOf(p.position),
            RT.MUSCLE,
            added,
            Math.max(p.ability, p.potential),
            1,
          ),
        );
      const r = rng(w.seed + ':grow-taller:' + p.id + ':' + p.year);
      if (!p.grew && p.year <= 2 && r() < PHY.heightChance(level)) {
        p.height = Math.min(88, p.height + 1);
        p.grew = true;
      }
      p.physicalAge = p.year;
    }
    byId.set(p.id, p);
  }
  for (const p of [...w.recruits, ...w.transfers]) {
    if (p.player) {
      const own = byId.get(p.player.id) || p.player;
      if (own.physicalVersion !== baseline.version || !own.height || !own.weight)
        Object.assign(own, generatePhysical(own, w.seed, own.year === 0));
      const physical = {
        height: own.height,
        weight: own.weight,
        physicalVersion: own.physicalVersion,
        physicalAge: own.physicalAge,
        physicalGrowth: own.physicalGrowth,
        physicalRole: own.physicalRole,
        hometown: own.hometown || p.hometown,
      };
      Object.assign(p, physical);
      Object.assign(p.player, physical);
    } else if (p.physicalVersion !== baseline.version || !p.height || !p.weight)
      Object.assign(p, generatePhysical(p, w.seed, true));
  }
  return w;
}
