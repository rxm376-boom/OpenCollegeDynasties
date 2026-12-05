// Compiles the whole rules engine (lib/dynasty) once and shares the build between every test file
// and every run. Test files call `require('./dynasty-build.cjs')()` and get back the build folder
// (relative to the repo root), so `require('../' + out + '/engine.js')` loads the compiled engine.
//
// The folder name is a hash of every source file, so a build is reused until the engine changes,
// and parallel test processes never load a half-written build: the first process compiles into a
// private folder and renames it into place in one step; the others wait for that rename.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  v8 = require('node:v8'),
  { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'lib/dynasty');
const base = '.sites-runtime/dynasty-build';
const flags = [
  '--module',
  'commonjs',
  '--target',
  'ES2022',
  '--esModuleInterop',
  '--resolveJsonModule',
  '--skipLibCheck',
];

function sources(dir, list = []) {
  for (const entry of fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) sources(file, list);
    else list.push(file);
  }
  return list;
}

function fingerprint(files) {
  const hash = crypto.createHash('sha256');
  hash.update(flags.join(' '));
  hash.update(fs.readFileSync(path.join(root, 'node_modules/typescript/package.json')));
  for (const file of files) {
    hash.update(path.relative(src, file));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex').slice(0, 16);
}

let built = null;
function build() {
  if (built) return built;
  const files = sources(src);
  const rel = `${base}/${fingerprint(files)}`;
  const target = path.join(root, rel);
  const ready = path.join(target, '.ready');
  if (!fs.existsSync(ready) && !waitForOther(target, ready)) {
    const temp = `${target}.${process.pid}.${Date.now()}`;
    try {
      execFileSync(
        process.execPath,
        [
          path.join(root, 'node_modules/typescript/bin/tsc'),
          ...flags,
          '--rootDir',
          src,
          '--outDir',
          temp,
          ...files.filter((f) => f.endsWith('.ts')),
        ],
        { stdio: 'pipe', cwd: root },
      );
    } catch (error) {
      fs.rmSync(temp, { recursive: true, force: true });
      throw Error(String(error.stdout || '') + String(error.stderr || '') || error.message);
    }
    for (const file of files.filter((f) => f.endsWith('.mjs'))) {
      const to = path.join(temp, path.relative(src, file));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(file, to);
    }
    fs.writeFileSync(path.join(temp, 'package.json'), '{"type":"commonjs"}');
    fs.writeFileSync(path.join(temp, '.ready'), '');
    try {
      fs.renameSync(temp, target);
    } catch {
      // Another test process finished the same build first; theirs is identical.
      fs.rmSync(temp, { recursive: true, force: true });
    }
    fs.rmSync(`${target}.lock`, { recursive: true, force: true });
    if (!fs.existsSync(ready)) throw Error(`engine build missing at ${rel}`);
    prune(path.basename(target));
  }
  built = rel;
  return built;
}

// One process compiles; the rest wait for its build instead of compiling the same thing at once.
// Returns true once another process's build is ready, false when this process should build.
function waitForOther(target, ready) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const lock = `${target}.lock`;
  const deadline = Date.now() + 180000;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try {
      fs.mkdirSync(lock);
      process.on('exit', () => fs.rmSync(lock, { recursive: true, force: true }));
      return fs.existsSync(ready);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    if (fs.existsSync(ready)) return true;
    // A lock left by a killed run is taken over once it is older than any real build.
    let age = 0;
    try {
      age = Date.now() - fs.statSync(lock).mtimeMs;
    } catch {}
    if (age > 120000) fs.rmSync(lock, { recursive: true, force: true });
    if (Date.now() > deadline) throw Error(`timed out waiting for the engine build at ${target}`);
    Atomics.wait(pause, 0, 0, 100);
  }
}

// Keeps the folder small: drops builds of older engine versions.
function prune(keep) {
  const dir = path.join(root, base);
  for (const name of fs.readdirSync(dir)) {
    if (name === keep || name === keep + '.worlds') continue;
    if (name.includes('.') && !name.endsWith('.worlds')) continue;
    fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  }
}

// New worlds for tests. Building one takes several seconds (the opening recruiting market alone
// is most of it), and the suite asks for the same openings again and again, so each opening is
// built once per engine build and every later request gets its own copy: kept in memory for the
// file and on disk for the other test files. The engine is deterministic for the same options;
// only the dynasty's id and creation time are its own, so each copy gets fresh ones. Tests get
// new worlds only through this (tests/test-speed.test.cjs checks).
function worlds(E) {
  const dir = path.join(root, build() + '.worlds'),
    memory = new Map();
  fs.mkdirSync(dir, { recursive: true });
  return (options, ...rest) => {
    if (rest.length) return E.createWorld(options, ...rest);
    const key = crypto
      .createHash('sha256')
      .update(v8.serialize(options))
      .digest('hex')
      .slice(0, 24);
    let bytes = memory.get(key);
    const file = path.join(dir, key + '.bin');
    if (!bytes && fs.existsSync(file)) bytes = fs.readFileSync(file);
    if (!bytes) {
      bytes = v8.serialize(E.createWorld(options));
      const temp = `${file}.${process.pid}`;
      fs.writeFileSync(temp, bytes);
      fs.renameSync(temp, file);
    }
    memory.set(key, bytes);
    const w = v8.deserialize(bytes);
    w.id = 'd-' + E.uid();
    w.createdAt = Date.now();
    // createWorld leaves the world's school set active; a copy activates it the way the engine
    // does for any stored world
    E.activateSchools(w.customSchools, !!w.fcs, w.universe);
    return w;
  };
}

module.exports = build;
module.exports.worlds = worlds;
