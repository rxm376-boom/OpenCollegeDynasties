import { developmentInputs } from './program';
import { schemeEmphasis } from './schemes';
import * as RT from './ratings';
import * as RC from './rating-core';
import type { World, Player } from './engine';
import { roster, schoolOf, seeded, grade } from './engine';
import { depth } from './management';
import { projection } from './draft';
import { divisionOf } from './divisions';
export type DevelopmentRow = {
  id: string;
  name: string;
  position: string;
  before: number;
  after: number;
  potential: number;
  base: number;
  variation: number;
  ageFactor: number;
  /** The year's sport-wide growth scale (developmentPull). */
  pull: number;
  ceilingLimited: boolean;
};
export type DevelopmentReport = {
  year: number;
  school: string;
  coach: string;
  development: number;
  facilities: number;
  rows: DevelopmentRow[];
};
export const departuresProcessed = (w: World) =>
  ['transfers', 'development', 'final', 'review'].includes(w.phase);
export function rosterStatus(w: World, p: Player) {
  const processed = departuresProcessed(w),
    seasons = Math.max(0, 4 - p.played - (processed ? 0 : p.redshirt ? 0 : 1)),
    years = Math.max(0, 5 - p.year - (processed ? 0 : 1)),
    leaving = !processed && (years === 0 || seasons === 0),
    nflRisk = !processed && !leaving && (projection(w, p)?.declare ?? 0) >= 0.4,
    portal = w.transfers.find((t) => t.player?.id === p.id),
    signedAway = !!portal?.commitment && portal.commitment !== p.school;
  return {
    leaving,
    nflRisk,
    expiring: p.end <= w.year + 1,
    portal: !!portal && portal.status === 'open',
    signedAway,
    remaining: Math.min(years, seasons),
    label: leaving
      ? 'Eligibility ends'
      : nflRisk
        ? 'Possible NFL departure'
        : portal?.status === 'open'
          ? 'In transfer market'
          : p.end <= w.year + 1
            ? 'Contract expires'
            : 'Returning',
  };
}
export function rosterPlan(w: World, name = w.user) {
  const ps = roster(w, name),
    ids = new Set(ps.map((p) => p.id)),
    incoming =
      w.phase === 'review'
        ? []
        : [...w.recruits, ...w.transfers].filter(
            (p) => p.commitment === name && !ids.has(p.player?.id || p.id),
          ),
    seen = new Set<string>(),
    signed = incoming.filter((p) => {
      const id = p.player?.id || p.id;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  return depth(w, name).map((d) => {
    const players = d.players,
      leaving = players.filter((p) => rosterStatus(w, p).leaving || rosterStatus(w, p).signedAway),
      returning = players.filter((p) => !leaving.includes(p)),
      commits = signed.filter((p) => p.position === d.position),
      projected = returning.length + commits.length;
    return {
      ...d,
      leaving,
      returning,
      incoming: commits,
      projected,
      shortage: Math.max(0, d.target - projected),
      expiring: returning.filter((p) => rosterStatus(w, p).expiring),
      nflRisk: returning.filter((p) => rosterStatus(w, p).nflRisk),
      portal: returning.filter((p) => rosterStatus(w, p).portal),
    };
  });
}
/** By development time the player has already advanced to his next class. */
export const developmentAgeFactor = (year: number) => (year <= 3 ? 1 : 0.5);

export function developmentOutlook(w: World, p: Player) {
  const headroom = Math.max(0, p.potential - p.ability),
    age = developmentAgeFactor(p.year),
    inputs = developmentInputs(w, p),
    base = inputs.base,
    scale = age * outlookPull(w, p),
    min = Math.max(0, Math.min(headroom, Math.round(base * scale))),
    max = Math.max(0, Math.min(headroom, Math.round((base + 3) * scale)));
  const leaving =
    rosterStatus(w, p).leaving ||
    (['final', 'review'].includes(w.phase) && (p.year + 1 >= 5 || p.played + 1 >= 4));
  return {
    min: leaving ? 0 : min,
    max: leaving ? 0 : max,
    age,
    ceiling: grade(p.potential),
    headroom,
    leaving,
    dev: inputs.dev,
    coach: inputs.coach,
  };
}
/**
 * Average player ability in each division when development runs in a new world's first year
 * (seniors gone, freshmen not yet enrolled); development pulls each division back toward its own.
 */
export const ABILITY_ANCHOR = 77;
export const FCS_ABILITY_ANCHOR = 71;
/**
 * Growth scale for the year in one division: as its average drifts above the starting level
 * (school trees and facilities lift development everywhere; FCS also takes in FBS leftovers and
 * transfers), every player there grows a little less, and a little more when it falls below, so
 * neither division inflates across a long dynasty.
 */
export function developmentPull(w: World, division: 'FBS' | 'FCS' = 'FBS') {
  return developmentPulls(w)[division];
}
export function developmentPulls(w: World) {
  const n = { FBS: 0, FCS: 0 },
    sum = { FBS: 0, FCS: 0 };
  for (const p of w.players)
    if (p.school) {
      const d = divisionOf(w, p.school);
      n[d]++;
      sum[d] += p.ability;
    }
  const pull = (d: 'FBS' | 'FCS', anchor: number, slope: number, floor: number) =>
    n[d] ? Math.max(floor, Math.min(1.05, 1 - (sum[d] / n[d] - anchor) * slope)) : 1;
  // FCS takes in FBS-level leftovers and FBS transfers every year, so its brake is firmer and
  // growth stops altogether about four points above the starting level.
  return {
    FBS: pull('FBS', ABILITY_ANCHOR, 0.12, 0.55),
    FCS: pull('FCS', FCS_ABILITY_ANCHOR, 0.25, 0),
  };
}
/** The pull that applies to this player's school. */
export const pullFor = (w: World, pulls: { FBS: number; FCS: number }, p: Player) =>
  pulls[p.school ? divisionOf(w, p.school) : 'FBS'];
// Outlooks are read for whole rosters on screen, so the page reuses one pull per roster list.
const outlookPulls = new WeakMap<Player[], { FBS: number; FCS: number }>();
function outlookPull(w: World, p: Player) {
  let pulls = outlookPulls.get(w.players);
  if (pulls === undefined) outlookPulls.set(w.players, (pulls = developmentPulls(w)));
  return pullFor(w, pulls, p);
}
// Preserve the engine's random draw order and growth formula; capture its actual inputs.
export function develop(w: World) {
  const r = seeded(w.seed + ':growth:' + w.year),
    pulls = developmentPulls(w),
    own: DevelopmentRow[] = [];
  for (const p of w.players) {
    const pull = pullFor(w, pulls, p),
      base = developmentInputs(w, p).base,
      variation = r() * 3,
      ageFactor = developmentAgeFactor(p.year),
      before = p.ability,
      raw = Math.round((base + variation) * ageFactor * pull),
      // The report uses whole OVR points. Grow the underlying blend to that same target
      // so rounding individual attributes cannot add an extra point at a half-point boundary.
      target = Math.min(p.potential, before + raw);
    if (target > before) growRatings(w, p, target - RT.overallOf(p.position, p.ratings));
    p.growth = p.ability - before;
    if (p.school === w.user)
      own.push({
        id: p.id,
        name: p.name,
        position: p.position,
        before,
        after: p.ability,
        potential: p.potential,
        base,
        variation,
        ageFactor,
        pull,
        ceilingLimited: p.growth < raw,
      });
  }
  const s = schoolOf(w);
  w.developmentReport = {
    year: w.year,
    school: w.user,
    coach: s.coach.name,
    development: s.attributes.development,
    facilities: s.attributes.facilities,
    rows: own,
  };
}
/**
 * A year's growth, in his ratings: players improve most in what their scheme asks of them (or
 * in a training focus), with some individual variation, and his overall rises by `growth`.
 */
export function growRatings(w: World, p: Player, growth: number) {
  const r = seeded(w.seed + ':growth-ratings:' + w.year + ':' + p.id),
    weights = RT.weightsOf(p.position),
    focus = p.focus !== undefined && weights[p.focus] > 0 ? p.focus : undefined,
    spd = RT.R.SPD,
    ratings = p.ratings.slice(),
    faster = Math.min(
      99 - ratings[spd],
      Math.round(r() * 2 * RT.SPEED_GROWTH) + (focus === spd ? RT.SPEED_GROWTH : 0),
    );
  ratings[spd] += faster;
  RT.setRatings(
    p,
    RC.growRatings(
      ratings,
      weights,
      schemeEmphasis(w, p.school, p.position),
      growth - weights[spd] * faster,
      r,
      focus,
      1,
      99,
      [spd],
    ),
  );
}
export function validateAlignment(conferences: World['conferences'], names: string[]) {
  if (!Array.isArray(conferences) || !conferences.length || conferences.length > names.length)
    throw Error('Choose a valid conference alignment.');
  const members = conferences.flatMap((c) => c.teams),
    ids = new Set<string>(),
    labels = new Set<string>();
  if (
    members.length !== names.length ||
    new Set(members).size !== names.length ||
    members.some((n) => !names.includes(n))
  )
    throw Error('Every school must belong to exactly one conference.');
  for (const c of conferences) {
    if (c.id === '__unassigned' && c.teams.length)
      throw Error('Assign every school before starting or applying the alignment.');
    if (
      !c.id ||
      ids.has(c.id) ||
      !c.name.trim() ||
      c.name.length > 60 ||
      labels.has(c.name.trim().toLowerCase()) ||
      !['power', 'non-power', 'fcs'].includes(c.tier)
    )
      throw Error('Conferences need unique names and valid classifications.');
    ids.add(c.id);
    labels.add(c.name.trim().toLowerCase());
    if (c.groups?.length) {
      const seen = new Set<string>(),
        gids = new Set<string>(),
        gnames = new Set<string>();
      if (c.groups.length < 2 || c.groups.length > 8) throw Error(c.name + ': use 2–8 divisions.');
      for (const g of c.groups) {
        if (
          !g.id ||
          gids.has(g.id) ||
          !g.name.trim() ||
          gnames.has(g.name.trim().toLowerCase()) ||
          !g.teams.length
        )
          throw Error(c.name + ': each division needs a unique name and at least one school.');
        gids.add(g.id);
        gnames.add(g.name.trim().toLowerCase());
        for (const n of g.teams) {
          if (!c.teams.includes(n) || seen.has(n))
            throw Error(c.name + ': assign each member to one division.');
          seen.add(n);
        }
      }
      if (seen.size !== c.teams.length)
        throw Error(c.name + ': assign every member to a division.');
    }
  }
}
