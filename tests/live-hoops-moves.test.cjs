// The basketball engine's moves for what its players do: each move the engine plays where the
// action happens (docs/GAME_RULES.md, the live basketball engine), held by a check that stages
// the floor from a half-court stretch and plays the engine's own rules on it.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  H = require(path.resolve(dir, 'live/hoops.js')),
  B = require(path.resolve(dir, 'live/hoops-body.js')),
  K = require(path.resolve(dir, 'live/hoops-run.js')),
  AI = require(path.resolve(dir, 'live/hoops-ai.js')),
  { advanceOffense, newOffensePlan } = require(path.resolve(dir, 'live/hoops-team-offense.js'));

const calls = {
  Home: { set: 'four-out', defense: 'man-over', sets: ['four-out'], at: -1, tempo: 70 },
  Away: { set: 'four-out', defense: 'man-over', sets: ['four-out'], at: -1, tempo: 70 },
};
const stretch = (seed) =>
  S.sampleStretch(seed, {
    restart: 'inbound-side',
    at: { x: 8, z: 7.62 },
    clockRuns: false,
    calls,
  });
/** Each floor staged once (`staged`): the stretch it came from and the engine's state there. */
const floors = new Map();
/** An engine on a half-court stretch, run on until `ready` holds for it (or null): the floor is
 *  played to once and each check gets its own copy of it. */
function staged(seed, ready, most = 3000) {
  let had = floors.get(ready);
  if (!had)
    for (let i = 0; i < 6 && !had; i++) {
      const e = new HE.HoopsLive(),
        from = stretch('moves-' + ready.name + (i || ''));
      e.start(from);
      for (let n = 0; n < most && !e.result && !had; n++) {
        e.step([]);
        if (ready(e)) floors.set(ready, (had = { from, state: e.save() }));
      }
    }
  if (!had) return null;
  const e = new HE.HoopsLive();
  e.start(had.from);
  e.restore(had.state);
  return e;
}
const live = (e) => e.st.phase === 'live' && !e.st.shot && e.clockLeft() > 5;
/** The man with the ball in his hands in the front court. */
const holding = (e) => {
  const s = e.st,
    h = s.ball.holder >= 0 ? s.players[s.ball.holder] : null;
  return !!h && live(e) && e.inFront(h.team, h.x);
};
/** A man dribbling in the front court. */
const dribbling = (e) => {
  const s = e.st,
    c = s.ball.controller;
  return live(e) && s.ball.state === 'dribble' && c >= 0 && e.inFront(s.possession, s.players[c].x);
};
/** The other team's man nearest him. */
const nearest = (e, h) =>
  e
    .team(e.other(h.team))
    .reduce((a, o) =>
      Math.hypot(o.x - h.x, o.z - h.z) < Math.hypot(a.x - h.x, a.z - h.z) ? o : a,
    );
/** Him put on his feet in a standing loop (whatever the stretch had him in). */
const standing = (p, tick) =>
  Object.assign(p, { move: 'idle', cursor: 0, since: tick, y: 0, vy: 0, balance: 1 });

function returnPassFloor(scenario) {
  const e = new HE.HoopsLive();
  e.start(stretch(`return-pass-${scenario}`));
  const s = e.st;
  const [handler, passer] = e.team('Home');
  const [guard, helper] = e.team('Away');
  s.phase = 'live';
  s.inbounder = -1;
  s.inPlay = null;
  Object.assign(s.poss, {
    early: false,
    flow: true,
    offense: newOffensePlan('Home', s.poss.set, s.tick, false, true),
  });
  s.passer = passer.slot;
  for (const [i, p] of s.players.entries()) {
    standing(p, s.tick);
    Object.assign(p, { x: 2 + i * 0.5, z: 4, vx: 0, vz: 0 });
  }
  Object.assign(handler, { x: 8.1, z: -3.8, picked: false, think: s.tick });
  Object.assign(passer, { x: 8.1, z: -4.6 });
  Object.assign(guard, { x: 8.8, z: -3.6, facing: Math.PI, mark: handler.slot });
  const plan = s.poss.offense;
  K.place(s.ball, passer, 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
  advanceOffense(e, plan);
  s.tick += 12;
  K.place(s.ball, handler, 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
  AI.caught(e, handler);
  if (scenario === 'cutoff') {
    e.dribble(handler);
    s.drive = s.tick;
  } else if (scenario === 'cutter') {
    Object.assign(passer, { x: 11.1, z: -1.5, vx: 1 });
  } else if (scenario === 'open-shot') {
    Object.assign(passer, { x: 6.5, z: -6 });
  } else if (scenario === 'trap' || scenario === 'arc-trap') {
    Object.assign(passer, scenario === 'trap' ? { x: 10.9, z: -3.8 } : { x: 8, z: -6.2 });
    Object.assign(helper, { x: 7.6, z: -3.75 });
    s.double = { team: 'Away', by: helper.slot, on: handler.slot };
  }
  advanceOffense(e, plan);
  e.attackValue = () => -0.25;
  e.quality = () => -0.3;
  e.goingOn = () => 0;
  const reads = [];
  e.passPlan = (_, to) => {
    reads.push(to);
    return {
      value: to === passer ? 0.4 : -0.5,
      shotValue: scenario === 'open-shot' && to === passer ? 0.35 : -0.4,
      risk: 0.04,
    };
  };
  const passed = [];
  e.pass = (_, to) => {
    passed.push(to);
    return true;
  };
  AI.player(e, handler, false);
  return { passed, reads, passer };
}

test('a drive cut off just after a catch does not immediately give the ball back', () => {
  const { passed, reads, passer } = returnPassFloor('cutoff');
  assert.ok(!passed.includes(passer), 'the stalled drive holds the ball');
  assert.ok(!reads.includes(passer), 'the unchanged floor skips the expensive return forecast');
});

test('a nearby return can still hit a cutter, an open shot, or an outlet under pressure', () => {
  for (const scenario of ['cutter', 'open-shot', 'trap', 'arc-trap']) {
    const { passed, reads, passer } = returnPassFloor(scenario);
    assert.ok(reads.includes(passer), `${scenario}: the pass made the shortlist`);
    assert.deepEqual(passed, [passer], `${scenario}: the ball goes back with a purpose`);
  }
});

test('an ordinary pass uses the open hand when a close defender blocks the straight pass', () => {
  for (const side of [-1, 1]) {
    const e = new HE.HoopsLive();
    e.start(stretch('pass-around-defender'));
    const s = e.st;
    const [by, to] = e.team(s.possession);
    const [defender] = e.team(e.other(s.possession));
    s.phase = 'live';
    s.inbounder = -1;
    for (const p of s.players) {
      standing(p, s.tick);
      Object.assign(p, { x: 4, z: p.team === by.team ? -6 : 6, vx: 0, vz: 0 });
    }
    Object.assign(by, { x: 4, z: 0, facing: 0, controlled: true });
    Object.assign(to, { x: 9, z: 0, facing: Math.PI });
    Object.assign(defender, { x: 4.8, z: 0.14 * side, facing: Math.PI, mark: by.slot });
    K.place(s.ball, by, 'two-hands-chest', H.ANCHORS, H.AVERAGE_HEIGHT);
    const plan = e.passPlan(by, to);
    assert.equal(plan.move, 'side-pass');
    assert.ok(e.pass(by, to));
    assert.equal(by.dir, -side);
    assert.equal(e.passRead.meet.air, plan.meet.air);
    e.think = () => {};
    let released;
    for (let tick = 0; tick < 30 && !released; tick++) {
      e.step([]);
      released = e.events.find((event) => event.t === 'pass' && event.from === by.slot);
    }
    assert.equal(released?.move, 'side-pass');
    assert.ok(released.released[1] * side < -0.45, 'the live throw leaves on the open side');
  }
});

test('the lob input switches to an outlet when the catch point is too far for a lob', () => {
  const e = new HE.HoopsLive();
  e.start(stretch('long-lob-input'));
  const [by, to] = e.team(e.st.possession);
  standing(to, e.st.tick);
  Object.assign(by, { x: -6, z: 0 });
  Object.assign(to, { x: -1, z: 0, vx: 0, vz: 0 });
  assert.equal(e.passOverTop(by, to), 'lob-pass');
  to.x = 7;
  assert.equal(e.passOverTop(by, to), 'outlet-pass');
  Object.assign(to, { x: 2.4, vx: 4, want: [4, 0], toward: null, run: null });
  assert.equal(e.passOverTop(by, to), 'outlet-pass', 'a runner will catch it past lob range');
});

test('a grounded ball handler brings down a high gather before his next shot', () => {
  const e = new HE.HoopsLive();
  e.start(stretch('grounded-gather'));
  const s = e.st,
    p = e.team(s.possession)[0];
  s.phase = 'live';
  s.inbounder = -1;
  standing(p, s.tick);
  p.picked = true;
  p.vx = p.vz = 0;
  K.place(s.ball, p, 'overhead', H.ANCHORS, H.AVERAGE_HEIGHT);
  const high = s.ball.y;
  e.locomotion(p);
  assert.equal(p.move, 'triple-threat');
  K.carry(s.ball, p, H.HOOPS_MOVES[p.move], H.ANCHORS, H.AVERAGE_HEIGHT);
  assert.equal(s.ball.y, high, 'the first transition frame keeps the previous grip');
  for (let t = 1; t <= H.HOOPS_MOVES[p.move].blendIn; t++) {
    K.advance(p, H.HOOPS_MOVES, s.tick + t, H.GRAVITY);
    K.carry(s.ball, p, H.HOOPS_MOVES[p.move], H.ANCHORS, H.AVERAGE_HEIGHT);
  }
  assert.equal(s.ball.anchor, 'triple-threat');
  assert.ok(s.ball.y < high - 0.5, 'ball returns to the ready position');
  assert.equal(s.ball.holder, p.slot);
  assert.equal(p.picked, true, 'the stance does not restore his dribble');
});

test('a held ball ties both men up over it as the whistle goes', () => {
  const e = staged('moves-held', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = nearest(e, h);
  standing(h, s.tick);
  standing(d, s.tick);
  e.heldBall(d, h);
  assert.equal(h.move, 'tie-up');
  assert.equal(d.move, 'tie-up');
  assert.equal(h.partner, d.slot);
  assert.equal(d.partner, h.slot);
  // the official nearest it signals a held ball, whichever way the arrow points
  assert.ok(s.refs.some((r) => r.move === 'ref-held-ball'));
});

test('a bump on the man with the ball shows as the contact it was, never one that cost him nothing', () => {
  const e = staged('moves-bump', dribbling);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.controller],
    d = nearest(e, h);
  const hit = (speed) => {
    Object.assign(h, { vx: speed, facing: 0 });
    Object.assign(d, {
      x: h.x + h.radius + d.radius - 0.02,
      z: h.z,
      vx: 0,
      vz: 0,
      facing: Math.PI,
    });
    B.bump(
      [h, d],
      () => false,
      (a, b, contact) => e.hit(a, b, contact),
    );
  };
  standing(h, s.tick);
  standing(d, s.tick);
  hit(0);
  assert.equal(h.move, 'idle', 'a touch that cost him nothing');
  hit(2);
  assert.equal(h.move, 'absorb-bump');
  assert.equal(h.partner, d.slot);
  assert.equal(d.move, 'body-up');
  // (he can go into anything out of it)
  assert.ok(H.HOOPS_MOVES['absorb-bump'].cancelUntil >= H.HOOPS_MOVES['absorb-bump'].ticks);
});

test('the man fouled away from a shot takes the contact, a stumble when it took his balance', () => {
  for (const [balance, move] of [
    [1, 'fouled'],
    [B.STUMBLE / 2, 'stumble'],
  ]) {
    const e = staged('moves-foul', holding);
    assert.ok(e);
    const s = e.st,
      h = s.players[s.ball.holder],
      d = nearest(e, h);
    standing(h, s.tick);
    standing(d, s.tick);
    h.balance = balance;
    e.foul(d, h, 'personal');
    assert.equal(d.move, 'arms-up-foul');
    assert.equal(h.move, move);
  }
});

/** The man with the ball's teammate nearest him. */
const mate = (e, h) =>
  e
    .team(h.team)
    .filter((o) => o !== h)
    .reduce((a, o) =>
      Math.hypot(o.x - h.x, o.z - h.z) < Math.hypot(a.x - h.x, a.z - h.z) ? o : a,
    );
/** A man dribbling in the front court with nobody of theirs reaching in at the ball. */
const dribblingFree = (e) =>
  dribbling(e) &&
  e
    .team(e.other(e.st.possession))
    .every(
      (d) =>
        !/reach|steal|swipe/.test(d.move) || Math.hypot(d.x - e.st.ball.x, d.z - e.st.ball.z) > 2.5,
    );
/** Him into a move now (the way a move starts), committed to it. */
const into = (e, p, move, dir = 1) =>
  Object.assign(p, { move, cursor: 0, since: e.st.tick, dir, want: null });

test('the in-and-out keeps the ball in the hand it was in; a crossover takes it across', () => {
  for (const [move, kept] of [
    ['in-and-out', true],
    ['crossover', false],
  ]) {
    // (nobody of theirs within a reach of him: the move's hands, not a steal, decide the ball)
    const e = staged('moves-inout', dribblingFree);
    assert.ok(e);
    const s = e.st,
      h = s.players[s.ball.controller],
      was = h.dribble.hand;
    into(e, h, move);
    const from = e.events.length;
    // (through the crossover's hand change, his feet under him as the move has them)
    for (let n = 0; n <= H.HOOPS_MOVES.crossover.markers.release + 1; n++) e.step([]);
    const then = JSON.stringify(e.events.slice(from));
    assert.equal(h.move, move, then);
    assert.equal(s.ball.controller, h.slot, then);
    assert.equal(h.dribble.hand === was, kept, move);
  }
});

test('the retreat dribble carries him back off his man, the way he faces behind him', () => {
  const def = H.HOOPS_MOVES['retreat-dribble'],
    path = def.root.path;
  assert.ok(path[path.length - 1][1] < -1, 'its path goes back');
  assert.ok(def.markers.plant < def.ticks, 'planted to go again out of it');
});

test('the behind-the-back pass goes round his back only to a man beside or behind him', () => {
  const e = staged('moves-btb', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mate(e, h);
  // (from the ball where it is in his hands: the gather already done, engine doneAt)
  const release =
    (H.HOOPS_MOVES['behind-back-pass'].markers.release - e.doneAt(h, 'behind-back-pass')) / 60;
  // no turn to him: it leaves his hands on its release whichever way the man is
  h.facing = Math.atan2(m.z - h.z, m.x - h.x) + Math.PI;
  assert.ok(Math.abs(e.windupOf(h, m, 'behind-back-pass') - release) < 1e-9);
  assert.ok(e.windupOf(h, m, 'chest-pass') > release);
  // straight in front of him he throws it to him
  h.facing = Math.atan2(m.z - h.z, m.x - h.x);
  e.forget();
  assert.ok(!e.passWays(h, m).some((w) => w.move === 'behind-back-pass'));
});

test('a pass fake shows a pass, and is weighed against what pulling the man out opens', () => {
  const def = H.HOOPS_MOVES['pass-fake'];
  assert.equal(def.ball[0][1], 'two-hands-chest');
  assert.equal(def.ball[def.ball.length - 1][1], 'two-hands-chest', 'the ball comes back');
  const e = staged('moves-passfake', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    f = e.passFake(h);
  if (f) {
    assert.equal(f.to.team, h.team);
    assert.ok(Number.isFinite(f.value));
  }
});

test('ripped through or swung through, the ball ends farther from the hand coming to it', () => {
  const e = staged('moves-rip', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = nearest(e, h);
  // the ball held out in front of him in triple threat, his man right on it
  const face = h.facing,
    [bx, by, bz] = K.anchorPoint(h, H.ANCHORS['triple-threat'].at, H.AVERAGE_HEIGHT);
  Object.assign(s.ball, { x: bx, y: by, z: bz, anchor: 'triple-threat' });
  Object.assign(d, { x: h.x + Math.cos(face) * 0.75, z: h.z + Math.sin(face) * 0.75 });
  d.facing = face + Math.PI;
  const pick = e.protectHeld(h, d);
  assert.ok(pick, 'a hand on the ball has somewhere better to take it');
  assert.ok(['rip-through', 'swing-through'].includes(pick.move));
});

test('an up-and-under is a pump fake and a step through: worth it only if his man goes up', () => {
  const def = H.HOOPS_MOVES['up-and-under'],
    path = def.root.path,
    [, fwd, right] = path[path.length - 1];
  assert.ok(fwd > 0 && right > 0, 'he steps through past him');
  const e = staged('moves-upunder', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = nearest(e, h);
  const v = e.upUnderValue(h, d, 1);
  assert.ok(Number.isFinite(v));
});

test('a save throws a ball going out back in to a man of his inside the lines', () => {
  const e = staged('moves-save', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    side = Math.sign(h.z || 1),
    at = [h.x, 1.2, side * 7.9],
    v = e.saveVel(h, at);
  // back in from over the sideline, toward the man of his nearest it on the floor
  assert.ok(v[2] * side < 0, 'back in, not further out');
  const to = e
      .team(h.team)
      .filter((o) => o !== h)
      .filter((o) => !e.outside(o))
      .reduce((a, o) =>
        Math.hypot(o.x - at[0], o.z - at[2]) < Math.hypot(a.x - at[0], a.z - at[2]) ? o : a,
      ),
    way = Math.atan2(v[2], v[0]),
    him = Math.atan2(to.z - at[2], to.x - at[0]);
  assert.ok(Math.abs(Math.atan2(Math.sin(way - him), Math.cos(way - him))) < 1e-6, 'at him');
});

test('a tip goes where his team has the most room on theirs', () => {
  const e = staged('moves-tip', holding);
  assert.ok(e);
  const s = e.st,
    p = s.players[s.ball.holder];
  s.ball.holder = -1;
  s.ball.controller = -1;
  Object.assign(s.ball, { y: 3, vx: 0, vy: 0, vz: 0, state: 'loose' });
  e.tap(p, 0.1);
  assert.equal(s.ball.state, 'loose');
  assert.ok(Math.hypot(s.ball.vx, s.ball.vz) > 0, 'flicked on');
  assert.ok(Number.isFinite(e.roomTo(p, p.team, s.ball.x, s.ball.z)), 'room read by rated runs');
});

test('the officials face the play, signal their calls, and call what is past their line from anywhere', () => {
  const e = staged('moves-refs', holding);
  assert.ok(e);
  const s = e.st,
    b = s.ball;
  for (let n = 0; n < 30; n++) e.step([]);
  assert.equal(s.refs.length, 3);
  for (const r of s.refs) {
    assert.ok(H.OFFICIAL_MOVES[r.move], 'in one of his moves');
    // turned to the ball, near enough
    const off = Math.abs(
      Math.atan2(
        Math.sin(Math.atan2(b.z - r.z, b.x - r.x) - r.facing),
        Math.cos(Math.atan2(b.z - r.z, b.x - r.x) - r.facing),
      ),
    );
    assert.ok(off < 0.5, `facing the ball (${off})`);
    for (const p of s.players)
      assert.ok(Math.hypot(p.x - r.x, p.z - r.z) >= p.radius + 0.25 - 1e-9);
  }
  // perfect officials: contact past their line is called with every one of them turned away from
  // it, contact short of it never, and a playoff whistle lets a little past one clear foul go
  const h = s.players[b.holder ?? b.controller] ?? s.players[0],
    d = nearest(e, h),
    was = s.refs.map((r) => r.facing);
  for (const r of s.refs) r.facing = Math.atan2(r.z - (h.z + d.z) / 2, r.x - (h.x + d.x) / 2);
  assert.equal(e.callChance(1.7, h, d), 1);
  assert.equal(e.callChance(1.5, h, d), 0);
  assert.equal(e.called(1.7, h, d), true);
  assert.equal(e.called(1.5, h, d), false);
  s.refs.forEach((r, i) => (r.facing = was[i]));
  // a foul called: the official with the look at it signals it
  const n = e.events.length,
    before = s.refs.map((r) => ({ move: r.move, instance: r.instance }));
  e.foul(d, h, 'personal');
  assert.ok(e.events.slice(n).some((x) => x.t === 'foul'));
  const i = s.refs.findIndex((r) => r.move === 'ref-foul');
  assert.ok(i >= 0);
  // started as a player's move starts: a new instance, blended from the one he was in, no point
  const r = s.refs[i];
  assert.equal(r.instance, before[i].instance + 1);
  assert.equal(r.blend.from, before[i].move);
  assert.equal(r.aim, null);
  // and the screen gets all three, as they stand
  const officials = e.frame().officials;
  assert.equal(officials.length, 3);
  assert.deepEqual(
    officials.map((o) => [o.move, o.instance, o.x, o.z]),
    s.refs.map((o) => [o.move, o.instance, o.x, o.z]),
  );
});

test('the crew holds the lane stations during free throws and walks in while play is stopped', () => {
  for (const side of ['Home', 'Away']) {
    const e = new HE.HoopsLive();
    const setup = S.sampleStretch('moves-refs-free-throw', {
      restart: 'free-throw',
      ball: side,
      at: { x: H.FT_LINE, z: 0 },
    });
    setup.freeThrows = { shooter: setup.lineups[side][0].player.id, count: 2, oneAndOne: false };
    e.start(setup);
    const s = e.st;
    assert.equal(s.phase, 'free-throw');
    const list = () => s.refs.map((r) => [r.x, r.z, r.facing]);
    const ready = list();
    const end = s.attack[s.players[s.ft.shooter].team];
    assert.ok(
      ready.some(([x]) => x * end > H.COURT.w / 2),
      'one official takes the baseline',
    );
    assert.ok(ready.filter(([, z]) => Math.abs(z) > H.COURT.h / 2).length === 2);

    Object.assign(s.ball, { x: 12 * end, z: 2.5, state: 'rim' });
    for (let i = 0; i < 12; i++) e.officiate();
    assert.deepEqual(list(), ready);

    const lead = s.refs[0];
    lead.z -= end;
    const start = lead.z;
    e.officiate();
    assert.ok(Math.abs(Math.abs(lead.z - start) * 60 - H.OFFICIAL_WALK_SPEED) < 1e-8);
  }
});
