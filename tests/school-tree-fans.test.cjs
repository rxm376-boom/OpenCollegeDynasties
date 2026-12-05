const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  T = require('../' + dir + '/school-tree.js'),
  F = require('../' + dir + '/fans.js'),
  M = require('../' + dir + '/management.js'),
  TV = require('../' + dir + '/media.js'),
  C = require('../' + dir + '/conferences.js'),
  R = require('../' + dir + '/recruiting.js'),
  L = require('../' + dir + '/league.js'),
  base = newWorld({ name: 'Trees and fans', user: 'Coral Gables', seed: 'tree-fans' });
const fresh = () => structuredClone(base);
const grant = (w, name, ...keys) => {
  const t = E.schoolOf(w, name).tree;
  for (const k of keys) t.paid[k] = T.price(w, name, k);
  t.nodes.push(...keys);
  TV.clearMediaCache(w);
  C.clearConferenceCache(w);
};

test('every school starts with an empty tree and its fans at their base', () => {
  for (const s of base.schools) assert.deepEqual(s.tree, { nodes: [], paid: {} });
  for (const s of base.schools) assert.equal(s.fans.base, s.audience.fanSupport);
});

test('nodes are bought with school funds at a share of the operating budget', () => {
  let w = fresh();
  const s = () => E.schoolOf(w),
    budget = M.finance(w).recurring;
  s().cash = 200000000;
  const price1 = T.price(w, w.user, 'design-build');
  assert.equal(price1, T.tierPrice(budget, 1));
  assert.ok(Math.abs(price1 / budget - 0.06) < 0.01, String(price1 / budget));
  w = E.act(w, { type: 'treeBuy', key: 'design-build' });
  assert.deepEqual(s().tree.nodes, ['design-build']);
  assert.equal(s().cash, 200000000 - price1);
  assert.deepEqual(s().ledger[0], { year: w.year, label: 'Design-build office', amount: -price1 });
  assert.throws(() => E.act(w, { type: 'treeBuy', key: 'lean-upkeep' }), /other node/);
  assert.throws(() => E.act(w, { type: 'treeBuy', key: 'capital-campaign' }), /tier 2/);
  const price2 = T.price(w, w.user, 'premium-seating');
  w = E.act(w, { type: 'treeBuy', key: 'premium-seating' });
  assert.ok(price2 > price1 * 2);
  const price3 = T.price(w, w.user, 'landmark-venue');
  w = E.act(w, { type: 'treeBuy', key: 'landmark-venue' });
  assert.equal(s().tree.paid['landmark-venue'], price3);
  assert.throws(() => E.act(w, { type: 'treeBuy', key: 'nope' }), /listed/);
  E.validateWorld(w);
  // A node costs every school the same share of its own budget, not the same dollars.
  const big = T.price(w, 'Alabama', 'sponsor-sales'),
    small = T.price(w, 'Akron', 'sponsor-sales');
  assert.ok(big > small * 4, big + ' vs ' + small);
  w = fresh();
  s().cash = T.price(w, w.user, 'design-build') - 1;
  assert.throws(() => E.act(w, { type: 'treeBuy', key: 'design-build' }), /Not enough/);
});

test('changing a pick waits for the offseason review and returns half the money paid', () => {
  let w = fresh();
  E.schoolOf(w).cash = 200000000;
  for (const key of ['donor-collective', 'portal-network', 'buyout-relief'])
    w = E.act(w, { type: 'treeBuy', key });
  assert.throws(() => E.act(w, { type: 'treeRefund', key: 'portal-network' }), /review/);
  w.phase = 'review';
  const paid = E.schoolOf(w).tree.paid,
    back = Math.round(paid['portal-network'] / 2) + Math.round(paid['buyout-relief'] / 2),
    cash = E.schoolOf(w).cash;
  w = E.act(w, { type: 'treeRefund', key: 'portal-network' });
  const t = E.schoolOf(w).tree;
  assert.deepEqual(t.nodes, ['donor-collective']);
  assert.deepEqual(Object.keys(t.paid), ['donor-collective']);
  assert.equal(E.schoolOf(w).cash, cash + back);
  E.validateWorld(w);
});

test('the endowment node seeds the endowment with half its price, once', () => {
  let w = fresh();
  const s = () => E.schoolOf(w);
  s().cash = 300000000;
  for (const key of ['alumni-relations', 'alumni-network']) w = E.act(w, { type: 'treeBuy', key });
  const before = s().treasury.endowment,
    price = T.price(w, w.user, 'endowment');
  w = E.act(w, { type: 'treeBuy', key: 'endowment' });
  assert.equal(s().treasury.endowment, before + Math.round(price / 2));
  w.phase = 'review';
  w = E.act(w, { type: 'treeRefund', key: 'endowment' });
  w = E.act(w, { type: 'treeBuy', key: 'endowment' });
  assert.equal(s().treasury.endowment, before + Math.round(price / 2));
});

test('staff-run schools buy their tree from cash above their reserve', () => {
  const w = fresh(),
    rich = E.schoolOf(w, 'Alabama'),
    reserve = M.finance(w, 'Alabama').recurring * 0.15;
  rich.cash = reserve + T.price(w, 'Alabama', 'design-build') * 3;
  const cash = rich.cash;
  T.cpuSpend(
    w,
    () => reserve,
    (s, label, amount) => (s.cash += amount),
  );
  assert.ok(rich.tree.nodes.length >= 1);
  assert.ok(rich.cash >= reserve && rich.cash < cash);
  const poor = E.schoolOf(w, 'Akron');
  poor.cash = 0;
  T.cpuSpend(
    w,
    () => 0,
    (s, label, amount) => (s.cash += amount),
  );
  assert.equal(poor.tree.nodes.length, 0, 'no money, no nodes');
  assert.equal(E.schoolOf(w).tree.nodes.length, 0, 'the player buys their own');
});

test('facility nodes change quotes, upkeep and game-day spending', () => {
  const w = fresh(),
    before = M.projectQuote(w, 'training'),
    ops = M.finance(w).coreOperations,
    { extras } = M.finance(w, 'Coral Gables', 1),
    fans = M.gameRevenues(w, 'Coral Gables', 1).reduce((n, g) => n + g.attendance, 0);
  // Projects are priced from the budget, which lean upkeep lowers, so the campaign's discount is
  // measured against the quote with every other node in place.
  grant(w, 'Coral Gables', 'design-build', 'premium-seating', 'lean-upkeep');
  const full = M.projectQuote(w, 'training');
  grant(w, 'Coral Gables', 'capital-campaign');
  const after = M.projectQuote(w, 'training');
  assert.equal(after.finish, before.finish - 1);
  assert.equal(after.cost, Math.round(full.cost * 0.8));
  assert.ok(M.finance(w).coreOperations < ops);
  // premium seating adds $6 a fan at the game
  assert.ok(M.finance(w, 'Coral Gables', 1).extras >= extras + fans * 6 * 0.99);
});

test('collective money raises the player budget and is counted as income', () => {
  const w = fresh(),
    limit = E.budget(w).limit,
    income = M.finance(w).income,
    boosters = M.finance(w).collective;
  grant(w, 'Coral Gables', 'donor-collective', 'collective-expansion');
  const money = T.collective(w, 'Coral Gables'),
    paid = E.schoolOf(w).tree.paid,
    plain = paid['donor-collective'] * 0.35 + paid['collective-expansion'] * 0.2;
  assert.ok(money >= plain * 0.5 && money <= plain * 1.4, money + ' vs ' + plain);
  assert.equal(E.budget(w).limit, limit + money);
  assert.equal(M.finance(w).collective, boosters + money);
  assert.ok(M.finance(w).income > income);
});

test('recruiting, media and conference nodes move their numbers', () => {
  const w = fresh(),
    p = w.recruits.find((r) => r.status === 'open'),
    offer = { school: 'Coral Gables', amount: 200000, years: 3 };
  const fitBefore = R.fitBreakdown(w, structuredClone(p), offer).score,
    draw = TV.schoolDraw(w, 'Coral Gables'),
    target = w.conferences.find(
      (c) => c.id !== E.conferenceOf(w, 'Coral Gables').id && c.teams.length,
    ),
    fee = TV.movePreview(w, 'Coral Gables', target).exitFee,
    strategic = C.strategicFit(w, 'Coral Gables', target).score,
    tv = TV.mediaProposals(w, E.conferenceOf(w, 'Coral Gables'))[0].annual;
  grant(
    w,
    'Coral Gables',
    'booster-match',
    'national-campaign',
    'exit-terms',
    'league-office',
    'tv-negotiator',
  );
  assert.ok(R.fitBreakdown(w, structuredClone(p), offer).score > fitBefore);
  assert.ok(TV.schoolDraw(w, 'Coral Gables') > draw * 1.05);
  assert.ok(Math.abs(TV.movePreview(w, 'Coral Gables', target).exitFee - fee / 2) <= 1);
  assert.ok(C.strategicFit(w, 'Coral Gables', target).score >= strategic + 8);
  assert.ok(TV.mediaProposals(w, E.conferenceOf(w, 'Coral Gables'))[0].annual > tv * 1.02);
});

test('league members can run their own school tree', () => {
  assert.doesNotThrow(() =>
    L.guardMemberAction(base, 'Coral Gables', { type: 'treeBuy', key: 'design-build' }, false),
  );
  assert.doesNotThrow(() =>
    L.guardMemberAction(base, 'Coral Gables', { type: 'treeRefund', key: 'design-build' }, false),
  );
  for (const type of ['protectRivalry', 'nameTrophy'])
    assert.doesNotThrow(
      () => L.guardMemberAction(base, 'Coral Gables', { type, school: 'Gainesville U' }, false),
      type + ' is a member choice online',
    );
});

/** Plays out fan seasons with a fixed score each year. */
function seasons(w, name, scores) {
  const s = E.schoolOf(w, name),
    out = [];
  for (const score of scores) {
    const r = F.nextChange(w, name, score);
    s.audience.fanSupport = r.next;
    s.fans.history.push({
      year: 2026 + s.fans.history.length,
      wins: 6,
      losses: 6,
      expected: 0.5,
      score,
      change: r.change,
      support: r.next,
      reasons: [],
    });
    s.fans.history = s.fans.history.slice(-6);
    out.push(r.change);
  }
  TV.clearMediaCache(w);
  return out;
}
const revenue = (w, name) => {
  const f = M.finance(w, name, 1);
  return {
    tickets: f.tickets,
    wanted: f.wanted,
    donations: f.donations,
    sponsor: F.sponsorFactor(w, name),
  };
};

test('fans move at most four points a year, and one bad season costs less than three', () => {
  const one = fresh(),
    [first] = seasons(one, 'State of Ohio', [-40]);
  assert.ok(first < 0 && first >= -F.MAX_CHANGE);
  const three = fresh(),
    changes = seasons(three, 'State of Ohio', [-40, -40, -40]);
  for (const c of changes) assert.ok(Math.abs(c) <= F.MAX_CHANGE + 1e-9);
  assert.ok(changes.reduce((a, b) => a + b) < first * 2.5, 'three bad seasons cost a lot more');
  const up = fresh(),
    gains = seasons(up, 'Kansas', [40, 40, 40]);
  for (const c of gains) assert.ok(c > 0 && c <= F.MAX_CHANGE + 1e-9);
});

test('a long slump lowers attendance and donations by a bounded amount, then recovers', () => {
  const w = fresh(),
    name = 'State of Pennsylvania',
    start = revenue(w, name),
    support = E.schoolOf(w, name).audience.fanSupport;
  seasons(w, name, [-40, -40, -40, -40, -40]);
  const low = revenue(w, name),
    drop = support - E.schoolOf(w, name).audience.fanSupport,
    // a big brand that sells out loses fans who wanted seats before it loses ticket money
    gate = 1 - low.wanted / start.wanted,
    gifts = 1 - low.donations / start.donations;
  assert.ok(drop >= 12 && drop <= 20, 'fan support fell ' + drop);
  assert.ok(gate > 0.03 && gate < 0.3, 'fans wanting seats fell ' + gate);
  assert.ok(low.tickets <= start.tickets);
  assert.ok(gifts > 0.05 && gifts < 0.2, 'donations fell ' + gifts);
  assert.ok(low.sponsor < 1);
  seasons(w, name, [30, 30, 30]);
  const back = E.schoolOf(w, name).audience.fanSupport - (support - drop);
  // The cap is symmetric, so a five-year slump takes about as long to undo.
  assert.ok(back >= drop * 0.45, 'three good seasons win back about half: ' + back);
  seasons(w, name, [30, 30]);
  const restored = E.schoolOf(w, name).audience.fanSupport - (support - drop);
  assert.ok(restored >= drop * 0.85, 'five good seasons win back most: ' + restored + '/' + drop);
});

test('blue bloods never fall below their tradition floor', () => {
  const w = fresh(),
    blue = E.schoolOf(w, 'Alabama');
  seasons(w, 'Alabama', Array(15).fill(-40));
  assert.ok(blue.audience.fanSupport >= F.floor(blue) - 1e-9);
  assert.ok(blue.audience.fanSupport > E.schoolOf(w, 'Akron').audience.fanSupport + 10);
});

test('fan engagement softens drops and the endowment protects donations', () => {
  const a = fresh(),
    b = fresh();
  grant(b, 'Michigan', 'fan-engagement', 'endowment');
  const plain = seasons(a, 'Michigan', [-40, -40]).reduce((x, y) => x + y),
    engaged = seasons(b, 'Michigan', [-40, -40]).reduce((x, y) => x + y);
  assert.ok(engaged > plain);
  assert.equal(F.donationFactor(b, 'Michigan'), 1);
  assert.ok(F.donationFactor(a, 'Michigan') < 1);
});

test('expectations come from the preseason view', () => {
  const w = fresh();
  assert.ok(F.expectation(w, 'Alabama') > 0.75);
  // the weakest FBS programs expect a little more with FCS games on the schedule
  assert.ok(F.expectation(w, 'State of Huntsville') < 0.45);
  // fans measure a school against the schedule it plays: the weakest program in an FCS
  // conference expects the least in it, well below a typical FCS school
  const weak = 'Lexington Military Institute',
    mates = E.conferenceOf(w, weak).teams.filter((n) => n !== weak),
    fcs = w.schools
      .filter((s) => E.conferenceOf(w, s.name)?.tier === 'fcs')
      .map((s) => F.expectation(w, s.name))
      .sort((a, b) => a - b);
  assert.ok(mates.every((n) => F.expectation(w, n) > F.expectation(w, weak)));
  assert.ok(F.expectation(w, weak) < fcs[fcs.length >> 1] - 0.1);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
