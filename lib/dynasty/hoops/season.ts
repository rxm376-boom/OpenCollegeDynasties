// A basketball season on the athletic calendar: creation of a sport's world, the dated events
// of its year (games every week from November, early signing, conference tournaments, Selection
// Sunday, the National Tournament, the portal, spring signing, development) and the rollover.
import { generateBasketballFinishes } from './player-styles';
import type { Settings } from '../management';
import * as LR from '../league-rules';
import { careerStep } from '../careers';
import type {
  HAward,
  HBox,
  HCoach,
  HConference,
  HGame,
  HPlayer,
  HProgram,
  HSeasonRecord,
  HSport,
  HSportState,
  HStyle,
  Hoops,
  Pos,
} from './types';
import * as T from './types';
import { active, origin, currentUniverse, type SnapshotGame } from '../universe';
import { applyHoopsPatch } from './player-patch';
import { realHoops } from '../replay';
import {
  facts,
  conferenceGames,
  moneyOf,
  POWER,
  schoolFact,
  prestigeTarget,
  resultsScore,
  startRating,
  startingQuality,
  startingPrestige,
} from './data';
import * as FOL from './follow';
import {
  gauss,
  makePlayer,
  teamLevel,
  develop,
  developsNow,
  hoopsPull,
  overall,
  POS_WEIGHTS,
} from './players';
import {
  playGame,
  teamRating,
  leagueNorms,
  type GameResult,
  type SportCalib,
  type Side,
} from './sim';
import * as COM from './committee';
import type { ScheduleInvitation } from '../scheduling-invitations';
import { buildSchedule, seasonWeek, WEEK, roundWeek, roundDay, seriesKey } from './schedule';
import * as RK from './rankings';
import * as PO from './postseason';
import * as RC from './recruiting';
import { hoopsName } from './names';
import * as REC from './records';
import * as STF from './staff';
import * as PRO from './program';
import * as TREE from './tree';
import * as DM from '../det-math';
import * as CR from '../class-rank';
import * as PHY from '../physique';
import { SKILL_KEYS, skillOf, type Skill } from './skills';
import { gameRotation, minutesFor, rotation } from './players';

/** How far apart new rosters are generated: a school whose real team rating is a standard
 * deviation (`ratingSd` points) above average gets players this many rating points better. The
 * game's matchups (sim.ts) turn that talent gap back into about the same margin. */
export const LEVEL_SD = 2.1;
/** National Tournament game-day swing per team (points). 5 keeps real seed-line upsets (1 v 16
 * about 99%, 5 v 12 about 67%) without turning a stacked roster's title run into a coin flip. */
export const TOURNEY_SHOCK: Record<HSport, number> = { mbb: 5 };
/**
 * A basketball program's NIL budget on day one: deeper the bigger its basketball business, with a
 * high-major premium. High-majors land around $7-10M and the biggest programs $12M+, mid-majors
 * $2-5M and low-majors about $2M.
 */
export function startingNil(revenue: number, power: boolean) {
  const nil = 1_200_000 * Math.sqrt(revenue / 1e6) + (power ? 3_000_000 : 0);
  return Math.round(nil / 1000) * 1000;
}
export function pointsPerLevel(sport: HSport) {
  return facts(sport).calib.ratingSd / LEVEL_SD;
}
/** The league's real rates (Sports Reference) with this season's average players: what the
 * possession model plays every game to. */
export function calibOf(s: HSportState): SportCalib {
  return { ...facts(s.sport).calib, norms: s.norms };
}

// ---- The year's events ------------------------------------------------------------------------
export type EventKey =
  | 'summer'
  | 'evaluation'
  | 'showcase'
  | 'preseason'
  | 'games'
  | 'early'
  | 'winter'
  | 'conftourney'
  | 'selection'
  | 'ncaa'
  | 'awards'
  | 'retention'
  | 'departures'
  | 'portal'
  | 'spring'
  | 'carousel'
  | 'hire'
  | 'development'
  | 'rollover';
export type HEvent = { key: EventKey; wk: number; deadline?: boolean; title: string };
const cache: Partial<Record<HSport, HEvent[]>> = {};
export function events(sport: HSport): HEvent[] {
  if (cache[sport]) return cache[sport]!;
  const out: HEvent[] = [
    { key: 'summer', wk: 1, title: 'Recruiting cycle opens' },
    { key: 'evaluation', wk: 3, deadline: true, title: 'Summer evaluation events' },
    { key: 'showcase', wk: 13, deadline: true, title: 'Showcase and official visits' },
    { key: 'preseason', wk: 16, title: 'Preseason poll' },
  ];
  for (let wk = WEEK.open; wk <= WEEK.confEnd; wk++) {
    out.push({ key: 'games', wk, title: 'Games' });
    if (wk === 19) out.push({ key: 'early', wk, deadline: true, title: 'Early signing day' });
    if (wk === 24) out.push({ key: 'winter', wk, deadline: true, title: 'Winter official visits' });
  }
  // the brackets are set when the regular season ends: the calendar stops once before they tip off
  out.push(
    { key: 'conftourney', wk: WEEK.confTourney, deadline: true, title: 'Conference tournaments' },
    { key: 'selection', wk: WEEK.confTourney, title: 'Selection Day' },
  );
  const weeks = [...new Set([0, 1, 2, 3, 4, 5, 6].map((r) => roundWeek(r)))];
  // the bracket is out: the calendar stops once before the tournament tips off
  weeks.forEach((wk, i) =>
    out.push({
      key: 'ncaa',
      wk,
      title: 'National Tournament',
      ...(i === 0 ? { deadline: true } : {}),
    }),
  );
  const last = weeks[weeks.length - 1];
  out.push(
    { key: 'awards', wk: last, title: 'Awards' },
    {
      key: 'retention',
      wk: 41,
      deadline: true,
      title: 'Retention and draft decisions',
    },
    { key: 'departures', wk: 41, title: 'Departures and the transfer portal' },
    { key: 'portal', wk: 42, deadline: true, title: 'Transfer portal decisions' },
    { key: 'spring', wk: 43, deadline: true, title: 'Spring signing day' },
    { key: 'carousel', wk: 44, title: 'Coaching carousel' },
    { key: 'hire', wk: 45, title: 'Coaching hires' },
    { key: 'development', wk: 49, title: 'Offseason development' },
    { key: 'rollover', wk: 51, title: 'New season' },
  );
  return (cache[sport] = out);
}
export const currentEvent = (s: HSportState) => events(s.sport)[s.step];
/** Whether the current event waits for the players: fixed deadlines, plus coaching hires when a
 * player's job is open. */
export function isDeadline(s: HSportState, human: (t: string) => boolean) {
  const ev = currentEvent(s);
  if (ev.deadline) return true;
  return ev.key === 'hire' && Object.keys(s.candidates || {}).some(human);
}

// ---- Context ----------------------------------------------------------------------------------
export type Ctx = {
  s: HSportState;
  h: Hoops;
  seed: string;
  /** Programs the players run (their decisions wait for deadlines). */
  human: (t: string) => boolean;
  /** CPU also handles the humans' offers (dynasty delegation setting). */
  delegate: boolean;
  /** The school's basketball money goes through its football budget (football on, plays it). */
  budget: (t: string) => boolean;
  /** The schools' rivalries, the same in every sport: hottest first, and a test for one pair. */
  rivals?: () => [string, string][];
  invitations?: ScheduleInvitation[];
  postedGuarantees?: (
    school: string,
    year: number,
  ) => { postedPaid: number; postedReceived: number };
  settleBooking?: (year: number, game: HGame) => void;
  rival?: (a: string, b: string) => boolean;
  /** The league's rules: tournament size, automatic bids and transfers (league-rules.ts). */
  settings?: Settings;
  /** A school's strength and nutrition facility level, 0–3 (physique.ts). */
  facility?: (t: string) => number;
};

/** Each team's expected margin per game against the league's average team, from its players'
 * matchups (sim.ts). */
export function strengthOf(s: HSportState, rosters: Map<string, HPlayer[]>) {
  const out = new Map<string, number>(),
    calib = calibOf(s);
  for (const [t, list] of rosters)
    out.set(t, list.length ? teamRating(calib, sideOf(s, t, rosters)) : 0);
  return out;
}
/** The league's average player in each event this season, from every rotation (sim.ts). */
function normsFor(programs: Record<string, HProgram>, rosters: Map<string, HPlayer[]>) {
  return leagueNorms(
    [...rosters]
      .filter(([, list]) => list.length)
      .map(([t, list]) => ({
        school: t,
        players: list,
        order: programs[t].rotation,
        minuteTargets: programs[t].minuteTargets,
        style: programs[t].style,
        game: programs[t].coach.game,
      })),
  );
}
function refreshNorms(s: HSportState, rosters: Map<string, HPlayer[]>) {
  s.norms = normsFor(s.programs, rosters);
  s.skills = skillNorms(s.programs, rosters);
}
/** The league's average rotation player in each skill, by minutes, over every school with five
 *  to play (`HSportState.skills`). */
function skillNorms(programs: HSportState['programs'], rosters: Map<string, HPlayer[]>) {
  const sum = Object.fromEntries(SKILL_KEYS.map((k) => [k, 0])) as Record<Skill, number>;
  let total = 0;
  for (const [school, list] of rosters) {
    const players = list.filter((p) => !p.red);
    if (players.length < 5) continue;
    for (const { p, min } of gameRotation(
      players,
      programs[school]?.rotation,
      programs[school]?.minuteTargets,
    )) {
      total += min;
      for (const k of SKILL_KEYS) sum[k] += skillOf(p.r, k) * min;
    }
  }
  return Object.fromEntries(
    SKILL_KEYS.map((k) => [k, Math.round((sum[k] / (total || 1)) * 100) / 100]),
  ) as Record<Skill, number>;
}

// ---- Creation ---------------------------------------------------------------------------------
const STYLE: Record<HCoach['style'], HStyle> = {
  balanced: { pace: 70, three: 1, defense: 'man' },
  tempo: { pace: 74, three: 1.12, defense: 'man' },
  grind: { pace: 65, three: 0.94, defense: 'man' },
  press: { pace: 72.5, three: 1.02, defense: 'press' },
};
/**
 * A coaching skill on 35–99 with a soft top: above 85 each point counts for less, so the best
 * coaches spread across the 90s and only the rare one reaches 99.
 */
const skill = (x: number) =>
  Math.max(35, Math.round(x <= 85 ? x : 85 + 14 * (1 - DM.exp(-(x - 85) / 14))));
export function makeCoach(
  sport: HSport,
  r: () => number,
  quality: number,
  year: number,
  pay: number,
): HCoach {
  const rating = Math.max(42, skill(48 + quality * 0.45 + gauss(r) * 6)),
    styles: HCoach['style'][] = ['balanced', 'balanced', 'tempo', 'grind', 'press'];
  return {
    name: hoopsName(r),
    rating,
    dev: skill(rating + gauss(r) * 6),
    rec: skill(rating + gauss(r) * 6),
    game: skill(rating + gauss(r) * 6),
    salary: Math.round(pay / 1000) * 1000,
    end: year + 2 + Math.floor(r() * 4),
    since: year - Math.floor(r() * r() * 14),
    wins: 0,
    losses: 0,
    tourney: 0,
    style: styles[Math.floor(r() * styles.length)],
    age: 36 + Math.floor(r() * 30),
  };
}
/**
 * Generate this school's opening lineup from its stable origin, then apply offline universe edits.
 */
export function baseRoster(
  sport: HSport,
  school: string,
  level = 83.3 + startRating(sport, school) / pointsPerLevel(sport),
): HPlayer[] {
  const players = makeRoster(
    sport,
    school,
    level,
    RC.rngFor('base-roster:' + sport + ':' + origin(school)),
    `${sport}-${origin(school).replace(/\W+/g, '').toLowerCase()}`,
  );
  const changes = currentUniverse()?.rosterEdits?.[origin(school)]?.[sport];
  if (!changes) return players;
  const numbered = players.map((p, slot) =>
    changes[slot]?.number === undefined ? p : { ...p, number: changes[slot].number },
  );
  return players.map((p, slot) =>
    changes[slot] ? applyHoopsPatch(p, changes[slot], numbered) : p,
  );
}
const SLOTS: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];
function shiftOpeningRatings(p: HPlayer, points: number) {
  const before = p.ovr;
  p.r = p.r.map((x) => Math.max(25, Math.min(99, x + points)));
  p.ovr = overall(p.pos, p.r);
  p.pot = Math.min(99, Math.max(p.ovr, p.pot + p.ovr - before));
}

/** A roster whose rotation lands on `level` (minutes-weighted overall). */
export function makeRoster(
  sport: HSport,
  school: string,
  level: number,
  r: () => number,
  idBase: string,
): HPlayer[] {
  const f = facts(sport),
    size = 13 + Math.floor(r() * 3),
    out: HPlayer[] = [];
  for (let i = 0; i < size; i++) {
    const pos = i < 10 ? SLOTS[i % 5] : SLOTS[Math.floor(r() * 5)],
      year = Math.floor(r() * 4),
      // The rotation adjustment and the 99 cap compress the raw class spread.
      bonus = (year - 1.5) * 4.7;
    out.push(
      makePlayer({
        id: `${idBase}-${i}`,
        school,
        sport,
        pos,
        year,
        level: level + bonus + gauss(r) * 6,
        heights: f.roster.heights,
        origin: { states: f.roster.states, intl: f.roster.intl, countries: f.roster.countries },
        home: schoolFact(school)?.state,
        r,
      }),
    );
  }
  // An occasional upperclassman carries the team. Price his minutes into the same
  // rotation target as every other school, including when he plays for a mid-major.
  const starRoll = RC.rngFor('opening-standout:' + idBase);
  let standout: HPlayer | undefined;
  if (starRoll() < 0.04) {
    standout = out.filter((p) => p.year >= 2).sort((a, b) => b.ovr - a.ovr)[0];
  }
  if (standout) {
    const target = 91 + Math.floor(starRoll() * 5);
    shiftOpeningRatings(standout, Math.max(0, target - standout.ovr));
  }
  const rotationMinutes = minutesFor(rotation(out).slice(0, 10));
  const fixedMinutes = rotationMinutes.find(({ p }) => p === standout)?.min ?? 0;
  const total = rotationMinutes.reduce((sum, { p, min }) => sum + p.ovr * min, 0);
  const diff = Math.round((level * 200 - total) / (200 - fixedMinutes));
  for (const p of out) if (p !== standout) shiftOpeningRatings(p, diff);
  for (const p of out) {
    if (p.year >= 1 && r() < 0.06) p.rs = true;
    // Opening rotation calibration above sets the final skill tier for these two preferences.
    Object.assign(p.styles!, generateBasketballFinishes(p.id, p.r));
  }
  return out;
}

export function conferencesFor(sport: HSport): HConference[] {
  return facts(sport).conferences.map((c) => ({
    id: c.id,
    name: c.name,
    short: c.short,
    teams: [...c.teams],
    games: conferenceGames(sport, c.id, c.teams.length),
    format: {
      size: c.id === '2' || c.id === '7' ? 15 : Math.min(16, c.teams.length),
      byes: PO.defaultByes(c.id === '2' || c.id === '7' ? 15 : Math.min(16, c.teams.length)),
      // most one-bid leagues play early rounds on the better seed's floor
      site: POWER.has(c.id) ? 'neutral' : c.teams.length > 10 ? 'rotating' : 'campus',
    },
    power: POWER.has(c.id),
  }));
}

export function createSport(
  sport: HSport,
  seed: string,
  year: number,
  week: number,
  /** The world's rivalries among these schools, hottest first. */
  rivals?: (schools: Set<string>) => [string, string][],
): HSportState {
  const r = RC.rngFor(seed + ':hoops:' + sport),
    f = facts(sport),
    conferences = conferencesFor(sport),
    programs: Record<string, HProgram> = {},
    players: HPlayer[] = [];
  for (const c of conferences)
    for (const t of c.teams) {
      const tradition = f.teams[t]?.[3] ?? 0,
        quality = startingQuality(sport, t),
        prestige = startingPrestige(sport, t),
        money = moneyOf(sport, t, c.teams),
        coach = makeCoach(sport, r, quality, year, money.coach);
      programs[t] = {
        coach,
        style: {
          ...STYLE[coach.style],
          ...(r() < 0.12 && coach.style !== 'press' ? { defense: 'zone' as const } : {}),
        },
        prestige,
        tradition,
        fans: Math.round(
          Math.max(10, Math.min(99, 25 + tradition * 0.45 + quality * 0.3 + gauss(r) * 6)),
        ),
        nil: startingNil(money.revenue, !!c.power),
        past: [],
      };
      players.push(...baseRoster(sport, t));
    }
  // Players arrive with NIL deals that use the program's planned share of its budget.
  const bySchool = new Map<string, HPlayer[]>();
  for (const p of players)
    (bySchool.get(p.school) ?? bySchool.set(p.school, []).get(p.school)!).push(p);
  for (const [t, list] of bySchool) {
    const prog = programs[t],
      weight = (p: HPlayer) => DM.pow(Math.max(0, p.ovr - 62), 2),
      total = list.reduce((n, p) => n + weight(p), 0) || 1;
    for (const p of list) {
      p.sal = Math.round((prog.nil * PRO.NIL_USE * weight(p)) / total / 1000) * 1000;
      p.end = year + Math.max(0, 3 - p.year);
    }
    PRO.baseOf(
      sport,
      prog,
      t,
      conferences.find((c) => c.teams.includes(t)),
    );
  }
  const s: HSportState = {
    sport,
    year,
    step: 0,
    conferences,
    programs,
    players,
    norms: normsFor(programs, bySchool),
    skills: skillNorms(programs, bySchool),
    recruits: [],
    transfers: [],
    games: [],
    boxes: [],
    polls: [],
    committee: [],
    post: { conf: {}, champions: {} },
    history: [],
    boards: {},
  };
  const rosters = RC.rosterOf(s);
  const str = strengthOf(s, rosters);
  s.prior = Object.fromEntries([...str].map(([t, v]) => [t, Math.round(v * 10) / 10]));
  s.games = buildSchedule({
    sport,
    conferences,
    strength: (t) => str.get(t) || 0,
    r,
    rivals: rivals?.(new Set(Object.keys(programs))),
  });
  s.recruits = RC.makeClass(sport, year, CLASS_SIZE);
  const list = events(sport);
  while (s.step < list.length - 1 && list[s.step].wk < week) s.step++;
  return s;
}
export const CLASS_SIZE = 1500;

// ---- Running events ---------------------------------------------------------------------------
export function runEvent(ctx: Ctx) {
  const { s } = ctx,
    ev = currentEvent(s);
  switch (ev.key) {
    case 'summer':
      summer(ctx);
      break;
    case 'evaluation':
      PRO.evaluation(ctx);
      break;
    case 'showcase':
      PRO.showcase(ctx);
      // the visits move where each prospect stands, the same as the winter visits
      refreshStanding(ctx);
      break;
    case 'preseason':
      preseason(ctx);
      break;
    case 'games':
      playWeek(ctx, ev.wk);
      break;
    case 'early':
      signing(ctx, 'early', ev.wk);
      break;
    case 'winter':
      PRO.showcase(ctx);
      refreshStanding(ctx);
      break;
    case 'conftourney':
      conferenceTournaments(ctx);
      break;
    case 'selection':
      selection(ctx);
      break;
    case 'ncaa':
      tournamentWeek(ctx);
      break;
    case 'awards':
      awards(ctx);
      // The season goes into the books with its champion, not a week later at departures.
      s.history.push(seasonRecord(s));
      REC.seasonRecords(s);
      PRO.seasonEnd(ctx, ev.wk);
      PRO.testWaters(ctx, ev.wk);
      PRO.riskReport(ctx, teamViews(s, RC.rosterOf(s), ctx.h));
      break;
    case 'retention':
      for (const t of Object.keys(s.programs))
        if (ctx.human(t) && ctx.delegate) PRO.autoRetain(s, t);
      break;
    case 'departures':
      departures(ctx);
      break;
    case 'portal':
      signing(ctx, 'portal', ev.wk);
      break;
    case 'spring':
      signing(ctx, 'spring', ev.wk);
      break;
    case 'carousel':
      PRO.carousel(ctx, ev.wk);
      break;
    case 'hire':
      for (const t of Object.keys(s.candidates || {})) PRO.autoHire(s, t);
      delete s.candidates;
      break;
    case 'development':
      development(ctx);
      PRO.cpuTopUp(ctx);
      break;
    case 'rollover':
      rollover(ctx);
      return;
  }
  s.step++;
}

export function teamViews(s: HSportState, rosters: Map<string, HPlayer[]>, h?: Hoops) {
  const str = strengthOf(s, rosters),
    order = [...str.entries()].sort((a, b) => b[1] - a[1]),
    pct = new Map(order.map(([t], i) => [t, 1 - i / order.length])),
    out = new Map<string, RC.TeamView>();
  for (const [t, list] of rosters) {
    const level = teamLevel(list, s.programs[t].rotation, s.programs[t].minuteTargets),
      depth = new Map<Pos, number[]>();
    for (const p of list.filter(RC.returningIn(s)))
      (depth.get(p.pos) ?? depth.set(p.pos, []).get(p.pos)!).push(p.ovr);
    out.set(t, {
      level,
      pct: pct.get(t) || 0,
      prestige: s.programs[t].prestige,
      dev: s.programs[t].coach.dev + STF.devBonus(s.programs[t]),
      depth,
      regions: new Set(s.events?.[t] || []),
      appeal: PRO.appeal(h, s, t),
      trust: PRO.trustPenalty(s.programs[t], s.year) * TREE.trustFactor(h, t),
      rec: s.programs[t].coach.rec + STF.recBonus(s.programs[t]),
      ...(h?.schools.some((x) => x.name === t && x.tree)
        ? {
            tree: {
              hs: TREE.recruitFit(h, t),
              tr: TREE.transferFit(h, t),
              region: TREE.regionFit(h, t),
              offer: TREE.offerFactor(h, t),
            },
            homeRegion: PRO.homeRegion(t),
          }
        : {}),
    });
  }
  return out;
}

function summer(ctx: Ctx) {
  const { s } = ctx;
  // the cycle opens: last cycle's class, already on the rosters, gives way to the new one
  if (!s.recruits.some((x) => !x.enrolled)) {
    s.recruits = RC.makeClass(s.sport, s.year, CLASS_SIZE);
    s.transfers = s.transfers.filter((x) => !x.enrolled);
  }
  offers(ctx, s.recruits, 'summer');
}
export function offers(ctx: Ctx, pool: T.HRecruit[], tag: string) {
  const { s } = ctx,
    rosters = RC.rosterOf(s);
  RC.cpuOffers(
    s,
    pool,
    ctx.seed,
    tag,
    teamViews(s, rosters, ctx.h),
    rosters,
    (t) => !ctx.human(t) || ctx.delegate,
  );
}

function preseason(ctx: Ctx) {
  const { s } = ctx,
    rosters = RC.rosterOf(s);
  // CPU coaches redshirt a freshman who won't crack this year's rotation (top ten) but projects
  // to be a regular later (his ceiling reaches the starters' level): a year saved is worth most
  // to the players who will matter.
  for (const [t, list] of rosters) {
    if (ctx.human(t) && !ctx.delegate) continue;
    const sorted = [...list].sort((a, b) => b.ovr - a.ovr),
      starters = sorted.slice(0, 5),
      bar = starters.length ? starters.reduce((n, p) => n + p.ovr, 0) / starters.length : 0;
    for (const p of sorted.slice(10)) if (p.year === 0 && !p.rs && p.pot >= bar) p.red = true;
  }
  refreshNorms(s, rosters);
  const str = strengthOf(s, rosters);
  s.prior = Object.fromEntries([...str].map(([t, v]) => [t, Math.round(v * 10) / 10]));
  if (!s.games.length)
    s.games = buildSchedule({
      sport: s.sport,
      conferences: s.conferences,
      strength: (t) => str.get(t) || 0,
      r: RC.rngFor(ctx.seed + ':sched:' + s.sport + ':' + s.year),
      year: s.year,
      requests: s.requests,
      invitations: ctx.invitations,
      rivals: ctx.rivals?.(),
    });
  s.polls = [
    RK.poll(
      s,
      'Preseason',
      16,
      (t) => str.get(t) || 0,
      calibOf(s).hca,
      RC.rngFor(ctx.seed + ':poll:' + s.sport + ':' + s.year + ':pre'),
    ),
  ];
}

function sideOf(s: HSportState, t: string, rosters: Map<string, HPlayer[]>): Side {
  const p = s.programs[t];
  return {
    school: t,
    players: rosters.get(t) || [],
    order: p.rotation,
    minuteTargets: p.minuteTargets,
    style: p.style,
    game: p.coach.game,
  };
}
/**
 * Plays one game in the list and records stats and (for kept games) the box. A game a person
 * played live brings its own result (`live`, from hoops/live.ts); every other game is simmed.
 */
export function playOne(
  ctx: Ctx,
  index: number,
  rosters: Map<string, HPlayer[]>,
  calib: SportCalib,
  live?: GameResult,
) {
  const real = realHoops.get(ctx.s)?.get(index);
  if (real && !live) return playReal(ctx, index, real);
  const { s } = ctx,
    g = s.games[index],
    res =
      live ??
      playGame(
        calib,
        sideOf(s, g.h, rosters),
        sideOf(s, g.a, rosters),
        !!g.n,
        RC.rngFor(`${ctx.seed}:${s.sport}:${s.year}:g${index}:${g.h}:${g.a}`),
        g.k === 'x' ? TOURNEY_SHOCK[s.sport] : 0,
      );
  g.hs = res.hs;
  g.as = res.as;
  attend(ctx, g);
  if (res.ot) g.ot = res.ot;
  const byId = new Map<string, HPlayer>();
  for (const p of [...(rosters.get(g.h) || []), ...(rosters.get(g.a) || [])]) byId.set(p.id, p);
  for (const line of [...res.home, ...res.away]) {
    const p = byId.get(line.id);
    if (p) for (let i = 0; i < T.LINE_LENGTH; i++) p.st[i] += line.s[i];
  }
  credit(ctx, g);
  if (ctx.human(g.h) || ctx.human(g.a) || g.k === 'x') {
    const box: HBox = {
      id: `b${s.year}-${index}`,
      game: index,
      home: res.home,
      away: res.away,
      team: res.team,
      flow: res.flow,
      periods: res.periods,
      recap: recap(g, res.home, res.away),
    };
    g.box = box.id;
    s.boxes.push(box);
  }
}
/** A home game's crowd. */
function attend(ctx: Ctx, g: HGame) {
  const big = !!ctx.rival?.(g.h, g.a) || g.k === 't' || g.k === 'x';
  const receipt = PRO.basketballGameGate(ctx.h, ctx.s, g.h, g.a, !!g.n, big);
  g.gate = receipt.gate;
  g.att = receipt.attendance;
  if (receipt.turnedAway) g.ta = receipt.turnedAway;
}
/** A finished game in the coaches' records and the rivalry series. */
function credit(ctx: Ctx, g: HGame) {
  const { s } = ctx;
  if (g.scheduleInviteId) ctx.settleBooking?.(s.year, g);
  const coachH = s.programs[g.h].coach,
    coachA = s.programs[g.a].coach;
  const [cw, cl] = g.hs! > g.as! ? [coachH, coachA] : [coachA, coachH];
  cw.wins++;
  cl.losses++;
  cw.sw = (cw.sw ?? 0) + 1;
  cl.sl = (cl.sl ?? 0) + 1;
  if (ctx.rival?.(g.h, g.a)) {
    const key = seriesKey(g.h, g.a),
      rec = ((s.series ??= {})[key] ??= { w: [0, 0], s: [0, 0], l: [0, 0, 0], m: [] }),
      won = g.hs! > g.as!,
      side: 0 | 1 = key.startsWith((won ? g.h : g.a) + '|') ? 0 : 1;
    rec.w[side]++;
    rec.s = rec.s[0] === side && rec.s[1] ? [side, rec.s[1] + 1] : [side, 1];
    if (rec.s[1] > rec.l[1]) rec.l = [side, rec.s[1], s.year];
    rec.m.unshift([s.year, side, Math.max(g.hs!, g.as!), Math.min(g.hs!, g.as!), g.k]);
    rec.m.length = Math.min(rec.m.length, 5);
  }
}
/** A mid-season drop-in's game already played in real life: its real score (see drop-in.ts). */
function playReal(ctx: Ctx, index: number, real: SnapshotGame) {
  const { s } = ctx,
    g = s.games[index],
    flip = active(real.h) !== g.h;
  g.hs = flip ? real.as : real.hs;
  g.as = flip ? real.hs : real.as;
  attend(ctx, g);
  credit(ctx, g);
}
function recap(g: HGame, home: T.HBoxLine[], away: T.HBoxLine[]) {
  const hw = g.hs! > g.as!,
    [win, lose] = hw ? [g.h, g.a] : [g.a, g.h],
    [ws, ls] = hw ? [g.hs!, g.as!] : [g.as!, g.hs!],
    lines = hw ? home : away,
    star = [...lines].sort((a, b) => b.s[T.PTS] - a.s[T.PTS])[0],
    ot = g.ot ? (g.ot > 1 ? ` in ${g.ot} overtimes` : ' in overtime') : '';
  const margin = ws - ls,
    verb = margin >= 25 ? 'routed' : margin <= 3 ? 'edged' : 'beat';
  let text = `${win} ${verb} ${lose} ${ws}-${ls}${ot}.`;
  if (star)
    text += ` ${star.name} had ${star.s[T.PTS]} points${star.s[T.ORB] + star.s[T.DRB] >= 10 ? ` and ${star.s[T.ORB] + star.s[T.DRB]} rebounds` : star.s[T.AST] >= 8 ? ` and ${star.s[T.AST]} assists` : ''}.`;
  return text;
}

/**
 * Plays a week's regular-season games that pass `early` without finishing the week: a sim that
 * stops partway through a week. The week's rankings and news wait for the rest of its games.
 */
export function playEarly(ctx: Ctx, wk: number, early: (g: Pick<HGame, 'wk' | 'd'>) => boolean) {
  const { s } = ctx,
    rosters = RC.rosterOf(s),
    calib = calibOf(s),
    ev = currentEvent(s);
  // a tournament week's rounds before the day, round by round as their games are set
  if (ev.key === 'conftourney' || ev.key === 'ncaa') {
    for (const slot of bracketSlots(s, ev)) if (early(slot)) playSlot(ctx, slot, rosters, calib);
    return;
  }
  s.games.forEach((g, i) => {
    if (g.wk === wk && !RK.played(g) && (g.k === 'c' || g.k === 'n' || g.k === 'e') && early(g))
      playOne(ctx, i, rosters, calib);
  });
}
function playWeek(ctx: Ctx, wk: number) {
  const { s } = ctx,
    rosters = RC.rosterOf(s),
    calib = calibOf(s);
  s.games.forEach((g, i) => {
    if (g.wk === wk && !RK.played(g) && (g.k === 'c' || g.k === 'n' || g.k === 'e'))
      playOne(ctx, i, rosters, calib);
  });
  weekly(ctx, rosters, `Week ${seasonWeek(wk)}`, wk);
  if (wk === WEEK.confEnd) seedConferenceTournaments(s);
}
/** The conference tournament brackets from the final standings, set the night the regular
 * season ends so every team sees its seed, path and schedule before tip-off. */
function seedConferenceTournaments(s: HSportState) {
  for (const c of s.conferences)
    s.post.conf[c.id] = PO.singleElim(
      `ct-${c.id}`,
      PO.conferenceField(c, standingsOf(s, c)),
      false,
      c.format.byes,
    );
}
function weekly(
  ctx: Ctx,
  rosters: Map<string, HPlayer[]>,
  label: string,
  wk: number,
  champion?: string,
) {
  const { s } = ctx,
    calib = calibOf(s),
    prior = (t: string) => s.prior?.[t] ?? 0,
    net = RK.netRatings(s, calib.hca, prior);
  s.net = Object.fromEntries(RK.rankOf(net));
  s.polls.push(
    RK.poll(
      s,
      label,
      wk,
      (t) => net.get(t) || 0,
      calib.hca,
      RC.rngFor(`${ctx.seed}:poll:${s.sport}:${s.year}:${wk}:${s.polls.length}`),
      champion,
    ),
  );
  // the committee meets weekly from the start of conference play (Selection Day has its own)
  if (wk >= WEEK.confStart && wk <= WEEK.confEnd) publishCommittee(ctx, wk, label);
  refreshStanding(ctx, rosters);
}
/** Interest shares for every prospect a player's program has on its board or has offered. */
export function refreshStanding(ctx: Ctx, rosters = RC.rosterOf(ctx.s)) {
  const { s } = ctx,
    humans = Object.keys(s.programs).filter(ctx.human);
  if (!humans.length) return;
  const watched = new Set(humans.flatMap((t) => s.boards?.[t] ?? [])),
    pool = [...s.recruits, ...s.transfers].filter(
      (p) =>
        p.status === 'open' &&
        (watched.has(p.id) || p.offers.some((o) => humans.includes(o.school))),
    );
  if (!pool.length) return;
  const views = teamViews(s, rosters, ctx.h);
  for (const p of pool) RC.standing(s, p, views, ctx.human);
}

// ---- Conference tournaments ---------------------------------------------------------------------
const draw = (text: string) => [...text].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 9973, 7);
/** A conference's tiebreak steps as numbers per team (higher ranks first), so any number of
 * tied teams sorts the same way: conference record, then head-to-head among the teams tied on it
 * (a mini-standings), then the NET ranking. */
function tiebreakSteps(s: HSportState, c: HConference) {
  const rec = RK.records(s),
    net = s.net || {},
    pct = (t: string) => rec.get(t)!.cw / Math.max(1, rec.get(t)!.cw + rec.get(t)!.cl),
    group = (t: string) => rec.get(t)!.cw + ':' + rec.get(t)!.cl,
    h2h = new Map<string, number>(c.teams.map((t) => [t, 0]));
  for (const g of s.games) {
    if (g.k !== 'c' || !RK.played(g) || !h2h.has(g.h) || !h2h.has(g.a)) continue;
    if (group(g.h) !== group(g.a)) continue;
    const w = g.hs! > g.as! ? g.h : g.a;
    h2h.set(w, h2h.get(w)! + 1);
    h2h.set(w === g.h ? g.a : g.h, h2h.get(w === g.h ? g.a : g.h)! - 1);
  }
  return [
    { rule: 'Conference record', key: pct },
    { rule: 'Conference wins', key: (t: string) => rec.get(t)!.cw },
    { rule: 'Head-to-head', key: (t: string) => h2h.get(t)! },
    { rule: 'NET ranking', key: (t: string) => -(net[t] ?? 999) },
    { rule: 'Draw', key: (t: string) => draw(s.year + ':' + c.id + ':' + t) },
  ];
}
export function standingsOf(s: HSportState, c: HConference) {
  const steps = tiebreakSteps(s, c),
    rec = RK.records(s),
    played = (t: string) => {
      const r = rec.get(t);
      return !!r && r.w + r.l > 0;
    };
  return [...c.teams].sort((a, b) => {
    // teams that haven't played a game have nothing to break: they read in name order
    if (!played(a) && !played(b)) return DM.byText(a, b);
    for (const x of steps) {
      const d = x.key(b) - x.key(a);
      if (d) return d;
    }
    return DM.byText(a, b);
  });
}
/** When the top of a conference is tied on conference record: the teams tied with the leader
 * and the tiebreaker that put the leader first. Null when the leader is alone on top. */
export function leaderTiebreak(s: HSportState, c: HConference) {
  const order = standingsOf(s, c),
    rec = RK.records(s),
    top = order[0],
    r = top && rec.get(top);
  if (!r || r.cw + r.cl === 0) return null;
  const tied = order.filter((t) => rec.get(t)!.cw === r.cw && rec.get(t)!.cl === r.cl).slice(1);
  if (!tied.length) return null;
  const steps = tiebreakSteps(s, c);
  for (let i = 2; i < steps.length; i++)
    if (tied.every((t) => steps.slice(2, i + 1).some((x) => x.key(top) > x.key(t))))
      return { leader: top, tied, rule: steps[i].rule };
  return { leader: top, tied, rule: 'Draw' };
}
/** A tournament game ready to play: its bracket, the week and day, and the floor. */
export type BracketSlot = {
  b: T.Bracket;
  g: T.BracketGame;
  wk: number;
  d: number;
  k: 't' | 'x';
  ev: string;
  /** The school hosting on its own floor; none for a neutral site. */
  host?: string;
};
/**
 * The current tournament week's games, round by round, as each becomes ready: a round's games
 * are listed once the round before has played (a caller playing as it goes sees them all).
 */
export function* bracketSlots(s: HSportState, ev: HEvent): Generator<BracketSlot> {
  if (ev.key === 'conftourney')
    for (const c of s.conferences) {
      const b = s.post.conf[c.id];
      if (!b) continue;
      const rounds = PO.roundCount(b),
        days = PO.tournamentDays(c, rounds);
      for (let k = 0; k < rounds; k++)
        for (const g of b.games.filter((x) => x.round === k && PO.ready(x))) {
          const campus =
              c.format.site === 'campus' || (c.format.site === 'rotating' && k < rounds - 1),
            host = campus ? (b.seeds[g.a!] < b.seeds[g.b!] ? g.a! : g.b!) : undefined;
          yield {
            b,
            g,
            wk: WEEK.confTourney,
            d: days[k],
            k: 't',
            ev: c.short + ' tournament',
            ...(host ? { host } : {}),
          };
        }
    }
  if (ev.key === 'ncaa' && s.post.ncaa) {
    const b = s.post.ncaa;
    for (let round = 0; round <= 6; round++) {
      if (roundWeek(round) !== ev.wk) continue;
      for (const g of b.games.filter((x) => x.round === round && PO.ready(x)))
        yield {
          b,
          g,
          wk: ev.wk,
          d: roundDay(round),
          k: 'x',
          ev: PO.roundNames(s.post.field)[round],
        };
    }
  }
}
/** Who is home in a tournament game: the host on its own floor, else the top line (`a`). */
export function slotSides(slot: BracketSlot) {
  const { g, host } = slot,
    home = host === g.b ? g.b! : g.a!;
  return { home, away: home === g.a ? g.b! : g.a!, neutral: !host };
}
/** Plays a tournament game (`live` brings a person's result, home side as slotSides says) and
 * moves the winner on. */
export function playSlot(
  ctx: Ctx,
  slot: BracketSlot,
  rosters: Map<string, HPlayer[]>,
  calib: SportCalib,
  live?: GameResult,
) {
  const { s } = ctx,
    { b, g, wk, d, k, ev } = slot,
    { home, away, neutral } = slotSides(slot);
  s.games.push({ wk, d, h: home, a: away, ...(neutral ? { n: true } : {}), k, ev });
  const index = s.games.length - 1;
  playOne(ctx, index, rosters, calib, live);
  const x = s.games[index];
  g.g = index;
  g.sa = home === g.a ? x.hs : x.as;
  g.sb = home === g.a ? x.as : x.hs;
  PO.advance(b, g, x.hs! > x.as! ? home : away);
}
function conferenceTournaments(ctx: Ctx) {
  const { s } = ctx,
    rosters = RC.rosterOf(s),
    calib = calibOf(s);
  for (const slot of bracketSlots(s, currentEvent(s))) playSlot(ctx, slot, rosters, calib);
  for (const c of s.conferences) s.post.champions[c.id] = s.post.conf[c.id].champion!;
  weekly(ctx, rosters, 'Conference tournaments', WEEK.confTourney);
}

/** The committee's top 25 for a week, from that week's ballots. */
function publishCommittee(ctx: Ctx, wk: number, label: string) {
  const { s } = ctx,
    res = RK.resumes(s, calibOf(s).hca, (t) => s.prior?.[t] ?? 0);
  s.committee = [
    ...s.committee.filter((p) => p.wk !== wk),
    COM.committeePoll(s, ctx.h, ctx.human, res, wk, label),
  ];
}
function selection(ctx: Ctx) {
  const { s } = ctx,
    calib = calibOf(s);
  publishCommittee(ctx, COM.SELECTION_WEEK, 'Selection Day');
  const res = COM.blend(
      s,
      ctx.h,
      ctx.human,
      RK.resumes(s, calib.hca, (t) => s.prior?.[t] ?? 0),
      COM.SELECTION_WEEK,
    ),
    confOf = new Map(
      s.conferences.flatMap((c) => c.teams.map((t) => [t, c.id] as [string, string])),
    ),
    { field, bubble } = PO.selectField(
      PO.automaticBids(s.conferences, s.post.champions, PO.autoBidMembers(ctx.settings)),
      res,
      confOf,
      PO.fieldSize(ctx.settings),
    );
  s.post.field = field;
  s.post.bubble = bubble;
  s.post.ncaa = PO.ncaaBracket(field);
}
function tournamentWeek(ctx: Ctx) {
  const { s } = ctx,
    rosters = RC.rosterOf(s),
    calib = calibOf(s);
  for (const slot of bracketSlots(s, currentEvent(s))) playSlot(ctx, slot, rosters, calib);
}

// ---- Awards and the season record ---------------------------------------------------------------
const per = (p: HPlayer, i: number) => p.st[i] / Math.max(1, p.st[T.GP]);
function playerScore(p: HPlayer, winPct: number) {
  if (p.st[T.GP] < 15) return -1;
  const reb = per(p, T.ORB) + per(p, T.DRB);
  return (
    per(p, T.PTS) +
    reb * 0.7 +
    per(p, T.AST) * 0.9 +
    (per(p, T.STL) + per(p, T.BLK)) * 1.2 -
    per(p, T.TOV) * 0.6 +
    winPct * 9 +
    p.ovr * 0.08
  );
}
function line(p: HPlayer) {
  const f = (i: number) => (Math.round(per(p, i) * 10) / 10).toFixed(1);
  return `${f(T.PTS)} points, ${(Math.round((per(p, T.ORB) + per(p, T.DRB)) * 10) / 10).toFixed(1)} rebounds, ${f(T.AST)} assists`;
}
function awards(ctx: Ctx) {
  const { s } = ctx,
    rec = RK.records(s),
    pct = (t: string) => {
      const x = rec.get(t)!;
      return x.w / Math.max(1, x.w + x.l);
    },
    scored = s.players
      .map((p) => ({ p, v: playerScore(p, pct(p.school)) }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v),
    out: HAward[] = [],
    award = (id: string, name: string, p: HPlayer, detail: string) =>
      out.push({ id, name, winner: p.name, school: p.school, detail, pid: p.id });
  if (scored[0]) award('poy', 'Player of the Year', scored[0].p, line(scored[0].p));
  const defense = [...s.players]
    .filter((p) => p.st[T.GP] >= 15)
    .sort(
      (a, b) =>
        per(b, T.STL) * 1.3 +
        per(b, T.BLK) * 1.4 +
        per(b, T.DRB) * 0.3 +
        skillOf(b.r, 'contest') * 0.02 +
        skillOf(b.r, 'rimD') * 0.02 -
        (per(a, T.STL) * 1.3 +
          per(a, T.BLK) * 1.4 +
          per(a, T.DRB) * 0.3 +
          skillOf(a.r, 'contest') * 0.02 +
          skillOf(a.r, 'rimD') * 0.02),
    )[0];
  if (defense)
    award(
      'dpoy',
      'Defensive Player of the Year',
      defense,
      `${per(defense, T.STL).toFixed(1)} steals, ${per(defense, T.BLK).toFixed(1)} blocks`,
    );
  const fresh = scored.find((x) => x.p.year === 0 && !x.p.transfer);
  if (fresh) award('foy', 'Freshman of the Year', fresh.p, line(fresh.p));
  // Coach of the Year: the biggest climb over preseason expectations, with a winning record
  const net = RK.netRatings(s, calibOf(s).hca, (t) => s.prior?.[t] ?? 0),
    coachPick = [...net.entries()]
      .filter(([t]) => pct(t) >= 0.6)
      .sort(
        (a, b) =>
          b[1] -
          (s.prior?.[b[0]] ?? 0) +
          pct(b[0]) * 6 -
          (a[1] - (s.prior?.[a[0]] ?? 0) + pct(a[0]) * 6),
      )[0];
  if (coachPick) {
    const t = coachPick[0],
      x = rec.get(t)!;
    out.push({
      id: 'coy',
      name: 'Coach of the Year',
      winner: s.programs[t].coach.name,
      school: t,
      detail: `${x.w}-${x.l}`,
    });
  }
  // Most outstanding player of the National Semifinals: the champion's best scorer in the last two games
  const champ = s.post.ncaa?.champion;
  if (champ) {
    const finals = s.post
      .ncaa!.games.filter((g) => g.round >= 5 && g.g !== undefined)
      .map((g) => s.games[g.g!]);
    const pts = new Map<string, number>();
    for (const g of finals) {
      const box = s.boxes.find((b) => b.id === g.box);
      if (!box) continue;
      for (const l of g.h === champ ? box.home : box.away)
        pts.set(l.id, (pts.get(l.id) || 0) + l.s[T.PTS] + (l.s[T.ORB] + l.s[T.DRB]) * 0.5);
    }
    const best = [...pts.entries()].sort((a, b) => b[1] - a[1])[0],
      p = best && s.players.find((x) => x.id === best[0]);
    if (p) award('mop', 'Most Outstanding Player', p, 'National Tournament');
  }
  // Best player at each position, by the same season score
  const POS_NAME: Record<string, string> = {
    PG: 'Best point guard',
    SG: 'Best shooting guard',
    SF: 'Best small forward',
    PF: 'Best power forward',
    C: 'Best center',
  };
  for (const pos of T.POSITIONS) {
    const best = scored.find((x) => x.p.pos === pos);
    if (best) award('pos-' + pos, POS_NAME[pos], best.p, line(best.p));
  }
  s.freshmen = scored
    .filter((x) => x.p.year === 0 && !x.p.transfer)
    .slice(0, 5)
    .map((x) => ({ name: x.p.name, school: x.p.school, pid: x.p.id }));
  // Conference honors: player and coach of the year, first and second teams
  s.confAwards = {};
  for (const c of s.conferences) {
    const members = new Set(c.teams),
      mine = scored.filter((x) => members.has(x.p.school)),
      top = mine[0],
      order = standingsOf(s, c),
      coachOf = [...c.teams].sort(
        (a, b) =>
          (net.get(b) ?? 0) -
          (s.prior?.[b] ?? 0) +
          (order.length - order.indexOf(b)) * 0.4 -
          ((net.get(a) ?? 0) - (s.prior?.[a] ?? 0) + (order.length - order.indexOf(a)) * 0.4),
      )[0];
    s.confAwards[c.id] = {
      ...(top
        ? {
            poy: {
              id: 'cpoy',
              name: 'Player of the Year',
              winner: top.p.name,
              school: top.p.school,
              detail: line(top.p),
              pid: top.p.id,
            },
          }
        : {}),
      ...(coachOf
        ? {
            coy: {
              id: 'ccoy',
              name: 'Coach of the Year',
              winner: s.programs[coachOf].coach.name,
              school: coachOf,
              detail: `${rec.get(coachOf)!.w}-${rec.get(coachOf)!.l}`,
            },
          }
        : {}),
      teams: mine.slice(0, 10).map((x, i) => ({
        team: i < 5 ? 1 : 2,
        name: x.p.name,
        school: x.p.school,
        pid: x.p.id,
      })),
    };
  }
  s.awards = out;
  // National awards put a program in front of every recruit: the player of the year most of all.
  for (const a of out) {
    const prog = s.programs[a.school];
    if (prog) prog.prestige = Math.min(99, prog.prestige + (a.id === 'poy' ? 3 : 1));
  }
  s.allAmerica = scored.slice(0, 15).map((x, i) => ({
    team: Math.floor(i / 5) + 1,
    name: x.p.name,
    school: x.p.school,
    pid: x.p.id,
  }));
  for (const t of Object.keys(s.programs)) {
    const fieldTeam = s.post.field?.find((f) => f.t === t);
    if (fieldTeam) {
      const c = s.programs[t].coach;
      c.tourney++;
      c.st = (c.st ?? 0) + 1;
    }
  }
  const rosters = RC.rosterOf(s);
  weekly(ctx, rosters, 'Final poll', currentEvent(s).wk, s.post.ncaa?.champion);
}

/** The season's record as it would close today, for standings that run while it is played. */
export const seasonSoFar = (s: HSportState): HSeasonRecord => seasonRecord(s);
function seasonRecord(s: HSportState): HSeasonRecord {
  const rec = RK.records(s),
    b = s.post.ncaa,
    final = b?.games.find((g) => g.round === 6),
    semis = b?.games.filter((g) => g.round === 5) || [],
    ncaaWins = new Map<string, number>(),
    seedOf = new Map((s.post.field || []).map((f) => [f.t, f.seed])),
    confChamps: HSeasonRecord['confChamps'] = {};
  for (const g of b?.games || [])
    if (g.w && g.round >= 1) ncaaWins.set(g.w, (ncaaWins.get(g.w) || 0) + 1);
  for (const c of s.conferences) {
    const order = standingsOf(s, c),
      top = rec.get(order[0])!;
    confChamps[c.id] = {
      regular: order.filter((t) => rec.get(t)!.cw === top.cw && rec.get(t)!.cl === top.cl),
      tourney: s.post.champions[c.id] || '',
      bids: c.teams.filter((t) => seedOf.has(t)).length,
    };
  }
  const lines: HSeasonRecord['lines'] = {};
  for (const [t, x] of rec)
    lines[t] = [x.w, x.l, x.cw, x.cl, seedOf.get(t) || 0, ncaaWins.get(t) || 0, s.net?.[t] || 0];
  const poll = s.polls[s.polls.length - 1];
  return {
    year: s.year,
    champion: b?.champion || '',
    runnerUp: final ? (final.w === final.a ? final.b! : final.a!) : '',
    finalFour: semis.flatMap((g) => [g.a!, g.b!]).filter(Boolean),
    firstFour: (b?.games || [])
      .filter((g) => g.round === 0 && g.w)
      .map((g) => (g.w === g.a ? g.b! : g.a!))
      .filter(Boolean),
    poll: poll ? poll.teams.map((e) => e.t) : [],
    awards: s.awards || [],
    allAmerica: s.allAmerica || [],
    confChamps,
    lines,
  };
}

// ---- Offseason ----------------------------------------------------------------------------------
/** Pro prospects can leave early for the NBA; a retention pitch can bring a borderline prospect
 * back (see draftChance). */
function draftDeclare(ctx: Ctx, p: HPlayer, r: () => number) {
  const boost = TREE.retainBoost(ctx.h, p.school);
  return r() < PRO.draftChance(ctx.s, p) * PRO.retainFactor(ctx.s.sport, p, boost)[1];
}
function departures(ctx: Ctx) {
  const { s } = ctx,
    r = RC.rngFor(`${ctx.seed}:hdepart:${s.sport}:${s.year}`),
    rosters = RC.rosterOf(s),
    views = teamViews(s, rosters, ctx.h);
  s.offseason = true;
  for (const [t, prog] of Object.entries(s.programs))
    prog.past = [Math.round(views.get(t)!.level), ...(prog.past || [])].slice(0, 10);
  const leaving: HPlayer[] = [],
    report: NonNullable<HSportState['departures']> = {},
    leaves = (t: string, d: { name: string; pos: Pos; reason: string }) =>
      (report[t] ??= []).push(d);
  for (const p of s.players) {
    const testing = p.draft === 'testing';
    if (draftDeclare(ctx, p, r)) {
      p.draft = 'declared';
      leaving.push(p);
      if (ctx.human(p.school))
        leaves(p.school, {
          name: p.name,
          pos: p.pos,
          reason:
            (testing ? 'Stayed in the draft after testing the waters: ' : '') +
            'Declared for the NBA draft',
        });
      continue;
    }
    if (testing) {
      delete p.draft;
      if (ctx.human(p.school))
        PRO.news(s, p.school, 41, `${p.name} tested the draft waters and is coming back.`);
    }
    if (p.red) {
      p.rs = true;
      p.red = false;
    } else p.year++;
    if (p.year >= 4) {
      leaving.push(p);
      if (ctx.human(p.school))
        leaves(p.school, { name: p.name, pos: p.pos, reason: 'Out of eligibility' });
    }
  }
  PRO.holdDraft(s, leaving);
  const gone = new Set(leaving.map((p) => p.id));
  // Portal: players short on minutes or ready to move up look elsewhere.
  const transfers: T.HRecruit[] = [];
  for (const [t, list] of rosters) {
    const level = views.get(t)!.level,
      staying = list.filter((p) => !gone.has(p.id)).sort((a, b) => b.ovr - a.ovr);
    staying.forEach((p, i) => {
      // under a one-transfer rule, a player who already moved stays put
      if (LR.ruleValue(ctx.settings, 'hoopsTransferRule') === 'once' && (p.transfers ?? 0) > 0)
        return;
      const chance =
        PRO.portalChance(s.sport, p, level, i, ctx.human(t)) *
        TREE.portalFactor(ctx.h, t) *
        PRO.retainFactor(s.sport, p, TREE.retainBoost(ctx.h, t))[0];
      if (r() < chance) {
        gone.add(p.id);
        if (ctx.human(t))
          leaves(t, { name: p.name, pos: p.pos, reason: 'Entered the transfer portal' });
        transfers.push({
          id: `${p.id}-t${s.year}`,
          name: p.name,
          pos: p.pos,
          ht: p.ht,
          wt: p.wt,
          state: p.state,
          ...(p.intl ? { intl: p.intl } : {}),
          r: p.r,
          pot: p.pot,
          ovr: p.ovr,
          stars: p.ovr >= 95 ? 5 : p.ovr >= 89 ? 4 : p.ovr >= 79 ? 3 : 2,
          rating: 0,
          rank: 0,
          posRank: 0,
          dev: p.dev,
          prefs: {
            money: 0.24 + r() * 0.1,
            minutes: 0.24 + r() * 0.1,
            winning: 0.14,
            home: 0.1 + r() * 0.1,
            development: 0.1,
            prestige: 0.12,
          },
          offers: [],
          interest: [],
          commit: null,
          status: 'open',
          player: { ...p, st: new Array(T.LINE_LENGTH).fill(0), car: addLines(p.car, p.st) },
          from: t,
        });
      }
    });
  }
  transfers.sort((a, b) => b.ovr - a.ovr).forEach((x, i) => (x.rank = i + 1));
  const portal = new Set(transfers.map((x) => x.player!.id));
  REC.farewell(
    s,
    s.players
      .filter((p) => gone.has(p.id))
      .map((p) => ({
        p,
        why: p.draft
          ? ('draft' as const)
          : portal.has(p.id)
            ? ('transfer' as const)
            : ('graduated' as const),
      })),
    ctx.human,
  );
  s.departedStats = s.players
    .filter((p) => gone.has(p.id) && p.st.some((value) => value !== 0))
    .map(({ id, name, school, pos, st }) => ({ id, name, school, pos, st }));
  s.players = s.players.filter((p) => !gone.has(p.id));
  PRO.settleRetention(s, s.players);
  s.transfers = transfers;
  s.departures = report;
  offers(ctx, s.transfers, 'portal');
}
function addLines(a: number[] | undefined, b: number[]) {
  const out = a ? [...a] : new Array(T.LINE_LENGTH).fill(0);
  for (let i = 0; i < T.LINE_LENGTH; i++) out[i] += b[i];
  return out;
}

function signing(ctx: Ctx, stage: 'early' | 'portal' | 'spring', wk: number) {
  const { s } = ctx;
  if (stage === 'spring') offers(ctx, s.recruits, 'spring');
  if (stage === 'early') offers(ctx, s.recruits, 'early');
  // every player school gets its own report, so each league member sees their own class
  const members = Object.keys(s.programs).filter(ctx.human),
    classBefore = new Map(members.map((t) => [t, classRank(s, t)])),
    rosters = RC.rosterOf(s),
    views = teamViews(s, rosters, ctx.h),
    pool = stage === 'portal' ? s.transfers : s.recruits,
    lapsed = new Map<string, string[]>(),
    limit = Number(LR.ruleValue(ctx.settings, 'hoopsTransferLimit')) || Infinity,
    signed = RC.resolve(s, pool, ctx.seed, stage + s.year, stage, views, rosters, lapsed, limit);
  if (stage === 'spring' && s.transfers.some((p) => p.status === 'open')) {
    offers(ctx, s.transfers, 'late');
    signed.push(
      ...RC.resolve(
        s,
        s.transfers,
        ctx.seed,
        'late' + s.year,
        'spring',
        views,
        RC.rosterOf(s),
        lapsed,
        limit,
      ),
    );
  }
  for (const [school, names] of lapsed)
    if (ctx.human(school))
      PRO.news(
        s,
        school,
        wk,
        `${names.length} offer${names.length === 1 ? '' : 's'} ran out of budget: earlier signings used up the NIL budget or roster spots (${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}).`,
      );
  const row = (p: T.HRecruit, outcome: T.HSigningRow['outcome']): T.HSigningRow => {
    const o = p.offers.find((x) => x.school === p.commit);
    return {
      id: p.id,
      name: p.name,
      pos: p.pos,
      state: p.intl || p.state,
      stars: p.stars,
      rating: p.rating,
      rank: p.rank,
      school: p.commit!,
      outcome,
      ...(outcome === 'signed' && o ? { amount: o.amount, years: o.years } : {}),
      ...(p.from ? { from: p.from, ovr: p.player?.ovr ?? p.ovr } : {}),
    };
  };
  const byRank = (a: T.HRecruit, b: T.HRecruit) =>
    stage === 'portal'
      ? (b.player?.ovr ?? 0) - (a.player?.ovr ?? 0)
      : a.rank - b.rank || (a.id < b.id ? -1 : 1);
  const decided = signed.map((x) => x.p).sort(byRank);
  s.signings = {};
  for (const u of members)
    s.signings[u] = {
      id: `${s.sport}-${stage}-${s.year}`,
      stage,
      year: s.year,
      rows: decided
        .filter((p) => p.commit === u || p.offers.some((o) => o.school === u))
        .map((p) => row(p, p.commit === u ? 'signed' : 'missed')),
      national: decided.slice(0, 25).map((p) => row(p, p.commit === u ? 'signed' : 'missed')),
      unsigned: pool.filter((p) => p.status === 'open' && p.offers.some((o) => o.school === u))
        .length,
      ...(lapsed.get(u)?.length ? { lapsed: lapsed.get(u) } : {}),
      classBefore: classBefore.get(u)!,
      classRank: classRank(s, u),
    };
  if (stage === 'spring') s.classes = { year: s.year, order: classOrder(s) };
  if (stage === 'portal') {
    for (const p of s.transfers.filter((x) => x.status === 'signed' && !x.enrolled))
      s.players.push(RC.enroll(s, p));
    s.transfers = s.transfers.filter((x) => x.status === 'open' || x.enrolled);
  }
  if (stage === 'spring')
    for (const p of [...s.transfers, ...s.recruits].filter(
      (x) => x.status === 'signed' && !x.enrolled,
    ))
      s.players.push(RC.enroll(s, p));
  if (stage === 'spring') {
    // Thin rosters add walk-ons; unsigned prospects go elsewhere.
    const r = RC.rngFor(`${ctx.seed}:walkon:${s.sport}:${s.year}`),
      after = RC.rosterOf(s),
      v = teamViews(s, after);
    for (const [t, list] of after)
      for (let i = list.length; i < 12; i++)
        s.players.push(
          RC.walkOn(
            s,
            t,
            `${s.sport}-w-${s.year}-${t.replace(/\W+/g, '')}-${i}`,
            v.get(t)!.level - 12,
            r,
          ),
        );
    // the signed class stays listed as the class until the next cycle opens (summer)
    s.recruits = s.recruits.filter((x) => x.enrolled);
    s.transfers = s.transfers.filter((x) => x.enrolled);
  }
}
/**
 * Every school with signees this cycle, best class first, ranked the way football ranks classes
 * (class-rank.ts): every signee, high-school prospects and transfers, the best counting most.
 */
export function classOrder(s: HSportState) {
  const evals = new Map<string, number[]>();
  for (const p of [...s.recruits, ...s.transfers])
    if (p.status === 'signed' && p.commit)
      evals.set(p.commit, [
        ...(evals.get(p.commit) ?? []),
        p.player ? p.player.ovr : CR.compositeEvaluation(p.rating * 100),
      ]);
  return [...CR.rankClasses(new Map([...evals].map(([t, e]) => [t, CR.classPoints(e)])))].map(
    ([t]) => t,
  );
}
/** A school's class rank; 0 when it has signed no one: it has no class yet. */
export function classRank(s: HSportState, school: string) {
  return classOrder(s).indexOf(school) + 1;
}

/** Rebuilds a season's schedule before any game is played, with players' requests. */
export function rebuildSchedule(
  s: HSportState,
  seed: string,
  rivals?: [string, string][],
  invitations?: ScheduleInvitation[],
) {
  const str = strengthOf(s, RC.rosterOf(s));
  s.games = buildSchedule({
    sport: s.sport,
    conferences: s.conferences,
    strength: (t) => str.get(t) || 0,
    r: RC.rngFor(seed + ':sched:' + s.sport + ':' + s.year),
    year: s.year,
    requests: s.requests,
    invitations,
    rivals,
  });
}

/** A year older, a player fills out: some weight on his own, more with the school's strength and
 * nutrition facility, and rarely an inch for a young player (physique.ts). The facility's extra
 * muscle makes him stronger and helps him rebound and defend inside. */
/** The ratings the facility's extra muscle builds. */
const HOOPS_MUSCLE = [T.R.ORB, T.R.DRB, T.R.INT, T.R.STR];
function fillOut(ctx: Ctx, p: HPlayer, r: () => number) {
  const level = ctx.facility?.(p.school) ?? 0,
    natural = PHY.HOOPS_NATURAL_GAIN[Math.min(4, p.year)],
    { gain, extra } = PHY.weightGain(natural, level),
    before = p.wt;
  p.wt = Math.round(Math.min(Math.max(p.wt, PHY.hoopsMaxWeight(p.ht)), p.wt + gain));
  const added = Math.max(0, Math.min(extra, p.wt - before - natural));
  if (added > 0) {
    p.r = PHY.addMuscle(p.r, POS_WEIGHTS[p.pos], HOOPS_MUSCLE, added, Math.max(p.ovr, p.pot), 25);
    p.ovr = overall(p.pos, p.r);
  }
  if (!p.grew && p.year <= 1 && r() < PHY.heightChance(level)) {
    p.ht = Math.min(92, p.ht + 1);
    p.grew = true;
  }
}
function development(ctx: Ctx) {
  const { s } = ctx,
    r = RC.rngFor(`${ctx.seed}:hdev:${s.sport}:${s.year}`),
    before = new Map(s.players.filter((p) => ctx.human(p.school)).map((p) => [p.id, p.ovr])),
    pull = hoopsPull(s.players);
  for (const p of s.players) {
    // incoming freshmen (no games yet) start growing once they've played a season
    if (!developsNow(p)) continue;
    const prog = s.programs[p.school];
    develop(
      p,
      (prog ? prog.coach.dev + STF.devBonus(prog) : 60) + PRO.practiceBonus(ctx.h, p.school),
      r,
      pull,
    );
    fillOut(ctx, p, r);
  }
  s.devReport = {};
  for (const p of s.players) {
    const was = before.get(p.id);
    if (was === undefined) continue;
    (s.devReport[p.school] ??= []).push({
      id: p.id,
      name: p.name,
      pos: p.pos,
      before: was,
      after: p.ovr,
    });
  }
  for (const list of Object.values(s.devReport))
    list.sort((a, b) => b.after - b.before - (a.after - a.before));
}

export { prestigeTarget };

/** Each National Tournament win, in standard deviations of a season's results: a title run (six
 * wins) is worth most of a deviation on top of the games themselves. */
const NCAA_WIN_Z = 0.1;
/** How each program's finished season went against the rest of Division I: its results rating
 * (every game played, the tournament too) in standard deviations from the average, plus its NCAA
 * wins. `history` puts that standing on the scale of program history: the history held by the
 * program at the same place in the order, so history follows results without the whole sport's
 * history drifting up or down. */
export function seasonResults(s: HSportState) {
  const net = RK.netRatings(s, calibOf(s).hca, (t) => s.prior?.[t] ?? 0, true),
    wins = new Map<string, number>();
  for (const g of s.post.ncaa?.games || [])
    if (g.w && g.round >= 1) wins.set(g.w, (wins.get(g.w) || 0) + 1);
  const teams = Object.keys(s.programs),
    v = teams.map((t) => net.get(t) ?? 0),
    mean = v.reduce((a, b) => a + b, 0) / (v.length || 1),
    sd = Math.sqrt(v.reduce((a, b) => a + DM.pow(b - mean, 2), 0) / (v.length || 1)) || 1,
    z = new Map(
      teams.map((t, i) => [t, (v[i] - mean) / sd + (wins.get(t) || 0) * NCAA_WIN_Z] as const),
    ),
    byResults = [...teams].sort((a, b) => z.get(b)! - z.get(a)! || (a < b ? -1 : 1)),
    histories = teams.map((t) => s.programs[t].tradition).sort((a, b) => b - a),
    place = new Map(byResults.map((t, i) => [t, i]));
  return { z, history: (t: string) => histories[place.get(t) ?? histories.length - 1] ?? 0 };
}

function rollover(ctx: Ctx) {
  const { s } = ctx,
    r = RC.rngFor(`${ctx.seed}:hroll:${s.sport}:${s.year}`);
  for (const p of s.players) {
    if (p.st.some((x) => x)) p.car = addLines(p.car, p.st);
    p.st = new Array(T.LINE_LENGTH).fill(0);
    delete p.transfer;
  }
  const season = seasonResults(s);
  for (const [t, prog] of Object.entries(s.programs)) {
    const c = prog.coach;
    c.age++;
    // each coach's own growth path, and age the only way down (see careers.ts)
    const drift = careerStep(s.sport + ':' + c.name + ':' + (s.year - c.age), c.age, r);
    if (drift)
      for (const k of ['rating', 'dev', 'rec', 'game'] as const)
        c[k] = Math.max(35, Math.min(99, c[k] + drift));
    // prestige drifts toward this season's results and history, weighed equally, and history
    // itself leans a little toward results each season, as in football
    const z = season.z.get(t) ?? 0;
    prog.prestige = Math.round(
      prog.prestige * 0.8 + prestigeTarget(resultsScore(z), prog.tradition) * 0.2,
    );
    prog.tradition = Math.round((prog.tradition * 0.97 + season.history(t) * 0.03) * 10) / 10;
    // contracts roll over; nobody here gets fired
    if (c.end <= s.year) c.end = s.year + 2 + Math.floor(r() * 4);
  }
  // CPU programs that keep their own books (every school when football is off) go through
  // spending eras like football's: about one athletic director in five spends well past plan on
  // player pay, and the era after a spree pays it back with cuts.
  for (const [t, prog] of Object.entries(s.programs)) {
    if (ctx.human(t) || ctx.budget(t) || !prog.base) continue;
    const shift = Math.floor(RC.rngFor(ctx.seed + ':hoops-ad-shift:' + t)() * 5),
      era = (y: number) => Math.floor((y + shift) / 5),
      spree = (e: number) => RC.rngFor(ctx.seed + ':hoops-ad:' + t + ':' + e)() < 0.2,
      e = era(s.year + 1),
      plan = prog.base.nil;
    prog.nil =
      Math.round((spree(e) ? plan * 1.35 : spree(e - 1) ? plan * 0.6 : plan) / 1000) * 1000;
  }
  // Basketball-only schools (and every school when football is off) settle their own books.
  for (const t of Object.keys(s.programs)) {
    if (!ctx.human(t) || ctx.budget(t)) continue;
    const st = PRO.schoolState(ctx.h, t, false),
      unpaid = (s.programs[t].money || []).filter((m) => !m.paid),
      delta = unpaid.reduce((n, m) => n + m.delta, 0);
    unpaid.forEach((m) => (m.paid = true));
    if (delta) {
      st.cash = (st.cash ?? 0) + delta;
      st.ledger = [
        {
          year: s.year,
          label: 'Basketball vs. plan',
          amount: delta,
        },
        ...(st.ledger || []),
      ].slice(0, 40);
    }
    // The school tree once the athletic year's books close: the endowment and collective nodes'
    // cash, then the staff's purchases for a delegated program.
    if (unpaid.some((m) => m.year === s.year)) {
      const income = TREE.seasonIncome(ctx.h, t, s.programs[t].fans);
      if (income) {
        st.cash = (st.cash ?? 0) + income;
        st.ledger = [
          { year: s.year, label: 'Endowment and donor collective', amount: income },
          ...(st.ledger || []),
        ].slice(0, 40);
      }
      if (ctx.delegate) TREE.autoSpend(st, s.year);
    }
  }
  PRO.openProjects(ctx, 51);
  s.conferences = FOL.nextConferenceMembership(s);
  s.year++;
  if (s.requests) {
    for (const [school, request] of Object.entries(s.requests)) {
      if (request.year !== undefined && request.year < s.year) delete s.requests[school];
    }
  }
  s.step = 0;
  delete s.offseason;
  delete s.departedStats;
  s.games = [];
  s.boxes = [];
  s.polls = [];
  s.committee = [];
  s.post = { conf: {}, champions: {} };
  delete s.awards;
  delete s.allAmerica;
  delete s.net;
  delete s.departures;
  delete s.freshmen;
  delete s.confAwards;
  const rosters = RC.rosterOf(s);
  refreshNorms(s, rosters);
  const str = strengthOf(s, rosters);
  s.prior = Object.fromEntries([...str].map(([t, v]) => [t, Math.round(v * 10) / 10]));
  s.games = buildSchedule({
    sport: s.sport,
    conferences: s.conferences,
    strength: (t) => str.get(t) || 0,
    r: RC.rngFor(ctx.seed + ':sched:' + s.sport + ':' + s.year),
    year: s.year,
    requests: s.requests,
    invitations: ctx.invitations,
    rivals: ctx.rivals?.(),
  });
}
