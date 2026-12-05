import type { World, Player } from './engine';
import { seeded } from './engine';
import { seasonStats, stat, type Vector } from './statistics';
import * as DM from './det-math';

/**
 * The NFL draft runs when departures are processed. Graduating players and underclassmen
 * three years out of high school form the pool. Underclassmen declare by their projected
 * draft position, and a large NIL contract keeps some mid-round prospects in school.
 */
export type DraftPick = {
  n: number;
  id: string;
  name: string;
  position: string;
  school: string;
  early: boolean;
  ability: number;
};
export type Draft = { year: number; picks: DraftPick[] };
export const ROUNDS = 7;
export const PER_ROUND = 32;
const PICKS = ROUNDS * PER_ROUND;
const KEEP = 6;
const POSITION_VALUE: Record<string, number> = {
  QB: 2.5,
  OL: 1,
  DL: 1.5,
  CB: 1,
  WR: 0.5,
  LB: 0,
  S: -0.5,
  RB: -1,
  TE: -1,
  K: -10,
  P: -12,
};
function production(position: string, v: Vector | undefined) {
  if (!v) return 0;
  const s = (k: Parameters<typeof stat>[1]) => stat(v, k);
  switch (position) {
    case 'QB':
      return s('passYards') + 20 * s('passTD') - 45 * s('passINT') + s('rushYards');
    case 'RB':
      return s('rushYards') + s('recYards') + 60 * (s('rushTD') + s('recTD'));
    case 'WR':
    case 'TE':
      return s('recYards') + 60 * s('recTD');
    case 'DL':
      return s('tackles') + 6 * s('sacks');
    case 'LB':
      return s('tackles') + 5 * s('sacks') + 8 * s('interceptions');
    case 'CB':
    case 'S':
      return 0.5 * s('tackles') + 10 * s('interceptions') + 10 * s('defTD');
    default:
      return 0;
  }
}
export const graduating = (p: Player) => p.year + 1 >= 5 || p.played + (p.redshirt ? 0 : 1) >= 4;
export const draftEligible = (p: Player) => graduating(p) || p.year + 1 >= 3;
type Projection = { value: number; pick: number; declare: number };
const projections = new WeakMap<World, { key: string; map: Map<string, Projection> }>();
/** Projected draft order for every eligible player this year. */
export function draftBoard(w: World) {
  const key = w.year + ':' + w.phase + ':' + w.players.length;
  const cached = projections.get(w);
  if (cached?.key === key) return cached.map;
  const pool = w.players.filter(draftEligible),
    lines = new Map(seasonStats(w).map((l) => [l[0] + '|' + l[3], l[4]])),
    raw = new Map(
      pool.map((p) => [p.id, production(p.position, lines.get(p.id + '|' + p.school))]),
    ),
    percentile = new Map<string, number>();
  for (const pos of Object.keys(POSITION_VALUE)) {
    const group = pool
      .filter((p) => p.position === pos && raw.get(p.id)! > 0)
      .sort((a, b) => raw.get(a.id)! - raw.get(b.id)!);
    group.forEach((p, i) => percentile.set(p.id, group.length > 1 ? i / (group.length - 1) : 0.5));
  }
  const scored = pool
    .map((p) => {
      const r = seeded(w.seed + ':draft-grade:' + w.year + ':' + p.id),
        value =
          p.ability +
          // Scouts pay for youth: underclassmen carry an upside premium.
          (graduating(p)
            ? Math.max(0, p.potential - p.ability) * 0.12
            : 1.5 + Math.max(0, p.potential - p.ability) * 0.3) +
          POSITION_VALUE[p.position] +
          ((percentile.get(p.id) ?? 0.35) - 0.5) * 4 +
          (r() - 0.5) * 4;
      return { p, value };
    })
    .sort((a, b) => b.value - a.value || DM.byText(a.p.id, b.p.id));
  const map = new Map<string, Projection>();
  scored.forEach(({ p, value }, i) => {
    const pick = i + 1,
      base =
        graduating(p) || p.year + 1 < 3
          ? 0
          : pick <= 32
            ? 0.95
            : pick <= 64
              ? 0.9
              : pick <= 128
                ? 0.7
                : pick <= PICKS
                  ? 0.45
                  : pick <= PICKS + 96
                    ? 0.15
                    : 0.005,
      // Collectives keep players: a seven-figure deal holds back most non-first-rounders.
      retention = pick > 32 ? (p.salary >= 1000000 ? 0.6 : p.salary >= 500000 ? 0.85 : 1) : 1;
    map.set(p.id, { value, pick, declare: base * retention });
  });
  projections.set(w, { key, map });
  return map;
}
export function projection(w: World, p: Player) {
  return draftBoard(w).get(p.id) || null;
}
/** Underclassmen who enter the draft this year. */
export function declarations(w: World) {
  const result = new Set<string>();
  for (const [id, x] of draftBoard(w))
    if (x.declare > 0 && seeded(w.seed + ':declare:' + w.year + ':' + id)() < x.declare)
      result.add(id);
  return result;
}
/** Runs the draft among departing players. Their order follows the projected value. */
export function holdDraft(w: World, leaving: Player[], early: Set<string>) {
  const table = draftBoard(w),
    picks = leaving
      .filter((p) => table.has(p.id))
      .sort((a, b) => table.get(b.id)!.value - table.get(a.id)!.value || DM.byText(a.id, b.id))
      .slice(0, PICKS)
      .map((p, i) => ({
        n: i + 1,
        id: p.id,
        name: p.name,
        position: p.position,
        school: p.school,
        early: early.has(p.id),
        ability: Math.round(p.ability),
      }));
  w.drafts = [{ year: w.year, picks }, ...(w.drafts || []).filter((d) => d.year !== w.year)].slice(
    0,
    KEEP,
  );
  pipelines.delete(w);
  return picks;
}
export const round = (n: number) => Math.ceil(n / PER_ROUND);
export const pickLabel = (n: number) =>
  'Round ' + round(n) + ', pick ' + (((n - 1) % PER_ROUND) + 1);
const pipelines = new WeakMap<World, { key: string; map: Map<string, number> }>();
/** NFL pipeline on a 0–100 scale from picks in the last three drafts, or null before any. */
export function pipeline(w: World, school: string) {
  const drafts = (w.drafts || []).slice(0, 3);
  if (!drafts.length) return null;
  const key = drafts.map((d) => d.year).join(',');
  let cached = pipelines.get(w);
  if (cached?.key !== key) {
    const counts = new Map<string, number>();
    for (const d of drafts)
      for (const p of d.picks) counts.set(p.school, (counts.get(p.school) || 0) + 1);
    // Scale three drafts to a three-year window when fewer have been held.
    const scale = 3 / drafts.length,
      map = new Map<string, number>();
    for (const s of w.schools)
      map.set(
        s.name,
        Math.round(30 + 70 * Math.min(1, Math.sqrt(((counts.get(s.name) || 0) * scale) / 36))),
      );
    cached = { key, map };
    pipelines.set(w, cached);
  }
  return cached.map.get(school) ?? null;
}
/** Development as recruits see it: staff and facilities, plus the NFL pipeline once drafts exist. */
export function developmentAppeal(w: World, school: string, development: number) {
  const nfl = pipeline(w, school);
  return nfl === null ? development : development * 0.75 + nfl * 0.25;
}
export function draftSummary(w: World, year = w.drafts?.[0]?.year) {
  const d = w.drafts?.find((d) => d.year === year);
  if (!d) return null;
  const bySchool = new Map<string, number>();
  for (const p of d.picks) bySchool.set(p.school, (bySchool.get(p.school) || 0) + 1);
  return {
    year: d.year,
    picks: d.picks,
    own: d.picks.filter((p) => p.school === w.user),
    first: d.picks.filter((p) => p.n <= PER_ROUND),
    early: d.picks.filter((p) => p.early).length,
    schools: [...bySchool.entries()]
      .map(([school, count]) => ({ school, count }))
      .sort((a, b) => b.count - a.count || DM.byText(a.school, b.school)),
  };
}
export function schoolPicks(w: World, school: string) {
  return (w.drafts || []).map((d) => ({
    year: d.year,
    picks: d.picks.filter((p) => p.school === school),
  }));
}
