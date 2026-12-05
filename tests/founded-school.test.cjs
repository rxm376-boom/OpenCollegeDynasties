// Founded schools: a player-made FCS program with basketball, saved in the
// universe file, placed in its conferences and played through a full season.
// Uses the grade winner model so a season runs in a few minutes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const HD = require('../' + out + '/hoops/data.js');

const founded = {
  id: 'Miami Dade Tech',
  nickname: 'Sharks',
  primary: '#0b3d91',
  secondary: '#f2a900',
  city: 'Miami',
  state: 'FL',
  lat: 25.77,
  lon: -80.19,
  plan: 'community',
  conference: 'Piedmont',
  hoopsConference: 'Southern Coast',
};
const file = {
  format: 'cfb-dynasty-universe',
  year: 2026,
  name: 'My universe',
  schools: [],
  founded: [founded],
};

test('a founded school is checked, gets initials and stays out of other names', () => {
  const v = E.validateUniverse(file);
  assert.equal(v.founded[0].abbr, 'MDT');
  assert.throws(
    () => E.validateUniverse({ ...file, founded: [{ ...founded, id: 'Coral Gables' }] }),
    /already a school/,
  );
  assert.throws(
    () => E.validateUniverse({ ...file, founded: [{ ...founded, conference: 'Deep South' }] }),
    /FCS football conference/,
  );
  assert.throws(
    () => E.validateUniverse({ ...file, founded: [{ ...founded, plan: 'oil money' }] }),
    /founding plan/,
  );
});

test('a universe file adds a new FBS school: conference figures, its own ratings, a generated roster', () => {
  const added = {
      id: 'Sacramento Tech',
      division: 'FBS',
      nickname: 'Comets',
      primary: '#123456',
      secondary: '#fedcba',
      city: 'Sacramento',
      state: 'CA',
      lat: 38.58,
      lon: -121.49,
      conference: 'Pacific Coast',
      hoopsConference: 'Pacific Coast',
      capacity: 61000,
      ratings: { coaching: 90, facilities: 90, appeal: 90, resources: 90, development: 90 },
    },
    v = E.validateUniverse({ ...file, founded: [added] });
  assert.throws(
    () => E.validateUniverse({ ...file, founded: [{ ...added, conference: 'Piedmont' }] }),
    /FBS football conference/,
  );
  assert.throws(
    () => E.validateUniverse({ ...file, founded: [{ ...added, plan: 'boosters' }] }),
    /only an FCS school/,
  );
  const w = newWorld({ name: 'Comets', user: 'Sacramento Tech', seed: 'added', universe: v });
  const home = E.conferenceOf(w, 'Sacramento Tech');
  assert.equal(home.name, 'Pacific Coast');
  assert.equal(E.footballDivision('Sacramento Tech'), 'FBS');
  const fact = E.schoolFact('Sacramento Tech');
  assert.equal(fact.stadiumCapacity, 61000, 'the file sets the stadium');
  // what the file leaves out is the conference's middle, not a founding plan's small budget
  const peers = home.teams
    .filter((t) => t !== 'Sacramento Tech')
    .map((t) => E.schoolFact(t).athleticsRevenue)
    .sort((a, b) => a - b);
  assert.ok(fact.athleticsRevenue >= peers[0] && fact.athleticsRevenue <= peers[peers.length - 1]);
  assert.match(fact.grade, /^A/, 'its own ratings set the grade');
  const team = w.players.filter((p) => p.school === 'Sacramento Tech');
  assert.deepEqual(
    team.map((p) => p.name),
    E.baseFootballRoster('Sacramento Tech').map((p) => p.name),
    'a generated roster',
  );
  assert.ok(team.length > 40);
});

test('founding plans: community is bootstrapped, boosters give a cushion, both below FCS average', () => {
  const community = E.foundingBudget('community', 25.77, -80.19),
    boosters = E.foundingBudget('boosters', 25.77, -80.19),
    town = E.foundingBudget('boosters', 46.9, -110.4);
  assert.ok(community < boosters, 'boosters give more');
  assert.ok(town < boosters, 'a big city market is worth more than a small town');
  E.activateSchools([], true);
  const fcs = E.DATA.schools
    .filter((s) => s.division === 'FCS')
    .map((s) => s.athleticsRevenue)
    .filter((x) => x > 0);
  const avg = fcs.reduce((a, b) => a + b, 0) / fcs.length;
  assert.ok(boosters < avg, `${boosters} below the FCS average ${avg}`);
});

test('a map spot suggests a town and the nearest conferences; founding saves into the file', () => {
  E.activateSchools([], true);
  const o = E.foundingOptions(25.77, -80.19, 'FL');
  assert.ok(o.city, 'a town to start from');
  assert.equal(o.conferences.length, 6);
  assert.ok(o.conferences[0].miles <= o.conferences[5].miles, 'nearest first');
  // one list: each FCS conference with the basketball league its schools play in, by one name
  assert.ok(o.conferences.every((c) => c.teams > 0 && c.hoops.teams > 0));
  const piedmont = o.conferences.find((c) => c.name === 'Piedmont');
  assert.equal(piedmont.label, 'Piedmont Conference');
  assert.equal(piedmont.hoops.name, 'Piedmont Conference');
  // a conference without a same-named basketball league plays basketball nearby
  const prairie = E.foundingOptions(41.2, -96, 'NE').conferences.find((c) => c.name === 'Prairie');
  assert.equal(prairie.label, 'Prairie');
  assert.ok(prairie.hoops.name);
  assert.ok(o.budget.community < o.budget.boosters);
  const { conference, ...school } = founded;
  // the standard universe: a new file named after the school, with the map as setup has it
  const map = E.alignments(true),
    fresh = E.foundSchool(undefined, school, 'Piedmont', map);
  assert.equal(fresh.name, 'Miami Dade Tech universe');
  assert.equal(fresh.founded[0].conference, conference);
  assert.ok(fresh.alignment.find((c) => c.name === 'Piedmont').teams.includes('Miami Dade Tech'));
  // a file with its own map gets the school in that conference; a second school joins it
  const again = E.foundSchool(fresh, { ...school, id: 'Hialeah Poly' }, 'Piedmont');
  assert.deepEqual(
    again.founded.map((f) => f.id),
    ['Miami Dade Tech', 'Hialeah Poly'],
  );
  assert.ok(again.alignment.find((c) => c.name === 'Piedmont').teams.includes('Hialeah Poly'));
  assert.throws(
    () => E.foundSchool(fresh, school, 'Piedmont'),
    /already a school|listed twice|two conferences/,
  );
});

test('a founded school plays a full season of FCS football and basketball', () => {
  const v = E.validateUniverse(file);
  let w = newWorld({
    name: 'Sharks',
    user: 'Miami Dade Tech',
    seed: 'founded',
    fcs: true,
    sports: ['football', 'mbb'],
    universe: v,
  });
  const me = E.schoolOf(w, 'Miami Dade Tech');
  assert.ok(me, 'the school is in the world');
  assert.equal(E.footballDivision('Miami Dade Tech'), 'FCS');
  const conf = E.conferenceOf(w, 'Miami Dade Tech');
  assert.equal(conf.name, 'Piedmont', 'it joins the FCS conference it chose');
  const data = JSON.parse(fs.readFileSync('lib/dynasty/data.json'));
  assert.equal(conf.teams.length, data.alignments.fcs.Piedmont.length + 1, 'one school bigger');
  assert.ok(w.players.filter((p) => p.school === 'Miami Dade Tech').length >= 40, 'a roster');
  assert.ok(
    HD.facts('mbb')
      .conferences.find((c) => c.short === 'Southern Coast')
      .teams.includes('Miami Dade Tech'),
  );
  const sport = 'mbb';
  assert.ok(
    w.hoops[sport].players.some((p) => p.school === 'Miami Dade Tech'),
    sport + ' roster',
  );
  w = fast(w);
  const start = w.year;
  let guard = 0;
  while (w.year === start && guard++ < 120) {
    try {
      w =
        w.phase === 'playoff' && !E.bracket(w).champion
          ? E.act(w, { type: 'simulateRound' })
          : E.act(w, { type: 'advance' });
    } catch (e) {
      if (!/playoff game is next/i.test(e.message)) throw e;
      w = E.act(w, { type: 'simulateRound' });
    }
  }
  assert.equal(w.year, start + 1);
  const h = w.history.find((x) => x.year === start);
  assert.ok(h, 'the season is in the history');
  assert.ok(E.schoolOf(w, 'Miami Dade Tech'), 'still there after the offseason');
  E.validateWorld(w);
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
