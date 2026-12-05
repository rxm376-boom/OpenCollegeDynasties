// Building onto a school's venues, for both sports with one set of rules: which venue a school
// has, the terms its school tree gives it, what a build costs and how it is paid for, opening it,
// and how CPU and staff-run schools choose what to build. The venue model itself is venue.ts.
import type { World, Action, School } from './engine';
import * as E from './engine';
import * as V from './venue';
import * as M from './management';
import * as TR from './treasury';
import * as TREE from './school-tree';
import * as X from './matchups';
import * as PRO from './hoops/program';
import * as HTREE from './hoops/tree';
import { hoopsSports, hoopsUser, onFootballBudget } from './hoops/index';
import type { HSchoolState, HSportState } from './hoops/types';

export type VenueSport = V.VenueSport;

/** The basketball season a build is dated in. */
const hoopsYear = (w: World) => Math.max(...hoopsSports(w).map((sp) => w.hoops![sp]!.year));
export const yearOf = (w: World, sport: VenueSport) =>
  sport === 'football' ? w.year : hoopsYear(w);
/** Whether the school has this venue in this dynasty. */
export function hasVenue(w: World, sport: VenueSport, school: string) {
  if (sport === 'football') return w.schools.some((s) => s.name === school);
  return !!w.hoops && hoopsSports(w).some((sp) => w.hoops![sp]?.programs[school]);
}
function hoopsState(w: World, school: string): HSchoolState {
  return PRO.schoolState(w.hoops!, school, onFootballBudget(w, school));
}
/** The venue as it stands, without setting up a basketball school that has none yet. */
export function peekVenue(w: World, sport: VenueSport, school: string): V.Venue | null {
  if (sport === 'football') return w.schools.find((s) => s.name === school)?.venue ?? null;
  return w.hoops?.schools.find((x) => x.name === school)?.venue ?? null;
}
/** The venue to read: a basketball school with no state yet reads the arena it starts with. */
export function venueOf(w: World, sport: VenueSport, school: string): V.Venue {
  return peekVenue(w, sport, school) ?? PRO.startOf(school);
}
/** The venue to build on, set up for a basketball school that has none yet. */
function ownVenue(w: World, sport: VenueSport, school: string): V.Venue {
  return sport === 'football' ? E.schoolOf(w, school).venue : hoopsState(w, school).venue;
}
/** What the school tree does for a build: football's nodes, or basketball's (which include the
 * football nodes they mirror when basketball shares the school budget). */
export function terms(w: World, sport: VenueSport, school: string): V.Terms {
  if (sport === 'football')
    return {
      budget: M.finance(w, school).recurring,
      sooner: TREE.has(w, school, 'design-build'),
      cheaper: TREE.has(w, school, 'capital-campaign'),
      lean: TREE.has(w, school, 'lean-upkeep'),
      premiumNode: TREE.has(w, school, 'premium-seating'),
    };
  const h = w.hoops;
  return {
    budget: HTREE.budgetOf(school),
    sooner: HTREE.projectSooner(h, school),
    cheaper: HTREE.projectCostFactor(h, school) < 1,
    lean: HTREE.upkeepFactor(h, school) < 1,
    premiumNode: HTREE.has(h, school, 'h-premium-seating'),
  };
}
/** A season of home games at the venue now, for what a piece is worth. */
export function gameDays(w: World, sport: VenueSport, school: string): V.GameDays {
  const v = venueOf(w, sport, school),
    t = terms(w, sport, school);
  if (sport === 'football') {
    const s = E.schoolOf(w, school),
      f = M.finance(w, school),
      games = Math.max(5, w.season.games.filter((g) => g.home === school && !g.neutral).length),
      home = (offset: number) =>
        M.gameRevenues(w, school, offset).filter((g) => g.game.home === school && !g.game.neutral),
      played = home(0).filter((g) => g.booked),
      // the home games played so far, or before the first one, the schedule's forecast
      each = (played.length ? played : home(1)).map((g) => g.attendance + g.turnedAway);
    const sold = f.attendance || Math.round(V.builtSeats(v) * 0.85);
    return {
      games,
      sold,
      wanted: f.attendance ? f.wanted : sold,
      each,
      perFan: s.ticket + X.EXTRAS + V.spendPerFan(v),
      budget: t.budget,
    };
  }
  const sp = hoopsSports(w)[0],
    st = w.hoops![sp]!,
    prog = st.programs[school],
    gate = PRO.homeGate(w.hoops, st, school),
    wanted = prog ? PRO.wanted(prog, 50, false, v, school) : V.builtSeats(v) * 0.7;
  return {
    games: PRO.HOME_GAMES,
    sold: gate.games ? gate.avg : Math.min(V.builtSeats(v), wanted),
    wanted: gate.games ? gate.avg + gate.turnedAway : wanted,
    perFan: PRO.ticketValue(school) * (prog?.ticket ?? 1) + V.spendPerFan(v),
    budget: t.budget,
  };
}
export type Plan = V.Quote & {
  label: string;
  /** Yearly value once open, after upkeep, the gate lost while it is built, and the seasons it
   * takes to pay back both. */
  worth: number;
  lost: number;
  /** What a donor campaign would cover, where the school can run one (0 where it can't). */
  donors: number;
  /** Seasons to pay back the school's own share: with a donor campaign where there can be one. */
  payback: number | null;
};
/** Seasons a build takes to pay back what the school puts in and the gate it loses. */
export const paybackOf = (worth: number, owed: number, lost: number) =>
  worth > 0 ? Math.ceil((owed + lost) / worth) : null;
/** Every piece the school can build next, priced and valued. */
export function plans(w: World, sport: VenueSport, school: string): Plan[] {
  const v = venueOf(w, sport, school),
    t = terms(w, sport, school),
    g = gameDays(w, sport, school),
    // a school on the school budget can ask its boosters to carry part of a build
    share =
      sport === 'football' || onFootballBudget(w, school)
        ? TR.campaignShare(fanLevel(E.schoolOf(w, school)))
        : 0;
  return V.options(v, yearOf(w, sport), t).map((q) => {
    const worth = V.worth(v, q, g),
      // the gate lost to closed seats while it is built is part of what it costs
      lost = V.closedLoss(v, q, g),
      donors = Math.round((q.cost * share) / 100);
    return {
      ...q,
      label: V.pieceLabel(sport, q.slot, q.piece),
      worth,
      lost,
      donors,
      payback: paybackOf(worth, q.cost - donors, lost),
    };
  });
}
export function plan(w: World, sport: VenueSport, school: string, slot: V.Slot, piece: V.Piece) {
  const p = plans(w, sport, school).find((x) => x.slot === slot && x.piece === piece);
  if (!p) throw Error('That part of the venue can’t be built.');
  return p;
}

const fanLevel = (s: School) => s.audience?.fanSupport ?? s.attributes.appeal;

/**
 * Starts a build the player chose. On the school budget it is paid from School Funds, and a
 * donor campaign or a loan can carry it; a basketball-only school pays from department cash.
 */
export function build(w: World, a: Action) {
  const sport: VenueSport = a.sport === 'basketball' ? 'basketball' : 'football',
    school = sport === 'football' ? w.user : hoopsUser(w);
  if (sport === 'basketball' && w.commissioner)
    throw Error('Member schools run their own programs.');
  if (!hasVenue(w, sport, school)) throw Error('Your school has no ' + V.VENUE_NAME[sport] + '.');
  const slot = a.slot as V.Slot,
    piece = a.piece as V.Piece;
  if (!V.isZone(slot) && !V.isWide(slot)) throw Error('Pick a part of the venue.');
  const p = plan(w, sport, school, slot, piece);
  if (p.blocked) throw Error(p.blocked);
  const v = ownVenue(w, sport, school),
    label = V.VENUE_NAME[sport] + ' ' + p.label.toLowerCase();
  if (sport === 'football' || onFootballBudget(w, school)) {
    const s = E.schoolOf(w, school),
      campaign = a.campaign === true,
      share = campaign ? TR.campaignShare(fanLevel(s)) : 0,
      donors = Math.round((p.cost * share) / 100),
      owed = p.cost - donors,
      loanYears = Number(a.loanYears) || 0;
    if (loanYears) {
      const amount = Math.ceil(owed / 1000000) * 1000000;
      TR.borrow(s, {
        amount,
        years: loanYears,
        year: w.year,
        label,
        limit: TR.loanLimit(M.finance(w, school).income),
        power: E.conferenceOf(w, school)?.tier === 'power',
      });
      E.logLedger(s, w.year, 'Loan for ' + label.toLowerCase(), amount);
    } else if (s.cash < owed) throw Error('The school doesn’t have the cash for this build.');
    E.logLedger(s, w.year, label, -owed);
    V.start(v, p, donors, campaign);
    if (campaign)
      E.news(
        w,
        'Donor campaign launched',
        `Boosters are covering ${share}% of the ${label.toLowerCase()} (${E.money(donors)}). It opens before the ${p.finish + 1} season.`,
      );
    return;
  }
  const st = hoopsState(w, school);
  if ((st.cash ?? 0) < p.cost) throw Error('Your department doesn’t have the cash for this build.');
  st.cash = (st.cash ?? 0) - p.cost;
  st.ledger = [{ year: yearOf(w, sport), label, amount: -p.cost }, ...(st.ledger || [])].slice(
    0,
    40,
  );
  V.start(v, p);
}

/**
 * Opens a finished build and applies what it does for the school: football's facilities grade and
 * fan support, or basketball's fans. Returns what opened.
 */
export function openFootball(w: World, s: School) {
  const due = s.venue.build;
  if (!due || due.finish > w.year) return null;
  const lift = V.openingLift(s.venue, due),
    what = V.added(s.venue, due.slot, due.piece, due.level),
    b = Object.assign(V.open(s.venue, w.year)!, { what });
  s.attributes.facilities = Math.min(100, s.attributes.facilities + lift.facilities);
  if (s.audience) s.audience.fanSupport = Math.min(100, s.audience.fanSupport + lift.fans);
  return b;
}

/**
 * A CPU or staff-run school's venue choice: the piece that pays back fastest, if it pays back
 * within half the seasons it lasts and the school can spare the money above its reserve. A
 * booster ask for the venue stretches that by a third.
 */
export function cpuBuild(
  w: World,
  sport: VenueSport,
  school: string,
  cash: number,
  reserve: number,
  asked = false,
) {
  if (venueOf(w, sport, school).build) return null;
  const best = plans(w, sport, school)
    // a school wants a piece back within the first half of the seasons it lasts; a booster ask
    // for the venue stretches its patience by a third
    .filter(
      (p) =>
        !p.blocked &&
        p.payback !== null &&
        p.payback <= (V.LIFE[p.piece] / 2) * (asked ? 4 / 3 : 1),
    )
    .sort((a, b) => a.payback! - b.payback! || a.cost - b.cost)[0];
  if (!best || cash < best.cost - best.donors + reserve) return null;
  V.start(ownVenue(w, sport, school), best, best.donors || undefined, best.donors > 0);
  return { ...best, cost: best.cost - best.donors };
}

/**
 * Once a basketball season is over, every staff-run program weighs a build for its arena: from
 * School Funds above the school's reserve on the school budget, or from department cash above a
 * quarter of a season's revenue on its own books.
 */
export function cpuHoops(w: World, programs: string[], human: (t: string) => boolean) {
  for (const t of programs) {
    if (human(t)) continue;
    if (onFootballBudget(w, t)) {
      const s = E.schoolOf(w, t);
      const b = cpuBuild(w, 'basketball', t, s.cash, E.treeReserve(w, t) * 2);
      if (b) E.logLedger(s, w.year, V.VENUE_NAME.basketball + ' ' + b.label.toLowerCase(), -b.cost);
    } else {
      // a department on its own books has cash once it has a state of its own
      const st = w.hoops!.schools.find((x) => x.name === t);
      if (!st) continue;
      const b = cpuBuild(w, 'basketball', t, st.cash ?? 0, HTREE.budgetOf(t) / 4);
      if (b) {
        st.cash = (st.cash ?? 0) - b.cost;
        st.ledger = [
          {
            year: yearOf(w, 'basketball'),
            label: V.VENUE_NAME.basketball + ' ' + b.label.toLowerCase(),
            amount: -b.cost,
          },
          ...(st.ledger || []),
        ].slice(0, 40);
      }
    }
  }
}

/**
 * A staff-run basketball program's ticket price for the new season, weighed as football's staff
 * weigh theirs: the best season of gate, less the fans a price drives off.
 */
export function staffHoopsPrice(w: World, s: HSportState, t: string) {
  const prog = s.programs[t];
  if (!prog) return;
  const v = venueOf(w, 'basketball', t),
    value = PRO.ticketValue(t),
    season = (price: number, fans = prog.fans) => {
      const at = { ...prog, ticket: price, fans },
        sold = Math.min(V.seats(v), PRO.wanted(at, 50, false, v, t));
      return PRO.HOME_GAMES * sold * (value * price + V.spendPerFan(v));
    },
    now = prog.ticket ?? 1;
  prog.ticket = V.staffPrice(
    [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4].map((price) => ({ price, ratio: price })),
    season,
    Math.max(0, season(now) - season(now, prog.fans - 1)),
  );
}
