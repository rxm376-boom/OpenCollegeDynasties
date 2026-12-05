const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  S = require('../' + dir + '/statistics.js'),
  initial = newWorld({
    name: 'History test',
    user: 'Coral Gables',
    seed: 'history-release',
  }),
  copy = () => structuredClone(initial);
function checkBox(b) {
  for (const school of [b.home, b.away]) {
    const t = E.boxTotals(b, school);
    assert.equal(E.stat(t, 'passYards'), E.stat(t, 'recYards'));
    assert.equal(E.stat(t, 'passTD'), E.stat(t, 'recTD'));
    assert.equal(E.points(t), school === b.home ? b.homeScore : b.awayScore);
    assert.ok(E.stat(t, 'completions') <= E.stat(t, 'passAttempts'));
  }
  assert.equal(
    E.stat(E.boxTotals(b, b.home), 'passINT'),
    E.stat(E.boxTotals(b, b.away), 'interceptions'),
  );
}
test('the game ships program profiles; leader record books come only from a universe file', () => {
  assert.equal(E.HISTORY_BASELINE.schools, undefined);
  assert.equal(Object.keys(E.HISTORY_BASELINE.profiles).length, 138);
  // base facts are fuzzed, so check the shape: a blue blood's titles, in order, before 2026
  const titles = E.HISTORY_BASELINE.profiles['Coral Gables'].championships;
  assert.equal(titles.length, 5);
  assert.deepEqual(
    titles,
    [...titles].sort((a, b) => a - b),
  );
  assert.ok(titles.every((y) => Number.isInteger(y) && y > 1868 && y < 2026));
});
test('score decomposition reconciles all supported scores and automatic game boxes reproduce', () => {
  for (let score = 2; score <= 100; score++) {
    const p = S.scoreParts(score);
    assert.equal(6 * p.td + 3 * p.fg + p.xp + 2 * (p.two + p.safety), score);
  }
  const a = E.act(initial, { type: 'advance', target: 2 }),
    b = E.act(initial, { type: 'advance', target: 2 });
  assert.deepEqual(a.statistics.boxes, b.statistics.boxes);
  assert.ok(Object.keys(a.statistics.boxes).length >= 40);
  for (const box of Object.values(a.statistics.boxes)) checkBox(box);
  E.validateWorld(a);
});
test('settling a season folds computer-only box scores into team totals without changing stats', () => {
  // through week 3, when the user plays its first game
  const w = E.act(initial, { type: 'advance', target: 4 }),
    before = structuredClone(E.seasonStats(w)),
    ids = Object.keys(w.statistics.boxes),
    human = (b) => [b.home, b.away].includes('Coral Gables');
  assert.ok(ids.some((id) => human(w.statistics.boxes[id])));
  S.settleStatistics(w, 'Coral Gables');
  assert.deepEqual(E.seasonStats(w), before);
  assert.deepEqual(Object.keys(w.statistics.boxes), ids);
  for (const b of Object.values(w.statistics.boxes)) {
    checkBox(b);
    if (human(b)) assert.ok(b.lines.length > 0 && !b.summarized && !b.plays);
    else assert.ok(b.summarized && b.lines.length === 0);
  }
  E.validateWorld(w);
  const bad = structuredClone(w),
    cpu = Object.values(bad.statistics.boxes).find((b) => b.summarized);
  cpu.lines = structuredClone(Object.values(w.statistics.boxes).find(human).lines.slice(0, 1));
  assert.throws(() => E.validateWorld(bad), /statistics/);
  const next = structuredClone(w);
  next.year++;
  S.reconcileStatistics(next);
  assert.ok(next.statistics.season === undefined && !Object.keys(next.statistics.boxes).length);
});
test('closed recruiting markets keep signings only', () => {
  const w = copy(),
    [a, b, c] = E.roster(w, 'Coral Gables'),
    entry = (p, extra) => ({
      ...structuredClone(w.recruits[0]),
      id: 't-' + p.id,
      player: structuredClone(p),
      origin: 'Coral Gables',
      offers: [
        { school: 'Coral Gables', amount: 1000, years: 1 },
        { school: 'Florida', amount: 2000, years: 1 },
      ],
      interest: ['Florida', 'Coral Gables'],
      commitment: null,
      status: 'open',
      ...extra,
    });
  w.players = w.players.filter((p) => p.id !== c.id);
  w.transfers = [entry(a, { commitment: 'Florida', status: 'signed' }), entry(b), entry(c)];
  E.closeMarkets(w);
  assert.equal(w.transfers.length, 3, 'markets stay open before review');
  w.phase = 'review';
  E.closeMarkets(w);
  assert.deepEqual(
    w.transfers.map((t) => [t.id, t.offers.map((o) => o.school), t.interest.length]),
    [['t-' + a.id, ['Coral Gables', 'Florida'], 2]],
  );
  assert.ok(
    w.recruits.every((r) =>
      r.offers.every((o) => o.school === 'Coral Gables' || o.school === r.commitment),
    ),
  );
});
test('redshirts receive no statistics', () => {
  let w = copy(),
    p = E.roster(w).find((p) => p.position === 'QB');
  w = E.act(w, { type: 'redshirt', id: p.id });
  w = E.act(w, { type: 'advance', target: 2 });
  assert.ok(!Object.values(w.statistics.boxes).some((b) => b.lines.some((r) => r[0] === p.id)));
});
test('playoff games keep box scores', () => {
  let w = copy();
  w.phase = 'playoff';
  w.field = E.selectPlayoffField(w);
  w = E.act(w, { type: 'simulateRound' });
  assert.equal(Object.values(w.statistics.boxes).filter((b) => b.playoff).length, 8);
  for (const b of Object.values(w.statistics.boxes)) checkBox(b);
  for (const g of E.bracket(w).rounds[0].filter((g) => g.a && g.b && !g.bye)) {
    const b = w.statistics.boxes['playoff:' + g.id];
    assert.equal(b.homeScore > b.awayScore ? b.home : b.away, g.winner);
  }
});
test('season/career records, ties, school splits and milestones survive archive pruning', () => {
  let w = copy(),
    p = E.roster(w).find((p) => p.position === 'RB'),
    g = w.season.games.find((g) => [g.home, g.away].includes('Coral Gables'));
  g.winner = g.home;
  g.homeScore = 35;
  g.awayScore = 21;
  const b = S.makeBox(w, g);
  w.statistics.boxes[g.id] = b;
  const own = b.lines.find((r) => r[0] === p.id) || b.lines.find((r) => r[3] === 'Coral Gables');
  own[4][S.STAT_KEYS.indexOf('rushYards')] = 1800;
  S.settleStatistics(w, 'Coral Gables');
  const m = w.statistics.milestones['Coral Gables'].rush1000;
  assert.ok(m >= 1);
  assert.ok(E.recordLeaders(w, 'Coral Gables', 'season', 'rushYards')[0].value > 0);
  assert.deepEqual(w.statistics.titles['Coral Gables'], [2026]);
  S.settleStatistics(w, 'Coral Gables');
  assert.equal(w.statistics.milestones['Coral Gables'].rush1000, m);
  w.history = [];
  w.year = 2067;
  S.reconcileStatistics(w);
  assert.equal(E.recordLeaders(w, 'Coral Gables', 'season', 'rushYards', false)[0].value, 1800);
  assert.deepEqual(w.statistics.titles['Coral Gables'], [2026]);
  const entries = E.recordLeaders(w, 'Coral Gables', 'season', 'rushTD');
  const same = entries.filter((r) => r.value === entries[0]?.value);
  assert.ok(same.every((r) => r.rank === 1));
  const x = copy(),
    id = p.id,
    v = S.emptyStats();
  v[S.STAT_KEYS.indexOf('rushYards')] = 1200;
  x.statistics.careers['Coral Gables|' + id] = {
    id,
    name: p.name,
    position: 'RB',
    school: 'Coral Gables',
    years: { 2026: v },
    partial: false,
  };
  x.statistics.careers['Florida|' + id] = {
    id,
    name: p.name,
    position: 'RB',
    school: 'Florida',
    years: { 2027: v.map((n) => n * 2) },
    partial: false,
  };
  assert.equal(E.stat(E.careerTotal(E.careerStats(x, id, 'Coral Gables')[0]), 'rushYards'), 1200);
  assert.equal(E.stat(E.careerTotal(E.careerStats(x, id, 'Florida')[0]), 'rushYards'), 2400);
  assert.ok(
    E.recordLeaders(x, 'Coral Gables', 'career', 'rushYards').every(
      (r) => !/^historical/.test(r.id),
    ),
    'every record was set in the dynasty',
  );
});
test('invalid statistical payloads and score/accounting mismatches are rejected', () => {
  const played = E.act(initial, { type: 'advance', target: 2 }),
    id = Object.keys(played.statistics.boxes)[0];
  for (const corrupt of [
    (w) => w.statistics.boxes[id].homeScore++,
    (w) => (w.statistics.boxes[id].lines[0][4][0] = -1),
    (w) => (w.statistics.boxes[id].lines[0][3] = 'Fake'),
    (w) =>
      (w.statistics.careers.Bad = {
        id: 'x',
        name: 'x',
        position: 'QB',
        school: 'Fake',
        years: {},
        partial: false,
      }),
  ]) {
    const w = structuredClone(played);
    corrupt(w);
    assert.throws(() => E.validateWorld(w), /statistics/);
  }
});

test('partial first-season history remains disclosed after advancing the calendar', () => {
  const w = copy();
  w.statistics.partial = true;
  delete w.statistics.initialPartial;
  S.initializeStatistics(w);
  // The lead back, who is sure to record a carry in the tracked game.
  const p = E.roster(w)
    .filter((p) => p.position === 'RB')
    .sort((a, b) => b.ability - a.ability)[0];
  p.year = 1;
  w.year++;
  S.reconcileStatistics(w);
  const g = w.season.games.find((g) => [g.home, g.away].includes('Coral Gables'));
  g.winner = g.home;
  S.trackGame(w, g);
  assert.equal(E.careerStats(w, p.id)[0].partial, true);
});

test('packed saves reference portal players, write records as columns and load back exactly', () => {
  const F = require('../' + dir + '/save-format.js'),
    w = copy(),
    [a, b, c] = E.roster(w, 'Coral Gables');
  // copies as departures make them: equal to the roster record, or older than it
  const older = { ...structuredClone(b), ability: b.ability - 3, salary: 0 };
  delete older.entryStars;
  const reordered = { name: c.name, ...structuredClone(c), extra: 1 };
  w.transfers = [a, older, reordered].map((p, i) => ({
    ...structuredClone(w.recruits[i]),
    id: 't-' + p.id,
    origin: 'Coral Gables',
    player: i === 0 ? structuredClone(p) : p,
  }));
  w.transfers[1].player = older;
  w.transfers[2].player = reordered;
  const text = JSON.stringify(w),
    packed = JSON.stringify(F.compactWorld(w));
  assert.equal(JSON.stringify(w), text, 'packing leaves the world untouched');
  assert.ok(packed.length < text.length * 0.8, 'packed saves are smaller');
  const out = JSON.parse(packed);
  assert.ok(Array.isArray(out.players.$cols), 'rosters are written as columns');
  assert.deepEqual(out.transfers[0].player, { $ref: a.id });
  assert.deepEqual(out.transfers[1].player, {
    $ref: b.id,
    $drop: ['entryStars'],
    ability: b.ability - 3,
    salary: 0,
  });
  assert.equal(JSON.stringify(F.expandWorld(JSON.parse(packed))), text);
  assert.equal(JSON.stringify(E.loadWorld(JSON.parse(packed))), JSON.stringify(E.loadWorld(w)));
  // saves written before packing load unchanged
  assert.equal(F.expandWorld(w), w);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
