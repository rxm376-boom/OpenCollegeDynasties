const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  P = require('../' + dir + '/program.js'),
  w = newWorld({ name: 'Depth acceptance', user: 'Coral Gables', seed: 'depth-acceptance' });
test('an upper deck preserves the fan base and does not create spectators', () => {
  const a = E.finance(w),
    x = structuredClone(w),
    v = E.schoolOf(x).venue,
    added = E.venueDeckSeats(v, 'east');
  v.zones.east.deck += 1;
  const b = E.finance(x),
    M = require('../' + dir + '/management.js'),
    before = M.gameRevenues(w),
    after = M.gameRevenues(x);
  // Games with empty seats keep their crowd; only a sold-out game can fill the new seats, and
  // only with fans who already wanted tickets.
  before.forEach((g, i) => {
    if (g.attendance < g.capacity) assert.equal(after[i].attendance, g.attendance);
    else assert.ok(after[i].attendance - g.attendance <= added);
    assert.ok(after[i].attendance >= g.attendance);
  });
  assert.equal(E.schoolOf(x).audience?.fanSupport, E.schoolOf(w).audience?.fanSupport);
  assert.ok(
    b.attendance - a.attendance <= added * before.filter((g) => g.attendance >= g.capacity).length,
  );
  assert.ok(b.operations > a.operations);
  // a deck pays back only from fans turned away, game by game: with none turned away it earns
  // only its opening lift and never pays back within the half of its life a school waits
  const full = structuredClone(w);
  for (const g of full.season.games) g.ticketPrice = 1000;
  const deck = E.venuePlan(full, 'football', w.user, 'east', 'deck');
  assert.ok(deck.payback === null || deck.payback > E.VENUE_LIFE.deck / 2, 'nobody turned away');
});
test('reserve distributions are transparent and cash does not directly buy school grades', () => {
  const a = E.finance(w),
    x = structuredClone(w);
  E.schoolOf(x).cash += 100000000;
  const b = E.finance(x);
  assert.ok(b.reserveDistribution > a.reserveDistribution);
  assert.equal(b.income, a.income);
  assert.equal(b.spending, b.salary + b.operations + b.coach);
  assert.equal(b.net, b.income - b.spending);
  assert.equal(E.schoolOf(x).attributes.resources, E.schoolOf(w).attributes.resources);
});
test('player identity survives transfers and positional skills contribute to strength', () => {
  const p = E.roster(w)[0],
    x = structuredClone(w),
    q = x.players.find((q) => q.id === p.id);
  q.school = 'Florida';
  assert.deepEqual(E.playerIdentity(x, q), E.playerIdentity(w, p));
  const labels = new Set(E.playerIdentity(w, p).traits.map((t) => t.label));
  assert.equal(labels.size, E.keyRatings(p.position).length);
  assert.ok(E.playerIdentity(w, p).traits.some((t) => t.score !== p.ability));
  const before = E.strength(w, w.user);
  for (const q of x.players.filter((p) => p.school === w.user && p.position === 'QB')) {
    q.ratings = q.ratings.map(() => 10);
    q.ability = E.footballOverall('QB', q.ratings);
    q.potential = 100;
  }
  assert.ok(E.strength(x, w.user) < before);
});
test('staff specialties and facilities affect development with bounded gains', () => {
  const p = E.roster(w)[1],
    x = structuredClone(w),
    s = E.schoolOf(x);
  s.coach.style = 'developer';
  s.attributes.development = 90;
  s.attributes.facilities = 95;
  const good = P.developmentInputs(x, p).base;
  s.coach.style = 'recruiter';
  s.attributes.facilities = 30;
  assert.ok(P.developmentInputs(x, p).base < good);
  const identity = E.playerIdentity(w, p);
  assert.ok(['steady', 'early', 'late', 'volatile'].includes(identity.tendency));
});
test('CPU strategy persists until review, then adapts to financial pressure', () => {
  const x = structuredClone(w),
    s = E.schoolOf(x, 'State of Ohio'),
    style = s.program.style;
  s.cash = -1000000;
  assert.equal(E.strategy(x, s.name), style);
  x.year++;
  P.reviewProgram(x, s);
  assert.equal(E.strategy(x, s.name), 'value');
  assert.match(s.program.reason, /reserves/);
  const before = JSON.stringify(s.program);
  P.reviewProgram(x, s);
  assert.equal(JSON.stringify(s.program), before);
});
test('recruiting plans use all contract years and signing reasons use actual preferences', () => {
  const p = w.recruits[0],
    o = { school: w.user, amount: 300000, years: 3 },
    f = E.recruitingFit(w, p, o);
  assert.equal(f.years.length, 3);
  assert.equal(f.years[2].room, E.futureBudget(w, w.user, 2) - o.amount);
  const q = { ...p, offers: [o] };
  assert.ok(E.explainChoice(w, q, w.user).length > 0);
  assert.ok(f.reasons.length);
});
test('decision queue and narrative only describe observable world state', () => {
  const x = structuredClone(w);
  E.schoolOf(x).cash = -1;
  assert.ok(E.decisionQueue(x).some((d) => d.title === 'Review school finances'));
  assert.equal(P.weeklyStories(w, 1).length, 0);
  const g = x.season.games.find((g) => [g.home, g.away].includes(x.user));
  g.winner = g.home;
  assert.ok(
    P.weeklyStories(x, g.week).every((s) => s.title.includes(g.home) || !s.detail.includes(g.id)),
  );
});
test('program data rejects malformed saves', () => {
  const x = structuredClone(w);
  E.schoolOf(x).program = { ...E.schoolOf(w).program, risk: 100 };
  assert.throws(() => E.validateWorld(x));
});

test('debt prevents an unfunded roster spending spiral while preserving existing contracts', () => {
  const x = structuredClone(w),
    s = E.schoolOf(x);
  s.cash = -100000000;
  s.nil = 200000000;
  const before = JSON.stringify(x.players);
  assert.ok(E.financialBidRoom(x, x.user, 0) < E.futureBudget(x, x.user, 0));
  assert.throws(() =>
    E.act(x, { type: 'offer', id: x.recruits[0].id, amount: 50000000, years: 3 }),
  );
  assert.equal(JSON.stringify(x.players), before);
});
test('delegated recruiting chooses attainable targets and reserves only a bounded offer plan', () => {
  const x = structuredClone(w),
    base = x.recruits.find((p) => p.position === 'QB'),
    expensive = {
      ...structuredClone(base),
      id: 'r-expensive',
      rating: 99,
      preferences: { ...base.preferences, money: 0.9 },
      offers: [{ school: 'State of Ohio', amount: 5000000, years: 3 }],
    },
    attainable = { ...structuredClone(base), id: 'r-attainable', rating: 80, offers: [] };
  x.recruits = [expensive, attainable];
  const upper = x.players.find((p) => p.school === x.user && p.position === 'QB' && p.year === 1);
  upper.year = 3;
  upper.played = 3;
  const available = E.budget(x).available,
    next = E.act(x, { type: 'delegate' });
  assert.ok(
    next.recruits.find((p) => p.id === 'r-attainable').offers.some((o) => o.school === x.user),
  );
  assert.ok(
    !next.recruits.find((p) => p.id === 'r-expensive').offers.some((o) => o.school === x.user),
  );
  assert.ok(
    next.recruits
      .flatMap((p) => p.offers)
      .filter((o) => o.school === x.user)
      .reduce((n, o) => n + o.amount, 0) <= available,
  );
});
test('remote non-power schools skip financially unrealistic elite targets but can make credible bids', () => {
  const x = structuredClone(w),
    p = structuredClone(x.recruits[0]);
  p.stars = 5;
  p.position = 'QB';
  p.state = 'CA';
  p.hometown = 'Los Angeles';
  p.preferences.money = 0.9;
  p.preferences.geography = 'home';
  p.offers = [];
  const a = E.targetAssessment(x, p, 'Akron', 100000, 3);
  assert.equal(a.eligible, false);
  assert.match(a.reason, /Compensation|funding/);
  const s = E.schoolOf(x, 'Akron');
  s.nil = 25000000;
  s.cash = 50000000;
  const b = E.targetAssessment(x, p, 'Akron', 2000000, 3);
  assert.equal(b.eligible, true);
  assert.equal(E.conferenceOf(x, 'Akron').tier, 'non-power');
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
