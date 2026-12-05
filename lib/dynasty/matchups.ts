import data from './data.json';
import geography from './recruiting-geography.json';
import type { World, Game, Recruit } from './engine';
import { conferenceOf, schoolOf, schoolFact, strength, region, seeded } from './engine';
import { demandShift } from './fans';
import { has } from './school-tree';
import { isCurated, pairKey } from './rivalry-catalog';
import { rivalryWeight, traditionStrength } from './heritage';
import * as DM from './det-math';
import * as V from './venue';
const cap = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
// Land and river boundaries. Corner-only contact (AZ–CO, NM–UT) is excluded.
const borders: Record<string, string> = {
  AL: 'FL GA MS TN',
  AK: '',
  AZ: 'CA NM NV UT',
  AR: 'LA MS MO OK TN TX',
  CA: 'AZ NV OR',
  CO: 'KS NE NM OK UT WY',
  CT: 'MA NY RI',
  DE: 'MD NJ PA',
  DC: 'MD VA',
  FL: 'AL GA',
  GA: 'AL FL NC SC TN',
  HI: '',
  ID: 'MT NV OR UT WA WY',
  IL: 'IN IA KY MO WI',
  IN: 'IL KY MI OH',
  IA: 'IL MN MO NE SD WI',
  KS: 'CO MO NE OK',
  KY: 'IL IN MO OH TN VA WV',
  LA: 'AR MS TX',
  ME: 'NH',
  MD: 'DC DE PA VA WV',
  MA: 'CT NH NY RI VT',
  MI: 'IN OH WI',
  MN: 'IA ND SD WI',
  MS: 'AL AR LA TN',
  MO: 'AR IL IA KS KY NE OK TN',
  MT: 'ID ND SD WY',
  NE: 'CO IA KS MO SD WY',
  NV: 'AZ CA ID OR UT',
  NH: 'ME MA VT',
  NJ: 'DE NY PA',
  NM: 'AZ CO OK TX',
  NY: 'CT MA NJ PA VT',
  NC: 'GA SC TN VA',
  ND: 'MN MT SD',
  OH: 'IN KY MI PA WV',
  OK: 'AR CO KS MO NM TX',
  OR: 'CA ID NV WA',
  PA: 'DE MD NJ NY OH WV',
  RI: 'CT MA',
  SC: 'GA NC',
  SD: 'IA MN MT NE ND WY',
  TN: 'AL AR GA KY MS MO NC VA',
  TX: 'AR LA NM OK',
  UT: 'AZ CO ID NV WY',
  VT: 'MA NH NY',
  VA: 'DC KY MD NC TN WV',
  WA: 'ID OR',
  WV: 'KY MD OH PA VA',
  WI: 'IL IA MI MN',
  WY: 'CO ID MT NE SD UT',
};
export const borderingStates = (a: string, b: string) =>
  a !== b && (borders[a] || '').split(' ').includes(b);
const key = pairKey;

// Overrides are looked up for every pair of schools many times a step, so each list is indexed
// once by pair (first entry wins, like a scan) and rebuilt when the list changes length.
const overrideIndex = new WeakMap<object, { n: number; map: Map<string, boolean> }>();
function override(w: World, k: string) {
  const list = w.rivalryOverrides;
  if (!list?.length) return undefined;
  let ix = overrideIndex.get(list);
  if (!ix || ix.n !== list.length) {
    const map = new Map<string, boolean>();
    for (const p of list) {
      const pk = key(p.a, p.b);
      if (!map.has(pk)) map.set(pk, p.enabled);
    }
    overrideIndex.set(list, (ix = { n: list.length, map }));
  }
  return ix.map.get(k);
}
export function isRivalry(w: World, a: string, b: string) {
  const k = key(a, b);
  return override(w, k) ?? isCurated(k);
}
export function rivals(w: World, name: string) {
  return data.schools
    .filter((s) => s.name !== name && isRivalry(w, name, s.name))
    .map((s) => s.name);
}
export function miles(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180,
    dlat = (b[0] - a[0]) * rad,
    dlon = (b[1] - a[1]) * rad,
    h =
      DM.pow(DM.sin(dlat / 2), 2) +
      DM.cos(a[0] * rad) * DM.cos(b[0] * rad) * DM.pow(DM.sin(dlon / 2), 2);
  return 3958.8 * 2 * DM.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
export function campusMiles(a: string, b: string) {
  const x = schoolFact(a),
    y = schoolFact(b);
  return miles([x.latitude, x.longitude], [y.latitude, y.longitude]);
}
export function matchup(w: World, g: Game) {
  const a = schoolFact(g.home),
    b = schoolFact(g.away),
    ca = conferenceOf(w, g.home),
    cb = conferenceOf(w, g.away),
    sameState = a.state === b.state,
    border = borderingStates(a.state, b.state),
    distance = campusMiles(g.home, g.away),
    rivalry = isRivalry(w, g.home, g.away),
    conference = !!ca && ca.id === cb?.id,
    power = Number(ca?.tier === 'power') + Number(cb?.tier === 'power'),
    fcs = Number(ca?.tier === 'fcs') + Number(cb?.tier === 'fcs');
  const local = Math.max(
      sameState ? 0.045 : border ? 0.025 : 0,
      Math.max(0, 1 - distance / 650) * 0.045,
    ),
    // A guarantee game against an FCS visitor sells fewer seats than an FBS opponent.
    competition = conference
      ? 0.025
      : fcs === 1
        ? -0.035
        : power === 2
          ? 0.045
          : power === 1
            ? 0.005
            : -0.015;
  return {
    sameState,
    border,
    distance,
    rivalry,
    conference,
    power,
    local,
    competition,
    labels: [
      ...(rivalry ? ['Rivalry'] : []),
      ...(sameState ? ['In-state'] : border ? ['Border states'] : []),
      ...(distance < 300 ? ['Nearby campuses'] : []),
      conference ? 'Conference' : 'Nonconference',
      fcs === 2
        ? 'FCS matchup'
        : fcs === 1
          ? 'FBS vs FCS'
          : power === 2
            ? 'Power vs power'
            : power === 1
              ? 'Power vs non-power'
              : 'Non-power matchup',
    ],
  };
}
export type GateReceipt = {
  signature: string;
  price: number;
  capacity: number;
  attendance: number;
  /** Fans who wanted a seat and found the house full. */
  turnedAway: number;
  tickets: number;
  extras: number;
  demand: number;
  drivers: string[];
};
/** What a fan spends beyond the ticket at a standard venue: concessions, parking, programs. */
export const EXTRAS = 12;
export const gateSignature = (g: Game) => `${g.home}|${g.away}|${g.week}`;
/**
 * What a seat is worth before demand falls away, from the program's brand. It climbs
 * steeply, as real ticket prices do: about $70 at the biggest brands, $45 at a solid power
 * program, under $30 at a typical Group of Five school.
 */
export const fairPrice = (brand: number) => Math.max(10, 70 * DM.pow(brand / 90, 3));
/** Game-day demand a program's brand adds over a small school's: nothing below an appeal of 55. */
export const brandDraw = (appeal: number) => Math.max(0, appeal - 55) * 0.006;
export function gateRevenue(w: World, g: Game, forecast = false): GateReceipt {
  if (!forecast && g.gate?.signature === gateSignature(g)) return g.gate;
  const s = schoolOf(w, g.home),
    m = matchup(w, g),
    past = w.season.games.filter(
      (x) => x.week < g.week && x.winner && [x.home, x.away].includes(s.name),
    ),
    winPct = past.length ? past.filter((x) => x.winner === s.name).length / past.length : 0.5,
    price = g.ticketPrice ?? s.ticket;
  // A neutral site is a third venue both schools sell, sized for the bigger of the two schools'
  // followings (their stadiums before any expansion, which doesn't move a neutral game), and both
  // fan bases buy seats.
  const v = schoolOf(w, g.away),
    support = (x: typeof s) => x.audience?.fanSupport ?? x.attributes.appeal,
    fans = g.neutral ? (support(s) + support(v)) / 2 : support(s),
    // what a seat is worth comes from the program's brand; this season's enthusiasm fills seats
    fair = fairPrice(
      g.neutral ? (s.attributes.appeal + v.attributes.appeal) / 2 : s.attributes.appeal,
    ),
    home = g.neutral ? null : s.venue,
    base = g.neutral
      ? Math.max(
          s.program?.baseCapacity ?? V.builtSeats(s.venue),
          v.program?.baseCapacity ?? V.builtSeats(v.venue),
        )
      : (s.program?.baseCapacity ?? V.builtSeats(s.venue)),
    seats = home ? V.seats(home) : base;
  const demand = cap(
      0.18 +
        // a big brand fills its stadium most Saturdays: power programs sell out, smaller ones
        // fill as their following allows
        brandDraw(
          g.neutral ? (s.attributes.appeal + v.attributes.appeal) / 2 : s.attributes.appeal,
        ) +
        strength(w, s.name) / 220 +
        fans / 1600 +
        schoolOf(w, g.away).attributes.appeal / 600 +
        winPct * 0.1 +
        m.local +
        m.competition +
        (m.rivalry ? 0.09 * rivalryWeight(w, g.home, g.away) : 0) +
        traditionStrength(w, s.name, 'gameday') * 0.03 +
        (m.rivalry && has(w, s.name, 'rivalry-protection') ? 0.04 : 0) +
        (has(w, s.name, 'landmark-venue') ? 0.04 : 0) +
        (home ? V.demand(home) : 0) +
        demandShift(s) -
        (Math.max(0, price - fair) / fair) * 0.6,
      0.15,
      // demand past a full house turns fans away: what a bigger stadium would sell
      1.5,
    ),
    wanted = Math.round(base * demand * (1 + Math.max(0, fans - 70) * 0.005)),
    attendance = Math.min(seats, wanted);
  return {
    signature: gateSignature(g),
    price,
    capacity: seats,
    attendance,
    turnedAway: wanted - attendance,
    tickets: Math.round(attendance * price),
    extras: Math.round(
      attendance *
        (EXTRAS + (has(w, s.name, 'premium-seating') ? 6 : 0) + (home ? V.spendPerFan(home) : 0)) +
        (home ? V.premiumPerGame(home) * Math.min(1, attendance / Math.max(1, seats)) : 0),
    ),
    demand,
    drivers: m.labels,
  };
}
const traitCache = new WeakMap<Recruit, { tier: string; favorite: string | undefined }>();
export function recruitingTraits(p: Recruit) {
  const cached = traitCache.get(p);
  if (cached) return cached;
  const r = seeded(p.id + ':roots'),
    // Home-state favorites are FBS programs; FCS schools recruit without that pull.
    favorites = data.schools.filter(
      (s) => s.state === p.state && (s as { division?: string }).division !== 'FCS',
    ),
    favorite =
      r() < 0.35 && favorites.length
        ? favorites[Math.floor(r() * favorites.length)].name
        : undefined;
  const result = {
    tier: p.preferences.tier ?? (r() < 0.7 ? 'power' : r() < 0.5 ? 'non-power' : 'any'),
    favorite: p.preferences.favorite ?? favorite,
  };
  traitCache.set(p, result);
  return result;
}
// Geography is fixed for a prospect, and recruiting scores it for every school many times. The
// score depends only on the hometown and the prospect's geographic preferences, so prospects who
// share them share one entry, and entries outlive a single simulation step.
type GeoRow = Map<string, ReturnType<typeof scoreGeography>>;
const geoCache = new Map<string, GeoRow>();
/** Team Builder universes can reuse a school name for a different campus. */
export function clearGeography() {
  clearGeoRows();
  distances.clear();
}
// Each prospect remembers its row while its hometown and preferences stay the same, so hot CPU
// passes skip building the string key.
const geoRows = new WeakMap<
  Recruit,
  {
    generation: number;
    state: string;
    hometown?: string;
    geography: unknown;
    region: unknown;
    row: GeoRow;
  }
>();
let geoGeneration = 0;
const geoKey = (p: Recruit) =>
  p.state + '|' + p.hometown + '|' + p.preferences.geography + '|' + p.preferences.region;
function clearGeoRows() {
  geoCache.clear();
  geoGeneration++;
}
export function geographicFit(p: Recruit, name: string) {
  let held = geoRows.get(p);
  if (
    !held ||
    held.state !== p.state ||
    held.hometown !== p.hometown ||
    held.geography !== p.preferences.geography ||
    held.region !== p.preferences.region ||
    held.generation !== geoGeneration
  ) {
    const key = geoKey(p);
    let row = geoCache.get(key);
    if (!row) {
      if (geoCache.size > 40000) clearGeoRows();
      geoCache.set(key, (row = new Map()));
    }
    held = {
      generation: geoGeneration,
      state: p.state,
      hometown: p.hometown,
      geography: p.preferences.geography,
      region: p.preferences.region,
      row,
    };
    geoRows.set(p, held);
  }
  const row = held.row;
  let fit = row.get(name);
  if (!fit) row.set(name, (fit = scoreGeography(p, name)));
  return fit;
}
// Hometown-to-campus distances depend only on reference data, so they are kept for the session.
const distances = new Map<string, Map<string, number>>();
function campusDistance(p: Recruit, name: string) {
  const city = (geography.cities as Record<string, number[]>)[p.state + '|' + p.hometown],
    key = city ? p.state + '|' + p.hometown : p.state;
  let row = distances.get(key);
  if (!row) distances.set(key, (row = new Map()));
  let distance = row.get(name);
  if (distance === undefined) {
    const f = schoolFact(name),
      coords = city || (geography.states as Record<string, number[]>)[p.state];
    distance = coords ? miles(coords as [number, number], [f.latitude, f.longitude]) : 1200;
    row.set(name, distance);
  }
  return distance;
}
function scoreGeography(p: Recruit, name: string) {
  const f = schoolFact(name),
    distance = campusDistance(p, name),
    near = cap(100 - distance / 12),
    same = f.state === p.state,
    border = borderingStates(p.state, f.state);
  let score = 70;
  if (p.preferences.geography === 'home') score = cap((same ? 70 : border ? 30 : 10) + near * 0.3);
  if (p.preferences.geography === 'away') score = same ? 15 : cap(65 + distance / 45);
  if (p.preferences.geography === 'region')
    score = cap((region(f.state) === p.preferences.region ? 65 : border ? 40 : 15) + near * 0.35);
  return {
    score,
    distance,
    same,
    border,
    approximate: !(geography.cities as Record<string, number[]>)[p.state + '|' + p.hometown],
  };
}
export function recruitingContext(w: World, p: Recruit, name: string) {
  const traits = recruitingTraits(p),
    c = conferenceOf(w, name),
    geo = geographicFit(p, name),
    favorite = traits.favorite,
    roots = !favorite ? 70 : name === favorite ? 100 : isRivalry(w, name, favorite) ? 20 : 60,
    tier = traits.tier === 'any' ? 70 : c?.tier === traits.tier ? 100 : 35;
  return { geo, roots, tier, traits };
}
