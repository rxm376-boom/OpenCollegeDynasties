import { careerStep } from './careers';
import type { World, School } from './engine';
import { newsId } from './engine';
import {
  seeded,
  schoolOf,
  schoolFact,
  conferenceOf,
  power,
  money,
  randomName,
  offenseFor,
  DEFENSE_SYSTEMS,
  isHuman,
  staffRuns,
  delegated,
} from './engine';
import { programPrestige } from './recruiting';
import * as P from './program';
import { joinCoachingTree } from './school-tree';
import * as REL from './relations';
import * as DM from './det-math';
import * as DIV from './divisions';

/**
 * The coaching market. Every school employs a head coach and two coordinators, each a
 * persistent person with an age, a rating, a specialty, scheme backgrounds and a record.
 * After each season CPU schools renew, fire and hire; openings cascade down the ladder,
 * successful coaches move up, and a hot coach can leave your program unless you extend him.
 */
export type CoachRole = 'HC' | 'OC' | 'DC';
export type Coach = {
  id: string;
  name: string;
  age: number;
  rating: number;
  style: 'recruiter' | 'developer' | 'balanced';
  offense: string;
  defense: string;
  role: CoachRole;
  school: string | null;
  salary: number;
  end: number;
  since: number;
  wins: number;
  losses: number;
  titles: number;
  seasons: number;
  /** Win percentage (0–100) of his last head coaching seasons, oldest first. */
  recent: number[];
  former?: string;
  /** Season in which his current school last extended him. */
  retained?: number;
  /** A coordinator's national rank for his unit (points scored or allowed), oldest first. */
  unit?: number[];
};
export type Coaching = { version: 1; next: number; coaches: Coach[] };
export type Support = { recruiting: number; performance: number };
export const ROLE_LABELS: Record<CoachRole, string> = {
  HC: 'Head coach',
  OC: 'Offensive coordinator',
  DC: 'Defensive coordinator',
};
export const SUPPORT_LEVELS = ['Lean', 'Standard', 'Expanded', 'Elite'];
/** Annual cost above (or below) the standard staff that operations already include. */
export const SUPPORT_COSTS: Record<keyof Support, number[]> = {
  recruiting: [-500000, 0, 1000000, 2500000],
  performance: [-750000, 0, 1500000, 3500000],
};
const STYLES = ['recruiter', 'developer', 'balanced'] as const;
const cap = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const round = (n: number, step = 25000) => Math.round(n / step) * step;
/** Market salary for a head coach of a given rating. */
export const headAsk = (rating: number) =>
  round(600000 + DM.pow(cap(rating - 40, 0, 59) / 55, 1.8) * 7000000);
export const askFor = (rating: number, role: CoachRole) =>
  role === 'HC' ? headAsk(rating) : round(headAsk(rating) * 0.3, 5000);
/** The largest head coach salary a school's athletics revenue and resources support. */
export const salaryBudget = (s: School) =>
  round(
    Math.min(
      12000000,
      Math.max(900000, (schoolFact(s.name).athleticsRevenue || 40000000) * 0.035),
    ) *
      (0.75 + s.attributes.resources / 200),
  );
/** How attractive a job is to coaches, 0–100. */
export function jobAppeal(w: World, name: string) {
  const s = schoolOf(w, name);
  return Math.round(
    programPrestige(w, name) * 0.45 +
      s.attributes.resources * 0.25 +
      s.attributes.facilities * 0.15 +
      (conferenceOf(w, name)?.tier === 'power' ? 15 : 0),
  );
}
/** Win percentage the school's program strength makes a fair expectation. */
export function expectation(w: World, name: string) {
  // Against the schools it plays: an FCS program's rank among FBS schools is not its bar.
  const division = DIV.divisionOf(w, name),
    peers = w.schools.filter((s) => DIV.divisionOf(w, s.name) === division),
    mine = power(w, name),
    rank = 1 + peers.filter((s) => power(w, s.name) > mine).length;
  return 0.8 - (0.6 * (rank - 1)) / Math.max(1, peers.length - 1);
}
function systems(w: World, name: string) {
  // Same draw as the scheme background, so a coach's record and his playbook agree.
  const r = seeded(w.seed + ':coach-systems:' + name);
  return {
    offense: offenseFor(r()) as string,
    defense: DEFENSE_SYSTEMS[Math.floor(r() * DEFENSE_SYSTEMS.length)].id as string,
  };
}
function create(
  w: World,
  st: Coaching,
  r: () => number,
  fields: Pick<Coach, 'rating' | 'role' | 'school' | 'salary' | 'end'> & Partial<Coach>,
): Coach {
  const name = fields.name || randomName(r),
    age = fields.age ?? 34 + Math.floor(r() * 24),
    seasons = fields.role === 'HC' ? Math.floor(r() * Math.max(1, (age - 36) / 2)) : 0,
    pct = cap(0.3 + (fields.rating - 45) / 90 + (r() - 0.5) * 0.2, 0.1, 0.9),
    wins = Math.round(seasons * 12 * pct);
  const c: Coach = {
    id: 'coach-' + st.next++,
    name,
    age,
    style: STYLES[Math.floor(r() * 3)],
    ...systems(w, name),
    since: w.year,
    wins,
    losses: seasons * 12 - wins,
    titles: 0,
    seasons,
    recent: seasons ? [Math.round(pct * 100)] : [],
    ...fields,
  };
  st.coaches.push(c);
  return c;
}
type Modifiers = { key: string; coaching: number; recruiting: number; development: number };
const indexes = new WeakMap<
  Coach[],
  {
    byId: Map<string, Coach>;
    staff: Map<string, Partial<Record<CoachRole, Coach>>>;
    mods: Map<School, Modifiers>;
  }
>();
function index(w: World) {
  const coaches = w.coaching?.coaches || [];
  let i = indexes.get(coaches);
  if (!i) {
    i = { byId: new Map(), staff: new Map(), mods: new Map() };
    for (const c of coaches) {
      i.byId.set(c.id, c);
      if (c.school) {
        const row = i.staff.get(c.school) || {};
        row[c.role] = c;
        i.staff.set(c.school, row);
      }
    }
    indexes.set(coaches, i);
  }
  return i;
}
const reindex = (w: World) => indexes.delete(w.coaching!.coaches);
export const coachById = (w: World, id: string) => index(w).byId.get(id);
export const staffOf = (w: World, name = w.user) => index(w).staff.get(name) || {};
export const supportOf = (s: School): Support => s.support || { recruiting: 1, performance: 1 };
/** Creates the coaching world for a new dynasty, and keeps head coaches in sync. */
export function initializeCoaching(w: World) {
  if (!w.coaching) {
    const st: Coaching = { version: 1, next: 1, coaches: [] };
    w.coaching = st;
    for (const s of w.schools) {
      const r = seeded(w.seed + ':coaching:' + s.name),
        head = create(w, st, r, {
          name: s.coach.name,
          rating: Math.round(s.attributes.coaching),
          role: 'HC',
          school: s.name,
          salary: s.coach.salary,
          end: s.coach.end,
          age: 40 + Math.floor(r() * 24),
        });
      head.since = w.year - Math.floor(r() * Math.min(head.seasons + 1, 8));
      if (s.coach.style) head.style = s.coach.style;
      s.coach.id = head.id;
      s.coach.style = head.style;
      for (const role of ['OC', 'DC'] as const) {
        // A coordinator is a step below his head coach: the best of them earn head jobs by
        // their units' results, not by starting out level with the man they work for.
        const rating = Math.round(cap(s.attributes.coaching - 10 + (r() * 8 - 4), 35, 95));
        create(w, st, r, {
          rating,
          role,
          school: s.name,
          salary: askFor(rating, role),
          end: w.year + 1 + Math.floor(r() * 3),
          age: 32 + Math.floor(r() * 24),
        });
      }
    }
    const r = seeded(w.seed + ':coaching:free');
    for (let i = 0; i < 30; i++) {
      const rating = Math.round(45 + r() * 33);
      create(w, st, r, {
        rating,
        role: r() < 0.5 ? 'HC' : r() < 0.5 ? 'OC' : 'DC',
        school: null,
        salary: 0,
        end: w.year,
        age: 38 + Math.floor(r() * 24),
        former: w.schools[Math.floor(r() * w.schools.length)].name,
      });
    }
  }
  const st = w.coaching;
  for (const s of w.schools) {
    let head = s.coach.id ? coachById(w, s.coach.id) : undefined;
    if (!head || head.school !== s.name || head.role !== 'HC') {
      head = create(w, st, seeded(w.seed + ':coaching:' + s.name + ':' + w.year), {
        name: s.coach.name,
        rating: Math.round(s.attributes.coaching),
        role: 'HC',
        school: s.name,
        salary: s.coach.salary,
        end: s.coach.end,
      });
      reindex(w);
      s.coach.id = head.id;
    }
    // Commissioner edits to the coaching grade carry to the coach himself.
    head.rating = Math.round(s.attributes.coaching);
    head.name = s.coach.name;
    head.salary = s.coach.salary;
    head.end = s.coach.end;
    s.coach.style ??= head.style;
    head.style = s.coach.style;
  }
  return st;
}
/**
 * Staff modifiers for a school, relative to an average staff: coordinators better than the
 * head coach improve game preparation, and support departments add recruiting and development.
 */
export function staffModifiers(w: World, name: string): Modifiers {
  const s = schoolOf(w, name),
    cache = index(w).mods,
    known = cache.get(s),
    base = s.attributes.coaching;
  if (known && known.key.startsWith(base + ':')) return known;
  const staff = staffOf(w, name),
    oc = staff.OC?.rating ?? base,
    dc = staff.DC?.rating ?? base,
    support = supportOf(s),
    value = {
      key: [
        base + ':' + oc,
        dc,
        staff.OC?.style,
        staff.DC?.style,
        support.recruiting,
        support.performance,
      ].join(','),
      coaching: ((oc + dc) / 2 - base) * 0.6 + (playCallers(staff) ? 1 : 0),
      recruiting:
        (support.recruiting - 1) * 3 +
        [staff.OC, staff.DC].filter((c) => c?.style === 'recruiter').length * 1.5,
      development: (support.performance - 1) * 4,
    };
  cache.set(s, value);
  return value;
}
/**
 * How much faster a coordinator's players grow than under a first-time coordinator: each point
 * of rating helps, developers teach best and recruiters a little less. Coordinators sit a step
 * below head coaches, about 65 in the middle, so the middle of the country grows players about
 * 5% faster than the floor.
 */
export function coachGrowth(c: Pick<Coach, 'rating' | 'style'>) {
  return cap(
    1 +
      (c.rating - 60) / 110 +
      (c.style === 'developer' ? 0.1 : c.style === 'recruiter' ? -0.03 : 0),
    0.8,
    1.3,
  );
}
/** A unit's game-day coaching: 60% its coordinator (the play caller), 40% the head coach. */
export function unitGameDay(head: number, c?: Pick<Coach, 'rating' | 'style'>) {
  if (!c) return head;
  return (
    Math.round(Math.min(100, head * 0.4 + c.rating * 0.6 + (c.style === 'balanced' ? 2 : 0)) * 10) /
    10
  );
}
/** What a coordinator changes for his school, for the staff screen. */
export function coordinatorImpact(w: World, school: string, role: 'OC' | 'DC') {
  const c = staffOf(w, school)[role],
    head = schoolOf(w, school).attributes.coaching;
  return {
    gameDay: unitGameDay(head, c),
    growth: c ? coachGrowth(c) : 1,
    rank: c?.unit?.at(-1),
  };
}
const playCallers = (staff: Partial<Record<CoachRole, Coach>>) =>
  staff.OC?.style === 'balanced' || staff.DC?.style === 'balanced';
/** Annual staff cost beyond the head coach: coordinators and support departments. */
export function staffCosts(w: World, name: string, year = w.year) {
  const s = schoolOf(w, name),
    staff = staffOf(w, name),
    support = supportOf(s),
    coordinators = (['OC', 'DC'] as const).reduce(
      (n, role) => n + (staff[role] && staff[role]!.end > year ? staff[role]!.salary : 0),
      0,
    );
  return {
    coordinators,
    support:
      SUPPORT_COSTS.recruiting[support.recruiting] + SUPPORT_COSTS.performance[support.performance],
    strength: (s.strength ?? 0) * 350000,
  };
}
const buyout = (c: Coach, year: number) => Math.round(Math.max(0, c.end - year) * c.salary * 0.25);
function log(w: World, s: School, label: string, n: number) {
  n = Math.round(n);
  if (!n) return;
  s.cash += n;
  s.ledger.unshift({ year: w.year, label, amount: n });
  s.ledger = s.ledger.slice(0, 60);
}
function news(w: World, title: string, detail = '') {
  w.news.unshift({
    id: newsId(w, 'staff'),
    year: w.year,
    title,
    detail,
  });
  w.news = w.news.slice(0, 70);
}
function assign(
  w: World,
  c: Coach,
  school: string,
  role: CoachRole,
  salary: number,
  years: number,
) {
  c.former = c.school || c.former;
  c.school = school;
  c.role = role;
  c.salary = salary;
  c.end = w.year + years;
  c.since = w.year;
  delete c.retained;
  if (role === 'HC') {
    const s = schoolOf(w, school);
    s.coach = { id: c.id, name: c.name, salary, end: c.end, style: c.style };
    s.attributes.coaching = c.rating;
  }
  reindex(w);
}
function release(w: World, c: Coach) {
  c.former = c.school || c.former;
  c.school = null;
  c.salary = 0;
  c.end = w.year;
  c.since = w.year;
  delete c.retained;
  reindex(w);
}
/**
 * The level of a position coach a school would promote to coordinator: a first-time coordinator
 * at his own level. A big program spots talent a little better, but he isn't made in its head
 * coach's image; he rises only by his own growth path.
 */
const promotedRating = (w: World, s: School, r: () => number) =>
  Math.round(cap(60 + r() * 12 + (P.coachingLevel(w, s) - 70) * 0.25, 35, 92));
function promote(w: World, school: string, role: 'OC' | 'DC', rating: number, r: () => number) {
  create(w, w.coaching!, r, {
    rating,
    role,
    school,
    salary: askFor(rating, role),
    end: w.year + 2 + Math.floor(r() * 2),
    age: 31 + Math.floor(r() * 14),
  });
  reindex(w);
}
/**
 * Fills an open coordinator job. A CPU staff hires the way it hires a head coach: the best
 * coordinator it can afford who sees the job as a step up, or a coach out of work (a fired head
 * coach can call plays), and promotes from its own staff only when no one on the market beats
 * that. Taking a coordinator opens his old job, which is filled the same way. A person's school
 * promotes a position coach and hires its own replacement in Team → Staff.
 */
function backfill(w: World, school: string, role: 'OC' | 'DC', r: () => number, depth = 0) {
  const s = schoolOf(w, school),
    inside = promotedRating(w, s, r);
  if (!staffRuns(w, school) || depth > 8) return promote(w, school, role, inside, r);
  const appeal = jobAppeal(w, school),
    budget = salaryBudget(s) * 0.3,
    pick = (w.coaching?.coaches || [])
      .filter((c) => {
        if (c.school === school) return false;
        if (!c.school) return c.rating <= appeal + 50;
        return (
          c.role === role &&
          staffRuns(w, c.school) &&
          (c.retained ?? 0) < w.year - 1 &&
          jobAppeal(w, c.school) + 5 < appeal
        );
      })
      .map((c) => ({ c, ask: askFrom(w, c, school, role) }))
      .filter((x) => x.ask <= budget)
      .map((x) => ({
        ...x,
        score:
          x.c.rating + ((x.c.unit?.at(-1) ?? 99) <= 25 ? 2 : 0) - (x.c.school ? 0 : 1) + r() * 4,
      }))
      .sort((a, b) => b.score - a.score || DM.byText(a.c.id, b.c.id))[0];
  if (!pick || pick.c.rating < inside) return promote(w, school, role, inside, r);
  const from = pick.c.school;
  assign(w, pick.c, school, role, pick.ask, 2 + Math.floor(r() * 2));
  if (from) backfill(w, from, role, r, depth + 1);
}
/** Promotes the better coordinator after the head coach leaves a person's school. */
function interim(w: World, r: () => number, reason: string, school = w.user) {
  const s = schoolOf(w, school),
    staff = staffOf(w, school),
    pick = [staff.OC, staff.DC]
      .filter((c): c is Coach => !!c)
      .sort((a, b) => b.rating - a.rating)[0];
  if (pick) {
    const role = pick.role as 'OC' | 'DC';
    assign(w, pick, school, 'HC', Math.max(pick.salary, 1500000), 1);
    backfill(w, school, role, r);
  } else {
    const c = create(w, w.coaching!, r, {
      rating: 55,
      role: 'HC',
      school: null,
      salary: 0,
      end: w.year,
    });
    assign(w, c, school, 'HC', 1800000, 1);
  }
  news(
    w,
    s.coach.name + ' named interim head coach' + (w.league ? ' at ' + school : ''),
    reason + ' Hire a permanent head coach in Team → Staff, or keep the interim staff.',
  );
}
/** True when a head coach's recent results make him a target for a bigger job. */
export function hotCoach(c: Coach) {
  const recent = c.recent.slice(-2);
  return (
    c.rating >= 74 && recent.length > 0 && recent.reduce((n, x) => n + x, 0) / recent.length >= 70
  );
}
function candidates(w: World, school: string, role: CoachRole) {
  const appeal = jobAppeal(w, school);
  return (w.coaching?.coaches || []).filter((c) => {
    if (c.school === school) return false;
    if (!c.school) return c.rating <= appeal + 50;
    if (role !== 'HC') return c.role === role && jobAppeal(w, c.school) + 5 < appeal;
    if (c.role !== 'HC')
      return (
        c.rating >= 55 &&
        c.rating <= appeal + 45 &&
        (staffRuns(w, c.school) || (c.retained ?? 0) < w.year - 1)
      );
    if (!staffRuns(w, c.school))
      return hotCoach(c) && (c.retained ?? 0) < w.year - 1 && appeal >= jobAppeal(w, c.school) + 10;
    return w.year - c.since >= 2 && jobAppeal(w, c.school) + 8 < appeal && hotCoach(c);
  });
}
/** Salary a candidate asks from a school: the market rate, plus a premium to leave a job. */
export function askFrom(w: World, c: Coach, school: string, role: CoachRole) {
  // A coordinator takes a discount for his first head coaching job.
  if (role === 'HC' && c.role !== 'HC' && c.school)
    return round(Math.max(c.salary * 1.4, headAsk(c.rating) * 0.7), 5000);
  const base = askFor(c.rating, role),
    premium = c.school && c.role === role ? 1.1 : 1;
  return Math.max(round(base * premium, 5000), role === c.role ? c.salary : 0);
}
function fill(w: World, school: string, r: () => number, openings: string[]) {
  const s = schoolOf(w, school),
    budget = salaryBudget(s),
    pool = candidates(w, school, 'HC')
      .map((c) => ({ c, ask: askFrom(w, c, school, 'HC') }))
      .filter((x) => x.ask <= budget)
      .map((x) => ({
        ...x,
        score:
          x.c.rating +
          ((x.c.recent.at(-1) ?? 50) - 50) * 0.08 +
          (x.c.age < 50 ? 1 : 0) -
          (x.c.school ? 0 : 1.5) +
          r() * 4,
      }))
      .sort((a, b) => b.score - a.score || DM.byText(a.c.id, b.c.id));
  let pick = pool[0];
  if (!pick || pick.c.rating < P.coachingLevel(w, s) - 12) {
    const rating = Math.round(cap(P.coachingLevel(w, s) - 4 + (r() * 12 - 6), 40, 92)),
      c = create(w, w.coaching!, r, {
        rating,
        role: 'OC',
        school: null,
        salary: 0,
        end: w.year,
        age: 36 + Math.floor(r() * 16),
      });
    pick = { c, ask: Math.min(budget, askFor(rating, 'HC')), score: rating };
  }
  const c = pick.c,
    from = c.school,
    fromRole = c.role,
    fee = from && fromRole === 'HC' ? buyout(c, w.year) : 0;
  if (fee) {
    log(w, s, 'Coach contract buyout · ' + c.name, -fee);
    log(w, schoolOf(w, from!), 'Coach departure buyout · ' + c.name, fee);
  }
  // A new job doesn't change how good a coach is: he brings his own level and growth path.
  assign(w, c, school, 'HC', pick.ask, 4 + Math.floor(r() * 3));
  s.attributes.coaching = c.rating;
  if (from && fromRole === 'HC') {
    if (isHuman(w, from)) {
      joinCoachingTree(w, from, { name: c.name, role: 'HC', to: school, toRole: 'HC' });
      news(
        w,
        c.name + ' leaves ' + from + ' for ' + school,
        `${school} paid ${money(fee)} to buy out his contract.`,
      );
    }
    if (staffRuns(w, from)) openings.push(from);
    else interim(w, r, c.name + ' left for ' + school + '.', from);
  } else if (from) {
    backfill(w, from, fromRole as 'OC' | 'DC', r);
    if (isHuman(w, from))
      joinCoachingTree(w, from, { name: c.name, role: fromRole, to: school, toRole: 'HC' });
    if (isHuman(w, from))
      news(
        w,
        (w.league ? from + ' ' : 'Your ') +
          ROLE_LABELS[fromRole].toLowerCase() +
          ' is now head coach at ' +
          school,
        c.name +
          ' leaves. A position coach was promoted to replace him; you can hire a new one in Team → Staff.',
      );
  }
  if (jobAppeal(w, school) >= 70 || (from && isHuman(w, from)))
    news(
      w,
      school + ' hires ' + c.name,
      (from ? 'From ' + from + ' (' + ROLE_LABELS[fromRole].toLowerCase() + '). ' : '') +
        money(pick.ask) +
        ' a year.',
    );
}
/**
 * How each school's offense and defense did last season: rank in points scored and allowed per
 * game among the schools of its division, the teams it plays.
 */
export function unitResults(w: World, last = w.history.find((h) => h.year === w.year - 1)) {
  const out = new Map<string, { rank: number }>();
  if (!last?.games?.length || !last.records?.length) return out;
  const totals = new Map<string, { for: number; against: number; games: number }>();
  for (const g of last.games) {
    if (!g.winner) continue;
    for (const [team, scored, allowed] of [
      [g.home, g.homeScore ?? 0, g.awayScore ?? 0],
      [g.away, g.awayScore ?? 0, g.homeScore ?? 0],
    ] as const) {
      const t = totals.get(team) || { for: 0, against: 0, games: 0 };
      t.for += scored;
      t.against += allowed;
      t.games++;
      totals.set(team, t);
    }
  }
  const divisions = new Map<string, typeof last.records>();
  for (const r of last.records)
    if (totals.get(r.team)?.games) {
      const d = DIV.divisionOf(w, r.team);
      divisions.set(d, [...(divisions.get(d) || []), r]);
    }
  for (const teams of divisions.values()) {
    if (teams.length < 2) continue;
    const offense = teams.map((r) => totals.get(r.team)!.for / totals.get(r.team)!.games),
      defense = teams.map((r) => -totals.get(r.team)!.against / totals.get(r.team)!.games),
      rank = (values: number[], i: number) => 1 + values.filter((x) => x > values[i]).length;
    teams.forEach((r, i) => {
      out.set(r.team + ':OC', { rank: rank(offense, i) });
      out.set(r.team + ':DC', { rank: rank(defense, i) });
    });
  }
  return out;
}
/** The offseason carousel. Runs once at the start of each season, after the year turns over. */
/** `titles`: each school's titles last season (conference and national, see E.coachCareer). */
export function carousel(w: World, titles: Map<string, number>) {
  const st = initializeCoaching(w),
    r = seeded(w.seed + ':carousel:' + w.year),
    last = w.history.find((h) => h.year === w.year - 1);
  const units = unitResults(w, last);
  for (const c of st.coaches) {
    c.age++;
    const unit = c.school && c.role !== 'HC' ? units.get(c.school + ':' + c.role) : undefined;
    // A unit's results show what its coordinator is (the market reads them); they don't change
    // what he is.
    if (unit) c.unit = [...(c.unit || []), unit.rank].slice(-3);
    if (c.school && c.role === 'HC' && last?.records) {
      const rec = last.records.find((x) => x.team === c.school);
      if (rec) {
        const pct = rec.wins / Math.max(1, rec.wins + rec.losses);
        c.wins += rec.wins;
        c.losses += rec.losses;
        c.seasons++;
        c.titles += titles.get(c.school) ?? 0;
        c.recent = [...c.recent, Math.round(pct * 100)].slice(-3);
      }
    }
    // Each coach follows his own growth path, and age is the only way down (see careers.ts).
    c.rating = Math.round(cap(c.rating + careerStep('football:' + c.id, c.age, r), 30, 99));
    if (c.school && c.role === 'HC') schoolOf(w, c.school).attributes.coaching = c.rating;
  }
  // Retirements.
  const openings: string[] = [];
  for (const c of st.coaches.slice()) {
    if (c.age >= 70 || (c.age >= 64 && r() < 0.2) || (!c.school && c.age >= 62)) {
      if (c.school && c.role === 'HC') {
        if (!staffRuns(w, c.school)) interim(w, r, c.name + ' retired.', c.school);
        else openings.push(c.school);
      } else if (c.school) backfill(w, c.school, c.role as 'OC' | 'DC', r);
      st.coaches.splice(st.coaches.indexOf(c), 1);
      reindex(w);
    }
  }
  // CPU renewals and firings; coordinators renew quietly.
  for (const c of st.coaches.slice()) {
    if (!c.school) continue;
    if (c.role !== 'HC') {
      if (c.end <= w.year) c.end = w.year + 2;
      continue;
    }
    if (!staffRuns(w, c.school) || openings.includes(c.school)) continue;
    const s = schoolOf(w, c.school),
      expected = expectation(w, c.school) * 100,
      recent = c.recent.slice(-2),
      form = recent.length ? recent.reduce((n, x) => n + x, 0) / recent.length : expected,
      patience = s.program?.patience ?? 3;
    if (w.year - c.since >= patience && form < expected - 18) {
      log(w, s, 'Coach contract buyout · ' + c.name, -buyout(c, w.year));
      openings.push(c.school);
      release(w, c);
    } else if (c.end <= w.year) {
      if (form >= expected - 8 && c.age < 66) {
        c.end = w.year + 4;
        c.salary = Math.max(c.salary, headAsk(c.rating));
        s.coach.end = c.end;
        s.coach.salary = c.salary;
      } else {
        openings.push(c.school);
        release(w, c);
      }
    }
  }
  poachCoordinators(w, r, units);
  const user = staffOf(w).HC;
  if (user && user.end <= w.year && !delegated(w, w.user)) {
    release(w, user);
    interim(w, r, user.name + "'s contract expired.");
  }
  // Fill openings, most attractive jobs first; a coach who moves up opens his old job.
  for (let guard = 0; openings.length && guard < 400; guard++) {
    openings.sort((a, b) => jobAppeal(w, b) - jobAppeal(w, a) || DM.byText(a, b));
    fill(w, openings.shift()!, r, openings);
  }
  // Unemployed coaches leave the market after three years.
  st.coaches = st.coaches.filter((c) => c.school || w.year - c.since < 3);
  reindex(w);
}
/**
 * A coordinator whose unit ranked in the national top 25 draws interest from bigger programs
 * until his school extends him. `season` is the settled season the interest comes from.
 */
export function coordinatorInterest(w: World, school: string, role: 'OC' | 'DC', season = w.year) {
  const c = staffOf(w, school)[role],
    unit = unitResults(
      w,
      w.history.find((h) => h.year === season),
    ).get(school + ':' + role);
  return !!c && !!unit && unit.rank <= 25 && c.rating >= 60 && (c.retained ?? 0) < season;
}
/**
 * Bigger programs hire away the people's coordinators who drew interest and were not extended.
 * The school keeps the credit: the coach joins its coaching tree.
 */
function poachCoordinators(w: World, r: () => number, units: Map<string, { rank: number }>) {
  for (const h of w.schools) {
    if (staffRuns(w, h.name)) continue;
    for (const role of ['OC', 'DC'] as const) {
      const c = staffOf(w, h.name)[role],
        unit = units.get(h.name + ':' + role);
      if (!c || !unit || unit.rank > 25 || c.rating < 60 || (c.retained ?? 0) >= w.year - 1)
        continue;
      if (r() > 0.45) continue;
      const appeal = jobAppeal(w, h.name),
        bigger = w.schools
          .filter(
            (s) =>
              staffRuns(w, s.name) &&
              jobAppeal(w, s.name) >= appeal + 5 &&
              (staffOf(w, s.name)[role]?.rating ?? 0) < c.rating,
          )
          .sort((a, b) => jobAppeal(w, b.name) - jobAppeal(w, a.name) || DM.byText(a.name, b.name))
          .slice(0, 5);
      if (!bigger.length) continue;
      const to = bigger[Math.floor(r() * bigger.length)].name,
        old = staffOf(w, to)[role],
        salary = round(Math.max(c.salary * 1.2, askFor(c.rating, role)), 5000);
      if (old) release(w, old);
      assign(w, c, to, role, salary, 3);
      backfill(w, h.name, role, r);
      joinCoachingTree(w, h.name, { name: c.name, role, to, toRole: role });
      news(
        w,
        (w.league ? h.name + "'s " : 'Your ') +
          ROLE_LABELS[role].toLowerCase() +
          ' leaves for ' +
          to,
        c.name +
          ' takes the same job at ' +
          to +
          ' for ' +
          money(salary) +
          ' a year. He joins your coaching tree; a position coach was promoted to replace him.',
      );
    }
  }
}
/** Coaches the user can hire for a role, with their asking terms. */
export function market(w: World, role: CoachRole) {
  const offseason = ['departures', 'transfers', 'development', 'final', 'review'].includes(w.phase),
    appeal = jobAppeal(w, w.user),
    current = staffOf(w)[role];
  return (w.coaching?.coaches || [])
    .filter((c) => c.school !== w.user)
    .filter((c) => {
      if (!c.school) return true;
      if (!offseason) return false;
      if (role === 'HC') return c.role !== 'HC' ? c.rating >= 50 : true;
      return c.role === role;
    })
    .map((c) => {
      const theirs = c.school ? jobAppeal(w, c.school) : 0,
        interested = !c.school
          ? c.rating <= appeal + 50
          : role === 'HC' && c.role !== 'HC'
            ? c.rating <= appeal + 45
            : appeal >= theirs + 5,
        ask = askFrom(w, c, w.user, role);
      return {
        coach: c,
        ask,
        buyout: c.school && c.role === 'HC' ? buyout(c, w.year) : 0,
        interested,
        reason: interested
          ? c.school
            ? role === 'HC' && c.role !== 'HC'
              ? 'Ready for a head coaching job'
              : 'Sees your program as a step up'
            : 'Available now'
          : c.school
            ? 'Happy at ' + c.school
            : 'Waiting for a bigger job',
        upgrade: current ? c.rating - current.rating : c.rating,
      };
    })
    .sort((a, b) => b.coach.rating - a.coach.rating || DM.byText(a.coach.id, b.coach.id));
}
export function hireTerms(w: World, id: string, role: CoachRole, years: number) {
  const c = coachById(w, id),
    current = staffOf(w)[role],
    errors: string[] = [];
  if (!c)
    return {
      coach: c,
      current,
      salary: 0,
      release: 0,
      fee: 0,
      errors: ['Choose an available coach.'],
    };
  const option = market(w, role).find((x) => x.coach.id === id);
  if (!option) errors.push('This coach is not available for that role now.');
  else if (!option.interested) errors.push(option.reason + '.');
  const range = role === 'HC' ? [2, 6] : [1, 4];
  if (!Number.isInteger(years) || years < range[0] || years > range[1])
    errors.push(`Choose a ${range[0]}–${range[1]} year contract.`);
  const release = current ? buyout(current, w.year) : 0,
    fee = option?.buyout || 0,
    salary = option?.ask || 0,
    cash = schoolOf(w).cash;
  if (cash < release + fee + salary)
    errors.push('School funds must cover buyouts plus the first annual salary.');
  return { coach: c, current, salary, release, fee, errors };
}
function hire(w: World, id: string, role: CoachRole, years: number) {
  const t = hireTerms(w, id, role, years);
  if (t.errors.length) throw Error(t.errors[0]);
  const c = t.coach!,
    s = schoolOf(w),
    r = seeded(w.seed + ':hire:' + w.year + ':' + w.revision),
    from = c.school,
    fromRole = c.role;
  if (t.release) log(w, s, 'Coach contract termination · ' + t.current!.name, -t.release);
  if (t.fee) {
    log(w, s, 'Coach contract buyout · ' + c.name, -t.fee);
    log(w, schoolOf(w, from!), 'Coach departure buyout · ' + c.name, t.fee);
  }
  if (t.current) release(w, t.current);
  assign(w, c, w.user, role, t.salary, years);
  if (from) {
    if (!isHuman(w, from)) REL.onCoachHire(w, from, c.name);
    if (fromRole === 'HC') fill(w, from, r, []);
    else backfill(w, from, fromRole as 'OC' | 'DC', r);
  }
  news(
    w,
    w.user + ' hires ' + c.name,
    ROLE_LABELS[role] + ' · ' + money(t.salary) + ' a year through ' + c.end + '.',
  );
}
/** A light copy of the world with a coach in a role, for previews. */
export function hireScenario(w: World, id: string, role: CoachRole): World {
  const c = coachById(w, id)!,
    current = staffOf(w)[role],
    coaches = w.coaching!.coaches.map((x) =>
      x.id === c.id
        ? { ...x, school: w.user, role }
        : x.id === current?.id
          ? { ...x, school: null }
          : x,
    );
  return {
    ...w,
    coaching: { ...w.coaching!, coaches },
    schools: w.schools.map((s) =>
      s.name === w.user && role === 'HC'
        ? {
            ...s,
            coach: { ...s.coach, id: c.id, name: c.name, style: c.style },
            attributes: { ...s.attributes, coaching: c.rating },
          }
        : s,
    ),
  };
}
export function extensionTerms(w: World, role: CoachRole, years: number) {
  const c = staffOf(w)[role],
    errors: string[] = [];
  if (!c) return { coach: c, salary: 0, end: w.year, errors: ['No coach holds this role.'] };
  const range = role === 'HC' ? [2, 6] : [1, 4];
  if (!Number.isInteger(years) || years < range[0] || years > range[1])
    errors.push(`Choose a ${range[0]}–${range[1]} year extension.`);
  // An extension has to add years; keeping the same end date earns no retention.
  if (w.year + years <= c.end)
    errors.push(
      `${c.name}'s contract already runs through ${c.end}. Choose an extension past ${c.end}.`,
    );
  const salary = Math.max(c.salary, askFor(c.rating, role) * (hotCoach(c) ? 1.15 : 1));
  return { coach: c, salary: round(salary, 5000), end: w.year + years, errors };
}
export function setSupport(w: World, department: string, level: number) {
  if (!['recruiting', 'performance'].includes(department) || ![0, 1, 2, 3].includes(level))
    throw Error('Choose a department and a level from lean to elite.');
  const s = schoolOf(w);
  s.support = { ...supportOf(s), [department]: level };
  reindex(w);
}
/** CPU schools staff their support departments to match their strategy and means. */
export function cpuSupport(w: World) {
  for (const s of w.schools) {
    if (!staffRuns(w, s.name)) continue;
    const style = s.program?.style || 'builder',
      level =
        s.cash < 0
          ? 0
          : style === 'contender'
            ? s.cash > 40000000
              ? 3
              : 2
            : style === 'value'
              ? 0
              : 1;
    s.support = { recruiting: level, performance: level };
  }
  reindex(w);
}
/** Handles the staff actions. Returns false for actions this module does not own. */
export function staffAction(w: World, a: { type: string; [key: string]: unknown }) {
  switch (a.type) {
    case 'hireCoach':
      hire(w, String(a.id), (a.role as CoachRole) || 'HC', Number(a.years) || 5);
      return true;
    case 'extendCoach': {
      const role = (a.role as CoachRole) || 'HC',
        t = extensionTerms(w, role, Number(a.years) || 4);
      if (t.errors.length) throw Error(t.errors[0]);
      const c = t.coach!;
      c.salary = t.salary;
      c.end = t.end;
      c.retained = w.year;
      if (role === 'HC') {
        const s = schoolOf(w);
        s.coach.salary = c.salary;
        s.coach.end = c.end;
      }
      news(
        w,
        w.user + ' extends ' + c.name,
        ROLE_LABELS[role] + ' · ' + money(c.salary) + ' a year through ' + c.end + '.',
      );
      return true;
    }
    case 'supportStaff':
      setSupport(w, String(a.department), Number(a.level));
      return true;
  }
  return false;
}
