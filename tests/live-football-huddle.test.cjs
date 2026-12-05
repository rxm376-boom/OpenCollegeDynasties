const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('football presentation regroups from the last positions and joins the next snap by player', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { huddleMarks, planFootballHuddle } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/football-huddle.ts'),
  );
  const from = {
    tick: 500,
    players: Array.from({ length: 22 }, (_, slot) => ({
      id: String(slot),
      slot,
      x: slot < 11 ? 12 : -12,
      y: 0,
      z: slot % 11,
      facing: 0,
      vx: 0,
      vz: 0,
      move: slot === 0 ? 'on-ground' : 'idle',
      cursor: 0,
      instance: 0,
      dir: 0,
      down: slot === 0,
    })),
  };
  const targets = huddleMarks(from, 0, 0, 1, false);
  const preview = planFootballHuddle(from, targets);
  assert.equal(preview.at(0).players[1].x, from.players[1].x);
  assert.equal(preview.at(0.4).players[0].move, 'get-up');
  assert.equal(preview.at(0.4).players[1].move, 'jog');
  assert.ok(preview.at(0.8).players[1].x < preview.at(0.4).players[1].x);
  assert.deepEqual(preview.at(preview.end).players, targets);

  const onClick = preview.at(0.8);
  const next = {
    tick: 501,
    players: [...targets.slice(11), ...targets.slice(0, 11)].map((p, slot) => ({
      ...p,
      id: slot === 0 ? 'substitute' : p.id,
      slot,
      x: p.x + 0.18,
    })),
  };
  const join = planFootballHuddle(onClick, next.players, next, true);
  assert.equal(join.at(0).players[0].x, onClick.players[11].x);
  assert.equal(join.at(0).players[11].x, onClick.players[0].x);
  assert.deepEqual(join.at(join.end).players, next.players);
  assert.equal(from.players[0].move, 'on-ground');
});
