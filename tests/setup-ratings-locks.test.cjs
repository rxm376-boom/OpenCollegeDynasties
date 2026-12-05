// Setup: a school's grade follows its edited attributes, and locked series can alternate venues.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const competition = require('../' + out + '/competition.js').default;
const avg = (w, n) => {
  const team = w.players.filter((p) => p.school === n);
  return team.reduce((s, p) => s + p.ability, 0) / team.length;
};

test('unedited schools start from their real ratings', () => {
  const w = newWorld({ name: 'Plain', user: 'Akron', seed: 'sr' }),
    n = E.gradeValue(E.schoolFact('Alabama').grade);
  assert.deepEqual(
    Object.fromEntries(
      E.STARTING_ATTRIBUTES.map((k) => [k, E.schoolOf(w, 'Alabama').attributes[k]]),
    ),
    E.startingAttributes(n),
  );
  assert.equal(E.startingRating(E.startingAttributes(n)), n);
});

test('edited attributes set the starting grade and roster talent', () => {
  const plain = newWorld({ name: 'Plain', user: 'Akron', seed: 'sr' }),
    edits = { coaching: 92, development: 90, appeal: 92, facilities: 92, resources: 92 },
    w = newWorld({
      name: 'Built',
      user: 'Akron',
      seed: 'sr',
      startingAttributes: { Akron: edits, Alabama: { facilities: 60 } },
    }),
    akron = E.schoolOf(w, 'Akron');
  assert.equal(akron.attributes.coaching, 92);
  assert.equal(akron.attributes.development, 90);
  assert.equal(E.startingRating(akron.attributes), 92);
  assert.ok(
    avg(w, 'Akron') > avg(plain, 'Akron') + 5,
    'a stronger school starts with better players',
  );
  assert.equal(E.schoolOf(w, 'Alabama').attributes.facilities, 60);
  assert.equal(
    E.schoolOf(w, 'Alabama').attributes.coaching,
    E.schoolOf(plain, 'Alabama').attributes.coaching,
  );
  E.validateWorld(JSON.parse(JSON.stringify(w)));
  assert.throws(
    () =>
      newWorld({
        name: 'Bad',
        user: 'Akron',
        seed: 'sr',
        startingAttributes: { Akron: { coaching: 120 } },
      }),
    /30 to 99/,
  );
});

test('edited ratings follow a renamed school', () => {
  const w = newWorld({
    name: 'Renamed',
    user: 'Akron',
    seed: 'sr',
    custom: {
      replaces: 'Akron',
      name: 'Lakeshore Tech',
      primary: '#0b3d91',
      secondary: '#f2c230',
    },
    startingAttributes: { Akron: { coaching: 95 } },
  });
  assert.equal(E.schoolOf(w, 'Lakeshore Tech').attributes.coaching, 95);
  E.activateSchools([]);
});

test('locked series alternate hosts, stay neutral or keep one host', () => {
  const w = newWorld({ name: 'Locks', user: 'Akron', seed: 'locks' }),
    conf = (n) => w.conferences.find((c) => c.teams.includes(n)).id,
    pairs = [
      ['Coral Gables', 'Florida', 'alternate'],
      ['South Bend', 'Wabash', 'neutral'],
      ['Iowa', 'State of Iowa', 'fixed'],
    ];
  for (const [a, b] of pairs)
    assert.notEqual(conf(a), conf(b), a + ' and ' + b + ' cross conferences');
  const locks = pairs.map(([home, away, venue]) => ({ home, away, week: 0, venue })),
    rules = { ...w.settings.rules, locks, baseYear: 2026 };
  E.validateRules(w, rules);
  const cfg = E.scheduleConfig(w, rules);
  const game = (year, a, b) =>
    competition
      .generate(w.conferences, { ...cfg, year })
      .games.find((g) => [g.home, g.away].includes(a) && [g.home, g.away].includes(b));
  assert.equal(game(2026, 'Coral Gables', 'Florida').home, 'Coral Gables');
  assert.equal(game(2027, 'Coral Gables', 'Florida').home, 'Florida');
  assert.equal(game(2028, 'Coral Gables', 'Florida').home, 'Coral Gables');
  assert.equal(game(2026, 'South Bend', 'Wabash').neutral, true);
  assert.equal(game(2027, 'South Bend', 'Wabash').neutral, true);
  assert.equal(game(2026, 'Iowa', 'State of Iowa').home, 'Iowa');
  assert.equal(game(2027, 'Iowa', 'State of Iowa').home, 'Iowa');
  assert.throws(() => E.validateRules(w, { ...rules, locks: [{ ...locks[0], venue: 'moon' }] }));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
