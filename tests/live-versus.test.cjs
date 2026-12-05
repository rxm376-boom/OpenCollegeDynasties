// Online head to head on the live engine (docs/LIVE_GAME.md, online head to head): rollback over
// a made-up network that is slow, uneven and loses messages, the input packing both records and
// the wire share, and whole versus games of both sports played on two devices at once.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { dir, thumbs } = require('./live-hoops-play.cjs');
const N = require(path.resolve(dir, 'live/netplay.js')),
  TP = require(path.resolve(dir, 'live/tape.js')),
  HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  G = require(path.resolve(dir, 'live/hoops-game.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  K = require(path.resolve(dir, 'live/run.js'));

/** A network between two devices: each message lands after `ms()` and some never do. */
function network(seed, { ms, lose = 0 }) {
  let x = seed;
  const r = () => (x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  const queue = [];
  return {
    send(to, msg, now) {
      if (r() < lose) return;
      // a copy, as the wire would carry it
      queue.push({ to, at: now + ms(r), msg: JSON.parse(JSON.stringify(msg)) });
    },
    deliver(now, hand) {
      queue.sort((a, b) => a.at - b.at);
      while (queue.length && queue[0].at <= now) {
        const m = queue.shift();
        hand(m.to, m.msg);
      }
    },
  };
}

const hoopsGame = (seed) =>
  new G.HoopsGame({
    home: S.sampleTeam('Home', 78),
    away: S.sampleTeam('Away', 75),
    neutral: false,
    seed,
    people: ['Home', 'Away'],
  });

/**
 * One stretch played on two devices over `net`, each running its screen at its own frame rate.
 * Returns both devices' engines and rollbacks once both have finished it.
 */
function twoDevices(setup, net, { frames = [16.4, 17.1], delays = [3, 3] } = {}) {
  const sides = ['Home', 'Away'],
    pads = [thumbs(5), thumbs(9)];
  const devices = sides.map((me, k) => {
    const e = new HE.HoopsLive();
    e.start(setup);
    const d = { e, next: 0, pace: { acc: 0 } };
    d.rb = new N.Rollback({
      sim: N.engineSim(e),
      stretch: 0,
      me,
      them: sides[1 - k],
      delay: delays[k],
      send: (msg) => net.send(1 - k, msg, d.clock),
    });
    return d;
  });
  let now = 0;
  for (let step = 0; step < 200000; step++) {
    now += 1;
    net.deliver(now, (to, msg) => devices[to].rb.receive(msg));
    devices.forEach((d, k) => {
      d.clock = now;
      if (now < d.next) return;
      d.next = now + frames[k];
      const { ticks } = K.pace(d.pace, frames[k] / 1000);
      if (d.rb.over) {
        if (!d.rb.delivered) d.rb.flush();
        return;
      }
      d.rb.advance(ticks, (t) => pads[k](t, sides[k]));
    });
    if (devices.every((d) => d.rb.over && d.rb.delivered)) break;
  }
  return devices;
}

test('one packing for records and the wire: inputs come back as the engine reads them', () => {
  const pad = thumbs(7),
    list = [];
  for (let t = 1; t <= 3000; t++) {
    const i = pad(t, 'Home');
    if (t % 500 === 0) i.cmd = 7;
    if (t === 900) i.sx = 3.6; // a fraction is read whole
    if (t === 901) i.call = 'set:uclaé'; // nothing past plain text reaches the engine
    if (t > 1200 && t < 2200) {
      i.sx = Math.round(80 * Math.cos(t / 40));
      i.sz = Math.round(80 * Math.sin(t / 40));
    }
    list.push(K.cleanInput(i));
  }
  const packed = TP.packInputs(list),
    back = TP.unpackInputs(packed, 'Home', 5000, 1);
  // a turning stick costs about a byte a tick
  assert.ok(atob(packed).length < 3000 * 1.6, `${atob(packed).length} bytes`);
  assert.equal(back.length, list.length);
  back.forEach((b, k) => assert.deepEqual(b, list[k], `tick ${k + 1}`));
  assert.equal(list[899].sx, 4);
  assert.equal(list[900].call, 'set:ucla');
  // a tick with nothing done is the engine's rest
  assert.deepEqual(TP.unpackInputs(TP.packInputs([TP.rest(1, 'Home')]), 'Home', 9, 1), [
    TP.rest(1, 'Home'),
  ]);
  for (const bad of [42, 'not base64!', btoa(String.fromCharCode(128, 1)), btoa('\x01\x05\x7f')])
    assert.throws(() => TP.unpackInputs(bad, 'Home', 100), /not valid/);
  assert.throws(() => TP.unpackInputs(packed, 'Home', 2999), /not valid/, 'past the most ticks');
});

test('rollback: a slow, uneven, lossy link plays the same stretch on both devices', () => {
  const game = hoopsGame('net-1'),
    setup = game.begin(),
    // 40 to 160 ms each way, one message in ten lost
    net = network(3, { ms: (r) => 40 + r() * 120, lose: 0.1 }),
    [a, b] = twoDevices(setup, net);
  assert.ok(a.rb.over && b.rb.over, 'both finish the stretch');
  assert.deepEqual(a.e.result, b.e.result, 'the same result');
  assert.deepEqual(a.e.now, b.e.now, 'the same last frame');
  for (const side of ['Home', 'Away'])
    assert.deepEqual(a.rb.inputs(side), b.rb.inputs(side), `the same ${side} inputs`);
  assert.ok(a.rb.rewinds + b.rb.rewinds > 0, 'the link was slow enough to play ticks again');
  assert.ok(a.rb.deepest <= N.WINDOW && b.rb.deepest <= N.WINDOW, 'never past the window');
  assert.ok(!a.rb.diverged && !b.rb.diverged, 'every frame check matched');
  // the inputs both kept play the stretch again on one engine, exactly
  const e = new HE.HoopsLive();
  e.start(setup);
  const home = a.rb.inputs('Home'),
    away = a.rb.inputs('Away');
  for (let k = 0; k < home.length && !e.result; k++) e.step([home[k], away[k]]);
  assert.deepEqual(e.now, a.e.now, 'a replay of the kept inputs ends the same');
});

test('rollback: within the delay nothing is played twice, and different delays agree', () => {
  const game = hoopsGame('net-2'),
    setup = game.begin(),
    net = network(4, { ms: () => 20 }),
    [a, b] = twoDevices(setup, net, { delays: [3, 5], frames: [16.67, 16.67] });
  assert.equal(a.rb.rewinds + b.rb.rewinds, 0, 'inputs always in before they were needed');
  assert.deepEqual(a.e.now, b.e.now);
  assert.equal(N.delayFor(30), 2);
  assert.equal(N.delayFor(100), 4);
  assert.equal(N.delayFor(0), N.MIN_DELAY);
  assert.equal(N.delayFor(1000), N.MAX_DELAY);
});

// ---- whole games on two devices

const E = require(path.resolve(dir, 'engine.js')),
  FB = require(path.resolve(dir, 'football.js')),
  V = require(path.resolve(dir, 'live/versus.js')),
  FV = require(path.resolve(dir, 'live/football-versus.js')),
  HV = require(path.resolve(dir, 'live/hoops-versus.js')),
  R = require(path.resolve(dir, 'live/hoops-record.js'));
const build = require('./dynasty-build.cjs');

/** A person at a device: decides each stop after a moment, a little differently each time. */
function person(seed, choose) {
  let x = seed;
  const r = () => (x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  return { r, choose: (v, flow) => choose(v, flow, r) };
}

/**
 * Two devices playing one versus game over `net` until both are over (or `until`). `make(k)`
 * builds a device's flow; `people` decide stops; `script(now, devices)` can break things.
 */
function versusGame({ make, rebuild, sides, net, people, frames = [16.4, 17.1], until, script }) {
  let now = 0;
  const pads = [thumbs(21), thumbs(34)];
  const device = (k) => {
    const d = { k, next: 0, pace: { acc: 0 }, wait: 0, offline: false };
    d.v = new V.Versus({
      flow: make(k),
      me: sides[k],
      them: sides[1 - k],
      now: () => now,
      send: (msg) => !d.offline && net.send(1 - k, msg, now),
      rebuild: (rec) => rebuild(k, rec),
    });
    return d;
  };
  const devices = [device(0), device(1)];
  devices.forEach((d) => d.v.hello());
  for (let step = 0; step < 40_000_000 && !(until && until(devices)); step++) {
    now += 1;
    net.deliver(now, (to, msg) => {
      const d = devices[to];
      if (!d.offline) void d.v.receive(msg);
    });
    script?.(now, devices, device);
    for (const d of devices) {
      if (d.offline || now < d.next) continue;
      d.next = now + frames[d.k];
      const v = d.v;
      const { ticks } = K.pace(d.pace, frames[d.k] / 1000);
      if (v.mineToDecide) {
        if (!d.wait) d.wait = now + 300 + people[d.k].r() * 2500;
        else if (now >= d.wait) {
          d.wait = 0;
          void v.decide(people[d.k].choose(v, v.flow));
        }
      }
      v.frame(ticks, (t) => pads[d.k](t, sides[d.k]));
    }
    if (devices.every((d) => d.v.phase === 'over' || d.offline)) break;
  }
  return devices;
}

const footballPerson = (seed) =>
  person(seed, (v, flow, r) => {
    const stop = v.stop,
      g = flow.g;
    switch (stop.kind) {
      case 'toss':
        return { heads: r() < 0.5 };
      case 'pick':
        return r() < 0.5 ? { pick: 'defer', left: r() < 0.5 } : { pick: 'receive' };
      case 'flag':
        return { accept: r() < 0.5 };
      case 'call':
        if (r() < 0.04 && g.canTimeout(v.me)) return { timeout: true };
        return flow.fallback(stop, v.me);
    }
    return {};
  });
const hoopsPerson = (seed) =>
  person(seed, (v, flow, r) => {
    const stop = v.stop,
      game = flow.game,
      cmds = [];
    if (stop.kind === 'ready') return {};
    // a foul-out gets the bench's first man; now and then a sub or a new defense
    for (const s of game.suggested.filter((x) => x.team === v.me))
      cmds.push({ op: 'swap', out: s.out, in: s.in });
    if (r() < 0.3) cmds.push({ op: 'call', call: r() < 0.5 ? 'defense:zone-23' : 'pace:push' });
    // on the sheet each change shows at once; the part is everything done there
    if (r() < 0.5) {
      for (const c of cmds) flow.preview(c);
      return flow.part();
    }
    return { cmds };
  });

function footballMatch(seed) {
  const w = build.worlds(E)({ name: 'Versus', user: 'Coral Gables', seed: 'versus-fb' });
  const g = {
    id: 'vs',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  };
  return () => {
    const m = FB.startMatch(w, g);
    m.seed = seed;
    return m;
  };
}
const numberOf = (id) => (id.length * 7) % 99;

test('football online: two devices play the same game over a bad link, and its record replays it', () => {
  const match = footballMatch('fb-versus-1'),
    sides = ['Coral Gables', 'Florida'],
    make = () => new FV.FootballFlow(match(), sides, numberOf),
    net = network(11, { ms: (r) => 30 + r() * 90, lose: 0.05 }),
    // the first quarter and into the second
    devices = versusGame({
      make,
      rebuild: (k, rec) => FV.FootballFlow.from(match(), sides, numberOf, rec),
      sides,
      net,
      people: [footballPerson(1), footballPerson(2)],
      until: (ds) =>
        ds.every(
          (d) => d.v.flow.m.quarter >= 2 && d.v.phase === 'stop' && d.v.stop.kind === 'call',
        ),
    });
  const [a, b] = devices.map((d) => d.v);
  assert.ok(!a.diverged && !b.diverged, 'every frame check matched');
  assert.equal(a.k, b.k, 'the same stops');
  const ra = a.flow.record(),
    rb = b.flow.record();
  assert.deepEqual(ra, rb, 'the same record on both devices');
  assert.equal(ra.game.quarterSeconds, FB.LIVE_QUARTER_SECONDS);
  assert.equal(JSON.stringify(a.flow.m), JSON.stringify(b.flow.m), 'the same game');
  const snaps = ra.game.steps.filter((s) => s.inputs);
  assert.ok(snaps.length > 10, `${snaps.length} snaps played`);
  assert.ok(
    snaps.every((s) => Object.keys(s.calls).length === 2),
    'both people called every snap',
  );
  assert.ok(ra.game.toss, 'the visitors called the toss');
  // the record alone plays the same game again to the same stop: what a device coming back
  // plays, and what a league keeps
  const again = FV.FootballFlow.from(match(), sides, numberOf, JSON.parse(JSON.stringify(ra)));
  assert.deepEqual(again.next(), a.flow.next());
  assert.equal(JSON.stringify(again.m), JSON.stringify(a.flow.m));
});

const hoopsOpts = (seed, autoSubs = []) => ({
  home: S.sampleTeam('Home', 78),
  away: S.sampleTeam('Away', 75),
  neutral: false,
  seed,
  people: ['Home', 'Away'],
  autoSubs,
});

test('basketball online: breaks and subs stop both devices, play runs on, and the record replays it', () => {
  const sides = ['Home', 'Away'],
    // Away's staff only suggests: a foul-out or a tired man stops the game for its person
    opts = hoopsOpts('hoops-versus-1', ['Home']),
    kinds = new Set(),
    net = network(12, { ms: (r) => 25 + r() * 80, lose: 0.05 });
  const devices = versusGame({
    make: (k) => Object.assign(new HV.HoopsFlow(opts), { me: sides[k] }),
    rebuild: (k, rec) => Object.assign(HV.HoopsFlow.from(opts, rec), { me: sides[k] }),
    sides,
    net,
    people: [hoopsPerson(3), hoopsPerson(4)],
    until: (ds) => {
      for (const d of ds)
        if (d.v.stop) kinds.add(d.v.stop.kind + ':' + (d.v.stop.info?.kind ?? ''));
      return (
        ds.every((d) => d.v.phase === 'stop' && d.v.k >= 4) &&
        [...kinds].some((k) => k.startsWith('break:'))
      );
    },
  });
  const [a, b] = devices.map((d) => d.v);
  assert.ok(!a.diverged && !b.diverged, 'every frame check matched');
  assert.equal(a.k, b.k);
  assert.ok(a.s > a.k, `play ran on through dead balls: ${a.s} stretches, ${a.k} stops`);
  assert.ok(
    [...kinds].some((k) => k.startsWith('break:')),
    [...kinds].join(),
  );
  const ra = a.flow.record();
  assert.deepEqual(ra, b.flow.record(), 'the same record on both devices');
  assert.deepEqual(Object.keys(ra.game.sides).sort(), sides.slice().sort());
  const again = HV.HoopsFlow.from(opts, JSON.parse(JSON.stringify(ra)));
  assert.deepEqual(again.next(), a.flow.next());
  assert.equal(JSON.stringify(again.game), JSON.stringify(a.flow.game));
  // what the season keeps: the game part, played again and finished by the staffs
  const final = R.replay(opts, JSON.parse(JSON.stringify(ra.game)), true);
  assert.ok(final.over, 'the staffs finish what the people left');
});

test('online: a device that drops and comes back, or reloads, catches up and plays on', () => {
  const match = footballMatch('fb-versus-2'),
    sides = ['Coral Gables', 'Florida'],
    make = () => new FV.FootballFlow(match(), sides, numberOf),
    net = network(13, { ms: (r) => 30 + r() * 60 }),
    marks = {};
  const devices = versusGame({
    make,
    rebuild: (k, rec) => FV.FootballFlow.from(match(), sides, numberOf, rec),
    sides,
    net,
    people: [footballPerson(5), footballPerson(6)],
    script: (now, ds, device) => {
      const [a, b] = ds;
      // in the middle of a snap Florida's device goes quiet past the fill, then comes back
      if (!marks.drop && a.v.s >= 4 && a.v.phase === 'stretch') marks.drop = now;
      if (marks.drop && now === marks.drop) b.offline = true;
      if (marks.drop && now === marks.drop + 10_000) {
        marks.filled = a.v.solo === false && marks.away;
        b.offline = false;
        b.v.hello();
      }
      if (marks.drop && now > marks.drop && now < marks.drop + 10_000 && a.v.away)
        marks.away = true;
      // later its page reloads: a new device that knows only the start
      if (!marks.reload && a.v.s >= 10 && a.v.phase === 'stop') {
        marks.reload = now;
        ds[1] = device(1);
        ds[1].v.hello(true);
      }
    },
    until: (ds) => ds.every((d) => d.v.s >= 16 && d.v.phase === 'stop' && d.v.stop.kind === 'call'),
  });
  const [a, b] = devices.map((d) => d.v);
  assert.ok(marks.away, 'Coral Gables saw Florida away');
  assert.ok(marks.reload, 'the page reloaded');
  assert.ok(!a.solo && !b.solo, 'nobody was gone long enough for a staff to take over');
  assert.ok(!a.diverged && !b.diverged);
  assert.equal(a.k, b.k);
  assert.deepEqual(a.flow.record(), b.flow.record(), 'the same game on both after catching up');
});

test('online: a person away too long gets their staff, and finds the game gone on without them', () => {
  const match = footballMatch('fb-versus-3'),
    sides = ['Coral Gables', 'Florida'],
    net = network(14, { ms: () => 40 }),
    marks = {};
  const devices = versusGame({
    make: () => new FV.FootballFlow(match(), sides, numberOf),
    rebuild: (k, rec) => FV.FootballFlow.from(match(), sides, numberOf, rec),
    sides,
    net,
    people: [footballPerson(7), footballPerson(8)],
    script: (now, ds) => {
      const [a, b] = ds;
      if (!marks.drop && a.v.s >= 3 && a.v.phase === 'stop') {
        marks.drop = now;
        b.offline = true;
      }
      if (marks.drop && now === marks.drop + 70_000) {
        b.offline = false;
        b.v.hello();
      }
    },
    until: (ds) =>
      ds[0].v.s >= 8 && ds[1].v.gone && ds[0].v.phase === 'stop' && ds[0].v.stop.kind === 'call',
  });
  const [a, b] = devices.map((d) => d.v);
  assert.ok(a.solo, "Florida's staff took over on Coral Gables' device");
  assert.deepEqual(a.flow.people, ['Coral Gables']);
  assert.ok(b.gone && b.phase === 'over', 'Florida came back to a game that went on without it');
  const steps = a.flow.record().game.steps;
  assert.ok(
    steps.some((s) => s.leave === 'Florida'),
    'the record says when the staff took over',
  );
  assert.ok(
    steps.filter((s) => s.inputs).at(-1).calls.Florida === undefined,
    'Florida calls nothing once its staff has it',
  );
});
