// Online leagues: several people each run one school in a shared world. The engine treats every
// member school as human (no CPU recruiting, budgets or staff moves). Members act only for their
// own school; the league advances one step (a week, a signing day, a playoff round or an
// offseason stage) when everyone is ready or the shared timer runs out.
import * as E from './engine';
import type { LeagueAlignment } from './league-client';
import * as CAL from './calendar';
import * as COMM from './commissioner';
import * as HO from './hoops';
import * as HD from './hoops/data';
import { canScheduleFor, schedulingInvitations } from './scheduling-invitations';
import { basketballSchedulingOpen } from './hoops/schedule';
import { basketballScheduleSchool, HOOPS_COMMISSIONER_ACTIONS } from './hoops/actions';
import * as DEPT from './department';
import * as OFFICE from './office';
import * as STOP from './stops';
import { signingReport } from './experience';
import * as PS from './postseason';
import * as FCS from './fcs';
import * as TV from './media';
import * as VIS from './visits';
import { developmentInputs } from './program';
import {
  developmentAgeFactor,
  developmentPulls,
  pullFor,
  type DevelopmentReport,
} from './planning';

export type League = NonNullable<E.World['league']>;
export type QueuedAction = { school: string; action: E.Action };

/**
 * What a member may do for their own school. Calendar, outcome, alignment, rules and
 * commissioner tools belong to the league. A game played live on the member's device is queued
 * as its record (`footballLive`, `hoopsLive`), which the server plays again when the step runs;
 * a game two members played against each other online is queued the same way by both
 * (`footballVersus`, `hoopsVersus`), and the first copy counts.
 */
export const MEMBER_ACTIONS = new Set([
  'committeeBallot',
  'footballLive',
  'footballVersus',
  'footballScheduleSeries',
  'scheme',
  'setFootballDepth',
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
  'audience',
  'tvSlot',
  'requestConference',
  'acceptConference',
  'declineConference',
  'conferencePolicy',
  'joinConference',
  'project',
  'venueBuild',
  'loan',
  'repayLoan',
  'endowmentDraw',
  'hireCoach',
  'extendCoach',
  'supportStaff',
  'visit',
  'cancelVisit',
  'treeBuy',
  'treeRefund',
  'promiseRole',
  'retentionRaise',
  'resign',
  'declineStaff',
  'approveStaff',
  'startTradition',
  'retireTradition',
  'protectRivalry',
  'nameTrophy',
  'hoopsRotation',
  'hoopsStyle',
  'hoopsBoard',
  'hoopsOffer',
  'hoopsWithdraw',
  'hoopsRedshirt',
  'hoopsFocus',
  'hoopsDelegate',
  'hoopsEvents',
  'hoopsVisits',
  'hoopsRetain',
  'hoopsKeepCoach',
  'hoopsHire',
  'hoopsNil',
  'hoopsProject',
  'hoopsTreeBuy',
  'hoopsAssistant',
  'hoopsSchedule',
  'scheduleInvite',
  'scheduleInviteReply',
  'hoopsTicket',
  'hoopsReleaseAssistant',
  'hoopsSupport',
  'hoopsExtend',
  'hoopsReplaceCoach',
  'hoopsBallot',
  'hoopsLive',
  'hoopsVersus',
  'sportsVote',
  // the conference's own ballots, and the league committee once the school represents it
  'confPropose',
  'confVote',
  'confWithdraw',
  'commPropose',
  'commCommitteeLobby',
  'commCommitteeVote',
  'commCallVote',
  'commWithdrawProposal',
]);

/**
 * Commissioner leagues: every member runs one conference and every school is the CPU's. A
 * member's seat is 'conf:<conference id>'; a league is all schools or all conferences, never
 * mixed. God mode never reaches a league.
 */
export const CONF_SLOT = 'conf:';
export const slotConference = (slot: string) =>
  slot.startsWith(CONF_SLOT) ? slot.slice(CONF_SLOT.length) : undefined;
/** Without football a commissioner seat is a basketball conference: 'conf:h:<short>'. Its office
 * sits on a football stand-in conference, kept in league.hoopsOffices. */
export const HOOPS_SLOT = CONF_SLOT + 'h:';
export const slotHoops = (slot: string) =>
  slot.startsWith(HOOPS_SLOT) ? slot.slice(HOOPS_SLOT.length) : undefined;
/** The conference id a commissioner seat runs in this world (a stand-in for basketball seats). */
export function seatConference(w: E.World, slot: string) {
  const short = slotHoops(slot);
  if (short === undefined) return slotConference(slot);
  return Object.entries(w.league?.hoopsOffices ?? {}).find(([, v]) => v === short)?.[0];
}
/** The seat that runs conference id. */
export const officeSlot = DEPT.officeSeat;
export const COMMISSIONER_ACTIONS = new Set([
  'committeeBallot',
  'commInvite',
  'commApplication',
  'commWithdraw',
  'commRemove',
  'commRetain',
  'commSchedule',
  'footballScheduleSeries',
  'commVotes',
  'commRevenue',
  'commTitle',
  'commGrant',
  'commLoan',
  'commLobby',
  'commService',
  'commCounter',
  'commSign',
  'commNetwork',
  'commRights',
  'commBowls',
  'commPropose',
  'commCommitteeLobby',
  'commCommitteeVote',
  'commCallVote',
  'commWithdrawProposal',
  'commTreeBuy',
  'mediaRules',
  'conferencePolicy',
  'hoopsConference',
  'hoopsSchedule',
  'scheduleInvite',
  'scheduleInviteReply',
  'hoopsInvite',
  'hoopsRemove',
  'hoopsRights',
  'hoopsBallot',
  'sportsVote',
]);

/** Rejects a commissioner member's action that is not theirs to take. */
function guardCommissionerAction(w: E.World, slot: string, a: E.Action) {
  const id = seatConference(w, slot);
  if (!id || !w.league?.commissioners?.includes(id))
    throw Error('Only league members run a conference.');
  if (
    w.league.hoopsOffices &&
    !HOOPS_COMMISSIONER_ACTIONS.has(a.type) &&
    a.type !== 'sportsVote' &&
    !(schedulingAction(a) && a.sport === 'mbb')
  )
    throw Error('Your office runs basketball.');
  if (!COMMISSIONER_ACTIONS.has(a.type))
    throw Error('Member schools run their own programs. Commissioners shape the conference.');
  if (schedulingAction(a)) guardSchedulingActor(seated(w, id), a);
  if (a.type === 'hoopsSchedule') {
    const s = w.hoops?.mbb;
    if (a.sport !== 'mbb' || !s || !basketballScheduleSchool(seated(w, id), s, a.school))
      throw Error('Choose a member of your basketball conference.');
    if (!basketballSchedulingOpen(s))
      throw Error('Nonconference scheduling opens in the offseason.');
  }
  if (
    a.type === 'footballScheduleSeries' &&
    (typeof a.school !== 'string' || !E.footballSchedulingOpen(seated(w, id), a.school))
  )
    throw Error('Choose a school in your conference during the football offseason.');
  if (['mediaRules', 'conferencePolicy'].includes(a.type) && a.conference !== id)
    throw Error('You can only make decisions for your own conference.');
}
/** The world with the commissioner's chair turned to one member's conference. */
function seated(w: E.World, id: string): E.World {
  const c = w.conferences.find((c) => c.id === id)!;
  return {
    ...w,
    commissioner: {
      ...w.commissioner!,
      conference: id,
      ...(w.league?.hoopsOffices ? { hoops: w.league.hoopsOffices[id] } : {}),
    },
    user: c.teams.length ? COMM.focusSchool(w, c) : w.user,
    board: [],
  };
}

const own = (w: E.World, school: string) => E.conferenceOf(w, school)?.id;
const footballOn = (w: E.World) => CAL.hasSport(w, 'football');
/** The school a league world is seated at: the football school, or the basketball school in a
 * league that doesn't play football (its world keeps an FBS school as a stand-in user). */
export const seatOf = (w: E.World) => (footballOn(w) ? w.user : HO.hoopsUser(w));
/** Schools people take over drop the football offers and visits their CPU staffs made. */
function adoptSchools(w: E.World, names: string[]) {
  if (!names.length) return;
  for (const p of [...w.recruits, ...w.transfers])
    p.offers = p.offers.filter((o) => !names.includes(o.school));
  VIS.releaseVisits(w, names);
}
function seatAt(w: E.World, school: string): E.World {
  const hoops = w.hoops ? { hoops: { ...w.hoops, user: school } } : {};
  if (!footballOn(w)) return { ...w, ...hoops };
  return { ...w, user: school, board: w.league?.boards[school] ?? [], ...hoops };
}

const schedulingAction = (a: E.Action) =>
  a.type === 'scheduleInvite' || a.type === 'scheduleInviteReply';

function guardSchedulingActor(view: E.World, a: E.Action) {
  if (
    (a.sport !== 'football' && a.sport !== 'mbb') ||
    typeof a.school !== 'string' ||
    !canScheduleFor(view, a.sport, a.school)
  )
    throw Error('Choose a school you run during the scheduling window.');
  if (a.type === 'scheduleInviteReply') {
    const invitation = schedulingInvitations(view, a.sport, a.school).find(
      (item) => item.id === a.id,
    );
    if (!invitation || (a.decision === 'withdraw' ? invitation.from : invitation.to) !== a.school)
      throw Error('That scheduling invitation belongs to another school.');
  }
}

/** Rejects actions that would reach another member's school, conference or games. */
export function guardMemberAction(w: E.World, school: string, a: E.Action, member = true) {
  if (w.league?.commissioners) return guardCommissionerAction(w, school, a);
  if (!MEMBER_ACTIONS.has(a.type))
    throw Error('This choice belongs to the league, not a single school.');
  if (a.type === 'footballLive' || a.type === 'footballVersus') {
    const id = String(a.id),
      g =
        w.season.games.find((g) => g.id === id) ||
        (PS.isPostseasonId(id) ? PS.findGame(w, id) : undefined),
      bracketGame = id.startsWith('playoff:')
        ? E.bracket(w)
            .rounds.flat()
            .find((g) => 'playoff:' + g.id === id)
        : id.startsWith('fcs:') && !PS.isPostseasonId(id)
          ? FCS.bracket(w)
              .rounds.flat()
              .find((g) => FCS.gameId(g.id) === id)
          : undefined,
      teams = g ? [g.home, g.away] : bracketGame ? [bracketGame.a, bracketGame.b] : [],
      opponent = teams.find((n) => n !== school);
    if (!teams.includes(school)) throw Error('Choose one of your own games.');
    const members = !!opponent && !!w.league?.humans.includes(opponent);
    if (a.type === 'footballVersus' && !members)
      throw Error('Online games are between two league members.');
    if (a.type === 'footballLive' && members)
      throw Error('Games between two league members are played online against each other.');
  }
  if (member && !w.league?.humans.includes(school))
    throw Error('Only league members run a school.');
  if (schedulingAction(a)) {
    if (a.school !== school) throw Error('Choose your own school.');
    guardSchedulingActor(seatAt(w, school), a);
  }
  if (a.type === 'conferencePolicy') {
    if (a.conference !== undefined && a.conference !== own(w, school))
      throw Error('You can only make decisions for your own conference.');
  }
  if (a.type === 'footballScheduleSeries' && a.school !== undefined && a.school !== school)
    throw Error('Choose your own football school.');
  if (a.type === 'hoopsSchedule') {
    if (a.school !== undefined && a.school !== school)
      throw Error('Choose your own basketball school.');
    if (a.sport !== 'mbb' || !basketballSchedulingOpen(w.hoops?.mbb))
      throw Error('Nonconference scheduling opens in the basketball offseason.');
  }
  if (a.type === 'audience' && a.school !== undefined && a.school !== school)
    throw Error('You can only update your own audience profile.');
  if (a.type === 'tvSlot') {
    const g = w.season.games.find((g) => g.id === a.id);
    if (!g || g.home !== school) throw Error('Choose a home game of yours.');
  }
}

/** Starts a league world: competitive rules, no delegated staff, members' schools human. */
export function startLeague(world: E.World, id: string, humans: string[]): E.World {
  if (humans.some((h) => slotConference(h))) return startCommissionerLeague(world, id, humans);
  const fb = footballOn(world),
    sports = HO.hoopsSports(world);
  if (!humans.length || !humans.includes(seatOf(world)))
    throw Error('The league host must be a member.');
  for (const name of humans)
    if (fb ? !E.schoolFact(name) : !sports.every((sp) => HD.facts(sp).teams[name]))
      throw Error('Unknown school: ' + name);
  if (new Set(humans).size !== humans.length) throw Error('Each member needs a different school.');
  const w: E.World = JSON.parse(JSON.stringify(world));
  w.settings = { ...w.settings!, delegate: false };
  // CPU offers and visits made while the world was generated do not belong to people.
  if (fb)
    adoptSchools(
      w,
      humans.filter((h) => h !== w.user),
    );
  for (const sp of sports) {
    const s = w.hoops![sp]!;
    for (const p of [...s.recruits, ...s.transfers])
      p.offers = p.offers.filter((o) => o.school === seatOf(w) || !humans.includes(o.school));
  }
  w.league = {
    id,
    humans: [...humans],
    host: seatOf(w),
    boards: fb ? { [w.user]: [...w.board] } : {},
    reports: {},
  };
  HO.ensurePrograms(w);
  E.validateWorld(w);
  return w;
}

/**
 * Starts a commissioner league: the host's world already runs the host's conference; every other
 * member's conference gets an office too, with the same starting fund.
 */
export function startCommissionerLeague(world: E.World, id: string, slots: string[]): E.World {
  if (slots.some((s) => slotHoops(s) !== undefined)) return startHoopsOffices(world, id, slots);
  const confs = slots.map(slotConference);
  if (confs.some((c) => !c))
    throw Error('A league is all athletic directors or all commissioners.');
  if (!world.commissioner || confs[0] !== world.commissioner.conference)
    throw Error('The league host must be a member.');
  if (new Set(confs).size !== confs.length)
    throw Error('Each member needs a different conference.');
  const w: E.World = JSON.parse(JSON.stringify(world));
  w.settings = { ...w.settings!, delegate: false };
  for (const c of confs as string[]) {
    const conf = w.conferences.find((x) => x.id === c);
    if (!conf || conf.teams.length < 4)
      throw Error('Choose a conference with at least four schools.');
    // The world signed CPU deals for every conference but the host's; each member chooses its own.
    if (c !== confs[0]) TV.reopenOpeningDeal(w, conf);
    COMM.asConference(w, c, () => COMM.openOffice(w));
  }
  w.league = {
    id,
    humans: [],
    commissioners: confs as string[],
    host: slots[0],
    boards: {},
    reports: {},
  };
  E.validateWorld(w);
  return w;
}

/**
 * A commissioner league without football: each member runs a basketball conference. Every office
 * sits on its own football stand-in conference (the host keeps the world's), so the league's
 * offices, votes and seats work as they do with football.
 */
function startHoopsOffices(world: E.World, id: string, slots: string[]): E.World {
  const shorts = slots.map(slotHoops);
  if (shorts.some((c) => c === undefined))
    throw Error('A league is all athletic directors or all commissioners.');
  if (footballOn(world)) throw Error('With football on, choose a football conference.');
  if (!world.commissioner || shorts[0] !== world.commissioner.hoops)
    throw Error('The league host must be a member.');
  if (new Set(shorts).size !== shorts.length)
    throw Error('Each member needs a different conference.');
  const w: E.World = JSON.parse(JSON.stringify(world)),
    known = w.hoops?.mbb?.conferences ?? [],
    stands = [w.commissioner!.conference];
  const offices: Record<string, string> = {};
  shorts.forEach((short, i) => {
    if (!known.some((c) => c.short === short && c.teams.length >= 4))
      throw Error('Choose a basketball conference with at least four schools.');
    // every other member's office is its own, never a football conference's
    if (i) stands.push(officeOf(w, short!));
    offices[stands[i]] = short!;
  });
  w.settings = { ...w.settings!, delegate: false };
  w.league = {
    id,
    humans: [],
    commissioners: stands.slice(0, shorts.length),
    hoopsOffices: offices,
    host: slots[0],
    boards: {},
    reports: {},
  };
  E.validateWorld(w);
  return w;
}

/**
 * The shared world as one member sees it: their school, board and reports. A member who joined
 * mid-step sees their school now and takes it over from the CPU at the next step. A commissioner
 * member sees the league office of their conference.
 */
export function memberView(w: E.World, school: string): E.World {
  const L = w.league!,
    conf = seatConference(w, school);
  if (slotConference(school))
    return conf && w.conferences.some((c) => c.id === conf) ? seated(w, conf) : w;
  if (!footballOn(w)) return seatAt(w, school);
  return {
    ...seatAt(w, school),
    user: school,
    board: L.boards[school] ?? [],
    signingDay: L.reports[school]?.signingDay,
    developmentReport: L.reports[school]?.developmentReport,
    history: w.history.map((h) => personalHistory(w, h, school)),
  };
}

function personalHistory(w: E.World, h: E.World['history'][number], school: string) {
  // Overall record, postseason included; the standings rows hold regular-season records.
  const line = w.heritage?.seasons[school]?.find((l) => l[0] === h.year),
    row = h.records?.find((r) => r.team === school),
    rank = h.classSummary?.findIndex((c) => c.school === school) ?? -1;
  return {
    ...h,
    record: line ? `${line[1]}–${line[2]}` : row ? `${row.wins}–${row.losses}` : h.record,
    classRank: rank >= 0 ? rank + 1 : h.classRank,
  };
}

/** Replay the viewer's queue and shared scheduling negotiations in server order. A counterparty
 * acts from its authenticated seat, even when the viewer runs a different school or conference. */
export function previewMemberQueue(
  world: E.World,
  school: string,
  queued: QueuedAction[],
  members: string[],
) {
  let w = world;
  if (w.league?.commissioners) {
    w = seatNewOffices(w, members);
    w = {
      ...w,
      league: {
        ...w.league!,
        commissioners: members
          .map((slot) => seatConference(w, slot))
          .filter((id): id is string => !!id),
      },
    };
  } else {
    w = { ...w, league: { ...w.league!, humans: members } };
  }
  let view = memberView(w, school),
    failed = 0;
  const active = new Set(members);
  for (const q of liveGamesFirst(queued)) {
    if (!active.has(q.school)) continue;
    try {
      if (q.school === school) view = viewAct(view, q.action);
      else if (schedulingAction(q.action)) view = applyMemberAction(view, q.school, q.action);
    } catch {
      failed++;
    }
  }
  return { world: view, failed };
}

/** Applies a member's action to their own view (local preview before it is queued). */
export function viewAct(view: E.World, a: E.Action): E.World {
  if (PACE_ACTIONS.has(a.type))
    return paceAction(
      view,
      view.league?.commissioners ? officeSlot(view, view.commissioner!.conference) : seatOf(view),
      a,
    );
  if (view.league?.commissioners) {
    guardCommissionerAction(view, officeSlot(view, view.commissioner!.conference), a);
    return E.act(view, a);
  }
  guardMemberAction(view, seatOf(view), a, false);
  const next = E.act(view, a);
  if (!footballOn(view)) return next;
  next.league = { ...next.league!, boards: { ...next.league!.boards, [next.user]: next.board } };
  return next;
}

/** Applies a queued member action to the shared world, leaving the host school in place. */
/** A member's own decisions make news about their school only, so it is marked as theirs. */
function markNews(before: E.World, next: E.World, school: string) {
  const known = new Set(before.news.map((n) => n.id));
  if (next.news.some((n) => !known.has(n.id) && !n.school))
    next.news = next.news.map((n) => (known.has(n.id) || n.school ? n : { ...n, school }));
}

/** Actions about the league's pace rather than a school or a conference. */
export const PACE_ACTIONS = new Set(['submitThrough', 'leagueStopAt']);
function paceAction(w: E.World, school: string, a: E.Action): E.World {
  const L = { ...w.league! };
  if (a.type === 'submitThrough') {
    const rest = (L.through ?? []).filter((s) => s !== school);
    L.through = a.on === false ? rest : [...rest, school];
    if (!L.through.length) delete L.through;
  } else {
    if (school !== L.host) throw Error('Only the league’s host sets a stop date.');
    const at = a.at === null || a.at === undefined ? null : Math.round(Number(a.at));
    if (at === null) delete L.stopAt;
    else if (!Number.isFinite(at) || !w.calendar || at <= CAL.today(w) || at > CAL.today(w) + 104)
      throw Error('Choose a stop date in the next two years.');
    else L.stopAt = at;
  }
  return { ...w, league: L };
}
export function applyMemberAction(w: E.World, school: string, a: E.Action): E.World {
  if (PACE_ACTIONS.has(a.type)) return paceAction(w, school, a);
  if (w.league?.commissioners) {
    guardCommissionerAction(w, school, a);
    const next = E.act(seated(w, seatConference(w, school)!), a);
    return { ...next, commissioner: w.commissioner, user: w.user, board: w.board };
  }
  guardMemberAction(w, school, a);
  const next = E.act(seatAt(w, school), a);
  markNews(w, next, school);
  if (next.hoops && w.hoops) next.hoops = { ...next.hoops, user: w.hoops.user };
  if (!footballOn(w)) return next;
  next.league = { ...next.league!, boards: { ...next.league!.boards, [school]: next.board } };
  next.user = w.user;
  next.board = next.league.boards[w.user] ?? [];
  next.signingDay = w.signingDay;
  next.developmentReport = w.developmentReport;
  return next;
}

/**
 * Members with nothing to decide in the next step, who start it ready: in the playoff, every
 * member school that is out of both brackets. Returns seats (school ids).
 */
/** Whether a commissioner's office has nothing to decide this step: no urgent agenda item. */
export function officeQuiet(w: E.World, id: string) {
  // The membership window being open is not by itself a decision; applications, threats and
  // expiring agreements are urgent items, and the window's last week is a stop for everyone.
  return !!w.conferences.find((c) => c.id === id)?.office && !STOP.officeNeeded(w, id);
}
/** One line for a step an office skipped: the step and how its members did. */
function quietLine(before: E.World, next: E.World, id: string) {
  const c = next.conferences.find((x) => x.id === id),
    members = new Set(c?.teams || []);
  let won = 0,
    lost = 0;
  for (const g of next.season.games)
    if (
      g.winner &&
      !before.season.games.find((x) => x.id === g.id)?.winner &&
      (members.has(g.home) || members.has(g.away))
    ) {
      if (members.has(g.home) && members.has(g.away)) {
        won++;
        lost++;
      } else if (members.has(g.winner)) won++;
      else lost++;
    }
  return stepLabel(before) + (won + lost ? ': members went ' + won + '–' + lost : '');
}
/**
 * Keeps the recap of quiet steps until the office has seen it at its next decision. A step where
 * the commissioner made a choice of their own (a ballot, a grant) is theirs, not a quiet one.
 */
function recordQuiet(before: E.World, next: E.World, id: string, acted: boolean) {
  const o = next.conferences.find((x) => x.id === id)?.office;
  if (!o) return;
  if (o.away?.shown) delete o.away;
  if (officeQuiet(before, id) && !acted)
    o.away = { steps: [...(o.away?.steps || []), quietLine(before, next, id)].slice(-30) };
  if (o.away && !officeQuiet(next, id)) o.away.shown = true;
}

/** The most dates one turn passes on its own. */
const QUIET_LIMIT = 26;
/**
 * Plays on through dates where nobody has a reason to stop (see stops.ts), then settles the
 * pace settings: a stop date once passed is cleared, and members who submitted through to their
 * next decision are back to deciding when one arrives.
 */
function passQuiet(w: E.World, each?: (before: E.World, after: E.World) => void): E.World {
  let next = w;
  for (let i = 0; i < QUIET_LIMIT && next.calendar && !STOP.leagueStops(next); i++) {
    const before = next;
    next = E.act(next, { type: 'advance' });
    each?.(before, next);
  }
  const L = { ...next.league! };
  if (L.stopAt !== undefined && next.calendar && L.stopAt < CAL.today(next)) delete L.stopAt;
  if (L.through && STOP.decisionDue(next)) delete L.through;
  return { ...next, league: L };
}

export function restingSeats(w: E.World): string[] {
  // The host's stop date holds for everyone, whatever else is quiet.
  if (w.league?.stopAt !== undefined && w.calendar && w.league.stopAt <= CAL.today(w)) return [];
  // Commissioners with nothing to decide start the next step ready, so quiet weeks pass on
  // their own and the league stops at the next real decision. Conference tournament week and
  // the NCAA weeks a member school is still alive in are a stop for that office.
  if (w.league?.commissioners) {
    if (STOP.reviewCloses(w)) return [];
    return w.league.commissioners
      .filter((id) => officeQuiet(w, id) && !STOP.hoopsPostseason(w, CAL.today(w), id))
      .map((id) => officeSlot(w, id));
  }
  // A deadline in any sport is every member's to decide, out of the football playoff or not.
  if (STOP.decisionDue(w)) return [];
  // Members who submitted through to their next decision stay submitted until one arrives.
  const through = w.league?.through ?? [];
  if (w.phase !== 'playoff' || !footballOn(w) || E.bracket(w).champion) return through;
  const alive = new Set<string>();
  for (const [field, b] of [
    [w.field, E.bracket(w)],
    [FCS.fcsSeason(w)?.field ?? [], FCS.bracket(w)],
  ] as const) {
    const out = new Set(
      b.rounds
        .flat()
        .filter((g) => g.winner && g.a && g.b)
        .map((g) => (g.winner === g.a ? g.b : g.a)),
    );
    for (const t of field) if (!out.has(t) && !b.champion) alive.add(t);
  }
  return [
    ...new Set([
      ...(w.league?.humans ?? []).filter((h) => !alive.has(h)).map(E.originOf),
      ...through,
    ]),
  ];
}

function footballLabel(w: E.World) {
  if (w.phase === 'regular') return 'Week ' + w.week;
  if (w.phase === 'playoff') {
    const b = E.bracket(w);
    if (b.champion) return 'Playoff complete';
    const round = b.rounds.findIndex((r) => r.some((g) => g.a && g.b && !g.bye && !g.winner));
    return 'Playoff round ' + (round + 1);
  }
  return E.phaseLabel[w.phase];
}
/**
 * Deadline names for a date, each with its sport when the dynasty plays more than one, so
 * football's early signing day and basketball's a week later don't read as the same stop.
 */
export function deadlineNames(w: E.World, list: CAL.CalendarEntry[]) {
  const sports = CAL.sportsOf(w),
    byTitle = new Map<string, Set<string>>();
  for (const e of list)
    (byTitle.get(e.title) ?? byTitle.set(e.title, new Set()).get(e.title)!).add(e.sport);
  return [...byTitle].map(([title, set]) => {
    if (sports.length < 2) return title;
    const hoops = set.has('mbb') ? 'basketball' : '',
      parts = [...(set.has('football') ? ['football'] : []), ...(hoops ? [hoops] : [])],
      who = parts.join(' and ').replace(/^./, (c) => c.toUpperCase());
    // keep a name that starts with an acronym ("National Tournament") as it is
    const rest = /^[A-Z][a-z]/.test(title) ? title.charAt(0).toLowerCase() + title.slice(1) : title;
    return who ? who + ' ' + rest : title;
  });
}
/**
 * The turn's name. On the calendar every sport shares the date, so it names the date and what
 * happens on it: the deadlines waiting, or football's week when it plays.
 */
export function stepLabel(w: E.World) {
  if (!w.calendar) return w.year + ' · ' + footballLabel(w);
  const now = CAL.today(w),
    { year, week } = CAL.fromAbs(now),
    due = deadlineNames(
      w,
      CAL.entries(w, year).filter((e) => e.at === now && e.kind === 'deadline'),
    ),
    football = footballOn(w) && CAL.footballDue(w) <= now ? footballLabel(w) : '';
  return (
    CAL.weekLabel(year, week) +
    (due.length ? ' · ' + due.join(', ') : football ? ' · ' + football : '')
  );
}

export type TurnKind = 'games' | 'decisions' | 'quick';
/**
 * Which of the league's timers a turn runs on: recruiting deadlines and the season review (the
 * year's big calls) get the longest, game weeks the usual one, and offseason stages with little
 * to decide the shortest.
 */
export function turnKind(w: E.World): TurnKind {
  if (CAL.deadlinesToday(w).length || ['early', 'transfers', 'final', 'review'].includes(w.phase))
    return 'decisions';
  if (['regular', 'championship', 'playoff'].includes(w.phase)) return 'games';
  return 'quick';
}

/**
 * Staff decisions for a member who let the timer run out without readying up, like autodraft:
 * affordable offers before each signing deadline and walk-ons to fill an empty depth chart.
 */
export function autopilotActions(w: E.World): E.Action[] {
  if (w.calendar) {
    const due = CAL.deadlinesToday(w),
      out: E.Action[] = due
        .filter((s) => s !== 'football')
        .map((sport) => ({ type: 'hoopsDelegate', sport }));
    if (due.includes('football')) out.push({ type: 'delegate' });
    if (
      CAL.hasSport(w, 'football') &&
      (w.phase === 'review' || (w.phase === 'regular' && w.week === 1))
    )
      out.push({ type: 'fillDepth' });
    return out;
  }
  if (['early', 'final', 'transfers'].includes(w.phase)) return [{ type: 'delegate' }];
  if (w.phase === 'review' || (w.phase === 'regular' && w.week === 1))
    return [{ type: 'fillDepth' }];
  return [];
}

/**
 * Runs one league step: everyone's queued actions in server order, staff decisions for idle
 * members, then a single advance. Actions that no longer apply (a recruit already signed, money
 * spent) are skipped and reported in the news so the member knows.
 */
/**
 * Online games between two members come first, played from the world both devices started them
 * from; both members send the same game, so only the first copy counts.
 */
const VERSUS = new Set(['footballVersus', 'hoopsVersus']);
export function liveGamesFirst<T extends { action: E.Action }>(queued: T[]): T[] {
  const seen = new Set<string>(),
    key = (a: E.Action) => (a.type === 'footballVersus' ? 'f:' + a.id : `h:${a.sport}:${a.key}`),
    live = queued.filter((q) => {
      if (!VERSUS.has(q.action.type)) return false;
      const k = key(q.action);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  return [...live, ...queued.filter((q) => !VERSUS.has(q.action.type))];
}
export function leagueStep(
  original: E.World,
  queued: QueuedAction[],
  humans: string[],
  idle: string[] = [],
): { world: E.World; skipped: { school: string; type: string; reason: string }[] } {
  if (original.league?.commissioners) return commissionerStep(original, queued, humans);
  let w: E.World = { ...original, league: { ...original.league!, humans: [...humans] } };
  if (!humans.includes(seatOf(w)) && humans.length) w = seatAt(w, humans[0]);
  // A member who joins a running league takes over a CPU school: its offers and visits go.
  const joined = humans.filter((h) => !original.league!.humans.includes(h));
  if (joined.length && footballOn(w)) {
    w = {
      ...w,
      recruits: w.recruits.map((p) => ({ ...p })),
      transfers: w.transfers.map((p) => ({ ...p })),
    };
    adoptSchools(w, joined);
  }
  const skipped: { school: string; type: string; reason: string }[] = [];
  for (const q of liveGamesFirst(queued)) {
    if (!humans.includes(q.school)) continue;
    try {
      w = applyMemberAction(w, q.school, q.action);
    } catch (e) {
      skipped.push({ school: q.school, type: q.action.type, reason: (e as Error).message });
    }
  }
  for (const school of idle.filter((n) => humans.includes(n)))
    for (const action of autopilotActions(w))
      try {
        w = applyMemberAction(w, school, action);
      } catch {
        // Staff could not find anything affordable; the member's own choices stand.
      }
  w = DEPT.settleVote(w, humans);
  w.settings = { ...w.settings!, delegate: false };
  const before = w,
    // On the calendar the playoff moves week by week like the rest of the year.
    action =
      w.phase === 'playoff' && !E.bracket(w).champion && !w.calendar
        ? { type: 'simulateRound' }
        : { type: 'advance' };
  let next = E.act(w, action);
  // Dates with nothing for anyone pass inside this turn: the league stops at the next reason.
  next = passQuiet(next);
  const L = next.league!;
  L.reports = { ...L.reports };
  if (next.year !== before.year) {
    L.boards = {};
    L.reports = {};
  }
  if (['early', 'final', 'transfers'].includes(before.phase))
    for (const school of humans)
      L.reports[school] = {
        ...L.reports[school],
        signingDay: signingReport(
          { ...before, user: school, board: before.league!.boards[school] ?? [] },
          { ...next, user: school, board: L.boards[school] ?? [] },
        ),
      };
  if (before.phase === 'development')
    for (const school of humans)
      L.reports[school] = {
        ...L.reports[school],
        developmentReport:
          school === next.user ? next.developmentReport : developmentReport(before, next, school),
      };
  E.closeMarkets(next);
  for (const s of skipped)
    next.news.unshift({
      id: E.newsId(next, 'skipped'),
      year: next.year,
      title: s.school + ': a queued ' + s.type + ' did not apply',
      detail: s.reason,
      school: s.school,
    });
  next.news = next.news.slice(0, 150);
  next.board = L.boards[next.user] ?? [];
  E.validateWorld(next);
  return { world: next, skipped };
}

/**
 * One step of a commissioner league: each member's queued conference decisions, then a single
 * advance. Conferences whose member left go back to the CPU; idle members simply pass.
 */
function commissionerStep(
  original: E.World,
  queued: QueuedAction[],
  slots: string[],
): { world: E.World; skipped: { school: string; type: string; reason: string }[] } {
  original = seatNewOffices(original, slots);
  const confs = slots.map((s) => seatConference(original, s)).filter((c): c is string => !!c);
  let w: E.World = { ...original, league: { ...original.league!, commissioners: confs } };
  // The shared chair sits with a member's conference so the league's own screens make sense.
  if (confs.length && !confs.includes(w.commissioner!.conference))
    w = { ...w, commissioner: { ...seated(w, confs[0]).commissioner! } };
  const skipped: { school: string; type: string; reason: string }[] = [],
    acted = new Set<string>();
  for (const q of queued) {
    if (!slots.includes(q.school)) continue;
    acted.add(seatConference(w, q.school)!);
    try {
      w = applyMemberAction(w, q.school, q.action);
    } catch (e) {
      skipped.push({ school: q.school, type: q.action.type, reason: (e as Error).message });
    }
  }
  w = DEPT.settleVote(w, slots);
  w.settings = { ...w.settings!, delegate: false };
  // Every office has had this stop for what's urgent now, so those items don't stop it again.
  w = {
    ...w,
    conferences: w.conferences.map((c) => (c.office ? { ...c, office: { ...c.office } } : c)),
  };
  STOP.markSeen(w);
  let next = E.act(
    w,
    w.phase === 'playoff' && !E.bracket(w).champion && !w.calendar
      ? { type: 'simulateRound' }
      : { type: 'advance' },
  );
  for (const id of confs) recordQuiet(w, next, id, acted.has(id));
  next = passQuiet(next, (before, after) => {
    for (const id of confs) recordQuiet(before, after, id, false);
  });
  for (const s of skipped)
    next.news.unshift({
      id: E.newsId(next, 'skipped'),
      year: next.year,
      title: slotName(next, s.school) + ': a queued ' + s.type + ' did not apply',
      detail: s.reason,
    });
  next.news = next.news.slice(0, 150);
  E.validateWorld(next);
  return { world: next, skipped };
}

/**
 * A basketball office of its own for a league member: an office record with no football
 * schools, so a member's office never takes over a football conference (its members, its TV
 * deal or its money). It opens with the same starting fund as the host's office.
 */
function officeOf(w: E.World, short: string) {
  const known = w.hoops?.mbb?.conferences ?? [],
    host = w.conferences.find((c) => c.id === w.commissioner?.conference);
  let n = w.conferences.length;
  while (w.conferences.some((c) => c.id === 'c' + n)) n++;
  const id = 'c' + n;
  w.conferences.push({
    id,
    name: known.find((c) => c.short === short)?.name ?? short,
    tier: 'non-power',
    teams: [],
  });
  COMM.asConference(w, id, () => COMM.openOffice(w));
  const c = w.conferences.find((c) => c.id === id)!,
    fund = Math.round((host?.tv?.annual ?? 0) * 0.05);
  if (fund) OFFICE.book(w, c, 'Starting fund', fund);
  return id;
}
/** A basketball office whose member joined mid-league gets an office of its own. */
function seatNewOffices(w: E.World, slots: string[]): E.World {
  const fresh = slots.filter((s) => slotHoops(s) !== undefined && !seatConference(w, s));
  if (!fresh.length || !w.league?.hoopsOffices) return w;
  const next: E.World = JSON.parse(JSON.stringify(w)),
    offices = next.league!.hoopsOffices!,
    known = next.hoops?.mbb?.conferences ?? [];
  for (const slot of fresh) {
    const short = slotHoops(slot)!;
    if (!known.some((c) => c.short === short))
      throw Error('That basketball conference isn’t in this league’s world.');
    const id = officeOf(next, short);
    offices[id] = short;
  }
  return next;
}

/** A league's starting conferences, with FCS: the standard map or the league universe's own. */
export function leagueMap(alignment?: LeagueAlignment): E.Conference[] {
  return (
    (alignment && alignment !== 'standard'
      ? E.mapAlignment(alignment.conferences, true)
      : undefined) || E.alignments(true)
  );
}
/** A seat's display name: the school, or the conference a commissioner member runs. */
export function slotName(w: E.World | undefined, slot: string, alignment?: LeagueAlignment) {
  const short = slotHoops(slot);
  if (short !== undefined)
    return (
      HD.facts('mbb').conferences.find(
        (c) => c.short === short || E.conferenceOrigin(c.short) === short,
      )?.name ?? short
    );
  const id = slotConference(slot);
  if (!id) return E.activeName(slot);
  return (
    w?.conferences.find((c) => c.id === id)?.name ??
    leagueMap(alignment).find((c) => c.id === id)?.name ??
    'A conference'
  );
}

/** Rebuilds a member's development report from the before/after rosters. */
function developmentReport(before: E.World, after: E.World, school: string): DevelopmentReport {
  const s = E.schoolOf(after, school),
    grown = new Map(after.players.map((p) => [p.id, p])),
    pulls = developmentPulls(before);
  return {
    year: before.year,
    school,
    coach: s.coach.name,
    development: s.attributes.development,
    facilities: s.attributes.facilities,
    rows: before.players
      .filter((p) => p.school === school && grown.has(p.id))
      .map((p) => {
        const next = grown.get(p.id)!,
          pull = pullFor(before, pulls, p),
          base = developmentInputs(before, p).base,
          ageFactor = developmentAgeFactor(p.year),
          growth = next.ability - p.ability;
        return {
          id: p.id,
          name: p.name,
          position: p.position,
          before: p.ability,
          after: next.ability,
          potential: p.potential,
          base,
          variation: Math.max(0, Math.min(3, growth / (ageFactor * pull) - base)),
          ageFactor,
          pull,
          ceilingLimited: next.ability >= p.potential,
        };
      }),
  };
}
