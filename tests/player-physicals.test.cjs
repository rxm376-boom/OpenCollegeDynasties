const { test } = require('node:test'),
  assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js'),
  P = require('../' + out + '/physicals.js');
const w = newWorld({
    name: 'Physical lifecycle',
    user: 'Coral Gables',
    seed: 'physical-regression',
  }),
  copy = () => structuredClone(w),
  dims = (p) => [p.height, p.weight, p.physicalVersion];
test('all roster players and recruits have calibrated measurements', () => {
  assert.ok(
    [...w.players, ...w.recruits].every(
      (p) => p.height && p.weight && p.physicalVersion === E.PHYSICAL_BASELINE.version,
    ),
  );
  assert.deepEqual(E.loadWorld(copy()).players.map(dims), w.players.map(dims));
});
test('position and recruiting tier change distributions while retaining overlapping builds', () => {
  const means = {};
  for (const pos of E.POSITIONS) {
    means[pos] = {};
    for (const stars of [3, 5]) {
      const generated = Array.from({ length: 4000 }, (_, i) =>
        P.generatePhysical({ id: pos + i, position: pos, stars }, 'distribution', true),
      );
      assert.ok(
        generated.every(
          (p) => p.height >= 60 && p.height <= 88 && p.weight >= 130 && p.weight <= 420,
        ),
      );
      means[pos][stars] = {
        height: generated.reduce((n, p) => n + p.height, 0) / generated.length,
        weight: generated.reduce((n, p) => n + p.weight, 0) / generated.length,
        heights: new Set(generated.map((p) => p.height)),
      };
    }
    const a = means[pos][3],
      b = means[pos][5];
    assert.ok(
      [...a.heights].some((h) => b.heights.has(h)),
      pos + ' tier overlap',
    );
  }
  assert.ok(means.OL[3].weight > means.CB[3].weight + 70);
  assert.ok(Math.abs(means.OL[3].height - means.OL[5].height) > 0.1);
  assert.ok(Math.abs(means.WR[3].weight - means.WR[5].weight) > 1);
  console.log(
    'Tier-conditioned means',
    JSON.stringify(
      Object.fromEntries(
        ['QB', 'WR', 'OL', 'DL', 'CB'].map((p) => [
          p,
          Object.fromEntries(
            [3, 5].map((t) => [t, { height: means[p][t].height, weight: means[p][t].weight }]),
          ),
        ]),
      ),
    ),
  );
});
test('initial roster tiers reflect school recruiting mixes and growth keeps player identity', () => {
  const five = (school) => E.roster(w, school).filter((p) => p.entryStars >= 4).length;
  assert.ok(five('Alabama') > five('Akron'));
  const old = structuredClone(w.players.find((p) => p.year === 0 && p.position === 'OL')),
    x = copy(),
    p = x.players.find((p) => p.id === old.id);
  p.year++;
  P.initializePhysicals(x);
  assert.equal(p.height, old.height);
  assert.equal(p.entryStars, old.entryStars);
  assert.ok(p.weight >= old.weight);
  const weight = p.weight;
  P.initializePhysicals(x);
  assert.equal(p.weight, weight);
});
test('transfer pedigree follows the original school, not the destination', () => {
  const x = copy(),
    p = x.players.find((p) => p.school === 'Akron'),
    before = p.entryStars;
  p.school = 'Alabama';
  delete p.entryStars;
  delete p.physicalVersion;
  P.initializePhysicals(x);
  assert.equal(p.entryStars, before);
});
test('recruit dimensions survive enrollment; portal profiles keep the same player identity', () => {
  let x = copy();
  x.phase = 'departures';
  E.advance(x);
  assert.ok(x.transfers.length);
  for (const t of x.transfers) {
    const original = w.players.find((p) => p.id === t.player.id);
    assert.deepEqual(dims(t), dims(original));
    assert.deepEqual(dims(t.player), dims(original));
  }
  const recruit = x.recruits[0],
    school = recruit.preferences.favorite || 'Coral Gables';
  recruit.commitment = school;
  recruit.status = 'signed';
  recruit.offers = [{ school, amount: 10000, years: 3 }];
  x.players = x.players.filter((p) => p.school !== school || p.position !== recruit.position);
  x.recruits = [recruit];
  x.phase = 'final';
  E.advance(x);
  const enrolled = x.players.find((p) => p.id === recruit.id);
  assert.ok(enrolled);
  assert.deepEqual(dims(enrolled), dims(recruit));
  assert.equal(enrolled.hometown, recruit.hometown);
});
test('walk-ons receive measurements and invalid imported measurements are rejected', () => {
  let x = copy();
  x.players = x.players.filter((p) => p.id !== E.roster(x)[0].id);
  x = E.act(x, { type: 'walkon', position: 'OL' });
  const p = x.players.find((p) => p.id.startsWith('walk-user'));
  assert.ok(p.height && p.weight);
  assert.ok(p.weight > 250);
  for (const [key, value] of [
    ['height', NaN],
    ['height', 1],
    ['weight', -1],
    ['weight', 10000],
  ]) {
    const bad = copy();
    bad.players[0][key] = value;
    assert.throws(() => E.validateWorld(bad), /physical/);
  }
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
