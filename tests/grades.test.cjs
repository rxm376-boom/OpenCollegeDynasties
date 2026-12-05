const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { E } = require('../scripts/football-test-build.cjs')();
const world = newWorld({
  name: 'Plus/minus verification',
  user: 'Alabama',
  seed: 'plus-minus-grades-v1',
});
test('all numeric boundaries map to one ordered grade and explicit grades round-trip', () => {
  const ranges = [
    ['F', 0, 44],
    ['D-', 45, 49],
    ['D', 50, 54],
    ['D+', 55, 59],
    ['C-', 60, 63],
    ['C', 64, 67],
    ['C+', 68, 71],
    ['B-', 72, 75],
    ['B', 76, 80],
    ['B+', 81, 84],
    ['A-', 85, 88],
    ['A', 89, 93],
    ['A+', 94, 100],
  ];
  for (const [g, lo, hi] of ranges) for (let n = lo; n <= hi; n++) assert.equal(E.grade(n), g);
  for (const g of E.GRADE_OPTIONS) {
    assert.equal(E.grade(E.gradeValue(g)), g);
    assert.ok(E.isGrade(g));
  }
  assert.equal(E.isGrade('A++'), false);
  assert.equal(E.isGrade('F-'), false);
  assert.equal(E.gradeValue('A'), 90);
  assert.equal(E.gradeValue('B'), 78);
  assert.equal(E.gradeValue('C'), 66);
  assert.equal(E.gradeValue('D'), 52);
  assert.equal(E.gradeValue('F'), 38);
});
test('no school opens as A+: Alabama and LSU start as A, and A+ is a level a program rises to', () => {
  assert.equal(E.schoolFact('Alabama').grade, 'A');
  assert.equal(E.schoolFact('State of Louisiana').grade, 'A');
  assert.ok(world.schools.every((s) => E.schoolFact(s.name)?.grade !== 'A+'));
  assert.equal(E.grade(E.schoolOf(world, 'Alabama').attributes.coaching), 'A');
  assert.equal(E.grade(E.schoolOf(world, 'State of Louisiana').attributes.coaching), 'A');
  // Opening rosters come from each school's historical recruiting, so team power reads a
  // touch below the program grade.
  assert.match(E.grade(E.power(world, 'Alabama')), /^A/);
  assert.match(E.grade(E.power(world, 'State of Louisiana')), /^A/);
});
test('save validation and audience editing accept plus/minus grades', () => {
  const w = structuredClone(world),
    before = JSON.stringify(w.players.map((p) => [p.id, p.ability, p.potential]));
  w.settings.simulationMode = 'grades';
  E.validateWorld(w);
  const invalid = structuredClone(w);
  invalid.settings.simulationMode = 'coin';
  assert.throws(() => E.validateWorld(invalid));
  assert.equal(JSON.stringify(w.players.map((p) => [p.id, p.ability, p.potential])), before);
  const updated = E.act(w, {
    type: 'audience',
    school: w.user,
    values: { marketReach: 'B+', fanSupport: 'A-', nationalAppeal: 'A+', growthPotential: 'C-' },
  });
  assert.equal(E.audienceGrades(updated, w.user).nationalAppeal, 'A+');
  E.validateWorld(updated);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
