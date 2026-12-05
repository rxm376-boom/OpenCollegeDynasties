// Coaching careers: each coach starts at his own level and follows a growth path of his own,
// seeded by who he is. About a third never get better than they were in their first jobs, about
// half improve a little each year into their forties, and a few keep improving fast. Everyone
// levels off, and age is the only thing that brings a coach down: some fade before sixty and some
// stay sharp into their seventies. Results don't rewrite a coach's ability and neither does a new
// job: they show how good he is, which is what the hiring market reads. Football and basketball
// coaches both follow it.
import { rngFor } from './hoops/recruiting';

export type GrowthPath = 'none' | 'some' | 'high';
/** A coach's path and its numbers: yearly growth until `growthEnds`, then a plateau, then a
 * yearly decline from `declineStarts`. */
export function careerPath(key: string) {
  const r = rngFor('career:' + key),
    roll = r(),
    path: GrowthPath = roll < 0.35 ? 'none' : roll < 0.85 ? 'some' : 'high',
    growth = path === 'none' ? 0 : path === 'some' ? 0.3 + r() * 0.5 : 1.2 + r() * 0.8;
  return {
    path,
    growth,
    growthEnds: 38 + Math.floor(r() * 13),
    declineStarts: 52 + Math.floor(r() * 18),
    decline: 0.3 + r() * 1.2,
  };
}
/** How many rating points a coach gains or loses in a year at `age`, fractional. */
export function careerDrift(key: string, age: number) {
  const c = careerPath(key);
  return age < c.growthEnds ? c.growth : age >= c.declineStarts ? -c.decline : 0;
}
/** A year's change in whole points: the fraction lands as a point with that chance, so a coach
 * gaining 0.4 a year gains a point in about two years of five. */
export function careerStep(key: string, age: number, r: () => number) {
  const arc = careerDrift(key, age);
  return Math.trunc(arc) + (r() < Math.abs(arc % 1) ? Math.sign(arc) : 0);
}
