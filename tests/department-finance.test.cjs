// Loans, the athletics endowment, donor campaigns and the stadium renovation (treasury.ts).
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  TR = require('../' + dir + '/treasury.js');
const base = newWorld({ name: 'Treasury', user: 'Coral Gables', seed: 'treasury-1' });
const clone = () => structuredClone(base);

test('after the books settle, next season pays from the grown endowment once', () => {
  const w = clone(),
    s = E.schoolOf(w),
    paid = E.finance(w, w.user).endowment,
    nextBefore = E.finance(w, w.user, 1).endowment;
  // the season's books grow the endowment; the offseason forecast must not grow it again
  TR.settle(s);
  w.phase = 'departures';
  assert.ok(Math.abs(E.finance(w, w.user, 1).endowment - nextBefore) <= 1);
  assert.ok(Math.abs(E.finance(w, w.user).endowment - paid) <= 1);
});
test('after the books settle, next season forecasts the next loan payment, not one past it', () => {
  const w = clone(),
    s = E.schoolOf(w);
  s.treasury.loans = [];
  TR.borrow(s, {
    amount: 2000000,
    years: 2,
    year: w.year,
    label: 'Test loan',
    limit: 1e9,
    power: true,
  });
  const next = E.finance(w, w.user, 1).loanPayments;
  assert.equal(next, 1050000);
  // the season's books pay the first $1M; the offseason forecast must not pay it down again
  TR.settle(s);
  w.phase = 'departures';
  assert.equal(E.finance(w, w.user, 1).loanPayments, next);
  assert.equal(E.finance(w, w.user, 2).loanPayments, 0);
});
test('every school starts with a whole-million athletics endowment paying 4%', () => {
  for (const s of base.schools) {
    assert.ok(s.treasury.endowment >= 1000000 && s.treasury.endowment <= 60000000, s.name);
    assert.equal(s.treasury.endowment % 1000000, 0);
    assert.equal(E.finance(base, s.name).endowment, Math.round(s.treasury.endowment * 0.04));
  }
  // a rich university's athletics endowment stops at the $60M ceiling
  assert.equal(E.schoolOf(base, 'South Bend').treasury.endowment, 60000000);
});

test('loans run 1 to 10 years at whole-number rates, up to one season of income', () => {
  let w = clone();
  const cash = E.schoolOf(w).cash,
    limit = E.loanLimit(E.finance(w).income);
  assert.throws(() => E.act(w, { type: 'loan', amount: 5000000, years: 11 }), /1 to 10/);
  assert.throws(() => E.act(w, { type: 'loan', amount: limit + 1000000, years: 5 }), /owe up to/);
  w = E.act(w, { type: 'loan', amount: 10000000, years: 5 });
  const s = E.schoolOf(w),
    [loan] = s.treasury.loans;
  assert.equal(s.cash, cash + 10000000);
  assert.ok(Number.isInteger(loan.rate) && loan.rate >= 5 && loan.rate <= 8);
  assert.equal(E.finance(w).loanPayments, 2000000 + (10000000 * loan.rate) / 100);
  TR.settle(s);
  assert.equal(s.treasury.loans[0].balance, 8000000);
  w = E.act(w, { type: 'repayLoan', id: loan.id });
  assert.equal(E.schoolOf(w).treasury.loans.length, 0);
  E.validateWorld(w);
});

test('the endowment allows one special draw a season, up to a quarter', () => {
  let w = clone();
  const before = E.schoolOf(w).treasury.endowment,
    most = Math.floor((before * 0.25) / 1000000) * 1000000;
  assert.throws(() => E.act(w, { type: 'endowmentDraw', amount: most + 1000000 }), /quarter/);
  w = E.act(w, { type: 'endowmentDraw', amount: 1000000 });
  assert.equal(E.schoolOf(w).treasury.endowment, before - 1000000);
  assert.throws(() => E.act(w, { type: 'endowmentDraw', amount: 1000000 }), /one special draw/);
  const s = E.schoolOf(w),
    after = s.treasury.endowment;
  TR.settle(s);
  assert.equal(s.treasury.endowment, Math.round(after * 1.02));
});

test('a donor campaign and a loan pay for an upper deck', () => {
  let w = clone();
  E.schoolOf(w).cash = 1000000;
  const s0 = E.schoolOf(w),
    q = E.venuePlan(w, 'football', w.user, 'east', 'deck'),
    share = E.campaignShare(s0.audience?.fanSupport ?? s0.attributes.appeal),
    cash = s0.cash;
  assert.ok(q.cost > s0.cash, 'an upper deck costs more than the school holds');
  w = E.act(w, {
    type: 'venueBuild',
    sport: 'football',
    slot: 'east',
    piece: 'deck',
    campaign: true,
    loanYears: 10,
  });
  const s = E.schoolOf(w),
    donors = Math.round((q.cost * share) / 100);
  assert.equal(s.venue.build.donors, donors);
  assert.equal(s.venue.build.finish, q.finish + 1);
  assert.equal(s.treasury.loans[0].years, 10);
  assert.ok(Math.abs(s.cash - cash) < 1000000, 'the loan covers the school’s share');
  E.validateWorld(w);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
