const { test } = require('node:test');
const assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const { validateFootballContract, footballContractFits, publishFootballContracts } = require(
  '../' + dir + '/football-contracts.js',
);
const { validateRules, checkNextSeasonRules } = require('../' + dir + '/schedule-rules.js');
const competition = require('../' + dir + '/competition.js').default;

function fixture() {
  const conferences = Array.from({ length: 4 }, (_, n) => ({
    id: 'c' + n,
    name: 'Conference ' + n,
    teams: Array.from({ length: 10 }, (_, i) => 'School ' + n + '-' + i),
  }));
  const w = {
    seed: 'football-agreements',
    year: 2026,
    conferences,
    settings: { rules: { conferenceGames: 8, baseYear: 2026, locks: [] } },
    scheduleInvites: [],
  };
  const a = conferences[0].teams[0],
    b = conferences[1].teams[0];
  const offer = {
    id: 'football-deal',
    sport: 'football',
    from: a,
    to: b,
    status: 'pending',
    legs: [
      { year: 2027, home: a, away: b, neutral: false, guarantee: 150000 },
      { year: 2028, home: b, away: a, neutral: true, guarantee: 0 },
    ],
  };
  return { w, a, b, offer };
}
function publish(w) {
  return publishFootballContracts(w, (view) =>
    competition.generate(view.conferences, validateRules(view, view.settings.rules)),
  );
}
test('a signed football deal publishes its own venue in each year and ignores other statuses', () => {
  const { w, a, b, offer } = fixture();
  validateFootballContract(w, offer);
  w.scheduleInvites = [offer];
  w.year = 2027;
  assert.ok(publish(w).games.every((g) => !g.scheduleInviteId));
  offer.status = 'accepted';
  const first = publish(w).games.find((g) => g.scheduleInviteId === offer.id);
  assert.deepEqual([first.home, first.away, !!first.neutral, first.locked], [a, b, false, true]);
  w.year++;
  const second = publish(w).games.find((g) => g.scheduleInviteId === offer.id);
  assert.deepEqual([second.home, second.away, second.neutral, second.locked], [b, a, true, true]);
  assert.deepEqual(w.settings.rules.locks, []);
});
test('football checks both parties and every season against existing contracts and old schedule locks', () => {
  const { w, a, b, offer } = fixture();
  assert.ok(footballContractFits(w, offer));
  w.settings.rules.locks = [{ home: a, away: b, week: 0, year: 2028 }];
  assert.equal(footballContractFits(w, offer), false);
  assert.throws(() => validateFootballContract(w, offer), /duplicate/i);
  w.settings.rules.locks = [];
  w.scheduleInvites = [{ ...offer, status: 'accepted' }];
  assert.equal(footballContractFits(w, { ...offer, id: 'second' }), false);
  assert.throws(() => validateFootballContract(w, { ...offer, id: 'second' }), /duplicate/i);
  w.scheduleInvites = [];
  w.settings.rules.locks = w.conferences[2].teams
    .slice(0, 4)
    .map((t) => ({ home: t, away: b, week: 0, year: 2028 }));
  assert.equal(
    footballContractFits(w, offer),
    false,
    'the visitor can have a full nonconference slate',
  );
  assert.throws(() => validateFootballContract(w, offer), /too many conference|locked games/);
  w.scheduleInvites = [{ ...offer, status: 'accepted' }];
  assert.throws(
    () => checkNextSeasonRules(w, w.settings.rules),
    /too many conference|locked games/,
  );
});
test('football realignment preserves the contracted matchup inside the conference or voids that leg alone', () => {
  const { w, a, b, offer } = fixture();
  offer.status = 'accepted';
  w.scheduleInvites = [offer];
  const x = w.conferences[0],
    y = w.conferences[1];
  y.teams[0] = x.teams[1];
  x.teams[1] = b;
  w.year = 2027;
  const first = publish(w).games.find((g) => g.scheduleInviteId === offer.id);
  assert.deepEqual([first.kind, first.home, first.away], ['conference', a, b]);
  w.year = 2028;
  const game = publish(w).games.find((g) => g.scheduleInviteId === offer.id);
  assert.deepEqual([game.kind, game.home, game.away, game.neutral], ['conference', b, a, true]);
  w.year--;
  w.settings.rules.conferenceRules = {
    [x.id]: { games: 0, structure: 'none', groups: [], protected: [], playGroupAnnually: false },
  };
  assert.ok(publish(w).games.every((g) => !g.scheduleInviteId));
  assert.ok(offer.legs[0].voidReason);
  assert.equal(offer.legs[1].voidReason, undefined);
});
