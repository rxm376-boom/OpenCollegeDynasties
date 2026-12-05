// A long full-world run the way the browser plays it: FBS + FCS football with both basketball
// sports, the user on autopilot, each action applied in place (as the Web Worker does). Prints
// one JSON row per season with step times, save size and the money and fan numbers that
// the maintainer's no-takeaway rule watches. Usage:
//   node scripts/full-world-soak.cjs <years> [seed] [saveAtYear]
// Compiles lib/dynasty into .sites-runtime/soak first.
const { execFileSync } = require('node:child_process'),
  fs = require('node:fs'),
  dir = '.sites-runtime/soak';
execFileSync(
  process.execPath,
  [
    'node_modules/typescript/bin/tsc',
    '--module',
    'commonjs',
    '--target',
    'ES2022',
    '--esModuleInterop',
    '--resolveJsonModule',
    '--skipLibCheck',
    '--outDir',
    dir,
    'lib/dynasty/engine.ts',
  ],
  { stdio: 'inherit' },
);
for (const f of fs.readdirSync('lib/dynasty').filter((name) => name.endsWith('.mjs')))
  fs.copyFileSync('lib/dynasty/' + f, dir + '/' + f);
fs.writeFileSync(dir + '/package.json', '{"type":"commonjs"}');
const E = require('../' + dir + '/engine.js'),
  DIV = require('../' + dir + '/divisions.js');
const years = Number(process.argv[2] || 20),
  seed = process.argv[3] || 'full-soak-1',
  saveAt = Number(process.argv[4] || 0);
let w = E.createWorld({
  name: 'Full soak',
  user: 'Coral Gables',
  seed,
  fcs: true,
  sports: ['football', 'mbb'],
  delegate: true,
});
const start = w.year,
  med = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
for (let n = 0; n < years; n++) {
  const steps = {};
  for (let k = 0; k < 80 && w.year === start + n; k++) {
    const label = w.phase,
      t = Date.now();
    if (saveAt && w.year === start + saveAt - 1 && w.phase === 'transfers') {
      fs.writeFileSync(
        process.env.SOAK_SAVE || '/tmp/soak-transfers.json',
        JSON.stringify(w),
      );
      console.error('saved transfers world');
    }
    w =
      w.phase === 'playoff' && !E.bracket(w).champion
        ? E.act(w, { type: 'simulateRound' }, true)
        : E.act(w, { type: 'advance', target: 15 }, true);
    steps[label] = Math.round(((steps[label] || 0) + (Date.now() - t) / 1000) * 10) / 10;
  }
  E.validateWorld(w);
  const fbs = w.schools.filter((s) => !DIV.isFcsNow(w, s.name)),
    me = E.schoolOf(w),
    asks = w.schools.flatMap((s) => (s.agenda?.history || []).filter((h) => h.year === w.year - 1));
  console.log(
    JSON.stringify({
      year: w.year,
      mb: Math.round(Buffer.byteLength(JSON.stringify(w)) / 1e6),
      steps,
      cashMin: Math.round(Math.min(...w.schools.map((s) => s.cash)) / 1e6),
      cashMed: Math.round(med(w.schools.map((s) => s.cash)) / 1e6),
      debtSchools: w.schools.filter((s) => (s.treasury?.loans || []).length).length,
      facilitiesMed: med(fbs.map((s) => s.attributes.facilities)),
      fansMed: Math.round(med(w.schools.map((s) => s.audience?.fanSupport ?? 0))),
      asksMet: asks.reduce((n, h) => n + h.met, 0),
      asksMissed: asks.reduce((n, h) => n + h.missed, 0),
      nilOverCap: w.schools.filter((s) => s.nil + E.hoopsShare(w, s.name) > E.REVENUE_SHARE_CAP + 5000)
        .length,
      user: { cash: Math.round(me.cash / 1e6), fans: me.audience?.fanSupport, fac: me.attributes.facilities },
    }),
  );
}
