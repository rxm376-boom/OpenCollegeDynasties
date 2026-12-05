// The live engine core (docs/LIVE_GAME.md track 1): one basketball stretch played tick by tick on
// the shared core, the same on every run, rewindable, and ending in results the box score already
// reads, and the shared core's own checks. (Football's snaps are in live-football-engine.test.cjs.)
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  F = require(path.resolve(dir, 'live/football.js')),
  H = require(path.resolve(dir, 'live/hoops.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  T = require(path.resolve(dir, 'hoops/types.js'));

function play(engine, setup, most = 6000) {
  engine.start(setup);
  const frames = [engine.now],
    events = [];
  for (let n = 0; n < most && !engine.result; n++) {
    engine.step([]);
    frames.push(engine.now);
    events.push(...engine.events);
  }
  // a false start kills the snap before the ball moves: these tests are about the play, so the
  // down is run again on the next seed, as the game runs it again after the flag
  if (engine.result?.penalty?.foul === 'false-start')
    return play(engine, { ...setup, seed: setup.seed + '+' }, most);
  return { frames, events, result: engine.result };
}

for (const [sport, make, setup, moves] of [
  ['basketball', () => new HE.HoopsLive(), (s) => S.sampleStretch(s), H.HOOPS_MOVES],
]) {
  test(`${sport}: the same seed plays the same stretch, tick for tick`, () => {
    const a = play(make(), setup('same')),
      b = play(make(), setup('same'));
    assert.ok(a.result, 'the stretch ends');
    assert.deepEqual(b.frames, a.frames);
    assert.deepEqual(b.events, a.events);
    assert.deepEqual(b.result, a.result);
  });

  test(`${sport}: a rewind replays the same frames and the same event ids`, () => {
    const whole = play(make(), setup('rewind'));
    const e = make();
    e.start(setup('rewind'));
    const half = Math.floor(whole.frames.length / 2);
    for (let i = 1; i < half; i++) e.step([]);
    const saved = e.save();
    for (let i = 0; i < 25; i++) e.step([]);
    e.restore(saved);
    const after = [],
      events = [];
    while (!e.result) {
      e.step([]);
      after.push(e.now);
      events.push(...e.events);
    }
    assert.deepEqual(after, whole.frames.slice(half));
    assert.deepEqual(
      events,
      whole.events.filter((x) => x.tick > whole.frames[half - 1].tick),
    );
  });

  test(`${sport}: ticks never reset, and every move's cursor and markers follow its rules`, () => {
    const { frames } = play(make(), setup('moves'));
    frames.forEach((f, i) => i && assert.equal(f.tick, frames[i - 1].tick + 1));
    for (let i = 1; i < frames.length; i++)
      frames[i].players.forEach((p, slot) => {
        const was = frames[i - 1].players[slot],
          def = moves[p.move];
        assert.ok(def, `${p.move} is a move`);
        if (p.instance === was.instance) {
          assert.equal(p.move, was.move, 'a move only changes with a new instance');
          assert.ok(p.cursor >= was.cursor, `${p.move}: the cursor never runs back`);
        } else
          assert.ok(
            p.instance > was.instance && p.since === frames[i].tick,
            'a new move starts now',
          );
        if (def.kind !== 'loop')
          assert.ok(p.cursor <= def.ticks, `${p.move} stays inside its length`);
        // players never leave their own speed behind: no teleports
        const step = Math.hypot(p.x - was.x, p.z - was.z);
        assert.ok(step < 0.6, `slot ${slot} moved ${step.toFixed(2)} in one tick (${p.move})`);
      });
  });

  test(`${sport}: the ball sits exactly at its anchor while held, and changes segment on every change of hands`, () => {
    const { frames } = play(make(), setup('ball'));
    for (let i = 1; i < frames.length; i++) {
      const b = frames[i].ball,
        a = frames[i - 1].ball;
      if (a.holder !== b.holder)
        assert.ok(b.segment > a.segment, `tick ${frames[i].tick}: ${a.state} to ${b.state}`);
      if (b.holder >= 0 && b.state === 'held') {
        // (in his hands: by his body, or out where his move puts them, a dive's at full
        // stretch, for the tallest man)
        const p = frames[i].players[b.holder],
          r = moves[p.move]?.reach?.[0],
          out = r ? (Math.hypot(r.at[0], r.at[2]) + r.radius) * 1.15 : 0;
        assert.ok(
          Math.hypot(b.x - p.x, b.z - p.z) < Math.max(1.2, out),
          `tick ${frames[i].tick}: the ball is in his hands (${p.move})`,
        );
      }
    }
  });
}

test('basketball: a stretch ends at a dead ball with credits the box score reads', () => {
  for (let i = 0; i < 10; i++) {
    const setup = S.sampleStretch('st' + i),
      { events, result } = play(new HE.HoopsLive(), setup);
    assert.ok(result, 'the stretch ends');
    const points = {};
    for (const [id, slot, n] of result.credits)
      if (slot === T.PTS) points[id] = (points[id] || 0) + n;
    const scored = (team) =>
      setup.lineups[team].reduce((n, l) => n + (points[l.player.id] || 0), 0);
    for (const team of ['Home', 'Away'])
      assert.equal(
        result.after.score[team],
        setup.score[team] + scored(team),
        team + ' scores what it was credited',
      );
    assert.ok(
      events.some((e) => e.t === 'pass'),
      'the ball moves',
    );
    assert.ok(result.next, 'the next restart is named');
  }
});

test('basketball: the clock keeps running after a made basket, except in the last minute', () => {
  assert.equal(HE.clockRunsOnRestart('after-make', 1, 600), true);
  assert.equal(HE.clockRunsOnRestart('after-make', 2, 300), true);
  assert.equal(HE.clockRunsOnRestart('after-make', 2, 59), false);
  assert.equal(HE.clockRunsOnRestart('after-make', 3, 40), false);
  assert.equal(HE.clockRunsOnRestart('inbound-side', 1, 600), false);
  assert.equal(HE.clockRunsOnRestart('free-throw', 1, 600), false);
  // in play: a mid-game make leaves the clock running through the dead ball and the next inbound
  for (const [clock, period, runs] of [
    [900, 1, true],
    [50, 2, false],
  ]) {
    // (the first of up to 30 stretches that ends on a make, played one at a time)
    let made = null;
    for (let i = 0; i < 30 && !made; i++) {
      const p = play(new HE.HoopsLive(), S.sampleStretch('mk' + i, { clock, period }));
      if (p.result.next?.restart === 'after-make') made = p;
    }
    assert.ok(made, 'some stretch ends on a make');
    const at = made.events.find((e) => e.t === 'make').tick,
      after = made.frames.filter((f) => f.tick > at);
    assert.equal(
      after[after.length - 1].clock < after[0].clock,
      runs,
      `period ${period}, ${clock}s`,
    );
    const next = new HE.HoopsLive();
    next.start({
      ...S.sampleStretch('next', {
        clock: made.result.after.clock,
        clockRuns: made.result.after.clockRuns,
        period,
      }),
      from: made.result.last,
    });
    const c0 = next.now.clock;
    for (let i = 0; i < 20; i++) next.step([]);
    assert.equal(next.now.clock < c0, runs, 'the inbound after the make');
  }
});

// ---------------------------------------------------------------------------------------------
// People at the controls: inputs, picks, rewinds and the rules that run for everyone

const R = require(path.resolve(dir, 'live/run.js'));

/** Plays a stretch with a person's inputs: `at(tick, frame)` gives the inputs for each tick. */
function drive(engine, setup, at, most = 12000) {
  engine.start(setup);
  const frames = [engine.now],
    events = [];
  for (let n = 0; n < most && !engine.result; n++) {
    engine.step(at(engine.now.tick + 1, engine.now));
    frames.push(engine.now);
    events.push(...engine.events);
  }
  return { frames, events, result: engine.result };
}
const input = (side, tick, o = {}) => ({ tick, side, sx: 0, sz: 0, held: 0, pick: -1, ...o });
/** Frame lists compared one frame at a time, so a difference reads short. */
function same(a, b, what = 'frames') {
  assert.equal(a.length, b.length, what + ': as many');
  a.forEach((x, i) => assert.deepEqual(x, b[i], `${what} ${i}`));
}
const controlled = (f) => f.players.filter((p) => p.controlled).map((p) => p.slot);
/** A busy person: the stick swings around and buttons come and go, the same every run. */
const busy = (side, buttons) => (tick) => [
  input(side, tick, {
    sx: ((tick * 37) % 201) - 100,
    sz: ((tick * 53) % 201) - 100,
    held: tick % 23 < 4 ? buttons : 0,
  }),
];

test('basketball: a person on offense starts with the man coming to get the inbound, and control goes with the ball', () => {
  for (let i = 0; i < 4; i++) {
    const { frames, events, result } = drive(
      new HE.HoopsLive(),
      S.sampleStretch('ho' + i, { people: ['Home'] }),
      // (his inbounder throws it in when he presses pass: with idle help off nobody throws for
      // him)
      (tick) => [input('Home', tick, { held: tick % 40 < 2 ? H.HOOPS_BUTTON.pass : 0 })],
    );
    assert.ok(result, 'the stretch ends');
    assert.ok(
      events.some((e) => e.t === 'pass'),
      'the ball is inbounded',
    );
    for (const f of frames.slice(1)) {
      const mine = controlled(f);
      assert.equal(mine.length, 1);
      assert.ok(mine[0] < 5, 'one of his own');
      if (f.ball.controller >= 0 && f.ball.controller < 5)
        assert.deepEqual(mine, [f.ball.controller], 'the man with the ball');
    }
  }
});

test('basketball: a pick on defense sticks until the ball changes hands', () => {
  const { frames, result } = drive(
    new HE.HoopsLive(),
    S.sampleStretch('hd', { people: ['Away'] }),
    (tick) => [input('Away', tick, { pick: tick === 20 ? 9 : tick === 30 ? 0 : -1 })],
  );
  assert.ok(result);
  const flip = frames.findIndex((f) => f.ball.controller >= 5);
  for (const f of frames.slice(0, flip < 0 ? frames.length : flip))
    if (f.tick >= 20) assert.deepEqual(controlled(f), [9], `tick ${f.tick}`);
});

for (const [sport, make, setup, side, buttons] of [
  [
    'basketball',
    () => new HE.HoopsLive(),
    (s) => S.sampleStretch(s, { people: ['Home', 'Away'] }),
    'Home',
    H.HOOPS_BUTTON.pass | H.HOOPS_BUTTON.shoot,
  ],
]) {
  const both = (tick) =>
    [...busy(side, buttons)(tick), ...busy('Away', buttons)(tick + 7)].map((x, i) =>
      i ? { ...x, tick } : x,
    );

  test(`${sport}: a save restored into a fresh engine plays on exactly, and a rollback with other inputs replays exactly`, () => {
    const whole = drive(make(), setup('fresh'), both);
    assert.ok(whole.result, 'the stretch ends');
    const half = Math.floor(whole.frames.length / 2);
    const a = make();
    a.start(setup('fresh'));
    for (let i = 1; i < half; i++) a.step(both(a.now.tick + 1));
    const saved = a.save();
    // a rollback: other inputs for a while, then back
    for (let i = 0; i < 30 && !a.result; i++)
      a.step([input(side, a.now.tick + 1, { sx: 100, held: buttons })]);
    for (const e of [a, make()]) {
      e.restore(saved);
      const frames = [],
        events = [];
      while (!e.result && frames.length < 20000) {
        e.step(both(e.now.tick + 1));
        frames.push(e.now);
        events.push(...e.events);
      }
      same(frames, whole.frames.slice(half));
      same(
        events,
        whole.events.filter((x) => x.tick > whole.frames[half - 1].tick),
        'events',
      );
      assert.deepEqual(e.result, whole.result);
    }
  });

  test(`${sport}: bad input is cleaned up the same way on every device`, () => {
    const clean = drive(make(), setup('dirty'), (tick) => [
      input(side, tick, { sx: 100, sz: 0, held: buttons & 3 }),
    ]);
    const dirty = drive(make(), setup('dirty'), (tick) => [
      input(side, tick + 1, { sx: -100, held: 0xffffff }),
      { tick, side, sx: 1e9, sz: -Infinity, held: (buttons & 3) + 0.7, pick: 2.5 },
      input('Nobody', tick, { sx: NaN }),
      null,
    ]);
    same(dirty.frames, clean.frames);
    for (const f of dirty.frames)
      for (const p of f.players) assert.ok(Number.isFinite(p.x + p.z + p.y), 'no broken numbers');
  });
}

test('the shared core: a press is found against the tick before, every tick', () => {
  const pads = [R.pad('Home', 0, -1)],
    read = (tick, held) =>
      R.readPads(pads, tick, [input('Home', tick, { held })], 0b111, () => true);
  read(1, 0b001);
  assert.equal(pads[0].pressed, 0b001);
  read(2, 0b001);
  assert.equal(pads[0].pressed, 0, 'held, not pressed again');
  read(3, 0b011);
  assert.equal(pads[0].pressed, 0b010);
  R.readPads(pads, 4, [], 0b111, () => true);
  assert.equal(pads[0].held, 0, 'no input holds nothing down');
  read(5, 0b001);
  assert.equal(pads[0].pressed, 0b001, 'a press after letting go');
});

test('the shared core: only a free move can be left, unless contact breaks it', () => {
  const defs = F.MOVES,
    m = R.mover(
      'a',
      0,
      1,
      { height: 2, radius: 0.4, mass: 200, top: 9, accel: 9, turn: 9 },
      0,
      0,
      0,
      'idle',
      0,
    );
  assert.equal(R.start(m, defs, 'snap', 1), true);
  for (let t = 2; t < 5; t++) R.advance(m, defs, t, 10);
  assert.equal(R.start(m, defs, 'block-engage', 5), false, 'mid-snap');
  assert.equal(m.move, 'snap');
  assert.equal(R.start(m, defs, 'tackled-front', 5, { force: true }), true, 'contact');
});

test('basketball: restart spots map both ways, and the inbounder stands outside the nearest line', () => {
  const e = new HE.HoopsLive();
  e.start(S.sampleStretch('spots'));
  for (const team of ['Home', 'Away'])
    for (const [x, z] of [
      [10, 7.62],
      [-14.325, 3],
      [5, -7.62],
    ]) {
      const at = e.spotFor(team, x, z),
        [cx, cz] = e.court(team, at.x, at.z);
      assert.ok(Math.abs(cx - x) < 1e-9 && Math.abs(cz - z) < 1e-9, `${team} ${x},${z}`);
    }
  e.s.u.restart = 'inbound-side';
  e.s.u.at = e.spotFor('Home', 10, 7.62);
  const [ix, iz] = e.inboundSpot();
  assert.ok(Math.abs(ix - 10) < 1e-9 && iz > H.COURT.h / 2, 'over the sideline where it went out');
});

test('basketball: whether the clock runs through a make is decided at the make', () => {
  let seen = 0;
  for (let i = 0; i < 40; i++) {
    const { frames, events, result } = play(
      new HE.HoopsLive(),
      S.sampleStretch('cm' + i, { period: 2, clock: 72 }),
    );
    if (result.next?.restart !== 'after-make') continue;
    const make = events.find((e) => e.t === 'make'),
      at = frames.find((f) => f.tick === make.tick).clock;
    assert.equal(result.after.clockRuns, at >= 60, `made with ${at.toFixed(2)} left`);
    seen++;
  }
  assert.ok(seen > 0, 'some stretch ends on a make');
});

test('basketball: jumps leave the ground, hands only take a ball in reach, and a held ball never jumps', () => {
  let lift = 0;
  for (const [make, setup, n] of [[() => new HE.HoopsLive(), (s) => S.sampleStretch(s), 20]])
    for (let i = 0; i < n; i++) {
      const { frames } = play(make(), setup('lift' + i), 20000);
      for (let k = 1; k < frames.length; k++) {
        const a = frames[k - 1].ball,
          b = frames[k].ball,
          d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        for (const p of frames[k].players) {
          lift = Math.max(lift, p.y);
          assert.ok(p.y >= 0 && p.y < 1.5, 'a jump, not a flight');
        }
        if (a.holder < 0 && b.holder >= 0 && a.state !== 'dead')
          assert.ok(d < 1, `tick ${frames[k].tick}: the ball came ${d.toFixed(2)} to the hands`);
        if (a.holder >= 0 && b.holder === a.holder && b.segment === a.segment) {
          const h = frames[k].players[b.holder],
            was = frames[k - 1].players[b.holder],
            own = d - Math.hypot(h.x - was.x, h.z - was.z, h.y - was.y);
          assert.ok(
            own < 0.5,
            `tick ${frames[k].tick}: the held ball moved ${own.toFixed(2)} (${h.move})`,
          );
        }
      }
    }
  assert.ok(lift > 0.05, 'somebody leaves the ground');
});
