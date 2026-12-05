// Generic schools and universe files: the game ships made-up names and drawn badges, and a file
// renames schools and conferences, brings logos and can customize generated offline rosters in a
// dynasty. Online leagues seat school ids and play in their universe file's names.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const { simulateStep } = require('../' + out + '/league-sim.js');

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const footballRoster = [
  { name: 'Sam Starter', pos: 'QB', year: 4, height: 75, weight: 220, number: 7, ovr: 88, pot: 92 },
  { name: 'Ray Runner', pos: 'RB', year: 2, state: 'FL', hometown: 'Tampa' },
  { name: 'Wes Wideout', pos: 'WR', year: 1 },
];
const file = {
  format: 'cfb-dynasty-universe',
  year: 2026,
  name: 'Test schools',
  schools: [
    {
      id: 'Coral Gables',
      name: 'Harbor Tech',
      abbr: 'HT',
      nickname: 'Pelicans',
      primary: '#004411',
      secondary: '#ffaa00',
      logo: PNG,
      stadium: 'Pelican Field',
      arena: 'Pelican Arena',
    },
    { id: 'Texas', name: 'Prairie U', nickname: 'Bison' },
  ],
  conferences: [{ id: 'Atlantic Seaboard', name: 'Seaboard Ten', short: 'Seaboard' }],
  // a file can't bring players or their records: these are ignored
  rosters: {
    football: { 'Coral Gables': footballRoster },
    mbb: { 'Coral Gables': [{ name: 'Gus Guard', pos: 'PG', year: 3, height: 74, ovr: 80 }] },
  },
  records: { 'Coral Gables': { game: {}, season: {}, career: {} } },
};

test('the game ships generic schools: made-up names, drawn badges, no logo files', () => {
  const data = JSON.parse(fs.readFileSync('lib/dynasty/data.json'));
  const names = new Set(data.schools.map((s) => s.name));
  for (const real of ['Miami', 'Ohio State', 'Notre Dame', 'Texas A&M', 'Georgia Tech'])
    assert.ok(!names.has(real), real);
  assert.ok(names.has('Coral Gables') && names.has('State of Ohio'));
  assert.ok(data.schools.every((s) => !s.logo && !s.unitid));
  // stadiums and arenas have no names anywhere, only seats
  assert.ok(data.schools.every((s) => !('stadiumName' in s)));
  const hoops = JSON.parse(fs.readFileSync('lib/dynasty/hoops-data.json'));
  assert.ok(!/"venue"/.test(JSON.stringify(hoops)));
  const named = E.validateUniverse(file).schools.find((s) => s.id === 'Coral Gables');
  assert.ok(!('stadium' in named) && !('arena' in named));
  assert.ok(!fs.existsSync('public/assets/logos') && !fs.existsSync('public/recruit-classes'));
  const w = newWorld({ name: 'Generic', user: 'Coral Gables', seed: 'generic' });
  assert.match(E.schoolFact('Coral Gables').logo, /^data:image\/svg\+xml/);
  assert.equal(w.universe, undefined);
});

test('a universe file renames schools and conferences and brings logos, ignoring arbitrary player lists', () => {
  assert.throws(() => E.validateUniverse({ format: 'other' }), /not a universe file/);
  assert.throws(
    () => E.validateUniverse({ ...file, schools: [{ id: 'Nowhere U', name: 'X' }] }),
    /Nowhere U/,
  );
  const w = newWorld({
    name: 'Imported',
    user: 'Harbor Tech',
    seed: 'universe',
    sports: ['football', 'mbb'],
    universe: file,
  });
  assert.equal(w.user, 'Harbor Tech');
  assert.ok(w.schools.some((s) => s.name === 'Prairie U'));
  assert.ok(!w.schools.some((s) => s.name === 'Coral Gables' || s.name === 'Texas'));
  assert.equal(E.originOf('Harbor Tech'), 'Coral Gables');
  assert.equal(E.activeName('Coral Gables'), 'Harbor Tech');
  assert.equal(E.schoolFact('Harbor Tech').logo, PNG);
  assert.ok(w.conferences.some((c) => c.name === 'Seaboard Ten'));
  const mine = w.players.filter((p) => p.school === 'Harbor Tech');
  assert.ok(!mine.some((p) => footballRoster.some((r) => r.name === p.name)));
  assert.deepEqual(
    mine.map((p) => [p.name, p.ability]),
    E.baseFootballRoster('Harbor Tech').map((p) => [p.name, p.ability]),
    'the base roster, whatever the file lists',
  );
  assert.ok(!w.hoops.mbb.players.some((p) => p.name === 'Gus Guard'));
  assert.equal(E.validateUniverse(file).rosters, undefined, 'a checked file keeps no rosters');
  assert.equal(w.universe.schools['Coral Gables'].logo, PNG);
  assert.equal(w.universe.records, undefined, 'record books start with the dynasty');
  assert.equal(E.validateWorld(w), true);

  // A loaded dynasty speaks in its file's names again after another one was active.
  newWorld({ name: 'Other', user: 'Coral Gables', seed: 'other' });
  assert.equal(E.activeName('Coral Gables'), 'Coral Gables');
  const back = E.loadWorld(structuredClone(w));
  assert.equal(E.activeName('Coral Gables'), 'Harbor Tech');
  assert.equal(back.user, 'Harbor Tech');
});

const playerEdits = {
  'Coral Gables': {
    football: {
      0: {
        name: 'Harbor Quarterback',
        number: 97,
        ratings: Array(30).fill(82),
        potential: 91,
        appearance: { face: 419, tone: 3, hair: 19, features: { eyeSpacing: -40 }, facialHair: 1 },
      },
      1: { number: 96 },
    },
    mbb: {
      0: {
        name: 'Harbor Guard',
        number: 96,
        r: Array(19).fill(83),
        wt: 193,
        intl: 'Canada',
        appearance: {
          face: 4,
          baseTone: 3,
          tone: 4,
          hair: 36,
          features: { upperLip: 35 },
          eyeColor: 1,
        },
      },
      1: { number: 97 },
    },
  },
};

test('offline universe roster edits survive export, renames and both sports starting a dynasty', () => {
  const H = require('../' + out + '/hoops/season.js');
  const original = E.parseUniverse(JSON.stringify({ ...file, rosterEdits: playerEdits }));
  assert.deepEqual(original.rosterEdits, playerEdits);
  const U = require('../' + out + '/universe.js');
  assert.deepEqual(U.withAlignment(original, 'Another map', []).rosterEdits, playerEdits);
  const w = newWorld({
    name: 'Edited roster',
    user: 'Harbor Tech',
    seed: 'edited-rosters',
    sports: ['football', 'mbb'],
    universe: original,
  });
  const football = w.players.find((p) => p.name === 'Harbor Quarterback'),
    basketball = w.hoops.mbb.players.find((p) => p.name === 'Harbor Guard');
  assert.equal(football.school, 'Harbor Tech');
  assert.deepEqual(football.appearance, playerEdits['Coral Gables'].football[0].appearance);
  assert.deepEqual(football.ratings, Array(30).fill(82));
  assert.equal(football.number, 97);
  assert.equal(football.potential, 91);
  assert.equal(basketball.school, 'Harbor Tech');
  assert.deepEqual(basketball.appearance, playerEdits['Coral Gables'].mbb[0].appearance);
  assert.deepEqual(basketball.r, Array(19).fill(83));
  assert.equal(basketball.intl, 'Canada');
  assert.equal(basketball.wt, 193);
  assert.equal(basketball.number, 96);
  assert.equal(E.validateWorld(w), true);
  const renamed = {
    ...original,
    schools: [{ ...original.schools[0], name: 'Seaside' }, original.schools[1]],
  };
  E.activateSchools([], true, E.universeOf(renamed));
  const fb = E.baseFootballRoster('Seaside'),
    bb = H.baseRoster('mbb', 'Seaside');
  assert.deepEqual([fb[0].id, bb[0].id], [football.id, basketball.id]);
  assert.deepEqual([fb[0].name, bb[0].name], [football.name, basketball.name]);

  // Replaying edits must be independent of the original number assignment and edit order.
  renamed.rosterEdits = {
    'Coral Gables': {
      football: { 0: { number: 96 }, 1: { number: 97 } },
      mbb: { 0: { number: 97 }, 1: { number: 96 } },
    },
  };
  E.activateSchools([], true, E.universeOf(renamed));
  assert.deepEqual(
    E.baseFootballRoster('Seaside')
      .slice(0, 2)
      .map((p) => p.number),
    [96, 97],
  );
  assert.deepEqual(
    H.baseRoster('mbb', 'Seaside')
      .slice(0, 2)
      .map((p) => p.number),
    [97, 96],
  );
  E.activateSchools();
});

test('roster edit imports reject out-of-range slots and fields outside the editor', () => {
  const validate = (rosterEdits) => E.validateUniverse({ ...file, rosterEdits });
  for (const rosterEdits of [
    { Unknown: { football: { 0: { year: 1 } } } },
    { Texas: { mbb: { 15: { year: 1 } } } },
    { Texas: { football: { 105: { year: 1 } } } },
    { Texas: { football: { 0: { salary: 50000 } } } },
    { Texas: { football: { 0: { ratings: Array(30).fill(100) } } } },
    { Texas: { mbb: { 0: { appearance: { face: 519, tone: 2, hair: 3 } } } } },
    { Texas: { mbb: { 0: { r: Array(10).fill(50) } } } },
    { Texas: { mbb: { 0: { number: 7 }, 1: { number: 7 } } } },
    { Texas: { mbb: { 0: { intl: '' } } } },
  ])
    assert.throws(() => validate(rosterEdits));
  assert.equal(validate({ Texas: { mbb: { 0: {} } } }).rosterEdits, undefined);
});

test('football jersey conflicts after a division change fall back to an available number', () => {
  const patches = {
    0: { number: 17, position: 'QB' },
    1: { number: 17, position: 'QB' },
    2: { number: 17, position: 'CB' },
    104: { name: 'Last FBS Slot' },
  };
  const universe = E.validateUniverse({ ...file, rosterEdits: { Texas: { football: patches } } });
  E.activateSchools([], true, E.universeOf(universe));
  const roster = E.baseFootballRoster('Prairie U', true);
  const displayed = require('../' + out + '/portraits.js').rosterNumbersFor(roster);
  assert.equal(displayed.get(roster[0].id), 17);
  assert.notEqual(displayed.get(roster[1].id), 17);
  assert.equal(displayed.get(roster[2].id), 17);
  assert.equal(roster.length, 63);
  assert.ok(!roster.some((p) => p.name === 'Last FBS Slot'));
  E.activateSchools();
});

test('online leagues seat school ids and play in the league file’s names', () => {
  const start = simulateStep({
    op: 'start',
    leagueId: 'lg-universe',
    name: 'File league',
    host: 'Coral Gables',
    humans: ['Coral Gables', 'Texas'],
    base: { ...file, rosterEdits: playerEdits },
    sports: ['football', 'mbb'],
  });
  assert.equal(start.world.universe.rosterEdits, undefined);
  assert.ok(!start.world.players.some((p) => p.name === 'Harbor Quarterback'));
  assert.ok(!start.world.hoops.mbb.players.some((p) => p.name === 'Harbor Guard'));
  assert.equal(start.world.user, 'Harbor Tech');
  assert.deepEqual(start.world.league.humans, ['Harbor Tech', 'Prairie U']);
  const step = simulateStep({
    op: 'step',
    world: start.world,
    actions: [{ school: 'Texas', action: { type: 'ticket', amount: 71 } }],
    humans: ['Coral Gables', 'Texas'],
    idle: [],
  });
  assert.deepEqual(step.skipped, []);
  assert.equal(step.world.schools.find((s) => s.name === 'Prairie U').ticket, 71);
});

test('a universe sets every school attribute and new dynasties start with it', () => {
  const pitt = {
    id: 'Pittsburgh',
    name: 'Pittsburgh',
    ratings: { coaching: 95, facilities: 90, academics: 91, tradition: 88 },
    fanSupport: 93,
    capacity: 70000,
    revenue: 180000000,
    endowment: 6000000000,
    enrollment: 36000,
  };
  const u = E.validateUniverse({
    format: 'cfb-dynasty-universe',
    year: 2026,
    name: 'Profiles',
    schools: [pitt],
  });
  assert.deepEqual(u.schools[0].ratings, pitt.ratings);
  assert.throws(
    () =>
      E.validateUniverse({
        format: 'cfb-dynasty-universe',
        year: 2026,
        name: 'Bad',
        schools: [{ ...pitt, ratings: { coaching: 120 } }],
      }),
    /30 to 99/,
  );
  const plain = newWorld({ name: 'p', user: 'Pittsburgh', seed: 'profile' });
  const w = newWorld({ name: 'p', user: 'Pittsburgh', seed: 'profile', universe: u });
  const s = w.schools.find((x) => x.name === 'Pittsburgh'),
    before = plain.schools.find((x) => x.name === 'Pittsburgh');
  assert.equal(s.attributes.coaching, 95);
  assert.equal(s.attributes.facilities, 90);
  assert.equal(s.attributes.academics, 91);
  assert.equal(s.attributes.tradition, 88);
  assert.equal(s.attributes.appeal, before.attributes.appeal);
  assert.equal(E.venueSeats(s.venue), 70000);
  assert.equal(s.audience.fanSupport, 93);
  assert.equal(s.fans.base, 93);
  assert.equal(E.schoolFact('Pittsburgh').athleticsRevenue, 180000000);
  assert.equal(E.schoolFact('Pittsburgh').enrollment, 36000);
  assert.ok(E.gradeValue(E.schoolFact('Pittsburgh').grade) > E.gradeValue('B'));
  E.activateSchools();
});

test('every school has one base roster, the same in every dynasty', () => {
  const a = newWorld({ name: 'a', user: 'Pittsburgh', seed: 'one' }),
    b = newWorld({ name: 'b', user: 'Pittsburgh', seed: 'two' }),
    names = (w) =>
      w.players.filter((p) => p.school === 'Pittsburgh').map((p) => [p.name, p.ability]);
  assert.deepEqual(names(a), names(b));
  const base = E.baseFootballRoster('Pittsburgh').map((p) => [p.name, p.ability]);
  assert.deepEqual(names(a), base);
  assert.equal(base.length, 105);
  const H = require('../' + out + '/hoops/season.js');
  const sport = H.createSport('mbb', 'any-seed', 2026, 0),
    team = sport.players.filter((p) => p.school === 'Pittsburgh').map((p) => p.name);
  assert.deepEqual(
    team,
    H.baseRoster('mbb', 'Pittsburgh').map((p) => p.name),
  );
});

test('the universe file sets the first season’s year', () => {
  assert.throws(() => E.validateUniverse({ ...file, year: undefined }), /year of the first season/);
  const w = newWorld({
    name: 'Later',
    user: 'Harbor Tech',
    universe: { ...file, year: 2031 },
  });
  assert.equal(w.year, 2031);
  assert.equal(w.calendar?.year ?? w.year, 2031);
  assert.equal(w.settings.rules.baseYear, 2031);
  assert.equal(w.fcs.year, 2031);
  assert.ok(w.schools.every((s) => s.coach.end === 2034));
  assert.ok(w.players.every((p) => p.end > 2031 && p.end <= 2035));
  assert.ok(w.recruits.every((r) => r.id.startsWith('r-2031-')));
  assert.ok(w.season.games.length > 0);
  // the generic schools start in the game's own year
  assert.equal(newWorld({ name: 'Base', user: 'Coral Gables' }).year, E.BASE_YEAR);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
