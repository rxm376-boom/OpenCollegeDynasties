// Commissioner mode: the player runs a conference instead of a school. Every school is run by
// the CPU (recruiting, staff, budgets, school trees); the commissioner sets the conference's
// rules, sells its TV rights, decides who joins and invests in its members.
import type { World, Conference, Action } from './engine';
import { newsId } from './engine';
import { conferenceOf, schoolOf, power, money, seeded, standings, bracket } from './engine';
export { runsConference, humanConference } from './engine';
import * as C from './conferences';
import * as PS from './postseason';
import * as SEL from './selection';
import * as HOA from './hoops/actions';
import { type Sport } from './calendar';
import * as HRK from './hoops/rankings';
import * as HV from './hoops/view';
import { hoopsSports } from './hoops';
import * as REL from './relations';
import * as R from './recruiting';
import * as TV from './media';
import * as OFFICE from './office';
import { checkNextSeasonRules, type ConferenceRule } from './schedule-rules';
import * as DM from './det-math';
import { isFcsConference, FBS_STANDARD } from './divisions';
import * as FCS from './fcs';
import * as FANS from './fans';

export type Commissioner = {
  /** Conference the player runs. */
  conference: string;
  /** First season in charge. */
  since: number;
  /** With football off: the basketball conference (by short name) the player runs. */
  hoops?: string;
};

export const isCommissioner = (w: World) => !!w.commissioner;
/** The conference the player runs, if this is a commissioner world. */
export function managed(w: World): Conference | undefined {
  return w.commissioner
    ? w.conferences.find((c) => c.id === w.commissioner!.conference)
    : undefined;
}
/** Conferences people run: the player's, or every member's in a commissioner league. */
export function offices(w: World): string[] {
  return w.league?.commissioners ?? (w.commissioner ? [w.commissioner.conference] : []);
}
/** Runs fn as the commissioner of conference id, then hands the office back. */
export function asConference<T>(w: World, id: string, fn: () => T): T {
  const was = w.commissioner!.conference;
  w.commissioner!.conference = id;
  try {
    return fn();
  } finally {
    w.commissioner!.conference = was;
  }
}
/** Runs fn once for each conference a person runs. */
export function eachOffice(w: World, fn: (c: Conference) => void) {
  for (const id of offices(w)) asConference(w, id, () => managed(w) && fn(managed(w)!));
}
export function requireManaged(w: World) {
  const c = managed(w);
  if (!c) throw Error('Commissioner tools need a commissioner dynasty.');
  return c;
}
/** The school the screens fall back on: the conference's strongest program. */
export function focusSchool(w: World, c: Conference) {
  return c.teams.slice().sort((a, b) => power(w, b) - power(w, a) || DM.byText(a, b))[0];
}

export function startCommissioner(w: World, id: string) {
  const c = w.conferences.find((c) => c.id === id);
  if (!c) throw Error('Choose a conference to run.');
  if (c.teams.length < 4) throw Error('Choose a conference with at least four schools.');
  w.commissioner = { conference: c.id, since: w.year };
  w.user = focusSchool(w, c);
  // Staff help is for a person's own school; here every school is already the CPU's.
  w.settings!.delegate = false;
}

/** The media poll a conference's members are ranked in: the FCS poll for an FCS conference. */
export function memberPoll(w: World, c: Conference, previous = false) {
  const polls = isFcsConference(c) ? FCS.fcsSeason(w)?.polls || [] : PS.rankingsOf(w)?.polls || [];
  if (previous) return polls.length >= 2 ? polls[polls.length - 2] : undefined;
  return isFcsConference(c) ? FCS.latestPoll(w) : PS.latestPoll(w);
}
/** Each member's best rank in any poll so far this season, preseason included. */
export function bestRanks(w: World, c: Conference) {
  const fcs = isFcsConference(c),
    polls = [
      fcs ? PS.preseasonPoll(w, 'FCS') : PS.preseasonPoll(w),
      ...(fcs ? FCS.fcsSeason(w)?.polls || [] : PS.rankingsOf(w)?.polls || []),
    ],
    best = new Map<string, number>();
  for (const p of polls)
    p.teams.slice(0, 25).forEach((t, i) => {
      if (c.teams.includes(t) && i + 1 < (best.get(t) ?? 99)) best.set(t, i + 1);
    });
  return best;
}
/** Members in a poll's top 25, best first, with their rank. */
export function rankedMembers(c: Conference, poll?: { teams: string[] }) {
  return (poll?.teams || [])
    .slice(0, 25)
    .map((t, i) => ({ name: t, rank: i + 1 }))
    .filter((r) => c.teams.includes(r.name));
}

/**
 * The office's weekly roundup after a regular-season week: how members did, the big wins and
 * where they stand in the poll. Marked for the conference so only its office reads it.
 */
export function weeklyRoundup(w: World, c: Conference, week: number) {
  const games = w.season.games.filter(
    (g) => g.week === week && g.winner && (c.teams.includes(g.home) || c.teams.includes(g.away)),
  );
  if (!games.length) return;
  const before = new Map(
      (memberPoll(w, c, true)?.teams || []).slice(0, 25).map((t, i) => [t, i + 1]),
    ),
    ranked = rankedMembers(c, memberPoll(w, c));
  let wins = 0,
    losses = 0;
  const big: string[] = [];
  for (const g of games)
    for (const t of [g.home, g.away]) {
      if (!c.teams.includes(t)) continue;
      const other = t === g.home ? g.away : g.home,
        rank = before.get(other);
      // conference games always split one win, one loss; the record is against everyone else
      if (!c.teams.includes(other)) {
        if (g.winner === t) wins++;
        else losses++;
      }
      if (g.winner === t && rank && (!before.get(t) || before.get(t)! > rank))
        big.push(t + ' beats No. ' + rank + ' ' + other);
    }
  const lines = [
    ...big.slice(0, 2),
    ...ranked
      .filter((r) => !before.has(r.name))
      .slice(0, 2)
      .map((r) => r.name + ' enters the poll at No. ' + r.rank),
    ranked.length
      ? ranked.length +
        ' ranked: ' +
        ranked
          .slice(0, 4)
          .map((r) => 'No. ' + r.rank + ' ' + r.name)
          .join(', ') +
        (ranked.length > 4 ? ' and more' : '')
      : 'No members in the top 25',
  ];
  news(
    w,
    c.name +
      ' week ' +
      week +
      (wins + losses
        ? ': members go ' + wins + '–' + losses + ' outside the conference'
        : ': conference play'),
    lines.join(' · ') + '.',
  );
}

/** The office's first news item, marked for the conference it welcomes. */
/** News for the office a person runs: league-wide items and their own conference's. */
export const officeNews = (w: World, id: string) =>
  w.news.filter((n) => !n.conference || n.conference === id);

/** Opens the conference office with a starting fund of 5% of a year's TV pool. */
export function openOffice(w: World) {
  const c = requireManaged(w);
  if (c.office) return;
  c.office = OFFICE.createOffice(w, c);
  OFFICE.book(w, c, 'Starting fund', Math.round((c.tv?.annual ?? 0) * 0.05));
  TV.clearMediaCache(w);
}

/** Keeps the fallback school inside the conference after membership changes. */
export function syncFocus(w: World) {
  const c = managed(w);
  if (c?.teams.length && !c.teams.includes(w.user)) w.user = focusSchool(w, c);
  eachOffice(w, (x) => OFFICE.syncMembers(w, x));
}

/** Office news, marked for the conference whose office made it so other offices don't read it. */
export function news(w: World, title: string, detail = '') {
  const conference = w.commissioner?.conference;
  w.news.unshift({
    id: newsId(w, 'c'),
    year: w.year,
    title,
    detail,
    ...(conference ? { conference } : {}),
  });
  w.news = w.news.slice(0, 70);
}

// ---------------------------------------------------------------------------------------------
// Membership

/**
 * Schools that ask to join a commissioner's conference at the offseason review: the ones that
 * would gain the most from moving, judged by the school's own preference, not the conference's.
 */
export function applicants(w: World, c: Conference, limit = 4) {
  const avgDraw =
      c.teams.reduce((n, t) => n + TV.schoolDraw(w, t), 0) / Math.max(1, c.teams.length),
    perSchool = c.tv!.annual / Math.max(1, c.teams.length);
  return w.schools
    .filter((s) => !c.teams.includes(s.name) && !C.membershipBlock(w, s.name, c, true))
    .map((s) => {
      const source = conferenceOf(w, s.name)!,
        before = TV.contractPayouts(w, source)[s.name] || 0,
        ratio = TV.schoolDraw(w, s.name) / Math.max(1, avgDraw);
      return { name: s.name, rough: perSchool * Math.min(1.4, 0.6 + ratio * 0.4) - before };
    })
    .filter((x) => x.rough > 0)
    .sort((a, b) => b.rough - a.rough || DM.byText(a.name, b.name))
    .slice(0, 10)
    .map((x) => ({ name: x.name, value: C.schoolMoveValue(w, x.name, c, true) }))
    .filter((x) => x.value.eligible)
    .sort((a, b) => b.value.utility - a.value.utility || DM.byText(a.name, b.name))
    .slice(0, limit)
    .map((x) => x.name);
}

export { windowBlock } from './conferences';
/** Why the conference can't invite a school right now, or null. */
export function inviteBlock(w: World, c: Conference, school: string) {
  const shut = C.windowBlock(w);
  if (shut) return shut;
  if (!schoolOf(w, school)) return 'Choose a school.';
  const block = C.membershipBlock(w, school, c, true);
  if (block) return block;
  const open = w.membership!.responses.filter(
    (r) => r.year === w.year && r.to === c.id && ['invited', 'approved'].includes(r.status),
  ).length;
  if (open >= 4) return 'Four membership offers are already open this offseason.';
  if (
    w.membership!.responses.some((r) => r.year === w.year && r.school === school && r.to === c.id)
  )
    return school + ' already has a decision from the conference this offseason.';
  return null;
}
function invite(w: World, school: string) {
  const c = requireManaged(w),
    block = inviteBlock(w, c, school);
  if (block) throw Error(block);
  return C.issueInvitation(w, school, c);
}

/** The make-whole offered with an invitation or approval: its seasons, and each member's part. */
function makeWhole(w: World, c: Conference, school: string, value: unknown) {
  const cover = Number(value) || 0;
  if (!(OFFICE.COVER_YEARS as readonly number[]).includes(cover) || (cover && !c.office))
    throw Error('Choose how many seasons of member losses to cover.');
  const owed = OFFICE.coverOwed(w, c, school, cover);
  return { cover, owed, total: Object.values(owed).reduce((n, v) => n + v, 0) };
}
function decideApplication(w: World, id: string, approve: boolean, coverYears?: unknown) {
  const c = requireManaged(w),
    r = w.membership?.responses.find((r) => r.id === id);
  if (!r || r.to !== c.id || r.status !== 'applied' || r.year !== w.year || w.phase !== 'review')
    throw Error('This application is no longer open.');
  if (approve) {
    const block = C.membershipBlock(w, r.school, c, true);
    if (block) throw Error(block);
    const { cover, owed, total } = makeWhole(w, c, r.school, coverYears);
    coverEntry(c, OFFICE.room(w, c), total, 0.5);
    if (c.office)
      (c.office.bonuses ??= []).push({
        school: r.school,
        amount: 0,
        year: w.year,
        share: 0.5,
        ...(cover ? { cover, covered: owed } : {}),
      });
  }
  r.status = approve ? 'approved' : 'rejected';
  r.reason = approve
    ? 'Approved by the commissioner. The school decides before the season starts.'
    : 'Declined by the commissioner';
  r.resolved = w.revision;
  return r;
}

/** A new member's entry cost has to fit in the treasury's free money. */
function coverEntry(c: Conference, room: number, bonus = 0, share = 1) {
  if (!c.office) return;
  const need = OFFICE.entryCost(c) * share + bonus;
  if (need > room)
    throw Error(
      'The treasury has ' +
        money(Math.max(0, room)) +
        ' free; the conference’s part of the entry costs is ' +
        money(OFFICE.entryCost(c) * share) +
        (bonus ? ' plus ' + money(bonus) + ' offered' : '') +
        '.',
    );
}

/**
 * Where a removed member goes. Every school plays in a conference, and an FBS program never
 * moves down to the FCS: first the best-fitting conference of its own division that the computer
 * runs and that has room (an FBS one prefers a school at the FBS standard); then the best-fitting
 * one of its division that isn't full; then the smallest one.
 */
export function removalHome(w: World, c: Conference, school: string): Conference | undefined {
  const fcs = isFcsConference(c),
    run = offices(w),
    others = w.conferences.filter((x) => x.id !== c.id && x.teams.length >= 4),
    best = (list: Conference[]) =>
      list
        .map((x) => ({ x, score: C.strategicFit(w, school, x).score }))
        .sort((a, b) => b.score - a.score || DM.byText(a.x.id, b.x.id))[0]?.x,
    open = (x: Conference) => !run.includes(x.id) && x.teams.length < 24 && !!x.tv;
  return (
    best(
      others.filter(
        (x) => isFcsConference(x) === fcs && open(x) && (fcs || power(w, school) >= FBS_STANDARD),
      ),
    ) ??
    best(others.filter((x) => isFcsConference(x) === fcs && open(x))) ??
    best(others.filter((x) => isFcsConference(x) === fcs && x.teams.length < 24)) ??
    others
      .filter((x) => isFcsConference(x) === fcs)
      .sort((a, b) => a.teams.length - b.teams.length || DM.byText(a.id, b.id))[0]
  );
}

/** Why a member can't be removed right now, or null. */
export function removalBlock(w: World, c: Conference, school: string) {
  if (w.phase !== 'review') return 'Members can be removed during the offseason review.';
  if (!c.teams.includes(school)) return school + ' is not a member.';
  if (c.teams.length <= 6) return 'The conference needs at least six schools.';
  // Membership is a commitment both ways: a school that just joined can't leave for three years,
  // and the conference can't push it out in that time either.
  const joined = schoolOf(w, school).lastMove;
  if (joined !== undefined && w.year - joined < 3)
    return school + ' joined in ' + joined + ' and has a three-year membership commitment.';
  if (
    (w.membership?.responses || []).some(
      (r) => r.year === w.year && r.from === c.id && r.kind === 'removal',
    )
  )
    return 'One removal per offseason.';
  if (!removalHome(w, c, school)) return 'No other conference has room for ' + school + '.';
  const buyout = OFFICE.removalBuyout(w, c, school);
  if (c.office && buyout > OFFICE.room(w, c))
    return (
      'The buyout is ' +
      money(buyout) +
      ' and the treasury has ' +
      money(Math.max(0, OFFICE.room(w, c))) +
      ' free.'
    );
  return null;
}

/** Removes a member: the treasury pays its buyout and the school moves to another conference. */
function remove(w: World, school: string) {
  const c = requireManaged(w),
    block = removalBlock(w, c, school);
  if (block) throw Error(block);
  return removeMember(w, c, school);
}
/** Moves a member out of `c`, paying its buyout; computer-run conferences use it too. */
export function removeMember(w: World, c: Conference, school: string) {
  const home = removalHome(w, c, school)!,
    buyout = OFFICE.removalBuyout(w, c, school),
    s = schoolOf(w, school);
  if (c.office && buyout) {
    OFFICE.book(w, c, 'Buyout to ' + school, -buyout);
    s.cash += buyout;
    s.ledger.unshift({ year: w.year, label: 'Conference buyout', amount: buyout });
    s.ledger = s.ledger.slice(0, 60);
  }
  for (const r of w.membership!.responses)
    if (
      r.year === w.year &&
      r.school === school &&
      ['invited', 'approved', 'applied'].includes(r.status)
    ) {
      r.status = 'expired';
      r.reason = 'Removed from the ' + c.name;
      r.resolved = w.revision;
    }
  w.membership!.responses.push({
    id: 'membership-' + w.year + '-' + school + '-' + c.id + '-removed',
    year: w.year,
    school,
    from: c.id,
    to: home.id,
    kind: 'removal',
    status: 'accepted',
    reason: 'Removed by the ' + c.name + ' with a ' + money(buyout) + ' buyout',
    grade: C.strategicFit(w, school, home).grade,
    rank: 1,
    created: w.revision,
    resolved: w.revision,
  });
  TV.applyMembership(w, school, home, false);
  s.lastMove = w.year;
  OFFICE.onRemoved(w, c, school);
  REL.onRemoved(w, school, c.id);
  C.clearConferenceCache(w);
  syncFocus(w);
  return { home, buyout };
}

/** The revenue guarantee, a season, that keeps a courted member home (conferences.ts stayPrice). */
export { stayPrice } from './conferences';
/** A revenue guarantee for a member another conference is courting: more of the TV pool each
 * season for C.MOVE_SEASONS seasons, paid by the other members and kept only if it stays. All
 * guarantees together can take up to O.GUARANTEE_SHARE of the members' pool. */
function retain(w: World, school: string, amount: number) {
  const c = requireManaged(w);
  if (!c.office) throw Error('Revenue guarantees come from the conference office.');
  if (w.phase !== 'review') throw Error('Retention offers are made during the offseason review.');
  const courted = (w.membership?.responses || []).some(
    (r) =>
      r.year === w.year &&
      r.school === school &&
      r.to !== c.id &&
      ['invited', 'approved'].includes(r.status) &&
      c.teams.includes(school),
  );
  if (!courted) throw Error(school + ' has no outside offer to answer.');
  if (!Number.isInteger(amount) || amount < 0) throw Error('Choose a revenue guarantee.');
  if (amount > OFFICE.guaranteeRoom(w, c, school))
    throw Error(
      'Revenue guarantees can take up to ' +
        Math.round(OFFICE.GUARANTEE_SHARE * 100) +
        '% of the members’ TV pool a season, counting every guarantee already running.',
    );
  const list = (c.office.retention ??= []).filter(
    (b) => !(b.school === school && b.year === w.year),
  );
  c.office.retention = amount ? [...list, { school, amount, year: w.year }] : list;
  TV.clearMediaCache(w);
}

function withdraw(w: World, id: string) {
  const c = requireManaged(w),
    r = w.membership?.responses.find((r) => r.id === id);
  if (!r || r.to !== c.id || !['invited', 'approved'].includes(r.status) || r.year !== w.year)
    throw Error('This offer is no longer open.');
  r.status = 'expired';
  r.reason = 'Withdrawn by the commissioner';
  if (c.office?.bonuses)
    c.office.bonuses = c.office.bonuses.filter((b) => b.school !== r.school || b.year !== w.year);
  r.resolved = w.revision;
}

// ---------------------------------------------------------------------------------------------
// Rules

function scheduleRule(w: World, value: unknown, check = false) {
  const c = requireManaged(w),
    rule = value as ConferenceRule & { groups?: Conference['groups'] };
  if (!rule || typeof rule !== 'object') throw Error('Choose scheduling rules.');
  const groups = (rule.structure === 'none' ? [] : rule.groups || []).map((g, i) => ({
    id: String(g.id || c.id + '-g' + i).slice(0, 60),
    name: String(g.name || 'Division ' + (i + 1)).slice(0, 40),
    teams: Array.isArray(g.teams) ? g.teams.map(String) : [],
  }));
  const seen = new Set<string>();
  for (const g of groups)
    for (const t of g.teams) {
      if (!c.teams.includes(t) || seen.has(t)) throw Error('Each member belongs to one group.');
      seen.add(t);
    }
  if (groups.length && (seen.size !== c.teams.length || groups.some((g) => !g.teams.length)))
    throw Error('Every member needs a group, and every group needs members.');
  const rules = structuredClone(w.settings!.rules);
  rules.conferenceRules = {
    ...(rules.conferenceRules || {}),
    [c.id]: {
      games: Number(rule.games),
      structure: groups.length ? (rule.structure === 'pods' ? 'pods' : 'divisions') : 'none',
      groups,
      playGroupAnnually: !!rule.playGroupAnnually,
      protected: (rule.protected || []).map((p) => ({
        a: String(p.a),
        b: String(p.b),
        week: Number(p.week),
        ...(p.firstHome ? { firstHome: String(p.firstHome) } : {}),
      })),
    },
  };
  const before = c.groups;
  c.groups = groups.length ? groups : undefined;
  try {
    checkNextSeasonRules(w, rules);
  } catch (e) {
    c.groups = before;
    throw e;
  }
  if (check) {
    c.groups = before;
    return;
  }
  w.settings!.rules = rules;
  news(
    w,
    c.name + ' scheduling rules updated',
    'The new rules apply from the ' + nextScheduleYear(w) + ' schedule.',
  );
}

/** The first season a scheduling change reaches: this season's schedule is made at the
 * rollover, before the office can change anything for it. */
export const nextScheduleYear = (w: World) => w.year + 1;

/** Refuses scheduling rules the office couldn't set, before members vote on them. */
export const checkScheduleRule = (w: World, value: unknown) => scheduleRule(w, value, true);

// ---------------------------------------------------------------------------------------------
// Actions

/** Commissioner actions; returns false when the action is not one of them. */
export function commissionerAction(w: World, a: Action) {
  switch (a.type) {
    case 'commInvite': {
      const c = requireManaged(w),
        bonus = Math.round(Number(a.bonus) || 0);
      if (bonus && (!c.office || bonus < 0 || bonus > OFFICE.BONUS_LIMIT))
        throw Error('Signing bonuses run up to ' + money(OFFICE.BONUS_LIMIT) + '.');
      const share = (a.share === undefined ? 1 : Number(a.share)) as OFFICE.EntryShare;
      if (!OFFICE.ENTRY_SHARES.includes(share)) throw Error('Choose who pays the entry costs.');
      const { cover, owed, total: covered } = makeWhole(w, c, String(a.school), a.cover);
      if (w.phase === 'review') coverEntry(c, OFFICE.room(w, c), bonus + covered, share);
      const r = invite(w, String(a.school));
      if (c.office)
        (c.office.bonuses ??= []).push({
          school: r.school,
          amount: bonus,
          year: w.year,
          share,
          ...(cover ? { cover, covered: owed } : {}),
        });
      news(
        w,
        c.name + ' invites ' + r.school,
        r.reason +
          (bonus ? ' · ' + money(bonus) + ' signing bonus offered' : '') +
          (cover
            ? ' · members made whole for ' +
              cover +
              ' season' +
              (cover > 1 ? 's' : '') +
              ' (' +
              money(covered) +
              ')'
            : '') +
          (c.office
            ? ' · entry costs: ' +
              (share === 1 ? 'the conference pays' : share ? 'split evenly' : 'the school pays')
            : '') +
          '.',
      );
      return true;
    }
    case 'commApplication': {
      const r = decideApplication(w, String(a.id), a.approve === true, a.cover);
      if (a.approve === true) REL.onAdmitted(w, r.school);
      news(
        w,
        (a.approve === true ? 'Application approved: ' : 'Application declined: ') + r.school,
        r.reason,
      );
      return true;
    }
    case 'commWithdraw':
      withdraw(w, String(a.id));
      return true;
    case 'commRemove': {
      const c = requireManaged(w),
        school = String(a.school),
        { home, buyout } = remove(w, school);
      news(
        w,
        c.name + ' removes ' + school,
        school +
          ' moves to the ' +
          home.name +
          ' for next season' +
          (buyout ? ' · ' + money(buyout) + ' buyout from the treasury' : '') +
          '.',
      );
      return true;
    }
    case 'commRetain': {
      const c = requireManaged(w),
        school = String(a.school),
        amount = Math.round(Number(a.amount) || 0);
      retain(w, school, amount);
      news(
        w,
        amount
          ? c.name + ' offers ' + school + ' ' + money(amount) + ' to stay'
          : 'Retention offer to ' + school + ' withdrawn',
        amount
          ? 'Paid from the treasury when the membership window closes, if ' + school + ' stays.'
          : '',
      );
      return true;
    }
    case 'commSchedule':
      scheduleRule(w, a.rule);
      return true;
  }
  return false;
}

/** One line on the conference's money and members for the office header. */
export function snapshot(w: World, c: Conference) {
  const payouts = TV.contractPayouts(w, c),
    total = Object.values(payouts).reduce((n, v) => n + v, 0);
  return {
    members: c.teams.length,
    pool: c.tv?.annual ?? 0,
    perSchool: Math.round(total / Math.max(1, c.teams.length)),
    treasury: c.treasury || 0,
    dealEnds: c.tv?.end ?? w.year,
    label: money(Math.round(total / Math.max(1, c.teams.length))),
  };
}

/** Actions that belong to a school's athletic director, closed to a commissioner. */
export const SCHOOL_ACTIONS = new Set([
  'scheme',
  'setFootballDepth',
  'footballLive',
  'footballVersus',
  'hoopsLive',
  'hoopsVersus',
  'offer',
  'withdraw',
  'board',
  'redshirt',
  'focus',
  'cut',
  'walkon',
  'walkOns',
  'fillDepth',
  'delegate',
  'gameTicket',
  'ticket',
  'nil',
  'sponsor',
  'project',
  'venueBuild',
  'loan',
  'repayLoan',
  'endowmentDraw',
  'treeBuy',
  'treeRefund',
  'requestConference',
  'acceptConference',
  'declineConference',
  'joinConference',
  'hireCoach',
  'extendCoach',
  'supportStaff',
  'visit',
  'cancelVisit',
  'promiseRole',
  'retentionRaise',
  'resign',
  'declineStaff',
  'approveStaff',
]);

/** A conference's members in its own division's playoff field this season. */
export function playoffMembers(w: World, c: Conference) {
  const field = isFcsConference(c) ? (FCS.fcsSeason(w)?.field ?? []) : w.field;
  return field.filter((t) => c.teams.includes(t));
}
/** The national champion of a conference's own division, once crowned. */
export const divisionChampion = (w: World, c: Conference) =>
  isFcsConference(c) ? FCS.champion(w) : bracket(w).champion;
/** What a conference title win earns in the conference's own division, in plain words. */
export function bidLineFor(w: World, c: Conference) {
  if (!isFcsConference(c)) return PS.bidLine(w);
  return FCS.celebrates(c.name)
    ? 'The champion plays in the ' + FCS.BOWL_NAME + ' instead of the FCS playoff.'
    : FCS.earnsAutoBid(c)
      ? 'The champion earns an automatic FCS playoff bid.'
      : 'With fewer than ' +
        FCS.AUTO_BID_MEMBERS +
        ' members, the champion needs an at-large bid for the FCS playoff.';
}

/** The commissioner's line in the "field is set" news: how many members made the postseason. */
export function postseasonLine(w: World) {
  const c = managed(w);
  if (!c) return '';
  const field = playoffMembers(w, c),
    fcs = isFcsConference(c),
    bowls = fcs
      ? 0
      : (PS.postseasonOf(w)?.bowls || []).filter(
          (g) => c.teams.includes(g.home) || c.teams.includes(g.away),
        ).length;
  return (
    ' ' +
    c.name +
    ': ' +
    field.length +
    (field.length === 1 ? ' playoff team' : ' playoff teams') +
    (field.length ? ' (' + field.join(', ') + ')' : '') +
    (fcs ? '.' : ', ' + bowls + (bowls === 1 ? ' bowl team.' : ' bowl teams.'))
  );
}

/** The commissioner's welcome to a new season. */
export function newSeason(w: World) {
  const c = managed(w);
  if (!c) return;
  // ranked among the conferences of its own division
  const ranked = w.conferences
      .filter((x) => x.teams.length && isFcsConference(x) === isFcsConference(c))
      .map((x) => ({
        id: x.id,
        avg: x.teams.reduce((n, t) => n + power(w, t), 0) / x.teams.length,
      }))
      .sort((a, b) => b.avg - a.avg),
    rank = ranked.findIndex((x) => x.id === c.id) + 1;
  news(
    w,
    (offices(w).length > 1 ? c.name + ': welcome to ' : 'Welcome to ') + w.year,
    c.name +
      ' enters the season with ' +
      c.teams.length +
      ' members, ranked No. ' +
      rank +
      ' of ' +
      ranked.length +
      (isFcsConference(c) ? ' FCS' : ' FBS') +
      ' conferences by program strength.',
  );
}

/** Signing-deadline news from the league office: how the conference's classes stack up. */
export function signingNews(w: World, transfer: boolean, early: boolean) {
  const c = managed(w);
  if (!c) return;
  const scores = w.schools
      .map((s) => ({ name: s.name, points: R.classStats(w, s.name).points }))
      .sort((a, b) => b.points - a.points || DM.byText(a.name, b.name)),
    members = scores.map((x, i) => ({ ...x, rank: i + 1 })).filter((x) => c.teams.includes(x.name)),
    signed = (transfer ? w.transfers : w.recruits).filter(
      (p) => p.commitment && c.teams.includes(p.commitment),
    ).length,
    best = members[0];
  news(
    w,
    (early ? 'Early signing day' : transfer ? 'Transfer window' : 'National signing day') +
      ': ' +
      signed +
      ' ' +
      (transfer ? 'transfers join ' : 'signees for ') +
      c.name +
      ' schools',
    best && !transfer
      ? 'Top class: ' + best.name + ', No. ' + best.rank + ' nationally.'
      : 'Member rosters are set for the next stage.',
  );
}
export function departuresNews(w: World) {
  const c = managed(w);
  if (!c) return;
  const portal = w.transfers.filter((t) => t.player && c.teams.includes(t.player.school)).length;
  news(
    w,
    'Departures processed',
    portal + ' players from ' + c.name + ' schools entered the transfer portal.',
  );
}

export type AgendaItem = {
  id: string;
  title: string;
  detail: string;
  /** Where the item is handled. */
  go: 'members' | 'support' | 'conference' | 'world' | 'office';
  section?: string;
  urgent?: boolean;
  /** The sport the item belongs to; none for the office's own business, which covers every
   * sport. A to-do opens its own sport's page, whichever sport the office is showing. */
  sport?: Sport;
};
/** Whether football's postseason still has games to play: a bowl, a playoff round or an FCS
 * round. Once the last of them is played there is nothing left to watch. */
const footballPostseasonOn = (w: World) =>
  w.phase === 'playoff' &&
  ((PS.postseasonOf(w)?.bowls || []).some((g) => !g.winner) ||
    !bracket(w).champion ||
    FCS.openRound(w) >= 0);
/** What needs the commissioner's attention now, most pressing first. */
export function agenda(w: World): AgendaItem[] {
  const c = managed(w);
  if (!c) return [];
  const items: AgendaItem[] = [],
    responses = (w.membership?.responses || []).filter((r) => r.year === w.year);
  if (c.tv && c.tv.end <= w.year)
    items.push({
      id: 'tv',
      title: 'Choose a TV agreement',
      detail: c.name + ' is on a one-year bridge at market rate until you sign a new deal.',
      go: 'conference',
      section: 'media',
      urgent: true,
    });
  else if (c.tv && c.tv.end === w.year + 1)
    items.push({
      id: 'tv-soon',
      title: 'TV agreement ends after next season',
      detail: 'Offers open when the current deal expires in ' + c.tv.end + '.',
      go: 'conference',
      section: 'media',
    });
  if (w.phase === 'review') {
    const waiting = responses.filter((r) => r.to === c.id && r.status === 'applied');
    items.push({
      // a new application is a new item, so the office stops for it again
      id: 'window-' + waiting.length,
      title: waiting.length
        ? waiting.length + (waiting.length === 1 ? ' school wants' : ' schools want') + ' to join'
        : 'The membership window is open',
      detail: waiting.length
        ? waiting.map((r) => r.school).join(', ') + '. Approve or decline before the season starts.'
        : 'Invite schools before the season starts. Schools decide when the window closes.',
      go: 'members',
      section: 'expansion',
      urgent: waiting.length > 0,
    });
  }
  for (const r of responses.filter(
    (r) =>
      c.teams.includes(r.school) && r.to !== c.id && ['invited', 'approved'].includes(r.status),
  ))
    items.push({
      id: 'threat-' + r.id,
      title:
        r.school +
        ' has an offer from the ' +
        (w.conferences.find((x) => x.id === r.to)?.name || 'another conference'),
      detail:
        'It decides before next season. Beat the offer with a revenue guarantee from Members, ' +
        'or raise its mood from Support with a grant, a loan or courting.',
      go: 'members',
      section: 'expansion',
      urgent: true,
    });
  if (SEL.ballotDue(w))
    items.push({
      id: 'ballot-' + SEL.ballotWeek(w),
      title: 'Selection committee ballot due',
      detail:
        'File your top 25 for ' +
        (w.phase === 'championship' ? 'selection day' : 'this week’s playoff rankings') +
        '. Without it your seat follows the computed order.',
      go: 'world',
      section: 'rankings',
      urgent: true,
      sport: 'football',
    });
  for (const sport of hoopsSports(w)) {
    const s = w.hoops?.[sport];
    if (s && HOA.ballotDue(w, s))
      items.push({
        id: 'ballot-' + sport + '-' + s.year + '-' + HOA.ballotWeek(s),
        title: HOA.selectionBallot(s)
          ? 'Selection Day ballot due'
          : 'Selection committee ballot due',
        detail:
          (HOA.selectionBallot(s)
            ? 'File your top 50 for Selection Day'
            : 'File your top 25 for this week’s committee rankings') +
          '. Without it your seat follows the computed order.',
        go: 'world',
        section: 'ballot',
        urgent: true,
        sport,
      });
  }
  if (w.phase === 'championship') {
    const t = PS.postseasonOf(w)?.titleGames.find((g) => g.conference === c.id);
    if (t)
      items.push({
        id: 'title',
        title: t.name + ': ' + t.away + ' vs ' + t.home,
        detail: t.site + '. ' + bidLineFor(w, c),
        go: 'world',
        section: 'playoff',
        sport: 'football',
      });
  }
  if (c.office) {
    const unhappy = c.teams.filter((t) => OFFICE.mood(c, t) < 45),
      broke = c.teams.filter((t) => schoolOf(w, t).cash < 1000000);
    if (unhappy.length)
      items.push({
        id: 'mood',
        title:
          unhappy.length === 1
            ? unhappy[0] + ' is unhappy with the conference'
            : unhappy.length + ' members are unhappy with the conference',
        detail: 'Unhappy members vote against you and listen when other conferences call.',
        go: 'support',
        urgent: unhappy.some((t) => OFFICE.mood(c, t) < 30),
      });
    if (broke.length)
      items.push({
        id: 'broke',
        title:
          broke.length === 1
            ? broke[0] + ' is short of money'
            : broke.length + ' members are short of money',
        detail: 'A grant or a loan keeps them investing in their programs.',
        go: 'support',
      });
  }
  if (footballPostseasonOn(w))
    items.push({
      id: 'postseason',
      title: isFcsConference(c) ? 'FCS Playoff' : 'Bowls and the Playoff',
      detail: postseasonLine(w).trim(),
      go: 'world',
      section: 'playoff',
      sport: 'football',
    });
  return items;
}

/** Members in conference-standings order with this season's records. */
/**
 * The Members table in one sport: each member's record (overall and in conference), poll rank and
 * team strength in that sport, beside the school-wide money, facilities and fans. A member that
 * doesn't play the sport has no record, rank or strength in it.
 */
export function memberTable(w: World, sport: Sport = 'football') {
  const c = managed(w);
  if (!c) return [];
  const hs = sport === 'football' ? undefined : w.hoops?.[sport],
    rows = new Map(standings(w).map((r) => [r.team, r])),
    payouts = TV.contractPayouts(w, c),
    ranks = new Map(
      hs
        ? (hs.polls.at(-1)?.teams ?? []).slice(0, 25).map((e, i) => [e.t, i + 1])
        : rankedMembers(c, memberPoll(w, c)).map((r) => [r.name, r.rank]),
    ),
    hoopsRecords = hs && HRK.records(hs);
  return c.teams
    .map((name) => {
      const s = schoolOf(w, name),
        plays = hs ? !!hs.programs[name] : true,
        r = hs
          ? (hoopsRecords!.get(name) ?? { w: 0, l: 0, cw: 0, cl: 0 })
          : (() => {
              // every game played, title game, bowl and playoff included
              const all = PS.record(w, name),
                conf = rows.get(name);
              return { w: all.wins, l: all.losses, cw: conf?.cw ?? 0, cl: conf?.cl ?? 0 };
            })();
      return {
        name,
        plays,
        w: r.w,
        l: r.l,
        cw: r.cw,
        cl: r.cl,
        rank: ranks.get(name),
        /** Team strength on the 0–100 grade scale. */
        power: !plays ? 0 : hs ? HV.abilityScale(HV.teamAbility(hs, name)) : power(w, name),
        payout: payouts[name] || 0,
        cash: s.cash,
        facilities: s.attributes.facilities,
        // fan support today, not where it stood when the dynasty began
        fans: FANS.support(s),
      };
    })
    .sort(
      (a, b) =>
        Number(b.plays) - Number(a.plays) ||
        b.cw / Math.max(1, b.cw + b.cl) - a.cw / Math.max(1, a.cw + a.cl) ||
        b.cw - a.cw ||
        b.w - a.w ||
        b.power - a.power ||
        DM.byText(a.name, b.name),
    );
}

/** Membership decisions this offseason that involve the commissioner's conference. */
export function membershipBoard(w: World) {
  const c = managed(w);
  if (!c) return { applications: [], offers: [], threats: [], history: [] };
  const rs = (w.membership?.responses || []).filter((r) => r.year === w.year);
  return {
    applications: rs.filter((r) => r.to === c.id && r.status === 'applied'),
    offers: rs.filter(
      (r) =>
        (r.to === c.id && r.kind === 'invitation') || (r.to === c.id && r.status === 'approved'),
    ),
    threats: rs.filter((r) => c.teams.includes(r.school) && r.to !== c.id),
    history: (w.membership?.responses || [])
      .filter((r) => (r.to === c.id || r.from === c.id) && r.status === 'accepted')
      .slice(-20)
      .reverse(),
  };
}

/** Schools worth inviting: the conference's strategic shortlist, with how keen each school is. */
export function prospects(w: World, limit = 12) {
  const c = managed(w);
  if (!c) return [];
  return w.schools
    .filter((s) => !c.teams.includes(s.name))
    .map((s) => C.strategicFit(w, s.name, c))
    .sort((a, b) => b.score - a.score || DM.byText(a.name, b.name))
    .slice(0, limit * 3)
    .map((f) => {
      // a school that applied, or was already invited or turned down, this offseason can't be
      // invited again (see invite)
      const decided = w.membership?.responses.some(
          (r) => r.year === w.year && r.school === f.name && r.to === c.id,
        ),
        block =
          C.membershipBlock(w, f.name, c, true) ||
          (decided
            ? f.name + ' already has a decision from the conference this offseason.'
            : undefined),
        value = block ? undefined : C.schoolMoveValue(w, f.name, c, true);
      return {
        name: f.name,
        grade: f.grade,
        score: f.score,
        rows: f.rows,
        block,
        interest: value
          ? value.eligible
            ? 'Interested'
            : value.utility > -3000000
              ? 'Undecided'
              : 'Unlikely'
          : 'Unavailable',
        gain: value?.gain ?? 0,
        conference: conferenceOf(w, f.name)?.name || '',
      };
    })
    .sort((a, b) => INTEREST[a.interest] - INTEREST[b.interest] || b.score - a.score)
    .slice(0, limit);
}

const INTEREST: Record<string, number> = {
  Interested: 0,
  Undecided: 1,
  Unlikely: 2,
  Unavailable: 3,
};

export const rng = (w: World, key: string) =>
  seeded(w.seed + ':commissioner:' + w.year + ':' + key);
