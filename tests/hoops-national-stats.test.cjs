const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const { nationalTeamStats, nationalPlayerStats } = require(
  '../' + out + '/hoops/national-stats.js',
);
const T = require('../' + out + '/hoops/types.js');

function line(values) {
  const st = Array(T.LINE_LENGTH).fill(0);
  for (const [key, n] of Object.entries(values)) st[T[key]] = n;
  return st;
}

function player(school, i, games = 1) {
  return {
    id: school + i,
    name: school + ' Player ' + i,
    pos: 'SF',
    school,
    st: line({ GP: games, GS: games, PTS: 8 + i, FGM: 3, FGA: 7, TOV: 2, ORB: 1, DRB: 3 }),
  };
}

test('basketball nationwide stats include CPU schools, count player appearances and keep the original team through departures', () => {
  const home = Array.from({ length: 5 }, (_, i) => player('A', i, 2));
  const visitor = Array.from({ length: 5 }, (_, i) => player('B', i));
  const tournament = Array.from({ length: 5 }, (_, i) => player('C', i));
  const departed = home.pop();
  const s = {
    players: [...home, ...visitor, ...tournament, { ...departed, school: 'C', st: line({}) }],
    departedStats: [departed],
    games: [
      { h: 'A', a: 'B', hs: 80, as: 70, box: 'b1' },
      { h: 'C', a: 'A', hs: 75, as: 85, ot: 1, k: 'x' },
      { h: 'B', a: 'C' },
    ],
    boxes: [{ id: 'b1', game: 0, team: [line({ TOV: 2 }), line({ TOV: 1 })] }],
  };
  const before = structuredClone(s);
  const players = nationalPlayerStats(s);
  assert.equal(players.length, 15);
  assert.equal(players.find((r) => r.player === departed.name).school, 'A');
  assert.equal(players.find((r) => r.player === departed.name).games, 2);
  const teams = new Map(nationalTeamStats(s).map((r) => [r.school, r]));
  const a = teams.get('A');
  assert.deepEqual([a.games, a.points, a.allowed, a.wins], [2, 165, 145, 2]);
  assert.equal(a.line[T.TOV], 12);
  assert.deepEqual([a.line[T.FGM], a.line[T.FGA]], [15, 35]);
  assert.equal(teams.get('B').line[T.TOV], 11);
  assert.deepEqual(
    [teams.get('C').games, teams.get('C').points, teams.get('C').allowed],
    [1, 75, 85],
  );
  assert.equal(
    teams.get('C').line[T.DRB],
    15,
    'CPU school without a retained box still has season stats',
  );
  assert.deepEqual(s, before);
});

test('basketball score-only games contribute to records and scoring without inventing a shooting or rebounding line', () => {
  const s = {
    players: Array.from({ length: 5 }, (_, i) => player('A', i)),
    games: [
      { h: 'A', a: 'B', hs: 60, as: 57 },
      { h: 'B', a: 'A', hs: 80, as: 63 },
      { h: 'A', a: 'C' },
    ],
    boxes: [],
  };
  assert.equal(nationalPlayerStats(s).length, 5);
  const teams = nationalTeamStats(s);
  assert.equal(teams.length, 2);
  assert.deepEqual(
    teams.map((r) => [r.wins, r.games, r.line]),
    [
      [1, 2, null],
      [1, 2, null],
    ],
  );
  assert.equal(teams[0].points / teams[0].games, 61.5);
  assert.deepEqual(nationalTeamStats({ ...s, games: [] }), []);
});

test('legacy zero-minute scorers keep their total points and credited free throws', () => {
  const reserve = {
    id: 'reserve',
    pos: 'PF',
    school: 'A',
    name: 'Reserve',
    st: line({ PTS: 1, FTM: 1, FTA: 2 }),
  };
  const s = {
    players: [...Array.from({ length: 5 }, (_, i) => player('A', i)), reserve],
    games: [{ h: 'A', a: 'B', hs: 51, as: 50 }],
    boxes: [],
  };
  const row = nationalPlayerStats(s).find((p) => p.player === reserve.name);
  assert.equal(row.points, 1);
  assert.equal(row.games, 0);
  const team = nationalTeamStats(s).find((r) => r.school === 'A');
  assert.equal(team.line[T.PTS], team.points);
  assert.equal(team.line[T.FTM], 1);
});
