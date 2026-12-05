// Fan support: how a school's fan base answers its results over several seasons. Each season is
// judged against what the preseason poll and the school's tradition predicted. Fans remember the
// last three seasons, change at most a few points a year in either direction, and never fall
// below a floor set by tradition. Attendance, viewers, donations, sponsorship and collective
// money read the result.
import type { World, School } from './engine';
import { schoolOf, bracket } from './engine';
import { postseasonOf, initializeRankings, record } from './postseason';
import * as FCS from './fcs';
import { fairPrice, isRivalry } from './matchups';
import { priceWear } from './venue';
import { fcsFairTicket, isFcsNow, peerGroup } from './divisions';
import { rivalryWeight, traditionStrength } from './heritage';
import { has, sponsorBonus } from './school-tree';
import { HOOPS_SPORTS } from './hoops/types';
import { SPORT_LABEL } from './calendar';

export type FanSeason = {
  year: number;
  wins: number;
  losses: number;
  /** Expected win share from the preseason poll and tradition, 0–1. */
  expected: number;
  /** Season score against expectations, −40 to 40. */
  score: number;
  /** Change in fan support this season. */
  change: number;
  /** Fan support after the change. */
  support: number;
  reasons: string[];
};
export type Fans = {
  /** Fan support when the dynasty started; money effects are measured from it. */
  base: number;
  history: FanSeason[];
};

/** Most fan support can move in one season, in either direction. */
export const MAX_CHANGE = 4;
/** Weights of the current season and the two before it. */
export const MEMORY = [0.5, 0.3, 0.2];
const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

export function initializeFans(w: World) {
  for (const s of w.schools) s.fans ??= { base: support(s), history: [] };
}
export function support(s: School) {
  return s.audience?.fanSupport ?? s.attributes.appeal;
}
/** Long-run level fans drift back toward: the school's tradition. */
export function anchor(s: School) {
  return s.attributes.tradition ?? s.attributes.appeal;
}
/** Fan support never falls below this, so a blue blood keeps a big crowd in bad years. */
export function floor(s: School) {
  return clamp(anchor(s) - 22, 15, 100);
}
/** Fan support relative to where it started, in points. Drives the money effects. */
export function shift(s: School) {
  return support(s) - (s.fans?.base ?? support(s));
}
/** Donation multiplier from fan support, 0.7–1.3. */
export function donationFactor(w: World, name: string) {
  const s = schoolOf(w, name),
    d = shift(s);
  if (d < 0 && has(w, name, 'endowment')) return 1;
  return clamp(1 + d * 0.006, 0.7, 1.3);
}
/** Sponsorship multiplier from fan support, 0.75–1.25. */
export function sponsorFactor(w: World, name: string) {
  return clamp(1 + shift(schoolOf(w, name)) * 0.005, 0.75, 1.25);
}
/** Added home ticket demand from fan support (negative after a slump). */
export function demandShift(s: School) {
  return clamp(shift(s) / 250, -0.15, 0.15);
}
/**
 * Expected win share from the preseason view (poll prior and tradition) against the schedule the
 * school actually plays: each game is judged by the gap between the two priors. Fans of an FCS
 * school measure it against its FCS opponents, not the national field, so across all schools the
 * expectations add up to the games actually won.
 */
export function expectation(w: World, name: string) {
  const prior = initializeRankings(w).prior,
    mine = prior[name] ?? 0;
  let sum = 0,
    games = 0;
  for (const g of w.season.games) {
    const opponent = g.home === name ? g.away : g.away === name ? g.home : null;
    if (!opponent) continue;
    sum += clamp(0.5 + (mine - (prior[opponent] ?? 0)) * 0.02, 0.05, 0.95);
    games++;
  }
  return clamp(games ? sum / games : 0.5 + mine * 0.012, 0.12, 0.9);
}

/** Scores one finished season against expectations, with the reasons fans would give. */
export function seasonScore(w: World, name: string) {
  // the season's one record: every game, regular season through the postseason
  const { wins, losses } = record(w, name),
    actual = wins / Math.max(1, wins + losses),
    expected = expectation(w, name),
    reasons: string[] = [];
  let score = (actual - expected) * 100;
  // About one game in twelve either way still reads as meeting expectations.
  if (score >= 12) reasons.push('Beat expectations');
  else if (score >= 5) reasons.push('Slightly beat expectations');
  else if (score <= -12) reasons.push('Fell short of expectations');
  else if (score <= -5) reasons.push('Slightly short of expectations');
  else reasons.push('Met expectations');
  const ps = postseasonOf(w),
    title = ps?.titleGames?.find((g) => g.winner && [g.home, g.away].includes(name));
  let post = 0;
  if (title?.winner === name) {
    post += 3;
    reasons.push('Won the conference title');
  }
  const bowl = ps?.bowls?.find((g) => g.winner && [g.home, g.away].includes(name));
  if (bowl) {
    post += bowl.winner === name ? 2 : 1;
    reasons.push(bowl.winner === name ? 'Bowl win' : 'Bowl trip');
  }
  if (w.field.includes(name)) {
    const b = bracket(w),
      won = b.rounds.flat().filter((g) => g.winner === name && !g.bye).length;
    post += 3 + won * 2 + (b.champion === name ? 4 : 0);
    reasons.push(b.champion === name ? 'National champion' : 'Playoff berth');
  }
  const fcs = w.fcs?.year === w.year ? w.fcs : undefined;
  if (fcs?.field.includes(name)) {
    const b = FCS.bracket(w),
      won = b.rounds.flat().filter((g) => g.winner === name && !g.bye).length;
    post += 3 + won * 2 + (b.champion === name ? 4 : 0);
    reasons.push(b.champion === name ? 'FCS national champion' : 'FCS playoff berth');
  }
  const celebration = fcs?.celebration;
  if (celebration?.winner && [celebration.home, celebration.away].includes(name)) {
    post += celebration.winner === name ? 2 : 1;
    reasons.push(celebration.winner === name ? 'Bowl win' : 'Bowl trip');
  }
  // Fans of programs that expect January football count the postseason as par.
  score += post - Math.max(0, expected - 0.6) * 20;
  // Hotter rivalries swing fans further, and rivalry traditions raise the stakes.
  let rivalry = 0;
  const stakes = 1 + traditionStrength(w, name, 'rivalry') * 0.25;
  for (const g of w.season.games)
    if (g.winner && [g.home, g.away].includes(name) && isRivalry(w, g.home, g.away))
      rivalry += (g.winner === name ? 2 : -2) * rivalryWeight(w, g.home, g.away) * stakes;
  rivalry = round1(rivalry);
  if (rivalry > 0) reasons.push('Won rivalry games');
  if (rivalry < 0) reasons.push('Lost rivalry games');
  score += rivalry;
  const pageantry = traditionStrength(w, name, 'fans');
  if (pageantry >= 0.5) reasons.push('Traditions');
  score += pageantry;
  const hoops = hoopsFanPoints(w, name);
  score += hoops.points;
  reasons.push(...hoops.reasons);
  return {
    wins,
    losses,
    expected: Math.round(expected * 100) / 100,
    score: round1(clamp(score, -40, 40)),
    reasons,
  };
}

/** The ticket price fans think fair: FCS fans judge against FCS prices. */
export const fairTicket = (w: World, name: string) => {
  const appeal = schoolOf(w, name).attributes.appeal;
  return isFcsNow(w, name) ? fcsFairTicket(appeal) : fairPrice(appeal);
};
/** The season's home ticket price against a fair price for the program. */
export function priceRatio(w: World, name: string) {
  const s = schoolOf(w, name),
    home = w.season.games.filter((g) => g.home === name && !g.neutral),
    price = home.length
      ? home.reduce((n, g) => n + (g.ticketPrice ?? s.ticket), 0) / home.length
      : s.ticket;
  return price / fairTicket(w, name);
}
/** The yearly change for a school given this season's score and its fan history. */
export function nextChange(w: World, name: string, score: number) {
  const s = schoolOf(w, name),
    past = s.fans?.history ?? [],
    scores = [score, past[past.length - 1]?.score ?? 0, past[past.length - 2]?.score ?? 0],
    memory = scores.reduce((n, x, i) => n + x * MEMORY[i], 0),
    now = support(s),
    gap = anchor(s) - now;
  // fans remember what they paid: a season over a fair price wears on them, as in basketball
  let change = memory * 0.15 + gap * 0.08 - priceWear(priceRatio(w, name));
  // Tradition brings fans back faster after a slump.
  if (change > 0 && gap > 0) change *= 1 + Math.max(0, anchor(s) - 50) / 100;
  if (change < 0 && has(w, name, 'fan-engagement')) change *= 0.65;
  change = clamp(change, -MAX_CHANGE, MAX_CHANGE);
  const next = clamp(now + change, floor(s), 100);
  return { memory: round1(memory), change: round1(next - now), next };
}

/** Settles fan support for every school after the season. Returns the user's season. */
export function settleFans(w: World) {
  initializeFans(w);
  const open = w.schools.filter((s) => !s.fans!.history.some((h) => h.year === w.year)),
    seasons = new Map(open.map((s) => [s.name, seasonScore(w, s.name)]));
  // Fans judge a season against their peers (power conferences, the rest of FBS, or FCS): bowl
  // trips, rivalry wins and traditions are only good news when they beat what the peers had, so
  // each group's fan support holds steady while every school moves with its results.
  const totals = new Map<string, [number, number]>();
  for (const s of open) {
    const t = totals.get(peerGroup(w, s.name)) ?? [0, 0];
    t[0] += seasons.get(s.name)!.score;
    t[1]++;
    totals.set(peerGroup(w, s.name), t);
  }
  for (const s of open) {
    const season = seasons.get(s.name)!,
      [sum, n] = totals.get(peerGroup(w, s.name))!;
    season.score = round1(clamp(season.score - sum / n, -40, 40));
    const { change, next } = nextChange(w, s.name, season.score),
      a = s.audience;
    if (a) {
      a.fanSupport = next;
      a.nationalAppeal = clamp(a.nationalAppeal + change * 0.4);
    }
    if (priceWear(priceRatio(w, s.name)) >= 1) season.reasons.push('Ticket prices');
    if (change <= -1.5) season.reasons.push('Fans are losing patience');
    if (change >= 1.5) season.reasons.push('The fan base is growing');
    s.fans!.history.push({ year: w.year, ...season, change, support: round1(next) });
    s.fans!.history = s.fans!.history.slice(-6);
  }
}

/** Short trend summary for the School page. */
export function fanReport(w: World, name = w.user) {
  const s = schoolOf(w, name),
    history = s.fans?.history ?? [],
    last = history[history.length - 1],
    trend = history.slice(-3).reduce((n, h) => n + h.change, 0);
  return {
    support: support(s),
    base: s.fans?.base ?? support(s),
    floor: floor(s),
    anchor: anchor(s),
    expected: expectation(w, name),
    history: history.slice(-5),
    last,
    trend: round1(trend),
    mood:
      trend >= 3
        ? 'Rising'
        : trend <= -3
          ? 'Restless'
          : trend > 0.5
            ? 'Warming'
            : trend < -0.5
              ? 'Cooling'
              : 'Steady',
    donations: donationFactor(w, name),
    sponsorship: sponsorFactor(w, name),
    brand: departmentBrand(w, name),
    demand: demandShift(s),
  };
}

/** Annual sponsorship offer for a term of 1, 3 or 5 years. */
export function sponsorOffer(w: World, name: string, years: number) {
  const s = schoolOf(w, name);
  return Math.round(
    (years === 1 ? 6000 : years === 3 ? 9000 : 11000) *
      s.attributes.appeal *
      sponsorFactor(w, name) *
      sponsorBonus(w, name) *
      departmentBrand(w, name),
  );
}

/** The basketball season that finished since the last football settlement, per sport. */
function lastHoops(w: World, name: string) {
  return HOOPS_SPORTS.flatMap((k) => {
    const s = w.hoops?.[k],
      line = s?.history?.find((r) => r.year === w.year - 1)?.lines[name];
    return s?.programs[name] ? [{ sport: k, program: s.programs[name], line }] : [];
  });
}
/** Sponsors buy the whole department: strong basketball programs and a recent NCAA bid add to
 * the offer, up to 8% a sport. They never lower it. */
export function departmentBrand(w: World, name: string) {
  return lastHoops(w, name).reduce(
    (n, { program, line }) =>
      n + Math.min(0.08, Math.max(0, program.prestige - 40) / 1000 + (line?.[4] ? 0.02 : 0)),
    1,
  );
}
/** Fan points from the basketball season that just ended: an NCAA bid, tournament wins and a
 * title. Only adds; a down basketball year leaves football fans alone. */
export function hoopsFanPoints(w: World, name: string) {
  const reasons: string[] = [];
  let points = 0;
  for (const { sport, line } of lastHoops(w, name)) {
    if (!line?.[4]) continue;
    points += 3 + line[5];
    reasons.push(
      SPORT_LABEL[sport] +
        (line[5] >= 4 ? ' reached the national semifinals' : ' made the National Tournament'),
    );
  }
  return { points: Math.min(10, points), reasons };
}
