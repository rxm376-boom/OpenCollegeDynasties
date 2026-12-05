// Athletic director mode: a conference's decisions go to its members. When a conference has a
// school a person runs, its office brings what it would otherwise decide alone (membership
// invitations, removing a member below the FBS standard, a new TV deal) to a member vote, and an
// athletic director with "Conference agenda" (school tree) puts items of their own to it:
// invitations, conference game counts, the TV payout split and a TV deal, and in basketball the
// conference game count and the tournament field. Football items are decided as the offseason
// review closes; basketball items once the basketball season is over. Each member votes once:
// people cast their own vote, the computer votes its interest. A commissioner's own conference
// runs on its office's switches instead (office.ts).
import type { World, Conference, Action } from './engine';
import { conferenceOf, newsId, seeded } from './engine';
import * as O from './office';
import * as PS from './postseason';
import * as TV from './media';
import * as C from './conferences';
import * as COMM from './commissioner';
import * as CAL from './calendar';
import { has as treeHas } from './school-tree';
import * as HTREE from './hoops/tree';
import { isHoopsHuman } from './hoops/index';
import type { HConference } from './hoops/types';
import { checkConferenceGameBookings } from './hoops/schedule';
import { isFcsConference, isFcsNow } from './divisions';
import { checkNextSeasonRules } from './schedule-rules';

export type BallotKind =
  | 'invite'
  | 'remove'
  | 'games'
  | 'tv'
  | 'payout'
  | 'hoopsGames'
  | 'hoopsField'
  | 'title';
export type ConferenceBallot = {
  id: string;
  year: number;
  sport: 'football' | 'mbb';
  /** The football conference id, or the basketball conference id. */
  conference: string;
  kind: BallotKind;
  /** 'office' when the conference brings it, else the school that proposed it. */
  by: string;
  school?: string;
  value?: number;
  /** A TV ballot's offer as the members saw it: the deal signs at these terms. */
  deal?: TV.MediaProposal;
  weights?: TV.PayoutWeights;
  expansion?: 'fixed' | 'value';
  factor?: number;
  /** Votes people cast, by school. */
  votes: Record<string, boolean>;
  result?: { yes: string[]; no: string[]; need: number; passed: boolean };
};

export const OFFICE_BY = 'office';
const KEEP = 60;
const AREA: Record<BallotKind, O.Area> = {
  invite: 'membership',
  remove: 'membership',
  games: 'games',
  tv: 'tv',
  payout: 'revenue',
  hoopsGames: 'games',
  hoopsField: 'title',
  title: 'title',
};
export const KIND_LABEL: Record<BallotKind, string> = {
  invite: 'Invitation',
  remove: 'Removal',
  games: 'Conference games',
  tv: 'TV deal',
  payout: 'TV payout split',
  hoopsGames: 'Conference games',
  hoopsField: 'Tournament field',
  title: 'Title game',
};

// Reading never writes: only a new ballot (`add`) gives a world its list, so a commissioner
// world, which holds no ballots, never gains one by being looked at.
const ballots = (w: World) => w.conferenceBallots ?? [];
export const openBallots = (w: World) => ballots(w).filter((b) => !b.result);
/** Ballots are an athletic director's: commissioner worlds never hold them. */
export const active = (w: World) => !w.commissioner;

/** The basketball conference a school plays in. */
export const hoopsHome = (w: World, school: string) =>
  w.hoops?.mbb?.conferences.find((c) => c.teams.includes(school));
function hoopsConf(w: World, id: string) {
  return w.hoops?.mbb?.conferences.find((c) => c.id === id);
}
/** A ballot's conference members. */
export function members(w: World, b: Pick<ConferenceBallot, 'sport' | 'conference'>) {
  return (
    (b.sport === 'mbb'
      ? hoopsConf(w, b.conference)?.teams
      : w.conferences.find((c) => c.id === b.conference)?.teams) ?? []
  );
}
/** The name a ballot's conference goes by. */
export function conferenceName(w: World, b: Pick<ConferenceBallot, 'sport' | 'conference'>) {
  return b.sport === 'mbb'
    ? (hoopsConf(w, b.conference)?.short ?? 'The conference')
    : (w.conferences.find((c) => c.id === b.conference)?.name ?? 'The conference');
}
const human = (w: World, b: Pick<ConferenceBallot, 'sport'>, school: string) =>
  b.sport === 'mbb'
    ? isHoopsHuman(w, school)
    : school === w.user || !!w.league?.humans.includes(school);

/** A school's conference ballots, open ones first then the latest results. */
export function ballotsFor(w: World, school: string) {
  const list = ballots(w).filter((b) => members(w, b).includes(school) || b.by === school);
  return {
    open: list.filter((b) => !b.result),
    past: list.filter((b) => b.result).slice(0, 12),
  };
}
/** Whether a person's conference brings anything to them: they have a vote or can propose. */
export const hasVotes = (w: World, school: string) =>
  active(w) &&
  (ballotsFor(w, school).open.length > 0 ||
    ballotsFor(w, school).past.length > 0 ||
    setsAgenda(w, school, 'football') ||
    setsAgenda(w, school, 'mbb'));
/** Whether a school sets its conference's agenda in a sport. */
export function setsAgenda(w: World, school: string, sport: 'football' | 'mbb') {
  return sport === 'mbb'
    ? HTREE.has(w.hoops, school, 'h-conference-agenda') || treeHas(w, school, 'conference-agenda')
    : treeHas(w, school, 'conference-agenda');
}

/** A ballot in words: "Invite Boise", "Conference games: 9". */
export function describe(w: World, b: ConferenceBallot) {
  switch (b.kind) {
    case 'invite':
      return 'Invite ' + b.school;
    case 'remove':
      return 'Remove ' + b.school;
    case 'games':
    case 'hoopsGames':
      return 'Conference games: ' + b.value;
    case 'hoopsField':
      return 'Tournament field: ' + (b.value ? b.value + ' teams' : 'everyone');
    case 'title':
      return b.value ? 'Play a title game' : 'Drop the title game';
    case 'tv':
      return 'TV deal: ' + b.deal!.years + ' years, ' + b.deal!.partner;
    case 'payout':
      return (
        'TV split: ' +
        b.weights!.equal +
        '% equal, ' +
        b.weights!.audience +
        '% audience, ' +
        b.weights!.performance +
        '% performance'
      );
  }
}

/** The ballot as the action the office's member interests read. */
function asAction(b: ConferenceBallot): Action {
  switch (b.kind) {
    case 'invite':
      return { type: 'commInvite', school: b.school };
    case 'remove':
      return { type: 'commRemove', school: b.school };
    case 'games':
      return { type: 'commSchedule', rule: { games: b.value } };
    case 'tv':
      return {
        type: 'media',
        conference: b.conference,
        years: b.deal!.years,
        partner: b.deal!.partner,
      };
    case 'payout':
      return {
        type: 'mediaRules',
        conference: b.conference,
        weights: b.weights,
        expansion: b.expansion,
        factor: b.factor,
      };
    case 'hoopsGames':
      return { type: 'hoopsConference', games: b.value };
    case 'hoopsField':
      return { type: 'hoopsConference', size: b.value };
    case 'title':
      return { type: 'commTitle', format: b.value ? 'top2' : 'none' };
  }
}

/** How each member votes: a person's vote where they cast one, else the member's interest. */
export function tally(w: World, b: ConferenceBallot) {
  const list = members(w, b).slice().sort(),
    action = asAction(b),
    area = AREA[b.kind],
    lean =
      b.sport === 'mbb'
        ? O.hoopsMemberInterest(w, hoopsConf(w, b.conference)!, action, area)
        : O.memberInterest(w, w.conferences.find((c) => c.id === b.conference)!, action, area),
    yes: string[] = [],
    no: string[] = [];
  for (const n of list) {
    const cast = b.votes[n] ?? (n === b.by ? true : undefined),
      v = cast ?? lean(n) + (seeded(w.seed + ':conference-vote:' + b.id + ':' + n)() - 0.5) * 2 > 0;
    (v ? yes : no).push(n);
  }
  const need = O.votesNeeded(list.length, area);
  return { yes, no, need, passed: yes.length >= need };
}

function add(w: World, b: Omit<ConferenceBallot, 'id' | 'year' | 'votes'>) {
  if (!active(w)) throw Error('Commissioners decide in their own office.');
  const n = ballots(w).filter((x) => x.year === w.year).length;
  const ballot: ConferenceBallot = {
    id: w.year + '-' + b.sport + '-' + b.conference + '-' + b.kind + '-' + n,
    year: w.year,
    votes: {},
    ...b,
  };
  w.conferenceBallots = [ballot, ...ballots(w)].slice(0, KEEP);
  return ballot;
}

/** Whether a conference's office brings its choices to a vote: a person plays one of its
 * schools, and no commissioner runs it. */
export const votesOn = (w: World, c: Conference) =>
  active(w) &&
  !COMM.offices(w).includes(c.id) &&
  c.teams.some((n) => human(w, { sport: 'football' }, n));

/** The office puts a choice to its members (membership, removals, an expiring TV deal). */
export function bring(
  w: World,
  c: Conference,
  item: Pick<ConferenceBallot, 'kind' | 'school' | 'deal'>,
) {
  if (
    openBallots(w).some(
      (b) =>
        b.sport === 'football' &&
        b.conference === c.id &&
        b.kind === item.kind &&
        b.school === item.school,
    )
  )
    return;
  const b = add(w, { sport: 'football', conference: c.id, by: OFFICE_BY, ...item });
  for (const n of c.teams.filter((n) => human(w, b, n)))
    news(w, c.name + ' vote: ' + describe(w, b), 'Members vote ' + voteDate(w, b) + '.', n);
}

// ---- Proposals --------------------------------------------------------------------------------

/** The basketball conference a school's proposals go to; refuses one it can't change. */
function proposerHoops(w: World, school: string) {
  const h = hoopsHome(w, school);
  if (!h) throw Error('Your school doesn’t play basketball.');
  return h;
}
const hoopsGamesRange = (h: HConference) => {
  const n = h.teams.length;
  return [Math.min(n - 1, 14), Math.min(22, 2 * (n - 1))] as const;
};
/** The football conference game counts a conference can choose. */
export const gamesRange = (w: World, c: Conference) =>
  [Math.min(6, c.teams.length - 1), Math.min(10, c.teams.length - 1)] as const;
export { hoopsGamesRange };

/** Whether a football conference plays a title game this season. */
export const playsTitleGame = (w: World, c: Conference) =>
  PS.hostsTitleGame(w, w.season.conferences.find((x) => x.id === c.id) ?? c);

/** An athletic director puts an item to their conference's vote. */
export function propose(w: World, a: Action) {
  const school = w.user,
    kind = String(a.kind) as BallotKind,
    sport: 'football' | 'mbb' = kind === 'hoopsGames' || kind === 'hoopsField' ? 'mbb' : 'football';
  if (!active(w)) throw Error('Commissioners decide in their own office.');
  if (!(kind in AREA) || kind === 'remove') throw Error('Choose what to put to the vote.');
  if (!setsAgenda(w, school, sport))
    throw Error('Putting items to the vote takes Conference agenda, in the school tree.');
  if (openBallots(w).some((b) => b.by === school))
    throw Error('You already have an item before your conference.');
  if (sport === 'mbb') {
    const h = proposerHoops(w, school),
      value = Number(a.value);
    if (kind === 'hoopsGames') {
      const [lo, hi] = hoopsGamesRange(h);
      if (!Number.isInteger(value) || value < lo || value > hi)
        throw Error(`Choose between ${lo} and ${hi} conference games.`);
      if (value === h.games) throw Error('That is already the conference’s game count.');
      checkConferenceGameBookings(w.hoops!.mbb!, h, value, w.scheduleInvites);
    } else {
      if (!Number.isInteger(value) || (value !== 0 && (value < 4 || value > h.teams.length)))
        throw Error(`Choose 4 to ${h.teams.length} teams, or everyone.`);
      if (value === h.format.size || (value === 0 && h.format.size >= h.teams.length))
        throw Error('That is already the tournament field.');
    }
    return add(w, { sport, conference: h.id, kind, by: school, value });
  }
  const c = conferenceOf(w, school)!;
  if (kind === 'invite') {
    const target = String(a.school);
    if (!w.schools.some((s) => s.name === target) || c.teams.includes(target))
      throw Error('Choose a school outside your conference.');
    if (human(w, { sport }, target)) throw Error('A league member applies on their own.');
    if (isFcsConference(c) !== isFcsNow(w, target) && isFcsConference(c))
      throw Error('An FCS conference invites FCS schools.');
    const shut = C.windowBlock(w);
    if (shut) throw Error(shut);
    return add(w, { sport, conference: c.id, kind, by: school, school: target });
  }
  if (kind === 'games') {
    const value = Number(a.value),
      [lo, hi] = gamesRange(w, c),
      now = w.settings?.rules.conferenceRules?.[c.id]?.games ?? w.settings!.rules.conferenceGames;
    if (!Number.isInteger(value) || value < lo || value > hi)
      throw Error(`Choose between ${lo} and ${hi} conference games.`);
    if (value === now) throw Error('That is already the conference’s game count.');
    return add(w, { sport, conference: c.id, kind, by: school, value });
  }
  if (kind === 'title') {
    const value = Number(a.value);
    if (value !== 0 && value !== 1) throw Error('Choose whether to play a title game.');
    if (!!value === playsTitleGame(w, c))
      throw Error(
        value ? 'The conference already plays a title game.' : 'The conference has no title game.',
      );
    return add(w, { sport, conference: c.id, kind, by: school, value });
  }
  if (kind === 'tv') {
    const years = Number(a.years),
      partner = String(a.partner || 'cable');
    if (c.tv && c.tv.end > w.year + 1)
      throw Error('A new TV deal goes to the vote in the current deal’s last season.');
    const deal = TV.mediaProposal(w, c, years, partner);
    return add(w, { sport, conference: c.id, kind, by: school, deal });
  }
  const weights = a.weights as TV.PayoutWeights;
  if (
    !weights ||
    Object.keys(weights).sort().join(',') !== 'audience,equal,performance' ||
    Object.values(weights).some((v) => !Number.isFinite(v) || v < 0 || v > 100) ||
    Math.abs(weights.equal + weights.audience + weights.performance - 100) > 1e-7
  )
    throw Error('Payout weights must total 100%.');
  const expansion = a.expansion === 'value' ? 'value' : 'fixed',
    factor = Number(a.factor ?? c.tv!.expansionFactor);
  if (!Number.isFinite(factor) || factor < 0 || factor > 1)
    throw Error('Choose an expansion factor from 0 to 1.');
  return add(w, {
    sport,
    conference: c.id,
    kind: 'payout',
    by: school,
    weights: { ...weights },
    expansion,
    factor,
  });
}

/** Actions an athletic director takes on their conference's ballots. */
export function ballotAction(w: World, a: Action) {
  switch (a.type) {
    case 'confPropose':
      propose(w, a);
      return true;
    case 'confVote': {
      const b = openBallots(w).find((b) => b.id === a.id);
      if (!b || !members(w, b).includes(w.user) || b.by === w.user)
        throw Error('Choose an open vote in your conference.');
      b.votes[w.user] = a.yes === true;
      return true;
    }
    case 'confWithdraw': {
      const i = ballots(w).findIndex((b) => b.id === a.id && !b.result && b.by === w.user);
      if (i < 0) throw Error('Choose your open item.');
      ballots(w).splice(i, 1);
      return true;
    }
  }
  return false;
}

/** The date members' votes on an item are counted, "Jul 4": football's as the offseason review
 * closes, basketball's once the basketball season is over. */
export const voteDate = (w: World, b: Pick<ConferenceBallot, 'sport'>) =>
  CAL.dateOf(b.sport === 'mbb' ? CAL.hoopsSettles(w) : CAL.reviewCloses(w));

// ---- Settling ---------------------------------------------------------------------------------

/** Decides one ballot and applies it when it passes. */
function decide(w: World, b: ConferenceBallot, apply: (b: ConferenceBallot) => void) {
  const t = tally(w, b);
  b.result = t;
  const name = conferenceName(w, b);
  if (t.passed) {
    try {
      apply(b);
    } catch (e) {
      // The world moved on since the vote was called (a member left, a deal was signed).
      b.result = { ...t, passed: false };
      news(w, name + ' vote: ' + describe(w, b), 'Passed, but ' + (e as Error).message);
      return;
    }
  }
  news(
    w,
    name + (t.passed ? ' members approve: ' : ' members vote down: ') + describe(w, b),
    t.yes.length + '–' + t.no.length + ' (' + t.need + ' needed).',
  );
}

/** Football items, as the offseason review closes and before schools answer invitations. */
export function settleFootball(w: World) {
  if (!active(w)) return;
  for (const b of openBallots(w).filter((b) => b.sport === 'football'))
    decide(w, b, (b) => {
      const c = w.conferences.find((c) => c.id === b.conference);
      if (!c) throw Error('the conference is gone.');
      switch (b.kind) {
        case 'invite':
          if (c.teams.includes(b.school!)) throw Error(b.school + ' already joined.');
          C.inviteByVote(w, b.school!, c);
          break;
        case 'remove':
          C.removeByVote(w, c, b.school!);
          break;
        case 'games': {
          const rules = structuredClone(w.settings!.rules);
          rules.conferenceRules = {
            ...(rules.conferenceRules || {}),
            [c.id]: {
              structure: 'none',
              groups: [],
              playGroupAnnually: false,
              protected: [],
              ...rules.conferenceRules?.[c.id],
              games: b.value!,
            },
          };
          checkNextSeasonRules(w, rules);
          w.settings!.rules = rules;
          break;
        }
        case 'tv':
          // signed at the rollover on the terms voted, when the current deal runs out (passedDeal)
          break;
        case 'title':
          c.titleGame = !!b.value;
          break;
        case 'payout':
          c.tv!.weights = { ...b.weights! };
          c.tv!.expansion = b.expansion!;
          c.tv!.expansionFactor = b.factor!;
          TV.clearMediaCache(w);
          break;
      }
    });
}

/** The TV deal open before a conference's members right now, if any. */
export function openTvBallot(w: World, c: Conference) {
  return openBallots(w).find(
    (b) => b.sport === 'football' && b.kind === 'tv' && b.conference === c.id,
  );
}

/** The TV deal a conference's members approved last offseason, signed as the new season starts. */
export function passedDeal(w: World, c: Conference) {
  return ballots(w).find(
    (b) =>
      b.sport === 'football' &&
      b.kind === 'tv' &&
      b.conference === c.id &&
      b.year === w.year - 1 &&
      b.result?.passed,
  );
}

/** Basketball items, once the basketball season is over. */
export function settleHoops(w: World) {
  if (!active(w)) return;
  for (const b of openBallots(w).filter((b) => b.sport === 'mbb'))
    decide(w, b, (b) => {
      const h = hoopsConf(w, b.conference);
      if (!h) throw Error('the conference is gone.');
      if (b.kind === 'hoopsGames') {
        const [lo, hi] = hoopsGamesRange(h);
        const games = Math.min(hi, Math.max(lo, b.value!));
        checkConferenceGameBookings(w.hoops!.mbb!, h, games, w.scheduleInvites);
        h.games = games;
      } else h.format = { ...h.format, size: b.value! > h.teams.length ? 0 : b.value! };
    });
}

function news(w: World, title: string, detail: string, school?: string) {
  w.news.unshift({
    id: newsId(w, 'n'),
    year: w.year,
    title,
    detail,
    ...(school ? { school } : {}),
  });
  w.news = w.news.slice(0, 70);
}
