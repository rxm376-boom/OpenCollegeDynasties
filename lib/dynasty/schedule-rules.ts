import type { World, Conference } from './engine';
import competition from './competition';

const DAY = 864e5;
/** Monday of the week holding July 1 of an athletic year (dates are UTC noon). */
export function yearStart(year: number) {
  const d = new Date(Date.UTC(year, 6, 1, 12));
  return new Date(+d - ((d.getUTCDay() + 6) % 7) * DAY);
}
/** Calendar week of football's early signing day: the first Wednesday of December. */
export function earlySigningCalendarWeek(year: number) {
  const dec1 = new Date(Date.UTC(year, 11, 1, 12)),
    wednesday = +dec1 + ((3 - dec1.getUTCDay() + 7) % 7) * DAY;
  return Math.floor(Math.round((wednesday - +yearStart(year)) / DAY) / 7);
}
/**
 * Season week whose games follow early signing day. It falls on its December date: in
 * championship week for a season that runs to the end of November, in the season for a longer
 * one. A season that ends earlier still signs before its title games, since signing day can't
 * wait inside the playoff.
 */
export const earlySigningWeek = (year: number, weeks: number) =>
  Math.max(1, Math.min(weeks + 1, earlySigningCalendarWeek(year) - FOOTBALL_START));
/** Calendar week (counted from the week of July 1) before football's Week 1, which is the last
 * week of August. */
export const FOOTBALL_START = 7;
/** Calendar week of the FBS playoff final: mid-January. */
export const PLAYOFF_FINAL_WEEK = 29;
/**
 * The longest regular season the calendar holds: after it come championship week, a week off,
 * and one week for each playoff round, the last of them on the January final.
 */
export const maxSeasonWeeks = (playoffTeams: number) =>
  PLAYOFF_FINAL_WEEK - FOOTBALL_START - 3 - (competition.roundCount(playoffTeams) - 1);
export type ConferenceRule = {
  games: number;
  structure: 'none' | 'divisions' | 'pods';
  groups: NonNullable<Conference['groups']>;
  playGroupAnnually: boolean;
  protected: { a: string; b: string; week: number; firstHome?: string }[];
};
/**
 * A locked out-of-conference series. `home` hosts in the rotation base year; `alternate` swaps
 * the host every year, `neutral` plays at a neutral site, and `fixed` (the default) always
 * keeps the same host.
 */
export type ScheduleLock = {
  home: string;
  away: string;
  week: number;
  venue?: 'alternate' | 'neutral' | 'fixed';
  /** Omitted on a recurring series and on series in older saves. */
  year?: number;
};
/** Alternating series switch hosts in odd years relative to the rotation's base year. */
export const seriesSwaps = (venue: ScheduleLock['venue'], year: number, baseYear: number) =>
  venue === 'alternate' && (year - baseYear) % 2 !== 0;

/** Every football school plays this many regular-season games. Fixed, never a setting or a vote. */
export const SEASON_GAMES = 12;
/** Every football regular season runs this many weeks. Fixed, never a setting or a vote. */
export const SEASON_WEEKS = 14;
export type ScheduleRules = {
  conferenceGames: number;
  /** The season a home-and-away series starts from: the dynasty's first. */
  baseYear: number;
  seed?: string;
  locks?: ScheduleLock[];
  conferenceRules?: Record<string, ConferenceRule>;
};
export function signedFootballLegs(w: World, year: number) {
  return (w.scheduleInvites || []).flatMap((invite) =>
    invite.sport === 'football' && invite.status === 'accepted'
      ? invite.legs
          .filter((leg) => leg.year === year && !leg.voidReason)
          .map((leg) => ({ invite, leg }))
      : [],
  );
}
export function scheduleConfig(w: World, rules = w.settings!.rules) {
  const cfg = {
    year: w.year,
    baseYear: rules.baseYear,
    seed: rules.seed || w.seed,
    games: SEASON_GAMES,
    conferenceGames: rules.conferenceGames,
    weeks: SEASON_WEEKS,
    locks: (rules.locks || []).filter((l) => l.year === undefined || l.year === w.year),
    conferenceRules: {} as Record<string, ConferenceRule>,
  };
  for (const c of w.conferences) {
    const saved = rules.conferenceRules?.[c.id];
    if (!saved) continue;
    cfg.conferenceRules[c.id] = {
      ...saved,
      groups: c.groups?.length ? structuredClone(c.groups) : [],
      structure: c.groups?.length ? (saved.structure === 'pods' ? 'pods' : 'divisions') : 'none',
      protected: saved.protected.filter((p) => c.teams.includes(p.a) && c.teams.includes(p.b)),
    };
  }
  const signed = signedFootballLegs(w, w.year);
  if (signed.length) {
    const leagues = new Map(
      w.conferences.flatMap((c) => c.teams.map((name) => [name, c] as const)),
    );
    for (const { leg } of signed) {
      const home = leagues.get(leg.home),
        away = leagues.get(leg.away);
      if (!home || !away) throw Error('Both schools must still play football.');
      if (home.id !== away.id) {
        cfg.locks.push({
          home: leg.home,
          away: leg.away,
          venue: leg.neutral ? 'neutral' : 'fixed',
          week: 0,
          year: leg.year,
        });
        continue;
      }
      // Realignment can move contracted opponents into the same conference. Count their game
      // toward its conference target, preserve any protected week, and honor the contracted host.
      const rule = cfg.conferenceRules[home.id] ?? {
        games: Math.min(cfg.conferenceGames, home.teams.length - 1),
        groups: [],
        structure: 'none',
        playGroupAnnually: false,
        protected: [],
      };
      const prior = rule.protected.find(
        (r) => [r.a, r.b].includes(leg.home) && [r.a, r.b].includes(leg.away),
      );
      const otherPairs = rule.protected.filter((r) => r !== prior);
      const firstHome = seriesSwaps('alternate', w.year, cfg.baseYear) ? leg.away : leg.home;
      cfg.conferenceRules[home.id] = {
        ...rule,
        protected: [...otherPairs, { a: leg.home, b: leg.away, week: prior?.week || 0, firstHome }],
      };
    }
  }
  return cfg;
}
export function validateRules(w: World, rules: ScheduleRules) {
  const cfg = scheduleConfig(w, rules);
  if (
    !Number.isInteger(cfg.games) ||
    cfg.games < 1 ||
    cfg.games > 16 ||
    !Number.isInteger(cfg.conferenceGames) ||
    cfg.conferenceGames < 0 ||
    cfg.conferenceGames >= cfg.games + 1 ||
    !Number.isInteger(cfg.baseYear) ||
    cfg.baseYear < 1900 ||
    cfg.baseYear > 2200 ||
    !cfg.seed ||
    cfg.seed.length > 200 ||
    (rules.locks?.length ?? 0) > 1000
  )
    throw Error(
      'Use a valid rotation base year and seed. Conference games cannot exceed total games.',
    );
  const teams = new Map(w.conferences.flatMap((c) => c.teams.map((n) => [n, c.id])));
  for (const l of rules.locks || [])
    if (
      (l.year !== undefined && (!Number.isInteger(l.year) || l.year < 1900 || l.year > 2200)) ||
      !teams.has(l.home) ||
      !teams.has(l.away) ||
      l.home === l.away ||
      teams.get(l.home) === teams.get(l.away) ||
      !Number.isInteger(l.week) ||
      l.week < 0 ||
      l.week > cfg.weeks ||
      (l.venue !== undefined && !['alternate', 'neutral', 'fixed'].includes(l.venue))
    )
      throw Error(
        'Locks require two schools from different conferences and a valid week (0 for flexible).',
      );
  for (const [id, rule] of Object.entries(cfg.conferenceRules)) {
    const c = w.conferences.find((c) => c.id === id);
    if (c) competition.validateConferenceRule(c, rule, cfg);
  }
  return cfg;
}

export function checkFootballSeasonRules(w: World, rules: ScheduleRules, year: number) {
  const cfg = validateRules({ ...w, year }, rules);
  if (cfg.locks.length || signedFootballLegs(w, year).length)
    competition.generate(w.conferences, cfg);
}

/** A new conference format or legacy rule must fit every still-contracted season. */
export function checkNextSeasonRules(w: World, rules: ScheduleRules) {
  const seasons = new Set([w.year + 1]);
  for (const invitation of w.scheduleInvites || [])
    if (invitation.sport === 'football' && invitation.status === 'accepted')
      for (const leg of invitation.legs)
        if (leg.year > w.year && !leg.voidReason) seasons.add(leg.year);
  for (const year of seasons) checkFootballSeasonRules(w, rules, year);
}
