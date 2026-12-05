const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const build = require('./dynasty-build.cjs');
const lib = (name) => require(path.resolve(build(), name + '.js'));
const E = lib('engine');
const { HAND_TO_STAFF } = lib('live/core');
const { rest } = lib('live/tape');

test('basketball hands off at the opening tip and reclaims control at a dead ball', () => {
  const { HoopsGame } = lib('live/hoops-game');
  const { HoopsLive } = lib('live/hoops-engine');
  const { Tape, replay } = lib('live/hoops-record');
  const { sampleTeam } = lib('live/sample');
  const options = {
    home: sampleTeam('Home', 76),
    away: sampleTeam('Away', 74),
    neutral: false,
    seed: 'autopilot-hoops',
    people: ['Home'],
  };
  const game = new HoopsGame(options);
  const tape = new Tape('Home');
  const engine = new HoopsLive();
  const play = (setup, handoff) => {
    if (handoff) {
      game.setAutopilot('Home', true);
      game.setAutopilot('Home', false);
      assert.equal(game.autopilot, true, 'control cannot return during a stretch');
    }
    for (let k = 0; k < 7200 && !engine.result; k++) {
      const input = rest(engine.now.tick + 1, 'Home');
      if (k === 0 && handoff) input.cmd = HAND_TO_STAFF;
      engine.step(handoff ? [tape.take(input)] : []);
      assert.equal(
        engine.now.players.some((p) => p.controlled),
        false,
      );
    }
    assert.ok(engine.result, 'staff completes the stretch');
    tape.close();
    game.apply(setup, engine.result);
  };

  const opening = game.begin();
  engine.start(opening);
  assert.ok(engine.now.players.some((p) => p.controlled));
  play(opening, true);
  const watch = game.begin();
  assert.deepEqual(watch.people, []);
  engine.start(watch);
  play(watch, false);

  const watching = replay(options, JSON.parse(JSON.stringify(tape.record(game))));
  assert.equal(watching.autopilot, true);
  game.setAutopilot('Home', false);
  const resumed = replay(options, JSON.parse(JSON.stringify(tape.record(game))));
  assert.equal(resumed.autopilot, false);
  assert.equal(resumed.stands, game.stands);
  assert.deepEqual(resumed.setup().people, ['Home']);
});

test('football staff handles a user kickoff, an entire snap, and replay after a return', () => {
  const FB = lib('football');
  const { LiveFootballGame, replayGame, validRecord } = lib('live/football-game');
  const user = 'Coral Gables';
  const world = build.worlds(E)({ name: 'Autopilot', user, seed: 'autopilot-football' });
  const match = () =>
    FB.startMatch(world, {
      id: 'autopilot',
      home: user,
      away: 'Florida',
      week: 1,
      kind: 'nonconference',
      winner: null,
    });
  const m = match();
  const numberOf = E.matchNumbers(world, m);
  const game = new LiveFootballGame(m, [user], numberOf);
  game.setAutopilot(user, true);
  assert.equal(validRecord(game.record), true, 'pregame switch can be saved before the toss');
  assert.equal(game.personOn(), null);
  game.setAutopilot(user, false);
  game.toss({ heads: game.tossWon(true), pick: 'defer', left: true });
  const kickoff = game.play({ [user]: FB.LIVE_UNITS.kickoff[0] });
  assert.equal(kickoff.offense, user);
  assert.ok(game.engine.now.kick, 'the player has the kick meter');
  game.setAutopilot(user, true);
  game.setAutopilot(user, false);
  assert.equal(game.autopilot, true, 'control cannot return during a snap');
  game.step([{ ...rest(game.nextTick, user), cmd: HAND_TO_STAFF }]);
  assert.equal(
    game.engine.now.players.some((p) => p.controlled),
    false,
  );
  assert.equal(game.engine.now.kick, null);
  game.playOut({ setup: kickoff, ticks: [] });
  game.finish();

  game.endPeriod();
  const watch = game.play();
  assert.deepEqual(watch.people, []);
  game.playOut({ setup: watch, ticks: [] });
  game.finish();
  game.setAutopilot(user, false);
  assert.equal(game.personOn(), user);

  game.endPeriod();
  game.prepare();
  game.setAutopilot(user, true);
  const fromCallSheet = game.play();
  assert.deepEqual(fromCallSheet.people, []);
  game.playOut({ setup: fromCallSheet, ticks: [] });
  game.finish();
  game.setAutopilot(user, false);

  const copy = match();
  const resumed = replayGame(copy, JSON.parse(JSON.stringify(game.record)), [user], numberOf);
  assert.equal(resumed.autopilot, false);
  assert.equal(resumed.personOn(), user);
  assert.deepEqual(copy.events, m.events);
  assert.equal(copy.clock, m.clock);
});

test('football Autopilot snaps a scrimmage play that was waiting for the user', () => {
  const { FootballLive } = lib('live/football-engine');
  const { sampleSnap } = lib('live/sample');
  const engine = new FootballLive();
  engine.start(sampleSnap('autopilot-scrimmage-snap', { people: ['Home'] }));

  for (let i = 0; i < 120 && !engine.now.ready; i++)
    engine.step([rest(engine.now.tick + 1, 'Home')]);
  assert.equal(engine.now.phase, 'set');
  assert.ok(engine.now.ready);

  engine.step([{ ...rest(engine.now.tick + 1, 'Home'), cmd: HAND_TO_STAFF }]);
  for (let i = 0; i < 180 && engine.now.phase === 'set'; i++) engine.step([]);
  assert.equal(engine.now.phase, 'live');
  assert.ok(engine.now.players.every((p) => !p.controlled));
});
