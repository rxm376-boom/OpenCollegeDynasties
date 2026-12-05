import type { World, Recruit, Offer } from './engine';
import { newsId } from './engine';
import {
  seeded,
  schoolOf,
  strength,
  power,
  maxTerm,
  money,
  exactMoney,
  seasonWeeks,
  staffRuns,
} from './engine';
import { isRivalry } from './matchups';
import { rivalryWeight } from './heritage';
import { fitBreakdown, preferenceValues } from './recruiting';
import { supportOf } from './staff';
import * as DM from './det-math';
import { earlySigningWeek } from './schedule-rules';
import * as V from './venue';

/**
 * Optional visits before each deadline. Official visits ride on a home game before signing
 * day; campus visits happen in the winter before national signing day; portal visits come
 * before the final transfer day. A good visit adds to how the player rates the school.
 * Nothing here repeats weekly: each visit is one decision that resolves on its own.
 */
export type VisitKind = 'official' | 'campus' | 'portal';
export type Visit = {
  school: string;
  year: number;
  /** The home game's week for official visits; 0 for campus and portal visits. */
  week: number;
  kind: VisitKind;
  done: boolean;
  impression?: number;
};
export const VISIT_LABELS: Record<VisitKind, string> = {
  official: 'Official visit',
  campus: 'Campus visit',
  portal: 'Portal visit',
};
export const VISIT_COSTS: Record<VisitKind, number> = {
  official: 15000,
  campus: 10000,
  portal: 5000,
};
/** NCAA limit on official visits per prospect. */
export const OFFICIAL_LIMIT = 5;
const MAX_BONUS = 10;
const cap = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const offseason = (w: World) =>
  ['departures', 'transfers', 'development', 'final', 'review'].includes(w.phase);
export function visitSlots(w: World, name = w.user): Record<VisitKind, number> {
  const level = supportOf(schoolOf(w, name)).recruiting;
  return { official: 4 + 2 * level, campus: 2 + level, portal: 2 + level };
}
export function visitsUsed(w: World, kind: VisitKind, name = w.user) {
  let n = 0;
  for (const p of kind === 'portal' ? w.transfers : w.recruits)
    for (const v of p.visits || [])
      if (v.school === name && v.kind === kind && v.year === w.year) n++;
  return n;
}
/** The visit, if any, this school has with a player. */
export const visitWith = (p: Recruit, school: string) =>
  (p.visits || []).find((v) => v.school === school);
/** Fit points a school's completed visits add, capped. */
export function visitBonus(p: Recruit, school: string) {
  let n = 0;
  for (const v of p.visits || []) if (v.done && v.school === school) n += v.impression || 0;
  return cap(n, -4, MAX_BONUS);
}
/** Home games the user can host an official visit at. */
export function visitGames(w: World) {
  if (!['regular', 'early'].includes(w.phase)) return [];
  return w.season.games
    .filter((g) => g.home === w.user && !g.winner && g.week >= w.week)
    .sort((a, b) => a.week - b.week);
}
/** What kind of visit the user can offer this player now, or why not. */
export function visitOption(w: World, p: Recruit) {
  const transfer = !!p.player || w.transfers.includes(p),
    kind: VisitKind | null = transfer
      ? w.phase === 'transfers'
        ? 'portal'
        : null
      : ['regular', 'early'].includes(w.phase)
        ? 'official'
        : offseason(w) && w.phase !== 'review'
          ? 'campus'
          : null;
  const slots = visitSlots(w),
    reason =
      p.status !== 'open'
        ? 'Already signed'
        : !kind
          ? transfer
            ? 'Portal visits open in the transfer window'
            : 'Visits reopen once the next class is on the board'
          : visitWith(p, w.user)
            ? 'Visit already arranged'
            : kind === 'official' && !visitGames(w).length
              ? 'No home games left this season'
              : kind === 'official' &&
                  (p.visits || []).filter((v) => v.kind === 'official').length >= OFFICIAL_LIMIT
                ? 'He has used all five official visits'
                : visitsUsed(w, kind) >= slots[kind]
                  ? 'All ' + slots[kind] + ' ' + VISIT_LABELS[kind].toLowerCase() + 's are booked'
                  : schoolOf(w).cash < VISIT_COSTS[kind]
                    ? 'School funds do not cover the visit'
                    : null;
  return {
    kind,
    reason,
    available: !!kind && !reason,
    cost: kind ? VISIT_COSTS[kind] : 0,
    games: kind === 'official' ? visitGames(w) : [],
    used: kind ? visitsUsed(w, kind) : 0,
    slots: kind ? slots[kind] : 0,
  };
}
function log(w: World, label: string, n: number) {
  const s = schoolOf(w);
  s.cash -= n;
  s.ledger.unshift({ year: w.year, label, amount: -n });
  s.ledger = s.ledger.slice(0, 60);
}
function schedule(p: Recruit, v: Visit) {
  p.visits = [...(p.visits || []).filter((x) => x.school !== v.school), v];
}
export function visitAction(w: World, a: { type: string; [key: string]: unknown }) {
  if (a.type === 'visit') {
    const p = [...w.recruits, ...w.transfers].find((p) => p.id === a.id);
    if (!p) throw Error('This player is no longer available.');
    const o = visitOption(w, p);
    if (!o.available) throw Error((o.reason || 'Visits are closed') + '.');
    let week = 0;
    if (o.kind === 'official') {
      week = Number(a.week) || o.games[0].week;
      if (!o.games.some((g) => g.week === week)) throw Error('Choose one of your home games.');
    }
    const v: Visit = { school: w.user, year: w.year, week, kind: o.kind!, done: false };
    schedule(p, v);
    if (o.kind !== 'official') takeVisit(w, p, v, o.kind === 'portal');
    if (!w.board.includes(p.id)) w.board.push(p.id);
    log(w, 'Recruiting visit · ' + p.name, o.cost);
    return true;
  }
  if (a.type === 'cancelVisit') {
    const p = [...w.recruits, ...w.transfers].find((p) => p.id === a.id),
      v = p && visitWith(p, w.user);
    if (!p || !v || v.done) throw Error('Only a scheduled visit can be cancelled.');
    p.visits = p.visits!.filter((x) => x !== v);
    return true;
  }
  return false;
}
/** Official visits ride on this week's home games. Call after the week's games are final. */
export function completeOfficialVisits(w: World, week: number) {
  const games = new Map(
    w.season.games.filter((g) => g.week === week).map((g) => [g.home, g] as const),
  );
  for (const p of w.recruits) {
    if (!p.visits || p.status !== 'open') continue;
    for (const v of p.visits) {
      if (v.done || v.kind !== 'official' || v.year !== w.year || v.week !== week) continue;
      const g = games.get(v.school),
        s = schoolOf(w, v.school),
        r = seeded(w.seed + ':visit:' + w.year + ':' + p.id + ':' + v.school),
        opponent = g ? (g.home === v.school ? g.away : g.home) : null,
        occupancy = g?.gate ? g.gate.attendance / Math.max(1, g.gate.capacity) : 0.85;
      v.impression =
        Math.round(
          (3 +
            (s.attributes.facilities - 70) * 0.06 +
            (!g?.winner ? 0 : g.winner === v.school ? 3 : -2) +
            (opponent && isRivalry(w, v.school, opponent)
              ? 1.5 * rivalryWeight(w, v.school, opponent)
              : 0) +
            (opponent && power(w, opponent) >= 80 ? 1 : 0) +
            cap((occupancy - 0.85) * 10, -1.5, 1.5) +
            // the recruit lounge, where official visitors spend the game
            V.visitLift(s.venue) +
            (r() - 0.5) * 4) *
            10,
        ) / 10;
      v.done = true;
      if (v.school === w.user && !w.commissioner) note(w, p, v);
    }
  }
}
/**
 * Campus and portal visits happen as soon as they are booked, so the visit and the real
 * competing bids it shows arrive while there is still time to change an offer before the
 * deadline. Any visit still open when the deadline comes resolves just before it.
 */
export function completeOffseasonVisits(w: World, transfer: boolean) {
  for (const p of transfer ? w.transfers : w.recruits) {
    if (!p.visits || p.status !== 'open') continue;
    for (const v of p.visits)
      if (!v.done && v.kind !== 'official' && v.year === w.year) takeVisit(w, p, v, transfer);
  }
}
/** The fit a visit leaves: the school's facilities (and its strength for a transfer, its
 * academics for a player who values them most), and how the day went (`roll`, 0 to 1). */
function impression(w: World, p: Recruit, school: string, transfer: boolean, roll: number) {
  const s = schoolOf(w, school),
    values = preferenceValues(p),
    academic = values.academics >= Math.max(...Object.values(values));
  return (
    Math.round(
      (2.5 +
        (s.attributes.facilities - 70) * 0.06 +
        (transfer
          ? (strength(w, school) - 70) * 0.05
          : academic
            ? ((s.attributes.academics ?? 64) - 70) * 0.06
            : 0) +
        (roll - 0.5) * 3) *
        10,
    ) / 10
  );
}
/**
 * The most a school's visits still to come at this deadline could add to its fit with a player,
 * each at its best day. A staff pricing an offer to win counts a rival's coming visit this way.
 */
export function visitsAhead(w: World, p: Recruit, school: string) {
  const transfer = !!p.player || w.transfers.includes(p),
    ahead = (p.visits || []).filter(
      (v) => !v.done && v.kind !== 'official' && v.year === w.year && v.school === school,
    );
  if (!ahead.length) return 0;
  const done = (p.visits || [])
    .filter((v) => v.done && v.school === school)
    .reduce((n, v) => n + (v.impression || 0), 0);
  return (
    cap(done + ahead.reduce((n) => n + impression(w, p, school, transfer, 1), 0), -4, MAX_BONUS) -
    visitBonus(p, school)
  );
}
function takeVisit(w: World, p: Recruit, v: Visit, transfer: boolean) {
  const r = seeded(w.seed + ':visit:' + w.year + ':' + p.id + ':' + v.school);
  v.impression = impression(w, p, v.school, transfer, r());
  v.done = true;
  if (v.school === w.user && !w.commissioner) note(w, p, v);
}
function note(w: World, p: Recruit, v: Visit) {
  const n = v.impression || 0;
  w.news.unshift({
    id: newsId(w, 'visit-' + p.id),
    year: w.year,
    title:
      p.name + (n >= 5 ? ' loved his visit' : n >= 2 ? ' enjoyed his visit' : ' left unconvinced'),
    detail: `${VISIT_LABELS[v.kind]} · ${p.position} · ${p.stars}★ · ${
      n >= 0 ? '+' : ''
    }${n.toFixed(1)} fit`,
    school: v.school,
  });
  w.news = w.news.slice(0, 70);
}
/**
 * When people take over schools, the visits their CPU staffs booked this year go away, so each
 * person starts with every visit slot open.
 */
export function releaseVisits(w: World, names: string[]) {
  const taken = new Set(names),
    cpu = (v: Visit) => taken.has(v.school) && v.year === w.year;
  for (const p of [...w.recruits, ...w.transfers])
    if (p.visits?.some(cpu)) p.visits = p.visits.filter((v) => !cpu(v));
}
/**
 * CPU programs host their own visits for their best targets: each staff brings in the best
 * prospects it is in the running for, for a home game, and winter and portal visits follow.
 */
export function cpuVisits(w: World, kind: VisitKind) {
  const pool = kind === 'portal' ? w.transfers : w.recruits,
    earlyWeek = earlySigningWeek(w.year, seasonWeeks(w)),
    homes = new Map<string, number[]>();
  if (kind === 'official')
    for (const g of w.season.games)
      if (g.week >= Math.max(2, w.week) && g.week < earlyWeek && !g.winner)
        homes.set(g.home, [...(homes.get(g.home) || []), g.week]);
  // CPU staffs book within the same visit slots people get.
  const booked = new Map<string, number>(),
    room = new Map<string, number>(),
    full = (school: string) => {
      if (!room.has(school)) room.set(school, visitSlots(w, school)[kind]);
      return (booked.get(school) || 0) >= room.get(school)!;
    };
  for (const p of pool)
    for (const v of p.visits || [])
      if (v.kind === kind && v.year === w.year)
        booked.set(v.school, (booked.get(v.school) || 0) + 1);
  // Each staff spends its visit slots where a visit can swing a signing: on the best prospects
  // it is in the running for (among the three schools he likes most), best first, until its
  // slots run out.
  const open = pool.filter((p) => p.status === 'open').sort((a, b) => b.rating - a.rating);
  for (const p of open) {
    const hosts = p.interest
      .slice(0, 3)
      .filter((n) => staffRuns(w, n) && !visitWith(p, n) && !full(n));
    for (const school of hosts) {
      const r = seeded(w.seed + ':cpu-visit:' + w.year + ':' + kind + ':' + p.id + ':' + school);
      if (kind === 'official') {
        const weeks = homes.get(school);
        if (!weeks?.length) continue;
        schedule(p, {
          school,
          year: w.year,
          week: weeks[Math.floor(r() * weeks.length)],
          kind,
          done: false,
        });
      } else schedule(p, { school, year: w.year, week: 0, kind, done: false });
      booked.set(school, (booked.get(school) || 0) + 1);
    }
  }
}
/**
 * Every offer on a player as `name` sees it: its own exactly, rival bids as estimates until a
 * completed visit shows the real numbers. Every recruiting panel reads offers through this, so
 * no two panels can disagree about who leads.
 */
export function seenOffers(w: World, p: Recruit, name = w.user): (Offer & { exact: boolean })[] {
  const visited = !!visitWith(p, name)?.done;
  return p.offers.map((o) =>
    o.school === name || visited
      ? { ...o, exact: true }
      : { ...o, amount: o.amount * (0.85 + seeded(p.id + o.school)() * 0.3), exact: false },
  );
}
/** Offers as `name` sees them, best fit first: the order every panel ranks schools by. */
export function rankedOffers(w: World, p: Recruit, name = w.user) {
  return seenOffers(w, p, name)
    .map((o) => ({ o, score: fitBreakdown(w, p, o).score }))
    .sort((a, b) => b.score - a.score || DM.byText(a.o.school, b.o.school));
}
/**
 * Where the user stands with a player in NIL terms: the leading school, its estimated bid and
 * the annual amount that would put the user in front at the current contract length. A
 * completed visit replaces the estimate with the real competing number.
 */
export function standing(w: World, p: Recruit, own?: Offer) {
  const visited = !!visitWith(p, w.user)?.done,
    offer = own ||
      p.offers.find((o) => o.school === w.user) || {
        school: w.user,
        amount: 0,
        years: Math.min(maxTerm(p.player || null), p.preferences.duration === 'security' ? 3 : 1),
      },
    rivals = rankedOffers(w, p).filter((r) => r.o.school !== w.user);
  if (p.status !== 'open' || !rivals.length)
    return { leader: null, leaderAmount: 0, needed: null, exact: visited, current: offer.amount };
  const target = rivals[0].score + 0.5,
    score = (amount: number) => fitBreakdown(w, p, { ...offer, amount }).score,
    // the same order rankedOffers uses, so "you lead" here matches the lead shown everywhere else
    leads = (amount: number) =>
      score(amount) > rivals[0].score ||
      (score(amount) === rivals[0].score && DM.byText(w.user, rivals[0].o.school) < 0);
  let needed: number | null = null;
  if (leads(offer.amount)) needed = offer.amount;
  else if (score(5000000) >= target) {
    let lo = offer.amount,
      hi = 5000000;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (score(mid) >= target) hi = mid;
      else lo = mid;
    }
    needed = Math.ceil(hi / 5000) * 5000;
  }
  return {
    leader: rivals[0].o.school,
    leaderAmount: rivals[0].o.amount,
    needed,
    exact: visited,
    current: offer.amount,
  };
}
export const standingText = (s: ReturnType<typeof standing>) =>
  !s.leader
    ? 'No competing bids yet'
    : s.needed === null
      ? `${s.leader} leads; money alone will not close the fit gap`
      : s.needed <= s.current
        ? `You lead ${s.leader} at your current offer`
        : `${s.exact ? '' : '≈ '}${s.exact ? exactMoney(s.needed) : money(s.needed)} a year would pass ${s.leader} (${s.exact ? exactMoney(s.leaderAmount) : '~' + money(s.leaderAmount)})`;
