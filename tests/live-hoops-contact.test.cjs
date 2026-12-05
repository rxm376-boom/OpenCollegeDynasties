const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const { HoopsLive } = require(path.resolve(dir, 'live/hoops-engine.js'));
const { sampleStretch } = require(path.resolve(dir, 'live/sample.js'));
const { HOOPS_MOVES, ANCHORS, AVERAGE_HEIGHT } = require(path.resolve(dir, 'live/hoops.js'));
const { place, start } = require(path.resolve(dir, 'live/hoops-run.js'));

function screenFloor(seed) {
  const e = new HoopsLive();
  e.start(
    sampleStretch(seed, { restart: 'inbound-side', at: { x: 6, z: 7.62 }, clockRuns: false }),
  );
  const s = e.st;
  s.phase = 'live';
  s.inbounder = -1;
  s.inPlay = null;
  // Leave the ordinary collisions, moves and rules on. The players are already in the planned
  // spots for this screen so no tactical decision needs to move them before the contact.
  e.think = () => {};
  const [handler, screener] = e.team(s.possession);
  const [defender] = e.team(e.other(s.possession));
  for (const p of s.players) {
    Object.assign(p, { x: -3, z: -6 + p.slot * 1.3, y: 0, vx: 0, vz: 0, up: false, run: null });
    start(p, HOOPS_MOVES, 'idle', s.tick, { force: true });
  }
  Object.assign(handler, { x: 8, z: -4, facing: 0 });
  Object.assign(screener, { x: 5, z: 0, facing: 0 });
  const hit = (normal, tangent = 0) =>
    Object.assign(defender, {
      x: screener.x + screener.radius + defender.radius - 0.04,
      z: 0,
      facing: Math.PI,
      vx: -normal,
      vz: tangent,
    });
  start(screener, HOOPS_MOVES, 'set-screen', s.tick, { force: true });
  place(s.ball, handler, 'two-hands-chest', ANCHORS, AVERAGE_HEIGHT);
  return { e, s, screener, defender, hit };
}

test('a square planted screen resolves one contact and keeps its paired recovery on rewind', () => {
  const { e, s, screener, defender, hit } = screenFloor('shared-screen-square');
  hit(3.4);
  e.step([]);
  const [pair] = s.contacts.active;
  assert.equal(e.events.filter((event) => event.t === 'screen').length, 1);
  assert.deepEqual([pair.screener, pair.defender], [screener.slot, defender.slot]);
  assert.equal(pair.start, defender.since);
  assert.equal(pair.reactedAt, defender.since);
  assert.equal(pair.impact, 3.4);
  assert.equal(screener.move, 'set-screen', 'the offense keeps its original screen');
  assert.equal(screener.partner, -1, 'the wall solver is still active between these bodies');
  assert.equal(defender.move, 'screened-off');
  assert.equal(defender.partner, screener.slot);
  assert.equal(defender.vx, 0, 'the wall solver stopped his closing momentum');
  assert.ok(defender.x - screener.x >= defender.radius + screener.radius - 1e-8);

  const impactFrame = e.now;
  const published = structuredClone(impactFrame.contacts);
  assert.deepEqual(published, [pair]);
  hit(4.1);
  const restored = new HoopsLive();
  restored.restore(e.save());
  restored.think = () => {};
  e.step([]);
  restored.step([]);
  assert.ok(!e.events.some((event) => event.t === 'screen'), 'a repeated impact is the same pair');
  assert.equal(defender.since, pair.start, 'the reaction does not restart every tick');
  assert.deepEqual(impactFrame.contacts, published, 'later impacts leave published frames intact');
  assert.equal(e.now.contacts[0].impact, 4.1);
  assert.deepEqual(restored.st.contacts, s.contacts);
  assert.deepEqual(restored.now, e.now);
  assert.deepEqual(restored.events, e.events);

  defender.x += 2;
  e.step([]);
  assert.deepEqual(s.contacts.active, []);
  assert.equal(defender.move, 'screened-off', 'the defender finishes his recovery after detaching');
  assert.equal(defender.partner, -1);
});

test('a glancing screen keeps the defender on his feet and a new contact starts after separation', () => {
  const { e, s, defender, hit } = screenFloor('shared-screen-glancing');
  hit(1.1, 3.2);
  e.step([]);
  const [first] = s.contacts.active;
  assert.equal(first.reactedAt, null);
  assert.equal(defender.move, 'idle');
  assert.equal(defender.vx, 0);
  assert.equal(defender.vz, 3.2, 'the defender slides alongside the contact');
  defender.x += 2;
  e.step([]);
  assert.deepEqual(s.contacts.active, []);

  hit(3.4);
  e.step([]);
  assert.ok(s.contacts.active[0].start > first.start);
  assert.equal(e.events.filter((event) => event.t === 'screen').length, 1);
  assert.equal(defender.move, 'screened-off');
});

test('the defender braces away from the shoulder that hits a planted screen', () => {
  for (const side of [-1, 1]) {
    const { e, s, defender, hit } = screenFloor(`screened-shoulder-${side}`);
    hit(3.4);
    defender.facing -= side * 0.2;
    e.step([]);
    const [pair] = s.contacts.active;
    assert.equal(pair.reactedAt, e.now.tick);
    assert.equal(e.now.players[defender.slot].move, 'screened-off');
    assert.equal(e.now.players[defender.slot].dir, side);
    assert.equal(defender.vx, 0);
  }
});

test('a moving screener does not gain a planted reaction by stopping in the collision', () => {
  const { e, s, screener, defender, hit } = screenFloor('shared-screen-moving');
  hit(3.4);
  screener.vx = 3;
  e.step([]);
  assert.equal(screener.vx, 0);
  assert.equal(defender.vx, 0);
  assert.equal(s.contacts.active[0].reactedAt, null);
  assert.equal(defender.move, 'idle');
});

function driveFloor(seed) {
  const { e, s, screener, defender } = screenFloor(seed);
  const handler = s.players[s.ball.holder];
  start(screener, HOOPS_MOVES, 'idle', s.tick, { force: true });
  screener.x = -5;
  Object.assign(handler, { x: 5, z: 0, vx: 1.85, vz: 1.3, facing: 0 });
  Object.assign(defender, {
    x: handler.x + handler.radius + defender.radius - 0.025,
    z: 0,
    facing: Math.PI,
  });
  place(s.ball, handler, 'two-hands-chest', ANCHORS, AVERAGE_HEIGHT);
  e.dribble(handler);
  assert.equal(s.ball.state, 'dribble');
  return { e, s, handler, defender };
}

test('a guarded drive yields at the body and retains lateral motion and live actions', () => {
  const { e, s, handler, defender } = driveFloor('shared-drive-chest');
  e.step([]);
  const [pair] = s.contacts.active;
  assert.equal(pair.kind, 'drive');
  assert.equal(pair.impact, 1.85);
  assert.equal(handler.move, 'absorb-bump');
  assert.equal(defender.move, 'body-up');
  assert.deepEqual([handler.partner, defender.partner], [defender.slot, handler.slot]);
  assert.equal(handler.since, defender.since);
  assert.equal(handler.vx, 0, 'the defender stops the closing component');
  assert.equal(handler.vz, 1.3, 'tangential footwork can carry the handler out');
  assert.equal(s.ball.controller, handler.slot);
  assert.equal(s.ball.state, 'dribble');
  const handlerHit = e.now.players[handler.slot].driveReaction;
  const defenderHit = e.now.players[defender.slot].driveReaction;
  assert.deepEqual(handlerHit, { since: handler.since, bearing: 0, stopped: 1.85, incoming: 0 });
  assert.equal(Math.abs(defenderHit.bearing), Math.PI);
  assert.deepEqual([defenderHit.stopped, defenderHit.incoming], [0, handlerHit.stopped]);

  handler.x += 0.025;
  handler.vx = 2.5;
  const saved = new HoopsLive();
  saved.restore(e.save());
  saved.think = () => {};
  e.step([]);
  saved.step([]);
  assert.equal(handler.since, pair.reactedAt, 'further pressure keeps the original reaction');
  assert.equal(handler.vx, 0, 'paired poses still resolve body collision');
  assert.deepEqual(saved.now, e.now);
  assert.deepEqual(e.now.players[handler.slot].driveReaction, handlerHit);
  assert.ok(e.shoot(handler, 'three'), 'the handler can shoot during the recovery');
  e.step([]);
  assert.equal(s.contacts.active.length, 0);
  assert.equal(defender.partner, -1);
  assert.equal(e.now.players[handler.slot].driveReaction, undefined);
  assert.deepEqual(e.now.players[defender.slot].driveReaction, defenderHit);
});

test('a defended drive without chest-to-shoulder contact never poses a body-up', () => {
  const { e, s, handler, defender } = driveFloor('shared-drive-back');
  defender.facing = handler.facing;
  e.step([]);
  assert.equal(handler.vx, 0, 'body collision still applies');
  assert.equal(s.contacts.active.length, 0);
  assert.equal(handler.move, 'idle');
  assert.equal(defender.move, 'idle');
});
