// No hand-picked numbers in the live football engine. Every number in its files is worked out
// from the bodies, the field or the play's own code, or it says where it comes from: a
// constant whose doc comment carries a tag, or a line with a `// @tag: reason` (or such a comment
// line right above it). The tags: @rule (the rulebook), @measure (a measured body or ball),
// @play (the playbook), @scale (a rating's place on its scale), @code (how a reckoning is worked
// out: steps, caches, bins) and @show (what the broadcast shows). A new untagged number fails.
// 0, 1, 2, a half and 1e-N (a guard against dividing by zero) need no tag; nor do indexes and
// strides into flat arrays.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');

const FILES = [
  'lib/dynasty/live/football-engine.ts',
  'lib/dynasty/live/body.ts',
  'lib/dynasty/live/football-contest.ts',
  'lib/dynasty/live/football-value.ts',
];
const TAG = /@(rule|measure|code|play|scale|show)\b/;
const FREE = new Set(['0', '1', '2', '0.5']);

const parens = (l) => (l.match(/[([{]/g) || []).length - (l.match(/[)\]}]/g) || []).length;
const ends = (l) => /;\s*$/.test(l.replace(/\/\/.*/, ''));

/** Every untagged number in one file: [line, number, text]. */
function untagged(file) {
  const L = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8').split('\n');
  // a top-level constant whose doc or statement carries a tag covers its whole statement
  const covered = new Set();
  for (let i = 0; i < L.length; i++) {
    if (!/^(?:export )?const [A-Za-z_]/.test(L[i])) continue;
    let j = i,
      depth = 0;
    for (; j < L.length; j++) {
      depth += parens(L[j]);
      if (ends(L[j]) && depth <= 0) break;
    }
    let doc = '';
    for (let k = i - 1; k >= 0 && /^\s*(\/\*\*|\*)/.test(L[k]); k--) doc = L[k] + doc;
    if (TAG.test(doc) || TAG.test(L.slice(i, j + 1).join('\n')))
      for (let k = i; k <= j; k++) covered.add(k);
    i = j;
  }
  const out = [];
  let inComment = false;
  for (let i = 0; i < L.length; i++) {
    if (covered.has(i)) continue;
    let code = L[i];
    if (inComment) {
      if (!code.includes('*/')) continue;
      code = code.split('*/').slice(1).join('*/');
      inComment = false;
    }
    code = code.replace(/\/\*.*?\*\//g, '');
    if (code.includes('/*')) {
      code = code.split('/*')[0];
      inComment = true;
    }
    if (/\/\/.*@(rule|measure|code|play|scale|show)/.test(code)) continue;
    if (i > 0 && /^\s*\/\/.*@(rule|measure|code|play|scale|show)/.test(L[i - 1])) continue;
    code = code
      .replace(/\/\/.*/, '')
      .replace(/'(?:[^'\\]|\\.)*'/g, '""')
      .replace(/`[^`]*`/g, '""');
    const num = /(?<![\w.$])(\d+\.?\d*(?:e-?\d+)?)(?![\w.])/g;
    for (let m; (m = num.exec(code)); ) {
      const v = m[1],
        pre = code.slice(0, m.index),
        post = code.slice(m.index + v.length);
      if (FREE.has(v) || /^1e-\d+$/.test(v)) continue;
      // strides and indexes into flat arrays (x, y, z a tick; a table's rows)
      if (
        /\*\s*$/.test(pre) &&
        /^\s*(\+\s*\d|\]|\)\s*\])/.test(post) &&
        ['3', '4', '5', '6', '7', '16', '17', '32'].includes(v)
      )
        continue;
      if (/\[\s*$/.test(pre) && /^\s*\]/.test(post)) continue;
      if (/\[\s*[\w.]+\s*[+-]\s*$/.test(pre) && /^\s*\]/.test(post)) continue;
      if (/\bcase\s*$/.test(pre)) continue;
      out.push(`${file}:${i + 1}  ${v}  ${L[i].trim().slice(0, 100)}`);
    }
  }
  return out;
}

for (const file of FILES)
  test(`no hand-picked numbers: ${path.basename(file)}`, () => {
    const found = untagged(file);
    assert.equal(
      found.length,
      0,
      `untagged numbers (work each out from the bodies, the field or the play's code, or tag where it comes from):\n${found.join('\n')}`,
    );
  });

test('the guard catches a new untagged number', () => {
  const tmp = path.join(require('node:os').tmpdir(), `numbers-${process.pid}.ts`);
  fs.writeFileSync(
    tmp,
    [
      '/** A tagged one. @measure */',
      'const OK = 0.7;',
      'const BAD = 0.35;',
      'function f(x: number) {',
      '  return x * 1.6; // a reason without a tag',
      '}',
      'const g = (x: number) => x * 3; // @code: three a tick',
    ].join('\n'),
  );
  try {
    const found = untagged(path.relative(path.resolve(__dirname, '..'), tmp));
    assert.equal(found.length, 2, found.join('\n'));
    assert.ok(found[0].includes('0.35') && found[1].includes('1.6'));
  } finally {
    fs.unlinkSync(tmp);
  }
});
