// Presentation layer: the weekly recap, the full-screen moments, the trophy case, the Home
// headline and a coached game's three stars. Uses the grade winner model so a season is quick.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const MO = require('../' + out + '/moments.js');
const PS = require('../' + out + '/postseason.js');

const start = fast(newWorld({ name: 'Game feel', user: 'Alabama', seed: 'game-feel-test' }));

test('a week recap shows the user game, the record and nothing for a quiet step', () => {
  const after = E.act(start, { type: 'advance', target: start.week + 1 });
  const r = MO.recap(start, after);
  assert.ok(r, 'a played week has a recap');
  assert.ok(r.games.length >= 1);
  const g = r.games[0];
  assert.equal(typeof g.us, 'number');
  assert.equal(typeof g.them, 'number');
  assert.equal(g.won, g.us > g.them);
  assert.equal(MO.recap(after, after), null, 'no games, no recap');
});

test('a game coached on this device shows its result in the week recap, not a bye', () => {
  const after = E.act(start, { type: 'advance', target: start.week + 1 }),
    mine = after.season.games.find(
      (g) => g.week === start.week && g.winner && (g.home === start.user || g.away === start.user),
    );
  assert.ok(mine, 'the user plays the first week');
  // the coached result is already in the world before the week advances (offline and online)
  const coached = structuredClone(start);
  Object.assign(
    coached.season.games.find((g) => g.id === mine.id),
    structuredClone(mine),
  );
  const r = MO.recap(coached, after);
  assert.ok(
    r && r.games.some((g) => g.opponent === (mine.home === start.user ? mine.away : mine.home)),
  );
});
test('a full season yields moments, a season review and a trophy case that keeps its hardware', () => {
  let w = start,
    all = [],
    review = null,
    playoffWeeks = [];
  for (let i = 0; i < 40 && w.year === start.year; i++) {
    let next;
    try {
      next = E.act(w, { type: 'advance' });
    } catch {
      next = E.act(w, { type: w.phase === 'playoff' ? 'simulateRound' : 'simulateBowls' });
    }
    all.push(...MO.moments(w, next));
    review = review || MO.seasonReview(w, next);
    // playoff results carry the week the round is played, after championship week
    for (const team of next.field)
      for (const g of MO.userResults(w, next, team, true))
        if (g.kind === 'playoff') {
          const round = E.bracket(next).rounds.findIndex((r) =>
            r.some((x) => 'playoff:' + x.id === g.id),
          );
          playoffWeeks.push([g.week, E.playoffWeek(next, round)]);
          // a bracket game numbers its schools by seed, the way the bracket does
          assert.equal(g.rank, next.field.indexOf(team) + 1, 'a playoff card shows the seed');
          assert.equal(g.opponentRank, next.field.indexOf(g.opponent) + 1);
        }
    // every playoff step gets its recap, a round the school sat out (a bye, or after it went
    // out) included: that round's other games, named by the round
    const decided = (x) =>
      E.bracket(x)
        .rounds.flat()
        .filter((g) => g.winner && !g.bye).length;
    if (next.year === w.year && decided(next) > decided(w)) {
      const r = MO.recap(w, next);
      assert.ok(r, 'a playoff round brings its recap');
      if (!r.games.length)
        assert.ok(r.round && r.around.length > 0, 'a round sat out shows its games');
      // the round's other games number their schools by seed, never by poll rank
      for (const x of r.around) {
        assert.equal(x.winnerRank, next.field.indexOf(x.winner) + 1, 'a playoff row shows seeds');
        assert.equal(x.loserRank, next.field.indexOf(x.loser) + 1);
      }
    }
    w = next;
    // a finished bowl or title game is never described as still to come
    const mine = [
      ...(PS.postseasonOf(w)?.bowls || []),
      ...(PS.postseasonOf(w)?.titleGames || []),
    ].filter((g) => g.winner && (g.home === w.user || g.away === w.user));
    if (w.year === start.year && mine.length) {
      assert.doesNotMatch(MO.headline(w), /heads to|Title week/, MO.headline(w));
    }
  }
  assert.ok(w.year > start.year, 'the season rolled over');
  assert.ok(playoffWeeks.length > 0);
  for (const [week, due] of playoffWeeks) assert.equal(week, due);
  assert.ok(
    all.some((m) => m.kind === 'season'),
    'the season ends with a review moment',
  );
  assert.ok(review && review.wins + review.losses >= 12, 'season review has the full record');
  for (const m of all) {
    assert.ok(m.title && m.school, 'every moment names a school and a title');
    assert.ok(m.title.length <= 80, 'titles stay headline-sized: ' + m.title);
  }
  assert.equal(new Set(all.map((m) => m.id)).size, all.length, 'moments never repeat');
  const champion = w.history[w.history.length - 1]?.champion;
  if (champion) assert.ok(MO.trophyCase(w, champion).some((t) => t.kind === 'national'));
  // a head coach's titles count his conference titles as well as national ones
  const ST = require('../' + out + '/staff.js'),
    h = w.history.find((x) => x.year === start.year),
    titled = new Set([...Object.values(h.champions), h.champion]);
  let checked = 0;
  for (const c of ST.initializeCoaching(w).coaches)
    if (c.role === 'HC' && titled.has(c.school) && c.since <= start.year) {
      assert.ok(c.titles >= 1, c.school + ' coach has his title');
      checked++;
    }
  assert.ok(checked > 3);
});

test('the Home headline is a short line written from the state of the season', () => {
  const h = MO.headline(start);
  assert.ok(h.length > 0 && h.length <= 80, h);
});

test('three stars favour big games and say what each player did', () => {
  const { STAT_KEYS } = require('../' + out + '/statistics.js');
  const line = (id, school, stats) => [id, id, 'QB', school, STAT_KEYS.map((k) => stats[k] || 0)];
  const stars = MO.threeStars(
    [
      line('a', 'Alabama', { passYards: 320, passTD: 4, completions: 22, passAttempts: 30 }),
      line('b', 'Alabama', { rushYards: 12 }),
      line('c', 'State of Louisiana', { tackles: 11, sacks: 2 }),
      line('d', 'State of Louisiana', {}),
    ],
    'Alabama',
  );
  assert.deepEqual(
    stars.map((s) => s.id),
    ['a', 'c', 'b'],
  );
  assert.match(stars[0].line, /22\/30, 320 yds, 4 TD/);
  assert.match(stars[1].line, /11 tkl, 2 sacks/);
});

test('a game played on this device recaps once, not again after a saved decision', () => {
  const game = start.season.games.find(
    (g) => g.week === start.week && (g.home === start.user || g.away === start.user),
  );
  const final = E.act(start, {
    type: 'footballLive',
    id: game.id,
    record: { toss: null, steps: [] },
  });
  assert.ok(final.season.games.find((g) => g.id === game.id).winner);
  // Leagues rebuild the recap on every change to the member's world, so a decision saved after
  // the game must not bring the played game back.
  const saved = E.act(final, { type: 'scheme', patch: {} });
  assert.equal(MO.recap(final, saved), null);
  // The week's recap still shows it once the week is over.
  const after = E.act(saved, { type: 'advance' });
  assert.ok(MO.recap(saved, after)?.games.some((g) => g.id === game.id));
});

/** Decides games from team grades instead of playing them, to keep the test quick. */
function fast(w) {
  w = structuredClone(w);
  w.settings.simulationMode = 'grades';
  return w;
}

test('a bye week brings no recap, even when ranked teams played elsewhere', () => {
  let w = start;
  const plays = (x, week) =>
    x.season.games.some((g) => g.week === week && (g.home === x.user || g.away === x.user));
  while (plays(w, w.week) && w.week < E.seasonWeeks(w))
    w = E.act(w, { type: 'advance', target: w.week + 1 });
  assert.ok(!plays(w, w.week), 'found the bye week ' + w.week);
  const after = E.act(w, { type: 'advance', target: w.week + 1 });
  assert.ok(
    after.season.games.some((g) => g.week === w.week && g.winner),
    'other teams played that week',
  );
  assert.equal(MO.recap(w, after), null);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
