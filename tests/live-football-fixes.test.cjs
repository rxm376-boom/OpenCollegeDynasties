// The live football engine's fixes, one kept test each: every fix the engine loops make pins its
// mechanism here, so a later change that undoes it fails instead of coming back as a "new"
// finding. Each test plays one snap or calls the mechanism directly, so the file stays quick.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const build = require('./dynasty-build.cjs'),
  dir = build();
const E = require(path.resolve(dir, 'engine.js'));
const FB = require(path.resolve(dir, 'football.js')),
  F = require(path.resolve(dir, 'live/football.js')),
  { FIELD } = require(path.resolve(dir, 'broadcast.js')),
  FE = require(path.resolve(dir, 'live/football-engine.js')),
  FC = require(path.resolve(dir, 'live/football-contest.js')),
  G = require(path.resolve(dir, 'live/football-game.js')),
  RN = require(path.resolve(dir, 'live/run.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  PB = require(path.resolve(dir, 'playbook.js')),
  BD = require(path.resolve(dir, 'live/body.js')),
  FF = require(path.resolve(dir, 'live/football-film.js'));
/** Dry grass under cleats, for a rush race's feet (`RushSpot.grip`). */
const GRIP = BD.gripOf({ unit: 0.9144, footing: 1.3 });

const TICK = 1 / 60,
  angle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))),
  speed = (p) => Math.hypot(p.vx, p.vz);

/** A snap set up and started, nothing stepped yet. */
function snap(seed, offensePlay, defensePlay = 'over--cover-1', ratings = [78, 78]) {
  const e = new FE.FootballLive();
  e.start(S.sampleSnap(seed, { offensePlay, defensePlay }, ratings));
  return e;
}
/** Steps the snap until `done` holds of its state (true) or the snap ends (false). */
function until(e, done, most = 6000) {
  for (let k = 0; k < most && !e.result; k++) {
    if (done(e.s)) return true;
    e.step([]);
  }
  return !e.result && done(e.s);
}
/** A snap from `seeds` that gets to `done` (a false start ends some before the ball moves). */
function reach(seeds, offensePlay, defensePlay, done) {
  for (const seed of seeds) {
    const e = snap(seed, offensePlay, defensePlay);
    if (until(e, done)) return e;
  }
  assert.fail(`no snap of ${offensePlay} got there`);
}
/** A carrier's whole look over the field in the open (`openWay`), this tick. */
function allWays(e, p) {
  return e.openWay(p);
}
/** A carrier's whole look at the line (`pickStart`, weighed by `pickStep`): his lane. */
function pickLane(e, p, now) {
  const look = e.pickStart(p, now);
  allPicks(e, p, look);
  return look.best;
}
/** Every lane of a carrier's look at the line (`pickStep`), this tick. */
function allPicks(e, p, look) {
  e.pickStep(p, look);
}
const seeds = (tag, n = 8) => Array.from({ length: n }, (_, i) => `${tag}-${i}`);
/** Runs `fn` with every man reading the other side's legs exactly: no margin from his
 *  awareness (`FC.sizeSpread`), for a test of what a read does with what it sees. */
function exactSizes(fn) {
  const was = FC.sizeSpread;
  FC.sizeSpread = () => 0;
  try {
    return fn();
  } finally {
    FC.sizeSpread = was;
  }
}
const live = (s) => s.snap >= 0 && s.tick > s.snap + 5;

function match(tag) {
  const w = build.worlds(E)({ name: tag, user: 'Coral Gables', seed: tag });
  const m = FB.startMatch(w, {
    id: tag,
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
  m.phase = 'scrimmage';
  return m;
}

// ---- loop 69

test('a man taken down without the ball gets up and stays up, and the tackle on him ends', () => {
  const e = reach(seeds('getup'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    qb = e.qb(),
    d = s.players.find((p) => p.side !== qb.side && p.position === 'DL'),
    r = s.players.find((p) => p.side === qb.side && p.does?.do === 'route');
  // the ball is gone to a receiver; the passer was taken down after it and is getting up
  s.ball.holder = r.slot;
  s.tackles = [{ by: d.slot, on: qb.slot, kind: 'tackle-wrap', made: true, turn: 0 }];
  qb.down = false;
  qb.move = 'get-up';
  e.finish(qb);
  assert.equal(qb.down, false, 'up is up: the old tackle does not put him down again');
  assert.notEqual(qb.move, 'on-ground');
  // both on the ground: the tackle on the man without the ball is over
  qb.down = d.down = true;
  qb.move = d.move = 'on-ground';
  e.finish(d);
  assert.equal(s.tackles.length, 0);
});

test('a live dive shares its loading and landing phases until the play resolves', () => {
  const dive = F.MOVES['tackle-dive'];
  // Put the leading tackler in reach at the marker, moving with a balanced carrier.
  // This gives the live pile time to drive before the fall starts.
  const { e, s, p: target, d: lead } = carrierAt('dive-loading', dive.align.offset[0]);
  target.balance = 1;
  target.shoved = 0;
  lead.vx = target.vx;
  lead.facing = RK.heading(-s.attack, 0);
  RN.start(lead, F.MOVES, 'idle', s.tick, { force: true });
  e.startTackle(lead, target, 'tackle-dive', 0);
  assert.equal(lead.partner, -1, 'the lunge starts solo');
  assert.notEqual(target.partner, lead.slot);
  lead.cursor = dive.markers.contact;
  e.contact(lead);
  assert.equal(e.met.h, null, 'an extended dive can grab without a body hit');
  assert.ok(s.tackles.some((t) => t.by === lead.slot && t.made));
  assert.equal(lead.partner, target.slot);
  assert.equal(target.partner, lead.slot);
  e.now = e.frame();
  const { FootballReel } = require(path.resolve(dir, 'live/football-reel.js'));
  const reel = new FootballReel();
  const contact = dive.markers.contact;
  let held = 0;
  while (s.phase === 'live' && s.falling < 0 && held < 80) {
    assert.equal(lead.move, 'tackle-dive');
    assert.equal(target.move, 'tackled-legs');
    assert.ok(lead.cursor >= contact && lead.cursor < F.MOVES['tackle-dive'].ticks);
    assert.equal(target.cursor, lead.cursor);
    assert.equal(e.now.grapple?.slot, target.slot);
    assert.equal(e.now.grapple?.lead, lead.slot);
    reel.push(e.now);
    held++;
    e.step([]);
  }
  assert.ok(held > 1, 'the contact was sustained before its outcome');
  assert.ok(held < 80, 'the game can still resolve the tackle');
  assert.equal(reel.at(0).grapple.slot, target.slot);
  assert.equal(e.now.grapple?.fallAt, e.now.tick, 'the feet hand off when the fall starts');
  assert.ok(until(e, () => target.down));
  assert.equal(target.move, 'tackled-legs');
  assert.equal(target.cursor, F.MOVES['tackled-legs'].ticks);
});

test('sack and strip reactions use their actual fall completion and hold the landing pose', () => {
  for (const move of ['sacked', 'stripped']) {
    const e = snap(move, 'gun-doubles--four-verts');
    const s = e.s,
      qb = e.qb(),
      fall = F.MOVES[move];
    s.phase = 'live';
    RN.attach(s.ball, qb, 'carry-right', FE.AVERAGE_HEIGHT);
    RN.start(qb, F.MOVES, move, s.tick, { force: true });
    qb.cursor = fall.markers.contact;
    e.topple(qb);
    assert.equal(s.falling - s.tick, fall.ticks - qb.cursor, move);
    s.tick = s.falling;
    qb.cursor = fall.ticks;
    e.topple(qb);
    e.finish(qb);
    assert.equal(qb.move, move);
    assert.equal(qb.down, true);
    assert.equal(qb.cursor, fall.ticks);
  }
});

test('an obstructed tackler falls separately when a third body takes his feet out', () => {
  const e = snap('wrap-with-obstruction', 'i-form-pro--power');
  const s = e.s;
  const by = s.players.find((p) => p.side === 1 && p.position === 'LB');
  const on = s.players.find((p) => p.side === 0 && p.position === 'RB');
  const other = s.players.find((p) => p.side === on.side && p.position === 'OL');
  s.phase = 'live';
  RN.place(s.ball, on, 'carry-right', F.ANCHORS, FE.AVERAGE_HEIGHT);
  RN.start(by, F.MOVES, 'tackle-wrap', s.tick, { partner: on.slot, force: true });
  by.cursor = 2;
  e.pairTackle(by, on, 'tackle-wrap');
  const contact = F.MOVES['tackle-wrap'].markers.contact;
  assert.equal(by.cursor, contact, 'early collision pairs at contact');
  assert.equal(on.cursor, contact);
  s.tackles.push({ by: by.slot, on: on.slot, kind: 'tackle-wrap', made: true, turn: Math.PI });
  s.pile = BD.engagement(
    [
      { slot: on.slot, side: 0, goal: [on.x, on.z], lev: { pad: 0.8, set: false, inside: false } },
      {
        slot: by.slot,
        side: 1,
        goal: [by.x, by.z],
        lev: { pad: 0.8, set: false, inside: false },
        wrap: 1,
      },
    ],
    s.tick,
    s.players,
  );
  by.hitBy = other.slot;
  by.balance = BD.FALL / 2;
  e.bodies();
  assert.equal(by.down, true);
  assert.equal(by.move, 'tackled-hit');
  assert.equal(on.move, 'protect-ball');
  assert.equal(on.down, false);
});

test('a passer stays upright when a fumble separates a falling tackler from him', () => {
  const e = snap('sack-fumble-pair-break', 'empty-trey--dagger');
  const s = e.s;
  const qb = e.qb();
  const by = s.players.find((p) => p.side === 1 && p.position === 'LB');
  s.phase = 'live';
  RN.start(by, F.MOVES, 'tackle-sack', s.tick, { partner: qb.slot, force: true });
  e.pairTackle(by, qb, 'tackle-sack');
  s.tackles.push({ by: by.slot, on: qb.slot, kind: 'tackle-sack', made: true, turn: Math.PI });
  RN.place(s.ball, qb, 'two-hands-chest', F.ANCHORS, FE.AVERAGE_HEIGHT);
  e.fumble(qb, by, 2);
  assert.equal(s.tackles.length, 0, 'the ball coming loose clears the tackle record first');
  qb.balance = 0.32;
  by.balance = 0.1;
  e.topple(by);
  assert.equal(by.move, 'tackled-hit');
  assert.equal(by.down, true);
  assert.equal(qb.move, 'stumble');
  assert.equal(qb.partner, -1);
  assert.equal(qb.down, false);
  assert.equal(s.ball.state, 'loose');
});

test('a rusher on the passer who has not seen the throw go finishes the hit', () => {
  const e = reach(
      seeds('wrap'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.snap >= 0 && s.ball.state === 'pass',
    ),
    s = e.s,
    qb = e.qb(),
    p = s.players.find((d) => d.side !== qb.side && d.cover?.kind === 'rush');
  // a rusher slow to react, who hasn't picked up the throw yet as it leaves the hand
  p.react = 60;
  assert.equal(e.sawThrow(p), false, 'he has not seen it go');
  // (out of any move he was in, on his feet and running)
  p.move = 'run';
  s.blocks = s.blocks.filter((b) => !b.members.some((m) => m.slot === p.slot));
  p.cool = 0;
  // (a step from the passer where he still sees him: a reaction that slow sees him a while ago)
  const q = e.see(p, qb);
  p.x = q.x + s.attack * 1.2;
  p.z = q.z;
  // (come at him from the line, facing him: wherever the rush had him before)
  p.facing = Math.atan2(q.z - p.z, q.x - p.x);
  p.vx = p.vz = 0;
  s.tackles = [];
  e.toQb(p, null, p.top);
  assert.ok(
    s.tackles.some((t) => t.by === p.slot && t.on === qb.slot),
    'in reach of the man he still sees with the ball, he takes him down',
  );
});

test('a route leg up the field runs to its depth past the line, wherever he lined up', () => {
  const e = reach(seeds('legs'), 'gun-doubles--four-verts', 'over--cover-1', live),
    rs = e.s.players.filter((p) => p.does?.do === 'route');
  assert.ok(
    rs.some((r) => e.originDown(r) < -0.3),
    'a receiver lined up off the ball',
  );
  for (const r of rs) {
    const legs = e.placeLegs(r, [{ to: { x: 10, z: 0 } }, { to: { x: -2, z: 3 } }]),
      from = r.does.route.fromLine ? 0 : e.originDown(r);
    assert.equal(legs[0].x, 10, 'ten yards up the field is ten past the line');
    assert.equal(legs[1].x, from - 2, 'a leg behind the line goes from where he lined up');
  }
});

test('a kick from the hash has a narrower window, and the next snap lines up where the last ended', () => {
  const at = (across) => FC.placeKickOdds(70, 70, 45, 1.2, across);
  assert.ok(at(FIELD.hash) < at(0), 'the uprights look narrower from the hash');
  const g = Object.create(G.LiveFootballGame.prototype);
  g.m = { phase: 'scrimmage' };
  g.snaps = [{ endZ: 30 }];
  assert.equal(g.nextHash(), FIELD.hash, 'a play ended outside the hash: the ball is on it');
  g.snaps = [{ endZ: -2 }];
  assert.equal(g.nextHash(), -2, 'between the hashes: where it ended');
  g.m = { phase: 'kickoff' };
  assert.equal(g.nextHash(), 0, 'a free kick goes from the middle');
});

test('a tackler gathers by how well he tackles: the better one breaks down on his man', () => {
  assert.ok(FC.gatherSpread(95) < FC.gatherSpread(50), 'the better tackler judges it closer');
  const e = reach(seeds('gather'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    p = s.players.find((d) => d.side === 1 && d.position === 'LB'),
    still = { x: p.x + 5, z: p.z, vx: 0, vz: 0, signal: 0 };
  // with legs to spare (no top speed in the way), how hard he closes is his gather alone
  p.top = 40;
  p.gatherBias = 0;
  const near = e.gatherPace(p, still, 3),
    far = e.gatherPace(p, still, 9);
  assert.ok(near < far, 'he comes to balance as he closes');
  p.gatherBias = 0.6;
  assert.ok(
    e.gatherPace(p, still, 6) > ((p.gatherBias = 0), e.gatherPace(p, still, 6)),
    'misjudged long, he overruns',
  );
  // the misjudgment is drawn for the snap from its luck: the same seed, the same men
  const a = snap('gather-same', 'gun-doubles--four-verts'),
    b = snap('gather-same', 'gun-doubles--four-verts');
  until(a, live);
  until(b, live);
  assert.deepEqual(
    a.s.players.map((x) => x.gatherBias),
    b.s.players.map((x) => x.gatherBias),
  );
  assert.ok(a.s.players.some((x) => x.side === 1 && x.gatherBias !== 0));
});

test('in the gun the passer keeps his eyes and shoulders down the field as he drops', () => {
  const gun = snap('gun-face', 'gun-doubles--four-verts');
  assert.ok(until(gun, (s) => s.snap >= 0));
  let worst = 0;
  for (let k = 0; k < 60 && !gun.result && gun.s.ball.state !== 'pass'; k++) {
    gun.step([]);
    worst = Math.max(worst, angle(gun.qb().facing, gun.downfield()));
  }
  assert.ok(worst < Math.PI / 3, `the gun drop faces the field (${worst.toFixed(2)} rad off)`);
  const center = snap('center-face', 'singleback-ace--four-verts');
  assert.ok(until(center, (s) => s.snap >= 0));
  let open = 0;
  for (let k = 0; k < 60 && !center.result && center.s.ball.state !== 'pass'; k++) {
    center.step([]);
    open = Math.max(open, angle(center.qb().facing, center.downfield()));
  }
  assert.ok(open > Math.PI / 6, 'under center he turns his hips to drop');
});

test('at the snap the passer has the men he cannot see where his eye placed them', () => {
  const e = snap('glimpse', 'singleback-ace--four-verts');
  assert.ok(until(e, (s) => s.snap >= 0 && s.glimpse.length > 0));
  const s = e.s,
    qb = e.qb(),
    out = s.players.filter((d) => d.side !== qb.side && !e.inSight(qb, d));
  assert.ok(out.length, 'a man wide of his eyes at the snap');
  // off by his read (a step he took on the snap's own tick moves a man a hundredth of a yard)
  const offs = out.map((d) => {
    const o = d.slot * (s.glimpse.length / s.players.length);
    return Math.hypot(s.glimpse[o] - d.x, s.glimpse[o + 1] - d.z);
  });
  assert.ok(Math.max(...offs) > 0.1, 'not where he truly is');
  for (const off of offs)
    assert.ok(off < 8 * FC.boxSpread(e.sk(qb, 'reading')), 'off by his read, not anywhere');
  // a picture from a look a while ago is played on from what he saw then: how old what he saw
  // is, and how much of that he carried it on over at the look (the rest it has stood)
  for (let k = 0; k < 20; k++) e.step([]);
  for (const d of s.players.filter((d) => d.side !== qb.side && !e.inSight(qb, d))) {
    const o = d.slot * (s.glimpse.length / s.players.length),
      v = e.eyes(qb, d);
    assert.equal(v.age, s.tick - s.glimpse[o + 5], 'aged from what he saw');
    assert.equal(v.carry, s.glimpse[o + 6], 'carried on to the look only');
    assert.ok(v.carry <= v.age);
  }
});

// ---- loop 68

test('on a deep ball the rushers who see the throw jog after it, and the blockers keep their sets', () => {
  const e = reach(seeds('deep'), 'gun-doubles--four-verts', 'over--cover-1', (s) => s.thrown >= 0),
    s = e.s,
    thrown = s.tick;
  until(e, (x) => x.tick >= thrown + 60 || x.ball.state !== 'pass');
  if (s.ball.state !== 'pass') return;
  for (const p of s.players) {
    if (
      p.position === 'DL' &&
      !p.down &&
      p.ballAt >= 0 &&
      s.tick >= p.ballAt + 15 &&
      !e.inOnCatch(p)
    )
      assert.ok(
        speed(p) <= F.MOVES.jog.cycleSpeed + 0.6,
        `a lineman jogs (${speed(p).toFixed(1)})`,
      );
    if (p.position === 'OL' && p.side === s.poss)
      assert.ok((p.x - s.los) * s.attack < 3, 'a blocker does not run up the field after it');
  }
});

test("a man wrapped on the ball carrier is the tackle's: no blocker can take him off it", () => {
  const e = reach(seeds('wrapped'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    t = s.players.find((p) => p.side === 1 && p.position === 'LB' && !e.blockOf(p)),
    b =
      s.players.find((p) => p.side === 0 && p.position === 'TE') ??
      s.players.find((p) => p.side === 0 && p.position === 'RB');
  s.blocks = s.blocks.filter((x) => !x.members.some((m) => m.slot === b.slot));
  b.cool = 0;
  s.tackles = [{ by: t.slot, on: e.qb().slot, kind: 'tackle-wrap', made: true, turn: 0 }];
  e.engage(b, t, true);
  assert.equal(e.blockOf(t), null);
});

test('who wants the clock stopped or running goes by the side with the ball, on the live clock', () => {
  const e = reach(seeds('clock'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s;
  s.u.quarter = 4;
  s.clock = 60 / TICK;
  // each school's staff as it reckons the clock: ahead late with the ball, it wants it running
  const m = match('clockwant');
  Object.assign(m, { quarter: 4, clock: 60, clockRunning: true, down: 1, distance: 10, spot: 40 });
  const ahead = m.possession,
    behind = ahead === m.home ? m.away : m.home;
  if (ahead === m.home) [m.homeScore, m.awayScore] = [21, 14];
  else [m.homeScore, m.awayScore] = [14, 21];
  s.u.clockWants = {
    [s.u.offense]: FB.staffClockWant(m, ahead),
    [s.u.defense]: FB.staffClockWant(m, behind),
  };
  const o = s.players.find((p) => p.side === 0),
    d = s.players.find((p) => p.side === 1);
  assert.equal(e.bleeds(o), true, 'ahead late, the offense stays in bounds');
  assert.equal(e.hurry(o), false);
  assert.equal(e.bleeds(d), false, 'a defender with the ball is behind: he gets out');
  assert.equal(e.hurry(d), true);
  // before the last two minutes going out stops nothing past the ready: neither cares
  s.clock = 240 / TICK;
  assert.equal(e.bleeds(o) || e.hurry(d), false);
});

test('a throw away from the tackle box needs the ball outside five yards of the snap', () => {
  const e = reach(seeds('box'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    qb = e.qb(),
    put = (across) => {
      [qb.x, qb.z] = e.field(s, -5, across);
      return e.inTackleBox(qb);
    };
  assert.equal(put(4.8), true);
  assert.equal(put(5.2), false);
});

test('a loose ball is seen only by the men it is in front of, or near enough to feel', () => {
  const e = reach(seeds('loose'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s;
  // drop it behind the line, then watch who it comes into the eyes of
  s.ball.state = 'loose';
  s.ball.holder = -1;
  s.looseSince = -1;
  e.step([]);
  if (s.ball.state !== 'loose') return;
  const b = s.ball;
  for (const p of s.players) {
    const seen = (s.looseSeen[p.slot] ?? -1) >= 0,
      off = angle(Math.atan2(b.z - p.z, b.x - p.x), p.facing),
      near = Math.hypot(b.x - p.x, b.z - p.z);
    if (!seen)
      assert.ok(off >= e.cone(p) - 0.3 || near >= 1, `${p.position} it was in front of saw it`);
  }
});

test('a quarterback, a kicker and a punter are never spelled for breath; a tired back is', () => {
  const m = match('spell'),
    school = m.home;
  for (const pos of ['QB', 'K', 'P', 'RB']) {
    const depth = m.teams[school].players.filter((p) => p.position === pos);
    for (const p of depth) m.energy[p.id] = 1;
    const starter = FB.liveLineup(m, school, [{ spot: pos, position: pos }], () => 0)[0].athlete;
    m.energy[starter.id] = 0.2;
    const now = FB.liveLineup(m, school, [{ spot: pos, position: pos }], () => 0)[0].athlete;
    if (pos === 'RB') assert.notEqual(now.id, starter.id, 'a winded back comes out');
    else assert.equal(now.id, starter.id, `${pos} plays on`);
  }
});

test('a staff behind with no timeouts never spikes it when the spike would leave no snap', () => {
  const m = match('spike'),
    s = m.possession,
    other = s === m.home ? m.away : m.home;
  Object.assign(m, { quarter: 4, clock: 9, clockRunning: true, down: 2, distance: 6, spot: 75 });
  m.timeouts[s] = 0;
  if (s === m.home) [m.homeScore, m.awayScore] = [17, 19];
  else [m.homeScore, m.awayScore] = [19, 17];
  void other;
  const call = FB.liveStaffOffense(m, 'spike-call');
  assert.notEqual(call, 'spike', 'nine seconds is the last snap: it kicks or throws');
});

// ---- loop 67

test("on the half's last snap a staff in range kicks, and 4th-and-2 at its own 20 punts", () => {
  const m = match('last');
  Object.assign(m, { quarter: 2, clock: 3, clockRunning: false, down: 2, distance: 8, spot: 82 });
  assert.equal(FB.liveStaffOffense(m, 'last-call'), 'field-goal', 'nothing comes after it');
  Object.assign(m, { quarter: 1, clock: 600, clockRunning: false, down: 4, distance: 2, spot: 20 });
  assert.ok(FB.PUNTS.includes(FB.liveStaffOffense(m, 'fourth-call')), 'no going for it there');
});

test('a man on his feet runs over a man on the ground, not through him', () => {
  const up = { x: 0, z: 0, vx: 5, vz: 0, radius: 0.4 },
    down = { x: 0.5, z: 0.05, vx: 0, vz: 0, radius: 0.4, lying: true };
  RN.overBodies(
    [up, down],
    (m) => !!m.lying,
    () => false,
  );
  assert.ok(Math.hypot(down.x - up.x, down.z - up.z) >= 0.8 - 1e-9, 'pushed clear of the body');
  assert.ok(up.vx < 5, 'his run into him is turned aside');
});

test('a throw away goes at the feet of an eligible man ahead of the passer, within 30 yards', () => {
  const e = reach(
      seeds('away'),
      'gun-doubles--stick',
      'over--cover-1',
      (s) => s.tick > s.snap + 40 && s.snap >= 0,
    ),
    s = e.s,
    qb = e.qb(),
    v = e.awayMan(qb);
  assert.ok(v, 'a man to throw it at');
  assert.ok((v.x - qb.x) * s.attack > 0, 'ahead of him: never a backward pass');
  assert.ok(Math.hypot(v.x - qb.x, v.z - qb.z) < 30);
});

// ---- loop 66

test('the ball is snapped a few seconds at most after the set, not three to six', () => {
  for (const seed of seeds('cadence', 4)) {
    const e = snap(seed, 'gun-doubles--four-verts');
    let set = -1;
    for (let k = 0; k < 2000 && e.s.snap < 0 && !e.result; k++) {
      if (set < 0 && e.s.phase === 'set') set = e.s.tick;
      e.step([]);
    }
    if (e.s.snap < 0) continue;
    assert.ok((e.s.snap - set) * TICK < 3.5, `${((e.s.snap - set) * TICK).toFixed(1)} s set`);
  }
});

test('the passer trails a completion at a jog, never sprinting out to block', () => {
  const e = reach(
      seeds('trail'),
      'gun-doubles--stick',
      'over--cover-1',
      (s) => s.catcher >= 0 && s.ball.state === 'held' && s.ball.holder !== s.qbSlot,
    ),
    s = e.s,
    qb = e.qb(),
    caught = s.tick,
    P = Object.getPrototypeOf(e),
    trailPlay = P.trailPlay,
    offense = P.offense,
    go = P.go;
  // (what his own legs are asked each tick: the trail's spot and pace; a hit on him after the
  // throw moves him faster than his legs do, so his legs are what is checked)
  let asked = null,
    trailing = false,
    free = false;
  P.offense = function (p, busy) {
    if (p === qb) free = !busy;
    return offense.call(this, p, busy);
  };
  P.trailPlay = function (p) {
    trailing ||= p === qb;
    return trailPlay.call(this, p);
  };
  P.go = function (p, x, z, want, face) {
    if (p === qb) asked = want;
    return go.call(this, p, x, z, want, face);
  };
  try {
    for (let k = 0; k < 90 && !e.result; k++) {
      asked = null;
      trailing = false;
      free = false;
      e.step([]);
      const c = e.carrier();
      if (c < 0 || c === qb.slot) break;
      // (a reaction to see the catch and pick up the trail; his legs his own, not in a move or
      // a hit)
      if (s.tick > caught + 20 && free) {
        assert.ok(trailing, `he trails the play ${s.tick - caught} ticks after the catch`);
        assert.ok(
          asked !== null && asked <= Math.min(qb.top, F.MOVES.jog.cycleSpeed),
          `his legs asked for ${asked} (a jog ${F.MOVES.jog.cycleSpeed}, top ${qb.top.toFixed(2)})`,
        );
        assert.notEqual(qb.move, 'sprint');
      }
      assert.ok((qb.x - s.players[c].x) * s.attack < 1, 'he stays behind the play');
    }
  } finally {
    P.trailPlay = trailPlay;
    P.offense = offense;
    P.go = go;
  }
});

test("a screen's lineman opens the door: the man he let go runs on by him", () => {
  let checked = 0;
  for (const seed of seeds('door', 3)) {
    const e = snap(seed, 'gun-doubles--middle-screen');
    const first = {},
      past = {};
    for (let k = 0; k < 6000 && !e.result; k++) {
      e.step([]);
      const s = e.s;
      if (s.snap < 0) continue;
      // (a quick throw doesn't stop the man let go: he runs on at the catch, by the lineman)
      for (const p of s.players) {
        if (p.letGo < 0) continue;
        if (s.thrown < 0) first[p.slot] ??= s.tick;
        // (round him by design, as the passer's feel of the rush has him off it: `beat`)
        assert.ok(s.players[p.letGo].beat.includes(p.slot), 'the man let go is round him');
        if (first[p.slot] == null) continue;
        if (past[p.slot] == null && e.pastHim(p, s.players[p.letGo]) >= 1) past[p.slot] = s.tick;
        const b = e.blockOf(p);
        if (s.thrown < 0)
          assert.ok(
            !b || !b.members.some((m) => m.slot === p.letGo),
            'never blocks his bait again',
          );
      }
    }
    for (const k of Object.keys(first)) {
      checked++;
      assert.ok(past[k] != null, 'the bait gets by him');
    }
  }
  assert.ok(checked > 0, 'linemen let their men go');
});

test('a handoff is loose only till the ball is in the carry arm', () => {
  const take = F.MOVES['handoff-take'],
    carry = take.ball.find(([, at]) => at.startsWith('carry'));
  assert.ok(carry, 'the take has a frame where the ball reaches the carry arm');
  assert.equal(snap('tuck', 'gun-doubles--four-verts').tuckedAt(), carry[0]);
});

// ---- loop 65

test('on a dropback the edge rusher rides his arc up the field and the tackle kicks back two steps with him', () => {
  let deepest = 0,
    met = [],
    ridden = 0,
    how = '';
  for (const seed of seeds('arc', 3)) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-3-match');
    if (!until(e, (s) => s.snap >= 0)) continue;
    const s = e.s,
      edge = s.players.filter((p) => p.side === 1 && p.position === 'DL'),
      tackles = s.players.filter((p) => p.side === 0 && p.position === 'OL'),
      first = new Map();
    for (let k = 0; k < 150 && !e.result && s.thrown < 0; k++) {
      e.step([]);
      for (const p of edge) deepest = Math.max(deepest, -(p.x - s.los) * s.attack);
      // (his kick: where he is when he first takes on a rusher, his set; then how far a rusher
      // who wins with his move drives him back from there)
      for (const p of tackles) {
        const blk = e.blockOf(p),
          d = blk && blk.members.find((m) => m.side === 1),
          deep = -(p.x - s.los) * s.attack;
        if (d && !first.has(p.slot)) (first.set(p.slot, deep), met.push(deep));
        // (driven back in the block: off his man, beaten or turning to find the next one, he
        // goes where his feet take him)
        if (d && first.has(p.slot) && deep > ridden) {
          ridden = deep;
          const r = s.players[d.slot];
          how = `${seed} ${p.spot} ${((s.tick - s.snap) * TICK).toFixed(2)}s in, escaped ${s.escaped} scramble ${s.scramble} takeoff ${s.takeoff}, target ${p.target}, set at ${first.get(p.slot).toFixed(1)}, ${p.move}, on ${r.spot} ${r.move}, passer ${(-(e.qb().x - s.los) * s.attack).toFixed(1)} deep`;
        }
      }
    }
  }
  // (the maintainer: tackles seven to nine yards deep are far too deep; two or three off the line)
  assert.ok(deepest > 1.5, `an edge rusher gets up the arc (${deepest.toFixed(1)} yd deep)`);
  const kick = Math.max(...met);
  assert.ok(
    met.length && kick > 1.5 && kick < 3,
    `a tackle sets two or three off the line (${kick.toFixed(1)} yd)`,
  );
  assert.ok(ridden < 4.5, `nobody rides him back to the passer (${ridden.toFixed(1)} yd: ${how})`);
});

test('an edge pass block plays both roles on one clock and clears both on release, even after rewind', () => {
  const e = snap('arc-2', 'gun-doubles--four-verts', 'over--cover-3-match');
  assert.ok(until(e, () => e.now.players.some((p) => p.move === 'pass-block-fit')));
  const blocker = e.now.players.find((p) => p.move === 'pass-block-fit');
  const rusher = e.now.players[blocker.partner];
  assert.equal(rusher.move, 'pass-rush-fit');
  assert.equal(rusher.partner, blocker.slot);
  assert.equal(rusher.since, blocker.since);

  assert.ok(until(e, () => e.now.players[blocker.slot].move === 'pass-block-yield'));
  const restored = new FE.FootballLive();
  restored.restore(e.save());
  let released = false;
  for (let i = 0; i < 120 && !e.result; i++) {
    e.step([]);
    restored.step([]);
    const a = e.now.players[blocker.slot],
      b = e.now.players[rusher.slot];
    assert.deepEqual(restored.now.players[a.slot], a);
    assert.deepEqual(restored.now.players[b.slot], b);
    if (a.move === 'pass-block-release') {
      assert.equal(a.partner, -1);
      assert.ok(!F.pairedPassBlockMove(b.move));
      released = true;
      break;
    }
    assert.equal(a.cursor, b.cursor);
    assert.equal(a.partner, b.slot);
    assert.equal(b.partner, a.slot);
  }
  assert.ok(released, 'the pass block clears on an actual release');
});

test('engaged feet advance with the block and hold their step when it stalls', () => {
  const e = snap('blocking-steps', 'gun-doubles--inside-zone');
  const blocker = e.s.players.find((p) => p.side === 0 && p.position === 'OL');
  const tick = e.s.tick;
  RN.start(blocker, F.MOVES, 'block-engage', tick, { force: true });
  blocker.vx = 0;
  blocker.vz = 0;
  RN.advance(blocker, F.MOVES, tick + 1, 10);
  assert.equal(blocker.cursor, 0, 'the feet stay planted when both bodies stop');
  blocker.vz = -F.MOVES['block-drive'].cycleSpeed;
  RN.advance(blocker, F.MOVES, tick + 2, 10);
  assert.equal(blocker.cursor, 1, 'a lateral shove advances the same stride as a drive');
  assert.equal(F.MOVES['block-engage'].ticks, F.MOVES['block-drive'].ticks);
});

test('a defender is ready for a new block once his get-up finishes', () => {
  const e = snap('block-after-rise', 'i-form-pro--power');
  const s = e.s;
  const p = s.players.find((p) => p.side === 0 && p.position === 'OL');
  const d = s.players.find((p) => p.side === 1 && p.position === 'DL');
  s.phase = 'live';
  Object.assign(p, { x: s.los, z: 0, facing: 0, vx: 0, vz: 0, cool: 0 });
  Object.assign(d, { x: p.x + 0.71, z: 0, facing: Math.PI, vx: 0, vz: 0, down: false });
  RN.start(d, F.MOVES, 'get-up', s.tick, { force: true });
  d.cursor = 3;
  e.engage(p, d, true);
  assert.equal(e.blockOf(d), null);
  assert.equal(d.move, 'get-up');
  RN.start(d, F.MOVES, 'idle', s.tick, { force: true });
  e.engage(p, d, true);
  assert.ok(e.blockOf(d), 'the same geometry can make a block once he has stood');
});

test('a successful cut block starts the defender on the same contact cue', () => {
  for (const seed of seeds('cut-contact', 12)) {
    const e = snap(seed, 'i-form-pro--power');
    const s = e.s;
    const p = s.players.find((p) => p.side === 0 && p.position === 'OL');
    const d = s.players.find((p) => p.side === 1 && p.position === 'DL');
    s.phase = 'live';
    d.react = 60;
    RN.start(p, F.MOVES, 'block-cut', s.tick, { partner: d.slot, force: true });
    p.cursor = F.MOVES['block-cut'].markers.contact;
    e.cutBlock(p);
    if (d.move !== 'cut-down') continue;
    assert.equal(d.cursor, p.cursor);
    assert.equal(d.partner, p.slot);
    assert.ok(d.fired.includes('contact'));
    return;
  }
  assert.fail('a legal setup should produce a successful cut');
});

test('leaping and diving catches settle the ball as the receiver lands', () => {
  const e = snap('catch-landing', 'gun-doubles--four-verts');
  const receiver = e.s.players.find((p) => p.side === 0 && p.position === 'WR');
  for (const [move, anchor, to] of [
    ['catch-leap', 'two-hands-high', 'two-hands-chest'],
    ['catch-dive', 'two-hands-low', 'ground-cover'],
  ]) {
    const ball = RN.ball(receiver.x + 0.4, 1.75, receiver.z, 'pass');
    const def = F.MOVES[move];
    RN.start(receiver, F.MOVES, move, e.s.tick, { force: true });
    receiver.cursor = def.markers.secure;
    RN.attach(ball, receiver, anchor, FE.AVERAGE_HEIGHT);
    RN.carry(ball, receiver, def, F.ANCHORS, FE.AVERAGE_HEIGHT);
    assert.ok(Math.abs(ball.y - 1.75) < 1e-9, 'secure keeps the catch at the flight contact point');
    receiver.cursor = def.ticks;
    RN.carry(ball, receiver, def, F.ANCHORS, FE.AVERAGE_HEIGHT);
    assert.equal(ball.anchor, to);
    assert.equal(ball.holder, receiver.slot);
    assert.ok(ball.y < 1.45, 'the ball comes down into the grip');
  }
});

test('a committed diving catch has one step and keeps its takeoff heading', () => {
  const e = reach(
    seeds('dive-path'),
    'gun-doubles--four-verts',
    'over--cover-1',
    (s) => s.phase === 'live' && s.ball.state === 'pass',
  );
  assert.ok(e, 'a live forward pass');
  const s = e.s;
  const r = s.players[s.intended];
  const def = F.MOVES['catch-dive'];
  e.unlock(r);
  Object.assign(r, { x: 12, z: 15, facing: 0, vx: 0, vz: 0, down: false, ballAt: s.tick });
  RN.launch(s.ball, [13, 0.65, 17], 0.3, s.tick, FE.GRAVITY, 'pass');
  RN.start(r, F.MOVES, 'catch-dive', s.tick, { force: true });
  r.catching = 'catch-dive';
  const start = s.tick;
  for (let tick = 1; tick <= def.markers.secure; tick++) {
    s.tick = start + tick;
    RN.advance(r, F.MOVES, s.tick, FE.GRAVITY);
    const [x, z, facing] = [r.x, r.z, r.facing];
    e.think();
    assert.deepEqual([r.x, r.z, r.facing], [x, z, facing], 'only the dive moves the receiver');
  }
  assert.equal(r.facing, r.origin[2]);
  assert.ok(Math.abs(r.x - (r.origin[0] + RN.travelAt(def, def.markers.secure)[0])) < 1e-9);
  const [x, y, z] = RN.anchorPoint(r, [1.02, 0.66, 0], FE.AVERAGE_HEIGHT);
  const within = RN.ball(x, y, z, 'pass');
  const outside = RN.ball(x + 0.75, y, z, 'pass');
  assert.ok(RN.inReach(r, def, within, FE.AVERAGE_HEIGHT));
  assert.equal(
    RN.inReach(r, def, outside, FE.AVERAGE_HEIGHT),
    false,
    'the receiver waits for the ball to arrive at his outstretched hands',
  );
});

test("a tackler aims his shoulder at the man's chest, whatever his own height", () => {
  const e = reach(seeds('chest'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    on = s.players.find((p) => p.side === 0 && p.position === 'WR'),
    hitter = s.players.find((p) => p.side === 1 && p.position === 'S'),
    hitFoul = FC.hitFoul;
  let aim = null;
  FC.hitFoul = (o, ...rest) => ((aim = o), hitFoul(o, ...rest));
  try {
    Object.assign(hitter, { x: on.x - 1, z: on.z, vx: 7, vz: 0, height: on.height - 4 / 36 });
    on.y = 0;
    s.judged = [];
    e.roughs(hitter, on, 7, 0, 0);
  } finally {
    FC.hitFoul = hitFoul;
  }
  const chest = FC.shoulderAt(on.height, 1, 0) - FC.CHEST_BELOW;
  assert.ok(aim, 'the hit is judged');
  assert.ok(Math.abs(aim.shoulder - chest) < 0.3 / 36, 'a shorter man rises to the chest');
  assert.ok(aim.shoulder < aim.neck, 'square on a standing man is below the neck');
});

test('a pursuer already into his hit on a live runner as the whistle blows draws no flag', () => {
  // a man coming in on a scrambler as he went down (a whistle a tick before the hit) was judged
  // as hitting a defenseless man down: his shoulder over the low man's neck was targeting and an
  // ejection, twice in one game. A hit he could not pull up from is the play's tackle on a live
  // runner, no foul; one he had the time to pull up from still is
  const high = { speed: 8, shoulder: 1, neck: 0.5, tackle: 70, could: 0.3 },
    sees = () => true;
  assert.equal(
    FC.hitFoul({ ...high, late: 0.05, dead: true }, 0, sees),
    null,
    'into it at the whistle',
  );
  assert.equal(
    FC.hitFoul({ ...high, late: 0.6, dead: true }, 0, sees),
    'high',
    'a hit he could have pulled up from',
  );
  // (a passer or a receiver in his catch is defenseless from the throw: high at once is high)
  assert.equal(FC.hitFoul({ ...high, late: 0.05 }, 0, sees), 'high');
  // the play's own hit after the whistle is judged as one, on its time since the whistle
  const e = snapTill(
    'deadhit',
    'gun-doubles-te--inside-zone',
    'over--cover-1',
    (e, s) => s.phase === 'live' && e.carrier() >= 0,
  );
  assert.ok(e, 'a run with the ball live');
  const s = e.s,
    on = s.players[e.carrier()],
    hitter = s.players.find((p) => p.side !== s.poss && p.position === 'LB'),
    hitFoul = FC.hitFoul;
  let aim = null;
  FC.hitFoul = (o, ...rest) => ((aim = o), hitFoul(o, ...rest));
  try {
    Object.assign(hitter, { x: on.x - s.attack, z: on.z, vx: 7 * s.attack, vz: 0 });
    s.judged = [];
    s.phase = 'whistle';
    s.whistle = s.tick - 2;
    s.runner = on.slot;
    e.deadHit(on, hitter, { speed: 7 });
  } finally {
    FC.hitFoul = hitFoul;
  }
  assert.ok(aim, 'the hit is judged');
  assert.equal(aim.dead, true);
  assert.ok(Math.abs(aim.late - 2 / 60) < 1e-9);
  assert.ok(!s.ejected.includes(hitter.slot), 'into it at the whistle: nobody thrown out');
});

test('a nose on the center at the snap takes his body, not the snap: the ball still goes back', () => {
  // a nose tackle in the center's hands a tick into the snap started the block's own move on
  // him, cutting his snap short with the ball still in his hands: he was the ball carrier,
  // dove forward 3.5 yards as one, and the nose logged a missed tackle on him with a free run
  // at the passer. The snap is now played out under the block, and nobody runs with it
  for (const [o, d] of [
    ['under-center-trey--levels', 'okie--long-stick'],
    ['gun-doubles--four-verts', 'okie--long-stick'],
  ]) {
    const e = snap('nose-' + o, o, d),
      s = e.s;
    assert.ok(
      until(e, (s) => s.snap >= 0 && s.tick >= s.snap + 1),
      'snapped',
    );
    const c = s.players[s.ball.holder],
      nose = s.players
        .filter((p) => p.side !== s.poss)
        .sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0];
    assert.equal(c.move, 'snap');
    e.engage(c, nose, true);
    for (let k = 0; k < 12 && !e.result; k++) {
      e.step([]);
      // the block holds them, his snap plays on, and nobody carries it while it goes back
      assert.notEqual(e.carrier(), c.slot, `${o}: the center as the carrier`);
      if (s.ball.holder === c.slot) assert.equal(c.move, 'snap', `${o}: his snap cut short`);
    }
    assert.ok(e.blockOf(c), `${o}: the nose still in his block`);
    assert.notEqual(s.ball.holder, c.slot, `${o}: the ball never left his hands`);
  }
});

test("a passer who hasn't felt a block yet pictures its protector picking the man up", () => {
  // (his read of the rushers' legs exact: the margin his awareness gives it is its own test)
  exactSizes(() => {
    // a rusher out of the passer's eyes since the snap is as the snap left him, nobody on him
    // yet; but the man who had in fact got to him was in a block, so the picture left him out of
    // the protectors who pick men up, and the rusher came free in it, on the passer at once. The
    // pocket was gone 0.55 s into a three-step drop with every rusher blocked: a throw away.
    // (The lineman in a block is kept out of the passer's eyes from then on, his feel of him
    // as the snap left him: how often that happens on its own is the snap's)
    let felt = 0;
    const free = [];
    for (const seed of seeds('unfelt', 12)) {
      const e = snap(seed, 'weak-i--smash', 'odd-under--boundary-cat'),
        s = e.s;
      let d = null;
      until(e, (s) => {
        if (s.thrown >= 0 || s.phase === 'whistle') return true;
        if (s.snap < 0 || s.ball.holder !== s.qbSlot || s.tick < s.snap + 10) return false;
        d = s.players.find((o) => o.side !== s.poss && o.position === 'DL' && e.blockOf(o)) ?? null;
        return !!d;
      });
      if (!d || s.thrown >= 0 || s.phase === 'whistle') continue;
      const sight = e.inSight.bind(e),
        o = d.slot * 10; // (FELT: the numbers the passer keeps on each man)
      e.inSight = (q, x) => (x.slot === d.slot ? false : sight(q, x));
      [-1, -1, -1, 0, 0, 0, 0, 0, 0, 0].forEach((v, k) => (s.felt[o + k] = v));
      for (let k = 0; k < 30 && !e.result; k++) {
        e.step([]);
        if (s.thrown >= 0 || s.phase === 'whistle' || s.ball.holder !== s.qbSlot) break;
        const qb = s.players[s.qbSlot];
        if (!e.blockOf(d) || e.feltHeld(qb, d)) continue;
        felt++;
        const r = e.rushClock(qb).find((x) => x.slot === d.slot);
        // (a man his picture has never getting to him, `legs` Infinity, is nobody's to pick up;
        // and the picture plays the protector on him as he goes after him: one it has get round
        // him is free in it, but not on the passer before he would feel the block, a look away)
        if (r && !r.block && r.legs < e.looks(qb) * TICK)
          free.push(`${seed} ${((s.tick - s.snap) * TICK).toFixed(2)}s ${r.legs.toFixed(2)}s off`);
      }
    }
    assert.ok(felt > 0, 'a lineman in a block the passer has yet to feel');
    assert.deepEqual(free, [], 'pictured free');
  });
});

test('a tackle on a dropback kicks a couple of steps back and walls the edge from there, never back toward the passer', () => {
  // a tackle once kicked back to the first spot on a wide rusher's way to the passer he could
  // beat him to: against a man coming hard off the edge that was back by the passer, seven to
  // nine yards deep by two seconds on nearly every dropback, and the gap inside him opened for
  // the blitz. He sets his kick steps deep (`setDepth`) and walls the man from there
  const e = snap('kickslow', 'gun-doubles--four-verts', 'over--cover-1'),
    s = e.s;
  assert.ok(
    until(e, (s) => s.snap >= 0 && s.tick >= s.snap + 2),
    'snapped',
  );
  const qb = s.players[s.qbSlot],
    t = s.players.find((p) => p.side === s.poss && p.spot === 'RT'),
    d = s.players.find((p) => p.side !== s.poss && p.position === 'DL'),
    at = (p, down, across) => {
      p.x = s.los + down * s.attack;
      p.z = across;
      p.vx = 0;
      p.vz = 0;
    };
  at(qb, -7, 0);
  at(t, -1, 3);
  at(d, 0, 7);
  d.vx = -6 * s.attack;
  d.vz = -2;
  assert.equal(t.does.do, 'protect');
  e.see = e.felt = e.known = (_p, o) => o;
  e.pickRusher = () => d.slot;
  t.target = d.slot;
  let depth = null;
  const wall = e.wall;
  e.wall = (_p, _t, _q, dd) => (depth = dd);
  e.protect(t, t.does);
  e.wall = wall;
  assert.equal(depth, e.setDepth(t), 'his set, whoever is coming');
  assert.ok(
    e.originDown(t) - depth <= 3,
    `a couple of steps: ${(e.originDown(t) - depth).toFixed(1)} yards`,
  );
});

test('a tackle riding an edge rusher up his arc stops two steps off the line and holds there', () => {
  // the tackle rode the end up his arc to the passer's depth on every long dropback, seven yards
  // deep by two seconds: the arc ends as deep as the tackle kicks (`KICK_DEEP`), and from there
  // the man has to beat him with a move
  const FCm = FC,
    beats = FCm.rushBeats;
  FCm.rushBeats = () => -Infinity;
  let rode = 0;
  try {
    for (const seed of seeds('kickhold', 4)) {
      const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-1'),
        s = e.s;
      e.startThrow = () => undefined;
      if (!until(e, (st) => st.snap >= 0 && st.tick >= st.snap + 120)) continue;
      for (const t of s.players.filter(
        (p) => p.side === s.poss && (p.spot === 'LT' || p.spot === 'RT'),
      )) {
        const b = e.blockOf(t);
        if (!b || !b.members.some((m) => m.side !== s.poss && e.onEdge(s.players[m.slot])))
          continue;
        rode++;
        const deep = e.originDown(t) - e.downOf(t);
        assert.ok(
          deep <= 1.5 + 2 * t.radius + 0.2,
          `${seed} ${t.spot} ${deep.toFixed(2)} yards back`,
        );
      }
    }
  } finally {
    FCm.rushBeats = beats;
  }
  assert.ok(rode > 0, 'a tackle on an edge rusher two seconds in');
});

test('a passer throws it away only with the pocket going, and through his reads in a clean pocket his men with their routes run work back open', () => {
  // a passer threw it away 0.73 s into a quick game with the nearest rusher 3.4 s off, through
  // his reads with every man weighed. the maintainer: with the routes run, receivers work up, back or
  // across to get open again; the passer doesn't throw it away because his reads are done
  let aways = 0,
    clean = [];
  for (const [play, def] of [
    ['heavy-ace--stick', 'okie--palms'],
    ['singleback-trips--dagger', 'tite-nickel--two-read'],
    ['empty-trey--flood', 'dime--two-man'],
  ])
    for (const seed of seeds('noaway', 6)) {
      const e = snap(seed, play, def),
        s = e.s,
        start = e.startThrow;
      e.startThrow = function (p, at) {
        if (at === -1 && p.slot === s.qbSlot) {
          aways++;
          const lead = this.lead(p),
            going = this.lasts(this.rushClock(p), this.screenRead() ? lead : lead * 2) < 0.5;
          if (!going) clean.push(`${play} ${seed} ${((s.tick - s.snap) * TICK).toFixed(2)}s`);
        }
        return start.call(this, p, at);
      };
      until(e, (st) => st.thrown >= 0 || st.phase === 'whistle');
    }
  assert.deepEqual(clean, [], `${aways} throws away`);
  // through his reads in the pocket, a man whose route is run out (past its last leg) breaks off
  // to open grass (`drillTo`), as his men do once the passer is on the move; a man still on his
  // route keeps running it, and nobody breaks off while the passer is still on his reads
  let drilled = 0;
  for (const seed of seeds('drillpocket', 6)) {
    const e = snap(seed, 'heavy-ace--stick', 'okie--palms'),
      s = e.s;
    // (the passer holding it: a quick game is thrown before this)
    e.startThrow = () => undefined;
    if (!until(e, (st) => st.snap >= 0 && st.read === 'pocket' && st.tick >= st.snap + 50))
      continue;
    if (s.escaped || s.takeoff !== null || s.thrown >= s.snap) continue;
    const men = s.players.filter(
      (p) => p.side === s.poss && p.does?.do === 'route' && p.does.route.depth >= 0,
    );
    if (men.length < 2) continue;
    const [one, other] = men,
      leg = one.leg,
      look = s.look;
    one.leg = one.legs.length;
    other.leg = Math.min(other.leg, other.legs.length - 1);
    s.look = s.reads.length;
    if (e.drillTo(one)) drilled++;
    assert.equal(e.drillTo(other), null, `${seed}: ${other.spot} still on his route`);
    s.look = 0;
    assert.equal(e.drillTo(one), null, `${seed}: no drill while he is still on his reads`);
    one.leg = leg;
    s.look = look;
  }
  assert.ok(drilled > 0, 'receivers work back open in a clean pocket');
});

test('a fake that is stopped gains nothing or loses: a fourth and one is no sure thing', () => {
  // the coaches' answer had a stopped fake gaining a yard, so a fake field goal on fourth and
  // one looked like a sure first down
  const FILM = require(path.resolve(dir, 'live/football-film.js')),
    bins = FILM.GAIN_BINS;
  let checked = 0;
  for (const [unit, row] of Object.entries(FILM.FAKE_FILM))
    for (const [against, reel] of Object.entries(row)) {
      const n = reel[bins.length + 2];
      let short = 0,
        gets = 0;
      bins.forEach((y, i) => {
        if (y >= 1 && y < 4) short += reel[i];
        if (y >= 4) gets += reel[i];
      });
      assert.equal(short, 0, `${unit} v ${against}: a stopped fake gaining`);
      assert.ok(gets / n < 0.65, `${unit} v ${against}: works ${(gets / n).toFixed(2)}`);
      checked++;
    }
  assert.ok(checked >= 5, `${checked} fakes`);
});

test('a back on a check-release takes the rusher who comes on his side and stays on him', () => {
  // a back given the checkdown on a dropback stood in for his first reaction off the snap,
  // before any blitzer had got to him, then left on his route with the man coming: the blitzer
  // walked in free. His check-release is his protection first (`pickUp`): he stays on the man
  // he has till a lineman takes him or he is down, out for the checkdown only then
  let held = 0;
  for (const seed of seeds('checkrelease', 16)) {
    const e = snap(seed, 'singleback-deuce--y-cross', 'tite--creeper-mike'),
      s = e.s,
      b = s.players.find((p) => p.side === s.poss && p.position === 'RB');
    assert.ok(b, 'a back');
    assert.ok(b.does.route.late, 'a check-release');
    e.startThrow = () => undefined;
    if (!until(e, (s) => s.snap >= 0 && s.ball.holder === s.qbSlot && b.target >= 0)) continue;
    let on = b.target;
    const react = Math.ceil(b.react / BD.freshness(b)),
      leg = b.leg;
    for (let k = 0; k < 4 * react && !e.result && s.ball.holder === s.qbSlot; k++) {
      e.step([]);
      if (b.target === on) {
        assert.ok(s.tick < b.late || b.leg === leg, 'out on his route with his man coming');
        held++;
        continue;
      }
      // off him only for a lineman on him or him down
      const m = s.players[on],
        taken = e.engaged(m);
      assert.ok(m.down || (taken >= 0 && taken !== b.slot), 'he left a man coming free');
      on = b.target;
      if (on < 0) break;
    }
  }
  assert.ok(held > 30, `a back stayed on his man ${held} ticks`);
});

test('a catch at the sideline is in with one foot down in bounds', () => {
  const e = reach(seeds('foot'), 'gun-doubles--four-verts', 'over--cover-1', live),
    side = FIELD.width / 2;
  assert.equal(e.cameDownIn({ x: 0, z: side + 0.05 }), true, 'his inside foot is in');
  assert.equal(e.cameDownIn({ x: 0, z: side + 1 }), false);
  assert.equal(e.inBounds({ x: 0, z: side }), false, 'a man standing on the line is out');
});

test('a field goal is kicked a beat after the snap: the hold takes its time', () => {
  for (const seed of seeds('fg', 3)) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('field-goal', seed, {}, [78, 78]));
    let kick = -1;
    for (let k = 0; k < 6000 && !e.result && kick < 0; k++) {
      e.step([]);
      for (const x of e.events)
        if (kick < 0 && /kick/.test(x.t) && x.t !== 'kickoff') kick = e.s.tick;
    }
    if (kick < 0) continue;
    const t = (kick - e.s.snap) * TICK;
    assert.ok(t > 1 && t < 1.6, `${t.toFixed(2)} s from snap to kick`);
  }
});

// ---- loop 70

test('on a gun dropback no cover man reads run off the back beside a passer catching the snap', () => {
  // (their read of the backs' legs exact: the margin awareness gives it is its own test)
  exactSizes(() => {
    for (const seed of seeds('gunkey', 6)) {
      const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-1'),
        ran = new Set(),
        notes = [];
      let ranFor = false;
      for (let k = 0; k < 6000 && !e.result && e.s.thrown < 0; k++) {
        e.step([]);
        // (a passer who takes off for the line is a run, and they read it)
        if (e.s.takeoff !== null) ranFor = true;
        if (ranFor) break;
        for (const p of e.s.players)
          if (p.side === 1 && p.cover && p.cover.kind !== 'rush' && p.reads === 'run') {
            if (!ran.has(p.spot)) {
              const qb = e.qb();
              notes.push(
                `${p.spot} ${e.s.tick - e.s.snap} ticks in: keyed ${p.keyed.toFixed(2)} bias ${p.readBias.toFixed(2)}, passer ${(qb.vx * e.s.attack).toFixed(2)} yd/s up, read ${e.s.read}, held ${e.s.ball.holder === qb.slot}`,
              );
            }
            ran.add(p.spot);
          }
      }
      if (e.s.snap < 0 || e.s.scramble || ranFor) continue;
      assert.deepEqual([...ran], [], `${seed}: read run on a dropback (${notes.join('; ')})`);
    }
  });
});

test('a man defender lines up across from the man he draws, not where the drawing had him', () => {
  for (const call of ['over--cover-1', 'nickel-over--cover-1']) {
    const e = snap('align-0', 'gun-doubles--four-verts', call);
    until(e, (s) => s.snap >= 0);
    for (const d of e.s.players) {
      if (d.side !== 1 || d.cover?.kind !== 'man') continue;
      const r = e.s.players[d.cover.on];
      if (r.position === 'RB') continue;
      assert.ok(
        Math.abs(d.z - r.z) < 2,
        `${call} ${d.spot} ${Math.abs(d.z - r.z).toFixed(1)} yd across from his ${r.position}`,
      );
    }
  }
});

test('the officials judge whom a pass is thrown to by where it comes down', () => {
  const e = reach(seeds('thrownto'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    [a, b] = s.eligible.filter((i) => s.players[i].side === s.poss && i !== s.qbSlot);
  const to = s.players[b];
  s.ball.state = 'pass';
  s.ball.flight = {
    start: s.tick,
    arrive: s.tick + 30,
    from: [0, 2, 0],
    v: [0, 0, 0],
    path: [to.x, 1, to.z],
  };
  s.intended = a;
  assert.equal(e.thrownTo(), b, 'the man it is coming down on, not the one the passer meant');
});

test("the passer reads a defender's disguise on his real coverage: a better cover man is harder to read", () => {
  // (the maintainer: real ratings in every read, the reader's awareness its margin of error)
  const e = reach(seeds('disguise'), 'gun-doubles--four-verts', 'over--cover-1', live),
    qb = e.qb(),
    d = e.s.players.find((p) => p.side !== qb.side && p.position === 'CB');
  d.skill = { ...d.skill, manCoverage: 99, zoneCoverage: 99, ballSkills: 99 };
  const good = e.breakDoubt(qb, d);
  d.skill = { ...d.skill, manCoverage: 40, zoneCoverage: 40, ballSkills: 40 };
  assert.ok(good > e.breakDoubt(qb, d), 'his real ratings are what the passer reads');
  assert.ok(!('seen' in d) && !('looks' in d), 'no usual-man picture of him');
});

test('after a turnover a chaser runs down the man he saw get the ball, not a pitch he has not seen', () => {
  const e = reach(seeds('turn'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    defense = s.players.filter((p) => p.side === 1),
    [old, now] = defense,
    chaser = s.players.find((p) => p.side === 0 && p.position === 'WR');
  s.poss = 1;
  e.carrier = () => now.slot;
  e.runner = () => now.slot;
  e.sawLoose = () => false;
  s.runnerWas = now.slot;
  s.runnerPrev = old.slot;
  s.runnerAt = s.tick;
  let chased = null;
  e.pursue = (p, c) => (chased = c);
  e.turnover(chaser);
  assert.equal(chased?.slot, old.slot, 'the pitch just went: he still has the man who had it');
});

test('a pursuer needing more speed than his square slide gives turns his hips and runs', () => {
  const e = reach(seeds('hips'), 'gun-doubles--inside-zone', 'over--cover-3-match', live),
    p = e.s.players.find((o) => o.side === 1 && o.position === 'LB'),
    face = p.facing,
    // 60 degrees off his facing, 10 yards away: square he only slides there
    x = p.x + 10 * Math.cos(face + Math.PI / 3),
    z = p.z + 10 * Math.sin(face + Math.PI / 3);
  assert.equal(e.squareTo(p, x, z, p.top, face), null, 'full speed there: he opens up and runs');
  assert.equal(e.squareTo(p, x, z, 0.5, face), face, 'at a walk he stays square');
});

test('on inside zone the linebackers read run off the line firing out, not a beat late', () => {
  for (const seed of seeds('izkey', 4)) {
    const e = snap(seed, 'gun-doubles--inside-zone', 'over--cover-3-match');
    let first = -1;
    for (let k = 0; k < 6000 && !e.result && first < 0; k++) {
      e.step([]);
      if (e.s.players.some((p) => p.side === 1 && p.position === 'LB' && p.reads === 'run'))
        first = e.s.tick;
    }
    if (e.s.snap < 0) continue;
    assert.ok(
      first >= 0 && (first - e.s.snap) * TICK < 0.75,
      `${seed}: ${((first - e.s.snap) * TICK).toFixed(2)} s`,
    );
  }
});

test('a passer through his reads with the pocket holding looks at his checkdown before he takes off', () => {
  const plays = [
    ['gun-doubles--double-slants', 'odd-under--cover-9'],
    ['gun-doubles--double-slants', 'stack-nickel--cover-3-sky'],
    ['gun-doubles--double-slants', 'over--cover-1-press'],
    ['gun-trey--spacing', 'nickel-under--long-stick'],
  ];
  for (const [i, [o, d]] of plays.entries()) {
    const e = snap(`t${[9011, 9033, 9110, 9010][i]}`, o, d),
      real = e.checkdown.bind(e);
    // (whether the rush left him the look when he gave up on the throw: the pocket holding; and
    // whether his eyes had been on every man he could throw to within a reaction by then, so he
    // has no man left to check down to)
    let holding = false,
      seenAll = false;
    const BD = require(path.resolve(dir, 'live/body.js'));
    e.checkdown = (qb, clock, lead) => {
      const every = Math.max(1, Math.round(qb.react / BD.freshness(qb)));
      holding = e.lasts(clock, every * TICK + F.MOVES.throw.markers.release * TICK + lead) >= 0.5;
      seenAll = e.s.players.every(
        (o) =>
          o.side !== qb.side ||
          o === qb ||
          o.down ||
          !e.throwable(o) ||
          !e.inSight(qb, o) ||
          e.lookedAt(qb, o),
      );
      return real(qb, clock, lead);
    };
    if (!until(e, (s) => s.takeoff !== null || s.escaped || s.thrown >= 0)) continue;
    const s = e.s;
    if (s.thrown >= 0 || !holding) continue;
    assert.ok(
      s.checked || seenAll,
      `${o} vs ${d}: left at ${((s.tick - s.snap) * TICK).toFixed(2)} s without a look at his checkdown`,
    );
  }
});

test('the passer prices local room once for each throw he considers', () => {
  // the maintainer, Nov 27: one throw per receiver, the loft or dart given (`kindOn`), not both weighed
  const e = reach(
      seeds('prune'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 60,
    ),
    qb = e.qb(),
    men = e.s.players.filter((r) => r.side === qb.side && r !== qb && r.legs.length);
  const real = e.localCatchRoom.bind(e);
  let calls = 0;
  e.localCatchRoom = (...a) => (calls++, real(...a));
  for (const r of men) {
    e.oddsMemo.clear();
    const one = e.throwOdds(qb, r);
    e.oddsMemo.clear();
    const asked = e.throwOdds(qb, r, undefined, 0, [one.kind]);
    assert.equal(
      one.worth,
      asked.worth,
      `${r.position}: the ${one.kind} given is the ${one.kind} weighed`,
    );
  }
  assert.ok(calls > 0 && calls <= men.length * 2, `${calls} catch reads for ${men.length} men`);
});

test('skill against skill is the same power of two for a tired man between rating points', () => {
  const B = require(path.resolve(dir, 'live/body.js')),
    DM = require(path.resolve(dir, 'det-math.js'));
  for (const [a, b] of [
    [70.3, 80],
    [55, 54.25],
    [99, 12.7],
    [40.5, 40],
  ])
    assert.ok(Math.abs(B.versus(a, b) / DM.pow(2, (b - a) / B.VERSUS) - 1) < 1e-14);
});

test('a cover man on the receiver at the catch point gets his hands to some deep balls', () => {
  const plays = ['gun-doubles--four-verts', 'singleback-ace--four-verts', 'gun-trips--smash'],
    calls = ['over--cover-1', 'over--cover-1-press', 'nickel-over--cover-1'];
  let tight = 0,
    caught = 0;
  // (thrown into a man on him on purpose: the passer's own pick of throws reads the cover man
  // as the play has him, so the deep balls he throws into one are the ones the man doesn't get
  // to; on each snap the throw goes to the first deep receiver a man is on, in his reach and
  // running with him, the passer free to throw, as `a cover man on a deep receiver is on him`)
  for (let i = 0; i < 60; i++) {
    const e = snap(`dp${i}`, plays[i % 3], calls[Math.floor(i / 3) % 3]),
      s = e.s,
      start = e.startThrow.bind(e);
    let forcing = false,
      forced = false;
    e.startThrow = (p, to) => (forcing ? start(p, to) : undefined);
    e.legsNow = () => ({ room: -Infinity, z: 0 });
    e.moveHold = () => null;
    let near = null,
      air = 0;
    for (let k = 0; k < 6000 && !e.result; k++) {
      const qb = e.qb();
      if (
        !forced &&
        s.snap >= 0 &&
        s.thrown < s.snap &&
        !s.escaped &&
        s.takeoff === null &&
        s.ball.holder === qb.slot
      ) {
        const t = s.players.find((p) => {
          const m = s.players.find((d) => d.cover?.kind === 'man' && d.cover.on === p.slot);
          return (
            p.side === 0 &&
            p.does?.do === 'route' &&
            m &&
            e.downOf(p) > 15 &&
            Math.hypot(m.x - p.x, m.z - p.z) < m.arm + m.radius + p.radius &&
            Math.hypot(m.vx, m.vz) >= Math.hypot(p.vx, p.vz) - 1 &&
            !p.settled &&
            !(s.look >= s.reads.length && p.leg >= p.legs.length)
          );
        });
        if (t) {
          forced = true;
          forcing = true;
          e.startThrow(qb, t.slot);
          forcing = false;
        }
      }
      e.step([]);
      if (near !== null || s.ball.state !== 'pass' || s.intended < 0) continue;
      const r = s.players[s.intended];
      if (Math.hypot(s.ball.x - r.x, s.ball.z - r.z) >= 1.5) continue;
      near = Math.min(
        ...s.players.filter((d) => d.side !== s.poss).map((d) => Math.hypot(d.x - r.x, d.z - r.z)),
      );
      air = (r.x - s.los) * s.attack;
    }
    if (!forced || near === null || air < 15 || near >= 1.6) continue;
    tight++;
    if (['completion', 'touchdown'].includes(e.result.event.type)) caught++;
  }
  assert.ok(tight >= 6, `${tight} tight deep balls`);
  assert.ok(caught <= (tight * 2) / 3, `${caught} of ${tight} caught with a man on him`);
});

test('a man stepping round bodies on the ground keeps his pace, never gains it', () => {
  // between two men lying either side of his way, running into the gap between them: his speed
  // into each is turned along it, so two at once can't spin him up
  const man = { x: 0, z: 0, vx: -3, vz: 0.3, radius: 0.3 },
    lying = [
      { x: -0.5, z: 0.35, radius: 0.3 },
      { x: -0.5, z: -0.35, radius: 0.3 },
    ],
    pace = Math.hypot(man.vx, man.vz);
  for (let t = 0; t < 30; t++) {
    RN.overBodies(
      [man, ...lying],
      (m) => m !== man,
      () => false,
    );
    assert.ok(
      Math.hypot(man.vx, man.vz) <= pace + 1e-9,
      `tick ${t}: ${Math.hypot(man.vx, man.vz)}`,
    );
    man.x += man.vx / 60;
    man.z += man.vz / 60;
  }
});

test('a dive leaves the ground with the run he had and his spring at the man on top of it', () => {
  const e = snap('dive-launch', 'gun-doubles--four-verts'),
    p = e.s.players.find((x) => x.side === 1 && x.position === 'S');
  Object.assign(p, { x: 0, z: 0, vx: 0, vz: 8, facing: 0 });
  const at = F.MOVES['tackle-dive'].markers.leave,
    spring = p.springRun * BD.freshness(p);
  // the man straight ahead of him as he runs across: the spring goes at the man, the run stays
  e.intoTackle(
    p,
    { ...p, x: 2, z: 0, vx: 0, vz: 0, facing: 0 },
    { kind: 'tackle-dive', turn: null },
    at,
    1,
  );
  assert.ok(Math.abs(p.vz - 8) < 0.5, `his run across kept: ${p.vz}`);
  assert.ok(p.vx > 0, 'sprung at the man');
  assert.ok(Math.hypot(p.vx, p.vz) <= 8 + spring + 1e-9, 'no faster than his run and his spring');
});

test('a quarterback under center stays in at his center through the set, and a tackle gets up off itself at the whistle', () => {
  // under center: never shoved off his seat behind the ball
  const e = snap('under-seat', 'i-form-twins--outside-zone-weak');
  let last = null,
    most = 0;
  until(e, (s) => {
    const q = s.players[s.qbSlot];
    if (last && s.snap < 0) most = Math.max(most, Math.hypot(q.x - last[0], q.z - last[1]));
    last = [q.x, q.z];
    return s.snap >= 0;
  });
  assert.ok(most < 0.05, `the quarterback jumped ${most.toFixed(2)} yd in a tick at the line`);
  // the whistle on a tackle: nobody in it is flung off the others
  const r = snap('whistle-get-up', 'i-form-twins--outside-zone-weak');
  assert.ok(
    until(r, (s) => s.phase === 'whistle'),
    'the run was blown dead',
  );
  const men = r.s.tackles.flatMap((t) => [t.by, t.on]),
    at = new Map(men.map((i) => [i, [r.s.players[i].x, r.s.players[i].z]]));
  for (let k = 0; k < 30; k++) {
    r.step([]);
    for (const i of men) {
      const p = r.s.players[i],
        [x, z] = at.get(i);
      assert.ok(
        Math.hypot(p.x - x, p.z - z) <= p.top * (1 / 60) + 1e-6,
        `${p.slot} flung at the whistle`,
      );
      at.set(i, [p.x, p.z]);
    }
  }
});

test('helping a fallen teammate waits for landing, alignment, and an unbroken rise', () => {
  const e = snap('assisted-ground-recovery', 'i-form-twins--outside-zone-weak');
  const s = e.s;
  const [carrier, helper] = s.players;
  const def = F.MOVES['help-up'];
  Object.assign(s, { phase: 'whistle', runner: carrier.slot, helping: helper.slot });
  Object.assign(carrier, { x: 0, z: 0, vx: 0, vz: 0, facing: 0, radius: 0.5, down: true });
  RN.start(carrier, F.MOVES, 'tackled-side', s.tick, { dir: -1, force: true });
  Object.assign(helper, { x: 1.04, z: 0, vx: 0, vz: 0, facing: Math.PI, radius: 0.5 });
  RN.start(helper, F.MOVES, 'idle', s.tick, { force: true });
  s.end = s.tick + def.ticks + 1;
  carrier.cursor = F.MOVES['tackled-side'].markers.contact;
  e.helpUp(helper);
  assert.equal(carrier.move, 'tackled-side', 'the helper waits through the fall');
  carrier.cursor = F.MOVES['tackled-side'].ticks;
  helper.facing = 0;
  e.helpUp(helper);
  assert.equal(carrier.move, 'tackled-side', 'a player facing away cannot take the hand');
  helper.facing = Math.PI;
  s.end = s.tick + def.ticks - 1;
  e.helpUp(helper);
  assert.equal(s.helping, -1, 'the next play will not cut off an unfinished assist');
  assert.equal(carrier.move, 'tackled-side');
  s.end++;
  helper.x = def.align.offset[0];
  e.helpUp(helper);
  assert.equal(carrier.move, 'tackled-side', 'the helper leaves room to stand without a collision');
  Object.assign(helper, { x: 1.04, z: 0, vx: 0, vz: 0 });
  e.helpUp(helper);
  assert.deepEqual(
    [helper.move, carrier.move, helper.partner, carrier.partner, helper.dir, carrier.dir],
    ['help-up', 'helped-up', carrier.slot, helper.slot, -1, -1],
  );
  assert.equal(helper.since, carrier.since);
  assert.equal(def.markers.contact, F.MOVES['helped-up'].markers.contact);
  const nearby = s.players[12];
  Object.assign(nearby, { x: 0.21, z: 0, vx: 0, vz: 0, facing: 0, down: false });
  RN.start(nearby, F.MOVES, 'idle', s.tick, { force: true });
  s.whistle = s.tick - 2;
  e.settle();
  assert.ok(nearby.x > 0.21, 'standing players step back while he rises');
});

test('completed tackle partners recover before the next snap when there is room', () => {
  const e = snap('tackle-rise-after-whistle', 'i-form-pro--power');
  const s = e.s;
  const runner = s.players.find((p) => p.side === 0 && p.position === 'RB');
  const tackler = s.players.find((p) => p.side === 1 && p.position === 'LB');
  Object.assign(s, { phase: 'whistle', runner: runner.slot, helping: -1, end: s.tick + 66 });
  const hit = 'tackle-hit';
  RN.start(tackler, F.MOVES, hit, s.tick, { partner: runner.slot, force: true });
  e.pairTackle(tackler, runner, hit);
  s.tackles.push({ by: tackler.slot, on: runner.slot, kind: hit, made: true, turn: Math.PI });
  assert.equal(tackler.upAt, -1);
  assert.equal(runner.upAt, -1);
  for (const player of [runner, tackler]) {
    player.cursor = F.MOVES[player.move].ticks;
    e.finish(player);
    assert.ok(player.down);
    assert.ok(player.upAt > s.tick);
    assert.ok(player.upAt + F.MOVES['get-up'].ticks <= s.end);
  }
  s.tick = Math.max(runner.upAt, tackler.upAt);
  e.bodies();
  for (const player of [runner, tackler]) {
    assert.equal(player.move, 'get-up');
    assert.equal(player.down, false);
  }
  assert.equal(s.tackles.length, 0, 'the finished pair cannot pull either role back down');
});

test("a passer's picture of a zone man plays the man's own zone rules", () => {
  // one rule for both: his match calls, the man he picks and keeps to, and his read step
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/football-engine.ts'),
      'utf8',
    ),
    body = (name) => {
      const at = src.indexOf(`  private ${name}(`);
      return src.slice(at, src.indexOf('\n  private ', at + 10));
    };
  for (const name of ['zone', 'foresee'])
    for (const rule of ['matchCall', 'zoneThreat', 'zoneKept'])
      assert.ok(body(name).includes(`this.${rule}(`), `${name} asks ${rule}`);
  assert.ok(body('foresee').includes('this.readSlide('), 'the read step pictured');
  assert.ok(body('readStep').includes('this.readSlide('), 'the read step played');
  // and the picture follows him: half a second on, where the passer had each zone man going is
  // where he went, on average within half a yard along his way
  const reach = src.slice(
      src.indexOf('const ZONE_REACH'),
      src.indexOf('};', src.indexOf('const ZONE_REACH')),
    ),
    ZONES = [...reach.matchAll(/^\s+'?([a-z-]+)'?: [\d.]+,/gm)].map((m) => m[1]),
    H = 30,
    misses = [];
  for (const seed of ['zone-picture-1', 'zone-picture-2', 'zone-picture-3']) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-3-match'),
      want = [];
    for (let k = 0; k < 6000 && !e.result && e.s.thrown < 0; k++) {
      const s = e.s;
      if (s.snap >= 0 && s.ball.holder === s.qbSlot && (s.tick - s.snap) % 6 === 0)
        for (const d of s.players) {
          if (d.side === s.poss || d.down || d.cover?.kind !== 'zone' || d.cover.carry >= 0)
            continue;
          const seen = { x: d.x, z: d.z, vx: d.vx, vz: d.vz },
            [dx, dz] = e.foresee(d, seen, H * TICK, -1 - ZONES.indexOf(d.cover.zone));
          want.push({ d, at: s.tick + H, x0: d.x, z0: d.z, x: d.x + dx, z: d.z + dz });
        }
      e.step([]);
      for (const w of want)
        if (w.at === e.s.tick && e.s.thrown < 0 && !w.d.down) {
          const gx = w.d.x - w.x0,
            gz = w.d.z - w.z0,
            g = Math.hypot(gx, gz);
          if (g > 0.5) misses.push(((w.x - w.d.x) * gx + (w.z - w.d.z) * gz) / g);
        }
    }
  }
  assert.ok(misses.length >= 50, `pictures checked: ${misses.length}`);
  const mean = misses.reduce((a, b) => a + b, 0) / misses.length;
  assert.ok(Math.abs(mean) < 0.5, `the picture missed him by ${mean.toFixed(2)} yd along his way`);
});

test('the catch point is rated: ball skills against contested catching, the same in the read', () => {
  // even men, the ball in his eyes, a coin flip; his back to it, half the odds
  assert.ok(Math.abs(FC.contestWin(70, 70, true) - 0.5) < 1e-9);
  assert.ok(Math.abs(FC.contestWin(70, 70, false) - 1 / 3) < 1e-9);
  // thirty points of ball skills on the receiver double the odds, thirty fewer halve them
  assert.ok(Math.abs(FC.contestWin(99, 69, true) - 2 / 3) < 1e-9);
  assert.ok(Math.abs(FC.contestWin(40, 70, true) - 1 / 3) < 1e-9);
  // the play's fight and the passer's odds of the throw both ask it, and nothing at the catch
  // point is left to the old hand geometry (rakes, knocks)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/football-engine.ts'),
    'utf8',
  );
  assert.equal((src.match(/FC\.contestWin\(/g) ?? []).length, 2, 'fight and the throw odds');
  assert.ok(!/FC\.(raked|rakeShare|knockShare)\b/.test(src), 'no rake or knock geometry left');
});

// ---- loop 71

test('a pass blocker settles on his spot on a rusher and never slides through his body', () => {
  const e = snap('seed4', 'gun-doubles--smash', 'over--cover-4');
  let least = Infinity;
  for (let k = 0; k < 6000 && !e.result && e.s.thrown < 0; k++) {
    e.step([]);
    const s = e.s;
    if (s.snap < 0) continue;
    for (const g of s.blocks ?? []) {
      const o = g.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]),
        d = g.members.filter((m) => m.side === 1).map((m) => s.players[m.slot]);
      for (const a of o)
        for (const b of d)
          least = Math.min(least, Math.hypot(a.x - b.x, a.z - b.z) / (a.radius + b.radius));
    }
  }
  assert.ok(least < Infinity, 'there were blocks');
  assert.ok(least > 0.97, `a blocker got to ${least.toFixed(2)} of the two men's width`);
});

test('a rusher goes to the move that gets him somewhere, not the one his hands win most', () => {
  const e = reach(seeds('rushpick'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL'),
    b = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    spot = { set: true, bv: 0, onEdge: false, inside: false, rPad: 1, bPad: 1, grip: GRIP },
    moves = ['bull', 'club', 'rip', 'swim', 'spin'],
    share = (m) => FC.rushShare(m, d, 70, b, 70, { ...spot, tried: 0 }),
    low = moves.reduce((a, m) => (share(m) < share(a) ? m : a));
  // only the weakest move by hands gets him anywhere: it is the one he goes to
  assert.equal(
    FC.bestRush(d, 70, b, 70, spot, [], (m) => (m === low ? 1 : 0)),
    low,
  );
  // a bull rush's worth is the man driven back toward the passer, not nothing
  const near = e.moveGets(d, b, 'bull', null).by;
  assert.ok(near > 0, `bull gets ${near}`);
});

test("a read takes a block wearing on the man as the play's roll does: each try after the first more likely", () => {
  const e = reach(
      seeds('rise'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) =>
        s.snap >= 0 &&
        s.tick - s.snap >= 45 &&
        s.ball.holder === s.qbSlot &&
        s.blocks.some((x) => x.members.some((m) => s.players[m.slot].position === 'DL')),
    ),
    s = e.s,
    d = s.players.find((p) => p.position === 'DL' && e.blockOf(p)),
    en = e.blockOf(d),
    blockers = en.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]);
  // try by try: the first at its odds, each after it that much more
  assert.ok(Math.abs(e.stillOn(0.1, 1, 3, 0.05) - 0.9 * 0.85 * 0.8) < 1e-12);
  assert.ok(Math.abs(e.stillOn(0.1, 2, 2, 0.05) - (0.9 * 0.85 + 0.1 * 0.85 + 0.9 * 0.15)) < 1e-12);
  assert.equal(e.stillOn(0.1, 1, 3), e.stillOn(0.1, 1, 3, 0));
  const flat = { first: 0, every: 0.5, odds: 0.05 };
  assert.ok(
    e.offShare({ ...flat, rise: 0.02 }, 2) > e.offShare(flat, 2),
    'a wearing block breaks sooner',
  );
  // (off by then as often as his tries land: none before the first, the share after as rolled)
  assert.equal(e.offShare(flat, -0.1), 0);
  assert.ok(Math.abs(e.offShare(flat, 1.2) - (1 - e.stillOn(0.05, 1, 3))) < 1e-12);
  // the passer's read of the rusher's moves: the next try with the block a try longer on him,
  // as the play rolls it (`FC.rushWin`, twice as likely two and a half seconds in)
  const qb = e.qb(),
    move = { ...e.moveOdds(d, blockers, en, qb.x, qb.z) },
    tries = e.moveTriesOf(d, blockers, en);
  assert.ok(move.odds > 0, 'a move that gets him by');
  let next = 1;
  blockers.forEach((b, i) => {
    // (a try later: the play's roll with the block a try longer on him)
    if (tries.win[i] > 0)
      assert.ok(
        Math.abs(
          tries.later[i] -
            FC.rushWin(e.sk(d, 'passRush'), e.sk(b, 'passBlock'), e.heldFor(en) + move.every),
        ) < 1e-12,
      );
    next *= (1 - (1 - tries.later[i]) * e.squareAt(d, b, qb.x, qb.z)) * tries.by[i];
  });
  assert.ok(Math.abs(move.rise - (next - move.odds)) < 1e-12);
  assert.ok(move.rise > 0, 'each try after more likely');
  // and the runner's read of a defender a blocker meets in the open, the block only begun
  const w = FC.rushWin(70, 70);
  assert.ok(Math.abs(FC.rushWin(70, 70, 0.5) - w - (w * 0.5) / 2.5) < 1e-12);
});

test('a rusher mixes his moves: of those that get him as far, the one he has shown least of late', () => {
  // (every move beats the hands alike, so the first on the list won every tie: one move all day)
  const e = reach(seeds('rushtie'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL'),
    b = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    spot = { set: true, bv: 0, rv: 0, onEdge: false, inside: false, rPad: 1, bPad: 1, grip: GRIP },
    rushes = [];
  for (let i = 0; i < 12; i++) rushes.push(FC.bestRush(d, 70, b, 70, spot, rushes, () => 1));
  const used = new Set(rushes);
  assert.ok(used.size >= 4, `moves used: ${[...used]}`);
  assert.ok(!used.has('speed'), 'no speed rush off the edge');
  // (the first on the list, the bull, won every tie: a run defender bull rushed a block he can
  // only get off with a move)
  assert.ok(!used.has('bull'), 'a move that gets him off over a bull on a tie');
  for (let i = 1; i < rushes.length; i++) assert.notEqual(rushes[i], rushes[i - 1], `${rushes}`);
});

test('a receiver run into early whose hands close on nothing still has the flag judged', () => {
  // every ball that gets to a receiver and goes on by his hands has the contact on him weighed
  let missed = 0,
    unjudged = 0;
  for (const seed of seeds('dp', 12)) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-1'),
      fight = e.fight.bind(e),
      judge = e.interfered.bind(e),
      tryReal = FC.handsTry;
    let judged = false;
    e.interfered = (...a) => ((judged = true), judge(...a));
    e.fight = (...a) => {
      judged = false;
      const was = e.s.miss,
        out = fight(...a);
      if (was !== 'off' && e.s.miss === 'off') {
        missed++;
        if (!judged) unjudged++;
      }
      return out;
    };
    // hands that close on nothing, on every ball in the air
    FC.handsTry = (h, l) =>
      e.s.ball.state === 'pass' ? { ...tryReal(h, l), touch: false, clean: false } : tryReal(h, l);
    try {
      until(e, () => false);
    } finally {
      FC.handsTry = tryReal;
    }
  }
  assert.ok(missed > 0, 'balls went past the hands');
  assert.equal(unjudged, 0, `${unjudged} of ${missed} went by unjudged`);
});

test("a staff's snap waits a full second after the last man shifts, and one sooner is a flag", () => {
  const e = reach(
      seeds('shift'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.phase === 'set' && s.tick - s.start > 50,
    ),
    s = e.s,
    p = s.players.find((o) => o.side === 0 && o.position === 'WR');
  s.shiftedAt = s.tick;
  s.shifter = p.slot;
  e.step([]);
  assert.equal(s.phase, 'set', 'no snap inside the second');
  assert.equal(s.ready, false);
  // a snap 0.1 s after he settles: the crew sees it come short
  s.shiftedAt = s.tick - 6;
  e.seesOn = () => true;
  e.snapTime();
  assert.ok(
    s.fouls.some((f) => f.foul === 'illegal-shift'),
    'illegal shift flagged',
  );
});

test('a beaten cover man grabs only when he sees the passer looking at his man', () => {
  const e = reach(
      seeds('grab'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 60,
    ),
    s = e.s,
    qb = e.qb(),
    d = s.players.find(
      (p) => p.side === 1 && p.cover?.kind === 'man' && s.players[p.cover.on].position === 'WR',
    ),
    r = s.players[d.cover.on];
  // his man wide open fifty yards on: worth a hold whatever the down
  r.x = s.los + s.attack * 50;
  r.vx = 9 * s.attack;
  const away = Math.atan2(r.z - qb.z, r.x - qb.x) + Math.PI;
  e.known = (p, o) => (o === qb ? { ...qb, facing: away } : o);
  assert.equal(e.worthGrab(d, r), false, 'eyes the other way: he lets him go');
  e.known = (p, o) => (o === qb ? { ...qb, facing: away - Math.PI } : o);
  assert.equal(e.worthGrab(d, r), true, 'eyes on his man: he grabs');
});

test("the passer's rush clock finds the first even-money step the walk out to it would", () => {
  const e = reach(seeds('clock'), 'gun-doubles--four-verts', 'over--cover-1', live),
    step = 0.05;
  for (const legs of [0.3, 0.9, 1.7, 3.2, 9]) {
    const clock = [{ slot: 0, legs, block: null, collapse: Infinity }];
    let t = 0;
    while (t < 4 && e.lasts(clock, t + step) >= 0.5) t += step;
    assert.equal(e.onHimBy(clock), t + step, `legs ${legs}`);
  }
});

// ---- loop 72

test('a beaten pass blocker goes after the rusher at once, not after a lockout', () => {
  const e = reach(
      seeds('beaten'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) =>
        s.snap >= 0 &&
        s.tick > s.snap + 30 &&
        s.blocks.some((g) =>
          g.members.some((m) => m.side === 1 && s.players[m.slot].position === 'DL'),
        ),
    ),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL' && e.blockOf(p)),
    g = e.blockOf(d),
    blockers = g.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]);
  e.grabs = () => false;
  e.offBlock(g, d, blockers, true);
  for (const b of blockers) assert.ok(b.cool <= s.tick, `blocker free again in ${b.cool - s.tick}`);
});

test('half the distance to the goal goes to the inch, from either end', () => {
  // a snap from the 1 with the defense offside: to the half-yard line
  const a = snap('half-off', 'gun-doubles--four-verts');
  Object.assign(a.s.u, { spot: 99, mark: 0, distance: 1 });
  a.s.why = 'offside';
  a.finishDeadBall();
  assert.equal(a.result.penalty.mark, 0.5);
  assert.equal(a.result.event.afterSpot, 99);
  assert.match(a.result.event.text, /half the distance/);
  // a holding call on the defense from 2.7 yards out: to 1.35 out (the 99, a third of a yard
  // short of it)
  const b = reach(seeds('half-dh'), 'gun-doubles--four-verts', 'over--cover-1', live);
  Object.assign(b.s.u, { spot: 97, mark: 0.3, distance: 3 });
  const d = b.s.players.find((p) => p.side === 1);
  b.s.fouls = [
    {
      foul: 'defensive-holding',
      side: 1,
      slot: d.slot,
      yards: 10,
      at: 0,
      x: 0,
      t: b.s.tick,
      dead: false,
    },
  ];
  const pd = b.penaltyOf();
  assert.equal(pd.accept.afterSpot, 99);
  assert.ok(Math.abs(pd.mark + 0.35) < 1e-9, `mark ${pd.mark}`);
  // and on the offense from its own 3: to its 1.5
  const c = reach(seeds('half-oh'), 'gun-doubles--four-verts', 'over--cover-1', live);
  Object.assign(c.s.u, { spot: 3, mark: 0, distance: 10 });
  const o = c.s.players.find((p) => p.side === 0 && p.position === 'OL');
  c.s.fouls = [
    { foul: 'holding', side: 0, slot: o.slot, yards: 10, at: 0, x: 0, t: c.s.tick, dead: false },
  ];
  const po = c.penaltyOf();
  assert.equal(po.accept.afterSpot, 2);
  assert.equal(po.mark, -0.5);
});

/** A long field goal against the block with a man back, played out. */
function longKick(seed, spot = 40, patch = () => {}) {
  const e = new FE.FootballLive();
  e.start(S.sampleKick('field-goal', seed, { spot, defensePlay: 'fg-block-deep' }, [78, 78]));
  patch(e);
  let landed = false;
  for (let k = 0; k < 8000 && !e.result; k++) {
    e.step([]);
    if (e.s.kick.landed && !landed) {
      landed = true;
      assert.equal(e.result, null, 'a kick down short in the field of play is still live');
      assert.equal(e.s.ball.state, 'loose');
    }
  }
  return { e, landed };
}

test('a long field goal that comes down short is live: left alone it is theirs at the spot', () => {
  // (a man back with no run worth taking it for: he leaves it)
  const { e, landed } = longKick('fs40-0', 40, (x) => (x.returnRun = () => -99)),
    s = e.s,
    back = s.players[s.kick.returner];
  assert.equal(back.spot, 'G2');
  assert.ok(landed, 'it came down short');
  assert.equal(s.kick.touched, false, 'none of the receivers touched it');
  assert.equal(e.result.event.afterPossession, 'Away');
  assert.equal(e.result.event.afterSpot, 60, 'the previous spot');
  // the man back waits at his goal line, however far off the kick is
  const f = new FE.FootballLive();
  f.start(S.sampleKick('field-goal', 'fs-align', { spot: 40, defensePlay: 'fg-block-deep' }));
  const g2 = f.s.players.find((p) => p.side === 1 && p.spot === 'G2');
  assert.ok(Math.abs(g2.x - FIELD.half) < 0.6, `at ${g2.x}`);
});

test('the man back fields a short field goal he can get under and returns it when the run is worth it', () => {
  // from far enough out that it comes down well short of the end line, however he judges it; a
  // kick off the foot low comes down too soon in front of him to get under, and he leaves it
  let fielded = 0;
  for (const seed of seeds('fs40', 6)) {
    const { e, landed } = longKick(seed, 30, (x) => (x.returnRun = () => 99)),
      ev = e.result.event,
      k = e.s.kick,
      back = e.s.players[k.returner];
    const why =
      `${seed}: ${ev.text} (returner ${back?.spot}, his call ${k.out}, saw it at ${back?.ballAt}, ` +
      `landed ${landed}, touched ${k.touched}, ball ${e.s.ball.state} at ${e.downOf(e.s.ball).toFixed(1)})`;
    // (his to keep, unless the man who fielded it puts it on the ground on his return)
    if (!/recovers the fumble/.test(ev.text)) assert.equal(ev.afterPossession, 'Away', why);
    if (!/falls short/.test(ev.text)) continue;
    if (k.out) {
      fielded++;
      assert.ok(
        // (a big hit on his return can jar it loose, and the kick team can pick it up and score)
        /falls short(, returned \d+ yards by Away G2| and is returned for a touchdown|\. Home recovers the fumble|, and Home \w+ recovers the fumble)/.test(
          ev.text,
        ),
        why,
      );
      // (a return can end anywhere, the miss's own spot included: it is his ball off his hands)
      assert.equal(k.touched, true, why);
    } else {
      // left alone: his legs could not get him under it in time
      assert.equal(k.touched, false, why);
      assert.equal(ev.afterSpot, 70, why);
    }
  }
  assert.ok(fielded >= 1, 'never fielded one');
});

test('a staff puts a man back on a field goal its usual kicker would have to muscle, not a chip', () => {
  const m = match('fgdeep');
  m.spot = 50;
  assert.equal(FB.liveStaffDefense(m, 'field-goal', 'a'), 'fg-block-deep');
  m.spot = 85;
  assert.notEqual(FB.liveStaffDefense(m, 'field-goal', 'a'), 'fg-block-deep');
});

test('the receivers see a kick come off the foot within their reaction, not seconds later', () => {
  const e = new FE.FootballLive();
  e.start(S.sampleKick('punt', 'see-kick'));
  const s = e.s;
  assert.ok(
    until(e, (x) => x.kick.at >= 0),
    'kicked',
  );
  for (const d of s.players) {
    if (d.side !== 1 || d.down) continue;
    assert.ok(d.ballAt - s.kick.at < 60, `${d.spot} sees it ${d.ballAt - s.kick.at} ticks on`);
  }
});

test("a runner's move is timed against the tackler's own skill, not the one he takes him for", () => {
  let timed = 0,
    asView = 0;
  const real = FC.moveTiming;
  try {
    for (const seed of seeds('cut', 16)) {
      const e = snap(seed, 'gun-doubles--inside-zone', 'over--cover-1'),
        sk = e.sk.bind(e);
      let last = null;
      e.sk = (p, k) => (k === 'tackle' && (last = p), sk(p, k));
      FC.moveTiming = (a, b) => {
        timed++;
        if (!e.s.players.includes(last)) asView++;
        return real(a, b);
      };
      until(e, () => false);
    }
  } finally {
    FC.moveTiming = real;
  }
  assert.ok(timed > 0, 'moves were timed');
  assert.equal(asView, 0, `${asView} of ${timed} timed on the man as seen`);
});

test("the official judges a man's reach for the ball on his own rated legs", () => {
  const e = reach(
      seeds('reachpace', 16),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.ball.state === 'pass' && s.ball.flight && s.ball.flight.arrive - s.tick > 40,
    ),
    s = e.s,
    r = s.players.find((p) => p.side === 0 && p.position === 'WR'),
    d = s.players.find((p) => p.side === 1 && p.position === 'CB');
  const at = (yards) => {
    s.fouls = [];
    s.early = [d.slot];
    s.earlyFrom = [r.x, r.z, s.tick, r.slot, 0];
    e.interfered(-1, r.x + s.attack * yards, r.z);
    return s.fouls.some((x) => x.foul === 'pass-interference');
  };
  e.seesOn = () => true;
  e.flag = (p, foul) => (s.fouls.push({ foul, side: p.side, slot: p.slot }), true);
  // the farthest ball the flag comes for, a yard at a time
  const farthest = () => {
    let most = -1;
    for (let y = 1; y <= 100; y++) if (at(y)) most = y;
    return most;
  };
  const his = farthest();
  assert.ok(his > 0 && his < 100, `in his reach, and out of it: ${his}`);
  const [top, accel] = [r.top, r.accel];
  try {
    r.top = top * 1.4;
    r.accel = accel * 1.4;
    assert.ok(farthest() > his, 'a faster man gets to a ball farther off');
  } finally {
    r.top = top;
    r.accel = accel;
  }
});

test('the rush reckonings that reuse their scratch give what the plain ones do', () => {
  const e = reach(seeds('scratch'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL'),
    b = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    spot = { set: true, bv: 0.4, onEdge: true, inside: false, rPad: 1, bPad: 1.1, grip: GRIP },
    moves = ['bull', 'club', 'rip', 'swim', 'spin', 'speed'].filter((m) => FC.RUSH[m]);
  const plain = (rushes, gets) => {
    let best = 'bull',
      top = -Infinity,
      fewest = Infinity;
    for (const m of FC.RUSH_MOVES) {
      const tried = rushes.slice(-3).filter((t) => t === m).length,
        x = FC.rushShare(m, d, 70, b, 70, { ...spot, tried }) * gets(m);
      if (x > top || (x === top && (tried < fewest || (tried === fewest && best === 'bull'))))
        [top, fewest, best] = [x, tried, m];
    }
    return best;
  };
  for (const rushes of [[], ['rip'], ['rip', 'rip', 'swim', 'rip'], moves, [...moves, ...moves]])
    for (const gets of [() => 1, (m) => (m === 'bull' ? 0.2 : 0.7), (m) => m.length / 5]) {
      assert.equal(FC.bestRush(d, 70, b, 70, spot, rushes, gets), plain(rushes, gets));
      for (const m of FC.RUSH_MOVES)
        assert.equal(FC.triedOf(rushes, m), rushes.slice(-3).filter((t) => t === m).length);
    }
  // asked twice the same tick, a man's shed and the passer's best throw come out the same
  const qb = e.qb(),
    one = e.shedOdds(d, qb, qb.x, qb.z),
    two = e.shedOdds(d, qb, qb.x, qb.z);
  assert.deepEqual(one, two);
  const clock = e.rushClock(qb),
    h1 = { ...e.holding(qb, clock, 30, -1) },
    h2 = { ...e.holding(qb, clock, 30, -1) };
  assert.deepEqual(h1, h2);
});

// ---- loop 73

/** A match at a try after a touchdown, the try team's score and the other's. */
function tryAt(tag, quarter, clock, mine, theirs) {
  const m = match(tag);
  Object.assign(m, {
    phase: 'try',
    quarter,
    clock,
    clockRunning: false,
    down: 1,
    distance: 3,
    spot: 97,
  });
  m.tryTeam = m.possession;
  if (m.possession === m.home) [m.homeScore, m.awayScore] = [mine, theirs];
  else [m.homeScore, m.awayScore] = [theirs, mine];
  return m;
}

test('a two-point try is a play off the sheet: no kick at the gun, no knee', () => {
  // down 2 with three seconds left: the try is a play, not the last snap's field goal
  const late = tryAt('try-late', 4, 3, 20, 22),
    a = FB.liveStaffOffense(late, 'a');
  assert.ok(a === 'extra-point' || PB.livePlay(a), `${a} is a play`);
  assert.notEqual(a, 'field-goal');
  // up five with the other side out of timeouts: going for two, it runs a play
  const ahead = tryAt('try-ahead', 4, 90, 27, 22);
  ahead.timeouts[ahead.possession === ahead.home ? ahead.away : ahead.home] = 0;
  const b = FB.liveStaffOffense(ahead, 'a');
  assert.notEqual(b, 'kneel');
  // from the second overtime the try is a play whatever the clock says
  const ot = tryAt('try-ot', 6, 0, 30, 30);
  ot.otRound = 2;
  const c = FB.liveStaffOffense(ot, 'a');
  assert.ok(!['field-goal', 'kneel', 'spike', 'extra-point'].includes(c), c);
});

test('in overtime a staff never punts: the other side starts at the 25 either way', () => {
  for (const [distance, spot] of [
    [14, 58],
    [8, 45],
    [20, 40],
  ]) {
    const m = match(`ot-${spot}`);
    Object.assign(m, {
      quarter: 5,
      otRound: 1,
      otPossessions: 0,
      otFirst: m.possession,
      clock: 0,
      clockRunning: false,
      down: 4,
      distance,
      spot,
      homeScore: 24,
      awayScore: 24,
    });
    const call = FB.liveStaffOffense(m, 'ot');
    assert.ok(!FB.PUNTS.includes(call), `4th and ${distance} at ${spot}: ${call}`);
  }
});

test("a cover man running through the receiver's back to the ball is interference", () => {
  const e = reach(
      seeds('thruback'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.ball.state === 'pass' && s.ball.flight && s.ball.flight.arrive - s.tick > 30,
    ),
    s = e.s,
    f = s.ball.flight,
    r = s.players.find((p) => p.side === 0 && s.eligible.includes(p.slot) && p.position === 'WR'),
    d = s.players.find((p) => p.side === 1 && p.position === 'CB');
  const [lx, , lz] = RN.arcAt(s.ball, f.arrive);
  let bumped = 0;
  e.movedInto = () => true;
  e.playsBall = () => true;
  e.sawThrow = () => true;
  e.lostRun = () => 1;
  e.bump = () => bumped++;
  const contact = (behind) => {
    s.early = [];
    r.x = lx - s.attack * 3;
    r.z = lz;
    d.x = r.x + s.attack * (behind ? -1 : 1);
    d.z = lz;
    bumped = 0;
    e.earlyContact(r, d, { a: {}, b: {} });
    return bumped;
  };
  assert.equal(contact(true), 1, 'from behind, through his back: judged');
  assert.equal(contact(false), 0, 'both going for it, the cover man not behind him: let off');
});

// ---- loop 74

test('a zone defender rallies to the passer only once every man who could go out has shown his route', () => {
  const e = snap('seed1', 'empty-quads--all-hitches', 'over--cover-3-match'),
    s = e.s,
    rally = e.rally.bind(e);
  let rallies = 0;
  e.rally = (p, ...a) => {
    const r = rally(p, ...a);
    if (r) {
      rallies++;
      for (const slot of s.eligible) {
        const x = s.players[slot];
        if (slot === s.qbSlot || x.down || e.engaged(x) >= 0) continue;
        const seen = (e.eyesOn(p, x).x - s.los) * s.attack;
        assert.ok(seen > 0, `${x.position} ${seen.toFixed(2)} yd off the line as he sees him`);
      }
    }
    return r;
  };
  until(e, () => false);
  assert.ok(e.result, `the snap ends (${rallies} rallies)`);
});

test('a kick grows tighter the less time is left to answer it, with no cliff at a minute', () => {
  const at = (quarter, clock, home, away, kind = 'field-goal', iced = false) => {
    const e = new FE.FootballLive();
    e.start(
      S.sampleKick(
        kind,
        'stakes',
        { quarter, clock, score: { Home: home, Away: away }, iced },
        [78, 78],
      ),
    );
    return e.s.pressure;
  };
  const q1 = at(1, 900, 20, 22),
    late = at(4, 300, 20, 22),
    over = at(4, 61, 20, 22),
    under = at(4, 59, 20, 22),
    last = at(4, 3, 20, 22);
  assert.equal(typeof q1, 'number');
  assert.ok(
    q1 < late && late < over && over < under && under < last,
    `${[q1, late, over, under, last]}`,
  );
  assert.ok(under - over < 0.02, `a minute left is no cliff: ${over} then ${under}`);
  assert.equal(at(4, 3, 24, 22), 0, 'ahead already: nothing rides on it');
  assert.equal(at(4, 3, 10, 22), 0, 'two scores down: it does not tie or win');
  assert.ok(at(4, 300, 20, 22, 'field-goal', true) > late, 'iced');
});

/** A snap of `play` stepped to the tick before its pass leaves the passer's hand. */
function beforeThrow(seed, play, defense = 'over--cover-1') {
  const first = snap(seed, play, defense);
  if (!until(first, (s) => s.thrown >= 0)) return null;
  const e = snap(seed, play, defense);
  until(e, (s) => s.tick >= first.s.thrown - 1);
  return e;
}
test('an ineligible man downfield is flagged only on a pass that crosses the line', () => {
  const tried = { behind: 0, past: 0 };
  for (const [play, tag] of [
    ['gun-trey--rb-screen', 'behind'],
    ['gun-doubles--four-verts', 'past'],
  ])
    for (const seed of seeds(`cross-${tag}`, 4)) {
      const e = beforeThrow(seed, play);
      if (!e) continue;
      const s = e.s,
        ol = s.players.find((p) => p.side === 0 && p.position === 'OL');
      ol.x = s.los + s.attack * 6;
      ol.vx = 0;
      ol.vz = 0;
      // on open grass down there, not on top of a man in coverage (who would take him on)
      for (let z = -20; z <= 20; z += 0.5)
        if (!s.players.some((d) => d.side !== ol.side && Math.hypot(d.x - ol.x, d.z - z) < 4)) {
          ol.z = z;
          break;
        }
      e.seesOn = () => true;
      let flagged = false,
        crossed = false,
        engaged = false;
      until(e, (s) => {
        // (a man in a block with a defender at the throw is the blocking exception)
        if (s.thrown >= 0 && s.tick === s.thrown) engaged = e.engaged(ol) >= 0;
        if (s.ball.state === 'pass' && e.relX(s.ball.x) > 0) crossed = true;
        const f = s.fouls.some((f) => f.foul === 'ineligible-downfield');
        if (f && !flagged) {
          flagged = true;
          assert.ok(crossed, `${play}: flagged with the pass still behind the line`);
        }
        return s.ball.state !== 'pass' && s.thrown >= 0 && s.tick > s.thrown + 2;
      });
      if (s.thrown < 0 || engaged) continue;
      if (crossed) assert.ok(flagged, `${play}: the pass crossed and he was not flagged`);
      else assert.ok(!flagged, `${play}: never crossed, yet flagged`);
      tried[crossed ? 'past' : 'behind']++;
    }
  assert.ok(tried.behind > 0 && tried.past > 0, JSON.stringify(tried));
});

test("a man's care at the snap goes with what a jump costs his side on this down", () => {
  const u = FC.JUMP_RISK;
  // (a defense guessing the count jumps it about once in sixty starts, not once in thirty)
  assert.ok(BD.below(-u) < 1 / 55, `once in ${(1 / BD.below(-u)).toFixed(0)} starts`);
  assert.ok(Math.abs(FC.jumpMargin(0.5, 0.5) - u) < 1e-9, 'first and ten: the usual margin');
  assert.ok(FC.jumpMargin(1.5, 0.5) > u && FC.jumpMargin(0.2, 0.5) < u);
  assert.ok(FC.jumpMargin(3, 0.5) > FC.jumpMargin(1.5, 0.5));
  assert.equal(FC.jumpMargin(0, 0.5), 0, 'a free jump: on the ball itself, never before');
  const e = snap('care', 'gun-doubles--four-verts'),
    s = e.s,
    at = (down, distance, toGoal) => {
      Object.assign(s.u, { down, distance, spot: 100 - toGoal });
      return e.walkOffs(e.worthBy(1, 0), true);
    };
  const [fourth, usual] = at(4, 1, 40),
    [long] = at(4, 20, 80);
  assert.ok(fourth > usual && long < usual, `${fourth} ${usual} ${long}`);
});

test('the hard count goes when five free yards are worth more than usual by more than a doubt', () => {
  const e = snap('hard', 'gun-doubles--four-verts'),
    s = e.s,
    hard = Math.round(2.8 / TICK),
    share = (worth) => {
      e.walkOffs = () => worth;
      let n = 0;
      for (let k = 0; k < 300; k++) if (e.countCall(0) === hard) n++;
      return n / 300;
    };
  s.playClock = 25 / TICK;
  assert.equal(share([0, 1]), 0, 'worth nothing: never');
  const even = share([1, 1]),
    big = share([3, 1]);
  assert.ok(even < 0.3, `first and ten: only when he misjudges it, ${even}`);
  assert.ok(big > 0.95, `on a down five yards are worth three times as much: ${big}`);
});

test('the hard count weighs his own line losing its place in it: a line of backups never barks one', () => {
  const e = snap('hardline', 'gun-doubles--four-verts'),
    s = e.s,
    hard = Math.round(2.8 / TICK),
    sk = e.sk.bind(e),
    calls = () => {
      let n = 0;
      for (let k = 0; k < 100; k++) if (e.countCall() === hard) n++;
      return n;
    };
  s.playClock = 25 / TICK;
  // a down where five yards are worth three times a first and ten's: a disciplined line goes
  // on it
  e.walkOffs = () => [3, 1];
  const [draw, steady] = e.countOdds(3);
  assert.ok(calls() === 100, `the starters: ${draw} drawn, ${steady} early`);
  // the same down with backups on the line who lose their place in a long cadence: the flag it
  // risks on his own side outweighs what it draws
  e.sk = (p, k) => (p.side === 0 && p.slot !== s.qbSlot && k === 'reading' ? 20 : sk(p, k));
  const [, shaky] = e.countOdds(3);
  assert.ok(shaky > steady && shaky > draw, `${shaky} early against ${draw} drawn`);
  assert.equal(calls(), 0, 'backups: no hard count');
  // the plain counts still vary, whoever is on the line: a count the defense can time is a
  // jump for it on every snap
  e.walkOffs = () => [1, 1];
  for (const line of [sk, e.sk]) {
    const counts = new Set();
    e.sk = line;
    for (let n = 0; n < 6; n++) {
      s.u.n = n;
      counts.add(e.countCall(0));
    }
    assert.ok(counts.size > 1, `plain counts vary: ${[...counts]}`);
  }
  // and with nothing riding on the yards (a first and ten worth nothing) nobody barks one
  e.sk = sk;
  e.walkOffs = () => [0, 0];
  assert.equal(calls(), 0);
});

test('a defender with his front in the neutral zone past the ball is offside', () => {
  const e = reach(
      seeds('nz'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.phase === 'set',
    ),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL');
  d.x = s.los + s.attack * (d.radius + 0.08);
  e.seesOn = () => true;
  e.snapTime();
  assert.ok(
    s.fouls.some((f) => f.foul === 'offside' && f.side === 1),
    'his front a hair past the ball front point',
  );
  const f = new FE.FootballLive();
  f.start(S.sampleSnap('nz-0', { offensePlay: 'gun-doubles--four-verts' }, [78, 78]));
  until(f, (s) => s.phase === 'set');
  const g = f.s.players.find((p) => p.side === 1 && p.position === 'DL');
  for (const p of f.s.players)
    if (p.side === 1) p.x = f.s.los + f.s.attack * Math.max(p.radius + 0.3, f.downOf(p));
  g.x = f.s.los + f.s.attack * (g.radius + 0.2);
  f.seesOn = () => true;
  f.snapTime();
  assert.ok(
    !f.s.fouls.some((x) => x.foul === 'offside'),
    'his front short of the ball front point',
  );
});

test("the run-after-catch and rusher reckonings that reuse their scratch don't carry it over", () => {
  const e = reach(seeds('scratch74'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    rs = s.eligible.map((i) => s.players[i]).filter((p) => p.slot !== s.qbSlot),
    [a, b] = rs,
    one = e.afterCatch(a, a.x + s.attack * 8, a.z, 0.8),
    other = e.afterCatch(b, b.x + s.attack * 12, b.z, 1.1, s.attack, undefined, 0.3);
  assert.equal(e.afterCatch(a, a.x + s.attack * 8, a.z, 0.8), one);
  assert.equal(e.afterCatch(b, b.x + s.attack * 12, b.z, 1.1, s.attack, undefined, 0.3), other);
  const line = s.players.filter(
    (p) => p.side === 0 && p.position === 'OL' && p.does?.do === 'protect',
  );
  // (a pick hands out the rushers to the whole line: each asked from the same targets)
  const targets = line.map((p) => p.target),
    ask = () =>
      line.map((p) => {
        line.forEach((o, i) => (o.target = targets[i]));
        return e.pickRusher(p, p.does);
      }),
    picks = ask();
  e.afterCatch(a, a.x + s.attack * 5, a.z, 0.5);
  assert.deepEqual(ask(), picks);
});

// ---- loop 75

/** A punt snapped and in the air, its returner and the kick. */
function puntInAir(tag) {
  for (const seed of seeds(tag)) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('punt', seed, {}, [78, 78]));
    if (!until(e, (s) => s.kick && s.kick.at >= 0 && s.ball.state === 'kick' && s.ball.flight))
      continue;
    const s = e.s,
      p = s.kick.returner >= 0 ? s.players[s.kick.returner] : null;
    if (p) return { e, s, p, k: s.kick };
  }
  assert.fail('no punt got in the air');
}
test('a punt fair-caught in the receivers own end zone is a touchback, not their 1', () => {
  const { e, s, p, k } = puntInAir('fairez'),
    handsTry = FC.handsTry;
  k.fair = true;
  p.x = s.attack * (FIELD.half + 2);
  s.ball.x = p.x;
  s.ball.z = p.z;
  FC.handsTry = () => ({ clean: true, e: [0, 0] });
  try {
    e.fieldKick(p);
  } finally {
    FC.handsTry = handsTry;
  }
  assert.equal(s.why, 'touchback');
  until(e, () => false);
  assert.match(e.result.event.text, /touchback/i);
});

test('a punt returner lets one coming down in his end zone go, as he does inside his ten', () => {
  const { e, s, p } = puntInAir('letgo');
  let under = 0;
  e.underKick = () => under++;
  for (const yards of [-3, 5, 30]) {
    e.kickCatch = () => [s.tick + 30, s.attack * (FIELD.half - yards), 1.5, p.z];
    under = 0;
    e.returner(p, null);
    assert.equal(under, yards < 10 ? 0 : 1, `coming down ${yards} yd out from his goal`);
  }
});

test('a man meant to be off the line who sets up on it is no illegal formation; six on it is', () => {
  const set = () => {
    const e = reach(
      seeds('formation'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.phase === 'set',
    );
    e.seesOn = () => true;
    return e;
  };
  let e = set(),
    s = e.s;
  const off = s.players.find((p) => p.side === 0 && p.position === 'WR' && !p.onLine);
  assert.ok(off, 'a receiver set off the line');
  off.x = s.los - s.attack * 0.7;
  e.snapTime();
  assert.ok(!s.fouls.some((f) => f.foul === 'illegal-formation'), 'crept up onto the line');
  e = set();
  s = e.s;
  const on = s.players.filter((p) => p.side === 0 && p.slot !== s.qbSlot && e.downOf(p) > -1.15);
  assert.equal(on.length, 7, 'seven on the line as set');
  const end = on.find((p) => p.position !== 'OL');
  end.x = s.los - s.attack * 1.6;
  e.snapTime();
  assert.ok(
    s.fouls.some((f) => f.foul === 'illegal-formation' && f.slot === end.slot),
    'six on',
  );
});

test('the rush clock and the throw odds come out the same whatever order they are asked in', () => {
  const e = reach(
      seeds('order75'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 40,
    ),
    s = e.s,
    qb = e.qb(),
    rs = s.eligible.map((i) => s.players[i]).filter((p) => p.slot !== s.qbSlot),
    copy = (c) => c.map((r) => ({ ...r, block: r.block && { ...r.block } })),
    fresh = () => {
      e.clockTick = -1;
      e.oddsTick = -1;
    };
  fresh();
  const clock = copy(e.rushClock(qb)),
    odds = rs.map((r) => ({ ...e.throwOdds(qb, r) }));
  fresh();
  const back = rs
    .slice()
    .reverse()
    .map((r) => ({ ...e.throwOdds(qb, r) }))
    .reverse();
  assert.deepEqual(copy(e.rushClock(qb)), clock);
  assert.deepEqual(back, odds);
});

// ---- loop 76

const RK = require(path.resolve(dir, 'live/run.js')),
  FV = require(path.resolve(dir, 'live/football-value.js'));
/**
 * A throw or a kick on its way and a man stood across its path: `along` yards on from where it
 * is `from` of the way along its flight, `off` yards to the side, as tall as it is high going by
 * him (it goes by under his helmet), with every other man of his side already passed by. The
 * `hold` it gives keeps him there tick to tick as the ball comes on.
 */
function across(e, d, from, along, off) {
  const s = e.s,
    b = s.ball,
    f = b.flight,
    t = Math.ceil(f.start + (f.arrive - f.start) * from),
    [ax, , az] = RK.arcAt(b, t),
    [bx, , bz] = RK.arcAt(b, t + 1),
    L = Math.hypot(bx - ax, bz - az),
    [ux, uz] = [(bx - ax) / L, (bz - az) / L],
    x = ax + ux * along - uz * off,
    z = az + uz * along + ux * off;
  for (let k = t; k <= t + 8; k++) d.height = Math.max(d.height, RK.arcAt(b, k)[1] + 0.1);
  s.passedBy = s.players.filter((p) => p.side === d.side && p !== d).map((p) => p.slot);
  d.ballAt = -1;
  const hold = () => {
    d.x = x;
    d.z = z;
    d.vx = d.vz = 0;
  };
  hold();
  return hold;
}

test('a throw going through a man is judged where it comes nearest him, not tick by tick', () => {
  let tried = 0;
  for (const seed of seeds('nearest', 12)) {
    const e = snap(seed, 'gun-doubles--four-verts');
    if (
      !until(
        e,
        (s) => s.ball.state === 'pass' && s.ball.flight && s.tick === s.ball.flight.start + 1,
      )
    )
      continue;
    const s = e.s,
      d = s.players.find((p) => p.side === 1 && p.position === 'LB' && e.engaged(p) < 0);
    // on its path, most of the way from one tick's sample to the next, a man who never saw it
    const hold = across(e, d, 0.15, 0.8, 0),
      knock = e.knock.bind(e);
    let hit = false;
    e.knock = (by, ...r) => {
      if (by === d) hit = true;
      return knock(by, ...r);
    };
    until(e, (s) => {
      hold();
      return hit || s.passedBy.includes(d.slot) || s.ball.state !== 'pass';
    });
    if (s.ball.state !== 'pass' && !hit && !s.passedBy.includes(d.slot)) continue;
    tried++;
    assert.ok(hit, `${seed}: the ball went through him untouched`);
  }
  assert.ok(tried >= 3, `tried ${tried}`);
});

test('a rusher in a block sees the windup and gets his hands up, and they bat a ball that comes through them', () => {
  let raised = 0,
    tried = 0;
  for (const seed of seeds('armsup', 12)) {
    const e = snap(seed, 'gun-doubles--four-verts'),
      ups = new Map();
    if (
      !until(e, (s) => {
        for (const p of s.players)
          if ((s.armsUp?.[p.slot] ?? -1) >= 0 && !ups.has(p.slot))
            ups.set(p.slot, e.engaged(p) >= 0);
        return s.ball.state === 'pass' && s.ball.flight && s.tick === s.ball.flight.start + 1;
      })
    )
      continue;
    const s = e.s,
      blocked = [...ups].filter(([, engaged]) => engaged).map(([slot]) => s.players[slot]);
    if (!blocked.length) continue;
    raised++;
    // a raised pair of hands half a yard off the ball's path, his eyes never on it: a try
    const d = blocked[0],
      hold = across(e, d, 0.15, 1.5, 0.6),
      laneTry = FC.laneTry,
      seen = [];
    FC.laneTry = (o, luck) => {
      seen.push(o.move);
      return { touch: false, e: [0, 0] };
    };
    try {
      until(e, (s) => {
        hold();
        return s.passedBy.includes(d.slot) || s.ball.state !== 'pass';
      });
    } finally {
      FC.laneTry = laneTry;
    }
    if (!s.passedBy.includes(d.slot)) continue;
    tried++;
    assert.deepEqual(seen, ['hands-up'], `${seed}: his raised hands had no try at it`);
  }
  assert.ok(raised >= 3 && tried >= 2, `raised ${raised} tried ${tried}`);
});

test('a man going after a kick has his hands up off the snap, and they get a try at it unseen', () => {
  let planned = 0,
    tried = 0;
  const notes = [];
  for (const kind of ['field-goal', 'punt'])
    for (const seed of seeds(`leap-${kind}`, 4)) {
      // every man after it has reckoned his timing off the snap, on this snap's operation (the
      // kick off the foot, `kickIn`, `placeIn`) and the kick's way to him: the ones near its
      // line have their hands up as it gets to them, within a few tenths of it off the foot
      {
        const e = new FE.FootballLive();
        e.start(S.sampleKick(kind, seed, {}, [78, 78]));
        if (!until(e, (s) => s.kick && s.kick.at >= 0 && s.tick === s.kick.at + 30)) continue;
        const s = e.s,
          men = s.players.filter((p) => p.side === 1 && p.does?.do === 'block-kick');
        for (const p of men)
          assert.ok((s.leapPlan[p.slot] ?? -1) !== -1, `${kind} ${seed}: no timing`);
        const up = men.filter((p) => s.armsUp[p.slot] >= 0);
        planned += up.length;
        for (const p of up) assert.ok(s.armsUp[p.slot] > s.snap, 'up after the snap');
        for (const p of men)
          notes.push(
            `${kind} ${seed} ${p.spot}: snap ${s.snap} foot ${s.kick.at} plan ${s.leapPlan[p.slot]} up ${s.armsUp[p.slot]} at ${e.relX(p.x).toFixed(2)}`,
          );
      }
      const e = new FE.FootballLive();
      e.start(S.sampleKick(kind, seed, {}, [78, 78]));
      if (!until(e, (s) => s.kick && s.kick.at >= 0 && s.tick === s.kick.at + 1)) continue;
      const s = e.s,
        men = s.players.filter((p) => p.side === 1 && p.does?.do === 'block-kick'),
        up = men.filter((p) => s.armsUp[p.slot] >= 0);
      // raised hands half a yard off the kick's way, his eyes not yet on it: they have their try
      const d = up[0] ?? men[0];
      if (!d) continue;
      if (!up.length) s.armsUp[d.slot] = s.tick;
      s.leapAt[d.slot] = -1;
      const hold = across(e, d, 0, 1.2, 0.6),
        laneTry = FC.laneTry,
        offKick = e.offKick.bind(e);
      let touched = false;
      FC.laneTry = () => ({ touch: true, e: [0, 0] });
      e.offKick = (by, ...r) => {
        if (by === d) touched = true;
        return offKick(by, ...r);
      };
      try {
        until(e, (s) => {
          hold();
          return touched || s.passedBy.includes(d.slot) || s.tick > s.kick.at + 40;
        });
      } finally {
        FC.laneTry = laneTry;
      }
      if (!touched && !s.passedBy.includes(d.slot)) continue;
      tried++;
      assert.ok(touched, `${kind} ${seed}: his raised hands had no try at it`);
    }
  assert.ok(planned > 0 && tried >= 4, `up ${planned} tried ${tried}\n${notes.join('\n')}`);
});

test('a man come free in front of a place kick leaps for it on his timing off the snap', () => {
  let leapt = 0;
  for (const seed of seeds('leapfree', 4)) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('field-goal', seed, {}, [78, 78]));
    if (!until(e, (s) => s.snap >= 0)) continue;
    const s = e.s,
      d = s.players.find((p) => p.side === 1 && p.does?.do === 'block-kick');
    if (!d) continue;
    // free and two yards in front of the spot, on its line, from the snap
    const [kx, kz] = e.kickSpot(),
      hold = () => {
        d.x = kx + s.attack * 2;
        d.z = kz;
        d.vx = d.vz = 0;
      };
    until(e, (s) => {
      hold();
      return (s.leapAt[d.slot] ?? -1) >= 0 || (s.kick.at >= 0 && s.tick > s.kick.at + 20);
    });
    assert.ok(s.leapAt[d.slot] >= 0, `${seed}: never went up`);
    // up as the ball gets to him, not at the snap and not once it is by him
    const air = (s.leapAt[d.slot] - s.snap) * TICK;
    assert.ok(air > 0.4 && air < 1.6, `${seed}: up ${air.toFixed(2)} s after the snap`);
    leapt++;
  }
  assert.ok(leapt >= 2, `leapt ${leapt}`);
});

test('the kicking team picks up its own blocked punt behind the line and runs with it', () => {
  let advanced = 0,
    ran = 0;
  // (a third or more of blocked punts behind the line are the kicking team's: enough snaps to
  // see a few)
  for (const seed of seeds('advance', 24)) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('punt', seed, {}, [78, 78]));
    let forced = false,
      from = null;
    until(e, (s) => {
      if (!forced && s.kick && s.kick.at >= 0 && s.tick === s.kick.at + 3) {
        const r = s.players
          .filter((p) => p.side === 1)
          .sort(
            (a, b) =>
              Math.hypot(a.x - s.ball.x, a.z - s.ball.z) -
              Math.hypot(b.x - s.ball.x, b.z - s.ball.z),
          )[0];
        r.x = s.ball.x + s.attack * 0.5;
        r.z = s.ball.z;
        e.offKick(r, [0, 0]);
        forced = true;
      }
      if (forced && from === null && s.ball.holder >= 0 && s.players[s.ball.holder].side === 0) {
        assert.equal(s.recovered, s.ball.holder);
        from = s.ball.x;
      }
      return false;
    });
    if (from === null) continue;
    advanced++;
    // tackled where he is caught, some at once and some yards on
    ran = Math.max(ran, (e.s.endX - from) * e.s.attack);
  }
  assert.ok(advanced >= 2 && ran > 2, `advanced ${advanced}, the longest ${ran} yards`);
});

test('a late flag on a running clock stops it only for the walk-off: it starts again on the ready', () => {
  const m = match('latefoul');
  Object.assign(m, { quarter: 2, clock: 300, clockRunning: true, down: 2, distance: 6, spot: 40 });
  m.onReady = false;
  const d = m.possession === m.home ? m.away : m.home;
  FB.applyLateFoul(m, { foul: 'personal-foul', on: d, player: 'x' });
  assert.equal(m.clockRunning, true);
  assert.equal(m.onReady, true);
  const stopped = match('latefoul2');
  Object.assign(stopped, {
    quarter: 2,
    clock: 300,
    clockRunning: false,
    down: 2,
    distance: 6,
    spot: 40,
  });
  stopped.onReady = false;
  FB.applyLateFoul(stopped, { foul: 'personal-foul', on: d, player: 'x' });
  assert.equal(stopped.clockRunning, false);
  assert.equal(stopped.onReady, false);
});

/** A tie game late in the second quarter with the clock running, the defense's timeouts `dto`. */
function halfAt(clock, spot, down, oto, dto) {
  const m = match('halfend');
  Object.assign(m, {
    quarter: 2,
    clockRunning: true,
    down,
    distance: 10,
    clock,
    spot,
    homeScore: 7,
    awayScore: 7,
  });
  const s = m.possession,
    d = s === m.home ? m.away : m.home;
  m.timeouts[s] = oto;
  m.timeouts[d] = dto;
  return { m, s, d };
}
test('before the half a staff with no way into range takes a knee, or milks the clock backed up', () => {
  // 25 seconds from its own 20, the other side out of timeouts: down to the half on knees
  const knee = halfAt(25, 20, 1, 3, 0);
  assert.equal(FB.liveStaffOffense(knee.m, 'a'), 'kneel');
  // 70 from its own 10 with the defense holding its timeouts: no knees, but no hurry either
  const milk = halfAt(70, 10, 1, 0, 3);
  assert.notEqual(FB.liveStaffOffense(milk.m, 'a'), 'kneel');
  assert.ok(FB.staffRunoff(milk.m, milk.s) > 30, `runoff ${FB.staffRunoff(milk.m, milk.s)}`);
  // ...and the defense spends a timeout for the drive the seconds get it after the punt
  FB.liveStaffTimeouts(milk.m, []);
  assert.equal(milk.m.timeouts[milk.d], 2);
  // from midfield with time to get in range the offense goes on at its usual pace
  const go = halfAt(80, 50, 1, 3, 3);
  assert.notEqual(FB.liveStaffOffense(go.m, 'a'), 'kneel');
  assert.ok(FB.staffRunoff(go.m, go.s) < 30);
});

test('before the half an offense with timeouts throws against the clock instead of kneeling', () => {
  // a side at its own 38 with 0:26 left knelt with its timeouts in hand: its reckoning had its
  // snaps at a usual snap's yards with the clock running after every one. Against the clock it
  // throws, and a throw not caught or a catch out of bounds stops the clock
  const { gain, stops } = FF.HURRY_THROW;
  assert.ok(gain > 5 && gain < 8, `a throw gets ${gain}`);
  assert.ok(stops > 0.4 && stops < 0.6, `a throw stops the clock ${stops}`);
  const go = halfAt(26, 38, 1, 3, 0);
  assert.notEqual(FB.liveStaffOffense(go.m, 'a'), 'kneel', 'three timeouts: it throws');
  const knee = halfAt(26, 38, 1, 0, 0);
  assert.equal(FB.liveStaffOffense(knee.m, 'a'), 'kneel', 'no timeouts: no way into range');
});

test('late in the third quarter a staff keeps its timeouts: the game has a quarter to go', () => {
  // a side down 31 with its defense on the field and two minutes left in the third called all
  // three timeouts, reading the quarter's clock as the game's; the game's clock has 17 minutes
  const third = halfAt(113, 40, 1, 3, 3),
    { m, s, d } = third;
  m.quarter = 3;
  if (s === m.home) [m.homeScore, m.awayScore] = [31, 0];
  else [m.homeScore, m.awayScore] = [0, 31];
  for (let i = 0; i < 3; i++) FB.liveStaffTimeouts(m, []);
  assert.equal(m.timeouts[d], 3, 'the defense down 31');
  assert.equal(m.timeouts[s], 3, 'the offense up 31');
});

test("a game's odds at the half go on with the second half, not a coin toss", () => {
  const usual = FV.usualDrive(),
    first = FV.winOdds(0, 0, usual, usual, true, { left: 9, theirsNext: false }),
    second = FV.winOdds(0, 0, usual, usual, true, { left: 9, theirsNext: true }),
    up = FV.winOdds(7, 0, usual, usual, true, { left: 10, theirsNext: true });
  assert.ok(up > 0.55 && up < 0.95, `up seven at the half ${up}`);
  // receiving the second half's kickoff is worth something, never nothing and never a lot
  assert.ok(first > second && first - second < 0.2, `level at the half ${first} ${second}`);
  assert.equal(FV.winOdds(7, 0, usual, usual), 1);
});

// ---- loop 77

test('a place kick goes up as steep as the swing met it: some come off low, some high', () => {
  const angles = [];
  for (const seed of seeds('launch', 16)) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('field-goal', seed, {}, [78, 78]));
    if (!until(e, (s) => s.kick && s.kick.at >= 0 && s.tick === s.kick.at + 1)) continue;
    const b = e.s.ball;
    angles.push(Math.atan2(b.vy, Math.hypot(b.vx, b.vz)));
  }
  const mean = angles.reduce((a, x) => a + x, 0) / angles.length,
    sd = Math.sqrt(angles.reduce((a, x) => a + (x - mean) ** 2, 0) / angles.length);
  // about his line's spread each way, a couple of degrees and more
  assert.ok(
    angles.length >= 12 && sd > (1.5 * Math.PI) / 180,
    `sd ${((sd * 180) / Math.PI).toFixed(2)} deg`,
  );
});

test("punt safe's front holds up the men across from it, not the gunners", () => {
  let tried = 0;
  for (const seed of seeds('puntsafe', 3)) {
    const e = new FE.FootballLive();
    e.start(
      S.sampleKick('punt', seed, { offensePlay: 'punt', defensePlay: 'punt-safe' }, [78, 78]),
    );
    if (!until(e, (s) => s.snap >= 0 && s.tick === s.snap + 80)) continue;
    const s = e.s;
    if (s.kick.at >= 0) continue;
    tried++;
    // the front is still over the ball, each on his own man; only the men set on the gunners
    // are out wide with them
    for (const p of s.players.filter((p) => p.side === 1 && /^U/.test(p.spot))) {
      assert.ok(Math.abs(p.z - s.ball.z) < 7, `${seed} ${p.spot} out at ${p.z.toFixed(1)}`);
      assert.ok(p.on < 0 || !/^G/.test(s.players[p.on].spot), `${seed} ${p.spot} on a gunner`);
    }
    const on = s.players.filter((p) => p.side === 1 && p.target >= 0 && /^U/.test(p.spot));
    assert.ok(on.length >= 3, `${seed}: ${on.length} of the front on a man`);
  }
  assert.ok(tried >= 2, `tried ${tried}`);
});

/** A carrier at speed past the line, with one man of the other side `ahead` yards in front and
 *  `wide` yards in from the sideline (null: in the middle of the field). */
function carrierAt(tag, ahead, wide = null) {
  const e = reach(seeds(tag), 'gun-doubles--inside-zone', 'over--cover-1', (s) => {
      const h = s.ball.holder >= 0 ? s.players[s.ball.holder] : null;
      return h && h.position === 'RB' && s.tick > s.snap + 30;
    }),
    s = e.s,
    p = s.players[s.ball.holder],
    d = s.players.find((o) => o.side === 1 && o.position === 'CB');
  p.x = s.los + s.attack * 1;
  p.z = wide === null ? 0 : FIELD.width / 2 - wide;
  p.vx = s.attack * 6;
  p.vz = 0;
  p.facing = RK.heading(s.attack, 0);
  p.cool = 0;
  d.x = p.x + s.attack * ahead;
  d.z = p.z;
  d.vx = -s.attack * 3;
  d.vz = 0;
  e.known = (_, o) => o;
  for (const o of s.players) if (o.side === 1 && o !== d) o.down = true;
  return { e, s, p, d };
}

test('a hurdle leaves the ground, and a carrier goes up only when he would clear the dive', () => {
  const { e, s, p } = carrierAt('hurdle', 6);
  RK.start(p, F.MOVES, 'hurdle', s.tick, { force: true });
  let top = 0;
  for (let k = 0; k < 40; k++) {
    e.step([]);
    top = Math.max(top, p.y);
  }
  assert.ok(top > 0.3, `up ${top.toFixed(2)} yd`);
  // a dive a tick from his legs: no time to get over it, so no hurdle into it
  const c = carrierAt('hurdle2', 1.5),
    held = c.e.heldOdds;
  c.e.heldOdds = () => 0.9;
  c.d.move = 'tackle-dive';
  c.d.cursor = 9;
  c.e.carrierMoves(c.p);
  c.e.heldOdds = held;
  assert.notEqual(c.p.move, 'hurdle');
});

test('a carrier steps out for the clock only where it stops till the snap and his staff wants it', () => {
  const { e, s, p } = carrierAt('stepout', 2, 2),
    u = s.u,
    behind = () => {
      u.score[u.offense] = 10;
      u.score[u.defense] = 14;
    };
  behind();
  u.clockWants = { [u.offense]: 1, [u.defense]: -1 };
  e.heldOdds = () => 0.2;
  // four minutes left, down four: out of bounds the clock starts again on the ready, so a man
  // he would likely beat he runs on from
  u.quarter = 4;
  s.clock = Math.round(240 / TICK);
  assert.equal(e.outWorth(p), 0);
  e.carrierMoves(p);
  assert.notEqual(p.move, 'step-out');
  // inside the last two minutes going out stops it till the snap: worth yards to him
  s.clock = Math.round(90 / TICK);
  assert.ok(e.outWorth(p) > 0);
  // before the half, his staff running the clock out: going out costs him
  u.quarter = 2;
  u.clockWants = { [u.offense]: -1, [u.defense]: 1 };
  assert.ok(e.outWorth(p) < 0);
});

// ---- loop 78

test('two flags on the return team: the kicking team takes the one worth more to it', () => {
  let tried = 0;
  for (const seed of seeds('kickflags', 6)) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('punt', seed, {}, [78, 78]));
    if (!until(e, (s) => s.ball.holder >= 0 && s.players[s.ball.holder].side === 1)) continue;
    const s = e.s,
      h = s.players[s.ball.holder],
      [a, b] = s.players.filter((p) => p.side === 1 && p !== h);
    // a hold, then a personal foul, both where he has it
    for (const [p, foul, yards] of [
      [a, 'holding', 10],
      [b, 'personal-foul', 15],
    ])
      s.fouls.push({
        foul,
        side: 1,
        slot: p.slot,
        yards,
        at: e.downOf(h),
        x: h.x,
        t: s.tick,
        dead: false,
      });
    until(e, () => false);
    const pen = e.result.penalty ?? e.result.event?.penalty;
    if (!pen || pen.foul === 'offsetting') continue;
    tried++;
    // (near their goal half the distance makes them the same yards: the first stands)
    const from = pen.accept.afterSpot + pen.yards;
    assert.ok(
      pen.foul === 'personal-foul' || Math.min(15, Math.floor(from / 2)) === pen.yards,
      `${seed}: took the ${pen.foul}`,
    );
  }
  assert.ok(tried >= 2, `tried ${tried}`);
});

test('the kickoff team hits the line at a sprint, behind it as the ball is kicked', () => {
  let men = 0,
    across = 0;
  for (const seed of seeds('koline', 4)) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('kickoff', seed, {}, [78, 78]));
    // five yards back as it sets
    for (const p of e.s.players.filter((p) => p.side === 0 && p.slot !== e.s.kick.by))
      assert.ok(e.downOf(p) < -4.5, `lined up ${e.downOf(p).toFixed(1)}`);
    if (!until(e, (s) => s.kick.at >= 0)) continue;
    const s = e.s;
    for (const p of s.players.filter((p) => p.side === 0 && p.slot !== s.kick.by)) {
      men++;
      assert.ok(
        Math.hypot(p.vx, p.vz) > 4,
        `${seed} ${p.spot}: ${Math.hypot(p.vx, p.vz).toFixed(1)} yd/s`,
      );
      if (e.downOf(p) + p.radius > 0) across++;
    }
  }
  assert.ok(men >= 30 && across <= 2, `${across} of ${men} across early`);
});

test('a back can look for a bounce lane outside the line’s edge', () => {
  // a back at the line reads every opening its bodies leave, round the end men too
  const b = reach(seeds('bounce'), 'gun-doubles--inside-zone', 'over--cover-1', (s) => {
      const h = s.ball.holder >= 0 ? s.players[s.ball.holder] : null;
      return h && h.position === 'RB';
    }),
    r = b.s.players[b.s.ball.holder],
    px = b.downOf(r),
    // (the bodies at the line: from the line's set to the down men's, a short step either side)
    { LINE } = require(path.resolve(dir, 'plays/formations.js')),
    { DOWN_DEPTH } = require(path.resolve(dir, 'plays/defense.js')),
    zs = b.s.players
      .filter(
        (o) =>
          o !== r &&
          b.relX(o.x) > LINE - FC.CRAMPED_BASE &&
          b.relX(o.x) < DOWN_DEPTH + FC.CRAMPED_BASE &&
          b.relX(o.x) > px,
      )
      .map((o) => b.relZ(o.z) + Math.sign(b.relZ(o.z)) * o.radius),
    lanes = [];
  const read = b.localLane.bind(b);
  b.localLane = (p, z, front) => {
    lanes.push(z);
    return read(p, z, front);
  };
  pickLane(b, r);
  const edge = Math.max(...zs.map(Math.abs));
  assert.ok(
    lanes.some((z) => Math.abs(z) > edge),
    `lanes ${lanes} edge ${edge.toFixed(1)}`,
  );
});

// ---- loop 79

test('the snap kept for the slow motion builds back every frame as the engine handed it out', () => {
  const { FootballReel } = require(path.resolve(dir, 'live/football-reel.js'));
  const e = snap('reel', 'gun-doubles--four-verts'),
    reel = new FootballReel(),
    frames = [e.now];
  reel.reset(e.now);
  until(e, (s) => {
    frames.push(e.now);
    reel.push(e.now);
    return false;
  });
  assert.equal(reel.length, frames.length);
  for (let k = 0; k < frames.length; k++) assert.deepEqual(reel.at(k), frames[k], `frame ${k}`);
  // a rewind keeps the frames before its tick and plays on from there
  const cut = frames[Math.floor(frames.length / 2)].tick;
  reel.keepBefore(cut);
  assert.equal(reel.length, frames.filter((f) => f.tick < cut).length);
  reel.push(frames[reel.length]);
  assert.deepEqual(reel.at(reel.length - 1), frames[reel.length - 1]);
});

test('a defender who can get to no ball in the air keeps on to where it comes down', () => {
  let tried = 0;
  for (const seed of seeds('landing', 6)) {
    // (a snap that ends before a throw, a sack or a scramble, is no use here)
    let e;
    try {
      e = reach([seed], 'gun-doubles--four-verts', 'over--cover-1', (s) => {
        return s.ball.state === 'pass' && s.read === 'air' && s.tick > s.thrown + 6;
      });
    } catch {
      continue;
    }
    const s = e.s,
      p = s.players.find((o) => o.side === 1 && o.position === 'S' && !o.down);
    if (!p) continue;
    const [cx, , cz] = e.judgedAt(p, e.comesDown(p));
    if (Math.abs(cz) > FIELD.width / 2 - 2 || Math.hypot(cx - p.x, cz - p.z) < 5) continue;
    tried++;
    e.meantFor = () => null;
    e.reaches = () => false;
    p.ballAt = s.tick;
    p.vx = 0;
    p.vz = 0;
    for (let k = 0; k < 8; k++) e.defense(p, false);
    assert.ok(speed(p) > 1, `${seed}: ${speed(p).toFixed(2)} yd/s`);
    assert.ok(
      angle(Math.atan2(p.vz, p.vx), Math.atan2(cz - p.z, cx - p.x)) < 0.4,
      `${seed}: off the landing`,
    );
  }
  assert.ok(tried >= 2, `tried ${tried}`);
});

test('a carrier spins off a man in front only once that man has committed to the tackle', () => {
  // (still steps off his arms: square and balanced, not into his tackle yet)
  const { e, p, d } = carrierAt('spin', 4);
  RK.start(p, F.MOVES, 'run', e.s.tick, { force: true });
  e.heldOdds = () => 0.9;
  d.vx = -e.s.attack * 0.5;
  d.move = 'run';
  p.cutAt = [{ on: d.slot, t: 0 }];
  e.carrierMoves(p);
  assert.notEqual(p.move, 'spin', 'spun into a man square and balanced');
  const c = carrierAt('spin2', 1.6);
  RK.start(c.p, F.MOVES, 'run', c.s.tick, { force: true });
  c.e.heldOdds = () => 0.9;
  c.d.vx = -c.s.attack * 0.5;
  c.d.mass *= 3;
  RK.start(c.d, F.MOVES, 'tackle-wrap', c.s.tick, { force: true });
  // his timing on the man as sharp as it gets: the test is who he spins on, not when
  c.p.cutAt = [{ on: c.d.slot, t: 0 }];
  c.e.carrierMoves(c.p);
  assert.equal(c.p.move, 'spin');
});

test('after the whistle a man far from the ball heads to his huddle, not onto the ball', () => {
  const e = reach(seeds('huddle'), 'gun-doubles--inside-zone', 'over--cover-1', (s) => {
      return s.phase === 'whistle' && s.tick > s.whistle + 2;
    }),
    s = e.s,
    b = s.ball,
    going = s.poss === 0 ? s.attack : -s.attack,
    p = s.players.find((o) => o.side !== s.poss && !o.down && o.position === 'S');
  RK.start(p, F.MOVES, 'idle', s.tick, { force: true });
  p.x = b.x + going * 8;
  p.z = b.z + (b.z > 0 ? -25 : 25);
  p.vx = 0;
  p.vz = 0;
  for (let k = 0; k < 400; k++) {
    e.settle();
    p.x += p.vx * TICK;
    p.z += p.vz * TICK;
  }
  // he stops coming once he is in among them, on his own side of the ball
  assert.ok((p.x - b.x) * going > 6, `${((p.x - b.x) * going).toFixed(1)} yd beyond the ball`);
});

// ---- loop 80

test('a defensive touchdown in overtime ends the game: no try, no series for the scorer', () => {
  const m = match('ot-pick-six');
  Object.assign(m, {
    quarter: 5,
    otRound: 1,
    otPossessions: 0,
    otFirst: m.possession,
    clock: 0,
    clockRunning: false,
    down: 2,
    distance: 7,
    spot: 78,
    homeScore: 24,
    awayScore: 24,
  });
  const offense = m.possession,
    defense = offense === m.home ? m.away : m.home,
    ev = {
      credits: [],
      quarter: 5,
      clock: 0,
      offense,
      defense,
      spot: 78,
      down: 2,
      distance: 7,
      type: 'interception',
      gain: 0,
      text: 'Picked off and returned for a touchdown.',
      homeScore: defense === m.home ? 30 : 24,
      awayScore: defense === m.away ? 30 : 24,
    };
  FB.applyLive(m, 'scrimmage', ev, { seconds: 8, clock: 'snap', used: 20 });
  assert.equal(m.phase, 'final');
  assert.equal(defense === m.home ? m.homeScore : m.awayScore, 30);
});

test("the game's last play from too far out for a Hail Mary, behind: the hook and lateral", () => {
  const m = match('hook-lateral');
  Object.assign(m, {
    quarter: 4,
    clock: 4,
    clockRunning: false,
    down: 1,
    distance: 10,
    spot: 25,
  });
  const s = m.possession;
  m.homeScore = s === m.home ? 20 : 24;
  m.awayScore = s === m.home ? 24 : 20;
  assert.match(FB.liveStaffOffense(m, 'x'), /hook-lateral/);
});

test('on the last play behind, a carrier about to go down pitches back to a man with room', () => {
  const pitchOn = (clock) => {
    const { e, s, p, d } = carrierAt(`lastpitch-${clock}`, 1.1),
      mate = s.players.find((o) => o.side === 0 && o.position === 'WR');
    RK.start(p, F.MOVES, 'run', s.tick, { force: true });
    mate.x = p.x - s.attack * 3;
    mate.z = p.z + 1.5;
    mate.down = false;
    s.u.quarter = 4;
    s.clock = clock;
    s.u.score = { [s.u.offense]: 20, [s.u.defense]: 24 };
    e.heldOdds = () => 0.9;
    e.meetingOdds = () => 0.9;
    e.clearTo = () => true;
    d.facing = RK.heading(p.x - d.x, p.z - d.z);
    const w = (p.react / BD.freshness(p)) * TICK,
      n = Math.round(w / TICK),
      cut = e.cutOff(d, e.known(d, p), p.x, p.z, p.vx, p.vz, 0),
      [mx, mz] = e.onWay(e.known(d, p), p.x, p.z, p.vx, p.vz, n * TICK),
      man = { x: mx, z: mz, vx: p.vx, vz: p.vz, facing: p.facing };
    why = `tackle in ${e.tackleIn(d, p, w)} n ${n} p ${p.x.toFixed(1)},${p.z.toFixed(1)} d ${d.x.toFixed(1)},${d.z.toFixed(1)} v ${d.vx.toFixed(1)} cut ${cut.map((v) => v.toFixed(1))} arms ${e.armsAt(d, man, 'tackle-wrap', 0, e.chaseBody, e.known(d, p)).map((v) => v.toFixed(2))} now ${e.armsAt(d, p, 'tackle-wrap', 0, d, e.known(d, p)).map((v) => v.toFixed(2))}, pitch to ${e.lastPitch(p)?.spot}`;
    e.carrierMoves(p);
    // (to whichever man trailing him has the most room: the one put there or another)
    return p.move === 'pitch' && s.pitchTo >= 0 && s.players[s.pitchTo].side === 0;
  };
  let why = '';
  assert.ok(pitchOn(0), `the clock out: he keeps it alive (${why})`);
  assert.ok(!pitchOn(600), 'with time left he goes down with it');
});

test('on the last play behind, the men behind the ball carrier trail him for a pitch', () => {
  const trails = (clock) => {
    const { e, s, p } = carrierAt(`trail-${clock}`, 6),
      mate = s.players.find((o) => o.side === 0 && o.position === 'WR');
    mate.x = p.x - s.attack * 8;
    mate.z = p.z + 4;
    mate.vx = 0;
    mate.vz = 0;
    mate.down = false;
    RK.start(mate, F.MOVES, 'run', s.tick, { force: true });
    s.u.quarter = 4;
    s.clock = clock;
    s.u.score = { [s.u.offense]: 20, [s.u.defense]: 24 };
    const on = e.trailsCarrier(mate);
    // toward a few yards behind him and outside him, on the mate's side of him
    const to = Math.atan2(p.z + 3 - mate.z, p.x - s.attack * 3 - mate.x);
    return on && angle(Math.atan2(mate.vz, mate.vx), to) < 0.6;
  };
  assert.ok(trails(0), 'the clock out: he gets in a pitch relationship');
  assert.ok(!trails(600), 'with time left he plays his own job');
});

test('a hook and lateral pitched back after the catch says so', () => {
  let seen = 0;
  const outs = [];
  for (const seed of seeds('hooklat', 12)) {
    // (the hook thrown: against the prevent the passer reads every man and most often takes the
    // go, `on the hook and lateral the hook is pitched on the catch`)
    const e = hookLast(seed),
      start = e.startThrow.bind(e),
      hook = e.s.players.find((o) => o.side === e.s.poss && o.does?.route?.pitch);
    e.startThrow = (p, to) => start(p, to >= 0 && hook ? hook.slot : to);
    // pitched back: after the catch, a teammate of the catcher's has it in his hands (a pitch
    // that goes loose and back to the man who threw it is no lateral)
    let pitched = false;
    until(e, (s) => {
      const h = s.ball.state === 'held' ? s.players[s.ball.holder] : null;
      if (s.catcher >= 0 && h && h.slot !== s.catcher && h.side === s.players[s.catcher].side)
        pitched = true;
      return false;
    });
    const r = e.s.intended >= 0 ? e.s.players[e.s.intended] : null;
    outs.push(`${r?.does?.route?.pitch ? 'hook' : (r?.spot ?? '-')} ${e.result.event.type}`);
    if (!pitched || e.result.event.type !== 'completion') continue;
    seen++;
    assert.match(e.result.event.text, /, lateral to /);
  }
  assert.ok(seen >= 1, `pitched ${seen}: ${outs.join(', ')}`);
});

test('on the last play behind, the backs run their routes while the passer looks to throw: the trailer is there for the pitch', () => {
  // (a man only trails the man with the ball once he runs with it: the passer in the pocket
  // still looking to throw has his men on their routes, the back on the hook and lateral out to
  // come by the hook a few yards behind it as it is caught)
  let checked = 0,
    near = 0;
  for (const seed of seeds('hooklat', 12)) {
    const e = hookLast(seed),
      s = e.s,
      start = e.startThrow.bind(e),
      hook = s.players.find((o) => o.side === s.poss && o.does?.route?.pitch),
      trail = s.players.find((o) => o.side === s.poss && o.does?.route?.name === 'Trail');
    if (!hook || !trail) continue;
    e.startThrow = (p, to) => start(p, to >= 0 ? hook.slot : to);
    // (thrown as the hook sits down in his route, not an early one before the trailer is out)
    until(e, (s) => s.snap >= 0 && s.thrown >= s.snap);
    if (e.result || s.tick - s.snap < 120) continue;
    until(e, (s) => s.ball.holder === hook.slot);
    if (e.result) continue;
    checked++;
    if (Math.hypot(trail.x - hook.x, trail.z - hook.z) < 7) near++; // @code: PITCH_FAR
  }
  assert.ok(checked >= 4, `${checked} hooks caught`);
  assert.ok(near >= checked - 1, `the trailer by the hook on ${near} of ${checked} catches`);
});

// ---- loop 81

/** A run snapped and stepped `ticks` past the snap (the next seed where one is a false start). */
function runAt(seed, play, defense, ticks = 0) {
  for (const sd of [seed, ...seeds(seed)]) {
    const e = snap(sd, play, defense);
    if (until(e, (s) => s.snap >= 0 && s.tick >= s.snap + ticks)) return e;
  }
  assert.fail(`no snap of ${play}`);
}
const man = (s, side, spot) => s.players.find((p) => p.side === side && p.spot === spot);

test("a double team's other half doubles, and the wrap has his backer before the double looks", () => {
  const e = runAt('rn267', 'gun-y-off--power', 'wide-9--cover-4', 1),
    s = e.s,
    rg = man(s, 0, 'RG'),
    rt = man(s, 0, 'RT'),
    lg = man(s, 0, 'LG');
  assert.equal(e.ruleOf(rg).rule, 'double');
  assert.equal(e.ruleOf(rt).rule, 'double', 'the tackle the guard doubles with is in it');
  assert.equal(rt.target, rg.target, 'both on the one down man');
  assert.ok(rg.eyes >= 0 && rg.eyes === rt.eyes, 'both eyes on one backer');
  assert.ok(lg.target >= 0 && lg.target !== rg.eyes, 'the puller and the double on different men');
  assert.equal(s.players[lg.target].spot, 'SAM', 'the wrap takes the play-side backer');
});

test('a puller gathers and turns up in the hole instead of running past it', () => {
  const e = runAt('rn267', 'gun-y-off--power', 'wide-9--cover-4', 24),
    s = e.s,
    lg = man(s, 0, 'LG'),
    // four yards short of the hole flat down the line at full speed
    [x, z] = e.field(s, -1.5, s.hole - s.dir * 4),
    [ux, uz] = e.field(s, -1.5, s.hole);
  lg.x = x;
  lg.z = z;
  const l = Math.hypot(ux - x, uz - z);
  lg.vx = ((ux - x) / l) * 6.5;
  lg.vz = ((uz - z) / l) * 6.5;
  lg.facing = Math.atan2(lg.vz, lg.vx);
  let widest = -Infinity;
  for (let k = 0; k < 70 && !e.result; k++) {
    e.step([]);
    if (e.downOf(lg) < 0) widest = Math.max(widest, (e.acrossOf(lg) - s.hole) * s.dir);
  }
  assert.ok(widest < 0.5, `carried ${widest.toFixed(2)} yd past the hole`);
});

test('a kick-out counts past the man a down block has, and nobody climbs to a deep man', () => {
  const e = runAt('rn8', 'pistol-trips--counter', 'dime-odd--creeper-safety', 1),
    s = e.s,
    lg = man(s, 0, 'LG'),
    rt = man(s, 0, 'RT');
  assert.ok(rt.target >= 0, 'the tackle has his down man');
  assert.notEqual(lg.target, rt.target, 'the kick-out is not on the down block');
  const f = runAt('rn296', 'wishbone--power', 'stack--cover-2-roll', 42);
  for (const p of f.s.players) {
    if (p.side !== 0 || p.position !== 'OL' || p.target < 0) continue;
    const t = f.s.players[p.target];
    assert.ok(
      !(t.position === 'CB' || t.position === 'S') || f.originDown(t) < 6,
      `${p.spot} climbed to ${t.spot}`,
    );
  }
});

test('a down block goes inside: the man over the tackle is the tight end down block', () => {
  const e = runAt('rn296', 'wishbone--power', 'stack--cover-2-roll', 1),
    s = e.s,
    rt = man(s, 0, 'RT'),
    y = man(s, 0, 'Y'),
    end = man(s, 1, 'E');
  assert.notEqual(rt.target, end.slot, 'the tackle does not block out on the man over him');
  assert.equal(y.target, end.slot, 'the tight end blocks down on him');
});

test('a short punt is the return men to field: the rest get away from it', () => {
  const { e, s, k } = puntInAir('peter');
  // the pick made again with a wall man standing where it comes down
  k.fielded = false;
  const up = s.players.find((p) => p.side === 1 && p.does?.do === 'wall'),
    [cx, cz] = e.landing(up);
  up.x = cx;
  up.z = cz;
  up.vx = 0;
  up.vz = 0;
  e.step([]);
  assert.equal(s.players[k.returner].does?.do, 'return', 'the fielder is a return man');
  const [lx, lz] = e.landing(up),
    from = Math.hypot(up.x - lx, up.z - lz);
  for (let i = 0; i < 90 && s.ball.state === 'kick'; i++) e.step([]);
  assert.ok(Math.hypot(up.x - lx, up.z - lz) > from + 1, 'the wall man got away from it');
});

test("the count: the hard count when five free yards are worth it, else the counts in turn by the play's number, nothing learned from snaps gone by", () => {
  const e = snap('hard', 'gun-doubles--four-verts'),
    s = e.s,
    at = (c) => Math.round(c / TICK),
    calls = (worth) => {
      e.walkOffs = () => worth;
      const out = new Set();
      for (let k = 0; k < 200; k++) out.add(e.countCall());
      return out;
    };
  s.playClock = 25 / TICK;
  const plain = [0.7, 1.4, 2.1].map(at)[s.u.n % 3];
  assert.deepEqual([...calls([0, 1])], [plain], "worth nothing: the play's number picks it");
  assert.ok(!('heard' in s) && !('jumped' in s), 'nothing kept of counts gone by');
  const big = calls([4, 1]);
  assert.ok(big.size === 1 && big.has(at(2.8)), 'worth four times the usual: the hard count');
});

test('a carrier runs through a lighter man from the side and stiff-arms a heavier one in his tackle', () => {
  const side = (tag, heavy, tackle) => {
    // (closing on him from beside, under control, in the reach of his move)
    const { e, s, p, d } = carrierAt(tag, 0);
    RK.start(p, F.MOVES, 'run', s.tick, { force: true });
    e.heldOdds = () => 0.9;
    d.z = p.z + 1.22;
    d.vx = 0;
    d.vz = -4;
    d.facing = RK.heading(d.vx, d.vz);
    d.move = 'run';
    d.kg *= heavy ? 3 : 0.4;
    if (tackle) assert.ok(e.startTackle(d, p, 'tackle-wrap', 0));
    // (his timing on this man drawn wide enough that the move is on now)
    p.cutAt = [{ on: d.slot, t: 1 }];
    e.carrierMoves(p);
    return p.move;
  };
  assert.equal(side('side-truck', false, false), 'truck');
  // (the arm is out to meet him wherever he is in his tackle: the spin is for a man in front)
  assert.equal(side('side-spin', true, true), 'stiff-arm');
});

test('near the goal line the defense and the routes keep inside the end line', () => {
  const e = new FE.FootballLive();
  e.start(
    S.sampleSnap(
      'seed1',
      {
        offensePlay: 'gun-doubles--four-verts',
        defensePlay: 'nickel-over--cover-3-sky',
        spot: 98,
        distance: 2,
      },
      [78, 78],
    ),
  );
  const s = e.s,
    end = (p) => e.downOf(p) - (FIELD.half + FIELD.endzone - s.los * s.attack);
  let worst = -Infinity,
    who = '';
  until(e, (st) => {
    if (st.phase === 'live')
      for (const p of st.players)
        if ((p.side === 1 || p.legs.length) && end(p) > worst) {
          worst = end(p);
          who = `${p.side ? 'defense' : 'offense'} ${p.spot} ${p.does?.do ?? ''} ${p.move} at ${Math.hypot(p.vx, p.vz).toFixed(1)} yd/s, tick ${st.tick - st.snap}, read ${st.read}`;
        }
    return st.phase !== 'live' && st.snap >= 0;
  });
  // (a man running at the line carries a step or so past it as he pulls up)
  assert.ok(worst < 1.5, `${worst.toFixed(2)} yd past the end line: ${who}`);
});

// ---- loop 82

test('a ball both men secure in the same instant is the offense’s catch', () => {
  const e = reach(
      seeds('tog'),
      'gun-doubles--four-verts',
      'over--cover-1',
      // (a ball thrown to a man: one thrown away has nobody to secure it)
      (s) => s.ball.state === 'pass' && s.intended >= 0,
    ),
    s = e.s,
    r = s.players[s.intended],
    d = s.players
      .filter((p) => p.side === 1 && !p.down)
      .reduce((a, p) =>
        Math.hypot(p.x - r.x, p.z - r.z) < Math.hypot(a.x - r.x, a.z - r.z) ? p : a,
      ),
    tryReal = FC.handsTry,
    pullReal = FC.armPull;
  d.move = r.move;
  s.grabs = [r.slot, d.slot];
  e.ballMeets = () => 0;
  FC.handsTry = (h, l) => ({ ...tryReal(h, l), touch: true, clean: true, e: [0, 0] });
  // a defender's pull stronger than any grip: it is still the receiver's ball
  FC.armPull = () => 1e9;
  try {
    e.fight();
  } finally {
    FC.handsTry = tryReal;
    FC.armPull = pullReal;
  }
  assert.equal(s.ball.holder, r.slot);
});

test('the hard count is no roll: the same down calls the same count whatever the luck', () => {
  const counts = new Set();
  for (const seed of seeds('hcroll', 10)) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-1'),
      doubt = FC.worthSpread(e.sk(e.qb(), 'reading'));
    // worth more than a first and ten, by less than his reckoning could be off
    e.walkOffs = () => [1 + doubt * 0.9, 1];
    counts.add(e.countCall() === Math.round(2.8 / TICK) ? 'hard' : 'plain');
  }
  assert.deepEqual([...counts], ['plain']);
});

test('a rusher only fights an arm free onto the passer once his hands are set, on his move clock', () => {
  const e = reach(seeds('armfree'), 'gun-doubles--four-verts', 'over--cover-1', (s) =>
      s.blocks.some((b) => b.members.some((m) => m.side === 1) && s.tick - b.since < 5),
    ),
    s = e.s,
    blk = s.blocks.find((b) => b.members.some((m) => m.side === 1) && s.tick - b.since < 5),
    d = s.players[blk.members.find((m) => m.side === 1).slot],
    blockers = blk.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]),
    qb = e.qb();
  // the passer walked right into him, behind the man on him
  const b0 = blockers[0],
    bl = Math.hypot(b0.x - d.x, b0.z - d.z) || 1;
  qb.x = d.x + ((b0.x - d.x) / bl) * 0.3;
  qb.z = d.z + ((b0.z - d.z) / bl) * 0.3;
  d.cool = d.shedAt = 0;
  e.armWin = () => 1;
  try {
    e.rushTry(blk, d, blockers);
  } finally {
    delete e.armWin;
  }
  assert.ok(e.blockOf(d), 'still held: his hands are not set yet');
});

test("the passer's feel for a block is the block as he sees it, with no roll on its odds", () => {
  const e = reach(
      seeds('feelblk'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) =>
        s.snap >= 0 && s.tick > s.snap + 40 && s.ball.holder === s.qbSlot && s.blocks.length > 2,
    ),
    s = e.s;
  // no misread of the odds drawn for the snap: his feel is the men as he sees and knows them
  assert.equal(s.feel, undefined);
  e.clockTick = -1;
  const blocks = e.rushClock(e.qb()).filter((r) => r.block);
  assert.ok(blocks.length > 0, 'rushers in blocks');
});

test("a chaser's angle on a carrier is off by his misjudgment of the way the man is going", () => {
  const e = reach(seeds('wayb'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    c = s.players.find((p) => p.side === 0 && p.position === 'WR'),
    p = s.players.find((o) => o.side === 1 && o.position === 'S');
  assert.ok(
    s.players.some((o) => o.wayBias !== 0),
    'each man has his misjudgment this snap',
  );
  c.vx = 7 * s.attack;
  c.vz = 2;
  p.wayBias = 0;
  const [ax, az] = e.goalSide(p, c, s.attack * e.goal());
  p.wayBias = 0.4;
  const [bx, bz] = e.goalSide(p, c, s.attack * e.goal());
  assert.ok(Math.hypot(ax - bx, az - bz) > 0.5, `angle ${ax},${az} vs ${bx},${bz}`);
});

/** The game's last play behind, a hook and lateral snapped. */
function hookLast(seed) {
  // (from the pistol: out of the gun the outside go against the prevent's deep corner is the
  // better shot at the end zone, a touchdown about one snap in twelve against none off the hook,
  // and the passer takes it)
  const id = 'pistol-trips--hook-lateral',
    // (the defense in its prevent, as a staff plays the last snap: deep, so the hook is there)
    setup = S.sampleSnap(seed, { offensePlay: id, defensePlay: 'prevent--prevent' }, [78, 78]);
  setup.quarter = 4;
  // (half a second: less than the quickest ball he could have on the ground, his eyes and windup
  // and a bullet to his nearest man, so the snap is the game's last)
  setup.clock = 0.5;
  setup.score = { [setup.offense]: 20, [setup.defense]: 24 };
  const e = new FE.FootballLive();
  e.start(setup);
  return e;
}

test('on the hook and lateral the hook is pitched on the catch', () => {
  let e, r;
  for (const seed of ['hookprobe', ...seeds('hook-caught', 6)]) {
    e = hookLast(seed);
    const start = e.startThrow.bind(e);
    r = e.s.players.find((o) => o.side === e.s.poss && o.does?.route?.pitch);
    assert.ok(r, 'a hook built to be pitched');
    e.startThrow = (p, to) => start(p, to >= 0 ? r.slot : to);
    if (until(e, (s) => s.ball.holder === r.slot && s.catcher === r.slot)) break;
  }
  const s = e.s;
  assert.equal(s.ball.holder, r.slot, 'the hook secured a forward pass');
  // a trailer with room: he pitches it now, not when he is about to go down
  const t = s.players.find(
    (o) => o.side === 0 && o !== r && !o.down && s.eligible.includes(o.slot),
  );
  t.x = r.x - e.goal() * s.attack * 3;
  t.z = r.z + 3;
  // (the hook sat down in his route on the catch, the trailer set behind him: the pitch, at
  // the hook's own arm, goes back to him)
  r.vx = r.vz = t.vx = t.vz = 0;
  e.lastPitch = () => t;
  r.cool = 0;
  r.move = 'run';
  e.carrierMoves(r);
  assert.equal(
    s.pitchTo,
    t.slot,
    `game on him ${e.gameOnHim(r)}, back ${e.pitchBack(r, t)}, move ${r.move}, cool ${r.cool} at ${s.tick}, does ${JSON.stringify(r.does)}, made on ${!!e.madeOn(r.slot)}, trailer ${t.slot} down ${t.down}`,
  );
});

test('the passer keeps what he made of each read for when he is through them', () => {
  // (a snap where he gets through them all, not one thrown on his first read: the ball held,
  // `startThrow` a no-op, so his looks run on through every read)
  let e = null;
  for (const seed of ['mid1', ...seeds('reads', 10)]) {
    const t = snap(seed, 'gun-trips--stick', 'over--cover-2');
    t.startThrow = () => {};
    if (until(t, (s) => s.snap >= 0 && s.look >= s.reads.length)) {
      e = t;
      break;
    }
  }
  assert.ok(e, 'a snap where he gets through his reads');
  const s = e.s;
  const kept = s.reads.filter((i) => s.eyedAt[i] >= 0);
  assert.ok(kept.length > 0, 'his reads are in his memory');
});

test('a checkdown look never leaves a worth no throw has in his memory', () => {
  for (const seed of ['mid1', ...seeds('chk', 6)]) {
    const e = snap(seed, 'gun-trips--stick', 'over--cover-3-sky');
    until(e, (s) => {
      assert.ok(s.eyed.every(Number.isFinite), `${seed} tick ${s.tick}`);
      return s.thrown >= 0;
    });
  }
});

test('line play reads its blockers into lists kept on the engine', () => {
  const e = reach(
      seeds('lineb'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.blocks.length > 0,
    ),
    blk = e.s.blocks[0],
    a = e.blockersOf(blk, e.lineBlockers),
    b = e.blockersOf(blk, e.lineBlockers);
  assert.equal(a, b);
  assert.equal(a, e.lineBlockers);
});

// ---- loop 83

test('4th and 1 at its own 20 punts for every staff, unless the clock leaves no other way', () => {
  for (const aggression of [40, 66, 90]) {
    const m = match(`own20-${aggression}`),
      s = m.possession;
    m.teams[s].plan.aggression = aggression;
    Object.assign(m, {
      quarter: 1,
      clock: 600,
      clockRunning: false,
      down: 4,
      distance: 1,
      spot: 20,
    });
    assert.ok(
      FB.PUNTS.includes(FB.liveStaffOffense(m, 'own20-call')),
      `aggression ${aggression}: no going for it there`,
    );
  }
  // behind by a score with a minute left and no timeouts: a punt gives the game away
  const m = match('own20-late'),
    s = m.possession;
  Object.assign(m, { quarter: 4, clock: 60, clockRunning: true, down: 4, distance: 1, spot: 20 });
  m.timeouts[s] = 0;
  if (s === m.home) [m.homeScore, m.awayScore] = [17, 24];
  else [m.homeScore, m.awayScore] = [24, 17];
  assert.ok(!FB.PUNTS.includes(FB.liveStaffOffense(m, 'own20-late-call')), 'it goes for it');
});

/** A zone read handed off on its read: the back has it and the read end is the key. */
function zoneGive(tag) {
  for (const seed of seeds(tag, 10)) {
    const e = snap(seed, 'gun-doubles--zone-read', 'over--cover-3-sky');
    if (until(e, (s) => s.readKey >= 0 && s.ball.holder === s.meshBack && s.meshBack >= 0))
      return e;
  }
  assert.fail('no zone read was handed off on its read');
}

test('on a zone read give the back takes no lane where the read end will be when he gets there', () => {
  const e = zoneGive('zr-lane'),
    s = e.s,
    p = s.players[s.meshBack],
    key = s.players[s.readKey],
    k = e.eyesOn(p, key),
    kz = e.relZ(k.z),
    side = Math.sign(kz - s.aim.z) || 1,
    lane = pickLane(e, p),
    [lx, lz] = e.field(s, 1.5, lane);
  let at =
    kz +
    k.vz * s.across * require(path.resolve(dir, 'live/body.js')).timeTo(p, lx, lz, s.field, false);
  if ((at - e.relZ(p.z)) * side < 0) at = e.relZ(p.z);
  assert.ok((lane - at) * side <= -(p.radius + key.radius), `lane ${lane} by the key at ${at}`);
});

test('a kick that goes out in the air is spotted where it crossed the sideline', () => {
  const { e, s, k } = puntInAir('out-air'),
    b = s.ball,
    side = Math.sign(b.z) || 1,
    edge = FIELD.width / 2;
  b.flight = {
    from: [b.x, 15, side * (edge - 0.5)],
    v: [6 * s.attack, 0, side * 30],
    start: s.tick,
    arrive: s.tick + 600,
    gravity: 0,
  };
  b.x = b.flight.from[0];
  b.z = b.flight.from[2];
  for (let i = 0; i < 4; i++) {
    s.tick++;
    e.moveBall();
  }
  assert.ok(
    Math.abs(k.outAt - (b.flight.from[0] + 6 * s.attack * (0.5 / 30))) < 0.05,
    `${k.outAt}`,
  );
  // it comes down out there, well past where it crossed: the spot is the crossing
  const crossed = k.outAt;
  b.flight = null;
  Object.assign(b, { state: 'loose', y: 0, z: side * (edge + 3), x: crossed + 12 * s.attack });
  k.gainedAt = null;
  e.kickLoose();
  assert.ok(Math.abs(s.endX - crossed) < 1e-9, `${s.endX} against ${crossed}`);
});

test('a tackler who whiffs is out of it while the whiff plays out, and no longer', () => {
  const e = reach(seeds('whiff'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    p = s.players.find((x) => x.side === 1);
  p.since = s.tick;
  p.move = 'missed-tackle';
  p.rate = 1;
  assert.equal(e.moveEnds(p), s.tick + 30);
  p.rate = 1.5;
  assert.equal(e.moveEnds(p), s.tick + 20);
  p.move = 'run';
  assert.equal(e.moveEnds(p), s.tick);
  // and every whiff sets it so: no fixed count left in the engine
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/football-engine.ts'),
    'utf8',
  );
  assert.ok(!/cool = s\.tick \+ (55|45);/.test(src), 'a fixed whiff lockout is back');
  assert.ok(!/s\.tick - s\.snap > (100|70|18|10)\b/.test(src), 'a fixed backfield clock is back');
});

test('the passer on a fake ends it once the back is by him and going away', () => {
  const e = snap('fake-past', 'gun-doubles--four-verts');
  assert.ok(until(e, live));
  const s = e.s,
    qb = e.qb(),
    back = { ...s.players.find((p) => p.side === 0 && p.position === 'RB'), down: false },
    dx = back.x - qb.x,
    dz = back.z - qb.z;
  Object.assign(back, { vx: 0, vz: 0 });
  assert.equal(e.fakePast(qb, back), false, 'standing: still to come');
  Object.assign(back, { vx: -dx, vz: -dz });
  assert.equal(e.fakePast(qb, back), false, 'coming at him');
  Object.assign(back, { vx: dx, vz: dz });
  assert.equal(e.fakePast(qb, back), true, 'by him and going away');
});

// ---- loop 84

test('on every zone run against every front, no lineman stands idle while a backer he could climb to is free', () => {
  const P = require(path.resolve(dir, 'plays/index.js')),
    concepts = ['inside-zone', 'outside-zone', 'mid-zone', 'split-zone', 'zone-read', 'bluff-zone'],
    seen = new Set(),
    plays = P.OFFENSE_PLAYS.filter(
      (p) =>
        concepts.includes(p.concept) &&
        !seen.has(p.concept + p.formation.set) &&
        seen.add(p.concept + p.formation.set),
    ),
    fronts = new Map();
  for (const c of P.DEFENSE_CALLS)
    if (c.structure !== 'prevent' && !fronts.has(c.front)) fronts.set(c.front, c);
  let checked = 0;
  for (const p of plays)
    for (const c of fronts.values()) {
      const e = snap(`zone-${p.id}-${c.id}`, p.id, c.id);
      if (!until(e, (s) => s.snap >= 0 && s.tick > s.snap)) continue;
      const s = e.s;
      for (const o of s.players) {
        if (o.side !== 0 || o.position !== 'OL' || o.does?.do !== 'block' || o.target >= 0)
          continue;
        const r = e.ruleOf(o);
        if (!r || r.rule === 'combo' || r.rule === 'double' || r.rule.startsWith('pull')) continue;
        const x = e.climbTo(r.climb, o, (d) =>
          s.players.some((b) => b !== o && b.target === d.slot),
        );
        assert.ok(!x, `${p.id} against ${c.id}: ${o.id} idle with ${x && x.id} free`);
      }
      checked++;
    }
  assert.ok(checked > 100, `${checked} snaps checked`);
});

test("the read end decides squeeze or sit from the back's way to the line at the hole, and keeps reading", () => {
  const e = snap('edge-read', 'gun-doubles--zone-read', 'over--cover-3-sky');
  assert.ok(until(e, (s) => s.edgeBy >= 0));
  const s = e.s,
    end = s.players[s.edgeBy],
    rb = s.players[s.meshBack],
    coming = e.blockerComing.bind(e);
  // (the back where the end sees him: here, where the test puts him; nobody coming at him)
  e.eyesOn = (_, o) => o;
  e.see = (_, o) => o;
  e.blockerComing = () => null;
  // (and nobody in his way: every other man out of it)
  const others = s.players.filter((o) => o !== end && o !== rb),
    far = (o) => {
      o.z += 200;
      o.x += 200;
    };
  for (const o of others) far(o);
  // the back far off across the field, standing: the end can get to his way first
  Object.assign(rb, { vx: 0, vz: 0 });
  rb.x = end.x - 6 * s.attack;
  rb.z = end.z;
  s.edge = 'qb';
  e.edgeRead(end);
  assert.equal(s.edge, 'dive', 'the end beats a standing back to his way');
  // the back right at the line in the hole, going up through it: the back is there first
  [rb.x, rb.z] = e.field(s, -0.2, s.hole);
  Object.assign(rb, { vx: 7 * s.attack, vz: 0 });
  e.edgeRead(end);
  assert.equal(s.edge, 'qb', 'he reads it again, and sits');
  // the race is to where the back's track crosses the line, the hole, not straight up from
  // where the back is: the end in a tackle's reach of it, on his way there as the play steers
  // him (`wayAround`), against the back there
  Object.assign(rb, { vx: 0, vz: 0 });
  [rb.x, rb.z] = e.field(s, -5, s.hole - 3);
  // (the back on his own run there: at the pace his run reads it at behind the line, as the
  // play holds him to it once he has it, `readingPace`)
  const [x, z] = e.field(s, FE.NEUTRAL_ZONE, s.hole),
    pace = e.readingPace(rb, rb.does.do === 'carry' ? rb.does.read : 'lane', 'press'),
    want =
      BD.timeTo(rb, x, z, s.field, false, pace) - e.wayAround(end, x, z, FE.TACKLE_REACH, rb.slot);
  assert.ok(Math.abs(e.edgeMargin(end) - want) < 1e-9, `${e.edgeMargin(end)} v ${want}`);
  // with nobody in his way, that is his straight run there
  assert.ok(
    Math.abs(
      e.wayAround(end, x, z, FE.TACKLE_REACH, rb.slot) -
        BD.timeTo(end, x, z, s.field, false, Infinity, FE.TACKLE_REACH),
    ) < 1e-9,
  );
  // a lineman next to him who is after someone else, stepping off him, is a body the bump
  // moves, not a block he takes on: the end still gets to the back's way, in the read and in
  // the play's squeeze alike
  Object.assign(rb, { vx: 0, vz: 0 });
  rb.x = end.x - 6 * s.attack;
  rb.z = end.z;
  e.blockerComing = coming;
  const ol = s.players.find((o) => o.side === s.poss && o.position === 'OL');
  s.blocks = s.blocks.filter(
    (x) => !x.members.some((m) => m.slot === ol.slot || m.slot === end.slot),
  );
  const ux = (x - end.x) / Math.hypot(x - end.x, z - end.z),
    uz = (z - end.z) / Math.hypot(x - end.x, z - end.z);
  Object.assign(ol, {
    x: end.x - ux * 0.7,
    z: end.z - uz * 0.7,
    vx: -ux * 2,
    vz: -uz * 2,
    target: -1,
    cool: 0,
  });
  assert.ok(Number.isFinite(e.edgeMargin(end)), `${e.edgeMargin(end)}: a man stepping off him`);
  e.edgeRead(end);
  assert.equal(s.edge, 'dive', 'a man stepping off him does not stop the squeeze');
  assert.equal(e.takenOn(end), false, 'nor does the play take him on');
  // a lineman standing in his way to the hole, after nobody, is a man the play has him take on
  // (`roundBody`: too near to get round): he isn't getting there first, and he reads it so
  Object.assign(ol, { x: end.x + ux * 1.2, z: end.z + uz * 1.2, vx: 0, vz: 0 });
  Object.assign(end, { vx: ux * 6, vz: uz * 6 });
  assert.equal(e.edgeMargin(end), -Infinity, 'a man in his way he has to take on');
  e.roundBody(end, x, z, false, rb.slot);
  assert.ok(e.roundTook, 'and the play takes him on');
  e.edgeRead(end);
  assert.equal(s.edge, 'qb', 'with a man in his way he sits');
  // one locked in a block with another man he goes round, as the play steers him (eased to a
  // pace that gets him clear): later than straight there, still getting there
  const d2 = others.find((o) => o.side !== s.poss && o.position === 'DL');
  Object.assign(d2, { x: ol.x + ux * 0.8, z: ol.z + uz * 0.8, vx: 0, vz: 0, cool: 0 });
  e.engage(ol, d2, true);
  assert.ok(e.blockOf(ol), 'the lineman in a block');
  const round = e.wayAround(end, x, z, FE.TACKLE_REACH, rb.slot),
    [ox, oz, dx, dz] = [ol.x, ol.z, d2.x, d2.z];
  far(ol);
  far(d2);
  const straight = e.wayAround(end, x, z, FE.TACKLE_REACH, rb.slot);
  [ol.x, ol.z, d2.x, d2.z] = [ox, oz, dx, dz];
  assert.ok(round > straight && Number.isFinite(round), `round ${round} v straight ${straight}`);
  s.blocks = s.blocks.filter((b) => !b.members.some((m) => m.slot === ol.slot));
  far(d2);
  Object.assign(end, { vx: 0, vz: 0 });
  Object.assign(ol, { x: end.x - ux * 0.7, z: end.z - uz * 0.7 });
  // a blocker locked on him he takes on before any squeeze, as the play has him: he isn't
  // getting to the back's way, and he reads it so
  e.engage(ol, end, true);
  assert.ok(e.blockOf(end), 'the lineman locked on him');
  assert.equal(e.takenOn(end), true);
  assert.equal(e.edgeMargin(end), -Infinity);
  e.edgeRead(end);
  assert.equal(s.edge, 'qb', 'with a man on him he does not squeeze');
});

test('the race at the mesh has the back into the bodies on his way at his reading pace, the end there once he has the spot in reach, and the sitting end round men as the squeezing one', () => {
  const e = snap('edge-race', 'gun-doubles--zone-read', 'over--cover-3-sky');
  assert.ok(until(e, (s) => s.edgeBy >= 0));
  const s = e.s,
    end = s.players[s.edgeBy],
    rb = s.players[s.meshBack];
  e.eyesOn = (_, o) => o;
  e.see = (_, o) => o;
  e.blockerComing = () => null;
  const others = s.players.filter((o) => o !== end && o !== rb),
    far = (o) => {
      o.z += 200;
      o.x += 200;
    };
  for (const o of others) far(o);
  s.blocks = [];
  const [x, z] = e.field(s, FE.NEUTRAL_ZONE, s.hole),
    pace = e.readingPace(rb, rb.does.do === 'carry' ? rb.does.read : 'lane', 'press');
  // the back's pace there is the one his run reads it at behind the line, as the play holds
  // him to it (`run`): a designed run's read is slower than his flat-out run
  assert.ok(pace < rb.top, `reading pace ${pace} under his top ${rb.top}`);
  Object.assign(rb, { vx: 0, vz: 0, balance: 1 });
  [rb.x, rb.z] = e.field(s, -5, s.hole);
  const clear = e.trackTo(rb, rb, x, z, pace, end);
  assert.ok(
    Math.abs(clear - BD.timeTo(rb, x, z, s.field, false, pace)) < 1e-9,
    'a clear run there',
  );
  assert.equal(e.trackX, x);
  assert.equal(e.trackZ, z);
  // a man of theirs in a block on his way there, the two coming back at him: he runs into
  // them as the play hits him with them, and gets there later, or is down short of it
  const ol = others.find((o) => o.side === rb.side && o.position === 'OL'),
    dl = others.find((o) => o.side !== rb.side && o.position === 'DL');
  [ol.x, ol.z] = e.field(s, -2.6, s.hole);
  [dl.x, dl.z] = e.field(s, -1.9, s.hole);
  Object.assign(ol, { vx: 0, vz: 0, cool: 0 });
  Object.assign(dl, { vx: 0, vz: 0, cool: 0 });
  e.engage(ol, dl, true);
  const pile = e.blockOf(ol);
  assert.ok(pile, 'the two in a block');
  pile.vx = -1.5 * s.attack;
  pile.vz = 0;
  const into = e.trackTo(rb, rb, x, z, pace, end),
    down = e.trackX !== x || e.trackZ !== z;
  assert.ok(down || into > clear, `into the pile ${into} v clear ${clear}`);
  // and the end's race is to where his run there ends, against when it does
  assert.ok(
    Math.abs(
      e.edgeMargin(end) - (into - e.wayAround(end, e.trackX, e.trackZ, FE.TACKLE_REACH, rb.slot)),
    ) < 1e-9,
  );
  s.blocks = [];
  far(ol);
  far(dl);
  // the end is there once the spot is in his reach: a man standing on the spot past that is no
  // man in his way, and the way round him to the spot itself is longer
  [end.x, end.z] = e.field(s, FE.NEUTRAL_ZONE + FE.TACKLE_REACH + 1, s.hole);
  Object.assign(end, { vx: 0, vz: 0 });
  Object.assign(dl, { vx: 0, vz: 0 });
  [dl.x, dl.z] = [x, z];
  const reach = e.wayAround(end, x, z, FE.TACKLE_REACH, rb.slot),
    onto = e.wayAround(end, x, z, 0, rb.slot);
  assert.ok(Number.isFinite(reach) && reach < onto, `in reach ${reach} v onto it ${onto}`);
  [end.x, end.z] = e.field(s, FE.NEUTRAL_ZONE + FE.TACKLE_REACH - 0.1, s.hole);
  assert.equal(e.wayAround(end, x, z, FE.TACKLE_REACH, rb.slot), 0, 'already in reach of it');
  // the sitting end's trail down the line goes round the men in his way as the squeeze does
  // (`roundBody`): one way of getting down the line, for the play and the race alike
  const src = FE.FootballLive.prototype.playRun.toString(),
    sit = src.slice(src.indexOf('sitting on the quarterback he holds his width'));
  assert.ok(
    /roundBody\(p, x, z, false, s\.meshBack\)/.test(sit.slice(0, 900)),
    'the sit goes round',
  );
});

test('the squeezing end turns for a keep a reaction after it shows out of the mesh, never on a fixed count', () => {
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/football-engine.ts'),
    'utf8',
  );
  assert.ok(!/keptAt \+ \d+/.test(src), 'a fixed keep window is back');
  const e = snap('keep-turn', 'gun-doubles--zone-read', 'over--cover-3-sky');
  assert.ok(until(e, (s) => s.edgeBy >= 0 && s.edge === 'dive'));
  const s = e.s,
    end = s.players[s.edgeBy],
    qb = e.qb(),
    rb = s.players[s.meshBack];
  s.keptAt = s.tick;
  // still together in the mesh: he plays the back
  rb.x = qb.x;
  rb.z = qb.z + 0.5;
  s.meshParted = -1;
  assert.equal(e.fooled(end, qb), rb);
  // he sees them apart, and they parted a reaction ago: he has the quarterback
  e.meshSeen = () => null;
  rb.x = qb.x + 6 * s.attack;
  s.meshParted =
    s.tick - Math.round(end.react / require(path.resolve(dir, 'live/body.js')).freshness(end));
  assert.equal(e.fooled(end, qb), null);
  // parted just now: not yet
  s.meshParted = s.tick;
  assert.equal(e.fooled(end, qb), rb);
});

const engineSource = () =>
  require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/football-engine.ts'),
    'utf8',
  );

test('lockouts, hand fights and re-looks come from the man, never a fixed count', () => {
  const src = engineSource();
  for (const name of [
    'FALL_TICKS',
    'LATE_RELEASE',
    'SCREEN_SET',
    'SELL_RUN',
    'OPEN_EVERY',
    'RESET_HANDS',
    'STAY_IN',
    'HOLD_BEAT',
    'RUSH_RESET',
    'RUSH_SETTLE',
    'CLIMB_FIT',
    'RUN_FIT',
  ])
    assert.ok(!new RegExp(`\\b${name}\\b`).test(src), `${name} is back`);
  assert.ok(!/fakeUntil/.test(src), 'a fixed play-action fake is back');
  assert.ok(!/handCycle|% RESET/.test(src), 'hands fought for on a fixed cycle are back');
  assert.ok(/e\.hands = /.test(src), 'hands knocked off are fought for again when they are back');
  assert.ok(!/s\.snap \+ \d+/.test(src), 'a fixed wait after the snap is back');
  assert.ok(!/s\.snap < \d+\) return this\.hold/.test(src), 'a fixed hold after the snap is back');
  assert.ok(!/since < \d+\) return this\.hold/.test(src), 'a fixed hold after the snap is back');
  const B = require(path.resolve(dir, 'live/body.js')),
    e = snap('lockouts', 'gun-doubles--four-verts', 'over--cover-1');
  assert.ok(until(e, live));
  const s = e.s,
    p = s.players.find((o) => o.side === 1 && o.position === 'DL'),
    slow = { ...p, react: p.react * 2 };
  // a reaction later, a slower man later still
  assert.equal(e.reacted(p), s.tick + Math.round(p.react / B.freshness(p)));
  assert.ok(e.reacted(slow) > e.reacted(p));
  // his hands back on a man: a reaction, then his punch
  assert.ok(Math.abs(e.rehand(p) - ((p.react / B.freshness(p)) * TICK + e.punch(p))) < 1e-9);
  assert.ok(e.rehand(slow) > e.rehand(p));
  // he looks again as often as he takes in what he sees
  assert.equal(e.looks(p), Math.max(1, Math.round(p.react / B.freshness(p))));
});

test("a hurrying side's passer counts the clock an incompletion stops, a side running it out the clock it loses", () => {
  const src = engineSource();
  assert.equal((src.match(/this\.series\(0\) \+ this\.stopValue\(/g) ?? []).length, 2);
  const e = snap('clock-worth', 'gun-doubles--four-verts', 'over--cover-1');
  assert.ok(until(e, live));
  const s = e.s,
    qb = e.qb();
  s.clock = Math.round(40 / TICK);
  s.u.clockWants = { [s.u.offense]: 0 };
  assert.equal(e.stopWorth(qb), 0);
  s.u.clockWants = { [s.u.offense]: 1 };
  assert.ok(e.stopWorth(qb) > 0, 'behind with the clock running, a stop is worth ground');
  s.u.clockWants = { [s.u.offense]: -1 };
  assert.ok(e.stopWorth(qb) < 0, 'ahead, a stop costs him');
  assert.ok(e.stopValue(qb) < 0);
  // on the half's last play an incompletion saves nothing
  s.u.clockWants = { [s.u.offense]: 1 };
  assert.ok(e.stopValue(qb) > 0);
  e.lastPlay = () => true;
  assert.equal(e.stopValue(qb), 0);
});

test('a blocker answers a rush move he has seen with no reaction, and his hands come back by his own punch', () => {
  const B = require(path.resolve(dir, 'live/body.js'));
  const e = reach(seeds('answer'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL'),
    b = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    spot = {
      tried: 0,
      set: true,
      bv: 0,
      onEdge: false,
      inside: false,
      rPad: 0.6,
      bPad: 0.6,
      grip: GRIP,
    },
    fresh = FC.rushRace('club', d, b, spot).answer,
    seen = FC.rushRace('club', d, b, { ...spot, tried: 1 }).answer;
  assert.ok(Math.abs(fresh - seen - (b.react * TICK) / B.freshness(b)) < 1e-9);
  const weak = { ...b, power: 0.6 },
    strong = { ...b, power: 0.95 };
  assert.ok(
    FC.rushRace('spin', d, strong, spot).answer < FC.rushRace('spin', d, weak, spot).answer,
    "a stronger man's hands come back sooner",
  );
});

test('a bull rush is weighed by the leverage any contact is: hands inside anchor the blocker', () => {
  const B = require(path.resolve(dir, 'live/body.js'));
  const e = reach(seeds('bull'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL'),
    b = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    spot = {
      tried: 0,
      set: true,
      bv: 0,
      onEdge: false,
      inside: false,
      rPad: 0.6,
      bPad: 0.6,
      grip: GRIP,
    },
    out = FC.rushRace('bull', d, b, spot).answer,
    inside = FC.rushRace('bull', d, b, { ...spot, inside: true }).answer;
  assert.ok(inside > out);
  assert.ok(
    Math.abs(
      inside / out -
        B.leverageOf({ pad: 0.6, set: true, inside: true }) /
          B.leverageOf({ pad: 0.6, set: true, inside: false }),
    ) < 1e-9,
  );
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/football-contest.ts'),
    'utf8',
  );
  assert.ok(!/hands = 0\.\d+/.test(src) && !/0\.25 \* Math\.min\(2, o\.tried\)/.test(src));
});

test('pass protection pairs men by the time to get across to a rusher, and slides by its own split', () => {
  const src = engineSource();
  assert.ok(!/LEFT = \d+/.test(src), 'a fixed leftover cost is back');
  assert.ok(!/atX\[k\]\) \* 0\.\d/.test(src), 'a depth weight is back');
  assert.ok(!/'strong' \? 1\.\d/.test(src), 'a fixed slide is back');
  // a protection still picks every man up on a four-man rush
  const e = reach(
    seeds('pickup'),
    'gun-doubles--four-verts',
    'over--cover-1',
    (s) => s.snap >= 0 && s.tick > s.snap + 30,
  );
  const s = e.s,
    taken = new Set(
      s.players
        .filter((o) => o.side === 0 && o.position === 'OL' && o.target >= 0)
        .map((o) => o.target),
    );
  assert.ok(taken.size >= 4, `${taken.size} rushers picked up`);
});

test('a zone back leaves for the mesh paced by his blocks and the quarterback, on the count when they are made', () => {
  const e = snap('mesh-go', 'gun-doubles--inside-zone', 'over--cover-3-sky');
  assert.ok(until(e, (s) => s.snap >= 0));
  const s = e.s;
  // in the gun the back is the farthest to go: he goes on the count
  assert.equal(s.meshGo, s.snap);
  // set right on the mesh, he waits for the quarterback to have the ball there
  const rb = s.players[s.meshBack],
    meet = rb.does.path[0],
    [mx, mz] = [s.los + s.attack * meet.x, s.hash + s.across * meet.z];
  const near = { ...rb, x: mx, z: mz, vx: 0, vz: 0 };
  assert.ok(e.meshPace(near, rb.does, mx, mz) > 0);
});

// ---- loop 85

test('on the veer the guard takes a 3 technique, and no lineman stands with nobody while a box man he can beat to the hole is free', () => {
  const e = snap('veer-3', 'flexbone--veer', 'over--cover-3-sky');
  assert.ok(until(e, (s) => s.snap >= 0 && s.tick > s.snap + 12));
  const s = e.s,
    guard = s.players.find((o) => o.position === 'OL' && s.threes.includes(o.slot));
  if (guard && e.ruleOf(guard)?.rule === 'base')
    assert.ok(guard.target >= 0 && s.players[guard.target].position === 'DL', 'the 3 is his');
  const B = require(path.resolve(dir, 'live/body.js')),
    read = e.readKeys(),
    [hx, hz] = e.field(s, 0, s.hole);
  for (const o of s.players) {
    if (o.side !== 0 || o.position !== 'OL' || o.does?.do !== 'block' || o.target >= 0) continue;
    const r = e.ruleOf(o);
    if (!r || r.rule === 'release' || r.rule.startsWith('pull')) continue;
    const free = s.players.filter(
      (x) =>
        x.side === 1 &&
        !x.down &&
        !read.includes(x.slot) &&
        !s.players.some((b) => b.side === 0 && (b.target === x.slot || b.eyes === x.slot)) &&
        e.downOf(x) < 6 &&
        B.timeTo(o, hx, hz, false) <= B.timeTo(e.eyesOn(o, x), hx, hz),
    );
    assert.equal(free.length, 0, `${o.spot} idle with ${free.map((x) => x.position)} free`);
  }
});

test("a receiver's stalk takes the first man near him who can fill the run, at any depth", () => {
  const e = reach(seeds('stalk'), 'gun-doubles--inside-zone', 'over--cover-3-sky', live),
    s = e.s,
    wr = s.players.find((o) => o.side === 0 && e.ruleOf(o)?.rule === 'stalk');
  assert.ok(wr, 'a stalk blocker');
  for (const o of s.players) if (o.side === 0 && o !== wr) o.target = -1;
  const d = s.players.find((x) => x.side === 1 && x.position === 'LB');
  // a backer walked out two yards off the ball beside him, standing
  [d.x, d.z] = e.field(s, 2, e.acrossOf(wr) - s.dir);
  d.vx = d.vz = 0;
  d.lined = [d.x, d.z];
  e.see = (_, x) => x;
  e.eyesOn = (_, x) => x;
  assert.equal(e.pickBlock(wr), d.slot);
});

test('the man an option reads on the play side squeezes or sits on it, as the backside end does', () => {
  const e = snap('veer-key', 'flexbone--veer', 'over--cover-3-sky');
  let key = -1;
  assert.ok(
    until(e, (s) => {
      if (key < 0) key = e.optionKey();
      return s.edgeBy >= 0 || s.decided;
    }),
  );
  assert.ok(key >= 0, 'the option has a key');
  assert.equal(e.s.edgeBy, key, 'the dive key made the read');
});

test('rush moves, jams, blitz delays and stunts run on the bodies, never a fixed count', () => {
  const src = engineSource(),
    contest = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/football-contest.ts'),
      'utf8',
    );
  assert.ok(!/SHED_EVERY/.test(src + contest), 'a fixed try clock is back');
  assert.ok(
    !/RUSH\[\w+\]\.free|RUSH\.bull\.free|free: \d+/.test(src + contest),
    'fixed move ticks',
  );
  assert.ok(!/delay \? \d+/.test(src), 'a fixed blitz delay is back');
  assert.ok(!/wait \+ \d+/.test(src), 'a fixed stunt count is back');
  assert.ok(!/s\.snap === \d+/.test(src), 'a fixed step after the snap is back');
  const e = reach(seeds('movet'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL'),
    b = s.players.find((p) => p.side === 0 && p.position === 'OL');
  // a quicker-turning man plays a spin out sooner
  assert.ok(
    e.moveTicks({ ...d, turn: d.turn * 2, plant: d.plant * 2 }, b, 'spin') <
      e.moveTicks(d, b, 'spin'),
  );
  // a jammed receiver fights the hands again when his own are back on
  const r = s.players.find((p) => p.side === 0 && p.does?.do === 'route');
  assert.ok(e.rehand(r) > 0);
});

test('a back and a scrambling passer use the same local lane read', () => {
  const src = engineSource(),
    pick = src.slice(src.indexOf('  private pickStep('), src.indexOf('  private outStops(')),
    sweep = src.slice(src.indexOf('  private laneStep('), src.indexOf('  private readonly wayX:'));
  assert.ok(pick.includes('this.localLane('));
  assert.ok(sweep.includes('this.localLane('));
  assert.ok(!/LANES_A_TICK|WAYS_A_TICK/.test(src), 'a look thinned to a few a tick is back');
  // thirteen ways in the open, 15° apart
  assert.ok(/const WAYS = 6;/.test(src));
  assert.ok(!/i <= 4; i\+\+\) \{\n\s+const px = ox/.test(src), 'the race checked at four points');
  const fb = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/football.ts'),
    'utf8',
  );
  assert.ok(/qbRuns = versus\(/.test(fb), "the quarterback's runs on the one skill scale");
});

test('a beaten blocker never holds on purpose: his hand stays on the man only when he is slow to let go', () => {
  // a blocker beaten clean once closed his fist in the jersey on purpose whenever a hold cost
  // less than a sack, reckoning every beaten man a sack: rushers who got by drew a flag on half
  // the dropbacks
  const e = reach(
      seeds('nohold'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) =>
        s.snap >= 0 &&
        s.tick - s.snap >= 45 &&
        s.blocks.some((x) => x.members.some((m) => s.players[m.slot].position === 'DL')),
    ),
    s = e.s,
    d = s.players.find((p) => p.position === 'DL' && e.blockOf(p)),
    en = e.blockOf(d),
    b = s.players[en.members.find((m) => m.side === 0).slot];
  for (const m of en.members) m.lev.inside = m.side === 0;
  const release = FC.releaseTime;
  try {
    // quick to let go: no grab, whatever a sack would cost
    FC.releaseTime = () => 0;
    assert.equal(e.grabs(b, d, en, false), false, 'held on purpose');
    // slow to let go: his hand is still on the man
    FC.releaseTime = () => 10;
    assert.equal(e.grabs(b, d, en, false), true, 'a slow hand lets go of nothing');
  } finally {
    FC.releaseTime = release;
  }
});

test('every rush move wins on one roll from the ratings: a win gets him off the block, a bull win drives the man back a step', () => {
  const B = require(path.resolve(dir, 'live/body.js'));
  const e = reach(
      seeds('handsback'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) =>
        s.snap >= 0 &&
        s.tick - s.snap >= 45 &&
        s.blocks.some((x) => x.members.some((m) => s.players[m.slot].position === 'DL')),
    ),
    s = e.s,
    d = s.players.find((p) => p.position === 'DL' && e.blockOf(p)),
    en = e.blockOf(d),
    b = s.players[en.members.find((m) => m.side === 0).slot],
    men = en.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]);
  d.work = d.work || 1;
  const beats = FC.rushBeats,
    strike = e.bullStrike;
  try {
    // a bull that wins only knocks him back on his heels for the strike and a reaction, the
    // pile going back a step; the rusher is still on him, gathering his hands again
    FC.rushBeats = () => 1;
    let heeled = null;
    e.bullStrike = (bs, at, t) => {
      heeled = bs.length;
      return strike.call(e, bs, at, t);
    };
    const bt = e.moveTicks(d, b, 'bull');
    assert.equal(e.rushLands(d, en, 'bull', null), true);
    assert.equal(heeled, men.length, 'every man on him knocked back');
    for (const x of men)
      assert.equal(x.heels, s.tick + bt + Math.ceil(x.react / B.freshness(x)), 'on his heels');
    assert.equal(d.cool - s.tick, bt + Math.ceil(e.rehand(d) / TICK), 'a strike every regather');
    assert.ok(e.blockOf(d), 'a bull that wins leaves him in the block');
    // any other move that wins the roll gets him off the block at once
    assert.equal(e.rushLands(d, en, 'rip', null), true);
    assert.equal(e.blockOf(d), null, 'a rip that wins has him off the block');
  } finally {
    FC.rushBeats = beats;
    e.bullStrike = strike;
  }
  // one roll at the ratings: the even chance, ten points better about half again as likely,
  // the same for every move (a speed rush only off the edge)
  assert.equal(FC.rushWin(70, 70), FC.rushWin(50, 50));
  assert.ok(Math.abs(FC.rushWin(77, 70) / FC.rushWin(70, 70) - 1.4641) < 1e-9);
  // and the longer the block holds him, the more a move beats it: twice as often two and a half
  // seconds in (a person held the ball behind max protection 23 s and nobody got to him)
  assert.ok(Math.abs(FC.rushWin(70, 70, 2.5) / FC.rushWin(70, 70) - 2) < 1e-9);
  assert.ok(FC.rushWin(70, 70, 5) > FC.rushWin(70, 70, 2.5));
  const even = {
    tried: 0,
    set: true,
    bv: 0,
    rv: 0,
    onEdge: false,
    inside: false,
    rPad: 1,
    bPad: 1,
    grip: GRIP,
  };
  for (const m of FC.RUSH_MOVES)
    assert.equal(FC.rushShare(m, d, 70, b, 70, even), FC.RUSH[m].edge ? 0 : FC.rushWin(70, 70), m);
  // the rusher's pick and the passer's picture read a move the same way: any move but the bull
  // gets him all the way by, at once
  for (const m of ['rip', 'swim', 'club', 'spin', 'speed']) {
    const got = e.moveGets(d, b, m, en);
    assert.equal(got.by, 1, m);
    assert.equal(got.round, 0, m);
  }
  // a spin back across waits on a blocker going across the rusher's way, not one backing off
  const qb = e.qb(),
    ux = qb.x - d.x,
    uz = qb.z - d.z,
    l = Math.sqrt(ux * ux + uz * uz),
    w = d.work || 1;
  d.work = w;
  const back = { ...b, vx: (-ux / l) * 2, vz: (-uz / l) * 2 },
    across = { ...b, vx: (-uz / l) * 2 * w, vz: (ux / l) * 2 * w };
  assert.ok(Math.abs(e.crossing(d, back, qb)) < 1e-9, 'backing straight off has nothing to stop');
  assert.ok(Math.abs(e.crossing(d, across, qb) - 2) < 1e-9, 'sliding across with him does');
  // the rusher stops his own way across too: running with the man gains a spin nothing
  const spot = {
      tried: 0,
      set: false,
      bv: 2,
      rv: 0,
      onEdge: true,
      inside: false,
      rPad: 1,
      bPad: 1,
      grip: GRIP,
    },
    alone = FC.rushRace('spin', d, b, spot),
    both = FC.rushRace('spin', d, b, { ...spot, rv: 2 });
  assert.ok(both.move > alone.move, 'his own speed across costs the spin time');
  assert.equal(both.answer, alone.answer);
});

// ---- loop 86

test('a rush roll looks at how square the blocker is on his way: the rating chance while his body is across it, by him every time', () => {
  // the chance: the rating chance on a man square on his way, and as far as he is not, that much
  // of the way to a sure win
  const even = FC.rushWin(70, 70);
  assert.equal(FC.rushWin(70, 70, 0, 1), even);
  assert.equal(FC.rushWin(70, 70, 0, 0), 1);
  assert.ok(Math.abs(FC.rushWin(70, 70, 0, 0.5) - (1 - (1 - even) / 2)) < 1e-12);
  const e = reach(
      seeds('square'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) =>
        s.snap >= 0 &&
        s.tick - s.snap >= 45 &&
        s.ball.holder === s.qbSlot &&
        s.blocks.some((x) => x.members.some((m) => s.players[m.slot].position === 'DL')),
    ),
    s = e.s,
    d = s.players.find((p) => p.position === 'DL' && e.blockOf(p)),
    en = e.blockOf(d),
    b = s.players[en.members.find((m) => m.side === 0).slot],
    blockers = en.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]),
    qb = e.qb(),
    L = Math.hypot(qb.x - d.x, qb.z - d.z),
    [ux, uz] = [(qb.x - d.x) / L, (qb.z - d.z) / L],
    // a man `l` yards off him, `a` radians round from his way to the passer
    at = (a, l = 1) => ({
      x: d.x + (ux * Math.cos(a) - uz * Math.sin(a)) * l,
      z: d.z + (ux * Math.sin(a) + uz * Math.cos(a)) * l,
      radius: b.radius,
    }),
    // (how far round him his body is still across the way, a yard and a half off)
    across = Math.asin((b.radius + d.radius) / 1.5);
  // square: his body across the way 1, from there down to by him (sixty degrees) 0
  assert.ok(Math.abs(e.squareAt(d, at(0, 1.5), qb.x, qb.z) - 1) < 1e-6);
  assert.ok(Math.abs(e.squareAt(d, at(across * 0.9, 1.5), qb.x, qb.z) - 1) < 1e-6);
  const half = (across + Math.PI / 3) / 2;
  assert.ok(Math.abs(e.squareAt(d, at(half, 1.5), qb.x, qb.z) - 0.5) < 1e-3);
  assert.ok(Math.abs(e.squareAt(d, at(-half, 1.5), qb.x, qb.z) - 0.5) < 1e-3);
  assert.equal(e.squareAt(d, at(Math.PI / 3 + 0.01, 1.5), qb.x, qb.z), 0);
  // the move he works on the man and the passer's picture of it take the man as he stands
  const beats = FC.rushBeats,
    share = FC.rushShare,
    rolled = [],
    pictured = [];
  FC.rushBeats = (m, r, rt, x, bt, o) => (rolled.push([x, o.square]), -Infinity);
  FC.rushShare = (m, r, rt, x, bt, o) => (pictured.push([x, o.square]), share(m, r, rt, x, bt, o));
  try {
    e.rushLands(d, en, 'rip', null);
    e.moveTriesOf(d, blockers, en);
  } finally {
    FC.rushBeats = beats;
    FC.rushShare = share;
  }
  assert.ok(rolled.length && pictured.length);
  for (const [x, sq] of rolled) assert.equal(sq, e.squareAt(d, x, qb.x, qb.z));
  // a read takes each man's share on him square, and how square he is at the spot it weighs
  // (`moveOdds`): here the passer where he stands, as the play rolls it
  for (const [, sq] of pictured) assert.equal(sq, 1);
  const tries = e.moveTriesOf(d, blockers, en);
  let want = 1;
  blockers.forEach((b, i) => {
    want *= (1 - (1 - tries.win[i]) * e.squareAt(d, b, qb.x, qb.z)) * tries.by[i];
  });
  assert.ok(Math.abs(e.moveOdds(d, blockers, en, qb.x, qb.z).odds - want) < 1e-12);
  // an arm fought free onto the passer is the same roll on every man on him, no strike at hands
  assert.ok(Math.abs(e.armWin(d, 70, at(0, 1.5), 70, qb.x, qb.z, 0) - even) < 1e-9);
  assert.equal(e.armWin(d, 70, at(Math.PI / 2, 1.5), 70, qb.x, qb.z, 0), 1);
  assert.equal(
    e.armOdds(d, blockers, qb.x, qb.z, 1),
    blockers.reduce(
      (n, x) => n * FC.rushWin(e.shedSkill(d), e.blockSkill(x), 1, e.squareAt(d, x, qb.x, qb.z)),
      1,
    ),
  );
  // the passer walked into his arm's reach on his far side from the man on him: the roll alone
  // decides it
  const l = Math.hypot(d.x - b.x, d.z - b.z) || 1,
    r = d.radius + qb.radius + d.arm / 2;
  Object.assign(qb, {
    x: d.x + ((d.x - b.x) / l) * r,
    z: d.z + ((d.z - b.z) / l) * r,
    vx: 0,
    vz: 0,
  });
  assert.ok(e.armRound(d, qb, blockers), 'the passer in his arm past the man on him');
  en.since = s.tick - 600;
  // (the men on him with their hands fit inside: past their bodies he still has to beat the
  // hands, `rushTry`, so the try is his arm)
  for (const m of en.members) if (m.side === 0) m.lev.inside = true;
  for (const [win, onto] of [
    [0, false],
    [1, true],
  ]) {
    Object.assign(d, { cool: 0, shedAt: 0, surgeUntil: -1, grabbing: -1 });
    e.armWin = () => win;
    try {
      e.rushTry(en, d, blockers);
    } finally {
      delete e.armWin;
    }
    assert.equal(d.grabbing === qb.slot, onto, `roll ${win}`);
  }
});

test('on a toss the quarterback pitches it once the back is running for the edge, from any depth', () => {
  for (const [play, def] of [
    ['under-center-twins--toss', 'tite--cover-4'],
    ['under-center-trey--toss', 'tite-nickel--cover-2'],
  ]) {
    const e = snap(`toss-${play}`, play, def),
      s = e.s;
    let pitched = -1;
    until(e, () => {
      if (pitched < 0 && s.ball.state === 'pitch') pitched = s.tick - s.snap;
      return pitched >= 0;
    });
    // the snap in his hands and the back's first steps: well inside half a second, never held
    // till the line is on him
    assert.ok(pitched >= 0 && pitched < 30, `${play}: pitched ${pitched} ticks after the snap`);
  }
});

test('a line reads its front from the men on the ball, and a zone combo leaves no man in its gaps for a blitzer behind it', () => {
  const e = reach(
      seeds('dbla'),
      'gun-doubles-te--inside-zone-weak',
      'nickel-under--double-a',
      (s) => s.snap >= 0 && s.tick - s.snap >= 20,
    ),
    s = e.s;
  // two backers walked up in the A gaps are men to block, not a bear front
  assert.equal(e.readFront(), 'even');
  // every man in the box at the line, inside the tackles' outside gaps, has a blocker but one
  // at most on the back side (the zone's cutback)
  const ol = s.players.filter((p) => p.side === 0 && p.position === 'OL').map((p) => e.acrossOf(p)),
    lo = Math.min(...ol) - 1,
    hi = Math.max(...ol) + 1,
    targets = new Set(s.players.filter((p) => p.side === 0).map((p) => p.target)),
    free = s.players.filter(
      (d) =>
        d.side === 1 &&
        e.originDown(d) < 2.5 &&
        e.originAcross(d) > lo &&
        e.originAcross(d) < hi &&
        !targets.has(d.slot),
    );
  assert.ok(
    free.every((d) => (e.originAcross(d) - e.acrossOf(s.players[s.qbSlot])) * s.dir < 0.4),
    `free on the play side: ${free.map((d) => d.position + d.slot)}`,
  );
});

test("a back sees a man a blocker is coming for as free until the blocker cuts him off on his way, and no man as held by a blocker's walk to him", () => {
  const src = engineSource();
  assert.ok(
    !/laneShed|held = B\.timeTo\(b, o\.x, o\.z/.test(src),
    'a blocker on his way counted as holding',
  );
  const e = reach(seeds('cutoff'), 'gun-doubles--inside-zone', 'over--cover-1', (s) => {
      const h = s.ball.holder >= 0 ? s.players[s.ball.holder] : null;
      return h && h.position === 'RB' && s.tick > s.snap + 30;
    }),
    s = e.s,
    c = s.players[s.ball.holder],
    d = s.players.find((o) => o.side === 1 && !e.blockOf(o) && o.position === 'S'),
    o = s.players.find((x) => x.side === 0 && x.position === 'WR' && !e.blockOf(x));
  e.known = (_, x) => x;
  s.players.forEach((x) => x !== o && x.side === 0 && x.target === d.slot && (x.target = -1));
  const at = (rx, rz) => e.field(s, rx, rz);
  [d.x, d.z] = at(8, 0);
  [o.x, o.z] = at(4, 3);
  d.vx = d.vz = o.vx = o.vz = 0;
  o.target = d.slot;
  const [sx, sz] = at(1.5, 0),
    top = o.top;
  // a blocker nearer the spot who can't get across in time: the man runs by him to it
  o.top = 0.3;
  assert.equal(e.shedOdds(d, c, sx, sz, true), null, 'free');
  assert.ok(e.gets(d, c, sx, sz, 10), 'he gets there');
  // one who cuts him off meets him on his way, and only from then has he a block to get off
  o.top = top;
  const sh = e.shedOdds(d, c, sx, sz, true);
  assert.ok(sh && sh.first > 0, 'met on his way');
});

test('a draw sets and shows pass till the rush is up to the set, then hands it off; a quarterback draw shows it too', () => {
  const e = snap('draw-show', 'gun-trips--draw', 'over--cover-3-match'),
    s = e.s;
  let set = false,
    eyes = false,
    read = false;
  until(e, () => {
    if (s.snap < 0 || s.ball.holder !== s.qbSlot)
      return s.snap >= 0 && s.ball.holder >= 0 && s.ball.holder !== s.qbSlot && s.tick > s.snap + 5;
    const ol = s.players.filter((p) => p.position === 'OL');
    if (s.tick > s.snap + 20 && ol.every((p) => e.setsPass(p))) set = true;
    if (
      Math.abs(RK.wrap(s.players[s.qbSlot].facing - e.downfield())) < 0.05 &&
      s.tick > s.snap + 18
    )
      eyes = true;
    if (s.players.some((p) => p.side === 1 && p.reads === 'pass')) read = true;
    return false;
  });
  assert.ok(set, 'the line pass-sets');
  assert.ok(eyes, 'the passer looks down the field');
  assert.ok(read, 'the front reads pass');
  assert.ok(
    s.players.filter((p) => p.position === 'OL').every((p) => !e.setsPass(p)),
    'run blocks once it is handed off',
  );
  const q = snap('qb-draw-show', 'gun-bunch--qb-draw', 'over--cover-3-match');
  until(q, (st) => st.snap >= 0 && st.ball.holder === st.qbSlot && st.read === 'press');
  assert.ok(q.s.showUntil > q.s.tick, 'the quarterback shows pass before he runs');
});

test('a passer pictures a man on a back who stays in sitting in the hole, as he plays it', () => {
  // (the picture once ran him on the back as though he were out on his route: the back sat at
  // the line, the man dropped to the hole, two yards off what the passer saw coming)
  const e = snap('mp1', 'gun-trey--hook-lateral', 'over--cover-1-press'),
    s = e.s;
  e.throwOdds = () => ({ kind: 'bullet', complete: 0, pick: 0, worth: -1, room: 0 });
  // (a beat after the snap, with the back still behind the line)
  const onBack = (m) =>
    m.side === 1 &&
    m.cover?.kind === 'man' &&
    s.players[m.cover.on].position === 'RB' &&
    e.downOf(s.players[m.cover.on]) < 0;
  assert.ok(until(e, (s) => s.snap >= 0 && s.tick >= s.snap + 40 && s.players.some(onBack)));
  const m = s.players.find(onBack),
    r = s.players[m.cover.on];
  assert.ok(m && e.downOf(r) < 0, 'a man on a back still behind the line');
  // (the back kept in to block, standing in behind the line: his passer knows it, and the man
  // sees him stay once he has had his reaction to it, and sits in the hole)
  const at = [r.x, r.z],
    stay = () => {
      [r.x, r.z] = at;
      r.vx = r.vz = 0;
      r.does = { do: 'protect', rule: 'man' };
    };
  for (let k = 0; k < 60 && !e.staysIn(m, r, s.tick - s.snap); k++) {
    stay();
    e.step([]);
  }
  for (let k = 0; k < 20; k++) {
    stay();
    e.step([]);
  }
  stay();
  assert.ok(e.staysIn(m, r, s.tick - s.snap), 'he sees the back stay in');
  const [dx, dz] = e.played(r, m, { x: m.x, z: m.z, vx: m.vx, vz: m.vz }, 0.5),
    [x, z] = [m.x + dx, m.z + dz];
  for (let k = 0; k < 30; k++) {
    stay();
    e.step([]);
  }
  // (given, never his play run on a copy: within a yard of it)
  assert.ok(Math.hypot(m.x - x, m.z - z) < 1, `${Math.hypot(m.x - x, m.z - z).toFixed(2)} off`);
});

test("a passer pictures a zone man by his zone play's rules, given, and a ball comes at the hands at its speed less the catcher's", () => {
  const src = engineSource();
  assert.ok(
    !/d\.top \* 0\.85 \*|deep \? d\.top \* 0\.8 : Math\.min\(d\.top, 5\.5\)|zonePace/.test(src),
    'hand-picked zone paces',
  );
  // where the passer pictures each zone man he reads right half a second on, from where the man
  // is, against where the man's own zone play takes him (no throw, so nobody breaks on a ball)
  const offs = [],
    eyed = [],
    shown = [];
  // (a deep man with a receiver in his area is on that man, not playing his zone: enough
  // looks over the play to find the ones playing it)
  for (const [o, d] of [
    ['gun-doubles--four-verts', 'over--cover-3-match'],
    ['gun-doubles--four-verts', 'over--cover-3-sky'],
    ['gun-trey--hook-lateral', 'prevent--prevent'],
  ])
    for (const at of [45, 60, 75, 90]) {
      const e = snap('zr1', o, d),
        s = e.s;
      e.throwOdds = () => ({ kind: 'bullet', complete: 0, pick: 0, worth: -1, room: 0 });
      if (!until(e, (s) => s.snap >= 0 && s.tick >= s.snap + at)) continue;
      const r = s.players.find((p) => p.side === 0 && p.does?.do === 'route'),
        pictured = [];
      for (const m of s.players) {
        if (m.side !== 1 || m.down || m.cover?.kind !== 'zone') continue;
        if (e.showsRush(m) || e.showsOn(m) >= 0 || e.showsZone(m) !== m.cover.zone) continue;
        const [dx, dz] = e.played(r, m, { x: m.x, z: m.z, vx: m.vx, vz: m.vz }, 0.5);
        pictured.push([m, m.x + dx, m.z + dz, offs, `${m.cover.zone} on ${m.on}`]);
        // and through the passer's eyes, a reaction stale: played on from when he saw him (a man
        // in his sight, as a passer who reads him perfectly sees him: one out of it is where his
        // look last left him, the look's own error, and a passer's misread of him is his reading)
        const qb = e.qb();
        if (!e.inSight(qb, m)) continue;
        const readOn = e.readOn;
        e.readOn = () => 1;
        const seen = { ...e.eyes(qb, m) },
          [ex, ez] = e.played(r, m, seen, 0.5);
        e.readOn = readOn;
        pictured.push([m, seen.x + ex, seen.z + ez, eyed]);
      }
      for (let k = 0; k < 30; k++) e.step([]);
      for (const [m, x, z, list, was] of pictured) {
        list.push(Math.hypot(m.x - x, m.z - z));
        if (list === offs) shown.push(`${was}->${m.on} ${Math.hypot(m.x - x, m.z - z).toFixed(1)}`);
      }
    }
  const eyedMean = eyed.reduce((a, b) => a + b, 0) / eyed.length;
  const mean = offs.reduce((a, b) => a + b, 0) / offs.length;
  // (given by his zone play's rules, never his play run on a copy: within a yard on average)
  assert.ok(
    eyedMean < 1,
    `through his eyes, mean ${eyedMean.toFixed(2)} (from where he is ${mean.toFixed(2)}: ${shown.join(', ')})`,
  );
  assert.ok(offs.length >= 20, `${offs.length} zone men`);
  assert.ok(
    mean < 1 && Math.max(...offs) < 2.5,
    `mean ${mean.toFixed(2)}, worst ${Math.max(...offs).toFixed(2)}`,
  );
  const e = reach(
      seeds('zpace'),
      'gun-doubles--four-verts',
      'over--cover-3-match',
      (s) => s.snap >= 0 && s.tick > s.snap + 10,
    ),
    s = e.s;
  // the ball at 15 yd/s: a man running with it at 8 takes it at 7, one running into it at 22
  const r = s.players.find((p) => p.side === 0 && p.does?.do === 'route');
  Object.assign(s.ball, { vx: 15, vy: 0, vz: 0 });
  Object.assign(r, { vx: 8, vz: 0 });
  assert.ok(Math.abs(e.closing(r) - 7) < 1e-9);
  Object.assign(r, { vx: -7, vz: 0 });
  assert.ok(Math.abs(e.closing(r) - 22) < 1e-9);
});

// ---- loop 87

test('having the ball is worth about the same whether the drives left are odd or even', () => {
  // the count of drives a game has left is only known to within the run of their lengths, so
  // whose turn the last one is can't be told far from the end: the ball now is worth a drive's
  // share either way, never nothing at an even count and two drives' worth at an odd one
  const d = FV.usualDrive(),
    worth = (left) => FV.winOdds(0, left, d, d, false) - FV.winOdds(0, left, d, d, true);
  const even = worth(14),
    odd = worth(15);
  assert.ok(even > 0.03 && odd > 0.03, `${even} ${odd}`);
  assert.ok(Math.abs(even - odd) < 0.2 * Math.max(even, odd), `${even} ${odd}`);
});

test("a tackler's misjudgment of how fast he closes is drawn once a snap, not again every tick", () => {
  // whether he unloads or wraps rides on it: a fresh draw each tick in reach made the call the
  // best of many draws, and the weakest tacklers (the widest spread) unloaded the most
  const e = reach(seeds('close'), 'gun-doubles-te--inside-zone', 'over--cover-1', live),
    d = e.s.players.filter((p) => p.side === 1),
    first = d.map((p) => p.closingBias);
  assert.ok(first.every((b) => typeof b === 'number' && Number.isFinite(b)));
  assert.ok(first.some((b) => b !== 0));
  for (let k = 0; k < 30 && !e.result; k++) e.step([]);
  assert.deepEqual(
    d.map((p) => p.closingBias),
    first,
  );
});

test('a run defender in a block fights an arm free onto a carrier who comes into his reach', () => {
  // as a rusher does onto the passer: the arms land on the move clock, the first a fist on him
  // with the rest of him still held, and with the second he is off the block and into the tackle
  // that tick (no shed first while the man runs by him)
  for (const seed of seeds('armfree', 12)) {
    const e = snap(seed, 'gun-doubles-te--inside-zone', 'over--cover-1'),
      s = e.s;
    if (!until(e, (st) => e.carrier() >= 0 && st.players[e.carrier()].position === 'RB')) continue;
    const c = s.players[e.carrier()],
      d = s.players.find((p) => p.side === 1 && e.blockOf(p) && !p.down);
    if (!d) continue;
    // (each arm's rated roll won: how often it is is the roll's own, `armWin`; this is what a
    // won arm does)
    e.armWin = () => 1;
    for (let k = 0; k < 240 && !e.result; k++) {
      // the back held a step off his shoulder, beside the man on him
      Object.assign(c, {
        x: d.x + Math.cos(d.facing + 1.2) * (d.arm + 0.3),
        z: d.z + Math.sin(d.facing + 1.2) * (d.arm + 0.3),
        vx: 0,
        vz: 0,
      });
      // (nobody else gets to tackle the back the fist holds there: it is his arms checked here)
      for (const o of s.players) if (o.side === d.side && o !== d) o.cool = s.tick + 600;
      const armed = d.grabbing === c.slot;
      e.step([]);
      if (!e.blockOf(d)) {
        // off it on the strike, not a shed move (a man who sheds turns off the block first),
        // his first arm already on him
        if (
          armed &&
          d.move !== 'shed' &&
          !d.down &&
          s.tackles.every((x) => x.on !== c.slot || x.by === d.slot)
        )
          return;
        break;
      }
    }
  }
  assert.fail('no blocked man got an arm free onto the back');
});

test("a blocked man's first arm onto the man with the ball is a fist in his jersey, the rest of him still held; the second gets him off", () => {
  // one arm fought free of the blocker's hands once freed the whole of him: off the block and
  // into a full tackle or a sack, about every other try in the reach of his arm. One arm is a
  // fist on the man while the block holds the rest of him: a back running by tears out of it or
  // out of his reach, and it takes the other arm fought free too to get off the block
  const found = [];
  for (const seed of seeds('onearm', 16)) {
    const e = snap(seed, 'gun-doubles-te--inside-zone', 'over--cover-1'),
      s = e.s;
    if (
      !until(
        e,
        (st) =>
          e.carrier() >= 0 &&
          st.players[e.carrier()].position === 'RB' &&
          e.runner() === e.carrier(),
      )
    )
      continue;
    const d = s.players.find((p) => p.side === 1 && e.blockOf(p) && !p.down);
    if (d) found.push({ e, d, c: s.players[e.carrier()] });
    if (found.length) break;
  }
  assert.ok(found.length, 'a back with the ball and a man in a block');
  const { e, d, c } = found[0],
    s = e.s,
    blk = e.blockOf(d),
    blockers = blk.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]),
    b = blockers[0],
    l = Math.hypot(d.x - b.x, d.z - b.z) || 1,
    r = d.radius + c.radius + d.arm / 2;
  // the back beside him, square off the line between the two of them: nobody's body between
  Object.assign(c, {
    x: d.x - ((d.z - b.z) / l) * r,
    z: d.z + ((d.x - b.x) / l) * r,
    vx: 0,
    vz: 0,
  });
  assert.ok(e.armRound(d, c, blockers), 'the back in his arm past the man on him');
  Object.assign(d, { cool: 0, shedAt: 0, work: 0 });
  blk.since = s.tick - 600;
  // (he has seen the back run with it: a blocked man's arm goes for a runner only then)
  s.runnerEyes[d.slot] = 0;
  assert.ok(e.runnerSeen(d) === c.slot, 'he sees the back with it');
  e.armWin = () => 1;
  try {
    e.shedTry(blk, d, blockers, c);
    assert.ok(e.blockOf(d), 'one arm free: the block still holds the rest of him');
    assert.equal(d.grabbing, c.slot, 'a fist on the back');
    assert.ok(!s.tackles.some((t) => t.by === d.slot), 'no tackle on one arm');
    // the back stood up in front of him and driving away from him: the fist pulls him back
    const v = 3,
      ux = (c.x - d.x) / Math.hypot(c.x - d.x, c.z - d.z),
      uz = (c.z - d.z) / Math.hypot(c.x - d.x, c.z - d.z);
    Object.assign(c, { vx: ux * v, vz: uz * v });
    const flag = e.flag,
      called = [];
    e.flag = (...a) => called.push(a[1]);
    try {
      e.holdTick();
    } finally {
      e.flag = flag;
    }
    // as any fist pulls, no more than his feet anchor it, against the back's legs
    const held = Math.min(FC.fistGrip(d), d.kg * BD.G * s.field.footing);
    if (held > FC.legDrive(c)) {
      assert.ok(Math.hypot(c.vx, c.vz) < v, 'the fist slows him');
      assert.equal(d.grabbing, c.slot, 'still on him');
    } else assert.equal(d.grabbing, -1, 'his legs tear out of it');
    assert.deepEqual(called, [], 'a hand on the man with the ball is no hold');
    d.grabbing = c.slot;
    d.grabPast = -2;
    // the other arm fought free: off the block and into the tackle
    d.shedAt = 0;
    e.shedTry(blk, d, blockers, c);
    assert.ok(!e.blockOf(d), 'both arms free: off the block');
    assert.equal(d.grabbing, -1);
  } finally {
    delete e.armWin;
  }
  // out of his reach the fist is gone
  const e2 = found[0].e;
  d.grabbing = c.slot;
  d.grabPast = -2;
  Object.assign(c, { x: d.x + 3, z: d.z });
  e2.holdTick();
  assert.equal(d.grabbing, -1, 'torn out of his reach');
});

test('a pitch back leads the man only as far as keeps it going back, and one that goes forward is a forward pass', () => {
  // the back running downhill at the pitch: led to where he will be, it would go forward
  const e = reach(seeds('pitchback'), 'under-center-twins--toss', 'tite--cover-4', (s) =>
      s.players.some((p) => p.move === 'pitch'),
    ),
    s = e.s,
    rb = s.players[s.pitchTo],
    qb = s.players.find((p) => p.move === 'pitch');
  Object.assign(rb, { x: qb.x + s.attack * 0.2, z: qb.z + 3, vx: 8 * s.attack, vz: 0 });
  assert.ok(until(e, (st) => st.ball.state === 'pitch' && !!st.ball.flight));
  const f = s.ball.flight,
    ahead = (RN.arcAt(s.ball, f.arrive)[0] - f.from[0]) * s.attack;
  assert.ok(ahead <= 0 || s.shovel, `${ahead} ${s.shovel}`);
  assert.ok(ahead <= 0, `${ahead}`);
});

test('a man who reads a pump fake as a throw breaks toward where it points, not frozen in place', () => {
  const e = reach(
      seeds('pump'),
      'gun-doubles--four-verts',
      'over--cover-3-match',
      (s) => s.snap >= 0 && s.tick > s.snap + 40,
    ),
    s = e.s,
    qb = s.players[s.qbSlot],
    at = s.players.find((p) => p.side === 0 && p.does?.do === 'route');
  // every man in coverage made to look at the passer, with his ball skills slow to see the ball
  for (const d of s.players)
    if (d.side === 1 && d.cover?.kind !== 'rush') d.facing = Math.atan2(qb.z - d.z, qb.x - d.x);
  qb.move = 'idle';
  qb.cool = s.tick;
  e.pumpFake(qb, at);
  const fooled = s.players.filter((d) => d.side === 1 && d.freeze > s.tick),
    was = new Map(fooled.map((d) => [d.slot, [d.vx, d.vz]]));
  assert.ok(fooled.length > 0);
  for (let k = 0; k < 6; k++) e.step([]);
  // the way his feet are taking him changes toward the spot the pump sold
  let seen = 0;
  for (const d of fooled) {
    if (d.freeze <= s.tick || e.blockOf(d) || d.down) continue;
    // (toward it from the way he was going: the change from his run then to a run at the spot,
    // his backpedal or drop braked as he turns to it)
    const [vx, vz] = was.get(d.slot),
      u = Math.atan2(d.biteZ - d.z, d.biteX - d.x),
      to = Math.atan2(d.top * Math.sin(u) - vz, d.top * Math.cos(u) - vx),
      push = Math.atan2(d.vz - vz, d.vx - vx);
    assert.ok(Math.hypot(d.vx - vx, d.vz - vz) > 0.3, `${d.slot} barely moved`);
    assert.ok(angle(to, push) < 1, `${d.slot} ${angle(to, push)}`);
    seen++;
  }
  assert.ok(seen > 0);
});

test('on fourth down a fumble a teammate of the fumbler falls on beyond where it came out comes back there', () => {
  const e = reach(seeds('fourth'), 'gun-doubles-te--inside-zone', 'over--cover-1', live),
    s = e.s,
    qb = s.players[s.qbSlot],
    mate = s.players.find((p) => p.side === 0 && p.position === 'OL');
  s.u.down = 4;
  s.fumbler = s.fumbledBy = qb.slot;
  s.looseAt = s.fumbleX = s.los;
  s.ball.holder = -1;
  s.ball.state = 'loose';
  Object.assign(s.ball, { x: s.los + s.attack * 6, y: 0.12, z: 0 });
  Object.assign(mate, { x: s.ball.x, z: 0 });
  e.fellOn(mate);
  assert.equal(s.endX, s.los);
  assert.equal(s.why, 'recovery');
});

test('what a chaser is on a tick is worked out once, for every spot of every way the back weighs', () => {
  // the free blockers coming for him and whether his back is turned don't depend on the spot:
  // the ways' inner loop only races each spot
  const e = reach(seeds('chase'), 'gun-doubles-te--inside-zone', 'over--cover-1', (s) => e0(s)),
    s = e.s,
    by = s.players[e.carrier()],
    d = s.players.find((p) => p.side === 1 && !p.down);
  const a = e.chaseOf(d, by);
  e.gets(d, by, by.x + 3, by.z, 10);
  e.gets(d, by, by.x + 6, by.z + 2, 10);
  assert.equal(e.chaseOf(d, by), a);
  e.step([]);
  assert.notEqual(e.chaseOf(d, by), a);
  function e0(st) {
    return st.snap >= 0 && st.ball.holder >= 0 && st.players[st.ball.holder].position === 'RB';
  }
});

test("how far round the blocker a rush move takes a man is his footwork in the move's time, round the two bodies", () => {
  const e = snap('gain', 'gun-doubles--four-verts'),
    d = e.s.players.find((p) => p.position === 'DL'),
    b = e.s.players.find((p) => p.position === 'OL'),
    o = {
      tried: 0,
      set: true,
      bv: 0,
      rv: 0,
      onEdge: true,
      inside: false,
      rPad: 1,
      bPad: 1,
      grip: GRIP,
    };
  assert.equal(FC.rushGain('bull', d, b, o), 0);
  // a speed rush that wins the race is at the spot behind the tackle: by him
  assert.ok(FC.rushGain('speed', d, b, o) >= Math.PI / 3);
  for (const m of ['club', 'rip', 'swim', 'spin']) {
    const g = FC.rushGain(m, d, b, o),
      t = FC.rushRace(m, d, b, o).move,
      a = m === 'spin' ? d.plant : d.accel;
    assert.ok(Math.abs(g - (0.5 * a * t * t) / (d.radius + b.radius)) < 0.1 * g + 1e-9, m);
  }
  // round bigger bodies the same step is less of the way round
  const wide = { ...b, radius: b.radius * 1.3 };
  assert.ok(FC.rushGain('club', d, wide, o) < FC.rushGain('club', d, b, o));
});

test('a place kick goes up off the foot as true as the needle stopped: dead centre is the same kick every time', () => {
  // the needle is his one swing, off its height as far as off its line: stopped in the middle,
  // no seed's luck sends it up steeper or lower
  const flights = [];
  for (const seed of ['true0', 'true1', 'true2', 'true3', 'true4', 'true5']) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('field-goal', seed, { people: ['Home'] }));
    let from = null;
    for (let n = 0; n < 2000 && !e.result; n++) {
      const s = e.s,
        m = s.meter,
        cmd = m && m.stage === 'aim' ? F.presnap('strike', (11 << 4) | 8) : 0;
      e.step([{ tick: s.tick + 1, side: 'Home', sx: 0, sz: 0, held: 0, pick: -1, cmd }]);
      const k = e.s.kick;
      if (k && k.at >= 0 && !from) from = { t: k.at, x: k.from };
      if (from && e.s.tick === from.t + 30) {
        const b = e.s.ball;
        flights.push([b.x - from.x, b.y, b.z]);
        break;
      }
    }
  }
  assert.equal(flights.length, 6);
  for (const f of flights)
    for (let i = 0; i < 3; i++)
      assert.ok(Math.abs(f[i] - flights[0][i]) < 0.02, JSON.stringify(flights));
});

// ---- loop 88

test('a staff kicks onside only when it is behind late, never early or ahead', () => {
  // a fresh match each time: a staff works its odds out once a snap
  const call = (quarter, clock, home, away) => {
    const m = match('onside-dire');
    Object.assign(m, { phase: 'kickoff', kickTeam: m.away, possession: m.away });
    Object.assign(m, { quarter, clock, homeScore: home, awayScore: away });
    return FB.liveStaffOffense(m, 'a');
  };
  for (const [q, c, h, a] of [
    [1, 734, 3, 0],
    [1, 600, 10, 0],
    [2, 300, 17, 10],
    [3, 470, 25, 20],
    [4, 600, 21, 14],
    [4, 60, 14, 21],
  ])
    assert.ok(!call(q, c, h, a).startsWith('onside'), `Q${q} ${c} ${h}-${a}`);
  // behind by a score with a minute left, a deep kick gives the clock away: onside
  assert.ok(call(4, 60, 21, 14).startsWith('onside'));
});

test("a blocker's hands hold a pass rusher only on his chest: round him past it, the punch lands on his side", () => {
  const e = reach(
      seeds('chest'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) =>
        s.snap >= 0 &&
        s.tick - s.snap >= 45 &&
        s.blocks.some((x) => x.members.some((m) => s.players[m.slot].position === 'DL')),
    ),
    s = e.s,
    d = s.players.find((p) => p.position === 'DL' && e.blockOf(p)),
    en = e.blockOf(d),
    first = en.members.find((m) => m.side === 0),
    b = s.players[first.slot],
    edge = Math.atan2(d.radius, b.radius + d.radius);
  d.work = d.work || 1;
  d.surgeUntil = -1;
  // square on him, the hands come back inside as the punch races decide; round past his chest
  // they can't
  d.around = edge + 0.15;
  e.resetHands(en);
  assert.equal(first.lev.inside, false);
  // and with no hands on his chest the blocker's feet alone can't square him back: he gains
  const was = d.around;
  b.grabbing = -1;
  e.rep(en, d);
  assert.ok(d.around > was, `${was} -> ${d.around}`);
});

test('a defender with his eyes on the passer sees the arm come forward: his break on the ball runs from the windup', () => {
  const e = snap('windup', 'gun-doubles--four-verts', 'over--cover-3-sky'),
    s = e.s,
    qb = e.qb(),
    d = s.players.find((p) => p.side === 1 && p.position === 'LB');
  d.facing = Math.atan2(qb.z - d.z, qb.x - d.x);
  const on = e.ballDelay(d, qb);
  // the windup takes longer than his reaction: the ball out, he is going for it sooner than a
  // bare reaction after it
  assert.ok(on < d.react, `${on} ticks after the release`);
  d.facing += Math.PI;
  assert.ok(e.ballDelay(d, qb) > on, 'eyes off him, he has the release to wait for');
});

test('a cover man plays where his eyes have the man by now, with no second lead, and a press corner never steps up into him', () => {
  const e = reach(
      seeds('press'),
      'gun-doubles--four-verts',
      'over--cover-1-press',
      (s) => s.snap >= 0 && s.tick - s.snap >= 6,
    ),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.cover?.kind === 'man'),
    r = s.players[d.cover.on],
    real = e.see.bind(e),
    goWith = e.goWith;
  const target = (vz) => {
    let got = null;
    e.see = (p, o) => {
      const v = { ...real(p, o) };
      if (o === r) {
        v.vx = 4 * s.attack;
        v.vz = vz;
      }
      return v;
    };
    e.goWith = (p, x, z) => (got = [x, z]);
    try {
      e.shadow(d, r, 'press', 'over', d.cover.depth, null);
    } finally {
      e.see = real;
      e.goWith = goWith;
    }
    return got;
  };
  const still = target(0),
    across = target(4 * s.across);
  // the man going across doesn't move the spot again by a reaction's worth of his run (his
  // break's ground across his way, the leverage, shifts a little with where he is going)
  const lead = (4 * d.react) / 60;
  assert.ok(Math.abs(across[1] - still[1]) < lead / 4, `${still[1]} -> ${across[1]}, lead ${lead}`);
  // the press man's spot is no nearer the line than the receiver as he sees him
  const seen = real(d, r);
  assert.ok((still[0] - seen.x) * s.attack >= -0.05, `${still[0]} vs ${seen.x}`);
});

test('a carrier stopped in a pile tips the way the men on him take him, not only the way he was going', () => {
  const e = snap('tip', 'gun-doubles-te--inside-zone'),
    s = e.s,
    c = s.players.find((p) => p.side === 0 && p.position === 'RB'),
    t = s.players.find((p) => p.side === 1 && p.position === 'LB'),
    g = s.attack * e.goal();
  Object.assign(c, { vx: 0, vz: 0 });
  // a man wrapped low round his legs in front of him, on the ground hanging on: he goes down
  // over him, on toward the goal
  Object.assign(t, { x: c.x + g * 0.8, z: c.z, down: true });
  s.pile = {
    members: [
      { slot: c.slot, side: c.side },
      { slot: t.slot, side: t.side, wrap: 1, drive: 0, goal: [c.x - g * 3, c.z] },
    ],
  };
  assert.ok(e.tipOf(c)[0] * g > 0, 'over the man hanging on in front');
  // the same man on his feet driving him back: back the way he drives
  t.down = false;
  s.pile.members[1].drive = 1;
  assert.ok(e.tipOf(c)[0] * g < 0, 'back the way the man drives him');
  s.pile = null;
});

test("the passer's picture of the defenders is drawn into men kept on the engine, not new ones every tick", () => {
  const e = reach(seeds('menpool'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    qb = e.qb(),
    view = (d) => e.eyes(qb, d),
    a = e.menFor(qb, view, 0, 0, 0.2, 0).slice();
  e.step([]);
  const b = e.menFor(qb, view, 0, 0, 0.2, 0);
  assert.ok(a.length > 0 && b.length > 0);
  assert.equal(b[0], a[0], 'the same man kept, drawn over');
  assert.equal(b[0].from.length, 0, 'his break spots cleared for the new picture');
  void s;
});

test('a quick pitch goes back to the man, kept behind him by all but the rarest stray of the toss', () => {
  const e = new FE.FootballLive();
  e.start(
    S.sampleSnap('pb17', { offensePlay: 'gun-trey--quick-pitch', defensePlay: 'dime--cover-2' }),
  );
  let thrown = false,
    pitched = false;
  until(e, () => {
    if (e.events.some((v) => v.t === 'throw')) thrown = true;
    if (e.events.some((v) => v.t === 'pitch')) pitched = true;
    return thrown || pitched;
  });
  assert.ok(pitched && !thrown, 'a pitch, not a forward pass');
});

test("a bull rush counts the rusher's hands inside, and one that wins drives the blocker back on his heels till his feet are back", () => {
  const e = snap('r1', 'gun-doubles--four-verts', 'over--cover-1'),
    s = e.s,
    d = s.players.find((p) => p.side === 1 && p.position === 'DL'),
    b = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    spot = (inside) => ({
      tried: 0,
      set: true,
      bv: 0,
      rv: 0,
      onEdge: false,
      inside,
      rPad: 0.53,
      bPad: 0.56,
      grip: GRIP,
    });
  // the blocker's hands outside, the rusher's are in: his drive gets them
  assert.ok(
    FC.rushRace('bull', d, b, spot(false)).move > FC.rushRace('bull', d, b, spot(true)).move * 1.1,
  );
  const played = snap('r1', 'gun-doubles--four-verts', 'over--cover-1'),
    ps = played.s;
  assert.ok(
    until(
      played,
      (st) =>
        st.snap >= 0 &&
        st.blocks.some(
          (k) =>
            k.members.length === 2 && k.members.some((m) => st.players[m.slot].position === 'DL'),
        ),
    ),
    'a lineman on a rusher',
  );
  const blk = ps.blocks.find(
      (k) => k.members.length === 2 && k.members.some((m) => ps.players[m.slot].position === 'DL'),
    ),
    rd = ps.players[blk.members.find((m) => m.side === 1).slot],
    rb = ps.players[blk.members.find((m) => m.side === 0).slot];
  // a bull that wins the roll: on his heels over the strike and his reaction, nothing to anchor
  // with in the block (`setFeet`), the man driving him back a step, and set again once his feet
  // are back
  assert.ok(rd);
  played.bullStrike([rb], ps.tick, 6);
  assert.equal(rb.heels, ps.tick + 6 + Math.ceil(rb.react / BD.freshness(rb)), 'on his heels');
  const mine = blk.members.find((m) => m.slot === rb.slot),
    heels = rb.heels;
  played.setFeet(mine, rb, ps.tick);
  assert.equal(mine.anchor, false, 'no anchor on his heels');
  assert.equal(played.anchored(rb), false, "a bull's strike finds him unset");
  played.setFeet(mine, rb, heels);
  assert.equal(mine.anchor, true, 'his feet back: anchored');
});

// ---- loop 89

test("a man of the other side is read on his real ratings, his pace and burst off only by the reader's awareness, nothing kept from snaps before; the passer weighs his own disguise", () => {
  // (the maintainer: give the AI the answer; a read's error is a margin from awareness, never a usual
  // man's picture or the fastest a man has shown today)
  const setup = S.sampleSnap(
    'r1',
    { offensePlay: 'gun-doubles--four-verts', defensePlay: 'over--cover-1' },
    [78, 78],
  );
  assert.ok(!('levels' in setup) && !('shown' in setup), 'no usual level, no speed shown');
  const e = new FE.FootballLive();
  e.start(setup);
  const s = e.s,
    qb = s.players[s.qbSlot],
    d = s.players.find((p) => p.side === 1 && p.position === 'S');
  until(e, (s) => s.snap >= 0 && s.tick > s.snap + 30);
  assert.ok(!('fastest' in s) && !('levels' in s));
  const k = e.known(qb, d);
  assert.equal(k.skill, d.skill, 'his real skills');
  assert.equal(k.react, d.react, 'his real reaction');
  for (const f of ['turn', 'plant', 'backpedal', 'power', 'steady'])
    assert.equal(k[f], d[f], `his real ${f}`);
  assert.ok(Math.abs(k.top - d.top * (1 + qb.sizeBias)) < 1e-9, 'his top, by the reader');
  assert.ok(Math.abs(k.accel - d.accel * (1 + qb.sizeBias)) < 1e-9, 'his burst, by the reader');
  // the margin is the reader's awareness: a surer reader is off by less
  assert.ok(FC.sizeSpread(95) < FC.sizeSpread(50));
  const src = engineSource();
  assert.ok(!/seenSkillsOf|looksOf|shownToday|watchPaces|s\.fastest|s\.levels/.test(src));
  until(e, () => false);
  assert.ok(!('shown' in (e.result ?? {})), 'nothing kept for the snaps after');
  // the beat a defender takes to pick the ball up off the arm runs against the passer's own
  // disguise, which he knows, in his picture of the man as in the man's own
  const at = (reading) => {
    qb.skill.reading = reading;
    return e.ballDelay(d, qb);
  };
  assert.ok(at(99) > at(1));
});

test("the passer weighs a man's turn to catch it in the lane by the man as he has him sized up, not his true speed", () => {
  const e = snap('r1', 'gun-doubles--four-verts', 'over--cover-1');
  until(e, (s) => s.snap >= 0 && s.tick > s.snap + 60);
  const s = e.s,
    qb = s.players[s.qbSlot];
  let rows = 0,
    off = 0;
  for (const r of s.players.filter((p) => p.side === 0 && p.does?.do === 'route')) {
    const w = e.windowFor(qb, r, (d) => e.eyes(qb, d), 'bullet');
    for (const n of w.near) {
      rows++;
      assert.ok(Number.isFinite(n.legs) && Number.isFinite(n.turn), 'his sized-up speed and turn');
      if (n.legs !== BD.topOf(n.d)) off++;
    }
  }
  assert.ok(rows > 0, 'some man near a throw');
  assert.ok(off > 0, 'pictured at the speed the passer has him at, not his own');
});

test('a staff two scores down late hurries: the clock it feels is a share of the chance it has left', () => {
  const m = match('hurry');
  Object.assign(m, { quarter: 4, clockRunning: true, down: 1, distance: 10, clock: 267, spot: 30 });
  const s = m.possession,
    o = s === m.home ? m.away : m.home;
  m[s === m.home ? 'homeScore' : 'awayScore'] = 0;
  m[s === m.home ? 'awayScore' : 'homeScore'] = 10;
  m.timeouts[s] = m.timeouts[o] = 3;
  assert.ok(FB.staffRunoff(m, s) <= 24, `runoff ${FB.staffRunoff(m, s)}`);
  assert.equal(FB.staffClockWant(m, s), 1);
});

test('on its last drive a staff far behind goes for it on fourth down rather than punt the game away', () => {
  const m = match('last4');
  Object.assign(m, { quarter: 4, clockRunning: false, down: 4, distance: 5, clock: 240, spot: 40 });
  const s = m.possession,
    o = s === m.home ? m.away : m.home;
  m[s === m.home ? 'homeScore' : 'awayScore'] = 7;
  m[s === m.home ? 'awayScore' : 'homeScore'] = 17;
  m.timeouts[s] = m.timeouts[o] = 0;
  const call = FB.liveStaffOffense(m, 'a');
  assert.ok(call !== 'punt' && call !== 'field-goal', `called ${call}`);
});

test('a punter lays the punt as far as his coverage gets to it as it comes down, and a deep kickoff the same', () => {
  for (const kind of ['punt', 'kickoff']) {
    const e = new FE.FootballLive();
    e.start(
      S.sampleKick(
        kind,
        'lay',
        kind === 'punt' ? { offensePlay: 'punt', defensePlay: 'punt-safe' } : {},
        [78, 78],
      ),
    );
    const s = e.s,
      cover = s.players.filter(
        (p) => p.side === 0 && p.slot !== s.kick.by && (kind !== 'punt' || p.does?.do === 'cover'),
      );
    assert.ok(cover.length > 0);
    assert.equal(s.kick.angle, e.launchAngle());
    // (a kickoff short of the end zone: one into it is a touchback whoever covers it)
    if (kind === 'kickoff') s.players[s.kick.by].skill.kickPower = 20;
    // his coverage far behind him: he hangs it as high as he can; already down the field where
    // it comes down: as low and long as he can
    const at = (down) => {
      for (const c of cover) c.x = s.los + s.attack * down;
      return e.layAngle();
    };
    const back = at(-15),
      deep = at(60);
    assert.ok(deep < back, `${kind}: coverage down the field ${deep}, coverage back ${back}`);
  }
});

test('a defense answers a set with no receiver with its heavy front anywhere on the field, not only at the goal line', () => {
  const m = match('heavy');
  Object.assign(m, { quarter: 2, down: 2, distance: 10, clock: 500, spot: 50 });
  let heavy = 0;
  for (let i = 0; i < 6; i++) {
    const call = FB.liveStaffDefense(m, 'goal-line--qb-sneak', `h${i}`);
    if (/^(goal-line|six-two)--/.test(call)) heavy++;
  }
  assert.equal(heavy, 6);
});

test('a passer weighs a pump fake as he takes his picture of the throw, a look at a time, not every tick', () => {
  // (as many snaps as it takes to see him weigh one: a passer who throws on his first look
  // weighs none)
  let asks = 0,
    stale = 0;
  for (const seed of seeds('pumplook', 16)) {
    if (asks > 0) break;
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-3-match');
    if (!until(e, (s) => s.snap >= 0 && s.tick > s.snap + 10)) continue;
    const s = e.s,
      weigh = e.pumpAt.bind(e);
    e.pumpAt = (qb, r) => {
      asks++;
      if (s.eyedAt[r.slot] !== s.tick) stale++;
      return weigh(qb, r);
    };
    // (the whole dropback, till the ball is out of his hands)
    const his = () =>
      s.ball.state === 'snap' || (s.ball.state === 'held' && s.ball.holder === s.qbSlot);
    for (let k = 0; k < 150 && his(); k++) e.step([]);
  }
  assert.ok(asks > 0, 'the passer weighed a pump');
  assert.equal(stale, 0, `${stale} of ${asks} weighed off a look`);
});

test('on the last snap of a game it cannot win any more a staff still throws for the end zone, not a run off the sheet', () => {
  // in a passer's reach of the end zone the throw there; past it the laterals (his reach: his
  // arm's farthest through the air on the one law, less the Hail Mary's drop, about 55 yards
  // from the goal for this passer)
  for (const [spot, last] of [
    [48, 'hail-mary'],
    [60, 'hail-mary'],
    [20, 'hook-lateral'],
  ]) {
    const m = match('nowin');
    Object.assign(m, { quarter: 4, clockRunning: false, down: 1, distance: 10, clock: 1, spot });
    const s = m.possession;
    m[s === m.home ? 'homeScore' : 'awayScore'] = 0;
    m[s === m.home ? 'awayScore' : 'homeScore'] = 10;
    for (const luck of ['a', 'b', 'c']) {
      const call = FB.liveStaffOffense(m, luck);
      assert.ok(call.endsWith(`--${last}`), `at ${spot}: ${call}`);
    }
  }
});

test("a man in a block gets an arm onto the ball carrier or the passer only round the blocker's body, never through it", () => {
  const P = FE.FootballLive.prototype,
    armWin = P.armWin;
  P.armWin = () => 1;
  try {
    for (const [play, call, onto] of [
      ['gun-doubles-te--inside-zone', 'over--cover-1', 'carrier'],
      ['gun-doubles--four-verts', 'over--cover-1', 'passer'],
    ]) {
      let tried = 0;
      for (const seed of seeds(`armround-${onto}`, 8)) {
        const e = snap(seed, play, call),
          s = e.s;
        const held = (st) =>
          st.blocks.some(
            (b) =>
              b.members.length === 2 &&
              b.members.some((m) => m.side === 1) &&
              st.tick - b.since > 40 &&
              !e.person(st.players[b.members.find((m) => m.side === 1).slot]),
          );
        const ready = (st) =>
          held(st) && (onto === 'passer' ? st.ball.holder === st.qbSlot : e.carrier() >= 0);
        if (!until(e, ready)) continue;
        const blk = s.blocks.find(
            (b) =>
              b.members.length === 2 &&
              b.members.some((m) => m.side === 1) &&
              s.tick - b.since > 40 &&
              !e.person(s.players[b.members.find((m) => m.side === 1).slot]),
          ),
          d = s.players[blk.members.find((m) => m.side === 1).slot],
          b = s.players[blk.members.find((m) => m.side === 0).slot],
          c = onto === 'passer' ? e.qb() : s.players[e.carrier()];
        if (c === b) continue;
        const ux = (b.x - d.x) / Math.hypot(b.x - d.x, b.z - d.z),
          uz = (b.z - d.z) / Math.hypot(b.x - d.x, b.z - d.z),
          at = d.radius + c.radius + d.arm * 0.6,
          tryIt = () => {
            d.cool = d.shedAt = d.surgeUntil = 0;
            // (his hands inside on the man: by him is not off him, only an arm fought free is)
            blk.members.find((m) => m.slot === b.slot).lev.inside = true;
            if (onto === 'passer') e.rushTry(blk, d, [b]);
            else e.shedTry(blk, d, [b], c);
          };
        // the man right behind the blocker, inside the arm's length: the blocker's body is in the way
        Object.assign(c, { x: d.x + ux * at, z: d.z + uz * at, vx: 0, vz: 0 });
        tryIt();
        assert.ok(
          e.blockOf(d) && d.grabbing !== c.slot,
          `${onto}: an arm through the blocker's body`,
        );
        // the same length off his shoulder (the side short of him, not a ball already gone by
        // him up the field): round him, the arm lands
        const side = -uz * s.attack > 0 ? -1 : 1;
        Object.assign(c, { x: d.x - side * uz * at, z: d.z + side * ux * at });
        tryIt();
        // the first arm round him is a fist in his jersey, the rest of him still held; the second
        // gets him off the block
        assert.ok(
          e.blockOf(d) && d.grabbing === c.slot,
          `${onto}: no arm round the blocker off his shoulder`,
        );
        tryIt();
        // (unless the blocker's hand catches his jersey as he comes off, `offBlock`: then he is
        // held, his fist still on the man)
        const grabbed = b.grabbing === d.slot;
        assert.ok(
          grabbed ? e.blockOf(d) && d.grabbing === c.slot : !e.blockOf(d),
          `${onto}: the second arm round the blocker doesn't get him off (blocker grabbing him ${grabbed}, his fist on ${d.grabbing})`,
        );
        tried++;
        break;
      }
      assert.ok(tried > 0, `${onto}: no block found`);
    }
  } finally {
    P.armWin = armWin;
  }
});

test('a side up three scores in the last minute, the game decided, runs the ball and the clock', () => {
  const m = match('wonalready');
  Object.assign(m, { quarter: 4, clockRunning: true, down: 1, distance: 10, clock: 46, spot: 73 });
  const s = m.possession,
    o = s === m.home ? m.away : m.home;
  m[s === m.home ? 'homeScore' : 'awayScore'] = 27;
  m[s === m.home ? 'awayScore' : 'homeScore'] = 10;
  m.timeouts[s] = m.timeouts[o] = 3;
  for (const luck of ['a', 'b', 'c', 'd', 'e', 'f']) {
    const call = FB.liveStaffOffense(m, luck),
      play = PB.playOf(call);
    assert.ok(call === 'kneel' || play?.kind === 'run', `called ${call}`);
  }
});

test('a staff keeps its starters in, quarterback too, until the side behind can no longer score enough on the drives it has left', () => {
  const qbOf = (m, school) =>
    FB.liveLineup(m, school, [{ spot: 'QB', position: 'QB' }], () => 0)[0].athlete.id;
  const at = (quarter, clock, home, away, theirs = 3) => {
    const m = match('bench');
    Object.assign(m, { quarter, clock, homeScore: home, awayScore: away });
    // the day so far: the side ahead has scored on half its drives, the other on one in six
    const drives = 6;
    let h = 0,
      a = 0;
    m.events = [];
    for (let i = 0; i < drives; i++) {
      if (h < home) h = Math.min(home, h + 7);
      m.events.push({ offense: m.home, homeScore: h, awayScore: a });
      if (a < away) a = Math.min(away, a + theirs);
      m.events.push({ offense: m.away, homeScore: h, awayScore: a });
    }
    m.possessions = { [m.home]: drives, [m.away]: drives };
    return m;
  };
  // level at the half's end: the starters
  const even = at(2, 118, 3, 3),
    starters = { home: qbOf(even, even.home), away: qbOf(even, even.away) };
  // eighteen down with the second half still to come, or with a quarter and a half left:
  // either side's starter plays on
  for (const [q, c] of [
    [2, 118],
    [3, 146],
  ]) {
    const early = at(q, c, 21, 3);
    assert.equal(
      qbOf(early, early.home),
      starters.home,
      `Q${q}: the side ahead benched its quarterback`,
    );
    assert.equal(
      qbOf(early, early.away),
      starters.away,
      `Q${q}: the side behind benched its quarterback`,
    );
  }
  // before the fourth quarter nobody benches, however big the lead
  const third = at(3, 60, 45, 3);
  assert.equal(qbOf(third, third.home), starters.home, 'Q3: a big lead benched its quarterback');
  // two scores down with two minutes left against a side that has scored touchdowns all day,
  // still playing for it (a score, the onside kick, a score): both keep their starters in
  const close = at(4, 118, 39, 27, 7);
  assert.equal(qbOf(close, close.home), starters.home, 'two scores up: the leader benched');
  assert.equal(qbOf(close, close.away), starters.away, 'two scores down: the comeback benched');
  // four scores down with two minutes to play: it is over, and both sides' reserves go in
  const late = at(4, 120, 31, 3);
  assert.notEqual(qbOf(late, late.home), starters.home);
  assert.notEqual(qbOf(late, late.away), starters.away);
  // twelve down with two minutes left, driving: the clock running out during the drive does not
  // pull the quarterback off the field before fourth down; the bench empties between series
  const drive = at(4, 118, 72, 60, 7);
  drive.possession = drive.away;
  assert.equal(qbOf(drive, drive.away), starters.away, 'two minutes left: the comeback benched');
  // (as the drive began, both staffs sent out the unit the game called for then)
  drive.bench = 0;
  const was = at(4, 20, 72, 60, 7);
  was.possession = was.away;
  assert.notEqual(qbOf(was, was.away), starters.away, 'twenty seconds left from a drive start');
  drive.clock = 20;
  assert.equal(qbOf(drive, drive.away), starters.away, 'the quarterback came off mid-drive');
  // picked off: the next series begins, and the bench empties
  const offense = drive.away,
    defense = drive.home;
  Object.assign(drive, { clockRunning: false, down: 1, distance: 10, spot: 40 });
  FB.applyLive(
    drive,
    'scrimmage',
    {
      credits: [],
      quarter: 4,
      clock: 20,
      offense,
      defense,
      spot: 40,
      down: 1,
      distance: 10,
      type: 'interception',
      gain: 0,
      text: 'Picked off.',
      homeScore: drive.homeScore,
      awayScore: drive.awayScore,
      afterSpot: 50,
      afterDown: 1,
      afterDistance: 10,
      afterPossession: defense,
    },
    { seconds: 5, clock: 'snap', used: 0 },
  );
  assert.equal(drive.possession, defense);
  assert.notEqual(qbOf(drive, drive.away), starters.away, 'the next series kept the starter');
});

test('two scores down late, a staff counts the drives it gets by hurrying and goes for it on fourth down instead of punting', () => {
  // a usual day: twelve drives each, the side ahead scoring a touchdown on half of them
  const at = (clock, lead, spot = 40, distance = 5) => {
    const m = match('late4');
    Object.assign(m, { quarter: 4, clock, homeScore: 20 + lead, awayScore: 20 });
    m.events = [];
    let h = 0;
    for (let i = 0; i < 12; i++) {
      if (i % 2 === 0 && h < 20 + lead) h = Math.min(20 + lead, h + 7);
      m.events.push({ offense: m.home, homeScore: h, awayScore: Math.min(20, i * 2) });
      m.events.push({ offense: m.away, homeScore: h, awayScore: Math.min(20, i * 2 + 2) });
    }
    m.possessions = { [m.home]: 12, [m.away]: 12 };
    Object.assign(m, { possession: m.away, down: 4, distance, spot, clockRunning: true });
    m.timeouts[m.home] = 3;
    m.timeouts[m.away] = 2;
    return FB.liveStaffOffense(m, 'a');
  };
  // ten or more down with under three minutes left: a punt hands the clock to the side ahead
  for (const [clock, lead] of [
    [100, 10],
    [150, 10],
    // (two touchdowns down; three scores down too, `behind late, a staff plays every snap to
    // score however far behind it is`)
    [100, 14],
    [100, 21],
  ])
    assert.notEqual(at(clock, lead), 'punt', `${clock}s, ${lead} down: punted`);
  // a score down with eight minutes left, or ahead late: the punt
  assert.equal(at(480, 3), 'punt', 'a score down with eight minutes left went for it');
  assert.equal(at(180, -10), 'punt', 'ten up with three minutes left went for it');
});

test("a screen's line takes its men on before it lets them go, not at the snap", () => {
  for (const [play, call] of [
    ['split-backs--te-throwback', 'tite--cover-9'],
    ['gun-doubles--rb-screen', 'over--cover-1'],
  ]) {
    const e = snap(`screenline-${play}`, play, call),
      s = e.s;
    let blocked = false;
    for (let k = 0; k < 6000 && !e.result && s.screenGo < 0; k++) {
      e.step([]);
      blocked ||= s.players.some(
        (o) => o.side === s.poss && o.does?.rule === 'screen-set' && e.engaged(o) >= 0,
      );
    }
    assert.ok(
      s.snap >= 0 && s.screenGo > s.snap,
      `${play}: let go at the snap (${s.screenGo} v ${s.snap})`,
    );
    assert.ok(blocked, `${play}: the line never took a man on`);
  }
});

test('a hold still on when the whistle blows is a foul of the play, not a dead-ball foul after it', () => {
  const e = reach(seeds('whistlehold'), 'gun-doubles--four-verts', 'over--cover-1', (s) =>
      s.blocks.some((b) => b.members.some((m) => m.side === 1)),
    ),
    s = e.s,
    blk = s.blocks.find((b) => b.members.some((m) => m.side === 1)),
    d = s.players[blk.members.find((m) => m.side === 1).slot],
    b = s.players[blk.members.find((m) => m.side === 0).slot],
    sees = e.seesOn;
  // a grab on the man all through the play, as plain as a hold gets, let go at the whistle
  Object.assign(b, { grabbing: d.slot, grabPast: s.tick, grabPull: 1e6 });
  s.phase = 'whistle';
  e.seesOn = () => true;
  try {
    e.holdLook(b);
  } finally {
    e.seesOn = sees;
  }
  const f = s.fouls.find((x) => x.foul === 'holding' && x.slot === b.slot);
  assert.ok(f, 'no hold flagged');
  assert.equal(f.dead, false);
});

test('a blocker beaten inside on the hands works his own back inside on his punch, not only after a move', () => {
  // (one on one in his rush, square on his chest: a man already round him takes the punch on his
  // side, `onChest`)
  const square = (st, b) => {
      if (b.members.length !== 2) return false;
      const dm = b.members.find((m) => m.side === 1),
        bm = b.members.find((m) => m.side === 0);
      if (!dm || !bm) return false;
      const d = st.players[dm.slot],
        b0 = st.players[bm.slot];
      return d.work !== 0 && d.around < Math.atan2(d.radius, b0.radius + d.radius);
    },
    e = reach(seeds('rehands'), 'gun-doubles--four-verts', 'over--cover-1', (s) =>
      s.blocks.some((b) => square(s, b)),
    ),
    s = e.s,
    blk = s.blocks.find((b) => square(s, b)),
    dm = blk.members.find((m) => m.side === 1),
    bm = blk.members.find((m) => m.side === 0),
    d = s.players[dm.slot],
    b = s.players[bm.slot],
    first = FC.insideFirst;
  // the rusher inside on him, working no move that would knock the hands off
  dm.lev.inside = true;
  bm.lev.inside = false;
  blk.hands = -1;
  d.cool = Number.MAX_SAFE_INTEGER;
  FC.insideFirst = () => true;
  try {
    const by = s.tick + Math.ceil(e.rehand(b) / (1 / 60)) + 2;
    while (s.tick < by && e.blockOf(d) === blk && !e.result) e.step([]);
  } finally {
    FC.insideFirst = first;
  }
  assert.ok(e.blockOf(d) === blk, 'the block ended');
  assert.equal(bm.lev.inside, true, 'his hands never went back inside');
});

test('a staff calls its heavy short-yardage sets and the sneak only for a yard or two or at the goal line', () => {
  const plays = require(path.resolve(dir, 'plays/index.js')).OFFENSE_PLAYS,
    m = match('shortsets');
  Object.assign(m, { quarter: 2, clock: 600, clockRunning: true });
  for (const [side, down, distance, spot] of [
    [m.home, 1, 10, 32],
    [m.home, 3, 9, 50],
    [m.away, 1, 10, 32],
    [m.away, 3, 9, 50],
    [m.away, 2, 7, 70],
  ]) {
    Object.assign(m, { possession: side, down, distance, spot });
    for (let i = 0; i < 40; i++) {
      const call = FB.liveStaffOffense(m, `s${side}${down}${i}`),
        play = plays.find((x) => x.id === call);
      assert.ok(
        !play || (play.use !== 'short-yardage' && play.concept !== 'qb-sneak'),
        `${down}&${distance} at ${spot}: ${call}`,
      );
    }
  }
});

test('a lineman judges a cut by where his play takes the ball, so he never cuts with a sweep about to leave the box', () => {
  const e = runAt('jetcut', 'gun-doubles--jet-sweep', 'over--cover-1', 1),
    s = e.s,
    p = s.players.find((o) => o.side === 0 && e.ruleOf(o)?.rule === 'cut'),
    c = s.players.find((o) => o.side === 0 && o.does?.do === 'carry');
  assert.ok(p && c && s.ball.holder !== c.slot, 'a cut and a hand-off still to come');
  const t = s.players
    .filter((o) => o.side === 1)
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  // the man square in front of him, in reach
  Object.assign(t, { x: p.x + s.attack * 1.2, z: p.z, facing: Math.atan2(0, -s.attack) });
  const bz = s.ball.z,
    out = Math.sign(c.z - bz) || 1;
  // the sweep's man flying across, about to be out of the box: no cut
  Object.assign(c, { z: bz + out * 4.5, vz: out * 9, vx: 0 });
  assert.equal(e.cutLegal(p, t, true), false);
  // the same man standing by the ball: the cut is there
  Object.assign(c, { z: bz, vz: 0 });
  assert.equal(e.cutLegal(p, t, true), true);
});

test('a read of how soon a man gets somewhere is close to his own stride: turning, crossing, from a stand', () => {
  const e = snap('legs-read', 'gun-doubles--four-verts', 'over--cover-1');
  assert.ok(until(e, live));
  const s = e.s,
    // his legs stepped tick by tick at the point, as the play moves him (`stride`)
    stepped = (b0, x, z) => {
      const b = { ...b0 };
      for (let k = 0; k < 1800; k++) {
        const dx = x - b.x,
          dz = z - b.z,
          d = Math.hypot(dx, dz);
        if (d < 0.05) return k * TICK;
        const [x0, z0] = [b.x, b.z];
        BD.stride(b, (dx / d) * b.top, (dz / d) * b.top, null, s.field);
        // by it within the tick: there as he goes by
        const sx = b.x - x0,
          sz = b.z - z0,
          k1 = Math.min(1, Math.max(0, (dx * sx + dz * sz) / (sx * sx + sz * sz || 1)));
        if (Math.hypot(dx - sx * k1, dz - sz * k1) < 0.05) return (k + k1) * TICK;
      }
      return Infinity;
    },
    wr = s.players.find((p) => p.side === 0 && p.position === 'WR'),
    cases = [
      // standing, the point behind him: the turn and the run
      { vx: 0, vz: 0, facing: 0, x: -25, z: 3 },
      // running across at speed, the point up the field: the plant and the turn up
      { vx: 0, vz: 7, facing: Math.PI / 2, x: 20, z: 0 },
      // on his way at it already
      { vx: 5, vz: 0, facing: 0, x: 15, z: 1 },
    ];
  for (const c of cases) {
    const b = { ...wr, vx: c.vx, vz: c.vz, facing: c.facing },
      [x, z] = [b.x + c.x, b.z + c.z],
      read = BD.timeTo(b, x, z, s.field, false),
      legs = stepped(b, x, z);
    // (given in closed form: near his legs, never them played out)
    assert.ok(
      Math.abs(read - legs) <= 0.1 * legs + 3 * TICK,
      `read ${read.toFixed(3)} v legs ${legs.toFixed(3)}`,
    );
    // the read moves nobody
    assert.equal(b.x, wr.x);
  }
  // a run along a line from a stand: the same step as his stride straight ahead
  const b = { ...wr, vx: 0, vz: 0, facing: 0 },
    line = BD.runTime(b, 20, 0, BD.topOf(b), BD.gripOf(s.field)),
    ahead = stepped(b, b.x + 20, b.z);
  assert.ok(
    Math.abs(line - ahead) <= 0.05 * ahead + 2 * TICK,
    `line ${line.toFixed(3)} v legs ${ahead.toFixed(3)}`,
  );
});

test('a receiver sitting down in his route is pictured where his own legs take him to his spot', () => {
  const e = snap('sit-read', 'gun-doubles--four-verts', 'over--cover-1');
  assert.ok(until(e, live));
  const s = e.s,
    r = s.players.find((p) => p.side === 0 && p.position === 'WR');
  Object.assign(r, { settled: true, vx: 0, vz: 6, facing: Math.PI / 2 });
  s.read = 'pocket';
  const [x, z] = e.ahead(r, 1),
    b = { ...r },
    [sx, sz] = e.sitSpot(r),
    qb = e.qb();
  for (let k = 0; k < 60; k++)
    BD.goTo(b, sx, sz, b.top, Math.atan2(qb.z - b.z, qb.x - b.x), s.field);
  assert.ok(Math.hypot(x - b.x, z - b.z) < 0.05, `pictured ${x},${z} legs ${b.x},${b.z}`);
});

test("a passer's range is his arm's farthest throw through the day's air, at the best angle for it", () => {
  const e = snap('range-read', 'gun-doubles--four-verts', 'over--cover-1');
  assert.ok(until(e, live));
  const qb = e.qb(),
    v = Math.round(e.arm(qb) * 100) / 100,
    air = { ...e.air(FC.SPIRAL), wind: [0, 0, 0] };
  let best = 0;
  // (each angle's throw on the law, read where it comes down to the catch's height)
  for (let th = 0.3; th <= 0.8; th += 0.01) {
    const vel = [v * Math.cos(th), v * Math.sin(th), 0],
      T = RN.airDown(vel, 2 - 1.3, air, FE.GRAVITY);
    best = Math.max(best, RN.airAt([0, 2, 0], vel, air, FE.GRAVITY, T)[0]);
  }
  assert.ok(Math.abs(e.range(qb) - best) < 0.01, `range ${e.range(qb)} v ${best}`);
});

// ---- loop 90 (scramble drill, kept reads)

test('on a broken play the receivers break off to open grass, and the passer sees them run there', () => {
  // (a person snaps it and holds it while the routes go deep: the staff's passer has it out
  // before they get there)
  let e = null;
  for (const seed of seeds('drill', 16)) {
    e = new FE.FootballLive();
    e.start(
      S.sampleSnap(seed, {
        offensePlay: 'gun-doubles--four-verts',
        defensePlay: 'over--cover-1',
        people: ['Home'],
      }),
    );
    const there = (s) =>
      s.snap >= 0 &&
      s.ball.holder === s.qbSlot &&
      s.thrown < s.snap &&
      s.players.some((r) => r.side === s.poss && r.does?.do === 'route' && e2(s, r) > 16);
    let got = false;
    for (let k = 0; k < 6000 && !e.result && !(got = there(e.s)); k++)
      e.step([
        {
          tick: e.now.tick + 1,
          side: 'Home',
          sx: 0,
          sz: 0,
          held: e.now.tick + 1 === 60 ? F.BUTTON.action : 0,
          pick: -1,
        },
      ]);
    if (got) break;
    e = null;
  }
  assert.ok(e, 'no held snap got there');
  const s = e.s,
    qb = s.players[s.qbSlot];
  function e2(st, r) {
    return (r.x - st.los) * st.attack;
  }
  // out of the pocket with it, going one way across the field, as the receivers see him
  s.escaped = true;
  const see = e.see.bind(e);
  let way = 6;
  e.see = (p, o) =>
    o === qb
      ? { x: s.los - 6 * s.attack, z: qb.z, vx: 0, vz: way * s.across, signal: 0 }
      : see(p, o);
  const deep = s.players.find(
      (r) => r.side === s.poss && r.does?.do === 'route' && e.downOf(r) > 16,
    ),
    px = e.downOf(deep),
    pz = e.acrossOf(deep);
  // (a spot he picked on the play broken for him already gives way to this one)
  deep.drill[2] = 0;
  const spot = e.drillTo(deep);
  assert.ok(spot, 'no drill on a broken play');
  const sx = (spot[0] - s.los) * s.attack,
    sz = (spot[1] - s.hash) * s.across;
  // a deep man works back toward his passer, and across the way he is going
  assert.ok(
    Math.abs(sx - Math.max(10, 0.6 * px)) < 1e-6,
    `back to ${sx.toFixed(1)} from ${px.toFixed(1)}`,
  );
  assert.ok(sz > pz, `across to ${sz.toFixed(1)} from ${pz.toFixed(1)}`);
  // the passer's picture of where he will be is his own legs running it (`route`), on a copy
  const c = { ...deep };
  for (let k = 0; k < 30; k++) e.route(c);
  const [ax, az] = e.ahead(deep, 0.5);
  assert.ok(
    Math.hypot(ax - c.x, az - c.z) < 0.01,
    `forecast off by ${Math.hypot(ax - c.x, az - c.z).toFixed(3)}`,
  );
  // the passer turning back the other way: a new spot, across the other way
  way = -6;
  const back = e.drillTo(deep);
  assert.ok((back[1] - s.hash) * s.across < sz, 'the spot stays on the side he left');
  // thrown, or the passer past the line: no drill
  s.thrown = s.tick;
  assert.equal(e.drillTo(deep), null);
});

test('a man’s time to a spot kept from before is the one his legs give now, and new legs are asked anew', () => {
  const e = reach(seeds('legmemo'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    f = s.field,
    p = s.players.find((o) => o.side === 1 && !o.down),
    x = p.x + 9 * s.attack,
    z = p.z + 4;
  const first = BD.timeTo(p, x, z, f),
    again = BD.timeTo(p, x, z, f);
  assert.equal(again, first);
  // the same legs worn down: slower, not the time kept for the fresh ones
  const worn = { ...p, energy: 0.1 },
    slower = BD.timeTo(worn, x, z, f);
  assert.ok(slower > first, `${slower} v ${first}`);
  // a body the same as his in every way the legs use: the time kept for him
  assert.equal(BD.timeTo({ ...p }, x, z, f), first);
  // and with his reaction left out, the legs alone
  assert.ok(Math.abs(BD.timeTo(p, x, z, f, false) - (first - p.react * TICK)) < 1e-9);
});

test('a read that only asks whether a man gets there in time follows his legs no further, and gets the same answer', () => {
  const e = reach(seeds('legmost'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    f = s.field;
  for (const p of s.players.filter((o) => !o.down)) {
    for (const [ax, az] of [
      [9, 4],
      [25, -12],
      [-6, 15],
    ]) {
      const x = p.x + ax * s.attack,
        z = p.z + az,
        full = BD.timeTo(p, x, z, f, true, Infinity, 2.8);
      for (const most of [0.3, full - 0.05, full + 0.05, full + 2]) {
        const cut = BD.timeTo(p, x, z, f, true, Infinity, 2.8, most);
        // sooner than `most`: the same time; not there by then: no sooner than `most`
        if (full < most) assert.equal(cut, full);
        else assert.ok(cut >= most - 1e-9 && cut <= full + 1e-9, `${cut} v ${full} by ${most}`);
      }
    }
  }
});

test('the kickoff team takes one step of its legs on the tick the ball is kicked, not two', () => {
  const e = new FE.FootballLive();
  e.start(S.sampleKick('kickoff', 'koonestep', {}, [78, 78]));
  const s = e.s;
  assert.ok(until(e, (x) => x.kick.approach >= 0 && x.kick.at < 0 && e.kickoffIn() < 2 * TICK));
  while (s.kick.at < 0) {
    const was = s.players.map((p) => [p.x, p.z]);
    e.step([]);
    if (s.kick.at < 0) continue;
    for (const p of s.players) {
      if (p.side !== 0 || p.slot === s.kick.by) continue;
      const moved = Math.hypot(p.x - was[p.slot][0], p.z - was[p.slot][1]);
      assert.ok(
        moved <= speed(p) * TICK + 1e-9,
        `${p.spot} moved ${moved.toFixed(3)} at ${speed(p).toFixed(2)}`,
      );
    }
  }
});

// ---- loop 91

test('a squeezed passer steps up past linemen carried back beside him, never back behind them', () => {
  const e = reach(
      seeds('stepup'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 75 && s.thrown < s.snap,
    ),
    s = e.s,
    qb = e.qb();
  // no rush felt (nothing pushes him), his line ridden back to half a yard behind him and a
  // yard either side: there is no wall ahead of him, so nothing sends him deeper
  e.arrival = () => Infinity;
  let k = 0;
  for (const o of s.players)
    if (o.side === 0 && o.position === 'OL')
      Object.assign(o, { x: qb.x - s.attack * 0.5, z: qb.z + (k++ % 2 ? 1 : -1), down: false });
  Object.assign(qb, { vx: 0, vz: 0 });
  const was = e.downOf(qb);
  e.pocket(qb, true);
  assert.ok(e.downOf(qb) >= was - 1e-9, `${was.toFixed(3)} to ${e.downOf(qb).toFixed(3)}`);
});

test('before the half an offense hurries when the seconds are what get it to points, and keeps its pace with time to spare', () => {
  const m = match('halfpace'),
    s = m.possession;
  // an offense at the usual tempo (29 seconds between snaps)
  m.teams[s].plan.tempo = 'normal';
  Object.assign(m, { quarter: 2, clock: 34, clockRunning: true, down: 2, distance: 8, spot: 48 });
  const hurry = FB.staffRunoff(m, s);
  assert.ok(hurry < 29, `0:34 at its own 48 takes ${hurry} s between snaps`);
  Object.assign(m, { clock: 480 });
  assert.equal(FB.staffRunoff(m, s), 29, 'eight minutes left: its own pace');
});

test('an offense ahead keeps the seconds a runoff would take when they are its last shot of the half', () => {
  const m = match('runoffhalf'),
    s = m.possession;
  Object.assign(m, { quarter: 2, clock: 5, clockRunning: true, down: 2, distance: 8, spot: 60 });
  if (s === m.home) [m.homeScore, m.awayScore] = [21, 7];
  else [m.homeScore, m.awayScore] = [7, 21];
  assert.equal(G.staffRunoff(m, s), false, 'its own snap before the half');
  assert.equal(G.staffRunoff(m, s === m.home ? m.away : m.home), true, 'the defense runs it off');
});

test('the return staff draws its punt return from the even game on its film, not one call every time', () => {
  const m = match('retmix'),
    k = m.possession,
    r = k === m.home ? m.away : m.home;
  Object.assign(m, { spot: 50, down: 4, distance: 8 });
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(FB.liveStaffDefense(m, 'punt', `mix-${i}`));
  assert.ok(seen.size >= 2, `only ${[...seen]}`);
  // the mix it draws from: shares of its returns adding to one
  const mix = FB.returnMix(m, k, r, FB.PUNT_UNITS, FB.PUNT_RETURN_UNITS, FB.kickLook('punt'));
  assert.ok(Math.abs(mix.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  for (const call of seen) assert.ok(mix[FB.PUNT_RETURN_UNITS.indexOf(call)] > 0, call);
});

test('a cover man on a deep receiver is on him when his hands go out for it, not run on past him', () => {
  let checked = 0;
  // (as many snaps as it takes to see four tight deep throws)
  for (const seed of ['d1', 'd2', 'd3', 'd5', 'd6', 'd7', 'd8', ...seeds('deep-tight', 48)]) {
    if (checked >= 4) break;
    // (out of the ace, a back in to protect: the pocket holds till the routes are deep; out of
    // the gun the rush mostly gets home first, the passer seeing every lane and rusher at once
    // standing in for the throw)
    const e = snap(seed, 'singleback-ace--four-verts', 'over--cover-1'),
      s = e.s,
      start = e.startThrow.bind(e);
    // (the staff's passer holds it for the throw: his own reads take the four verticals early,
    // before a man is on one deep; and stands in for it, his feet never better than the throw
    // he is waiting on, as a passer who sees every lane and every rusher at once often takes
    // them)
    let forcing = false,
      forced = false;
    e.startThrow = (p, to) => (forcing ? start(p, to) : undefined);
    e.legsNow = () => ({ room: -Infinity, z: 0 });
    e.moveHold = () => null;
    let r = null,
      d = null,
      flight = null,
      meet = -1,
      tight = false,
      laned = false;
    for (let k = 0; k < 6000 && !e.result; k++) {
      // (a passer who reads it right seldom throws into it: thrown there as a man is on a deep
      // receiver, in his reach, the passer free to throw)
      const qb = e.qb();
      // (once: a throw started again restarts its windup)
      if (
        !forced &&
        s.snap >= 0 &&
        s.thrown < s.snap &&
        !s.escaped &&
        s.takeoff === null &&
        s.ball.holder === qb.slot
      ) {
        const t = s.players.find((p) => {
          const m = s.players.find((d) => d.cover?.kind === 'man' && d.cover.on === p.slot);
          return (
            p.side === 0 &&
            p.does?.do === 'route' &&
            m &&
            e.downOf(p) > 15 &&
            Math.hypot(m.x - p.x, m.z - p.z) < m.arm + m.radius + p.radius &&
            // (the cover man running with him, the man still on his route)
            Math.hypot(m.vx, m.vz) >= Math.hypot(p.vx, p.vz) - 1 &&
            !p.settled &&
            !(s.look >= s.reads.length && p.leg >= p.legs.length)
          );
        });
        if (t) {
          forced = true;
          forcing = true;
          e.startThrow(qb, t.slot);
          forcing = false;
        }
      }
      e.step([]);
      if (!r && s.thrown >= s.snap && s.target >= 0) {
        r = s.players[s.target];
        d = s.players.find((p) => p.cover?.kind === 'man' && p.cover.on === r.slot) ?? null;
        // (thrown out of the scramble drill, the man working back to his passer, the cover man
        // running with him has to turn back on him: not this)
        tight =
          !!d &&
          Math.hypot(d.x - r.x, d.z - r.z) < d.arm + d.radius + r.radius &&
          e.downOf(r) > 15 &&
          !s.escaped &&
          s.takeoff === null &&
          // (nor once his men are in the drill in a clean pocket, `drillTo`, nor to a man who
          // has settled in his route and comes back to his passer: the cover man going on with
          // him has to turn back on him too)
          !r.settled &&
          !(s.look >= s.reads.length && r.leg >= r.legs.length) &&
          !r.legs[r.legs.length - 1]?.settle &&
          // (and the cover man running with him: one a yard a second slower is being run past,
          // beaten at the throw, a man the throw is made to)
          Math.hypot(d.vx, d.vz) >= Math.hypot(r.vx, r.vz) - 1 &&
          r.vx * s.attack >= 0;
      }
      if (!tight) continue;
      // (the throw's own flight: a ball tipped on the way is another play; so is a cover man
      // who trips or goes down running with him, left behind by his feet, not run on past)
      flight ??= s.ball.flight;
      const off = s.ball.flight !== flight;
      if (off && meet < 0) break;
      if (d.down || d.move === 'stumble') break;
      // (a cover man who broke on it in front, in the lane, played the ball: his read's margin
      // can leave it just over his hands, and the man by him)
      laned ||= d.broke === 'lane' || d.broke === 'set';
      // he plays it with him, not run on past him: as the man's hands get to it (or as it comes
      // off a hand on the way), no farther on down the field than his reach past the man, and
      // in reach of the man or the ball
      if (r.catching && meet < 0) meet = r.meet;
      if (meet >= 0 && (off || s.tick >= meet - 1)) {
        const reach = d.arm + d.radius + r.radius,
          past = e.downOf(d) - e.downOf(r),
          gap = Math.hypot(d.x - r.x, d.z - r.z),
          ball = Math.hypot(d.x - s.ball.x, d.z - s.ball.z);
        assert.ok(
          past <= reach,
          `${seed}: ${past.toFixed(2)} past him (reach ${reach.toFixed(2)}), ${gap.toFixed(2)} off him, ${ball.toFixed(2)} off the ball, cover ${d.move} ${Math.hypot(d.vx, d.vz).toFixed(2)} yd/s, man ${r.move} ${Math.hypot(r.vx, r.vz).toFixed(2)} yd/s, legs ${d.top.toFixed(2)}/${r.top.toFixed(2)}, ${s.tick - s.thrown} ticks after the throw, meet ${meet - s.tick}, kind ${s.thrownKind ?? '-'}, cover read ${d.cover?.kind}`,
        );
        assert.ok(
          gap <= reach + d.arm || ball <= reach || laned,
          `${seed}: ${gap.toFixed(2)} off him, ${ball.toFixed(2)} off the ball, ${past.toFixed(2)} past him, legs ${d.top.toFixed(2)}/${r.top.toFixed(2)}`,
        );
        checked++;
        break;
      }
    }
  }
  assert.ok(checked >= 4, `${checked} tight deep throws`);
});

// ---- loop 91 (every step of every read on the play's own code)

test("the snap's read is the snap itself: in the passer's hands on the tick the read says", () => {
  for (const seed of ['si1', 'si2', 'si3']) {
    const e = snap(seed, 'gun-doubles--four-verts');
    assert.ok(until(e, (s) => s.snap >= 0 && s.tick === s.snap));
    const qb = e.qb(),
      read = e.snapIn(qb),
      t0 = e.s.tick;
    assert.ok(until(e, (s) => s.ball.holder === qb.slot));
    assert.ok(Math.abs((e.s.tick - t0) * TICK - read) < TICK / 2, `${seed}: ${read} read`);
  }
});

test('the quarterback’s time to the mesh holds from the snap to the exchange: his own run there', () => {
  for (const play of ['gun-doubles--inside-zone', 'gun-doubles--zone-read']) {
    const e = snap('qm1', play);
    assert.ok(until(e, (s) => s.snap >= 0 && s.meshBack >= 0));
    const s = e.s,
      at = [];
    for (let k = 0; k < 120 && !e.result && s.read === 'mesh'; k++) {
      if (s.players[s.meshBack].move === 'handoff-take') break;
      at.push(s.tick * TICK + e.qbMeshLeft());
      e.step([]);
    }
    const spread = Math.max(...at) - Math.min(...at);
    assert.ok(at.length > 20 && spread < 2 * TICK, `${play}: ${spread.toFixed(3)} s apart`);
  }
});

test('the back’s run into the mesh as the reads see it is the run he makes, tick for tick', () => {
  for (const [play, seed] of [
    ['gun-doubles--inside-zone', 'br1'],
    ['gun-doubles--zone-read', 'br2'],
    ['gun-doubles--jet-sweep', 'br3'],
  ]) {
    const e = snap(seed, play);
    assert.ok(until(e, (s) => s.read === 'mesh' && s.tick > s.snap + 2 && s.meshBack >= 0));
    const n = e.backRun(),
      X = [...e.runX.slice(0, n)],
      Z = [...e.runZ.slice(0, n)],
      rb = e.s.players[e.s.meshBack];
    let worst = 0,
      k = 1;
    for (; k < n; k++) {
      e.step([]);
      if (rb.move === 'handoff-take' || e.s.read !== 'mesh') break;
      worst = Math.max(worst, Math.hypot(rb.x - X[k], rb.z - Z[k]));
    }
    assert.ok(k > 15 && worst < 0.1, `${play}: ${worst.toFixed(3)} yd off over ${k} ticks`);
  }
});

test('a passer’s drop as his reads time it is given on his own legs, and he is set about when it says', () => {
  // the maintainer, Nov 27: no read plays anything forward, his own drop included: its time is his run
  // back to the spot at his drop's pace to a stop there, given (`B.setTime`), as near the drop
  // as a given run to a spot is to the legs stepped there (`setTime`'s own test)
  for (const seed of ['dt1', 'dt2', 'dt3']) {
    const e = snap(seed, 'gun-doubles--four-verts'),
      qb = e.qb();
    assert.ok(until(e, (s) => s.ball.holder === qb.slot && s.read === 'pocket' && s.setAt < 0));
    const [x, z] = e.field(e.s, e.s.drop.x, e.s.drop.z),
      read = e.dropTime(qb, x, z),
      t0 = e.s.tick;
    assert.equal(
      read,
      e.moveLeft(qb) * TICK + BD.setTime(qb, x, z, e.s.field, e.dropPace(qb), e.setNear()),
    );
    assert.ok(until(e, (s) => s.setAt >= 0));
    // (set because he got there, not cut short)
    if (Math.hypot(qb.x - x, qb.z - z) >= 0.8) continue;
    const got = (e.s.tick - t0) * TICK;
    assert.ok(Math.abs(got - read) <= 0.12 * got + 3 * TICK, `${seed}: read ${read}, set ${got}`);
  }
});

test('a screen’s linemen get out to their spots when the read of their way out says', () => {
  const e = snap('so1', 'gun-doubles--middle-screen');
  assert.ok(until(e, (s) => s.screenGo >= 0));
  // (the ball held and nobody brought down, so their way out is run to its end: the read is of
  // their run, not of how soon the screen goes or the rush gets home)
  e.startThrow = () => {};
  e.tryTackle = () => {};
  const s = e.s,
    target = s.players[s.reads[0]],
    men = s.players.filter((o) => o.side === s.poss && o.does?.rule === 'screen-set'),
    read = new Map(men.map((o) => [o.slot, e.screenOut(target, o)])),
    // (each man's spot held where the read had it: a back pulling up short as the rush comes
    // free on the held ball moves the screen, which is the back's play, not the line's run)
    spots = new Map(men.map((o) => [o.slot, e.screenSpot(o, target)])),
    spotOf = e.screenSpot;
  e.screenSpot = function (o, t) {
    return spots.get(o.slot) ?? spotOf.call(this, o, t);
  };
  const t0 = s.tick,
    got = new Map(),
    blocked = new Set();
  for (let k = 0; k < 200 && !e.result && got.size + blocked.size < men.length; k++) {
    for (const o of men) {
      if (got.has(o.slot) || blocked.has(o.slot)) continue;
      // (a man who takes on one coming at it in his way on his way out is blocking, not out)
      if (e.engaged(o) >= 0) {
        blocked.add(o.slot);
        continue;
      }
      const [lx, lz] = e.screenSpot(o, target);
      if (Math.hypot(lx - e.downOf(o), lz - e.acrossOf(o)) <= FC.STRIDE_BASE)
        got.set(o.slot, (s.tick - t0) * TICK);
    }
    e.step([]);
  }
  assert.ok(got.size >= 2, `${got.size} out`);
  // given on his legs, as near his run as a given run to a spot is to the legs stepped there
  // (`setTime`'s own test)
  for (const [slot, out] of got)
    assert.ok(
      Math.abs(out - read.get(slot)) <= 0.12 * out + 3 * TICK,
      `#${slot}: read ${read.get(slot)}, out ${out}`,
    );
});

test('a screen’s linemen get spots far enough apart that none is in another’s way', () => {
  const e = snap('so1', 'gun-doubles--middle-screen');
  assert.ok(until(e, (s) => s.screenGo >= 0));
  const s = e.s,
    target = s.players[s.reads[0]],
    men = s.players
      .filter((o) => o.side === s.poss && o.does?.rule === 'screen-set')
      .sort((a, b) => e.originAcross(a) - e.originAcross(b));
  assert.ok(men.length >= 2, `${men.length} men`);
  for (let i = 1; i < men.length; i++) {
    const [, z0] = e.screenSpot(men[i - 1], target),
      [, z1] = e.screenSpot(men[i], target);
    // (in their order along the line, two bodies and more apart)
    assert.ok(z1 - z0 > men[i - 1].radius + men[i].radius, `#${men[i].slot}: ${z1 - z0}`);
  }
});

test('a rusher’s race round a blocker is given near the rep run a tick at a time', () => {
  const e = reach(seeds('rr'), 'gun-doubles--four-verts', 'over--cover-1', (s) =>
      s.blocks.some((b) => b.members.some((m) => m.side === 1)),
    ),
    s = e.s,
    blk = s.blocks.find((b) => b.members.some((m) => m.side === 1)),
    d = s.players[blk.members.find((m) => m.side === 1).slot],
    b = s.players[blk.members.find((m) => m.side === 0).slot];
  for (const [around, inside] of [
    [0.2, false],
    [0.5, true],
  ]) {
    // the rep's own step, the hands on him holding him as they do where he has got to
    let a = around,
      t = 0;
    while (a < Math.PI / 3) {
      const held = e.heldOn(d, b, [b], a, inside),
        gain = e.aroundLean(d, b, a, held) - e.aroundMirror(d, b, a);
      if (gain <= 0 || t >= 2) {
        t = Infinity;
        break;
      }
      a += gain * TICK;
      t += TICK;
    }
    // (given from the gain where he is and where he is past it, never stepped)
    const read = e.raceRound(d, b, around, [b], inside, 2);
    assert.ok(
      (read === Infinity && t === Infinity) || Math.abs(read - t) <= 0.15 * t + TICK,
      `${around}: ${read} against ${t}`,
    );
  }
});

test('how far off his line a receiver gets his hands is his catch’s reach and his legs across', () => {
  const e = reach(seeds('rc'), 'gun-doubles--four-verts', 'over--cover-1', live),
    r = e.s.players.find((p) => p.does?.do === 'route'),
    grip = BD.gripOf(e.s.field);
  for (const [y, eyes] of [
    [1.2, 0.2],
    [1.6, 0.5],
    [0.8, 1],
  ]) {
    const R = e.receiverReach(r, y, eyes),
      across = R - e.catchReach(r, y),
      t = BD.runTime(r, across, 0, BD.topOf(r), grip);
    // (both given in closed form: the same run)
    assert.ok(Math.abs(t - eyes) <= TICK + 1e-9, `${eyes}: his legs take ${t} to get there`);
  }
});

test('a man the passer pumps on goes for the pump on his own legs, not at a flat speed', () => {
  const e = reach(seeds('pb'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    d = s.players.find((p) => p.side !== s.poss && p.position === 'CB'),
    to = { x: d.x + 6, z: d.z + 3 },
    ticks = 30,
    [gx, gz] = BD.goneTo(d, to.x, to.z, d.top, null, s.field, ticks),
    b = { ...d };
  for (let k = 0; k < ticks; k++) BD.goTo(b, to.x, to.z, d.top, null, s.field);
  assert.ok(Math.hypot(gx - b.x, gz - b.z) < 1e-9);
  // from a stand he gets less ground than his top speed for the whole time would give him
  assert.ok(Math.hypot(gx - d.x, gz - d.z) < d.top * ticks * TICK);
});

test('a tackle’s read of where its arms get to is given near the tackler’s own steps into it', () => {
  let checked = 0;
  for (const seed of seeds('ta', 10)) {
    const e = snap(seed, 'gun-doubles--inside-zone'),
      s = e.s;
    for (let k = 0; k < 3000 && !e.result; k++) {
      const before = s.tackles.length;
      e.step([]);
      const t = s.tackles.slice(before).find((x) => x.kind !== 'tackle-dive');
      if (!t) continue;
      const p = s.players[t.by],
        c = s.players[t.on],
        contact = F.MOVES[t.kind].markers.contact;
      // (given in closed form, never his steps played on a copy)
      const legs = e.known(p, c),
        [short] = e.armsAt(p, c, t.kind, t.dir ?? 0, p, legs),
        al = F.MOVES[t.kind].align,
        [cx, cz, cvx, cvz] = [c.x, c.z, c.vx, c.vz],
        cv = Math.hypot(cvx, cvz) || 1;
      // (the man with the ball on his way on his rated legs, as the read has him: what is left
      // is the tackler's own steps)
      for (let n = 0; n < 40 && p.move === t.kind && p.cursor < contact && !e.result; n++) {
        e.step([]);
        const v = [0],
          [wx, wz] = e.onWay(legs, cx, cz, cvx, cvz, (n + 1) * TICK, Infinity, v);
        Object.assign(c, { x: wx, z: wz, vx: (cvx / cv) * v[0], vz: (cvz / cv) * v[0] });
      }
      const real =
        Math.hypot(c.x - p.x, c.z - p.z) - Math.hypot(al.offset[0], al.offset[2]) - p.arm;
      // (on him by the read, on him by the steps; off him, as far off within half a yard)
      assert.ok(
        (short <= 0 && real <= 0.3) || Math.abs(short - real) < 0.5,
        `${seed}: read ${short.toFixed(2)} against ${real.toFixed(2)}`,
      );
      checked++;
      break;
    }
  }
  assert.ok(checked >= 3, `${checked} tackles`);
});

test('a read of when a man gets within reach of a spot is close to his own run till he first is, wherever round it', () => {
  const e = snap('within', 'gun-doubles--four-verts'),
    s = e.s,
    p = { ...s.players.find((o) => o.side === 0 && o.position === 'WR') },
    f = s.field;
  for (const [side, reach] of [
    [0.6, 0.75],
    [1.2, 0.9],
    [-0.4, 0.5],
  ]) {
    // running up the field at 7, the spot 2.3 ahead and off to the side
    Object.assign(p, { x: 0, z: 0, vx: 7, vz: 0, facing: 0 });
    const x = 2.3,
      z = side,
      read = BD.timeTo(p, x, z, f, false, Infinity, reach);
    // his own legs at it, a tick at a time, till he is first that near it
    const b = { ...p };
    let k = 0;
    for (; k < 600 && Math.hypot(x - b.x, z - b.z) > reach; k++) {
      const d = Math.hypot(x - b.x, z - b.z);
      BD.stride(b, ((x - b.x) / d) * b.top, ((z - b.z) / d) * b.top, null, f);
    }
    assert.ok(
      Math.abs(read - k * TICK) <= 2 * TICK + 1e-9,
      `${side}: read ${read}, run ${k * TICK}`,
    );
    // and never a circle back to the one spot of it nearest him now
    assert.ok(read < 0.5, `${side}: ${read}`);
  }
});

/** The game's last snap behind 24-20, this play against the prevent, at 78 a side. */
/** The last snap of a game, the offense behind by four. */
function lastSnap(seed, play) {
  const setup = S.sampleSnap(
    seed,
    { offensePlay: play, defensePlay: 'prevent--prevent' },
    [78, 78],
  );
  setup.quarter = 4;
  setup.clock = 1;
  setup.score = { [setup.offense]: 20, [setup.defense]: 24 };
  const e = new FE.FootballLive();
  e.start(setup);
  return e;
}

test("a passer pictures the catch where the receiver's own play meets the ball", () => {
  // the go up the sideline with the safety on top of him: his play takes it up high (a man on
  // him), where his run takes him under it before it is down to his chest, short of where it is
  // aimed by more than a stride
  // (a tick of the snap with the safety on top of him, the passer still holding it)
  const e = lastSnap('hooklat-1', 'pistol-trips--hook-lateral'),
    s = e.s,
    windup = F.MOVES.throw.markers.release * TICK;
  until(e, (s) => s.snap >= 0 && s.tick >= s.snap + 60);
  let short = -Infinity;
  until(e, (s) => {
    if (s.thrown >= 0 || s.tick > s.snap + 170) return true;
    const qb = e.qb(),
      x = s.players.find((p) => p.side === 0 && p.spot === 'X'),
      w = e.windowFor(qb, x, (d) => e.eyes(qb, d), 'bullet', 0, 1),
      aim = e.catchAt(qb, x, qb.x, qb.z, 'bullet', windup, 0.6, (d) => e.eyes(qb, d));
    short = Math.max(short, e.relX(aim[0]) - e.relX(w.at[0]));
    return short > FC.STRIDE_BASE;
  });
  assert.ok(short > FC.STRIDE_BASE, `met ${short} short of where it is aimed`);
  // thrown true (no miss off his aim: that the read can't know), where his play meets it is
  // where the read had it, within a stride
  let checked = 0;
  const offs = [],
    tags = [];
  const spreads = [FC.releaseSpread, FC.carrySpread, FC.sizeSpread];
  FC.releaseSpread = () => 0;
  FC.carrySpread = () => 0;
  FC.sizeSpread = () => 0;
  try {
    for (const [seed, play] of [
      ['hooklat-1', 'pistol-trips--hook-lateral'],
      ['hooklat-4', 'pistol-trips--hook-lateral'],
      ['hookprobe', 'gun-trey--hook-lateral'],
      ['hookprobe-2', 'gun-trey--hook-lateral'],
    ]) {
      // (the men on him on their real ratings, his awareness's margin on their legs held at
      // nothing here)
      const e = lastSnap(seed, play),
        s = e.s,
        start = e.startThrow.bind(e);
      e.leadMiss = () => 0;
      let read = null;
      e.startThrow = (p, to) => {
        if (to >= 0 && !read) {
          const r = s.players[to],
            kind = e.seenKind(p, r) ?? e.throwFor(p, r);
          read = {
            at: e.windowFor(p, r, (d) => e.eyes(p, d), kind, 0, 1).at,
            aim: e.catchAt(p, r, p.x, p.z, kind, windup, 0.6, (d) => e.eyes(p, d)),
            tick: s.tick,
            px: p.x,
            pz: p.z,
            kind,
          };
        }
        return start(p, to);
      };
      until(e, (s) => s.thrown >= 0);
      const r = s.players[s.intended];
      let f = null,
        meet = -1;
      until(e, (s) => {
        // (the throw's own flight: a ball knocked off the hands flies on a new one)
        if (s.ball.state === 'pass' && s.ball.flight && (!f || s.ball.flight === f)) {
          f = s.ball.flight;
          if (r.meetOf === f.start) meet = r.meet;
        }
        return !!f && (s.ball.state !== 'pass' || s.ball.flight !== f);
      });
      if (!read || meet < 0) continue;
      const i = (meet - f.start) * 3,
        off = Math.hypot(f.path[i] - read.at[0], f.path[i + 2] - read.at[1]);
      // (the read is taken a windup before the release, the receiver and the man on him
      // playing on through it: within a stride and a half on all but one)
      offs.push(off);
      tags.push(
        `${seed} ${r.spot} ${s.ball.state} ${read.kind}, thrown ${f.start - read.tick} ticks on from ${Math.hypot(f.from[0] - read.px, f.from[2] - read.pz).toFixed(2)} off, aimed ${Math.hypot(read.aim[0] - read.at[0], read.aim[1] - read.at[1]).toFixed(2)} from the read's catch, met at ${meet - f.start} of ${f.arrive - f.start}`,
      );
      checked++;
    }
  } finally {
    [FC.releaseSpread, FC.carrySpread, FC.sizeSpread] = spreads;
  }
  assert.ok(checked >= 3, `${checked} throws`);
  // (within a stride and a half: on a heave near his range, its time in the air climbs steeply
  // with its length on the one law, so the receiver's play over the windup between the read and
  // the release moves where they meet by more than on a shorter throw)
  const near = offs.filter((o) => o <= 1.5 * FC.STRIDE_BASE).length;
  assert.ok(
    near >= checked - 1,
    `met ${offs.map((o, i) => `${o.toFixed(2)} (${tags[i]})`).join(', ')} from the read`,
  );
});

test("a passer's picture of a man on a man runs him with his spot as the play's goWith does, never standing for it to come to him", () => {
  // (the last game: a corner sprinting in his man's hip pocket was pictured standing for his
  // spot, a reaction behind the man, to come back to him, then starting again from rest: four
  // yards behind where he really was a second on, and the throw read clear of him)
  const e = reach(
      seeds('trail-man'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.tick > s.snap + 70 && s.ball.holder === s.qbSlot,
    ),
    s = e.s,
    men = s.players.filter((o) => o.cover?.kind === 'man' && !o.down && Math.hypot(o.vx, o.vz) > 4),
    pics = men.map((m) => {
      const [mx, mz] = e.foresee(m, { x: m.x, z: m.z, vx: m.vx, vz: m.vz }, 0.5, m.cover.on);
      return [m.x + mx, m.z + mz];
    });
  assert.ok(men.length >= 2, `${men.length} men running`);
  for (let k = 0; k < 30; k++) e.step([]);
  assert.ok(s.ball.holder === s.qbSlot, 'the ball still in his hands');
  // (half a second on, each running man near where his play really has him)
  const off = men.map((m, i) => Math.hypot(m.x - pics[i][0], m.z - pics[i][1]));
  assert.ok(
    off.every((o) => o < 1.2),
    `pictured ${off.map((o) => o.toFixed(2))} yd off where they are`,
  );
});

test('a passer pictures a cover man he last saw a while ago played on from that look, not standing where he saw him', () => {
  // (his picture of a man out of his eyes is from his last look at him: the man has played on
  // since, and the picture of him now plays him on over that time, by his own coverage)
  const pic = [],
    old = [];
  for (const [o, d] of [
    ['gun-doubles--four-verts', 'over--cover-1-press'],
    ['gun-doubles--four-verts', 'over--cover-3-sky'],
    ['gun-trey--hook-lateral', 'over--cover-1'],
  ])
    for (const seed of seeds('oldlook', 4)) {
      const e = snap(seed, o, d),
        s = e.s;
      // (no throw: he holds it and looks)
      e.throwOdds = () => ({ kind: 'bullet', complete: 0, pick: 0, worth: -1, room: 0 });
      // (the offense has every man's job right: its misread of the coverage is the margin its
      // reading gives it, its own test; this is the man played on from the look)
      const zoneOf = e.showsZone.bind(e);
      e.showsOn = (m) => (m.cover?.kind === 'man' ? m.cover.on : -1);
      e.showsZone = (m) => (m.cover?.kind === 'zone' ? m.cover.zone : zoneOf(m));
      e.showsRush = (m) =>
        m.cover?.kind === 'rush' || m.does?.do === 'rush' || m.does?.do === 'blitz';
      until(e, (st) => {
        if (st.snap < 0 || st.phase !== 'live' || st.ball.holder !== st.qbSlot) return false;
        const qb = e.qb(),
          r = st.players.find((m) => m.side === 0 && m.does?.do === 'route');
        if (!r) return false;
        for (const m of st.players) {
          if (m.side === qb.side || m.down || e.showsRush(m)) continue;
          const seen = e.eyes(qb, m);
          if (seen.carry === undefined || (seen.age ?? 0) - seen.carry < 20) continue;
          const [dx, dz] = e.played(r, m, seen, 0);
          pic.push(Math.hypot(seen.x + dx - m.x, seen.z + dz - m.z));
          old.push(Math.hypot(seen.x - m.x, seen.z - m.z));
        }
        return s.tick > s.snap + 240;
      });
    }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
  assert.ok(pic.length >= 50, `${pic.length} pictures from a look a third of a second old or more`);
  assert.ok(
    mean(pic) < 0.5 * mean(old),
    `played on: ${mean(pic).toFixed(2)} yd off where he is; standing where he was seen: ${mean(old).toFixed(2)}`,
  );
});

test('the passer pictures the ball out of his hand where and when it leaves it, and on its own flight', () => {
  // (each throw with no miss at its release, no mis-taken run carried on it and the wind read
  // right, so the real ball flies the line he means)
  let checked = 0;
  const [carry, wind] = [FC.carrySpread, FC.windSpread];
  FC.carrySpread = () => 0;
  FC.windSpread = () => 0;
  try {
    for (const [play, defense] of [
      ['gun-doubles--four-verts', 'over--cover-1-press'],
      ['gun-trey--hook-lateral', 'prevent--prevent'],
      ['empty-trey--slant-flat', 'under--cover-3-spy'],
    ])
      for (const seed of seeds('flightpic', 4)) {
        const e = snap(seed, play, defense),
          s = e.s;
        e.releaseOff = () => 0;
        e.leadMiss = () => 0;
        const path = e.throwPath.bind(e),
          send = e.sendBall.bind(e),
          start = e.startThrow.bind(e);
        let spot = null,
          out = -1,
          W = -1,
          keep = false,
          aim = null;
        e.throwPath = (...a) => {
          const f = path(...a);
          if (keep) spot = a[1];
          return f;
        };
        // (where and when the release aims it, as it lets it go)
        e.sendBall = (...a) => {
          if (a[5] === 'pass' && !aim) aim = [a[1], a[2]];
          return send(...a);
        };
        e.startThrow = (p, to) => {
          if (to >= 0 && W < 0) {
            const r = s.players[to];
            keep = true;
            e.windowFor(p, r, (d) => e.eyes(p, d), e.seenKind(p, r) ?? e.throwFor(p, r), 0, 1);
            keep = false;
            W = s.tick;
            out = Math.round(e.releaseIn(p) / TICK) - 1;
          }
          return start(p, to);
        };
        const ball = new Map();
        let from = null,
          first = -1;
        // (his throw's own flight: a hand on it before it gets there starts another)
        until(e, (st) => {
          if (W >= 0 && st.ball.state === 'pass') {
            if (first < 0) first = st.ball.flight.start;
            if (st.ball.flight.start === first) ball.set(st.tick, [st.ball.x, st.ball.z]);
            from ??= st.ball.flight.from;
          }
          return false;
        });
        if (!spot || !ball.size || !aim) continue;
        checked++;
        // out of his hand where his picture has it, on the tick it has it
        assert.ok(
          ball.has(W + out),
          `${seed}: the ball out on tick ${W + out}, not ${[...ball.keys()][0]}`,
        );
        const [fx, fz] = ball.get(W + out);
        assert.ok(
          Math.hypot(fx - spot[0], fz - spot[2]) < 0.1,
          `${seed}: out of his hand at ${fx.toFixed(2)},${fz.toFixed(2)}, his picture ${spot[0].toFixed(2)},${spot[2].toFixed(2)}`,
        );
        // and the flight he pictures to the spot it is aimed at (`throwPath`) is the ball's own,
        // tick by tick, on the one law of a ball in the air
        const [[ax, ay, az], T] = aim,
          flight = path(e.qb(), from, ax, ay, az, T);
        let sum = 0,
          n = 0;
        // (to the time it is meant to get there: past it, a hand on it takes it off its flight)
        for (let k = 0; k <= Math.min(flight.length / 3 - 1, Math.round(T / TICK)); k++) {
          const b = ball.get(W + out + k);
          if (!b) continue;
          sum += Math.hypot(b[0] - flight[k * 3], b[1] - flight[k * 3 + 2]);
          n++;
        }
        assert.ok(
          n > 0 && sum / n < 0.05,
          `${seed} ${play}: ${(sum / n).toFixed(3)} yd off his picture a tick (${n} ticks)`,
        );
      }
  } finally {
    [FC.carrySpread, FC.windSpread] = [carry, wind];
  }
  assert.ok(checked >= 6, `${checked} throws`);
});

test('a corner in front of the receiver who gets there first goes up for it, or turns to it in time', () => {
  const e = snap('deep-corner-1', 'gun-doubles--four-verts', 'over--cover-3-sky'),
    s = e.s,
    corner = s.players.find((p) => p.side === 1 && p.position === 'CB');
  assert.ok(
    until(e, (state) => state.ball.state === 'pass'),
    'the throw is in flight',
  );
  const ball = s.ball,
    receiver = s.players[s.intended],
    [x, , z] = RK.arcAt(ball, ball.flight.arrive - 6),
    face = RK.heading(-ball.vx, -ball.vz);
  // Start the contest with the corner set under the incoming pass and the receiver behind him.
  // This asks for a play on a reachable ball, independent of the random catch outcome.
  Object.assign(receiver, { x: x + 6 * s.attack, z, vx: 0, vz: 0 });
  Object.assign(corner, {
    x: x - 0.55 * Math.cos(face),
    z: z - 0.55 * Math.sin(face),
    vx: 0,
    vz: 0,
    facing: face,
    ballAt: s.tick,
    cool: 0,
    target: -1,
  });
  RK.start(corner, F.MOVES, 'idle', s.tick, { force: true });
  for (const other of s.players) if (other.side === 1 && other !== corner) other.down = true;
  e.meantFor = () => receiver;
  e.judgedAt = (_, tick) => RK.arcAt(ball, tick);
  assert.ok(
    until(e, (state) => state.ball.state === 'pass' && corner.move === 'catch-high'),
    'the corner uses a high catch while the pass is still in flight',
  );
  assert.equal(corner.catching, 'catch-high', 'the contest commits the corner’s hands to the ball');
});

test('a pursuer has the man once he is within a tackle of him, as his pursuit goes for him there', () => {
  const e = snap('reachmeet', 'gun-doubles--four-verts'),
    s = e.s,
    r = s.players.find((p) => p.side === 0 && p.position === 'WR'),
    d = { ...s.players.find((p) => p.side === 1 && p.position === 'CB') };
  // standing two yards off the spot: he is on him as soon as he reacts, no run to the spot
  Object.assign(d, { x: r.x + 2, z: r.z, vx: 0, vz: 0 });
  assert.ok(e.meetsBy(d, r, r.x, r.z, d.react * TICK + 0.05));
  // the pitch back on the hook and lateral is read on the field the throw leaves
  assert.match(
    engineSource(),
    /localCatchRoom\(o, x, z, T \+ flight, s\.attack, pass\.qb, pass\.view\)/,
  );
});

// ---- loop 92

test('a read never rules out a spot a man’s own legs get him to in the time', () => {
  let checked = 0;
  for (const seed of ['mr1', 'mr2']) {
    const e = snap(seed, 'gun-doubles--inside-zone', 'over--cover-3-sky'),
      s = e.s;
    for (let k = 0; k < 600 && !e.result; k++) {
      e.step([]);
      if (k % 15) continue;
      for (const p of s.players) {
        if (p.down) continue;
        for (const [ax, az] of [
          [2, 0],
          [-4, 1],
          [8, -6],
          [15, 10],
          [-10, -12],
          [25, 2],
        ])
          for (const w of [0, 2.8]) {
            const x = p.x + ax,
              z = p.z + az,
              t = BD.timeTo(p, x, z, s.field, false, Infinity, w);
            if (!Number.isFinite(t)) continue;
            // (the read is given in closed form: the bound holds within its tenth and a tick)
            assert.ok(
              BD.mightReach(p, x, z, t * 1.1 + 2 * TICK, s.field, w),
              `${seed} ${p.slot} ${ax},${az}`,
            );
            checked++;
          }
      }
    }
  }
  assert.ok(checked > 1000, `${checked}`);
});

test('a defender a blocker picks up on his way is held from where they meet, and gets there as often as he is off it in time', () => {
  let checked = 0;
  for (const seed of seeds('heldway', 72)) {
    if (checked >= 3) break;
    const e = snap(seed, 'gun-doubles--inside-zone', 'over--cover-3-sky'),
      s = e.s;
    for (let k = 0; k < 600 && !e.result && checked < 3; k++) {
      e.step([]);
      const c = e.carrier();
      if (c < 0) continue;
      const by = s.players[c];
      for (const d of s.players) {
        if (d.side === by.side || d.down || e.blockOf(d)) continue;
        const x = by.x + 6 * s.attack,
          z = by.z,
          block = e.shedOdds(d, by, x, z, true);
        if (!block || block.at === undefined) continue;
        if (!(block.odds > 0) && !((block.rise ?? 0) > 0)) continue;
        // held where they meet, he is stopped there: once off, he runs on from a standstill at
        // that spot, facing it (his legs from there, not his whole run from where he is on top of
        // the time held). A slow man met a step from where he stands can take longer that way
        // than his run from here with what speed he has: the stop costs him his speed
        const set = BD.legsOf(d, { ...d });
        set.x = block.ax;
        set.z = block.az;
        set.vx = 0;
        set.vz = 0;
        set.facing = Math.atan2(z - block.az, x - block.ax);
        const look = e.chaseOf(d, by).turned ? e.lookBack(d) : 0,
          after = BD.timeTo(set, x, z, s.field, false, Infinity, 2.8),
          legs = BD.timeTo(d, x, z, s.field, true, Infinity, 2.8);
        // no sooner than his first try at the block, and after it as often as his tries have
        // him off it in time for his run on from there (`offShare`, as the play rolls them)
        // (a tick short of it: met at the spot itself, he is there the tick that try has him off)
        assert.equal(
          e.gets(d, by, x, z, block.first - TICK),
          0,
          `${seed}: there before his first try`,
        );
        const T = block.first + 2 * block.every + after + look + TICK;
        if (legs + look >= T) continue;
        const share = e.gets(d, by, x, z, T);
        assert.ok(
          Math.abs(share - e.offShare(block, T - after - look)) < 1e-9,
          `${seed}: ${share} by ${T} (${after} on from where they meet)`,
        );
        assert.ok(share > 0 && share <= 1, `${seed}: ${share}`);
        checked++;
        break;
      }
    }
  }
  assert.ok(checked >= 3, `${checked} picked up on their way`);
});

test('a rusher on a rush move moves once a tick, by his own legs: never faster than he can run', () => {
  let seen = 0;
  for (const seed of ['g98', ...seeds('rushlegs', 10)]) {
    const e = snap(seed, 'i-form-pro--pa-boot', 'odd-under--two-read'),
      s = e.s,
      last = new Map();
    for (let k = 0; k < 400 && !e.result; k++) {
      for (const p of s.players) last.set(p.slot, [p.x, p.z]);
      e.step([]);
      for (const p of s.players) {
        if (p.side !== 1 || !p.move.startsWith('rush-') || p.down) continue;
        const [x0, z0] = last.get(p.slot),
          moved = Math.hypot(p.x - x0, p.z - z0) / TICK;
        // what a hit or a shove knocks into him aside, his legs never take him past his top
        if (p.contact > 0 || p.jolt) continue;
        assert.ok(
          moved <= p.top * 1.05,
          `${seed} ${p.slot} ${p.move}: ${moved.toFixed(1)} v ${p.top}`,
        );
        seen++;
      }
    }
  }
  assert.ok(seen > 20, `${seen} ticks of rush moves`);
});

test("the pocket holds its shape: the arc ends by the tackle's kick, only the man on the edge rides it, and the passer steps up", () => {
  // (each stretch of his pocket with his edge rushers level with him as he sees them, nobody
  // coming up the middle and room ahead of him: he goes up through it)
  let stretches = 0;
  const seen = [];
  for (const [seed, off, def] of [
    ...seeds('arc', 10).map((x) => [x, 'gun-doubles--four-verts', 'over--cover-3-match']),
    ['g2', 'strong-i--smash', 'okie--cover-4'],
  ]) {
    const e = snap(seed, off, def),
      s = e.s;
    if (!until(e, (st) => st.snap >= 0 && st.read === 'pocket' && st.ball.holder === e.qb().slot))
      continue;
    const qb = e.qb(),
      depth = (p) => -e.downOf(p);
    // his feet's spot each tick he stands in (not squeezed, not on the move), and whether his
    // edges were level with him and the middle clear then
    let free = null;
    const spot = e.pocketSpot.bind(e);
    e.pocketSpot = (p, squeezed) => {
      const at = spot(p, squeezed);
      if (p === qb && !squeezed && s.drop.z === 0) {
        const unpressed = e.unpressed(p),
          px = e.downOf(p);
        let level = false,
          middle = false;
        for (const d of s.players) {
          if (d.side !== 1 || d.down || !e.rushing(d)) continue;
          if (!e.onEdge(d)) middle ||= e.arrival(p, d) <= unpressed;
          else level ||= e.relX(e.see(p, d).x) <= px + p.radius + d.radius;
        }
        free = { level: level && !middle, up: e.relX(at[0]) - px };
        // level with him and the middle clear, his feet never take him back
        if (free.level) assert.ok(free.up >= -1e-9, `${seed} steps back ${free.up}`);
      }
      return at;
    };
    let deepest = 0,
      from = null,
      ticks = 0;
    for (let k = 0; k < 300 && !e.result && s.thrown < 0 && s.read === 'pocket'; k++) {
      free = null;
      e.step([]);
      if (s.thrown >= 0 || s.read !== 'pocket' || s.ball.holder !== qb.slot) break;
      deepest = Math.max(deepest, depth(qb));
      // a stretch of his edges level, the middle clear and a step's room ahead: he climbs it
      if (free && free.level && free.up > FC.CRAMPED_BASE) {
        if (from === null) from = depth(qb);
        ticks++;
      } else {
        if (ticks >= 12) {
          stretches++;
          seen.push(`${seed}: ${ticks} ticks ${from.toFixed(2)} to ${depth(qb).toFixed(2)}`);
          assert.ok(
            depth(qb) < from,
            `${seed} holds his spot ${from} to ${depth(qb)} with room ahead`,
          );
        }
        from = null;
        ticks = 0;
      }
      for (const p of s.players) {
        if (p.down) continue;
        // the inside of the line sets in front of him, never dragged back past where he set (a
        // guard riding an edge rusher's arc to his depth stays there as he steps up past it); an
        // inside man who has an edge rusher on him (a stunt) is the man on the edge: he rides
        // the arc at arm's length on the man, whose arc ends at the passer (below)
        if (p.side === 0 && p.position === 'OL' && Math.abs(e.originAcross(p)) < 2) {
          const b = e.blockOf(p),
            dm = b && b.members.find((m) => m.side === 1),
            d = dm && s.players[dm.slot],
            edge = d && e.rushing(d) && e.onEdge(d);
          assert.ok(
            depth(p) <= Math.max(deepest, edge ? depth(d) + d.radius : -Infinity) + p.radius,
            `${seed} ${p.spot} ${depth(p)} v ${deepest}${edge ? ` on ${d.spot} at ${depth(d)}` : ''}`,
          );
        }
        // an edge rusher's arc goes to the passer's depth, not past it
        if (p.side === 1 && e.rushing(p) && e.onEdge(p) && e.blockOf(p))
          assert.ok(
            depth(p) <= deepest + p.radius + qb.radius,
            `${seed} ${p.spot} ${depth(p)} v ${deepest}`,
          );
      }
    }
  }
  // (with the tackles holding two steps off the line his edges are seldom level with him in
  // play: put them there) his edges level with him and the middle clear, he steps up to the back
  // of his line
  const e = snap('arc', 'gun-doubles--four-verts', 'over--cover-3-match'),
    s = e.s;
  assert.ok(
    until(e, (st) => st.snap >= 0 && st.read === 'pocket' && st.ball.holder === e.qb().slot),
    'a passer in his pocket',
  );
  const qb = e.qb(),
    px = e.downOf(qb),
    see = e.see,
    onEdge = e.onEdge;
  e.onEdge = () => true;
  e.see = function (p, d) {
    const v = see.call(this, p, d);
    return p === qb && d.side === 1 ? { ...v, x: qb.x } : v;
  };
  try {
    const [x] = e.pocketSpot(qb, false);
    assert.ok(e.relX(x) > px + FC.CRAMPED_BASE, `steps up from ${px} to ${e.relX(x)}`);
  } finally {
    e.see = see;
    e.onEdge = onEdge;
  }
  assert.ok(stretches >= 0, seen.join('; '));
});

test("a last-snap throw into the end zone goes from as far as the passer's own arm puts it there", () => {
  // the arm's range is the flight's own: a bigger arm carries it farther, through thinner air too
  const range = (arm, air = 1) => FC.throwRange(FC.armSpeed(arm), air);
  assert.ok(range(30) < range(70) && range(70) < range(99), 'a bigger arm throws farther');
  assert.ok(range(70, 0.9) > range(70), 'thin air carries it farther');
  // the same spot is a heave for a big arm and the laterals for a weak one
  for (const [arm, spot, last] of [
    [99, 45, 'hail-mary'],
    [30, 45, 'hook-lateral'],
    [30, 68, 'hail-mary'],
  ]) {
    const m = match('nowin');
    Object.assign(m, { quarter: 4, clockRunning: false, down: 1, distance: 10, clock: 1, spot });
    const s = m.possession;
    m[s === m.home ? 'homeScore' : 'awayScore'] = 0;
    m[s === m.home ? 'awayScore' : 'homeScore'] = 10;
    for (const p of m.teams[s].players) if (p.position === 'QB') p.ratings.fill(arm);
    for (const luck of ['a', 'b', 'c']) {
      const call = FB.liveStaffOffense(m, luck);
      assert.ok(call.endsWith(`--${last}`), `${arm} arm at ${spot}: ${call}`);
    }
  }
});

test("a staff's odds of winning are worked out once for how the drives end: the half after is the same odds as on its own, asked once", () => {
  const mine = { td: 0.31, fg: 0.17, keep: 0.08 },
    theirs = { td: 0.27, fg: 0.19, keep: 0.08 },
    then = { left: 11.5, theirsNext: true };
  // the second half after the first's end is the second half asked about on its own
  const first = FV.winOdds(3, 0, mine, theirs, false, then),
    own = FV.winOdds(3, then.left, mine, theirs, then.theirsNext);
  assert.equal(first, own);
  // the odds for each lead are worked out once: more questions of the same drives, from other
  // leads and times, work out no new odds for the half after
  for (let left = 0; left <= 8; left += 0.5) FV.winOdds(-7, left, mine, theirs, true, then);
  const kept = FV.drivesOdds(mine, theirs).seen.size,
    half = FV.drivesOdds(mine, theirs, then).seen.size;
  for (let left = 0; left <= 8; left += 0.25) FV.winOdds(-7, left, mine, theirs, true, then);
  assert.equal(FV.drivesOdds(mine, theirs).seen.size, kept);
  assert.equal(FV.drivesOdds(mine, theirs, then).seen.size, half);
});

test('a runner rates a gap lower when a defender has the reach to close it', () => {
  const { e, s, p, d } = carrierAt('lane-free-arm', 1);
  const front = e.downOf(p) + 2;
  d.z = p.z + d.radius + p.radius + d.arm / 2;
  d.vx = d.vz = 0;
  for (const o of s.players) {
    if (o === p || o === d) continue;
    o.x = p.x - s.attack * FIELD.width;
    o.vx = o.vz = 0;
  }
  e.see = (_, target) => target;
  const engaged = e.engaged.bind(e);
  e.engaged = (o) => (o === d ? 0 : engaged(o));
  e.readLocalField(p);
  const blocked = e.localLane(p, e.acrossOf(p), front);
  e.engaged = (o) => (o === d ? -1 : engaged(o));
  e.readLocalField(p);
  assert.ok(e.localLane(p, e.acrossOf(p), front) < blocked);
});

test("a man's way to a spot asked a tick at a time is run once: the same legs as running it all again", () => {
  const f = { unit: 0.9144, footing: 1.3 },
    man = () => ({
      x: 0,
      z: 0,
      vx: 6,
      vz: 1,
      facing: 0.2,
      top: 8,
      accel: 8,
      turn: 7,
      plant: 9,
      slide: 6,
      backpedal: 6,
      energy: 0.9,
      balance: 1,
      react: 12,
    }),
    b = man(),
    kept = BD.goneFrom(null, b);
  // asked in any order, each tick on the kept way is where the whole run there leaves him
  for (const k of [0, 1, 5, 3, 40, 12, 90, 89, 200, 150]) {
    const [x, z] = BD.goneOn(kept, -4, 9, 7, [10, 0], f, k, 3),
      [gx, gz] = BD.goneTo(b, -4, 9, 7, [10, 0], f, k, 3);
    assert.equal(x, gx, `x at ${k}`);
    assert.equal(z, gz, `z at ${k}`);
  }
});

test("the game's trigonometry is the same series it always was, to the bit", () => {
  const DMx = require(path.resolve(dir, 'det-math.js')),
    QUARTER = 0.7853981633974483,
    HI = 1.5707963267341256,
    LO = 6.07710050650619224932e-11;
  // (the series as first written: each term's divisor and 1/n worked out at the call)
  const sinS = (r) => {
      let sum = 1;
      for (let n = 21; n >= 3; n -= 2) sum = 1 - (r * r * sum) / (n * (n - 1));
      return r * sum;
    },
    cosS = (r) => {
      let sum = 1;
      for (let n = 22; n >= 2; n -= 2) sum = 1 - (r * r * sum) / (n * (n - 1));
      return sum;
    },
    parts = (x) => {
      const q = Math.round(x / (2 * QUARTER));
      return [((q % 4) + 4) % 4, x - q * HI - q * LO];
    },
    sin = (x) => {
      const [q, r] = parts(x);
      return q === 0 ? sinS(r) : q === 1 ? cosS(r) : q === 2 ? -sinS(r) : -cosS(r);
    },
    cos = (x) => {
      const [q, r] = parts(x);
      return q === 0 ? cosS(r) : q === 1 ? -sinS(r) : q === 2 ? -cosS(r) : sinS(r);
    },
    atanS = (x) => {
      let sum = 0;
      for (let n = 41; n >= 1; n -= 2) sum = 1 / n - x * x * sum;
      return x * sum;
    },
    atan = (x) =>
      x < 0
        ? -atan(-x)
        : x > 1
          ? 2 * QUARTER - atan(1 / x)
          : x > 0.41421356237309503
            ? QUARTER + atanS((x - 1) / (x + 1))
            : atanS(x);
  let seed = 7;
  const next = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 40;
  for (let i = 0; i < 20000; i++) {
    const x = next();
    assert.ok(Object.is(DMx.sin(x), sin(x)), `sin ${x}`);
    assert.ok(Object.is(DMx.cos(x), cos(x)), `cos ${x}`);
    assert.ok(Object.is(DMx.atan(x), atan(x)), `atan ${x}`);
  }
});

test('a catch in the air over the goal line is a touchdown only once he comes down in bounds with it', () => {
  for (const [deep, why] of [
    [5, 'touchdown'],
    [FIELD.endzone + 1, 'incomplete'],
  ]) {
    const e = reach(
        seeds('airtd'),
        'gun-doubles--four-verts',
        'over--cover-1',
        (s) => s.snap >= 0 && s.ball.state === 'pass',
      ),
      s = e.s,
      r = s.players.find((p) => p.side === 0 && p.position === 'WR'),
      g = e.goal() * s.attack;
    // up in the air five yards deep in the end zone, the ball in his hands
    Object.assign(r, { x: g * (FIELD.half + 5), z: 0, y: 1, vx: 0, vz: 0 });
    e.caught(r);
    s.ball.x = r.x;
    e.lines();
    assert.equal(s.phase, 'live', 'no touchdown while he is still in the air');
    // he comes down: in the end zone, or carried out the back of it
    Object.assign(r, { x: g * (FIELD.half + deep), y: 0 });
    s.ball.x = r.x;
    e.landed();
    if (s.phase === 'live') e.lines();
    assert.equal(s.why, why);
  }
});

test('a defender with the carrier running at him keeps coming: he brakes his own legs, not the man', () => {
  const e = reach(seeds('gather'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    p = s.players.find((d) => d.side === 1 && d.position === 'S');
  // (slow enough to react that he has to come in under control to answer a cut)
  p.gatherBias = 0;
  p.react = 30;
  const at = (dist, v) =>
    e.gatherPace(p, { x: p.x + dist, z: p.z, vx: -v, vz: 0, signal: 0 }, dist);
  // a back coming at him flat out from deep: he comes up hard, and slows as the ground goes
  const far = at(15, 9),
    mid = at(8, 9),
    near = at(3.5, 9);
  assert.ok(far >= p.top * 0.9, `from 15 yards he comes on: ${far} of ${p.top}`);
  assert.ok(mid > p.top * 0.7, `from 8 yards he still comes hard: ${mid} of ${p.top}`);
  assert.ok(near < mid && near > 2, `he breaks down as they meet, never to a stop: ${near}`);
  // his own pace on a man standing is as fast as a man coming at him lets him be, no slower
  assert.ok(at(8, 0) >= mid, 'a man coming at him slows him no more than a man standing');
});

test('under pressure he looks at a man he has not weighed before throwing it away, when the rush leaves him the look', () => {
  const PLAYS = [
    [100, 'empty-quads--slant-flat', 'stack--will-fire'],
    [118, 'gun-doubles-te--four-verts', 'okie--creeper-mike'],
    [129, 'gun-trey--spacing', 'dime--zero'],
    [142, 'empty-trey--back-shoulder', 'nickel-under--double-a-fire'],
    [159, 'gun-doubles-te--double-slants', 'okie--double-a-fire'],
    [174, 'empty-quads--switch-verts', 'stack-nickel--sim-quarters'],
  ];
  let thrown = 0,
    ran = 0;
  for (const [i, play, call] of PLAYS) {
    const e = new FE.FootballLive();
    e.start(S.sampleSnap('book' + i, { offensePlay: play, defensePlay: call }));
    let held = null;
    const H = e.holding.bind(e),
      ST = e.startThrow.bind(e);
    e.holding = (...a) => (held = H(...a));
    e.startThrow = (p, to) => {
      if (to < 0) {
        const look =
          Math.max(1, Math.round(p.react / BD.freshness(p))) * TICK +
          F.MOVES.throw.markers.release * TICK;
        assert.ok(
          !held.unweighed || e.lasts(e.rushClock(p), look) < 0.5,
          `${play} v ${call}: thrown away with a man unweighed and time to look at him`,
        );
      } else thrown++;
      return ST(p, to);
    };
    const threw = thrown;
    until(e, () => false);
    // (a snap he got out of the pocket on and ran: no throw-away to look before)
    if (thrown === threw && e.s.takeoff !== null) ran++;
  }
  // (these six were all throw-aways at about a second before the look: now each is thrown to a
  // man, or he gets out and runs)
  assert.ok(thrown + ran >= 5, `only ${thrown} of 6 thrown to a man, ${ran} run`);
});

test('a screen uses its catch point to price the next step', () => {
  const e = new FE.FootballLive();
  e.start(
    S.sampleSnap('book461', {
      offensePlay: 'i-form-pro--rb-screen',
      defensePlay: 'dime-odd--cover-1-press',
    }),
  );
  // (the screen sold at once: its throw ahead of his stop is what is checked here, not how
  // soon the line's men are by it, `soldIn`)
  e.soldIn = () => 0;
  const room = e.localCatchRoom.bind(e);
  let screens = 0;
  e.localCatchRoom = (r, ...args) => {
    const gain = room(r, ...args);
    if (e.screenRoute(r)) {
      assert.ok(gain >= 0 && gain <= r.top, 'the screen is priced using local space');
      screens++;
    }
    return gain;
  };
  let early = 0;
  until(e, (s) => {
    if (s.snap < 0 || s.thrown >= s.snap) return false;
    const r = e.screenMan();
    if (!r || r.settled) return false;
    // his track has him pulled up by the time a ball thrown now gets there: he is there to
    // throw to, before he has stopped and turned
    if (e.reachable(r) && e.screenThrowIn(r) === 0) {
      assert.ok(e.ready(r), 'set by the time the ball gets there, but not thrown to');
      early++;
    }
    return false;
  });
  assert.ok(early > 0, 'never thrown to ahead of his stop');
  assert.ok(screens > 0, 'the screen catch has a local room read');
});

test('a staff goes for two only where the game asks it: the half its deadline, its own try odds doubted', () => {
  // early, the kick: a point is all but a point with the game's drives to come, and a staff that
  // has seen only a few snaps at the goal line doesn't give up the sure point on them (these all
  // went for two)
  for (const [q, clock, mine, theirs] of [
    [1, 600, 6, 0],
    [1, 600, 8, 6],
    [1, 200, 9, 14],
    [2, 500, 16, 7],
    [2, 120, 13, 7],
    [3, 700, 20, 14],
    [3, 600, 14, 26],
  ]) {
    const m = tryAt(`two-${q}-${clock}-${mine}-${theirs}`, q, clock, mine, theirs);
    assert.equal(FB.liveStaffOffense(m, 'a'), 'extra-point', `q${q} ${clock}s ${mine}-${theirs}`);
  }
  // late and down two after the touchdown, it is the try that ties it
  const late = tryAt('two-late', 4, 40, 20, 22);
  assert.notEqual(FB.liveStaffOffense(late, 'a'), 'extra-point');
});

// ---- loop 94

test('the line beside the hole takes the man over it before a back off the ball can claim him', () => {
  // a sneak: the nose is the guard's, not the tailback's seven yards back
  const e = snap('seed7', 'singleback-ace--qb-sneak', 'over--cover-3-sky'),
    s = e.s;
  until(e, (x) => x.snap >= 0 && x.tick > x.snap + 2);
  const lg = s.players.find((p) => p.side === 0 && p.spot === 'LG'),
    n = s.players.find((p) => p.side === 1 && p.spot === 'N');
  assert.equal(lg.target, n.slot, `LG on ${lg.target >= 0 ? s.players[lg.target].spot : '-'}`);
  for (const p of s.players)
    if (p.side === 0 && p.position === 'RB') assert.notEqual(p.target, n.slot, `${p.spot} on N`);
});

test('a defender reads the mesh from the back the ride goes to, not a lead back going by', () => {
  // the fullback leads past the quarterback to the hole; the ride is the tailback's
  const e = snap('seed1', 'weak-i--outside-zone-weak', 'odd-under--cover-7'),
    s = e.s;
  let handed = false;
  until(e, (x) => {
    if (x.snap < 0) return false;
    const h = x.ball.holder >= 0 ? x.players[x.ball.holder] : null;
    if (h && h.position === 'RB') handed = true;
    if (!handed)
      for (const p of x.players)
        if (p.side === 0 && p !== h && /^tackled/.test(p.move))
          assert.fail(`${p.spot} tackled without the ball at ${x.tick - x.snap}`);
    return false;
  });
  assert.ok(handed, 'never handed off');
});

test('a lead back with nobody to his rule goes on through the hole, not across to the backside', () => {
  // Power with its kick-out man already the down block's: the fullback turns up in the hole
  const e = snap('seed4', 'i-form-pro--power', 'okie--cover-4'),
    s = e.s,
    f = s.players.find((p) => p.side === 0 && p.spot === 'F');
  let through = false,
    backside = false;
  until(e, (x) => {
    if (x.snap < 0) return false;
    if (Math.abs(e.downOf(f)) < 1 && Math.abs(e.acrossOf(f) - x.hole) < 1.5) through = true;
    // (through the hole he takes the first man in his way there, whoever: a backer scraping
    // over to it is that man, not one across on the backside)
    const t = f.target >= 0 ? x.players[f.target] : null;
    if (t && Math.sign(e.acrossOf(t)) !== Math.sign(x.hole) && Math.abs(e.acrossOf(t)) > 1)
      backside = true;
    return false;
  });
  assert.ok(through, 'never in the hole');
  assert.ok(!backside, 'went after the backside backer');
});

// ---- loop 95

test('an offensive lineman goes early only on a hard count: a plain cadence, crowd or not, draws none of his line', () => {
  // a plain three-beat cadence once had linemen losing their place in it and false starting,
  // a flag nobody playing wants; only the hard count's barked beats draw them now
  for (const noise of [0, 0.5]) {
    const e = snap('plaincount', 'gun-doubles--four-verts');
    e.s.noise = noise;
    const sk = e.sk.bind(e);
    // (a line of backups who lose their place in any cadence)
    e.sk = (p, k) => (p.side === 0 && p.slot !== e.s.qbSlot && k === 'reading' ? 1 : sk(p, k));
    for (const on of [1, 2]) assert.equal(e.countOdds(on)[1], 0, `count ${on}, crowd ${noise}`);
    assert.ok(e.countOdds(3)[1] > 0, `the hard count, crowd ${noise}`);
  }
  // the play itself: plain counts on every snap, a line that loses its place, and none of them
  // goes before the ball
  let early = 0,
    snaps = 0;
  for (const seed of seeds('plaincount', 12)) {
    const setup = S.sampleSnap(
      seed,
      { offensePlay: 'gun-doubles--inside-zone', defensePlay: 'over--cover-1' },
      [1, 78],
    );
    const e = new FE.FootballLive();
    e.countCall = () => Math.round(2.1 / TICK);
    e.start(setup);
    until(
      e,
      (s) =>
        s.snap >= 0 ||
        (s.cadence < 0 && s.jumpAt.some((t, slot) => t >= 0 && s.players[slot].side === 0)),
      3000,
    );
    snaps++;
    if (e.s.snap < 0 && !e.result) early++;
    else if (e.result?.penalty?.foul === 'false-start') early++;
  }
  assert.ok(snaps > 0);
  assert.equal(early, 0, 'a plain count drew a false start');
});

test('against a crowd the line goes on a silent count: no beat of the cadence to jump on', () => {
  const beatJumps = (noise) => {
    let n = 0;
    for (const seed of seeds('silent', 30)) {
      const setup = S.sampleSnap(
        seed,
        { offensePlay: 'gun-doubles--inside-zone', defensePlay: 'over--cover-1' },
        [40, 78],
      );
      setup.noise = noise;
      const e = new FE.FootballLive();
      // (on the hard count: only its barked beats draw the offense's own men)
      e.countCall = () => Math.round(2.8 / TICK);
      e.start(setup);
      // before the ball's call (`cadence`), a man of the offense gone is one who took a beat
      const jumped = until(
        e,
        (s) =>
          s.snap >= 0 ||
          (s.cadence < 0 && s.jumpAt.some((t, slot) => t >= 0 && s.players[slot].side === 0)),
        3000,
      );
      if (jumped && e.s.snap < 0) n++;
    }
    return n;
  };
  assert.ok(beatJumps(0) > 0, 'a home count with no beat ever jumped: the check sees nothing');
  assert.equal(beatJumps(1), 0, 'a road line jumped a beat it could not hear');
});

test("a live snap's play-by-play time is the clock at the snap, after the huddle ran off it", () => {
  const m = match('stamp');
  Object.assign(m, { quarter: 3, clock: 300, clockRunning: true, down: 1, distance: 10, spot: 40 });
  const offense = m.possession,
    defense = offense === m.home ? m.away : m.home;
  FB.applyLive(
    m,
    'scrimmage',
    {
      credits: [],
      quarter: 3,
      clock: 300,
      offense,
      defense,
      spot: 40,
      down: 1,
      distance: 10,
      type: 'run',
      gain: 4,
      text: 'A run for 4.',
      homeScore: m.homeScore,
      afterSpot: 44,
      afterDown: 2,
      afterDistance: 6,
      afterPossession: offense,
      awayScore: m.awayScore,
    },
    { seconds: 5, clock: 'running', used: 10, line: 14 },
  );
  const ev = m.events[m.events.length - 1];
  // twenty-four seconds of huddle and play clock went before the ball did
  assert.equal(ev.clock, 276, `stamped at ${ev.clock}`);
  assert.equal(m.clock, 271);
});

test('with the pocket going, the passer weighs getting out of it to buy time before running or throwing it away', () => {
  // (over snaps of a pass rush on an empty set, nobody of his open to throw to, so the pocket
  // goes on him deep in it, set straight back: he may still throw it away)
  let left = 0;
  const tally = [];
  for (const tag of seeds('book162', 12)) {
    const e = new FE.FootballLive();
    e.start(
      S.sampleSnap(tag, {
        offensePlay: 'empty-trey--dagger',
        defensePlay: 'dime-odd--cover-1-spy',
      }),
    );
    const start = e.startThrow.bind(e);
    e.startThrow = (p, to) => (to < 0 ? start(p, to) : undefined);
    let escapedAt = -1,
      ranAt = -1,
      thrownAt = -1,
      ahead = false,
      sackNote = '';
    for (let k = 0; k < 6000 && !e.result; k++) {
      e.step([]);
      const s = e.s;
      if (escapedAt < 0 && s.escaped) escapedAt = s.tick;
      if (ranAt < 0 && s.takeoff !== null) {
        ranAt = s.tick;
        // (the lane straight up in front of him, within a stride across: he steps up and runs
        // through it, nothing to get out of the pocket for)
        ahead = Math.abs(s.takeoff - e.acrossOf(s.players[s.qbSlot])) <= FC.STRIDE_BASE;
      }
      if (thrownAt < 0 && s.snap >= 0 && s.thrown >= s.snap) thrownAt = s.thrown;
      // (on a sack, the passer's last look at his feet and the rush on him)
      if (!s.sacked && s.ball.holder === s.qbSlot && s.snap >= 0) {
        const qb = s.players[s.qbSlot],
          near = Math.min(
            ...s.players
              .filter((o) => o.side !== qb.side && !o.down)
              .map((o) => Math.hypot(o.x - qb.x, o.z - qb.z)),
          );
        sackNote = ` (last: ${((s.tick - s.snap) * TICK).toFixed(2)}s, ${(-(qb.x - s.los) * s.attack).toFixed(1)} deep, nearest ${near.toFixed(1)} yd, drop z ${s.drop?.z})`;
      }
    }
    if (escapedAt < 0 && ranAt < 0) {
      const sn = e.s.snap;
      tally.push(
        thrownAt >= 0
          ? `thrown ${((thrownAt - sn) * TICK).toFixed(2)}s`
          : `${e.s.sacked ? 'sack' : e.s.phase} ${((e.s.tick - sn) * TICK).toFixed(2)}s${sackNote}`,
      );
      continue;
    }
    left++;
    // he gets out of it first, and only then runs for it or lets it go (or steps up through it)
    if (ahead && escapedAt < 0) continue;
    assert.ok(
      escapedAt >= 0 && (ranAt < 0 || ranAt > escapedAt),
      `${tag}: ran at ${ranAt}, out at ${escapedAt}`,
    );
    if (thrownAt >= 0 && (ranAt < 0 || thrownAt < ranAt))
      assert.ok(thrownAt > escapedAt, `${tag}: thrown at ${thrownAt}, out at ${escapedAt}`);
  }
  assert.ok(left > 0, `never got out of the pocket: ${tally.join(', ')}`);
});

// ---- loop 96 (hand-picked numbers out)

test('a pump fake holds a man till the ball would have left the hand and his reaction after, whatever his ball skills', () => {
  const e = reach(
      seeds('pumphold'),
      'gun-doubles--four-verts',
      'over--cover-3-match',
      (s) => s.snap >= 0 && s.tick > s.snap + 40,
    ),
    s = e.s,
    qb = s.players[s.qbSlot],
    at = s.players.find((p) => p.side === 0 && p.does?.do === 'route');
  for (const d of s.players)
    if (d.side === 1 && d.cover?.kind !== 'rush') d.facing = Math.atan2(qb.z - d.z, qb.x - d.x);
  qb.move = 'idle';
  qb.cool = s.tick;
  e.pumpFake(qb, at);
  const release = F.MOVES.throw.markers.release;
  let n = 0;
  for (const d of s.players) {
    if (d.side !== 1 || !(d.freeze > s.tick)) continue;
    const held = d.freeze - s.tick,
      hold = release + d.react / BD.freshness(d),
      spread = FC.startSpread(e.sk(d, 'reading'), 0) / TICK;
    assert.ok(Math.abs(held - hold) <= 4 * spread + 1, `${d.slot} held ${held} of ${hold}`);
    n++;
  }
  assert.ok(n > 0, 'nobody bit');
});

test('the passer slides at a shuffle and moves out at a jog, the gaits his feet throw from', () => {
  const e = reach(seeds('pace'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    qb = e.qb();
  s.drop = { x: s.drop.x, z: 0 };
  assert.equal(e.pocketPace(qb), Math.min(qb.top, F.MOVES.shuffle.cycleSpeed));
  s.drop = { x: s.drop.x, z: 7 };
  assert.equal(e.pocketPace(qb), Math.min(qb.top, F.MOVES.jog.cycleSpeed));
});

test('a catch: wet leather gives the hands less time to hold it by its grip, and does not move where they land; the catch kind is no roll on the hands', () => {
  const o = { hands: 80, move: 'catch-chest', off: 0.3, wet: false, speed: 18, seen: 1, turned: 0 },
    dry = { ...FC.handsFor(o) },
    wet = { ...FC.handsFor({ ...o, wet: true }) };
  assert.equal(wet.place, dry.place);
  assert.ok(Math.abs(wet.window / dry.window - FC.friction(true) / FC.friction(false)) < 1e-9);
  assert.equal(FC.handsFor({ ...o, kind: 'aggressive' }).place, dry.place);
});

test('an underneath zone man sits in the lane a body and an arm in front of the man he plays', () => {
  const e = reach(seeds('under'), 'gun-doubles--four-verts', 'stack--cover-3-buzz', live),
    s = e.s,
    d = s.players.find(
      (p) => p.side === 1 && p.cover?.kind === 'zone' && !p.cover.zone.startsWith('deep'),
    );
  assert.ok(d, 'no underneath zone man');
  const [lx, lz] = e.zoneSpot(d.cover.zone, d, d.cover.side ?? undefined),
    ex = e.relX(lx) + 1,
    ez = e.relZ(lz),
    [qx, qz] = e.relOf(e.qb()),
    [tx, tz] = e.underRoute(d, d.cover.zone, d.cover.side ?? null, ex, ez),
    toQ = Math.hypot(qx - ex, qz - ez);
  assert.ok(Math.abs(Math.hypot(tx - ex, tz - ez) - (d.arm + 2 * d.radius)) < 1e-6);
  // on the line to the passer
  assert.ok(Math.abs((tx - ex) * (qz - ez) - (tz - ez) * (qx - ex)) / toQ < 1e-6);
});

test('kick cover lanes split the ground the returner can reach, no wider apart than the field holds them', () => {
  const e = new FE.FootballLive();
  e.start(S.sampleKick('kickoff', 'lanes', {}, [78, 78]));
  const s = e.s;
  assert.ok(until(e, (st) => st.kick && st.kick.at >= 0 && st.tick > st.kick.at + 30));
  const cover = s.players.filter((p) => p.side === 0 && p.does?.do === 'cover' && !p.down),
    men = s.players.filter((p) => p.side === 0 && p.does?.do === 'cover').length,
    across = cover.map((p) => e.acrossOf(p)).sort((a, b) => a - b);
  assert.ok(cover.length > 4);
  // fanned across the field, none bunched on another's lane and none outside the field
  for (let i = 1; i < across.length; i++)
    assert.ok(
      across[i] - across[i - 1] < (2 * FIELD.width) / (men + 1),
      `${across[i] - across[i - 1]}`,
    );
  for (const z of across) assert.ok(Math.abs(z) <= FIELD.width / 2, `${z}`);
});

// ---- loop 96 (bodies carried on)
test("a guard riding an edge rusher's arc brakes into the passer's depth: his plant stops him by it, never a dead stop from a run", () => {
  // (every guard who rides an arc back, over a spread of snaps)
  let rides = 0;
  for (const [seed, off, def] of [
    ...seeds('g', 8).map((x) => [x, 'strong-i--smash', 'okie--cover-4']),
    ...seeds('arc', 10).map((x) => [x, 'gun-doubles--four-verts', 'over--cover-3-match']),
  ]) {
    const e = snap(seed, off, def),
      s = e.s;
    if (!until(e, (st) => st.snap >= 0 && st.read === 'pocket')) continue;
    const qb = e.qb(),
      depth = (p) => -e.downOf(p),
      grip = BD.gripOf(s.field),
      guards = s.players.filter((p) => p.side === 0 && (p.spot === 'LG' || p.spot === 'RG'));
    let deepest = 0;
    const reachBy = guards.map(() => 0),
      rode = guards.map(() => false);
    for (let k = 0; k < 300 && !e.result && s.thrown < 0 && s.read === 'pocket'; k++) {
      e.step([]);
      deepest = Math.max(deepest, depth(qb));
      guards.forEach((guard, i) => {
        // (a man knocked off his feet slides on the ground: no plant of his to brake with)
        if (guard.down) return;
        // how fast he is going deeper, and where his plant would stop him from it
        const back = -guard.vx * s.attack,
          stop = back > 0 ? BD.brake(guard, back, Infinity, grip)[2] : 0;
        if (back > 3) rode[i] = true;
        reachBy[i] = Math.max(reachBy[i], depth(guard) + stop);
      });
    }
    guards.forEach((guard, i) => {
      if (!rode[i]) return;
      rides++;
      // (to the passer's depth, the two of them beside each other on it)
      assert.ok(
        reachBy[i] <= deepest + guard.radius + qb.radius,
        `${seed} ${guard.spot} ${reachBy[i]} v ${deepest}`,
      );
    });
  }
  assert.ok(rides > 0, 'a guard rides an arc back');
});

test('a blocker who pancakes his man, and a man on the ground, carry on the speed they had till their legs or the ground stop them', () => {
  const e = reach(seeds('pull', 4), 'gun-doubles--four-verts', 'over--cover-3-match', live),
    s = e.s,
    o = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    d = s.players.find((p) => p.side === 1 && p.position === 'DL');
  e.unlock(o);
  e.unlock(d);
  // the blocker in his pancake, going back at a run: he goes on, slower each tick, to a stop
  RN.start(o, F.MOVES, 'pancake', s.tick, { partner: d.slot, force: true });
  o.vx = -5;
  o.vz = 0;
  let x = o.x,
    v = 5,
    went = 0;
  for (let k = 0; k < 30; k++) {
    e.pairs();
    const now = speed(o);
    assert.ok(now <= v + 1e-9, `${k}: ${now} after ${v}`);
    went += Math.abs(o.x - x);
    x = o.x;
    v = now;
  }
  assert.ok(went > 0.5 && v < 0.5, `${went} ${v}`);
  // a man on the ground slides on and the ground takes the speed out of him
  d.down = true;
  d.upAt = s.tick + 1000;
  RN.start(d, F.MOVES, 'on-ground', s.tick, { force: true });
  d.vx = 4;
  d.vz = 0;
  const from = d.x;
  for (let k = 0; k < 60; k++) e.bodies();
  assert.ok(d.x - from > 0.3 && speed(d) === 0, `${d.x - from} ${speed(d)}`);
});

// ---- loop 97
test('a local lane read stops once a body closes the first step', () => {
  const { e, p } = carrierAt('lane-early-out', 2);
  e.localPlayers[0] = { x: p.x + 0.2, z: p.z, vx: 0, vz: 0, radius: 0.6, pressure: 0 };
  e.localPlayers[1] = {
    get x() {
      assert.fail('the lane already has no room');
    },
  };
  e.localCount = 2;
  assert.equal(e.localClearance(p.x, p.z, 4, 0, 0.65), 0);
});

test("a passer weighing his feet sees each rusher in a block as square on his way to the spot as the play's roll will have him there", () => {
  // the men on him a step off: across his way to the passer where he stands, round off it once
  // the passer is well across from him (`squareAt`); the read's odds at each spot are the play's
  // roll (`FC.rushWin`) on each man that square, a man by him all but sure
  const e = reach(
      seeds('feetrush'),
      'gun-doubles--four-verts',
      'over--cover-3-match',
      (s) => s.snap >= 0 && s.read === 'pocket' && s.setAt >= 0,
    ),
    s = e.s,
    qb = e.qb();
  let d = null;
  for (let k = 0; k < 90 && !d && !e.result; k++) {
    d = s.players.find((o) => o.side !== qb.side && e.showsRush(o) && e.blockOf(o)) ?? null;
    if (!d) e.step([]);
  }
  assert.ok(d, 'a rusher in a block');
  // (the man as the passer knows him, where he last saw him)
  const d0 = d;
  d = e.known(qb, d0);
  const blk = e.blockOf(d),
    blockers = blk.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]),
    tries = e.moveTries(d, blockers, blk);
  // each man's share square on him is the play's roll on him as the block stands
  blockers.forEach((b, i) => {
    if (tries.win[i] > 0)
      assert.ok(
        Math.abs(
          tries.win[i] - FC.rushWin(e.sk(d, 'passRush'), e.sk(b, 'passBlock'), e.heldFor(blk)),
        ) < 1e-12,
        'square: the rating chance',
      );
  });
  let seen = 0;
  for (let dz = -12; dz <= 12; dz += 2) {
    const x = qb.x,
      z = qb.z + dz,
      sh = e.shedOdds(d0, qb, x, z, true, 5);
    if (!sh || sh.need || sh.odds >= 1 || sh.screen) continue;
    let want = 1,
      next = 1;
    blockers.forEach((b, i) => {
      const sq = e.squareAt(d, b, x, z);
      want *= (1 - (1 - tries.win[i]) * sq) * tries.by[i];
      next *= (1 - (1 - tries.later[i]) * sq) * tries.by[i];
    });
    assert.ok(Math.abs(sh.odds - want) < 1e-12, `${dz}: ${sh.odds} v ${want}`);
    assert.ok(Math.abs(sh.rise - Math.max(0, next - want)) < 1e-12, `${dz}: rise`);
    seen++;
  }
  assert.ok(seen > 0, 'spots weighed');
  // a spot well across from him takes the man on him off his way (the passer where he stands:
  // the man across it)
  const sq = (z) => Math.max(...blockers.map((b) => e.squareAt(d, b, qb.x, z)));
  assert.ok(Math.min(sq(qb.z - 12), sq(qb.z + 12)) < sq(qb.z), 'off his way across from him');
  // a man nobody has met yet meets him square on his way
  const far = e.moveOdds(d, blockers, null, qb.x, qb.z + 30, false).odds,
    near = e.moveOdds(d, blockers, null, qb.x, qb.z, false).odds;
  assert.equal(far, near, 'met square wherever the spot');
});

test('a passer reads coverage closing only after he shows run', () => {
  const e = reach(
      seeds('showrun'),
      'gun-doubles--four-verts',
      'over--cover-3-match',
      (s) => s.snap >= 0 && s.read === 'pocket' && s.setAt >= 0,
    ),
    s = e.s,
    qb = e.qb(),
    d = s.players.find((p) => p.side !== qb.side && !e.showsRush(p));
  assert.ok(d, 'a cover defender');
  for (const p of s.players) e.unlock(p);
  [qb.vx, qb.vz] = [0, 0];
  assert.ok(!e.showsRun(qb));
  e.readLocalField(qb);
  const sample = e.localPlayers[s.players.filter((p) => p !== qb).indexOf(d)];
  assert.equal(sample.pressure, 0);
  [qb.x, qb.z] = e.field(s, FE.LINE_FRONT, 0);
  assert.ok(e.showsRun(qb));
  e.readLocalField(qb);
  assert.equal(sample.pressure, d.arm);
});

test("a man of the catcher's who gets into a defender's way anywhere on it to the catch has him, not only a step out from him", () => {
  const e = reach(seeds('escort'), 'gun-doubles--four-verts', 'over--cover-3-match', live),
    s = e.s,
    [r, o] = s.players.filter((p) => p.side === 0 && p.position === 'WR'),
    d = s.players.find((p) => p.side === 1 && p.position === 'CB');
  for (const p of s.players) if (p !== r && p !== o && p !== d) p.down = true;
  const place = (p, down, across) => {
    [p.x, p.z] = e.field(s, down, across);
    p.vx = p.vz = 0;
  };
  // the defender ten yards up the field from the catch, the blocker a yard in front of the
  // catcher on the defender's way to him: nowhere near the defender's first steps
  place(r, -2, 10);
  place(d, 8, 10);
  place(o, -1, 10);
  e.afterCatch(r, r.x, r.z, 0);
  assert.ok(Number.isFinite(e.acLate[d.slot]), 'the blocker has him on his way');
});

test("a rusher in a block the passer's legs go by is off it only with no blocker's hands inside on him and none back in front of him in time, as the block itself has it", () => {
  let e = null;
  for (const seed of seeds('insidehands')) {
    const t = snap(seed, 'gun-doubles--four-verts', 'over--cover-3-match');
    const at = (s) =>
      s.snap >= 0 &&
      s.ball.holder === s.qbSlot &&
      s.players.some((d) => d.side === 1 && t.showsRush(d) && t.blockOf(d));
    if (until(t, at)) {
      e = t;
      break;
    }
  }
  assert.ok(e, 'a rusher in a block');
  const s = e.s,
    qb = e.qb(),
    d = s.players.find((p) => p.side === 1 && e.showsRush(p) && e.blockOf(p)),
    blk = e.blockOf(d),
    mine = blk.members.filter((m) => m.side === 0),
    b = s.players[mine[0].slot];
  // a spot straight away from his blocker: no blocker in his way to it
  const x = d.x + (d.x - b.x) * 3,
    z = d.z + (d.z - b.z) * 3;
  for (const m of mine) m.lev.inside = false;
  assert.equal(e.shedOdds(d, qb, x, z, true), null, 'by him with nobody inside: free');
  // a blocker whose feet get him back onto the man's way before the passer gets there is in it
  assert.notEqual(e.shedOdds(d, qb, x, z, true, 5), null, 'walled off in time: held');
  assert.equal(e.shedOdds(d, qb, x, z, true, 0), null, 'not back in front in time: free');
  mine[0].lev.inside = true;
  assert.notEqual(e.shedOdds(d, qb, x, z, true), null, 'hands inside on him: held');
});

test('a jersey grab pulls the two men at each other along the arm between them, as hard each way, and takes away no more than the gap opening', () => {
  const e = reach(seeds('grab'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    r = s.players.find((p) => p.side === 0 && p.position === 'WR'),
    d = s.players.find((p) => p.side === 1 && p.position === 'CB'),
    place = BD.placement;
  BD.placement = () => [0, 0];
  try {
    // the cover man inside the man, a step up the field of him running by him, and a step behind
    // him beaten: the gap between them opening both times
    for (const [dx, dv, rv] of [
      [0.4, [9.5, 1], [6.5, 2.5]],
      [-0.4, [5, 0], [8, 0]],
    ]) {
      [r.x, r.z, r.vx, r.vz] = [0, 0, ...rv];
      [d.x, d.z, d.vx, d.vz] = [dx, 0.5, ...dv];
      const l = Math.hypot(r.x - d.x, r.z - d.z),
        [ux, uz] = [(r.x - d.x) / l, (r.z - d.z) / l],
        apart = (r.vx - d.vx) * ux + (r.vz - d.vz) * uz,
        before = [r.kg * r.vx + d.kg * d.vx, r.kg * r.vz + d.kg * d.vz],
        pull = e.jerseyGrab(d, r, l, Math.max(apart, 0.5), true);
      assert.ok(pull > 0, 'it takes hold');
      // as hard each way: their momentum together is what it was
      assert.ok(Math.abs(r.kg * r.vx + d.kg * d.vx - before[0]) < 1e-6);
      assert.ok(Math.abs(r.kg * r.vz + d.kg * d.vz - before[1]) < 1e-6);
      // along the arm, and only a pull: the gap stops opening at most, never closes on it
      const after = (r.vx - d.vx) * ux + (r.vz - d.vz) * uz;
      assert.ok(after >= -1e-9 && after < apart, `${apart} -> ${after}`);
      const across = (r.vx - rv[0]) * uz - (r.vz - rv[1]) * ux;
      assert.ok(Math.abs(across) < 1e-9, 'along the arm');
    }
  } finally {
    BD.placement = place;
  }
});

test('a cover man who can only tackle the catch plays the man from where his hands get to it, not where it would come down to his own chest', () => {
  // (every cover man reading a throw, over a spread of throws)
  const P = FE.FootballLive.prototype,
    cut = P.cutOff;
  let checked = 0;
  for (const seed of seeds('tocatch', 16)) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-1'),
      s = e.s;
    // (once a defender has had the ball in his eyes a reaction: then he knows whom it is for)
    if (
      !until(
        e,
        (st) =>
          st.ball.state === 'pass' &&
          st.thrown >= 0 &&
          st.players.some((p) => p.side === 1 && !p.down && e.meantFor(p)),
      )
    )
      continue;
    for (const d of s.players.filter((p) => p.side === 1 && !p.down)) {
      const r = e.meantFor(d);
      if (!r) continue;
      const first = e.handsFirst(d, r, e.comesDown(d));
      if (first < 0) continue;
      let after = null;
      P.cutOff = function (p, c, x, z, vx, vz, a) {
        if (p === d) after = a;
        return cut.call(this, p, c, x, z, vx, vz, a);
      };
      try {
        e.toCatch(d);
      } finally {
        P.cutOff = cut;
      }
      assert.ok(Math.abs(after - (first - s.tick) / 60) < 1e-9, `${seed} ${d.spot}: ${after}`);
      checked++;
    }
  }
  assert.ok(checked > 0, 'a cover man read the throw');
});

// ---- loop 98

test('a man on his way goes round a teammate and a man locked in a block in his way, and takes on only a free man of theirs', () => {
  const e = reach(seeds('roundmates'), 'gun-doubles--four-verts', 'over--cover-3-match', live),
    s = e.s,
    p = s.players.find((o) => o.side === 1 && o.position === 'S'),
    mate = s.players.find((o) => o.side === 1 && o !== p && o.position === 'CB'),
    [foe, other] = s.players.filter((o) => o.side === 0 && o.position === 'WR');
  // everyone else well out of the way, on his feet
  s.players.forEach((o, i) => {
    if (o === p) return;
    [o.x, o.z] = [-40 + i * 3, -24];
    o.vx = o.vz = 0;
    o.down = false;
  });
  s.blocks = [];
  // what he sees of them is where they are
  const seeNow = () => {
    BD.fill(s.trail, s.players, s.tick);
    e.seenState = null;
  };
  // flat out at a spot 10 yards on, a man a yard and a half in front of him: no room to get round
  [p.x, p.z, p.vx, p.vz, p.facing] = [0, 0, 9, 0, 0];
  const ahead = (o) => {
    [o.x, o.z, o.vx, o.vz] = [1.5, 0.2, 0, 0];
  };
  const way = (o) => {
    ahead(o);
    seeNow();
    const [x, z] = e.roundBody(p, 10, 0);
    [o.x, o.z] = [-40, -24];
    return { round: x !== 10 || z !== 0, pace: e.roundPace };
  };
  const free = way(foe);
  assert.ok(!free.round, 'a free man of theirs he takes on');
  const mine = way(mate);
  assert.ok(mine.round && mine.pace < 9, 'his own man he goes round, eased to get clear');
  s.blocks = [{ members: [{ slot: foe.slot }, { slot: other.slot }] }];
  const locked = way(foe);
  assert.ok(locked.round && locked.pace < 9, 'a man locked in a block he goes round, eased');
  s.blocks = [];
});

test("a chaser's read of a man running for the sideline keeps the run on the field: on down the line, his feet inside it", () => {
  const e = reach(seeds('sideline'), 'gun-doubles--four-verts', 'over--cover-3-match', live),
    s = e.s,
    edge = FIELD.width / 2 - 0.12 / FC.YARD,
    p = s.players.find((o) => o.side === 1 && o.position === 'S'),
    c = s.players.find((o) => o.side === 0 && o.position === 'WR');
  // the man 6 yards from the sideline going hard for it, the chaser ten yards up the field
  [c.x, c.z, c.vx, c.vz] = [0, edge - 6, 3, 8];
  [p.x, p.z, p.vx, p.vz] = [10, edge - 14, 0, 0];
  // (his arms on him: a wrap's lineup and his arm off the man's spot, `cutOff`)
  const arms = FE.TACKLE_LINEUP + p.arm,
    them = e.known(p, c),
    t = e.cutOffIn(p, them, c.x, c.z, c.vx, c.vz, 0, 2.5, arms),
    [x, z] = e.cutOff(p, them, c.x, c.z, c.vx, c.vz, 0);
  assert.ok(Number.isFinite(t), 'he gets to the man on the field');
  assert.ok(Math.abs(z) <= edge + 1e-9, `on the field: ${z}`);
  assert.ok(
    BD.timeTo(p, x, z, s.field, false, Infinity, arms) <= t + 1e-6,
    'his legs get him there in time',
  );
  // no earlier point on that run is one he makes: the soonest bound holds on the bent run
  // (the man on his way as the chaser knows his legs, on down the line once he gets to it)
  const at = (u) => e.onWay(them, c.x, c.z, c.vx, c.vz, u);
  for (let u = 0; u < t - 1 / 60; u += 1 / 60) {
    const [qx, qz] = at(u);
    assert.ok(BD.timeTo(p, qx, qz, s.field, false, Infinity, arms) > u, `not by ${u.toFixed(2)}`);
  }
  // the run that turns for the goal stays inside the line too
  const g = s.attack * e.goal();
  [c.x, c.z, c.vx, c.vz, c.facing] = [0, edge - 2, 1, 9.5, Math.PI / 2];
  [p.x, p.z] = [g * 6, edge - 10];
  const [, uz] = e.meetRun(p, c, g);
  assert.ok(Math.abs(uz) <= edge + 1e-9, `the turn for the goal on the field: ${uz}`);
});

test("a kicker goes back as the last man on the returner's line to the goal, as far short of the ball as the returner runs while he turns to run with him, flat out", () => {
  const e = new FE.FootballLive();
  e.start(S.sampleKick('punt', 'lastman', {}, [78, 78]));
  assert.ok(until(e, (s) => s.kick && s.kick.at >= 0 && s.tick > s.kick.at + 30));
  const s = e.s,
    k = s.kick,
    p = s.players[k.by],
    P = FE.FootballLive.prototype,
    [go, round] = [P.go, P.roundBody];
  // (where he reads it all before his legs take this tick's step)
  const [lx, lz] = e.landing(p),
    r = s.players[k.returner],
    turning =
      BD.topOf(e.known(p, r)) * ((p.react * TICK) / BD.freshness(p) + Math.PI / 2 / BD.spinRate(p));
  let to = null;
  P.roundBody = function (q, x, z) {
    this.roundPace = Infinity;
    return [x, z];
  };
  P.go = function (q, x, z, want) {
    if (q === p) to = [x, z, want];
    return go.call(this, q, x, z, want);
  };
  try {
    e.kickJob(p, false);
  } finally {
    [P.go, P.roundBody] = [go, round];
  }
  assert.ok(to, 'he goes somewhere');
  assert.ok(Math.abs(to[0] - (lx - s.attack * turning)) < 1e-9, `${to[0]} ${lx} ${turning}`);
  assert.ok(Math.abs(to[1] - lz) < 1e-9, 'on the returner’s line');
  assert.equal(to[2], p.top);
});

test("a run fit's race to his depth runs each rival's legs only past his own time, and fits the same as running them all out", () => {
  const play = (bounded) => {
    const time = BD.timeTo;
    if (!bounded)
      BD.timeTo = (b, x, z, f, react, want, within) => time(b, x, z, f, react, want, within);
    try {
      const e = snap('fitbound', 'i-form-pro--power', 'over--cover-1');
      const out = [];
      for (let k = 0; k < 6000 && !e.result; k++) {
        e.step([]);
        for (const p of e.s.players) if (p.side === 1) out.push(p.x, p.z);
      }
      return { out, text: e.result.event.text };
    } finally {
      BD.timeTo = time;
    }
  };
  const a = play(true),
    b = play(false);
  assert.equal(a.text, b.text);
  assert.deepEqual(a.out, b.out);
});

test('the lead back going by the passer in a handoff is no mesh: the ball is held out to one back', () => {
  // (a fullback leading through the mesh once showed the ball in his hands first, and the
  // defense ran him down as the man with it, then switched to the back who got it)
  let rides = 0;
  for (const seed of seeds('eyes', 6)) {
    const e = snap(seed, 'i-form-pro--power', 'over--cover-1'),
      shown = new Set();
    for (let k = 0; k < 900 && !e.result; k++) {
      e.step([]);
      const s = e.s;
      if (s.rideAt >= 0) shown.add(s.meshShown);
    }
    const s = e.s;
    if (s.handedTo < 0) continue;
    rides++;
    assert.deepEqual([...shown], [s.handedTo], `${seed}: shown ${[...shown]}`);
  }
  assert.ok(rides >= 3, `${rides} handoffs`);
});

test('a defender sees the ball change hands only once the man with it is in his eyes or close enough to feel', () => {
  // (every change of hands over a spread of snaps: a handoff, a catch, a keep off a ride)
  let gated = 0;
  for (const [seed, play] of seeds('eyes', 6).flatMap((x) => [
    [x, 'i-form-pro--power'],
    [x, 'gun-doubles--four-verts'],
    [x, 'gun-doubles--zone-read'],
  ])) {
    const e = snap(seed, play, 'over--cover-1'),
      track = e.trackRunner.bind(e);
    // (the read pulled: a keep out of the ride, the ball changing hands from the back it
    // showed to the passer)
    if (play.endsWith('zone-read')) e.give = () => false;
    // (the men where they are as he looks, in the tick: `trackRunner`)
    let seen = [];
    e.trackRunner = () => {
      seen = e.s.players.map((p) => ({ x: p.x, z: p.z, facing: p.facing }));
      return track();
    };
    for (let k = 0; k < 900 && !e.result; k++) {
      e.step([]);
      const s = e.s;
      if (s.runnerAt !== s.tick || s.runnerPrev < 0 || s.runnerWas < 0) continue;
      // the tick it changes hands: each man on defense who doesn't have it in his eyes yet goes
      // on with the man he had, and gets it only once it comes into them
      for (const p of s.players) {
        if (p.side === s.poss) continue;
        const o = seen[s.runnerWas],
          me = seen[p.slot],
          eyes = s.runnerEyes[p.slot] ?? -1,
          off = Math.abs(RN.wrap(RN.heading(o.x - me.x, o.z - me.z) - me.facing)),
          near =
            Math.hypot(o.x - me.x, o.z - me.z) < p.arm + p.radius + s.players[s.runnerWas].radius;
        assert.equal(eyes >= 0, off < e.cone(p) || near, `slot ${p.slot}`);
        if (eyes < 0 && s.runnerWas !== s.catcher) {
          gated++;
          assert.equal(e.runnerSeen(p), s.runnerPrev, 'still on the man he had');
        }
      }
    }
  }
  assert.ok(gated > 0, 'some man had his back to the change');
});

test("a man's ratings put him on what college bodies measure, his build and all: his weight and strength never scale his speed again", () => {
  const f = { unit: 0.9144, footing: 1.3 },
    base = {
      height: 74,
      wingspan: 76,
      strength: 70,
      speed: 99,
      firstStep: 99,
      agility: 99,
      lateral: 70,
      vertical: 70,
      awareness: 70,
      stamina: 70,
    },
    light = BD.physique({ ...base, weight: 175 }, f),
    heavy = BD.physique({ ...base, weight: 310, strength: 95 }, f);
  // the fastest rating is the fastest a college body runs, light or heavy: never past it
  assert.ok(Math.abs(light.top * f.unit - BD.SPRINT[1]) < 1e-9, `${light.top * f.unit}`);
  for (const k of ['top', 'accel', 'plant']) assert.ok(Math.abs(heavy[k] - light[k]) < 1e-9, k);
});

test("a deep zone's area is the ground his legs cover in a deep ball's flight, and with nobody in it he leans with the passer's eyes", () => {
  const e = snap('deep2', 'gun-doubles--four-verts', 'over--cover-1'),
    s = e.s;
  for (let k = 0; k < 30; k++) e.step([]);
  const qb = e.qb(),
    d = s.players.find((p) => p.side !== s.poss && p.position === 'S'),
    lx = qb.x + s.attack * 16,
    lz = qb.z;
  // a man running by him is in his area; one across the field and far behind him is not
  const wr = s.players.find((p) => p.side === s.poss && p.position === 'WR');
  assert.ok(e.inDeepReach(d, wr, d.x + s.attack * 2, d.z, 0, 0));
  assert.ok(
    !e.inDeepReach(d, wr, d.x + s.attack * 40, d.z + (d.z > 0 ? -45 : 45), s.attack * 9, 0),
  );
  // the passer's eyes down the field to one side: on their line at his depth
  const was = qb.facing;
  try {
    qb.facing = Math.atan2(10, 16 * s.attack);
    const [x, z] = e.deepRest(lx, lz),
      t = (lx - qb.x) / Math.cos(qb.facing);
    assert.equal(x, lx);
    assert.ok(Math.abs(z - (qb.z + Math.sin(qb.facing) * t)) < 1e-9, `${z}`);
    // looking back at his own goal: he stays on his landmark
    qb.facing = Math.atan2(0, -s.attack);
    assert.deepEqual(e.deepRest(lx, lz), [lx, lz]);
  } finally {
    qb.facing = was;
  }
});

test('stamina wears a starter down over a drive so staffs spell men: no breath on the field, back on the bench, in a timeout and between quarters', () => {
  // a snap's toll on an average body: a lineman's block, a receiver's route, a punt's coverage
  const block = 3 * FC.toll(1, 0.3, 0.9),
    route = 6 * FC.toll(1, 0.85, 0),
    cover = 10 * FC.toll(1, 0.95, 0.1);
  for (const [what, t] of [
    ['block', block],
    ['route', route],
  ])
    assert.ok(t > 0.02 && t < 0.06, `${what} costs ${t}`);
  assert.ok(cover > 0.1 && cover < 0.14, `the coverage costs ${cover}`);
  // a drive at the offense's own tempo: the walk back, the huddle and the line give nothing back
  const m = match('stamina'),
    p = m.teams[m.possession].players.find((q) => q.position === 'OL');
  for (let i = 0; i < 6; i++) {
    const had = m.energy[p.id] ?? 1;
    FB.spendLive(m, { [p.id]: had - block }, 6, m.quarter);
  }
  const drive = m.energy[p.id] ?? 1;
  assert.ok(Math.abs(drive - (1 - 6 * block)) < 0.004, `after the drive ${drive}`);
  // a timeout gives him some back, a series on the bench all of it but the little the drive wore
  FB.timeout(m, m.possession);
  const stopped = m.energy[p.id] ?? 1;
  assert.ok(stopped > drive + 0.05, `the timeout: ${drive} to ${stopped}`);
  for (let i = 0; i < 6; i++) FB.spendLive(m, {}, 6, m.quarter);
  assert.ok((m.energy[p.id] ?? 1) > 0.97, `after the bench ${m.energy[p.id]}`);
  // the end of a quarter gives everyone on the field his breath too
  m.energy[p.id] = 0.7;
  const q = m.quarter;
  m.quarter = q + 1;
  FB.spendLive(m, { [p.id]: 0.7 }, 6, q);
  assert.ok((m.energy[p.id] ?? 1) > 0.85, `after the break ${m.energy[p.id]}`);
});

test('a tired man is spelled, but not in crunch time; and a throw never tires', () => {
  const m = match('crunch'),
    school = m.home,
    depth = m.teams[school].players.filter((p) => p.position === 'RB');
  for (const p of depth) m.energy[p.id] = 1;
  const starter = FB.liveLineup(m, school, [{ spot: 'RB', position: 'RB' }], () => 0)[0].athlete;
  m.energy[starter.id] = 0.5;
  const spelled = FB.liveLineup(m, school, [{ spot: 'RB', position: 'RB' }], () => 0)[0].athlete;
  assert.notEqual(spelled.id, starter.id, 'a winded back comes out');
  // the fourth quarter, a score apart: the staff keeps its starters on
  Object.assign(m, { quarter: 4, homeScore: 14, awayScore: 10 });
  const late = FB.liveLineup(m, school, [{ spot: 'RB', position: 'RB' }], () => 0)[0].athlete;
  assert.equal(late.id, starter.id, 'he plays the drive out');
  // a spent passer throws as he does fresh; his legs and other skills feel it
  for (const k of ['shortAccuracy', 'mediumAccuracy', 'deepAccuracy', 'armStrength'])
    assert.equal(FC.tiredAt(k, 80, 0.7), 80, k);
  assert.ok(FC.tiredAt('tackle', 80, 0.7) < 80, 'a tackle tires');
  assert.ok(Math.abs(BD.freshness({ energy: 0, balance: 1, signal: 0, shoved: 0 }) - 0.7) < 1e-9);
});

test("every read of a man's speed is his tired speed: an opponent's tiredness is seen as it is, and no read takes his fresh top", () => {
  const e = snap('tired-read', 'i-form-twins--outside-zone-weak', 'odd-under--two-read'),
    d = e.s.players.find((p) => p.side === 1),
    o = e.s.players.find((p) => p.side === 0 && p.position === 'RB');
  for (const left of [0.97, 0.9, 0.6]) {
    o.energy = left;
    e.viewTick = -1;
    const k = e.known(d, o);
    assert.equal(k.energy, left, 'his tiredness as it is');
    assert.ok(Math.abs(BD.topOf(k) / BD.topOf(o) - k.top / o.top) < 1e-9, 'his tired top');
  }
  // a read multiplying or dividing by a man's top speed takes his tired top (`topOf`) or
  // freshness; his fresh top stays only in his own run's commands and an upper bound
  const src = require('node:fs').readFileSync(
    path.join(__dirname, '..', 'lib/dynasty/live/football-engine.ts'),
    'utf8',
  );
  assert.ok(!/WINDED_LOOKS/.test(src), 'tiredness seen in steps is back');
  const raw = src
    .split('\n')
    .filter((l) => /[/*] ?\(?[\w.]+\.top\b/.test(l) && !/freshness|topOf/.test(l))
    .filter((l) => !/this\.drive\(/.test(l) && !/\(d - TACKLE_REACH\) \/ o\.top < mine/.test(l));
  assert.deepEqual(raw, []);
});

test("a staff expects a man's next snap to cost his legs what his last live snap did, not a table by position", () => {
  const m = match('lasttoll'),
    p = m.teams[m.home].players.find((q) => q.position === 'OL'),
    before = FB.legsAfter(m, p, true);
  // a live snap that cost him a fifth of his reserve
  FB.spendLive(m, { [p.id]: 0.8 }, 6, m.quarter);
  const had = m.energy[p.id] ?? 1,
    expect = FB.legsAfter(m, p, true),
    rested = FB.legsAfter(m, p, false);
  // the next snap costs him the same fifth, before his breath between snaps
  assert.ok(expect < rested, `${expect} ${rested}`);
  const m2 = match('lasttoll'),
    q = m2.teams[m2.home].players.find((r) => r.id === p.id);
  m2.energy[q.id] = had;
  m2.wear = { ...m.wear };
  FB.spendLive(m2, { [q.id]: had - 0.2 }, 6, m2.quarter);
  m2.energy[q.id] = had;
  assert.ok(Math.abs(FB.legsAfter(m2, q, true) - expect) < 1e-9);
  assert.notEqual(before, expect);
});

test('a run fit whose legs never get him to his gap reads the back at the sideline at most, never past it, and goes somewhere on the field', () => {
  // his legs read as never getting anywhere (`timeTo` Infinity): the back's run as he is going
  // ends at the sideline and goes on down it, so the fit's spot stays on the field
  const timeTo = BD.timeTo;
  let calls = 0,
    checked = 0;
  try {
    for (const seed of seeds('fit-never', 6)) {
      const e = snap(seed, 'i-form-twins--outside-zone-weak', 'odd-under--two-read'),
        force = e.s.players.find((p) => p.side === 1 && p.does?.fit?.gap === 'force');
      if (!force) continue;
      // (the fit's own reads, his legs to a spot with no more asked: `timeTo(p, x, z, field)`)
      BD.timeTo = (b, ...a) =>
        b.slot === force.slot && a.length === 3 ? (calls++, Infinity) : timeTo(b, ...a);
      const go = e.go.bind(e);
      e.go = (p, x, z, ...r) => {
        assert.ok(Number.isFinite(x) && Number.isFinite(z), `${p.spot} sent to ${x}, ${z}`);
        return go(p, x, z, ...r);
      };
      for (let k = 0; k < 600 && !e.result; k++) {
        e.step([]);
        for (const p of e.s.players)
          assert.ok(Number.isFinite(p.x + p.z + p.vx + p.vz), `${p.spot} at ${p.x}, ${p.z}`);
      }
      BD.timeTo = timeTo;
      checked++;
    }
  } finally {
    BD.timeTo = timeTo;
  }
  assert.ok(checked >= 3, `${checked} snaps with a force fit`);
  assert.ok(calls > 0, 'the force fit read his legs');
});

test('a man near a spot he is going past gets to it on his legs: he slows to what his plant can bend onto it, never looping round it forever', () => {
  // a linebacker going away at 3.5 m/s, his gap a yard behind him (the snap that looped for
  // ever and sent him to a spot past the sideline)
  const b = {
      x: 2.3980585789748363,
      z: -10.554294823107389,
      vx: 1.6593062358150925,
      vz: 3.061031749913291,
      facing: 0.6092938602029603,
      top: 11.009040536599592,
      accel: 15.111747395211962,
      turn: 12.484848484848484,
      plant: 11.46636973408627,
      slide: 5.87148828618645,
      backpedal: 6.880650335374744,
      energy: 0.9338956847777751,
      balance: 1,
      react: 7,
    },
    f = { unit: 0.9144, footing: 1.3 },
    t = BD.timeTo(b, 2.6559793143385093, -11.58361121996467, f, false);
  assert.ok(t > 0.3 && t < 1, `${t} s to a spot a yard behind him`);
  // a spot a second on along his way: nothing bends there, he only speeds up to it
  const ahead = BD.timeTo(b, b.x + b.vx, b.z + b.vz, f, false);
  assert.ok(ahead < 0.65, `${ahead} s to a spot just ahead`);
});

test("a jet sweep's motion is timed to the passer free to give it: the snap in his hands and his take of it played out, so the jet man gets the ball", () => {
  for (const seed of ['pb14', 'pc14', 'pd14', 'jet-0', 'jet-1']) {
    const e = snap(seed, 'empty-trey--jet-sweep', 'over--cover-1-spy'),
      events = [];
    for (let k = 0; k < 600 && !e.result; k++) {
      e.step([]);
      events.push(...e.events);
    }
    if (!events.some((x) => x.t === 'snap')) continue;
    assert.ok(
      events.some((x) => x.t === 'handoff'),
      `${seed}: ${events
        .map((x) => x.t)
        .filter((t) => t !== 'move' && t !== 'block')
        .join(' ')}`,
    );
  }
});

test("a dive round a runner's legs trips him when it can't hold him: the speed its arms take out of his legs is more than his footing stands", () => {
  const e = snap('dive-trip', 'gun-doubles--inside-zone', 'over--cover-3-sky', [92, 65]),
    p = e.s.players.find((x) => x.side === 1 && x.position === 'S'),
    c = e.s.players.find((x) => x.side === 0 && x.position === 'RB'),
    unit = e.s.field.unit,
    rel = 13,
    stand = c.steady * e.s.field.footing * BD.freshness(c);
  // round both legs at full speed going away: the arms can't stop him dead
  assert.equal(FC.wrapHolds(p, c, 1, rel, 1, unit), false);
  const took = FC.wrapTakes(p, c, 1, rel, 1, unit) / unit;
  assert.ok(took > stand, `${took} taken out of his legs against ${stand} his footing stands`);
  // the less of him the arms get round, the less they take, and never more than the speed between
  assert.ok(FC.wrapTakes(p, c, 0.3, rel, 1, unit) < FC.wrapTakes(p, c, 1, rel, 1, unit));
  assert.ok(FC.wrapTakes(p, c, 1, 0.5, 0, unit) <= 0.5);
  assert.equal(FC.wrapTakes(p, c, 0, rel, 1, unit), 0);
});

// ---- loop 99: the move list

test('a snap with a huddle gathers each side off the ball, breaks it, jogs every man to his spot and sets there', () => {
  const e = new FE.FootballLive(),
    setup = {
      ...S.sampleSnap('huddle-0', { offensePlay: 'gun-doubles--inside-zone' }, [78, 78]),
      huddle: 14,
    };
  e.start(setup);
  const s = e.s,
    t0 = s.tick,
    clock = setup.playClock * 60;
  assert.equal(s.phase, 'huddle');
  assert.ok(s.players.every((p) => p.move === 'huddle'));
  // each side round its own middle, the offense behind the ball and the defense beyond it
  for (const side of [0, 1]) {
    const men = s.players.filter((p) => p.side === side),
      cx = men.reduce((t, p) => t + p.x, 0) / men.length;
    assert.ok((cx - s.ball.x) * s.attack * (side === 0 ? -1 : 1) > 5, `side ${side} off the ball`);
  }
  let broke = false;
  assert.ok(
    until(e, (x) => {
      broke ||= x.players.some((p) => p.move === 'break-huddle');
      return x.phase === 'set';
    }),
  );
  assert.ok(broke, 'the offense breaks the huddle');
  for (const p of s.players)
    assert.ok(
      Math.hypot(p.x - p.lined[0], p.z - p.lined[1]) < 0.15 && p.move === p.stance,
      `${p.position} on his spot in his stance`,
    );
  // the play clock ran through it: at the line it shows about what the setup's did, the huddle
  // the seconds before it
  assert.ok(
    Math.abs(s.playClock - clock) < 120,
    `${s.playClock} ticks left at the line, ${s.tick - t0} after the huddle began`,
  );
  assert.ok(
    until(e, (x) => x.snap >= 0),
    'and the ball is snapped',
  );
  // under center, the quarterback comes in right behind his center's body, and a staff's count
  // is called on the clock as it is at the set: never a delay of game out of the huddle
  const u = new FE.FootballLive();
  u.start({
    ...S.sampleSnap('huddle-1', { offensePlay: 'i-form-pro--power' }, [78, 78]),
    huddle: 14,
  });
  assert.ok(
    until(u, (x) => x.snap >= 0),
    `snapped (${u.s.why})`,
  );
  // too little time to gather: no huddle at all
  const f = new FE.FootballLive();
  f.start({ ...setup, huddle: 3 });
  assert.equal(f.s.phase, 'set');
});

test('goal to go, the line to gain is the goal line: a run short of it is no first down', () => {
  // fourth and goal from the 2, the series begun from a ball a little short of its yard line
  // (its inches carried by the chains): the line to gain is still the goal line
  for (const [spot, distance, mark, line] of [
    [98, 2, -0.6, -0.6],
    [91, 9, -0.4, -0.4],
    [95, 5, 0.3, 0.3],
  ]) {
    const e = new FE.FootballLive(),
      setup = {
        ...S.sampleSnap('goal-line', { offensePlay: 'i-form-pro--power' }, [78, 78]),
        spot,
        distance,
        mark,
        line,
      };
    e.start(setup);
    const s = e.s,
      to = (s.toGain - s.los) * s.attack;
    assert.ok(
      Math.abs(to - (100 - spot - mark)) < 1e-9,
      `${distance} and goal from the ${100 - spot}: the line ${to.toFixed(2)} on from the ball`,
    );
  }
  // and short of goal to go the chains still carry the ball's inches
  const e = new FE.FootballLive();
  e.start({
    ...S.sampleSnap('goal-line', { offensePlay: 'i-form-pro--power' }, [78, 78]),
    spot: 40,
    distance: 10,
    mark: -0.6,
    line: -0.6,
  });
  assert.ok(Math.abs((e.s.toGain - e.s.los) * e.s.attack - 10) < 1e-9);
});

test('a huddle breaks a second after the call is in, and every man jogs out on one steady jog, then slows, turns and plants into his stance', () => {
  for (const [tag, play, huddle] of [
    ['huddle-2', 'gun-doubles--inside-zone', 14],
    ['huddle-3', 'empty-quads--flood', 14],
    // a long time to the line is the clock's, not the huddle's: the break still comes at once
    ['huddle-4', 'i-form-pro--power', 30],
  ]) {
    const e = new FE.FootballLive(),
      setup = { ...S.sampleSnap(tag, { offensePlay: play }, [78, 78]), huddle };
    e.start(setup);
    const s = e.s,
      t0 = s.tick;
    assert.equal(s.phase, 'huddle', tag);
    assert.ok(
      Math.abs((s.breakAt - t0) / 60 - 1) < 0.1,
      `${tag}: broke ${(s.breakAt - t0) / 60} s in`,
    );
    const moves = new Map(s.players.map((p) => [p.slot, []]));
    assert.ok(
      until(e, (x) => {
        if (x.tick > x.breakAt)
          for (const p of x.players) {
            const seen = moves.get(p.slot);
            if (seen[seen.length - 1] !== p.move) seen.push(p.move);
          }
        return x.phase === 'set';
      }),
      `${tag} sets`,
    );
    for (const p of s.players) {
      const seen = moves.get(p.slot),
        way = seen.filter((m) => m !== 'break-huddle');
      // the run ladder only on the way: no side step or backpedal, and the jog taken up once and
      // held (never flipped off and back on), ending in his stance
      assert.ok(
        !way.some((m) => m === 'shuffle' || m === 'backpedal' || m === 'turn-run'),
        `${tag} ${p.position}: ${seen.join(' ')}`,
      );
      assert.ok(
        way.filter((m) => m === 'jog').length <= 1,
        `${tag} ${p.position}: ${seen.join(' ')}`,
      );
      assert.equal(way[way.length - 1], p.stance, `${tag} ${p.position}: ${seen.join(' ')}`);
    }
    // the receivers and the defensive backs have the furthest to go: each of them jogs
    for (const p of s.players.filter((p) => ['WR', 'CB', 'S'].includes(p.position)))
      assert.ok(
        moves.get(p.slot).includes('jog'),
        `${tag} ${p.position}: ${moves.get(p.slot).join(' ')}`,
      );
  }
});

test('a man caught moving before the snap flinches as the flag comes, not a stumble', () => {
  const e = reach(
      seeds('flinch'),
      'gun-doubles--inside-zone',
      'over--cover-1',
      (s) => s.phase === 'set',
    ),
    s = e.s,
    g = s.players.find((p) => p.side === 0 && p.position === 'OL');
  s.jumpAt = [];
  s.jumpAt[g.slot] = s.tick;
  e.seesOn = () => true;
  assert.ok(e.falseStart());
  assert.equal(g.move, 'flinch');
  assert.ok(
    s.crewMen.some((o) => o.move === 'flag-throw'),
    'an official throws his flag',
  );
});

test("a set passer's arm is the throw he chose (bullet, touch, touch lifted high), and with the rush on him inside his windup it is off his back foot", () => {
  // (a snap of it that gets a throw off: one sacked first has none)
  let e = null;
  for (const seed of seeds('motion', 6))
    if ((e = beforeThrow(seed, 'gun-doubles--four-verts'))) break;
  assert.ok(e, 'a throw');
  const s = e.s,
    qb = s.players[s.qbSlot],
    to = s.players.findIndex((p) => p.side === 0 && p.does?.do === 'route'),
    base = { cursor: qb.cursor, move: qb.move, since: qb.since };
  const lofted = e.lofted.bind(e);
  const tryKind = (kind, pressed = 0, th = NaN) => {
    Object.assign(qb, base, { move: 'stance-qb-gun', vx: 0, vz: 0 });
    e.seenKind = () => kind;
    e.pressure = () => pressed;
    // (the arc touch goes up at over the man in its way)
    e.lofted = (...a) => {
      const l = lofted(...a);
      return Number.isNaN(th) ? l : { ...l, th };
    };
    e.startThrow(qb, to);
    return qb.move;
  };
  assert.equal(tryKind('bullet'), 'throw');
  assert.equal(tryKind('touch', 0, 0.3), 'throw-touch');
  // an arc past forty-five degrees lifts it high, the arm finishing up
  assert.equal(tryKind('touch', 0, 1.1), 'throw-lob');
  assert.equal(tryKind('bullet', 1), 'throw-off-platform');
  // each lets the ball go on its release tick, the ball in his hand there
  for (const m of ['throw', 'throw-touch', 'throw-lob', 'throw-off-platform'])
    assert.ok(
      F.MOVES[m].markers.release > 0 &&
        F.MOVES[m].ball.some(([t]) => t === F.MOVES[m].markers.release),
    );
});

test('a returner who catches a punt in his end zone takes a knee there for the touchback', () => {
  const { e, s, p, k } = puntInAir('kneel'),
    handsTry = FC.handsTry;
  // (deep in it, no return worth bringing it out for)
  k.out = false;
  p.x = s.attack * (FIELD.half + 3);
  s.ball.x = p.x;
  s.ball.z = p.z;
  FC.handsTry = () => ({ clean: true, e: [0, 0] });
  try {
    e.fieldKick(p);
  } finally {
    FC.handsTry = handsTry;
  }
  assert.equal(p.move, 'kneel', 'down on a knee');
  until(e, () => false);
  assert.equal(s.why, 'touchback');
});

test('the officials are on the field in every frame and in the replay reel, at their spots, running with the play', () => {
  const e = snap('crew-0', 'gun-doubles--inside-zone'),
    R = require(path.resolve(dir, 'live/football-reel.js')),
    reel = new R.FootballReel();
  assert.equal(e.now.officials.length, 7);
  let ran = false,
    blended = false;
  for (let k = 0; k < 1500 && !e.result; k++) {
    e.step([]);
    reel.push(e.now);
    ran ||= e.now.officials.some((o) => o.move === 'official-run');
    blended ||= e.now.officials.some((o) => o.blend && o.blend.from in F.OFFICIAL_MOVES);
  }
  assert.ok(ran, 'an official runs with the play');
  const last = reel.at(reel.length - 1);
  assert.deepEqual(last.officials, e.now.officials);
  // their own body's moves, none of them a player's; a move after the first blends in from the
  // one before, in the replay as well
  for (const m of Object.keys(F.OFFICIAL_MOVES)) assert.ok(!(m in F.MOVES), m);
  assert.ok(blended, 'a blend from his last move');
});

test('the first down signal points toward the goal the offense is going to, in the frame and the replay', () => {
  const R = require(path.resolve(dir, 'live/football-reel.js'));
  let seen = 0;
  for (const seed of seeds('fd', 16)) {
    const e = new FE.FootballLive(),
      reel = new R.FootballReel();
    e.start(
      S.sampleSnap(
        seed,
        {
          offensePlay: 'gun-trips--inside-zone-weak',
          defensePlay: 'under--two-man',
          distance: 3,
        },
        [78, 78],
      ),
    );
    for (let k = 0; k < 6000 && !e.result; k++) {
      e.step([]);
      reel.push(e.now);
      const o = e.now.officials.find((m) => m.move === 'signal-first-down');
      if (!o) continue;
      assert.ok(o.aim !== null, 'a pointing signal points');
      assert.ok(Math.cos(o.aim - Math.atan2(0, e.s.attack)) > 0.999, `aim ${o.aim}`);
      // (on the side of him the goal is, as he faces)
      assert.equal(o.dir, Math.sin(o.aim - o.facing) >= 0 ? 1 : -1);
      assert.deepEqual(reel.at(reel.length - 1).officials, e.now.officials);
      seen++;
      break;
    }
    // a man not pointing has no aim
    for (const m of e.now.officials) if (m.move === 'official-stand') assert.equal(m.aim, null);
  }
  assert.ok(seen > 0, 'no first down signalled');
});

test('a punt nobody fields is downed by the cover man first to it: down over it, a hand on it, dead there', () => {
  // (a punt left to roll for the cover men, over a few punts: the returner fields some)
  let e = null,
    by = null,
    downAt = null,
    whys = [];
  for (const seed of seeds('pu', 12)) {
    e = new FE.FootballLive();
    e.start(S.sampleKick('punt', seed, { spot: 55 }, [78, 78]));
    by = null;
    // (where he is as he downs it: after the whistle he jogs off)
    until(e, (s) => {
      if (!by) {
        by = s.players.find((p) => p.move === 'down-punt') ?? null;
        if (by) downAt = by.x;
      }
      return false;
    });
    whys.push(e.s.why);
    if (by) break;
  }
  assert.ok(by, `a man downs it (${whys.join(' ')})`);
  assert.equal(by.side, 0, 'the kicking team');
  assert.equal(e.s.why, 'downed');
  assert.ok(Math.abs(e.s.endX - downAt) < 2, 'dead where he has it');
});

test('the crew signals what the play was: a touchback with the arm waved over the head', () => {
  // every punt over a dozen that ends in a touchback is signalled so, and one does
  let touchbacks = 0;
  for (const seed of seeds('pu', 16)) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('punt', seed, { spot: 55 }, [78, 78]));
    let signal = false;
    until(e, (s) => {
      signal ||= s.crewMen.some((o) => o.move === 'signal-touchback');
      return false;
    });
    if (e.s.why !== 'touchback') continue;
    touchbacks++;
    assert.ok(signal, `${seed}: an official signals it`);
  }
  assert.ok(touchbacks > 0, 'a touchback');
});

/** A whole snap played, every tick's state looked at by `look` (players and the crew). */
function playSnap(seed, offensePlay, defensePlay, look) {
  const e = snap(seed, offensePlay, defensePlay);
  for (let k = 0; k < 6000 && !e.result; k++) {
    e.step([]);
    look(e.s, e);
  }
  return e;
}

/** Each move a snap's men played, by slot, in order (a move held over ticks counted once). */
function movesOf(seed, offensePlay, defensePlay, o = {}) {
  const e = new FE.FootballLive();
  e.start(S.sampleSnap(seed, { offensePlay, defensePlay, ...o }, [78, 78]));
  const played = new Map(),
    crew = new Set(),
    states = [];
  for (let k = 0; k < 6000 && !e.result; k++) {
    e.step([]);
    for (const p of e.s.players) {
      const l = played.get(p.slot) ?? [];
      if (l[l.length - 1] !== p.move) l.push(p.move);
      played.set(p.slot, l);
    }
    for (const m of e.s.crewMen) crew.add(m.move);
    if (o.look) o.look(e.s, e);
  }
  return { e, played, crew, states };
}
const who = (r, move) =>
  [...r.played].filter(([, l]) => l.includes(move)).map(([slot]) => r.e.s.players[slot]);
/** The first of a dozen snaps of a play whose moves `found` holds of: a move comes about in play,
 *  not on one snap's count and luck. `o` gives each snap's options afresh. */
function firstMoves(tag, play, defense, found, o, n = 12) {
  for (const seed of seeds(tag, n)) {
    const r = movesOf(seed, play, defense, o?.());
    if (found(r)) return r;
  }
  return null;
}

test('a press corner punches his man as they come together off the line, and the man fights through it to the side', () => {
  // (a strike off the hands lands on the snap's luck: one snap of it once had the receiver run
  // out of the man's reach instead, so the first of a dozen where one fights through)
  let jammed = false;
  const r = firstMoves(
    'mv35',
    'gun-bunch-te--pa-flood',
    'stack-nickel--two-man',
    (x) => who(x, 'jam-release').some((p) => p.side === 0),
    () => ({
      look: (s) => {
        jammed ||= s.players.some(
          (p) => p.jammedBy >= 0 && s.players[p.jammedBy].move === 'press-jam',
        );
      },
    }),
  );
  assert.ok(r, 'a receiver fights through a jam');
  const [cb] = who(r, 'press-jam');
  assert.ok(cb && cb.side === 1 && cb.cover?.tech === 'press', 'a press man jams');
  assert.ok(jammed, 'his hands are on the man');
  assert.ok(
    who(r, 'jam-release').some((p) => p.side === 0),
    'the receiver releases through them',
  );
});

test('a beaten cover man grabs the jersey; a receiver on his own never puts an arm into the man on him, a person asking for the aggressive catch does', () => {
  const g = firstMoves(
    'mv26',
    'empty-trey--snag',
    'stack-nickel--cover-1-robber',
    (r) => who(r, 'jersey-grab').some((p) => p.side === 1),
    undefined,
    40,
  );
  assert.ok(g, 'a jersey grab');
  // the dozen snaps that once had a receiver push off: none does now
  for (const seed of seeds('mv27', 12)) {
    const r = movesOf(seed, 'gun-trey--spacing', 'dime-odd--cover-2-invert');
    assert.equal(who(r, 'push-off').length, 0, seed);
    assert.equal(r.e.s.pushed.length, 0, seed);
  }
  // a person's push: the arm into the man moves him off his line
  const e = snap('mv27', 'gun-trey--spacing', 'dime-odd--cover-2-invert'),
    s = e.s,
    r = s.players.find((p) => p.side === 0 && p.position === 'WR'),
    d = s.players.find((p) => p.side === 1 && p.position === 'CB');
  Object.assign(d, { x: r.x + s.attack * (r.radius + d.radius + r.arm / 2), z: r.z, vx: 0, vz: 0 });
  r.catchKind = 'aggressive';
  e.pushOff(r, d);
  assert.ok(d.vx * s.attack > 0, 'pushed off his line');
});

test('a catch made in stride is taken on the run and carried on, not stopped for', () => {
  // (the first of a dozen snaps of a quick throw where the catch comes in stride)
  const r = firstMoves('mv18', 'pistol-doubles--rpo-slant', 'nickel-under--star-fire', (r) =>
      who(r, 'catch-run').some((c) => c.side === 0),
    ),
    [c] = r ? who(r, 'catch-run').filter((c) => c.side === 0) : [];
  assert.ok(c, 'a catch on the run');
  const l = r.played.get(c.slot);
  assert.ok(l.indexOf('catch-run') < l.length - 1, 'and on with it');
});

test('a ball bobbled off his hands that stays over them he juggles and goes for again', () => {
  // (a bobble is rare too: a ball in the pocket of his hands that they close on a beat off, a
  // ball coming in hard on a quick throw to ordinary hands (60 here); or a cover man on the
  // receiver winning the catch point with his back to the ball. A deep ball comes in soft: the
  // hands that miss it miss it off their fingers)
  const b = firstMoves(
    'mv43',
    'gun-doubles--stick',
    'over--cover-1-press',
    (r) => who(r, 'bobble').length > 0,
    () => ({
      look: (s) => {
        for (const p of s.players) if (p.side === s.poss && p.skill.hands > 60) p.skill.hands = 60;
      },
    }),
    48,
  );
  assert.ok(b, 'a bobble');
  // a juggle is rare (a bobble that stays over his hands): wherever one comes in a dozen snaps,
  // it follows the bobble
  const j = firstMoves(
    'mw55',
    'i-form-twins--pa-crosser',
    'dime-odd--edge-drop',
    (r) => who(r, 'catch-juggle').length > 0,
  );
  if (j) {
    const [c] = who(j, 'catch-juggle'),
      l = j.played.get(c.slot);
    assert.ok(
      l.indexOf('bobble') >= 0 && l.indexOf('bobble') < l.indexOf('catch-juggle'),
      l.join(' '),
    );
  }
});

test('one hand out wide reaches a ball two hands cannot: further, at its own height only', () => {
  const e = snap('one-hand', 'gun-doubles--four-verts'),
    p = e.s.players.find((x) => x.side === 0 && x.position === 'WR'),
    k = p.height / 1.85,
    one = F.MOVES['catch-one-hand'].reach[0],
    side = (Math.hypot(one.at[0], one.at[2]) + one.radius * 0.5) * k,
    [x, z] = [
      p.x + Math.cos(p.facing + Math.PI / 2) * side,
      p.z + Math.sin(p.facing + Math.PI / 2) * side,
    ];
  assert.ok(e.handsTime(p, x, one.at[1] * k, z) > 0, 'out of two hands');
  assert.equal(e.oneHandTime(p, x, one.at[1] * k, z, 1), 0, 'inside one');
  assert.equal(
    e.oneHandTime(p, x, 0.3, z, 1),
    Infinity,
    'at his shins it is no catch for one hand',
  );
  // (a one-handed catch is rare in a game, as it is on a Saturday: that it is there for the ball
  // only one hand gets to is what is checked, not that some snap brings one about)
});

test('a carrier in the open moves the ball to his sideline arm when nobody is on him, and stutters to freeze a square man', () => {
  // (each looked for over a few snaps: any one snap's count and luck may never bring it about)
  const first = firstMoves;
  // (a tuck comes on about one inside zone in twenty)
  const t = first(
    'mv1',
    'gun-y-off--inside-zone',
    'over--cover-1-lurk',
    (r) =>
      who(r, 'tuck-left')
        .concat(who(r, 'tuck-right'))
        .some((p) => p.side === 0),
    undefined,
    48,
  );
  assert.ok(t, 'a tuck');
  let slowed = null;
  // (a power run into man coverage: the back meets a square man in the open on a few in a dozen)
  const h = first(
    'mv2',
    'i-form-pro--power',
    'under--two-man',
    (r) => who(r, 'hesitation').length > 0 && slowed?.planted,
    () => {
      slowed = null;
      return {
        look: (s) => {
          const p = s.players.find((x) => x.move === 'hesitation');
          if (!p) return;
          // (a stutter played out to its plant: one a tackle cut off on its first tick shows
          // nothing)
          const v = Math.hypot(p.vx, p.vz);
          if (p.cursor <= 1 && !slowed?.planted)
            slowed = {
              from: v,
              low: v,
              planted: false,
              // the pace he can plant and go from (the engine's press room: two strides)
              pace: BD.stopSpeed(p, 2 * FC.STRIDE_BASE, s.field),
            };
          else if (slowed && !slowed.planted) {
            slowed.low = Math.min(slowed.low, v);
            slowed.planted = p.cursor >= F.MOVES.hesitation.markers.plant;
          }
        },
      };
    },
  );
  assert.ok(h && slowed, 'a stutter');
  // coming in faster than he can plant from, his feet chop down; at that pace already, he holds it
  assert.ok(
    slowed.low < slowed.from || slowed.from <= slowed.pace + 1e-9,
    `his feet chop down: ${slowed.from} to ${slowed.low}, plant pace ${slowed.pace}`,
  );
});

test('the crew signals the play: an incomplete pass, both men nearest a touchdown, a flag, a first down', () => {
  // every pass that falls incomplete over three dozen snaps is signalled, and some do (five to
  // seven of them)
  let incomplete = 0;
  for (const seed of seeds('mv25', 36)) {
    const r = movesOf(seed, 'gun-bunch--four-verts', 'tite-nickel--cover-3-spy');
    if (r.e.s.why !== 'incomplete') continue;
    incomplete++;
    assert.ok(r.crew.has('signal-incomplete'), `${seed}: ${[...r.crew].join(' ')}`);
  }
  assert.ok(incomplete > 0, 'an incomplete pass');
  // a touchdown: the two men nearest the ball, arms up
  const td = snap('crew-td', 'gun-doubles--inside-zone');
  until(td, (s) => s.phase === 'whistle');
  td.s.why = 'touchdown';
  td.signals();
  assert.equal(
    td.s.crewMen.filter((m) => m.move === 'signal-touchdown').length,
    2,
    'two arms-up on the touchdown',
  );
  // a foul: the official nearest the man who made it throws his flag at him
  const fl = snap('crew-flag', 'gun-doubles--inside-zone');
  until(fl, (s) => s.snap >= 0 && s.tick > s.snap + 30);
  const fouler = fl.s.players.find((p) => p.side === 1 && p.position === 'DL'),
    near = fl.nearestCrew(fouler.x, fouler.z)[0],
    thrower = fl.s.crewMen[near];
  fl.flagOut(fouler);
  assert.equal(thrower.move, 'flag-throw');
  assert.ok(
    Math.cos(fl.s.crewAim[near] - Math.atan2(fouler.z - thrower.z, fouler.x - thrower.x)) > 0.999,
    'thrown at him',
  );
  // a run brought down past the line to gain gets the first down signalled, one short none
  let made = 0;
  for (const seed of seeds('fd', 16)) {
    const fd = movesOf(seed, 'gun-trips--inside-zone-weak', 'under--two-man', { distance: 3 }),
      st = fd.e.s;
    if ((st.why !== 'tackle' && st.why !== 'out-of-bounds') || st.poss !== 0) continue;
    const got = (st.endX - st.toGain) * st.attack >= 0;
    assert.equal(fd.crew.has('signal-first-down'), got, `${seed}: ${[...fd.crew].join(' ')}`);
    if (got) made++;
  }
  assert.ok(made > 0, 'no run made the line to gain');
  // out of bounds: the nearest man stops the clock
  const ob = snap('crew-ob', 'gun-doubles--inside-zone');
  until(ob, (s) => s.phase === 'whistle');
  ob.s.why = 'out-of-bounds';
  ob.signals();
  assert.ok(ob.s.crewMen.some((m) => m.move === 'signal-stop-clock'));
});

// ---- loop 100: NCAA rules

const D = require(path.resolve(dir, 'live/football-director.js'));
const otherOf = (m, s) => (s === m.home ? m.away : m.home);
/** A scrimmage down's event for `m` as it stands: `gain` yards, a flag's by default. */
function downEvent(m, gain, type = 'penalty') {
  const { offense, defense } = FB.liveSides(m);
  return {
    credits: [],
    n: m.events.length + 1,
    quarter: m.quarter,
    clock: m.clock,
    offense,
    defense,
    spot: m.spot,
    down: m.down,
    distance: m.distance,
    offenseCall: '',
    defenseCall: '',
    type,
    gain,
    text: '',
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    afterSpot: m.spot + gain,
    afterDown: m.down,
    afterDistance: Math.max(1, m.distance - gain),
    afterPossession: offense,
  };
}

test('a foul on the last snap of the first or third quarter opens the next one: only a half ends on an untimed down', () => {
  for (const quarter of [1, 3, 2, 4]) {
    const m = match(`untimed-${quarter}`);
    Object.assign(m, { quarter, clock: 3, clockRunning: false, homeScore: 7, awayScore: 0 });
    const ev = downEvent(m, 5);
    FB.applyLive(m, 'scrimmage', ev, { seconds: 6, clock: 'snap', used: 0, untimed: true });
    assert.equal(m.clock, 0);
    const half = quarter === 2 || quarter === 4;
    assert.equal(FB.liveEndPeriod(m), !half, `quarter ${quarter}`);
    if (!half) {
      assert.equal(m.quarter, quarter + 1);
      assert.equal(m.spot, ev.afterSpot, "the flag's yards carry into the next quarter");
    }
  }
});

test('a school calls no two timeouts in one dead ball, and may call one before a try or a kickoff', () => {
  const m = match('timeouts'),
    s = m.possession,
    d = otherOf(m, s);
  FB.timeout(m, s);
  assert.equal(FB.canCallTimeout(m, s), false);
  assert.throws(() => FB.timeout(m, s), /No timeout/);
  assert.equal(FB.canCallTimeout(m, d), true, 'the other school still may');
  FB.applyLive(m, 'scrimmage', downEvent(m, 3, 'run'), { seconds: 5, clock: 'running', used: 0 });
  assert.equal(FB.canCallTimeout(m, s), true, 'a snap starts a new dead ball');
  for (const phase of ['try', 'kickoff']) {
    m.phase = phase;
    assert.equal(FB.canCallTimeout(m, s), true, phase);
  }
});

test('a toss winner who chooses to kick gives the loser the second half: the loser receives both', () => {
  const user = 'Coral Gables';
  for (const [pick, second] of [
    ['kick', 'loser'],
    ['receive', 'loser'],
    ['defer', 'winner'],
  ]) {
    const m = match(`toss-${pick}`);
    m.phase = 'kickoff';
    const g = new G.LiveFootballGame(m, [user], () => 0),
      heads = g.tossWon(true);
    g.toss({ heads, pick, left: true });
    const loser = otherOf(m, user);
    assert.equal(m.halfReceiver, second === 'loser' ? loser : user, pick);
    assert.equal(m.openingReceiver, pick === 'receive' ? user : loser, pick);
  }
});

test('the fouling staff keeps the runoff seconds with a timeout when they are worth more than it', () => {
  const m = match('save');
  Object.assign(m, { quarter: 4, clock: 40, clockRunning: true });
  const s = m.possession;
  m[s === m.home ? 'homeScore' : 'awayScore'] = 10;
  m[s === m.home ? 'awayScore' : 'homeScore'] = 14;
  // the offense behind with forty seconds left, hurrying: the ten seconds now are more than the
  // seven between snaps the timeout would save later
  assert.equal(G.staffSaves(m, s, 40), true);
  // the side ahead never spends a timeout to keep time on the clock
  assert.equal(G.staffSaves(m, otherOf(m, s), 40), false);
  // before the half, the side with the ball keeps its last snap
  Object.assign(m, { quarter: 2 });
  assert.equal(G.staffSaves(m, s, 6), true);
  assert.equal(G.staffSaves(m, otherOf(m, s), 6), false);
  // on the card: the timeout with the clock it keeps, or the runoff
  const card = D.saveChoices({ left: 8, after: 0 }, true);
  assert.deepEqual(
    card.choices.map((c) => [c.save, c.label]),
    [
      [true, 'Timeout: 0:08 Left'],
      [false, '10-Second Runoff: 0:00 Left'],
    ],
  );
  assert.equal(card.best, 0);
});

test("a defense's foul on a try that scored can go on the kickoff with the points kept", () => {
  const m = match('trykick'),
    s = m.possession,
    d = otherOf(m, s);
  Object.assign(m, { phase: 'try', tryTeam: s, spot: 97, down: 1, distance: 3 });
  const made = { ...downEvent(m, 3, 'extra-point') };
  made[s === m.home ? 'homeScore' : 'awayScore'] += 1;
  assert.equal(G.tryPoints(m, made), 1);
  FB.applyLive(m, 'extra-point', made, { seconds: 0, clock: 'snap', used: 0 });
  assert.equal(m.phase, 'kickoff');
  FB.applyLateFoul(m, { foul: 'offside', on: d, player: 'x' });
  assert.equal(FB.liveSpot(m), 40, "offside's five yards on the kickoff");
  // the person's card has the third button
  const card = D.flagChoices(
    m,
    made,
    { accept: made, choice: s },
    true,
    null,
    { accept: true, runoff: false, kick: true },
    5,
  );
  assert.deepEqual(
    card.choices.map((c) => [c.accept, !!c.kick]),
    [
      [true, false],
      [true, true],
      [false, false],
    ],
  );
  assert.equal(card.best, 1);
  assert.match(card.choices[1].label, /On the Kickoff: Points Stand, 5 Yards/);
});

test('an ineligible man may not touch a forward pass the defense has not: illegal touching, loss of down', () => {
  const e = reach(
      seeds('touching'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.ball.state === 'pass',
    ),
    s = e.s,
    ol = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    wr = s.players.find((p) => p.side === 0 && s.eligible.includes(p.slot) && p.slot !== s.qbSlot);
  assert.equal(e.mayTouch(ol), false, 'he keeps off it');
  assert.equal(e.mayTouch(wr), true);
  s.defTouched = true;
  assert.equal(e.mayTouch(ol), true, 'once a defender touched it, anybody may');
  s.defTouched = false;
  e.touchedBy(ol);
  const f = s.fouls.find((x) => x.foul === 'illegal-touching');
  assert.ok(f && f.at === 0, 'from the previous spot');
  s.fouls = [f];
  const pen = e.penaltyOf(undefined);
  assert.equal(pen.accept.afterSpot, s.u.spot);
  assert.equal(pen.accept.afterDown, s.u.down + 1);
  assert.match(pen.accept.text, /loss of down\./);
});

test('a loss-of-down foul near his own goal is half the distance, a safety only from the end zone', () => {
  const e = reach(seeds('lodhalf'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    qb = e.qb();
  Object.assign(s.u, { spot: 4, mark: 0 });
  const foul = (at) => ({
    foul: 'illegal-forward-pass',
    side: 0,
    slot: qb.slot,
    yards: 5,
    at,
    x: qb.x,
    t: s.tick,
    dead: false,
  });
  s.fouls = [foul(0)];
  let pen = e.penaltyOf(undefined);
  assert.equal(pen.accept.afterSpot, 2, 'half the way from the 4');
  assert.equal(pen.accept.homeScore + pen.accept.awayScore, 0, 'no safety');
  assert.match(pen.accept.text, /half the distance/);
  s.fouls = [foul(-5)];
  pen = e.penaltyOf(undefined);
  assert.match(pen.accept.text, /Safety/, 'from his own end zone');
});

test('an offensive hold behind the line on a pass play goes from the previous spot; on a sack from the foul', () => {
  const e = reach(seeds('passhold'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    ol = s.players.find((p) => p.side === 0 && p.position === 'OL');
  Object.assign(s.u, { spot: 40, mark: 0 });
  s.fouls = [
    { foul: 'holding', side: 0, slot: ol.slot, yards: 10, at: -6, x: ol.x, t: s.tick, dead: false },
  ];
  s.thrown = s.tick;
  s.backward = false;
  assert.equal(e.penaltyOf(undefined).accept.afterSpot, 30, 'a pass thrown: from the 40');
  s.thrown = -1;
  assert.equal(e.penaltyOf(undefined).accept.afterSpot, 24, 'no pass: from the foul at the 34');
});

test("a return team's foul in its own end zone is a safety, on a kick and after the play", () => {
  // after the play: the side with the ball fouls in its own end zone
  const m = match('ezsafety'),
    s = m.possession,
    d = otherOf(m, s);
  Object.assign(m, { spot: 3, quarter: 1, clock: 600 });
  const before = m[d === m.home ? 'homeScore' : 'awayScore'];
  FB.applyLateFoul(m, { foul: 'personal-foul', on: s, player: 'x', at: -2 });
  assert.equal(m[d === m.home ? 'homeScore' : 'awayScore'], before + 2);
  assert.equal(m.phase, 'kickoff');
  assert.equal(m.freeKick, true);
  assert.equal(m.kickTeam, s);
  // on a kickoff: a block in the back by the return team in its end zone
  const e = new FE.FootballLive();
  e.start(S.sampleKick('kickoff', 'ezkick', {}, [78, 78]));
  const k = e.s,
    blocker = k.players.find((p) => p.side === 1 && p.slot !== k.catcher),
    recvYards = (x) => Math.round(FIELD.half - x * k.attack),
    inEnd = (FIELD.half + 2) / k.attack;
  k.fouls = [
    {
      foul: 'block-in-back',
      side: 1,
      slot: blocker.slot,
      yards: 10,
      at: 0,
      x: inEnd,
      t: k.tick,
      dead: false,
    },
  ];
  const pen = e.kickPenalty(
    { type: 'kickoff', afterPossession: k.u.defense, afterSpot: 20, homeScore: 0, awayScore: 0 },
    { endSpot: 20, gained: true, recvYards, kickTeam: k.u.offense, recv: k.u.defense },
  );
  assert.match(pen.accept.text, /Safety/);
  assert.equal(pen.accept.afterPossession, k.u.defense, 'not a kick again');
  assert.equal(pen.accept.homeScore + pen.accept.awayScore, 2, 'two for the kicking team');
});

test('half the distance after the play is walked off to the inch', () => {
  const m = match('inch'),
    s = m.possession,
    d = otherOf(m, s);
  Object.assign(m, { spot: 99, down: 1, distance: 1, quarter: 1, clock: 600 });
  FB.applyLateFoul(m, { foul: 'personal-foul', on: d, player: 'x' });
  assert.equal(m.spot, 99);
  assert.equal(m.mark, 0.5, 'to the half-yard line');
  const back = match('inch2');
  Object.assign(back, { spot: 5, down: 2, distance: 8, quarter: 1, clock: 600 });
  FB.applyLateFoul(back, { foul: 'personal-foul', on: back.possession, player: 'x' });
  assert.equal(back.spot + (back.mark ?? 0), 2.5, 'from the 5 to the 2 and a half');
});

test('a foul on the return after a pick starts the new series at first and ten from the walk-off', () => {
  // a pick returned to the 15 and a personal foul by the returning side in its return was
  // walked back to the 8 with the line to gain left at the 25: first and 17. The series starts
  // where the walk-off puts the ball
  const m = match('pickfoul'),
    was = m.possession,
    now = otherOf(m, was);
  m.events.push({ ...downEvent(m, 0, 'interception'), offense: was, afterPossession: now });
  Object.assign(m, { possession: now, spot: 15, down: 1, distance: 10, quarter: 1, clock: 600 });
  FB.applyLateFoul(m, { foul: 'personal-foul', on: now, player: 'x' });
  assert.equal(m.spot + (m.mark ?? 0), 7.5, 'half the distance from the 15');
  assert.equal(m.down, 1);
  assert.equal(m.distance, 10, 'first and ten from there');
  // a dead-ball foul after his own side's first down still adds to the distance
  const own = match('ownfoul'),
    o = own.possession;
  own.events.push({ ...downEvent(own, 12, 'run'), offense: o, afterPossession: o });
  Object.assign(own, { spot: 40, down: 1, distance: 10, quarter: 1, clock: 600 });
  FB.applyLateFoul(own, { foul: 'personal-foul', on: o, player: 'x' });
  assert.equal(own.distance, 25, 'first and 25');
});

test('a free kick out of bounds: the receivers may take the kick again five yards back', () => {
  const e = new FE.FootballLive();
  e.start(S.sampleKick('kickoff', 'koob', {}, [78, 78]));
  const s = e.s,
    kicker = s.players.find((p) => p.side === 0),
    pen = e.kickOut(
      { type: 'kickoff', afterPossession: s.u.defense, afterSpot: 35, homeScore: 0, awayScore: 0 },
      kicker,
      s.u.offense,
      s.u.defense,
    );
  assert.equal(pen.choice, s.u.defense);
  assert.equal(pen.accept.afterSpot, s.u.spot - 5);
  assert.equal(pen.accept.afterPossession, s.u.offense, 'kicked again');
  const m = match('koob');
  Object.assign(m, { phase: 'kickoff', kickTeam: m.away, possession: m.home });
  const { offense } = FB.liveSides(m);
  FB.applyLive(
    m,
    'kickoff',
    { ...downEvent(m, -5), offense, afterSpot: 30, afterPossession: offense },
    { seconds: 0, clock: 'snap', used: 0 },
  );
  assert.equal(FB.liveSpot(m), 30);
});

test("after a foul's walk-off with the clock to run, the play clock is 25 from the ready signal", () => {
  const m = match('clock25'),
    d = otherOf(m, m.possession);
  Object.assign(m, { quarter: 4, clock: 300, clockRunning: true, down: 2, distance: 6, spot: 40 });
  assert.equal(FB.lineClock(m), FB.PLAY_CLOCK);
  FB.applyLateFoul(m, { foul: 'personal-foul', on: d, player: 'x' });
  assert.equal(m.shortClock, true);
  // at the line four seconds after the ready signal: 21 left, 25 in all off the game clock
  assert.equal(FB.lineClock(m), FB.PLAY_CLOCK - (FB.HUDDLE - 10));
  assert.equal(FB.liveClockLeft(m, FB.lineClock(m), 0), 300 - 25);
  assert.ok(
    FB.staffBetween(m, m.possession).used <= FB.lineClock(m, FB.staffBetween(m, m.possession).line),
  );
});

test('a touchdown on the last down of the game that settles it has no try', () => {
  for (const [lead, over] of [
    [10, true],
    [2, false],
    [-4, true],
  ]) {
    const m = match(`lasttd-${lead}`),
      s = m.possession,
      mine = s === m.home ? 'homeScore' : 'awayScore',
      theirs = s === m.home ? 'awayScore' : 'homeScore';
    Object.assign(m, { quarter: 4, clock: 3, clockRunning: false, spot: 80 });
    m[theirs] = 20;
    m[mine] = 20 + lead - 6;
    const ev = downEvent(m, 20, 'run');
    ev[mine] += 6;
    FB.applyLive(m, 'scrimmage', ev, { seconds: 5, clock: 'snap', used: 0 });
    assert.equal(m.phase === 'try', !over, `ahead by ${lead}`);
    // with no try to play, the game ends on the final whistle, as at any other end of the game
    if (over) {
      assert.ok(FB.liveEndPeriod(m));
      assert.equal(m.phase, 'final');
      assert.equal(m.events.at(-1).text, 'Final whistle.');
    }
  }
});

test('five on the line wear 50 to 79: a tackle in 88 is an illegal formation', () => {
  const e = reach(seeds('numbers'), 'gun-doubles--four-verts', 'over--cover-1', (s) => s.snap >= 0),
    s = e.s;
  assert.equal(e.formationFoul(), null, 'five linemen in their numbers');
  const line = s.players
    .filter((p) => p.side === 0 && p.position === 'OL')
    .sort((a, b) => a.z - b.z);
  line[0].number = 88;
  assert.ok(e.formationFoul(), 'only four numbered inside');
});

test('a man ejected in the second half sits the first half of the next game', () => {
  const w = build.worlds(E)({ name: 'sits', user: 'Coral Gables', seed: 'sits' }),
    p = E.roster(w, 'Coral Gables').find((x) => x.position === 'LB' && !x.redshirt);
  p.sitsHalf = true;
  const m = FB.startMatch(w, {
    id: 'sits',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
  assert.ok(m.ejected.includes(p.id) && m.sitting.includes(p.id));
  Object.assign(m, { phase: 'scrimmage', quarter: 2, clock: 0 });
  FB.liveEndPeriod(m);
  assert.equal(m.quarter, 3);
  assert.equal(m.ejected.includes(p.id), false, 'back for the second half');
});

test('a staff sure it has won kicks on fourth down: no going for it up 33 at the 17', () => {
  const m = match('up33');
  // the game's own: 33-0 with 2:52 left in the third, fourth and 3 at the 17
  Object.assign(m, {
    possession: m.home,
    quarter: 3,
    clock: 172,
    down: 4,
    distance: 3,
    spot: 83,
    clockRunning: false,
    homeScore: 33,
    awayScore: 0,
  });
  for (const luck of ['a', 'b', 'c']) assert.equal(FB.liveStaffOffense(m, luck), 'field-goal');
  // even where going for it is worth more points than the kick (fourth and 1 at the 2): the
  // points change nothing it plays for
  Object.assign(m, { distance: 1, spot: 98 });
  for (const luck of ['a', 'b', 'c']) assert.equal(FB.liveStaffOffense(m, luck), 'field-goal');
  const close = match('up33-close');
  Object.assign(close, { ...m, homeScore: 3, awayScore: 0, events: [] });
  assert.notEqual(FB.liveStaffOffense(close, 'a'), 'field-goal', 'a close game goes for it there');
});

test("a reach's play-side gap takes a 4i on the next man: no down man between the tackles goes unblocked on outside zone against tite", () => {
  assert.ok(
    /Math\.min\(\.\.\.next\) - SHADED_IN/.test(engineSource()),
    "a gap ends at the next man's near shade again",
  );
  for (const sd of seeds('oz-tite', 4)) {
    const e = runAt(sd, 'under-center-twins--outside-zone-weak', 'tite--cover-6', 12),
      s = e.s,
      lt = e.originAcross(man(s, 0, 'LT')),
      rt = e.originAcross(man(s, 0, 'RT')),
      inside = s.players.filter(
        (d) =>
          d.side === 1 &&
          d.position === 'DL' &&
          e.originAcross(d) > Math.min(lt, rt) &&
          e.originAcross(d) < Math.max(lt, rt),
      );
    assert.ok(inside.length >= 3, `${sd}: the tite's three down men are inside the tackles`);
    for (const d of inside)
      assert.ok(
        s.players.some((o) => o.side === 0 && (o.target === d.slot || o.eyes === d.slot)),
        `${sd}: the down man at ${(e.originAcross(d) - e.originAcross(man(s, 0, 'C'))).toFixed(2)} has nobody`,
      );
  }
});

test('overtime starts with its own toss: the visitors call it, the winner picks offense or defense, the loser in the even periods, a staff takes defense', () => {
  const FV = require(path.resolve(dir, 'live/football-versus.js'));
  /** A game tied at the end of regulation, turned into the first overtime. */
  const tied = (tag) => {
    const m = match(tag);
    Object.assign(m, { quarter: 4, clock: 0, clockRunning: false, homeScore: 7, awayScore: 7 });
    FB.liveEndPeriod(m);
    assert.equal(m.otRound, 1, 'into overtime');
    return m;
  };
  // the staffs: the toss's winner chooses and takes defense; the loser has the choice next period
  for (const tag of seeds('ot-staff', 4)) {
    const m = tied(tag);
    assert.ok(m.otToss === m.home || m.otToss === m.away);
    assert.equal(FB.otChooser(m), m.otToss);
    assert.notEqual(m.otFirst, m.otToss, 'the winner takes defense');
    assert.equal(m.possession, m.otFirst);
    assert.equal(
      FB.otChooser({ ...m, otRound: 2 }),
      otherOf(m, m.otToss),
      'the loser, even periods',
    );
  }
  // a person with the visitors calls it, and the winner (them) takes the ball first
  const m = tied('ot-person'),
    away = m.away,
    g = new G.LiveFootballGame(m, [away], () => 0);
  assert.equal(g.otCaller, away);
  assert.ok(g.otPending);
  assert.throws(() => g.play(), /overtime toss/);
  assert.throws(() => g.overtime({ pick: 'offense' }), /visitors call/);
  const heads = g.otWon(true);
  assert.equal(g.otPicker(heads), away, 'the winner picks');
  const before = m.possessions[m.home] + m.possessions[m.away];
  assert.equal(g.overtime({ heads, pick: 'offense' }), away);
  assert.equal(m.otToss, away);
  assert.equal(m.possession, away);
  assert.equal(m.possessions[m.home] + m.possessions[m.away], before, 'one first possession');
  assert.ok(!g.otPending);
  assert.deepEqual(g.record.steps.at(-1), { overtime: 'offense', heads });
  assert.ok(G.validRecord({ toss: { heads: true }, steps: [{ overtime: 'defense' }] }));
  assert.ok(!G.validRecord({ toss: { heads: true }, steps: [{ overtime: 'kick' }] }));
  // the toss lost: the home staff takes defense, so the visitors go first with nothing to pick
  const lost = tied('ot-person'),
    gl = new G.LiveFootballGame(lost, [away], () => 0);
  assert.equal(gl.otPicker(!heads), null);
  assert.equal(gl.overtime({ heads: !heads }), away);
  // online: the visitors' stop to call it, then the stop for whichever person has the choice
  const mo = tied('ot-online'),
    f = new FV.FootballFlow(mo, [mo.home, mo.away], () => 0);
  f.ready = true;
  f.g.record.toss = { heads: true };
  const call = f.next().stop;
  assert.equal(call.kind, 'ot-toss');
  assert.deepEqual(call.needs, [mo.away]);
  f.resolve(call, { [mo.away]: { heads: true } });
  const pick = f.next().stop;
  assert.equal(pick.kind, 'ot-pick');
  const chooser = f.g.otWon(true) ? mo.away : mo.home;
  assert.deepEqual(pick.needs, [chooser]);
  assert.ok(
    f.valid(pick, chooser, { pick: 'offense' }) && !f.valid(pick, chooser, { pick: 'kick' }),
  );
  f.resolve(pick, { [chooser]: { pick: 'offense' } });
  assert.equal(mo.otFirst, chooser);
  assert.equal(f.next().stop.kind, 'call');
});

test('a jump at the 1 costs the defense its half yard; a defense that keeps halving the distance is warned, then scored on', () => {
  // the walk-off to the inch: the half-yard line is worth more than the 1, so the line's care at
  // the count has a margin there (it had none when the walk-off was priced in whole yards)
  const e = snap('unfair', 'gun-doubles--four-verts'),
    s = e.s;
  Object.assign(s.u, { down: 1, distance: 1, spot: 99, mark: 0 });
  const [cost, usual] = e.walkOffs(e.worthBy(1, 0), true);
  assert.ok(cost > 0 && FC.jumpMargin(cost, usual) > 0, `the half yard costs ${cost}`);
  s.halving = 2;
  const [warned] = e.walkOffs(e.worthBy(1, 0), true);
  assert.ok(
    warned >= cost * 2 - 1e-9,
    `warned, the next jump is the touchdown: ${warned} vs ${cost}`,
  );
  // the second in a row: the warning; the third: the touchdown awarded, the try from the 3
  const off = (n, spot = 99) => {
    const a = snap(`unfair-${n}-${spot}`, 'gun-doubles--four-verts');
    Object.assign(a.s.u, { down: 1, distance: 1, spot, mark: 0 });
    a.s.halving = n;
    a.s.why = 'offside';
    a.finishDeadBall();
    const ev = a.result.event,
      sc = (k) => (k === a.s.u.home ? ev.homeScore : ev.awayScore) - (a.s.u.score[k] ?? 0);
    return { ev, points: sc(a.s.u.offense) };
  };
  assert.doesNotMatch(off(0).ev.text, /warned|awards/);
  const second = off(1);
  assert.match(second.ev.text, /is warned/);
  assert.equal(second.points, 0);
  const third = off(2);
  assert.match(third.ev.text, /awards the touchdown/);
  assert.equal(third.points, 6);
  assert.equal(third.ev.afterSpot, 97);
  // five yards from midfield halve nothing: no warning, no score
  const mid = off(2, 50);
  assert.equal(mid.points, 0);
  assert.doesNotMatch(mid.ev.text, /warned|awards/);
  // the game counts the run of them and hands it to the next snap; any other snap ends it
  const m = match('unfair-game');
  Object.assign(m, { spot: 99, down: 1, distance: 1 });
  const g = new G.LiveFootballGame(m, [], () => 0),
    o = m.possession,
    d = otherOf(m, o);
  for (let n = 0; n < 3; n++) {
    const call = g.staffOffense(),
      setup = g.setup({ offense: call, defense: g.staffDefense(call) });
    assert.equal(setup.halving ?? 0, n, `snap ${n + 1}`);
    g.begin(setup);
    g.engine.s.why = 'offside';
    g.engine.finishDeadBall();
    g.finish();
    if (n < 2) assert.deepEqual(m.halving, { on: d, n: n + 1 });
  }
  assert.equal(m.halving, undefined, 'the touchdown ends it');
  assert.equal(o === m.home ? m.homeScore : m.awayScore, 6);
});

test("a carrier's move costs him the time it takes and his legs back up from the speed it leaves him: a cut keeps his speed, a stutter chops it", () => {
  const e = reach(seeds('mvcost'), 'gun-doubles--inside-zone', 'over--cover-1', (s) => {
      const h = s.ball.holder;
      return (
        h >= 0 && s.players[h].position === 'RB' && Math.hypot(s.players[h].vx, s.players[h].vz) > 5
      );
    }),
    s = e.s,
    c = s.players[s.ball.holder],
    juke = F.MOVES.juke,
    was = Math.hypot(c.vx, c.vz);
  // at full speed
  c.vx *= c.top / was;
  c.vz *= c.top / was;
  const v = c.top;
  // at the speed he has, a juke is little more than its own length: his plant and out at speed
  // (it once was priced from a stand, so a second man two seconds off stopped every move)
  const cut = e.moveCost(c, 'juke');
  assert.ok(cut < (juke.ticks * TICK) / 0.6, `a juke at ${v.toFixed(1)}: ${cut.toFixed(2)} s`);
  assert.ok(
    e.moveCost(c, 'hesitation') > F.MOVES.hesitation.ticks * TICK,
    'a stutter has to get back up',
  );
  // still, a man on him before the move is played out leaves him no move
  assert.ok(cut > (juke.ticks * TICK) / 1.01);
  // and so does a man in a block he is about to go by: his arm fights free onto him, so the
  // carrier makes no move at the line in the traffic of blocks
  const held = s.players.find((d) => d.side !== c.side && e.engaged(d) >= 0);
  assert.ok(held, 'a man in a block');
  // (the carrier set 1.5 yards short of where he sees the man, on his way at him)
  const seen = e.eyesOn(c, held);
  c.x = seen.x - (c.vx / v) * 1.5;
  c.z = seen.z - (c.vz / v) * 1.5;
  e.s.players.forEach((d) => d.side !== c.side && d !== held && (d.down = true));
  assert.ok(e.blockedReach(c) < cut, `his arm in ${e.blockedReach(c)} s`);
  held.down = true;
  assert.equal(e.blockedReach(c), Infinity, 'nobody in a block: no arm to go by');
});

test('a passer reads a defender sitting on his throw between two of its spots: the ball goes by him there', () => {
  // the read once looked only at its six spots on the ball's line, three yards apart on a
  // twenty-yard throw, and a man between two of them read as a step or more off it: lanes the
  // ball is played in every tick read open, and the passer threw into them
  const e = snap('lanespot', 'gun-doubles--four-verts', 'over--cover-3-sky'),
    s = e.s,
    d = s.players.find((p) => p.side !== s.players[s.qbSlot].side && !p.down);
  d.vx = 0;
  d.vz = 0;
  const y = 1.5,
    row = (t, dx) => [t, d.x + dx, y, d.z],
    path = [row(0.25, -4.5), row(0.4, -1.5), row(0.55, 1.5), row(0.7, 4.5)],
    b = e.breakOn(d, { x: d.x, z: d.z, vx: 0, vz: 0 }, 0, path),
    // the ball by him at the halfway between the two spots either side of him (his run to it as
    // his play on the ball makes it, `go`: there in his hands' reach of it at once)
    there = (BD.setTime(d, d.x, d.z, s.field, d.top, d.arm) - 0.475) * d.top;
  assert.ok(b.m <= there + 1e-9, `his room ${b.m.toFixed(2)} vs ${there.toFixed(2)} on him`);
  assert.equal(b.at, 1, 'played in its lane');
  // and the spot he breaks for is that one, not the spot before it
  assert.ok(Math.abs(b.t - 0.475) < 1e-9 && Math.abs(b.x - d.x) < 1e-9, `${b.t} at ${b.x - d.x}`);
  // and the man set two yards off its line reads as two yards off it, less his arm
  d.z += 2;
  const off = e.breakOn(d, { x: d.x, z: d.z, vx: 0, vz: 0 }, 0, path);
  assert.ok(off.m > there, `${off.m.toFixed(2)} off the line`);
  // on the last stretch of its line too: a deep ball dropping by him short of the hands
  d.z -= 2;
  const late = [row(0.25, -10.5), row(0.4, -7.5), row(0.55, -1.5), row(0.7, 1.5)],
    l = e.breakOn(d, { x: d.x, z: d.z, vx: 0, vz: 0 }, 0, late);
  assert.equal(l.at, 2, 'played on its way in, between its last two spots');
  assert.ok(Math.abs(l.x - d.x) < 1e-9, `${l.x - d.x} off him`);
});

test("a passer pictures his throw's miss as his release's own: off balance, wider", () => {
  const e = snap('missbal', 'gun-doubles--four-verts'),
    qb = e.qb(),
    steady = BD.steadiness(qb),
    a = e.miss(qb, 20, 15, 0);
  qb.balance = 0.5;
  const b = e.miss(qb, 20, 15, 0);
  assert.ok(Math.abs(b / a - steady / BD.steadiness(qb)) < 1e-9, `${a} vs ${b}`);
  assert.ok(b > a, 'wider off balance');
  // one spread for the throw and its picture
  assert.ok(
    /spread = this\.releaseOff\(p, acc, this\.cramped\(p, cx, cz\) \? 1 : 0\) \* long/.test(
      engineSource(),
    ),
  );
});

test('a passer reads a defender breaking on a ball by his own run to it, setting at the spot as his play on the ball has him', () => {
  // the read once ran him at a spot flat out and through it; his play on the ball goes there to
  // set on it (`go`), easing up as he gets there
  const e = snap('lanerun', 'gun-doubles--four-verts', 'over--cover-3-sky'),
    s = e.s,
    d = s.players.find((p) => p.side !== s.players[s.qbSlot].side && !p.down);
  d.vx = 0;
  d.vz = 0;
  const x = d.x + 6,
    z = d.z,
    flat = BD.timeTo(d, x, z, s.field, false, Infinity, d.arm),
    path = [
      [flat, x, 1.5, z],
      [flat + 0.5, x + 10, 1.5, z],
    ],
    b = e.breakOn(d, { x: d.x, z: d.z, vx: 0, vz: 0 }, 0, path),
    [gx, gz] = BD.goneTo(d, x, z, d.top, null, s.field, Math.round(flat / TICK));
  // (given, `B.setTime`: near his run stepped to a stop there)
  const run = Math.hypot(gx - x, gz - z) - d.arm;
  assert.ok(b.m > 0, `short of it by ${b.m.toFixed(2)}: running flat out he would be there`);
  assert.ok(
    Math.abs(b.m - run) < 0.5 * run + 0.1,
    `${b.m.toFixed(3)} vs his run's ${run.toFixed(3)}`,
  );
});

/** The passer's depth and each defender's read, whether he is in a block, his move and how far
 *  from the passer he is: a held ball's field at a glance. */
function field(e) {
  const s = e.s,
    qb = s.players[s.qbSlot];
  return (
    `qb ${((qb.x - s.los) * s.attack).toFixed(1)} ${qb.move}; ` +
    s.players
      .filter((d) => d.side === 1)
      .map(
        (d) =>
          `${d.position}:${d.reads}${e.blockOf(d) ? '*' : ''}:${d.move}:${Math.hypot(
            d.x - qb.x,
            d.z - qb.z,
          ).toFixed(1)}:tries ${d.rushes.length}`,
      )
      .join(' ')
  );
}

test('a passer who keeps the ball after a play-action fake is rushed: once a defender sees through the fake, the ball in his hands reads pass', () => {
  // a person snaps a play action and then holds the ball: no throw, no run. The men who bit on
  // the ride once read run off the line firing out at them and stood in their gaps until the
  // longest a ball stays live ran out (a minute); they read through it and go get him
  let checked = 0;
  for (const seed of seeds('pulled', 6)) {
    const e = new FE.FootballLive();
    e.start(
      S.sampleSnap(seed, {
        offensePlay: 'singleback-deuce--pa-crosser',
        defensePlay: 'wide-9--tampa-2',
        people: ['Home'],
      }),
    );
    const kinds = new Set();
    let seen = '';
    let ran = false;
    for (let k = 0; k < 6000 && !e.result; k++) {
      e.step([
        {
          tick: e.now.tick + 1,
          side: 'Home',
          sx: 0,
          sz: 0,
          held: e.now.tick + 1 === 60 ? F.BUTTON.action : 0,
          pick: -1,
        },
      ]);
      for (const ev of e.events) kinds.add(ev.t);
      // (how the field stands ten seconds in, for the message)
      if (e.s.snap >= 0 && e.s.tick === e.s.snap + 600) seen += field(e);
      if (e.s.snap >= 0 && (e.s.tick - e.s.snap) % 60 === 0 && e.s.tick - e.s.snap <= 480) {
        const q = e.s.players[e.s.qbSlot],
          pad = e.s.pads[0];
        const near = e.s.players
          .filter((d) => d.side === 1)
          .sort((a, b) => Math.hypot(a.x - q.x, a.z - q.z) - Math.hypot(b.x - q.x, b.z - q.z))[0];
        seen += `[${((q.x - e.s.los) * e.s.attack).toFixed(1)} ${q.move} v ${Math.hypot(q.vx, q.vz).toFixed(1)} ${pad?.slot === q.slot} ${e.s.read} faked ${e.s.faked}; near ${near.position} ${Math.hypot(near.x - q.x, near.z - q.z).toFixed(2)} reach ${(near.arm + near.radius + q.radius).toFixed(2)} r ${near.radius.toFixed(2)}/${q.radius.toFixed(2)} ${near.move} cool ${near.cool - e.s.tick} blk ${!!e.blockOf(near)} reads ${near.reads} edge ${e.onEdge(near)} rushes ${near.rushes.slice(-3)} deeper ${((near.x - q.x) * e.s.attack).toFixed(1)} across ${((near.z - q.z) * e.s.across).toFixed(1)} blocker ${e.blockOf(near) ? e.s.players[e.engaged(near)].spot + ' ' + Math.hypot(e.s.players[e.engaged(near)].x - q.x, e.s.players[e.engaged(near)].z - q.z).toFixed(1) + ' v ' + Math.hypot(e.s.players[e.engaged(near)].vx, e.s.players[e.engaged(near)].vz).toFixed(1) + ' pile ' + Math.hypot(e.blockOf(near).vx, e.blockOf(near).vz).toFixed(1) : '-'} qb bal ${q.balance.toFixed(2)} shoved ${q.shoved.toFixed(2)}] `;
      }
      if (e.s.snap >= 0 && e.s.ball.holder === e.s.qbSlot && e.s.thrown < 0) {
        const qb = e.s.players[e.s.qbSlot];
        if ((qb.x - e.s.los) * e.s.attack > 0) ran = true;
      }
    }
    assert.ok(e.result, `${seed}: the snap ends`);
    if (!kinds.has('handoff') && !ran && e.s.snap >= 0) {
      const live = (e.s.tick - e.s.snap) * TICK;
      assert.ok(
        kinds.has('sack') || kinds.has('tackle'),
        `${seed}: brought down (${[...kinds]}; ten seconds in: ${seen})`,
      );
      assert.ok(live < 15, `${seed}: he held it ${live.toFixed(1)} s (${seen})`);
      checked++;
    }
  }
  assert.ok(checked >= 3, `${checked} held it`);
});

test('a carrier taken down has the ball in his arm by the hit and covered on the ground by the end, wherever his catch left it', () => {
  // a high catch left the ball two hands high, and the falls had no ball keys: a receiver lying
  // on the ground held it up in the air
  const falls = [
      'tackled-front',
      'tackled-hit',
      'tackled-legs',
      'tackled-back',
      'tackled-side',
      'shoved-out',
      'sacked',
      'stripped',
    ],
    ground = F.ANCHORS['ground-cover'].at[1],
    carry = F.ANCHORS['carry-right'].at[1];
  for (const name of falls) {
    const m = F.MOVES[name],
      keys = m.ball ?? [];
    assert.ok(keys.length, `${name}: ball keys`);
    assert.ok(keys[0][0] <= m.markers.contact, `${name}: in his arm by the hit`);
    for (const [, a] of keys) assert.ok(F.ANCHORS[a].at[1] <= carry, `${name}: ${a} in reach`);
    assert.equal(keys[keys.length - 1][1], 'ground-cover', `${name}: covered on the ground`);
  }
  assert.deepEqual(F.MOVES['on-ground'].ball, [[0, 'ground-cover']]);
  // and in play: a man on the ground with the ball has it at the ground, never up in the air
  let down = 0;
  for (const seed of seeds('fallball', 10)) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-3-sky');
    for (let k = 0; k < 6000 && !e.result; k++) {
      e.step([]);
      const h = e.s.ball.holder;
      // (held live, or dead in his hands after the whistle)
      if (h < 0 || (e.s.ball.state !== 'held' && e.s.ball.state !== 'dead')) continue;
      const p = e.s.players[h];
      if (
        (!F.isTackleReaction(p.move) && p.move !== 'on-ground') ||
        !p.down ||
        e.s.tick - p.since < 30
      )
        continue;
      const k2 = p.height / FE.AVERAGE_HEIGHT;
      assert.ok(
        e.s.ball.y - p.y <= ground * k2 + 1e-6,
        `${seed}: the ball ${(e.s.ball.y - p.y).toFixed(2)} up off a man on the ground`,
      );
      down++;
    }
  }
  assert.ok(down > 0, 'a man down with the ball');
});

test('a body that keeps running into a man knocks him off his feet; one bump of the same speed does not', () => {
  // a blocker driven back into his own passer carried him 15 to 40 yards on his feet: each tick's
  // bump was under what he stands in one go, and nothing added them up
  const e = snap('shoved', 'gun-doubles--four-verts'),
    s = e.s,
    f = s.field,
    qb = e.qb(),
    ol = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    lev = () => BD.STANDING,
    speed = ol.backpedal,
    shove = (ticks) => {
      Object.assign(qb, { x: 0, z: 0, vx: 0, vz: 0, balance: 1, shoved: 0 });
      Object.assign(ol, { x: ol.radius + qb.radius, z: 0, vx: 0, vz: 0, balance: 1, shoved: 0 });
      let low = 1,
        carried = 0;
      for (let t = 0; t < 120; t++) {
        // the blocker comes back into him at his backpedal for `ticks`, then stops
        if (t < ticks) ol.vx = -speed;
        else ol.vx = 0;
        ol.x += ol.vx * TICK;
        BD.bump(
          [ol, qb],
          f,
          () => false,
          lev,
          () => {},
        );
        // the passer's legs stand him still as hard as his plant lets them
        const v = Math.abs(qb.vx),
          cut = Math.min(v, BD.plantOf(qb, f) * TICK);
        qb.vx -= Math.sign(qb.vx) * cut;
        qb.x += qb.vx * TICK;
        carried = Math.max(carried, -qb.x);
        BD.settle(qb, f);
        low = Math.min(low, qb.balance);
        if (qb.balance < BD.FALL) break;
      }
      return { low, carried };
    };
  const once = shove(1),
    kept = shove(120);
  assert.ok(once.low >= BD.FALL, `one bump: balance ${once.low.toFixed(2)}`);
  assert.ok(
    kept.low < BD.FALL,
    `kept coming: balance ${kept.low.toFixed(2)}, carried ${kept.carried.toFixed(1)}`,
  );
});

test('a lineman locked in a block coming back into his own passer hits him and knocks him off balance; a free teammate steps around him', () => {
  // a rusher drove the tackle back into the passer: the two slid back together as teammates
  // stepping round each other, the passer never lost his feet, and the tackle's set backed up
  // after him (17 yards in a held play-action)
  const e = reach(
      seeds('own', 8),
      'gun-doubles--four-verts',
      'over--cover-3-sky',
      (s) =>
        s.snap >= 0 &&
        s.blocks.some((b) =>
          b.members.some((m) => m.side === 0 && s.players[m.slot].position === 'OL'),
        ),
    ),
    s = e.s,
    qb = e.qb(),
    ol = s.players.find((p) => p.side === 0 && p.position === 'OL' && e.blockOf(p)),
    wr = s.players.find((p) => p.side === 0 && p.position === 'WR'),
    by = e.engaged(ol);
  const into = (m, v) => {
    // he comes back into the passer from in front at `v` yards a second, just touching him
    const ux = s.attack,
      d = m.radius + qb.radius - 0.05;
    Object.assign(qb, { vx: 0, vz: 0, balance: 1, shoved: 0, hitBy: -1 });
    Object.assign(m, { x: qb.x + ux * d, z: qb.z, vx: -ux * v, vz: 0 });
    for (const o of s.players)
      if (o !== qb && o !== m && Math.hypot(o.x - qb.x, o.z - qb.z) < 3) o.x += 20 * s.attack;
    // (the man the blocker is locked with goes along with him, out of the passer's way)
    e.collide();
    return qb.balance;
  };
  const free = into(wr, 4);
  assert.equal(free, 1, 'a free teammate steps round him');
  const hit = into(ol, 4);
  assert.ok(hit < 1, `knocked off balance: ${hit}`);
  assert.equal(qb.hitBy, by, 'by the man driving the blocker');
});

test('a runner keeps his feet brushing his own blocker, including a block inching back toward him', () => {
  const { e, s, p } = carrierAt('run-into-own-blocker', 3);
  const block = s.blocks.find((b) => b.members.some((m) => s.players[m.slot].position === 'OL'));
  assert.ok(block, 'a live line block');
  const ol = s.players[block.members.find((m) => s.players[m.slot].side === p.side).slot];
  const ox = p.x,
    oz = p.z,
    lateral = 0.12;
  for (const drift of [0, -0.25, 0.25]) {
    Object.assign(p, {
      x: ox,
      z: oz,
      vx: s.attack * p.top,
      vz: 0,
      balance: 1,
      shoved: 0,
      hitBy: -1,
    });
    Object.assign(ol, {
      x: ox + s.attack * (p.radius + ol.radius - 0.08),
      z: oz + lateral,
      vx: s.attack * drift,
      vz: 0,
      balance: 1,
      shoved: 0,
    });
    block.vx = ol.vx;
    block.vz = ol.vz;
    e.collide([p, ol]);
    assert.equal(p.balance, 1, 'his own speed into the block costs no balance');
    assert.ok(Math.abs(p.vz) > 0, 'steps around the blocker');
    e.bodies();
    assert.equal(e.fallingNow(p), false);
    assert.equal(p.hitBy, -1, 'no defender gets credit for the brush');
    if (drift < 0) {
      Object.assign(p, { x: ox, z: oz, vx: s.attack * p.top, vz: 0, balance: 1, shoved: 0 });
      Object.assign(ol, { x: ox + s.attack * 2, z: oz + lateral });
      for (const b of s.blocks)
        for (const m of b.members) {
          const o = s.players[m.slot];
          if (o !== ol) o.z = oz + FIELD.width;
        }
      const read = e.bodyOnStep(p, p, ox, oz, 0, ox + s.attack * 3, oz, 3 / p.top, p.top, [], 0);
      assert.ok(read, 'the run read sees the blocker coming toward him');
      assert.equal(
        e.bodyHit.left,
        p.balance,
        'the run read agrees about the runner keeping his feet',
      );
    }
  }
});

test("a pass play's ticks stay in the engine's budget with every read given", () => {
  // every read given in closed form, no men's play run on copies: what that costs a tick, on
  // the plays that ask the most of them
  const ms = [];
  for (const [o, d] of [
    ['gun-doubles--four-verts', 'over--cover-1'],
    ['gun-doubles--four-verts', 'over--cover-3-sky'],
    ['gun-trey--hook-lateral', 'under--two-man'],
    ['gun-doubles--four-verts', 'okie--double-a-fire'],
  ]) {
    const e = snap('tickms', o, d);
    for (let k = 0; k < 600 && !e.result; k++) {
      const t0 = performance.now();
      e.step([]);
      ms.push(performance.now() - t0);
    }
  }
  ms.sort((a, b) => a - b);
  const mean = ms.reduce((a, b) => a + b, 0) / ms.length,
    p99 = ms[Math.floor(ms.length * 0.99)];
  assert.ok(
    mean < 10,
    `mean ${mean.toFixed(2)} ms, p99 ${p99.toFixed(1)}, worst ${ms[ms.length - 1].toFixed(1)} over ${ms.length} ticks`,
  );
});

/** A snap of `o` against `d` stepped till `done`, from the first of `tags`' seeds that gets
 *  there with the engine at hand (null: none did). */
function snapTill(tag, o, d, done, n = 8) {
  for (const seed of seeds(tag, n)) {
    const e = snap(seed, o, d);
    if (until(e, (s) => done(e, s))) return e;
  }
  return null;
}

test('a rusher racing round a blocker is held each step by the hands still on his chest, as his rep has him', () => {
  // the read once raced him round with nothing holding him; the rep holds him by the blocker's
  // grip while he is still on the chest (`heldOn`), and the read takes that hold each step
  const e = snapTill('round', 'gun-doubles--four-verts', 'over--cover-1', (e, s) =>
    s.blocks.some((b) => b.members.length === 2 && s.tick >= s.snap + 10),
  );
  assert.ok(e, 'a block');
  const s = e.s,
    blk = s.blocks.find((b) => b.members.length === 2),
    dm = blk.members.find((m) => m.side === 1),
    d = s.players[dm.slot],
    b = s.players[blk.members.find((m) => m !== dm).slot];
  const held = e.raceRound(d, b, 0, [b], false, Infinity),
    loose = e.raceRound(d, b, 0, [], false, Infinity);
  assert.ok(held > loose, `held ${held}, loose ${loose}`);
  // past the chest the hands hold nothing: from there it is the same race
  const past = e.chestRound(d, b) + 0.01;
  assert.equal(
    e.raceRound(d, b, past, [b], false, Infinity),
    e.raceRound(d, b, past, [], false, Infinity),
  );
});

test('a deep chaser closes on a carrier walking behind the line, whichever way he jiggles', () => {
  // a deep chaser's spot once took the carrier's way at a walk as a run at his top speed
  // from a standing start; jiggling the stick swung that run all over the field and kept him
  // backing off. Each run is now the carrier's own stride from the pace he has (`meetRun`)
  const e = snapTill(
    'jiggle',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) => e.carrier() >= 0 && s.players[e.carrier()].position === 'RB' && s.tick > s.snap + 30,
  );
  assert.ok(e, 'a handoff');
  const s = e.s,
    c = s.players[e.carrier()],
    g = s.attack;
  for (const o of s.players)
    if (o.side === c.side && o !== c) Object.assign(o, { x: o.x - 40 * g, vx: 0, vz: 0 });
  s.blocks.length = 0;
  for (const d of s.players) d.block = null;
  const [x0, z0] = [c.x, c.z];
  let met = -1;
  for (let n = 0; n < 300 && met < 0 && !e.result; n++) {
    // walking, a new way every few ticks
    const h = ((n * 7919) % 360) * (Math.PI / 180);
    Object.assign(c, { x: x0, z: z0, vx: Math.cos(h) * 1.5, vz: Math.sin(h) * 1.5 });
    e.step([]);
    if (
      s.players.some(
        (d) =>
          d.side !== c.side &&
          (d.move.startsWith('tackle') || s.tackles.some((t) => t.by === d.slot)),
      )
    )
      met = n * TICK;
  }
  assert.ok(met >= 0 && met < 3, `first tackle at ${met.toFixed(2)} s`);
});

test('a defender in a block fights to where he meets the runner on his legs, never a spot past their reach', () => {
  // his goal once took the runner on by the time his legs would get to where he sees him, and a
  // spot they never get to (no time at all) put it out at infinity: the block's push went to
  // nothing (`B.engage`) and every man it touched after that with it. He now plays the runner
  // as a pursuer does (`cutOff`): the first spot on his way his legs make, or where the runner
  // is a while on
  let goals = 0;
  for (const seed of seeds('goal', 4)) {
    const e = snap(seed, 'gun-doubles--inside-zone', 'over--cover-1');
    if (!until(e, (s) => e.carrier() >= 0 && s.players[e.carrier()].position === 'RB')) continue;
    const s = e.s,
      c = s.players[e.carrier()];
    // the runner pictured going away faster than anyone's legs get to: no time to get there
    for (let n = 0; n < 120 && !e.result; n++) {
      for (const d of s.players) {
        if (d.side === c.side || !e.blockOf(d) || d.readAt < 0 || s.tick < d.readAt) continue;
        const was = [c.vx, c.vz];
        Object.assign(c, { vx: 40 * s.attack, vz: 40 });
        const g = e.defenderGoal(d);
        Object.assign(c, { vx: was[0], vz: was[1] });
        goals++;
        assert.ok(Number.isFinite(g[0]) && Number.isFinite(g[1]), `${d.position} goal ${g}`);
      }
      e.step([]);
    }
  }
  assert.ok(goals, 'a defender in a block reading the run');
});

test("a deep man's area takes a receiver only when his legs get to where the throw would find him in its time", () => {
  // the read once ran every deep man's legs out to every receiver, even one across the field his
  // legs could never make; and a run followed to the throw's time and no further, a whole number
  // of ticks, read as there on time. Now a spot past what his legs could make isn't run out, and
  // one they might is followed a tick past the throw's time (`inDeepReach`)
  const e = snapTill(
    'deep',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.snap >= 0 && s.tick > s.snap + 40,
  );
  assert.ok(e, 'a pass play under way');
  const s = e.s,
    f = s.field,
    qb = e.qb();
  let n = 0,
    inside = 0;
  for (const d of s.players) {
    if (d.side === qb.side) continue;
    for (const r of s.players) {
      if (r.side !== qb.side || r === qb) continue;
      const dx = r.x - qb.x,
        dz = r.z - qb.z,
        // (the one throw the passer would put on him, its kind given: `kindOn`)
        kind = e.kindOn(qb, qb.x, qb.z, r.x, r.z, (o) => o),
        T = e.flight(qb, Math.sqrt(dx * dx + dz * dz), kind, RN.heading(dx, dz)),
        [wx, wz] = e.onWay(e.known(d, r), r.x, r.z, r.vx, r.vz, T),
        legs = BD.timeTo(d, wx, wz, f, false, Infinity, d.arm),
        got = e.inDeepReach(d, r, r.x, r.z, r.vx, r.vz);
      assert.equal(got, legs <= T, `${d.position} on ${r.position}: legs ${legs}, ball ${T}`);
      n++;
      if (got) inside++;
    }
  }
  assert.ok(n > 20 && inside > 0, `${inside} of ${n} in reach`);
});

test("a man's legs followed only as far as a read asks give his exact time when he gets there sooner, and never a sooner one", () => {
  // the reads that only ask whether he is there by a time follow his legs no further than a tick
  // past it (`B.timeTo`'s `most`): the meet on a run (`meetRun`) and his run as he faces
  // (`legsTime`) rest on this
  const e = snapTill(
    'legs',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) => s.snap >= 0 && s.tick > s.snap + 20,
  );
  assert.ok(e, 'a run under way');
  const s = e.s,
    f = s.field;
  let sooner = 0,
    later = 0;
  for (const p of s.players)
    for (const [dx, dz] of [
      [3, 0],
      [0, 4],
      [-5, 2],
      [8, -6],
      [-2, -9],
      [-12, 1],
    ]) {
      const x = p.x + dx,
        z = p.z + dz,
        full = BD.timeTo(p, x, z, f, false);
      for (const most of [0.2, 0.5, 1, 2, 3]) {
        const t = BD.timeTo(p, x, z, f, false, Infinity, 0, most);
        if (full < most) {
          assert.equal(t, full, `${p.position} to (${dx}, ${dz}) by ${most}`);
          sooner++;
        } else {
          assert.ok(
            t >= most,
            `${p.position} to (${dx}, ${dz}): ${t} before ${most}, legs ${full}`,
          );
          later++;
        }
      }
    }
  assert.ok(sooner && later, `${sooner} sooner, ${later} later`);
});

test('the ground a man running at a deep man gains is given near the run of their legs step by step', () => {
  // `gains` gives both men's runs in closed form (`runFar`), never stepped: close to stepping
  // them all the way
  const e = snapTill(
    'gains',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.snap >= 0 && s.tick > s.snap + 30,
  );
  assert.ok(e, 'a pass play under way');
  const s = e.s,
    grip = BD.gripOf(s.field);
  const stepped = (p, r, v0, flip) => {
    const them = e.known(p, r),
      room = FIELD.half + FIELD.endzone - e.see(p, r).x * s.attack,
      bp = p.backpedal * BD.freshness(p),
      top = BD.topOf(p),
      rTop = Math.max(v0, BD.topOf(them));
    let vd = bp,
      vr = Math.max(0, v0),
      ran = 0,
      lost = 0,
      most = 0;
    for (let t = 0; t < 6 && ran < room; t += TICK) {
      if (t >= flip) {
        if (vd >= vr && vr >= rTop - 0.01) break;
        vd = BD.alongStep(p, vd, top, grip);
      }
      vr = BD.alongStep(them, vr, rTop, grip);
      lost += (vr - vd) * TICK;
      ran += vr * TICK;
      if (lost > most) most = lost;
    }
    return most;
  };
  let n = 0;
  for (const p of s.players) {
    if (p.side === s.poss) continue;
    for (const r of s.players) {
      if (r.side !== s.poss) continue;
      for (const [v0, flip] of [
        [0, 0],
        [4, 0.2],
        [8, 0.4],
        [12, 0],
      ]) {
        const g = e.gains(p, r, v0, flip),
          st = stepped(p, r, v0, flip);
        assert.ok(
          Math.abs(g - st) <= 0.05 * st + 0.1,
          `${p.position} on ${r.position}: ${g} against ${st}`,
        );
        n++;
      }
    }
  }
  assert.ok(n > 100);
});

test("a passer's look weighs a rusher's moves on the men on him once, the same odds as worked out fresh", () => {
  // the look asked the same rusher's moves on the same men at every spot of every lane; within a
  // look nothing on the field moves, so they are worked out once a look (`moveOdds`)
  const e = snapTill(
    'odds',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) =>
      s.tick > s.snap + 10 && s.blocks.some((b) => b.members.some((m) => m.side !== s.poss)),
  );
  assert.ok(e, 'a rusher in a block');
  const s = e.s,
    blk = s.blocks.find((b) => b.members.some((m) => m.side !== s.poss)),
    d = s.players[blk.members.find((m) => m.side !== s.poss).slot],
    blockers = blk.members.filter((m) => m.side === s.poss).map((m) => s.players[m.slot]);
  const fresh = e.moveTriesOf(d, blockers, blk);
  e.oddsOf = new Map();
  const first = e.moveTries(d, blockers, blk),
    again = e.moveTries(d, blockers, blk);
  e.oddsOf = null;
  assert.equal(first, again);
  assert.deepEqual(first, fresh);
  // and between looks nothing is kept
  assert.notEqual(e.moveTries(d, blockers, blk), first);
});

test('a passer takes in a look over the ticks till his next one, every lane weighed once, a share a tick', () => {
  // a look once weighed every lane, each with every defender's pursuit pictured, in the one tick
  // he took it: up to seconds of work in a tick. He now takes it in a share a tick, all of it in
  // the time he takes to look again (`legsNow`, `laneStep`), and goes by the last one he finished
  const e = snapTill(
    'spread',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 30 && s.read === 'pocket',
  );
  assert.ok(e, 'a passer in the pocket');
  const s = e.s,
    qb = e.qb(),
    looks = e.looks(qb),
    t0 = s.tick;
  s.sweep = null;
  s.legs = { room: -Infinity, z: 0, at: t0 - looks };
  const shares = [];
  let done = -1;
  for (let k = 0; k < looks + 2 && done < 0; k++) {
    e.legsNow(qb);
    const at = s.sweep ? s.sweep.k : -1;
    // (asked again in the same tick, he weighs nothing more)
    e.legsNow(qb);
    assert.equal(s.sweep ? s.sweep.k : -1, at);
    if (s.sweep) shares.push(s.sweep.k);
    else done = k;
    s.tick++;
  }
  s.tick = t0 + looks + 2;
  assert.ok(done >= 0 && done <= looks - 1, `done ${done} of ${looks} ticks`);
  assert.equal(s.legs.at, t0, 'the look is dated the tick he began it');
  for (let i = 1; i < shares.length; i++) assert.ok(shares[i] > shares[i - 1], shares.join(' '));
});

test('a passer goes by every lane as he last weighed it, none older than a reaction', () => {
  // a look taken in a share a tick was gone by only once it was done, and then till the next was
  // done: what he went by was up to two reactions old, so a rusher coming free was on him before
  // he knew. Now the lanes a look under way hasn't got to yet stand as his look before had them
  // (`freshBest`): every one he goes by was weighed within a reaction, as when he took a look
  // in a tick
  const e = snapTill(
    'rolling',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 30 && s.read === 'pocket',
  );
  assert.ok(e, 'a passer in the pocket');
  const s = e.s,
    qb = e.qb(),
    looks = e.looks(qb);
  s.sweep = null;
  s.laneAt.length = 0;
  s.legs = { room: -Infinity, z: 0, at: s.tick - looks };
  let rolled = 0;
  for (let k = 0; k < looks * 3; k++) {
    const was = s.legs;
    e.legsNow(qb);
    if (k >= looks) {
      // every lane he has is from within a reaction, and he goes by the best of them
      for (const at of s.laneAt)
        assert.ok(at > s.tick - looks, `lane weighed ${s.tick - at} ticks ago`);
      let best = -1;
      for (let i = 0; i < s.laneRead.length; i++)
        if (s.laneRead[i] > (best < 0 ? -Infinity : s.laneRead[best])) best = i;
      assert.equal(s.legs.room, best < 0 ? -Infinity : s.laneRoom[best]);
      if (s.sweep && s.legs !== was) rolled++;
    }
    s.tick++;
  }
  assert.ok(rolled > 0, 'he goes by a look under way, not only a finished one');
});

test("a passer feels a rusher in a block reach past it onto him, as the rush has it: an arm fought free on his moves' clock", () => {
  // the passer felt a man in a block coming only by a move getting round the blocker: with his
  // man walked back into the passer (or the passer stepped up into him) the rusher's try is an
  // arm fought free and onto him (`rushTry`), and the passer felt nothing of it (0% a try) till
  // he was sacked. Now the passer at a spot in the man's arm's reach past the men on him feels
  // that try, at the odds one strike knocks their hands off
  let found = null;
  for (const seed of seeds('armpast')) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-1');
    until(e, (s) => {
      if (s.tick < s.snap + 30 || s.ball.holder !== s.qbSlot) return false;
      for (const d0 of s.players) {
        const b = e.blockOf(d0);
        if (d0.side !== 1 || !b || !e.showsRush(d0) || d0.aroundRate > 0) continue;
        found = { e, d0, b };
        return true;
      }
      return false;
    });
    if (found) break;
  }
  assert.ok(found, 'a rusher in a block');
  const { e, d0, b: blk } = found,
    s = e.s,
    qb = e.qb(),
    d = e.known(qb, d0),
    blockers = blk.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]),
    first = blockers[0],
    // a spot on his far side from the man on him, in his arm's reach: nobody between them
    l = Math.hypot(d.x - first.x, d.z - first.z) || 1,
    reach = d.radius + qb.radius + d.arm / 2,
    [x, z] = [d.x + ((d.x - first.x) / l) * reach, d.z + ((d.z - first.z) / l) * reach];
  assert.ok(e.armRoundAt(d, x, z, qb.radius, blockers), 'in his reach past the men on him');
  // (a roll on every man on him as any move, by how square each is on his way there)
  const felt = e.shedOdds(d0, qb, x, z),
    odds = e.armOdds(d, blockers, x, z, e.heldFor(blk));
  assert.equal(felt.odds, odds);
  assert.equal(felt.every, e.rehand(d));
  assert.equal(felt.need, 2, 'the first arm a fist on him, the second off the block');
  assert.ok(odds > 0, 'an arm fought free gets him off some of the time');
  // a spot behind the man on him, the blocker's body between them: his moves, as before
  const [bx, bz] = [
      first.x - ((d.x - first.x) / l) * (first.radius + qb.radius + 0.1),
      first.z - ((d.z - first.z) / l) * (first.radius + qb.radius + 0.1),
    ],
    behind = e.shedOdds(d0, qb, bx, bz);
  assert.ok(!e.armRoundAt(d, bx, bz, qb.radius, blockers));
  assert.equal(behind.odds, e.moveOdds(d, blockers, blk, bx, bz).odds);
});

test('a passer prices a pick with the run back a pick is reckoned to get', () => {
  // a pick was priced as the ball over where it was caught, as if the man who caught it went
  // down there: a moon ball picked fifty yards down the field read as good as a punt, and the
  // passer threw them. It is priced with the run back a pick is reckoned to get, not a run
  // pictured for every man who might make it
  let found = null;
  for (const seed of seeds('pickback')) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-1');
    until(e, (s) => {
      if (s.tick < s.snap + 60 || s.ball.holder !== s.qbSlot) return false;
      const qb = e.qb();
      for (const r of s.players) {
        if (r.side !== 0 || !s.eligible.includes(r.slot) || r === qb || r.down) continue;
        e.oddsTick = -1;
        if (e.throwOdds(qb, r).pick > 0.01) {
          found = { e, r };
          return true;
        }
      }
      return false;
    });
    if (found) break;
  }
  assert.ok(found, 'a throw some defender might pick');
  const { e, r } = found,
    qb = e.qb(),
    P = Object.getPrototypeOf(e),
    picked = P.picked,
    afterCatch = P.afterCatch,
    asked = [];
  // (no run after a catch pictured for a defender: only the receiver's own)
  P.afterCatch = function (p, ...rest) {
    assert.equal(p.side, r.side, 'no run back pictured for a defender');
    return afterCatch.call(this, p, ...rest);
  };
  P.picked = function (depth) {
    asked.push(depth);
    return picked.call(this, depth);
  };
  try {
    e.oddsTick = -1;
    e.throwOdds(qb, r, undefined, 0, ['bullet']);
  } finally {
    P.afterCatch = afterCatch;
    P.picked = picked;
  }
  const w = e.windowFor(qb, r, (d) => d, 'bullet', 0, 0),
    depth = e.relX(w.at[0]);
  assert.ok(
    asked.some((x) => Math.abs(x - (depth - 20)) < 1e-9),
    `priced 20 yards back from ${depth}: ${asked}`,
  );
});

test("a chaser's spot on the carrier is worked out fresh every tick from what he sees", () => {
  // a chaser once worked his cut-off and his deep spot out once a reaction and ran at the old
  // one in between; both are now fresh every tick (the maintainer: no reads kept across ticks)
  const e = snapTill(
    'reaim',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) => e.carrier() >= 0 && s.players[e.carrier()].position === 'RB' && s.tick > s.snap + 20,
  );
  assert.ok(e, 'a handoff');
  const s = e.s,
    c = s.players[e.carrier()],
    d = s.players.find((o) => o.side !== c.side && !o.down),
    a = { ...e.see(d, c) },
    b = { ...a, vz: a.vz + 3, vx: a.vx - 2 },
    g = s.attack * e.goal(),
    t0 = s.tick;
  const them = e.known(d, c);
  assert.deepEqual(e.cutSpot(d, c, a), e.cutOff(d, them, a.x, a.z, a.vx, a.vz, 0));
  s.tick++;
  assert.deepEqual(
    e.cutSpot(d, c, b),
    e.cutOff(d, e.known(d, c), b.x, b.z, b.vx, b.vz, 0),
    'the next tick',
  );
  assert.deepEqual(
    e.cutSpot(d, c, a),
    e.cutOff(d, e.known(d, c), a.x, a.z, a.vx, a.vz, 0),
    'the same tick',
  );
  assert.deepEqual(e.meetSpot(d, them, g), e.goalSide(d, them, g));
  const src = engineSource(),
    body = (name) =>
      src.slice(
        src.indexOf(`  private ${name}(`),
        src.indexOf('\n  }\n', src.indexOf(`  private ${name}(`)),
      );
  for (const name of ['meetSpot', 'cutSpot'])
    assert.ok(!/every|meets/.test(body(name)), `${name} keeps a spot across ticks`);
  s.tick = t0;
});

test("a chaser's spot on the carrier passes over only spots his legs can't make in the time", () => {
  // a deep chaser's spot on the carrier's run (`meetRun`) ran his legs out to every spot it
  // looked at; a spot they can't make in the time asked (`B.mightReach`) is now passed over as
  // later than that time, which a run of his legs to it always is
  let n = 0;
  for (const seed of seeds('meetbound')) {
    const e = snap(seed, 'gun-doubles--inside-zone', 'over--cover-1');
    until(e, (s) => s.snap >= 0 && s.tick > s.snap + 40);
    const s = e.s,
      f = s.field;
    for (const p of s.players) {
      if (p.down) continue;
      for (let i = 0; i < 24; i++) {
        const a = i * 0.7,
          r = 2 + i * 1.3,
          x = p.x + r * Math.cos(a),
          z = p.z + r * Math.sin(a),
          most = 0.2 + (i % 8) * 0.35;
        if (BD.mightReach(p, x, z, most, f)) continue;
        n++;
        assert.ok(BD.timeTo(p, x, z, f, false, Infinity, 0, most) >= most, `${p.position} ${i}`);
      }
    }
  }
  assert.ok(n > 50, `spots passed over: ${n}`);
});

test('a passer pictures one run after the catch for a man at a spot, whatever kind of throw gets it there', () => {
  // the kinds of throw pictured on a tick share one run after the catch at a spot; a catch
  // somewhere his eye tells apart from it is a run of its own, and the next tick a fresh one
  const e = snapTill(
    'onecatch',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 40 && s.ball.holder === s.qbSlot,
  );
  assert.ok(e, 'a dropback');
  const s = e.s,
    qb = e.qb(),
    r = s.players.find((o) => o.side === qb.side && o !== qb && s.eligible.includes(o.slot)),
    far = Math.hypot(r.x - qb.x, r.z - qb.z);
  let runs = 0;
  const work = () => ++runs;
  s.afters = {};
  e.afterSeen(qb, r, r.x, r.z, 0, true, work);
  e.afterSeen(qb, r, r.x + 0.01 * far, r.z, 0, true, work);
  assert.equal(runs, 1, 'the same spot to his eye: one run');
  e.afterSeen(qb, r, r.x + 0.2 * far, r.z, 0, true, work);
  assert.equal(runs, 2, 'a spot he tells apart: a run of its own');
  s.tick++;
  e.afterSeen(qb, r, r.x + 0.2 * far, r.z, 0, true, work);
  s.tick--;
  assert.equal(runs, 3, 'the next tick: a fresh run');
});

test('a passer sees the rush and coverage when he weighs a scramble lane', () => {
  const e = snapTill(
    'nearlane',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 30 && s.read === 'pocket',
  );
  assert.ok(e, 'a passer in the pocket');
  const s = e.s,
    qb = e.qb(),
    look = e.laneStart(qb),
    seen = new Set();
  const see = e.see.bind(e);
  e.see = (by, target) => {
    if (by === qb) seen.add(target.slot);
    return see(by, target);
  };
  e.laneStep(qb, look);
  assert.equal(e.localCount, s.players.length - 1);
  assert.ok(look.k > 0, 'candidate lanes scored');
  assert.ok(s.players.filter((p) => p.side !== qb.side).every((p) => seen.has(p.slot)));
});

test('a zone man picks the receiver he plays once a reaction, playing the one he has in between', () => {
  // a zone man worked out which receiver in his area to play every tick, each deep man running
  // out his legs to every man near his zone each time (`inDeepReach`); he now picks as often as
  // he can react to what he sees, as a chaser re-aims
  const e = snapTill(
    'zonepick',
    'gun-doubles--four-verts',
    'nickel-over--cover-3-sky',
    (e, s) =>
      s.tick > s.snap + 30 &&
      s.players.some(
        (d) => d.side === 1 && d.cover?.kind === 'zone' && d.cover.carry < 0 && d.on >= 0,
      ),
  );
  assert.ok(e, 'a zone man on a receiver');
  const s = e.s,
    d = s.players.find(
      (o) => o.side === 1 && o.cover?.kind === 'zone' && o.cover.carry < 0 && o.on >= 0,
    ),
    every = e.looks(d),
    P = Object.getPrototypeOf(e),
    offZone = P.offZone;
  let looked = 0;
  P.offZone = function (...a) {
    looked++;
    return offZone.apply(this, a);
  };
  const t0 = s.tick,
    saved = JSON.stringify([d.x, d.z, d.vx, d.vz, d.facing]),
    picks = [];
  try {
    for (let k = 0; k < 2 * every + 1; k++) {
      looked = 0;
      const [x, z, vx, vz, f] = JSON.parse(saved);
      Object.assign(d, { x, z, vx, vz, facing: f });
      e.zone(d, d.cover, null);
      picks.push(looked > 0);
      s.tick++;
    }
  } finally {
    P.offZone = offZone;
    s.tick = t0;
  }
  // he looks over his area at most once in any reaction's ticks, and at least once in two
  for (let k = 0; k + every <= picks.length; k++)
    assert.ok(picks.slice(k, k + every).filter(Boolean).length <= 1, picks.join(' '));
  assert.ok(picks.filter(Boolean).length >= 1, picks.join(' '));
});

test("a passer pictures a throw's window and its catch run with every man on his feet", () => {
  // a passer's picture of one throw once played every defender's coverage on to the ball's
  // arrival and every defender's chase of the catch out on copies, so it was cut to the three
  // men nearest the catch and two chasers; with two chasers both blocked, a dump to the trailer
  // on the hook and lateral read as a touchdown. Each man's time is now given, a man who can't
  // get near it out on its first check (`outOfIt`, `meetsBy`), so every man is pictured
  const e = snapTill(
    'nearthrow',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 40 && s.ball.holder === s.qbSlot,
  );
  assert.ok(e, 'a dropback');
  const s = e.s,
    qb = e.qb(),
    P = Object.getPrototypeOf(e),
    outOfIt = P.outOfIt,
    meetsBy = P.meetsBy,
    windowed = new Set(),
    chasing = new Set(),
    up = s.players.filter((o) => o.side !== qb.side && !e.known(qb, o).down).length;
  let n = 0,
    whole = 0;
  P.outOfIt = function (q, d, ...rest) {
    windowed.add(d.slot);
    return outOfIt.call(this, q, d, ...rest);
  };
  P.meetsBy = function (d, by, ...rest) {
    if (by.side === qb.side) chasing.add(d.slot);
    return meetsBy.call(this, d, by, ...rest);
  };
  try {
    for (const r of s.players) {
      if (r.side !== qb.side || r === qb || r.down || !s.eligible.includes(r.slot)) continue;
      for (const kind of ['bullet', 'touch']) {
        windowed.clear();
        e.windowFor(qb, r, (d) => e.eyes(qb, d), kind, 0, 1);
        // (a throw out of bounds has no window to picture)
        assert.ok(
          windowed.size === 0 || windowed.size === up,
          `${r.position} ${kind}: ${windowed.size} of ${up} men`,
        );
        if (windowed.size === up) whole++;
        const w = e.windowFor(qb, r, (d) => e.eyes(qb, d), kind, 0, 1);
        chasing.clear();
        e.afterCatch(r, w.at[0], w.at[1], w.at[2], s.attack, {
          qb,
          view: (d) => e.eyes(qb, d),
          windup: 0.3,
        });
        assert.equal(chasing.size, up, `${r.position} ${kind}: ${chasing.size} of ${up} chasing`);
        n++;
      }
    }
  } finally {
    P.outOfIt = outOfIt;
    P.meetsBy = meetsBy;
  }
  assert.ok(n > 3);
  assert.ok(whole > 3, 'windows pictured');
});

test("a passer takes in each rusher's run at him and each block in front of him fresh every tick", () => {
  // the passer once took in each rusher's run at him and each block once a reaction, going by
  // the one he last felt in between (the maintainer: no reads kept across ticks): now each is fresh every
  // tick, once a tick
  const e = snapTill(
    'feltkept',
    'singleback-deuce--pa-crosser',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 10 && s.read === 'pocket',
  );
  assert.ok(e, 'a passer in the pocket');
  const s = e.s,
    qb = e.qb(),
    every = e.looks(qb),
    [qx, qz] = e.passerAt(qb),
    rushers = s.players.filter((d) => d.side === 1 && !d.down && e.rushing(d) && e.inSight(qb, d)),
    P = Object.getPrototypeOf(e),
    shed = P.shedOdds,
    t0 = s.tick;
  assert.ok(rushers.length > 1 && every > 1, 'rushers in his eyes');
  let ran = new Set();
  P.shedOdds = function (d, ...rest) {
    ran.add(d.slot);
    return shed.call(this, d, ...rest);
  };
  e.feltDueOf = null;
  e.rushFelt.length = 0;
  try {
    for (let k = 0; k < 2 * every + 1; k++) {
      for (const d of rushers) {
        ran = new Set();
        e.feltBlock(qb, d, qx, qz, true);
        assert.ok(ran.has(d.slot), `${d.position} block taken in on tick ${k}`);
        ran = new Set();
        e.feltBlock(qb, d, qx, qz, true);
        assert.ok(!ran.has(d.slot), `${d.position} block taken in twice on tick ${k}`);
        e.rushLegs(qb, d, qx, qz, true);
        assert.equal(e.rushFelt[d.slot].at, s.tick, `${d.position} run taken in on tick ${k}`);
      }
      s.tick++;
    }
  } finally {
    P.shedOdds = shed;
    s.tick = t0;
  }
});

test('an open-field runner keeps his read to the next cut', () => {
  const { e, s, p, d } = carrierAt('short-open-read', 20);
  s.way = 0;
  e.see = (_, target) => target;
  for (const o of s.players) {
    if (o === p) continue;
    o.x = p.x + s.attack * 20;
    o.vx = o.vz = 0;
  }
  const clear = allWays(e, p);
  assert.equal(clear.way, 0);
  assert.ok(clear.score > 0 && clear.score <= p.top + 1, 'room is only for the next action');
  d.x += s.attack * 15;
  assert.deepEqual(allWays(e, p), clear, 'a defender far beyond the cut does not change the lane');
});

test('an open-field runner shares a field read across all thirteen cut angles', () => {
  const { e, s, p } = carrierAt('shared-open-read', 2);
  const field = e.readLocalField.bind(e),
    clearance = e.localClearance.bind(e);
  let scans = 0,
    cuts = 0;
  e.readLocalField = (...args) => (scans++, field(...args));
  e.localClearance = (...args) => (cuts++, clearance(...args));
  allWays(e, p);
  assert.equal(scans, 1);
  assert.equal(e.localCount, s.players.length - 1);
  assert.equal(cuts, 13);
});

test('a passer weighing his feet from the pocket looks at a lane every yard across', () => {
  // a passer's look at running from the pocket was cut to a lane two yards apart to save time;
  // each man's time in a lane is now given, so every yard across is a lane again
  const e = snapTill(
    'lanegap',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 30 && s.read === 'pocket',
  );
  assert.ok(e, 'a passer in the pocket');
  const s = e.s,
    qb = e.qb(),
    t0 = s.tick,
    look = e.laneStart(qb);
  try {
    for (let k = 0; k <= e.looks(qb) && !e.laneStep(qb, look); k++) s.tick++;
  } finally {
    s.tick = t0;
  }
  const zs = s.laneZ.slice(0, Math.floor(look.hi - look.lo) + 1);
  assert.ok(zs.length > 3, 'lanes weighed');
  for (let i = 1; i < zs.length; i++) assert.ok(Math.abs(zs[i] - zs[i - 1] - 1) < 1e-9, `${zs}`);
});

test('a back at the line sees all bodies before scoring available gaps', () => {
  const { e, s, p } = carrierAt('shared-front-read', 2);
  const look = e.pickStart(p);
  const field = e.readLocalField.bind(e);
  let scans = 0;
  e.readLocalField = (...args) => (scans++, field(...args));
  allPicks(e, p, look);
  assert.equal(scans, 1);
  assert.equal(e.localCount, s.players.length - 1);
  assert.equal(look.k, look.lanes.length);
  assert.ok(Number.isFinite(look.score));
});

test("a passer's range on the snap's air is worked out before the snap, not on his first throw", () => {
  // the longest throw his arm makes on the day's air took a dozen milliseconds the first time
  // a read asked for it, on a live tick: it is worked out as the snap is set up
  const throwRange = FC.throwRange,
    asked = [];
  let e;
  try {
    FC.throwRange = (...a) => (asked.push(a), throwRange(...a));
    e = snap('rangefirst', 'gun-doubles--four-verts');
  } finally {
    FC.throwRange = throwRange;
  }
  assert.equal(asked.length, 1, 'worked out at the setup');
  assert.equal(asked[0][0], FC.armSpeed(e.sk(e.qb(), 'armStrength')));
});

test("a rusher's run at a spot far off is given, never his rush played out", () => {
  // a picture of a rusher's run at a spot once played his rush out a tick at a time; it is his
  // legs' time there, given
  const e = snapTill(
    'rushfar',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 30 && s.read === 'pocket',
  );
  assert.ok(e, 'a passer in the pocket');
  const s = e.s,
    qb = e.qb(),
    d = s.players.find(
      (o) => o.side === 1 && !o.down && e.rushing(o) && e.rushFelt[o.slot]?.at >= 0,
    ),
    P = Object.getPrototypeOf(e),
    rush = P.rush;
  assert.ok(d, 'a rusher taken in');
  let ran = 0;
  P.rush = function (...a) {
    ran++;
    return rush.apply(this, a);
  };
  try {
    // (a spot the length of the field away: a long way off for his legs)
    const t = e.rushLegs(qb, d, qb.x - 90 * s.attack, qb.z, false);
    assert.ok(t > 90 / d.top, `${t}`);
  } finally {
    P.rush = rush;
  }
  assert.equal(ran, 0);
});

// ---- 60 FPS: the scramble, the protection picture, the catch read, the pile

test("a throw's catch read runs out only the men whose legs could get them there", () => {
  // the read of a catch made high ran every defender's play on to it, the far side of the field
  // too: a man who can't get to the catch by then is no rival for it
  const e = snapTill(
    'meetcut',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 40 && s.ball.holder === s.qbSlot,
  );
  assert.ok(e, 'a dropback');
  const s = e.s,
    qb = e.qb(),
    P = Object.getPrototypeOf(e),
    played = P.played,
    meetOn = P.meetOn;
  let inMeet = null;
  const far = [];
  P.meetOn = function (qb0, r, ...rest) {
    inMeet = r;
    try {
      return meetOn.call(this, qb0, r, ...rest);
    } finally {
      inMeet = null;
    }
  };
  P.played = function (r, d, seen, t) {
    if (inMeet && Math.hypot(seen.x - r.x, seen.z - r.z) > 25 + d.top * t) far.push(d.slot);
    return played.call(this, r, d, seen, t);
  };
  try {
    for (const r of s.players.filter((o) => o.side === qb.side && s.eligible.includes(o.slot))) {
      e.oddsMemo.clear();
      e.throwOdds(qb, r, (d) => e.eyes(qb, d));
    }
  } finally {
    P.played = played;
    P.meetOn = meetOn;
  }
  assert.deepEqual(far, []);
});

test('a last-snap throw values the catch depth as well as immediate room to run', () => {
  const e = hookLast('hookprobe');
  e.s.clock = 0;
  const scoringDepth = 100 - e.s.u.spot;
  const room = 5;
  const dump = e.catchValue(0, room);
  const deep = e.catchValue(scoringDepth / 2, room);
  const touchdown = e.catchValue(scoringDepth, room);
  assert.ok(dump > e.catchValue(0, 0), 'a trailer with an opening can keep the play alive');
  assert.ok(dump < deep && deep < touchdown, 'the same room is worth more closer to the goal');
});

test('a passer weighing his feet looks at the lanes nine yards either side of him, out past the tackles', () => {
  // the lanes within six of him left out the ones just outside the tackles where he gets out of
  // the pocket (he got out of it half as often, and was sacked more): nine either side, each new
  // look centred on him again (the other hash, thirteen yards over, never in it)
  const e = snapTill(
    'lanespan',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 30 && s.read === 'pocket',
  );
  assert.ok(e, 'a passer in the pocket');
  const qb = e.qb(),
    pz = e.acrossOf(qb),
    look = e.laneStart(qb);
  assert.ok(
    look.lo >= Math.round(pz) - 9 && look.hi <= Math.round(pz) + 9,
    `${look.lo} ${look.hi}`,
  );
  assert.ok(look.hi - look.lo > 12, `out past six on both sides of him: ${look.lo} ${look.hi}`);
});

test('a runner reads blockers once and shares the same field across his lanes', () => {
  const e = snapTill(
    'pickodds',
    'empty-quads--qb-power',
    'under--two-man',
    (e, s) =>
      s.read === 'lane' &&
      e.carrier() === s.qbSlot &&
      s.blocks.some((b) =>
        b.members.some((m) => m.side !== s.poss && e.showsRush(s.players[m.slot])),
      ),
    12,
  );
  assert.ok(e, 'a quarterback reading his lanes past a rusher in a block');
  const s = e.s,
    p = s.players[e.carrier()],
    field = e.readLocalField.bind(e);
  let scans = 0;
  e.readLocalField = (...args) => (scans++, field(...args));
  const look = e.pickStart(p, s.lane);
  e.pickStep(p, look);
  assert.equal(scans, 1);
  assert.equal(look.k, look.lanes.length);
  // the odds kept are the ones worked out fresh
  const blk = s.blocks.find((b) => b.members.some((m) => m.side !== s.poss)),
    d = s.players[blk.members.find((m) => m.side !== s.poss).slot],
    blockers = blk.members.filter((m) => m.side === s.poss).map((m) => s.players[m.slot]);
  e.oddsOf = new Map();
  const kept = e.moveTries(d, blockers, blk);
  e.oddsOf = null;
  assert.deepEqual(kept, e.moveTriesOf(d, blockers, blk));
});

test('a defender in a block re-aims on the runner fresh every tick, as a chaser does', () => {
  // a defender in a block reading the run once worked his cut-off on the runner out once a
  // reaction; he now does it fresh every tick from what he sees, as a chaser does (`cutSpot`)
  const fights = (e, s, d, c) =>
    d.side !== c.side &&
    !!e.blockOf(d) &&
    d.readAt >= 0 &&
    s.tick >= d.readAt &&
    e.runnerSeen(d) === c.slot;
  const e = snapTill(
    'blockaim',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) =>
      e.carrier() >= 0 &&
      s.players[e.carrier()].position === 'RB' &&
      s.players.some((d) => fights(e, s, d, s.players[e.carrier()])),
  );
  assert.ok(e, 'a defender in a block reading the run');
  const s = e.s,
    c = s.players[e.carrier()],
    d = s.players.find((o) => fights(e, s, o, c)),
    a = { ...e.see(d, c) },
    b = { ...a, vz: a.vz + 3, vx: a.vx - 2 },
    t0 = s.tick,
    see = e.see.bind(e),
    seenRunner = e.runnerSeen.bind(e);
  let seen = a;
  e.see = (p, o) => (p === d && o === c ? seen : see(p, o));
  e.runnerSeen = (p) => (p === d ? c.slot : seenRunner(p));
  assert.deepEqual(e.defenderGoal(d), e.cutOff(d, e.known(d, c), a.x, a.z, a.vx, a.vz, 0));
  seen = b;
  s.tick++;
  assert.deepEqual(
    e.defenderGoal(d),
    e.cutOff(d, e.known(d, c), b.x, b.z, b.vx, b.vz, 0),
    'the next tick',
  );
  e.see = see;
  e.runnerSeen = seenRunner;
  s.tick = t0;
});

test("a runner's read of a blocked man's arm onto him at a spot in its reach past the men on him has it as the play does", () => {
  // a back weighing a spot by a defender in a block once had the man get off his block and round
  // his blocker before he could tackle him, or never when he couldn't beat the blocker's slide;
  // in the play the man gets an arm free onto him there (`shedTry`, `armRound`): one strike
  // against one hand of each man on him, and he is into the tackle. The read now has that
  const e = snapTill(
    'armread',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) =>
      e.carrier() >= 0 &&
      s.players[e.carrier()].position === 'RB' &&
      s.players.some(
        (d) => d.side !== s.poss && d.position === 'DL' && !!e.blockOf(d) && e.runnerSeen(d) >= 0,
      ),
  );
  assert.ok(e, 'a back with the ball and a defensive lineman in a block who has seen him');
  const s = e.s,
    c = s.players[e.carrier()],
    d = s.players.find(
      (o) => o.side !== s.poss && o.position === 'DL' && !!e.blockOf(o) && e.runnerSeen(o) >= 0,
    ),
    blk = e.blockOf(d),
    blockers = blk.members.filter((m) => m.side !== d.side).map((m) => s.players[m.slot]),
    b = blockers[0],
    // a spot at arm's length off his far side from the men on him: nobody's body between
    ux = d.x - b.x,
    uz = d.z - b.z,
    l = Math.sqrt(ux * ux + uz * uz) || 1,
    r = d.radius + c.radius + d.arm / 2,
    x = d.x + (ux / l) * r,
    z = d.z + (uz / l) * r;
  assert.ok(e.armRoundAt(d, x, z, c.radius, blockers), 'the spot is in his arm past them');
  // the blocker's hands fit inside on him: the block holds him whichever way he turns
  const levs = blk.members.map((m) => m.lev.inside);
  for (const m of blk.members) m.lev.inside = m.slot === b.slot;
  const read = e.shedOdds(d, c, x, z, true, 1),
    seen = e.known(c, d);
  assert.ok(read, 'a block to get off');
  // (onto a runner the arm comes free of the hands on him, the rated roll alone)
  assert.equal(read.odds, e.armOdds(seen, blockers, x, z, e.heldFor(blk), undefined, true));
  assert.equal(read.every, e.rehand(seen));
  assert.ok(read.odds > 0, 'an arm free is a tackle to be had');
  // the first arm is a fist on him: it takes two, one with an arm on him already
  assert.equal(read.need, 2);
  // (the hand on him as he feels it)
  const known = e.known;
  e.known = (q, o) =>
    o === d ? { ...known.call(e, q, o), grabbing: c.slot } : known.call(e, q, o);
  try {
    assert.equal(e.shedOdds(d, c, x, z, true, 1).need, 1);
  } finally {
    e.known = known;
  }
  blk.members.forEach((m, i) => (m.lev.inside = levs[i]));
});

test('a run defender works no shed move on his blocker till his hands are on him', () => {
  // a run defender tried his first move the tick the block began, before his punch got his
  // hands on the man (a pass rusher, and an arm onto the carrier, wait for it): his hands have
  // to be on him to fight the blocker's off
  const e = snapTill(
    'runpunch',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) =>
      e.carrier() >= 0 &&
      s.players[e.carrier()].position === 'RB' &&
      s.players.some((d) => d.side !== s.poss && d.position === 'DL' && !!e.blockOf(d)),
  );
  assert.ok(e, 'a back with the ball and a defensive lineman in a block');
  const s = e.s,
    c = s.players[e.carrier()],
    d = s.players.find((o) => o.side !== s.poss && o.position === 'DL' && !!e.blockOf(o)),
    blk = e.blockOf(d),
    blockers = blk.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]),
    tries = [],
    shed = e.shedMove,
    armRound = e.armRound;
  // the back in his reach the way the ball comes, short of the arm onto him
  e.armRound = () => false;
  e.shedMove = (...a) => tries.push(s.tick);
  Object.assign(d, { work: 0, shedAt: 0, cool: 0 });
  try {
    blk.since = s.tick;
    e.shedTry(blk, d, blockers, c);
    assert.deepEqual(tries, [], 'no move the tick they meet');
    blk.since = s.tick - Math.ceil(e.punch(d) / TICK) + 1;
    e.shedTry(blk, d, blockers, c);
    assert.deepEqual(tries, [], 'none before his punch lands');
    blk.since = s.tick - Math.ceil(e.punch(d) / TICK);
    // (the ball coming at him: he works to get off it)
    Object.assign(c, { x: d.x - s.attack * 1, z: d.z });
    e.shedTry(blk, d, blockers, c);
    assert.equal(tries.length, 1, 'his move once his hands are on him');
  } finally {
    e.shedMove = shed;
    e.armRound = armRound;
  }
});

test("a runner's read of a blocked man getting off his block is the play's own shed move", () => {
  // the back read a man in a block as getting off it on one strike at the blocker's hands each
  // time his hands came back, but the play's run defender sheds with a move (`shedMove`): a
  // strike and his step across against the blocker's answer, each try the move's own time and
  // his hands back. The read now has the move the man would make, at the share such moves beat
  // every man on him, on the move's own clock, from his punch
  const e = snapTill(
    'shedread',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) =>
      e.carrier() >= 0 &&
      s.players[e.carrier()].position === 'RB' &&
      s.players.some((d) => d.side !== s.poss && d.position === 'DL' && !!e.blockOf(d)),
  );
  assert.ok(e, 'a back with the ball and a defensive lineman in a block');
  const s = e.s,
    c = s.players[e.carrier()],
    d = s.players.find((o) => o.side !== s.poss && o.position === 'DL' && !!e.blockOf(o)),
    blk = e.blockOf(d),
    blockers = blk.members.filter((m) => m.side === 0).map((m) => s.players[m.slot]),
    last = blockers[blockers.length - 1],
    known = e.known;
  e.known = (q, o) => o;
  try {
    // a spot toward the ball, past the reach of his arm, the ball coming at him there
    const x = d.x - s.attack * (d.arm + d.radius + c.radius + 0.3),
      z = d.z,
      read = e.shedOdds(d, c, x, z, true, 1);
    assert.ok(read && !read.need, 'a block to get off by his moves');
    const spot = (o, tried) => ({
        tried,
        set: Math.hypot(o.vx, o.vz) < F.MOVES.walk.cycleSpeed,
        bv: e.crossing(d, o, c),
        rv: e.crossing(d, d, c),
        onEdge: false,
        inside: e.inside(blk, o),
        rPad: e.padHeight(d, false),
        bPad: e.padHeight(o, true),
        grip: BD.gripOf(s.field),
      }),
      move = FC.bestRush(
        d,
        e.shedSkill(d),
        blockers[0],
        e.blockSkill(blockers[0]),
        spot(blockers[0], 0),
        d.rushes,
      ),
      tried = FC.triedOf(d.rushes, move),
      share =
        move === 'bull'
          ? 0
          : blockers.reduce(
              (n, o) =>
                n * FC.rushShare(move, d, e.shedSkill(d), o, e.blockSkill(o), spot(o, tried)),
              1,
            ),
      ticks = Math.max(...blockers.map((o) => e.moveTicks(d, o, move))),
      grab = e.inside(blk, last)
        ? FC.holdShare((last.react / BD.freshness(last)) * TICK, last.read, 0)
        : 0,
      race = e.roundTime(d, last, c, blockers);
    assert.equal(read.odds, race === Infinity ? 0 : share * (1 - grab));
    assert.equal(read.every, ticks * TICK + e.rehand(d));
    // from his punch on the man
    assert.ok(
      read.first >=
        Math.max(0, (d.cool - s.tick) * TICK, (blk.since - s.tick) * TICK + e.punch(d)) - 1e-9,
    );
  } finally {
    e.known = known;
  }
});

test('a pass blocker a bull rush knocks back fights for his hands one reaction and a punch after the strike, as the rusher strikes again', () => {
  // a blocker driven back on his heels by a bull rush once waited out two reactions before he
  // could punch for the inside again (his feet back under him, then a reaction more and his
  // punch) while the rusher fired again after one: every bull after the first landed on hands
  // outside and walked him into the passer. He feels the blow and the hands it took at once: his
  // feet back under him, he punches
  const e = snap('seed1', 'empty-quads--all-hitches', 'over--cover-3-match'),
    s = e.s;
  assert.ok(
    until(e, (s) => s.snap >= 0 && s.tick > s.snap),
    'the ball snapped',
  );
  const b = s.players.find((o) => o.side === s.poss && o.position === 'OL'),
    d = s.players.find((o) => o.side !== s.poss && o.position === 'DL');
  assert.ok(b && d, 'a blocker and a rusher');
  const T = 1 / 60,
    ticks = (secs) => Math.ceil(secs / T),
    at = s.tick,
    t = 6,
    was = { heels: b.heels, vx: b.vx, vz: b.vz, balance: b.balance, shoved: b.shoved };
  // a bull that wins its roll (`bullStrike`)
  e.bullStrike([b], at, t);
  const react = Math.ceil(b.react / BD.freshness(b));
  assert.equal(b.heels, at + t + react, 'on his heels over the strike and a reaction');
  // on his heels: his punch once his feet are back under him, whenever it is asked
  for (const k of [0, t, t + react - 1])
    assert.equal(e.refightAt(b, at + k), b.heels + ticks(e.punch(b)), `asked ${k} ticks on`);
  // the rusher's next strike: the strike played out, a reaction and his punch (`rehand`); the
  // blocker's fight for the hands comes as soon, by his own reaction and punch
  assert.equal(e.refightAt(b, at) - (at + t), react + ticks(e.punch(b)));
  // on his feet: a reaction and his punch from when he lost them
  b.heels = -1;
  assert.equal(e.refightAt(b, at), at + ticks(e.rehand(b)));
  Object.assign(b, was);
});

test('a lineman with nobody to block looks for a man every tick, one with a man once a reaction, and at once when his man is gone', () => {
  // a pass blocker with nobody to block looks the rush over for a man every tick, for the man
  // who comes free (looking once a reaction left the pocket open to a man come loose between
  // looks); one with a man looks again on the beat of his looks from the snap, and one whose
  // man is gone looks at once
  const e = snap('seed1', 'empty-quads--all-hitches', 'over--cover-3-match'),
    s = e.s;
  assert.ok(
    until(e, (s) => s.snap >= 0 && s.tick > s.snap),
    'the ball snapped',
  );
  const p = s.players.find(
      (o) =>
        o.side === s.poss &&
        o.position === 'OL' &&
        o.does?.do === 'protect' &&
        o.does.rule !== 'pull' &&
        o.does.rule !== 'screen-set' &&
        e.engaged(o) < 0,
    ),
    d = s.players.find((o) => o.side !== s.poss && !o.down);
  assert.ok(p && d, 'a free pass blocker and a defender');
  const every = Math.max(1, Math.round(p.react / BD.freshness(p))),
    pick = e.pickRusher.bind(e),
    t0 = s.tick,
    at = { x: p.x, z: p.z, vx: p.vx, vz: p.vz, target: p.target },
    looked = [];
  assert.ok(every > 1, 'a reaction longer than a tick');
  e.pickRusher = (b, a) => {
    if (b === p) looked.push(s.tick - s.snap);
    return b === p && p.target >= 0 ? p.target : -1;
  };
  const ticks = [];
  for (let k = 1; k <= 3 * every; k++) ticks.push(k);
  for (const k of ticks) {
    s.tick = s.snap + k;
    p.target = -1;
    e.protect(p, p.does);
  }
  assert.deepEqual(looked, ticks, 'nobody to block: a look every tick');
  // a man on him (not in a block yet): a look on each beat, none between
  looked.length = 0;
  for (const k of ticks) {
    s.tick = s.snap + k;
    p.target = d.slot;
    e.protect(p, p.does);
    for (const b of s.blocks.slice()) if (b.members.some((m) => m.slot === p.slot)) e.endBlock(b);
  }
  assert.deepEqual(
    looked,
    ticks.filter((k) => k % every === 0),
    'a man to block: a look on each beat, none between',
  );
  // his man gone (down), off the beat: he looks at once
  looked.length = 0;
  s.tick = s.snap + every + 1;
  const wasDown = d.down;
  d.down = true;
  p.target = d.slot;
  e.protect(p, p.does);
  assert.deepEqual(looked, [s.tick - s.snap], 'his man gone: a look at once');
  d.down = wasDown;
  e.pickRusher = pick;
  Object.assign(p, at);
  s.tick = t0;
});

test("a zone defender's rally races the men's legs to his area only when it is empty, and comes out as racing them all does", () => {
  // the rally once ran the legs of every man out to the edge of his area, and his own to the
  // passer, on every look, his area empty or not, though only an empty area asks it; and each
  // man's legs to their end. Now he races them only with his area empty, stops at the first man
  // who gets there first, and follows each man's legs no further than the passer's time
  const e = snap('seed1', 'empty-quads--all-hitches', 'over--cover-3-match'),
    s = e.s,
    rally = e.rally.bind(e),
    len = (x, z) => Math.sqrt(x * x + z * z);
  // the race as it was: every man's legs to his area, his own to the passer, each to its end
  const raced = (p, Lx, Lz, R) => {
    const qb = e.qb(),
      q = e.see(p, qb),
      f = s.field;
    if (!e.seesQbWith(p) || p.reads !== 'pass' || e.relX(q.x) > 0) return false;
    const out = [];
    for (const slot of s.eligible) {
      const r = s.players[slot];
      if (r.slot === qb.slot || r.down || e.engaged(r) >= 0) continue;
      const seen = e.eyesOn(p, r);
      if ((seen.x - s.los) * s.attack <= 0) return false;
      out.push(seen);
    }
    const mine = BD.timeTo(p, q.x, q.z, f);
    let reach = true;
    for (const r of out) {
      const rx = e.relX(r.x),
        rz = e.relZ(r.z),
        l = len(rx - Lx, rz - Lz);
      if (l <= R) {
        reach = false;
        continue;
      }
      const [ex, ez] = e.field(s, Lx + ((rx - Lx) * R) / l, Lz + ((rz - Lz) * R) / l);
      if (BD.timeTo(r, ex, ez, f) <= mine) reach = false;
    }
    return reach;
  };
  let looks = 0,
    full = 0,
    timed = 0;
  const timeTo = BD.timeTo;
  e.rally = (p, Lx, Lz, R, empty) => {
    looks++;
    BD.timeTo = (...a) => (timed++, timeTo(...a));
    let r;
    try {
      r = rally(p, Lx, Lz, R, empty);
    } finally {
      BD.timeTo = timeTo;
    }
    const broken = rally(p, Lx, Lz, R, false);
    if (!empty) assert.equal(r, broken, 'his area not empty: no race');
    else {
      const was = raced(p, Lx, Lz, R);
      if (was) full++;
      assert.equal(r, broken || was, 'as racing every man to the end of his legs');
    }
    return r;
  };
  // (a man in his area: nobody's legs are raced)
  const quiet = e.rally.bind(e);
  e.rally = (p, Lx, Lz, R, empty) => {
    if (empty) return quiet(p, Lx, Lz, R, empty);
    const before = timed,
      r = quiet(p, Lx, Lz, R, empty);
    assert.equal(timed, before, 'no legs raced with a man in his area');
    return r;
  };
  until(e, () => false);
  e.rally = rally;
  assert.ok(e.result && looks > 0, `the snap ends (${looks} looks, ${full} raced clear)`);
});

test("a read of whether a man's hands get to a ball by a time follows his legs no further than that time", () => {
  // a defender's read of who a throw is meant for (`meantFor`) ran every man's legs out to every
  // spot on the ball's way down, though it asks only whether he is there by the time the ball is;
  // his legs are now followed a tick past that time, and the answer is the same
  let n = 0;
  for (const seed of seeds('handsby', 3)) {
    const e = snap(seed, 'gun-doubles--four-verts', 'tite-nickel--cover-4');
    until(e, (s) => s.snap >= 0 && s.tick > s.snap + 30);
    for (const p of e.s.players) {
      if (p.down) continue;
      for (let i = 0; i < 16; i++) {
        const a = i * 0.9,
          r = 1 + i * 1.7,
          x = p.x + r * Math.cos(a),
          z = p.z + r * Math.sin(a),
          y = 0.5 + (i % 4) * 0.6,
          t = 0.1 + (i % 8) * 0.3;
        n++;
        assert.equal(
          e.handsTime(p, x, y, z, t + TICK) <= t,
          e.handsTime(p, x, y, z) <= t,
          `${p.position} ${i}`,
        );
      }
    }
  }
  assert.ok(n > 300, `${n} spots`);
});

test("a passer's picture of the catch looks for the spots the receiver's hands make first, and comes out as running every spot out does", () => {
  // the passer's picture of where his receiver meets a throw (`meetOn`) ran the receiver's legs
  // out in full to every spot on the ball's way down, though a spot he makes in the time is all
  // most throws ask; it now looks for those first, his legs followed no further than each spot's
  // time, and runs spots out in full only when he makes none (the one he comes nearest)
  let n = 0;
  for (const seed of seeds('meeton', 3)) {
    const e = snap(seed, 'gun-trips-te--slant-flat', 'stack-nickel--palms'),
      meetOn = e.meetOn.bind(e),
      handsTime = e.handsTime.bind(e),
      handsCould = e.handsCould.bind(e);
    e.meetOn = (...a) => {
      const r = meetOn(...a);
      e.handsTime = (p, x, y, z) => handsTime(p, x, y, z);
      e.handsCould = () => true;
      try {
        assert.equal(r, meetOn(...a), 'as every spot run out in full');
      } finally {
        delete e.handsTime;
        delete e.handsCould;
      }
      n++;
      return r;
    };
    until(e, (s) => s.thrown >= 0);
  }
  assert.ok(n > 20, `${n} catches pictured`);
});

test('a loose ball is one to fall on: he picks it up only when nobody of theirs can get to it before he has it up and going', () => {
  const e = reach(seeds('fourth'), 'gun-doubles-te--inside-zone', 'over--cover-1', live),
    s = e.s,
    mate = s.players.find((p) => p.side === 0 && p.position === 'OL'),
    them = s.players.filter((p) => p.side === 1);
  s.ball.holder = -1;
  s.ball.state = 'loose';
  Object.assign(s.ball, { x: s.los - s.attack * 7, y: 0.12, z: 0, vx: 0, vy: 0, vz: 0 });
  Object.assign(mate, { x: s.ball.x - s.attack, z: 0, vx: 0, vz: 0 });
  // everybody of theirs far off and standing: room
  them.forEach((d, i) =>
    Object.assign(d, { x: s.ball.x + s.attack * 40, z: i * 2 - 10, vx: 0, vz: 0, down: false }),
  );
  assert.equal(e.roomToScoop(mate), true);
  const mine =
    BD.timeTo(mate, s.ball.x, s.ball.z, s.field, false) +
    (F.MOVES['scoop-ball'].ticks + mate.react) * TICK;
  // one of theirs coming: room only while he can't get in a tackle's reach of it first
  const d = them.find((p) => p.position === 'DL');
  let near = 0,
    far = 0;
  for (let yd = 1; yd <= 12; yd += 0.5) {
    Object.assign(d, { x: s.ball.x + s.attack * yd, z: 1 });
    const theirs = BD.timeTo(d, s.ball.x, s.ball.z, s.field, false, Infinity, FE.TACKLE_REACH);
    assert.equal(e.roomToScoop(mate), theirs >= mine, `${yd} yd: ${theirs} vs ${mine}`);
    if (theirs < mine) near++;
    else far++;
  }
  assert.ok(near > 0 && far > 0, `${near} ${far}`);
  // a pass rusher a few yards off it: the lineman falls on it
  Object.assign(d, { x: s.ball.x + s.attack * 4, z: 1 });
  assert.equal(e.roomToScoop(mate), false);
});

test('power against a five technique: the tight end blocks down on him and the tackle doubles the three technique with the guard', () => {
  const e = reach(seeds('pow'), 'i-form-pro--power', 'over--cover-3-sky', (s) => s.snap >= 0),
    s = e.s,
    at = (spot, side) => s.players.find((p) => p.side === side && p.spot === spot);
  e.step([]);
  const three = at('T', 1),
    five = at('E', 1);
  assert.equal(at('RT', 0).target, three.slot, 'the tackle on the double');
  assert.equal(at('RG', 0).target, three.slot, 'the guard on the double');
  assert.equal(at('Y', 0).target, five.slot, 'the tight end down on the end');
});

test('a nose shaded to the play side is a shade front: the uncovered guard and the center double him and the guard climbs to the play-side backer', () => {
  const e = reach(
      seeds('shade'),
      'pistol-trips--inside-zone-weak',
      'over--cover-3-sky',
      (s) => s.snap >= 0,
    ),
    s = e.s,
    at = (spot, side) => s.players.find((p) => p.side === side && p.spot === spot);
  e.step([]);
  assert.equal(e.readFront(), 'shade');
  const nose = at('N', 1);
  assert.equal(at('LG', 0).target, nose.slot);
  assert.equal(at('C', 0).target, nose.slot);
  assert.equal(at('LG', 0).eyes, at('WILL', 1).slot, 'eyes on the play-side backer');
  assert.equal(at('LT', 0).target, at('R', 1).slot, 'the tackle alone on the end');
  // the same front with the run to the strong side is four down: the nose is on the backside
  const f = reach(
    seeds('shade'),
    'pistol-trips--inside-zone',
    'over--cover-3-sky',
    (st) => st.snap >= 0,
  );
  assert.equal(f.readFront(), 'even');
});

test('a back coming out of the backfield before the handoff goes around where the quarterback is stepping to, and the handoff is made', () => {
  for (const seed of seeds('ctr', 4)) {
    const e = snap(seed, 'i-form-pro--counter', 'over--cover-3-sky'),
      s = e.s;
    let touched = false;
    until(e, (st) => {
      const qb = st.players[st.qbSlot],
        f = st.players.find((p) => p.side === 0 && p.spot === 'F');
      if (st.read === 'mesh' && Math.hypot(f.x - qb.x, f.z - qb.z) < f.radius + qb.radius)
        touched = true;
      return st.handedTo >= 0 || !!e.result || st.read !== 'mesh';
    });
    assert.ok(!touched, `${seed}: the fullback ran into the quarterback`);
    assert.equal(s.players[s.handedTo]?.position, 'RB', `${seed}: handed off`);
  }
});

test("the give's back on an option races the man it leaves unblocked in every lane he weighs", () => {
  // (the key shows sit, so the quarterback gives it: the race is the back's)
  const e = (() => {
      for (const seed of seeds('zrk')) {
        const e = snap(seed, 'gun-doubles--zone-read', 'over--cover-3-sky');
        e.keyShows = () => -Infinity;
        if (until(e, (s) => s.handedTo >= 0 && s.readKey >= 0)) return e;
      }
      assert.fail('no snap of the zone read got the give');
    })(),
    s = e.s,
    rb = s.players[s.handedTo],
    raced = new Map(),
    meets = e.meetsBy;
  let look = null;
  e.meetsBy = function (d, by, ...rest) {
    const k = look ? look.k : -1;
    raced.set(k, (raced.get(k) ?? new Set()).add(d.slot));
    return meets.call(this, d, by, ...rest);
  };
  look = e.pickStart(rb);
  // the key far off the lanes: still in every one
  allPicks(e, rb, look);
  e.meetsBy = meets;
  assert.ok(look.lanes.length > 0);
  for (const [, who] of raced) assert.ok(who.has(s.readKey));
});

test('counter against a three technique: the play-side guard takes him and the center blocks back on the nose, not across the formation', () => {
  for (const seed of seeds('ctr3', 3)) {
    const e = snap(seed, 'pistol-trips--counter', 'over--cover-1'),
      s = e.s;
    until(e, (st) => st.snap >= 0 && st.tick - st.snap > 2);
    const at = (spot) => s.players.find((p) => p.side === 0 && p.spot === spot),
      d = s.dir,
      g = at(d > 0 ? 'RG' : 'LG'),
      c = at('C'),
      three = s.players[g.target],
      back = s.players[c.target];
    assert.ok(three && three.position === 'DL', `${seed}: the guard has a down lineman`);
    assert.ok(
      (e.originAcross(three) - e.originAcross(g)) * d > 0,
      `${seed}: the man outside him, the three technique`,
    );
    assert.ok(back && back.position === 'DL', `${seed}: the center has a down lineman`);
    assert.ok(
      Math.abs(e.originAcross(back) - e.originAcross(c)) < 1.3,
      `${seed}: the man by him, not the far end`,
    );
  }
});

test('a back keyed on a puller paces to the pull: flat behind the line to the hole, then up into it', () => {
  for (const play of ['pistol-trips--counter', 'i-form-pro--power'])
    for (const seed of seeds('kah', 3)) {
      const e = snap(seed, play, 'over--cover-1'),
        s = e.s;
      let key = null,
        pred = 0,
        straight = 0,
        arrive = null;
      until(e, (st) => {
        if (st.snap >= 0 && !key) {
          const a = st.players.find((p) => p.does?.do === 'carry').does,
            [hx, hz] = e.field(st, 0, st.hole);
          key = e.at(a.key, 0);
          pred = e.keyAtHole(key, hx, hz);
          straight = BD.timeTo(key, hx, hz, st.field, false);
        }
        if (key && arrive === null && (e.acrossOf(key) - st.hole) * st.dir > -0.5)
          arrive = (st.tick - st.snap) / 60;
        return arrive !== null || !!e.result;
      });
      assert.ok(key && arrive !== null, `${play} ${seed}: the puller gets to the hole`);
      assert.ok(pred > straight, `${play} ${seed}: the pull is longer than a straight line`);
      assert.ok(
        pred >= arrive,
        `${play} ${seed}: he is not at the hole before he gets across to it (${pred} vs ${arrive})`,
      );
    }
});

test('a grab outside a block is looked at when it comes off, for all it took off the man, not on its first tick past him', () => {
  const P = FE.FootballLive.prototype,
    look = P.holdLook,
    seen = [];
  P.holdLook = function (b) {
    if (b.grabPast >= 0) seen.push(b.grabPast);
    return look.call(this, b);
  };
  try {
    for (const play of [
      'gun-doubles--inside-zone',
      'i-form-pro--power',
      'singleback-ace--counter',
      'gun-doubles--outside-zone',
      'gun-doubles--four-verts',
    ])
      for (const def of ['over--cover-1', 'nickel-over--cover-4', 'tite-nickel--cover-3-match'])
        for (const seed of seeds('h', 3)) {
          const e = snap(seed, play, def);
          until(e, () => false);
        }
  } finally {
    P.holdLook = look;
  }
  assert.ok(seen.length >= 5, `grabs looked at: ${seen.length}`);
  assert.ok(Math.max(...seen) > 2, `held past him for up to ${Math.max(...seen)} ticks`);
});

test("a blocker with nobody to his rule never reaches across another lineman for a man in that man's gaps", () => {
  for (const seed of seeds('mz', 3)) {
    const e = snap(seed, 'singleback-deuce--mid-zone', 'over--cover-1'),
      s = e.s;
    until(e, (st) => st.snap >= 0 && st.tick - st.snap > 2);
    const d = s.dir,
      at = (spot) => s.players.find((p) => p.side === 0 && p.spot === spot),
      y = at('Y'),
      g = at(d > 0 ? 'RG' : 'LG'),
      t = at(d > 0 ? 'RT' : 'LT');
    for (const b of s.players.filter((p) => p.side === 0 && p.target >= 0)) {
      const x = s.players[b.target],
        xz = e.originAcross(x) - e.originAcross(b);
      if (x.position !== 'DL') continue;
      for (const o of [g, t, y])
        if (o !== b) {
          const w = e.originAcross(o) - e.originAcross(b);
          assert.ok(
            !(w * xz > 0 && Math.abs(w) < Math.abs(xz) - 0.3),
            `${seed}: ${b.spot} reaches across ${o.spot} for ${x.spot}`,
          );
        }
    }
    const three = s.players.find((p) => p.side === 1 && p.spot === 'T');
    assert.ok(
      [g, t].some((o) => o.target === three.slot),
      `${seed}: the guard or tackle has the three technique`,
    );
  }
});

// ---------------------------------------------------------------------------------------------
// Video-game assist for every player, and the AI's reads given rather than played forward

/** A pass in the air to its man, a few ticks after the throw. */
function inAir(tag) {
  for (const seed of seeds(tag, 10)) {
    const e = snap(seed, 'gun-doubles--four-verts', 'over--cover-1');
    if (until(e, (s) => s.read === 'air' && s.target >= 0 && s.tick > s.thrown + 3)) return e;
  }
  assert.fail('no pass got into the air');
}

test("a pass in a man's arm's reach is pulled into his hands, a step past it is not", () => {
  const e = inAir('pull'),
    s = e.s,
    r = s.players[s.target],
    b = s.ball,
    put = (d) => {
      b.x = r.x + d;
      b.z = r.z;
      b.y = r.y + 1;
      b.vx = 0;
      b.vz = 15;
    };
  put(r.arm + r.radius - 0.05);
  assert.ok(e.pulls(r), 'in his reach, at its nearest');
  put(r.arm + r.radius + FC.STRIDE_BASE + 0.5);
  assert.ok(!e.pulls(r), 'a step past his reach');
  // his hands go and meet it, as far out across as the throw's miss put it of all he can get
  // to (`catchHands`), as the passer reckons the catch (`aloneOdds`)
  const [off] = e.catchHands(r),
    eyes = (s.tick - r.ballAt) * TICK;
  assert.equal(e.handsOf(r, 'hands').off, off);
  assert.ok(
    Math.abs(off - Math.abs(s.thrownAcross) / e.receiverReach(r, b.y, eyes)) < 1e-12,
    `off ${off}`,
  );
});

test("a defender's hands on a pass thrown to another man are his own: as long as he has seen it, as far out as it comes", () => {
  // the assist met every man's hands to the ball set and square, a defender's too, so a man in
  // his own catch for a pick held it about 19 times in 20; the man it is thrown to keeps it
  const e = inAir('pickhands'),
    s = e.s,
    r = s.players[s.target],
    // (a man in coverage: his hands are a cover man's, not a lineman's)
    d = s.players.find((p) => p.side !== s.poss && !p.down && p.cover && p.cover.kind !== 'rush'),
    b = s.ball,
    put = (out) => {
      b.x = d.x + (d.radius + out) * s.attack;
      b.z = d.z;
    };
  put(0.8 * d.arm);
  d.ballAt = s.tick;
  const blind = e.handsOf(d, 'ballSkills');
  assert.ok(blind.seen < FC.SET_HANDS, `just seen: ${blind.seen}`);
  assert.ok(blind.off > 0.7, `reaching: ${blind.off}`);
  put(0);
  d.ballAt = s.tick - Math.round((2 * FC.SET_HANDS) / (1 / 60));
  const set = e.handsOf(d, 'ballSkills');
  assert.ok(
    set.seen >= FC.SET_HANDS && set.off < 1e-9,
    `set, at his chest: ${set.seen} ${set.off}`,
  );
  assert.ok(
    FC.catchShare(set) > FC.catchShare(blind) + 0.2,
    `${FC.catchShare(set)} ${FC.catchShare(blind)}`,
  );
  // the man it is thrown to: by the rule the passer reckons his catch by (`catchHands`)
  const mine = e.handsOf(r, 'hands'),
    [off, seen] = e.catchHands(r);
  assert.equal(mine.off, off);
  assert.equal(mine.seen, seen);
});

test("a run-pass option's key read races the throw's quick line, and its receivers run routes when it goes past the line", () => {
  // the key read timed a lofted touch throw (about a second) for a throw in behind the key, so
  // a key who crashed still got back in time and the quarterback nearly always handed off; a
  // spare receiver stalk-blocked past the line on a slant, interference on the offense
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/football-engine.ts'),
    'utf8',
  );
  assert.ok(!/private flight\([^)]*= 'touch'/.test(src), 'a throw time with no kind named');
  let read = false;
  const kinds = [];
  for (const seed of seeds('rpokey', 12)) {
    const e = snap(seed, 'pistol-doubles--rpo-slant', 'nickel-under--star-fire'),
      fly = e.flight.bind(e),
      give = e.give.bind(e);
    let inGive = false;
    e.give = (q, a) => {
      inGive = true;
      try {
        return give(q, a);
      } finally {
        inGive = false;
      }
    };
    e.flight = (q, d, k) => {
      if (inGive) kinds.push(k);
      return fly(q, d, k);
    };
    if (until(e, (s) => s.decided)) read = kinds.length > 0;
    if (read) break;
  }
  assert.ok(read, 'a key read');
  assert.equal(kinds[0], 'bullet');
  for (const [play, blocks] of [
    ['pistol-trips--rpo-slant', false],
    ['pistol-trips--rpo-bubble', true],
  ]) {
    const e = snap('rpoblock', play, 'over--cover-1'),
      wr = e.s.players.filter((p) => p.side === e.s.poss && p.position === 'WR');
    assert.equal(
      wr.some((p) => p.does?.do === 'block'),
      blocks,
      `${play}: ${wr.map((p) => p.does?.do).join(' ')}`,
    );
  }
});

test('a snap and a pitch in reach are always clean', () => {
  const e = snap('cleansnap', 'gun-doubles--four-verts'),
    qb = e.qb();
  e.takeSnap(qb);
  assert.equal(e.s.ball.holder, qb.slot);
});

test('a man running along the sideline stays inside it; only a run straight out takes him out', () => {
  const e = reach(seeds('keepin'), 'gun-doubles--inside-zone', 'over--cover-3-sky', (s) => {
      const c = s.ball.holder;
      return (
        s.phase === 'live' &&
        s.ball.state === 'held' &&
        c >= 0 &&
        c !== s.qbSlot &&
        s.players[c].side === s.poss &&
        s.players[c].move !== 'handoff-take' &&
        s.players[c].move !== 'snap' &&
        s.read !== 'mesh'
      );
    }),
    s = e.s,
    p = s.players[s.ball.holder],
    edge = FIELD.width / 2 - 0.12 / FC.YARD - p.radius;
  const set = () => {
    p.z = edge - 0.05;
    p.x = 0;
    p.vx = 7;
    p.vz = 0;
    p.facing = 0;
  };
  set();
  for (let k = 0; k < 40; k++) e.keptIn(p, 6, 6);
  assert.ok(p.z <= edge + 1e-6, `along the line: ${p.z.toFixed(3)} past ${edge.toFixed(3)}`);
  set();
  for (let k = 0; k < 40; k++) e.keptIn(p, 0, 8);
  assert.ok(p.z > FIELD.width / 2, `straight out: ${p.z.toFixed(3)}`);
});

test('a move pressed in the middle of another goes as soon as that one ends', () => {
  const e = reach(seeds('queued'), 'gun-doubles--inside-zone', 'over--cover-3-sky', (s) => {
      const c = s.ball.holder;
      return (
        s.phase === 'live' &&
        s.ball.state === 'held' &&
        c >= 0 &&
        c !== s.qbSlot &&
        s.players[c].side === s.poss &&
        s.players[c].move !== 'handoff-take' &&
        s.players[c].move !== 'snap' &&
        s.read !== 'mesh'
      );
    }),
    s = e.s,
    p = s.players[s.ball.holder],
    pad = (pressed) => ({ sx: 0, sz: 0, held: 0, pressed });
  e.stick(p, pad(F.BUTTON.juke), false);
  assert.equal(s.queuedMove?.move, 'juke', 'kept while he is in another move');
  e.stick(p, pad(0), true);
  assert.equal(s.queuedMove, null);
  assert.equal(p.trick?.move, 'juke', 'it goes once he is free');
});

test('a tackler turns into the contact before committing a wrap', () => {
  const e = reach(seeds('lockon'), 'gun-doubles--inside-zone', 'over--cover-3-sky', (s) => {
      const c = s.ball.holder;
      return (
        s.phase === 'live' &&
        s.ball.state === 'held' &&
        c >= 0 &&
        c !== s.qbSlot &&
        s.players[c].side === s.poss &&
        s.players[c].move !== 'handoff-take' &&
        s.players[c].move !== 'snap' &&
        s.read !== 'mesh'
      );
    }),
    s = e.s,
    c = s.players[s.ball.holder],
    d = s.players.find((o) => o.side !== c.side && !o.down && !e.blockOf(o)),
    al = F.MOVES['tackle-wrap'].align,
    lineup = Math.hypot(al.offset[0], al.offset[2]);
  // beside him, turned away from him, standing still
  d.x = c.x;
  d.z = c.z + (lineup + d.arm) * 0.9;
  d.vx = d.vz = 0;
  d.facing = Math.PI / 2;
  d.cool = 0;
  c.vx = c.vz = 0;
  // (his eyes on the carrier as he is now: the man as he knows him, where he is this tick)
  const known = e.known.bind(e);
  e.eyesOn = (q, o) => ({ ...known(q, o), x: o.x, z: o.z, vx: o.vx, vz: o.vz, facing: o.facing });
  e.clearTo = () => true;
  e.tryTackle(d, false);
  assert.ok(!s.tackles.some((t) => t.by === d.slot), 'no reach through the defender’s back');
  d.z = c.z + (d.radius + c.radius) * 0.95;
  d.vx = d.vz = 0;
  d.facing = RK.heading(c.x - d.x, c.z - d.z);
  const started = e.startTackle;
  let attempts = 0;
  e.startTackle = function (...args) {
    attempts++;
    return started.apply(this, args);
  };
  e.tryTackle(d, false);
  assert.equal(attempts, 1, 'a square defender can wrap on real contact');
});

test("a man's time to a spot is given in closed form, close to his legs run out", () => {
  const e = snap('closedlegs', 'gun-doubles--four-verts'),
    s = e.s;
  for (const p of s.players.slice(0, 8)) {
    for (const [dx, dz] of [
      [8, 0],
      [0, 6],
      [-5, 3],
    ]) {
      const b = { ...p, vx: 0, vz: 0 },
        x = p.x + dx,
        z = p.z + dz;
      b.facing = Math.atan2(dz, dx);
      // till he is within half a yard of it (his legs run through it, never braking for it)
      const near = 0.5,
        given = BD.timeTo(b, x, z, s.field, false, Infinity, near);
      // his own legs, a tick at a time, straight at it
      const c = { ...b };
      let k = 0;
      for (; k < 600 && Math.hypot(x - c.x, z - c.z) > near; k++) {
        const l = Math.hypot(x - c.x, z - c.z);
        BD.stride(c, ((x - c.x) / l) * c.top, ((z - c.z) / l) * c.top, null, s.field);
      }
      const ran = k * TICK;
      assert.ok(
        Math.abs(given - ran) <= 0.15 * ran + 2 * TICK,
        `${p.position} ${dx},${dz}: given ${given.toFixed(3)} s, run ${ran.toFixed(3)} s`,
      );
    }
  }
});

test("a deep chaser's angle is given: on the carrier's straight run for the goal", () => {
  const e = reach(seeds('angle'), 'gun-doubles--inside-zone', 'over--cover-3-sky', (s) => {
      const c = s.ball.holder;
      return (
        s.phase === 'live' &&
        s.ball.state === 'held' &&
        c >= 0 &&
        c !== s.qbSlot &&
        s.players[c].side === s.poss &&
        s.players[c].move !== 'handoff-take' &&
        s.players[c].move !== 'snap' &&
        s.read !== 'mesh'
      );
    }),
    s = e.s,
    c = s.players[s.ball.holder],
    d = s.players.find((o) => o.side !== c.side && !o.down && o.position === 'S'),
    g = s.attack * e.goal();
  d.paceBias = 0;
  d.wayBias = 0;
  c.vx = 6 * g;
  c.vz = 0;
  const [x, z] = e.meetRun(d, c, g);
  assert.ok(Math.abs(z - c.z) < 1e-6, `on his line: ${z} vs ${c.z}`);
  assert.ok((x - c.x) * g >= 0, 'ahead of him');
});

test('a passer pictures a zone man at his landmark and a man cover man by his own man play', () => {
  const e = reach(seeds('given-cover'), 'gun-doubles--four-verts', 'over--cover-1', (s) => {
      return s.ball.holder === s.qbSlot && s.tick > s.snap + 15;
    }),
    s = e.s,
    d = s.players.find((o) => o.cover?.kind === 'man' && !o.down),
    seen = { x: d.x, z: d.z, vx: d.vx, vz: d.vz };
  const [ox, oz] = e.foresee(d, seen, 0, d.cover.on);
  assert.ok(Math.hypot(ox, oz) < 0.5, `now he is where he is: ${ox}, ${oz}`);
  // (the first zone, a deep third: with nobody out on a route, his zone play rests over its
  // landmark, at its depth, leaning with the passer's eyes, `deepRest`)
  const routes = s.players.filter((o) => o.side === s.poss && o.does?.do === 'route' && !o.down);
  for (const o of routes) o.down = true;
  try {
    const [zx, zz] = e.foresee(d, seen, 8, -1),
      zone = e.zoneSpot('deep-third', d),
      [, restZ] = e.deepRest(zone[0], zone[1], Infinity);
    assert.ok(Math.abs(d.x + zx - zone[0]) < 0.6, 'at his landmark');
    assert.ok(
      Math.abs(d.z + zz - zone[1]) <= Math.abs(restZ - zone[1]) + 0.6,
      "over it, leaning no more than the passer's eyes",
    );
  } finally {
    for (const o of routes) o.down = false;
  }
  // every man cover man a second on, by his technique on the man (off him backing up, the man
  // closing on him as he comes on), near where his play really has him then: each nearer than
  // standing where he is, and in all within half of it
  const men = s.players.filter((o) => o.cover?.kind === 'man' && !o.down),
    pics = men.map((m) => {
      const [mx, mz] = e.foresee(m, { x: m.x, z: m.z, vx: m.vx, vz: m.vz }, 1, m.cover.on);
      return [m.x + mx, m.z + mz, m.x, m.z];
    });
  for (let k = 0; k < 60; k++) e.step([]);
  assert.ok(s.ball.holder === s.qbSlot, 'the ball still in his hands');
  const off = men.map((m, i) => Math.hypot(m.x - pics[i][0], m.z - pics[i][1])),
    stood = men.map((m, i) => Math.hypot(m.x - pics[i][2], m.z - pics[i][3])),
    mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(
    off.every((o, i) => o < stood[i]) && mean(off) < 0.5 * mean(stood),
    `pictured ${off.map((o) => o.toFixed(2))} yd off where they are; standing ${stood.map((o) => o.toFixed(2))}`,
  );
});

test("a passer's pickup is given: the nearest spare protector takes a free rusher he gets to first", () => {
  const e = reach(seeds('given-pick'), 'gun-doubles--four-verts', 'over--cover-1', (s) => {
      return s.ball.holder === s.qbSlot && s.tick > s.snap + 10;
    }),
    s = e.s,
    qb = e.qb(),
    d = s.players.find((o) => o.side !== qb.side && !o.down),
    o = s.players.find((p) => p.side === qb.side && p.position === 'OL');
  for (const b of s.blocks.slice()) e.unlock?.(s.players[b.members[0].slot]);
  s.blocks.length = 0;
  d.x = qb.x + 8 * s.attack;
  d.z = qb.z;
  d.vx = d.vz = 0;
  o.x = qb.x + 2 * s.attack;
  o.z = qb.z + 0.5;
  o.vx = o.vz = 0;
  e.eyes = (_q, m) => ({ x: m.x, z: m.z, vx: m.vx, vz: m.vz, signal: 0 });
  const rush = () => [
    { slot: d.slot, legs: 2, block: null, collapse: 0, pile: 0, strike: 0, need: 1 },
  ];
  const met = rush();
  e.pickups(qb, qb.x, qb.z, met, [o]);
  assert.ok(met[0].block && met[0].block.met >= 0, 'picked up');
  o.x = qb.x - 30 * s.attack;
  const free = rush();
  e.pickups(qb, qb.x, qb.z, free, [o]);
  assert.equal(free[0].block, null, 'nobody gets to him first: free');
});

test("an option's key is given: the key's own call, crashing on the dive shows keep, sitting shows give", () => {
  let e = null;
  for (const seed of seeds('given-key', 10)) {
    const t = snap(seed, 'gun-doubles--zone-read', 'over--cover-3-sky');
    if (until(t, (s) => s.read === 'mesh' && s.ball.holder === s.qbSlot)) {
      e = t;
      break;
    }
  }
  assert.ok(e, 'a zone read at the mesh');
  const s = e.s,
    qb = e.qb(),
    a = qb.does,
    key = e.keyed(a.read),
    [gx, gz] = e.field(s, 0, e.giveAim().z),
    l = Math.hypot(gx - key.x, gz - key.z) || 1;
  e.eyesOn = (_q, o) => ({ x: o.x, z: o.z, vx: o.vx, vz: o.vz, facing: o.facing });
  // (the race itself: nobody of the line on him or in his way, which the edge test takes on its
  // own)
  e.blockerComing = () => null;
  e.wayAround = (p, x, z, within) => BD.timeTo(p, x, z, s.field, false, Infinity, within);
  key.vx = ((gx - key.x) / l) * 6;
  key.vz = ((gz - key.z) / l) * 6;
  const crash = e.keyShows(key);
  // (the race the key himself plays the mesh by: one function for his call and the read of it)
  assert.equal(crash, e.edgeMargin(key));
  key.vx = key.vz = 0;
  const sit = e.keyShows(key);
  assert.ok(crash > sit, `crash ${crash.toFixed(2)} s, sit ${sit.toFixed(2)} s`);
  assert.ok(crash > 0, 'crashing: keep');
});

test('a defender knows whom a throw is meant for a reaction after it, the ball in his eyes', () => {
  const e = inAir('given-meant'),
    s = e.s,
    d = s.players.find((o) => o.side !== s.poss && !o.down),
    react = Math.round(d.react / BD.freshness(d));
  d.ballAt = s.ball.flight.start;
  s.tick = s.ball.flight.start + react - 1;
  assert.equal(e.meantFor(d), null, 'before his reaction');
  s.tick = s.ball.flight.start + react;
  assert.equal(e.meantFor(d)?.slot, s.target);
  d.ballAt = -1;
  assert.equal(e.meantFor(d), null, 'never had it in his eyes');
});

test('a bull rush drives its blocker back a step, no more than the ground to the passer', () => {
  const e = snap('given-bull', 'gun-doubles--four-verts'),
    s = e.s,
    d = s.players.find((o) => o.side === 1),
    b = s.players.find((o) => o.side === 0 && o.position === 'OL');
  assert.equal(e.bullDrive(d, b, null, 3, 10)[0], FC.STRIDE_BASE);
  assert.equal(e.bullDrive(d, b, null, 3, 0.3)[0], 0.3);
});

test('the reads still forecasting are given: the pile, the throw, the race round a block, the cushion, the kick', () => {
  // none of them plays bodies or the ball forward a tick at a time
  const src = engineSource(),
    body = (name) => {
      const i = src.indexOf(`  private ${name}(`),
        j = src.indexOf('\n  }\n', i);
      assert.ok(i >= 0, name);
      return src.slice(i, j);
    };
  for (const name of ['slideOn', 'raceRound', 'gains', 'kickoffIn', 'throwPath', 'receiverReach'])
    assert.ok(
      !/pileStep|B\.stride\(|alongStep|stepAlong|B\.legsOf\(p\)/.test(body(name)),
      `${name} plays it forward`,
    );
  // a ball's flight is the one law of a ball in the air in closed form: its path a tick at a
  // time is that law read at each tick (`airAt`), never stepped on from the tick before
  const run = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/run.ts'),
      'utf8',
    ),
    i = run.indexOf('export function simulate('),
    sim = run.slice(i, run.indexOf('\n}\n', i));
  assert.ok(/airAt\(from, v0, air, gravity, t\)/.test(sim), 'the flight is the law read each tick');
  assert.ok(!/v\[\d\] [+-]?=|\+= .*gravity/.test(sim), 'no step from the tick before');
});

test("a pile on a held runner is given from the two men's drive and weight: a stronger runner takes it farther", () => {
  const e = reach(seeds('pilegiven'), 'gun-doubles--inside-zone', 'over--cover-3-sky', live),
    s = e.s,
    c = s.players.find((p) => p.side === s.poss && p.position === 'RB'),
    d = s.players.find((p) => p.side !== s.poss && p.position === 'LB'),
    // (up the field for his goal, as the pile drives: `pileStep`)
    g = s.attack * e.goal(),
    m = { hx: g, hz: 0 },
    // square in front of him the tackler faces back down the field; from behind, up it
    front = g > 0 ? Math.PI : 0,
    behind = g > 0 ? 0 : Math.PI,
    slide = (power, facing) => {
      e.heldC = { ...c, x: 0, z: 0, vx: 4 * g, vz: 0, facing: behind, balance: 1, power };
      e.heldD = { ...d, x: g, z: 0, vx: 2 * g, vz: 0, facing, balance: 1 };
      return e.slideOn(c, m);
    },
    weak = slide(c.power * 0.8, front),
    strong = slide(c.power * 1.3, front);
  assert.ok(Number.isFinite(weak) && weak >= 0, `${weak}`);
  assert.ok(strong >= weak, `strong ${strong.toFixed(2)} v weak ${weak.toFixed(2)}`);
  // hung on from behind, his weight sat back, the pile goes on farther than square in front
  assert.ok(slide(c.power, behind) >= slide(c.power, front));
});

test("a throw's arc is given: it lands on the spot in its time, and one past his arm hangs longer", () => {
  const e = reach(seeds('arcgiven'), 'gun-doubles--four-verts', 'over--cover-1', live),
    qb = e.qb(),
    T = 1,
    // (out of his hand where it leaves it, `releaseSpot`)
    hand = (x, z) => {
      const [hx, hz, hy] = e.releaseSpot(qb, { x, z }, 0);
      return [hx, hy, hz];
    },
    path = e.throwPath(qb, hand(qb.x + 20, qb.z + 3), qb.x + 20, 1.5, qb.z + 3, T),
    [x, y, z] = RK.pathAt(path, Math.round(T / TICK));
  assert.ok(Math.hypot(x - (qb.x + 20), z - (qb.z + 3)) < 1e-6 && Math.abs(y - 1.5) < 1e-6);
  // sixty yards in half a second: past any arm, so it gets there later on the soonest arc
  const far = e.throwPath(qb, hand(qb.x + 60, qb.z), qb.x + 60, 1.5, qb.z, 0.5),
    [hx] = RK.pathAt(far, Math.round(0.5 / TICK));
  assert.ok(hx < qb.x + 60 - 1, `${hx - qb.x}`);
});

test("a deep man's cushion is given in closed form, close to the two run out a step at a time", () => {
  const e = reach(seeds('cushion'), 'gun-doubles--four-verts', 'over--cover-3-sky', live),
    s = e.s,
    p = s.players.find((o) => o.side !== s.poss && o.position === 'S'),
    r = s.players.find((o) => o.side === s.poss && o.position === 'WR'),
    grip = BD.gripOf(s.field);
  for (const [v0, flip] of [
    [6, 0.3],
    [3, 0.5],
    [8, 0.2],
  ]) {
    const given = e.gains(p, r, v0, flip),
      them = e.known(p, r),
      bp = p.backpedal * BD.freshness(p),
      top = BD.topOf(p),
      rTop = Math.max(v0, BD.topOf(them));
    // the old walk, kept here only to check against
    let vd = bp,
      vr = v0,
      lost = 0,
      most = 0;
    for (let t = 0; t < 6; t += TICK) {
      if (t >= flip) vd = BD.alongStep(p, vd, top, grip);
      vr = BD.alongStep(them, vr, rTop, grip);
      lost += (vr - vd) * TICK;
      most = Math.max(most, lost);
      if (t > flip && vd >= vr) break;
    }
    assert.ok(Math.abs(given - most) <= 0.15 * most + 0.3, `${v0}: given ${given} v ${most}`);
  }
});

test('no read on a kick or a return, a tackle or a throw with all his arm plays anything forward', () => {
  // the punter's angle once flew each angle he might lay it at, the rushers flew the usual kick,
  // the kicker flew it in his head for the wind, the returner ran his legs out under it (eleven
  // times a tick for his pace), a throw with all his arm was flown, and a tackle's read played
  // the tackler's steps out on a copy: each is given now
  const src = engineSource(),
    body = (name) => {
      const i = src.indexOf(`  private ${name}(`),
        j = src.indexOf('\n  }\n', i);
      assert.ok(i >= 0, name);
      return src.slice(i, j);
    };
  for (const name of [
    'layAngle',
    'aiMeter',
    'usualKick',
    'pickFielder',
    'returner',
    'paceFor',
    'armsAt',
    'breakOn',
  ])
    assert.ok(
      !/kickPath\(|K\.simulate|K\.aim\(|goToTime|goneTo\(|intoTackle|B\.stride\(|B\.goTo\(|carryTable\(/.test(
        body(name),
      ),
      `${name} plays it forward`,
    );
});

/** A man's legs stepped a tick at a time to a spot and set there (`BD.goTo`): what a given time
 *  to it is held against here, never in the engine. */
function steppedTo(p, x, z, want, f) {
  const b = BD.legsOf(p, { ...p }),
    near = BD.SET_AT / f.unit;
  for (let k = 0; k < 600; k++) {
    if (Math.hypot(x - b.x, z - b.z) < near) return k * TICK;
    BD.goTo(b, x, z, want, null, f);
  }
  return Infinity;
}
test('a man’s run to a spot and set there is given near his legs stepped there and set', () => {
  const e = reach(seeds('settime'), 'gun-doubles--four-verts', 'over--cover-3-sky', live),
    s = e.s;
  let n = 0;
  for (const p of s.players) {
    if (p.down) continue;
    for (const [ax, az] of [
      [3, 0],
      [-6, 4],
      [12, -8],
      [20, 5],
    ]) {
      const x = p.x + ax,
        z = p.z + az,
        given = BD.setTime(p, x, z, s.field, p.top),
        stepped = steppedTo(p, x, z, p.top, s.field);
      assert.ok(
        Math.abs(given - stepped) <= 0.12 * stepped + 3 * TICK,
        `${p.position} ${ax},${az}: given ${given.toFixed(3)} stepped ${stepped.toFixed(3)}`,
      );
      // and short of it by the time he is set, nothing left
      assert.ok(BD.setLeft(p, x, z, s.field, p.top, given + TICK) < 0.15);
      n++;
    }
  }
  assert.ok(n > 40, `${n}`);
});

test('a punt as its men read it comes down as far out as he swings it, its hang given', () => {
  const e = new FE.FootballLive();
  e.start(
    S.sampleKick('punt', 'given', { offensePlay: 'punt', defensePlay: 'punt-safe' }, [78, 78]),
  );
  const s = e.s,
    [fx, fz] = e.kickSpot();
  for (const D of [30, 40, 50]) {
    const path = e.givenKickPath(fx, fz, RK.heading(s.attack, 0), D, 'floor'),
      lx = path[path.length - 3],
      { T } = e.givenKick(D);
    assert.ok(
      Math.abs(Math.abs(lx - fx) - D) < 1,
      `${D}: comes down ${Math.abs(lx - fx).toFixed(1)}`,
    );
    assert.ok(Math.abs((path.length / 3 - 1) * TICK - T) <= 2 * TICK, `${D}: hang ${T}`);
  }
  // a longer one hangs longer
  assert.ok(e.givenKick(50).T > e.givenKick(30).T);
});

test('a man running straight into a tackler is met by his arms: nobody runs through a body', () => {
  const { e, s, p, d } = carrierAt('runinto', 1.6);
  d.facing = RK.heading(p.x - d.x, p.z - d.z);
  const [short] = e.armsAt(d, p, 'tackle-wrap', 0, d, e.known(d, p));
  assert.ok(short <= 0, `${short}`);
  // going away from him out of reach, he is not
  Object.assign(p, { x: d.x - s.attack * 3, vx: -s.attack * 8 });
  assert.ok(e.armsAt(d, p, 'tackle-wrap', 0, d, e.known(d, p))[0] > 0);
});

test("a man's time to cover ground on his legs is given phase by phase, the run it gives back the ground", () => {
  // (the time once found by Newton's steps over the whole run: now each even push is a square
  // root, the push fading toward his top a few steps inside its own phase)
  let worst = 0,
    n = 0;
  for (const top of [6, 8.5, 10.2])
    for (const acc of [3, 7, 14])
      for (const v0 of [0, 2, 6, 11])
        for (const grip of [Infinity, 5, 9])
          for (const d of [0.3, 2, 9, 30, 80]) {
            const t = BD.runFor(top, acc, v0, d, grip, top * 1.1);
            worst = Math.max(worst, Math.abs(BD.runFar(top, acc, v0, t, grip, top * 1.1) - d));
            n++;
          }
  assert.ok(n > 500 && worst < 1e-5, `${worst} off over ${n}`);
});

test('a passer weighs the one throw to each man fresh every tick, and his eyes picture the man they are on fresh', () => {
  // every throw to every man was once weighed once a reaction on its own beat, going by the old
  // picture in between (the maintainer: no reads kept across ticks): now every one is weighed every tick,
  // once a tick, and the throw he has his eyes on is pictured fresh each tick (`seenWorth`). One
  // throw to each man, its kind given (`kindOn`, the maintainer Nov 27)
  const e = snapTill(
    'beats',
    'gun-doubles--four-verts',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 4 && s.read === 'pocket' && s.ball.holder === s.qbSlot,
  );
  assert.ok(e, 'a passer in the pocket');
  const s = e.s,
    qb = e.qb(),
    every = Math.max(1, Math.round(qb.react)),
    P = Object.getPrototypeOf(e),
    throwOdds = P.throwOdds,
    r = s.players.find((o) => o.side === qb.side && o !== qb && o.legs.length && !o.down),
    asked = [];
  let now = [],
    pictured = 0;
  P.throwOdds = function (q, o, view, later, kinds, ...rest) {
    if (q === qb && later && (kinds === undefined || kinds.length === 1))
      now.push(`${o.slot}/${kinds?.[0] ?? 'given'}`);
    if (q === qb && o === r && !later) pictured++;
    return throwOdds.call(this, q, o, view, later, kinds, ...rest);
  };
  const t0 = s.tick;
  try {
    for (let k = 0; k < 2 * every; k++) {
      now = [];
      e.holding(qb, e.rushClock(qb), e.looks(qb), -Infinity);
      e.holding(qb, e.rushClock(qb), e.looks(qb), -Infinity);
      asked.push(now);
      now = [];
      pictured = 0;
      e.seenWorth(qb, r);
      e.seenWorth(qb, r);
      assert.equal(pictured, 1, `tick ${k}: the throw pictured once`);
      s.tick++;
    }
  } finally {
    P.throwOdds = throwOdds;
    s.tick = t0;
  }
  // every one every tick, none twice in a tick
  const all = new Set(asked.flat());
  assert.ok(all.size >= 3, `${all.size} throws weighed`);
  for (const [k, seen] of asked.entries()) {
    assert.equal(new Set(seen).size, seen.length, `twice on tick ${k}: ${seen}`);
    assert.equal(seen.length, all.size, `tick ${k}: ${seen.length} of ${all.size}`);
  }
});

test("on the half's last play a run read reads through to its end, its chance to score however small", () => {
  const e = hookLast('hookprobe');
  until(e, (s) => s.snap >= 0 && s.ball.holder === s.qbSlot);
  assert.equal(e.lastPlay(), true);
  assert.equal(e.allButNone(), 0);
  const o = snap('notlast', 'gun-doubles--four-verts');
  until(o, (s) => s.snap >= 0);
  assert.ok(o.allButNone() > 0, 'all but none otherwise');
});

test("the blocks in a man's way to a catch are worked out once and are the same whichever way he runs on", () => {
  const e = snapTill(
    'acblocks',
    'gun-doubles--smash',
    'over--cover-1',
    (e, s) => s.tick > s.snap + 40 && s.ball.holder === s.qbSlot,
  );
  assert.ok(e, 'a dropback');
  const s = e.s,
    qb = e.qb(),
    r = s.players.find((o) => o.side === qb.side && o !== qb && o.legs.length && !o.down),
    pass = { qb, view: e.eyesFor(qb), windup: 0.3 },
    x = r.x + s.attack * 4,
    z = r.z;
  e.afterCatch(r, x, z, 0.8, s.attack, pass, 0);
  const kept = Array.from(e.acLate);
  for (const lane of [-0.5, 0.5, 1.2]) {
    e.afterCatch(r, x, z, 0.8, s.attack, pass, lane);
    assert.deepEqual(Array.from(e.acLate), kept, `way ${lane}`);
    // (worked out afresh, the same)
    e.acLateKept.field = null;
    e.afterCatch(r, x, z, 0.8, s.attack, pass, lane);
    assert.deepEqual(Array.from(e.acLate), kept, `way ${lane} fresh`);
  }
});

test('a hit a run read pictures is the same on the copies kept for the tick as on fresh ones', () => {
  const e = snapTill(
    'heldcopy',
    'i-form-pro--power',
    'over--cover-1',
    (e, s) => e.carrier() >= 0 && e.carrier() !== s.qbSlot && s.tick > s.snap + 20,
  );
  assert.ok(e, 'a handoff');
  const s = e.s,
    c = s.players[e.carrier()],
    men = s.players.filter((d) => d.side !== c.side && !d.down).slice(0, 4);
  for (const d of men) {
    const m = { d, w: 3, x: c.x + s.attack * 3, z: c.z, t: 0.5, hx: s.attack, hz: 0 },
      kept = e.heldOdds(c, m);
    e.heldStamp++;
    assert.equal(e.heldOdds(c, m), kept, `${d.position}`);
  }
});

test("a snap's down values warmed between snaps are still kept when it asks, both ways round", () => {
  // the tables are kept a pair at a time, made the last to go when warmed: the other reckonings
  // asked for between snaps (a try, the clock calls) never push out the way round the snap asks
  // for (it was built on the tick, some 25 ms, when they did)
  const FV = require(path.resolve(dir, 'live/football-value.js')),
    side = (l) => FV.sideOf({ power: l, accuracy: l }, l, 1.2),
    a = side(70),
    b = side(71);
  while (!FV.warmWorth(a, b));
  const back = FV.worthOf(b, a);
  for (let i = 0; i < 7; i++) FV.worthOf(side(50 + i), a);
  assert.equal(FV.worthOf(b, a), back, 'the way round kept with its pair');
  while (!FV.warmWorth(a, b));
  FV.worthOf(side(60), a);
  assert.equal(FV.worthOf(b, a), back, 'warmed again: the last pair to go');
});

test("a snap's down values are all taken as it starts, none worked out on a tick", () => {
  // the down linemen's guess at the count asks what a down is worth to the offense as the
  // defense's staff reckons it: taken at the start with the rest, not on the tick they set
  const FV = require(path.resolve(dir, 'live/football-value.js')),
    worthOf = FV.worthOf,
    e = snap('worthsetup', 'gun-doubles--four-verts');
  let asked = 0;
  FV.worthOf = (...a) => (asked++, worthOf(...a));
  try {
    assert.ok(
      until(e, (s) => s.snap >= 0 && s.tick > s.snap + 60),
      'the snap goes',
    );
  } finally {
    FV.worthOf = worthOf;
  }
  assert.equal(asked, 0);
});

test('touch is one arc over the man in its way: halfway with nobody there, dropped in over the man on the receiver', () => {
  // there were three throws, a bullet, touch over a man halfway and a lob over a man a step
  // short of the catch; touch and the lob are now one arc (the maintainer: two throws), over whichever
  // man is in the ball's way as the passer sees him
  const src = engineSource();
  assert.ok(/type ThrowKind = 'bullet' \| 'touch';/.test(src), 'two kinds of throw');
  assert.ok(!src.includes("'lob'"), 'a lob kind is back');
  // a double tap and a hold on a receiver's button both put air under it
  assert.ok(/pad\.held & \(B\.lob \| B\.touch\) \? 'touch' : 'bullet'/.test(src));
  const e = beforeThrow('arc-0', 'gun-doubles--four-verts');
  assert.ok(e, 'a throw');
  const s = e.s,
    qb = s.players[s.qbSlot],
    them = s.players.filter((o) => o.side !== qb.side),
    kept = them.map((o) => [o.x, o.z, o.down]),
    view = (d) => d,
    d = 20,
    [fx, fz] = [qb.x, qb.z],
    [cx, cz] = [qb.x + s.attack * d, qb.z];
  try {
    them.forEach((o, i) => Object.assign(o, { x: qb.x - s.attack * 30, z: i * 3, down: false }));
    assert.equal(e.inWay(qb, fx, fz, cx, cz, view), 0, 'nobody in its way');
    const m = them[0];
    // on the receiver: dropped in over him, a step short of the catch at most
    Object.assign(m, { x: cx - s.attack * 0.3, z: cz });
    const on = e.inWay(qb, fx, fz, cx, cz, view);
    assert.ok(Math.abs(on - (d - 0.3)) < 1e-9, `along ${on}`);
    // behind him, his reach over the catch: the man on him too
    Object.assign(m, { x: cx + s.attack * 0.5, z: cz });
    assert.equal(e.inWay(qb, fx, fz, cx, cz, view), d);
    // off the line by more than his reach: not in its way
    Object.assign(m, { x: cx - s.attack * 3, z: cz + m.arm + m.radius + 0.5 });
    assert.equal(e.inWay(qb, fx, fz, cx, cz, view), 0, 'wide of it');
    // in the near half: the arc's halfway floor is over him
    Object.assign(m, { x: qb.x + s.attack * 6, z: cz });
    assert.equal(e.inWay(qb, fx, fz, cx, cz, view), 0, 'underneath, near the passer');
    // the farther along the man in its way, the higher the arc and the longer it hangs; with
    // nobody there it is the old touch, over a man halfway
    const drop = 0.3,
      bullet = e.lofted(qb, d, drop, 'bullet'),
      open = e.lofted(qb, d, drop, 'touch', 0),
      half = e.lofted(qb, d, drop, 'touch', d / 2),
      over = e.lofted(qb, d, drop, 'touch', on);
    assert.deepEqual(open, half);
    assert.ok(over.th > open.th && over.T > open.T, `${over.th} ${over.T} vs ${open.th} ${open.T}`);
    assert.ok(open.th >= bullet.th - 1e-9 && over.T > bullet.T + 0.5, `${over.T} vs ${bullet.T}`);
    // clamped to a step short of the catch: a man past it is the same arc as one a step short
    assert.deepEqual(
      e.lofted(qb, d, drop, 'touch', d),
      e.lofted(qb, d, drop, 'touch', d - FC.STRIDE_BASE),
    );
  } finally {
    them.forEach((o, i) => ([o.x, o.z, o.down] = kept[i]));
  }
});

test("a ball carrier's look at the line and over the open field is whole every tick", () => {
  // both looks were once cut into shares, a few lanes or ways a tick over a reaction, so the
  // early ones were older than the late ones (the maintainer: no reads spread over ticks)
  const src = engineSource(),
    body = (name) =>
      src.slice(
        src.indexOf(`  private ${name}(`),
        src.indexOf('\n  }\n', src.indexOf(`  private ${name}(`)),
      );
  assert.ok(!/looks\(/.test(body('pickStep')), 'the look at the line cut into shares');
  assert.ok(/private openWay\(p: Player\) \{/.test(src), 'the look over the field cut into shares');
  const e = snapTill(
    'wholelook',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) =>
      e.carrier() >= 0 &&
      s.players[e.carrier()].position === 'RB' &&
      s.read === 'lane' &&
      !s.scramble,
  );
  assert.ok(e, 'a back at the line');
  const s = e.s,
    P = Object.getPrototypeOf(e),
    pickStep = P.pickStep,
    looked = [];
  P.pickStep = function (p, look) {
    const r = pickStep.call(this, p, look);
    looked.push([this.s.tick, look.k, look.lanes.length]);
    return r;
  };
  try {
    for (let k = 0; k < 4 && s.read === 'lane'; k++) e.step([]);
  } finally {
    P.pickStep = pickStep;
  }
  assert.ok(looked.length > 0, 'a look at the line');
  for (const [tick, k, n] of looked) assert.equal(k, n, `tick ${tick}: ${k} of ${n} lanes`);
  assert.equal(new Set(looked.map((l) => l[0])).size, looked.length, 'one look a tick');
});

test('a read of where a man on his way will be runs his rated legs, never his speed now held on', () => {
  // the chase, cut-off, drop, deep-reach, pitch and lead reads once moved a man on at the speed
  // he had (x + vx·t), or timed a run as ground over his top speed, or with a private leg sum;
  // a man from a stand or a jog speeds up as his acceleration takes him. Every one now runs
  // his legs by the body law (`onWay`: `B.runFar` from his speed now, as the reader knows him)
  const src = engineSource();
  for (const gone of [
    'function onRunZ(',
    'function onRunAt(',
    'soonestOn(',
    'soonestLine(',
    'const reachTime',
  ])
    assert.ok(!src.includes(gone), `${gone} is still a stand-in`);
  assert.ok(!/0\.5 \* [a-z.]*accel[a-zA-Z.()]* \* /.test(src), 'a private leg sum');
  // a man moved on at his speed now over a read's time, by any name (the ball's own flight and
  // a body's own tick of travel are physics, not reads)
  const held =
    /\b([a-z]+)\.x \+ \1\.vx \* (?!TICK\b)[a-zA-Z(]|\[[a-z.]+vx \* (t|react)\b|\/ [a-z]+\.top\b \+|STEP \/ [a-z]+\.top|Math\.max\(0, vx\) \*/;
  // Once arms reach the runner, heldHere evaluates a swept collision at tackleContactIn's
  // time of impact. Both copies carry their incident velocity into tackleMeet (tested below).
  const impactCopy =
    /this\.heldCopy\(([dp]), [01], \1\.x \+ \1\.vx \* until, \1\.z \+ \1\.vz \* until,/;
  const hit = src
    .split('\n')
    .filter((l) => held.test(l) && !/K\.launch|path\.push/.test(l) && !impactCopy.test(l));
  assert.deepEqual(hit, [], 'a man held at his speed now');
  const e = snapTill(
    'onway',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) => e.carrier() >= 0 && s.players[e.carrier()].position === 'RB' && s.tick > s.snap + 20,
  );
  assert.ok(e, 'a handoff');
  const s = e.s,
    c = s.players[e.carrier()],
    d = s.players.find((o) => o.side !== c.side && !o.down),
    them = e.known(d, c),
    fresh = BD.freshness(them) * BD.steadiness(them),
    grip = BD.gripOf(s.field);
  // a jog straight across the field, a second on: his legs take him there, farther than the jog
  const [x0, z0, v0, t] = [c.x, 0, 3, 1],
    [x, z] = e.onWay(them, x0, z0, v0, 0, t),
    top = Math.max(v0, them.top * fresh),
    far = BD.runFar(top, them.accel * fresh, v0, t, grip, Math.max(top, them.top));
  assert.ok(Math.abs(x - x0 - far) < 1e-9 && z === z0, `ran ${x - x0} of ${far}`);
  assert.ok(far > v0 * t + 0.5, 'he speeds up');
  // the speed he is going then comes with it
  const v = [0];
  e.onWay(them, x0, z0, v0, 0, t, Infinity, v);
  assert.ok(v[0] > v0 && v[0] <= top + 1e-9, `speed then ${v[0]}`);
  // a man standing still stays where he is
  assert.deepEqual(e.onWay(them, x0, z0, 0, 0, t), [x0, z0]);
  // the chaser's cut-off is the first spot on that run he makes, never the jog held on
  const seen = { ...e.see(d, c) },
    // (`CUT_OFF`; his arms on him, a wrap's lineup and his arm off the man's spot)
    T = Math.min(
      e.cutOffIn(d, them, seen.x, seen.z, seen.vx, seen.vz, 0, 2.5, FE.TACKLE_LINEUP + d.arm),
      2.5,
    );
  assert.deepEqual(
    e.cutOff(d, them, seen.x, seen.z, seen.vx, seen.vz, 0),
    e.onWay(them, seen.x, seen.z, seen.vx, seen.vz, T),
  );
});

// ---- the simplified-calculation sweep (the maintainer Nov 26, 2:36-2:49 PM)

test('one law of a ball in the air: closed form, exact aim, drag on its whole flight, and wind', () => {
  // (the maintainer: "Why do we not calculate the actual fucking ball throw in the air?"; "ball in the
  // air should not be the same value for everyone")
  const air = { drag: FC.SPIRAL, wind: [2, -1] },
    g = FC.GRAVITY,
    from = [0, 2, 0],
    to = [40, 1.3, 6];
  for (const T of [0.8, 1.4, 2.5]) {
    const v = RK.aim(from, to, T, g, air),
      at = RK.airAt(from, v, air, g, T);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(at[i] - to[i]) < 1e-9, `${T}: ${at}`);
    // the flight flown is the law's, tick by tick
    const path = RK.simulate(from, v, g, air, Math.round(T / TICK));
    const [px, py, pz] = RK.pathAt(path, Math.round(T / TICK));
    const exact = RK.airAt(from, v, air, g, Math.round(T / TICK) * TICK);
    assert.ok(Math.hypot(px - exact[0], py - exact[1], pz - exact[2]) < 1e-9);
  }
  // the air slows it: aimed the same, a ball through thicker air has to leave faster
  assert.ok(
    RK.aimSpeed(from, to, 1.4, g, { drag: 2 * FC.SPIRAL, wind: [0, 0] }) >
      RK.aimSpeed(from, to, 1.4, g, { drag: FC.SPIRAL, wind: [0, 0] }),
  );
  // the soonest an arm gets it there: within the arm, and later for a weaker one
  const strong = RK.soonest(from, to, RK.TICK ?? TICK, g, air, FC.armSpeed(95)),
    weak = RK.soonest(from, to, TICK, g, air, FC.armSpeed(40));
  assert.ok(strong !== null && weak !== null && weak > strong, `${weak} v ${strong}`);
  assert.ok(RK.aimSpeed(from, to, weak, g, air) <= FC.armSpeed(40) + 1e-6);
  // a ball let go on its own (a fumble, a tip) flies the same law down to the grass
  const b = RK.ball(0, 1, 0, 'held');
  RK.toss(b, [6, 3, 1], 0.1, 0, g, 'loose', air);
  const land = RK.arcAt(b, b.flight.arrive);
  assert.ok(Math.abs(land[1] - 0.1) < 0.1 && Math.abs(land[0] - b.landX) < 1e-9);
  // a throw's range is the law's: farther with a bigger arm and with the wind behind it
  const r = (arm, along) => FC.throwRange(FC.armSpeed(arm), 1, along);
  assert.ok(r(40, 0) < r(70, 0) && r(70, 0) < r(99, 0));
  assert.ok(r(70, -4) < r(70, 0) && r(70, 0) < r(70, 4), 'the wind carries it');
  // and every read of a throw and a kick is on it: no still-air arc, no averaged drag
  const src = engineSource();
  for (const gone of ['armFlight', 'kickDragAlong', 'carryTable', 'CARRIES', 'magnus'])
    assert.ok(!src.includes(gone), gone);
  // a throw drags up and down as a kick does: one law, no ball on another
  const run = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/run.ts'),
    'utf8',
  );
  assert.ok(!/whole\??:|airFar/.test(run), 'one law for every ball');
  const fall = RK.airAt([0, 0, 0], [20, 10, 0], { drag: FC.SPIRAL, wind: [0, 0] }, g, 1)[1];
  assert.ok(fall < 10 - g / 2 - 1e-6, 'the drag takes height off it on the way up');
});

test('a kick drags through its whole flight: a starter punts about 57 with a 4.5 s hang, kicks over the bar from about 55, and its read is its flight', () => {
  // (the maintainer: "a punt going 70 yards is unrealistic, no?"; "fix the kicks")
  const g = FC.GRAVITY,
    leg = FC.legSpeed(70),
    punt = (share) =>
      FC.kickFlight(leg * share, FC.PUNT_ANGLE, FC.PUNT_SPIRAL, FC.PUNT_HEIGHT, FC.BALL_DOWN, 1),
    full = punt(1),
    groove = punt(FC.GROOVE);
  assert.ok(full.carry > 53 && full.carry < 60, `full punt ${full.carry}`);
  assert.ok(full.T > 4.2 && full.T < 4.8, `full punt hang ${full.T}`);
  assert.ok(groove.carry > 41 && groove.carry < 49, `grooved punt ${groove.carry}`);
  assert.ok(groove.T > 3.6 && groove.T < 4.2, `grooved punt hang ${groove.T}`);
  const bar = FC.kickCarry(leg, FC.PLACE_ANGLE, FC.TUMBLE, FC.PLACE_HEIGHT, FC.CROSSBAR, 1);
  assert.ok(bar > 52 && bar < 58, `over the bar ${bar}`);
  const ko = FC.kickoffReach(70, 1);
  assert.ok(ko > 62 && ko < 72, `kickoff ${ko}`);
  // the wind behind it carries it, in its face holds it up
  const windy = (w) =>
    FC.kickCarry(leg, FC.PUNT_ANGLE, FC.PUNT_SPIRAL, FC.PUNT_HEIGHT, FC.BALL_DOWN, 1, w);
  assert.ok(windy(-4) < windy(0) && windy(0) < windy(4));
  // the flight flown is the read's, and its aim exact
  const air = { drag: FC.PUNT_SPIRAL, wind: [1.5, -1] },
    v = [leg * Math.cos(FC.PUNT_ANGLE), leg * Math.sin(FC.PUNT_ANGLE), 0],
    from = [0, FC.PUNT_HEIGHT, 0],
    path = RK.simulate(from, v, g, air, 900, (q, w) => w[1] < 0 && q[1] <= FC.BALL_DOWN),
    n = path.length / 3 - 1,
    T = RK.airDown(v, FC.PUNT_HEIGHT - FC.BALL_DOWN, air, g);
  assert.ok(Math.abs(n * TICK - T) <= TICK + 1e-9, `${n * TICK} v ${T}`);
  const at = RK.airAt(from, v, air, g, T);
  assert.ok(Math.abs(at[1] - FC.BALL_DOWN) < 0.01);
  const back = RK.aim(from, at, T, g, air);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(back[i] - v[i]) < 1e-6, `${back} v ${v}`);
  // every kick flies it, and every read of one
  const src = engineSource();
  for (const use of ['this.kickAir(),', 'this.kickAir(FC.TUMBLE)', 'FC.kickFlight('])
    assert.ok(src.includes(use), use);
  assert.ok(!src.includes('this.air(this.kickDrag())'), 'a kick on the throw air');
});

test("a passer's throw and his read of it are one law, through the snap's wind, and a stronger arm gets it there sooner", () => {
  const e = reach(seeds('lawthrow'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    qb = e.qb();
  s.wind = [3, 1];
  const T = 1.2,
    to = [qb.x + s.attack * 25, 1.4, qb.z + 4],
    [hx, hz, hy] = e.releaseSpot(qb, { x: to[0], z: to[2] }, 0),
    path = e.throwPath(qb, [hx, hy, hz], to[0], to[1], to[2], T),
    [x, y, z] = RK.pathAt(path, Math.round(T / TICK));
  assert.ok(Math.hypot(x - to[0], y - to[1], z - to[2]) < 0.05, 'lands on the spot in its time');
  // the bullet's time by his arm (THP): the same throw, a stronger arm, sooner
  const d = 45,
    drop = 0.3,
    keep = qb.skill.armStrength;
  try {
    qb.skill.armStrength = 50;
    const slow = e.lofted(qb, d, drop, 'bullet').T;
    qb.skill.armStrength = 95;
    const quick = e.lofted(qb, d, drop, 'bullet').T;
    assert.ok(quick < slow, `${quick} v ${slow}`);
  } finally {
    qb.skill.armStrength = keep;
  }
  // with the wind and against it the same throw is up a different time
  const up = e.lofted(qb, d, drop, 'bullet', 0, e.upWay()).T;
  s.wind = [-3 * s.attack, 0];
  const into = e.lofted(qb, d, drop, 'bullet', 0, e.upWay()).T;
  s.wind = [3 * s.attack, 0];
  const behind = e.lofted(qb, d, drop, 'bullet', 0, e.upWay()).T;
  assert.ok(into > behind, `${into} v ${behind} (${up})`);
});

test('every snap is clean: right to the hands, whatever the snapper, the weather or his legs', () => {
  // (the maintainer: "every snapper is more than capable of doing it right and messing up a snap is a bad ux")
  for (const seed of seeds('cleansnap', 6)) {
    const e = snap(seed, 'gun-doubles--four-verts');
    let checked = false;
    until(e, (s) => {
      if (s.ball.state === 'snap' && s.ball.flight && !checked) {
        const qb = e.qb(),
          at = RK.anchorPoint(qb, F.ANCHORS['two-hands-chest'].at, 2);
        const land = RK.arcAt(s.ball, s.ball.flight.arrive);
        assert.ok(Math.hypot(land[0] - s.ball.landX, land[2] - s.ball.landZ) < 1e-9);
        assert.ok(Math.hypot(land[0] - at[0], land[2] - at[2]) < 0.6, `${seed}: off the hands`);
        checked = true;
      }
      return checked;
    });
    assert.ok(checked, seed);
  }
  assert.ok(!engineSource().includes('SNAP_SPREAD'));
});

test("a pitch and a hand's swing go by the man's arm (THP), and a kick unit's timing is this snap's and this kicker's", () => {
  const e = snap('armpitch', 'gun-doubles--four-verts'),
    s = e.s,
    qb = e.qb(),
    keep = qb.skill.armStrength;
  try {
    qb.skill.armStrength = 40;
    const weak = [e.pitchSpeed(qb), e.handSwing(qb)];
    qb.skill.armStrength = 95;
    const strong = [e.pitchSpeed(qb), e.handSwing(qb)];
    assert.ok(strong[0] > weak[0] && strong[1] > weak[1]);
    qb.skill.armStrength = FC.SEEN_SKILL;
    assert.ok(Math.abs(e.pitchSpeed(qb) - 9) < 1e-9, 'an ordinary arm pitches at 9 yards a second');
  } finally {
    qb.skill.armStrength = keep;
  }
  assert.ok(s);
  // no fixed unit time, no punter's pace for all, no usual man's speed for the official
  const src = engineSource();
  for (const gone of ['OPERATION', 'PUNT_PACE', 'SEEN_TOP', 'DRIVE_SECONDS'])
    assert.ok(!src.includes(gone), gone);
  // a punt's time to the foot is this snap's: the snap still to come and the punter's own legs
  const k = new FE.FootballLive();
  k.start(S.sampleKick('punt', 'op', { offensePlay: 'punt', defensePlay: 'punt-safe' }, [78, 78]));
  const P = k.s.players[k.s.kick.by],
    before = k.kickIn();
  assert.ok(Number.isFinite(before) && before > 0.5, `${before}`);
  const top = P.top;
  P.top = top * 1.3;
  P.accel *= 1.3;
  assert.ok(k.kickIn() < before, 'a quicker punter gets it off sooner');
});

test('no decision value is an average of the game so far: down odds, drive length and kick stakes are the general answer', () => {
  // (the maintainer: "why the fcuk are we using an averahe of todays snaps to influence anything... down
  // and distnace value is so fucking easy to just give the fucking answer")
  const fb = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/football.ts'),
      'utf8',
    ),
    pace = fb.slice(
      fb.indexOf('function drivePace('),
      fb.indexOf('\n}\n', fb.indexOf('function drivePace(')),
    );
  assert.ok(!/possessions|events|gone \//.test(pace), pace);
  assert.ok(pace.includes('usualDriveSeconds'));
  // the usual drive: a handful of snaps, the same all game
  const n = FV.usualDriveSnaps();
  assert.ok(n > 3 && n < 12, `${n}`);
  assert.equal(FV.usualDriveSnaps(), n);
  // a kick that would win it rides on the drives the staffs reckon are left
  const src = engineSource(),
    ks = src.slice(
      src.indexOf('function kickStakes('),
      src.indexOf('\n}\n', src.indexOf('function kickStakes(')),
    );
  assert.ok(ks.includes('setup.drivesLeft') && !ks.includes('900'), ks);
});

// ---- end of the game (the maintainer, Nov 27 1:59 AM ET)

test('behind late, a staff plays every snap to score however far behind it is', () => {
  // the 1:40 AM game: down 28 with 3:08 left, Florida ran a QB power and a zone, huddled, never
  // stopped the clock and punted on fourth and six at 2:00
  const at = (o) => {
    const m = match('chase');
    Object.assign(m, { quarter: 4, clockRunning: true, down: 1, distance: 10, spot: 25 }, o.m);
    const s = m.possession,
      d = s === m.home ? m.away : m.home;
    m[s === m.home ? 'homeScore' : 'awayScore'] = 13;
    m[s === m.home ? 'awayScore' : 'homeScore'] = 13 + o.down;
    m.timeouts[s] = m.timeouts[d] = 3;
    return { m, s, d };
  };
  for (const down of [3, 10, 28]) {
    const { m, s } = at({ down, m: { clock: 150 } });
    assert.equal(FB.staffClockWant(m, s), 1, `${down} down: no hurry`);
    for (let i = 0; i < 12; i++) {
      const call = FB.liveStaffOffense(m, `c${i}`);
      assert.equal(PB.playOf(call)?.kind, 'pass', `${down} down: called ${call}`);
    }
  }
  // fourth down: never a punt, however far behind
  for (const down of [7, 14, 28]) {
    const { m } = at({ down, m: { clock: 120, down: 4, distance: 6, spot: 29 } });
    const call = FB.liveStaffOffense(m, 'a');
    assert.ok(!FB.PUNTS.includes(call) && call !== 'field-goal', `${down} down: ${call}`);
  }
  // in range: the field goal only when it is one of the scores it needs
  const fg = (down) =>
    FB.liveStaffOffense(at({ down, m: { clock: 60, down: 4, distance: 5, spot: 78 } }).m, 'a');
  assert.equal(fg(10), 'field-goal', 'ten down: the kick, then the touchdown');
  assert.equal(fg(3), 'field-goal', 'three down: the kick ties it');
  assert.notEqual(fg(5), 'field-goal', 'five down: a kick still leaves a touchdown to get');
  // on defense it stops the clock the side ahead would run out
  const def = at({ down: 28, m: { clock: 110 } }),
    dm = def.m;
  dm.possession = def.d;
  FB.liveStaffTimeouts(dm, []);
  assert.equal(dm.timeouts[def.s], 2, 'down 28 on defense with 1:50 left kept its timeouts');
  // after a score down three scores with three minutes left: onside
  const k = match('chase-kick');
  Object.assign(k, { phase: 'kickoff', kickTeam: k.away, possession: k.away });
  Object.assign(k, { quarter: 4, clock: 180, homeScore: 41, awayScore: 20 });
  assert.ok(FB.liveStaffOffense(k, 'a').startsWith('onside'), 'kicked deep');
});

test('a side ahead late kneels only on the last drive, when the kneels run the clock out', () => {
  const at = (lead, clock, down, tos) => {
    const m = match('kneelout');
    Object.assign(m, { quarter: 4, clockRunning: true, down, distance: 10, clock, spot: 54 });
    const s = m.possession,
      o = s === m.home ? m.away : m.home;
    m[s === m.home ? 'homeScore' : 'awayScore'] = 13 + lead;
    m[s === m.home ? 'awayScore' : 'homeScore'] = 13;
    m.timeouts[s] = 3;
    m.timeouts[o] = tos;
    return FB.liveStaffOffense(m, 'a');
  };
  // the kneels run it out: the other side has no timeout to stop them
  assert.equal(at(28, 110, 1, 0), 'kneel', 'up 28 at 1:50, no timeouts across');
  assert.equal(at(3, 100, 1, 0), 'kneel', 'up 3 at 1:40, no timeouts across');
  assert.equal(at(3, 40, 3, 0), 'kneel', 'up 3 at 0:40 on third down');
  // time for another drive after the kneels, however big the lead: no knee (the maintainer, 2:19 AM:
  // nobody kneels on the second-last drive); with the game won it runs the ball
  for (const [lead, clock, tos] of [
    [28, 110, 3],
    [28, 300, 0],
  ]) {
    const call = at(lead, clock, 1, tos);
    assert.equal(
      PB.playOf(call)?.kind,
      'run',
      `up ${lead} at ${clock}s (${tos} timeouts): ${call}`,
    );
  }
  assert.notEqual(at(3, 100, 1, 3), 'kneel', 'up 3 at 1:40 against three timeouts');
  // kneels that leave the other side the ball with seconds on the clock: it runs the ball, never
  // a knee, however big the lead (the maintainer, 2:31 AM)
  for (const [lead, clock, down] of [
    [24, 5, 3],
    [9, 9, 3],
  ])
    assert.notEqual(
      at(lead, clock, down, 1),
      'kneel',
      `up ${lead} at 0:0${clock}, a timeout across`,
    );
});

test('punt coverage closes on the catch with both gunners and protectors in the lanes', () => {
  for (const [offensePlay, spot] of [
    ['punt', 31],
    ['punt-pooch', 61],
  ]) {
    const e = new FE.FootballLive();
    e.start(
      S.sampleKick('punt', 'punt-cover-check-0', {
        offensePlay,
        defensePlay: 'punt-return',
        spot,
      }),
    );
    assert.ok(
      until(e, (s) => s.kick.gainedAt !== null && s.players[s.ball.holder]?.side === 1),
      `${offensePlay}: the returner fields the kick`,
    );
    const s = e.s;
    const returner = s.players[s.ball.holder];
    const nearest = Math.min(
      ...s.players
        .filter((p) => p.side === 0 && !p.down && p.does?.do !== 'snap' && p.slot !== s.kick.by)
        .map((p) => Math.hypot(p.x - returner.x, p.z - returner.z)),
    );
    assert.ok(
      nearest < 6,
      `${offensePlay}: the nearest coverage is ${nearest.toFixed(1)} yards off`,
    );
  }
});

test('a kicker and a punt snapper trail the coverage at a jog: a kick costs them next to nothing', () => {
  // the 1:40 AM game: the long snapper spent 7% on nearly every punt and the kicker 5% on a
  // kickoff, sprinting all out down the field behind the coverage. From the kick on they jog:
  // what is left of a punt's toll on the snapper is his block before it
  const spent = [];
  for (const kind of ['punt', 'kickoff'])
    for (const seed of seeds(`trail-${kind}`, 4)) {
      const e = new FE.FootballLive();
      e.start(
        S.sampleKick(
          kind,
          seed,
          kind === 'punt' ? { offensePlay: 'punt', defensePlay: 'punt-return' } : {},
        ),
      );
      const s = e.s,
        men = [s.players[s.kick.by]];
      if (kind === 'punt') men.push(s.players.find((p) => p.side === 0 && p.does?.do === 'snap'));
      const hits = new Map();
      const hit = e.hit;
      e.hit = function (a, b, impact) {
        hits.set(a.slot, s.tick);
        hits.set(b.slot, s.tick);
        return hit.call(this, a, b, impact);
      };
      let had = null,
        fastest = 0;
      for (let k = 0; k < 3000 && !e.result; k++) {
        e.step([]);
        if (s.kick.at >= 0 && !had) had = men.map((p) => p.energy);
        // (his speed once his legs have come down to the jog from his approach or his block)
        // (a man bumped or knocked is moved by it, not his legs; nor is one in a tackle, the
        // last man between the returner and the goal)
        if (had && s.tick > s.kick.at + 60)
          for (const p of men)
            if (
              !p.down &&
              !p.contact &&
              p.balance >= 1 &&
              !p.move.startsWith('tackle') &&
              p.move !== 'missed-tackle' &&
              s.tick - (hits.get(p.slot) ?? -Infinity) > 12
            )
              fastest = Math.max(fastest, Math.hypot(p.vx, p.vz) / (p.top * FE_TRAIL));
      }
      assert.ok(e.result && had, `${kind} ${seed}: never ended`);
      assert.ok(fastest <= 1.01, `${kind} ${seed}: past a jog by ${fastest}`);
      const seconds = (s.whistle - s.kick.at) * TICK;
      men.forEach((p, i) => spent.push([kind, p.position, had[i] - p.energy, seconds]));
    }
  for (const [kind, pos, x, seconds] of spent)
    assert.ok(
      x < Math.max(0.025, seconds * 0.004),
      `${kind} ${pos} spent ${x} over ${seconds}s: ${JSON.stringify(spent)}`,
    );
});
const FE_TRAIL = 0.4; // the engine's TRAIL_SHARE

test("the passer's shared reads give the answers fresh ones would: a zone man's threat, a man's way till he reacts", () => {
  // the maintainer, Nov 27: anything the passer's look works out again and again is worked out once and
  // shared. Every shared answer is checked here against the same ask worked out fresh
  const P = FE.FootballLive.prototype,
    zone = P.zoneThreat,
    way = P.reactWay;
  let asked = 0,
    shared = 0,
    ways = 0;
  P.zoneThreat = function (p, z, side, eyes, passed, also) {
    const got = zone.call(this, p, z, side, eyes, passed, also),
      fresh = this.zoneThreatNow(p, z, side, eyes, passed, also ?? []);
    asked++;
    if (this.threatRows[p.slot]?.some((r) => r.has)) shared++;
    assert.equal(
      got?.slot ?? -1,
      fresh?.slot ?? -1,
      `zone threat for ${p.slot} at tick ${this.s.tick}`,
    );
    return got;
  };
  P.reactWay = function (d, go) {
    const row = way.call(this, d, go);
    for (let k = 1; k <= go; k++) {
      const [x, z] = this.onWay(d, d.x, d.z, d.vx, d.vz, k * TICK);
      assert.equal(row[k * 2], x);
      assert.equal(row[k * 2 + 1], z);
    }
    const v = [0],
      [gx, gz] = this.onWay(d, d.x, d.z, d.vx, d.vz, go * TICK, Infinity, v);
    assert.deepEqual([row[go * 2 + 2], row[go * 2 + 3], row[1]], [gx, gz, v[0]]);
    ways++;
    return row;
  };
  try {
    for (const seed of seeds('shared-reads', 3))
      for (const [o, d] of [
        ['gun-doubles--four-verts', 'over--cover-3-match'],
        ['gun-doubles--four-verts', 'over--cover-2'],
      ]) {
        const e = snap(seed, o, d);
        until(e, (s) => s.thrown >= 0 || s.tick - Math.max(0, s.snap) > 240);
      }
  } finally {
    P.zoneThreat = zone;
    P.reactWay = way;
  }
  assert.ok(
    asked > 100 && shared > 0 && ways > 0,
    `asked ${asked}, shared ${shared}, ways ${ways}`,
  );
  // the ball's flight written into kept rows: the same as the lists made fresh
  const air = { drag: 0.004, wind: [1.5, -0.8] },
    v = RN.aim([0, 0, 0], [30, -0.4, 6], 1.4, 9.8, air);
  assert.deepEqual(RN.aimInto([0, 0, 0], [0, 0, 0], [30, -0.4, 6], 1.4, 9.8, air), v);
  assert.equal(
    RN.aimSpeed([0, 0, 0], [30, -0.4, 6], 1.4, 9.8, air),
    Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]),
  );
  for (const t of [0.2, 0.9, 1.4]) {
    assert.deepEqual(
      RN.airAtInto([0, 0, 0], [0, 0, 0], v, air, 9.8, t),
      RN.airAt([0, 0, 0], v, air, 9.8, t),
    );
    assert.deepEqual(RN.airVelocityInto([0, 0, 0], v, air, 9.8, t), RN.airVelocity(v, air, 9.8, t));
  }
});

test("the staff's passer puts one throw on a man: a dart, lofted only over a man under its line", () => {
  // the maintainer, Nov 27 3:34 AM: "just one throw per receiver, and then like we just give the answer on
  // if it should be ... a loft or a dart" (`kindOn`)
  const e = snap('one-throw', 'gun-doubles--four-verts', 'over--cover-3-match');
  until(e, (s) => s.snap >= 0 && s.tick > s.snap + 30);
  const s = e.s,
    qb = e.qb(),
    them = s.players.filter((o) => o.side !== qb.side),
    fx = qb.x,
    fz = qb.z,
    up = s.attack,
    cx = fx + up * 20,
    cz = fz,
    // every defender far off the field but one, put where asked
    put =
      (along, off = 0) =>
      (d) =>
        d === them[0] ? { x: fx + up * along, z: fz + off } : { x: fx - up * 60, z: fz + 30 };
  assert.equal(e.kindOn(qb, fx, fz, cx, cz, put(-60, 30)), 'bullet', 'nobody near it: a dart');
  assert.equal(
    e.kindOn(qb, fx, fz, cx, cz, put(14)),
    'touch',
    'a man under it past halfway: lofted',
  );
  assert.equal(e.kindOn(qb, fx, fz, cx, cz, put(6)), 'bullet', 'a man short of halfway: a dart');
  assert.equal(
    e.kindOn(qb, fx, fz, cx, cz, put(20)),
    'bullet',
    'a man at the catch plays the catch',
  );
  assert.equal(e.kindOn(qb, fx, fz, cx, cz, put(14, 5)), 'bullet', 'a man off its line: a dart');
  // every read of a throw to a man weighs that one throw, and it is the throw his picture gives
  const eyes = e.eyesFor(qb);
  for (const r of s.players.filter((o) => o.side === qb.side && o !== qb && o.legs.length)) {
    e.oddsMemo.clear();
    const one = e.throwOdds(qb, r, eyes),
      w = e.windowFor(qb, r, eyes, null, 0, 0);
    assert.equal(one.kind, w.kind, `${r.position}: the throw weighed is the one given`);
    e.s.pictures.length = 0;
    e.seenWorth(qb, r);
    assert.equal(e.seenKind(qb, r), one.kind, `${r.position}: his picture keeps the one given`);
  }
});

test('the quickest throw found from the last one found, and the defense pictured once a moment, give the answers worked out fresh', () => {
  // the maintainer, Nov 27: the quickest ball to a spot starts from the step the last ask found it in
  // (`soonest`), and receivers coming open at the same moment share one picture of the defense
  // (`menFor`). Both must give exactly what a fresh search and a fresh picture give
  const fresh = (to, top, air) => {
    // the stepping out as it was, from a tick
    const g = 9.8,
      O = [0, 0, 0];
    let lo = TICK,
      need = RN.aimSpeed(O, to, lo, g, air);
    if (need <= top) return lo;
    let hi = -1;
    for (let t = lo + 0.05; t <= 8; t += 0.05) {
      const n = RN.aimSpeed(O, to, t, g, air);
      if (n <= top) {
        hi = t;
        break;
      }
      if (n >= need) return null;
      [lo, need] = [t, n];
    }
    if (hi < 0) return null;
    while (hi - lo > TICK / 100) {
      const mid = (lo + hi) / 2;
      if (RN.aimSpeed(O, to, mid, g, air) <= top) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  let n = 0;
  for (const air of [
    { drag: 0, wind: [0, 0] },
    { drag: 0.004, wind: [2, -1] },
  ])
    for (const top of [18, 24, 30])
      for (let d = 2; d < 60; d += 0.7)
        for (const z of [0, 4.5, -9]) {
          const to = [d, -0.3, z];
          assert.equal(RN.soonest([0, 0, 0], to, TICK, 9.8, air, top), fresh(to, top, air));
          n++;
        }
  assert.ok(n > 1000);
  // every throw to every man, with the pictures of the defense kept for the tick and drawn fresh
  const e = snap('men-sets', 'gun-doubles--four-verts', 'over--cover-3-match');
  until(e, (s) => s.snap >= 0 && s.tick > s.snap + 50);
  const qb = e.qb(),
    eyes = e.eyesFor(qb),
    men = e.s.players.filter((o) => o.side === qb.side && o !== qb && o.legs.length);
  for (const later of [0, 0.25, 0.5, 0.25, 0]) {
    for (const r of men) {
      e.oddsMemo.clear();
      const kept = e.throwOdds(qb, r, eyes, later).worth;
      e.oddsMemo.clear();
      e.menKept.length = 0;
      const drawn = e.throwOdds(qb, r, eyes, later).worth;
      assert.equal(kept, drawn, `${r.position} at ${later}`);
    }
  }
});

test('a catch is made by the rule the passer reckons it by, and the hands ratings set how often a ball on them drops', () => {
  // the maintainer, Nov 27: the receiver's catch met every ball set and square in his hands (nothing of
  // how far he reached or how late he picked it up), while the passer's read of it counted both;
  // and a 75 kept 98 in 100 at the chest, an 85 all but every one, so balls on the hands never
  // dropped. Now the catch and the read are one rule, and across the ratings a ball on the hands
  // drops about as often as college catchable balls do (one in twenty)
  const at = (hands, move = 'catch-chest', off = 0.15, speed = 18) =>
    FC.catchShare({ hands, move, off, wet: false, speed });
  for (let h = 40; h < 95; h += 5) assert.ok(at(h + 5) > at(h), `${h + 5} over ${h}`);
  assert.ok(at(75) > 0.93 && at(75) < 0.985, `a 75 at the chest: ${at(75)}`);
  assert.ok(at(95) > 0.99, `the surest hands: ${at(95)}`);
  assert.ok(at(50) < 0.92, `a 50: ${at(50)}`);
  assert.ok(at(75, 'catch-sideline') < at(75), 'the sideline catch is harder');
  // the man it is thrown to: as far out across as the throw's miss put it of all he can get to,
  // and as long as he has had it in his eyes, from his hands up if they were up first
  const e = inAir('onerule'),
    s = e.s,
    r = s.players[s.target],
    eyes = (s.tick - r.ballAt) * TICK,
    [off, seen] = e.catchHands(r);
  assert.ok(Math.abs(off - Math.abs(s.thrownAcross) / e.receiverReach(r, s.ball.y, eyes)) < 1e-12);
  assert.equal(
    seen,
    r.setAt >= 0 && eyes > 0 ? Math.max(eyes, (s.tick - r.setAt) * TICK) : Math.max(0, eyes),
  );
  // a ball off its line (touched on its way) his hands go and meet where it is
  s.touched = true;
  assert.equal(e.catchHands(r)[0], 0);
  s.touched = false;
  // the read's own: the seen it reckons is the one the catch will have when it gets there
  const qb = e.qb(),
    fly = 0.6;
  assert.equal(
    e.seenFor(r, qb, fly),
    (() => {
      const ey = fly - e.throwSeenIn(r, qb) * TICK,
        up = e.handsUpAt(r, qb);
      return ey > 0 && up >= 0 ? Math.max(ey, (s.tick - up) * TICK + fly) : ey;
    })(),
  );
});

test('a cover man turned and running deep with his man keeps only what his run loses, not his backpedal cushion', () => {
  // the maintainer, Nov 27: off and bail corners and deep zone men kept, every tick, all the ground a man
  // would gain on their backpedal while they flipped their hips and got up to speed, so they ran
  // that whole cushion ahead of him all the way and anything that stopped was open by it
  const e = reach(seeds('cushion'), 'gun-doubles--four-verts', 'over--cover-1', live),
    s = e.s,
    p = s.players.find((d) => d.side !== s.poss && d.cover?.kind === 'man'),
    r = s.players[p.cover.on],
    flip = 0.4,
    v = 8;
  // backpedalling: the whole cushion
  p.facing = Math.atan2(0, -s.attack);
  p.vx = s.attack * -p.backpedal * 0.5;
  p.vz = 0;
  assert.ok(!e.runningDeep(p));
  assert.equal(e.coverGain(p, r, v, flip), e.gains(p, r, v, flip));
  // turned and running deep at nearly his pace: only what that run loses
  p.facing = Math.atan2(0, s.attack);
  p.vx = s.attack * (v - 0.5);
  assert.ok(e.runningDeep(p));
  const run = e.coverGain(p, r, v, flip);
  assert.equal(run, e.gains(p, r, v, 0, v - 0.5));
  assert.ok(
    run < e.gains(p, r, v, flip) - 0.5,
    `running ${run} vs pedal ${e.gains(p, r, v, flip)}`,
  );
  // and he stays turned while the man comes on: not squared up to backpedal again
  const seen = { x: r.x, z: r.z, vx: s.attack * v, vz: 0 };
  p.x = r.x + s.attack * 3;
  assert.equal(e.shadowSpot(p, r, 'off', null, 7, seen, e.downOf(p))[3], false);
  // a deep zone man over his man the same: his depth from the gain his run has (`deepOver`)
  const [tx, gain] = e.deepOver(p, r, v, flip, -99, 10);
  assert.equal(gain, run);
  assert.equal(tx, 10 + run + FC.STRIDE_BASE);
});

test("a screen's line lets its men go so the rush gets there after the throw is out clean, never early for its own way out", () => {
  // the maintainer, Nov 27: the line let go at the sooner of the rush getting there as the ball could be
  // out and getting out in front in time, so when its men needed longer the rush beat the throw:
  // none of six screens in a game was caught. The rush now gets there two of the passer's read
  // spreads after the ball can be out: the man set up for it and every man let go by the
  // lineman who had him (the screen sold, `screenBy`), and the passer's lead. With the route
  // down to the sell, holding on gains nothing: the line lets go then
  let checked = 0;
  for (const seed of seeds('scrrel', 12)) {
    const e = snap(seed, 'gun-doubles--middle-screen', 'over--cover-1'),
      now = e.releaseNow.bind(e);
    let at = null;
    e.releaseNow = () => {
      const w = now(),
        s = e.s,
        r = e.screenMan();
      if (w === 0 && !at && s.screenGo < 0 && s.snap >= 0 && s.thrown < s.snap && r && !r.down) {
        const qb = s.players[s.qbSlot];
        at = {
          rush: e.screenRush(),
          route: e.routeIn(r),
          by: e.screenBy(),
          due: (Math.max(e.routeIn(r), e.screenBy()) + e.lead(qb)) / (1 - 2 * FE.EYE_SPEED),
        };
      }
      return w;
    };
    if (!until(e, (s) => s.screenGo >= 0) || !at || at.rush === Infinity) continue;
    assert.ok(
      at.rush >= at.due - TICK || at.route <= at.by + TICK,
      `${seed}: rush ${at.rush}, due ${at.due}, set in ${at.route}, sold in ${at.by}`,
    );
    checked++;
  }
  assert.ok(checked > 0, 'a screen let go with a rusher to let through');
});

test('a man in a run block gets an arm onto a runner going by on the rated roll, once he has seen him run, however his blocker stands', () => {
  // the maintainer, Nov 27: a lineman in a block got an arm onto a back going through the gap beside him
  // all but every time, because the roll was scaled by how square his blocker's body was on the
  // way to the back (beside him, nothing), and he went for him before he had seen him run
  const e = snapTill(
    'armrun',
    'gun-doubles--inside-zone',
    'over--cover-1',
    (e, s) =>
      e.carrier() >= 0 &&
      s.players[e.carrier()].position === 'RB' &&
      s.players.some(
        (d) => d.side !== s.poss && d.position === 'DL' && !!e.blockOf(d) && e.runnerSeen(d) >= 0,
      ),
  );
  assert.ok(e, 'a back with the ball and a lineman in a block who has seen him');
  const s = e.s,
    c = s.players[e.carrier()],
    d = s.players.find(
      (o) => o.side !== s.poss && o.position === 'DL' && !!e.blockOf(o) && e.runnerSeen(o) >= 0,
    ),
    blk = e.blockOf(d),
    blockers = blk.members.filter((m) => m.side !== d.side).map((m) => s.players[m.slot]),
    b = blockers[0];
  // wherever the runner is round him, the roll is the ratings and the block's time alone
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const tx = d.x + Math.cos(a) * 1.2,
      tz = d.z + Math.sin(a) * 1.2;
    assert.equal(e.armWin(d, 70, b, 70, tx, tz, 0.5, true), FC.rushWin(70, 70, 0.5, 1));
  }
  // onto the passer it is still by how square the man is (the pass rush's rule)
  const side = Math.atan2(d.z - b.z, d.x - b.x) + Math.PI / 2;
  assert.equal(
    e.armWin(d, 70, b, 70, d.x + Math.cos(side) * 1.2, d.z + Math.sin(side) * 1.2, 0.5),
    FC.rushWin(
      70,
      70,
      0.5,
      e.squareAt(d, b, d.x + Math.cos(side) * 1.2, d.z + Math.sin(side) * 1.2),
    ),
  );
  // not yet seen the man run: no arm for him, in the play or in the runner's read of it
  const ux = d.x - b.x,
    uz = d.z - b.z,
    l = Math.hypot(ux, uz) || 1,
    r = d.radius + c.radius + d.arm / 2,
    x = d.x + (ux / l) * r,
    z = d.z + (uz / l) * r,
    runnerSeen = e.runnerSeen;
  e.runnerSeen = () => -1;
  try {
    assert.equal(e.armSees(d), false);
    const read = e.shedOdds(d, c, x, z, true, 1);
    assert.ok(!read || read.need === undefined, 'no arm in the read');
  } finally {
    e.runnerSeen = runnerSeen;
  }
});

test('no read of a screen line, a drop, a huddle jog or the passer to the mesh plays legs forward', () => {
  // the maintainer, Nov 27: the screen line's way out, the passer's drop and his steps to the mesh, and
  // the huddle's jog were each run a tick at a time on a copy of the man: given now
  const src = engineSource(),
    body = (name) => {
      const i = src.indexOf(`  private ${name}(`),
        j = src.indexOf('\n  }\n', i);
      assert.ok(i >= 0, name);
      return src.slice(i, j);
    };
  for (const name of ['screenOut', 'dropTime', 'qbToMesh', 'huddleUp'])
    assert.ok(
      !/goToTime|goneTo\(|B\.stride\(|B\.goTo\(|this\.go\(|dropStep\(|legsOf\(|B\.stepAlong\(/.test(
        body(name),
      ),
      `${name} plays it forward`,
    );
  assert.equal(BD.goToTime, undefined, 'nothing left to step a man to a spot');
});

test('a man in a block is met on a run read as often as he is off it in time: his shares at two spots are one man', () => {
  const e = reach(
      seeds('runshare'),
      'gun-doubles--inside-zone',
      'over--cover-3-sky',
      (s) => s.snap >= 0 && s.ball.holder >= 0 && s.ball.holder !== s.qbSlot,
    ),
    s = e.s,
    c = s.players[s.ball.holder],
    d = s.players.find((o) => o.side !== s.poss && !o.down),
    g = s.attack * e.goal(),
    at = (w, t, p) => ({ d, p, w, x: c.x + g * w, z: c.z, t, hx: g, hz: 0 }),
    h1 = e.heldOdds(c, at(2, 0.4, 1)),
    h2 = e.heldOdds(c, at(4, 0.7, 1));
  e.runOn(c, [at(2, 0.4, 0.5), at(4, 0.7, 0.5)], 10);
  const o = Array.from(e.runOdds.slice(0, e.runEnds));
  // half the times there at the first spot, half at the second: never both
  assert.ok(Math.abs(o[0] - 0.5 * h1) < 1e-9, `${o[0]} v ${0.5 * h1}`);
  assert.ok(Math.abs(o[1] - 0.5 * h2) < 1e-9, `${o[1]} v ${0.5 * h2}`);
  assert.ok(Math.abs(o[o.length - 1] - (1 - 0.5 * h1 - 0.5 * h2)) < 1e-9);
});

test('a run read pictures each defender by his own play on the run: his way to his spot and his reach now take no reaction, any other spot one, and the picture changes nothing', () => {
  let checked = 0;
  for (const seed of seeds('runaim', 24)) {
    if (checked) break;
    const e = snap(seed, 'gun-doubles--inside-zone', 'over--cover-3-sky'),
      s = e.s;
    for (let k = 0; k < 600 && !e.result && !checked; k++) {
      e.step([]);
      const ci = e.carrier();
      if (ci < 0 || ci === s.qbSlot) continue;
      const c = s.players[ci];
      for (const d of s.players) {
        if (d.side === c.side) continue;
        const state = () =>
            JSON.stringify([s.angles, s.edge, s.edgeBy, d.x, d.z, d.vx, d.vz, d.move, d.cursor]),
          before = state(),
          aim = e.runAimOf(d);
        assert.equal(state(), before, 'the picture does nothing');
        assert.equal(e.runAimOf(d), aim, 'worked out once a tick');
        if (!aim || aim.kind !== 'go' || e.blockOf(d)) continue;
        // his spot is on his way: no reaction to get there; a spot behind him off it takes one
        assert.ok(e.onStep(d, aim, aim.x, aim.z));
        const t = BD.timeTo(d, aim.x, aim.z, s.field, false, Infinity, FE.TACKLE_REACH) + TICK;
        assert.equal(e.meetsOn(d, c, aim.x, aim.z, t), e.meetsBy(d, c, aim.x, aim.z, t, 0, false));
        const bx = d.x - (aim.x - d.x) * 3,
          bz = d.z - (aim.z - d.z) * 3;
        // (a spot off his way: he re-aims at the man a reaction late, as his play does)
        if (!e.onStep(d, aim, bx, bz))
          assert.equal(e.meetsOn(d, c, bx, bz, 10), e.meetsBy(d, c, bx, bz, 10, 0, true), 'off it');
        // (a spot in his reach where he is now: he is there)
        assert.ok(e.onStep(d, aim, d.x + FE.TACKLE_REACH / 2, d.z), 'in his reach');
        checked++;
      }
    }
  }
  assert.ok(checked > 0, 'a man going to his spot');
});

test("a run read meets a man where his legs and the runner's cross between two spots, and a man in his reach now is on him now", () => {
  const e = reach(
      seeds('runcross'),
      'gun-doubles--inside-zone',
      'over--cover-3-sky',
      (s) => live(s) && s.ball.state === 'held' && s.ball.holder >= 0,
    ),
    s = e.s,
    c = s.players[s.ball.holder],
    d = s.players.find((o) => o.side !== c.side && !o.down && !e.blockOf(o));
  const g = s.attack * e.goal(),
    // the spot before: his own feet, at 0; the spot met at, 6 yards on at 0.8 s
    m = { d, p: 0, w: 6, x: c.x + g * 6, z: c.z, t: 0.8, hx: g, hz: 0 },
    there = (x, z) => e.thereBy(d, c, x, z, true, 0, 0.8);
  e.metReact = true;
  const g0 = there(c.x, c.z),
    g1 = there(m.x, m.z) - 0.8;
  e.metBetween(c, m, c.x, c.z, 0, 0);
  if (g0 <= 0) assert.equal(m.t, 0, 'on him at the start');
  else if (g1 < 0) {
    // the crossing: his time to the runner's spot equals the runner's own, the step straight
    const a = g0 / (g0 - g1);
    assert.ok(Math.abs(m.t - 0.8 * a) < 1e-9 && Math.abs(m.w - 6 * a) < 1e-9, `${m.t} ${m.w}`);
    assert.ok(Math.abs(m.x - (c.x + g * 6 * a)) < 1e-9);
  } else assert.equal(m.t, 0.8, 'there only at the spot');
  // the soonest he is there: the play's own legs (`timeTo`, within a tackle's reach)
  assert.equal(
    e.thereBy(d, c, m.x, m.z, false, 0.25, 1),
    BD.timeTo(d, m.x, m.z, s.field, false, Infinity, FE.TACKLE_REACH) +
      (e.chaseOf(d, c).turned ? e.lookBack(d) : 0) +
      0.25,
  );
  // a man in his reach now is on him now, with no reaction; one out of it is not met now
  const near = { ...d, x: c.x + FE.TACKLE_REACH / 2, z: c.z, vx: 0, vz: 0 };
  Object.setPrototypeOf(near, Object.getPrototypeOf(d));
  // (a free man only when his play goes into the tackle now, `runAimOf`, as `pursue` has it)
  const aimOf = e.runAimOf;
  e.runAimOf = () => ({ kind: 'tackle', x: c.x, z: c.z, pace: 0, set: true });
  assert.equal(e.metNow(c, near), e.meetsBy(near, c, c.x, c.z, TICK, 0, false));
  e.runAimOf = () => ({ kind: 'go', x: near.x, z: near.z, pace: 0, set: true });
  assert.equal(e.metNow(c, near), 0, 'on his job, not in his tackle');
  e.runAimOf = aimOf;
  const far = { ...near, x: c.x + FE.TACKLE_REACH * 2 };
  Object.setPrototypeOf(far, Object.getPrototypeOf(d));
  assert.equal(e.metNow(c, far), 0);
  // every run read asks it: the men on him where he is now, then spot by spot
  const src = require('fs').readFileSync(
    require('path').join(__dirname, '../lib/dynasty/live/football-engine.ts'),
    'utf8',
  );
  const bodyOf = (fn) =>
    src.slice(src.indexOf(fn), src.indexOf('\n  private ', src.indexOf(fn) + 10));
  for (const fn of ['private laneRun(', 'private wayOn(']) {
    const body = bodyOf(fn);
    assert.ok(body.includes('this.metNow(') && body.includes('this.metBetween('), fn);
  }
  assert.ok(bodyOf('private laneStep(').includes('this.localLane('), 'laneStep');
  assert.ok(bodyOf('private pickStep(').includes('this.localLane('), 'pickStep');
  assert.ok(bodyOf('private openWay(').includes('this.localClearance('), 'openWay');
});

test("a pile's law in closed form goes as far as the play's pile steps it", () => {
  const e = reach(seeds('pilelaw'), 'gun-doubles--inside-zone', 'over--cover-3-sky', live),
    s = e.s,
    f = s.field,
    c = { ...s.players.find((p) => p.side === s.poss && p.position === 'RB') },
    d = { ...s.players.find((p) => p.side !== s.poss && p.position === 'LB') },
    lev = { pad: 0.5, set: false, inside: false },
    L = BD.leverageOf(lev);
  for (const [v0, drive] of [
    [3, 0.5],
    [1, 1],
    [0.5, 0.2],
  ]) {
    Object.assign(c, { x: 0, z: 0, vx: v0, vz: 0, balance: 1 });
    Object.assign(d, { x: 1, z: 0, vx: v0, vz: 0, balance: 1 });
    const bodies = [];
    bodies[c.slot] = c;
    bodies[d.slot] = d;
    const en = BD.engagement(
        [
          { slot: c.slot, side: 0, goal: [100, 0], lev, drive: 1 },
          { slot: d.slot, side: 1, goal: [-100, 0], lev, drive },
        ],
        0,
        bodies,
      ),
      a = (BD.pushOf(c, L, L, 1, f) - BD.pushOf(d, L, L, drive, f)) / (c.kg + d.kg);
    for (let n = 1; n <= 60; n++) {
      BD.engage(en, bodies, f);
      if (n % 15) continue;
      const far = BD.pileFar(v0, a, 0, 0, n * TICK, f);
      assert.ok(Math.abs(far - c.x) < 0.05, `${v0} ${drive} at ${n}: ${far} v ${c.x}`);
    }
  }
});

test('men playing off the end read his own call on the mesh, not his look', () => {
  const e = reach(
      seeds('squeezecall'),
      'gun-doubles--zone-read',
      'over--cover-3-sky',
      (s) => s.read === 'mesh' && s.meshBack >= 0,
    ),
    s = e.s,
    end = s.players.find((p) => p.side !== s.poss && p.position === 'DL');
  s.edgeBy = end.slot;
  end.vz = 8;
  s.edge = 'qb';
  assert.equal(e.squeezes(), false);
  end.vz = 0;
  s.edge = 'dive';
  assert.equal(e.squeezes(), true);
});

test('a defender crossing a runner’s next step closes that lane', () => {
  const { e, p } = carrierAt('local-crossing', 2);
  e.localPlayers[0] = {
    x: p.x + 3,
    z: p.z - 2,
    vx: 0,
    vz: 4,
    radius: 0.4,
    pressure: 0.4,
  };
  e.localCount = 1;
  assert.ok(e.localClearance(p.x, p.z, 6, 0, 1) < 0.5);
  e.localPlayers[0].vz = -4;
  assert.equal(e.localClearance(p.x, p.z, 6, 0, 1), 1);
});

// (a body of the engine's source, from a declaration to the next member)
const memberOf = (fn) => {
  const src = engineSource(),
    i = src.indexOf(fn);
  assert.ok(i >= 0, fn);
  return src.slice(i, src.indexOf('\n  private ', i + 10));
};
// (a punt from the sample to the tick it is in the air, three-quarters of the way down)
const puntFalling = (seed) => {
  const e = new FE.FootballLive();
  e.start(S.sampleKick('punt', seed, {}, [78, 78]));
  const s = e.s;
  for (let n = 0; n < 3000 && !e.result; n++) {
    const f = s.ball.flight;
    if (
      s.kick?.at >= 0 &&
      s.ball.state === 'kick' &&
      f &&
      s.tick >= f.start + (f.arrive - f.start) * 0.75
    )
      break;
    e.step([]);
  }
  assert.equal(e.s.ball.state, 'kick', `${seed}: no punt coming down`);
  return e;
};

test('a kick fielded that a man has not seen fielded yet keeps him on his kick job', () => {
  const src = engineSource();
  assert.ok(
    /s\.kick && !s\.kick\.fake && s\.poss === 1 && s\.kick\.gainedTick === s\.turnedAt\)\s*\n\s*p\.side === 0 \? this\.kickJob\(p, !free\) : this\.returnJob\(p, !free\)/.test(
      src,
    ),
  );
  // and on, the cover goes at the returner: nobody on the kicking side stands still all return
  for (const seed of ['kj1', 'kj2', 'kj3']) {
    const e = new FE.FootballLive();
    e.start(S.sampleKick('punt', seed, {}, [78, 78]));
    const s = e.s,
      still = new Map();
    for (let n = 0; n < 3000 && !e.result; n++) {
      e.step([]);
      if (s.poss !== 1 || s.ball.state !== 'held' || s.tick < s.turnedAt + 30) continue;
      for (const p of s.players)
        if (p.side === 0 && !p.down && e.engaged(p) < 0 && Math.hypot(p.vx, p.vz) < 1)
          still.set(p.slot, (still.get(p.slot) ?? 0) + 1);
        else still.set(p.slot, 0);
      for (const [slot, n2] of still)
        assert.ok(n2 < 60, `${seed}: #${slot} stood a second on the return`);
    }
  }
});

test("a man who hasn't seen who has the ball after a change of hands goes at it; a cover lane stays on the field", () => {
  const body = memberOf('  private turnover(');
  assert.ok(!/if \(seen < 0\) return this\.hold\(p\)/.test(body));
  assert.ok(/this\.go\(p, b\.x, b\.z, p\.top/.test(body));
  assert.ok(
    /K\.clamp\(tz \+ spread, -SIDELINE \+ FOOT_OUT, SIDELINE - FOOT_OUT\)/.test(
      memberOf('  private cover('),
    ),
  );
  // a chaser's step after a change of hands, as a read keeps it, is the chase the play runs
  const aim = memberOf('  private runAimOf(');
  assert.ok(
    /if \(s\.poss === 1\) \{\s*\n\s*if \(this\.sawTurn\(p\)\) \{\s*\n\s*this\.turnover\(p\);/.test(
      aim,
    ),
  );
});

test("a returner's read has the cover on its lanes and the wall going back to its spots till the catch, the play's own steps", () => {
  // (the cover man's step kept from his own kick job, the wall man's spot the play's own)
  assert.ok(memberOf('  private kickCover(').includes('this.kickJob(real, false)'));
  assert.ok(memberOf('  private wallBy(').includes('this.wallSpot(o, lx, lz)'));
  assert.ok(memberOf('  private returnJob(').includes('this.wallSpot(p, lx, lz)'));
  const e = puntFalling('rr1'),
    s = e.s,
    r = s.players[s.kick.returner],
    f = s.ball.flight,
    [cx, , cz] = RN.arcAt(s.ball, f.arrive),
    T = (f.arrive - s.tick) * TICK,
    before = s.players.map((p) => [p.x, p.z, p.vx, p.vz, p.move]);
  e.afterCatch(r, cx, cz, T, -s.attack, undefined, 0);
  // the picture moves nobody
  s.players.forEach((p, i) => assert.deepEqual([p.x, p.z, p.vx, p.vz, p.move], before[i]));
  const F = e.acKept;
  assert.equal(F.T, T);
  let moved = 0;
  for (const d of F.left) {
    const real = s.players[d.slot];
    if (e.engaged(real) >= 0 || real.does?.do !== 'cover') continue;
    // on his way by the catch and his reaction after it
    assert.ok(F.start[d.slot] >= T - 1e-9, `#${d.slot} on his way before the catch`);
    if (Math.hypot(d.x - real.x, d.z - real.z) > 1) moved++;
  }
  assert.ok(moved > 0, 'no cover man pictured on down his lane');
});

test("a block on a returner's read starts where the cover man meets it, and a gunner's hold-up man stays on his gunner", () => {
  const blocks = memberOf('  private acBlocks(');
  // (when he is on the spot the blocker meets him at: `frontWin`'s answer, the blocker from the
  // catch on)
  assert.ok(/b\.first = b\.at = spot\[d\.slot \* 3 \+ 2\]/.test(blocks));
  assert.ok(/o\.does\?\.do === 'hold-up' && o\.on >= 0 && o\.on !== d\.slot/.test(blocks));
  // (run on from that spot once off it, as `gets` runs a man picked up on his way)
  assert.ok(memberOf('  private gets(').includes('return this.offFrom(d, held, x, z, need, look)'));
  const e = puntFalling('rr2'),
    s = e.s,
    r = s.players[s.kick.returner],
    f = s.ball.flight,
    [cx, , cz] = RN.arcAt(s.ball, f.arrive),
    T = (f.arrive - s.tick) * TICK;
  e.afterCatch(r, cx, cz, T, -s.attack, undefined, 0);
  for (const d of e.acKept.left) {
    const b = e.acShed[d.slot];
    if (Number.isNaN(e.acLate[d.slot]) || !b) continue;
    // met at a spot on his way, no sooner than he is on it
    assert.ok(b.at >= e.acLate[d.slot], `#${d.slot}`);
    assert.ok(Number.isFinite(b.ax) && Number.isFinite(b.az), `#${d.slot}`);
  }
});

test("a chaser's angle is where his arms get on the man, a wrap's lineup and his arm off his spot, as the threat reads have it", () => {
  assert.ok(memberOf('  private meetRun(').includes('arms = TACKLE_LINEUP + p.arm'));
  assert.ok(
    /this\.cutOffIn\(p, c, x, z, vx, vz, after, CUT_OFF, TACKLE_LINEUP \+ p\.arm\)/.test(
      memberOf('  private cutOff('),
    ),
  );
});

test('before the snap a standing defender is read for his real call, as well as the passer reads his disguise', () => {
  const e = reach(
      seeds('rushcall'),
      'gun-doubles--inside-zone',
      'over--cover-3-sky',
      (s) => s.snap < 0,
    ),
    s = e.s,
    calls = (d) => (d.does?.do === 'rush' || d.does?.do === 'blitz' ? 1 : 0);
  // a perfect read has every man's call; one with no read at all is a coin flip, either way
  // only ever coming or not
  e.readOn = () => 1;
  e.readDefense();
  for (const d of s.players) {
    if (d.side !== 1) continue;
    const down = e.alignedAs(d) === 'down';
    assert.equal(s.rushCall[d.slot], down ? 1 : calls(d), `#${d.slot}`);
  }
  e.readOn = () => 0;
  let flips = 0,
    n = 0;
  for (let k = 0; k < 40; k++) {
    e.readDefense();
    for (const d of s.players)
      if (d.side === 1 && e.alignedAs(d) !== 'down') {
        assert.ok(s.rushCall[d.slot] === 0 || s.rushCall[d.slot] === 1);
        n++;
        if (s.rushCall[d.slot] !== calls(d)) flips++;
      }
  }
  assert.ok(flips > n * 0.3 && flips < n * 0.7, `${flips} of ${n}`);
});

test("a run read's shed, chase and tackle take the play's own calls: the ball gone by him, his eyes on the runner, a tackle under way, a body between", () => {
  // (the shed: the ball past him or round the far side of his blocker lets him go, `ballGone`;
  // a blocker no longer in his way only once he sees the run, `seesBall`, in the play and its read)
  assert.ok(memberOf('  private shedTry(').includes('this.ballGone(c, c.side, d, blockers)'));
  assert.ok(memberOf('  private shedTry(').includes('this.seesBall(d)'));
  const odds = memberOf('  private shedOdds(');
  assert.ok(odds.includes('this.ballGone(spot, ball.side, d, blockers)'));
  assert.ok(odds.includes('this.seesBall(s.players[d0.slot])'));
  // (turned his back on him only while the runner isn't in his eyes, `runnerSeen`)
  assert.ok(
    /turned =\s*\n?\s*this\.runnerSeen\(d\) !== by\.slot/.test(memberOf('  private chaseOf(')),
  );
  // (a man already in his tackle is on him; one free of blocks only when his play goes into it)
  const now = memberOf('  private metNow(');
  assert.ok(now.includes('this.tackleOn(this.s.players[d.slot], c) >= 0'));
  assert.ok(now.includes("this.runAimOf(real)?.kind !== 'tackle'"));
  // (a body of the carrier's between them is no tackle there, `clearTo`)
  assert.ok(memberOf('  private meetsOn(').includes('this.clearTo(d, this.clearSpot(by, x, z))'));
  // (a hit lands at its contact: a tackle under way at its own, else his lock, sight lag and
  // the tackle's steps)
  const hit = memberOf('  private hitOn(');
  assert.ok(hit.includes('this.tackleOn(real, c)') && hit.includes('this.sightLag(m.d)'));
});

test("a kick's luck is rolled once and its flight is one function for the strike and every read of it", () => {
  const strike = memberOf('  private strike('),
    usual = memberOf('  private usualKick(');
  assert.ok(strike.includes('this.kickFlight(p, m, fx, fz)'));
  assert.ok(usual.includes('this.kickFlight(') && usual.includes('this.strikeSpot()'));
  assert.ok(memberOf('  private aiMeter(').includes('this.kickRolls()'));
  // (a punt is blocked where it is struck, from his steps and his drop, not a set spot)
  assert.ok(memberOf('  private blockKick(').includes('this.strikeSpot()'));
  assert.ok(!engineSource().includes('const BLOCK_POINT'));
  // the same kick read twice in a tick, and again the next, is the same kick
  const e = new FE.FootballLive();
  e.start(S.sampleKick('punt', 'kl1', {}, [78, 78]));
  for (let n = 0; n < 40; n++) e.step([]);
  const a = e.kickRolls(),
    b = e.kickRolls();
  assert.deepEqual(b, a);
});

test("a front man reads the run's side key by key: a pull off any block, then the back's track, then the line's step", () => {
  const e = reach(
      seeds('flowkey'),
      'singleback-trips--inside-zone-weak',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 3 && s.meshBack >= 0,
    ),
    s = e.s,
    p = s.players.find((d) => d.side === 1 && d.position === 'DL'),
    ol = s.players.filter((o) => o.side === 0 && o.position === 'OL'),
    rb = s.players[s.meshBack],
    fight = ol[0];
  // (what he sees, given: each man as he is, the first lineman locked in a block)
  e.see = (_, o) => ({ x: o.x, z: o.z, vx: o.vx, vz: o.vz });
  e.seenEngaged = (_, o) => (o === fight ? 99 : -1);
  const across = (o, v) => {
    o.vx = 0;
    o.vz = v * s.across;
  };
  for (const o of s.players) across(o, 0);
  // a lineman fighting his man across the line, the line with him, the back stepping the other
  // way: the back's track shows it, not the fight
  for (const o of ol) across(o, 1);
  across(fight, 3);
  across(rb, -2);
  p.flow = 0;
  assert.equal(e.flowSeen(p), -1);
  // a lineman off his block pulling shows it plainly, over the back
  across(ol[1], 3);
  assert.equal(e.flowSeen(p), 1);
  // the line's step alone doesn't turn a read he has made, though it gives one he hasn't
  across(ol[1], 0);
  across(fight, 0);
  across(rb, 0);
  for (const o of ol) if (o !== fight) across(o, -1);
  assert.equal(e.flowSeen(p), 1);
  p.flow = 0;
  assert.equal(e.flowSeen(p), -1);
  // a lineman off his block climbing to the next level, going up the field more than across
  // it, or already over the line, is no pull: the back's track shows it
  for (const o of ol) across(o, 0);
  across(rb, -2);
  p.flow = 0;
  across(ol[1], 3);
  ol[1].vx = 4 * s.attack;
  assert.equal(e.flowSeen(p), -1, 'a climb up the field is not a pull');
  ol[1].vx = 0;
  const lx = ol[1].x;
  ol[1].x = s.los + 1.5 * s.attack;
  assert.equal(e.flowSeen(p), -1, 'a man over the line is not pulling');
  ol[1].x = lx;
  across(ol[1], 0);
  // the back's track: where it crosses the line. A back off the ball on one side stepping in
  // toward it, still crossing the line on his own side, shows his own side
  [rb.x, rb.z] = e.field(s, -4, -1.7);
  rb.vx = 4 * s.attack;
  rb.vz = 1 * s.across;
  p.flow = 0;
  assert.equal(e.flowSeen(p), -1, 'his track crosses the line on his side');
  // one crossing it on the ball shows no side yet
  rb.vz = 1.7 * s.across;
  p.flow = 0;
  assert.equal(e.trackSide(rb, rb.radius), 0);
});

test('a receiver reads man or zone off the coverage itself, as well as he reads the man over him, on a draw of his own', () => {
  const e = reach(
      seeds('readcov'),
      'gun-doubles--stick',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 2,
    ),
    s = e.s,
    r = s.players.find((o) => o.side === 0 && o.does?.do === 'route'),
    onHim = s.players.some((d) => d.side === 1 && d.cover?.kind === 'man' && d.cover.on === r.slot),
    legs = r.legs.slice();
  const luck = s.luck.a;
  e.readOn = () => 1;
  assert.equal(e.readCover(r), onHim, 'a perfect read is the coverage');
  assert.equal(s.luck.a, luck, "the snap's own luck is untouched");
  // one who can't read the man over him at all is a coin flip
  e.readOn = () => 0;
  let man = 0;
  for (let k = 0; k < 200; k++) {
    s.luck.a = (luck + k * 7919) >>> 0;
    r.legs = legs.slice();
    if (e.readCover(r)) man++;
  }
  assert.ok(man > 60 && man < 140, `${man} of 200`);
});

test("the passer's picture of each man's job is the job itself once the snap shows it, read right as well as he reads the man's disguise", () => {
  const e = reach(
      seeds('jobread'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 20,
    ),
    s = e.s,
    qb = e.qb(),
    men = s.players.filter((d) => d.side === 1 && !d.down && e.inSight(qb, d));
  assert.ok(men.length > 2);
  // read right: coming, on his man, in his zone, as he is
  s.jobRead = s.players.map(() => 1);
  e.watchCoverage();
  for (const d of men) {
    const c = d.cover;
    assert.equal(e.showsRush(d), e.jobComes(d), `#${d.slot} coming`);
    assert.equal(e.showsOn(d), c?.kind === 'man' ? c.on : -1, `#${d.slot} on`);
    if (c?.kind === 'zone') assert.equal(e.showsZone(d), c.zone, `#${d.slot} zone`);
  }
  // read wrong: nobody coming or on a man, each just a man dropping, for as long as his disguise
  // holds a passer who doesn't read him through (`sawIn`); past that his job is plain
  s.jobRead = s.players.map(() => 0);
  const readOn = e.readOn,
    snapWas = s.snap;
  e.readOn = () => 0;
  for (const d of men) {
    s.snap = s.tick - e.seenReact(qb) - 1;
    assert.ok(s.tick - s.snap <= e.sawIn(qb, d), `#${d.slot} inside the disguise`);
    e.watchCoverage();
    assert.equal(e.showsRush(d), false, `#${d.slot} misread coming`);
    assert.equal(e.showsOn(d), -1, `#${d.slot} misread on`);
    s.snap = s.tick - e.sawIn(qb, d) - 1;
    e.watchCoverage();
    assert.equal(e.showsRush(d), e.jobComes(d), `#${d.slot} plain`);
  }
  e.readOn = readOn;
  s.snap = snapWas;
  // before the snap: right as often as he reads the disguise, a coin flip for none
  const e2 = reach(
      seeds('jobread'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (st) => st.snap < 0,
    ),
    s2 = e2.s;
  e2.readOn = () => 1;
  e2.readDefense();
  for (const d of s2.players) if (d.side === 1) assert.equal(s2.jobRead[d.slot], 1);
  e2.readOn = () => 0;
  let right = 0,
    n = 0;
  for (let k = 0; k < 40; k++) {
    s2.luck.a = (s2.luck.a + 7919) >>> 0;
    e2.readDefense();
    for (const d of s2.players)
      if (d.side === 1) {
        n++;
        right += s2.jobRead[d.slot];
      }
  }
  assert.ok(right > n * 0.3 && right < n * 0.7, `${right} of ${n}`);
});

test("a man protecting the passer reads each defender's job itself once his reaction has shown it, right as well as he reads the man, and off the rush once the man's own play takes him off it", () => {
  const e = reach(
      seeds('rushseen'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 40,
    ),
    s = e.s,
    N = s.players.length,
    by = s.players.find((o) => o.side === 0 && o.position === 'OL'),
    men = s.players.filter((d) => d.side === 1 && !d.down),
    rush = (d) => d.cover?.kind === 'rush';
  assert.ok(men.some(rush) && men.some((d) => !rush(d) && !e.blockOf(d)));
  // read right: coming as his job is, whatever his feet are doing; a man in a block with the
  // line is coming however he is read
  s.rushSeen = s.players.flatMap(() => s.players.map(() => 1));
  for (const d of men) {
    const was = [d.vx, d.vz];
    d.vx = -d.vx;
    d.vz = -d.vz;
    assert.equal(e.rushRead(d, by), rush(d) || e.blockOf(d) ? 1 : 0, `#${d.slot}`);
    [d.vx, d.vz] = was;
  }
  // read wrong: the other way, for as long as his disguise holds a man who doesn't read him
  // through (`sawIn` with the fake's hold); past that his job is plain
  s.rushSeen = s.players.flatMap(() => s.players.map(() => 0));
  const readOn = e.readOn,
    snapWas = s.snap;
  e.readOn = () => 0;
  for (const d of men) {
    s.snap = s.tick - e.sawIn(by, d, false) - 1;
    assert.ok(s.tick - s.snap <= e.sawIn(by, d), `#${d.slot} inside the disguise`);
    assert.equal(e.rushRead(d, by), e.blockOf(d) ? 1 : rush(d) ? 0 : 1, `#${d.slot} misread`);
    s.snap = s.tick - e.sawIn(by, d) - 1;
    assert.equal(e.rushRead(d, by), rush(d) || e.blockOf(d) ? 1 : 0, `#${d.slot} plain`);
  }
  e.readOn = readOn;
  s.snap = snapWas;
  // his job as his own play has it: a rusher who has seen the ball thrown, or who plays the run,
  // is off the rush and comes no more
  // (the rushers free of their blocks: a man in one is coming whatever his play)
  s.rushSeen = s.players.flatMap(() => s.players.map(() => 1));
  const free = men.filter(rush),
    blockOf = e.blockOf,
    ball = { read: s.read, state: s.ball.state, at: free.map((d) => d.ballAt) };
  e.blockOf = function (o) {
    return free.includes(o) ? null : blockOf.call(this, o);
  };
  s.read = 'air';
  s.ball.state = 'pass';
  for (const d of free) {
    d.ballAt = s.tick;
    assert.equal(e.rushRead(d, by), 0, `#${d.slot} off the rush on the throw`);
  }
  s.read = ball.read;
  s.ball.state = ball.state;
  free.forEach((d, i) => (d.ballAt = ball.at[i]));
  for (const d of free) assert.equal(e.rushRead(d, by), 1, `#${d.slot} back on the rush`);
  const aim = e.runAimOf;
  e.runAimOf = () => ({ kind: 'go', x: 0, z: 0, pace: 1, set: true });
  for (const d of free) assert.equal(e.rushRead(d, by), 0, `#${d.slot} playing the run`);
  e.runAimOf = aim;
  e.blockOf = blockOf;
  // before his reaction has gone by, the line's call before the snap is all he has
  const snapAt = s.snap;
  s.snap = s.tick;
  for (const d of men) if (!e.blockOf(d)) assert.equal(e.rushRead(d, by), -1);
  s.snap = snapAt;
  // drawn before the snap, as well as he reads each man: never wrong for a man he reads
  // perfectly, a coin flip for one he can't read at all
  const e2 = reach(
      seeds('rushseen'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (st) => st.snap < 0,
    ),
    s2 = e2.s;
  e2.readOn = () => 1;
  e2.readDefense();
  for (const o of s2.players)
    for (const d of s2.players)
      assert.equal(s2.rushSeen[o.slot * N + d.slot], o.side === 0 && d.side === 1 ? 1 : 0);
  e2.readOn = () => 0;
  let right = 0,
    n = 0;
  for (let k = 0; k < 20; k++) {
    s2.luck.a = (s2.luck.a + 7919) >>> 0;
    e2.readDefense();
    for (const o of s2.players)
      for (const d of s2.players)
        if (o.side === 0 && d.side === 1) {
          n++;
          right += s2.rushSeen[o.slot * N + d.slot];
        }
  }
  assert.ok(right > n * 0.4 && right < n * 0.6, `${right} of ${n}`);
});

test("a read of whether a tackle holds pictures the play's own meeting: the tackle he picks, how hard they meet, the cut he hasn't seen yet, a spin in his arms", () => {
  const { e, s, p, d } = carrierAt('heldmeet', 1.4),
    P = FE.FootballLive.prototype,
    meet = { d, p: 1, w: 0, x: p.x, z: p.z, t: 0, hx: s.attack, hz: 0 },
    calls = [],
    collide = BD.collide;
  // (squared up to the man as he runs at him)
  d.facing = RK.heading(-s.attack, 0);
  for (const k of ['tackleMeet', 'meetHolds', 'tackleKind'])
    e[k] = function (...a) {
      const out = P[k].apply(this, a);
      calls.push([k, k === 'tackleKind' ? out[0] : a[2]]);
      return out;
    };
  // (the arms alone: a collision that leaves both men on their feet; and every man seen where he
  // is, the men having been put where they stand by hand)
  BD.collide = () => ({ speed: 0, b: [0, 0], lossB: 0 });
  e.see = (_, o) => ({ x: o.x, z: o.z, vx: o.vx, vz: o.vz, signal: 0 });
  try {
    const base = e.heldOdds(p, meet),
      kind = calls.find(([k]) => k === 'tackleKind')?.[1];
    // the play's own meeting and hold, on the tackle the play has him pick
    assert.ok(kind, JSON.stringify(calls));
    assert.ok(
      calls.some(([k, a]) => k === 'tackleMeet' && a === kind),
      JSON.stringify(calls),
    );
    assert.ok(
      calls.some(([k, a]) => k === 'meetHolds' && a === kind),
      JSON.stringify(calls),
    );
    assert.ok(base > 0.5, `${base}`);
    // how hard they meet, as the play has it: squaring up in reach he closes on the man no faster
    // than his plant stops him at the tackle's lineup, braked from what he brings; a man coming
    // head on at a carrier running at him can't shed it all and hits him hard, a man running him
    // down from behind closes only by what he has over him
    const closing = () => {
      const a = e.heldD,
        b = e.heldC;
      return Math.hypot(a.vx - b.vx, a.vz - b.vz);
    };
    const curve = Math.sqrt(
      2 * Math.min(d.plant * BD.freshness(d) * BD.steadiness(d), BD.gripOf(s.field)) * d.arm,
    );
    const head = closing();
    const was = [d.x, d.vx];
    d.x = p.x - s.attack * 1.4;
    d.vx = s.attack * 7;
    e.heldTick = -1;
    e.heldOdds(p, meet);
    const behind = closing();
    [d.x, d.vx] = was;
    e.heldTick = -1;
    assert.ok(head > curve + 1, `head on ${head.toFixed(2)} v ${curve.toFixed(2)}`);
    assert.ok(behind < head - 2, `from behind ${behind.toFixed(2)} v head on ${head.toFixed(2)}`);
    // a cut the tackler hasn't seen yet: his eyes have the man two arms off where he is
    const see = e.see;
    e.see = (w, o) => (w === d && o === p ? { ...see(w, o), z: p.z + 2 * d.arm } : see(w, o));
    const cut = e.heldOdds(p, meet);
    e.see = see;
    assert.ok(cut < base - 0.3, `cut ${cut} v ${base}`);
    // a spin turning his body inside the arms as they close: they slide round him
    p.trick = { move: 'spin', tick: s.tick };
    p.move = 'spin';
    e.heldTick = -1; // (his stand-in made again, as on the next tick)
    const spun = e.heldOdds(p, meet);
    assert.ok(spun < base, `spun ${spun} v ${base}`);
  } finally {
    BD.collide = collide;
  }
});

// ---- read-vs-play batch: the tackle, the run after a catch, the edge, the cover read

test('a tackle from behind a man, closing no faster than he runs, can hold: a whiff is the swing, not the angle', () => {
  // the hold once came to nothing whenever the two met without closing (no collision between
  // them): a man run down from behind and wrapped never held.
  let made = 0,
    tried = 0;
  for (let i = 0; i < 6; i++) {
    const { e, s, p, d } = carrierAt(`behind-hold-${i}`, -1.1);
    d.vx = p.vx;
    d.vz = 0;
    d.facing = p.facing;
    e.startTackle(d, p, 'tackle-behind', 0);
    const t = s.tackles.find((x) => x.by === d.slot);
    if (!t) continue;
    tried++;
    e.tackleContact(d, p, t);
    assert.equal(e.met.h, null, 'the arms alone can hold him');
    if (t.made) made++;
  }
  assert.ok(tried >= 4, `${tried} tackles started`);
  assert.ok(made >= 1, `${made} of ${tried} held from behind`);
});

test('a close defender facing away keeps pursuing instead of locking into a tackle', () => {
  const { e, s, p, d } = carrierAt('tackle-facing', 1);
  for (const o of s.players) if (o !== p && o !== d) o.down = true;
  e.eyesOn = (_, target) => target;
  d.cool = 0;
  RN.start(d, F.MOVES, 'idle', s.tick, { force: true });
  d.vx = d.vz = 0;
  d.turn = 1;
  let started = 0;
  const start = e.startTackle.bind(e);
  e.startTackle = (...args) => (started++, start(...args));
  d.facing = RK.heading(s.attack, 0);
  e.tryTackle(d, false, null, p);
  assert.equal(started, 0);
  assert.equal(d.partner, -1);
  d.facing = RK.heading(p.x - d.x, p.z - d.z);
  e.tryTackle(d, false, null, p);
  assert.equal(started, 1);
});

test('an open-field runner reads an available cut near contact and does no whole-run forecast', () => {
  const { e, s, p, d } = carrierAt('local-cut', 2);
  for (const o of s.players) {
    if (o === p || o === d) continue;
    o.x = p.x - s.attack * FIELD.width;
    o.vx = o.vz = 0;
  }
  e.see = (_, target) => target;
  s.way = 0;
  d.z = p.z + s.across * 0.25;
  d.vx = -s.attack;
  e.runOn = () => assert.fail('the play asked for a whole-run forecast');
  const decision = e.openWay(p);
  assert.ok(decision.way < 0);
  assert.ok(decision.score > 0);
});

test('a defender running across the carrier keeps pursuing until his feet can put the wrap in reach', () => {
  const e = snap('tackle-lateral', 'gun-doubles--inside-zone'),
    d = e.s.players.find((p) => p.position === 'CB'),
    c = e.s.players.find((p) => p.position === 'RB');
  Object.assign(d, { x: 0, z: 0, facing: 0, vx: 3 });
  Object.assign(c, { x: 1.65, z: 0, facing: Math.PI, vx: 0, vz: 0 });
  for (const across of [-7, 7]) {
    d.vz = across;
    assert.equal(e.tackleApproach(d, c, 'tackle-wrap', 0), false);
  }
  d.vz = 0;
  assert.equal(e.tackleApproach(d, c, 'tackle-wrap', 0), true);
});

test('a defender who read a runner at his shoulder applies the grab to the live ball carrier', () => {
  const { e, s, p, d } = carrierAt('tackle-live-runner', -1);
  for (const other of s.players) if (other !== d && other !== p) other.down = true;
  d.vx = p.vx;
  d.facing = p.facing;
  d.cool = 0;
  RN.start(d, F.MOVES, 'run', s.tick, { force: true });
  const seen = { ...p };
  e.eyesOn = () => seen;
  const contact = e.tackleContact;
  let receiver;
  e.tackleContact = function (by, on, ...args) {
    receiver = on;
    return contact.call(this, by, on, ...args);
  };
  e.tryTackle(d, false, null, seen);
  assert.equal(receiver === p, true, 'the actual carrier receives the contact');
  assert.equal(seen.hitBy, -1, 'the scouting read is never struck');
});

test('a shoulder tackle closing head-on meets the pads before deciding whether the runner breaks it', () => {
  const { e, s, p, d } = carrierAt('tackle-pads', 1.25);
  d.vx = -s.attack * 7;
  p.vx = s.attack * 7;
  d.facing = RK.heading(-s.attack, 0);
  d.cool = 0;
  RN.start(d, F.MOVES, 'run', s.tick, { force: true });
  const t = e.startTackle(d, p, 'tackle-hit', 0);
  d.cursor = F.MOVES[t.kind].markers.contact;
  s.tick += d.cursor;
  e.contact(d);
  assert.equal(t.made, null, 'the pads are still closing');
  const meet = e.tackleMeet;
  // Another direction considered earlier this tick left its simulated tackler facing away.
  // The current contact must start from the facing of the defender the runner sees.
  e.heldCopy(d, 1, d.x, d.z, d.vx, d.vz).facing = d.facing + Math.PI;
  let forecast;
  e.tackleMeet = function (by, on, ...args) {
    forecast = { dx: by.x, cx: on.x, dv: by.vx, cv: on.vx, facing: by.facing };
    return meet.call(this, by, on, ...args);
  };
  e.heldHere(p, d);
  e.tackleMeet = meet;
  assert.ok(forecast, 'the runner reads the approaching hit');
  assert.deepEqual([forecast.dv, forecast.cv, forecast.facing], [d.vx, p.vx, d.facing]);
  assert.ok(Math.abs(Math.abs(forecast.dx - forecast.cx) - (p.radius + d.radius)) < 1e-8);
  let hits = 0;
  const contact = e.tackleContact;
  e.tackleContact = function (by, on, ...args) {
    hits++;
    assert.ok(Math.abs(by.x - forecast.dx) <= Math.abs(by.vx) * TICK);
    assert.ok(Math.abs(on.x - forecast.cx) <= Math.abs(on.vx) * TICK);
    assert.ok(Math.hypot(by.x - on.x, by.z - on.z) <= by.radius + on.radius);
    return contact.call(this, by, on, ...args);
  };
  for (let i = 0; i < 4 && t.made === null; i++) {
    s.tick++;
    p.x += p.vx * TICK;
    d.x += d.vx * TICK;
    e.collide([p, d]);
  }
  assert.equal(hits, 1);
  assert.equal(t.made, true);
  assert.equal(d.partner, p.slot);
  assert.equal(p.partner, d.slot);
});

test('a tackle at its contact marker still needs a body hit or a reachable grab', () => {
  for (const [kind, downfield, across, balance] of [
    ['tackle-dive', 3, 0, 1],
    ['tackle-wrap', 0, 1, BD.FALL / 2],
  ]) {
    const { e, s, p, d } = carrierAt(`whiff-${kind}`, downfield);
    d.z += across;
    d.vz = -across * 4;
    d.facing = RK.heading(-s.attack, 0);
    p.balance = balance;
    const before = [p.vx, p.vz, p.balance, p.shoved, p.move, p.hitBy];
    RN.start(d, F.MOVES, 'idle', s.tick, { force: true });
    e.startTackle(d, p, kind, 0);
    const attempt = s.tackles.find((t) => t.by === d.slot);
    assert.ok(attempt, kind);
    d.cursor = F.MOVES[kind].markers.contact;
    e.contact(d);
    assert.equal(attempt.made, false, kind);
    assert.equal(d.move, 'missed-tackle', kind);
    assert.deepEqual([p.vx, p.vz, p.balance, p.shoved, p.move, p.hitBy], before, kind);
    assert.equal(s.pile, null, kind);
  }
});

test('a read of a tackle lines the tackler up as the tackle does (head on for a hit), and one on him now goes into it from where he is', () => {
  const { e, s, p, d } = carrierAt('held-lineup', 1.6);
  // (coming in from his side, a hit picked)
  d.x = p.x + s.attack * 0.6;
  d.z = p.z + 1.4;
  d.vx = 0;
  d.vz = -5;
  d.facing = RK.heading(0, -1);
  e.see = (_, o) => ({ x: o.x, z: o.z, vx: o.vx, vz: o.vz, signal: 0 });
  e.tackleKind = () => ['tackle-hit', 0];
  const ahead = () => {
    const a = e.heldD,
      b = e.heldC,
      h = [Math.cos(b.facing), Math.sin(b.facing)];
    return (a.x - b.x) * h[0] + (a.z - b.z) * h[1];
  };
  // met on his way a moment from now: the hit's lineup puts the tackler in front of him
  e.heldOdds(p, { d, p: 1, w: 0, x: p.x, z: p.z, t: 0.3, hx: s.attack, hz: 0 });
  assert.ok(ahead() > 0.3, `in front by ${ahead().toFixed(2)}`);
  // on him now (within the tick) and in the tackle's lock already (a wrap's lineup and his arm
  // of him): from where he is, as he is, his run across still on him
  d.x = p.x + s.attack * 0.5;
  d.z = p.z + 0.7;
  e.heldTick = -1;
  e.heldOdds(p, { d, p: 1, w: 0, x: p.x, z: p.z, t: 0, hx: s.attack, hz: 0 });
  const db = e.heldD;
  assert.ok(db.vz < -1, `still coming across at ${db.vz.toFixed(2)}`);
  assert.ok(Math.hypot(db.x - d.x, db.z - d.z) < 1.5, 'from where he is');
});

test('a read of a tackle has the tackler square up as the play does before he goes into it', () => {
  // (in a tackle's reach, coming at the man's side with a hit picked: the play squares him up to
  // the hit's lineup in front of the man, `tryTackle`'s `goWith`, and starts it once he is within
  // a wrap's lineup and his arm; a read that starts it from his line in has him run round the
  // man inside the tackle's own steps and whiff)
  const { e, s, p, d } = carrierAt('held-square', 1.6);
  d.x = p.x;
  d.z = p.z + 2.4;
  d.vx = p.vx;
  d.vz = -2;
  d.facing = RK.heading(0, -1);
  e.see = (_, o) => ({ x: o.x, z: o.z, vx: o.vx, vz: o.vz, signal: 0 });
  e.tackleKind = () => ['tackle-hit', 0];
  const starts = [],
    run = BD.runToward;
  BD.runToward = function (b, sx, sz, ...rest) {
    starts.push([sx, sz]);
    return run.call(this, b, sx, sz, ...rest);
  };
  try {
    e.heldOdds(p, { d, p: 1, w: 0, x: p.x, z: p.z, t: 0, hx: s.attack, hz: 0 });
  } finally {
    BD.runToward = run;
  }
  assert.ok(starts.length > 0, 'the tackle run');
  const [sx, sz] = starts[starts.length - 1],
    lock = FE.TACKLE_LINEUP + d.arm;
  // (from the edge of that lock, on his way round to the front of the man)
  assert.ok(
    Math.abs(Math.hypot(sx - p.x, sz - p.z) - lock) < 0.05,
    `${Math.hypot(sx - p.x, sz - p.z)}`,
  );
  assert.ok((sx - p.x) * s.attack > 0, 'squared round toward his front');
});

test('a read of a tackle has the carrier going as he is now, turned onto his way only as his legs turn him', () => {
  // (the read once had him already at full speed down the way he weighs, even for a tackle on
  // him now: the play's carrier is still going the way he was, and his plant turns him a tick at
  // a time, `B.stride`)
  const { e, s, p, d } = carrierAt('held-turn', 1.6);
  e.see = (_, o) => ({ x: o.x, z: o.z, vx: o.vx, vz: o.vz, signal: 0 });
  const got = [],
    copy = e.heldCopy.bind(e);
  e.heldCopy = (o, role, x, z, vx, vz) => {
    if (role === 0) got.push([vx, vz]);
    return copy(o, role, x, z, vx, vz);
  };
  // (his way straight across the field, his run straight up it)
  const ask = (t) => {
    got.length = 0;
    e.heldOdds(p, { d, p: 1, w: 0, x: p.x, z: p.z, t, hx: 0, hz: 1 });
    e.hitOn(p, { d, p: 1, w: 0, x: p.x, z: p.z, t, hx: 0, hz: 1 });
    return got.slice();
  };
  for (const [vx, vz] of ask(0)) {
    assert.ok(Math.abs(vx - p.vx) < 1e-9 && Math.abs(vz - p.vz) < 1e-9, `now: ${vx}, ${vz}`);
  }
  // a beat later he has turned as far as his plant takes him: no more change than that
  const t = 0.1,
    plant = BD.plantOf(p, s.field);
  for (const [vx, vz] of ask(t))
    assert.ok(Math.hypot(vx - p.vx, vz - p.vz) <= plant * t + 1e-9, `${vx}, ${vz}`);
  // and well on he is on it, at his legs' speed there
  for (const [vx, vz] of ask(3)) {
    assert.ok(Math.abs(vx) < 1e-9, `${vx}`);
    assert.ok(vz > 0, `${vz}`);
  }
});

test("the passer's picture of the run after a catch has his blockers start at the catch, from where their routes have them, on escort's own walk", () => {
  const e = reach(seeds('ac-block'), 'gun-doubles--four-verts', 'over--cover-1', (s) => {
      const q = s.players[s.qbSlot];
      return s.ball.holder === s.qbSlot && s.tick > s.snap + 40 && q && !q.down;
    }),
    s = e.s,
    qb = s.players[s.qbSlot],
    r = s.players.find((o) => o.side === s.poss && o.legs.length && o.position === 'WR');
  const calls = [],
    fw = e.frontWin.bind(e);
  e.frontWin = (o, d, cx, cz, pOff, dOff, out) => {
    calls.push({ o: o.slot, x: o.x, z: o.z, pOff });
    return fw(o, d, cx, cz, pOff, dOff, out);
  };
  const T = 1.2,
    [x, z] = e.ahead(r, T);
  e.afterCatch(r, x, z, T, s.attack, { qb, view: (d) => e.see(qb, d), windup: 0.2 });
  assert.ok(calls.length > 0, 'the blockers weighed');
  for (const c of calls) {
    assert.equal(c.pOff, T, 'blocking from the catch');
    const o = s.players[c.o];
    if (!o.legs.length) continue;
    const [ax, az] = e.ahead(o, T);
    assert.ok(Math.hypot(c.x - ax, c.z - az) < 1e-9, `#${o.slot} where his route has him then`);
  }
  // and the play's own blocker walk is the same one (`inFrontOf` is `frontWin` from now)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/football-engine.ts'),
    'utf8',
  );
  assert.match(src, /private inFrontOf\([^)]*\) \{\s*return this\.frontWin\(/);
});

test('the run after a catch is pictured from the catch at the speed he carries into it, not from where he is now', () => {
  const e = reach(seeds('ac-speed'), 'gun-doubles--four-verts', 'over--cover-1', (s) => {
      return s.ball.holder === s.qbSlot && s.tick > s.snap + 40;
    }),
    s = e.s,
    qb = s.players[s.qbSlot],
    r = s.players.find((o) => o.side === s.poss && o.legs.length && o.position === 'WR');
  const seen = [],
    sa = e.speedAt.bind(e);
  // (the run from the catch, not the run read on past a broken hit on it, `runHit`)
  e.speedAt = (c, m) => {
    if (!e.runHit) seen.push(e.catchRun && { ...e.catchRun });
    return sa(c, m);
  };
  const T = 1.2,
    [x, z] = e.ahead(r, T);
  e.afterCatch(r, x, z, T, s.attack, { qb, view: (d) => e.see(qb, d), windup: 0.2 });
  assert.ok(seen.length > 0, 'a meeting pictured');
  for (const f of seen) {
    assert.ok(f, 'run from the catch');
    assert.ok(Math.hypot(f.x - x, f.z - z) < 1e-9, 'from the catch spot');
  }
  assert.equal(e.catchRun, null, 'and only for the run after the catch');
});

test('the run after a catch is read from the speed his ball play has him taking it at, his first yard from it as it is, the way field-wise whichever way he goes', () => {
  const e = reach(seeds('ac-pace'), 'gun-doubles--four-verts', 'over--cover-1', (s) => {
      return s.ball.holder === s.qbSlot && s.tick > s.snap + 40;
    }),
    s = e.s,
    qb = s.players[s.qbSlot],
    r = s.players.find((o) => o.side === s.poss && o.legs.length && o.position === 'WR'),
    kept = e.acLateKept,
    pass = { qb, view: (d) => e.see(qb, d), windup: 0.2 },
    T = 1.2,
    [x, z] = e.ahead(r, T);
  // his ball play: from where his route has him as he picks it up, at the pace that gets him
  // through the catch as it gets there (`paceThrough`, the play's own pace), toward it
  const t0 = pass.windup + Math.max(0, e.throwSeenIn(r, qb)) * TICK,
    [rx, rz] = e.ahead(r, t0),
    [px, pz] = e.ahead(r, t0 - TICK),
    me = { ...r, x: rx, z: rz, vx: (rx - px) / TICK, vz: (rz - pz) / TICK },
    d = Math.hypot(x - rx, z - rz),
    pace = e.paceThrough(me, x, z, T - t0);
  kept.field = null;
  e.afterCatch(r, x, z, T, s.attack, pass, 0);
  assert.ok(Math.abs(kept.vx - ((x - rx) / d) * pace) < 1e-9, `${kept.vx}`);
  assert.ok(Math.abs(kept.vz - ((z - rz) / d) * pace) < 1e-9, `${kept.vz}`);
  // his first yard on from the catch from that speed as it is: one coming back to the ball
  // kills it first, so he gets there later than one taking it going the way he runs it on
  const secure = F.MOVES['catch-chest'].markers.secure * TICK,
    cp = e.catchPace.bind(e),
    first = (vx, vz) => {
      e.catchPace = () => [vx, vz];
      kept.field = null;
      try {
        e.afterCatch(r, x, z, T, s.attack, pass, 0);
      } finally {
        e.catchPace = cp;
      }
      const at = { ...r, x, z, vx, vz };
      assert.ok(
        Math.abs(e.wayT[2] - (T + secure + BD.timeTo(at, e.wayX[2], e.wayZ[2], s.field, false))) <
          1e-9,
        `first yard ${e.wayT[2]}`,
      );
      return e.wayT[2];
    },
    on = first(s.attack * 7, 0),
    back = first(-s.attack * 7, 0);
  assert.ok(back > on + 0.3, `coming back ${back} vs going on ${on}`);
  // the way he runs it on is field-wise, whichever way his side goes and whichever side of the
  // field it angles to: the speed he carries along it is all of his going that way
  const was = [s.attack, s.across];
  try {
    for (const attack of [1, -1])
      for (const across of [1, -1])
        for (const g of [1, -1])
          for (const lane of [0.5, -0.5]) {
            s.attack = attack;
            s.across = across;
            const c = { ...r, vx: 7 * g * Math.cos(lane), vz: 7 * Math.sin(lane) };
            kept.field = null;
            e.afterCatch(c, c.x, c.z, 0, g, undefined, lane);
            assert.ok(
              Math.abs(e.acFrom.v - 7) < 1e-9,
              `attack ${attack} across ${across} goal ${g} lane ${lane}: ${e.acFrom.v}`,
            );
          }
  } finally {
    [s.attack, s.across] = was;
  }
});

test("a receiver's cover read leaves the odds he reads it right with its answer, his reading against the man's disguise", () => {
  const e = reach(
      seeds('cover-odds'),
      'gun-doubles--four-verts',
      'over--cover-1',
      (s) => s.snap >= 0 && s.tick > s.snap + 5,
    ),
    s = e.s;
  let checked = 0;
  for (const r of s.players) {
    if (r.side !== s.poss || r.does?.do !== 'route') continue;
    const on = s.players.find(
      (d) => d.side === 1 && !d.down && d.cover?.kind === 'man' && d.cover.on === r.slot,
    );
    if (!on) continue;
    e.readCover(r);
    assert.ok(Math.abs(e.coverRight - (1 + e.readOn(r, on)) / 2) < 1e-12, `#${r.slot}`);
    assert.ok(e.coverRight > 0.5 && e.coverRight <= 1);
    checked++;
  }
  assert.ok(checked >= 2, `${checked} receivers with a man on them`);
});

test('a run read has a man the carrier runs into between two spots of his way, where the step comes into his reach', () => {
  const { e, s, p, d } = carrierAt('run-into', 3);
  // (a man standing on his way, squared up to him, just past his reach: the first step comes
  // into it halfway)
  const R = FE.TACKLE_REACH;
  Object.assign(d, { vx: 0, vz: 0, facing: RK.heading(-s.attack, 0) });
  // (the man with the ball in his eyes already)
  e.runnerSeen = () => p.slot;
  d.x = p.x + s.attack * (R + 0.5);
  d.z = p.z;
  const m = { d, p: 0, w: 0, x: 0, z: 0, t: 0, hx: s.attack, hz: 0 },
    x1 = p.x + s.attack,
    share = e.metOnStep(d, p, p.x, p.z, 0, 0, x1, p.z, 0.2, 1, 0, m);
  assert.ok(share > 0, `met on the step: ${share}`);
  assert.ok(Math.abs(Math.hypot(m.x - d.x, m.z - d.z) - R) < 1e-6, 'where it comes into his reach');
  assert.ok(m.t > 0 && m.t < 0.2 && m.w > 0 && m.w < 1, 'between the two spots');
  // a step that starts in his reach is on him now (`metNow`'s), one that never comes near none
  d.x = p.x + s.attack * (R - 0.5);
  assert.equal(e.metOnStep(d, p, p.x, p.z, 0, 0, x1, p.z, 0.2, 1, 0, m), 0);
  d.z = p.z + R + 1;
  assert.equal(e.metOnStep(d, p, p.x, p.z, 0, 0, x1, p.z, 0.2, 1, 0, m), 0);
  // and both of the carrier's reads walk it: the open field's ways and the lanes at the line
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/football-engine.ts'),
    'utf8',
  );
  assert.equal((src.match(/this\.metOnStep\(/g) ?? []).length, 2);
});

test('a punt its rushers and cover read before the snap lands where the punt flies, aimed short of the end zone or not', () => {
  // the punter's meter measures his aim from where the ball leaves his foot (`strikeSpot`), the
  // spot the kick flies from, as the read before the snap and the swing at it both have it:
  // never from where he stands, which his steps into it move up
  for (const spot of [30, 55]) {
    let n = 0;
    for (const seed of seeds(`usual-punt-${spot}`)) {
      const e = new FE.FootballLive();
      e.start(S.sampleKick('punt', seed, { spot }, [78, 78]));
      let read = null;
      for (let k = 0; k < 400 && !e.result; k++) {
        if (e.s.snap >= 0 && e.s.kick.at < 0 && !read) read = e.usualKick().slice(-3);
        e.step([]);
        const b = e.s.ball;
        if (read && b.state === 'kick' && b.flight && b.flight.path) {
          const f = b.flight.path,
            [x, , z] = f.slice(-3);
          assert.ok(
            Math.abs(read[0] - x) < 0.3 && Math.abs(read[2] - z) < 0.3,
            `from ${spot}: read lands ${read[0].toFixed(2)}, ${read[2].toFixed(2)}; flies to ${x.toFixed(2)}, ${z.toFixed(2)}`,
          );
          n++;
          break;
        }
      }
      if (n >= 3) break;
    }
    assert.ok(n >= 3, `punts from ${spot}`);
  }
});

test('a man run at a spot behind him for less time than his plant takes to stop him is still going away from it', () => {
  // `runToward`'s speed at the spot is along the way to it: while what he has going away is
  // not yet killed it is less than none, so a man picturing him there has him still going away
  const e = snap('away-run', 'gun-doubles--inside-zone'),
    b = e.s.players.find((o) => o.side === 1 && o.position === 'CB'),
    out = [0],
    [x] = BD.runToward(b, 0, 0, -7, 0, 5, 0, 0.1, e.s.field, Infinity, out);
  assert.ok(out[0] < 0, `speed toward it ${out[0].toFixed(2)}`);
  assert.ok(x < 0, `still going away: at ${x.toFixed(2)}`);
});

test('a read of a head-on tackle has the tackler still coming at the carrier when they hit, as the play has him', () => {
  const { e, s, p, d } = carrierAt('head-on', 1);
  p.vx = s.attack * 9;
  d.vx = -s.attack * 8;
  d.x = p.x + s.attack * (p.radius + d.radius) * 0.95;
  d.facing = RK.heading(-s.attack, 0);
  d.cool = 0;
  RK.start(d, F.MOVES, 'run', s.tick, { force: true });
  e.eyesOn = (_, o) => o;
  e.clearTo = () => true;
  const meet = e.tackleMeet;
  const motions = [];
  e.tackleMeet = function (by, on, ...args) {
    motions.push([by === d, by.vx, on.vx]);
    return meet.call(this, by, on, ...args);
  };
  e.heldHere(p, d);
  e.tryTackle(d, false);
  assert.deepEqual(motions, [
    [false, -s.attack * 8, s.attack * 9],
    [true, -s.attack * 8, s.attack * 9],
  ]);
});

test('a tackler who runs into the carrier before his arms land hits him there: the hit takes speed off both, and the read says so', () => {
  // the carrier runs straight at a man coming head on: their bodies meet before the tackle's
  // arms do, and the tackle lands there, never through him; the read of it the tick before has
  // the same hit
  const { e, s, p, d } = carrierAt('head-on', 1.4);
  p.vx = s.attack * 9;
  d.vx = -s.attack * 8;
  d.facing = RK.heading(-s.attack, 0);
  e.carrierMoves = () => {};
  e.eyesOn = (_, o) => o;
  e.clearTo = () => true;
  d.cool = 0;
  RK.start(d, F.MOVES, 'run', s.tick, { force: true });
  e.startTackle(d, p, 'tackle-hit', 0);
  assert.ok(d.cursor < F.MOVES['tackle-hit'].markers.contact);
  d.x = p.x + s.attack * (p.radius + d.radius) * 0.95;
  const read = e.heldHere(p, d);
  const tc = e.tackleContact;
  let real = null;
  e.tackleContact = function (a, c, t) {
    if (a === d && !real) {
      const before = {
        d: Math.abs(a.vx),
        c: Math.abs(c.vx),
        gap: Math.hypot(c.x - a.x, c.z - a.z),
      };
      tc.call(this, a, c, t);
      real = { ...before, dAfter: Math.abs(a.vx), cAfter: Math.abs(c.vx), made: t.made, read };
      return;
    }
    return tc.call(this, a, c, t);
  };
  e.collide([p, d]);
  assert.ok(real, 'a tackle on him');
  assert.ok(
    real.gap <= p.radius + d.radius + 1e-9,
    `the hit where they meet: ${real.gap.toFixed(2)} apart`,
  );
  assert.ok(
    real.cAfter < real.c - 3,
    `the carrier slowed by the hit: ${real.c.toFixed(1)} to ${real.cAfter.toFixed(1)}`,
  );
  assert.ok(
    real.dAfter < real.d - 3,
    `the tackler slowed by the hit: ${real.d.toFixed(1)} to ${real.dAfter.toFixed(1)}`,
  );
  assert.ok(
    real.read !== null && Math.abs(real.read - (real.made ? 1 : 0)) < 0.5,
    `read ${real.read} held, play ${real.made}`,
  );
});

test('a run read past a broken hit goes on from where the hit leaves him, at the speed it leaves him: the next man gets to him sooner', () => {
  // a corner comes across at the carrier in the open and his hit slows him; a safety waits
  // farther up. Read the tackle as never holding: the rest of the run is read from the hit on
  const e = reach(
      seeds('brokehit'),
      'gun-doubles--inside-zone',
      'over--cover-3-sky',
      (s) => s.snap >= 0 && s.ball.holder >= 0 && s.ball.holder !== s.qbSlot,
    ),
    s = e.s,
    p = s.players[s.ball.holder],
    d = s.players.find((o) => o.side !== s.poss && o.position === 'CB'),
    b = s.players.find((o) => o.side !== s.poss && o.position === 'S'),
    put = (o, down, across, vd, va) => {
      [o.x, o.z] = e.field(s, down, across);
      o.vx = s.attack * vd;
      o.vz = s.across * va;
      o.facing = RK.heading(o.vx || s.attack, o.vz);
    };
  e.known = (_, o) => o;
  put(p, 10, 0, 7, 0);
  // Read from a side tackle landing with the corner's shoulder on the runner.
  put(d, 10.5, 0.26, 3, -2);
  RN.start(d, F.MOVES, 'tackle-side', s.tick, { partner: p.slot, force: true });
  d.cursor = F.MOVES['tackle-side'].markers.contact;
  put(b, 30, 0, 0, 0);
  // (the arms never hold: what is read past him is all of the run)
  const held = e.heldOdds;
  let keep = false,
    hit = null;
  e.heldOdds = function (c, m) {
    const v = held.call(this, c, m);
    if (m.d !== d) return v;
    hit ??= {
      before: this.speedAt(c, m),
      after: Math.hypot(this.heldC.vx, this.heldC.vz),
      balance: this.heldC.balance,
    };
    // (or the hit costing him nothing: on at the speed the read has him at there)
    if (keep) {
      const v0 = this.speedAt(c, m),
        L = Math.hypot(m.hx, m.hz) || 1;
      this.heldC.vx = (v0 * m.hx) / L;
      this.heldC.vz = (v0 * m.hz) / L;
    }
    return 0;
  };
  const metAt = e.metAt;
  let after = [];
  e.metAt = function (c, m, share, still) {
    if (this.catchRun) after.push({ d: m.d.slot, w: m.w });
    return metAt.call(this, c, m, share, still);
  };
  const read = () => {
    after = [];
    e.metFresh();
    const meet = [],
      made = e.wayOn(p, p, 0, 0, [d, b], 2, 0, meet, 1),
      yards = e.runOnWay(p, meet, made, 0, [d, b], 2),
      odds = Array.from(e.runOdds.slice(0, e.runEnds));
    assert.ok(Math.abs(odds.reduce((a, x) => a + x, 0) - 1) < 1e-9, `${odds}: all of the run`);
    return { yards, by: after.find((x) => x.d === b.slot) };
  };
  const slowed = read();
  keep = true;
  const kept = read();
  assert.ok(
    hit && hit.after < hit.before - 1 && hit.balance >= BD.FALL,
    `the hit slows him, on his feet: ${JSON.stringify(hit)}`,
  );
  assert.ok(slowed.by && kept.by, 'the safety met on the run read on past the hit');
  assert.ok(
    slowed.by.w < kept.by.w - 0.05,
    `slowed, the safety gets to him sooner: ${slowed.by.w.toFixed(2)} v ${kept.by.w.toFixed(2)}`,
  );
  assert.ok(slowed.yards < kept.yards, `${slowed.yards} v ${kept.yards}`);
});

test('a run read on past a broken hit keeps the men already in their tackles on him: their arms land on the man the hit left', () => {
  const e = reach(
      seeds('brokehit'),
      'gun-doubles--inside-zone',
      'over--cover-3-sky',
      (s) => s.snap >= 0 && s.ball.holder >= 0 && s.ball.holder !== s.qbSlot,
    ),
    s = e.s,
    p = s.players[s.ball.holder],
    b = s.players.find((o) => o.side !== s.poss && o.position === 'S'),
    put = (o, down, across, vd, va) => {
      [o.x, o.z] = e.field(s, down, across);
      o.vx = s.attack * vd;
      o.vz = s.across * va;
      o.facing = Math.atan2(o.vz, o.vx || s.attack);
    };
  e.known = (_, o) => o;
  for (const o of s.players)
    if (o !== p && o !== b) {
      [o.x, o.z] = e.field(s, -40, 20);
      o.vx = o.vz = 0;
    }
  // the carrier going on past a hit he broke, the safety at his side already in his side tackle
  // on him but going the other way, so no spot farther on is one his legs get him to in time
  put(p, 10, 0, 8, 0);
  put(b, 9.6, 0.6, -4, 0);
  b.move = 'tackle-side';
  b.cursor = 0;
  b.rate = 1;
  b.partner = p.slot;
  for (const a of [-0.5, 0, 0.5]) {
    e.metFresh();
    const meet = [];
    // (read on from 0.3 s into the way, as `runAfterHit` reads it past the hit)
    e.wayOn(p, p, 0.3, 0, [b], 1, a, meet, 1);
    const m = meet.find((o) => o.d === b);
    assert.ok(m, `way ${a}: the safety in his tackle is on him`);
    assert.equal(m.t, 0, `way ${a}: on him where the hit left him`);
  }
});

test('a lane read at the goal line counts no yard past it: a run over it is over there, a touchdown', () => {
  const e = reach(
      seeds('goalline'),
      'gun-doubles--inside-zone',
      'over--cover-3-sky',
      (s) => s.snap >= 0 && s.ball.holder >= 0 && s.ball.holder !== s.qbSlot,
    ),
    s = e.s,
    p = s.players[s.ball.holder];
  e.known = (_, o) => o;
  // (the goal line a yard past the line of scrimmage, nobody near him)
  s.los = (FIELD.half - 1) * s.attack;
  for (const o of s.players)
    if (o !== p) {
      [o.x, o.z] = e.field(s, -40, 20);
      o.vx = o.vz = 0;
    }
  [p.x, p.z] = e.field(s, -3, 0);
  p.vx = s.attack * 6;
  p.vz = 0;
  const front = 1.5,
    goal = e.downOf(p) + e.toGoalOf(p);
  assert.ok(Math.abs(goal - 1) < 1e-6, `${goal}`);
  for (const z of [-1, 0, 1]) {
    const y = e.laneRun(p, z, front, [], 0, p.top);
    assert.ok(Math.abs(y - (goal - front)) < 1e-6, `lane ${z}: ${y} v ${goal - front}`);
  }
});

test('a man with the ball already knocked off his feet is read down where he is, on every way', () => {
  const e = reach(
      seeds('falling'),
      'gun-doubles--inside-zone',
      'over--cover-3-sky',
      (s) => s.snap >= 0 && s.ball.holder >= 0 && s.ball.holder !== s.qbSlot,
    ),
    s = e.s,
    p = s.players[s.ball.holder];
  e.known = (_, o) => o;
  for (const o of s.players)
    if (o !== p) {
      [o.x, o.z] = e.field(s, -40, 20);
      o.vx = o.vz = 0;
    }
  [p.x, p.z] = e.field(s, -2, 0);
  p.vx = s.attack * 6;
  p.vz = 0;
  const front = 1.5,
    standing = e.laneRun(p, 0, front, [], 0, p.top);
  p.balance = 0.1;
  assert.ok(p.balance < BD.FALL);
  assert.ok(standing > e.downOf(p) - front + 1, `${standing}`);
  assert.ok(Math.abs(e.laneRun(p, 0, front, [], 0, p.top) - (e.downOf(p) - front)) < 1e-9);
  e.metFresh();
  assert.equal(e.wayOn(p, p, 0, 0, [], 0, 0, [], 1), 0);
});

test('a run read has the man with the ball run into the bodies in his way as the play hits him with them: a man in a block, or his own driven back onto him', () => {
  let e = null;
  for (const seed of seeds('bodyhit', 12)) {
    const t = snap(seed, 'gun-doubles--inside-zone', 'over--cover-3-sky');
    if (
      until(
        t,
        (s) =>
          s.snap >= 0 &&
          s.ball.holder >= 0 &&
          s.ball.holder !== s.qbSlot &&
          s.blocks.some((b) => b.members.length === 2),
      )
    ) {
      e = t;
      break;
    }
  }
  assert.ok(e, 'a block on a run');
  const s = e.s,
    p = s.players[s.ball.holder],
    blk = s.blocks.find((b) => b.members.length === 2),
    d = s.players[blk.members.find((m) => m.side !== s.poss).slot],
    o = s.players[blk.members.find((m) => m.side === s.poss).slot];
  e.known = (_, x) => x;
  for (const x of s.players)
    if (x !== p && x !== d && x !== o) {
      [x.x, x.z] = e.field(s, -40, 20);
      x.vx = x.vz = 0;
    }
  // the block still, the defender in it three yards straight up the field from him; his
  // blocker off to the side of him, out of the way
  blk.vx = blk.vz = 0;
  [d.x, d.z] = e.field(s, 3, 0);
  [o.x, o.z] = e.field(s, 3, 2);
  d.vx = d.vz = o.vx = o.vz = 0;
  [p.x, p.z] = e.field(s, 0, 0);
  p.vx = s.attack * 7;
  p.vz = 0;
  p.facing = Math.atan2(0, s.attack);
  p.balance = 1;
  p.shoved = 0;
  // (the man's tackle left out: the body alone)
  e.metNow = e.meetsOn = e.metOnStep = () => 0;
  e.metFresh();
  const meet = [],
    made = e.wayOn(p, p, 0, 0, [d], 1, 0, meet, 1),
    hit = e.bodyHit;
  assert.equal(hit.by, d.slot, 'he runs into the man in the block');
  // the hit is the play's: the same bodies coming together at the same speed (`collide`)
  const at = { ...p },
    them = { ...d },
    gap = p.radius + d.radius,
    v = Math.abs(at.vx);
  [at.x, at.z] = e.field(s, 3 - gap, 0);
  const lev = (a, b) => e.leverage(a, b),
    h = BD.impact(at, them, lev(at, them), lev(them, at), s.field, v);
  // (his speed there, as the walk has him: not checked to the digit, the impact's loss is)
  assert.ok(Math.abs(hit.left - Math.max(0, 1 - h.lossA)) < 0.15, `${hit.left} v ${1 - h.lossA}`);
  if (hit.left < BD.FALL)
    assert.ok(
      Math.abs(made - (3 - gap)) < 0.05,
      `knocked down at the contact: ${made} v ${3 - gap}`,
    );
  else assert.ok(made > 3 - gap, 'on past it');
  // the same man moving off his line: no hit
  [d.x, d.z] = e.field(s, 3, 3);
  e.metFresh();
  e.wayOn(p, p, 0, 0, [d], 1, 0, [], 1);
  e.bodyHit.by = -1;
  e.metFresh();
  e.wayOn(p, p, 0, 0, [d], 1, 0, [], 1);
  assert.equal(e.bodyHit.by, -1, 'nobody in his way');
  // his own man in a block straight up the field from him: driven back onto him he is a hit, a
  // block going away from him he steps round
  [d.x, d.z] = e.field(s, 4, 0);
  [o.x, o.z] = e.field(s, 3, 0);
  blk.vx = -s.attack * 2;
  e.bodyHit.by = -1;
  e.metFresh();
  e.wayOn(p, p, 0, 0, [], 0, 0, [], 1);
  assert.equal(e.bodyHit.by, o.slot, 'driven back onto him');
  blk.vx = s.attack * 2;
  e.bodyHit.by = -1;
  e.metFresh();
  e.wayOn(p, p, 0, 0, [], 0, 0, [], 1);
  assert.equal(e.bodyHit.by, -1, 'going away from him');
  // (the lane read walks the same bodies)
  const src = engineSource(),
    lane = src.slice(src.indexOf('  private laneRun('), src.indexOf('  private runOnWay('));
  assert.ok(lane.includes('this.bodyOnStep('), 'the lane read');
});

test('a man who sheds a block is not fit on again by the man he beat while his shed plays', () => {
  let e = null;
  for (const seed of seeds('refit', 12)) {
    const t = snap(seed, 'gun-doubles--inside-zone', 'over--cover-3-sky');
    if (
      until(
        t,
        (s) =>
          s.snap >= 0 &&
          s.ball.holder >= 0 &&
          s.ball.holder !== s.qbSlot &&
          s.blocks.some((b) => b.members.length === 2),
      )
    ) {
      e = t;
      break;
    }
  }
  assert.ok(e, 'a block on a run');
  const s = e.s,
    blk = s.blocks.find((b) => b.members.length === 2),
    d = s.players[blk.members.find((m) => m.side !== s.poss).slot],
    o = s.players[blk.members.find((m) => m.side === s.poss).slot],
    c = s.players[s.ball.holder];
  // off the block round him, the man with the ball straight up the field behind the blocker:
  // the blocker is back in his way to it
  e.endBlock(blk);
  d.beat = [o.slot];
  [c.x, c.z] = e.field(s, -3, 0);
  [o.x, o.z] = e.field(s, 0, 0);
  [d.x, d.z] = e.field(s, 0.6, 0);
  o.cool = d.cool = 0;
  o.vx = o.vz = d.vx = d.vz = 0;
  e.unlock?.(o);
  e.unlock?.(d);
  d.move = 'shed';
  d.since = s.tick;
  d.cursor = 0;
  d.rate = 1;
  e.engage(o, d, true);
  assert.equal(e.blockOf(d), null, 'not while his shed plays');
  d.move = 'run';
  d.cursor = 0;
  e.engage(o, d, true);
  assert.ok(e.blockOf(d), 'back in his way once it has played out');
});

test('a man knocked into a stumble is held in it in the run reads: the carrier goes on, and a chaser comes on, only once it is over', () => {
  const e = reach(
      seeds('stumble'),
      'gun-doubles--inside-zone',
      'over--cover-3-sky',
      (s) => s.snap >= 0 && s.ball.holder >= 0 && s.ball.holder !== s.qbSlot,
    ),
    s = e.s,
    p = s.players[s.ball.holder],
    d = s.players.find((o) => o.side !== s.poss && o.position === 'S');
  e.known = (_, o) => o;
  const read = () => {
    e.metFresh();
    e.wayOn(p, p, 0, 0, [], 0, 0, [], 1);
    return e.openT[1];
  };
  const was = [p.move, p.cursor, p.rate];
  const going = read();
  p.move = 'stumble';
  p.cursor = 10;
  p.rate = 1;
  const stuck = read();
  assert.ok(
    Math.abs(stuck - going - (F.MOVES.stumble.ticks - 10) * TICK) < 1e-9,
    `${stuck} v ${going}`,
  );
  [p.move, p.cursor, p.rate] = was;
  // a chaser in a stumble gets to a spot no sooner than the rest of it and his legs after
  [d.x, d.z] = [p.x + 3, p.z];
  d.vx = d.vz = 0;
  const free = e.meetsBy(d, p, p.x, p.z, 0.5, 0, false);
  d.move = 'stumble';
  d.cursor = 0;
  d.rate = 1;
  assert.equal(e.meetsBy(d, p, p.x, p.z, 0.4, 0, false), 0, 'not while the stumble holds him');
  assert.ok(free > 0, 'on his feet he gets there');
});

test('a screen lineman set on his spot before the catch stays set on it with nobody to take', () => {
  const e = snap('so1', 'gun-doubles--middle-screen');
  assert.ok(until(e, (s) => s.screenGo >= 0));
  // (the ball held and nobody brought down; each man's spot held where it is now, as the way-out
  // test holds it)
  e.startThrow = () => {};
  e.tryTackle = () => {};
  const s = e.s,
    target = s.players[s.reads[0]],
    men = s.players.filter((o) => o.side === s.poss && o.does?.rule === 'screen-set'),
    spots = new Map(men.map((o) => [o.slot, e.screenSpot(o, target)])),
    spotOf = e.screenSpot;
  e.screenSpot = function (o, t) {
    return spots.get(o.slot) ?? spotOf.call(this, o, t);
  };
  // Set up the no-target case explicitly. A deterministic pass decision no longer
  // guarantees that a guard reaches this spot before a live defender gets there.
  s.blocks.length = 0;
  for (const p of s.players) if (p.side !== s.poss) p.down = true;
  for (const p of men) {
    [p.x, p.z] = e.field(s, ...spots.get(p.slot));
    p.vx = p.vz = 0;
    p.target = p.letGo = -1;
    RK.start(p, F.MOVES, 'run', s.tick, { force: true });
  }
  const off = (o) => {
      const [lx, lz] = spots.get(o.slot);
      return Math.hypot(lx - e.downOf(o), lz - e.acrossOf(o));
    },
    at = new Map(),
    // (where his own job sends him each tick: a teammate brushing by can still shove him)
    sent = new Map(),
    go = e.go;
  e.go = function (p, x, z, speed, ...r) {
    if (spots.has(p.slot)) sent.set(p.slot, { x, z, speed, from: [p.x, p.z] });
    return go.call(this, p, x, z, speed, ...r);
  };
  let checked = 0;
  // (till the screen has the ball, or the passer, with no throw, runs with it himself)
  for (let k = 0; k < 200 && !e.result && e.carrier() !== target.slot && s.read !== 'open'; k++) {
    sent.clear();
    e.step([]);
    for (const o of men) {
      if (!at.has(o.slot) && off(o) <= FC.STRIDE_BASE) at.set(o.slot, s.tick);
      // (one who has a man to take goes to him, and one who just let his man go opens the door
      // for him till he is by)
      if (e.engaged(o) >= 0 || o.target >= 0) continue;
      if (o.letGo >= 0 && e.pastHim(o, s.players[o.letGo]) < 1) continue;
      if (at.has(o.slot) && s.tick - at.get(o.slot) >= 10) {
        // (his job holds him where he is, or, knocked off it, takes him back to it: never sent
        // anywhere farther from it than he is)
        const g = sent.get(o.slot);
        if (!g) continue;
        const [fx, fz] = e.field(s, ...spots.get(o.slot)),
          from = Math.hypot(fx - g.from[0], fz - g.from[1]),
          to = Math.hypot(fx - g.x, fz - g.z);
        assert.ok(
          (g.speed === 0 && Math.hypot(g.x - g.from[0], g.z - g.from[1]) < 1e-9) ||
            to < from - 1e-9,
          `#${o.slot} sent ${JSON.stringify(g)}, ${off(o).toFixed(2)} off his spot`,
        );
        checked++;
      }
    }
  }
  assert.ok(checked > 0, 'a man set on his spot with nobody to take');
});

test('a man in coverage a passer pictures goes the way his own pictured run has him going, never two pictures a tick apart differenced', () => {
  // the run after the catch and a break on the ball once took a defender's speed as he reacts
  // from two of his pictures a tick apart (game 5 snap 50: the curl-flat man pictured going away
  // from the catch at 8 m/s while he sprinted at it): now `played` gives the speed its own run
  // has him at then (`foreRun`), and the reads use that
  const src = engineSource();
  assert.ok(
    !/moves\(Math\.max\(0, react - TICK\)\)/.test(src),
    'acField differencing two pictures',
  );
  assert.ok(!/drift\(react \+ TICK\)/.test(src), 'breakFrom differencing two pictures');
  assert.ok(/this\.played\(r, d, seen, react, v\)/.test(src), "acField takes played's own speed");
  const offs = [];
  let n = 0;
  for (const [o, d] of [
    ['gun-doubles--four-verts', 'over--cover-3-match'],
    ['gun-doubles--four-verts', 'over--cover-3-sky'],
    ['gun-trey--hook-lateral', 'over--cover-1'],
  ])
    for (const at of [30, 45, 60, 75]) {
      const e = snap('pv1', o, d),
        s = e.s;
      e.throwOdds = () => ({ kind: 'bullet', complete: 0, pick: 0, worth: -1, room: 0 });
      if (!until(e, (s) => s.snap >= 0 && s.tick >= s.snap + at)) continue;
      const r = s.players.find((p) => p.side === 0 && p.does?.do === 'route'),
        pictured = [];
      for (const m of s.players) {
        if (m.side !== 1 || m.down || e.showsRush(m) || e.engaged(m) >= 0) continue;
        const seen = { x: m.x, z: m.z, vx: m.vx, vz: m.vz },
          vel = [NaN, NaN],
          [dx, dz] = e.played(r, m, seen, 0.25, vel),
          // (the same run asked without the speed lands him on the same spot)
          [ex, ez] = e.played(r, m, seen, 0.25);
        assert.equal(dx, ex);
        assert.equal(dz, ez);
        assert.ok(Number.isFinite(vel[0]) && Number.isFinite(vel[1]), 'a speed given');
        pictured.push([m, vel]);
      }
      for (let k = 0; k < 15; k++) e.step([]);
      for (const [m, vel] of pictured) {
        offs.push(Math.hypot(m.vx - vel[0], m.vz - vel[1]));
        n++;
      }
    }
  assert.ok(n > 20, `${n} men pictured`);
  // (a quarter second on, as his play then has him going: the two pictures differenced were as
  // much as 19 m/s off it)
  const mean = offs.reduce((a, b) => a + b, 0) / offs.length,
    most = Math.max(...offs);
  assert.ok(mean < 2.5, `pictured speed ${mean.toFixed(2)} m/s off the play's on average`);
  assert.ok(most < 8, `pictured speed ${most.toFixed(1)} m/s off the play's at the most`);
  // and the run after a catch stands each man in going as `played` has him going
  const e = reach(seeds('pv2'), 'gun-doubles--four-verts', 'over--cover-3-match', live),
    s = e.s,
    qb = e.qb(),
    r = s.eligible.map((i) => s.players[i]).find((p) => p !== qb && p.does?.do === 'route'),
    w = e.windowFor(qb, r, (d) => e.eyes(qb, d), 'bullet', 0, 1),
    P = Object.getPrototypeOf(e),
    played = P.played,
    gave = new Map();
  P.played = function (rr, d, seen, t, vel) {
    const out = played.call(this, rr, d, seen, t, vel);
    if (vel) gave.set(d.slot, [seen.x + out[0], seen.z + out[1], vel[0], vel[1]]);
    return out;
  };
  let field;
  try {
    e.acKept = null;
    field = e.acField(
      r,
      { qb, view: (d) => e.eyes(qb, d), windup: 0.3 },
      false,
      qb.x,
      qb.z,
      w.at[2],
    );
  } finally {
    P.played = played;
  }
  assert.ok(gave.size > 0, 'men pictured in coverage');
  for (const d of field.left) {
    const g = gave.get(d.slot);
    if (!g) continue;
    assert.deepEqual([d.x, d.z, d.vx, d.vz], g, `#${d.slot} as played has him`);
  }
});

test("on a run after a catch a man who has the ball in his eyes by then has the catcher with no look back, as the play's chasers do", () => {
  // the run after the catch once gave a man turned away from the receiver now a look back to
  // find him after the catch, though every defender sees the ball a beat after it is out
  // (`release`) and the play has a man who watched it in see the catch as it happens
  // (`runnerSeen`): now `lookFor` gives such a man none
  const src = engineSource();
  assert.ok(
    !/chaseOf\(d, by\)\.turned \? this\.lookBack\(d\) : 0,/.test(
      src.replace(/private lookFor[\s\S]*?\n  }\n/, ''),
    ),
    'a look back read outside lookFor',
  );
  const e = reach(seeds('lb1'), 'gun-doubles--four-verts', 'over--cover-3-match', live),
    s = e.s,
    qb = e.qb(),
    r = s.eligible.map((i) => s.players[i]).find((p) => p !== qb && p.does?.do === 'route'),
    w = e.windowFor(qb, r, (d) => e.eyes(qb, d), 'bullet', 0, 1),
    T = w.at[2],
    P = Object.getPrototypeOf(e),
    chaseOf = P.chaseOf,
    lookBack = P.lookBack,
    meetsBy = P.meetsBy,
    looked = new Set(),
    asked = new Set();
  // (every man turned away from him now)
  P.chaseOf = function (d, by) {
    return { ...chaseOf.call(this, d, by), turned: true };
  };
  P.lookBack = function (d) {
    looked.add(d.slot);
    return lookBack.call(this, d);
  };
  P.meetsBy = function (d, ...rest) {
    asked.add(d.slot);
    return meetsBy.call(this, d, ...rest);
  };
  let seenAt;
  try {
    e.afterCatch(r, w.at[0], w.at[1], T, s.attack, { qb, view: (d) => e.eyes(qb, d), windup: 0.3 });
    seenAt = e.acKept.seenAt;
    assert.equal(e.catchSeen, null, 'nothing kept past the read');
    // (outside a run after a catch a turned man still looks back)
    const d = s.players.find((p) => p.side !== qb.side && !p.down);
    looked.clear();
    assert.ok(e.lookFor(d, r) > 0);
    assert.ok(looked.has(d.slot));
    looked.clear();
    e.afterCatch(r, w.at[0], w.at[1], T, s.attack, { qb, view: (d) => e.eyes(qb, d), windup: 0.3 });
  } finally {
    P.chaseOf = chaseOf;
    P.lookBack = lookBack;
    P.meetsBy = meetsBy;
  }
  let seeing = 0;
  for (const slot of asked) {
    // (each man's sight of the ball: its release and his delay seeing it, `ballDelay`)
    assert.equal(seenAt[slot], 0.3 + e.ballDelay(e.known(qb, s.players[slot]), qb) * TICK);
    if (seenAt[slot] <= T) {
      seeing++;
      assert.ok(!looked.has(slot), `#${slot} sees the ball by the catch and still looks back`);
    }
  }
  assert.ok(seeing > 0, 'men who see the ball in');
});

test('the man a pass is thrown to takes it where he picked to, never a tick sooner: where the passer pictures the catch and his defenders read his hands', () => {
  // a long ball running on with it was in his hands as soon as it came within his arm and a step
  // (or passed into his hands out for it), up over his head 1 to 5 ticks before the spot he
  // picked to take it (`meetTime`), the spot the passer pictures the catch at (`meetOn`) and his
  // defenders play his hands at (`handsFirst`): the run after the catch was read from a catch a
  // tick or five later than the play's (game 5's long throws on their own, Nov 28)
  const src = engineSource();
  assert.ok(
    /s\.grabs\.includes\(p\.slot\) \|\| this\.letsCome\(p\)/.test(src),
    "the game's hands wait on his pick",
  );
  assert.ok(
    /!this\.letsCome\(p\) &&\s*this\.handsReach\(p, \[b\.x, b\.y, b\.z\]\)/.test(src),
    "a timed catch's hands wait on his pick",
  );
  let caught = 0,
    exact = 0;
  for (const [o, d] of [
    ['gun-bunch-te--four-verts', 'nickel-under--boundary-cat'],
    ['pistol-trips--smash', 'tite-nickel--tampa-2'],
    ['weak-i--corner-flat', 'odd-under--cover-4'],
    ['singleback-trips--flood', 'stack-nickel--boundary-cat'],
  ])
    for (let i = 0; i < 4; i++) {
      const e = snap(`hold-${i}`, o, d),
        s = e.s;
      let pick = -1;
      for (let k = 0; k < 4000 && !e.result; k++) {
        const b = s.ball,
          f = b.state === 'pass' ? b.flight : null,
          r = s.target >= 0 ? s.players[s.target] : null;
        pick = f && r && r.meetOf === f.start && r.meet > s.tick ? r.meet : -1;
        e.step([]);
        if (pick >= 0 && b.holder === r.slot) {
          caught++;
          assert.ok(s.tick >= pick, `${o} ${i}: caught at ${s.tick}, before his pick at ${pick}`);
          if (s.tick === pick) exact++;
          break;
        }
        if (s.thrown >= 0 && b.state !== 'pass') break;
      }
    }
  assert.ok(caught >= 6, `catches ${caught}`);
  assert.ok(exact >= caught * 0.8, `on his pick ${exact} of ${caught}`);
});
