// Every call of every function in the football live engine, tick by tick, in the same whole game
// tests/live-football-play plays (Coral Gables against Florida, the two staffs calling it): how
// many times each function runs a tick, and on the ticks looked at closely, how many of those
// calls are repeats, the same function with the same inputs at the same stretch of the same tick
// (tests/live-calls.cjs), work the tick could have done once and shared. Its own file: the count
// line in every function slows the game, so the game file's tick times stay its own.
// FOOTBALL_CALLS_EVERY: one tick in this many looked at closely (default 25). FOOTBALL_CALLS_TICKS:
// stop after this many ticks (a quick look; the whole game by default).
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs');
const build = require('./dynasty-build.cjs'),
  dir = build();
// (the count line goes into the engine as it loads: before anything requires it)
const { countCalls } = require('./live-calls.cjs');
const K = countCalls(path.resolve(dir, 'live'));
const E = require(path.resolve(dir, 'engine.js'));
const FB = require(path.resolve(dir, 'football.js')),
  FE = require(path.resolve(dir, 'live/football-engine.js')),
  G = require(path.resolve(dir, 'live/football-game.js'));
const progress = require('./progress.cjs');

/** The report, kept in the run's logs. */
const OUT = path.resolve(__dirname, '../.sites-runtime/test-logs/live-football-calls.txt');
const EVERY = Number(process.env.FOOTBALL_CALLS_EVERY || 25),
  STOP = Number(process.env.FOOTBALL_CALLS_TICKS || Infinity);
/** A function this short (characters of its body) costs less to work out again than to keep:
 *  listed, never failed for. */
const SMALL = 160;
/** The stretches of a tick: the field changes as each of these runs (the men's decisions, the
 *  blocks picked, bodies moved and run into each other, the ball moved), so the same call after
 *  one is no repeat of the call before it. */
const STAGES = ['think', 'settle', 'officiate', 'pickBlocks', 'collide', 'moveBall', 'bodies'];

test('every function of the football live engine runs once a tick for each thing it works out: no repeats on the same field', () => {
  const w = build.worlds(E)({ name: 'Live', user: 'Coral Gables', seed: 'live-game' });
  const m = FB.startMatch(w, {
    id: 'live-fixture',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
  const game = new G.LiveFootballGame(m, [], E.matchNumbers(w, m));
  const practice = game.practiceSetups();
  for (const _ of G.footballHost.warm({ seen: game.nextSeen(), practice, first: practice.length }));
  game.homeFirst = -1;

  const P = FE.FootballLive.prototype,
    step = P.step,
    kept = STAGES.map((k) => [k, P[k]]),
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
    snaps = 0,
    stopped = false;
  const when = (e) => {
    const s = e.s,
      c = Math.max(0, (s.clock ?? 0) / 60);
    return `snap ${snaps} Q${m.quarter} ${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')} ${s.phase}${s.snap >= 0 && s.tick >= s.snap ? ` +${((s.tick - s.snap) / 60).toFixed(2)}s` : ''}`;
  };
  for (const [k, f] of kept)
    P[k] = function (...a) {
      K.epoch++;
      try {
        return f.apply(this, a);
      } finally {
        K.epoch++;
      }
    };
  K.trial = null;
  P.step = function (inputs) {
    // (only the game's own engine: the practice and the runtime's other engines aren't its ticks)
    if (this !== game.engine || stopped) return step.call(this, inputs);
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
    if (ticks >= STOP) stopped = true;
    return out;
  };
  try {
    while (m.phase !== 'final' && snaps < 400 && !stopped) {
      while (!game.warmNext());
      if (game.endPeriod()) continue;
      game.prepare();
      const off = game.staffOffense(),
        setup = game.setup({ offense: off, defense: game.staffDefense(off) });
      game.begin(setup);
      for (let k = 0; k < 6000 && !game.engine.result && !stopped; k++) game.step([]);
      if (stopped) break;
      assert.ok(game.engine.result, `snap ${snaps} (${setup.kind} ${off}) ends`);
      game.finish();
      snaps++;
    }
  } finally {
    P.step = step;
    for (const [k, f] of kept) P[k] = f;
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
    `${snaps} snaps, ${ticks} ticks, ${closely} looked at closely (one in ${EVERY}); ${f1(totalCalls)} calls a tick, ${f1(totalRepeats)} of them repeats (${pct(totalRepeats / (totalCalls || 1))})`,
    '',
    'REPEATS: the same function, the same inputs, the same field, the same tick; by the calls its repeats took, with every call inside them (the work sharing it would save)',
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
