// FCS football: the 128 real FCS schools play in their own conferences below the Power and
// non-Power tiers. A school's division comes from its conference, so a school that accepts an
// FBS conference's invitation is an FBS program from its first season there, postseason included.
// FBS programs carry the House-settlement 105-player roster; FCS programs keep 63
// scholarships, smaller budgets and FCS-level recruits.
import type { World, Conference } from './engine';
import { conferenceOf } from './engine';

export type Division = 'FBS' | 'FCS';
export const FCS_TIER = 'fcs';
/** The FBS roster limit under the House settlement (2025): 105 players, no scholarship cap. */
export const FBS_ROSTER_LIMIT = 105;
export const FCS_ROSTER_LIMIT = 63;
/**
 * FCS budgets next to FBS ones: collective and head coach pay as shares of the FBS formula,
 * donations as a share, and a smaller fixed operations base (staff, travel, game operations).
 * EADA puts FCS football spending at $2-10M a year against $20-100M+ in the FBS.
 */
export const FCS_MONEY = { nil: 0.18, coach: 0.1, donations: 0.3, operations: 2500000 };
/**
 * Share of an FCS program's upperclassmen who started at FBS schools. Recruiting services rate
 * few FCS signees, and FBS transfers fill much of an FCS depth chart, more at the stronger
 * programs. Tuned so FBS-FCS games land near real results: FCS wins about 9% overall, mostly
 * against the weakest FBS teams.
 */
export const fcsTransferShare = (rating: number) =>
  Math.min(0.9, Math.max(0, 0.35 + ((rating - 40) / 30) * 0.4));
/** The NCAA's one-time fee for a school moving up from the FCS (in place since 2023). */
export const FBS_RECLASSIFICATION_FEE = 5000000;
/** The program grade an FBS conference expects of its members (C-): FCS programs below it aren't
 * invited up, and conferences look to remove members that fall under it. */
export const FBS_STANDARD = 60;
/** FCS ticket prices the CPU chooses from; FCS seats sell for a fraction of FBS prices. */
export const FCS_TICKETS = [15, 20, 25, 30, 40, 50];
/** The FCS ticket fans think fair, from the program's appeal. */
export const fcsFairTicket = (appeal: number) => Math.round(12 + appeal * 0.25);

export const isFcsTier = (tier?: string) => tier === FCS_TIER;
export const isFcsConference = (c?: Pick<Conference, 'tier'> | null) => isFcsTier(c?.tier);

// Season games and rankings ask a school's division many times a week, so each season's
// conference snapshot gets one lookup table.
const levels = new WeakMap<Conference[], Map<string, Division>>();
function seasonLevels(w: World) {
  const list = w.season?.conferences || w.conferences;
  let map = levels.get(list);
  if (!map) {
    map = new Map();
    for (const c of list) for (const t of c.teams) map.set(t, isFcsTier(c.tier) ? 'FCS' : 'FBS');
    levels.set(list, map);
  }
  return map;
}
/** The school's division this season (the schedule's snapshot), or now when it isn't scheduled. */
export function divisionOf(w: World, name: string): Division {
  return seasonLevels(w).get(name) ?? (isFcsConference(conferenceOf(w, name)) ? 'FCS' : 'FBS');
}
export const isFcs = (w: World, name: string) => divisionOf(w, name) === 'FCS';
/** The school's division right now, from its current conference (it changes on promotion). */
export const isFcsNow = (w: World, name: string) => isFcsConference(conferenceOf(w, name));
/** The schools a fan base measures itself against: power conferences, the rest of FBS, or FCS. */
export const peerGroup = (w: World, name: string) =>
  isFcsNow(w, name) ? 'fcs' : conferenceOf(w, name)?.tier === 'power' ? 'power' : 'fbs';
/** Whether this universe has FCS football at all. */
export const hasFcs = (w: World) => !!w.fcs;

export const rosterLimitOf = (w: World, name: string) =>
  isFcsNow(w, name)
    ? Math.round((w.rosterLimit * FCS_ROSTER_LIMIT) / FBS_ROSTER_LIMIT)
    : w.rosterLimit;

/** Position counts for a roster of `limit` players, scaled from the 85-player mix. */
const BASE_MIX = [4, 6, 12, 5, 15, 13, 9, 10, 7, 2, 2];
const mixes = new Map<number, number[]>();
export function mixFor(limit: number) {
  let mix = mixes.get(limit);
  if (mix) return mix;
  const raw = BASE_MIX.map((n) => (n * limit) / 85);
  mix = raw.map((n) => Math.max(1, Math.floor(n)));
  // Hand out the remaining places by the largest remainders.
  const order = raw.map((n, i) => ({ i, r: n - Math.floor(n) })).sort((a, b) => b.r - a.r);
  for (let k = 0; mix.reduce((a, b) => a + b, 0) < limit; k++) mix[order[k % order.length].i]++;
  mixes.set(limit, mix);
  return mix;
}

export const conferencesOf = (w: World, division: Division) =>
  w.conferences.filter((c) => isFcsConference(c) === (division === 'FCS'));
export const schoolsOf = (w: World, division: Division) =>
  w.schools.filter((s) => divisionOf(w, s.name) === division).map((s) => s.name);

/** The football stage's name for the person playing: an FCS school or office in the postseason
 * plays the FCS playoffs, not bowl season. */
export function phaseTitle(w: World, labels: Record<World['phase'], string>) {
  if (w.phase !== 'playoff') return labels[w.phase];
  const office = w.commissioner && w.conferences.find((c) => c.id === w.commissioner!.conference);
  const fcs = office ? isFcsConference(office) : isFcs(w, w.user);
  return fcs ? 'FCS Playoffs' : labels[w.phase];
}
