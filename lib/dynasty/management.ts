import { schedulePayments } from './scheduling-money';
import * as HPRO from './hoops/program';
import * as LR from './league-rules';
import { SPORT_LABEL } from './calendar';
import { byDepthPreference, initializeSchemes, schemeFit } from './schemes';
import { initializeStatistics } from './statistics';
import { initializePhysicals } from './physicals';
import * as C from './conferences';
import * as P from './program';
import * as R from './recruiting';
import * as X from './matchups';
import * as TV from './media';
import * as FANS from './fans';
import * as TREE from './school-tree';
import * as TR from './treasury';
import * as V from './venue';
import { initializeAgendas } from './agenda';
import { initializeCoaching, staffCosts, SUPPORT_COSTS } from './staff';
import type { World, Player, School, Recruit, Conference } from './engine';
import { memo, memoScope } from './memo';
import {
  roster,
  schoolOf,
  conferenceOf,
  seeded,
  POSITIONS,
  budget,
  portalRoom,
  futureBudget,
  floorOf,
  STARTER_WEIGHTS,
  schoolFact,
} from './engine';
import { divisionOf, isFcsNow, FCS_MONEY, mixFor } from './divisions';
import * as DM from './det-math';
import { HOOPS_SPORTS } from './hoops/types';
import * as RT from './ratings';

export type Strategy = 'contender' | 'builder' | 'value';
export type Alumni = {
  specialty?: string;
  tendency?: string;
  id: string;
  name: string;
  position: string;
  state: string;
  school: string;
  year: number;
  reason: 'NFL' | 'Graduated' | 'Cut';
  /** Overall NFL draft pick, when drafted. */
  draft?: number;
  ability: number;
  seasons: number;
  redshirted: boolean;
};
export type AnnualRecord = {
  team: string;
  conference: string;
  wins: number;
  losses: number;
  power: number;
  income: number;
  spending: number;
  closing: number;
};
export type Settings = {
  bidRule?: 'at-large' | 'power-plus-one' | 'all-champions';
  playoffSize?: 4 | 8 | 12 | 16 | 24;
  /** FCS playoff field, voted by the FCS conferences. */
  fcsPlayoffSize?: 12 | 16 | 24;
  /** NCAA basketball tournament field: 64 places plus a play-in game per extra team. */
  hoopsFieldSize?: 64 | 68 | 72 | 76;
  /** 'once': a player who has transferred can't enter the portal again. */
  transferRule?: 'open' | 'once';
  /** League rule: the most transfers from other schools one program signs a year. None by
   * default. */
  transferLimit?: number;
  /** League rules past their defaults (see league-rules.ts). */
  hoopsTransferLimit?: number;
  hoopsTransferRule?: 'open' | 'once';
  hoopsAutoBids?: 'seven' | 'all';
  realignment?: 'on' | 'off';
  revenueCap?: number;
  delegate: boolean;
  /** Engine tests only: 'grades' decides games from team grades instead of playing them. No
   * action or screen sets it. */
  simulationMode?: 'roster' | 'grades';
  rules: import('./schedule-rules').ScheduleRules;
};
export type Calibration = {
  id: string;
  source: string;
  seasons: number[];
  population: string;
  coverage: string;
  cells: { state: string; position: string; tier: number; count: number }[];
};
/** Underclassmen a school wants at each position: the position mix of its roster floor, so the
 * targets follow the school's own roster size (105 in the FBS, 63 in the FCS). */
const minDepth = (w: World, name: string) => mixFor(floorOf(w, name));
export function strategy(w: World, name: string): Strategy {
  return schoolOf(w, name).program?.style || 'builder';
}
export function depth(w: World, name = w.user) {
  const want = minDepth(w, name);
  return POSITIONS.map((position, i) => {
    const players = roster(w, name)
      .filter((p) => p.position === position)
      .sort(byDepthPreference(w.football?.teams[name]?.depth?.[position] ?? []));
    return {
      position,
      players,
      target: want[i],
      gap: Math.max(0, want[i] - players.filter((p) => p.year < 3).length),
      starter: players.find((p) => !p.redshirt),
    };
  });
}
export function evaluation(w: World, p: Recruit, name = w.user) {
  const skill = P.staffProfile(w, name).recruiting,
    noise =
      (seeded(w.seed + ':evaluation:' + p.id + ':' + name)() - 0.5) * Math.max(3, 22 - skill / 5);
  return {
    potential: Math.max(
      RT.overall(p.position, p.ratings),
      Math.min(99, Math.round(p.potential + noise)),
    ),
    uncertainty: Math.round(Math.max(3, 14 - skill / 8)),
    confidence: skill >= 85 ? 'High' : skill >= 65 ? 'Moderate' : 'Limited',
  };
}
const depthCache = new WeakMap<World, Map<string, ReturnType<typeof depth>>>();
function positionGap(w: World, position: string, name: string) {
  let cache = depthCache.get(w);
  if (!cache) {
    cache = new Map();
    depthCache.set(w, cache);
  }
  const key = w.year + ':' + w.phase + ':' + name;
  let d = cache.get(key);
  if (!d) {
    d = depth(w, name);
    cache.set(key, d);
  }
  return d.find((d) => d.position === position)!.gap;
}
/**
 * What an elite prospect at a position is worth beyond his rating: the top starter's share of
 * wins (STARTER_WEIGHTS) against an average starter's, for prospects good enough to start early.
 * A blue-chip quarterback is the prize schools fight hardest for.
 */
export function positionPremium(p: Pick<Recruit, 'position' | 'rating'>) {
  return (
    Math.max(0, (STARTER_WEIGHTS[p.position]?.[0] ?? 1.6) - 1.6) * Math.max(0, p.rating - 80) * 0.08
  );
}
export function cpuValue(w: World, p: Recruit, name: string) {
  const style = strategy(w, name),
    estimate = evaluation(w, p, name),
    gap = positionGap(w, p.position, name),
    geo = X.recruitingContext(w, p, name).geo.score * 0.1;
  return (
    p.rating * (style === 'contender' ? 0.9 : 0.55) +
    estimate.potential * (style === 'builder' ? 0.35 : 0.1) +
    gap * 5 +
    geo +
    positionPremium(p) +
    (schemeFit(w, p, name).score - 70) * 0.12 +
    (style === 'value' ? Math.max(0, 80 - p.rating) * 0.2 : 0)
  );
}
/**
 * The most cpuValue can be without its costly terms: the evaluation at its widest error (11),
 * scheme fit at 100, and geography at 100 unless the caller passes its (cheap, cached) score.
 * The small margin absorbs rounding.
 */
export function cpuValueCeiling(w: World, p: Recruit, name: string, geo = 100) {
  return cpuCeilingAt(w, name, p.position)(p, geo);
}
/** cpuValueCeiling for one school and position, with the school's style and need looked up once
 * for a pass over hundreds of prospects. A caller that has the school's evaluation of the
 * prospect passes its potential for a tighter ceiling. */
export function cpuCeilingAt(w: World, name: string, position: string) {
  const style = strategy(w, name),
    gap = positionGap(w, position, name);
  return (
    p: Recruit,
    geo = 100,
    potential = Math.max(
      RT.overall(p.position, p.ratings),
      Math.min(99, Math.round(p.potential + 11)),
    ),
  ) => {
    return (
      p.rating * (style === 'contender' ? 0.9 : 0.55) +
      potential * (style === 'builder' ? 0.35 : 0.1) +
      gap * 5 +
      geo * 0.1 +
      positionPremium(p) +
      30 * 0.12 +
      (style === 'value' ? Math.max(0, 80 - p.rating) * 0.2 : 0) +
      1e-6
    );
  };
}
export function gameRevenues(w: World, name = w.user, offset = 0) {
  const media = TV.annualPayout(w, name, offset),
    // A neutral-site game's gate is split between the two schools.
    games = w.season.games
      .filter((g) => g.home === name || (g.neutral && g.away === name))
      .sort((a, b) => a.week - b.week),
    weights = games.map((g) => TV.mediaInventory(w).find((r) => r.game.id === g.id)?.viewers || 1),
    total = weights.reduce((n, x) => n + x, 0);
  let allocated = 0;
  return games.map((g, i) => {
    const full = X.gateRevenue(w, g, offset > 0),
      share = g.neutral ? 0.5 : 1,
      gate = {
        ...full,
        tickets: Math.round(full.tickets * share),
        extras: Math.round(full.extras * share),
      },
      tv = i === games.length - 1 ? media - allocated : Math.round((media * weights[i]) / total);
    allocated += tv;
    return {
      ...gate,
      game: g,
      booked: offset === 0 && g.gate?.signature === X.gateSignature(g),
      media: tv,
      total: gate.tickets + gate.extras + tv,
    };
  });
}
/**
 * Player pay comes from two places, as under the House settlement: revenue sharing paid by
 * the school (s.nil, capped at $20.5M a year) and outside NIL from boosters, which never
 * passes through the athletics budget's own revenue. Big Power brands raise the most, so their
 * total football pay runs about $20–35M; Group of Five and FCS programs far less.
 */
/** The league's revenue sharing cap, a league rule ($20.5M unless the league picks another). */
export const revenueShareCap = (w: World) => LR.revenueCap(w.settings);
/** Share of a basketball team's NIL budget the school pays as revenue sharing, in percent; the
 * rest comes from boosters and collectives. It counts against the same cap as football. */
export const HOOPS_SCHOOL_SHARE = 30;
/** Revenue sharing the school pays its basketball players, which counts toward the one cap. */
export function hoopsShare(w: World, name: string) {
  const nil = HOOPS_SPORTS.reduce((n, k) => n + (w.hoops?.[k]?.programs[name]?.nil ?? 0), 0);
  return Math.round((nil * HOOPS_SCHOOL_SHARE) / 100 / 5000) * 5000;
}
/** The most football revenue sharing can be: the cap less what basketball uses. */
export const shareRoom = (w: World, name: string) =>
  Math.max(0, revenueShareCap(w) - hoopsShare(w, name));
/**
 * Booster NIL a year. The size of a program's football business (its real football revenue) sets
 * how deep its collective runs, and winning moves it: a program winning like a contender raises
 * up to half again as much, a losing one well under. The biggest football brands pull far away
 * from everyone else, the way real collectives do: about $25-30M at the top, a few million for a
 * middling power program, and little in the Group of Five.
 */
export function boosterAmount(
  tier: string | undefined,
  revenue: number | null | undefined,
  recent: number,
) {
  const fr = (revenue ?? (tier === 'power' ? 60e6 : 15e6)) / 1e6,
    winning = DM.pow(Math.max(0.3, recent / 78), 1.5),
    raw =
      tier === 'fcs'
        ? 100000 + Math.max(0, recent - 40) * 10000
        : tier === 'power'
          ? Math.max(500000, (0.16 * fr - 3) * 1e6) * winning
          : Math.max(200000, (0.08 * fr - 1.5) * 1e6) * winning;
  return Math.round(raw / 5000) * 5000;
}
/** Outside NIL a school's boosters raise each year, plus any collective its school tree adds. */
export function collectiveIncome(w: World, name: string) {
  const s = schoolOf(w, name);
  return (
    boosterAmount(
      isFcsNow(w, name) ? 'fcs' : conferenceOf(w, name)?.tier,
      schoolFact(name)?.footballRevenue,
      s.attributes.recentSuccess ?? s.attributes.coaching,
    ) + TREE.collective(w, name)
  );
}
const offseason = (w: World) =>
  ['departures', 'transfers', 'development', 'final', 'review'].includes(w.phase);
/**
 * The season the books are open for, as an offset from this year: this season until its money is
 * settled, then next season. Every screen that shows a season's books starts from it, so after a
 * season settles they show the deal and the conference the school plays the coming season in.
 */
export const openBooks = (w: World) => (w.season.mediaSettlement?.year === w.year ? 1 : 0);
export function finance(w: World, name = w.user, offset = 0) {
  const s = schoolOf(w, name),
    year = w.year + offset,
    games = gameRevenues(w, name, offset),
    sold = games.reduce((n, g) => n + g.attendance, 0),
    tickets = games.reduce((n, g) => n + g.tickets, 0),
    extras = games.reduce((n, g) => n + g.extras, 0);
  const media = TV.annualPayout(w, name, offset);
  const fcs = isFcsNow(w, name),
    support = s.program?.support || 0,
    // Giving climbs steeply with a program's brand: the biggest boosters give at the biggest names.
    donations = Math.round(
      s.attributes.appeal *
        90000 *
        DM.pow(s.attributes.appeal / 80, 2.5) *
        FANS.donationFactor(w, name) *
        TREE.donationBonus(w, name) *
        (fcs ? FCS_MONEY.donations : 1),
    ),
    collective = collectiveIncome(w, name),
    sponsor = s.sponsor && s.sponsor.end > year ? s.sponsor.annual : 0;
  const salary =
    roster(w, name).reduce((n, p) => n + (p.end > year ? p.salary : 0), 0) +
    (offset > 0 && w.phase !== 'review'
      ? w.recruits
          .filter((p) => p.commitment === name)
          .reduce((n, p) => {
            const o = p.offers.find((o) => o.school === name);
            return n + (o && w.year + 1 + o.years > year ? o.amount : 0);
          }, 0)
      : 0);
  const staff = staffCosts(w, name, year),
    upkeep = TREE.has(w, name, 'lean-upkeep') ? 0.7 : 1,
    coreOperations =
      (fcs ? FCS_MONEY.operations : 8000000) +
      V.upkeep(s.venue, upkeep < 1) +
      Math.round(Math.max(0, s.attributes.facilities - 50) * 45000 * upkeep) +
      staff.strength +
      staff.support,
    coach = (s.coach.end > year ? s.coach.salary : 0) + staff.coordinators,
    // Guarantee games: an FBS host pays its FCS visitor; the check is the visitor's income.
    legacyGuarantees = standardGuaranteeChecks(w, name, year),
    signedFootball = schedulePayments(w, name, year, 'football'),
    signedBasketball = schedulePayments(w, name, year, 'mbb'),
    guarantees = {
      paid: legacyGuarantees.paid + signedFootball.paid + signedBasketball.paid,
      received: legacyGuarantees.received + signedFootball.received + signedBasketball.received,
    },
    postedGuarantees = signedFootball.postedNet + signedBasketball.postedNet,
    // Basketball's books against its plan (see hoops/program.ts): the plan already sits inside
    // the athletics allocation, so only the difference reaches the school.
    basketball = HPRO.unpaidDelta(w.hoops, name),
    // the season's books already grew the endowment once it settled, so count that year once
    endowment = TR.payout(s, offset - (offseason(w) ? 1 : 0)),
    // and already paid down the loans, so next season's payment is the next one due
    loanPayments = TR.paymentsDue(s, offseason(w) ? Math.max(0, offset - 1) : offset),
    income = Math.round(
      tickets +
        extras +
        media +
        donations +
        sponsor +
        support +
        collective +
        guarantees.received +
        basketball +
        endowment,
    ),
    costs = P.economicCosts(w, s, income, coreOperations, salary, coach),
    operations =
      coreOperations +
      costs.athletics +
      costs.reserveDistribution +
      costs.debtService +
      guarantees.paid,
    spending = Math.round(salary + operations + coach + loanPayments);
  return {
    ...costs,
    support,
    coreOperations,
    year,
    tickets,
    extras,
    attendance: games.length ? Math.round(sold / games.length) : 0,
    /** Fans who wanted a seat at an average home game, sold or turned away. */
    wanted: games.length
      ? Math.round((sold + games.reduce((n, g) => n + g.turnedAway, 0)) / games.length)
      : 0,
    occupancy: games.length ? sold / games.reduce((n, g) => n + g.capacity, 0) : 0,
    media,
    donations,
    collective,
    basketball,
    endowment,
    loanPayments,
    sponsor,
    legacyGuarantees,
    signedBasketball,
    postedGuarantees,
    guaranteeReceived: guarantees.received,
    guaranteePaid: guarantees.paid,
    salary,
    operations,
    coach,
    income,
    spending,
    net: income - spending,
    closing: s.cash + income - spending - postedGuarantees,
    unfunded: Math.max(0, salary - s.nil - collective),
  };
}
/**
 * The department's books by sport for the season: football, each basketball team (its last
 * closed season, or its plan before the first one closes) and the department-wide lines that
 * belong to no one sport. The whole-department total is the school's own budget.
 */
export function departmentBudget(w: World, name = w.user) {
  const f = finance(w, name),
    cols: { key: string; label: string; income: number; costs: number; pay: number }[] = [
      {
        key: 'football',
        label: 'Football',
        income: f.tickets + f.extras + f.media + f.guaranteeReceived - f.signedBasketball.received,
        costs: f.coreOperations + f.coach + f.guaranteePaid - f.signedBasketball.paid,
        pay: f.salary,
      },
    ];
  for (const k of HOOPS_SPORTS) {
    const prog = w.hoops?.[k]?.programs[name];
    if (!prog) continue;
    const m = prog.money?.[0],
      base = prog.base;
    cols.push({
      key: k,
      label: SPORT_LABEL[k],
      income:
        (m ? m.rev + m.units + m.tv - (m.guarantees?.received ?? 0) : (base?.rev ?? 0)) +
        f.signedBasketball.received,
      costs: (m ? m.exp - (m.guarantees?.paid ?? 0) : (base?.exp ?? 0)) + f.signedBasketball.paid,
      pay: m ? m.pay : (prog.nil ?? 0),
    });
  }
  cols.push({
    key: 'department',
    label: 'Department',
    income:
      f.income -
      cols[0].income -
      f.signedBasketball.received -
      // basketball's own books sit in its columns; only the difference reached the school
      f.basketball,
    costs: f.spending - f.salary - cols[0].costs - f.signedBasketball.paid,
    pay: 0,
  });
  return {
    cols: cols.map((c) => ({ ...c, net: c.income - c.costs - c.pay })),
    net: f.net,
    capUsed: schoolOf(w, name).nil + hoopsShare(w, name),
  };
}
/** The next three seasons' books, with loan payments, the endowment payout and the cash left
 * at the end of each season. */
export function budgetOutlook(w: World, name = w.user) {
  let cash = schoolOf(w, name).cash;
  return [0, 1, 2].map((offset) => {
    const f = finance(w, name, offset);
    cash += f.net - f.postedGuarantees;
    return {
      year: f.year,
      income: f.income - f.endowment,
      endowment: f.endowment,
      costs: f.spending - f.loanPayments,
      loanPayments: f.loanPayments,
      net: f.net,
      closing: cash,
    };
  });
}
/**
 * Guarantee checks for this season's FBS vs FCS games: a Power conference host pays $650,000
 * and any other FBS host $375,000, in line with recent contracts.
 */
export function guaranteeChecks(w: World, name: string) {
  const base = standardGuaranteeChecks(w, name, w.year),
    signed = schedulePayments(w, name, w.year, 'football');
  return { paid: base.paid + signed.paid, received: base.received + signed.received };
}
function standardGuaranteeChecks(w: World, name: string, year: number) {
  let paid = 0,
    received = 0;
  for (const g of w.season.games) {
    if (g.home !== name && g.away !== name) continue;
    // Explicit terms replace the automatic FCS check, including a signed zero-dollar game.
    if (
      year === w.year &&
      g.scheduleInviteId &&
      w.scheduleInvites?.some(
        (i) =>
          i.id === g.scheduleInviteId &&
          i.status === 'accepted' &&
          i.legs.some((l) => l.year === w.year && !l.voidReason),
      )
    )
      continue;
    if (
      year !== w.year &&
      w.scheduleInvites?.some(
        (i) =>
          i.sport === 'football' &&
          i.status === 'accepted' &&
          i.legs.some(
            (l) =>
              l.year === year &&
              !l.voidReason &&
              [l.home, l.away].includes(g.home) &&
              [l.home, l.away].includes(g.away),
          ),
      )
    )
      continue;
    const home = divisionOf(w, g.home),
      away = divisionOf(w, g.away);
    if (home === away) continue;
    const host = home === 'FBS' ? g.home : g.away,
      check = conferenceOf(w, host)?.tier === 'power' ? 650000 : 375000;
    if (host === name) paid += check;
    else received += check;
  }
  return { paid, received };
}
export function financialBidRoom(w: World, name: string, offset: number) {
  const s = schoolOf(w, name);
  return memo(s, 'bid-room:' + offset, () => bidRoom(w, s, offset));
}
function bidRoom(w: World, s: School, offset: number) {
  const name = s.name,
    room = futureBudget(w, name, offset);
  if (s.cash >= 0) return room;
  const f = finance(w, name),
    ceiling = Math.max(0, f.income - f.operations - f.coach);
  return Math.min(room, ceiling - (s.nil - room));
}
/** Buildings other than the stadium; the stadium is built zone by zone (venue.ts). */
export type ProjectKind = 'training' | 'strength' | 'academic';
export const PROJECT_KINDS: ProjectKind[] = ['training', 'strength', 'academic'];
export const PROJECT_LABELS: Record<ProjectKind, string> = {
  training: 'Training facilities',
  strength: 'Strength and nutrition facility',
  academic: 'Academic support center',
};
export const projectKind = (kind: unknown): ProjectKind =>
  PROJECT_KINDS.includes(kind as ProjectKind) ? (kind as ProjectKind) : 'training';
/** Whether a school can start this kind of project now. */
export function projectAvailable(w: World, kind: ProjectKind, name = w.user) {
  const s = schoolOf(w, name);
  if (s.project) return 'A facility project is already in progress.';
  if (kind === 'strength' && (s.strength ?? 0) >= 3)
    return 'Your strength and nutrition facility is complete.';
  if (kind === 'academic' && (s.attributes.academics ?? 0) >= 97)
    return 'Academic support is already at its peak.';
  return null;
}
export function projectQuote(w: World, kind: ProjectKind, name = w.user) {
  const q = baseQuote(w, kind, name),
    fast = TREE.has(w, name, 'design-build'),
    cheap = TREE.has(w, name, 'capital-campaign');
  return {
    ...q,
    cost: cheap ? Math.round(q.cost * 0.8) : q.cost,
    finish: fast ? Math.max(w.year + 1, q.finish - 1) : q.finish,
    maintenance:
      TREE.has(w, name, 'lean-upkeep') && kind === 'training'
        ? Math.round(q.maintenance * 0.7)
        : q.maintenance,
  };
}
/**
 * Building projects are priced as shares of the school's operating budget, like the school tree,
 * so the same project is the same effort for a Group of Five or FCS school as for a power
 * program.
 */
export const PROJECT_SHARES = { training: 0.13, strength: 0.1, academic: 0.11 };
const shareOf = (budget: number, share: number) =>
  Math.max(50000, Math.round((budget * share) / 50000) * 50000);
function baseQuote(w: World, kind: ProjectKind, name: string) {
  const s = schoolOf(w, name),
    budget = finance(w, name).recurring;
  if (kind === 'strength') {
    const level = s.strength ?? 0;
    return {
      cost: shareOf(budget, PROJECT_SHARES.strength * (1 + level * 0.5)),
      gain: 1,
      annual: -350000,
      finish: w.year + 1,
      maintenance: 350000,
    };
  }
  if (kind === 'academic') {
    const academics = s.attributes.academics ?? 64;
    return {
      cost: shareOf(budget, PROJECT_SHARES.academic * (1 + Math.max(0, academics - 70) / 40)),
      gain: Math.max(1, Math.min(97 - academics, Math.round((100 - academics) * 0.12))),
      annual: 0,
      finish: w.year + 2,
      maintenance: 0,
    };
  }
  const cost = shareOf(
      budget,
      PROJECT_SHARES.training * (1 + Math.max(0, s.attributes.facilities - 65) / 50),
    ),
    gain = Math.max(
      1,
      Math.round(
        (100 - s.attributes.facilities) * 0.18 * (TREE.has(w, name, 'sports-science') ? 1.5 : 1),
      ),
    );
  return {
    cost,
    gain,
    annual: -gain * 45000,
    finish: w.year + 2,
    maintenance: gain * 45000,
  };
}
/**
 * Yearly facilities wear. New buildings barely age; each season since the last renovation or
 * expansion adds wear, so renovating every several years keeps a program at its level.
 */
export function facilityWear(w: World, name: string) {
  const s = schoolOf(w, name),
    age = s.program?.facilityAge ?? 0;
  return (
    Math.round(
      Math.min(2, 0.4 + age * 0.15) * (TREE.has(w, name, 'landmark-venue') ? 0.5 : 1) * 100,
    ) / 100
  );
}
/**
 * What a point of the development attribute costs a year in performance staff. The staff's yearly
 * effect on development is what it spends beyond the standard staff (which operations already pay
 * for) at this price, so the standard staff holds a program's level, a lean one slips by what it
 * saves and a bigger one builds by what it adds.
 */
const DEVELOPMENT_POINT_COST = 5000000;
/** Yearly development change at a performance staff level, from its cost. */
export const developmentUpkeep = (level: number) =>
  Math.round((SUPPORT_COSTS.performance[level] / DEVELOPMENT_POINT_COST) * 100) / 100;
/** Applies a finished project. Returns true when it completed this year. */
export function completeProject(w: World, s: School) {
  const p = s.project;
  if (!p || p.finish > w.year) return false;
  if (p.kind === 'strength') s.strength = Math.min(3, (s.strength ?? 0) + 1);
  else if (p.kind === 'academic')
    s.attributes.academics = Math.min(97, (s.attributes.academics ?? 64) + (p.gain ?? 4));
  else {
    s.attributes.facilities = Math.min(100, s.attributes.facilities + (p.gain ?? 6));
    s.attributes.development = Math.min(
      100,
      s.attributes.development + Math.max(1, Math.round((p.gain ?? 6) / 2)),
    );
  }
  if (p.kind === 'training') s.program!.facilityAge = 0;
  s.project = null;
  return true;
}
export function invitation(w: World, name: string, c: Conference) {
  const a = C.membershipAssessment(w, name, c);
  return {
    eligible: a.eligible,
    score: Math.round(a.score),
    reason: a.reason,
    exitFee: a.preview.exitFee,
  };
}
export function archive(w: World, p: Player, reason: Alumni['reason'], draft?: number) {
  w.alumni ??= [];
  w.alumni.unshift({
    specialty: P.playerIdentity(w, p).specialty,
    tendency: P.playerIdentity(w, p).tendency,
    id: p.id,
    name: p.name,
    position: p.position,
    state: p.state,
    school: p.school,
    year: w.year,
    reason,
    ability: p.ability,
    seasons: p.played + (reason === 'Cut' || p.redshirt ? 0 : 1),
    redshirted: p.redshirted || p.redshirt,
    ...(draft ? { draft } : {}),
  });
  w.alumni = w.alumni.filter((x) => x.year >= w.year - 9).slice(0, 12000);
}
export function initialize(w: World) {
  initializePhysicals(w);
  initializeStatistics(w);
  initializeSchemes(w);
  P.initializeProgram(w);
  initializeCoaching(w);
  TV.initializeMedia(w);
  FANS.initializeFans(w);
  TREE.initializeTrees(w);
  C.initializeConferences(w);
  initializeAgendas(w);
  for (const s of w.schools) s.attributes = R.schoolAttributes(s);
  w.settings ??= {
    delegate: false,
    rules: { conferenceGames: 8, baseYear: w.year },
  };
  w.alumni ??= [];
  w.events ??= [];
  w.lineage ??= { parent: null, created: w.createdAt };
  return w;
}
export function recordAction(w: World, type: string) {
  w.events ??= [];
  w.events.push({ revision: w.revision + 1, year: w.year, week: w.week, phase: w.phase, type });
  w.events = w.events.slice(-500);
}
// Delegated offers only add the user's bids, so bid room and school fit hold for the pass.
export function delegateOffers(w: World, transfer = false) {
  return memoScope(() => placeDelegateOffers(w, transfer));
}
function placeDelegateOffers(w: World, transfer: boolean) {
  const pool = transfer ? w.transfers : w.recruits,
    b = budget(w),
    slots = Math.max(0, transfer ? portalRoom(w, w.user) : b.spots);
  let available = Math.max(0, Math.min(b.available, financialBidRoom(w, w.user, 0))),
    count = 0;
  const gaps = depth(w).filter((d) => d.gap > 0),
    needed = Math.max(
      1,
      gaps.reduce((n, d) => n + d.gap, 0),
    );
  for (const d of gaps) {
    for (let k = 0; k < d.gap && count < slots; k++) {
      const annualCap =
        Math.floor(
          Math.min(
            (available / Math.max(1, Math.min(slots - count, needed - count))) * 1.35,
            schoolOf(w).nil / 18,
          ) / 5000,
        ) * 5000;
      if (annualCap < 5000) break;
      const candidates = pool
        .filter(
          (p) =>
            p.status === 'open' &&
            p.position === d.position &&
            !p.offers.some((o) => o.school === w.user),
        )
        .map((p) => {
          const years = Math.min(
              p.player ? 5 - p.player.year : 3,
              p.preferences.duration === 'security' ? 3 : 1,
            ),
            // the staff sees the bids on the board, and offers enough to lead them: an offer it
            // can't afford at market is left for the player, never sent in below it
            top = Math.max(0, ...p.offers.map((o) => o.amount)),
            market = top || Math.max(25000, DM.pow(p.rating / 100, 4) * 500000),
            amount = Math.ceil(Math.max(25000, market * (top ? 1.08 : 1)) / 5000) * 5000,
            own = R.fitBreakdown(w, p, { school: w.user, amount, years }).score,
            rival = p.offers.length
              ? Math.max(...p.offers.map((o) => R.fitBreakdown(w, p, o).score))
              : -Infinity;
          return { p, amount, years, leads: own > rival, value: cpuValue(w, p, w.user) };
        })
        .filter(
          (x) =>
            x.leads &&
            x.amount <= annualCap &&
            Array.from({ length: x.years }, (_, i) => financialBidRoom(w, w.user, i)).every(
              (v) => v >= x.amount,
            ),
        )
        .sort((a, b) => b.value - a.value || DM.byText(a.p.id, b.p.id));
      const choice = candidates[0];
      if (!choice) break;
      choice.p.offers.push({ school: w.user, amount: choice.amount, years: choice.years });
      if (!w.board.includes(choice.p.id)) w.board.push(choice.p.id);
      available -= choice.amount;
      count++;
    }
  }
  return count;
}
