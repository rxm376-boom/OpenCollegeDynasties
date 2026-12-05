import { practiceDevelopment, schemeFit } from './schemes';
import { financialBidRoom, finance } from './management';
import { hoopsDecisions, TEAM_TAB } from './hoops';
import { hasSport } from './calendar';
import type { HSport } from './hoops/types';
import type { World, Player, Recruit, School, Offer } from './engine';
import {
  seeded,
  schoolOf,
  schoolFact,
  roster,
  power,
  grade,
  budget,
  conferenceOf,
  isRivalry,
  money,
  rosterStatus,
  floorOf,
  cpuReserve,
} from './engine';
import { rosterLimitOf, isFcsNow } from './divisions';
import { fitBreakdown, programPrestige, recruitingSummary } from './recruiting';
import { outbid } from './outbid';
import {
  staffModifiers,
  staffOf,
  hotCoach,
  jobAppeal,
  coachGrowth,
  coordinatorInterest,
} from './staff';
import { agendaReport } from './agenda';
import * as RT from './ratings';
export type Program = {
  style: 'contender' | 'builder' | 'value';
  risk: number;
  patience: number;
  since: number;
  reviewed: number;
  baseCapacity: number;
  facilityAge: number;
  /** The coaching the job was worth when the dynasty began (see coachingLevel). */
  baseCoaching: number;
  /** Program prestige at the first carousel, to tell a rising program from a falling one. */
  basePrestige?: number;
  support: number;
  reason: string;
};
import * as TREE from './school-tree';
import * as TR from './treasury';
import * as CV from './conference-votes';
import * as V from './venue';
const cap = (n: number, a = 0, b = 100) => Math.max(a, Math.min(b, n));
/** How far a program's prestige has moved since the dynasty began, in prestige points. */
function prestigeMove(w: World, s: School) {
  const now = programPrestige(w, s.name);
  s.program!.basePrestige ??= now;
  return now - s.program!.basePrestige;
}
/**
 * The level of coach a job draws when it promotes from its own staff or hires an unknown: what
 * the job was worth when the dynasty began, moved by how far the program has risen or fallen
 * since. Tied to the job and not to the coach it is replacing, so one strong hire doesn't lift
 * the next generation of assistants with it.
 */
export function coachingLevel(w: World, s: School) {
  return s.program!.baseCoaching + prestigeMove(w, s) * 0.3;
}
export function initializeProgram(w: World) {
  for (const s of w.schools) {
    if (!s.program) {
      const r = seeded(w.seed + ':program:' + s.name);
      s.program = {
        style:
          s.attributes.resources >= 80
            ? 'contender'
            : s.attributes.resources < 60
              ? 'value'
              : 'builder',
        risk: r(),
        patience: 2 + Math.floor(r() * 3),
        since: w.year,
        reviewed: w.year,
        baseCapacity: V.builtSeats(s.venue),
        facilityAge: 0,
        baseCoaching: s.attributes.coaching,
        // FCS football runs on about half the institutional support of an FBS program.
        support: Math.round(
          Math.max(
            0,
            Math.min(8000000, 18000000 - (schoolFact(s.name).athleticsRevenue || 40000000) * 0.35),
          ) * (isFcsNow(w, s.name) ? 0.5 : 1),
        ),
        reason: 'Starting resources and program strength',
      };
    }
  }
}
const staffCache = new WeakMap<
  School,
  {
    key: string;
    value: { style: string; recruiting: number; development: number; coaching: number };
  }
>();
export function staffProfile(w: World, name = w.user) {
  const s = schoolOf(w, name),
    staff = staffModifiers(w, name),
    key = [
      w.seed,
      s.coach.name,
      s.coach.style,
      s.attributes.coaching,
      s.attributes.development,
      staff.key,
    ].join('|'),
    cached = staffCache.get(s);
  if (cached?.key === key) return cached.value;
  const r = seeded(w.seed + ':staff:' + s.coach.name),
    style = s.coach.style || (['recruiter', 'developer', 'balanced'] as const)[Math.floor(r() * 3)],
    base = s.attributes.coaching;
  const value = {
    style,
    recruiting: cap(
      base + (style === 'recruiter' ? 8 : style === 'developer' ? -5 : 0) + staff.recruiting,
    ),
    development: cap(
      s.attributes.development +
        (style === 'developer' ? 8 : style === 'recruiter' ? -4 : 0) +
        staff.development,
    ),
    coaching: cap(base + (style === 'balanced' ? 3 : -2) + staff.coaching),
  };
  staffCache.set(s, { key, value });
  return value;
}
/** The football positions, in roster order. */
export const FOOTBALL_POSITIONS = Object.keys(RT.POSITION_WEIGHTS);
export function playerIdentity(
  w: World,
  p: Pick<Player, 'id' | 'position' | 'ratings' | 'potential' | 'year'> & {
    dev?: DevTrait;
    weight?: number;
  },
) {
  const r = seeded(w.seed + ':identity:' + p.id);
  for (let i = 0; i < 4; i++) r();
  const ratings = p.ratings,
    typical = RT.typical(p.position, RT.overall(p.position, ratings), p.weight),
    // the ratings his position counts, most important first
    traits = RT.keyRatings(p.position).map((i) => ({
      index: i,
      label: RT.RATING_LABELS[i],
      score: ratings[i],
    })),
    tendency = (['steady', 'early', 'late', 'volatile'] as const)[Math.floor(r() * 4)],
    // his specialty is the key rating where he stands out most from a typical player
    best = traits.reduce((a, b) =>
      ratings[b.index] - typical[b.index] > ratings[a.index] - typical[a.index] ? b : a,
    );
  return {
    ratings,
    traits,
    tendency,
    specialty: best.label,
    effective: RT.overallOf(p.position, ratings),
    uncertainty: tendency === 'volatile' ? 12 : tendency === 'steady' ? 4 : 8,
    dev: devTrait(w, p),
  };
}
/**
 * Development traits, like a scouting department's growth label. They set how fast a player
 * closes the gap to his ceiling; higher ceilings are more often paired with faster growth.
 * Players see a trait as how fast he improves (DEV_LABELS), never the trait's own name.
 */
export const DEV_TRAITS = ['normal', 'impact', 'star', 'elite'] as const;
export type DevTrait = (typeof DEV_TRAITS)[number];
export const DEV_LABELS: Record<DevTrait, string> = {
  normal: 'Normal',
  impact: 'Fast',
  star: 'Very Fast',
  elite: 'Fastest',
};
export const DEV_GROWTH: Record<DevTrait, number> = {
  normal: 0.9,
  impact: 1,
  star: 1.2,
  elite: 1.4,
};
export function devTrait(
  w: World,
  p: Pick<Player, 'id' | 'potential'> & { dev?: DevTrait },
): DevTrait {
  if (p.dev && DEV_TRAITS.includes(p.dev)) return p.dev;
  const q = seeded(w.seed + ':dev:' + p.id)(),
    elite = cap((p.potential - 91) / 40, 0, 0.3),
    star = cap((p.potential - 76) / 80, 0.05, 0.35);
  return q < elite
    ? 'elite'
    : q < elite + star
      ? 'star'
      : q < elite + star + 0.3
        ? 'impact'
        : 'normal';
}
/**
 * Yearly growth a program's staff and facilities give an average player, before his own
 * variation. Most growth is shared across programs; better coaching adds to it.
 */
export function growthBase(development: number, facilities: number) {
  return 2.7 + (development * 0.65 + facilities * 0.35 - 60) / 80;
}
/**
 * The coordinator who teaches a player's side of the ball, and how much faster (or slower) than
 * an average coordinator his players grow. Developers teach best; recruiters a little less.
 */
export function unitCoach(w: World, p: Pick<Player, 'position' | 'school'>) {
  if (p.position === 'K' || p.position === 'P') return { coach: undefined, factor: 1 };
  const coach = staffOf(w, p.school)[OFFENSE.has(p.position) ? 'OC' : 'DC'];
  if (!coach) return { coach, factor: 1 };
  return { coach, factor: coachGrowth(coach) };
}
const OFFENSE = new Set(['QB', 'RB', 'WR', 'TE', 'OL']);
export function developmentInputs(w: World, p: Player) {
  const s = schoolOf(w, p.school),
    staff = staffProfile(w, p.school),
    identity = playerIdentity(w, p),
    tendency =
      identity.tendency === 'early'
        ? p.year < 2
          ? 1.25
          : 0.75
        : identity.tendency === 'late'
          ? p.year >= 2
            ? 1.35
            : 0.7
          : identity.tendency === 'volatile'
            ? 0.65 + seeded(w.seed + ':growth-curve:' + p.id + ':' + w.year)() * 0.8
            : 1;
  const dev = devTrait(w, p),
    unit = unitCoach(w, p);
  return {
    base: Math.min(
      5,
      growthBase(staff.development, s.attributes.facilities) *
        tendency *
        practiceDevelopment(w, p) *
        DEV_GROWTH[dev] *
        unit.factor,
    ),
    tendency,
    staff: staff.development,
    facilities: s.attributes.facilities,
    dev,
    coach: unit.coach?.name,
    coachFactor: unit.factor,
  };
}
export function reviewProgram(w: World, s: School) {
  const p = s.program!;
  if (p.reviewed >= w.year) return;
  const last = w.history[0]?.records?.find((r) => r.team === s.name),
    rate = last ? last.wins / Math.max(1, last.wins + last.losses) : 0.5;
  let style = p.style,
    reason = p.reason;
  if (s.cash < 0) {
    style = 'value';
    reason = 'Rebuild financial reserves';
  } else if (w.year - p.since >= p.patience) {
    if (rate > 0.7 && s.attributes.resources >= 68) {
      style = 'contender';
      reason = 'Recent results support a title push';
    } else if (rate < 0.4) {
      style = 'builder';
      reason = 'Rebuild after disappointing results';
    } else if (s.attributes.resources < 55) {
      style = 'value';
      reason = 'Compete through affordable roster value';
    }
  }
  if (style !== p.style) p.since = w.year;
  p.style = style;
  p.reason = reason;
  p.reviewed = w.year;
}
export function economicCosts(
  w: World,
  s: School,
  income: number,
  core: number,
  salary: number,
  coach: number,
) {
  const athletics = Math.round(Math.max(0, income - core - coach) * 0.42),
    reserveTarget = Math.max(5000000, (core + coach + salary + athletics) * 1.1),
    reserveDistribution = Math.round(Math.max(0, s.cash - reserveTarget) * 0.25),
    debtService = Math.round((Math.max(0, -s.cash) * TR.OVERDRAFT_RATE) / 100);
  return {
    athletics,
    reserveDistribution,
    debtService,
    reserveTarget,
    recurring: core + coach + salary + athletics,
    variable: reserveDistribution + debtService,
  };
}
export function decisionQueue(w: World) {
  // A commissioner runs no school: the member schools make these decisions, and the office's
  // own list is its agenda (commissioner.ts agenda).
  if (w.commissioner) return [];
  const s = schoolOf(w),
    b = budget(w),
    q: {
      title: string;
      detail: string;
      destination: 'team' | 'recruiting' | 'school' | 'world';
      section?: string;
      /** A basketball item opens that sport's screens. */
      sport?: HSport;
      /** Work for the whole department, not one sport. */
      school?: boolean;
    }[] = [];
  const invitations =
    w.membership?.responses.filter(
      (r) => r.year === w.year && r.school === w.user && ['invited', 'approved'].includes(r.status),
    ) || [];
  if (
    w.phase === 'review' &&
    (invitations.length || s.lastMove === undefined || w.year - s.lastMove >= 3)
  )
    q.push({
      title: invitations.length ? 'Review conference invitations' : 'Explore conference membership',
      school: true,
      detail: invitations.length
        ? invitations.length +
          (invitations.length === 1 ? ' offer expires' : ' offers expire') +
          ' when the next season begins.'
        : 'Apply to a conference or review expansion priorities before advancing.',
      destination: 'world',
      section: 'membership',
    });
  // A healthy reserve covers about a month of the school's own spending, so the warning scales
  // with the budget instead of flagging every smaller program on day one.
  const month = finance(w).recurring / 12;
  if (s.cash < month)
    q.push({
      title: 'Review school finances',
      school: true,
      detail:
        s.cash < 0
          ? 'School funds are negative. Discretionary investments are restricted.'
          : `School funds cover less than a month of spending (${money(month)}).`,
      destination: 'school',
      section: 'finances',
    });
  {
    // Idle money: cash that would still leave a CPU school's reserve after the cheapest school
    // tree node it could buy.
    const open = TREE.NODES.filter((n) => !TREE.blocked(w, w.user, n.key)),
      cheapest = Math.min(...open.map((n) => TREE.price(w, w.user, n.key)));
    if (open.length && s.cash - cheapest >= cpuReserve(w, w.user))
      q.push({
        title: 'Put school funds to work',
        school: true,
        detail: `${money(s.cash)} in school funds. School tree items start at ${money(cheapest)}.`,
        destination: 'school',
        section: 'tree',
      });
  }
  const gaps = roster(w).filter(
    (p) => p.end <= w.year + 1 && !rosterStatus(w, p).leaving && !rosterStatus(w, p).signedAway,
  ).length;
  if (gaps)
    q.push({
      title: 'Plan expiring contracts',
      detail:
        gaps === 1
          ? '1 contract expires after this season'
          : gaps + ' contracts expire after this season',
      destination: 'team',
      section: 'planning',
    });
  if (w.phase === 'regular') {
    const offered = w.recruits.filter(
      (r) => r.status === 'open' && r.offers.some((o) => o.school === w.user),
    ).length;
    if (b.spots >= 3 && !offered)
      q.push({
        title: 'Fill the roster',
        detail: `${b.spots} open spots next season · 0 offers out`,
        destination: 'recruiting',
      });
  }
  // Offers out where another school now leads, at a signing stop: that is when the board is
  // answered and settled (CPU schools make their last offers as it opens), so a lead that moves
  // during the season is never a weekly chore.
  if (['early', 'final', 'transfers'].includes(w.phase)) {
    const alert = outbid(
      [...w.recruits, ...w.transfers],
      w.user,
      (r) => recruitingSummary(w, r).leaders[0],
    );
    if (alert)
      q.unshift({
        title: alert.title,
        detail: alert.detail,
        destination: 'recruiting',
        section: 'offered',
      });
  }
  if (['early', 'final', 'transfers'].includes(w.phase))
    q.unshift({
      title: 'Review signing decisions',
      detail: 'Finalize offers before resolving this deadline.',
      destination: 'recruiting',
    });
  const projected = rosterLimitOf(w, w.user) - b.spots,
    floor = floorOf(w, w.user);
  if (['departures', 'transfers', 'development', 'final'].includes(w.phase) && projected < floor)
    q.unshift({
      title: `Roster projects to ${projected} players`,
      detail:
        w.phase === 'final'
          ? `Sign more players before signing day, or approve your staff's picks. Walk-ons fill the rest.`
          : `Re-sign expiring players or add transfers and recruits. Short of ${floor}, walk-ons fill the rest.`,
      destination: w.phase === 'transfers' ? 'recruiting' : 'team',
      section: w.phase === 'transfers' ? undefined : 'planning',
    });
  if (b.available < 0)
    q.unshift({
      title: 'Player commitments exceed allocation',
      detail: 'Raise the player budget or reduce unsigned plans.',
      destination: 'school',
      section: 'finances',
    });
  const head = staffOf(w).HC;
  if (
    head &&
    hotCoach(head) &&
    (head.retained ?? 0) < w.year &&
    !['regular', 'early'].includes(w.phase) &&
    jobAppeal(w, w.user) < 85
  )
    q.push({
      title: 'Keep your head coach',
      detail:
        head.name +
        ' is drawing interest from bigger programs. An extension keeps him through the carousel.',
      destination: 'team',
      section: 'staff',
    });
  if (!['regular', 'early'].includes(w.phase)) {
    const wanted = (['OC', 'DC'] as const).filter((role) => coordinatorInterest(w, w.user, role));
    if (wanted.length)
      q.push({
        title: wanted.length === 2 ? 'Keep your coordinators' : 'Keep your coordinator',
        detail:
          wanted.map((role) => staffOf(w)[role]!.name).join(' and ') +
          (wanted.length === 2 ? ' are' : ' is') +
          ' drawing interest after a top-25 season. An extension keeps them through the carousel.',
        destination: 'team',
        section: 'staff',
      });
  }
  {
    const open = agendaReport(w).filter((a) => !a.done);
    const pledge = open.find((a) => a.pledge);
    if (pledge && w.phase !== 'regular')
      q.push({
        title: 'Boosters pledge ' + money(pledge.pledge),
        school: true,
        detail: pledge.title + ' before next season’s settlement and the pledge is paid.',
        destination: 'school',
        section: 'fans',
      });
  }
  if (s.coach.end <= w.year + 1)
    q.push({
      title: 'Review coaching staff',
      detail: 'Your head coach contract ends ' + s.coach.end + '.',
      destination: 'team',
      section: 'staff',
    });
  // A TV renewal is work only when the athletic director can act on it: a deal before the
  // members waits on their ballot on the Votes tab; with Conference agenda they can send one there
  // themselves in the deal's last season. Otherwise the conference brings its own pick.
  const c = conferenceOf(w, w.user),
    tvBallot = c && CV.openTvBallot(w, c);
  if (tvBallot && tvBallot.votes[w.user] === undefined && tvBallot.by !== w.user)
    q.push({
      title: 'Vote on the TV deal',
      school: true,
      detail: CV.describe(w, tvBallot) + ' is before the ' + c.name + ' members.',
      destination: 'world',
      section: 'votes',
    });
  else if (
    c?.tv &&
    !tvBallot &&
    c.tv.end <= w.year + 1 &&
    CV.setsAgenda(w, w.user, 'football') &&
    !CV.openBallots(w).some((b) => b.by === w.user)
  )
    q.push({
      title: 'Send a TV deal to the vote',
      school: true,
      detail:
        c.tv.end <= w.year
          ? c.name + ' is on a one-year bridge deal until it signs a new TV agreement.'
          : c.name + ' rights expire ' + c.tv.end + '.',
      destination: 'world',
      section: 'media',
    });
  // Basketball shares the list, tagged by sport, after the most pressing football items.
  const teamTabs = new Set(Object.values(TEAM_TAB)),
    hoops: typeof q = hoopsDecisions(w).map((d) => ({
      title: d.title,
      detail: d.detail,
      destination:
        d.section && teamTabs.has(d.section)
          ? ('team' as const)
          : d.section === 'season'
            ? ('world' as const)
            : ('recruiting' as const),
      section:
        d.section === 'season'
          ? 'ballot'
          : d.section && teamTabs.has(d.section)
            ? d.section
            : undefined,
      sport: d.sport,
    }));
  if (!hasSport(w, 'football')) return [...q.filter((d) => d.school), ...hoops].slice(0, 6);
  return [...q.slice(0, 4), ...hoops.slice(0, 2), ...q.slice(4)].slice(0, 6);
}
export function recruitingFit(w: World, p: Recruit, o: Offer) {
  const ps = roster(w, o.school).filter((x) => x.position === p.position),
    outgoing = ps.filter((x) => rosterStatus(w, x).leaving || rosterStatus(w, x).signedAway),
    fit = fitBreakdown(w, p, o),
    positive = fit.rows
      .filter((r) => !['money', 'term'].includes(r.key))
      .sort((a, b) => b.points - a.points)
      .slice(0, 2),
    years = Array.from({ length: o.years }, (_, i) => ({
      year: w.year + 1 + i,
      room:
        financialBidRoom(w, o.school, i) +
        (p.player && p.origin === o.school && p.player.end > w.year + 1 + i ? p.player.salary : 0) -
        o.amount,
    }));
  return {
    scheme: schemeFit(w, p, o.school),
    position: p.position,
    returning: ps.length - outgoing.length,
    expiring: ps.filter((x) => x.end <= w.year + 1).length,
    readiness: grade(RT.overall(p.position, p.ratings)),
    reasons: positive.map((r) => r.label + ' ' + grade(r.score)),
    term:
      p.preferences.duration === 'security'
        ? 'Prefers multiyear security'
        : 'Prefers short-term flexibility',
    years,
  };
}
export function explainChoice(w: World, p: Recruit, school: string) {
  const o = p.offers.find((o) => o.school === school);
  if (!o) return 'Existing contract retained';
  const f = fitBreakdown(w, p, o),
    top = f.rows
      .slice()
      .sort((a, b) => b.points - a.points)
      .slice(0, 3);
  return top
    .map((r) =>
      r.key === 'money'
        ? 'Compensation fit'
        : r.key === 'term'
          ? p.preferences.duration === 'security'
            ? 'Contract security'
            : 'Contract flexibility'
          : r.label + ' ' + grade(r.score),
    )
    .join(' · ');
}
export function seasonOutlook(w: World, name = w.user) {
  const rank = 1 + w.schools.filter((s) => power(w, s.name) > power(w, name)).length,
    mates = conferenceOf(w, name)?.teams || [name],
    conferenceRank = 1 + mates.filter((n) => power(w, n) > power(w, name)).length,
    ps = roster(w, name),
    // Each position group is graded on its best three players.
    positions = FOOTBALL_POSITIONS.map((position) => {
      const top = ps
        .filter((p) => p.position === position)
        .sort((a, b) => b.ability - a.ability)
        .slice(0, 3);
      const score = top.reduce((n, p) => n + p.ability / top.length, 0);
      return { position, score, grade: grade(score) };
    }).sort((a, b) => b.score - a.score),
    p = schoolOf(w, name).program;
  return {
    rank,
    conferenceRank,
    conferenceSize: mates.length,
    style: p?.style || 'builder',
    reason: p?.reason || '',
    positions,
    strengths: positions.filter((p) => /^[AB]/.test(p.grade)).slice(0, 3),
    weaknesses: positions
      .filter((p) => /^[DF]/.test(p.grade))
      .slice(-3)
      .reverse(),
  };
}
export function weeklyStories(w: World, week: number) {
  const result: { title: string; detail: string; school: string }[] = [];
  for (const g of w.season.games.filter((g) => g.week === week && g.winner)) {
    const loser = g.winner === g.home ? g.away : g.home,
      gap = power(w, loser) - power(w, g.winner!);
    if (gap >= 10)
      result.push({
        title: g.winner + ' upsets ' + loser,
        detail:
          'Week ' +
          week +
          ' · ' +
          (g.awayScore === undefined || g.homeScore === undefined
            ? 'Picked result'
            : Math.max(g.awayScore, g.homeScore) + '–' + Math.min(g.awayScore, g.homeScore)) +
          ' · ' +
          grade(power(w, g.winner!)) +
          ' defeats ' +
          grade(power(w, loser)),
        school: g.winner!,
      });
    else if (
      !w.commissioner &&
      isRivalry(w, g.home, g.away) &&
      (g.home === w.user || g.away === w.user)
    )
      result.push({
        title: g.winner + ' takes the rivalry',
        detail: g.away + ' at ' + g.home + ' · Week ' + week,
        school: g.winner!,
      });
  }
  return (
    result
      // a commissioner's stand-in school is not theirs, so it gets no head start
      .sort((a, b) =>
        w.commissioner ? 0 : Number(b.school === w.user) - Number(a.school === w.user),
      )
      .slice(0, 3)
  );
}
export function seasonSummary(w: World, name = w.user) {
  const h = w.history[0],
    record = h?.records?.find((r) => r.team === name);
  if (!record) return null;
  const older = w.history[1]?.records?.find((r) => r.team === name),
    // the full record, with title games, bowls and the playoff; standings are regular season only
    line = (w.heritage?.seasons[name] || []).find((l) => l[0] === h.year);
  return {
    year: h.year,
    record: line ? line[1] + '–' + line[2] : record.wins + '–' + record.losses,
    net: record.income - record.spending,
    power: grade(record.power),
    change: older ? record.wins - older.wins : null,
    champion: h.champion,
    closing: record.closing,
  };
}

// A reach is a financial/preference decision, not a ban based on conference labels.
export function targetAssessment(
  w: World,
  p: Recruit,
  name: string,
  amount: number,
  years: number,
  knownOffers = p.offers,
) {
  const view = targetView(w, p, name, amount, years, knownOffers),
    { eligible, reason } = targetRule(w, p, name, amount, years, view),
    coverage = amount / view.market();
  return {
    eligible,
    reason,
    schoolFit: grade(view.fit().schoolFit),
    reach: eligible ? (coverage < 0.8 ? 'Reach' : 'Realistic') : 'Unrealistic',
    expectedMarket: view.market(),
  };
}
/** The eligibility half of targetAssessment, for CPU passes that need nothing else. */
export function canTarget(
  w: World,
  p: Recruit,
  name: string,
  amount: number,
  years: number,
  knownOffers = p.offers,
) {
  return targetRule(w, p, name, amount, years, targetView(w, p, name, amount, years, knownOffers))
    .eligible;
}
// Fit and market estimates are computed only when a rule reads them; most CPU targets are
// settled by the funding check alone.
function targetView(
  w: World,
  p: Recruit,
  name: string,
  amount: number,
  years: number,
  knownOffers: Offer[],
) {
  let fit: ReturnType<typeof scoreTarget> | undefined,
    estimates: Offer[] | undefined,
    market: number | undefined;
  const rivals = () =>
    (estimates ??= knownOffers
      .filter((o) => o.school !== name)
      .map((o) => ({ ...o, amount: o.amount * (0.85 + seeded(p.id + o.school)() * 0.3) })));
  return {
    fit: () => (fit ??= scoreTarget(w, p, name, amount, years)),
    market: () =>
      (market ??= Math.max(
        (p.stars >= 5 ? 1000000 : p.stars === 4 ? 500000 : p.stars === 3 ? 180000 : 50000) *
          (p.position === 'QB' ? 1.25 : ['K', 'P'].includes(p.position) ? 0.55 : 1),
        ...rivals().map((o) => o.amount),
      )),
    // Scoring every rival offer is the costliest step, so it runs only when a rule needs it.
    competitionGap: () => {
      const known = rivals();
      return known.length
        ? Math.max(...known.map((o) => fitBreakdown(w, p, o).score)) -
            (fit ??= scoreTarget(w, p, name, amount, years)).score
        : 0;
    },
  };
}
function scoreTarget(w: World, p: Recruit, name: string, amount: number, years: number) {
  const fit = fitBreakdown(w, p, { school: name, amount, years }),
    nonPay = fit.rows.filter((r) => !['money', 'term'].includes(r.key)),
    weight = nonPay.reduce((n, r) => n + r.weight, 0),
    geo = fit.rows.find((r) => r.key === 'geography')!.score,
    roots = fit.rows.find((r) => r.key === 'roots')!.score,
    schoolFit = nonPay.reduce((n, r) => n + r.points, 0) / Math.max(0.001, weight);
  return {
    score: fit.score,
    schoolFit,
    geo,
    compelling:
      schoolFit >= 78 &&
      (geo >= 70 || roots >= 80 || nonPay.some((r) => r.weight >= 0.08 && r.score >= 90)),
  };
}
function targetRule(
  w: World,
  p: Recruit,
  name: string,
  amount: number,
  years: number,
  view: ReturnType<typeof targetView>,
) {
  const s = schoolOf(w, name),
    elite = p.stars >= 4 || (!!p.player && p.rating >= 80);
  for (let i = 0; i < years; i++)
    if (financialBidRoom(w, name, i) < amount)
      return { eligible: false, reason: 'Outside available contract funding' };
  if (p.fee > 0 && p.fee > s.cash && p.origin !== name)
    return { eligible: false, reason: 'Outside available contract funding' };
  const fallback = { eligible: true, reason: 'Fits the program’s needs and recruiting range' };
  if (!elite) return fallback;
  const coverage = amount / view.market();
  if (coverage < 0.5 && p.preferences.money >= 0.6)
    return { eligible: false, reason: 'Compensation expectations exceed a credible bid' };
  const fit = view.fit();
  if (coverage < 0.65 && fit.schoolFit < 70 && !fit.compelling)
    return { eligible: false, reason: 'School fit does not justify the financial reach' };
  const remoteNonPower = conferenceOf(w, name)?.tier !== 'power' && fit.geo < 55;
  if (remoteNonPower && fit.schoolFit < 75 && coverage < 0.85)
    return {
      eligible: false,
      reason: 'Distant prospect with weak school fit and a stronger market',
    };
  if (coverage < 0.9 && !fit.compelling && view.competitionGap() > 8 + (s.program?.risk ?? 0.5) * 4)
    return { eligible: false, reason: 'Existing competition is beyond a credible reach' };
  if (coverage < 0.8)
    return {
      eligible: true,
      reason: fit.compelling
        ? 'Selective reach supported by strong personal fit'
        : 'A competitive reach within the school’s resources',
    };
  return fallback;
}
