// The live football engine on the shared core (docs/LIVE_GAME.md track 1): one snap played tick
// by tick, the same on every run, rewindable, and ending in results the box score already reads.
// (Basketball's stretches and the shared core's own checks are in live-engine.test.cjs.)
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const FE = require(path.resolve(dir, 'live/football-engine.js')),
  F = require(path.resolve(dir, 'live/football.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  K = require(path.resolve(dir, 'live/run.js')),
  ST = require(path.resolve(dir, 'statistics.js'));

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
  ['football', () => new FE.FootballLive(), (s) => S.sampleSnap(s), F.MOVES],
  [
    'football pass',
    () => new FE.FootballLive(),
    (s) => S.sampleSnap(s, { offensePlay: 'gun-doubles--stick', defensePlay: 'over--cover-1' }),
    F.MOVES,
  ],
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

test('football: inside zone hands off at the mesh and ends in the play event the ratings sim writes', () => {
  const plays = Array.from({ length: 12 }, (_, i) =>
    play(new FE.FootballLive(), S.sampleSnap('iz' + i)),
  );
  for (const { frames, events, result } of plays) {
    const handoff = events.find((e) => e.t === 'handoff');
    assert.ok(handoff, 'the quarterback gives the ball');
    const f = frames.find((x) => x.tick === handoff.tick);
    assert.equal(f.players[handoff.from].move, 'handoff-give');
    assert.equal(f.players[handoff.to].move, 'handoff-take');
    assert.equal(f.ball.holder, handoff.to, 'holder, controller and anchor change together');
    assert.equal(f.ball.controller, handoff.to);
    const e = result.event;
    assert.equal(e.type, 'run');
    const credit = (k) =>
      e.credits.filter((c) => c[2] === ST.STAT_KEYS.indexOf(k)).reduce((n, c) => n + c[3], 0);
    assert.equal(credit('rushAttempts'), 1);
    assert.equal(credit('rushYards'), e.gain);
    // the next snap's spot, from the side that has the ball then (a fumble the defense falls on
    // turns it over where it ended)
    const end = e.gain + e.spot >= 100 ? 97 : e.spot + e.gain;
    assert.equal(e.afterSpot, e.afterPossession === e.offense ? end : 100 - end);
    assert.ok(result.seconds > 1 && result.seconds < 30);
    // the carrier is down where the whistle says, by a tackle, the sideline or the goal line,
    // or diving for the marker
    assert.ok(
      events.some(
        (x) =>
          ['tackle', 'big-hit', 'touchdown', 'out-of-bounds'].includes(x.t) ||
          (x.t === 'carrier-move' && x.move === 'dive-forward'),
      ),
    );
  }
  assert.ok(
    plays.some((p) => p.events.some((x) => x.t === 'block')),
    'blockers get on defenders',
  );
});

// ---------------------------------------------------------------------------------------------
// People at the controls: inputs, picks, rewinds and the rules that run for everyone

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

test('football: a person on offense starts at quarterback, the mesh still happens, and control goes with the ball', () => {
  for (let i = 0; i < 6; i++) {
    const { frames, events, result } = drive(
      new FE.FootballLive(),
      S.sampleSnap('po' + i, { people: ['Home'] }),
      // the person snaps it once the offense is set
      (tick) => [input('Home', tick, { held: tick === 60 ? F.BUTTON.action : 0 })],
    );
    assert.ok(result, 'the snap ends');
    const handoff = events.find((e) => e.t === 'handoff');
    assert.ok(handoff, 'the quarterback still gives the ball under control');
    assert.deepEqual(controlled(frames[1]), [handoff.from]);
    // control stays on the man with the ball: the back, or a teammate who falls on his fumble
    let has = handoff.to;
    for (const f of frames.filter((x) => x.tick > handoff.tick)) {
      if (f.ball.holder >= 0 && f.ball.holder < 11) has = f.ball.holder;
      assert.deepEqual(controlled(f), [has], 'the person has the man with the ball');
    }
  }
});

test('football: a pick on defense sticks, and a pick on the other side is ignored', () => {
  const { frames, result } = drive(
    new FE.FootballLive(),
    S.sampleSnap('pd', { people: ['Away'] }),
    (tick) => [input('Away', tick, { pick: tick === 60 ? 21 : tick === 90 ? 3 : -1 })],
  );
  assert.ok(result);
  const first = controlled(frames[1]);
  assert.equal(first.length, 1);
  assert.ok(first[0] >= 11, 'a defender');
  for (const f of frames)
    assert.deepEqual(controlled(f), f.tick < 60 ? first : [21], `tick ${f.tick}`);
});

test('football: a carrier run back out of his own end zone is a safety', () => {
  const { events, result } = drive(
    new FE.FootballLive(),
    S.sampleSnap('sf', { people: ['Home'], spot: 3 }),
    (tick, f) => [
      input(
        'Home',
        tick,
        f.ball.holder >= 1 && f.ball.holder !== 7 && f.phase === 'live'
          ? { sx: -100, held: F.BUTTON.sprint }
          : { held: tick === 60 ? F.BUTTON.action : 0 },
      ),
    ],
  );
  const e = result.event;
  assert.ok(events.some((x) => x.t === 'safety'));
  assert.equal(e.awayScore, 2);
  assert.equal(e.gain, -3);
  assert.equal(e.afterPossession, 'Away');
  assert.match(e.text, /Safety\./);
});

test('football: a snap nobody catches lies on the ground until somebody falls on it', () => {
  for (let i = 0; i < 4; i++) {
    const e = new FE.FootballLive();
    e.start(S.sampleSnap('fum' + i));
    const qb = e.s.players.find((p) => p.side === 0 && p.spot === 'QB');
    let moved = false;
    while (!e.result) {
      e.step([]);
      // the snap is in the air: the quarterback's hands are no longer where it goes
      if (!moved && e.now.ball.state === 'snap') {
        qb.x -= 3 * e.s.attack;
        moved = true;
      }
    }
    const ev = e.result.event;
    assert.equal(ev.type, 'run');
    assert.ok(
      ev.credits.some((c) => c[2] === ST.STAT_KEYS.indexOf('fumbles')) ||
        /recovers its fumble|Fumble recovered|out of bounds/.test(ev.text) ||
        ev.credits.some((c) => c[0] === qb.id),
      ev.text,
    );
  }
});

test('football: a nose tackle head up on the center never freezes the snap', () => {
  for (let i = 0; i < 12; i++) {
    const e = new FE.FootballLive();
    e.start(S.sampleSnap('nt' + i));
    // the defensive lineman nearest the ball moves head up on the center
    const s = e.s,
      c = s.players.find((p) => p.side === 0 && p.spot === 'C'),
      off = (p) => Math.abs(p.x - c.x) + Math.abs(p.z - c.z),
      nose = s.players.filter((p) => p.side === 1).reduce((a, b) => (off(b) < off(a) ? b : a));
    nose.x = s.los + s.attack * 0.7;
    nose.z = c.z;
    nose.origin = [nose.x, nose.z, nose.facing];
    for (let n = 0; n < 3000 && !e.result; n++) e.step([]);
    assert.ok(e.result, 'the snap ends');
  }
});

for (const [sport, make, setup, side, buttons] of [
  [
    'football',
    () => new FE.FootballLive(),
    (s) => S.sampleSnap(s, { people: ['Home', 'Away'] }),
    'Home',
    F.BUTTON.juke | F.BUTTON.action,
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

test('football: jumps leave the ground, hands only take a ball in reach, and a held ball never jumps', () => {
  let lift = 0;
  // (what the snaps came to and the moves that leave the ground in them, for the message)
  const how = [];
  for (const [make, setup, n] of [[() => new FE.FootballLive(), (s) => S.sampleSnap(s), 8]])
    for (let i = 0; i < n; i++) {
      const { frames, result } = play(make(), setup('lift' + i), 20000),
        up = new Set();
      for (const f of frames)
        for (const p of f.players)
          if (F.MOVES[p.move]?.markers?.leave !== undefined) up.add(p.move);
      how.push(`${result?.event?.type ?? '?'} ${result?.event?.gain ?? ''} [${[...up]}]`);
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
  // a jump in the samples is up to the snaps (a hurdle or a dive for the sticks happens when the
  // play brings it about): when none did, a body's own hurdle on the engine's core shows the lift
  if (lift <= 0.05) {
    const e = new FE.FootballLive();
    e.start(S.sampleSnap('lift-hurdle'));
    const p = e.s.players.find((x) => x.side === 0 && x.position === 'RB'),
      t0 = e.s.tick;
    assert.ok(K.start(p, F.MOVES, 'hurdle', t0, { force: true }), 'a hurdle starts');
    for (let t = 1; t <= F.MOVES.hurdle.ticks; t++) {
      K.advance(p, F.MOVES, t0 + t, FE.GRAVITY);
      lift = Math.max(lift, p.y);
    }
  }
  assert.ok(lift > 0.05, `somebody leaves the ground (${how.join('; ')})`);
});
