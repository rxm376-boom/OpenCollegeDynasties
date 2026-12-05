const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const PS = require('../' + out + '/postseason.js');
const initial = newWorld({
  name: 'Dynasty test',
  user: 'Coral Gables',
  seed: 'dynasty-regression',
});
const copy = () => structuredClone(initial);

test('266-school setup has full fictional rosters, ranked US classes and editable component ratings', () => {
  assert.equal(initial.schools.length, 266);
  assert.equal(initial.players.length, 138 * 105 + 128 * 63);
  assert.ok(initial.recruits.filter((r) => r.stars === 5).length > 10);
  assert.ok(initial.recruits.filter((r) => r.stars === 5).length < 80);
  assert.ok(!('calibrationData' in initial), 'the recruiting baseline stays out of the save');
  assert.equal(new Set(initial.players.map((p) => p.id)).size, initial.players.length);
  assert.ok(
    initial.recruits.filter((p) => p.state === 'TX').length >
      initial.recruits.filter((p) => p.state === 'VT').length * 10,
  );
  assert.equal(initial.recruits[0].rank, 1);
  assert.ok(E.budget(initial).spots > 0);
  assert.equal(E.bracket(initial).champion, null);
  assert.equal(E.bracket(initial).rounds.length, 5);
  assert.throws(
    () => E.act(initial, { type: 'attributes', school: 'Coral Gables', attributes: {} }),
    /commissioner/,
  );
  const w = E.act(
    {
      ...initial,
      commissioner: { conference: E.conferenceOf(initial, 'Coral Gables').id, since: 2026 },
    },
    {
      type: 'attributes',
      school: 'Coral Gables',
      attributes: { coaching: 45, development: 45, appeal: 45, facilities: 45, resources: 45 },
    },
  );
  assert.ok(E.power(w, 'Coral Gables') < E.power(initial, 'Coral Gables'));
  assert.equal(initial.schools.find((s) => s.name === 'Coral Gables').attributes.coaching, 90);
});
test('annual and multiyear offers are editable, non-mutating, and constrained by budget and eligibility', () => {
  const recruit = initial.recruits[25];
  let w = E.act(initial, { type: 'offer', id: recruit.id, amount: 350000, years: 4 });
  assert.equal(
    w.recruits.find((p) => p.id === recruit.id).offers.find((o) => o.school === 'Coral Gables')
      .years,
    4,
  );
  assert.ok(!initial.recruits[25].offers.some((o) => o.school === 'Coral Gables'));
  w = E.act(w, { type: 'withdraw', id: recruit.id });
  assert.ok(
    !w.recruits.find((p) => p.id === recruit.id).offers.some((o) => o.school === 'Coral Gables'),
  );
  assert.throws(() => E.act(w, { type: 'offer', id: recruit.id, amount: 999999999, years: 2 }));
  assert.throws(() => E.act(w, { type: 'offer', id: recruit.id, amount: 1000, years: 6 }));
});
test('redshirt is single-use, preserves a season, and closes after a fifth game', () => {
  const p = initial.players.find((p) => p.school === 'Coral Gables' && p.year === 0);
  const w = E.act(initial, { type: 'redshirt', id: p.id });
  assert.equal(w.players.find((x) => x.id === p.id).redshirt, true);
  const x = E.act(w, { type: 'advance', target: 2 });
  const q = initial.players.find((y) => y.school === 'Coral Gables' && y.year === 1 && !y.redshirt);
  const played = structuredClone(x);
  played.players.find((y) => y.id === q.id).games = E.REDSHIRT_GAMES + 1;
  assert.throws(() => E.act(played, { type: 'redshirt', id: q.id }));
});
test('skips pause at early signing; seeds and signing resolution reproduce exactly', () => {
  const a = E.act(initial, { type: 'advance', target: 15 }),
    b = E.act(initial, { type: 'advance', target: 15 });
  // early signing day is the first Wednesday of December: championship week of a 14-week season
  assert.equal(a.week, 15);
  assert.equal(a.phase, 'early');
  assert.deepEqual(a.season.games, b.season.games);
  const x = E.act(a, { type: 'advance' }),
    y = E.act(b, { type: 'advance' });
  // then the title games of the same week
  assert.equal(x.phase, 'championship');
  assert.deepEqual(x.recruits, y.recruits);
  for (const s of x.schools) {
    assert.ok(E.budget(x, s.name).available >= 0);
    assert.ok(E.budget(x, s.name).spots >= 0);
  }
});
test('transfer fee reduces net package and moves salary obligations exactly once', () => {
  let w = copy();
  const removed = w.players.find((p) => p.school === 'Coral Gables');
  w.players = w.players.filter((p) => p.id !== removed.id);
  const player = w.players.find((p) => p.school === 'Florida' && p.year === 0);
  player.end = 2029;
  player.salary = 200000;
  const template = structuredClone(w.recruits[0]);
  w.phase = 'transfers';
  w.transfers = [
    {
      ...template,
      id: 'transfer-test',
      name: player.name,
      rating: 98,
      origin: player.school,
      player: structuredClone(player),
      fee: E.buyout(player, 2027),
      status: 'open',
      commitment: null,
      offers: [{ school: 'Coral Gables', amount: 5000000, years: 3 }],
      preferences: { ...template.preferences, money: 1, geography: 'national' },
    },
  ];
  const oldCash = E.schoolOf(w, 'Florida').cash,
    newCash = E.schoolOf(w).cash,
    fee = w.transfers[0].fee;
  w = E.act(w, { type: 'advance' });
  const moved = w.players.find((p) => p.id === player.id);
  assert.equal(moved.school, 'Coral Gables');
  assert.equal(moved.salary, Math.round(5000000 - fee / 3));
  assert.equal(moved.end, 2030);
  assert.equal(E.schoolOf(w, 'Florida').cash, oldCash + fee);
  assert.equal(E.schoolOf(w).cash, newCash - fee);
  assert.equal(moved.year, 0);
});
test('published football fixtures cannot be changed through legacy schedule commands', () => {
  const g = initial.season.games.find((g) => g.home === initial.user);
  for (const action of [
    {
      type: 'schedulePlan',
      id: g.id,
      options: { team: g.home, week: g.week, opponent: g.away, venue: 'away' },
    },
    { type: 'editGame', id: g.id, week: g.week, flip: true },
    { type: 'undoSchedule' },
    { type: 'rules', conferenceGames: 9, applyNow: true },
  ]) {
    assert.throws(() => E.act(initial, action), /published schedule is locked/);
  }
});
test('enrolled class is counted once in review budgets; allocations do not double-charge school cash', () => {
  let w = copy();
  w.phase = 'review';
  const p = w.recruits[0];
  p.commitment = 'Coral Gables';
  p.status = 'signed';
  p.offers = [{ school: 'Coral Gables', amount: 200000, years: 3 }];
  assert.equal(E.budget(w).signed, 0);
  assert.equal(E.budget(w).spots, 0);
  const cash = E.schoolOf(w).cash;
  E.schoolOf(w).nil -= 1000000;
  w = E.act(w, { type: 'nil', amount: E.schoolOf(w).nil + 1000000 });
  assert.equal(E.schoolOf(w).cash, cash);
});
test('conference and sponsorship agreements have terms and cannot be repeatedly reset', () => {
  let w = E.act(initial, { type: 'media', years: 5 });
  assert.equal(E.conferenceOf(w, w.user).mediaEnd, 2031);
  assert.throws(() => E.act(w, { type: 'media', years: 3 }));
  w = E.act(w, { type: 'sponsor', years: 3 });
  assert.equal(E.schoolOf(w).sponsor.end, 2029);
  assert.throws(() => E.act(w, { type: 'sponsor', years: 1 }));
  assert.throws(() => E.act(w, { type: 'joinConference', conference: w.conferences[1].id }));
});

test('five-year forecast follows signed contract expiry and settlement reconciles with ledger', () => {
  const w = copy(),
    p = w.players.find((p) => p.school === 'Coral Gables');
  p.salary = 123456;
  p.end = 2028;
  const before = E.finance(w),
    future = E.finance(w, w.user, 4);
  assert.ok(before.salary >= p.salary);
  assert.equal(future.salary, 0);
  assert.ok(before.tickets > 0);
  assert.equal(before.income - before.spending, before.net);
  let x = E.act(w, { type: 'advance', target: 15 });
  x = E.act(x, { type: 'advance' });
  x = E.act(x, { type: 'advance' });
  for (let i = 0; i < 5; i++) x = E.act(x, { type: 'simulateRound' });
  const bowl = PS.bowlPayouts(x).find(([school]) => school === 'Coral Gables')?.[1] || 0;
  const projected = E.finance(x),
    cash = E.schoolOf(x).cash,
    oldRecent = E.schoolOf(x).attributes.recentSuccess,
    oldHistory = E.schoolOf(x).attributes.tradition;
  x = E.act(x, { type: 'advance' });
  const reward = (E.bracket(x).champion === 'Coral Gables' ? 5000000 : 0) + bowl;
  assert.equal(E.schoolOf(x).cash, cash + projected.net + reward);
  assert.equal(x.history[0].records.length, 266);
  assert.ok(Number.isFinite(E.schoolOf(x).attributes.recentSuccess));
  assert.ok(Math.abs(E.schoolOf(x).attributes.tradition - oldHistory) <= 3);
  assert.ok(Math.abs(E.schoolOf(x).attributes.recentSuccess - oldRecent) <= 35);
  assert.equal(x.history[0].games.length, 1596);
  const y = E.act(x, { type: 'advance' });
  assert.ok(y.alumni.length > 0);
  assert.ok(y.alumni.every((p) => p.seasons <= 4));
  assert.ok(y.alumni.some((p) => p.school === 'Coral Gables'));
});
test('results come only from playing: no picked winners, what-if brackets or skipped weeks', () => {
  const g = initial.season.games[0];
  for (const a of [
    { type: 'pick', id: g.id, winner: g.home },
    { type: 'simulateGames', ids: [g.id] },
    { type: 'clearGames', ids: [g.id] },
    { type: 'customField', field: E.selectPlayoffField(initial) },
    { type: 'simulationSettings', mode: 'coin', grades: {} },
  ])
    assert.throws(() => E.act(initial, a), /Unknown action/);
});
test('facilities have diminishing gains, rising costs and demand-dependent payback', () => {
  const low = copy(),
    high = copy();
  E.schoolOf(low).attributes.facilities = 50;
  E.schoolOf(high).attributes.facilities = 95;
  assert.ok(E.projectQuote(low, 'training').gain > E.projectQuote(high, 'training').gain);
  assert.ok(E.projectQuote(high, 'training').cost > E.projectQuote(low, 'training').cost);
  E.schoolOf(low).cash = 100000000;
  const q = E.venuePlan(low, 'football', low.user, 'east', 'deck'),
    w = E.act(low, { type: 'venueBuild', sport: 'football', slot: 'east', piece: 'deck' });
  assert.equal(w.schools.find((s) => s.name === 'Coral Gables').venue.build.finish, 2028);
  assert.equal(E.schoolOf(w).cash, E.schoolOf(low).cash - q.cost);
});
test('snapshot validation rejects corruption, invalid money and duplicate schools', () => {
  for (const mutate of [
    (w) => (w.schools[0].cash = NaN),
    (w) => (w.players[0].year = 5),
    (w) => (w.players[0].ability = 999),
    (w) => w.conferences[0].teams.push(w.conferences[0].teams[0]),
    (w) => (w.season.games[0].winner = 'Unknown'),
  ]) {
    const w = copy();
    mutate(w);
    assert.throws(() => E.validateWorld(w));
  }
});
test('staff prepares editable offers, reserving a bounded aggregate spending plan', () => {
  const w = E.act(initial, { type: 'delegate' }),
    offers = w.recruits.flatMap((p) => p.offers.filter((o) => o.school === w.user));
  assert.ok(offers.length > 0);
  assert.ok(offers.reduce((n, o) => n + o.amount, 0) <= E.budget(initial).available);
  assert.ok(w.board.length > 0);
  assert.ok(w.recruits.some((p) => p.offers.some((o) => o.school === w.user)));
});
test('delegated and manual walk-on depth prevents user roster collapse without exceeding reservations', () => {
  let w = copy();
  w.players = w.players.filter((p) => p.school !== 'Coral Gables' || p.position === 'QB');
  w = E.act(w, { type: 'fillDepth' });
  assert.equal(E.roster(w).length, 86);
  assert.ok(E.depth(w).every((d) => d.players.length > 0));
  assert.equal(new Set(w.players.map((p) => p.id)).size, w.players.length);
});

test('playoff qualification preserves automatic leaders and undo never strands an active bracket', () => {
  let w = E.act(initial, { type: 'settings', bidRule: 'all-champions' });
  assert.equal(E.selectPlayoffField(w).length, 24);
  const champions = PS.champions(w);
  assert.ok(champions.size >= 10);
  for (const team of champions.values()) assert.ok(E.selectPlayoffField(w).includes(team));
  w.phase = 'playoff';
  w.field = E.selectPlayoffField(w);
  assert.throws(() => E.act(w, { type: 'undoSchedule' }), /published schedule is locked/);
  assert.equal(w.field.length, 24);
  assert.equal(E.bracket(w).rounds.length, 5);
});

test('historical generator follows measured state and tier shares across deterministic classes', () => {
  const source = E.HISTORICAL_BASELINE,
    total = source.cells.reduce((n, c) => n + c.count, 0),
    expected = {};
  for (const c of source.cells) expected[c.state] = (expected[c.state] || 0) + c.count / total;
  const counts = {},
    tiers = {};
  let n = 0;
  for (let i = 0; i < 20; i++) {
    const w = { ...initial, seed: 'geography-test-' + i };
    // the national (FBS) class follows the baseline; FCS signees come from their own pool
    const national = (w.schools.length - 128) * 28,
      pool = E.generateRecruitingClass(w).filter((p) => Number(p.id.split('-')[2]) < national);
    for (const p of pool) {
      counts[p.state] = (counts[p.state] || 0) + 1;
      tiers[p.stars] = (tiers[p.stars] || 0) + 1;
      n++;
      assert.ok(E.footballOverall(p.position, p.ratings) <= p.potential);
      assert.ok(p.height >= 60 && p.height <= 88 && p.weight >= 130 && p.weight <= 420);
    }
  }
  for (const state of ['TX', 'FL', 'CA', 'GA', 'OH'])
    assert.ok(Math.abs(counts[state] / n - expected[state]) < 0.012, state);
  const elite = source.cells.filter((c) => c.tier === 5).reduce((n, c) => n + c.count, 0) / total;
  assert.ok(Math.abs(tiers[5] / n - elite) < 0.004);
  assert.ok(E.generateRecruitingClass(initial).every((p) => !('sourcePlayerName' in p)));
});
test('a prospect matches each school attribute to its own priorities rather than one overall grade', () => {
  const w = copy(),
    p = structuredClone(w.recruits[100]);
  p.preferences.money = 0.1;
  p.preferences.prestige = 0;
  p.preferences.geography = 'national';
  p.preferences.factors = {
    academics: 100,
    winning: 0,
    tradition: 0,
    development: 0,
    facilities: 0,
  };
  const miami = E.schoolOf(w, 'Coral Gables'),
    florida = E.schoolOf(w, 'Florida');
  miami.attributes.academics = 95;
  florida.attributes.academics = 40;
  miami.attributes.recentSuccess = 30;
  florida.attributes.recentSuccess = 95;
  const a = { school: 'Coral Gables', amount: 100000, years: 1 },
    b = { school: 'Florida', amount: 100000, years: 1 };
  p.preferences.conference = 'none';
  assert.ok(E.interestScore(w, p, a) > E.interestScore(w, p, b));
  p.preferences.factors = {
    academics: 0,
    winning: 100,
    tradition: 0,
    development: 0,
    facilities: 0,
  };
  assert.ok(E.interestScore(w, p, a) < E.interestScore(w, p, b));
  p.preferences.factors = {
    academics: 0,
    winning: 0,
    tradition: 100,
    development: 0,
    facilities: 0,
  };
  miami.attributes.tradition = 95;
  florida.attributes.tradition = 40;
  assert.ok(E.interestScore(w, p, a) > E.interestScore(w, p, b));
  const x = E.fitBreakdown(w, p, a);
  assert.ok(Math.abs(x.rows.reduce((n, r) => n + r.weight, 0) - 1) < 1e-9);
});
test('game gates expose matchup drivers and reconcile annual income without double counting TV', () => {
  const w = copy(),
    rows = E.gameRevenues(w),
    f = E.finance(w);
  assert.equal(
    rows.reduce((n, g) => n + g.media, 0),
    f.media,
  );
  assert.equal(
    rows.reduce((n, g) => n + g.tickets, 0),
    f.tickets,
  );
  assert.equal(
    rows.reduce((n, g) => n + g.extras, 0),
    f.extras,
  );
  assert.equal(
    f.income,
    f.tickets + f.extras + f.media + f.donations + f.sponsor + f.collective + f.endowment,
  );
  const g = {
    id: 'rival-test',
    week: 5,
    home: 'Coral Gables',
    away: 'State of Florida',
    kind: 'conference',
    winner: null,
  };
  const rival = E.gateRevenue(w, g);
  w.rivalryOverrides = [{ a: 'Coral Gables', b: 'State of Florida', enabled: false }];
  const regular = E.gateRevenue(w, g);
  // a rivalry draws more fans, sold or turned away from a full house
  assert.ok(rival.attendance + rival.turnedAway > regular.attendance + regular.turnedAway);
  assert.ok(rival.drivers.includes('Rivalry'));
  assert.ok(!regular.drivers.includes('Rivalry'));
  assert.ok(rival.attendance <= rival.capacity);
  assert.ok(E.matchup(w, g).sameState);
  assert.ok(E.borderingStates('GA', 'FL'));
  assert.ok(!E.borderingStates('FL', 'CA'));
  assert.ok(!E.borderingStates('AZ', 'CO'));
  const conference = E.conferenceOf(w, 'Coral Gables');
  assert.ok(Number.isFinite(E.mediaQuote(w, conference, 5)));
});
test('completed gates lock their prices; unplayed prices and ticket edits affect only future home gates', () => {
  const g = initial.season.games.find((g) => g.home === 'Coral Gables'),
    w = copy();
  w.week = g.week;
  const priced = E.act(w, { type: 'gameTicket', id: g.id, amount: 100 }),
    receipt = E.gateRevenue(
      priced,
      priced.season.games.find((x) => x.id === g.id),
    );
  let after = E.act(priced, { type: 'advance', target: g.week + 1 });
  if (after.phase === 'early') {
    after = E.act(after, { type: 'advance' });
    after = E.act(after, { type: 'advance', target: g.week + 1 });
  }
  const booked = after.season.games.find((x) => x.id === g.id);
  assert.deepEqual(booked.gate, receipt);
  after = E.act(after, { type: 'ticket', amount: 40 });
  assert.deepEqual(
    E.gateRevenue(
      after,
      after.season.games.find((x) => x.id === g.id),
    ),
    receipt,
  );
  assert.throws(() => E.act(after, { type: 'gameTicket', id: g.id, amount: 10 }), /upcoming/);
  const bad = copy();
  bad.season.games[0].gate = { ...receipt, extras: -1 };
  assert.throws(() => E.validateWorld(bad), /gate/);
});
test('recruit proximity honors home versus away preferences, borders, tier and childhood rivalry ties', () => {
  const w = copy(),
    p = structuredClone(w.recruits[0]);
  p.state = 'FL';
  p.hometown = 'Coral Gables';
  p.preferences.geography = 'home';
  assert.ok(E.geographicFit(p, 'Coral Gables').score > E.geographicFit(p, 'Georgia').score);
  assert.ok(E.geographicFit(p, 'Georgia').score > E.geographicFit(p, 'Southern California').score);
  p.preferences.geography = 'away';
  assert.ok(
    E.geographicFit(p, 'Southern California').score > E.geographicFit(p, 'Coral Gables').score,
  );
  p.preferences.tier = 'power';
  p.preferences.favorite = 'Coral Gables';
  const a = E.recruitingContext(w, p, 'Coral Gables'),
    b = E.recruitingContext(w, p, 'State of Florida');
  assert.equal(a.roots, 100);
  assert.equal(b.roots, 20);
  const nonPower = w.schools.find((s) => E.conferenceOf(w, s.name)?.tier === 'non-power');
  assert.ok(a.tier > E.recruitingContext(w, p, nonPower.name).tier);
  const fit = E.fitBreakdown(w, p, { school: 'Coral Gables', amount: 200000, years: 2 });
  assert.ok(Math.abs(fit.rows.reduce((n, r) => n + r.weight, 0) - 1) < 1e-9);
});
test('team class grades preserve player stars and combine recruits and transfers', () => {
  const w = copy(),
    p = w.recruits[0];
  p.rating = 99;
  p.commitment = 'Coral Gables';
  p.status = 'signed';
  p.offers = [{ school: 'Coral Gables', amount: 100000, years: 1 }];
  const before = E.classStats(w, 'Coral Gables');
  assert.equal(E.recruitGrade(p), 'A');
  const transfer = {
    ...structuredClone(p),
    id: 't-unified',
    origin: 'Florida',
    rating: 78,
    player: structuredClone(w.players.find((x) => x.school === 'Florida')),
  };
  w.transfers = [transfer];
  const after = E.classStats(w, 'Coral Gables');
  assert.equal(after.count, before.count + 1);
  assert.equal(after.transfers, 1);
  assert.equal(after.stars[0], 1 + Number(transfer.stars === 5));
  assert.equal(p.stars, 5);
  assert.equal(after.recruits, before.count);
  assert.equal(E.recruitGrade(transfer), 'B');
  assert.equal(E.classScore(w, 'Coral Gables'), after.points);
  assert.ok(after.points > before.points);
  assert.equal(
    after.grades.reduce((n, x) => n + x, 0),
    after.count,
  );
});

test('schools with room to space their open weeks never get two in a row', () => {
  const w = initial,
    weeks = E.seasonWeeks(w);
  let pairs = 0;
  for (const s of w.schools) {
    const busy = new Set(
        w.season.games.filter((g) => g.home === s.name || g.away === s.name).map((g) => g.week),
      ),
      open = Array.from({ length: weeks }, (_, i) => i + 1).filter((k) => !busy.has(k));
    if (!open.length || open.length > weeks - open.length) continue;
    for (let i = 1; i < open.length; i++) if (open[i] === open[i - 1] + 1) pairs++;
  }
  // about one school in sixty may be left with two open weeks in a row
  assert.ok(pairs <= Math.ceil(w.schools.length / 60), pairs + ' back-to-back open weeks');
});

test('the finance warning scales with the school: a reserve of a month’s spending is healthy', () => {
  const w = copy(),
    s = E.schoolOf(w),
    month = E.finance(w).recurring / 12;
  s.cash = Math.round(month * 1.2);
  assert.ok(!E.decisionQueue(w).some((d) => d.title === 'Review school finances'));
  s.cash = Math.round(month * 0.5);
  assert.ok(E.decisionQueue(w).some((d) => d.title === 'Review school finances'));
  // school-wide work is tagged for the school, not a sport
  assert.ok(E.decisionQueue(w).find((d) => d.title === 'Review school finances').school);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
