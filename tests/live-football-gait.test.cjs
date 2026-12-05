const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

test('football speed changes keep a planted foot across live frames and replay seeks', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { carryFootballGaitClock } = localTypescript(
    path.join(root, 'lib/dynasty/live/football-gait.ts'),
  );
  const { MOVES } = localTypescript(path.join(root, 'lib/dynasty/live/football.ts'));
  const { footballFootTargets } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-footwork.ts'),
  );
  const frames = Array.from({ length: 10 }, (_, tick) => {
    const move = tick < 7 ? 'jog' : 'run';
    const past = 3 + tick * 0.014;
    const player = {
      id: 'receiver',
      move,
      cursor: past * MOVES.jog.ticks,
      cycle: 3,
      since: tick < 7 ? 0 : 7,
      instance: tick < 7 ? 0 : 1,
      dir: 0,
      x: tick * 0.1,
      y: 0,
      z: 0,
      facing: 0,
      vx: tick < 7 ? 4.5 : 5.65,
      vz: 0,
    };
    if (move === 'run') carryFootballGaitClock(player, 'jog', player.cursor, 0);
    assert.equal(player.cycle, 3);
    assert.ok(Math.abs(player.cursor / MOVES[move].ticks - past) < 1e-10);
    return player;
  });
  const ankle = (tick) =>
    footballFootTargets(
      (at) => frames[at],
      frames[Math.floor(tick)],
      0,
      (3 + tick * 0.014) * MOVES[frames[Math.floor(tick)].move].ticks,
      tick,
      1,
    ).find((foot) => foot.foot === 'right');
  const start = ankle(6);
  assert.ok(start.weight > 0.8);
  for (const tick of [7, 7.5, 8]) {
    const result = ankle(tick);
    assert.ok(result.weight > 0.5, 'the shoe stays planted through the change');
    assert.ok(
      result.target.distanceTo(start.target) < 1e-9,
      'the shoe keeps the original field position',
    );
  }
});

test('retiming uses the blended take distance and reverses a shuffle over the same foot', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { carryFootballGaitClock, footballForwardCycleMeters, footballGaitIncrement } =
    localTypescript(path.join(root, 'lib/dynasty/live/football-gait.ts'));
  const { METRES_PER_YARD, MOVES } = localTypescript(
    path.join(root, 'lib/dynasty/live/football.ts'),
  );
  const step = { id: 'receiver', move: 'run', vx: 6.3, vz: 0 };
  const advance = footballGaitIncrement(step, METRES_PER_YARD, 1);
  const stride = footballForwardCycleMeters(step.vx, step.id);
  assert.ok(Math.abs((advance / MOVES.run.ticks) * stride - (6.3 * METRES_PER_YARD) / 60) < 1e-9);
  assert.ok(Math.abs(footballGaitIncrement(step, METRES_PER_YARD, 0.9) - advance / 0.9) < 1e-9);
  assert.equal(
    footballGaitIncrement({ ...step, move: 'tackle-dive' }, METRES_PER_YARD, 1),
    undefined,
  );
  const shuffle = { move: 'shuffle', dir: -1, cursor: 0, cycle: 2 };
  carryFootballGaitClock(shuffle, 'shuffle', MOVES.shuffle.ticks * 2.2, 1);
  assert.ok(Math.abs(shuffle.cursor / MOVES.shuffle.ticks - 2.7) < 1e-9);
});

test('steered cuts and turns retain an authored step without adding rotation to the worker heading', async () => {
  const { Euler, Quaternion } = require('three');
  const { readGlb, tracksFor } = await import('../scripts/asset-motion-inventory.mjs');
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballPlayers, footballRig, footballClipName } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const bank = readGlb(path.join(root, 'public', footballRig.clips));
  for (const move of ['cut', 'turn-run']) {
    for (const take of footballPlayers.binding.moves[move].clips) {
      const [phase] = footballPlayers.phases.get(take);
      assert.ok(phase.to - phase.from < 0.35, take);
      for (const mirror of [false, true]) {
        const name = footballClipName(phase.source, mirror);
        const clip = bank.doc.animations.find((animation) => animation.name === name);
        const motion = tracksFor(bank, clip).find(
          (track) => track.node === 'football_player_motion' && track.property === 'quaternion',
        );
        for (let at = 0; at < motion.values.length; at += 4) {
          const rotation = new Quaternion().fromArray(motion.values, at);
          const yaw = new Euler().setFromQuaternion(rotation, 'YXZ').y;
          assert.ok(Math.abs(yaw) < 0.015, name);
        }
      }
    }
  }
});
