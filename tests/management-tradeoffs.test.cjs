const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  AG = require('../' + dir + '/agenda.js'),
  DIV = require('../' + dir + '/divisions.js'),
  M = require('../' + dir + '/management.js'),
  ST = require('../' + dir + '/staff.js'),
  MO = require('../' + dir + '/moments.js');
const base = E.act(newWorld({ name: 'Tradeoffs', user: 'Coral Gables', seed: 'tradeoffs-1' }), {
  type: 'advance',
  target: 1,
});
const clone = (x) => structuredClone(x);

test('facilities wear faster every season since the last renovation', () => {
  const w = clone(base),
    s = E.schoolOf(w);
  s.program.facilityAge = 0;
  const fresh = M.facilityWear(w, w.user);
  s.program.facilityAge = 8;
  const old = M.facilityWear(w, w.user);
  assert.ok(fresh < 0.5 && old > 1.5, fresh + ' → ' + old);
  s.program.facilityAge = 40;
  assert.equal(M.facilityWear(w, w.user), 2);
  s.project = { kind: 'training', cost: 1, finish: w.year, gain: 4 };
  M.completeProject(w, s);
  assert.equal(s.program.facilityAge, 0);
});

test('booster and fan asks pay pledges and move fan support when the season settles', () => {
  const w = clone(base),
    s = E.schoolOf(w);
  s.project = null;
  s.program.facilityAge = 5;
  AG.openAgenda(w, w.user, w.year);
  let g = s.agenda;
  assert.equal(g.asks.filter((a) => a.from === 'boosters').length, 1);
  assert.equal(g.asks.filter((a) => a.from === 'fans').length, 2);
  // force a training ask and meet it with a renovation
  g.asks[0] = { kind: 'training', from: 'boosters', title: 'Renovate', pledge: 4000000 };
  g.asks.splice(1, 2, {
    kind: 'tickets',
    from: 'fans',
    title: 'Hold tickets',
    pledge: 0,
    target: s.ticket,
  });
  assert.equal(AG.met(w, w.user, g.asks[0]), false);
  w.year = w.year;
  s.project = { kind: 'training', cost: 1, finish: w.year + 2, gain: 4 };
  assert.equal(AG.met(w, w.user, g.asks[0]), true);
  const paid = [],
    fbs = w.schools.filter((x) => x.audience && !DIV.isFcsNow(w, x.name)),
    before = new Map(fbs.map((x) => [x.name, x.audience.fanSupport]));
  AG.settleAgendas(w, (name, label, amount) => name === w.user && paid.push(amount));
  assert.deepEqual(paid, [4000000]);
  // Asks are judged against the peers: meeting both lifts the user above the field, and FBS as a
  // whole holds level.
  const delta = (x) => x.audience.fanSupport - before.get(x.name),
    others = fbs.filter((x) => x.name !== w.user),
    mean = (xs) => xs.reduce((a, x) => a + delta(x), 0) / xs.length;
  assert.ok(delta(s) > mean(others) + 1, delta(s) + ' vs ' + mean(others));
  assert.ok(Math.abs(mean(fbs)) < 0.15, 'division level ' + mean(fbs));
  g = s.agenda;
  assert.equal(g.year, w.year + 1);
  assert.deepEqual(
    { met: g.history.at(-1).met, missed: g.history.at(-1).missed },
    { met: 2, missed: 0 },
  );
  // a missed ask only forgoes its reward
  g.asks = [{ kind: 'tickets', from: 'fans', title: 'Hold tickets', pledge: 0, target: 1 }];
  g.year = w.year;
  const mid = s.audience.fanSupport;
  AG.settleAgendas(w, () => {});
  assert.ok(Math.abs(s.audience.fanSupport - mid) < 1e-9);
  E.validateWorld(w);
});

test('every school carries asks and a full season settles them with pledges and moments', () => {
  const w = clone(base);
  assert.ok(w.schools.every((s) => s.agenda && s.agenda.asks.length === 3));
  const report = E.agendaReport(w);
  assert.equal(report.length, 3);
  const queue = E.decisionQueue(w).map((q) => q.title);
  assert.ok(Array.isArray(queue));
  const before = clone(w),
    after = clone(w);
  const s = E.schoolOf(after);
  s.agenda.history.push({ year: after.year, met: 2, missed: 1, pledges: 3000000 });
  const m = MO.programMoments(before, after);
  assert.ok(
    m.some((x) => x.title === 'Boosters deliver $3.0M' || /Boosters deliver/.test(x.title)),
  );
});

test('top-25 coordinators draw interest, extensions keep them, and departures grow the coaching tree', () => {
  // a mid-major job, so bigger programs exist to hire him away
  const w = E.act(newWorld({ name: 'Tradeoffs', user: 'Toledo', seed: 'tradeoffs-2' }), {
      type: 'advance',
      target: 1,
    }),
    s = E.schoolOf(w),
    played = clone(w.season.games).map((g) => ({
      ...g,
      winner: g.home,
      homeScore: [g.home, g.away].includes(w.user) ? 60 : 20,
      awayScore: [g.home, g.away].includes(w.user) ? 0 : 17,
    }));
  for (const g of played)
    if (g.away === w.user) {
      g.winner = w.user;
      g.awayScore = 60;
      g.homeScore = 0;
    }
  w.history.unshift({
    year: w.year,
    champion: w.user,
    record: '12–0',
    classRank: 1,
    games: played,
    records: w.schools.map((x) => ({
      team: x.name,
      power: E.power(w, x.name),
      wins: 6,
      losses: 6,
    })),
  });
  const oc = ST.staffOf(w).OC;
  oc.rating = Math.max(oc.rating, 75);
  assert.equal(ST.coordinatorInterest(w, w.user, 'OC'), true);
  oc.retained = w.year;
  assert.equal(ST.coordinatorInterest(w, w.user, 'OC'), false);
  delete oc.retained;
  // the carousel at the start of next season: some seeds lose him, none lose an extended one
  let lost = 0;
  for (let i = 0; i < 12; i++) {
    for (const retained of [false, true]) {
      const x = clone(w);
      x.seed = 'poach-' + i;
      x.year++;
      const coach = ST.staffOf(x).OC;
      // keep him in the coordinator market rather than a head coaching job
      coach.rating = 75;
      if (retained) coach.retained = x.year - 1;
      ST.carousel(x, new Map());
      const now = ST.staffOf(x).OC;
      if (now?.id !== coach.id && E.schoolOf(x).coachingTree?.length) {
        assert.equal(retained, false);
        assert.ok(now, 'a position coach is promoted');
        lost++;
      }
    }
  }
  assert.ok(lost >= 2, 'poached ' + lost + ' of 12');
  assert.ok(s.coachingTree === undefined);
});

test('autopilot runs the school like a CPU school: renovations, sponsor, staff and pay', () => {
  for (const delegate of [true, false]) {
    const w = clone(base),
      s = E.schoolOf(w);
    w.settings.delegate = delegate;
    w.phase = 'review';
    s.cash = 400000000;
    s.project = null;
    s.sponsor = undefined;
    s.attributes.facilities = 70;
    s.program.facilityAge = 6;
    s.support = { recruiting: 0, performance: 0 };
    // below the staff's floor, so a staff that sets revenue sharing has to raise it
    s.nil = 500000;
    E.advance(w);
    assert.equal(w.phase, 'regular');
    const after = E.schoolOf(w);
    if (delegate) {
      assert.ok(after.project, 'the staff starts a facilities project');
      assert.ok(after.sponsor && after.sponsor.end > w.year, 'the staff signs a sponsor');
      assert.ok(after.support.performance > 0 || after.program.style === 'value');
      assert.ok(after.nil >= 1000000, 'the staff sets revenue sharing');
    } else {
      assert.equal(after.project, null);
      assert.equal(after.sponsor, undefined);
      assert.equal(after.nil, 500000);
    }
  }
});

test('autopilot keeps a winning head coach whose contract runs out, like a CPU school', () => {
  for (const delegate of [true, false]) {
    const w = clone(base);
    w.settings.delegate = delegate;
    const hc = ST.staffOf(w).HC;
    Object.assign(hc, { age: 50, recent: [100, 100] });
    E.schoolOf(w).coach.end = w.year;
    ST.carousel(w, new Map());
    const now = ST.staffOf(w).HC;
    if (delegate) {
      assert.equal(now.id, hc.id, 'the staff renews him');
      assert.ok(now.end > w.year);
    } else assert.notEqual(now.id, hc.id, 'a person-run school decides for itself');
  }
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
