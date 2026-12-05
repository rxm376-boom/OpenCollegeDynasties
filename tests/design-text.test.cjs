const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  ts = require('typescript');

// Words and numbers never run together ("NoNFLdraft yet.", "Asks for2027", "2won").
// React renders `No {league} draft yet.` as three DOM text nodes: "No ", "NFL", " draft yet.".
// Anything that reads the page node by node (screen readers, the accessibility tree, page-reading
// tools) trims each node's edges and loses the spaces. A phrase with a name or number in it is
// one string, so it renders as one text node: {`No ${league} draft yet.`}.
// See DESIGN_SYSTEM.md, "One phrase, one string".
const root = path.join(__dirname, '..');

/** The rendered value of JSX text under React's whitespace rule. */
function jsxTextValue(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  if (lines.length === 1) return raw;
  return lines
    .map((l, i) => {
      let s = l;
      if (i > 0) s = s.replace(/^[ \t]+/, '');
      if (i < lines.length - 1) s = s.replace(/[ \t]+$/, '');
      return s;
    })
    .filter(Boolean)
    .join(' ');
}

/** A value React renders as text: a string or a number. */
function textual(t) {
  if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return false;
  if (t.isUnion()) return t.types.every(textual);
  return !!(t.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike));
}

/** Every place JSX text touches a string or number expression: "file:line text". */
function splitPhrases(program, inside) {
  const checker = program.getTypeChecker(),
    found = [];
  for (const sf of program.getSourceFiles()) {
    if (!sf.fileName.endsWith('.tsx') || !inside(sf.fileName)) continue;
    const visit = (n) => {
      if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
        const kids = n.children.filter(
          (c) =>
            !(ts.isJsxText(c) && jsxTextValue(c.text) === '') &&
            !(ts.isJsxExpression(c) && !c.expression),
        );
        kids.forEach((c, i) => {
          if (!ts.isJsxText(c)) return;
          const touches = [kids[i - 1], kids[i + 1]].some(
            (k) =>
              k &&
              ts.isJsxExpression(k) &&
              !k.dotDotDotToken &&
              textual(checker.getTypeAtLocation(k.expression)),
          );
          if (touches)
            found.push(
              `${path.relative(root, sf.fileName)}:${sf.getLineAndCharacterOfPosition(c.getStart(sf)).line + 1} ${JSON.stringify(jsxTextValue(c.text).trim())}`,
            );
        });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return found;
}

test('the check finds a phrase split around a name or number', () => {
  const file = path.join(root, '__phrase_check__.tsx'),
    source = [
      'declare const league: string, n: number, el: { kind: boolean };',
      'export const a = <p>No {league} draft yet.</p>;',
      'export const b = <small>{n} won in this dynasty</small>;',
      'export const c = <h2>Asks for {n + 2026}</h2>;',
      'export const d = <p>{`No ${league} draft yet.`}</p>;',
      'export const e = <p>Logo {el}</p>;',
    ].join('\n'),
    host = ts.createCompilerHost({ jsx: ts.JsxEmit.ReactJSX, strict: true, noEmit: true });
  const getSourceFile = host.getSourceFile;
  host.getSourceFile = (name, lang) =>
    name === file
      ? ts.createSourceFile(file, source, lang, true, ts.ScriptKind.TSX)
      : getSourceFile(name, lang);
  const program = ts.createProgram(
      [file],
      {
        jsx: ts.JsxEmit.ReactJSX,
        strict: true,
        noEmit: true,
        types: [],
        lib: ['lib.esnext.d.ts', 'lib.dom.d.ts'],
      },
      host,
    ),
    lines = splitPhrases(program, (f) => f === file).map((s) => +s.split(':')[1].split(' ')[0]);
  assert.deepEqual([...new Set(lines)], [2, 3, 4]);
});

test('every phrase with a name or number in it is one string', () => {
  const parsed = ts.getParsedCommandLineOfConfigFile(
      path.join(root, 'tsconfig.json'),
      {},
      { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
    ),
    program = ts.createProgram(parsed.fileNames, {
      ...parsed.options,
      noEmit: true,
      incremental: false,
    }),
    split = splitPhrases(
      program,
      (f) => f.startsWith(path.join(root, 'components')) || f.startsWith(path.join(root, 'app')),
    );
  assert.deepEqual(split, [], 'write these as one template string:\n' + split.join('\n'));
});

test('a player card shows no rating points and no trait jargon', () => {
  // Growth and the development outlook are rating points inside the engine; a player never sees
  // them as numbers. A development trait reads as how fast he improves, never its own name.
  const fs = require('node:fs');
  const dir = path.join(root, 'components/dynasty');
  const walk = (d) =>
    fs
      .readdirSync(d, { withFileTypes: true })
      .flatMap((e) =>
        e.isDirectory()
          ? walk(path.join(d, e.name))
          : e.name.endsWith('.tsx')
            ? [path.join(d, e.name)]
            : [],
      );
  const problems = [];
  for (const f of walk(dir))
    fs.readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const where = `${path.relative(dir, f)}:${i + 1}`;
        if (
          /\b(p|player|x)\.growth\b|outlook\.(min|max)\b/.test(line) &&
          !/grade(Change)?\(/.test(line)
        )
          problems.push(`${where}: rating points on screen`);
        if (/['"`][^'"`]*\b(Impact|Star|Elite) development/.test(line))
          problems.push(`${where}: a development trait by its own name`);
        // the engine's own labels for a player: his specialty, growth tendency, how sure the
        // staff is, a ± spread, or a share of his decision as a percent
        if (/\b(p|player|identity)\.(specialty|tendency)\b/.test(line))
          problems.push(`${where}: an engine label for a player`);
        if (/['"`>]\s*Certainty\b|uncertainty\}|±|% of what he weighs/.test(line))
          problems.push(`${where}: an estimate's spread or certainty on screen`);
      });
  assert.deepEqual(problems, [], 'Ratings read as letter grades; traits in plain words');
});
