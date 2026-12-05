// The NCAA men's rules the basketball engine and the game runner play by (docs/GAME_RULES.md, the
// live basketball engine): each rule held by a check on the engine's own code, staged from a
// half-court stretch where the floor matters.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  G = require(path.resolve(dir, 'live/hoops-game.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  H = require(path.resolve(dir, 'live/hoops.js')),
  HB = require(path.resolve(dir, 'live/hoops-ball.js')),
  HM = require(path.resolve(dir, 'live/hoops-move.js')),
  AI = require(path.resolve(dir, 'live/hoops-ai.js'));

const HZ = 60,
  BASE = H.COURT.w / 2,
  SIDE = H.COURT.h / 2,
  FT = 0.3048;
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
const floors = new Map();
/** An engine on a half-court stretch run on until `ready` holds (staged once, copied per check). */
function staged(ready, most = 3000) {
  let had = floors.get(ready);
  if (!had)
    for (let i = 0; i < 6 && !had; i++) {
      const e = new HE.HoopsLive(),
        from = stretch('rules-' + ready.name + (i || ''));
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
const holding = (e) => {
  const s = e.st,
    h = s.ball.holder >= 0 ? s.players[s.ball.holder] : null;
  return !!h && live(e) && e.inFront(h.team, h.x);
};
/** A spot in a team's court terms (out from the baseline it attacks) in court coordinates. */
const at = (e, team, x, z) => e.court(team, x, z);
/** Everyone but these moved far from the play, in the back court corners. */
const clear = (e, keep) => {
  let k = 0;
  for (const p of e.st.players)
    if (!keep.includes(p)) {
      p.x = (k % 2 ? 1 : -1) * 0.5;
      p.z = (k < 5 ? -1 : 1) * (SIDE - 0.5 - (k % 5) * 0.4);
      p.vx = p.vz = 0;
      k++;
    }
};

test('rules: the shot clock resets to 20 on a front-court throw-in after a change of possession, 30 from the back court', () => {
  const e = staged(holding);
  assert.ok(e);
  const s = e.st,
    o = e.other(s.possession);
  s.shotClock = 12 * HZ;
  s.next = { restart: 'inbound-side', ball: o, at: { x: 28 * FT, z: SIDE } };
  e.finish();
  assert.equal(e.result.after.shotClock, 20, 'thrown in from its front court');
  const f = staged(holding);
  f.st.shotClock = 12 * HZ;
  f.st.next = { restart: 'inbound-side', ball: o, at: { x: BASE + 3, z: SIDE } };
  f.finish();
  assert.equal(f.result.after.shotClock, 30, 'thrown in from its back court');
});

test('rules: a try off the ring the shooting team keeps resets the shot clock to 20 in its front court, 30 in its back court', () => {
  for (const [x, want] of [
    [28 * FT, 20],
    [BASE + 3, 30],
  ]) {
    const e = staged(holding),
      s = e.st;
    s.shotClock = 27 * HZ;
    s.shot = { iron: true, tried: null };
    s.next = { restart: 'inbound-side', ball: s.possession, at: { x, z: SIDE } };
    e.finish();
    assert.equal(e.result.after.shotClock, want, `kept at x ${x.toFixed(1)}`);
  }
});

test('rules: the designated throw-in spot is the end line 3 ft outside the lane inside the corner-to-elbow line, the 28-foot mark outside it', () => {
  const e = staged(holding),
    t = e.st.possession,
    end = H.LANE_HALF + 3 * FT,
    spot = (x, z) => e.inboundAt(t, ...at(e, t, x, z));
  // near the end line, wide of the lane but inside the line from the corner to the elbow
  assert.deepEqual(spot(1, 6.4), { restart: 'inbound-baseline', at: { x: 0, z: end } });
  assert.deepEqual(spot(2, -1), { restart: 'inbound-baseline', at: { x: 0, z: -end } });
  // below the free-throw line extended but outside that line: the sideline
  assert.deepEqual(spot(4, 5), { restart: 'inbound-side', at: { x: 28 * FT, z: SIDE } });
  // above the free-throw line: the sideline on that side
  assert.deepEqual(spot(7, -2), { restart: 'inbound-side', at: { x: 28 * FT, z: -SIDE } });
});

test('rules: subs come in before the last of a personal foul free throws and after a made last one, not before the first', () => {
  const e = staged(holding),
    two = { restart: 'free-throw', ball: 'Home', at: { x: H.FT_LINE, z: 0 } };
  assert.equal(
    e.subsNow({ ...two, freeThrows: { shooter: 'x', count: 2, oneAndOne: false } }),
    false,
  );
  assert.equal(
    e.subsNow({ ...two, freeThrows: { shooter: 'x', count: 1, oneAndOne: false } }),
    true,
  );
  const then = { restart: 'inbound-side', ball: 'Home', at: { x: 28 * FT, z: SIDE } };
  assert.equal(
    e.subsNow({ ...two, freeThrows: { shooter: 'x', count: 2, oneAndOne: false, then } }),
    true,
    "before a technical's or a flagrant's",
  );
  const make = { restart: 'after-make', ball: 'Away', at: { x: H.COURT.w, z: 0 } };
  e.st.ftMade = false;
  assert.equal(e.subsNow(make), false, 'after a made field goal');
  e.st.ftMade = true;
  assert.equal(e.subsNow(make), true, 'after a made last free throw');
});

test('rules: off the glass any of the ball above the ring is on its way down; on the ring or in the cylinder is the basket', () => {
  const rim = [H.HOOP_X, 0],
    up = [0, 2, 0],
    // half of it over the ring's height, rising, beside the ring
    p = [H.HOOP_X - 0.3, H.RIM_HEIGHT + 0.05, 0];
  assert.equal(HB.goaltendable(p, up, rim, false), false, 'rising, not off the glass');
  assert.equal(HB.goaltendable(p, up, rim, true), true, 'off the glass, any of it above');
  assert.equal(HB.onBasket([H.HOOP_X, H.RIM_HEIGHT + 0.5, 0], rim), true, 'in the cylinder');
  assert.equal(HB.onBasket([H.HOOP_X - 0.6, H.RIM_HEIGHT + 0.5, 0], rim), false, 'outside it');
});

test('rules: the ten-second count carries on only when the defense put it out or the offense kept a held ball, and never after a timeout', () => {
  const run = (countOn, timeout) => {
    const e = staged(holding),
      s = e.st,
      t = s.possession;
    s.poss.front = -1;
    s.poss.since = s.tick - 4 * HZ;
    s.countOn = countOn;
    s.timeout = timeout ? t : '';
    s.next = { restart: 'inbound-side', ball: t, at: { x: BASE + 3, z: SIDE } };
    e.finish();
    return e.result.after.backcourt;
  };
  assert.ok(run(true, false) >= 3.9, 'out off the defense: the count goes on');
  assert.equal(run(false, false), 0, 'any other stoppage: a new count');
  assert.equal(run(true, true), 0, 'its own timeout: a new count');
});

test('rules: three seconds counts through a loose ball his team still controls, and is called on a pass out of the allowance', () => {
  const e = staged(holding),
    s = e.st,
    h = s.players[s.ball.holder],
    q = e.team(h.team).find((p) => p !== h);
  [q.x, q.z] = at(e, h.team, 2, 0.3);
  q.lane = 3 * HZ;
  s.ball.state = 'loose';
  s.ball.holder = -1;
  s.ball.controller = -1;
  s.ball.x = h.x;
  s.ball.z = h.z;
  assert.equal(e.lingered(), q, 'past three seconds with the ball loose but still theirs');
  // the man with it past his three seconds on his way up: a pass out is the violation
  const f = staged(holding),
    g = f.st.players[f.st.ball.holder],
    r = f.team(g.team).find((p) => p !== g);
  g.lane = 3 * HZ + 1;
  assert.equal(f.passValue(g, r), HM.NO_PLAY, 'no pass out of the allowance');
});

test('rules: closely guarded counts only the same defender, and not with a man between them', () => {
  const e = staged(holding),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    q = e.team(h.team).find((p) => p !== h);
  clear(e, [h, d, q]);
  [q.x, q.z] = [h.x + 30, h.z];
  [d.x, d.z] = [h.x + 1.5, h.z];
  assert.equal(e.closeGuard(h), d, 'a man within six feet guards him');
  [q.x, q.z] = [h.x + 0.75, h.z];
  assert.equal(e.closeGuard(h), null, 'a man between them: nobody does');
  [d.x, d.z] = [h.x + 2.2, h.z];
  [q.x, q.z] = [h.x + 30, h.z];
  assert.equal(e.closeGuard(h), null, 'past six feet: nobody');
});

test('rules: the restricted area takes any part of a help man’s feet, and spares verticality and putbacks', () => {
  const e = staged(holding),
    s = e.st,
    p = s.players[s.ball.holder],
    t = p.team,
    d = e.team(e.other(t)).find((o) => AI.manOf(e, o)?.slot !== p.slot),
    [rx] = e.rim(t),
    toward = -Math.sign(rx);
  // his middle just outside the arc, his feet over it
  const edge = H.RESTRICTED + d.radius * 0.5;
  assert.equal(e.inRestricted(t, rx + toward * edge, 0, d.radius), true, 'a foot over the arc');
  assert.equal(
    e.inRestricted(t, rx + toward * (H.RESTRICTED + d.radius + 0.05), 0, d.radius),
    false,
  );
  // straight back to the backboard's face, and nothing behind it
  assert.equal(e.inRestricted(t, rx - toward * 0.3, 1.0, d.radius), true, 'beside the rim');
  assert.equal(
    e.inRestricted(t, rx - toward * (HB.BOARD_GAP + d.radius + 0.1), 0, d.radius),
    false,
  );
  // a help man set under the rim can't draw it; up straight to block the shot, or on a putback, he can
  const x = rx + toward * 0.5;
  const help = (o) => {
    s.shot = o.shot ?? null;
    s.boarder = o.boarder ?? -1;
    d.y = o.y ?? 0;
    return e.legalGuard(d, p, x, 0, true);
  };
  assert.equal(help({}), false, 'a help man in the area');
  assert.equal(help({ shot: { by: p.slot }, y: 0.3 }), true, 'up straight to block the shot');
  assert.equal(help({ boarder: p.slot }), true, 'a putback has no help men');
});

test('rules: a timeout past the last is granted, at the cost of an administrative technical with no team foul', () => {
  const e = staged(holding),
    s = e.st,
    t = s.possession;
  s.u.timeouts = { [t]: 0, [e.other(t)]: 3 };
  s.pads = [{ side: t, slot: -1 }];
  const fouls = s.teamFouls[t] ?? 0;
  e.timeout(t);
  assert.equal(s.timeout, t, 'granted');
  assert.equal(s.next.restart, 'free-throw');
  assert.equal(s.next.ball, e.other(t), 'two shots for the other team');
  assert.equal(s.next.freeThrows.count, 2);
  assert.equal(s.teamFouls[t] ?? 0, fouls, 'no team foul');
});

test('rules: the other team gets no timeout once the throw-in has started', () => {
  const e = new HE.HoopsLive(),
    from = stretch('rules-throw-in');
  e.start(from);
  const s = e.st;
  for (let n = 0; n < 2000 && s.inboundAt < 0; n++) e.step([]);
  assert.ok(s.inboundAt >= 0 && s.phase === 'set', 'the ball at the inbounder');
  const other = e.other(s.u.ball);
  s.pads = [{ side: other, slot: -1 }];
  e.timeout(other);
  assert.equal(s.timeout, '', 'the defense can not call one');
  s.pads = [{ side: s.u.ball, slot: -1 }];
  e.timeout(s.u.ball);
  assert.equal(s.timeout, s.u.ball, 'the throw-in team can');
});

test('rules: three Flagrant 1s disqualify a man and a Flagrant 2 puts him out', () => {
  const e = staged(holding),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0];
  d.flagrants = 2;
  d.fouls = 2;
  e.flagrant(d, h, false);
  assert.equal(d.flagrants, 3);
  assert.equal(d.fouls, H.FOUL_OUT, 'his third Flagrant 1 disqualifies him');
  const f = staged(holding),
    g = f.st.players[f.st.ball.holder],
    c = f.team(f.other(g.team))[0];
  c.fouls = 0;
  f.flagrant(c, g, false);
  assert.ok(c.fouls < H.FOUL_OUT, 'one Flagrant 1 leaves him in');
  const k = staged(holding),
    m = k.st.players[k.st.ball.holder],
    n = k.team(k.other(m.team))[0];
  n.fouls = 0;
  k.flagrant(n, m, true);
  assert.equal(n.fouls, H.FOUL_OUT, 'a Flagrant 2 puts him out');
});

test("rules: the shooter's side breaking the line on a technical's last free throw keeps the restart it was going to have", () => {
  const e = staged(holding),
    s = e.st,
    h = s.players[s.ball.holder],
    then = { restart: 'inbound-side', ball: h.team, at: { x: 28 * FT, z: SIDE } };
  s.ft = {
    shooter: h.slot,
    left: 1,
    oneAndOne: false,
    next: s.tick,
    routine: -1,
    lane: false,
    waited: 0,
    handed: [],
    toss: -1,
    then,
    owed: '',
  };
  s.ball.flight = null;
  e.lineViolation(h, 'free-throw-ten');
  assert.deepEqual(s.next, then);
});

test('rules: a goaltended free throw counts, and the defense owes a technical free throw after the rest', () => {
  const e = staged(holding),
    s = e.st,
    h = s.players[s.ball.holder],
    d = e.team(e.other(h.team))[0],
    before = s.score[h.team] ?? 0;
  s.ft = {
    shooter: h.slot,
    left: 0,
    oneAndOne: false,
    next: s.tick,
    routine: -1,
    lane: false,
    waited: 0,
    handed: [],
    toss: -1,
    then: null,
    owed: '',
  };
  s.shot = { by: h.slot, free: true, make: false, open: false, tried: null };
  s.plan = null;
  e.goaltend(d, h);
  assert.equal(s.score[h.team], before + 1, 'the point');
  assert.equal(s.next.restart, 'free-throw', 'then a technical');
  assert.equal(s.next.ball, h.team);
  assert.equal(s.next.freeThrows.count, 1, 'a Class B technical: one shot');
  assert.equal(s.next.freeThrows.then.ball, e.other(h.team), 'then the throw-in after a make');
});

test('rules: with 0.3 seconds or less as play resumes only a tap scores, and a catch and whistle in the last minute runs 0.3', () => {
  const from = { ...stretch('rules-tap'), clock: 0.3 },
    e = new HE.HoopsLive();
  e.start(from);
  assert.equal(e.st.tapOnly, true);
  const f = new HE.HoopsLive();
  f.start({ ...stretch('rules-tap'), clock: 30 });
  assert.equal(f.st.tapOnly, false);
  // the clock started on a touch with 40 s left and the whistle went a tick later
  const s = f.st;
  s.clockRuns = true;
  s.startedAt = 40 * HZ;
  s.clock = 40 * HZ - 1;
  f.whistle(false, true);
  assert.equal(s.clock, 40 * HZ - Math.round(0.3 * HZ), 'at least 0.3 seconds off');
});

test('rules: three 30-second timeouts and a 60, two 30s carry into the second half with an unused 60', () => {
  const g = new G.HoopsGame({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    seed: 'rules-timeouts',
    people: [],
  });
  assert.equal(g.timeouts.Home, 4);
  assert.equal(g.short.Home, 3);
  // Home used none, Away used its 60
  g.timeouts.Away = 3;
  g.short.Away = 3;
  g.clock = 0;
  g.endPeriod();
  assert.equal(g.timeouts.Home, 3, 'two 30s and the 60');
  assert.equal(g.timeouts.Away, 2, 'two 30s');
});

test('rules: a media timeout waits for the mark at or after it, one mark a stoppage, and a team timeout 30 seconds before stands in', () => {
  const g = new G.HoopsGame({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    seed: 'rules-media',
    people: [],
  });
  g.period = 1;
  g.clock = 16 * 60;
  assert.equal(g.useMedia(), true, 'at exactly 16:00');
  g.clock = 11 * 60;
  assert.equal(g.useMedia(), true, 'the 12 mark');
  assert.equal(g.useMedia(), false, 'the 8 mark not yet: and never two at one stoppage');
  g.clock = 8 * 60 + 25;
  assert.equal(g.useMedia(true), true, 'a team timeout 25 seconds before the 8 mark is it');
  g.clock = 7 * 60;
  assert.equal(g.useMedia(), false, 'the 8 mark already had its break');
});

test('rules: a man taken out comes back in only once the game clock has run', () => {
  const g = new G.HoopsGame({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    seed: 'rules-reentry',
    people: [],
  });
  const out = g.floor.Home[0],
    first = g.bench('Home')[0].id,
    second = g.bench('Home')[1].id;
  assert.equal(g.change('Home', out, first), true);
  assert.equal(g.change('Home', first, out), false, 'no clock run since he came out');
  assert.equal(g.change('Home', first, second), true, 'another man may come in');
  g.runs++;
  assert.equal(g.change('Home', second, out), true, 'once the clock has run');
});

test('rules: the rim hangs 5 ft 3 in from the end line, the glass 4 ft', () => {
  assert.ok(Math.abs(H.COURT.w / 2 - H.HOOP_X - 1.6002) < 1e-9);
  assert.ok(Math.abs(H.COURT.w / 2 - H.HOOP_X - HB.BOARD_GAP - 4 * FT) < 0.001);
});

test('rules: a drive stays on only while it takes him at the rim once his three seconds are running out', () => {
  const e = staged(holding),
    s = e.st,
    h = s.players[s.ball.holder],
    [rx, rz] = e.rim(h.team),
    toward = -Math.sign(rx),
    due = [0, 0];
  s.drive = h.slot;
  Object.assign(h, { x: rx + toward * 2, z: rz + 0.5, vx: toward * 3, vz: 0 });
  assert.equal(AI.drivesOn(e, h, null), true, 'his count not due: the drive goes on');
  assert.equal(AI.drivesOn(e, h, due), false, 'due, and not going at the rim: he gets out');
  s.ball.state = 'dribble';
  Object.assign(h, { vx: -toward * 3 });
  assert.equal(AI.drivesOn(e, h, due), true, 'due, dribbling at the rim: the allowance');
});

test("rules: a tap off the opening tip that goes out before anyone has it is nobody's turnover", () => {
  const e = new HE.HoopsLive();
  e.start(S.sampleStretch('rules-tip-out', { restart: 'tip', calls }));
  const s = e.st;
  for (let n = 0; n < 600 && !s.jumpTap; n++) e.step([]);
  assert.ok(s.jumpTap, 'the tip is tapped and nobody has it');
  // the tap off a jumper's hand out over the sideline, down on the floor there
  const by = s.touch >= 0 ? s.touch : 0;
  Object.assign(s.ball, {
    x: 0,
    z: H.COURT.h / 2 + 0.3,
    y: HB.BALL_R,
    vx: 0,
    vy: 0,
    vz: 0,
    flight: null,
    state: 'loose',
    holder: -1,
    controller: -1,
  });
  s.touch = by;
  const at = e.events.length,
    credits = s.credits.length,
    team = s.teamCredits.length;
  e.rules();
  const after = e.events.slice(at);
  assert.ok(
    after.some((v) => v.t === 'out'),
    'the ball is out',
  );
  assert.ok(!after.some((v) => v.t === 'turnover'), 'no turnover: nobody had it');
  assert.equal(s.credits.length, credits);
  assert.equal(s.teamCredits.length, team);
});

/** An engine on a throw in from the front court, the ball the inbounder's at his spot. */
function throwIn(seed) {
  for (const x of [8, -8]) {
    const f = new HE.HoopsLive();
    f.start(
      S.sampleStretch(seed, {
        restart: 'inbound-side',
        at: { x, z: SIDE },
        clockRuns: false,
        calls,
      }),
    );
    for (let n = 0; n < 900 && f.st.phase === 'set' && f.st.inboundAt < 0; n++) f.step([]);
    if (f.st.phase === 'set' && f.st.inboundAt >= 0 && f.inFront(f.st.u.ball, f.st.ball.x))
      return f;
  }
  return null;
}
test('rules: a dead ball starts every three-second count again; on a throw in the count runs once the inbounder has the ball', () => {
  const LANE = H.LANE_SECONDS * HZ,
    e = staged(holding),
    s = e.st,
    h = s.players[s.ball.holder],
    q = e.team(h.team).find((p) => p !== h);
  [q.x, q.z] = at(e, h.team, 2, 0.3);
  q.lane = 2 * HZ;
  e.whistle(false, true);
  assert.ok(
    s.players.every((p) => p.lane === 0),
    'the whistle: every count back to nothing',
  );
  // a throw in from the front court: nothing counts until the ball is the inbounder's there
  const f = throwIn('rules-lane-in');
  assert.ok(f, 'a throw in from the front court, the ball the inbounder’s');
  const t = f.st,
    r = f.team(t.u.ball).find((p) => p.slot !== t.inbounder);
  [r.x, r.z] = at(f, r.team, 2, 0.3);
  r.vx = r.vz = 0;
  r.lane = LANE;
  const was = t.inboundAt;
  t.inboundAt = -1;
  const before = f.events.length;
  f.rules();
  assert.ok(
    !f.events.slice(before).some((v) => v.t === 'turnover'),
    'the inbounder still to get it: no count',
  );
  t.inboundAt = was;
  r.lane = LANE;
  f.rules();
  assert.ok(
    f.events
      .slice(before)
      .some((v) => v.t === 'turnover' && v.kind === 'three-seconds' && v.by === r.slot),
    'his count past three seconds with the ball the inbounder’s: the violation',
  );
});

test('rules: a man on a throw in whose three seconds are running out steps out of the lane ahead of his part in the play', () => {
  const e = throwIn('rules-lane-out');
  assert.ok(e, 'a throw in from the front court, the ball the inbounder’s');
  const s = e.st,
    r = e.team(s.u.ball).find((p) => p.slot !== s.inbounder && p.slot !== s.receiver);
  [r.x, r.z] = at(e, r.team, 2, 0.3);
  r.vx = r.vz = 0;
  r.lane = H.LANE_SECONDS * HZ - 30;
  r.exit = null;
  e.forget();
  AI.player(e, r, false);
  assert.ok(r.exit, 'he goes');
  const [x, z] = r.toward,
    c = e.court(r.team, 0, 0),
    a = s.attack[r.team],
    out = BASE - x * a >= H.FT_LINE || Math.abs(z) >= H.LANE_HALF;
  assert.ok(out, `out of the lane (${x.toFixed(2)}, ${z.toFixed(2)} from ${c})`);
});

test('rules: men off the ball in the lane are out of it before their three seconds are up, set in a screen or packed in by the defense', () => {
  for (const packed of [false, true]) {
    const e = staged(holding),
      s = e.st,
      h = s.players[s.ball.holder],
      m =
        e.team(h.team).find((p) => p !== h && p.spot !== 1) ?? e.team(h.team).find((p) => p !== h),
      ds = e.team(e.other(h.team)),
      d = ds.find((o) => o.mark === m.slot) ?? ds[0];
    // in the lane a stride off the block, set in a screen, his man against him
    [m.x, m.z] = at(e, m.team, 1.6, 0.7);
    Object.assign(m, {
      vx: 0,
      vz: 0,
      lane: 0,
      exit: null,
      past: null,
      move: 'set-screen',
      cursor: 0,
    });
    [d.x, d.z] = at(e, m.team, 2.3, 0.5);
    d.vx = d.vz = 0;
    if (packed) {
      // two more of them in the lane around him, the zone sagging in
      const more = ds.filter((o) => o !== d && o.mark !== h.slot).slice(0, 2);
      [more[0].x, more[0].z] = at(e, m.team, 1.4, -0.7);
      [more[1].x, more[1].z] = at(e, m.team, 3.2, 1.3);
      for (const o of more) o.vx = o.vz = 0;
    }
    const start = e.events.length,
      seen = [];
    let called = null;
    for (let n = 0; n < 4 * HZ && !e.result && s.phase === 'live' && !s.shot; n++) {
      e.step([]);
      if (n % 15 === 0)
        seen.push(
          `${n}: lane ${m.lane} at ${m.x.toFixed(2)},${m.z.toFixed(2)} v ${m.vx.toFixed(1)},${m.vz.toFixed(1)} ${m.move} exit ${m.exit ? m.exit.map((v) => v.toFixed(1)) : '-'} job ${m.job?.act.do ?? '-'}`,
        );
      called = e.events.slice(start).find((v) => v.t === 'turnover' && v.kind === 'three-seconds');
      if (called) break;
    }
    assert.ok(
      !called,
      `${packed ? 'packed in' : 'in a screen'}: called on ${called?.by} (him ${m.slot})\n${seen.join('\n')}`,
    );
  }
});
