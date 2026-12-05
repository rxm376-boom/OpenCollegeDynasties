// The school base. The game ships with generic schools: made-up names, nicknames, badges, colors
// and conference names. A universe file the player imports (or copies from a league) gives them
// other names, logos, colors, conference names and optional offline starting-roster edits.
// Recruiting classes and record books belong to the dynasty. Data files keep the generic names as each school's id; the active universe
// maps ids to the names a dynasty uses (`active`) and back (`origin`).
import data from './data.json';
import { validateRosterEdits, type RosterEdits } from './universe-roster';
import hoops from './hoops-data.json';

export const UNIVERSE_FORMAT = 'cfb-dynasty-universe';
/** The first season of the game's own generic schools, when no universe file sets one. */
export const BASE_YEAR = 2026;
export type SchoolIdentity = {
  name: string;
  abbr?: string;
  nickname?: string;
  primary?: string;
  secondary?: string;
  ink?: string;
  /** An image data URL (PNG, JPEG, WebP or SVG) or an https address. */
  logo?: string;
} & SchoolProfile;
/** The program ratings a universe can set for a school, 30–99. */
export const PROFILE_RATINGS = [
  'coaching',
  'development',
  'appeal',
  'facilities',
  'resources',
  'academics',
  'tradition',
] as const;
export type ProfileRating = (typeof PROFILE_RATINGS)[number];
/** What a universe sets about a school beyond its look; anything left out keeps the game's value. */
export type SchoolProfile = {
  ratings?: Partial<Record<ProfileRating, number>>;
  /** Fan support at the start, 10–100. */
  fanSupport?: number;
  /** Stadium seats. */
  capacity?: number;
  /** Yearly athletics budget in dollars. */
  revenue?: number;
  /** University endowment in dollars. */
  endowment?: number;
  enrollment?: number;
};
/** The limits of each number in a school profile. */
export const PROFILE_LIMITS = {
  fanSupport: [10, 100],
  capacity: [1000, 150000],
  revenue: [1000000, 500000000],
  endowment: [0, 100000000000],
  enrollment: [200, 100000],
} as const;
export type ConferenceIdentity = {
  name: string;
  /** Basketball short name, when it differs from `name`. */
  short?: string;
  /** Basketball full name ("… Conference"). */
  fullName?: string;
  logo?: string;
};
export type RosterSport = 'football' | 'mbb';
const ROSTER_SPORTS: RosterSport[] = ['football', 'mbb'];
export type UniverseFile = {
  format: typeof UNIVERSE_FORMAT;
  name: string;
  /** The athletic year of a dynasty's first season (the 2026–27 season is 2026). */
  year: number;
  source?: string;
  schools: (SchoolIdentity & { id: string })[];
  conferences?: (ConferenceIdentity & { id: string })[];
  /** The starting football alignment: conference names with their schools' ids. */
  alignment?: AlignmentEntry[];
  /** Schools new to the game: ones the player founded (new FCS programs with basketball),
   * or ones the file adds (FBS or FCS). */
  founded?: FoundedSchool[];
  /** Game schools this universe leaves out: they play no sport in it. */
  removed?: string[];
  rosterEdits?: RosterEdits;
  /** A real season in progress, in the file's year: a dynasty made from the file starts the day
   * after `through`. */
  season?: SeasonSnapshot;
};
/**
 * A real season in progress, as far as it has been played: the whole schedule, the scores so
 * far and the polls. A dynasty made from the file replays the played
 * games with their real scores, so standings, money and everything else follow from them, and
 * takes over from the next game (see drop-in.ts).
 */
export type SeasonSnapshot = {
  /** The last day of results, YYYY-MM-DD. */
  through: string;
  football?: SnapshotSport;
  mbb?: SnapshotSport;
};
export type SnapshotGame = {
  /** Home and away school ids (the home side of a neutral-site game is the one listed first). */
  h: string;
  a: string;
  /** Football: the regular-season week, 1 being the last weekend of August. */
  week?: number;
  /** The date, YYYY-MM-DD: required in basketball; in football it sets the game's day. */
  date?: string;
  /** Neutral site. */
  n?: boolean;
  /** Final score, once played. */
  hs?: number;
  as?: number;
};
/** A real poll. Football polls name the week they follow (0 is preseason); basketball polls
 * their release date. */
export type SnapshotPoll = {
  week?: number;
  date?: string;
  teams: string[];
  points?: number[];
  first?: number[];
};
export type SnapshotSport = {
  /** Football: weeks in the regular season. */
  weeks?: number;
  games: SnapshotGame[];
  /** The media poll (FBS for football). */
  polls?: SnapshotPoll[];
  /** Football: the FCS poll and the playoff committee's rankings. */
  fcsPolls?: SnapshotPoll[];
  committee?: SnapshotPoll[];
};
/** How a founded school starts out: a bootstrapped community start or a booster-backed one. */
export type FoundingPlan = 'community' | 'boosters';
/**
 * A school new to the game. Its id is its name. One the player founds starts in FCS football on a
 * founding plan; a universe file can add one to any football conference (`division` FBS for an
 * FBS conference), and whatever its profile leaves out comes from the conference it joins.
 */
export type FoundedSchool = SchoolProfile & {
  id: string;
  abbr: string;
  nickname: string;
  primary: string;
  secondary: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  /** A school the player founded starts on a plan; a school a file adds goes without one. */
  plan?: FoundingPlan;
  /** FBS for a school in an FBS conference; FCS when left out. */
  division?: 'FBS' | 'FCS';
  /** Its football conference (a conference id of its division). */
  conference: string;
  /** Its basketball conference (a basketball conference id, its short name). */
  hoopsConference: string;
  logo?: string;
};
export type AlignmentEntry = {
  name: string;
  tier?: 'power' | 'non-power' | 'fcs';
  teams: string[];
  color?: string;
  /** Divisions, with their schools' ids. */
  groups?: { name: string; teams: string[] }[];
};
/** What a dynasty keeps of its universe file: everything a screen shows after setup. */
export type Universe = {
  id: string;
  name: string;
  schools: Record<string, SchoolIdentity>;
  conferences: Record<string, ConferenceIdentity>;
  founded?: FoundedSchool[];
  removed?: string[];
  rosterEdits?: RosterEdits;
};

/** Every school id (football and basketball) and conference id the files can name. */
export const SCHOOL_IDS: string[] = hoops.schools.map((s) => s.name);
const SCHOOL_SET = new Set(SCHOOL_IDS);
/** Every football school id (FBS and FCS): the schools an alignment can hold. */
const FOOTBALL_SET = new Set(
  Object.values(data.alignments).flatMap((m) =>
    Object.values(m as Record<string, string[]>).flat(),
  ),
);
/** The FCS football conferences a founded school can join, and the basketball conferences. */
export const FOUNDING_CONFERENCES = Object.keys(data.alignments.fcs);
/** The FBS football conferences a universe file can add a school to. */
export const FBS_CONFERENCES = Object.keys(data.alignments.original);
export const HOOPS_CONFERENCES = hoops.mbb.conferences.map((c) => c.short);
/** The basketball conferences with their id, generic name and member school ids. */
export const HOOPS_CONFERENCE_LIST = hoops.mbb.conferences.map((c) => ({
  id: c.id,
  short: c.short,
  name: c.name,
  teams: c.teams,
}));
export const CONFERENCE_IDS = new Set<string>([
  ...Object.values(data.alignments).flatMap((m) => Object.keys(m)),
  ...hoops.mbb.conferences.map((c) => c.short),
]);

let current: Universe | undefined,
  version = 0;
const toActive = new Map<string, string>(),
  toOrigin = new Map<string, string>(),
  confNames = new Map<string, string>();
/** Changes whenever the active names change, so cached views can rebuild. */
export const universeVersion = () => version;
export const currentUniverse = () => current;
/** True when any school goes by a name other than its id. */
export const renamed = () => toActive.size > 0;
/** The id (generic name) behind a school name in the active universe. */
export const origin = (name: string) => toOrigin.get(name) ?? name;
/** The name a school id goes by in the active universe. */
export const active = (id: string) => toActive.get(id) ?? id;
/** The imported identity of a school, by its name in the active universe. */
export const identityOf = (name: string) => current?.schools[origin(name)];
const FBS_SET = new Set(Object.values(data.alignments.original).flat() as string[]),
  FCS_SET = new Set(Object.values(data.alignments.fcs).flat() as string[]);
/** A game school's level: FBS or FCS football, or basketball only. */
export const schoolLevel = (id: string) =>
  FBS_SET.has(id) ? 'FBS' : FCS_SET.has(id) ? 'FCS' : 'Basketball only';
/**
 * Game schools a universe file says nothing about: no entry of their own and not removed. On
 * import the player keeps each one as the game's own school or leaves it out of the universe.
 */
export function missingSchools(f: UniverseFile) {
  const named = new Set([
    ...f.schools.map((s) => s.id),
    ...Object.keys(f.rosterEdits ?? {}),
    ...(f.removed ?? []),
  ]);
  return SCHOOL_IDS.filter((id) => !named.has(id));
}
/** What the active universe sets about a school id: its entry, or the new school's own. */
export const profileOf = (id: string): SchoolProfile | undefined =>
  current?.schools[id] ?? current?.founded?.find((f) => f.id === id);
/** The founded schools in the active universe. */
export const foundedSchools = (): FoundedSchool[] => current?.founded ?? [];
const NONE = new Set<string>();
let removedSet = NONE;
/** The game schools (by id) the active universe leaves out. */
export const removedSchools = () => removedSet;
/** A conference's name in the active universe, from its generic name. */
export const conferenceName = (id: string) => current?.conferences[id]?.name ?? id;
/** The generic conference behind an active conference name. */
export const conferenceOrigin = (name: string) => confNames.get(name) ?? name;
/** Imported record books for a school, by its active name. */

/**
 * Makes a universe active. `renames` are Team Builder schools: [id, new name] pairs applied on top.
 */
export function activate(u: Universe | undefined, renames: [string, string][] = []) {
  current = u;
  removedSet = u?.removed?.length ? new Set(u.removed) : NONE;
  version++;
  toActive.clear();
  toOrigin.clear();
  confNames.clear();
  for (const [id, s] of Object.entries(u?.schools ?? {}))
    if (s.name !== id) toActive.set(id, s.name);
  for (const [id, name] of renames) toActive.set(id, name);
  for (const [id, name] of toActive) toOrigin.set(name, id);
  for (const [id, c] of Object.entries(u?.conferences ?? {})) {
    confNames.set(c.name, id);
    if (c.short) confNames.set(c.short, id);
  }
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const text = (v: unknown, max: number) => typeof v === 'string' && !!v.trim() && v.length <= max;
const MAX_LOGO = 400000;
/** The most a universe file may hold: its text, and its gzip copy sent between devices. */
export const UNIVERSE_LIMITS = { text: 64 * 1024 * 1024, gzip: 48 * 1024 * 1024 };

const RASTER = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/,
  SVG = /^data:image\/svg\+xml(;base64)?,/,
  // anything in an SVG that could run code or reach outside the picture
  SVG_RISK =
    /<\s*(script|foreignObject|iframe|embed|object|use|image|feImage|a)\b|\bon[a-z]+\s*=|javascript:|(xlink:)?href\s*=|url\s*\(\s*['"]?(?!#)|@import/i;
/**
 * A logo the game will show: a PNG, JPEG or WebP picture, an SVG with nothing in it that runs
 * code or loads other files, or a plain https address.
 */
export function safeLogo(v: unknown, max = MAX_LOGO): v is string {
  if (typeof v !== 'string' || v.length > max) return false;
  if (RASTER.test(v)) return true;
  if (SVG.test(v)) {
    const body = v.slice(v.indexOf(',') + 1);
    let svg: string;
    try {
      svg = v.startsWith('data:image/svg+xml;base64,') ? atob(body) : decodeURIComponent(body);
    } catch {
      return false;
    }
    return /<svg\b/i.test(svg) && !SVG_RISK.test(svg);
  }
  if (!/^https:\/\/[^\s"'()<>\\`]+$/.test(v) || v.length > 2000) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/** Refuses a file shaped to break the game: special object keys or very deep nesting. */
function checkShape(input: unknown) {
  const stack: [unknown, number][] = [[input, 0]];
  while (stack.length) {
    const [v, depth] = stack.pop()!;
    if (!v || typeof v !== 'object') continue;
    if (depth > 24) throw Error('This file is nested too deeply to be a universe file.');
    if (Array.isArray(v)) for (const x of v) stack.push([x, depth + 1]);
    else
      for (const k of Object.keys(v)) {
        if (BAD_KEYS.has(k)) throw Error('This file holds data the game doesn’t accept.');
        stack.push([(v as Record<string, unknown>)[k], depth + 1]);
      }
  }
}

/** Checks a universe file and returns it normalized, or throws the first problem in plain words. */
export function validateUniverse(input: unknown): UniverseFile {
  checkShape(input);
  const x = (input || {}) as Record<string, unknown>;
  if (x.format !== UNIVERSE_FORMAT) throw Error('This is not a universe file.');
  if (!text(x.name, 80)) throw Error('Give the file a name of up to 80 letters.');
  const year = n(x.year, 1900, 2200);
  if (year === undefined) throw Error('Give the year of the first season, like 2026.');
  if (!Array.isArray(x.schools)) throw Error('The file lists no schools.');
  const founded = validateFounded(x.founded),
    schoolSet = new Set([...SCHOOL_SET, ...founded.map((f) => f.id)]),
    footballSet = new Set([...FOOTBALL_SET, ...founded.map((f) => f.id)]);
  const schools: UniverseFile['schools'] = [],
    names = new Map<string, string>();
  for (const raw of x.schools as Record<string, unknown>[]) {
    const id = String(raw?.id ?? '');
    if (!schoolSet.has(id)) throw Error(`“${id}” is not a school id in the game.`);
    if (schools.some((s) => s.id === id)) throw Error(`${id} is listed twice.`);
    if (!text(raw.name, 40)) throw Error(`Give ${id} a name of up to 40 letters.`);
    const s: SchoolIdentity & { id: string } = { id, name: String(raw.name).trim() };
    for (const k of ['abbr', 'nickname'] as const)
      if (raw[k] !== undefined) {
        if (!text(raw[k], k === 'abbr' ? 5 : 60)) throw Error(`${s.name}: the ${k} is too long.`);
        s[k] = String(raw[k]).trim();
      }
    for (const k of ['primary', 'secondary', 'ink'] as const)
      if (raw[k] !== undefined) {
        if (typeof raw[k] !== 'string' || !HEX.test(raw[k] as string))
          throw Error(`${s.name}: colors are written like #1a2b3c.`);
        s[k] = (raw[k] as string).toLowerCase();
      }
    if (raw.logo !== undefined) {
      if (!safeLogo(raw.logo))
        throw Error(`${s.name}: the logo must be an image of up to 300 KB or an https address.`);
      s.logo = raw.logo;
    }
    Object.assign(s, validateProfile(s.name, raw));
    schools.push(s);
    names.set(id, s.name);
  }
  // Names stay unique once every school without an entry keeps its generic name.
  const taken = new Map<string, string>();
  for (const id of [...SCHOOL_IDS, ...founded.map((f) => f.id)]) {
    const n = (names.get(id) ?? id).toLowerCase();
    if (taken.has(n)) throw Error(`Two schools are named ${names.get(id) ?? id}.`);
    taken.set(n, id);
  }
  // A conference is a game conference or one the file's own alignment adds, by its name there.
  const added = new Set(
    Array.isArray(x.alignment)
      ? (x.alignment as Record<string, unknown>[]).map((c) => String(c?.name ?? '').trim())
      : [],
  );
  const conferences: NonNullable<UniverseFile['conferences']> = [];
  for (const raw of (x.conferences as Record<string, unknown>[]) ?? []) {
    const id = String(raw?.id ?? '');
    if (!CONFERENCE_IDS.has(id) && !added.has(id))
      throw Error(`“${id}” is not a conference in the game or in this file's alignment.`);
    if (!text(raw.name, 40)) throw Error(`Give the ${id} conference a name of up to 40 letters.`);
    const c: ConferenceIdentity & { id: string } = { id, name: String(raw.name).trim() };
    if (raw.short !== undefined && text(raw.short, 40)) c.short = String(raw.short).trim();
    if (raw.fullName !== undefined && text(raw.fullName, 60))
      c.fullName = String(raw.fullName).trim();
    if (raw.logo !== undefined) {
      if (!safeLogo(raw.logo, 100000))
        throw Error(`${c.name}: the logo must be an image of up to 75 KB or an https address.`);
      c.logo = raw.logo;
    }
    conferences.push(c);
  }
  const out: UniverseFile = {
    format: UNIVERSE_FORMAT,
    name: String(x.name).trim(),
    year,
    schools,
  };
  if (founded.length) out.founded = founded;
  if (x.rosterEdits !== undefined) {
    const edits = validateRosterEdits(x.rosterEdits, schoolSet, footballSet);
    if (Object.keys(edits).length) out.rosterEdits = edits;
  }
  if (x.removed !== undefined) {
    if (!Array.isArray(x.removed)) throw Error('Removed schools must be a list.');
    const removed = [...new Set(x.removed.map(String))];
    for (const id of removed)
      if (!SCHOOL_SET.has(id)) throw Error(`“${id}” is not a school id in the game.`);
    if (removed.length) out.removed = removed.sort();
  }
  if (text(x.source, 1000)) out.source = String(x.source);
  if (conferences.length) out.conferences = conferences;
  if (x.alignment !== undefined) {
    if (!Array.isArray(x.alignment) || x.alignment.length > footballSet.size)
      throw Error('The alignment must be a list of conferences.');
    const seen = new Set<string>();
    out.alignment = (x.alignment as Record<string, unknown>[]).map((c) => {
      if (!text(c?.name, 60)) throw Error('Every conference in the alignment needs a name.');
      if (!Array.isArray(c.teams)) throw Error(`${c.name}: list its schools.`);
      const teams = c.teams.map(String);
      for (const t of teams) {
        if (!footballSet.has(t))
          throw Error(`${c.name}: “${t}” is not a football school id in the game.`);
        if (seen.has(t)) throw Error(`${t} is in two conferences.`);
        seen.add(t);
      }
      const tier = c.tier as AlignmentEntry['tier'];
      if (tier !== undefined && !['power', 'non-power', 'fcs'].includes(tier))
        throw Error(`${c.name}: the tier is power, non-power or fcs.`);
      const color = typeof c.color === 'string' && HEX.test(c.color) ? c.color : undefined,
        groups = Array.isArray(c.groups)
          ? (c.groups as Record<string, unknown>[]).flatMap((g) =>
              text(g?.name, 60) && Array.isArray(g.teams)
                ? [
                    {
                      name: String(g.name).trim(),
                      teams: g.teams.map(String).filter((t) => teams.includes(t)),
                    },
                  ]
                : [],
            )
          : undefined;
      return {
        name: String(c.name).trim(),
        ...(tier ? { tier } : {}),
        teams,
        ...(color ? { color } : {}),
        ...(groups?.length ? { groups } : {}),
      };
    });
  }
  if (x.season !== undefined) {
    // a removed school plays no games
    const gone = new Set(out.removed ?? []),
      keep = (set: Set<string>) => new Set([...set].filter((id) => !gone.has(id)));
    out.season = validateSeason(x.season, keep(schoolSet), keep(footballSet));
  }
  return out;
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: unknown): v is string =>
  typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(v + 'T12:00:00Z'));
/** Checks a file's season in progress; throws the first problem in plain words. */
function validateSeason(
  input: unknown,
  schoolSet: Set<string>,
  footballSet: Set<string>,
): SeasonSnapshot {
  const x = (input || {}) as Record<string, unknown>;
  if (!isDate(x.through)) throw Error('Season: give the last day of results as YYYY-MM-DD.');
  const out: SeasonSnapshot = { through: x.through };
  for (const sport of ROSTER_SPORTS) {
    const raw = x[sport] as Record<string, unknown> | undefined;
    if (raw === undefined) continue;
    const label = sport === 'football' ? 'Football' : 'Basketball',
      ids = sport === 'football' ? footballSet : schoolSet,
      weeks = sport === 'football' ? n(raw?.weeks, 1, 24) : undefined;
    if (sport === 'football' && weeks === undefined)
      throw Error('Football season: give the number of regular-season weeks.');
    if (!Array.isArray(raw?.games) || raw.games.length > 20000)
      throw Error(`${label} season: list its games.`);
    const school = (v: unknown) => {
      if (typeof v !== 'string' || !ids.has(v))
        throw Error(`${label} season: “${String(v)}” is not a school id in the game.`);
      return v;
    };
    const games = (raw.games as Record<string, unknown>[]).map((g): SnapshotGame => {
      const h = school(g?.h),
        a = school(g?.a);
      if (h === a) throw Error(`${label} season: ${h} can't play itself.`);
      const game: SnapshotGame = { h, a };
      if (sport === 'football') {
        const week = n(g.week, 1, weeks!);
        if (week === undefined) throw Error(`Football season: ${a} at ${h} needs its week.`);
        game.week = week;
        // the real date, when the file has it, sets the game's day of the week
        if (g.date !== undefined) {
          if (!isDate(g.date)) throw Error(`Football season: ${a} at ${h} has a bad date.`);
          game.date = g.date;
        }
      } else {
        if (!isDate(g.date)) throw Error(`${label} season: ${a} at ${h} needs its date.`);
        game.date = g.date;
      }
      if (g.n) game.n = true;
      if (g.hs !== undefined || g.as !== undefined) {
        const hs = n(g.hs, 0, 300),
          as = n(g.as, 0, 300);
        if (hs === undefined || as === undefined || hs === as)
          throw Error(`${label} season: ${a} at ${h} needs a final score with a winner.`);
        game.hs = hs;
        game.as = as;
      }
      return game;
    });
    const polls = (v: unknown, name: string) => {
      if (v === undefined) return undefined;
      if (!Array.isArray(v) || v.length > 60) throw Error(`${label} season: list the ${name}.`);
      return v.map((p: Record<string, unknown>): SnapshotPoll => {
        if (!Array.isArray(p?.teams) || !p.teams.length || p.teams.length > 25)
          throw Error(`${label} season: each poll ranks up to 25 schools.`);
        const poll: SnapshotPoll = { teams: p.teams.map(school) };
        if (new Set(poll.teams).size !== poll.teams.length)
          throw Error(`${label} season: a poll ranks a school twice.`);
        if (sport === 'football') {
          const week = n(p.week, 0, weeks! + 1);
          if (week === undefined) throw Error('Football season: each poll names its week.');
          poll.week = week;
        } else if (isDate(p.date)) poll.date = p.date;
        else throw Error(`${label} season: each poll names its date.`);
        for (const k of ['points', 'first'] as const)
          if (Array.isArray(p[k]) && (p[k] as unknown[]).length === poll.teams.length)
            poll[k] = (p[k] as unknown[]).map((v) => n(v, 0, 99999) ?? 0);
        return poll;
      });
    };
    const season: SnapshotSport = { games };
    if (weeks) season.weeks = weeks;
    const media = polls(raw.polls, 'polls'),
      fcs = sport === 'football' ? polls(raw.fcsPolls, 'FCS polls') : undefined,
      committee = sport === 'football' ? polls(raw.committee, 'committee rankings') : undefined;
    if (media) season.polls = media;
    if (fcs) season.fcsPolls = fcs;
    if (committee) season.committee = committee;
    out[sport] = season;
  }
  if (!out.football && !out.mbb) throw Error('Season: include at least one sport.');
  return out;
}
/** Checks a school entry's ratings and numbers. */
function validateProfile(name: string, raw: Record<string, unknown>): SchoolProfile {
  const out: SchoolProfile = {};
  if (raw.ratings !== undefined) {
    if (!raw.ratings || typeof raw.ratings !== 'object') throw Error(`${name}: list its ratings.`);
    const ratings: NonNullable<SchoolProfile['ratings']> = {};
    for (const [k, v] of Object.entries(raw.ratings as Record<string, unknown>)) {
      if (!(PROFILE_RATINGS as readonly string[]).includes(k))
        throw Error(`${name}: “${k}” is not a school rating.`);
      const x = n(v, 30, 99);
      if (x === undefined) throw Error(`${name}: ratings run from 30 to 99.`);
      ratings[k as ProfileRating] = x;
    }
    if (Object.keys(ratings).length) out.ratings = ratings;
  }
  for (const [k, [lo, hi]] of Object.entries(PROFILE_LIMITS) as [
    keyof typeof PROFILE_LIMITS,
    readonly [number, number],
  ][])
    if (raw[k] !== undefined) {
      const x = n(raw[k], lo, hi);
      if (x === undefined)
        throw Error(
          `${name}: the ${k} runs from ${lo.toLocaleString('en-US')} to ${hi.toLocaleString('en-US')}.`,
        );
      out[k] = x;
    }
  return out;
}
const NAME = /^[A-Za-z0-9][A-Za-z0-9 .&'()-]{1,38}[A-Za-z0-9.)]$/;
/** Checks a file's founded schools: names new to the game, a place, a plan and two conferences. */
function validateFounded(input: unknown): FoundedSchool[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw Error('New schools must be a list.');
  const taken = new Set(SCHOOL_IDS.map((id) => id.toLowerCase()));
  return (input as Record<string, unknown>[]).map((raw) => {
    const id = typeof raw?.id === 'string' ? raw.id.trim() : '';
    if (!NAME.test(id)) throw Error('Name each new school with 3–40 letters, numbers or spaces.');
    if (taken.has(id.toLowerCase())) throw Error(`${id} is already a school in the game.`);
    taken.add(id.toLowerCase());
    for (const k of ['primary', 'secondary'] as const)
      if (typeof raw[k] !== 'string' || !HEX.test(raw[k] as string))
        throw Error(`${id}: pick two school colors.`);
    if (!text(raw.nickname, 30)) throw Error(`${id}: give the school a nickname.`);
    if (!text(raw.city, 40)) throw Error(`${id}: choose the school's city.`);
    if (typeof raw.state !== 'string' || !/^[A-Z]{2}$/.test(raw.state))
      throw Error(`${id}: choose the school's state.`);
    const lat = Number(raw.lat),
      lon = Number(raw.lon);
    if (!(lat > 17 && lat < 72 && lon > -180 && lon < -60))
      throw Error(`${id}: place the school on the map.`);
    const fbs = raw.division === 'FBS';
    if (raw.division !== undefined && raw.division !== 'FBS' && raw.division !== 'FCS')
      throw Error(`${id}: the division is FBS or FCS.`);
    if (raw.plan !== undefined && raw.plan !== 'community' && raw.plan !== 'boosters')
      throw Error(`${id}: the founding plan is community or boosters.`);
    if (fbs && raw.plan !== undefined) throw Error(`${id}: only an FCS school starts on a plan.`);
    if (!(fbs ? FBS_CONFERENCES : FOUNDING_CONFERENCES).includes(String(raw.conference)))
      throw Error(`${id}: choose an ${fbs ? 'FBS' : 'FCS'} football conference.`);
    if (!HOOPS_CONFERENCES.includes(String(raw.hoopsConference)))
      throw Error(`${id}: choose a basketball conference.`);
    const abbr = text(raw.abbr, 5) ? String(raw.abbr).trim().toUpperCase() : initialsOf(id);
    return {
      id,
      abbr,
      nickname: String(raw.nickname).trim(),
      primary: (raw.primary as string).toLowerCase(),
      secondary: (raw.secondary as string).toLowerCase(),
      city: String(raw.city).trim(),
      state: raw.state,
      lat: Math.round(lat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      ...(raw.plan ? { plan: raw.plan as FoundingPlan } : {}),
      ...(fbs ? { division: 'FBS' as const } : {}),
      conference: String(raw.conference),
      hoopsConference: String(raw.hoopsConference),
      ...identityExtras(id, raw),
      ...validateProfile(id, raw),
    };
  });
}
/** A new school's optional logo. */
function identityExtras(id: string, raw: Record<string, unknown>) {
  const out: Pick<FoundedSchool, 'logo'> = {};
  if (raw.logo !== undefined) {
    if (!safeLogo(raw.logo))
      throw Error(`${id}: the logo must be an image of up to 300 KB or an https address.`);
    out.logo = raw.logo;
  }
  return out;
}
/** A school's initials, for a short name or a badge. */
export const initialsOf = (name: string) =>
  name
    .replace(/[^A-Za-z0-9 ]/g, '')
    .split(/\s+/)
    .filter((w) => w && !['of', 'the', 'at', 'and', 'u'].includes(w.toLowerCase()))
    .map((w) => w[0].toUpperCase())
    .join('')
    .slice(0, 4) || name.slice(0, 2).toUpperCase();
const n = (v: unknown, lo: number, hi: number) => {
  const x = typeof v === 'string' ? Number(v) : v;
  return typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi
    ? Math.round(x)
    : undefined;
};
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
/** League previews and simulations always use the generated league rosters. */
export function leagueUniverseFile(file: UniverseFile): UniverseFile {
  if (!file.rosterEdits) return file;
  const { rosterEdits: _offline, ...league } = file;
  return league;
}

/** The file settings a dynasty needs when activating its schools. */
export function universeOf(f: UniverseFile): Universe {
  const schools = Object.fromEntries(f.schools.map(({ id, ...s }) => [id, s])),
    conferences = Object.fromEntries((f.conferences ?? []).map(({ id, ...c }) => [id, c])),
    body = JSON.stringify([
      f.name,
      schools,
      conferences,
      f.founded ?? [],
      f.removed ?? [],
      ...(f.rosterEdits ? [f.rosterEdits] : []),
    ]);
  return {
    id: 'u-' + hash(body) + '-' + body.length.toString(36),
    name: f.name,
    schools,
    conferences,
    ...(f.founded?.length ? { founded: f.founded } : {}),
    ...(f.removed?.length ? { removed: f.removed } : {}),
    ...(f.rosterEdits ? { rosterEdits: f.rosterEdits } : {}),
  };
}
/** Reads a universe file's text. */
export function parseUniverse(textIn: string): UniverseFile {
  if (textIn.length > UNIVERSE_LIMITS.text) throw Error('This file is too big to be a universe.');
  let json: unknown;
  try {
    json = JSON.parse(textIn.replace(/^﻿/, ''));
  } catch {
    throw Error('The file is not valid JSON.');
  }
  return validateUniverse(json);
}

/**
 * A conference map (in the active names) as a universe file's alignment of school ids, kept on
 * top of `base` (its schools and the rest) under a new name.
 */
export function withAlignment(
  base: UniverseFile | undefined,
  name: string,
  conferences: {
    name: string;
    tier?: string;
    teams: string[];
    color?: string;
    groups?: { name: string; teams: string[] }[];
  }[],
): UniverseFile {
  // A season in progress is played in its own conferences, so a new map leaves it behind.
  const { season: _season, ...rest } = base ?? {
    format: UNIVERSE_FORMAT,
    year: BASE_YEAR,
    schools: [],
  };
  return validateUniverse({
    ...rest,
    name: name.trim().slice(0, 80),
    alignment: alignmentOf(conferences),
  });
}
/** Conferences in the active names as an alignment of ids. */
export function alignmentOf(
  conferences: {
    name: string;
    tier?: string;
    teams: string[];
    color?: string;
    groups?: { name: string; teams: string[] }[];
  }[],
): AlignmentEntry[] {
  return conferences
    .filter((c) => c.teams.length)
    .map((c) => ({
      name: conferenceOrigin(c.name),
      tier: c.tier === 'power' || c.tier === 'fcs' ? c.tier : 'non-power',
      teams: c.teams.map(origin),
      ...(c.color ? { color: c.color } : {}),
      ...(c.groups?.length
        ? { groups: c.groups.map((g) => ({ name: g.name, teams: g.teams.map(origin) })) }
        : {}),
    }));
}
/** Identifies a file by its whole contents: the same universe copied twice is kept once. */
export function fileKey(f: UniverseFile) {
  const body = JSON.stringify(f);
  return 'u-' + hash(body) + '-' + body.length.toString(36);
}
