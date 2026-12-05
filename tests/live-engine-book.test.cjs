// The live engine on every pass, screen, option and run-pass option in the book, one snap each,
// run by the AI with nobody at the controls (split from live-engine.test.cjs so the two run side
// by side).
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const { look, watch } = require('./football-readout.cjs');
const FE = require(path.resolve(dir, 'live/football-engine.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  ST = require(path.resolve(dir, 'statistics.js'));

function play(engine, setup, most = 6000) {
  engine.start(setup);
  const frames = [engine.now],
    events = [],
    looks = [];
  // (the play-by-play's looks at the throws, the pocket going and the passer taking off: `football-readout`)
  let snapTick = 0;
  const watched = {};
  for (let n = 0; n < most && !engine.result; n++) {
    engine.step([]);
    frames.push(engine.now);
    events.push(...engine.events);
    for (const ev of engine.events) {
      if (ev.t === 'snap') snapTick = ev.tick;
      if (ev.t === 'throw' || ev.t === 'catch' || ev.t === 'sack' || ev.t === 'interception')
        looks.push(look(engine, ev, snapTick));
    }
    watch(engine, watched, snapTick, looks);
  }
  // a false start kills the snap before the ball moves: these tests are about the play, so the
  // down is run again on the next seed, as the game runs it again after the flag
  if (engine.result?.penalty?.foul === 'false-start')
    return play(engine, { ...setup, seed: setup.seed + '+' }, most);
  return { frames, events, looks, result: engine.result };
}

// Every play in the book, run by the AI with nobody at the controls (docs/LIVE_GAME.md track 4).
const BOOK = (() => {
  const P = require(path.resolve(dir, 'plays/index.js'));
  const calls = P.DEFENSE_CALLS.filter((c) => c.structure !== 'prevent');
  return P.OFFENSE_PLAYS.filter((p) => p.assignments.QB.do !== 'hand').map((p, i) => {
    const c = calls[(i * 37 + 11) % calls.length],
      engine = new FE.FootballLive();
    const { events, looks, result } = play(
      engine,
      S.sampleSnap('book' + i, { offensePlay: p.id, defensePlay: c.id }),
    );
    // a snap off the passer's hands (`takeSnap`): his fumble before he ever has it
    const muffed = engine.s.last < 0 && engine.s.fumbledBy === engine.s.qbSlot;
    return { p, c, events, looks, result, backward: engine.s.backward, muffed };
  });
})();
// the loop's passing numbers are read from these snaps (`football-readout`)
require('./football-readout.cjs')(
  'football-book',
  BOOK.map((b) => ({ event: b.result?.event, events: b.events, looks: b.looks })),
);
const credit = (e, k, id) =>
  e.credits
    .filter((c) => c[2] === ST.STAT_KEYS.indexOf(k) && (!id || c[0] === id))
    .reduce((n, c) => n + c[3], 0);

test('football: every pass, screen, option and run-pass option in the book plays out to a whistle', () => {
  const PASS = ['completion', 'incomplete', 'interception', 'sack', 'scramble'];
  for (const { p, c, events, result, backward, muffed } of BOOK) {
    const at = `${p.id} against ${c.id}`,
      qb = p.assignments.QB;
    assert.ok(result, `${at} ends`);
    const type = result.event.type;
    if (muffed) continue;
    if (qb.do === 'pass') {
      // a throw that goes level or backward is a lateral, a run by whoever ends up with it
      assert.ok(
        backward ? type === 'run' : PASS.includes(type),
        `${at}: a dropback ends as a pass, a sack, a scramble or a lateral`,
      );
      if (['completion', 'incomplete', 'interception'].includes(type))
        assert.ok(
          events.some((e) => e.t === 'throw'),
          `${at}: the ball is thrown`,
        );
    }
    if (qb.do === 'option' && qb.kind !== 'shovel')
      assert.equal(type, 'run', `${at}: an option is a run, whoever keeps it`);
    if (qb.do === 'rpo') assert.ok(['run', ...PASS].includes(type), `${at}: hand, keep or throw`);
    if (qb.do === 'kneel') assert.equal(type, 'kneel');
    if (qb.do === 'spike') assert.equal(type, 'spike');
  }
  // across the book every way a pass can end happens
  const seen = new Set(BOOK.map((b) => b.result.event.type));
  for (const t of PASS) assert.ok(seen.has(t), `somewhere in the book a pass ends in a ${t}`);
});

test('football: the option reads give, keep and pitch, and a run-pass option hands it, keeps it or throws it', () => {
  const how = (events) =>
    events.some((e) => e.t === 'throw')
      ? 'throw'
      : events.some((e) => e.t === 'pitch')
        ? 'pitch'
        : events.some((e) => e.t === 'handoff')
          ? 'give'
          : 'keep';
  const options = BOOK.filter((b) => b.p.assignments.QB.do === 'option'),
    rpos = BOOK.filter((b) => b.p.assignments.QB.do === 'rpo');
  const o = new Set(options.map((b) => how(b.events))),
    r = new Set(rpos.map((b) => how(b.events)));
  for (const k of ['give', 'keep', 'pitch']) assert.ok(o.has(k), `an option ${k}s`);
  for (const k of ['give', 'throw']) assert.ok(r.has(k), `a run-pass option can ${k}`);
});

test('football: a pass writes the credits the box score reads', () => {
  const kinds = new Set();
  for (const { result, events } of BOOK) {
    const e = result.event;
    if (!['completion', 'incomplete', 'interception', 'sack'].includes(e.type)) continue;
    kinds.add(e.type);
    const passer = result.event.credits.find((c) => c[2] === ST.STAT_KEYS.indexOf('passAttempts'));
    if (e.type === 'sack') {
      assert.equal(credit(e, 'passAttempts'), 0, 'a sack is no attempt');
      assert.equal(credit(e, 'rushAttempts'), 1, 'a sack is a carry for the passer');
      assert.equal(credit(e, 'rushYards'), e.gain);
      assert.ok(e.gain <= 0, 'a sack loses ground');
      continue;
    }
    assert.ok(passer, `${e.type}: the passer is credited an attempt`);
    assert.equal(credit(e, 'passAttempts'), 1);
    const thrown = events.find((x) => x.t === 'throw');
    if (thrown.target >= 0) assert.ok(e.target, `${e.type}: the play names the target`);
    if (e.type === 'completion') {
      // a ball he fumbled that a teammate picked up and carried on: the catch's yards end where it
      // came out, and the run on from there is the other man's (NCAA)
      const on = credit(e, 'rushYards');
      assert.equal(credit(e, 'completions'), 1);
      assert.equal(credit(e, 'passYards') + on, e.gain);
      assert.equal(credit(e, 'receptions', e.target), 1, 'the target caught it');
      assert.equal(credit(e, 'recYards', e.target) + on, e.gain);
    }
    if (e.type === 'incomplete') {
      assert.equal(e.gain, 0);
      assert.equal(credit(e, 'completions'), 0);
      assert.equal(e.afterSpot, e.spot, 'the ball comes back to the line');
    }
    if (e.type === 'interception') {
      assert.equal(credit(e, 'passINT'), 1);
      assert.equal(credit(e, 'interceptions'), 1);
      // the defense has it, unless the man returning it fumbled it back to the offense
      const back = events.some((x) => x.t === 'fumble') && e.afterPossession === e.offense;
      if (!back) assert.equal(e.afterPossession, e.defense, 'the defense has it');
    }
  }
  for (const k of ['completion', 'incomplete', 'interception', 'sack']) assert.ok(kinds.has(k), k);
});

test('football: the better team wins the passing game', () => {
  const P = require(path.resolve(dir, 'plays/index.js'));
  // dropbacks long enough for the rush to get there, against coverage
  const drops = P.OFFENSE_PLAYS.filter(
      (p) =>
        p.assignments.QB.do === 'pass' &&
        p.assignments.QB.launch === 'pocket' &&
        p.assignments.QB.drop >= 5,
    ),
    calls = P.DEFENSE_CALLS.filter((c) => c.structure !== 'prevent' && c.id.includes('cover'));
  const tally = (level) => {
    let comp = 0,
      att = 0,
      sacks = 0,
      yards = 0;
    // enough dropbacks that the handful of sacks on either side is more than a coin flip
    for (let i = 0; i < 160; i++) {
      const { result } = play(
        new FE.FootballLive(),
        S.sampleSnap(
          'pg' + i,
          {
            offensePlay: drops[(i * 7) % drops.length].id,
            defensePlay: calls[(i * 11) % calls.length].id,
          },
          level,
        ),
      );
      const t = result.event.type;
      if (['completion', 'incomplete', 'interception'].includes(t)) att++;
      if (t === 'completion') comp++;
      if (t === 'sack') sacks++;
      yards += result.event.gain;
    }
    return { rate: comp / att, sacks, yards };
  };
  const strong = tally([90, 70]),
    weak = tally([70, 90]);
  assert.ok(strong.rate > weak.rate, 'better passers and receivers complete more');
  assert.ok(strong.sacks < weak.sacks, 'a better line gives up fewer sacks');
  assert.ok(strong.yards > weak.yards, 'and gains more');
});

test('football: the passer waits for a route to come open and throws it on time', () => {
  const thrown = BOOK.filter(
    (b) =>
      b.p.assignments.QB.do === 'pass' && b.events.some((e) => e.t === 'throw' && e.target >= 0),
  );
  for (const { p, c, events } of thrown) {
    const snap = events.find((e) => e.t === 'snap').tick,
      t = events.find((e) => e.t === 'throw' && e.target >= 0);
    assert.ok(t.tick - snap < 60 * 6, `${p.id} against ${c.id}: the ball comes out in time`);
  }
  const times = thrown
    .map((b) => {
      const snap = b.events.find((e) => e.t === 'snap').tick;
      return b.events.find((e) => e.t === 'throw').tick - snap;
    })
    .sort((a, b) => a - b);
  const median = times[times.length >> 1] / 60;
  assert.ok(median > 1.2 && median < 3.5, `the typical throw leaves after ${median.toFixed(1)}s`);
});
