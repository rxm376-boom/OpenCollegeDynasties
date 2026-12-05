const fail = () => {
  throw Error('Invalid dynasty save: football gameplay.');
};
const int = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;
const text = (s, n = 180) => typeof s === 'string' && s.length > 0 && s.length <= n;
const num = (n, a, b) => Number.isFinite(n) && n >= a && n <= b;
/** A game's weather (weather.ts). */
const weather = (w) =>
  !!w &&
  typeof w === 'object' &&
  num(w.temp, -60, 130) &&
  num(w.wind, 0, 80) &&
  num(w.dir, -10, 10) &&
  ['clear', 'cloudy', 'rain', 'snow'].includes(w.sky) &&
  typeof w.indoor === 'boolean';
/** Football ratings per player (ratings.ts FOOTBALL_RATINGS; a test keeps them equal). */
export const FOOTBALL_RATING_COUNT = 30;
const positions = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'];
const offenses = ['balanced', 'spread', 'air-raid', 'power', 'option'],
  defenses = ['even', 'odd', 'nickel'];
function plan(p) {
  if (
    !p ||
    !offenses.includes(p.offense) ||
    !defenses.includes(p.defense) ||
    !offenses.includes(p.coachOffense) ||
    !defenses.includes(p.coachDefense) ||
    !['slow', 'normal', 'hurry'].includes(p.tempo) ||
    !['balanced', 'offense', 'defense'].includes(p.practice) ||
    !['mixed', 'man', 'zone'].includes(p.coverage || 'mixed') ||
    ['runRate', 'aggression', 'pressure', 'rotation'].some((k) => !int(p[k], 0, 100)) ||
    !p.familiarity ||
    [...offenses, ...defenses].some(
      (k) => !Number.isFinite(p.familiarity[k]) || p.familiarity[k] < 0 || p.familiarity[k] > 100,
    ) ||
    Object.keys(p.familiarity).some((k) => ![...offenses, ...defenses].includes(k)) ||
    !text(p.learnedWeek, 12) ||
    !/^\d{4}:\d{1,2}$/.test(p.learnedWeek)
  )
    fail();
  if (
    p.depth &&
    Object.entries(p.depth).some(
      ([pos, ids]) =>
        !positions.includes(pos) ||
        !Array.isArray(ids) ||
        ids.length > 105 ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !text(id)),
    )
  )
    fail();
}
function events(rows, schools) {
  if (!Array.isArray(rows) || rows.length > 1005) fail();
  for (const [i, e] of rows.entries())
    if (
      !e ||
      e.n !== i + 1 ||
      !int(e.quarter, 1, 1000) ||
      !int(e.clock, 0, 900) ||
      !schools.includes(e.offense) ||
      !schools.includes(e.defense) ||
      e.offense === e.defense ||
      !int(e.spot, 0, 100) ||
      !int(e.down, 1, 4) ||
      !int(e.distance, 0, 110) ||
      !text(e.text, 1200) ||
      !int(e.homeScore, 0, 500) ||
      !int(e.awayScore, 0, 500) ||
      !int(e.afterSpot, 0, 100) ||
      !schools.includes(e.afterPossession) ||
      !int(e.afterDown, 1, 4) ||
      !int(e.afterDistance, 0, 110) ||
      (e.credits &&
        (!Array.isArray(e.credits) ||
          e.credits.length > 100 ||
          e.credits.some(
            (c) =>
              !Array.isArray(c) ||
              c.length !== 4 ||
              typeof c[0] !== 'string' ||
              c[0].length > 180 ||
              !schools.includes(c[1]) ||
              !int(c[2], 0, 28) ||
              // a return can start deep in an end zone: up to the field and both end zones
              !int(c[3], -110, 110),
          )))
    )
      fail();
}
function ledger(rows, lines, unassigned, schools, homeScore, awayScore) {
  const sums = new Map(),
    totals = Object.fromEntries(schools.map((s) => [s, Array(29).fill(0)]));
  for (const e of rows) {
    if (!Array.isArray(e.credits)) fail();
    for (const [id, school, index, delta] of e.credits) {
      const key = school + '|' + id,
        v = sums.get(key) || Array(29).fill(0);
      v[index] += delta;
      sums.set(key, v);
    }
  }
  for (const row of lines) {
    const k = row[3] + '|' + row[0],
      v = sums.get(k) || Array(29).fill(0);
    if (row[4].some((n, i) => n !== v[i])) fail();
    sums.delete(k);
    row[4].forEach((n, i) => (totals[row[3]][i] += n));
  }
  for (const school of schools) {
    const v = unassigned?.[school] || Array(29).fill(0),
      k = school + '|',
      expected = sums.get(k) || Array(29).fill(0);
    if (v.some((n, i) => n !== expected[i])) fail();
    sums.delete(k);
    v.forEach((n, i) => (totals[school][i] += n));
  }
  if ([...sums.values()].some((v) => v.some(Boolean))) fail();
  const points = (v) =>
    6 * (v[7] + v[10] + v[23] + v[24]) + 3 * v[14] + v[15] + 2 * (v[16] + v[17]);
  if (points(totals[schools[0]]) !== homeScore || points(totals[schools[1]]) !== awayScore) fail();
  const last = rows.at(-1);
  if (last && (last.homeScore !== homeScore || last.awayScore !== awayScore)) fail();
}
export function validateFootball(w) {
  if (w.football !== undefined) {
    const f = w.football;
    if (!f || f.version !== 1 || !f.teams || Object.keys(f.teams).length !== w.schools.length)
      fail();
    for (const s of w.schools) plan(f.teams[s.name]);
  }
  for (const b of Object.values(w.statistics?.boxes || {})) {
    if (b.engine !== undefined && b.engine !== 'plays-v1') fail();
    if (b.plays) {
      events(b.plays, [b.home, b.away]);
      ledger(b.plays, b.lines, b.unassigned, [b.home, b.away], b.homeScore, b.awayScore);
    }
  }
}
