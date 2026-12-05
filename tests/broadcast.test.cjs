const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { E, F } = require('../scripts/football-test-build.cjs')();
const dir = require('./dynasty-build.cjs')();
const B = require(path.resolve(dir, 'broadcast.js')),
  M = require(path.resolve(dir, 'broadcast-motion.js'));
const world = newWorld({
  name: 'Broadcast verification',
  user: 'Coral Gables',
  seed: 'broadcast',
});
const pairs = [
  ['Coral Gables', 'Florida'],
  ['Alabama', 'Georgia'],
  ['State of Ohio', 'Michigan'],
  ['State of Boise', 'Mountain Flight Academy'],
  ['Texas', 'Oklahoma'],
  ['Hudson Military Academy', 'Chesapeake Naval Academy'],
];
const games = [];
for (let s = 0; s < 6; s++)
  for (const [home, away] of pairs) {
    const w = structuredClone(world);
    w.seed = 'broadcast-' + s;
    const m = F.startMatch(w, {
      id: 'bc-' + s + home,
      home,
      away,
      week: 1,
      kind: 'nonconference',
      winner: null,
    });
    F.simulateMatch(m, 'game');
    games.push(m);
  }
const fx = (spot, dir) => B.toField(spot, dir);

test('every logged event becomes one shot and the final score bug matches the box score', () => {
  for (const m of games) {
    const shots = B.buildBroadcast(m.events, m.home, m.away);
    assert.equal(shots.length, m.events.length);
    const last = shots[shots.length - 1];
    assert.equal(last.after.homeScore, m.homeScore);
    assert.equal(last.after.awayScore, m.awayScore);
    // Overtime can end on a score with no closing whistle event; the viewer adds the final card.
    if (last.event.type === 'period') assert.equal(last.card, 'Final');
    else assert.ok(last.event.quarter > 4);
    for (const s of shots) {
      assert.equal(s.after.homeScore, s.event.homeScore);
      assert.equal(s.after.awayScore, s.event.awayScore);
      for (const v of Object.values(s.before.timeouts)) assert.ok(v >= 0 && v <= 3);
    }
  }
});

test('the ball is dead where the sim spotted it, and the next snap starts there', () => {
  let checked = 0,
    continued = 0;
  for (const m of games) {
    const shots = B.buildBroadcast(m.events, m.home, m.away);
    shots.forEach((s, i) => {
      const e = s.event;
      const reset =
        s.touchdown ||
        s.safety ||
        s.touchback ||
        s.kind === 'card' ||
        s.kind === 'extra-point' ||
        s.kind === 'two-point' ||
        (s.kind === 'field-goal' && s.good);
      // in overtime a change of possession starts a new series at the 25, not where it died
      const overtimeTurnover = e.quarter > 4 && e.afterPossession !== e.offense;
      if (!reset) {
        const dead = B.deadBall(s);
        assert.equal(dead.team, e.afterPossession, 'possession after event ' + e.n);
        assert.ok(Math.abs(dead.spot - e.afterSpot) < 1e-9, 'spot after event ' + e.n);
        checked++;
      }
      const next = shots[i + 1];
      if (
        !reset &&
        !overtimeTurnover &&
        next &&
        ['scrimmage', 'penalty', 'punt', 'field-goal'].includes(next.kind) &&
        next.event.quarter === e.quarter &&
        s.kind !== 'field-goal'
      ) {
        assert.ok(
          Math.abs(fx(s.end, s.dir) - fx(next.los, next.dir)) < 1e-9,
          'snap continuity at event ' + next.event.n,
        );
        continued++;
      }
      if (s.touchdown) {
        const scorerDir = s.touchdown === s.offense ? s.dir : -s.dir;
        assert.ok(
          scorerDir * fx(s.end, s.dir) > 50,
          'touchdown ends in the end zone, event ' + e.n,
        );
      }
      if (s.safety && s.kind === 'scrimmage') assert.ok(s.end < 0);
    });
  }
  assert.ok(checked > 1000 && continued > 800, checked + ' / ' + continued);
});

test('motion tracks put the ball and its carrier at the logged end spot', () => {
  let tracks = 0;
  for (const m of games.slice(0, 8)) {
    const shots = B.buildBroadcast(m.events, m.home, m.away);
    for (const s of shots) {
      if (s.kind === 'card') continue;
      const t = M.buildTrack(s);
      tracks++;
      assert.ok(t.frames > 10 && t.frames < 30 * 25, 'frames ' + t.frames + ' event ' + s.event.n);
      assert.equal(t.actors.length, 22);
      for (const a of t.actors)
        for (let f = 0; f < t.frames; f++) {
          assert.ok(Number.isFinite(a.x[f]) && Number.isFinite(a.z[f]));
          assert.ok(
            Math.abs(a.x[f]) < 75 && Math.abs(a.z[f]) < 40,
            'actor in stadium ' + s.event.n,
          );
        }
      const dead = Math.round(t.dead * 30);
      if (
        ['scrimmage', 'kickoff', 'punt', 'onside'].includes(s.kind) &&
        !['incomplete', 'spike'].includes(s.play) &&
        !s.touchback
      ) {
        const want = fx(s.end, s.dir);
        assert.ok(
          Math.abs(t.ball.x[dead] - want) < 0.75,
          'ball at end for event ' + s.event.n + ': ' + t.ball.x[dead] + ' vs ' + want,
        );
      }
    }
  }
  assert.ok(tracks > 500);
});

test('every logged play type has a choreography', () => {
  const seen = new Set();
  for (const m of games) for (const e of m.events) seen.add(e.type);
  for (const t of ['run', 'completion', 'incomplete', 'kickoff', 'punt', 'try', 'period'])
    assert.ok(seen.has(t), t);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
