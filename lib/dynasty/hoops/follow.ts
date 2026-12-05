// Basketball follows football. A school joins a conference with all its sports: when football is
// on, every school in an FBS football conference plays basketball in that conference's basketball
// league, starting from the alignment the dynasty was created with and moving with each
// realignment at the next basketball season. That holds for FBS and FCS alike: a school that
// fields both sports plays them in the same conference. A football conference without a
// basketball league gets one when enough members play the sport.
import type { World, Conference } from '../engine';
import * as CAL from '../calendar';
import * as PO from './postseason';
import { conferenceGames, schoolFact } from './data';
import type { HConference, HSportState } from './types';
import * as DM from '../det-math';

/** Fewest members who play the sport for a football conference to field a basketball league. */
export const MIN_LEAGUE = 8;

const followed = (c: Conference) => c.teams.length > 0;

/** The football conference a school plays all its sports in, when football is on. */
export function footballHome(w: World, school: string) {
  if (!CAL.hasSport(w, 'football')) return undefined;
  return w.conferences.find((c) => followed(c) && c.teams.includes(school));
}

/** The basketball league that belongs to a football conference, if there is one. */
export function leagueOf(s: HSportState, c: Conference) {
  return (
    s.conferences.find((h) => h.football === c.id) ??
    s.conferences.find(
      (h) => h.short === c.name || h.name === c.name || h.name === c.name + ' Conference',
    )
  );
}

/** Games, tournament size and byes for a league whose membership changed. */
export function resize(s: HSportState, c: HConference) {
  const n = c.teams.length,
    size = Math.min(c.format.size && c.format.size <= n ? c.format.size : 16, n);
  c.games = conferenceGames(s.sport, c.id, n);
  c.format = { ...c.format, size, byes: PO.defaultByes(size) };
}

/** The alignment that will take effect at rollover, also used to check the next season's contracts. */
export function nextConferenceMembership(s: HSportState): HConference[] {
  if (!s.conferences.some((c) => c.joining || c.leaving))
    return s.conferences.filter((c) => c.teams.length);
  const conferences = s.conferences.map((c) => ({ ...c, teams: [...c.teams] }));
  // Removed members move to the smallest other conference; invited schools change conferences.
  for (const c of conferences)
    for (const t of c.leaving || []) {
      const dest = conferences
        .filter((x) => x !== c && !x.power && x.teams.length < 18)
        .sort((a, b) => a.teams.length - b.teams.length)[0];
      if (!dest || !c.teams.includes(t)) continue;
      c.teams = c.teams.filter((x) => x !== t);
      dest.teams.push(t);
    }
  const sizes = new Map(conferences.map((c) => [c, c.teams.length]));
  for (const c of conferences)
    for (const t of c.joining || []) {
      const old = conferences.find((x) => x.teams.includes(t));
      if (old === c) continue;
      if (old) old.teams = old.teams.filter((x) => x !== t);
      c.teams.push(t);
    }
  for (const c of conferences) {
    delete c.joining;
    delete c.leaving;
    if (sizes.get(c) !== c.teams.length) resize(s, c);
  }
  return conferences.filter((c) => c.teams.length);
}

/** A league smaller than this after realignment breaks up; its schools join the nearest league. */
export const MIN_SIZE = 6;
const spot = (t: string) => {
  const f = schoolFact(t);
  return f ? { lat: f.lat, lon: f.lon } : null;
};
function distance(t: string, league: string[]) {
  const a = spot(t),
    pts = league.map(spot).filter((x): x is { lat: number; lon: number } => !!x);
  if (!a || !pts.length) return Infinity;
  return pts.reduce((n, b) => n + DM.hypot(a.lat - b.lat, (a.lon - b.lon) * 0.8), 0) / pts.length;
}

/**
 * Where each followed school's basketball belongs. `now` moves schools at once (a new dynasty);
 * otherwise they are listed as joining and move when the basketball season turns over.
 */
export function followFootball(w: World, s: HSportState, now: boolean) {
  if (!CAL.hasSport(w, 'football')) return [];
  // Each school's league after this realignment.
  const home = new Map<string, HConference>();
  for (const h of s.conferences) for (const t of h.teams) home.set(t, h);
  for (const h of s.conferences) for (const t of h.joining || []) home.set(t, h);
  const linked = new Set<HConference>();
  for (const fc of w.conferences.filter(followed)) {
    const players = fc.teams.filter((t) => s.programs[t]);
    let league = leagueOf(s, fc);
    if (!league) {
      if (players.length < MIN_LEAGUE) continue;
      league = {
        id: 'f-' + fc.id,
        name: fc.name,
        short: fc.name,
        teams: [],
        games: 0,
        format: { size: 0, byes: 0, site: 'neutral' },
        power: fc.tier === 'power',
        football: fc.id,
      };
      s.conferences.push(league);
    }
    league.football = fc.id;
    linked.add(league);
    for (const t of players) home.set(t, league);
  }
  // Leagues left too small break up toward their nearest neighbors.
  const members = (h: HConference) => [...home].filter(([, x]) => x === h).map(([t]) => t);
  for (const h of s.conferences) {
    const left = members(h);
    if (linked.has(h) || !left.length || left.length >= MIN_SIZE) continue;
    for (const t of left) {
      const dest = s.conferences
        .filter((x) => x !== h && !linked.has(x) && members(x).length >= MIN_SIZE)
        .filter((x) => members(x).length < 18)
        .sort((a, b) => distance(t, members(a)) - distance(t, members(b)))[0];
      if (dest) home.set(t, dest);
    }
  }
  const moved: { school: string; to: string }[] = [];
  for (const [t, league] of home) {
    if (
      league.teams.includes(t) &&
      !s.conferences.some((h) => h !== league && h.joining?.includes(t))
    )
      continue;
    if (now) {
      for (const h of s.conferences) h.teams = h.teams.filter((x) => x !== t);
      league.teams.push(t);
    } else {
      for (const h of s.conferences)
        if (h !== league) h.joining = h.joining?.filter((x) => x !== t);
      if (!league.teams.includes(t)) league.joining = [...new Set([...(league.joining || []), t])];
    }
    if (!league.teams.includes(t) || now) moved.push({ school: t, to: league.name });
  }
  if (now) {
    s.conferences = s.conferences.filter((h) => h.teams.length);
    for (const h of s.conferences) resize(s, h);
  }
  // A football media agreement in force covers its basketball league, starting contracts too.
  for (const h of linked) {
    const fc = w.conferences.find((c) => c.id === h.football),
      tv = fc?.tv;
    // football's deal is in force before its end year, so basketball's last season is the one before
    if (!tv || tv.end <= s.year || !h.teams.length || (h.deal && h.deal.through >= s.year))
      continue;
    h.deal = {
      bonus: rightsOffer(s, h, Math.max(3, Math.min(10, tv.end - tv.start))),
      through: tv.end - 1,
      signed: tv.start,
    };
  }
  return moved;
}
/** What a media rights deal would add to each TV window: stronger, bigger conferences get more,
 * and a longer deal trades some value for security. */
export function rightsOffer(s: HSportState, c: HConference, years: number) {
  const prestige = c.teams.reduce((n, t) => n + s.programs[t].prestige, 0) / c.teams.length,
    base = Math.max(0.05, Math.min(0.45, 0.12 + (prestige - 50) / 160 + (c.power ? 0.08 : 0)));
  return (
    Math.round(base * (1.12 - years * 0.03) * 100) / 100 +
    (c.perks?.includes('hardwood-brand') ? 0.05 : 0)
  );
}
