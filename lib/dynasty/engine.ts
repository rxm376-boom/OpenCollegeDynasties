import {
  deliverScheduleMail,
  handleScheduleInvitation,
  resolveScheduleMail,
  type ScheduleInvitation,
} from './scheduling-invitations';
import type { PlayerAppearance } from './player-appearance';
import {
  grade,
  gradeValue,
  isGrade,
  CROSS_DIVISION_ANCHORS,
  CROSS_DIVISION_FBS_EDGE,
  ratingWinProbability,
  rivalryWinProbability,
} from './grades';
export { grade, gradeValue, isGrade, GRADE_OPTIONS } from './grades';
import * as FB from './football';
import * as LFG from './live/football-game';
import { jerseyNumber as jerseyOf, rosterNumbersFor, sideOf } from './portraits';
import * as CAL from './calendar';
import * as STOP from './stops';
import * as HPRO from './hoops/program';
import * as HO from './hoops';
import * as HOA from './hoops/actions';
import type { Hoops, HSport } from './hoops/types';
import * as HLIVE from './hoops/live';
import { restoreBasketballStyles } from './hoops/player-styles';
import { baseRoster as baseHoopsRoster, conferencesFor as hoopsConferences } from './hoops/season';
import { teamRatings } from './team-ratings';
import type { LiveRecord } from './live/hoops-record';
import type { Start } from './live/online';
import * as LR from './league-rules';
import { randomName } from './names';
import { setCustomColors, schoolColors } from './school-colors';
import * as UNI from './universe';
export {
  parseUniverse,
  validateUniverse,
  universeOf,
  conferenceName as activeConferenceName,
  UNIVERSE_FORMAT,
  BASE_YEAR,
  withAlignment,
  alignmentOf,
  fileKey,
  initialsOf,
  missingSchools,
  schoolLevel,
} from './universe';
export type {
  UniverseFile,
  Universe,
  SchoolIdentity,
  AlignmentEntry,
  FoundedSchool,
  FoundingPlan,
} from './universe';
import { HOOPS_FACT, POWER as HOOPS_POWER, schoolFact as HOOPS_SCHOOL } from './hoops/data';
import * as SC from './schemes';
export {
  conceptFamiliarity,
  FOOTBALL_BASELINE,
  FOOTBALL_PLAYS,
  FOOTBALL_DEFENSE,
  startMatch,
  stepMatch,
  simulateMatch,
  matchBox,
  teamTotal,
} from './football';
export type { Match, PlayEvent } from './football';
export {
  OFFENSE_SYSTEMS,
  offenseFor,
  DEFENSE_SYSTEMS,
  teamScheme,
  schemeFit,
  systemLabel,
  coachBackground,
} from './schemes';
import * as ST from './statistics';
import * as PS from './postseason';
import * as DIV from './divisions';
import * as FCS from './fcs';
export {
  HISTORY_BASELINE,
  GAME_STAT_BASELINE,
  STAT_KEYS,
  STAT_LABELS,
  RECORD_STATS,
  stat,
  points,
  boxTotals,
  seasonStats,
  careerStats,
  careerTotal,
  recordLeaders,
  recordStanding,
} from './statistics';
export type { Stat, Scope, Vector, Line, GameBox, Statistics, Leader } from './statistics';
import { initializePhysicals } from './physicals';
import * as PH from './physicals';
export { PHYSICAL_BASELINE, formatHeight, formatSize, physicalRange } from './physicals';
export { footballClass } from './classes';
import * as C from './conferences';
import * as COMM from './commissioner';
import * as OFFICE from './office';
import * as MK from './market';
import * as CMTE from './committee';
import * as CV from './conference-votes';
import * as ERA from './era';
export {
  defaultConferencePolicy,
  policy as conferencePolicy,
  STRATEGIES,
  strategicFit,
  membershipAssessment,
  applicationAssessment,
  conferenceAgenda,
  schoolMoveValue,
} from './conferences';
import * as P from './program';
import * as RT from './ratings';
export {
  FOOTBALL_RATINGS,
  RATING_LABELS as FOOTBALL_RATING_LABELS,
  RATING_COUNT as FOOTBALL_RATING_COUNT,
  R as FR,
  keyRatings,
  weightsOf,
  overall as footballOverall,
} from './ratings';
export {
  staffProfile,
  playerIdentity,
  FOOTBALL_POSITIONS,
  DEV_TRAITS,
  devTrait,
  unitCoach,
  DEV_LABELS,
  targetAssessment,
  decisionQueue,
  recruitingFit,
  explainChoice,
  seasonOutlook,
  seasonSummary,
} from './program';
import {
  checkNextSeasonRules,
  validateRules,
  earlySigningWeek,
  type ScheduleLock,
  type ScheduleRules,
} from './schedule-rules';
import { publishFootballContracts } from './football-contracts';
import { settleScheduleGuarantee, settleSeasonGuarantees } from './scheduling-money';
import * as GD from './game-days';
export { scheduleConfig, validateRules, SEASON_GAMES, SEASON_WEEKS } from './schedule-rules';
import {
  develop,
  validateAlignment,
  rosterPlan,
  rosterStatus,
  type DevelopmentReport,
} from './planning';
export { rosterPlan, rosterStatus, developmentOutlook, validateAlignment } from './planning';
import competition from './competition';
import * as M from './management';
import * as R from './recruiting';
import * as X from './matchups';
import * as TV from './media';
import * as H from './heritage';
import * as PED from './pedigree';
import * as SEL from './selection';
import * as REL from './relations';
import { signingReport, type SigningReport } from './experience';
import { forget, memo, memoScope } from './memo';
import { expandWorld } from './save-format';
export type { SigningReport, SigningDecision } from './experience';
export { previewDecision } from './decisions';
export {
  audience,
  audienceGrades,
  mediaInventory,
  mediaProposals,
  annualPayout,
  contractPayouts,
  movePreview,
  joinPreview,
  packageValue,
  updateAudience,
  MEDIA_BASELINE,
  intrinsicViewers,
  distributePool,
  mediaQuote,
  proposalPayout,
} from './media';
export {
  matchup,
  gateRevenue,
  rivals,
  isRivalry,
  borderingStates,
  geographicFit,
  recruitingTraits,
  recruitingContext,
} from './matchups';
export {
  recruitingSummary,
  fitBreakdown,
  preferenceValues,
  importantFactors,
  FACTOR_LABELS,
  classStats,
  recruitEvaluation,
  recruitGrade,
  formatRating,
  incomingClass,
  HISTORICAL_BASELINE,
} from './recruiting';
import { validateSnapshot } from './schema.mjs';
export {
  financialBidRoom,
  openBooks,
  finance,
  revenueShareCap,
  HOOPS_SCHOOL_SHARE,
  hoopsShare,
  shareRoom,
  collectiveIncome,
  gameRevenues,
  projectQuote,
  budgetOutlook,
  departmentBudget,
  projectAvailable,
  PROJECT_KINDS,
  PROJECT_LABELS,
  depth,
  evaluation,
  strategy,
  invitation,
} from './management';
import reference from './data.json';
import { appearances } from './appearances';
import * as DRAFT from './draft';
import * as STAFF from './staff';
export {
  staffOf,
  coordinatorImpact,
  market as coachingMarket,
  hireTerms,
  hireScenario,
  extensionTerms,
  jobAppeal,
  hotCoach,
  staffCosts,
  supportOf,
  ROLE_LABELS,
  SUPPORT_LEVELS,
  SUPPORT_COSTS,
} from './staff';
export type { Coach, CoachRole } from './staff';
export type { ProjectKind } from './management';
import * as VIS from './visits';
import * as FANS from './fans';
import * as AG from './agenda';
import * as TREE from './school-tree';
import * as DEPT from './department';
import * as V from './venue';
import * as VB from './venue-build';
export { fanReport, sponsorOffer } from './fans';
export { agendaReport, REWARD as ASK_REWARD } from './agenda';
export { facilityWear, developmentUpkeep } from './management';
export { coordinatorInterest } from './staff';
export type { FanSeason } from './fans';
export {
  BRANCHES as TREE_BRANCHES,
  NODES as TREE_NODES,
  TIER_SHARES,
  summary as treeSummary,
  blocked as treeBlocked,
  price as treePrice,
  refundSet as treeRefundSet,
  refundValue as treeRefundValue,
  collective as collectiveMoney,
  node as treeNode,
} from './school-tree';
export type { SchoolTree, TreeNode, Branch as TreeBranch } from './school-tree';
import * as PORTAL from './portal';
import * as EDITOR from './player-editor';
import * as DROP from './drop-in';
export { dropInSummary } from './drop-in';
import * as TR from './treasury';
import * as HED from './hoops/editor';
import * as DM from './det-math';
import * as PAY from './player-pay';
export { suggestedRaise } from './player-pay';
export {
  applyPatch as previewPlayerEdit,
  applyRecruitPatch as previewRecruitEdit,
  recruitOverall,
} from './player-editor';
export type { PlayerPatch } from './player-editor';
export type { DevTrait } from './program';
export {
  PORTRAIT_PARTS,
  SKIN_TONES,
  HAIR_COLORS,
  defaultLook,
  lookOf,
  lookArray,
  build as portraitBuild,
  jerseyNumber,
} from './portraits';
export type { Look, PortraitPart } from './portraits';
export {
  portalRisk,
  portalWatch,
  promisesUsed,
  promiseRole,
  minimumRaise,
  raiseRoom,
  raiseYears,
  retentionOpen,
  retentionStage,
  marketPay,
  PROMISES,
  ROLE_LABELS as PORTAL_ROLE_LABELS,
} from './portal';
export type { PortalRisk, PortalRole } from './portal';
export {
  visitOption,
  visitSlots,
  visitsUsed,
  visitWith,
  visitBonus,
  standing as recruitStanding,
  standingText,
  seenOffers,
  rankedOffers,
  VISIT_LABELS,
  VISIT_COSTS,
} from './visits';
export type { Visit, VisitKind } from './visits';
export {
  draftSummary,
  schoolPicks,
  pickLabel,
  projection as draftProjection,
  PER_ROUND,
} from './draft';

/** A school's facts in the active universe; `logo` is the file's logo or the game's badge. */
export type SchoolFact = (typeof reference.schools)[number] & {
  logo: string;
  nickname?: string;
  custom?: boolean;
};
export const DATA = reference as unknown as Omit<typeof reference, 'schools'> & {
  schools: SchoolFact[];
};
export const RULE_VERSION = 1;
export const uid = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Date.now().toString(36) +
      '-' +
      Math.random().toString(36).slice(2) +
      '-' +
      Math.random().toString(36).slice(2);
export const ROSTER_LIMIT = DIV.FBS_ROSTER_LIMIT;
export const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'];
/** How the market values each position, relative to a running back. */
export const POSITION_PAY: Record<string, number> = {
  QB: 5,
  RB: 1,
  WR: 1.4,
  TE: 0.8,
  OL: 1.2,
  DL: 1.4,
  LB: 0.9,
  CB: 1.3,
  S: 0.9,
  K: 0.25,
  P: 0.2,
};
const MIX = [4, 6, 12, 5, 15, 13, 9, 10, 7, 2, 2];
/** The school's position mix: 105 places, or 63 at an FCS program. */
const mixOf = (w: World, name: string) => DIV.mixFor(DIV.rosterLimitOf(w, name));
/** The smallest roster a school takes into a season. */
export const floorOf = (w: World, name: string) =>
  DIV.isFcsNow(w, name)
    ? Math.round((ROSTER_FLOOR * DIV.FCS_ROSTER_LIMIT) / ROSTER_LIMIT)
    : ROSTER_FLOOR;
/** A term in years, singular when it is one. */
export const yearsLabel = (n: number) => n + (n === 1 ? ' year' : ' years');
export const money = (n: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n);
/** An offer's amount to the dollar ($1,550,000): offers are never rounded on screen. */
export const exactMoney = (n: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Math.round(n));
const cap = (x: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Where long offseason steps report what they are doing (the Web Worker posts it to the page).
 * `share` is how far along the step is, 0–1, when known. */
let progressFn: ((text: string, share?: number) => void) | null = null;
export function onProgress(fn: ((text: string, share?: number) => void) | null) {
  progressFn = fn;
}
const progress = (text: string, share?: number) => progressFn?.(text, share);
export const progressText = progress;
const hash = (s: string) => competition.hash(s) as number;
export const seeded = (s: string) => competition.rng(s) as () => number;
export type Attributes = {
  coaching: number;
  development: number;
  appeal: number;
  facilities: number;
  resources: number;
  academics?: number;
  recentSuccess?: number;
  tradition?: number;
};
export type Conference = {
  governance?: C.ConferencePolicy;
  color?: string;
  logo?: string;
  id: string;
  name: string;
  tier: string;
  teams: string[];
  groups?: { id: string; name: string; teams: string[] }[];
  media?: number;
  mediaEnd?: number;
  tv?: TV.TVContract;
  /** The networks' price for its rights this market (media.ts marketValue). */
  quote?: { key: string; value: number };
  treasury?: number;
  /** The conference office, for the conference a commissioner runs. */
  office?: OFFICE.Office;
  /** Its members' vote on a football title game (athletic director mode). Unset, the
   * conference makes its own call each season (see PS.hostsTitleGame). */
  titleGame?: boolean;
};
export type Offer = { school: string; amount: number; years: number };
export type Player = {
  height?: number;
  weight?: number;
  physicalAge?: number;
  physicalGrowth?: number;
  /** Grew an inch in college (physique.ts): it happens once at most. */
  grew?: boolean;
  physicalRole?: string;
  physicalVersion?: string;
  hometown?: string;
  entryStars?: number;
  entryRating?: number;
  id: string;
  name: string;
  position: string;
  state: string;
  school: string;
  origin?: string;
  year: number;
  played: number;
  redshirted: boolean;
  /** Times this player has moved schools through the portal. */
  transfers?: number;
  redshirt: boolean;
  /** Every football rating (ratings.ts), 1–99: the truth about the player. */
  ratings: number[];
  /** His overall: his position's blend of his ratings, set only with them (RT.setRatings). */
  ability: number;
  potential: number;
  salary: number;
  end: number;
  growth: number;
  /** Training focus: the rating (one his position counts) his development leans toward. */
  focus?: number;
  /** Games started this season. */
  starts?: number;
  /** Ejected for targeting in the second half of his last game: he sits the first half of his
   *  next one (NCAA). */
  sitsHalf?: boolean;
  /** Season in which the school promised this player a bigger role to keep him. */
  promised?: number;
  /** The promise before `promised`, so renewing a broken promise does not erase it. */
  promisedBefore?: number;
  /** Season in which the school gave this player a retention raise. */
  raised?: number;
  /** The 3D preset overrides the look derived from the player ID. */
  appearance?: PlayerAppearance;
  /** Drawn portrait parts from older saves. */
  look?: number[];
  /** Jersey number chosen in the player editor; otherwise assigned by position. */
  number?: number;
  /** Development trait set in the player editor; otherwise derived from id and potential. */
  dev?: 'normal' | 'impact' | 'star' | 'elite';
  /** Games appeared in this season (play-by-play engine), for the four-game redshirt rule. */
  games?: number;
};
export type Preferences = {
  money: number;
  geography: 'home' | 'away' | 'region' | 'national';
  region: string;
  conference: string;
  duration: 'security' | 'flexibility';
  prestige: number;
  tier?: 'power' | 'non-power' | 'any';
  favorite?: string;
  factors?: R.PlayerValues;
};
export type Recruit = {
  physicalVersion?: string;
  hometown?: string;
  height?: number;
  weight?: number;
  physicalAge?: number;
  physicalGrowth?: number;
  physicalRole?: string;
  /** Every football rating (ratings.ts), 1–99; a transfer's are his player record's. */
  ratings: number[];
  id: string;
  name: string;
  position: string;
  state: string;
  rating: number;
  potential: number;
  stars: number;
  rank: number;
  positionRank: number;
  stateRank: number;
  preferences: Preferences;
  offers: Offer[];
  commitment: string | null;
  status: 'open' | 'signed';
  early: boolean;
  origin?: string;
  player?: Player;
  /** Cut by his school: his deal was paid out, he is off its roster and only other schools
   * can sign him. */
  cut?: boolean;
  fee: number;
  interest: string[];
  visits?: VIS.Visit[];
  /** Editor overrides carried to the player at enrollment: trait and look. */
  dev?: P.DevTrait;
  appearance?: PlayerAppearance;
  look?: number[];
};
export type School = {
  program?: P.Program;
  audience?: TV.Audience;
  name: string;
  attributes: Attributes;
  coach: {
    id?: string;
    name: string;
    salary: number;
    end: number;
    style?: 'recruiter' | 'developer' | 'balanced';
  };
  cash: number;
  nil: number;
  ticket: number;
  /** The Football Stadium, zone by zone (venue.ts). */
  venue: V.Venue;
  project: null | {
    kind: M.ProjectKind;
    cost: number;
    finish: number;
    gain?: number;
    /** What a donor campaign covered. */
    donors?: number;
  };
  sponsor?: { annual: number; end: number };
  /** Loans and the athletics endowment (see treasury.ts). */
  treasury?: TR.Treasury;
  /** Strength and nutrition facility level, 0–3 (physique.ts). */
  strength?: number;
  /** Support departments, 0–3; level 1 is the standard staff included in operations. */
  support?: { recruiting: number; performance: number };
  lastMove?: number;
  /** School tree points and unlocked nodes. */
  tree?: TREE.SchoolTree;
  /** Fan support history, judged against expectations. */
  fans?: FANS.Fans;
  /** This season's booster and fan asks. */
  agenda?: AG.Agenda;
  /** Coaches hired away from this school to bigger jobs. */
  coachingTree?: { year: number; name: string; role: string; to: string; toRole: string }[];
  /** Traditions once the AD has changed them; otherwise the school's defaults. */
  traditions?: H.TraditionState;
  ledger: { year: number; label: string; amount: number }[];
};
export type Game = {
  scheduleInviteId?: string;
  pinned?: boolean;
  locked?: boolean;
  protectedWeek?: number;
  id: string;
  home: string;
  away: string;
  week: number;
  kind: string;
  winner: string | null;
  homeScore?: number;
  awayScore?: number;
  ticketPrice?: number;
  gate?: X.GateReceipt;
  telecast?: TV.Telecast;
  tvSlot?: string;
  neutral?: boolean;
  /** Day of the game's week, from Monday (0); a game without one is on Saturday. */
  day?: number;
};
export type Phase =
  | 'regular'
  | 'early'
  | 'championship'
  | 'playoff'
  | 'departures'
  | 'transfers'
  | 'development'
  | 'final'
  | 'review';
export type World = {
  scheduleInvites?: ScheduleInvitation[];
  /** Sports this dynasty plays; absent means football only. */
  sports?: CAL.Sport[];
  /** FCS football: present when the universe includes the FCS schools (see fcs.ts). */
  fcs?: FCS.FcsSeason;
  /** The current calendar week, for dynasties that step by week (any sport besides football). */
  calendar?: {
    year: number;
    week: number;
    /** Day of the week the calendar stands on, 1 Tuesday to 6 Sunday: every game before it has
     * been played. Absent on Monday, the start of a week. */
    day?: number;
  };
  /** Basketball (see hoops/). */
  hoops?: Hoops;
  /** Each division's opening average facilities and development: the national standard those
   * grades are measured against (see holdStandards). */
  standards?: Record<DIV.Division, Standards>;
  /** Team Builder schools in this universe (see activateSchools). */
  customSchools?: CustomSchool[];
  /** The imported school base, when the dynasty doesn't use the generic schools (universe.ts). */
  universe?: UNI.Universe;
  football?: SC.FootballSystems;
  statistics?: ST.Statistics;
  membership?: C.MembershipState;
  rankings?: PS.Rankings;
  postseason?: PS.Postseason;
  developmentReport?: DevelopmentReport;
  signingDay?: SigningReport;
  rivalryOverrides?: { a: string; b: string; enabled: boolean }[];
  /** Staff suggestions each school declined this year (recruit and player ids); cleared each season. */
  staffDeclined?: Record<string, string[]>;
  /** People's schools that turned the walk-on fill off: the staff adds only enough walk-ons to
   * put a team on the field. */
  noWalkOns?: string[];
  /** Rivalry series, program season lines, coaching tenures and halls of fame. */
  heritage?: H.Heritage;
  /** Standing with CPU athletic directors and commissioners (see relations.ts). */
  relations?: REL.Relations;
  /** Each conference's seasons in every sport: titles, berths and wins (see pedigree.ts). */
  pedigree?: PED.Pedigree;
  settings?: M.Settings;
  alumni?: M.Alumni[];
  events?: { revision: number; year: number; week: number; phase: Phase; type: string }[];
  lineage?: { parent: string | null; created: number };
  drafts?: DRAFT.Draft[];
  coaching?: STAFF.Coaching;
  /** Commissioner dynasty: the player runs this conference; see commissioner.ts. */
  commissioner?: COMM.Commissioner;
  /** The national committee's proposals, in a commissioner dynasty. */
  committee?: CMTE.Committee;
  /** An athletic director's conference votes (conference-votes.ts). */
  conferenceBallots?: CV.ConferenceBallot[];
  /** Online league: every member's school is human-controlled; see league.ts. */
  league?: {
    id: string;
    humans: string[];
    /** Members' basketball-only schools (football off). */
    hoopsHumans?: string[];
    /** Commissioner league: conferences run by members. */
    commissioners?: string[];
    /** Football off: the basketball conference each member's office runs, by football stand-in
     * conference id (each member's seat is 'conf:h:<short>'). */
    hoopsOffices?: Record<string, string>;
    /** An open proposal to change the league's sports, and who agreed (see department.ts). */
    sportsVote?: { sports: CAL.Sport[]; yes: string[] };
    boards: Record<string, string[]>;
    reports: Record<string, { signingDay?: SigningReport; developmentReport?: DevelopmentReport }>;
    /** The host's seat: a school, or 'conf:<id>' in a commissioner league. */
    host?: string;
    /** The date (absolute week) the host asked the league to stop at. */
    stopAt?: number;
    /** Members who submitted through to their next decision: they stay submitted until one. */
    through?: string[];
  };
  version: number;
  id: string;
  name: string;
  user: string;
  year: number;
  week: number;
  phase: Phase;
  seed: string;
  revision: number;
  conferences: Conference[];
  schools: School[];
  players: Player[];
  recruits: Recruit[];
  transfers: Recruit[];
  /** Players cut outside the transfer window, off every roster until the next portal opens. */
  cuts?: Player[];
  season: {
    mediaSettlement?: TV.MediaSettlement;
    games: Game[];
    config: Record<string, unknown>;
    conferences: Conference[];
    [k: string]: unknown;
  };
  field: string[];
  picks: Record<string, { winner: string; pair: string }>;
  history: ({
    year: number;
    champion: string;
    record: string;
    classRank: number;
    records?: M.AnnualRecord[];
    games?: Game[];
    field?: string[];
    picks?: World['picks'];
    classSummary?: { school: string; count: number; score: number }[];
    fcs?: FCS.FcsHistory;
  } & PS.HistoryPostseason)[];
  /** `school` marks an item about one school's program, so other schools don't read it as theirs. */
  /** `school` marks news about one school's program; `conference` news for one office. */
  news: {
    id: string;
    year: number;
    title: string;
    detail: string;
    school?: string;
    conference?: string;
  }[];
  board: string[];
  rosterLimit: number;
  lastEarly: number;
  createdAt: number;
};
export type Action = { type: string; [key: string]: unknown };
// Hand-authored US baseline. This is not an imported or licensed 247Sports dataset.
const STATE_WEIGHTS: Record<string, number> = {
  TX: 155,
  FL: 135,
  CA: 100,
  GA: 85,
  OH: 48,
  AL: 43,
  LA: 43,
  NC: 43,
  VA: 32,
  PA: 32,
  MI: 30,
  IL: 29,
  SC: 28,
  TN: 28,
  MS: 27,
  MD: 26,
  NJ: 25,
  AZ: 23,
  MO: 22,
  OK: 20,
  IN: 19,
  WA: 18,
  KY: 17,
  AR: 15,
  UT: 14,
  CO: 13,
  KS: 11,
  WI: 10,
  OR: 10,
  IA: 9,
  MN: 9,
  NV: 9,
  HI: 7,
  MA: 6,
  CT: 5,
  NE: 5,
  NM: 4,
  ID: 4,
  WV: 4,
  DC: 4,
  DE: 3,
  NH: 2,
  ME: 2,
  MT: 2,
  ND: 2,
  SD: 2,
  RI: 1,
  VT: 1,
  WY: 1,
  AK: 1,
};
export const region = (s: string) =>
  'FL GA AL MS LA SC NC TN KY VA WV'.split(' ').includes(s)
    ? 'Southeast'
    : 'TX OK AR NM'.split(' ').includes(s)
      ? 'South Central'
      : 'CA OR WA AZ NV UT CO HI AK ID MT WY'.split(' ').includes(s)
        ? 'West'
        : 'OH MI IN IL WI MN IA MO KS NE ND SD'.split(' ').includes(s)
          ? 'Midwest'
          : 'Northeast';
export { randomName };
const choose = <T>(a: T[], r: () => number) => a[Math.floor(r() * a.length)];
function state(r: () => number) {
  let n = r() * Object.values(STATE_WEIGHTS).reduce((a, b) => a + b, 0);
  for (const [s, w] of Object.entries(STATE_WEIGHTS)) {
    n -= w;
    if (n <= 0) return s;
  }
  return 'TX';
}
const factIndex = new Map(DATA.schools.map((s) => [s.name, s]));
export const schoolFact = (name: string) => factIndex.get(name)!;

/**
 * School editing: the school you pick can be renamed, recolored, moved to another city or given
 * a different starting grade. It keeps its conference seat, market, stadium, campus and finances,
 * and its logo unless it is renamed. `replaces` is the school's id (its generic name).
 * The active universe swaps that entry in DATA.schools, so every school list and lookup sees
 * the custom school; `originOf` maps it back to the school id for sourced baselines.
 */
export type CustomSchool = {
  replaces: string;
  name: string;
  nickname?: string;
  city?: string;
  primary: string;
  secondary: string;
  grade?: string;
};
const ORIGINAL_SCHOOLS = [...DATA.schools],
  ORIGINAL_NAMES = new Set(ORIGINAL_SCHOOLS.map((s) => s.name));
// The default universe is FBS only; dynasties with FCS football switch it with activateSchools.
DATA.schools.splice(
  0,
  DATA.schools.length,
  ...ORIGINAL_SCHOOLS.filter((f) => f.division !== 'FCS'),
);
let activeUniverse = '';
/** The school id (generic name) behind a name in the active universe. */
export const originOf = UNI.origin;
/** A school id's name in the active universe. */
export const activeName = UNI.active;
export const conferenceOrigin = UNI.conferenceOrigin;
/** A school's football division in the full data ('FBS' or 'FCS'), or undefined. */
export const footballDivision = (name: string) => {
  const id = originOf(name),
    f = ORIGINAL_SCHOOLS.find((x) => x.name === id);
  if (!f) {
    const x = UNI.foundedSchools().find((x) => x.id === id);
    return x ? (x.division ?? 'FCS') : undefined;
  }
  return f.division === 'FCS' ? 'FCS' : 'FBS';
};
/** True for a school the player founded. */
export const isFoundedSchool = (name: string) =>
  UNI.foundedSchools().some((x) => x.id === originOf(name));
const median = (xs: number[]) => {
  const s = xs.filter((x) => x > 0).sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] || 0;
};
const FCS_REVENUE = median(
  ORIGINAL_SCHOOLS.filter((f) => f.division === 'FCS').map((f) => f.athleticsRevenue || 0),
);
const ALL_REVENUE = median(ORIGINAL_SCHOOLS.map((f) => f.athleticsRevenue || 0));
/** The middle of a real figure among the schools of each grade: a grade sets a school's level,
 * and its own money places it within that level. */
const middleByGrade = (figure: (f: SchoolFact) => number) => {
  const by = new Map<string, number[]>();
  for (const f of ORIGINAL_SCHOOLS) by.set(f.grade, [...(by.get(f.grade) ?? []), figure(f)]);
  return new Map([...by].map(([g, xs]) => [g, median(xs)]));
};
const athleticsMoney = (f: SchoolFact) => f.athleticsRevenue || 0,
  footballMoney = (f: SchoolFact) => f.footballRevenue || 0,
  REVENUE_BY_GRADE = middleByGrade(athleticsMoney),
  FOOTBALL_BY_GRADE = middleByGrade(footballMoney);
/** Rating points a real figure adds over its division's middle school: 4.5 for twice the
 * middle, minus 4.5 for half, at most 10 either way; nothing when the figure is unknown. */
const realLift = (value: number, middle: number) =>
  value > 0 && middle > 0 ? cap(Math.round(15 * DM.log10(value / middle)), -10, 10) : 0;
/** What a school's real athletics budget adds to its starting facilities: money builds them. */
export const facilitiesLift = (name: string) => {
  const f = schoolFact(name);
  return f ? realLift(athleticsMoney(f), REVENUE_BY_GRADE.get(f.grade) ?? 0) : 0;
};
/** What a school's real football revenue (tickets, donations: its fans' money) adds to its
 * starting fan support. */
export const fanSupportLift = (name: string) => {
  const f = schoolFact(name);
  return f ? realLift(footballMoney(f), FOOTBALL_BY_GRADE.get(f.grade) ?? 0) : 0;
};
/** What a founding plan gives a new school: budget share of the FCS median, stadium, size. */
export const FOUNDING_PLANS = {
  community: { budget: 0.4, stadium: 3500, enrollment: 2500, endowment: 15e6, grade: 'D-' },
  boosters: { budget: 0.75, stadium: 7000, enrollment: 4500, endowment: 60e6, grade: 'D' },
} as const;
/**
 * How big a place's market is, from the money of the nearest college programs: 0.75 for a small
 * town up to 1.3 for a big city.
 */
export function foundingMarket(lat: number, lon: number) {
  const near = ORIGINAL_SCHOOLS.map((f) => ({
    f,
    d: DM.pow(f.latitude - lat, 2) + DM.pow((f.longitude - lon) * DM.cos((lat * Math.PI) / 180), 2),
  }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 4)
    .map((x) => x.f.athleticsRevenue || 0)
    .filter((x) => x > 0);
  const avg = near.reduce((a, b) => a + b, 0) / (near.length || 1);
  return Math.max(0.75, Math.min(1.3, ALL_REVENUE ? avg / ALL_REVENUE : 1));
}
/** A founded school's starting budget: always below the FCS average. */
export function foundingBudget(plan: UNI.FoundingPlan, lat: number, lon: number) {
  return (
    Math.round((FCS_REVENUE * FOUNDING_PLANS[plan].budget * foundingMarket(lat, lon)) / 1e5) * 1e5
  );
}
/**
 * What a spot on the map offers a new school: the nearest town to name it after, and the FCS
 * football and basketball conferences closest to it, nearest first.
 */
export function foundingOptions(
  lat: number,
  lon: number,
  state: string,
  conferences: Conference[] = alignments(true),
) {
  const at: [number, number] = [lat, lon],
    away = (la?: number, lo?: number) => (la && lo ? X.miles(at, [la, lo]) : Infinity),
    near = ORIGINAL_SCHOOLS.map((f) => ({ f, d: away(f.latitude, f.longitude) })).sort(
      (a, b) => a.d - b.d,
    ),
    home = near.find((x) => x.f.state === state) ?? near[0],
    mean = (xs: number[]) => {
      const ok = xs.filter((x) => x < Infinity);
      return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : Infinity;
    };
  // Basketball goes with football: a school plays basketball in the league that shares its FCS
  // conference's name. The few FCS conferences without one (their members play basketball all
  // over) send it to the nearest basketball league outside the power conferences.
  const fullName = (c: (typeof UNI.HOOPS_CONFERENCE_LIST)[number]) => {
      const id = UNI.currentUniverse()?.conferences[c.short];
      return id ? id.fullName || id.name : c.name;
    },
    nearestLeague = UNI.HOOPS_CONFERENCE_LIST.filter((c) => !HOOPS_POWER.has(c.id))
      .map((c) => ({
        c,
        d: mean(c.teams.map((t) => HOOPS_FACT(t)).map((f) => away(f?.lat, f?.lon))),
      }))
      .sort((a, b) => a.d - b.d)[0]?.c;
  const conferencesNear = conferences
    .filter((c) => DIV.isFcsTier(c.tier))
    .flatMap((c) => {
      const same = UNI.HOOPS_CONFERENCE_LIST.find((h) => h.short === UNI.conferenceOrigin(c.name)),
        league = same ?? nearestLeague;
      if (!league) return [];
      return [
        {
          /** The conference's name on the alignment board. */
          name: c.name,
          /** Its full name, the same one its basketball league goes by. */
          label: same ? fullName(same) : c.name,
          teams: c.teams.length,
          hoops: { id: league.short, name: fullName(league), teams: league.teams.length },
          miles: Math.round(
            mean(c.teams.map((t) => schoolFact(t)).map((f) => away(f?.latitude, f?.longitude))),
          ),
        },
      ];
    })
    .sort((a, b) => a.miles - b.miles)
    .slice(0, 6);
  return {
    city: home?.f.city ?? '',
    state,
    conferences: conferencesNear,
    budget: {
      community: foundingBudget('community', lat, lon),
      boosters: foundingBudget('boosters', lat, lon),
    },
  };
}
/**
 * A universe file with a newly founded school in it. `conference` is the football conference it
 * joins, by its name in the active universe; `conferences`, when given, is the alignment to save
 * with the school added (setup's map as the player has it).
 */
export function foundSchool(
  file: UNI.UniverseFile | undefined,
  school: Omit<UNI.FoundedSchool, 'conference'>,
  conference: string,
  conferences?: Conference[],
): UNI.UniverseFile {
  const generic = UNI.conferenceOrigin(conference),
    founded: UNI.FoundedSchool = {
      ...school,
      conference: UNI.FOUNDING_CONFERENCES.includes(generic)
        ? generic
        : UNI.FOUNDING_CONFERENCES[0],
    },
    alignment = conferences
      ? UNI.alignmentOf(
          conferences.map((c) =>
            c.name === conference ? { ...c, teams: [...c.teams, school.id] } : c,
          ),
        )
      : file?.alignment?.map((c) =>
          UNI.conferenceName(c.name) === conference ? { ...c, teams: [...c.teams, school.id] } : c,
        );
  return UNI.validateUniverse({
    ...(file ?? {
      format: UNI.UNIVERSE_FORMAT,
      name: school.id + ' universe',
      year: UNI.BASE_YEAR,
      schools: [],
    }),
    founded: [...(file?.founded ?? []), founded],
    ...(alignment ? { alignment } : {}),
  });
}
/**
 * What a school new to a conference starts with when nothing else sets it: the middle of the
 * conference's members in the game's own map (grade, enrollment, money and stadium).
 */
function conferenceTypical(division: 'FBS' | 'FCS', conference: string) {
  const map = (division === 'FBS' ? DATA.alignments.original : DATA.alignments.fcs) as Record<
      string,
      string[]
    >,
    ids = new Set(map[conference] ?? []),
    members = ORIGINAL_SCHOOLS.filter((f) => ids.has(f.name)),
    mid = (k: keyof (typeof ORIGINAL_SCHOOLS)[number]) =>
      median(members.map((f) => Number(f[k]) || 0));
  return {
    grade: grade(median(members.map((f) => gradeValue(f.grade)))),
    enrollment: mid('enrollment'),
    endowment: mid('endowment'),
    athleticsRevenue: mid('athleticsRevenue'),
    athleticsExpenses: mid('athleticsExpenses'),
    footballRevenue: mid('footballRevenue'),
    footballExpenses: mid('footballExpenses'),
    stadiumCapacity: mid('stadiumCapacity') || (division === 'FBS' ? 40000 : 12000),
  };
}
/** A school new to the game as the game's school facts. */
function foundedFact(f: UNI.FoundedSchool) {
  const division = f.division ?? 'FCS',
    base = f.plan ? plannedFact(f, f.plan) : conferenceTypical(division, f.conference),
    fact = {
      name: f.id,
      institution: f.id,
      city: f.city,
      state: f.state,
      latitude: f.lat,
      longitude: f.lon,
      control: 'Public',
      footballParticipants: division === 'FBS' ? 110 : 70,
      ...base,
      division,
      logo: f.logo || customLogo({ name: f.id, primary: f.primary, secondary: f.secondary }),
      nickname: f.nickname,
      founded: true,
    } as unknown as (typeof ORIGINAL_SCHOOLS)[number];
  return { ...fact, ...profileFacts(fact, f) } as typeof fact;
}
/** A school the player founded on a plan: a small budget, stadium and campus. */
function plannedFact(f: UNI.FoundedSchool, p: UNI.FoundingPlan) {
  const plan = FOUNDING_PLANS[p],
    revenue = foundingBudget(p, f.lat, f.lon);
  return {
    grade: plan.grade,
    enrollment: plan.enrollment,
    endowment: plan.endowment,
    athleticsRevenue: revenue,
    athleticsExpenses: revenue,
    footballRevenue: Math.round(revenue * 0.25),
    footballExpenses: Math.round(revenue * 0.25),
    stadiumCapacity: plan.stadium,
  };
}
/** Puts new schools missing from a map into their conference (FCS ones only with the FCS). */
function placeFounded(list: Conference[], fcs: boolean) {
  const placed = new Set(list.flatMap((c) => c.teams));
  for (const f of UNI.foundedSchools()) {
    const fbs = f.division === 'FBS';
    if (placed.has(f.id) || (!fbs && !fcs)) continue;
    const name = UNI.conferenceName(f.conference),
      conf = list.find((c) => c.name === name) ?? list.find((c) => DIV.isFcsTier(c.tier) !== fbs);
    if (conf) conf.teams = [...conf.teams, f.id];
  }
  return list;
}
let customNames = new Set<string>();
export const isCustomSchool = (name: string) => customNames.has(name);
const HEX = /^#[0-9a-fA-F]{6}$/;
export function validateCustomSchool(c: CustomSchool) {
  const name = typeof c?.name === 'string' ? c.name.trim() : '';
  if (!c || !ORIGINAL_NAMES.has(c.replaces))
    throw Error('Choose the school your program replaces.');
  if (!/^[A-Za-z0-9][A-Za-z0-9 .&'()-]{1,38}[A-Za-z0-9.)]$/.test(name))
    throw Error('Name your school with 3–40 letters, numbers or spaces.');
  if (
    [...ORIGINAL_NAMES].some(
      (n) =>
        n !== c.replaces &&
        (n.toLowerCase() === name.toLowerCase() ||
          activeName(n).toLowerCase() === name.toLowerCase()),
    )
  )
    throw Error(name + ' is already a school in the game.');
  if (!HEX.test(c.primary) || !HEX.test(c.secondary)) throw Error('Pick two school colors.');
  if (c.grade !== undefined && !isGrade(c.grade)) throw Error('Choose a starting grade.');
  if ((c.nickname?.length || 0) > 30 || (c.city?.length || 0) > 40)
    throw Error('Keep the nickname and city short.');
  return { ...c, name };
}
const initials = (name: string) =>
  name
    .replace(/[^A-Za-z0-9 ]/g, '')
    .split(/\s+/)
    .filter((w) => w && !['of', 'the', 'at', 'and', 'u'].includes(w.toLowerCase()))
    .map((w) => w[0].toUpperCase())
    .join('')
    .slice(0, 3) || name.slice(0, 2).toUpperCase();
/** An original shield badge in the school's colors: every school's mark unless a file gives one. */
export function customLogo(c: Pick<CustomSchool, 'name' | 'primary' | 'secondary'>) {
  const text = initials(c.name),
    size = text.length > 2 ? 30 : 38,
    svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
      `<path d="M50 4 90 18v30c0 25-17 40-40 48C27 88 10 73 10 48V18z" fill="${c.primary}" stroke="${c.secondary}" stroke-width="6"/>` +
      `<text x="50" y="${size > 32 ? 64 : 61}" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="${size}" fill="${c.secondary}">${text}</text></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
/**
 * Any school's logo, football or basketball only: its facts' logo, else the universe file's,
 * else the game's badge on the school's colors.
 */
const logoCache = new Map<string, string>();
export function schoolLogo(name: string): string {
  const own = factIndex.get(name)?.logo;
  if (own) return own;
  const key = UNI.universeVersion() + '|' + name;
  let logo = logoCache.get(key);
  if (!logo) {
    const h = HOOPS_SCHOOL(name);
    logo =
      UNI.identityOf(name)?.logo ||
      customLogo({ name, primary: h?.color || '#555555', secondary: h?.alt || '#ffffff' });
    logoCache.set(key, logo);
  }
  return logo;
}
/**
 * Makes a universe (the imported school base, or none for the generic schools) and these custom
 * schools the active universe for every lookup. FCS schools are in it only for dynasties that
 * play FCS football (`fcs`).
 */
/**
 * The school facts a universe's profile changes: its ratings decide the grade, and its stadium,
 * budget, endowment and enrollment replace the game's figures.
 */
function profileFacts(f: (typeof ORIGINAL_SCHOOLS)[number], p?: UNI.SchoolProfile) {
  if (!p) return {};
  const out: Record<string, unknown> = {},
    own = startingEdits(p);
  if (own)
    out.grade = grade(startingRating({ ...startingAttributes(gradeValue(f.grade)), ...own }));
  if (p.capacity) out.stadiumCapacity = p.capacity;
  if (p.revenue) {
    const was = f.athleticsRevenue || p.revenue;
    out.athleticsRevenue = p.revenue;
    out.athleticsExpenses = Math.round(((f.athleticsExpenses || was) * p.revenue) / was);
  }
  if (p.endowment !== undefined) out.endowment = p.endowment;
  if (p.enrollment) out.enrollment = p.enrollment;
  return out;
}
/** The five starting attributes a universe profile sets, if any. */
function startingEdits(p?: UNI.SchoolProfile): StartingAttributes | undefined {
  const own = Object.fromEntries(
    Object.entries(p?.ratings ?? {}).filter(([k]) =>
      (STARTING_ATTRIBUTES as readonly string[]).includes(k),
    ),
  ) as StartingAttributes;
  return Object.keys(own).length ? own : undefined;
}
/**
 * A school's opening attributes: its real grade's baseline, the universe's ratings (academics and
 * program history included), then setup's edits.
 */
export function openingAttributes(
  name: string,
  edits?: StartingAttributes,
  teamGrade?: string,
): Attributes {
  const id = originOf(name),
    fact = schoolFact(name) as
      | ((typeof ORIGINAL_SCHOOLS)[number] & { custom?: boolean })
      | undefined,
    // a Team Builder school brings its own grade
    orig = fact?.custom ? fact : (ORIGINAL_SCHOOLS.find((o) => o.name === id) ?? fact),
    own = UNI.profileOf(id);
  const base = startingAttributes(gradeValue(teamGrade || orig?.grade || 'C'));
  // a grade sets the level; the school's real budget sets its facilities within it
  base.facilities = cap(base.facilities + facilitiesLift(name));
  return {
    ...base,
    ...startingEdits(own),
    ...(own?.ratings?.academics ? { academics: own.ratings.academics } : {}),
    ...(own?.ratings?.tradition ? { tradition: own.ratings.tradition } : {}),
    ...edits,
  };
}
/** A school's seven program ratings as the game has them, before any universe changes them. */
export function gameRatings(name: string): Record<UNI.ProfileRating, number> {
  const id = originOf(name),
    f = ORIGINAL_SCHOOLS.find((o) => o.name === id) ?? schoolFact(name),
    a = startingAttributes(gradeValue(f?.grade || 'C')),
    full = R.schoolAttributes({ name, attributes: a } as School);
  return { ...a, academics: full.academics!, tradition: full.tradition! };
}
/**
 * The game's starting numbers for a school with these ratings: fan support follows its appeal,
 * and a stadium without a known size follows its rating.
 */
export function profileDefaults(name: string, ratings: Partial<Record<UNI.ProfileRating, number>>) {
  const id = originOf(name),
    f = (ORIGINAL_SCHOOLS.find((o) => o.name === id) ?? schoolFact(name)) as
      | ((typeof ORIGINAL_SCHOOLS)[number] & { stadiumCapacity?: number })
      | undefined,
    fcs = f?.division === 'FCS',
    n = startingRating(ratings);
  return {
    fanSupport: ratings.appeal ?? 50,
    capacity:
      f?.stadiumCapacity ||
      Math.round(fcs ? 8000 + Math.max(0, n - 35) * 300 : 15000 + Math.max(0, n - 35) * 900),
    revenue: f?.athleticsRevenue || (fcs ? 15000000 : 40000000),
    endowment: f?.endowment || 0,
    enrollment: f?.enrollment || 10000,
  };
}
/** True when a universe or setup changed a school's starting attributes. */
const openingEdited = (name: string, edits?: StartingAttributes) =>
  !!edits || !!startingEdits(UNI.currentUniverse()?.schools[originOf(name)]);
/** Base rosters are the same in every dynasty, so the universe editor shows the real ones. */
const BASE_ROSTER = 'base-roster';
/**
 * A school's base football roster: the generated players every new dynasty starts it with before
 * a universe's roster takes their places. Starting rosters are past recruiting classes: each
 * player's entry tier follows the school's historical mix (or its grade's mix when the grade is
 * edited), then the school develops him for the seasons he has already played. This keeps
 * opening talent close to what the recruiting economy sustains.
 */
/** An FCS program rated above this signs some prospects a tier up (see baseFootballRoster). */
const FCS_LIFT_FROM = 55;
export function baseFootballRoster(
  name: string,
  fcs = schoolFact(name)?.division === 'FCS',
  a: Attributes = openingAttributes(name),
  chosen = openingEdited(name) ? grade(startingRating(a)) : schoolFact(name)?.grade || 'C',
  /** The dynasty's first season. */
  first = UNI.BASE_YEAR,
): Player[] {
  const f = schoolFact(name),
    n = startingRating(a),
    size = fcs ? DIV.FCS_ROSTER_LIMIT : ROSTER_LIMIT,
    mix = DIV.mixFor(size),
    origin = ORIGINAL_SCHOOLS.find((o) => o.name === originOf(name)) ?? f,
    edited = chosen !== origin?.grade,
    peers = edited ? gradePeers(chosen) : [],
    growthBase = P.growthBase(a.development, a.facilities),
    r = seeded(BASE_ROSTER + ':' + originOf(name)),
    fcsLift = cap((n - FCS_LIFT_FROM) / 30, 0, 1) * 0.45,
    out: Player[] = [];
  for (let k = 0; k < size; k++) {
    let z = k,
      pi = 0;
    while (z >= mix[pi]) {
      z -= mix[pi];
      pi++;
    }
    const id = `p-${hash(originOf(name))}-${k}`,
      position = POSITIONS[pi],
      year = k % 4,
      tiers = fcs
        ? PH.fcsTiers(position)
        : edited
          ? PH.pooledTiers(peers, position)
          : PH.historicalTiers(originOf(name), position),
      ar = seeded(BASE_ROSTER + ':start-ability:' + originOf(name) + ':' + k),
      drawn = PH.entryTier(id, tiers, BASE_ROSTER) || 3,
      // The FCS powers sign prospects a tier above the FCS's usual mix, so the best of the FCS
      // can beat the weaker FBS programs, as they do most seasons.
      tier =
        fcs && drawn <= 3 && seeded(BASE_ROSTER + ':fcs-lift:' + id)() < fcsLift
          ? drawn + 1
          : drawn,
      // Stronger programs signed the better prospects within each tier.
      quality = cap(((n - 40) / 55) * 0.5 + ar() * 0.5, 0, 1),
      entry = R.incomingAbility(id, tier, ar, quality);
    // Credit completed seasons using the same staff and facilities baseline as offseason growth.
    let level = entry.ability;
    for (let y = 0; y < year; y++)
      level = Math.min(entry.potential, level + Math.round(growthBase + ar() * 2.8));
    const body = PH.generatePhysical(
        { id, position, year, entryStars: tier },
        BASE_ROSTER,
        year === 0,
      ),
      p: Player = {
        id,
        name: randomName(r),
        position,
        state: r() < 0.45 && f ? f.state : state(r),
        school: name,
        year,
        played: year,
        redshirted: false,
        redshirt: false,
        ...RT.rated(
          position,
          RT.generate(BASE_ROSTER + ':ratings:' + id, position, level, body.weight, 3 - year),
        ),
        potential: entry.potential,
        salary: 0,
        // a contract never runs past the seasons the player has left
        end: first + 1 + Math.floor(r() * Math.max(1, Math.min(3, 4 - year))),
        growth: 0,
        entryStars: tier,
        entryRating: R.tierRating(tier, quality),
        ...body,
      };
    out.push(p);
  }
  const changes = UNI.currentUniverse()?.rosterEdits?.[originOf(name)]?.football;
  if (changes) {
    // Reserve all explicit jersey numbers before resolving automatic numbers. Edits should
    // replay identically even when a teammate released a number after someone else was edited.
    const jerseys = new Set<string>();
    const numbered = out.map((p, slot) => {
      const change = changes[slot];
      if (!change) return p;
      const position = change.position ?? p.position;
      let number = change.number;
      if (number !== undefined) {
        // Division changes can put two previously opposite-side players on the same side.
        // The earlier slot keeps the number; the regular allocator dresses the other player.
        const key = sideOf(position) + ':' + number;
        if (jerseys.has(key)) number = undefined;
        else jerseys.add(key);
      }
      return { ...p, position, number };
    });
    for (let slot = 0; slot < out.length; slot++) {
      const patch = changes[slot];
      if (patch)
        out[slot] = EDITOR.applyRosterPatch(numbered, first, out[slot], {
          ...patch,
          number: numbered[slot].number,
        });
    }
  }
  return out;
}
export function activateSchools(list: CustomSchool[] = [], fcs = false, universe?: UNI.Universe) {
  const key = (universe?.id ?? '') + JSON.stringify(list) + (fcs ? '+fcs' : '');
  if (key === activeUniverse) return;
  activeUniverse = key;
  const by = new Map(list.map((c) => [c.replaces, c]));
  UNI.activate(
    universe,
    list.map((c) => [c.replaces, c.name]),
  );
  customNames = new Set(list.map((c) => c.name));
  const gone = UNI.removedSchools();
  const next = ORIGINAL_SCHOOLS.filter(
    (f) => (fcs || f.division !== 'FCS') && !gone.has(f.name),
  ).map((f) => {
    const c = by.get(f.name),
      id = universe?.schools[f.name],
      name = activeName(f.name),
      colors = schoolColors(name);
    if (!c)
      return {
        ...f,
        ...profileFacts(f, id),
        name,
        institution: id ? id.name : f.institution,
        logo: id?.logo || customLogo({ name, ...colors }),
        nickname: id?.nickname ?? (HOOPS_FACT(f.name)?.mascot || ''),
      } as unknown as typeof f;
    const renamed = c.name !== (id?.name ?? f.name);
    return {
      ...f,
      ...profileFacts(f, id),
      name: c.name,
      institution: renamed ? c.name : (id?.name ?? f.institution),
      city: c.city || f.city,
      grade: c.grade || f.grade,
      logo: renamed || !id?.logo ? customLogo(c) : id.logo,
      nickname: c.nickname || '',
      custom: true,
    } as unknown as typeof f;
  });
  const founded = UNI.foundedSchools();
  next.push(...founded.filter((f) => fcs || f.division === 'FBS').map(foundedFact));
  DATA.schools.splice(0, DATA.schools.length, ...next);
  X.clearGeography();
  factIndex.clear();
  for (const f of next) factIndex.set(f.name, f);
  setCustomColors([...list, ...founded.map((f) => ({ ...f, name: f.id }))]);
}
activateSchools();
// Lookups by name run millions of times a season. Each index is checked on every hit, so
// realignment or a replaced school list simply falls through to a fresh scan.
const conferenceIndexes = new WeakMap<Conference[], Map<string, Conference>>();
export function conferenceOf(w: World, name: string) {
  let index = conferenceIndexes.get(w.conferences);
  if (!index) conferenceIndexes.set(w.conferences, (index = new Map()));
  const known = index.get(name);
  if (known && known.teams.includes(name) && w.conferences.includes(known)) return known;
  const found = w.conferences.find((c) => c.teams.includes(name));
  if (found) index.set(name, found);
  return found;
}
const schoolIndexes = new WeakMap<School[], Map<string, number>>();
export function schoolOf(w: World, name = w.user) {
  let index = schoolIndexes.get(w.schools);
  if (!index) schoolIndexes.set(w.schools, (index = new Map()));
  const at = index.get(name);
  if (at !== undefined && w.schools[at]?.name === name) return w.schools[at];
  const found = w.schools.findIndex((s) => s.name === name);
  if (found >= 0) index.set(name, found);
  return w.schools[found]!;
}
/**
 * People run the dynasty's school and, in an online league, every member's school. In a
 * commissioner dynasty the player runs a conference, so every school is the CPU's.
 */
export const isHuman = (w: World, name: string) =>
  (name === w.user && !w.commissioner) || !!w.league?.humans.includes(name);
/** The player's own school on autopilot: single player, handed to the staff. */
export const delegated = (w: World, name: string) =>
  name === w.user && !w.commissioner && !w.league && !!w.settings?.delegate;
/** Schools whose staff make the money, building and hiring calls: every CPU school, and the
 * player's school on autopilot, which runs exactly like one. */
export const staffRuns = (w: World, name: string) => !isHuman(w, name) || delegated(w, name);
export const humanSchools = (w: World) =>
  w.commissioner
    ? [...(w.league?.humans ?? [])]
    : [w.user, ...(w.league?.humans.filter((n) => n !== w.user) ?? [])];
/** Conferences a commissioner runs (the player's, or each commissioner's in a league). */
export const runsConference = (w: World, c: Conference) =>
  (!!w.commissioner && w.commissioner.conference === c.id) ||
  !!w.league?.commissioners?.includes(c.id);
/**
 * Conferences whose TV agreement people choose: a commissioner's, or one with a person's school
 * in it (that school speaks for its conference at the table).
 */
export const humanConference = (w: World, c: Conference) =>
  runsConference(w, c) || c.teams.some((n) => isHuman(w, n));
const rosterIndexes = new WeakMap<
  World,
  { source: Player[]; map: Map<string, Player[]>; at?: Map<Player, number> }
>();
export function roster(w: World, name = w.user) {
  let index = rosterIndexes.get(w);
  if (!index || index.source !== w.players) {
    const map = new Map<string, Player[]>();
    for (const p of w.players) {
      const a = map.get(p.school) || [];
      a.push(p);
      map.set(p.school, a);
    }
    index = { source: w.players, map };
    rosterIndexes.set(w, index);
  }
  return index.map.get(name) || [];
}
/** Appends a player and keeps the roster index current, so bulk signings skip full rebuilds. */
/** A walk-on the school adds: his body and ratings are drawn from his id, his ratings
 * blending to `level` for his position. */
function walkOn(w: World, base: Omit<Player, 'ratings' | 'ability'>, level: number): Player {
  const body = PH.generatePhysical(base, w.seed, true);
  return {
    ...base,
    ...RT.rated(
      base.position,
      RT.generate(
        w.seed + ':ratings:' + base.id,
        base.position,
        level,
        body.weight,
        Math.max(0, 3 - base.year),
      ),
    ),
    ...body,
  };
}
function addPlayer(w: World, p: Player) {
  w.players.push(p);
  const index = rosterIndexes.get(w);
  if (!index || index.source !== w.players) return;
  index.at?.set(p, w.players.length - 1);
  const list = index.map.get(p.school);
  if (list) list.push(p);
  else index.map.set(p.school, [p]);
}
/** Moves a player to another school and keeps the roster index current, in the same order a
 * rebuild gives, so a market full of transfers never rebuilds it once per signing. */
function moveSchool(w: World, p: Player, school: string) {
  const from = p.school,
    index = rosterIndexes.get(w);
  p.school = school;
  if (!index || index.source !== w.players) return;
  const at = (index.at ??= new Map(w.players.map((x, i) => [x, i]))),
    old = index.map.get(from),
    list = index.map.get(school) || [],
    n = at.get(p);
  if (n === undefined) return void rosterIndexes.delete(w);
  if (old) old.splice(old.indexOf(p), 1);
  let lo = 0,
    hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (at.get(list[mid])! < n) lo = mid + 1;
    else hi = mid;
  }
  list.splice(lo, 0, p);
  index.map.set(school, list);
}
const strengthIndexes = new WeakMap<World, Map<string, number>>();
export const remaining = (p: Player) => Math.max(0, Math.min(5 - p.year, 4 - p.played));
export const maxTerm = (p: Player | null) =>
  p ? Math.max(1, Math.min(5 - p.year, 4 - p.played + (p.redshirted ? 0 : 1))) : 5;
export const buyout = (p: Player, y: number) =>
  Math.round(p.salary * Math.max(0, p.end - y) * 0.25);
/**
 * How much each starter moves results, measured in the game sim with 1,000 matched games per
 * position: raising a starter 15 points changes a team's win rate by about QB 13, LB 7.4, RB 7.2,
 * WR 6, TE 3.3, K 2, P 0.7; a whole defensive line 11.6, offensive line 9.1, both corners 4.8,
 * both safeties 2.5. The team rating weighs starters the same way, so a great quarterback, back or
 * line lifts how a program is ranked, favored and recruited, as it does on the field. Later slots
 * at a position see the ball less and count for less.
 */
export const STARTER_WEIGHTS: Record<string, number[]> = {
  QB: [13],
  RB: [7, 1.5],
  WR: [6, 3.5, 2.5],
  TE: [3.3],
  OL: [1.8, 1.8, 1.8, 1.8, 1.8],
  DL: [2.9, 2.9, 2.9, 2.9],
  LB: [6, 3, 2],
  CB: [2.4, 2.4],
  S: [1.3, 1.3],
  K: [2],
  P: [0.7],
};
export function strength(w: World, name: string) {
  let cache = strengthIndexes.get(w);
  if (!cache) {
    cache = new Map();
    strengthIndexes.set(w, cache);
  }
  const known = cache.get(name);
  if (known !== undefined) return known;
  const ps = roster(w, name)
    .filter((p) => !p.redshirt)
    .sort((a, b) => b.ability - a.ability);
  let total = 0,
    weights = 0;
  for (const [pos, slots] of Object.entries(STARTER_WEIGHTS)) {
    const group = ps.filter((p) => p.position === pos),
      order = w.football?.teams[name]?.depth?.[pos];
    if (order?.length) group.sort(SC.byDepthPreference(order));
    slots.forEach((weight, i) => {
      total += (group[i] ? P.playerIdentity(w, group[i]).effective : 20) * weight;
      weights += weight;
    });
  }
  const depth = ps.length
    ? ps.slice(0, 55).reduce((a, p) => a + p.ability, 0) / Math.min(55, ps.length)
    : 20;
  const talent = (total / weights) * 0.8 + depth * 0.2;
  const result = cap(
    talent * 0.8 + P.staffProfile(w, name).coaching * 0.2 - Math.max(0, 55 - ps.length) * 0.3,
  );
  cache.set(name, result);
  return result;
}
// A program's grade is the team it puts on the field plus its standing: recent results and
// tradition. Facilities, development, money and appeal already show up in the roster they build,
// so they aren't counted a second time, and a school on the rise can climb into the top tier while
// one whose roster slips falls out of it. Everyone is graded on one national scale, and an FCS
// program carries its thinner scholarship roster (the same gap the game plays with against FBS),
// so even an FCS champion grades with the weakest FBS programs, not above them.
export function power(w: World, name: string) {
  const a = schoolOf(w, name).attributes;
  return Math.round(
    strength(w, name) * 0.8 +
      (((a.recentSuccess ?? a.coaching) + (a.tradition ?? a.appeal)) / 2) * 0.2 -
      (w.fcs && DIV.isFcs(w, name) ? CROSS_DIVISION_FBS_EDGE : 0),
  );
}
// Inside a memo scope these hold until a signing forgets the school (see sign).
function schoolMemo<T>(w: World, name: string, key: string, compute: () => T) {
  const s = schoolOf(w, name);
  return s ? memo(s, key, compute) : compute();
}
export const commitments = (w: World, name = w.user) =>
  schoolMemo(w, name, 'commitments', () => w.recruits.filter((r) => r.commitment === name));
export const footballOffseason = (w: World) =>
  ['departures', 'transfers', 'development', 'final', 'review'].includes(w.phase);
export function footballSchedulingOpen(w: World, school = w.user) {
  if (!footballOffseason(w) || !CAL.hasSport(w, 'football')) return false;
  const conference = conferenceOf(w, school);
  if (!conference) return false;
  if (!w.commissioner) return school === w.user;
  return (
    conference.id === w.commissioner.conference &&
    (!w.league || !!w.league.commissioners?.includes(conference.id))
  );
}
function sameFootballSchedule(left: ScheduleLock[], right: ScheduleLock[]) {
  const key = (l: ScheduleLock) =>
    JSON.stringify([l.home, l.away, l.week, l.venue ?? 'fixed', l.year]);
  if (left.length !== right.length || !right.every((l) => !!l)) return false;
  const saved = left.map(key).sort();
  return right
    .map(key)
    .sort()
    .every((v, i) => v === saved[i]);
}
const marketYear = (w: World) => w.year + 1;
// In the transfer window, players whose deals expire are on the market until they re-sign, so
// their places count as open; anyone left unsigned returns on scholarship after the window.
const returning = (w: World, name: string) =>
  schoolMemo(w, name, 'returning', () =>
    roster(w, name).filter((p) =>
      w.phase === 'transfers'
        ? p.end > marketYear(w)
        : footballOffseason(w) || (p.year < 4 && p.played + (p.redshirt ? 0 : 1) < 4),
    ),
  );
/**
 * Whether signing this player takes one of the school's open places. A transfer from another
 * school always does. In the transfer window a school's own player whose deal is running out
 * does too: his place counted as open (see returning), so re-signing him fills it again.
 */
const takesSpot = (w: World, p: Recruit, school: string) =>
  p.origin !== school || (w.phase === 'transfers' && !!p.player && p.player.end <= marketYear(w));
export function budget(w: World, name = w.user) {
  const s = schoolOf(w, name),
    ps = roster(w, name),
    incoming = w.phase === 'review' ? [] : commitments(w, name);
  const current = ps.reduce((a, p) => a + (p.end > w.year ? p.salary : 0), 0),
    signed = incoming.reduce(
      (a, r) => a + (r.offers.find((o) => o.school === name)?.amount || 0),
      0,
    );
  const future = returning(w, name).reduce((n, p) => n + (p.end > marketYear(w) ? p.salary : 0), 0);
  const limit = s.nil + M.collectiveIncome(w, name);
  return {
    limit,
    current,
    signed,
    returning: future,
    available: limit - future - signed,
    spots: DIV.rosterLimitOf(w, name) - returning(w, name).length - incoming.length,
  };
}
/**
 * What a school's open offers hold until their deadline decides them. An offer reserves its money
 * for each year of its term and a roster place, the way a CPU staff's purse holds its offers, so a
 * school never has more out than its budget and roster can take. `except` leaves out one player's
 * offer (the one being replaced).
 */
export function heldByOffers(w: World, name: string, except?: string) {
  const pool = w.phase === 'transfers' ? w.transfers : w.recruits,
    money: number[] = [],
    positions: Partial<Record<Recruit['position'], number>> = {};
  let spots = 0;
  for (const p of pool) {
    if (p.status !== 'open' || p.id === except) continue;
    const o = p.offers.find((o) => o.school === name);
    if (!o) continue;
    for (let i = 0; i < o.years; i++)
      money[i] = (money[i] ?? 0) + o.amount - ownCredit(w, p, name, i);
    if (takesSpot(w, p, name)) {
      spots++;
      positions[p.position] = (positions[p.position] ?? 0) + 1;
    }
  }
  return { money: (year: number) => money[year] ?? 0, spots, positions };
}
/**
 * The most a school can offer this player a year for `years`, exactly: the player budget of each
 * of those years, less what its other open offers hold, plus his own salary when he is the
 * school's player under contract. The offer form shows this number and placeOffer checks it.
 */
export function offerRoom(w: World, id: string, years: number, name = w.user) {
  const pool = w.phase === 'transfers' ? w.transfers : w.recruits,
    p = pool.find((x) => x.id === id);
  if (!p) return 0;
  const held = heldByOffers(w, name, id);
  return Math.min(
    ...Array.from(
      { length: Math.max(1, years) },
      (_, i) => M.financialBidRoom(w, name, i) + ownCredit(w, p, name, i) - held.money(i),
    ),
  );
}
/** A school's own player under contract counts his salary toward an offer to keep him. */
const ownCredit = (w: World, p: Recruit, name: string, year: number) =>
  p.player && p.origin === name && p.player.end > marketYear(w) + year ? p.player.salary : 0;
/**
 * What happens to a school's open offers at the coming deadline if every player accepts: players
 * decide best first, each signing uses up budget and a roster spot, and offers that no longer
 * fit lapse. Lists the offers that would run out, so the school sees the risk before signing day.
 * Counts and totals cover the same offers: the ones this deadline decides.
 */
export function offerExposure(w: World, name = w.user) {
  const pool = w.phase === 'transfers' ? w.transfers : w.recruits,
    offered = pool
      .filter((p) => p.status === 'open')
      .map((p) => ({ p, o: p.offers.find((o) => o.school === name)! }))
      .filter((x) => x.o),
    open = offered
      .filter((x) => w.phase !== 'early' || x.p.early)
      .sort((a, b) => b.p.rating - a.p.rating),
    rooms = [0, 1, 2, 3, 4].map((i) => M.financialBidRoom(w, name, i)),
    total = open.reduce((n, x) => n + x.o.amount, 0),
    room = rooms[0];
  let spots = budget(w, name).spots;
  const atRisk: { id: string; name: string; amount: number }[] = [];
  for (const { p, o } of open) {
    const own = p.origin === name,
      spot = takesSpot(w, p, name),
      credit = (i: number) =>
        p.player && own && p.player.end > marketYear(w) + i ? p.player.salary : 0,
      fits =
        (!spot || spots > 0) &&
        Array.from({ length: o.years }, (_, i) => i).every(
          (i) => (rooms[i] ?? rooms[rooms.length - 1]) + credit(i) >= o.amount,
        );
    if (!fits) {
      atRisk.push({ id: p.id, name: p.name, amount: o.amount });
      continue;
    }
    for (let i = 0; i < o.years; i++) if (i < rooms.length) rooms[i] -= o.amount - credit(i);
    if (spot) spots--;
  }
  // offers to players who wait past this deadline (early signing day: everyone not signing early)
  return { offers: open.length, later: offered.length - open.length, total, room, atRisk };
}
export function futureBudget(w: World, name: string, offset: number) {
  const year = marketYear(w) + offset;
  return (
    schoolOf(w, name).nil +
    M.collectiveIncome(w, name) -
    returning(w, name)
      .filter((p) => p.end > year)
      .reduce((a, p) => a + p.salary, 0) -
    (w.phase === 'review' ? [] : commitments(w, name)).reduce((a, r) => {
      const o = r.offers.find((o) => o.school === name);
      return a + (o && marketYear(w) + o.years > year ? o.amount : 0);
    }, 0)
  );
}
/** A school's yearly athletics budget when a dynasty starts (schools without figures get a typical one). */
export function startingBudget(name: string, fcs = schoolFact(name)?.division === 'FCS') {
  return schoolFact(name)?.athleticsRevenue || (fcs ? 15000000 : 40000000);
}
/** A news id no other item in the feed has, even once the feed is trimmed to its cap. */
export function newsId(w: World, tag = '') {
  const head = `${w.year}-${w.phase}-${w.revision}-`,
    tail = tag ? '-' + tag : '';
  let n = w.news.length;
  while (w.news.some((x) => x.id === head + n + tail)) n++;
  return head + n + tail;
}
/** Adds a news item; `school` marks one about a single school's program, `conference` one
 * meant only for that conference's members and office. */
export function news(w: World, title: string, detail = '', school?: string, conference?: string) {
  w.news.unshift({
    id: newsId(w),
    year: w.year,
    title,
    detail,
    ...(school ? { school } : {}),
    ...(conference ? { conference } : {}),
  });
  w.news = w.news.slice(0, 70);
}
/** Books an amount to a school's cash and ledger. */
export function logLedger(s: Pick<School, 'ledger' | 'cash'>, y: number, label: string, n: number) {
  log(s, y, label, n);
}
function log(s: Pick<School, 'ledger' | 'cash'>, y: number, label: string, n: number) {
  n = Math.round(n);
  s.cash += n;
  s.ledger.unshift({ year: y, label, amount: Math.round(n) });
  s.ledger = s.ledger.slice(0, 100);
}
/** Starting conferences; `fcs` adds the FCS conferences below the FBS ones. */
/** The game's one built-in universe: the standard conference map, in the active names. */
export function alignments(fcs = false): Conference[] {
  const POWER_CONFERENCES = [
    'Deep South',
    'Atlantic Seaboard',
    'Great Lakes',
    'Heartland',
    'Pacific Coast',
  ];
  const list: Conference[] = [
    ...Object.entries(DATA.alignments.original).map(([name, teams]) => ({
      name,
      tier: POWER_CONFERENCES.includes(name) ? 'power' : 'non-power',
      teams,
    })),
    ...(fcs
      ? Object.entries(DATA.alignments.fcs).map(([name, teams]) => ({
          name,
          tier: DIV.FCS_TIER,
          teams,
        }))
      : []),
  ].map((c, i) => {
    const logo = UNI.currentUniverse()?.conferences[c.name]?.logo;
    return {
      id: 'c' + i,
      ...c,
      name: UNI.conferenceName(c.name),
      ...(logo && /^data:image\/(png|jpeg|webp);base64,/.test(logo) ? { logo } : {}),
      teams: c.teams.filter((t) => !UNI.removedSchools().has(t)).map(activeName),
    };
  });
  return placeFounded(list, fcs);
}
/**
 * A universe file's alignment (conferences of school ids) in the active names; FCS conferences it leaves out come from the game's FCS alignment.
 */
export function mapAlignment(
  alignment:
    | {
        name: string;
        tier?: string;
        teams: string[];
        color?: string;
        groups?: { name: string; teams: string[] }[];
      }[]
    | undefined,
  fcs = false,
) {
  if (!alignment?.length) return undefined;
  const list: Conference[] = alignment
    .filter((c) => fcs || c.tier !== 'fcs')
    .map((c, i) => {
      // a conference may be named by its id, renamed in the universe file's conference list
      const name = UNI.conferenceName(c.name),
        logo = UNI.currentUniverse()?.conferences[UNI.conferenceOrigin(name)]?.logo;
      return {
        id: 'c' + i,
        name,
        tier: c.tier ?? 'non-power',
        ...(logo && /^data:image\/(png|jpeg|webp);base64,/.test(logo) ? { logo } : {}),
        teams: c.teams
          .filter((t) => (fcs || footballDivision(t) !== 'FCS') && !UNI.removedSchools().has(t))
          .map(activeName),
        ...(c.color ? { color: c.color } : {}),
        ...(c.groups?.length
          ? {
              groups: c.groups.map((g, j) => ({
                id: 'g' + j,
                name: g.name,
                teams: g.teams.filter((t) => !UNI.removedSchools().has(t)).map(activeName),
              })),
            }
          : {}),
      };
    })
    .filter((c) => c.teams.length);
  if (fcs && !list.some((c) => c.tier === 'fcs')) {
    const placed = new Set(list.flatMap((c) => c.teams));
    for (const c of alignments(true).filter((c) => c.tier === DIV.FCS_TIER))
      list.push({ ...c, id: 'c' + list.length, teams: c.teams.filter((t) => !placed.has(t)) });
  }
  return placeFounded(list, fcs).filter((c) => c.teams.length);
}
/** A universe file's starting alignment, or undefined when the file has none. */
/** The alignment with every FCS school placed, in its real conference unless moved. */
export function withFcs(conferences: Conference[]) {
  const placed = new Set(conferences.flatMap((c) => c.teams)),
    ids = new Set(conferences.map((c) => c.id)),
    out = [...conferences];
  for (const c of alignments(true).filter((c) => DIV.isFcsTier(c.tier))) {
    const missing = c.teams.filter((t) => !placed.has(t));
    if (!missing.length) continue;
    const same = out.findIndex((x) => x.name === c.name);
    if (same >= 0) out[same] = { ...out[same], teams: [...out[same].teams, ...missing] };
    else {
      let id = c.id;
      for (let i = 0; ids.has(id); i++) id = 'fcs' + i;
      ids.add(id);
      out.push({ ...c, id, teams: missing });
    }
  }
  return out;
}
export const fileAlignment = (file: UNI.UniverseFile | undefined, fcs = false) =>
  mapAlignment(file?.alignment, fcs);
/** A prospect before his position and tier are drawn: no body or ratings yet (see rateProspect). */
type Draft = Omit<Recruit, 'ratings'>;
function newRecruit(w: World, i: number, r: () => number): Draft {
  const st = state(r),
    rating = cap(Math.round(43 + DM.pow(r(), 1.1) * 52), 35, 98),
    position = choose(
      POSITIONS.flatMap((p, i) => Array(MIX[i]).fill(p)),
      r,
    );
  return {
    id: `r-${w.year}-${i}`,
    name: randomName(r),
    position,
    state: st,
    rating,
    potential: cap(rating + Math.round(r() * 18)),
    stars: rating >= 92 ? 5 : rating >= 83 ? 4 : rating >= 65 ? 3 : 2,
    rank: 0,
    positionRank: 0,
    stateRank: 0,
    preferences: {
      money: 0.35 + r() * 0.55,
      geography: choose(['home', 'away', 'region', 'national'], r),
      region: region(st),
      conference: choose(w.conferences, r).id,
      duration: r() < 0.5 ? 'security' : 'flexibility',
      prestige: r(),
    },
    offers: [],
    commitment: null,
    status: 'open',
    early: r() < 0.55,
    fee: 0,
    interest: [],
  };
}
function newClass(w: World) {
  // FBS programs recruit from a national class of 28 prospects per school (a 105-player roster
  // turns over about a quarter a year, with transfers filling the rest). FCS programs add
  // their own, smaller and lower-rated pool (see fcsProspects), so FBS recruiting is unchanged.
  // A year's generated class is the same base class in every dynasty, like base rosters: it is
  // seeded by the year, not the world.
  const fcs = DIV.schoolsOf(w, 'FCS').length,
    r = seeded(BASE_CLASS + w.year),
    drafts = Array.from({ length: (w.schools.length - fcs) * 28 }, (_, i) => newRecruit(w, i, r)),
    cells = R.HISTORICAL_BASELINE.cells,
    total = cells.reduce((n, c) => n + c.count, 0);
  // States, positions and star tiers follow the historical recruiting baseline.
  const arr = drafts.map((p) => {
    let pick = r() * total;
    const c = cells.find((c) => (pick -= c.count) <= 0) || cells[cells.length - 1];
    p.state = c.state;
    p.position = c.position;
    p.stars = c.tier;
    p.rating = R.tierRating(c.tier, r());
    const ability = R.incomingAbility(p.id, c.tier, r, R.tierQuality(c.tier, p.rating));
    p.potential = ability.potential;
    p.preferences.region = region(p.state);
    return rateProspect(p, ability.ability);
  });
  arr.push(...FCS.prospects(w, fcs, arr.length, (i) => newRecruit(w, i, r), r, rateProspect));
  for (const p of arr) {
    const pr = seeded(BASE_CLASS + 'profile:' + p.id);
    p.hometown = R.hometown(p.state, pr);
    p.preferences.factors = R.playerValues(p.id);
  }
  generational(w, arr.slice(0, (w.schools.length - fcs) * 28));
  rankClass(arr);
  return arr;
}
const BASE_CLASS = 'base-class:';
/** A prospect's body and ratings, once his position and star tier are set: his ratings blend
 * to `level` for his position. */
function rateProspect(p: Draft, level: number): Recruit {
  Object.assign(p, R.appearance(p, BASE_CLASS));
  return Object.assign(p, {
    ratings: RT.generate(BASE_CLASS + 'ratings:' + p.id, p.position, level, p.weight, 3),
  });
}
/** Positions a once-in-a-generation prospect plays, weighted by how much one player moves wins. */
const GENERATIONAL = ['QB', 'QB', 'QB', 'QB', 'RB', 'WR', 'WR', 'DL', 'DL', 'LB', 'CB'];
/**
 * Most classes hold one prospect far above everyone else: ready to start as a freshman, with an
 * elite ceiling. He picks a school by his own priorities, often close to home and less by brand,
 * so he can land at a program outside the top tier and change its outlook, as real ones have.
 */
function generational(w: World, pool: Recruit[]) {
  const r = seeded(BASE_CLASS + 'generational:' + w.year);
  if (!pool.length || r() >= 0.8) return;
  const position = GENERATIONAL[Math.floor(r() * GENERATIONAL.length)],
    at = pool.filter((p) => p.position === position),
    p = (at.length ? at : pool)[Math.floor(r() * (at.length || pool.length))];
  p.rating = 99;
  p.stars = 5;
  p.ratings = RT.generate(
    BASE_CLASS + 'ratings:' + p.id,
    p.position,
    92 + Math.floor(r() * 5),
    p.weight,
    3,
  );
  p.potential = 99;
  p.dev = 'elite';
  p.preferences.prestige = r() * 0.6;
  if (r() < 0.5) p.preferences.geography = 'home';
}
/** National, position and state ranks by composite rating. */
export function rankClass(arr: Recruit[]) {
  arr.sort((a, b) => b.rating - a.rating || DM.byText(a.id, b.id));
  const pos: Record<string, number> = {},
    states: Record<string, number> = {};
  arr.forEach((p, i) => {
    p.rank = i + 1;
    p.positionRank = pos[p.position] = (pos[p.position] || 0) + 1;
    p.stateRank = states[p.state] = (states[p.state] || 0) + 1;
  });
}
function schedule(w: World) {
  H.markRealignmentSplits(w);
  return publishFootballContracts(w, generateFootballSchedule);
}
function generateFootballSchedule(w: World) {
  const cfg = validateRules(w, w.settings!.rules);
  const locks = [...cfg.locks, ...H.protectedLocks(w, cfg)],
    conferenceRules = { ...H.conferenceProtections(w, { ...cfg, locks }), ...cfg.conferenceRules },
    undated = <T extends { week: number }>(x: T) => ({ ...x, week: 0 }),
    looseRules = Object.fromEntries(
      Object.entries(conferenceRules).map(([id, r]) => [
        id,
        { ...r, protected: r.protected.map((p) => (cfg.conferenceRules[id] ? p : undated(p))) },
      ]),
    ),
    looseLocks = [...cfg.locks, ...locks.slice(cfg.locks.length).map(undated)];
  // Protected rivalries go in when the rules leave room, on their traditional weeks when those fit;
  // a crowded set of rules can leave none, and the season is then played without them.
  for (const extra of [
    { locks, conferenceRules },
    { locks: looseLocks, conferenceRules: looseRules },
    { locks },
  ])
    try {
      return competition.generate(w.conferences, { ...cfg, ...extra });
    } catch {}
  return competition.generate(w.conferences, cfg);
}
/** Gives the season's unplayed games their days: Saturday, or a weeknight or holiday slot. */
function setGameDays(w: World, keep = false) {
  const confs = new Map(
    w.season.conferences.flatMap((c) =>
      c.teams.map((t) => [t, { id: c.id, power: c.tier === 'power', fcs: DIV.isFcsTier(c.tier) }]),
    ),
  );
  GD.assignDays(w.season.games, seasonWeeks(w), {
    year: w.year,
    conferenceOf: (t) => confs.get(t),
    rivalry: (a, b) => X.isRivalry(w, a, b),
    random: seeded(w.seed + ':game-days:' + w.year),
    keep,
  });
}

export const seasonWeeks = (w: World) => Number(w.season.config.weeks) || 14;
export function winProbability(w: World, a: string, b: string) {
  // FBS against FCS: a steeper curve, and the FBS side's deeper roster counts (grades already
  // carry it, see power).
  const cross = !!w.fcs && DIV.isFcs(w, a) !== DIV.isFcs(w, b),
    anchors = cross ? CROSS_DIVISION_ANCHORS : undefined,
    edge = (n: string) => (cross && !DIV.isFcs(w, n) ? CROSS_DIVISION_FBS_EDGE : 0),
    p =
      w.settings?.simulationMode === 'grades'
        ? ratingWinProbability(
            gradeValue(grade(power(w, a))),
            gradeValue(grade(power(w, b))),
            anchors,
          )
        : ratingWinProbability(strength(w, a) + edge(a), strength(w, b) + edge(b), anchors);
  return X.isRivalry(w, a, b) ? rivalryWinProbability(p) : p;
}
/** Schools whose data grade shares a letter with `g`, falling back to the nearest graded group. */
function gradePeers(g: string) {
  const letters = ['A', 'B', 'C', 'D'],
    at = Math.min(
      letters.length - 1,
      Math.max(0, letters.indexOf(g[0]) < 0 ? 3 : letters.indexOf(g[0])),
    );
  for (let d = 0; d < letters.length; d++)
    for (const i of [at - d, at + d]) {
      const names = DATA.schools.filter((s) => s.grade[0] === letters[i]).map((s) => s.name);
      if (names.length) return names;
    }
  return [];
}
/** The attributes a school's setup editor changes; the rest keep their own baselines. */
export const STARTING_ATTRIBUTES = [
  'coaching',
  'development',
  'appeal',
  'facilities',
  'resources',
] as const;
export type StartingAttributes = Partial<Pick<Attributes, (typeof STARTING_ATTRIBUTES)[number]>>;
/** A school's opening attributes from its baseline rating. */
export const startingAttributes = (n: number) => ({
  coaching: n,
  development: cap(n - 3),
  appeal: n,
  facilities: n,
  resources: n,
});
/** The rating a school's opening attributes add up to (development runs 3 below the rest). */
export const startingRating = (a: StartingAttributes & Partial<Attributes>) =>
  Math.round(
    ((a.coaching ?? 0) +
      Math.min(100, (a.development ?? 0) + 3) +
      (a.appeal ?? 0) +
      (a.facilities ?? 0) +
      (a.resources ?? 0)) /
      5,
  );
function validateStartingAttributes(name: string, edit: StartingAttributes) {
  if (!schoolFact(name)) throw Error('Unknown school in the starting attributes.');
  for (const [k, v] of Object.entries(edit || {}))
    if (
      !(STARTING_ATTRIBUTES as readonly string[]).includes(k) ||
      !Number.isInteger(v) ||
      v < 30 ||
      v > 99
    )
      throw Error('Starting attributes run from 30 to 99.');
}
export type Standards = { facilities: number; development: number };
const STANDARD_KEYS = ['facilities', 'development'] as const;
/** Each division's average facilities and development today. */
function standardsNow(w: World) {
  const out = {} as Record<DIV.Division, Standards>;
  for (const d of ['FBS', 'FCS'] as const) {
    const list = w.schools.filter((s) => DIV.divisionOf(w, s.name) === d);
    if (!list.length) continue;
    out[d] = Object.fromEntries(
      STANDARD_KEYS.map((k) => [k, list.reduce((n, s) => n + s.attributes[k], 0) / list.length]),
    ) as Standards;
  }
  return out;
}
/**
 * Facilities and development are graded against the rest of the country: when programs build
 * and invest, the national standard rises with them, so a new building keeps a school level
 * with its peers unless it out-builds them. Each year every school in a division (the person's
 * too) moves by the gap between the division's average and its opening standard. Who leads
 * still changes; what an A in facilities means does not.
 */
function holdStandards(w: World) {
  const anchor = w.standards;
  if (!anchor) return;
  const now = standardsNow(w);
  for (const s of w.schools) {
    const d = DIV.divisionOf(w, s.name);
    if (!anchor[d] || !now[d]) continue;
    s.attributes.facilities = cap(
      s.attributes.facilities + anchor[d].facilities - now[d].facilities,
      20,
      100,
    );
    s.attributes.development = cap(
      s.attributes.development + anchor[d].development - now[d].development,
      30,
      100,
    );
  }
}
export function createWorld(
  input: Partial<Record<LR.RuleKey, LR.RuleValue>> & {
    name: string;
    user: string;
    seed?: string;
    alignment?: Conference[];
    scheduleRules?: ScheduleRules;
    delegate?: boolean;
    conferencePolicies?: Record<
      string,
      { weights: TV.PayoutWeights; expansion: 'fixed' | 'value'; expansionFactor: number }
    >;
    teamGrades?: Record<string, string>;
    /** Setup's per-school editor: starting attributes; the school's grade follows from them. */
    startingAttributes?: Record<string, StartingAttributes>;
    /** Team Builder: a custom school in place of `custom.replaces`. */
    custom?: CustomSchool;
    /** Commissioner mode: the id of the conference the player runs. */
    commissioner?: string;
    /** Sports the dynasty plays; football only when left out. */
    sports?: CAL.Sport[];
    /** Basketball school, when it differs from the football school (football off). */
    hoopsSchool?: string;
    /** Commissioner with football off: the basketball conference to run, by short name. */
    hoopsConference?: string;
    /** Commissioner setup: whether the conference plays a football title game. Left out, the
     * office starts with the conference's own call (see OFFICE.createOffice). */
    titleGame?: boolean;
    /** First season, when it isn't the universe's (football added mid-dynasty). */
    startYear?: number;
    /** The school base: an imported universe file; the generic schools when left out. It sets
     * the first season's year. */
    universe?: UNI.UniverseFile;
  },
): World {
  // FCS is part of football: its schools fill out every schedule and transfer market
  const fcs = true,
    file = input.universe ? UNI.validateUniverse(input.universe) : undefined,
    universe = file ? UNI.universeOf(file) : undefined,
    year = input.startYear ?? file?.year ?? UNI.BASE_YEAR,
    // A file with a real season in progress starts the dynasty the day after its last results.
    snap = DROP.snapshotFor(file, year);
  activateSchools([], fcs, universe);
  // Setup screens speak in the universe's names; the custom school takes the replaced one's place.
  const replaced = input.custom ? input.custom.replaces : '',
    custom = input.custom
      ? validateCustomSchool({ ...input.custom, replaces: originOf(input.custom.replaces) })
      : undefined;
  activateSchools(custom ? [custom] : [], fcs, universe);
  if (custom) {
    const swap = (n: string) => (n === replaced ? custom.name : n);
    input = {
      ...input,
      user: swap(input.user),
      alignment: input.alignment?.map((c) => ({ ...c, teams: c.teams.map(swap) })),
      teamGrades: input.teamGrades
        ? Object.fromEntries(Object.entries(input.teamGrades).map(([k, v]) => [swap(k), v]))
        : undefined,
      startingAttributes: input.startingAttributes
        ? Object.fromEntries(Object.entries(input.startingAttributes).map(([k, v]) => [swap(k), v]))
        : undefined,
    };
  }
  if (!schoolFact(input.user)) throw Error('Choose a school.');
  // an alignment that leaves FCS schools out gets them in their own conferences
  const conferences = withFcs(
    clone(input.alignment || fileAlignment(file, fcs) || alignments(fcs)),
  );
  validateAlignment(
    conferences,
    DATA.schools.map((s) => s.name),
  );
  const all = conferences.flatMap((c) => c.teams);
  if (
    new Set(all).size !== DATA.schools.length ||
    all.length !== DATA.schools.length ||
    all.some((n) => !schoolFact(n))
  )
    throw Error('Every school must have exactly one conference.');
  const seed = input.seed || 'college-dynasty',
    r = seeded(seed);
  const w: World = {
    version: RULE_VERSION,
    id: 'd-' + uid(),
    name: input.name.trim() || 'My college football universe',
    user: input.user,
    year,
    week: 1,
    phase: 'regular',
    seed,
    revision: 0,
    conferences,
    schools: [],
    players: [],
    recruits: [],
    transfers: [],
    season: null as unknown as World['season'],
    field: [],
    picks: {},
    history: [],
    news: [],
    board: [],
    rosterLimit: ROSTER_LIMIT,
    lastEarly: 0,
    createdAt: Date.now(),
    ...(custom ? { customSchools: [custom] } : {}),
    ...(universe ? { universe } : {}),
    fcs: FCS.emptySeason(year),
  };
  for (const [name, edit] of Object.entries(input.startingAttributes || {}))
    validateStartingAttributes(name, edit);
  const fcsSchools = new Set(
    conferences.filter((c) => DIV.isFcsConference(c)).flatMap((c) => c.teams),
  );
  for (const f of DATA.schools) {
    const a = openingAttributes(
        f.name,
        input.startingAttributes?.[f.name],
        input.teamGrades?.[f.name],
      ),
      n = startingRating(a),
      // FCS programs: 63 scholarships, smaller collectives and coaching budgets.
      level = fcsSchools.has(f.name),
      tier = conferences.find((c) => c.teams.includes(f.name))?.tier;
    const revenue = startingBudget(f.name, level);
    w.schools.push({
      name: f.name,
      attributes: a,
      coach: {
        name: randomName(r),
        salary: Math.round((n / 100) * 6000000 * (level ? DIV.FCS_MONEY.coach : 1)),
        end: year + 3,
      },
      cash: Math.round(revenue * 0.12),
      // revenue sharing the school pays its players; boosters add outside NIL on top
      nil: level
        ? Math.round((2 + (n - 35) * 0.21) * 1000000 * DIV.FCS_MONEY.nil)
        : Math.round(
            (tier === 'power'
              ? Math.min(LR.revenueCap(undefined), Math.max(12000000, 12000000 + (n - 45) * 200000))
              : // a Group of Five school shares what its football business can carry
                Math.min(9000000, Math.max(1500000, (f.footballRevenue ?? 10000000) * 0.3))) / 5000,
          ) * 5000,
      // every school opens at the price its fans think fair
      ticket: level ? DIV.fcsFairTicket(n) : Math.round(X.fairPrice(n) / 5) * 5,
      venue: V.startVenue(
        'football',
        (f as unknown as Record<string, number>).stadiumCapacity ||
          Math.round(level ? 8000 + Math.max(0, n - 35) * 300 : 15000 + Math.max(0, n - 35) * 900),
        a.appeal,
        f.name,
      ),
      project: null,
      treasury: { loans: [], endowment: TR.startingEndowment(f.endowment) },
      ledger: [],
    });
    const start = w.players.length;
    w.players.push(
      ...baseFootballRoster(
        f.name,
        level,
        a,
        openingEdited(f.name, input.startingAttributes?.[f.name])
          ? grade(n)
          : input.teamGrades?.[f.name] || f.grade,
        year,
      ),
    );
    // Existing contracts use about 70% of revenue sharing and boosters' NIL. Pay climbs steeply
    // with ability and is weighted by position, so a starting quarterback earns the most.
    const team = w.players.slice(start),
      weight = (p: Player) =>
        0.05 + POSITION_PAY[p.position] * DM.pow(Math.max(0, (p.ability - 56) / 45), 5),
      total = team.reduce((n, p) => n + weight(p), 0),
      payroll =
        (w.schools[w.schools.length - 1].nil +
          M.boosterAmount(level ? 'fcs' : tier, f.footballRevenue, a.recentSuccess ?? a.coaching)) *
        0.7;
    for (const p of team) p.salary = Math.round((payroll * weight(p)) / total / 1000) * 1000;
  }
  M.initialize(w);
  // A universe's fan support replaces the level fans start at.
  for (const s of w.schools) {
    const fans = UNI.profileOf(originOf(s.name))?.fanSupport;
    if (fans === undefined || !s.audience) continue;
    s.audience.fanSupport = fans;
    if (s.fans) s.fans.base = fans;
  }
  w.settings!.delegate = input.delegate === true;
  if (input.commissioner) COMM.startCommissioner(w, input.commissioner);
  if (input.sports) {
    const sports = CAL.validSports(input.sports);
    if (sports.join() !== 'football') w.sports = sports;
  }
  if (input.scheduleRules) {
    validateRules(w, input.scheduleRules);
    w.settings!.rules = clone(input.scheduleRules);
  }
  // league rules the input names; the rest keep their defaults
  for (const key of LR.RULE_KEYS) if (input[key] !== undefined) setLeagueRule(w, key, input[key]);
  if (snap?.football) {
    w.season = DROP.footballSeason(w, snap.football);
    // games the file dates keep their day; the rest get one
    setGameDays(w, true);
  } else {
    w.season = schedule(w);
    setGameDays(w);
    TV.optimizeCpuSchedule(w);
  }
  w.recruits = newClass(w);
  initializePhysicals(w);
  TV.bootstrapMedia(w);
  for (const [id, policy] of Object.entries(input.conferencePolicies || {})) {
    const c = w.conferences.find((c) => c.id === id);
    if (!c) throw Error('Unknown conference policy.');
    if (
      !policy.weights ||
      Object.values(policy.weights).some((v) => !Number.isFinite(v) || v < 0 || v > 100) ||
      Math.abs(policy.weights.equal + policy.weights.audience + policy.weights.performance - 100) >
        1e-7 ||
      !['fixed', 'value'].includes(policy.expansion) ||
      !Number.isFinite(policy.expansionFactor) ||
      policy.expansionFactor < 0 ||
      policy.expansionFactor > 1
    )
      throw Error('TV shares must total 100% with valid membership terms.');
    Object.assign(c.tv!, policy);
  }
  TV.clearMediaCache(w);
  // the league's revenue-sharing cap
  if (!w.sports) for (const s of w.schools) s.nil = Math.min(s.nil, M.shareRoom(w, s.name));
  if (w.sports) {
    CAL.startCalendar(w);
    HO.initHoops(w, { hoopsSchool: input.hoopsSchool, season: snap });
    // one revenue-sharing cap across sports
    for (const s of w.schools) s.nil = Math.min(s.nil, M.shareRoom(w, s.name));
    if (input.hoopsConference && w.commissioner) {
      if (CAL.hasSport(w, 'football'))
        throw Error('With football on, you run your football conference’s basketball too.');
      const s = w.hoops?.mbb;
      if (!s?.conferences.some((c) => c.short === input.hoopsConference))
        throw Error('Choose a basketball conference to run.');
      w.commissioner.hoops = input.hoopsConference;
    }
  }
  // the office opens on the dynasty's first day, so its starting fund carries that date
  if (w.commissioner) {
    COMM.openOffice(w);
    const office = w.conferences.find((c) => c.id === w.commissioner!.conference)?.office;
    if (office && input.titleGame !== undefined) office.title = input.titleGame ? 'auto' : 'none';
  }
  w.standards = standardsNow(w);
  validateWorld(w);
  cpuOffers(w, false);
  VIS.cpuVisits(w, 'official');
  if (snap) DROP.catchUp(w, snap);
  TV.priceMarkets(w);
  return w;
}
export function interestScore(w: World, p: Recruit, o: Offer) {
  return R.fitBreakdown(w, p, o).score;
}
function needs(w: World, name: string, pos: string) {
  const ps = roster(w, name).filter((p) => p.position === pos && p.year < 3),
    incoming = commitments(w, name).filter((p) => p.position === pos).length;
  return Math.max(0, mixOf(w, name)[POSITIONS.indexOf(pos)] - ps.length - incoming);
}
/** Seasons of eligibility a player has left, counting the coming one. */
const seasonsLeft = (p: Pick<Player, 'year' | 'played'>) =>
  Math.max(1, Math.min(5 - p.year, 4 - p.played));
function affordable(w: World, p: Recruit, o: Offer) {
  if (
    o.years < 1 ||
    o.years > maxTerm(p.player || null) ||
    o.amount < 0 ||
    !Number.isFinite(o.amount)
  )
    return false;
  // a school that cut a player can't sign him back
  if (p.cut && p.origin === o.school) return false;
  const s = schoolOf(w, o.school);
  if (p.origin !== o.school && p.player && underLimit(w, o.school) <= 0) return false;
  // Staffs sign by position need: no more players at a position than the roster plan holds.
  if (
    staffRuns(w, o.school) &&
    p.origin !== o.school &&
    returning(w, o.school).filter((x) => x.position === p.position).length +
      commitments(w, o.school).filter((x) => x.position === p.position).length >=
      mixOf(w, o.school)[POSITIONS.indexOf(p.position)]
  )
    return false;
  if (
    (p.origin !== o.school && p.fee > 0 && p.fee > s.cash) ||
    (takesSpot(w, p, o.school) && budget(w, o.school).spots <= 0)
  )
    return false;
  if (p.origin !== o.school && p.player && staffRuns(w, o.school) && !portalRoom(w, o.school))
    return false;
  if (
    !p.player &&
    w.phase === 'early' &&
    staffRuns(w, o.school) &&
    returning(w, o.school).filter((x) => x.position === p.position).length +
      commitments(w, o.school).filter((x) => x.position === p.position).length +
      (portalHolds(w, o.school)[p.position] ?? 0) >=
      mixOf(w, o.school)[POSITIONS.indexOf(p.position)]
  )
    return false;
  for (let i = 0; i < o.years; i++)
    if (
      M.financialBidRoom(w, o.school, i) +
        (p.player && p.origin === o.school && p.player.end > marketYear(w) + i
          ? p.player.salary
          : 0) <
      o.amount
    )
      return false;
  return true;
}
/**
 * Keeps the `limit` best-scoring prospects, highest first, with ties in pool order. Scoring
 * is costly, so prospects are scored in order of a cheap ceiling and the scan stops once no
 * remaining ceiling can reach the current cut. A prospect whose tighter (dearer) ceiling falls
 * below the cut is skipped unscored. The result equals scoring everyone and sorting, because
 * neither ceiling ever undercuts the score and the cut only rises. Eligibility, the costliest
 * test, is checked only for prospects that could still make the cut.
 */
function topTargets(
  pool: { p: Recruit; noise: number }[],
  limit: number,
  ceiling: (p: Recruit) => number,
  tighter: (p: Recruit) => number,
  value: (p: Recruit) => number,
  eligible: (p: Recruit) => boolean,
) {
  // A heap hands out prospects by ceiling (ties in pool order); the scan usually stops after a
  // few dozen, so sorting the whole pool would be wasted.
  const bounds = pool.map((x) => ceiling(x.p) + x.noise),
    above = (i: number, j: number) => bounds[i] > bounds[j] || (bounds[i] === bounds[j] && i < j),
    heap = pool.map((_, i) => i),
    sift = (k: number) => {
      for (let n = heap.length; ; ) {
        let top = k;
        const l = 2 * k + 1,
          r = l + 1;
        if (l < n && above(heap[l], heap[top])) top = l;
        if (r < n && above(heap[r], heap[top])) top = r;
        if (top === k) return;
        [heap[k], heap[top]] = [heap[top], heap[k]];
        k = top;
      }
    };
  for (let k = (heap.length >> 1) - 1; k >= 0; k--) sift(k);
  const best: { p: Recruit; score: number; at: number }[] = [];
  while (heap.length) {
    const at = heap[0],
      last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      sift(0);
    }
    const x = { ...pool[at], at, bound: bounds[at] };
    if (best.length >= limit) {
      const cut = best[limit - 1].score;
      if (x.bound < cut) break;
      if (tighter(x.p) + x.noise < cut) continue;
    }
    if (!eligible(x.p)) continue;
    best.push({ p: x.p, at: x.at, score: value(x.p) + x.noise });
    best.sort((a, b) => b.score - a.score || a.at - b.at);
    if (best.length > limit) best.length = limit;
  }
  return best;
}
// CPU offers only rewrite open prospects' offers, so bid room and school fit hold for the pass.
/** The transfer market: portal entrants and people's own players whose deals run out. */
function transferPool(w: World, portal: Set<string>) {
  return w.players.filter((p) => p.end <= w.year + 1 || portal.has(p.id));
}
/** A recruiting deadline's stop opens: CPU schools make their last offers now, where a person
 * sees them and can answer before the deadline. */
function openSigningStop(w: World) {
  cpuOffers(w, false);
}
function cpuOffers(w: World, transfer: boolean) {
  memoScope(() => placeOffers(w, transfer));
}
function placeOffers(w: World, transfer: boolean) {
  const pool = transfer ? w.transfers : w.recruits,
    r = seeded(w.seed + ':cpuoffers:' + w.year + ':' + w.phase),
    known = new Map(pool.map((p) => [p.id, p.offers.map((o) => ({ ...o }))])),
    // Status and position hold for the whole pass, so each school scans only its position's
    // open prospects, in pool order.
    openByPosition = new Map<string, Recruit[]>(POSITIONS.map((pos) => [pos, []]));
  for (const p of pool) if (p.status === 'open') openByPosition.get(p.position)?.push(p);
  // The going rate a typical FBS program pays a place in its class. Richer programs pay above it,
  // by the square root of their budget against the typical one, so more money buys both better
  // offers and more of them, the way the biggest collectives outbid and outnumber everyone.
  const limits = w.schools
      .filter((x) => !DIV.isFcsNow(w, x.name))
      .map((x) => budget(w, x.name).limit)
      .sort((a, b) => a - b),
    typical = limits[Math.floor(limits.length / 2)] || 10000000,
    goingRate = (typical * FRESHMAN_SHARE) / 25;
  const ceilings = new Map<string, number>(),
    purses = new Map<string, number>();
  // Each school rewrites only its own offers, so who it had offered holds until its turn.
  const offeredBy = new Map<string, Recruit[]>();
  for (const p of pool)
    for (const o of p.offers) {
      const list = offeredBy.get(o.school);
      if (!list) offeredBy.set(o.school, [p]);
      else if (list[list.length - 1] !== p) list.push(p);
    }
  const openings: Record<string, number> = {},
    // players in the window who are leaving or may leave: not part of next year's classes
    inPortal = new Set(transfer ? w.transfers.flatMap((t) => (t.player ? [t.player.id] : [])) : []);
  // The player's school on autopilot recruits exactly like a CPU school.
  for (const s of w.schools) {
    if (!staffRuns(w, s.name)) continue;
    const count = Math.min(30, Math.max(0, budget(w, s.name).spots + (transfer ? 0 : 20)));
    openings[s.name] = count;
    const available = roster(w, s.name),
      signed = commitments(w, s.name),
      posNeeds = Object.fromEntries(
        POSITIONS.map((pos) => [
          pos,
          Math.max(
            0,
            mixOf(w, s.name)[POSITIONS.indexOf(pos)] -
              available.filter((p) => p.position === pos && p.year < 3).length -
              signed.filter((p) => p.position === pos).length,
          ),
        ]),
      );
    const b = budget(w, s.name),
      // a freshman class gets its share of the player budget, not whatever is free before
      // the expiring deals and the portal are paid for
      purse = transfer ? b.available : Math.min(b.available, b.limit * FRESHMAN_SHARE - b.signed),
      reach = Math.min(1.8, Math.max(1.1, 1 + 0.5 * (b.limit / typical - 1))),
      per = Math.min(
        b.limit / 40,
        Math.max(25000, Math.min(purse / 6, goingRate * Math.sqrt(Math.max(0, b.limit) / typical))),
      );
    // A staff aims to keep each class year near a quarter of the roster: a transfer who would
    // crowd a class already at that mark ranks lower, so a big portal class doesn't leave
    // together two years later and send the program back to the portal.
    const byClass = new Map<number, number>();
    if (transfer)
      for (const x of roster(w, s.name))
        if (!inPortal.has(x.id))
          byClass.set(seasonsLeft(x), (byClass.get(seasonsLeft(x)) ?? 0) + 1);
    const classTarget = DIV.rosterLimitOf(w, s.name) / 4,
      crowding = (x: Player) =>
        Math.max(0, (byClass.get(seasonsLeft(x)) ?? 0) + 1 - classTarget) * 1.5;
    const candidates = POSITIONS.flatMap((pos) => {
      const ceiling = M.cpuCeilingAt(w, s.name, pos);
      return topTargets(
        openByPosition.get(pos)!.map((p) => ({
          p,
          noise: r() * 25 * (s.program?.risk ?? 0.5),
        })),
        Math.max(2, Math.ceil((posNeeds[pos] || 1) * 2.5)),
        // Geography adds at most 8 on top of the value ceiling; the tighter ceiling reads it and
        // the school's own evaluation of the prospect.
        (p) => ceiling(p) + 8,
        (p) => {
          const geo = X.geographicFit(p, s.name).score;
          return ceiling(p, geo, M.evaluation(w, p, s.name).potential) + geo * 0.08;
        },
        (p) =>
          M.cpuValue(w, p, s.name) +
          X.recruitingContext(w, p, s.name).geo.score * 0.08 -
          (p.player ? crowding(p.player) : 0),
        (p) =>
          (p.stars < 4 && !p.player) ||
          P.canTarget(
            w,
            p,
            s.name,
            Math.round(
              Math.max(
                10000,
                per *
                  PAY.classOfferWeight(p.rating) *
                  (s.program?.style === 'contender'
                    ? 1.15
                    : s.program?.style === 'value'
                      ? 0.85
                      : 1),
              ) / 5000,
            ) * 5000,
            Math.min(maxTerm(p.player || null), p.preferences.duration === 'security' ? 3 : 1),
            known.get(p.id) || [],
          ),
      );
    });
    // On autopilot the staff only adds offers: any the player made stay as they are.
    const keeps = delegated(w, s.name),
      targetIds = new Set(candidates.map((x) => x.p.id));
    if (!keeps)
      for (const p of offeredBy.get(s.name) || [])
        if (p.status === 'open' && !targetIds.has(p.id))
          p.offers = p.offers.filter((o) => o.school !== s.name);
    // A staff on autopilot works toward the same board a CPU staff keeps at each position, so
    // a stop that opens again adds offers only where that board is short, never a second board.
    const onBoard = new Map<string, number>();
    if (keeps)
      for (const p of offeredBy.get(s.name) || [])
        if (p.status === 'open') onBoard.set(p.position, (onBoard.get(p.position) ?? 0) + 1);
    for (const { p } of candidates) {
      if (keeps && p.offers.some((o) => o.school === s.name)) continue;
      if (keeps) {
        const n = onBoard.get(p.position) ?? 0;
        if (n >= Math.max(2, Math.ceil((posNeeds[p.position] || 1) * 2.5))) continue;
        onBoard.set(p.position, n + 1);
      }
      const amount =
          Math.round(
            Math.max(
              10000,
              per *
                // steep for the best prospects, and positions the market prizes pay more
                (0.4 +
                  Math.min(2.5, POSITION_PAY[p.position] ?? 1) *
                    2 *
                    DM.pow(Math.max(0, (p.rating - 60) / 40), 3)) *
                (s.program?.style === 'contender' ? 1.15 : s.program?.style === 'value' ? 0.85 : 1),
            ) / 5000,
          ) * 5000,
        years = Math.min(maxTerm(p.player || null), p.preferences.duration === 'security' ? 3 : 1);
      p.offers = p.offers.filter((o) => o.school !== s.name);
      p.offers.push({ school: s.name, amount, years });
      // the most this staff will go to for him if another school gets ahead: a program with money
      // to spare goes further above its first offer than one already stretched
      ceilings.set(p.id + '|' + s.name, Math.round((amount * reach) / 5000) * 5000);
    }
    purses.set(s.name, Math.max(0, purse));
  }
  bid(w, pool, ceilings, purses);
  for (const p of pool) {
    p.interest = p.offers
      .slice()
      .sort((a, b) => interestScore(w, p, b) - interestScore(w, p, a))
      .slice(0, 5)
      .map((o) => o.school);
  }
}
/**
 * Bidding for the prospects many programs want. Each round, a staff whose offer a prospect isn't
 * leaning toward raises it a step, up to what he's worth to them, but only with money it has: the
 * offers it leads already claim part of its class budget, and it chases the best prospects first.
 * A staff out of room stops raising, so the deepest collectives win the most battles without the
 * whole market bidding every prospect up.
 */
function bid(
  w: World,
  pool: Recruit[],
  ceilings: Map<string, number>,
  purses: Map<string, number>,
) {
  const contested = pool
    .filter((p) => p.status === 'open' && p.stars >= 4 && p.offers.length > 1)
    .sort((a, b) => b.rating - a.rating || DM.byText(a.id, b.id));
  const leaderOf = (p: Recruit) => {
    let lead = p.offers[0],
      best = -Infinity;
    for (const o of p.offers) {
      const score = interestScore(w, p, o);
      if (score > best) [lead, best] = [o, score];
    }
    return lead;
  };
  for (let round = 0; round < 8; round++) {
    const leads = new Map(contested.map((p) => [p.id, leaderOf(p)])),
      claimed = new Map<string, number>();
    for (const p of contested) {
      const o = leads.get(p.id)!;
      claimed.set(o.school, (claimed.get(o.school) ?? 0) + o.amount);
    }
    let raised = false;
    for (const p of contested) {
      const lead = leads.get(p.id)!;
      for (const o of p.offers) {
        const most = ceilings.get(p.id + '|' + o.school),
          purse = purses.get(o.school);
        if (o === lead || most === undefined || purse === undefined || o.amount >= most) continue;
        const next = Math.min(most, Math.round((o.amount * 1.15) / 5000) * 5000),
          used = claimed.get(o.school) ?? 0;
        if (next <= o.amount || used + next > purse) continue;
        o.amount = next;
        claimed.set(o.school, used + next);
        raised = true;
      }
    }
    if (!raised) break;
  }
}
function sign(w: World, p: Recruit, o: Offer, players?: Map<string, Player>) {
  // A signing changes this school's (and a transfer's former school's) payroll and cash.
  forget(schoolOf(w, o.school));
  p.commitment = o.school;
  p.status = 'signed';
  p.offers = [...p.offers.filter((x) => x.school !== o.school), o];
  if (p.cut && p.player) {
    const joined = clone(p.player);
    joined.school = o.school;
    joined.transfers = (joined.transfers ?? 0) + 1;
    joined.salary = o.amount;
    joined.end = marketYear(w) + o.years;
    w.players.push(joined);
    players?.set(joined.id, joined);
    rosterIndexes.delete(w);
    return;
  }
  if (p.player) {
    const old = players ? players.get(p.player.id) : w.players.find((x) => x.id === p.player!.id);
    if (!old) return;
    const origin = old.school;
    forget(schoolOf(w, origin));
    if (o.school !== origin) {
      if (p.fee) {
        log(schoolOf(w, o.school), w.year, 'Transfer termination · ' + p.name, -p.fee);
        log(schoolOf(w, origin), w.year, 'Transfer release · ' + p.name, p.fee);
      }
      old.transfers = (old.transfers ?? 0) + 1;
      moveSchool(w, old, o.school);
    }
    old.salary = Math.max(0, Math.round(o.amount - (o.school === origin ? 0 : p.fee / o.years)));
    old.end = marketYear(w) + o.years;
  }
}
/** One news item per person's school for a deadline's signings, best signees named first. */
function signingsNews(w: World, signed: Recruit[], transfer: boolean) {
  for (const school of humanSchools(w)) {
    const own = signed
      .filter((p) => p.commitment === school)
      .sort((a, b) => b.rating - a.rating || DM.byText(a.id, b.id));
    if (!own.length) continue;
    const back = own.filter((p) => p.origin === school).length,
      fresh = own.length - back,
      noun = transfer
        ? fresh === 1
          ? 'transfer'
          : 'transfers'
        : fresh === 1
          ? 'signee'
          : 'signees',
      names = own
        .filter((p) => p.origin !== school)
        .slice(0, 3)
        .map((p) => `${p.name} (${p.position})`);
    news(
      w,
      fresh
        ? `${school} adds ${fresh} ${noun}`
        : `${back} ${back === 1 ? 'player re-signs' : 'players re-sign'} with ${school}`,
      [
        names.length
          ? 'Led by ' + names.join(', ') + (fresh > names.length ? ' and more.' : '.')
          : '',
        fresh && back ? `${back} of your own ${back === 1 ? 'player' : 'players'} re-signed.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      school,
    );
  }
}
/** Share of the player budget a staff spends on its high-school class; veterans who re-sign and
 * the portal haul get the rest, the way real rosters split revenue sharing. */
export const FRESHMAN_SHARE = 0.4;
const transfersTaken = (w: World, name: string) =>
  w.transfers.filter((t) => t.commitment === name && t.origin !== name).length;
/** Sets one league rule (league-rules.ts); a basketball field already selected keeps its size. */
export function setLeagueRule(w: World, key: LR.RuleKey, value: unknown) {
  LR.writeRule(w.settings!, key, value);
}
/** Places left under the league's transfer limit, if it has one. */
const underLimit = (w: World, name: string) =>
  w.settings?.transferLimit ? w.settings.transferLimit - transfersTaken(w, name) : Infinity;
/** The freshman class a staff plans for: a quarter of the roster, like every class year. The
 * portal window keeps places open for it until national signing day. */
const freshmanTarget = (w: World, name: string) => Math.round(DIV.rosterLimitOf(w, name) / 4);
/**
 * How many more transfers from other schools a staff-run program takes: it keeps places for the
 * freshman class national signing day still brings, the way real programs balance the two
 * instead of rebuilding through the portal every year. Which positions it fills, and how many,
 * follows its position needs (see affordable).
 */
export function portalRoom(w: World, name: string) {
  const fresh = commitments(w, name).length;
  return Math.max(
    0,
    Math.min(
      underLimit(w, name),
      budget(w, name).spots - Math.max(0, freshmanTarget(w, name) - fresh),
    ),
  );
}
/**
 * Places a staff-run program keeps out of its early signing class for the portal, by position:
 * each starting place whose starter is leaving with no returning player ready to take it. Real
 * staffs plan this way, filling immediate holes with experienced transfers and building depth
 * with freshmen, so even full rosters keep a few places for a targeted portal haul.
 */
export function portalHolds(w: World, name: string) {
  return schoolMemo(w, name, 'portalHolds', () => {
    const all = roster(w, name),
      back = new Set(returning(w, name)),
      holds: Record<string, number> = {};
    for (const pos of POSITIONS) {
      const n = PORTAL.STARTERS[pos] ?? 1,
        group = all.filter((p) => p.position === pos).sort((a, b) => b.ability - a.ability),
        starters = group.slice(0, n);
      if (!starters.length) continue;
      // ready: within a step of the weakest starter the program has now
      const bar = starters[starters.length - 1].ability - 3,
        staying = starters.filter((p) => back.has(p)).length,
        ready = group.slice(n).filter((p) => back.has(p) && p.ability >= bar).length;
      holds[pos] = Math.max(0, n - staying - ready);
    }
    return holds;
  });
}
/** The smallest roster any school takes into a season; staff fill gaps below it. */
export const ROSTER_FLOOR = 86;
/** The most high-school signees any program takes in one class. */
export const CLASS_LIMIT = 30;
/** A class the staff rounds out for a school that left its recruiting alone. */
export const STAFF_CLASS = 25;
/** The most a player's own read of a school can move his choice on decision day, in fit points. */
export const CHOICE_SWAY = 2;
/**
 * The least a school can offer to lead a player's bids: from his going rate (`suggestedOffer`)
 * up, in $5,000 steps, to `most`. Leading means ahead of every rival with its coming visits at
 * their best, by more than his own read on decision day can swing (`CHOICE_SWAY`), so the offer
 * wins. Zero when no amount up to `most` leads, so a
 * staff never suggests an offer that would lose.
 */
export function leadingOffer(
  w: World,
  p: Recruit,
  school: string,
  years: number,
  most: number,
  /** Other picks at his position who sign before him on decision day. */
  ahead = 0,
) {
  // a rival's visits still to come at this deadline count at their best
  const rival = Math.max(
      -Infinity,
      ...p.offers
        .filter((o) => o.school !== school)
        .map((o) => interestScore(w, p, o) + VIS.visitsAhead(w, p, o.school)),
    ),
    // the picks ahead of him take playing time he would otherwise be promised
    fit = R.fitBreakdown(w, p, { school, amount: 0, years }),
    minutes = fit.rows.find((r) => r.key === 'playingTime'),
    lost =
      ahead && minutes ? (minutes.score - R.playingTime(w, p, school, ahead)) * minutes.weight : 0,
    leads = (amount: number) =>
      interestScore(w, p, { school, amount, years }) - lost > rival + CHOICE_SWAY;
  let lo = suggestedOffer(w, p, school),
    hi = Math.floor(most / 5000) * 5000;
  if (lo > hi || !leads(hi)) return 0;
  if (leads(lo)) return lo;
  // the score only rises with the amount, so the least leading step is found by halving
  while (hi - lo > 5000) {
    const mid = lo + Math.floor((hi - lo) / 10000) * 5000;
    if (leads(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
/**
 * The staff's suggested signees for a person's class: the positions the roster plan is short at
 * first, then the best prospects for the roster's other open places up to a normal class. Each
 * pick is the least offer that leads his bids, within the player budget, so an approved pick
 * signs. Nothing signs unless the person makes the offer.
 */
export function staffSigningPicks(w: World, school = w.user) {
  if (delegated(w, school)) return [];
  const declined = new Set(w.staffDeclined?.[school] ?? []),
    offered = heldByOffers(w, school),
    out: { recruit: Recruit; amount: number; years: number }[] = [];
  // In the transfer window the staff suggests keeping the school's own portal entrants still
  // under contract, at what it takes to lead their offers while the budget covers it.
  if (w.phase === 'transfers') {
    const rooms = [0, 1, 2, 3, 4].map((i) => M.financialBidRoom(w, school, i) - offered.money(i));
    for (const p of w.transfers
      .filter((p) => {
        const old = p.player && w.players.find((x) => x.id === p.player!.id);
        return (
          p.status === 'open' &&
          old?.school === school &&
          old.end > marketYear(w) &&
          !declined.has(p.id) &&
          !p.offers.some((o) => o.school === school)
        );
      })
      .sort((a, b) => b.rating - a.rating || DM.byText(a.id, b.id))) {
      const old = w.players.find((x) => x.id === p.player!.id)!,
        years = Math.max(1, Math.min(maxTerm(p.player!), old.end - marketYear(w))),
        credit = (i: number) => (old.end > marketYear(w) + i ? old.salary : 0),
        most = Math.min(
          ...Array.from({ length: years }, (_, i) => (rooms[i] ?? rooms.at(-1)!) + credit(i)),
        ),
        amount = leadingOffer(w, p, school, years, most);
      if (amount <= 0) continue;
      out.push({ recruit: p, amount, years });
      for (let i = 0; i < years; i++) if (i < rooms.length) rooms[i] -= amount - credit(i);
    }
    return out;
  }
  const held = [...returning(w, school), ...commitments(w, school)],
    // offers already out hold their places and money, so approved picks are a finished class
    signed = commitments(w, school).length + offered.spots,
    b = budget(w, school),
    room = Object.fromEntries(
      POSITIONS.map((pos, i) => [
        pos,
        mixOf(w, school)[i] -
          held.filter((x) => x.position === pos).length -
          (offered.positions[pos] ?? 0),
      ]),
    ),
    // the needs the roster plan shows, less the offers already out at each position
    short = Object.fromEntries(
      rosterPlan(w, school).map((d) => [
        d.position,
        Math.max(0, d.shortage - (offered.positions[d.position] ?? 0)),
      ]),
    );
  // the open places of a full roster, up to a normal class, the way a staff-run program fills
  const spots = Math.min(b.spots - offered.spots, STAFF_CLASS - signed),
    money = Math.max(0, b.available - offered.money(0));
  // The staff ranks the prospects left the way a CPU staff of this program would (M.cpuValue: its
  // own evaluation, style and needs), so the program's standing decides how high it aims.
  const value = new Map<string, number>(),
    pool = w.recruits
      .filter(
        (p) =>
          p.status === 'open' &&
          room[p.position] > 0 &&
          !declined.has(p.id) &&
          !p.offers.some((o) => o.school === school),
      )
      .map((p) => (value.set(p.id, M.cpuValue(w, p, school)), p))
      .sort((a, b) => value.get(b.id)! - value.get(a.id)! || DM.byText(a.id, b.id)),
    // offers already out at his position to players rated at least as high sign before him too
    outAhead = new Map(
      pool.map((p) => [
        p.id,
        w.recruits.filter(
          (o) =>
            o.status === 'open' &&
            o.position === p.position &&
            o.rating >= p.rating &&
            o.offers.some((x) => x.school === school),
        ).length,
      ]),
    ),
    // a pick dropped for losing to the picks above him is not tried again
    lost = new Set<string>();
  // Better prospects decide first on signing day, so each pick sees the picks rated above him at
  // his position already signed (the staff's other picks and the offers already out).
  const ahead = (p: Recruit) =>
    outAhead.get(p.id)! +
    out.filter(
      (y) => y.recruit !== p && y.recruit.position === p.position && y.recruit.rating >= p.rating,
    ).length;
  // Fill the open places, then price every pick against the picks above him and drop one that
  // can no longer win. A drop frees money and a place, so fill again until nothing changes: the
  // list is then the whole class, and approving every pick leaves nothing more to suggest.
  for (let settled = false; !settled; ) {
    settled = true;
    // first the positions the plan is short at, then the best of the rest for the open places
    for (const need of [true, false])
      for (const p of pool) {
        if (out.length >= spots) break;
        const taken = (pos: string) => out.filter((x) => x.recruit.position === pos).length;
        if (
          lost.has(p.id) ||
          out.some((x) => x.recruit === p) ||
          room[p.position] - taken(p.position) <= 0 ||
          (need && short[p.position] - taken(p.position) <= 0)
        )
          continue;
        // every pick is a real offer the budget covers: the staff never pads the list with $0
        // places (the walk-on fill covers a short roster, and the player can still offer anyone)
        const years = p.preferences.duration === 'security' ? 3 : 1,
          left = money - out.reduce((n, x) => n + x.amount, 0),
          amount = leadingOffer(w, p, school, years, left, ahead(p));
        if (amount > 0) out.push({ recruit: p, amount, years });
      }
    let left = money;
    for (const x of out) {
      const amount = leadingOffer(w, x.recruit, school, x.years, left, ahead(x.recruit));
      if (amount <= 0) {
        out.splice(out.indexOf(x), 1);
        lost.add(x.recruit.id);
        settled = false;
        break;
      }
      x.amount = amount;
      left -= amount;
    }
  }
  return out;
}
/**
 * Prospects left without an affordable NIL deal still sign on national signing day. Each takes
 * the best-fitting scholarship-only place among staff-run programs with room at his position, so
 * talent is not lost to walk-ons when collectives run dry. Under the House settlement there's no
 * signee cap, but no program signs more than a normal class: roster room past it is filled by
 * walk-ons. People who run their own recruiting sign only the players they offered; the staff's
 * picks (`staffSigningPicks`) are suggestions they approve before the deadline.
 */
function scholarshipSignings(w: World) {
  const schools = w.schools.map((s) => s.name).filter((n) => !isHuman(w, n) || delegated(w, n)),
    room = new Map(
      schools.map((n) => {
        const held = [...returning(w, n), ...commitments(w, n)];
        return [
          n,
          {
            spots: Math.min(budget(w, n).spots, CLASS_LIMIT - commitments(w, n).length),
            positions: Object.fromEntries(
              POSITIONS.map((pos, i) => [
                pos,
                mixOf(w, n)[i] - held.filter((x) => x.position === pos).length,
              ]),
            ),
          },
        ];
      }),
    );
  for (const p of w.recruits
    .filter((p) => p.status === 'open')
    .sort((a, b) => b.rating - a.rating || DM.byText(a.id, b.id))) {
    const years = p.preferences.duration === 'security' ? 3 : 1;
    let best: Offer | null = null,
      score = -Infinity;
    for (const school of schools) {
      const r = room.get(school)!;
      if (r.spots <= 0 || r.positions[p.position] <= 0) continue;
      const o = { school, amount: 0, years },
        value = interestScore(w, p, o);
      if (value > score) {
        score = value;
        best = o;
      }
    }
    if (!best) continue;
    sign(w, p, best);
    const r = room.get(best.school)!;
    r.spots--;
    r.positions[p.position]--;
  }
}
/** What a signing deadline settles for the player's school, for the review before it. */
export function signingOutlook(w: World) {
  const transfer = w.phase === 'transfers',
    pool = transfer ? w.transfers : w.recruits,
    b = budget(w),
    offers = pool.filter(
      (r) => r.status === 'open' && r.offers.some((o) => o.school === w.user),
    ).length,
    // the staff's suggested signees still waiting on the person's approval
    staff = ['final', 'transfers'].includes(w.phase) ? staffSigningPicks(w).length : 0;
  return {
    transfer,
    offers,
    spots: Math.max(0, b.spots),
    available: b.available,
    signed: b.signed,
    staff,
  };
}
// Signings forget the schools they touch, so cached bid room never outlives a payroll change.
function resolve(w: World, transfer: boolean, early = false) {
  if (!early) VIS.completeOffseasonVisits(w, transfer);
  memoScope(() => resolveSignings(w, transfer, early));
}
function resolveSignings(w: World, transfer: boolean, early: boolean) {
  // CPU schools make their last offers when a signing stop opens (see openSigningStop), so the
  // board a person answers is the one the deadline settles: no school rebids after them.
  const pool = transfer ? w.transfers : w.recruits,
    // Signings change players' fields, never the list, so one id index serves the pass.
    players = new Map<string, Player>();
  for (const x of w.players) if (!players.has(x.id)) players.set(x.id, x);
  const open = pool
      .filter((p) => p.status === 'open' && (!early || p.early))
      .sort((a, b) => b.rating - a.rating),
    // Everyone still open before the deadline, so its news names who signed in it.
    before = pool.filter((p) => p.status === 'open');
  const label = transfer ? 'Transfers choose their schools' : 'Recruits make their decisions';
  progress(label, 0);
  // People's offers that no longer fit once earlier signings used up the budget or roster spots.
  const lapsed = new Map<string, string[]>();
  for (const [i, p] of open.entries()) {
    if (i % 250 === 0) progress(label, i / open.length);
    let offers = p.offers.filter((o) => affordable(w, p, o));
    for (const o of p.offers)
      if (!offers.includes(o) && isHuman(w, o.school))
        lapsed.set(o.school, [...(lapsed.get(o.school) || []), p.name]);
    if (p.player) {
      const old = players.get(p.player.id);
      // a staff-run program keeps its own portal entrant under contract on his deal; a person
      // keeps him only by approving the staff's suggestion (an offer, in Staff Picks)
      if (old && old.end > marketYear(w) && staffRuns(w, old.school))
        offers.push({
          school: old.school,
          amount: old.salary,
          years: Math.max(1, old.end - marketYear(w)),
        });
    }
    if (!offers.length) continue;
    offers = offers
      .map((o) => ({
        o,
        score:
          interestScore(w, p, o) +
          seeded(w.seed + ':choice:' + w.year + ':' + p.id + ':' + o.school)() * CHOICE_SWAY,
      }))
      .sort((a, b) => b.score - a.score || DM.byText(a.o.school, b.o.school))
      .map((x) => x.o);
    const selected = offers[0];
    sign(w, p, selected, players);
  }
  for (const [school, names] of lapsed)
    news(
      w,
      `${names.length} offer${names.length === 1 ? '' : 's'} ran out of budget`,
      `Earlier signings used up the player budget or roster spots, so ${
        names.length === 1 ? 'this offer' : 'these offers'
      } lapsed: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}.`,
      school,
    );
  if (!transfer && !early) scholarshipSignings(w);
  signingsNews(
    w,
    before.filter((p) => p.status === 'signed'),
    transfer,
  );
  if (early) w.lastEarly = w.year;
  if (w.commissioner) COMM.eachOffice(w, () => COMM.signingNews(w, transfer, early));
  else
    news(
      w,
      early
        ? 'Early signing day complete'
        : transfer
          ? 'Transfer window complete'
          : 'National signing day complete',
      early
        ? 'Your signed class is reserved. Remaining prospects stay available for the final day.'
        : 'Review your roster and remaining budget.',
    );
}
/** One conference's (or one division's) standings rows in tiebreaker order, as every screen shows them. */
/** A conference's table in finishing order. The overall record counts every game the school
 * has played, title game, bowl and playoff included; the conference record is the league's. */
export function conferenceStandings(w: World, confId: string, teams?: string[]) {
  const rows = new Map(standings(w).map((r) => [r.team, r]));
  return PS.conferenceOrder(w, confId, teams).map((t) => {
    const r = rows.get(t)!,
      all = PS.record(w, t);
    return { ...r, w: all.wins, l: all.losses, pct: all.wins / Math.max(1, all.wins + all.losses) };
  });
}
export function standings(w: World) {
  return competition.standings(w.season) as {
    team: string;
    conference: string;
    confId: string;
    tier: string;
    w: number;
    l: number;
    cw: number;
    cl: number;
    pct: number;
    cpct: number;
    sos: number;
  }[];
}
/**
 * A head coach's career record and titles (conference and national) as the coach card shows
 * them: what earlier seasons added (`Coach.wins`, `losses`, `titles`, credited at the carousel)
 * plus the season being played.
 */
export function coachCareer(w: World, c: STAFF.Coach) {
  if (!c.school || c.role !== 'HC') return { wins: c.wins, losses: c.losses, titles: c.titles };
  const now = PS.record(w, c.school);
  return {
    wins: c.wins + now.wins,
    losses: c.losses + now.losses,
    titles: c.titles + seasonTitles(w, c.school),
  };
}
/** Titles a school has won in the season being played: its conference's and the national one. */
function seasonTitles(w: World, school: string) {
  const national = FCS.fcsTeam(w, school) ? FCS.bracket(w).champion : bracket(w).champion;
  return Number(PS.wonConference(w, school)) + Number(national === school);
}
export function bracket(w: World) {
  return (
    w.field.length
      ? competition.bracket(w.field, w.picks)
      : {
          rounds: Array.from({ length: competition.roundCount(PS.playoffSize(w)) }, () => []),
          champion: null,
          completed: 0,
        }
  ) as {
    rounds: {
      id: string;
      a: string | null;
      b: string | null;
      bye: boolean;
      winner: string | null;
      pair: string;
    }[][];
    champion: string | null;
    completed: number;
  };
}
/** An archived season's playoff bracket rebuilt from its field and picks, with its round names. */
export function archivedBracket(h: World['history'][number]) {
  if (!h.field?.length || !h.picks) return null;
  const b = competition.bracket(h.field, h.picks) as ReturnType<typeof bracket>;
  return { rounds: b.rounds, names: competition.roundNames(h.field.length) as string[] };
}
/** Stores a finished play-by-play game's box score and who played in it. */
function recordMatch(w: World, m: FB.Match, keepLog: boolean) {
  ST.recordBox(w, FB.matchBox(m, keepLog));
  PORTAL.recordStarts(w, m);
  if (m.phase === 'final')
    for (const school of [m.home, m.away]) {
      const played = appearances(m, school);
      for (const p of roster(w, school)) {
        if (played.has(p.id)) p.games = (p.games || 0) + 1;
        // a half sat out is served; one ejected in the second half sits the next game's first
        if (m.sitNext?.includes(p.id)) p.sitsHalf = true;
        else delete p.sitsHalf;
      }
    }
}
function simulateGame(w: World, g: Game) {
  if (!w.settings?.simulationMode || w.settings.simulationMode === 'roster') {
    const m = FB.simulateMatch(FB.startMatch(w, g), 'game');
    g.homeScore = m.homeScore;
    g.awayScore = m.awayScore;
    g.winner = m.homeScore > m.awayScore ? g.home : g.away;
    recordMatch(w, m, keepsLog(w, g.home, g.away));
    return;
  }
  const r = seeded(`${w.seed}:${w.year}:${g.id}`),
    p = winProbability(w, g.home, g.away),
    homeWins = r() < p;
  let a = Math.max(3, Math.round(21 + (strength(w, g.home) - 60) * 0.25 + r() * 20)),
    b = Math.max(3, Math.round(21 + (strength(w, g.away) - 60) * 0.25 + r() * 20));
  if (a > b !== homeWins) [a, b] = [Math.max(a, b), Math.min(a, b)];
  if (homeWins && a <= b) a = b + 3;
  if (!homeWins && b <= a) b = a + 3;
  g.homeScore = a;
  g.awayScore = b;
  g.winner = homeWins ? g.home : g.away;
  ST.trackGame(w, g);
}
/** The user's unplayed game with this id that can be coached now: this week's, a title game, a bowl or playoff game. */
/** In an online league, the member this school plays in that game (an online game). */
export function headToHead(w: World, id: string) {
  if (!w.league || w.league.commissioners) return null;
  try {
    const { game } = coachableGame(w, id),
      opponent = game.home === w.user ? game.away : game.home;
    return w.league.humans.includes(opponent)
      ? { opponent, home: game.home === w.user, game }
      : null;
  } catch {
    return null;
  }
}
type QuickMatchup = { home: string; away: string; user: string; seed: string };
/**
 * A quick game from the main menu, played live: one game between two schools of the standard
 * universe, outside any dynasty. The same seed gives both devices the same game.
 */
export function quickGame(o: QuickMatchup): {
  world: World;
  start: Extract<Start, { sport: 'football' }>;
} {
  const w = quickWorld();
  w.user = o.user;
  // the teams are the quick world's; the game's own luck comes from its seed
  w.seed = o.seed;
  const game: Game = {
    id: 'quick',
    home: o.home,
    away: o.away,
    week: w.week,
    kind: 'nonconference',
    winner: null,
  };
  const match = FB.startMatch(w, game, false);
  return { world: w, start: { sport: 'football', match, numbers: numbersOf(w, match) } };
}
/** A standalone basketball matchup against the computer on the home school's floor. */
export function quickHoopsGame(o: QuickMatchup): { world: World; live: HLIVE.LiveGame } {
  const world = quickWorld('mbb');
  world.hoops!.user = o.user;
  world.seed = o.seed;
  return {
    world,
    live: {
      key: 'quick',
      sport: 'mbb',
      home: o.home,
      away: o.away,
      neutral: false,
      wk: world.calendar!.week,
      d: 0,
      kind: 'n',
    },
  };
}
/** Each sport's quick games use the same starting rosters as its school picker. */
function quickWorld(sport: CAL.Sport = 'football') {
  return createWorld({
    name: 'Quick game',
    user: ORIGINAL_SCHOOLS.find((f) => f.division !== 'FCS')!.name,
    seed: 'quick-game-teams',
    ...(sport === 'mbb' ? { sports: [sport] } : {}),
  });
}

/** The local coach's standard roster, without a schedule, opponents or recruiting class. */
export function quickLineup(sport: CAL.Sport, school: string) {
  activateSchools([], true);
  if (sport === 'mbb') {
    if (!hoopsConferences(sport).some((c) => c.teams.includes(school)))
      throw Error('Choose a school.');
    return { sport, team: HLIVE.quickBasketballTeam(baseHoopsRoster(sport, school)) };
  }
  if (!schoolFact(school)) throw Error('Choose a school.');
  const roster = baseFootballRoster(school);
  const numbers = rosterNumbersFor(roster);
  return {
    sport,
    players: roster
      .filter((p) => !p.redshirt)
      .map(({ id, name, position, ability }) => ({
        id,
        name,
        position,
        ability,
        number: numbers.get(id) ?? 0,
      })),
  };
}
export type QuickLineup = ReturnType<typeof quickLineup>;

export type QuickTeam = {
  name: string;
  conference: string;
  city: string;
  state: string;
  overall: number;
  offense: number;
  defense: number;
};
const QUICK_OFFENSE = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5 },
  QUICK_DEFENSE = { DL: 4, LB: 3, CB: 2, S: 2 };
/** The schools a quick game coach picks from, with their team, offense and defense ratings. */
export function quickTeams(sport: CAL.Sport = 'football'): QuickTeam[] {
  if (sport === 'mbb') {
    activateSchools([], true);
    return hoopsConferences(sport).flatMap((c) =>
      c.teams.map((name) => {
        const f = HOOPS_SCHOOL(name);
        return {
          name,
          conference: c.name,
          city: f?.city ?? '',
          state: f?.state ?? '',
          ...teamRatings(sport, name),
        };
      }),
    );
  }
  const w = quickWorld();
  const unit = (name: string, starters: Record<string, number>) => {
    const ps = roster(w, name)
      .filter((p) => !p.redshirt)
      .sort((a, b) => b.ability - a.ability);
    let total = 0,
      count = 0;
    for (const [pos, needed] of Object.entries(starters)) {
      const group = ps.filter((p) => p.position === pos).slice(0, needed);
      total +=
        group.reduce((n, p) => n + P.playerIdentity(w, p).effective, 0) +
        (needed - group.length) * 20;
      count += needed;
    }
    return Math.round(total / count);
  };
  return w.schools.map((s) => {
    const f = schoolFact(s.name);
    return {
      name: s.name,
      conference: conferenceOf(w, s.name)?.name ?? '',
      city: f?.city ?? '',
      state: f?.state ?? '',
      overall: Math.round(strength(w, s.name)),
      offense: unit(s.name, QUICK_OFFENSE),
      defense: unit(s.name, QUICK_DEFENSE),
    };
  });
}
/** A scheduled game played live: the match its kickoff starts from, a full-length game. */
export function liveMatch(w: World, id: string) {
  const { game, playoff } = coachableGame(w, id);
  return FB.startMatch(w, game, playoff);
}
/** Each player's jersey number in a match, for the live engine's lineups. */
export function matchNumbers(w: World, m: FB.Match) {
  const numbers = numbersOf(w, m);
  return (id: string) => numbers[id] ?? 0;
}
/** The same numbers as a plain record, for an online game's start (live/online.ts). */
function numbersOf(w: World, m: FB.Match) {
  const numbers: Record<string, number> = {};
  for (const s of [m.home, m.away])
    for (const p of roster(w, s)) numbers[p.id] = jerseyOf(w, p) ?? 0;
  return numbers;
}
/**
 * An online game's start between two league members (live/online.ts), built by the home device
 * from the league's shared world seated at its own school: what the league's step plays the
 * game again from (`footballVersus`, `hoopsVersus`).
 */
export function versusStart(
  shared: World,
  school: string,
  game: { sport: 'football'; id: string } | { sport: HSport; key: string },
): Start {
  const w: World = {
    ...shared,
    user: school,
    ...(shared.hoops ? { hoops: { ...shared.hoops, user: school } } : {}),
  };
  if (game.sport === 'football') {
    const match = versusMatch(w, game.id);
    return { sport: 'football', match, numbers: numbersOf(w, match) };
  }
  const live = HLIVE.liveGame(w, game.sport, game.key);
  if (!live.versus) throw Error('Online games are between two league members.');
  return { sport: 'hoops', opts: HLIVE.liveOptions(w, live), ...(live.ev ? { ev: live.ev } : {}) };
}
/** An online game's match: the same whichever member's world builds it (the home school's
 *  seat), so both devices and the league's turn play the same game. */
function versusMatch(w: World, id: string) {
  const h = headToHead(w, id);
  if (!h) throw Error('Online games are between two league members.');
  return liveMatch({ ...w, user: h.game.home }, id);
}
function coachableGame(w: World, id: string) {
  if (w.commissioner) throw Error('Commissioners watch games. Member schools coach them.');
  let game = w.season.games.find((g) => g.id === id);
  let playoff = false;
  if (id.startsWith('playoff:')) {
    if (w.phase !== 'playoff') throw Error('The playoff is not active.');
    const rounds = bracket(w).rounds;
    let ri = 0;
    const bg = rounds
      .flatMap((r, i) => r.map((g) => ({ ...g, ri: i })))
      .find((g) => 'playoff:' + g.id === id);
    if (!bg || !bg.a || !bg.b || bg.bye || bg.winner)
      throw Error('Choose an available playoff game.');
    ri = bg.ri;
    game = {
      id: id,
      home: bg.a,
      away: bg.b,
      week: playoffWeek(w, ri),
      kind: 'playoff',
      winner: null,
      neutral: playoffNeutral(w, ri),
    };
    playoff = true;
  }
  if (id.startsWith('fcs:') && !PS.isPostseasonId(id)) {
    if (!['championship', 'playoff'].includes(w.phase))
      throw Error('The FCS playoff is not active.');
    const rounds = FCS.bracket(w).rounds,
      ri = FCS.openRound(w),
      bg = ri < 0 ? undefined : rounds[ri].find((g) => FCS.gameId(g.id) === id);
    if (!bg || !bg.a || !bg.b || bg.bye || bg.winner)
      throw Error('Choose an available FCS playoff game.');
    game = FCS.playoffGame(w, ri, { id: bg.id, a: bg.a, b: bg.b }) as Game;
    playoff = true;
  }
  let post = false;
  if (PS.isPostseasonId(id)) {
    const pg = PS.findGame(w, id);
    // a title game can be coached from early signing day's stop, which shares its week
    const phases = pg?.kind === 'bowl' ? ['playoff'] : ['championship', 'early'];
    if (!pg || !phases.includes(w.phase)) throw Error('That postseason game is not available.');
    game = PS.asGame(pg);
    post = true;
  }
  if (
    !game ||
    game.winner ||
    ![game.home, game.away].includes(w.user) ||
    (!playoff && !post && (w.phase !== 'regular' || game.week !== w.week))
  )
    throw Error('Choose your unplayed game in the current week.');
  return { game, playoff };
}
/** Sets the FCS playoff field and announces the user's place in it. */
function openFcsPlayoff(w: World) {
  const f = FCS.fcsSeason(w);
  if (!f || f.field.length) return;
  FCS.openPlayoff(w);
  if (!DIV.isFcs(w, w.user) || w.commissioner) return;
  const size = f.field.length,
    byes = DM.pow(2, competition.roundCount(size)) - size,
    seed = f.field.indexOf(w.user) + 1;
  news(
    w,
    `The ${size}-team FCS playoff field is set`,
    seed
      ? `${w.user} is the No. ${seed} seed` + (seed <= byes ? ' with a first-round bye.' : '.')
      : byes
        ? `${byes === 1 ? 'The top seed has a first-round bye' : `The top ${byes} seeds have first-round byes`}; the final is at a neutral site.`
        : 'The final is at a neutral site.',
  );
}
/** Whether the user's FCS school still has a playoff game to play. */
function fcsUserAlive(w: World) {
  if (w.commissioner || !FCS.fcsSeason(w)?.field.includes(w.user)) return false;
  return FCS.bracket(w).rounds.some((r) =>
    r.some((g) => !g.bye && !g.winner && (g.a === w.user || g.b === w.user)),
  );
}
/** Plays the FCS bracket's next round. */
function playFcsRound(w: World) {
  const b = FCS.bracket(w),
    ri = FCS.openRound(w);
  if (ri < 0) return false;
  for (const g of b.rounds[ri]) {
    if (!g.a || !g.b || g.bye || g.winner) continue;
    const game = FCS.playoffGame(w, ri, { id: g.id, a: g.a, b: g.b }) as Game;
    let win: string;
    if (!w.settings?.simulationMode || w.settings.simulationMode === 'roster') {
      const m = FB.simulateMatch(FB.startMatch(w, game, true));
      win = m.homeScore > m.awayScore ? g.a : g.b;
      recordMatch(w, m, keepsLog(w, g.a, g.b));
    } else
      win = seeded(`${w.seed}:${w.year}:${game.id}`)() < winProbability(w, g.a, g.b) ? g.a : g.b;
    FCS.pick(w, g.id, win);
  }
  const champion = FCS.champion(w);
  if (champion)
    news(
      w,
      champion + ' wins the FCS national championship',
      'The final was played at a neutral site.',
    );
  return true;
}
/** The Legacy Classic between the Mid-Atlantic and Delta champions, played with the bowls. */
function playCelebration(w: World) {
  const g = FCS.fcsSeason(w)?.celebration;
  if (g && !g.winner) playPostseasonGame(w, g);
}
/** Plays the bowls the user is not coaching and the next playoff round. False when none is left. */
function simulatePlayoffRound(w: World, everyone = false) {
  for (const g of PS.postseasonOf(w)?.bowls || [])
    if (!g.winner && (everyone || ![g.home, g.away].some((n) => n === w.user && !w.commissioner)))
      playPostseasonGame(w, g);
  const celebration = w.fcs?.celebration;
  if (
    celebration &&
    !celebration.winner &&
    (everyone || ![celebration.home, celebration.away].some((n) => n === w.user && !w.commissioner))
  )
    playCelebration(w);
  // The FCS bracket plays its next round alongside each FBS round.
  const fcsPlayed = FCS.openRound(w) >= 0 && (playFcsRound(w), true);
  const b = bracket(w),
    round = b.rounds.find((r) => r.some((g) => g.a && g.b && !g.bye && !g.winner));
  if (!round) return fcsPlayed;
  for (const g of round) {
    if (!g.a || !g.b || g.bye || g.winner) continue;
    let win: string;
    if (!w.settings?.simulationMode || w.settings.simulationMode === 'roster') {
      const ri = b.rounds.indexOf(round),
        m = FB.simulateMatch(
          FB.startMatch(
            w,
            {
              id: 'playoff:' + g.id,
              home: g.a,
              away: g.b,
              week: playoffWeek(w, ri),
              kind: 'playoff',
              winner: null,
              neutral: playoffNeutral(w, ri),
            },
            true,
          ),
        );
      win = m.homeScore > m.awayScore ? g.a : g.b;
      recordMatch(w, m, keepsLog(w, g.a, g.b));
    } else
      win =
        seeded(`${w.seed}:${w.year}:playoff:${g.id}`)() < winProbability(w, g.a, g.b) ? g.a : g.b;
    w.picks = competition.pickBracket(w.field, w.picks, g.id, win);
  }
  PS.recordPlayoffPolls(w);
  return true;
}
/** Calendar mode: plays the next playoff round, the user's game included when it wasn't coached. */
export function playPlayoffRound(w: World, everyone = true) {
  return simulatePlayoffRound(w, everyone);
}
/** Calendar mode: plays every remaining bowl game. */
/** Plays the bowls not yet played, or only those dated by calendar week `through`. */
export function playBowls(w: World, through = Infinity) {
  for (const g of PS.postseasonOf(w)?.bowls || [])
    if (!g.winner && (g.at ?? 0) <= through) playPostseasonGame(w, g);
}
/** Games whose play-by-play is kept for the box score's play log: people's own games. */
function keepsLog(w: World, home: string, away: string) {
  return isHuman(w, home) || isHuman(w, away);
}
/** Writes a finished live (or replayed) game into the season, bracket and box scores. */
function commitLive(w: World, m: FB.Match) {
  if (m.playoff && m.id.startsWith('fcs:'))
    FCS.pick(w, m.id, m.homeScore > m.awayScore ? m.home : m.away);
  else if (m.playoff) {
    w.picks = competition.pickBracket(
      w.field,
      w.picks,
      m.id.replace('playoff:', ''),
      m.homeScore > m.awayScore ? m.home : m.away,
    );
    PS.recordPlayoffPolls(w);
  } else if (PS.isPostseasonId(m.id)) {
    const g = PS.findGame(w, m.id);
    if (!g || g.winner) throw Error('This game has already been completed.');
    g.homeScore = m.homeScore;
    g.awayScore = m.awayScore;
    g.winner = m.homeScore > m.awayScore ? m.home : m.away;
  } else {
    const g = w.season.games.find((g) => g.id === m.id);
    if (!g || g.winner) throw Error('This game has already been completed.');
    g.homeScore = m.homeScore;
    g.awayScore = m.awayScore;
    g.winner = m.homeScore > m.awayScore ? m.home : m.away;
    if (g.scheduleInviteId)
      settleScheduleGuarantee(
        w,
        'football',
        w.year,
        g.home,
        g.away,
        !!g.neutral,
        !!g.winner,
        g.scheduleInviteId,
      );
  }
  recordMatch(w, m, true);
  m.committed = true;
}
const ARCHIVED_SCHEDULES = 10;
/**
 * The four-game rule: a player who appeared in four or fewer games keeps the season of
 * eligibility, once in his career. Only seasons played on the play-by-play engine count games.
 */
export const REDSHIRT_GAMES = 4;
export const IN_SEASON: Phase[] = ['regular', 'early', 'championship', 'playoff'];
/** Whether the user can switch a player's redshirt now, and why not. */
export function redshirtBlock(w: World, p: Player) {
  if (!IN_SEASON.includes(w.phase)) return 'Redshirts are set during the season.';
  if (p.redshirted) return 'Redshirt already used.';
  if (p.year >= 4) return 'Final year of eligibility.';
  if (!p.redshirt && (p.games || 0) > REDSHIRT_GAMES)
    return `Played ${p.games} games; the limit is ${REDSHIRT_GAMES}.`;
  return '';
}
function fourGameRedshirts(w: World) {
  if (w.settings?.simulationMode && w.settings.simulationMode !== 'roster') return;
  const tracked = new Set(w.players.filter((p) => p.games).map((p) => p.school)),
    kept: Player[] = [];
  for (const p of w.players)
    if (
      tracked.has(p.school) &&
      !p.redshirt &&
      !p.redshirted &&
      p.year < 4 &&
      (p.games || 0) <= REDSHIRT_GAMES
    ) {
      p.redshirt = true;
      if (isHuman(w, p.school)) kept.push(p);
    }
  const own = kept.filter((p) => p.school === w.user);
  if (own.length)
    news(
      w,
      own.length +
        (own.length === 1 ? ' player keeps' : ' players keep') +
        ' a year of eligibility',
      'Four-game rule: ' +
        own
          .slice(0, 6)
          .map((p) => p.name + ' (' + p.position + ', ' + (p.games || 0) + ' games)')
          .join(', ') +
        (own.length > 6 ? ' and ' + (own.length - 6) + ' more' : '') +
        '.',
      w.user,
    );
}
function settleSeason(w: World) {
  settleSeasonGuarantees(w, 'football');
  // Gates are booked on the team that played them, before the four-game rule redshirts anyone.
  for (const g of w.season.games) g.gate = X.gateRevenue(w, g);
  fourGameRedshirts(w);
  ST.settleStatistics(w, bracket(w).champion || w.field[0]);
  TV.settleMedia(w);
  const champion = bracket(w).champion || w.field[0],
    rows = standings(w),
    { wins: userWins, losses: userLosses } = PS.record(w, w.user),
    payouts = new Map(PS.bowlPayouts(w)),
    fcsPayouts = new Map<string, number>(),
    fcsChampion = FCS.champion(w);
  for (const [name, n] of FCS.payouts(w)) fcsPayouts.set(name, (fcsPayouts.get(name) || 0) + n);
  if (!w.history.some((h) => h.year === w.year))
    w.history.unshift({
      year: w.year,
      champion,
      record: `${userWins}–${userLosses}`,
      classRank: 1 + w.schools.filter((s) => classScore(w, s.name) > classScore(w, w.user)).length,
    });
  for (const s of w.schools) {
    const rec = rows.find((t) => t.team === s.name)!;
    const attrs = R.schoolAttributes(s),
      seasonSuccess =
        30 +
        (rec.w / Math.max(1, rec.w + rec.l)) * 65 +
        (champion === s.name || fcsChampion === s.name ? 5 : 0);
    // The season's books close on the standing the program carried through it, so this season's
    // results (and the booster giving that follows them) count from next year.
    const f = M.finance(w, s.name);
    s.attributes = {
      ...attrs,
      recentSuccess: Math.round(attrs.recentSuccess! * 0.65 + seasonSuccess * 0.35),
      tradition: Math.round((attrs.tradition! * 0.97 + seasonSuccess * 0.03) * 10) / 10,
    };
    log(s, w.year, 'Tickets', f.tickets);
    log(s, w.year, 'Concessions and parking', f.extras);
    log(s, w.year, 'Media distributions', f.media);
    log(s, w.year, 'Donations', f.donations);
    if (f.support) log(s, w.year, 'Institutional athletics support', f.support);
    if (f.sponsor) log(s, w.year, 'Sponsorship agreement', f.sponsor);
    if (f.collective) log(s, w.year, 'NIL collective', f.collective);
    if (f.legacyGuarantees.received)
      log(s, w.year, 'Guarantee game checks', f.legacyGuarantees.received);
    if (f.legacyGuarantees.paid)
      log(s, w.year, 'Guarantee game payments', -f.legacyGuarantees.paid);
    if (f.basketball) log(s, w.year, 'Basketball programs vs. plan', f.basketball);
    if (f.endowment) log(s, w.year, 'Endowment payout', f.endowment);
    if (f.loanPayments) log(s, w.year, 'Loan payments', -f.loanPayments);
    TR.settle(s);
    HPRO.markPaid(w.hoops, s.name);
    log(
      s,
      w.year,
      'Staff, operations and athletics allocations',
      -f.coach - f.operations + f.guaranteePaid,
    );
    log(s, w.year, 'Player compensation', -f.salary);
    if (staffRuns(w, s.name) && (!HO.isHoopsHuman(w, s.name) || delegated(w, s.name)))
      HPRO.cpuNilReview(w.hoops, s.name, s.cash);
    s.attributes.appeal = cap(Math.round(attrs.appeal * 0.92 + seasonSuccess * 0.08));
    if (champion === s.name) {
      log(s, w.year, 'Playoff championship', 5000000);
      s.attributes.appeal = cap(s.attributes.appeal + 2);
    }
    const bowl = payouts.get(s.name);
    if (bowl) log(s, w.year, 'Bowl game payout', bowl);
    if (fcsChampion === s.name) {
      log(s, w.year, 'FCS championship', 500000);
      s.attributes.appeal = cap(s.attributes.appeal + 2);
    }
    const fcsPayout = fcsPayouts.get(s.name);
    if (fcsPayout) log(s, w.year, 'FCS postseason share', fcsPayout);
    // The university covers half of a department deficit each year (up to a cap), so a losing
    // program cannot sink its school without limit while debt service keeps compounding.
    if (s.cash < 0) {
      const cover = Math.min(-s.cash * 0.5, DIV.isFcsNow(w, s.name) ? 2500000 : 5000000);
      log(s, w.year, 'University deficit support', cover);
    }
    s.attributes.resources = cap(
      35 + DM.log1p(Math.max(0, f.income - f.operations - f.coach) / 1000000) * 14,
      25,
      95,
    );
  }
  FANS.settleFans(w);
  if (!w.commissioner) {
    const fan = schoolOf(w, w.user).fans!.history.at(-1)!;
    if (Math.abs(fan.change) >= 1)
      news(
        w,
        fan.change > 0 ? 'Fan support grows' : 'Fan support slips',
        (fan.change > 0 ? '+' : '') +
          fan.change +
          ' to ' +
          Math.round(fan.support) +
          '. ' +
          fan.reasons.join(', ') +
          '.',
        w.user,
      );
  }
  OFFICE.settleOffice(w);
  CMTE.settleCommittee(w);
  const h = w.history.find((h) => h.year === w.year)!;
  h.records = rows.map((row) => {
    const s = schoolOf(w, row.team),
      entries = s.ledger.filter((l) => l.year === w.year);
    return {
      team: s.name,
      conference: conferenceOf(w, s.name)?.name || '',
      wins: row.w,
      losses: row.l,
      power: power(w, s.name),
      income: entries.filter((l) => l.amount > 0).reduce((n, l) => n + l.amount, 0),
      spending: -entries.filter((l) => l.amount < 0).reduce((n, l) => n + l.amount, 0),
      closing: s.cash,
    };
  });
  h.games = clone(w.season.games.map(({ gate, telecast, ...game }) => game));
  h.field = [...w.field];
  h.picks = clone(w.picks);
  Object.assign(h, PS.archive(w, champion));
  const fcs = FCS.archive(w);
  if (fcs) h.fcs = fcs;
  H.settleHeritage(w, champion);
  ERA.settlePedigree(w, 'football', PED.recordFootball(w));
  REL.settleSeason(w);
  w.history = w.history.slice(0, 40);
  // Full schedules stay for the last ten seasons; older seasons keep their champion, field,
  // standings and finances, which is what the archive shows for them.
  for (const old of w.history.slice(ARCHIVED_SCHEDULES)) delete old.games;
  news(
    w,
    champion + ' wins the national championship',
    'Season revenue and spending have been settled.',
  );
}
/**
 * The staff's suggested re-signings: every player whose deal runs out, best first, at his current
 * pay while next season's budget covers it and on scholarship after that, the way a staff-run
 * program keeps its roster. A person approves each one (`resign`); nothing
 * re-signs on its own. Players in the portal are not suggested.
 */
export function staffResigns(w: World, school = w.user) {
  const ps = roster(w, school);
  let room = M.financialBidRoom(w, school, 0);
  const out: Player[] = [],
    declined = new Set(w.staffDeclined?.[school] ?? []);
  for (const p of ps
    .filter(
      (p) =>
        p.end <= w.year + 1 &&
        !declined.has(p.id) &&
        !rosterStatus(w, p).leaving &&
        !rosterStatus(w, p).signedAway,
    )
    .sort((a, b) => b.ability - a.ability || DM.byText(a.id, b.id))) {
    // past what the budget covers he stays on scholarship, as at a staff-run program
    if (p.salary <= room) room -= p.salary;
    out.push(p);
  }
  return out;
}
/** The pay an expiring player re-signs at: his current pay while the player budget covers it,
 * else a scholarship, the same terms a staff-run program keeps its players on. */
export function resignPay(w: World, p: Player) {
  return p.salary <= M.financialBidRoom(w, p.school, 0) ? p.salary : 0;
}
/** What it takes to keep an expiring player: his going rate, never less than he makes now. */
export function resignPrice(w: World, p: Player) {
  return Math.ceil(Math.max(p.salary, PORTAL.marketPay(w, p.ability)) / 5000) * 5000;
}
/** The offer a form opens with: enough to lead the bids on the board, at least his going rate
 * (a player under contract, never less than he makes now). */
/**
 * Where a person's offer form starts for a player: the staff's price and term when he is one of
 * its picks, so the pick list and the form name one number, otherwise his going rate for a year.
 */
export function startingOffer(w: World, p: Recruit) {
  const pick = ['final', 'transfers'].includes(w.phase)
    ? staffSigningPicks(w).find((x) => x.recruit.id === p.id)
    : undefined;
  return pick
    ? { amount: pick.amount, years: pick.years }
    : { amount: suggestedOffer(w, p), years: 1 };
}
export function suggestedOffer(w: World, p: Recruit, school = w.user) {
  const own = p.player && w.players.find((x) => x.id === p.player!.id),
    base = own ? resignPrice(w, own) : PORTAL.marketPay(w, p.player ? p.player.ability : p.rating),
    top = Math.max(0, ...p.offers.filter((o) => o.school !== school).map((o) => o.amount));
  return Math.max(5000, Math.ceil(Math.max(base, top * 1.08) / 5000) * 5000);
}
/** Whether a person can still re-sign this expiring player at his current pay, and why not. */
export function resignBlock(w: World, p: Player) {
  if (p.school !== w.user || w.commissioner) return 'Not your player.';
  if (p.end > w.year + 1) return 'His contract runs past next season.';
  if (!['regular', 'early', 'championship', 'playoff', 'departures'].includes(w.phase))
    return 'Expiring contracts are settled; offer him a new deal in the transfer window.';
  if (rosterStatus(w, p).leaving || rosterStatus(w, p).signedAway) return 'He is leaving.';
  return '';
}
function departures(w: World) {
  const r = seeded(w.seed + ':departures:' + w.year),
    early = DRAFT.declarations(w),
    leaving = w.players.filter((p) => DRAFT.graduating(p) || early.has(p.id)),
    picks = new Map(DRAFT.holdDraft(w, leaving, early).map((d) => [d.id, d.n]));
  let gone = 0;
  w.players = w.players.filter((p) => {
    if (DRAFT.graduating(p) || early.has(p.id)) {
      M.archive(w, p, DRAFT.graduating(p) ? 'Graduated' : 'NFL', picks.get(p.id));
      if (p.school === w.user) gone++;
      return false;
    }
    return true;
  });
  const board = w.drafts![0].picks,
    title = board.length ? 'NFL draft: ' + board[0].name + ' goes first overall' : '',
    top = board.length ? `${board[0].position} · ${board[0].school}. ` : '',
    // How one school's or one conference's players went, for the people who run it.
    tally = (name: string, has: (school: string) => boolean) => {
      const own = board.filter((d) => has(d.school));
      return own.length
        ? `${name} had ${own.length} ${own.length === 1 ? 'player' : 'players'} drafted, led by ${own[0].name} (${DRAFT.pickLabel(own[0].n)}).`
        : `No ${name} players were drafted.`;
    };
  if (board.length && !w.league) {
    const c = COMM.managed(w);
    news(
      w,
      title,
      top + (c ? tally(c.name, (n) => c.teams.includes(n)) : tally(w.user, (n) => n === w.user)),
    );
  } else if (board.length) {
    // A league world is shared: each member reads their own school's or conference's draft.
    if (w.commissioner)
      COMM.eachOffice(w, (c) =>
        news(w, title, top + tally(c.name, (n) => c.teams.includes(n)), undefined, c.id),
      );
    else for (const s of humanSchools(w)) news(w, title, top + tally(s, (n) => n === s), s);
  }
  const portal = PORTAL.portalEntries(w, early, r);
  // Staff-run players whose deal runs out and who stay out of the portal re-sign with their school,
  // best players first, at their current pay while the budget covers it and on scholarship
  // after that. Only portal players (and people's own expiring players, who wait on their
  // retention offers) go on the market, so it stays the size of the real portal every year.
  for (const s of w.schools) {
    // a person re-signs only the players they approved; the rest wait on a new offer
    if (isHuman(w, s.name) && !delegated(w, s.name)) continue;
    let room = M.financialBidRoom(w, s.name, 0);
    for (const p of roster(w, s.name)
      .filter((p) => p.end <= w.year + 1 && !portal.has(p.id))
      .sort((a, b) => b.ability - a.ability || DM.byText(a.id, b.id))) {
      if (p.salary > room) p.salary = 0;
      else room -= p.salary;
      p.end = w.year + 2;
    }
  }
  w.players.forEach((p) => {
    if (!p.redshirt) p.played++;
    if (p.redshirt) p.redshirted = true;
    p.year++;
    p.redshirt = false;
    delete p.starts;
    delete p.games;
  });
  w.transfers = [];
  for (const p of transferPool(w, portal)) w.transfers.push(portalEntry(w, p, r));
  // players cut since the last window: a year older, and in the portal unless they graduated
  for (const p of w.cuts ?? []) {
    if (DRAFT.graduating(p)) {
      M.archive(w, p, 'Graduated');
      continue;
    }
    if (!p.redshirt) p.played++;
    if (p.redshirt) p.redshirted = true;
    p.year++;
    p.redshirt = false;
    delete p.starts;
    delete p.games;
    w.transfers.push(portalEntry(w, p, r, true));
  }
  delete w.cuts;
  rankProspects(w.transfers);
  if (w.commissioner) COMM.eachOffice(w, () => COMM.departuresNews(w));
  else
    news(
      w,
      'Departures processed',
      `${gone} players departed your program. Expiring contracts and portal players are ready for retention offers.`,
      w.user,
    );
}
/** A player's place on the transfer market. A cut player's deal was already paid out: he is
 * free to sign, with no fee. */
function portalEntry(w: World, p: Player, r: () => number, cut = false): Recruit {
  return {
    ...newRecruit(w, w.transfers.length, r),
    id: 't-' + p.id,
    rank: w.transfers.length + 1,
    name: p.name,
    position: p.position,
    state: p.state,
    rating: p.ability,
    potential: p.potential,
    stars: PORTAL.transferStars(w, p.ability),
    origin: p.school,
    ratings: p.ratings,
    player: clone(p),
    ...(cut ? { cut: true } : {}),
    height: p.height,
    weight: p.weight,
    physicalVersion: p.physicalVersion,
    physicalAge: p.physicalAge,
    physicalGrowth: p.physicalGrowth,
    physicalRole: p.physicalRole,
    hometown: p.hometown,
    fee: cut ? 0 : buyout(p, w.year + 1),
  };
}
function enroll(w: World) {
  rosterIndexes.delete(w);
  const r = seeded(w.seed + ':enroll:' + w.year),
    room = (n: string) => roster(w, n).length < DIV.rosterLimitOf(w, n);
  for (const p of w.recruits.filter((p) => p.commitment)) {
    let o = p.offers.find((o) => o.school === p.commitment)!;
    // A school whose roster filled before he arrived releases him: he signs with the school
    // that offered him most among those with room, or takes a scholarship place where there is one.
    if (!room(p.commitment!)) {
      const from = p.commitment!,
        offer = p.offers
          .filter((x) => x.school !== from && room(x.school))
          .sort((a, b) => b.amount - a.amount || DM.byText(a.school, b.school))[0],
        to =
          offer?.school ??
          w.schools
            .map((s) => s.name)
            .filter((n) => n !== from && room(n) && DIV.isFcsNow(w, n) === DIV.isFcsNow(w, from))
            .sort(
              (a, b) =>
                DIV.rosterLimitOf(w, b) -
                  roster(w, b).length -
                  (DIV.rosterLimitOf(w, a) - roster(w, a).length) || DM.byText(a, b),
            )[0];
      if (isHuman(w, from))
        news(
          w,
          `${p.name} released from his commitment`,
          `${from}'s roster was full when the class enrolled` +
            (to ? `, so he signed with ${to}.` : ', and no other program had room.'),
          from,
        );
      if (!to) continue;
      p.commitment = to;
      o = offer ?? { school: to, amount: 0, years: 4 };
      if (!offer) p.offers.push(o);
    }
    addPlayer(w, {
      height: p.height,
      weight: p.weight,
      physicalVersion: p.physicalVersion,
      physicalAge: p.physicalAge,
      physicalGrowth: p.physicalGrowth,
      physicalRole: p.physicalRole,
      hometown: p.hometown,
      entryStars: p.stars,
      entryRating: p.rating,
      id: p.id,
      name: p.name,
      position: p.position,
      state: p.state,
      school: p.commitment!,
      year: 0,
      played: 0,
      redshirted: false,
      redshirt: false,
      ...RT.rated(p.position, p.ratings),
      potential: p.potential,
      ...(p.dev ? { dev: p.dev } : {}),
      ...(p.look ? { look: p.look } : {}),
      ...(p.appearance ? { appearance: p.appearance } : {}),
      salary: o.amount,
      end: w.year + 1 + o.years,
      growth: 0,
    });
  }
  fillRosters(w, r, '');
}
/**
 * Every school fills unresolved gaps below the roster floor, and any empty position, with
 * low-cost walk-ons, so no one starts a season unable to field a team. Users are warned first.
 * Runs after signing day, and again as a season begins for schools that moved up to the FBS.
 */
function fillRosters(w: World, r: () => number, tag: string) {
  for (const s of w.schools) {
    let ps = roster(w, s.name),
      k = 0;
    const optOut = isHuman(w, s.name) && !!w.noWalkOns?.includes(s.name),
      // with the fill turned off, a position is empty until it has its starters
      need = (pos: string) => (optOut ? (PORTAL.STARTERS[pos] ?? 1) : 1),
      empty = () =>
        POSITIONS.some((pos) => ps.filter((p) => p.position === pos).length < need(pos)),
      limit = DIV.rosterLimitOf(w, s.name),
      floor = optOut ? 0 : floorOf(w, s.name);
    while ((ps.length < limit && ps.length < floor) || empty()) {
      // A full roster with an empty position releases its weakest player from the deepest
      // group, measured against the usual position mix, to make room.
      if (ps.length >= limit) {
        const surplus = (pos: string) =>
            ps.filter((p) => p.position === pos).length - mixOf(w, s.name)[POSITIONS.indexOf(pos)],
          deepest = POSITIONS.reduce((a, b) => (surplus(b) > surplus(a) ? b : a)),
          cut = ps
            .filter((p) => p.position === deepest)
            .sort((a, b) => a.ability - b.ability || DM.byText(a.id, b.id))[0];
        M.archive(w, cut, 'Cut');
        w.players = w.players.filter((p) => p !== cut);
        rosterIndexes.delete(w);
        ps = roster(w, s.name);
      }
      const short = (pos: string) =>
          ps.filter((p) => p.position === pos).length < need(pos) ? 100 : 0,
        pos = POSITIONS.reduce((a, b) =>
          needs(w, s.name, a) + short(a) > needs(w, s.name, b) + short(b) ? a : b,
        ),
        id = `walk-${w.year}${tag}-${hash(s.name)}-${k++}`,
        name = randomName(r),
        level = 57 + Math.round(r() * 15);
      addPlayer(
        w,
        walkOn(
          w,
          {
            id,
            name,
            position: pos,
            state: schoolFact(s.name).state,
            school: s.name,
            year: 0,
            played: 0,
            redshirted: false,
            redshirt: false,
            potential: 77 + Math.round(r() * 10),
            salary: 0,
            end: w.year + 2,
            growth: 0,
          },
          level,
        ),
      );
      ps = roster(w, s.name);
    }
    if (k && isHuman(w, s.name) && !w.settings?.delegate)
      news(
        w,
        `Staff added ${k} walk-on${k === 1 ? '' : 's'}`,
        `${s.name} was below ${floor} players or missing a position, so the staff filled the gaps before the season.`,
        s.name,
      );
  }
}
/** Simulate a title or bowl game with the season's winner model and record its box score. */
function playPostseasonGame(w: World, pg: PS.PostGame) {
  const g = PS.asGame(pg);
  simulateGame(w, g);
  pg.winner = g.winner;
  pg.homeScore = g.homeScore;
  pg.awayScore = g.awayScore;
}
/** Awards, the committee's final ranking, the playoff field and the bowl pairings. */
function openPlayoff(w: World) {
  PS.presentAwards(w);
  FCS.presentAwards(w);
  FCS.scheduleCelebration(w);
  const poy = PS.postseasonOf(w)?.awards.find((a) => a.id === 'poy');
  if (poy)
    news(
      w,
      poy.winner.name + ' is the national player of the year',
      poy.winner.school + ' · ' + poy.winner.detail,
    );
  // National awards put a program in front of every recruit: the player of the year most of all.
  for (const a of PS.postseasonOf(w)?.awards || []) {
    const s = w.schools.find((s) => s.name === a.winner.school);
    if (s) s.attributes.appeal = cap(s.attributes.appeal + (a.id === 'poy' ? 3 : 1));
  }
  w.field = selectPlayoffField(w);
  w.picks = {};
  PS.initializeRankings(w).committee.push(PS.committeePoll(w, 'Final', seasonWeeks(w) + 1, true));
  const bowls = PS.scheduleBowls(w);
  w.phase = 'playoff';
  const size = w.field.length,
    byes = DM.pow(2, Math.ceil(DM.log2(size))) - size,
    bowl = PS.userBowl(w);
  news(
    w,
    `The ${size}-team field is set`,
    (byes ? `${byes} first-round byes. ` : '') +
      `${bowls} bowl games are scheduled.` +
      (w.commissioner
        ? COMM.postseasonLine(w)
        : w.field.includes(w.user)
          ? ` ${w.user} is the No. ${w.field.indexOf(w.user) + 1} seed.`
          : bowl
            ? ` ${w.user} plays in the ${bowl.name}.`
            : ''),
  );
}
/**
 * How hard a CPU athletic director spends on player pay against the school's surplus. A proud
 * program whose team has fallen well below its tradition pushes past what the department earns
 * to buy talent back, running deficits while its cash allows; a department deep in the red has
 * to cut player pay hard until it recovers. Spending sprees lift programs for a while; the
 * cutbacks after them cost recruiting battles.
 */
function adSpending(w: World, name: string, recurring: number, share: number) {
  const s = schoolOf(w, name);
  if (s.cash < -0.15 * recurring) return share * 0.4;
  const a = s.attributes,
    standard = a.tradition ?? a.appeal,
    // how far the team on the field sits below what the program expects of itself
    gap = standard - power(w, name);
  return gap >= 8 && s.cash > 0 ? 1.25 : share;
}
/**
 * Cash a CPU school keeps on hand before it spends the surplus, sized to the risk it carries:
 * about three months of costs, up to five for a school whose income swings with results
 * (tickets and donations), plus its loan payments for the year.
 */
export function cpuReserve(w: World, name: string) {
  const f = M.finance(w, name),
    swing = f.income > 0 ? Math.min(1, (f.tickets + f.donations) / f.income) : 0.5;
  return f.recurring * (0.25 + 0.17 * swing) + f.loanPayments;
}
/** Cash a CPU school keeps after buying a school tree node: about two months of costs. Lower
 * than the spending reserve, so smaller budgets still build their trees, just more slowly. */
export const treeReserve = (w: World, name: string) => M.finance(w, name).recurring * 0.15;
/** Why a revenue-sharing amount is over the cap, naming basketball's part when it has one. */
export function capMessage(w: World, name: string) {
  const hoops = M.hoopsShare(w, name);
  return hoops
    ? `Revenue sharing across all sports is capped at ${money(M.revenueShareCap(w))} a year; basketball uses ${money(hoops)}, leaving ${money(M.shareRoom(w, name))} for football.`
    : `Revenue sharing is capped at ${money(M.revenueShareCap(w))} a year.`;
}
/**
 * Trims the recruiting markets once signing day has closed them, since they otherwise ride along
 * in the largest save of the year. Later phases read only signings, so unsigned portal entries go
 * (those players are back on their rosters, no longer flagged as in the market), and the
 * remaining entries keep only offers from people's schools and the signing school (what class
 * rankings, budgets and reports read).
 * Runs after the signing reports are written; online leagues call it after every member's report.
 */
export function closeMarkets(w: World) {
  if (w.phase !== 'review') return;
  w.transfers = w.transfers.filter((t) => t.commitment);
  for (const p of [...w.recruits, ...w.transfers]) {
    p.offers = p.offers.filter((o) => o.school === p.commitment || isHuman(w, o.school));
    if (!p.commitment) p.interest = [];
  }
}
export function classScore(w: World, name: string) {
  return R.classStats(w, name).points;
}
/** Each conference that plays no title game crowns its leader on the news wall, naming the
 * tiebreaker when the top was tied. */
function regularSeasonChampions(w: World) {
  const rows = new Map(standings(w).map((r) => [r.team, r]));
  for (const c of w.season.conferences) {
    if (PS.postseasonOf(w)?.titleGames.some((g) => g.conference === c.id)) continue;
    const leader = PS.championOf(w, c.id),
      row = leader && rows.get(leader);
    if (!row) continue;
    const won = PS.titleWonBy(w, c.id);
    news(
      w,
      `${leader} wins the ${c.name} title`,
      won.tied.length
        ? `Tied ${row.cw}–${row.cl} with ${won.tied.join(' and ')}. ${won.how}.`
        : `${row.cw}–${row.cl} in conference, no title game.`,
      undefined,
      c.id,
    );
  }
}
export function advance(w: World, target = seasonWeeks(w) + 1) {
  if (w.phase === 'regular') {
    const weeks = seasonWeeks(w),
      end = Math.min(weeks + 1, Math.max(w.week + 1, target));
    const earlyDue = () => w.week === earlySigningWeek(w.year, weeks) && w.lastEarly !== w.year;
    while (w.week < end) {
      if (earlyDue()) {
        w.phase = 'early';
        openSigningStop(w);
        return;
      }
      TV.bookWeek(w, w.week);
      const slate = w.season.games.filter((g) => g.week === w.week);
      for (const [i, g] of slate.entries()) {
        // a week's slate takes seconds to play, so the wait says how far along it is
        progress(`Playing Week ${w.week}`, i / slate.length);
        g.gate = X.gateRevenue(w, g);
        if (!g.winner && !DROP.playRealFootball(w, g)) simulateGame(w, g);
        if (g.scheduleInviteId)
          settleScheduleGuarantee(
            w,
            'football',
            w.year,
            g.home,
            g.away,
            !!g.neutral,
            !!g.winner,
            g.scheduleInviteId,
          );
        if (g.home === w.user && !w.commissioner && g.gate.capacity) {
          // Report the first sellout and the first poor crowd of each season.
          const fill = g.gate.attendance / g.gate.capacity,
            earlier = w.season.games
              .filter((x) => x.home === w.user && x.week < g.week && x.gate?.capacity)
              .map((x) => x.gate!.attendance / x.gate!.capacity);
          if (fill >= 0.995 && !earlier.some((f) => f >= 0.995))
            news(
              w,
              'Sellout against ' + g.away,
              money(g.gate.tickets) + ' in ticket sales.',
              w.user,
            );
          else if (fill < 0.7 && !earlier.some((f) => f < 0.7))
            news(
              w,
              'Empty seats against ' + g.away,
              Math.round((1 - fill) * 100) + '% of the stadium went unsold.',
              w.user,
            );
        }
      }
      VIS.completeOfficialVisits(w, w.week);
      for (const story of P.weeklyStories(w, w.week)) news(w, story.title, story.detail);
      SC.advancePractice(w);
      PS.recordWeek(w, w.week);
      FCS.recordWeek(w, w.week);
      if (w.commissioner) COMM.eachOffice(w, (c) => COMM.weeklyRoundup(w, c, w.week));
      w.week++;
    }
    // Early signing day opens with the week before it, so its date takes a single stop. In
    // championship week (its December date) the title games are set first, so the stop shows them.
    if (earlyDue()) {
      if (w.week > weeks) {
        openFcsPlayoff(w);
        PS.scheduleTitleGames(w);
        regularSeasonChampions(w);
      }
      w.phase = 'early';
      openSigningStop(w);
      return;
    }
    if (w.week > weeks) {
      // FCS champions come from the regular season, so the FCS field is set now and its first
      // round is played on championship week.
      openFcsPlayoff(w);
      const titled = PS.scheduleTitleGames(w);
      regularSeasonChampions(w);
      if (titled) {
        w.phase = 'championship';
        const league = COMM.managed(w),
          mine = league
            ? PS.postseasonOf(w)?.titleGames.find((g) => g.conference === league.id)
            : PS.userTitleGame(w);
        news(
          w,
          'Championship week',
          mine
            ? `${mine.home} and ${mine.away} meet in the ${mine.name}.`
            : 'Conference title games are this week. ' + PS.bidLine(w),
        );
      } else openPlayoff(w);
    }
    return;
  }
  if (w.phase === 'championship') {
    for (const g of PS.postseasonOf(w)?.titleGames || []) if (!g.winner) playPostseasonGame(w, g);
    if (FCS.openRound(w) === 0) playFcsRound(w);
    PS.recordWeek(w, seasonWeeks(w) + 1);
    FCS.recordWeek(w, seasonWeeks(w) + 1);
    openPlayoff(w);
    return;
  }
  if (w.phase === 'early') {
    resolve(w, false, true);
    w.phase = 'regular';
    // signing day in championship week: back to its title games
    if (w.week > seasonWeeks(w) && PS.postseasonOf(w)?.titleGames.length) {
      w.phase = 'championship';
      const league = COMM.managed(w),
        mine = league
          ? PS.postseasonOf(w)?.titleGames.find((g) => g.conference === league.id)
          : PS.userTitleGame(w);
      news(
        w,
        'Championship week',
        mine
          ? `${mine.home} and ${mine.away} meet in the ${mine.name}.`
          : 'Conference title games are this week. ' + PS.bidLine(w),
      );
    }
    return;
  }
  if (w.phase === 'playoff') {
    // A commissioner watches the playoff rather than picking it; the rounds play out in turn.
    if (w.commissioner) while (simulatePlayoffRound(w));
    if (!bracket(w).champion) throw Error('Finish the playoff before advancing.');
    // FCS rounds the user has no game in play out; an FCS school still alive plays its own.
    while (FCS.openRound(w) >= 0 && !fcsUserAlive(w)) playFcsRound(w);
    if (FCS.openRound(w) >= 0)
      throw Error(
        'Your FCS playoff game is next. Play or simulate it under Postseason, FCS playoff.',
      );
    progress('Bowl games');
    for (const g of PS.postseasonOf(w)?.bowls || []) if (!g.winner) playPostseasonGame(w, g);
    playCelebration(w);
    progress('Closing the books on the season');
    settleSeason(w);
    w.phase = 'departures';
    return;
  }
  if (w.phase === 'departures') {
    progress('Players decide whether to stay or enter the portal');
    departures(w);
    w.phase = 'transfers';
    progress('Schools make portal offers');
    cpuOffers(w, true);
    VIS.cpuVisits(w, 'portal');
    return;
  }
  if (w.phase === 'transfers') {
    resolve(w, true);
    // a cut player nobody signed leaves the sport
    for (const t of w.transfers)
      if (t.cut && t.status === 'open' && t.player) M.archive(w, t.player, 'Cut');
    // Players whose NIL deal ran out and who found no better offer stay with their school on
    // scholarship alone, the way unsigned college players do, instead of leaving the sport.
    // A school that filled those places with transfers cuts its lowest-rated unsigned returners
    // to stay within the roster limit.
    // That includes expiring players who were never in the market (see transferPool).
    const returners = new Set<Player>();
    for (const old of w.players)
      if (old.end <= w.year + 1) {
        old.salary = 0;
        old.end = w.year + 2;
        returners.add(old);
      }
    const cut = new Set<string>();
    for (const s of w.schools) {
      const ps = roster(w, s.name),
        over = ps.length - DIV.rosterLimitOf(w, s.name);
      if (over <= 0) continue;
      for (const p of ps
        .filter((p) => returners.has(p))
        .sort((a, b) => a.ability - b.ability || DM.byText(a.id, b.id))
        .slice(0, over)) {
        M.archive(w, p, 'Cut');
        cut.add(p.id);
      }
    }
    if (cut.size) {
      w.players = w.players.filter((p) => !cut.has(p.id));
      rosterIndexes.delete(w);
    }
    const stayed = [...returners].filter((p) => p.school === w.user && !cut.has(p.id)).length,
      released = [...returners].filter((p) => p.school === w.user && cut.has(p.id)).length;
    if ((stayed || released) && !w.commissioner)
      news(
        w,
        `${stayed} unsigned ${stayed === 1 ? 'player stays' : 'players stay'} on scholarship`,
        'Their NIL deals expired without a new offer, so they return next season without NIL pay.' +
          (released
            ? ` ${released} more ${released === 1 ? 'was' : 'were'} cut to stay within the ${DIV.rosterLimitOf(w, w.user)}-player limit.`
            : ''),
        w.user,
      );
    w.phase = 'development';
    return;
  }
  if (w.phase === 'development') {
    progress('Players develop over the offseason');
    develop(w);
    w.phase = 'final';
    openSigningStop(w);
    VIS.cpuVisits(w, 'campus');
    if (!w.commissioner)
      news(
        w,
        'Development report ready',
        'Returning players have grown. Finalize your incoming class.',
        w.user,
      );
    return;
  }
  if (w.phase === 'final') {
    resolve(w, false);
    progress('The new class enrolls');
    enroll(w);
    const h = w.history.find((h) => h.year === w.year);
    if (h) {
      h.classRank =
        1 + w.schools.filter((s) => classScore(w, s.name) > classScore(w, w.user)).length;
      h.classSummary = w.schools
        .map((s) => ({
          school: s.name,
          count: R.classStats(w, s.name).count,
          score: classScore(w, s.name),
        }))
        .sort((a, b) => b.score - a.score);
    }
    w.phase = 'review';
    C.openMembershipWindow(w);
    return;
  }
  if (w.phase === 'review') {
    // the season's titles, read before the field and the conferences turn over; the carousel
    // adds them to each head coach's career
    const titles = new Map(w.schools.map((s) => [s.name, seasonTitles(w, s.name)]));
    // Booster and fan asks run one athletic year, July to June: everything they ask for (the
    // football season, the basketball tournament, the offseason's staff and building choices)
    // has happened by now, so they are judged here, never while one can still be met.
    AG.settleAgendas(w, (name, label, amount) => log(schoolOf(w, name), w.year, label, amount));
    {
      const done = schoolOf(w, w.user).agenda?.history.at(-1);
      if (done && done.year === w.year && !w.commissioner)
        news(
          w,
          done.met + ' of ' + (done.met + done.missed) + ' booster and fan asks met',
          (done.pledges ? 'Boosters paid ' + money(done.pledges) + ' in pledges. ' : '') +
            'Next season’s asks are on School → Fans.',
          w.user,
        );
    }
    C.closeMembershipWindow(w);
    HO.followRealignment(w);
    // schools that moved up to the FBS reach its roster floor before their first season
    fillRosters(w, seeded(w.seed + ':moved-up:' + w.year), '-up');
    rosterIndexes.delete(w);
    delete w.staffDeclined;
    w.year++;
    w.week = 1;
    w.phase = 'regular';
    w.field = [];
    w.picks = {};
    for (const s of w.schools) {
      P.reviewProgram(w, s);
      s.program!.facilityAge++;
      s.attributes.facilities = cap(s.attributes.facilities - M.facilityWear(w, s.name));
      s.attributes.development = cap(
        s.attributes.development +
          M.developmentUpkeep(s.support?.performance ?? 1) * (DIV.isFcsNow(w, s.name) ? 0.5 : 1),
        30,
        100,
      );
      if (staffRuns(w, s.name)) {
        if (!s.sponsor || s.sponsor.end <= w.year)
          s.sponsor = { annual: FANS.sponsorOffer(w, s.name, 3), end: w.year + 3 };
        {
          const f = M.finance(w, s.name);
          // never past the revenue-share cap, even when boosters' money fell under signed deals
          s.nil = Math.min(
            M.shareRoom(w, s.name),
            Math.max(
              budget(w, s.name).current - M.collectiveIncome(w, s.name),
              Math.max(
                1000000,
                Math.round(
                  // boosters' money is already in the player budget; only the school's own
                  // surplus funds revenue sharing
                  (f.income - f.collective - f.operations - f.coach) *
                    adSpending(
                      w,
                      s.name,
                      f.recurring,
                      s.program?.style === 'contender'
                        ? 0.75
                        : s.program?.style === 'value'
                          ? 0.45
                          : 0.6,
                    ),
                ),
              ),
            ),
          );
          const fair = X.fairPrice(s.attributes.appeal),
            fans = FANS.fairTicket(w, s.name),
            // a fan in a seat also spends at the concourse and in the premium seats
            gate = (price: number) => {
              const before = s.ticket;
              s.ticket = price;
              const f = M.finance(w, s.name, 1);
              s.ticket = before;
              return f.tickets + f.extras + f.donations;
            };
          // what a point of fan support brings in a season, at today's price
          let perPoint = 0;
          if (s.audience) {
            const now = gate(s.ticket);
            s.audience.fanSupport -= 1;
            perPoint = Math.max(0, now - gate(s.ticket));
            s.audience.fanSupport += 1;
          }
          s.ticket = V.staffPrice(
            (DIV.isFcsNow(w, s.name)
              ? DIV.FCS_TICKETS
              : [0.8, 1, 1.2, 1.4, 1.6].map((k) => Math.max(10, Math.round((fair * k) / 5) * 5))
            ).map((price) => ({ price, ratio: price / fans })),
            gate,
            perPoint,
          );
        }
      }
      M.completeProject(w, s);
      V.age(s.venue, TREE.has(w, s.name, 'landmark-venue'));
      const opened = VB.openFootball(w, s);
      if (opened && s.name === w.user && !w.commissioner)
        news(
          w,
          V.pieceLabel('football', opened.slot, opened.piece) + ' opens',
          `${V.isZone(opened.slot) ? V.ZONE_LABEL.football[opened.slot] : V.VENUE_NAME.football}: ${opened.what.value} ${opened.what.caption.toLowerCase()}. The ${V.VENUE_NAME.football.toLowerCase()} seats ${V.seats(s.venue).toLocaleString('en-US')} this season.`,
          s.name,
        );
      const ask = AG.cpuProjectAsk(w, s.name);
      // The same cushion as a school tree node: projects come first, so wear doesn't win
      // at schools whose cash never climbs past a bigger reserve.
      const reserve = treeReserve(w, s.name);
      // the venue first when it pays back, and always when boosters asked for it
      if (staffRuns(w, s.name)) {
        // a venue build is a bigger, slower bet than a project: it keeps twice the cushion
        const built = VB.cpuBuild(w, 'football', s.name, s.cash, reserve * 2, ask === 'stadium');
        if (built)
          log(s, w.year, V.VENUE_NAME.football + ' ' + built.label.toLowerCase(), -built.cost);
      }
      if (staffRuns(w, s.name) && !s.project) {
        const kind: M.ProjectKind =
            ask && ask !== 'stadium'
              ? ask
              : (s.strength ?? 0) < (s.program?.style === 'contender' ? 2 : 1) &&
                  s.attributes.facilities >= 75
                ? 'strength'
                : 'training',
          q = M.projectQuote(w, kind, s.name);
        if (s.cash > q.cost + reserve && (kind === 'strength' || s.attributes.facilities < 88)) {
          s.project = { kind, cost: q.cost, finish: q.finish, gain: q.gain };
          log(
            s,
            w.year,
            kind === 'training' ? 'Training investment' : M.PROJECT_LABELS[kind],
            -q.cost,
          );
        }
      }
    }
    STAFF.carousel(w, titles);
    holdStandards(w);
    STAFF.cpuSupport(w);
    // CPU schools put cash above their reserve into their school tree, so wealth turns into
    // lasting progress instead of sitting in the bank.
    TREE.cpuSpend(
      w,
      (name) => treeReserve(w, name),
      (s, label, amount) => log(s, w.year, label, amount),
    );
    for (const s of w.schools) {
      if (!staffRuns(w, s.name)) continue;
      // Whatever still sits well above the reserve (a full tree, or the next node out of reach)
      // goes back to the university, the way athletic surpluses do, instead of idling.
      const reserve = cpuReserve(w, s.name);
      if (s.cash > reserve * 1.5)
        log(
          s,
          w.year,
          'Surplus returned to the university',
          -Math.round((s.cash - reserve * 1.5) * 0.5),
        );
    }
    for (const c of w.conferences)
      if (!humanConference(w, c) && (!c.mediaEnd || c.mediaEnd <= w.year)) {
        TV.cpuMedia(w, c);
      }
    for (const c of w.conferences.filter((c) => humanConference(w, c))) {
      // a deal the members voted for last offseason starts now
      const voted = CV.passedDeal(w, c);
      if (voted && c.tv!.end <= w.year) {
        TV.signDeal(w, c, voted.deal!);
        news(
          w,
          c.name + ' signs its new TV deal',
          `${money(voted.deal!.annual)} a year for ${voted.deal!.years} years with a ${voted.deal!.partner} partner, as the members voted.`,
          undefined,
          c.id,
        );
      } else if (c.tv!.end <= w.year) {
        TV.setDeal(
          c.tv!,
          TV.mediaProposals(w, c).find((p) => p.years === 5 && p.partner === 'cable')!.annual,
        );
        c.media = Math.round(c.tv!.annual / Math.max(1, c.teams.length));
        TV.clearMediaCache(w);
        news(
          w,
          'TV renewal available',
          c.name +
            (CV.votesOn(w, c)
              ? ' uses a market-rate annual bridge until its members vote in a new agreement.'
              : ' uses a market-rate annual bridge until you choose a new agreement.'),
          undefined,
          c.id,
        );
      }
    }
    // A series arranged before realignment can become a conference matchup at rollover.
    // Conference scheduling takes over that pairing in the new season.
    const locks = w.settings!.rules.locks;
    if (locks?.length) {
      const membership = new Map(
        w.conferences.flatMap((c) => c.teams.map((name) => [name, c.id] as const)),
      );
      w.settings!.rules.locks = locks.filter(
        (l) => membership.get(l.home) !== membership.get(l.away),
      );
    }
    w.season = schedule(w);
    if (w.settings!.rules.locks?.some((l) => l.year !== undefined && l.year <= w.year))
      w.settings!.rules.locks = w.settings!.rules.locks.filter(
        (l) => l.year === undefined || l.year > w.year,
      );

    setGameDays(w);
    TV.optimizeCpuSchedule(w);
    w.recruits = newClass(w);
    initializePhysicals(w);
    w.transfers = [];
    w.board = [];
    cpuOffers(w, false);
    VIS.cpuVisits(w, 'official');
    if (w.commissioner) COMM.eachOffice(w, () => COMM.newSeason(w));
    else {
      const outlook = P.seasonOutlook(w);
      news(
        w,
        'Welcome to ' + w.year,
        'Program strength #' +
          outlook.rank +
          '. Strengths: ' +
          (outlook.strengths.map((p) => p.position).join(', ') || 'balanced roster') +
          '. Needs: ' +
          (outlook.weaknesses.map((p) => p.position).join(', ') || 'maintain depth') +
          '.',
        w.user,
      );
    }
  }
}
/**
 * Applies one action and returns the next world. `owned` means the caller hands over a world it
 * will not use again (a Web Worker's freshly received copy), so it is changed in place instead
 * of copied; signing deadlines still copy it because their report compares before and after.
 */
/** What a signing report reads from the world before a deadline: the markets and the board. */
function signingBefore(w: World): World {
  return {
    ...w,
    recruits: clone(w.recruits),
    transfers: clone(w.transfers),
    board: [...w.board],
    schools: w.schools.map((s) => ({ name: s.name }) as School),
  };
}
/** Re-sign one of the user's expiring players at the staff's price. */
function resignPlayer(w: World, id: string) {
  const p = roster(w).find((p) => p.id === id);
  if (!p) throw Error('That player is not on your roster.');
  const block = resignBlock(w, p);
  if (block) throw Error(block);
  p.salary = resignPay(w, p);
  p.end = w.year + 2;
}
/** The user's offer to an open recruit or transfer, replacing any earlier one. */
function placeOffer(w: World, id: string, amount: number, years: number) {
  const pool = w.phase === 'transfers' ? w.transfers : w.recruits,
    p = pool.find((p) => p.id === id);
  if (!p || p.status !== 'open') throw Error('This player is no longer available.');
  const o = { school: w.user, amount: Math.round(amount), years: Math.round(years) };
  if (
    !Number.isFinite(o.amount) ||
    o.amount < 0 ||
    !Number.isInteger(o.years) ||
    o.years < 1 ||
    o.years > maxTerm(p.player || null)
  )
    throw Error('Enter an affordable amount and a valid contract length.');
  if (!affordable(w, p, o))
    throw Error('That offer exceeds future funding, eligibility or roster capacity.');
  // the school's other open offers already hold their money and roster places
  const held = heldByOffers(w, w.user, p.id);
  if (takesSpot(w, p, w.user) && budget(w).spots - held.spots <= 0)
    throw Error('Your open offers already hold every open roster place.');
  const room = offerRoom(w, p.id, o.years);
  if (room < o.amount)
    throw Error(
      `Your open offers already hold all but ${exactMoney(Math.max(0, room))} a year of the Player Budget.`,
    );
  p.offers = p.offers.filter((o) => o.school !== w.user);
  p.offers.push(o);
  if (!w.board.includes(p.id)) w.board.push(p.id);
  p.interest = p.offers
    .slice()
    .sort((a, b) => interestScore(w, p, b) - interestScore(w, p, a))
    .slice(0, 5)
    .map((o) => o.school);
}
export function act(original: World, a: Action, owned = false): World {
  activateSchools(original.customSchools, !!original.fcs, original.universe);
  const before =
      a.type === 'advance' &&
      (original.calendar
        ? CAL.deadlinesToday(original).includes('football')
        : CAL.footballDeadline(original)),
    // A deadline's signing report compares against the markets as they stood, so only they are
    // copied; the rest of the world changes in place when the caller owns it.
    prior = before ? signingBefore(original) : null,
    w = M.initialize(owned ? original : clone(original));
  if (w.version !== RULE_VERSION) throw Error('This save uses an unsupported rules version.');
  const user = schoolOf(w);
  C.openMembershipWindow(w);
  if (w.commissioner && COMM.SCHOOL_ACTIONS.has(a.type))
    throw Error('Member schools run their own programs. Commissioners shape the conference.');
  // Areas the commissioner hands to the members go to a vote first; a failed vote changes nothing.
  // a rule out of range is refused before it goes to the members
  if (w.commissioner && a.type === 'hoopsConference') HOA.checkConferenceRules(w, a);
  if (w.commissioner && a.type === 'commSchedule') COMM.checkScheduleRule(w, a.rule);
  const votedDown = !!w.commissioner && OFFICE.ballot(w, a);
  if (SIM_STEPS.has(a.type)) resolveScheduleMail(w);
  switch (votedDown ? 'votedDown' : a.type) {
    case 'votedDown':
      break;
    case 'hoopsRotation':
    case 'hoopsStyle':
    case 'hoopsBoard':
    case 'hoopsOffer':
    case 'hoopsWithdraw':
    case 'hoopsRedshirt':
    case 'hoopsFocus':
    case 'hoopsDelegate':
    case 'hoopsConference':
    case 'hoopsEvents':
    case 'hoopsVisits':
    case 'hoopsRetain':
    case 'hoopsKeepCoach':
    case 'hoopsHire':
    case 'hoopsNil':
    case 'hoopsProject':
    case 'hoopsInvite':
    case 'hoopsRemove':
    case 'hoopsRights':
    case 'hoopsTreeBuy':
    case 'hoopsAssistant':
    case 'hoopsSchedule':
    case 'hoopsTicket':
    case 'hoopsReleaseAssistant':
    case 'hoopsSupport':
    case 'hoopsExtend':
    case 'hoopsReplaceCoach':
    case 'hoopsBallot':
      HOA.hoopsAct(w, a);
      break;
    case 'hoopsLive': {
      // a basketball game the person played live: the world plays the record again and keeps it
      const sport = String(a.sport) as HSport;
      if (sport !== 'mbb') throw Error('Choose a basketball game.');
      HLIVE.commitLive(w, sport, String(a.key), a.record as LiveRecord);
      break;
    }
    case 'setSports':
      if (w.league) throw Error('In a league, every member has to agree to change sports.');
      DEPT.changeSports(w, a.sports);
      break;
    case 'sportsVote':
      DEPT.vote(w, DEPT.voterOf(w), a.sports);
      break;
    case 'setFootballDepth':
      if (!CAL.hasSport(w, 'football')) throw Error('This dynasty does not play football.');
      SC.setFootballDepth(w, String(a.position), a.ids);
      break;
    case 'scheme':
      SC.applyScheme(w, w.user, a.patch as Partial<SC.TeamScheme>);
      break;
    case 'footballLive': {
      // A game played live on the person's device, played again here from the scheduled matchup
      // with the same calls and inputs, so the season gets the same result without trusting the
      // score the device shows. Whatever was left unplayed, the staffs finish on the same engine.
      const m = liveMatch(w, String(a.id));
      LFG.finishGame(m, a.record, [w.user], matchNumbers(w, m));
      commitLive(w, m);
      break;
    }
    case 'footballVersus': {
      // A game two people played online, each on their own device (docs/LIVE_GAME.md, online
      // head to head), played again here from the same matchup with both people's calls and
      // inputs. A person who left has their staff from then on, in the record too.
      const m = versusMatch(w, String(a.id));
      LFG.finishGame(m, a.record, [m.home, m.away], matchNumbers(w, m));
      commitLive(w, m);
      break;
    }
    case 'hoopsVersus': {
      const sport = String(a.sport) as HSport;
      if (sport !== 'mbb') throw Error('Choose a basketball game.');
      HLIVE.commitLive(w, sport, String(a.key), a.record as LiveRecord, true);
      break;
    }
    case 'scheduleInvite':
    case 'scheduleInviteReply':
      handleScheduleInvitation(w, a);
      break;
    case 'advance':
      if (w.calendar) {
        if (a.until === 'event' && typeof a.to !== 'number') {
          // On to the next stop: a deadline, a ballot owed, a commissioner's urgent item, or a
          // postseason week (title games, bowls, conference tournaments, the national tournament).
          const year = w.calendar.year;
          STOP.markSeen(w);
          for (let i = 0; i < CAL.WEEKS; i++) {
            CAL.advanceCalendar(w, 'week');
            if (STOP.decisionDue(w) || STOP.postseasonToday(w).length || w.calendar.year !== year)
              break;
          }
          break;
        }
        CAL.advanceCalendar(
          w,
          typeof a.to === 'number' ? a.to : 'week',
          typeof a.day === 'number' ? a.day : undefined,
        );
        break;
      }
      // Football plays on Saturday: a Sunday stop includes that week's games.
      if (typeof a.to === 'number') CAL.advanceFootballTo(w, a.to + (Number(a.day) > 5 ? 1 : 0));
      else advance(w, Number(a.target) || w.week + 1);
      break;
    case 'resign':
      resignPlayer(w, String(a.id));
      break;
    case 'walkOns': {
      const list = (w.noWalkOns ?? []).filter((n) => n !== w.user);
      if (a.on === false) list.push(w.user);
      if (list.length) w.noWalkOns = list;
      else delete w.noWalkOns;
      break;
    }
    case 'declineStaff': {
      // Turn down one staff suggestion: a suggested signee or an expiring player to keep.
      const id = String(a.id),
        known =
          staffSigningPicks(w).some((x) => x.recruit.id === id) ||
          staffResigns(w).some((p) => p.id === id);
      if (!known) throw Error('That is not a staff suggestion.');
      const list = ((w.staffDeclined ??= {})[w.user] ??= []);
      list.push(id);
      break;
    }
    case 'offer':
      placeOffer(w, String(a.id), Number(a.amount), Number(a.years));
      break;
    case 'approveStaff':
      // Every staff suggestion at once, in one step: the class's picks at the staff's price, or
      // the expiring players the staff would keep.
      if (a.kind === 'picks')
        for (const x of staffSigningPicks(w)) placeOffer(w, x.recruit.id, x.amount, x.years);
      else if (a.kind === 'resigns') for (const p of staffResigns(w)) resignPlayer(w, p.id);
      else throw Error('Choose which staff suggestions to approve.');
      break;
    case 'withdraw': {
      const p = [...w.recruits, ...w.transfers].find((p) => p.id === a.id);
      if (!p || p.status !== 'open') throw Error('A signed contract cannot be withdrawn.');
      p.offers = p.offers.filter((o) => o.school !== w.user);
      break;
    }
    case 'board':
      w.board = w.board.includes(String(a.id))
        ? w.board.filter((i) => i !== a.id)
        : [...w.board, String(a.id)];
      break;
    case 'focus': {
      const p = w.players.find((p) => p.id === a.id && p.school === w.user);
      if (!p) throw Error('Choose a player on your roster.');
      if (a.focus === null || a.focus === undefined) delete p.focus;
      else if (RT.keyRatings(p.position).includes(a.focus as number)) p.focus = a.focus as number;
      else throw Error('Choose a training focus.');
      break;
    }
    case 'redshirt': {
      const p = w.players.find((p) => p.id === a.id && p.school === w.user);
      if (!p || !IN_SEASON.includes(w.phase) || p.redshirted || p.year >= 4)
        throw Error('Redshirts are set during the regular season, once per player.');
      if (!p.redshirt && (p.games || 0) > REDSHIRT_GAMES)
        throw Error(
          `${p.name} has played ${p.games} games. Only players with ${REDSHIRT_GAMES} or fewer can redshirt.`,
        );
      p.redshirt = !p.redshirt;
      break;
    }
    case 'cut': {
      const p = w.players.find((p) => p.id === a.id && p.school === w.user);
      if (!p) throw Error('Player not found.');
      const fee = termination(w, p);
      if (user.cash < fee) throw Error('Not enough school funds to pay out his contract.');
      log(user, w.year, 'Contract payout · ' + p.name, -fee);
      w.players = w.players.filter((x) => x.id !== p.id);
      rosterIndexes.delete(w);
      p.salary = 0;
      p.end = Math.min(p.end, w.year);
      // In the transfer window he enters the portal now; otherwise when the next one opens.
      if (w.phase === 'transfers') {
        const at = w.transfers.findIndex((t) => t.player?.id === p.id),
          r = seeded(w.seed + ':cut:' + p.id + ':' + w.year);
        if (at >= 0) {
          const t = w.transfers[at];
          w.transfers[at] = {
            ...t,
            player: clone(p),
            cut: true,
            fee: 0,
            offers: t.offers.filter((o) => o.school !== w.user),
          };
        } else w.transfers.push(portalEntry(w, p, r, true));
        rankProspects(w.transfers);
      } else (w.cuts ??= []).push(p);
      news(
        w,
        p.name + ' cut',
        `${money(fee)} paid out on his contract. He enters the transfer portal${w.phase === 'transfers' ? ' now' : ' when it opens'}.`,
      );
      break;
    }
    case 'walkon': {
      if (budget(w).spots <= 0) throw Error('Your roster is full.');
      const r = seeded(w.seed + ':walkon:' + w.revision);
      const name = randomName(r),
        level = 57 + Math.round(r() * 12);
      w.players.push(
        walkOn(
          w,
          {
            id: 'walk-user-' + w.year + '-' + w.revision,
            name,
            position: POSITIONS.includes(String(a.position)) ? String(a.position) : 'OL',
            state: schoolFact(w.user).state,
            school: w.user,
            year: 0,
            played: 0,
            redshirted: false,
            redshirt: false,
            potential: 77 + Math.round(r() * 10),
            salary: 0,
            end: w.year + 1,
            growth: 0,
          },
          level,
        ),
      );
      break;
    }
    case 'fillDepth': {
      const r = seeded(w.seed + ':depth:' + w.year + ':' + w.revision);
      let k = 0;
      while (
        (roster(w).length < floorOf(w, w.user) ||
          POSITIONS.some((pos) => !roster(w).some((p) => p.position === pos))) &&
        roster(w).length + (w.phase === 'review' ? 0 : commitments(w).length) <
          DIV.rosterLimitOf(w, w.user)
      ) {
        const position = M.depth(w)
          .slice()
          .sort(
            (a, b) =>
              b.target -
              b.players.length +
              (b.players.length ? 0 : 100) -
              (a.target - a.players.length + (a.players.length ? 0 : 100)),
          )[0].position;
        const id = 'walk-user-' + w.year + '-' + w.revision + '-' + k++,
          name = randomName(r),
          level = 57 + Math.round(r() * 12);
        w.players.push(
          walkOn(
            w,
            {
              id,
              name,
              position,
              state: schoolFact(w.user).state,
              school: w.user,
              year: 0,
              played: 0,
              redshirted: false,
              redshirt: false,
              potential: 77 + Math.round(r() * 10),
              salary: 0,
              end: w.year + 1,
              growth: 0,
            },
            level,
          ),
        );
        rosterIndexes.delete(w);
      }
      news(w, 'Walk-on depth added', k + ' no-salary players added to cover position gaps.');
      break;
    }
    case 'simulateRound':
      if (w.phase !== 'playoff') throw Error('The playoff is already settled.');
      // On the calendar a round waits for its own week, so the date moves with it.
      if (w.calendar) CAL.playNextRound(w);
      else simulatePlayoffRound(w);
      break;
    case 'simulateBowls': {
      if (w.phase !== 'playoff') throw Error('Bowl games are played during the postseason.');
      // On the calendar each bowl waits for its own date, so the date moves with them.
      if (w.calendar) CAL.playThroughBowls(w);
      else for (const g of PS.postseasonOf(w)?.bowls || []) if (!g.winner) playPostseasonGame(w, g);
      break;
    }
    case 'simulateTo': {
      const which = String(a.bracket);
      if (!['fbs', 'fcs', 'mbb'].includes(which)) throw Error('Choose a bracket.');
      if (w.league) throw Error('League postseasons advance with the league.');
      CAL.simulateTo(
        w,
        which as CAL.PostseasonBracket,
        a.round === 'champion' ? Infinity : Number(a.round),
      );
      break;
    }
    case 'protectRivalry': {
      const other = String(a.school);
      if (!X.isRivalry(w, w.user, other)) throw Error('Choose one of your rivals.');
      if (H.isProtected(w, w.user, other) !== (a.protected === true))
        REL.onRivalryProtected(w, other, a.protected === true);
      H.setProtected(w, w.user, other, a.protected === true);
      news(
        w,
        a.protected === true
          ? w.user + '–' + other + ' is protected'
          : w.user + '–' + other + ' is no longer protected',
        a.protected === true
          ? 'From next season the game is kept on the schedule even across conferences.'
          : 'From next season the scheduler may leave it off when you are in different conferences.',
      );
      break;
    }
    case 'nameTrophy': {
      const other = String(a.school);
      if (!X.isRivalry(w, w.user, other)) throw Error('Choose one of your rivals.');
      H.setTrophyName(w, w.user, other, String(a.name ?? ''));
      break;
    }
    case 'startTradition': {
      const t = H.startTradition(w, w.user, String(a.key));
      news(
        w,
        'A new tradition: ' + t.label,
        t.detail + ' It takes about five seasons to take root.',
      );
      break;
    }
    case 'retireTradition':
      H.retireTradition(w, w.user, String(a.key));
      break;
    case 'gameTicket': {
      const g = w.season.games.find((g) => g.id === a.id),
        n = Number(a.amount);
      if (!g || g.home !== w.user || g.week < w.week || w.phase !== 'regular' || g.gate)
        throw Error('Only an upcoming home game can be repriced.');
      if (!Number.isFinite(n) || n < 10 || n > 250) throw Error('Ticket prices must be $10–$250.');
      g.ticketPrice = n;
      break;
    }
    case 'ticket': {
      const n = Number(a.amount);
      if (!Number.isFinite(n) || n < 10 || n > 250) throw Error('Ticket prices must be $10–$250.');
      user.ticket = n;
      break;
    }
    case 'nil': {
      const n = Number(a.amount);
      if (!Number.isFinite(n) || n < 0 || n > Math.max(0, user.cash) + user.nil)
        throw Error('Choose an allocation within available school resources.');
      if (n > M.shareRoom(w, w.user)) throw Error(capMessage(w, w.user));
      if (
        n <
        Math.max(
          // boosters' NIL already covers part of the payroll
          budget(w).current - M.collectiveIncome(w, w.user),
          ...Array.from({ length: 5 }, (_, i) => user.nil - futureBudget(w, w.user, i)),
        )
      )
        throw Error('Existing player commitments must remain funded.');
      user.nil = n;
      news(
        w,
        'Player budget updated',
        money(n) + ' annual spending limit. Actual compensation is settled once per season.',
      );
      break;
    }
    case 'sponsor': {
      const years = Number(a.years);
      if (![1, 3, 5].includes(years) || (user.sponsor && user.sponsor.end > w.year))
        throw Error('Your current sponsorship agreement is still active.');
      user.sponsor = { annual: FANS.sponsorOffer(w, w.user, years), end: w.year + years };
      news(
        w,
        'Sponsorship agreement signed',
        money(user.sponsor.annual) + ' annually for ' + years + ' years.',
      );
      break;
    }
    case 'media': {
      const c = w.conferences.find((c) => c.id === a.conference) || conferenceOf(w, w.user)!;
      const proposal = TV.signMedia(w, c, Number(a.years), String(a.partner || 'cable'));
      news(
        w,
        'Conference media agreement signed',
        c.name + ' · ' + money(proposal.annual) + ' annual conference pool through ' + c.tv!.end,
      );
      break;
    }
    case 'mediaRules': {
      const c = w.conferences.find((c) => c.id === a.conference);
      if (!c) throw Error('Choose a conference.');
      const weights = a.weights as TV.PayoutWeights;
      if (
        !weights ||
        Object.keys(weights).sort().join(',') !== 'audience,equal,performance' ||
        Object.values(weights).some((v) => !Number.isFinite(v) || v < 0 || v > 100) ||
        Math.abs(weights.equal + weights.audience + weights.performance - 100) > 1e-7
      )
        throw Error('Payout weights must total 100%.');
      if (
        !['fixed', 'value'].includes(String(a.expansion)) ||
        !Number.isFinite(Number(a.factor)) ||
        Number(a.factor) < 0 ||
        Number(a.factor) > 1
      )
        throw Error('Choose valid expansion terms.');
      c.tv!.weights = { ...weights };
      c.tv!.expansion = a.expansion as 'fixed' | 'value';
      c.tv!.expansionFactor = Number(a.factor);
      TV.clearMediaCache(w);
      news(
        w,
        'Conference distribution updated',
        c.name +
          ' · ' +
          weights.equal +
          '% equal / ' +
          weights.audience +
          '% audience / ' +
          weights.performance +
          '% performance. Settled seasons are preserved.',
      );
      break;
    }
    case 'audience': {
      const name = String(a.school || w.user);
      if (!schoolOf(w, name)) throw Error('Choose a school.');
      TV.updateAudience(w, name, a.values as Record<string, unknown>);
      break;
    }
    case 'tvSlot': {
      const g = w.season.games.find((g) => g.id === a.id);
      if (!g || g.week < w.week || g.telecast || w.phase !== 'regular')
        throw Error('Choose an upcoming game.');
      if (
        ![
          'Prime time',
          'Afternoon',
          'Noon',
          'Late national',
          'Cable',
          'Regional / streaming',
        ].includes(String(a.slot))
      )
        throw Error('Choose a broadcast window.');
      g.tvSlot = String(a.slot);
      TV.clearMediaCache(w);
      break;
    }
    case 'requestConference':
      C.requestMembership(w, String(a.conference));
      break;
    case 'acceptConference':
      C.acceptMembership(w, String(a.id));
      break;
    case 'declineConference':
      C.declineMembership(w, String(a.id));
      break;
    case 'conferencePolicy':
      C.updateConferencePolicy(w, String(a.conference), a.policy as C.ConferencePolicy);
      break;
    case 'joinConference': {
      const response = w.membership!.responses.find(
        (r) =>
          r.year === w.year &&
          r.school === w.user &&
          r.to === a.conference &&
          ['invited', 'approved'].includes(r.status),
      );
      if (!response) throw Error('Apply for membership or accept an invitation first.');
      C.acceptMembership(w, response.id);
      break;
    }
    case 'treeBuy': {
      const { node: n, price } = TREE.buy(w, w.user, String(a.key));
      log(user, w.year, n.label, -price);
      news(w, n.label + ' unlocked', money(price) + ' from school funds. ' + n.effect);
      HO.linkTrees(w);
      break;
    }
    case 'treeRefund': {
      const { keys, amount } = TREE.refund(w, w.user, String(a.key));
      if (amount) log(user, w.year, 'School tree refund', amount);
      news(
        w,
        'School tree pick changed',
        keys.map((k) => TREE.node(k)!.label).join(', ') +
          ' removed; ' +
          money(amount) +
          ' (half the price) returned to school funds.',
      );
      HO.linkTrees(w);
      break;
    }
    case 'venueBuild':
      VB.build(w, a);
      break;
    case 'project': {
      // Funding: school funds, a donor campaign (boosters cover a share and the project opens a
      // season later) and optionally a loan for the school's part.
      const kind = M.projectKind(a.kind),
        blocked = M.projectAvailable(w, kind),
        quote = M.projectQuote(w, kind),
        cost = quote.cost,
        campaign = a.campaign === true,
        share = campaign
          ? TR.campaignShare(user.audience?.fanSupport ?? user.attributes.appeal)
          : 0,
        donors = Math.round((cost * share) / 100),
        owed = cost - donors,
        loanYears = Number(a.loanYears) || 0;
      if (blocked) throw Error(blocked);
      if (loanYears) {
        const f = M.finance(w, w.user);
        TR.borrow(user, {
          amount: Math.ceil(owed / 1000000) * 1000000,
          years: loanYears,
          year: w.year,
          label: M.PROJECT_LABELS[kind],
          limit: TR.loanLimit(f.income),
          power: conferenceOf(w, w.user)?.tier === 'power',
        });
        log(
          user,
          w.year,
          'Loan for ' + M.PROJECT_LABELS[kind].toLowerCase(),
          Math.ceil(owed / 1000000) * 1000000,
        );
      } else if (user.cash < owed) throw Error('Insufficient funds for this project.');
      log(user, w.year, M.PROJECT_LABELS[kind], -owed);
      user.project = {
        kind,
        cost,
        finish: quote.finish + (campaign ? 1 : 0),
        gain: quote.gain,
        ...(campaign ? { donors } : {}),
      };
      if (campaign)
        news(
          w,
          'Donor campaign launched',
          `Boosters are covering ${share}% of the ${M.PROJECT_LABELS[kind].toLowerCase()} (${money(donors)}). It opens before the ${quote.finish + 1} season.`,
        );
      break;
    }
    case 'loan': {
      const f = M.finance(w, w.user),
        loan = TR.borrow(user, {
          amount: Number(a.amount),
          years: Number(a.years),
          year: w.year,
          label: 'Department loan',
          limit: TR.loanLimit(f.income),
          power: conferenceOf(w, w.user)?.tier === 'power',
        });
      log(user, w.year, 'Loan proceeds', loan.amount);
      news(
        w,
        'Loan approved',
        `${money(loan.amount)} over ${loan.years} ${loan.years === 1 ? 'year' : 'years'} at ${loan.rate}%.`,
      );
      break;
    }
    case 'repayLoan': {
      const paid = TR.repay(user, String(a.id));
      log(user, w.year, 'Loan paid off', -paid);
      break;
    }
    case 'endowmentDraw': {
      const n = TR.specialDraw(user, Number(a.amount), w.year);
      log(user, w.year, 'Special endowment draw', n);
      break;
    }
    case 'attributes': {
      // School attributes are set at setup; once the dynasty runs, only a commissioner edits them.
      if (!w.commissioner) throw Error('Only a commissioner can edit school attributes.');
      const s = schoolOf(w, String(a.school)),
        attrs = a.attributes as Attributes;
      if (
        !s ||
        !attrs ||
        Object.entries(attrs).some(
          ([k, v]) => !(k in R.schoolAttributes(s)) || !Number.isFinite(v) || v < 0 || v > 100,
        )
      )
        throw Error('Attribute scores must be 0–100.');
      s.attributes = { ...R.schoolAttributes(s), ...attrs };
      news(w, 'Commissioner edit', s.name + ' attributes updated.');
      break;
    }
    case 'alignment': {
      // Conference membership is a commissioner's map to redraw; an athletic director moves
      // schools only through membership and expansion.
      if (!w.commissioner) throw Error('Only a commissioner can redraw the conferences.');
      const confs = a.conferences as Conference[],
        names = confs.flatMap((c) => c.teams);
      if (
        names.length !== w.schools.length ||
        new Set(names).size !== w.schools.length ||
        names.some((n) => !schoolFact(n))
      )
        throw Error('Every school needs exactly one conference.');
      for (const c of confs) {
        if (c.groups?.length) {
          const seen = new Set<string>();
          for (const g of c.groups)
            g.teams = g.teams.filter(
              (n) => c.teams.includes(n) && !seen.has(n) && (seen.add(n), true),
            );
          for (const n of c.teams.filter((n) => !seen.has(n)))
            c.groups
              .slice()
              .sort((a, b) => a.teams.length - b.teams.length)[0]
              .teams.push(n);
        }
      }
      for (const p of [...w.recruits, ...w.transfers]) {
        const old = w.conferences.find((c) => c.name === p.preferences.conference);
        if (old) p.preferences.conference = old.id;
      }
      validateAlignment(
        confs,
        w.schools.map((s) => s.name),
      );
      TV.reconcileAlignment(w, confs);
      C.initializeConferences(w);
      C.invalidateMembershipOffers(
        w,
        'Commissioner changed conference membership; review the updated landscape',
      );
      news(
        w,
        'Conference alignment updated',
        'Current season fixtures stay unchanged. Next season uses the new membership.',
      );
      break;
    }
    case 'schedulePlan':
    case 'undoSchedule':
    case 'editGame':
    case 'rules':
      throw Error('The published schedule is locked. Plan next season in offseason scheduling.');
    case 'footballScheduleSeries': {
      const school = a.school === undefined && !w.commissioner ? w.user : a.school;
      if (typeof school !== 'string' || !footballSchedulingOpen(w, school))
        throw Error('Choose a school you manage during the football offseason.');
      if (!Array.isArray(a.locks)) throw Error('Choose nonconference games for this school.');
      const own = (l: ScheduleLock) => l && (l.home === school || l.away === school);
      const proposed = a.locks as ScheduleLock[];
      if (!proposed.every(own)) throw Error('Choose only games involving the selected school.');
      if (proposed.some((l) => l.year !== undefined && l.year !== w.year + 1))
        throw Error('Choose next season for a one-time game.');
      const rules = w.settings!.rules;
      const before = rules.locks || [];
      if (proposed.some((l) => !before.some((old) => sameFootballSchedule([l], [old]))))
        throw Error('Send a scheduling invitation to book a new game.');
      // Reject stale drafts when two online members edit the same existing series.
      if (
        a.before !== undefined &&
        (!Array.isArray(a.before) || !sameFootballSchedule(before.filter(own), a.before))
      )
        throw Error('This school’s schedule changed. Reopen scheduling to review its games.');
      const locks = [...before.filter((l) => !own(l)), ...clone(proposed)];
      // A draft with conflicting opponents, weeks or game counts must fail now, before rollover.
      checkNextSeasonRules(w, { ...rules, locks });
      REL.onLocks(w, before, locks);
      rules.locks = locks;
      break;
    }
    case 'settings': {
      for (const key of LR.RULE_KEYS) if (a[key] !== undefined) setLeagueRule(w, key, a[key]);
      if (typeof a.delegate === 'boolean') w.settings!.delegate = a.delegate;
      break;
    }
    case 'delegate': {
      const count = M.delegateOffers(w, w.phase === 'transfers');
      news(
        w,
        'Staff offers prepared',
        count + ' affordable offers added. Review or revise them before the deadline.',
      );
      break;
    }
    case 'rename':
      w.name = String(a.name).trim().slice(0, 80) || w.name;
      break;
    default:
      if (
        !STAFF.staffAction(w, a) &&
        !VIS.visitAction(w, a) &&
        !PORTAL.portalAction(w, a) &&
        !EDITOR.editorAction(w, a) &&
        !HED.hoopsEditorAction(w, a) &&
        !COMM.commissionerAction(w, a) &&
        !OFFICE.officeAction(w, a) &&
        !MK.marketAction(w, a) &&
        !CMTE.committeeAction(w, a) &&
        !CV.ballotAction(w, a) &&
        !ERA.eraAction(w, a) &&
        !SEL.ballotAction(w, a)
      )
        throw Error('Unknown action.');
  }
  if (SIM_STEPS.has(a.type)) deliverScheduleMail(w);
  // A step that reaches the offseason review opens its membership window now, not at the start
  // of the next action: every screen then reads the world the next action acts on, so a vote's
  // count on its button is the count it gets.
  C.openMembershipWindow(w);
  for (const g of w.season.games) {
    if (g.gate?.signature !== X.gateSignature(g)) delete g.gate;
    if (g.telecast?.signature !== X.gateSignature(g)) delete g.telecast;
  }
  if (prior && !w.commissioner) w.signingDay = signingReport(prior, w);
  if (!w.league) closeMarkets(w);
  TV.clearMediaCache(w);
  TV.priceMarkets(w);
  rosterIndexes.delete(w);
  strengthIndexes.delete(w);
  initializePhysicals(w);
  SC.syncSchemeCoaches(w);
  ST.reconcileStatistics(w);
  if (w.phase === 'playoff') ST.syncPlayoffStats(w);
  if (w.commissioner) COMM.syncFocus(w);
  M.recordAction(w, a.type);
  w.revision++;
  // The season's own simulation steps don't take player input, and checking the whole save after
  // each one grows with its history. Player choices are still checked here; loaded, saved and
  // league worlds are checked where they come in.
  if (!SIM_STEPS.has(a.type)) validateWorld(w);
  return w;
}
const SIM_STEPS = new Set(['advance', 'simulateRound', 'simulateBowls', 'simulateTo']);
/** Expands and validates a stored world before restoring missing player styles. */
export function loadWorld(stored: World) {
  const w = expandWorld(stored);
  validateWorld(w);
  restoreBasketballStyles(w.hoops?.mbb);
  return w;
}
export function validateWorld(w: World) {
  activateSchools(w.customSchools, !!w.fcs, w.universe);
  validateSnapshot(w);
  for (const s of w.schools) if (!schoolFact(s.name)) throw Error('Unknown school in save.');
  return true;
}
export const phaseLabel: Record<Phase, string> = {
  regular: 'Regular season',
  early: 'Early signing day',
  championship: 'Championship week',
  playoff: 'Bowls & playoff',
  departures: 'Departures',
  transfers: 'Transfers & retention',
  development: 'Player development',
  final: 'National signing day',
  review: 'Season review',
};

export function termination(w: World, p: Player) {
  const fee = buyout(p, w.year + (footballOffseason(w) ? 1 : 0));
  return TREE.has(w, p.school, 'buyout-relief') ? Math.round(fee / 2) : fee;
}

export function selectPlayoffField(w: World): string[] {
  return PS.selectField(w).seeds;
}
/** Calendar week of a playoff round: after the regular season and championship week. */
export const playoffWeek = (w: World, round: number) => seasonWeeks(w) + 2 + round;
/**
 * Whether a playoff round is at a neutral site. The opening round of a field of eight or more is
 * on the better seed's campus; a four-team playoff opens with neutral-site semifinals.
 */
export const playoffNeutral = (w: World, round: number) =>
  round > 0 || competition.roundCount(w.field.length) <= 2;

export function generateRecruitingClass(w: World) {
  return newClass(w);
}

function rankProspects(pool: Recruit[]) {
  pool.sort((a, b) => b.rating - a.rating || DM.byText(a.id, b.id));
  const positions: Record<string, number> = {},
    states: Record<string, number> = {};
  pool.forEach((p, i) => {
    p.rank = i + 1;
    p.positionRank = positions[p.position] = (positions[p.position] || 0) + 1;
    p.stateRank = states[p.state] = (states[p.state] || 0) + 1;
  });
}
export { arenaProject } from './hoops/actions';
export {
  LOAN_MAX_YEARS,
  ENDOWMENT_PAYOUT,
  OVERDRAFT_RATE,
  SPECIAL_DRAW_SHARE,
  campaignShare,
  debt as loanDebt,
  loanLimit,
  loanRate,
  payment as loanPayment,
} from './treasury';
/** The person's open conference votes they haven't cast yet, in either sport. */
export function votesWaiting(w: World) {
  if (w.commissioner) return [];
  return CV.openBallots(w).filter((b) => {
    const me = b.sport === 'mbb' ? (w.hoops?.user ?? w.user) : w.user;
    return CV.members(w, b).includes(me) && b.by !== me && b.votes[me] === undefined;
  });
}
/**
 * What the current stop holds for the person before they advance, as a checklist: each item's
 * label, how many wait on them, and where to handle it. `blocks` items must be done first.
 */
export function advanceChecklist(w: World) {
  if (w.commissioner) return [];
  const out: {
    label: string;
    waiting: number;
    destination: string;
    section?: string;
    blocks?: boolean;
  }[] = [];
  const football = CAL.hasSport(w, 'football'),
    signing = football && ['early', 'final', 'transfers'].includes(w.phase),
    contracts = football && [...IN_SEASON, 'departures'].includes(w.phase);
  if (contracts) {
    const pool = new Set(w.transfers.flatMap((t) => (t.player ? [t.player.id] : [])));
    out.push({
      label: 'Expiring Contracts',
      waiting: roster(w).filter(
        (p) =>
          p.end <= w.year + 1 &&
          !pool.has(p.id) &&
          !rosterStatus(w, p).leaving &&
          !rosterStatus(w, p).signedAway,
      ).length,
      destination: 'team',
      section: 'planning',
    });
  }
  if (signing) {
    const r = signingOutlook(w);
    out.push({
      label: 'Offers Out',
      waiting: r.offers,
      destination: 'recruiting',
      section: 'offered',
    });
    if (w.phase !== 'early')
      out.push({ label: 'Staff Picks', waiting: r.staff, destination: 'recruiting' });
  }
  const votes = votesWaiting(w).length;
  if (votes || w.phase === 'review')
    out.push({
      label: 'Conference Votes',
      waiting: votes,
      destination: 'world',
      section: 'votes',
      blocks: true,
    });
  return out;
}
export type {
  Venue,
  VenueSport,
  Zone as VenueZone,
  Slot as VenueSlot,
  Piece as VenuePiece,
} from './venue';
export {
  seats as venueSeats,
  builtSeats as venueBuiltSeats,
  closedSeats as venueClosedSeats,
  deckSeats as venueDeckSeats,
  premiumSeats as venuePremiumSeats,
  openingLift as venueOpeningLift,
  added as venueAdded,
  pieceLabel as venuePieceLabel,
  meanAge as venueAge,
  MAX as VENUE_MAX,
  LIFE as VENUE_LIFE,
  VENUE_NAME,
  ZONE_LABEL,
  ZONES as VENUE_ZONES,
  isZone as isVenueZone,
  WIDE as VENUE_WIDE,
} from './venue';
export {
  plans as venuePlans,
  plan as venuePlan,
  venueOf,
  peekVenue,
  hasVenue,
  terms as venueTerms,
  gameDays as venueGameDays,
  paybackOf as venuePayback,
  type Plan as VenuePlan,
} from './venue-build';
