const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const poseModule = import('../scripts/read-project-ts.mjs').then(({ localTypescript }) =>
  localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/players/basketball-pose-blend.ts'),
  ),
);

test('basketball renders an interrupted blend from the pose visible before the switch', async () => {
  const { basketballPoseLayers } = await poseModule;
  const stance = {
    id: 'guard',
    slot: 0,
    move: 'stance-defense',
    instance: 1,
    since: 1,
    dir: 0,
    cursor: 15,
    x: 0,
    y: 0,
    z: 0,
    facing: 0,
    vx: 0,
    vz: 0,
  };
  const walk = {
    ...stance,
    move: 'walk',
    instance: 2,
    since: 17,
    cursor: 2,
    blend: {
      from: stance.move,
      instance: stance.instance,
      dir: stance.dir,
      cursor: stance.cursor,
      vel: [0, 0],
      start: 17,
      ticks: 6,
    },
  };
  const slide = {
    ...walk,
    move: 'slide',
    instance: 3,
    since: 20,
    dir: 1,
    cursor: 0,
    blend: {
      from: walk.move,
      instance: walk.instance,
      dir: walk.dir,
      cursor: 3,
      vel: [0, 0],
      start: 20,
      ticks: 6,
    },
  };
  const frames = new Map([
    [16, stance],
    [19, walk],
    [20, slide],
  ]);
  const layers = basketballPoseLayers(slide, slide.cursor, [0, 0], 20, (tick) => frames.get(tick));
  assert.deepEqual(
    layers.map(({ from, cursor, at, weight }) => [from, cursor, at, weight]),
    [
      ['slide', 0, undefined, 0],
      ['walk', 3, 19, 0.5],
      ['stance-defense', 15, 16, 0.5],
    ],
  );
});

test('basketball blends a mirrored slide while the engine keeps the same move', async () => {
  const { basketballPoseLayers } = await poseModule;
  const first = {
    id: 'guard',
    slot: 0,
    move: 'slide',
    instance: 1,
    since: 2,
    dir: 1,
    cursor: 8,
    x: 0,
    y: 0,
    z: 0,
    facing: 0,
    vx: 0,
    vz: 2,
  };
  const turn = { ...first, dir: -1, cursor: 9, vz: -2 };
  const frames = new Map([
    [10, first],
    [11, turn],
    [12, turn],
    [13, turn],
    [14, turn],
  ]);
  const history = (tick) => frames.get(tick);
  const weight = (tick) =>
    basketballPoseLayers(turn, turn.cursor, [0, -2], tick, history).map(({ dir, weight }) => [
      dir,
      weight,
    ]);
  assert.deepEqual(weight(11), [
    [-1, 0],
    [1, 1],
  ]);
  const [incoming, outgoing] = basketballPoseLayers(turn, turn.cursor, [0, -2], 11, history);
  assert.deepEqual(incoming.vel, [0, -2]);
  assert.deepEqual(outgoing.vel, [0, 2]);
  assert.deepEqual(weight(14), [
    [-1, 0.5],
    [1, 0.5],
  ]);
  assert.deepEqual(weight(17), [[-1, 1]]);
});
