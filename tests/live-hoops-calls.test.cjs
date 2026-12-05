// Every call of every function in the basketball live engine, tick by tick, in the same whole game
// tests/live-hoops-game plays (the person's scheduled game, left before the tip, played by the two
// staffs): how many times each function runs a tick, and on the ticks looked at closely, how many
// of those calls are repeats, the same function with the same inputs on the same floor the same
// tick (tests/live-calls.cjs), work the tick could have done once and shared. Its own file: the
// count line in every function slows the game, so the game file's tick times stay its own.
// HOOPS_CALLS_EVERY: one tick in this many looked at closely (default 25). HOOPS_CALLS_TICKS: stop
// after this many ticks (a quick look; the whole game by default).
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs');
const buildDir = require('./dynasty-build.cjs')();
// (the count line goes into the engine as it loads: before anything requires it)
const { countCalls } = require('./live-calls.cjs');
const K = countCalls(path.resolve(buildDir, 'live'));
const { dir, zags, thumbs, play } = require('./live-hoops-play.cjs');
const E = require(path.resolve(dir, 'engine.js')),
  HL = require(path.resolve(dir, 'hoops/live.js')),
  HE = require(path.resolve(dir, 'live/hoops-engine.js')),
  G = require(path.resolve(dir, 'live/hoops-game.js')),
  R = require(path.resolve(dir, 'live/hoops-record.js'));
const progress = require('./progress.cjs');

/** The report, kept in the run's logs. */
const OUT = path.resolve(__dirname, '../.sites-runtime/test-logs/live-hoops-calls.txt');
const EVERY = Number(process.env.HOOPS_CALLS_EVERY || 25),
  STOP = Number(process.env.HOOPS_CALLS_TICKS || Infinity);
/** A function this short (characters of its body) costs less to work out again than to keep:
 *  listed, never failed for. */
const SMALL = 160;

class Stop extends Error {}

test('every function of the live engine runs once a tick for each thing it works out: no repeats on the same floor', () => {
  let w = zags();
  for (let i = 0; i < 40 && !HL.nextLive(w, 'mbb')?.ready; i++)
    w = E.act(w, { type: 'advance', until: 'event' });
  const live = HL.nextLive(w, 'mbb');
  assert.ok(live?.ready, 'the first game is up');
  w = E.act(w, HL.toGameDay(w.hoops.mbb, live));
  const opts = HL.liveOptions(w, live),
    game = new G.HoopsGame(opts),
    tape = new R.Tape('Spokane');
  play(game, tape, 0, thumbs(3));
  const record = JSON.parse(JSON.stringify(tape.record(game)));

  const P = HE.HoopsLive.prototype,
    step = P.step,
    moveAll = P.moveAll,
    think = P.think,
    n = K.names.length,
    calls = new Float64Array(n),
    ticksIn = new Float64Array(n),
    most = new Float64Array(n),
    mostAt = new Array(n).fill(''),
    looked = new Float64Array(n),
    repeats = new Float64Array(n),
    redone = new Float64Array(n),
    mostRepeats = new Float64Array(n),
    mostRepeatsAt = new Array(n).fill(''),
    small = K.size.map((z) => z < SMALL);
  let ticks = 0,
    closely = 0,
    cur = null;
  const when = (e) => {
    const c = Math.max(0, e.st.clock / 60);
    return `H${e.st.period} ${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`;
  };
  // (the floor changes as the men's moves are made and as the decisions are put in: a new stretch
  // of the tick, the same call after it no repeat)
  P.moveAll = function (...a) {
    K.epoch++;
    try {
      return moveAll.apply(this, a);
    } finally {
      K.epoch++;
    }
  };
  P.think = function (...a) {
    K.epoch++;
    try {
      return think.apply(this, a);
    } finally {
      K.epoch++;
    }
  };
  K.trial = () => (cur ? cur.trial : 0);
  P.step = function (inputs) {
    if (ticks >= STOP) throw new Stop();
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the engine the tick is on, for its what-if (K.trial)
    cur = this;
    K.c.fill(0, 0, n);
    const close = ticks % EVERY === 0;
    K.on = close;
    K.seen.clear();
    K.stack.length = 0;
    if (close) K.redone.fill(0, 0, n);
    let out;
    try {
      out = step.call(this, inputs);
    } finally {
      K.on = false;
    }
    ticks++;
    const at = when(this);
    for (let i = 0; i < n; i++) {
      const c = K.c[i];
      if (!c) continue;
      calls[i] += c;
      ticksIn[i]++;
      if (c > most[i]) {
        most[i] = c;
        mostAt[i] = at;
      }
    }
    if (close) {
      closely++;
      const rep = new Float64Array(n);
      for (const [k, c] of K.seen) {
        const id = Number(k.slice(0, k.indexOf('|')));
        looked[id] += c;
        if (c > 1) rep[id] += c - 1;
      }
      for (let i = 0; i < n; i++) redone[i] += K.redone[i];
      for (let i = 0; i < n; i++)
        if (rep[i]) {
          repeats[i] += rep[i];
          if (rep[i] > mostRepeats[i]) {
            mostRepeats[i] = rep[i];
            mostRepeatsAt[i] = at;
          }
        }
      K.seen.clear();
    }
    if (ticks % 6000 === 0) progress(`calls: ${ticks} ticks, ${closely} looked at closely, ${at}`);
    return out;
  };
  try {
    E.act(w, { type: 'hoopsLive', sport: 'mbb', key: live.key, record });
  } catch (err) {
    if (!(err instanceof Stop)) throw err;
  } finally {
    P.step = step;
    P.moveAll = moveAll;
    P.think = think;
  }

  // the report: every function by its repeats a tick, then by its calls a tick; and for each,
  // the functions its repeats were called from
  const fromOf = new Map();
  for (const [pair, took] of K.redoneFrom) {
    const id = Math.floor(pair / 65536),
      from = (pair % 65536) - 1;
    if (!fromOf.has(id)) fromOf.set(id, []);
    fromOf.get(id).push([from < 0 ? '(the tick)' : K.names[from], took / (closely || 1)]);
  }
  const rows = [];
  for (let i = 0; i < n; i++)
    if (calls[i])
      rows.push({
        name: K.names[i],
        from: (fromOf.get(i) ?? []).sort((a, b) => b[1] - a[1]).slice(0, 4),
        small: small[i],
        perTick: calls[i] / ticks,
        most: most[i],
        mostAt: mostAt[i],
        // (a share of its calls on the ticks looked at: the same share of the whole game's)
        repeatShare: looked[i] ? repeats[i] / looked[i] : 0,
        repeatsPerTick: closely ? repeats[i] / closely : 0,
        // (the calls its repeats took, theirs and every call inside them: the work sharing it saves)
        redonePerTick: closely ? redone[i] / closely : 0,
        mostRepeats: mostRepeats[i],
        mostRepeatsAt: mostRepeatsAt[i],
      });
  const pct = (x) => (100 * x).toFixed(1) + '%',
    f1 = (x) => (x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(1)),
    line = (r) =>
      `${r.name}${r.small ? ' (small)' : ''}: ${f1(r.perTick)} calls a tick (most ${r.most.toLocaleString('en-US')} at ${r.mostAt})` +
      (r.repeatsPerTick
        ? `, ${f1(r.repeatsPerTick)} repeats a tick, ${pct(r.repeatShare)} of its calls (most ${r.mostRepeats.toLocaleString('en-US')} at ${r.mostRepeatsAt}), its repeats ${f1(r.redonePerTick)} calls a tick with what they call`
        : '');
  const byRepeats = rows
      .filter((r) => r.repeatsPerTick > 0)
      .sort((a, b) => b.redonePerTick - a.redonePerTick),
    byCalls = [...rows].sort((a, b) => b.perTick - a.perTick),
    totalCalls = rows.reduce((s, r) => s + r.perTick, 0),
    totalRepeats = byRepeats.reduce((s, r) => s + r.repeatsPerTick, 0);
  const report = [
    `${ticks} ticks, ${closely} looked at closely (one in ${EVERY}); ${f1(totalCalls)} calls a tick, ${f1(totalRepeats)} of them repeats (${pct(totalRepeats / (totalCalls || 1))})`,
    '',
    'REPEATS: the same function, the same inputs, the same floor, the same tick; by the calls its repeats took, with every call inside them (the work sharing it would save)',
    ...byRepeats.flatMap((r) => [
      'REPEAT ' + line(r),
      ...r.from.map(([nm, v]) => `    from ${nm}: ${f1(v)} calls a tick redone`),
    ]),
    '',
    'CALLS: every function by its calls a tick',
    ...byCalls.map((r) => 'CALL ' + line(r)),
  ];
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, report.join('\n') + '\n');
  console.log(report.slice(0, 3).join('\n'));
  for (const r of byRepeats.slice(0, 80)) console.log('REPEAT ' + line(r));
  for (const r of byCalls.slice(0, 40)) console.log('CALL ' + line(r));
  const big = byRepeats.filter((r) => !r.small);
  assert.equal(
    big.length,
    0,
    `${big.length} functions work the same thing out more than once a tick:\n` +
      big
        .slice(0, 40)
        .map((r) => '  ' + line(r))
        .join('\n'),
  );
});
