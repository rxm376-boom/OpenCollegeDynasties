// The basketball player AI and referee on the live engine (docs/LIVE_GAME.md track 4): the staff
// calls sets and defenses from the program's style, the five run the set, the defense plays the
// coverage it called, the referee enforces fouls and the bonus, and chained stretches with nobody
// at the controls always reach a dead ball with a believable box score.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  HP = require(path.resolve(dir, 'live/hoops-plays.js')),
  S = require(path.resolve(dir, 'live/sample.js')),
  T = require(path.resolve(dir, 'hoops/types.js')),
  H = require(path.resolve(dir, 'live/hoops.js')),
  K = require(path.resolve(dir, 'live/run.js')),
  HB = require(path.resolve(dir, 'live/hoops-ball.js'));

// a side out in the front court, from a different spot each time: no transition, the set is
// run against a set defense
const halfCourt = (seed, homeSet, awayDefense, i) =>
  S.sampleStretch(seed, {
    restart: 'inbound-side',
    at: { x: 6 + (i % 4) * 1.6, z: i % 2 ? 7.62 : -7.62 },
    clockRuns: false,
    calls: calls(homeSet, awayDefense),
  });
const calls = (homeSet, awayDefense) => ({
  Home: { set: homeSet, defense: 'man-over', sets: [homeSet], at: -1, tempo: 70 },
  Away: { set: 'four-out', defense: awayDefense, sets: ['four-out'], at: -1, tempo: 70 },
});

const progress = require('./progress.cjs');
function run(setup, most = 12000, each = () => {}) {
  const e = new HE.HoopsLive();
  e.start(setup);
  for (let n = 0; n < most && !e.result; n++) {
    e.step([]);
    each(e);
  }
  return e;
}

test('basketball: the call sheet follows the program style', () => {
  const shooters = HP.callSheet({ pace: 72, three: 1.12, defense: 'man' }),
    bigs = HP.callSheet({ pace: 64, three: 0.9, defense: 'man' }),
    zone = HP.callSheet({ pace: 68, three: 1, defense: 'zone' }),
    press = HP.callSheet({ pace: 74, three: 1, defense: 'press' });
  for (const c of [shooters, bigs, zone, press]) {
    assert.ok(HP.DEFENSES[c.defense], c.defense);
    for (const id of c.sets) assert.ok(HP.SETS[id], id);
    assert.ok(c.sets.includes(c.set));
  }
  assert.ok(shooters.sets.includes('five-out') && !shooters.sets.includes('flex'));
  assert.ok(bigs.sets.includes('post-up') && !bigs.sets.includes('five-out'));
  assert.equal(bigs.defense, 'pack-line', 'a slow team packs the lane');
  assert.equal(HP.DEFENSES[zone.defense].kind, 'zone');
  assert.equal(HP.DEFENSES[press.defense].kind, 'press');
  assert.equal(
    HP.baseDefense(HP.DEFENSES[press.defense]).kind !== 'press',
    true,
    'a press falls back',
  );
});

test('basketball: the five run the called set, and the defense plays the coverage it called', () => {
  // a defense that packs the lane can give up the open man before the screen comes, so the set
  // is judged over all of them; the coverage is judged on every screen that was played, over the
  // first four samples in which one was (a sample can end on a good early shot before any is: a
  // pack line gives up the catch-and-shoot three it sags off)
  const COVER = {
    'man-over': 'over',
    'man-switch': 'switch',
    'man-under': 'under',
    'man-hedge': 'hedge',
    'man-drop': 'drop',
  };
  let runs = 0,
    planted = 0;
  for (const [def, coverage] of Object.entries(COVER)) {
    let played = 0,
      other = 0,
      judged = 0;
    for (let i = 0; i < 12 && judged < 4; i++) {
      const seen = new Set(),
        how = new Set();
      run(halfCourt('cv' + i, 'high-pick', def, i), 12000, (e) => {
        const s = e.st;
        if (s.poss.team !== 'Home') return;
        for (const c of s.screens) {
          if (c.kind === 'ball' && c.set >= 0) seen.add(c.by);
          if (c.played) how.add(c.played);
        }
      });
      runs++;
      if (seen.size) planted++;
      if (!how.size) continue;
      judged++;
      if (how.has(coverage)) played++;
      for (const h of how) if (h !== coverage) other++;
    }
    assert.ok(played >= 1, `${def}: played ${coverage} in ${played} of ${judged}`);
    assert.ok(other <= played, `${def}: other coverages ${other}`);
  }
  assert.ok(planted >= runs * 0.35, `the ball screen is set in ${planted} of ${runs}`);
});

test('basketball: a zone holds its shape while the ball is on the perimeter', () => {
  const zone = HP.DEFENSES['zone-23'].zone;
  let samples = 0,
    off = 0;
  for (let i = 0; i < 3; i++)
    run(halfCourt('zn' + i, 'overload', 'zone-23', i), 12000, (e) => {
      const s = e.st;
      // (the ball in a man's hands on the perimeter, held or on the dribble)
      if (
        s.poss.team !== 'Home' ||
        !s.poss.started ||
        (s.ball.state !== 'held' && s.ball.state !== 'dribble') ||
        s.tick % 10
      )
        return;
      const a = s.attack.Home,
        ballX = (x) => 14.325 - a * x;
      if (ballX(s.ball.x) < 7) return;
      for (const d of e.team('Away')) {
        const home = zone[d.spot],
          cx = 14.325 - a * d.x;
        samples++;
        // the back line stays back and the top stays up
        if (home.x < 4 ? cx > 5.5 : cx < 3.5) off++;
      }
    });
  assert.ok(samples > 50, 'some zone possessions');
  assert.ok(off / samples < 0.15, `out of shape ${off} of ${samples}`);
});

test('basketball: the bonus gives the one-and-one at seven team fouls and two shots at ten, and five fouls put a man out', () => {
  const fouler = S.sampleStretch('bonus').lineups.Away[0].player.id;
  let out = 0;
  const after = (teamFouls) => {
    const e = new HE.HoopsLive();
    e.start(
      S.sampleStretch('bonus', {
        teamFouls: { Home: 0, Away: teamFouls },
        fouls: { [fouler]: teamFouls === 3 ? 4 : 1 },
      }),
    );
    for (let n = 0; n < 400; n++) {
      const s = e.st;
      if (
        s.phase === 'live' &&
        s.ball.controller >= 0 &&
        s.players[s.ball.controller].team === 'Home'
      )
        break;
      e.step([]);
    }
    const s = e.st,
      on = s.players[s.ball.controller];
    // (fouled out on the floor, away from either baseline: a side inbound below the bonus)
    on.x = 5 * Math.sign(on.x || 1);
    e.foul(e.team('Away')[0], on, 'personal');
    out += e.events.filter((v) => v.t === 'fouled-out').length;
    for (let n = 0; n < 600 && !e.result; n++) e.step([]);
    return e.result;
  };
  const under = after(3),
    bonus = after(HE.BONUS - 1),
    double = after(HE.DOUBLE_BONUS - 1);
  assert.equal(under.next.restart, 'inbound-side', 'below the bonus the ball is inbounded');
  assert.equal(under.after.teamFouls.Away, 4);
  assert.equal(under.after.fouls[fouler], HE.FOUL_OUT);
  assert.equal(out, 1, 'his fifth foul puts him out, and only his fifth');
  assert.deepEqual(
    [bonus.next.restart, bonus.next.freeThrows.count, bonus.next.freeThrows.oneAndOne],
    ['free-throw', 1, true],
  );
  assert.deepEqual(
    [double.next.restart, double.next.freeThrows.count, double.next.freeThrows.oneAndOne],
    ['free-throw', 2, false],
  );
});

test('basketball: chained stretches with nobody at the controls always reach a dead ball, and the box score agrees with the play by play', () => {
  const tot = {},
    ev = {},
    sets = new Set();
  let stretches = 0;
  for (let g = 0; g < 1; g++) {
    let setup = S.sampleStretch('chain' + g, { clock: 1200 });
    // (thirty stretches at least, and on until each kind of play below has come up: a few
    // minutes of one game can go by without a free throw)
    for (let i = 0; i < 90; i++) {
      if (i >= 30 && [T.FTA, T.ORB, T.DRB, T.AST, T.PF].every((k) => tot[k] > 0)) break;
      const e = run(setup, 12000, (x) => {
        for (const v of x.events) {
          const k = v.t === 'turnover' ? 'turnover' : v.t === 'make' ? 'make' + v.points : v.t;
          ev[k] = (ev[k] || 0) + 1;
        }
      });
      assert.ok(e.result, `game ${g} stretch ${i} ends`);
      stretches++;
      progress(`ai chained stretches: ${stretches} done, ${Math.ceil(e.st.clock / 3600)} min left`);
      sets.add(e.st.poss.set);
      // (the box score's team line too: a turnover no one man had, the shot clock running out
      // with the ball off the defense or a ball out nobody of theirs touched last)
      for (const [, slot, n] of [...e.result.credits, ...e.result.teamCredits]) {
        assert.ok(n > 0, 'credits are counts');
        tot[slot] = (tot[slot] || 0) + n;
      }
      const r = e.result;
      if (!r.next || r.periodOver) break;
      setup = {
        ...setup,
        ...r.after,
        ...r.next,
        tick: e.now.tick,
        seed: `chain${g}s${i}`,
        from: r.last,
        freeThrows: r.next.freeThrows,
        calls: r.calls,
      };
    }
  }
  const n = (k) => tot[k] || 0,
    c = (k) => ev[k] || 0;
  assert.ok(stretches >= 30);
  // the box score is the play by play: a blocked shot is a try, an airball a miss; a missed shot
  // that was fouled is not
  assert.equal(n(T.FGM), c('make2') + c('make3'));
  assert.equal(n(T.FGA), c('make2') + c('make3') + c('miss') + c('airball') + c('block'));
  assert.ok(c('shot') >= n(T.FGA), 'every try was a shot');
  assert.equal(n(T.FTA), c('free-throw'));
  assert.equal(n(T.STL), c('steal'));
  assert.equal(n(T.TOV), c('turnover'));
  assert.equal(n(T.ORB) + n(T.DRB), c('rebound'));
  assert.equal(n(T.BLK), c('block'));
  assert.ok(sets.size >= 4, `the staff calls more than one set (${[...sets]})`);
  const share = n(T.TPA) / n(T.FGA);
  assert.ok(
    share > 0.2 && share < 0.65,
    `three-point share ${share.toFixed(2)} (${n(T.TPA)} of ${n(T.FGA)}, ${stretches} stretches)`,
  );
  // (one game's thirty-odd tries: a band for shooting that is broken, not a rate to hit)
  const fg = n(T.FGM) / n(T.FGA);
  assert.ok(fg > 0.2 && fg < 0.7, `field goal rate ${fg.toFixed(2)}`);
  for (const k of [T.FTA, T.ORB, T.DRB, T.AST, T.PF]) assert.ok(n(k) > 0, `some ${k}`);
});

// ---------------------------------------------------------------------------------------------
// The referee

const T30 = 30 * 60;

/** Plays until `when` holds, then hands the engine to `act`, then to the end of the stretch. */
function until(setup, when, act) {
  const r = upTo(setup, when, act);
  assert.ok(r, 'the moment came');
  return r;
}
/** `until` on the first of a few stretches in which the moment comes. */
function firstOf(setup, when, act) {
  for (let i = 0; i < 8; i++) {
    const r = upTo(setup(i), when, act);
    if (r) return r;
  }
  assert.fail('the moment came');
}
/** The same, or null when the stretch ends before the moment comes (a block, a turnover). */
function upTo(setup, when, act) {
  const e = new HE.HoopsLive();
  e.start(setup);
  for (let n = 0; n < 4000 && !e.result && !when(e); n++) e.step([]);
  if (e.result || !when(e)) return null;
  act(e);
  const events = [...e.events];
  for (let n = 0; n < 12000 && !e.result; n++) {
    e.step([]);
    events.push(...e.events);
  }
  assert.ok(e.result, 'the stretch ends');
  return { e, events, result: e.result };
}
const homeHas = (e) => {
  const s = e.st,
    h = s.ball.controller >= 0 ? s.players[s.ball.controller] : null;
  return s.phase === 'live' && h && h.team === 'Home' ? h : null;
};

test('basketball: free throws come in ones and twos and threes, and the one-and-one stops on a miss', () => {
  let fronts = 0,
    seconds = 0;
  for (let i = 0; i < 10; i++) {
    for (const [count, oneAndOne] of [
      [1, true],
      [3, false],
    ]) {
      const setup = S.sampleStretch('ft' + i, {
        restart: 'free-throw',
        at: { x: 5.79, z: 0 },
        clockRuns: false,
        freeThrows: { shooter: 'Home-PG', count, oneAndOne },
      });
      const fts = [];
      // (the last of them comes after a dead ball subs may come in at, Rule 3-6.2.b: its own
      // stretch, from the restart the first ones left; only the ones it was set up with, before
      // any foul of the play after them gives shots of its own)
      let fouled = false;
      let e = run(setup, 12000, (x) => {
        for (const v of x.events) {
          if (v.t === 'foul') fouled = true;
          if (v.t === 'free-throw' && !fouled) fts.push(v);
        }
      });
      if (!fouled && e.result?.next?.restart === 'free-throw') {
        const { restart, ball, at, freeThrows } = e.result.next,
          more = [];
        e = run(
          S.sampleStretch('ft' + i + 'b', { restart, ball, at, freeThrows, clockRuns: false }),
          12000,
          (x) => more.push(...x.events.filter((v) => v.t === 'free-throw')),
        );
        // (only the ones it was set up with: play goes on after them, to fouls of its own)
        fts.push(...more.slice(0, freeThrows.count));
      }
      if (oneAndOne) {
        if (!fts[0].made) fronts++;
        else seconds++;
        assert.equal(fts.length, fts[0].made ? 2 : 1, 'the bonus shot only after a make');
      } else assert.equal(fts.length, 3);
    }
  }
  assert.ok(fronts > 0 && seconds > 0, 'both ways seen');
});

test('basketball: ten seconds to cross, never back over, five to inbound, thirty on the clock', () => {
  // ten seconds: still behind half court when the count runs out (the man with it put back
  // there with the trip not yet over the line: a stretch's inbound can go long, over it)
  const ten = until(
    S.sampleStretch('ten'),
    (e) => !!homeHas(e),
    (e) => {
      const h = homeHas(e);
      h.x = -e.st.attack.Home * 2;
      e.st.poss.front = -1;
      e.st.poss.since = e.st.tick - 10 * 60 - 1;
    },
  );
  assert.ok(ten.events.some((v) => v.t === 'turnover' && v.kind === 'backcourt'));
  assert.equal(ten.result.next.ball, 'Away');
  // over and back: the man with it in the front court steps back over the line (in the first
  // stretch that gets it there: one can end before, a pass fumbled in the back court)
  const back = firstOf(
    (i) => S.sampleStretch('back' + (i || '')),
    (e) => homeHas(e) && e.st.poss.front >= 0 && e.st.frontTouch === 'Home',
    (e) => {
      const h = homeHas(e);
      h.x = -e.st.attack.Home * 2;
    },
  );
  assert.ok(back.events.some((v) => v.t === 'turnover' && v.kind === 'backcourt'));
  // five seconds: the inbounder still holding it when the count runs out (his throw, started
  // late, is still in his hands)
  const five = until(
    S.sampleStretch('five', {
      restart: 'inbound-side',
      at: { x: 8.5, z: -7.62 },
      clockRuns: false,
      tick: 3000,
    }),
    (e) => e.st.phase === 'set' && e.st.inboundAt >= 0,
    (e) => (e.st.inboundAt = e.st.tick - 5 * 60 + 2),
  );
  assert.ok(five.events.some((v) => v.t === 'turnover' && v.kind === 'five-seconds'));
  assert.equal(five.result.next.ball, 'Away');
  // the shot clock: out with the ball in his hands is a turnover (in the first stretch that gets
  // the ball to him live: an inbound can be picked off before it does)
  const sc = firstOf(
    (i) =>
      S.sampleStretch('sc' + (i || ''), {
        restart: 'inbound-side',
        at: { x: 8.5, z: 7.62 },
        clockRuns: false,
      }),
    (e) => homeHas(e) && !e.st.shot,
    (e) => (e.st.shotClock = 1),
  );
  assert.ok(sc.events.some((v) => v.t === 'turnover' && v.kind === 'shot-clock'));
  assert.equal(sc.result.next.ball, 'Away');
});

test("basketball: five seconds holding it closely guarded, a pass into a defender's legs comes off them live, a teammate over the rim takes the basket away", () => {
  // closely guarded: his dribble used in the front court with a man on him as the count runs out
  const guarded = firstOf(
    (i) =>
      S.sampleStretch('guard' + (i || ''), {
        restart: 'inbound-side',
        at: { x: 6, z: 7.62 },
        clockRuns: false,
      }),
    (e) => homeHas(e) && e.inFront('Home', homeHas(e).x) && e.st.ball.state === 'held',
    (e) => {
      const h = homeHas(e),
        d = e.team('Away')[0];
      h.picked = true;
      d.x = h.x + 1;
      d.z = h.z;
      d.vx = d.vz = 0;
      // (the count is on the same man the whole time: him)
      e.st.guarded = 5 * 60;
      e.st.guardBy = d.slot;
    },
  );
  assert.ok(guarded.events.some((v) => v.t === 'turnover' && v.kind === 'closely-guarded'));
  assert.equal(guarded.result.next.ball, 'Away');
  // a bounce pass into a defender's feet: it comes off them, a live loose ball
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('kick', { restart: 'inbound-side', at: { x: 6, z: 7.62 }, clockRuns: false }),
  );
  for (let n = 0; n < 4000 && !e.result && !(homeHas(e) && e.can(homeHas(e))); n++) e.step([]);
  // (to a man on his side of half court: the staff never throws it back over)
  const h = homeHas(e),
    mate = e
      .team('Home')
      .find(
        (o) =>
          o !== h && !e.overAndBack(h, o, 'chest-pass') && Math.hypot(o.x - h.x, o.z - h.z) > 4,
      );
  // (nobody of theirs near him through his windup: a hand on the ball in his gather would take it
  // off him before the throw)
  const away = () => {
    for (const o of e.team('Away'))
      Object.assign(o, { x: -Math.sign(h.x || 1) * 12, z: o.slot - 7, vx: 0, vz: 0, want: [0, 0] });
  };
  away();
  assert.ok(e.pass(h, mate, 'bounce-pass'));
  // (his windup, turned to the man first: as long as the throw's turn and hold take)
  for (let n = 0; n < 120 && e.st.ball.state !== 'pass'; n++) {
    away();
    e.step([]);
  }
  const b = e.st.ball,
    f = b.flight;
  assert.ok(f, `the bounce pass thrown (${b.state}, ${h.move})`);
  let low = -1;
  for (let t = e.st.tick + 2; t <= f.arrive; t++) {
    if (K.arcAt(b, t)[1] >= 0.3) continue;
    low = t;
    break;
  }
  assert.ok(low > 0, 'the bounce comes down near the floor');
  const [kx, , kz] = K.arcAt(b, low),
    d = e.team('Away')[0];
  // Isolate the ball/body collision. The defender is standing on the low segment with his
  // back to the passer, with no active run or interception in this physical fixture.
  Object.assign(d, {
    x: kx,
    z: kz,
    vx: 0,
    vz: 0,
    y: 0,
    up: false,
    run: null,
    toward: null,
    want: [0, 0],
    ask: [0, 0],
    move: 'idle',
    cursor: 0,
    facing: Math.atan2(kz - h.z, kx - h.x),
  });
  const seen = [];
  const think = e.think;
  e.think = () => {};
  try {
    for (let n = 0; n < 200 && !e.result && e.st.ball.state === 'pass'; n++) {
      e.step([]);
      seen.push(...e.events);
    }
  } finally {
    e.think = think;
  }
  assert.equal(e.st.ball.state, 'loose', 'a loose ball');
  assert.equal(e.st.touch, d.slot, 'it came off him');
  assert.ok(!seen.some((v) => v.t === 'whistle'), 'no whistle for it');
  // basket interference: a teammate's hand on the shot coming down over the rim (the first
  // stretch whose shot comes down onto the rim from above it)
  const bi = firstOf(
    (i) =>
      S.sampleStretch('bi' + (i || ''), {
        restart: 'inbound-side',
        at: { x: 6, z: -7.62 },
        clockRuns: false,
      }),
    (e) => {
      const s = e.st;
      // coming down onto the rim, a few ticks before it gets there
      const at = s.plan ? Math.max(s.plan.rim, s.plan.made) : -1,
        b = s.ball,
        [rx, rz] = s.shot ? e.rim(s.players[s.shot.by].team) : [0, 0];
      return (
        s.shot &&
        HB.basketHas([b.x, b.y, b.z], [b.vx, b.vy, b.vz], [rx, rz]) &&
        s.ball.state === 'shot' &&
        s.ball.vy < 0 &&
        s.ball.y > H.RIM_HEIGHT &&
        at - s.tick >= 2 &&
        at - s.tick <= 4
      );
    },
    (e) => {
      const s = e.st,
        b = s.ball,
        o = e
          .team(s.players[s.shot.by].team)
          .filter((x) => x.slot !== s.shot.by)
          .sort((a, c) => c.height - a.height)[0],
        def = H.HOOPS_MOVES['rebound-jump'],
        r = def.reach[0];
      // at the top of his jump (the jump's own lift carries him), his hand under where the ball
      // will be next tick
      Object.assign(o, {
        move: 'rebound-jump',
        cursor: 27,
        dir: 0,
        facing: 0,
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
      });
      const [ax, , az] = K.anchorPoint(o, r.at, H.AVERAGE_HEIGHT, 0),
        [nx, , nz] = K.arcAt(b, s.tick + 1);
      Object.assign(o, { x: nx - ax, z: nz - az });
    },
  );
  assert.ok(bi.events.some((v) => v.t === 'basket-interference'));
  assert.ok(!bi.events.some((v) => v.t === 'make'));
});

test('basketball: behind late with the clock against them, the defense fouls', () => {
  // down four with 20 seconds left and a full shot clock: once they have it in play, the nearest
  // man goes to foul the ball at once, taking hold of him as he reaches for it (his hand can get
  // the ball first: the foul he went for is the grab, `grab`, whatever the ball does). A throw
  // in that never gets to a man (dropped, out) leaves nobody to foul: the next stretch is played
  const grab = HE.HoopsLive.prototype.grab;
  let done = null;
  try {
    for (const seed of ['late', 'late-b', 'late-c', 'late-d']) {
      const grabs = [];
      HE.HoopsLive.prototype.grab = function (p, ...a) {
        grabs.push({ team: p.team, tick: this.st.tick });
        return grab.call(this, p, ...a);
      };
      let had = -1;
      run(
        S.sampleStretch(seed, {
          restart: 'inbound-side',
          at: { x: 6, z: 7.62 },
          clockRuns: true,
          period: 2,
          clock: 20,
          score: { Home: 60, Away: 56 },
        }),
        12000,
        (e) => {
          const c = e.st.ball.controller;
          if (had < 0 && e.st.phase === 'live' && c >= 0 && e.st.players[c].team === 'Home')
            had = e.st.tick;
        },
      );
      if (had >= 0) {
        done = { grabs, had };
        break;
      }
    }
  } finally {
    HE.HoopsLive.prototype.grab = grab;
  }
  assert.ok(done, 'they get it in play');
  assert.ok(done.grabs.length > 0, 'he goes to foul');
  assert.equal(done.grabs[0].team, 'Away');
  assert.ok((done.grabs[0].tick - done.had) / 60 < 8, 'before the clock ran');
});

test('basketball: behind with several minutes to go, the defense does not intentionally foul', () => {
  // down eight with seven and a half minutes left: no foul to catch up
  const e = new HE.HoopsLive();
  e.start(
    S.sampleStretch('not-yet', {
      restart: 'inbound-side',
      at: { x: 6, z: 7.62 },
      clockRuns: true,
      period: 2,
      clock: 452,
      score: { Home: 60, Away: 52 },
    }),
  );
  for (let n = 0; n < 600 && !e.result; n++) {
    e.step([]);
    if (e.st.phase === 'live')
      assert.equal(e.mustFoul('Away'), false, `fouling at ${e.st.clock / 60} s`);
  }
});

test('basketball: a staff calls time after a make when the seconds it saves are worth more than keeping it, never for a person', () => {
  // the ball coming to Home after a make, the clock running on the inbound
  const at = (o) => {
      const e = new HE.HoopsLive();
      e.start(
        S.sampleStretch('staff-timeout', {
          restart: 'inbound-side',
          at: { x: 6, z: 7.62 },
          timeouts: { Home: 4, Away: 4 },
          ...o,
        }),
      );
      // (a moment in, every man's read of both teams' trips taken)
      for (let i = 0; i < 40; i++) e.step([]);
      return e.deadBallTimeout({ restart: 'after-make', ball: 'Home', at: { x: H.COURT.w, z: 0 } });
    },
    late = { period: 2, clock: 90 },
    down = { Home: 68, Away: 70 };
  // down two late with its timeouts to spare: the seconds the inbound runs off are worth more now
  assert.equal(at({ ...late, score: down }), 'Home');
  // up two scores, more clock running off is what it wants (up one score the seconds are near
  // even either way: which side of nothing they come out on is the forecast's, not the rule's)
  assert.equal(at({ ...late, score: { Home: 72, Away: 68 } }), '');
  // a person runs it: never called for him
  assert.equal(at({ ...late, score: down, people: ['Home'] }), '');
  // none left
  assert.equal(at({ ...late, score: down, timeouts: { Home: 0, Away: 4 } }), '');
  // early in the first half the timeout is worth more kept for the end
  assert.equal(at({ period: 1, clock: 1100, score: { Home: 8, Away: 10 } }), '');
  // the last minute the clock stops on the make anyway
  assert.equal(at({ period: 2, clock: 40, score: down }), '');
});

test('basketball: a defensive foul in the front court leaves at least 20 on the shot clock', () => {
  for (const [left, expect] of [
    [12, 20],
    [26, 26],
  ]) {
    // (the first stretch whose throw-in isn't picked off: the rule is the foul's, not the throw's)
    const { result } = firstOf(
      (i) =>
        S.sampleStretch('sc20' + (i || ''), {
          restart: 'inbound-side',
          at: { x: 8.5, z: -7.62 },
          clockRuns: false,
          shotClock: T30 / 60,
        }),
      // (a foul out on the floor: one down by the baseline is thrown in from the end line)
      (e) =>
        homeHas(e) &&
        e.inFront('Home', homeHas(e).x) &&
        e.inboundAt('Home', homeHas(e).x, homeHas(e).z).restart === 'inbound-side',
      (e) => {
        e.st.shotClock = left * 60;
        e.foul(e.team('Away')[0], homeHas(e), 'personal');
      },
    );
    assert.equal(result.next.restart, 'inbound-side');
    assert.equal(result.after.shotClock, expect);
  }
});

test('basketball: a shot in the air at the horn plays out and counts, nothing leaves a hand after it', () => {
  let beat = 0,
    horns = 0;
  for (let i = 0; i < 20; i++) {
    const events = [];
    let horn = -1,
      flying = false,
      released = 0;
    const e = run(
      S.sampleStretch('hz' + i, {
        restart: 'inbound-side',
        at: { x: 8.5, z: i % 2 ? 7.62 : -7.62 },
        clockRuns: false,
        period: 2,
        clock: 2 + (i % 6) * 0.5,
      }),
      12000,
      (x) => {
        const b = x.st.ball;
        for (const v of x.events) {
          events.push(v);
          if (v.t === 'buzzer') {
            horn = v.tick;
            flying = b.state === 'shot' && !!b.flight;
            released = b.segment;
          }
        }
        // after the horn the ball changes hands or leaves them only on the shot already up
        if (horn >= 0 && !flying)
          assert.ok(b.segment === released || b.state === 'dead', 'dead after the horn');
      },
    );
    const r = e.result;
    // the last seconds run out unless a dead ball stops the clock first: a basket (the clock stops
    // on a make in the last minute), a foul, a violation or the ball out of bounds (with this
    // little time left a sideline inbound runs one of the staff's plays, which can draw a foul)
    if (horn < 0) {
      assert.ok(!r.periodOver && r.next, 'a stretch that ends early ends on a dead ball');
      assert.ok(
        events.some((v) => ['make', 'foul', 'violation', 'turnover', 'whistle'].includes(v.t)),
        'only a dead ball stops the clock before the horn',
      );
    } else {
      assert.ok(r.periodOver, 'the half ends at the horn');
      horns++;
    }
    const make = events.find((v) => v.t === 'make');
    if (make && horn >= 0 && make.tick > horn)
      assert.ok(flying, 'only a shot already up counts after the horn');
    const scored = events.filter((v) => v.t === 'make').reduce((n, v) => n + v.points, 0);
    assert.equal(
      r.after.score.Home + r.after.score.Away,
      42 + scored,
      'every make is on the board',
    );
  }
  // (how many of them go to the horn is how many shots go in with that little time left: a
  // shot's outcome, not a rule)
  assert.ok(horns > 0, `the horn sounds in ${horns} of 20`);
  // the horn sounds with a shot on its way: it plays out, and a make counts (a stretch that ends
  // before a shot goes up, on a block or a turnover, has no such moment)
  for (let i = 0; i < 40 && !beat; i++) {
    const up = upTo(
      S.sampleStretch('bz' + i, {
        restart: 'inbound-side',
        at: { x: 8.5, z: 7.62 },
        clockRuns: false,
        period: 2,
      }),
      // (with the clock running: a shot fouled on the way up stopped it at the whistle; and no
      // whistle already blown on the play, a foul off the ball in the boxing out with it up: the
      // clock stops there, before the horn)
      (e) =>
        e.st.ball.state === 'shot' &&
        !!e.st.ball.flight &&
        !e.st.ft &&
        e.st.clockRuns &&
        !e.st.next,
      (e) => (e.st.clock = 1),
    );
    if (!up) continue;
    const { events, result } = up;
    const horn = events.find((v) => v.t === 'buzzer'),
      make = events.find((v) => v.t === 'make');
    assert.ok(horn && result.periodOver);
    if (make) {
      assert.ok(make.tick > horn.tick);
      assert.equal(result.after.score.Home + result.after.score.Away, 42 + make.points);
      beat++;
    }
  }
  assert.ok(beat > 0, 'a shot in the air at the horn still goes in');
});
