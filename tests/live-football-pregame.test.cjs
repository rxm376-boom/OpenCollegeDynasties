const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('football pregame advances strides, brings captains to a stop, and replaces the kickoff setup', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballPregame, TUNNEL_SECONDS, RUNOUT_SECONDS } = localTypescript(
    path.resolve(__dirname, '../components/dynasty/live/football-pregame.ts'),
  );
  const kickoff = {
    players: Array.from({ length: 22 }, (_, slot) => ({
      id: `kickoff-player-${slot}`,
      slot,
      move: 'stance-kicker',
      y: 1,
    })),
    ball: { state: 'kick', holder: 0, controller: 0, anchor: 'snap-ground' },
    kick: { stage: 'aim' },
    paths: [{ slot: 0 }],
  };
  const show = (stage, seconds) => footballPregame(kickoff, stage, seconds, true);
  const early = show('runout', 0.3);
  const late = show('runout', 0.7);
  assert.equal(early.visible.filter(Boolean).length, 11);
  const [first, next] = [early, late].map((shot) => shot.frame.players[0]);
  assert.equal(first.move, 'run');
  assert.ok(next.x > first.x && next.cursor > first.cursor && next.vx > 0);
  assert.equal(next.y, 0);

  const approach = show('runout', TUNNEL_SECONDS + 1);
  assert.equal(approach.visible.filter(Boolean).length, 6);
  assert.equal(approach.frame.players[0].move, 'walk');
  assert.ok(approach.frame.players[0].vx > 0 && approach.frame.players[11].vx < 0);
  assert.ok(approach.history(40, 0).cursor < approach.frame.players[0].cursor);

  const arrived = show('runout', RUNOUT_SECONDS);
  const toss = show('toss', 0);
  for (const p of toss.frame.players.filter(({ slot }) => toss.visible[slot])) {
    assert.equal(p.move, 'idle');
    assert.equal(p.vx, 0);
    assert.equal(p.y, 0);
    assert.deepEqual(p, arrived.frame.players[p.slot]);
  }
  assert.equal(toss.frame.officials.length, 1);
  assert.equal(toss.frame.officials[0].move, 'official-stand');
  assert.equal(toss.frame.ball.state, 'dead');
  assert.equal(toss.frame.ball.holder, -1);
  assert.equal(toss.frame.kick, null);
  assert.deepEqual(toss.frame.paths, []);
  assert.equal(kickoff.ball.state, 'kick');
});
