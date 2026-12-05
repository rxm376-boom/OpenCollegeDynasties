const { test } = require('node:test');
const assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js');
const L = require('../' + dir + '/league.js');

const humans = ['Coral Gables', 'Texas', 'State of Ohio'];
const base = L.startLeague(
  newWorld({ name: 'League test', user: 'Coral Gables', seed: 'league-regression' }),
  'lg-test',
  humans,
);
const target = (w, school) =>
  w.recruits
    .filter((p) => p.status === 'open' && !p.offers.some((o) => o.school === school))
    .sort((a, b) => b.rating - a.rating)
    .find((p) => {
      try {
        L.applyMemberAction(w, school, { type: 'offer', id: p.id, amount: 60000, years: 1 });
        return true;
      } catch {
        return false;
      }
    });

test('two league schools exchange scheduling offers in the same turn from their own seats', () => {
  const invitations = require('../' + dir + '/scheduling-invitations.js');
  const school = 'Coral Gables',
    opponent = 'Texas';
  const w = { ...base, phase: 'review' };
  const propose = {
    type: 'scheduleInvite',
    school,
    sport: 'football',
    opponent,
    sites: ['home'],
    guarantees: [500000],
  };
  const first = [{ school, action: propose }];
  const before = L.previewMemberQueue(w, opponent, first, humans);
  assert.equal(before.failed, 0);
  const offer = (world) =>
    world.scheduleInvites.find((i) => i.from === school && i.to === opponent);
  const item = offer(before.world);
  assert.equal(item.status, 'pending');
  const canonical = L.applyMemberAction(w, school, propose);
  assert.equal(offer(canonical).id, item.id);
  const advanced = structuredClone(canonical);
  invitations.resolveScheduleMail(advanced);
  assert.equal(offer(advanced).status, 'pending', 'the CPU cannot answer a human school');
  const reply = {
    type: 'scheduleInviteReply',
    sport: 'football',
    id: item.id,
    school: opponent,
    decision: 'accept',
  };
  assert.throws(() => L.applyMemberAction(canonical, school, reply), /own school/);
  assert.throws(
    () => L.applyMemberAction(canonical, opponent, { ...reply, decision: 'withdraw' }),
    /another school/,
  );
  assert.throws(() => L.applyMemberAction(w, opponent, propose), /own school/);
  assert.throws(
    () => L.applyMemberAction({ ...w, phase: 'regular' }, school, propose),
    /scheduling window/,
  );
  const both = [...first, { school: opponent, action: reply }];
  const signed = L.applyMemberAction(canonical, opponent, reply);
  for (const seat of [school, opponent]) {
    const preview = L.previewMemberQueue(w, seat, both, humans);
    assert.equal(preview.failed, 0);
    assert.equal(preview.world.user, seat);
    assert.deepEqual(preview.world.scheduleInvites, signed.scheduleInvites);
    assert.equal(offer(preview.world).status, 'accepted');
  }
  assert.equal(w.scheduleInvites, undefined);
  const cpu = invitations.schedulingInvitations(w, 'football', school).find((i) => i.to === school);
  assert.ok(cpu);
  assert.equal(
    L.applyMemberAction(w, school, {
      ...reply,
      school,
      id: cpu.id,
      decision: 'decline',
    }).scheduleInvites.find((i) => i.id === cpu.id).status,
    'declined',
  );
  const racing = L.previewMemberQueue(
    w,
    school,
    [
      ...first,
      { school: opponent, action: { ...propose, school: opponent, opponent: school } },
      { school: opponent, action: reply },
      { school: opponent, action: reply },
    ],
    humans,
  );
  assert.equal(racing.failed, 2);
  assert.deepEqual(racing.world.scheduleInvites, signed.scheduleInvites);

  const { validateSnapshot } = require('../' + dir + '/schema.mjs');
  validateSnapshot(signed);
  const current = w.season.games[0],
    marker = 'checked-fixture';
  const leg = {
    year: w.year,
    home: current.home,
    away: current.away,
    neutral: !!current.neutral,
    guarantee: 0,
  };
  const currentContract = {
    id: marker,
    from: leg.home,
    to: leg.away,
    sport: 'football',
    status: 'accepted',
    legs: [leg],
  };
  const marked = {
    ...w,
    scheduleInvites: [currentContract],
    season: {
      ...w.season,
      games: w.season.games.map((g, i) => (i === 0 ? { ...g, scheduleInviteId: marker } : g)),
    },
  };
  validateSnapshot(marked);
  for (const option of [
    [],
    [{ ...currentContract, status: 'pending' }],
    [{ ...currentContract, sport: 'mbb' }],
    [{ ...currentContract, legs: [{ ...leg, year: leg.year + 1 }] }],
    [{ ...currentContract, legs: [{ ...leg, neutral: !leg.neutral }] }],
    [{ ...currentContract, legs: [{ ...leg, home: leg.away, away: leg.home }] }],
    [{ ...currentContract, legs: [{ ...leg, voidReason: 'Venue unavailable' }] }],
  ])
    assert.throws(
      () => validateSnapshot({ ...marked, scheduleInvites: option }),
      /scheduled game agreement/,
    );
  assert.throws(
    () =>
      validateSnapshot({
        ...marked,
        season: {
          ...marked.season,
          games: marked.season.games.map((g, i) =>
            i === 1 ? { ...g, scheduleInviteId: marker } : g,
          ),
        },
      }),
    /scheduled game agreement/,
  );
  const contract = offer(signed);
  for (const patch of [
    { status: 'maybe' },
    { legs: [] },
    { to: school },
    { id: '' },
    { legs: [{ ...contract.legs[0], guarantee: 5_000_001 }] },
    { legs: [{ ...contract.legs[0], home: 'Alabama' }] },
    { legs: [{ ...contract.legs[0], paid: 'true' }] },
  ])
    assert.throws(
      () => validateSnapshot({ ...signed, scheduleInvites: [{ ...contract, ...patch }] }),
      /scheduling invitation/,
    );
  assert.throws(
    () => validateSnapshot({ ...signed, scheduleInvites: [contract, contract] }),
    /scheduling invitation/,
  );
});

test('an online commissioner can sign for a member school only in their own conference', () => {
  const host = base.conferences.find((c) => c.teams.includes('Coral Gables'));
  const away = base.conferences.find((c) => c.teams.includes('Texas'));
  const seats = ['conf:' + host.id, 'conf:' + away.id];
  const world = L.startLeague(
    newWorld({
      name: 'Commissioner schedule',
      commissioner: host.id,
      user: 'Coral Gables',
      seed: 'commissioner-schedule',
    }),
    'cnf',
    seats,
  );
  world.phase = 'review';
  const propose = {
    type: 'scheduleInvite',
    sport: 'football',
    school: 'Coral Gables',
    opponent: 'Texas',
    sites: ['home', 'away'],
    guarantees: [0, 0],
  };
  assert.throws(() => L.applyMemberAction(world, seats[1], propose), /school you run/);
  const offer = (world) =>
    world.scheduleInvites.find((i) => i.from === propose.school && i.to === propose.opponent);
  const drafted = L.applyMemberAction(world, seats[0], propose);
  const reply = {
    type: 'scheduleInviteReply',
    sport: 'football',
    school: 'Texas',
    id: offer(drafted).id,
    decision: 'accept',
  };
  assert.throws(() => L.applyMemberAction(drafted, seats[0], reply), /school you run/);
  assert.equal(offer(L.applyMemberAction(drafted, seats[1], reply)).status, 'accepted');
  const view = L.previewMemberQueue(
    world,
    seats[1],
    [{ school: seats[0], action: propose }],
    seats,
  );
  assert.equal(view.failed, 0);
  assert.equal(offer(view.world).to, 'Texas');
  assert.equal(view.world.commissioner.conference, away.id);
});

test('starting a league makes every member school human', () => {
  assert.deepEqual(base.league.humans, humans);
  assert.equal(base.settings.delegate, false);
  for (const p of base.recruits)
    assert.ok(!p.offers.some((o) => ['Texas', 'State of Ohio'].includes(o.school)));
  assert.ok(
    E.isHuman(base, 'Texas') && E.isHuman(base, 'Coral Gables') && !E.isHuman(base, 'Alabama'),
  );
  assert.throws(() => L.startLeague(base, 'lg-x', ['Texas']), /host/);
  assert.throws(
    () => L.startLeague(base, 'lg-x', ['Coral Gables', 'Coral Gables']),
    /different school/,
  );
});

test('a member school starts with every visit slot open, at the start or joining later', () => {
  const world = newWorld({
      name: 'Visits',
      user: 'Coral Gables',
      seed: 'league-regression',
    }),
    booked = (w, school) =>
      [...w.recruits, ...w.transfers].filter((p) => E.visitWith(p, school)).length;
  // The CPU staff booked visits for these schools while the world was generated.
  assert.ok(booked(world, 'Texas') > 0 && booked(world, 'Alabama') > 0);
  // and never more than the visit slots any school gets
  for (const s of world.schools)
    assert.ok(
      E.visitsUsed(world, 'official', s.name) <= E.visitSlots(world, s.name).official,
      s.name,
    );
  assert.equal(booked(base, 'Texas'), 0);
  assert.equal(E.visitsUsed(base, 'official', 'Texas'), 0);
  assert.ok(booked(base, 'Alabama') > 0, 'CPU schools keep theirs');
  // Alabama joins the running league: its CPU visits and offers go, the original stays as it was.
  const before = booked(base, 'Alabama'),
    { world: next } = L.leagueStep(base, [], [...humans, 'Alabama']);
  assert.equal(booked(next, 'Alabama'), 0);
  assert.ok(!next.recruits.some((p) => p.offers.some((o) => o.school === 'Alabama')));
  assert.equal(booked(base, 'Alabama'), before);
  next.user = 'Alabama';
  assert.equal(
    E.visitOption(
      next,
      next.recruits.find((p) => p.status === 'open' && p.rating >= 90),
    ).used,
    0,
  );
});

test('a member sets the depth chart for their own school in preview and in the shared world', () => {
  const S = require('../' + dir + '/schemes.js'),
    view = L.memberView(base, 'Texas'),
    qbs = S.footballDepthChart(view, 'QB'),
    ids = qbs.map((p) => p.id).reverse(),
    action = { type: 'setFootballDepth', position: 'QB', ids };
  assert.ok(ids.length >= 2);
  const preview = L.viewAct(view, action),
    shared = L.applyMemberAction(base, 'Texas', action);
  assert.deepEqual(S.teamScheme(preview).depth.QB, ids);
  assert.deepEqual(S.teamScheme(shared, 'Texas').depth.QB, ids);
  assert.deepEqual(S.teamScheme(shared, base.user).depth, S.teamScheme(base, base.user).depth);
  assert.throws(() => L.applyMemberAction(base, 'Coral Gables', action));
  assert.equal(L.COMMISSIONER_ACTIONS.has(action.type), false);
});

test('online ADs can remove their own legacy football games and must negotiate new ones', () => {
  const school = 'Texas';
  const opponent = base.user;
  const lock = { home: opponent, away: school, week: 3, venue: 'fixed', year: base.year + 1 };
  const offseason = { ...base, phase: 'review' };
  const world = {
    ...offseason,
    settings: { ...base.settings, rules: { ...base.settings.rules, locks: [lock] } },
  };
  const view = L.memberView(world, school);
  const action = { type: 'footballScheduleSeries', school, locks: [], before: [lock] };

  assert.equal(E.footballSchedulingOpen(view), true);
  assert.equal(E.footballSchedulingOpen(view, opponent), false);
  assert.throws(() => L.applyMemberAction(base, school, action), /football offseason/);
  assert.throws(
    () => L.applyMemberAction(world, school, { ...action, school: opponent }),
    /own football school/,
  );
  assert.throws(() => L.applyMemberAction(world, 'Alabama', action), /league members/);
  assert.throws(
    () => L.applyMemberAction(offseason, school, { ...action, locks: [lock], before: [] }),
    /invitation/,
  );

  const preview = L.viewAct(view, action);
  const shared = L.applyMemberAction(world, school, action);
  assert.deepEqual(preview.settings.rules.locks, []);
  assert.deepEqual(shared.settings.rules.locks, []);
  assert.deepEqual(shared.season, world.season);
  assert.deepEqual(world.settings.rules.locks, [lock]);
  assert.equal(shared.user, opponent);
  assert.throws(
    () => L.applyMemberAction(shared, opponent, { ...action, school: opponent }),
    /schedule changed/,
  );
});

test('members act only for their own school and keep separate boards', () => {
  const p = target(base, 'Texas');
  let w = L.applyMemberAction(base, 'Texas', {
    type: 'offer',
    id: p.id,
    amount: 60000,
    years: 1,
  });
  assert.equal(w.user, 'Coral Gables');
  assert.ok(w.recruits.find((r) => r.id === p.id).offers.some((o) => o.school === 'Texas'));
  assert.deepEqual(w.league.boards['Texas'], [p.id]);
  assert.ok(!w.board.includes(p.id), 'the host board is untouched');
  const view = L.memberView(w, 'Texas');
  assert.equal(view.user, 'Texas');
  assert.deepEqual(view.board, [p.id]);
  assert.throws(() => L.applyMemberAction(w, 'Texas', { type: 'advance' }), /league/);
  assert.throws(() => L.applyMemberAction(w, 'Texas', { type: 'pick', id: 'x' }), /league/);
  assert.throws(
    () => L.applyMemberAction(w, 'Alabama', { type: 'ticket', price: 60 }),
    /league members/,
  );
  const other = w.conferences.find((c) => !c.teams.includes('Texas'));
  assert.throws(
    () =>
      L.applyMemberAction(w, 'Texas', {
        type: 'mediaRules',
        conference: other.id,
        weights: { equal: 100, audience: 0, performance: 0 },
        expansion: 'fixed',
        factor: 0,
      }),
    // a conference's TV split changes by its members' vote, never one member alone
    /belongs to the league/,
  );
  assert.throws(
    () => L.applyMemberAction(w, 'Texas', { type: 'audience', school: 'Coral Gables', values: {} }),
    /own audience/,
  );
  const away = w.season.games.find((g) => g.away === 'Texas');
  assert.throws(
    () => L.applyMemberAction(w, 'Texas', { type: 'tvSlot', id: away.id, slot: 'Noon' }),
    /home game/,
  );
});

test('a full league season advances one step at a time with per-member reports', () => {
  let w = base,
    steps = 0,
    signing,
    development,
    transfers;
  const texasSponsor = JSON.stringify(E.schoolOf(w, 'Texas').sponsor),
    labels = new Set(),
    kinds = {};
  const queued = [];
  for (const school of humans) {
    const p = target(w, school);
    queued.push({ school, action: { type: 'offer', id: p.id, amount: 60000, years: 1 } });
  }
  queued.push({ school: 'Texas', action: { type: 'pick', id: 'x', winner: 'Texas' } });
  const first = L.leagueStep(w, queued, humans);
  assert.equal(first.skipped.length, 1, 'league-only actions are skipped, not fatal');
  assert.match(first.world.news[0].title, /Texas: a queued pick did not apply/);
  w = first.world;
  assert.equal(w.week, 2);
  assert.equal(w.league.boards['State of Ohio'].length, 1);
  for (const school of humans)
    assert.ok(
      w.recruits.some((r) => r.offers.some((o) => o.school === school && o.amount === 60000)),
    );
  // Ohio State never readies up, so its staff runs on autopilot; Miami and Texas do nothing.
  while (!(w.phase === 'regular' && w.year === 2027) && steps < 60) {
    labels.add(L.stepLabel(w));
    kinds[w.phase] = L.turnKind(w);
    const next = L.leagueStep(w, [], humans, ['State of Ohio']).world;
    if (['early', 'final', 'transfers'].includes(w.phase) && !signing) signing = next;
    if (w.phase === 'development') development = next;
    if (w.phase === 'transfers') transfers = next;
    w = next;
    steps++;
  }
  assert.equal(w.year, 2027);
  assert.ok(labels.has('2026 · Week 5') && labels.has('2026 · Playoff round 1'));
  assert.ok(labels.has('2026 · National signing day'));
  assert.ok(steps > 20 && steps < 40, 'weeks, signing days, playoff rounds and stages: ' + steps);
  // Each turn runs on its kind's timer: recruiting and the season review get the long one.
  assert.deepEqual(kinds, {
    regular: 'games',
    early: 'decisions',
    championship: 'games',
    playoff: 'games',
    departures: 'quick',
    transfers: 'decisions',
    development: 'quick',
    final: 'decisions',
    review: 'decisions',
  });
  assert.equal(
    JSON.stringify(E.schoolOf(w, 'Texas').sponsor),
    texasSponsor,
    'CPU deals skip members',
  );
  assert.ok(
    E.roster(transfers, 'State of Ohio').length > E.roster(transfers, 'Coral Gables').length + 5,
    'autopilot retains players for an idle member',
  );
  for (const school of humans) {
    assert.equal(signing.league.reports[school].signingDay.school, school);
    const report = development.league.reports[school].developmentReport;
    assert.equal(report.school, school);
    assert.equal(report.rows.length, E.roster(transfers, school).length);
    assert.ok(report.rows.every((r) => r.after >= r.before && r.after <= r.potential));
  }
  assert.equal(
    L.memberView(development, 'State of Ohio').developmentReport.school,
    'State of Ohio',
  );
  // A member's archived record is overall, postseason included, like program history.
  const line = w.heritage.seasons['Texas'].find((l) => l[0] === w.history[0].year);
  assert.equal(L.memberView(w, 'Texas').history[0].record, `${line[1]}–${line[2]}`);
  // Boards and reports reset with the new season.
  assert.deepEqual(w.league.reports, {});
  assert.deepEqual(w.league.boards, {});
});

test('a member who leaves hands their school back to the CPU', () => {
  const left = L.leagueStep(base, [], ['Coral Gables', 'State of Ohio']).world;
  assert.deepEqual(left.league.humans, ['Coral Gables', 'State of Ohio']);
  assert.ok(!E.isHuman(left, 'Texas'));
  const hostLeft = L.leagueStep(base, [], ['Texas', 'State of Ohio']).world;
  assert.equal(hostLeft.user, 'Texas');
  assert.ok(!E.isHuman(hostLeft, 'Coral Gables'));
});

test("a member's own decisions make news marked with their school", () => {
  const texas = base.schools.find((s) => s.name === 'Texas');
  const w = L.applyMemberAction(base, 'Texas', { type: 'nil', amount: texas.nil });
  const item = w.news.find((n) => !base.news.some((b) => b.id === n.id));
  assert.equal(item.title, 'Player budget updated');
  assert.equal(item.school, 'Texas');
  assert.ok(base.news.every((n) => w.news.find((m) => m.id === n.id).school === n.school));
});

test('members out of the playoff start each round ready', () => {
  assert.deepEqual(L.restingSeats(base), [], 'nobody rests in the regular season');
});

test('commissioner leagues stop only for a decision, and the host can set a stop date', () => {
  const CAL = require('../' + dir + '/calendar.js');
  const slots = ['conf:c3', 'conf:c1'];
  const start = () =>
    L.startLeague(
      newWorld({
        name: 'Office pace',
        user: 'Coral Gables',
        seed: 'office-pace',
        commissioner: 'c3',
        sports: ['football', 'mbb'],
      }),
      'lg-office-pace',
      slots,
    );
  let w = start();
  const from = CAL.today(w);
  // quiet weeks pass in one turn, with a recap of each for the office
  const next = L.leagueStep(w, [], slots, slots).world;
  assert.ok(CAL.today(next) > from + 3, 'several quiet weeks passed in one turn');
  assert.ok(next.conferences.find((c) => c.id === 'c1').office.away.steps.length > 1);
  // the host's stop date holds the league there; only the host sets it
  assert.throws(() => L.applyMemberAction(w, 'conf:c1', { type: 'leagueStopAt', at: from + 2 }));
  w = L.applyMemberAction(w, 'conf:c3', { type: 'leagueStopAt', at: from + 2 });
  const held = L.leagueStep(w, [], slots, slots).world;
  assert.equal(CAL.today(held), from + 2);
  // quiet offices don't ready up past it on their own
  assert.deepEqual(L.restingSeats(held), []);
  // once the league moves past it, the stop date is gone
  assert.equal(L.leagueStep(held, [], slots, slots).world.league.stopAt, undefined);
});

test('commissioners stop for their conference tournament and while a member is alive in the NCAA', () => {
  const CAL = require('../' + dir + '/calendar.js');
  const STOP = require('../' + dir + '/stops.js');
  const SE = require('../' + dir + '/hoops/season.js');
  const slots = ['conf:c3', 'conf:c1'];
  let w = L.startLeague(
    newWorld({
      name: 'Office postseason',
      user: 'Coral Gables',
      seed: 'office-postseason',
      commissioner: 'c3',
      sports: ['football', 'mbb'],
    }),
    'lg-office-post',
    slots,
  );
  const s0 = w.hoops.mbb,
    end = CAL.abs(s0.year, 41),
    turns = [];
  for (let i = 0; i < 80 && CAL.today(w) < end; i++) {
    const s = w.hoops.mbb,
      key = SE.currentEvent(s).key,
      due = CAL.abs(s.year, SE.currentEvent(s).wk) === CAL.today(w);
    if (due && (key === 'conftourney' || key === 'ncaa')) {
      const alive = STOP.hoopsPostseason(w);
      turns.push({ key, alive });
      // an office with a school still playing doesn't ready up on its own
      if (alive) assert.ok(L.restingSeats(w).length < slots.length, L.stepLabel(w));
    }
    w = L.leagueStep(w, [], slots, slots).world;
  }
  assert.ok(
    turns.some((t) => t.key === 'conftourney' && t.alive),
    'conference tournament week: ' + JSON.stringify(turns),
  );
  assert.ok(
    turns.filter((t) => t.key === 'ncaa' && t.alive).length >= 2,
    'NCAA weeks with a member alive: ' + JSON.stringify(turns),
  );
});

test('every commissioner in a league gets the opening TV choice the host gets', () => {
  const world = newWorld({
      name: 'Opening tables',
      user: 'Coral Gables',
      seed: 'opening-tables',
      commissioner: 'c3',
    }),
    slots = ['conf:c3', 'conf:c1'],
    cpu = world.conferences.find((c) => c.id === 'c1');
  // the world signs the CPU office a long deal before anyone takes the chair
  assert.ok(cpu.tv.end > world.year);
  const w = L.startLeague(world, 'lg-opening-tables', slots);
  for (const id of ['c3', 'c1']) {
    const c = w.conferences.find((x) => x.id === id);
    assert.ok(c.tv.end <= w.year, id + ' is at the table');
    assert.ok(c.tv.annual > 0 && c.office);
  }
  const signed = L.applyMemberAction(w, 'conf:c1', {
    type: 'commSign',
    years: 5,
    partner: 'cable',
  });
  assert.equal(signed.conferences.find((c) => c.id === 'c1').tv.end, w.year + 5);
});

let yearRun;
/**
 * One online league year (football and both basketball seasons, three members) shared by the
 * calendar tests: it plays once, from the first turn into March, and records what each test
 * checks, so the year is simulated once instead of once per test. Texas submits through to its
 * next decision on the first turn.
 */
function leagueYear() {
  if (yearRun) return yearRun;
  const CAL = require('../' + dir + '/calendar.js'),
    STOP = require('../' + dir + '/stops.js'),
    SE = require('../' + dir + '/hoops/season.js');
  const world = newWorld({
    name: 'League year',
    user: 'Texas',
    seed: 'league-year',
    sports: ['football', 'mbb'],
  });
  // the two best basketball programs that also play football sit beside Texas
  const prior = world.hoops.mbb.prior,
    best = Object.keys(prior)
      .filter((t) => t !== 'Texas' && E.schoolFact(t))
      .sort((a, b) => prior[b] - prior[a] || (a < b ? -1 : 1));
  const people = ['Texas', best[0], best[1]];
  let w = L.startLeague(world, 'lg-year', people);
  const opening = { at: CAL.today(w), label: L.stepLabel(w) },
    promised = STOP.nextStop(w, false).at;
  w = L.leagueStep(
    w,
    [{ school: 'Texas', action: { type: 'submitThrough' } }],
    people,
    people,
  ).world;
  const end = CAL.abs(w.hoops.mbb.year, 41),
    winter = CAL.abs(w.hoops.mbb.year, 24),
    alive = (s) => {
      const b = s.post.ncaa;
      return (
        !!b &&
        people.some(
          (t) => t in b.seeds && !b.games.some((g) => g.w && (g.a === t || g.b === t) && g.w !== t),
        )
      );
    },
    steps = [];
  for (let i = 0; i < 120 && CAL.today(w) < end; i++) {
    const at = CAL.today(w),
      s = w.hoops.mbb,
      due = CAL.footballDue(w);
    steps.push({
      at,
      label: L.stepLabel(w),
      phase: w.phase,
      deadlines: CAL.deadlinesToday(w),
      resting: L.restingSeats(w),
      through: w.league.through,
      key: SE.currentEvent(s).key,
      alive: alive(s),
      due,
      next: STOP.nextStop(w).at,
      checklist: w.phase === 'playoff' && due <= at ? STOP.todayBySport(w)[0].text : undefined,
      champion: !!E.bracket(w).champion,
      winter:
        at === winter
          ? {
              key: SE.events('mbb')[s.step].key,
              played: s.games.filter((g) => g.wk === 24).every((g) => g.hs != null),
            }
          : undefined,
    });
    w = L.leagueStep(w, [], people, people).world;
  }
  yearRun = { people, opening, promised, steps, end, winter, last: w };
  return yearRun;
}

test('a calendar league names each turn by its date, for every sport at once', () => {
  const CAL = require('../' + dir + '/calendar.js');
  const { opening, steps } = leagueYear(),
    labels = [[opening.at, opening.label], ...steps.map((x) => [x.at, x.label])].filter(
      ([at]) => at < CAL.abs(2026, CAL.footballWeek(2)),
    );
  for (const [at, label] of labels) {
    const { year, week } = CAL.fromAbs(at);
    assert.ok(label.startsWith(CAL.weekLabel(year, week)), label);
    // football's week shows only once its games are on that date, not through the summer
    if (/Week \d/.test(label.slice(8))) assert.ok(at >= CAL.abs(2026, CAL.footballWeek(1)), label);
  }
  assert.ok(labels.length > 1);
});

test('a member who submits through to their next decision stays submitted until it', () => {
  const { steps, promised } = leagueYear(),
    until = steps.findIndex((x) => !x.through);
  assert.ok(until > 0, 'Texas stayed submitted for a while');
  // game weeks with no deadline: Texas starts each already submitted, before the promised date
  for (const x of steps.slice(0, until)) {
    assert.deepEqual(x.through, ['Texas']);
    assert.deepEqual(x.resting, ['Texas'], x.label);
    assert.ok(x.at < promised, x.label);
  }
  // at its next decision, exactly where it was told, Texas decides again
  const back = steps[until];
  assert.equal(back.at, promised, 'stopped deciding for itself at the promised date');
  assert.ok(back.deadlines.length);
  assert.deepEqual(back.resting, []);
});

test('a date with a deadline takes one submit, after that week’s games', () => {
  const { opening, steps, winter } = leagueYear(),
    turns = steps.filter((x) => x.at === winter);
  // one turn on that date, holding the basketball deadline, after that week's games
  assert.equal(turns.length, 1, JSON.stringify(turns));
  assert.deepEqual(turns[0].deadlines, ['mbb']);
  assert.equal(turns[0].winter.key, 'winter');
  assert.ok(turns[0].winter.played, 'games played');
  // and no other date (football's early signing day included) takes a second turn
  const dates = [opening.at, ...steps.map((x) => x.at)];
  assert.equal(new Set(dates).size, dates.length, 'every turn is a new date');
  // every turn stops for a reason (a deadline or football's week); a date with nothing for
  // anyone, like the week between championship week and winter visits, passes inside a turn
  // (after winter visits, tournament games stop the year too; the year-stops test covers those)
  const named = steps.filter((x) => x.at <= winter).map((x) => x.label);
  for (const label of named) assert.ok(label.includes(' · '), label);
  // football's early signing day and basketball's a week later are named apart
  assert.ok(named.some((x) => /Football early signing day/.test(x)));
  assert.ok(named.some((x) => /Basketball early signing day/.test(x)));
});

test('the next stop forecast is where an ordinary football week’s turn ends', () => {
  const { steps } = leagueYear();
  let weeks = 0;
  for (let i = 0; i + 1 < steps.length; i++) {
    if (steps[i].phase !== 'regular' || steps[i + 1].phase !== 'regular') continue;
    weeks++;
    assert.equal(steps[i + 1].at, steps[i].next, steps[i + 1].label);
  }
  assert.ok(weeks >= 5, 'played regular-season weeks: ' + weeks);
});

test('online playoff rounds move through the calendar into January', () => {
  const CAL = require('../' + dir + '/calendar.js');
  const { steps } = leagueYear(),
    start = steps.find((x) => x.phase === 'playoff'),
    done = steps.find((x) => x.champion);
  assert.ok(start, 'the playoff starts');
  assert.ok(done, 'the playoff finishes');
  assert.ok(done.at >= start.at + 4, 'the calendar moves with the rounds');
  assert.equal(CAL.entryDate({ at: done.at }).getMonth(), 0, 'the title game is in January');
});

test('a league year stops for basketball tournaments, deadlines and football’s playoff', () => {
  const { steps, people, last } = leagueYear();
  for (const x of steps) {
    // a deadline is every member's to decide, out of the football playoff or not
    if (x.deadlines.length) assert.deepEqual(x.resting, [], x.label);
    // football's playoff weeks show on the checklist, and the next stop is no later than football's
    if (x.checklist !== undefined) assert.notEqual(x.checklist, 'Nothing due', x.label);
    if (x.due > x.at) assert.ok(x.next <= x.due, x.label);
  }
  // conference tournament week is a turn, and so is every NCAA week a member's team plays in
  assert.ok(
    steps.some((x) => x.key === 'conftourney'),
    'conference tournaments',
  );
  // every NCAA weekend a member plays in is a turn (the first and second rounds share a weekend,
  // as do the regionals): a member out in the first weekend gives one turn, a deeper run more
  const field = steps.filter((x) => x.key === 'ncaa' && x.alive),
    b = last.hoops.mbb.post.ncaa,
    played = b.games.filter((g) => g.w && (people.includes(g.a) || people.includes(g.b))),
    weekends = Math.max(0, ...played.map((g) => Math.ceil(g.round / 2)));
  assert.ok(weekends >= 1, 'a member reached the National Tournament');
  assert.ok(field.length >= weekends, 'a turn for every NCAA weekend: ' + field.length);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
