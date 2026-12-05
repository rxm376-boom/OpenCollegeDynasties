const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const SM = require('../' + out + '/scheduling-money.js');
const PRO = require('../' + out + '/hoops/program.js');
const M = require('../' + out + '/management.js');
let initial;
const both = () =>
  structuredClone(
    (initial ??= E.createWorld({
      name: 'Schedule checks',
      user: 'Washington',
      sports: ['football', 'mbb'],
      seed: 'schedule-checks',
    })),
  );
function sign(w, sport, home, away, amount, neutral = false) {
  const year = sport === 'football' ? w.year : w.hoops.mbb.year;
  const leg = { year, home, away, neutral, guarantee: amount };
  w.scheduleInvites = [
    { id: 'deal', sport, from: home, to: away, status: 'accepted', legs: [leg] },
  ];
  return leg;
}
test('game-day checks are zero-sum, stay on the ledger across retries, and cash forecasts count them once', () => {
  const w = both(),
    g =
      w.season.games.find((g) => g.home === w.user && g.kind === 'nonconference') ??
      w.season.games[0],
    amount = 275000;
  const host = E.schoolOf(w, g.home),
    guest = E.schoolOf(w, g.away),
    leg = sign(w, 'football', g.home, g.away, amount, !!g.neutral);
  g.scheduleInviteId = 'deal';
  const before = [host.cash, guest.cash],
    budget = M.finance(w, g.home);
  const run = (final, id = 'deal') =>
    SM.settleScheduleGuarantee(w, 'football', w.year, g.home, g.away, !!g.neutral, final, id);
  run(false);
  run(true, 'wrong');
  assert.deepEqual([host.cash, guest.cash], before);
  run(true);
  run(true);
  assert.equal(leg.paid, true);
  assert.deepEqual([host.cash, guest.cash], [before[0] - amount, before[1] + amount]);
  assert.equal(host.ledger[0].amount, -amount);
  assert.equal(guest.ledger[0].amount, amount);
  g.winner = g.home;
  const restored = structuredClone(w);
  SM.settleSeasonGuarantees(restored, 'football');
  assert.equal(E.schoolOf(restored, g.home).cash, host.cash);
  g.winner = null;
  assert.equal(M.finance(w, g.home).closing, budget.closing);
});
test('signed zero terms replace the built-in FCS check and a voided leg restores ordinary terms', () => {
  const g = { id: 'buy', home: 'Washington', away: 'Hampton Roads', winner: null };
  const w = {
    year: 2026,
    season: { games: [g] },
    conferences: [
      { id: 'power', tier: 'power', teams: [g.home] },
      { id: 'fcs', tier: 'fcs', teams: [g.away] },
    ],
  };
  const normal = M.guaranteeChecks(w, g.home);
  const leg = sign(w, 'football', g.home, g.away, 0, !!g.neutral);
  g.scheduleInviteId = 'deal';
  const signed = M.guaranteeChecks(w, g.home);
  assert.equal(
    normal.paid - signed.paid,
    E.conferenceOf(w, g.home)?.tier === 'power' ? 650000 : 375000,
  );
  leg.voidReason = 'Realignment';
  assert.deepEqual(M.guaranteeChecks(w, g.home), normal);
});
test('basketball checks reach both standalone and shared accounts, with opponent-sensitive, shared neutral receipts', () => {
  const w = both(),
    s = w.hoops.mbb,
    host = 'Washington',
    guest = 'Spokane';
  const a = E.schoolOf(w, host),
    b = PRO.schoolState(w.hoops, guest, false),
    before = [a.cash, b.cash];
  const leg = sign(w, 'mbb', host, guest, 100000, true);
  const receipt = SM.scheduleGameEstimate(w, 'mbb', leg);
  assert.equal(receipt.hostNet + receipt.visitorNet, receipt.gate);
  assert.equal(receipt.visitorNet, Math.floor(receipt.gate / 2) + leg.guarantee);
  SM.settleScheduleGuarantee(w, 'mbb', s.year, host, guest, false, true, 'deal');
  assert.deepEqual([a.cash, b.cash], before);
  SM.settleScheduleGuarantee(w, 'mbb', s.year, host, guest, true, true, 'deal');
  assert.deepEqual([a.cash, b.cash], [before[0] - leg.guarantee, before[1] + leg.guarantee]);
  s.programs[host].ticket = 1.4;
  s.programs[host].fans = 25;
  s.programs[guest].prestige = 20;
  const weak = SM.scheduleGameEstimate(w, 'mbb', { ...leg, neutral: false });
  s.programs[guest].prestige = 95;
  const strong = SM.scheduleGameEstimate(w, 'mbb', { ...leg, neutral: false });
  assert.ok(strong.attendance > weak.attendance && strong.gate > weak.gate);
  const g = { h: host, a: guest, k: 'n', d: 1, wk: 12, hs: 70, as: 60, gate: strong.gate };
  s.games = [g, { ...g, hs: undefined, as: undefined }];
  assert.equal(PRO.basketballScheduleReceipts({ s, h: w.hoops }).get(host), strong.gate);
});
