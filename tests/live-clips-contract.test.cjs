// The model and animation contract (lib/dynasty/live/clips.ts): a reference athlete built from
// each sport's motion data passes the clip check over every move, and each kind of misfit a
// real clip can have is caught by the check that owns it. The sport clip checks run the same
// check on the built models once they exist.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const FE = require(path.resolve(dir, 'live/football-engine.js')),
  HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  F = require(path.resolve(dir, 'live/football.js')),
  H = require(path.resolve(dir, 'live/hoops.js')),
  C = require(path.resolve(dir, 'live/clips.js')),
  { framePoseLayers } = require(path.resolve(dir, 'live/pose-layers.js'));
const reference = require('./live-clips-reference.cjs');

test('an interrupted move or signal keeps the visible pose, with the same weights on replay', () => {
  const stand = {
    move: 'stand',
    cursor: 8,
    dir: 0,
    instance: 1,
    since: 3,
    vx: 0,
    vz: 0,
    facing: 0,
  };
  const run = {
    ...stand,
    move: 'run',
    cursor: 5,
    instance: 2,
    since: 14,
    vx: 3,
    blend: { from: 'stand', cursor: 8, instance: 1, dir: 0, vel: [0, 0], start: 14, ticks: 8 },
  };
  const signal = {
    ...run,
    move: 'signal',
    dir: -1,
    cursor: 0,
    instance: 4,
    since: 18,
    blend: { from: 'run', cursor: 6, instance: 2, dir: 0, vel: [3, 0], start: 18, ticks: 8 },
  };
  const frames = new Map([
    [13, stand],
    [17, run],
    [18, signal],
  ]);
  const live = framePoseLayers(signal, 0, [3, 0], 18, (tick) => frames.get(tick));
  assert.deepEqual(
    live.map(({ from, cursor, weight }) => [from, cursor, weight]),
    [
      ['signal', 0, 0],
      ['run', 6, 0.5],
      ['stand', 8, 0.5],
    ],
  );
  const replay = structuredClone(frames);
  assert.deepEqual(
    framePoseLayers(replay.get(18), 0, [3, 0], 18, (tick) => replay.get(tick)),
    live,
  );
  const midway = framePoseLayers(signal, 4, [0, 0], 22, (tick) => frames.get(tick));
  assert.deepEqual(
    midway.map(({ weight }) => weight),
    [0.5, 0.25, 0.25],
  );
  assert.deepEqual(
    framePoseLayers(signal, 8, [0, 0], 26, (tick) => frames.get(tick)).map(({ weight }) => weight),
    [1],
  );
});

const sports = {
  football: { moves: F.MOVES, anchors: F.ANCHORS, gravity: H.GRAVITY / 0.9144, unit: 0.9144 },
  basketball: { moves: H.HOOPS_MOVES, anchors: H.ANCHORS, gravity: H.GRAVITY, unit: 1 },
};
const show = (fails) =>
  fails
    .slice(0, 8)
    .map(
      (f) =>
        `${f.check} ${f.move} ${f.clip} side ${f.side ?? ''} tick ${f.tick ?? ''} off ${f.off ?? ''}: ${f.detail}`,
    )
    .join('\n');
/** A clip with one node moved by `by` (sport units) on ticks `when` picks. */
const nudge = (clip, node, by, when = () => true) => ({
  ...clip,
  at: (n, t) => {
    const p = clip.at(n, t);
    return n === node && when(t) ? p.map((x, i) => x + by[i]) : p;
  },
});
const withClip = (ref, name, clip) => ({
  ...ref.lib,
  clips: { ...ref.lib.clips, [name]: clip },
});
const checks = (fails) => new Set(fails.map((f) => f.check));

for (const [name, sport] of Object.entries(sports)) {
  const ref = reference(dir, sport),
    u = 1 / sport.unit,
    entries = Object.entries(sport.moves),
    find = (pred) => entries.find(([, m]) => pred(m)),
    run = (lib = ref.lib, binding = ref.binding, chains) =>
      C.checkClips(sport, binding, lib, chains);

  test(`${name}: a library that fits the engine's motion data passes every check`, () => {
    const fails = run(ref.lib, ref.binding, [
      ['idle', entries.find(([, m]) => m.kind === 'once')[0]],
    ]);
    assert.equal(fails.length, 0, show(fails));
  });

  test(`${name}: every move needs a clip, and every clip a move`, () => {
    const [move] = entries[0];
    const moves = { ...ref.binding.moves };
    delete moves[move];
    const fails = run(ref.lib, { ...ref.binding, moves });
    assert.ok(
      fails.some((f) => f.check === 'coverage' && f.move === move),
      show(fails),
    );
    assert.ok(
      fails.some((f) => f.check === 'coverage' && f.clip === move && !f.move),
      'its clip is unused',
    );
    const extra = run(withClip(ref, 'spare', ref.lib.clips[move]));
    assert.ok(
      extra.some((f) => f.check === 'coverage' && f.clip === 'spare'),
      show(extra),
    );
  });

  test(`${name}: a clip's length is its move's ticks`, () => {
    const [move] = find((m) => m.kind === 'once');
    const fails = run(
      withClip(ref, move, { ...ref.lib.clips[move], ticks: sport.moves[move].ticks + 2 }),
    );
    assert.deepEqual([...checks(fails)], ['length'], show(fails));
  });

  test(`${name}: the ball-centre helper sits on each keyframe's anchor and on the eased path`, () => {
    const [move, def] = find((m) => m.kind !== 'loop' && m.ball && m.ball.length >= 2);
    const [t, a] = def.ball[def.ball.length - 1],
      helper = ref.binding.ball[a];
    const fails = run(
      withClip(
        ref,
        move,
        nudge(ref.lib.clips[move], helper, [0.1 * u, 0, 0], (x) => x === t),
      ),
    );
    assert.ok(
      fails.some((f) => f.check === 'ball' && f.move === move && f.tick === t),
      show(fails),
    );
    // the wrist itself is never expected at the ball: moving a hand changes nothing
    const hand = run(withClip(ref, move, nudge(ref.lib.clips[move], 'hand-r', [0.2 * u, 0, 0])));
    assert.ok(!hand.some((f) => f.check === 'ball'), show(hand));
  });

  test(`${name}: a loop that keeps the ball holds its helper on the anchor all cycle`, () => {
    const [move, def] = find((m) => m.kind === 'loop' && m.ball && m.ball.length);
    const helper = ref.binding.ball[def.ball[0][1]],
      late = Math.floor(def.ticks / 2);
    const fails = run(
      withClip(
        ref,
        move,
        nudge(ref.lib.clips[move], helper, [0.1 * u, 0, 0], (x) => x === late),
      ),
    );
    assert.ok(
      fails.some((f) => f.check === 'ball' && f.move === move && f.tick === late),
      show(fails),
    );
  });

  test(`${name}: the movement root stays put under the stick, apart from the pelvis's sway`, () => {
    const [move] = find((m) => m.kind === 'once' && m.root === 'stick');
    const c = ref.lib.clips[move],
      drift = {
        ...c,
        root: (t) => ({
          ...c.root(t),
          at: [c.root(t).at[0] + 0.05 * u * t, ...c.root(t).at.slice(1)],
        }),
      };
    const fails = run(withClip(ref, move, drift));
    assert.ok(
      fails.some((f) => f.check === 'root' && f.move === move),
      show(fails),
    );
    const sway = run(withClip(ref, move, nudge(c, 'pelvis', [0.2 * u, -0.05 * u, 0.1 * u])));
    assert.ok(!sway.some((f) => f.move === move), show(sway));
    const far = run(withClip(ref, move, nudge(c, 'pelvis', [0.5 * u, 0, 0])));
    assert.ok(
      far.some((f) => f.check === 'pelvis' && f.move === move),
      show(far),
    );
  });

  test(`${name}: a move's travel stays on its path within its slack`, () => {
    const hit = find((m) => m.root !== 'stick');
    if (!hit) return;
    const [move, def] = hit,
      c = ref.lib.clips[move],
      off = def.root.slack * 2,
      wide = {
        ...c,
        root: (t) => ({
          ...c.root(t),
          at: [c.root(t).at[0], c.root(t).at[1], c.root(t).at[2] + (t > 0 ? off : 0)],
        }),
      };
    const fails = run(withClip(ref, move, wide));
    assert.ok(
      fails.some((f) => f.check === 'travel' && f.move === move),
      show(fails),
    );
  });

  test(`${name}: a jump's root flies the engine's lift between leave and land`, () => {
    const hit = find(
      (m) => m.kind !== 'loop' && m.markers?.leave !== undefined && m.markers?.land !== undefined,
    );
    if (!hit) return;
    const [move] = hit,
      c = ref.lib.clips[move],
      flat = { ...c, root: (t) => ({ ...c.root(t), at: [c.root(t).at[0], 0, c.root(t).at[2]] }) };
    const fails = run(withClip(ref, move, flat));
    assert.ok(
      fails.some((f) => f.check === 'lift' && f.move === move),
      show(fails),
    );
  });

  test(`${name}: a loop closes, and its planted feet hold the ground at its speed`, () => {
    const [move, def] = find((m) => m.kind === 'loop' && m.cycleSpeed);
    const c = ref.lib.clips[move];
    const open = run(
      withClip(
        ref,
        move,
        nudge(c, 'head', [0, 0.05 * u, 0], (t) => t === def.ticks),
      ),
    );
    assert.ok(
      open.some((f) => f.check === 'loop' && f.move === move),
      show(open),
    );
    // a foot carried along with the root instead of left on the ground slides
    const skate = { ...c, at: (n, t) => (n === 'foot-l' ? [0, 0, -0.15 * u] : c.at(n, t)) };
    const fails = run(withClip(ref, move, skate));
    assert.ok(
      fails.some((f) => f.check === 'feet' && f.move === move),
      show(fails),
    );
  });

  test(`${name}: reach holds over the whole window, not only at secure`, () => {
    const [move, def] = find((m) => m.reach && m.reach.some((r) => r.to > r.from));
    const r = def.reach.find((x) => x.to > x.from),
      i = def.reach.indexOf(r),
      last = Math.min(def.ticks, Math.floor(r.to));
    const fails = run(
      withClip(
        ref,
        move,
        nudge(ref.lib.clips[move], `reach-${i}`, [0, 0, r.radius * 3], (t) => t === last),
      ),
    );
    assert.ok(
      fails.some((f) => f.check === 'reach' && f.move === move && f.tick === last),
      show(fails),
    );
  });

  test(`${name}: a pair's contact points meet over the whole window at the alignment`, () => {
    const [move, def] = find((m) => m.kind === 'pair' && m.markers?.contact !== undefined);
    const other = def.partner,
      t = def.ticks;
    const fails = run(
      withClip(
        ref,
        other,
        nudge(ref.lib.clips[other], `contact:${move}/p`, [0, 0.2 * u, 0], (x) => x === t),
      ),
    );
    assert.ok(
      fails.some((f) => f.check === 'contact' && f.move === move && f.tick === t),
      show(fails),
    );
  });

  test(`${name}: only mirror-safe clips mirror, and a mirror must pass on its own`, () => {
    const hit = find(
      (m) => m.sided && (m.ball || []).some(([, a]) => sport.anchors[a].at[2] !== 0),
    );
    if (!hit) return;
    const [move] = hit;
    const moves = { ...ref.binding.moves, [move]: { clips: [move] } };
    const lib = { ...ref.lib, clips: { ...ref.lib.clips } };
    delete lib.clips[`${move}:left`];
    const fails = run(lib, { ...ref.binding, moves });
    assert.ok(
      fails.some((f) => f.check === 'mirror' && f.move === move),
      show(fails),
    );
    const safe = run(lib, { ...ref.binding, moves, mirrorSafe: [...ref.binding.mirrorSafe, move] });
    // marked safe, the mirror still puts the ball in the wrong hand
    assert.ok(
      safe.some((f) => f.check === 'ball' && f.move === move && f.side === -1),
      show(safe),
    );
  });

  test(`${name}: skins and tracks fit whatever rig the sport supplies`, () => {
    const s = ref.lib.rig.skins[0];
    const half = { ...s, weights: Array.from(s.weights, (w) => w / 2) },
      stray = { ...s, joints: [...s.joints, 'tail'] };
    const fails = run({ ...ref.lib, rig: { ...ref.lib.rig, skins: [half, stray] } });
    assert.equal(fails.filter((f) => f.check === 'skinning').length, 2, show(fails));
    const [move] = entries[0];
    const tracked = run(
      withClip(ref, move, {
        ...ref.lib.clips[move],
        targets: [...ref.lib.clips[move].targets, 'tail'],
      }),
    );
    assert.ok(
      tracked.some((f) => f.check === 'targets' && f.move === move),
      show(tracked),
    );
    // no bone count is assumed: a rig with a hundred more bones checks the same
    const big = { ...ref.lib.rig.nodes };
    for (let i = 0; i < 100; i++) big[`finger-${i}`] = 'hand-r';
    assert.equal(run({ ...ref.lib, rig: { ...ref.lib.rig, nodes: big } }).length, 0);
  });

  test(`${name}: no hand or foot passes into the body, in a clip or a blend`, () => {
    const [move] = entries[0];
    const c = ref.lib.clips[move],
      into = { ...c, at: (n, t) => (n === 'hand-r' ? [0, 1.2 * u, 0] : c.at(n, t)) };
    const fails = run(withClip(ref, move, into));
    assert.ok(
      fails.some((f) => f.check === 'body' && f.move === move),
      show(fails),
    );
    const [to, def] = find((m) => m.kind === 'once' && m.ball && m.ball.length);
    const helper = ref.binding.ball[def.ball[0][1]],
      jump = nudge(ref.lib.clips[to], helper, [0, 2 * u, 0], (t) => t === Math.max(1, def.blendIn));
    const blend = run(withClip(ref, to, jump), ref.binding, [['idle', to]]);
    assert.ok(
      blend.some((f) => f.check === 'transition'),
      show(blend),
    );
  });

  test(`${name}: the screen picks the same variant everywhere and turns cursors into clip time`, () => {
    const [move] = find((m) => m.sided);
    const binding = {
      ...ref.binding,
      moves: { ...ref.binding.moves, [move]: { clips: ['a', 'b', 'c'] } },
    };
    const one = C.pickClip(binding, move, 1, 'p17', 4);
    assert.deepEqual(C.pickClip(binding, move, 1, 'p17', 4), one);
    assert.equal(one.mirror, false);
    assert.equal(C.pickClip(binding, move, -1, 'p17', 4).mirror, true);
    const seen = new Set(
      Array.from({ length: 40 }, (_, i) => C.pickClip(binding, move, 1, 'p17', i).clip),
    );
    assert.equal(seen.size, 3, 'every variant gets played');
    const loop = sport.moves[find((m) => m.kind === 'loop')[0]];
    assert.equal(C.clipTime(loop, loop.ticks * 3 + 5), 5);
    const once = sport.moves[find((m) => m.kind === 'once')[0]];
    assert.equal(C.clipTime(once, once.ticks + 9), once.ticks);
    assert.equal(C.clipTime(once, -2), 0);
    const b = { from: move, cursor: 7, dir: -1, instance: 4, vel: [0, 0], start: 10, ticks: 6 };
    assert.equal(C.blendWeight(b, 10), 0);
    assert.equal(C.blendWeight(b, 13), 0.5);
    assert.equal(C.blendWeight(b, 16), 1);
    // the blend's outgoing pose is the variant, side and place the old move had on screen
    assert.deepEqual(C.blendFrom(binding, sport.moves, b, 'p17'), {
      ...C.pickClip(binding, move, -1, 'p17', 4),
      time: C.clipTime(sport.moves[move], 7),
    });
  });
}

// The officials have their own body and clips, held to the same check over their own moves.
const officials = {
  football: { ...sports.football, moves: F.OFFICIAL_MOVES, anchors: {} },
  basketball: { ...sports.basketball, moves: H.OFFICIAL_MOVES, anchors: {} },
};
for (const [name, crew] of Object.entries(officials)) {
  test(`${name}: the officials' own library fits their moves and passes every check`, () => {
    const moves = Object.keys(crew.moves ?? {});
    assert.ok(moves.length > 2, 'the officials have their own moves');
    const players = sports[name].moves;
    assert.deepEqual(
      moves.filter((m) => m in players),
      [],
      'no official move is in the players list',
    );
    const ref = reference(dir, crew),
      fails = C.checkClips(crew, ref.binding, ref.lib);
    assert.equal(fails.length, 0, show(fails));
  });
}

/** Plays the first ten seconds of a stretch with no one at the pad, keeping every frame: enough
 *  move changes to check every blend, without playing the whole stretch. */
function play(engine, setup) {
  engine.start(setup);
  const frames = [engine.now];
  for (let n = 0; n < 600 && !engine.result; n++) {
    engine.step([]);
    frames.push(engine.now);
  }
  return frames;
}
for (const [name, make, setup] of [
  ['football', () => new FE.FootballLive(), (s) => S.sampleSnap(s)],
  ['basketball', () => new HE.HoopsLive(), (s) => S.sampleStretch(s)],
]) {
  test(`${name}: a blend carries the outgoing move's cursor, side, instance and velocity, and a rewind keeps them`, () => {
    const frames = play(make(), setup('blend'));
    let seen = 0,
      moving = 0;
    for (let i = 1; i < frames.length; i++)
      frames[i].players.forEach((p, slot) => {
        const was = frames[i - 1].players[slot];
        // (two moves started on one tick blend from the one shown before them)
        if (!p.blend || p.instance === was.instance) return;
        assert.equal(p.blend.from, was.move, `${p.id} blends from the move he was in`);
        assert.equal(p.blend.dir, was.dir, `${p.id} ${was.move}: the side it was on`);
        assert.equal(p.blend.instance, was.instance, `${p.id} ${was.move}: its instance`);
        // the velocity he left with, in his own frame (forward, right), as the move changed
        const [f, r] = p.blend.vel;
        assert.ok(Number.isFinite(f) && Number.isFinite(r), `${p.id}: a velocity`);
        if (Math.hypot(f, r) > 0.5) moving++;
        seen++;
      });
    // the officials on every frame, in their own moves, with a blend like a player's
    const crew = officials[name].moves;
    for (let i = 1; i < frames.length; i++)
      frames[i].officials.forEach((o, n) => {
        assert.ok(o.move in crew, `official ${n}: ${o.move} is an official's move`);
        const was = frames[i - 1].officials[n];
        if (o.instance !== was.instance) {
          assert.equal(o.blend?.from, was.move, `official ${n} blends from the move he was in`);
        }
      });
    assert.ok(frames[0].officials.length > 0, 'the officials are in the frame');
    assert.ok(seen > 10, `${seen} move changes checked`);
    assert.ok(moving > 0, 'some leave a move on the move');
    // saved mid-stretch and restored, the frames come back with the same blends
    const e = make();
    e.start(setup('blend'));
    const half = Math.floor(frames.length / 2);
    for (let i = 1; i < half; i++) e.step([]);
    const saved = e.save();
    for (let i = 0; i < 20; i++) e.step([]);
    e.restore(saved);
    const after = [];
    while (!e.result && after.length < frames.length - half) {
      e.step([]);
      after.push(e.now);
    }
    const blends = (fs) => fs.map((f) => f.players.map((p) => p.blend));
    assert.deepEqual(blends(after), blends(frames.slice(half)));
  });
}

test('a blend space mixes its clips by speed and heading, with weights that add to one', () => {
  const space = {
    moves: [],
    samples: [
      { clip: 'idle', speed: 0, angle: 0 },
      { clip: 'jog', speed: 3, angle: 0 },
      { clip: 'run', speed: 6, angle: 0 },
      { clip: 'jog-right', speed: 3, angle: Math.PI / 2 },
      { clip: 'run-right', speed: 6, angle: Math.PI / 2 },
    ],
  };
  const w = (speed, angle) => Object.fromEntries(C.spaceWeights(space, speed, angle));
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  assert.deepEqual(w(0, 0), { idle: 1 });
  assert.deepEqual(w(4.5, 0), { jog: 0.5, run: 0.5 });
  assert.deepEqual(w(9, 0), { run: 1 }, 'held at the fastest');
  const half = w(6, Math.PI / 4);
  assert.ok(Math.abs(half.run - 0.5) < 1e-9 && Math.abs(half['run-right'] - 0.5) < 1e-9);
  for (const [s, a] of [
    [1.5, 0.3],
    [5, 1.2],
    [2, -0.4],
    [7, 3],
  ])
    assert.ok(Math.abs(sum(w(s, a)) - 1) < 1e-9, `${s} ${a}`);
  const def = { kind: 'loop', ticks: 40 };
  assert.equal(C.spacePhase(def, 90), 0.25);
  // a velocity in the player's own frame reads as speed and heading off his facing
  const right = C.motionOf([0, 3]);
  assert.ok(Math.abs(right.speed - 3) < 1e-9 && Math.abs(right.angle - Math.PI / 2) < 1e-9);
  assert.deepEqual(C.motionOf([0, 0]), { speed: 0, angle: 0 });
  const ahead = C.localVelocity({ vx: 0, vz: 4, facing: Math.PI / 2 });
  assert.ok(Math.abs(ahead[0] - 4) < 1e-9 && Math.abs(ahead[1]) < 1e-9, 'facing +z, moving +z');
  // a replay that starts mid-transition gets the outgoing weights back from the blend alone
  const binding = { spaces: { run: { ...space, moves: ['jog'] } } },
    blend = { from: 'jog', cursor: 90, dir: 0, instance: 2, vel: [3, 3], start: 0, ticks: 6 };
  const out = C.blendSpaceFrom(binding, { jog: def }, blend);
  const left = C.motionOf([3, 3]);
  assert.ok(Math.abs(left.angle - Math.PI / 4) < 1e-9);
  assert.deepEqual(out.weights, C.spaceWeights(space, left.speed, left.angle));
  assert.equal(out.phase, 0.25);
  assert.equal(C.blendSpaceFrom(binding, { idle: def }, { ...blend, from: 'idle' }), null);
});

test('two-bone IK keeps the bones their lengths, reaches the target and bends toward the pole', () => {
  const root = [0, 1, 0],
    mid = [0.1, 0.5, 0],
    end = [0, 0, 0],
    a = Math.hypot(0.1, 0.5),
    b = Math.hypot(0.1, 0.5),
    len = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const got = C.twoBone(root, mid, end, [0.3, 0.2, 0.1], [1, 0.5, 0]);
  assert.ok(Math.abs(len(root, got.mid) - a) < 1e-9 && Math.abs(len(got.mid, got.end) - b) < 1e-9);
  assert.ok(len(got.end, [0.3, 0.2, 0.1]) < 1e-9, 'the end on the target');
  assert.ok(got.mid[0] > 0.15, 'the knee bends forward, toward the pole');
  const far = C.twoBone(root, mid, end, [0, -5, 0], [1, 0.5, 0]);
  assert.ok(Math.abs(len(root, far.end) - (a + b)) < 1e-6, 'out of reach: straight toward it');
  // a planted foot holds where it planted, and lets go when the clip lifts it
  const lock = new C.FootLock();
  assert.deepEqual(lock.update([1, 0, 0], true), [1, 0, 0]);
  assert.deepEqual(lock.update([1.2, 0, 0], true), [1, 0, 0]);
  assert.deepEqual(lock.update([1.4, 0.1, 0], false), [1.4, 0.1, 0]);
  assert.deepEqual(lock.update([2, 0, 0], true), [2, 0, 0]);
  // the hands meet the ball when it is near the helper, and stay with the clip when it isn't
  assert.deepEqual(C.handPull([0, 1, 0], [0.02, 1, 0], 0.1), [0.02, 0, 0]);
  assert.deepEqual(C.handPull([0, 1, 0], [1, 1, 0], 0.1), [0, 0, 0]);
});

for (const [name, sport] of Object.entries(sports)) {
  const ref = reference(dir, sport),
    run = (lib = ref.lib, binding = ref.binding) => C.checkClips(sport, binding, lib),
    space = ref.binding.spaces.run;

  test(`${name}: a blend space's samples cover its moves' speeds, play in place and in step`, () => {
    const [slow, fast] = space.samples;
    const narrow = run(ref.lib, {
      ...ref.binding,
      spaces: { run: { ...space, samples: [slow] } },
    });
    assert.ok(
      narrow.some((f) => f.check === 'space' && /past the samples/.test(f.detail)),
      show(narrow),
    );
    // a sample whose feet skate at its own speed, and one that starts on the other foot
    const c = ref.lib.clips[fast.clip],
      skate = { ...c, at: (n, t) => (n === 'foot-l' ? [0, 0, -0.15] : c.at(n, t)) };
    const slid = run({ ...ref.lib, clips: { ...ref.lib.clips, [fast.clip]: skate } });
    assert.ok(
      slid.some((f) => f.check === 'space' && /slides/.test(f.detail)),
      show(slid),
    );
    const half = c.ticks / 2,
      late = {
        ...c,
        at: (n, t) =>
          n.startsWith('foot') || n.startsWith('knee') ? c.at(n, t + half) : c.at(n, t),
      };
    const off = run({ ...ref.lib, clips: { ...ref.lib.clips, [fast.clip]: late } });
    assert.ok(
      off.some((f) => f.check === 'space' && /starts its cycle/.test(f.detail)),
      show(off),
    );
  });

  test(`${name}: IK chains are on the rig, joined, and no clip stretches a bone`, () => {
    const [move] = Object.keys(sport.moves),
      c = ref.lib.clips[move],
      long = {
        ...c,
        at: (n, t) =>
          n === 'hand-r' && t > 0 ? [0.6, 1 / sport.unit, 0.3 / sport.unit] : c.at(n, t),
      };
    const fails = run({ ...ref.lib, clips: { ...ref.lib.clips, [move]: long } });
    assert.ok(
      fails.some((f) => f.check === 'chain' && f.move === move),
      show(fails),
    );
    const loose = run(ref.lib, {
      ...ref.binding,
      chains: {
        ...ref.binding.chains,
        arms: [['shoulder-l', 'knee-l', 'hand-l'], ref.binding.chains.arms[1]],
      },
    });
    assert.ok(
      loose.some((f) => f.check === 'chain' && /one chain/.test(f.detail)),
      show(loose),
    );
  });
}
