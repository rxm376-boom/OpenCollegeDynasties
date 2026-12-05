// The one way to run tests. Compiles the engine once, then runs test files in parallel (one per
// core), longest first, each run to its end however long it takes. See docs/TESTING.md.
//
//   pnpm test                 the quick suite: every test file except the slow ones
//   pnpm test tests/x.test.cjs tests/y.test.cjs   just those files
//   pnpm check tests/x.test.cjs                   type check, the quick suite and those files
//   pnpm test --slow          only the slow files (run in the background after a merge)
//   pnpm test --all           every file
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
process.chdir(root);

// Files that take more than about a minute each: whole seasons and multi-season runs. `pnpm check`
// leaves them out so a merge waits minutes, not half an hour; they run with --slow (in the
// background right after a merge) or --all. A file the quick check finds slower than
// QUICK_LIMIT_S is reported so it is sped up or moved here.
const SLOW = [
  'tests/calendar.test.cjs',
  'tests/commissioner.test.cjs',
  'tests/department.test.cjs',
  'tests/drop-in.test.cjs',
  'tests/dynasty.test.cjs',
  'tests/dynasty-multiyear.test.cjs',
  'tests/dynasty-experience.test.cjs',
  'tests/fcs.test.cjs',
  'tests/football-gameplay.test.cjs',
  // plays a sample of a whole season of games
  'tests/football-realism.test.cjs',
  'tests/founded-school.test.cjs',
  'tests/game-feel.test.cjs',
  'tests/heritage.test.cjs',
  'tests/hoops.test.cjs',
  'tests/hoops-depth.test.cjs',
  'tests/hoops-program.test.cjs',
  // whole live games, every tick of them played out
  'tests/live-hoops-ai.test.cjs',
  'tests/live-hoops-calls.test.cjs',
  'tests/live-football-calls.test.cjs',
  'tests/live-hoops-controls.test.cjs',
  'tests/live-hoops-games.test.cjs',
  'tests/live-hoops-game.test.cjs',
  'tests/live-football-real.test.cjs',
  'tests/live-hoops-runner.test.cjs',
  'tests/live-hoops-seasons.test.cjs',
  'tests/live-engine.test.cjs',
  'tests/live-engine-book.test.cjs',
  'tests/live-engine-runs.test.cjs',
  'tests/league.test.cjs',
  'tests/league-sync.test.cjs',
  'tests/long-run-balance.test.cjs',
  'tests/management-tradeoffs.test.cjs',
  'tests/no-shortcuts.test.cjs',
  'tests/pedigree.test.cjs',
  'tests/postseason.test.cjs',
  'tests/roster-life.test.cjs',
  'tests/universe.test.cjs',
  'tests/universe-gaps.test.cjs',
];
// Every file runs to its end, however long it takes: no file is cut short.
const limitOf = () => Infinity;
const QUICK_LIMIT_S = 60;
const TIMES = '.sites-runtime/test-times.json';
// Each file's full TAP output, for reading a failure in full.
const LOGS = '.sites-runtime/test-logs';

const args = process.argv.slice(2);
const named = args.filter((a) => !a.startsWith('--'));
const all = fs
  .readdirSync('tests')
  .filter((f) => f.endsWith('.test.cjs'))
  .map((f) => 'tests/' + f);
const quickSet = all.filter((f) => !SLOW.includes(f)),
  picked = named.map((f) => (f.startsWith('tests/') ? f : 'tests/' + f)),
  files = args.includes('--all')
    ? all
    : args.includes('--slow')
      ? SLOW
      : [...new Set([...(args.includes('--quick') || !picked.length ? quickSet : []), ...picked])];
for (const f of files) if (!fs.existsSync(f)) throw Error(`no test file ${f}`);

let times = {};
try {
  times = JSON.parse(fs.readFileSync(TIMES, 'utf8'));
} catch {}
files.sort((a, b) => (times[b] ?? 60) - (times[a] ?? 60));

fs.mkdirSync(LOGS, { recursive: true });
// milestones as the run goes (tests/progress.cjs): each test as it ends, and the long files' own
// lines (a whole game's clock), printed as they come
const progress = require('../tests/progress.cjs');
fs.writeFileSync(progress.FILE, '');
let shown = 0;
const watch = setInterval(() => {
  const all = fs.readFileSync(progress.FILE, 'utf8');
  if (all.length > shown) process.stdout.write(all.slice(shown).replace(/^/gm, '  … '));
  shown = all.length;
}, 2000);
const started = Date.now();
const secs = (ms) => (ms / 1000).toFixed(1) + 's';
process.stdout.write('Compiling the engine... ');
const t0 = Date.now();
require('../tests/dynasty-build.cjs')();
console.log(secs(Date.now() - t0));

const workers = Math.max(1, Math.min(files.length, os.availableParallelism()));
console.log(`Running ${files.length} test files, ${workers} at a time\n`);

const results = [];
const queue = [...files];
async function worker() {
  while (queue.length) {
    const file = queue.shift();
    results.push(await run(file));
  }
}
function run(file) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(
      process.execPath,
      ['--test', '--test-reporter=tap', file],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '',
      line = '';
    const name = path.basename(file, '.test.cjs');
    child.stdout.on('data', (d) => {
      out += d;
      // each top-level test as it ends
      const lines = (line + d).split('\n');
      line = lines.pop();
      for (const l of lines)
        if (/^(not )?ok \d+ - /.test(l))
          progress(`${name} ${secs(Date.now() - start)}: ${l.slice(0, 120)}`);
    });
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      const ms = Date.now() - start;
      fs.writeFileSync(`${LOGS}/${path.basename(file, '.test.cjs')}.tap`, out);
      const ok = code === 0;
      const note = ok ? '' : 'FAILED';
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${secs(ms).padStart(7)}  ${file} ${note}`);
      if (!ok) console.log(failures(out));
      resolve({ file, ms, ok });
    });
  });
}
// The failing tests' names and first error lines, not the whole TAP log.
function failures(tap) {
  const lines = tap.split('\n');
  const keep = [];
  lines.forEach((line, i) => {
    if (/^\s*not ok /.test(line) && !/# SKIP/.test(line)) {
      keep.push('    ' + line.trim());
      const err = lines.slice(i + 1, i + 30).find((l) => /^\s+error: /.test(l));
      if (err) keep.push('      ' + err.trim());
    }
  });
  if (!keep.length) keep.push(lines.slice(-25).join('\n'));
  return keep.join('\n');
}

await Promise.all(Array.from({ length: workers }, worker));
clearInterval(watch);

for (const r of results) if (r.ok) times[r.file] = Math.round(r.ms / 1000);
fs.mkdirSync(path.dirname(TIMES), { recursive: true });
fs.writeFileSync(TIMES, JSON.stringify(times, null, 1));

const failed = results.filter((r) => !r.ok);
const dragging = results.filter(
  (r) => r.ok && quickSet.includes(r.file) && r.ms > QUICK_LIMIT_S * 1000,
);
for (const r of dragging)
  console.log(
    `\nSLOW ${r.file} took ${secs(r.ms)} in the quick suite: speed it up or add it to SLOW in scripts/test.mjs`,
  );
console.log(
  `\n${results.length - failed.length} passed, ${failed.length} failed, ${secs(Date.now() - started)} total`,
);
if (failed.length) {
  for (const r of failed) console.log(`  FAIL  ${r.file}`);
  process.exit(1);
}
