// Basketball decisions a player makes: rotation and style, recruiting board and offers,
// redshirts, delegation, and (as commissioner) the conference's basketball rules.
import type { World, Action, Conference } from '../engine';
import * as E from '../engine';
import * as CAL from '../calendar';
import type { HConference, HProjectKind, HSport, HSportState, TourneyFormat } from './types';
import { keyRatings } from './players';
import * as RC from './recruiting';
import * as SE from './season';
import * as PRO from './program';
import * as TREE from './tree';
import * as SCH from './schedule';
import * as STF from './staff';
import * as FOL from './follow';
import * as COM from './committee';
import * as RK from './rankings';
import * as REL from '../relations';
import * as TR from '../treasury';
import { hoopsSports, hoopsUser, isHoopsHuman, onFootballBudget, sportState } from './index';

export const HOOPS_ACTIONS = new Set([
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
  'hoopsAssistant',
  'hoopsSchedule',
  'hoopsTicket',
  'hoopsReleaseAssistant',
  'hoopsSupport',
  'hoopsExtend',
  'hoopsReplaceCoach',
  'hoopsBallot',
]);
export const HOOPS_COMMISSIONER_ACTIONS = new Set([
  'hoopsSchedule',
  'hoopsConference',
  'hoopsInvite',
  'hoopsRemove',
  'hoopsRights',
  'hoopsBallot',
]);
export const MAX_OFFERS = 24;
export const BOARD_LIMIT = 40;
export const MAX_PROMISES = 3;

function sportOf(w: World, a: Action): [HSport, HSportState] {
  const sport = a.sport === 'mbb' ? 'mbb' : null,
    s = sport && sportState(w, sport);
  if (!sport || !s) throw Error('This dynasty doesn’t play that sport.');
  return [sport, s];
}
/** The school acting: the dynasty's basketball school (league views seat each member there). */
export const actor = (w: World) => hoopsUser(w);

export function linkedConference(w: World, s: HSportState) {
  if (!w.commissioner) return undefined;
  if (w.commissioner.hoops) return s.conferences.find((c) => c.short === w.commissioner!.hoops);
  const fb = w.conferences.find((c) => c.id === w.commissioner!.conference);
  if (!fb) return undefined;
  return s.conferences.find((c) => c.short === fb.name || c.name === fb.name || c.id === fb.id);
}

/** The school whose basketball schedule this seat can edit. */
export function basketballScheduleSchool(w: World, s: HSportState, target?: unknown) {
  if (w.commissioner)
    return typeof target === 'string' && linkedConference(w, s)?.teams.includes(target)
      ? target
      : undefined;
  const school = actor(w);
  return (target === undefined || target === school) && s.programs[school] ? school : undefined;
}

export function hoopsAct(w: World, a: Action) {
  if (a.type === 'hoopsNil') return nilSplit(w, a);
  if (a.type === 'hoopsProject') return project(w, a);
  if (a.type === 'hoopsTreeBuy') return treeBuy(w, a);
  const [, s] = sportOf(w, a);
  if (a.type === 'hoopsConference') return conferenceRules(w, s, a);
  if (a.type === 'hoopsInvite') return invite(w, s, a);
  if (a.type === 'hoopsRemove') return remove(w, s, a);
  if (a.type === 'hoopsRights') return rights(w, s, a);
  if (a.type === 'hoopsBallot') return fileBallot(w, s, a);
  if (a.type === 'hoopsSchedule') {
    const school = basketballScheduleSchool(w, s, a.school);
    if (!school)
      throw Error(
        w.commissioner
          ? 'Choose a member of your basketball conference.'
          : 'Choose your own basketball school.',
      );
    return requestSchedule(w, s, school, a);
  }
  if (w.commissioner)
    throw Error('Member schools run their own programs. Commissioners shape the conference.');
  const school = actor(w),
    roster = s.players.filter((p) => p.school === school),
    prog = s.programs[school];
  if (!prog) throw Error('Your school doesn’t play this sport.');
  switch (a.type) {
    case 'hoopsRotation': {
      const order = a.order;
      const limit = a.minutes === undefined ? RC.ROSTER_LIMIT : roster.length;
      if (!Array.isArray(order) || order.length > limit || new Set(order).size !== order.length)
        throw Error('Choose distinct players on your roster.');
      const ids = new Set(roster.map((p) => p.id));
      if (order.some((id) => typeof id !== 'string' || !ids.has(id)))
        throw Error('Choose players on your roster.');
      const minutes = a.minutes;
      let targets: Record<string, number> | undefined;
      if (minutes !== undefined) {
        const eligible = new Set(roster.filter((p) => !p.red).map((p) => p.id));
        if (order.length < 5 || order.some((id) => !eligible.has(id)))
          throw Error('Choose five eligible starters.');
        if (!minutes || typeof minutes !== 'object' || Array.isArray(minutes))
          throw Error('Assign whole minutes between 0 and 40.');
        const entries: [string, number][] = [];
        let total = 0;
        for (const [id, min] of Object.entries(minutes)) {
          if (
            !eligible.has(id) ||
            typeof min !== 'number' ||
            !Number.isInteger(min) ||
            min < 0 ||
            min > 40
          )
            throw Error('Assign eligible players whole minutes between 0 and 40.');
          entries.push([id, min]);
          total += min;
        }
        if (total !== 200) throw Error('Assign all 200 team minutes.');
        const plan = Object.fromEntries(entries);
        if (order.slice(0, 5).some((id) => !Object.hasOwn(plan, id) || !plan[id]))
          throw Error('Assign at least one minute to each starter.');
        targets = plan;
      }
      if (targets) prog.minuteTargets = targets;
      else delete prog.minuteTargets;
      if (order.length) prog.rotation = order as string[];
      else delete prog.rotation;
      break;
    }
    case 'hoopsStyle': {
      const pace = Number(a.pace),
        three = Number(a.three),
        defense = a.defense;
      if (!Number.isFinite(pace) || pace < 62 || pace > 78)
        throw Error('Choose a pace between 62 and 78.');
      if (!Number.isFinite(three) || three < 0.8 || three > 1.25)
        throw Error('Choose a three-point rate.');
      if (defense !== 'man' && defense !== 'zone' && defense !== 'press')
        throw Error('Choose a defense.');
      prog.style = {
        pace: Math.round(pace * 10) / 10,
        three: Math.round(three * 100) / 100,
        defense,
      };
      break;
    }
    case 'hoopsBoard': {
      const id = String(a.id),
        board = (s.boards[school] ??= []);
      if (!find(s, id)) throw Error('That prospect isn’t available.');
      if (a.on === false) s.boards[school] = board.filter((x) => x !== id);
      else if (!board.includes(id)) {
        if (board.length >= BOARD_LIMIT) throw Error(`Your board holds ${BOARD_LIMIT} prospects.`);
        board.push(id);
      }
      break;
    }
    case 'hoopsOffer': {
      const p = find(s, String(a.id));
      if (!p || p.status !== 'open') throw Error('That prospect isn’t available.');
      if (p.from === school) throw Error('That player entered the portal from your program.');
      const amount = Math.round(Number(a.amount) / 1000) * 1000;
      if (!Number.isFinite(amount) || amount < 0) throw Error('Choose an NIL amount.');
      const room = prog.nil - RC.payroll(s, school, roster),
        open = [...s.recruits, ...s.transfers].filter(
          (x) => x.status === 'open' && x.offers.some((o) => o.school === school),
        );
      if (amount > room) throw Error('That’s more NIL than your collective has left this season.');
      // the program's other open offers already hold their NIL and roster spots
      const others = open.filter((x) => x.id !== p.id),
        left = RC.offerRoom(s, school, roster, p.id);
      if (amount > left)
        throw Error(
          `Your open offers already hold all but ${E.exactMoney(Math.max(0, left))} of your NIL.`,
        );
      if (others.length >= RC.openSpots(s, school, roster))
        throw Error('Your open offers already hold every open roster spot.');
      const existing = p.offers.find((o) => o.school === school);
      if (!existing && open.length >= MAX_OFFERS)
        throw Error(`You can have ${MAX_OFFERS} open offers.`);
      const promise = !!a.promise && !p.player;
      if (
        promise &&
        !existing?.promise &&
        s.recruits.filter(
          (x) => x.status === 'open' && x.offers.some((o) => o.school === school && o.promise),
        ).length >= MAX_PROMISES
      )
        throw Error(`You can promise a starting role to ${MAX_PROMISES} recruits at a time.`);
      const offer = existing ?? { school, amount, years: p.player ? 1 : 4 };
      offer.amount = amount;
      if (promise) offer.promise = true;
      else delete offer.promise;
      if (!existing) p.offers.push(offer);
      const board = (s.boards[school] ??= []);
      if (!board.includes(p.id) && board.length < BOARD_LIMIT) board.push(p.id);
      break;
    }
    case 'hoopsWithdraw': {
      const p = find(s, String(a.id));
      if (!p || p.status !== 'open') throw Error('That prospect has already decided.');
      p.offers = p.offers.filter((o) => o.school !== school);
      break;
    }
    case 'hoopsFocus': {
      const p = roster.find((x) => x.id === a.id);
      if (!p) throw Error('Choose a player on your roster.');
      if (a.focus === null || a.focus === undefined) delete p.focus;
      else if (keyRatings(p.pos).includes(a.focus as number)) p.focus = a.focus as number;
      else throw Error('Choose a training focus.');
      break;
    }
    case 'hoopsRedshirt': {
      const p = roster.find((x) => x.id === a.id);
      if (!p) throw Error('Choose a player on your roster.');
      if (a.on === false) delete p.red;
      else {
        if (p.rs) throw Error('That player has already used a redshirt year.');
        if (p.st[0] > 0)
          throw Error('Players who have appeared in a game can’t redshirt this season.');
        if (s.offseason || SE.currentEvent(s).key === 'conftourney')
          throw Error('Redshirts are set during the season.');
        p.red = true;
      }
      break;
    }
    case 'hoopsEvents': {
      if (!['summer', 'evaluation'].includes(SE.currentEvent(s).key))
        throw Error('Summer events are chosen before the July evaluation period.');
      PRO.chooseRegions(s, school, a.regions);
      break;
    }
    case 'hoopsVisits': {
      if (!PRO.visitWindow(s))
        throw Error('Official visits happen at the preseason showcase and in the winter window.');
      PRO.inviteVisits(s, school, a.ids, w.hoops);
      break;
    }
    case 'hoopsRetain':
      PRO.retain(s, school, a.id, a.amount, a.promise);
      break;
    case 'hoopsKeepCoach':
      PRO.keepCoach(s, school);
      break;
    case 'hoopsTicket':
      PRO.setTicket(s, school, a.price);
      break;
    case 'hoopsAssistant':
      STF.hireAssistant(s, school, a.role, a.index);
      break;
    case 'hoopsReleaseAssistant':
      STF.releaseAssistant(s, school, a.role);
      break;
    case 'hoopsSupport':
      STF.setSupport(s, school, a.department, a.level);
      break;
    case 'hoopsExtend':
      STF.extendCoach(s, school, a.years);
      break;
    case 'hoopsReplaceCoach':
      STF.replaceCoach(s, school);
      break;
    case 'hoopsHire':
      PRO.hire(s, school, Number(a.index));
      break;
    case 'hoopsDelegate': {
      // the staff handle whatever is due now, then shop for prospects
      const key = SE.currentEvent(s).key;
      if (key === 'evaluation' && !s.events?.[school]?.length)
        PRO.chooseRegions(s, school, [PRO.homeRegion(school)]);
      if ((key === 'showcase' || key === 'winter') && !s.visits?.[school]?.length)
        PRO.inviteVisits(s, school, PRO.autoVisits(s, school), w.hoops);
      if (key === 'retention') PRO.autoRetain(s, school);
      if (key === 'hire') PRO.autoHire(s, school);
      const rosters = RC.rosterOf(s),
        views = SE.teamViews(s, rosters, w.hoops);
      for (const pool of [s.recruits, s.transfers])
        RC.cpuOffers(
          s,
          pool,
          w.seed,
          'delegate:' + school + ':' + w.revision,
          views,
          rosters,
          (t) => t === school,
          true,
        );
      break;
    }
    default:
      throw Error('Unknown basketball action.');
  }
}
/** One NIL collective across sports. With football on, money moves between football's player
 * budget and each basketball team's; without football, the department's cash can add to it. */
function nilSplit(w: World, a: Action) {
  if (w.commissioner) throw Error('Member schools run their own programs.');
  const school = actor(w),
    h = w.hoops!,
    amounts = (a.amounts || {}) as Record<string, unknown>,
    sports = hoopsSports(w),
    football = onFootballBudget(w, school);
  const next: Record<string, number> = {};
  for (const sp of sports) {
    const prog = h[sp]!.programs[school];
    if (!prog) continue;
    const n = amounts[sp] === undefined ? prog.nil : Math.round(Number(amounts[sp]) / 1000) * 1000;
    if (!Number.isFinite(n) || n < 0) throw Error('Choose an NIL budget.');
    const s = h[sp]!,
      committed =
        RC.payroll(
          s,
          school,
          s.players.filter((p) => p.school === school),
        ) + PRO.pledged(s, school);
    if (n < committed) throw Error('Existing player commitments must remain funded.');
    next[sp] = n;
  }
  const before = sports.reduce((n, sp) => n + (h[sp]!.programs[school]?.nil || 0), 0),
    after = Object.values(next).reduce((n, x) => n + x, 0);
  if (football) {
    const s = E.schoolOf(w, school),
      fb =
        amounts.football === undefined ? s.nil : Math.round(Number(amounts.football) / 1000) * 1000;
    if (!Number.isFinite(fb) || fb < 0) throw Error('Choose an NIL budget.');
    if (fb < E.budget(w, school).current - E.collectiveIncome(w, school))
      throw Error('Existing player commitments must remain funded.');
    if (fb + after > s.nil + before + 1000)
      throw Error('Moving NIL between sports keeps the collective’s total the same.');
    const hoopsPart = Math.round((after * E.HOOPS_SCHOOL_SHARE) / 100);
    if (fb + hoopsPart > E.revenueShareCap(w) + 5000 && fb > s.nil)
      throw Error(
        `Revenue sharing across all sports is capped at ${E.money(E.revenueShareCap(w))} a year.`,
      );
    s.nil = fb;
  } else {
    const st = PRO.schoolState(h, school, false);
    if (after > before && after - before > Math.max(0, st.cash ?? 0))
      throw Error('Choose an allocation within your department’s funds.');
  }
  for (const [sp, n] of Object.entries(next)) h[sp as HSport]!.programs[school].nil = n;
}

/** A school tree node for a school whose basketball keeps its own books. */
function treeBuy(w: World, a: Action) {
  if (w.commissioner) throw Error('Member schools run their own programs.');
  const school = actor(w);
  if (onFootballBudget(w, school))
    throw Error('Your school tree is in School → School tree with football.');
  const h = w.hoops!;
  TREE.buy(
    PRO.schoolState(h, school, false),
    String(a.key),
    Math.max(...hoopsSports(w).map((sp) => h[sp]!.year)),
  );
}

/** What a practice or strength facility project would cost and change, for the facilities
 * board. The arena is built zone by zone (venue-build.ts). */
export function arenaProject(w: World, kind: HProjectKind) {
  const school = actor(w),
    h = w.hoops!,
    st = PRO.schoolState(h, school, onFootballBudget(w, school)),
    q = PRO.projectQuote(st, kind),
    year = Math.max(...hoopsSports(w).map((sp) => h[sp]!.year)),
    level = (kind === 'strength' ? st.strength : st.practice) ?? 0;
  return {
    label: PRO.PROJECT_LABEL[kind],
    cost: q.cost,
    finish: year + (TREE.projectSooner(h, school) ? 1 : 2),
    blocked: st.project
      ? 'A basketball facility project is already under way.'
      : level >= 3
        ? 'Your ' + PRO.PROJECT_LABEL[kind].toLowerCase() + ' is complete.'
        : '',
    what: PRO.PROJECT_LABEL[kind] + ' level',
    before: String(level),
    after: String(level + 1),
    project: st.project,
    practice: level,
  };
}
/** A practice or strength facility, paid from the school's cash. */
function project(w: World, a: Action) {
  if (w.commissioner) throw Error('Member schools run their own programs.');
  const school = actor(w),
    h = w.hoops!,
    football = onFootballBudget(w, school),
    st = PRO.schoolState(h, school, football),
    kind: HProjectKind = a.kind === 'strength' ? 'strength' : 'practice';
  // on the school budget, strength and nutrition is the school's one facility for every sport
  if (kind === 'strength' && football)
    throw Error('Strength and nutrition is built from the school’s facilities.');
  if (st.project) throw Error('A basketball facility project is already under way.');
  if (((kind === 'strength' ? st.strength : st.practice) ?? 0) >= 3)
    throw Error('Your ' + PRO.PROJECT_LABEL[kind].toLowerCase() + ' is complete.');
  const q = PRO.projectQuote(st, kind),
    year = Math.max(...hoopsSports(w).map((sp) => h[sp]!.year));
  const label = PRO.PROJECT_LABEL[kind];
  // On the school budget, basketball projects fund like football ones: a donor campaign covers a
  // share and opens a season later, and a loan can cover the school's part.
  const campaign = football && a.campaign === true,
    share = campaign ? TR.campaignShare(fanLevel(E.schoolOf(w, school))) : 0,
    donors = Math.round((q.cost * share) / 100);
  if (football) {
    const s = E.schoolOf(w, school),
      owed = q.cost - donors,
      loanYears = Number(a.loanYears) || 0;
    if (loanYears) {
      const amount = Math.ceil(owed / 1000000) * 1000000;
      TR.borrow(s, {
        amount,
        years: loanYears,
        year: w.year,
        label,
        limit: TR.loanLimit(E.finance(w, school).income),
        power: E.conferenceOf(w, school)?.tier === 'power',
      });
      E.logLedger(s, w.year, 'Loan for ' + label.toLowerCase(), amount);
    } else if (s.cash < owed) throw Error('The school doesn’t have the cash for this project.');
    E.logLedger(s, w.year, label, -owed);
  } else {
    if ((st.cash ?? 0) < q.cost)
      throw Error('Your department doesn’t have the cash for this project.');
    st.cash = (st.cash ?? 0) - q.cost;
    st.ledger = [{ year, label, amount: -q.cost }, ...(st.ledger || [])].slice(0, 40);
  }
  // a build takes a full season before it opens; a design-build office saves that season
  const finish = year + (TREE.projectSooner(h, school) ? 1 : 2) + (campaign ? 1 : 0);
  st.project = { kind, cost: q.cost, finish };
}

/** Commissioner: invite a school to join the conference in this sport. It answers now and joins
 * when the new season starts. */
function invite(w: World, s: HSportState, a: Action) {
  const c = linkedConference(w, s);
  if (!c) throw Error('Your conference doesn’t sponsor this sport.');
  const school = String(a.school),
    from = s.conferences.find((x) => x.teams.includes(school));
  if (!from || from === c) throw Error('Choose a school from another conference.');
  const home = FOL.footballHome(w, school);
  if (home)
    throw Error(
      `${school} plays all its sports in the ${home.name}. Invite it from the conference office.`,
    );
  if (c.teams.length + (c.joining?.length || 0) >= 18)
    throw Error('Conferences hold up to 18 schools.');
  if (c.joining?.includes(school)) throw Error('That school is already joining.');
  const level = (x: typeof c) =>
      (x.power ? 1 : 0) +
      x.teams.reduce((n, t) => n + s.programs[t].prestige, 0) / x.teams.length / 100 +
      PRO.tvOf(x) * 0.1,
    gain = level(c) - level(from),
    r = RC.rngFor(`${w.seed}:invite:${s.sport}:${s.year}:${school}`)();
  if (gain < 0.05 && r > 0.15 + gain) {
    officeNews(s, c, `${school} turned down an invitation to stay in the ${from.name}.`);
    throw Error(`${school} declined: it is staying in the ${from.name}.`);
  }
  c.joining = [...(c.joining || []), school];
  officeNews(s, c, `${school} accepted an invitation and joins next season.`);
}
export function officeNews(s: HSportState, c: HConference, text: string) {
  const wk = SE.currentEvent(s)?.wk ?? 0;
  c.news = [{ wk, text }, ...(c.news || [])].slice(0, 30);
}
/** Commissioner: a member leaves at the new season, for the smallest other conference. */
function remove(w: World, s: HSportState, a: Action) {
  const c = linkedConference(w, s);
  if (!c) throw Error('Your conference doesn’t sponsor this sport.');
  const school = String(a.school);
  if (!c.teams.includes(school)) throw Error('Choose a member school.');
  const home = FOL.footballHome(w, school);
  if (home && !c.leaving?.includes(school))
    throw Error(
      `${school} plays all its sports in the ${home.name}. Its membership is set in the conference office.`,
    );
  if (c.leaving?.includes(school)) {
    c.leaving = c.leaving.filter((t) => t !== school);
    officeNews(s, c, `${school} stays after all.`);
    return;
  }
  if (c.teams.length - (c.leaving?.length || 0) <= 6)
    throw Error('A conference keeps at least six members.');
  c.leaving = [...(c.leaving || []), school];
  officeNews(s, c, `${school} was removed and leaves when the new season starts.`);
}
export const rightsOffer = FOL.rightsOffer;
/** Football's media agreement covers its basketball league: both sports' rights renew together
 * for the football deal's length (3 to 10 years). */
export function bundleRights(w: World, fc: Conference, years: number) {
  const s = w.hoops?.mbb,
    c = s && FOL.leagueOf(s, fc);
  if (!s || !c || c.football !== fc.id) return;
  const term = Math.max(3, Math.min(10, years)),
    bonus = rightsOffer(s, c, term);
  // a football deal ending at year Y last covers year Y − 1, so basketball's last season matches
  c.deal = { bonus, through: s.year + term - 1, signed: s.year };
  officeNews(
    s,
    c,
    `The conference media agreement includes basketball for ${term} ${term === 1 ? 'year' : 'years'}: TV windows pay ${Math.round(bonus * 100)}% more.`,
  );
}
function rights(w: World, s: HSportState, a: Action) {
  const c = linkedConference(w, s);
  if (!c) throw Error('Your conference doesn’t sponsor this sport.');
  if (c.football && CAL.hasSport(w, 'football'))
    throw Error('Basketball rights are part of the conference media agreement and renew with it.');
  const years = Number(a.years);
  if (!Number.isInteger(years) || years < 3 || years > 10) throw Error('Sign for 3 to 10 years.');
  if (c.deal && c.deal.through > s.year)
    throw Error(`The current deal runs through ${c.deal.through}; you can renew in its last year.`);
  const bonus = rightsOffer(s, c, years);
  // `years` seasons, this one included
  c.deal = { bonus, through: s.year + years - 1, signed: s.year };
  officeNews(
    s,
    c,
    `Signed a ${years}-year media rights deal: TV windows pay ${Math.round(bonus * 100)}% more.`,
  );
}

/** Store requests for the next schedule. The completed season stays available for history. */
function requestSchedule(w: World, s: HSportState, school: string, a: Action) {
  if (!SCH.basketballSchedulingOpen(s))
    throw Error('Nonconference scheduling opens in the offseason.');
  const saved = SCH.scheduleRequestForYear(s.requests?.[school], s.year + 1);
  const list = a.games === undefined ? (saved?.games ?? []) : a.games;
  if (!Array.isArray(list)) throw Error('Choose your booked games.');
  const confOf = new Map(s.conferences.flatMap((c) => c.teams.map((t) => [t, c.id] as const)));
  const open = SCH.nonconferenceOpenings(s, school);
  if (list.length > open)
    throw Error(`Schedule up to ${open} nonconference games: the rest of the season is set.`);
  const games = list.map((g: { opp?: unknown; site?: unknown }) => {
    const opp = String(g?.opp ?? ''),
      site = g?.site;
    if (!confOf.has(opp) || opp === school) throw Error('Choose an opponent.');
    if (confOf.get(opp) === confOf.get(school))
      throw Error('Conference opponents are already on the schedule.');
    if (site !== 'home' && site !== 'away' && site !== 'neutral') throw Error('Choose a site.');
    return { opp, site } as { opp: string; site: 'home' | 'away' | 'neutral' };
  });
  if (new Set(games.map((g) => g.opp)).size !== games.length)
    throw Error('Choose each opponent once.');
  if (games.some((g) => !saved?.games.some((old) => old.opp === g.opp && old.site === g.site)))
    throw Error('Send a scheduling invitation to book a new game or change its site.');
  const event = a.event === undefined ? saved?.event : a.event === '' ? undefined : String(a.event);
  if (event && !SCH.EVENTS.includes(event)) throw Error('Choose an early-season event.');
  const reverseSite = { home: 'away', away: 'home', neutral: 'neutral' } as const;
  const year = s.year + 1;
  const bookedEvents = new Set<string>();
  let eventTeams = 0;
  for (const [other, stored] of Object.entries(s.requests ?? {})) {
    if (other === school) continue;
    const request = SCH.scheduleRequestForYear(stored, year);
    if (!request) continue;
    if (request.event) bookedEvents.add(request.event);
    if (event && request.event === event) eventTeams++;
    for (const game of request.games) {
      const reciprocal = game.opp === school && games.find((g) => g.opp === other);
      if (reciprocal && reciprocal.site !== reverseSite[game.site])
        throw Error('The site conflicts with ' + other + '’s booking for this game.');
    }
  }
  if (eventTeams >= 8) throw Error('All eight places in this event are booked.');
  if (event && !bookedEvents.has(event) && bookedEvents.size >= Math.floor(confOf.size / 8))
    throw Error('Every eight-team event is booked. Choose an event with an open place.');
  const requests = { ...s.requests, [school]: { year, games, ...(event ? { event } : {}) } };
  SCH.checkBookingCapacity(
    { ...s, requests },
    [school, ...games.map((g) => g.opp)],
    w.scheduleInvites,
  );
  s.requests = requests;
}

function find(s: HSportState, id: string) {
  return s.recruits.find((p) => p.id === id) || s.transfers.find((p) => p.id === id);
}

/** Commissioner: the basketball schedule length and tournament format for the conference the
 * player runs. Changes take effect with the next schedule or tournament. */
function conferenceRules(w: World, s: HSportState, a: Action) {
  const real = linkedConference(w, s);
  if (!real) throw Error('Your conference doesn’t sponsor this sport.');
  Object.assign(real, draftRules(w, s, real, a));
}
/** Refuses basketball conference rules the office couldn't set, before members vote on them. */
export function checkConferenceRules(w: World, a: Action) {
  const [, s] = sportOf(w, a),
    c = linkedConference(w, s);
  if (!c) throw Error('Your conference doesn’t sponsor this sport.');
  draftRules(w, s, c, a);
}
/** The conference with the action's rules applied, on a copy; throws on a rule out of range. */
function draftRules(w: World, s: HSportState, real: HConference, a: Action) {
  const c = structuredClone(real);
  const n = c.teams.length;
  if (a.games !== undefined) {
    const g = Number(a.games);
    if (!Number.isInteger(g) || g < Math.min(n - 1, 14) || g > Math.min(22, 2 * (n - 1)))
      throw Error(
        `Choose between ${Math.min(n - 1, 14)} and ${Math.min(22, 2 * (n - 1))} conference games.`,
      );
    SCH.checkConferenceGameBookings(s, real, g, w.scheduleInvites);
    c.games = g;
  }
  if (a.size !== undefined || a.site !== undefined || a.byes !== undefined) {
    const size = a.size === undefined ? c.format.size : Number(a.size),
      site = (a.site ?? c.format.site) as TourneyFormat['site'],
      byes = a.byes === undefined ? c.format.byes : Number(a.byes);
    if (![0, 4].includes(byes)) throw Error('Choose no byes or byes for the top four.');
    if (!Number.isInteger(size) || (size !== 0 && (size < 4 || size > n)))
      throw Error(`Choose 4 to ${n} teams, or everyone.`);
    if (!['neutral', 'rotating', 'campus'].includes(site)) throw Error('Choose a tournament site.');
    if (s.post.conf[c.id])
      throw Error('This year’s tournament is already set; change it after the season.');
    c.format = { ...c.format, size, site, byes };
  }
  if (a.tv !== undefined) {
    const tv = Number(a.tv);
    if (!Number.isInteger(tv) || tv < 0 || tv > 3)
      throw Error('Choose 0 to 3 national TV windows a week.');
    c.tv = tv;
  }
  if (a.unitKeep !== undefined) {
    const k = Number(a.unitKeep);
    if (![0, 0.25, 0.5].includes(k)) throw Error('Choose how tournament units are shared.');
    c.unitKeep = k;
  }
  return c;
}
const fanLevel = (s: E.School) => s.audience?.fanSupport ?? s.attributes.appeal;

// ---- Selection committee ------------------------------------------------------------------------

/** Who files the committee ballots for the person playing: their conference office, or their
 * school when it is its conference’s representative. */
export function ballotVoter(w: World, s: HSportState) {
  if (w.commissioner) return linkedConference(w, s)?.id;
  const school = actor(w);
  return hasSeat(w, school) ? school : undefined;
}
/** Whether a school people run is its basketball conference’s representative. */
function hasSeat(w: World, school: string) {
  // a football seat bought this step counts before the trees next link up
  const seat =
    TREE.has(w.hoops, school, 'h-conference-rep') ||
    (onFootballBudget(w, school) &&
      !!w.schools.find((x) => x.name === school)?.tree?.nodes.includes('conference-rep'));
  return isHoopsHuman(w, school) && seat;
}
/** The week a ballot filed now counts for: this week's committee top 25, or Selection Day. */
export const ballotWeek = (s: HSportState) => SE.currentEvent(s)?.wk ?? 0;
/** Whether the ballot open now is the Selection Day top 50. */
export const selectionBallot = (s: HSportState) => ballotWeek(s) >= COM.SELECTION_WEEK;
/** Schools people run that hold a seat and still owe their Selection Day ballot. */
export function ballotsOwed(w: World, s: HSportState) {
  if (w.commissioner || s.post.field || !selectionBallot(s)) return [];
  const wk = ballotWeek(s);
  return Object.keys(s.programs).filter(
    (t) => hasSeat(w, t) && !COM.filedFor(s, wk).some((b) => b.by === t),
  );
}
/** The committee's computed board right now, best first. */
export function committeeBoard(s: HSportState) {
  const calib = SE.calibOf(s);
  return COM.computedOrder(RK.resumes(s, calib.hca, (t) => s.prior?.[t] ?? 0));
}
/** The person's ballot for the week open now. */
export const myBallot = (w: World, s: HSportState) => {
  const by = ballotVoter(w, s);
  return by ? COM.filedFor(s, ballotWeek(s)).find((b) => b.by === by) : undefined;
};
/** Why a ballot can't be filed now, or ''. */
export function ballotBlocked(w: World, s: HSportState) {
  if (!ballotVoter(w, s))
    return w.commissioner
      ? 'Your office doesn’t run a basketball conference.'
      : 'Ballots come with Conference representative, in the school tree’s Conference influence branch.';
  if (s.post.field)
    return 'The field is set. Ballots open again with next season’s conference play.';
  if (!COM.ballotOpen(s, ballotWeek(s))) return 'Ballots open when conference play starts.';
  return '';
}
/** Whether the person's seat still owes this week's ballot. */
export const ballotDue = (w: World, s: HSportState) => !ballotBlocked(w, s) && !myBallot(w, s);
/** Points every team has from this week's ballots, for the committee room. */
/** This week's committee room: each team's ballot points and its place in the committee's
 * order. With `draft`, the person's seat counts the ballot they are arranging. */
export function committeeRoom(w: World, s: HSportState, draft?: string[]) {
  const base = committeeBoard(s),
    by = ballotVoter(w, s),
    points = COM.ballotPoints(
      s,
      w.hoops,
      (t) => isHoopsHuman(w, t),
      base,
      ballotWeek(s),
      draft && by ? { by, teams: draft } : undefined,
    );
  return {
    points,
    rank: new Map(
      COM.ranked(
        base.filter((t) => points.has(t)),
        base,
        points,
      ).map((t, i) => [t, i + 1]),
    ),
  };
}
function fileBallot(w: World, s: HSportState, a: Action) {
  const why = ballotBlocked(w, s);
  if (why) throw Error(why);
  const by = ballotVoter(w, s)!,
    wk = ballotWeek(s),
    teams = Array.isArray(a.teams) ? a.teams.map(String) : [],
    own = new Set(s.conferences.find((c) => c.id === by)?.teams ?? [by]),
    lift = COM.checkBallot(teams, committeeBoard(s), own, COM.ballotSize(wk)),
    before = COM.filedFor(s, wk).find((b) => b.by === by);
  // Football conferences remember a self-serving ballot the same way in either sport.
  REL.onBallot(w, lift, before ? (before.lift ?? 0) : undefined);
  s.post.ballots = [
    ...(s.post.ballots ?? []).filter((b) => !(b.by === by && b.wk === wk)),
    { by, wk, teams, ...(lift ? { lift } : {}) },
  ];
}
