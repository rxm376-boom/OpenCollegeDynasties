// Seven full seasons of single-player athletic director play: finances settle once a year,
// players graduate and retire, roster limits hold, and the world stays under its save size.
// Its own file so the season loop runs beside the rest of the dynasty tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const initial = newWorld({
  name: 'Dynasty test',
  user: 'Coral Gables',
  seed: 'dynasty-regression',
});
const copy = () => structuredClone(initial);

test('full multiyear loop settles finances once, retires players, preserves limits and supports future seasons', () => {
  let w = copy();
  const originalIds = new Set(w.players.map((p) => p.id));
  for (let year = 2026; year < 2033; year++) {
    w = E.act(w, { type: 'advance', target: 15 });
    assert.equal(w.phase, 'early');
    w = E.act(w, { type: 'advance' });
    assert.equal(w.phase, 'championship');
    w = E.act(w, { type: 'advance' });
    assert.equal(w.phase, 'playoff');
    assert.equal(w.field.length, 24);
    for (let round = 0; round < 5; round++) w = E.act(w, { type: 'simulateRound' });
    assert.ok(E.bracket(w).champion);
    assert.equal(E.bracket(w).completed, 23);
    w = E.act(w, { type: 'advance' });
    assert.equal(w.history.length, year - 2025);
    for (let i = 0; i < 5; i++) w = E.act(w, { type: 'advance' });
    assert.equal(w.year, year + 1);
    assert.equal(w.phase, 'regular');
    assert.equal(w.week, 1);
    assert.ok(w.players.every((p) => p.year < 5 && p.played < 4));
    for (const s of w.schools) {
      assert.ok(E.roster(w, s.name).length <= w.rosterLimit);
      if (s.name !== w.user) assert.ok(E.depth(w, s.name).every((d) => d.players.length > 0));
    }
  }
  assert.ok(!w.players.some((p) => originalIds.has(p.id)));
  assert.ok(w.players.length <= 266 * w.rosterLimit);
  // a world of FBS and FCS football (docs/SAVE_SIZE.md)
  assert.ok(Buffer.byteLength(JSON.stringify(w)) < 48000000);
  assert.equal(E.schoolOf(w).ledger.filter((l) => l.label === 'Tickets').length, 7);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
