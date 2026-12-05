const { test } = require('node:test'),
  assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const competition = require('../' + out + '/competition.js').default;
const initial = newWorld({
    name: 'Planning test',
    user: 'Coral Gables',
    seed: 'planning-regression',
  }),
  copy = () => structuredClone(initial);
test('recruiting summary matches actual bidder ordering and individual school attributes', () => {
  const w = copy(),
    p = w.recruits[0];
  p.preferences.money = 0.1;
  p.preferences.factors = {
    academics: 9,
    winning: 0.1,
    tradition: 0.1,
    development: 0.1,
    facilities: 0.1,
  };
  p.offers = [
    { school: 'Coral Gables', amount: 100000, years: 2 },
    { school: 'Palo Alto', amount: 100000, years: 2 },
  ];
  const before = JSON.stringify(w),
    summary = E.recruitingSummary(w, p);
  assert.equal(summary.leaders[0], E.rankedOffers(w, p)[0].o.school);
  assert.equal(summary.preferences[0].key, 'academics');
  assert.equal(summary.preferences[0].grade, E.grade(E.schoolOf(w).attributes.academics));
  assert.equal(summary.offer.amount, 100000);
  assert.equal(JSON.stringify(w), before);
  const noOffer = E.recruitingSummary(w, { ...p, offers: [] });
  assert.equal(noOffer.interest, 'You haven’t bid');
});
test('every recruiting panel agrees on who leads, with rival bids estimated or exact', () => {
  const w = copy(),
    rivals = w.schools
      .filter((x) => x.name !== w.user)
      .slice(0, 3)
      .map((x) => x.name);
  let checked = 0;
  for (const [i, p] of w.recruits.slice(0, 60).entries()) {
    p.offers = [
      { school: w.user, amount: 50000 + (i % 7) * 40000, years: 2 },
      ...rivals.map((school, j) => ({
        school,
        amount: 60000 + ((i + j * 3) % 9) * 35000,
        years: 2,
      })),
    ];
    if (i % 3 === 0)
      p.visits = [{ school: w.user, year: w.year, week: 1, kind: 'official', done: true }];
    const summary = E.recruitingSummary(w, p),
      s = E.recruitStanding(w, p),
      first = E.rankedOffers(w, p)[0].o.school,
      leads = /lead/i.test(summary.interest) && !/Trailing|contention/.test(summary.interest);
    assert.equal(summary.leaders[0], first, p.name + ': summary and bid list rank alike');
    assert.equal(leads, first === w.user, p.name + ': lead label matches the bid list');
    assert.equal(
      s.needed === s.current,
      leads,
      `${p.name}: "${summary.interest}" vs "${E.standingText(s)}"`,
    );
    if (!leads) assert.equal(s.leader, first, p.name + ': standing names the same leader');
    checked++;
  }
  assert.equal(checked, 60);
});
test('roster projection separates graduation, NFL risk and contract expiry and counts arrivals once', () => {
  const w = copy(),
    own = w.players.filter((p) => p.school === w.user),
    graduating = own.find((p) => p.year === 3),
    risk = own.find((p) => p.year === 2),
    expiring = own.find((p) => p.year === 1);
  graduating.played = 3;
  const ratings = require('../' + out + '/ratings.js');
  ratings.setRatings(
    risk,
    risk.ratings.map(() => 99),
  );
  risk.potential = 99;
  risk.salary = 0;
  expiring.end = w.year + 1;
  const r = w.recruits[0];
  Object.assign(r, {
    position: expiring.position,
    status: 'signed',
    commitment: w.user,
    offers: [{ school: w.user, amount: 50000, years: 2 }],
  });
  const before = JSON.stringify(w),
    plan = E.rosterPlan(w);
  assert.ok(plan.some((d) => d.leaving.some((p) => p.id === graduating.id)));
  assert.ok(plan.some((d) => d.nflRisk.some((p) => p.id === risk.id)));
  assert.ok(plan.some((d) => d.returning.some((p) => p.id === expiring.id)));
  const expected = own.filter((p) => !E.rosterStatus(w, p).leaving).length + 1;
  assert.equal(
    plan.reduce((n, d) => n + d.projected, 0),
    expected,
  );
  assert.equal(JSON.stringify(w), before);
  w.players = [
    ...w.players,
    {
      id: 'new-transfer',
      name: 'Transfer',
      position: 'QB',
      state: 'FL',
      school: w.user,
      year: 1,
      played: 1,
      redshirt: false,
      redshirted: false,
      ability: 70,
      potential: 80,
      salary: 10000,
      end: 2029,
      growth: 0,
    },
  ];
  w.transfers = [
    { ...r, id: 't-new-transfer', player: w.players.at(-1), origin: 'Florida', position: 'QB' },
  ];
  assert.equal(
    E.rosterPlan(w)
      .flatMap((d) => d.incoming)
      .filter((p) => p.id === 't-new-transfer').length,
    0,
  );
});
test('processed departures and enrolled recruits do not get subtracted or double-counted again', () => {
  const w = copy();
  w.phase = 'transfers';
  const p = w.players.find((p) => p.school === w.user && p.year === 3);
  p.played = 3;
  assert.equal(E.rosterStatus(w, p).leaving, false);
  w.phase = 'review';
  const r = w.recruits[0];
  r.commitment = w.user;
  r.status = 'signed';
  r.offers = [{ school: w.user, amount: 50000, years: 1 }];
  assert.equal(
    E.rosterPlan(w).reduce((n, d) => n + d.incoming.length, 0),
    0,
  );
});
test('development report records staff/facility/curve inputs and survives migration', () => {
  const w = copy();
  w.phase = 'development';
  const before = JSON.stringify(w),
    rng = E.seeded(w.seed + ':growth:' + w.year),
    PL = require('../' + out + '/planning.js'),
    pulls = PL.developmentPulls(w),
    expected = w.players.map((p) =>
      Math.max(
        0,
        Math.min(
          p.potential - p.ability,
          Math.round(
            (require('../' + out + '/program.js').developmentInputs(w, p).base + rng() * 3) *
              (p.year <= 3 ? 1 : 0.5) *
              PL.pullFor(w, pulls, p),
          ),
        ),
      ),
    ),
    next = E.act(w, { type: 'advance' });
  assert.equal(JSON.stringify(w), before);
  const ratings = require('../' + out + '/ratings.js');
  // Speed has its own training limit. Even perfect technique cannot push every player to 99.
  const attainable = (p) =>
    ratings.overall(
      p.position,
      p.ratings.map((v, i) => (i === ratings.R.SPD ? v : 99)),
    );
  next.players.forEach((p, i) =>
    assert.equal(p.ability, Math.min(attainable(p), w.players[i].ability + expected[i]), p.id),
  );
  assert.equal(next.developmentReport.rows.length, 105);
  for (const r of next.developmentReport.rows) {
    assert.equal(
      r.after - r.before,
      Math.max(
        0,
        Math.min(
          r.potential - r.before,
          attainable(next.players.find((p) => p.id === r.id)) - r.before,
          Math.round((r.base + r.variation) * r.ageFactor * r.pull),
        ),
      ),
    );
  }
  assert.deepEqual(E.loadWorld(next).developmentReport, next.developmentReport);
  const broken = structuredClone(next);
  broken.developmentReport.rows[0].after = 101;
  assert.throws(() => E.validateWorld(broken));
});
test('development outlook brackets actual gains and respects a reached ceiling', () => {
  const w = copy();
  w.phase = 'development';
  const next = E.act(w, { type: 'advance' });
  for (const p of E.roster(w)) {
    const outlook = E.developmentOutlook(w, p),
      after = next.players.find((x) => x.id === p.id);
    assert.ok(after.growth >= outlook.min && after.growth <= outlook.max);
  }
  const p = E.roster(w)[0];
  p.ability = p.potential;
  assert.deepEqual([E.developmentOutlook(w, p).min, E.developmentOutlook(w, p).max], [0, 0]);
});
test('only an offseason AD can arrange their own future nonconference series', () => {
  const w = copy();
  const other = w.conferences.filter((c) => c.teams.length && !c.teams.includes(w.user));
  const opponent = other[0].teams[0];
  const lock = { home: opponent, away: w.user, venue: 'fixed', week: 3, year: w.year + 1 };
  const action = { type: 'footballScheduleSeries', locks: [lock] };
  for (const phase of ['regular', 'early', 'championship', 'playoff']) {
    w.phase = phase;
    assert.throws(() => E.act(w, action), /offseason/);
  }
  w.phase = 'review';
  assert.equal(E.footballSchedulingOpen({ ...w, sports: ['mbb'] }), false);
  assert.equal(E.footballSchedulingOpen({ ...w, commissioner: {} }), false);
  assert.equal(E.footballSchedulingOpen(w, opponent), false);
  const thirdParty = { home: other[0].teams[1], away: other[1].teams[0], week: 0 };
  assert.throws(() => E.act(w, action), /invitation/);
  assert.throws(() => E.act(w, { ...action, locks: [thirdParty] }), /selected school/);
  const recurring = { home: w.user, away: other[1].teams[0], week: 5, venue: 'neutral' };
  // Older saves already hold one-off and annual locks. They still publish normally and the AD
  // can cancel their own existing games. New bookings require the other school's agreement.
  w.settings.rules.locks = [thirdParty, lock, recurring];
  const removed = E.act(w, { ...action, locks: [recurring] });
  assert.deepEqual(removed.settings.rules.locks, [thirdParty, recurring]);
  assert.deepEqual(removed.season, w.season);
  const planned = w;
  const next = E.act(planned, { type: 'advance' });
  assert.deepEqual(next.settings.rules.locks, [thirdParty, recurring]);
  const secondYear = E.scheduleConfig({ ...next, year: next.year + 1 });
  assert.deepEqual(secondYear.locks, [thirdParty, recurring]);
  const schedule = competition.generate(next.conferences, secondYear);
  const locked = schedule.games.filter((g) => g.locked && [g.home, g.away].includes(w.user));
  assert.equal(locked.length, 1);
  assert.ok(locked[0].neutral && [locked[0].home, locked[0].away].includes(recurring.away));
  assert.ok(
    next.season.games.some(
      (g) =>
        g.week === 5 &&
        g.neutral &&
        [g.home, g.away].includes(recurring.away) &&
        [g.home, g.away].includes(w.user),
    ),
  );
  assert.equal(next.year, planned.year + 1);
  assert.ok(
    next.season.games.some((g) => g.week === 3 && g.home === opponent && g.away === w.user),
  );
});
test('setup applies playoff, delegation, divisions and financial policies before first generation', () => {
  const alignment = E.alignments(),
    c = alignment.find((c) => c.teams.includes('Coral Gables'));
  c.groups = [
    { id: 'east', name: 'East', teams: c.teams.filter((_, i) => i % 2 === 0) },
    { id: 'west', name: 'West', teams: c.teams.filter((_, i) => i % 2 === 1) },
  ];
  const w = newWorld({
    name: 'Configured start',
    user: 'Coral Gables',
    seed: 'configured-start',
    alignment,
    scheduleRules: { conferenceGames: 9, baseYear: 2026, locks: [], conferenceRules: {} },
    bidRule: 'power-plus-one',
    delegate: true,
    conferencePolicies: {
      [c.id]: {
        weights: { equal: 60, audience: 25, performance: 15 },
        expansion: 'fixed',
        expansionFactor: 0.5,
      },
    },
  });
  assert.equal(w.settings.bidRule, 'power-plus-one');
  assert.equal(w.settings.delegate, true);
  assert.equal(w.season.config.conferenceGames, 9);
  assert.deepEqual(E.conferenceOf(w, w.user).tv.weights, {
    equal: 60,
    audience: 25,
    performance: 15,
  });
  assert.equal(E.conferenceOf(w, w.user).groups.length, 2);
  assert.equal(E.validateWorld(w), true);
  alignment[0].groups = [
    { id: 'a', name: 'Empty', teams: [] },
    { id: 'b', name: 'Other', teams: alignment[0].teams },
  ];
  assert.throws(() => newWorld({ name: 'Invalid', user: 'Coral Gables', alignment }));
});
test('simulation steps skip the whole-save check; player choices and saves still run it', () => {
  const w = copy();
  // a flaw only the whole-save check sees: no simulation step reads or changes the name
  w.name = 'x'.repeat(81);
  const next = E.act(w, { type: 'advance' });
  assert.equal(next.name, w.name);
  assert.throws(() => E.act(next, { type: 'settings', delegate: true }));
  assert.throws(() => E.validateWorld(next));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
