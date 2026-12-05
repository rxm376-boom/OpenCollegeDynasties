// Read-only helpers the basketball screens share: records, standings, schedules, stat lines,
// brackets and bracketology. Nothing here changes the world.
import type { Settings } from '../management';
import type { World } from '../engine';
import { defaultLook, type Look } from '../portraits';
import type { Bracket, BracketGame, HGame, HPlayer, HSport, HSportState } from './types';
import * as T from './types';
import * as RK from './rankings';
import * as PO from './postseason';
import * as COM from './committee';
import * as SE from './season';
import * as SCH from './schedule';
import { schoolFact } from './data';
import { readableInk } from '../school-colors';
import { SPORT_LABEL } from '../calendar';
import { classLabel as sharedClass } from '../classes';
import { grade } from '../grades';

export function classLabel(p: Pick<HPlayer, 'year' | 'rs' | 'red'>) {
  return sharedClass(p.year, !!p.rs);
}
/** Both sports now show ability on the same numeric scale. */
export const abilityScale = (n: number) => Math.max(0, Math.min(99, n));
/** A basketball rating as the letter grade every screen shows. */
export const abilityGrade = (n: number) => grade(abilityScale(n));
export const perGame = (p: HPlayer, i: number) => (p.st[T.GP] ? p.st[i] / p.st[T.GP] : 0);
export const pct = (made: number, tried: number) =>
  tried ? ((made / tried) * 100).toFixed(1) : '—';
export const fmt1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
export const seasonLabel = (year: number) => `${year}–${String((year + 1) % 100).padStart(2, '0')}`;

export function recordOf(s: HSportState, t: string) {
  return RK.records(s).get(t) || { w: 0, l: 0, cw: 0, cl: 0 };
}
export function conferenceOf(s: HSportState, t: string) {
  return s.conferences.find((c) => c.teams.includes(t));
}
export function standings(s: HSportState, confId: string) {
  const c = s.conferences.find((x) => x.id === confId);
  if (!c) return [];
  const rec = RK.records(s);
  return SE.standingsOf(s, c).map((t) => ({ t, ...rec.get(t)! }));
}
/** A team's level: the average ability of its best eight players. */
export function teamAbility(s: HSportState, t: string) {
  const top = rosterOf(s, t)
    .map((x) => x.ovr)
    .sort((a, b) => b - a)
    .slice(0, 8);
  return top.length ? top.reduce((n, x) => n + x, 0) / top.length : 0;
}
export function teamGames(s: HSportState, t: string) {
  return s.games
    .map((g, i) => ({ g, i }))
    .filter(({ g }) => g.h === t || g.a === t)
    .sort((a, b) => a.g.wk - b.g.wk || a.g.d - b.g.d);
}
export function result(g: HGame, t: string) {
  if (!RK.played(g)) return null;
  const home = g.h === t,
    us = home ? g.hs! : g.as!,
    them = home ? g.as! : g.hs!;
  return {
    won: us > them,
    us,
    them,
    text: `${us > them ? 'W' : 'L'} ${us}–${them}${g.ot ? (g.ot > 1 ? ` (${g.ot}OT)` : ' (OT)') : ''}`,
  };
}
export const opponent = (g: HGame, t: string) => (g.h === t ? g.a : g.h);
export const where = (g: HGame, t: string) => (g.n ? 'vs' : g.h === t ? 'vs' : 'at');
export const KIND_LABEL: Record<HGame['k'], string> = {
  c: 'Conference',
  n: 'Nonconference',
  e: 'Early-season event',
  t: 'Conference tournament',
  x: 'National Tournament',
};
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function schoolMark(name: string) {
  const f = schoolFact(name),
    color = f?.color || '#555555',
    // the initials keep the second color only when it reads on the first
    alt = readableInk(color, f?.alt);
  return { abbr: f?.abbr || name.slice(0, 4).toUpperCase(), color, alt, mascot: f?.mascot || '' };
}

export function rosterOf(s: HSportState, t: string) {
  return s.players.filter((p) => p.school === t).sort((a, b) => b.ovr - a.ovr);
}
export function boxOf(s: HSportState, g: HGame) {
  return g.box ? s.boxes.find((b) => b.id === g.box) : undefined;
}

/** Rounds of a bracket in order, with the play-in round (round 0) first when present. */
export function rounds(b: Bracket) {
  const out: BracketGame[][] = [];
  for (const g of b.games) (out[g.round] ??= []).push(g);
  return out.map((r) => r || []).filter((r) => r.length);
}

/** Bracketology: the field as the committee would pick it today. */
export function projection(
  s: HSportState,
  h?: T.Hoops,
  human: (t: string) => boolean = () => false,
  /** The league's rules: tournament size and automatic bids. */
  rules?: Settings,
) {
  if (s.post.field) return { field: s.post.field, bubble: s.post.bubble!, final: true };
  const calib = SE.calibOf(s),
    res = COM.blend(
      s,
      h,
      human,
      RK.resumes(s, calib.hca, (t) => s.prior?.[t] ?? 0),
    ),
    champions: Record<string, string> = {};
  // until the tournaments are played, each conference's leader holds the automatic bid
  for (const c of s.conferences)
    champions[c.id] = s.post.champions[c.id] || SE.standingsOf(s, c)[0];
  const confOf = new Map(
      s.conferences.flatMap((c) => c.teams.map((t) => [t, c.id] as [string, string])),
    ),
    { field, bubble } = PO.selectField(
      PO.automaticBids(s.conferences, champions, PO.autoBidMembers(rules)),
      res,
      confOf,
      PO.fieldSize(rules),
    );
  return { field, bubble, final: false };
}
/** What a team's conference tournament means for its National Tournament hopes, once the
 * bracket is set: in the field even with a loss, on the bubble, in only by winning the automatic
 * bid, or out of reach. Read from the committee's order with someone else winning the team's
 * tournament. Undefined before the bracket is set, for a team not in it, and once it is decided. */
export type TourneyStakes = 'safe' | 'bubble' | 'must-win' | 'out';
export const STAKES_LABEL: Record<TourneyStakes, string> = {
  safe: 'In the Field Either Way',
  bubble: 'On the Bubble',
  'must-win': 'Must Win for a Bid',
  out: 'No Bid This Year',
};
export function tournamentStakes(
  s: HSportState,
  t: string,
  h?: T.Hoops,
  human: (t: string) => boolean = () => false,
  rules?: Settings,
): TourneyStakes | undefined {
  const c = s.conferences.find((x) => x.teams.includes(t)),
    b = c && s.post.conf[c.id];
  if (!c || !b || b.champion || s.post.field || !(t in b.seeds)) return undefined;
  if (b.games.some((g) => g.w && g.w !== t && (g.a === t || g.b === t))) return undefined;
  const calib = SE.calibOf(s),
    res = COM.blend(
      s,
      h,
      human,
      RK.resumes(s, calib.hca, (x) => s.prior?.[x] ?? 0),
    ),
    champions: Record<string, string> = {};
  for (const x of s.conferences)
    champions[x.id] =
      x.id === c.id
        ? SE.standingsOf(s, x).find((y) => y !== t)!
        : s.post.champions[x.id] || SE.standingsOf(s, x)[0];
  const confOf = new Map(
      s.conferences.flatMap((x) => x.teams.map((y) => [y, x.id] as [string, string])),
    ),
    bids = PO.automaticBids(s.conferences, champions, PO.autoBidMembers(rules)),
    { field, bubble } = PO.selectField(bids, res, confOf, PO.fieldSize(rules));
  if (field.some((f) => f.t === t)) return bubble.lastIn.includes(t) ? 'bubble' : 'safe';
  if (bubble.firstOut.includes(t)) return 'bubble';
  return c.teams.length >= PO.autoBidMembers(rules) ? 'must-win' : 'out';
}
/** A team's next conference tournament game while the bracket is set: its day, its opponent
 * (null while that game waits on another), and where it is played. */
export function nextTourneyGame(s: HSportState, t: string) {
  const c = s.conferences.find((x) => x.teams.includes(t)),
    b = c && s.post.conf[c.id];
  if (!c || !b || b.champion) return undefined;
  const g = b.games.find((x) => !x.w && (x.a === t || x.b === t));
  if (!g) return undefined;
  const days = PO.tournamentDays(c, PO.roundCount(b)),
    rounds = PO.roundCount(b),
    opp = g.a === t ? g.b : g.a,
    campus = c.format.site === 'campus' || (c.format.site === 'rotating' && g.round < rounds - 1),
    home = !campus || !opp ? undefined : b.seeds[t] < b.seeds[opp];
  return {
    wk: SCH.WEEK.confTourney,
    d: days[g.round],
    opp,
    where: home === undefined ? 'vs' : home ? 'home' : 'at',
    label: c.short + ' tournament',
  } as const;
}
export function resumeTable(s: HSportState) {
  const calib = SE.calibOf(s);
  return [...RK.resumes(s, calib.hca, (t) => s.prior?.[t] ?? 0).values()].sort(
    (a, b) => a.net - b.net,
  );
}

/** Where a team stands this postseason, in a phrase. */
export function postseasonStatus(s: HSportState, t: string) {
  const field = s.post.field?.find((f) => f.t === t),
    b = s.post.ncaa;
  if (field && b) {
    if (b.champion === t) return 'National champion';
    const lost = b.games.find((g) => g.w && (g.a === t || g.b === t) && g.w !== t);
    if (lost)
      return `Out in the ${PO.roundNames(s.post.field)[lost.round].toLowerCase()}, No. ${field.seed} seed`;
    return `No. ${field.seed} seed, ${PO.REGION_NAMES[field.region]} region`;
  }
  return '';
}

export const sportTitle = (sport: HSport) => SPORT_LABEL[sport];
export const hoopsOf = (w: World, sport: HSport) => w.hoops?.[sport];

// ---- Portraits ----------------------------------------------------------------------------------
/** A basketball player's look: the shared portrait parts without football gear; nobody wears eye
 * black or a visor on a court. */
export function hoopsLook(id: string): Look {
  const look = { ...defaultLook(id) };
  look.eyeBlack = 0;
  if (look.headwear > 2) look.headwear = 0;
  return look;
}
export { hoopsNumbers } from './numbers';
