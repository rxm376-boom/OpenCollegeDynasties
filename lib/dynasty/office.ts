// The conference office in commissioner mode: the treasury, support for member schools, member
// satisfaction, conference health, member votes and the rulebook. Only the conference a
// commissioner runs has an office; every other conference keeps its plain CPU governance.
import type { World, Conference, Action, School } from './engine';
import { newsId } from './engine';
import { schoolOf, power, money, seeded, conferenceOf, isRivalry, winProbability } from './engine';
import * as TV from './media';
import * as M from './management';
import * as MK from './market';
import * as PS from './postseason';
import * as ERA from './era';
import * as COMM from './commissioner';
import * as C from './conferences';
import * as REL from './relations';
import type { HConference } from './hoops/types';
import * as DM from './det-math';
import { isFcsTier } from './divisions';
import { campusMiles } from './matchups';
import * as CAL from './calendar';

/** Decision areas a commissioner can hand to a member vote or decide alone. */
export type Area =
  | 'membership'
  | 'revenue'
  | 'title'
  | 'games'
  | 'tv'
  | 'bowls'
  | 'treasury'
  | 'policies';
export const AREAS: { key: Area; label: string; detail: string; threshold: number }[] = [
  {
    key: 'membership',
    label: 'Membership',
    detail: 'Approving applications, inviting schools and removing members',
    threshold: 0.75,
  },
  {
    key: 'revenue',
    label: 'Revenue split',
    detail: 'TV payout weights, the office share and need-based sharing',
    threshold: 2 / 3,
  },
  {
    key: 'title',
    label: 'Title game format',
    detail: 'Football title games and basketball tournaments',
    threshold: 2 / 3,
  },
  {
    key: 'games',
    label: 'Conference schedule',
    detail: 'Conference game counts and divisions, in both sports',
    threshold: 2 / 3,
  },
  { key: 'tv', label: 'TV agreement', detail: 'Choosing the media deal', threshold: 0.5 },
  {
    key: 'bowls',
    label: 'Bowl tie-ins',
    detail: 'Which bowls the conference sends teams to',
    threshold: 0.5,
  },
  {
    key: 'treasury',
    label: 'Treasury spending',
    detail: 'Grants, loans and shared services',
    threshold: 0.5,
  },
  {
    key: 'policies',
    label: 'Policies',
    detail: 'Membership priorities and other conference policies',
    threshold: 0.5,
  },
];
export const DEFAULT_VOTES: Record<Area, boolean> = {
  membership: true,
  revenue: true,
  title: true,
  games: true,
  tv: false,
  bowls: false,
  treasury: false,
  policies: false,
};

export type TitleFormat = 'auto' | 'top2' | 'groups' | 'none';
export type TitleSite = 'neutral' | 'host';
export type Grant = {
  year: number;
  school: string;
  kind: 'facilities' | 'recruiting' | 'operations' | 'loan' | 'lobby';
  amount: number;
};
export type Loan = { school: string; balance: number; payment: number; year: number };
export type Ballot = {
  id: string;
  year: number;
  /** The decision area; none for a decision members never vote on (see DECIDED_ALONE). */
  area?: Area;
  title: string;
  yes: string[];
  no: string[];
  passed: boolean;
  /** False when the commissioner decided alone; the tally is how members felt about it. */
  vote: boolean;
};
export type Office = {
  /** Online leagues: steps skipped with nothing to decide since the last decision, shown as a
   * recap when the office next has one (see league.ts). */
  away?: { steps: string[]; shown?: boolean };
  /** Urgent agenda items the commissioner has already had a stop for (see stops.ts). */
  seen?: string[];
  /** Every treasury entry, newest first: the office's books (the last BOOK_SEASONS seasons).
   * `at` is the absolute calendar week it was booked. */
  books?: { year: number; label: string; amount: number; at?: number; day?: number }[];
  /** Share of the TV pool the office keeps for the treasury, 0–0.1. */
  cut: number;
  /** Share of each member's TV payout pooled and paid back by need, 0–0.25. */
  need: number;
  votes: Record<Area, boolean>;
  /** Shared services running now; each is billed once, after the season (see settleOne). */
  services: string[];
  /** Services stopped this season: they ran part of it, so its bill still covers them. */
  stopped?: string[];
  loans: Loan[];
  support: Grant[];
  /** Member satisfaction, 0–100. */
  mood: Record<string, number>;
  /** Schools courted this season. */
  courted: string[];
  ballots: Ballot[];
  health: { year: number; score: number }[];
  title: TitleFormat;
  site: TitleSite;
  /** This year's TV talks: agreed raises and networks that walked away. */
  market?: MK.Market;
  /** The TV deal rises 3% a year instead of paying more up front. */
  escalator?: boolean;
  network?: MK.Network;
  /** Grant of rights end year; 0 or missing when there is none. */
  rights?: number;
  /** Bowls that take the conference's members first. */
  tieIns?: string[];
  tree?: ERA.ConferenceTree;
  era?: ERA.EraSeason[];
  /**
   * Terms promised with invitations and approvals: a signing bonus paid when the school joins,
   * and the conference's share of the entry cost (the school pays the rest).
   */
  bonuses?: {
    school: string;
    amount: number;
    year: number;
    share: EntryShare;
    /** Make-whole: seasons of the incumbents' projected payout loss the treasury covers, and
     * what each member was promised for it, paid exactly when the school joins. */
    cover?: number;
    covered?: Record<string, number>;
  }[];
  /** Revenue guarantees to members courted by other conferences: `amount` more of the TV pool
   * each season for C.MOVE_SEASONS seasons after the offseason (`year`) it was offered, paid by
   * the other members. Promised in the review and kept only if the school stays. */
  retention?: { school: string; amount: number; year: number }[];
};

export const MOOD_START = 60;
/** Mood each member who disagrees loses when the commissioner decides alone. */
export const EXECUTIVE_MOOD_COST = 2;
/** A member's lean on handing one of its votes to the commissioner, before its mood. */
const HANDOVER_LEAN = -1.5;
export const LOBBY_COST = 500000;
export const LOAN_LIMIT = 10000000;
export const LOAN_YEARS = 3;

/** Shared services the office can buy for every member; each works like the school tree node. */
export const SERVICES: { key: string; label: string; detail: string; perMember: number }[] = [
  {
    key: 'sports-science',
    label: 'Performance lab',
    detail: 'Conference sports science staff: facility projects add 50% more.',
    perMember: 200000,
  },
  {
    key: 'portal-network',
    label: 'Transfer clearinghouse',
    detail: 'A shared portal desk: members see transfers sooner and land more of them.',
    perMember: 150000,
  },
  {
    key: 'degree-completion',
    label: 'Academic services',
    detail: 'Shared advisors and degree completion: better retention and recruiting pitch.',
    perMember: 120000,
  },
  {
    key: 'digital-studio',
    label: 'Conference studio',
    detail: 'A shared content studio: audience growth runs 50% faster.',
    perMember: 180000,
  },
  {
    key: 'audience-analytics',
    label: 'Audience analytics',
    detail: 'Shared ticketing and audience data for every member.',
    perMember: 100000,
  },
];

export function managedOffice(w: World) {
  if (!w.commissioner) return undefined;
  const c = w.conferences.find((c) => c.id === w.commissioner!.conference);
  return c?.office ? c : undefined;
}
export function requireOffice(w: World) {
  const c = managedOffice(w);
  if (!c) throw Error('The conference office is only open in a commissioner dynasty.');
  return c as Conference & { office: Office };
}

export function createOffice(w: World, c: Conference): Office {
  // A power conference starts without a title game in a playoff of 12 or more, where its top
  // two are in anyway (see PS.hostsTitleGame); otherwise it plays one.
  return {
    cut: 0.03,
    need: 0,
    votes: { ...DEFAULT_VOTES },
    services: [],
    loans: [],
    support: [],
    mood: Object.fromEntries(c.teams.map((t) => [t, MOOD_START])),
    courted: [],
    ballots: [],
    health: [],
    title: c.tier === 'power' && PS.playoffSize(w) >= 12 ? 'none' : 'auto',
    site: 'neutral',
  };
}

export const mood = (c: Conference, name: string) => c.office?.mood[name] ?? MOOD_START;
function bump(c: Conference, name: string, n: number) {
  if (!c.office) return;
  c.office.mood[name] = clamp(Math.round((mood(c, name) + n) * 10) / 10, 0, 100);
}
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** A member's school-tree node can come from a conference service instead of its own tree. */
export function serves(w: World, name: string, key: string) {
  if (!w.commissioner) return false;
  const c = conferenceOf(w, name);
  return !!c?.office?.services.includes(key) && COMM.offices(w).includes(c.id);
}

// ---------------------------------------------------------------------------------------------
// Money

/**
 * Applies the office share and need-based sharing to a conference's distribution. The amounts
 * keep summing to the pool minus the office share.
 */
export function adjustPayouts(
  w: World,
  c: Conference,
  amounts: Record<string, number>,
  annual: number,
) {
  const o = c.office;
  if (!o) return amounts;
  const names = Object.keys(amounts).sort(),
    kept = Math.round(annual * (1 - o.cut)),
    scaled = names.map((n) => amounts[n] * (1 - o.cut)),
    shared = scaled.reduce((n, v) => n + v * o.need, 0),
    needs = names.map((n) => needWeight(w, n)),
    total = needs.reduce((n, v) => n + v, 0) || 1,
    // revenue guarantees come off the top, each paid by the other members in proportion to
    // their own checks
    deals = activeGuarantees(w, c).filter((b) => names.includes(b.school)),
    out: Record<string, number> = {};
  let remaining = kept;
  const base = names.map((n, i) =>
    o.need ? Math.round(scaled[i] * (1 - o.need) + (shared * needs[i]) / total) : scaled[i],
  );
  const pay = names.map((n, i) => {
    let v = base[i];
    for (const d of deals) {
      if (d.school === n) v += d.amount;
      else {
        const others = names.reduce((s, x, j) => (x === d.school ? s : s + base[j]), 0) || 1;
        v -= (d.amount * base[i]) / others;
      }
    }
    return Math.max(0, v);
  });
  names.forEach((n, i) => {
    const amount = i === names.length - 1 ? remaining : Math.round(pay[i]);
    out[n] = amount;
    remaining -= amount;
  });
  return out;
}
/**
 * How much a member needs help: schools with thin resources, old facilities and weak teams weigh
 * most. It reads what a school is, never its cash on hand, so the office's own grants and loans
 * don't move it from one payment to the next.
 */
export function needWeight(w: World, name: string) {
  const a = schoolOf(w, name).attributes;
  return Math.round(
    Math.max(4, 100 - a.resources * 0.4 - a.facilities * 0.3 - power(w, name) * 0.2),
  );
}
export function officeShare(c: Conference, annual = c.tv?.annual ?? 0) {
  return Math.round(annual * (c.office?.cut ?? 0));
}
/** What the members share of a TV pool: the pool minus the office share. */
export function memberPool(c: Conference, annual = c.tv?.annual ?? 0) {
  return annual - officeShare(c, annual);
}
/** The average member's TV payout from a pool, after the office share. */
export function perMember(c: Conference, annual = c.tv?.annual ?? 0) {
  return Math.round(memberPool(c, annual) / Math.max(1, c.teams.length));
}
export function serviceCost(c: Conference, key?: string) {
  const keys = key ? [key] : c.office?.services || [];
  return Math.round(
    keys.reduce(
      (n, k) => n + (SERVICES.find((s) => s.key === k)?.perMember ?? 0) * c.teams.length,
      0,
    ) * (owns(c, 'shared-scouting') ? 0.75 : 1),
  );
}
/** Whether the conference tree holds a node. */
export const owns = (c: Conference, key: string) => !!c.office?.tree?.nodes.includes(key);
export const loanLimit = (c: Conference) => LOAN_LIMIT * (owns(c, 'compliance-desk') ? 2 : 1);

/**
 * How a member's feelings, or a promised bonus, change a school's view of a move: happy members
 * of a commissioner's conference are hard to pry away, unhappy ones listen.
 */
export function loyalty(w: World, name: string, from: Conference, to: Conference) {
  let n = 0;
  if (from.office) {
    n -= (mood(from, name) - 50) * 150000 * (owns(from, 'loyalty-pact') ? 2 : 1);
    // A revenue guarantee the school keeps only by staying, over the seasons it weighs a move.
    n -= offeredGuarantee(w, from, name) * C.MOVE_SEASONS;
  }
  // A school's athletic director weighs how it gets along with each commissioner.
  if (COMM.offices(w).includes(to.id)) n += REL.standing(w, REL.confKey(to.id), name) * 100000;
  if (COMM.offices(w).includes(from.id)) n -= REL.standing(w, REL.confKey(from.id), name) * 100000;
  if (to.office)
    // the school's own part of the entry cost counts against the move
    for (const b of (to.office.bonuses || []).filter(
      (b) => b.school === name && b.year >= w.year - 1,
    ))
      n += b.amount - entryCost(to) * (1 - b.share);
  return n;
}
// ---------------------------------------------------------------------------------------------
// Membership money

/** What the treasury pays when a school joins: travel, scheduling and media integration. */
export const entryCost = (c: Conference) =>
  c.tier === 'power' ? 2000000 : isFcsTier(c.tier) ? 300000 : 1000000;
/** The conference's share of a new member's entry cost: all of it, half, or none. */
export type EntryShare = 0 | 0.5 | 1;
export const ENTRY_SHARES: EntryShare[] = [1, 0.5, 0];
/** The conference's share agreed with a school; an approved application splits it evenly. */
export const shareOf = (c: Conference, school: string): EntryShare =>
  (c.office?.bonuses || []).filter((b) => b.school === school).at(-1)?.share ?? 0.5;
/** Seasons of payout loss an invitation can promise to cover for the members. */
export const COVER_YEARS = [0, 1, 2, 3, 4, 6] as const;
/** How far ahead members weigh a payout change when they vote on a new member. */
export const VOTE_HORIZON = 4;
/**
 * How each incumbent weighs a school joining, the way a conference office does (conferences.ts
 * membershipAssessment): its TV payout change as a share of its own check, past the dilution the
 * conference accepts, against what the school brings (its fit: footprint, markets, reach,
 * recruiting, rivals; and its strength on the field). A point is 1% of the member's payout a
 * year. `against` is every point the member counts against the move, and `loss` the same in
 * dollars a year: what a make-whole pays back.
 */
export function joinStakes(w: World, c: Conference, school: string) {
  const rows = TV.joinPreview(w, school, c).to.rows,
    lift = power(w, school) - avgPower(w, c),
    fit = C.strategicFit(w, school, c).score,
    allowed = C.policy(w, c).dilution,
    mates = (n: string) => c.teams.filter((t) => t !== n),
    strong = new Set(
      c.teams
        .slice()
        .sort((x, y) => power(w, y) - power(w, x))
        .slice(0, Math.ceil(c.teams.length / 3)),
    );
  return Object.fromEntries(
    mates(school).map((n) => {
      const r = rows.find((r) => r.name === n),
        before = r?.before ?? 0,
        share = r && before > 0 ? r.change / before : 0,
        // Each member weighs the school from where it stands: the conference's standing
        // (playoff bids, brand) matters most to its strongest programs, the games it adds
        // (winnable or not, set against its usual conference opponent) to everyone, and a
        // nearby campus is a cheap road trip and a regional draw.
        others = mates(n),
        usual = others.length
          ? others.reduce((s, t) => s + winProbability(w, n, t), 0) / others.length
          : 0.5,
        wins = (winProbability(w, n, school) - usual) * 6,
        near = campusMiles(n, school) < 400 ? 1 : 0,
        value =
          (fit - C.FIT_BAR) / 6 +
          (lift / 4) * (strong.has(n) ? 1.5 : 0.75) +
          wins +
          near +
          (isRivalry(w, n, school) ? 2 : 0),
        against = -Math.min(0, share + allowed) * 100 + Math.max(0, -value);
      return [
        n,
        {
          points: Math.max(0, share) * 50 + Math.max(0, value) - against + 0.5,
          against,
          loss: Math.round((against / 100) * Math.max(0, before)),
        },
      ];
    }),
  ) as Record<string, { points: number; against: number; loss: number }>;
}
/** Each incumbent's yearly loss, in dollars, when a school joins (zero for one that gains). */
export function memberLosses(w: World, c: Conference, school: string) {
  return Object.fromEntries(
    Object.entries(joinStakes(w, c, school)).map(([n, s]) => [n, s.loss]),
  ) as Record<string, number>;
}
/** What a make-whole for `years` seasons promises each member who loses (zero years: nothing). */
export function coverOwed(w: World, c: Conference, school: string, years: number) {
  if (!years) return {};
  return Object.fromEntries(
    Object.entries(memberLosses(w, c, school))
      .filter(([, loss]) => loss > 0)
      .map(([n, loss]) => [n, Math.round(loss * years)]),
  ) as Record<string, number>;
}
const sum = (m: Record<string, number> = {}) => Object.values(m).reduce((n, v) => n + v, 0);
/** What covering the members' losses for `years` seasons costs the treasury. */
export const coverCost = (w: World, c: Conference, school: string, years: number) =>
  sum(coverOwed(w, c, school, years));
/** Most a signing bonus can be. */
export const BONUS_LIMIT = 20000000;
/** The signing bonus amounts the office can offer, up to the limit. */
export const BONUS_STEPS = [0, 1000000, 3000000, 5000000, 10000000, BONUS_LIMIT] as const;
/** Schools with an invitation or approval from `c` still open this offseason. */
const openOffers = (w: World, c: Conference) =>
  new Set(
    (w.membership?.responses || [])
      .filter(
        (r) => r.year === w.year && r.to === c.id && ['invited', 'approved'].includes(r.status),
      )
      .map((r) => r.school),
  );
/**
 * Treasury money already spoken for: the signing bonus, make-whole and entry cost of every
 * school with an open invitation or approval. It is held back from every other spending until
 * each promise is paid or lapses.
 */
export function promised(w: World, c: Conference) {
  if (!c.office) return 0;
  const open = openOffers(w, c);
  return [...open].reduce((n, school) => {
    const b = (c.office!.bonuses || []).filter((b) => b.school === school).at(-1);
    return n + entryCost(c) * shareOf(c, school) + (b ? b.amount + sum(b.covered) : 0);
  }, 0);
}
/** Treasury money free for new spending and new promises. */
export const room = (w: World, c: Conference) => (c.treasury || 0) - promised(w, c);
/**
 * A school joined a conference with an office: the entry cost is paid as agreed between the
 * treasury and the school, and members react to what the new split does to their TV payout.
 */
export function onJoin(
  w: World,
  c: Conference,
  school: string,
  rows: { name: string; before: number; change: number }[],
) {
  if (!c.office) return;
  // every promise here was held back from the treasury since the invitation (see promised)
  const full = entryCost(c),
    ours = Math.round(full * shareOf(c, school)),
    theirs = Math.round(full * (1 - shareOf(c, school)));
  if (ours) book(w, c, 'Entry costs for ' + school, -ours);
  if (theirs) credit(schoolOf(w, school), 'Conference entry costs', -theirs, w.year);
  // the make-whole promised with the invitation: exactly what each member was promised and
  // voted on, from money the treasury has held back for it since the invitation
  const promise = (c.office.bonuses || []).filter((b) => b.school === school).at(-1)?.covered || {};
  for (const r of rows) {
    if (r.name === school) continue;
    const owed = promise[r.name] || 0;
    if (owed > 0) {
      book(w, c, 'Make-whole to ' + r.name, -owed);
      credit(schoolOf(w, r.name), 'Conference make-whole payment', owed, w.year);
    }
    if (r.before > 0)
      bump(c, r.name, clamp(((r.change + owed / VOTE_HORIZON) / r.before) * 50, -6, 3));
  }
}
/** The revenue guarantee offered to `name` in this offseason's review (zero when none). */
export const offeredGuarantee = (w: World, c: Conference, name: string) =>
  (c.office?.retention || [])
    .filter((b) => b.school === name && b.year === w.year)
    .reduce((n, b) => n + b.amount, 0);
/** Revenue guarantees paid this season: kept by staying, for the seasons they run. */
export const activeGuarantees = (w: World, c: Conference) =>
  (c.office?.retention || []).filter(
    (b) => b.year < w.year && w.year <= b.year + C.MOVE_SEASONS && c.teams.includes(b.school),
  );
/** Most of the members' TV pool all revenue guarantees together can take each season. */
export const GUARANTEE_SHARE = 0.25;
/** The guarantee amounts the office can offer a season, below a member's price to stay. */
export const GUARANTEE_STEPS = [
  0, 500000, 1000000, 2500000, 5000000, 10000000, 20000000, 40000000,
] as const;
/** What a new guarantee to `name` can still be a season: the pool share left, past every
 * guarantee running or offered to other members. */
export function guaranteeRoom(w: World, c: Conference, name: string) {
  const taken = (c.office?.retention || [])
    .filter((b) => b.school !== name && b.year + C.MOVE_SEASONS >= w.year)
    .reduce((n, b) => n + b.amount, 0);
  return Math.max(0, Math.round(memberPool(c) * GUARANTEE_SHARE) - taken);
}
/**
 * Closes this offseason's retention offers once the window closes: a member that stayed keeps its
 * guarantee for the seasons it runs, one that left gets nothing, and finished ones drop off.
 * Runs for every conference with an office.
 */
export function settleRetention(w: World) {
  for (const c of w.conferences) {
    const o = c.office;
    if (!o?.retention?.length) continue;
    for (const b of o.retention.filter((b) => b.year === w.year && c.teams.includes(b.school))) {
      bump(c, b.school, 5);
      news(
        w,
        b.school + ' stays in the ' + c.name,
        'A revenue guarantee of ' +
          money(b.amount) +
          ' a season for ' +
          C.MOVE_SEASONS +
          ' seasons, paid from the members’ TV pool.',
      );
    }
    o.retention = o.retention.filter(
      (b) => c.teams.includes(b.school) && b.year + C.MOVE_SEASONS > w.year,
    );
  }
}
/** The buyout a conference pays a member it removes: one year of its TV payout. */
export const removalBuyout = (w: World, c: Conference, school: string) =>
  Math.round(TV.contractPayouts(w, c)[school] ?? 0);
/** Members react to a removal: everyone a little, the school's rivals more. */
export function onRemoved(w: World, c: Conference, school: string) {
  for (const t of c.teams) bump(c, t, isRivalry(w, t, school) ? -10 : -4);
}

/** Moves money in (positive) or out of the treasury and writes it in the office's books. */
export function book(w: World, c: Conference, label: string, amount: number) {
  c.treasury = (c.treasury || 0) + amount;
  if (!c.office || !amount) return;
  const entry = {
    year: w.year,
    label,
    amount,
    // the day it was booked: the calendar's week and the day within it
    ...(w.calendar ? { at: CAL.today(w), day: CAL.todayDay(w) } : {}),
  };
  c.office.books = [entry, ...(c.office.books || [])].filter((b) => b.year > w.year - BOOK_SEASONS);
}
/** Seasons of treasury entries the office keeps, each one whole so its ledger reconciles. */
export const BOOK_SEASONS = 3;
/**
 * A season's treasury ledger, oldest entry first: the balance it opened with, every entry with
 * its date and the running balance after it, and the balance it closed with (the treasury now
 * for the current season). Opening plus every entry is the closing balance.
 */
export function ledger(c: Conference, year: number) {
  const books = c.office?.books || [],
    later = books.filter((b) => b.year > year).reduce((n, b) => n + b.amount, 0),
    rows = books.filter((b) => b.year === year).reverse(),
    closing = (c.treasury || 0) - later,
    opening = closing - rows.reduce((n, b) => n + b.amount, 0);
  let balance = opening;
  return {
    opening,
    closing,
    rows: rows.map((b) => ({ ...b, balance: (balance += b.amount) })),
    income: rows.filter((b) => b.amount > 0).reduce((n, b) => n + b.amount, 0),
    spending: -rows.filter((b) => b.amount < 0).reduce((n, b) => n + b.amount, 0),
  };
}
/**
 * Pays for something from the treasury's free money: what it holds minus what open invitations
 * and offers already have coming (see promised). Refuses rather than spend promised money.
 */
export function spend(w: World, c: Conference, amount: number, what: string, label: string) {
  const free = room(w, c),
    held = promised(w, c);
  if (free < amount)
    throw Error(
      'The treasury has ' +
        money(Math.max(0, free)) +
        ' free' +
        (held ? ' (' + money(held) + ' is promised to open offers)' : '') +
        '; ' +
        what +
        ' costs ' +
        money(amount) +
        '.',
    );
  book(w, c, label, -amount);
}
function credit(s: School, label: string, amount: number, year: number) {
  s.cash += amount;
  s.ledger.unshift({ year, label, amount });
  s.ledger = s.ledger.slice(0, 60);
}

// ---------------------------------------------------------------------------------------------
// Votes

const AREA_OF: Record<string, (w: World, a: Action, c: Conference) => Area | undefined> = {
  // Taking a decision away from the members is theirs to vote on, at that area's own bar;
  // handing one back to them needs no vote.
  commVotes: (_w, a, c) => {
    const area = String(a.area) as Area;
    return a.vote === false && c.office?.votes[area] ? area : undefined;
  },
  commInvite: () => 'membership',
  commRemove: () => 'membership',
  commRetain: () => 'revenue',
  commApplication: (_w, a) => (a.approve === true ? 'membership' : undefined),
  commSchedule: (w, a, c) => {
    const rule = a.rule as { games?: number; structure?: string } | undefined,
      now = w.settings?.rules.conferenceRules?.[c.id];
    return rule &&
      (Number(rule.games) !== (now?.games ?? w.settings?.rules.conferenceGames) ||
        (rule.structure || 'none') !== (now?.structure || 'none'))
      ? 'games'
      : undefined;
  },
  mediaRules: (_w, a, c) => (a.conference === c.id ? 'revenue' : undefined),
  // terms that are already in effect ask the members nothing
  commRevenue: (_w, a, c) =>
    Number(a.cut) !== c.office?.cut || Number(a.need) !== c.office?.need ? 'revenue' : undefined,
  media: (_w, a, c) => (a.conference === c.id ? 'tv' : undefined),
  conferencePolicy: (_w, a, c) => (a.conference === c.id ? 'policies' : undefined),
  commTitle: () => 'title',
  commGrant: () => 'treasury',
  commLoan: () => 'treasury',
  commService: (_w, a) => (a.on === true ? 'treasury' : undefined),
  commSign: () => 'tv',
  commNetwork: () => 'treasury',
  commRights: () => 'membership',
  commBowls: () => 'bowls',
  // a basketball conference's game count and tournament go to the same votes as football's
  hoopsConference: (w, a) => {
    const h = hoopsConference(w);
    if (!h) return undefined;
    if (a.games !== undefined && Number(a.games) !== h.games) return 'games';
    if (
      (a.size !== undefined && Number(a.size) !== h.format.size) ||
      (a.byes !== undefined && Number(a.byes) !== h.format.byes) ||
      (a.site !== undefined && a.site !== h.format.site)
    )
      return 'title';
    return undefined;
  },
};

/** The basketball conference the commissioner runs. */
export function hoopsConference(w: World) {
  const s = w.hoops?.mbb;
  if (!s || !w.commissioner) return undefined;
  if (w.commissioner.hoops) return s.conferences.find((c) => c.short === w.commissioner!.hoops);
  const fb = w.conferences.find((c) => c.id === w.commissioner!.conference);
  return (
    fb && s.conferences.find((c) => c.short === fb.name || c.name === fb.name || c.id === fb.id)
  );
}

/** What a basketball member thinks of a change to its conference's games or tournament: the
 * strongest programs want fewer league games and a smaller tournament that protects their seeds;
 * the rest want the games and a place in the bracket. */
function hoopsInterest(w: World, a: Action, area: Area): (name: string) => number {
  return hoopsMemberInterest(w, hoopsConference(w)!, a, area);
}
/** A basketball member's view of a change to conference h, whoever runs it. */
export function hoopsMemberInterest(
  w: World,
  h: HConference,
  a: Action,
  area: Area,
): (name: string) => number {
  const programs = w.hoops!.mbb!.programs,
    prestige = (n: string) => programs[n]?.prestige ?? 50,
    strong = new Set(
      h.teams
        .slice()
        .sort((x, y) => prestige(y) - prestige(x))
        .slice(0, Math.ceil(h.teams.length / 3)),
    );
  if (area === 'games') {
    const change = Number(a.games) - h.games;
    if (!change) return () => 0.8;
    return (n) => change * hoopsConferenceGameValue(w, h, n);
  }
  const size = (v: number) => v || h.teams.length,
    shrink = Math.sign(size(h.format.size) - size(Number(a.size ?? h.format.size)));
  return (n) => (strong.has(n) ? 2 : -2) * shrink + 0.8;
}

/** What a member thinks of a change, in rough points: above zero leans yes. Any conference's
 * members, whether or not a commissioner runs it (conference-votes.ts reads it too). */
export function memberInterest(
  w: World,
  c: Conference,
  a: Action,
  area: Area,
): (name: string) => number {
  const strong = new Set(
    c.teams
      .slice()
      .sort((x, y) => power(w, y) - power(w, x))
      .slice(0, Math.ceil(c.teams.length / 3)),
  );
  switch (area) {
    case 'membership': {
      if (a.type === 'commRights') {
        const years = Number(a.years);
        return (n) => (years ? (strong.has(n) ? -2.5 : 1.5) : strong.has(n) ? 2 : -0.5);
      }
      const school =
        a.type === 'commInvite' || a.type === 'commRemove'
          ? String(a.school)
          : w.membership?.responses.find((r) => r.id === a.id)?.school;
      if (!school || !schoolOf(w, school)) return () => 0;
      if (a.type === 'commRemove') {
        // Members keep the school's share between them, but a strong program or a rival leaving
        // costs the rest on the field and at the gate.
        const share = (TV.contractPayouts(w, c)[school] ?? 0) / Math.max(1, c.teams.length - 1),
          lift = power(w, school) - avgPower(w, c);
        return (n) =>
          n === school ? -20 : share / 500000 - lift / 4 - (isRivalry(w, n, school) ? 4 : 0) - 0.5;
      }
      // A make-whole pays each member its yearly loss for some seasons. Weighed over the seasons
      // it looks ahead, it takes back that part of everything the member counts against the
      // school: every season it looks ahead covers it all, and more seasons are money on top.
      const stakes = joinStakes(w, c, school),
        paid = (Number(a.cover) || 0) / VOTE_HORIZON;
      return (n) => {
        const st = stakes[n];
        return st ? st.points + st.against * paid : 0;
      };
    }
    case 'revenue': {
      if (a.type === 'commRetain') {
        // A guarantee costs each other member its part of the amount every season it runs;
        // the school leaving moves each member's check too (the pool shrinks or splits fewer
        // ways), and that is what the guarantee saves.
        const school = String(a.school),
          before = TV.contractPayouts(w, c),
          r = w.membership?.responses.find(
            (r) =>
              r.year === w.year &&
              r.school === school &&
              r.from === c.id &&
              ['invited', 'approved'].includes(r.status),
          ),
          to = r && w.conferences.find((x) => x.id === r.to),
          gone = to ? TV.movePreview(w, school, to).from.rows : [],
          others = c.teams.reduce((s, n) => (n === school ? s : s + (before[n] ?? 0)), 0) || 1,
          amount = Number(a.amount) || 0;
        return (n) => {
          if (n === school) return 6;
          const cost = (amount * (before[n] ?? 0)) / others,
            leaving = gone.find((x) => x.name === n)?.change ?? 0;
          return (-leaving - cost) / 150000 + 0.3;
        };
      }
      const before = TV.contractPayouts(w, c),
        after = projected(w, c, a);
      return (n) => ((after[n] ?? 0) - (before[n] ?? 0)) / 150000 + 0.3;
    }
    case 'bowls':
      return () => 1.5;
    case 'tv': {
      const p = TV.mediaProposals(w, c).find(
          (p) => p.years === Number(a.years) && p.partner === String(a.partner || 'cable'),
        ),
        before = TV.contractPayouts(w, c),
        after = p ? TV.proposalPayout(w, c, p.annual, p.reach) : before;
      return (n) => ((after[n] ?? 0) - (before[n] ?? 0)) / 300000 + 1;
    }
    case 'title': {
      const format = String(a.format || c.office?.title || 'auto'),
        // in a big playoff a strong school is in anyway, so a title game only risks its bid
        big = PS.playoffSize(w) >= 12;
      return (n) =>
        format === 'auto'
          ? 0.5
          : strong.has(n)
            ? format === 'top2'
              ? big
                ? -1
                : 3
              : format === 'none'
                ? big
                  ? 2
                  : -2
                : 0.5
            : format === 'groups'
              ? 2
              : format === 'none'
                ? -1
                : 0.5;
    }
    case 'games': {
      const rule = a.rule as { games?: number },
        now = w.settings?.rules.conferenceRules?.[c.id]?.games ?? w.settings!.rules.conferenceGames,
        change = Number(rule?.games ?? now) - now;
      if (!change) return () => 0.8;
      const value = new Map<string, number>();
      return (n) => {
        if (!value.has(n)) value.set(n, conferenceGameValue(w, c, n));
        return change * value.get(n)!;
      };
    }
    case 'treasury': {
      const amount = Number(a.amount) || serviceCost(c, String(a.key || '')),
        target = String(a.school || '');
      return (n) =>
        n === target
          ? 6
          : a.type === 'commService' || a.type === 'commNetwork'
            ? 2
            : 0.5 - amount / 8000000;
    }
    default:
      return () => 1;
  }
}
/**
 * What one more conference game, in place of a nonconference one, is worth to a member in rough
 * vote points, read off its own schedule: the gate the swap gains or loses (a conference game is
 * at home about half the time; a strong program's nonconference games are mostly home games it
 * sells) and the wins it costs or brings, which are its standing and its fans. Above zero wants
 * more conference games.
 */
function conferenceGameValue(w: World, c: Conference, n: string) {
  const opp = (g: { home: string; away: string }) => (g.home === n ? g.away : g.home),
    games = w.season.games.filter((g) => g.home === n || g.away === n),
    conf = games.filter((g) => c.teams.includes(opp(g))),
    non = games.filter((g) => !c.teams.includes(opp(g))),
    rows = M.gameRevenues(w, n),
    gate = (list: typeof games) => {
      const r = rows.filter((r) => list.includes(r.game));
      return r.length ? r.reduce((s, r) => s + r.tickets + r.extras, 0) / r.length : 0;
    },
    home = (list: typeof games) =>
      list.length ? list.filter((g) => g.home === n && !g.neutral).length / list.length : 0,
    mates = c.teams.filter((t) => t !== n),
    winRate = (opps: string[]) =>
      opps.length ? opps.reduce((s, t) => s + winProbability(w, n, t), 0) / opps.length : 0.5,
    confWins = winRate(mates),
    nonWins = non.length ? winRate(non.map(opp)) : confWins,
    gateSwing = home(conf.length ? conf : non) * gate(conf) - home(non) * gate(non);
  return gateSwing / 250000 + (confWins - nonWins) * 6;
}
/** The same weighing for basketball: wins, and the revenue that rides on the winning record. */
function hoopsConferenceGameValue(w: World, h: HConference, n: string) {
  const s = w.hoops!.mbb!,
    prestige = (t: string) => s.programs[t]?.prestige ?? 50,
    win = (t: string) => 1 / (1 + DM.exp((prestige(t) - prestige(n)) / 12)),
    winRate = (opps: string[]) =>
      opps.length ? opps.reduce((x, t) => x + win(t), 0) / opps.length : 0.5,
    mine = s.games.filter((g) => (g.h === n || g.a === n) && (g.k === 'n' || g.k === 'e')),
    confWins = winRate(h.teams.filter((t) => t !== n)),
    nonWins = mine.length ? winRate(mine.map((g) => (g.h === n ? g.a : g.h))) : confWins,
    played = Math.max(1, s.games.filter((g) => g.h === n || g.a === n).length),
    // revenue moves with the winning record (0.85 + 0.3 × win share, hoops/program.ts)
    rev = s.programs[n]?.base?.rev ?? 0,
    swing = (rev * 0.3 * (confWins - nonWins)) / played;
  return swing / 250000 + (confWins - nonWins) * 6;
}
const avgPower = (w: World, c: Conference) =>
  c.teams.reduce((n, t) => n + power(w, t), 0) / Math.max(1, c.teams.length);

/** Payouts after a revenue change, for votes and previews. */
export function projected(w: World, c: Conference, a: Action) {
  const copy = structuredClone(c);
  if (a.type === 'mediaRules') copy.tv!.weights = { ...(a.weights as TV.PayoutWeights) };
  if (a.type === 'commRevenue') {
    copy.office!.cut = Number(a.cut);
    copy.office!.need = Number(a.need);
  }
  TV.clearMediaCache(w);
  const out = TV.distributePool(w, copy, copy.tv!.annual);
  TV.clearMediaCache(w);
  return out;
}

/** Yes votes a ballot in this area needs to pass among this many voting members. */
export const votesNeeded = (members: number, area: Area) =>
  Math.ceil(members * AREAS.find((x) => x.key === area)!.threshold - 1e-9);

/** Each member's vote on an action: interest, how happy the school is and a little chance. */
export function tally(w: World, a: Action) {
  const c = managedOffice(w);
  if (!c) return undefined;
  const area = AREA_OF[a.type]?.(w, a, c);
  if (!area) return undefined;
  const hoops = a.type === 'hoopsConference',
    members = hoops ? hoopsConference(w)!.teams : c.teams,
    // members give up their say reluctantly: only ones who trust the office (a happy mood)
    // hand it over
    lean =
      a.type === 'commVotes'
        ? () => HANDOVER_LEAN
        : hoops
          ? hoopsInterest(w, a, area)
          : memberInterest(w, c, a, area),
    // Each member's own read of this question this season: the same question gets the same
    // answer until something real changes (its interest or its mood), however often it's shown.
    question = questionKey(a),
    yes: string[] = [],
    no: string[] = [];
  for (const n of members.slice().sort()) {
    const random = seeded(w.seed + ':ballot:' + c.id + ':' + w.year + ':' + question + ':' + n)(),
      score = lean(n) + (mood(c, n) - 55) / 6 + (random - 0.5) * 2;
    (score > 0 ? yes : no).push(n);
  }
  const need = votesNeeded(members.length, area);
  return { area, yes, no, need, passed: yes.length >= need, vote: c.office!.votes[area] };
}

/** A question's identity: the action and its terms, in a fixed key order. */
function questionKey(a: Action) {
  return Object.keys(a)
    .sort()
    .map((k) => k + '=' + JSON.stringify(a[k]))
    .join('&');
}

/** The office's next ballot number: one past the newest ballot's. */
function ballotNumber(c: Conference) {
  const last = c.office?.ballots[0]?.id.split('-').pop();
  return last && /^\d+$/.test(last) ? Number(last) + 1 : (c.office?.ballots.length ?? 0);
}

/**
 * Runs before a commissioner action. Decision areas set to a member vote go to the members; a
 * failed vote stops the action. Decisions the commissioner makes alone still move member mood.
 * Returns true when the action was voted down.
 */
export function ballot(w: World, a: Action) {
  const t = tally(w, a);
  if (!t) {
    // a decision no member vote reaches is still recorded, so its result can be shown
    const c = managedOffice(w);
    if (c?.office && DECIDED_ALONE.has(a.type)) {
      c.office.ballots.unshift({
        id: w.year + '-' + c.id + '-' + ballotNumber(c),
        year: w.year,
        title: ballotTitle(w, a),
        yes: [],
        no: [],
        passed: true,
        vote: false,
      });
      c.office.ballots = c.office.ballots.slice(0, 40);
    }
    return false;
  }
  const c = requireOffice(w),
    title = ballotTitle(w, a, t.area);
  c.office.ballots.unshift({
    id: w.year + '-' + c.id + '-' + ballotNumber(c),
    year: w.year,
    area: t.area,
    title,
    yes: t.yes,
    no: t.no,
    passed: t.vote ? t.passed : true,
    vote: t.vote,
  });
  c.office.ballots = c.office.ballots.slice(0, 40);
  if (t.vote) {
    for (const n of t.no) bump(c, n, t.passed ? -1 : 0.5);
    for (const n of t.yes) bump(c, n, t.passed ? 0.5 : -0.5);
    news(
      w,
      (t.passed ? 'Members approve: ' : 'Members vote down: ') + title,
      t.yes.length + '–' + t.no.length + ' (' + t.need + ' needed).',
    );
    if (!t.passed && a.type === 'commApplication') {
      const r = w.membership!.responses.find((r) => r.id === a.id)!;
      r.status = 'rejected';
      r.reason = 'Voted down by the members ' + t.yes.length + '–' + t.no.length;
      r.resolved = w.revision;
    }
    return !t.passed;
  }
  // Deciding alone is quicker, but members who disagree remember it.
  for (const n of t.no) bump(c, n, -EXECUTIVE_MOOD_COST);
  return false;
}
/** Office decisions that never go to the members (declining, withdrawing, scheduling details,
 * who decides, ending a service): recorded like any other so each one shows its result. */
const DECIDED_ALONE = new Set([
  'commApplication',
  'commWithdraw',
  'commSchedule',
  'commVotes',
  'commService',
]);
function ballotTitle(w: World, a: Action, area?: Area) {
  switch (a.type) {
    case 'commInvite':
      return 'invite ' + a.school;
    case 'commRemove':
      return 'remove ' + a.school;
    case 'commRetain':
      return money(Number(a.amount) || 0) + ' a season to keep ' + a.school;
    case 'commApplication':
      return (
        (a.approve === true ? 'admit ' : 'decline ') +
        w.membership?.responses.find((r) => r.id === a.id)?.school
      );
    case 'commWithdraw':
      return (
        'withdraw the invitation to ' + w.membership?.responses.find((r) => r.id === a.id)?.school
      );
    case 'commVotes':
      return (
        AREAS.find((x) => x.key === a.area)?.label +
        (a.vote === true ? ' goes to a member vote' : ' is the commissioner’s call')
      );
    case 'commTitle': {
      const c = managedOffice(w),
        site = String(a.site || c?.office?.site),
        was = c?.office;
      return (
        'title game: ' +
        TITLE_LABELS[String(a.format) as TitleFormat] +
        (String(a.format) === 'none'
          ? ''
          : ' · ' + (site === 'host' ? 'higher seed hosts' : 'neutral site')) +
        (was && was.title === a.format && was.site !== site ? ' (host change)' : '')
      );
    }
    case 'commSign':
      return (
        a.years +
        '-year deal with ' +
        (MK.NETWORKS[String(a.partner) as MK.Partner]?.name || a.partner) +
        (a.escalator === true ? ' with an escalator' : '')
      );
    case 'commNetwork':
      return 'launch a conference network';
    case 'commRights':
      return Number(a.years)
        ? Number(a.years) + '-year grant of rights'
        : 'end the grant of rights';
    case 'commBowls':
      return 'bowl tie-ins';
    case 'commGrant':
      return money(Number(a.amount)) + ' ' + a.kind + ' grant to ' + a.school;
    case 'commLoan':
      return money(Number(a.amount)) + ' loan to ' + a.school;
    case 'commService':
      return (
        (SERVICES.find((s) => s.key === a.key)?.label || 'shared service') +
        (a.on === true ? '' : ' ends')
      );
    case 'commRevenue':
      return 'office share ' + pct(Number(a.cut)) + ', need sharing ' + pct(Number(a.need));
    case 'commSchedule':
      return 'conference schedule rules';
    case 'hoopsConference':
      return area === 'games'
        ? a.games + ' basketball conference games'
        : 'basketball tournament format';
    case 'mediaRules':
      return 'new TV payout split';
    case 'media':
      return a.years + '-year TV agreement';
    default:
      return AREAS.find((x) => x.key === area)?.label ?? 'office decision';
  }
}
const pct = (n: number) => Math.round(n * 100) + '%';
export const TITLE_LABELS: Record<TitleFormat, string> = {
  auto: 'division winners when there are divisions, otherwise the top two',
  top2: 'top two in the standings',
  groups: 'division winners',
  none: 'no title game',
};

// ---------------------------------------------------------------------------------------------
// Actions

/** How much of a recruiting grant can still reach a school's player budget under the cap. */
export function grantRoom(w: World, name: string) {
  return Math.max(0, M.shareRoom(w, name) - schoolOf(w, name).nil);
}

function member(w: World, c: Conference, name: string) {
  if (!c.teams.includes(name)) throw Error('Choose a member school.');
  return schoolOf(w, name);
}

export function officeAction(w: World, a: Action) {
  switch (a.type) {
    case 'commVotes': {
      const c = requireOffice(w),
        area = String(a.area) as Area;
      if (!(area in DEFAULT_VOTES)) throw Error('Choose a decision area.');
      c.office.votes[area] = a.vote === true;
      return true;
    }
    case 'commRevenue': {
      const c = requireOffice(w),
        cut = Number(a.cut),
        need = Number(a.need);
      if (!(cut >= 0 && cut <= 0.1) || !(need >= 0 && need <= 0.25))
        throw Error('The office share is 0–10% and need sharing 0–25%.');
      c.office.cut = cut;
      c.office.need = need;
      TV.clearMediaCache(w);
      news(
        w,
        'Revenue policy set',
        'Office share ' + pct(cut) + ' · need sharing ' + pct(need) + '.',
      );
      return true;
    }
    case 'commTitle': {
      const c = requireOffice(w),
        format = String(a.format) as TitleFormat,
        site = String(a.site || c.office.site) as TitleSite;
      if (!(format in TITLE_LABELS) || !['neutral', 'host'].includes(site))
        throw Error('Choose a title game format.');
      if (format === 'groups' && c.groups?.length !== 2)
        throw Error('Division winners need two divisions. Set them under scheduling first.');
      c.office.title = format;
      c.office.site = site;
      news(
        w,
        'Title game format set',
        TITLE_LABELS[format] +
          (format === 'none'
            ? ''
            : ' · ' + (site === 'host' ? 'higher seed hosts' : 'neutral site')) +
          '. Applies from this season.',
      );
      return true;
    }
    case 'commGrant': {
      const c = requireOffice(w),
        s = member(w, c, String(a.school)),
        kind = String(a.kind) as Grant['kind'],
        requested = Math.round(Number(a.amount));
      if (!['facilities', 'recruiting', 'operations'].includes(kind))
        throw Error('Choose what the grant pays for.');
      if (!(requested >= 250000 && requested <= 50000000)) throw Error('Grants run $250K–$50M.');
      // A recruiting grant only charges what fits under the school's revenue-sharing cap.
      const room = kind === 'recruiting' ? grantRoom(w, s.name) : requested;
      if (room < 250000)
        throw Error(
          s.name +
            '’s player budget is already at the cap. Pay for facilities or operations instead.',
        );
      const amount = Math.min(requested, room);
      spend(w, c, amount, 'this grant', 'Grant to ' + s.name);
      if (kind === 'recruiting') s.nil += amount;
      else
        credit(
          s,
          kind === 'facilities' ? 'Conference facilities grant' : 'Conference operating grant',
          amount,
          w.year,
        );
      if (kind === 'facilities') startFacilities(w, s);
      c.office.support.unshift({ year: w.year, school: s.name, kind, amount });
      bump(c, s.name, Math.min(15, (amount / 1000000) * 2.5) * (owns(c, 'grant-match') ? 2 : 1));
      news(w, money(amount) + ' ' + kind + ' grant to ' + s.name, grantLine(kind));
      return true;
    }
    case 'commLoan': {
      const c = requireOffice(w),
        s = member(w, c, String(a.school)),
        amount = Math.round(Number(a.amount)),
        owed = c.office.loans.filter((l) => l.school === s.name).reduce((n, l) => n + l.balance, 0);
      if (!(amount >= 500000 && amount + owed <= loanLimit(c)))
        throw Error('Loans run $500K up to ' + money(loanLimit(c)) + ' outstanding per school.');
      spend(w, c, amount, 'this loan', 'Loan to ' + s.name);
      credit(s, 'Conference loan', amount, w.year);
      c.office.loans.push({
        school: s.name,
        balance: amount,
        payment: Math.ceil(amount / LOAN_YEARS),
        year: w.year,
      });
      c.office.support.unshift({ year: w.year, school: s.name, kind: 'loan', amount });
      bump(c, s.name, Math.min(6, amount / 1000000));
      news(
        w,
        money(amount) + ' loan to ' + s.name,
        'Repaid in equal parts after each of the next ' + LOAN_YEARS + ' seasons.',
      );
      return true;
    }
    case 'commLobby': {
      const c = requireOffice(w),
        s = member(w, c, String(a.school));
      if (c.office.courted.includes(s.name))
        throw Error(s.name + ' was already courted this season.');
      spend(w, c, LOBBY_COST, 'courting a member', 'Courting members');
      c.office.courted.push(s.name);
      c.office.support.unshift({ year: w.year, school: s.name, kind: 'lobby', amount: LOBBY_COST });
      bump(c, s.name, 8);
      return true;
    }
    case 'commService': {
      const c = requireOffice(w),
        key = String(a.key),
        service = SERVICES.find((s) => s.key === key);
      if (!service) throw Error('Choose a shared service.');
      if (a.on === true) {
        if (c.office.services.includes(key)) return true;
        // nothing is paid now: the season's bill comes after the season, so the treasury only
        // needs the money free today to start it
        const cost = serviceCost(c, key);
        if (room(w, c) < cost)
          throw Error(
            'The treasury has ' +
              money(Math.max(0, room(w, c))) +
              ' free; ' +
              service.label +
              ' costs ' +
              money(cost) +
              ' a season.',
          );
        c.office.services.push(key);
        c.office.stopped = (c.office.stopped || []).filter((k) => k !== key);
        for (const n of c.teams) bump(c, n, 1.5);
        news(
          w,
          service.label + ' launched',
          service.detail + ' ' + money(cost) + ', paid by the conference after each season.',
        );
      } else {
        if (!c.office.services.includes(key)) return true;
        c.office.services = c.office.services.filter((k) => k !== key);
        c.office.stopped = [...(c.office.stopped || []), key];
        news(
          w,
          service.label + ' closed',
          'Members lose the shared service. This season’s bill still comes after the season.',
        );
      }
      TV.clearMediaCache(w);
      return true;
    }
  }
  return false;
}
function grantLine(kind: string) {
  return kind === 'facilities'
    ? 'Earmarked for training facilities; the school starts a project when the money covers it.'
    : kind === 'recruiting'
      ? 'Added to the player budget.'
      : 'Added to the school’s funds.';
}
/** A facilities grant goes to work right away when it covers a training project. */
function startFacilities(w: World, s: School) {
  if (s.project || s.attributes.facilities >= 92) return;
  const q = M.projectQuote(w, 'training', s.name);
  if (s.cash < q.cost) return;
  s.project = { kind: 'training', cost: q.cost, finish: q.finish, gain: q.gain };
  s.cash -= q.cost;
  s.ledger.unshift({ year: w.year, label: 'Training investment', amount: -q.cost });
}

// ---------------------------------------------------------------------------------------------
// Season

/** Settles the office after the season: its TV share, services, loans, member mood and health. */
export function settleOffice(w: World) {
  COMM.eachOffice(w, () => settleOne(w));
}
function settleOne(w: World) {
  const c = managedOffice(w);
  if (!c) return;
  const o = c.office!,
    share = officeShare(c);
  book(w, c, 'Office share of TV money', share);
  let lapsed = '';
  // each service that ran this season is billed once, here: the running ones and the ones
  // stopped partway through
  for (const key of [...new Set([...o.services, ...(o.stopped || [])])]) {
    const cost = serviceCost(c, key),
      label = SERVICES.find((s) => s.key === key)!.label;
    if ((c.treasury || 0) >= cost) book(w, c, label, -cost);
    else if (o.services.includes(key)) {
      o.services = o.services.filter((k) => k !== key);
      lapsed += (lapsed ? ', ' : '') + label;
    }
  }
  delete o.stopped;
  for (const l of o.loans) {
    const s = w.schools.find((s) => s.name === l.school);
    const pay = Math.min(l.payment, l.balance);
    if (s) credit(s, 'Conference loan repayment', -pay, w.year);
    l.balance -= pay;
    book(w, c, 'Loan repayments', pay);
  }
  o.loans = o.loans.filter((l) => l.balance > 0);
  const extra = MK.settleMarket(
    w,
    c,
    PS.postseasonOf(w)?.titleGames.find((g) => g.conference === c.id),
  );
  // Every payout is read from one place, the season's settlement (or each conference's deal
  // before one exists), so a member's check is compared with its peers' checks like for like.
  const settled = w.season.mediaSettlement?.payouts,
    payOf = (x: Conference) => (t: string) =>
      (settled ? settled[t] : TV.contractPayouts(w, x)[t]) ?? 0,
    pay = payOf(c),
    peerPays = w.conferences
      .filter((x) => x.tier === c.tier && x.id !== c.id)
      .flatMap((x) => x.teams.map(payOf(x))),
    peerAvg = peerPays.reduce((n, v) => n + v, 0) / Math.max(1, peerPays.length) || 1,
    memberAvg = c.teams.reduce((n, t) => n + pay(t), 0) / Math.max(1, c.teams.length) || 1;
  for (const n of c.teams) {
    const s = schoolOf(w, n),
      // a member in the red blames its conference; one spending down to its own reserve is
      // just running its department, so that alone never sours it
      broke = s.cash < 0 ? -4 : 0,
      // Each member reads the year its own way: a winning season and a bigger share than the
      // rest of the league lift its mood, a losing one sours it.
      r = PS.record(w, n),
      played = r.wins + r.losses,
      results = played ? (r.wins / played - 0.5) * 8 : 0,
      share = clamp(((pay(n) - memberAvg) / memberAvg) * 10, -3, 3);
    // An ordinary season settles a member back toward the mood it started at (Content), not
    // below it; the year's money, results and finances move it from there.
    o.mood[n] = clamp(
      Math.round(
        (mood(c, n) * 0.8 +
          (MOOD_START + (owns(c, 'family-first') ? 10 : 0)) * 0.2 +
          clamp(((pay(n) - peerAvg) / peerAvg) * 10, -5, 5) +
          share +
          results +
          broke) *
          10,
      ) / 10,
      0,
      100,
    );
  }
  for (const n of Object.keys(o.mood)) if (!c.teams.includes(n)) delete o.mood[n];
  o.courted = [];
  o.health = [
    ...o.health.filter((h) => h.year !== w.year),
    { year: w.year, score: health(w, c).score },
  ].slice(-30);
  const postseason = ERA.settlePostseason(w, c),
    era = ERA.settleEra(w, c);
  news(
    w,
    c.name + ' treasury: ' + money(c.treasury || 0),
    'Office share ' +
      money(share) +
      extra +
      postseason +
      era +
      (lapsed ? ' · ' + lapsed + ' lapsed: the treasury could not cover it' : '') +
      '.',
  );
}

/** New members start neutral; departed ones leave the books. */
export function syncMembers(w: World, c: Conference) {
  const o = c.office;
  if (!o) return;
  for (const t of c.teams) {
    if (o.mood[t] !== undefined) continue;
    o.mood[t] = owns(c, 'welcome-committee') ? 72 : MOOD_START;
    // A promised signing bonus is paid when the school arrives.
    const bonus = (o.bonuses || []).find((b) => b.school === t);
    if (bonus?.amount) {
      // held back from the treasury since the invitation (see promised)
      const paid = bonus.amount;
      book(w, c, 'Signing bonus to ' + t, -paid);
      credit(schoolOf(w, t), 'Conference signing bonus', paid, w.year);
      o.mood[t] = Math.max(o.mood[t], MOOD_START + 10);
    }
  }
  if (o.bonuses)
    o.bonuses = o.bonuses.filter((b) => !c.teams.includes(b.school) && b.year >= w.year - 1);
}

// ---------------------------------------------------------------------------------------------
// Reading

export function health(w: World, c: Conference) {
  const n = Math.max(1, c.teams.length),
    // Strength and money are judged against conferences of the same level, so a well-run
    // Group of Five league can grade as healthy as a power league.
    peers = w.conferences.filter((x) => x.tier === c.tier && x.teams.length),
    all = peers.flatMap((x) => x.teams.map((t) => power(w, t))).sort((a, b) => a - b),
    rank = (p: number) => all.filter((x) => x < p).length / Math.max(1, all.length - 1),
    powers = c.teams.map((t) => power(w, t)),
    avg = powers.reduce((a, b) => a + b, 0) / n,
    spread = Math.sqrt(powers.reduce((s, p) => s + DM.pow(p - avg, 2), 0) / n),
    perSchool = (c.tv?.annual ?? 0) / n,
    level =
      peers.reduce((s, x) => s + (x.tv?.annual ?? x.media ?? 0), 0) /
      Math.max(
        1,
        peers.reduce((s, x) => s + x.teams.length, 0),
      ),
    // Every part reads on the game's grade scale: a conference that is average for its level
    // grades about a B, the best of its level an A. Content members (the starting mood) and the
    // level's typical pay and facilities sit in the B range too.
    parts = {
      strength: Math.round(
        clamp(60 + (c.teams.reduce((s, t) => s + rank(power(w, t)), 0) / n) * 40, 0, 100),
      ),
      money: Math.round(clamp(55 + (perSchool / Math.max(1, level)) * 30, 0, 100)),
      balance: Math.round(clamp(100 - spread * 6, 0, 100)),
      mood: Math.round(moodScore(c.teams.reduce((s, t) => s + mood(c, t), 0) / n)),
      facilities: Math.round(
        clamp(
          40 + (c.teams.reduce((s, t) => s + schoolOf(w, t).attributes.facilities, 0) / n) * 0.6,
          0,
          100,
        ),
      ),
    },
    score = Math.round(
      parts.strength * 0.3 +
        parts.money * 0.2 +
        parts.balance * 0.15 +
        parts.mood * 0.2 +
        parts.facilities * 0.15,
    );
  return { score, parts };
}

/**
 * Member mood's words and its grade, from one table so they always agree: each label's band of
 * mood maps onto one letter's band of the grade scale (Loyal an A, Content a B, Uneasy a C,
 * Unhappy a D, Looking around an F).
 */
const MOOD_BANDS: [mood: number, label: string, grade: number][] = [
  [100, 'Loyal', 100],
  [75, 'Loyal', 85],
  [60, 'Content', 72],
  [45, 'Uneasy', 60],
  [30, 'Unhappy', 45],
  [0, 'Looking around', 0],
];
export const moodLabel = (m: number) =>
  MOOD_BANDS.find(([floor]) => m >= floor)?.[1] ?? 'Looking around';
/** Mood on the game's grade scale, for conference health. */
export function moodScore(m: number) {
  const i = Math.max(
      1,
      MOOD_BANDS.findIndex(([floor]) => m >= floor),
    ),
    [hiMood, , hiGrade] = MOOD_BANDS[i - 1],
    [loMood, , loGrade] = MOOD_BANDS[i];
  return loGrade + ((clamp(m, 0, 100) - loMood) / (hiMood - loMood)) * (hiGrade - loGrade);
}

/** Members ranked by how much they need help, with the numbers the support page shows. */
export function supportBoard(w: World) {
  const c = managedOffice(w);
  if (!c) return [];
  const payouts = TV.contractPayouts(w, c);
  return c.teams
    .map((name) => {
      const s = schoolOf(w, name),
        owed = c.office!.loans.filter((l) => l.school === name).reduce((n, l) => n + l.balance, 0);
      return {
        name,
        mood: mood(c, name),
        moodLabel: moodLabel(mood(c, name)),
        need: Math.round(needWeight(w, name)),
        cash: s.cash,
        facilities: s.attributes.facilities,
        resources: s.attributes.resources,
        payout: payouts[name] ?? 0,
        project: s.project?.kind,
        owed,
        courted: c.office!.courted.includes(name),
        received: c
          .office!.support.filter((g) => g.school === name && g.kind !== 'lobby')
          .reduce((n, g) => n + g.amount, 0),
      };
    })
    .sort((a, b) => b.need - a.need || DM.byText(a.name, b.name));
}

function news(w: World, title: string, detail = '') {
  const conference = w.commissioner?.conference;
  w.news.unshift({
    id: newsId(w, 'o'),
    year: w.year,
    title,
    detail,
    ...(conference ? { conference } : {}),
  });
  w.news = w.news.slice(0, 70);
}
