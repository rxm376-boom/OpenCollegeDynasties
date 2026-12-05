// Universe files with gaps: schools a file leaves out, and what the game fills in around them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const HD = require('../' + out + '/hoops/data.js');

const gone = ['Berkeley', 'Idaho', 'Capital District'];
const file = {
  format: 'cfb-dynasty-universe',
  year: 2026,
  name: 'Gaps',
  schools: [{ id: 'Texas', name: 'Austin U' }],
  removed: gone,
};

test('import asks about every school a file says nothing about', () => {
  const all = E.missingSchools({ format: file.format, name: 'x', schools: [] });
  assert.ok(all.length > 300);
  const missing = E.missingSchools(file);
  assert.equal(missing.length, all.length - 1 - gone.length);
  assert.ok(!missing.includes('Texas') && !missing.includes('Idaho'));
  assert.equal(E.schoolLevel('Berkeley'), 'FBS');
  assert.equal(E.schoolLevel('Idaho'), 'FCS');
  assert.equal(E.schoolLevel('Capital District'), 'Basketball only');
  assert.throws(() => E.validateUniverse({ ...file, removed: ['Atlantis U'] }), /not a school id/);
  assert.deepEqual(E.validateUniverse(file).removed, [...gone].sort());
});

test('schools a universe leaves out play no football or basketball in it', () => {
  const w = newWorld({
    name: 'Gaps',
    user: 'Austin U',
    seed: 'gaps',
    fcs: true,
    sports: ['football', 'mbb'],
    universe: E.validateUniverse(file),
  });
  for (const id of gone) {
    assert.ok(!w.schools.some((s) => s.name === id), id + ' has no school');
    assert.ok(!w.conferences.some((c) => c.teams.includes(id)), id + ' is in no conference');
    const sport = 'mbb';
    assert.ok(!w.hoops[sport].programs[id], id + ' has no ' + sport + ' program');
    assert.ok(!w.hoops[sport].players.some((p) => p.school === id));
  }
  assert.equal(w.schools.length, 266 - 2);
  E.validateWorld(w);
  // a whole season and offseason run without them
  let next = fast(w);
  const start = next.year;
  for (let guard = 0; next.year === start && guard < 120; guard++) {
    try {
      next =
        next.phase === 'playoff' && !E.bracket(next).champion
          ? E.act(next, { type: 'simulateRound' })
          : E.act(next, { type: 'advance' });
    } catch (e) {
      if (!/playoff game is next/i.test(e.message)) throw e;
      next = E.act(next, { type: 'simulateRound' });
    }
  }
  assert.equal(next.year, start + 1);
  assert.ok(!next.schools.some((s) => gone.includes(s.name)));
  E.validateWorld(next);
  E.activateSchools([], true);
  assert.ok(HD.facts('mbb').teams['Capital District'], 'other universes keep it');
});

/** Decides games from team grades instead of playing them, to keep the test quick. */
function fast(w) {
  w = structuredClone(w);
  w.settings.simulationMode = 'grades';
  return w;
}

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
