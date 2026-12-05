// The athletic department across sports: adding and dropping a sport at the start of a year
// offline, the league vote that does the same online, the all-sports cup and department history,
// and the school tree for a basketball program on its own books.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const CAL = require('../' + out + '/calendar.js');
const DEPT = require('../' + out + '/department.js');
const L = require('../' + out + '/league.js');
const TREE = require('../' + out + '/hoops/tree.js');
const PRO = require('../' + out + '/hoops/program.js');

const yearOf = (w) => (w.calendar ? w.calendar.year : w.year);
/** Plays every sport on staff decisions until the athletic year turns. */
function nextYear(w) {
  const y = yearOf(w);
  for (let i = 0; yearOf(w) === y && i < 400; i++) {
    if (w.calendar)
      for (const sp of CAL.deadlinesToday(w))
        w = E.act(
          w,
          sp === 'football' ? { type: 'delegate' } : { type: 'hoopsDelegate', sport: sp },
        );
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  assert.notEqual(yearOf(w), y, 'the athletic year turned');
  return w;
}

test('a dynasty adds basketball, drops football and brings football back, one year at a time', () => {
  let w = newWorld({ name: 'Dept', user: 'Durham', seed: 'department' });
  assert.equal(DEPT.sportsWindow(w), null, 'open at the start of the first year');
  w = E.act(w, { type: 'setSports', sports: ['football', 'mbb'] });
  assert.deepEqual(CAL.sportsOf(w), ['football', 'mbb']);
  assert.ok(w.hoops.mbb);
  w = E.act(w, { type: 'advance', until: 'event' });
  assert.throws(() => E.act(w, { type: 'setSports', sports: ['football'] }), /start/i);

  w = nextYear(w);
  assert.equal(DEPT.sportsWindow(w), null, 'open again at the turn of the year');
  w = E.act(w, { type: 'setSports', sports: ['mbb'] });
  assert.ok(!CAL.hasSport(w, 'football'));
  assert.equal(w.hoops.user, 'Durham');
  E.validateWorld(w);

  w = nextYear(w);
  const years = DEPT.cupYears(w);
  assert.ok(years.length >= 1, 'a finished year scores the cup');
  const rows = DEPT.cup(w, years[0]);
  assert.ok(rows.length > 100 && rows[0].points >= rows[rows.length - 1].points);
  const hist = DEPT.departmentHistory(w, 'Durham');
  assert.ok(
    hist.some((r) => r.football),
    'football years stay in the history',
  );
  assert.ok(
    hist.some((r) => r.mbb),
    'basketball years join it',
  );

  w = E.act(w, { type: 'setSports', sports: ['football', 'mbb'] });
  assert.ok(CAL.hasSport(w, 'football') && w.hoops.mbb);
  assert.equal(w.user, 'Durham');
  assert.equal(w.phase, 'regular');
  assert.equal(w.year, yearOf(w), 'the new football program starts this year');
  assert.ok(w.history.length >= 1, 'earlier football seasons survive');
  E.validateWorld(w);
  assert.throws(() => E.act(w, { type: 'setSports', sports: [] }), /./);
});

test('a league changes sports only when every member agrees', () => {
  const humans = ['Coral Gables', 'Texas'];
  let w = L.startLeague(
    newWorld({ name: 'Vote', user: 'Coral Gables', seed: 'dept-vote' }),
    'lg-dept',
    humans,
  );
  assert.throws(() => E.act(w, { type: 'setSports', sports: ['football', 'mbb'] }), /league/i);
  const proposal = { type: 'sportsVote', sports: ['football', 'mbb'] };
  let step = L.leagueStep(w, [{ school: 'Coral Gables', action: proposal }], humans);
  assert.deepEqual(CAL.sportsOf(step.world), ['football'], 'one yes is not enough');
  assert.deepEqual(
    step.world.league.sportsVote.yes,
    ['Coral Gables'],
    'the proposal waits for the rest',
  );

  step = L.leagueStep(
    w,
    [
      { school: 'Coral Gables', action: proposal },
      { school: 'Texas', action: proposal },
    ],
    humans,
  );
  assert.deepEqual(step.skipped, []);
  assert.deepEqual(CAL.sportsOf(step.world), ['football', 'mbb']);
  assert.ok(step.world.hoops.mbb);
  assert.ok(step.world.news.some((n) => /changed its sports/.test(n.title)));
  E.validateWorld(step.world);
});

test('the basketball school tree is bought with department cash and pays off', () => {
  const st = { name: 'Spokane', cash: 0 },
    t = TREE.treeOf(st);
  const tier1 = TREE.HOOPS_NODES.filter((n) => n.tier === 1);
  const [a, b] = tier1.filter((n) => n.branch === tier1[0].branch);
  const tier2 = TREE.HOOPS_NODES.find((n) => n.branch === a.branch && n.tier === 2);
  assert.match(TREE.blocked(st, a.key), /Not enough/);
  st.cash = 50_000_000;
  assert.match(TREE.blocked(st, tier2.key), /tier 1/);
  const price = TREE.cost('Spokane', a.key);
  assert.equal(price, TREE.tierCost('Spokane', 1));
  assert.ok(TREE.tierCost('Spokane', 3) > TREE.tierCost('Spokane', 2));
  TREE.buy(st, a.key, 2026);
  assert.equal(st.cash, 50_000_000 - price);
  assert.equal(t.paid[a.key], price);
  assert.equal(st.ledger[0].amount, -price);
  assert.match(TREE.blocked(st, b.key), /other node/);
  assert.throws(() => TREE.buy(st, a.key, 2026), /Already/);
  TREE.autoSpend(st, 2026);
  assert.ok(t.nodes.length > 1);
  assert.ok(st.cash >= TREE.budgetOf('Spokane') / 4, 'staff keep a reserve');

  let w = newWorld({
    name: 'Zags',
    user: 'Washington',
    hoopsSchool: 'Spokane',
    seed: 'dept-tree',
    sports: ['mbb'],
  });
  const own = PRO.schoolState(w.hoops, 'Spokane', false);
  own.cash = 50_000_000;
  // the collective pays back part of its price every season
  const node = TREE.HOOPS_NODES.find((n) => n.key === 'h-donor-collective');
  w = E.act(w, { type: 'hoopsTreeBuy', key: node.key });
  const after = w.hoops.schools.find((s) => s.name === 'Spokane');
  assert.deepEqual(after.tree.nodes, [node.key]);
  assert.equal(after.cash, 50_000_000 - TREE.cost('Spokane', node.key));
  assert.ok(TREE.has(w.hoops, 'Spokane', node.key));
  E.validateWorld(w);
  w = nextYear(w);
  const ledger = w.hoops.schools.find((s) => s.name === 'Spokane').ledger;
  assert.ok(
    ledger.some((l) => l.label === 'Endowment and donor collective' && l.amount > 0),
    'the collective pays at the turn',
  );
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
