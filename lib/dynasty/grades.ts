/** Shared display bands and explicit grade inputs. Simulation still uses numeric ratings. */
export const GRADE_OPTIONS = [
  'A+',
  'A',
  'A-',
  'B+',
  'B',
  'B-',
  'C+',
  'C',
  'C-',
  'D+',
  'D',
  'D-',
  'F',
] as const;
export type Grade = (typeof GRADE_OPTIONS)[number];
const values: Record<Grade, number> = {
  'A+': 97,
  A: 90,
  'A-': 86,
  'B+': 83,
  B: 78,
  'B-': 73,
  'C+': 70,
  C: 66,
  'C-': 61,
  'D+': 57,
  D: 52,
  'D-': 46,
  F: 38,
};
export const isGrade = (g: unknown): g is Grade =>
  typeof g === 'string' && (GRADE_OPTIONS as readonly string[]).includes(g);
export const grade = (n: number): Grade =>
  n >= 94
    ? 'A+'
    : n >= 89
      ? 'A'
      : n >= 85
        ? 'A-'
        : n >= 81
          ? 'B+'
          : n >= 76
            ? 'B'
            : n >= 72
              ? 'B-'
              : n >= 68
                ? 'C+'
                : n >= 64
                  ? 'C'
                  : n >= 60
                    ? 'C-'
                    : n >= 55
                      ? 'D+'
                      : n >= 50
                        ? 'D'
                        : n >= 45
                          ? 'D-'
                          : 'F';
export const gradeValue = (g: string) => (isGrade(g) ? values[g] : 66);
/** Interpolate within the product win-rate targets; do not treat + as an entire letter tier. */
export function ratingWinProbability(
  a: number,
  b: number,
  anchors = [
    [0, 0.5],
    [12, 0.9],
    [24, 0.95],
    [38, 0.99],
    [52, 0.995],
  ],
) {
  const delta = a - b,
    gap = Math.abs(delta);
  let odds = anchors[anchors.length - 1][1];
  for (let i = 1; i < anchors.length; i++) {
    const [x, y] = anchors[i],
      [px, py] = anchors[i - 1];
    if (gap === x) {
      odds = y;
      break;
    }
    if (gap < x) {
      odds = py + ((y - py) * (gap - px)) / (x - px);
      break;
    }
  }
  return delta < 0 ? 1 - odds : odds;
}

export const gradeWinProbability = (a: string, b: string) =>
  ratingWinProbability(gradeValue(a), gradeValue(b));

/**
 * FBS against FCS: the odds fall away faster with the rating gap than between FBS teams. FCS
 * teams win about 20% against D-grade FBS teams and almost never against B and up.
 */
/** Rating points the FBS side gets against an FCS team for its deeper scholarship roster. */
export const CROSS_DIVISION_FBS_EDGE = 7;
export const CROSS_DIVISION_ANCHORS = [
  [0, 0.5],
  [5, 0.8],
  [10, 0.92],
  [15, 0.975],
  [20, 0.993],
  [30, 0.999],
];

/** Move the favorite ten percentage points toward an even game, never past 50/50. */
export function rivalryWinProbability(p: number) {
  return p >= 0.5 ? Math.max(0.5, p - 0.1) : Math.min(0.5, p + 0.1);
}
/** Invert the shared odds curve so rivalry affects plays, without selecting a winner. */
export function rivalryRatingGap(delta: number) {
  const target = rivalryWinProbability(ratingWinProbability(Math.abs(delta), 0)),
    anchors = [
      [0, 0.5],
      [12, 0.9],
      [24, 0.95],
      [38, 0.99],
      [52, 0.995],
    ];
  if (target <= 0.5) return 0;
  for (let i = 1; i < anchors.length; i++) {
    const [x, y] = anchors[i],
      [px, py] = anchors[i - 1];
    if (target <= y) return Math.sign(delta) * (px + ((x - px) * (target - py)) / (y - py));
  }
  return delta;
}
/** The grade of a group (a conference): the average of its members' grades. */
export const averageGrade = (grades: (string | undefined)[]): Grade | undefined => {
  const known = grades.filter(isGrade);
  return known.length ? grade(known.reduce((a, g) => a + values[g], 0) / known.length) : undefined;
};
