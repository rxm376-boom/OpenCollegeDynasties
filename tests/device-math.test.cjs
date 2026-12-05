// The simulation's own math, checked on every quick run: league turns run on members' devices,
// and a built-in that differs between them in its last bit plays a different game.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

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

test('the simulation never calls math or text functions that differ between devices', () => {
  // Files the simulation doesn't run: the 3D viewer's motion, the device-side plumbing, and a
  // live game's screen side (its cameras, replays and the devices read into inputs). A live
  // game's inputs are data once made, so a device's own math never reaches a result.
  const skip = new Set([
    'broadcast-motion.ts',
    'view-camera.ts',
    'hoops-camera.ts',
    'hoops-show.ts',
    'hoops-input.ts',
    'pad-input.ts',
    'football-camera.ts',
    'football-controls.ts',
    'pose-history.ts', // Render-only foot planting. Hoops presentation reads the lookback constant.
    'det-math.ts',
    'sound.ts',
    'worker.ts',
    'store.ts',
    'league-client.ts',
    'telemetry.ts',
    'league-worker.ts',
  ]);
  const banned = new Set([...MATH, 'random']),
    found = [];
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.ts') && !skip.has(f)) {
        const sf = ts.createSourceFile(p, fs.readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true);
        const at = (n) => p + ':' + (sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1);
        (function visit(n) {
          if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
            const { expression: obj, name } = n.expression;
            if (ts.isIdentifier(obj) && obj.text === 'Math' && banned.has(name.text))
              found.push(at(n) + ' Math.' + name.text);
            if (name.text === 'localeCompare') found.push(at(n) + ' localeCompare');
            if (name.text === 'toLocaleString' && !n.arguments.length)
              found.push(at(n) + ' toLocaleString()');
          }
          if (
            ts.isBinaryExpression(n) &&
            n.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken
          )
            found.push(at(n) + ' **');
          ts.forEachChild(n, visit);
        })(sf);
      }
    }
  })('lib/dynasty');
  // The world's own id is random when a dynasty is made, on one device, before anyone shares it.
  assert.deepEqual(
    found.filter((f) => !/engine\.ts:\d+ Math\.random/.test(f)),
    [],
    'use lib/dynasty/det-math.ts instead',
  );
});
