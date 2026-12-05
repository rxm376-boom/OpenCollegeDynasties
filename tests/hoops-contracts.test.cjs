const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const SCH = require('../' + out + '/hoops/schedule.js');
const { validateBasketballContract } = require('../' + out + '/hoops/contracts.js');
const { rngFor } = require('../' + out + '/hoops/recruiting.js');

function fixture() {
  const conferences = ['East', 'West'].map((id) => ({
    id,
    teams: Array.from({ length: 12 }, (_, i) => id + i),
    games: 20,
    format: { size: 8 },
  }));
  const s = { sport: 'mbb', year: 2026, conferences },
    w = { hoops: { mbb: s }, scheduleInvites: [] };
  const contract = (home, away, year = 2027) => ({
    id: [home, away, year].join('-'),
    sport: 'mbb',
    from: home,
    to: away,
    status: 'accepted',
    legs: [{ year, home, away, neutral: false, guarantee: 0 }],
  });
  return { s, w, contract };
}

test('basketball contracts reject duplicates and hold both seasons against booking and rule changes', () => {
  const { s, w, contract } = fixture(),
    a = contract('East0', 'West0');
  a.legs.push({ year: 2028, home: a.to, away: a.from, neutral: false, guarantee: 0 });
  s.requests = { West0: { year: 2028, games: [{ opp: 'East0', site: 'home' }] } };
  assert.throws(
    () => validateBasketballContract(w, a),
    /already have a basketball game booked for 2028/,
  );
  delete s.requests;
  w.scheduleInvites.push({ ...contract(a.to, a.from, 2028), status: 'pending' });
  assert.doesNotThrow(() => validateBasketballContract(w, a));
  w.scheduleInvites[0].status = 'accepted';
  assert.throws(
    () => validateBasketballContract(w, a),
    /already have a basketball game booked for 2028/,
  );
  w.scheduleInvites = Array.from({ length: 9 }, (_, i) =>
    contract('West0', 'East' + (i + 1), 2028),
  );
  assert.throws(() => validateBasketballContract(w, a), /West0 needs 10 nonconference openings/);
  assert.throws(
    () => SCH.checkConferenceGameBookings(s, s.conferences[1], 22, w.scheduleInvites),
    /West0 needs 9/,
  );
  w.scheduleInvites = [];
  s.conferences[1].joining = ['East0'];
  assert.throws(() => validateBasketballContract(w, a), /outside your basketball conference/);
  assert.ok(s.conferences[0].teams.includes('East0'), 'validation must not move a school');
});

test('only signed playable basketball legs reserve a dated fixture, including after realignment', () => {
  const { s, w, contract } = fixture(),
    signed = contract('East1', 'West1');
  signed.legs[0].neutral = true;
  const pending = { ...contract('East0', 'West0'), status: 'pending' },
    expired = contract('East2', 'West2', 2026),
    otherSport = { ...contract('East3', 'West3'), sport: 'football' },
    voided = contract('East4', 'West4');
  voided.legs[0].voidReason = 'Conference alignment';
  w.scheduleInvites = [pending, expired, otherSport, voided, signed];
  const schedule = () =>
    SCH.buildSchedule({
      sport: 'mbb',
      year: 2027,
      conferences: s.conferences,
      strength: () => 60,
      r: rngFor('contract-draw'),
      invitations: w.scheduleInvites,
      rivals: [[signed.from, signed.to]],
    });
  const games = schedule(),
    pair = (g) => [g.h, g.a].includes(signed.from) && [g.h, g.a].includes(signed.to) && g.k !== 'e';
  assert.deepEqual(
    games.filter((g) => g.scheduleInviteId).map((g) => [g.scheduleInviteId, g.h, g.a, g.n, g.k]),
    [[signed.id, signed.from, signed.to, true, 'n']],
  );
  assert.equal(games.filter(pair).length, 1);
  s.conferences[0].teams.push(signed.to);
  s.conferences[1].teams = s.conferences[1].teams.filter((t) => t !== signed.to);
  const realigned = schedule().filter(pair);
  assert.equal(realigned.length, 1);
  assert.deepEqual(
    [realigned[0].scheduleInviteId, realigned[0].h, realigned[0].a, realigned[0].n, realigned[0].k],
    [signed.id, signed.from, signed.to, true, 'c'],
  );
});
