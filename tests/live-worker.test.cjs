// The live engine off the page (docs/LIVE_GAME.md, the live worker): a live game's stretches
// played on its worker give the page exactly what playing them on the page did (every frame,
// event, input and result), a press is never sampled for a tick that won't be played, and the
// sims and a game played again from its record come back the same game.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { dir, thumbs, play, same } = require('./live-hoops-play.cjs');
const build = require('./dynasty-build.cjs');
const E = require(path.resolve(dir, 'engine.js'));
const FB = require(path.resolve(dir, 'football.js')),
  C = require(path.resolve(dir, 'live/core.js')),
  L = require(path.resolve(dir, 'live/live-link.js')),
  G = require(path.resolve(dir, 'live/football-game.js')),
  HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  HG = require(path.resolve(dir, 'live/hoops-game.js')),
  R = require(path.resolve(dir, 'live/hoops-record.js')),
  S = require(path.resolve(dir, 'live/sample.js'));

/**
 * A worker on this thread: what the page posts reaches the host only when `pump` runs, and what
 * the host answers reaches the page then too, each copied as a real worker would copy it. So a
 * test decides how late the worker is.
 */
function worker(sport) {
  const toHost = [],
    toPage = [],
    later = [];
  let t = 0;
  const host = new L.LiveHost(
    sport,
    (m) => toPage.push(structuredClone(m)),
    (fn) => later.push(fn),
    () => (t += 1),
  );
  const w = {
    onmessage: null,
    postMessage: (m) => toHost.push(structuredClone(m)),
    terminate() {},
  };
  // `slices`: how many of the host's warm-up slices may run before the page reads again
  const pump = (slices = Infinity) => {
    while (toHost.length || toPage.length || (later.length && slices > 0)) {
      while (toHost.length) host.handle(toHost.shift());
      if (later.length && slices-- > 0) later.shift()();
      while (toPage.length) w.onmessage?.({ data: toPage.shift() });
    }
  };
  return { link: new L.LiveLink(w), pump, warming: () => later.length > 0 };
}
/** Lets the worker answer, the page's own waits (its yields to the browser) run between,
 *  until the promise settles. */
async function settled(pump, p) {
  let done = false;
  const out = Promise.resolve(p).finally(() => (done = true));
  while (!done) {
    pump();
    await new Promise((go) => setImmediate(go));
  }
  return out;
}

/** A game job's first `n` stretches. */
function* first(job, n) {
  let s = job.next();
  for (let i = 0; i < n && !s.done; i++) s = job.next(yield s.value);
}

const footballWorld = () =>
  build.worlds(E)({ name: 'Worker', user: 'Coral Gables', seed: 'live-worker' });
const fixture = { home: 'Coral Gables', away: 'Florida', week: 1, kind: 'nonconference' };
/** The person's thumbs on a football snap: a seeded stick and buttons, a tick at a time. */
function footballPad(seed) {
  let x = seed;
  const r = () => (x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  return (tick) => ({
    tick,
    side: fixture.home,
    sx: Math.round(r() * 200 - 100),
    sz: Math.round(r() * 200 - 100),
    mx: 0,
    mz: 0,
    held: r() < 0.1 ? 1 << Math.floor(r() * 6) : 0,
    pick: -1,
    call: '',
  });
}
/** The person's call on the next snap, whichever side they are on. */
function callFor(g) {
  const on = g.personOn();
  if (!on) return {};
  const ready = g.prepare(),
    { offense } = g.sides();
  return { [on]: on === offense ? g.staffOffense() : g.staffDefense(ready.offense) };
}

test('a football snap played on the worker gives the page every frame, and the same game', () => {
  const w = footballWorld(),
    mA = FB.startMatch(w, { id: 'a', ...fixture, winner: null }),
    mB = FB.startMatch(w, { id: 'a', ...fixture, winner: null }),
    here = new G.LiveFootballGame(mA, [fixture.home], E.matchNumbers(w, mA)),
    there = new G.LiveFootballGame(mB, [fixture.home], E.matchNumbers(w, mB)),
    { link, pump } = worker(G.footballHost);
  here.toss({ heads: !here.tossWon(true) });
  there.toss({ heads: !there.tossWon(true) });
  for (let snap = 0; snap < 6; snap++) {
    if (here.endPeriod() !== there.endPeriod()) assert.fail('the periods agree');
    // on the page: every tick stepped here
    const a = here.play(callFor(here)),
      padA = footballPad(snap + 1),
      framesA = [],
      eventsA = [];
    while (!here.engine.result) {
      const { frame, events } = here.step([padA(here.nextTick)]);
      framesA.push(JSON.stringify(frame));
      eventsA.push(JSON.stringify(events));
    }
    // on the worker: the page asks for a few ticks a frame, the worker a frame or two late
    const b = there.play(callFor(there)),
      padB = footballPad(snap + 1),
      framesB = [],
      eventsB = [];
    assert.deepEqual(b, a, 'the same setup');
    link.start(b);
    let end = null,
      newest = there.engine.now;
    for (let frame = 0; !end && frame < 20000; frame++) {
      const n = Math.min(1 + (frame % 3), link.room),
        inputs = [];
      for (let i = 0; i < n; i++) inputs.push([padB(newest.tick + 1)]);
      link.step(inputs);
      if (frame % 2) pump();
      const got = link.take();
      for (const t of got.ticks) {
        newest = t.frame;
        framesB.push(JSON.stringify(t.frame));
        eventsB.push(JSON.stringify(t.events));
      }
      end = got.end;
    }
    assert.ok(end, 'the snap ends on the worker');
    there.ran(end);
    assert.equal(framesB.length, framesA.length, 'as many ticks');
    assert.deepEqual(framesB, framesA, 'every frame the same');
    assert.deepEqual(eventsB, eventsA, 'every event the same');
    assert.deepEqual(there.snap.inputs, here.snap.inputs, 'the inputs kept the same');
    assert.equal(JSON.stringify(there.engine.now), JSON.stringify(here.engine.now));
    here.finish();
    there.finish();
    assert.equal(JSON.stringify(mB), JSON.stringify(mA), 'the match the same after the snap');
  }
  assert.deepEqual(there.record, here.record, 'the same record');
});

test('the page samples a press only for a tick the worker will play', () => {
  const w = footballWorld(),
    m = FB.startMatch(w, { id: 'b', ...fixture, winner: null }),
    g = new G.LiveFootballGame(m, [fixture.home], E.matchNumbers(w, m)),
    { link, pump } = worker(G.footballHost);
  g.toss({ heads: !g.tossWon(true) });
  link.start(g.play(callFor(g)));
  // the worker stalls: the page may run MAX_CATCH_UP ticks ahead, no more, each input stamped
  // for the tick it is sampled for (the page's `sampleAt`)
  const pad = footballPad(3),
    from = g.engine.now.tick;
  let sampled = 0;
  for (let frame = 0; frame < 10; frame++) {
    const n = Math.min(2, link.room);
    link.step(Array.from({ length: n }, () => [pad(from + ++sampled)]));
  }
  assert.equal(sampled, C.MAX_CATCH_UP, 'no more than the catch-up ahead of the worker');
  assert.equal(link.room, 0);
  assert.throws(() => link.step([[pad(from + sampled + 1)]]), /room/);
  pump();
  const got = link.take();
  assert.equal(got.ticks.length, sampled, 'every sampled input played, each on its own tick');
  got.ticks.forEach((t, i) => {
    assert.equal(t.frame.tick, from + i + 1, 'one tick each');
    assert.equal(t.inputs[0].tick, t.frame.tick, 'played on the tick it was sampled for');
  });
  assert.equal(link.room, C.MAX_CATCH_UP, 'caught up');
});

test('a sim and a game played again from its record come back from the worker as on the page', async () => {
  const w = footballWorld(),
    mA = FB.startMatch(w, { id: 'c', ...fixture, winner: null }),
    mB = FB.startMatch(w, { id: 'c', ...fixture, winner: null }),
    numbers = E.matchNumbers(w, mA),
    here = new G.LiveFootballGame(mA, [fixture.home], numbers),
    there = new G.LiveFootballGame(mB, [fixture.home], numbers),
    { link, pump } = worker(G.footballHost);
  here.toss({ heads: true });
  there.toss({ heads: true });
  here.sim('half');
  assert.equal(await settled(pump, link.drive(there.simming('half'))), undefined, 'the sim ran');
  assert.equal(JSON.stringify(mB), JSON.stringify(mA), 'the same first half');
  assert.equal(there.snaps.length, here.snaps.length);

  // the game played again from its record, on the worker
  const record = JSON.parse(JSON.stringify(here.record)),
    m2 = FB.startMatch(w, { id: 'c', ...fixture, winner: null }),
    again = new G.LiveFootballGame(m2, [fixture.home], numbers),
    replaying = link.drive(G.replaying(again, record));
  await settled(pump, replaying);
  assert.equal(JSON.stringify(m2), JSON.stringify(mA), 'the record plays the same game again');
});

test('football warms up on the worker without touching the game', async () => {
  const w = footballWorld(),
    m = FB.startMatch(w, { id: 'd', ...fixture, winner: null }),
    g = new G.LiveFootballGame(m, [], E.matchNumbers(w, m)),
    had = JSON.stringify(m),
    practice = g.practiceSetups(),
    { link, pump, warming } = worker(G.footballHost);
  assert.equal(JSON.stringify(m), had, 'the practice setups leave the match as it was');
  assert.equal(g.snaps.length, 0);
  assert.ok(practice.length > 1);
  let warmed = false;
  void link.warm({ seen: g.nextSeen(), practice, first: 1 }).then(() => (warmed = true));
  for (let i = 0; i < 100000 && !warmed; i++) {
    pump(1);
    await null;
  }
  assert.ok(warmed, 'the page goes on once the first practice snap is played');
  assert.ok(warming(), 'the rest of the practice still to come');
  // a live snap goes first: no warm-up while one is under way
  link.start(g.play());
  pump(1);
  assert.ok(!warming(), 'warm-up waits on the live snap');
  link.step([[]]);
  pump(0);
  assert.equal(link.take().ticks.length, 1);
  assert.ok(!warming());
  link.stop();
  pump(0);
  assert.ok(warming(), 'and goes on once the snap is over');
  pump();
  assert.ok(!warming(), 'to its end');
  assert.equal(JSON.stringify(m), had, 'practice leaves the match as it was');
});

test('a basketball stretch on the worker is the stretch on the page, its first frame and all', () => {
  const opts = () => ({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    neutral: false,
    seed: 'worker',
    people: ['Home'],
  });
  const here = new HG.HoopsGame(opts()),
    there = new HG.HoopsGame(opts()),
    tapeA = new R.Tape('Home'),
    tapeB = new R.Tape('Home'),
    { link, pump } = worker(R.hoopsHost);
  for (let n = 0; n < 3 && !here.over; n++) {
    const padA = thumbs(n + 5),
      padB = thumbs(n + 5);
    const a = here.begin(),
      e = new HE.HoopsLive();
    e.start(a);
    const framesA = [JSON.stringify(e.now)];
    while (!e.result) {
      e.step([tapeA.take(padA(e.now.tick + 1, 'Home'))]);
      framesA.push(JSON.stringify(e.now));
    }
    tapeA.close();
    here.apply(a, e.result);

    const b = there.begin();
    link.start(b);
    pump();
    let got = link.take(),
      newest = got.first,
      end = null;
    assert.ok(newest, 'the first frame from the worker');
    const framesB = [JSON.stringify(newest)];
    while (!end) {
      const n2 = Math.min(3, link.room),
        inputs = [];
      for (let i = 0; i < n2; i++)
        inputs.push([
          R.Tape.prototype.take.call(new R.Tape('Home'), padB(newest.tick + 1, 'Home')),
        ]);
      link.step(inputs);
      pump();
      got = link.take();
      for (const t of got.ticks) {
        newest = t.frame;
        tapeB.take(t.inputs[0]);
        framesB.push(JSON.stringify(t.frame));
      }
      end = got.end;
    }
    tapeB.close();
    there.apply(b, end);
    assert.deepEqual(framesB, framesA, 'every frame the same');
  }
  same(there, here, 'played on the worker');
  assert.deepEqual(tapeB.record(there), tapeA.record(here), 'the same record');
});

test('a basketball game played again from its record and a sim come back from the worker as on the page', async () => {
  const opts = () => ({
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    neutral: false,
    seed: 'worker-resume',
    people: ['Home'],
  });
  const game = new HG.HoopsGame(opts()),
    tape = new R.Tape('Home');
  play(game, tape, 2, thumbs(9));
  const record = JSON.parse(JSON.stringify(tape.record(game))),
    { link, pump } = worker(R.hoopsHost);
  const again = await settled(pump, link.drive(R.replaying(opts(), record))),
    here = R.replay(opts(), record);
  same(again, here, 'played again on the worker');

  // the sim's first stretches (a whole half is a long run): the same on the worker as here
  R.drive(first(R.finishing(here, 'half'), 2));
  await settled(pump, link.drive(first(R.finishing(again, 'half'), 2)));
  assert.ok(here.simming, 'still simming');
  same(again, here, 'the sim on the worker');
});
