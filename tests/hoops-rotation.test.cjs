const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const { hoopsAct } = require('../' + out + '/hoops/actions.js');
const { rotationMinutes } = require('../' + out + '/hoops/players.js');
const SE = require('../' + out + '/hoops/season.js');
const SIM = require('../' + out + '/hoops/sim.js');
const T = require('../' + out + '/hoops/types.js');
const { rngFor } = require('../' + out + '/hoops/recruiting.js');

function fixture() {
  const sides = ['Spokane', 'Durham'].map((school) => ({
    school,
    players: SE.baseRoster('mbb', school),
    style: { pace: 70, three: 1, defense: 'man' },
    game: 70,
  }));
  const s = {
    year: 2026,
    sport: 'mbb',
    programs: Object.fromEntries(
      sides.map(({ school, style }) => [
        school,
        {
          style,
          coach: { game: 70, wins: 0, losses: 0 },
        },
      ]),
    ),
    players: sides.flatMap((side) => side.players),
    norms: SIM.leagueNorms(sides),
    games: [{ h: 'Spokane', a: 'Durham', n: true, k: 'n' }],
    boxes: [],
  };
  const world = { user: 'Spokane', hoops: { user: 'Spokane', schools: [], mbb: s } };
  const apply = (order, minutes) =>
    hoopsAct(world, { type: 'hoopsRotation', sport: 'mbb', order, minutes });
  const roster = sides[0].players;
  return { sides, s, roster, apply, world };
}

test('basketball saves five starters and 200 eligible minutes and feeds them to a scheduled game', () => {
  const { sides, s, roster, apply, world } = fixture();
  // Put the deepest reserves into the starting five and play an eleventh player off the bench.
  const order = rotationMinutes(roster)
    .map(({ p }) => p.id)
    .reverse();
  const minutes = Object.fromEntries(
    order.map((id, i) => [id, i < 5 ? 28 : i >= 5 && i < 11 ? 10 : 0]),
  );
  apply(order, minutes);
  assert.deepEqual(JSON.parse(JSON.stringify(s.programs.Spokane.minuteTargets)), minutes);
  const ctx = { s, h: world.hoops, seed: 'minute-plan', human: (school) => school === 'Spokane' };
  const calib = SE.calibOf(s);
  SE.playOne(ctx, 0, new Map(sides.map((side) => [side.school, side.players])), calib);
  const rows = s.boxes[0].home;
  assert.deepEqual(
    rows.filter((line) => line.starter).map((line) => line.id),
    order.slice(0, 5),
  );
  assert.equal(
    rows.reduce((sum, line) => sum + line.s[T.MIN], 0),
    200 + 25 * (s.games[0].ot || 0),
  );
  for (const row of rows) {
    assert.equal(roster.find((p) => p.id === row.id).st[T.MIN], row.s[T.MIN]);
    if (!minutes[row.id]) assert.deepEqual(row.s, new Array(T.LINE_LENGTH).fill(0));
  }
  assert.ok(rows.find((line) => line.id === order[10]).s[T.MIN] >= 1);

  for (const bad of [
    { ...minutes, [order[0]]: 41 },
    { ...minutes, [order[0]]: 27 },
    { ...minutes, [order[0]]: 27.5, [order[1]]: 28.5 },
    { ...minutes, [order[0]]: 0, [order[5]]: 38 },
    { ...minutes, [sides[1].players[0].id]: 0 },
  ])
    assert.throws(() => apply(order, bad));
  assert.deepEqual(s.programs.Spokane.minuteTargets, minutes, 'rejected changes are atomic');
  world.commissioner = {};
  assert.throws(() => apply(order, minutes), /Commissioner/);
  delete world.commissioner;
  roster.find((p) => p.id === order[0]).red = true;
  assert.throws(() => apply(order, minutes), /eligible starters/);
  const repaired = rotationMinutes(roster, order, minutes);
  assert.equal(
    repaired.some((row) => row.p.id === order[0]),
    false,
  );
  assert.equal(repaired.filter((row) => row.starter).length, 5);
  assert.equal(
    repaired.reduce((n, row) => n + row.min, 0),
    200,
  );
  apply([]);
  assert.equal(s.programs.Spokane.minuteTargets, undefined);
  assert.equal(s.programs.Spokane.rotation, undefined);
});

test('a five-player minute plan uses reserves only to replace disqualified players, including in overtime', () => {
  const { sides, s, roster } = fixture();
  const order = roster.map((p) => p.id);
  sides[0].order = order;
  sides[0].minuteTargets = Object.fromEntries(order.slice(0, 5).map((id) => [id, 40]));
  const calib = SE.calibOf(s);
  let sawOvertime = false,
    sawReplacement = false;
  for (let i = 0; i < 120 && !(sawOvertime && sawReplacement); i++) {
    const game = SIM.playGame(calib, sides[0], sides[1], true, rngFor('40-minute-test' + i));
    const length = 40 + 5 * game.ot,
      rows = game.home;
    const subs = rows.filter((row) => !row.starter && row.s[T.GP] > 0);
    const fouled = rows.filter((row) => row.s[T.PF] === 5);
    assert.ok(subs.length <= fouled.length);
    assert.equal(
      rows.reduce((sum, row) => sum + row.s[T.MIN], 0),
      5 * length,
    );
    assert.ok(rows.every((row) => row.s[T.MIN] <= length));
    for (const row of rows) if (!row.s[T.GP]) assert.ok(row.s.every((v) => v === 0));
    sawReplacement ||= subs.length > 0;
    sawOvertime ||= game.ot > 0;
  }
  assert.ok(sawReplacement && sawOvertime);
});

test('saved basketball minute targets survive export validation and invalid totals fail validation', () => {
  const E = require('../' + out + '/engine.js');
  const { validateSnapshot } = require('../' + out + '/schema.mjs');
  const w = require('./dynasty-build.cjs').worlds(E)({
    name: 'Rotation save',
    user: 'Washington',
    hoopsSchool: 'Spokane',
    seed: 'rotation-save',
    sports: ['mbb'],
  });
  const rows = rotationMinutes(w.hoops.mbb.players.filter((p) => p.school === 'Spokane'));
  const minutes = Object.fromEntries(rows.map((row) => [row.p.id, row.min]));
  const save = E.act(w, {
    type: 'hoopsRotation',
    sport: 'mbb',
    order: rows.map((row) => row.p.id),
    minutes,
  });
  const imported = JSON.parse(JSON.stringify(save));
  validateSnapshot(imported);
  assert.deepEqual(imported.hoops.mbb.programs.Spokane.minuteTargets, minutes);
  imported.hoops.mbb.programs.Spokane.minuteTargets[rows[0].p.id] = 0;
  assert.throws(() => validateSnapshot(imported));
});

test("a game ends on average where the matchups say it will: the scoreboard's pull never drags the better team back", () => {
  const D = require('../' + out + '/hoops/data.js'),
    s = SE.createSport('mbb', 'expected-margins', 2026, 0),
    calib = SE.calibOf(s),
    teams = Object.keys(D.facts('mbb').teams).sort(
      (a, b) => D.startRating('mbb', b) - D.startRating('mbb', a),
    ),
    side = (t) => ({
      school: t,
      players: s.players.filter((p) => p.school === t),
      style: { pace: 70, three: 1, defense: 'man' },
      game: 70,
    }),
    strong = side(teams[10]),
    weak = side(teams[Math.floor(teams.length / 2)]),
    expected = SIM.expectedMargin(calib, strong, weak);
  assert.ok(expected > 8, 'a clear favorite: ' + expected.toFixed(1));
  let margin = 0;
  const n = 400;
  for (let i = 0; i < n; i++) {
    const g = SIM.playGame(calib, strong, weak, true, rngFor('expected-margin' + i));
    margin += g.hs - g.as;
  }
  margin /= n;
  assert.ok(
    Math.abs(margin - expected) < expected * 0.2,
    `won by ${margin.toFixed(1)} on average, expected ${expected.toFixed(1)}`,
  );
});
