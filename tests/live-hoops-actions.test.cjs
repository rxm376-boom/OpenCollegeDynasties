const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const { HoopsLive, MOVES } = require(path.resolve(dir, 'live/hoops-engine.js'));
const { ANCHORS, AVERAGE_HEIGHT, RIM_HEIGHT } = require(path.resolve(dir, 'live/hoops.js'));
const { arcAt, place, start } = require(path.resolve(dir, 'live/hoops-run.js'));
const { sampleStretch } = require(path.resolve(dir, 'live/sample.js'));

function offense(seed) {
  const e = new HoopsLive();
  e.start(sampleStretch(seed, { restart: 'inbound-side', at: { x: 5, z: 7.62 } }));
  const s = e.st;
  s.phase = 'live';
  s.inbounder = -1;
  s.inPlay = null;
  s.poss.front = true;
  const [by, to] = e.team(s.possession);
  const [rimX, rimZ] = e.rim(by.team);
  const sign = Math.sign(rimX);
  for (const p of s.players) {
    Object.assign(p, { x: -sign * 10, z: (p.slot - 4.5) * 1.35, vx: 0, vz: 0, run: null });
    start(p, MOVES, 'idle', s.tick, { force: true });
  }
  Object.assign(by, { x: rimX - sign * 8, z: rimZ, facing: Math.atan2(3, sign) });
  Object.assign(to, { x: by.x + sign, z: rimZ + 3, facing: Math.atan2(-3, -sign) });
  place(s.ball, by, 'two-hands-chest', ANCHORS, AVERAGE_HEIGHT);
  e.forget();
  return { e, s, by, to, rim: [rimX, RIM_HEIGHT, rimZ] };
}

function until(e, check, ticks = 100) {
  for (let i = 0; i < ticks && !e.result; i++) {
    e.step([]);
    if (check(e.now)) return e.now;
  }
  assert.fail('the committed action reached its next phase');
}

test('a pass publishes the actual flight and catch anchors and replays them from its windup', () => {
  const { e, s, by, to } = offense('action-pass-catch');
  assert.equal(e.pass(by, to, 'chest-pass'), true);
  const windup = until(e, (frame) => frame.action?.phase === 'windup');
  assert.deepEqual([windup.action.by, windup.action.to], [by.slot, to.slot]);
  const restore = new HoopsLive();
  restore.restore(e.save());
  const next = (check) =>
    until(e, (frame) => {
      restore.step([]);
      assert.deepEqual(restore.now.action, frame.action);
      assert.deepEqual(restore.now.ball, frame.ball);
      return check(frame);
    });
  const flight = next((frame) => frame.action?.phase === 'flight');
  assert.equal(flight.action.start, windup.action.start);
  assert.equal(flight.action.at, flight.tick);
  assert.deepEqual(flight.action.source, s.ball.flight.from);
  assert.deepEqual(flight.action.target, arcAt(s.ball, flight.action.arrive));
  assert.equal(flight.action.instance, flight.players[by.slot].instance);
  assert.ok(flight.action.anchor in ANCHORS);

  const catchFrame = next((frame) => frame.action?.kind === 'catch');
  assert.equal(catchFrame.action.phase, 'secure');
  assert.equal(catchFrame.action.by, to.slot);
  assert.equal(catchFrame.action.by, catchFrame.ball.holder);
  assert.equal(catchFrame.action.at, catchFrame.tick);
  assert.equal(flight.action.phase, 'flight', 'published frames retain their original phase');
});

test('a shot publishes the gather and the physical release at the same tick as the ball', () => {
  const { e, s, by, rim } = offense('action-shot-release');
  by.facing = Math.atan2(rim[2] - by.z, rim[0] - by.x);
  assert.equal(e.shoot(by, 'three'), true);
  const gather = until(e, (frame) => frame.action?.phase === 'gather');
  assert.deepEqual(gather.action.target, rim);
  assert.equal(gather.ball.holder, by.slot);
  const flight = until(e, (frame) => frame.action?.phase === 'flight');
  assert.equal(flight.action.kind, 'shot');
  assert.equal(flight.action.start, gather.action.start);
  assert.equal(flight.action.at, flight.tick);
  assert.equal(flight.ball.state, 'shot');
  assert.deepEqual(flight.action.source, s.shot.went.from);
  assert.deepEqual(flight.action.target, rim);
});

test('a chase-down block publishes the actual contact point and restores its follow-through', () => {
  const { e, s, by, rim } = offense('action-chase-contact');
  by.facing = Math.atan2(rim[2] - by.z, rim[0] - by.x);
  assert.equal(e.shoot(by, 'three'), true);
  const flight = until(e, (frame) => frame.action?.phase === 'flight');
  const defender = e.team(e.other(by.team))[0];
  start(defender, MOVES, 'block-chase', s.tick - 17, { dir: -1, force: true });
  defender.cursor = MOVES['block-chase'].reach[0].from + 1;
  const before = e.save();
  const point = [s.ball.x, s.ball.y, s.ball.z];
  e.blockShot(defender, by);
  const frame = e.frame();
  assert.equal(frame.ball.state, 'loose');
  assert.equal(frame.action, undefined);
  assert.equal(flight.action.phase, 'flight');
  assert.deepEqual(frame.handContact, {
    by: defender.slot,
    instance: defender.instance,
    at: frame.tick,
    point,
    hand: 'left',
  });
  const restored = new HoopsLive();
  restored.restore(before);
  restored.blockShot(restored.st.players[defender.slot], restored.st.players[by.slot]);
  assert.deepEqual(restored.frame().handContact, frame.handContact);
  restored.restore(e.save());
  assert.deepEqual(restored.frame().handContact, frame.handContact);
  restored.st.tick += 6;
  assert.equal(restored.frame().handContact, undefined);
});
