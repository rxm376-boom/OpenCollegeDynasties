// The earliest season a universe file can start in: dated records are never older.
const Y0 = 1900;
const keys = [
  'passAttempts',
  'completions',
  'passYards',
  'passTD',
  'passINT',
  'rushAttempts',
  'rushYards',
  'rushTD',
  'receptions',
  'recYards',
  'recTD',
  'tackles',
  'sacks',
  'interceptions',
  'fieldGoals',
  'xp',
  'twoPoints',
  'safeties',
  'punts',
  'puntYards',
  'fumbles',
  'fumblesLost',
  'fumbleRecoveries',
  'defTD',
  'returnTD',
  'returnYards',
  'fieldGoalAttempts',
  'xpAttempts',
  'twoAttempts',
];
const fail = () => {
  throw Error('Invalid dynasty save: player statistics.');
};
const int = (v, a = 0, b = 1e9) => Number.isInteger(v) && v >= a && v <= b;
const text = (v, max = 180) => typeof v === 'string' && v.length > 0 && v.length <= max;
const vec = (v) =>
  Array.isArray(v) &&
  [20, 29].includes(v.length) &&
  v.every((n, i) => int(n, [2, 6, 9].includes(i) ? -100000 : 0)) &&
  v[1] <= v[0] &&
  v[3] <= v[1] &&
  v[4] <= v[0] - v[1] &&
  v[7] <= v[5] &&
  v[10] <= v[8];
const total = (b, school) => {
  const out = Array(29).fill(0);
  for (const row of b.lines) if (row[3] === school) row[4].forEach((n, i) => (out[i] += n));
  if (b.unassigned?.[school]) b.unassigned[school].forEach((n, i) => (out[i] += n));
  return out;
};
const points = (v) =>
  6 * (v[7] + v[10] + (v[23] || 0) + (v[24] || 0)) + 3 * v[14] + v[15] + 2 * (v[16] + v[17]);
const POSITIONS = new Set(['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P']);
/** A box score's lines are well formed and add up: passing matches receiving, the points match
 * the score, and interceptions thrown match the other side's. */
export function boxAddsUp(b) {
  for (const row of b.lines)
    if (
      !Array.isArray(row) ||
      row.length !== 5 ||
      !text(row[0]) ||
      !text(row[1]) ||
      !POSITIONS.has(row[2]) ||
      ![b.home, b.away].includes(row[3]) ||
      !vec(row[4])
    )
      return false;
  if (
    b.unassigned &&
    Object.entries(b.unassigned).some(([n, v]) => ![b.home, b.away].includes(n) || !vec(v))
  )
    return false;
  const h = total(b, b.home),
    a = total(b, b.away);
  for (const v of [h, a]) if (!vec(v) || v[2] !== v[9] || v[3] !== v[10]) return false;
  return points(h) === b.homeScore && points(a) === b.awayScore && h[4] === a[13] && a[4] === h[13];
}
export function validateStatistics(w) {
  const s = w.statistics;
  if (s === undefined) return;
  if (
    !s ||
    s.version !== 1 ||
    !int(s.year, Y0, w.year) ||
    !int(s.startYear, Y0, w.year) ||
    !int(s.startWeek, 1, 25) ||
    typeof s.partial !== 'boolean' ||
    (s.initialPartial !== undefined && typeof s.initialPartial !== 'boolean') ||
    !s.boxes ||
    Object.keys(s.boxes).length > (w.fcs ? 4000 : 2100) ||
    !s.careers ||
    Object.keys(s.careers).length > (w.fcs ? 90000 : 45000) ||
    !s.books ||
    Object.keys(s.books).length > w.schools.length ||
    !s.titles ||
    !s.teamRecords ||
    !s.milestones ||
    !Array.isArray(s.settled) ||
    s.settled.some((y) => !int(y, Y0, w.year)) ||
    new Set(s.settled).size !== s.settled.length ||
    !s.ignoredPlayoff ||
    Object.keys(s.ignoredPlayoff).length > 30
  )
    fail();
  const schools = new Set(w.schools.map((x) => x.name));
  for (const [id, b] of Object.entries(s.boxes)) {
    if (
      !text(id, 300) ||
      b.id !== id ||
      b.year !== s.year ||
      !int(b.week, 1, 30) ||
      !schools.has(b.home) ||
      !schools.has(b.away) ||
      b.home === b.away ||
      !int(b.homeScore, 0, 500) ||
      !int(b.awayScore, 0, 500) ||
      b.homeScore === b.awayScore ||
      typeof b.playoff !== 'boolean' ||
      typeof b.manual !== 'boolean' ||
      !Array.isArray(b.lines) ||
      b.lines.length > 2 * w.rosterLimit ||
      new Set(b.lines.map((r) => r[0])).size !== b.lines.length ||
      (b.summarized !== undefined && (b.summarized !== true || b.lines.length > 0))
    )
      fail();
    if (!boxAddsUp(b)) fail();
  }
  if (s.season !== undefined) {
    if (!Array.isArray(s.season) || s.season.length > 25000 || !s.settled.includes(s.year)) fail();
    const seen = new Set();
    for (const row of s.season) {
      if (
        !Array.isArray(row) ||
        row.length !== 5 ||
        !text(row[0]) ||
        !text(row[1]) ||
        !POSITIONS.has(row[2]) ||
        !schools.has(row[3]) ||
        !vec(row[4]) ||
        seen.has(row[3] + '|' + row[0])
      )
        fail();
      seen.add(row[3] + '|' + row[0]);
    }
  }
  for (const [k, c] of Object.entries(s.careers)) {
    if (
      !text(k, 300) ||
      !text(c.id) ||
      !text(c.name) ||
      !POSITIONS.has(c.position) ||
      !schools.has(c.school) ||
      k !== c.school + '|' + c.id ||
      typeof c.partial !== 'boolean' ||
      !c.years ||
      Object.entries(c.years).length > 6 ||
      Object.entries(c.years).some(([y, v]) => !int(Number(y), Y0, w.year) || !vec(v))
    )
      fail();
  }
  for (const [school, scopes] of Object.entries(s.books)) {
    if (
      !schools.has(school) ||
      !scopes ||
      Object.keys(scopes).some((k) => !['season', 'game', 'career'].includes(k))
    )
      fail();
    for (const metrics of Object.values(scopes))
      for (const [metric, rows] of Object.entries(metrics)) {
        if (
          !keys.includes(metric) ||
          !Array.isArray(rows) ||
          rows.length > 25 ||
          rows.some(
            (r) =>
              !Array.isArray(r) ||
              r.length !== 5 ||
              !text(r[0], 400) ||
              !text(r[1]) ||
              !int(r[2], Y0, w.year) ||
              !int(r[3], r[2], w.year) ||
              !int(r[4], 0, 1e7),
          ) ||
          new Set(rows.map((r) => r[0])).size !== rows.length
        )
          fail();
      }
  }
  for (const [school, ys] of Object.entries(s.titles))
    if (
      !schools.has(school) ||
      !Array.isArray(ys) ||
      ys.some((y) => !int(y, Y0, w.year)) ||
      new Set(ys).size !== ys.length
    )
      fail();
  for (const [school, r] of Object.entries(s.teamRecords))
    if (!schools.has(school) || !['wins', 'losses', 'seasons'].every((k) => int(r[k]))) fail();
  for (const [school, r] of Object.entries(s.milestones))
    if (!schools.has(school) || !['rush1000', 'rec1000', 'pass3000'].every((k) => int(r[k])))
      fail();
}
