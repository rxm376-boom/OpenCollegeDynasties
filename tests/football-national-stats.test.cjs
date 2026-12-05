const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const { footballSeasonResults, footballSeasonTeams } = require(
  '../' + out + '/football-national-stats.js',
);
const { emptyStats, STAT_KEYS, seasonStats, stat, boxTotals } = require(
  '../' + out + '/statistics.js',
);

function teamsFor(fixture) {
  return footballSeasonTeams(
    footballSeasonResults({ field: [], season: { games: [] }, ...fixture }),
  );
}
function stats(entries) {
  const v = emptyStats();
  for (const [key, value] of Object.entries(entries)) v[STAT_KEYS.indexOf(key)] = value;
  return v;
}
function box(id, home, away, homeScore, awayScore) {
  return { id, year: 2026, week: 1, home, away, homeScore, awayScore, lines: [] };
}
test('national football season totals count both sides, unassigned stats and postseason exactly once', () => {
  const opener = box('1', 'A', 'B', 28, 14);
  opener.lines = [
    ['q', 'QB A', 'QB', 'A', stats({ passYards: 200 })],
    ['w', 'WR A', 'WR', 'A', stats({ recYards: 185 })],
    ['q2', 'QB B', 'QB', 'B', stats({ passYards: 111 })],
  ];
  opener.unassigned = { A: stats({ recYards: 15, rushYards: 30 }) };
  const bowl = box('2', 'C', 'A', 17, 24);
  bowl.playoff = true;
  bowl.lines = [['q', 'QB A', 'QB', 'A', stats({ passYards: 100 })]];
  bowl.unassigned = { C: stats({ passYards: 125, rushYards: 70 }) };
  const w = { year: 2026, statistics: { boxes: { opener, bowl } } };
  const players = seasonStats(w);
  assert.equal(stat(players.find((r) => r[0] === 'q')[4], 'passYards'), 300);
  assert.equal(players.length, 3);
  const teams = teamsFor(w);
  const a = teams.find((r) => r.school === 'A');
  assert.equal(a.games, 2);
  assert.equal(a.pointsFor, 52);
  assert.equal(a.pointsAgainst, 31);
  assert.equal(stat(a.totals, 'passYards'), 300);
  assert.equal(stat(a.totals, 'recYards'), 200);
  assert.equal(stat(a.totals, 'rushYards'), 30);
  assert.equal(stat(a.allowed, 'passYards'), 236);
  assert.equal(stat(a.allowed, 'rushYards'), 70);
  assert.equal(teams.find((r) => r.school === 'B').pointsAgainst, 28);
  assert.equal(teams.find((r) => r.school === 'C').pointsFor, 17);

  // At season close, the engine keeps the season's players and folds AI box lines into team totals.
  w.statistics.season = players;
  for (const b of Object.values(w.statistics.boxes)) {
    b.unassigned = { [b.home]: boxTotals(b, b.home), [b.away]: boxTotals(b, b.away) };
    b.lines = [];
    b.summarized = true;
  }
  assert.deepEqual(teamsFor(w), teams);
  assert.deepEqual(seasonStats(w), players);
});
test('empty and previous-season boxes produce no national team statistics for the new season', () => {
  assert.deepEqual(teamsFor({ year: 2027 }), []);
  assert.deepEqual(
    teamsFor({ year: 2027, statistics: { boxes: { old: box('1', 'A', 'B', 10, 3) } } }),
    [],
  );
});

test('final scores and wins remain visible when imported or older games lack player stats', () => {
  const tracked = box('tracked', 'A', 'B', 21, 7);
  const season = {
    games: [
      { ...tracked, winner: 'A' },
      { id: 'import', home: 'C', away: 'A', homeScore: 20, awayScore: 24, winner: 'A' },
      { id: 'future', home: 'B', away: 'A', winner: null },
    ],
  };
  const postseason = {
    year: 2026,
    titleGames: [],
    bowls: [{ id: 'bowl:1', home: 'C', away: 'B', winner: 'B' }],
  };
  const teams = teamsFor({ year: 2026, season, postseason, statistics: { boxes: { tracked } } });
  const a = teams.find((r) => r.school === 'A'),
    b = teams.find((r) => r.school === 'B');
  assert.deepEqual(
    [a.games, a.wins, a.losses, a.scoredGames, a.boxedGames, a.pointsFor, a.pointsAgainst],
    [2, 2, 0, 2, 1, 45, 27],
  );
  assert.deepEqual([b.games, b.wins, b.losses, b.scoredGames, b.boxedGames], [2, 1, 1, 1, 1]);
});
