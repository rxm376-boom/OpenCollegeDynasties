// A person playing live basketball (docs/LIVE_GAME.md, Basketball controls and camera): the
// release timed against the meter, the pump fake, idle help, calls, the held timeout and
// intentional foul, the give-and-go, the opening tip and free throws; the game runner around the
// stretches; and the screen-side camera and input pieces, which only read frames.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  H = require(path.resolve(dir, 'live/hoops.js')),
  HB = require(path.resolve(dir, 'live/hoops-ball.js')),
  P = require(path.resolve(dir, 'live/hoops-controls.js')),
  M = require(path.resolve(dir, 'live/hoops-move.js')),
  K = require(path.resolve(dir, 'live/hoops-run.js')),
  O = require(path.resolve(dir, 'live/hoops-odds.js')),
  SK = require(path.resolve(dir, 'hoops/skills.js')),
  G = require(path.resolve(dir, 'live/hoops-game.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  VC = require(path.resolve(dir, 'live/view-camera.js')),
  HC = require(path.resolve(dir, 'live/hoops-camera.js')),
  HS = require(path.resolve(dir, 'live/hoops-show.js')),
  PI = require(path.resolve(dir, 'live/pad-input.js')),
  HI = require(path.resolve(dir, 'live/hoops-input.js'));
const B = H.HOOPS_BUTTON;

const input = (side, tick, o = {}) => ({
  tick,
  side,
  sx: 0,
  sz: 0,
  mx: 0,
  mz: 0,
  held: 0,
  pick: -1,
  call: '',
  ...o,
});
/** A person with the ball out on the wing, from a side inbound (his pad let be but for the pass
 *  he calls the throw-in with, `drive`). */
const wing = (seed, o = {}) =>
  S.sampleStretch(seed, {
    people: ['Home'],
    restart: 'inbound-side',
    at: { x: 8, z: 7.62 },
    clockRuns: false,
    idleHelp: ['Home'],
    ...o,
  });
/** Plays a stretch, asking `pads` for each tick's inputs, until it ends or `stop` says so. A
 *  throw-in of the person's waits on his pass button: he calls for it a third of a second into
 *  the count, and again each third of a second it hasn't come. */
function drive(setup, pads, stop = () => false, most = 6000) {
  const e = new HE.HoopsLive();
  e.start(setup);
  const events = [];
  let setAt = -1;
  for (let n = 0; n < most && !e.result; n++) {
    const t = e.now.tick + 1,
      s = e.st,
      inb = s.phase === 'set' && s.inbounder >= 0 ? s.players[s.inbounder] : null;
    setAt = inb && inb.team === 'Home' ? (setAt < 0 ? t : setAt) : -1;
    const call = setAt >= 0 && (t - setAt) % 20 === 19;
    e.step(
      pads(t, e.now, e).map((q) =>
        call && q.side === 'Home'
          ? { ...q, pressed: (q.pressed ?? 0) | B.pass, held: (q.held ?? 0) | B.pass }
          : q,
      ),
    );
    events.push(...e.events);
    if (stop(e, events)) break;
  }
  return { e, events };
}
/** The tick the person's man has the ball live and is ready to play (done catching it, at his
 *  chest or up over his head), or -1. */
const ready = (f) =>
  f.phase === 'live' &&
  f.ball.controller >= 0 &&
  f.ball.controller < 5 &&
  !f.players[f.ball.controller].move.startsWith('catch');

function bufferedFloor(seed) {
  const e = new HE.HoopsLive();
  e.start(wing(seed));
  const s = e.st;
  const p = e.team('Home').find((o) => o.spot === 1);
  const [x, z] = e.court('Home', 8.25, 3);
  Object.assign(p, { x, z, vx: 0, vz: 0, y: 0, move: 'catch', cursor: 0, controlled: true });
  Object.assign(s, { phase: 'live', inbounder: -1, inPlay: null });
  s.pads[0].slot = p.slot;
  K.place(s.ball, p, 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
  return { e, p };
}

/** One real control decision on a staged floor, without playing unrelated CPU possessions. */
function bufferedInput(e, held, axes = {}) {
  const s = e.st;
  const pad = s.pads[0];
  s.tick++;
  const before = pad.held;
  Object.assign(pad, {
    sx: 0,
    sz: 0,
    mx: 0,
    mz: 0,
    ...axes,
    held,
    pressed: held & ~before,
    released: before & ~held,
  });
  if (pad.pressed & B.shoot) pad.down[31 - Math.clz32(B.shoot)] = s.tick;
  P.bufferInputs(e);
  const p = s.players[pad.slot];
  if (!e.scripted(p)) P.person(e, p, pad, e.can(p));
}

function dribbleFloor(seed, catching = false) {
  const { e, p } = bufferedFloor(seed);
  p.facing = 0;
  p.move = catching ? 'catch' : 'idle';
  for (const o of e.st.players)
    if (o !== p) Object.assign(o, { x: o.slot < 5 ? 2 : -2, z: (o.slot % 5) - 2, vx: 0, vz: 0 });
  e.st.pads[0].ball = p.slot;
  return { e, p, controls: new HI.HoopsControls('Home', true) };
}

function keyboardStep(e, controls, codes = [], gestureCode) {
  const f = e.frame(),
    snap = PI.keyboardSnapshot(new Set(codes), PI.DEFAULT_KEYS);
  snap.gesture =
    PI.KEY_GESTURES.find(([action]) => PI.DEFAULT_KEYS[action].includes(gestureCode))?.[1] ?? null;
  controls.frame(snap, f, 0, 1 / 60);
  e.step([controls.input(snap, f, f.tick + 1)]);
}

test('basketball: each dribble key starts its own move through the live control path', () => {
  const moves = [
    ['KeyQ', 'crossover'],
    ['KeyE', 'spin-move'],
    ['KeyR', 'hesitation'],
    ['KeyF', 'step-back'],
    ['KeyZ', 'behind-back'],
    ['KeyX', 'between-legs'],
    ['KeyC', 'size-up'],
  ];
  for (const [key, move] of moves) {
    const { e, p, controls } = dribbleFloor('keyboard-' + move);
    keyboardStep(e, controls, [key], key);
    assert.equal(p.move, move, key);
    assert.equal(e.st.ball.state, 'dribble', key);
  }
  for (const [key, move] of [
    ['KeyQ', 'in-and-out'],
    ['KeyF', 'retreat-dribble'],
  ]) {
    const { e, p, controls } = dribbleFloor('keyboard-' + move);
    e.dribble(p);
    const old = p.dribble;
    const nextPush = old.push + old.period;
    keyboardStep(e, controls, ['Space', key], key);
    for (let n = 0; n < 43 && !p.dribble?.transfer && !e.result; n++)
      keyboardStep(e, controls, ['Space']);
    assert.equal(p.move, move, key);
    assert.equal(p.dribble?.hand, old.hand, 'the fake keeps the same hand');
    assert.ok(Math.abs(p.dribble?.push - nextPush) <= 1, 'the fake starts with the ball in hand');
    assert.ok(p.dribble?.guard, 'holding stance keeps the bounce low');
    assert.ok(p.dribble.top < 0.8, 'the ball comes up below his waist');
  }
});

test('basketball: the crossover read keeps its receiving-hand point as the floor point is read', () => {
  const { e, p } = dribbleFloor('crossover-forecast');
  e.dribble(p);
  const { release, bounce, secure } = H.HOOPS_MOVES.crossover.markers;
  Object.assign(p, { vx: 2.6, vz: 1.2 });
  assert.ok(P.dribbleMove(e, p, 'crossover', 0, -100));
  const oldCut = { ...p.dribbleFootwork };
  delete oldCut.played;
  assert.equal(M.dribblePlantOf({ ...p, dribbleFootwork: oldCut }, p.slot), null);
  p.rate = 1;
  for (let tick = 1; tick <= release; tick++) {
    p.cursor = tick;
    M.drive(e.floor, p, 0, 0);
  }
  const hand = p.dribble.hand === 'left' ? 'right' : 'left';
  const [x, z] = M.legsBy(e.floor, p, secure - release);
  const [halfX, halfZ] = M.legsBy(e.floor, p, bounce - release);
  assert.ok(Math.hypot(x - halfX, z - halfZ) > 0.01);
  const play = { ...p };
  while (play.cursor < secure) {
    play.cursor++;
    M.drive(e.floor, play, 0, 0);
  }
  assert.ok(
    Math.hypot(x - play.x, z - play.z) < 1e-9,
    'the read and the ballhandler share a plant',
  );
  assert.equal(p.cursor, release);
  const point = e.pushSpot(p, hand, x, z, p.dribble.guard);
  P.marked(e, p, ['release']);
  assert.deepEqual([p.dribble.x, p.dribble.z], point);
  const d = p.dribble;
  const floor = HB.dribblePoint(d, d.top, d.floor);
  assert.ok(
    Math.hypot(floor[0] - d.transfer.floorX, floor[1] - HB.BALL_R, floor[2] - d.transfer.floorZ) <
      1e-8,
  );
  const before = HB.dribblePoint(d, d.top, d.floor - 0.01);
  const after = HB.dribblePoint(d, d.top, d.floor + 0.01);
  assert.ok(before[1] > floor[1] && after[1] > floor[1]);
  for (const axis of [0, 2])
    assert.ok(Math.abs(after[axis] + before[axis] - 2 * floor[axis]) < 1e-5);
});

test('basketball: a crossover brakes before planting and hands steering back during recovery', () => {
  const { e, p } = dribbleFloor('crossover-traction');
  e.dribble(p);
  p.vx = 2.6;
  assert.ok(P.dribbleMove(e, p, 'crossover', 0, -100));
  const { ticks, markers } = H.HOOPS_MOVES.crossover;
  const vx = [],
    vz = [];
  for (p.cursor = 1; p.cursor < ticks; p.cursor++) {
    M.drive(e.floor, p, 0, p.cursor < markers.plant ? 0 : p.top * 0.75);
    vx[p.cursor] = p.vx;
    vz[p.cursor] = p.vz;
  }
  assert.ok(vx[markers.plant - 1] < vx[1] - 0.35, 'the entry stride sheds speed');
  assert.equal(vz[markers.plant - 1], 0, 'the cut waits for the plant');
  assert.ok(vz[markers.plant + 2] < -0.1, 'he accelerates onto his chosen exit');
  assert.ok(vz[markers.plant + 2] > -0.5, 'his weight takes time to carry onto that foot');
  assert.ok(vz[ticks - 1] > vz[markers.plant + 3], 'steering takes over before the clip ends');
  assert.equal(p.pushOff, 0);
});

test('basketball: a stationary crossover settles without facing sideways', () => {
  const { e, p, controls } = dribbleFloor('stationary-crossover-facing');
  keyboardStep(e, controls, ['KeyQ'], 'KeyQ');
  assert.equal(p.move, 'crossover');
  const facing = p.facing;
  const start = [p.x, p.z];
  for (let i = 0; i < H.HOOPS_MOVES.crossover.ticks - 1; i++) {
    keyboardStep(e, controls);
    assert.ok(Math.abs(K.wrap(p.facing - facing)) < 0.1, 'the lateral step keeps his heading');
  }
  assert.ok(Math.hypot(p.x - start[0], p.z - start[1]) > 0.04, 'the player still takes a step');
  for (let i = 0; i < 40; i++) keyboardStep(e, controls);
  const [rx, rz] = e.rim(p.team);
  const faceRim = K.heading(rx - p.x, rz - p.z);
  assert.ok(Math.abs(K.wrap(p.facing - faceRim)) < 0.1, 'he squares to the hoop after settling');
});

test('basketball: crossover, spin, and hesitation execute in press order after a live bounce', () => {
  const { e, p, controls } = dribbleFloor('ordered-dribble-presses');
  e.dribble(p);
  const old = p.dribble;
  while (e.st.tick - old.push < old.floor) keyboardStep(e, controls);
  for (const key of ['KeyQ', 'KeyE', 'KeyR']) keyboardStep(e, controls, [key], key);
  assert.deepEqual(
    [e.st.bufferedActions.Home.bit, ...e.st.bufferedActions.Home.following.map(({ bit }) => bit)],
    [B.crossover, B.spinMove, B.hesitation],
  );
  const released = [];
  for (let n = 0; n < 190 && released.length < 3; n++) {
    keyboardStep(e, controls);
    if (p.dribble?.transfer && p.dribble.push === e.st.tick)
      released.push([p.move, p.dribble.hand]);
  }
  const other = old.hand === 'right' ? 'left' : 'right';
  assert.deepEqual(released, [
    ['crossover', other],
    ['spin-move', old.hand],
    ['hesitation', old.hand],
  ]);
  assert.equal(e.st.bufferedActions.Home, undefined);
});

test('basketball: keyboard gestures survive multiple presses between frames and engine ticks', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { Devices } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/devices.ts'),
  );
  const device = new Devices();
  const press = (code) => device.onDown({ code, preventDefault() {}, target: null, repeat: false });
  const release = (code) => device.onUp({ code });
  const latch = new PI.Latch();
  press('KeyD');
  press('KeyQ');
  release('KeyQ');
  release('KeyD');
  for (const key of ['KeyE', 'KeyR']) {
    press(key);
    release(key);
  }
  for (let i = 0; i < 3; i++) latch.see(device.read());
  const neutral = PI.keyboardSnapshot(new Set(), PI.DEFAULT_KEYS);
  const taken = [latch.take(neutral), latch.take(neutral), latch.take(neutral)];
  assert.deepEqual(taken.map(({ gesture }) => gesture), ['crossover', 'spin', 'hesitation']);
  assert.deepEqual(taken.map(({ gestureDir }) => gestureDir), [[1, 0], [0, 0], [0, 0]]);
  assert.equal(latch.take(neutral).gesture, null);
});

test('basketball: a dribble move pressed at the floor waits for the ball to reach the sending hand', () => {
  for (const [key, move] of [
    ['KeyQ', 'crossover'],
    ['KeyX', 'between-legs'],
    ['KeyZ', 'behind-back'],
    ['KeyE', 'spin-move'],
  ]) {
    const { e, p, controls } = dribbleFloor('bounce-ready-' + move);
    e.dribble(p);
    const old = p.dribble;
    while (e.st.tick - old.push < old.floor) keyboardStep(e, controls);
    keyboardStep(e, controls, [key], key);
    assert.notEqual(p.move, move, 'the ball is still near the floor');
    for (let n = 0; n < 43 && !p.dribble?.transfer && !e.result; n++) keyboardStep(e, controls);
    const bounce = p.dribble;
    assert.ok(bounce?.transfer, move);
    assert.equal(p.move, move);
    assert.notEqual(bounce.hand, old.hand);
    assert.ok(Math.abs(bounce.push - old.push - old.period) <= 1, 'release at the next top');
    assert.ok(bounce.transfer.fromY > old.top - 0.13, 'the sending hand has the ball');
  }
});

test('basketball: a dribble key survives the catch and chains into the next move with its aimed cut', () => {
  const { e, p, controls } = dribbleFloor('keyboard-chain', true);
  keyboardStep(e, controls, ['KeyC'], 'KeyC');
  assert.equal(e.st.bufferedActions.Home?.bit, B.sizeUp);
  const afterCatch = new HE.HoopsLive();
  afterCatch.restore(e.save());

  for (const game of [e, afterCatch]) {
    const handler = game.st.players[p.slot];
    let next = 0;
    while (handler.move !== 'size-up' && next++ < 30) keyboardStep(game, controls);
    assert.equal(handler.move, 'size-up');
    for (let tick = 0; tick < 8; tick++) keyboardStep(game, controls);
    keyboardStep(game, controls, ['KeyA', 'KeyX'], 'KeyX');
    assert.equal(game.st.bufferedActions.Home?.bit, B.betweenLegs);
    const incomingHand = handler.dribble.hand;
    let release, duringCut;
    const planted = () =>
      handler.move === 'between-legs' &&
      handler.cursor >= H.HOOPS_MOVES['between-legs'].markers.plant;
    for (let tick = 0; tick < 55 && !planted(); tick++) {
      const was = game.st.ball;
      const before = [was.x, was.y, was.z];
      keyboardStep(game, controls);
      if (duringCut) {
        duringCut.step([input('Home', game.now.tick)]);
        assert.deepEqual(duringCut.now, game.now, 'the restored cut plays the same next frame');
      }
      const bounce = handler.dribble;
      if (handler.move === 'between-legs' && bounce?.transfer && !release) {
        release = bounce;
        duringCut = new HE.HoopsLive();
        duringCut.restore(game.save());
        assert.equal(bounce.hand === incomingHand, false);
        assert.deepEqual([was.x, was.y, was.z], before, 'the ball leaves from where it was');
      }
    }
    assert.ok(release, 'the queued move makes its own hand change');
    assert.equal(game.st.bufferedActions.Home, undefined, 'the buffered press fires exactly once');
    assert.ok(planted());
    assert.ok(game.frame().players[p.slot].cut?.z < 0, 'the leftward direction survives keyup');
  }
  assert.deepEqual(afterCatch.st.ball, e.st.ball);
});

function finishingFloor(seed, direction, along, speed, z = 0) {
  const { e, p } = bufferedFloor(seed);
  const s = e.st;
  s.attack.Home = direction;
  s.attack.Away = -direction;
  s.possession = 'Home';
  for (const o of s.players) {
    if (o !== p) Object.assign(o, { x: -7 * direction, z: o.slot - 4.5, vx: 0, vz: 0 });
  }
  const [rx] = e.rim('Home');
  Object.assign(p, {
    x: rx + along * direction,
    z,
    vx: speed * direction,
    move: 'idle',
    picked: true,
  });
  s.pads[0].ball = p.slot;
  K.place(s.ball, p, 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
  return { e, p };
}

test('basketball: ordinary Shoot dunks in open reach and keeps a layup when the dunk is unavailable', () => {
  for (const direction of [-1, 1]) {
    const open = finishingFloor('open-dunk', direction, -1.0, 0);
    open.p.height = 2.12;
    open.p.finishStyle.dunk = require(
      path.resolve(dir, 'live/basketball-rim-finishes.mjs'),
    ).rimFinishes.find((take) => take.move === 'dunk-two-hand' && take.approach === 'standing').id;
    assert.ok(open.e.canDunk(open.p));
    bufferedInput(open.e, B.shoot);
    assert.equal(open.p.move, 'dunk-two-hand');

    const short = finishingFloor('short-layup', direction, -1.0, 0);
    short.p.height = 1.74;
    assert.equal(short.e.canDunk(short.p), false);
    bufferedInput(short.e, B.shoot | B.sprint);
    assert.equal(short.p.move, 'layup');

    const guard = (sprint) => {
      const { e, p } = finishingFloor('guarded-finish', direction, -1.0, 0);
      p.height = 2.12;
      const d = e.team('Away')[0];
      Object.assign(d, { x: p.x + 0.4 * direction, z: 0.65, facing: K.heading(p.x - d.x, -0.65) });
      bufferedInput(e, B.shoot | (sprint ? B.sprint : 0));
      return p.move;
    };
    assert.equal(guard(false), 'layup');
    assert.equal(guard(true), 'dunk-one-hand');
  }
});

test('basketball: finish takes respect the move, approach, ratings and hand on both baskets', () => {
  const { rimFinishes } = require(path.resolve(dir, 'live/basketball-rim-finishes.mjs'));
  const { chooseFinishTake, dunkFamily } = require(path.resolve(dir, 'live/hoops-finish.js'));
  for (const take of rimFinishes) {
    const profile = { dunk: '', layup: '', dunkRating: 99, layupRating: 99, [take.style]: take.id };
    const driving = take.approach === 'driving';
    for (const hand of ['left', 'right']) {
      const mirror = take.hand !== 'both' && take.hand !== hand ? -1 : 1;
      const select = (style = profile) =>
        chooseFinishTake(
          take.move,
          style,
          'p',
          12,
          driving,
          hand,
          Infinity,
          take.measurements.entryAngleDegrees * mirror,
          take.measurements.approachSpeedMps,
        );
      assert.deepEqual(
        select(),
        { variant: take.id, hand: take.hand === 'both' ? 'both' : hand, instance: 12 },
        'the preferred take on its own measured approach: ' + take.id,
      );
      if (take.difficulty !== 'basic')
        assert.notEqual(select({ ...profile, dunkRating: 0, layupRating: 0 })?.variant, take.id);
    }
    if (take.move === 'dunk-one-hand') {
      assert.equal(dunkFamily(profile, driving, false), 'dunk-one-hand');
      assert.equal(dunkFamily(profile, !driving, false), 'dunk-two-hand');
    }
  }
});

test('basketball: a rim gather keeps its take through a restore and loses it on a new move', () => {
  const { rimFinishes } = require(path.resolve(dir, 'live/basketball-rim-finishes.mjs'));
  const takes = rimFinishes.filter(
    (take) => take.move === 'dunk-one-hand' && take.approach === 'driving',
  );
  assert.ok(takes.length);
  const take = takes.reduce((a, b) =>
    Math.abs(a.measurements.entryAngleDegrees) < Math.abs(b.measurements.entryAngleDegrees) ? a : b,
  );
  for (const direction of [-1, 1]) {
    const { e, p } = finishingFloor('authored-rim', direction, -1.5, 4);
    const [rx] = e.rim(p.team);
    const speed = Math.max(3, take.measurements.approachSpeedMps);
    // Give him a viable launch on his own running release: translate so the forecasted
    // hand ends at the ring, without changing the player's reach, the ball, or his velocity.
    p.height = 2.16;
    p.vx = direction * speed;
    p.finishStyle = { ...p.finishStyle, dunk: take.id, dunkRating: 99 };
    const initial = e.releaseOf(p, 'dunk-one-hand');
    p.x += rx - initial.x;
    K.place(e.st.ball, p, 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
    assert.equal(e.canDunk(p), true);
    assert.equal(e.finishes(p)[0], 'dunk-one-hand', 'CPU');
    assert.equal(e.dunkChoice(p, false), 'dunk-one-hand', 'manual');
    const before = e.save();
    bufferedInput(e, B.shoot);
    const frame = e.frame().players[p.slot];
    assert.equal(frame.move, 'dunk-one-hand');
    assert.ok(frame.finishVariant, 'the on-screen player actually carries a take');
    assert.equal(rimFinishes.find((f) => f.id === frame.finishVariant).move, frame.move);
    const replay = new HE.HoopsLive();
    replay.restore(before);
    bufferedInput(replay, B.shoot);
    assert.deepEqual(
      replay.frame().players[p.slot],
      frame,
      'replaying the gather chooses the same take',
    );
    replay.restore(e.save());
    assert.deepEqual(
      replay.frame().players[p.slot],
      frame,
      'a mid-take restore keeps its hand and id',
    );
    K.start(p, H.HOOPS_MOVES, 'hop-step', e.st.tick, { force: true });
    assert.equal(
      e.frame().players[p.slot].finishVariant,
      undefined,
      'interrupting the gather drops the old take',
    );
  }
});

test('basketball: lobs and offensive boards stage their own take before securing the ball', () => {
  const { rimFinishes } = require(path.resolve(dir, 'live/basketball-rim-finishes.mjs'));
  const ai = require(path.resolve(dir, 'live/hoops-ai.js'));
  for (const how of ['lob', 'manual board', 'CPU board']) {
    const { e, p } = finishingFloor('special-finish', 1, -0.2, 0, 0.3);
    const move = how === 'lob' ? 'dunk-alley-oop' : 'putback';
    const take = rimFinishes.find((item) => item.move === move && item.approach === 'standing');
    assert.ok(take);
    p.finishStyle = { dunk: take.id, layup: take.id, dunkRating: 99, layupRating: 99 };
    Object.assign(e.st.ball, {
      state: how === 'lob' ? 'pass' : 'rim',
      holder: -1,
      controller: -1,
      x: p.x + 0.1,
      y: H.RIM_HEIGHT,
      z: p.z,
      flight: null,
    });
    if (how === 'lob') {
      Object.assign(e.st, {
        receiver: p.slot,
        passer: -1,
        catchMove: move,
        catchAt: e.st.tick,
        oop: true,
        passBlind: false,
      });
      e.think();
    } else {
      // Supply the same reachable offensive board to the pad and the team's normal rebound job.
      e.boardSpot = () => ({ move, tick: e.st.tick + 5, x: p.x, z: p.z });
      e.boardReady = () => 0;
      if (how === 'manual board') bufferedInput(e, B.jump);
      else ai.rebound(e, p);
    }
    const f = e.frame().players[p.slot];
    assert.equal(f.move, move, how);
    assert.equal(f.finishVariant, take.id, how);
    assert.equal(f.finishHand, take.hand === 'both' ? 'both' : 'right', how);
    assert.equal(e.st.ball.holder, -1, 'the gather does not award possession before secure');
  }
});

test('basketball: in traffic a finisher protects the ball with a more compact gather', () => {
  const { rimFinishes } = require(path.resolve(dir, 'live/basketball-rim-finishes.mjs'));
  const { chooseFinishTake } = require(path.resolve(dir, 'live/hoops-finish.js'));
  const takes = rimFinishes.filter((t) => t.move === 'dunk-one-hand' && t.approach === 'driving');
  const long = takes.reduce((a, b) =>
    a.measurements.gatherGripTravelM > b.measurements.gatherGripTravelM ? a : b,
  );
  const profile = { dunk: long.id, layup: '', dunkRating: 99, layupRating: 99 };
  const choose = (room) =>
    chooseFinishTake(
      long.move,
      profile,
      'p',
      15,
      true,
      long.hand,
      room,
      long.measurements.entryAngleDegrees,
      long.measurements.approachSpeedMps,
    );
  assert.equal(choose(Infinity).variant, long.id, 'his signature has room to come around');
  const protectedTake = takes.find((t) => t.id === choose(0).variant);
  assert.ok(
    protectedTake.measurements.gatherGripTravelM < long.measurements.gatherGripTravelM,
    'shorter hand path',
  );
});

test('basketball: a held finish direction cannot accidentally add a hop-step', () => {
  for (const direction of [-1, 1]) {
    const { e, p } = finishingFloor('finish-gesture', direction, -2.1, 4.5, 0.65);
    const axes = { mx: direction * 100 };
    bufferedInput(e, B.shoot, axes);
    const move = p.move;
    assert.ok(e.st.finish, 'the direction started a running finish');
    bufferedInput(e, B.shoot, axes);
    assert.equal(p.move, move, 'keeping the original direction plays the finish');
    bufferedInput(e, B.shoot);
    bufferedInput(e, B.shoot, axes);
    assert.equal(p.move, 'hop-step', 'a fresh gesture requests the step');
    const [rx, rz] = e.rim(p.team);
    assert.equal(p.origin[2], K.heading(rx - p.x, rz - p.z), 'the step is rooted toward the rim');
    assert.equal(e.st.action?.move, p.move, 'the ball follows the gather step');
  }
});

test('basketball: a held baseline finish releases at its marker and lands inside either end', () => {
  for (const direction of [-1, 1]) {
    const { e, p } = finishingFloor('finish-baseline', direction, 0.55, 3.15, 0.9);
    const plan = e.releaseOf(p, 'reverse-layup');
    assert.ok(e.shoot(p, 'reverse-layup'));
    const pad = e.st.pads[0];
    pad.held = B.shoot;
    let released = false,
      airborne = false;
    for (let i = 0; i < 70; i++) {
      e.step([input('Home', e.st.tick + 1, { held: B.shoot, sx: direction * 100 })]);
      if (p.up) airborne = true;
      if (p.fired.includes('release') && !released) {
        assert.notEqual(e.st.ball.holder, p.slot, 'shoot held does not hold a finish in the air');
        assert.ok(
          Math.hypot(plan.bx - p.x, plan.bz - p.z) < 0.12,
          'the finish lands along its read',
        );
        released = true;
      }
      assert.equal(e.outside(p), false, 'momentum on this finish stays inside the floor');
      if (airborne && !p.up) break;
    }
    assert.ok(released && airborne, 'the finish released and landed');
  }
});

test('basketball: a target pass pressed during an incoming catch keeps its receiver and aiming through rollback', () => {
  const { e, p } = bufferedFloor('buffer-target');
  const s = e.st;
  const to = P.targets(e, p)[1];
  s.pads[0].ball = s.pads[0].slot = P.targets(e, p)[0].slot;
  s.receiver = p.slot;
  Object.assign(s.ball, { state: 'pass', controller: -1, holder: -1 });
  bufferedInput(e, B.target2, { sx: 100 });
  assert.equal(s.bufferedActions.Home?.to, to.slot);
  assert.equal(s.bufferedActions.Home?.by, p.slot);

  const restored = new HE.HoopsLive();
  restored.restore(e.save());
  for (const game of [e, restored]) {
    const next = game.st;
    const catcher = next.players[p.slot];
    K.place(next.ball, catcher, 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
    next.receiver = -1;
    bufferedInput(game, 0);
    assert.equal(
      next.bufferedActions.Home?.to,
      to.slot,
      'the command survives the catch and control handover',
    );
    next.pads[0].ball = next.pads[0].slot = catcher.slot;
    catcher.move = 'idle';
    bufferedInput(game, 0);
    assert.equal(next.receiver, to.slot, 'the original target is thrown to');
    assert.deepEqual(next.lead, [1, 0], 'the original targeted lead is kept');
    assert.equal(next.bufferedActions.Home, undefined, 'the command is consumed once');
  }
  assert.deepEqual(restored.st.ball, e.st.ball);
  assert.equal(restored.st.players[p.slot].move, e.st.players[p.slot].move);
});

test('basketball: a buffered shot distinguishes a tap and a hold, and starts the meter at the gather', () => {
  for (const duration of [2, P.TAP + 2]) {
    const { e, p } = bufferedFloor('buffer-shot');
    bufferedInput(e, B.shoot);
    for (let t = 1; t < duration; t++) bufferedInput(e, B.shoot);
    bufferedInput(e, 0);
    assert.ok(e.st.bufferedActions.Home, 'the press and release survive the locked catch');
    p.move = 'idle';
    bufferedInput(e, 0);
    assert.equal(e.st.bufferedActions.Home, undefined);
    if (duration <= P.TAP) {
      assert.equal(p.move, 'pump-fake');
      assert.equal(e.st.shot, null);
      assert.equal(e.st.meter, null);
    } else {
      assert.equal(e.st.shot?.by, p.slot);
      assert.equal(e.st.meter?.start, e.st.tick, 'no shot meter runs during the catch');
      assert.equal(e.st.meter?.at, e.st.tick, 'an already released hold is an early timed shot');
    }
  }
});

test('basketball: a buffered command cannot survive expiry, possession loss or a dead ball', () => {
  for (const reason of ['expire', 'turnover', 'dead-ball']) {
    const { e, p } = bufferedFloor('buffer-' + reason);
    const s = e.st;
    bufferedInput(e, B.shoot);
    assert.ok(s.bufferedActions.Home);
    if (reason === 'expire') s.tick += P.INPUT_BUFFER_TICKS;
    if (reason === 'turnover') {
      s.possession = 'Away';
      K.place(s.ball, e.team('Away')[0], 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
    }
    if (reason === 'dead-ball') s.phase = 'set';
    bufferedInput(e, 0);
    assert.equal(s.bufferedActions.Home, undefined, reason);
    s.phase = 'live';
    s.possession = 'Home';
    p.move = 'idle';
    K.place(s.ball, p, 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
    bufferedInput(e, 0);
    assert.equal(s.shot, null, reason);
    assert.equal(s.pend, null, reason);
  }
});

/** Holds shoot for `hold` ticks once the ball is his, and returns the release events. */
function jumper(seed, hold) {
  let from = -1;
  const { e, events } = drive(
    wing(seed),
    (t, f) => {
      if (from < 0 && ready(f)) from = t;
      return [input('Home', t, { held: from >= 0 && t < from + hold ? B.shoot : 0 })];
    },
    (_, ev) => ev.some((x) => x.t === 'make' || x.t === 'miss' || x.t === 'block'),
  );
  return { e, events, release: events.find((x) => x.t === 'release') };
}

test('basketball: a release is graded against the meter, and holding on past the set point is a late release', () => {
  // the set point: the release the meter calls perfect, as many ticks after the press
  const m = drive(
      wing('sh'),
      (t, f) => [input('Home', t, { held: ready(f) || f.meter ? B.shoot : 0 })],
      (e) => !!e.now.meter,
    ).e.now.meter,
    set = m.ideal - m.start;
  // (a ball let go off the top lands short by the square of the miss: the perfect window, an
  // eighth of the shot's window, is half as wide as the good one, the whole of it)
  assert.ok(
    m.perfect > 0 && Math.abs(m.good - 2 * m.perfect) < 1e-9,
    'a perfect window inside a good one',
  );
  // (let go on the set point, at the last whole tick of the good window either side, three past
  // it, and never: the windows are this shot's own)
  const g = Math.floor(m.good),
    grades = [set - g - 3, set, set + g, set + g + 3, 1e6].map(
      (hold) => jumper('sh', hold).release?.grade,
    );
  assert.deepEqual(grades, ['early', 'perfect', 'good', 'late', 'very-late']);
  // timing never moves his release error: let go off the top of his push the ball comes up
  // short by the square of the miss (hoops-controls.ts offTop, hoops-odds.ts meterOf), early or
  // late alike, and the AI's shots go at the top
  const man = S.sampleTeam('Home', 75).roster[0].player,
    shooter = { skill: Object.fromEntries(SK.SKILL_KEYS.map((k) => [k, SK.skillOf(man.r, k)])) },
    rel = (off) => O.shotRelease(shooter, O.freeThrowMoment(1.98, off));
  assert.equal(P.offTop(null, 0), 0);
  assert.equal(P.offTop({ ...m, at: m.ideal }, m.by), 0);
  assert.ok(
    P.offTop({ ...m, at: m.ideal + 3 }, m.by) > 0 && P.offTop({ ...m, at: m.ideal - 3 }, m.by) < 0,
  );
  assert.equal(rel(0).short, 0);
  assert.equal(rel(0.05).long, rel(0).long, 'his spread is his own');
  assert.ok(
    Math.abs(rel(0.1).short - 4 * rel(0.05).short) < 1e-9 && rel(-0.05).short === rel(0.05).short,
  );
  // the screen shows the grade for a moment after the release
  let from = -1,
    at = -1;
  const { e } = drive(
    wing('sh'),
    (t, f) => {
      if (from < 0 && ready(f)) from = t;
      return [input('Home', t, { held: from >= 0 && t < from + set ? B.shoot : 0 })];
    },
    (e, ev) => {
      if (at < 0 && ev.some((x) => x.t === 'release')) at = e.now.tick;
      return at >= 0 && e.now.tick >= at + 20;
    },
  );
  assert.equal(e.now.meter?.grade, 'perfect');
});

test('basketball: a tap of shoot is a pump fake, and the shot never goes up', () => {
  // (in the first stretch that gets him the ball: an inbound can come off a defender and out
  // before it does)
  for (let i = 0; i < 6; i++) {
    let from = -1;
    const { events } = drive(
      wing('pf' + (i || '')),
      (t, f) => {
        if (from < 0 && ready(f)) from = t;
        return [input('Home', t, { held: from >= 0 && t < from + 3 ? B.shoot : 0 })];
      },
      (e) => from >= 0 && e.now.tick > from + 40,
    );
    if (from < 0) continue;
    assert.ok(!events.some((x) => x.t === 'shot' && x.tick >= from), 'no shot');
    return;
  }
  assert.fail('the ball came to him');
});

test("basketball: the shot is the person's, from what he presses: the stick back a fadeaway, none the shot for where he is", () => {
  // (in the first stretch that gets him the ball out on the wing, settled with it in his hands)
  for (const [lean, want] of [
    [-1, () => 'fadeaway'],
    [0, (e, p) => e.pickShot(p)],
  ]) {
    let done = false;
    for (let i = 0; i < 6 && !done; i++) {
      let from = -1,
        expect = '',
        man = null;
      drive(
        wing('shoot-in' + lean + (i || '')),
        (t, f, e) => {
          const b = e.st.ball;
          if (
            from < 0 &&
            ready(f) &&
            b.holder === b.controller &&
            ['held', 'dribble'].includes(b.state)
          ) {
            const c = e.st.players[b.controller];
            if (c.move !== 'post-up' && !c.move.startsWith('scoop') && e.can(c)) {
              from = t;
              man = c;
              expect = want(e, man);
            }
          }
          if (from < 0) return [input('Home', t)];
          const [rx, rz] = e.rim(man.team),
            l = Math.hypot(man.x - rx, man.z - rz) || 1;
          return [
            input('Home', t, {
              held: t < from + 6 ? B.shoot : 0,
              mx: lean ? Math.round(((man.x - rx) / l) * 100) : 0,
              mz: lean ? Math.round(((man.z - rz) / l) * 100) : 0,
            }),
          ];
        },
        (e) => {
          if (from < 0 || e.now.tick < from + 2) return false;
          done = true;
          assert.equal(man.move, expect, `stick ${lean}`);
          return true;
        },
      );
    }
    assert.ok(done, `the ball came to him (stick ${lean})`);
  }
});

test('basketball: idle help plays a defender his person has stopped steering, and only with it on', () => {
  // how far the person's defender moves on his own over 280 ticks of the ball live in the other
  // team's hands and he touches nothing: a man who runs into him moves him, so the ticks just
  // after a bump don't count; once his own team has the ball (a steal) he guards nobody
  const moved = (help) => {
    let at = null,
      bumped = -Infinity,
      d = 0,
      guarding = 0;
    drive(
      S.sampleStretch('idle', { people: ['Away'], idleHelp: help ? ['Away'] : [] }),
      (t) => [input('Away', t)],
      (e) => {
        const f = e.now,
          me = f.players.find((p) => p.controlled);
        if (me && e.st.hits.some((h) => h.a === me.slot || h.b === me.slot)) bumped = f.tick;
        // from once the ball is up the floor, past any bump at the inbound
        if (
          f.phase === 'live' &&
          me &&
          f.tick > 120 &&
          e.st.possession !== e.st.players[me.slot].team
        ) {
          if (at && f.tick - bumped > 40) d += Math.hypot(me.x - at[0], me.z - at[1]);
          at = [me.x, me.z];
          guarding++;
        } else at = null;
        return guarding > 280 || f.tick > 2400;
      },
    );
    // (over 280 ticks of guarding: a stretch his steal cuts short is read at the same rate)
    return guarding ? (d * 280) / guarding : 0;
  };
  assert.ok(moved(false) < 0.5, 'without it he stands where he is');
  assert.ok(moved(true) > 3, 'with it the AI guards for him');
});

test('basketball: calls are inputs, applied on their tick, and anything unknown is dropped', () => {
  const sent = [
    'pace:milk',
    'coverage:switch',
    'pressure:deny',
    'go-to:2',
    'set:box',
    'set:nonsense',
    'defense:nope',
  ];
  const { e, events } = drive(
    S.sampleStretch('calls', {
      people: ['Home'],
      restart: 'inbound-baseline',
      at: { x: 0, z: 3 },
      clockRuns: false,
    }),
    (t) => [input('Home', t, { call: sent[t - 1] ?? '' })],
    (e) => e.now.tick >= sent.length,
  );
  const c = e.st.u.calls.Home;
  assert.equal(c.pace, 'milk');
  assert.equal(c.coverage, 'switch');
  assert.equal(c.pressure, 'deny');
  assert.equal(c.goTo, 2);
  assert.equal(e.st.inPlay?.id, 'box', 'the inbound play the person called');
  assert.deepEqual(
    events.filter((x) => x.t === 'call').map((x) => x.call),
    sent.slice(0, 5),
  );
  // a freelance call: the five play off reads the next time down
  const f = drive(
    wing('free'),
    (t) => [input('Home', t, { call: t === 1 ? 'set:freelance' : '' })],
    (e) => e.now.tick > 2,
  );
  assert.equal(f.e.st.called.Home, 'freelance');
});

test('basketball: a timeout and an intentional foul need a short hold, so a tap never calls one', () => {
  const timeout = (hold, left = 3) => {
    let from = -1;
    const { e } = drive(wing('to', { timeouts: { Home: left, Away: 3 } }), (t, f) => {
      if (from < 0 && ready(f)) from = t;
      return [input('Home', t, { held: from >= 0 && t < from + hold ? B.timeout : 0 })];
    });
    return e.result;
  };
  assert.equal(timeout(P.HOLD + 2).timeout, 'Home');
  assert.equal(timeout(P.HOLD - 6)?.timeout ?? '', '', 'a tap');
  // none left: granted, at the cost of an administrative technical (Rule 5-14.17): two shots
  // for the other team
  const none = timeout(P.HOLD + 2, 0);
  assert.equal(none.timeout, 'Home', 'none left: granted');
  assert.equal(none.next.restart, 'free-throw');
  assert.equal(none.next.ball, 'Away');
  assert.equal(none.next.freeThrows.count, 2);

  // on defense: run at the handler, guard him in a stance once there (sprinting into a man is a
  // blocking foul of its own), and hold foul
  const tried = [];
  const foul = (hold, seed = 'ifoul') => {
    let from = -1,
      mine = -1,
      near = Infinity;
    const { events } = drive(
      S.sampleStretch(seed, { people: ['Away'] }),
      (t, f) => {
        const me = f.players.find((p) => p.controlled),
          h = f.ball.controller >= 0 ? f.players[f.ball.controller] : null;
        if (me) mine = me.slot;
        if (!me || !h || f.phase !== 'live' || h.slot >= 5) return [input('Away', t)];
        const dx = h.x - me.x,
          dz = h.z - me.z,
          d = Math.hypot(dx, dz);
        near = Math.min(near, d);
        // held all the way in, or tapped once he is close
        if (from < 0 && (hold > P.HOLD || d < 1.2)) from = t;
        return [
          input('Away', t, {
            sx: d > 0.8 ? (dx / d) * 100 : 0,
            sz: d > 0.8 ? (dz / d) * 100 : 0,
            held: (d < 1.6 ? B.stance : B.sprint) | (from >= 0 && t < from + hold ? B.foul : 0),
          }),
        ];
      },
      (_, ev) => ev.some((x) => x.t === 'foul'),
      1500,
    );
    // (his own: a foul by another man of his team is no call of the button's)
    const ev = events.find((x) => x.t === 'foul' && x.by === mine);
    tried.push(`${seed}: nearest ${near.toFixed(2)} m, ${events.map((x) => x.t).join(',')}`);
    return ev && { ...ev, after: ev.tick - from };
  };
  // (a stretch whose handler gives the ball up before he gets there, and loses it, or keeps
  // going away from his hand as it comes, has nobody left to foul: the next one does)
  const held = ['ifoul', 'ifoul2', 'ifoul3', 'ifoul4', 'ifoul5', 'ifoul6'].reduce(
    (had, seed) => had || foul(1e6, seed),
    null,
  );
  assert.ok(held, `a held foul: ${tried.join('; ')}`);
  assert.ok(held.by >= 5 && held.on < 5);
  // a tap calls nothing: no grab while the button is down or as it is let go (running into him
  // is the contact's own call, a block or a reach, whenever it comes)
  const tap = foul(4);
  assert.ok(
    !tap || tap.how !== 'grab' || tap.after > P.HOLD * 2,
    `a tap fouls nobody: ${JSON.stringify(tap)}`,
  );
});

test('basketball: a timeout at any dead ball: before the other team inbounds, and between free throws', () => {
  const hold = (setup, when, first = () => {}) => {
    let from = -1,
      begun = false;
    const { e } = drive(setup, (t, f, e) => {
      if (!begun) first(e);
      begun = true;
      if (from < 0 && when(f, e)) from = t;
      return [input('Home', t, { held: from >= 0 && t < from + P.HOLD + 2 ? B.timeout : 0 })];
    });
    return e.result;
  };
  // the other team's inbound before the ball is its inbounder's (he is still walking to the
  // official): the timeout is the person's, the ball still theirs
  const away = (e) => {
    const p = e.st.players[e.st.inbounder];
    p.x -= Math.sign(p.x) * Math.min(6, Math.abs(p.x));
  };
  const inbound = hold(
    wing('to-in', { ball: 'Away', at: { x: -8, z: -7.62 } }),
    (f, e) => e.st.inboundAt < 0,
    away,
  );
  assert.equal(inbound.timeout, 'Home');
  assert.equal(inbound.next.ball, 'Away');
  assert.equal(inbound.next.restart, 'inbound-side');
  // once it is his the throw-in has started: no timeout for the other team (Rule 5-15.1.a)
  let asked = -1;
  const { events } = drive(
    wing('to-in', { ball: 'Away', at: { x: -8, z: -7.62 } }),
    (t, f, e) => {
      if (asked < 0 && e.st.inboundAt >= 0 && e.st.phase === 'set') asked = t;
      return [input('Home', t, { held: asked >= 0 && t < asked + P.HOLD + 2 ? B.timeout : 0 })];
    },
    (e) => asked >= 0 && e.now.tick > asked + P.HOLD + 4,
  );
  assert.ok(asked >= 0, 'the ball got to the inbounder');
  assert.ok(!events.some((x) => x.t === 'timeout' && x.team === 'Home'), 'the defense gets none');
  // between two free throws: the first ends with the ball dead and the second to shoot (subs
  // may come in, Rule 3-6.2.b), and a timeout asked there, before he steps up to it, leaves it
  // still to shoot after
  const first = drive(
    S.sampleStretch('to-ft', {
      people: ['Home'],
      restart: 'free-throw',
      ball: 'Away',
      at: { x: 5.79, z: 0 },
      clockRuns: false,
      freeThrows: { shooter: 'Away-PG', count: 2, oneAndOne: false },
    }),
    (t) => [input('Home', t)],
  ).e.result;
  assert.deepEqual(first.next.freeThrows, { shooter: 'Away-PG', count: 1, oneAndOne: false });
  const ft = hold(
    S.sampleStretch('to-ft', {
      people: ['Home'],
      clockRuns: false,
      ...first.next,
    }),
    (f, e) => !!e.st.ft,
  );
  assert.equal(ft.timeout, 'Home');
  assert.equal(ft.next.restart, 'free-throw');
  assert.deepEqual(ft.next.freeThrows, { shooter: 'Away-PG', count: 1, oneAndOne: false });
});

test('basketball: pass held after the throw is a give-and-go: the passer cuts and gets it back when it is let go', () => {
  // (on the first stretch whose pass gets to the man: a defender's hand can take any pass)
  const play = (hold, seed = 'gg') => {
    let from = -1,
      passer = -1,
      caught = false,
      live = true;
    const { e, events } = drive(
      wing(seed),
      (t, f) => {
        if (from < 0 && ready(f) && t > 200) {
          from = t;
          passer = f.ball.controller;
        }
        return [input('Home', t, { held: from >= 0 && t < from + hold ? B.pass : 0 })];
      },
      (e, ev) => {
        // the first pass gets to his hands before the ball comes loose
        const first = from >= 0 && ev.find((x) => x.t === 'pass' && x.tick >= from);
        if (first && caught === false && e.st.ball.state === 'loose') caught = null;
        if (first && caught === false && e.st.ball.controller === first.to) caught = true;
        // (play stopped before he lets go, a whistle of any kind: no give and go to read)
        if (from >= 0 && e.now.tick <= from + hold && e.st.phase !== 'live') live = false;
        return from >= 0 && e.now.tick > from + hold + 60;
      },
    );
    const passes = events.filter((x) => x.t === 'pass' && x.tick >= from);
    return { e, passer, passes, caught: caught && live };
  };
  let gg = play(90);
  for (let i = 1; i < 8 && !gg.caught; i++) gg = play(90, 'gg' + i);
  assert.equal(gg.passes[0].from, gg.passer);
  assert.equal(
    gg.passes[1]?.from,
    gg.passes[0].to,
    `the receiver gives it back: ${JSON.stringify(gg.passes.slice(0, 3))}`,
  );
  assert.equal(gg.passes[1]?.to, gg.passer, 'to the cutter');
  // a quick pass is just a pass
  const plain = play(3);
  assert.ok(!plain.passes.some((x, i) => i > 0 && x.to === plain.passer));
});

test('basketball: the opening tip goes to the center who jumps on time', () => {
  // the person jumps for either team, so the better leaper of the two centers is his half the time
  let timed = 0,
    never = 0;
  for (let i = 0; i < 8; i++)
    for (const side of ['Home', 'Away'])
      for (const press of [true, false]) {
        const { e, events } = drive(
          S.sampleStretch('tip' + i, {
            people: [side],
            restart: 'tip',
            at: { x: 0, z: 0 },
            clockRuns: false,
          }),
          (t, f, e) => {
            // on time is the tick his jump puts his hand at its highest as the ball comes down
            const tp = e.st.tip,
              center = e.team(side).find((p) => p.spot === 5),
              on = press && tp && tp.apex > 0 && t === P.tipJumpAt(e, center);
            return [input(side, t, { held: on ? B.jump : 0 })];
          },
          (_, ev) => ev.some((x) => x.t === 'tip'),
        );
        const tip = events.find((x) => x.t === 'tip');
        assert.ok(tip, 'the ball is tipped');
        assert.ok(e.now.players[tip.won]);
        if (e.st.players[tip.won].team === side) press ? timed++ : never++;
      }
  assert.ok(timed > never, `on time ${timed} of 16, never pressed ${never} of 16`);
});

test('basketball: a person shoots his own free throws, timed against the meter like a jumper', () => {
  const shoot = (seed, hold) => {
    let from = -1;
    const { events } = drive(
      S.sampleStretch(seed, {
        people: ['Home'],
        restart: 'free-throw',
        at: { x: 5.79, z: 0 },
        clockRuns: false,
        freeThrows: { shooter: 'Home-PG', count: 1, oneAndOne: false },
      }),
      (t, f, e) => {
        const p = e.st.players.find((x) => x.controlled);
        if (from < 0 && p && f.ball.holder === p.slot && e.st.ft && t >= e.st.ft.next + 5) from = t;
        return [input('Home', t, { held: from >= 0 && t < from + hold ? B.shoot : 0 })];
      },
      (_, ev) => ev.some((x) => x.t === 'free-throw'),
    );
    return events.find((x) => x.t === 'release')?.grade;
  };
  const ideal = H.HOOPS_MOVES['free-throw'].hold[0] + 1;
  assert.equal(shoot('ft', ideal), 'perfect');
  assert.equal(shoot('ft', 3), 'very-early');
  assert.equal(shoot('ft', 1e6), 'very-late', 'held until it went anyway');
});

test('the lead official holds and delivers both free throws before the shooter takes them', () => {
  const e = new HE.HoopsLive();
  e.start(S.sampleStretch('ref-delivery', {
    restart: 'free-throw',
    clockRuns: false,
    freeThrows: {
      shooter: 'Home-PG', count: 2, oneAndOne: false,
      then: { restart: 'inbound-side', ball: 'Home', at: { x: 5.79, z: 7.62 } },
    },
  }));
  const held = () => e.now.freeThrow?.official;
  assert.equal(held().feedAt, -1);
  assert.equal(e.now.ball.holder, -1);
  const delivered = new Set();
  const received = new Set();
  let shots = 0;
  let lastRelease = 0;
  for (let n = 0; n < 1800 && !e.result; n++) {
    const frame = e.now;
    const feed = held();
    if (feed && feed.arrivesAt === undefined) {
      const ref = frame.officials[feed.slot];
      assert.ok(Math.hypot(ref.x - frame.ball.x, ref.z - frame.ball.z) < 0.75);
    }
    if (feed?.arrivesAt !== undefined) {
      if (!delivered.has(feed.arrivesAt)) {
        assert.equal(frame.tick, feed.feedAt + H.FREE_THROW_FEED_RELEASE);
        const ref = frame.officials[feed.slot];
        assert.ok(Math.hypot(ref.x - frame.ball.x, ref.z - frame.ball.z) < 0.68);
        delivered.add(feed.arrivesAt);
        lastRelease = feed.arrivesAt;
      }
      assert.equal(frame.ball.holder, -1);
      assert.equal(frame.ball.state, 'dead');
    }
    if (frame.freeThrow?.receivedAt === frame.tick) {
      assert.equal(frame.tick, lastRelease);
      assert.equal(frame.ball.holder, frame.freeThrow.shooter);
      received.add(frame.tick);
    }
    e.step([]);
    shots += e.events.filter((event) => event.t === 'free-throw').length;
  }
  assert.equal(delivered.size, 2);
  assert.equal(received.size, 2);
  assert.equal(shots, 2);
});

test('a human shooter uses their routine and a shot pressed on a bounce waits for the gather', () => {
  const e = new HE.HoopsLive();
  e.start(S.sampleStretch('manual-free-throw-routine', {
    people: ['Home'], restart: 'free-throw', clockRuns: false,
    freeThrows: { shooter: 'Home-PG', count: 1, oneAndOne: false },
  }));
  const shooter = e.st.players[e.st.ft.shooter];
  let bounce;
  for (let n = 0; n < 700; n++) {
    if (shooter.move === 'free-throw-routine') {
      bounce = H.freeThrowBounceAt(shooter.freeThrowStyle, shooter.cursor + 1);
      if (bounce) break;
    }
    e.step([]);
  }
  assert.ok(bounce, 'the manual routine reached a filmed bounce');
  e.step([input('Home', e.now.tick + 1, { held: B.shoot })]);
  assert.equal(shooter.move, 'free-throw-routine');
  assert.ok(e.st.ft.queuedShot);
  for (let n = 0; n < 60 && shooter.cursor < bounce[1] - 1; n++)
    e.step([input('Home', e.now.tick + 1, { held: B.shoot })]);
  e.step([input('Home', e.now.tick + 1, { held: B.shoot })]);
  assert.equal(shooter.move, 'free-throw');
  assert.equal(e.now.meter.by, shooter.slot);
});

test('an official settles a dead ball and hands it over at either designated inbound spot', () => {
  for (const restart of ['inbound-side', 'inbound-baseline']) {
    const e = new HE.HoopsLive();
    const setup = S.sampleStretch(restart, {
      restart, ball: 'Home', clockRuns: false,
      at: restart === 'inbound-side' ? { x: 7.5, z: 7.62 } : { x: 0, z: 3.35 },
    });
    e.start(setup);
    const [x, z] = e.inboundSpot();
    const previous = e.now;
    previous.ball = { ...previous.ball, x: x - 1.4, y: 0.9, z: z - 0.35, holder: -1 };
    e.start({ ...setup, from: { frame: previous, bodies: structuredClone(e.st.players) } });
    assert.ok(e.now.inbound.official.collecting);
    let carried = false;
    let handing = false;
    for (let n = 0; n < 850 && e.now.inbound?.count < 0; n++) {
      const frame = e.now;
      const official = frame.inbound.official;
      carried ||= !official.collecting;
      handing ||= official.feedAt >= 0;
      assert.equal(frame.ball.holder, -1);
      assert.equal(frame.inbound.count, -1);
      e.step([]);
    }
    assert.ok(carried && handing, restart);
    assert.equal(e.now.inbound.count, e.now.tick, 'the five-second count starts on receipt');
    assert.equal(e.now.ball.holder, e.now.inbound.by);
    assert.equal(e.now.inbound.official.arrivesAt, e.now.tick);
    const count = e.now.tick;
    let passed = false;
    for (let n = 0; n < 340 && !e.result; n++) {
      e.step([]);
      passed ||= e.now.ball.state === 'pass';
      if (e.now.inbound) assert.ok(e.now.inbound.count === count || e.now.inbound.count === -1);
    }
    assert.ok(passed, 'the inbound pass leaves without another official handoff');
  }
});

test('a teammate key directs an inbound to the named player', () => {
  const e = new HE.HoopsLive();
  e.start(wing('direct-inbound'));
  const controls = new HI.HoopsControls('Home', true);
  for (let n = 0; n < 850 && e.now.inbound?.count < 0; n++)
    e.step([input('Home', e.now.tick + 1)]);
  assert.ok(e.now.inbound?.count >= 0);
  const { by } = e.now.inbound;
  const targets = controls.targets(e.now);
  assert.equal(targets.length, 4);
  assert.ok(!targets.includes(by));
  const controlled = controls.me(e.now);
  const index = targets.findIndex((slot) => slot !== controlled);
  assert.ok(index >= 0);
  const key = {
    ...PI.emptySnapshot('keyboard'),
    target: PI.teammateKeyIndex(`Digit${index + 1}`, PI.DEFAULT_KEYS),
  };
  controls.frame(key, e.now, 0, 1 / 60);
  e.step([controls.input(key, e.now, e.now.tick + 1)]);
  for (let n = 0; n < 85 && !e.result && e.now.ball.state !== 'pass'; n++)
    e.step([input('Home', e.now.tick + 1)]);
  assert.equal(e.now.ball.state, 'pass');
  assert.equal(e.st.receiver, targets[index]);
});

test('the game runner: a person approves the staff subs, and a foul-out waits on a choice', () => {
  const g = new G.HoopsGame({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    seed: 'subs',
    people: ['Home'],
    autoSubs: [],
  });
  const out = g.floor.Home[1];
  // play until a whistle (not a make), then give him his fifth
  for (let n = 0; n < 400; n++) {
    const setup = g.setup(),
      e = new HE.HoopsLive();
    e.start(setup);
    for (let k = 0; k < 20000 && !e.result; k++) e.step([]);
    const r = e.result,
      whistle = r.next && r.next.restart !== 'after-make' && r.next.restart !== 'free-throw';
    if (whistle) r.after.fouls = { ...r.after.fouls, [out]: 5 };
    const brk = g.apply(setup, r);
    if (!whistle || brk) continue;
    assert.ok(g.subsOpen);
    assert.ok(g.floor.Home.includes(out), 'nobody takes him off for the person');
    assert.ok(g.waiting(), 'the game waits on the choice');
    const pick = g.suggested.find((x) => x.out === out && x.why === 'fouled-out');
    assert.ok(pick, 'the staff suggests his replacement');
    assert.ok(g.swap('Home', out, pick.in));
    assert.ok(!g.waiting());
    assert.ok(!g.swap('Home', g.floor.Home[2], g.floor.Home[3]), 'only a bench man comes in');
    return;
  }
  assert.fail('no whistle');
});

test('the camera: every camera keeps the person and the ball on screen, never cuts in live play, and flips with the ball', () => {
  for (const cam of HC.CAMERAS) {
    let off = 0,
      step = 0,
      flipped = 0,
      behind = 0;
    for (let i = 0; i < 4; i++) {
      const e = new HE.HoopsLive();
      e.start(S.sampleStretch('cam' + i, { people: ['Home'] }));
      const c = new HC.HoopsCamera(HC.defaultSettings(cam));
      let last = null,
        poss = null,
        since = 0;
      for (let n = 0; n < 3000 && !e.result; n++) {
        e.step([input('Home', e.now.tick + 1)]);
        const f = e.now,
          me = f.players.findIndex((p) => p.controlled),
          pose = c.update({ frame: f, me, team: 'Home', aspect: 16 / 9 }, 1 / 60);
        if (last && f.phase === 'live')
          step = Math.max(step, Math.hypot(...pose.pos.map((v, k) => v - last[k])));
        last = pose.pos;
        if (poss && f.possession && f.possession !== poss) since = 0;
        else since++;
        poss = f.possession || poss;
        if (n < 30) continue;
        for (const p of [
          [f.players[me].x, 1, f.players[me].z],
          [f.ball.x, f.ball.y, f.ball.z],
        ]) {
          const s = VC.project(pose.pos, pose.look, pose.fov, 16 / 9, p);
          if (!(s.front && Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1)) off++;
        }
        // a second after a change of possession, a behind camera looks the way the ball goes
        if (since === 60 && !HC.isSidelineCamera(cam)) {
          flipped++;
          if ((pose.look[0] - pose.pos[0]) * f.attack[poss] > 0) behind++;
        }
      }
    }
    assert.equal(off, 0, `${cam}: the person and the ball always in the picture`);
    assert.ok(step < 0.6, `${cam}: moves ${step.toFixed(2)} m in a frame at most, never a cut`);
    assert.equal(behind, flipped, `${cam}: behind the team with the ball after every flip`);
  }
});

test('each basketball camera opens at playing height with a readable lens', () => {
  const e = new HE.HoopsLive();
  e.start(S.sampleStretch('camera-opening', { people: ['Away'] }));
  for (const camera of HC.CAMERAS) {
    const rig = new HC.HoopsCamera(HC.defaultSettings(camera));
    const p = rig.update({ frame: e.now, me: 5, team: 'Away', aspect: 844 / 390 }, 1 / 60);
    assert.ok(p.pos[1] >= 4, camera + ' opens above the floor');
    assert.ok(p.fov < 85, camera + ' opens without a fish-eye lens');
  }
});

test('the free throw camera stays through release and frames the shooter and rim at either end', () => {
  for (const team of ['Home', 'Away']) {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch('free-throw-camera', {
        restart: 'free-throw',
        ball: team,
        clockRuns: false,
        freeThrows: { shooter: team + '-PG', count: 1, oneAndOne: false },
      }),
    );
    let flight = 0;
    const ready = e.now;
    const ref = ready.officials[ready.freeThrow.official.slot];
    for (const mine of [true, false]) {
      const aspect = 844 / 390;
      const p = HS.freeThrowPose(ready, mine, aspect);
      for (const y of [0, 1.9]) {
        const spot = VC.project(p.pos, p.look, p.fov, aspect, [ref.x, y, ref.z]);
        assert.ok(spot.front && Math.abs(spot.x) < 1 && Math.abs(spot.y) < 1);
      }
    }
    for (let n = 0; n < 600 && !e.result; n++) {
      const f = e.now;
      if (f.phase === 'free-throw' && f.ball.state === 'shot') {
        flight++;
        for (const mine of [true, false]) {
          const aspect = 844 / 390,
            p = HS.freeThrowPose(f, mine, aspect);
          const shooter = f.players[f.shooter];
          assert.ok(p);
          for (const q of [
            [f.ball.x, f.ball.y, f.ball.z],
            [f.attack[team] * H.HOOP_X, H.RIM_HEIGHT, 0],
            [shooter.x, 1, shooter.z],
          ]) {
            const s = VC.project(p.pos, p.look, p.fov, aspect, q);
            assert.ok(s.front && Math.abs(s.x) < 1 && Math.abs(s.y) < 1);
          }
        }
      }
      e.step([]);
    }
    assert.ok(flight > 30);
  }
});

test('the camera pieces: springs never overshoot, the zoom holds still on small changes, the stick turns with the locked heading', () => {
  // a move between the screen's cameras eases from the picture that was; into a crew shot, a cut
  const bl = new VC.PoseBlend(),
    A = { pos: [0, 5, 10], look: [0, 0, 0], fov: 40 },
    Bp = { pos: [10, 2, 0], look: [12, 3, 0], fov: 30 };
  bl.update(A, 'play', 1 / 60);
  const first = bl.update(Bp, 'free-throw', 1 / 60);
  assert.ok(Math.hypot(...first.pos.map((v, k) => v - A.pos[k])) < 0.1, 'starts where it was');
  let moved = 0,
    was = first.pos;
  for (let n = 0; n < 40; n++) {
    const p = bl.update(Bp, 'free-throw', 1 / 60);
    moved = Math.max(moved, Math.hypot(...p.pos.map((v, k) => v - was[k])));
    was = p.pos;
  }
  assert.deepEqual(was, Bp.pos, 'there in half a second');
  // eased: never more than half again the average step (14 m over 30 frames)
  assert.ok(moved < 0.75, `${moved.toFixed(2)} m a frame at most`);
  assert.deepEqual(bl.update(A, 'clip', 1 / 60, true).pos, A.pos, 'a cut into a crew shot');
  // a critically damped spring settles without passing its target, at any frame rate
  for (const dt of [1 / 30, 1 / 60, 1 / 144]) {
    let x = 0,
      v = 0,
      prev = 0;
    for (let t = 0; t < 2; t += dt) {
      [x, v] = VC.spring(x, v, 1, 0.25, dt);
      assert.ok(x <= 1 + 1e-9 && x >= prev - 1e-9);
      prev = x;
    }
    assert.ok(Math.abs(1 - x) < 0.01);
  }
  // zoom: nothing under a 10% change, never faster than 6 degrees a second, but it widens fast
  // for what has to stay on screen
  const z = new VC.Zoom(40);
  z.to(42, 1);
  assert.equal(z.fov, 40);
  z.to(50, 1);
  assert.ok(Math.abs(z.fov - 46) < 1e-9);
  z.to(50, 0.1, 55);
  assert.ok(z.fov > 50);
  // the dead zone ignores small moves
  const d = new VC.DeadZone(0.5);
  d.of([0, 0, 0]);
  assert.deepEqual(d.of([0.3, 0, 0.2]), [0, 0, 0]);
  assert.ok(d.of([2, 0, 0])[0] > 1);
  // up on the stick runs the way the camera looks; right is the screen's right
  assert.deepEqual(VC.toField(0, 1, 0), [100, 0]);
  assert.deepEqual(VC.toField(1, 0, 0), [0, 100]);
  assert.deepEqual(VC.toField(0, 1, Math.PI / 2), [0, 100]);
  const [x, y] = [
    VC.project([0, 5, -10], [0, 0, 0], 40, 1.5, [0, 0, 0]),
    VC.project([0, 5, -10], [0, 0, 0], 40, 1.5, [3, 0, 0]),
  ];
  assert.ok(Math.abs(x.x) < 1e-9 && Math.abs(x.y) < 1e-9 && x.front);
  assert.ok(y.x < 0, 'from behind -z, +x is on the screen left');
  // the heading holds while the stick is pushed and the camera turns, and is read again on
  // release or once the camera has been steady
  const a = new VC.StickAngle();
  assert.equal(a.update(0, true, 1 / 60), 0);
  assert.equal(a.update(1, true, 1 / 60), 0, 'held through a turn');
  assert.equal(a.update(1, false, 1 / 60), 1, 'let go: read again');
  assert.equal(a.update(2, true, 1 / 60), 2, 'read as the push starts');
  let got = 0;
  for (let i = 0; i < 10; i++) got = a.update(2.5, true, 1 / 60);
  assert.equal(got, 2);
  for (let i = 0; i < 20; i++) got = a.update(2.5, true, 1 / 60);
  assert.equal(got, 2.5, 'steady for 0.4 s: read again');
  // settings from storage: anything malformed keeps its default
  const s = HC.readSettings({ camera: 'sideline', zoom: 9, autoFlip: 'yes', flipStyle: 'cut' });
  assert.equal(s.camera, 'sideline');
  assert.ok(s.zoom >= 0 && s.zoom <= 4);
  assert.equal(s.autoFlip, HC.defaultSettings('sideline').autoFlip);
  assert.equal(s.flipStyle, 'cut');
  assert.deepEqual(HC.readSettings(null), HC.defaultSettings());
  assert.equal(HC.readSettings({ camera: 'vertical' }).camera, 'game');
  assert.equal(HC.readSettings({ camera: 'high' }).camera, 'broadcast');
});

test('the controls: one input per tick from any device, presses never lost, menus and icon mode never leak onto the floor', () => {
  // a frame with the ball in a Home man's hands (an inbound can be fumbled or tipped: the next
  // stretch then); the person calls the throw-in with his pass, as `drive`
  let frame = null;
  const ended = [];
  for (let k = 0; k < 5 && !frame; k++) {
    const f = new HE.HoopsLive();
    f.start(wing(`ctl${k || ''}`));
    const seen = [];
    for (let n = 0; n < 300 && !ready(f.now); n++) {
      const t = f.now.tick + 1,
        call = f.st.phase === 'set' && f.st.inbounder >= 0 && n % 20 === 19;
      f.step([input('Home', t, call ? { pressed: B.pass, held: B.pass } : {})]);
      seen.push(
        ...f.events.map((v) =>
          v.t === 'out' || v.t === 'pass'
            ? JSON.stringify(v) +
              ` inboundAt ${f.st.inboundAt} ball ${f.st.ball.x.toFixed(1)},${f.st.ball.z.toFixed(1)} ` +
              f.st.players
                .map((o) => `${o.slot}:${o.x.toFixed(1)},${o.z.toFixed(1)}/${o.move}`)
                .join(' ')
            : v.t + (v.kind ? ':' + v.kind : ''),
        ),
      );
    }
    if (ready(f.now)) frame = f.now;
    else
      ended.push(
        `${f.st.phase} ball ${f.st.ball.state} by ${f.st.ball.controller} [${seen.join(' ')}]`,
      );
  }
  assert.ok(frame && ready(frame), `the ball live in a Home man's hands: ${ended.join(' | ')}`);
  const c = new HI.HoopsControls('Home', true),
    snap = (held = [], o = {}) => ({ ...PI.emptySnapshot('xbox'), held: new Set(held), ...o });
  // a tap seen in one drawn frame and let go before the tick still counts
  c.frame(snap(['west']), frame, 0, 1 / 144);
  c.frame(snap(), frame, 0, 1 / 144);
  assert.ok(c.input(snap(), frame, frame.tick + 1).held & B.shoot);
  assert.equal(c.input(snap(), frame, frame.tick + 2).held, 0, 'only once');
  // the same button means its partner on defense
  const d = new HI.HoopsControls('Away', false);
  d.frame(snap(['west']), frame, 0, 1 / 60);
  assert.ok(d.input(snap(['west']), frame, frame.tick + 1).held & B.steal);
  // All four teammate keys name the same slots on the court as the corresponding team cues.
  const defenseFrame = {
    ...frame,
    players: frame.players.map((p) => (p.slot === 5 ? { ...p, controlled: true } : p)),
  };
  for (let i = 0; i < 4; i++) {
    const key = {
      ...PI.emptySnapshot('keyboard'),
      target: PI.teammateKeyIndex(`Digit${i + 1}`, PI.DEFAULT_KEYS),
    };
    const attack = new HI.HoopsControls('Home', true);
    const defense = new HI.HoopsControls('Away', false);
    attack.frame(key, frame, 0, 1 / 60);
    defense.frame(key, defenseFrame, 0, 1 / 60);
    assert.equal(attack.input(key, frame, frame.tick + 1).held, B[`target${i + 1}`]);
    assert.equal(defense.input(key, defenseFrame, frame.tick + 1).pick, 6 + i);
  }
  // his own pass in the air: still his team's ball, so pass held is still pass (the give-and-go)
  const passing = {
    ...frame,
    ball: { ...frame.ball, controller: -1, holder: -1, state: 'pass' },
    possession: '',
    control: 'Home',
  };
  const thrower = new HI.HoopsControls('Home', true);
  thrower.frame(snap(['south']), passing, 0, 1 / 60);
  assert.ok(thrower.input(snap(['south']), passing, frame.tick + 1).held & B.pass);
  assert.equal(thrower.input(snap(['south']), passing, frame.tick + 2).held & B.switch, 0);
  // a menu: D-pad up opens the sets, a face button picks one, and that button never shoots
  c.frame(snap(['up']), frame, 0, 1 / 60);
  assert.equal(c.menu?.kind, 'set');
  c.frame(snap(['west']), frame, 0, 1 / 60);
  assert.equal(c.menu, null);
  const picked = c.input(snap(['west']), frame, frame.tick + 1);
  assert.ok(picked.call.startsWith('set:'), picked.call);
  assert.equal(picked.held & B.shoot, 0);
  c.frame(snap(['west']), frame, 0, 1 / 60);
  assert.equal(
    c.input(snap(['west']), frame, frame.tick + 2).held & B.shoot,
    0,
    'still held, still nothing',
  );
  c.frame(snap(), frame, 0, 1 / 60);
  c.frame(snap(['west']), frame, 0, 1 / 60);
  assert.ok(
    c.input(snap(['west']), frame, frame.tick + 3).held & B.shoot,
    'pressed again, it shoots',
  );
  // icon pass: hold LB, press a teammate's button; letting LB go first never passes again
  c.frame(snap(['lb', 'east']), frame, 0, 1 / 60);
  const icon = c.input(snap(['lb', 'east']), frame, frame.tick + 4);
  assert.ok(icon.held & B.target2 && !(icon.held & B.bounce));
  c.frame(snap(['east']), frame, 0, 1 / 60);
  assert.equal(c.input(snap(['east']), frame, frame.tick + 5).held & (B.bounce | B.target2), 0);
  // the stick turns with the camera: up on the stick with the camera looking along +z
  c.frame(snap([], { stick: [0, 1] }), frame, Math.PI / 2, 1 / 60);
  const run = c.input(snap([], { stick: [0, 1] }), frame, frame.tick + 6);
  assert.deepEqual([run.sx, run.sz], [0, 100]);
  // a sheet or a crew shot over the floor: what was held through it never reaches the floor
  c.hold(snap(['west']));
  c.frame(snap(['west']), frame, 0, 1 / 60);
  assert.equal(c.input(snap(['west']), frame, frame.tick + 7).held & B.shoot, 0, 'held through');
  c.frame(snap(), frame, 0, 1 / 60);
  c.frame(snap(['west']), frame, 0, 1 / 60);
  assert.ok(c.input(snap(['west']), frame, frame.tick + 8).held & B.shoot, 'pressed after');
  // the second stick's flick toward the rim is a hesitation
  const g = new PI.Gestures();
  assert.equal(g.read([0, 1], Math.PI / 2, true, 1 / 60), 'hesitation');
  assert.equal(g.read([0, 1], Math.PI / 2, true, 1 / 60), null, 'once a flick');
  g.read([0, 0], 0, true, 1 / 60);
  assert.equal(g.read([1, 0], Math.PI / 2, true, 1 / 60), 'crossover');
  // keys: rebinding takes the key off whatever had it; a bad stored map keeps its defaults
  const keys = PI.rebind(PI.DEFAULT_KEYS, 'west', 'KeyK');
  assert.deepEqual(keys.west, ['KeyK']);
  assert.ok(!keys.south.includes('KeyK'));
  assert.deepEqual(PI.readKeys({ west: 7, south: ['KeyP'] }).west, PI.DEFAULT_KEYS.west);
  assert.ok(PI.keyboardSnapshot(new Set(['KeyJ', 'KeyW']), PI.DEFAULT_KEYS).held.has('west'));
});

test('the broadcast: a big play is replayed at the next dead ball from frames already held, in slow motion', () => {
  const show = new HS.HoopsShow(['Home', 'Away']);
  const { e, p } = dribbleFloor('broadcast-dunk');
  const frame = e.frame();
  // The broadcast reads the recorded frames and event. Give it a known
  // highlight so this check does not depend on whether the staffs make one.
  for (let i = 0; i <= 240; i++) {
    const tick = frame.tick + i;
    show.record({ ...frame, tick }, i === 145 ? [{ t: 'dunk', by: p.slot, tick }] : []);
    assert.ok(!show.busy(), 'nothing plays while the ball is live');
  }
  show.deadBall();
  const r = show.now();
  assert.ok(r?.clip.kind === 'replay', 'the recorded dunk is replayed');
  const { clip } = r,
    at = (t) => clip.at(t);
  assert.ok(clip.frames.length >= 30 && clip.frames.length <= 8 * 60);
  assert.ok(clip.seconds >= 3 && clip.seconds <= 6, `${clip.seconds} s`);
  // slower than real time all the way, slowest around the peak
  const rate = (t) => (at(t + 0.05) - at(t)) / 0.05 / 60;
  assert.ok(rate(0.2) <= 0.55, 'half speed');
  assert.ok(Math.min(...[1, 1.5, 2, 2.5].map(rate)) <= 0.3, 'quarter speed at the peak');
  // the lead-up plays first: the slow part sits past the middle, not at the start
  const slow = [];
  for (let t = 0; t < clip.seconds - 0.05; t += 0.05) if (rate(t) <= 0.3) slow.push(t);
  const mid = (slow[0] + slow.at(-1)) / 2 / clip.seconds;
  assert.ok(mid > 0.45 && mid < 0.75, `the peak ${Math.round(mid * 100)}% of the way in`);
  assert.ok(slow.at(-1) - slow[0] < 1.6, 'only the peak itself at quarter speed');
  assert.ok(clip.pose(1).focus > 0, 'depth of field on a replay');
  show.skip();
  assert.ok(show.now() === null, 'any button skips it');
});
