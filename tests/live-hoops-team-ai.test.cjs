// The live team coordinators' assignments and routes must agree on the same floor through
// possession changes, coverage changes, and an online-style rewind.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const { HoopsLive } = require(path.resolve(dir, 'live/hoops-engine.js'));
const { sampleStretch } = require(path.resolve(dir, 'live/sample.js'));
const { PLACES, SETS } = require(path.resolve(dir, 'live/hoops-plays.js'));
const { AVERAGE_HEIGHT, ANCHORS } = require(path.resolve(dir, 'live/hoops.js'));
const { place } = require(path.resolve(dir, 'live/hoops-run.js'));
const { TICK_HZ } = require(path.resolve(dir, 'live/core.js'));
const { player } = require(path.resolve(dir, 'live/hoops-ai.js'));
const { newOffensePlan, advanceOffense } = require(path.resolve(dir, 'live/hoops-team-offense.js'));
const { advanceDefense, assignedDefender, defenseIntent } = require(
  path.resolve(dir, 'live/hoops-team-defense.js'),
);

function stand(p, x, z, tick) {
  Object.assign(p, {
    x,
    z,
    vx: 0,
    vz: 0,
    y: 0,
    vy: 0,
    move: 'idle',
    cursor: 0,
    since: tick,
    balance: 1,
  });
}

function halfCourt(seed, scheme = 'man-over') {
  const e = new HoopsLive();
  const sample = sampleStretch(seed);
  e.start({
    ...sample,
    restart: 'inbound-side',
    at: { x: 8, z: 7.62 },
    calls: {
      Home: { ...sample.calls.Home, set: 'high-pick', sets: ['high-pick'] },
      Away: { ...sample.calls.Away, defense: scheme },
    },
  });
  const s = e.st;
  s.phase = 'live';
  s.inbounder = -1;
  s.inPlay = null;
  Object.assign(s.poss, {
    team: 'Home',
    set: 'high-pick',
    flow: false,
    early: false,
    started: false,
    offense: newOffensePlan('Home', 'high-pick', s.tick, false),
  });
  const attackers = e.team('Home');
  const defenders = e.team('Away');
  const handler = attackers.find((p) => p.spot === 1);
  const screener = attackers.find((p) => p.spot === 5);
  for (const p of attackers) {
    const { x, z } = SETS['high-pick'].start[p.spot];
    stand(p, ...e.court('Home', x, z), s.tick);
    const d = defenders.find((q) => q.spot === p.spot);
    stand(d, ...e.court('Home', x - 0.9, z * 0.8), s.tick);
  }
  place(s.ball, handler, 'two-hands-chest', ANCHORS, AVERAGE_HEIGHT);
  return { e, s, attackers, defenders, handler, screener };
}

test('a short transition pass advances the ball where it will be caught', () => {
  for (const [scenario, progress, catchProgress] of [
    ['sideways without progress', 0.2, 0.2],
    ['receiver comes back before the catch', 3.5, 1],
    ['receiver gains ground', 3.5, 3.5],
  ]) {
    const { e, s, attackers, handler } = halfCourt(`team-ai-transition-${scenario}`);
    Object.assign(s.poss, {
      early: true,
      offense: newOffensePlan('Home', s.poss.set, s.tick, true),
    });
    for (const [i, p] of attackers.entries()) stand(p, -8.5 - i, -2 + i, s.tick);
    stand(handler, -8, 0, s.tick);
    handler.think = s.tick;
    const receiver = attackers.find((p) => p.spot === 2);
    stand(receiver, handler.x + progress, 0.8, s.tick);
    if (catchProgress >= 3) {
      const alternatives = attackers.filter((p) => p !== handler && p !== receiver);
      for (const [i, p] of alternatives.entries())
        stand(p, handler.x + 3 + i / 10, -3.5 + i * 1.3, s.tick);
    }
    place(s.ball, handler, 'two-hands-chest', ANCHORS, AVERAGE_HEIGHT);
    advanceOffense(e, s.poss.offense);
    assert.equal(s.poss.offense.phase, 'transition');

    const priced = [];
    const passed = [];
    e.goingOn = () => 0;
    e.passPlan = (_, to) => {
      priced.push(to);
      return {
        risk: 0.03,
        value: to === receiver ? 0.35 : -0.5,
        shotValue: -0.4,
        meet: {
          at: [handler.x + catchProgress, to.z],
          body: [handler.x + catchProgress, to.z],
        },
      };
    };
    e.pass = (_, to) => {
      passed.push(to);
      return true;
    };
    player(e, handler, false);
    assert.equal(priced.includes(receiver), progress >= 3, scenario);
    assert.ok(priced.length <= 2, 'the player only forecasts the highest-priority candidates');
    assert.deepEqual(passed, catchProgress >= 3 ? [receiver] : [], scenario);
  }
});

test('transition leaves frontcourt possession to the referee when the dribbler straddles half', () => {
  const { e, s, handler } = halfCourt('team-ai-frontcourt');
  const plan = newOffensePlan('Home', s.poss.set, s.tick, true);
  Object.assign(s.poss, { offense: plan, early: true, front: -1 });
  s.frontTouch = 'Home';
  stand(handler, handler.radius / 2, 0, s.tick);
  handler.facing = 0;
  place(s.ball, handler, 'two-hands-chest', ANCHORS, AVERAGE_HEIGHT);
  advanceOffense(e, plan);
  assert.equal(
    s.poss.front,
    -1,
    'the body center crossing does not give the team frontcourt control',
  );
  assert.equal(plan.phase, 'transition');
  e.rules();
  assert.equal(s.poss.front, -1);
  assert.equal(s.next, null, 'no backcourt violation while he is still coming up');

  stand(handler, handler.radius + 0.4, 0, s.tick);
  place(s.ball, handler, 'two-hands-chest', ANCHORS, AVERAGE_HEIGHT);
  e.rules();
  assert.equal(s.poss.front, s.tick, 'the referee sees both feet and the ball across');
});

test('a called pick-and-roll keeps its assignments and releases the roll when the handler uses the screen', () => {
  const { e, s, handler, screener } = halfCourt('team-ai-linked-roll');
  const plan = s.poss.offense;
  advanceOffense(e, plan);
  assert.equal(plan.phase, 'set');
  assert.equal(plan.routes[screener.slot].action.do, 'screen');
  const screenStage = plan.stage;
  const screen = s.screens.find((sc) => sc.by === screener.slot && sc.for === handler.slot);
  assert.ok(screen, 'the plan has an executable screen for this handler');

  s.tick += 12;
  advanceOffense(e, plan);
  assert.equal(plan.stage, screenStage, 'there is no roll while the screen is still being set');
  assert.equal(s.screens.filter((sc) => sc.by === screener.slot && sc.until >= s.tick).length, 1);

  stand(screener, screen.x, screen.z, s.tick);
  stand(handler, screen.x - 0.65, screen.z - 0.6, s.tick);
  screen.set = s.tick;
  screener.move = 'set-screen';
  screener.y = 0.4;
  advanceOffense(e, plan);
  assert.equal(plan.stage, screenStage, 'an airborne screener does not make the drive ready');
  screener.y = 0;
  advanceOffense(e, plan);
  assert.equal(plan.phase, 'set');
  const roll = plan.routes[screener.slot];
  assert.equal(roll.action.do, 'roll');
  assert.equal(roll.release, handler.slot, 'the roller waits for the handler to use the screen');

  s.tick++;
  advanceOffense(e, plan);
  assert.equal(roll.release, handler.slot);
  handler.x = screen.x + 0.8 * s.attack.Home;
  s.tick++;
  advanceOffense(e, plan);
  assert.equal(roll.release, undefined);
  assert.equal(screener.job?.act.do, 'roll', 'the released route is what the roller plays');
  // A pass can be called during the cut, but a denied forecast leaves the route active.
  s.beat.by[handler.slot] = true;
  let risk = 0.8;
  e.passPlan = (_by, to) => ({ value: to === screener ? 0.8 : -Infinity, risk });
  s.tick++;
  advanceOffense(e, plan);
  assert.equal(plan.stage, screenStage + 1, 'a closed passing lane waits for another read');
  risk = 0.1;
  s.tick++;
  advanceOffense(e, plan);
  assert.equal(plan.routes[handler.slot].action.do, 'pass', 'the opening triggers the pocket pass');
  assert.equal(plan.routes[screener.slot], roll, 'the roller keeps moving on the same route');
});

test('an action the defense denies settles into a team continuation without resetting possession', () => {
  const { e, s, screener } = halfCourt('team-ai-denied-action');
  const plan = s.poss.offense;
  advanceOffense(e, plan);
  assert.equal(plan.phase, 'set');
  assert.equal(plan.routes[screener.slot].action.do, 'screen');
  const possession = s.poss;
  const holder = s.ball.controller;
  s.tick += 5 * TICK_HZ;
  advanceOffense(e, plan);
  assert.equal(s.poss, possession);
  assert.equal(s.ball.controller, holder);
  assert.equal(plan.phase, 'continuity');
});

test('man and 2–3 coverage reserve threats once and hold assignments through small floor changes', () => {
  for (const scheme of ['man-over', 'zone-23']) {
    const { e, s, attackers, defenders, handler } = halfCourt(`team-ai-stable-${scheme}`, scheme);
    const plan = s.teamDefense;
    advanceDefense(e, plan);
    const assignment = () => defenders.map((d) => assignedDefender(e, d, plan)?.slot ?? -1);
    const before = assignment();
    const covered = before.filter((slot) => slot >= 0);
    assert.equal(
      new Set(covered).size,
      covered.length,
      `${scheme} has one owner per covered threat`,
    );
    assert.ok(covered.includes(handler.slot), `${scheme} assigns someone to the ball`);
    assert.ok(
      defenders.every((d) => defenseIntent(e, d, plan)),
      `${scheme} positions the whole five`,
    );

    for (let i = 0; i < 4; i++) {
      s.tick += 9;
      for (const p of attackers) p.z += i % 2 === 0 ? 0.025 : -0.025;
      advanceDefense(e, plan);
      assert.deepEqual(
        assignment(),
        before,
        `${scheme} stays with the same assignments as feet shift`,
      );
    }
  }
});

test('a man-switch call swaps the two screen assignments together and keeps the switch', () => {
  const { e, s, defenders, handler, screener } = halfCourt('team-ai-switch-screen', 'man-switch');
  const plan = s.teamDefense;
  advanceDefense(e, plan);
  const on = defenders.find((d) => assignedDefender(e, d, plan) === handler);
  const big = defenders.find((d) => assignedDefender(e, d, plan) === screener);
  assert.ok(on && big && on !== big, 'the screen participants start with distinct coverage');
  const other = defenders.filter((d) => d !== on && d !== big);
  const prior = other.map((d) => assignedDefender(e, d, plan)?.slot);

  advanceOffense(e, s.poss.offense);
  const screen = s.screens.find((sc) => sc.by === screener.slot && sc.for === handler.slot);
  assert.ok(screen, 'the offense has called a ball screen');
  s.tick++;
  stand(screener, screen.x, screen.z, s.tick);
  stand(handler, screen.x - 0.3, screen.z + 0.5, s.tick);
  screen.set = s.tick;
  screener.move = 'set-screen';
  advanceDefense(e, plan);
  assert.equal(screen.played, 'switch');
  assert.equal(assignedDefender(e, on, plan), screener);
  assert.equal(assignedDefender(e, big, plan), handler);
  assert.equal(plan.onBall, big.slot);

  s.tick += 15;
  advanceDefense(e, plan);
  assert.equal(assignedDefender(e, on, plan), screener);
  assert.equal(assignedDefender(e, big, plan), handler);
  assert.deepEqual(
    other.map((d) => assignedDefender(e, d, plan)?.slot),
    prior,
  );
});

test('a restored live tick keeps the offensive routes and team coverage through the next decisions', () => {
  const { e, s } = halfCourt('team-ai-rewind', 'man-switch');
  advanceOffense(e, s.poss.offense);
  advanceDefense(e, s.teamDefense);
  assert.equal(s.poss.offense.phase, 'set');
  const checkpoint = e.save();
  const replay = new HoopsLive();
  replay.restore(checkpoint);
  for (let i = 0; i < 96 && !e.result; i++) {
    e.step([]);
    replay.step([]);
    assert.deepEqual(replay.now, e.now);
    assert.deepEqual(replay.events, e.events);
    assert.deepEqual(replay.st.poss.offense, e.st.poss.offense);
    assert.deepEqual(replay.st.teamDefense, e.st.teamDefense);
  }
  assert.ok(e.st.tick > checkpoint.s.tick);
  assert.deepEqual(replay.result, e.result);
});

test('a rewind preserves the preference for an existing spacing spot', () => {
  const { e, s, attackers, handler } = halfCourt('team-ai-spacing-rewind');
  const wing = attackers.find((p) => p.spot === 3);
  for (const p of attackers) p.controlled = p !== wing;
  stand(handler, ...e.court('Home', 10.9, 4.7), s.tick);
  stand(wing, ...e.court('Home', 7.58, -3.79), s.tick);
  const plan = s.poss.offense;
  plan.phase = 'continuity';
  plan.holder = handler.slot;
  s.poss.front = s.tick;
  s.poss.flow = true;
  plan.routes[wing.slot] = {
    action: { do: 'space', to: PLACES.wingL },
    points: [PLACES.wingL],
    cursor: 0,
    issued: s.tick - 1,
    done: false,
    ready: false,
  };

  const replay = new HoopsLive();
  replay.restore(e.save());
  advanceOffense(e, plan);
  advanceOffense(replay, replay.st.poss.offense);

  assert.deepEqual(plan.routes[wing.slot].points, [PLACES.wingL]);
  assert.deepEqual(replay.st.poss.offense.routes, plan.routes);
});

test('against a press the inbounder chooses a catchable secondary outlet over a denied primary', () => {
  const e = new HoopsLive();
  const sample = sampleStretch('team-ai-press-outlet');
  e.start({
    ...sample,
    at: { x: 28.65, z: 0 },
    calls: { ...sample.calls, Away: { ...sample.calls.Away, defense: 'press-1211' } },
  });
  const s = e.st;
  for (let i = 0; i < 240 && s.inboundAt < 0 && !e.result; i++) e.step([]);
  assert.ok(s.inboundAt >= 0, 'the five-second count has started');
  const inbounder = s.players[s.inbounder];
  const [primary, secondary] = e.mates(inbounder).sort((a, b) => a.spot - b.spot);
  stand(inbounder, ...e.inboundSpot(), s.tick);
  s.poss.pressed = true;
  s.beat.by[inbounder.slot] = true;
  e.passesSeen = () => [
    [primary, 0.8],
    [secondary, 0.4],
  ];
  e.passPlan = (_by, to) => ({ lost: to === primary ? 0.8 : 0.1, move: 'chest-pass' });
  e.throwIn = (_by, to) => {
    s.receiver = to.slot;
    return true;
  };
  e.inboundTick(inbounder, false);
  assert.equal(s.receiver, secondary.slot);
});
