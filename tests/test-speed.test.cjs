// Keeps the suite fast (docs/TESTING.md). Each rule bans a pattern that once cost the suite
// minutes: test files compiling the engine on their own, building every world from scratch,
// hard-coded build folders, and running files one by one outside the runner.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');

const root = path.resolve(__dirname, '..'),
  read = (file) => fs.readFileSync(path.join(root, file), 'utf8'),
  tests = fs
    .readdirSync(path.join(root, 'tests'))
    .filter((f) => f.endsWith('.cjs') && f !== 'dynasty-build.cjs' && f !== 'test-speed.test.cjs')
    .map((f) => 'tests/' + f),
  // helpers that test files load to get the engine
  helpers = ['scripts/football-test-build.cjs'];

function offenders(pattern) {
  return [...tests, ...helpers].filter((f) => pattern.test(read(f)));
}

test('no test file compiles the engine itself: they all share tests/dynasty-build.cjs', () => {
  assert.deepEqual(offenders(/typescript\/bin\/tsc|\btsc\b['"]/), []);
  assert.deepEqual(offenders(/execFileSync\(\s*process\.execPath/), []);
});

test('no test file builds a world from scratch: new worlds come from newWorld()', () => {
  // createWorld costs seconds; the shared builder makes each opening once and copies it
  assert.deepEqual(offenders(/\bcreateWorld\(/), []);
});

test('no test file hard-codes a build folder under .sites-runtime', () => {
  assert.deepEqual(offenders(/['"`]\.sites-runtime\//), []);
});

test('every slow file the runner lists exists, and the quick suite is most of the files', () => {
  const runner = read('scripts/test.mjs'),
    slow = [...runner.match(/const SLOW = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(
      (m) => m[1],
    ),
    all = tests.filter((f) => f.endsWith('.test.cjs'));
  for (const f of slow) assert.ok(fs.existsSync(path.join(root, f)), `${f} in SLOW does not exist`);
  assert.ok(
    slow.length < (all.length + 1) / 2,
    `${slow.length} of ${all.length + 1} files are slow`,
  );
});

test('the docs and scripts run tests through the runner, never node --test over every file', () => {
  for (const file of ['CLAUDE.md', 'README.md', 'docs/TESTING.md', 'package.json'])
    assert.doesNotMatch(read(file), /node --test[^\n]*tests\/\*\.test\.cjs/, file);
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts.test, /scripts\/test\.mjs/);
  assert.match(pkg.scripts.check, /scripts\/test\.mjs/);
  for (const flow of fs.readdirSync(path.join(root, '.github/workflows')))
    assert.doesNotMatch(read('.github/workflows/' + flow), /node --test /, flow);
});
