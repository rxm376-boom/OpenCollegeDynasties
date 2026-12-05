// How a signing class is scored and ranked, one rule for both sports: every signee is valued on the
// ability scale (a transfer by his ability, a high-school prospect by his recruiting composite read
// onto that scale), and the class counts its best signee most and each one after a little less, so a
// class of a few great players outranks a pile of lesser ones.
import * as DM from './det-math';

/** How much less each signee after the best counts toward a class score. */
export const CLASS_DECAY = 0.9;

/** A high-school prospect's recruiting composite (0–100) on the ability scale: the quality it
 * describes, not his readiness. */
export function compositeEvaluation(n: number) {
  return Math.max(
    0,
    Math.min(
      100,
      n >= 98
        ? 85 + (n - 98) * 7
        : n >= 90
          ? 72 + ((n - 90) * 12) / 7
          : n >= 80
            ? 60 + ((n - 80) * 11) / 9
            : 38 + (Math.max(0, n - 65) * 20) / 14,
    ),
  );
}

/** A class's score from its signees' evaluations. */
export const classPoints = (evaluations: number[]) =>
  evaluations
    .map((e) => DM.pow(e, 2) / 100)
    .sort((a, b) => b - a)
    .reduce((n, v, i) => n + v * DM.pow(CLASS_DECAY, i), 0);

/** Each school's class rank from its score, best first; a school with no signee has no rank. */
export function rankClasses(scores: Map<string, number>) {
  const order = [...scores.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || DM.byText(a[0], b[0]));
  return new Map(order.map(([t], i) => [t, i + 1]));
}
