// The camera across a game's changes of possession (docs/LIVE_GAME.md). The game runner over a
// whole game (halftime, media timeouts, subs, the final, its box and real rates) is checked on the
// run's one whole game, in live-hoops-game.test.cjs.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  G = require(path.resolve(dir, 'live/hoops-game.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  VC = require(path.resolve(dir, 'live/view-camera.js')),
  HC = require(path.resolve(dir, 'live/hoops-camera.js'));

const input = (side, tick, o = {}) => ({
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

test('the camera: across a game of stretches, a change of possession spins the camera round smoothly, never a cut', () => {
  for (const cam of ['game', 'close']) {
    const g = new G.HoopsGame({
      home: S.sampleTeam('Home', 76),
      away: S.sampleTeam('Away', 74),
      seed: 'flips',
      people: ['Home'],
      idleHelp: ['Home'],
    });
    const c = new HC.HoopsCamera(HC.defaultSettings(cam));
    let flips = 0,
      worst = 0,
      off = 0,
      seen = 0;
    for (let st = 0; st < 24 && !g.over; st++) {
      const setup = g.setup(),
        e = new HE.HoopsLive();
      e.start(setup);
      c.cut();
      let last = null,
        poss = null;
      for (let n = 0; n < 20000 && !e.result; n++) {
        e.step([input('Home', e.now.tick + 1)]);
        const f = e.now,
          me = f.players.findIndex((p) => p.controlled),
          pose = c.update({ frame: f, me, team: 'Home', aspect: 16 / 9 }, 1 / 60);
        if (poss && f.possession && f.possession !== poss) flips++;
        poss = f.possession || poss;
        if (last) worst = Math.max(worst, Math.hypot(...pose.pos.map((v, k) => v - last[k])));
        last = pose.pos;
        if (n < 30 || me < 0) continue;
        for (const p of [
          [f.players[me].x, 1, f.players[me].z],
          [f.ball.x, f.ball.y, f.ball.z],
        ]) {
          const s = VC.project(pose.pos, pose.look, pose.fov, 16 / 9, p);
          seen++;
          if (!(s.front && Math.abs(s.x) <= 1.05 && Math.abs(s.y) <= 1.05)) off++;
        }
      }
      assert.ok(e.result, 'the stretch ends');
      g.apply(setup, e.result);
    }
    assert.ok(flips >= 3, `${cam}: ${flips} changes of possession`);
    // a spin covers the court in 0.6 s: fast, but every frame a small part of it
    assert.ok(worst < 3.5, `${cam}: ${worst.toFixed(2)} m in a frame at most`);
    assert.ok(off <= seen * 1e-4, `${cam}: off the picture ${off} of ${seen}`);
  }
});

test('manual basketball substitutions wait for a legal stop and survive record replay', () => {
  const R = require(path.resolve(dir, 'live/hoops-record.js'));
  const { play, same } = require('./live-hoops-play.cjs');
  const options = {
    home: S.sampleTeam('Home', 76),
    away: S.sampleTeam('Away', 74),
    people: ['Home'],
    idleHelp: ['Home'],
    autoSubs: [],
    seed: 'pause-swap',
  };
  const g = new G.HoopsGame(options),
    tape = new R.Tape('Home'),
    setup = g.begin(),
    floor = g.floor.Home.slice(),
    bench = g.enterable('Home'),
    out = floor[0],
    incoming = bench[1].id;
  assert.equal(g.requestSwap('Away', out, incoming), false);
  assert.equal(g.requestSwap('Home', out, floor[1]), false);
  assert.equal(g.requestSwap('Home', out, bench[0].id), true);
  assert.equal(g.requestSwap('Home', out, incoming), true);
  assert.equal(g.pendingSubs.length, 1);
  assert.deepEqual(g.floor.Home, floor);
  const e = new HE.HoopsLive();
  e.start(setup);
  while (!e.result) e.step([tape.take(input('Home', e.now.tick + 1))]);
  tape.close();
  g.apply(setup, e.result);
  for (let n = 0; !g.floor.Home.includes(incoming) && n < 40; n++)
    play(g, tape, 1, (tick, side) => input(side, tick));
  assert.ok(g.floor.Home.includes(incoming));
  assert.ok(!g.floor.Home.includes(out));
  assert.equal(g.pendingSubs.length, 0);
  assert.equal(new Set(g.floor.Home).size, 5);
  const record = JSON.parse(JSON.stringify(R.recordOf(g, [tape])));
  same(g, R.replay(options, record), 'queued substitution');
});

test('basketball box scores include current stretch credits once, with elapsed minutes', () => {
  const T = require(path.resolve(dir, 'hoops/types.js'));
  const game = new G.HoopsGame({
    home: S.sampleTeam('Home'),
    away: S.sampleTeam('Away'),
    people: ['Home'],
    seed: 'pause-box',
  });
  const setup = game.begin();
  const live = new HE.HoopsLive();
  live.start(setup);
  const first = live.frame();
  const scorer = live.st.players[0];
  live.st.tick += 300;
  live.st.clock -= 300;
  live.credit(scorer, T.PTS, 3);
  live.credit(scorer, T.FGM);
  live.credit(scorer, T.FGA);
  live.credit(scorer, T.TPM);
  live.credit(scorer, T.TPA);
  live.creditTeam('Away', T.TOV);
  live.st.score.Home += 3;
  const now = live.frame();

  assert.deepEqual(first.stats.credits, [], 'previous frames stay independent of new credits');
  assert.equal(game.boxScore(first).home.total[T.PTS], 0);
  const { home, away } = game.boxScore(now);
  const player = home.rows.find(({ player }) => player.id === scorer.id);
  assert.equal(player.secondsPlayed, 5);
  assert.equal(player.line[T.PTS], 3);
  assert.equal(home.byPeriod[0], 3);
  assert.equal(home.total[T.TPM], 1);
  assert.equal(away.total[T.TOV], 1);
  assert.equal(game.box[scorer.id][T.PTS], 0, 'a preview leaves the record intact');

  live.finish();
  game.apply(setup, live.result);
  assert.equal(game.boxScore(now).home.total[T.PTS], 3);
  assert.equal(game.boxScore(now).away.total[T.TOV], 1);
  assert.equal(
    game.boxScore(now).home.rows.find(({ player }) => player.id === scorer.id).secondsPlayed,
    5,
  );
});

test('a saved minutes plan sets live starters and regulates court time at legal stops', () => {
  const HL = require(path.resolve(dir, 'hoops/live.js')),
    roster = S.sampleTeam('Home').roster.map((r) => r.player),
    order = [...roster.slice(5), ...roster.slice(0, 5)].map((p) => p.id),
    targets = Object.fromEntries(
      order.map((id, i) => [id, [12, 40, 40, 34, 26, 28, 14, 6, 0, 0][i]]),
    ),
    home = HL.liveTeam(
      {
        conferences: [{ teams: ['Home'] }],
        players: roster,
        programs: {
          Home: { rotation: order, minuteTargets: targets, style: S.sampleTeam('Home').style },
        },
      },
      'Home',
    ),
    options = {
      home,
      away: S.sampleTeam('Away'),
      people: ['Home'],
      seed: 'rotation',
      neutral: false,
    };
  assert.deepEqual(new Set(home.starters), new Set(order.slice(0, 5)));
  assert.deepEqual(home.minutes, targets);
  // Give the game runner identical clock segments, alternating legal stoppages with makes.
  // This exercises rotation decisions and the box without making any assumptions about scoring.
  for (const staff of [true, false]) {
    const g = new G.HoopsGame({ ...options, autoSubs: staff ? ['Home'] : [] });
    for (let stop = 1; !g.over; stop++) {
      const setup = g.begin(),
        before = [...g.floor.Home],
        clock = setup.clock - 30;
      const subs = stop % 2 === 0;
      const brk = g.apply(setup, {
        credits: [],
        teamCredits: [],
        seconds: 30,
        energy: {},
        swaps: {},
        calls: setup.calls,
        next: {
          ball: 'Home',
          restart: subs ? 'inbound-backcourt' : 'after-make',
          at: { x: 0, z: 0 },
        },
        after: { ...setup, clock, score: { Home: 1, Away: 0 } },
        last: { frame: { tick: stop }, bodies: [] },
        periodOver: clock === 0,
        tip: 'Home',
        subs,
        timeout: '',
      });
      if (!subs && !brk) assert.deepEqual(g.floor.Home, before);
    }
    const played = g.setup().played;
    for (const [i, id] of order.entries()) {
      const minutes = played[id] / 60;
      if (!staff) assert.equal(minutes, i < 5 ? 40 : 0);
      else if (!targets[id]) assert.equal(minutes, 0);
      else
        assert.ok(
          Math.abs(minutes - targets[id]) <= 2,
          `${id}: ${minutes} of ${targets[id]} minutes`,
        );
    }
  }
});
