// Plays one full athletic year (football FBS + FCS, men's basketball) the way the
// browser does, one calendar week per step, and for every step records:
//   - wall time, split by what ran inside it (each football step, each basketball event,
//     and the engine's own progress labels such as "Schools make portal offers")
//   - a CPU profile (<out>/profiles/NNN-label.cpuprofile)
//   - the world before the step (<out>/worlds/NNN-label.json.gz), so any step can be replayed
// It prints one line per step as it goes and writes <out>/steps.json and <out>/results.json
// (postseason results) at the end.
// Usage: node scripts/perf/year-one.cjs <outdir> [seed] [startWorld.json.gz]
const { execFileSync } = require('node:child_process'),
  fs = require('node:fs'),
  zlib = require('node:zlib'),
  path = require('node:path'),
  insp = require('node:inspector');
const dir = path.resolve('.sites-runtime/perf');
if (!process.env.NO_BUILD) {
  execFileSync(
    process.execPath,
    [
      'node_modules/typescript/bin/tsc',
      ...['--module', 'commonjs', '--target', 'ES2022', '--esModuleInterop'],
      ...['--resolveJsonModule', '--skipLibCheck', '--outDir', dir, 'lib/dynasty/engine.ts'],
    ],
    { stdio: 'inherit' },
  );
  for (const f of fs.readdirSync('lib/dynasty').filter((name) => name.endsWith('.mjs')))
    fs.copyFileSync('lib/dynasty/' + f, dir + '/' + f);
  fs.writeFileSync(dir + '/package.json', '{"type":"commonjs"}');
}
const E = require(dir + '/engine.js'),
  SE = require(dir + '/hoops/season.js');
const out = path.resolve(process.argv[2] || 'perf-out'),
  seed = process.argv[3] || 'year-one-1',
  start = process.argv[4];
fs.mkdirSync(out + '/profiles', { recursive: true });
fs.mkdirSync(out + '/worlds', { recursive: true });

// ---- Timing hooks: each named piece adds its wall time to the current step ----
let parts = {};
const add = (k, ms) => (parts[k] = (parts[k] || 0) + ms);
function wrap(mod, name, label) {
  const f = mod[name];
  mod[name] = function (...args) {
    const k = label(...args),
      t = performance.now();
    try {
      return f.apply(this, args);
    } finally {
      add(k, performance.now() - t);
    }
  };
}
wrap(E, 'advance', (w) => 'football ' + w.phase + (w.phase === 'regular' ? ' wk' + w.week : ''));
wrap(E, 'playBowls', () => 'football bowls');
wrap(E, 'playPlayoffRound', (w) => {
  const b = E.bracket(w);
  return 'football playoff round' + (b.rounds ? ' ' + b.rounds.findIndex((r) => r.some((g) => g.a && g.b && !g.bye && !g.winner)) : '');
});
wrap(SE, 'runEvent', (ctx) => ctx.s.sport + ' ' + SE.currentEvent(ctx.s).key);
let lastLabel = null,
  lastT = 0;
E.onProgress((text) => {
  const now = performance.now();
  if (lastLabel) add('  · ' + lastLabel, now - lastT);
  lastLabel = text;
  lastT = now;
});

const s = new insp.Session();
s.connect();
const post = (m, p) => new Promise((res, rej) => s.post(m, p || {}, (e, r) => (e ? rej(e) : res(r))));

(async () => {
  let w = start
    ? JSON.parse(zlib.gunzipSync(fs.readFileSync(start)))
    : E.createWorld({
        name: 'Year one profile',
        user: 'Coral Gables',
        seed,
        fcs: true,
        sports: ['football', 'mbb'],
        delegate: true,
      });
  if (start) w = E.loadWorld(w);
  const rows = [],
    startYear = w.calendar ? w.calendar.year : w.year;
  await post('Profiler.enable');
  await post('Profiler.setSamplingInterval', { interval: 500 });
  for (let i = 0; i < Number(process.env.MAX_STEPS || 120); i++) {
    const when = w.calendar ? `${w.calendar.year} wk${w.calendar.week}` : w.year + ' ' + w.phase,
      label = `${when} fb:${w.phase}${w.phase === 'regular' ? w.week : ''}`;
    const file = String(i).padStart(3, '0') + '-' + label.replace(/\W+/g, '_');
    fs.writeFileSync(out + '/worlds/' + file + '.json.gz', zlib.gzipSync(JSON.stringify(w), { level: 1 }));
    parts = {};
    lastLabel = null;
    await post('Profiler.start');
    const t = performance.now();
    w =
      !w.calendar && w.phase === 'playoff' && !E.bracket(w).champion
        ? E.act(w, { type: 'simulateRound' }, true)
        : E.act(w, { type: 'advance', until: 'week' }, true);
    const ms = performance.now() - t;
    if (lastLabel) add('  · ' + lastLabel, performance.now() - lastT);
    lastLabel = null;
    const { profile } = await post('Profiler.stop');
    if (ms > 1000) fs.writeFileSync(out + '/profiles/' + file + '.cpuprofile', JSON.stringify(profile));
    const sec = Math.round(ms) / 1000,
      split = Object.fromEntries(
        Object.entries(parts)
          .filter(([, v]) => v >= 50)
          .map(([k, v]) => [k, Math.round(v) / 1000]),
      );
    rows.push({ i, label, sec, split });
    console.log(
      `${String(i).padStart(3)} ${label.padEnd(28)} ${sec.toFixed(1).padStart(6)}s  ` +
        Object.entries(split)
          .map(([k, v]) => `${k.trim()} ${v.toFixed(1)}`)
          .join(' | '),
    );
    fs.writeFileSync(out + '/steps.json', JSON.stringify(rows, null, 1));
    const year = w.calendar ? w.calendar.year : w.year;
    if (year > startYear) break;
  }
  fs.writeFileSync(out + '/worlds/end.json.gz', zlib.gzipSync(JSON.stringify(w), { level: 1 }));
  const total = rows.reduce((n, r) => n + r.sec, 0);
  console.log('TOTAL', total.toFixed(1), 's over', rows.length, 'steps');
})();
