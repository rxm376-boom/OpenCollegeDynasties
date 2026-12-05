const { test } = require('node:test'),
  assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js'),
  TV = require('../' + out + '/media.js');
const initial = newWorld({
    name: 'TV economics',
    user: 'Coral Gables',
    seed: 'tv-regression',
  }),
  copy = () => structuredClone(initial),
  sum = (v) => Object.values(v).reduce((n, x) => n + x, 0);
test('media audiences label sample coverage and estimated inputs', () => {
  const migrated = copy();
  assert.equal(E.MEDIA_BASELINE.sampleGames, 206);
  assert.equal(
    Object.values(E.MEDIA_BASELINE.schools).filter((s) => s.sampleGames > 0).length,
    116,
  );
  // one alumni rule for every school: enrollment, never a looked-up count for a few
  for (const name of ['State of Ohio', 'Northern Illinois'])
    assert.equal(E.audience(migrated, name).alumni, Math.round(E.schoolFact(name).enrollment * 12));
});
test('payout variants conserve a fixed pool with unequal audience and results shares', () => {
  for (const weights of [
    { equal: 100, audience: 0, performance: 0 },
    { equal: 0, audience: 100, performance: 0 },
    { equal: 0, audience: 0, performance: 100 },
    { equal: 60, audience: 25, performance: 15 },
  ]) {
    const w = copy(),
      c = E.conferenceOf(w, 'Coral Gables');
    c.tv.weights = weights;
    TV.clearMediaCache(w);
    const payouts = E.contractPayouts(w, c);
    assert.equal(sum(payouts), c.tv.annual);
    assert.ok(Object.values(payouts).every((n) => n >= 0));
    if (weights.equal !== 100) assert.ok(new Set(Object.values(payouts)).size > 1);
  }
  assert.throws(
    () =>
      E.act(initial, {
        type: 'mediaRules',
        conference: initial.conferences[0].id,
        weights: { equal: 70, audience: 30, performance: 20 },
        expansion: 'fixed',
        factor: 0,
      }),
    /100/,
  );
});
test('TV demand can favor a distant opponent while gates favor the nearby opponent', () => {
  const w = copy();
  const home = 'State of Ohio',
    // two conference opponents with the same appeal, one a short drive and one across the plains
    near = 'Indiana',
    far = 'Nebraska';
  E.audience(w, far).nationalAppeal = 98;
  E.audience(w, far).baseViewers = 4000000;
  E.audience(w, near).nationalAppeal = 60;
  E.audience(w, near).baseViewers = 1000000;
  const a = { id: 'near', home, away: near, week: 5, kind: 'nonconference', winner: null },
    b = { ...a, id: 'far', away: far };
  assert.ok(E.intrinsicViewers(w, b).viewers > E.intrinsicViewers(w, a).viewers);
  const want = (g) => g.attendance + g.turnedAway;
  assert.ok(want(E.gateRevenue(w, a)) > want(E.gateRevenue(w, b)));
  const before = E.intrinsicViewers(w, a).viewers;
  E.schoolOf(w, home).ticket = 200;
  E.schoolOf(w, home).venue.base = 200000;
  assert.equal(E.intrinsicViewers(w, a).viewers, before);
});
test('expansion can increase package value yet dilute members; fixed pools have no free extra payout', () => {
  const w = copy(),
    name = 'Northern Illinois',
    target = w.conferences.find((c) => c.tier === 'power' && !c.teams.includes(name));
  target.tv.expansion = 'fixed';
  const p = E.movePreview(w, name, target);
  assert.equal(p.to.beforePool, p.to.afterPool);
  assert.ok(p.memberGain < 0);
  assert.equal(sum(Object.fromEntries(p.to.rows.map((r) => [r.name, r.after]))), target.tv.annual);
  target.tv.expansion = 'value';
  target.tv.expansionFactor = 0.5;
  const value = E.movePreview(w, name, target);
  assert.ok(value.to.afterValue > value.to.beforeValue);
  assert.ok(value.to.afterPool > value.to.beforePool);
  assert.ok(value.memberGain < 0);
});
test('a school worth an average member costs the members nothing on a full value clause', () => {
  // Expansion was dead: the pool grew by half the value a school added while the split widened
  // a full share, so nearly every candidate cost each member $2.3-2.7M a year. On a full value
  // clause the deal grows by the share of the package the school adds: one adding more than an
  // average member's share raises the members' payouts, one adding less lowers them.
  const w = copy(),
    target = w.conferences.find((c) => c.tier === 'power');
  target.tv.expansion = 'value';
  target.tv.expansionFactor = 1;
  target.tv.weights = { equal: 100, audience: 0, performance: 0 };
  const n = target.teams.length,
    names = w.schools
      .map((s) => s.name)
      .filter((x) => !target.teams.includes(x))
      .slice(0, 40);
  let up = 0,
    down = 0;
  for (const name of names) {
    const p = E.movePreview(w, name, target),
      added = (p.to.afterValue - p.to.beforeValue) / p.to.beforeValue;
    // the pool grows by the same share of the deal as the value added; adding a school never
    // shrinks the deal itself
    assert.ok(
      Math.abs(
        p.to.afterPool - p.to.beforePool - Math.max(0, Math.round(p.to.beforePool * added)),
      ) <= 1,
      name,
    );
    if (Math.abs(added - 1 / n) < 0.002) continue;
    if (added > 1 / n) {
      assert.ok(p.memberGain >= 0, name + ' adds more than a member and costs the members');
      up++;
    } else {
      assert.ok(p.memberGain <= 0, name);
      down++;
    }
  }
  assert.ok(up + down > 10);
});
test('membership application matches preview and credits exit fees to conference reserves once', () => {
  const w = copy(),
    name = 'Coral Gables',
    current = E.conferenceOf(w, name),
    target = w.conferences.find((c) => c.id !== current.id),
    p = E.movePreview(w, name, target),
    reserves = current.treasury || 0;
  TV.applyMembership(w, name, target);
  assert.equal(current.treasury, reserves + p.exitFee);
  assert.equal(current.tv.annual, p.from.afterPool);
  assert.equal(target.tv.annual, p.to.afterPool);
  assert.equal(E.contractPayouts(w, target)[name], p.after);
  assert.equal(new Set(w.conferences.flatMap((c) => c.teams)).size, 266);
});
test('broadcast offers trade reach for cash; CPU uses valid deals and dynamic payout policies', () => {
  const w = copy(),
    c = E.conferenceOf(w, 'Coral Gables'),
    offers = E.mediaProposals(w, c),
    broadcast = offers.find((p) => p.years === 5 && p.partner === 'broadcast'),
    digital = offers.find((p) => p.years === 5 && p.partner === 'digital');
  assert.ok(digital.annual > broadcast.annual);
  assert.ok(digital.reach < broadcast.reach);
  const picked = TV.cpuMedia(w, c);
  assert.ok([3, 5, 7].includes(picked.years));
  assert.equal(c.tv.end, w.year + picked.years);
  assert.equal(sum(c.tv.weights), 100);
  assert.throws(() => TV.cpuMedia(w, c), /active/);
});
test('simulated TV audiences lock on advance and gate / TV distributions are never paid twice', () => {
  let w = copy(),
    g =
      w.season.games.find((g) => g.week === 1 && g.home === 'Coral Gables') ||
      w.season.games.find((g) => g.week === 1);
  const id = g.id;
  w = E.act(w, { type: 'advance', target: 2 });
  const booked = w.season.games.find((g) => g.id === id);
  assert.ok(booked.telecast);
  const audience = booked.telecast.viewers;
  E.audience(w, booked.home).baseViewers = 12000000;
  TV.clearMediaCache(w);
  assert.equal(E.mediaInventory(w).find((r) => r.game.id === id).viewers, audience);
  for (const s of w.schools) {
    const f = E.finance(w, s.name),
      rows = E.gameRevenues(w, s.name);
    assert.equal(
      rows.reduce((n, r) => n + r.media, 0),
      f.media,
    );
    assert.equal(
      f.income,
      f.tickets +
        f.extras +
        f.media +
        f.donations +
        f.sponsor +
        f.support +
        f.collective +
        f.guaranteeReceived +
        f.basketball +
        f.endowment,
    );
  }
});
test('new CPU schedules remain valid and preserve managed-school fixtures during optimization', () => {
  const w = copy(),
    before = w.season.games.filter((g) => [g.home, g.away].includes(w.user));
  TV.optimizeCpuSchedule(w);
  assert.deepEqual(
    w.season.games.filter((g) => [g.home, g.away].includes(w.user)),
    before,
  );
  for (const s of w.schools) {
    const gs = w.season.games.filter((g) => [g.home, g.away].includes(s.name));
    assert.equal(gs.length, 12);
    assert.equal(new Set(gs.map((g) => g.week)).size, 12);
    assert.ok(gs.every((g) => g.id === [g.home, g.away].sort().join('|')));
    assert.equal(new Set(gs.map((g) => (g.home === s.name ? g.away : g.home))).size, 12);
  }
});
test('audience grades, payout weights and telecasts reject corrupted saves', () => {
  for (const change of [
    (w) => (w.schools[0].audience.baseViewers = NaN),
    (w) => (w.conferences[0].tv.annual = -1),
    (w) => (w.conferences[0].tv.weights = { equal: 99, audience: 0, performance: 0 }),
    (w) => (w.season.games[0].telecast = { viewers: -1 }),
  ]) {
    const w = copy();
    change(w);
    assert.throws(() => E.validateWorld(w));
  }
});
test('settled media is immutable and audience growth is bounded by long-term potential', () => {
  const w = copy(),
    before = E.audience(w, 'Coral Gables').fanSupport;
  TV.settleMedia(w);
  const snapshot = structuredClone(w.season.mediaSettlement),
    cash = E.schoolOf(w).cash,
    c = E.conferenceOf(w, 'Coral Gables');
  c.tv.weights = { equal: 0, audience: 100, performance: 0 };
  assert.equal(E.annualPayout(w, 'Coral Gables'), snapshot.payouts['Coral Gables']);
  TV.settleMedia(w);
  assert.deepEqual(w.season.mediaSettlement, snapshot);
  assert.equal(E.audience(w, 'Coral Gables').history.length, 1);
  assert.ok(Math.abs(E.audience(w, 'Coral Gables').fanSupport - before) <= 1.1);
  assert.equal(E.schoolOf(w).cash, cash);
});

test('CPU conferences negotiate at world creation and use the same dilution rule as user invitations', () => {
  const w = copy();
  for (const c of w.conferences.filter((c) => !c.teams.includes(w.user)))
    assert.ok(c.tv.end > w.year);
  const name = 'Northern Illinois',
    target = w.conferences.find((c) => c.tier === 'power' && !c.teams.includes(name));
  target.tv.expansion = 'fixed';
  const p = E.movePreview(w, name, target);
  assert.ok(p.memberGain < 0);
  assert.equal(E.invitation(w, name, target).eligible, false);
});

test('seasons without gate receipts settle at the previewed gate income before fan growth', () => {
  let w = copy();
  for (const g of w.season.games) {
    g.winner = g.home;
    delete g.gate;
    delete g.telecast;
  }
  w.phase = 'playoff';
  w.field = E.selectPlayoffField(w);
  w.picks = {};
  for (let i = 0; i < 5; i++) w = E.act(w, { type: 'simulateRound' });
  const before = E.finance(w),
    cash = E.schoolOf(w).cash,
    champion = E.bracket(w).champion;
  w = E.act(w, { type: 'advance' });
  assert.equal(E.schoolOf(w).cash, cash + before.net + (champion === w.user ? 5000000 : 0));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
