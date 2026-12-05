import type { SavedBasketballStyles } from './player-styles';
import type { PlayerAppearance } from '../player-appearance';
// Basketball state.
// Players and games are stored compactly because a Division I season has about 5,500 players
// and 5,700 games.

export type HSport = 'mbb';
export const HOOPS_SPORTS: HSport[] = ['mbb'];
export type Pos = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
export const POSITIONS: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];

/** Rating slots, 0–99. */
export const R = {
  INS: 0, // close shots and layups
  DNK: 1, // dunking
  PST: 2, // post scoring
  MID: 3, // mid-range
  THR: 4, // three-point shooting
  FT: 5, // free throws
  PAS: 6, // passing
  HAN: 7, // ball handling and security
  ORB: 8, // offensive rebounding
  DRB: 9, // defensive rebounding
  PER: 10, // perimeter defense
  INT: 11, // interior defense
  STL: 12, // steals
  BLK: 13, // blocks
  SPD: 14, // speed
  STR: 15, // strength
  VRT: 16, // vertical leap
  STA: 17, // stamina
  IQ: 18, // basketball IQ: decisions, shot selection, fouls
} as const;
export const RATING_COUNT = 19;
export const RATING_LABELS = [
  'Close Shot',
  'Dunk',
  'Post Scoring',
  'Mid-Range',
  'Three-Point',
  'Free Throws',
  'Passing',
  'Ball Handling',
  'Offensive Rebounding',
  'Defensive Rebounding',
  'Perimeter Defense',
  'Interior Defense',
  'Steals',
  'Blocks',
  'Speed',
  'Strength',
  'Vertical',
  'Stamina',
  'Basketball IQ',
];

/** Season and career stat line slots. */
export const GP = 0,
  GS = 1,
  MIN = 2,
  PTS = 3,
  FGM = 4,
  FGA = 5,
  TPM = 6,
  TPA = 7,
  FTM = 8,
  FTA = 9,
  ORB = 10,
  DRB = 11,
  AST = 12,
  STL = 13,
  BLK = 14,
  TOV = 15,
  PF = 16;
export const LINE_LENGTH = 17;

export type DevTrait = 'normal' | 'impact' | 'star' | 'elite';

export type HPlayer = {
  number?: number;
  id: string;
  name: string;
  school: string;
  pos: Pos;
  /** 0 freshman … 3 senior; 4 is a fifth year after a redshirt. */
  year: number;
  /** Used a redshirt season already. */
  rs?: boolean;
  /** Sitting out this season as a redshirt. */
  red?: boolean;
  /** Height in inches. */
  ht: number;
  /** Playing weight in pounds; grows each year (physique.ts). */
  wt: number;
  /** Grew an inch in college: it happens once at most. */
  grew?: boolean;
  r: number[];
  pot: number;
  ovr: number;
  state: string;
  /** Country, for international players. */
  intl?: string;
  /** Recruiting stars and composite rating when he signed. */
  stars: number;
  rating?: number;
  /** NIL pay per season and the last season it covers. */
  sal: number;
  end: number;
  dev: DevTrait;
  /** This season's totals, and career totals before this season. */
  st: number[];
  car?: number[];
  /** Draft status after the season: testing the waters, or gone. */
  draft?: 'testing' | 'declared';
  /** Training focus: the rating (a RATING_LABELS slot) his development leans toward. */
  focus?: number;
  /** Promised a bigger role to stay (season). */
  promised?: number;
  /** Came through the portal this offseason. */
  transfer?: boolean;
  /** Times he has transferred in his career. */
  transfers?: number;
  /** A retention pitch before departures: a raise on top of his pay and a promised starting
   * role. */
  retain?: { amount: number; promise: boolean };
  appearance?: PlayerAppearance;
  styles?: SavedBasketballStyles;
  look?: number[];
};

/** An offer: NIL a season, years, and (high school recruits) a promised starting role. */
export type HOffer = { school: string; amount: number; years: number; promise?: boolean };
export type HRecruit = {
  appearance?: PlayerAppearance;
  styles?: SavedBasketballStyles;
  id: string;
  name: string;
  pos: Pos;
  ht: number;
  wt: number;
  state: string;
  intl?: string;
  /** True ratings and potential; the public sees stars and the composite rating. */
  r: number[];
  pot: number;
  ovr: number;
  stars: number;
  /** 247-style composite, 0.70–1.00. */
  rating: number;
  rank: number;
  posRank: number;
  dev: DevTrait;
  prefs: HPreferences;
  offers: HOffer[];
  interest: string[];
  commit: string | null;
  status: 'open' | 'signed';
  /** On the roster already: a signed player stays listed in his class until the next recruiting
   * cycle opens, the way football's class does. */
  enrolled?: boolean;
  early?: boolean;
  /** Schools that hosted an official visit or saw him at an event. */
  seen?: string[];
  visited?: string[];
  /** Where he stands with the schools that offered, refreshed each week for prospects on a
   * player's board: the leaders and every player's program that offered, with interest shares. */
  standing?: { school: string; pct: number }[];
  /** A transfer: the player as he stood at his old school. */
  player?: HPlayer;
  from?: string;
};
export type HPreferences = {
  /** Weights that sum to about 1: NIL, playing time, winning, location, development, prestige. */
  money: number;
  minutes: number;
  winning: number;
  home: number;
  development: number;
  prestige: number;
  /** A school he grew up following. */
  favorite?: string;
};

export type HGame = {
  /** Accepted agreement whose leg is played in this fixture. */
  scheduleInviteId?: string;
  /** Calendar week of the athletic year, and day 0 (Mon) … 6 (Sun). */
  wk: number;
  d: number;
  h: string;
  a: string;
  /** Neutral site. */
  n?: boolean;
  /** 'c' conference, 'n' nonconference, 'e' early-season event, 't' conference tournament,
   * 'x' National Tournament. */
  k: 'c' | 'n' | 'e' | 't' | 'x';
  hs?: number;
  as?: number;
  /** Overtimes. */
  ot?: number;
  /** Event or round name. */
  ev?: string;
  /** Recorded attendance at this venue. Older neutral finals may omit it. */
  att?: number;
  /** Ticket and venue receipts at the price when this game was played. */
  gate?: number;
  /** Fans turned away from a full house. */
  ta?: number;
  /** Box score id when the game's player lines are kept. */
  box?: string;
};

export type HBoxLine = { id: string; name: string; pos: Pos; starter: boolean; s: number[] };
export type HBox = {
  id: string;
  /** Index of the game in the season's game list. */
  game: number;
  home: HBoxLine[];
  away: HBoxLine[];
  /** The team's own line (home, away): what no one man is credited with, such as a shot clock
   *  turnover or a ball lost out of bounds before anyone had it. */
  team: [number[], number[]];
  /** Score margin (home minus away) at the end of each of the eight segments, then overtimes. */
  flow: number[];
  /** Points by period (halves, then overtimes): home, away. */
  periods: [number[], number[]];
  recap: string;
};

export type TourneyFormat = {
  /** Teams in the conference tournament: 0 means everyone. */
  size: number;
  /** Seeds with a bye to the quarterfinals. */
  byes: number;
  site: 'neutral' | 'rotating' | 'campus';
};
export type HConference = {
  id: string;
  name: string;
  short: string;
  teams: string[];
  /** Conference games each school plays. */
  games: number;
  format: TourneyFormat;
  /** Power conference (more money, more bids). */
  power: boolean;
  /** Football conference this one shares a commissioner with, if any. */
  football?: string;
  /** Tournament unit sharing: the earner keeps this share, the rest is split equally. */
  unitKeep?: number;
  /** National TV windows a week (0–3). */
  tv?: number;
  /** A media rights deal the commissioner signed: extra TV money a window, through a season. */
  deal?: { bonus: number; through: number; signed: number };
  /** Members the commissioner removed; they leave when the new season starts. */
  leaving?: string[];
  /** The conference office's news, newest first. */
  news?: HNews[];
  /** Tournament units earned by members, by season, kept six seasons. */
  units?: { year: number; by: Record<string, number> }[];
  /** Schools that accepted an invitation and join at the new season. */
  joining?: string[];
  /** Basketball nodes of the conference tree its commissioner holds (see era.ts). */
  perks?: string[];
};

export type HCoach = {
  name: string;
  /** 40–99. */
  rating: number;
  /** Development, recruiting and game coaching, around the overall rating. */
  dev: number;
  rec: number;
  game: number;
  salary: number;
  end: number;
  since: number;
  wins: number;
  losses: number;
  tourney: number;
  /** 'tempo' plays fast and shoots threes; 'grind' plays slow; 'press' forces turnovers. */
  style: 'balanced' | 'tempo' | 'grind' | 'press';
  age: number;
  /** Record and tournament trips at the current school (career totals are wins/losses). */
  sw?: number;
  sl?: number;
  st?: number;
  /** Earlier head coaching stops, oldest first. */
  stints?: HStint[];
};
export type HStint = { school: string; from: number; to: number; w: number; l: number; t: number };
/** A program's head coaches, newest last, and why each one left. */
export type HTenure = HStint & {
  name: string;
  why: 'retire' | 'hired' | 'parted' | 'replaced';
};
/** An assistant: the recruiting coordinator or the player development coach. */
export type HAssistant = { name: string; rating: number; salary: number; end: number };
import type { Norms } from './sim';
import type { Skill } from './skills';
export type HStyle = {
  /** Possessions per 40 minutes. */
  pace: number;
  /** Share of shots taken from three, relative to average (0.8–1.25). */
  three: number;
  /** Man, zone or full-court press. */
  defense: 'man' | 'zone' | 'press';
};
export type HProgram = {
  coach: HCoach;
  style: HStyle;
  /** Long-run program prestige and tradition, 0–100. */
  prestige: number;
  tradition: number;
  /** Fan support, 0–100. */
  fans: number;
  /** Season NIL budget for this sport (CPU) or the user's allocation. */
  nil: number;
  /** Starting rotation and order: player ids, best first; empty means the coach decides. */
  rotation?: string[];
  /** Regulation minutes by player ID. Missing means the coach allocates playing time. */
  minuteTargets?: Record<string, number>;
  /** Team rating (0–100) at the end of each finished season, newest first. */
  past?: number[];
  /** The program's starting books (real EADA figures), the plan its seasons are measured
   * against: revenue, expenses, head coach pay, NIL budget, fan support. */
  base?: { rev: number; exp: number; coach: number; nil: number; fans: number };
  /** Each finished season's money, newest first (see program.ts). */
  money?: HMoney[];
  /** Promises of a bigger role: kept and broken, by season. */
  promises?: { year: number; kept: number; broken: number }[];
  /** The head coach is leaving after this season: retiring, hired away, or (CPU schools only)
   * parting ways after losing seasons. */
  leaving?: 'retire' | 'hired' | 'parted' | 'replaced';
  /** Assistants the program pays for; each adds to the head coach's recruiting or development. */
  staff?: { rec?: HAssistant; dev?: HAssistant };
  /** Support departments, 0 lean to 3 elite (standard 1 when unset): recruiting adds showcase
   * visits, performance adds to development. */
  support?: { recruiting: number; performance: number };
  /** Head coaches before the current one, oldest first (kept 20). */
  coaches?: HTenure[];
  /** Fan memory: the last three seasons' scores against expectations, newest first. */
  fanScores?: number[];
  /** Season ticket price against the usual (0.7–1.4). */
  ticket?: number;
  /** A buyout owed for a coaching change, paid with the next season's books. */
  buyout?: number;
};
export type HMoney = {
  /** Included in revenue and expenses; already paid in cash at game time. */
  guarantees?: { received: number; paid: number };
  year: number;
  /** Tickets, donations and media, tournament units, TV windows. */
  rev: number;
  units: number;
  tv: number;
  /** Operating costs including the coaching staff, and NIL paid to players. */
  exp: number;
  pay: number;
  net: number;
  /** Net against the starting plan: what basketball adds to (or takes from) the school. */
  delta: number;
  /** Paid into the school's books. */
  paid?: boolean;
  /** Results against expectations (0–2.5): CPU schools judge their coach by it. */
  wins: number;
};
export type HCandidate = HCoach & { from?: string };
export type HNews = { wk: number; text: string };

export type PollEntry = { t: string; pts: number; first: number };
/**
 * A rivalry's basketball series. Sides are 0 for the alphabetically first school, 1 for the other:
 * wins, the current and longest streaks ([side, games], longest also its season), and the last
 * meetings, newest first ([season, winning side, winner's score, loser's score, game kind]).
 */
export type HSeries = {
  w: [number, number];
  s: [0 | 1, number];
  l: [0 | 1, number, number];
  m: [number, 0 | 1, number, number, HGame['k']][];
};
export type HPoll = { wk: number; label: string; teams: PollEntry[] };

export type BracketGame = {
  id: string;
  round: number;
  /** Teams; null until decided. */
  a: string | null;
  b: string | null;
  sa?: number;
  sb?: number;
  w?: string;
  /** Index into the season's games once played. */
  g?: number;
  /** The game the winner moves on to, and which side. */
  next?: string;
  slot?: 'a' | 'b';
  /** Region (NCAA), and the school hosting when it isn't a neutral floor. */
  region?: number;
  host?: string;
};
export type Bracket = {
  /** Seeds by team. */
  seeds: Record<string, number>;
  games: BracketGame[];
  champion?: string;
};
export type FieldTeam = {
  t: string;
  seed: number;
  region: number;
  /** Overall seed, 1 to the field size. */
  overall: number;
  auto: boolean;
  /** Play-in team. */
  first4?: boolean;
};
/** A selection committee ballot for week `wk` (the Selection Day ballot on the conference
 * tournament week): `by` is a conference id or a school; `lift` the places the voter's own
 * schools sit above the computed order. */
export type HBallot = { by: string; wk: number; teams: string[]; lift?: number };
export type HPostseason = {
  conf: Record<string, Bracket>;
  champions: Record<string, string>;
  field?: FieldTeam[];
  /** Last four in and first four out on Selection Day. */
  bubble?: { lastIn: string[]; firstOut: string[] };
  /** Selection committee ballots people filed this season (see committee.ts). */
  ballots?: HBallot[];
  ncaa?: Bracket;
};

export type HAward = {
  id: string;
  name: string;
  winner: string;
  school: string;
  detail: string;
  pid?: string;
};
export type HSeasonRecord = {
  year: number;
  champion: string;
  runnerUp: string;
  finalFour: string[];
  /** Teams that lost in the Opening Round. */
  firstFour?: string[];
  /** Final AP-style poll, top 25. */
  poll: string[];
  awards: HAward[];
  allAmerica: { team: number; name: string; school: string; pid: string }[];
  /** Conference regular-season and tournament champions, and the NCAA bids each conference
   * earned with the members it had that season. */
  confChamps: Record<string, { regular: string[]; tourney: string; bids: number }>;
  /** Every school's line: wins, losses, conference wins and losses, NCAA seed (0 = out),
   * NCAA wins, final rating rank. */
  lines: Record<string, [number, number, number, number, number, number, number]>;
};

/** One signing-day decision for the reveal: a prospect who picked the user's school, or a target
 * who went elsewhere. */
export type HSigningRow = {
  id: string;
  name: string;
  pos: Pos;
  state: string;
  stars: number;
  rating: number;
  rank: number;
  school: string;
  outcome: 'signed' | 'missed';
  /** NIL a season and years, for the user's signings. */
  amount?: number;
  years?: number;
  /** A transfer's old school, and his overall (transfers have no high school composite). */
  from?: string;
  ovr?: number;
};
export type HSigning = {
  id: string;
  stage: 'early' | 'spring' | 'portal';
  year: number;
  /** The user's signings and the targets who went elsewhere at this deadline, best first. */
  rows: HSigningRow[];
  /** The best prospects who decided at this deadline, anywhere. */
  national: HSigningRow[];
  /** Targets still unsigned. */
  unsigned: number;
  /** Prospects whose offer from the user lapsed once the budget or roster spots ran out. */
  lapsed?: string[];
  classBefore: number;
  classRank: number;
};

export type HSportState = {
  sport: HSport;
  /** Athletic year of the season in progress (the 2026–27 season is 2026). */
  year: number;
  /** Index of the next event in the season calendar (see season.ts). */
  step: number;
  /** Set once departures are settled: the roster is next season's. */
  offseason?: boolean;
  conferences: HConference[];
  programs: Record<string, HProgram>;
  players: HPlayer[];
  /** Departed players keep their final season lines until the next schedule starts. */
  departedStats?: Pick<HPlayer, 'id' | 'name' | 'school' | 'pos' | 'st'>[];
  recruits: HRecruit[];
  transfers: HRecruit[];
  games: HGame[];
  boxes: HBox[];
  polls: HPoll[];
  /** The selection committee's weekly top 25 from conference play to Selection Day. */
  committee: HPoll[];
  post: HPostseason;
  history: HSeasonRecord[];
  /** The league's average player in each event this season (sim.ts), so an average matchup
   * plays at the real sport's rates. */
  norms: Norms;
  /** The league's average rotation player in each skill this season, weighted by minutes: the
   * live engine's chances are the real game's rates at him (live/hoops-odds.ts). Set with
   * `norms`, so nothing a school does during the season moves it. */
  skills: Record<Skill, number>;
  /** Preseason expectation per team (points better than average), the rankings' prior. */
  prior?: Record<string, number>;
  /** Final NET-style rating rank, refreshed each week. */
  net?: Record<string, number>;
  /** A mid-season drop-in's real poll, carried into later polls: each team's lift and its games
   * at the time (see rankings.ts). */
  anchor?: { year: number; by: Record<string, [lift: number, games: number]> };
  /** The season whose schedule is the real one (a mid-season drop-in); it isn't redrawn. */
  real?: number;
  /** Awards for the season, once announced. */
  awards?: HAward[];
  allAmerica?: HSeasonRecord['allAmerica'];
  /** Freshman All-America (five players). */
  freshmen?: { name: string; school: string; pid: string }[];
  /** Each conference's player and coach of the year and all-conference teams. */
  confAwards?: Record<
    string,
    {
      poy?: HAward;
      coy?: HAward;
      teams: { team: number; name: string; school: string; pid: string }[];
    }
  >;
  /** Offseason development for players' programs: each player's overall before and after. */
  devReport?: Record<
    string,
    { id: string; name: string; pos: Pos; before: number; after: number }[]
  >;
  /** Recruiting boards of the programs players run, by school. */
  boards: Record<string, string[]>;
  /** Summer evaluation regions each program's staff covers. */
  events?: Record<string, string[]>;
  /** Prospects the players' programs invited to their season-opening showcase. */
  visits?: Record<string, string[]>;
  /** Chance each of the players' athletes leaves after the season: [portal, draft]. */
  risk?: Record<string, [number, number]>;
  /** A bigger program wants the player's head coach: who, and the salary offered. */
  poach?: Record<string, { by: string; salary: number }>;
  /** Coaching candidates for the players' open jobs. */
  candidates?: Record<string, HCandidate[]>;
  /** Program news for the players' schools. */
  news?: Record<string, HNews[]>;
  /** Each player school's report from the latest signing deadline. */
  signings?: Record<string, HSigning>;
  /** Every school's class, best first, as spring signing day left it. */
  classes?: { year: number; order: string[] };
  /** Each player school's draft and departures report, after the season. */
  departures?: Record<string, { name: string; pos: Pos; reason: string }[]>;
  /** The NBA drafts held at departures, newest first. */
  drafts?: HDraft[];
  /** Records: single-season and career leaders kept for the record book. */
  records?: HRecordBook;
  /** Players' nonconference requests (opponents, sites, early-season event), by school. */
  requests?: Record<
    string,
    {
      games: { opp: string; site: 'home' | 'away' | 'neutral' }[];
      event?: string;
      /** Older saves omit the year for recurring preferences. */
      year?: number;
    }
  >;
  /** Rivalries' series in this dynasty, by pair key (alphabetical). */
  series?: Record<string, HSeries>;
  /** Notable players who have left: stars, award winners, and everyone from a player's school. */
  alumni?: HAlum[];
};
export type HDraft = {
  year: number;
  picks: {
    n: number;
    id: string;
    name: string;
    pos: Pos;
    school: string;
    ovr: number;
  }[];
};
export type HAlum = {
  id: string;
  name: string;
  pos: Pos;
  school: string;
  /** Seasons played, e.g. "2026–2029". */
  years: string;
  /** Career line (stat slots as in a season line). */
  line: number[];
  awards: string[];
  why: 'graduated' | 'draft' | 'transfer';
};

export type HRecordBook = {
  season: { stat: number; value: number; name: string; school: string; year: number }[];
  career: { stat: number; value: number; name: string; school: string; years: string }[];
};

/** A basketball school's facility projects; the arena is built zone by zone (venue.ts). */
export type HProjectKind = 'practice' | 'strength';
export type HSchoolState = {
  name: string;
  /** The Basketball Arena, zone by zone. */
  venue: import('../venue').Venue;
  /** Basketball-only schools keep their own books; FBS schools use the shared school budget
   * when football is on. */
  cash?: number;
  ledger?: { year: number; label: string; amount: number }[];
  /** Practice facility level 0–3. */
  practice?: number;
  /** Strength and nutrition facility level 0–3 (physique.ts), for schools on their own books. */
  strength?: number;
  /** Football tree nodes that also count for basketball (football on; see hoops/tree.ts). */
  linked?: string[];
  /** School tree, for schools whose basketball keeps its own books (see hoops/tree.ts). */
  tree?: import('../school-tree').SchoolTree;
  /** Practice or strength project under way, and the season it opens. */
  project?: { kind: HProjectKind; cost: number; finish: number };
};

export type Hoops = {
  /** The user's school for basketball (a basketball-only school when football is off). */
  user: string;
  schools: HSchoolState[];
  mbb?: HSportState;
  /** Share of the NIL collective the user gives each sport, in percent; the rest is football. */
  split?: Partial<Record<'football' | HSport, number>>;
  /** Season records of a sport the dynasty dropped, kept for the department history. */
  past?: Partial<Record<HSport, HSeasonRecord[]>>;
};
