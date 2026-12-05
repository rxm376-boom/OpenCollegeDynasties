const { test } = require('node:test'),
  assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js'),
  A = require('../' + out + '/alignment.js');
const initial = newWorld({
  name: 'Parity test',
  user: 'Coral Gables',
  seed: 'native-parity',
});
test('alignment moves preview immutably and preserve unique membership and divisions', () => {
  let cs = structuredClone(initial.conferences),
    target = cs.find((c) => c.name === 'Deep South'),
    source = cs.find((c) => c.teams.includes('Coral Gables'));
  target.groups = [
    { id: 'g0', name: 'East', teams: target.teams.filter((_, i) => i % 2 === 0) },
    { id: 'g1', name: 'West', teams: target.teams.filter((_, i) => i % 2 === 1) },
  ];
  const before = JSON.stringify(cs),
    next = A.moveSchool(cs, 'Coral Gables', target.id, 'g1');
  assert.equal(JSON.stringify(cs), before);
  assert.equal(next.flatMap((c) => c.teams).length, 266);
  assert.equal(new Set(next.flatMap((c) => c.teams)).size, 266);
  assert.ok(next.find((c) => c.id === target.id).groups[1].teams.includes('Coral Gables'));
  assert.equal(next.find((c) => c.id === source.id).teams.length, source.teams.length - 1);
  E.validateAlignment(
    next,
    E.DATA.schools.map((s) => s.name),
  );
  const removed = A.stageUnassigned(next, target.teams);
  assert.throws(
    () =>
      E.validateAlignment(
        removed,
        E.DATA.schools.map((s) => s.name),
      ),
    /Assign|division/,
  );
});
test('universe files round-trip a board and reject schools in two conferences', () => {
  const cs = structuredClone(initial.conferences);
  cs[0].color = '#335577';
  const u = E.withAlignment(undefined, 'Test map', cs),
    loaded = E.fileAlignment(E.parseUniverse(JSON.stringify(u)));
  assert.equal(u.format, 'cfb-dynasty-universe', 'one universe file holds the map');
  assert.equal(loaded[0].color, '#335577');
  assert.equal(loaded.flatMap((c) => c.teams).length, 138);
  u.alignment[1].teams.push(u.alignment[0].teams[0]);
  assert.throws(() => E.validateUniverse(u), /two conferences/);
  const base = {
      format: 'cfb-dynasty-universe',
      year: 2026,
      name: 'Mine',
      schools: [{ id: 'Coral Gables', name: 'Gables' }],
    },
    kept = E.withAlignment(base, 'Mine with my map', cs);
  assert.equal(kept.schools[0].name, 'Gables', 'saving a map keeps the universe’s schools');
  assert.equal(kept.alignment.length, cs.filter((c) => c.teams.length).length);
});
test('a locked game keeps its week in the 14-week season', () => {
  const w = newWorld({
    name: 'Locked',
    user: 'Coral Gables',
    seed: 'locked-native-season',
    scheduleRules: {
      conferenceGames: 8,
      baseYear: 2026,
      seed: 'locked-native',
      locks: [{ home: 'Coral Gables', away: 'Florida', week: 1 }],
      conferenceRules: {},
    },
  });
  const lock = w.season.games.find((g) => g.home === 'Coral Gables' && g.away === 'Florida');
  assert.equal(lock.week, 1);
  assert.equal(w.season.config.weeks, E.SEASON_WEEKS);
  assert.equal(w.season.games.length, (266 * E.SEASON_GAMES) / 2);
  assert.equal(E.validateWorld(w), true);
});
test('per-conference targets protect fixed-week rivalries and annual division opponents', () => {
  const alignment = E.alignments(),
    c = alignment.find((c) => c.name === 'Deep South');
  c.groups = [
    { id: 'a', name: 'East', teams: c.teams.filter((_, i) => i % 2 === 0) },
    { id: 'b', name: 'West', teams: c.teams.filter((_, i) => i % 2 === 1) },
  ];
  const a = c.groups[0].teams[0],
    b = c.groups[0].teams[1],
    rules = {
      conferenceGames: 8,
      baseYear: 2026,
      seed: 'protected-native',
      locks: [],
      conferenceRules: {
        [c.id]: {
          games: 9,
          structure: 'divisions',
          groups: c.groups,
          playGroupAnnually: true,
          protected: [{ a, b, week: 12 }],
        },
      },
    };
  const w = newWorld({
    name: 'Protected',
    user: 'Coral Gables',
    seed: 'protected-native',
    alignment,
    scheduleRules: rules,
  });
  const g = w.season.games.find(
    (g) => [g.home, g.away].includes(a) && [g.home, g.away].includes(b),
  );
  assert.equal(g.week, 12);
  for (const group of c.groups)
    for (const n of group.teams)
      for (const other of group.teams.filter((t) => t !== n))
        assert.ok(
          w.season.games.some(
            (g) => [g.home, g.away].includes(n) && [g.home, g.away].includes(other),
          ),
        );
  assert.throws(() => E.validateRules(w, { ...rules, conferenceGames: E.SEASON_GAMES + 1 }));
});
test('conference identity and advanced schedule configuration reject corrupted saves', () => {
  const w = structuredClone(initial);
  w.conferences[0].logo = 'javascript:alert(1)';
  assert.throws(() => E.validateWorld(w));
  delete w.conferences[0].logo;
  w.settings.rules.locks = [{ home: 'Coral Gables', away: 'Unknown', week: 30 }];
  assert.throws(() => E.validateWorld(w));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
