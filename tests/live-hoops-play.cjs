// Shared by the real basketball game tests (live-hoops-games, live-hoops-game, live-hoops-seasons): the test
// world, a person's thumbs, and stretches played the way the screen plays them.
const assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
const E = require(path.resolve(dir, 'engine.js')),
  HE = require(path.resolve(dir, 'live/hoops-engine.js'));

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
const zags = () =>
  newWorld({
    name: 'Zags',
    user: 'Washington',
    hoopsSchool: 'Spokane',
    seed: 'zags',
    sports: ['mbb'],
  });

/** A little seeded luck for the person's thumbs. */
function thumbs(seed) {
  let x = seed;
  const r = () => (x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  let sx = 0,
    sz = 0,
    held = 0;
  return (tick, side) => {
    if (r() < 0.08) {
      sx = Math.round(r() * 200 - 100);
      sz = Math.round(r() * 200 - 100);
    }
    if (r() < 0.04) held = r() < 0.5 ? 0 : 1 << Math.floor(r() * 8);
    const call = r() < 0.002 ? 'pace:push' : '';
    return { tick, side, sx, sz, mx: 0, mz: 0, held, pick: r() < 0.003 ? 2 : -1, call };
  };
}
/**
 * Plays stretches the way the screen does: the person's inputs through the tape, the staffs'
 * sims with none. `each` hears every stretch before it is played, to make the person's choices.
 */
function play(game, tape, stretches, pad, each = () => {}) {
  for (let n = 0; n < stretches && !game.over; n++) {
    each(game, n);
    const setup = game.begin(),
      e = new HE.HoopsLive();
    e.start(setup);
    const simmed = !!game.simming;
    while (!e.result) e.step(simmed ? [] : [tape.take(pad(e.now.tick + 1, tape.side))]);
    if (simmed) tape.skip();
    else tape.close();
    game.apply(setup, e.result);
  }
}
const same = (a, b, what) => {
  assert.deepEqual(a.score, b.score, `${what}: score`);
  assert.deepEqual(a.box, b.box, `${what}: box`);
  assert.deepEqual(a.flow, b.flow, `${what}: flow`);
  assert.deepEqual(a.periods, b.periods, `${what}: periods`);
  assert.deepEqual(a.floor, b.floor, `${what}: the five on the floor`);
  assert.equal(a.clock, b.clock, `${what}: clock`);
};

module.exports = { dir, newWorld, zags, thumbs, play, same };
