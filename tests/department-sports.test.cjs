// One department across sports: the shared revenue-sharing cap, the budget by sport, arena
// builds funded like football ones, basketball in sponsors, fans and booster asks, and the
// one decision list.
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  FANS = require('../' + dir + '/fans.js'),
  AG = require('../' + dir + '/agenda.js');
const base = newWorld({
  name: 'Department',
  user: 'Durham',
  seed: 'department-sports',
  sports: ['football', 'mbb'],
});
const clone = () => structuredClone(base);

test('one revenue-sharing cap covers football and the school’s part of basketball NIL', () => {
  const w = clone();
  for (const s of w.schools)
    assert.ok(
      s.nil + E.hoopsShare(w, s.name) <= E.revenueShareCap(w) + 5000,
      s.name + ' is within the cap',
    );
  const room = E.shareRoom(w, 'Durham');
  assert.ok(room < E.revenueShareCap(w), 'Duke basketball uses part of the cap');
  assert.throws(() => E.act(w, { type: 'nil', amount: room + 1000000 }), /basketball uses/);
  const p = E.previewDecision(w, { type: 'nil', amount: room + 1000000 });
  assert.ok(p.errors.some((e) => /across all sports/.test(e)));
});

test('the budget by sport lists every team and the department lines', () => {
  const b = E.departmentBudget(clone());
  assert.deepEqual(
    b.cols.map((c) => c.key),
    ['football', 'mbb', 'department'],
  );
  for (const c of b.cols) {
    assert.equal(c.net, c.income - c.costs - c.pay);
    for (const n of [c.income, c.costs, c.pay]) assert.ok(Number.isInteger(n));
  }
  assert.ok(b.cols[1].income > 0, 'basketball has a budget before its first season closes');
});

test('arena builds use a donor campaign and a loan, like the stadium', () => {
  let w = clone();
  const before = E.venuePlan(w, 'basketball', 'Durham', 'lounge', 'lounge');
  assert.equal(before.blocked, null);
  const build = {
    type: 'venueBuild',
    sport: 'basketball',
    slot: 'lounge',
    piece: 'lounge',
    campaign: true,
    loanYears: 5,
  };
  const preview = E.previewDecision(w, build);
  assert.ok(preview.rows.some((r) => r.label === 'Donor campaign'));
  assert.ok(preview.rows.some((r) => r.label === 'Loan'));
  assert.ok(preview.rows.some((r) => r.label === 'Recruit Lounge level'));
  const owedBefore = E.loanDebt(E.schoolOf(w));
  w = E.act(w, build);
  const after = E.venuePlan(w, 'basketball', 'Durham', 'concourse', 'concourse');
  assert.ok(after.blocked, 'one arena build at a time');
  assert.equal(
    E.venueOf(w, 'basketball', 'Durham').build.finish,
    before.finish + 1,
    'a campaign opens a season later',
  );
  assert.ok(E.loanDebt(E.schoolOf(w)) > owedBefore);
  E.validateWorld(w);
});

test('basketball lifts sponsors and fans and never lowers them', () => {
  const w = clone();
  assert.ok(FANS.departmentBrand(w, 'Durham') > 1, 'a blue-blood basketball brand helps sponsors');
  assert.ok(FANS.departmentBrand(w, 'Durham') <= 1.16);
  for (const s of w.schools) assert.ok(FANS.departmentBrand(w, s.name) >= 1);
  // a finished basketball season with an NCAA bid adds fan points
  const rec = { year: w.year - 1, lines: { Durham: [30, 5, 16, 4, 1, 5, 2] } };
  w.hoops.mbb.history = [...(w.hoops.mbb.history || []), rec];
  const pts = FANS.hoopsFanPoints(w, 'Durham');
  assert.equal(pts.points, 8);
  assert.ok(pts.reasons.some((r) => /national semifinals/i.test(r)));
  // the fans' NCAA ask is judged at the end of the athletic year, on the season played in it
  w.hoops.mbb.history.push({ ...rec, year: w.year });
  assert.equal(AG.met(w, 'Durham', { kind: 'ncaa', from: 'fans', title: '', pledge: 0 }), true);
});

test('basketball deadlines join the one decision list', () => {
  const SE = require('../' + dir + '/hoops/season.js'),
    w = clone(),
    s = w.hoops.mbb;
  s.step = SE.events('mbb').findIndex((e) => e.key === 'early');
  // a deadline is a decision only with a roster spot to fill
  const one = s.players.find((p) => p.school === 'Durham');
  s.players = s.players.filter((p) => p !== one);
  const q = E.decisionQueue(w);
  assert.ok(
    q.some((d) => d.sport === 'mbb' && /early signing day/.test(d.title)),
    JSON.stringify(q.map((d) => d.title)),
  );
});

test('basketball-only Home lists basketball and school-wide decisions', () => {
  const w = clone();
  w.sports = ['mbb'];
  w.hoops.mbb.players = w.hoops.mbb.players.filter((p) => p.school !== w.hoops.user);
  const decisions = E.decisionQueue(w);
  assert.ok(decisions.some((d) => d.sport === 'mbb'));
  assert.ok(decisions.every((d) => d.school || d.sport === 'mbb'));
  for (const phase of ['regular', 'final']) {
    w.phase = phase;
    assert.ok(E.advanceChecklist(w).every((item) => item.destination === 'world'));
  }
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
