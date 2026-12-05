// Playing football live (docs/LIVE_GAME.md, controls and camera): the controls that turn keys,
// pads and touches into the engine's input, the camera rig that frames what the person's player
// needs, what the broadcast shows after a snap, and a whole game played snap by snap.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const readout = require('./football-readout.cjs');
const { startBook } = require('./live-football-book.cjs');
const logDir =
  process.env.LIVE_FOOTBALL_TEST_LOG_DIR ?? path.resolve(__dirname, '../.sites-runtime/test-logs');
/** The whole game's book, every tick (`live-football-book`): read it with zcat. */
const BOOK = path.join(logDir, 'live-football-game-book.jsonl.gz');
/** Each read against the play over that game (`live-football-mismatch`). */
const MISMATCH = path.join(logDir, 'live-football-read-mismatch.txt');
const build = require('./dynasty-build.cjs'),
  dir = build();
const E = require(path.resolve(dir, 'engine.js'));
const FB = require(path.resolve(dir, 'football.js')),
  F = require(path.resolve(dir, 'live/football.js')),
  FE = require(path.resolve(dir, 'live/football-engine.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  C = require(path.resolve(dir, 'live/football-controls.js')),
  CAM = require(path.resolve(dir, 'live/football-camera.js')),
  D = require(path.resolve(dir, 'live/football-director.js')),
  G = require(path.resolve(dir, 'live/football-game.js'));

// ---- controls

const passerFrame = () => ({
  phase: 'live',
  kick: null,
  poss: 0,
  carrier: -1,
  kind: 'scrimmage',
  ball: { holder: 0, state: 'held' },
  players: [{ partner: -1 }],
});
/** The held bits of every Input sampled from `from` to `to` ms, a tick apart. */
function bitsOver(c, f, from, to) {
  const out = [];
  for (let now = from; now <= to; now += 1000 / 60)
    out.push(c.sample(1, 'Home', f, 0, 0, 0, now).held);
  return out.filter(Boolean);
}

test('a tap on a receiver is a bullet, a hold a touch pass and two taps a lob', () => {
  const f = passerFrame(),
    T = F.BUTTON.target2;
  const tap = new C.Controls();
  tap.sample(1, 'Home', f, 0, 0, 0, 0);
  tap.press('t2', 0);
  tap.release('t2', 60);
  assert.deepEqual(
    bitsOver(tap, f, 0, 600),
    [T],
    'a tap waits out the double tap, then throws a bullet',
  );

  const hold = new C.Controls();
  hold.sample(1, 'Home', f, 0, 0, 0, 0);
  hold.press('t2', 0);
  assert.deepEqual(
    bitsOver(hold, f, 0, 400),
    [T | F.BUTTON.touch],
    'held past the tap: a touch pass',
  );
  hold.release('t2', 420);
  assert.deepEqual(bitsOver(hold, f, 420, 900), [], 'letting go after a touch throws nothing more');

  const lob = new C.Controls();
  lob.sample(1, 'Home', f, 0, 0, 0, 0);
  lob.press('t2', 0);
  lob.release('t2', 50);
  lob.press('t2', 150);
  lob.release('t2', 190);
  assert.deepEqual(
    bitsOver(lob, f, 150, 700),
    [T | F.BUTTON.lob],
    'two taps: a lob, and only once',
  );
});

test('the stick has a dead zone and reads against the camera, through a turn until let go', () => {
  assert.deepEqual(C.deadZone(0.1, 0.05), [0, 0]);
  assert.deepEqual(C.deadZone(1, 0), [1, 0]);
  // the screen's up is the camera's heading, its right a quarter turn toward +z
  for (const h of [0, Math.PI / 2, Math.PI, -2]) {
    const [fx, fz] = C.toField(0, 1, h);
    assert.ok(Math.abs(fx - Math.cos(h)) < 1e-9 && Math.abs(fz - Math.sin(h)) < 1e-9);
    const [sx, sy] = C.toScreen(...C.toField(0.3, -0.7, h), h);
    assert.ok(Math.abs(sx - 0.3) < 1e-9 && Math.abs(sy + 0.7) < 1e-9, 'screen and field turn back');
  }
  const c = new C.Controls(),
    f = passerFrame();
  c.stick = [0, 1];
  const before = c.sample(1, 'Home', f, 0, 0, 0, 0);
  assert.deepEqual([before.sx, before.sz], [100, 0], 'up runs toward +x for a camera facing +x');
  // the camera turns around: the held stick keeps its old meaning for up to a second
  const turned = c.sample(2, 'Home', f, 0, 0, Math.PI, 500);
  assert.deepEqual([turned.sx, turned.sz], [100, 0], 'a held stick does not flip with the camera');
  const later = c.sample(3, 'Home', f, 0, 0, Math.PI, 1600);
  assert.equal(later.sx, -100, 'after a second it reads against the new heading');
  c.stick = [0, 0];
  c.sample(4, 'Home', f, 0, 0, Math.PI, 1700);
  c.stick = [0, 1];
  assert.equal(
    c.sample(5, 'Home', f, 0, 0, Math.PI, 1720).sx,
    -100,
    'pushed again: the new heading',
  );
});

test('a kick swipe or stick strike is one command: its power and how straight it went', () => {
  const c = new C.Controls(),
    f = passerFrame();
  c.strike(1, 0);
  const cmd = c.sample(1, 'Home', f, 0, 0, 0, 0).cmd;
  assert.equal(cmd >> 8, F.PRESNAP.strike);
  assert.equal((cmd >> 4) & 15, 15, 'full power');
  assert.equal(cmd & 15, 8, 'dead straight');
  c.strike(0.5, -1);
  const hook = c.sample(2, 'Home', f, 0, 0, 0, 0).cmd;
  assert.equal(hook & 15, 1, 'all the way off one side');
});

test('a person kicks with one strike: the kick goes up on the swipe, graded by its line', () => {
  const graded = {};
  for (const [name, off] of [
    ['straight', 0],
    ['hooked', -1],
  ]) {
    const setup = S.sampleKick('field-goal', 'strike-' + name, { spot: 75, people: ['Home'] });
    const e = new FE.FootballLive();
    e.start(setup);
    const c = new C.Controls();
    let struck = false;
    for (let n = 0; n < 4000 && !e.result; n++) {
      const f = e.now;
      if (!struck && f.ready && f.kick && f.kick.stage === 'aim') {
        c.strike(0.95, off);
        struck = true;
      }
      e.step([c.sample(f.tick + 1, setup.offense, f, 0, 0, 0, n * 16)]);
    }
    assert.ok(struck && e.result, 'the kick was struck and the snap ended');
    graded[name] = e.result.event.text;
  }
  assert.notEqual(graded.straight, graded.hooked, 'a hooked swipe is a different kick');
});

// ---- camera

const slotsOf = (setup) =>
  [setup.offense, setup.defense].flatMap((side) =>
    setup.lineups[side].map((l) => ({ position: l.athlete.position, spot: l.spot })),
  );

test('the camera keeps what the player must see in frame, holds its heading and never jumps', () => {
  for (const [seed, me, side] of [
    ['cam-qb', 'QB', 0],
    ['cam-mike', 'LB', 1],
    ['cam-wr', 'WR', 0],
  ]) {
    const setup = S.sampleSnap(seed);
    const e = new FE.FootballLive();
    e.start(setup);
    const slots = slotsOf(setup),
      slot = slots.findIndex((s, i) => i < 11 === (side === 0) && s.position === me);
    assert.ok(slot >= 0, me);
    const rig = new CAM.Rig(),
      aspect = 16 / 9;
    let outFrames = 0,
      liveFrames = 0,
      heading = null,
      last = null,
      jump = 0;
    for (let n = 0; n < 4000 && !e.result; n++) {
      e.step([]);
      const f = e.now,
        live = f.phase === 'live';
      const pose = rig.update(
        { frame: f, me: slot, side, slots, reading: false, homeSide: -1 },
        CAM.DEFAULT_CAMERA,
        aspect,
        1 / 60,
        live,
      );
      if (!live) continue;
      liveFrames++;
      if (heading === null) heading = rig.heading;
      assert.equal(rig.heading, heading, `${me}: the heading holds through a live play`);
      // the shot's must subjects sit inside the frame the rig is moving toward
      const solved = CAM.fit({ ...rig.shot, heading: rig.heading }, aspect).pose;
      for (const s of rig.shot.subjects.filter((x) => x.weight === 'must')) {
        const q = CAM.project(solved, aspect, s.x, s.y, s.z);
        if (!q.front || Math.abs(q.sx) > 1 || Math.abs(q.sy) > 1) {
          outFrames++;
          break;
        }
      }
      if (last)
        jump = Math.max(jump, Math.hypot(pose.x - last.x, pose.y - last.y, pose.z - last.z));
      last = { ...pose };
    }
    assert.ok(liveFrames > 60, `${me}: the play ran live`);
    assert.ok(
      outFrames / liveFrames < 0.02,
      `${me}: a must subject left the frame ${outFrames} of ${liveFrames} frames`,
    );
    assert.ok(
      jump < 1.2,
      `${me}: the camera moved ${jump.toFixed(2)} yd in one frame (no cuts in a play)`,
    );
  }
});

test('the return camera keeps the returner large and frames the incoming ball', () => {
  for (const [kind, attack, aspect] of [
    ['kickoff', 1, 1615 / 841],
    ['kickoff', -1, 844 / 390],
    ['punt', 1, 844 / 390],
  ]) {
    const setup = S.sampleKick(kind, 'camera-flight-' + kind, { attack, people: ['Away'] });
    const engine = new FE.FootballLive(),
      rig = new CAM.Rig(),
      controls = new C.Controls(),
      slots = slotsOf(setup);
    engine.start(setup);
    let flight = 0,
      fieldingFrames = 0;
    const visible = (point) => point.front && Math.abs(point.sx) <= 1 && Math.abs(point.sy) <= 1;
    for (let n = 0; n < 650 && !engine.result; n++) {
      const f = engine.now,
        me = f.players.findIndex((p) => p.controlled),
        player = f.players[me],
        ball = f.ball;
      const pose = rig.update(
        { frame: f, me, side: 1, slots, reading: false, homeSide: -1 },
        CAM.DEFAULT_CAMERA,
        aspect,
        1 / 60,
        f.phase === 'live',
      );
      if (ball.state === 'kick') {
        flight++;
        const feet = CAM.project(pose, aspect, player.x, 0, player.z);
        const head = CAM.project(pose, aspect, player.x, 2, player.z);
        assert.ok(visible(feet) && visible(head), `${kind} tick ${n}: returner in frame`);
        if (kind === 'kickoff')
          assert.ok(head.sy - feet.sy > 0.16, `${kind} tick ${n}: returner fills 8% of the frame`);
        if (Math.hypot(ball.x - player.x, ball.z - player.z) < 24 && ball.y < 12) {
          fieldingFrames++;
          assert.ok(
            visible(CAM.project(pose, aspect, ball.x, ball.y, ball.z)),
            `${kind} tick ${n}: ball in frame as it approaches`,
          );
        }
      }
      engine.step([controls.sample(f.tick + 1, 'Away', f, 0, 1, 0, (n * 1000) / 60)]);
    }
    assert.ok(flight >= 60 && fieldingFrames >= 36, `${kind}: at least 0.6 seconds of approach`);
  }
});

test('the place-kick camera shows the ball and uprights through the flight', () => {
  const aspect = 844 / 390;
  for (const [kind, side, attack] of [
    ['field-goal', 0, 1],
    ['field-goal', 1, -1],
    ['extra-point', 0, -1],
  ]) {
    const name = side === 0 ? 'Home' : 'Away';
    const setup = S.sampleKick(kind, 'camera-flight-' + kind, { attack, people: [name] });
    const e = new FE.FootballLive(),
      rig = new CAM.Rig(),
      controls = new C.Controls();
    e.start(setup);
    const slots = slotsOf(setup);
    let flight = 0,
      outside = 0,
      struck = false;
    for (let n = 0; n < 650 && !e.result; n++) {
      const f = e.now,
        me = f.players.findIndex((p) => p.controlled);
      const pose = rig.update(
        { frame: f, me, side, slots, reading: false, homeSide: -1 },
        CAM.DEFAULT_CAMERA,
        aspect,
        1 / 60,
        f.phase === 'live',
      );
      if (f.ball.state === 'kick') {
        flight++;
        const points = [[f.ball.x, f.ball.y, f.ball.z]];
        if (side === 0 || f.ball.x * attack >= 51)
          points.push([attack * 60, 3.3, -3.1], [attack * 60, 15, 3.1]);
        if (
          points.some(([x, y, z]) => {
            const p = CAM.project(pose, aspect, x, y, z);
            return !p.front || Math.abs(p.sx) > 1 || Math.abs(p.sy) > 1;
          })
        )
          outside++;
      }
      if (side === 0 && !struck && f.ready && f.kick?.stage === 'aim') {
        struck = true;
        controls.strike(0.92, 0);
      }
      e.step([controls.sample(f.tick + 1, name, f, 0, 0, 0, (n * 1000) / 60)]);
    }
    assert.ok(flight >= 20, kind);
    assert.ok(
      outside <= flight * 0.04,
      `${kind}, side ${side}: ${outside} of ${flight} frames clipped`,
    );
  }
});

test('the camera springs never overshoot, at any frame rate', () => {
  for (const w of [1.2, 6, 14])
    for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.1]) {
      let x = 0,
        v = 0,
        most = 0;
      for (let t = 0; t < 10; t += dt) {
        [x, v] = CAM.spring(x, v, 1, w, dt);
        most = Math.max(most, x);
      }
      assert.ok(most <= 1 + 1e-9, `w ${w} dt ${dt}: ${most}`);
      assert.ok(x > 0.98, `w ${w} dt ${dt} arrives`);
    }
});

test('switching players whips the camera across instead of drifting', () => {
  const setup = S.sampleSnap('cam-switch');
  const e = new FE.FootballLive();
  e.start(setup);
  const slots = slotsOf(setup),
    rig = new CAM.Rig();
  let me = 13,
    whipped = false;
  for (let n = 0; n < 600 && !e.result; n++) {
    e.step([]);
    const live = e.now.phase === 'live';
    if (live && n % 90 === 0) {
      rig.switching();
      me = me === 13 ? 18 : 13;
    }
    rig.update(
      { frame: e.now, me, side: 1, slots, reading: false, homeSide: -1 },
      CAM.DEFAULT_CAMERA,
      16 / 9,
      1 / 60,
      live,
    );
    if (rig.blur > 0) whipped = true;
  }
  assert.ok(whipped);
});

// ---- the broadcast after a snap, and a whole game

/** The processor time, ms, the machine's host has taken from it so far (the kernel's steal time,
 *  every processor's, in its 10 ms counts): a slow tick with the host taking time was the
 *  machine's, not the engine's. 0 where the kernel doesn't say. */
function stolen() {
  try {
    const all = require('node:fs').readFileSync('/proc/stat', 'utf8');
    return Number(all.slice(0, all.indexOf('\n')).trim().split(/\s+/)[8]) * 10 || 0;
  } catch {
    return 0;
  }
}

test('a whole game plays live snap by snap to a final, and every snap replays from its inputs', () => {
  const w = build.worlds(E)({ name: 'Live', user: 'Coral Gables', seed: 'live-game' });
  const g = {
    id: 'live-fixture',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  };
  const m = FB.startMatch(w, g);
  const game = new G.LiveFootballGame(m, [], E.matchNumbers(w, m));
  // the practice snaps behind the pregame play on an engine of their own: the game is untouched
  const had = JSON.stringify(m);
  const practice = game.practiceSetups();
  assert.ok(practice.length > 0);
  for (const _ of G.footballHost.warm({ seen: game.nextSeen(), practice, first: practice.length }));
  assert.equal(game.snaps.length, 0);
  assert.equal(JSON.stringify(m), had, 'practice leaves the match as it was');
  game.homeFirst = -1;
  const ends = new Map();
  let snaps = 0,
    flipped = false;
  const packages = [],
    // what the loop reports is read from this game (`football-readout`): each snap's events and
    // the time each engine step took
    snapEvents = [],
    ticks = [];
  let worst = { ms: 0 };
  require('node:fs').mkdirSync(path.dirname(BOOK), { recursive: true });
  const book = startBook(FE, BOOK);
  while (m.phase !== 'final' && snaps < 400) {
    // between snaps the runtime works out the next snap's down values a slice a frame, while the
    // last one is shown, before the staffs' clock calls and play calls ask for them
    while (!game.warmNext());
    if (game.endPeriod()) continue;
    // (the staffs' clock calls before the snap, as a played game makes them: `prepare`)
    game.prepare();
    const off = game.staffOffense(),
      setup = game.setup({ offense: off, defense: game.staffDefense(off) });
    if (m.quarter === 1 && setup.attack === (setup.offense === m.home ? -1 : 1)) flipped = true;
    const before = { home: m.homeScore, away: m.awayScore };
    game.begin(setup);
    const events = [],
      looks = [];
    let snapTick = 0;
    const watched = {},
      from = ticks.length;
    // (this snap's slowest tick: when it came after the snap, where the ball was, what happened)
    let slow = { ms: 0, at: '' };
    // (the processor time the machine's host took from it over the snap, `stolen`)
    const stole = stolen();
    for (let n = 0; n < 6000 && !game.engine.result; n++) {
      // (the processor's own time on the tick beside the clock's: a tick far slower by the clock
      // than by the processor was the machine's doing, not the engine's)
      // (the book's own time inside the step is the book's, not the engine's)
      const c0 = process.cpuUsage(),
        b0 = book.ms,
        t0 = performance.now(),
        out = game.step([]),
        ms = performance.now() - t0 - (book.ms - b0),
        c1 = process.cpuUsage(c0),
        cpu = (c1.user + c1.system) / 1000 - (book.ms - b0);
      book.tick(game.engine);
      ticks.push(ms);
      if (ms > worst.ms)
        worst = {
          ms,
          cpu,
          snap: snaps,
          tick: n,
          play: `${setup.kind} ${setup.offensePlay ?? ''}`,
        };
      if (ms > slow.ms) {
        const en = game.engine.s,
          after =
            en && en.snap >= 0 ? ((en.tick - en.snap) / 60).toFixed(2) + 's' : 'before the snap';
        slow = {
          ms,
          at: `${after}, processor ${cpu.toFixed(1)} ms, ball ${en?.ball?.state ?? '-'}${out.events.length ? ', ' + out.events.map((ev) => ev.t).join(' ') : ''}`,
        };
      }
      events.push(...out.events);
      // (the snap's start: a kickoff's kick has no snap event, only the engine's start of play)
      if (!snapTick && game.engine.s.snap >= 0) snapTick = game.engine.s.snap;
      for (const ev of out.events) {
        if (ev.t === 'snap') snapTick = ev.tick;
        if (ev.t === 'throw' || ev.t === 'catch' || ev.t === 'sack' || ev.t === 'interception')
          looks.push(readout.look(game.engine, ev, snapTick));
      }
      // the tick the pocket goes and the tick the passer takes off (no events of their own)
      readout.watch(game.engine, watched, snapTick, looks);
    }
    snapEvents.push({ events, looks });
    assert.ok(game.engine.result, `snap ${snaps} (${setup.kind} ${off}) ends`);
    const rec = game.snap;
    ends.set(rec, { ...game.engine.now.ball });
    game.finish();
    // the engine's speed as the game goes: this snap's ticks, and the game's so far
    const mine = ticks.slice(from),
      mean = (t) => t.reduce((x, y) => x + y, 0) / Math.max(1, t.length);
    readout.live(
      'football-game',
      snaps,
      rec.event,
      events,
      [
        ...looks,
        `ms a tick: this snap ${mean(mine).toFixed(2)} (worst ${Math.max(0, ...mine).toFixed(1)} at ${slow.at}), game so far ${mean(ticks).toFixed(2)}; host took ${stolen() - stole} ms`,
      ],
      game.engine,
    );
    packages.push(D.packageFor(m, rec, events, before));
    snaps++;
  }
  book.stop();
  process.stdout.write(
    `[book] ${book.lines} ticks, ${book.calls} calls, ${(book.bytes / 1e6).toFixed(1)} MB, its own ${(book.ms / Math.max(1, book.lines)).toFixed(2)} ms a tick (left out)\n`,
  );
  readout(
    'football-game',
    game.snaps.map((r, i) => ({ event: r.event, ...snapEvents[i] })),
    ticks,
    worst,
  );
  assert.equal(m.phase, 'final');
  assert.ok(flipped, 'the toss can send the home team the other way');
  assert.equal(game.record.quarterSeconds, FB.LIVE_QUARTER_SECONDS);
  assert.ok(snaps > 30 && snaps < 160, `${snaps} snaps in a five-minute-quarter game`);
  const finalBox = FB.matchBox(m);
  assert.equal(finalBox.homeScore, m.homeScore);
  assert.equal(finalBox.awayScore, m.awayScore);
  assert.equal(finalBox.plays, m.events);
  for (const school of [m.home, m.away]) {
    const scaled = E.boxTotals(finalBox, school);
    assert.deepEqual(
      scaled,
      FB.teamTotal(m, school).map((count) => 3 * count),
    );
  }
  // replays: the saved inputs play the same snap again
  for (const rec of game.snaps.filter((_, i) => i % 9 === 0)) {
    let lastFrame = null;
    G.replaySnap(rec, (f) => (lastFrame = f));
    const end = ends.get(rec);
    assert.ok(
      Math.abs(lastFrame.ball.x - end.x) < 1e-9 && Math.abs(lastFrame.ball.z - end.z) < 1e-9,
      'the replay ends where the snap did',
    );
  }
  // the next snap is spotted where the ball was downed, or back on its hash after an incompletion
  for (let i = 1; i < game.snaps.length; i++) {
    const prev = game.snaps[i - 1],
      ev = prev.event;
    if (ev?.type === 'incomplete' && game.snaps[i].setup.kind === 'scrimmage')
      assert.equal(game.snaps[i].setup.hash, prev.setup.hash, 'an incomplete pass keeps the hash');
  }
  // the broadcast: scores get their moment, celebration and replay
  const scores = packages.filter((p) => p.moment?.kind === 'touchdown');
  assert.ok(scores.length > 0, 'the game had a touchdown');
  for (const p of scores) {
    assert.ok(p.celebrate && p.replay && p.card, 'a touchdown gets its package');
    assert.ok(Number.isFinite(p.moment.at), 'the moment knows the tick it slows down around');
  }
  // flags taken count against the school, a yard for each yard walked off (a flag taken from
  // where a run ended keeps the run's yards on the play: those are the runner's, not the flag's,
  // and one walked off from the end of a run counts the yards called;
  // one walked off from a foul behind the line counts the yards called, not the ground behind
  // the line it was made on, half the distance to the goal or the full yards; one in the
  // offense's own end zone walks nothing off, it is a safety; a flag taken from the end of a
  // caught pass keeps the catch's yards the same way)
  const keys = require(path.resolve(dir, 'statistics.js')).STAT_KEYS,
    gained = [keys.indexOf('rushYards'), keys.indexOf('recYards')],
    ran = (e) => (e.credits ?? []).reduce((n, c) => n + (gained.includes(c[2]) ? c[3] : 0), 0),
    called = (e) =>
      /, (?:half the distance to the goal \()?(\d+) yards?\)? from (?:the spot of the foul|the end of the run)/.exec(
        e.text,
      )?.[1],
    flagged = m.events.filter((e) => e.type === 'penalty'),
    walked = flagged.reduce(
      (n, e) =>
        n +
        (/in the end zone\. Safety\./.test(e.text) ? 0 : +called(e) || Math.abs(e.gain - ran(e))),
      0,
    ),
    counted = Object.values(m.penalties).reduce((n, p) => n + p.yards, 0);
  assert.equal(counted, walked, 'penalty yards in the box match the flags enforced');
  assert.ok(D.highlights(game.snaps).length > 0 && D.highlights(game.snaps).length <= 4);
  assert.ok(D.playerOfGame(m), 'a player of the game');
});

// (the whole game above writes the book this reads)
test('every read that pictures another man or the ball matches what really happened, over the whole game', async () => {
  const { mismatch, lines } = require('./live-football-mismatch.cjs'),
    r = await mismatch(BOOK, {
      MOVES: F.MOVES,
      reach: FE.TACKLE_REACH,
      reachUp: FE.REACH_UP,
      height: FE.AVERAGE_HEIGHT,
      lineFront: FE.LINE_FRONT,
      neutral: FE.NEUTRAL_ZONE,
      downDepth: FE.DOWN_DEPTH,
      lineup: FE.TACKLE_LINEUP,
      keyLine: FE.KEY_LINE,
    }),
    text = lines(r).join('\n');
  require('node:fs').writeFileSync(MISMATCH, text + '\n');
  process.stdout.write(`[reads]\n${text}\n`);
  assert.ok(
    r.report.some((k) => k.n > 0),
    'the book has reads to hold against the play',
  );
  assert.ok(
    r.report
      .filter(({ kind }) => kind.startsWith('runOn yards:') || kind.startsWith('afterCatch yards'))
      .every(({ n }) => n === 0),
    'live decisions use local lanes and catch windows without running the old end-of-play forecast',
  );
  assert.deepEqual(
    r.failing.map((k) => k.kind),
    [],
    `reads off the play past their margin:\n${text}`,
  );
});

test('against a person on defense the offense holds at the line for its count before it snaps', () => {
  for (const seed of ['hold-1', 'hold-2', 'hold-3']) {
    const setup = S.sampleSnap(seed, { people: ['Away'] });
    const e = new FE.FootballLive();
    e.start(setup);
    let snapAt = -1;
    for (let n = 0; n < 1200 && snapAt < 0; n++) {
      e.step([]);
      if (e.now.phase !== 'set') snapAt = e.now.tick - setup.tick;
    }
    assert.ok(
      // the first count to the last (the hard count), and the ball a call after it
      snapAt >= 45 + 42 && snapAt <= 45 + 168 + 12 + 5,
      `${seed}: snapped after ${snapAt} ticks`,
    );
  }
});

test('nothing held or queued carries from one snap into the next', () => {
  const c = new C.Controls(),
    f = passerFrame();
  c.stick = [0, 1];
  c.press('action', 0);
  c.pulse('switch');
  c.command(F.presnap('flip'));
  c.pick(14);
  c.clear();
  const i = c.sample(1, 'Home', f, 0, 0, 0, 0);
  assert.deepEqual([i.sx, i.sz, i.held, i.pick, i.cmd], [0, 0, 0, -1, undefined]);
  assert.equal(c.takeSwitch(), false, 'a cleared switch does not whip the camera');
});

test('a defender with a pass in the air plays the ball and can still switch', () => {
  const f = {
    ...passerFrame(),
    ball: { holder: -1, state: 'pass' },
    poss: 0,
    players: Array(22).fill({ partner: -1 }),
  };
  assert.equal(C.roleOf(f, 14, 1), 'defender');
  assert.equal(C.roleOf(f, 3, 0), 'receiver');
});

test('a replay camera starts facing the way its shot does, and only a switch whips', () => {
  const setup = S.sampleSnap('cam-fresh', { attack: -1 });
  const e = new FE.FootballLive();
  e.start(setup);
  for (let n = 0; n < 200; n++) e.step([]);
  const slots = slotsOf(setup),
    rig = new CAM.Rig(),
    mo = (me) => ({ frame: e.now, me, side: 0, slots, reading: false, homeSide: -1 });
  rig.update(mo(0), CAM.DEFAULT_CAMERA, 16 / 9, 1 / 60, true);
  assert.ok(Math.abs(Math.abs(rig.heading) - Math.PI) < 0.01, `heading ${rig.heading}`);
  // control moving to another man on its own (a throw, a handoff) blends
  for (let n = 0; n < 30; n++)
    rig.update(mo(n < 10 ? 0 : 5), CAM.DEFAULT_CAMERA, 16 / 9, 1 / 60, true);
  assert.equal(rig.blur, 0);
});

test('in overtime both teams attack the same end', () => {
  const m = { home: 'H', away: 'A', quarter: 5, otRound: 1 };
  assert.equal(G.attackOf(m, 'H'), G.attackOf(m, 'A'));
  assert.equal(G.attackOf(m, 'H', -1), -1);
});

test('a drag off a receiver leads the throw that way, and a small wobble is still a tap', () => {
  const f = passerFrame(),
    T = F.BUTTON.target3;
  const drag = new C.Controls();
  drag.sample(1, 'Home', f, 0, 0, 0, 0);
  drag.press('t3', 0);
  drag.setLead(0.6, 0.3);
  // dragging, the throw waits for the release even past the touch pass's hold
  for (let now = 0; now < 400; now += 1000 / 60)
    assert.equal(drag.sample(1, 'Home', f, 0, 0, 0, now).held, 0, 'no throw while dragging');
  drag.release('t3', 420);
  const thrown = drag.sample(1, 'Home', f, 0, 0, 0, 430);
  assert.equal(thrown.held, T | F.BUTTON.touch, 'held long: a touch pass');
  assert.ok(thrown.sx !== 0 || thrown.sz !== 0, 'the throw carries its lead');

  const quick = new C.Controls();
  quick.sample(1, 'Home', f, 0, 0, 0, 0);
  quick.press('t3', 0);
  quick.setLead(0, 1.8);
  quick.release('t3', 120);
  const bullet = quick.sample(1, 'Home', f, 0, 0, 0, 130);
  assert.equal(bullet.held, T, 'a quick drag: a bullet');
  assert.equal(Math.round(Math.hypot(bullet.sx, bullet.sz)), 100, 'the lead tops out at full');

  const wobble = new C.Controls();
  wobble.sample(1, 'Home', f, 0, 0, 0, 0);
  wobble.press('t3', 0);
  wobble.setLead(0.05, 0.05);
  wobble.release('t3', 60);
  assert.deepEqual(bitsOver(wobble, f, 60, 600), [T], 'a wobble is a tap: a bullet, no lead');
});

test('six rush moves from two buttons and the stick, each the same roll on the ratings', () => {
  const FC = require(path.resolve(dir, 'live/football-contest.js')),
    B = require(path.resolve(dir, 'live/body.js'));
  assert.deepEqual(
    [true, false].flatMap((power) => ['at', 'side', 'away'].map((s) => FC.rushFor(power, s))),
    ['bull', 'club', 'rip', 'swim', 'speed', 'spin'],
  );
  const skill = (o) => ({
    ...Object.fromEntries(FC.SKILL_LIST.map((k) => [k, 70])),
    ...o,
  });
  const body = (o) =>
    B.physique(
      {
        height: 76,
        weight: 280,
        wingspan: 78,
        strength: 70,
        speed: 70,
        firstStep: 70,
        agility: 70,
        lateral: 70,
        vertical: 70,
        awareness: 70,
        stamina: 70,
        ...o,
      },
      FC.fieldOf(0.9),
    );
  const big = { skill: skill({ power: 92, speed: 55 }), body: body({ weight: 300, strength: 92 }) },
    quick = {
      skill: skill({ power: 55, speed: 92, burst: 90 }),
      body: body({ weight: 245, speed: 90, firstStep: 92, strength: 55 }),
    },
    tackle = { skill: skill({}), body: body({ weight: 310, height: 77, speed: 40 }) };
  const live = (b) => ({ ...b, balance: 1, energy: 1, signal: 0 });
  const odds = (m, p, onEdge = true, tried = 0) =>
    FC.rushShare(m, live(p.body), p.skill.passRush, live(tackle.body), tackle.skill.passBlock, {
      tried,
      set: true,
      bv: 0,
      onEdge,
      inside: false,
      rPad: 0.6,
      bPad: 0.6,
    });
  // every move beats the hands on one roll from the ratings alone, whatever the body (a bull's
  // drive is the strike's own physics, `bullStrike`); a speed rush only off the edge
  for (const m of FC.RUSH_MOVES)
    for (const p of [big, quick]) assert.equal(odds(m, p), odds('bull', quick), `${m} alike`);
  assert.equal(odds('speed', quick, false), 0, 'a speed rush needs the edge');
  const better = { ...quick, skill: { ...quick.skill, passRush: 85 } };
  assert.ok(odds('swim', better) > odds('swim', quick), 'the better pass rusher wins more');
});

test('a flag: the play as it stood or the foul taken, and the staff picks the better one', () => {
  const tally = {};
  let live = null,
    dead = null;
  for (let i = 0; i < 1500 && !(live && dead); i++) {
    // dropbacks: a hold by a lineman behind the line while the passer still has it is the
    // official's flag the engine throws (`flag`), walked off from where it happened (an
    // offensive foul behind where the snap started is a spot foul)
    const setup = S.sampleSnap('flag-' + i, i % 2 ? { offensePlay: 'gun-doubles--smash' } : {}),
      e = new FE.FootballLive();
    e.start(setup);
    for (let n = 0; n < 4000 && !e.result; n++) {
      // the other snaps: a lineman of the offense goes early once set (the staff barks a hard
      // count only when it pays, and a plain cadence draws none of its own men), as `beat` has
      // one go: he moves, and the crew sees it as plainly as he is early
      if (!(i % 2) && !dead && e.s.phase === 'set' && e.s.snap < 0 && e.s.cadence < 0) {
        if (e.s.jumpAt.length !== e.s.players.length) e.s.jumpAt = e.s.players.map(() => -1);
        const ol = e.s.players.find((o) => o.side === 0 && o.position === 'OL');
        if (e.s.jumpAt[ol.slot] < 0) e.s.jumpAt[ol.slot] = e.s.tick;
      }
      e.step([]);
      if (
        i % 2 &&
        !live &&
        e.s.snap >= 0 &&
        e.s.tick === e.s.snap + 30 &&
        e.s.ball.holder === e.s.qbSlot
      )
        e.flag(
          e.s.players.find((o) => o.side === 0 && o.position === 'OL'),
          'holding',
        );
    }
    const p = e.result.penalty;
    if (!p) continue;
    tally[p.foul] = (tally[p.foul] ?? 0) + 1;
    // a live foul walked off from where the play started
    if (p.choice && !live && p.foul === 'holding')
      live = {
        p,
        r: e.result,
        setup,
        at: Math.round(e.s.fouls.find((f) => f.foul === 'holding').at),
        thrown: e.s.thrown >= 0 && !e.s.backward,
      };
    if (p.foul === 'false-start' && !dead) dead = { p, r: e.result, setup };
  }
  assert.ok(live && dead, `flags thrown: ${JSON.stringify(tally)}`);
  // a foul before the snap: five yards back, nobody chooses
  assert.equal(dead.p.choice, null);
  assert.equal(dead.r.event.type, 'penalty');
  assert.equal(dead.r.event.afterSpot, dead.setup.spot - 5);
  assert.equal(dead.r.event.afterDown, dead.setup.down);
  // a live foul: the event is the play; accepting goes back to the spot it started from, or the
  // offense's foul behind it from there (on a forward pass thrown, from the spot it started from:
  // the pass makes it a loose-ball play)
  const { p, r, setup, at, thrown } = live;
  assert.notEqual(r.event.type, 'penalty', 'declined, the play stands');
  assert.equal(p.accept.type, 'penalty');
  assert.deepEqual(p.accept.credits, [], 'a foul taken wipes the play off the stat sheet');
  assert.equal(p.accept.spot, setup.spot);
  const flaggedOffense = p.on === setup.offense;
  assert.equal(p.choice, flaggedOffense ? setup.defense : setup.offense);
  assert.equal(
    p.accept.afterSpot,
    setup.spot + (flaggedOffense ? (thrown ? 0 : Math.min(0, at)) - p.yards : p.yards),
  );

  // the staff: a defense takes ten yards over a long gain, an offense keeps its touchdown
  const w = build.worlds(E)({ name: 'Flags', user: 'Coral Gables', seed: 'flags' });
  const m = FB.startMatch(w, {
    id: 'flags',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
  const ev = (o) => ({
    homeScore: 0,
    awayScore: 0,
    afterSpot: 35,
    afterDown: 1,
    afterDistance: 10,
    afterPossession: m.home,
    ...o,
  });
  assert.equal(
    G.staffAccepts(m, m.away, ev({ afterSpot: 60 }), ev({ afterSpot: 25, afterDistance: 20 })),
    true,
  );
  assert.equal(
    G.staffAccepts(
      m,
      m.home,
      ev({ homeScore: 6, afterSpot: 97, afterDistance: 3 }),
      ev({ afterSpot: 40, afterDown: 2, afterDistance: 5 }),
    ),
    false,
  );
  assert.equal(
    G.staffAccepts(
      m,
      m.home,
      ev({ afterPossession: m.away, afterSpot: 70 }),
      ev({ afterSpot: 45 }),
    ),
    true,
    'an offense takes the flag that keeps its ball',
  );
});

test('an icon throws on the release: a slow drag still leads, and a drag back over it is unled', () => {
  const f = passerFrame(),
    T = F.BUTTON.target1;
  const slow = new C.Controls();
  slow.sample(1, 'Home', f, 0, 0, 0, 0);
  slow.press('t1', 0, true);
  assert.deepEqual(bitsOver(slow, f, 0, 500), [], 'held on the icon, nothing goes yet');
  slow.setLead(0.8, 0);
  slow.release('t1', 600);
  const led = slow.sample(1, 'Home', f, 0, 0, 0, 610);
  assert.equal(led.held, T | F.BUTTON.touch);
  assert.ok(led.sx !== 0 || led.sz !== 0, 'a drag started late still leads');

  const back = new C.Controls();
  back.sample(1, 'Home', f, 0, 0, 0, 0);
  back.press('t1', 0, true);
  back.setLead(-0.7, 0);
  back.setLead(0.05, 0);
  assert.deepEqual(bitsOver(back, f, 0, 300), [], 'sweeping across the icon throws nothing');
  back.release('t1', 320);
  const unled = back.sample(1, 'Home', f, 0, 0, 0, 330);
  assert.deepEqual([unled.held, unled.sx, unled.sz], [T | F.BUTTON.touch, 0, 0]);
});

test('a foul in the last minute offers the 10-second runoff to the side that did not commit it', () => {
  const w = build.worlds(E)({ name: 'Runoff', user: 'Coral Gables', seed: 'runoff' });
  const m = FB.startMatch(w, {
    id: 'r',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
  m.phase = 'scrimmage';
  m.quarter = 4;
  m.clock = 40;
  m.clockRunning = false;
  const { offense, defense } = FB.liveSides(m);
  const ev = {
    credits: [],
    n: 1,
    quarter: 4,
    clock: 40,
    offense,
    defense,
    spot: m.spot,
    down: m.down,
    distance: m.distance,
    offenseCall: '',
    defenseCall: '',
    type: 'penalty',
    gain: -5,
    text: 'False start.',
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    afterSpot: m.spot - 5,
    afterDown: m.down,
    afterDistance: m.distance + 5,
    afterPossession: offense,
  };
  FB.applyLive(m, 'scrimmage', ev, { seconds: 4, clock: 'ready', used: 0, runoff: true });
  assert.equal(m.clock, 26, 'the snap and ten more come off');
  // a runoff that takes the last seconds ends the half, with no down owed for the foul
  m.clock = 8;
  m.clockRunning = false;
  FB.applyLive(m, 'scrimmage', ev, {
    seconds: 2,
    clock: 'ready',
    used: 0,
    untimed: true,
    runoff: true,
  });
  assert.equal(m.clock, 0);
  assert.equal(FB.liveEndPeriod(m), true, 'the half is over');
  // the staffs take it when the clock is their friend
  const s = FB.startMatch(w, {
    id: 's',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
  // (each case its own match: a staff's odds are worked out once while the game stands)
  const at = (home, away, ball) => {
    const x = FB.startMatch(w, {
      id: `s${home}${away}${ball}`,
      home: 'Coral Gables',
      away: 'Florida',
      week: 1,
      kind: 'nonconference',
      winner: null,
    });
    // (in the last minute, where the seconds the runoff takes are worth something)
    Object.assign(x, {
      phase: 'scrimmage',
      quarter: 4,
      clock: 40,
      homeScore: home,
      awayScore: away,
    });
    x.possession = ball === 'home' ? x.home : x.away;
    return x;
  };
  let x = at(14, 10, 'away');
  assert.equal(G.staffRunoff(x, x.home), true, 'ahead');
  assert.equal(G.staffRunoff(x, x.away), false, 'behind');
  x = at(14, 14, 'away');
  assert.equal(G.staffRunoff(x, x.home), true, 'level, the other side with the ball');
  x = at(14, 14, 'home');
  assert.equal(G.staffRunoff(x, x.home), false, 'level, with the ball');
  s.homeScore = 14;
  s.awayScore = 14;
  // on the flag's card: accept splits into with and without the runoff, each with its clock
  const card = D.flagChoices(
    s,
    ev,
    { accept: ev, choice: s.home },
    true,
    { left: 32, after: 22 },
    {
      accept: true,
      runoff: true,
    },
  );
  assert.deepEqual(
    card.choices.map((c) => [c.accept, c.runoff]),
    [
      [true, true],
      [true, false],
      [false, undefined],
    ],
  );
  assert.equal(card.best, 0);
  assert.match(card.choices[0].label, /^Accept \+ 10-Second Runoff: .*, 0:22 Left$/);
  const enforced = D.flagChoices(
    s,
    ev,
    { accept: ev, choice: null },
    false,
    { left: 32, after: 22 },
    {
      accept: true,
      runoff: false,
    },
  );
  assert.deepEqual(
    enforced.choices.map((c) => c.label),
    ['10-Second Runoff: 0:22 Left', 'No Runoff: 0:32 Left'],
  );
  assert.equal(enforced.best, 1);
});

test('a foul taken as the clock runs out gets one more down', () => {
  const w = build.worlds(E)({ name: 'Untimed', user: 'Coral Gables', seed: 'untimed' });
  const m = FB.startMatch(w, {
    id: 'u',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
  m.phase = 'scrimmage';
  m.quarter = 2;
  m.clock = 3;
  m.clockRunning = false;
  const { offense, defense } = FB.liveSides(m);
  const ev = {
    credits: [],
    n: 1,
    quarter: 2,
    clock: 3,
    offense,
    defense,
    spot: m.spot,
    down: m.down,
    distance: m.distance,
    offenseCall: '',
    defenseCall: '',
    type: 'penalty',
    gain: 5,
    text: 'Offside.',
    homeScore: m.homeScore,
    awayScore: m.awayScore,
    afterSpot: m.spot + 5,
    afterDown: m.down,
    afterDistance: Math.max(1, m.distance - 5),
    afterPossession: offense,
  };
  FB.applyLive(m, 'scrimmage', ev, { seconds: 6, clock: 'snap', used: 0, untimed: true });
  assert.equal(m.clock, 0);
  assert.equal(FB.liveEndPeriod(m), false, 'the half waits for the untimed down');
  FB.applyLive(
    m,
    'scrimmage',
    { ...ev, type: 'run', gain: 2 },
    {
      seconds: 4,
      clock: 'running',
      used: 0,
    },
  );
  assert.equal(FB.liveEndPeriod(m), true, 'then it ends');
});
