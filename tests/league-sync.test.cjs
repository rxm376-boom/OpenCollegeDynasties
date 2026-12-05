// Online league turns run on members' devices and are re-played by others to catch changed
// results, so every device must get exactly the same world from the same turn. These tests run
// turns twice: once normally, and once with every platform-dependent function changed (math
// built-ins, alphabetical order, number formatting, the sort algorithm, the time zone). The
// results must match to the byte. A guard also keeps those functions out of the simulation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const dir = require('./dynasty-build.cjs')();
const SIM = require('../' + dir + '/league-sim.js');
const CHECK = require('../' + dir + '/league-check.js');
const DM = require('../' + dir + '/det-math.js');
const CAL = require('../' + dir + '/calendar.js');

// ---- A device that differs in every way the platform is allowed to differ -------------------
const MATH = [
  'exp',
  'log',
  'log2',
  'log10',
  'log1p',
  'expm1',
  'pow',
  'sin',
  'cos',
  'tan',
  'atan',
  'atan2',
  'asin',
  'acos',
  'hypot',
  'cbrt',
  'sinh',
  'cosh',
  'tanh',
];
function mergeSort(compare) {
  const items = [];
  let undef = 0;
  for (let i = 0; i < this.length; i++)
    if (!(i in this)) continue;
    else if (this[i] === undefined) undef++;
    else items.push(this[i]);
  const cmp = compare
    ? (a, b) => {
        const r = +compare(a, b);
        return r !== r ? 0 : r;
      }
    : (a, b) => {
        const x = String(a),
          y = String(b);
        return x < y ? -1 : x > y ? 1 : 0;
      };
  let src = items,
    dst = new Array(items.length);
  for (let width = 1; width < src.length; width *= 2) {
    for (let lo = 0; lo < src.length; lo += 2 * width) {
      const mid = Math.min(lo + width, src.length),
        hi = Math.min(lo + 2 * width, src.length);
      let i = lo,
        j = mid,
        k = lo;
      while (i < mid && j < hi) dst[k++] = cmp(src[j], src[i]) < 0 ? src[j++] : src[i++];
      while (i < mid) dst[k++] = src[i++];
      while (j < hi) dst[k++] = src[j++];
    }
    [src, dst] = [dst, src];
  }
  const n = this.length;
  for (let i = 0; i < src.length; i++) this[i] = src[i];
  for (let i = src.length; i < src.length + undef; i++) this[i] = undefined;
  for (let i = src.length + undef; i < n; i++) delete this[i];
  return this;
}
function otherDevice(run) {
  const saved = Object.fromEntries(MATH.map((k) => [k, Math[k]])),
    random = Math.random,
    sort = Array.prototype.sort,
    locale = String.prototype.localeCompare,
    numberText = Number.prototype.toLocaleString,
    tz = process.env.TZ;
  for (const k of MATH) Math[k] = (...a) => saved[k](...a) * (1 + 2 ** -40) + 1e-300;
  Math.random = () => 0.5;
  Array.prototype.sort = mergeSort;
  String.prototype.localeCompare = function (b) {
    return -locale.call(String(this), b);
  };
  // A language named in the call is the same everywhere; the device's own one is not.
  Number.prototype.toLocaleString = function (lang, options) {
    return lang ? numberText.call(this, lang, options) : '#' + numberText.call(this, 'de-DE');
  };
  process.env.TZ = 'Asia/Kathmandu';
  try {
    return run();
  } finally {
    Object.assign(Math, saved);
    Math.random = random;
    Array.prototype.sort = sort;
    String.prototype.localeCompare = locale;
    Number.prototype.toLocaleString = numberText;
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
}
const play = (inputText) => CHECK.worldText(SIM.simulateStep(JSON.parse(inputText)).world);

test('the same math answers as the built-ins, and whole numbers for powers of two', () => {
  const rel = (a, b) => (a === b ? 0 : Math.abs(a - b) / Math.max(Math.abs(b), 1e-300));
  for (let i = 0; i < 2000; i++) {
    const x = (i - 1000) / 37,
      p = Math.abs(x) + 0.001;
    assert.ok(rel(DM.exp(x), Math.exp(x)) < 1e-14, 'exp ' + x);
    assert.ok(rel(DM.log(p * 1000), Math.log(p * 1000)) < 1e-14, 'log ' + p);
    assert.ok(rel(DM.sin(x), Math.sin(x)) < 1e-13 || Math.abs(DM.sin(x)) < 1e-12, 'sin ' + x);
    assert.ok(rel(DM.cos(x), Math.cos(x)) < 1e-13 || Math.abs(DM.cos(x)) < 1e-12, 'cos ' + x);
    assert.ok(rel(DM.atan2(x, p), Math.atan2(x, p)) < 1e-14, 'atan2 ' + x);
    assert.ok(rel(DM.pow(p, 1.5), Math.pow(p, 1.5)) < 1e-13, 'pow ' + p);
  }
  for (let k = 0; k < 12; k++) {
    assert.equal(DM.log2(2 ** k), k);
    assert.equal(DM.pow(2, k), 2 ** k);
  }
  assert.equal(DM.pow(2, Math.ceil(DM.log2(12))), 16);
});

test('a football league season plays the same on a different device', () => {
  const humans = ['Coral Gables', 'Texas', 'State of Ohio'];
  let { world } = SIM.simulateStep({
    op: 'start',
    leagueId: 'lg-sync',
    name: 'Sync',
    host: humans[0],
    humans,
  });
  const check = new Set([
      'regular',
      'early',
      'championship',
      'playoff',
      'departures',
      'transfers',
      'development',
      'final',
      'review',
    ]),
    checked = [];
  for (let steps = 0; world.year === 2026 && steps < 60; steps++) {
    // the host readies up; the other two let the timer run out and get staff autopilot
    const input = JSON.stringify({ op: 'step', world, actions: [], humans, idle: humans.slice(1) }),
      next = SIM.simulateStep(JSON.parse(input)).world;
    if (check.has(world.phase)) {
      check.delete(world.phase);
      checked.push(world.phase);
      assert.equal(
        otherDevice(() => play(input)),
        CHECK.worldText(next),
        'the ' + world.phase + ' turn differs on another device',
      );
    }
    world = next;
  }
  assert.deepEqual([...check], [], 'every kind of turn was checked: ' + checked.join(', '));
});

test('a basketball league plays the same on a different device', () => {
  let { world } = SIM.simulateStep({
    op: 'start',
    leagueId: 'hoops-sync',
    name: 'Hoops',
    host: 'Spokane',
    humans: ['Spokane', 'Durham'],
    sports: ['mbb'],
  });
  const humans = world.league.humans;
  let checked = 0;
  for (let steps = 0; steps < 40 && checked < 4; steps++) {
    const input = JSON.stringify({ op: 'step', world, actions: [], humans, idle: humans }),
      next = SIM.simulateStep(JSON.parse(input)).world;
    // games weeks and signing deadlines
    if (steps % 6 === 0 || CAL.deadlinesToday(world).length) {
      assert.equal(
        otherDevice(() => play(input)),
        CHECK.worldText(next),
        'step ' + steps,
      );
      checked++;
    }
    world = next;
  }
  assert.equal(checked, 4);
});

test('a league started mid-season from a real season plays the same on a different device', () => {
  // A real season through Sunday, October 25: another league's schedule with made-up scores.
  const E = require('../' + dir + '/engine.js');
  E.activateSchools([], true, undefined);
  const source = require('./dynasty-build.cjs').worlds(E)({
      name: 'source',
      user: 'Texas',
      seed: 'real-life',
      fcs: true,
      sports: ['football', 'mbb'],
    }),
    day = (g) => new Date(+CAL.weekStart(2026, g.wk) + g.d * 864e5).toISOString().slice(0, 10);
  const football = source.season.games.map((g, i) =>
      g.week <= 9
        ? { h: g.home, a: g.away, week: g.week, hs: 30 + (i % 9), as: 10 + (i % 11) }
        : { h: g.home, a: g.away, week: g.week },
    ),
    mbb = source.hoops.mbb.games
      .filter((g) => 'cne'.includes(g.k))
      .map((g) => ({ h: g.h, a: g.a, date: day(g) }));
  const base = {
    format: 'cfb-dynasty-universe',
    year: 2026,
    name: 'Real season',
    schools: [],
    season: {
      through: '2026-10-25',
      football: {
        weeks: source.season.config.weeks,
        games: football,
        polls: [{ week: 9, teams: ['State of Ohio', 'Texas'] }],
      },
      mbb: { games: mbb, polls: [{ date: '2026-10-19', teams: ['Spokane', 'Durham'] }] },
    },
  };
  const input = JSON.stringify({
    op: 'start',
    leagueId: 'lg-drop-in',
    name: 'Drop-in',
    host: 'Texas',
    humans: ['Texas', 'Coral Gables'],
    sports: ['football', 'mbb'],
    base,
    createdAt: 1,
  });
  const { world } = SIM.simulateStep(JSON.parse(input));
  assert.equal(world.week, 10, 'the league starts at the first week after the results');
  assert.ok(world.season.games.filter((g) => g.week <= 9).every((g) => g.winner));
  assert.equal(
    otherDevice(() => play(input)),
    CHECK.worldText(world),
    'the start differs on another device',
  );
  // and the first turn after it
  const step = JSON.stringify({
    op: 'step',
    world,
    actions: [],
    humans: ['Texas', 'Coral Gables'],
    idle: ['Texas', 'Coral Gables'],
  });
  assert.equal(
    otherDevice(() => play(step)),
    play(step),
    'the first turn differs on another device',
  );
});

test('turn checks are spread over members and the same on every device', async () => {
  assert.equal(
    await CHECK.fingerprint('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  assert.ok(CHECK.checksTurn('Texas', 4, 2), 'small leagues: everyone checks');
  let total = 0;
  for (let r = 0; r < 400; r++)
    for (let m = 0; m < 9; m++) total += CHECK.checksTurn('School ' + m, r, 9) ? 1 : 0;
  assert.ok(total / 400 > 1.4 && total / 400 < 2.6, 'about two checkers a turn: ' + total / 400);
});
