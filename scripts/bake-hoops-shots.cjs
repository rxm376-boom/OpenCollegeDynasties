// Bakes the basketball shot table (lib/dynasty/live/hoops-shots.ts): every grid point's window,
// flown with hoops-ball.ts's own physics (flyWindow). Run it after changing the ball's physics;
// tests/live-hoops-shots.test.cjs fails until the table matches.
//
//   node scripts/bake-hoops-shots.cjs
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os'),
  { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const root = path.resolve(__dirname, '..');
function ball(out) {
  require(path.join(root, out, 'engine.js'));
  return require(path.join(root, out, 'live/hoops-ball.js'));
}

if (!isMainThread) {
  const HB = ball(workerData.out),
    cells = HB.windowCells(),
    bytes = [];
  for (let i = workerData.from; i < workerData.to; i++)
    bytes.push(...HB.packWindow(HB.flyWindow(cells[i])));
  parentPort.postMessage(bytes);
} else {
  process.chdir(root);
  const out = require(path.join(root, 'tests/dynasty-build.cjs'))(),
    HB = ball(out),
    lanes = Math.max(1, os.cpus().length);
  const bake = async (kind, n) => {
    const per = Math.ceil(n / lanes),
      parts = await Promise.all(
        Array.from(
          { length: lanes },
          (_, k) =>
            new Promise((done, fail) => {
              const w = new Worker(__filename, {
                workerData: { out, kind, from: k * per, to: Math.min(n, (k + 1) * per) },
              });
              w.on('message', done);
              w.on('error', fail);
            }),
        ),
      ),
      all = Buffer.from(parts.flat());
    HB.windowSpans(all);
    return all.toString('base64');
  };
  (async () => {
    const t0 = Date.now(),
      windows = await bake('window', HB.windowCells().length),
      file = path.join(root, 'lib/dynasty/live/hoops-shots.ts');
    fs.writeFileSync(
      file,
      `// The shot table (hoops-ball.ts): written by scripts/bake-hoops-shots.cjs from hoops-ball.ts's
// own flights. Don't edit: bake again when the ball's physics changes.
export const WINDOWS =
  '${windows}';
`,
    );
    console.log(
      `baked ${HB.windowCells().length} windows in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
    );
  })();
}
