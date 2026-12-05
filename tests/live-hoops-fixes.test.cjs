// The basketball engine's critique-loop fixes, each held by a check that fails if the fix breaks
// (docs/GAME_RULES.md, the live basketball engine). Each test stages the floor it needs from a
// half-court stretch and reads the engine's own forecasts and rules on it.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  { advanceDefense } = require(path.resolve(dir, 'live/hoops-team-defense.js'));

const calls = {
  Home: { set: 'four-out', defense: 'man-over', sets: ['four-out'], at: -1, tempo: 70 },
  Away: { set: 'four-out', defense: 'man-over', sets: ['four-out'], at: -1, tempo: 70 },
};
/** An engine on a half-court stretch, run on until `ready` holds for it: the first of a few
 *  stretches in which it comes (one can end before, on a turnover), or null. */
function staged(seed, ready, most = 3000, tries = 16) {
  for (let i = 0; i < tries; i++) {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch(seed + (i || ''), {
        restart: 'inbound-side',
        at: { x: 8, z: 7.62 },
        clockRuns: false,
        calls,
      }),
    );
    for (let n = 0; n < most && !e.result; n++) {
      e.step([]);
      if (ready(e)) return e;
    }
  }
  return null;
}
/** The man with the ball in his hands in the front court, live, with the shot clock running. */
const holding = (e) => {
  const s = e.st,
    h = s.ball.holder >= 0 ? s.players[s.ball.holder] : null;
  return !!h && s.phase === 'live' && !s.shot && e.inFront(h.team, h.x) && e.clockLeft() > 5;
};
/** Holding it set, in his triple threat: no pass or shot under way out of his hands. */
const setHolding = (e) => holding(e) && e.st.players[e.st.ball.holder].move === 'triple-threat';
const mates = (e, h) => e.team(h.team).filter((o) => o !== h);
/** Men put somewhere else for a look (each [man, x, z, vx, vz]) and put back after, nothing
 *  worked out meanwhile kept. */
function asIfAll(e, moves, look) {
  const was = moves.map(([p]) => [p.x, p.z, p.vx, p.vz]);
  for (const [p, x, z, vx, vz] of moves) Object.assign(p, { x, z, vx, vz });
  e.forget();
  try {
    return look();
  } finally {
    moves.forEach(([p], i) => {
      const [x, z, vx, vz] = was[i];
      Object.assign(p, { x, z, vx, vz });
    });
    e.forget();
  }
}
/** The ball in both hands at his chest (a stretch can stage a man holding it up over his head
 *  off a board, where only an overhead throw is his). */
const atChest = (e) => {
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    Hh = require(path.resolve(dir, 'live/hoops.js')),
    s = e.st;
  K.place(s.ball, s.players[s.ball.holder], 'two-hands-chest', Hh.ANCHORS, Hh.AVERAGE_HEIGHT);
};

/** Every man's look as read on this tick (engine tripRead) set to `look(o)` while `f` runs (left
 *  as read where it gives undefined). */
function withLooks(e, look, f) {
  const tr = e.tripRead;
  e.tripRead = function (o) {
    const r = tr.call(this, o),
      v = look(o);
    return v === undefined ? r : { ...r, look: v };
  };
  e.forget();
  try {
    return f();
  } finally {
    e.tripRead = tr;
    e.forget();
  }
}

test('loop 13: a man with his dribble used plays on through his passes, not his own shot alone', () => {
  const e = staged('fix-picked', holding);
  assert.ok(e, 'a man with the ball in the front court');
  const h = e.st.players[e.st.ball.holder];
  h.picked = true;
  const passes = Math.max(...mates(e, h).map((o) => e.passValue(h, o)));
  assert.equal(e.carryOn(), passes, 'keeping it is his best pass');
  // with no clock left he has only the shot he has
  const clock = e.st.shotClock;
  e.st.shotClock = 0;
  try {
    assert.equal(e.carryOn(), e.quality(h));
  } finally {
    e.st.shotClock = clock;
  }
});

test('loop 13: a loose ball recovered is the trip going on with a fresh dribble', () => {
  const e = staged('fix-loose', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder];
  h.picked = true;
  // (whoever comes up with it has his dribble: never the picked-up holder's passes, which read
  // loose balls of their own)
  const team = h.team;
  assert.equal(e.looseValue(team, 1, 0.5), e.goingOn(team, e.clockLeft() - 0.5));
  assert.equal(e.looseValue(team, 0, 0), -e.runOut(team));
});

test("a man with the ball bumped in the post slides on the contact's push, never his own steps", () => {
  const e = staged('fix-post-slide', holding);
  assert.ok(e, 'a man holding it');
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0];
  s.ball.state = 'held';
  s.receiver = -1;
  h.y = 0;
  // his two steps spent: he may only turn on the foot he came down on
  const spent = () => {
    h.gather = { x: h.x, z: h.z, v: 0, path: 5, pivot: [h.x, h.z] };
    h.shoved = [0, 0];
  };
  // a slide of a metre on a bump's push, before he has braked it out: the contact's, no travel
  spent();
  s.forced[h.slot] = { by: d.slot, until: s.tick + 10 };
  h.x += 1;
  assert.equal(e.travelled(h), false, 'the push carried him');
  assert.ok(Math.hypot(h.x - h.gather.pivot[0], h.z - h.gather.pivot[1]) < 1e-9, 'pivot carried');
  // the same metre on his own legs is a travel
  spent();
  delete s.forced[h.slot];
  h.x += 1;
  assert.equal(e.travelled(h), true, 'his own feet');
});

test('on a shot the men who get to the miss in time go to the glass, one to three, the rest get back', () => {
  // (a shot in the air off the offense's floor, one that can come off the rim)
  const up = (x) => x.st.ball.state === 'shot' && !!x.st.shot && !!x.missNow();
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-crash' + (i || ''), up);
  assert.ok(e, 'a shot goes up');
  const s = e.st,
    team = s.players[s.shot.by].team,
    men = e.team(team);
  // Keep the shot before the players move. It also gives us a fixed carom for the ranking check.
  const atRelease = e.save();
  // play it until every man of the shooting team has read the shot
  for (let i = 0; i < 120 && men.some((p) => !p.job || !/crash|get-back/.test(p.job.act.do)); i++) {
    if (s.ball.state !== 'shot' && s.ball.state !== 'rim') break;
    e.step([]);
  }
  const read = men.filter((p) => p.job && /crash|get-back/.test(p.job.act.do)),
    crash = read.filter((p) => p.job.act.do === 'crash');
  assert.ok(read.length >= 3, `${read.length} men read the shot`);
  assert.ok(crash.length >= 1 && crash.length <= 3, `${crash.length} crash`);
  assert.ok(read.length - crash.length >= 1, 'somebody gets back');
  // Four players can get there before the carom. The best three of those four go.
  // The best rebounder is on the opposite half of the court and has no chance to get there.
  e.restore(atRelease);
  const spot = e.missDown(),
    five = e.team(team),
    AI = require(path.resolve(dir, 'live/hoops-ai.js'));
  for (const [i, p] of five.entries()) {
    Object.assign(p, {
      x: i === 4 ? -spot[0] : spot[0],
      z: i === 4 ? -spot[1] : spot[1] + 0.05 * i,
      y: 0, vx: 0, vy: 0, vz: 0,
      want: [0, 0],
      toward: null,
      skill: { ...p.skill, oreb: 45 + 10 * i },
    });
  }
  e.st.poss.crashers = null;
  e.forget();
  AI.team(e);
  assert.deepEqual(e.st.poss.crashers, [five[3].slot, five[2].slot, five[1].slot]);
});

test('loop 13: a reach through the body of the man with the ball gets no hand on it', () => {
  const e = staged('fix-arm', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0];
  // the ball on the far side of him from the reaching man, at his hip
  const ux = 1,
    uz = 0,
    at = [h.x + ux * 0.4, 1.0, h.z + uz * 0.4];
  assert.equal(e.armThrough(d, h, at, h.x - ux * 0.8, h.z - uz * 0.8, h.x, h.z), true);
  // from the ball's side the arm is clear of him
  assert.equal(e.armThrough(d, h, at, h.x + ux * 1.2, h.z + uz * 1.2, h.x, h.z), false);
});

test('loop 13: a dribbler reads each defender where he will be, not where he stands', () => {
  const e = staged(
    'fix-read',
    (x) => holding(x) && x.team(x.other(x.st.possession)).some((d) => Math.hypot(d.vx, d.vz) > 1),
  );
  assert.ok(e, 'a defender on the move');
  const s = e.st,
    h = s.players[s.ball.holder],
    [px, pz] = [h.x, h.z],
    ahead = 0.3;
  // the nearest of them as each goes on as he is seen going, his own legs played forward
  let want = Infinity;
  for (const d of e.team(e.other(h.team))) {
    const [x, z] = e.carried(d, ahead, ahead);
    want = Math.min(want, Math.hypot(x - px, z - pz));
  }
  const [, , got] = e.nearestSeen(h, px, pz, ahead);
  assert.ok(Math.abs(got - want) < 1e-9, `${got} against ${want}`);
  assert.notEqual(got, e.nearestSeen(h, px, pz, 0)[2], 'where he will be is not where he is');
});

const M = require(path.resolve(dir, 'live/hoops-move.js')),
  B = require(path.resolve(dir, 'live/hoops-body.js')),
  H = require(path.resolve(dir, 'live/hoops.js'));

test('loop 12: a dribbler keeps the ball beside him inside the lines, and the half line once over it', () => {
  const e = staged('fix-lines', holding);
  assert.ok(e);
  const p = { ...e.st.players[e.st.ball.holder] },
    edge = H.COURT.h / 2,
    floor = (dribble, half) => ({
      players: [],
      attacking: p.team,
      now: 0,
      dribble: dribble ? { x: 0, z: 0, vx: 0, vz: 0, by: p.slot } : null,
      front: half ? { by: p.slot, a: half } : null,
    }),
    at = (f, x, z, vx, vz, ax, az) => [...M.lined(f, { ...p, x, z, vx, vz }, ax, az)];
  // a man near the sideline running out at it: braked sooner with the ball than without
  const z = edge - M.ballClear(p) - 0.1,
    free = at(floor(false, 0), 0, z, 0, 4, 0, 30)[1],
    dribbling = at(floor(true, 0), 0, z, 0, 4, 0, 30)[1];
  assert.ok(dribbling < free, `${dribbling} against ${free}`);
  // over half court attacking +x, running back at the line he is stopped short of it
  const back = at(floor(true, 1), M.ballClear(p) + 0.05, 0, -4, 0, -30, 0)[0];
  assert.ok(back > -30, 'the half line holds him');
  assert.equal(at(floor(true, 0), M.ballClear(p) + 0.05, 0, -4, 0, -30, 0)[0], -30);
});

test('loop 12: a run asked of a man is only as fast as his legs go that way', () => {
  const e = staged('fix-legs', holding);
  assert.ok(e);
  const p = e.st.players[e.st.ball.holder],
    [ax, az] = B.allowed(p, 100, 0);
  assert.ok(Math.hypot(ax, az) <= p.top + 1e-9, `${Math.hypot(ax, az)} over ${p.top}`);
  const slow = B.allowed(p, 0.5, 0);
  assert.deepEqual(slow, [0.5, 0], 'a run he can make is his');
});

test('loop 12: steps with the ball count only on the floor', () => {
  const e = staged('fix-travel', holding);
  assert.ok(e);
  const p = e.st.players[e.st.ball.holder],
    was = { x: p.x, y: p.y, gather: p.gather, shoved: p.shoved };
  try {
    // (nobody ran into him this tick)
    p.shoved = [0, 0];
    p.gather = { path: 0, x: p.x - 1, z: p.z, v: 0, pivot: null };
    p.y = 0.5;
    e.travelled(p);
    assert.equal(p.gather.path, 0, 'in the air his feet cover no ground');
    p.gather.x = p.x - 1;
    p.y = 0;
    e.travelled(p);
    assert.ok(Math.abs(p.gather.path - 1) < 1e-9, 'on the floor the step counts');
  } finally {
    p.y = was.y;
    p.gather = was.gather;
    p.shoved = was.shoved;
  }
});

test('travel: a man with the ball moved by a body that ran into him has taken no step', () => {
  const e = staged('fix-shoved', holding);
  assert.ok(e);
  const s = e.st,
    p = s.players[s.ball.holder],
    was = { x: p.x, z: p.z, y: p.y, gather: p.gather, shoved: p.shoved },
    ball = { state: s.ball.state, receiver: s.receiver, shot: s.shot };
  try {
    // (holding it on the floor: no pass on its way to anyone, no shot of his)
    s.ball.state = 'held';
    s.receiver = -1;
    s.shot = null;
    p.y = 0;
    // his steps spent, his pivot foot down where he stands
    p.gather = { path: 9, x: p.x, z: p.z, v: 0, pivot: [p.x, p.z] };
    // knocked 0.8 m by a body: his pivot foot goes with him, no step of his
    p.x += 0.8;
    p.shoved = [0.8, 0];
    assert.equal(e.travelled(p), false, 'moved by contact');
    assert.ok(Math.abs(p.gather.pivot[0] - p.x) < 1e-9, 'his pivot foot where it put him');
    // the same ground on his own legs is a travel
    p.x += 0.8;
    p.shoved = [0, 0];
    assert.equal(e.travelled(p), true, 'moved on his own legs');
  } finally {
    Object.assign(p, was);
    s.ball.state = ball.state;
    s.receiver = ball.receiver;
    s.shot = ball.shot;
  }
});

test('loop 9: a man out of bounds is no pass to make', () => {
  const e = staged('fix-out', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    o = mates(e, h)[0],
    was = [o.x, o.z];
  try {
    o.z = (H.COURT.h / 2 + 0.5) * Math.sign(o.z || 1);
    assert.equal(e.outside(o), true);
    assert.deepEqual(e.passWays(h, o), []);
  } finally {
    [o.x, o.z] = was;
  }
});

const O = require(path.resolve(dir, 'live/hoops-odds.js'));

test('loop 13: a hand that hides the rim costs a set shot about a quarter of its makes, not most', () => {
  const e = staged('fix-sight', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    [rx, rz] = e.rim(h.team),
    q = { ...h, x: rx - Math.sign(rx) * 7, z: rz, vx: 0, vz: 0, y: 0 },
    base = e.baseMoment(q, e.releaseOf(q, 'three'), 'three', false),
    open = O.shotChance(q, { ...base, contest: 0 }),
    hidden = O.shotChance(q, { ...base, contest: 1 });
  assert.ok(hidden < open, `${hidden} against ${open}`);
  assert.ok(hidden > 0.6 * open, `hidden ${hidden} against open ${open}`);
});

test('loop 13: a low ball in front of a man legs is clear of him, his legs and trunk are not', () => {
  const e = staged('fix-legs-body', holding);
  assert.ok(e);
  const p = { ...e.st.players[0], y: 0, facing: 0 },
    // (in front of him, inside where his trunk is, facing +x: his legs out to either side in z)
    front = p.radius - 0.03;
  assert.ok(HE.bodyGap(p, p.x + front, 0.3, p.z)[0] > 0, 'low in front of his legs');
  assert.ok(HE.bodyGap(p, p.x + front, 1.3, p.z)[0] < 0, 'into his trunk');
  assert.ok(HE.bodyGap(p, p.x + 0.05, 0.3, p.z + 0.55 * p.radius)[0] < 0, 'into a leg');
});

test('a miss is read off the rebounders and where they stand at the textbook spot: a set floor about 28%, the man under it gets it', () => {
  // (in his hands, set: out of his catch and nothing else under way)
  // (any stretch's set holder: the man is put where the test wants him)
  const e = staged('fix-miss-race', setHolding, 3000, 12);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx);
  // (his jumper from the top of the key: the shooter no nearer the miss than its own man)
  Object.assign(h, { x: rx - sx * 7, z: rz, vx: 0, vz: 0, y: 0, want: [0, 0] });
  h.facing = sx > 0 ? 0 : Math.PI;
  // (it comes down where the crashers go for it, by the book: `missSpot`; no table of misses
  // flown off the iron)
  const r = e.releaseOf(h, 'jumper'),
    [dx, dz] = HE.missSpot(r.x, r.z, rx, rz),
    fs = require('node:fs'),
    src = fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'), 'utf8'),
    ball = fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live/hoops-ball.ts'), 'utf8');
  assert.ok(!/caromFrom|caromOf|CAROMS/.test(src + ball), 'no carom table');
  // (a set floor as it stands: about the 28% of misses college offenses get back, `boardShare`;
  // the miss worth the board his team gets back against the ball theirs)
  e.forget();
  const set = e.boardShare(h, r, 0, dx, dz, null);
  assert.ok(set > 0.2 && set < 0.36, `set floor ${set}`);
  const v = e.missValue(h, r, 0),
    want = set * e.boardFresh(h.team) - (1 - set) * e.handOver(h.team, 0);
  assert.ok(Math.abs(v - want) < 1e-9, `${v} against ${want}`);
  // (the man under where it comes down)
  const orbWith = (ours) => {
    // (one man under where it comes down, everyone else far off at the other end: each where
    // the shooter's read has him)
    const m = e.team(ours ? h.team : e.other(h.team)).find((o) => o !== h);
    return asIfAll(
      e,
      s.players
        .filter((o) => o !== h)
        .map((o) => (o === m ? [o, dx, dz, 0, 0] : [o, -sx * 12, 0, 0, 0])),
      () => {
        e.forget();
        return e.boardShare(h, r, 0, dx, dz, null);
      },
    );
  };
  assert.ok(orbWith(true) > 0.5, 'his teammate under it gets it');
  assert.ok(orbWith(false) < 0.5, 'their man under it gets it');
});

test('loop 13: what handing over costs never moves with the look the offense has right now', () => {
  const e = staged('fix-handover', holding);
  assert.ok(e);
  const s = e.st,
    team = s.possession,
    fresh = () => {
      e.going = { s: null, tick: -1, map: new Map() };
      return e.handOver(team);
    },
    before = fresh();
  withLooks(
    e,
    (o) => (o.team === team ? 5 : undefined),
    () =>
      assert.ok(Math.abs(fresh() - before) < 1e-9, 'an open look now is no costlier to give up'),
  );
  fresh();
});

test('turnovers: a dead ball hands them a flat trip, a ball taken in play a run-out, nothing of either pictured', () => {
  const e = staged('fix-setloss', holding);
  assert.ok(e);
  const s = e.st,
    team = s.possession,
    Kr = require(path.resolve(dir, 'live/hoops-run.js'));
  // (their trip a flat point, whatever way it was lost, nothing once the clock is out)
  assert.equal(e.handOver(team), 0.5);
  assert.equal(e.handOver(team, Kr.secondsOf(s.clock)), 0);
  // (a ball they take in play: their run-out, a flat point and a half; a pass picked off or a
  // ball they come up with loose costs that)
  assert.equal(e.runOut(team), 0.75);
  assert.equal(e.runOut(team, Kr.secondsOf(s.clock)), 0);
  assert.equal(e.passOutcome(team, { risk: 1, lost: 1 }, 0.4, 0), -0.75);
  assert.equal(e.looseValue(team, 0), -0.75);
  // no read of the floor pictures a run the other way
  let ran = 0;
  const run = e.runOf;
  e.runOf = (...a) => (ran++, run.apply(e, a));
  try {
    for (const p of s.players) {
      e.forget();
      e.tripLook(p);
    }
  } finally {
    e.runOf = run;
  }
  assert.equal(ran, 0, 'no run pictured');
});

const AI = require(path.resolve(dir, 'live/hoops-ai.js'));

test('loop 14: off the ball a defender goes with the spot he plays off his man, never stopping on it', () => {
  // (a spot he arrives at stopped is one a running man leaves him behind; steer leaves where it
  // stops him, `toward`, a chase none)
  const e = staged('fix-offball', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  let seen = 0;
  for (const d of e.team(e.other(h.team))) {
    const m = AI.manOf(e, d);
    if (!m || m === h || d.cover >= 0 || s.helping[d.slot] !== undefined) continue;
    AI.player(e, d, false);
    assert.equal(d.toward, null, `defender ${d.slot} on ${m.slot}`);
    seen++;
  }
  assert.ok(seen > 0);
});

test('loop 14: a defender beaten down the floor goes with the spot ahead of his man', () => {
  // (his man between him and the rim, the trip early, far from it and slower than him: he gets
  // ahead of him on the way, short of the rim; held there long enough for his eyes to have them
  // there, on a stretch whose trip is still going then: a steal meanwhile is another floor)
  let e = null,
    d = null,
    place = null;
  const why = [];
  for (let i = 0; i < 20 && !e; i++) {
    const t = staged('fix-getback' + (i || ''), holding);
    if (!t) continue;
    const s = t.st,
      h = s.players[s.ball.holder],
      m = mates(t, h)[0],
      dd = t.team(t.other(h.team)).find((o) => AI.manOf(t, o) === m),
      [rx, rz] = t.rim(h.team),
      l = Math.hypot(rx - m.x, rz - m.z);
    assert.ok(dd);
    const ux = (rx - m.x) / l,
      uz = (rz - m.z) / l,
      mx = rx - ux * 14,
      mz = rz - uz * 14,
      put = () => {
        Object.assign(m, { x: mx, z: mz, vx: 0, vz: 0, top: dd.top / 2 });
        Object.assign(dd, { x: mx - ux * 2, z: mz - uz * 2, vx: 0, vz: 0, cover: -1 });
      };
    for (let k = 0; k < 40; k++) {
      put();
      t.step([]);
    }
    // (the trip still going with the ball in hand: no shot up meanwhile, whose miss every man plays)
    if (s.possession !== h.team || s.phase !== 'live' || s.shot || AI.manOf(t, dd) !== m) {
      why.push(
        s.possession !== h.team ? 'ball' : s.phase !== 'live' ? s.phase : s.shot ? 'shot' : 'man',
      );
      continue;
    }
    [e, d, place] = [t, dd, put];
  }
  assert.ok(e, `a trip still going with his man beaten down the floor: ${why}`);
  const s = e.st;
  place();
  s.poss.early = true;
  s.beat.by[d.slot] = true;
  advanceDefense(e, s.teamDefense);
  AI.player(e, d, false);
  assert.equal(d.toward, null, 'on with it, not stopping on it');
});

test('loop 15: in transition every defender goes to his own man, never the nearest one', () => {
  // (a man back with a runner left open in front of him stays on his own man: whoever is
  // supposed to guard the runner runs back to him)
  for (let i = 0; i < 4; i++) {
    const e = new HE.HoopsLive();
    e.start(S.sampleStretch('fix-match' + i));
    const [rx, rz] = e.rim('Home'),
      sx = -Math.sign(rx),
      runner = e.team('Home').find((o) => o.spot === 2),
      slow = e.team('Home').find((o) => o.spot === 5),
      chaser = e.team('Away').find((o) => AI.manOf(e, o) === runner),
      back = e.team('Away').find((o) => AI.manOf(e, o) === slow);
    if (!chaser || !back) continue;
    const place = () => {
      Object.assign(runner, { x: rx + sx * 3, z: rz, vx: 0, vz: 0 });
      Object.assign(slow, { x: 0, z: 4, vx: 0, vz: 0 });
      Object.assign(back, { x: rx + sx * 5, z: rz + 1, vx: 0, vz: 0 });
      Object.assign(chaser, { x: -rx * 0.9, z: -3, vx: 0, vz: 0 });
    };
    for (let k = 0; k < 120 && !e.result; k++) {
      place();
      e.step([]);
      assert.equal(AI.manOf(e, back), slow, 'the man back stays on his own man');
      assert.equal(AI.manOf(e, chaser), runner, "the runner is his own defender's");
    }
    return;
  }
  assert.fail('no staging');
});

test('loop 14: picking a man up in the back court, a defender gives ground as he comes', () => {
  const e = staged('fix-pickup', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === h),
    sx = -Math.sign(e.rim(h.team)[0]);
  assert.ok(d);
  // (the man with it deep in his back court, his man waiting at the half line, long enough for
  // his eyes to have them there)
  const place = () => {
    Object.assign(h, { x: sx * 10, z: 0, vx: 0, vz: 0 });
    Object.assign(d, { x: sx * 1, z: 0, vx: 0, vz: 0, cover: -1 });
  };
  for (let k = 0; k < 40 && s.ball.holder === h.slot; k++) {
    place();
    e.step([]);
  }
  place();
  AI.player(e, d, false);
  assert.equal(d.toward, null, 'with his man, not stopped on a line');
});

test('loop 14: a shot no fake looks like shows itself whole at once; a jumper only as it rises', () => {
  const p = { ...staged('fix-told', holding).st.players[0] };
  assert.ok(M.parted(p, M.SIGNAL.shot, 0.02, 'layup') >= 1, 'a layup');
  assert.ok(M.parted(p, M.SIGNAL.shot, 0.02, 'dunk-two-hand') >= 1, 'a dunk');
  assert.ok(M.parted(p, M.SIGNAL.shot, 0.02, 'jumper') < 0.1, 'a jumper, a pump fake its twin');
});

test("a defender reads his man's danger off his man's own read of himself on this tick's floor, read once", () => {
  const e = staged('fix-foe-own', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    p = mates(e, h)[0],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === p);
  assert.ok(d, 'a man guards him');
  const tl = e.tripLook;
  let read = 0,
    eyes = -1;
  e.tripLook = function (...a) {
    read++;
    eyes = this.eyes?.slot ?? -1;
    return tl.apply(this, a);
  };
  try {
    e.forget();
    const his = e.tripRead(p),
      theirs = e.seeing(d, () => e.tripRead(p));
    assert.equal(read, 1, 'read once on the tick, whoever asks');
    assert.equal(eyes, p.slot, 'his own read of himself');
    assert.deepEqual(theirs, his, 'his man as his man reads himself');
    // (a new tick: read afresh)
    s.tick++;
    e.tripRead(p);
    assert.equal(read, 2, 'read afresh on the next tick');
  } finally {
    e.tripLook = tl;
    s.tick--;
    e.forget();
  }
});

test('the man with the ball reads his whole look afresh on every look: his shot, his drive and every pass', () => {
  const e = staged('fix-own-turns', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    them = e.mates(h);
  const q = e.quality,
    a = e.attackValue,
    pv = e.passValue,
    calls = { q: 0, a: 0, p: 0 };
  e.quality = function (...x) {
    calls.q++;
    return q.apply(this, x);
  };
  e.attackValue = function (...x) {
    if (x[0] === h) calls.a++;
    return a.apply(this, x);
  };
  e.passValue = function (...x) {
    if (x[0] === h) calls.p++;
    return pv.apply(this, x);
  };
  const t0 = s.tick;
  try {
    const got = [];
    for (let k = 0; k < 3; k++) {
      calls.q = calls.a = 0;
      e.forget();
      const o = e.ownLook(h);
      // (the same look again on the tick reads nothing more)
      assert.equal(e.ownLook(h), o, 'one look a tick');
      got.push([calls.q, calls.a]);
      assert.ok(!Number.isNaN(o.q) && !Number.isNaN(o.drv), 'his shot and his drive read');
      calls.p = 0;
      e.passesSeen(h, them);
      assert.ok(calls.p >= them.length, 'every pass read');
      s.tick++;
    }
    assert.deepEqual(got, [
      [1, 1],
      [1, 1],
      [1, 1],
    ]);
  } finally {
    e.quality = q;
    e.attackValue = a;
    e.passValue = pv;
    s.tick = t0;
    e.forget();
  }
});

test('a man off the ball reads his whole look off a catch afresh on every look: the pass to him, his shot, his drive', () => {
  const e = staged('fix-own-turns', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h);
  const lf = e.lookFrom,
    cd = e.catchDrive,
    pw = e.passWays,
    calls = { p: 0, q: 0, d: 0 };
  e.passWays = function (...x) {
    if (x[1] === m) calls.p++;
    return pw.apply(this, x);
  };
  e.lookFrom = function (...x) {
    if (x[0] === m) calls.q++;
    return lf.apply(this, x);
  };
  e.catchDrive = function (...x) {
    if (x[0] === m) calls.d++;
    return cd.apply(this, x);
  };
  const t0 = s.tick;
  try {
    for (let k = 0; k < 3; k++) {
      calls.p = calls.q = calls.d = 0;
      e.forget();
      const r = e.tripRead(m);
      // (the same look again on the tick reads nothing more)
      assert.equal(e.tripRead(m), r, 'one look a tick');
      assert.deepEqual(
        [calls.p > 0, calls.q > 0, calls.d],
        [true, true, 1],
        `look ${k}: all of it`,
      );
      s.tick++;
    }
  } finally {
    e.lookFrom = lf;
    e.catchDrive = cd;
    e.passWays = pw;
    s.tick = t0;
    e.forget();
  }
});

test('while a throw-in is set up, a man off the ball reads his catch-and-shoot only: his drive once the ball is in', () => {
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('fix-inbound-look', {
      restart: 'inbound-side',
      at: { x: 8.5, z: 7.62 },
      clockRuns: false,
    }),
  );
  const s = e.st;
  assert.equal(s.phase, 'set', 'a throw-in being set up');
  const ib = s.players[s.inbounder],
    m = e.team(ib.team).find((o) => o !== ib);
  const lf = e.lookFrom,
    cd = e.catchDrive,
    pw = e.passWays,
    calls = { p: 0, q: 0, d: 0 };
  e.passWays = function (...x) {
    if (x[1] === m) calls.p++;
    return pw.apply(this, x);
  };
  e.lookFrom = function (...x) {
    if (x[0] === m) calls.q++;
    return lf.apply(this, x);
  };
  e.catchDrive = function (...x) {
    if (x[0] === m) calls.d++;
    return cd.apply(this, x);
  };
  try {
    for (let k = 0; k < 3; k++) {
      calls.p = calls.q = calls.d = 0;
      e.forget();
      const r = e.tripRead(m);
      assert.deepEqual(
        [calls.p > 0, calls.q > 0, calls.d],
        [true, true, 0],
        'the pass and his shot',
      );
      assert.equal(r.drive, -10, 'no drive read off a throw-in (no play)');
      s.tick++;
    }
    // (the ball in: his drive read with the rest)
    s.phase = 'live';
    calls.p = calls.q = calls.d = 0;
    e.forget();
    e.tripRead(m);
    assert.equal(calls.d, 1, 'his drive read once the ball is in');
  } finally {
    e.lookFrom = lf;
    e.catchDrive = cd;
    e.passWays = pw;
  }
});

test('the man throwing it in reads no shot or drive of his own from out of bounds: his look is nothing', () => {
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('fix-inbound-own', {
      restart: 'inbound-side',
      at: { x: 8.5, z: 7.62 },
      clockRuns: false,
    }),
  );
  const s = e.st;
  assert.equal(s.phase, 'set', 'a throw-in being set up');
  const ib = s.players[s.inbounder],
    names = ['quality', 'attackValue', 'lookFrom', 'catchDrive'],
    was = names.map((k) => e[k]);
  let calls = 0;
  for (const k of names)
    e[k] = function () {
      calls++;
      return 0;
    };
  try {
    const got = [];
    for (let k = 0; k < 3; k++) {
      e.forget();
      got.push(e.tripRead(ib).look, e.tripLook(ib).look);
      s.tick++;
    }
    assert.deepEqual(got, [0, 0, 0, 0, 0, 0]);
    assert.equal(calls, 0, 'nothing of his own read');
  } finally {
    names.forEach((k, j) => (e[k] = was[j]));
  }
});

test('the man who takes the ball out is the one nearest it, never the point guard: the throw in is to him', () => {
  const e = staged('fix-takes-out', holding);
  assert.ok(e);
  const team = e.team(e.st.possession),
    pg = team.find((p) => p.spot === 1),
    // (the ball right where the point guard stands: he is the nearest, someone else takes it)
    by = e.takesOut(team, pg.x, pg.z);
  assert.notEqual(by, pg);
  const rest = team
    .filter((p) => p !== pg)
    .sort((a, c) => B.timeTo(a, pg.x, pg.z) - B.timeTo(c, pg.x, pg.z));
  assert.equal(by, rest[0], 'the nearest of the rest');
});

test('a throw-in with no play drawn up goes to the point guard unless he would likely lose it, nobody up on the inbounder or in a lane: held while the point guard comes open', () => {
  const AI = require(path.resolve(dir, 'live/hoops-ai.js'));
  let toPg = 0,
    ours = 0;
  for (let i = 0; i < 8; i++) {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch('fix-inbound-now' + (i || ''), {
        restart: 'inbound-side',
        at: { x: 8, z: 7.62 },
        clockRuns: false,
      }),
    );
    const s = e.st,
      hold = e.holdFor;
    let pictured = 0,
      up = 0,
      looked = 0,
      lane = 0,
      pass = null;
    e.holdFor = function (p, o, ...x) {
      // (one man pictured: his best man as he reads the floor, never the whole floor's passes;
      // the point guard is thrown to on the book whoever that is)
      if (o) pictured++;
      return hold.call(this, p, o, ...x);
    };
    try {
      // (no inbound play drawn up outside the last minute)
      assert.equal(s.inPlay, null, 'no play drawn up');
      for (let n = 0; n < 600 && !pass; n++) {
        e.step([]);
        pass = e.events.find((x) => x.t === 'pass' && x.throwIn) ?? null;
        const ib = s.inbounder >= 0 ? s.players[s.inbounder] : null;
        // (nobody's hands up on him, and the man on him off him deep, never up on him)
        if (ib && s.ball.holder === ib.slot && s.inboundAt >= 0)
          for (const d of e.team(e.other(ib.team))) {
            if (d.move === 'hands-up' || (AI.manOf(e, d) === ib && d.sag.back < 1)) up++;
            // (the man on a man it may go to, picking his spot, picks one off him out of the
            // throw's lane, `clearOf`)
            const m = AI.manOf(e, d);
            if (m && m !== ib && d.sag.man === m.slot && d.sag.at === s.tick) {
              looked++;
              // (one in it only when every spot off him is: a man across the floor deep)
              const clear = (k, f) => AI.clearOf(e, d, ib, m, k, f);
              if (
                !clear(d.sag.back, d.sag.ball) &&
                AI.SAG_BACK.some((k) => AI.SAG_BALL.some((f) => clear(k, f)))
              )
                lane++;
            }
          }
      }
      assert.ok(pass, 'a throw-in');
      assert.ok(pictured > 0, 'holding read on his best man');
      assert.equal(up, 0, 'nobody up on him or denying');
      assert.ok(looked > 0 && lane === 0, `nobody in a lane: ${lane} of ${looked}`);
      if (e.st.players[pass.to].spot === 1) toPg++;
      for (let n = 0; n < 120 && e.st.ball.controller < 0; n++) e.step([]);
      if (e.st.ball.controller >= 0 && e.st.players[e.st.ball.controller].team === 'Home') ours++;
    } finally {
      e.holdFor = hold;
    }
  }
  // (another man only when he would likely lose the throw to the point guard)
  assert.ok(toPg >= 5, `mostly to the point guard: ${toPg} of 8`);
  assert.equal(ours, 8, 'and in');
  // late in a game the staff draws up its play, the defense up on the inbounder, and he waits on
  // the play's cuts (hoops-ai.ts inboundCuts)
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('fix-inbound-late', {
      restart: 'inbound-side',
      at: { x: 8, z: 7.62 },
      clockRuns: false,
      period: 2,
      clock: 40,
    }),
  );
  const s = e.st;
  assert.ok(s.inPlay, 'a play drawn up late');
  let cuts = 0,
    up = 0;
  for (let n = 0; n < 600 && s.phase === 'set'; n++) {
    e.step([]);
    if (s.inPlay && s.inboundAt >= 0) cuts = Math.max(cuts, AI.inboundCuts(e).length);
    const ib = s.inbounder >= 0 ? s.players[s.inbounder] : null;
    if (
      ib &&
      s.ball.holder === ib.slot &&
      e.team(e.other(ib.team)).some((d) => AI.manOf(e, d) === ib && d.sag.back < 1)
    )
      up++;
  }
  assert.ok(cuts > 0, "the play's cuts read");
  assert.ok(up > 0, 'up on the inbounder late');
});

test("a man who can't get a hand to a shot makes no call on it: the forecast leaves him out the same", () => {
  const e = staged('fix-far-contest', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = -Math.sign(rx) || -1,
    q = { ...h, x: rx + sx * 6, z: rz, vx: 0, vz: 0, y: 0 },
    r = e.releaseOf(q, 'jumper'),
    d = e.team(e.other(h.team))[0];
  for (const [off, out] of [
    [14, true],
    [1.5, false],
  ]) {
    // (the man himself put there: the forecast reads the man making the call where he really
    // is, never a copy of him)
    const was = { x: d.x, z: d.z, vx: d.vx, vz: d.vz, y: d.y };
    try {
      Object.assign(d, { x: q.x + sx * off, z: q.z, vx: 0, vz: 0, y: 0 });
      e.forget();
      assert.equal(e.outOfReach(q, d, r, 0.3), out, `${off} m off`);
      // (the gate is the forecast's own: out of reach, the call it makes for him is none)
      if (out) assert.equal(e.risesAt(q, d, r, 0.3), null, 'no call for him in the forecast');
    } finally {
      Object.assign(d, was);
      e.forget();
    }
  }
  // the call checks it before it forecasts
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
      'utf8',
    ),
    body = src.slice(src.indexOf('function contestShot('), src.indexOf('function meetFinish('));
  assert.ok(
    body.indexOf('e.outOfReach(') >= 0 &&
      body.indexOf('e.outOfReach(') < body.indexOf('e.risesAt('),
    'out of reach, no forecast',
  );
});

test('a block timed on a drive reads where and when the finish goes up, never its price', () => {
  const e = staged('fix-finish-way', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  for (const wait of [0, 0.4]) {
    e.forget();
    const f = e.finishAt(h, wait);
    let priced = 0;
    const la = e.lookAt;
    e.lookAt = function (...x) {
      priced++;
      return la.apply(this, x);
    };
    try {
      const w = e.finishWay(h, wait);
      assert.equal(priced, 0, 'no price');
      // (the release's numbers: its fall is a function made with it)
      assert.equal(
        JSON.stringify([w.t, w.from, w.r]),
        JSON.stringify([f.t, f.from, f.r]),
        'the same where and when',
      );
    } finally {
      e.lookAt = la;
    }
  }
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  assert.ok(!/e\.finishAt\(/.test(src), 'the AI reads the finish where and when only');
});

test('a drive read by anyone but the driver takes his own price of the finish: no shot forecast of its own', () => {
  const e = staged('fix-finish-own', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    fa = e.finishAt;
  const eyes = [];
  e.finishAt = function (...x) {
    if (x[0] === h) eyes.push(this.eyes?.slot ?? -1);
    return fa.apply(this, x);
  };
  try {
    // (his own read prices it)
    e.forget();
    e.thinking(h, () => e.attackValue(h));
    assert.ok(eyes.length > 0, 'the driver prices his own finish');
    assert.ok(
      eyes.every((k) => k === h.slot),
      'as he reads it',
    );
    // (anyone else reads the drive off his price of it, read on this tick's floor)
    eyes.length = 0;
    e.forget();
    e.thinking(d, () => e.attackValue(h));
    assert.ok(eyes.length > 0, 'priced on this floor');
    assert.ok(
      eyes.every((k) => k === h.slot),
      'his own price, never a forecast of their own',
    );
  } finally {
    e.finishAt = fa;
  }
});

test('a man with the ball weighs a move on his man only with that man able to reach it', () => {
  const e = staged('fix-hold-on', setHolding, 3000, 12);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => e.guards(o, h));
  assert.ok(d, 'his man');
  // (his man three and a half metres off him, square: out of reach)
  const [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z) || 1;
  Object.assign(d, {
    x: h.x + ((rx - h.x) / l) * 3.5,
    z: h.z + ((rz - h.z) / l) * 3.5,
    vx: 0,
    vz: 0,
    want: [0, 0],
  });
  e.forget();
  assert.deepEqual(
    e.reachers(h).map(([o]) => `${o.id} ${Math.hypot(o.x - h.x, o.z - h.z).toFixed(1)} m`),
    [],
    'out of reach',
  );
  // (his look due: no move on his man weighed)
  const mv = e.moveValue;
  let moved = 0;
  e.moveValue = function (...x) {
    moved++;
    return mv.apply(this, x);
  };
  try {
    h.think = s.tick;
    AI.player(e, h, false);
  } finally {
    e.moveValue = mv;
  }
  assert.equal(moved, 0, 'no move weighed');
});

test("loop 15: a man's look is his team's with the ball, nothing on a trip still to come", () => {
  const e = staged('fix-parts', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    p = mates(e, h)[0],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === p);
  e.forget();
  assert.ok(Number.isFinite(e.tripRead(p).look), 'his own look');
  assert.ok(d, 'a man guards him');
  assert.deepEqual(
    [e.tripRead(d).look, e.tripRead(d).drive],
    [0, -Infinity],
    'no look of his own on a trip still to come',
  );
});

const fresh = (e) => {
  e.going = { s: null, tick: -1, map: new Map() };
};

test("loop 15: the defense's price of handing over never reads the offense's floor now", () => {
  const e = staged('fix-handnow', holding);
  assert.ok(e);
  const s = e.st,
    offense = s.possession,
    defense = e.other(offense),
    price = () => {
      fresh(e);
      return e.handOver(defense);
    },
    before = price();
  withLooks(
    e,
    (o) => (o.team === offense ? 5 : undefined),
    () => assert.ok(Math.abs(price() - before) < 1e-9, 'a trip still to come has no floor yet'),
  );
  fresh(e);
});

test('a trip is a flat point from 10 seconds left, down to nothing at the horn; theirs a flat point', () => {
  const e = staged('fix-touches', holding);
  assert.ok(e);
  const s = e.st,
    team = s.possession,
    other = e.other(team);
  // (whatever the men read now: the open men never move it)
  withLooks(
    e,
    (o) => (o.team === team ? 3 : undefined),
    () => {
      assert.equal(e.goingOn(team, 12, true), 0.5, 'a point a trip');
      assert.equal(e.goingOn(team, 12), 0.5 - e.handOver(team, 12), 'less the trip they get back');
      // (under 10 seconds: down in step with the clock, nothing at none)
      assert.equal(e.goingOn(team, 8, true), 0.4);
      assert.equal(e.goingOn(team, 2, true), 0.1);
      assert.equal(e.goingOn(team, 0, true), 0);
      assert.equal(e.goingOn(other, 8, true), e.goingOn(team, 8, true), 'the same for both');
      assert.equal(e.handOver(team), 0.5);
    },
  );
});
test('loop 15: a screener commits to the spot a reaction out, led by where the man goes', () => {
  const dirAi = require(path.resolve(dir, 'live/hoops-ai.js'));
  const e = staged('fix-screen', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    p = mates(e, h)[0],
    ud = { ...e.team(e.other(h.team))[0], vx: 2, vz: -1, want: [2, -1], toward: null };
  // far off: no spot yet
  assert.equal(dirAi.screenAim(p, p.x + 15, p.z, ud), null);
  // there already: the spot where the man is going by the time he gets there
  const at = dirAi.screenAim(p, p.x, p.z, ud),
    t = B.reactionOf(p);
  assert.ok(at, 'committed');
  // (where his legs have him by then, on his ratings: body.ts goneTo)
  const [gx, gz] = B.goneTo(ud, t);
  assert.ok(
    Math.abs(at[0] - (p.x + gx - ud.x)) < 1e-9 && Math.abs(at[1] - (p.z + gz - ud.z)) < 1e-9,
  );
});

test('a stopped drive is the trip going on from there for everyone, the driver too', () => {
  const e = staged('fix-deep', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    [rx, rz] = e.rim(h.team),
    x = h.x + (rx - h.x) * 0.4,
    z = h.z + (rz - h.z) * 0.4,
    // the driver himself plans no pull-up or kick-out before he puts it down: he picks those
    // once he is stopped, so nothing past the stop is read (no shot at it, no catch off a kick)
    seen = [],
    was = { shotsAt: e.shotsAt.bind(e), catchShot: e.catchShot.bind(e) };
  e.shotsAt = (...a) => (seen.push('pull-up'), was.shotsAt(...a));
  e.catchShot = (...a) => (seen.push('kick'), was.catchShot(...a));
  try {
    assert.ok(Number.isFinite(e.thinking(h, () => e.stopped(h, d, x, z))));
    assert.ok(Number.isFinite(e.thinking(d, () => e.stopped(h, d, x, z))));
  } finally {
    Object.assign(e, was);
  }
  assert.deepEqual(seen, []);
});

test('loop 15: a man up on the shooter crowds his shot from behind him too', () => {
  const e = staged('fix-press', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z),
    ux = (h.x - rx) / l,
    uz = (h.z - rz) / l,
    d = e.team(e.other(h.team))[0];
  for (const o of e.team(e.other(h.team)))
    if (o !== d) Object.assign(o, { x: -rx * 0.9, z: 0, vx: 0, vz: 0 });
  const at = (gap) => {
    // behind him, away from the rim, facing him
    Object.assign(d, {
      x: h.x + ux * gap,
      z: h.z + uz * gap,
      vx: 0,
      vz: 0,
      move: 'idle',
      cursor: 0,
    });
    d.facing = Math.atan2(h.z - d.z, h.x - d.x);
    return e.contest(h, h.x, h.y + 2.2, h.z, 'mid').c;
  };
  const near = at(1.1),
    far = at(3);
  assert.ok(near > 0.2, `a man 1.1 m behind him: ${near}`);
  assert.equal(far, 0, 'nobody up on him from 3 m');
});

test('loop 15: a three from 10 m goes in about a third as often as one from the arc', () => {
  const e = staged('fix-deep3', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    [rx, rz] = e.rim(h.team),
    at = (d) => {
      const q = { ...h, x: rx - Math.sign(rx) * d, z: rz, vx: 0, vz: 0, y: 0 },
        base = e.baseMoment(q, e.releaseOf(q, 'three'), 'three', false);
      return O.shotChance(q, { ...base, contest: 0 });
    },
    arc = at(7),
    deep = at(10);
  // (whoever the stretch has with the ball: his own arc three, never a fixed rate)
  assert.ok(deep < arc / 2.5, `10 m ${deep}, the arc ${arc}`);
  assert.ok(at(15) < 0.02, 'a heave from 15 m');
});

test('every shot is valued alike on its make and its miss: nobody prices a foul on his shot', () => {
  const e = staged('fix-four', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    r = e.releaseOf(h, 'three'),
    look = { c: 0.3, by: null, on: 0.3 };
  for (const kind of ['three', 'mid', 'close', 'rim', 'dunk']) {
    const w = e.shotWorth(h, r, kind, look, false, 0, 0, -0.4, 0, 0),
      o = [...e.lastOdds],
      points = kind === 'three' ? 3 : 2;
    // (only its points or nothing: no free throws, no and-one, no four)
    for (let k = 1; k < 5; k++) if (k !== points) assert.equal(o[k], 0, `${kind}: ${k} points`);
    assert.ok(Math.abs(w - e.worth(h.team, o[points], points, -0.4, 0)) < 1e-12, kind);
  }
  // (one worth for every shot: no foul, no free throws in it)
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    ),
    body = src.slice(src.indexOf('  private shotWorth('), src.indexOf('  private noBoard('));
  assert.doesNotMatch(body, /foul|freeThrow|\bft\b/);
  assert.match(
    src,
    /\n  worth\(team: string, chance: number, points: number, miss: number, after = 0\) \{/,
  );
});

test("loop 15: the shooter's board forecast has each defender box out his own man", () => {
  const AIm = require(path.resolve(dir, 'live/hoops-ai.js'));
  const e = staged('fix-box', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    m = mates(e, h)[0],
    d = e.team(e.other(h.team)).find((o) => AIm.manOf(e, o) === m);
  assert.ok(d, 'his man has a defender');
  // (each standing there in no move, facing the rim: nothing from the stretch it was staged in
  // carried into the read, a move he is still in or the way he was turned)
  const put = (o, x, z) => {
    Object.assign(o, {
      x,
      z,
      vx: 0,
      vz: 0,
      want: [0, 0],
      move: 'idle',
      cursor: 0,
      facing: Math.atan2(rz - z, rx - x),
    });
  };
  for (const o of s.players) if (o !== h && o !== m && o !== d) put(o, -rx * 0.9, 0);
  put(h, rx - sx * 7, rz);
  put(m, rx - sx * 2.5, rz + 1);
  // (his team's share of the board at the textbook spot, `missSpot`, `boardShare`)
  const orbOf = (r, t, leaver) => {
      const [dx, dz] = HE.missSpot(r.x, r.z, ...e.rim(h.team));
      return e.boardShare(h, r, t, dx, dz, leaver);
    },
    orb = (dz) => {
      // beside his man, a step to the side: in nobody's way until he moves
      put(d, rx - sx * 2.5, rz + 1 + dz);
      e.forget();
      return orbOf(e.releaseOf(h, 'three'), 0, null);
    };
  const boxed = orb(1),
    alone = orb(30);
  assert.ok(boxed < alone - 0.1, `boxed out ${boxed}, alone ${alone}`);
  // his man's defender gone out at the shot gives up the board where he is: the read of his going
  // prices it, on the same floor as the read of his staying
  put(d, rx - sx * 2.5, rz + 2);
  e.forget();
  const r3 = e.releaseOf(h, 'three'),
    stays = orbOf(r3, 1.2, null),
    gone = orbOf(r3, 1.2, d);
  // (one textbook spot, not a spread of caroms: his leaving gives up a few points of the board)
  assert.ok(gone > stays + 0.02, `gone ${gone}, staying ${stays}`);
});

test('loop 15: a pass to the wing with his man sagging a step off is no pick-off', () => {
  // (thrown by the point guard, whoever has it when: the pass is his)
  const e = staged('fix-lane', (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1);
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx] = e.rim(h.team),
    sx = Math.sign(rx),
    mate = mates(e, h)[0],
    d = e.team(e.other(h.team))[1];
  const put = (o, x, z) => {
    // (standing there, his legs asked for nothing)
    Object.assign(o, { x, z, vx: 0, vz: 0, want: [0, 0], toward: null, move: 'idle', cursor: 0 });
  };
  for (const o of s.players) put(o, -rx * 0.9, (o.slot - 5) * 1.5);
  // the passer at the top, the receiver on the wing, his man off him toward the rim
  put(h, rx - sx * 8, 0);
  put(mate, rx - sx * 5, 6);
  put(d, rx - sx * 5 + sx * 1.55, 5.5);
  d.facing = Math.atan2(6 - d.z, mate.x - d.x);
  // (the passer set with it in his hands, facing him, in no throw yet)
  Object.assign(h, { since: s.tick, facing: Math.atan2(mate.z - h.z, mate.x - h.x) });
  s.ball.state = 'held';
  e.forget();
  const w = e.passWay(h, mate);
  assert.ok(w.lost < 0.1, `picked off ${w.lost}`);
  // in the lane, up the line on him, it is
  put(d, mate.x - (mate.x - h.x) * 0.15, 6 - 6 * 0.15);
  e.forget();
  // (even its safest way he gets to it often and picks it off: well more than off a man
  // sagging a step off; passes are secure, but not one thrown into a man standing in its lane)
  const up = e.passWay(h, mate);
  assert.ok(
    up.risk > 0.3 && up.lost > w.lost + 0.2,
    `a man denying up the line: ${JSON.stringify(up)}, sagging ${JSON.stringify(w)}`,
  );
});

test('rules audit: a man bends down for a pass under his standing hands, a big as much as a guard', () => {
  const e = staged('fix-lane', (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1);
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx] = e.rim(h.team),
    sx = Math.sign(rx),
    mate = mates(e, h)[0];
  const put = (o, x, z) => {
    Object.assign(o, { x, z, vx: 0, vz: 0, want: [0, 0], toward: null, move: 'idle', cursor: 0 });
  };
  const lane = (d) => {
    for (const o of s.players) put(o, -rx * 0.9, (o.slot - 5) * 1.5);
    put(h, rx - sx * 8, 0);
    put(mate, rx - sx * 5, 6);
    // (halfway along the line, facing the ball's way in: far enough off the man it is thrown to
    // that a big's bend down to it isn't into him, hoops-ai.ts intoCatcher)
    put(d, (mate.x + h.x) / 2, 3);
    d.facing = Math.atan2(h.z - d.z, h.x - d.x);
    Object.assign(h, { since: s.tick, facing: Math.atan2(mate.z - h.z, mate.x - h.x) });
    s.ball.state = 'held';
    e.forget();
  };
  // the passer reads every one of them, the center too, getting to a bounce pass there as surely
  // as the guard: going for it his hands go down to it (a center's never did, reaching only from
  // his shoulder), and on his man, as here, where he has no spot to go for it from on any of his
  // beats (the play's own call, hoops-ai.ts laneSpotOf), it comes into his legs as it does in play.
  // (each their guard in all but his size: his eyes, hands and legs, so his size alone differs)
  const them = e.team(e.other(h.team)),
    guard = JSON.parse(JSON.stringify(them.find((o) => o.spot === 1))),
    short = [],
    ways = [];
  for (const d of them) {
    const { slot, id, spot, team, height, radius, reach, arm, kg } = d;
    Object.assign(d, JSON.parse(JSON.stringify(guard)), {
      ...{ slot, id, spot, team, height, radius, reach, arm, kg },
    });
    lane(d);
    const w = e.throwWay(h, mate, 'bounce-pass');
    // (on it as often as the guard, his size alone differing, and a real share of the time)
    ways.push(w);
    if (!(w && w.risk >= 0.95 * ways[0].risk && w.risk > 0.3))
      short.push(
        `${d.id}${e.guards(d, mate) ? ' (his man)' : ''}: ${JSON.stringify(w)} read ${JSON.stringify(
          e.laneSeen.at(-1)?.men.find((r) => r[0] === d.slot),
        )}`,
      );
  }
  assert.deepEqual(short, [], 'every one of them gets to it as surely');
  // Now put the center in the actual low part of a launched bounce pass, away from the receiver.
  const big = e.team(e.other(h.team)).find((o) => o.spot === 5),
    to = e.team(h.team).find((o) => o.spot === 5),
    K = require(path.resolve(dir, 'live/hoops-run.js'));
  for (const o of s.players) {
    put(o, -rx * 0.9, (o.slot - 5) * 1.5);
    Object.assign(o, { run: null, rise: null, ask: [0, 0], up: false, y: 0 });
  }
  put(h, rx - sx * 9, -4);
  put(to, rx - sx * 6, 3);
  h.facing = Math.atan2(to.z - h.z, to.x - h.x);
  atChest(e);
  e.forget();
  const pin = [h, to].map((o) => [o, o.x, o.z, o.facing]);
  assert.ok(e.pass(h, to, 'bounce-pass'), 'the bounce pass');
  for (let n = 0; n < 80 && s.ball.state !== 'pass'; n++) {
    for (const [o, x, z, f] of pin) Object.assign(o, { x, z, vx: 0, vz: 0, facing: f });
    e.step([]);
  }
  assert.equal(s.ball.state, 'pass', 'the bounce pass is let go');
  const ball = s.ball,
    hand = H.HOOPS_MOVES['catch-low'].reach[0].at,
    scale = big.height / H.AVERAGE_HEIGHT;
  let spot;
  for (let tick = s.tick + 1; tick < ball.flight.arrive; tick++) {
    const at = K.arcAt(ball, tick),
      before = K.arcAt(ball, tick - 1);
    if (at[1] < hand[1] * scale || at[1] <= before[1]) continue;
    const facing = Math.atan2(before[2] - at[2], before[0] - at[0]);
    spot = [
      at[0] - Math.cos(facing) * hand[0] * scale,
      at[2] - Math.sin(facing) * hand[0] * scale,
      facing,
    ];
    break;
  }
  assert.ok(spot, 'the pass comes up through his low reach');
  const set = () => {
    put(big, spot[0], spot[1]);
    Object.assign(big, {
      facing: spot[2],
      run: null,
      ask: [0, 0],
      laidFor: s.passTick,
      laidGo: true,
    });
  };
  set();
  let bent = false;
  for (let n = 0; n < 80 && ball.state === 'pass' && !bent; n++) {
    if (!e.seesPass(big)) set();
    e.step([]);
    bent = big.move === 'catch-low';
  }
  assert.ok(bent, 'the big bends down for it');
});

test('loop 15: the man guarding the ball is never the one sent to double it', () => {
  const e = staged('fix-double', (k) => holding(k) && !k.st.poss.early);
  assert.ok(e, 'a man with the ball in the half court');
  const s = e.st,
    h = s.players[s.ball.holder],
    team = e.other(h.team),
    guard = e.team(team).find((o) => AI.manOf(e, o) === h);
  assert.ok(guard, 'somebody guards the ball');
  // his own man's defender put down as the double: the staff sends him back to guarding him
  s.double = { team, by: guard.slot, on: h.slot };
  AI.team(e);
  assert.ok(!(s.double && s.double.by === guard.slot), 'his own defender is no double');
  // and on through the trip it never comes back to him
  for (let n = 0; n < 200 && !e.result && holding(e); n++) {
    e.step([]);
    const b = s.ball.holder >= 0 ? s.players[s.ball.holder] : null;
    if (!b || !s.double) continue;
    const own = e.team(s.double.team).find((o) => AI.manOf(e, o) === b);
    assert.ok(
      !own || s.double.by !== own.slot,
      `tick ${s.tick}: the ball's own man sent to double it`,
    );
  }
});

test('double: the staff traps their best scorer, from the man on their worst shooter, by ratings alone', () => {
  const e = staged('fix-double-rated', (k) => holding(k) && !k.st.poss.early);
  assert.ok(e, 'a man with the ball in the half court');
  const s = e.st,
    h = s.players[s.ball.holder],
    team = e.other(h.team),
    guard = e.team(team).find((o) => AI.manOf(e, o) === h) ?? null,
    five = e.team(h.team),
    was = five.map((o) => ({ ...o.skill }));
  try {
    // he the best scorer: the man sent is the one on the worst shooter of the rest
    five.forEach((o, i) => Object.assign(o.skill, { three: 40 + i * 5, mid: 40, finish: 40 }));
    Object.assign(h.skill, { three: 95, mid: 95, finish: 95 });
    const worst = five
      .filter((o) => o !== h)
      .reduce((a, o) => (o.skill.three < a.skill.three ? o : a));
    const sent = AI.doubleFrom(e, team, h, guard);
    assert.ok(sent, 'a man sent');
    assert.equal(AI.manOf(e, sent), worst);
    assert.notEqual(sent, guard);
    // nothing is pictured to make the call
    const seen = [];
    const keep = { attackValue: e.attackValue, passValue: e.passValue, quality: e.quality };
    for (const k of Object.keys(keep)) e[k] = (...a) => (seen.push(k), keep[k].apply(e, a));
    try {
      AI.doubleFrom(e, team, h, guard);
    } finally {
      Object.assign(e, keep);
    }
    assert.deepEqual(seen, []);
    // a teammate scores better: no double
    Object.assign(worst.skill, { finish: 99 });
    assert.equal(AI.doubleFrom(e, team, h, guard), null);
  } finally {
    five.forEach((o, i) => Object.assign(o.skill, was[i]));
  }
});

test('double: the staff traps its star only with the ball inside the arc, never bringing it up or out top', () => {
  const e = staged('fix-double-arc', (k) => holding(k) && !k.st.poss.early);
  assert.ok(e, 'a man with the ball in the half court');
  const s = e.st,
    h = s.players[s.ball.holder],
    team = e.other(h.team),
    five = e.team(h.team),
    was = five.map((o) => ({ ...o.skill })),
    at = { x: h.x, z: h.z },
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(h.x - rx, h.z - rz) || 1;
  try {
    five.forEach((o) => Object.assign(o.skill, { three: 40, mid: 40, finish: 40 }));
    Object.assign(h.skill, { three: 95, mid: 95, finish: 95 });
    const place = (r) =>
      Object.assign(h, { x: rx + ((at.x - rx) / l) * r, z: rz + ((at.z - rz) / l) * r });
    // out top, a step past the arc: no double
    place(8);
    assert.ok(e.isThree(h));
    s.double = null;
    e.holdsBeat = () => true;
    AI.team(e);
    assert.ok(!s.double || s.double.team !== team, 'no trap out top');
    // inside it, on a drive: trapped (on the helper's beat)
    place(4);
    assert.ok(!e.isThree(h));
    const guard = e.team(team).find((d) => AI.manOf(e, d) === h);
    assert.ok(guard);
    Object.assign(guard, {
      x: h.x + (rx - h.x) / 4,
      z: h.z + (rz - h.z) / 4,
      vx: 0,
      vz: 0,
    });
    s.screens = [];
    s.teamDefense.screen = null;
    // (the man sent goes on his beat: here every tick)
    e.holdsBeat = () => true;
    AI.team(e);
    assert.ok(s.double?.team === team && s.double.on === h.slot, 'trapped inside the arc');
  } finally {
    delete e.holdsBeat;
    five.forEach((o, i) => Object.assign(o.skill, was[i]));
    Object.assign(h, at);
    s.double = null;
  }
});

test('loop 15: a pull-up is no set shot, and no short jumper is a sure thing', () => {
  const HBm = require(path.resolve(dir, 'live/hoops-ball.js')),
    sk = (v) => new Proxy({}, { get: () => v }),
    open = (v, d, offDribble) => {
      const y = 2.55;
      return O.shotChance(
        { skill: sk(v), height: 1.98 },
        {
          kind: 'mid',
          from: [-d, y, 0],
          rim: [0, 0],
          arc: HBm.arcOf(3, y, d),
          loft: 3,
          bank: false,
          body: 0,
          contest: 0,
          by: null,
          on: 0,
          offDribble,
          off: 0,
          knock: 0,
          steady: 1,
          move: offDribble ? 'pull-up' : 'jumper',
        },
      );
    };
  // the same spot, open: off the dribble his hands find the ball on the move
  assert.ok(open(70, 4.2, true) < open(70, 4.2, false) - 0.03, 'a pull-up below the set shot');
  // a top shooter's open 8-foot pull-up is no layup, and a 14-footer is a make about half the time
  assert.ok(open(86, 2.5, true) < 0.8, `8-foot pull-up ${open(86, 2.5, true)}`);
  assert.ok(open(70, 4.2, false) < 0.6, `14-foot set jumper ${open(70, 4.2, false)}`);
});

test('loop 15: a body in his way stops the shot short of it, in the forecast as in play', () => {
  const e = staged('fix-wall', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    d = e.team(e.other(h.team))[0];
  const seen = () => e.forget();
  for (const o of s.players)
    if (o !== h) Object.assign(o, { x: -rx * 0.9, z: o.slot - 5, vx: 0, vz: 0 });
  Object.assign(h, { x: rx - sx * 3.5, z: rz, vx: sx * 4, vz: 0 });
  seen();
  const open = e.releaseOf(h, 'layup');
  Object.assign(d, { x: rx - sx * 2.2, z: rz });
  seen();
  const met = e.releaseOf(h, 'layup');
  // against the body, never through it: pushed back off it by his share of the tick's overlap,
  // as the play's bump pushes the two apart (body.ts bump: the man he runs into takes the rest)
  const r = h.radius + d.radius,
    share = d.kg / (h.kg + d.kg);
  assert.ok(Math.sign(h.x - d.x) === Math.sign(met.bx - d.x), 'never through it');
  assert.ok(
    Math.abs(met.bx - d.x) >=
      r - (1 - share) * Math.abs(h.vx) * require(path.resolve(dir, 'live/core.js')).TICK - 1e-6,
    `he goes up against the body: ${Math.abs(met.bx - d.x)} of ${r}`,
  );
  assert.ok(
    Math.abs(met.bx - rx) > Math.abs(open.bx - rx) + 0.2,
    'stopped short of where he gets alone',
  );
  // carrying on only what the hit leaves him (body.ts collide)
  assert.ok(met.vel < open.vel, `carrying ${met.vel} into it, ${open.vel} alone`);
});

test('a shooter on his feet lets his own release go; only a knock that has him stumbling takes off it (misses hit the rim)', () => {
  const e = staged('fix-poise', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    [rx, rz] = e.rim(h.team);
  // (a 14-footer, set)
  Object.assign(h, { x: rx - Math.sign(rx) * 4.2, z: rz, vx: 0, vz: 0 });
  const chance = (balance) => {
      h.balance = balance;
      const r = e.releaseOf(h, 'jumper'),
        m = e.momentOf(
          h,
          'jumper',
          'mid',
          [r.x, r.y, r.z],
          0,
          { c: 0, by: null, on: 0 },
          false,
          0,
          0,
        );
      return O.shotChance(h, m);
    },
    whole = chance(1),
    onFeet = chance(0.8),
    stumbling = chance(0.35);
  h.balance = 1;
  assert.ok(Math.abs(onFeet - whole) < 1e-9, `on his feet: ${onFeet} against ${whole}`);
  assert.ok(stumbling < whole - 0.02, `stumbling: ${stumbling} against ${whole}`);
});

test('loop 16: a box out holds his man off where the miss comes down, not off the rim', () => {
  // on the floor: a shot up, a defender square in front of his man between him and where
  // the miss comes down, the man held there (his own read would crash him): he boxes out, and
  // holds him off nearer it than him
  let g = null;
  for (let k = 0; k < 12 && !g; k++) {
    const t = new HE.HoopsLive();
    t.start(
      S.sampleStretch('fix-boxout-floor' + k, {
        restart: 'inbound-side',
        at: { x: 8, z: 7.62 },
        clockRuns: false,
        calls,
      }),
    );
    for (let n = 0; n < 3000 && !t.result; n++) {
      t.step([]);
      // (a jump shot out of his hands: a layup or a dunk comes down at the rim)
      if (
        t.st.shot &&
        t.st.ball.state === 'shot' &&
        t.st.ball.flight &&
        (t.st.shot.kind === 'mid' || t.st.shot.kind === 'three') &&
        t.missDown()
      ) {
        g = t;
        break;
      }
    }
  }
  assert.ok(g, 'a shot up');
  const gs = g.st,
    shooting = gs.possession,
    gd = g.team(g.other(shooting)).find((o) => {
      const mark = AI.manOf(g, o);
      return mark?.team === shooting && mark.slot !== gs.shot.by;
    }),
    gm = AI.manOf(g, gd),
    [mx, mz] = g.missDown(),
    [grx] = g.rim(shooting),
    // (his man 2.5 m out from where it comes down, toward half court; him a body's width
    // nearer it, both facing it)
    ux = -Math.sign(grx),
    face = Math.atan2(0, -ux),
    place = () => {
      Object.assign(gm, {
        x: mx + ux * 2.5,
        z: mz,
        vx: 0,
        vz: 0,
        y: 0,
        vy: 0,
        facing: face,
        want: [0, 0],
        ask: [0, 0],
        run: null,
        toward: null,
      });
    };
  Object.assign(gd, {
    x: mx + ux * (2.5 - gd.radius - gm.radius),
    z: mz,
    vx: 0,
    vz: 0,
    y: 0,
    vy: 0,
    facing: face,
    move: 'idle',
    cursor: 0,
    since: gs.tick,
    want: [0, 0],
    ask: [0, 0],
    run: null,
    toward: null,
    rise: null,
    onShot: null,
  });
  gs.shot.picks = {};
  gs.shot.rounds = [];
  // Give this staged matchup a clear winner so a change to the shot tick cannot flip the roll.
  gm.skill = { ...gm.skill, oreb: 20 };
  gd.skill = { ...gd.skill, dreb: 99 };
  assert.equal(AI.getsRound(g, gm, gd), false, 'the crasher cannot get around this seal');
  gm.job = { act: { do: 'crash' }, at: gs.tick, to: null, set: -1, done: false };
  // (everyone else far up the floor: his man the only one going to it, the shooter too)
  for (const o of gs.players)
    if (o !== gd && o !== gm && o.slot !== gs.ball.holder)
      Object.assign(o, {
        x: -Math.sign(grx) * 12,
        vx: 0,
        vz: 0,
        want: [0, 0],
        ask: [0, 0],
        run: null,
        toward: null,
      });
  g.forget();
  const gthink = AI.player;
  AI.player = (x, p, ...r) => (p === gm ? undefined : gthink(x, p, ...r));
  let seen = 0;
  try {
    for (let n = 0; n < 30 && gs.shot && !seen; n++) {
      place();
      g.step([]);
      if (gd.move !== 'box-out' || gd.partner !== gm.slot) continue;
      const at = g.missDown() ?? [mx, mz],
        mine = Math.hypot(gd.x - at[0], gd.z - at[1]),
        his = Math.hypot(gm.x - at[0], gm.z - at[1]);
      seen++;
      assert.ok(mine < his, `boxing out from the far side (${mine} vs ${his})`);
    }
  } finally {
    AI.player = gthink;
  }
  assert.ok(seen > 0, `he boxed out (last action: ${gd.boardWhy ?? 'none'})`);
});

test('loop 16: the ball kicked out of a rotation leaves the rotator on his new man (the X-out)', () => {
  const e = staged('fix-xout', (k) => holding(k) && !k.st.poss.early);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    defense = e.team(e.other(h.team)),
    helper = defense.find((d) => d.mark >= 0 && d.mark !== h.slot),
    rotator = defense.find((d) => d !== helper && d.mark >= 0 && d.mark !== h.slot),
    left = helper.mark,
    own = rotator.mark;
  // (the one rotation: a man already rotated in the staged moment is a second X-out of its own)
  advanceDefense(e, s.teamDefense);
  for (const d of defense) d.cover = -1;
  Object.assign(s.teamDefense, { helper: helper.slot, rotator: rotator.slot });
  s.helping = { [helper.slot]: s.tick };
  s.helpAt = s.tick;
  helper.cover = own;
  rotator.cover = left;
  s.passer = h.slot;
  s.receiver = left;
  Object.assign(s.ball, { state: 'pass', holder: -1, controller: -1 });
  advanceDefense(e, s.teamDefense);
  assert.equal(rotator.mark, left, 'he stays with the man he rotated to');
  assert.equal(helper.mark, own, 'the helper takes the man he left');
  assert.equal(rotator.cover, -1);
});

test('loop 16: a pass thrown for a drive is caught to drive, not to shoot', () => {
  const e = staged('fix-catchdrive', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    // (a man of his standing on his spot: set to catch and shoot)
    o = mates(e, h)[0];
  Object.assign(o, { vx: 0, vz: 0, want: [0, 0] });
  assert.ok(e.setBy(o, 'catch-shoot'), 'a man set to catch and shoot');
  const cd = e.catchDrive;
  try {
    // (his drive off this catch, read now)
    e.catchDrive = () => 10;
    e.forget();
    assert.equal(e.catchFor(o), 'catch', 'his drive off the catch beats the jumper');
  } finally {
    e.catchDrive = cd;
    e.forget();
  }
});

test('sag: an off-ball defender takes the textbook spot, never more than a step off a shooter by his own rating', () => {
  // (over a few stretches: one can end on an early shot before anyone takes a spot)
  const BACK = [0.4, 1, 1.8, 2.8, 4],
    BALL = [0, 0.6, 1.2];
  let took = 0,
    help = 0,
    // (a man of theirs off the ball across the floor from it, both off its middle, `MIDDLE`:
    // the help side; with the ball in the middle of the floor there is none)
    chances = 0;
  const side = (z) => (Math.abs(z) < AI.MIDDLE ? 0 : Math.sign(z));
  for (let i = 0; i < 4 && (took < 20 || !chances); i++) {
    const e = staged('fix-sagstep' + (i || ''), holding);
    if (!e) continue;
    const s = e.st;
    for (let n = 0; n < 900 && !e.result; n++) {
      e.step([]);
      const h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null;
      if (!h || s.phase !== 'live') continue;
      for (const p of e.team(e.other(h.team))) {
        const g = p.sag,
          m = g && g.at === s.tick ? s.players[g.man] : null;
        if (!m || m === h || m.team !== h.team) continue;
        took++;
        // never deeper than his man's shot lets him: a step off a shooter (his own rating,
        // `shooter`), help side too; off a man who isn't, as deep as the help side
        const cap = AI.shooter(m) ? BACK[1] : BACK[4];
        assert.ok(
          g.back <= cap + 1e-9,
          `tick ${s.tick}: ${g.back} m off a ${m.skill.three} shooter`,
        );
        assert.ok(BALL.includes(g.ball));
        if (g.back > BACK[1]) help++;
        if (
          !AI.shooter(m) &&
          side(m.z) * side(h.z) < 0 &&
          Math.hypot(m.x - h.x, m.z - h.z) >= 7 &&
          s.players.every((o) => o.team !== m.team || !o.controlled)
        )
          chances++;
      }
    }
  }
  assert.ok(took > 0, 'somebody took his spot');
  // (and off a man who isn't a shooter, two passes away on the help side, he sits deep: put
  // there, as the stretches above may never have one)
  if (!chances || !help) {
    const { e, h } = laneStage('fix-sag-help');
    const m = e.team(h.team).find((o) => o !== h),
      d = e.team(e.other(h.team))[0];
    m.skill = { ...m.skill, three: 0 };
    assert.ok(!AI.shooter(m));
    Object.assign(h, { x: -11, z: 6.5 });
    Object.assign(m, { x: -3, z: -4 });
    const { pick } = AI.offPick(e, d, m, 'standard', {
      h,
      ball: { x: h.x, z: h.z },
      sag: { man: m.slot, back: 1, ball: 1.2 },
    });
    assert.ok(pick[0] > BACK[1], `somebody sat deep in the help side: ${pick}`);
  }
});

test('loop 16: a miss got back is a new floor, not the men open now', () => {
  const e = staged('fix-boardfresh', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  withLooks(
    e,
    (o) => (o.team === h.team ? 5 : undefined),
    () =>
      assert.ok(
        e.boardFresh(h.team) < 2,
        'the open men now are gone once the ball is off the iron',
      ),
  );
});

test('loop 16: a push is worth at least the trip it plays on', () => {
  const e = staged('fix-push', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  withLooks(
    e,
    (o) => (o.team === h.team ? -5 : undefined),
    () => assert.ok(AI.breakWorth(e, h) >= e.carryOn() - 1e-9),
  );
});

test('loop 16: no pass is thrown harder than an arm throws it, and a long one goes as an outlet', () => {
  // (a man with the ball in his hands near half court, a mate at the far corner of the front
  // court: about 20 m, past what a chest pass carries)
  const far = (e, h = e.st.players[e.st.ball.holder], m = mates(e, h)[0]) => {
    const [rx] = e.rim(h.team),
      sx = Math.sign(rx);
    const stopped = { vx: 0, vz: 0, want: [0, 0], ask: [0, 0], run: null, toward: null };
    Object.assign(h, stopped, { x: sx * 0.8, z: -6.5, facing: Math.atan2(13, sx * 12) });
    Object.assign(m, stopped, { x: sx * 12.8, z: 6.5 });
    atChest(e);
    e.forget();
    return [h, m];
  };
  const e = staged('fix-arm', holding);
  assert.ok(e);
  const [h, m] = far(e),
    ways = e.passWays(h, m).map((w) => w.move);
  for (const k of ['chest-pass', 'no-look-pass', 'bounce-pass', 'lob-pass'])
    assert.ok(!ways.includes(k), `no ${k} that far: ${ways}`);
  assert.ok(ways.includes('outlet-pass'), `the outlet gets there: ${ways}`);
  // thrown, each as hard as his arm throws it: the outlet gets there on a line, a chest pass
  // a person throws that far comes up short of him
  const thrown = (move) => {
    // (holding it set: no throw of his own already on its way out of his hands)
    const t = staged('fix-arm', setHolding),
      s = t.st;
    const [p, o] = far(t);
    // (a person's man: nobody else's choice of pass for him while he winds up this one)
    p.controlled = true;
    let thrown = false;
    // (once he is free to throw it)
    for (let n = 0; n < 60 && !thrown; n++) {
      far(t, p, o);
      thrown = t.pass(p, o, move);
      if (!thrown) t.step([]);
    }
    assert.ok(thrown, move);
    for (let n = 0; n < 60 && s.ball.state !== 'pass'; n++) {
      far(t, p, o);
      t.step([]);
    }
    assert.equal(s.ball.state, 'pass', move);
    const f = s.ball.flight,
      g = f.gravity,
      [vx, vy, vz] = f.v,
      v = Math.hypot(vx, vy, vz);
    return { v, up: f.from[1] + (vy * vy) / (2 * g), air: (f.arrive - f.start) / 60 };
  };
  const out = thrown('outlet-pass'),
    chest = thrown('chest-pass');
  assert.ok(out.v < 24 && out.up < 6 && out.air < 2, `outlet ${JSON.stringify(out)}`);
  assert.ok(chest.v < out.v && chest.v < 13.5, `chest ${JSON.stringify(chest)}`);
});

test('loop 16: a man a long pass is thrown over turns and runs under it, never a backpedal', () => {
  // (a man with the ball near half court, a mate running away from him up the floor: the pass
  // leads him, so he goes to it with his back to the ball)
  const e = staged('fix-under', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0],
    [rx] = e.rim(h.team),
    sx = Math.sign(rx),
    place = () => {
      // (on his feet with it, whatever the stretch had him in: a throw of his own to another man
      // would be on its way instead)
      Object.assign(h, {
        move: 'idle',
        cursor: 0,
        since: s.tick,
        x: sx * 0.8,
        z: -2,
        vx: 0,
        vz: 0,
        facing: sx > 0 ? 0 : Math.PI,
      });
      // (well up the floor and on his way: a pass that has to lead him a long way)
      Object.assign(m, {
        x: sx * 7,
        z: -2,
        vx: sx * 6,
        vz: 0,
        want: [sx * 6, 0],
        ask: [sx * 6, 0],
        turnIn: 0,
        toward: null,
        facing: sx > 0 ? Math.PI : 0,
      });
      // (everyone else back down the floor, out of its way)
      for (const o of s.players)
        if (o !== h && o !== m)
          Object.assign(o, { x: -sx * 10, z: (o.slot - 5) * 1.2, vx: 0, vz: 0, want: [0, 0] });
      // (and seen where they are put, not where the stretch's trails last had them)
    };
  let thrown = false;
  for (let n = 0; n < 60 && !thrown; n++) {
    place();
    thrown = e.pass(h, m, 'outlet-pass');
    if (!thrown) e.step([]);
  }
  assert.ok(thrown, 'the outlet');
  // (its windup, hoops.ts outlet-pass: him still on his way up the floor as it leaves the hand)
  for (let n = 0; n < 60 && s.ball.state !== 'pass'; n++) {
    Object.assign(m, { vx: sx * 6, vz: 0, want: [sx * 6, 0], ask: [sx * 6, 0], toward: null });
    e.step([]);
  }
  assert.equal(s.ball.state, 'pass');
  // (off his hand: from here everyone is seen as the floor shows him)
  // while it is well up in the air he runs to it, not backward
  let back = 0,
    seen = 0;
  for (let n = 0; n < 30 && s.ball.state === 'pass' && s.ball.flight; n++) {
    e.step([]);
    // (until he has only the time to turn back to it for the catch)
    if ((s.ball.flight?.arrive ?? 0) - s.tick < 24) break;
    seen++;
    if (m.move === 'backpedal') back++;
  }
  assert.ok(seen > 0, 'a pass that hangs long enough to run under');
  assert.ok(back < seen / 2, `backpedaled ${back} of ${seen} ticks`);
});

test('loop 16: a three goes up off a tighter release than his touch alone gives', () => {
  // (the same shot from the same spot, read as a three and as a two off the same rating: the
  // three is his grooved shot; open off the catch a 65 shooter makes about three in ten from the
  // line and an 80 a bit over four, as college shooters do, never the two in ten and a third the
  // release alone gave them)
  const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    sk = (v) => new Proxy({}, { get: () => v }),
    y = 2.55,
    d = 6.9,
    at = (v, kind) =>
      O.shotChance(
        { skill: sk(v), height: 1.98 },
        {
          kind,
          from: [-d, y, 0],
          rim: [0, 0],
          arc: HB.arcOf(3, y, d),
          loft: 3,
          bank: false,
          body: 0,
          contest: 0,
          by: null,
          on: 0,
          offDribble: false,
          off: 0,
          knock: 0,
          steady: 1,
          move: 'jumper',
        },
      );
  for (const v of [65, 75, 85, 95]) {
    const three = at(v, 'three'),
      two = at(v, 'mid');
    assert.ok(three > two + 0.05, `${v}: three ${three}, as a two ${two}`);
  }
  const line = (v) => {
    const sk2 = { skill: sk(v), height: 1.98 },
      dd = 7.0;
    return O.shotChance(sk2, {
      kind: 'three',
      from: [-dd, 2.4, 0],
      rim: [0, 0],
      arc: HB.arcOf(3, 2.4, dd),
      loft: 3,
      bank: false,
      body: 0,
      contest: 0,
      by: null,
      on: 0,
      offDribble: false,
      off: 0,
      knock: 0,
      steady: 1,
      move: 'jumper',
    });
  };
  assert.ok(line(65) > 0.26 && line(65) < 0.33, `a 65 open from the line: ${line(65)}`);
  assert.ok(line(80) > 0.38 && line(80) < 0.48, `an 80 open from the line: ${line(80)}`);
});

test('loop 16: a drive stopped short reads the trip on from a new floor, not the man open now', () => {
  // (the drive as a teammate reads it, stopped by the man in front of him: what the trip goes on
  // to from there is the same whoever is open on the floor now)
  const e = staged('fix-stopped', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    others = mates(e, h),
    d = e.nearestFoe(h),
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z),
    x = h.x + ((rx - h.x) / l) * 2,
    z = h.z + ((rz - h.z) / l) * 2;
  const read = (open) =>
    withLooks(
      e,
      (o) => (o === others[0] ? open : others.includes(o) ? -0.5 : undefined),
      () => e.seeing(others[1], () => e.stopped(h, d, x, z)),
    );
  const shut = read(-0.5),
    open = read(3);
  assert.ok(Math.abs(open - shut) < 1e-9, `open man now ${open}, nobody open ${shut}`);
});

test('loop 16: a dribbler with a man up in front of him protects it, his body where it will be between them', () => {
  const e = staged(
    'fix-protect',
    (x) =>
      x.st.phase === 'live' &&
      x.st.ball.state === 'dribble' &&
      x.st.ball.controller >= 0 &&
      x.inFront(x.st.possession, x.st.players[x.st.ball.controller].x),
  );
  assert.ok(e, 'a man dribbling in the front court');
  const s = e.st,
    b = s.ball,
    h = s.players[b.controller],
    foes = e.team(e.other(h.team)),
    d = foes.reduce((a, o) =>
      Math.hypot(o.x - h.x, o.z - h.z) < Math.hypot(a.x - h.x, a.z - h.z) ? o : a,
    ),
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z),
    ux = (rx - h.x) / l,
    uz = (rz - h.z) / l,
    hand = h.dribble.hand;
  // the other eight well away, out of the play
  const rest = s.players
    .filter((o) => o !== h && o !== d)
    .map((o, i) => [
      o,
      h.x - ux * 9 + (i - 3.5) * uz * 1.5,
      h.z - uz * 9 - (i - 3.5) * ux * 1.5,
      0,
      0,
    ]);
  const keep = { facing: h.facing, want: h.want, toward: h.toward, ball: [b.x, b.y, b.z] };
  try {
    // standing (the man in front can't run through him to the far hip), and on the move across
    // him with the man in front sliding with him (his body is where his legs have him when the
    // bounce gets there, not where he stands now)
    for (const v of [0, 1.6]) {
      const vx = -uz * v,
        vz = ux * v;
      const got = asIfAll(
        e,
        [[h, h.x, h.z, vx, vz], [d, h.x + ux * 0.9, h.z + uz * 0.9, vx, vz], ...rest],
        () => {
          h.facing = Math.atan2(uz, ux);
          h.want = [vx, vz];
          h.toward = null;
          d.facing = Math.atan2(-uz, -ux);
          const [x, y, z] = e.handTop(h, h.x, h.z, hand);
          [b.x, b.y, b.z] = [x, y, z];
          return e.pushHow(h, hand, false);
        },
      );
      assert.equal(
        got.guard,
        true,
        `at ${v} m/s: the protecting dribble with a man 0.9 m in front`,
      );
    }
  } finally {
    h.facing = keep.facing;
    h.want = keep.want;
    h.toward = keep.toward;
    [b.x, b.y, b.z] = keep.ball;
  }
});

test('the dribble hand is given: away from the man on him within two metres, pounded low within his reach, nothing worked out', () => {
  const e = staged(
    'fix-protect-by',
    (x) =>
      x.st.phase === 'live' &&
      x.st.ball.state === 'dribble' &&
      x.st.ball.controller >= 0 &&
      x.inFront(x.st.possession, x.st.players[x.st.ball.controller].x),
  );
  assert.ok(e, 'a man dribbling in the front court');
  const s = e.st,
    h = s.players[s.ball.controller],
    d = e.team(e.other(h.team)).find((o) => e.guards(o, h)) ?? e.team(e.other(h.team))[0],
    [rx, , rz] = e.handTop(h, h.x, h.z, 'right'),
    l = Math.hypot(rx - h.x, rz - h.z),
    ux = (rx - h.x) / l,
    uz = (rz - h.z) / l,
    rest = s.players
      .filter((o) => o !== h && o !== d)
      .map((o, i) => [o, h.x - ux * 9 + i * 0.01, h.z - uz * 9 + (i - 3.5) * 1.5, 0, 0]),
    keep = { facing: h.facing, move: h.move },
    at = (off, now) =>
      asIfAll(e, [[h, h.x, h.z, 0, 0], [d, h.x + ux * off, h.z + uz * off, 0, 0], ...rest], () => {
        h.move = 'idle';
        return e.pushHow(h, now, false);
      });
  try {
    // (on his right-hand side: the left hand, out in front past his reach, low within it)
    const reach = h.radius + d.radius + d.arm;
    assert.deepEqual(at(reach + 0.3, 'right'), { hand: 'left', guard: false });
    assert.deepEqual(at(reach - 0.2, 'right'), { hand: 'left', guard: true });
    // (nobody within two metres: the hand he has)
    assert.deepEqual(at(3, 'right'), { hand: 'right', guard: false });
    assert.deepEqual(at(3, 'left'), { hand: 'left', guard: false });
  } finally {
    Object.assign(h, keep);
  }
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.ok(!/bounceWays|safestWay|onBallAt|bounceLooks/.test(src), 'no bounce worked out');
});

test('loop 16: a layup is never near sure for its range alone, the finisher tells, and cover costs it', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    rated = (v) => ({ skill: new Proxy({}, { get: () => v }), height: 1.98 }),
    // a layup a stride out, off the glass or not, whichever goes in more for him: standing, or
    // on the run off the dribble at `body` m/s
    lay = (v, contest, body = 0) =>
      Math.max(
        ...[false, true].map((bank) =>
          O.shotChance(rated(v), {
            kind: 'rim',
            from: [-1.5, 2.6, 0],
            rim: [0, 0],
            arc: HB.arcOf(0, 2.6, 1.5),
            loft: 0,
            bank,
            body,
            contest,
            by: null,
            on: 0,
            offDribble: body > 0,
            off: 0,
            knock: 0,
            steady: 1,
            move: 'layup',
          }),
        ),
      );
  const open = lay(65, 0),
    covered = lay(65, 1),
    run = lay(65, 0, 4);
  assert.ok(open > 0.75 && open < 0.92, `an average finisher open: ${open.toFixed(2)}`);
  // (an open break's layup off the dribble at a run: the move is made to be taken on the run)
  assert.ok(
    run > 0.65 && run < open,
    `on the run ${run.toFixed(2)} against standing ${open.toFixed(2)}`,
  );
  assert.ok(
    covered < open - 0.15,
    `fully covered ${covered.toFixed(2)} against open ${open.toFixed(2)}`,
  );
  assert.ok(
    lay(85, 0) > open + 0.05 && lay(45, 0) < open - 0.1,
    'the finish rating tells at the rim',
  );
});

test('loop 16: a three from the line costs a shooter little past his touch, a shot from well past it much more', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    shooter = { skill: new Proxy({}, { get: () => 74 }), height: 1.98 },
    // a set, open jump shot from `d` out, let go at the top of his jump
    jumper = (d) =>
      O.shotChance(shooter, {
        kind: d > 6.75 ? 'three' : 'mid',
        from: [-d, 2.7, 0],
        rim: [0, 0],
        arc: HB.arcOf(3, 2.7, d),
        loft: 3,
        bank: false,
        body: 0,
        contest: 0,
        by: null,
        on: 0,
        offDribble: false,
        off: 0,
        knock: 0,
        steady: 1,
        move: d > 6.75 ? 'three' : 'jumper',
      });
  const mid = jumper(5.5),
    line = jumper(6.8),
    deep = jumper(11);
  // (inside his range the push asks little of him: a line three is the mid-range jumper's line
  // carried further, not a heave)
  assert.ok(
    line > 0.75 * mid,
    `line three ${line.toFixed(2)} against a 5.5 m jumper ${mid.toFixed(2)}`,
  );
  assert.ok(deep < 0.6 * line, `11 m ${deep.toFixed(2)} against the line ${line.toFixed(2)}`);
});

test("loop 16: a jump at a shot loads before it leaves the floor, as a shooter's does", () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    M = H.HOOPS_MOVES,
    shooter = Math.min(M.jumper.markers.leave, M.three.markers.leave);
  for (const k of ['contest', 'block', 'block-chase'])
    assert.ok(
      M[k].markers.leave >= shooter,
      `${k} leaves at ${M[k].markers.leave}, a jumper at ${shooter}`,
    );
});

test('loop 16: the protecting dribble is pounded, back in his hand far sooner than a float', () => {
  const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    low = 0.6 - 0.12,
    pounded = HB.dribbleOf(low, 1, true).period / 60,
    float = HB.dribbleOf(low, 1).period / 60;
  assert.ok(pounded <= 0.27, `pounded ${pounded.toFixed(2)} s`);
  assert.ok(pounded < 0.7 * float, `pounded ${pounded.toFixed(2)} s against ${float.toFixed(2)} s`);
});

test('loop 16: a fadeaway falls off his line: it goes in less than a pull-up from the same spot', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    shooter = { skill: new Proxy({}, { get: () => 75 }), height: 1.98 },
    at = (move) =>
      O.shotChance(shooter, {
        kind: 'mid',
        from: [-4.5, 2.8, 0],
        rim: [0, 0],
        arc: HB.arcOf(3, 2.8, 4.5),
        loft: 3,
        bank: false,
        body: 1,
        contest: 0,
        by: null,
        on: 0,
        offDribble: true,
        off: 0,
        knock: 0,
        steady: 1,
        move,
      });
  assert.ok(
    at('fadeaway') < at('pull-up') - 0.03,
    `fadeaway ${at('fadeaway').toFixed(2)}, pull-up ${at('pull-up').toFixed(2)}`,
  );
});

test('loop 16: one hand never rips a ball an equal man holds in both of his', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    e = new HE.HoopsLive();
  e.start(S.sampleStretch('fix-rip'));
  const s = e.st,
    h = s.players.find((p) => p.team === 'Home'),
    d = { ...s.players.find((p) => p.team === 'Away'), power: h.power, kg: h.kg, balance: 1 };
  h.balance = 1;
  // (his hand onto the ball, square: all a strip can do with it is knock it loose; tied up, the
  // man with both hands on it keeps it)
  const swipe = e.swipeOf(d, h, 1, 0),
    grip = e.gripOf(h, false),
    loss = e.reachLoss(d, h, 1, false, 1, 0),
    strip = O.stripChance(d, 0.12, swipe, grip);
  assert.ok(
    Math.abs(loss - strip) < 1e-9,
    `lost ${loss.toFixed(3)} against the strip alone ${strip.toFixed(3)}`,
  );
});

test('loop 16: a passer reads the hands a man already has up in front of him as on his pass', () => {
  const e = staged('fix-hands-up', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  // (at his chest: a man holding it up over his head off a board has only an overhead throw)
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h),
    d = e.team(e.other(h.team))[0],
    // (the pass across the floor, the man in front a metre off him on its line, the rest away)
    rest = s.players
      .filter((o) => o !== h && o !== m && o !== d)
      .map((o, i) => [o, h.x - 8, h.z + (i - 3.5) * 1.5, 0, 0]),
    keep = { move: d.move, cursor: d.cursor, since: d.since, facing: d.facing };
  try {
    const risk = (move) =>
      asIfAll(
        e,
        // (across the middle of the floor, both men inside the lines)
        [[h, h.x, -3, 0, 0], [m, h.x, 3, 0, 0], [d, h.x, -2, 0, 0], ...rest],
        () => {
          h.facing = Math.PI / 2;
          d.facing = -Math.PI / 2;
          d.move = move;
          d.cursor = 0;
          d.since = s.tick;
          const w = e.throwWay(h, m, 'chest-pass');
          return w ? w.risk : NaN;
        },
      );
    const up = risk('hands-up');
    assert.ok(up > 0.5, `a chest pass into his raised hands: risk ${up.toFixed(2)}`);
  } finally {
    Object.assign(d, keep);
  }
});

test('a pass at a man turned away from it is caught as one he faces: he turns as he takes it', () => {
  const e = staged('fix-turned', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h),
    rest = s.players
      .filter((o) => o !== h && o !== m)
      .map((o, i) => [o, h.x - 8, h.z + (i - 3.5) * 1.5, 0, 0]),
    keep = m.facing;
  try {
    // (a teammate a stride and a half off, facing him or with his back to him, setting a screen)
    const risk = (facing) =>
      asIfAll(e, [[h, h.x, h.z, 0, 0], [m, h.x, h.z + 1.5, 0, 0], ...rest], () => {
        h.facing = Math.PI / 2;
        m.facing = facing;
        const w = e.throwWay(h, m, 'chest-pass');
        return w ? w.risk : NaN;
      });
    const facing = risk(-Math.PI / 2),
      back = risk(Math.PI / 2);
    assert.ok(
      Math.abs(back - facing) < 1e-9,
      `his back to it ${back.toFixed(2)}, facing it ${facing.toFixed(2)}`,
    );
  } finally {
    m.facing = keep;
  }
});

test('loop 16: a shot misses long or short about twice as far as to the side, never a metre short as often', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    shooter = { skill: new Proxy({}, { get: () => 74 }), height: 1.98 },
    // an open jump shot from `d` out, at the top of his jump
    rel = (d, move, offDribble) =>
      O.shotRelease(shooter, {
        kind: d > 6.75 ? 'three' : 'mid',
        from: [-d, 2.7, 0],
        rim: [0, 0],
        arc: HB.arcOf(3, 2.7, d),
        loft: 3,
        bank: false,
        body: 0,
        contest: 0,
        by: null,
        on: 0,
        offDribble,
        off: 0,
        knock: 0,
        steady: 1,
        move,
      });
  for (const [d, move, od] of [
    [5, 'jumper', false],
    [6.9, 'three', false],
    [7.5, 'three', true],
    [8.2, 'three', false],
  ]) {
    const r = rel(d, move, od),
      ratio = r.long / r.wide;
    assert.ok(
      ratio > 1.3 && ratio < 3,
      `${d} m ${move}: long ${r.long.toFixed(2)} wide ${r.wide.toFixed(2)}`,
    );
    // a ball let go a metre short of the middle of the ring: rare from his range
    assert.ok(
      1 / r.long > 2.7,
      `${d} m ${move}: a metre short is ${(1 / r.long).toFixed(1)} spreads out`,
    );
  }
});

test("loop 16: a passer reads a pass over a man's shoulders as off his head, as it comes off it in play", () => {
  const e = staged('fix-head', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h),
    d = e.team(e.other(h.team))[0],
    rest = s.players
      .filter((o) => o !== h && o !== m && o !== d)
      .map((o, i) => [o, h.x - 8, h.z + (i - 3.5) * 1.5, 0, 0]),
    keep = {
      move: d.move,
      cursor: d.cursor,
      since: d.since,
      facing: d.facing,
      height: d.height,
      want: d.want,
      toward: d.toward,
      mark: d.mark,
      cover: d.cover,
    },
    mine = { move: m.move, cursor: m.cursor, height: m.height, want: m.want, toward: m.toward },
    his = { move: h.move, cursor: h.cursor, height: h.height, want: h.want, toward: h.toward };
  try {
    // (a tall man standing square in front of him, no hands up: an overhead pass goes out at his
    // head; the passer set with it in his hands and no taller than the man it goes to, so it is
    // thrown at his head and not over it, nobody walking on from where the stretch had him)
    const risk = (gap) =>
      asIfAll(
        e,
        // (across the middle of the floor, both men inside the lines)
        [[h, h.x, -3, 0, 0], [m, h.x, 3, 0, 0], [d, h.x, gap - 3, 0, 0], ...rest],
        () => {
          h.move = 'triple-threat';
          h.cursor = 0;
          h.height = 1.9;
          m.height = 1.9;
          // (standing: no spot any of them is steering to, `toward`)
          for (const p of [h, m, d]) {
            p.want = [0, 0];
            p.toward = null;
          }
          e.forget();
          h.facing = Math.PI / 2;
          d.facing = -Math.PI / 2;
          d.move = 'idle';
          d.cursor = 0;
          d.since = s.tick;
          d.height = 2.2;
          // (on nobody: he stands where he is through the windup as the play has him, never
          // stepping to a guarding spot off the passer or off a man of his own, flightPlan)
          d.mark = -1;
          d.cover = -1;
          // (the man it goes to free to take it, in no move he has to finish first)
          m.move = 'idle';
          m.cursor = 0;
          const w = e.throwWay(h, m, 'overhead-pass');
          return w ? w.risk : NaN;
        },
      );
    const head = risk(0.7);
    assert.ok(
      head > 0.5,
      `an overhead pass into his head: risk ${head.toFixed(2)} read ${JSON.stringify(
        e.laneSeen.at(-1)?.men.find((r) => r[0] === d.slot),
      )} flown ${JSON.stringify(e.laneSeen.at(-1)?.release)} y ${e.laneSeen.at(-1)?.flown.y(0)} head ${d.height} ${JSON.stringify([d.x, d.z])}`,
    );
  } finally {
    Object.assign(d, keep);
    Object.assign(m, mine);
    Object.assign(h, his);
    e.forget();
  }
});

test('loop 16: a shooter fouled with the ball still in his hands goes to the line, no violation after the whistle', () => {
  const e = staged('fix-fouled-up', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0];
  // (fouled going up, the ball not yet out of his hands, and the shot clock out under him)
  s.shot = {
    by: h.slot,
    points: 2,
    make: false,
    blocked: false,
    contestedBy: d.slot,
    swiped: [],
    boxed: [],
    assist: -1,
    rim: false,
    iron: false,
    apex: -1,
    foul: d.slot,
    knock: 0,
    tried: null,
    booked: false,
    landed: false,
    up: true,
    spots: [],
    down: -1,
    void: false,
  };
  s.shotClock = 0;
  const before = e.events.length;
  e.rules();
  const after = e.events.slice(before);
  assert.ok(
    !after.some((v) => v.t === 'turnover'),
    `no turnover: ${JSON.stringify(after.map((v) => v.t))}`,
  );
  assert.equal(s.next?.restart, 'free-throw', 'his free throws');
  // (nor a travel as he lands with it, nor a tie-up on it)
  for (const call of [(x, hh) => x.violation(hh, 'travel'), (x, hh, dd) => x.heldBall(hh, dd)]) {
    const e2 = staged('fix-fouled-up', holding),
      s2 = e2.st,
      h2 = s2.players[s2.ball.holder],
      d2 = e2.team(e2.other(h2.team))[0];
    s2.shot = { ...s.shot, by: h2.slot, foul: d2.slot, contestedBy: d2.slot };
    const at = e2.events.length;
    call(e2, h2, d2);
    assert.ok(
      !e2.events.slice(at).some((v) => v.t === 'turnover'),
      'no turnover after the whistle',
    );
    assert.equal(s2.next?.restart, 'free-throw', 'his free throws');
  }
});

test('loop 16: with the shot clock all but out, playing on is a pass now', () => {
  const e = staged('fix-late-clock', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    clock = s.shotClock,
    had = { controller: s.ball.controller, state: s.ball.state, picked: h.picked };
  try {
    // (in his hands, his dribble still his: only the clock makes the next touch the last)
    Object.assign(s.ball, { controller: h.slot, state: 'held' });
    h.picked = false;
    // (the clock run down until it leaves no time for a pass and the shot off the catch)
    while (s.shotClock > 1 && !e.lastTouch(h)) {
      s.shotClock--;
      e.forget();
    }
    const passes = Math.max(...mates(e, h).map((o) => e.passValue(h, o)));
    assert.equal(e.carryOn(), passes, `playing on is his best pass now (${s.shotClock} ticks)`);
    assert.ok(e.lastTouch(h), 'no touch after the next');
    s.shotClock = clock;
    e.forget();
    assert.ok(!e.lastTouch(h), 'a full shot clock has touches to come');
  } finally {
    s.shotClock = clock;
    Object.assign(s.ball, { controller: had.controller, state: had.state });
    h.picked = had.picked;
    e.forget();
  }
});
test('loop 16: a dribbler headed for a line at speed is steered to stop inside it, never carried over', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    e = staged('fix-line', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    side = H.COURT.h / 2;
  // (a metre and a half off the sideline, going for it at 3 m/s on his way along it, sent to a
  // spot on the line further on)
  h.z = side - 1.5;
  h.vz = 3;
  h.vx = 3 * Math.sign(-h.x || 1);
  let most = -Infinity;
  for (let i = 0; i < 60; i++) {
    e.dribbleTo(h, h.x + 10 * Math.sign(h.vx), side, h.top);
    most = Math.max(most, h.z + h.radius);
  }
  assert.ok(most <= side, `his body reached ${most.toFixed(2)} m, the line at ${side.toFixed(2)}`);
});

test('loop 16: a bounce pass comes up into his hands where he will be, never at his feet', () => {
  const e = staged('fix-feet', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h),
    // (nobody else anywhere near: the man it is thrown to alone)
    rest = s.players
      .filter((o) => o !== h && o !== m)
      .map((o, i) => [o, h.x - 9, h.z + (i - 4) * 1.5, 0, 0]);
  // (across the middle of the floor, the man it goes to standing or coming at him: the throw is
  // aimed down to come up off the floor into his hands where he will be; one he sees coming
  // into his legs would be his hands at it down there, as far off them as it is, `passHands`)
  let lane = NaN;
  for (const v of [0, 3, 6])
    for (const gap of [1.3, 3, 5]) {
      const was = { move: m.move, cursor: m.cursor, pushOff: m.pushOff, cutTo: m.cutTo };
      const risk = asIfAll(e, [[h, h.x, -3, 0, 0], [m, h.x, gap - 3, 0, -v], ...rest], () => {
        h.facing = Math.PI / 2;
        m.facing = -Math.PI / 2;
        m.want = [0, -v];
        // (on the floor, no cut of his before it pushing him anywhere: the read carries his legs
        // on as they go, `carried`)
        m.pushOff = 0;
        m.cutTo = null;
        // (free to take it: in no move of his own he has to finish first)
        m.move = v ? 'run' : 'idle';
        m.cursor = 0;
        // (one coming so fast from so near that he is past the passer by the time it gets to
        // him is a hand-off, never a throw: not read here)
        const meet = e.meetOf(h.x, -3, m, 'bounce-pass', h, e.windupOf(h, m, 'bounce-pass'));
        if (meet.at[1] <= -3) return undefined;
        const w = e.throwWay(h, m, 'bounce-pass');
        // (how much of it is a hand or a body in its way, the rest his own hands at it)
        lane = w ? e.laneOf(h, m, 'bounce-pass', null).hit : NaN;
        return w ? w.risk : NaN;
      });
      Object.assign(m, was);
      // (a man standing, or one from 3 m and more off, is always thrown to)
      if (risk === undefined) {
        assert.ok(v > 0 && gap < 3, `${gap} m, ${v} m/s read`);
        continue;
      }
      assert.ok(
        risk < 0.05,
        `bounce pass ${gap} m, him coming at ${v} m/s: risk ${risk} (in its way ${lane})`,
      );
    }
});

test('loop 16: the pass he would throw is read as he throws it, never on a read beats old', () => {
  const e = staged('fix-eyes-on', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    best = e.bestRead(h),
    most = Math.max(...e.mates(h).map((o) => e.passValue(h, o)));
  assert.equal(best[1], most, 'his read of every pass now');
  assert.ok(!('scan' in h), 'no read of a pass kept on him');
});

test('the man with the ball reads every teammate afresh on each look: nobody left out to save time', () => {
  const e = staged('fix-scan-one', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    them = e.mates(h),
    pv = e.passValue;
  let read = 0;
  e.passValue = function (...x) {
    if (x[0] === h) read++;
    return pv.apply(this, x);
  };
  try {
    assert.equal(e.passesSeen(h, them).length, them.length);
    assert.equal(read, them.length, `${read} read afresh`);
    // (a look later, all of them again)
    s.tick++;
    read = 0;
    e.passesSeen(h, them);
    assert.equal(read, them.length, `${read} read afresh`);
  } finally {
    e.passValue = pv;
    s.tick--;
  }
  // (no count of men kept anywhere a read weighs them)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.ok(!/\bSCAN\b|LANE_MATES|nearestBy/.test(src), 'no cap on the men a read weighs');
});

test("loop 16: a bounce pass comes up off the floor into his hands, and one that can't is no way to throw it", () => {
  const K = require(path.resolve(dir, 'live/hoops-run.js'));
  const e = staged('fix-bounce', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0];
  // read: near enough his arm brings it up to him, a long way off none does
  assert.ok(e.bounceFor(h, m, 5), 'a bounce pass 5 m');
  assert.equal(e.bounceFor(h, m, 25), null, 'no bounce pass 25 m');
  // thrown: where it gets to him it is in his catch's reach
  const sx = Math.sign(e.rim(h.team)[0]),
    place = () => {
      Object.assign(h, { x: sx * 3, z: -3, vx: 0, vz: 0, facing: Math.PI / 2 });
      Object.assign(m, { x: sx * 3, z: 2.5, vx: 0, vz: 0, facing: -Math.PI / 2 });
      for (const o of s.players)
        if (o !== h && o !== m) Object.assign(o, { x: -sx * 10, vx: 0, vz: 0 });
    };
  let thrown = false;
  for (let n = 0; n < 60 && !thrown; n++) {
    place();
    thrown = e.pass(h, m, 'bounce-pass');
    if (!thrown) e.step([]);
  }
  assert.ok(thrown, 'thrown');
  for (let n = 0; n < 60 && s.ball.state !== 'pass'; n++) {
    place();
    e.step([]);
  }
  assert.equal(s.ball.state, 'pass');
  // (his catch's reach, 0.7 to 1.8 m for a man of average height: hoops.ts MOVES.catch)
  const [, y] = K.arcAt(s.ball, s.ball.flight.arrive),
    size = m.height / (78 * 0.0254);
  assert.ok(y > 0.7 * size && y < 1.8 * size, `it comes to him at ${y.toFixed(2)} m`);
});

test('loop 16: a pass is read leaving his hands the way he faces as he lets it go', () => {
  const e = staged('fix-release-face', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    was = [h.x, h.z, h.facing];
  try {
    Object.assign(h, { x: 0, z: 0, facing: 0 });
    // (the man off to his left, a quarter turn: a quick throw lets it go before he has turned to him)
    const quick = e.releaseAt(h, 0, 5, 0.05, [0.6, 0], 'chest-pass'),
      slow = e.releaseAt(h, 0, 5, 5, [0.6, 0], 'chest-pass'),
      turned = h.turn * 0.05;
    assert.ok(Math.abs(quick[0] - Math.cos(turned) * 0.6) < 1e-6, `out in front of him ${quick}`);
    assert.ok(Math.abs(slow[0]) < 1e-6 && Math.abs(slow[1] - 0.6) < 1e-6, `turned to him ${slow}`);
  } finally {
    [h.x, h.z, h.facing] = was;
  }
});

test('loop 16: a pass let go into the body of the man on him reads as off him', () => {
  const e = staged('fix-release-body', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0],
    d = e.team(e.other(h.team))[0],
    rest = s.players
      .filter((o) => o !== h && o !== m && o !== d)
      .map((o, i) => [o, h.x - 9, h.z + (i - 4) * 1.5, 0, 0]);
  // (the man on him right where the throw leaves his hands, square to him, standing)
  const risk = asIfAll(
    e,
    // (across the middle of the floor, both men inside the lines)
    [[h, h.x, -3, 0, 0], [m, h.x, 2, 0, 0], [d, h.x, -2.4, 0, 0], ...rest],
    () => {
      h.facing = Math.PI / 2;
      m.facing = -Math.PI / 2;
      d.facing = -Math.PI / 2;
      d.move = 'walk';
      e.forget();
      const w = e.throwWay(h, m, 'chest-pass');
      return w ? w.risk : 1;
    },
  );
  assert.ok(risk > 0.5, `risk ${risk.toFixed(2)}`);
});

test('playtest: a pass lane is read off the throw worked out, no flight flown', () => {
  const e = staged('fix-flown', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0];
  // a chest pass leaves his hands and gets to the catch in its time, rising and falling under
  // gravity between; a bounce pass is on the floor on its way
  const chest = HE.laneFlight(null, 6, 1.3, 1.3, 0.6),
    speed = e.bounceFor(h, m, 6) && HE.bounceChoice(14, 6, 1.3, 1.1),
    bounce = HE.laneFlight(speed, 6, 1.3, 1.1, speed ? speed.plan.air : 0.8);
  assert.ok(Math.abs(chest.y(0) - 1.3) < 1e-9 && Math.abs(chest.y(1) - 1.3) < 1e-9, 'hand to hand');
  assert.ok(chest.y(0.5) > 1.3, 'up over the line between');
  assert.ok(Math.abs(chest.t(1) - 0.6) < 1e-9, 'in its time');
  assert.ok(speed, 'a bounce pass 6 m');
  let low = Infinity;
  for (let k = 0; k <= 1; k += 0.01) low = Math.min(low, bounce.y(k));
  assert.ok(low < 0.35, `on the floor ${low.toFixed(2)} m`);
  assert.ok(Math.abs(bounce.y(1) - 1.1) < 0.05, `up into his hands ${bounce.y(1).toFixed(2)} m`);
  // nothing flown for the read
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    ),
    lane = src.slice(src.indexOf('  private laneOf('), src.indexOf('  bestPass('));
  assert.ok(!/HB\.fly\(|flownPass|bounceThrow/.test(lane), 'no flight flown in a lane read');
  assert.ok(!/flownPass/.test(src), 'no flown read left');
});
test('loop 16: a shot is read on its flight: the speed its arc needs and how far a share of speed moves it', () => {
  const HB = require(path.resolve(dir, 'live/hoops-ball.js'));
  // (a three from 6.9 m, 0.9 m under the rim, on a 50-degree arc)
  const [vh, vy] = HB.shotVel(6.9, 0.9, 50),
    T = HB.arcTime(6.9, 0.9, 50),
    arc = Math.hypot(6.9 / T, (0.9 + 0.5 * 9.81 * T * T) / T);
  assert.ok(Math.abs(Math.hypot(vh, vy) - arc) < 1e-9, `the gravity arc's ${arc.toFixed(2)} m/s`);
  const reach = HB.shotReach(6.9, 0.9, 50);
  assert.ok(reach > 6.9 && reach < 40, `v·dx/dv ${reach.toFixed(2)} m`);
});

test('loop 16: how soon a man gets somewhere is rated off his own stride, turn, plant, floor and all', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-run-read', holding);
  assert.ok(e);
  const man = e.st.players[0],
    as = (o) => ({
      ...man,
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      y: 0,
      vy: 0,
      facing: 0,
      pushOff: 0,
      want: [0, 0],
      ...o,
    }),
    // the play: his legs asked to go all out along +x a tick at a time, until he is `d` along
    played = (o, d) => {
      const b = as(o),
        floor = { unit: 1, footing: 1 },
        want = b.top * (b.load ?? 1);
      for (let i = 1; i < 2000; i++) {
        const x0 = b.x;
        B.stride(b, want, 0, null, floor);
        if (b.x >= d) return (i - 1 + (d - x0) / (b.x - x0)) / 60;
      }
      return Infinity;
    },
    cases = [
      ['standing facing it', {}],
      ['standing with his back to it', { facing: Math.PI }],
      ['going all out across it', { vz: man.top, facing: Math.PI / 2, want: [0, man.top] }],
      ['going away from it', { vx: -0.6 * man.top, facing: Math.PI, want: [-0.6 * man.top, 0] }],
    ];
  for (const [what, o] of cases) {
    const read = B.timeTo(as(o), 4, 0, false),
      real = played(o, 4);
    // (rated in closed form off his top speed, first step and plant, not played tick by tick:
    // within a tenth of the played time)
    assert.ok(
      Math.abs(read - real) < 0.1 * real,
      `${what}: read ${read.toFixed(4)} s, played ${real.toFixed(4)} s`,
    );
    // and how far he gets in that time is the same run the other way round
    assert.ok(Math.abs(B.coverIn(as(o), 4, 0, read, false) - 4) < 0.05, `${what}: covers it`);
  }
  // his back to it he gets there no sooner (his hips swing round while his legs start him, the
  // way he faces capping only the speed he has yet to reach); going away costs him the plant
  assert.ok(B.timeTo(as({ facing: Math.PI }), 4, 0, false) >= B.timeTo(as({}), 4, 0, false));
  assert.ok(B.timeTo(as(cases[3][1]), 4, 0, false) > B.timeTo(as({}), 4, 0, false));
  // in the air his legs have nothing to push on until he lands
  const up = B.timeTo(as({ y: 0.5 }), 4, 0, false) - B.timeTo(as({}), 4, 0, false),
    land = Math.sqrt(2 * 9.81 * (0.5 - B.OFF_FLOOR)) / 9.81;
  assert.ok(
    up >= land - 1e-9 && up <= land + 1 / 60 + 1e-9,
    `${up.toFixed(3)} s more off the floor`,
  );
  // through his reaction he carries on with what his legs were asked: going away, he goes on away
  const away = as(cases[3][1]);
  assert.ok(B.coverIn(away, 4, 0, B.reactionOf(away)) < 0, 'still going away while he reacts');
});

test('where a man will be is given: his run carried on, stopped at his spot, nothing played a tick at a time', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-ahead', holding);
  assert.ok(e);
  const man = e.st.players[0],
    b = {
      ...man,
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      vx: 0,
      vz: 0.8 * man.top,
      facing: Math.PI / 2,
      pushOff: 0,
      want: [-man.top, 0],
      toward: null,
    },
    t = 40 / 60,
    [gx, gz] = B.goneTo(b, t);
  // the carry's own end (body.ts heldX/heldZ): the same answer the reads have him at
  assert.ok(Math.abs(gx - B.heldX(b, t, t)) < 1e-12 && Math.abs(gz - B.heldZ(b, t, t)) < 1e-12);
  // going to a spot he gets to sooner: stopped there
  const [sx, sz] = B.goneTo(b, 5, 1, 0.5, man.top);
  assert.deepEqual([sx, sz], [1, 0.5]);
});

test('where a man will be is his rated legs: his speed-up, top speed and plant, as the play plays them', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-carry-rated', holding);
  assert.ok(e);
  const man = e.st.players[0],
    floor = { unit: 1, footing: 1 },
    top = man.top,
    as = (o) => ({
      ...man,
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      vx: 0,
      vz: 0,
      facing: 0,
      pushOff: 0,
      energy: 1,
      load: 1,
      toward: null,
      ...o,
    }),
    cases = [
      ['from a standstill, all out', { want: [top, 0] }],
      ['jogging, asked all out', { vx: 0.4 * top, want: [top, 0] }],
      ['asked to jog from a standstill', { want: [0.5 * top, 0] }],
      ['all out, asked to stop', { vx: top, want: [0, 0] }],
      ['across, asked all out the other way', { vz: 0.7 * top, facing: 0, want: [top, 0] }],
      ['going away, asked all out back', { vx: -0.5 * top, facing: 0, want: [top, 0] }],
    ];
  for (const [what, o] of cases)
    for (const t of [0.3, 0.6, 1.0]) {
      const b = as(o),
        [gx, gz] = B.goneTo(b, t),
        c = as(o),
        n = Math.round(t * 60);
      // (the play: his legs asked the same a tick at a time)
      for (let i = 0; i < n; i++) B.stride(c, o.want[0], o.want[1], 0, floor);
      const off = Math.hypot(gx - c.x, gz - c.z),
        went = Math.hypot(c.x, c.z),
        // (in closed form, as every read of a run is: within a tenth of how far he went; a
        // turn off his line within a fifth, as the time-to-spot read, since his legs swing him
        // round off a plant quicker than a first step)
        turned = Math.abs(o.vz ?? 0) > 0;
      assert.ok(
        off < Math.max(0.15, (turned ? 0.2 : 0.1) * went),
        `${what}, ${t} s: given ${gx.toFixed(2)}, ${gz.toFixed(2)}; played ${c.x.toFixed(2)}, ${c.z.toFixed(2)}`,
      );
    }
  // a pass is led to the same spot: where his legs have him when it gets there
  const to = e.st.players.find(
    (p) => p.team === man.team && p !== man && Math.hypot(p.vx, p.vz) > 1,
  );
  if (to) {
    const [lx, lz] = e.passLead(to, 0.6),
      [gx, gz] = B.goneTo(to, 0.6);
    assert.ok(Math.hypot(lx - gx, lz - gz) < 1e-9 || Math.abs(lx) > 12 || Math.abs(lz) > 6.5);
  }
  // no read slides a man on at the speed he has now: every "where he'll be" goes through his legs
  const fs = require('node:fs'),
    src = (f) => fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live', f), 'utf8');
  for (const [f, gone] of [
    ['hoops-ai.ts', /ud\.vx \* t\b|vu\.vx \* ahead|man\.vx \* lead/],
    [
      'hoops-engine.ts',
      /o\.vx \* t,|m\.vx \* ahead \* TICK|h\.vx \* left \* TICK|p\.vx \* windup|\/ \(p\.top \* 0\.6\) > left/,
    ],
    ['hoops-move.ts', /tau = p\.top \/ p\.accel/],
  ])
    assert.ok(!gone.test(src(f)), `${f}: a man slid on at the speed he has now`);
  assert.ok(
    !/c\.turn = m \/ c\.a/.test(src('hoops-body.ts')),
    'the carry speeds up at his rated legs',
  );
});

test('stamina: an all-out minute costs 5% (99 stamina) to 15% (none) of his tank, a walk next to nothing, and nothing on the floor gives it back', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    floor = { unit: 1, footing: 1 },
    inputs = {
      height: 78,
      wingspan: 82,
      weight: 210,
      speed: 60,
      firstStep: 60,
      agility: 60,
      strength: 60,
      lateral: 60,
      vertical: 60,
      awareness: 60,
    },
    body = (stamina) => ({
      ...B.physique({ ...inputs, stamina }, floor),
      ...B.freshState(),
      x: 0,
      z: 0,
      y: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      facing: 0,
    });
  for (const [stamina, spent] of [
    [99, 0.05],
    [50, 0.0861], // (about 8.6%)
    [0, 0.15],
  ]) {
    const b = body(stamina);
    for (let i = 0; i < 3600; i++) B.tire(b, 1);
    assert.ok(
      Math.abs(1 - b.energy - spent) < 0.001,
      `${stamina} stamina: ${(1 - b.energy).toFixed(4)}`,
    );
  }
  // his effort: standing none, a walk (1.5 m/s) next to nothing, a sprint all out, the air all out
  const b = body(50),
    at = (vx, gain, y = 0) => B.effortOf({ ...b, vx, gain, y }, floor);
  assert.equal(at(0, 0), 0);
  assert.ok(at(1.5, 0) ** 2 < 0.05, `walk ${at(1.5, 0)}`);
  assert.equal(at(b.top, 0), 1);
  assert.equal(at(0, 0, 0.5), 1);
  // getting going costs more the faster he goes; a standstill's first step little
  assert.ok(at(0.2, b.accel) < 0.1 && at(b.top / 2, b.accel / 2) >= 0.74, 'push times speed');
  // slowing down is no extra work: the legs gain him no speed (`stride`'s gain)
  const c = { ...b, vx: b.top, gain: 0 };
  B.stride(c, 0, 0, 0, floor);
  assert.ok(c.vx < b.top && c.gain === 0, 'a stop gains nothing');
  const d = { ...b, gain: 0 };
  B.stride(d, b.top, 0, 0, floor);
  assert.ok(d.gain > 0 && Math.abs(d.gain - d.vx * 60) < 1e-9, 'a start gains his speed');
  // standing, walking: never back on the floor
  const w = { ...b, energy: 0.5 };
  for (let i = 0; i < 600; i++) B.tire(w, 0.1);
  assert.ok(w.energy <= 0.5, 'no wind back on the floor');
  assert.equal(B.rest, undefined, 'rest is the bench and the timeouts (hoops-game.ts)');
  // a whole half at a starter's pace without a breather (a trot most of the time) leaves him
  // about half his tank: about 2% a minute, so the staff sits him before then
  const h = body(50);
  for (let i = 0; i < 20 * 3600; i++) B.tire(h, i % 4 === 0 ? 0.9 : 0.35);
  assert.ok(h.energy > 0.4 && h.energy < 0.6, `a half: ${h.energy.toFixed(2)}`);
  // and he feels it from the first of it: his body down evenly with his tank, to 70% spent
  assert.equal(B.freshness({ energy: 1 }), 1);
  assert.ok(Math.abs(B.freshness({ energy: 0.9 }) - 0.97) < 1e-9, 'a tenth spent, 3% off his legs');
  assert.ok(Math.abs(B.freshness({ energy: 0 }) - 0.7) < 1e-9, 'spent, 70%');
});

test('stamina: tired is only his body: his shot, his free throws and his passes are his own however tired', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    fs = require('node:fs'),
    src = (f) => fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live', f), 'utf8');
  assert.equal(O.freeThrowChance.length, 1, 'a free throw reads his size and touch');
  assert.equal(O.throwSpread.length, 4, 'a pass reads his touch, the hand at it and the move');
  assert.ok(
    !/fresh/.test(src('hoops-odds.ts').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')),
    'no legs in a shot',
  );
  for (const f of ['hoops-engine.ts', 'hoops-ai.ts'])
    assert.ok(!/O\.\w+\([^;]*B\.freshness/.test(src(f)), `${f}: legs into a shot or a pass`);
  // (a tired man shoots his free throw as he does rested: the release is the same)
  const e = staged('fix-tired-shot', holding);
  assert.ok(e);
  const p = e.st.players[0],
    m = O.freeThrowMoment(p.height),
    fresh = O.freeThrowRelease(p, m);
  p.energy = 0.05;
  assert.deepEqual(O.freeThrowRelease(p, O.freeThrowMoment(p.height)), fresh);
  p.energy = 1;
});

test('stamina: where a tired man will be is his tired legs, as the play plays them', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-carry-tired', holding);
  assert.ok(e);
  const man = e.st.players[0],
    floor = { unit: 1, footing: 1 },
    top = man.top,
    as = (o) => ({
      ...man,
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      vx: 0,
      vz: 0,
      facing: 0,
      pushOff: 0,
      energy: 0.05,
      load: 1,
      toward: null,
      ...o,
    });
  assert.ok(B.legsLeft(as({})) < 0.8, 'tired legs');
  for (const [what, o] of [
    ['from a standstill, all out', { want: [top, 0] }],
    ['jogging, asked all out', { vx: 0.4 * top, want: [top, 0] }],
    ['all out, asked to stop', { vx: 0.75 * top, want: [0, 0] }],
  ])
    for (const t of [0.3, 0.6, 1.0, 2.0]) {
      const [gx, gz] = B.goneTo(as(o), t),
        c = as(o);
      for (let i = 0; i < Math.round(t * 60); i++) B.stride(c, o.want[0], o.want[1], 0, floor);
      const off = Math.hypot(gx - c.x, gz - c.z);
      assert.ok(
        off < Math.max(0.15, 0.1 * Math.hypot(c.x, c.z)),
        `${what}, ${t} s: read ${gx.toFixed(2)}, played ${c.x.toFixed(2)}`,
      );
    }
  // all out for long, he goes no faster than his tired legs (the play's cap), and the reach read
  // has him no faster
  const c = as({});
  for (let i = 0; i < 240; i++) B.stride(c, top, 0, 0, floor);
  assert.ok(Math.abs(c.vx - top * B.legsLeft(c)) < 0.02, `top ${c.vx} vs ${top * B.legsLeft(c)}`);
  const r = B.reachStart(as({}), 0),
    far = B.reachBy(r, 600) - B.reachBy(r, 599);
  assert.ok(far * 60 <= top * B.legsLeft(c) + 1e-9, `reach read at ${far * 60}`);
  // the read of a jump, a shot's contest and a race all go on the same tired legs (legsLeft)
  const fs = require('node:fs'),
    src = (f) => fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live', f), 'utf8');
  // (a contest's run is his legs' own run there, as tired and steady as he is: body.ts
  // runToStop on rateOf)
  assert.match(src('hoops-engine.ts'), /B\.runToStop\(d, cx, cz, wait \+ g, wait\)/);
  assert.match(
    src('hoops-body.ts'),
    /function rateOf\([^)]*\)[^{]*\{\s*const f = freshness\(b\) \* steadiness\(b\)/,
  );
  assert.match(src('hoops-engine.ts'), /p\.takeoff = B\.takeoff\(p\)/);
  assert.ok(
    !/d\.top \* B\.freshness\(d\)/.test(src('hoops-engine.ts')),
    'no read on half his tired legs',
  );
});

test('loop 16: a read of a run is his stride rated, on his footing, straight on from as fast once square to it', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-straight', holding);
  assert.ok(e);
  const floor = { unit: 1, footing: 1 },
    TICK = 1 / 60,
    // (the surest planter on the floor: his plant past the footing's grip, which caps it)
    man = e.st.players.reduce((a, p) => (p.plant > a.plant ? p : a));
  // starts on the kept ones (speeds every half metre a second, facings every 64th of a turn)
  for (const [vx, vz, turn] of [
    [3, 0, 0],
    [0, 0, 0],
    [-2, 0, 0],
    [1.5, 4, 0],
    [6.5, -3, -8],
    [2, 1, 16],
  ]) {
    const b = {
      ...man,
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      vx,
      vz,
      facing: (turn * 2 * Math.PI) / 64,
      pushOff: 0,
      energy: 1,
      load: 1,
      toward: null,
      // (a run by itself, as the stride it is held to: none of the floor's bodies to steer
      // round, nothing held from a bend of the man's own on it)
      slot: -1,
      bendSlot: -1,
      bendSide: 0,
    };
    for (const d of [2, 8, 20]) {
      const c = { ...b };
      let t = 0,
        prev = 0,
        pv = 0;
      while (c.x < d && t < 3000) {
        prev = c.x;
        pv = c.vx;
        B.stride(c, c.top, 0, null, floor);
        t++;
      }
      const k = (d - prev) / (c.x - prev),
        played = (t - 1 + k) * TICK,
        read = B.timeTo(b, d, 0, false, 1, 1),
        speed = B.speedAt(b, d, 0, 1, 1);
      const at = `from ${vx}, ${vz} turned ${turn}/64 to ${d} m`;
      // (rated in closed form, not played tick by tick: within a fifth, a turn off his line
      // reading a little slow, since his legs swing him round off a plant quicker than a first step)
      assert.ok(
        Math.abs(read - played) < 0.2 * played,
        `${at}: read ${read} s, played ${played} s`,
      );
      assert.ok(Math.abs(speed - (pv + (c.vx - pv) * k)) < 0.1 * man.top, `${at}: speed ${speed}`);
      const half = played / 2,
        g = { ...b };
      for (let i = 0; i < Math.floor(half / TICK); i++) B.stride(g, g.top, 0, null, floor);
      const h = g.x + g.vx * (half - Math.floor(half / TICK) * TICK);
      assert.ok(
        Math.abs(B.coverIn(b, 100, 0, half, false, 1, 1) - h) < Math.max(0.1, 0.2 * Math.abs(h)),
        `${at}: ${h} m in ${half} s`,
      );
    }
  }
});

test('a man at a shot makes one call: down with his hands up, or one jump at it; never set first, never a fly-by', () => {
  const e = staged('fix-no-flyby', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = -Math.sign(rx) || -1,
    d = e.team(e.other(h.team))[0],
    // (coming at him flat out from 5 m off his line to the rim: the man a fly-by was read for)
    at = (q) => {
      const l = Math.hypot(q.x - rx, q.z - rz) || 1;
      return {
        ...d,
        x: q.x + ((q.x - rx) / l) * 5,
        z: q.z + ((q.z - rz) / l) * 5,
        vx: ((rx - q.x) / l) * d.top,
        vz: ((rz - q.z) / l) * d.top,
        // (his legs asked flat out at him too: he carries on so until he sees the shot)
        want: [((rx - q.x) / l) * d.top, ((rz - q.z) / l) * d.top],
        ask: [((rx - q.x) / l) * d.top, ((rz - q.z) / l) * d.top],
        turnIn: 0,
      };
    };
  for (const [kind, off, want] of [
    ['jumper', 6, ['contest']],
    ['layup', 1.2, ['block', 'block-chase']],
  ]) {
    const q = { ...h, x: rx + sx * off, z: rz, vx: 0, vz: 0, y: 0 },
      r = e.releaseOf(q, kind),
      fast = at(q);
    for (const t of [0.3, 0.6]) {
      const w = e.ratedWays(q, fast, r, t),
        ways = w ? [w.stay, ...(w.up ? [w.up] : [])] : [],
        up = ways.filter((x) => x.rise);
      // (staying down, and at most the one jump: how it looks is where it is, never weighed)
      assert.ok(ways.length <= 2 && up.length <= 1, `${kind} at ${t}: ${ways.length} ways`);
      assert.ok(
        ways.some((w) => !w.rise),
        `${kind} at ${t}: staying down is his call too`,
      );
      for (const x of ways) {
        assert.ok(!('side' in x), `${kind} at ${t}: ${x.move} flies by`);
        assert.ok(!('settle' in x), `${kind} at ${t}: ${x.move} sets first`);
      }
      for (const x of up) assert.ok(want.includes(x.move), `${kind} at ${t}: ${x.move}`);
    }
  }
  // the spot he runs to is in front of him on his line to the rim, never off to a side
  const M = require(path.resolve(dir, 'live/hoops-move.js'));
  assert.equal(M.flySide, undefined, 'no fly-by side');
  const q = { ...h, x: rx + sx * 6, z: rz + 1 },
    [cx, cz] = M.contestSpot(at(q), q, rx, rz),
    cross = (rx - q.x) * (cz - q.z) - (rz - q.z) * (cx - q.x);
  assert.ok(Math.abs(cross) < 1e-6, 'on his line to the rim');
  // the play's steering takes him there and stops him: no chase through it
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  assert.ok(!/on\??\.side/.test(src), 'no fly-by steering');
});

test('loop 16: a line no arm gets there takes as long as its least throw, never forever', () => {
  const e = staged('fix-far-throw', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h);
  for (const l of [3, 12, 40]) {
    const air = e.airOf('chest-pass', l, m, h);
    assert.ok(Number.isFinite(air) && air > 0 && air < 10, `${l} m: ${air} s`);
  }
});

test('loop 16: a line takes the time of the quickest real throw his arm has that gets there', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js'));
  const need = (l, dy, t) => Math.hypot(...K.aim([0, 0, 0], [l, dy, 0], t, H.GRAVITY));
  // (each length inside what his arm throws on a line, out no higher than 25 degrees: about
  // three quarters of v²/g)
  for (const [speed, ls] of [
    [9, [4]],
    [12, [4, 8]],
  ])
    for (const l of ls)
      for (const dy of [-0.3, 0, 0.4]) {
        const got = HE.flownThrow(speed, l, dy),
          at = `${speed} m/s, ${l} m, ${dy} m`;
        assert.ok(Math.abs(got.speed - speed) < 1e-9, `${at}: his arm gets it there`);
        // (the gravity arc solved for his arm's speed: exactly a throw of his)
        assert.ok(
          Math.abs(need(l, dy, got.t) / speed - 1) < 1e-9,
          `${at}: ${got.t} s is a throw of his`,
        );
        assert.ok(need(l, dy, got.t * 0.97) > speed, `${at}: nothing of his is quicker`);
      }
  // past what his arm throws on a line, no throw of his gets there
  for (const [speed, l] of [
    [9, 9],
    [12, 15],
  ])
    assert.equal(HE.flownThrow(speed, l, 0).speed, Infinity, `${speed} m/s, ${l} m`);
  const far = HE.flownThrow(9, 40, 0);
  assert.ok(far.speed > 9 * 1.01 && Number.isFinite(far.t), `40 m: ${far.speed} m/s in ${far.t} s`);
});

test('loop 16: a man goes for a ball come loose only once he has reacted to it, however near it is', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-loose-react', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h),
    lag = B.reactionOf(m),
    secure = e.secureOf(m, 'scoop-loose-ball'),
    // (the ball at his feet: no step to take for it)
    x = m.x,
    z = m.z,
    soon = s.tick + secure + 1,
    late = s.tick + secure + Math.ceil(lag * 60) + 1;
  assert.ok(
    e.meets(m, 'scoop-loose-ball', x, z, soon, 0),
    'seen at once: his the soonest his move has it',
  );
  assert.ok(!e.meets(m, 'scoop-loose-ball', x, z, soon, lag), 'not before he has reacted to it');
  assert.ok(
    e.meets(m, 'scoop-loose-ball', x, z, late, lag),
    'his once he has reacted and his move has it',
  );
});

test('loop 16: a teammate who sees a pass coming into him gets his hands to it; one he could not see comes off him', () => {
  const into = (facingIt) => {
    const e = staged('fix-sees-pass', holding);
    assert.ok(e);
    const s = e.st,
      h = s.players[s.ball.holder],
      [m, to] = e.team(h.team).filter((o) => o !== h),
      way = Math.atan2(h.z - m.z, h.x - m.x);
    m.y = 0;
    m.vx = m.vz = 0;
    m.move = 'idle';
    m.cursor = 0;
    m.facing = facingIt ? way : way + Math.PI;
    // (the ball at his chest, coming at him from the passer's side, thrown long enough ago that
    // he has seen it)
    const out = m.radius * 0.8;
    Object.assign(s.ball, {
      state: 'pass',
      holder: -1,
      controller: -1,
      x: m.x + Math.cos(way) * out,
      y: 1.3,
      z: m.z + Math.sin(way) * out,
      vx: -Math.cos(way) * 8,
      vy: 0,
      vz: -Math.sin(way) * 8,
      flight: {
        from: [h.x, 1.3, h.z],
        v: [0, 0, 0],
        start: s.tick - 60,
        arrive: s.tick + 30,
        gravity: 0,
      },
    });
    s.passer = h.slot;
    s.passTick = s.tick - 60;
    s.passBlind = false;
    s.receiver = to.slot;
    s.touch = h.slot;
    s.poke = null;
    e.bodies();
    return { s, m, h };
  };
  const seen = into(true);
  assert.ok(
    seen.s.ball.holder === seen.m.slot || seen.s.poke?.on === seen.m.slot,
    'his hands went to it (caught, or fumbled out of them)',
  );
  const behind = into(false);
  assert.equal(behind.s.ball.state, 'loose', 'off his back');
  assert.equal(behind.s.poke?.on, behind.h.slot, "the passer's bad pass");
});

test('loop 16: a loose ball, or a pass to a defender, coming into a man who has seen it goes to his hands; one he could not see comes off him', () => {
  const into = (kind, facingIt) => {
    // (a second on at least: the ball came free a second ago, after the stretch began)
    const e = staged('fix-sees-loose', (x) => holding(x) && x.st.tick > 60);
    assert.ok(e);
    const s = e.st,
      h = s.players[s.ball.holder],
      m =
        kind === 'steal'
          ? s.players.find((o) => o.team !== h.team)
          : e.team(h.team).find((o) => o !== h),
      way = Math.atan2(h.z - m.z, h.x - m.x);
    m.y = 0;
    m.vx = m.vz = 0;
    m.move = 'idle';
    m.cursor = 0;
    m.facing = facingIt ? way : way + Math.PI;
    // (the ball at his chest, coming at him from where it came free or was thrown, long enough
    // ago that he has seen it; his hands put onto it without error)
    const out = m.radius * 0.8;
    Object.assign(s.ball, {
      state: kind === 'steal' ? 'pass' : 'loose',
      holder: -1,
      controller: -1,
      x: m.x + Math.cos(way) * out,
      y: 1.3,
      z: m.z + Math.sin(way) * out,
      vx: -Math.cos(way) * 6,
      vy: 0,
      vz: -Math.sin(way) * 6,
      flight: {
        from: [h.x, 1.3, h.z],
        v: [0, 0, 0],
        start: s.tick - 60,
        arrive: s.tick + 30,
        gravity: 0,
      },
    });
    s.passer = h.slot;
    s.passTick = s.tick - 60;
    s.passBlind = false;
    s.receiver = e.team(h.team).find((o) => o !== h && o !== m).slot;
    s.loosed = s.tick - 60;
    s.touch = h.slot;
    s.poke = null;
    s.handMiss[m.slot] = [kind === 'steal' ? s.passTick : Math.max(s.loosed, m.since), 0];
    let bounced = false;
    const off = e.offBody;
    e.offBody = (...a) => {
      bounced = true;
      return off.apply(e, a);
    };
    e.bodies();
    return { s, m, bounced };
  };
  for (const kind of ['loose', 'steal']) {
    const seen = into(kind, true);
    assert.equal(seen.bounced, false, `${kind}: his hands went to it`);
    assert.ok(
      seen.s.ball.holder === seen.m.slot || seen.s.touch === seen.m.slot,
      `${kind}: he has it, or it came off his hand`,
    );
    assert.equal(into(kind, false).bounced, true, `${kind}: off his back`);
  }
});

test('loop 16: a man reads a point by him as far as his reaction carries him from it', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-gap-in', holding);
  assert.ok(e);
  const man = e.st.players[0],
    b = {
      ...man,
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      vx: man.top,
      vz: 0,
      facing: 0,
      pushOff: 0,
      want: [man.top, 0],
      toward: null,
    },
    lag = 1;
  // going away flat out for a second before he turns: the point he stands on is metres behind
  // him by then, and what the race reads is how far it still is, not "already there"
  const held = B.heldAt(b, lag),
    gap = B.gapIn(b, 0, 0, lag + 0.05, lag);
  assert.ok(held.x > 0.6 * man.top * lag, `his reaction carries him on: ${held.x} m`);
  assert.ok(gap > held.x - man.top * 0.05 - 1e-6, `still ${gap} m off, from ${held.x} m out`);
  // with time to turn and come back he gets there
  assert.equal(B.gapIn(b, 0, 0, lag + 5, lag), 0);
  // and his first tick on a loose ball at his feet is not the tick his reaction ends
  const m = e.st.players.find((q) => q.team !== man.team);
  Object.assign(m, { y: 0, vy: 0, vx: m.top, vz: 0, facing: 0, pushOff: 0, want: [m.top, 0] });
  const tick = e.st.tick,
    secure = e.secureOf(m, 'scoop-loose-ball'),
    react = B.reactionOf(m),
    first = Math.ceil(react / (1 / 60)) + Math.ceil(secure);
  assert.equal(
    e.meets(m, 'scoop-loose-ball', m.x, m.z, tick + first + 2, react),
    false,
    'gone on past it',
  );
});

test('loop 16: a man carried past a ball by his reaction reads it in reach from where he is', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-reach-past', holding);
  assert.ok(e);
  const m = e.st.players.find((q) => q.team !== e.st.possession) ?? e.st.players[5];
  Object.assign(m, { y: 0, vy: 0, vx: m.top, vz: 0, facing: 0, pushOff: 0, want: [m.top, 0] });
  const react = B.reactionOf(m),
    held = B.heldAt(m, react),
    secure = e.secureOf(m, 'catch'),
    reach = HE.MOVES.catch.reach[0].at[0] * (m.height / (78 * 0.0254)),
    // (a ball just off his line where his reaction has taken him, inside his reach there)
    x = m.x + held.x,
    z = m.z + held.z + reach * 0.8,
    t = e.st.tick + Math.ceil(secure) + Math.ceil(react * 60) + 1;
  assert.equal(e.meets(m, 'catch', x, z, t, react), true, 'in reach as he comes by it');
});

test('loop 16: a man goes for a loose ball with his feet inside the lines', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    e = staged('fix-feet-inside', holding);
  assert.ok(e);
  const s = e.st,
    p = s.players.find((o) => o.team !== s.possession),
    base = H.COURT.w / 2;
  p.x = base - 1.5;
  p.z = 0;
  p.vx = p.vz = 0;
  p.y = 0;
  p.move = 'idle';
  p.cursor = 0;
  const late = s.tick + 600;
  // a point by the line is his in time; one past where his feet stop by more than his hands
  // reach is never his, however long he has
  assert.ok(e.meets(p, 'scoop-loose-ball', base - 0.6, 0, late));
  assert.ok(!e.meets(p, 'scoop-loose-ball', base + 1.2, 0, late));
  // the spot he runs to for one is inside the lines
  const [x] = e.inside({ ...p, x: base + 0.4, z: 0 });
  assert.ok(Math.abs(x) + p.radius < base, `${x}`);
});

test('loop 16: where a man will be going on as he is is his own legs played forward, not a straight line', () => {
  const e = staged('fix-carried', holding);
  assert.ok(e);
  const m = e.st.players.find((o) => o.slot !== e.st.ball.holder);
  // going one way at speed with his legs asked to stop: he slows, so he is short of the line
  m.vx = 5;
  m.vz = 0;
  m.y = 0;
  m.move = 'idle';
  m.cursor = 0;
  m.want = [0, 0];
  // (steering to no spot: his legs asked to stop, as `push` leaves him)
  m.toward = null;
  const t = 0.4,
    [x] = e.carried(m, t, t);
  assert.ok(x - m.x > 0 && x - m.x < 5 * t - 0.05, `${(x - m.x).toFixed(3)} m`);
  // through a lag and on past it, from where the lag leaves him
  const [x2] = e.carried(m, 0.2, 0.4);
  assert.ok(Number.isFinite(x2));
});

test('loop 16: a man whose three seconds are all but up keeps to his way out, never turning back and forth', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    e = staged('fix-lane-exit', holding);
  assert.ok(e, 'a man with the ball in his hands in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0],
    d = e.team(e.other(h.team))[0],
    [rx] = e.rim(h.team),
    sx = Math.sign(rx);
  const was = { x: m.x, z: m.z, lane: m.lane, exit: m.exit, dx: d.x, dz: d.z };
  try {
    // (in the middle of the lane with a few ticks of his count left: no way out gets him out
    // in time)
    Object.assign(m, {
      x: rx - sx * 2,
      z: 0,
      vx: 0,
      vz: 0,
      lane: H.LANE_SECONDS * 60 - 3,
      exit: null,
    });
    e.forget();
    AI.player(e, m, false);
    const first = m.exit && [...m.exit];
    assert.ok(first, 'he goes');
    // (a man steps onto the way he picked: it gets him out no sooner, and no other way would)
    Object.assign(d, { x: first[0] - (first[0] - m.x) * 0.4, z: first[1] * 0.6, vx: 0, vz: 0 });
    e.forget();
    AI.player(e, m, false);
    assert.deepEqual(m.exit && [...m.exit], first, 'the same way out');
  } finally {
    Object.assign(m, { x: was.x, z: was.z, lane: was.lane, exit: was.exit });
    Object.assign(d, { x: was.dx, z: was.dz });
  }
});

test('loop 16: a man whose fingertips just knocked it on takes it with his next reach at it, as anyone would', () => {
  let why = '';
  // (how each stretch came out, for the book when none comes)
  const tally = { unstaged: 0, unthrown: 0, untipped: 0, fast: 0, caught: 0 },
    hits = [];
  // (slow enough to stay within a reach of him over a reaction, m/s)
  const DRIFT = 2;
  // (the pass off the man a stride in front of him comes back at the passer; his first catch
  // only gets fingertips to it, and it drifts on away from him slowly)
  // (where his hands land is his own luck: in the first stretch whose pass comes back to only
  // his fingertips; the man in front of him a hair to either side of its line, as men stand,
  // `off` m, so a pass that comes off his side and away is not the only one tried)
  const go = (seed, off) => {
    const e = staged(seed, holding);
    if (!e) return (void tally.unstaged++, null);
    atChest(e);
    const s = e.st,
      h = s.players[s.ball.holder],
      m = e.team(h.team).find((o) => o !== h),
      d = e.team(e.other(h.team))[0],
      sx = Math.sign(h.x) || 1,
      // (each standing there, his legs asked for nothing; everyone else far off)
      place = () => {
        // (the clocks well clear of running out while it plays out; put down there, his steps
        // start there, and no staff reads a timeout off men put down where they never ran to)
        s.shotClock = Math.max(s.shotClock, K2().ticksOf(20));
        s.guarded = 0;
        s.gained = '';
        const still = { vx: 0, vz: 0, want: [0, 0], toward: null, pushOff: 0 };
        Object.assign(h, { x: sx * 3, z: -3, ...still, facing: Math.PI / 2 });
        if (s.ball.holder === h.slot) h.gather = { path: 0, x: h.x, z: h.z, v: 0, pivot: null };
        Object.assign(m, { x: sx * 3, z: 3, ...still, facing: -Math.PI / 2 });
        Object.assign(d, { x: sx * (3 + off), z: -1.6, ...still, facing: -Math.PI / 2 });
        for (const o of s.players)
          if (o !== h && o !== m && o !== d) Object.assign(o, { x: -sx * 10, ...still });
      };
    const think = AI.player;
    AI.player = (x, p, ...a) => (p === h || p === d ? undefined : think(x, p, ...a));
    let tipped = false,
      his = false,
      drift = 0;
    try {
      for (let n = 0; n < 30 && s.ball.holder === h.slot; n++) {
        place();
        e.step([]);
      }
      // (thrown at its mark, the way the pass off him was staged)
      const spread = e.passSpread;
      e.passSpread = () => 0;
      let thrown = false;
      for (let n = 0; n < 30 && !thrown; n++) {
        place();
        thrown = e.pass(h, m, 'chest-pass');
        if (!thrown) e.step([]);
      }
      if (!thrown) return (void tally.unthrown++, null);
      AI.player = think;
      // (his first hands at it back off the man in front land a fingertip short of its middle:
      // where his hands land is his luck, staged here, `handMissOf`; his hands take it at its
      // deepest in them, so a first catch of only his fingertips is his miss, never his timing)
      const BR = require(path.resolve(dir, 'live/hoops-move.js')).BALL_RADIUS,
        HBf = require(path.resolve(dir, 'live/hoops-ball.js')),
        miss = e.handMissOf;
      let short = true;
      e.handMissOf = function (q, ...a) {
        if (short && q === h && this.st.ball.state === 'loose') {
          short = false;
          return this.closest(h) + BR / 2;
        }
        return miss.call(this, q, ...a);
      };
      // (out of his hands, then on until someone has it)
      let gone = false;
      for (let n = 0; n < 240 && !(gone && s.ball.controller >= 0) && s.phase === 'live'; n++) {
        e.step([]);
        if (s.ball.state !== 'held' && !gone) {
          gone = true;
          e.passSpread = spread;
        }
        if (s.ball.state === 'loose' && s.touch === h.slot && tipped === false) {
          tipped = s.tick;
          // (only a ball that drifts on away from him slowly, within a reach of him over a
          // reaction: one his fingertips sent on hard is anyone's race. Staged so: what his
          // fingertips leave on it, its way as it goes, slowed to a drift; the ball rides its
          // flight, so the slowed one is put on it as a flight from where it is, `loose`'s own)
          const rvx = s.ball.vx - h.vx,
            rvz = s.ball.vz - h.vz,
            rv = Math.hypot(rvx, rvz),
            slow = rv > DRIFT ? (0.75 * DRIFT) / rv : 1,
            v = [h.vx + rvx * slow, s.ball.vy, h.vz + rvz * slow],
            { path: way, m } = HBf.fly([s.ball.x, Math.max(HBf.BALL_R, s.ball.y), s.ball.z], v);
          e.launch(way, m, way.length / 3 - 1, 'loose');
          drift = Math.hypot(s.ball.vx - h.vx, s.ball.vz - h.vz);
        }
      }
      if (tipped === false) {
        tally.untipped++;
        hits.push(`${s.touch}:${s.ball.controller}`);
      }
      if (tipped !== false && drift > DRIFT) return (void tally.fast++, null);
      // (his next catch, a reaction on at most)
      his = s.ball.controller === h.slot && s.tick - tipped <= 20;
      if (tipped !== false && !his)
        why = `had by ${s.ball.controller} (him ${h.slot}) ${s.tick - tipped} ticks on, ${s.phase}, his move ${h.move}`;
    } finally {
      AI.player = think;
      delete e.handMissOf;
    }
    return tipped === false ? null : his;
  };
  let his = null;
  for (let k = 0; k < 40 && his === null; k++)
    his = go('fix-off-body-read' + (k ? '-' + k : ''), [0, -0.2, -0.1, 0.1, -0.3][k % 5]);
  assert.ok(
    his !== null,
    `his fingertips on it, then it goes on away from him: ${JSON.stringify(tally)} ${hits.slice(0, 12)}`,
  );
  assert.ok(his, `his next reach has it: ${why}`);
});

test('loop 16: the man a tipped pass was going to, before he sees the tip, takes it in his hands as it comes, never a board move he cannot leave', () => {
  // (an inbound tipped on its way: the man it was thrown to sees it still coming to him for a
  // reaction; a rebound move he can't leave would hold him there while it goes by)
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('sc', { restart: 'inbound-side', at: { x: 8.5, z: 7.62 }, clockRuns: false }),
  );
  const s = e.st,
    board = new Set(['rebound-jump', 'rebound-secure', 'rebound-tip', 'putback', 'tip-in']);
  // (passes are secure: the inbound is tipped here, a few ticks on its way, as a hand that gets a
  // piece of it knocks it, engine loose)
  let read = 0,
    tipped = false;
  // (through the throw-in however long the inbounder holds it for his man, `holdFor`)
  for (
    let n = 0;
    n < 600 && !e.result && (s.phase === 'live' || s.phase === 'set' || n < 40);
    n++
  ) {
    e.step([]);
    const b = s.ball;
    if (!tipped && b.state === 'pass' && b.flight && s.tick >= b.flight.start + 4) {
      tipped = true;
      e.loose([b.vx * 0.4, Math.max(1, b.vy), b.vz * 0.4]);
    }
    if (s.ball.state !== 'loose') continue;
    for (const p of s.players) {
      if (e.ballSeen(p).state !== 'pass') continue;
      const spot = e.boardSpot(p);
      if (!spot) continue;
      read++;
      assert.ok(!board.has(spot.move), `${p.id} reads ${spot.move} on a pass he still sees coming`);
    }
    if (s.ball.controller >= 0) break;
  }
  assert.ok(read > 0, 'a pass came loose before some man saw it');
});

test('loop 16: a dribbler running at the end line stops his feet inside it, as his legs stop him', () => {
  const e = staged('fix-dribble-line', holding);
  assert.ok(e, 'a man with the ball in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    H = require(path.resolve(dir, 'live/hoops.js')),
    HM = require(path.resolve(dir, 'live/hoops-move.js')),
    B = require(path.resolve(dir, 'live/hoops-body.js')),
    base = H.COURT.w / 2,
    sx = Math.sign(e.rim(h.team)[0]),
    steer = HM.steer;
  // (on his way at the end line at each pace, told to dribble past it: the spot he goes for
  // leaves him what his plant takes to stop him from the speed he has, hoops-body.ts stopIn)
  let to = null;
  HM.steer = (f, p, x, z) => (to = [x, z]);
  const was = { x: h.x, vx: h.vx, vz: h.vz, picked: h.picked };
  try {
    h.picked = false;
    for (const pace of [0.3, 0.6, 1]) {
      Object.assign(h, { x: sx * (base - 6), vx: sx * h.top * pace, vz: 0 });
      to = null;
      e.dribbleTo(h, sx * (base + 3), h.z);
      assert.ok(to, 'he goes');
      const stop = B.stopIn(h, h.vx, HM.FLOOR);
      assert.ok(base - sx * to[0] > stop + h.radius, `pace ${pace}: ${to[0].toFixed(2)}`);
    }
  } finally {
    HM.steer = steer;
    Object.assign(h, was);
  }
});

test('loop 16: a man going after a rebound never goes up for it in a jump that comes down over the line, or lands going too fast to stop inside', () => {
  const e = staged('fix-board-line', holding);
  assert.ok(e);
  const s = e.st,
    H = require(path.resolve(dir, 'live/hoops.js')),
    HM = require(path.resolve(dir, 'live/hoops-move.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    def = H.HOOPS_MOVES['rebound-jump'],
    land = def.markers.land,
    base = H.COURT.w / 2,
    h = s.players[s.ball.holder],
    p = e.team(e.other(h.team))[0],
    sx = Math.sign(e.rim(h.team)[0]);
  // (a ball off the iron dropping at the end line beside the glass, clear of what holds the
  // basket up behind it, a man running hard at it: where the jump comes down, carried by what he
  // takes up with him)
  const side = H.BASKET.glassHalf + 0.4,
    real = e.stopsIn;
  let over = 0,
    went = 0;
  try {
    for (const pace of [1, 0.5, 0.2, 0])
      for (let d = 1; d <= 6; d += 0.25)
        for (let y = 2.2; y <= 4.6; y += 0.3) {
          s.ball.controller = -1;
          s.ball.holder = -1;
          Object.assign(s.ball, { x: sx * (base - 0.4), y, z: side });
          e.loose([0, 0, 0], 'rim');
          // (the miss as he has watched it come off, whatever the stretch had him reading; him
          // on his feet out of whatever move it had him in)
          s.sight.length = 0;
          Object.assign(p, {
            x: sx * (base - 0.4 - d),
            z: side,
            vx: sx * p.top * pace,
            vz: 0,
            y: 0,
            move: 'idle',
            cursor: 0,
            since: s.tick,
            want: [0, 0],
          });
          p.facing = sx > 0 ? 0 : Math.PI;
          e.stopsIn = () => true;
          const free = e.boardReady(p, 'rebound-jump');
          e.stopsIn = real;
          if (free === null) continue;
          // (his legs onto the spot he reaches for it from, inside the lines, as the play steers
          // him in the jump, until his feet leave the floor; on from there at what he left it
          // with: nobody steers in the air)
          const hang = K.hangOf(p, H.GRAVITY),
            secure = def.markers.secure,
            at = K.arcAt(
              s.ball,
              Math.min(
                s.ball.flight ? s.ball.flight.arrive : Infinity,
                s.tick + Math.round(K.timeAt(def, secure, hang)),
              ),
            ),
            bx = s.ball.flight ? at[0] : s.ball.x,
            bz = s.ball.flight ? at[2] : s.ball.z,
            [sx2, sz2] = K.reachSpot(p, def, bx, bz, H.AVERAGE_HEIGHT),
            [ix, iz] = e.inside({ ...p, x: sx2, z: sz2 }),
            up = Math.round(K.timeAt(def, def.markers.leave, hang)),
            down = Math.round(K.timeAt(def, land, hang)),
            r = [...B.runToStop(p, ix, iz, up / 60, 0)],
            k = HM.keptIn(e.floor, p, [r[0], r[1]]),
            lx = k[0] + r[2] * ((down - up) / 60) - p.x,
            lz = k[1] + r[3] * ((down - up) / 60) - p.z,
            lvx = r[2],
            lvz = r[3],
            // (down inside, and stopped on his legs from what he lands with before the line)
            landed = { ...p, x: p.x + lx, z: p.z + lz },
            out = e.outside(landed) || !real.call(e, p, landed.x, landed.z, lvx, lvz),
            ready = e.boardReady(p, 'rebound-jump');
          if (out) {
            over++;
            assert.equal(ready, null, `a jump from ${d} m off landing at ${(p.x + lx).toFixed(2)}`);
          } else {
            went++;
            assert.equal(ready, free, 'a jump landing inside he goes up in');
          }
        }
  } finally {
    e.stopsIn = real;
  }
  assert.ok(over > 0 && went > 0, `jumps over the line ${over}, inside ${went}`);
});

test("loop 16: a receiver whose hands go up while the throw is still in the passer's hands turns to the ball where it is", () => {
  const e = staged('fix-catch-windup', holding);
  assert.ok(e);
  const s = e.st,
    b = s.ball,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h);
  // (the man it goes to two metres off, his hands due up before it is out of the hand; no
  // flight on the ball, as after a whistle)
  const [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z);
  Object.assign(h, { vx: 0, vz: 0, move: 'idle', cursor: 0, since: s.tick });
  Object.assign(m, {
    x: h.x + ((rx - h.x) / l) * 2,
    z: h.z + ((rz - h.z) / l) * 2,
    vx: 0,
    vz: 0,
    move: 'idle',
    cursor: 0,
    since: s.tick,
  });
  b.flight = null;
  const think = AI.player;
  AI.player = (x, p, ...a) => (p === h || p === m ? undefined : think(x, p, ...a));
  try {
    assert.ok(e.pass(h, m, 'chest-pass'), 'the throw starts');
    s.catchAt = s.tick;
    e.step([]);
    assert.equal(b.holder, h.slot, 'still in his hands');
    assert.equal(s.catchAt, -1, 'his hands went up');
    const off = Math.abs(
      Math.atan2(
        Math.sin(Math.atan2(b.z - m.z, b.x - m.x) - m.aim),
        Math.cos(Math.atan2(b.z - m.z, b.x - m.x) - m.aim),
      ),
    );
    assert.ok(off < 0.3, `turned ${off.toFixed(2)} off the ball`);
  } finally {
    AI.player = think;
  }
});

test('loop 16: an inbounder lets his throw go as it plays, never held turning back to face the floor', () => {
  // (a throw from out of bounds: his legs keep to the man it goes to, the throw's own turn)
  const H = require(path.resolve(dir, 'live/hoops.js'));
  let seen = 0;
  for (let i = 0; i < 4; i++) {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch('fix-inbound-throw' + (i || ''), {
        restart: 'inbound-side',
        at: { x: 8.5, z: 7.62 },
        clockRuns: false,
      }),
    );
    const s = e.st,
      p = s.players[s.inbounder];
    let began = -1,
      move = '';
    for (let n = 0; n < 900 && !e.result && s.ball.state !== 'pass'; n++) {
      e.step([]);
      if (began < 0 && s.ball.state === 'held' && p.move !== 'stand-inbound')
        [began, move] = [s.tick, p.move];
    }
    if (began < 0 || s.ball.state !== 'pass') continue;
    seen++;
    assert.ok(
      s.tick - began <= H.HOOPS_MOVES[move].ticks,
      `${move} started tick ${began}, gone tick ${s.tick}`,
    );
  }
  assert.ok(seen > 0, 'an inbound thrown');
});

test('loop 16: a man out of bounds under the basket with his count running out heads out of the lane, not back into it', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    e = staged('fix-lane-baseline', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0],
    [rx] = e.rim(h.team),
    sx = Math.sign(rx),
    base = H.COURT.w / 2;
  const was = { x: m.x, z: m.z, lane: m.lane, exit: m.exit };
  try {
    // (on the end line under the rim, his center just inside it: his count runs)
    Object.assign(m, {
      x: sx * (base - m.radius * 0.5),
      z: 0,
      vx: 0,
      vz: 0,
      lane: H.LANE_SECONDS * 60 - 30,
      exit: null,
    });
    assert.ok(e.outside(m), 'his feet on the line');
    e.forget();
    AI.player(e, m, false);
    assert.ok(m.exit, 'he goes out of the lane');
    assert.ok(Math.abs(m.exit[1]) > H.LANE_HALF || sx * m.exit[0] < base - H.FT_LINE, 'out of it');
  } finally {
    Object.assign(m, was);
  }
});

test('loop 16: an opening tap nobody takes before it goes out: the team given the ball had it first, the other gets the arrow', () => {
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('fix-tip-out', { restart: 'tip', at: { x: 0, z: 0 }, clockRuns: false, calls }),
  );
  for (let n = 0; n < 3000 && !e.st.jumpTap && !e.result; n++) e.step([]);
  assert.ok(e.st.jumpTap, 'the ball is tapped');
  const tapper = e.st.possession,
    b = e.st.ball;
  // (the tap sent on hard over the sideline, past anyone's hands)
  // (the sidelines are 7.62 m off the middle)
  e.sendTo([b.x, 1, Math.sign(b.z || 1) * 10.6], 0.3, 'pass');
  for (let n = 0; n < 3000 && !e.result; n++) e.step([]);
  assert.ok(e.result, 'the ball goes dead');
  assert.notEqual(e.result.next.ball, tapper, 'out off the tap: the other team throws it in');
  // (the game runner gives the arrow to the other team, hoops-game.ts applyStretch)
  assert.equal(e.result.tip, e.result.next.ball, 'the team given the ball had it first');
});

test('loop 16: a man brakes to a stop on the spot he goes to, as his legs brake a tick at a time', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    M = require(path.resolve(dir, 'live/hoops-move.js'));
  const e = staged('fix-brake', holding);
  assert.ok(e, 'a stretch with men on the floor');
  const p = e.team(e.other(e.st.possession))[0],
    keep = { ...p };
  try {
    for (const v of [1.5, 4, 7]) {
      // (running straight on at `v`, sent to a spot just as far ahead as his plant stops him in)
      Object.assign(p, { x: 0, z: 0, vx: v, vz: 0, y: 0, facing: 0, pushOff: 0, want: [v, 0] });
      const d = B.stopIn(p, v, M.FLOOR);
      let most = 0;
      for (let n = 0; n < 600; n++) {
        B.goTo(p, d, 0, v, 0, M.FLOOR);
        most = Math.max(most, p.x);
        if (n > 3 && Math.abs(p.vx) < 1e-9) break;
      }
      assert.ok(most <= d + 1e-3, `${v} m/s: never past the spot (${(most - d).toFixed(4)} m)`);
      assert.ok(Math.abs(p.x - d) < 0.005, `${v} m/s: stops on it (${(p.x - d).toFixed(4)} m off)`);
      assert.ok(Math.abs(p.vx) < 1e-6, `${v} m/s: stopped`);
    }
  } finally {
    Object.assign(p, keep);
  }
});

// ---------------------------------------------------------------------------------------------
// Audit after the NCAA rules audit

const K2 = () => require(path.resolve(dir, 'live/hoops-run.js')),
  Hh2 = () => require(path.resolve(dir, 'live/hoops.js'));
/** Everyone put down where they are told, standing, and seen there. */
const putDown = (e, o, x, z) => {
  Object.assign(o, { x, z, vx: 0, vz: 0, want: [0, 0], toward: null, move: 'idle', cursor: 0 });
};

test("a pass is caught by the man it is thrown to, turned to it or not; only his ball security drops one, the catcher's lost ball", () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js'));
  // one roll on his ball security: about one in a hundred for an average man, fewer for a surer
  // pair of hands
  assert.ok(Math.abs(O.dropChance({ skill: { keep: 50 } }) - 0.01) < 1e-9);
  assert.ok(O.dropChance({ skill: { keep: 80 } }) < O.dropChance({ skill: { keep: 30 } }));
  const play = (drop, back) => {
    const e = staged('fix-fumble', holding);
    assert.ok(e);
    atChest(e);
    const s = e.st,
      h = s.players[s.ball.holder],
      a = s.attack[h.team],
      mate = mates(e, h)[0];
    for (const o of s.players) putDown(e, o, -a * 12, (o.slot - 5) * 1.5);
    putDown(e, h, a * 6, -3);
    putDown(e, mate, a * 6, 3);
    h.facing = Math.atan2(mate.z - h.z, mate.x - h.x);
    // (his back to the passer, or facing him)
    mate.facing = Math.atan2(h.z - mate.z, h.x - mate.x) + (back ? Math.PI : 0);
    s.ball.state = 'held';
    e.forget();
    const was = O.dropChance;
    O.dropChance = () => drop;
    try {
      assert.ok(e.pass(h, mate, 'chest-pass'), 'the pass');
      let lost = null;
      for (let n = 0; n < 90 && !lost; n++) {
        e.step([]);
        if (s.ball.state === 'loose' && s.poke) lost = { ...s.poke };
        if (s.ball.holder === mate.slot) break;
      }
      return { lost, caught: s.ball.holder === mate.slot, mate };
    } finally {
      O.dropChance = was;
    }
  };
  for (const back of [false, true]) {
    const sure = play(0, back);
    assert.ok(sure.caught && !sure.lost, `caught, ${back ? 'his back to it' : 'facing it'}`);
  }
  const dropped = play(1, true);
  assert.deepEqual(
    { by: dropped.lost.by, on: dropped.lost.on, kind: dropped.lost.kind, how: dropped.lost.how },
    { by: -1, on: dropped.mate.slot, kind: 'lost-ball', how: 'drop' },
  );
});

test('audit: a held ball before the arrow is set is jumped by the two men tied up', () => {
  const e = staged('fix-held', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => o.spot !== 5);
  s.u.arrow = '';
  s.tipped = '';
  e.heldBall(h, d);
  assert.equal(s.next.restart, 'tip');
  assert.deepEqual(s.next.jumpers, [h.id, d.id]);
  // the next stretch: they jump it, not the men who get their hands highest
  const setup = S.sampleStretch('fix-held-jump', { restart: 'tip' }),
    guard = setup.lineups.Home.find((l) => l.spot === 1).player.id,
    wing = setup.lineups.Away.find((l) => l.spot === 2).player.id;
  setup.jumpers = [guard, wing];
  const j = new HE.HoopsLive();
  j.start(setup);
  assert.equal(j.tipper('Home').id, guard);
  assert.equal(j.tipper('Away').id, wing);
});

test('audit: the shot clock resets as a try touches the ring, stopped until someone has it', () => {
  const e = staged(
    'fix-ring',
    (x) =>
      !!x.st.shot &&
      // (out of his hands, on its way: a try still in them can yet never go up)
      x.st.ball.state === 'shot' &&
      !!x.st.ball.flight &&
      !x.st.shot.free &&
      // (and not fouled: the whistle goes on it)
      x.st.shot.foul < 0 &&
      !x.st.shot.make &&
      !!x.st.plan &&
      x.st.plan.ring >= 0 &&
      !x.st.shot.iron &&
      x.st.tick < x.st.plan.ring,
    // (a miss: a make is dead through the net. A stretch ends at its first dead ball, a foul or
    // a turnover as often as a try: as many as it takes to see one)
    3000,
    20,
  );
  assert.ok(e, 'a try on its way to the ring');
  const s = e.st,
    K = K2(),
    by = s.shot.by;
  // (nobody but the shooter anywhere near it: nothing gets a hand or a body to it on its way)
  let k = 0;
  for (const o of s.players)
    if (o.slot !== by)
      putDown(
        e,
        o,
        (k++ % 2 ? 1 : -1) * 2,
        (o.team === s.players[by].team ? -1 : 1) * (Hh2().COURT.h / 2 - 0.6),
      );
  s.shotClock = K.ticksOf(3);
  const from = e.events.length;
  while (s.shot && !s.shot.iron) e.step([]);
  assert.ok(
    s.shot?.iron,
    `it touched the ring (${e.events
      .slice(from)
      .map((v) => v.t)
      .join(' ')}; ${s.phase} ${s.ball.state})`,
  );
  assert.equal(s.shotClock, K.ticksOf(Hh2().SHOT_CLOCK));
  assert.equal(s.shotClockRuns, false);
});

test('audit: a pass to a man a step inside half court is a pass; behind it at the catch is not', () => {
  const e = staged('fix-half', holding);
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    a = s.attack[h.team],
    mate = mates(e, h)[0];
  for (const o of s.players) putDown(e, o, a * 12, (o.slot - 5) * 1.5);
  putDown(e, h, a * 5, -3);
  h.facing = Math.atan2(3 - h.z, -h.x);
  s.ball.state = 'held';
  const at = (x) => {
    putDown(e, mate, a * x, 3);
    mate.facing = Math.atan2(h.z - mate.z, h.x - mate.x);
    e.forget();
  };
  // his feet a step clear of the line, standing: the staff throws it to him
  at(mate.radius + 0.3);
  assert.ok(!e.overAndBack(h, mate, 'chest-pass'));
  assert.ok(e.passWays(h, mate).length > 0, 'a way to get it to him');
  // running back over the line, his feet behind it where it meets him: never (standing at it,
  // he steps up into the front court to meet it)
  at(1);
  // (on his run, no spot he is stopping at: body.ts goneTo)
  Object.assign(mate, { vx: -a * 6, want: [-a * 6, 0], move: 'run', toward: null });
  mate.facing = Math.atan2(0, -a);
  assert.ok(e.overAndBack(h, mate, 'chest-pass'));
  assert.equal(e.passWays(h, mate).length, 0);
});

test('audit: a staff rates a swap for every man of its five and the game makes each one that helps', () => {
  // (a game's stretch: its benches there to swap from)
  const G = require(path.resolve(dir, 'live/hoops-game.js')),
    AI = require(path.resolve(dir, 'live/hoops-ai.js')),
    g = new G.HoopsGame({
      home: S.sampleTeam('Home', 76),
      away: S.sampleTeam('Away', 74),
      seed: 'fix-swaps',
      people: [],
    }),
    e = new HE.HoopsLive();
  // (stretch after stretch of the game, the game keeping each, until a man has it in the half
  // court: the opening tip's stretch can end on a dead ball before anyone gets there)
  let held = false;
  for (let n = 0; n < 12 && !g.over && !held; n++) {
    const setup = g.begin();
    e.start(setup);
    for (let k = 0; k < 3000 && !e.result && !held; k++) {
      e.step([]);
      held = holding(e);
    }
    if (!held && e.result) g.apply(setup, e.result);
  }
  assert.ok(held, 'a man with the ball in the half court');
  // (the last trip of the game: twenty seconds left in the second half, rated as any other)
  e.st.period = 2;
  e.st.clock = 20 * 60;
  const next = { restart: 'inbound-side', ball: 'Home', at: { x: 8, z: 7.62 } },
    { swaps } = AI.nextCalls(e, next);
  for (const team of ['Home', 'Away']) {
    assert.equal(swaps[team].length, 5, `${team}: a verdict on each man`);
    assert.deepEqual(
      swaps[team].map((v) => v.out).sort(),
      e
        .team(team)
        .map((p) => p.id)
        .sort(),
    );
  }
  // the game makes every swap that raises its chance of winning, the most first, a man of the
  // bench in for one man only
  const [b1, b2] = g.enterable('Home'),
    [f1, f2, f3] = g.floor.Home,
    v = (out, inn, gain) => ({ out, in: inn, gain, settled: false, why: 'better' });
  g.swaps = { Home: [v(f1, b1.id, 0.01), v(f2, b2.id, 0.03), v(f3, b2.id, 0.02)] };
  assert.deepEqual(
    g.staffSubs('Home').map((x) => [x.out, x.in]),
    [
      [f2, b2.id],
      [f1, b1.id],
    ],
  );
});

test('staff: a staff swaps by ratings, fatigue and fouls the whole game, picturing nothing', () => {
  const G = require(path.resolve(dir, 'live/hoops-game.js')),
    AI = require(path.resolve(dir, 'live/hoops-ai.js')),
    g = new G.HoopsGame({
      home: S.sampleTeam('Home', 76),
      away: S.sampleTeam('Away', 74),
      seed: 'fix-rated-swaps',
      people: [],
    }),
    e = new HE.HoopsLive();
  e.start(g.begin());
  for (let k = 0; k < 200 && !e.result; k++) e.step([]);
  const s = e.st;
  s.period = 1;
  s.clock = 600 * 60;
  // nothing is pictured over the dead ball: no last-trip read, no swap or defense read kept
  assert.equal(AI.lastTrip, undefined);
  assert.equal(AI.staffReads, undefined);
  assert.ok(!('swapping' in s) && !('reading' in s), 'no swap or defense read');
  const next = { restart: 'inbound-side', ball: 'Home', at: { x: 8, z: 7.62 } },
    five = e.team('Home'),
    bench = s.u.bench.Home;
  // fresh legs all round: each man is worth what his fit at his spot says, the starters the most
  for (const p of five) p.energy = 1;
  for (const b of bench) b.energy = 1;
  const fresh = AI.ratedSwap(e, 'Home', next);
  assert.equal(fresh.verdicts.length, 5, 'a verdict on each man');
  for (const v of fresh.verdicts) {
    const p = five.find((q) => q.id === v.out),
      b = bench.find((q) => q.player.id === v.in);
    assert.equal(
      v.gain > 0,
      AI.ratedWorth(p.pos, b.player, 1) > AI.ratedWorth(p.pos, p, 1),
      `${v.out}: swapped only for a man worth more at his spot`,
    );
    // (what he gives over the man who would stand in: what fouling out costs a trip)
    assert.equal(
      fresh.edges[v.out] > 0,
      AI.ratedWorth(p.pos, p, 1) > AI.ratedWorth(p.pos, b.player, 1),
    );
  }
  // the best of the five spent: his worth falls with his legs, and a fresh man comes in for him
  const star = five.reduce((x, y) =>
    AI.ratedWorth(y.pos, y, 1) > AI.ratedWorth(x.pos, x, 1) ? y : x,
  );
  star.energy = 0;
  const tired = AI.ratedSwap(e, 'Home', next).verdicts.find((v) => v.out === star.id);
  const by = bench.find((q) => q.player.id === tired.in);
  assert.equal(
    tired.gain > 0,
    AI.ratedWorth(star.pos, by.player, 1) > AI.ratedWorth(star.pos, star, 0),
    'spent, he gives way to a fresh man worth more',
  );
  assert.ok(
    AI.ratedWorth(star.pos, star, 0) < AI.ratedWorth(star.pos, star, 1),
    'tired worth less',
  );
  // in foul trouble: the risk of fouling out at his own rate counts against him
  star.energy = 1;
  const clean = AI.ratedSwap(e, 'Home', next).verdicts.find((v) => v.out === star.id).gain;
  star.fouls = 4;
  s.u.played[star.id] = 300;
  const trouble = AI.ratedSwap(e, 'Home', next).verdicts.find((v) => v.out === star.id).gain;
  assert.ok(trouble > clean, `four fouls: the swap gains more (${trouble} > ${clean})`);
  // never after a make
  assert.equal(AI.ratedSwap(e, 'Home', { ...next, restart: 'after-make' }).verdicts, null);
});

test("staff: a staff picks its defense from the other five's ratings the whole game", () => {
  const AI = require(path.resolve(dir, 'live/hoops-ai.js'));
  const e = staged('fix-rated-defense', holding);
  assert.ok(e);
  const s = e.st,
    d = e.other(s.possession),
    them = e.team(s.possession),
    call = (id) => {
      s.u.calls[d].defense = id;
      return AI.ratedDefense(e, d);
    },
    rate = (three, finish) => {
      for (const p of them) Object.assign(p.skill, { three, finish });
    };
  // shooters: over the screens (a man staff), the 3-2 (a zone staff), from one pressing less
  rate(85, 55);
  assert.equal(call('man-under'), 'man-over');
  assert.equal(call('zone-23'), 'zone-32');
  // a defense pressing more already stays
  assert.equal(call('man-trap'), 'man-trap');
  // finishers: under the screens, the 2-3
  rate(55, 85);
  assert.equal(call('man-over'), 'man-under');
  assert.equal(call('zone-32'), 'zone-23');
  assert.equal(call('man-under'), 'man-under');
  // even: it keeps what it plays; a press is its whole game
  rate(70, 70);
  assert.equal(call('man-hedge'), 'man-hedge');
  rate(85, 55);
  assert.equal(call('press-221'), 'press-221');
});

test('audit: a staff weighs a set-play timeout at any point of the game, the first half too', () => {
  const e = staged('fix-timeout', (x) => holding(x) && x.st.period === 1);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  // (more timeouts than trips left: none is worth keeping for later, `timeoutKept`)
  s.u.timeouts = { Home: 999, Away: 999 };
  s.gained = h.team;
  e.timeoutValue = () => e.carryOn() + 1;
  e.staffTimeout();
  assert.equal(s.timeout, h.team);
});

test("audit: a person's stick runs his man where it points, over a line too", () => {
  const Mv = require(path.resolve(dir, 'live/hoops-move.js')),
    e = staged('fix-stick', holding);
  assert.ok(e);
  const s = e.st,
    p = s.players.find((o) => o.slot !== s.ball.holder),
    edge = Hh2().COURT.h / 2 - p.radius - 0.2,
    set = () => {
      Object.assign(p, { x: 0, z: edge, vx: 0, vz: 5, want: [0, 0], aim: null, pushOff: false });
      for (const o of s.players) if (o !== p) Object.assign(o, { x: 12, z: -8 + o.slot });
    };
  set();
  Mv.push(e.floor, p, 0, 7);
  const held = p.want[1];
  set();
  Mv.drive(e.floor, p, 0, 7);
  assert.ok(
    p.want[1] > held + 1,
    `the line holds the computer's man (${held}), never the stick's (${p.want[1]})`,
  );
});

test('audit: the play-by-play names a ball out of bounds and how a try was contested, and the official points', () => {
  const e = staged('fix-out', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    // (the lines of the steps played from here: each step's events are its own)
    seen = [];
  // his feet over the sideline with the ball: out on him, the other team's ball
  Object.assign(h, { z: Hh2().COURT.h / 2 + 0.6, vx: 0, vz: 0 });
  for (let n = 0; n < 5 && s.phase === 'live'; n++) {
    e.step([]);
    seen.push(...e.events);
  }
  const out = seen.find((v) => v.t === 'out');
  assert.ok(out, 'the ball out is in the play-by-play');
  assert.equal(out.by, h.slot);
  assert.equal(out.ball, e.other(h.team));
  assert.ok(
    s.refs.some((r) => r.move === 'ref-point'),
    'an official points the way of the throw-in',
  );
  // a try as it goes: the contest is in the play-by-play too
  const t = staged('fix-contest', (x) => x.events.some((v) => v.t === 'contest'));
  assert.ok(t, 'a try released');
  const c = t.events.find((v) => v.t === 'contest');
  assert.ok(c.cover >= 0 && c.cover <= 1);
});

test('out of bounds: a move that carries a dribbler keeps his feet and the ball beside him inside the lines', () => {
  const e = staged('fix-lands', holding);
  assert.ok(e);
  const s = e.st,
    H = Hh2(),
    h = s.players[s.ball.holder],
    a = s.attack[h.team];
  for (const o of s.players) putDown(e, o, -a * 12, (o.slot - 5) * 1.5);
  // (facing the rim along the sideline: the retreat dribble takes him straight back along it)
  const along = (z) => {
    putDown(e, h, a * 6, z);
    h.facing = a > 0 ? 0 : Math.PI;
    return AI.lands(e, h, 'retreat-dribble');
  };
  assert.ok(along(0), 'in the middle of the floor');
  // his middle 0.45 m off the sideline: his body inside it, the ball beside him not
  assert.ok(!along(H.COURT.h / 2 - 0.45), 'along the sideline, the ball beside him over it');
});

test('speed audit: a forecast key is the same number however its inputs are passed', () => {
  const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    bits = new Float64Array(1),
    words = new Uint32Array(bits.buffer),
    mix = (h) => {
      h ^= h >>> 16;
      h = Math.imul(h, 0x85ebca6b);
      h ^= h >>> 13;
      h = Math.imul(h, 0xc2b2ae35);
      return (h ^ (h >>> 16)) >>> 0;
    },
    // (the key as it has always been worked out, from a list of its numbers)
    was = (ns) => {
      let a = 0x9e3779b9 | 0,
        b = 0x85ebca6b | 0;
      for (const n of ns) {
        bits[0] = n;
        for (let j = 0; j < 2; j++) {
          const w = words[j];
          a = Math.imul(a ^ w, 0xcc9e2d51);
          a = (a << 15) | (a >>> 17);
          b = Math.imul(b ^ w, 0x1b873593);
          b = (((b << 13) | (b >>> 19)) + a) | 0;
          a = (a + Math.imul(b, 5) + 0xe6546b64) | 0;
        }
      }
      return mix(a ^ ns.length) * 2097152 + (mix(b ^ a) >>> 11);
    };
  for (let n = 1; n <= 18; n++) {
    const ns = Array.from(
      { length: n },
      (_, i) => (i % 3 ? i * 1.37 - 4 : -0) + (i === 5 ? NaN : 0),
    );
    assert.equal(HB.keyOf(...ns), was(ns), `${n} numbers`);
    assert.equal(HB.keyList(ns), was(ns), `${n} numbers in a list`);
  }
  const long = Array.from({ length: 40 }, (_, i) => i / 7);
  assert.equal(HB.keyList(long), was(long), 'a list of any length');
  assert.throws(() => HB.keyOf(...long), /more than 18/);
});

test('speed audit: the safest way read stops on a way that cannot be safer, and comes to the same way', () => {
  // (in the half court, his men up with him and on the floor: none of them behind half court,
  // where a pass back to him is over and back, `overAndBack`, nor the inbounder still out of
  // bounds after his throw-in, `outside`)
  const e = staged(
    'fix-safest',
    (x) =>
      holding(x) &&
      mates(x, x.st.players[x.st.ball.holder]).every(
        (o) => x.inFront(o.team, o.x) && !x.outside(o),
      ),
  );
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    pick = (ways, ok, best) => {
      let w = null;
      for (const v of ways) if (ok(v.move) && v.risk < best) [w, best] = [v, v.risk];
      return w;
    },
    blind = new Set(['no-look-pass', 'behind-back-pass']);
  let read = 0;
  for (const o of mates(e, h)) {
    // every way read in full, the safest picked from them as the callers pick it
    const all = e.passWays(h, o);
    if (!all.length) continue;
    read++;
    const safe = pick(all, () => true, 1),
      got = e.safePass(h, o);
    assert.equal(got.risk, safe ? safe.risk : 1, `the safest risk to ${o.slot}`);
    assert.equal(got.lost, safe ? safe.lost : 1, `its pick to ${o.slot}`);
    assert.equal(got.ours, safe ? safe.ours : 0, `its loose ball to ${o.slot}`);
    const sure = pick(all, (m) => !blind.has(m) && m !== 'alley-oop-throw', 1),
      way = e.passWay(h, o);
    assert.equal(way.move, sure ? sure.move : 'chest-pass', `the surest way to ${o.slot}`);
    assert.equal(way.risk, sure ? sure.risk : 1);
    // (the pruned read leaves out only ways no safer than the safest)
    const pruned = e.passWays(h, o, null, { best: Infinity, ok: () => true }),
      first = pick(all, () => true, Infinity);
    for (const v of pruned)
      assert.deepEqual(
        v,
        all.find((w) => w.move === v.move),
        `${v.move} read the same`,
      );
    assert.equal(pick(pruned, () => true, Infinity).move, first.move, 'the safest kept');
  }
  assert.ok(read >= 2, 'ways read to his men');
});

test('speed audit: a miss is worth no less and no more than all its boards one way or the other', () => {
  const e = staged('fix-missrange', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    r = e.releaseOf(h, e.pickShot(h));
  for (const t of [r.t, r.t + 0.4]) {
    // (all its boards one way, `boardFresh`, or the other, `handOver`)
    const lo = -e.handOver(h.team, t),
      hi = e.boardFresh(h.team);
    assert.ok(lo <= hi);
    const all = [
      e.missValue(h, r, t),
      ...e.team(e.other(h.team)).map((d) => e.missValue(h, r, t, d)),
    ];
    for (const v of all) assert.ok(v >= lo - 1e-12 && v <= hi + 1e-12, `${lo} <= ${v} <= ${hi}`);
  }
});

test('the play-by-play has each pass thrown with its kind and the risk the passer read on it', () => {
  const e = staged('fix-passread', (x) =>
    x.events.some((v) => v.t === 'pass' && v.risk !== undefined),
  );
  assert.ok(e, 'a pass thrown');
  const v = e.events.find((x) => x.t === 'pass' && x.risk !== undefined);
  assert.ok(typeof v.move === 'string');
  assert.ok(v.risk >= 0 && v.risk <= 1 && v.lost >= 0 && v.lost <= v.risk + 0.01);
});

test('speed audit: a loose ball flown on from a short read is the same flight as flown long at once', () => {
  const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    K = K2();
  for (const [from, v] of [
    [
      [1, 3.2, 0.4],
      [2.5, 1.5, -0.8],
    ],
    [
      [-11.5, 3.1, 0.2],
      [0.6, -2, 3.1],
    ],
    [
      [4, 0.5, 6],
      [-1, 6, 2],
    ],
  ]) {
    const long = HB.fly(from, v, HB.LONGEST).path,
      on = HB.flying(from, v),
      short = K.flyOn(on.f, 90, on.path).slice();
    assert.deepEqual(short, long.slice(0, short.length), 'the short read is its start');
    assert.deepEqual(K.flyOn(on.f, HB.LONGEST, short), long, 'flown on, the whole flight');
  }
});

// ---------------------------------------------------------------------------------------------
// The passing audit: every read of a pass runs the play's own code

const Bd = () => require(path.resolve(dir, 'live/hoops-body.js'));

test('pass audit: a bounce pass is thrown to come up to his waist (or the highest it can, sooner, `bounceChoice`), the height it is read to', () => {
  const K = K2();
  // (staged holds until one throws a bounce pass that gets out of his hands into the air: a man
  // of theirs in its way at the release knocks it loose before it flies)
  let checked = false;
  for (const seed of ['fix-bounce-height', 'fix-bounce-height-b', 'fix-bounce-height-c']) {
    // (free to throw now: in no move of his own he has to finish first, `can`)
    const e = staged(seed, (x) => holding(x) && x.can(x.st.players[x.st.ball.holder]));
    if (!e) continue;
    const s = e.st,
      h = s.players[s.ball.holder];
    atChest(e);
    const spread = e.passSpread;
    e.passSpread = () => 0;
    let thrown = null,
      planned = null;
    try {
      for (const o of mates(e, h)) {
        // (a man far enough off that the throw is in the air at a tick's end: one a step away
        // has it in his hands the tick it leaves)
        if (Math.hypot(o.x - h.x, o.z - h.z) < 3) continue;
        const b = e.bounceFor(h, o, Math.hypot(o.x - h.x, o.z - h.z));
        if (!b) continue;
        if (!e.pass(h, o, 'bounce-pass')) continue;
        [thrown, planned] = [o, b];
        break;
      }
      if (!thrown) continue;
      for (let n = 0; n < 120 && s.ball.state !== 'pass' && h.move === 'bounce-pass'; n++)
        e.step([]);
      if (s.ball.state !== 'pass') continue;
      const f = s.ball.flight,
        [, y] = K.arcAt(s.ball, f.arrive);
      let want = e.catchHeight('bounce-pass', thrown);
      // (his waist, or a throw that comes in lower, the highest it can, when that gets there
      // sooner: the read flies the same throw, `bounceThrow`)
      assert.ok(planned.up <= want + 1e-9, `planned up at ${planned.up}`);
      if (planned.up < want - 1e-9) want = planned.up;
      assert.ok(
        Math.abs(y - want) < 0.2,
        `comes to him at ${y.toFixed(2)}, read at ${want.toFixed(2)}`,
      );
      checked = true;
      break;
    } finally {
      e.passSpread = spread;
    }
  }
  assert.ok(checked, 'a bounce pass thrown and in the air');
});

/** Him with the ball at (sx*3, -3), the man it goes to at (sx*3, 3), the rest far off. */
function laneStage(seed) {
  const e = staged(seed, holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h),
    sx = Math.sign(h.x) || 1;
  // (squared up in his triple threat, never still finishing his catch: his throw's windup is the
  // pass's own)
  Object.assign(h, {
    x: sx * 3,
    z: -3,
    vx: 0,
    vz: 0,
    facing: Math.PI / 2,
    move: 'triple-threat',
    cursor: 0,
    since: s.tick,
    want: [0, 0],
    toward: null,
    pushOff: 0,
  });
  Object.assign(m, {
    x: sx * 3,
    z: 3,
    vx: 0,
    vz: 0,
    facing: -Math.PI / 2,
    cutTo: null,
    want: [0, 0],
    toward: null,
    pushOff: 0,
  });
  for (const o of s.players)
    if (o !== h && o !== m) Object.assign(o, { x: -sx * 10, z: o.slot - 5, vx: 0, vz: 0 });
  atChest(e);
  return { e, s, h, m, sx };
}

test('pass audit: a man standing in the middle of the lane is read as on it, every tick of its flight looked at', () => {
  const { e, h, m, sx } = laneStage('fix-midlane');
  const d = e.team(e.other(h.team))[0];
  Object.assign(d, {
    x: sx * 3 + 0.05,
    z: -0.75,
    vx: 0,
    vz: 0,
    want: [0, 0],
    facing: -Math.PI / 2,
    move: 'stance-defense',
    cursor: 0,
    cutTo: null,
  });
  // (read as sure of where he is as a read can be: on it every time; the passer's read of him is
  // the only doubt, as far off as it can be by then, `raceSpread`)
  const rs = e.raceSpread;
  e.raceSpread = () => 1e-3;
  let sure;
  try {
    sure = e.laneOf(h, m, 'chest-pass', null);
  } finally {
    e.raceSpread = rs;
  }
  assert.ok(sure.hit > 0.99, `read as on it: ${sure.hit}`);
  // and with that doubt, well more often on it than a man a few steps off its line
  const lane = e.laneOf(h, m, 'chest-pass', null);
  d.x += sx * 3;
  const off = e.laneOf(h, m, 'chest-pass', null);
  assert.ok(lane.hit > 0.5 && lane.hit > off.hit + 0.3, `on it ${lane.hit}, off it ${off.hit}`);
});

test('pass audit: a teammate in the lane who sees it coming catches it as his, fumbles it or has it off him', () => {
  const { e, h, m, sx } = laneStage('fix-mate-lane');
  const t = e.team(h.team).find((o) => o !== h && o !== m);
  Object.assign(t, {
    x: sx * 3 + 0.05,
    z: 0,
    vx: 0,
    vz: 0,
    want: [0, 0],
    toward: null,
    pushOff: 0,
    facing: -Math.PI / 2,
    move: 'idle',
    cursor: 0,
    cutTo: null,
  });
  const lane = e.laneOf(h, m, 'chest-pass', null);
  assert.ok(lane.hit > 0.5, `it gets to him: ${lane.hit}`);
  assert.ok(lane.ours > 0.5, `and is his team's mostly: ${lane.ours}`);
});

test('pass audit: the man on him gets his hands up a reaction after he ends his dribble', () => {
  const e = staged(
    'fix-hands-up',
    (x) =>
      x.st.phase === 'live' &&
      x.st.ball.state === 'dribble' &&
      x.st.ball.controller >= 0 &&
      x.team(x.other(x.st.possession)).some((o) => x.guards(o, x.st.players[x.st.ball.controller])),
  );
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.controller],
    d = e.team(e.other(h.team)).find((o) => e.guards(o, h));
  // (up on him, within his hands-up range)
  Object.assign(d, { x: h.x + 1, z: h.z, cover: -1, mark: h.slot });
  e.pickUp(h);
  assert.equal(e.standing(d), 'stance-defense', 'not yet seen');
  s.tick += Math.ceil(Bd().reactionOf(d) / (1 / 60)) + 1;
  assert.equal(e.standing(d), 'hands-up', 'seen, a reaction later');
});

test('pass audit: a standing man steps to the ball from the release in the read at the windup and in the throw', () => {
  const e = staged('fix-meet-step', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  for (const o of mates(e, h)) {
    // A stopped player can still have a destination or a run waiting to start.
    Object.assign(o, {
      vx: 0,
      vz: 0,
      want: [0, 0],
      ask: [0, 0],
      toward: null,
      run: null,
      cutTo: null,
      pushOff: 0,
    });
    const w = e.windupOf(h, o, 'chest-pass'),
      early = e.meetOf(h.x, h.z, o, 'chest-pass', h, w),
      // (thrown at the release from where the passer is then: `throwFrom`)
      [fx, fz] = e.throwFrom(h, w),
      late = e.meetOf(fx, fz, o, 'chest-pass', h, 0);
    // (the same spot, to the rounding of the sums that get there)
    for (const k of [0, 1])
      assert.ok(Math.abs(early.at[k] - late.at[k]) < 1e-9, `${o.slot} met at the same spot`);
    assert.ok(Math.abs(early.air - late.air) < 1e-9);
  }
});

test('pass audit: a tired man reads a pass out of the hand as quick as a rested one (tired is only his body)', () => {
  const e = staged('fix-tired-read', holding);
  assert.ok(e);
  const s = e.st,
    d = e.team(e.other(s.possession))[0];
  d.energy = 0.2;
  s.passTick = s.tick;
  s.passBlind = false;
  const lag = Bd().reactionOf(d);
  assert.ok(Math.abs(lag - d.react / 60) < 1e-12, 'his own reaction, tired or not');
  s.tick = s.passTick + Math.floor(lag * 60) - 1;
  assert.equal(e.seesPass(d), false, 'not yet');
  s.tick = s.passTick + Math.ceil(lag * 60) + 1;
  assert.equal(e.seesPass(d), true, 'a reaction later');
  assert.equal(HE.passSeenIn(d, true), 2 * lag, 'two after a no-look');
});

test("pass audit: a read of a man's race is off by as much as the read of his reaction, less as the game goes on", () => {
  const e = staged('fix-react-spread', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    early = e.raceSpread(h, d, 0.5);
  s.tick += 60 * 1200;
  const late = e.raceSpread(h, d, 0.5);
  assert.ok(late < early, `${late} < ${early}`);
  // (his own reaction he knows: only what he can have changed since, never a misread of it)
  const lag = Bd().reactionOf(d),
    moved = Math.max(d.accel, d.plant) * Bd().legsLeft(d) * lag * (0.5 * lag + 0.5);
  assert.ok(
    Math.abs(e.raceSpread(d, d, 0.5) - Math.max(0.02, moved)) < 1e-12,
    'his own reaction he knows',
  );
});

test('pass audit: late or in a press the man on the inbounder stands up on him arms up, and the throw-in is read against them', () => {
  const AI = require(path.resolve(dir, 'live/hoops-ai.js')),
    Hh = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js'));
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('fix-inbound-arms', {
      restart: 'inbound-side',
      at: { x: 8, z: 7.62 },
      clockRuns: false,
      calls,
    }),
  );
  let s = e.st;
  for (let n = 0; n < 900 && s.inbounder < 0 && e.st.phase === 'set'; n++) e.step([]);
  s = e.st;
  assert.ok(s.inbounder >= 0, 'a man throwing it in');
  const ib = s.players[s.inbounder],
    d = e.team(e.other(ib.team)).find((o) => AI.manOf(e, o)?.slot === ib.slot);
  assert.ok(d, 'a man on him');
  // up on him is a spot he can stand at: just inside the line, his raised hands, out in front of
  // him toward the man, short of the boundary's plane
  const out = AI.upOut(d),
    [x, z] = AI.sagAt(e, ib, 0.4, 0, out);
  assert.ok(
    Math.abs(z) <= Hh.COURT.h / 2 - out + 1e-9 && Math.abs(x) <= Hh.COURT.w / 2 - out + 1e-9,
  );
  assert.ok(Math.hypot(x - ib.x, z - ib.z) < 1.2, `up on him: ${Math.hypot(x - ib.x, z - ib.z)}`);
  const m = Object.create(d);
  Object.assign(m, { x, z, facing: K.heading(ib.x - x, ib.z - z), move: 'hands-up', cursor: 0 });
  const r = Hh.HOOPS_MOVES['hands-up'].reach[0],
    [hx, , hz] = K.anchorPoint(m, r.at, Hh.AVERAGE_HEIGHT, m.dir),
    k = d.height / Hh.AVERAGE_HEIGHT;
  assert.ok(
    Math.abs(hz) + r.radius * k <= Hh.COURT.h / 2 + 1e-9 &&
      Math.abs(hx) + r.radius * k <= Hh.COURT.w / 2 + 1e-9,
    'his hands short of the plane',
  );
  // and the throw read with him up there is read against his raised hands: the man in his
  // arms-up stance is another what-if from the man as he stands
  const was = d.move,
    v = (move) => {
      d.move = move;
      try {
        return e.asIf(d, x, z, () => e.trial);
      } finally {
        d.move = was;
      }
    };
  assert.notEqual(v('hands-up'), v('stance-defense'));
});

test('pass audit: the book logs the risk the pass was chosen on', () => {
  // (free to throw now, so the plan read is the one he throws on, this tick: `can`; his coast
  // with it keeping him inside the lines, `coastsIn`, or he brakes first)
  const free = (x) => {
    if (!holding(x)) return false;
    const h = x.st.players[x.st.ball.holder],
      o = mates(x, h).find((m) => !x.overAndBack(h, m, x.passPlan(h, m).move));
    return x.can(h) && !!o && AI.coastsIn(h, x.passPlan(h, o).move);
  };
  const e = staged('fix-plan-risk', free);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    o = mates(e, h).find((m) => !e.overAndBack(h, m, e.passPlan(h, m).move)),
    plan = e.passPlan(h, o);
  assert.ok(e.pass(h, o), 'thrown the tick it is read');
  for (let n = 0; n < 120 && !e.events.some((v) => v.t === 'pass'); n++) e.step([]);
  const v = e.events.find((x) => x.t === 'pass');
  if (v && v.risk !== undefined && plan.risk >= 0 && v.move === plan.move)
    assert.equal(v.risk, Math.round(plan.risk * 100) / 100);
});

test("tip: the opening tap goes to the winning team's point guard, and he has it every time", () => {
  for (const seed of ['tip-a', 'tip-b', 'tip-c', 'tip-d', 'tip-e', 'tip-f', 'tip-g', 'tip-h']) {
    const e = new HE.HoopsLive();
    e.start(S.sampleStretch(seed, { restart: 'tip', calls }));
    const s = e.st;
    for (let n = 0; n < 3000 && !s.jumpTap && !e.result; n++) e.step([]);
    assert.ok(s.jumpTap, `${seed}: the ball is tapped`);
    const team = s.possession,
      pg = e.team(team).find((p) => p.spot === 1);
    assert.equal(s.receiver, pg.slot, `${seed}: tapped to the point guard`);
    for (let n = 0; n < 300 && s.ball.holder < 0 && !e.result; n++) e.step([]);
    assert.equal(s.ball.holder, pg.slot, `${seed}: the point guard has it`);
  }
});

test('pass mix: a throw from over his head takes the time to bring the ball up there, and a two-hand throw off the dribble the gather first', () => {
  const Hh = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js'));
  const e = staged('fix-raise', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0];
  // (facing him: no turn in any of it)
  h.facing = Math.atan2(m.z - h.z, m.x - h.x);
  const rel = (k) => Hh.HOOPS_MOVES[k].markers.release / 60;
  atChest(e);
  // at his chest: the gather done, the raise still to do
  assert.ok(Math.abs(e.windupOf(h, m, 'chest-pass') - (rel('chest-pass') - Hh.GATHER / 60)) < 1e-9);
  assert.ok(
    Math.abs(e.windupOf(h, m, 'overhead-pass') - (rel('overhead-pass') - Hh.GATHER / 60)) < 1e-9,
  );
  assert.ok(
    e.windupOf(h, m, 'overhead-pass') - e.windupOf(h, m, 'chest-pass') >= Hh.RAISE / 60 - 1e-9,
    'bringing it up over his head is no free time',
  );
  // up over his head already: from there
  K.place(s.ball, h, 'overhead', Hh.ANCHORS, Hh.AVERAGE_HEIGHT);
  assert.ok(
    Math.abs(
      e.windupOf(h, m, 'overhead-pass') - (rel('overhead-pass') - (Hh.GATHER + Hh.RAISE) / 60),
    ) < 1e-9,
  );
  // the raise as fast as a jump shot brings it up to its set point, over that much farther
  assert.ok(Hh.RAISE > 10 && Hh.RAISE < 20, `raise ${Hh.RAISE}`);
});

test('pass mix: on the dribble a person can push it on off the bounce to a man in front of him, quicker than taking it into both hands', () => {
  const e = staged(
    'fix-push-pass',
    (x) =>
      x.st.phase === 'live' &&
      x.st.ball.state === 'dribble' &&
      x.st.ball.controller >= 0 &&
      x.inFront(x.st.possession, x.st.players[x.st.ball.controller].x),
  );
  assert.ok(e, 'a man dribbling in the front court');
  const Hh = require(path.resolve(dir, 'live/hoops.js'));
  const s = e.st,
    b = s.ball,
    h = s.players[b.controller],
    m = mates(e, h).sort(
      (a, c) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(c.x - h.x, c.z - h.z),
    )[0];
  // (standing where he is: a man running off meets it farther out than a push off the bounce
  // carries, so it is no way to him)
  Object.assign(m, { vx: 0, vz: 0, want: [0, 0], cutTo: null, pushOff: 0 });
  h.facing = Math.atan2(m.z - h.z, m.x - h.x);
  // off the bounce: no gather into both hands, so it is out sooner than any two-hand throw
  const push = e.windupOf(h, m, 'dribble-pass'),
    chest = e.windupOf(h, m, 'chest-pass');
  assert.ok(Math.abs(push - Hh.HOOPS_MOVES['dribble-pass'].markers.release / 60) < 1e-9);
  assert.ok(push < chest, `push ${push} chest ${chest}`);
  e.forget();
  // thrown: the ball stays in the hand he dribbles with, never both
  const hand = h.dribble.hand;
  assert.ok(e.pass(h, m, 'dribble-pass'), 'the push starts');
  assert.equal(b.anchor, hand === 'left' ? 'dribble-top-left' : 'dribble-top-right');
  assert.equal(h.dribble, null, 'his dribble is over');
});

test('pass mix: a throw let go from one hand has one arm behind it', () => {
  const e = staged('fix-one-arm', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0];
  // (the speed out of the hand over the same flat path: a one-hand push off the bounce against
  // a chest pass, by their strokes and arms)
  const l = 8;
  assert.ok(e.airOf('dribble-pass', l, m, h) > e.airOf('chest-pass', l, m, h), 'slower');
});

test('loose ball: a tired man sees the ball change his own reaction later in play, as the read races him', () => {
  const e = staged('fix-tired-sight', holding);
  assert.ok(e);
  const s = e.st,
    d = e.team(e.other(s.possession))[0];
  d.energy = 0.2;
  const lag = Bd().reactionOf(d),
    was = s.sight;
  try {
    // (the ball comes loose now: a new flight in the ball's sight)
    const change = { tick: s.tick, flight: null, state: 'loose', controller: -1 };
    s.sight = [{ tick: s.tick - 1000, flight: null, state: 'held', controller: 0 }, change];
    const now = s.tick;
    assert.ok(Math.abs(lag - d.react / 60) < 1e-12, 'his own reaction, tired or not');
    s.tick = now + Math.ceil(lag * 60) - 1;
    assert.notEqual(e.ballSeen(d), change, 'not yet');
    s.tick = now + Math.ceil(lag * 60);
    assert.equal(e.ballSeen(d), change, 'a reaction later');
    s.tick = now;
  } finally {
    s.sight = was;
  }
});

test('pass audit: a hand on a pass is read against how hard the ball is going where it gets to it', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js'));
  const { e, h, m, sx } = laneStage('fix-grab-speed');
  // (a man standing in its way down the lane, his hands to it)
  const d = e.team(e.other(h.team))[0];
  Object.assign(d, {
    x: sx * 3 + 0.3,
    z: 1.5,
    vx: 0,
    vz: 0,
    want: [0, 0],
    facing: -Math.PI / 2,
    move: 'stance-defense',
    cursor: 0,
    cutTo: null,
  });
  const pick = O.pickChance,
    asked = [];
  O.pickChance = (p, speed, square, depth) => {
    asked.push(speed);
    return pick(p, speed, square, depth);
  };
  let lane;
  try {
    lane = e.laneOf(h, m, 'chest-pass', null);
  } finally {
    O.pickChance = pick;
  }
  assert.ok(asked.length > 0, 'his hands read');
  assert.ok(lane, 'a lane read');
  // each hand read against how hard the throw is going where it gets to it (worked out from the
  // throw, `laneFlight`: as hard as it left the hand along the floor, under gravity up and down),
  // never how hard it left the hand
  // (the throw the read worked out, `laneSeen`)
  const { flown: f, u } = e.laneSeen.at(-1),
    speed = (k) => Math.hypot(...f.v(k, u[0], u[1])),
    launch = speed(0);
  for (const v of asked) {
    let near = Infinity;
    for (let k = 0; k <= 1; k += 0.0005) near = Math.min(near, Math.abs(speed(k) - v));
    assert.ok(Number.isFinite(v) && near < 1e-3, `${v}: how hard it goes somewhere down the lane`);
  }
  assert.ok(
    asked.some((v) => Math.abs(v - launch) > 1e-6),
    `${asked} against ${launch}: read where it gets to him`,
  );
});

/** The man with the ball 7 m out straight in front of the rim, the rest far off the play. */
function halfCourt(seed) {
  const e = staged(seed, holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    a = s.attack[h.team],
    [rx] = e.rim(h.team);
  Object.assign(h, { x: rx - a * 7, z: 0, vx: 0, vz: 0, facing: a > 0 ? 0 : Math.PI });
  for (const o of s.players)
    if (o !== h)
      Object.assign(o, { x: -a * 12, z: o.slot - 5, vx: 0, vz: 0, want: [0, 0], cutTo: null });
  return { e, s, h, a, rx };
}

test('half court: a man with two in front of him splits them through a gap, and goes round them with none', () => {
  for (const [z1, z2, split] of [
    [-1, 1, true],
    [-0.3, 0.3, false],
  ]) {
    const { e, h, a } = halfCourt('fix-split');
    const [d1, d2] = e.team(e.other(h.team));
    for (const [d, along, z] of [
      [d1, 1.1, z1],
      [d2, 1.3, z2],
    ])
      Object.assign(d, {
        x: h.x + a * along,
        z,
        vx: 0,
        vz: 0,
        facing: a > 0 ? Math.PI : 0,
        move: 'stance-defense',
        cursor: 0,
      });
    const line = e.driveLine(h),
      z = (line.past ?? line.rim)[1];
    // (a gap between them his body goes through: his line between them; shoulder to shoulder,
    // round the outside of the two, whichever side beats them best, never into the other man
    // beside him)
    if (split) assert.ok(z > z1 && z < z2, `between them: ${z}`);
    else assert.ok(z < z1 || z > z2, `round them: ${z}`);
  }
});

test('half court: a ball screen the man on the ball shades is rejected: the drive goes the other way, off no hip', () => {
  const { e, h, a } = halfCourt('fix-reject');
  const d = e.team(e.other(h.team))[0],
    scr = e.team(h.team).find((o) => o !== h);
  // (the screener on his +z side; his man over on that side of him, shading it: ice)
  Object.assign(scr, { x: h.x + a * 0.8, z: 1, vx: 0, vz: 0 });
  Object.assign(d, {
    x: h.x + a * 1,
    z: 0.45,
    vx: 0,
    vz: 0,
    facing: a > 0 ? Math.PI : 0,
    move: 'stance-defense',
    cursor: 0,
  });
  const line = e.driveLine(h),
    to = line.past ?? line.rim;
  assert.ok(to[1] < 0, `the open side, away from the screen: ${to[1]}`);
  assert.equal(AI.usesScreen(e, h, scr, to), false, 'rejected');
  assert.equal(AI.usesScreen(e, h, scr, [to[0], 1]), true, 'the screen side uses it');
});

test('half court: a man coming off a screen away from the ball reads where to end his cut once', () => {
  const { e, s, h, a } = halfCourt('fix-curl');
  const [p, scr] = e.team(h.team).filter((o) => o !== h);
  Object.assign(p, { x: h.x + a * 4, z: -6, vx: 0, vz: 0 });
  Object.assign(scr, { x: h.x + a * 4.5, z: -3.4, vx: 0, vz: 0 });
  const to = { x: 7.6, z: -4.2 },
    j = { act: { do: 'cut', to, kind: 'curl' }, at: s.tick, to, set: -1, done: false };
  // (no screen for him: nothing to read)
  assert.equal(AI.offScreenEnd(e, p, j), null);
  assert.ok(!j.read);
  s.screens.push({
    by: scr.slot,
    for: p.slot,
    kind: 'down',
    x: scr.x,
    z: scr.z,
    aimed: true,
    set: -1,
    until: Number.MAX_SAFE_INTEGER,
    played: '',
    playedBy: [],
    guard: -1,
  });
  try {
    const read = AI.offScreenEnd(e, p, j);
    assert.ok(j.read, 'read');
    if (read) assert.ok(Number.isFinite(read.x) && Number.isFinite(read.z));
    assert.equal(AI.offScreenEnd(e, p, j), null, 'once');
  } finally {
    s.screens.pop();
  }
});

test('half court: a ball screen the man on the ball got through, back in front of him, is set again on his other side once', () => {
  const { e, s, h, a } = halfCourt('fix-rescreen');
  const d = e.team(e.other(h.team))[0],
    scr = e.team(h.team).find((o) => o !== h);
  // (his man back between him and the rim, the screener still at his hip)
  Object.assign(d, { x: h.x + a * 1.1, z: 0, vx: 0, vz: 0, move: 'stance-defense', cursor: 0 });
  Object.assign(scr, { x: h.x + a * 0.3, z: 0.9, vx: 0, vz: 0 });
  s.drive = -1;
  // (each seen where he is put: the screener reads the man on the ball where his eyes have him)
  // (planted half a second ago, both of them a reaction on from it: never before the stretch
  // began)
  assert.ok(s.tick >= 30);
  const t = s.tick,
    act = { do: 'screen', for: h.spot, at: { x: 8.2, z: 0.9 }, kind: 'ball' },
    j = { act, at: t - 30, to: { x: 8.2, z: 0.9 }, set: t - 30, done: false },
    sc = {
      by: scr.slot,
      for: h.slot,
      kind: 'ball',
      x: scr.x,
      z: scr.z,
      aimed: true,
      set: t - 30,
      until: Number.MAX_SAFE_INTEGER,
      played: 'under',
      playedBy: [d.slot],
      guard: d.slot,
    };
  scr.job = j;
  // (his only screen: none left over from the stretch, `screenJob` plays the first of his)
  for (let i = s.screens.length - 1; i >= 0; i--)
    if (s.screens[i].by === scr.slot) s.screens.splice(i, 1);
  s.screens.push(sc);
  try {
    AI.screenJob(e, scr, j, act);
    assert.equal(sc.again, true, 'set again');
    assert.equal(sc.aimed, false);
    assert.equal(scr.job.set, -1, 'he goes to set it');
    assert.equal(scr.job.act.at.z, -0.9, 'on the other side');
    // (and only once)
    Object.assign(sc, { aimed: true, set: t - 30, played: 'under' });
    scr.job = { ...scr.job, set: t - 30 };
    AI.screenJob(e, scr, scr.job, scr.job.act);
    assert.notEqual(scr.job.set, -1, 'not a third time');
  } finally {
    s.screens.splice(s.screens.indexOf(sc), 1);
  }
});

test('no-look: the man it is thrown to is fooled by the look as the defense is: his hands go to it only once he sees it', () => {
  const e = staged('fix-no-look-mate', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h).sort(
      (a, c) => Math.hypot(c.x - h.x, c.z - h.z) - Math.hypot(a.x - h.x, a.z - h.z),
    )[0];
  atChest(e);
  let thrown = false;
  for (let n = 0; n < 60 && !thrown; n++) {
    thrown = e.pass(h, m, 'no-look-pass');
    if (!thrown) e.step([]);
  }
  assert.ok(thrown, 'the no-look starts');
  const CATCHES = new Set(['catch', 'catch-low', 'catch-high']);
  let saw = false;
  for (let n = 0; n < 240 && s.ball.holder !== m.slot && !e.result; n++) {
    e.step([]);
    if (s.ball.state !== 'pass') continue;
    if (CATCHES.has(m.move) && m.since >= s.passTick)
      assert.ok(e.seesPass(m), `hands up only once he sees it (tick ${s.tick - s.passTick})`);
    saw ||= e.seesPass(m);
  }
  // the read has him seeing it as late as the defense does
  assert.equal(HE.passSeenIn(m, true), 2 * Bd().reactionOf(m));
  void saw;
});

test('one rule: every read of a man reacting reads the one reaction', () => {
  // (the play's sight, body.ts reactionOf: no read works out its own, `p.react * TICK` and the
  // like)
  const fs = require('node:fs'),
    root = path.resolve(__dirname, '../lib/dynasty/live'),
    allowed = ['o.react * (1 + HB.gauss', 'const was = p.react', 'p.react = was'];
  for (const f of ['hoops-engine.ts', 'hoops-ai.ts', 'hoops-controls.ts', 'hoops-move.ts']) {
    const lines = fs.readFileSync(path.join(root, f), 'utf8').split('\n');
    lines.forEach((l, i) => {
      if (/^\s*(\/\/|\*|\/\*\*)/.test(l) || !/\b\w+\.react\b/.test(l)) return;
      assert.ok(
        allowed.some((a) => l.includes(a)),
        `${f}:${i + 1} reads a raw reaction: ${l.trim()}`,
      );
    });
  }
});

test('one rule: a pass read gives a defender hands only once he is free of his move, as play does', () => {
  // (play's `touch` takes a man free to move, K.free; the pass read the same, `committed`)
  const lost = (move) => {
    const e = staged('fix-busy-lane', holding);
    assert.ok(e);
    atChest(e);
    const s = e.st,
      h = s.players[s.ball.holder],
      o = mates(e, h).sort(
        (a, c) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(c.x - h.x, c.z - h.z),
      )[0],
      d = e.team(e.other(h.team))[0];
    // on the pass's line, halfway, turned to the ball
    Object.assign(d, {
      x: (h.x + o.x) / 2,
      z: (h.z + o.z) / 2,
      vx: 0,
      vz: 0,
      move,
      cursor: 0,
      facing: Math.atan2(h.z - o.z, h.x - o.x),
    });
    return e.safePass(h, o).lost;
  };
  const free = lost('stance-defense'),
    busy = lost('stumble');
  assert.ok(busy <= free + 1e-9, `stumbling, no hands to it (${busy} vs ${free})`);
});

test('a throw-in is thrown squared to the man: never behind the back or without looking', () => {
  const e = staged('fix-inbound-look', holding);
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    was = { state: s.ball.state, inbounder: s.inbounder };
  try {
    s.ball.state = 'dead';
    s.inbounder = h.slot;
    for (const o of mates(e, h))
      for (const w of e.passWays(h, o))
        assert.ok(
          !['no-look-pass', 'behind-back-pass'].includes(w.move),
          `${w.move} on a throw-in`,
        );
  } finally {
    s.ball.state = was.state;
    s.inbounder = was.inbounder;
  }
});

test('three seconds: with less of his count left than getting out takes, the man with it goes up with it', () => {
  const e = staged('fix-lane-stuck', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team);
  Object.assign(h, { x: rx - Math.sign(rx) * 2, z: rz, vx: 0, vz: 0 });
  h.lane = 1;
  assert.equal(AI.laneStuck(e, h), false, 'his count just started: time to get out');
  h.lane = H.LANE_SECONDS * 60 - 2;
  assert.equal(AI.laneStuck(e, h), true, 'two ticks left: no getting out');
  assert.equal(e.laneLeft(h, 0) < AI.laneOut(e, h), true);
});

test('three seconds: his way out of the lane is given, his time to the nearest spot past its line, no legs played forward', () => {
  const e = staged('fix-lane-steer', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    a = s.attack[h.team],
    x = rx - a * 2,
    was = s.players.map((o) => [o.x, o.z, o.vx, o.vz]);
  try {
    for (const o of s.players) if (o !== h) Object.assign(o, { x: -a * 10, z: 0, vx: 0, vz: 0 });
    Object.assign(h, { x, z: rz, vx: 0, vz: 0 });
    const alone = AI.laneOut(e, h);
    assert.ok(alone > 0 && alone < H.LANE_SECONDS, `alone ${alone}`);
    // already going hard out the side: his momentum is in the answer, so out sooner
    Object.assign(h, { vz: h.top * 0.8 });
    e.trial++;
    const going = AI.laneOut(e, h);
    assert.ok(going < alone, `going ${going} vs standing ${alone}`);
    Object.assign(h, { vz: 0 });
    e.trial++;
    // the bodies in the paint change nothing: his time there is his own
    const ring = s.players.filter((o) => o !== h);
    ring.forEach((o, i) => {
      const t = (i / ring.length) * 2 * Math.PI;
      Object.assign(o, { x: x + Math.cos(t) * 0.95, z: rz + Math.sin(t) * 0.95, vx: 0, vz: 0 });
    });
    e.trial++;
    assert.equal(AI.laneOut(e, h), alone);
    assert.equal(e.inLane(h.team, x, rz), true);
    assert.equal(e.inLane(h.team, x, rz + H.LANE_HALF + 0.5), false);
  } finally {
    s.players.forEach((o, i) => ([o.x, o.z, o.vx, o.vz] = was[i]));
  }
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  assert.ok(!/function detour\(/.test(src), 'no read of its own for a way round the bodies');
});

test('no step-forward reads: legs, moves and coasts are given in closed form, never played a tick at a time', () => {
  const fs = require('node:fs'),
    read = (f) => fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live', f), 'utf8'),
    files = [
      'hoops-body.ts',
      'hoops-move.ts',
      'hoops-ai.ts',
      'hoops-engine.ts',
      'hoops-controls.ts',
    ];
  for (const f of files) {
    const src = read(f);
    for (const gone of [
      'legsAhead',
      'legsUntil',
      'aheadTicks',
      'runPath',
      'stepLegs',
      'B.ahead(',
      'export function ahead(',
    ])
      assert.ok(!src.includes(gone), `${f} still has ${gone}`);
  }
  // the move's run and the coast: no tick loop inside either
  const move = read('hoops-move.ts'),
    body = (name) => {
      const at = move.indexOf(`export function ${name}(`),
        end = move.indexOf('\n}\n', at);
      return move.slice(at, end);
    };
  for (const name of ['moveRun', 'coastGo', 'legsBy'])
    assert.ok(!/for \(|while \(/.test(body(name)), `${name} plays ticks`);
  // a coast given equals the braking summed tick by tick
  const p = staged('fix-lane-steer', holding).st.players[0],
    brake = M.brakeOf(p);
  for (const [v, ticks, leave] of [
    [6, 40, Infinity],
    [6, 10, Infinity],
    [6, 40, 12],
    [0.05, 5, Infinity],
  ]) {
    let go = 0,
      w = v;
    for (let i = 1; i <= ticks; i++) {
      if (i <= leave) w = Math.max(0, w - brake);
      go += w / 60;
    }
    const [g, left] = M.coastGo(p, v, ticks, leave);
    assert.ok(Math.abs(g - go) < 1e-9 && Math.abs(left - w) < 1e-12, `${v} ${ticks} ${leave}`);
  }
});

test('a thrower behind the end line is out of bounds, never in the lane: no three seconds on him', () => {
  const e = staged('fix-lane-steer', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    a = s.attack[h.team],
    rz = e.rim(h.team)[1],
    end = H.COURT.w / 2,
    m = e.team(h.team).find((o) => o !== h),
    was = [m.x, m.z, m.lane];
  try {
    assert.equal(e.inLane(h.team, a * (end - 0.5), rz), true, 'just inside the end line');
    assert.equal(e.inLane(h.team, a * (end + 0.5), rz), false, 'behind the end line');
    // (Washington's center at 4:38 of a first half: called for three seconds standing to throw
    // it in under his own rim)
    Object.assign(m, { x: a * (end + 0.5), z: rz, lane: 10 * 60 });
    assert.notEqual(e.lingered(), m);
    assert.equal(m.lane, 0);
  } finally {
    [m.x, m.z, m.lane] = was;
  }
});

test('step-outs: a move that coasts him only starts if his coast stops inside the lines', () => {
  const e = staged('fix-coast-line', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    side = Math.sign(h.z) || 1;
  // a stride off the sideline, still going at it
  // (up the floor from the baseline, wherever the stretch had him)
  const x = s.attack[h.team] * 8;
  Object.assign(h, { x, z: side * (H.COURT.h / 2 - 0.6), vx: 0, vz: side * 4 });
  assert.equal(AI.lands(e, h, 'pump-fake'), false, 'coasting over the line: no pump fake');
  Object.assign(h, { x, z: side * (H.COURT.h / 2 - 3), vx: 0, vz: 0 });
  assert.equal(AI.inRoom(e, h, h.x, h.z), true);
});

test("step-outs: a man a defender carries over the line before he can stop is the defender's foul", () => {
  const e = staged('fix-forced-out', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    side = Math.sign(h.z) || 1,
    fouls = d.fouls;
  Object.assign(h, { z: side * (H.COURT.h / 2 + 0.1), vx: 0, vz: 0, y: 0 });
  s.forced[h.slot] = { by: d.slot, until: s.tick + 10 };
  // (what the call puts in the book, nothing of the stretch before it)
  const was = e.events.length;
  e.rules();
  const tail = e.events.slice(was);
  assert.ok(
    tail.some((x) => x.t === 'foul' && x.by === d.slot),
    'his foul',
  );
  assert.ok(!tail.some((x) => x.t === 'turnover'), 'no turnover on the man put out');
  assert.equal(d.fouls, fouls + 1);
  // and the read of a push sees it: one at the line toward it carries him out
  assert.equal(e.carriedOut(h, 0, side * 2), true);
  Object.assign(h, { z: 0 });
  assert.equal(e.carriedOut(h, 0, 0.3), false);
});

test("reads of a miss: the box out runs the play's own pick and spot, and nobody races to where it lands", () => {
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    ),
    body = (name) => {
      const a = src.indexOf(`  ${name}(`),
        b = src.indexOf('\n  }\n', a);
      return src.slice(a, b);
    };
  // no read pictures a boxed floor: the miss read is the rebounders' ratings at the spot
  assert.equal(src.indexOf('  private boxOut('), -1, 'no boxed-floor read');
  // where a man goes for it is the book's spot, nothing raced for it
  assert.ok(!/timeTo|caromRace|caromGuess/.test(body('caromFor')), 'no race to where it lands');
  // the play's box out and every read of one go off where the miss comes down (no race inside it)
  const ai = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  assert.ok(/boxOutFor\(e, p, \{ x: mx, z: mz \}, true\)/.test(ai));
});

test('playtest: a miss comes down by the book: long off a long shot, short off a short one, on the weak side', () => {
  const e = staged('fix-carom-look', (x) => !!x.st.shot && x.st.ball.state === 'shot');
  assert.ok(e, 'a shot in the air');
  const s = e.st,
    [rx, rz] = e.rim(s.players[s.shot.by].team),
    out = -Math.sign(rx);
  // a three from the right wing: long, off the far side
  const [lx, lz] = HE.missSpot(rx + out * 5, rz + 4.5, rx, rz),
    // a short jumper from the same side: short
    [sx, sz] = HE.missSpot(rx + out * 2, rz + 1.8, rx, rz);
  assert.ok(Math.sign(lz - rz) === -1 && Math.sign(sz - rz) === -1, 'off the weak side');
  const far = Math.hypot(lx - rx, lz - rz),
    near = Math.hypot(sx - rx, sz - rz);
  assert.ok(far > near + 1, `long ${far.toFixed(2)} m, short ${near.toFixed(2)} m`);
  assert.ok(Math.abs(far - HE.REBOUND_LONG * Math.hypot(5, 4.5)) < 1e-9, 'as long as the shot');
  assert.ok(near >= HE.REBOUND_NEAR - 1e-9, 'never in under the rim');
  // a man going after it goes to the nearest point of that ring to him, when it comes down
  const p = s.players.find((o) => o.slot !== s.shot.by),
    go = e.caromFor(p),
    m = e.missNow();
  assert.ok(go && m, 'a spot');
  assert.ok(Math.abs(Math.hypot(go.x - rx, go.z - rz) - Math.hypot(m.x - rx, m.z - rz)) < 0.5);
  assert.equal(go.tick, m.tick, 'when it comes down');
  assert.ok(m.tick >= s.tick, 'not before now');
});

test("reads of a dunk and a foul run the play's own release and steering", () => {
  const e = staged('fix-dunk-foul', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx);
  Object.assign(h, { x: rx - sx * 1.2, z: rz, vx: sx * 3, vz: 0 });
  const them = e.team(e.other(h.team));
  for (const o of them) {
    Object.assign(o, { x: -sx * 12, z: 6, vx: 0, vz: 0, want: [0, 0] });
  }
  // Keep the player's default two-hand preference fixed while measuring the defender's arrival.
  h.finishStyle.dunk = require(
    path.resolve(dir, 'live/basketball-rim-finishes.mjs'),
  ).rimFinishes.find((take) => take.move === 'dunk-two-hand' && take.approach === 'standing').id;
  assert.equal(e.finishMove(h, true), 'dunk-two-hand', 'nobody near: both hands');
  // a man off to the side of his way in: one hand away from him when he gets to where the dunk
  // goes up before it comes out of his hands, as the play's release has it (spring and pace)
  const B = require(path.resolve(dir, 'live/hoops-body.js'));
  for (const dz of [0.6, 1, 1.5, 2, 3, 4]) {
    Object.assign(them[0], { x: rx + sx * 0.3, z: rz + dz });
    const at = e.releaseOf(h, 'dunk-two-hand', [h.x, h.z, h.vx, h.vz]),
      want = B.timeTo(them[0], at.bx, at.bz) < at.t ? 'dunk-one-hand' : 'dunk-two-hand';
    assert.equal(e.finishMove(h, true), want, `${dz} m off`);
  }
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.ok(!/m\.release \?\? 0\) \* TICK/.test(src), 'no raw release ticks for a dunk');
});

test('playtest: the foul to catch up is the man guarding the ball: his reaction, his rated run to a grab of him, the grab', () => {
  const e = staged('fix-foul-race', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    team = e.other(h.team),
    B = require(path.resolve(dir, 'live/hoops-body.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    TICK = require(path.resolve(dir, 'live/core.js')).TICK,
    contact = HE.MOVES['steal-reach'].markers.contact * TICK,
    on = e.team(team).find((d) => e.guards(d, h));
  assert.ok(on, 'a man on the ball');
  // the man guarding him is the one who fouls him, however near another of them is
  const other = e.team(team).find((d) => d !== on);
  const was = { x: other.x, z: other.z };
  try {
    Object.assign(other, { x: h.x + 0.8, z: h.z });
    assert.equal(e.fouler(team, h), on, 'his own man fouls him');
    const dx = h.x - on.x,
      dz = h.z - on.z,
      l = Math.hypot(dx, dz),
      reach = on.radius + h.radius + on.arm,
      k = l > reach ? (l - reach) / l : 0,
      run = k > 0 ? B.timeTo(on, on.x + dx * k, on.z + dz * k) : B.reactionOf(on),
      want = Math.max(TICK, Math.min(run + contact, K.secondsOf(s.shotClock)));
    assert.ok(Math.abs(e.foulIn(team) - want) < 1e-12, 'his reaction, his run, the grab');
  } finally {
    Object.assign(other, was);
  }
  // nothing chased or played forward for it
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    ),
    body = src.slice(
      src.indexOf('  private foulIn('),
      src.indexOf('  /** For the book: what the fouler'),
    );
  assert.ok(!/steerAhead|foulTime|FOUL_MEN/.test(body), 'rated, not steered');
  assert.ok(!/FOUL_MEN|foulTime/.test(src), 'no chase left');
  // the play sends the same man
  const defense = liveSrc('hoops-team-defense.ts');
  assert.match(
    defense,
    /const foulBy =[\s\S]{0,120}?e\.mustFoul\(team\)\s*\? e\.fouler\(team, h\)\.slot\s*: -1;/,
    'the defense calls once and picks the same man',
  );
  assert.match(defense, /if \(h && d\.slot === foulBy\) return target\('foul'/);
});

test('the call to foul to catch up is made afresh on every tick it is asked, the same for every ask of that tick', () => {
  const e = staged('fix-foul-call', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    team = e.other(h.team);
  s.period = 2;
  s.score[h.team] = (s.score[team] ?? 0) + 3;
  let made = 0;
  const catchUp = e.catchUp;
  e.catchUp = function (...a) {
    made++;
    return catchUp.apply(this, a);
  };
  const t0 = s.tick;
  try {
    const go = e.mustFoul(team);
    assert.equal(made, 2, 'both ways weighed');
    assert.equal(e.mustFoul(team), go, 'the same call for the tick');
    assert.equal(made, 2, 'once a tick');
    for (let i = 1; i <= 3; i++) {
      s.tick = t0 + i;
      e.mustFoul(team);
      assert.equal(made, 2 + 2 * i, 'made afresh on the next tick, never held for a reaction');
    }
  } finally {
    e.catchUp = catchUp;
    s.tick = t0;
    e.forget();
  }
});

test('playtest: who gets where first is rated in closed form (reaction, wrong way killed, first step to top speed), nothing kept or played forward', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    body = src('hoops-body.ts');
  assert.ok(!/RUNS|HOLDS|readRun|holdOf/.test(body), 'no runs or holds kept');
  const e = staged('fix-rated-legs', holding);
  assert.ok(e);
  const m = { ...e.st.players[0], x: 0, z: 0, vx: 0, vz: 0, y: 0, vy: 0, want: [0, 0] },
    stand = B.timeTo(m, 5, 0);
  // (standing: his reaction, then his run)
  assert.ok(stand > B.reactionOf(m) + 5 / m.top, `${stand}`);
  // going the right way he is there sooner; going the wrong way, later
  assert.ok(B.timeTo({ ...m, vx: 4 }, 5, 0) < stand, 'going that way');
  assert.ok(B.timeTo({ ...m, vx: -4 }, 5, 0) > stand, 'going away');
  assert.ok(B.timeTo({ ...m, vz: 4 }, 5, 0) > B.timeTo({ ...m, vx: 4 }, 5, 0), 'going across');
  // a quicker first step and a higher top speed get there sooner
  assert.ok(B.timeTo({ ...m, top: m.top * 1.1 }, 8, 0) < B.timeTo(m, 8, 0), 'top speed');
  assert.ok(B.timeTo({ ...m, accel: m.accel * 1.3 }, 3, 0) < B.timeTo(m, 3, 0), 'first step');
  // arriving stopped takes longer than running through; what he covers by then, all of it
  assert.ok(B.timeToStop(m, 5, 0) > stand, 'braking onto it');
  assert.ok(Math.abs(B.coverIn(m, 5, 0, stand) - 5) < 0.01, 'covers it by then');
  assert.ok(B.gapIn(m, 5, 0, stand / 2) > 0, 'short of it halfway');
});

test("a shot run into a body: where it goes on to, and what the play's hit leaves him", () => {
  const e = staged('fix-shot-body', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    them = e.team(e.other(h.team));
  for (const o of them) {
    Object.assign(o, { x: -sx * 12, z: 6, vx: 0, vz: 0, want: [0, 0], toward: null });
  }
  Object.assign(h, { x: rx - sx * 3, z: rz, vx: sx * 5, vz: 0, facing: sx > 0 ? 0 : Math.PI });
  const open = e.releaseOf(h, 'layup');
  // a man stepping into his way as he goes (standing clear of it now, there by the time he is)
  const o = them[0],
    meet = 0.3;
  Object.assign(o, {
    x: h.x + sx * 1.2,
    z: rz + 1.5,
    vx: 0,
    vz: -1.5 / meet,
    want: [0, -1.5 / meet],
  });
  const met = e.releaseOf(h, 'layup');
  assert.ok(
    Math.abs(met.bx - h.x) < Math.abs(open.bx - h.x) - 0.1,
    `stopped short: ${met.bx} against ${open.bx}`,
  );
  // standing still where he was, he would never have met it: only the man going as he goes does
  Object.assign(o, { vx: 0, vz: 0, want: [0, 0] });
  const still = e.releaseOf(h, 'layup');
  assert.ok(Math.abs(still.bx - open.bx) < 1e-9, 'a body out of his way now and then');
});

test('a body too far off to touch his way changes nothing, its speed kept or not', () => {
  const me = {
      x: 0,
      z: 0,
      vx: 5,
      vz: 0,
      facing: 0,
      radius: 0.25,
      plant: 20,
      energy: 1,
      balance: 1,
      read: 0.5,
    },
    f = { unit: 1, footing: 1 },
    far = { x: 30, z: 4, vx: -3, vz: 0, radius: 0.25 },
    near = { x: 2, z: 0.3, vx: -3, vz: 0, radius: 0.25 };
  const way = (others) => (B.avoid(me, 6, 0, others, f), [...B.AVOIDED]);
  assert.deepEqual(way([far]), [6, 0]);
  assert.notDeepEqual(way([near]), [6, 0]);
  // (only the first `n` of the list are bodies: the steering's kept records past them aren't)
  B.avoid(me, 6, 0, [far, near], f, 1);
  assert.deepEqual([...B.AVOIDED], [6, 0]);
});

test("a man's legs read the angle det-math reads, to the last bits", () => {
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    DM = require(path.resolve(dir, 'det-math.js'));
  for (let i = 0; i < 4000; i++) {
    const a = (i / 4000) * 2 * Math.PI - Math.PI,
      r = 0.01 + (i % 37),
      x = r * Math.cos(a),
      z = r * Math.sin(a),
      want = z === 0 && x > 0 ? 0 : DM.atan2(z, x);
    assert.ok(
      Math.abs(K.heading(x, z) - want) <= 4 * Number.EPSILON * Math.max(1, Math.abs(want)),
      `${x},${z}: ${K.heading(x, z)} vs ${want}`,
    );
  }
  assert.equal(K.heading(0, 1), Math.PI / 2);
  assert.equal(K.heading(-1, 0), Math.PI);
});

test('the shot he goes up with is the textbook one for where he is, never priced', () => {
  const Hh = require(path.resolve(dir, 'live/hoops.js')),
    e = staged('fix-shot-pick', holding);
  assert.ok(e);
  const s = e.st,
    p = s.players[s.ball.holder],
    [rx, rz] = e.rim(p.team),
    out = -Math.sign(rx) || -1,
    seen = [];
  for (const d of [0.8, 1.6, 2.6, 3.6, 4.5, 6, 7.6]) {
    const x = rx + out * d,
      ways = e.shotsAt(p, x, rz, true);
    // (one shot, the same every read: a finish, a layup, a floater, a jumper or a three)
    assert.equal(ways.length, 1, `${d} m: ${ways}`);
    assert.ok(!['hook', 'fadeaway'].includes(ways[0]), `${d} m: a post shot off the dribble`);
    seen.push(ways[0]);
  }
  assert.equal(seen[seen.length - 1], 'three');
  // (in the lane off the dribble a floater; out of it a pull-up on the move, a jumper set)
  for (let d = 1; d < 7; d += 0.25) {
    const x = rx + out * d,
      [move] = e.shotsAt(p, x, rz + 2.5, false);
    if (Math.hypot(rx - x, 2.5) < Hh.AT_RIM || move === 'layup' || move === 'three') continue;
    assert.equal(move, e.inLane(p.team, x, rz + 2.5) ? 'floater' : 'pull-up', `${d} m`);
  }
  // nothing weighed to pick it
  let priced = 0;
  const la = e.lookAt;
  e.lookAt = (...a) => (priced++, la.apply(e, a));
  try {
    e.pickShot(p, false);
  } finally {
    e.lookAt = la;
  }
  assert.equal(priced, 0, 'no shot priced to pick one');
});

test('a shot type is skipped only when even its best case is no better than the best read', () => {
  const e = staged('fix-shot-bound', holding);
  assert.ok(e);
  const s = e.st,
    p = s.players[s.ball.holder],
    [rx, rz] = e.rim(p.team);
  for (const d of [1.2, 3.5, 5.5]) {
    const x = rx - Math.sign(rx) * d,
      z = rz + 0.5,
      three = e.threeAt(p.team, x, z, p.radius);
    for (const move of e.shotsAt(p, x, z, false)) {
      const r = e.releaseOf(p, move, [x, z, 0, 0]),
        v = e.lookAt(p, move, r, r.t, true, three);
      assert.ok(
        e.lookBound(p, move, r, r.t, true, three, Infinity) >= v - 1e-12,
        `${move} at ${d}: bound under the look`,
      );
    }
  }
});

test('a shot look reads its miss between losing the ball and keeping it, with no rebound played out', () => {
  const e = staged('fix-board-cell', holding);
  assert.ok(e);
  const s = e.st,
    p = s.players[s.ball.holder],
    [rx, rz] = e.rim(p.team);
  for (const r of [
    e.releaseOf(p, 'jumper', [rx - Math.sign(rx) * 4.5, rz, 0, 0]),
    e.releaseOf(p, 'three', [rx - Math.sign(rx) * 7.5, rz + 2, 0, 0]),
  ]) {
    const v = e.missValue(p, r, r.t),
      lo = -e.handOver(p.team, r.t),
      hi = e.boardFresh(p.team);
    assert.ok(v >= lo - 1e-12 && v <= hi + 1e-12, `${v} in [${lo}, ${hi}]`);
  }
  assert.equal(e.looseRace, undefined, 'no race');
});

test('the win chance is a closed form: more lead, the ball and less time left all help, a tie at the horn is even', () => {
  const e = staged('fix-win-chance', holding);
  assert.ok(e);
  const t = e.st.players[e.st.ball.holder].team,
    w = (lead, left, ball) => e.winChance(t, lead, left, ball);
  assert.equal(w(0, 0, true), 0.5, 'tied at the horn goes to overtime');
  assert.equal(w(1, 0, false), 1);
  assert.equal(w(-1, 0, true), 0);
  for (const left of [10, 60, 300, 1200]) {
    assert.ok(w(3, left, true) > w(0, left, true), `lead helps at ${left}`);
    assert.ok(w(0, left, true) > w(0, left, false), `the ball helps at ${left}`);
    assert.ok(w(0, left, true) > 0.5 && w(0, left, false) < 0.5);
  }
  assert.ok(w(5, 30, false) > w(5, 600, false), 'a lead is safer with less time left');
  assert.ok(Math.abs(w(0, 2400, true) - 0.5) < 0.05, 'a tie with the whole game left is near even');
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.ok(!/marginSwing/.test(src), 'no margin table played forward');
});

test('arriving stopped: how far he gets only grows with time, and gets him there', () => {
  const e = staged('fix-arrive-table', holding);
  assert.ok(e);
  const s = e.st,
    d = s.players[0],
    x = d.x + 5,
    z = d.z - 2,
    far = Math.hypot(5, 2);
  // (standing still: from a stand he only ever gets nearer)
  Object.assign(d, { vx: 0, vz: 0, want: null, pushOff: 0 });
  let was = -Infinity;
  for (let i = 0; i <= 300; i += 3) {
    const c = B.coverInStop(d, x, z, i / 60, 0);
    assert.ok(c >= was - 1e-9 && c <= far + 1e-9, `${i}: ${c}`);
    was = c;
  }
  assert.ok(Math.abs(was - far) < 1e-6);
});

test('a drive read again in a tick is the one read', () => {
  const e = staged('fix-drive-shared', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    a = e.attackValue(h),
    b = e.attackValue(h);
  assert.equal(a, b);
});

test("no pass read weighs a no-look or behind-the-back pass, the staff's or a person's", () => {
  const e = staged('fix-no-blind', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    blind = ['no-look-pass', 'behind-back-pass'],
    was = h.controlled;
  try {
    for (const controlled of [false, true]) {
      h.controlled = controlled;
      e.forget();
      for (const o of mates(e, h))
        for (const w of e.passWays(h, o)) assert.ok(!blind.includes(w.move), `${w.move} read`);
    }
  } finally {
    h.controlled = was;
  }
});

test('an overhead pass is read only from a hold, never off a live dribble', () => {
  const e = staged('fix-overhead-hold', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    was = { state: s.ball.state, controller: s.ball.controller };
  try {
    s.ball.state = 'dribble';
    s.ball.controller = h.slot;
    for (const o of mates(e, h))
      for (const w of e.passWays(h, o)) assert.notEqual(w.move, 'overhead-pass');
  } finally {
    Object.assign(s.ball, was);
  }
});

test("sets: a staff calls its sheet in turn; a person's call runs whatever", () => {
  const AI = require(path.resolve(dir, 'live/hoops-ai.js'));
  const e = staged('fix-set-once', holding);
  assert.ok(e, 'a man with the ball in the half court');
  const s = e.st,
    sheet = ['four-out', 'five-out', 'high-pick'],
    call = (last) => {
      s.u.calls.Home = { ...calls.Home, set: 'four-out', sets: sheet };
      s.lastSet.Home = last;
      delete s.called.Home;
      AI.newPossession(e, 'Home', false);
      return s.poss.set;
    };
  // the next on the sheet after the one called last, round again from the top
  assert.equal(call('four-out'), 'five-out');
  assert.equal(call('five-out'), 'high-pick');
  assert.equal(call('high-pick'), 'four-out');
  // a set a person called is run whatever the sheet
  s.u.calls.Home = { ...calls.Home, sets: sheet };
  s.called.Home = 'high-pick';
  AI.newPossession(e, 'Home', false);
  assert.equal(s.poss.set, 'high-pick');
});

test('sets: nobody prices a set; a set possession weighs no set', () => {
  const AI = require(path.resolve(dir, 'live/hoops-ai.js'));
  for (const gone of ['setValue', 'setRead']) assert.equal(AI[gone], undefined, gone);
  const e = staged('fix-set-free', holding);
  assert.ok(e, 'a man with the ball in the half court');
  const s = e.st;
  for (let k = 0; k < 240 && !e.result; k++) {
    e.step([]);
    for (const p of s.players)
      for (const what of ['set', 'set-on'])
        assert.ok(!('asks' in p) && !('served' in p), `${p.slot} weighed ${what} in turn`);
  }
});

test('a drive read reads each man in its way at each point once, running to it or standing', () => {
  const e = staged('fix-stop-once', holding);
  assert.ok(e, 'a man with the ball in the half court');
  const h = e.st.players[e.st.ball.holder],
    was = e.stopped.bind(e),
    seen = [];
  e.stopped = (p, o, x, z, wait) => {
    seen.push(`${o.slot}:${x}:${z}:${wait}`);
    return was(p, o, x, z, wait);
  };
  try {
    const v = e.thinking(h, () => e.attackValue(h));
    assert.equal(new Set(seen).size, seen.length, 'no stop read twice');
    assert.ok(Number.isFinite(v));
  } finally {
    e.stopped = was;
  }
});

test('sets: a denied passing window leaves time to complete the called action', () => {
  const e = staged('fix-set-step', holding);
  assert.ok(e, 'a man holding the ball in the half court');
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    mate = e.team(h.team).find((p) => p !== h);
  assert.ok(mate);
  const { newOffensePlan, advanceOffense } = require(
    path.resolve(dir, 'live/hoops-team-offense.js'),
  );
  const plan = newOffensePlan(h.team, 'four-out', s.tick, false);
  Object.assign(s.poss, { offense: plan, set: plan.set, flow: false, early: false });
  Object.assign(plan, { phase: 'set', stage: 0 });
  plan.routes[h.slot] = {
    action: { do: 'pass', to: mate.spot },
    points: [],
    cursor: 0,
    issued: s.tick,
    ready: true,
    done: false,
  };
  Object.assign(s.poss.caught, { tick: s.tick - 1 });
  e.clockLeft = () => 20;
  e.goingOn = () => 0;
  e.quality = () => -1;
  e.attackValue = () => -1;
  e.passPlan = () => ({ value: -Infinity, risk: 1 });
  e.pass = () => assert.fail('a denied pass is not thrown');
  h.think = s.tick;
  advanceOffense(e, plan);
  AI.player(e, h, false);
  assert.equal(plan.phase, 'set', 'a closed window during one read does not abandon the play');
  assert.equal(plan.stage, 0);
  s.tick += 5 * 60;
  advanceOffense(e, plan);
  assert.equal(plan.phase, 'continuity');
  assert.equal(s.ball.controller, h.slot);
});

test('a man going for a pass weighs his hands as deep as play takes them', () => {
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  // (both his reach from where he stops and his bent-down catch: the play's measure, `deepIn`,
  // on the ball as he sees it)
  assert.match(
    src,
    /depth: Math\.max\(bent, laneDeep\(e, p, see, last, bx, bz, 'catch-low', j\)\)/,
  );
  assert.match(
    src,
    /depth: Math\.max\(standing, laneDeep\(e, p, see, last, sx, sz, p\.move, j\)\)/,
  );
  assert.match(src, /return e\.deepIn\(m, see, j, last\)/);
  assert.match(src, /\(j\) => e\.flightSeen\(p, s\.tick \+ j\)/);
  // (and his call on it the one the passer reads him making: laneSpotOf, goesFor's laneGoes)
  const jump = src.slice(src.indexOf('function jumpLane('), src.indexOf('export type LaneSpot'));
  assert.match(jump, /c = laneSpotOf\(/);
  assert.match(jump, /speed = DM\.hypot\(b\.vx, b\.vy, b\.vz\)/);
  assert.match(jump, /goesFor\(e, p, c, speed\)/);
  assert.match(src, /p\.laidGo = laneGoes\(p\.laidPick\)/);
  assert.doesNotMatch(src, /function goUp\(|function worthGoing\(/);
});

test('free throws: every man walks out from under the basket to his place before the official hands the ball over', () => {
  const Hh = require(path.resolve(dir, 'live/hoops.js'));
  for (const seed of ['ft-walk-a', 'ft-walk-b', 'ft-walk-c']) {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch(seed, {
        restart: 'free-throw',
        at: { x: 5.79, z: 0 },
        clockRuns: false,
        calls,
        freeThrows: { shooter: 'Home-SF', count: 2, oneAndOne: false },
      }),
    );
    const s = e.st,
      a = s.attack[s.players[s.ft.shooter].team],
      rx = a * Hh.HOOP_X;
    // (everyone but the shooter where a shot and a foul at the rim leave them: around the
    // basket, inside the arc, and one run out past the end line behind it)
    let i = 0;
    for (const p of s.players)
      if (p.slot !== s.ft.shooter)
        Object.assign(
          p,
          i === 0
            ? { x: a * (Hh.COURT.w / 2 + 0.7), z: 0.3 + (i++, 0), vx: 0, vz: 0 }
            : { x: rx - a * (0.8 + (i % 3) * 1.1), z: -2.4 + (i++ % 5) * 1.2, vx: 0, vz: 0 },
        );
    s.ft.next = s.tick + 150;
    s.ft.waited = 0;
    let n = 0,
      waited = 0;
    for (
      ;
      n < 900 && s.ft && !e.events.some((v) => v.t === 'free-throw' || v.t === 'violation');
      n++
    ) {
      waited = s.ft.waited;
      e.step([]);
    }
    const v = e.events.find((x) => x.t === 'violation');
    assert.ok(!v, `${seed}: ${JSON.stringify(v)} after ${n} ticks`);
    assert.ok(waited < 5 * 60, `${seed}: the official waited ${waited} ticks`);
  }
});

test("free throws: a man going out behind the arc and a teammate coming to the lane don't lock up head on", () => {
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('ft-jam', {
      restart: 'free-throw',
      at: { x: 5.79, z: 0 },
      clockRuns: false,
      calls,
      freeThrows: { shooter: 'Home-SF', count: 2, oneAndOne: false },
    }),
  );
  const s = e.st,
    shooter = s.players[s.ft.shooter],
    team = shooter.team;
  // (where the game had each man when the whistle went, by the place he walks to: his man
  // going out behind the arc from the corner by the baseline, his teammate coming back to the
  // lane space past him the other way, the defense on its way to its spaces)
  const from = [
    [5.99, 0, 5.46, -2.1],
    [9.5, -2.5, 3.54, 0.76],
    [9, 3, 0.2, 2.44],
    [3.8, 2.25, 6.28, 2.09],
    [3.8, -2.25, 2.64, -1.67],
    [8.5, -0.5, 2.42, -0.53],
    [11, 1, 0.53, 1.95],
    [4.75, 2.25, 5.77, 1.79],
    [2.85, -2.25, 4.26, -1.53],
    [2.85, 2.25, 1.76, -0.02],
  ];
  for (const p of s.players) {
    const l = e.ftSpot(p),
      f = from.find(([x, z]) => Math.abs(x - l.x) < 0.02 && Math.abs(z - l.z) < 0.02);
    assert.ok(f, `${p.id} to (${l.x}, ${l.z})`);
    const [wx, wz] = e.court(team, f[2], f[3]);
    Object.assign(p, { x: wx, z: wz, vx: 0, vz: 0 });
  }
  s.ft.next = s.tick + 150;
  s.ft.waited = 0;
  // the man going out from beside the lane under the line heads out past the row of lane spaces
  // first, not along it into the men coming to them; from in the lane, up it past the line
  const Hh = require(path.resolve(dir, 'live/hoops.js')),
    out = s.players.find((p) => p.team === team && !e.lined(p) && e.ftSpot(p).z === 3),
    row = Math.abs(e.laneSpot(team, team, 1).z);
  e.step([]);
  let t = e.courtSpot(team, out.toward[0], out.toward[1]);
  assert.ok(
    Math.abs(t.z) > row + 2 * out.radius && Math.abs(t.x - 0.2) < 0.3,
    `straight out past the row: ${t.x}, ${t.z}`,
  );
  const [ix, iz] = e.court(team, 3, 0.5);
  Object.assign(out, { x: ix, z: iz, vx: 0, vz: 0 });
  e.step([]);
  t = e.courtSpot(team, out.toward[0], out.toward[1]);
  assert.ok(t.x > Hh.FT_LINE && Math.abs(t.z - 0.5) < 0.3, `up the lane: ${t.x}, ${t.z}`);
  for (
    let n = 0;
    n < 900 && s.ft && !e.events.some((v) => v.t === 'free-throw' || v.t === 'violation');
    n++
  ) {
    e.step([]);
    if (!s.crash)
      assert.ok(
        s.players.every((p) => p.move !== 'backpedal' && p.move !== 'slide'),
        'players walk forward to their shooting and lane spots',
      );
  }
  const v = e.events.find((x) => x.t === 'violation');
  assert.ok(!v, JSON.stringify(v));
  assert.ok(
    e.events.some((x) => x.t === 'free-throw'),
    'the free throw is taken',
  );
});

// ---- A pass read weighs every man ----

test('a pass read pictures every one of theirs, however far off its way', () => {
  const { e, h, m, sx } = laneStage('fix-lane-men');
  const them = e.team(e.other(h.team));
  them.forEach((d, i) =>
    Object.assign(d, {
      x: sx * 3 + (i + 1) * 0.8 * (i % 2 ? 1 : -1),
      z: -1 + i * 0.6,
      vx: 0,
      vz: 0,
      want: [0, 0],
      cutTo: null,
    }),
  );
  const seen = new Set(),
    rs = e.raceSpread;
  e.raceSpread = function (from, d, t) {
    if (d.team !== h.team) seen.add(d.slot);
    return rs.call(this, from, d, t);
  };
  try {
    e.laneOf(h, m, 'chest-pass', null);
  } finally {
    e.raceSpread = rs;
  }
  // (a thief nobody pictured is a pass read as safe that isn't: the read is a few distances a man,
  // so none is left out)
  assert.deepEqual([...seen].sort(), them.map((d) => d.slot).sort());
});

test('speed: a pass read pictures the man on the one it is thrown to, however far he is off its way', () => {
  const { e, h, m, sx } = laneStage('fix-lane-on-catch');
  const them = e.team(e.other(h.team)),
    d = them[0];
  // three of theirs right on the lane, the man on the catch well off it to the side
  them
    .slice(1, 4)
    .forEach((o, i) =>
      Object.assign(o, { x: sx * 3 + 0.2 * (i - 1), z: -1 + i, vx: 0, vz: 0, cutTo: null }),
    );
  Object.assign(d, { x: sx * 3 + sx * 3, z: 3, vx: 0, vz: 0, cutTo: null });
  const guards = e.guards;
  e.guards = (x, p) => (p.slot === m.slot ? x.slot === d.slot : guards.call(e, x, p));
  const seen = new Set(),
    rs = e.raceSpread;
  e.raceSpread = function (from, x, t) {
    if (x.team !== h.team) seen.add(x.slot);
    return rs.call(this, from, x, t);
  };
  try {
    e.laneOf(h, m, 'chest-pass', null);
  } finally {
    e.raceSpread = rs;
    e.guards = guards;
  }
  assert.ok(seen.has(d.slot), `the man on the catch pictured (${[...seen]})`);
});

test('speed: a free throw chance kept for a size and touch is the one worked out for them', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js'));
  const a = { height: 1.98, skill: { ft: 70, mid: 40 } },
    b = { height: 1.98, skill: { ft: 85, mid: 40 } },
    first = O.freeThrowChance(a);
  // another man's touch is his own chance, never the one kept for the first
  assert.notEqual(O.freeThrowChance(b), first);
  assert.equal(O.freeThrowChance(a), first);
  assert.equal(O.freeThrowChance({ height: 1.98, skill: { ft: 70, mid: 99 } }), first);
});

test('speed: the ball keeps where it lands as a field, emptied on a catch, never taken off it', () => {
  const e = staged('fix-land-field', holding);
  assert.ok(e);
  const b = e.st.ball;
  assert.ok('landX' in b && 'landZ' in b, 'the fields stay on the ball');
  assert.equal(b.landX, undefined);
  assert.equal(b.landZ, undefined);
});

test('a lob is never weighed from or to a man behind half court', () => {
  const { e, h, m } = laneStage('fix-no-backcourt-lob');
  const a = e.st.attack[h.team],
    kinds = () => e.passWays(h, m).map((w) => w.move);
  // both behind half court, a short throw (a lob's length) between them
  Object.assign(h, { x: -a * 6, z: -2, vx: 0, vz: 0 });
  Object.assign(m, { x: -a * 6, z: 2, vx: 0, vz: 0 });
  assert.ok(!kinds().includes('lob-pass'), 'no lob in the back court');
  // from behind half court to a man past it
  Object.assign(h, { x: -a * 1, z: 0 });
  Object.assign(m, { x: a * 2, z: 2 });
  assert.ok(!kinds().includes('lob-pass'), 'no lob from the back court');
});

test('a pass read counts a ball that comes loose as theirs; his own only a man of his who catches it', () => {
  const { e, h, m, sx } = laneStage('fix-loose-theirs');
  const d = e.team(e.other(h.team))[0];
  // one of theirs a stride off the line half way: his hand gets to it some of the time
  Object.assign(d, { x: sx * 3 + 0.6, z: 0, vx: 0, vz: 0, want: [0, 0], cutTo: null });
  const ways = e.passWays(h, m);
  assert.ok(ways.length, 'a way to him');
  assert.ok(
    ways.some((w) => w.risk > 0.01),
    'a hand on one of them',
  );
  // (nobody of his in the lane: nothing loose is his)
  for (const w of ways) assert.equal(w.ours, 0, `${w.move}: loose is theirs`);
});

test('shot read: it pictures the hands of every man of theirs who can reach the shot, however many', () => {
  const e = staged('fix-contest-men', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    them = e.team(e.other(h.team));
  const read = () => {
    // (the read rates each man's ways at it, engine ratedWays: null for a man a contest can't
    // reach)
    const hands = new Set(),
      rw = e.ratedWays;
    e.ratedWays = function (p, d, ...rest) {
      const o = rw.call(this, p, d, ...rest);
      if (o) hands.add(d.slot);
      return o;
    };
    try {
      e.quality(h);
    } finally {
      e.ratedWays = rw;
    }
    return hands;
  };
  // a packed floor round him: every one of them has a hand on it, each an arm's length off him
  // all round him (a man farther off goes for it only once he sees it go up, too late)
  them.forEach((d, i) =>
    // (standing there, his legs asked nothing: he stays put until he sees the shot)
    Object.assign(d, {
      x: h.x + 1.1 * Math.cos((2 * Math.PI * i) / them.length),
      z: h.z + 1.1 * Math.sin((2 * Math.PI * i) / them.length),
      vx: 0,
      vz: 0,
      want: [0, 0],
      ask: [0, 0],
      turnIn: 0,
    }),
  );
  assert.equal(read().size, them.length);
  // nobody near him (all of them a long way back): nobody is pictured
  them.forEach((d, i) =>
    Object.assign(d, { x: h.x - 20 * e.st.attack[h.team], z: i - 2, vx: 0, vz: 0 }),
  );
  assert.equal(read().size, 0);
});

test('speed: the man with the ball holds no beat while he is in a move he cannot leave', () => {
  const e = staged('fix-beat-busy', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  h.think = s.tick - 3;
  Object.assign(h, { move: 'jab-step', cursor: 1, since: s.tick - 1, y: 0 });
  assert.ok(!e.can(h));
  // (his own turn for his reaction not due: only his look could give him a beat)
  s.beat.last[h.slot] = s.tick;
  s.beat.by = [];
  e.deal();
  assert.ok(!s.beat.by[h.slot], 'busy: no look');
  Object.assign(h, { move: 'idle', cursor: 0, y: 0 });
  s.beat.last[h.slot] = s.tick;
  s.beat.by = [];
  e.deal();
  assert.ok(s.beat.by[h.slot], 'free: his look comes due');
});

// ---- 60 FPS: textbook reads where nothing needs picturing (Nov 23, the maintainer) ----

test('catch: off a catch away from the rim he goes up with his catch-and-shoot shot, read and played the same', () => {
  const Hh = require(path.resolve(dir, 'live/hoops.js'));
  const e = staged('fix-catch-shot', holding);
  assert.ok(e, 'a man with the ball in the half court');
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0],
    [rx, rz] = e.rim(m.team),
    out = Math.sign(-rx) || 1,
    spot = (d) => [rx + out * d, rz];
  // mid-range a set jumper, behind the line a three: never a fadeaway or a floater straight off it
  for (const [d, want] of [
    [4.5, 'jumper'],
    [7.6, 'three'],
  ]) {
    const [x, z] = spot(d);
    assert.equal(
      e.asIf(m, x, z, () => e.pickShot(m, true)),
      want,
      `${d} m out`,
    );
    // the read of the catch prices that one shot only
    let priced = 0;
    const q = e.quality;
    e.quality = (...a) => (priced++, q.apply(e, a));
    try {
      e.asIf(m, x, z, () => e.catchShot(m, 0.5));
    } finally {
      e.quality = q;
    }
    assert.equal(priced, 0, `${d} m out: no other shot weighed`);
  }
  // and in play: the man holding it off the catch, not put down since, shoots the same way
  if (e.offCatch(h) && Math.hypot(rx - h.x, rz - h.z) >= Hh.AT_RIM)
    assert.ok(['jumper', 'three'].includes(e.pickShot(h)), e.pickShot(h));
});

test('flow: a man in the flow takes the textbook spot, nothing pictured', () => {
  const PL = require(path.resolve(dir, 'live/hoops-plays.js')).PLACES,
    big = [PL.dunkerR, PL.dunkerL, PL.blockR, PL.blockL, PL.highPost],
    wide = [PL.top, PL.wingR, PL.wingL, PL.cornerR, PL.cornerL, PL.slotR, PL.slotL];
  const e = staged('fix-flow-spot', holding);
  assert.ok(e, 'a man with the ball in the half court');
  const s = e.st,
    h = s.players[s.ball.holder];
  let read = 0;
  const pv = e.passValue;
  e.passValue = (...a) => (read++, pv.apply(e, a));
  try {
    for (const p of mates(e, h)) {
      const to = AI.flowSpot(e, p, h);
      if (!to) continue;
      const cut = Math.abs(to.x - 1.3) < 1e-9 && Math.abs(Math.abs(to.z) - 1) < 1e-9;
      if (cut) continue;
      if (to === p.home) continue;
      assert.ok((p.spot >= 4 ? big : wide).includes(to), `${p.spot}: ${JSON.stringify(to)}`);
    }
  } finally {
    e.passValue = pv;
  }
  assert.equal(read, 0, 'no pass pictured');
});

test('cushion: the man on the ball plays a shooter (his own open three worth a point) an arm off him, a man who is not well off behind the arc, by his own rating', () => {
  const e = staged('fix-cushion-rated', holding);
  assert.ok(e, 'a man with the ball in the half court');
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === h);
  assert.ok(d, 'somebody guards him');
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    was = { ...h.skill },
    three = e.isThree,
    at = (out) => {
      e.isThree = () => out;
      s.beat.by[d.slot] = true;
      d.cushion = { ...d.cushion, man: -1 };
      return AI.cushionOf(e, d, h);
    };
  try {
    // the five around him better or worse never changes it: his own shot does
    for (const o of e.team(h.team)) if (o !== h) Object.assign(o.skill, { three: 99 });
    Object.assign(h.skill, { three: 99 });
    assert.ok(3 * O.openThreeChance(h) >= 1 && AI.shooter(h), 'a shooter');
    // (an arm off: his hand gets to the man's body, their two bodies and his arm between them)
    const arm = d.radius + h.radius + d.arm;
    assert.equal(AI.armOff(d, h), arm);
    assert.ok(Math.abs(at(true) - arm) < 1e-9, 'an arm off a shooter, whoever else shoots');
    Object.assign(h.skill, { three: 1 });
    assert.ok(!AI.shooter(h), 'no shooter');
    assert.ok(
      Math.abs(at(true) - (arm + AI.CUSHIONS[AI.CUSHIONS.length - 1])) < 1e-9,
      'well off a man who is not, behind the arc',
    );
    assert.ok(Math.abs(at(false) - arm) < 1e-9, 'an arm off anyone inside the arc');
    // nothing pictured to take it
    let priced = 0;
    const keep = { quality: e.quality, attackValue: e.attackValue };
    for (const k of Object.keys(keep)) e[k] = (...a) => (priced++, keep[k].apply(e, a));
    try {
      at(true);
    } finally {
      Object.assign(e, keep);
    }
    assert.equal(priced, 0);
  } finally {
    e.isThree = three;
    Object.assign(h.skill, was);
  }
});

test('pick-up: a man defense picks the ball up farther up the floor the more pressure its call plays', () => {
  const D = require(path.resolve(dir, 'live/hoops-plays.js')).DEFENSES,
    man = Object.values(D).filter((d) => d.summary?.family === 'man');
  assert.ok(man.length > 1);
  const sorted = [...man].sort((a, b) => a.summary.pressure - b.summary.pressure);
  for (let i = 1; i < sorted.length; i++)
    assert.ok(AI.pickUpLine(sorted[i]) >= AI.pickUpLine(sorted[i - 1]));
  assert.ok(AI.pickUpLine(sorted.at(-1)) > AI.pickUpLine(sorted[0]), 'the line moves with it');
});

test('throws: the textbook throw, a chest pass to a man spotted up, a bounce pass to a man posting up or cutting, a lob over a fronting man, the outlet long', () => {
  const { e, h, m, sx } = laneStage('fix-textbook-throw');
  const d = e.team(e.other(h.team)).find((o) => e.guards(o, m)) ?? e.team(e.other(h.team))[0],
    was = m.move;
  // (nothing else priced: only the throw he makes is read)
  const read = [],
    lane = e.passRisk;
  e.passRisk = (f, t, move, ...a) => (read.push(move), lane.call(e, f, t, move, ...a));
  try {
    assert.deepEqual(e.textbookThrows(h, m, false, true, false), [
      'chest-pass',
      'bounce-pass',
      'lob-pass',
    ]);
    assert.ok(!e.textbookThrows(h, m, false, false, false).includes('lob-pass'), 'no lob far');
    m.move = 'cut';
    assert.deepEqual(e.textbookThrows(h, m, false, true, false)[0], 'bounce-pass');
    m.move = 'post-up';
    // his man behind him: in to him on the bounce
    Object.assign(d, { x: m.x, z: m.z + 1.2, vx: 0, vz: 0 });
    const guards = e.guards;
    e.guards = (o, t) => (o === d && t === m) || guards.call(e, o, t);
    try {
      assert.equal(e.textbookThrows(h, m, false, true, true)[0], 'bounce-pass');
      // his man fronting him, between him and the ball: over him
      Object.assign(d, { x: m.x, z: m.z - 1.2 });
      assert.equal(e.textbookThrows(h, m, false, true, true)[0], 'lob-pass');
      // (too far for a touch pass: in on the bounce)
      assert.equal(e.textbookThrows(h, m, false, false, true)[0], 'bounce-pass');
    } finally {
      e.guards = guards;
    }
    assert.equal(e.textbookThrows(h, m, true, false, false)[0], 'outlet-pass');
    // a man spotted up gets a chest pass, the one throw read
    m.move = was;
    Object.assign(d, { x: -sx * 10, z: 0 });
    e.forget();
    read.length = 0;
    const ways = e.passWays(h, m).filter((w) => w.move !== 'alley-oop-throw');
    assert.deepEqual(
      ways.map((w) => w.move),
      ['chest-pass'],
    );
    assert.deepEqual(read, ['chest-pass'], 'one throw priced');
  } finally {
    e.passRisk = lane;
    m.move = was;
  }
});

test('finish: the textbook finish, a reverse only in along the baseline, a dunk when he gets up over the iron, a layup otherwise', () => {
  const e = staged('fix-textbook-finish', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    a = s.attack[h.team];
  // in front of the rim: one finish, his layup or his dunk
  const front = [rx - a * 1.2, rz, a * 2, 0];
  const one = e.finishes(h, front);
  assert.equal(one.length, 1, `one finish: ${one}`);
  assert.equal(one[0], e.finishMove(h, e.canDunk(h, front), front));
  assert.notEqual(one[0], 'reverse-layup');
  // in along the baseline: the reverse
  const base = [rx + a * 0.5, rz + 1, 0, -2];
  assert.ok(e.reverseFrom(h.team, base[0], base[1]), 'along the baseline');
  assert.deepEqual(e.finishes(h, base), ['reverse-layup']);
  // a drive's finish prices that one finish only
  let looks = 0;
  const look = e.lookAt;
  e.lookAt = (...x) => (looks++, look.apply(e, x));
  try {
    Object.assign(h, { x: rx - a * 4, z: rz, vx: a * 3, vz: 0 });
    e.forget();
    e.finishAt(h);
  } finally {
    e.lookAt = look;
  }
  assert.equal(looks, 1, 'one finish priced');
});

test('throw-in: a chest pass in, a bounce pass under the hands of the man up on him, or the outlet when long, never a lob from out of bounds', () => {
  const e = staged('fix-inbound-throws', holding);
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    was = { state: s.ball.state, inbounder: s.inbounder };
  try {
    s.ball.state = 'dead';
    s.inbounder = h.slot;
    let read = 0;
    for (const o of mates(e, h))
      for (const w of e.passWays(h, o)) {
        read++;
        assert.ok(
          ['chest-pass', 'bounce-pass', 'outlet-pass'].includes(w.move),
          `${w.move} on a throw-in`,
        );
      }
    assert.ok(read > 0, 'a throw in read');
  } finally {
    s.ball.state = was.state;
    s.inbounder = was.inbounder;
  }
});

test('passes are secure: a blocked chest pass goes around or under the hands when safer, and a graze leaves it going on', () => {
  const { e, h, m, sx } = laneStage('fix-hands-in-way');
  const d = e.team(e.other(h.team)).find((o) => o !== m) ?? e.team(e.other(h.team))[0];
  const put = (o, x, z, move = 'idle') => {
    Object.assign(o, { x, z, vx: 0, vz: 0, want: [0, 0], move, cursor: 0 });
  };
  // his man up on him, hands up, a step in front of him on the line to the man spotted up
  const guards = e.guards;
  e.guards = (a, b) => (a === d && b === h) || (a !== d && guards.call(e, a, b));
  try {
    const u = 0.9 / Math.hypot(m.x - h.x, m.z - h.z);
    put(d, h.x + (m.x - h.x) * u, h.z + (m.z - h.z) * u, 'hands-up');
    e.forget();
    assert.ok(e.handsInWay(h, m, 'chest-pass'), "his hands in the chest pass's way");
    assert.ok(!e.handsInWay(h, m, 'bounce-pass'), 'a bounce pass goes under them');
    // A pass around or under the hands has to beat the risk of throwing straight through them.
    const ways = e.passWays(h, m),
      chest = e.throwWay(h, m, 'chest-pass')?.risk ?? Infinity,
      under = e.throwWay(h, m, 'bounce-pass')?.risk ?? Infinity,
      around = e.throwWay(h, m, 'side-pass')?.risk ?? Infinity;
    assert.ok(ways.length, 'a way to him');
    assert.ok(
      ways[0].risk <= Math.min(chest, under, around),
      `the safer pass ${ways[0].move}: ${JSON.stringify({ chest, under, around })}`,
    );
    // off the line by more than his reach: the chest pass, as the textbook has it
    put(d, h.x + sx * 3, h.z - 5, 'hands-up');
    e.forget();
    assert.ok(!e.handsInWay(h, m, 'chest-pass'), 'nobody in its way');
  } finally {
    e.guards = guards;
  }
  assert.equal(HE.TIP_DEPTH, 0, 'a hand knocks it off its way only onto its middle');
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.ok(
    /into\(p\) > Math\.max\(mine, TIP_DEPTH\)/.test(src),
    'play: a graze leaves it going on',
  );
});

test('throw-in: the trip going on from a throw-in prices no pass', () => {
  const e = staged('fix-inbound-going', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    was = { state: s.ball.state, inbounder: s.inbounder, picked: h.picked };
  let priced = 0;
  const plan = e.planPass;
  e.planPass = (...a) => (priced++, plan.apply(e, a));
  try {
    s.ball.state = 'dead';
    s.inbounder = h.slot;
    h.picked = true;
    e.forget();
    const v = e.carryOn();
    assert.ok(e.lastTouch(h) || v === e.goingOn(h.team, e.clockLeft()), 'the trip going on');
    if (!e.lastTouch(h)) assert.equal(priced, 0, 'no pass priced');
  } finally {
    e.planPass = plan;
    Object.assign(s.ball, { state: was.state });
    s.inbounder = was.inbounder;
    h.picked = was.picked;
  }
});

test('throw-in: after a make the inbounder steps along the end line away from the man on him, nothing priced', () => {
  const e = staged('fix-end-line', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => e.guards(o, h)) ?? e.team(e.other(h.team))[0],
    was = { restart: s.u.restart, runTo: s.runTo },
    guards = e.guards;
  e.guards = (o, t) => (o === d && t === h) || guards.call(e, o, t);
  let priced = 0;
  const pv = e.passValue;
  e.passValue = (...a) => (priced++, pv.apply(e, a));
  try {
    s.u.restart = 'after-make';
    s.runTo = null;
    Object.assign(h, { z: 2.5, vx: 0, vz: 0 });
    Object.assign(d, { x: h.x, z: 3.5, vx: 0, vz: 0 });
    e.runLine(h, 0);
    assert.ok(s.runTo, 'he steps along the line');
    assert.ok(s.runTo.z < h.z - 2.9, `away from his man: ${s.runTo.z}`);
    assert.equal(priced, 0, 'no throw priced from a spot');
  } finally {
    e.guards = guards;
    e.passValue = pv;
    s.u.restart = was.restart;
    s.runTo = was.runTo;
  }
});

test('the man with the ball reads his own shot once a look: his shot from here now', () => {
  const e = staged('fix-own-shot', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  let spot = 0;
  const lf = e.lookFrom;
  e.lookFrom = (o, ...a) => (
    o === h && a[0] === h.x && a[1] === h.z && spot++,
    lf.call(e, o, ...a)
  );
  try {
    e.forget();
    e.tripRead(h);
  } finally {
    e.lookFrom = lf;
  }
  assert.equal(spot, 0, 'his own spot read only as his shot now (`quality`)');
});

test('fouls: nobody plays the foul count; a reach weighs a called hand on the arm as the rules give it, no hand-checks', () => {
  const fs = require('node:fs'),
    H = require(path.resolve(dir, 'live/hoops.js')),
    AI = require(path.resolve(dir, 'live/hoops-ai.js')),
    real = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/hoops-data.json')));
  // (the staff's read of a man fouling out, for its subs: at the college rate, measured)
  assert.ok(
    Math.abs(H.TEAM_FOULS_A_GAME - real.mbb.calib.pf) < 0.01,
    'the measured team fouls a game',
  );
  assert.ok(AI.outChance(4, 600) > AI.outChance(3, 600), 'a man nearer five fouls out sooner');
  const e = staged('foul-rate', holding);
  assert.ok(e, 'a man with the ball');
  const s = e.st,
    m = s.players[s.ball.holder],
    d = e.team(e.other(m.team))[0];
  s.period = 1;
  // short of the bonus: the same whatever the half's fouls so far, the time left in it or his own
  const read = (team, own, clock) => {
    s.teamFouls[d.team] = team;
    d.fouls = own;
    s.clock = clock * 60;
    return e.fouledValue(d, m);
  };
  const was = { team: s.teamFouls[d.team], own: d.fouls, clock: s.clock };
  try {
    const v = read(0, 0, 19 * 60);
    for (const [team, own, clock] of [
      [5, 0, 19 * 60],
      [0, 4, 19 * 60],
      [0, 0, 90],
    ])
      assert.ok(
        Math.abs(read(team, own, clock) - v) < 1e-9,
        `${team} team fouls, ${own} his, ${clock} s`,
      );
  } finally {
    s.teamFouls[d.team] = was.team;
    d.fouls = was.own;
    s.clock = was.clock;
  }
  // a reach weighs a hand on the arm and not the ball as the foul it is, as often as the
  // referee's line calls it, at what the rules give for it now (`fouledValue`), never the count
  const src = (f) => fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live/' + f), 'utf8');
  assert.match(
    src('hoops-engine.ts'),
    /hit = \(1 - r\.ball\) \* arm \* this\.callChance\([\s\S]*?return r\.ball \* this\.runOut\(m\.team\) > hit \* this\.fouledValue\(d, m\);/,
  );
  // (every reach, in the bonus or short of it)
  assert.doesNotMatch(src('hoops-engine.ts'), /bonus = \(this\.s\.teamFouls\[d\.team\]/);
  // (no hand-check from the staff at all: a hand on the man with the ball is a foul in college)
  assert.doesNotMatch(src('hoops-ai.ts'), /'hand-check'/);
  assert.match(src('hoops-ai.ts'), /common = e\.fouledValue\(p, m\),/);
});

test('a throw-in: the catch weighs his drive off it as well as his shot, and his first look with it reads both', () => {
  let e = null;
  for (let i = 0; i < 6 && !e; i++) {
    const f = new HE.HoopsLive();
    f.start(
      S.sampleStretch('fix-inbound-catch' + (i || ''), {
        restart: 'inbound-side',
        at: { x: 8.5, z: 7.62 },
        clockRuns: false,
      }),
    );
    for (let n = 0; n < 3000 && !f.result; n++) {
      f.step([]);
      if (f.st.ball.state === 'pass' && f.st.receiver >= 0 && f.st.passer === f.st.inbounder) {
        e = f;
        break;
      }
    }
  }
  assert.ok(e, 'a throw-in in the air');
  const s = e.st,
    o = s.players[s.receiver];
  const move = e.catchFor(o);
  const t = (s.ball.flight.arrive - s.tick) / 60,
    shot = e.catchShot(o, t),
    from = e.fromCatch(
      o,
      t,
      e.thinking(o, () => e.catchDrive(o, t)),
    );
  // (a man not set to shoot it off the catch catches it: the shot against the rest only for a
  // man who is, `setBy`)
  if (!o.controlled && !e.setBy(o, 'catch-shoot')) assert.equal(move, 'catch', 'not set: a catch');
  else if (move === 'catch' || move === 'catch-shoot')
    assert.equal(
      move,
      shot >= from ? 'catch-shoot' : 'catch',
      'his shot against his drive and the trip',
    );
  // once it is his, his first look reads his shot and his drive afresh
  for (let n = 0; n < 200 && !e.result && s.ball.controller !== o.slot; n++) e.step([]);
  assert.equal(s.ball.controller, o.slot, 'he has it');
  e.forget();
  const own = e.ownLook(o);
  assert.ok(!Number.isNaN(own.drv), 'his drive read');
  assert.ok(!Number.isNaN(own.q), 'his shot read');
});

test('reaches lighter: a slap on the arm with the ball is the hand’s weight onto it, never his whole body at the hand’s speed', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js'));
  const e = staged('fix-reach-light', holding);
  assert.ok(e, 'a man with the ball');
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    his = { vx: d.vx, vz: d.vz, move: d.move };
  try {
    // standing still, nothing of his body comes into the man: only his hand's swing
    Object.assign(d, { vx: 0, vz: 0, move: 'steal-reach' });
    const swing = e.handSpeed(d),
      hit = e.handHit(d, h, true);
    assert.ok(swing > 3, `a reach is a quick swing: ${swing}`);
    assert.ok(O.ARM_SHARE > 0.3 && O.ARM_SHARE < 0.4, 'a forearm and hand onto an arm and ball');
    assert.ok(
      Math.abs(hit * HE.SHOOTER_CLEAR - O.ARM_SHARE * swing) < 1e-9,
      `what the hand does to his arm: ${hit}`,
    );
    // (a hand on his body, not the arm, is only his weight coming in: none standing)
    assert.equal(e.handHit(d, h, false), 0);
  } finally {
    Object.assign(d, his);
  }
});

test('off-ball bumps: a defender running alongside a man who comes over into him is not moving into him; closing on him is', () => {
  const e = staged('fix-up-into', holding);
  assert.ok(e, 'a floor');
  const s = e.st,
    d = s.players.find((p) => p.team !== s.possession),
    was = { x: d.x, z: d.z, facing: d.facing };
  try {
    Object.assign(d, { x: 0, z: 0, facing: 0 });
    // running up the floor at 5 m/s, facing his way, the man a body's width to his side
    assert.equal(e.upInto(d, [5, 0], 0, 0.9), 0, 'alongside: none of it into him');
    // the same run with the man ahead of him: all of it
    assert.ok(Math.abs(e.upInto(d, [5, 0], 0.9, 0) - 5) < 1e-9, 'running up into him');
    // sliding away from him, or back, is his to move in
    assert.equal(e.upInto(d, [-2, 0], 0.9, 0), 0);
  } finally {
    Object.assign(d, was);
  }
});

test('a passer reads the shot a man has off the catch himself on this floor, for every way of the pass', () => {
  const e = staged('fix-kept-catch', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    // a man he has a pass to as he reads it (no way read: no pass to weigh at all)
    o = e.team(h.team).find((m) => m !== h && Number.isFinite(e.planPass(h, m, null).value)),
    read = e.catchShot;
  let n = 0;
  e.catchShot = function (...a) {
    n++;
    return read.apply(this, a);
  };
  try {
    e.forget();
    e.planPass(h, o, null);
    assert.ok(n > 0, 'the catch read by the pass itself');
    assert.ok(!('catch' in o) && !('own' in o), 'nothing of a read kept on the man');
  } finally {
    e.catchShot = read;
    e.forget();
  }
});

test('a ball knocked loose that his own team gets back is in the book as theirs: a recovery, no turnover', () => {
  for (const ours of [true, false]) {
    const e = staged('fix-recover', holding);
    assert.ok(e);
    const s = e.st,
      h = s.players[s.ball.holder],
      d = e.team(e.other(h.team))[0],
      m = ours ? e.team(h.team).find((o) => o !== h) : d;
    Object.assign(s.ball, { state: 'loose', holder: -1, controller: -1 });
    s.shot = null;
    s.poke = { by: d.slot, on: h.slot, kind: 'bad-pass' };
    const at = e.events.length;
    e.secure(m);
    const got = e.events.slice(at).map((v) => v.t);
    if (ours) {
      assert.ok(got.includes('recover'), JSON.stringify(got));
      assert.ok(!got.includes('turnover') && !got.includes('steal'), JSON.stringify(got));
    } else {
      assert.ok(got.includes('steal') && !got.includes('recover'), JSON.stringify(got));
    }
  }
});

test('travel: a man asked to dribble somewhere goes nowhere until the ball is out of his hands', () => {
  const e = staged('fix-dribble-first', setHolding);
  assert.ok(e, 'a man holding it in his triple threat');
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    had = { move: h.move, cursor: h.cursor, grab: h.grab };
  try {
    // his hands busy with it (a move of his still under way): no dribble yet, and no run
    Object.assign(h, { move: 'pump-fake', cursor: 0 });
    e.dribbleTo(h, rx, rz, 3);
    assert.equal(s.ball.holder, h.slot, 'still in his hands');
    assert.equal(h.toward[2], 0, 'his legs stop him');
    // free to put it down: on the floor, and off he goes
    Object.assign(h, { move: 'triple-threat', cursor: 0, grab: null });
    e.dribbleTo(h, rx, rz, 3);
    assert.equal(s.ball.state, 'dribble', 'on the floor');
    assert.equal(h.toward[2], 3, 'off he goes');
  } finally {
    Object.assign(h, had);
  }
});

test('away from the ball a man cutting or screening is away from the play: contact on him is incidental unless he goes down', () => {
  const e = staged('fix-off-ball', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    o = mates(e, h).sort(
      (a, c) => Math.hypot(c.x - h.x, c.z - h.z) - Math.hypot(a.x - h.x, a.z - h.z),
    )[0],
    had = { job: o.job, x: o.x, z: o.z, receiver: s.receiver };
  try {
    // far off the ball, on a cut of the set's
    Object.assign(o, {
      x: h.x - Math.sign(h.x || 1) * 12,
      z: -h.z,
      job: { act: { do: 'cut' }, done: false, set: 0 },
    });
    assert.equal(e.inThePlay(o), false, 'cutting away from the ball');
    o.job = { act: { do: 'screen' }, done: false, set: 0 };
    assert.equal(e.inThePlay(o), false, 'screening away from the ball');
    // the man a pass is going to is in it wherever he is
    s.receiver = o.slot;
    assert.equal(e.inThePlay(o), true, 'a pass on its way to him');
  } finally {
    Object.assign(o, { job: had.job, x: had.x, z: had.z });
    s.receiver = had.receiver;
  }
});

test('a teammate standing near the ball another man has is not in the play: only the man it is thrown to is', () => {
  const e = staged('fix-outlet-bump', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    o = mates(e, h)[0],
    had = { x: o.x, z: o.z, receiver: s.receiver };
  try {
    // right beside the man with it (the rebounder's outlet man): a bump on him is incidental
    Object.assign(o, { x: h.x + 0.6, z: h.z });
    s.receiver = -1;
    assert.equal(e.inThePlay(o), false, 'beside the ball his teammate has');
    s.receiver = o.slot;
    assert.equal(e.inThePlay(o), true, 'the outlet on its way to him');
    // a defender there could play it
    s.receiver = -1;
    const d = e.team(e.other(h.team))[0],
      was = { x: d.x, z: d.z, vx: d.vx, vz: d.vz };
    Object.assign(d, { x: s.ball.x + 0.4, z: s.ball.z, vx: 0, vz: 0 });
    assert.equal(e.inThePlay(d), true, 'a defender within reach of it');
    Object.assign(d, was);
  } finally {
    Object.assign(o, { x: had.x, z: had.z });
    s.receiver = had.receiver;
  }
});

test('a drive goes nowhere until the ball is on the floor, and with the dribble used never bounces it again', () => {
  const e = staged('fix-drive-held', setHolding);
  assert.ok(e, 'a man holding it');
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    had = { move: h.move, cursor: h.cursor, grab: h.grab, picked: h.picked };
  try {
    // his dribble used: held where he is, no second dribble
    h.picked = true;
    assert.equal(e.heldHere(h, 0), true);
    assert.equal(s.ball.holder, h.slot);
    assert.equal(h.toward[2], 0, 'his legs stop him');
    assert.ok(!e.events.some((v) => v.t === 'turnover' && v.kind === 'double-dribble'));
    // his hands still busy with it off the catch: held there too
    Object.assign(h, { picked: false, move: 'pump-fake', cursor: 0 });
    assert.equal(e.heldHere(h, 0), true, 'still in his hands');
    // free to put it down: on the floor and he goes
    Object.assign(h, { move: 'triple-threat', cursor: 0, grab: null });
    assert.equal(e.heldHere(h, 0), false);
    assert.equal(s.ball.state, 'dribble');
    // The coordinator uses the same dribble entry as the live engine, before steering.
    assert.match(
      liveSrc('hoops-team-offense.ts'),
      /function moveThrough[\s\S]*?e\.dribbleTo\(p, route\.at\[0\], route\.at\[1\],/,
    );
    assert.match(
      liveSrc('hoops-engine.ts'),
      /dribbleTo\(p:[^{]*\{\s*if \(this\.heldHere\(p, face \?\? K\.heading\(x - p\.x, z - p\.z\)\)\) return;/,
    );
  } finally {
    Object.assign(h, had);
  }
});

test('free throws: an average college shooter makes about seven in ten, as the ball flies', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    l = K.luck('fix-ft-groove');
  const rate = (ft) => {
    const p = { height: 2, skill: { ft } },
      m = O.freeThrowMoment(2),
      rel = O.freeThrowRelease(p, m);
    let made = 0;
    for (let i = 0; i < 3000; i++)
      if (HB.shotFlight(l, m.from, m.rim, rel, null).m.made >= 0) made++;
    return made / 3000;
  };
  const mid = rate(60);
  assert.ok(mid > 0.66 && mid < 0.8, `a 60 at the line: ${mid}`);
  assert.ok(rate(35) < mid && rate(85) > mid, 'better touch, more go in');
  assert.ok(
    Math.abs(O.freeThrowChance({ height: 2, skill: { ft: 60 } }) - mid) < 0.08,
    'read as it flies',
  );
});

test('free throws in play go in as often as the bench throw from the line, and as read', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js'));
  let made = 0,
    tries = 0,
    read = 0,
    flown = 0;
  for (let k = 0; k < 40; k++) {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch('ft-live-' + k, {
        restart: 'free-throw',
        at: { x: 5.79, z: 0 },
        clockRuns: false,
        calls,
        freeThrows: { shooter: k % 2 ? 'Home-PF' : 'Home-SG', count: 1, oneAndOne: false },
      }),
    );
    const s = e.st,
      p = s.players[s.ft.shooter],
      // (his throw as the bench flies it from the line: hoops-odds freeThrowMoment)
      m = O.freeThrowMoment(p.height),
      rel = O.freeThrowRelease(p, m),
      l = K.luck('ft-live-fly-' + k);
    let fly = 0;
    for (let i = 0; i < 200; i++) if (HB.shotFlight(l, m.from, m.rim, rel, null).m.made >= 0) fly++;
    for (let n = 0; n < 1500 && !e.result && !e.events.some((v) => v.t === 'free-throw'); n++)
      e.step([]);
    const v = e.events.find((x) => x.t === 'free-throw');
    assert.ok(v, `seed ${k}: the free throw went`);
    tries++;
    if (v.made) made++;
    read += O.freeThrowChance(p);
    flown += fly / 200;
  }
  const info = `${made}/${tries} made, flown ${(flown / tries).toFixed(2)}, read ${(read / tries).toFixed(2)}`;
  assert.ok(Math.abs(made / tries - flown / tries) < 0.1, info);
  assert.ok(Math.abs(read / tries - flown / tries) < 0.06, info);
});

test('a box out stays on its man: a crasher drifting off to a long carom still has the boxer in his way', () => {
  const AIm = require(path.resolve(dir, 'live/hoops-ai.js'));
  const d = { x: 0, z: 0, radius: 0.3 },
    down = [4, 0];
  // standing: between him and where it comes down, a body's width in front of him
  const [sx, sz] = AIm.boxSpot(d, { x: 2, z: 0, radius: 0.3, vx: 0, vz: 0 }, ...down);
  assert.ok(Math.abs(sx - 2.6) < 1e-9 && Math.abs(sz) < 1e-9);
  // drifting out to a long carom on the wing: still in front of him on his way, never left
  // behind where he stood
  const man = { x: 2, z: 0, radius: 0.3, vx: 0, vz: 3 },
    [bx, bz] = AIm.boxSpot(d, man, ...down);
  assert.ok(Math.abs(bx - 2) < 1e-9 && Math.abs(bz - 0.6) < 1e-9, `${bx}, ${bz}`);
});

test('nobody hand-checks: no such move for the computer or a person', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    fs = require('node:fs');
  assert.equal(H.HOOPS_MOVES['hand-check'], undefined);
  for (const f of ['hoops-ai.ts', 'hoops-controls.ts', 'hoops-engine.ts'])
    assert.doesNotMatch(
      fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live/' + f), 'utf8'),
      /'hand-check'/,
      f,
    );
});

test('a shot let go from behind the glass reads as no chance, as the flight has it dead; from under the ring or wide of the glass it reads what the ball does', () => {
  const e = staged('fix-dead-from', holding);
  assert.ok(e);
  const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    h = e.st.players[e.st.ball.holder],
    rim = e.rim(h.team),
    [rx, rz] = rim,
    sx = Math.sign(rx),
    under = [rx + sx * 0.05, 2.8, rz + 0.1],
    edge = [rx + sx * 0.39, 2.4, rz + 0.9],
    behind = [rx + sx * (HB.BOARD_GAP + 0.1), 2.6, rz + 0.3],
    wide = [rx + sx * (HB.BOARD_GAP + 0.1), 2.6, rz + 2.5],
    front = [rx - sx * 1.1, 2.7, rz + 0.3];
  assert.ok(HB.deadFrom(behind, rim), 'behind the glass');
  for (const [at, name] of [
    [under, 'under the ring'],
    [edge, 'under the edge of the glass'],
    [wide, 'wide of the glass behind it'],
    [front, 'in front of the rim'],
  ])
    assert.ok(!HB.deadFrom(at, rim), name);
  assert.ok(!HB.deadFrom([rx, 3.3, rz], rim), 'a dunk over the ring');
  // (the read against the ball's own flights from there: behind the glass none go in; under the
  // ring, as many as fly in. Right at the glass's corner the grid's steps are wider than the
  // cliff its edge makes, so that spot is only held to being live)
  const luck = K.luck('fix-dead-from'),
    rel = (at) => {
      const d = Math.hypot(at[0] - rx, at[2] - rz);
      return { arc: HB.arcOf(0, at[1], d), loft: 0, bank: false, long: 0.12, wide: 0.08, short: 0 };
    },
    N = 1500;
  for (const at of [behind, under]) {
    const r = rel(at),
      read = HB.makeChance(at, rim, r);
    let made = 0;
    for (let i = 0; i < N; i++) if (HB.shotFlight(luck, at, rim, r).m.made >= 0) made++;
    const flown = made / N,
      se = Math.sqrt(Math.max(flown * (1 - flown), 0.01) / N);
    if (at === behind) assert.equal(made, 0, 'none in from behind the glass');
    assert.ok(Math.abs(read - flown) < 4 * se + 0.02, `${at}: read ${read} flown ${flown}`);
  }
});

test('game 109: a shot reads the chance its own flights give, off the glass too (the band slanting across long and wide, not a strip down the middle)', () => {
  const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    H = require(path.resolve(dir, 'live/hoops.js')),
    luck = K.luck('fix-band'),
    rim = [H.HOOP_X, 0],
    N = 2500;
  // (game 109's open bank layup read 0.45 where the ball went in 0.57; a straight layup, a
  // jumper and a three off the grid points for the rest)
  for (const [d, deg, y, loft, bank, long, wide] of [
    [1.75, 40, 2.9, 0, true, 0.16, 0.1],
    [1.1, 0, 2.95, 0, false, 0.14, 0.1],
    [4.3, 10, 2.7, 3, false, 0.15, 0.07],
    [6.9, 35, 2.6, 3, false, 0.18, 0.08],
    // (under the glass, where a flight up hits the bottom of it, and just in front of it: the
    // grid points on the release's own side of the glass, read 0.45 and 0.66 where the balls
    // went in none and 0.82)
    [0.854, 110.6, 2.8, 0, false, 0.12, 0.08],
    [0.632, 108.4, 2.8, 0, false, 0.12, 0.08],
  ]) {
    const a = (deg * Math.PI) / 180,
      from = [rim[0] - d * Math.cos(a), y, d * Math.sin(a)],
      rel = { arc: HB.arcOf(loft, y, d), loft, bank, long, wide, short: 0 },
      read = HB.makeChance(from, rim, rel);
    let made = 0;
    for (let i = 0; i < N; i++) if (HB.shotFlight(luck, from, rim, rel).m.made >= 0) made++;
    const flown = made / N,
      se = Math.sqrt((flown * (1 - flown)) / N);
    assert.ok(
      Math.abs(read - flown) < 4 * se + 0.03,
      `${d} m at ${deg}° ${bank ? 'off the glass' : ''}: read ${read.toFixed(3)} flown ${flown.toFixed(3)}`,
    );
  }
});

test('a finish goes up in front of the rim: a man in behind it, under the glass, goes up on the line out in front that mirrors his', () => {
  const e = staged('fix-finish-front', holding);
  assert.ok(e);
  const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    h = e.st.players[e.st.ball.holder],
    rim = e.rim(h.team),
    [rx, rz] = rim,
    sx = Math.sign(rx),
    was = { x: h.x, z: h.z, vx: h.vx, vz: h.vz };
  try {
    Object.assign(h, { x: rx + sx * 0.7, z: rz + 0.5, vx: 0, vz: 0 });
    const back = e.finishWay(h);
    Object.assign(h, { x: rx - sx * 0.7, z: rz + 0.5 });
    const front = e.finishWay(h);
    assert.ok(back.r, 'a finish from behind');
    assert.ok((back.from[0] - rx) * sx < 0, `takes off in front of the rim ${back.from[0] - rx}`);
    // (on the same line out from the rim as a man as far in front: how far out, what his run
    // carries him into it)
    const way = (f) => Math.atan2(f.from[1] - rz, f.from[0] - rx);
    assert.ok(Math.abs(way(back) - way(front)) < 1e-9, `${back.from} ${front.from}`);
    assert.ok(!HB.deadFrom([back.r.x, back.r.y, back.r.z], rim), 'let go where it can go in');
  } finally {
    Object.assign(h, was);
  }
});

test('goaltending: whether a jump puts a hand on the basket’s ball reads its whole reach, past a block’s contact, as play keeps the hand live', () => {
  const e = staged('fix-goaltend-reach', holding);
  assert.ok(e);
  const H = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    shot = s.shot;
  for (const move of ['block', 'block-chase', 'rebound-jump']) {
    const def = H.HOOPS_MOVES[move],
      r = def.reach[0],
      start = s.tick,
      asked = [];
    s.shot = { by: h.slot, open: true };
    try {
      // (a ball nowhere near the basket at every tick: each tick of the reach is looked at)
      assert.equal(
        e.touchesBasket(d, move, start, (u) => (asked.push(u), [0, 0.2, 0])),
        false,
      );
    } finally {
      s.shot = shot;
    }
    const last = start + Math.round(K.timeAt(def, r.to, K.hangOf(d, H.GRAVITY)));
    assert.ok(asked.includes(last), `${move}: the end of its reach (${last}) looked at`);
  }
});

test('a man with the ball stops inside the lines: at the line, or going at it faster than he stops short of it, he does not', () => {
  const e = staged('fix-stops-in', holding);
  assert.ok(e);
  const H = require(path.resolve(dir, 'live/hoops.js')),
    p = e.st.players[e.st.ball.holder],
    side = H.COURT.h / 2,
    z = side - p.radius - 0.5;
  assert.ok(e.stopsIn(p, 0, z, 0, 0), 'standing half a metre in');
  assert.ok(!e.stopsIn(p, 0, z, 0, 7), 'running flat out at the line from there');
  assert.ok(e.stopsIn(p, 0, z, 0, -7), 'running away from it');
  assert.ok(!e.stopsIn(p, 0, side, 0, 0), 'on the line');
});

test('a box out takes the man already in under the rim: he has the inside, so he is the one to put a body on', () => {
  const e = staged('fix-boxout-inside', holding);
  assert.ok(e);
  const AIm = require(path.resolve(dir, 'live/hoops-ai.js'));
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    d = e.team(e.other(h.team)).find((o) => AIm.manOf(e, o)?.team === h.team),
    m = AIm.manOf(e, d),
    floor = s.players,
    down = { x: rx - sx * 0.8, z: rz };
  // his man standing where the miss comes down, the defender a few steps out; everyone else
  // far up the floor
  for (const o of floor)
    if (o.slot !== d.slot && o.slot !== m.slot) Object.assign(o, { x: -sx * 10, z: o.slot - 5 });
  Object.assign(floor[m.slot], { x: down.x - sx * 0.3, z: down.z + 0.3, vx: 0, vz: 0 });
  Object.assign(floor[d.slot], { x: rx - sx * 4, z: rz + 1.5, vx: 0, vz: 0 });
  const pick = AIm.boxOutPick(e, floor[d.slot], down);
  assert.equal(pick?.slot, m.slot, 'the man in under the rim');
  // and the box out on a man standing right on the spot is on him, never on top of him
  const [bx, bz] = AIm.boxSpot(
    floor[d.slot],
    { ...down, radius: 0.3, vx: 0, vz: 0 },
    down.x,
    down.z,
  );
  assert.ok(Math.hypot(bx - down.x, bz - down.z) > 0.5, `${bx}, ${bz}`);
});

test('goaltending: a swing at a shot goes at it on its way up; once it has topped out it goes by his hand, never a touch on its way down', () => {
  const e = staged('fix-swing-up', holding);
  assert.ok(e);
  const fs = require('node:fs'),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0];
  for (const move of ['block', 'block-chase', 'contest']) {
    d.move = move;
    assert.equal(e.swingsAt(d, { apex: -1 }), true, `${move} on the way up`);
    assert.equal(e.swingsAt(d, { apex: s.tick }), false, `${move} once it tops out`);
  }
  // a jump for the board takes it wherever it is: on the basket, goaltending
  d.move = 'rebound-jump';
  assert.equal(e.swingsAt(d, { apex: s.tick }), true);
  // every touch of a shot in play asks it: in the air and off the iron
  const src = fs.readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    ),
    body = (name) =>
      src.slice(
        src.indexOf(`  private ${name}() {`),
        src.indexOf('\n  }\n', src.indexOf(`  private ${name}() {`)),
      );
  for (const name of ['inFlight', 'onBasket'])
    assert.match(body(name), /this\.swingsAt\(d, shot\)/, name);
});

test('a miss the basket still has is nobody’s to take: a swing that has gone by it does not catch it there either', () => {
  const e = staged('fix-basket-has', holding);
  assert.ok(e);
  const H = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    s = e.st,
    b = s.ball,
    h = s.players[b.holder],
    d = e.team(e.other(h.team))[0],
    def = H.HOOPS_MOVES.block,
    r = def.reach[0];
  // a block swing past its top, its hand right on a miss off the iron that can still go in
  Object.assign(d, { move: 'block', cursor: Math.round((r.from + r.to) / 2), dir: 0, since: 0 });
  const [x, y, z] = K.anchorPoint(d, r.at, H.AVERAGE_HEIGHT, 0);
  b.holder = -1;
  b.controller = -1;
  Object.assign(b, { state: 'rim', x, y, z, vx: 0, vy: -1, vz: 0 });
  b.flight ??= { start: s.tick, arrive: s.tick + 30 };
  s.shot = { by: h.slot, open: true, apex: s.tick - 5, swiped: [], boxed: [] };
  assert.ok(K.inReach(d, def, b, H.AVERAGE_HEIGHT), 'his hand is on it');
  e.touch();
  assert.equal(b.state, 'rim', 'still the basket’s');
  assert.equal(b.holder, -1, 'nobody has it');
});

test('goaltending: a hand of the team that shot on a try coming down at the rim outside the cylinder is goaltending too (Rule 9-16), in play and in every read', () => {
  const e = staged('fix-offense-goaltend', holding);
  assert.ok(e);
  const H = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    mate = e.team(h.team).find((o) => o !== h),
    def = H.HOOPS_MOVES['rebound-jump'],
    r = def.reach[0],
    k = mate.height / H.AVERAGE_HEIGHT,
    // the ball where his hand is at the start of his reach, every tick
    y = r.at[1] * k + K.liftAt(def, r.from, H.GRAVITY, K.springOf(mate, H.GRAVITY)),
    shot = s.shot,
    was = { on: HB.onBasket, has: HB.basketHas };
  s.shot = { by: h.slot, open: true };
  // (outside the cylinder, the basket's: coming down at the ring)
  HB.onBasket = () => false;
  HB.basketHas = () => true;
  try {
    assert.equal(
      e.touchesBasket(mate, 'rebound-jump', s.tick, () => [mate.x, y, mate.z]),
      true,
      'the shooter’s own man waits for it too',
    );
  } finally {
    Object.assign(HB, { onBasket: was.on, basketHas: was.has });
    s.shot = shot;
  }
  // in play: nobody of the team that shot is let off outside the cylinder
  const fs = require('node:fs'),
    src = fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'), 'utf8');
  assert.doesNotMatch(src, /d\.team === p\.team && !on/);
  assert.doesNotMatch(src, /d\.team !== p\.team \|\| on/);
});

test('travel: a man with the ball in his hands goes into a post step only on the steps he has left, his legs stopping under him', () => {
  const e = staged('fix-post-steps', holding);
  assert.ok(e);
  const AIm = require(path.resolve(dir, 'live/hoops-ai.js')),
    s = e.st,
    h = s.players[s.ball.holder];
  s.ball.state = 'held';
  Object.assign(h, { vx: 0, vz: 0, want: [0, 0] });
  h.gather = { path: 0, x: h.x, z: h.z, v: 0, pivot: null };
  assert.ok(Math.abs(e.stepsLeft(h) - (2 * 0.55 + 0.5)) < 1e-9, 'two steps and a pivot standing');
  h.gather.pivot = [h.x, h.z];
  assert.ok(Math.abs(e.stepsLeft(h) - 0.5) < 1e-9, 'his pivot foot down: its turn only');
  // his steps spent, still going: no post step (he would travel)
  h.gather = { path: 5, x: h.x, z: h.z, v: 2, pivot: null };
  Object.assign(h, { vx: 5, vz: 0 });
  assert.equal(AIm.lands(e, h, 'post-hook-step', 1), false, 'going at 5 m/s, steps spent');
  Object.assign(h, { vx: 0, vz: 0 });
  // The move starts only after the same step allowance check and plants on the way in.
  const offense = liveSrc('hoops-team-offense.ts');
  assert.match(offense, /if \(!lands\(e, p, move, side, aim\) \|\| !K\.start\(p, MOVES, move,/);
  assert.match(offense, /if \(ball\.state === 'dribble'\) e\.pickUp\(p\);/);
  assert.match(offense, /p\.worked\.moves\+\+;[\s\S]{0,120}?hold\(e, p\);/);
});

test('contact from behind: a man with the ball who runs up the back of a man not coming back into him is the one responsible', () => {
  const e = staged('fix-from-behind', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0];
  Object.assign(d, { x: h.x + 0.6, z: h.z, vx: 0, vz: 0 });
  d.facing = 0; // (looking straight away from him)
  assert.equal(e.behindHim(d, h, [0, 0]), true, 'his back to him, standing');
  assert.equal(e.behindHim(d, h, [2, 0]), true, 'his back to him, going away');
  assert.equal(e.behindHim(d, h, [-1, 0]), false, 'backing into him');
  d.facing = Math.PI; // (facing him)
  assert.equal(e.behindHim(d, h, [0, 0]), false, 'square to him: guarding is the call');
});

test('a box out starts on the hit: a defender face to face with his man, in his way to the miss, puts his body on him and turns from there', () => {
  // the rule: on him (within a step of their bodies meeting), level with him or in his way to
  // where it comes down, never behind him
  const me = { x: 0, z: 0, radius: 0.28 },
    man = { x: -0.85, z: 0, radius: 0.28 };
  assert.equal(AI.boxesOut(me, man, 3, 0), true, 'in his way, on him: whichever way he faces');
  assert.equal(AI.boxesOut(me, man, -3, 0), false, 'behind him: over his back');
  assert.equal(
    AI.boxesOut(me, { ...man, x: 0, z: -0.85 }, 3, 0),
    true,
    'level with him: the hit, then the seal',
  );
  assert.equal(AI.boxesOut(me, { ...man, x: -1.6 }, 3, 0), false, 'a step and more off him');
  // on the floor: a shot up, a defender facing his man between him and where it comes down;
  // the man crashes as the play has him. The box out starts before the miss is off the iron
  const boxing = (t, o) => {
    const m = AI.manOf(t, o);
    return (
      m?.team === t.st.possession &&
      m.slot !== t.st.shot.by &&
      m.job?.act.do === 'crash' &&
      !AI.getsRound(t, m, o)
    );
  };
  // (every other man of theirs well off where the two are put, the shooter too: a man in front
  // of the defender there is one he boxes out instead)
  const clear = (t, o) => {
    const [mx, mz] = t.missDown(),
      ux = -Math.sign(t.rim(t.st.possession)[0]),
      m = AI.manOf(t, o);
    return t
      .team(t.st.possession)
      .every((p) => p === m || Math.hypot(p.x - (mx + ux * 2.6), p.z - mz) > 2.5);
  };
  let g = null;
  for (let k = 0; k < 12 && !g; k++) {
    const t = new HE.HoopsLive();
    t.start(
      S.sampleStretch('fix-boxout-hit' + k, {
        restart: 'inbound-side',
        at: { x: 8, z: 7.62 },
        clockRuns: false,
        calls,
      }),
    );
    for (let n = 0; n < 3000 && !t.result; n++) {
      t.step([]);
      if (
        t.st.shot &&
        t.st.ball.state === 'shot' &&
        t.missDown() &&
        t.st.plan?.rim > t.st.tick + 20 &&
        // (a man of theirs the play has crashing, with a man on him who wins the fight for the
        // spot: one who loses it the crasher gets round, `getsRound`)
        t.team(t.other(t.st.possession)).some((o) => boxing(t, o) && clear(t, o))
      ) {
        g = t;
        break;
      }
    }
  }
  assert.ok(g, 'a shot up with time before it gets to the iron');
  const gs = g.st,
    shooting = gs.possession,
    // (on a man the play has crashing: a man getting back is no man to box out)
    gd = g.team(g.other(shooting)).find((o) => boxing(g, o) && clear(g, o)),
    gm = AI.manOf(g, gd),
    [mx, mz] = g.missDown(),
    ux = -Math.sign(g.rim(shooting)[0]),
    // (his man 3 m out from where it comes down, him 0.8 m nearer it, facing his man)
    back = Math.atan2(0, ux);
  // (put there standing, nothing his legs were asked for or a spot he was steering to left
  // from where he was: the play has him crash from here)
  Object.assign(gm, {
    x: mx + ux * 3,
    z: mz,
    vx: 0,
    vz: 0,
    facing: Math.atan2(0, -ux),
    want: [0, 0],
    ask: [0, 0],
    toward: null,
  });
  Object.assign(gd, {
    x: mx + ux * 2.2,
    z: mz,
    vx: 0,
    vz: 0,
    facing: back,
    move: 'stance-defense',
    cursor: 0,
    since: gs.tick,
    want: [0, 0],
    // (put there, nothing left he had read of the shot from where he was, no rise he had timed
    // there: the play reads it from here)
    rise: null,
    onShot: null,
  });
  // (nor the man he had picked to box out from there: the play picks from here, `boxOutFor`)
  delete gs.shot.picks[gd.slot];
  let boxed = false;
  for (let n = 0; n < 120 && gs.shot && gs.ball.state === 'shot' && !boxed; n++) {
    g.step([]);
    boxed = gd.move === 'box-out' && gd.partner === gm.slot;
  }
  assert.ok(boxed, `he boxed his man out before it got to the iron (${gd.move}, ${gs.ball.state})`);
});

test('loop 17: of the men who get to the miss in time, the best offensive rebounders go to the glass', () => {
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    B = require(path.resolve(dir, 'live/hoops-body.js'));
  // (a try on its way up, out of his hands or still going up in them, before any of his team has
  // made his call on it)
  // (and long enough in the air that a man standing a step off where it comes down gets there in
  // time: a shot from in close comes down before a standing man gets a step, and only the first
  // there goes)
  const up = (x) =>
    !!x.st.shot &&
    !x.st.shot.free &&
    !!x.missNow() &&
    (x.missNow().tick - x.st.tick) / 60 > 1.3 &&
    x.team(x.st.possession).every((p) => !p.job || !/crash|get-back/.test(p.job.act.do));
  let e = null;
  for (let i = 0; !e && i < 10; i++) e = staged('fix-crash-rated' + (i || ''), up);
  assert.ok(e, 'a shot goes up');
  const s = e.st,
    shooter = s.players[s.shot.by],
    [mx, mz] = e.missDown(),
    four = e.team(shooter.team).filter((p) => p !== shooter),
    rated = [90, 70, 50, 30];
  // (four men a step from where it comes down, standing: every one of them gets there in time;
  // their offensive rebounding the only thing between them)
  // (held there, standing, inside the lines, until each has made his call: nothing else moves
  // them off it first, a man put out of bounds stepping back in before he plays the shot)
  // (on the side of it away from the rim, the glass and its support nowhere between any of them
  // and it)
  const [rx, rz] = e.rim(shooter.team),
    away = Math.atan2(mz - rz, mx - rx);
  const stand = () =>
    four.forEach((p, i) => {
      if (p.job && /crash|get-back/.test(p.job.act.do)) return;
      const a = away + ((i - 1.5) * Math.PI) / 4,
        [x, z] = e.inside({ ...p, x: mx + Math.cos(a) * 1.2, z: mz + Math.sin(a) * 1.2 });
      // (squared up to where it comes down, as each watches it: which way he happened to be
      // facing is nothing between them either)
      Object.assign(p, { x, z, vx: 0, vz: 0, facing: K.heading(mx - x, mz - z), turnIn: 0 });
    });
  four.forEach((p, i) => (p.skill = { ...p.skill, oreb: rated[i] }));
  stand();
  for (
    let n = 0;
    n < 120 && four.some((p) => !p.job || !/crash|get-back/.test(p.job.act.do));
    n++
  ) {
    if (!s.shot) break;
    e.step([]);
    stand();
  }
  const crash = four.filter((p) => p.job?.act.do === 'crash');
  assert.ok(crash.length <= 3, `${crash.length} crash`);
  // the worst offensive rebounder of the four gets back; the best goes
  assert.equal(four[3].job?.act.do, 'get-back', 'the 30 gets back');
  assert.equal(
    four[0].job?.act.do,
    'crash',
    `the 90 crashes: ${JSON.stringify(four.map((p) => [p.skill.oreb, p.job?.act.do, p.job?.at, p.x, p.z, p.facing, B.timeTo(p, mx, mz)]))} miss ${e.missDown()} at ${e.missNow()?.tick} now ${s.tick}, shot ${s.shot?.by} ${s.shot?.move} ball ${s.ball.state}`,
  );
});

test('loop 17: the pass the half-court look would throw is the one it read on this look', () => {
  const offense = liveSrc('hoops-team-offense.ts');
  const look = offense.slice(
    offense.indexOf('function bestPass('),
    offense.indexOf('function moveThrough('),
  );
  assert.doesNotMatch(look, /readNow|passTurn|passesRead|eyesOnBest/);
  assert.doesNotMatch(look, /e\.(?:passesSeen|passValue|planPass)\(/);
  assert.match(look, /for \(const candidate of candidates\.slice\(0, FORECASTS_PER_LOOK\)\)/);
  assert.match(look, /const pass = e\.passPlan\(h, candidate\.to\);/);
  assert.equal([...look.matchAll(/\be\.passPlan\(/g)].length, 1);
  assert.match(look, /best = \{ \.\.\.candidate, openArc, score, shot, value: pass\.value \}/);
  assert.match(offense, /const pass = bestPass\(e, plan, p, keep, urgent \|\| p\.picked\);/);
  assert.match(offense, /startPass\(e, p, pass, keep\)/);
  assert.match(
    offense,
    /function startPass[\s\S]*?path: choice\.reason,[\s\S]*?return e\.pass\(p, choice\.to\);/,
  );
  assert.match(
    liveSrc('hoops-engine.ts'),
    /plan = kind === undefined \? this\.passPlan\(p, to\) : null/,
  );
});

test('loop 17: the book says why each pass went, what its read pictured, and every man at the iron', () => {
  const offense = liveSrc('hoops-team-offense.ts'),
    eng = liveSrc('hoops-engine.ts');
  // Every live CPU pass is dispatched through the same logged choice.
  assert.equal([...offense.matchAll(/\be\.pass\(/g)].length, 1);
  assert.match(
    offense,
    /e\.passWhy = \{[\s\S]*?path: choice\.reason,[\s\S]*?give: choice\.value,[\s\S]*?return e\.pass\(p, choice\.to\);/,
  );
  assert.match(
    eng,
    /const seenNow: HoopsLive\['laneSeen'\]\[number\] = \{\s*from: from\.slot,\s*to: to\.slot,\s*move,\s*release: \[x0, z0\],\s*end: \[tx, tz\],\s*seen: theirs\.map/,
  );
  assert.match(eng, /t: 'iron',/);
  assert.match(eng, /rivals: s\.players/);
});

test('loop 17: on a shot each man going to the glass gets one defender, his own or the nearest helper free', () => {
  const up = (x) => x.st.ball.state === 'shot' && !!x.st.shot && !!x.missNow();
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-box-pick' + (i || ''), up);
  assert.ok(e, 'a shot goes up');
  const s = e.st,
    [mx, mz] = e.missDown(),
    def = e.team(e.other(s.possession)),
    picks = def.map((d) => AI.boxOutPick(e, d, { x: mx, z: mz })).filter(Boolean);
  // never two of them on one man
  assert.equal(
    new Set(picks.map((m) => m.slot)).size,
    picks.length,
    picks.map((m) => m.slot).join(' '),
  );
});

test('loop 17: a box out moves with the man it is on: held while it still boxes him out, at any speed', () => {
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    H = require(path.resolve(dir, 'live/hoops.js'));
  const up = (x) => x.st.ball.state === 'shot' && !!x.st.shot && !!x.missNow();
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-box-hold' + (i || ''), up);
  assert.ok(e, 'a shot goes up');
  const s = e.st,
    [mx, mz] = e.missDown(),
    man = e.team(s.possession).find((o) => o.slot !== s.shot.by),
    d = e.team(e.other(s.possession))[0],
    l = Math.hypot(mx - man.x, mz - man.z) || 1;
  // in his way to the miss, on him, moving with him as he drives at it
  d.x = man.x + ((mx - man.x) / l) * (d.radius + man.radius);
  d.z = man.z + ((mz - man.z) / l) * (d.radius + man.radius);
  // (whatever he was in: the box out started on him, as the hit starts it)
  K.start(d, H.HOOPS_MOVES, 'box-out', s.tick, { partner: man.slot, force: true });
  d.vx = ((mx - man.x) / l) * 3;
  d.vz = ((mz - man.z) / l) * 3;
  assert.equal(AI.holds(e, d), true, 'boxing him out at 3 m/s: the walk never takes it');
  // (the real man: the hit is felt where he is)
  const was = [man.x, man.z];
  man.x -= ((mx - man.x) / l) * 2;
  man.z -= ((mz - man.z) / l) * 2;
  assert.equal(AI.holds(e, d), false, 'off him: the box out is over');
  [man.x, man.z] = was;
  // The engine's gait step keeps the held box out even at running speed.
  e.locomotion(d);
  assert.equal(d.move, 'box-out');
});

test('loop 17: the passer judges a lane simply: how far each man is off it against his reach and legs, then his steal rating', () => {
  const { e, h, m, sx } = laneStage('fix-simple-lane');
  // (not the man on the passer: the play has him on his guarding spot, `guardsBall`)
  const d = e.team(e.other(h.team)).find((o) => !AI.guardsBall(e, o, h)),
    put = (off, z = 0.5) => {
      Object.assign(d, {
        x: sx * 3 + sx * off,
        z,
        vx: 0,
        vz: 0,
        want: [0, 0],
        facing: -Math.PI / 2,
        move: 'stance-defense',
        cursor: 0,
        cutTo: null,
      });
      return e.laneOf(h, m, 'chest-pass', null);
    };
  // on its line he is on it, and mostly takes it; the farther off it, the less, never more
  const on = put(0.05);
  // (as sure as the passer's read of where he will be: `raceSpread`)
  assert.ok(on.hit > 0.7 && on.picked > 0.3, `on it: ${on.hit} ${on.picked}`);
  let last = on.hit;
  for (const off of [0.6, 1.2, 2, 4]) {
    const r = put(off);
    assert.ok(r.hit <= last + 1e-9, `${off} m off: ${r.hit} after ${last}`);
    last = r.hit;
  }
  assert.ok(last < 0.05, `4 m off a 6 m pass: ${last}`);
  // the same spot, a better thief takes more of what he gets to (hoops-odds.ts pickChance on his
  // steal rating); what he gets to is his legs and reach, the same
  // (a man out of his standing reach goes for it only when he takes it more often than not, as
  // in play: a poor thief there leaves it be)
  const was = d.skill.steal;
  let more = 0;
  // (every 5 cm across the edge of his reach: where he gets there the man it goes to has moved
  // on his run, so the edge falls where his legs put it)
  for (let i = 8; i <= 24; i++) {
    const off = i * 0.05;
    d.skill.steal = 30;
    const near = put(off);
    d.skill.steal = 95;
    const good = put(off);
    d.skill.steal = was;
    assert.ok(good.picked >= near.picked - 1e-12, `${off} m: ${good.picked} v ${near.picked}`);
    if (good.picked > near.picked + 1e-6) more++;
  }
  assert.ok(more > 0, 'a spot his rating decides');
  // far enough off that he never takes it more often than not: he doesn't go for it
  // (his reach short of it: only the passer's doubt of where he is gives it a chance)
  assert.ok(put(1.2).hit < 0.2, `1.2 m off: ${put(1.2).hit}`);
  // a loose ball off him the passer reads as theirs
  assert.equal(on.ours, 0);
  // (one function: no flight of every man's run and hands in it)
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    ),
    lane = src.slice(
      src.indexOf('  private laneOf('),
      src.indexOf('   * A read every look shares'),
    );
  // (whether he goes for it is the play's own call, hoops-ai.ts laneSpotOf and laneGoes, from
  // where his play has him on his beat: no go-for of the read's own)
  assert.match(lane, /AI\.laneSpotOf\(this, body, \(j\) => pt\(n \+ j\)/);
  assert.match(lane, /AI\.laneGoes\(pick\)/);
  assert.doesNotMatch(lane, /GO_FOR|r\.by - BALL_RADIUS|deepIn|laneRun|closingOut|goUpAt/);
});

test('loop 17: hands take a ball on the tick it is deepest in them, never at the edge of their reach on where it is going', () => {
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    ),
    touch = src.slice(src.indexOf('  private touch() {'), src.indexOf('  private bodies() {'));
  assert.match(
    touch,
    /coming = \(p: Player\) =>\s*!!b\.flight && this\.outNext\(p\) && this\.gripAt\(p, nx, ny, nz\) > this\.grip\(p\)/,
  );
  assert.match(
    touch,
    /if \(handsOut\(p, b\.x, b\.y, b\.z\)\) \{\s*if \(!coming\(p\)\) on\.push\(p\);/,
  );
  assert.match(touch, /K\.free\(p, MOVES\)\)\) &&\s*!coming\(p\)/);
  assert.match(touch, /p\.slot === s\.receiver && this\.pulls\(p, nx, nz\)\) \{\s*on\.push\(p\);/);
  // a catch in play, taken by the hands (`touch`): the ball as deep in them as it gets, or his
  // hands out no longer after this tick. The man it is thrown to takes it the video game's way
  // (`pulls`): his hands go to it once it is in his reach, on the tick it comes nearest him
  const e = staged('fix-deepest', (x) => x.st.ball.state === 'pass' && x.st.receiver >= 0);
  assert.ok(e, 'a pass in the air');
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    r = e.st.players[e.st.receiver],
    play = e.touch;
  e.touch = function () {
    const b = this.st.ball,
      was = b.state,
      now = this.gripAt(r, b.x, b.y, b.z),
      next = b.flight ? this.gripAt(r, ...K.arcAt(b, this.st.tick + 1)) : -Infinity,
      out = this.outNext(r),
      [nx, , nz] = b.flight ? K.arcAt(b, this.st.tick + 1) : [b.x, b.y, b.z],
      pulled = was === 'pass' && this.st.passer >= 0 && this.pulls(r, nx, nz);
    play.call(this);
    if (was === 'pass' && b.controller === r.slot && !pulled)
      assert.ok(
        !out || next <= now + 1e-9,
        `taken with it still coming in: ${now} now, ${next} next`,
      );
  };
  try {
    for (let i = 0; i < 120 && e.st.ball.state === 'pass'; i++) e.step([]);
  } finally {
    e.touch = play;
  }
});

test('loop 17: triple threat brings the ball down to its own place, and a pump fake brings it back down', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js'));
  const fake = H.HOOPS_MOVES['pump-fake'];
  assert.deepEqual(fake.ball[fake.ball.length - 1], [18, 'triple-threat']);
  // a ball left at the set point by the move before: triple threat takes it to its place
  const e = staged('fix-tt-ball', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    b = e.st.ball,
    def = H.HOOPS_MOVES['triple-threat'];
  b.anchor = 'shot-set';
  K.start(h, H.HOOPS_MOVES, 'triple-threat', e.st.tick, { force: true });
  for (let t = 0; t <= def.blendIn + 1; t++) {
    h.cursor = t;
    K.carry(b, h, def, H.ANCHORS, H.AVERAGE_HEIGHT);
  }
  assert.equal(b.anchor, 'triple-threat');
});

test('loop 17: a man of the passer’s own team never runs to his pass in the read: only one it comes into', () => {
  const { e, h, m, sx } = laneStage('fix-mate-runs');
  const t = e.team(h.team).find((o) => o !== h && o !== m);
  // (a step and a half off its line, standing: his legs could get him there, but he never goes)
  Object.assign(t, {
    x: sx * 3 + sx * 1.5,
    z: 0,
    vx: 0,
    vz: 0,
    want: [0, 0],
    facing: -Math.PI / 2,
    move: 'idle',
    cursor: 0,
    cutTo: null,
  });
  const lane = e.laneOf(h, m, 'chest-pass', null);
  assert.ok(lane.hit < 0.01, `in nobody's way: ${lane.hit}`);
});

test('loop 17: a defender with the inside on a crasher boxes him out: the man’s way to the miss comes through him', () => {
  // (a jump shot out of his hands and on its way: a layup or a dunk comes down at the rim)
  const up = (x) =>
    x.st.ball.state === 'shot' &&
    !!x.st.ball.flight &&
    !!x.st.shot &&
    (x.st.shot.kind === 'mid' || x.st.shot.kind === 'three') &&
    !!x.missNow();
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-box-inside' + (i || ''), up);
  assert.ok(e, 'a shot goes up');
  const s = e.st,
    [mx, mz] = e.missDown(),
    c = e.team(s.possession).find((o) => o.slot !== s.shot.by),
    off = [c, ...e.team(s.possession).filter((o) => o !== c)],
    def = e.team(e.other(s.possession)),
    d = def[0];
  // the rest (the shooter too) far off; him a step and a half from where it comes down,
  // standing; the defender a step from it, between them
  off
    .slice(1)
    .forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 9 : -9), z: mz + i, vx: 0, vz: 0 }));
  def
    .slice(1)
    .forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 10 : -10), z: mz - i, vx: 0, vz: 0 }));
  const ux = Math.sign(-mx) || 1;
  Object.assign(c, { x: mx + ux * 1.5, z: mz, vx: 0, vz: 0 });
  Object.assign(d, { x: mx + ux * 0.3, z: mz, vx: 0, vz: 0 });
  const pick = AI.boxOutPick(e, d, { x: mx, z: mz });
  assert.equal(pick?.slot, c.slot, 'his to box out');
});

test('loop 18: a man standing near where the miss comes down is in on it: the defender there boxes him out', () => {
  const up = (x) => x.st.ball.state === 'shot' && !!x.st.shot && !!x.missNow();
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-box-near' + (i || ''), up);
  assert.ok(e, 'a shot goes up');
  const s = e.st,
    [mx, mz] = e.missDown(),
    c = e.team(s.possession).find((o) => o.slot !== s.shot.by),
    off = e.team(s.possession).filter((o) => o !== c),
    def = e.team(e.other(s.possession)),
    d = def[0];
  off.forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 9 : -9), z: mz + i, vx: 0, vz: 0 }));
  def
    .slice(1)
    .forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 10 : -10), z: mz - i, vx: 0, vz: 0 }));
  // him standing a step and a half off it, not crashing; the defender a step from it on its far
  // side: nearer it than the man, but not between them, and no quicker to him than he is to it
  const ux = Math.sign(-mx) || 1;
  Object.assign(c, { x: mx + ux * 1.5, z: mz, vx: 0, vz: 0 });
  Object.assign(d, { x: mx - ux * 0.3, z: mz, vx: 0, vz: 0 });
  const pick = AI.boxOutPick(e, d, { x: mx, z: mz });
  assert.equal(pick?.slot, c.slot, 'his to box out: he gets there before it comes down');
  // the book has every man as it goes up, the way it has them at the iron
  const eng = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(eng, /t: 'up', men: this\.boardMen\(\)/);
});

test('loop 18: in transition the nearest man back stops the ball until its own man gets back; nobody trades men', () => {
  const ready = (x) =>
    x.st.phase === 'live' &&
    x.st.poss.early &&
    x.st.ball.controller >= 0 &&
    !x.st.shot &&
    x.st.players[x.st.ball.controller].team === x.st.possession;
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-stop-ball' + (i || ''), ready, 6000);
  assert.ok(e, 'a trip in transition');
  const s = e.st,
    h = s.players[s.ball.controller],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    def = e.team(e.other(h.team)),
    own = def.find((d) => AI.manOf(e, d)?.slot === h.slot),
    d = def.find((o) => o !== own),
    hisMan = AI.manOf(e, d),
    rest = def.filter((o) => o !== own && o !== d);
  assert.ok(own && d && hisMan);
  // the ball coming up the middle, its own man trailing behind it; the defender a few steps in
  // front of it (a second away at its pace), set in his stance facing it; the rest back under the
  // rim, facing up the floor
  // (how each stands is part of whether he is back: `between` runs his legs from there)
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    facingBall = K.heading(-sx, 0),
    set = {
      y: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      cover: -1,
      facing: facingBall,
      move: 'stance-defense',
      cursor: 0,
    };
  Object.assign(h, { x: 0, z: 0, vx: sx * 6, vz: 0 });
  // (on his feet running: a stretch can stage him up in the air off a tip at the other end)
  Object.assign(own, {
    x: -sx * 4,
    z: 1,
    y: 0,
    vx: sx * 6,
    vz: 0,
    vy: 0,
    cover: -1,
    move: 'run',
    cursor: 0,
  });
  Object.assign(d, { x: sx * 6, z: 0.5, ...set });
  rest.forEach((o, i) => Object.assign(o, { x: rx - sx * 1.5, z: rz + i - 1, ...set }));
  assert.equal(AI.stopper(e, d.team)?.slot, d.slot, 'he stops the ball');
  assert.equal(AI.manOf(e, d), hisMan, 'his own man is still his');
  // its own man back in front of it: the ball is his again
  Object.assign(own, { x: sx * 2, z: 0, vx: 0, vz: 0 });
  assert.equal(AI.stopper(e, d.team), null, 'its own man has it');
  // and the men getting back on a shot go at a sprint
  const ai = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  assert.match(
    ai,
    /backSpot\(e, p\);\n\s*\/\/ \(at a sprint[^\n]*\n\s*return steer\(e\.floor, p, x, z, p\.top, /,
    'the men getting back on a shot sprint',
  );
});

test('loop 18: in transition a defender beaten down the floor runs straight at his man spotting up at the arc, not to the rim first', () => {
  const ready = (x) =>
    x.st.phase === 'live' &&
    x.st.poss.early &&
    x.st.ball.controller >= 0 &&
    !x.st.shot &&
    x.st.players[x.st.ball.controller].team === x.st.possession;
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-straight-back' + (i || ''), ready, 6000);
  assert.ok(e, 'a trip in transition');
  const s = e.st,
    h = s.players[s.ball.controller],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    m = mates(e, h)[0],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === m);
  assert.ok(d);
  // his man standing on the wing at the arc; him up the floor behind him, nobody between them
  const wing = { x: rx - sx * 5.5, z: rz + 5 };
  Object.assign(m, { x: wing.x, z: wing.z, vx: 0, vz: 0 });
  Object.assign(d, { x: -sx * 2, z: wing.z, vx: sx * 3, vz: 0, cover: -1 });
  // (the man on the ball back in front of it, so he is the one who stops it, never this man)
  const hd = e.team(e.other(h.team)).find((o) => o !== d && AI.manOf(e, o) === h);
  if (hd) Object.assign(hd, { x: h.x + sx * 1.2, z: h.z, vx: 0, vz: 0 });
  s.beat.by[d.slot] = true;
  advanceDefense(e, s.teamDefense);
  AI.player(e, d, false);
  // his legs asked toward the man's front, not toward the rim
  const [wx, wz] = d.want,
    toMan = Math.atan2(wing.z + (rz - wing.z) * 0.15 - d.z, wing.x + (rx - wing.x) * 0.15 - d.x),
    toRim = Math.atan2(rz - d.z, rx - d.x),
    asked = Math.atan2(wz, wx),
    off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  assert.ok(off(asked, toMan) < off(asked, toRim), `asked ${asked} man ${toMan} rim ${toRim}`);
});

test('loop 18: on a shot a defender going to box out his man meets him body to body, never stepping round him', () => {
  const ready = (x) =>
    x.st.ball.state === 'shot' &&
    !!x.st.ball.flight &&
    x.st.tick - x.st.ball.flight.start > 40 &&
    !!x.missNow();
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-box-meet' + (i || ''), ready);
  assert.ok(e, 'a shot well up');
  const s = e.st,
    [mx, mz] = e.missDown(),
    c = e.team(s.possession).find((o) => o.slot !== s.shot.by),
    off = e.team(s.possession).filter((o) => o !== c),
    def = e.team(e.other(s.possession)),
    d = def[0];
  off.forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 9 : -9), z: mz + i, vx: 0, vz: 0 }));
  def
    .slice(1)
    .forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 10 : -10), z: mz - i, vx: 0, vz: 0 }));
  // him four steps off it running at it; the defender in his way, two steps in front of him
  const ux = Math.sign(-mx) || 1;
  Object.assign(c, { x: mx + ux * 4, z: mz, vx: -ux * 5, vz: 0, want: [-ux * 5, 0] });
  Object.assign(d, { x: mx + ux * 2, z: mz, vx: 0, vz: 0, move: 'idle', cursor: 0 });
  // (the fight for the spot, a rated roll, his: a crasher who gets round him is a race instead)
  c.skill = { ...c.skill, oreb: 0 };
  d.skill = { ...d.skill, dreb: 100 };
  assert.equal(AI.boxOutPick(e, d, { x: mx, z: mz })?.slot, c.slot, 'his to box out');
  // (the picks the shot held as the stretch had them, before the floor was staged: read again)
  s.shot.picks = [];
  AI.player(e, d, false);
  assert.equal(d.into, c.slot, 'he meets him');
});

test('box out: a defender going to meet his crasher runs at him all out, never braking onto a spot the man is past', () => {
  const ready = (x) =>
    x.st.ball.state === 'shot' &&
    !!x.st.ball.flight &&
    x.st.tick - x.st.ball.flight.start > 40 &&
    !!x.missNow();
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-box-meet' + (i || ''), ready);
  assert.ok(e, 'a shot well up');
  const s = e.st,
    [mx, mz] = e.missDown(),
    c = e.team(s.possession).find((o) => o.slot !== s.shot.by),
    off = e.team(s.possession).filter((o) => o !== c),
    def = e.team(e.other(s.possession)),
    d = def[0];
  off.forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 9 : -9), z: mz + i, vx: 0, vz: 0 }));
  def
    .slice(1)
    .forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 10 : -10), z: mz - i, vx: 0, vz: 0 }));
  // him running at the miss across the defender's front, the defender just ahead of him 1.2 m
  // off his line: a spot near enough that braking onto it would hold him under his top speed
  const ux = Math.sign(-mx) || 1;
  // (his hips square to his run, what he asks of his legs what they give him, `stride`; on his
  // run, no spot of the play he was on before to stop at, `toward`)
  Object.assign(c, {
    toward: null,
    x: mx + ux * 4,
    z: mz + 1.2,
    vx: -ux * 5,
    vz: 0,
    want: [-ux * 5, 0],
    ask: [-ux * 5, 0],
    turnIn: 0,
    facing: ux > 0 ? Math.PI : 0,
  });
  Object.assign(d, { x: mx + ux * 3.2, z: mz, vx: 0, vz: 0, move: 'idle', cursor: 0, want: null });
  // (the fight for the spot, a rated roll, his: a crasher who gets round him is a race instead)
  c.skill = { ...c.skill, oreb: 0 };
  d.skill = { ...d.skill, dreb: 100 };
  assert.equal(AI.boxOutPick(e, d, { x: mx, z: mz })?.slot, c.slot, 'his to box out');
  s.shot.picks = [];
  AI.player(e, d, false);
  assert.equal(d.boardWhy, 'meet');
  assert.equal(d.into, c.slot, 'he meets him');
  // (the run he plans on his look: at his top, to a point far past the meeting, never a spot
  // he brakes onto, hoops-move planned)
  const r = d.run,
    lead = Math.hypot(c.x - d.x, c.z - d.z) / Math.max(1, d.top),
    toLead = Math.hypot(c.x + c.vx * lead - d.x, c.z + c.vz * lead - d.z);
  assert.ok(r, 'a planned run');
  assert.ok(r.want >= d.top - 1e-9, `all out: ${r.want} of ${d.top}`);
  assert.ok(
    Math.hypot(r.x - d.x, r.z - d.z) > toLead + 5,
    `to a point well past the meeting, ${toLead} m on`,
  );
  // (braking onto the meeting, `steer`: no faster than he stops on it)
  const braked = Math.min(d.top, B.stopSpeed(d, toLead, M.FLOOR));
  assert.ok(braked < d.top - 0.3, `a spot he would brake onto: ${braked} of ${d.top}`);
  // his legs speed up every tick of the run to his next look, never braking
  const { TICK } = require(path.resolve(dir, 'live/core.js'));
  let was = 0;
  for (let k = 1; k <= AI.readEvery(d); k++) {
    const at = B.plannedAt(r, k * TICK),
      v = Math.hypot(at[2], at[3]);
    assert.ok(v >= was - 1e-9, `faster each tick: ${v} after ${was}`);
    was = v;
  }
  const ai = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  assert.match(
    ai,
    /return push\(\s*e\.floor,\s*p,\s*\(ax \/ al\) \* p\.top,\s*\(az \/ al\) \* p\.top,/,
  );
  assert.match(ai, /chase\(e\.floor, p, x, z, man\.vx, man\.vz, p\.top,/);
});

test('loop 18: on a shot a crasher meets the man coming to box him out, never running round him or into him', () => {
  const HM = require(path.resolve(dir, 'live/hoops-move.js'));
  const up = (x) => x.st.ball.state === 'shot' && !!x.st.shot && !!x.missNow();
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-crash-meet' + (i || ''), up);
  assert.ok(e, 'a shot goes up');
  const s = e.st,
    [mx, mz] = e.missDown(),
    c = e.team(s.possession).find((o) => o.slot !== s.shot.by),
    d = e.team(e.other(s.possession))[0],
    ux = Math.sign(-mx) || 1,
    // (everyone else well away)
    others = s.players.filter((o) => o !== c && o !== d);
  others.forEach((o, i) =>
    Object.assign(o, { x: mx + (i % 2 ? 10 : -10), z: mz + i - 4, vx: 0, vz: 0 }),
  );
  const ask = (boards) => {
    // him running at the miss, the defender a stride in his way, coming to box him out
    Object.assign(c, { x: mx + ux * 4, z: mz, vx: -ux * 5, vz: 0, facing: ux > 0 ? Math.PI : 0 });
    Object.assign(d, { x: mx + ux * 2.6, z: mz + 0.1, vx: 0, vz: 0, into: c.slot, move: 'idle' });
    HM.steer(
      { players: s.players, attacking: s.possession, now: s.tick, boards },
      c,
      mx,
      mz,
      c.top,
    );
    const l = Math.hypot(d.x - c.x, d.z - c.z);
    return {
      angle: Math.abs(Math.atan2(c.want[1], -ux * c.want[0])),
      closing: (c.want[0] * (d.x - c.x) + c.want[1] * (d.z - c.z)) / l,
    };
  };
  const swerve = ask(false),
    meet = ask(true);
  assert.ok(swerve.angle > 0.05, `off a shot he steps round him: ${swerve.angle}`);
  assert.ok(meet.angle < swerve.angle / 2, `on a shot he doesn't: ${meet.angle}`);
  // (and never runs into him: braked to what stops him short of the man, hoops-body avoid)
  assert.ok(meet.closing < c.top - 1, `braked onto him: ${meet.closing} of ${c.top}`);
  // and the engine's floor knows a shot is up
  const eng = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(eng, /boards: !!s\.shot && \(b\.state === 'shot' \|\| b\.state === 'rim'\)/);
});

test('loop 17: the staff never starts a throw whose coast takes him over a line with the ball', () => {
  const e = staged('fix-coast-pass', holding);
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h)[0],
    H = require(path.resolve(dir, 'live/hoops.js')),
    side = H.COURT.h / 2;
  // a step off the sideline, going at it at a run: the windup carries him over before he stops
  Object.assign(h, { z: Math.sign(h.z || 1) * (side - 0.6), vx: 0, vz: Math.sign(h.z || 1) * 4 });
  assert.equal(AI.coastsIn(h, 'chest-pass'), false);
  assert.equal(e.pass(h, m, 'chest-pass'), false, 'not thrown');
  // standing there, he throws it
  Object.assign(h, { vx: 0, vz: 0 });
  assert.equal(AI.coastsIn(h, 'chest-pass'), true);
});

test('loop 17: a defender in his man’s way to the miss runs into him, never braking onto a spot the man is past', () => {
  const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
      'utf8',
    ),
    reb = src.slice(src.indexOf('function rebound('), src.indexOf('function backSpot('));
  assert.match(
    reb,
    /ahead =\s*\(\(p\.x - man\.x\) \* \(mx - man\.x\) \+ \(p\.z - man\.z\) \* \(mz - man\.z\)\) \/ ml >=\s*-\(p\.radius \+ man\.radius\);/,
  );
  // (all out at the lead point, never `steer`, which brakes to stop on it)
  // (where the man's legs have him, on their ratings, by the time his own get him there)
  assert.match(
    reb,
    /lead = B\.timeTo\(p, man\.x, man\.z, false\),\s*g = B\.goneTo\(man, lead\),\s*tx = g\[0\],\s*tz = g\[1\],/,
  );
  assert.match(reb, /\(ax \/ al\) \* p\.top,\s*\(az \/ al\) \* p\.top,/);
});

test('boards: a miss down on the floor ends every box out and everyone goes for it; a fight for one in the air is a quick leap', () => {
  // (with the man put there having seen it off the shooter's hands: until he has, he plays on,
  // engine boardSpot)
  const ready = (x) => {
    if (x.st.ball.state !== 'rim' || !x.st.shot || !x.st.ball.flight?.path) return false;
    const v = x.ballSeen(x.team(x.other(x.st.possession))[0]);
    return v.controller < 0 && v.state !== 'held' && v.state !== 'dribble';
  };
  let e = null;
  for (let i = 0; !e && i < 6; i++) e = staged('fix-floor-chase' + (i || ''), ready);
  assert.ok(e, 'a miss off the rim');
  const s = e.st,
    b = s.ball,
    def = e.team(e.other(s.possession)),
    d = def[0],
    o = e.team(s.possession).find((q) => q.slot !== s.shot.by),
    floor = e.onFloor;
  try {
    // (far off it, the rest of his team nearer: not his on the old count)
    def
      .slice(1)
      .forEach((q, i) => Object.assign(q, { x: b.x + 0.5 * (i + 1), z: b.z, vx: 0, vz: 0 }));
    Object.assign(d, { x: b.x + 7, z: b.z, vx: 0, vz: 0, move: 'idle', cursor: 0 });
    e.onFloor = () => true;
    AI.player(e, d, false);
    assert.match(d.boardWhy ?? '', /^(go|up) /, `goes for it: ${d.boardWhy}`);
    // a box out lets go of his man once it is on the floor
    Object.assign(d, { x: o.x + 0.6, z: o.z, move: 'box-out', partner: o.slot });
    assert.equal(AI.holds(e, d), false, 'no box out on a ball on the floor');
  } finally {
    e.onFloor = floor;
  }
  // the ball on the floor: loose, or a miss whose flight has come down to it
  const eng = src('hoops-engine.ts'),
    ai = src('hoops-ai.ts');
  assert.match(eng, /down = f\.path\[3 \* i \+ 1\] <= BALL_RADIUS \+ FLOOR_TOUCH;/);
  assert.match(
    ai,
    /\(!back && \(e\.onFloor\(\) \|\| B\.timeTo\(p, spot\.x, spot\.z\) <= \(spot\.tick - t\) \* TICK\)\)/,
  );
  assert.match(ai, /!e\.onFloor\(\) && boxesOut\(p, man, at\[0\], at\[1\]\)/);
  // a fight for it: the quick leap, its hands on the ball on the way up (sooner, lower than the
  // top of the jump), only with a man of theirs there to fight him for it
  const MV = require(path.resolve(dir, 'live/hoops.js')).HOOPS_MOVES,
    jump = MV['rebound-jump'],
    rise = MV['rebound-rise'];
  assert.ok(rise.markers.secure < jump.markers.secure, 'sooner');
  assert.equal(rise.markers.leave, jump.markers.leave);
  assert.equal(rise.markers.land, jump.markers.land);
  assert.match(eng, /\(fight \|\| m !== 'rebound-rise'\) && this\.handsAt\(p, m, y\)/);
  assert.match(eng, /K\.len\(q\.x - x, q\.z - z\) < BOARD_FIGHT/);
});

test('loop 19: a defender boxing out where the miss comes down goes up for it when it comes to him', () => {
  const K = require(path.resolve(dir, 'live/hoops-run.js'));
  // off the iron, on its way down: where it comes down to a man's hands (2 m), still a while off
  const at = (x) => {
    const b = x.st.ball;
    if (b.state !== 'rim' || !b.flight?.path || !x.st.shot) return null;
    for (let t = x.st.tick + 20; t < b.flight.start + b.flight.path.length / 3 - 1; t++) {
      const [px, py, pz] = K.arcAt(b, t),
        [, qy] = K.arcAt(b, t + 1);
      if (qy < py && py < 2.2) return [px, pz];
    }
    return null;
  };
  let e = null;
  for (let i = 0; !e && i < 8; i++) e = staged('fix-box-up' + (i || ''), (x) => !!at(x));
  assert.ok(e, 'a miss off the iron');
  const s = e.st,
    [mx, mz] = at(e),
    shooter = s.players[s.shot.by],
    c = e.team(s.possession).find((o) => o !== shooter),
    off = e.team(s.possession).filter((o) => o !== c),
    def = e.team(e.other(s.possession)),
    d = def[0];
  off.forEach((o, i) =>
    Object.assign(o, { x: mx + (i % 2 ? 9 : -9), z: mz + i, vx: 0, vz: 0, y: 0 }),
  );
  def
    .slice(1)
    .forEach((o, i) => Object.assign(o, { x: mx + (i % 2 ? 10 : -10), z: mz - i, vx: 0, vz: 0 }));
  // him right where it comes down, boxing out his man a body behind him, out from the rim
  const [rx, rz] = e.rim(s.possession),
    l = Math.hypot(mx - rx, mz - rz) || 1,
    ux = (mx - rx) / l,
    uz = (mz - rz) / l;
  Object.assign(d, { x: mx, z: mz, vx: 0, vz: 0 });
  Object.assign(c, { x: mx + ux * 0.6, z: mz + uz * 0.6, vx: 0, vz: 0 });
  K.start(
    d,
    HE.MOVES ?? require(path.resolve(dir, 'live/hoops.js')).HOOPS_MOVES,
    'box-out',
    s.tick,
    {
      partner: c.slot,
      force: true,
    },
  );
  const seen = [];
  let won = null;
  for (let n = 0; n < 300 && !won; n++) {
    e.step([]);
    const b = s.ball;
    seen.push(
      `${b.state}:${d.move}@${Math.hypot(d.x - b.x, d.z - b.z).toFixed(1)}/${b.y.toFixed(1)} c:${c.move}`,
    );
    const h = b.holder >= 0 ? b.holder : b.controller;
    if (h >= 0) won = s.players[h];
  }
  const moves = new Set(seen.map((x) => x.split(':')[1].split('@')[0]));
  assert.ok(
    [...moves].some((m) => /rebound|tip|scoop|catch|gather/.test(m)),
    `he went up for it: ${seen.filter((_, i) => i % 3 === 0).join(' ')}`,
  );
});

test('loop 19: one man rotates to the man a helper left; the rest stay with their own, so nobody is left free', () => {
  const defense = liveSrc('hoops-team-defense.ts');
  assert.match(defense, /if \(plan\.rotator >= 0\) return;/);
  assert.match(
    defense,
    /plan\.rotator = rotate;\s*const next = s\.players\[rotate\];\s*next\.cover = plan\.assignments\[helper\.slot\];/,
  );
  // on the floor: three defenders covering one man leave two of theirs nobody's; the rule keeps
  // every cover its own man
  const e = staged('fix-rotate-one', (x) => holding(x));
  assert.ok(e, 'a man with the ball');
  const def = e.team(e.other(e.st.possession));
  for (const d of def) d.cover = -1;
  const covered = def.map((d) => AI.manOf(e, d)?.slot).filter((x) => x !== undefined);
  assert.equal(new Set(covered).size, covered.length, 'each defender his own man');
});

test('loop 19: the passer reads the man guarding the catch where he is going on with his man: the ball that comes to his hands there is touched', () => {
  const put = (v) => {
    const { e, h, m, sx } = laneStage('fix-on-way'),
      s = e.st,
      d = e.team(e.other(h.team)).find((o) => e.guards(o, m)),
      vx = -sx * v;
    // (off the line 2 m, a poor thief: he can walk with his man without attacking the lane)
    Object.assign(d, {
      x: sx * 3 + sx * 2,
      z: 2.2,
      vx,
      vz: 0,
      want: [vx, 0],
      facing: Math.PI,
      move: 'walk',
      cursor: 0,
      cutTo: null,
      skill: { ...d.skill, steal: 20 },
    });
    const lane = e.laneOf(h, m, 'chest-pass', null),
      row = e.laneSeen.at(-1).men.find((x) => x[0] === d.slot);
    // the throw made: where the play has him as it leaves the hand and as it gets there, the
    // read's legs for him (his spot off his man re-picked on his beat in the windup, his cushion
    // on his first beat closing out: hoops-ai.ts offPick, cushionPick)
    e.pass(h, m, 'chest-pass');
    let rel = null,
      end = null;
    for (let n = 0; n < 90 && !end; n++) {
      e.step([]);
      if (!rel && s.ball.state === 'pass') rel = [d.x, d.z];
      if (rel && s.ball.state !== 'pass') end = [d.x, d.z];
    }
    assert.ok(end, 'the throw got there');
    const off = (a, x, z) => Math.hypot(a[0] - x, a[1] - z);
    assert.ok(
      off(rel, row[13], row[14]) < 0.1,
      `as it leaves the hand: ${rel} ${row.slice(13, 15)}`,
    );
    assert.ok(off(end, row[15], row[16]) < 0.25, `as it gets there: ${end} ${row.slice(15, 17)}`);
    return lane.hit;
  };
  // (both men where the play has them, above: walking into its way he is likelier on it)
  const standing = put(0),
    going = put(2.5);
  assert.ok(
    going > standing,
    `walking with his man into its way, it comes to his hands: ${going} vs ${standing}`,
  );
});

test('pace: the passer reads every man of theirs where he is going on to, not only the man on the catch', () => {
  // (run 31's book: of the passes picked off, the read had left every man of theirs be, the thief
  // walking with his man, closing out or in his stance on the passer: the ball came into hands
  // only the catcher's man was carried to)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  // (each man of theirs on his play's legs, every tick of its flight, `legsOf`, `spotOn`)
  assert.match(src, /\[px, pz\] = spotOn\(legs, t, k\),/);
  const { e, h, m, sx } = laneStage('fix-on-way-any');
  // (nor on the passer: the play has him on his guarding spot, `guardsBall`)
  const d = e.team(e.other(h.team)).find((o) => !e.guards(o, m) && !AI.guardsBall(e, o, h));
  assert.ok(d, 'a man not on the catch');
  Object.assign(d, {
    // (out of his reach of its way now, walking square into it as it comes)
    x: sx * 3 + sx * 1.2,
    z: 2.2,
    vx: -sx * 2.5,
    vz: 0,
    want: [-sx * 2.5, 0],
    facing: Math.PI,
    move: 'walk',
    cursor: 0,
    cutTo: null,
    skill: { ...d.skill, steal: 20 },
  });
  assert.ok(e.laneOf(h, m, 'chest-pass', null).hit > 0, 'walking into its way, it comes to him');
});

test('loop 19: the book has the ball and each man’s distance to it and his board play on every board line', () => {
  const eng = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  for (const t of ['up', 'flight', 'iron'])
    assert.match(
      eng,
      new RegExp(`t: '${t}',[^}]*men: this\\.boardMen\\(\\), ball: this\\.boardBall\\(\\)`),
    );
  assert.match(eng, /q\.boardWhy,\n/);
});
test('pace: the man on the ball slides with a drive he reads as real, and holds only on a fake he bought', () => {
  const e = staged('fix-slide', setHolding);
  assert.ok(e, 'a man holding it set in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === h);
  assert.ok(d, 'a man on him');
  const [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z),
    ux = (rx - h.x) / l,
    uz = (rz - h.z) / l,
    gap = AI.cushionOf(e, d, h);
  // (him on the man's line to the rim, his cushion off him, his legs asked for nothing: wherever
  // the stretch had him)
  Object.assign(d, {
    x: h.x + ux * gap,
    z: h.z + uz * gap,
    want: [0, 0],
    toward: null,
    pushOff: 0,
  });
  d.facing = require(path.resolve(dir, 'live/hoops-run.js')).heading(-ux, -uz);
  const play = (vx, vz) => {
    d.lag = { at: s.tick, until: s.tick + 600, x: d.x - ux * gap, z: d.z - uz * gap, vx, vz };
    d.vx = 0;
    d.vz = 0;
    s.poss.early = false;
    s.helping[d.slot] = undefined;
    advanceDefense(e, s.teamDefense);
    AI.player(e, d, false);
    return d.want;
  };
  // a drive read as real, going at the rim at 6 m/s: he goes with it
  const go = play(ux * 6, uz * 6);
  assert.ok(go[0] * ux + go[1] * uz > 1, `slides with the drive: ${go}`);
  // a fake he bought: he holds where he stood
  const hold = play(0, 0),
    along = (w) => w[0] * ux + w[1] * uz;
  assert.ok(
    Math.abs(along(hold)) < 0.5 && along(go) > along(hold) + 2,
    `holds on a fake: ${hold} against ${go} along ${[ux, uz]}`,
  );
  // (the read of a drive carries the man's speed as he sees it; a fake none)
  const ai = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  assert.match(ai, /vx: drive \? m\.vx : 0,\s*vz: drive \? m\.vz : 0,/);
  assert.match(ai, /x: held\.x, z: held\.z, vx: 0, vz: 0 \}/);
  // (a picture taken afresh this tick goes on as he sees it; one he is holding is a spot)
  assert.match(ai, /held = at === p\.lag && p\.lag\.at < t,/);
  assert.match(ai, /return \{ x, z, vx, vz \};/);
  assert.match(
    liveSrc('hoops-team-defense.ts'),
    /chase\(e\.floor, p, x, z, vx, vz, p\.top, face\)/,
  );
});

test('pace: a man holding it with his dribble used gets a reserved outlet coming to meet the ball', () => {
  const e = staged('fix-outlet', setHolding, 3000, 12);
  assert.ok(e, 'a man holding it set in the front court');
  const { advanceOffense } = require(path.resolve(dir, 'live/hoops-team-offense.js'));
  const s = e.st,
    h = s.players[s.ball.holder],
    plan = s.poss.offense;
  Object.assign(s, { guarded: 0, double: null });
  h.picked = false;
  advanceOffense(e, plan);
  assert.equal(plan.outlet, -1, 'a live dribble outside pressure needs no outlet');
  h.picked = true;
  s.tick++;
  advanceOffense(e, plan);
  const outlet = s.players[plan.outlet];
  assert.ok(outlet && outlet !== h && outlet.team === h.team, 'one teammate has the outlet');
  // the outlet heads for the ball, to a short pass off him
  Object.assign(outlet, { vx: 0, vz: 0, run: null });
  if (Math.hypot(h.x - outlet.x, h.z - outlet.z) <= 3.6) outlet.z = h.z > 0 ? -4.5 : 4.5;
  const l = Math.hypot(h.x - outlet.x, h.z - outlet.z);
  s.beat.by[outlet.slot] = true;
  AI.player(e, outlet, false);
  const r = outlet.run;
  assert.ok(r, 'the assigned player moves on the first beat');
  const off = Math.hypot(r.x - h.x, r.z - h.z);
  assert.ok(
    off < l && off <= Math.hypot(3.5, 1.2) + 1e-6,
    `comes to the ball: ${off} m off it from ${l.toFixed(2)} m`,
  );
  // On the next beat the outlet is already in range. Spacing must not send him away again.
  Object.assign(outlet, {
    x: h.x + ((outlet.x - h.x) * 2.8) / l,
    z: h.z + ((outlet.z - h.z) * 2.8) / l,
    vx: 0,
    vz: 0,
    run: null,
    toward: null,
  });
  s.tick++;
  advanceOffense(e, plan);
  assert.equal(plan.outlet, outlet.slot);
  AI.player(e, outlet, false);
  const held = outlet.run ?? outlet;
  assert.ok(Math.hypot(held.x - h.x, held.z - h.z) <= 3.1 + 1e-6);
});

// ---------------------------------------------------------------------------------------------
// the maintainer's playtest (Nov 25): ball handling is the game's, not the physics'

const HB_ = require(path.resolve(dir, 'live/hoops.js')).HOOPS_BUTTON;
const pad = (side, tick, o = {}) => ({
  tick,
  side,
  sx: 0,
  sz: 0,
  mx: 0,
  mz: 0,
  held: 0,
  pick: -1,
  call: '',
  ...o,
});
/** A person's stretch from a side inbound (his pad let be until he has it, but for the pass
 *  button the throw-in waits on: he calls for it a third of a second into the count, and again
 *  each third of a second it hasn't come), stepped with `pads` until `stop` or `most` ticks. */
function personPlays(seed, pads, stop = () => false, most = 1500, opts = {}) {
  // (`callFor: false`: the pads call for the throw-in themselves)
  const { callFor: callIn = true, ...o } = opts,
    e = new HE.HoopsLive();
  e.start(
    S.sampleStretch(seed, {
      people: ['Home'],
      restart: 'inbound-side',
      at: { x: 8, z: 7.62 },
      clockRuns: false,
      idleHelp: ['Home'],
      calls,
      ...o,
    }),
  );
  const events = [];
  let setAt = -1;
  for (let n = 0; n < most && !e.result; n++) {
    const t = e.st.tick + 1,
      s = e.st,
      inb = s.phase === 'set' && s.inbounder >= 0 ? s.players[s.inbounder] : null;
    setAt = inb && inb.team === 'Home' ? (setAt < 0 ? t : setAt) : -1;
    const call = callIn && setAt >= 0 && (t - setAt) % 20 === 19;
    e.step(
      pads(t, e).map((q) =>
        call && q.side === 'Home'
          ? { ...q, pressed: (q.pressed ?? 0) | HB_.pass, held: (q.held ?? 0) | HB_.pass }
          : q,
      ),
    );
    events.push(...e.events);
    if (stop(e, events)) break;
  }
  return { e, events };
}
const src = (f) =>
  require('node:fs').readFileSync(path.resolve(__dirname, '../lib/dynasty/live', f), 'utf8');

test('playtest: a dribble comes up at his hand through every turn, and no body knocks it loose', () => {
  // a person whipping his man round with the stick, a quarter turn every quarter second, at full
  // sprint: only a hand of theirs ever takes the ball off him
  let turned = 0;
  for (const seed of ['fix-turn-a', 'fix-turn-b', 'fix-turn-c']) {
    let from = -1;
    const dirs = [
        [100, 0],
        [0, 100],
        [-100, 0],
        [0, -100],
      ],
      { e, events } = personPlays(
        seed,
        (t, e) => {
          const s = e.st,
            h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null;
          if (
            from < 0 &&
            h &&
            h.team === 'Home' &&
            s.phase === 'live' &&
            !h.move.startsWith('catch')
          )
            from = t;
          if (from < 0) return [pad('Home', t)];
          const [sx, sz] = dirs[Math.floor((t - from) / 15) % 4];
          return [pad('Home', t, { sx, sz, held: HB_.sprint })];
        },
        (e) => from >= 0 && e.st.tick > from + 240,
      );
    if (from < 0) continue;
    turned++;
    for (const [i, x] of events.entries())
      if (x.t === 'turnover' && x.kind === 'lost-ball')
        assert.ok(
          events.slice(Math.max(0, i - 2), i).some((y) => y.t === 'steal'),
          `${seed}: a lost ball only to a hand of theirs`,
        );
    assert.ok(e);
  }
  assert.ok(turned >= 2, `dribbled in ${turned} of 3`);
  // (the bounce follows his hand every tick; nothing in the engine loses it for being off him,
  // and no body in its way knocks it loose)
  const eng = src('hoops-engine.ts');
  assert.match(eng, /the bounce comes up into his hand wherever his feet take him/);
  assert.doesNotMatch(eng, /dribbleInto|loseBall|bounceLoss|pushMiss/);
  assert.doesNotMatch(src('hoops-move.ts'), /withBall\(/);
});

test('playtest: a pass meant for a man goes into his hands once it is in his reach', () => {
  const free = (e) => holding(e) && e.can(e.st.players[e.st.ball.holder]),
    e = staged('fix-pull', free, 3000, 16);
  assert.ok(e, 'a man holding it');
  const s = e.st,
    b = s.ball,
    h = s.players[b.holder],
    r = mates(e, h)[0],
    // (the ball beside him, a step out past his arm and coming no nearer)
    at = (off) => {
      b.x = r.x + off;
      b.z = r.z;
      b.y = 1.2;
      return e.pulls(r, b.x + 0.1, b.z);
    };
  s.receiver = r.slot;
  assert.equal(at(r.arm + 0.5), true, 'a step past his arm, his hands go to it');
  assert.equal(at(r.arm + 0.8), false, 'farther than a step, not yet');
  // thrown from every staged hold: it is the receiver's, or a hand of theirs that got there first
  let caught = 0,
    thrown = 0;
  const seen = [];
  // (as many staged holds as it takes for five throws: a stretch can end before one comes)
  for (const seed of 'abcdefghij'.split('').map((c) => 'fix-pull-' + c)) {
    if (thrown >= 5) break;
    const g = staged(seed, free, 3000, 12);
    if (!g) continue;
    // (to the man his own read has the throw safest to, as a passer throws: the throws to the
    // nearest man it lost to a hand were the ones it read lost two times in three and more)
    const gh = g.st.players[g.st.ball.holder],
      to = mates(g, gh)
        .map((o) => [o, g.laneRisk(gh, o)])
        .sort((a, c) => a[1] - c[1])[0][0];
    // (the passer's own read of the throw, for the message: how likely it is lost)
    const risk = g.laneRisk(gh, to);
    if (!g.pass(gh, to)) continue;
    thrown++;
    let uncaught = false,
      flew = false;
    for (let n = 0; n < 240; n++) {
      g.step([]);
      if (g.events.some((x) => x.t === 'pass-uncaught')) uncaught = true;
      // (a short one is in his hands the tick it is thrown: its flight is the throw's stamp)
      if (g.st.ball.state === 'pass' || g.events.some((x) => x.t === 'pass')) flew = true;
      else if (flew) break;
    }
    assert.equal(uncaught, false, `${seed}: no pass goes by the man it is for`);
    // (his, or a hand of theirs got to it first: a throw his read had as theirs, into a man)
    const t = g.st.touch >= 0 ? g.st.players[g.st.touch] : null;
    // (or his hands on it and his ball security's one roll dropping it, `dropChance`)
    const dropped = g.st.poke?.how === 'drop' && g.st.poke.on === to.slot;
    if (g.st.ball.controller === to.slot) caught++;
    seen.push(
      `${seed} read lost ${Math.round(risk * 100)}%: ${g.st.ball.controller === to.slot ? 'caught' : t ? 'taken by ' + t.slot : 'not his'}`,
    );
    if (g.st.ball.controller !== to.slot)
      assert.ok(
        dropped || (t && t.team !== gh.team),
        `${seed}: not his only when a hand of theirs got to it, or he dropped it`,
      );
  }
  assert.ok(thrown >= 4 && caught >= 3, `caught ${caught} of ${thrown}: ${seen.join('; ')}`);
});

test('playtest: the opening tip goes straight to the point guard of the man who wins it', () => {
  for (let i = 0; i < 6; i++)
    for (const side of ['Home', 'Away']) {
      const e = new HE.HoopsLive();
      e.start(
        S.sampleStretch('fix-tip' + i, {
          people: [side],
          restart: 'tip',
          at: { x: 0, z: 0 },
          clockRuns: false,
          calls,
        }),
      );
      let won = null;
      for (let n = 0; n < 900 && !e.result; n++) {
        // (a person's stick pushed hard the whole way: the tap still goes to his point guard)
        e.step([pad(side, e.st.tick + 1, { sx: 100, sz: 100 })]);
        const tip = e.events.find((x) => x.t === 'tip');
        if (tip) won = e.st.players[tip.won];
        if (won && e.st.ball.controller >= 0 && e.st.ball.state !== 'pass') break;
      }
      assert.ok(won, 'the ball is tipped');
      const c = e.st.players[e.st.ball.controller];
      assert.equal(c.team, won.team, `tip ${i} ${side}: his team has it`);
      assert.equal(c.spot, 1, `tip ${i} ${side}: in his point guard's hands`);
    }
});

test("playtest: a person's defender playing up on his man stops at a cushion, and a bump is play on", () => {
  // the person steering his defender straight at the man with the ball the whole trip, no button
  let fouls = 0,
    played = 0,
    closest = Infinity;
  const seen = [],
    steered = new Map();
  for (const seed of ['fix-cushion-a', 'fix-cushion-b', 'fix-cushion-c']) {
    steered.clear();
    const { events } = personPlays(
      seed,
      (t, e) => {
        const s = e.st,
          h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null,
          me = s.players.find((p) => p.team === 'Away' && e.padFor(p));
        if (me) steered.set(t, me.slot);
        if (!h || !me || h.team === 'Away') return [pad('Away', t)];
        if (h)
          closest = Math.min(closest, Math.hypot(h.x - me.x, h.z - me.z) - h.radius - me.radius);
        return [pad('Away', t, { sx: (h.x - me.x) * 100, sz: (h.z - me.z) * 100 })];
      },
      (_, ev) => ev.some((x) => x.t === 'shot' || x.t === 'turnover'),
      1500,
      { people: ['Away'], idleHelp: [] },
    );
    played++;
    // (the man the person steers then: his computer teammates' own rated reaches are theirs)
    const called = events.filter(
      (x) => x.t === 'foul' && steered.get(x.tick) === x.by && x.kind !== 'shooting',
    );
    fouls += called.length;
    for (const x of called) seen.push({ seed, ...x });
  }
  assert.equal(played, 3);
  assert.equal(fouls, 0, `never a foul for just being on him: ${JSON.stringify(seen)}`);
  assert.ok(closest > -0.05, `kept off his body (closest gap ${closest.toFixed(2)} m)`);
  const mv = src('hoops-move.ts'),
    eng = src('hoops-engine.ts');
  assert.match(
    mv,
    /if \(v > 0 && p\.team !== f\.attacking && !f\.boards\) \[wx, wz\] = cushioned\(f, p, wx, wz\);/,
  );
  // (the referee: a bump that leaves the man on his feet is play on, unless he is going up to
  // shoot; bodies are walls, so a drive into a man is the body stopping him, the read the same)
  assert.match(eng, /if \(hit\.balance >= B\.STUMBLE && !this\.inShot\(holder\)\) continue;/);
  assert.match(
    eng,
    /meetValue\(p: Player, _o: Player, x: number, z: number, stop: number, wait = 0\) \{[\s\S]{0,200}return stop;\n  \}/,
  );
});

test('playtest: a person running along the baseline stays in; only straight out takes him over', () => {
  const run = (seed, sx, sz) => {
    let from = -1;
    return personPlays(
      seed,
      (t, e) => {
        const s = e.st,
          h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null;
        if (from < 0 && h && h.team === 'Home' && s.phase === 'live' && !h.move.startsWith('catch'))
          from = t;
        if (from < 0) return [pad('Home', t)];
        // toward the end his team attacks, on a slant to the baseline or straight at it
        const a = e.st.attack.Home;
        return [pad('Home', t, { sx: a * sx, sz, held: HB_.sprint })];
      },
      (e, ev) =>
        (from >= 0 && e.st.tick > from + 300) || ev.some((x) => x.t === 'out' || x.t === 'shot'),
    ).events;
  };
  let slant = 0;
  // (his own feet or dribble over the line; a ball a defender's reach knocks loose and out
  // is the defense's touch, not him going over)
  for (const seed of ['fix-base-a', 'fix-base-b', 'fix-base-c', 'fix-base-d'])
    for (const sz of [70, -70])
      if (run(seed, 70, sz).some((x) => x.t === 'out' && (x.how === 'feet' || x.how === 'dribble')))
        slant++;
  assert.equal(slant, 0, 'on a slant, into the corner too, the line holds him');
  // (straight out at a line he goes over it, `HEAD_ON`)
  assert.match(src('hoops-move.ts'), /if \(!headX && !headZ\) \{\s*lined\(f, p, wx, wz\);/);
});

test("playtest: a person's man who gets up over the iron dunks from a step or two out, his gather taking him in; a computer's only from his own reach", () => {
  // (the big man off the ball: one holding it with his dribble used takes no gather to the rim)
  const tallest = (e, t) => e.team(t).reduce((x, y) => (y.height > x.height ? y : x)),
    free = (e) => {
      if (!holding(e)) return false;
      const h = e.st.players[e.st.ball.holder];
      return e.can(h) && tallest(e, h.team) !== h;
    },
    e = staged('fix-pull-a', free, 3000, 12);
  assert.ok(e, 'a man holding it');
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    a = Math.sign(rx),
    big = e.team(h.team).reduce((x, y) => (y.height > x.height ? y : x));
  // (his run at the rim all his legs are asked for, facing it: no spot left he was steering to
  // from where the stretch had him, nor his hips turned another way)
  Object.assign(big, {
    toward: null,
    want: [a * 4, 0],
    ask: [a * 4, 0],
    turnIn: 0,
    facing: Math.atan2(0, a),
    // (fresh and steady: his jump as his ratings give it, not as the stretch has worn it)
    energy: 1,
    balance: 1,
  });
  // (nobody of theirs between him and the rim: a man in his way stops his run short of it, and
  // the reads of where they go have them steering round him as the play does)
  for (const o of e.team(e.other(h.team))) Object.assign(o, { x: -rx * 0.5, z: o.z, vx: 0, vz: 0 });
  // (the computer's big man from 2.5 m out: no pull, the ball goes up where his run has it)
  big.controlled = false;
  Object.assign(big, { x: rx - a * 2.5, z: rz, vx: a * 4, vz: 0 });
  assert.equal(e.releaseOf(big, 'dunk-one-hand').pull[0], 0, "a computer's man: no pull");
  assert.equal(e.canDunk(big), false, "2.5 m out the computer's big man lays it in");
  big.controlled = true;
  for (const off of [1.5, 2.5, 3.2]) {
    Object.assign(big, { x: rx - a * off, z: rz, vx: a * 4, vz: 0 });
    const r = e.releaseOf(big, 'dunk-one-hand');
    // (over the ring, where his hand pushes it in from: engine `DUNK_IN`)
    assert.ok(
      Math.hypot(r.x - rx, r.z - rz) <= HE.DUNK_IN,
      `${off} m out: it goes down at the rim`,
    );
    assert.equal(e.canDunk(big), true, `${off} m out: the big man dunks it`);
  }
  // (too far out for any gather: no dunk)
  Object.assign(big, { x: rx - a * 6, z: rz, vx: a * 4, vz: 0 });
  assert.equal(e.canDunk(big), false, 'from 6 m, a layup or a pull-up');
  // the play carries him in on the same pull the read has (`dunkPull`)
  assert.match(src('hoops-engine.ts'), /by\.x \+= dp\.sx \/ dp\.n;/);
});

test('playtest: against a man dribbling in place the defense settles, and nobody flickers between gaits', () => {
  // the person starts his dribble and then lets the stick be, the ball going up and down beside
  // him on the spot: every man of theirs off the ball settles in his stance rather than
  // restarting his feet over and over
  let from = -1,
    still = -1,
    resets = {},
    moves = {},
    e = null;
  // (the first of a few stretches that get him dribbling in place: one can end on a foul first)
  for (const seed of ['fix-settle', 'fix-settle-b', 'fix-settle-c', 'fix-settle-d']) {
    from = -1;
    still = -1;
    resets = {};
    moves = {};
    ({ e } = personPlays(
      seed,
      (t, e) => {
        const s = e.st,
          h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null;
        if (from < 0 && h && h.team === 'Home' && s.phase === 'live' && !h.move.startsWith('catch'))
          from = t;
        if (from < 0) return [pad('Home', t)];
        if (
          still < 0 &&
          t > from + 20 &&
          s.ball.state === 'dribble' &&
          h &&
          Math.hypot(h.vx, h.vz) < 0.2
        )
          still = t;
        if (still >= 0)
          for (const d of e.team('Away')) {
            if (d.slot === (e.manOf?.(d)?.slot ?? -2)) continue;
            const k = d.slot;
            // (a flicker: back into the move he was in two changes ago, within 8 ticks of it)
            const was = moves[k];
            if (was && (was[0] !== d.move || was[1] !== d.instance)) {
              if (was[3] === d.move && t - was[4] <= 8) resets[k] = (resets[k] || 0) + 1;
              moves[k] = [d.move, d.instance, t, was[0], was[2]];
            }
            if (!was) moves[k] = [d.move, d.instance, t, '', -Infinity];
          }
        return [pad('Home', t, t < from + 20 ? { sx: 40, sz: 0 } : {})];
      },
      (e) => still >= 0 && e.st.tick > still + 300,
    ));
    // (five seconds of it with the ball still his: not a stretch a foul or a steal ended)
    if (still >= 0 && e.st.tick > still + 300 && e.st.ball.controller >= 0) break;
  }
  assert.ok(still >= 0 && e.st.ball.controller >= 0, 'a man dribbling in place');
  const h = e.st.players[e.st.ball.controller],
    off = e.team('Away').filter((d) => !e.guards(d, h)),
    most = Math.max(...off.map((d) => resets[d.slot] || 0));
  assert.ok(
    most <= 1,
    `off the ball nobody flickers between gaits (most flickers in 5 s: ${most})`,
  );
  // (the bounce is no part of where they play: the defense plays the ball from his feet)
  const ai = src('hoops-ai.ts');
  assert.match(ai, /b: \{ x: number; z: number \} = e\.ballSpot\(\),/);
  assert.match(liveSrc('hoops-team-defense.ts'), /AI\.settled\(p, x, z, vx, vz\)/);
  assert.doesNotMatch(liveSrc('hoops-team-defense.ts'), /'stance-deny', t/);
  assert.match(src('hoops-run.ts'), /stay = \(k: string\) => \(m\.move === k \? HOLD_GAIT : 1\)/);
  // (a gait just gone into is kept a step before another)
  assert.match(src('hoops-run.ts'), /tick - m\.since < GAIT_STEP\s*\)\s*return;/);
});

test("playtest: a person's throw-in on pass goes the way the computer's would, and gets in", () => {
  let thrown = 0,
    inn = 0;
  for (let i = 0; i < 6; i++) {
    let pass = null;
    let planned;
    let watching = false;
    const { e } = personPlays(
      'fix-person-inbound' + i,
      (t, e) => {
        const ib = e.st.inbounder >= 0 ? e.st.players[e.st.inbounder] : null;
        // (pass pressed as soon as he is at the line with it, the stick let be)
        const ready = ib && ib.team === 'Home' && e.readyToInbound(ib);
        if (ready && !watching) {
          watching = true;
          const throwIn = e.throwIn;
          e.throwIn = (from, to, move) => {
            const chosen = e.passPlan(from, to).move;
            const accepted = throwIn.call(e, from, to, move);
            if (accepted) planned = chosen;
            return accepted;
          };
        }
        return [pad('Home', t, ready ? { pressed: HB_.pass, held: HB_.pass } : {})];
      },
      (e, ev) => {
        pass = pass ?? ev.find((x) => x.t === 'pass' && x.throwIn);
        return !!pass && e.st.ball.state !== 'pass' && e.st.ball.controller >= 0;
      },
      900,
      { idleHelp: [] },
    );
    if (!pass) continue;
    thrown++;
    if (e.st.players[e.st.ball.controller].team === 'Home') inn++;
    // (the throw his read picks for that man, never a forced line through the hands)
    assert.ok(planned);
    assert.equal(pass.move, planned);
  }
  assert.ok(thrown >= 4, `thrown in ${thrown} of 6`);
  assert.ok(inn >= thrown - 1, `in to his own ${inn} of ${thrown}`);
});

test('throw-in: a person plays the man coming to catch it, as in 2K, and it goes in to him when he calls for it', () => {
  let seen = null,
    pass = null;
  personPlays(
    'fix-person-catcher',
    (t, e) => {
      const s = e.st,
        ib = s.inbounder >= 0 ? s.players[s.inbounder] : null,
        ready = ib && ib.team === 'Home' && e.readyToInbound(ib);
      if (ready && !seen) {
        const mine = s.pads.find((d) => d.side === 'Home');
        seen = {
          pad: mine.slot,
          ib: ib.slot,
          pg: e.team('Home').find((o) => o.spot === 1 && o !== ib)?.slot,
        };
      }
      return [pad('Home', t, ready ? { pressed: HB_.pass, held: HB_.pass } : {})];
    },
    (e, ev) => {
      pass = pass ?? ev.find((x) => x.t === 'pass' && x.throwIn);
      return !!pass;
    },
    900,
    { idleHelp: [] },
  );
  assert.ok(seen, 'a Home throw-in at the line');
  assert.notEqual(seen.pad, seen.ib, 'never the inbounder');
  if (seen.pg !== undefined) assert.equal(seen.pad, seen.pg, 'the point guard coming to catch it');
  assert.ok(pass, 'thrown in');
  assert.equal(pass.to, seen.pad, 'to the man he plays');
  const eng = src('hoops-engine.ts');
  assert.match(eng, /pad\.slot = this\.catcherFor\(ib\);/);
  assert.match(eng, /return void this\.throwIn\(\s*p,\s*caller,/);
  assert.doesNotMatch(src('hoops-controls.ts'), /export function inbound\(/);
});

test('defense: a drive past its man gets one help, the man off the weak side who gets to the paint in front of it in time, the man the driver reads helping', () => {
  const e = staged('fix-help-weak', setHolding);
  assert.ok(e, 'a man holding it set in the front court');
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z),
    ux = (rx - h.x) / l,
    uz = (rz - h.z) / l,
    // (across the drive's line)
    px = -uz,
    pz = ux,
    put = (p, along, side, vx = 0, vz = 0) => {
      // (his legs asked for nothing more than he is doing, on his feet: wherever the stretch had
      // him)
      Object.assign(p, {
        x: rx - ux * along + px * side,
        z: rz - uz * along + pz * side,
        y: 0,
        vy: 0,
        vx,
        vz,
        want: [vx, vz],
        toward: null,
        pushOff: 0,
        balance: 1,
        move: 'idle',
        cursor: 0,
      });
      // (the offense facing the rim it goes at, the defense facing the ball)
      p.facing =
        p.team === h.team ? K.heading(rx - p.x, rz - p.z) : K.heading(h.x - p.x, h.z - p.z);
    };
  const mine = e.team(h.team).filter((o) => o !== h),
    theirs = e.team(e.other(h.team)),
    [onBall, strong, weak, up1, up2] = theirs,
    [wing, corner, far1, far2] = mine;
  // the man with it 6 m out going at the rim, his man beaten a step behind him; a wing a step
  // off the ball, a corner on the far side; two men far up the floor with their men; the two
  // men under in the gaps either side of the drive's line, facing the ball
  put(h, 6, 0, ux * 4, uz * 4);
  put(onBall, 7.3, 0);
  put(wing, 5.5, 3);
  put(corner, 1, -7);
  put(far1, 12, 4);
  put(far2, 12, -4);
  put(strong, 2, 1);
  put(weak, 2, -1);
  put(up1, 11, 4);
  put(up2, 11, -4);
  [
    [onBall, h],
    [strong, wing],
    [weak, corner],
    [up1, far1],
    [up2, far2],
  ].forEach(([d, m]) => {
    d.mark = m.slot;
    d.cover = -1;
  });
  s.helping = {};
  s.helpAt = -1;
  e.forget();
  AI.team(e);
  const helping = Object.keys(s.helping).map(Number),
    HB = require(path.resolve(dir, 'live/hoops-body.js')),
    race = (d) => {
      const [x, z] = AI.meetDrive(e, d, h, rx, rz);
      return `${d.slot} ${HB.timeTo(d, x, z).toFixed(2)}/${HB.timeTo(h, x, z, false).toFixed(2)}`;
    };
  assert.deepEqual(
    helping,
    [weak.slot],
    `the weak side helps: ${helping} (races ${race(strong)}, ${race(weak)})`,
  );
  // the driver reads the help by the same rule (one rule, `helperOf`): the same man
  assert.equal(AI.helperOf(e, h, [strong, weak, up1, up2]), weak);
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(src, /helper \?\?= AI\.helperOf\(/);
  // the man on the ball back in front of it: the help goes back to his own
  put(onBall, 5, 0);
  e.forget();
  AI.team(e);
  assert.equal(s.helping[weak.slot], undefined, 'back to his own');
});

test('referee: going for a miss or a loose ball, running into a man is play on unless it puts him off his feet', () => {
  const eng = src('hoops-engine.ts');
  assert.match(
    eng,
    /only knocking a man off his feet \(over the back, a push from behind\) is a foul[\s\S]{0,120}if \(other\.balance >= B\.STUMBLE\) continue;/,
  );
  assert.doesNotMatch(
    eng,
    /\(!loose \|\| screen \|\| !this\.inThePlay\(other\)\) && other\.balance >= B\.STUMBLE/,
  );
});

test('boards: a defender beside his man steps into him to box out; only from more than a body behind does he go round', () => {
  const ai = src('hoops-ai.ts');
  assert.match(
    ai,
    /ahead =\s*\(\(p\.x - man\.x\) \* \(mx - man\.x\) \+ \(p\.z - man\.z\) \* \(mz - man\.z\)\) \/ ml >=\s*-\(p\.radius \+ man\.radius\);/,
  );
});

// ---------------------------------------------------------------------------------------------
// Shoot, pass, drive: what each is worth for this trip, in points (Nov 25 design)

test('hold: keeping the ball is a flat point until 10 seconds are left, then down to nothing at the horn', () => {
  const e = staged('fix-hold-curve', holding);
  assert.ok(e);
  const team = e.st.possession;
  // (raw: before the other team's trip back is taken off; ends off: not the game's last trip)
  assert.equal(e.goingOn(team, 25, true, false), 0.5, 'a point (half points) with 25 left');
  assert.equal(e.goingOn(team, 10, true, false), 0.5, 'a point at 10');
  assert.equal(e.goingOn(team, 5, true, false), 0.25, 'half a point at 5');
  assert.equal(e.goingOn(team, 0, true, false), 0, 'nothing at the horn');
});

test('shot worth: points times the make and the foul, the miss the ball handed over, no board priced in', () => {
  const e = staged('fix-no-board', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  e.quality(h);
  assert.equal(e.lastOdds[5], 0, 'no board in the odds');
  assert.equal(e.noBoard(h.team, 0), -e.handOver(h.team, 0), 'a miss is the ball handed over');
});

test('drive: the get-by is rated, his handle and speed against the man on him', () => {
  const e = staged('fix-get-by', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    theirs = e.team(e.other(h.team)),
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z) || 1,
    man = theirs[0];
  // (the man square on his way to the rim, nobody else in it)
  Object.assign(man, { x: h.x + ((rx - h.x) / l) * 1.2, z: h.z + ((rz - h.z) / l) * 1.2 });
  const only = [man],
    base = e.getByChance(h, man, only, rx, rz);
  h.skill = { ...h.skill, handle: h.skill.handle + 10 };
  const better = e.getByChance(h, man, only, rx, rz);
  man.skill = { ...man.skill, contest: man.skill.contest + 20 };
  const guarded = e.getByChance(h, man, only, rx, rz);
  assert.ok(base > 0 && base < 1, `a chance: ${base}`);
  assert.ok(better > base, `a better handle gets by more: ${better} > ${base}`);
  assert.ok(guarded < better, `a better defender stops more: ${guarded} < ${better}`);
  // (a man off his line: nothing to get by)
  Object.assign(man, { x: h.x - ((rx - h.x) / l) * 2, z: h.z - ((rz - h.z) / l) * 2 });
  assert.equal(e.getByChance(h, man, only, rx, rz), 1, 'nobody in his way');
});

test("choice: the set's next pass gets the play's bonus; a look is taken only over holding it, the best one late", () => {
  assert.equal(AI.SET_BONUS, 0.075, '0.15 points');
  const e = staged('fix-choose', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    opts = () => [
      { kind: 'shot', v: 0.4 },
      { kind: 'pass', v: 0.38 },
      { kind: 'drive', v: 0.1 },
    ];
  assert.equal(AI.choose(e, h, opts(), 0.45), null, 'nothing over holding it: he holds it');
  // (with 5 seconds or fewer left no slack: the best every time)
  const left = e.clockLeft;
  try {
    e.clockLeft = () => 4;
    for (let k = 0; k < 20; k++) {
      h.think = k;
      assert.equal(AI.choose(e, h, opts(), 0).kind, 'shot');
    }
    // (early, now and then the one close to it, never the one far off)
    e.clockLeft = () => 25;
    const got = new Set();
    for (let k = 0; k < 200; k++) {
      h.think = k;
      got.add(AI.choose(e, h, opts(), 0).kind);
    }
    assert.deepEqual(
      [...got].sort(),
      ['pass', 'shot'],
      'the close pass sometimes, never the drive',
    );
  } finally {
    e.clockLeft = left;
  }
});

test('misread: how far off a read is goes with IQ, a 90 about ±0.02 points, a 50 about ±0.08', () => {
  const e = staged('fix-misread', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    sd = (iq) => {
      h.skill = { ...h.skill, iq };
      let n = 0,
        ss = 0;
      for (let k = 0; k < 2000; k++) {
        h.think = k;
        const v = AI.misread(e, h, 'shot');
        ss += v * v;
        n++;
      }
      // (in points)
      return 2 * Math.sqrt(ss / n);
    };
  const smart = sd(90),
    green = sd(50);
  assert.ok(Math.abs(smart - 0.02) < 0.004, `a 90: ${smart}`);
  assert.ok(Math.abs(green - 0.08) < 0.012, `a 50: ${green}`);
});

test('plays: pick and roll, pick and pop, and drive and kick use distinct team routes', () => {
  const sets = require(path.resolve(dir, 'live/hoops-plays.js')).SETS;
  for (const [id, role, action] of [
    ['high-pick', 5, 'roll'],
    ['spread-pop', 4, 'pop'],
  ]) {
    const [starting, screenSet] = sets[id].steps;
    assert.equal(starting.actions[role].do, 'screen');
    assert.equal(starting.actions[role].for, 1);
    assert.deepEqual(screenSet.when, { on: 'screen-set', by: role });
    assert.equal(screenSet.actions[1].do, 'drive');
    assert.equal(screenSet.actions[role].do, action);
  }
  const offense = liveSrc('hoops-team-offense.ts');
  assert.match(
    offense,
    /runningCut = route\?\.action\.do === 'roll' \|\| route\?\.action\.do === 'cut'/,
  );
  assert.match(offense, /reason = s\.drive >= 0 \|\| hRim < 3\.5 \? 'kickout' : 'swing'/);
});

test('reach: a rated roll at a live dribble or a held ball, never at a man going up with it or throwing it', () => {
  const e = staged('fix-reach-roll', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => e.guards(o, h)) ?? e.team(e.other(h.team))[0],
    r = {
      dribbling: false,
      ahead: 7,
      at: [h.x, 1, h.z],
      gap: -0.1,
      spread: 0.1,
      ball: 0.6,
      aim: 0.1,
    };
  // (what he shows, shown long enough for the man on him to see it: engine shows)
  const signalAs = (signal, f) => {
    const was = [h.signal, h.shownAt];
    [h.signal, h.shownAt] = [signal, s.tick - 1000];
    try {
      return f();
    } finally {
      [h.signal, h.shownAt] = was;
    }
  };
  const SIG = require(path.resolve(dir, 'live/hoops-move.js')).SIGNAL;
  assert.equal(
    signalAs(0, () => e.reachGoes(d, h, r)),
    true,
    'better than even: he goes',
  );
  assert.equal(
    signalAs(0, () => e.reachGoes(d, h, { ...r, ball: 0.4 })),
    false,
    'worse than even: he stays',
  );
  assert.equal(
    signalAs(SIG.shot, () => e.reachGoes(d, h, r)),
    false,
    'a shot he contests',
  );
  assert.equal(
    signalAs(SIG.pass, () => e.reachGoes(d, h, r)),
    false,
    'a pass he plays in the lane',
  );
  assert.equal(AI.GO_FOR, 0.5);
  // (no what-if of the man going by him: nothing pictured)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.ok(!/\blunging\b/.test(src), 'no lunge pictured anywhere');
});

test('reach: one swipe a touch, and the read is of knocking it out of his hold, not only getting a hand to it', () => {
  // (a man on the ball whose reach gets past the ball's edge with a hand that can land on it, as
  // a game has one)
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    onBall = (x, o, h) => {
      const r = x.reachOdds(o, h);
      return !!r && r.gap < 0 && O.reachAwayChance(o, 'take', r.gap, r.spread) > 0;
    };
  const e = staged('fix-reach-touch', (x) => {
    const c = x.st.ball.controller,
      h = c >= 0 ? x.st.players[c] : null;
    return (
      !!h &&
      x.st.phase === 'live' &&
      !x.st.shot &&
      x.team(x.other(h.team)).some((o) => x.guards(o, h) && onBall(x, o, h))
    );
  });
  assert.ok(e, 'a man on the ball whose reach gets to it');
  const s = e.st,
    h = s.players[s.ball.controller],
    d = e.team(e.other(h.team)).find((o) => e.guards(o, h) && onBall(e, o, h));
  {
    const r = e.reachOdds(d, h);
    // the read is the play's own strip (`contact`, hoops-odds.ts loosens): his hand as far into
    // it as his swipe beats the hold (the handler's ball security, strength and footing,
    // `gripOf`), never a hand onto it alone
    const onto = O.reachAwayChance(d, 'take', r.gap, r.spread);
    assert.ok(r.ball < onto, `out of his hold is less than a hand onto it: ${r.ball} < ${onto}`);
    const keep = h.skill.keep;
    h.skill.keep = 99;
    const sure = e.reachOdds(d, h).ball;
    h.skill.keep = 1;
    const loose = e.reachOdds(d, h).ball;
    h.skill.keep = keep;
    assert.ok(sure <= loose, `ball security keeps it: ${sure} <= ${loose}`);
  }
  // one swipe a touch: once he has reached at the ball this man has had since he got it, no more
  // until the ball is someone else's and comes back (a new touch), or he is on another man
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  assert.match(src, /if \(p\.swiped\.on === m\.slot && p\.swiped\.got === m\.got\) return;/);
  assert.match(src, /\) \{\s*p\.swiped = \{ on: m\.slot, got: m\.got \};/);
  // on the floor: no man reaches twice at one man's touch
  const g = staged(
    'fix-reach-once',
    (x) => x.st.phase === 'live' && x.st.ball.controller >= 0,
    3000,
  );
  assert.ok(g);
  const seen = new Map();
  let twice = 0,
    reaches = 0;
  for (let n = 0; n < 3000 && !g.result; n++) {
    g.step([]);
    for (const ev of g.events)
      if (ev.t === 'reach') {
        reaches++;
        const k = `${ev.by}:${ev.on}:${g.st.players[ev.on].got}`;
        if (seen.has(k)) twice++;
        seen.set(k, true);
      }
  }
  assert.equal(twice, 0, `${reaches} reaches, none twice at one touch`);
});

test('defense: help and screen coverage go to textbook spots, nothing pictured', () => {
  const defense = liveSrc('hoops-team-defense.ts');
  assert.doesNotMatch(defense, /weighSpots|helpSpot|passOrGo|\.asIf\(/);
  assert.match(defense, /AI\.meetDrive\(e, d, h, rx, rz\)/);
  assert.match(defense, /AI\.plantFor\(e, d, h, at\[0\], at\[1\]\)/);
  assert.match(liveSrc('hoops-ai.ts'), /function plantFor[^{]*\{\s*return e\.legalGuard\(/);
  assert.match(defense, /how === 'under' \? toward\(scr, rim, 0\.95\) : toward\(user, rim, 0\.4\)/);
});

test('commit: the man with the ball sticks with his choice a quarter second unless help, a double or a screen breaks it', () => {
  const e = staged('fix-commit', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    TICK_HZ = 1 / require(path.resolve(dir, 'live/core.js')).TICK;
  assert.ok(AI.commitOf(h) >= Math.round(0.25 * TICK_HZ), 'a quarter second at least');
  assert.ok(AI.commitOf(h) >= AI.readEvery(h), 'never quicker than his reaction');
  h.think = e.st.tick + 100;
  AI.interrupt(e, h);
  assert.equal(h.think, e.st.tick + 1, 'something changed: he looks again on his next beat');
  const defense = liveSrc('hoops-team-defense.ts'),
    offense = liveSrc('hoops-team-offense.ts');
  assert.match(
    defense,
    /s\.double = \{ team: plan\.team, by: helper\.slot, on: h\.slot \};\s*AI\.interrupt\(e, h\);/,
  );
  assert.match(
    defense,
    /s\.helping\[helper\.slot\] = s\.tick;[\s\S]{0,120}?AI\.interrupt\(e, h\);/,
  );
  assert.match(offense, /if \(sc\.kind === 'ball'\) interrupt\(e, user\);/);
  assert.match(offense, /p\.think = tick \+ Math\.max\(readEvery\(p\), PASS_BEAT\);/);
});

test('roles: each five takes its spots from its ratings: the creator at 1, the rim runner at 5, the post hub at 4', () => {
  const setup = S.sampleStretch('fix-roles', { restart: 'inbound-side', at: { x: 8, z: 7.62 } }),
    Sk = require(path.resolve(dir, 'hoops/skills.js')),
    r = (p, k) => Sk.skillOf(p.r, k);
  for (const team of Object.keys(setup.lineups)) {
    const five = setup.lineups[team].map((l) => l.player),
      spots = AI.roleSpots(five);
    assert.deepEqual([...spots].sort(), [1, 2, 3, 4, 5], 'each spot once');
    const at = (n) => five[spots.indexOf(n)],
      top = (by, among) => Math.max(...among.map(by));
    assert.equal(
      r(at(1), 'handle') + r(at(1), 'pass'),
      top((p) => r(p, 'handle') + r(p, 'pass'), five),
    );
    const rest = five.filter((p) => p !== at(1));
    assert.equal(
      r(at(5), 'finish') + r(at(5), 'oreb') + r(at(5), 'screen'),
      top((p) => r(p, 'finish') + r(p, 'oreb') + r(p, 'screen'), rest),
    );
    // (reordering the same five changes nobody's role)
    const back = AI.roleSpots([...five].reverse()).reverse();
    assert.deepEqual(back, spots);
  }
  const G = src('hoops-game.ts');
  assert.match(G, /this\.floor\[school\]\[i\] = inId;\s*this\.byRole\(school\);/);
});

test('box out: no running into a man; getting round the boxer is a rated roll, offensive against defensive boarding', () => {
  // (a man he holds his ground on behind him, coming at his back: he does not back into him
  // faster than he can stop, felt though not seen, hoops-body avoid)
  const body = {
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      facing: 0,
      radius: 0.3,
      plant: 20,
      turn: 1,
      read: 0.5,
      energy: 1,
      balance: 1,
    },
    held = [{ x: -0.8, z: 0, vx: 0, vz: 0, radius: 0.3, hold: true, felt: true }],
    ax = (B.avoid(body, -3, 0, held, { unit: 1, footing: 1 }), B.AVOIDED[0]);
  assert.ok(ax > -3 * 0.75, `braked onto the man at his back: ${ax}`);
  const e = staged('fix-box-roll', holding);
  assert.ok(e);
  const s = e.st,
    o = s.players[s.ball.holder],
    p = e.team(e.other(o.team))[0];
  s.shot = { upAt: 0, rounds: [] };
  const share = () => {
    let n = 0;
    for (let k = 0; k < 400; k++) {
      s.shot.upAt = k;
      if (AI.getsRound(e, o, p)) n++;
    }
    return n / 400;
  };
  try {
    // (even once the offensive edge is off his rating: `boardOf`)
    o.skill = { ...o.skill, oreb: 60 + O.OREB_EDGE };
    p.skill = { ...p.skill, dreb: 60 };
    const even = share();
    o.skill = { ...o.skill, oreb: 80 + O.OREB_EDGE };
    const better = share();
    assert.ok(Math.abs(even - AI.BOX_BEAT) < 0.07, `even: ${even}`);
    assert.ok(better > even + 0.15, `a better boarder gets round more: ${better} > ${even}`);
    // the same rating on both: the defense's inside spot, the crasher round less than BOX_BEAT
    o.skill = { ...o.skill, oreb: 60 };
    const same = share(),
      want =
        1 /
        (1 + Math.exp(-(Math.log(AI.BOX_BEAT / (1 - AI.BOX_BEAT)) - O.OREB_EDGE / AI.BOX_SPREAD)));
    assert.ok(Math.abs(same - want) < 0.07 && same < even, `same ratings: ${same} (want ${want})`);
    // his hands on the glass and every read of the board go on the same rating
    assert.equal(O.boardOf(o, true), 60 - O.OREB_EDGE);
    assert.equal(O.boardOf(p, false), p.skill.dreb);
    assert.equal(
      O.handSpread(o, 'oreb'),
      O.handSpread({ skill: { ...o.skill, keep: 60 - O.OREB_EDGE } }, 'keep'),
    );
    assert.equal(
      O.handSpread(p, 'dreb'),
      O.handSpread({ skill: { ...p.skill, keep: p.skill.dreb } }, 'keep'),
    );
    assert.match(src('hoops-engine.ts'), /O\.touchOf\(O\.boardOf\(q, mine\)\)/);
    assert.match(
      src('hoops-ai.ts'),
      /\(O\.boardOf\(o, true\) - O\.boardOf\(p, false\)\) \/ BOX_SPREAD/,
    );
  } finally {
    s.shot = null;
  }
  const mv = src('hoops-move.ts');
  assert.match(mv, /const into = boxing \|\| o\.slot === p\.into \|\| o\.slot === own;/);
});

test('box out: a man boxed out gets no hand to a miss past the man on him; the read of the board has the same fights', () => {
  const e = staged('fix-box-reach', holding);
  assert.ok(e);
  const s = e.st,
    o = s.players[s.ball.holder],
    q = e.team(e.other(o.team))[0],
    [rx, rz] = e.rim(o.team),
    sx = Math.sign(rx);
  // (the crasher 2 m off the rim, the man boxing him on him a body in front, toward the rim)
  Object.assign(o, { x: rx - sx * 2, z: rz, vx: 0, vz: 0 });
  Object.assign(q, { x: rx - sx * 1.4, z: rz, vx: 0, vz: 0, move: 'box-out', partner: o.slot });
  // a miss coming down over the man boxing him: none of it his
  assert.equal(e.boxedFrom(o, rx - sx * 1, rz), true, 'past the boxer: boxed out from it');
  // one coming down behind him, on his side: his to go get
  assert.equal(e.boxedFrom(o, rx - sx * 3.5, rz), false, 'behind him: his');
  // the man boxing goes for it himself: the box out is over
  q.move = 'rebound-jump';
  assert.equal(e.boxedFrom(o, rx - sx * 1, rz), false, "his man off him: anyone's");
  const eng = src('hoops-engine.ts'),
    ai = src('hoops-ai.ts');
  // the play's touch and his read of where he gets to it the same rule
  assert.match(eng, /if \(b\.state === 'rim' && this\.boxedFrom\(p, b\.x, b\.z\)\) continue;/);
  assert.match(eng, /if \(!loose && this\.boxedFrom\(p, x, z\)\) continue;/);
  // a man who wins the fight for the spot gets round him
  assert.match(ai, /round = !!pick && getsRound\(e, pick, p\),/);
});

test('box out: a defender keeps the man he picks for the shot, however the man moves after', () => {
  const e = staged('fix-box-keep', holding);
  assert.ok(e);
  const s = e.st,
    o = s.players[s.ball.holder],
    d = e.team(e.other(o.team))[0],
    other = e.team(o.team).find((q) => q !== o),
    [rx, rz] = e.rim(o.team),
    g = { x: rx, z: rz };
  s.shot = { by: o.slot, went: null, upAt: 0, rounds: [], picks: [] };
  try {
    // his pick in the play is held: asked again, the same man, whoever the pick would be now
    s.shot.picks[d.slot] = other.slot;
    assert.equal(AI.boxOutFor(e, d, g, true)?.slot, other.slot, 'held');
    // no pick yet: the play's pick is kept, a read's is not
    s.shot.picks = [];
    const p0 = AI.boxOutFor(e, d, g);
    assert.equal(s.shot.picks[d.slot], undefined, 'a read leaves the picks be');
    const p1 = AI.boxOutFor(e, d, g, true);
    assert.equal(p1?.slot, p0?.slot);
    if (p1) assert.equal(s.shot.picks[d.slot], p1.slot, 'the play keeps it');
  } finally {
    s.shot = null;
  }
  const ai = src('hoops-ai.ts'),
    eng = src('hoops-engine.ts');
  assert.match(ai, /man = pick && !round \? pick : null;/);
  // (the book's `boardMen` reads the pick; no read pictures a boxed floor)
  assert.ok(!/private boxOut\(/.test(eng), 'no boxed floor pictured in the engine');
});

test('a jump shot read goes up where the play has him: held at his plant until his legs stop him, not still running', () => {
  const e = staged('fix-plant-hold', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx);
  // (running at the rim at 5 m/s, 6 m out: a pull-up off it)
  Object.assign(h, { x: rx - sx * 6, z: rz, vx: sx * 5, vz: 0, y: 0 });
  for (const move of ['pull-up', 'jumper']) {
    const r = e.releaseOf(h, move),
      brake = M.brakeOf(h);
    // he leaves the floor stopped, as the play's hold at the plant has him (run.ts advance): no
    // more on him than one tick of his legs takes off
    assert.ok(r.vel <= brake + 0.05, `${move}: going up at ${r.vel} m/s`);
    // and no nearer the rim than his legs stop him in from 5 m/s
    const went = Math.abs(r.bx - h.x),
      stopIn = 25 / (2 * (brake * 60));
    assert.ok(went <= stopIn + 0.35, `${move}: ${went} m on, his stop in ${stopIn} m`);
  }
  assert.match(
    src('hoops-engine.ts'),
    /stop: \[number, number\] \| null = def\.stop !== undefined && wait > 0 \? \[def\.stop, wait\] : null,/,
  );
});

test('a planned dribble run brakes at the gather of a three and releases where the read had it', () => {
  const { e, s, h } = laneStage('fix-shot-gather-run');
  const [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx);
  for (const other of s.players) {
    Object.assign(other, {
      x: -sx * 10,
      z: other.slot - 5,
      y: 0,
      up: false,
      vx: 0,
      vz: 0,
      want: [0, 0],
      ask: [0, 0],
      run: null,
      toward: null,
      pushOff: 0,
      cutTo: null,
      move: 'idle',
      cursor: 0,
    });
  }
  Object.assign(h, { x: rx - sx * 7.9, z: rz, vx: sx * 2, picked: false, controlled: false });
  h.facing = sx > 0 ? 0 : Math.PI;
  s.guarded = 0;
  s.pads.length = 0;
  atChest(e);
  e.forget();
  e.dribbleTo(h, rx - sx * 2.5, rz, h.top);
  assert.equal(s.ball.state, 'dribble', 'he carries his dribble into the shot');
  assert.ok(h.run && (h.run.x - h.x) * sx > 4, 'his old plan keeps driving to the rim');
  s.beat.last[h.slot] = s.tick;
  const start = s.tick,
    read = e.releaseOf(h, 'three');
  assert.equal(read.points, 3);
  assert.ok(e.shoot(h, 'three'), 'the three starts off the run');
  let speed = Math.hypot(h.vx, h.vz);
  for (let tick = 0; tick < 60 && !s.shot?.went; tick++) {
    e.step([]);
    const next = Math.hypot(h.vx, h.vz);
    assert.ok(next <= speed + 1e-6, `gather tick ${tick}: sped up from ${speed} to ${next}`);
    speed = next;
  }
  assert.ok(s.shot?.went, 'the ball leaves his hands');
  assert.equal(s.shot.points, 3, 'the plant stays behind the line');
  assert.ok(Math.abs(s.shot.upAt - start - read.t / TICK_SEC) <= 2, 'release timing matches');
  const [x, y, z] = s.shot.went.from;
  assert.ok(
    Math.hypot(x - read.x, z - read.z) < 0.12,
    `released at ${x},${z}; read ${read.x},${read.z}`,
  );
  assert.ok(Math.abs(y - read.y) < 0.12, `released at height ${y}; read ${read.y}`);
});

// ---------------------------------------------------------------------------------------------
// the maintainer's playtest (Nov 25, 6:17 PM): the whole team at the ball on a throw-in, nobody moving off
// the ball, a layup that never left his hands

/** A drive staged on the floor of a held ball: the man with it 6 m out going at the rim, his man
 *  a step behind him, the rest placed as the drive-help test places them (each defender on the
 *  man named), ready for `AI.team`. */
function driveFloor(seed) {
  const e = staged(seed, setHolding, 3000, 40);
  if (!e) return null;
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z),
    ux = (rx - h.x) / l,
    uz = (rz - h.z) / l,
    put = (p, along, side, vx = 0, vz = 0) => {
      Object.assign(p, {
        x: rx - ux * along - uz * side,
        z: rz - uz * along + ux * side,
        y: 0,
        vy: 0,
        vx,
        vz,
        want: [vx, vz],
        toward: null,
        pushOff: 0,
        balance: 1,
        move: 'idle',
        cursor: 0,
      });
      p.facing =
        p.team === h.team ? K.heading(rx - p.x, rz - p.z) : K.heading(h.x - p.x, h.z - p.z);
    };
  const [wing, corner, far1, far2] = e.team(h.team).filter((o) => o !== h),
    [onBall, strong, weak, up1, up2] = e.team(e.other(h.team));
  put(h, 6, 0, ux * 4, uz * 4);
  put(onBall, 7.3, 0);
  put(wing, 5.5, 3);
  put(corner, 1, -7);
  put(far1, 12, 4);
  put(far2, 12, -4);
  put(strong, 2, 1);
  put(weak, 2, -1);
  put(up1, 11, 4);
  put(up2, 11, -4);
  [
    [onBall, h],
    [strong, wing],
    [weak, corner],
    [up1, far1],
    [up2, far2],
  ].forEach(([d, m]) => {
    d.mark = m.slot;
    d.cover = -1;
  });
  s.helping = {};
  s.helpAt = -1;
  const fresh = () => {
    e.forget();
  };
  fresh();
  return { e, s, h, put, fresh, onBall, strong, weak, up1, up2, wing, corner, far1, far2 };
}

test('playtest: no help or rotation while the ball is still coming up the floor; a man who rotated goes back to his own when the help does', () => {
  const f = driveFloor('fix-help-half');
  assert.ok(f, 'a man holding it set in the front court');
  const { e, s, put, fresh, onBall, strong, weak, up2 } = f;
  // in transition (the push still on, read on): nobody leaves his man for a drive
  s.poss.early = true;
  s.poss.push = true;
  // (the push not weighed again on this beat: it stands)
  const beat = e.holdsBeat,
    ball = s.players[s.ball.controller];
  e.holdsBeat = (p) => p !== ball && beat.call(e, p);
  AI.team(e);
  e.holdsBeat = beat;
  assert.equal(s.poss.early, true);
  assert.deepEqual(Object.keys(s.helping), [], 'no help in transition');
  s.poss.early = false;
  s.poss.push = false;
  fresh();
  AI.team(e);
  // (one of the two near the rim, whichever his read of the drive sends)
  const helps = Object.keys(s.helping).map(Number);
  assert.equal(helps.length, 1, 'the half-court drive gets its help');
  const help = s.players[helps[0]];
  assert.ok(help === weak || help === strong, `the help comes from under the rim (${help.slot})`);
  // a man rotated to the help's man; the man on the ball back in front of it: the help goes
  // back to his own, and so does the man who rotated
  up2.cover = help.mark;
  put(onBall, 5, 0);
  fresh();
  AI.team(e);
  assert.equal(s.helping[help.slot], undefined, 'the help back on his own');
  assert.equal(up2.cover, -1, 'the man who rotated back on his own');
  assert.equal(AI.manOf(e, up2), s.players[up2.mark]);
  const defense = liveSrc('hoops-team-defense.ts');
  assert.match(defense, /plan\.phase !== 'half-court'/);
  assert.match(defense, /clearHelp\(e, plan, mine\);/);
});

test('playtest: a person with the ball gets no set his staff called; his four move on their own, cutting and coming to screen for him', () => {
  let flowed = null,
    cut = false,
    screen = false;
  const { e } = personPlays(
    'fix-person-flow',
    (t, e) => {
      const s = e.st,
        ib = s.inbounder >= 0 ? s.players[s.inbounder] : null,
        ready = ib && ib.team === 'Home' && e.readyToInbound(ib),
        h = s.ball.holder >= 0 ? s.players[s.ball.holder] : null,
        // (he sizes his man up on the dribble where he caught it, a tap each other tick until he
        // is on it, so standing with it never runs a closely-guarded count out while his four
        // find their spots and stand on them)
        size = h && h.team === 'Home' && h.controlled && s.phase === 'live' && !h.picked && t % 2;
      return [
        pad(
          'Home',
          t,
          ready
            ? { pressed: HB_.pass, held: HB_.pass }
            : size
              ? { pressed: HB_.sizeUp, held: HB_.sizeUp }
              : {},
        ),
      ];
    },
    (e) => {
      const s = e.st,
        h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null;
      if (h && h.team === 'Home' && h.controlled && s.poss.team === 'Home') {
        flowed ??= { flow: s.poss.flow, started: s.poss.started };
        for (const o of e.team('Home')) {
          if (o === h || !o.job || o.job.done) continue;
          if (o.job.act.do === 'cut' && o.job.act.kind === 'basket') cut = true;
          if (o.job.act.do === 'screen' && o.job.act.kind === 'ball') screen = true;
        }
      }
      return cut && screen;
    },
    1500,
    { idleHelp: [] },
  );
  assert.ok(flowed, `the person has it (${e.result?.end ?? 'live'})`);
  assert.deepEqual(flowed, { flow: true, started: false }, 'no set: the five play off reads');
  assert.ok(screen, 'a big comes out to screen for him');
  assert.ok(cut, 'a man stood on his spot cuts to the rim');
  // no inbound play drawn up for a person's team either
  assert.match(src('hoops-engine.ts'), /!setup\.people\.includes\(setup\.ball\) &&/);
});

test('playtest: held Shoot where the spot gives a finish (no meter) goes up as a shot and leaves his hands', () => {
  const e = staged('fix-held-shoot', setHolding);
  assert.ok(e, 'a man holding it set in the front court');
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team);
  // the defense out of the way; he has used his dribble, so the spot's shot is his finish, not
  // a catch-and-shoot jumper
  for (const d of e.team(e.other(h.team))) Object.assign(d, { x: d.x > 0 ? 13 : -13, z: 7 });
  h.picked = true;
  const TIMED = ['jumper', 'three', 'pull-up', 'fadeaway', 'hook', 'free-throw'];
  let at = null;
  for (const d of [2.4, 2.6, 2.8, 3.1, 3.5]) {
    Object.assign(h, { x: rx - Math.sign(rx) * d, z: rz, vx: 0, vz: 0, y: 0 });
    h.facing = K.heading(rx - h.x, rz - h.z);
    if (!TIMED.includes(e.pickShot(h))) {
      at = d;
      break;
    }
  }
  assert.ok(at, 'a spot off the rim where the shot is a finish');
  const move = e.pickShot(h);
  s.pads.push(K.pad(h.team, h.slot, h.slot));
  h.controlled = true;
  const evs = [];
  let meterTicks = 0;
  for (let n = 0; n < 90 && !e.result; n++) {
    const t = s.tick + 1;
    e.step([pad(h.team, t, { held: HB_.shoot })]);
    evs.push(...e.events);
    if (s.meter?.by === h.slot) meterTicks++;
  }
  const shot = evs.find((x) => x.t === 'shot' && x.by === h.slot);
  assert.ok(shot, `the ${move} goes up as a shot from ${at} m`);
  assert.notEqual(s.ball.holder, h.slot, 'out of his hands');
  assert.equal(meterTicks, 0, 'a finish does not open the jump-shot meter');
});

test('playtest: the man with the ball shows each fake once a touch and makes two dribble moves at most, never spamming them', () => {
  // With a defender close and no good shot, drive or pass, the team policy lets the handler
  // work for space. Keep the same touch long enough to see it respect the move limits.
  const { newOffensePlan } = require(path.resolve(dir, 'live/hoops-team-offense.js'));
  const WORK = [
      'pump-fake',
      'jab-step',
      'pass-fake',
      'rip-through',
      'swing-through',
      ...AI.DRIBBLE_MOVES,
    ],
    FAKES = ['pump-fake', 'jab-step', 'pass-fake', 'hesitation'];
  for (const seed of ['fix-spam-held', 'fix-spam-dribble']) {
    // (a touch a whistle ends before he does anything is no touch to read: the next one staged)
    let counts = {},
      moves = 0;
    for (let tryAt = 0; tryAt < 4; tryAt++) {
      // (a touch of his own: not the end of a drive he has picked up, where the shot or the
      // kick is all that is left, hoops-ai.ts drive)
      const e = staged(seed + (tryAt ? `-${tryAt}` : ''), (x) => setHolding(x) && x.st.drive < 0);
      assert.ok(e, 'a man holding it set in the front court');
      atChest(e);
      const s = e.st,
        h = s.players[s.ball.holder],
        d = e.nearestFoe(h),
        point = e.court(h.team, 7.5, 0),
        orig = { quality: e.quality, attackValue: e.attackValue, passPlan: e.passPlan };
      Object.assign(h, { x: point[0], z: point[1], vx: 0, vz: 0, picked: false, think: s.tick });
      Object.assign(d, { x: h.x + s.attack[h.team] * 1.1, z: h.z, vx: 0, vz: 0 });
      Object.assign(s.poss, {
        flow: true,
        early: false,
        offense: newOffensePlan(h.team, s.poss.set, s.tick, false, true),
      });
      if (seed.endsWith('dribble')) e.dribble(h);
      e.quality = (p, ...a) => (p === h ? -1 : orig.quality.call(e, p, ...a));
      e.attackValue = (p, ...a) => (p === h ? -1 : orig.attackValue.call(e, p, ...a));
      e.passPlan = (p, ...a) =>
        p === h ? { value: -Infinity, risk: 1 } : orig.passPlan.call(e, p, ...a);
      counts = {};
      moves = 0;
      const got = h.got;
      let was = h.move,
        at = h.cursor;
      try {
        for (
          let n = 0;
          n < 900 && !e.result && s.ball.controller === h.slot && h.got === got;
          n++
        ) {
          e.step([]);
          // (a move started again runs from its start: the same move, its clock back)
          const again = h.move === was && h.cursor < at;
          at = h.cursor;
          if (h.move === was && !again) continue;
          was = h.move;
          if (!WORK.includes(h.move)) continue;
          counts[h.move] = (counts[h.move] ?? 0) + 1;
          if (AI.DRIBBLE_MOVES.includes(h.move) && h.move !== 'hesitation') moves++;
        }
      } finally {
        Object.assign(e, orig);
      }
      if (Object.keys(counts).length) break;
    }
    const shown = Object.keys(counts).length;
    assert.ok(shown > 0, `he works his man (${JSON.stringify(counts)})`);
    for (const f of FAKES)
      assert.ok(
        (counts[f] ?? 0) <= 1,
        `${f} ${counts[f]} times on one touch ${JSON.stringify(counts)}`,
      );
    assert.ok(moves <= 2, `${moves} dribble moves on one touch ${JSON.stringify(counts)}`);
    assert.ok(
      (counts['rip-through'] ?? 0) + (counts['swing-through'] ?? 0) <= 1,
      `ripped or swung through once a touch ${JSON.stringify(counts)}`,
    );
  }
  const offense = liveSrc('hoops-team-offense.ts');
  assert.match(offense, /p\.worked\.moves >= limit/);
  assert.match(offense, /p\.worked\.shown\.includes\(move\)/);
});

test('playtest: a person throwing in calls the pass himself: moving his catcher round, nothing comes in until he presses for it', () => {
  let ready = -1,
    early = null,
    pass = null;
  const WAIT = 120;
  personPlays(
    'fix-person-callin',
    (t, e) => {
      const s = e.st,
        ib = s.inbounder >= 0 ? s.players[s.inbounder] : null,
        at = ib && ib.team === 'Home' && e.readyToInbound(ib);
      if (at && ready < 0) ready = t;
      // (his stick working his catcher round a while, then let be a second with idle help on,
      // then the pass button)
      const go = ready >= 0 && t >= ready + WAIT,
        still = ready >= 0 && t >= ready + WAIT - 60;
      return [
        pad('Home', t, {
          mx: ready >= 0 && !still ? (Math.floor(t / 30) % 2 ? 100 : -100) : 0,
          ...(go ? { pressed: HB_.pass, held: HB_.pass } : {}),
        }),
      ];
    },
    (e, ev) => {
      const p = ev.find((x) => x.t === 'pass' && x.throwIn);
      if (p && ready >= 0 && p.tick < ready + WAIT) early ??= p;
      pass ??= p;
      return !!pass;
    },
    900,
    { callFor: false },
  );
  assert.ok(ready >= 0, 'a Home throw-in at the line');
  assert.equal(early, null, 'nothing thrown before he calls for it');
  assert.ok(pass, 'thrown in once he does');
  assert.match(
    src('hoops-engine.ts'),
    /idle help or not: the inbounder\s+\/\/ never throws it on his own read[^\n]*\n\s+if \(pad\) return;/,
  );
});

test('bodies are walls, Nov 29: a man running into a man stops at him like at a wall and slides along him; nobody is knocked off his feet, carried or moved off his spot, whatever the contact', () => {
  const Bd = require(path.resolve(dir, 'live/hoops-body.js')),
    man = (x, z, vx, vz) => ({ x, z, vx, vz, radius: 0.3, kg: 95, balance: 1 }),
    hits = [],
    go = (...men) =>
      Bd.bump(
        men,
        () => false,
        (a, b, h) => hits.push(h),
      );
  // a sprint straight into a man standing: the runner stops at him, the man stays put and up
  const a = man(0, 0, 8, 0),
    b = man(0.58, 0, 0, 0);
  go(a, b);
  assert.equal(a.vx, 0, 'his going into him stopped');
  assert.equal(b.vx, 0, 'nothing passed on to the man stood still');
  assert.equal(b.x, 0.58, 'the man stood still not moved off his spot');
  assert.ok(Math.abs(a.x - (0.58 - 0.6)) < 1e-9, 'the runner put back at his body');
  assert.equal(a.balance, 1);
  assert.equal(b.balance, 1);
  assert.equal(hits[0].lossA, 0);
  assert.equal(hits[0].lossB, 0);
  // into him at a slant: his going along him kept, a slide round him
  const c = man(0, 0, 6, 3),
    d = man(0.58, 0, 0, 0);
  go(c, d);
  assert.equal(c.vx, 0);
  assert.equal(c.vz, 3, 'sliding along him');
  // head on, both sprinting: both stop at each other, both on their feet
  const p = man(0, 0, 9, 0),
    q = man(0.5, 0, -9, 0);
  go(p, q);
  assert.equal(p.vx, 0);
  assert.equal(q.vx, 0);
  assert.equal(p.balance + q.balance, 2);
  // (the read of a run meeting a body takes the same wall, engine; a drive into a man is the
  // body stopping him, no whistle, `meetValue`)
  const eng = src('hoops-engine.ts');
  assert.match(eng, /const dva = Math\.max\(0, hvx \* nx \+ hvz \* nz\);/);
});

test('playtest: two men running into each other off the ball is play on, never a foul', () => {
  // (the first of a few stretches with a man holding it set)
  let e = null;
  for (let i = 0; !e && i < 4; i++) e = staged('fix-offball-bump' + (i || ''), setHolding);
  assert.ok(e, 'a man holding it set in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    o = e.team(h.team).find((m) => m !== h && Math.hypot(m.x - h.x, m.z - h.z) > 4),
    d = e.team(e.other(h.team)).find((m) => m !== e.nearestFoe(h) && m !== e.nearestFoe(o));
  assert.ok(o && d, 'a man off the ball and a defender away from him');
  // the defender running into the man's chest, nobody near the ball (harder is a flagrant)
  const ux = Math.sign(-o.x) || 1;
  // (both on their feet running: a man the stretch left up in a jump comes down first)
  const run = { y: 0, vy: 0, move: 'run', cursor: 0, since: s.tick, aim: null, up: false };
  Object.assign(d, run, { x: o.x - ux * 0.75, z: o.z, vx: ux * 3.5, vz: 0, want: [ux * 3.5, 0] });
  Object.assign(o, run, { vx: -ux * 2.5, vz: 0, want: [-ux * 2.5, 0] });
  const fouls = [];
  for (let n = 0; n < 30 && !e.result; n++) {
    e.step([]);
    fouls.push(...e.events.filter((x) => x.t === 'foul' && x.how === 'bump' && !x.onBall));
  }
  assert.deepEqual(fouls, [], 'play on');
  assert.match(
    src('hoops-engine.ts'),
    /if \(!this\.onTheBall\(mover, loose\) && !this\.onTheBall\(other, loose\)\) \{/,
  );
});

test('playtest: the padded base under each basket is solid: a man stops at it, slides along it, goes round it', () => {
  const Bd = require(path.resolve(dir, 'live/hoops-body.js')),
    BASE = 28.65 / 2,
    [x0, x1, z0, z1] = [BASE + 0.8, BASE + 3.2, -1.1, 1.1],
    off = (b) =>
      Math.hypot(b.x - Math.min(Math.max(b.x, x0), x1), b.z - Math.min(Math.max(b.z, z0), z1)),
    man = (o) => ({ x: BASE, z: 0, vx: 0, vz: 0, radius: 0.29, ...o });
  // straight at it: he stops his radius off its face, his speed into it gone
  const a = man({ x: x0 - 0.1, z: 0.2, vx: 4 });
  assert.ok(Bd.wall(a, x0, x1, z0, z1));
  assert.ok(Math.abs(a.x - (x0 - 0.29)) < 1e-9 && a.z === 0.2 && a.vx === 0, 'stopped at the pad');
  // at an angle: he keeps his speed along its face and slides off its corner
  const b = man({ x: x0 - 0.2, z: 0.5, vx: 3, vz: 3 });
  for (let n = 0; n < 60; n++) {
    [b.vx, b.vz] = [3, 3]; // (his legs still taking him there, behind the pad and past it)
    b.x += b.vx / 60;
    b.z += b.vz / 60;
    Bd.wall(b, x0, x1, z0, z1);
    assert.ok(off(b) >= b.radius - 1e-9, 'never in the pad');
  }
  assert.ok(b.z > z1 + b.radius && b.x > x0, 'slid along it and round it');
  // his middle inside it: out its nearest face
  const c = man({ x: x0 + 0.3, z: 0.1 });
  Bd.wall(c, x0, x1, z0, z1);
  assert.ok(Math.abs(c.x - (x0 - 0.29)) < 1e-9, 'out the court side');
  // clear of it: left be
  const d = man({ x: BASE - 1, z: 3, vx: 2 });
  assert.equal(Bd.wall(d, x0, x1, z0, z1), false);
  assert.equal(d.vx, 2);
  // in the game, both ends, every tick, whatever the man's legs want
  const e = staged('fix-pads', setHolding);
  assert.ok(e, 'a live trip');
  const s = e.st,
    h = s.players[s.ball.holder],
    [p, q] = e.team(e.other(h.team)).filter((m) => m !== e.nearestFoe(h));
  Object.assign(p, { x: BASE + 1.5, z: 0.2, vx: 3, vz: 0 });
  Object.assign(q, { x: -BASE - 1.5, z: -0.2, vx: -3, vz: 0 });
  e.step([]);
  const gap = (m) => {
    const ax = Math.abs(m.x);
    return Math.hypot(ax - Math.min(Math.max(ax, x0), x1), m.z - Math.min(Math.max(m.z, z0), z1));
  };
  assert.ok(gap(p) >= p.radius - 1e-6 && gap(q) >= q.radius - 1e-6, 'both pads keep him out');
  assert.match(src('hoops-engine.ts'), /B\.wall\(\s*p,/);
});

test("playtest: the AI's shot read rates each defender's contest (gap at the release, his speed, his hand) with no legs or flight played forward", () => {
  const e = staged('fix-rated-contest', setHolding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    them = e.team(e.other(h.team)),
    d = them[0],
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z),
    ux = (rx - h.x) / l,
    uz = (rz - h.z) / l;
  // (squared up to the rim, 5 m out)
  Object.assign(h, { x: rx - ux * 5, z: rz - uz * 5, vx: 0, vz: 0, facing: Math.atan2(uz, ux) });
  // everyone else far off
  them.forEach((o, i) => {
    if (o !== d) Object.assign(o, { x: h.x - 20 * s.attack[h.team], z: i - 2, vx: 0, vz: 0 });
  });
  const r = e.releaseOf(h, e.pickShot(h), [h.x, h.z, 0, 0]),
    at = (gap) => {
      Object.assign(d, { x: h.x + ux * gap, z: h.z + uz * gap, vx: 0, vz: 0 });
      d.facing = Math.atan2(h.z - d.z, h.x - d.x);
      s.tick++;
      return { v: e.quality(h), c: e.ratedContest(h, r, r.t, null).c };
    };
  const close = at(0.9),
    off = at(3),
    gone = at(9);
  assert.ok(e.legsTo === undefined && e.foresee === undefined, 'nothing played forward');
  assert.ok(
    close.c > off.c && off.c >= gone.c,
    `contest falls off with the gap: ${close.c} ${off.c} ${gone.c}`,
  );
  assert.ok(close.v < gone.v, `a contested shot reads worth less: ${close.v} ${off.v} ${gone.v}`);
  assert.equal(gone.c, 0, 'a man out of reach has no hand on it');
});

// ---- The forecasts replaced by ratings (Nov 25, the maintainer 11:11 PM) ----

test('playtest: the what-ifs are gone: a pass fake and a dribble move are rated, the off-ball spots read by room from the defense', () => {
  const fs = require('node:fs'),
    src = fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'), 'utf8'),
    ai = fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'), 'utf8'),
    method = (name) => {
      const a = src.indexOf(`  ${name}(`);
      return src.slice(a, src.indexOf('\n  }\n', a));
    },
    fn = (name) => {
      const a = ai.indexOf(`function ${name}(`);
      return ai.slice(a, ai.indexOf('\n}\n', a));
    };
  for (const m of ['passFake', 'moveValue', 'private holdFor'])
    assert.ok(!/asIf|B\.stride\(|B\.ahead\(|cutFrom/.test(method(m)), `${m}: nothing pictured`);
  assert.ok(!/asIf/.test(fn('giveAndGo')) && /roomAt\(/.test(fn('giveAndGo')));
  const inbound = fn('advanceInbound');
  assert.doesNotMatch(inbound, /asIf|B\.stride\(|B\.ahead\(/);
  assert.match(inbound, /room = Math\.min\(room, K\.len\(d\.x - tx, d\.z - tz\)\);/);
  assert.match(inbound, /q = room \+ lane - K\.len\(p\.x - tx, p\.z - tz\)/);
  assert.doesNotMatch(
    liveSrc('hoops-team-offense.ts'),
    /\.asIf\(/,
    'the possession plan does not play a second floor',
  );
  assert.ok(!/aheadAsSeen/.test(src), 'no inbound floor played on');
  const e = staged('fix-rated-moves', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => e.guards(o, h)) ?? e.team(e.other(h.team))[0];
  // a better handle gets by more often, a better defender less
  const was = { handle: h.skill.handle, contest: d.skill.contest };
  try {
    h.skill.handle = 50;
    const base = e.moveBy(h, d);
    h.skill.handle = 80;
    assert.ok(e.moveBy(h, d) > base, 'the handle gets him by');
    d.skill.contest = 90;
    assert.ok(e.moveBy(h, d) < e.moveBy(h, { ...d, skill: { ...d.skill, contest: 50 } }));
  } finally {
    h.skill.handle = was.handle;
    d.skill.contest = was.contest;
  }
  for (const move of ['crossover', 'spin-move'])
    if (HE.MOVES[move]) assert.ok(Number.isFinite(e.moveValue(h, d, move)), move);
  // a pass fake is worth what it buys as often as his man bites, nothing more
  const f = e.passFake(h);
  if (f) assert.ok(Number.isFinite(f.value), 'a pass fake priced');
});

// ---- The last AI forecasts rated (Nov 26, the maintainer 1:17 AM): one system, nothing played forward ----

const engineSrc = () =>
  require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
const methodOf = (text, name) => {
  const a = text.indexOf(`  ${name}(`);
  assert.ok(a >= 0, `${name} is there`);
  return text.slice(a, text.indexOf('\n  }\n', a));
};
const playedForward = /asIf\(|B\.stride\(|B\.ahead\(|steerAhead|legsTo|foresee|looseRace|racerOf/;

test('rated: jump or stay down at a shot is a pick of his rated ways, his own man or (for a helper) home, nothing played forward', () => {
  const e = staged('fix-rated-rise', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = -Math.sign(rx) || -1,
    q = { ...h, x: rx + sx * 1.2, z: rz, vx: 0, vz: 0, y: 0 },
    r = e.releaseOf(q, 'layup'),
    them = e.team(e.other(h.team));
  // a man a step off the finish: what he does is one of his own rated ways (down, or up)
  const d = them[0];
  Object.assign(d, { x: rx + sx * 0.4, z: rz + 0.8, vx: 0, vz: 0, y: 0 });
  const w = e.ratedWays(q, d, r, 0.5),
    pick = e.risesAt(q, d, r, 0.5);
  assert.ok(w && pick, 'a call on it');
  const ways = [w.stay, w.up].filter(Boolean);
  if (pick.home) assert.equal(e.guards(d, q), false, 'only a helper stays home');
  else
    assert.ok(
      ways.some((x) => JSON.stringify(x) === JSON.stringify(pick)),
      'one of his ways',
    );
  const src = engineSrc();
  for (const m of ['risesAt', 'private ratedWays', 'private callOf', 'private ratedContest'])
    assert.ok(!playedForward.test(methodOf(src, m)), `${m}: rated`);
  assert.ok(!/reachOn\(|seesFinish\(|closeoutLate\(/.test(src), 'the old jump reads are gone');
});

test('rated: fouling to catch up is a closed form of the score, the clock and their free throws', () => {
  const e = staged('fix-catch-up', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    team = e.other(h.team);
  s.period = 2;
  s.teamFouls[team] = 10;
  const at = (behind, left, fouling) => e.catchUp(team, behind, left, fouling);
  for (const f of [true, false]) {
    const a = at(3, 30, f),
      b = at(6, 30, f),
      c = at(3, 120, f);
    for (const v of [a, b, c]) assert.ok(v >= 0 && v <= 1, `a chance: ${v}`);
    assert.ok(b <= a, `further behind, less (${f}): ${b} vs ${a}`);
  }
  // thirty down with three minutes left: nothing the fouls bring is a chance
  assert.ok(at(30, 180, true) < 1e-6, 'too far down to matter');
  assert.ok(
    !playedForward.test(methodOf(engineSrc(), 'private catchUp')),
    'nothing played forward',
  );
});

test('rated: a poked ball goes to whoever gets to where it drops first by rated runs; out of bounds off the reach it stays his', () => {
  const e = staged('fix-first-to', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    mates = e.team(h.team).filter((o) => o !== h);
  const was = s.players.map((o) => ({ x: o.x, z: o.z, vx: o.vx, vz: o.vz }));
  try {
    for (const o of s.players) Object.assign(o, { vx: 0, vz: 0, x: o.team === h.team ? -10 : 10 });
    Object.assign(h, { x: -10, z: 0 });
    Object.assign(d, { x: 0, z: 0 });
    // at the man who knocked it, nobody of the other team near: theirs
    assert.equal(e.firstTo(h, h.team, 0.3, 0, d), 0, 'his reach, his ball');
    // a man of his standing on it, theirs far: his
    Object.assign(mates[0], { x: 5, z: 3 });
    assert.equal(e.firstTo(h, h.team, 5, 3, d), 1, 'his man on it');
    // a poke is worth one of the three: kept, lost or an even race
    Object.assign(h, { x: 0.8, z: 0 });
    const v = e.stripValue(d, h, [h.x, 1, h.z]),
      ends = [0, 0.5, 1].map((k) => e.looseValue(h.team, k));
    assert.ok(
      ends.some((x) => Math.abs(v - x) < 1e-9),
      `${v} is one of ${ends}`,
    );
  } finally {
    s.players.forEach((o, i) => Object.assign(o, was[i]));
  }
  const src = engineSrc();
  assert.ok(!playedForward.test(methodOf(src, 'stripValue')), 'no race in the poke');
  assert.ok(/outAt\(x, z\)\s*\?\s*1/.test(methodOf(src, 'stripValue')), 'out off the reach: his');
});

test('rated: a tipped rebound goes where his team has the most room on theirs (rated runs, out of bounds never)', () => {
  const src = engineSrc(),
    tap = methodOf(src, 'private tap');
  assert.ok(/roomTo\(/.test(tap) && /outAt\(x, z\) \? -Infinity/.test(tap), 'the safest spot');
  assert.ok(!playedForward.test(tap), 'nothing raced');
  const e = staged('fix-room-to', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  const mine = e.team(h.team).filter((o) => o !== h)[0],
    theirs = e.team(e.other(h.team));
  const near = e.roomTo(h, h.team, mine.x, mine.z),
    far = e.roomTo(h, h.team, theirs[0].x, theirs[0].z);
  assert.ok(near > far, `on his man more room than on theirs: ${near} vs ${far}`);
});

test('rated: a catch-and-shoot look is his shot at the spot against the rated closeout, nobody pictured', () => {
  const e = staged('fix-catch-shot', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    o = e.team(h.team).find((m) => m !== h);
  const v = e.catchShot(o, 0.5);
  assert.ok(Number.isFinite(v), `${v}`);
  // the same look again: nothing pictured that could move it
  assert.equal(e.catchShot(o, 0.5), v);
  const body = methodOf(engineSrc(), 'catchShot');
  assert.ok(!/asIf|atCatch|pickShot/.test(body), 'no picture at the catch');
  assert.ok(/lookAt\(/.test(body), 'his shot against the rated hands');
});

test('rated: a help man is set for a charge when his rated run beats the driver there by a reaction', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    e = staged('fix-set-when-met', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    [x, z] = [h.x + 2, h.z];
  assert.equal(
    e.setWhenMet(h, d, x, z, 1),
    B.timeTo(d, x, z, false) + B.reactionOf(d) <= B.timeTo(h, x, z, false, 1),
  );
  assert.ok(!playedForward.test(methodOf(engineSrc(), 'setWhenMet')), 'rated');
});

test("rated: staying in front is a matchup rolled on each hard change of the dribbler's way; won, he slides at his speed", () => {
  const e = staged('fix-stay-front', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => e.guards(o, h));
  assert.ok(d, 'a man on him');
  const was = { state: s.ball.state, controller: s.ball.controller, phase: s.phase },
    mb = e.moveBy;
  try {
    s.phase = 'live';
    s.ball.state = 'dribble';
    s.ball.controller = h.slot;
    Object.assign(h, { vx: 5, vz: 0, cutWay: undefined });
    // never beaten: he keeps up at the dribbler's speed
    e.moveBy = () => 0;
    e.stayInFront();
    assert.deepEqual(d.front, { on: h.slot, won: true });
    assert.ok(Math.abs(d.keepUp - 5) < 1e-9, 'slides at his speed');
    // the same way on: no new roll, even with the odds turned
    e.moveBy = () => 1;
    e.stayInFront();
    assert.equal(d.front.won, true, 'kept until the next hard cut');
    // a hard cut (90 degrees): rolled again, beaten this time, a step behind on his own legs
    Object.assign(h, { vx: 0, vz: 5 });
    e.stayInFront();
    assert.equal(d.front.won, false);
    assert.equal(d.keepUp, undefined, 'no help: his own slide');
    // a soft drift (20 degrees) is no cut
    e.moveBy = () => 0;
    Object.assign(h, { vx: 5 * Math.sin(0.35), vz: 5 * Math.cos(0.35) });
    e.stayInFront();
    assert.equal(d.front.won, false, 'no reroll on a drift');
  } finally {
    e.moveBy = mb;
    Object.assign(s.ball, { state: was.state, controller: was.controller });
    s.phase = was.phase;
  }
});

test('rated: a staff calls time to stop an eight-point run and when its five is gassed, keeping two for the end', () => {
  const G = require(path.resolve(dir, 'live/hoops-game.js')),
    make = () =>
      new G.HoopsGame({
        home: S.sampleTeam('Home', 76),
        away: S.sampleTeam('Away', 74),
        seed: 'fix-staff-break',
        people: [],
      }),
    next = { restart: 'inbound-side', ball: 'Home', at: { x: 8, z: 7.62 } },
    off = (g) => {
      // (between media marks: none due)
      g.period = 1;
      g.clock = 14 * 60;
      g.media = [16 * 60];
      g.mediaClock = 15 * 60;
    };
  // an 8-0 run by Away: Home stops it, once
  let g = make();
  off(g);
  g.run = { team: 'Away', points: 8, stopped: false };
  assert.deepEqual(g.staffBreak(next), { team: 'Home', why: 'run' });
  assert.equal(g.staffBreak(next), null, 'once a run');
  // 6-0 is no run to stop
  g = make();
  off(g);
  g.run = { team: 'Away', points: 6, stopped: false };
  assert.equal(g.staffBreak(next), null);
  // its five gassed: one timeout, then none until its legs are back over the line
  g = make();
  off(g);
  for (const id of g.floor.Away) g.energy[id] = 0.5;
  assert.deepEqual(g.staffBreak(next), { team: 'Away', why: 'gassed' });
  assert.equal(g.staffBreak(next), null, 'once until rested');
  for (const id of g.floor.Away) g.energy[id] = 0.9;
  g.staffBreak(next);
  for (const id of g.floor.Away) g.energy[id] = 0.5;
  assert.deepEqual(g.staffBreak(next), { team: 'Away', why: 'gassed' }, 'gassed again');
  // two kept for the end: none spent from there
  g = make();
  off(g);
  g.timeouts.Home = 2;
  g.run = { team: 'Away', points: 12, stopped: false };
  assert.equal(g.staffBreak(next), null, 'the last two kept');
  // a media timeout due: no call of its own
  g = make();
  g.period = 1;
  g.clock = 11 * 60 + 50;
  g.media = [16 * 60];
  g.mediaClock = 15 * 60;
  g.run = { team: 'Away', points: 10, stopped: false };
  assert.equal(g.staffBreak(next), null, 'the media gives the breather');
  // a person's team calls its own
  g = new G.HoopsGame({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    seed: 'fix-staff-break',
    people: ['Home'],
  });
  off(g);
  g.run = { team: 'Away', points: 10, stopped: false };
  assert.equal(g.staffBreak(next), null, 'never for a person');
});

// ---- Given the answer, no averages (Nov 26, the maintainer 2:08 and 2:14 AM) ----

test('no trip pictures or averages: no next-set floor, no played-out trip, no touch history', () => {
  const fs = require('node:fs'),
    read = (f) => fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live', f), 'utf8'),
    src = read('hoops-engine.ts') + read('hoops-ai.ts') + read('hoops.ts') + read('hoops-game.ts');
  for (const gone of [
    'setLook',
    'setFloor',
    'seedTrips',
    'tripPool',
    'poolOf',
    'toShot',
    'touchesHeld',
    'setTouches',
    'TOUCHES_KEPT',
    'touchNow',
    'closeTouch',
    'Touches',
    'asIfAll',
    'nextSag',
    'nextGuard',
  ])
    assert.ok(!new RegExp(`\\b${gone}\\b`).test(src), `${gone} is gone`);
});

test('given the answer: no time for another touch is his quickest pass and the shot off the catch', () => {
  const e = staged('fix-last-answer', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    left = e.clockLeft(),
    // (the least `after` that leaves no touch after the next: the clock less the time it takes)
    edge = () => {
      e.forget();
      let lo = -60,
        hi = left;
      for (let k = 0; k < 50; k++) {
        const m = (lo + hi) / 2;
        if (e.lastTouch(h, m)) hi = m;
        else lo = m;
      }
      return left - hi;
    },
    need = edge(),
    near = mates(e, h).reduce((a, o) =>
      Math.hypot(o.x - h.x, o.z - h.z) < Math.hypot(a.x - h.x, a.z - h.z) ? o : a,
    ),
    quick = Math.min(
      ...mates(e, h).map((o) => e.flyOf('chest-pass', Math.hypot(o.x - h.x, o.z - h.z), o, h)),
    );
  assert.ok(need > quick && need < quick + 1.5, `${need} s past a ${quick} s pass`);
  // (the man nearest him right next to him: a quicker pass, less time needed)
  const closer = asIfAll(e, [[near, h.x + 1.2, h.z, 0, 0]], edge);
  assert.ok(closer < need - 1e-6, `${closer} against ${need}`);
});

test('transition: the point guard brings it up through an open lane with the called pace', () => {
  const offense = liveSrc('hoops-team-offense.ts');
  const bringUp = offense.slice(
    offense.indexOf('function bringUp('),
    offense.indexOf('function startPass('),
  );
  assert.match(bringUp, /for \(const candidate of routes\)/);
  assert.match(
    bringUp,
    /for \(const defender of opponents\) nearest = Math\.min\(nearest, distance\(floor, defender\)\);/,
  );
  assert.match(bringUp, /e\.dribbleTo\(p, final\.x, final\.z, p\.top \* speed\)/);
  assert.doesNotMatch(
    bringUp,
    /clockLeft|tripRead|passPlan/,
    'no whole-floor or shot-clock prediction in the walk-up',
  );
});

test('a swing at a shot: his hand goes to the ball as far as his arm reaches from his shoulder', () => {
  const e = staged('fix-swing-hand', holding);
  assert.ok(e);
  const M = require(path.resolve(dir, 'live/hoops-move.js')),
    Hh = require(path.resolve(dir, 'live/hoops.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    was = { x: d.x, z: d.z, y: d.y, move: d.move, cursor: d.cursor, dir: d.dir, facing: d.facing },
    ball = { x: s.ball.x, y: s.ball.y, z: s.ball.z },
    hb = { holder: s.ball.holder, controller: s.ball.controller, state: s.ball.state };
  try {
    // the shooter up with it, the ball out in front of him; the defender a metre off, up in his
    // block's swing, facing him
    const r = Hh.HOOPS_MOVES.block.reach[0];
    Object.assign(d, {
      x: h.x + 1.07,
      z: h.z,
      y: 0.5,
      move: 'block',
      cursor: (r.from + r.to) / 2,
      facing: Math.PI,
      dir: -1,
    });
    Object.assign(s.ball, { holder: -1, controller: -1, state: 'shot' });
    const [sx, sy, sz] = M.shoulder(d),
      at = (k) => {
        // (the ball on the line from his shoulder to the shooter's release, `k` arms out)
        const tx = h.x + 0.3,
          ty = 2.7,
          tz = h.z,
          l = Math.hypot(tx - sx, ty - sy, tz - sz);
        Object.assign(s.ball, {
          x: sx + ((tx - sx) / l) * d.arm * k,
          y: sy + ((ty - sy) / l) * d.arm * k,
          z: sz + ((tz - sz) / l) * d.arm * k,
        });
      };
    at(0.9);
    assert.ok(Math.abs(e.grip(d) - d.arm * 0.1) < 1e-9, `into it ${e.grip(d)}`);
    assert.ok(e.handOn(d, h, true), 'his hand gets to it');
    at(1.1);
    assert.ok(e.grip(d) < 0 && !e.handOn(d, h, true), 'past his arm: short of it');
    // (his hand, for the swat and the book: toward the ball, an arm out from his shoulder)
    const [hx, hy, hz] = e.handPoint(d);
    assert.ok(Math.abs(Math.hypot(hx - sx, hy - sy, hz - sz) - d.arm) < 1e-9, 'his arm out');
  } finally {
    Object.assign(d, was);
    Object.assign(s.ball, ball, hb);
  }
});

test("a swing at a shot: the read rates the hand the play's way, a block's arm from his shoulder in the air", () => {
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(src, /sh: \[number, number, number\] = \[w\.sx, d\.reach - d\.arm \+ lift, w\.sz\]/);
  assert.match(
    src,
    /\? dist3\(ball\[0\] - sh\[0\], ball\[1\] - sh\[1\], ball\[2\] - sh\[2\]\) - d\.arm/,
  );
  assert.match(src, /if \(swinging\(d\)\) return swingHand\(d, x, y, z\);/);
  assert.match(src, /const SWIPES = \['block', 'block-chase'\];/);
});

test('a contest is a hand straight up; a block runs to where his arm in the air gets into the ball', () => {
  const e = staged('fix-block-spot', holding);
  assert.ok(e);
  const Kr = require(path.resolve(dir, 'live/hoops-run.js')),
    Hh = require(path.resolve(dir, 'live/hoops.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    was = { x: d.x, z: d.z, y: d.y, move: d.move, cursor: d.cursor };
  try {
    const def = Hh.HOOPS_MOVES.block,
      sw = def.reach[0],
      mid = (sw.from + sw.to) / 2,
      hang = Kr.hangOf(d, Hh.GRAVITY),
      lift = Kr.liftAt(def, mid, Hh.GRAVITY, hang * hang),
      r = e.releaseOf(h, 'layup'),
      [x, z] = e.blockSpot(d, h, r);
    // up at his swing's middle there, his arm gets past the ball's middle
    Object.assign(d, { x, z, y: lift, move: 'block', cursor: mid });
    assert.ok(
      e.gripAt(d, r.x, r.y, r.z) > 0 ||
        Math.hypot(x - r.bx, z - r.bz) <= d.radius + h.radius + 0.1 + 1e-6,
      `into it ${e.gripAt(d, r.x, r.y, r.z)}`,
    );
    // a contest's hand stays where the move holds it: no reach for the ball
    Object.assign(d, {
      move: 'contest',
      cursor: (Hh.HOOPS_MOVES.contest.reach[0].from + Hh.HOOPS_MOVES.contest.reach[0].to) / 2,
    });
    const [sx, sy, sz] = require(path.resolve(dir, 'live/hoops-move.js')).shoulder(d),
      side = d.facing + Math.PI / 2,
      bx = sx + Math.cos(side) * d.arm * 0.9,
      bz = sz + Math.sin(side) * d.arm * 0.9;
    assert.ok(
      e.gripAt(d, bx, sy, bz) < 0,
      `held hand, not his arm out: ${e.gripAt(d, bx, sy, bz)}`,
    );
  } finally {
    Object.assign(d, was);
  }
});

test('a defender who cannot be up by the release still rates going up: his hand meets the ball on its way up', () => {
  const e = staged('fix-late-jump', holding);
  assert.ok(e);
  const M = require(path.resolve(dir, 'live/hoops-move.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    was = { x: d.x, z: d.z, vx: d.vx, vz: d.vz },
    r = e.releaseOf(h, 'jumper'),
    [rx, rz] = e.rim(h.team);
  try {
    // set at his contest spot, square to the shooter, the shot going up a tenth of a second from
    // now: nowhere near time to be up at the release
    const [cx, cz] = M.contestSpot(
      d,
      { x: r.bx, z: r.bz, radius: h.radius, height: h.height },
      rx,
      rz,
    );
    Object.assign(d, { x: cx, z: cz, vx: 0, vz: 0 });
    e.forget();
    const w = e.ratedWays(h, d, r, 0.1);
    assert.ok(w && w.up, 'going up is one of his ways');
    assert.ok(w.up.rise && w.up.c >= 0, 'up at it, late');
  } finally {
    Object.assign(d, was);
    e.forget();
  }
});

test("a defender's rated jump at a shot is the play's: his run goes until his jump starts, then his jump carries him on, and his hand reaches from there", () => {
  const e = staged('fix-jump-run', holding);
  assert.ok(e);
  const Kr = require(path.resolve(dir, 'live/hoops-run.js')),
    Hh = require(path.resolve(dir, 'live/hoops.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o)?.slot === h.slot),
    was = { x: d.x, z: d.z, vx: d.vx, vz: d.vz, want: d.want, toward: d.toward };
  assert.ok(d);
  try {
    const [rx, rz] = e.rim(h.team),
      attack = s.attack[h.team];
    // Give him an actual layup at the rim so the defender rates a block.
    Object.assign(h, {
      x: rx - 2 * attack,
      z: rz + 0.28,
      vx: 0,
      vz: 0,
      facing: Kr.heading(attack, 0),
    });
    e.forget();
    const r = e.releaseOf(h, 'layup'),
      def = Hh.HOOPS_MOVES.block,
      sw = def.reach[0],
      hang = Kr.hangOf(d, Hh.GRAVITY),
      rising =
        ((Kr.timeAt(def, sw.from, hang) + Kr.timeAt(def, sw.to, hang)) / 2) * 0.016666666666666666,
      [bx, bz] = e.blockSpot(d, h, r),
      l = Math.hypot(bx - r.bx, bz - r.bz) || 1,
      // Two metres back from his block spot, away from the shooter, standing.
      x0 = bx + ((bx - r.bx) / l) * 2,
      z0 = bz + ((bz - r.bz) / l) * 2;
    Object.assign(d, { x: x0, z: z0, vx: 0, vz: 0, want: [0, 0], toward: null });
    e.forget();
    const wait = e.committed(d) + require(path.resolve(dir, 'live/hoops-body.js')).reactionOf(d),
      t = wait + rising + 0.2,
      w = e.ratedWays(h, d, r, t);
    assert.equal(w?.up?.move, 'block', 'he reads a block from his starting spot');
    const [jx, jz] = w.up.jump;
    // he gets only 0.2 s of running before his jump starts: never to his block spot
    assert.ok(
      Math.hypot(jx - x0, jz - z0) <= d.top * 0.2 + 1e-6,
      `left the floor ${Math.hypot(jx - x0, jz - z0).toFixed(2)} m on`,
    );
    assert.ok(Math.hypot(jx - bx, jz - bz) > 1.5, 'well short of his block spot');
    assert.equal(w.up.block, 0, 'his hand never gets to it from there');
    // set on his block spot with time to spare, his jump gets his hand into it
    Object.assign(d, { x: bx, z: bz });
    e.forget();
    const near = e.ratedWays(h, d, r, wait + rising + 0.3);
    assert.ok(near && near.up && near.up.block > 0, `into it from there: ${near?.up?.block}`);
  } finally {
    Object.assign(d, was);
    e.forget();
  }
  // the read's jump is the play's own timing and the play's carry through it
  const src = liveSrc('hoops-engine.ts');
  assert.match(src, /run = stand \? 0 : Math\.max\(0, tUp - rising\),/);
  assert.match(src, /\[jx, jz\] = moveRun\(/);
  assert.match(
    liveSrc('hoops-ai.ts'),
    /rise = \(K\.timeAt\(MOVES\[mv\], r\.from, hang\) \+ K\.timeAt\(MOVES\[mv\], r\.to, hang\)\) \/ 2,/,
  );
  // nobody's shot is priced on a foul, and no foul chance is kept on a man's hands for it
  assert.doesNotMatch(src, /foul: 1 - fair|fair \*= 1 - h\.foul|foul: r2\(seen\.foul\)/);
});

// ---- The ball on its gravity arc; no picture of another man; every man on his own beat
// (Nov 26, the maintainer 3:26 AM "go"; 3:43 AM: no cap on the men a read weighs) ----

const liveSrc = (f) =>
  require('node:fs').readFileSync(path.resolve(__dirname, '../lib/dynasty/live', f), 'utf8');

test('the ball flies on the gravity arc: every tick of a flight is the formula, nothing tabled', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    { TICK } = require(path.resolve(dir, 'live/core.js')),
    g = H.GRAVITY,
    from = [1, 2.1, -0.5],
    v = [6, 5, -1.5],
    flight = K.simulate(from, v, g, 60);
  for (let i = 0; i <= 60; i++) {
    const t = i * TICK,
      want = [from[0] + v[0] * t, from[1] + v[1] * t - 0.5 * g * t * t, from[2] + v[2] * t];
    for (let k = 0; k < 3; k++)
      assert.ok(Math.abs(flight[i * 3 + k] - want[k]) < 1e-9, `tick ${i}: ${flight[i * 3 + k]}`);
  }
  // aimed at a spot to be there in a time, it is there then
  const to = [7, 3.05, 2],
    n = 54,
    w = K.aim(from, to, n * TICK, g),
    there = K.simulate(from, w, g, n);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(there[n * 3 + k] - to[k]) < 1e-9, 'there on time');
  // no air in it, and no table of flights flown ahead of the game for a pass or a shot's reach
  for (const f of ['hoops-run.ts', 'hoops-ball.ts', 'hoops-engine.ts'])
    assert.ok(
      !/\bAIR\b|STILL_AIR|\bfanOf\b|flownThrows|shotVels|shotReaches|bounceAirs|\bdrag\b/.test(
        liveSrc(f),
      ),
      `${f}: no air, no flown tables`,
    );
});

test("a shot's speed is its arc's formula and its reach is the arc's own derivative", () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    g = H.GRAVITY;
  for (const [d, h, arc] of [
    [1.5, 0.6, 55],
    [4.5, 0.9, 48],
    [6.75, 0.8, 45],
  ]) {
    const [vh, vy] = HB.shotVel(d, h, arc),
      T = HB.arcTime(d, h, arc);
    assert.ok(Math.abs(vh * T - d) < 1e-9, `${d} m: there along the floor`);
    assert.ok(Math.abs(vy * T - 0.5 * g * T * T - h) < 1e-9, `${d} m: at the rim's height`);
    // (where it comes back down through the rim's height thrown k times as hard)
    const x = (k) => (vh * k * (vy * k + Math.sqrt(vy * vy * k * k - 2 * g * h))) / g,
      e = 1e-6,
      num = (x(1 + e) - x(1 - e)) / (2 * e);
    assert.ok(Math.abs(HB.shotReach(d, h, arc) / num - 1) < 1e-5, `${d} m: its reach`);
  }
});

test('no picture of another man: every read sees the men where they are, and reacts a reaction after what they show', () => {
  for (const f of [
    'hoops-engine.ts',
    'hoops-ai.ts',
    'hoops-controls.ts',
    'hoops-body.ts',
    'hoops-move.ts',
  ])
    assert.ok(
      !/seenBy|seeOf|perceive|seenAt|B\.trail|B\.record|B\.fill|s\.trail|this\.sees\(|this\.actual|this\.real\(/.test(
        liveSrc(f),
      ),
      `${f}: no picture`,
    );
  const e = staged('fix-no-picture', holding);
  assert.ok(e);
  const SIG = require(path.resolve(dir, 'live/hoops-move.js')).SIGNAL,
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    quick = { ...d, react: 8 },
    slow = { ...d, react: 16 },
    was = [h.signal, h.shownAt];
  try {
    // a drive started 12 ticks ago: the quick man (8 ticks) has it, the slow one (16) not yet
    [h.signal, h.shownAt] = [SIG.drive, s.tick - 12];
    assert.equal(e.shows(quick, h), SIG.drive, 'seen once his reaction is up');
    assert.equal(e.shows(slow, h), 0, 'not before');
    h.shownAt = s.tick - 20;
    assert.equal(e.shows(slow, h), SIG.drive, 'the slow man a reaction later');
  } finally {
    [h.signal, h.shownAt] = was;
  }
});

test('every man takes the floor in on his own reaction, however many are due on one tick', () => {
  const AIm = require(path.resolve(dir, 'live/hoops-ai.js'));
  const e = staged('fix-own-beat', holding);
  assert.ok(e);
  const s = e.st;
  // everyone due at once: everyone has his beat
  for (const p of s.players) s.beat.last[p.slot] = s.tick - AIm.readEvery(p);
  e.deal();
  assert.ok(
    s.players.every((p) => s.beat.by[p.slot]),
    'all ten on one tick',
  );
  // and next when his own reaction comes round again: nobody's beat waits on another's
  const t0 = s.tick;
  for (const p of s.players) {
    if (p.slot === s.ball.controller) continue;
    const every = AIm.readEvery(p);
    for (const k of [every - 1, every]) {
      for (const o of s.players) s.beat.last[o.slot] = t0;
      s.tick = t0 + k;
      e.deal();
      assert.equal(!!s.beat.by[p.slot], k === every, `${p.slot} at ${k} of ${every}`);
    }
  }
  s.tick = t0;
});

test('flow: the team reserves distinct spaces for players away from the ball', () => {
  const e = staged('fix-flow-spaces', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  const { newOffensePlan, advanceOffense } = require(
    path.resolve(dir, 'live/hoops-team-offense.js'),
  );
  const plan = newOffensePlan(h.team, s.poss.set, s.tick, false, true);
  Object.assign(s.poss, { offense: plan, early: false, flow: true });
  e.clockLeft = () => 20;
  advanceOffense(e, plan);
  const others = mates(e, h);
  const goals = others.map((p) => {
    const r = plan.routes[p.slot];
    assert.equal(r.action.do, 'space');
    return r.points[0];
  });
  const ball = {
    x: require(path.resolve(dir, 'live/hoops.js')).COURT.w / 2 - s.attack[h.team] * h.x,
    z: s.attack[h.team] * h.z,
  };
  for (const [i, goal] of goals.entries()) {
    const reserved = [ball, ...goals.slice(0, i)];
    assert.ok(reserved.every((p) => Math.hypot(p.x - goal.x, p.z - goal.z) >= 2.1 - 1e-9));
  }
});

test('the ball goes where the read led him: he keeps his course through the windup, and it leaves the passer where his plant has him', () => {
  // (a man of his on the move, going somewhere, as the passer sets to throw to him, on an open
  // run: nobody near him for his legs to steer round, which no read of where he goes pictures.
  // Where it is thrown and where it leaves the hand are set at the release, before any hand of
  // theirs can get to it, so a hand on the way to him changes neither)
  // (nobody within 2 m of him or of his way over the next second: the passer ahead of him on
  // it is a body his legs steer round as much as any)
  const offWay = (o, q) => {
      const ex = o.vx,
        ez = o.vz,
        u = Math.max(0, Math.min(1, ((q.x - o.x) * ex + (q.z - o.z) * ez) / (ex * ex + ez * ez)));
      return Math.hypot(q.x - o.x - ex * u, q.z - o.z - ez * u);
    },
    open = (x, o) =>
      Math.hypot(o.vx, o.vz) > 2 &&
      o.toward &&
      !o.controlled &&
      x.st.players.every((q) => q === o || offWay(o, q) > 2),
    moving = (x) => {
      if (!setHolding(x)) return false;
      const h = x.st.players[x.st.ball.holder],
        [rx, rz] = x.rim(h.team);
      // (out on the floor with it, no finish of his own near: the throw is the one he makes)
      return Math.hypot(rx - h.x, rz - h.z) > 6 && mates(x, h).some((o) => open(x, o));
    };
  const e = staged('fix-windup-lead', moving, 3000, 48);
  assert.ok(e, 'a man on the move as the passer holds it');
  const s = e.st,
    h = s.players[s.ball.holder],
    m = mates(e, h).find((o) => open(e, o)),
    move = 'chest-pass';
  // (the read made in his own decision on the next tick, where the play has a passer make it:
  // on the floor as the tick finds it, with his own men's choices of that tick in it, as they
  // decide before him, engine think; and the throw started from it, every man's legs going on
  // from there that tick; then the two of them as it leaves his hands)
  let windup = 0,
    read = null,
    from = null,
    at0 = null,
    rel = null;
  const readNow = () => {
    windup = e.windupOf(h, m, move);
    read = e.meetOf(h.x, h.z, m, move, h, windup);
    from = e.throwFrom(h, windup);
    rel = (({ x, z, vx, vz }) => [x, z, vx, vz])(e.atRelease(m, windup));
    at0 = JSON.stringify({
      x: m.x,
      z: m.z,
      vx: m.vx,
      vz: m.vz,
      toward: m.toward,
      want: m.want,
      e: m.energy,
      windup,
      lead: read.lead,
      gone: [...B.goneTo(m, windup + read.lead)],
      lead2: e.passLead(m, windup + read.lead),
      // (where the read has him as it leaves the hand, `atRelease`)
      rel,
      tick: s.tick,
    });
  };
  const AIm = require(path.resolve(dir, 'live/hoops-ai.js')),
    player = AIm.player;
  let started = false,
    went = false,
    atThrow = null;
  e.throwPass = function (p, to) {
    atThrow = { px: p.x, pz: p.z, x: to.x, z: to.z, vx: to.vx, vz: to.vz, tick: s.tick };
    return Object.getPrototypeOf(this).throwPass.call(this, p, to);
  };
  AIm.player = (g, p, busy) => {
    if (g !== e || p !== h || started) return player(g, p, busy);
    started = true;
    e.forget();
    readNow();
    went = e.pass(h, m, move);
  };
  try {
    for (let n = 0; n < 60 && s.ball.state !== 'pass' && !e.result; n++) e.step([]);
  } finally {
    AIm.player = player;
    delete e.throwPass;
  }
  assert.ok(went, 'the throw starts');
  assert.equal(s.ball.state, 'pass', 'out of his hands');
  assert.ok(atThrow, 'thrown');
  const t = e.passTrack;
  // (him where the read had him as it leaves the hand)
  assert.ok(
    Math.hypot(atThrow.x - rel[0], atThrow.z - rel[1]) < 0.01,
    `at the throw ${JSON.stringify(atThrow)}, read at ${rel}`,
  );
  // thrown to where the read had it going, from where it had him
  assert.ok(
    Math.hypot(t.lead[0] - read.at[0], t.lead[1] - read.at[1]) < 0.05,
    `thrown to ${t.lead} in ${t.air} (led ${t.led}), read at ${read.at} in ${read.air} (led ${read.lead}); passer let go at ${atThrow.px},${atThrow.pz}, read at ${from}; at the read ${at0}; at the release ${JSON.stringify({ x: m.x, z: m.z, vx: m.vx, vz: m.vz, toward: m.toward, want: m.want, e: m.energy, move: m.move, tick: s.tick, recv: s.receiver === m.slot })}; as thrown ${JSON.stringify(t.body)} on ${t.tick}, released ${s.passTick}`,
  );
  assert.ok(
    Math.hypot(atThrow.px - from[0], atThrow.pz - from[1]) < 0.05,
    `let go at ${atThrow.px},${atThrow.pz}, read at ${from}`,
  );
  // (the read flies the throw it makes, from where it leaves his hands)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(
    src,
    /if \(windup > 0\) \{\s*\[fx, fz\] = this\.throwFrom\(by, windup\);\s*to = this\.atRelease\(to, windup\);/,
  );
  assert.match(src, /air = meet\.air,/);
  // (thrown to, he goes on to the spot he was going to as his steering takes him there, as the
  // read has him, body.ts onCourse; with none on his last run: hoops-ai.ts holdCourse)
  assert.match(
    liveSrc('hoops-ai.ts'),
    /function holdCourse[^{]*\{\s*if \(holdRun\(e\.floor, p\)\) return;/,
  );
  assert.match(
    liveSrc('hoops-ai.ts'),
    /if \(t\) return void steer\(e\.floor, p, t\[0\], t\[1\], t\[2\]\);\s*if \(w\) push\(e\.floor, p, w\[0\], w\[1\]\);/,
  );
});

test('a man turning his hips is read going at what they allow him now until they are round, then at full stride, as stride plays him; a throw reads its way to him from where he is at its release', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    floor = { unit: 1, footing: 1 },
    body = {
      ...B.physique(
        {
          height: 78,
          wingspan: 82,
          weight: 210,
          speed: 70,
          firstStep: 70,
          agility: 70,
          strength: 60,
          lateral: 60,
          vertical: 60,
          awareness: 60,
          stamina: 70,
        },
        floor,
      ),
      ...B.freshState(),
      x: 0,
      z: 0,
      y: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      // (facing away from where he is asked to go: his hips have half a turn to make)
      facing: Math.PI,
      toward: null,
    };
  B.stride(body, 9, 0, null, floor);
  assert.ok(body.turnIn > 0.05, `his hips still turning: ${body.turnIn}`);
  assert.ok(body.ask[0] > body.want[0] + 1, `asked ${body.ask} against now ${body.want}`);
  // the play, a tick at a time, against the read of where he is after it
  const read = { ...body, want: [...body.want], ask: [...body.ask] },
    // (long enough for him to get past what his half-turned hips allow)
    t = 1.2;
  for (let i = 0; i < Math.round(t * 60) - 1; i++) B.stride(body, 9, 0, null, floor);
  const [rx] = B.goneTo(read, t - 1 / 60),
    held = { ...read, ask: undefined, turnIn: 0 },
    [hx] = B.goneTo(held, t - 1 / 60);
  assert.ok(
    Math.abs(rx - body.x) < Math.abs(hx - body.x),
    `read ${rx.toFixed(4)} against played ${body.x.toFixed(4)} (held at his half-turned stride ${hx.toFixed(4)}); turn ${read.turnIn} ask ${read.ask} want ${read.want}`,
  );
  assert.ok(Math.abs(rx - body.x) < 0.35, `read ${rx.toFixed(2)} played ${body.x.toFixed(2)}`);
  // (the throw's way to him read from where his legs have him as it leaves the hands)
  assert.match(
    liveSrc('hoops-engine.ts'),
    /to = this\.atRelease\(to, windup\);[\s\S]*?d0 = K\.len\(fx - to\.x, fz - to\.z\) \|\| 1,/,
  );
});

test('the read of where his legs have him is the run they play a tick at a time: braking, speeding up and turning across, never a smooth curve ahead of or behind them', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    floor = { unit: 1, footing: 1 },
    man = (vx, vz) => ({
      ...B.physique(
        {
          height: 77,
          wingspan: 80,
          weight: 200,
          speed: 75,
          firstStep: 70,
          agility: 70,
          strength: 60,
          lateral: 60,
          vertical: 60,
          awareness: 60,
          stamina: 70,
        },
        floor,
      ),
      ...B.freshState(),
      x: 0,
      z: 0,
      y: 0,
      vx,
      vz,
      vy: 0,
      facing: Math.atan2(vz, vx),
      toward: null,
    });
  // (each: how he is going, and the run his legs are asked for, held the whole way)
  for (const [vx, vz, wx, wz, why] of [
    [0, 3.5, 0, 1.75, 'braking along his run'],
    [0, 0.5, 0, 6, 'speeding up from a walk'],
    [3, 0, 0, 3, 'cutting square off his run'],
    [6, 0, 0, 6, 'cutting square off a sprint'],
    [6, 0, -4.24, 4.24, 'cutting back across a sprint'],
    [3, 0, -3, 0, 'turning right round'],
  ]) {
    // (his hips square to the way he is asked: no turn to make, `stride`)
    const b = { ...man(vx, vz), facing: Math.atan2(wz, wx) };
    b.want = [wx, wz];
    b.ask = [wx, wz];
    b.turnIn = 0;
    const read = { ...b, want: [...b.want], ask: [...b.ask] };
    for (let n = 1; n <= 60; n++) {
      B.stride(b, wx, wz, Math.atan2(wz, wx), floor);
      const [gx, gz] = B.goneTo(read, n / 60);
      assert.ok(
        Math.hypot(gx - b.x, gz - b.z) < 0.005,
        `${why}, ${n} ticks on: read ${gx.toFixed(3)},${gz.toFixed(3)} against played ${b.x.toFixed(3)},${b.z.toFixed(3)}`,
      );
    }
  }
  // (a tick of the legs: a smooth run's speed change ahead of it; along the way he asks and
  // across it, as the read's carry has it)
  const body = liveSrc('hoops-body.ts');
  assert.match(body, /return smoothFar\(r, v0, t\) \+ STEP \* \(runSpeed\(r, v0, t\) - v0\);/);
  assert.match(
    body,
    /across = -vx \* uz \+ vz \* ux,[\s\S]*?dc = clamp\(-across, -stop \* TICK, stop \* TICK\);/,
  );
});

test("the passer's read has the man on him where the play has him: on his guarding spot as it leaves the hand, then off the passer toward the throw as play plays him with nobody holding it", () => {
  const e = staged('fix-lane', (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1);
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o)?.slot === h.slot);
  assert.ok(d, 'a man on the passer');
  assert.ok(AI.guardsBall(e, d, h), 'playing the ball from his guarding spot, as the play has him');
  const [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    mate = mates(e, h)[0];
  const put = (o, x, z, vx = 0, vz = 0) =>
    Object.assign(o, { x, z, vx, vz, want: [vx, vz], toward: null, move: 'idle', cursor: 0 });
  for (const o of s.players) put(o, -rx * 0.9, (o.slot - 5) * 1.5);
  // the passer standing at the top, his mate out on the wing
  put(h, rx - sx * 9, rz);
  put(mate, rx - sx * 6.5, rz + 5);
  Object.assign(h, { since: s.tick, facing: Math.atan2(mate.z - h.z, mate.x - h.x) });
  s.ball.state = 'held';
  d.lag = null;
  e.forget();
  // his man on his spot, standing
  const g = AI.ballGuardSpot(e, d, h);
  put(d, g.x, g.z);
  d.facing = Math.atan2(h.z - d.z, h.x - d.x);
  e.forget();
  e.laneOf(h, mate, 'chest-pass');
  const seen = e.laneSeen.at(-1).men.find((r) => r[0] === d.slot);
  assert.ok(
    seen && seen.length === 20,
    'read, with where his play has him at the release and the catch',
  );
  const [, , , , , , , , , , , , , relX, relZ, endX, endZ] = seen;
  // as it leaves the hand: on his spot off the passer where he lets it go from
  assert.ok(
    Math.hypot(relX - g.x, relZ - g.z) < 0.3,
    `at the release ${relX},${relZ} vs ${g.x},${g.z}`,
  );
  // as it gets there: on his way to the spot off the passer the play has him at once it is in
  // the air (off his man toward the rim and the ball, `flightPlan`, `flightSpot`)
  const plan = AI.flightPlan(e, d),
    [fx, fz] = AI.flightSpot(e, d, plan, h.x, h.z, mate.x, mate.z);
  assert.ok(Math.hypot(fx - g.x, fz - g.z) > 0.3, 'a spot of his own off the ball');
  assert.ok(
    Math.hypot(endX - fx, endZ - fz) < Math.hypot(relX - fx, relZ - fz) - 0.1,
    `moving to it: ${endX},${endZ} from ${relX},${relZ} to ${fx},${fz}`,
  );
  // the play: with nobody holding the ball he plays that same spot
  const src = (f) =>
    require('node:fs').readFileSync(path.resolve(__dirname, '../lib/dynasty/live/' + f), 'utf8');
  assert.match(src('hoops-team-defense.ts'), /const aim = AI\.ballGuardSpot\(/);
  assert.match(
    src('hoops-team-defense.ts'),
    /AI\.flightSpot\(e, d, flight, x, z, ball\.x, ball\.z\)/,
  );
  assert.match(src('hoops-ai.ts'), /if \(spots\.length < 2 \|\| !h \|\| h\.team !== m\.team/);
  assert.match(
    src('hoops-engine.ts'),
    /const \[qx, qz\] = ballAt\(t, k\);\s*return AI\.flightSpot\(this, d, plan, mx, mz, qx, qz\);/,
  );
});

test("the passer's read holds the man on him on the spot a move he bought has him on until his reaction is up, then off the passer where he lets it go", () => {
  const e = staged('fix-lane-lag', (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1);
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o)?.slot === h.slot);
  assert.ok(d && AI.guardsBall(e, d, h));
  const [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    mate = mates(e, h)[0];
  const put = (o, x, z) =>
    Object.assign(o, { x, z, vx: 0, vz: 0, want: [0, 0], toward: null, move: 'idle', cursor: 0 });
  for (const o of s.players) put(o, -rx * 0.9, (o.slot - 5) * 1.5);
  put(h, rx - sx * 9, rz);
  put(mate, rx - sx * 6.5, rz + 5);
  Object.assign(h, { since: s.tick, facing: Math.atan2(mate.z - h.z, mate.x - h.x) });
  s.ball.state = 'held';
  // he bought a move 1.5 m to the passer's side, held there for long after the throw goes
  const lagAt = { x: h.x, z: h.z - 1.5 };
  d.lag = { until: s.tick + 600, x: lagAt.x, z: lagAt.z, vx: 0, vz: 0 };
  e.forget();
  const held = AI.ballGuardSpot(e, d, h);
  put(d, held.x, held.z);
  e.forget();
  e.laneOf(h, mate, 'chest-pass');
  const a = e.laneSeen.at(-1).men.find((r) => r[0] === d.slot);
  assert.ok(
    Math.hypot(a[13] - held.x, a[14] - held.z) < 0.3,
    'on the held spot as it leaves the hand',
  );
  // his reaction up before the throw goes: on to his spot off the passer by the release
  d.lag = { until: s.tick + 1, x: lagAt.x, z: lagAt.z, vx: 0, vz: 0 };
  e.forget();
  e.laneOf(h, mate, 'chest-pass');
  const b = e.laneSeen.at(-1).men.find((r) => r[0] === d.slot),
    off = AI.ballGuardSpot(e, d, h, undefined, undefined, h, s.tick + 600);
  // (the windup is short: he gets only a start on it, but it is toward his spot off the passer)
  assert.ok(
    (b[13] - a[13]) * (off.x - a[13]) + (b[14] - a[14]) * (off.z - a[14]) > 0 &&
      Math.hypot(b[13] - a[13], b[14] - a[14]) > 0.01,
    `going from the held spot to his spot off the passer: ${b[13]},${b[14]} against ${a[13]},${a[14]} to ${off.x},${off.z}`,
  );
  d.lag = null;
});

test("the passer's read runs the man on the catch's close-out from when he reads the throw, and the play keeps it once the ball is in the air", () => {
  const e = staged(
    'fix-lane-close',
    (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1,
  );
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    mate = mates(e, h)[0],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o)?.slot === mate.slot);
  assert.ok(d, 'a man on the catch');
  const [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx);
  const put = (o, x, z) =>
    Object.assign(o, { x, z, vx: 0, vz: 0, want: [0, 0], toward: null, move: 'idle', cursor: 0 });
  for (const o of s.players) put(o, -rx * 0.9, (o.slot - 5) * 1.5);
  put(h, rx - sx * 9, rz);
  put(mate, rx - sx * 6.5, rz + 6);
  // his man sagged well off him toward the rim
  put(d, rx - sx * 3.5, rz + 3);
  Object.assign(h, { since: s.tick, facing: Math.atan2(mate.z - h.z, mate.x - h.x) });
  s.ball.state = 'held';
  e.forget();
  e.laneOf(h, mate, 'chest-pass');
  const r = e.laneSeen.at(-1).men.find((q) => q[0] === d.slot),
    lane = e.laneSeen.at(-1),
    [cx, cz] = AI.closeSpot(e, d, mate, lane.end[0], lane.end[1]);
  assert.ok(
    Math.hypot(r[15] - cx, r[16] - cz) < Math.hypot(d.x - cx, d.z - cz) - 0.5,
    `closing out on the catch as it gets there: ${r[15]},${r[16]} toward ${cx},${cz}`,
  );
  // the play: a man who read the throw coming in the windup still has it once it is in the air,
  // before he would see it go (`sawThrow`): no moment off his close-out as it leaves the hand
  const was = { state: s.ball.state, passShown: s.passShown, passTick: s.passTick };
  try {
    s.passShown = s.tick;
    s.passTick = s.tick + 60;
    assert.equal(e.seesPass(d), false, 'not yet seen in the air');
    assert.equal(e.sawThrow(d), true, 'read from the windup');
    s.passShown = -1;
    assert.equal(e.sawThrow(d), false, 'a throw that never showed is read only in the air');
  } finally {
    Object.assign(s, was);
  }
  assert.match(
    liveSrc('hoops-ai.ts'),
    /if \(s\.ball\.state === 'pass'\) return e\.seesPass\(p\) \|\| e\.sawThrow\(p\);/,
  );
  assert.match(
    liveSrc('hoops-team-defense.ts'),
    /AI\.closeSpot\(e, d, mark, closeAt\[0\], closeAt\[1\],/,
  );
});

test('a line pass gets to the man when its lead has him there: thrown to be in the air that long, the read flying the same throw', () => {
  const e = staged('fix-lead-time', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    o = mates(e, h)[0],
    d = Math.hypot(o.x - h.x, o.z - h.z),
    ux = (h.x - o.x) / d,
    uz = (h.z - o.z) / d;
  // running at the passer, a long way off: the lead spot is nearer the passer than he is
  Object.assign(o, {
    vx: ux * 5,
    vz: uz * 5,
    want: [ux * 5, uz * 5],
    toward: null,
    facing: Math.atan2(uz, ux),
    move: 'run',
  });
  e.forget();
  const met = e.meetOf(h.x, h.z, o, 'chest-pass', h),
    l = Math.hypot(met.at[0] - h.x, met.at[1] - h.z),
    fastest = e.airOf('chest-pass', l, o, h);
  // in the air as long as the lead has him running to it, longer than his hardest throw takes
  assert.ok(met.air > fastest + 1e-6, `${met.air} against his hardest ${fastest}`);
  assert.ok(Math.abs(met.air - met.lead) < 1e-9, `${met.air} against the lead's ${met.lead}`);
  // standing for it, he comes up the ball's own line: as hard as the arm throws it
  Object.assign(o, { vx: 0, vz: 0, want: [0, 0], move: 'idle' });
  e.forget();
  const still = e.meetOf(h.x, h.z, o, 'chest-pass', h),
    ls = Math.hypot(still.at[0] - h.x, still.at[1] - h.z);
  assert.ok(
    Math.abs(still.air - e.airOf('chest-pass', ls, o, h)) < 1e-9,
    `${still.air} to a man standing, against the arm's hardest`,
  );
  // and the read flies that throw (`meetAir`, the one time for the throw and the read)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(src, /air = meet\.air,/);
  assert.match(src, /hold = standing \? 0 : lead,/);
  // a defender's hand reaches from his shoulder at full stretch, in the read as in play
  assert.match(src, /const hand = ready \? arm - dist3\(gap, by - shoulderY, 0\) : -Infinity,/);
});

test('a lead pass is solved where its flight time is his time to get there, and a bounce pass is his hardest throw solved for, no throws tried', () => {
  const eng = src('hoops-engine.ts');
  // the lead: from the ball's time to him as he stands now, solved on the secant to a quarter
  // tick (the time it flies to where that has him), no list of throws tried
  assert.match(eng, /let lead = this\.airOf\(move, d0, to, by\),\s*at = meet\(lead\),/);
  assert.match(
    eng,
    /for \(let i = 0; i < MEET_SOLVE && Math\.abs\(lead - air\) > MEET_TOL; i\+\+\)/,
  );
  assert.doesNotMatch(eng, /MEET_STEPS|BOUNCE_STEPS|planBounce|PLANS_KEPT/);
  // the bounce: as hard as his arm throws (or the quickest at all inside it), up into his hands
  // on its way up; the highest lower height on its way up when his hands are out of reach
  for (const speed of [7, 9, 11, 13])
    for (const l of [2, 4, 6, 8, 10])
      for (const y1 of [0.7, 1, 1.2]) {
        const c = HE.bounceChoice(speed, l, 1.2, y1);
        if (!c) continue;
        const { plan } = c,
          v = Math.hypot(plan.vh, plan.vy0);
        assert.equal(plan.late, false, `${speed} ${l} ${y1}: caught on its way up`);
        assert.ok(v <= speed + 1e-9, `${speed} ${l} ${y1}: inside his arm (${v})`);
        assert.ok(
          Math.abs(v - speed) < 1e-6 || Math.abs(plan.t1 - 0.06) < 1e-12,
          `${speed} ${l} ${y1}: his hardest (${v}) or the quickest at all (${plan.t1})`,
        );
        assert.ok(plan.d1 < l && plan.vy0 <= 0, 'down at the floor short of him');
        if (c.up < y1) assert.equal(HE.bounceChoice(speed, l, 1.2, y1).up, c.up);
      }
});

test('the made-shot table is unpacked as the code loads, never on the first shot a man weighs', () => {
  const ball = src('hoops-ball.ts');
  // (one table, read straight off a constant the module builds as it loads: nothing built lazily
  // the first time a look reads it, which made the game's first look its slowest tick)
  assert.match(ball, /^const WINDOW_TABLE = decode\(S\.WINDOWS\);$/m);
  assert.doesNotMatch(ball, /tables \?\?=|function table\(\)/);
});

test('the first stretch on a device plays a throwaway copy before its first tick, so no read runs first on a tick', () => {
  const eng = src('hoops-engine.ts');
  assert.match(eng, /if \(!warmed\) \{\s*warmed = true;\s*warmUp\(setup\);/);
  assert.match(
    eng,
    /const w = new HoopsLive\(\);\s*w\.start\(structuredClone\(setup\)\);\s*for \(let i = 0; i < WARM_TICKS && !w\.result; i\+\+\) tickOf\.call\(w, \[\]\);/,
  );
  // the throwaway copy leaves the real stretch as it was given
  const setup = S.sampleStretch('fix-warm', {
      restart: 'inbound-side',
      at: { x: 8, z: 7.62 },
      calls,
    }),
    before = JSON.stringify(setup),
    e = new HE.HoopsLive();
  e.start(setup);
  assert.equal(JSON.stringify(setup), before);
});

test('the play-by-play gives each shot its spot and takeoff, each pass its worth at the choice and the throw, and each rebounder his body', () => {
  const evs = [];
  for (let i = 0; i < 16; i++) {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch('fix-book' + i, { restart: 'inbound-side', at: { x: 8, z: 7.62 }, calls }),
    );
    // (each line tagged with its stretch: ticks count from each stretch's start)
    for (let n = 0; n < 3000 && !e.result; n++) {
      e.step([]);
      for (const x of e.events) evs.push({ ...x, stretch: i });
    }
    const has = (t) => evs.some((x) => x.t === t);
    if (
      has('takeoff') &&
      has('rebound') &&
      evs.some((x) => x.t === 'pass' && x.v !== undefined) &&
      evs.some((x) => x.t === 'pass' && x.why?.path === 'look')
    )
      break;
  }
  const shots = evs.filter((x) => x.t === 'shot'),
    offs = evs.filter((x) => x.t === 'takeoff');
  assert.ok(shots.length && offs.length, 'shots went up');
  for (const x of shots) {
    assert.equal(typeof x.move, 'string');
    for (const k of ['at', 'relAt']) assert.equal(x[k].length, 2, k);
    for (const k of ['line', 'relLine']) assert.equal(typeof x[k], 'number', k);
    // (the read's points agree with the side of the line its takeoff is on)
    assert.equal(x.points === 3, x.relLine > 0, 'points as its takeoff has them');
  }
  for (const o of offs) {
    assert.ok(
      shots.some((x) => x.stretch === o.stretch && x.by === o.by && x.tick <= o.tick),
      'after his shot',
    );
    assert.equal(o.points === 3, o.line > 0, 'counts from where his feet left');
    // (what goes in counts what the takeoff says)
    const made = evs.find(
      (x) => x.t === 'make' && x.stretch === o.stretch && x.by === o.by && x.tick >= o.tick,
    );
    const next = evs.find((x) => x.t === 'takeoff' && x.stretch === o.stretch && x.tick > o.tick);
    if (made && (!next || made.tick < next.tick)) assert.equal(made.points, o.points);
  }
  const read = evs.filter((x) => x.t === 'pass' && x.risk !== undefined);
  assert.ok(read.length, 'passes thrown on a read');
  for (const x of read)
    for (const k of ['v', 'stolen', 'windup']) assert.equal(typeof x[k], 'number', `pass ${k}`);
  assert.ok(
    evs.some(
      (x) =>
        x.t === 'pass' &&
        [
          'entry',
          'set-pass',
          'transition',
          'cutter',
          'kickout',
          'swing',
          'escape',
          'bailout',
        ].includes(x.why?.path) &&
        Number.isFinite(x.why.give),
    ),
    'a live pass has its purpose and the value read at the choice',
  );
  const boards = evs.filter((x) => x.t === 'rebound');
  assert.ok(boards.length, 'a rebound');
  for (const x of boards) {
    assert.equal(x.at.length, 2);
    assert.equal(x.vel.length, 2);
    assert.equal(typeof x.line, 'number');
    assert.equal(typeof x.y, 'number');
  }
  for (const x of evs.filter((x) => x.t === 'landed')) {
    assert.equal(typeof x.line, 'number');
    assert.equal(typeof x.after, 'number');
  }
});

// (Nov 26, the maintainer 1:16 PM: every read made fresh, nothing kept from an old read)
test('every read and choice is made afresh on the beat: no turns, no held option against the next, no read kept past its tick', () => {
  const fs = require('node:fs'),
    engine = fs.readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    ),
    ai = fs.readFileSync(path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'), 'utf8');
  for (const gone of [
    'passTurn',
    'passesRead',
    'eyesOnBest',
    'readNow(',
    'catchLook',
    'keptCatch',
    'sharedRead',
    'SHARED_EVERY',
    'lookRead',
    'commitReads',
    'readTripOf',
    'weighsNow',
    'heldOrNext',
    'function weighs(',
    'this.s.reads',
    'st.reads',
  ])
    assert.ok(!engine.includes(gone) && !ai.includes(gone), `${gone} is gone`);
  // (a choice comes on his beat, every one of them on the same beat)
  assert.match(ai, /function due\(e: HoopsLive, p: Player\) \{\s*return e\.holdsBeat\(p\);\s*\}/);
  const e = staged('fix-fresh-reads', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder];
  for (const k of ['own', 'catch', 'scan', 'asks', 'served', 'covering'])
    assert.ok(!(k in h), `nothing of a read kept on a man (${k})`);
});

// (Nov 26, the maintainer 1:44 PM: passes nobody touches, "let's make sure that we're passing the ball to
// where he's projected to be ... and if the projection is different from where he's actually
// going")
test("the play-by-play gives each pass where it was led and thrown, and the catcher's run to it", () => {
  const evs = [];
  for (let i = 0; i < 12; i++) {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch('fix-pass-track' + i, { restart: 'inbound-side', at: { x: 8, z: 7.62 } }),
    );
    for (let n = 0; n < 3000 && !e.result; n++) {
      e.step([]);
      evs.push(...e.events);
    }
    if (evs.some((x) => x.t === 'caught' && x.track?.length)) break;
  }
  const thrown = evs.filter((x) => x.t === 'pass' && x.move !== 'hand-off');
  assert.ok(thrown.length, 'passes thrown');
  for (const x of thrown) {
    for (const k of ['lead', 'aim', 'land']) assert.equal(x[k].length, 2, `pass ${k}`);
    assert.equal(typeof x.spread, 'number');
    assert.equal(x.body.at.length, 2);
    assert.equal(typeof x.body.move, 'string');
    assert.equal(typeof x.flies, 'number');
    // (where it left his hands, the time it was thrown for and the time it was led for)
    assert.equal(x.released.length, 2);
    for (const k of ['air', 'led']) assert.equal(typeof x[k], 'number', `pass ${k}`);
  }
  // the passer's read of the throw he made: its way and each man of theirs as he chose it
  const read = thrown.filter((x) => x.risk !== undefined);
  assert.ok(read.length, 'passes thrown on a read');
  for (const x of read) assert.equal(x.theirs.length, 5);
  assert.ok(read.some((x) => x.line?.length === 4 && x.reads?.every((r) => r.length === 20)));
  const caught = evs.filter((x) => x.t === 'caught');
  assert.ok(caught.length, 'a pass caught');
  const run = caught.find((x) => x.track?.length);
  assert.ok(run, 'his run through its flight');
  for (const r of run.track) {
    assert.equal(r.length, 8);
    assert.equal(r[6].length, 2, 'the spot he goes to for it');
  }
  assert.ok(
    run.track.some((r) => r[5] === 'go' || r[5] === 'busy'),
    'what his play had him do',
  );
  for (const x of caught) assert.equal(typeof x.offLead, 'number');
});

test("pass: his normal pass is the one his hands are in, off the bounce on the dribble to a man he faces, a chest pass holding it or to a man he turns to; every read of a throw a tick's one read", () => {
  const e = staged(
    'fix-normal-pass',
    (x) =>
      x.st.phase === 'live' &&
      x.st.ball.state === 'dribble' &&
      x.st.ball.controller >= 0 &&
      x.inFront(x.st.possession, x.st.players[x.st.ball.controller].x),
  );
  assert.ok(e, 'a man dribbling in the front court');
  const s = e.st,
    h = s.players[s.ball.controller],
    a = s.attack[h.team],
    mate = mates(e, h)[0];
  // everyone else well away, the mate open in front of him
  for (const o of s.players) if (o !== h && o !== mate) putDown(e, o, -a * 10, (o.slot - 5) * 1.4);
  putDown(e, mate, h.x + a * 5, h.z);
  mate.facing = Math.atan2(h.z - mate.z, h.x - mate.x);
  h.facing = Math.atan2(mate.z - h.z, mate.x - h.x);
  e.forget();
  const first = () => e.passWays(h, mate)[0]?.move;
  assert.equal(first(), 'dribble-pass', 'on the dribble, facing him: off the bounce');
  // the catcher's own look reads that same throw: one read of it on the tick
  assert.equal(e.passWays(h, mate), e.passWays(h, mate), 'the same read');
  assert.equal(e.passPlan(h, mate).move, 'dribble-pass', 'the passer chooses it');
  // a man he has to turn to: the chest pass, gathered
  h.facing = Math.atan2(-(mate.z - h.z), -(mate.x - h.x));
  e.forget();
  assert.equal(first(), 'chest-pass', 'turned away from him: gathered into a chest pass');
  // holding it: the chest pass
  h.facing = Math.atan2(mate.z - h.z, mate.x - h.x);
  s.ball.state = 'held';
  e.forget();
  assert.equal(first(), 'chest-pass', 'holding it: a chest pass');
});

test('staff: its rotation first, a man a stint past his share for a man of the bench owed a stint more; stamina and ratings only inside it', () => {
  const G = require(path.resolve(dir, 'live/hoops-game.js')),
    home = S.sampleTeam('Home', 76),
    away = S.sampleTeam('Away', 74),
    plan = (t) =>
      Object.fromEntries(
        t.roster.map((r) => [r.player.id, t.starters.includes(r.player.id) ? 32 : 8]),
      );
  home.minutes = plan(home);
  away.minutes = plan(away);
  const g = new G.HoopsGame({ home, away, seed: 'fix-rotation', people: [] }),
    starters = [...home.starters],
    bench = home.roster.map((r) => r.player.id).filter((id) => !starters.includes(id)),
    at = (mins, played) => {
      for (const r of [...home.roster, ...away.roster]) g.played[r.player.id] = 0;
      for (const [id, m] of Object.entries(played)) g.played[id] = m * 60;
      // (the other team's five the whole way, for the game's minutes)
      for (const id of away.starters) g.played[id] = mins * 60;
    };
  g.floor.Home = [...starters];
  g.swaps = {};
  // six minutes in, his five the whole way: owed 32/40 of it, a minute and more behind the bench
  // only, under a stint: nobody comes out
  at(6, Object.fromEntries(starters.map((id) => [id, 6])));
  assert.deepEqual(g.staffSubs('Home'), [], 'inside a stint: the five plays on');
  // twelve minutes in: each starter 2.4 minutes past his share, each man of the bench 2.4 short,
  // a stint (4) apart: the bench comes in
  at(12, Object.fromEntries(starters.map((id) => [id, 12])));
  const subs = g.staffSubs('Home');
  assert.equal(subs.length, 5, 'the rotation goes to the bench');
  assert.ok(
    subs.every((x) => x.why === 'rotation' && starters.includes(x.out) && bench.includes(x.in)),
  );
  // a swap the staff reads as better (a fresh starter back in) is never made for a man the
  // rotation owes his minutes while the starter is still past his share
  const [s1] = starters,
    [b1] = bench;
  g.floor.Home = [b1, ...starters.slice(1)];
  at(12, { [s1]: 10, [b1]: 2, ...Object.fromEntries(starters.slice(1).map((id) => [id, 12])) });
  g.swaps = { Home: [{ out: b1, in: s1, gain: 0.05, settled: false, why: 'better' }] };
  assert.ok(
    !g.staffSubs('Home').some((x) => x.in === s1),
    'the starter waits out his share on the bench',
  );
  // back to his share: the better swap is the staff's to make
  at(16, {
    [s1]: 10,
    [b1]: 6,
    ...Object.fromEntries(starters.slice(1).map((id) => [id, 12.8])),
    ...Object.fromEntries(bench.slice(1).map((id) => [id, 3.2])),
  });
  assert.ok(
    g.staffSubs('Home').some((x) => x.out === b1 && x.in === s1),
    'his share owed again: he goes back in',
  );
});

// ---- Physics, the shot read, the pass reads and the late heaves (run 92) ----

/** A man's body on his ratings, on the floor at the origin, going (vx, vz). */
function bodyOf(vx, vz) {
  const B = require(path.resolve(dir, 'live/hoops-body.js'));
  return {
    ...B.physique(
      {
        height: 78,
        wingspan: 82,
        weight: 210,
        speed: 72,
        firstStep: 70,
        agility: 70,
        strength: 60,
        lateral: 60,
        vertical: 60,
        awareness: 60,
        stamina: 70,
      },
      { unit: 1, footing: 1 },
    ),
    ...B.freshState(),
    x: 0,
    z: 0,
    y: 0,
    vx,
    vz,
    vy: 0,
    facing: Math.atan2(vz, vx),
    toward: null,
  };
}

test('a bounce pass too long to come up to his hands on its way up comes down into them or rolls in, never slammed into the floor harder than his arm', () => {
  const speed = 12;
  let longer = 0;
  for (let l = 3; l <= 16; l += 0.5) {
    if (HE.bounceChoice(speed, l, 1.3, 1.1)) continue;
    const top = HE.bounceTop(speed, l, 1.3, 1.1),
      rolls = top ? null : HE.bounceTop(speed, l, 1.3, HE.BOUNCE_ROLL),
      plan = top ?? rolls;
    if (!plan) continue;
    longer++;
    const pick = HE.bouncePick(speed, l, 1.3, 1.1);
    assert.deepEqual(pick.plan, plan, `${l} m: the throw is the softest that gets there`);
    assert.equal(pick.up, top ? 1.1 : HE.BOUNCE_ROLL);
    assert.ok(
      Math.hypot(plan.vh, plan.vy0) <= speed + 1e-6,
      `${l} m: ${Math.hypot(plan.vh, plan.vy0).toFixed(2)} m/s within his arm (${speed})`,
    );
    assert.ok(plan.d1 > 0 && plan.d1 < l, `${l} m: down short of him (${plan.d1.toFixed(2)})`);
  }
  assert.ok(longer > 0, 'some bounce passes too long to come up on the way up');
  // (the throw in play and the read of its lane are this one pick)
  const src = liveSrc('hoops-engine.ts');
  assert.match(src, /\{ plan, up \} = bouncePick\(speed, l, from\[1\], ty\)/);
  assert.match(src, /move === 'bounce-pass' \? bouncePick\(throwSpeed\(from, move\)/);
});

test('free throws: a man in the lane between two spaces walks up or down it to his own before he steps out to it', () => {
  const Hh = require(path.resolve(dir, 'live/hoops.js'));
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('ft-between', {
      restart: 'free-throw',
      at: { x: 5.79, z: 0 },
      clockRuns: false,
      calls,
      freeThrows: { shooter: 'Home-SF', count: 2, oneAndOne: false },
    }),
  );
  const s = e.st,
    team = s.players[s.ft.shooter].team,
    p = s.players.find((o) => o.slot !== s.ft.shooter && e.lined(o) && e.ftSpot(o).x < 4.5);
  assert.ok(p, 'a man with a lane space');
  const l = e.ftSpot(p),
    put = (x, z) => {
      const [wx, wz] = e.court(team, x, z);
      Object.assign(p, { x: wx, z: wz, vx: 0, vz: 0 });
    };
  s.ft.next = s.tick + 150;
  // between the spaces, off his own: along the lane to it, where he is across it
  put(l.x + 0.9, 0.3);
  e.step([]);
  let t = e.courtSpot(team, p.toward[0], p.toward[1]);
  assert.ok(Math.abs(t.x - l.x) < 0.05 && Math.abs(t.z - 0.3) < 0.05, `along it: ${t.x}, ${t.z}`);
  // level with his own: out beside the lane there
  put(l.x + 0.1, 0.3);
  e.step([]);
  t = e.courtSpot(team, p.toward[0], p.toward[1]);
  assert.ok(
    Math.abs(t.x - l.x) < 0.05 && Math.abs(t.z) > Hh.LANE_HALF && Math.sign(t.z) === Math.sign(l.z),
    `out beside it: ${t.x}, ${t.z}`,
  );
  for (
    let n = 0;
    n < 900 && s.ft && !e.events.some((v) => v.t === 'free-throw' || v.t === 'violation');
    n++
  )
    e.step([]);
  const v = e.events.find((x) => x.t === 'violation');
  assert.ok(!v, JSON.stringify(v));
});

test('late game: a trip no basket of it swings is played for its points, never a heave from where he stands', () => {
  const e = staged('fix-no-swing', holding);
  assert.ok(e);
  const s = e.st,
    team = s.players[s.ball.holder].team,
    other = e.other(team);
  s.period = 2;
  s.possession = team;
  s.clock = 20 * 60;
  s.shotClock = 30 * 60;
  // twenty down with twenty seconds left: no three of it changes how it ends
  s.score[team] = 50;
  s.score[other] = 70;
  assert.equal(e.endPoints(team), null, 'played for its points');
  // two down: every point of it matters
  s.score[other] = 52;
  const end = e.endPoints(team);
  assert.ok(end && end(3) > end(2) && end(2) > 0, 'the end of the game counted');
});

test('a man staying down on a shot has his hands up at it in play, as every read of him has them', () => {
  const e = staged('fix-stay-hands', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0];
  Object.assign(d, { move: 'walk', cursor: 0, rise: null });
  const was = s.shot;
  s.shot = { ...(was ?? {}), by: h.slot };
  try {
    d.onShot = { man: h.slot, call: 'stay', went: true };
    const up = e.handsOf(d, h.x, 2.4, h.z);
    assert.ok(
      up.length && up.every((x) => x.r > 0),
      `hands up: ${JSON.stringify(up.map((x) => x.r))}`,
    );
    // (with no call on it, his hands are where his move has them: at his chest walking)
    d.onShot = null;
    assert.ok(
      e.handsOf(d, h.x, 2.4, h.z).every((x) => x.r === 0),
      'walking with no call: no hands up',
    );
  } finally {
    s.shot = was;
    d.onShot = null;
  }
});

test('the shot read has each man where his own call on it has him: the call he makes in play, every other man at his surest', () => {
  const e = staged('fix-call-read', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = -Math.sign(rx) || -1,
    q = { ...h, x: rx + sx * 3, z: rz + 1, vx: 0, vz: 0, y: 0 },
    r = e.releaseOf(q, 'jumper'),
    them = e.team(e.other(h.team));
  them.forEach((d, i) =>
    Object.assign(d, { x: rx + sx * (1 + i * 0.7), z: rz - 1 + i * 0.6, vx: 0, vz: 0, y: 0 }),
  );
  const calls = new Map(),
    call = e.callOf;
  e.callOf = function (p, d, ...rest) {
    const o = call.call(this, p, d, ...rest);
    calls.set(d.slot, o);
    return o;
  };
  try {
    e.ratedContest(q, r, 0.5, null);
  } finally {
    e.callOf = call;
  }
  assert.ok(calls.size > 0, 'a call read for the men who reach it');
  for (const [slot, o] of calls)
    assert.deepEqual(
      JSON.parse(JSON.stringify(e.risesAt(q, s.players[slot], r, 0.5))),
      JSON.parse(JSON.stringify(o)),
      `${slot}: the read's call is his call in play`,
    );
  const src = engineSrc();
  assert.match(methodOf(src, 'private ratedContest'), /this\.callOf\(/);
  assert.match(methodOf(src, 'risesAt'), /this\.callOf\(/);
  // his run to his spot is his legs' own, braking onto it (body.ts runToStop)
  const ways = methodOf(src, 'private ratedWays');
  assert.match(ways, /B\.runToStop\(/);
  assert.ok(!/k0 =|fade =/.test(ways), 'no run law of its own');
});

test('a run to a spot read is the legs a tick at a time: his reaction carrying on as he goes, then braking onto it', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    floor = { unit: 1, footing: 1 },
    lag = 0.25;
  for (const [vx, vz, sx, sz] of [
    [4, 0, 1, 3],
    [0, 0, 3, 0],
    [-3, 1, 2, 2],
  ]) {
    const body = bodyOf(vx, vz);
    B.stride(body, vx, vz, null, floor);
    const read = { ...body, want: [...body.want], ask: body.ask ? [...body.ask] : body.ask },
      at = (t) => {
        const g = B.runToStop(read, sx, sz, t, lag);
        return [g[0], g[1]];
      };
    let n = 0;
    for (const t of [0.15, 0.5, 0.9, 1.4, 3]) {
      for (; n < Math.round(t * 60); n++)
        if (n < Math.round(lag * 60)) B.stride(body, read.want[0], read.want[1], null, floor);
        else B.goTo(body, sx, sz, body.top, null, floor);
      const [x, z] = at(n / 60),
        off = Math.hypot(x - body.x, z - body.z);
      assert.ok(
        off < (t >= 3 ? 0.05 : 0.25),
        `(${vx}, ${vz}) to (${sx}, ${sz}) at ${t} s: read ${x.toFixed(2)}, ${z.toFixed(2)} played ${body.x.toFixed(2)}, ${body.z.toFixed(2)}`,
      );
    }
    assert.ok(Math.hypot(body.x - sx, body.z - sz) < 0.05, 'stopped on it');
  }
});

test("a pass's lane is read on the throw's own flight: a lob in the time its read gives it, a line no harder than his arm", () => {
  const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    e = staged('fix-lob-flight', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder];
  for (const [move, to, seconds] of [
    ['lob-pass', [7, 3.1, 2], 1.35],
    ['chest-pass', [6, 1.3, -1], 0.5],
    // (far too quick for his arm: it gets there later)
    ['chest-pass', [9, 1.3, 0], 0.15],
  ]) {
    const from = [0, move === 'lob-pass' ? 2.25 : 1.3, 0],
      l = Math.hypot(to[0], to[2]),
      v = HE.throwVel(h, move, from, to, seconds),
      flown = HE.laneFlight(null, l, from[1], to[1], seconds, v),
      { path } = HB.fly(from, v, 200);
    for (let i = 1; i * 3 < path.length; i++) {
      const k = Math.hypot(path[i * 3], path[i * 3 + 2]) / l;
      if (k > 1 || path[i * 3 + 1] < 0.2) break;
      assert.ok(
        Math.abs(flown.y(k) - path[i * 3 + 1]) < 0.01,
        `${move}: at ${k.toFixed(2)} of its way read ${flown.y(k).toFixed(3)}, flies ${path[i * 3 + 1].toFixed(3)}`,
      );
      assert.ok(Math.abs(flown.t(k) - i / 60) < 0.02, `${move}: there at its time`);
    }
    if (move === 'lob-pass') assert.ok(Math.abs(flown.t(1) - seconds) < 1e-6, 'a lob in its time');
    if (seconds < 0.2) assert.ok(flown.t(1) > seconds + 0.05, 'a line his arm gets there later');
  }
  assert.match(
    liveSrc('hoops-engine.ts'),
    /: throwVel\(from, move, \[x0, from\.y \+ y0, z0\], \[tx, y1, tz\], air\)/,
  );
});

test('a pass read has the men off the ball playing their men through the windup, as defend has them, never carried on', () => {
  const AI = require(path.resolve(dir, 'live/hoops-ai.js'));
  const { e, h, m, sx } = laneStage('fix-lane-windup');
  // (the rest set up in the half court in front of the ball, not caught up the floor behind it
  // getting back first: `defend`; near enough the throw's way to get to it, a man read)
  for (const o of e.st.players) if (o !== h && o !== m) o.x = sx * 5;
  const them = e.team(e.other(h.team)),
    d = them.find((o) => {
      const x = AI.manOf(e, o);
      return x && x !== h && x !== m && AI.flightPlan(e, o);
    });
  assert.ok(d, 'a man off the ball');
  // going hard away from his spot as the throw starts
  const plan0 = AI.flightPlan(e, d),
    [ox, oz] = AI.flightSpot(e, d, plan0, plan0.m.x, plan0.m.z, h.x, h.z),
    ax = d.x - ox,
    az = d.z - oz,
    al = Math.hypot(ax, az) || 1;
  Object.assign(d, {
    vx: (ax / al) * 4,
    vz: (az / al) * 4,
    want: [(ax / al) * 4, (az / al) * 4],
    toward: null,
    cutTo: null,
  });
  // (his man standing where he is: his spot off him staying put, his run on to it one leg)
  Object.assign(plan0.m, { vx: 0, vz: 0, want: [0, 0], ask: [0, 0], toward: null, cutTo: null });
  // (his look just taken: no beat of his in the windup re-picks his spot, the loop 19 test's)
  e.st.beat.last[d.slot] = e.st.tick;
  e.st.beat.by[d.slot] = false;
  e.forget();
  e.laneOf(h, m, 'chest-pass', null);
  const seen = e.laneSeen.at(-1),
    row = seen.men.find((x) => x[0] === d.slot),
    windup = e.windupOf(h, m, 'chest-pass'),
    plan = AI.flightPlan(e, d),
    // (the spot off his man with his man where he is then, the ball where the defense plays it
    // from while it is in the passer's hands, his feet (engine ballSpot), through the release:
    // now, a look ahead on, at the release)
    spotAt = (t) => {
      const [mx, mz] = t > 0 ? e.carried(plan.m, t, t) : [plan.m.x, plan.m.z];
      return AI.flightSpot(e, d, plan, mx, mz, h.x, h.z);
    },
    [s0x, s0z] = spotAt(0),
    [fx, fz] = spotAt(windup),
    B = require(path.resolve(dir, 'live/hoops-body.js')),
    // (going with it as the play's chase has him, body.ts runWith: the spot going as fast as
    // the play reads it, off his man's own pace, none, hoops-ai.ts offMoving)
    r = B.runWith(d, s0x, s0z, 0, 0, windup),
    gx = r[0],
    gz = r[1],
    held = e.carried(d, windup, windup);
  assert.ok(Math.hypot(fx - s0x, fz - s0z) < 1e-9, 'his spot stays put');
  assert.ok(row, 'pictured');
  assert.ok(
    Math.hypot(row[13] - gx, row[14] - gz) < 1e-6,
    `at the release where his play has him: ${row[13]}, ${row[14]} against ${gx}, ${gz}`,
  );
  assert.ok(
    Math.hypot(row[13] - fx, row[14] - fz) < Math.hypot(held[0] - fx, held[1] - fz) - 1e-3,
    'nearer his spot than carried on away from it',
  );
});

test('a man goes up for the clean catch of a pass rather than reach a fingertip to an earlier point of it', () => {
  const AI = require(path.resolve(dir, 'live/hoops-ai.js')),
    O = require(path.resolve(dir, 'live/hoops-odds.js'));
  const e = staged('fix-clean-jump', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d0 = e.team(e.other(h.team))[0],
    p = { ...d0, y: 0, vy: 0, vx: 0, vz: 0, move: 'stance-defense', cursor: 0, rise: null },
    // (just under his standing hands its first stretch, coming by him; then up over them)
    see = (j) => [p.x - 2 + 0.1 * j, j < 20 ? p.reach - 0.03 : p.reach + 0.35, p.z + 0.5],
    speed = 6;
  let tip = null;
  for (let j = 1; j < 20 && !tip; j += 2) tip = AI.laneSpotAt(e, p, see, 40, () => null, j);
  assert.ok(tip, 'a point he gets a hand to standing');
  assert.ok(O.pickChance(p, speed, false, tip.depth) <= AI.GO_FOR, 'only fingertips there');
  const c = AI.laneSpotOf(e, p, see, 40, () => null, speed);
  assert.ok(c, 'a spot');
  assert.equal(c.kind, 'high', `up for it: ${JSON.stringify(c)}`);
  assert.ok(O.pickChance(p, speed, false, c.depth) > AI.GO_FOR, 'he comes up with it there');
});

test('a lob is led for the time it really flies: its read time from his hands at his size', () => {
  const Hh = require(path.resolve(dir, 'live/hoops.js'));
  const { e, h, m } = laneStage('fix-lob-time');
  const release = h.y + HE.PASS['lob-pass'].from * (h.height / Hh.AVERAGE_HEIGHT);
  const catchHeight = e.catchHeight('lob-pass', m);
  const from = [h.x, release, h.z];
  for (const distance of [2, 7, 12, 19]) {
    const to = [h.x + distance, catchHeight, h.z];
    const seconds = e.airOf('lob-pass', distance, m, h);
    const velocity = HE.throwVel(h, 'lob-pass', from, to, seconds);
    const peak = release + velocity[1] ** 2 / (2 * Hh.GRAVITY);
    const clearance = peak - Math.max(release, catchHeight);
    assert.ok(clearance > 0.3 && clearance < 0.9, distance + ' m lob clears the catch');
    assert.ok(Math.abs(from[0] + velocity[0] * seconds - to[0]) < 1e-9);
    const height = release + velocity[1] * seconds - (Hh.GRAVITY * seconds ** 2) / 2;
    assert.ok(Math.abs(height - catchHeight) < 1e-9, 'it reaches his hands on the read tick');
  }
});

test("the pass read takes a man's spot and cushion on his beats through the throw as the play does: one pick each", () => {
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-ai.ts'),
    'utf8',
  );
  const defense = liveSrc('hoops-team-defense.ts');
  assert.match(defense, /AI\.offPick\(e, d, mark, rule\)/, 'the play takes the shared pick');
  const cush = src.slice(
    src.indexOf('export function cushionOf('),
    src.indexOf('export function cushionPick('),
  );
  assert.match(cush, /cushionPick\(p, m, e\)/, 'the cushion the shared pick');
  const eng = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  const lane = eng.slice(eng.indexOf('  private laneOf('), eng.indexOf('  bestPass('));
  // (on each of his beats, the windup and the flight, on the floor as the read has it then: his
  // man and the passer where it has them, the ball where the defense plays it from)
  assert.match(
    lane,
    /for \(let bt = beatFrom\(t0\); bt < t1 - 1e-9; bt \+= every\)[^]*?AI\.offPick\(\s*this,\s*d,\s*manAt\(m0, bt\),[^]*?h: inHands \? passerAt\(bt\) : null,\s*ball,\s*sag,/,
    'the read the same pick, on each beat',
  );
  // (the play: a man new to him the middle spot at once, anything else only on his beat)
  assert.match(
    defense,
    /if \(mark && intent\.sag\) \{\s*const beat = e\.holdsBeat\(p\);\s*if \(p\.sag\.man !== mark\.slot \|\| beat\)\s*p\.sag =/,
  );
  assert.match(lane, /AI\.cushionPick\(d, to, this\)/, 'and the same cushion');
});

test('game 116: a man off the ball changes the spot he plays off his man only on his beat, a spot his scheme drops included', () => {
  const e = staged('fix-sag-beat', holding);
  assert.ok(e);
  const s = e.st,
    off = s.players[s.ball.holder].team,
    // (a pack line off every man of theirs: the scheme that drops spots as the ball moves)
    calls = (s.u.calls[e.other(off)] ??= {});
  calls.sagOff = e.team(off).map((o) => o.spot);
  let changed = 0,
    offBeat = 0;
  for (let n = 0; n < 900 && !e.result; n++) {
    const was = new Map(e.team(e.other(off)).map((d) => [d.slot, { ...d.sag }]));
    e.step([]);
    for (const d of e.team(e.other(off))) {
      const a = was.get(d.slot),
        b = d.sag;
      if (a.man !== b.man || (a.back === b.back && a.ball === b.ball)) continue;
      changed++;
      if (!e.holdsBeat(d)) offBeat++;
    }
  }
  assert.ok(changed > 0, 'spots taken');
  assert.equal(offBeat, 0, `${offBeat} of ${changed} taken off his beat`);
});

test("game 117: in a throw's read the man it goes to steers round the man on him where the throw has him: his spot off him until he starts on it, his close-out from then, on as he is once it is out of the hands", () => {
  const { e, h, m } = laneStage('fix-throw-follow');
  const s = e.st,
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === m);
  assert.ok(d);
  const [rx, rz] = e.rim(m.team),
    l = Math.hypot(rx - m.x, rz - m.z);
  Object.assign(d, {
    x: m.x + ((rx - m.x) / l) * 1.2,
    z: m.z + ((rz - m.z) / l) * 1.2,
    vx: 2,
    vz: 0,
    defWhy: 'man',
  });
  s.helping = {};
  const go = e.followOf(m, d.slot),
    at = { x: 0, z: 0, vx: 0, vz: 0, radius: 0 },
    plan = AI.flightPlan(e, d),
    ball = e.ballSpot(),
    gap = AI.cushionPick(d, m, e).kept,
    x = m.x + 1,
    z = m.z - 0.5,
    near = (want) => Math.abs(at.x - want[0]) < 1e-9 && Math.abs(at.z - want[1]) < 1e-9,
    shift = (f) => {
      const [x1, z1] = f(x, z),
        [x0, z0] = f(m.x, m.z);
      return [d.x + x1 - x0, d.z + z1 - z0];
    };
  assert.ok(go);
  // (the throw to him: let go 0.4 s from now, the man on him starting on it at 0.2 s)
  e.throwing = { to: m.slot, windup: 0.4, start: () => 0.2 };
  try {
    assert.equal(go(x, z, at, 0.1), true);
    assert.ok(
      near(shift((a, b) => AI.flightSpot(e, d, plan, a, b, ball.x, ball.z))),
      'off him before he starts on it',
    );
    assert.equal(go(x, z, at, 0.3), true);
    assert.ok(near(shift((a, b) => AI.closeSpot(e, d, m, a, b, gap))), 'closing out on him');
    assert.equal(go(x, z, at, 0.5), false, 'on as he is once it is out of the hands');
    // (a throw to anybody else: on as he is going, for every man's run in it)
    e.throwing = { to: h.slot, windup: 0.4, start: () => 0.2 };
    assert.equal(go(x, z, at, 0.1), false);
  } finally {
    e.throwing = null;
  }
  // (getting back in front of him: the spot in front of him going with him)
  d.defWhy = 'back';
  const back = e.followOf(m, d.slot);
  assert.ok(back);
  assert.equal(back(x, z, at, 0.1), true);
  assert.ok(near(shift((a, b) => AI.frontOf({ x: a, z: b }, rx, rz))), 'in front of him');
  const eng = liveSrc('hoops-engine.ts');
  assert.match(
    eng,
    /return this\.throwRead\(to, move, from, this\.windupOf\(from, to, move\), \(\) =>/,
  );
  assert.match(eng, /const start = startOn\(d\);/);
  assert.match(
    liveSrc('hoops-body.ts'),
    /const own = DODGE\.byThrow\s*\? DODGE\.byThrow\(b\)\s*: \(b as \{ slot\?: number \}\)\.slot === DODGE\.throwTo;\s*if \(!own\) return \(v \* THROWS \+ 1\) \* ROUNDS \+ r;/,
  );
  assert.match(liveSrc('hoops-engine.ts'), /if \(slot === th\.to\) return true;/);
});

test('game 117: a man getting back reads whether he is back in front of his man on his beat, never flipping tick to tick in between', () => {
  const { e, h, m } = laneStage('fix-back-beat');
  const s = e.st,
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === m);
  assert.ok(d);
  // (up the floor behind his man, away from the rim: not back)
  const [rx, rz] = e.rim(m.team),
    l = Math.hypot(rx - m.x, rz - m.z);
  Object.assign(d, { x: m.x - ((rx - m.x) / l) * 3, z: m.z - ((rz - m.z) / l) * 3, vx: 0, vz: 0 });
  assert.equal(AI.back(e, d, m), false);
  s.beat.by[d.slot] = false;
  d.backed = { at: s.tick - 1, man: m.slot, back: true };
  assert.equal(AI.backNow(e, d, m), true, 'what he read held off his beat');
  assert.equal(d.backed.at, s.tick);
  s.beat.by[d.slot] = true;
  assert.equal(AI.backNow(e, d, m), false, 'read afresh on his beat');
  s.beat.by[d.slot] = false;
  d.backed = { at: s.tick - 5, man: m.slot, back: true };
  assert.equal(AI.backNow(e, d, m), false, 'read afresh once he takes it up again');
  d.backed = { at: s.tick, man: h.slot, back: true };
  assert.equal(AI.backNow(e, d, m), false, 'read afresh on a man new to him');
  const eng = liveSrc('hoops-engine.ts');
  assert.match(
    eng,
    /if \(!backHeld \|\| backHeld\.man !== own\.slot \|\| Math\.abs\(beatFrom\(t\) - t\) < 1e-9\)/,
  );
  assert.match(
    eng,
    /for \(let bt = beatFrom\(0\); bt <= total \+ 1e-9; bt \+= every\) checks\.add\(bt\);/,
  );
  assert.match(liveSrc('hoops-team-defense.ts'), /!AI\.backNow\(e, d, mark\)/);
});

test('game 117: the pass read never drags a man along with a spot that jumps: his run aimed again from where his legs have him, never faster than he runs', () => {
  const { TICK } = require(path.resolve(dir, 'live/core.js'));
  const { e, h, m } = laneStage('fix-no-drag');
  const s = e.st,
    o = e.team(h.team).find((x) => x !== h && x !== m),
    d = e.team(e.other(h.team)).find((x) => AI.manOf(e, x) === o);
  assert.ok(o && d);
  // (his man just short of half court, running over it: the spot off him jumps from the back
  // court's to his own off him as he crosses, hoops-ai.ts offPlace)
  let flip = null;
  for (let x = -12; x <= 12 && flip === null; x += 0.05)
    if (e.inFront(o.team, x) !== e.inFront(o.team, x - 0.05)) flip = x;
  assert.ok(flip !== null, 'half court');
  const way = e.inFront(o.team, flip + 1) ? 1 : -1;
  Object.assign(o, {
    x: flip - way * 0.4,
    z: 0.5,
    vx: way * 6,
    vz: 0,
    want: [way * 6, 0],
    ask: [way * 6, 0],
    move: 'run',
    toward: null,
    cutTo: null,
  });
  Object.assign(d, { x: o.x - way * 2.5, z: 0.5, vx: way * 5, vz: 0, move: 'run', toward: null });
  s.helping = {};
  e.forget();
  e.picturing = true;
  try {
    e.laneOf(h, m, 'chest-pass', null);
  } finally {
    e.picturing = false;
  }
  const pics = e.laneSeen.at(-1).pics,
    row = pics.filter((x) => x[0] === d.slot && x[1] >= 0).at(-1);
  assert.ok(row, 'pictured');
  assert.ok(
    pics.some((x) => x[0] === d.slot && x[1] === -2),
    'his checks in the picture',
  );
  const pts = row.slice(2 + 2 * row[1]);
  for (let i = 2; i + 1 < pts.length; i += 2) {
    const step = Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    assert.ok(step <= (d.top + 0.3) * 3 * TICK, `${step.toFixed(2)} m in 3 ticks at ${i / 2}`);
  }
});

test("game 117: the read of a man chasing a spot on the move turns him on the floor as the play's chase does, tick for tick from his first step", () => {
  const { TICK } = require(path.resolve(dir, 'live/core.js'));
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    MV = require(path.resolve(dir, 'live/hoops-move.js')),
    AIm = require(path.resolve(dir, 'live/hoops-ai.js'));
  const e = staged('fix-chase-floor', (x) => holding(x));
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0];
  // (everybody else standing well off his way; he runs at 4 m/s along the floor, the spot ahead
  // of him a little off his line going 5.5 m/s: what he has going is off the way the chase asks)
  s.players.forEach((o, i) => {
    if (o === h) return;
    if (o !== d)
      Object.assign(o, { x: h.x + (i - 5) * 0.8, z: 6, vx: 0, vz: 0, want: [0, 0], ask: [0, 0] });
    Object.assign(o, { toward: null, move: 'idle', cursor: 0, turnIn: 0, aim: null });
  });
  Object.assign(d, {
    x: Math.max(-10, Math.min(5, h.x - 3)),
    z: Math.abs(h.z + 3) < 3 ? 0 : -3,
    vx: 4,
    vz: 0,
    facing: 0,
    move: 'run',
    pushOff: 0,
  });
  const [fx, fz] = [5.5, 0],
    [sx, sz] = [d.x + 4.6, d.z - 0.51],
    t0 = s.tick,
    spot = () => {
      const t = (s.tick - t0) * TICK;
      return [sx + fx * t, sz + fz * t];
    };
  const player = AIm.player;
  AIm.player = (g, p, busy) => {
    if (g !== e) return player(g, p, busy);
    if (p === d) {
      const [x, z] = spot();
      return void MV.chase(e.floor, p, x, z, fx, fz, p.top);
    }
    MV.steer(e.floor, p, p.x, p.z, p.top);
  };
  try {
    // (what his legs were last asked: the chase of this tick, as the play leaves him)
    MV.chase(e.floor, d, sx, sz, fx, fz, d.top);
    e.forget();
    const read = [];
    for (let n = 1; n <= 6; n++) read.push([...B.runWith(d, sx, sz, fx, fz, n * TICK)]);
    for (let n = 1; n <= 6; n++) {
      e.step([]);
      const [x, z, vx, vz] = read[n - 1],
        off = Math.hypot(d.x - x, d.z - z),
        voff = Math.hypot(d.vx - vx, d.vz - vz);
      assert.ok(
        off < (n <= 2 ? 0.01 : 0.03),
        `${n} ticks in: at ${d.x.toFixed(3)},${d.z.toFixed(3)} read ${x.toFixed(3)},${z.toFixed(3)}`,
      );
      if (n <= 2)
        assert.ok(
          voff < 0.1,
          `${n} ticks in: going ${d.vx.toFixed(2)},${d.vz.toFixed(2)} read ${vx.toFixed(2)},${vz.toFixed(2)}`,
        );
    }
  } finally {
    AIm.player = player;
  }
});

test("game 117: in a throw's read a man of theirs holds his ground on the man the cross-over gives him once it is out of the hands, and the bodies of a leg are read on to when it starts", () => {
  const e = staged('fix-held-after', (x) => holding(x));
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => o.mark >= 0 && o.mark !== h.slot && o.cover < 0),
    x = d && e.team(h.team).find((o) => o !== h && o.slot !== d.mark);
  assert.ok(d && x);
  const body = (slot, hold) => ({ slot, hold, felt: false, x: 0, z: 0, vx: 0, vz: 0, radius: 0.3 });
  e.throwing = {
    to: x.slot,
    windup: 0.3,
    start: () => 0,
    after: (q) => (q === d ? x.slot : q.mark),
  };
  try {
    const onX = e.heldOf(d, body(x.slot, false)),
      onH = e.heldOf(d, body(h.slot, true));
    assert.equal(onX(0.1), false, 'in the windup: as the play has him now');
    assert.equal(onX(0.5), true, 'out of the hands: the man the cross-over gives him');
    assert.equal(onH(0.1), true, 'the man with it met while it is in his hands');
    assert.equal(onH(0.5), false, 'nobody with it to meet once it is in the air');
    assert.equal(e.byThrow(d), true, 'his reads kept for this throw alone');
    assert.equal(
      e.heldOf(h, body(d.slot, false)),
      null,
      'a man of the offense as the play has him',
    );
  } finally {
    e.throwing = null;
  }
  const eng = liveSrc('hoops-engine.ts');
  assert.match(
    eng,
    /stopOn = \(g: Leg, x: number, z: number, dt: number\) => \{\s*const was = B\.DODGE\.from,\s*round = B\.DODGE\.roundOwn;\s*B\.DODGE\.from = g\.from;/,
  );
  assert.match(liveSrc('hoops-body.ts'), /: o\.holdAt\s*\? o\.holdAt\(on\)\s*: o\.hold;/);
});

test("a read of a man's run has the man guarding him off the ball going with his spot off him, the play's own spot, never on in a straight line", () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js'));
  const { e, h, m } = laneStage('fix-dodge-follow');
  const s = e.st,
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === m);
  assert.ok(d);
  // (his man on him a step toward the rim, sliding across; the spot he plays off him the play's)
  const [rx, rz] = e.rim(m.team),
    l = Math.hypot(rx - m.x, rz - m.z);
  Object.assign(d, {
    x: m.x + ((rx - m.x) / l) * 1.2,
    z: m.z + ((rz - m.z) / l) * 1.2,
    vx: 2,
    vz: 0,
    defWhy: 'man',
  });
  s.helping = {};
  const at = { x: 0, z: 0, vx: 0, vz: 0, radius: 0 },
    plan = AI.flightPlan(e, d),
    ball = e.ballSpot(),
    [x1, z1] = AI.flightSpot(e, d, plan, m.x + 1, m.z - 0.5, ball.x, ball.z),
    [x0, z0] = AI.flightSpot(e, d, plan, m.x, m.z, ball.x, ball.z),
    go = e.followOf(m, d.slot);
  assert.ok(go, 'his man is read with him');
  assert.equal(go(m.x + 1, m.z - 0.5, at, 0), true);
  assert.ok(Math.abs(at.x - (d.x + x1 - x0)) < 1e-9 && Math.abs(at.z - (d.z + z1 - z0)) < 1e-9);
  // (nobody else: a man of his own, or one on another man)
  const mate = e.team(m.team).find((o) => o !== m && o !== h);
  assert.equal(e.followOf(m, mate.slot), null);
  // (and his run past him to the rim: longer read with him going along than going on across)
  const tx = d.x + ((rx - m.x) / l) * 1.5,
    tz = d.z + ((rz - m.z) / l) * 1.5,
    was = e.followOf;
  // (each read on a tick of its own: the bodies he steers round are put together once a tick)
  s.tick++;
  B.SHARED.tick++;
  const with_ = B.timeTo(m, tx, tz, false);
  e.followOf = () => null;
  s.tick++;
  B.SHARED.tick++;
  const straight = B.timeTo(m, tx, tz, false);
  e.followOf = was;
  s.tick -= 2;
  B.SHARED.tick++;
  assert.ok(with_ >= straight - 1e-9, `with him ${with_} straight ${straight}`);
  const body = liveSrc('hoops-body.ts');
  assert.match(body, /if \(o\.go && o\.go\(hx, hz, a, on\)\) \{/);
});

test('a lead pass meets its man where the time it flies there is his time to get there: he catches it where the read has him', () => {
  const { TICK } = require(path.resolve(dir, 'live/core.js'));
  for (const move of ['chest-pass', 'bounce-pass']) {
    const { e, h, m } = laneStage('fix-meet-solve');
    // Both players were placed on a new floor by laneStage, so their old runs cannot lead it.
    h.run = m.run = null;
    const s = e.st,
      windup = e.windupOf(h, m, move),
      met = e.meetOf(h.x, h.z, m, move, h, windup);
    assert.ok(Math.abs(met.lead - met.air) <= TICK / 4 + 1e-9, `${move}: ${met.lead} ${met.air}`);
    assert.ok(e.pass(h, m, move), move);
    let at = null;
    for (let n = 0; n < 150 && !at; n++) {
      e.step([]);
      if (s.ball.controller === m.slot && s.ball.state !== 'pass' && n > 2) at = [m.x, m.z];
    }
    assert.ok(at, `${move}: caught`);
    assert.ok(
      Math.hypot(at[0] - met.body[0], at[1] - met.body[1]) < 0.2,
      `${move}: caught at ${at} read ${met.body}`,
    );
  }
});

/** The pass read of each man of theirs against the play of the throw: the read's row for each
 *  (`laneSeen`), and where the play has each as it leaves the hand and as it gets there. */
function readThenThrow(e, h, to, move, inTick = false) {
  const s = e.st;
  e.forget();
  // (`inTick`: read as the play reads it, inside the next tick's think with its beats dealt and
  // the floor as the last tick left it, hoops-engine.ts play: a man's look on a tick has him
  // plan his run off the floor that tick's think sees, hoops-move planned)
  const was = inTick ? { last: [...s.beat.last], by: [...s.beat.by] } : null;
  if (was) {
    s.tick++;
    e.deal();
  }
  try {
    e.laneOf(h, to, move, null);
  } finally {
    if (was) {
      s.tick--;
      s.beat.last.splice(0, Infinity, ...was.last);
      s.beat.by.splice(0, Infinity, ...was.by);
    }
  }
  const rows = new Map(e.laneSeen.at(-1).men.map((r) => [r[0], r])),
    rel = new Map(),
    end = new Map();
  assert.ok(e.pass(h, to, move), `${move} thrown`);
  for (let n = 0; n < 150 && !end.size; n++) {
    e.step([]);
    if (!rel.size && s.ball.state === 'pass')
      for (const p of s.players) rel.set(p.slot, [p.x, p.z]);
    if (rel.size && s.ball.state !== 'pass') for (const p of s.players) end.set(p.slot, [p.x, p.z]);
  }
  assert.ok(end.size, 'the throw got there');
  const off = (d) => {
    const r = rows.get(d.slot);
    return {
      rel: Math.hypot(rel.get(d.slot)[0] - r[13], rel.get(d.slot)[1] - r[14]),
      end: Math.hypot(end.get(d.slot)[0] - r[15], end.get(d.slot)[1] - r[16]),
      row: r,
      play: [rel.get(d.slot), end.get(d.slot)],
    };
  };
  return { rows, rel, end, off };
}

test('the help stands through a throw’s windup and crosses over as it leaves the hand, and the pass read has the help, the man rotated and the cross-over as the play does', () => {
  const e = staged(
    'fix-help-throw',
    (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1,
  );
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    defs = e.team(e.other(h.team)),
    [a, b] = mates(e, h),
    // (the help left his man `a` for the drive; the man rotated off `b` to `a`)
    help = defs.find((d) => AI.manOf(e, d) === a),
    rot = defs.find((d) => AI.manOf(e, d) === b);
  assert.ok(help && rot && AI.playing(e, help.team).kind !== 'zone');
  const put = (o, x, z) =>
    Object.assign(o, {
      x,
      z,
      vx: 0,
      vz: 0,
      want: [0, 0],
      ask: [0, 0],
      run: null,
      toward: null,
      move: 'idle',
      cursor: 0,
    });
  for (const o of s.players) put(o, -rx * 0.9, (o.slot - 5) * 1.5);
  put(h, rx - sx * 6, rz + 1);
  // (the men off the ball at the spots their offense has them on: nobody walking off to one
  // after the read is made)
  put(a, rx - sx * 5, rz + 5.2);
  put(b, rx - sx * 6.5, rz - 5.5);
  put(help, rx - sx * 3, rz + 0.4);
  put(rot, rx - sx * 5.5, rz + 3.5);
  Object.assign(h, { since: s.tick, facing: Math.atan2(b.z - h.z, b.x - h.x) });
  s.ball.state = 'held';
  s.poss.early = false;
  s.poss.started = true;
  advanceDefense(e, s.teamDefense);
  s.helping = { [help.slot]: s.tick };
  s.helpAt = s.tick;
  Object.assign(s.teamDefense, { helper: help.slot, rotator: rot.slot });
  help.helpAt = [rx - sx * 3, rz + 0.4];
  help.planted = null;
  // (the help meets the man with it rather than steps round him, as each tick of his help has
  // him, hoops-ai.ts meets)
  help.into = h.slot;
  rot.cover = a.slot;
  help.cover = b.slot;
  const [ha, ra] = [help.mark, rot.mark];
  // thrown to the man the rotater left: once it is out, the help has him (`crossOver`)
  const { off, rel } = (() => {
    const run = readThenThrow;
    // (through the windup: the help stays on the drive, the rotater on the man he took)
    const pass = e.pass.bind(e);
    let windup = 0;
    e.pass = (...x) => {
      const ok = pass(...x);
      e.pass = pass;
      return ok;
    };
    const step = e.step.bind(e);
    e.step = (...x) => {
      if (s.ball.state !== 'pass' && s.receiver >= 0) {
        windup++;
        assert.ok(s.helping[help.slot] !== undefined, 'the help still on the drive in the windup');
        assert.equal(rot.cover, a.slot, 'the rotater still on the man he took in the windup');
      }
      return step(...x);
    };
    try {
      return run(e, h, b, 'lob-pass');
    } finally {
      e.step = step;
      assert.ok(windup > 3, `a windup of ${windup} ticks`);
    }
  })();
  assert.ok(rel.size);
  assert.equal(rot.mark, a.slot, 'the rotater keeps the man he rotated to');
  assert.equal(help.mark, ra, 'the help takes his');
  assert.notEqual(ha, ra);
  for (const d of [help, rot]) {
    const o = off(d);
    assert.ok(
      o.rel < 0.25,
      `#${d.slot} as it leaves the hand: ${o.play[0]} read ${o.row.slice(13, 15)}`,
    );
    assert.ok(o.end < 0.3, `#${d.slot} as it gets there: ${o.play[1]} read ${o.row.slice(15, 17)}`);
  }
  const defense = liveSrc('hoops-team-defense.ts');
  assert.match(
    defense,
    /if \(plan\.phase === 'half-court' && \(s\.ball\.state === 'pass' \|\| \(h && e\.winding\(h\)\)\)\) return;/,
  );
  const eng = liveSrc('hoops-engine.ts'),
    lane = eng.slice(eng.indexOf('  private laneOf('), eng.indexOf('  bestPass('));
  assert.match(lane, /const pair = releaseMatchups\(this, teamPlan\);/);
  assert.match(defense, /const swap = releaseMatchups\(e, plan\);/);
  assert.match(lane, /AI\.meetDrive\(this, b, h, rxO, rzO\)/);
});

test('a guard whose read of a drive stops coming goes to the spot it had and stops there; while it comes he goes with it', () => {
  const e = staged('fix-lag-held', (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o)?.slot === h.slot);
  assert.ok(d);
  d.lag = { at: s.tick, until: s.tick + 10, x: h.x, z: h.z, vx: 3, vz: -2 };
  const fresh = AI.ballGuardSpot(e, d, h);
  assert.deepEqual([fresh.vx, fresh.vz], [3, -2], 'the picture taken this tick: going with it');
  d.lag = { at: s.tick - 1, until: s.tick + 10, x: h.x, z: h.z, vx: 3, vz: -2 };
  const held = AI.ballGuardSpot(e, d, h);
  assert.deepEqual([held.vx, held.vz], [0, 0], 'a picture no longer coming: a spot he stops on');
  assert.ok(Math.abs(held.x - fresh.x) < 1e-9 && Math.abs(held.z - fresh.z) < 1e-9);
  d.lag = null;
});

test('the pass read has a man beaten down the floor in transition getting back in front of his man, as the play does, until he gets there first', () => {
  const e = staged(
    'fix-getback-read',
    (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1,
  );
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    [a, b] = mates(e, h),
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === b);
  assert.ok(d && AI.playing(e, d.team).kind !== 'zone');
  // (each man as a tick of the play leaves him: a man running faces the way he runs, his hips
  // round, and nobody holds a call on being back made before he was put there)
  const put = (o, x, z, vx = 0, vz = 0, move = 'idle') =>
    Object.assign(o, {
      x,
      z,
      vx,
      vz,
      want: [vx, vz],
      ask: [vx, vz],
      toward: null,
      move,
      cursor: 0,
      facing: vx || vz ? Math.atan2(vz, vx) : o.facing,
      turnIn: 0,
      backed: { at: -Infinity, man: -1, back: false },
    });
  for (const o of s.players) put(o, rx - sx * 4, (o.slot - 5) * 1.2 + rz);
  put(h, rx - sx * 12, rz);
  put(a, rx - sx * 9, rz + 5);
  // his man running at the rim ahead of him
  put(b, rx - sx * 9, rz - 4, sx * 5.5, 0, 'run');
  put(d, rx - sx * 12.5, rz - 3, sx * 4, 0, 'run');
  Object.assign(h, { since: s.tick, facing: Math.atan2(a.z - h.z, a.x - h.x) });
  s.ball.state = 'held';
  s.poss.early = true;
  s.helping = {};
  for (const o of e.team(d.team)) o.cover = -1;
  e.forget();
  assert.ok(!AI.back(e, d, b), 'beaten down the floor');
  // (his man on his way to the block, and keeping on to it, the rest of the offense standing
  // where they are: a man of the offense who picks another spot while it is in the air, off a
  // read of his own, is a choice no read of the throw knows yet)
  const AIm = require(path.resolve(dir, 'live/hoops-ai.js')),
    MV = require(path.resolve(dir, 'live/hoops-move.js')),
    player = AIm.player,
    kept = [rx - sx * 1.5, rz - 2.6, b.top];
  b.toward = [...kept];
  e.forget();
  AIm.player = (g, p, busy) => {
    if (g === e && p === b) return void MV.steer(e.floor, p, kept[0], kept[1], kept[2]);
    if (g === e && p.team === h.team && p !== h && p !== a)
      return void MV.steer(e.floor, p, p.x, p.z, p.top);
    player(g, p, busy);
  };
  let o;
  try {
    o = readThenThrow(e, h, a, 'chest-pass', true).off(d);
  } finally {
    AIm.player = player;
  }
  assert.ok(o.rel < 0.25, `as it leaves the hand: ${o.play[0]} read ${o.row.slice(13, 15)}`);
  assert.ok(o.end < 0.35, `as it gets there: ${o.play[1]} read ${o.row.slice(15, 17)}`);
  const eng = liveSrc('hoops-engine.ts');
  assert.match(
    eng,
    /backHeld = \{ man: own\.slot, back: AI\.back\(this, lookAt\(t\), manAt\(own, t\)\) \};\s*return backHeld\.back \? MAN : own\.slot;/,
  );
  assert.match(
    eng,
    /const m = whereAt\(own, tt\);\s*return AI\.frontOf\(\{ x: m\[0\], z: m\[1\] \}, rxO, rzO\)/,
  );
  // (getting back first or stopping the ball, aimed afresh at every check as the play aims him
  // every tick, never one plan off how the spot was going when he started)
  assert.match(
    eng,
    /seg = i;\s*\} else \{\s*\/\/ \(stopping the ball or getting back first: aimed afresh/,
  );
});

test('the pass read has the man on the catch closing out to where his man is while the ball is in the hands, then off where it is going, as the play does', () => {
  const e = staged(
    'fix-close-windup',
    (x) => holding(x) && x.st.players[x.st.ball.holder].spot === 1,
  );
  assert.ok(e);
  atChest(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = Math.sign(rx),
    m = mates(e, h)[0],
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === m);
  assert.ok(d);
  const put = (o, x, z, vx = 0, vz = 0, move = 'idle') =>
    Object.assign(o, {
      x,
      z,
      vx,
      vz,
      want: [vx, vz],
      ask: [vx, vz],
      toward: null,
      move,
      cursor: 0,
    });
  for (const o of s.players) put(o, -rx * 0.9, (o.slot - 5) * 1.5);
  put(h, rx - sx * 8, rz - 2);
  // his man walking along the arc toward the passer, the man on him sagged off toward the rim
  put(m, rx - sx * 6.5, rz + 5.5, 0, -2, 'walk');
  put(d, rx - sx * 3.5, rz + 3);
  Object.assign(h, { since: s.tick, facing: Math.atan2(m.z - h.z, m.x - h.x) });
  s.ball.state = 'held';
  s.helping = {};
  for (const o of e.team(d.team)) o.cover = -1;
  for (const move of ['lob-pass']) {
    const { off } = readThenThrow(e, h, m, move),
      o = off(d);
    assert.ok(
      o.rel < 0.25,
      `${move} as it leaves the hand: ${o.play[0]} read ${o.row.slice(13, 15)}`,
    );
    break;
  }
  const eng = liveSrc('hoops-engine.ts');
  assert.match(
    eng,
    /return \[tx \+ ex, tz \+ ez\];\s*\}\s*const m = whereAt\(to, t\);\s*return \[m\[0\], m\[1\]\];/,
  );
  assert.match(
    eng,
    /const \[cx, cz\] = catchAt\(t, b, t0, gap\);\s*return AI\.closeSpot\(this, d, to, cx, cz, gap\);/,
  );
  // (once it is out of the hands, where he sees it coming down: the play's own misjudgment of
  // it, the same draw for the throw, engine landSeen, landMiss)
  assert.match(eng, /landSeen\(p: Player\)[^]*?this\.landMiss\(p, this\.s\.passes,/);
  assert.match(eng, /this\.landMiss\(\s*d,\s*this\.s\.passes \+ 1,/);
});

test('a read of a man running to a spot to stop there has him going as fast as he is from its first moment, as his steering plays him a tick at a time', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    MV = require(path.resolve(dir, 'live/hoops-move.js'));
  const { e } = laneStage('fix-run-to-stop-moving');
  const p = e.team(e.other(e.st.players[e.st.ball.holder].team))[2];
  // (already going 1.5 m/s the way of the spot, and going straight at it: nothing to kill)
  Object.assign(p, {
    x: 0,
    z: 0,
    vx: 1.5,
    vz: 0,
    want: [1.5, 0],
    toward: null,
    move: 'idle',
    cursor: 0,
    ask: [1.5, 0],
    turnIn: 0,
    facing: 0,
  });
  const b0 = { ...p, want: [...p.want], ask: [...p.ask] },
    [tx, tz] = [6, 0],
    at0 = B.runToStop(b0, tx, tz, 0, 0);
  assert.ok(Math.abs(at0[2] - 1.5) < 1e-9, `going as fast as he is at its start: ${at0[2]}`);
  for (let n = 1; n <= 80; n++) {
    const [wx, wz] = B.aimTo(p, tx, tz, p.top, MV.FLOOR);
    B.stride(p, wx, wz, 0, MV.FLOOR);
    if (n % 5) continue;
    const r = B.runToStop(b0, tx, tz, n / 60, 0);
    assert.ok(
      Math.abs(r[0] - p.x) < 0.01 && Math.abs(r[2] - p.vx) < 0.05,
      `${n} ticks on: read ${r[0]}, ${r[2]} play ${p.x}, ${p.vx}`,
    );
  }
  // (the run's closed form on its run from its first moment when nothing goes the wrong way)
  const src = liveSrc('hoops-body.ts');
  assert.match(src, /t < SET\[0\] \? -SET\[0\] \* r\.plant \+ r\.plant \* t - r\.going : runSpeed/);
});

test('a man steering to a spot is read on to it as his steering takes him there, never jumped to it: going away from it first, he plants and comes back', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    MV = require(path.resolve(dir, 'live/hoops-move.js'));
  const { e } = laneStage('fix-on-course');
  // (his legs alone, as the play's here steer him: no bodies to steer round, body.ts dodge)
  const dodgeOf = B.DODGE.of;
  B.DODGE.of = null;
  try {
    const p = e.team(e.other(e.st.players[e.st.ball.holder].team))[2],
      [tx, tz] = [-3, 2];
    // (running 4 m/s away from the spot he has just been sent to: his steering on it, `steer`)
    Object.assign(p, { x: 0, z: 0, vx: 4, vz: 0, move: 'idle', cursor: 0, turnIn: 0, facing: 0 });
    p.want = [...B.aimTo(p, tx, tz, p.top, MV.FLOOR)];
    p.ask = [...p.want];
    p.toward = [tx, tz, p.top];
    const b0 = { ...p, want: [...p.want], ask: [...p.ask], toward: [...p.toward] };
    let last = [0, 0],
      worst = 0;
    for (let n = 1; n <= 120; n++) {
      const [wx, wz] = B.aimTo(p, tx, tz, p.top, MV.FLOOR);
      B.stride(p, wx, wz, null, MV.FLOOR);
      const g = B.goneTo(b0, n / 60),
        step = Math.hypot(g[0] - last[0], g[1] - last[1]);
      // (a tick's step, never a jump)
      assert.ok(step < (p.top * 1.5) / 60, `${n} ticks on: a step of ${step}`);
      last = [g[0], g[1]];
      worst = Math.max(worst, Math.hypot(g[0] - p.x, g[1] - p.z));
    }
    assert.ok(Math.hypot(last[0] - tx, last[1] - tz) < 0.05, `there in the end: ${last}`);
    assert.ok(worst < 0.3, `read where his steering has him: ${worst} at the most`);
  } finally {
    B.DODGE.of = dodgeOf;
  }
  const src = liveSrc('hoops-body.ts');
  assert.match(
    src,
    /const r = runToStop\(b, to\[0\], to\[1\], t, 0, b\.load \?\? 1, footing, to\[2\]\);/,
  );
  // (the lead solve never leaves the times either side of its answer)
  const eng = liveSrc('hoops-engine.ts');
  assert.match(
    eng,
    /if \(!\(next > lo && next < hi\)\) next = hi < Infinity \? \(lo \+ hi\) \/ 2 : Math\.max\(lo, air\);/,
  );
});

test("a read of a man going with a moving spot has him where the play's chase does: the spot's going and his run onto it braking, never straight at it", () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    floor = { unit: 1, footing: 1 };
  // the play's chase a tick at a time (body.ts goWith, hoops-move.ts chase) against the read's
  // (body.ts runWith): a man off the ball going with the spot off his man as it goes with him
  for (const [vx, vz, sx, sz, svx, svz] of [
    [0, 0, 1.5, 1, 1.5, 0],
    [3, 0, 1, 2, 0, 1.5],
    [-2, 1, 2, 0.5, -1, -1],
    // (a man beaten down the floor getting back with his man's run: his legs fade near his top
    // on the floor, not on the spot)
    [4, 0, 4.7, 0, 5.5, 0],
  ]) {
    const body = bodyOf(vx, vz);
    B.stride(body, vx, vz, null, floor);
    const read = { ...body, want: [...body.want], ask: body.ask ? [...body.ask] : body.ask };
    let n = 0;
    for (const t of [0.15, 0.5, 0.9, 1.4, 3]) {
      for (; n < Math.round(t * 60); n++)
        B.goWith(body, sx + svx * (n / 60), sz + svz * (n / 60), svx, svz, body.top, null, floor);
      const g = B.runWith(read, sx, sz, svx, svz, n / 60),
        off = Math.hypot(g[0] - body.x, g[1] - body.z);
      assert.ok(
        off < (t >= 3 ? 0.05 : 0.3),
        `(${vx}, ${vz}) with (${sx}, ${sz}) going (${svx}, ${svz}) at ${t} s: read ${g[0].toFixed(2)}, ${g[1].toFixed(2)} played ${body.x.toFixed(2)}, ${body.z.toFixed(2)}`,
      );
    }
    assert.ok(Math.hypot(body.x - (sx + svx * 3), body.z - (sz + svz * 3)) < 0.05, 'with the spot');
  }
  // the play's chase holds the line to the spot: never past his top in all, and closing on it
  // straight along the line (what his legs can run, so the read has the same way he goes)
  for (const [sx, sz, svx, svz] of [
    [4.1, -2, 5.5, 0],
    [6, 3, 4, 1],
    [1.5, 1, 1.5, 0],
  ]) {
    const body = bodyOf(4, 0),
      [wx, wz] = B.aimWith(body, sx, sz, svx, svz, body.top, floor),
      rx = wx - svx,
      rz = wz - svz;
    assert.ok(Math.hypot(wx, wz) <= body.top + 1e-9, `asks ${Math.hypot(wx, wz)} of ${body.top}`);
    assert.ok(Math.abs(rx * sz - rz * sx) < 1e-9 && rx * sx + rz * sz > 0, 'along the line');
  }
  // the pass read's legs going with a spot are that read, settled at it the play's own way; the
  // man on the passer and the rebound read the play's steering; no straight run at a spot left
  const read = liveSrc('hoops-engine.ts');
  assert.match(read, /B\.runWith\(g\.b, g\.sx, g\.sz, g\.svx, g\.svz, dt, 1, g\.plan!\)/);
  assert.match(read, /AI\.settled\(b, g\.sx, g\.sz, g\.svx, g\.svz\)/);
  assert.match(read, /r = B\.runToStop\(p, ix, iz, m \* TICK, 0\)/);
  assert.ok(!/guardRun\(/.test(read), 'no run of its own for the man on the passer');
  assert.ok(
    !/B\.goneTo\([^)]*,[^)]*,[^)]*,[^)]*\)/.test(read),
    'no read runs a man straight at a spot',
  );
  const { e } = laneStage('fix-gone-seam');
  const p = e.team(e.other(e.st.players[e.st.ball.holder].team))[2];
  Object.assign(p, {
    x: -10.6,
    z: -2.07,
    vx: -1.67,
    vz: 4.04,
    move: 'run',
    cursor: 0,
    turnIn: 0.12,
  });
  p.want = [2.95, 2.77];
  p.ask = [...p.want];
  const [sx, sz] = [-10.3, -1.3];
  // where his reaction leaves him is on his course too, as every other read of where his legs
  // have him (`onCourse`): a man steering to a spot on to it
  p.toward = [sx, sz, p.top];
  const h = B.heldAt(p, 0.4),
    c = B.onCourse(p, 0.4);
  assert.ok(Math.abs(h.x - c[0]) < 1e-9 && Math.abs(h.z - c[1]) < 1e-9, 'heldAt on his course');
  // his carry kept for the tick is read again once the spot he steers to changes
  p.toward = null;
  const a0 = [...e.carried(p, 0.4, 0.4)];
  p.toward = [sx, sz, p.top];
  const a1 = [...e.carried(p, 0.4, 0.4)],
    on = B.heldXZ(p, 0.4, 0.4);
  assert.ok(Math.abs(a1[0] - (p.x + on[0])) < 1e-9, `kept carry follows his steering: ${a0} ${a1}`);
  // a man too far off the throw's way to get to any of it has no legs worked out for him
  const eng = liveSrc('hoops-engine.ts');
  assert.match(eng, /legs = far \? null : legsOn\(d0\)\.all\(\)/);
  assert.match(eng, /sigOff\(g, 20, to \? to\[2\] : NaN\)/);
});

test("game 100's pass-read mismatches: the help stands through all of a throw's windup, the read flies it to his hands, a man going up for it moves on the tick he calls it, and the read gets back on the play's own rule", () => {
  const ai = liveSrc('hoops-ai.ts'),
    eng = liveSrc('hoops-engine.ts');
  // the help stands from the throw's first frame to its release, the part he could still call it
  // off in too (a lob let a help recover at its 11th frame, clearing a cover the read kept)
  const defense = liveSrc('hoops-team-defense.ts');
  assert.match(
    defense,
    /if \(plan\.phase === 'half-court' && \(s\.ball\.state === 'pass' \|\| \(h && e\.winding\(h\)\)\)\) return;/,
  );
  // the read flies the throw to where it is thrown and caught, his hands (`meetOf`), never short
  // of them (it once stopped half a metre short, before a man's beat in play)
  assert.match(eng, /const shares = \[0\.25, 0\.5, 0\.75, 1\],/);
  assert.ok(!/catchOut|kCatch/.test(eng));
  // going up or bending for it, he steers under it the tick of his call (he once stood a tick)
  const fn = (name) => {
      const a = ai.indexOf(`\nfunction ${name}(`);
      assert.ok(a >= 0, `${name} is there`);
      return ai.slice(a, ai.indexOf('\n}\n', a));
    },
    jump = fn('jumpLane');
  assert.match(jump, /underPass\(e, p\);/);
  assert.match(ai, /function defenseReaction[\s\S]*?underPass\(e, p\);\s*return true;/);
  // getting back first behind the ball is one rule, the play's and the read's
  assert.match(defense, /AI\.behind\(e, off, d\.x, ball\.x\)/);
  assert.match(
    eng,
    /if \(!AI\.behind\(this, from\.team, x, ballX\)\) return \(\(backHeld = null\), MAN\);/,
  );
  // his call on the ball's true way is kept for the book, beside the one his eye made
  assert.match(jump, /p\.laidSure = sure \? O\.pickChance\(p, speed, false, sure\.depth\) : -1;/);
});

test('a read of a man going faster than he asks has him braking down to it at his plant, as his legs do, never easing down', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    floor = { unit: 1, footing: 1 };
  // (game 100's fixes stage: a man jogging on to his spot at 2 m/s going 2.4 as the throw starts)
  for (const [vx, vz, x, z, pace] of [
    [1.7, -1.65, 1.2, -1.1, 1.96],
    [-3, 0.4, -2.5, 0.2, 2.2],
    [6, 0, 9, 0, 4],
  ]) {
    const body = bodyOf(vx, vz);
    Object.assign(body, { vx, vz, want: [vx, vz], ask: [vx, vz], toward: [x, z, pace] });
    const read = { ...body, want: [...body.want], ask: [...body.ask], toward: [...body.toward] };
    for (let n = 1; n <= 30; n++) {
      B.goTo(body, x, z, pace, null, floor);
      const at = B.onCourse(read, n / 60),
        off = Math.hypot(read.x + at[0] - body.x, read.z + at[1] - body.z);
      assert.ok(off < 0.01, `(${vx}, ${vz}) to (${x}, ${z}) at ${pace}, tick ${n}: ${off}`);
    }
  }
  // (the run's closed form brakes at his plant down to what he asks, as the carry does)
  const body = liveSrc('hoops-body.ts');
  assert.match(body, /const kb = Math\.min\(t, \(v0 - r\.cap\) \/ r\.plant\);/);
  assert.match(body, /\? Math\.max\(r\.cap, v0 - r\.plant \* Math\.max\(0, t\)\)/);
  assert.ok(!/r\.acc \/ r\.cap/.test(body), 'no easing down at his first step');
});

test('game 101: a man reads a throw going to the man it is thrown to, through the windup and the follow-through, never the way the passer happens to face', () => {
  // (game 101's lobs: in the windup the passer faced another man, and after it left his hand his
  // follow-through turned him from man to man; the defenders read the pass going to each in turn
  // and their closeouts switched every few ticks, while the passer's read had the man on the
  // catch close out to him)
  const { e, s, h, m } = laneStage('fix-thrown-to');
  assert.ok(e.pass(h, m, 'lob-pass'), 'the throw starts');
  const theirs = e.team(e.other(h.team)),
    other = e.team(h.team).find((o) => o !== h && o !== m);
  let seen = 0;
  for (
    let n = 0;
    n < 120 && !e.result && (s.ball.state === 'held' || s.ball.state === 'pass');
    n++
  ) {
    // (the passer turned square to another man of his, every tick)
    h.facing = Math.atan2(other.z - h.z, other.x - h.x);
    e.step([]);
    for (const d of theirs) {
      const to = e.passReadFor(d);
      if (!to) continue;
      seen++;
      if (s.ball.state === 'pass' && e.seesPass(d)) continue;
      assert.equal(
        to.slot,
        m.slot,
        `tick ${s.tick}: read going to ${to.slot}, thrown to ${m.slot}`,
      );
    }
  }
  assert.ok(seen > 0, 'read by somebody');
  const eng = liveSrc('hoops-engine.ts');
  assert.match(
    eng,
    /return this\.seesPass\(p\) \|\| this\.sawThrow\(p\) \? this\.thrownTo\(\) : null;/,
  );
  assert.ok(!/facedMan/.test(eng), 'no read of the way he faces');
});

test('game 101: the man a pass is thrown to goes to get it on one run set when he starts, takes it as the ball gets to him, and every read of him has him on it', () => {
  // (game 101's throw-in steal: the man it was thrown to walked up to meet it, his pace read
  // again every tick as his legs picked it up, a run no read had; the passer's read had him
  // standing where he was, so the man guarding him was read on another spot and the steal read
  // came out different. Then a lob: the read had it caught as it got to the spot it was thrown
  // to, the play as it got to his body, ticks before, from a jump he left the floor for still
  // on the move)
  const TICK = 1 / 60,
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    B = require(path.resolve(dir, 'live/hoops-body.js'));
  for (const [label, vx, vz, move] of [
    ['standing', 0, 0, 'chest-pass'],
    ['on the move', 2.5, 0, 'chest-pass'],
    ['a lob, standing', 0, 0, 'lob-pass'],
  ]) {
    const { e, s, h, m } = laneStage(`fix-getting-${vx}-${move}`);
    Object.assign(m, { vx, vz, want: [vx, vz], ask: [vx, vz], run: null });
    h.run = null;
    assert.ok(e.pass(h, m, move), `${label}: the throw starts`);
    let start = null,
      prev = null,
      g = null,
      run = null,
      at = null,
      t0 = 0,
      n = 0,
      most = 0,
      caught = -1;
    for (let k = 0; k < 150 && !e.result && s.receiver === m.slot; k++) {
      prev = { ...m };
      e.step([]);
      // (his run set on this tick's look from him as the tick found him, before his legs went
      // on it: they go on it from this tick)
      if (!start && m.getting && m.getting.for === s.passTick) {
        start = prev;
        t0 = s.tick - 1;
        g = { ...m.getting, left: (s.ball.flight.arrive - s.tick) * TICK };
        // (his run and his catch as every read has them: engine catchRun, from his body as he
        // started it, his catch due as the play has it; the tick he takes it, engine caughtBy)
        const plan = B.newStopPlan();
        e.gettingPlan(start, g.x, g.z, g.vx, g.vz, g.left, plan);
        run = e.catchRun(start, g.x, g.z, g.vx, g.vz, g.left, plan, s.catchMove, s.catchAt - t0);
        const f = { flight: s.ball.flight };
        at = e.caughtBy(m, run, (j) => K.arcAt(f, t0 + j), 1, s.ball.flight.arrive - t0);
        n = 0;
      }
      if (!start) continue;
      n++;
      if (s.ball.state !== 'pass') {
        caught = n;
        break;
      }
      const r = run(n);
      most = Math.max(most, Math.hypot(r[0] - m.x, r[1] - m.z), Math.abs(r[2] - m.y));
      // (held to: the run never read again)
      assert.deepEqual([m.getting.x, m.getting.vx], [g.x, g.vx], `${label}: his run held to`);
    }
    assert.ok(start, `${label}: he goes to get it`);
    assert.ok(n > 5, `${label}: on his run a while (${n} ticks)`);
    assert.ok(
      most < 0.02,
      `${label}: the read of him off where his legs and jump have him by ${most}`,
    );
    assert.equal(s.ball.holder, m.slot, `${label}: he has it`);
    assert.equal(caught, at, `${label}: taken ${caught} ticks on, read ${at}`);
    if (vx === 0) assert.equal(g.vx, 0, 'a man standing for it stops there for it');
    else assert.ok(g.vx > 0, 'a man on the move carries his pace through it');
  }
  const ai = liveSrc('hoops-ai.ts'),
    eng = liveSrc('hoops-engine.ts');
  // the play's run fixed the tick he goes, from the one rule (`getRun`), before anyone reads him
  assert.match(
    ai,
    /if \(g && g\.for === s\.passTick\) return g;[\s\S]{0,200}getRun\(e, p, x, z, left\)/,
  );
  assert.match(eng, /AI\.fixGetting\(this, r\)/);
  // the defender's read of the man it goes to on his run and into his catch, as far as the tick
  // he takes it (jumpLane's catcher)
  assert.match(ai, /got = to && to\.team !== p\.team \? e\.catcherNow\(to\) : null/);
  assert.match(eng, /return pullsAt\(p, p\.x, p\.z, p\.y, b\.x, b\.y, b\.z, nx, nz\);/);
  // the passer's read of him: his spot off it, his getting back, his catch (laneOf)
  assert.match(eng, /AI\.getRun\(this, b, x, z, left\)/);
  assert.match(eng, /run: this\.catchRun\(b, x, z, r\[2\], r\[3\], left, plan, grab, up - base\)/);
  // (every read from him as the tick he goes finds him, before his legs go on it that tick)
  assert.match(eng, /b = bodyAt\(base \* TICK\);/);
  assert.match(eng, /this\.catchBody = \{ \.\.\.r \};/);
  assert.match(eng, /end = this\.caughtBy\(to, recvOn, pt, rel, arrive\)/);
  assert.match(eng, /if \(m === to && t > recvT0 \+ 1e-9\) \{\s*const r = recvAt\(t\);\s*WHERE/);
  assert.match(eng, /if \(m === to && t > recvT0 \+ 1e-9\) \{\s*const r = recvAt\(t\);\s*o\.x/);
});

test('game 102: a man running to his spot is read braking onto it from the moment he starts, every time', () => {
  // (game 106913: a read of a man at full speed to his spot had him braking at some moments and
  // not at the next, his solved braking start lost whenever the last step landed a hair short of
  // it; a long bounce pass read off the jump went 11 m short)
  const { m } = laneStage('fix-arrive-flicker');
  let runs = 0;
  for (const c of [5, 6.5, Math.min(7.8, m.top * 0.95)])
    for (let d = 5; d <= 11; d += 0.37) {
      const b = { ...m, x: 0, z: 0, vx: c, vz: 0, want: [c, 0], ask: [c, 0], turnIn: 0 };
      b.toward = [d, 0, c];
      let px = 0,
        pv = c,
        braking = false;
      for (let k = 1; k <= 150; k++) {
        const o = B.onCourse(b, k / 60),
          x = o[0],
          sp = Math.hypot(o[2], o[3]);
        assert.ok(x >= px - 1e-6, `${c} m/s to ${d}: back at tick ${k}`);
        assert.ok(
          x - px <= Math.max(pv, sp) / 60 + 1e-6,
          `${c} m/s to ${d}: ${x - px} m in tick ${k} going ${pv}`,
        );
        if (sp < pv - 1e-6) braking = true;
        else assert.ok(!braking || sp <= pv + 1e-6, `${c} m/s to ${d}: up again at tick ${k}`);
        px = x;
        pv = sp;
      }
      assert.ok(Math.abs(px - d) < 1e-6, `${c} m/s to ${d}: stopped on it (${px})`);
      runs++;
    }
  assert.ok(runs > 40);
  // the passer's read of where a man meets the ball, and of him as it leaves the hands: his
  // spot and his going from that same run, never a step between two reads of it
  const eng = liveSrc('hoops-engine.ts');
  assert.match(eng, /const at = B\.onCourse\(to, Math\.max\(0, seconds\)\),/);
  assert.match(eng, /at = B\.onCourse\(to, Math\.max\(0, windup\)\);/);
});

test('game 102: no read of a man running for the ball looks at a point he cannot reach', () => {
  // (a point farther than his legs cover all out is skipped before his legs are read: the bound
  // is never short of any read of them, his own size and speed)
  const { m } = laneStage('fix-cover-most');
  for (const [vx, vz] of [
    [0, 0],
    [4, 0],
    [-3, 2],
    [9, 1],
  ])
    for (const t of [TICK_SEC, 0.2, 0.5, 1.1])
      for (const [x, z] of [
        [2, 0],
        [-3, 4],
        [6, -6],
        [0.4, 0.3],
      ]) {
        const b = { ...m, x: 0, z: 0, vx, vz, want: [vx, vz], ask: [vx, vz], toward: null },
          most = B.coverMost(b, t);
        for (const react of [false, true, 0.1]) {
          assert.ok(B.coverInStop(b, x, z, t, react) <= most + 1e-9, `stop ${vx},${vz} ${t}`);
          assert.ok(B.coverIn(b, x, z, t, react) <= most + 1e-9, `run ${vx},${vz} ${t}`);
        }
        const r = B.runToStop(b, x, z, t, 0);
        assert.ok(Math.hypot(r[0], r[1]) <= most + 1e-9, `runToStop ${vx},${vz} ${t}`);
      }
  const ai = liveSrc('hoops-ai.ts');
  assert.match(ai, /if \(l - out > B\.coverMost\(p, j \* TICK\)\) return null;/);
  assert.match(ai, /if \(need > B\.coverMost\(p, j \* TICK\)\) return null;/);
  assert.match(ai, /if \(need > B\.coverMost\(p, \(j - up\) \* TICK\)\) return null;/);
});
const TICK_SEC = 1 / 60;

test('game 102: a catcher only carries what he can stop from inside the lines after his hang', () => {
  const { m } = laneStage('fix-carry-speed');
  for (const d of [0.3, 1, 2.5, 4])
    for (const hang of [0, 0.25, 0.5]) {
      const v = B.carrySpeed(m, d, hang, M.FLOOR);
      assert.ok(v > 0);
      assert.ok(
        Math.abs(v * hang + B.stopIn(m, v, M.FLOOR) - d) < 1e-9,
        `${d} m, ${hang} s: drift and stop ${v * hang + B.stopIn(m, v, M.FLOOR)}`,
      );
    }
  assert.match(
    liveSrc('hoops-ai.ts'),
    /carry = v < CARRY_FROM \? 0 : Math\.min\(v, B\.carrySpeed\(p, inside, highHang\(p\), FLOOR\)\)/,
  );
});

test('game 102: the throw goes where the passer read it, and the break never ends mid-throw', () => {
  const eng = liveSrc('hoops-engine.ts'),
    offense = liveSrc('hoops-team-offense.ts');
  // (99057: the fast break re-weighed mid-throw sent the push on a man already throwing)
  assert.match(offense, /if \(h\.team !== plan\.team \|\| e\.winding\(h\)\) return;/);
  // (85357: the throw re-solved its meeting at the release, the read's spot a different one)
  assert.match(eng, /return \{ move, \.\.\.risk, fly: windup \+ meet\.air, meet \};/);
  const release = eng.slice(
    eng.indexOf('  private throwPass('),
    eng.indexOf('  private resolvePass('),
  );
  assert.match(
    release,
    /chosen && chosen\.by === p\.slot && chosen\.to === to\.slot && chosen\.move === move\s*\? \{ \.\.\.chosen\.meet,/,
  );
  for (const kind of [undefined, 'chest-pass']) {
    const { e, s, h, m } = laneStage('fix-throw-read');
    const meet = kind
      ? e.meetOf(h.x, h.z, m, kind, h, e.windupOf(h, m, kind))
      : e.passPlan(h, m).meet;
    assert.ok(meet, 'the read has a meeting point');
    assert.ok(e.pass(h, m, kind), 'the throw starts');
    if (!kind) {
      const read = e.passRead;
      assert.ok(read && read.to === m.slot, 'the chosen pass records its read');
      assert.deepEqual(read.meet, meet);
    }
    const restored = new HE.HoopsLive();
    restored.restore(e.save());
    for (let k = 0; k < 60 && s.ball.state !== 'pass'; k++) {
      e.step([]);
      restored.step([]);
    }
    assert.equal(s.ball.state, 'pass');
    const t = e.passTrack;
    assert.ok(t && t.to === m.slot);
    assert.ok(
      Math.hypot(t.lead[0] - meet.at[0], t.lead[1] - meet.at[1]) < 0.01,
      `thrown at ${t.lead} read ${meet.at}`,
    );
    assert.equal(t.air, meet.air, 'the throw plays the planned flight time');
    assert.deepEqual(restored.passTrack, t, 'restoring the windup preserves the throw');
  }
});

test("game 103: the passer's teammates keep their runs through his windup, as his read has them", () => {
  // (3857: a teammate turned his run round the tick after the lob's windup started, and the read
  // had him on the run he was on, 1.6 m off by the release)
  const { e, s, h, m } = laneStage('fix-hold-windup');
  const o = e.team(h.team).find((x) => x !== h && x !== m);
  const goal = [h.x + 4, 0];
  Object.assign(o, {
    x: h.x,
    z: 0,
    vx: 2,
    vz: 0,
    want: [2, 0],
    ask: [2, 0],
    toward: [...goal, 6],
    run: null,
  });
  o.cutTo = null;
  o.pushOff = 0;
  assert.ok(e.pass(h, m, 'chest-pass'), 'the throw starts');
  let held = 0;
  for (let k = 0; k < 40 && e.winding(h); k++) {
    e.step([]);
    if (e.winding(h)) {
      const target = o.run ? [o.run.x, o.run.z] : o.toward?.slice(0, 2);
      assert.deepEqual(target, goal, `tick ${k}: still on his run`);
      held++;
    }
  }
  assert.ok(held > 3, `held through ${held} ticks of the windup`);
  assert.match(
    liveSrc('hoops-team-offense.ts'),
    /if \(h && e\.winding\(h\)\) return holdCourse\(e, p\);/,
  );
});

test('game 103: a defender never steps round the man he guards, off the ball too', () => {
  // (32015: a defender off the ball bent his run round his own man beside him, 6.4 m/s cut to
  // 2.5, and the read had him on his run)
  const { s, h, m } = laneStage('fix-own-man');
  const d = s.players.find((x) => x.team !== h.team);
  const run = (mark) => {
    const p = {
        ...d,
        x: 0,
        z: 0,
        vx: 4,
        vz: 0,
        facing: 0,
        want: [4, 0],
        ask: [4, 0],
        mark,
        cover: -1,
      },
      o = { ...m, x: 1, z: 0.45, vx: 4, vz: 0, facing: 0 },
      f = { players: [p, o], attacking: h.team, now: s.tick };
    M.push(f, p, 6, 0);
    return p.want;
  };
  assert.deepEqual(run(m.slot), [6, 0], 'his own man: on his run');
  assert.notDeepEqual(run(h.slot), [6, 0], 'any other man in his way he steps round');
});

test('game 105: the shooter reads a man going for his shot only once that man sees it go up', () => {
  // (2716: the shooter's read gave the man across the floor all the time to the release with
  // his legs; he went for it only a reaction after it showed, and was out of reach)
  const e = staged('fix-far-contest-sees', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    sx = -Math.sign(rx) || -1,
    q = { ...h, x: rx + sx * 6, z: rz, vx: 0, vz: 0, y: 0, signal: 0 },
    r = e.releaseOf(q, 'jumper'),
    d = e.team(e.other(h.team))[0],
    was = { x: d.x, z: d.z, vx: d.vx, vz: d.vz, y: d.y };
  try {
    // (a man as far off as his legs only just cover in the time, from a standstill)
    let off = 2;
    for (; off < 20; off += 0.25) {
      Object.assign(d, { x: q.x + sx * off, z: q.z, vx: 0, vz: 0, y: 0 });
      e.forget();
      if (e.outOfReach(q, d, r, 0.6)) break;
    }
    Object.assign(d, { x: q.x + sx * (off - 0.5), z: q.z, vx: 0, vz: 0, y: 0 });
    e.forget();
    assert.equal(e.outOfReach(q, d, r, 0.6), false, 'going now he gets there');
    const lag = e.seesShotIn(q, d);
    assert.ok(lag > 0, 'a shot still to show is seen a reaction after it does');
    assert.equal(e.outOfReach(q, d, r, 0.6, lag), true, 'going once he sees it, he does not');
    // (a shot already showing a reaction ago: he has seen it, he goes now)
    const shown = { ...q, signal: M.SIGNAL.shot, shownAt: s.tick - 600 };
    assert.equal(e.seesShotIn(shown, d), 0);
  } finally {
    Object.assign(d, was);
    e.forget();
  }
  // (the shooter's forecast of each man, `ratedWays`, gives him the lag; the man's own call at
  // the shot he has seen, hoops-ai.ts contestShot, none)
  const eng = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(eng, /this\.outOfReach\(p, d, r, t, this\.seesShotIn\(p, d, starts\)\)/);
});

test("game 105: a reach reads the bounce coming up where the man's hand goes, as the play steers it", () => {
  // (the read had a pushed bounce going where it was pushed, off only by the eye, 5 cm; the play
  // steers where it comes up to his hand every tick, and at the hand it was off 0.2 m and more)
  const e = staged('fix-reach-bounce', (x) => {
    const c = x.st.ball.controller,
      h = c >= 0 ? x.st.players[c] : null;
    return !!h && x.st.ball.state === 'dribble' && !!h.dribble && x.st.tick - h.dribble.push < 2;
  });
  assert.ok(e, 'a bounce just pushed');
  const s = e.st,
    h = s.players[s.ball.controller],
    d = h.dribble,
    lag = 0.3,
    early = e.bounceSpread(h, 1, lag),
    late = e.bounceSpread(h, d.period - 1, lag),
    back = e.bounceSpread(h, d.period + 2, lag),
    go = 0.5 * h.accel * B.legsLeft(h) * (h.load ?? 1);
  assert.ok(late > 0.05, `the bounce follows his change of way: ${late}`);
  assert.ok(
    early < late,
    `the more of the bounce gone, the more of his change it carries: ${early} < ${late}`,
  );
  assert.ok(Math.abs(back - Math.max(0.05, go * lag * lag)) < 1e-9, 'back in his hand: his change');
  // (the play: where it comes up follows his hand every tick)
  const eng = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(eng, /h\.dribble = \{ \.\.\.h\.dribble, x, z \};/);
});

test('game 106: off the iron a miss is read where its own flight has it, not the book', () => {
  const K = require(path.resolve(dir, 'live/hoops-run.js'));
  const e = staged(
    'fix-miss-off-iron',
    (x) => x.st.ball.state === 'rim' && !!x.st.ball.flight?.path,
  );
  assert.ok(e, 'a miss off the iron');
  const m = e.missNow(),
    [x, , z] = K.arcAt(e.st.ball, m.tick);
  assert.ok(Math.abs(m.x - x) < 1e-9 && Math.abs(m.z - z) < 1e-9, 'its own flight then');
  // (still going up, it is the book's: nobody has seen where it comes off)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  assert.match(
    src,
    /if \(b\.state === 'rim' && f\?\.path\) \{\s*const \[x, , z\] = K\.arcAt\(b, tick\);/,
  );
});

test("game 106: a held ball is read where the play's hands put it, once a tick for every reader", () => {
  // (94018: a ball just scooped up came into his hands 1 m in ten ticks, and the read kept it
  // where it lay beside his body)
  const K = require(path.resolve(dir, 'live/hoops-run.js'));
  const e = staged('fix-held-ahead', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    at = e.heldBallAhead(h, 7),
    g = B.goneTo(h, 7 / 60),
    def = HE.MOVES[h.move],
    hang = K.hangOf(h, H.GRAVITY),
    cursor =
      def.kind === 'loop'
        ? h.cursor + 7
        : Math.min(
            def.ticks,
            K.cursorAt(def, K.timeAt(def, h.cursor, hang, h.rate) + 7, hang, h.rate),
          ),
    man = { ...h, x: g[0], z: g[1], cursor },
    ball = { ...s.ball };
  K.carry(ball, man, def, H.ANCHORS, H.AVERAGE_HEIGHT);
  assert.ok(Math.hypot(at[0] - ball.x, at[2] - ball.z) < 1e-9, "the play's own carry");
  assert.equal(e.heldBallAhead(h, 7), at, 'read once a tick, shared by every reader');
});

test('game 107: a drive reads his beaten man getting back in front as the race the play runs', () => {
  // (the play's stay-in-front roll lost, the man beaten got back in front of him four drives in
  // five on his legs; the read had a lost roll as the driver by him every time)
  const e = staged('fix-get-by-race', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    theirs = e.team(e.other(h.team)),
    [rx, rz] = e.rim(h.team),
    l = Math.hypot(rx - h.x, rz - h.z) || 1,
    man = theirs[0],
    was = { x: man.x, z: man.z, vx: man.vx, vz: man.vz };
  try {
    Object.assign(man, {
      x: h.x + ((rx - h.x) / l) * 1.2,
      z: h.z + ((rz - h.z) / l) * 1.2,
      vx: 0,
      vz: 0,
    });
    const by = e.getByChance(h, man, [man], rx, rz),
      roll = e.moveBy(h, man),
      back = e.firstInFront(h, man, rx, rz, 0);
    assert.ok(back > 0, `standing in his way he gets back in front some: ${back}`);
    assert.ok(Math.abs(by - roll * (1 - back)) < 1e-9, 'the roll, then the race back');
    // (help's race to the same spot is the same function)
    const src = require('node:fs').readFileSync(
      path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
      'utf8',
    );
    assert.match(src, /most = Math\.max\(most, this\.firstInFront\(p, o, rx, rz, wait\)\);/);
  } finally {
    Object.assign(man, was);
  }
});

test('game 108: a man already nearer the rim than his takeoff spot is read going up where he is', () => {
  // (the read had a dunker 0.4 m from the rim go back out to 1.1 m and take off 0.9 s later;
  // his look in play shoots where he stands, the move starting that tick)
  const e = staged('fix-finish-near', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    a = Math.sign(rx) || 1,
    was = { x: h.x, z: h.z, vx: h.vx, vz: h.vz };
  try {
    // in front of the rim, nearer it than the takeoff a run puts him at
    Object.assign(h, { x: rx - a * 0.6, z: rz + 0.2, vx: a * 1.5, vz: 0 });
    const f = e.finishWay(h);
    if (f.move) {
      assert.deepEqual(f.from, [h.x, h.z], 'up from where he is');
      assert.ok(Math.abs(f.start) < 1e-9, `starting now: ${f.start}`);
    }
    // out on the floor he still runs in to his takeoff spot
    Object.assign(h, { x: rx - a * 4, z: rz, vx: a * 3, vz: 0 });
    const g = e.finishWay(h);
    assert.ok(Math.hypot(g.from[0] - rx, g.from[1] - rz) < 4 - 1, 'in to his takeoff');
    assert.ok(g.start > 0, 'later, once there');
  } finally {
    Object.assign(h, was);
  }
});

test('game 108: in the air a pass is read as for the man it was thrown to, however near another man stands', () => {
  // (lobs led a man running onto them: the defense took the man standing nearest where it comes
  // down, a big at the rim, as the one it was for, so the catcher's own man let him go and
  // another closed out; the passer's read has the man it is thrown to)
  const src = require('node:fs').readFileSync(
    path.resolve(__dirname, '../lib/dynasty/live/hoops-engine.ts'),
    'utf8',
  );
  const body = src.slice(
    src.indexOf('  passReadFor(p: Player)'),
    src.indexOf('  private thrownTo()'),
  );
  assert.match(
    body,
    /return this\.seesPass\(p\) \|\| this\.sawThrow\(p\) \? this\.thrownTo\(\) : null;/,
  );
  assert.doesNotMatch(body, /landSeen/, 'never by who is nearest where it comes down');
  const e = staged('fix-pass-read-first', holding);
  assert.ok(e);
  const s = e.st,
    b = s.ball,
    h = s.players[b.holder],
    mine = e.team(h.team).filter((o) => o !== h),
    [runner, stander] = mine,
    d = e.team(e.other(h.team))[0],
    keep = s.players.map((p) => ({ x: p.x, z: p.z, vx: p.vx, vz: p.vz })),
    ball = { ...b },
    st = { passer: s.passer, passTick: s.passTick, passShown: s.passShown, receiver: s.receiver };
  try {
    // the ball coming down at (6, 0) with a man of his standing right there; thrown to another
    // 4 m back running onto it
    Object.assign(stander, { x: 6, z: 0.3, vx: 0, vz: 0 });
    Object.assign(runner, { x: 2, z: 0, vx: 6, vz: 0 });
    for (const o of mine)
      if (o !== runner && o !== stander) Object.assign(o, { x: -8, z: 6, vx: 0, vz: 0 });
    Object.assign(d, { x: 4, z: -3, vx: 0, vz: 0 });
    Object.assign(b, { state: 'pass', landX: 6, landZ: 0, x: 3, y: 3, z: 0 });
    s.passer = h.slot;
    s.passTick = s.tick - 120;
    s.receiver = runner.slot;
    assert.equal(e.passReadFor(d)?.slot, runner.slot, 'read as the man it was thrown to');
  } finally {
    s.players.forEach((p, i) => Object.assign(p, keep[i]));
    Object.assign(b, ball);
    Object.assign(s, st);
  }
});

// ---- Game 110: a jump for a high pass off the standing takeoff, pass times on the throw's own
// meet, a catcher going up at a line kept inside it ----

test('game 110: a man going up for a pass over his hands is read leaving the floor on his standing jump, however he is running now', () => {
  // (the read had his running spring while he ran to his spot; he goes up from it stopped, so
  // 15% of his jumps read as getting there came up short)
  const e = staged('fix-goup-stand', holding);
  assert.ok(e);
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    d = e.team(e.other(e.st.players[e.st.ball.holder].team))[0],
    y = d.reach + 0.35,
    keep = { vx: d.vx, vz: d.vz, takeoff: d.takeoff };
  try {
    Object.assign(d, { vx: 0, vz: 0 });
    d.takeoff = B.takeoff(d);
    const still = e.goUpAt(d, y);
    Object.assign(d, { vx: d.top * 0.9, vz: 0 });
    d.takeoff = B.takeoff(d);
    assert.equal(e.goUpAt(d, y), still, 'the same jump read, running or not');
    assert.ok(still > 0, `his hands get to ${y}`);
  } finally {
    Object.assign(d, keep);
  }
  assert.match(liveSrc('hoops-engine.ts'), /STANDING\.takeoff = B\.standingTakeoff\(p\);/);
});

test('game 110: the time a pass takes from its start to the man is its windup and the throw’s own meet, from where it leaves the hands', () => {
  // (the read took the distance from the passer now and its line's time: bounce and dribble
  // passes read 0.2 s long, the throw going from where it leaves the hands and the man standing
  // for it coming up its line)
  const e = staged('fix-flyof-meet', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    to = mates(e, h)[0];
  for (const move of ['chest-pass', 'bounce-pass', 'overhead-pass']) {
    const w = e.windupOf(h, to, move),
      want = w + e.meetOf(h.x, h.z, to, move, h, w).air,
      got = e.flyOf(move, Math.hypot(to.x - h.x, to.z - h.z), to, h);
    assert.ok(Math.abs(got - want) < 1e-9, `${move}: ${got} against ${want}`);
  }
});

test('game 110: a man going up for a pass near a line comes to it no faster than his hang and his plant stop him inside it', () => {
  // (lobs to the corner: the catcher took off still running at the sideline, drifted over it in
  // the air and landed out, 9 turnovers in the game)
  const e = staged('fix-high-line', holding);
  assert.ok(e);
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    M = require(path.resolve(dir, 'live/hoops-move.js')),
    H = require(path.resolve(dir, 'live/hoops.js')),
    h = e.st.players[e.st.ball.holder],
    p = mates(e, h)[0],
    keep = { x: p.x, z: p.z, vx: p.vx, vz: p.vz };
  try {
    // (running along the floor, the spot 0.6 m in from the sideline: his run through it carries
    // no more than stops him inside the line from there, whichever way he was going)
    const side = H.COURT.h / 2;
    Object.assign(p, { x: 0, z: side - 3, vx: 6, vz: 0 });
    const r = AI.getRun(e, p, 4, side - 0.6, 0.5),
      most = B.carrySpeed(p, Math.max(0, 0.6 - p.radius - 0.1), M.highHang(p), M.FLOOR);
    assert.ok(
      Math.hypot(r[2], r[3]) <= most + 1e-9,
      `carries ${Math.hypot(r[2], r[3])} of ${most}`,
    );
  } finally {
    Object.assign(p, keep);
  }
  const mv = liveSrc('hoops-move.ts');
  assert.match(mv, /hang = f\.high === p\.slot \? highHang\(p\) : 0/);
  assert.match(
    liveSrc('hoops-engine.ts'),
    /s\.receiver >= 0 && s\.catchMove === 'catch-high' && b\.controller !== s\.receiver/,
  );
});

test('game 111: every read of a man running has his steering round the bodies in his way, the same function the play steers him with', () => {
  // (a defender sprinting back swerved and slowed for two men up the floor, as the play's
  // steering has him (body.ts avoid); the pass read's legs of him ran straight through them)
  const e = staged('fix-dodge-read', holding);
  assert.ok(e);
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    M = require(path.resolve(dir, 'live/hoops-move.js')),
    s = e.st,
    h = s.players[s.ball.holder],
    [p, o] = mates(e, h),
    keep = [p, o].map((m) => ({ ...m })),
    others = s.players.filter((m) => m !== p && m !== o),
    away = others.map((m) => ({ m, x: m.x, z: m.z, vx: m.vx, vz: m.vz }));
  try {
    // (nobody else near: the two of them alone in the open floor)
    for (const m of others) Object.assign(m, { x: -12, z: m.slot - 5, vx: 0, vz: 0 });
    const set = (oz) => {
      Object.assign(p, {
        x: 0,
        z: 0,
        y: 0,
        vx: 5,
        vz: 0,
        facing: 0,
        want: [5, 0],
        ask: [5, 0],
        toward: null,
      });
      Object.assign(o, { x: 2.6, z: oz, y: 0, vx: 0, vz: 0 });
      e.dodgeTick.fill(-1);
    };
    // the read, 0.6 s on, of him running to a spot 8 m on, with a man square in his way and
    // with the man well off his line
    set(0.15);
    const bent = [...B.runToStop(p, 8, 0, 0.6, 0)],
      t = B.timeTo(p, 8, 0, false);
    set(4);
    const straight = [...B.runToStop(p, 8, 0, 0.6, 0)],
      t0 = B.timeTo(p, 8, 0, false);
    assert.ok(Math.abs(straight[1]) < 1e-9, `nobody in the way: straight on (${straight})`);
    assert.ok(Math.abs(bent[1]) > 0.05, `a man in the way: round him (${bent})`);
    assert.ok(t > t0, `and it takes him longer (${t} against ${t0})`);
    // and the play, a tick at a time (the play's own steering)
    set(0.15);
    const f = e.floor;
    for (let i = 0; i < 36; i++) M.steer(f, p, 8, 0, p.top);
    assert.ok(Math.abs(p.z) > 0.05, `the play steers him round him too (${[p.x, p.z]})`);
    const miss = Math.hypot(p.x - bent[0], p.z - bent[1]);
    assert.ok(miss < 0.3, `the read ${bent.slice(0, 2)} against the play ${[p.x, p.z]}: ${miss}`);
  } finally {
    keep.forEach((k, i) => Object.assign([p, o][i], k));
    for (const a of away) Object.assign(a.m, { x: a.x, z: a.z, vx: a.vx, vz: a.vz });
    e.dodgeTick.fill(-1);
  }
});

test('game 111: a man stopping at a line brakes all of his speed at once, so going along it too he needs more room, and every read of his stop says so', () => {
  // (a lob catcher landed 0.6 m from the baseline going 3.2 m/s at it and 2.4 m/s along it, and
  // the reads that call him in (his steering's cap at the line, a rebounder's landing) gave his
  // plant all to the baseline: he slid over it holding the ball)
  const e = staged('fix-line-stop', holding);
  assert.ok(e);
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    M = require(path.resolve(dir, 'live/hoops-move.js')),
    H = require(path.resolve(dir, 'live/hoops.js')),
    p = e.st.players[e.st.ball.holder],
    keep = { ...p },
    base = H.COURT.w / 2;
  // (his legs asked to stop, a tick at a time, from going u at the baseline and w along it: how
  // far toward it he goes)
  const slide = (u, w) => {
    Object.assign(p, { x: 0, z: 0, y: 0, vx: u, vz: w, up: false, pushOff: 0 });
    for (let i = 0; i < 240 && Math.hypot(p.vx, p.vz) > 1e-6; i++) B.stride(p, 0, 0, null, M.FLOOR);
    return p.x;
  };
  try {
    // (within his top speed: past it his legs never have him going)
    for (const [d, w] of [
      [0.6, 2.4],
      [1, 0.4 * p.top],
      [0.4, 0],
    ]) {
      const u = B.lineSpeed(p, d, w, 0, M.FLOOR);
      if (w === 0) assert.ok(Math.abs(u - B.stopSpeed(p, d, M.FLOOR)) < 1e-9, 'straight at it');
      else assert.ok(u < B.stopSpeed(p, d, M.FLOOR) - 0.1, `along it at ${w}: less (${u})`);
      const went = slide(u, w);
      assert.ok(went <= d + 0.01 && went > d - 0.06, `from ${u} with ${w} along: ${went} of ${d}`);
      assert.ok(slide(u + 0.3, w) > d, `faster than that he goes past ${d}`);
      // (where he is, the line `d` past him: in at that speed, out past it)
      const x = base - p.radius - d;
      assert.equal(e.stopsIn(p, x, 0, u - 0.01, w), true, `stops in from ${u - 0.01}`);
      assert.equal(e.stopsIn(p, x, 0, u + 0.3, w), false, `not from ${u + 0.3}`);
    }
  } finally {
    for (const k of Object.keys(p)) if (!(k in keep)) delete p[k];
    Object.assign(p, keep);
  }
  assert.match(
    liveSrc('hoops-move.ts'),
    /mx = B\.lineSpeed\(p, Math\.max\(0, ex - Math\.abs\(x\)\), Math\.abs\(az\), hang, FLOOR\)/,
  );
});

test('game 111: a rebounder going up for it is read on his legs to the spot he takes it from until his feet leave the floor, and on from there at what he leaves it with', () => {
  // (a man still running at the baseline was read braking through his jump's first steps, as if
  // coasting, so his landing looked inside; the play has his legs carry him on at the spot until
  // he leaves the floor, and he drifted over the line in the air)
  const src = liveSrc('hoops-engine.ts');
  assert.match(
    src,
    /up = leave === undefined \? Infinity : Math\.round\(K\.timeAt\(def, leave, hang\)\)/,
  );
  assert.match(src, /r = B\.runToStop\(p, ix, iz, m \* TICK, 0\)/);
  assert.match(src, /return \[e\[0\] \+ vx \* air - p\.x, e\[1\] \+ vz \* air - p\.z, vx, vz\];/);
  assert.match(src, /const \[lx, lz, evx, evz\] = run\(landIn, end\);/);
  // (and the play: a move that lets the steering move him on the floor, his legs in the air
  // carrying nothing: body.ts stride)
  assert.match(liveSrc('hoops-body.ts'), /if \(b\.y <= OFF_FLOOR \/ f\.unit && !b\.up\) \{/);
});

test('game 111: a man off the ball goes to his spot at the pace that gets him there on time, never a halving step off it from one tick to the next', () => {
  // (a man going to his spot for the next pass jogged at one pace on a tick and a step slower on
  // the next, the solve stopping at a 64th of his top: the pass read held his course at the
  // first)
  const ai = liveSrc('hoops-ai.ts');
  assert.match(
    ai,
    /return loAt < Infinity && loAt > hiAt \? hi - \(\(hi - lo\) \* \(t - hiAt\)\) \/ \(loAt - hiAt\) : hi;/,
  );
  // (and a person's man, whom the stick sends round nobody, is read round nobody)
  assert.match(liveSrc('hoops-engine.ts'), /if \(!p \|\| p\.controlled\) return 0;/);
});

test('a make window is cut in slices once and kept: every share along and across it is the one slices cut afresh give', () => {
  const BL = require(path.resolve(dir, 'live/hoops-ball.js'));
  let looked = 0;
  for (let i = 0; i < BL.CELLS; i += 7)
    for (const [sl, mid, sw, aim] of [
      [0.02, 0, 0.015, 0],
      [0.08, 0.05, 0.06, -0.03],
      [0.3, -0.12, 0.25, 0.1],
    ]) {
      const r = BL.sharesAgain(i, sl, mid, sw, aim);
      if (!r) continue;
      looked++;
      assert.deepEqual(r.along, r.alongFresh, `cell ${i} along at ${sl}`);
      assert.deepEqual(r.across, r.acrossFresh, `cell ${i} across at ${sw}`);
    }
  assert.ok(looked > 100, `${looked} windows looked at`);
});

test("a read of a man's legs worked out once a tick for the same man, spot and floor is the one a fresh read gives, every time over a stretch of play", () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js'));
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('shared legs', {
      restart: 'inbound-side',
      at: { x: 8, z: 7.62 },
      clockRuns: false,
      calls,
    }),
  );
  const hits = B.SHARED.hits;
  B.SHARED.check = true;
  try {
    // (a kept read a fresh one doesn't give throws, body.ts mismatch)
    for (let n = 0; n < 900 && !e.result; n++) e.step([]);
  } finally {
    B.SHARED.check = false;
  }
  assert.ok(
    B.SHARED.hits - hits > 1000,
    `${B.SHARED.hits - hits} reads answered from what was kept`,
  );
});

test('game 114: a man off the ball settled at his spot is read starting off it once it drifts past where play has him settle, on the first look of his after it does', () => {
  const { e, h, m, sx } = laneStage('fix-settle-parts');
  for (const o of e.st.players) if (o !== h && o !== m) o.x = sx * 5;
  const them = e.team(e.other(h.team)),
    d = them.find((o) => {
      const x = AI.manOf(e, o);
      return x && x !== h && x !== m && AI.flightPlan(e, o);
    });
  assert.ok(d, 'a man off the ball');
  // (the spot off his man he keeps the one he takes again on his look, hoops-ai.ts offPick: his
  // spot goes only with his man)
  const own = AI.manOf(e, d),
    took = AI.offPick(e, d, own);
  [d.sag.back, d.sag.ball] = took.pick ?? took.kept;
  d.sag.man = own.slot;
  const windup = e.windupOf(h, m, 'chest-pass'),
    plan = AI.flightPlan(e, d),
    spot = (mx, mz) => AI.flightSpot(e, d, plan, mx, mz, h.x, h.z),
    [s0x, s0z] = spot(own.x, own.z),
    // (his man drifting so his spot goes slower than a spot that sets a man off, `QUIET`)
    [px, pz] = spot(own.x + 1, own.z),
    per = Math.hypot(px - s0x, pz - s0z),
    walk = (0.9 * AI.QUIET) / per,
    ux = (px - s0x) / per,
    uz = (pz - s0z) / per;
  assert.ok(per > 0.1, `his spot goes with his man: ${per}`);
  assert.ok(windup > 0.08, `a windup long enough for it: ${windup}`);
  // standing still a little behind his spot, inside where a still man stays settled
  const place = (go) => {
    Object.assign(own, { vx: go ? walk : 0, vz: 0, want: [go ? walk : 0, 0], toward: null });
    Object.assign(d, {
      x: s0x - ux * 0.29,
      z: s0z - uz * 0.29,
      vx: 0,
      vz: 0,
      want: [0, 0],
      toward: null,
      cutTo: null,
    });
    // (his next look two ticks on, inside the windup: he plans his run afresh then, hoops-move
    // planned, and holds the one he has till then)
    e.st.beat.last[d.slot] = e.st.tick - AI.readEvery(d) + 2;
    e.st.beat.by[d.slot] = false;
    e.forget();
    e.laneOf(h, m, 'chest-pass', null);
    const row = e.laneSeen.at(-1).men.find((x) => x[0] === d.slot);
    assert.ok(row, 'pictured');
    return Math.hypot(row[13] - d.x, row[14] - d.z);
  };
  // his spot staying put: settled through the windup, where he stands
  assert.ok(place(false) < 1e-6, 'he stays settled');
  // his spot drifting on past where he settles: he starts off it before the release
  const moved = place(true);
  assert.ok(moved > 0.003, `he starts off after his spot in the windup: ${moved} m`);
});

test("game 115: the pass read turns a man's hips as his legs do, toward what defend turns him to, at his own turn rate", () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js'));
  const e = staged('fix-hips-on', holding);
  assert.ok(e);
  const man = e.st.players[0],
    floor = { unit: 1, footing: 1 },
    as = (facing) => ({
      ...man,
      x: 0,
      z: 0,
      y: 0,
      vy: 0,
      vx: 0,
      vz: 0,
      facing,
      pushOff: 0,
      energy: 1,
      load: 1,
      toward: null,
      want: [0, 0],
    });
  // standing, turning to face the ball behind him: the play a tick at a time, the read at once
  for (const [from, goal] of [
    [0, Math.PI - 0.01],
    [-3.07, -0.03],
    [1, -1.2],
  ])
    for (const n of [3, 9, 24]) {
      const c = as(from);
      for (let i = 0; i < n; i++) B.stride(c, 0, 0, goal, floor);
      const r = as(from);
      B.hipsOn(r, from, goal, n / 60, 0, 0);
      assert.ok(
        Math.abs(Math.atan2(Math.sin(r.facing - c.facing), Math.cos(r.facing - c.facing))) < 1e-9,
        `from ${from} to ${goal} over ${n} ticks: read ${r.facing}, play ${c.facing}`,
      );
      assert.ok(Math.abs(r.turnIn - c.turnIn) < 1e-9, `turn left ${r.turnIn} ${c.turnIn}`);
    }
  // every body the pass read has of a man on his legs has its hips turned so, by the play's own
  // rule for facing or opening up to run (hoops-move runOrFace), the man off the ball facing as
  // offBall faces him (hoops-ai offFace)
  const read = liveSrc('hoops-engine.ts');
  assert.match(
    read,
    /b = bodyAs\(g\.b, r\[0\], r\[1\], r\[2\], r\[3\], into\);[\s\S]{0,400}?return hipsAt\(g, b, t, x, z, into\);/,
  );
  assert.match(read, /runOrFace\(b, g\.face\?\.\(t, b\.x, b\.z, sx, sz\) \?\? null, wx, wz\)/);
  // (asked as the play's steering asks him for the spot: its own aim at it)
  assert.match(
    read,
    /\? B\.aimTo\(b, sx, sz, b\.top, FLOOR\)\s*: B\.aimWith\(b, sx, sz, g\.svx, g\.svz, b\.top, FLOOR\);/,
  );
  assert.match(
    read,
    /AI\.offFace\(this, plan\.m, plan\.back, plan\.ball, x, z, c\[0\], c\[1\], qx, qz\)/,
  );
  assert.match(
    liveSrc('hoops-team-defense.ts'),
    /AI\.offFace\(e, mark, back, deny, d\.x, d\.z, mark\.x, mark\.z, ball\.x, ball\.z\)/,
  );
});

test("game 115: the man with the ball reads his own men's choices of the tick he decides on, so a man who picks his spot again as the throw starts is read going there", () => {
  // (a lob's catcher picked the block on the ball's side the tick the lob started, after holding
  // his run through a hand-off: the throw was read with him going to the other block)
  const e = staged('fix-mates-first', holding);
  assert.ok(e);
  const s = e.st,
    h = s.players[s.ball.holder],
    m = e.team(h.team).find((o) => o !== h),
    seen = [];
  // (the holder's read of his man as he decides: where the man is set to go)
  const AIm = require(path.resolve(dir, 'live/hoops-ai.js')),
    player = AIm.player;
  let toward = null;
  try {
    AIm.player = function (eng, p, busy) {
      if (p === m) {
        player.call(this, eng, p, busy);
        p.toward = [p.x - 3, p.z + 2, p.top];
        toward = p.toward;
        return;
      }
      if (p === h) seen.push(m.toward);
      return player.call(this, eng, p, busy);
    };
    e.step([]);
  } finally {
    AIm.player = player;
  }
  assert.ok(toward, 'his man decided');
  assert.ok(seen.length, 'the holder decided');
  assert.deepEqual(seen[0], toward, "the holder reads his man's choice of this tick");
});

test('game 115: a man running at another crossing his way goes behind him, the same side every tick, as each steers round the other', () => {
  // (a man sprinting up the floor, another jogging across his way ahead of him: bending off the
  // side the miss was on had them both stepping the same way, the miss crossing over and the
  // runner swinging from one side to the other, which no read of his run pictures)
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    MV = require(path.resolve(dir, 'live/hoops-move.js'));
  const { e } = laneStage('fix-cross-behind');
  const [p, q] = e.team(e.other(e.st.players[e.st.ball.holder].team));
  const set = (b, x, z, vx, vz, facing) =>
    Object.assign(b, {
      x,
      z,
      vx,
      vz,
      facing,
      move: 'run',
      cursor: 0,
      turnIn: 0,
      toward: null,
      want: [vx, vz],
      ask: [vx, vz],
    });
  set(p, 0, 0, -7, 0, Math.PI);
  // (the miss in front of the man going across: he crosses the runner's line before they meet)
  set(q, -6, -2.1, 0, 2.2, Math.PI / 2);
  const as = (o) => ({
    x: o.x,
    z: o.z,
    vx: o.vx,
    vz: o.vz,
    radius: o.radius,
    hold: false,
    felt: false,
  });
  const sides = [];
  let nearest = Infinity;
  for (let n = 0; n < 60; n++) {
    const op = [as(q)],
      oq = [as(p)];
    const [pwx, pwz] = B.aimTo(p, -14, 0, 7, MV.FLOOR);
    B.avoid(p, pwx, pwz, op, MV.FLOOR, 1);
    const pa = [B.AVOIDED[0], B.AVOIDED[1]],
      bends = B.AVOID_MEET[0] < Infinity && B.AVOID_MEET[1] < Infinity;
    const [qwx, qwz] = B.aimTo(q, -6, 6, 2.2, MV.FLOOR);
    B.avoid(q, qwx, qwz, oq, MV.FLOOR, 1);
    const qa = [B.AVOIDED[0], B.AVOIDED[1]];
    // (his bend round him off his straight way: which side)
    const turn = Math.atan2(pwx * pa[1] - pwz * pa[0], pwx * pa[0] + pwz * pa[1]);
    if (bends && Math.abs(turn) > 0.02) sides.push(Math.sign(turn));
    B.stride(p, pa[0], pa[1], null, MV.FLOOR);
    B.stride(q, qa[0], qa[1], null, MV.FLOOR);
    nearest = Math.min(nearest, Math.hypot(p.x - q.x, p.z - q.z));
  }
  assert.ok(sides.length, 'he steers round him');
  assert.ok(
    sides.every((s) => s === sides[0]),
    `the same side every tick: ${sides.join(' ')}`,
  );
  // behind him: the side he is coming from (the runner going down the floor, the man crossing
  // up it from below his line: a turn down), and round him in a few strides, not stepping with
  // him the length of the meeting
  assert.equal(sides[0], 1, 'behind the man crossing his line');
  assert.ok(sides.length < 10, `round him in ${sides.length} ticks`);
  assert.ok(nearest > p.radius + q.radius, `never into him: ${nearest}`);
  // (the side by the man's own way across, every steer, hoops-body avoid)
  assert.match(
    liveSrc('hoops-body.ts'),
    /behind = across > 0 \? -1 : 1,[\s\S]{0,500}?if \(Math\.abs\(across\) \* t > m \* past\) \{\s*const k = behind;/,
  );
});

test('game 118: a man getting back runs round his own man ahead of him, in play and in the read, never stalled behind him', () => {
  const { TICK } = require(path.resolve(dir, 'live/core.js'));
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    MV = require(path.resolve(dir, 'live/hoops-move.js'));
  const { e, h, m } = laneStage('fix-round-own');
  const s = e.st,
    d = e.team(e.other(h.team)).find((o) => AI.manOf(e, o) === m);
  assert.ok(d);
  // (his man running at the rim, he a stride behind him going faster: everybody else well off)
  const [rx, rz] = e.rim(m.team),
    l = Math.hypot(rx - m.x, rz - m.z),
    ux = (rx - m.x) / l,
    uz = (rz - m.z) / l;
  s.players.forEach((o, i) => {
    if (o !== d && o !== m) Object.assign(o, { x: -12 + i * 2.4, z: 7, vx: 0, vz: 0 });
  });
  Object.assign(m, { vx: ux * 4, vz: uz * 4, facing: Math.atan2(uz, ux) });
  // (a hair off the line behind him, nothing held from a bend before: which side he goes round
  // is the steering's own call, not rounding's)
  Object.assign(d, {
    x: m.x - ux * 0.9 - uz * 0.08,
    z: m.z - uz * 0.9 + ux * 0.08,
    vx: ux * 6,
    vz: uz * 6,
    facing: Math.atan2(uz, ux),
    cover: -1,
    mark: m.slot,
    into: -1,
    bendSlot: -1,
    bendSide: 0,
  });
  const [wx, wz] = [ux * 7, uz * 7],
    copy = () => ({ ...d });
  // (his steering a tick at a time, `push`'s own legs: holding his ground on him, as on him in
  // the half court, his closing on him cut to what stops him behind him)
  const held = copy();
  MV.push(e.floor, held, wx, wz, null, false, true);
  assert.equal(held.steered[7], m.slot, 'his closing cut by his man');
  // (getting back: round him like any other body, not stalled behind him)
  const round = copy();
  MV.ROUND_OWN.on = true;
  try {
    MV.push(e.floor, round, wx, wz, null, false, true);
  } finally {
    MV.ROUND_OWN.on = false;
  }
  assert.equal(held.steered[6], -1, 'held behind him: bent round nobody');
  assert.equal(round.steered[6], m.slot, 'bent round his man');
  // (off the line behind him, out to the side to get by him)
  const side = (q) => Math.abs(q.steered[2] * uz - q.steered[3] * ux);
  assert.ok(side(round) > side(held) + 1, `out to his side: ${side(round)} vs ${side(held)}`);
  // (the read of his run the same: round his man with him the one he gets back to)
  e.forget();
  s.tick++;
  B.SHARED.tick++;
  const tx = m.x + ux * 4,
    tz = m.z + uz * 4,
    at = (round) => {
      B.DODGE.roundOwn = round;
      try {
        return [...B.runToStop(d, tx, tz, 30 * TICK, 0)];
      } finally {
        B.DODGE.roundOwn = -1;
      }
    },
    stalled = at(-1),
    past = at(m.slot);
  // (off his line, the side the play's steering takes him round, `round`)
  const off = (p) => (p[0] - d.x) * -uz + (p[1] - d.z) * ux,
    way = Math.sign(round.steered[2] * -uz + round.steered[3] * ux);
  assert.ok(way !== 0);
  assert.ok(
    off(past) * way > Math.abs(off(stalled)) + 0.05,
    `read round him the play's way (${way}): ${off(past)} vs ${off(stalled)} held`,
  );
  // (and the run the play plans getting back, hoops-move planned: the read's own run round him,
  // tick for tick)
  const planned = copy();
  planned.run = null;
  MV.ROUND_OWN.on = true;
  try {
    MV.steer({ ...e.floor, beat: { [d.slot]: true } }, planned, tx, tz, planned.top);
  } finally {
    MV.ROUND_OWN.on = false;
  }
  B.DODGE.roundOwn = m.slot;
  try {
    const r = B.runToStop(d, tx, tz, TICK, 0);
    assert.ok(Math.abs(planned.x - r[0]) < 1e-9 && Math.abs(planned.z - r[1]) < 1e-9);
  } finally {
    B.DODGE.roundOwn = -1;
  }
  assert.match(
    liveSrc('hoops-team-defense.ts'),
    /if \(mode === 'back'\) ROUND_OWN\.on = true;\s*try \{/,
  );
  assert.match(
    liveSrc('hoops-engine.ts'),
    /add\(t, \(\) => front, under, want === STOP \? 'stop' : 'back', want === STOP \? -1 : want\);/,
  );
});

test("game 118: a man's steering keeps to the side it took round a body while they still meet, never flipping sides tick to tick near head on; a read never changes it", () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js'));
  const { e, h } = laneStage('fix-bend-side');
  const d = e.team(e.other(h.team))[0],
    f = { unit: 1, footing: 1 },
    body = (z) => [
      { x: d.x + 3, z: d.z + z, vx: 0, vz: 0, radius: 0.3, hold: false, felt: false, slot: 7 },
    ];
  Object.assign(d, { vx: 5, vz: 0, facing: 0, bendSlot: -1, bendSide: 0 });
  B.avoid(d, 6, 0, body(0.05), f, 1);
  const side = d.bendSide;
  assert.equal(d.bendSlot, 7);
  assert.ok(side !== 0);
  const first = B.AVOIDED[1];
  // (the miss swung over to his other side: he keeps the side he took)
  B.avoid(d, 6, 0, body(-0.05), f, 1);
  assert.equal(d.bendSide, side, 'the same side round him');
  assert.ok(Math.sign(B.AVOIDED[1]) === Math.sign(first), 'bent the same way');
  // (with nothing held, the swung miss takes him the other way)
  Object.assign(d, { bendSlot: -1, bendSide: 0 });
  B.avoid(d, 6, 0, body(-0.05), f, 1);
  assert.equal(d.bendSide, -side, 'nothing held: the other side');
  assert.match(liveSrc('hoops-body.ts'), /b\.bendSlot = obs;\s*b\.bendSide = obd;/);
  // (a read carries its own side from leg to leg and check to check, as the play does from tick
  // to tick: each plan leg records it, and the body a later check starts from holds it)
  const src = liveSrc('hoops-body.ts');
  assert.match(src, /b\.bendSlot = READ_BEND\[0\];\s*b\.bendSide = READ_BEND\[1\];/);
  assert.match(src, /plan\[o \+ 24\] = READ_BEND\[0\];\s*plan\[o \+ 25\] = READ_BEND\[1\];/);
  assert.match(
    liveSrc('hoops-engine.ts'),
    /b\.bendSlot = B\.RUN_BEND\[0\];\s*b\.bendSide = B\.RUN_BEND\[1\];/,
  );
});

test("game 118: in transition the pass read asks at every check of the windup who stops the ball, on each man's read legs, as defend asks every tick", () => {
  const eng = liveSrc('hoops-engine.ts');
  assert.match(
    eng,
    /if \(inHands && stopCand\(d\) && stopperAt\(t\) === d\) return \(\(backHeld = null\), STOP\);/,
  );
  assert.match(
    eng,
    /if \(!ownOnBall \|\| !AI\.back\(this, legsOn\(ownOnBall\)\.bodyAt\(t\), h\)\)/,
  );
  assert.match(eng, /const tt = B\.timeTo\(b, fx, fz\);/);
  assert.match(
    eng,
    /for \(; next < at\.length && at\[next\] < end - 1e-9; next\+\+\) check\(at\[next\]\);/,
  );
  // (the play's own call: the stopper soonest in front of the ball of those back, unless the
  // ball's own man is back)
  const ai = liveSrc('hoops-ai.ts');
  assert.match(ai, /if \(own && back\(e, own, h\)\) return null;/);
  assert.match(ai, /if \(d === own \|\| d\.cover >= 0 \|\| !back\(e, d, h\)\) continue;/);
});

test("game 118: the book keeps each man's steering every tick and each read leg's spot and start", () => {
  const MV = require(path.resolve(dir, 'live/hoops-move.js'));
  const { e, h } = laneStage('fix-book-steer');
  const d = e.team(e.other(h.team))[0];
  MV.push(e.floor, d, 3, 0);
  assert.equal(d.steered.length, 8);
  // (on the run he planned: the run he asked for is the run his legs went, hoops-move onRun)
  assert.ok(d.run, 'a planned run');
  assert.equal(d.steered[0], d.vx);
  assert.equal(d.steered[1], d.vz);
  assert.match(
    liveSrc('hoops-engine.ts'),
    /seenNow\.pics\.push\(\[d0\.slot, -3, \.\.\.starts\]\);/,
  );
  assert.match(
    require('node:fs').readFileSync(path.join(__dirname, 'live-hoops-book.cjs'), 'utf8'),
    /p\.steered \? p\.steered\.map/,
  );
});

test('game 120: a man running down the middle of the floor is on neither side of it: a hair of drift across the line never sends the man on him to the help side', () => {
  const { e, h } = laneStage('fix-middle');
  const m = e.team(h.team).find((o) => o !== h && !AI.shooter(o));
  if (!m) return;
  const d = e.team(e.other(h.team))[0];
  Object.assign(h, { x: -11, z: 6.5 });
  const pick = (z) => {
    Object.assign(m, { x: -3, z });
    return AI.offPick(e, d, m, 'standard', {
      h,
      ball: { x: h.x, z: h.z },
      sag: { man: m.slot, back: 1, ball: 1.2 },
    }).pick;
  };
  assert.deepEqual(pick(0.05), pick(-0.05), 'the same spot either side of the line');
  assert.deepEqual(pick(0.05), pick(0), 'on it too');
  // (well over on the other side from the ball: the help side's depth)
  const far = pick(-4),
    near = pick(4);
  assert.ok(far[0] > near[0], `deeper on the help side: ${far} vs ${near}`);
  assert.match(liveSrc('hoops-ai.ts'), /return Math\.abs\(c\) < MIDDLE \? 0 : Math\.sign\(c\);/);
});

test('game 120: a pass read turns the passer the way the throw turns him in play, at the man as it starts, a near about-face too', () => {
  const e = staged('fix-release-aim', holding);
  assert.ok(e);
  const h = e.st.players[e.st.ball.holder],
    was = [h.x, h.z, h.facing];
  try {
    Object.assign(h, { x: 0, z: 0, facing: 0 });
    // (the spot just one side of right behind him, the man just the other side: the throw's
    // aim at the man turns him his way)
    const spot = Math.atan2(0.3, -5),
      man = Math.atan2(-0.3, -5),
      byMan = e.releaseAt(h, -5, 0.3, 0.1, [0.6, 0], 'chest-pass', 0, 0, man),
      bySpot = e.releaseAt(h, -5, 0.3, 0.1, [0.6, 0], 'chest-pass', 0, 0, spot);
    assert.ok(byMan[1] < 0 && bySpot[1] > 0, `turned the man's way: ${byMan} vs ${bySpot}`);
  } finally {
    [h.x, h.z, h.facing] = was;
  }
  const eng = liveSrc('hoops-engine.ts');
  assert.match(eng, /face = by\.facing \+ K\.clamp\(K\.wrap\(aim - by\.facing\), -most, most\),/);
  assert.match(eng, /bz,\s*K\.heading\(to\.x - from\.x, to\.z - from\.z\),\s*to,\s*\),/);
  const pass = eng.slice(eng.indexOf('  pass(p: Player,'), eng.indexOf('  handOff(p: Player,'));
  assert.match(pass, /aim = K\.heading\(to\.x - p\.x, to\.z - p\.z\)/);
  assert.match(pass, /\{\s*aim,\s*from: this\.doneAt\(p, move\)/);
});

test('game 120: a close-out read takes his cushion again on each of his beats, off the man where the read has him then, as the play does', () => {
  const eng = liveSrc('hoops-engine.ts');
  assert.match(eng, /const pickAt = \(bt: number\) => \{\s*const \[mx, mz\] = whereAt\(to, bt\);/);
  assert.match(eng, /for \(let bt = beat; bt <= end \+ 1e-9; bt \+= every\) \{/);
  // (the play's: off the man where he is on the beat, `cushionOf`)
  assert.match(
    liveSrc('hoops-ai.ts'),
    /pick: armOff\(p, m, e\.isThree\(m\) && !shooter\(m\) \? CUSHIONS\[CUSHIONS\.length - 1\] : 0\),/,
  );
});

test('game 120: a man steering in front of a body he meets goes over behind him only once the man is going well across his way, never flipping between the two rules on a hair', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js'));
  const { e, h } = laneStage('fix-bend-switch');
  const d = e.team(e.other(h.team))[0],
    f = { unit: 1, footing: 1 },
    // (a man ahead going across his way by a little more than the miss: past it, not twice it)
    body = [
      { x: d.x + 3, z: d.z + 0.1, vx: 0, vz: -0.5, radius: 0.3, hold: false, felt: false, slot: 7 },
    ];
  Object.assign(d, { vx: 5, vz: 0, facing: 0, bendSlot: -1, bendSide: 0 });
  B.avoid(d, 6, 0, body, f, 1);
  const behind = d.bendSide;
  assert.equal(d.bendSlot, 7);
  assert.ok(behind !== 0);
  // (in front of him the tick before: he keeps it)
  Object.assign(d, { bendSlot: 7, bendSide: -behind });
  B.avoid(d, 6, 0, body, f, 1);
  assert.equal(d.bendSide, -behind, 'the side he held');
  assert.match(
    liveSrc('hoops-body.ts'),
    /past = held && b\.bendSide !== behind \? CROSS_SWITCH : 1;/,
  );
});

test('game 128: a read of a copy of a man shares the read of the man himself on the same tick, and a copy that differs in anything his legs read never does', () => {
  // (every read makes copies of a man where his legs have him: they read as him, by his ratings,
  // body.ts legsKey; the count of the functions found them read afresh, copy by copy)
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('shared copies', {
      restart: 'inbound-side',
      at: { x: 8, z: 7.62 },
      clockRuns: false,
      calls,
    }),
  );
  for (let n = 0; n < 30; n++) e.step([]);
  const m = e.st.players.find((p) => p.team !== e.st.possession);
  const t0 = B.timeTo(m, m.x + 3, m.z + 2),
    hits = B.SHARED.hits,
    t1 = B.timeTo({ ...m }, m.x + 3, m.z + 2);
  assert.equal(t1, t0, 'the same answer');
  assert.equal(B.SHARED.hits - hits, 1, 'answered from what was kept for him');
  // (a step on, a tick tired, or meaning to meet another man: read afresh)
  for (const changed of [
    { x: m.x + 0.1 },
    { energy: m.energy * 0.9 },
    { into: m.slot === 0 ? 1 : 0 },
  ]) {
    const h = B.SHARED.hits;
    B.timeTo({ ...m, ...changed }, m.x + 3, m.z + 2);
    assert.equal(B.SHARED.hits - h, 0, `read afresh with ${JSON.stringify(changed)}`);
  }
  // (another man of the same spot and going: read afresh, his ratings his own)
  const o = e.st.players.find((p) => p !== m && p.team === m.team),
    h2 = B.SHARED.hits;
  B.timeTo({ ...o, x: m.x, z: m.z, vx: m.vx, vz: m.vz, facing: m.facing }, m.x + 3, m.z + 2);
  assert.equal(B.SHARED.hits - h2, 0, 'another man is never him');
});

test("game 128: a teammate's choice that leaves everything as it was keeps the tick's reads for the man with the ball, one that changes anything drops them", () => {
  // (engine think: the reads kept before the man with the ball decides are of the floor as it is;
  // a choice made afresh to the same thing, a record of his copied and the same again, changes
  // none of it, `sameValue`)
  assert.ok(HE.sameValue({ do: 'spot', at: [1, 2], n: 3 }, { do: 'spot', at: [1, 2], n: 3 }));
  assert.ok(HE.sameValue([4, 5, 0.5], [4, 5, 0.5]));
  assert.ok(HE.sameValue(null, null));
  assert.ok(!HE.sameValue({ do: 'spot', at: [1, 2] }, { do: 'spot', at: [1, 2.01] }));
  assert.ok(!HE.sameValue({ do: 'spot' }, { do: 'spot', at: 1 }));
  assert.ok(!HE.sameValue({ do: 'spot', at: 1 }, { do: 'spot' }));
  assert.ok(!HE.sameValue([1, 2], [1, 2, 3]));
  assert.ok(!HE.sameValue(0, -0));
  assert.ok(!HE.sameValue(null, { do: 'spot' }));
  assert.match(
    liveSrc('hoops-engine.ts'),
    /if \(!any && !sameValue\(me\[k\], changed\[k\]\)\) any = true;\s*me\[k\] = changed\[k\];[\s\S]{0,400}?if \(any\) this\.forget\(\);/,
  );
});

test("a person's push is his own: on while he runs it at his rim, off once he pulls up, and never a read of his look", () => {
  const K = require(path.resolve(dir, 'live/hoops-run.js')),
    H = require(path.resolve(dir, 'live/hoops.js'));
  const e = staged('fix-person-push', holding);
  assert.ok(e, 'a man with the ball in the front court');
  const s = e.st,
    h = s.players[s.ball.controller],
    [rx, rz] = e.rim(h.team),
    run = H.HOOPS_MOVES.run.cycleSpeed;
  s.pads.push(K.pad(h.team, h.slot, h.slot));
  h.controlled = true;
  const { newOffensePlan } = require(path.resolve(dir, 'live/hoops-team-offense.js'));
  s.poss.offense = newOffensePlan(h.team, s.poss.set, s.tick, true);
  // (the team's read of the push: what it would ask of every man's look, `breakWorth`)
  const tripRead = e.tripRead;
  let read = 0;
  e.tripRead = function (...a) {
    read++;
    return tripRead.apply(this, a);
  };
  const on = (v) => {
    const d = K.len(rx - h.x, rz - h.z);
    Object.assign(h, { vx: ((rx - h.x) / d) * v, vz: ((rz - h.z) / d) * v });
    Object.assign(s.poss, { early: true, push: !v, front: s.tick });
    s.beat.by[h.slot] = true;
    AI.team(e);
  };
  try {
    on(run + 0.5);
    assert.equal(s.poss.push, true, 'running it at the rim, he is pushing it');
    assert.equal(s.poss.early, true, 'the push goes on');
    on(1);
    assert.equal(s.poss.push, false, 'pulled up, he has given the push up');
    assert.equal(s.poss.early, false, 'the half court starts');
    assert.equal(read, 0, "nobody's look is read for a person's push");
  } finally {
    e.tripRead = tripRead;
  }
});

test('ball physics, Nov 29: the arena draws the basket the ball meets, and what holds it up is something the ball bounces off', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    B = H.BASKET,
    END = H.COURT.w / 2;
  // (the engine's ring and glass are the contract's: one set of numbers, the arena's too)
  assert.equal(HB.RIM_R, B.rim);
  assert.equal(HB.BOARD_GAP, B.gap);
  assert.equal(HB.BOARD_HALF, B.glassHalf);
  const arena = require('node:fs').readFileSync(
    path.resolve(__dirname, '../components/dynasty/campus/arena.ts'),
    'utf8',
  );
  assert.match(
    arena,
    /rim\.position\.set\(dir \* HOOP_X, RIM_HEIGHT, 0\)/,
    'the ring drawn at the rim',
  );
  assert.match(arena, /TorusGeometry\(K\.rim, K\.tube/, 'the ring drawn its own size');
  assert.match(
    arena,
    /bb\.position\.set\(dir \* \(HOOP_X \+ K\.gap \+ K\.glassT \/ 2\), \(K\.glassLow \+ K\.glassHigh\) \/ 2, 0\)/,
    'the glass drawn where the ball meets it',
  );
  // dropped onto the arm out of the back of the glass: it comes off the top of it, out
  const back = H.HOOP_X + B.gap + B.glassT,
    arm = HB.fly([back + B.armLen / 2, B.armY + 1, 0], [0, 0, 0]),
    armTop = B.armY + B.armHalf + HB.BALL_R;
  let low = Infinity;
  for (let i = 1; i * 3 < arm.path.length && i < 60; i++) low = Math.min(low, arm.path[i * 3 + 1]);
  assert.ok(low > armTop - 0.02, `it never falls through the arm (${low} against ${armTop})`);
  assert.ok(arm.m.dead >= 0, 'off the arm is out of bounds');
  // onto the padded base behind the end line: off it too, out
  const base = HB.fly([END + (B.baseFrom + B.baseTo) / 2, 3, 0], [0, 0, 0]);
  let lowBase = Infinity;
  for (let i = 1; i * 3 < base.path.length && i < 60; i++)
    lowBase = Math.min(lowBase, base.path[i * 3 + 1]);
  assert.ok(lowBase > B.baseHigh + HB.BALL_R - 0.02, `it lands on the base (${lowBase})`);
  assert.ok(base.m.dead >= 0, 'off the base is out of bounds');
});

test('ball physics, Nov 29: a pass is thrown as hard as its length asks, a short one with touch, a long one with his arm', () => {
  const e = staged('fix-pass-touch', holding);
  assert.ok(e, 'a man with the ball in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    o = mates(e, h)[0],
    speed = (l) => {
      const t = e.airOf('chest-pass', l, o, h),
        from = [0, 1.3, 0],
        v = HE.throwVel(h, 'chest-pass', from, [l, 1.3, 0], t);
      return Math.hypot(...v);
    };
  const short = speed(3),
    long = speed(12);
  assert.ok(short < 8, `a 3 m pass goes with touch (${short.toFixed(2)} m/s)`);
  assert.ok(long > short + 3, `a 12 m pass goes far harder (${long.toFixed(2)} m/s)`);
});

test("ball physics, Nov 29: out of bounds the ball meets the scorer's table, the stands' wall and the crowd, never flies on out of the arena", () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    HB = require(path.resolve(dir, 'live/hoops-ball.js')),
    C = H.COURTSIDE,
    ST = C.stands,
    SIDE = H.COURT.h / 2;
  const farthest = (path, k) => {
    let most = 0;
    for (let i = 0; i * 3 < path.length; i++) most = Math.max(most, Math.abs(path[i * 3 + k]));
    return most;
  };
  // hard along the floor over the sideline at the table: off it, back toward the court
  const table = HB.fly([0, 0.4, -SIDE + 0.5], [0, 0, -10]);
  assert.ok(table.m.off >= 0, 'it hits the table');
  assert.ok(farthest(table.path, 2) < SIDE + C.table.out0 + 0.01, 'it never goes through it');
  // rolled hard over the end line: the stands' wall stops it
  const wall = HB.fly([H.COURT.w / 2 - 1, HB.BALL_R, 3], [9, 0, 0]);
  assert.ok(wall.m.off >= 0, 'it hits the wall');
  assert.ok(farthest(wall.path, 0) < ST.hx + ST.r, 'it never goes through the wall');
  // up over the far sideline: the crowd has it, at rest in the stands
  const crowd = HB.fly([0, 2, SIDE - 0.5], [0, 4, 9]);
  assert.ok(crowd.m.off >= 0, 'it goes into the crowd');
  assert.ok(farthest(crowd.path, 2) < ST.hz + ST.r + 3, 'caught in the first rows');
  assert.ok(crowd.path.length / 3 < HB.LONGEST, 'it comes to rest there');
});

test("ball physics, Nov 29: a loose ball that hits the scorer's table is out that moment, before it ever comes down", () => {
  const e = staged('fix-table-out', holding);
  assert.ok(e, 'a man with the ball in the front court');
  const s = e.st,
    SIDE = Hh2().COURT.h / 2,
    b = s.ball;
  Object.assign(b, { x: 0, y: 0.75, z: -SIDE + 0.3 });
  e.loose([0, 0, -10]);
  assert.ok(s.off > s.tick, 'its flight meets the table');
  const seen = [];
  let at = -1;
  for (let n = 0; n < 60 && s.phase === 'live'; n++) {
    e.step([]);
    seen.push(...e.events);
    if (at < 0 && seen.some((v) => v.t === 'out')) at = s.tick;
  }
  const out = seen.find((v) => v.t === 'out');
  assert.ok(out, 'the ball is out');
  assert.equal(out.how, 'loose');
  assert.ok(at <= s.off, `out the tick it hits the table (${at} against ${s.off})`);
});

test('planned runs, Nov 29: a man plans his run on his look and his legs run that plan until his next, never aimed again between; a new spot waits for his look, bodies knocking him off it plan him again', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js')),
    M = require(path.resolve(dir, 'live/hoops-move.js')),
    { TICK } = require(path.resolve(dir, 'live/core.js'));
  const e = staged('fix-planned-run', holding);
  assert.ok(e, 'a man with the ball in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    p = mates(e, h).find((o) => !o.controlled && o.y <= 0.05),
    t0 = s.tick,
    floor = (k, look) => ({ ...e.floor, now: t0 + k, beat: look ? { [p.slot]: true } : {} }),
    to = [p.x * 0.5, p.z * 0.5 + 1],
    other = [p.x * 0.5 + 2, p.z * 0.5 - 2];
  Object.assign(p, { vx: 1.5, vz: -0.5, aim: null, pushOff: 0, run: null });
  M.steer(floor(0, true), p, to[0], to[1], p.top);
  const r = p.run;
  assert.ok(r, 'a plan on his look');
  assert.equal(r.t0, t0);
  // (where his own course read has him on it, before his legs run it: read and play the same)
  const read = [];
  for (let k = 1; k <= 6; k++) read.push([...B.goneTo(p, k * TICK)]);
  for (let k = 1; k <= 6; k++) {
    // (a new spot asked between his looks: his legs stay on his plan)
    M.steer(floor(k, false), p, other[0], other[1], p.top);
    assert.equal(p.run, r, `the same plan ${k} ticks on`);
    const at = B.plannedAt(r, (k + 1) * TICK);
    assert.equal(p.x, at[0]);
    assert.equal(p.z, at[1]);
    assert.deepEqual(p.toward, [r.x, r.z, r.want], 'on to the spot he planned');
    // (the read of his course taken on his look is where his legs have him)
    assert.ok(Math.abs(read[k - 1][0] - p.x) < 1e-9, `read ${read[k - 1][0]}, legs ${p.x}`);
    assert.ok(Math.abs(read[k - 1][1] - p.z) < 1e-9, `read ${read[k - 1][1]}, legs ${p.z}`);
  }
  // on his next look the new spot
  M.steer(floor(7, true), p, other[0], other[1], p.top);
  const r2 = p.run;
  assert.notEqual(r2, r, 'planned again on his look');
  assert.equal(r2.x, other[0]);
  assert.equal(r2.z, other[1]);
  // a body knocks him off it: planned again from where it left him, look or none
  p.x += 0.2;
  M.steer(floor(8, false), p, other[0], other[1], p.top);
  assert.notEqual(p.run, r2, 'off his plan, planned afresh');
  assert.equal(p.run.t0, t0 + 8);
  // the person's own man is the stick's a tick at a time, never a plan
  p.controlled = true;
  M.steer(floor(9, true), p, to[0], to[1], p.top);
  assert.equal(p.run, null);
  p.controlled = false;
  // onto a spot on the move: his legs run the plan in its frame between looks
  const vx = 1,
    vz = 0.5;
  M.chase(floor(10, true), p, to[0], to[1], vx, vz, p.top);
  const r3 = p.run;
  assert.equal(r3.kind, 1);
  for (let k = 11; k <= 14; k++) {
    M.chase(floor(k, false), p, other[0], other[1], 0, 0, p.top);
    const at = B.plannedAt(r3, (k - 9) * TICK);
    assert.equal(p.run, r3);
    assert.equal(p.x, at[0]);
    assert.equal(p.z, at[1]);
  }
});

test('planned runs, Nov 29: a man on his plan sees a man step into it as far on as his steering looks, and plans round him then; the man on the ball plans again as his man changes his going', () => {
  const M = require(path.resolve(dir, 'live/hoops-move.js'));
  const e = staged('fix-planned-meets', holding);
  assert.ok(e, 'a man with the ball in the front court');
  const s = e.st,
    h = s.players[s.ball.holder],
    [p, q] = mates(e, h).filter((o) => !o.controlled && o.y <= 0.05),
    t0 = s.tick,
    floor = (k, look, men) => ({
      ...e.floor,
      players: men,
      now: t0 + k,
      beat: look ? { [p.slot]: true } : {},
    }),
    put = (o, x, z, vx, vz) =>
      Object.assign(o, {
        x,
        z,
        vx,
        vz,
        want: [vx, vz],
        aim: null,
        pushOff: 0,
        run: null,
        front: undefined,
      });
  // running at a spot 8 m on, the man beside his way standing off it
  put(p, 0, 0, 5, 0);
  put(q, 3, 2, 0, 0);
  M.steer(floor(0, true, [p, q]), p, 8, 0, p.top);
  const r = p.run;
  assert.ok(r, 'a plan on his look');
  M.steer(floor(1, false, [p, q]), p, 8, 0, p.top);
  assert.equal(p.run, r, 'nobody in his way: on his plan');
  // the man steps into his way 2.5 m on, coming across it: a meeting half a second off, seen now
  Object.assign(q, { x: p.x + 2.5, z: 0.6, vx: 0, vz: -1.2, want: [0, -1.2] });
  M.steer(floor(2, false, [p, q]), p, 8, 0, p.top);
  assert.notEqual(p.run, r, 'planned again round the man stepping into his way');
  assert.equal(p.run.t0, t0 + 2);
  // the man on the ball going with a spot off his man: the same plan while his man goes on as he
  // went, another as his man changes his going
  put(p, 0, 0, 1, 0);
  p.front = { on: h.slot, won: true };
  M.chase(floor(3, true, [p]), p, 1, 0, 1, 0, p.top);
  const r2 = p.run;
  assert.equal(r2.kind, 1);
  M.chase(floor(4, false, [p]), p, 1 + 1 / 60, 0, 1.2, 0, p.top);
  assert.equal(p.run, r2, 'his man going on much as he went: on his plan');
  M.chase(floor(5, false, [p]), p, 1 + 2 / 60, 0, 2, 0.4, p.top);
  assert.notEqual(p.run, r2, 'his man changing his going: planned again');
  // (off the ball nobody plans again for it: his look waits)
  const r3 = p.run;
  p.front = undefined;
  M.chase(floor(6, false, [p]), p, 1.2, 0, 0, 0, p.top);
  assert.equal(p.run, r3, 'off the ball: on his plan till his look');
  p.front = undefined;
});

test('planned runs, Nov 29: in play every man on the floor plans his run again only on his own look, once he is off it, with a body coming into his way, or on the ball as his man changes his going', () => {
  const B = require(path.resolve(dir, 'live/hoops-body.js'));
  const e = staged('fix-planned-play', holding);
  assert.ok(e, 'a man with the ball in the front court');
  const s = e.st;
  let followed = 0,
    looked = 0,
    met = 0;
  for (let n = 0; n < 400 && s.phase === 'live' && !e.result; n++) {
    const before = s.players.map((p) => [p.run ?? null, p.run ? B.runSince(p) : -1]),
      at = s.players.map((p) => [p.x, p.z, p.vx, p.vz, p.radius]),
      onBall = s.players.map((p) => !!p.front);
    e.step([]);
    for (const p of s.players) {
      const [was, on] = before[p.slot],
        r = p.run;
      if (!r || r.last !== s.tick) continue;
      if (r === was) {
        followed++;
        continue;
      }
      // (a new plan this tick from a man who was on his last one: on his look; on the ball, his
      // man's going changed; or with a body that could come into his way within the second his
      // steering looks ahead, both going as fast as they go, hoops-move meets)
      if (was && on >= 0 && was.last === s.tick - 1) {
        if (s.beat.by[p.slot]) looked++;
        else if (!onBall[p.slot] && !p.front) {
          const [x, z, vx, vz, pr] = at[p.slot],
            // (a body he could meet within the second, he as fast as his top, `p.top`)
            near = at.some(
              ([ox, oz, ovx, ovz, or], i) =>
                i !== p.slot &&
                Math.hypot(ox - x, oz - z) <
                  pr + or + Math.max(Math.hypot(vx, vz), p.top) + Math.hypot(ovx, ovz) + 0.5,
            );
          assert.ok(near, `slot ${p.slot} re-planned off his look at tick ${s.tick}, nobody near`);
          met++;
        }
      }
    }
  }
  assert.ok(met < looked, `plans off a meeting (${met}) fewer than on looks (${looked})`);
  assert.ok(followed > looked, `legs on their plan (${followed}) more than plans (${looked})`);
});
