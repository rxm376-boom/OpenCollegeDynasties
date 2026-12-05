const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { E, F, S, SG, load } = require('../scripts/football-test-build.cjs')();
const call = (concept) => E.FOOTBALL_PLAYS.find((x) => x.concept === concept).id;
const initial = newWorld({
  name: 'Football state machine verification',
  user: 'Coral Gables',
  // A seed where the user plays in week 1.
  seed: 'fv1',
});
const clone = (x) => structuredClone(x);
const serialized = (x) => JSON.parse(JSON.stringify(x));
function fixture(_w = initial, id = 'football-fixture') {
  return {
    id,
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  };
}
function start(seed = 'football-verification') {
  const w = clone(initial);
  w.seed = seed;
  return F.startMatch(w, fixture(w));
}
function legal(m) {
  assert.ok(Number.isInteger(m.quarter) && m.quarter >= 1);
  assert.ok(Number.isInteger(m.clock) && m.clock >= 0 && m.clock <= 900);
  assert.ok(['kickoff', 'scrimmage', 'try', 'final'].includes(m.phase));
  assert.ok([m.home, m.away].includes(m.possession));
  assert.ok(Number.isInteger(m.down) && m.down >= 1 && m.down <= 4);
  assert.ok(m.spot >= 0 && m.spot <= 100);
  assert.ok(m.distance >= 0 && m.distance <= 100);
  assert.ok(m.homeScore >= 0 && m.awayScore >= 0);
}
function accounting(m) {
  const b = F.matchBox(m, true);
  for (const school of [m.home, m.away]) {
    const t = E.boxTotals(b, school);
    assert.equal(S.points(t), school === m.home ? m.homeScore : m.awayScore);
    assert.equal(S.stat(t, 'passYards'), S.stat(t, 'recYards'));
    assert.equal(S.stat(t, 'passTD'), S.stat(t, 'recTD'));
    assert.ok(S.stat(t, 'completions') <= S.stat(t, 'passAttempts'));
    assert.ok(S.stat(t, 'fieldGoals') <= S.stat(t, 'fieldGoalAttempts'));
  }
  assert.equal(
    S.stat(E.boxTotals(b, m.home), 'passINT'),
    S.stat(E.boxTotals(b, m.away), 'interceptions'),
  );
  assert.equal(
    S.stat(E.boxTotals(b, m.away), 'passINT'),
    S.stat(E.boxTotals(b, m.home), 'interceptions'),
  );
  return b;
}
test('single-play, automatic game and JSON-resumed simulation resolve the same football events', () => {
  const single = start('control-parity'),
    batch = clone(single);
  let steps = 0;
  while (single.phase !== 'final') {
    F.stepMatch(single);
    legal(single);
    assert.ok(++steps < 3000, 'Game failed to finish');
  }
  F.simulateMatch(batch, 'game');
  assert.deepEqual(serialized(F.matchBox(single, true)), serialized(F.matchBox(batch, true)));
  let resumed = start('control-parity');
  for (let i = 0; i < 17; i++) F.stepMatch(resumed);
  resumed = JSON.parse(JSON.stringify(resumed));
  F.simulateMatch(resumed, 'game');
  assert.deepEqual(serialized(F.matchBox(resumed, true)), serialized(F.matchBox(batch, true)));
  accounting(single);
});
test('possession and quarter simulation controls preserve the eventual outcome', () => {
  const expected = start('segments'),
    possessions = clone(expected),
    quarters = clone(expected);
  F.simulateMatch(expected, 'game');
  let steps = 0;
  while (possessions.phase !== 'final') {
    F.simulateMatch(possessions, 'possession');
    assert.ok(++steps < 500);
  }
  steps = 0;
  while (quarters.phase !== 'final') {
    F.simulateMatch(quarters, 'quarter');
    assert.ok(++steps < 100);
  }
  assert.deepEqual(F.matchBox(possessions, true), F.matchBox(expected, true));
  assert.deepEqual(F.matchBox(quarters, true), F.matchBox(expected, true));
});
test('scores and player/team accounting reconcile across independent complete games', () => {
  const results = [];
  for (let i = 0; i < 24; i++) {
    const m = start('accounting-held-out-' + i);
    F.simulateMatch(m, 'game');
    legal(m);
    assert.notEqual(m.homeScore, m.awayScore);
    assert.ok(m.events.length > 50, 'A complete game needs resolved plays');
    accounting(m);
    results.push(m.homeScore + ':' + m.awayScore);
  }
  assert.ok(new Set(results).size > 12, 'Game-to-game variation is missing');
});
test('redshirt eligibility and saved preferred depth govern actual participation', () => {
  const w = clone(initial),
    ps = E.roster(w, 'Coral Gables'),
    first = ps.filter((p) => p.position === 'QB').sort((a, b) => b.ability - a.ability);
  first[0].redshirt = true;
  SG.applyScheme(w, 'Coral Gables', { depth: { QB: [first[1].id] } });
  const m = F.startMatch(w, fixture(w, 'eligibility-depth'));
  F.simulateMatch(m, 'game');
  const b = accounting(m);
  assert.ok(!b.lines.some((row) => row[0] === first[0].id));
  assert.ok(b.lines.some((row) => row[0] === first[1].id && S.stat(row[4], 'passAttempts') > 0));
});
test('manual calls alter execution while simulations keep opponent choices hidden until resolution', () => {
  const a = start('calls-change-execution'),
    b = clone(a);
  for (let n = 0; n < 20 && a.phase !== 'final'; n++)
    F.stepMatch(a, { offense: call('inside-zone') });
  for (let n = 0; n < 20 && b.phase !== 'final'; n++)
    F.stepMatch(b, { offense: call('four-verts') });
  assert.notDeepEqual(a.events, b.events);
  const own = a.events.filter((e) => e.offense === a.user && e.offenseCall);
  assert.ok(own.length);
  assert.ok(own.some((e) => /inside zone/i.test(e.offenseCall)));
});
test('quarter and halftime transitions preserve field state and alternate the opening receiver', () => {
  const q1 = start('quarter-transition');
  q1.phase = 'scrimmage';
  q1.clock = 0;
  q1.quarter = 1;
  q1.spot = 63;
  q1.down = 3;
  q1.distance = 4;
  const possession = q1.possession;
  F.stepMatch(q1);
  assert.equal(q1.quarter, 2);
  assert.equal(q1.clock, 900);
  assert.equal(q1.possession, possession);
  assert.equal(q1.spot, 63);
  assert.equal(q1.down, 3);
  const half = start('halftime-transition');
  half.quarter = 2;
  half.clock = 0;
  half.phase = 'scrimmage';
  half.homeScore = 14;
  half.awayScore = 10;
  half.timeouts[half.home] = 0;
  F.stepMatch(half);
  assert.equal(half.quarter, 3);
  assert.equal(half.phase, 'kickoff');
  assert.equal(half.possession, half.halfReceiver);
  assert.notEqual(half.halfReceiver, half.openingReceiver);
  assert.equal(half.timeouts[half.home], 3);
  assert.equal(half.homeScore, 14);
});
test('fourth-down failure changes possession and reverses the field coordinate', () => {
  let checked = false;
  for (let i = 0; i < 20 && !checked; i++) {
    const m = start('turnover-downs-' + i);
    m.phase = 'scrimmage';
    m.possession = m.user;
    m.down = 4;
    m.distance = 10;
    m.spot = 40;
    m.clock = 600;
    F.stepMatch(m, { offense: 'kneel' });
    const e = m.events.at(-1);
    if (e.type === 'penalty') continue;
    assert.equal(e.type, 'kneel');
    assert.notEqual(m.possession, m.user);
    assert.equal(m.spot, 61);
    assert.equal(m.down, 1);
    assert.equal(m.distance, 10);
    checked = true;
  }
  assert.ok(checked);
});
test('a timeout changes subsequent clock runoff without changing the current ball spot', () => {
  const stopped = start('timeout-clock'),
    running = clone(stopped);
  for (const m of [stopped, running]) {
    m.phase = 'scrimmage';
    m.possession = m.user;
    m.quarter = 4;
    m.clock = 100;
    m.clockRunning = true;
    m.down = 1;
    m.distance = 10;
    m.homeScore = 14;
    m.awayScore = 7;
    m.timeouts[m.away] = 0;
    m.twoMinute = ['4'];
  }
  const spot = stopped.spot,
    clock = stopped.clock;
  F.timeout(stopped, stopped.user);
  assert.equal(stopped.clock, clock);
  assert.equal(stopped.spot, spot);
  assert.equal(stopped.timeouts[stopped.user], 2);
  assert.equal(stopped.clockRunning, false);
  F.stepMatch(stopped, { offense: 'kneel' });
  F.stepMatch(running, { offense: 'kneel' });
  assert.ok(stopped.clock > running.clock);
});
test('a fourth-quarter touchdown at zero permits its untimed conversion before the final whistle', () => {
  const m = start('untimed-conversion');
  m.quarter = 4;
  m.clock = 0;
  m.phase = 'try';
  m.possession = m.home;
  m.tryTeam = m.home;
  m.spot = 97;
  m.down = 1;
  m.distance = 3;
  m.homeScore = 6;
  m.awayScore = 0;
  F.stepMatch(m);
  assert.equal(m.events.at(-1).type, 'try');
  assert.ok(m.homeScore >= 6 && m.homeScore <= 8);
  assert.notEqual(m.phase, 'final');
  F.stepMatch(m);
  assert.equal(m.phase, 'final');
});
test('regulation ties enter overtime and third-round conversion attempts alternate equal opportunities', () => {
  const m = start('overtime-transition');
  m.quarter = 4;
  m.clock = 0;
  m.phase = 'scrimmage';
  m.homeScore = 21;
  m.awayScore = 21;
  F.stepMatch(m);
  assert.equal(m.otRound, 1);
  assert.equal(m.quarter, 5);
  assert.equal(m.spot, 75);
  assert.equal(m.down, 1);
  assert.equal(m.distance, 10);
  m.otRound = 3;
  m.quarter = 7;
  m.otPossessions = 0;
  m.otFirst = m.home;
  m.phase = 'try';
  m.tryTeam = m.home;
  m.possession = m.home;
  m.spot = 97;
  m.homeScore = 35;
  m.awayScore = 35;
  m.timeouts[m.home] = 1;
  m.timeouts[m.away] = 1;
  F.timeout(m, m.home);
  assert.equal(m.timeouts[m.home], 0);
  F.stepMatch(m);
  assert.equal(m.otPossessions, 1);
  assert.equal(m.tryTeam, m.away);
  assert.equal(m.possession, m.away);
  assert.equal(m.phase, 'try');
  F.stepMatch(m);
  assert.ok(m.phase === 'final' || m.otRound === 4);
  assert.equal(m.timeouts[m.home], 0, 'third+OT timeout must not replenish');
});
test('event stat credits reconstruct the final player/team vectors exactly', () => {
  const m = start('event-ledger-reconstruction');
  F.simulateMatch(m, 'game');
  const players = {},
    teams = { [m.home]: S.emptyStats(), [m.away]: S.emptyStats() };
  for (const e of m.events) {
    assert.ok(Array.isArray(e.credits), 'Every resolved event needs explicit stat credits');
    for (const [id, school, index, value] of e.credits) {
      assert.ok([m.home, m.away].includes(school));
      assert.ok(Number.isInteger(index) && index >= 0 && index < S.STAT_KEYS.length);
      assert.ok(Number.isFinite(value));
      if (id) {
        players[id] ??= S.emptyStats();
        players[id][index] += value;
      } else teams[school][index] += value;
    }
  }
  for (const [id, line] of Object.entries(m.stats))
    assert.deepEqual(players[id] || S.emptyStats(), line[4], id);
  for (const school of [m.home, m.away]) assert.deepEqual(teams[school], m.unassigned[school]);
  accounting(m);
});
test('weekly automatic games use the exact same resolver as interactive play', () => {
  const w = clone(initial),
    g = w.season.games.find((g) => g.week === w.week && [g.home, g.away].includes(w.user));
  assert.ok(g);
  const expected = F.startMatch(w, g);
  F.simulateMatch(expected, 'game');
  const automatic = E.act(w, { type: 'advance', target: 2 }),
    actual = automatic.statistics.boxes[g.id];
  assert.equal(actual.engine, 'plays-v1');
  assert.deepEqual(serialized(actual), serialized(F.matchBox(expected, true)));
});
test('declared defensive fronts put eleven distinct eligible players into their actual packages', () => {
  // one call for each personnel package the playbook declares
  const expected = [...new Map(E.FOOTBALL_DEFENSE.map((d) => [d.personnel, d])).values()].map(
    (d) => [d.id, d.groups],
  );
  assert.ok(expected.length >= 5);
  for (const [call, positions] of expected) {
    const m = start('personnel-' + call);
    m.phase = 'scrimmage';
    m.possession = m.home;
    m.user = m.away;
    m.clock = 600;
    F.stepMatch(m, { defense: call });
    const active = m.teams[m.away].players.filter((p) => m.personnel[m.away].includes(p.id));
    assert.equal(active.length, 11, call);
    assert.equal(new Set(active.map((p) => p.id)).size, 11);
    for (const [position, n] of Object.entries(positions))
      assert.equal(active.filter((p) => p.position === position).length, n, call + ' ' + position);
    const offense = m.teams[m.home].players.filter((p) => m.personnel[m.home].includes(p.id));
    assert.equal(offense.length, 11, 'offense ' + call);
  }
});

test('off-system concepts use their actual retained familiarity and special-team choices have effects', () => {
  const m = start('concept-fit'),
    p = m.teams[m.user].plan;
  p.offense = 'power';
  p.familiarity.power = 95;
  p.familiarity.option = 25;
  assert.ok(
    F.conceptFamiliarity(
      p,
      E.FOOTBALL_PLAYS.find((x) => x.concept === 'triple-option'),
    ) <
      F.conceptFamiliarity(
        p,
        E.FOOTBALL_PLAYS.find((x) => x.concept === 'power' && x.systems.power !== undefined),
      ),
  );
  m.phase = 'kickoff';
  m.kickTeam = m.user;
  m.possession = m.user === m.home ? m.away : m.home;
  F.stepMatch(m, { special: 'onside' });
  assert.equal(m.events.at(-1).type, 'onside');
  assert.ok([45, 55].includes(m.spot));
  const t = start('conversion-choice');
  t.phase = 'try';
  t.tryTeam = t.user;
  t.possession = t.user;
  F.stepMatch(t, { conversion: 'two' });
  assert.equal(S.stat(F.teamTotal(t, t.user), 'twoAttempts'), 1);
  assert.equal(S.stat(F.teamTotal(t, t.user), 'passAttempts'), 0);
});
test('save validation rejects box score changes that have no matching event credits', () => {
  const w = clone(initial),
    g = w.season.games.find((g) => g.week === w.week && [g.home, g.away].includes(w.user)),
    played = E.act(w, { type: 'advance', target: 2 }),
    box = played.statistics.boxes[g.id];
  assert.ok(box.plays);
  box.lines[0][4][11]++;
  assert.throws(() => E.validateWorld(played), /football/);
});
test('a goal-line defensive penalty cannot award an uncredited touchdown and preserves an untimed down', () => {
  const original = start('goal-flag');
  let found = false;
  for (let i = 0; i < 512 && !found; i++) {
    const m = clone(original);
    m.seed = 'goal-flag-' + i;
    m.twoMinute = ['4'];
    m.phase = 'scrimmage';
    m.quarter = 4;
    m.clock = 1;
    m.clockRunning = false;
    m.possession = m.user;
    m.spot = 99;
    m.down = 2;
    m.distance = 1;
    F.stepMatch(m, { offense: call('four-verts') });
    const e = m.events.at(-1);
    if (e.type !== 'penalty' || !e.text.startsWith('Defensive pass interference')) continue;
    found = true;
    assert.ok(m.spot < 100);
    assert.equal(m.homeScore + m.awayScore, 0);
    assert.equal(m.down, 1);
    assert.equal(m.untimedDown, true);
  }
  assert.ok(found);
});

test('sim possession from kickoff includes the receiving drive rather than stopping at its first snap', () => {
  const m = start('kickoff-drive');
  const receiver = m.possession;
  F.simulateMatch(m, 'possession');
  assert.ok(m.events.length > 1);
  assert.ok(
    m.snaps[receiver] > 0 ||
      m.events.some((e) => e.type === 'onside' || e.text.includes('Touchdown')),
  );
});

test("a defense's call goes by the offense's film and the situation, never moved by today's calls", () => {
  // (the maintainer: "why are we using an average of todays snaps to influence anything": the same snap
  // after sixteen power runs or sixteen deep throws today draws the same call)
  const original = start('tendency-response');
  const today = (m, concept, type) =>
    Array.from({ length: 16 }, () => ({
      offense: m.user,
      defense: m.user === m.home ? m.away : m.home,
      type,
      offenseCall: E.FOOTBALL_PLAYS.find((x) => x.concept === concept).name,
      gain: 5,
      spot: 30,
      down: 1,
      distance: 10,
      afterPossession: m.user,
      homeScore: 0,
      awayScore: 0,
    }));
  for (let i = 0; i < 24; i++) {
    const calls = [];
    for (const [concept, type] of [
      ['power', 'run'],
      ['four-verts', 'pass'],
    ]) {
      const m = clone(original);
      m.seed = 'tendency-response-' + i;
      m.phase = 'scrimmage';
      m.clock = 600;
      m.possession = m.user;
      m.cursor = 1;
      m.events = today(m, concept, type);
      F.stepMatch(m, { offense: call('inside-zone') });
      calls.push(m.events.at(-1).defenseCall);
    }
    assert.equal(calls[0], calls[1], `seed ${i}`);
  }
});

test('coach victory calls account for the remaining downs instead of kneeling the ball away', () => {
  const original = start('victory-clock');
  for (const [down, clock, kneel] of [
    [3, 80, false],
    [1, 90, true],
  ]) {
    const m = clone(original);
    m.phase = 'scrimmage';
    m.quarter = 4;
    m.clock = clock;
    m.clockRunning = false;
    m.possession = m.user;
    m.down = down;
    m.distance = 8;
    m.twoMinute = ['4'];
    m.homeScore = 14;
    m.awayScore = 7;
    m.timeouts[m.away] = 0;
    F.stepMatch(m);
    assert.equal(m.events.at(-1).offenseCall === 'Kneel', kneel);
  }
});

test('aggressive fourth-and-goal calls and an overtime reply needing a touchdown do not settle for a losing field goal', () => {
  for (const overtime of [false, true]) {
    const m = start('fourth-game-context-' + overtime);
    m.phase = 'scrimmage';
    m.possession = m.user;
    m.down = 4;
    m.distance = overtime ? 8 : 1;
    m.spot = overtime ? 92 : 99;
    m.quarter = overtime ? 5 : 2;
    m.clock = overtime ? 0 : 600;
    m.otRound = overtime ? 1 : 0;
    m.otPossessions = overtime ? 1 : 0;
    m.homeScore = 0;
    m.awayScore = overtime ? 7 : 0;
    m.teams[m.user].plan.aggression = 100;
    F.stepMatch(m);
    assert.notEqual(m.events.at(-1).offenseCall, 'Field Goal');
    assert.notEqual(m.events.at(-1).offenseCall, 'Punt');
  }
});

test('depth rotation sets how far ahead a staff looks before it spells a tired man', () => {
  const a = start('rotation-by-legs'),
    b = clone(a);
  for (const t of Object.values(a.teams)) t.plan.rotation = 0;
  for (const t of Object.values(b.teams)) t.plan.rotation = 100;
  for (const m of [a, b]) {
    m.phase = 'scrimmage';
    m.possession = m.home;
    // the top linemen on both sides have run their legs down: a staff playing only the snap in
    // front of it keeps them in, one looking a snap ahead rests them for the next
    for (const t of Object.values(m.teams))
      for (const pos of ['OL', 'DL'])
        for (const p of t.players
          .filter((p) => p.position === pos)
          .sort((x, y) => y.ability - x.ability)
          .slice(0, 3))
          m.energy[p.id] = 0.3;
  }
  F.stepMatch(a, { offense: call('inside-zone') });
  F.stepMatch(b, { offense: call('inside-zone') });
  assert.notEqual(
    JSON.stringify(a.personnel),
    JSON.stringify(b.personnel),
    'A heavier rotation must spell the tired linemen the lighter one leaves in',
  );
});

test('overtime plays near either goal line keep the ball on the field when the game ends on them', () => {
  const base = start('overtime-goal-lines'),
    seen = new Set();
  for (let i = 0; i < 1500; i++) {
    const m = clone(base);
    m.seed = 'overtime-goal-lines-' + i;
    Object.assign(m, {
      quarter: 5,
      clock: 0,
      otRound: 1,
      otPossessions: 1,
      otFirst: m.away,
      possession: m.home,
      phase: 'scrimmage',
      spot: i % 2 ? 75 + (i % 24) : 1 + (i % 8),
      down: 1 + (i % 4),
      homeScore: 0,
      awayScore: 0,
    });
    m.distance = Math.min(10, 100 - m.spot);
    for (let steps = 0; m.phase !== 'final'; steps++) {
      F.stepMatch(m);
      assert.ok(steps < 400, 'Overtime failed to finish');
    }
    for (const e of m.events) {
      seen.add(e.type);
      assert.ok(
        e.afterSpot >= 0 && e.afterSpot <= 100,
        e.type + ' left the ball at ' + e.afterSpot,
      );
      if (['run', 'scramble', 'sack', 'completion', 'kneel'].includes(e.type))
        assert.ok(
          e.spot + e.gain >= 0 && e.spot + e.gain <= 100,
          e.type + ' gained past the goal line',
        );
    }
    legal(m);
  }
  assert.ok(['scramble', 'sack', 'run', 'completion'].every((t) => seen.has(t)));
});
test('the system playbooks hold unique plays and calls, each with its own route tree and coverage rules', () => {
  const PM = load('passing-matchups.js');
  const unique = (list, key) => assert.equal(new Set(list.map(key)).size, list.length);
  unique(E.FOOTBALL_PLAYS, (p) => p.id);
  unique(E.FOOTBALL_PLAYS, (p) => p.name);
  unique(E.FOOTBALL_DEFENSE, (d) => d.id);
  unique(E.FOOTBALL_DEFENSE, (d) => d.name);
  // every pass play has its own route tree, and every call has coverage rules
  for (const p of E.FOOTBALL_PLAYS.filter((x) => x.kind === 'pass'))
    assert.notEqual(PM.routeAssignment(p, 0, 'WR').name, p.name, p.id);
  const route = PM.routeAssignment(
    E.FOOTBALL_PLAYS.find((x) => x.concept === 'smash'),
    1,
    'WR',
  );
  for (const d of E.FOOTBALL_DEFENSE)
    assert.notEqual(
      PM.coverageWindow(route, d, 50).reason,
      'The route meets the underneath coverage.',
      d.id,
    );
  // every user call resolves in a live game
  // one play for every concept and formation, one call for every front, coverage and pressure
  const sample = (list, keys) => {
    const seen = new Set();
    return list.filter((x) => {
      const fresh = keys(x).filter((k) => k && !seen.has(k));
      fresh.forEach((k) => seen.add(k));
      return fresh.length > 0;
    });
  };
  const plays = sample(E.FOOTBALL_PLAYS, (p) => ['c' + p.concept, 'f' + p.formationId]),
    calls = sample(E.FOOTBALL_DEFENSE, (d) => [
      'f' + d.front,
      'c' + d.coverageId,
      d.pressure && 'p' + d.pressure,
    ]);
  for (const p of plays) {
    const m = start('call-' + p.id);
    m.phase = 'scrimmage';
    m.possession = m.user;
    m.down = 4;
    m.distance = 2;
    m.spot = 45;
    F.stepMatch(m, { offense: p.id });
    legal(m);
  }
  for (const d of calls) {
    const m = start('def-' + d.id);
    m.phase = 'scrimmage';
    m.possession = m.user === m.home ? m.away : m.home;
    F.stepMatch(m, { defense: d.id });
    legal(m);
  }
});
test('fakes, sneaks, squib kicks and two-point runs resolve with their own credits', () => {
  let fakes = 0;
  for (let i = 0; i < 30; i++) {
    const m = start('fake-punt-' + i);
    m.phase = 'scrimmage';
    m.possession = m.user;
    m.down = 4;
    m.distance = 2;
    m.spot = 45;
    F.stepMatch(m, { offense: 'fake-punt' });
    const e = m.events.at(-1);
    if (e.type === 'penalty') continue;
    assert.equal(e.offenseCall, 'Fake Punt Run');
    assert.equal(e.type, 'run');
    fakes += Number(m.possession === m.user);
    accounting(m.phase === 'final' ? m : (F.simulateMatch(m, 'game'), m));
  }
  assert.ok(fakes > 8 && fakes < 25, 'fake punts converted ' + fakes);
  let sneaks = 0;
  for (let i = 0; i < 40; i++) {
    const m = start('sneak-' + i);
    m.phase = 'scrimmage';
    m.possession = m.user;
    m.down = 3;
    m.distance = 1;
    m.spot = 50;
    F.stepMatch(m, { offense: call('qb-sneak') });
    const e = m.events.at(-1);
    if (e.type === 'penalty') continue;
    assert.equal(e.player, m.teams[m.user].players.find((p) => p.id === e.player)?.id);
    sneaks += Number(m.down === 1);
  }
  assert.ok(sneaks >= 22, 'sneaks converted ' + sneaks);
  const k = start('squib');
  k.phase = 'kickoff';
  k.kickTeam = k.user;
  k.possession = k.user === k.home ? k.away : k.home;
  F.stepMatch(k, { special: 'squib' });
  assert.equal(k.events.at(-1).defenseCall, 'Squib kick');
  assert.ok(k.spot >= 25 && k.spot <= 40, 'squib start ' + k.spot);
  const t = start('two-run');
  t.phase = 'try';
  t.tryTeam = t.user;
  t.possession = t.user;
  F.stepMatch(t, { conversion: 'two-run' });
  assert.equal(t.events.at(-1).offenseCall, 'Two-point run');
  assert.equal(S.stat(F.teamTotal(t, t.user), 'twoAttempts'), 1);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

// Both engines are tuned to real games, never to each other (docs/GAME_RULES.md, Games): the
// live game, played by both staffs from the kickoff, scores, passes and runs like the real 2025
// season in the pinned references, the same way the ratings sim's season does above.
test('staff-played live games score, pass and run like real ones', () => {
  const G = load('live/football-game.js'),
    real = require('../lib/dynasty/football-game-baseline.json'),
    rates = require('../lib/dynasty/football-baseline.json').rates,
    w = clone(initial),
    // spread over the whole schedule, so the matchups are a season's mix
    games = w.season.games
      .filter((g) => !g.winner)
      .filter((_, i) => i % 25 === 0)
      .slice(0, 40),
    points = [],
    margins = [];
  let att = 0,
    cmp = 0,
    picks = 0,
    flags = 0,
    rushes = 0,
    rushYards = 0;
  for (const g of games) {
    const m = F.startMatch(clone(w), { ...g, winner: null });
    new G.LiveFootballGame(m, [], E.matchNumbers(w, m)).sim('end');
    points.push(m.homeScore, m.awayScore);
    margins.push(Math.abs(m.homeScore - m.awayScore));
    flags += Object.values(m.penalties).reduce((n, p) => n + p.count, 0);
    for (const e of m.events) {
      if (e.type === 'interception') picks++;
      if (e.type === 'completion' || e.type === 'incomplete' || e.type === 'interception') att++;
      if (e.type === 'completion') cmp++;
      if (e.type === 'run' || e.type === 'scramble') {
        rushes++;
        rushYards += e.gain;
      }
    }
  }
  const mean = (a) => a.reduce((n, x) => n + x, 0) / a.length;
  assert.ok(Math.abs(mean(points) - real.teamPoints.mean) < 5, 'points a team ' + mean(points));
  assert.ok(Math.abs(mean(margins) - real.absoluteMargin.mean) < 6, 'margin ' + mean(margins));
  assert.ok(Math.abs(cmp / att - rates.completion) < 0.06, 'completions ' + cmp / att);
  assert.ok(
    Math.abs(picks / att - rates.interceptionPerAttempt) < 0.012,
    'interceptions ' + picks / att,
  );
  // the real count carries special teams' flags, which the live game doesn't call
  const perTeam = flags / (games.length * 2);
  assert.ok(
    perTeam > real.teamPenalties.mean - 2.5 && perTeam < real.teamPenalties.mean + 1.5,
    'flags a team ' + perTeam,
  );
  assert.ok(
    Math.abs(rushYards / rushes - rates.rushYardsPerCarryEvent) < 0.8,
    'yards a carry ' + rushYards / rushes,
  );
});
