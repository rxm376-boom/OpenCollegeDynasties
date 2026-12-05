const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const out = require('./dynasty-build.cjs')();
require(path.resolve(out, 'engine.js'));
const { HoopsLive } = require(path.resolve(out, 'live/hoops-engine.js'));
const { sampleStretch } = require(path.resolve(out, 'live/sample.js'));
const { ANCHORS, AVERAGE_HEIGHT, HOOPS_MOVES } = require(path.resolve(out, 'live/hoops.js'));
const { place } = require(path.resolve(out, 'live/hoops-run.js'));

function standingHandler() {
  const engine = new HoopsLive();
  engine.start(sampleStretch('dribble-presentation', { restart: 'inbound-side' }));
  const state = engine.st;
  const handler = engine.team(state.possession)[0];
  state.phase = 'live';
  state.inbounder = -1;
  Object.assign(handler, {
    move: 'idle',
    cursor: 0,
    facing: 0,
    y: 0,
    vx: 0,
    vz: 0,
    controlled: true,
    picked: false,
  });
  return { engine, state, handler };
}

test('the first dribble continues on the side that shielded the ball', () => {
  for (const anchor of ['rip-low', 'swing-high']) {
    for (const [hand, dir] of [
      ['right', 1],
      ['left', -1],
    ]) {
      const { engine, state, handler } = standingHandler();
      // Put the ball on the opposite side from what the default sideline rule would select.
      handler.z = state.attack[handler.team] * dir;
      handler.dir = dir;
      place(state.ball, handler, anchor, ANCHORS, AVERAGE_HEIGHT);
      handler.grab = null;
      // Wait for a high swing to come down to a playable height.
      state.ball.y = Math.min(
        state.ball.y,
        (ANCHORS['two-hands-chest'].at[1] * handler.height) / AVERAGE_HEIGHT,
      );
      engine.dribble(handler);
      assert.equal(state.ball.state, 'dribble');
      assert.equal(handler.dribble.hand, hand, anchor);
    }
  }
});

test('the first low dribble descends from the displayed grip and meets the real floor bounce', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { courtPicture } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-presentation.ts'),
  );
  const { engine, state, handler } = standingHandler();
  engine.pushHow = (_, hand) => ({ hand, guard: true });
  place(state.ball, handler, 'two-hands-chest', ANCHORS, AVERAGE_HEIGHT);
  handler.grab = null;
  const held = engine.frame();
  state.tick++;
  engine.dribble(handler);
  const pushed = engine.frame();
  const from = courtPicture(pushed, held, courtPicture(held));
  assert.equal(from.frame.ball.y, held.ball.y);

  const { top, floor } = handler.dribble;
  const next = {
    ...pushed,
    tick: pushed.tick + 1,
    ball: { ...pushed.ball, y: top - 0.06 },
  };
  const descent = courtPicture(next, pushed, from);
  assert.ok(descent.frame.ball.y > held.ball.y - 0.13);
  assert.ok(descent.frame.ball.y < held.ball.y);

  const impact = {
    ...next,
    tick: pushed.tick + Math.ceil(floor),
    ball: { ...next.ball, y: 0.12 },
  };
  assert.equal(courtPicture(impact, next, descent).frame.ball.y, impact.ball.y);
});

test('a dribble cut keeps its measured shoe on the court and steps off with the free foot', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { basketballCutExitFoot, basketballCutFootTargets, basketballCutLoad } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-footwork.ts'),
  );
  const { courtPicture } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/basketball-presentation.ts'),
  );
  const { engine, handler } = standingHandler();
  const initial = engine.frame();
  const slot = initial.players.findIndex((p) => p.id === handler.id);
  const plantTick = HOOPS_MOVES.crossover.markers.plant;
  assert.ok(
    basketballCutLoad('crossover', plantTick, 1) > basketballCutLoad('crossover', plantTick, 0),
  );
  assert.equal(basketballCutLoad('hesitation', HOOPS_MOVES.hesitation.markers.plant, 1), 0);
  const end = HOOPS_MOVES.crossover.ticks;
  for (const mirror of [false, true]) {
    const clip = 'crossover:1';
    const foot = mirror ? 'right' : 'left';
    const player = (tick) => ({
      ...initial.players[slot],
      move: 'crossover',
      dir: mirror ? -1 : 1,
      instance: 5,
      since: 0,
      cursor: tick,
      x: 0.03 * tick,
      z: 0,
      y: 0,
      facing: 0.04 * tick,
    });
    const support = (tick) =>
      basketballCutFootTargets(player, player(tick), slot, tick, 1, { clip, mirror }, tick);
    // This wider take plants its support shoe from tick 10 through the end of the move.
    const [plant] = support(13);
    const [moving] = support(14);
    assert.equal(plant.foot, foot);
    assert.ok(plant.weight > 0.99);
    assert.ok(moving.pos.distanceTo(plant.pos) < 1e-6);
    assert.deepEqual(support(end), []);

    const prior = { ...initial, tick: end, players: initial.players.slice() };
    prior.players[slot] = player(end);
    const now = { ...prior, tick: end + 1, players: prior.players.slice() };
    now.players[slot] = {
      ...player(now.tick),
      move: 'jog',
      cursor: 0,
      since: now.tick,
      instance: 6,
      vx: 3,
      vz: 0,
    };
    const result = courtPicture(now, prior, courtPicture(prior), (p, cursor) =>
      p.slot === slot ? basketballCutExitFoot(clip, cursor, mirror) : undefined,
    );
    const phase = result.frame.players[slot].cursor / HOOPS_MOVES.jog.ticks;
    assert.ok(Math.abs(phase - (foot === 'left' ? 0.42 : 0.015)) < 1e-6);
    assert.equal(now.players[slot].cursor, 0);
  }
  // The original crossover finishes on the other shoe from the wide stance take.
  assert.equal(basketballCutExitFoot('crossover:0', end, false), 'right');
});

test('an off-ball cut plays one directional plant and carries that foot into the next stride', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const root = path.resolve(__dirname, '../components/dynasty/live/players');
  const { basketballCutExitFoot, basketballCutFootTargets } = localTypescript(
    path.join(root, 'basketball-footwork.ts'),
  );
  const { basketballPhases } = localTypescript(path.join(root, 'basketball-binding.ts'));
  const clip = 'cut:0';
  const [phase] = basketballPhases[clip];
  assert.ok((phase.to - phase.from) * 60 < HOOPS_MOVES.cut.ticks * 1.5);
  for (const mirror of [false, true]) {
    const p = (tick) => ({
      id: 'off-ball cutter',
      move: 'cut',
      since: 0,
      instance: 1,
      cursor: tick,
      dir: mirror ? -1 : 1,
      x: 0.025 * tick,
      y: 0,
      z: 0,
      facing: 0.08 * tick,
    });
    const targets = (tick) =>
      basketballCutFootTargets(p, p(tick), 0, tick, 1, { clip, mirror }, tick);
    const [plant] = targets(4);
    assert.equal(plant.foot, mirror ? 'left' : 'right');
    assert.equal(plant.weight, 1);
    assert.ok(targets(5)[0].pos.distanceTo(plant.pos) < 1e-6);
    assert.deepEqual(targets(HOOPS_MOVES.cut.ticks), []);
    assert.equal(basketballCutExitFoot(clip, HOOPS_MOVES.cut.ticks, mirror), plant.foot);
  }
});
