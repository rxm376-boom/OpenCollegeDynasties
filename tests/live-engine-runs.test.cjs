// The live engine on every handoff and toss in the book, one snap each, and the tackler against
// the back (split from live-engine.test.cjs so the parts run side by side).

const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const FE = require(path.resolve(dir, 'live/football-engine.js')),
  S = require(path.resolve(dir, 'live/sample.js'));

function play(engine, setup, most = 6000) {
  engine.start(setup);
  const frames = [engine.now],
    events = [];
  for (let n = 0; n < most && !engine.result; n++) {
    engine.step([]);
    frames.push(engine.now);
    events.push(...engine.events);
  }
  // a false start kills the snap before the ball moves: these tests are about the play, so the
  // down is run again on the next seed, as the game runs it again after the flag
  if (engine.result?.penalty?.foul === 'false-start')
    return play(engine, { ...setup, seed: setup.seed + '+' }, most);
  return { frames, events, result: engine.result };
}

test('football: every handoff and toss in the playbook plays out against the defense lined up on it', () => {
  const P = require(path.resolve(dir, 'plays/index.js'));
  const runs = P.OFFENSE_PLAYS.filter((p) => p.assignments.QB.do === 'hand'),
    calls = P.DEFENSE_CALLS.filter((c) => c.structure !== 'prevent');
  // one play per run scheme and quarterback set, each against a different call
  const seen = new Set(),
    picks = runs.filter((p) => {
      const k = p.concept + p.formation.set;
      return !seen.has(k) && seen.add(k);
    });
  assert.ok(picks.some((p) => p.formation.set === 'under-center'));
  // a man the play leaves unblocked, or one who beats his block, can get to the quarterback
  // before the mesh, as he does in a real game now and then (a rate, so counted over a few
  // snaps of each); every other snap gets the ball to the back
  let blownUp = 0,
    snaps = 0;
  for (const seed of ['pb', 'pc', 'pd'])
    picks.forEach((p, i) => {
      const c = calls[(i * 37) % calls.length],
        { events, result } = play(
          new FE.FootballLive(),
          S.sampleSnap(seed + i, { offensePlay: p.id, defensePlay: c.id }),
        );
      assert.ok(result, `${p.id} against ${c.id} ends`);
      // a man going early kills the snap before the ball (a false start, offside): no play
      if (!events.some((e) => e.t === 'snap')) return;
      snaps++;
      if (events.some((e) => e.t === (p.assignments.QB.toss ? 'pitch' : 'handoff'))) return;
      const hit = events.find((e) => e.t === 'tackle' || e.t === 'big-hit' || e.t === 'sack');
      assert.ok(hit && hit.on === 0, `${p.id} against ${c.id} gets the ball to the back`);
      blownUp++;
    });
  assert.ok(blownUp <= snaps / 20, 'a mesh blown up ' + blownUp + ' of ' + snaps);
});

test('football: a better tackler brings the back down more often', () => {
  const tally = (level) => {
    let broken = 0,
      tries = 0;
    // enough snaps that a few backs reading the field differently can't swing the share
    for (let i = 0; i < 100; i++) {
      const { events } = play(new FE.FootballLive(), S.sampleSnap('tk' + i, {}, level));
      // a tackle missed or broken leaves the back running
      broken += events.filter((e) => e.t === 'broken-tackle' || e.t === 'missed-tackle').length;
      tries += events.filter((e) =>
        ['tackle', 'big-hit', 'broken-tackle', 'missed-tackle'].includes(e.t),
      ).length;
    }
    return broken / tries;
  };
  assert.ok(tally([65, 92]) < tally([92, 65]), 'tackles are decided by the two players');
});
