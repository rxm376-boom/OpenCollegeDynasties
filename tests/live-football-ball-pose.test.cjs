const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Quaternion, Vector3 } = require('three');

const root = path.resolve(__dirname, '..');
const render = 'components/dynasty/live/players/football-ball-pose.ts';
const ball = {
  x: 0,
  y: 1,
  z: 0,
  vx: 20,
  vy: 10,
  vz: 4,
  holder: -1,
  controller: -1,
  anchor: null,
  state: 'pass',
  segment: 7,
  spin: { mode: 'spiral', since: 150 },
};

test('football spirals follow pitch and spin from the recorded clock without moving the ball', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { footballBallRotation } = localTypescript(path.join(root, render));
  const pose = (a, b, tick, k) => footballBallRotation(new Quaternion(), a, b, tick, k, 0);
  const axis = (q) => new Vector3(1, 0, 0).applyQuaternion(q);
  const velocity = new Vector3(ball.vx, ball.vy, ball.vz).normalize();
  const launch = pose(ball, ball, 150, 1);
  const later = pose(ball, ball, 153, 1);
  assert.ok(axis(launch).distanceTo(velocity) < 1e-8);
  assert.ok(axis(later).distanceTo(velocity) < 1e-8, 'roll preserves the spiral’s long axis');
  assert.ok(later.angleTo(launch) > 1, 'a spiral rotates around that axis');
  assert.ok(later.angleTo(pose(ball, ball, 153, 1)) < 1e-7, 'replay seek reproduces the same roll');

  const tipped = { ...ball, vx: -5, segment: 8, spin: { mode: 'tumble', since: 155 } };
  const contact = pose(ball, tipped, 154.8, 0.8);
  assert.ok(Math.abs(axis(contact).y) > 0.98, 'a deflection starts its own end-over-end turn');
  assert.deepEqual([ball.x, ball.y, ball.z], [0, 1, 0]);
});

test('football replay retains the spin clock and the running throw’s selected footwork', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { FootballReel } = localTypescript(path.join(root, 'lib/dynasty/live/football-reel.ts'));
  const reel = new FootballReel();
  const frame = {
    tick: 150,
    clock: 500,
    attack: 1,
    scrimmage: 0,
    toGain: 10,
    playClock: 30,
    poss: 0,
    ready: true,
    carrier: -1,
    target: -1,
    scramble: false,
    key: -1,
    phase: 'live',
    kind: 'scrimmage',
    read: 'air',
    eligible: [],
    paths: [],
    kick: null,
    players: [
      {
        id: 'quarterback',
        slot: 0,
        number: 8,
        x: 1,
        y: 0,
        z: 2,
        facing: 0,
        vx: 0,
        vz: -6,
        move: 'throw-run',
        since: 149,
        cursor: 1,
        instance: 4,
        dir: 1,
        blend: null,
        partner: -1,
        ball: false,
        controlled: true,
        down: false,
        throwFootwork: 1,
      },
    ],
    officials: [],
    ahead: [],
  };
  const flight = [
    ball,
    { ...ball, spin: { mode: 'pitch', since: 151 } },
    { ...ball, spin: { mode: 'tumble', since: 152 } },
  ];
  for (const [index, ball] of flight.entries())
    reel.push({ ...frame, tick: frame.tick + index, ball });
  assert.deepEqual(
    reel.all().map((f) => f.ball.spin),
    flight.map((b) => b.spin),
  );
  assert.deepEqual(reel.at(0).players, frame.players);
  assert.equal(reel.footFrame(150, 0).throwFootwork, frame.players[0].throwFootwork);
  reel.keepBefore(152);
  const { throwFootwork, ...center } = frame.players[0];
  reel.push({
    ...frame,
    tick: 152,
    ball: { ...ball, spin: undefined },
    players: [{ ...center, move: 'snap', underCenterSnap: true }],
  });
  assert.equal(reel.at(2).ball.spin, undefined);
  assert.equal(reel.at(2).players[0].throwFootwork, undefined);
  assert.equal(reel.footFrame(152, 0).underCenterSnap, true);
  reel.keepBefore(152);
  reel.push({
    ...frame,
    tick: 152,
    ball,
    players: [{ ...center, move: 'snap', underCenterSnap: false }],
  });
  assert.equal(reel.at(2).players[0].underCenterSnap, false);
  assert.equal(reel.footFrame(152, 0).underCenterSnap, false);
});

test('left and right rollouts use the matching authored feet and the same throwing hand', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { MOVES, runningThrowFootwork } = localTypescript(
    path.join(root, 'lib/dynasty/live/football.ts'),
  );
  const { footballPlayers, footballRunningThrowTake } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const releases = [
    [[6, 0], '0057', 0.466667],
    [[3, -5], '0027', 0.375],
    [[3, 5], '0043', 0.316667],
    [[-6, 0], '0030', 0.35],
  ];
  for (const [[forward, right], source, marker] of releases) {
    const take = footballRunningThrowTake(runningThrowFootwork(forward, right));
    const [windup] = footballPlayers.phases.get(take);
    assert.equal(windup.source, `football/body-03/player/sequence_${source}`);
    assert.equal(windup.end, MOVES['throw-run'].markers.release);
    assert.equal(windup.to, marker);
    assert.equal(windup.mirror, undefined);
  }
});

test('direct and airborne snaps sample their authored contact and release frames', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { MOVES } = localTypescript(path.join(root, 'lib/dynasty/live/football.ts'));
  const { footballPlayers, footballSnapTake } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-binding.ts'),
  );
  const [centerLead, centerFollow] = footballPlayers.phases.get(footballSnapTake(true));
  const [air] = footballPlayers.phases.get(footballSnapTake(false));
  const [long] = footballPlayers.phases.get('long-snap');
  const progress =
    (MOVES['take-snap'].markers.secure - centerLead.end) / (centerFollow.end - centerLead.end);
  const exchange = centerFollow.from + progress * (centerFollow.to - centerFollow.from);
  assert.match(centerLead.source, /sequence_0093$/);
  assert.ok(Math.abs(exchange - 0.13125) < 1e-12);
  for (const [move, phase] of [
    ['snap', air],
    ['long-snap', long],
  ]) {
    assert.match(phase.source, /sequence_0092$/);
    assert.equal(phase.end, MOVES[move].markers.release);
    assert.equal(phase.to, 0.109375);
  }
});

test('the returner keeps moving his legs through the wave and catch, and then plants to receive', async () => {
  const { localTypescript } = await import('../scripts/read-project-ts.mjs');
  const { lowerBodyGaitMix, lowerBodyGaitPhase } = localTypescript(
    path.join(root, 'components/dynasty/live/players/football-fielding-motion.ts'),
  );
  const base = { id: 'returner', facing: 0, vx: 3, vz: 0, dir: 0 };
  const wave = { ...base, move: 'fair-catch', since: 51, instance: 5, cursor: 0 };
  const catching = { ...base, move: 'catch-kick', since: 61, instance: 6, cursor: 0 };
  const history = (tick) =>
    tick <= 50
      ? { ...base, move: 'jog', since: 30, instance: 4, cursor: 20 }
      : tick < 61
        ? { ...wave, cursor: tick - 51 }
        : { ...catching, cursor: tick - 61 };
  const phase = (frame, tick) =>
    lowerBodyGaitPhase(frame, tick - frame.since, tick, [3, 0], history);
  assert.equal(phase(wave, 51), 0.5, 'wave starts at the outgoing gait’s phase');
  assert.ok(phase(wave, 59) > phase(wave, 51));
  assert.equal(phase(wave, 61), phase(catching, 61), 'receiving keeps the wave’s step');
  assert.ok(
    Math.abs(phase(catching, 61.5) - (phase(catching, 61) + phase(catching, 62)) / 2) < 1e-12,
    'a replay seek between ticks advances the same gait by half a step tick',
  );
  assert.equal(lowerBodyGaitMix([0.3, 0]), undefined, 'leave the original planted catch in place');
  assert.equal(lowerBodyGaitMix([-3, 0]).parts[0].move, 'backpedal');
  assert.deepEqual(
    lowerBodyGaitMix([0, -3]).parts.find((part) => part.weight === 1),
    { move: 'shuffle', mirror: true, weight: 1 },
  );
});
