// Basketball staff beyond the head coach: two assistants who add to recruiting and development,
// contract extensions, a coaching change with a buyout, and coaches whose careers follow them
// from school to school.
import type { HAssistant, HCoach, HProgram, HSportState, HTenure } from './types';
import * as RC from './recruiting';
import { hoopsName } from './names';
import { gauss } from './players';
import { baseOf, news } from './program';
import { events } from './season';
import * as DM from '../det-math';

export type Role = 'rec' | 'dev';
export const ROLE_LABEL: Record<Role, string> = {
  rec: 'Recruiting coordinator',
  dev: 'Player development coach',
};
/** Points an assistant adds to the head coach's recruiting or development rating. */
export const assistantBonus = (a?: HAssistant) => (a ? Math.round((a.rating - 55) * 0.35) : 0);
export const recBonus = (prog: HProgram) => assistantBonus(prog.staff?.rec);
export const devBonus = (prog: HProgram) =>
  assistantBonus(prog.staff?.dev) + SUPPORT_DEV[supportOf(prog).performance];
export const staffPay = (prog: HProgram) =>
  (prog.staff?.rec?.salary ?? 0) +
  (prog.staff?.dev?.salary ?? 0) +
  SUPPORT_COSTS.recruiting[supportOf(prog).recruiting] +
  SUPPORT_COSTS.performance[supportOf(prog).performance];

/** Support departments, priced like football's at basketball's scale: the yearly cost above or
 * below the standard staff the budget already includes. */
export type Department = 'recruiting' | 'performance';
export const SUPPORT_COSTS: Record<Department, number[]> = {
  recruiting: [-100_000, 0, 200_000, 500_000],
  performance: [-150_000, 0, 300_000, 700_000],
};
/** Showcase visits the recruiting department adds, and points performance adds to development. */
export const SUPPORT_VISITS = [-2, 0, 2, 4];
export const SUPPORT_DEV = [-2, 0, 2, 4];
export const supportOf = (prog: HProgram) => prog.support ?? { recruiting: 1, performance: 1 };
export function setSupport(s: HSportState, school: string, department: unknown, level: unknown) {
  const n = Number(level);
  if ((department !== 'recruiting' && department !== 'performance') || ![0, 1, 2, 3].includes(n))
    throw Error('Choose a department and a level from lean to elite.');
  const prog = s.programs[school];
  prog.support = { ...supportOf(prog), [department]: n };
}

/** Three candidates for an assistant job this year, from a solid hire to a star. */
export function assistantPool(s: HSportState, school: string, role: Role): HAssistant[] {
  const r = RC.rngFor(`hstaff:${s.sport}:${s.year}:${school}:${role}`),
    base = baseOf(s.sport, s.programs[school], school).coach;
  return [52, 64, 76].map((q) => {
    const rating = Math.max(40, Math.min(92, Math.round(q + gauss(r) * 4)));
    return {
      name: hoopsName(r),
      rating,
      salary: Math.round((Math.max(60_000, base * 0.09) * DM.pow(rating / 64, 3)) / 5000) * 5000,
      end: s.year + 3,
    };
  });
}
export function hireAssistant(s: HSportState, school: string, role: unknown, index: unknown) {
  if (role !== 'rec' && role !== 'dev') throw Error('Choose an assistant role.');
  const pick = assistantPool(s, school, role)[Number(index)];
  if (!pick) throw Error('Choose a candidate.');
  const prog = s.programs[school];
  prog.staff = { ...prog.staff, [role]: pick };
  news(s, school, 0, `You hired ${pick.name} as ${ROLE_LABEL[role].toLowerCase()}.`);
}
export function releaseAssistant(s: HSportState, school: string, role: unknown) {
  if (role !== 'rec' && role !== 'dev') throw Error('Choose an assistant role.');
  const prog = s.programs[school],
    a = prog.staff?.[role];
  if (!a) throw Error('That job is already open.');
  charge(prog, Math.round(a.salary * Math.max(0, a.end - s.year) * 0.5));
  delete prog.staff![role];
}

/** A buyout lands on the season's books if they're still open, otherwise the next season's. */
function charge(prog: HProgram, amount: number) {
  const m = prog.money?.[0];
  if (m && !m.paid) {
    m.exp += amount;
    m.net -= amount;
    m.delta -= amount;
  } else prog.buyout = (prog.buyout ?? 0) + amount;
}
/** The window for a coaching decision: after the season ends and before the carousel. */
export function changeWindow(s: HSportState) {
  const list = events(s.sport),
    awards = list.findIndex((e) => e.key === 'awards'),
    carousel = list.findIndex((e) => e.key === 'carousel');
  return s.step > awards && s.step <= carousel;
}
/** Extend the head coach: two to five more years, with a raise that grows with the term. */
export function extendCoach(s: HSportState, school: string, years: unknown) {
  const n = Number(years);
  if (!Number.isInteger(n) || n < 2 || n > 5) throw Error('Extend for two to five years.');
  const prog = s.programs[school],
    c = prog.coach;
  if (prog.leaving) throw Error('Your coach is already leaving.');
  if (c.end >= s.year + n) throw Error('The contract already runs that long.');
  c.end = s.year + n;
  c.salary = Math.round((c.salary * (1.03 + 0.02 * n)) / 1000) * 1000;
  news(s, school, 0, `${c.name} signed an extension through ${c.end}–${(c.end + 1) % 100}.`);
}
export const buyoutOf = (s: HSportState, c: HCoach) =>
  Math.round(c.salary * Math.max(0, c.end - s.year) * 0.6);
/** Move on from the head coach: the buyout is paid with next season's books and the job joins
 * the carousel, where you pick from a short list. */
export function replaceCoach(s: HSportState, school: string) {
  if (!changeWindow(s))
    throw Error('Coaching changes happen between the end of the season and the carousel.');
  const prog = s.programs[school];
  if (prog.leaving) throw Error('Your coach is already leaving.');
  if (s.poach?.[school]) throw Error('Answer the offer for your coach first.');
  charge(prog, buyoutOf(s, prog.coach));
  prog.leaving = 'replaced';
  news(s, school, 0, `You moved on from ${prog.coach.name}.`);
}

/** Puts a coach in a program's job, closing the old coach's tenure. A coach arriving from
 * another school carries the career along. */
export function install(s: HSportState, school: string, next: HCoach, from?: string): HCoach {
  const prog = s.programs[school],
    old = prog.coach,
    why = (prog.leaving ?? 'parted') as HTenure['why'];
  prog.coaches = [
    ...(prog.coaches || []),
    { ...tenureOf(s, school, old), name: old.name, why },
  ].slice(-20);
  const c: HCoach = { ...next, sw: 0, sl: 0, st: 0 };
  if (from) c.stints = [...(next.stints || []), tenureOf(s, from, next)].slice(-8);
  prog.coach = c;
  return c;
}
const tenureOf = (s: HSportState, school: string, c: HCoach) => ({
  school,
  from: c.since,
  to: s.year,
  w: c.sw ?? 0,
  l: c.sl ?? 0,
  t: c.st ?? 0,
});
