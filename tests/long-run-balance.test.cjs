// Long-run competitive balance: plays several full seasons with the default play-by-play
// engine and checks that the talent economy keeps a believable shape. It guards against the
// two failure modes seen before: every program regressing to the same strength, and elite
// recruits scattering at random instead of concentrating at strong programs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');

const SEASONS = 3;
const spread = (values) => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    mean,
    sd: Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length),
  };
};
const strengths = (w) => Object.fromEntries(w.schools.map((s) => [s.name, E.strength(w, s.name)]));
const ranked = (s) => Object.keys(s).sort((a, b) => s[b] - s[a]);

function play(seed) {
  let w = newWorld({ name: 'Balance', user: 'Coral Gables', seed });
  w = E.act(w, { type: 'settings', delegate: true });
  const start = strengths(w),
    seasons = [];
  for (let n = 0; n < SEASONS; n++) {
    const year = w.year,
      before = strengths(w);
    while (!(w.phase === 'playoff' && E.bracket(w).champion))
      w = E.act(
        w,
        w.phase === 'playoff' ? { type: 'simulateRound' } : { type: 'advance', target: 15 },
      );
    const games = w.season.games.filter((g) => g.winner),
      upsets = games.filter(
        (g) => g.winner !== (before[g.home] >= before[g.away] ? g.home : g.away),
      );
    while (w.year === year) w = E.act(w, { type: 'advance', target: 15 });
    const freshmen = w.players.filter((p) => p.year === 0 && !p.origin),
      blue = {};
    for (const p of freshmen) if (p.entryStars >= 4) blue[p.school] = (blue[p.school] || 0) + 1;
    const counts = Object.values(blue).sort((a, b) => b - a),
      total = counts.reduce((a, b) => a + b, 0);
    seasons.push({
      year,
      upsetRate: upsets.length / games.length,
      blueChips: total,
      topTenShare: counts.slice(0, 10).reduce((a, b) => a + b, 0) / total,
      strength: spread(Object.values(strengths(w))),
    });
  }
  return { start, end: strengths(w), opening: spread(Object.values(start)), seasons };
}

test(
  'talent stays stratified and elite programs persist across seasons',
  { timeout: 30 * 60 * 1000 },
  () => {
    const run = play('balance-b');
    const report = JSON.stringify(
      run.seasons.map((s) => ({ ...s, strength: s.strength.sd.toFixed(2) })),
    );
    // Opening rosters already sit near the level recruiting sustains, so the spread holds.
    for (const s of run.seasons) {
      assert.ok(s.strength.sd >= 4.5 && s.strength.sd <= 9, 'strength spread ' + report);
      assert.ok(Math.abs(s.strength.mean - run.opening.mean) <= 4, 'mean strength drift ' + report);
      // Favorites usually win, but not so often that the season is decided in advance.
      assert.ok(s.upsetRate >= 0.2 && s.upsetRate <= 0.4, 'upset rate ' + report);
      // Blue-chip prospects sign, and strong programs land a large but not total share. Recruits
      // weigh playing time, generational ones lean home and trailing staffs bid within their
      // budgets, so a year can dip near a quarter.
      assert.ok(s.blueChips >= 300, 'blue-chip signings ' + report);
      assert.ok(s.topTenShare >= 0.25 && s.topTenShare <= 0.7, 'blue-chip concentration ' + report);
    }
    const openingTop = ranked(run.start).slice(0, 10),
      finalTop = ranked(run.end).slice(0, 20);
    assert.ok(
      openingTop.filter((n) => finalTop.includes(n)).length >= 6,
      'opening top ten still in the top twenty: ' +
        openingTop.join(', ') +
        ' → ' +
        finalTop.join(', '),
    );
  },
);

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
