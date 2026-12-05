// Real games played live (docs/LIVE_GAME.md, real games): a scheduled game played on the live
// engine is kept as a record of what the person did, played again from the schedule to go into
// the season, and finished by both staffs on the same engine.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const build = require('./dynasty-build.cjs'),
  dir = build();
const E = require(path.resolve(dir, 'engine.js'));
const G = require(path.resolve(dir, 'live/football-game.js')),
  FC = require(path.resolve(dir, 'live/football-contest.js')),
  L = require(path.resolve(dir, 'league.js')),
  P = require(path.resolve(dir, 'playbook.js'));
const readout = require('./football-readout.cjs');

const USER = 'Coral Gables';
const world = () => build.worlds(E)({ name: 'Real', user: USER, seed: 'real-live' });
const thisWeek = (w) =>
  w.season.games.find((g) => g.week === w.week && [g.home, g.away].includes(USER));

/**
 * Plays snaps as a person would: the staff's own call for the person's side, a stick and buttons
 * that change now and then, a timeout and a flag choice along the way. `until` stops before a
 * snap; `each` sees the match after every step.
 */
function playAsPerson(g, until, each = () => {}, person = USER) {
  const m = g.m,
    r = E.seeded('person:' + m.id);
  let snaps = 0,
    stick = [0, 0],
    held = 0;
  while (m.phase !== 'final' && !until(m, snaps)) {
    if (g.endPeriod()) continue;
    const ready = g.prepare(),
      { offense } = g.sides();
    if (m.phase === 'scrimmage' && snaps % 23 === 11 && g.canTimeout()) {
      g.timeout();
      each(m);
      continue;
    }
    g.play({ [person]: offense === person ? g.staffOffense() : g.staffDefense(ready.offense) });
    for (let n = 0; !g.engine.result; n++) {
      if (n % 20 === 0) {
        stick = [Math.round(r() * 200 - 100), Math.round(r() * 200 - 100)];
        held = r() < 0.3 ? 1 << Math.floor(r() * 8) : 0;
      }
      g.step([
        {
          tick: g.nextTick,
          side: person,
          sx: stick[0],
          sz: stick[1],
          mx: 0,
          mz: 0,
          held,
          pick: n === 40 ? 3 : -1,
          call: '',
        },
      ]);
    }
    g.finish(g.flag ? snaps % 2 === 0 : undefined);
    snaps++;
    each(m);
  }
  return snaps;
}

test('a scheduled game played live goes into the season as it was played', () => {
  const w = world(),
    game = thisWeek(w),
    m = E.liveMatch(w, game.id);
  assert.equal(m.quarterLength, undefined, 'a real game is full length');
  const g = new G.LiveFootballGame(m, [USER], E.matchNumbers(w, m));
  g.toss({ heads: true, pick: 'defer', left: true });
  playAsPerson(g, (m, n) => n >= 30);
  g.sim('half');
  assert.equal(m.quarter, 3, 'the staffs played to halftime');
  playAsPerson(g, (m, n) => n >= 12);
  g.sim('end');
  assert.equal(m.phase, 'final');
  const record = JSON.parse(JSON.stringify(g.record));
  assert.ok(record.steps.some((s) => s.timeout));
  assert.deepEqual(
    record.steps.filter((s) => s.sim).map((s) => s.sim),
    ['half', 'end'],
  );

  const after = E.act(w, { type: 'footballLive', id: game.id, record });
  const played = after.season.games.find((x) => x.id === game.id);
  assert.equal(played.homeScore, m.homeScore, 'the season has the score the screen showed');
  assert.equal(played.awayScore, m.awayScore);
  assert.equal(played.winner, m.homeScore > m.awayScore ? m.home : m.away);
  const box = after.statistics.boxes[game.id];
  assert.ok(box && box.lines.length > 20, 'the box score is kept');
  // the game counts toward the players' seasons
  const passer = Object.values(m.stats)
    .filter((l) => l[3] === USER)
    .sort((a, b) => b[4][2] - a[4][2])[0];
  assert.ok(passer, 'someone on the team has a line');
  assert.throws(
    () => E.act(after, { type: 'footballLive', id: game.id, record }),
    /already been completed|unplayed game/,
    'a game goes in once',
  );
});

test('a game record plays back to the same match at every dead ball', () => {
  const w = world(),
    id = thisWeek(w).id,
    m = E.liveMatch(w, id),
    numbers = E.matchNumbers(w, m),
    g = new G.LiveFootballGame(m, [USER], numbers),
    states = [];
  g.toss({ heads: false });
  playAsPerson(
    g,
    (m, n) => n >= 60,
    (m) => states.push(JSON.stringify(m)),
  );
  // cut after any dead ball, the record plays back to the same match, tick for tick
  for (const cut of [1, 17, states.length]) {
    const kept = { toss: g.record.toss, steps: g.record.steps.slice(0, cut) };
    const again = E.liveMatch(w, id);
    const r = G.replayGame(again, JSON.parse(JSON.stringify(kept)), [USER], numbers);
    assert.equal(JSON.stringify(again), states[cut - 1], `played back to step ${cut}`);
    assert.equal(r.snaps.length, g.snaps.slice(0, r.snaps.length).length);
  }
});

test('the staffs finish a game the person leaves unfinished', () => {
  const w = world(),
    game = thisWeek(w),
    m = E.liveMatch(w, game.id),
    g = new G.LiveFootballGame(m, [USER], E.matchNumbers(w, m));
  g.toss({ heads: true, pick: 'receive' });
  playAsPerson(g, (m, n) => n >= 8);
  const after = E.act(w, {
    type: 'footballLive',
    id: game.id,
    record: JSON.parse(JSON.stringify(g.record)),
  });
  assert.ok(after.season.games.find((x) => x.id === game.id).winner);
});

test('a record that could not have been played is refused', () => {
  const w = world(),
    id = thisWeek(w).id,
    act = (record) => () => E.act(w, { type: 'footballLive', id, record });
  const m = E.liveMatch(w, id),
    g = new G.LiveFootballGame(m, [USER], () => 0),
    // the call that loses the toss: the other captain defers and the person receives
    lose = { heads: !g.tossWon(true) };
  assert.throws(act({ toss: null, steps: [{ fly: 1 }] }), /not valid/);
  assert.throws(act({ toss: { heads: 'yes' }, steps: [] }), /not valid/);
  // a receiving team can't send out its kickoff unit or a running play, and a school can't call
  // two timeouts in one dead ball
  for (const call of ['kickoff', 'not-a-play'])
    assert.throws(
      act({ toss: lose, steps: [{ calls: { [USER]: call }, inputs: { [USER]: '' } }] }),
      /can't be called/,
    );
  assert.throws(act({ toss: lose, steps: [{ timeout: USER }, { timeout: USER }] }), /No timeout/);
  assert.throws(
    act({
      toss: lose,
      steps: [{ calls: { [USER]: 'return-middle' }, inputs: { [USER]: 'not base64!' } }],
    }),
    /not valid/,
  );
  // a call for the school across the field, or inputs for a school with no call
  assert.throws(
    act({ toss: lose, steps: [{ calls: { Nowhere: 'kickoff' }, inputs: { Nowhere: '' } }] }),
    /isn't on the field/,
  );
  assert.throws(
    act({ toss: lose, steps: [{ calls: { [USER]: 'return-middle' }, inputs: {} }] }),
    /not valid/,
  );
  // won the toss but made no choice
  assert.throws(act({ toss: { heads: g.tossWon(true) }, steps: [] }), /receive, kick or defer/);
  // a play from another system's book: the person's call sheet never offers it
  const k = E.liveMatch(w, id),
    them = k.home === USER ? k.away : k.home,
    plays = new Set(P.playsFor(k.teams[USER].plan.offense).map((p) => p.id)),
    calls = new Set(P.callsFor(k.teams[USER].plan.defense).map((c) => c.id)),
    ours = [...plays].find((x) => P.livePlay(x)),
    outside = P.FOOTBALL_PLAYS.map((p) => p.id).find((x) => !plays.has(x) && P.livePlay(x)),
    ourCall = [...calls].find((x) => P.liveCall(x)),
    notOurs = P.FOOTBALL_DEFENSE.map((c) => c.id).find((x) => !calls.has(x) && P.liveCall(x));
  assert.ok(ours && outside && ourCall && notOurs);
  Object.assign(k, { phase: 'scrimmage', possession: USER });
  assert.ok(G.callFits(k, true, ours));
  assert.ok(!G.callFits(k, true, outside));
  Object.assign(k, { possession: them });
  const facing = P.playsFor(k.teams[them].plan.offense).find((p) => P.livePlay(p.id)).id;
  assert.ok(G.callFits(k, false, ourCall, facing));
  assert.ok(!G.callFits(k, false, notOurs, facing));
  // and a game with steps but no toss
  assert.throws(act({ toss: null, steps: [{ timeout: USER }] }), /not valid/);
  // a league takes the record as a member's own action
  assert.ok(L.MEMBER_ACTIONS.has('footballLive'));
});

/** The ball's holder and the three defenders nearest him: each one's gap, move, the man on him
 *  and that man's gap to the holder, his next strike and his last rush moves. */
function held30(e) {
  const s = e.s,
    h = s.players[s.ball.holder >= 0 ? s.ball.holder : s.qbSlot],
    gap = (a, b) => (Math.hypot(a.x - b.x, a.z - b.z) - a.radius - b.radius).toFixed(2);
  const near = s.players
    .filter((d) => d.side !== h.side)
    .sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z))
    .slice(0, 3);
  return (
    `; at ${((s.tick - s.snap) / 60).toFixed(0)} s ${h.position} depth ${((h.x - s.los) * s.attack).toFixed(1)} ${h.position} ${h.move} ball ${s.ball.state} read ${s.read} v ${Math.hypot(h.vx, h.vz).toFixed(1)} bal ${h.balance.toFixed(2)}: ` +
    near
      .map((d) => {
        const b = e.blockOf(d) ? s.players[e.engaged(d)] : null;
        const odds = b
          ? FC.RUSH_MOVES.map((m) => {
              const by = e.moveGets(d, b, m, e.blockOf(d)).by,
                sh = FC.rushShare(m, d, e.sk(d, 'passRush'), b, e.sk(b, 'passBlock'), {
                  ...e.rushSpot,
                  tried: FC.triedOf(d.rushes, m),
                });
              return `${m} ${sh.toFixed(3)}x${by.toFixed(2)}`;
            }).join(',')
          : '';
        return `${odds} ${d.position} gap ${gap(d, h)} arm ${d.arm.toFixed(2)} ${d.move} reads ${d.reads} around ${d.around.toFixed(2)} strike in ${d.shedAt - s.tick} rushes ${d.rushes.length}:${d.rushes.slice(-3)} fresh ${d.energy.toFixed(2)} on ${b ? `${b.position} gap ${gap(b, h)} ${b.move} fresh ${b.energy.toFixed(2)} bal ${b.balance.toFixed(2)}` : '-'}`;
      })
      .join(' | ')
  );
}

/** How many snaps the held-stick game plays. */
const STICK_SNAPS = 24;
test('a game held on the stick fits the league and plays back the same', () => {
  const w = world(),
    game = thisWeek(w),
    m = E.liveMatch(w, game.id),
    g = new G.LiveFootballGame(m, [USER], E.matchNumbers(w, m)),
    r = E.seeded('analog');
  g.toss({ heads: true, pick: g.tossWon(true) ? 'receive' : undefined });
  // (a stick held on a dozen snaps on each side: a whole game isn't needed to see a held stick
  // never freezes a snap, nor to play its record back)
  let longest = 0,
    snaps = 0;
  while (m.phase !== 'final' && snaps < STICK_SNAPS) {
    if (g.endPeriod()) continue;
    const ready = g.prepare(),
      { offense } = g.sides();
    g.play({ [USER]: offense === USER ? g.staffOffense() : g.staffDefense(ready.offense) });
    let n = 0,
      held = 0;
    const events = [];
    let snapAt = -1,
      stood = '';
    // an analog stick never sits still: it changes every live tick; the buttons now and then
    for (; !g.engine.result; n++) {
      const live = g.engine.now.phase === 'live';
      if (n % 15 === 0) held = r() < 0.3 ? 1 << Math.floor(r() * 8) : 0;
      const out = g.step([
        {
          tick: g.nextTick,
          side: USER,
          sx: live ? Math.round(r() * 200 - 100) : 0,
          sz: live ? Math.round(r() * 200 - 100) : 0,
          mx: 0,
          mz: 0,
          held,
          pick: -1,
          call: '',
        },
      ]);
      events.push(...out.events);
      if (snapAt < 0 && out.events.some((x) => x.t === 'snap')) snapAt = n;
      // (a ball held half a minute: how the passer and the men nearest him stand, for the line)
      if (snapAt >= 0 && [600, 1200, 1800].includes(n - snapAt)) stood += held30(g.engine);
    }
    // (the ball held from the snap: the huddle and the play clock before it are nobody's)
    longest = Math.max(longest, snapAt < 0 ? 0 : n - snapAt);
    const rec = g.snap;
    g.finish(g.flag ? true : undefined);
    // the game's play-by-play as it plays (`football-readout`): each snap's ticks and whose stick
    readout.live(
      'football-real',
      snaps++,
      rec.event,
      events,
      [
        `${n} ticks (${snapAt < 0 ? 0 : n - snapAt} from the snap), the stick on ${offense === USER ? 'offense' : 'defense'}${stood}`,
      ],
      g.engine,
    );
  }
  // protection wears down: nobody holds the ball for a minute
  assert.ok(longest < 3000, `the longest snap ran ${longest} ticks from the snap`);
  const sent = JSON.stringify({ type: 'footballLive', id: game.id, record: g.record });
  // (a long game runs about 200 snaps: its record at this one's size a snap, 250 of them, fits)
  assert.ok((sent.length / snaps) * 250 < 1800000, `the record is ${sent.length} bytes`);
  const again = E.liveMatch(w, game.id);
  // the record ends at the last snap; a period that ran out on it ends the game
  const back = G.replayGame(again, JSON.parse(sent).record, [USER], E.matchNumbers(w, again));
  if (m.phase === 'final') back.endPeriod();
  assert.equal(JSON.stringify(again), JSON.stringify(m));
});

test('late in a game the staffs use their timeouts; a person calls their own', () => {
  const w = world(),
    m = E.liveMatch(w, thisWeek(w).id),
    them = m.home === USER ? m.away : m.home;
  Object.assign(m, {
    phase: 'scrimmage',
    quarter: 4,
    clock: 90,
    clockRunning: true,
    possession: USER,
    homeScore: m.home === USER ? 21 : 14,
    awayScore: m.home === USER ? 14 : 21,
  });
  const g = new G.LiveFootballGame(m, [USER], () => 0);
  g.prepare();
  assert.equal(m.timeouts[them], 2, 'the trailing defense stops the clock');
  assert.equal(m.timeouts[USER], 3);
  assert.equal(m.clockRunning, false);
  // the person on offense, ahead: no staff timeout for them, ever
  Object.assign(m, { possession: them, clockRunning: true, clock: 30 });
  const h = new G.LiveFootballGame(m, [USER], () => 0);
  h.prepare();
  assert.equal(m.timeouts[USER], 3, "the person's timeouts are theirs to call");
});

test("a league member's live game counts in the turn with the score their device showed", () => {
  const humans = [USER, 'Texas'],
    base = L.startLeague(world(), 'lg-live', humans),
    game = base.season.games.find(
      (g) =>
        g.week === base.week &&
        [g.home, g.away].includes('Texas') &&
        !humans.includes(g.home === 'Texas' ? g.away : g.home),
    );
  assert.ok(game, 'Texas plays a CPU school this week');
  // on Texas's device
  const view = L.memberView(base, 'Texas'),
    m = E.liveMatch(view, game.id),
    g = new G.LiveFootballGame(m, ['Texas'], E.matchNumbers(view, m));
  g.toss({ heads: true, pick: g.tossWon(true) ? 'kick' : undefined });
  playAsPerson(g, (m, n) => n >= 25, undefined, 'Texas');
  g.sim('end');
  const action = {
    type: 'footballLive',
    id: game.id,
    record: JSON.parse(JSON.stringify(g.record)),
  };
  const local = L.viewAct(view, action).season.games.find((x) => x.id === game.id);
  assert.equal(local.homeScore, m.homeScore);
  // the turn replays it from the shared world
  const { world: after, skipped } = L.leagueStep(base, [{ school: 'Texas', action }], humans);
  assert.deepEqual(skipped, []);
  const official = after.season.games.find((x) => x.id === game.id);
  assert.equal(official.homeScore, m.homeScore);
  assert.equal(official.awayScore, m.awayScore);
});

test('a game between two league members is played online between them and counts once', () => {
  const base = L.startLeague(world(), 'lg-members', [USER, 'Texas']),
    game = base.season.games.find((g) => g.week === base.week && [g.home, g.away].includes(USER));
  const other = game.home === USER ? game.away : game.home,
    humans = [USER, other],
    w = L.startLeague(world(), 'lg-members-2', humans),
    g = w.season.games.find((x) => x.id === game.id),
    record = { toss: { heads: true, pick: 'receive' }, steps: [{ sim: 'end' }] };
  assert.ok(g && [g.home, g.away].includes(other));
  // never alone on one device
  assert.throws(
    () => L.guardMemberAction(w, USER, { type: 'footballLive', id: game.id, record }),
    /played online against each other/,
  );
  // the home device builds the start from the shared world: the same game whoever builds it
  const start = E.versusStart(w, g.home, { sport: 'football', id: game.id });
  assert.equal(
    JSON.stringify(start),
    JSON.stringify(E.versusStart(w, g.away, { sport: 'football', id: game.id })),
  );
  // both members send the game; the first copy counts
  const action = { type: 'footballVersus', id: game.id, record },
    { world: after, skipped } = L.leagueStep(
      w,
      [
        { school: USER, action },
        { school: other, action: structuredClone(action) },
      ],
      humans,
    );
  assert.deepEqual(skipped, []);
  const m = structuredClone(start.match);
  G.finishGame(m, record, [g.home, g.away], (id) => start.numbers[id] ?? 0);
  const official = after.season.games.find((x) => x.id === game.id);
  assert.equal(official.homeScore, m.homeScore);
  assert.equal(official.awayScore, m.awayScore);
  // and a game against a CPU school is never an online one
  const cpu = w.season.games.find(
    (x) =>
      x.week === w.week + 1 && [x.home, x.away].includes(USER) && ![x.home, x.away].includes(other),
  );
  if (cpu)
    assert.throws(
      () => L.guardMemberAction(w, USER, { type: 'footballVersus', id: cpu.id, record }),
      /between two league members/,
    );
});

test('a saved football depth chart starts the chosen players and spells them in order in live and sim snaps', () => {
  const original = world(),
    game = thisWeek(original),
    backs = E.roster(original, USER)
      .filter((p) => p.position === 'RB' && !p.redshirt)
      .sort((a, b) => a.ability - b.ability),
    depth = backs.map((p) => p.id);
  assert.ok(backs.length >= 3 && backs[0].ability < backs.at(-1).ability);
  const w = E.act(original, { type: 'setFootballDepth', position: 'RB', ids: depth }),
    calls = { offense: 'gun-doubles--stick', defense: 'over--cover-1' },
    F = require(path.resolve(dir, 'football.js'));
  for (const resting of [0, 1, 2]) {
    const expected = depth[resting],
      match = E.liveMatch(w, game.id);
    match.phase = 'scrimmage';
    match.possession = USER;
    for (const id of depth.slice(0, resting)) match.energy[id] = 0.2;
    const sim = structuredClone(match);
    const g = new G.LiveFootballGame(match, [USER], E.matchNumbers(w, match));
    const lineup = g.setup(calls).lineups[USER];
    assert.deepEqual(
      lineup.filter((p) => p.athlete.position === 'RB').map((p) => p.athlete.id),
      [expected],
    );
    assert.equal(
      g.personnelLineup(USER, 'offense').find((s) => s.alignment.position === 'RB').athlete.id,
      expected,
    );
    F.stepMatch(sim, { offense: calls.offense });
    assert.deepEqual(
      sim.personnel[USER].filter((id) => depth.includes(id)),
      [expected],
    );
  }
});

test('manual football personnel survives a snap, the next formation and record replay', () => {
  const w = world(),
    id = thisWeek(w).id,
    m = E.liveMatch(w, id),
    numbers = E.matchNumbers(w, m),
    g = new G.LiveFootballGame(m, [USER], numbers);
  const base = g.personnelLineup(USER, 'offense'),
    qb = base.find((s) => s.alignment.position === 'QB'),
    reserve = m.teams[USER].players.find((p) => p.position === 'QB' && p.id !== qb.athlete.id);
  const pick = { school: USER, unit: 'offense', spot: qb.spot, player: reserve.id };
  assert.equal(g.setPersonnel({ ...pick, school: m.away === USER ? m.home : m.away }), false);
  assert.equal(
    g.setPersonnel({ ...pick, player: base.find((s) => s.alignment.position === 'WR').athlete.id }),
    false,
  );
  m.ejected.push(reserve.id);
  assert.equal(g.setPersonnel(pick), false);
  m.ejected.pop();
  g.toss(g.tossPicker(true) ? { heads: true, pick: 'receive' } : { heads: true });
  const ready = g.prepare(),
    kickoff = g.play({ [USER]: g.staffDefense(ready.offense) });
  const before = structuredClone(kickoff.lineups);
  assert.equal(g.setPersonnel(pick), true);
  assert.deepEqual(kickoff.lineups, before);
  while (!g.engine.result) g.step([]);
  g.finish();
  assert.deepEqual(g.record.steps.at(-1), { personnel: pick });
  const calls = { offense: 'gun-doubles--stick', defense: 'over--cover-1' };
  const next = g.setup(calls, { kind: 'scrimmage' });
  assert.equal(next.offense, USER);
  const players = next.lineups[USER];
  assert.equal(players.find((s) => s.spot === qb.spot).athlete.id, reserve.id);
  assert.equal(new Set(players.map((s) => s.athlete.id)).size, 11);
  const tackle = players.find((s) => s.athlete.position === 'OL');
  const backup = m.teams[USER].players.find(
    (p) => p.position === 'OL' && !players.some((s) => s.athlete.id === p.id),
  );
  assert.equal(g.setPersonnel({ ...pick, spot: tackle.spot, player: backup.id }), true);
  const changed = g.setup(calls, { kind: 'scrimmage' }).lineups[USER];
  assert.deepEqual(
    changed.map((s) => s.athlete.id),
    players.map((s) => (s === tackle ? backup.id : s.athlete.id)),
  );
  const replay = G.replayGame(
    E.liveMatch(w, id),
    JSON.parse(JSON.stringify(g.record)),
    [USER],
    numbers,
  );
  assert.deepEqual(replay.setup(calls, { kind: 'scrimmage' }).lineups[USER], changed);
});
