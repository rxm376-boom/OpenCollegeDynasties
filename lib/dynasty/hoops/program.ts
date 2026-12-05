// A basketball program off the court: summer evaluation and showcase visits, retention pitches
// and draft decisions, promises, fan support, money measured against the program's real books,
// tournament units and TV windows, the arena, and the coaching carousel. Each sport keeps its own
// numbers; the arena and the school's cash are shared.
import type {
  HCandidate,
  HConference,
  HMoney,
  HPlayer,
  HProgram,
  HProjectKind,
  HRecruit,
  HSchoolState,
  HSport,
  HSportState,
  Hoops,
} from './types';
import * as T from './types';
import { facts, moneyOf, schoolFact } from './data';
import * as RC from './recruiting';
import * as RK from './rankings';
import { gauss } from './players';
import { events as SE_EVENTS, makeCoach, type Ctx } from './season';
import * as TREE from './tree';
import * as STF from './staff';
import * as DM from '../det-math';
import * as PAY from '../player-pay';
import * as V from '../venue';

// ---- Summer evaluation ------------------------------------------------------------------------
export const REGIONS = ['West', 'Southwest', 'Midwest', 'South', 'East', 'International'] as const;
export type Region = (typeof REGIONS)[number];
const STATE_REGION: Record<string, Region> = {};
for (const [region, list] of Object.entries({
  West: 'WA OR CA NV AZ UT ID MT WY CO AK HI NM',
  Southwest: 'TX OK AR LA KS',
  Midwest: 'ND SD NE MN IA MO WI IL IN MI OH',
  South: 'KY TN MS AL GA FL SC NC',
  East: 'VA WV MD DE DC PA NJ NY CT RI MA VT NH ME',
}))
  for (const st of list.split(' ')) STATE_REGION[st] = region as Region;
export const regionOf = (p: { state: string; intl?: string }): Region =>
  p.intl ? 'International' : (STATE_REGION[p.state] ?? 'East');
export const homeRegion = (school: string): Region =>
  STATE_REGION[schoolFact(school)?.state ?? ''] ?? 'East';
/** Regions a staff can cover at summer events. */
export const EVENT_LIMIT = 2;
/** Prospects a program can host at its season-opening showcase. */
export const VISIT_LIMIT = 8;

/** Whether the program's staff saw this prospect at summer events (true ratings known). */
export const scouted = (s: HSportState, school: string, p: HRecruit) =>
  !!p.player || !!s.events?.[school]?.includes(regionOf(p)) || !!p.visited?.includes(school);

/** CPU staffs cover home, and also the region holding the most prospects in the band the
 * program can realistically land (where it ranks nationally, as its offers do), when that
 * region beats home for them. */
function cpuRegions(s: HSportState, school: string, rank: Map<string, number>) {
  const home = homeRegion(school),
    pool = s.recruits.filter((p) => p.status === 'open'),
    span = Math.min(pool.length, 1400),
    center = ((rank.get(school) ?? 0) / Math.max(1, rank.size)) * span,
    reach = Math.max(50, span * 0.16),
    counts = new Map<Region, number>();
  pool.forEach((p, i) => {
    if (Math.abs(i - center) <= reach) counts.set(regionOf(p), (counts.get(regionOf(p)) || 0) + 1);
  });
  const best = [...counts.entries()]
    .filter(([r]) => r !== home)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  return best && best[1] > (counts.get(home) || 0) ? [home, best[0]] : [home];
}
export function evaluation(ctx: Ctx) {
  const { s } = ctx,
    // the national pecking order CPU offers follow (best first)
    rank = new Map(
      Object.keys(s.programs)
        .sort((a, b) => s.programs[b].prestige - s.programs[a].prestige || (a < b ? -1 : 1))
        .map((t, i) => [t, i]),
    );
  s.events ??= {};
  for (const t of Object.keys(s.programs)) {
    if (ctx.human(t) && !ctx.delegate) {
      // Staff cover home if nobody chose.
      if (!s.events[t]?.length) s.events[t] = [homeRegion(t)];
      continue;
    }
    s.events[t] = cpuRegions(s, t, rank);
  }
}
export function chooseRegions(s: HSportState, school: string, regions: unknown) {
  if (
    !Array.isArray(regions) ||
    regions.length > EVENT_LIMIT ||
    new Set(regions).size !== regions.length ||
    regions.some((r) => !REGIONS.includes(r as Region))
  )
    throw Error(`Choose up to ${EVENT_LIMIT} regions.`);
  s.events ??= {};
  s.events[school] = regions as string[];
}

// ---- Showcase visits --------------------------------------------------------------------------
export function showcase(ctx: Ctx) {
  const { s } = ctx,
    open = s.recruits.filter((p) => p.status === 'open'),
    byId = new Map(open.map((p) => [p.id, p]));
  for (const t of Object.keys(s.programs)) {
    let ids: string[];
    if (ctx.human(t) && !ctx.delegate) ids = s.visits?.[t] ?? [];
    else ids = autoVisits(s, t, open);
    // how a visit lands is the program's appeal, the same lift the prospect's fit reads
    const lift = appeal(ctx.h, s, t);
    for (const id of ids) {
      const p = byId.get(id);
      if (!p || p.visited?.includes(t)) continue;
      p.visited = [...(p.visited || []), t];
      // every visit a player's program hosts has its outcome, the way football's visits do
      if (ctx.human(t))
        news(
          s,
          t,
          SE_EVENTS(s.sport)[s.step].wk,
          p.name +
            (lift >= 0.7
              ? ' loved his visit'
              : lift >= 0.45
                ? ' enjoyed his visit'
                : ' left unconvinced'),
        );
    }
  }
  delete s.visits;
}
/** Staff invite the best prospects the program already offered. */
export function autoVisits(s: HSportState, school: string, open = s.recruits) {
  const prestige = s.programs[school].prestige,
    n = prestige >= 75 ? 6 : prestige >= 55 ? 4 : 2;
  return open
    .filter((p) => p.status === 'open' && p.offers.some((o) => o.school === school))
    .sort((a, b) => b.rating - a.rating)
    .slice(0, n)
    .map((p) => p.id);
}
/** Which visit weekend invitations go to now: the preseason showcase, or the winter window
 * between early and spring signing. */
export function visitWindow(s: HSportState): 'showcase' | 'winter' | null {
  const list = SE_EVENTS(s.sport),
    at = list[s.step]?.key;
  if (at === 'summer' || at === 'evaluation' || at === 'showcase') return 'showcase';
  const early = list.findIndex((e) => e.key === 'early'),
    winter = list.findIndex((e) => e.key === 'winter');
  if (winter >= 0 && s.step > early && s.step <= winter) return 'winter';
  return null;
}
/** Showcase invitations: the base, the school tree and the recruiting department. */
export const visitLimit = (s: HSportState, school: string, h?: Hoops) =>
  VISIT_LIMIT +
  TREE.visitBonus(h, school) +
  STF.SUPPORT_VISITS[STF.supportOf(s.programs[school]).recruiting];
export function inviteVisits(s: HSportState, school: string, ids: unknown, h?: Hoops) {
  const limit = visitLimit(s, school, h);
  if (!Array.isArray(ids) || ids.length > limit || new Set(ids).size !== ids.length)
    throw Error(`Invite up to ${limit} prospects.`);
  const open = new Set(s.recruits.filter((p) => p.status === 'open').map((p) => p.id));
  if (ids.some((id) => typeof id !== 'string' || !open.has(id)))
    throw Error('Invite high school prospects who are still deciding.');
  s.visits ??= {};
  s.visits[school] = ids as string[];
}

/** How a visit lands: fans, the program's standing and the arena. 0–1. */
export function appeal(h: Hoops | undefined, s: HSportState, school: string) {
  const prog = s.programs[school],
    st = h?.schools.find((x) => x.name === school),
    arena = st
      ? Math.min(
          1,
          (V.seats(st.venue) + TREE.arenaBonus(h, school)) / 16000 + V.visitLift(st.venue) / 100,
        )
      : 0.5,
    practice = (st?.practice ?? 0) / 3;
  return (prog.fans / 100) * 0.45 + (prog.prestige / 100) * 0.35 + arena * 0.12 + practice * 0.08;
}

// ---- Leaving: the portal and the draft --------------------------------------------------------
/** Chance a returning player enters the portal: short on minutes, or good enough to move up. */
export function portalChance(
  sport: HSport,
  p: HPlayer,
  level: number,
  rank: number,
  human: boolean,
) {
  const minutes = p.st[T.MIN] / Math.max(1, p.st[T.GP]),
    bench = minutes < 12 ? 0.32 : minutes < 20 ? 0.16 : 0.06,
    up = p.ovr > level + 6 && level < 83 ? 0.28 : 0;
  // pay against the going rate, the same as football's portal
  return (
    (bench + up) *
    (human ? 0.7 : 1) *
    (rank < 3 ? 0.6 : 1) *
    PAY.payFactor(p.sal, playerValue(sport, p))
  );
}
/** How the pros see a college player: what he is now plus the room he has left, and the room
 * counts for more the younger he is. A freshman with a top ceiling grades out near the best
 * seniors, which is why one-and-dones go high. */
const draftStock = (p: HPlayer) =>
  p.ovr + Math.max(0, p.pot - p.ovr) * ([0.5, 0.4, 0.3, 0.15][p.year] ?? 0.1);
/** Every man's place on the NBA's board this season, best prospect first, seniors included:
 * they fill draft slots too. Kept per roster list, so one offseason reads one board. */
const boards = new WeakMap<HPlayer[], Map<string, number>>();
export function draftRank(s: HSportState, p: HPlayer) {
  let board = boards.get(s.players);
  if (!board) {
    board = new Map(
      s.players
        .filter((x) => !x.red)
        .map((x) => [x.id, draftStock(x)] as const)
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .map(([id], i) => [id, i + 1]),
    );
    boards.set(s.players, board);
  }
  return board.get(p.id) ?? Infinity;
}
/** The NBA draft: two rounds of thirty. */
export const DRAFT_ROUNDS = 2,
  DRAFT_PER_ROUND = 30;
const DRAFTS_KEPT = 6;
/** Holds the NBA draft among the players leaving college, best stock first, and keeps it with
 * the last few drafts. */
export function holdDraft(s: HSportState, leaving: HPlayer[]) {
  const picks = leaving
    .map((p) => [p, draftStock(p)] as const)
    .sort((a, b) => b[1] - a[1] || (a[0].id < b[0].id ? -1 : 1))
    .slice(0, DRAFT_ROUNDS * DRAFT_PER_ROUND)
    .map(([p], i) => ({
      n: i + 1,
      id: p.id,
      name: p.name,
      pos: p.pos,
      school: p.school,
      ovr: p.ovr,
    }));
  s.drafts = [{ year: s.year, picks }, ...(s.drafts || []).filter((d) => d.year !== s.year)].slice(
    0,
    DRAFTS_KEPT,
  );
  return picks;
}
/** Chance an underclassman leaves by his place on the board. About 60 men a year are drafted,
 * most from college, and others leave on a good grade without being picked: roughly 35 to 45
 * underclassmen go each year, ten or so of them freshmen. */
const NBA_BOARD: [rank: number, chance: number][] = [
  [10, 0.95],
  [25, 0.85],
  [45, 0.65],
  [70, 0.4],
  [100, 0.15],
  [130, 0.05],
];
/** Players can leave early for the NBA, by where they stand on its board. */
export function draftChance(s: HSportState, p: HPlayer) {
  if (p.year >= 3 || p.red) return 0;
  const rank = draftRank(s, p);
  return NBA_BOARD.find(([r]) => rank <= r)?.[1] ?? 0;
}
const asProspect = (p: HPlayer) => ({ player: p }) as unknown as HRecruit;
/** NIL a player would command on the open market next season. */
export const playerValue = (sport: HSport, p: HPlayer) => RC.marketValue(sport, asProspect(p));
/**
 * How much a retention pitch cuts the chance of leaving, for the portal and for the draft. A
 * pitch is a raise on top of what he makes and a promised role, the same as football's: a raise
 * and a promise each cut the portal chance by football's factors, and a raise that brings his pay
 * near what the pros offer keeps a draft hopeful too.
 */
export function retainFactor(sport: HSport, p: HPlayer, boost = 1): [number, number] {
  if (!p.retain) return [1, 1];
  const raise = p.retain.amount,
    promise = p.retain.promise,
    m = Math.min(1.2, (raise * boost) / Math.max(10_000, playerValue(sport, p)));
  const portal = (raise ? DM.pow(PAY.RAISE_FACTOR, boost) : 1) * (promise ? PAY.PROMISE_FACTOR : 1),
    draft =
      p.ovr >= 96
        ? Math.max(0.85, 1 - 0.15 * m)
        : Math.max(0.2, Math.min(1, 1 - 0.5 * m - (promise ? 0.15 : 0)));
  return [portal, draft];
}
/** What a raise costs next season: the raise, or his whole new pay when his deal is ending. */
const raiseCost = (s: HSportState, p: HPlayer, raise: number) =>
  raise + (p.end > s.year ? 0 : p.sal);
/** Before departures, each player program's athletes and their chance of leaving. */
export function riskReport(ctx: Ctx, views: Map<string, RC.TeamView>) {
  const { s } = ctx,
    out: Record<string, [number, number]> = {},
    rosters = RC.rosterOf(s);
  for (const [t, list] of rosters) {
    if (!ctx.human(t)) continue;
    const level = views.get(t)!.level;
    [...list]
      .sort((a, b) => b.ovr - a.ovr)
      .forEach((p, i) => {
        const graduating = p.year + (p.red ? 0 : 1) >= 4;
        if (graduating) return;
        const portal = portalChance(s.sport, p, level, i, true) * TREE.portalFactor(ctx.h, t),
          draft = draftChance(s, p);
        if (portal >= 0.05 || draft >= 0.05)
          out[p.id] = [Math.round(portal * 100) / 100, Math.round(draft * 100) / 100];
      });
  }
  s.risk = out;
}
/** Men on the fringe of the NBA draft test the waters after the season; they decide at
 * departures, and a retention pitch helps bring them back. */
export function testWaters(ctx: Ctx, wk: number) {
  const { s } = ctx;
  for (const p of s.players) {
    const chance = draftChance(s, p);
    if (chance >= 0.15 && chance <= 0.7 && p.year < 3) {
      p.draft = 'testing';
      if (ctx.human(p.school))
        news(
          s,
          p.school,
          wk,
          `${p.name} is testing the NBA draft waters. A pitch can bring him back.`,
        );
    }
  }
}
/** Retention NIL already pledged by a school for next season, beyond what it pays now. */
export function pledged(s: HSportState, school: string, except?: string) {
  return s.players
    .filter((p) => p.school === school && p.retain && p.id !== except)
    .reduce((n, p) => n + raiseCost(s, p, p.retain!.amount), 0);
}
export function retain(
  s: HSportState,
  school: string,
  id: unknown,
  amount: unknown,
  promise: unknown,
) {
  const p = s.players.find((x) => x.id === id && x.school === school);
  if (!p) throw Error('Choose a player on your roster.');
  if (!s.risk?.[p.id])
    throw Error('Retention pitches happen after the season, before players decide.');
  const n = Math.round(Number(amount) / 1000) * 1000;
  if (!Number.isFinite(n) || n < 0) throw Error('Choose a raise.');
  if (n === 0 && !promise) {
    delete p.retain;
    return;
  }
  if (n > 0 && n < PAY.minimumRaise(p.sal))
    throw Error(`A raise must be at least ${money(PAY.minimumRaise(p.sal))} a year.`);
  const prog = s.programs[school],
    roster = s.players.filter((x) => x.school === school),
    room = prog.nil - RC.payroll(s, school, roster) - pledged(s, school, p.id);
  if (raiseCost(s, p, n) > room)
    throw Error('That’s more NIL than your collective has left for next season.');
  p.retain = { amount: n, promise: !!promise };
}
/** Staff pitch the players most likely to leave, within the budget. */
export function autoRetain(s: HSportState, school: string) {
  const risk = s.risk || {};
  const list = s.players
    .filter((p) => p.school === school && risk[p.id])
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, 4);
  const starters = new Set(
    s.players
      .filter((p) => p.school === school)
      .sort((a, b) => b.ovr - a.ovr)
      .slice(0, 5)
      .map((p) => p.id),
  );
  for (const p of list) {
    const [portal, draft] = risk[p.id];
    if (Math.max(portal, draft) < 0.15) continue;
    try {
      // staff only promise a starting role they can give
      retain(
        s,
        school,
        p.id,
        PAY.suggestedRaise(p.sal, playerValue(s.sport, p)),
        portal >= 0.15 && starters.has(p.id),
      );
    } catch {
      // out of budget: the rest go without a pitch
    }
  }
}
/** After departures: who stayed on a retention deal gets it. */
export function settleRetention(s: HSportState, stayed: HPlayer[]) {
  for (const p of stayed) {
    if (!p.retain) continue;
    p.sal += p.retain.amount;
    p.end = Math.max(p.end, s.year + 1);
    if (p.retain.promise) p.promised = s.year + 1;
  }
  for (const p of s.players) delete p.retain;
  delete s.risk;
}

// ---- Promises, fans, news ---------------------------------------------------------------------
export function news(s: HSportState, school: string, wk: number, text: string) {
  s.news ??= {};
  s.news[school] = [{ wk, text }, ...(s.news[school] || [])].slice(0, 12);
}
/** Recruits who care about playing time discount a program that broke recent promises. */
export function trustPenalty(prog: HProgram, year: number) {
  const broken = (prog.promises || [])
    .filter((x) => x.year >= year - 2)
    .reduce((n, x) => n + x.broken, 0);
  return Math.min(0.12, broken * 0.04);
}
function checkPromises(ctx: Ctx, wk: number) {
  const { s } = ctx;
  const bySchool = new Map<string, HPlayer[]>();
  for (const p of s.players)
    (bySchool.get(p.school) ?? bySchool.set(p.school, []).get(p.school)!).push(p);
  for (const [t, list] of bySchool) {
    const promised = list.filter((p) => p.promised === s.year);
    if (!promised.length) continue;
    const top = new Set(
      [...list]
        .sort((a, b) => b.st[T.MIN] - a.st[T.MIN])
        .slice(0, 5)
        .map((p) => p.id),
    );
    let kept = 0,
      broken = 0;
    for (const p of promised) {
      if (top.has(p.id)) kept++;
      else {
        broken++;
        if (ctx.human(t)) news(s, t, wk, `${p.name} didn’t get the starting role you promised.`);
      }
      delete p.promised;
    }
    const prog = s.programs[t];
    prog.promises = [{ year: s.year, kept, broken }, ...(prog.promises || [])].slice(0, 4);
  }
}
/** Expected winning percentage from a program's standing going into the season. */
const expectedPct = (prog: HProgram) =>
  Math.max(0.15, Math.min(0.9, 0.5 + (prog.prestige - 50) / 110));
/** Weights of this season and the two before it in fan support. */
export const FAN_MEMORY = [0.5, 0.3, 0.2];
/** Seats in a school's arena (the shared basketball arena, or its starting size). */
export function arenaOf(h: Hoops | undefined, t: string) {
  const st = h?.schools.find((x) => x.name === t);
  return st ? V.seats(st.venue) : arenaStart(t);
}
/** Demand for a game against the arena the program started with: fan support, the opponent,
 * the ticket price and the arena. Past 1, fans are turned away from a full house. */
function demandOf(prog: HProgram, oppPrestige: number, big: boolean, venue?: V.Venue) {
  const price = prog.ticket ?? 1,
    demand =
      0.3 +
      0.62 * (prog.fans / 100) +
      (oppPrestige - 50) / 400 +
      (big ? 0.12 : 0) +
      (venue ? V.demand(venue) : 0);
  return Math.max(0.15, Math.min(1.5, demand * (1 - (price - 1) * 0.7)));
}
/** Fans who want a seat at a game, sold or turned away. */
export function wanted(
  prog: HProgram,
  oppPrestige: number,
  big: boolean,
  venue: V.Venue,
  t: string,
) {
  return Math.round(arenaStart(t) * demandOf(prog, oppPrestige, big, venue));
}
/** Share of seats a game sells: of the arena the program started with, or of the school's arena
 * as it stands, which sells only the seats its demand fills. */
export function turnout(
  prog: HProgram,
  oppPrestige: number,
  big: boolean,
  venue?: V.Venue,
  t?: string,
) {
  if (!venue || !t) return Math.min(1, demandOf(prog, oppPrestige, big, venue));
  return Math.min(1, wanted(prog, oppPrestige, big, venue, t) / Math.max(1, V.seats(venue)));
}
/** Gate at game time, using each arena’s ticket, the opponent’s draw and actual seats sold. */
export function basketballGameGate(
  h: Hoops,
  s: HSportState,
  home: string,
  away: string,
  neutral: boolean,
  big: boolean,
  recordedAttendance?: number,
) {
  function market(t: string, opp: string) {
    const prog = s.programs[t],
      venue = h.schools.find((x) => x.name === t)?.venue ?? startOf(t);
    const wantedFans = wanted(prog, s.programs[opp]?.prestige ?? 50, big, venue, t);
    const seats = V.seats(venue);
    return {
      attendance: Math.min(seats, wantedFans),
      seats,
      wanted: wantedFans,
      perFan:
        ticketValue(t) * (prog.ticket ?? 1) +
        V.spendPerFan(venue) +
        V.premiumPerGame(venue) / Math.max(1, seats),
    };
  }
  const host = market(home, away);
  if (!neutral) {
    const attendance = recordedAttendance ?? host.attendance;
    return {
      attendance,
      turnedAway: Math.max(0, host.wanted - attendance),
      gate: Math.round(attendance * host.perFan),
    };
  }
  const visitor = market(away, home);
  const attendance = recordedAttendance ?? Math.round((host.attendance + visitor.attendance) / 2);
  return {
    attendance,
    turnedAway: 0,
    gate: Math.round((attendance * (host.perFan + visitor.perFan)) / 2),
  };
}
/** The annual plan already includes sixteen ordinary home dates. Only the actual schedule's
 * difference from that baseline changes the books. Neutral regular-season gates are shared. */
export function basketballScheduleReceipts(ctx: Ctx) {
  const { h, s } = ctx;
  const gates = new Map<string, number>();
  const credit = (name: string, amount: number) => gates.set(name, (gates.get(name) ?? 0) + amount);
  for (const g of s.games) {
    if (g.k === 'x' || g.k === 't' || g.hs === undefined || g.as === undefined) continue;
    const gate =
      g.gate ?? basketballGameGate(h, s, g.h, g.a, !!g.n, !!ctx.rival?.(g.h, g.a), g.att).gate;
    const visitor = g.n ? Math.floor(gate / 2) : 0;
    credit(g.h, gate - visitor);
    credit(g.a, visitor);
  }
  return gates;
}
export function basketballTypicalGate(h: Hoops, s: HSportState, t: string) {
  const p = s.programs[t],
    v = h.schools.find((x) => x.name === t)?.venue ?? startOf(t);
  const seats = soldAt(v, p, t);
  return Math.round(
    seats *
      ((p.ticket ?? 1) * ticketValue(t) +
        V.spendPerFan(v) +
        V.premiumPerGame(v) / Math.max(1, V.seats(v))),
  );
}
export function setTicket(s: HSportState, school: string, price: unknown) {
  const n = Math.round(Number(price) * 20) / 20;
  if (!Number.isFinite(n) || n < 0.7 || n > 1.4) throw Error('Choose a price from 70% to 140%.');
  s.programs[school].ticket = n;
}
/** Average home attendance this season, and the share of seats sold. */
export function homeGate(h: Hoops | undefined, s: HSportState, t: string) {
  const games = s.games.filter((g) => g.h === t && !g.n && g.att !== undefined),
    avg = games.length ? games.reduce((n, g) => n + g.att!, 0) / games.length : 0;
  const away = games.reduce((n, g) => n + (g.ta ?? 0), 0) / Math.max(1, games.length);
  return {
    games: games.length,
    avg: Math.round(avg),
    turnedAway: Math.round(away),
    share: avg / arenaOf(h, t),
  };
}

function updateFans(ctx: Ctx, rec: ReturnType<typeof RK.records>, ncaaWins: Map<string, number>) {
  const { s } = ctx,
    champ = s.post.ncaa?.champion,
    field = new Set((s.post.field || []).map((f) => f.t)),
    progs = Object.values(s.programs),
    // expectations are relative: the average program expects to go .500
    center = 0.5 - progs.reduce((n, p) => n + expectedPct(p), 0) / progs.length;
  for (const [t, prog] of Object.entries(s.programs)) {
    const x = rec.get(t) || { w: 0, l: 0 },
      actual = x.w / Math.max(1, x.w + x.l),
      score =
        (actual - expectedPct(prog) - center) * 40 +
        (ncaaWins.get(t) || 0) * 2 +
        (field.has(t) ? 2 : prog.prestige >= 60 ? -2 : 0) +
        (champ === t ? 6 : 0),
      drift = (25 + prog.tradition * 0.45 + prog.prestige * 0.3 - prog.fans) * 0.05;
    // fans remember three seasons, as football's do; pricey tickets wear on them
    const scores = [Math.round(score * 10) / 10, ...(prog.fanScores || [])].slice(0, 3),
      memory = scores.reduce((n, x, i) => n + x * FAN_MEMORY[i], 0),
      change = TREE.fanChange(
        ctx.h,
        t,
        Math.max(-5, Math.min(5, memory * 0.3)) + drift - V.priceWear(prog.ticket ?? 1),
      );
    prog.fanScores = scores;
    prog.fans = Math.round(Math.max(5, Math.min(99, prog.fans + change)));
  }
}

// ---- Money ------------------------------------------------------------------------------------
/** A tournament unit's yearly value (paid six years), per sport. */
export const UNIT_VALUE: Record<HSport, number> = { mbb: 340_000 };
/** Yearly media money per member for each national TV window a week. */
export const TV_VALUE: Record<HSport, [number, number]> = {
  mbb: [900_000, 200_000],
};
/** Share of its NIL budget a program is planned to spend; spending more costs the school. */
export const NIL_USE = 0.8;
export const defaultTv = (c: HConference) => (c.power ? 2 : 1);
export const tvOf = (c: HConference) => c.tv ?? defaultTv(c);
/** A window's value to each member, with any media rights deal the conference signed. */
export const tvValue = (sport: HSport, c: HConference, year?: number) =>
  TV_VALUE[sport][c.power ? 0 : 1] *
  (c.deal && (year === undefined || year <= c.deal.through) ? 1 + c.deal.bonus : 1) *
  (c.perks?.includes('hoops-windows') ? 1.1 : 1);

export function baseOf(sport: HSport, prog: HProgram, school: string, conf?: HConference) {
  if (!prog.base) {
    const m = moneyOf(sport, school, conf?.teams);
    prog.base = { rev: m.revenue, exp: m.expenses, coach: m.coach, nil: prog.nil, fans: prog.fans };
  }
  return prog.base;
}
/** Tournament units per year a conference's members historically earn. */
function expectedUnits(sport: HSport, c: HConference) {
  const teams = facts(sport).teams;
  return c.teams.reduce((n, t) => n + ((teams[t]?.[4] ?? 0) / 22) * 1.9, 0);
}
export function unitsPayout(sport: HSport, c: HConference, school: string) {
  const keep = c.unitKeep ?? 0,
    list = c.units || [];
  let own = 0,
    total = 0;
  for (const e of list)
    for (const [t, n] of Object.entries(e.by)) {
      total += n;
      if (t === school) own += n;
    }
  return Math.round(
    UNIT_VALUE[sport] *
      (keep * own + ((1 - keep) * total) / c.teams.length) *
      (c.perks?.includes('tourney-units') ? 1.1 : 1),
  );
}
function unitsPar(sport: HSport, c: HConference) {
  const years = Math.max(1, Math.min(6, (c.units || []).length));
  return (UNIT_VALUE[sport] * years * expectedUnits(sport, c)) / c.teams.length;
}
/** How big a basketball program is, 0–100, from its revenue: sizes the arena's starting board,
 * concourse and lounge. */
export const arenaAppeal = (name: string) =>
  Math.round(
    Math.max(35, Math.min(90, 35 + ((schoolFact(name)?.eada?.mbb?.[0] || 2e6) / 1e6) * 1.6)),
  );
/** Starting arena size, scaled from basketball revenue. */
export const arenaStart = (name: string) => {
  const f = schoolFact(name);
  return (
    Math.round(
      Math.max(2500, Math.min(20000, 3000 + ((f?.eada?.mbb?.[0] || 2e6) / 1e6) * 450)) / 100,
    ) * 100
  );
};
export function schoolState(h: Hoops, name: string, football: boolean): HSchoolState {
  let st = h.schools.find((x) => x.name === name);
  if (!st) {
    st = { name, venue: startOf(name) };
    h.schools.push(st);
  }
  // schools keeping their own books get department cash and a school tree
  if (!football) {
    if (st.cash === undefined) {
      const f = schoolFact(name),
        rev = f?.eada?.mbb?.[0] || 2_000_000;
      st.cash = Math.round((3_000_000 + rev * 0.04) / 1000) * 1000;
      st.ledger ??= [];
    }
    TREE.treeOf(st);
  }
  return st;
}
/** CPU collectives spend their planned share: after signing, returning players get one-season
 * raises up to the plan. */
export function cpuTopUp(ctx: Ctx) {
  const { s } = ctx,
    next = s.year + 1,
    rosters = RC.rosterOf(s);
  for (const [t, list] of rosters) {
    if (ctx.human(t) && !ctx.delegate) continue;
    const prog = s.programs[t],
      target = prog.nil * NIL_USE,
      paid = list.reduce((n, p) => n + (p.end >= next ? p.sal : 0), 0),
      gap = target - paid;
    if (gap < target * 0.1) continue;
    const weight = (p: HPlayer) => DM.pow(Math.max(0, p.ovr - 62), 2),
      total = list.reduce((n, p) => n + weight(p), 0) || 1;
    for (const p of list) {
      const raise = Math.round((gap * weight(p)) / total / 1000) * 1000;
      if (!raise) continue;
      p.sal = (p.end >= next ? p.sal : 0) + raise;
      p.end = Math.max(p.end, next);
    }
  }
}
export const PRACTICE_UPKEEP = 400_000;
/** Yearly upkeep for each strength and nutrition level, like football's. */
export const STRENGTH_UPKEEP = 350_000;

/** One season's money for every program, against its plan. */
function settleMoney(ctx: Ctx, rec: ReturnType<typeof RK.records>, ncaaGames: Map<string, number>) {
  const { s, h } = ctx,
    sport = s.sport,
    scheduleGates = basketballScheduleReceipts(ctx);
  for (const c of s.conferences) {
    const by: Record<string, number> = {};
    for (const t of c.teams) if (ncaaGames.get(t)) by[t] = ncaaGames.get(t)!;
    c.units = [{ year: s.year, by }, ...(c.units || [])].slice(0, 6);
  }
  for (const c of s.conferences)
    for (const t of c.teams) {
      const prog = s.programs[t],
        base = baseOf(sport, prog, t, c),
        x = rec.get(t) || { w: 0, l: 0 },
        wp = x.w / Math.max(1, x.w + x.l),
        st = h.schools.find((y) => y.name === t),
        // the arena's gate grows with the seats that sell, not the seats it has
        arenaF = st ? 1 + 0.35 * (soldAt(st.venue, prog, t) / soldAt(startOf(t), prog, t) - 1) : 1,
        // what the arena's premium seats and concourse bring in, and cost, beyond the arena the
        // program started with (its plan already carries that one)
        arenaNet = st ? arenaMoney(st.venue, prog, t) - arenaMoney(startOf(t), prog, t) : 0,
        extraTv = tvOf(c) - defaultTv(c),
        fanF = (0.7 + (0.6 * prog.fans) / 100) / (0.7 + (0.6 * base.fans) / 100),
        price = prog.ticket ?? 1,
        // about a third of revenue is the gate: price times the seats that still sell
        gate = 1 + 0.33 * (price * (1 - (price - 1) * 0.7) - 1),
        rev = Math.round(
          base.rev *
            gate *
            fanF *
            (0.85 + 0.3 * wp) *
            arenaF *
            (1 - 0.015 * extraTv) *
            TREE.revenueBoost(h, t) *
            (c.perks?.includes('arena-fund') ? 1.05 : 1) +
            arenaNet +
            (scheduleGates.has(t)
              ? scheduleGates.get(t)! - HOME_GAMES * basketballTypicalGate(h, s, t)
              : 0),
        ),
        units = Math.round(unitsPayout(sport, c, t) * TREE.unitsBoost(h, t)),
        tv = Math.round(tvOf(c) * tvValue(sport, c, s.year) * TREE.tvBoost(h, t)),
        exp = Math.round(
          base.exp -
            base.coach +
            prog.coach.salary +
            STF.staffPay(prog) +
            (prog.buyout ?? 0) +
            ((st?.practice ?? 0) * PRACTICE_UPKEEP + (st?.strength ?? 0) * STRENGTH_UPKEEP) *
              TREE.upkeepFactor(h, t),
        ),
        pay = s.players
          .filter((p) => p.school === t && p.end >= s.year)
          .reduce((n, p) => n + p.sal, 0),
        net = rev + units + tv - exp - pay,
        par =
          base.rev -
          base.exp -
          base.nil * NIL_USE +
          unitsPar(sport, c) +
          defaultTv(c) * tvValue(sport, c),
        expected = expectedPct(prog),
        post =
          (ncaaGames.get(t) ? (ncaaGames.get(t)! - 1) * 0.15 : 0) +
          (s.post.ncaa?.champion === t ? 0.5 : 0);
      const checks = ctx.postedGuarantees?.(t, s.year);
      const paid = checks?.postedPaid ?? 0,
        received = checks?.postedReceived ?? 0;
      const entry: HMoney = {
        year: s.year,
        rev: rev + received,
        units,
        tv,
        exp: exp + paid,
        pay,
        net: net + received - paid,
        ...(received || paid ? { guarantees: { received, paid } } : {}),
        // These checks already moved school cash at the final buzzer.
        delta: Math.round(net - par),
        wins: Math.round(Math.max(0, Math.min(2.5, 0.75 + (wp - expected) * 5 + post)) * 10) / 10,
      };
      prog.money = [entry, ...(prog.money || [])].slice(0, 5);
      delete prog.buyout;
    }
}
/** What basketball adds to (or takes from) a school's books and hasn't been paid in yet. */
export function unpaidDelta(h: Hoops | undefined, name: string) {
  let n = 0;
  for (const m of h?.mbb?.programs[name]?.money || []) if (!m.paid) n += m.delta;
  return n;
}
/** A CPU school's basketball collectives spend less while its department is in debt (down to
 * half their plan) and climb back to the plan once reserves recover. */
export function cpuNilReview(h: Hoops | undefined, name: string, cash: number) {
  const prog = h?.mbb?.programs[name];
  if (!prog?.base) return;
  const plan = prog.base.nil,
    next =
      cash < 0
        ? Math.max(plan * 0.5, prog.nil * 0.85)
        : cash > 3_000_000
          ? Math.min(plan, prog.nil * 1.1)
          : prog.nil;
  prog.nil = Math.round(next / 1000) * 1000;
}
export function markPaid(h: Hoops | undefined, name: string) {
  for (const m of h?.mbb?.programs[name]?.money || []) m.paid = true;
}

/** The end of a season off the court: promises, fans, money, then the coaching market. */
export function seasonEnd(ctx: Ctx, wk: number) {
  const { s } = ctx,
    rec = RK.records(s),
    ncaaGames = new Map<string, number>(),
    ncaaWins = new Map<string, number>();
  for (const g of s.post.ncaa?.games || []) {
    if (!g.w || !g.a || !g.b) continue;
    for (const t of [g.a, g.b]) ncaaGames.set(t, (ncaaGames.get(t) || 0) + (g.round === 6 ? 0 : 1));
    ncaaWins.set(g.w, (ncaaWins.get(g.w) || 0) + 1);
  }
  checkPromises(ctx, wk);
  updateFans(ctx, rec, ncaaWins);
  settleMoney(ctx, rec, ncaaGames);
  coachMarket(ctx, wk);
}

// ---- Arena and practice facility --------------------------------------------------------------
/** Home games in a basketball season, for the arena's yearly money. */
export const HOME_GAMES = 16;
/** Seats an ordinary game sells in an arena. */
const soldAt = (v: V.Venue, prog: HProgram, t: string) =>
  Math.max(1, Math.min(V.seats(v), wanted(prog, 50, false, v, t)));
/** The arena a school starts with, which its revenue plan already carries. */
export const startOf = (t: string) => V.startVenue('basketball', arenaStart(t), arenaAppeal(t), t);
/** A ticket in dollars at a program's arena: about a third of revenue is the gate. */
export const ticketValue = (t: string) =>
  (TREE.budgetOf(t) * 0.33) / HOME_GAMES / Math.max(1, arenaStart(t) * 0.75);
/** A season of the arena's premium seats and concourse spend, less what it costs to keep up. */
function arenaMoney(v: V.Venue, prog: HProgram, t: string) {
  const fill = turnout(prog, 50, false, v, t);
  return (
    HOME_GAMES * (V.premiumPerGame(v) * fill + V.spendPerFan(v) * V.seats(v) * fill) - V.upkeep(v)
  );
}
export function projectQuote(st: HSchoolState, kind: HProjectKind) {
  const f = st.tree?.nodes.includes('h-capital-campaign') ? 0.8 : 1;
  if (kind === 'strength') return { cost: Math.round(7_000_000 * ((st.strength ?? 0) + 1) * f) };
  return { cost: Math.round(8_000_000 * ((st.practice ?? 0) + 1) * f) };
}
/** A basketball project's name. */
export const PROJECT_LABEL: Record<HProjectKind, string> = {
  practice: 'Basketball practice facility',
  strength: 'Strength and nutrition facility',
};
export function openProjects(ctx: Ctx, wk: number) {
  for (const st of ctx.h.schools) {
    const prog = ctx.s.programs[st.name];
    // the arena wears a season, and a finished build opens for the next one
    V.age(st.venue, TREE.has(ctx.h, st.name, 'h-landmark-venue'));
    const due = st.venue.build,
      lift = due && due.finish <= ctx.s.year + 1 ? V.openingLift(st.venue, due) : null,
      b = V.open(st.venue, ctx.s.year + 1);
    if (b && prog) {
      prog.fans = Math.min(99, prog.fans + lift!.fans);
      if (ctx.human(st.name))
        news(
          ctx.s,
          st.name,
          wk,
          `The arena's new ${V.pieceLabel('basketball', b.slot, b.piece).toLowerCase()} opens this season.`,
        );
    }
    const p = st.project;
    if (!p || p.finish > ctx.s.year + 1) continue;
    if (p.kind === 'strength') st.strength = Math.min(3, (st.strength ?? 0) + 1);
    else st.practice = Math.min(3, (st.practice ?? 0) + 1);
    delete st.project;
    if (prog && ctx.human(st.name))
      news(
        ctx.s,
        st.name,
        wk,
        p.kind === 'strength'
          ? 'The strength and nutrition facility is open.'
          : 'The new practice facility is open.',
      );
  }
}
/** Development lift from the practice facility. */
export const practiceBonus = (h: Hoops | undefined, school: string) =>
  (h?.schools.find((x) => x.name === school)?.practice ?? 0) * 3 * TREE.practiceFactor(h, school);

// ---- Coaching carousel ------------------------------------------------------------------------
const coachScore = (s: HSportState, t: string) => {
  const c = s.programs[t].coach,
    games = c.wins + c.losses;
  return c.rating + c.tourney * 0.5 + (games ? (c.wins / games) * 8 : 4);
};
function hotList(s: HSportState) {
  return Object.keys(s.programs)
    .filter(
      (t) =>
        !s.programs[t].leaving && s.programs[t].coach.rating >= 64 && s.programs[t].coach.age < 64,
    )
    .sort((a, b) => coachScore(s, b) - coachScore(s, a));
}
/** At season's end: retirements, and whether a bigger job wants a player's coach. */
function coachMarket(ctx: Ctx, wk: number) {
  const { s } = ctx,
    r = RC.rngFor(`${ctx.seed}:hcoach:${s.sport}:${s.year}`);
  s.poach = {};
  for (const [t, prog] of Object.entries(s.programs)) {
    const c = prog.coach;
    if (c.age >= 72 || (c.age >= 63 && r() < (c.age - 61) * 0.08)) {
      prog.leaving = 'retire';
      if (ctx.human(t)) news(s, t, wk, `${c.name} will retire after ${c.wins} career wins.`);
    }
    // CPU schools judge their coach against what the program expects (0.75 is meeting it), the
    // way football does: big programs give a coach two seasons, the rest three, and the further
    // short of the bar the sooner he goes.
    else if (!ctx.human(t)) {
      const patience = prog.prestige >= 70 ? 2 : 3,
        recent = (prog.money || []).slice(0, patience),
        avg = recent.reduce((n, m) => n + m.wins, 0) / Math.max(1, recent.length),
        tenure = s.year - c.since;
      if (recent.length >= 2 && ((tenure >= patience && avg < 0.5) || (tenure >= 2 && avg < 0.3)))
        prog.leaving = 'parted';
    }
  }
  const openings = Object.keys(s.programs)
      .filter((t) => s.programs[t].leaving)
      .sort((a, b) => s.programs[b].prestige - s.programs[a].prestige),
    hot = hotList(s),
    used = new Set<string>();
  for (const o of openings) {
    const target = hot.find(
      (t) => !used.has(t) && s.programs[t].prestige <= s.programs[o].prestige - 8,
    );
    if (!target) continue;
    used.add(target);
    if (ctx.human(target) && !ctx.human(o)) {
      const c = s.programs[target].coach,
        salary =
          Math.round(Math.max(c.salary * 1.4, baseOf(s.sport, s.programs[o], o).coach) / 1000) *
          1000;
      s.poach[target] = { by: o, salary };
      news(s, target, wk, `${o} wants to hire ${c.name} away for ${money(salary)} a year.`);
    }
  }
}
export const money = (n: number) =>
  n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : '$' + Math.round(n / 1000) + 'K';
export function keepCoach(s: HSportState, school: string) {
  const p = s.poach?.[school];
  if (!p) throw Error('No one is trying to hire your coach.');
  const c = s.programs[school].coach;
  c.salary = p.salary;
  c.end = s.year + 5;
  delete s.poach![school];
  news(
    s,
    school,
    41,
    `${c.name} signed an extension through ${s.year + 5}–${String((s.year + 6) % 100).padStart(2, '0')}.`,
  );
}
function assistant(ctx: Ctx, t: string, r: () => number, step = 0): HCandidate {
  const { s } = ctx,
    prog = s.programs[t],
    base = baseOf(s.sport, prog, t),
    quality = Math.max(10, Math.min(95, prog.prestige + step * 8 + gauss(r) * 8)),
    c = makeCoach(s.sport, r, quality, s.year + 1, base.coach * (0.55 + step * 0.15));
  c.age = 34 + Math.floor(r() * 14);
  c.since = s.year + 1;
  c.end = s.year + 5;
  c.wins = 0;
  c.losses = 0;
  c.tourney = 0;
  return c;
}
/** Wk 44: hires up the ladder, then assistants fill what's left. Players' openings get a short
 * list to choose from. */
export function carousel(ctx: Ctx, wk: number) {
  const { s } = ctx,
    r = RC.rngFor(`${ctx.seed}:hcarousel:${s.sport}:${s.year}`);
  for (const [t, p] of Object.entries(s.poach || {})) if (p) s.programs[t].leaving = 'hired';
  const queue = Object.keys(s.programs)
    .filter((t) => s.programs[t].leaving)
    .sort((a, b) => s.programs[b].prestige - s.programs[a].prestige);
  const hot = hotList(s),
    moved = new Set<string>();
  s.candidates = {};
  while (queue.length) {
    const o = queue.shift()!,
      prog = s.programs[o],
      poached = Object.entries(s.poach || {}).find(([, p]) => p.by === o)?.[0];
    if (ctx.human(o) && !ctx.delegate) {
      s.candidates[o] = shortList(ctx, o, hot, moved, r);
      continue;
    }
    // the coach the poach notice named takes the job; otherwise the best willing riser
    const from =
      poached ??
      hot.find(
        (t) =>
          !moved.has(t) &&
          !ctx.human(t) &&
          !s.programs[t].leaving &&
          s.programs[t].prestige <= prog.prestige - 8 &&
          r() < 0.65,
      );
    if (from) {
      moved.add(from);
      const c = s.programs[from].coach;
      STF.install(
        s,
        o,
        {
          ...c,
          salary:
            Math.round(Math.max(c.salary * 1.3, baseOf(s.sport, prog, o).coach * 0.9) / 1000) *
            1000,
          end: s.year + 5,
          since: s.year + 1,
        },
        from,
      );
      if (ctx.human(from)) news(s, from, wk, `${c.name} left to coach ${o}.`);
      if (!s.programs[from].leaving) {
        s.programs[from].leaving = 'hired';
        // keep the queue in prestige order
        const i = queue.findIndex((t) => s.programs[t].prestige < s.programs[from].prestige);
        queue.splice(i < 0 ? queue.length : i, 0, from);
      }
    } else STF.install(s, o, assistant(ctx, o, r));
    // A hire is a bet: how a coach fits a new program only shows once he is there.
    if (!ctx.human(o) || ctx.delegate) hireFit(prog.coach, r);
    delete prog.leaving;
  }
  delete s.poach;
}
function hireFit(c: T.HCoach, r: () => number) {
  const fit = Math.round((r() - 0.5) * 14);
  for (const k of ['rating', 'dev', 'rec', 'game'] as const)
    c[k] = Math.max(35, Math.min(99, c[k] + fit));
}
function shortList(ctx: Ctx, o: string, hot: string[], moved: Set<string>, r: () => number) {
  const { s } = ctx,
    prog = s.programs[o],
    risers = hot
      .filter(
        (t) =>
          !moved.has(t) &&
          !ctx.human(t) &&
          !s.programs[t].leaving &&
          s.programs[t].prestige <= prog.prestige - 4,
      )
      .slice(0, 2)
      .map((t) => {
        const c = s.programs[t].coach;
        return {
          ...c,
          from: t,
          salary:
            Math.round(Math.max(c.salary * 1.3, baseOf(s.sport, prog, o).coach * 0.85) / 1000) *
            1000,
          end: s.year + 5,
          since: s.year + 1,
        };
      });
  return [...risers, assistant(ctx, o, r, 1), assistant(ctx, o, r, 0)];
}
/** A player picks a coach from the short list (or the staff pick the best they can afford). */
export function hire(s: HSportState, school: string, index: number, wk = 45) {
  const list = s.candidates?.[school];
  if (!list?.length) throw Error('Your coaching job isn’t open.');
  const c = list[index];
  if (!c) throw Error('Choose a candidate.');
  const prog = s.programs[school],
    { from, ...coach } = c;
  STF.install(s, school, coach, from);
  delete prog.leaving;
  if (from && s.programs[from]) {
    // the school he left promotes an assistant
    const r = RC.rngFor(`hire:${s.sport}:${s.year}:${school}:${from}`),
      base = baseOf(s.sport, s.programs[from], from);
    s.programs[from].leaving = 'hired';
    STF.install(
      s,
      from,
      makeCoach(s.sport, r, Math.max(10, s.programs[from].prestige), s.year + 1, base.coach * 0.6),
    );
    delete s.programs[from].leaving;
  }
  delete s.candidates![school];
  news(s, school, wk, `You hired ${coach.name} as head coach.`);
}
export function autoHire(s: HSportState, school: string) {
  const list = s.candidates?.[school];
  if (!list?.length) return;
  const base = baseOf(s.sport, s.programs[school], school),
    affordable = list
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.salary <= base.coach * 1.25)
      .sort((a, b) => b.c.rating - a.c.rating);
  hire(s, school, affordable[0]?.i ?? 0);
}
