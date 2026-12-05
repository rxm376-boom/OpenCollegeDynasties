const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { E, F, load } = require('../scripts/football-test-build.cjs')();
const G = load('grades.js');
const X = load('football-execution.js');
const w = newWorld({
  name: 'Rivalry verification',
  user: 'Alabama',
  seed: 'rivalry-validation',
});
test('rivalries subtract ten percentage points from favorite odds with an even-game floor', () => {
  for (const [normal, expected] of [
    [0.99, 0.89],
    [0.95, 0.85],
    [0.9, 0.8],
    [0.6, 0.5],
    [0.55, 0.5],
    [0.5, 0.5],
  ]) {
    assert.ok(Math.abs(G.rivalryWinProbability(normal) - expected) < 1e-12);
    assert.ok(Math.abs(G.rivalryWinProbability(1 - normal) - (1 - expected)) < 1e-12);
  }
  for (let i = 0; i <= 1000; i++) {
    const p = i / 1000,
      r = G.rivalryWinProbability(p);
    assert.ok(Math.abs(r - 0.5) <= Math.abs(p - 0.5) + 1e-12);
  }
});
test('historical and custom rivalries affect forecasts symmetrically and disabling restores normal odds', () => {
  const v = structuredClone(w),
    plain = (a, b) => {
      const x = structuredClone(v);
      x.rivalryOverrides = [{ a, b, enabled: false }];
      return E.winProbability(x, a, b);
    };
  assert.equal(E.isRivalry(v, 'Alabama', 'Auburn Plains'), true);
  const p = plain('Alabama', 'Auburn Plains'),
    r = E.winProbability(v, 'Alabama', 'Auburn Plains');
  assert.ok(Math.abs(r - G.rivalryWinProbability(p)) < 1e-12);
  assert.ok(Math.abs(E.winProbability(v, 'Auburn Plains', 'Alabama') - (1 - r)) < 1e-12);
  v.rivalryOverrides = [{ a: 'Alabama', b: 'Auburn Plains', enabled: false }];
  assert.equal(E.winProbability(v, 'Alabama', 'Auburn Plains'), p);
  const q = E.winProbability(v, 'Alabama', 'State of Louisiana');
  v.rivalryOverrides.push({ a: 'Alabama', b: 'State of Louisiana', enabled: true });
  assert.ok(
    Math.abs(E.winProbability(v, 'Alabama', 'State of Louisiana') - G.rivalryWinProbability(q)) <
      1e-12,
  );
});
test('interactive matches snapshot rivalry status, persist it, and narrow play-level execution gaps', () => {
  const game = {
      id: 'rivalry-test',
      home: 'Alabama',
      away: 'Auburn Plains',
      week: 1,
      kind: 'conference',
      winner: null,
    },
    m = F.startMatch(w, game);
  assert.equal(m.rivalry, true);
  assert.equal(JSON.parse(JSON.stringify(m)).rivalry, true);
  for (const [school, rating] of [
    ['Alabama', 90],
    ['Auburn Plains', 78],
  ])
    for (const p of m.teams[school].players) {
      p.ratings = p.ratings.map(() => rating);
      p.ability = rating;
    }
  const normal = structuredClone(m);
  normal.rivalry = false;
  for (const school of [m.home, m.away]) {
    const p = m.teams[school].players.find((p) => p.position === 'QB');
    const a = X.executionAdjustment(m, p),
      b = X.executionAdjustment(normal, p);
    assert.ok(school === m.home ? a < b : a > b);
  }
  assert.equal(G.rivalryRatingGap(0), 0);
  assert.ok(Math.abs(G.rivalryRatingGap(12) - 9) < 1e-10);
  assert.ok(Math.abs(G.rivalryRatingGap(-12) + 9) < 1e-10);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
