// Football's instant replay plays the frames the snap already showed (played-frames.ts) instead
// of playing the snap again: the frames kept from live play must be the replay's, tick for tick.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const build = require('./dynasty-build.cjs'),
  dir = build();
const E = require(path.resolve(dir, 'engine.js'));
const FB = require(path.resolve(dir, 'football.js')),
  G = require(path.resolve(dir, 'live/football-game.js')),
  P = require(path.resolve(dir, 'live/played-frames.js')),
  { FootballReel, footballStance } = require(path.resolve(dir, 'live/football-reel.js')),
  { sampleSnap } = require(path.resolve(dir, 'live/sample.js')),
  { FootballLive } = require(path.resolve(dir, 'live/football-engine.js'));

test('the frames a snap showed live are its replay, tick for tick, and only wanted snaps stay kept', () => {
  const w = build.worlds(E)({ name: 'Replay', user: 'Coral Gables', seed: 'replay-frames' });
  const m = FB.startMatch(w, {
    id: 'replay-fixture',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
  const game = new G.LiveFootballGame(m, [], E.matchNumbers(w, m));
  game.homeFirst = -1;
  let rebuilt = 0;
  const played = new P.PlayedFrames((rec) => {
    rebuilt++;
    return G.snapFrames(rec);
  });
  const recs = [];
  for (let n = 0; n < 4; n++) {
    if (game.endPeriod()) continue;
    const off = game.staffOffense();
    game.begin(game.setup({ offense: off, defense: game.staffDefense(off) }));
    // as the screen keeps them: the first frame, then each tick's
    const frames = [game.engine.now],
      events = [];
    for (let t = 0; t < 6000 && !game.engine.result; t++) {
      events.push(...game.step([]).events);
      frames.push(game.engine.now);
    }
    const rec = game.snap;
    played.keep(rec, frames, events);
    recs.push(rec);
    game.finish();
    const again = G.snapFrames(rec);
    assert.deepEqual(frames, again.frames, `snap ${n}: the kept frames are the replay's`);
    assert.deepEqual(events, again.events, `snap ${n}: and so are its events`);
  }
  // a kept snap replays without playing it again; one let go is rebuilt from its inputs once
  played.only([recs[3]]);
  assert.ok(played.has(recs[3]) && !played.has(recs[0]));
  played.of(recs[3]);
  assert.equal(rebuilt, 0);
  const a = played.of(recs[0]),
    b = played.of(recs[0]);
  assert.equal(rebuilt, 1);
  assert.equal(a, b);
});

test('football pose, stance, official and grip samples survive replay and online rollback', () => {
  const engine = new FootballLive();
  engine.start(sampleSnap('foot-work', { tick: 480 }));
  const reel = new FootballReel();
  const frames = [engine.now];
  reel.reset(frames[0]);
  for (let i = 0; i < 145; i++) {
    engine.step([]);
    frames.push(engine.now);
    reel.push(engine.now);
  }
  const expect = (
    { id, move, instance, since, dir, cursor, x, y, z, facing, vx, vz, blend, partner },
    frame,
    slot,
  ) => ({
    id,
    move,
    instance,
    since,
    dir,
    cursor,
    x,
    y,
    z,
    facing,
    vx,
    vz,
    blend,
    partner,
    stance:
      move === 'stance-two'
        ? footballStance(frame.kind, frame.eligible, frame.ball.holder, frame.ball.anchor, slot)
        : undefined,
  });
  const verify = () => {
    for (const frame of frames.filter((_, i) => i % 4 === 0)) {
      for (const p of frame.players)
        assert.deepEqual(reel.footFrame(frame.tick, p.slot), expect(p, frame, p.slot));
      frame.officials.forEach((m, index) => {
        assert.deepEqual(reel.officialFrame(frame.tick, index), m);
      });
      const { x, y, z, holder, anchor, segment } = frame.ball;
      assert.deepEqual(reel.gripFrame(frame.tick), { x, y, z, holder, anchor, segment });
    }
  };
  verify();
  const rewind = 515;
  reel.keepBefore(rewind);
  assert.equal(reel.footFrame(rewind, 0), undefined);
  assert.equal(reel.officialFrame(rewind, 0), undefined);
  assert.equal(reel.gripFrame(rewind), undefined);
  for (const frame of frames.filter((f) => f.tick >= rewind)) reel.push(frame);
  verify();
  assert.equal(reel.footFrame(479, 0), undefined);
  assert.equal(reel.footFrame(483, 22), undefined);
});
