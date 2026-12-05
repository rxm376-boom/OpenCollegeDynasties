// School editing: the picked school can be renamed, recolored or regraded in its own universe.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const { schoolColors } = require('../' + out + '/school-colors.js');

const custom = {
  replaces: 'Akron',
  name: 'Lakeshore Tech',
  nickname: 'Gulls',
  city: 'Lakeshore',
  primary: '#0b3d91',
  secondary: '#f2c230',
  grade: 'B',
};

test('a custom school replaces a real one everywhere in its universe', () => {
  const real = newWorld({ name: 'Real', user: 'Akron', seed: 'tb' }),
    akron = E.schoolOf(real, 'Akron');
  let w = newWorld({ name: 'Built', user: 'Akron', seed: 'tb', custom });
  assert.equal(w.user, 'Lakeshore Tech');
  assert.deepEqual(w.customSchools, [custom]);
  assert.equal(w.schools.length, 266);
  assert.ok(!w.schools.some((s) => s.name === 'Akron'));
  assert.equal(E.conferenceOf(w, 'Lakeshore Tech').name, E.conferenceOf(real, 'Akron').name);
  const f = E.schoolFact('Lakeshore Tech');
  assert.equal(f.city, 'Lakeshore');
  assert.equal(f.state, 'OH', 'keeps the replaced campus');
  assert.equal(f.grade, 'B');
  assert.match(f.logo, /^data:image\/svg\+xml,/);
  assert.match(decodeURIComponent(f.logo), />LT</);
  assert.equal(schoolColors('Lakeshore Tech').primary, '#0b3d91');
  assert.ok(
    E.schoolOf(w, 'Lakeshore Tech').attributes.coaching > akron.attributes.coaching,
    'a B grade starts above Akron',
  );
  assert.ok(w.players.filter((p) => p.school === 'Lakeshore Tech').length === 105);
  assert.ok(E.alignments().some((c) => c.teams.includes('Lakeshore Tech')));
  // two weeks, so a week-one bye still leaves a played game
  w = E.act(w, { type: 'advance', target: 3 });
  assert.equal(w.week, 3);
  assert.ok(w.season.games.some((g) => g.winner && [g.home, g.away].includes('Lakeshore Tech')));
  E.validateWorld(JSON.parse(JSON.stringify(w)));
  // A plain universe afterwards has Akron back.
  const plain = newWorld({ name: 'Plain', user: 'Akron', seed: 'tb' });
  assert.equal(plain.user, 'Akron');
  assert.ok(E.schoolFact('Akron') && !E.schoolFact('Lakeshore Tech'));
  // Loading the custom save brings its school back.
  E.loadWorld(JSON.parse(JSON.stringify(w)));
  assert.ok(E.schoolFact('Lakeshore Tech'));
});

test('editing a school without renaming keeps its name; its badge takes the new colors', () => {
  E.activateSchools([]);
  const real = E.schoolFact('Akron').logo,
    edit = {
      replaces: 'Akron',
      name: 'Akron',
      primary: '#123456',
      secondary: '#abcdef',
      grade: 'A',
    };
  const w = newWorld({ name: 'Edited', user: 'Akron', seed: 'tb', custom: edit });
  assert.equal(w.user, 'Akron');
  assert.notEqual(E.schoolFact('Akron').logo, real);
  assert.match(E.schoolFact('Akron').logo, /^data:image\/svg\+xml/);
  assert.equal(E.schoolFact('Akron').grade, 'A');
  assert.equal(schoolColors('Akron').primary, '#123456');
  assert.throws(() => E.validateCustomSchool({ ...edit, name: 'Alabama' }));
  E.validateWorld(JSON.parse(JSON.stringify(w)));
  E.activateSchools([]);
});

test('team builder rejects duplicate names, bad colors and unknown slots', () => {
  for (const bad of [
    { ...custom, name: 'State of Ohio' },
    { ...custom, name: 'x' },
    { ...custom, primary: 'blue' },
    { ...custom, replaces: 'Nowhere' },
    { ...custom, grade: 'Z' },
  ])
    assert.throws(() => newWorld({ name: 'Bad', user: 'Akron', seed: 'tb', custom: bad }));
  const w = newWorld({ name: 'Built', user: 'Akron', seed: 'tb', custom });
  const broken = JSON.parse(JSON.stringify(w));
  broken.customSchools[0].primary = 'red';
  assert.throws(() => E.validateWorld(broken), /custom schools/);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
