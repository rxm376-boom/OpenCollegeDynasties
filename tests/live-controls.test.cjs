// Football's live controls (docs/LIVE_GAME.md, controls and camera): a person snaps the ball,
// changes the play at the line, throws a bullet, touch or a lob, makes a carrier's moves, kicks
// with the meter; and every kick plays live (kickoff, onside, punt, field goal, try) with the
// same result the ratings sim writes.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const FE = require(path.resolve(dir, 'live/football-engine.js')),
  F = require(path.resolve(dir, 'live/football.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  ST = require(path.resolve(dir, 'statistics.js'));

test('suggested plays use the down and stay inside the chosen playbook', () => {
  const { callType, suggestedCalls } = require(path.resolve(dir, 'live/football-call-sheet.js'));
  const { FOOTBALL_PLAYS, FOOTBALL_DEFENSE, callsFor, playsFor } = require(
    path.resolve(dir, 'playbook.js'),
  );
  const offense = Object.keys(FOOTBALL_PLAYS[0].systems)[0];
  const defense = Object.keys(FOOTBALL_DEFENSE[0].systems)[0];
  const book = playsFor(offense),
    fronts = callsFor(defense);
  const at = (down, distance, spot = 50, tryForTwo = false) => ({
    down,
    distance,
    spot,
    tryForTwo,
  });
  const onOffense = (situation) => suggestedCalls(book, true, situation);
  assert.equal(callType(onOffense(at(1, 10))[0]), 'run');
  assert.equal(callType(FOOTBALL_PLAYS.find((p) => p.family === 'rpo')), 'option');
  assert.equal(callType(onOffense(at(3, 15))[0]), 'deep');
  assert.equal(onOffense(at(4, 12))[0].id, 'punt');
  assert.equal(onOffense(at(4, 12, 72))[0].id, 'field-goal');
  assert.ok(onOffense(at(4, 3, 97, true)).every((p) => book.includes(p) && p.kind !== 'special'));
  const onDefense = suggestedCalls(fronts, false, at(3, 10));
  assert.equal(callType(onDefense[0]), 'coverage');
  assert.ok(onDefense.every((p) => fronts.includes(p)));
});

const input = (side, tick, o = {}) => ({ tick, side, sx: 0, sz: 0, held: 0, pick: -1, ...o });
function drive(setup, at, most = 12000) {
  const e = new FE.FootballLive();
  e.start(setup);
  const frames = [e.now],
    events = [];
  for (let n = 0; n < most && !e.result; n++) {
    e.step(at(e.now.tick + 1, e.now, e));
    frames.push(e.now);
    events.push(...e.events);
  }
  return { e, frames, events, result: e.result };
}
const stat = (k) => ST.STAT_KEYS.indexOf(k);
const credited = (ev, k) =>
  ev.credits.filter((c) => c[2] === stat(k)).reduce((a, c) => a + c[3], 0);

test('a person on offense snaps the ball: the play waits for the press', () => {
  const { frames, events } = drive(S.sampleSnap('wait', { people: ['Home'] }), (tick) => [
    input('Home', tick, { held: tick === 200 ? F.BUTTON.action : 0 }),
  ]);
  // the press is the passer's call for the ball, and the ball goes a call (a fifth of a second)
  // after it
  const snap = events.find((e) => e.t === 'snap');
  assert.equal(snap.tick, 212);
  assert.ok(
    frames.some((f) => f.ready && f.phase === 'set'),
    'the frame says when it can go',
  );
});

test('the play clock running out on a person is a delay of game: five yards and the down again', () => {
  const { result, events } = drive(
    S.sampleSnap('dog', { people: ['Home'], playClock: 3 }),
    (tick) => [input('Home', tick)],
  );
  assert.ok(events.some((e) => e.t === 'flag' && e.foul === 'delay-of-game'));
  const ev = result.event;
  assert.equal(ev.type, 'penalty');
  assert.equal(ev.afterSpot, 30);
  assert.equal(ev.afterDown, 1);
  assert.equal(ev.afterDistance, 15);
});

test('the throw buttons are the eligibles left to right, and a press throws to that man', () => {
  for (const [i, style] of [
    [0, 0],
    [1, F.BUTTON.touch],
    [2, F.BUTTON.lob],
  ]) {
    let thrownAt = -1;
    const setup = S.sampleSnap('throw' + i, {
      offensePlay: 'gun-doubles--stick',
      defensePlay: 'over--cover-1',
      people: ['Home'],
    });
    const { frames, events } = drive(setup, (tick, f) => {
      const qb = f.players[f.ball.holder];
      const pocket = f.read === 'pocket' && thrownAt < 0 && qb && tick > 110;
      if (pocket) thrownAt = tick;
      return [
        input('Home', tick, {
          held:
            tick === 60
              ? F.BUTTON.action
              : pocket
                ? [F.BUTTON.target1, F.BUTTON.target2, F.BUTTON.target3][i] | style
                : 0,
        }),
      ];
    });
    const f0 = frames[1],
      eligible = f0.eligible;
    assert.ok(eligible.length >= 4, 'four or five receivers');
    // left to right as the quarterback faces downfield (+x): his right is +z
    const zs = eligible.map((s) => f0.players[s].z);
    assert.deepEqual(
      [...zs].sort((a, b) => a - b),
      zs,
    );
    const thr = events.find((e) => e.t === 'throw');
    assert.ok(thr, 'he threw');
    assert.equal(thr.target, eligible[i]);
    // control goes to the man it is thrown to
    const after = frames.find((f) => f.tick === thr.tick);
    assert.ok(after.players[eligible[i]].controlled);
  }
});

test('a lob hangs longer than a bullet to the same man', () => {
  const flight = (bit) => {
    let at = -1;
    const { events, frames } = drive(
      S.sampleSnap('lob', {
        offensePlay: 'gun-doubles--stick',
        defensePlay: 'over--cover-1',
        people: ['Home'],
      }),
      (tick, f) => {
        const go = f.read === 'pocket' && at < 0 && tick >= 100;
        if (go) at = tick;
        return [
          input('Home', tick, {
            held: tick === 60 ? F.BUTTON.action : go ? F.BUTTON.target1 | bit : 0,
          }),
        ];
      },
    );
    const thr = events.find((e) => e.t === 'throw'),
      end = events.find(
        (e) =>
          e.tick > thr.tick &&
          ['catch', 'drop', 'deflect', 'interception', 'whistle'].includes(e.t),
      );
    assert.ok(frames.length);
    return end.tick - thr.tick;
  };
  assert.ok(flight(F.BUTTON.lob) > flight(0));
});

test('an audible changes the play from the same formation; a play from another formation is refused', () => {
  const setup = S.sampleSnap('aud', {
    people: ['Home'],
    audibles: ['gun-doubles--stick', 'i-form--power'],
  });
  const { e, events } = drive(setup, (tick) => [
    input('Home', tick, {
      cmd: tick === 10 ? F.presnap('audible', 0) : tick === 12 ? F.presnap('audible', 1) : 0,
      held: tick === 60 ? F.BUTTON.action : 0,
    }),
  ]);
  const changes = events.filter((x) => x.t === 'presnap');
  assert.equal(changes.length, 1);
  assert.equal(e.result.event.offenseCall, 'gun-doubles--stick');
});

test('a flip mirrors everyone across the ball before the snap, and the snap waits for them', () => {
  const { frames, events } = drive(S.sampleSnap('flip', { people: ['Home'] }), (tick) => [
    input('Home', tick, {
      cmd: tick === 5 ? F.presnap('flip') : 0,
      held: tick >= 46 && tick % 2 ? F.BUTTON.action : 0,
    }),
  ]);
  const before = frames[1],
    snap = events.find((x) => x.t === 'snap'),
    at = frames.find((f) => f.tick === snap.tick - 1);
  for (const p of before.players)
    if (Math.abs(p.z) > 3)
      assert.ok(Math.sign(at.players[p.slot].z) !== Math.sign(p.z), `slot ${p.slot} crossed over`);
});

test('defensive calls at the line move the defenders, and a person moves his own man', () => {
  const { frames, events } = drive(S.sampleSnap('def', { people: ['Away'] }), (tick) => [
    input('Away', tick, {
      cmd:
        tick === 5
          ? F.presnap('backers', 2)
          : tick === 6
            ? F.presnap('corners', 0)
            : tick === 7
              ? F.presnap('safeties', 2)
              : 0,
      sz: tick > 8 && tick < 30 ? 100 : 0,
    }),
  ]);
  assert.equal(events.filter((x) => x.t === 'presnap').length, 3);
  const a = frames[1],
    snap = events.find((x) => x.t === 'snap'),
    b = frames.find((f) => f.tick === snap.tick);
  const los = a.scrimmage;
  // show blitz: the linebackers walk up toward the line
  const lbs = [...a.players.keys()].filter(
    (i) => i >= 11 && Math.abs(a.players[i].x - los) > 3 && Math.abs(a.players[i].x - los) < 6,
  );
  assert.ok(lbs.some((i) => Math.abs(b.players[i].x - los) < Math.abs(a.players[i].x - los) - 1));
  const mine = a.players.find((p) => p.controlled).slot;
  assert.ok(Math.abs(b.players[mine].z - a.players[mine].z) > 1, 'his own man moved');
  assert.ok(
    frames.some((f) => f.paths.some((x) => x.slot === mine)),
    'his job is drawn',
  );
});

test('a carrier move counts in the tackle it meets: the hurdle clears a dive', () => {
  // the same defender, the same carrier: a tackle that meets a hurdle breaks more often
  let made = [0, 0];
  for (const hurdle of [0, 1])
    for (let i = 0; i < 40; i++) {
      const e = new FE.FootballLive();
      e.start(S.sampleSnap('h' + i));
      const s = e.s,
        c = s.players[0],
        p = s.players[12];
      // the two meeting: the carrier running at him, the tackler diving in from in front
      c.vx = 5;
      c.vz = 0;
      p.x = c.x + 1;
      p.z = c.z;
      p.facing = Math.PI;
      p.vx = -4;
      p.vz = 0;
      c.trick = hurdle ? { move: 'hurdle', tick: s.tick } : null;
      // over the top of the dive, in the air
      c.y = hurdle ? 0.6 : 0;
      s.tackles = [{ by: p.slot, on: c.slot, kind: 'tackle-dive', made: null, vx: p.vx, vz: p.vz }];
      s.phase = 'live';
      e.contact(p);
      made[hurdle] += s.tackles.some((t) => t.made) ? 1 : 0;
    }
  assert.ok(made[1] < made[0], `${made}`);
});

for (const kind of ['kickoff', 'onside', 'punt', 'field-goal', 'extra-point']) {
  test(`${kind}: plays live to a play event the box score reads, the same every run`, () => {
    const one = drive(S.sampleKick(kind, 'live'), () => []),
      two = drive(S.sampleKick(kind, 'live'), () => []);
    assert.ok(one.result, 'it ends');
    assert.deepEqual(two.result, one.result);
    const ev = one.result.event;
    assert.ok(ev.text.length > 5);
    assert.ok(
      one.events.some((e) => e.t === 'kick'),
      'the ball is kicked',
    );
    if (kind === 'punt') assert.equal(credited(ev, 'punts'), 1);
    if (kind === 'field-goal') assert.equal(credited(ev, 'fieldGoalAttempts'), 1);
    if (kind === 'extra-point') assert.equal(ev.type, 'try');
    if (kind === 'kickoff' || kind === 'onside') assert.equal(ev.offense, 'Away');
  });
}

test('a kick restored from a save mid-flight plays on exactly', () => {
  const whole = drive(S.sampleKick('punt', 'rw'), () => []);
  const e = new FE.FootballLive();
  e.start(S.sampleKick('punt', 'rw'));
  const kick = whole.events.find((x) => x.t === 'kick').tick;
  while (e.now.tick < kick + 30) e.step([]);
  const saved = e.save(),
    f = new FE.FootballLive();
  f.restore(saved);
  while (!f.result) f.step([]);
  assert.deepEqual(f.result, whole.result);
});

test('a person kicks with the meter: aim, power held to the mark, the needle stopped in the gold', () => {
  const plan = { press: 61, release: -1, stop: -1 };
  // (the press lands on the next tick: he stops it where the needle will be by then, its last
  // tick's sweep on)
  let last = -1;
  const { result, frames, events } = drive(
    S.sampleKick('field-goal', 'meter', { people: ['Home'] }),
    (tick, f) => {
      const m = f.kick;
      let held = 0;
      if (tick === plan.press) held = F.BUTTON.action;
      else if (m && m.stage === 'power' && m.power < m.mark + 0.02) held = F.BUTTON.action;
      else if (m && m.stage === 'accuracy') {
        const next = last >= 0 ? 2 * m.needle - last : m.needle;
        if (Math.abs(next - 0.5) < m.perfect) held = F.BUTTON.action;
        last = m.needle;
      }
      return [input('Home', tick, { held })];
    },
  );
  const struck = frames.find((f) => f.kick && f.kick.stage === 'struck');
  assert.ok(struck, 'the meter was struck');
  assert.equal(struck.kick.grade, 'perfect');
  assert.ok(events.some((e) => e.t === 'kick-good'));
  assert.equal(result.event.text, '42-yard field goal is good.');
});

test('a needle never stopped runs out: a hook that misses', () => {
  const { frames, result } = drive(
    S.sampleKick('field-goal', 'hook', { people: ['Home'] }),
    (tick, f) => {
      const m = f.kick;
      let held = 0;
      if (tick === 61) held = F.BUTTON.action;
      else if (m && m.stage === 'power' && m.power < m.mark + 0.05) held = F.BUTTON.action;
      return [input('Home', tick, { held })];
    },
  );
  const struck = frames.find((f) => f.kick && f.kick.stage === 'struck');
  assert.equal(struck.kick.grade, 'hook');
  assert.match(result.event.text, /misses/);
});

test('a two-point try across the line is two points and the scoring team kicks off', () => {
  let found = false;
  for (let i = 0; i < 20 && !found; i++) {
    const { result } = drive(
      S.sampleSnap('two' + i, { kind: 'two-point', spot: 97, distance: 3 }),
      () => [],
    );
    const ev = result.event;
    assert.equal(ev.type, 'try');
    assert.equal(ev.afterPossession, 'Away');
    assert.equal(credited(ev, 'twoAttempts'), 1);
    if (/succeeds/.test(ev.text)) {
      found = true;
      assert.equal(ev.homeScore, 2);
      assert.equal(credited(ev, 'twoPoints'), 1);
    }
  }
  assert.ok(found, 'one of them gets in');
});
