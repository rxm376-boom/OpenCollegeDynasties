import { schemeFit } from './schemes';
import * as CR from './class-rank';
import { origin } from './universe';
import { generatePhysical } from './physicals';
import baseline from './recruiting-calibration.json';
import { recruitingContext } from './matchups';
import type { World, Recruit, Offer, School, Attributes } from './engine';
import { seeded, schoolOf, conferenceOf, strength, grade, roster, commitments } from './engine';
import { STARTERS } from './portal';
import type { Calibration } from './management';
import { developmentAppeal } from './draft';
import { visitBonus, rankedOffers } from './visits';
import { memo } from './memo';
import { has } from './school-tree';
import { traditionStrength } from './heritage';
import * as DM from './det-math';
import { payScore as payValue } from './player-pay';
import * as RT from './ratings';
export const HISTORICAL_BASELINE = baseline as Calibration & typeof baseline;
export const FACTORS = ['academics', 'winning', 'tradition', 'development', 'facilities'] as const;
export type FitFactor = (typeof FACTORS)[number];
export type PlayerValues = Record<FitFactor, number>;
export const FACTOR_LABELS: Record<FitFactor, string> = {
  academics: 'Academics',
  winning: 'Recent success',
  tradition: 'Program history',
  development: 'Player development',
  facilities: 'Facilities',
};
const cap = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const groups = [
  [94, 'Palo Alto|Durham|Evanston|Bayou City|West End|South Bend'],
  [
    88,
    'Michigan|Berkeley|Westwood|Southern California|Virginia|North Carolina|Georgia Poly|Winston-Salem|New Orleans Uptown|Hudson Military Academy|Chesapeake Naval Academy|Mountain Flight Academy|Chestnut Hill',
  ],
  [
    80,
    'Florida|Texas|Washington|Wisconsin|Illinois|Wabash|State of Ohio|State of Pennsylvania|New Brunswick|Maryland|Coral Gables|Georgia|State of Florida|Provo|Texas Agricultural|Dallas Methodist|Syracuse|Massachusetts|Connecticut|Indiana|Minnesota|Pittsburgh',
  ],
  [
    72,
    'Arizona|State of Arizona|Arkansas|Colorado|State of Colorado|Kentucky|State of Louisiana|Missouri|State of Michigan|State of Mississippi|Tennessee|Auburn Plains|Alabama|Oregon|State of Oregon|Utah|Iowa|State of Iowa|Kansas|State of Kansas|Oklahoma|State of Oklahoma|Nebraska|South Carolina|Upstate Carolina|Buffalo|Delaware|Athens Ohio',
  ],
] as const;
// Editable game assessments, not a sourced academic ranking or admissions model.
export function academicsBaseline(name: string) {
  const id = origin(name);
  return groups.find(([, names]) => names.split('|').includes(id))?.[0] ?? 64;
}
export function schoolAttributes(s: School): Attributes {
  const a = s.attributes;
  return {
    ...a,
    academics: a.academics ?? academicsBaseline(s.name),
    recentSuccess: a.recentSuccess ?? a.coaching,
    tradition:
      a.tradition ??
      ([
        'Alabama',
        'State of Ohio',
        'Oklahoma',
        'Southern California',
        'South Bend',
        'Michigan',
        'Coral Gables',
        'Texas',
        'State of Pennsylvania',
        'State of Florida',
        'Florida',
        'State of Louisiana',
        'Nebraska',
        'Upstate Carolina',
        'Tennessee',
      ].includes(origin(s.name))
        ? 92
        : a.appeal),
  };
}
export function playerValues(seed: string): PlayerValues {
  const r = seeded(seed + ':values'),
    main = Math.floor(r() * FACTORS.length),
    values = Object.fromEntries(
      FACTORS.map((k, i) => [k, i === main ? 4 + r() * 4 : 0.2 + r()]),
    ) as PlayerValues;
  return values;
}
export function preferenceValues(p: Recruit): PlayerValues {
  return p.preferences.factors || playerValues(p.id);
}
export function importantFactors(p: Recruit) {
  const v = preferenceValues(p);
  return FACTORS.slice()
    .sort((a, b) => v[b] - v[a])
    .slice(0, 2);
}
const prestigeIndexes = new WeakMap<World, { key: string; scores: Map<string, number> }>();
/**
 * National brand on a 0–100 curve by rank: history and recent results count the same, with
 * appeal after them. The curve still favors the top, but a program on a run climbs it and one
 * in a slump slides down it, whatever its history.
 */
export function programPrestige(w: World, name: string) {
  const key = w.year + ':' + w.phase;
  let index = prestigeIndexes.get(w);
  if (!index || index.key !== key) {
    const ranked = w.schools
        .map((s) => {
          const a = schoolAttributes(s);
          return [s.name, a.tradition! * 0.4 + a.recentSuccess! * 0.4 + a.appeal * 0.2] as const;
        })
        .sort((a, b) => b[1] - a[1] || DM.byText(a[0], b[0])),
      last = Math.max(1, ranked.length - 1);
    index = {
      key,
      scores: new Map(ranked.map(([n], i) => [n, Math.round(100 * DM.pow(1 - i / last, 1.5))])),
    };
    prestigeIndexes.set(w, index);
  }
  return index.scores.get(name) ?? 0;
}
/**
 * How much a player cares about early playing time, 0–1. Every player has his own: some
 * five-stars would rather compete in a room full of them, others want to start right away.
 */
export const playingTimeTaste = (p: Recruit) => seeded(p.id + ':playing-time')();
const roomIndexes = new WeakMap<World, { key: string; rooms: Map<string, number[]> }>();
/** Abilities of a school's players at a position who will still be there next season. */
function room(w: World, school: string, position: string) {
  const key = w.year + ':' + w.phase + ':' + w.players.length;
  let index = roomIndexes.get(w);
  if (!index || index.key !== key) roomIndexes.set(w, (index = { key, rooms: new Map() }));
  const id = school + '|' + position;
  let list = index.rooms.get(id);
  if (!list) {
    list = roster(w, school)
      .filter((x) => x.position === position && x.year < 3)
      .map((x) => x.ability);
    index.rooms.set(id, list);
  }
  return list;
}
/**
 * Early playing time at a school: how many players at his position, still there next season or
 * already signed, are as good as he projects to be. Up to the starting spots it's 100; each
 * player more ahead of him costs 30.
 */
/**
 * The playing time a prospect sees at a school, with `extra` more players at his position signing
 * ahead of him (better prospects decide first on signing day).
 */
export function playingTime(w: World, p: Recruit, school: string, extra = 0) {
  const mine = p.player ? p.player.ability : (RT.overall(p.position, p.ratings) + p.potential) / 2,
    own = p.player && p.origin === school ? p.player.id : undefined,
    ahead =
      room(w, school, p.position).filter((a) => a >= mine).length -
      (own && p.player!.ability >= mine ? 1 : 0) +
      commitments(w, school).filter(
        (x) => x.id !== p.id && x.position === p.position && x.rating >= p.rating,
      ).length +
      extra;
  return cap(100 - Math.max(0, ahead - ((STARTERS[p.position] ?? 1) - 1)) * 30);
}
// Elite prospects weigh national brand more; the recruit's own taste for prestige sets the rest.
const PRESTIGE_BY_STARS: Record<number, number> = { 5: 1.25, 4: 1, 3: 0.6, 2: 0.35 };
export function fitBreakdown(w: World, p: Recruit, o: Offer) {
  return memo(p, 'fit:' + o.school + ':' + o.amount + ':' + o.years, () => scoreFit(w, p, o));
}
function scoreFit(w: World, p: Recruit, o: Offer) {
  const a = schoolAttributes(schoolOf(w, o.school)),
    c = conferenceOf(w, o.school),
    v = preferenceValues(p),
    total = FACTORS.reduce((n, k) => n + v[k], 0) || 1,
    moneyWeight = cap(p.preferences.money, 0.1, 0.9),
    other = 1 - moneyWeight;
  const net =
    Math.max(0, o.amount - (p.origin === o.school ? 0 : p.fee / o.years)) *
    (has(w, o.school, 'booster-match') ? 1.15 : 1);
  const payScore = payValue(net);
  const context = recruitingContext(w, p, o.school),
    geo = context.geo.score;
  const term = p.preferences.duration === 'security' ? 40 + o.years * 12 : 100 - (o.years - 1) * 13;
  const factors = FACTORS.map((k) => ({
    key: k,
    label: FACTOR_LABELS[k],
    score:
      k === 'winning'
        ? a.recentSuccess! * 0.75 + strength(w, o.school) * 0.25
        : k === 'development'
          ? developmentAppeal(w, o.school, a.development)
          : k === 'academics' && has(w, o.school, 'scholar-athletes')
            ? Math.min(100, a[k]! + 10)
            : k === 'tradition'
              ? Math.min(100, a[k]! + traditionStrength(w, o.school, 'recruiting') * 6)
              : a[k]!,
    weight: (other * 0.5 * v[k]) / total,
  }));
  const rows = [
    { key: 'money', label: 'Net compensation', score: payScore, weight: moneyWeight },
    { key: 'geography', label: 'Geographic fit', score: geo, weight: other * 0.25 },
    {
      key: 'conference',
      label: 'Conference preference',
      score: c?.id === p.preferences.conference || c?.name === p.preferences.conference ? 100 : 35,
      weight: other * 0.075,
    },
    {
      key: 'tier',
      label: 'Power / non-power preference',
      score: context.tier,
      weight: other * 0.05,
    },
    { key: 'roots', label: 'School ties & rivalries', score: context.roots, weight: other * 0.025 },
    { key: 'term', label: 'Contract security', score: term, weight: other * 0.1 },
    ...factors,
  ];
  // Prestige takes its share of the non-money weight; the other rows keep their proportions.
  const prestigeShare =
      0.3 * cap(p.preferences.prestige ?? 0.5, 0, 1) * (PRESTIGE_BY_STARS[p.stars] ?? 0.6),
    rest = 1 - prestigeShare,
    role = schemeFit(w, p, o.school),
    // playing time takes its share from the other non-money rows, by the player's own taste
    minutes = 0.15 * (0.2 + 1.6 * playingTimeTaste(p)),
    weighted = rows.map((x) =>
      x.key === 'money' ? x : { ...x, weight: x.weight * 0.9 * rest * (1 - minutes) },
    );
  weighted.push({
    key: 'playingTime',
    label: 'Playing time',
    score: playingTime(w, p, o.school),
    weight: other * minutes * rest,
  });
  weighted.push({
    key: 'scheme',
    label: 'Scheme & role fit',
    score: role.score,
    weight: other * 0.1 * rest * (1 - minutes),
  });
  if (prestigeShare > 0)
    weighted.push({
      key: 'prestige',
      label: 'Program prestige',
      score: programPrestige(w, o.school),
      weight: other * prestigeShare,
    });
  const visit = visitBonus(p, o.school),
    // School tree programs: academic advising, retention and portal pull.
    programs =
      (has(w, o.school, 'academic-advising') ? Math.min(4, (12 * v.academics) / total) : 0) +
      (p.origin === o.school && has(w, o.school, 'retention-fund') ? 4 : 0) +
      (p.player && p.origin !== o.school && has(w, o.school, 'portal-network') ? 3 : 0);
  return {
    score: weighted.reduce((n, x) => n + x.score * x.weight, 0) + visit + programs,
    visit,
    programs,
    net,
    rows: weighted.map((x) => ({ ...x, points: x.score * x.weight })),
  };
}
export function appearance(p: Omit<Recruit, 'ratings'>, seed: string) {
  return generatePhysical(p, seed, !p.player);
}
export function hometown(state: string, r: () => number) {
  const cities = baseline.cities.filter((c) => c.state === state),
    total = cities.reduce((n, c) => n + c.count, 0);
  let pick = r() * total;
  return cities.find((c) => (pick -= c.count) <= 0)?.city || state;
}
// `quality` places a prospect within his tier (0 = bottom of the band, 1 = top), so a
// high three-star is usually better than a low one.
export function incomingAbility(id: string, tier: number, r: () => number, quality: number) {
  const ranges: Record<number, [number, number, number, number]> = {
    5: [83, 90, 95, 99],
    4: [77, 88, 91, 99],
    3: [63, 79, 80, 97],
    2: [59, 74, 77, 92],
  };
  const a = ranges[tier] || ranges[2],
    place = () => cap(quality * 0.6 + r() * 0.4, 0, 1),
    ability = Math.round(a[0] + place() * (a[1] - a[0])),
    potential = Math.max(ability, Math.round(a[2] + place() * (a[3] - a[2])));
  // A rare scouting miss keeps his published grade. Use his own draw so the rest of
  // the class (and the other players on an opening roster) keep their usual rolls.
  if (tier === 2 || tier === 3) {
    const scout = seeded('underestimated:' + id);
    if (scout() < 0.005) {
      return {
        ability: 78 + Math.floor(scout() * 8),
        potential: 94 + Math.floor(scout() * 6),
      };
    }
  }
  return { ability, potential };
}
const TIER_RATINGS: Record<number, [number, number]> = {
  5: [98, 2],
  4: [90, 7],
  3: [80, 9],
  2: [65, 14],
};
/**
 * Composite prospect rating for a tier and a place within it, to two decimals like the services'
 * composites, so the top of a class is ordered instead of tied at 100.
 */
export function tierRating(tier: number, quality: number) {
  const [base, range] = TIER_RATINGS[tier] || TIER_RATINGS[2];
  return Math.round((base + cap(quality, 0, 1) * range) * 100) / 100;
}
/** A composite rating as shown on boards: two decimals for high-school composites. */
export const formatRating = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
/** Where a composite rating sits within its tier's band. */
export function tierQuality(tier: number, rating: number) {
  const [base, range] = TIER_RATINGS[tier] || TIER_RATINGS[2];
  return cap((rating - base) / range, 0, 1);
}
// Translate service-style prospect ratings into platform evaluation bands.
// Transfers use observed football ability; high-school evaluations describe prospect quality, not readiness.
export function recruitEvaluation(p: Recruit) {
  if (p.player || p.origin) return cap(p.rating);
  return cap(CR.compositeEvaluation(p.rating));
}
export const recruitGrade = (p: Recruit) => grade(recruitEvaluation(p));
export { CLASS_DECAY } from './class-rank';
export function incomingClass(w: World, name?: string) {
  const seen = new Set<string>();
  return [...w.recruits, ...w.transfers].filter((p) => {
    const id = p.player?.id || p.id;
    if (seen.has(id) || (name && p.commitment !== name)) return false;
    seen.add(id);
    return true;
  });
}
export function classStats(w: World, name: string) {
  const ps = incomingClass(w, name),
    // Ranked like a real class ranking: the best signees count most and each one after counts a
    // little less, so a class of a few great players outranks a pile of transfers.
    points = CR.classPoints(ps.map(recruitEvaluation)),
    average = ps.length ? ps.reduce((n, p) => n + recruitEvaluation(p), 0) / ps.length : 0;
  return {
    name,
    count: ps.length,
    points,
    average,
    grade: ps.length ? grade(average) : '—',
    recruits: ps.filter((p) => !p.origin).length,
    transfers: ps.filter((p) => p.origin).length,
    stars: [5, 4, 3, 2].map((n) => ps.filter((p) => p.stars === n).length),
    grades: ['A', 'B', 'C', 'D', 'F'].map(
      (g) => ps.filter((p) => recruitGrade(p).startsWith(g)).length,
    ),
  };
}

// Public summaries use the same fit evaluation as signing, without showing hidden choice points.
export function recruitingSummary(w: World, p: Recruit, name = w.user) {
  const own = p.offers.find((o) => o.school === name),
    offer = own || { school: name, amount: 0, years: 1 },
    fit = fitBreakdown(w, p, offer),
    preferences = fit.rows
      .filter((r) => !['money', 'term'].includes(r.key))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 3)
      .map((r) => ({ key: r.key, label: r.label, grade: grade(r.score) })),
    // rival bids as this school sees them, the same view the NIL standing and bid list use
    seen = rankedOffers(w, p, name),
    ranked = seen.map((r) => r.o),
    index = ranked.findIndex((o) => o.school === name),
    score = own ? fit.score : 0,
    gap = seen[0] && own ? seen[0].score - score : 0,
    // a lead is only as safe as its margin: rivals can still raise bids before the deadline
    margin = index === 0 && seen[1] ? score - seen[1].score : Infinity,
    interest = p.commitment
      ? p.commitment === name
        ? 'Signed here'
        : 'Signed elsewhere'
      : !own
        ? 'You haven’t bid'
        : index === 0
          ? ranked.length === 1
            ? 'Only offer so far · rivals can still bid'
            : margin < 3
              ? 'Narrow lead · can still change'
              : margin < 8
                ? 'Leading · rivals can still pass you'
                : 'Clear lead'
          : gap <= 8
            ? 'In contention'
            : 'Trailing',
    nonPay = fit.rows.filter((r) => !['money', 'term'].includes(r.key)),
    weight = nonPay.reduce((n, r) => n + r.weight, 0),
    schoolFit = weight ? nonPay.reduce((n, r) => n + r.score * r.weight, 0) / weight : 0;
  return {
    preferences,
    interest,
    fitGrade: grade(schoolFit),
    offer: own,
    leaders: p.commitment ? [p.commitment] : ranked.slice(0, 3).map((o) => o.school),
    duration:
      p.preferences.duration === 'security' ? 'Multiyear security' : 'Short-term flexibility',
  };
}
