// The basketball shot tables (lib/dynasty/live/hoops-shots.ts) are the ball's own physics, baked
// offline by scripts/bake-hoops-shots.cjs: grid points spread over every form, flown again here,
// must match what the tables hold, so a change to the physics can't ship with stale tables.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const dir = require('./dynasty-build.cjs')();
require(path.resolve(dir, 'engine.js'));
const HB = require(path.resolve(dir, 'live/hoops-ball.js')),
  S = require(path.resolve(dir, 'live/hoops-shots.js'));

const bytes = (s) => Buffer.from(s, 'base64');
// every so many cells across the whole table, so each form and reach is covered
const sample = (n, every) =>
  Array.from({ length: Math.ceil(n / every) }, (_, k) => k * every + (k % 7));

test('the window table is the ball physics flown again', () => {
  const cells = HB.windowCells(),
    t = new Uint8Array(bytes(S.WINDOWS)),
    // (each cell's window where the table has it: the table ends where the grid's last does)
    at = HB.windowSpans(t);
  for (const i of sample(cells.length, 487).filter((i) => i < cells.length)) {
    const got = [...t.subarray(at[i], at[i + 1])];
    assert.deepEqual(got, HB.packWindow(HB.flyWindow(cells[i])), `window cell ${i}`);
  }
});

test('a shot reads its chance off the tables: an open layup goes in more than a long three, each as its flights do', () => {
  const H = require(path.resolve(dir, 'live/hoops.js')),
    K = require(path.resolve(dir, 'live/hoops-run.js')),
    luck = K.luck('shots-read'),
    rim = [H.HOOP_X, 0],
    rel = (loft, from, long, wide) => ({
      arc: HB.arcOf(loft, from[1], Math.hypot(rim[0] - from[0], from[2])),
      loft,
      bank: false,
      long,
      wide,
      short: 0,
    }),
    lay = [rim[0] - 0.8, 2.9, 0.4],
    three = [rim[0] - 7, 2.6, 2],
    // (a three let go with the spread a long throw has, twice a layup's)
    rl = rel(0, lay, 0.08, 0.06),
    rt = rel(3, three, 0.16, 0.1),
    a = HB.makeChance(lay, rim, rl),
    b = HB.makeChance(three, rim, rt);
  assert.ok(a > b && b > 0, `layup ${a.toFixed(2)} vs three ${b.toFixed(2)}`);
  const N = 2000;
  for (const [from, r, read] of [
    [lay, rl, a],
    [three, rt, b],
  ]) {
    let made = 0;
    for (let i = 0; i < N; i++) if (HB.shotFlight(luck, from, rim, r).m.made >= 0) made++;
    const flown = made / N,
      se = Math.sqrt((flown * (1 - flown)) / N);
    assert.ok(Math.abs(read - flown) < 4 * se + 0.03, `read ${read.toFixed(3)} flown ${flown}`);
  }
});

test('an open three from the line misses long or short about twice as far as wide, and no miss of any shot is an air ball', () => {
  const O = require(path.resolve(dir, 'live/hoops-odds.js')),
    { SKILL_KEYS } = require(path.resolve(dir, 'hoops/skills.js'));
  const rim = [13.5, 0],
    from = [rim[0] - 6.75, 2.5, 0];
  for (const rating of [50, 65, 80]) {
    const skill = Object.fromEntries(SKILL_KEYS.map((k) => [k, rating])),
      m = {
        kind: 'three',
        from,
        rim,
        arc: HB.arcOf(3, from[1], 6.75),
        loft: 3,
        bank: false,
        body: 0,
        contest: 0,
        by: null,
        on: 0,
        offDribble: false,
        off: 0,
        move: 'jumper',
        knock: 0,
        steady: 1,
      },
      r = O.shotRelease({ skill }, m),
      ratio = r.long / r.wide;
    assert.ok(
      ratio > 1.7 && ratio < 2.5,
      `rated ${rating}: long ${r.long.toFixed(3)}, wide ${r.wide.toFixed(3)}`,
    );
  }
  // every throw a release sends, however far off, catches the iron or the glass: a poor shooter
  // from the line, from deep, and a heave from past half court, at both baskets and
  // from either side of the floor
  const H = require(path.resolve(dir, 'live/hoops.js')),
    luck = { a: 7 };
  for (const rating of [20, 50])
    for (const d of [6.75, 8.5, 15])
      for (const side of [1, -1])
        for (const ang of [0, 0.7, 1.3]) {
          const skill = Object.fromEntries(SKILL_KEYS.map((k) => [k, rating])),
            hoop = [side * H.HOOP_X, 0],
            at = [hoop[0] - side * d * Math.cos(ang), 2.5, d * Math.sin(ang)],
            m = {
              kind: 'three',
              from: at,
              rim: hoop,
              arc: HB.arcOf(3, at[1], d),
              loft: 3,
              bank: false,
              body: 0,
              contest: 0,
              by: null,
              on: 0,
              offDribble: false,
              off: 0,
              move: 'jumper',
              knock: 0,
              steady: 1,
            },
            r = O.shotRelease({ skill }, m);
          for (let i = 0; i < 40; i++) {
            const f = HB.shotFlight(luck, at, hoop, r);
            assert.ok(
              f.m.made >= 0 || f.rimAt >= 0,
              `rated ${rating} from ${d} m at ${ang}: a miss that touched nothing`,
            );
          }
        }
});
