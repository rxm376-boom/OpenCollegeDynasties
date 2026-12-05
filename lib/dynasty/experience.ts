import { explainChoice } from './program';
import type { World, Recruit } from './engine';
import { classStats, incomingClass, recruitEvaluation } from './recruiting';
import * as DM from './det-math';
import type { HSport } from './hoops/types';
export type SigningDecision = {
  reason?: string;
  id: string;
  name: string;
  position: string;
  state: string;
  stars: number;
  rating: number;
  /** A basketball transfer's overall, shown in place of the composite he doesn't have. */
  overall?: number;
  rank: number;
  school: string;
  outcome: 'signed' | 'retained' | 'missed';
  annual: number | null;
  years: number | null;
};
export type SigningReport = {
  id: string;
  year: number;
  stage: 'early' | 'final' | 'transfers';
  /** Basketball deadlines name their sport; football's leave it out. */
  sport?: HSport;
  school: string;
  rows: SigningDecision[];
  national: SigningDecision[];
  totalDecisions: number;
  signed: number;
  retained: number;
  missed: number;
  unsigned: number;
  annual: number;
  rankBefore: number | null;
  rankAfter: number | null;
  classGrade: string;
};
export function signingReport(before: World, after: World): SigningReport {
  const transfer = before.phase === 'transfers',
    old = transfer ? before.transfers : before.recruits,
    pool = transfer ? after.transfers : after.recruits,
    ids = new Set(old.filter((p) => p.status === 'open').map((p) => p.id)),
    newTargets = new Set(
      pool
        .filter((p) => p.offers.some((o) => o.school === before.user) || after.board.includes(p.id))
        .map((p) => p.id),
    ),
    targets = new Set(
      old
        .filter(
          (p) =>
            ids.has(p.id) &&
            (p.offers.some((o) => o.school === before.user) ||
              before.board.includes(p.id) ||
              newTargets.has(p.id)),
        )
        .map((p) => p.id),
    ),
    newly = pool.filter((p) => ids.has(p.id) && p.status === 'signed' && p.commitment),
    sorted = incomingClass(after)
      .slice()
      .sort((a, b) => recruitEvaluation(b) - recruitEvaluation(a) || DM.byText(a.id, b.id)),
    ranks = new Map(sorted.map((p, i) => [p.id, i + 1]));
  const decision = (p: Recruit): SigningDecision => {
    const own = p.commitment === before.user,
      o = p.offers.find((o) => o.school === p.commitment);
    return {
      reason: explainChoice(after, p, p.commitment!),
      id: p.id,
      name: p.name,
      position: p.position,
      state: p.state,
      stars: p.stars,
      rating: p.rating,
      rank: ranks.get(p.id) || p.rank,
      school: p.commitment!,
      outcome: own ? (p.origin === before.user ? 'retained' : 'signed') : 'missed',
      annual: own ? (o?.amount ?? 0) : null,
      years: own ? (o?.years ?? 1) : null,
    };
  };
  const own = newly
      .filter((p) => p.commitment === before.user || targets.has(p.id))
      .map(decision)
      .sort((a, b) => a.rank - b.rank),
    rank = (w: World) => {
      const own = classStats(w, w.user);
      return own.count
        ? 1 + w.schools.filter((s) => classStats(w, s.name).points > own.points).length
        : null;
    },
    stats = classStats(after, after.user);
  return {
    id: after.id + ':' + after.year + ':' + before.phase + ':' + (before.revision + 1),
    year: before.year,
    stage: before.phase as SigningReport['stage'],
    school: before.user,
    rows: own.slice(0, 250),
    national: newly
      .slice()
      .sort((a, b) => recruitEvaluation(b) - recruitEvaluation(a) || DM.byText(a.id, b.id))
      .slice(0, 40)
      .map(decision),
    totalDecisions: own.length,
    signed: own.filter((r) => r.outcome === 'signed').length,
    retained: own.filter((r) => r.outcome === 'retained').length,
    missed: own.filter((r) => r.outcome === 'missed').length,
    unsigned: pool.filter((p) => p.status === 'open' && targets.has(p.id)).length,
    annual: own.filter((r) => r.outcome !== 'missed').reduce((n, r) => n + (r.annual || 0), 0),
    rankBefore: rank(before),
    rankAfter: rank(after),
    classGrade: stats.grade,
  };
}
