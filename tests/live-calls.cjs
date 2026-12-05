// Every call of every function in the live engine, counted tick by tick (`tests/live-hoops-calls`).
// The compiled engine files under the build's live/ folder are loaded through a rewrite that puts
// one line at the top of every function body (declarations, methods, function expressions, arrows,
// accessors): the function's count goes up by one, and on a tick being looked at closely its
// inputs are written down (`hit`). Internal calls inside a file are counted too, since the line is
// in the function itself, not in the file's exports.
//
// A call is the same as another (a repeat: one the tick could have shared) when it is the same
// function, on the same receiver, in the same what-if (engine `trialNow`) and the same stretch of
// the tick (the floor between moves, `epoch`), with the same inputs: numbers, strings, flags the
// same; a man (anything with a slot and a place) where he is, how he is going and what move he is
// in; a short array of plain values by what is in it; anything else by which object it is (a
// function made fresh each call is never the same as another).
const fs = require('node:fs'),
  path = require('node:path'),
  Module = require('node:module'),
  ts = require('typescript');

/** The counts: one slot a function, by its number (`names`). */
const K = {
  c: new Float64Array(1 << 16),
  names: [],
  size: [],
  on: false,
  epoch: 0,
  trial: null,
  seen: new Map(),
  made: 1,
  n: 0,
  stack: [],
  redone: new Float64Array(1 << 16),
  redoneFrom: new Map(),
  ids: new WeakMap(),
  nextId: 1,
};

const idOf = (o) => {
  let id = K.ids.get(o);
  if (id === undefined) K.ids.set(o, (id = K.nextId++));
  return id;
};
const num = (v) => (Object.is(v, -0) ? '0' : String(v));
/** What an input is, for telling a repeat: as above. */
const MAN = [
  'slot',
  'x',
  'z',
  'y',
  'vx',
  'vz',
  'vy',
  'facing',
  'move',
  'cursor',
  'since',
  'load',
  'energy',
  'want',
  'toward',
  'aim',
  'turnIn',
  'rise',
  'getting',
  'job',
];
function keyOf(v, deep = 0) {
  if (v === null) return 'n';
  switch (typeof v) {
    case 'number':
      return num(v);
    case 'string':
      return 's' + v;
    case 'boolean':
      return v ? 'T' : 'F';
    case 'undefined':
      return 'u';
    case 'function':
      return 'f' + idOf(v);
    case 'object': {
      if (deep > 2) return 'o' + idOf(v);
      // (a man: where he is and how he is going, what he is in, what he is asked)
      if (typeof v.slot === 'number' && typeof v.x === 'number' && typeof v.z === 'number')
        return 'p' + MAN.map((k) => keyOf(v[k], deep + 1)).join(':');
      // (numbers kept in an array the engine reuses: what is in it now)
      if (ArrayBuffer.isView(v) && v.length <= 512)
        return '[' + Array.prototype.join.call(v, ',') + ']';
      if (Array.isArray(v) && v.length <= 64) {
        let k = '[';
        for (let i = 0; i < v.length; i++) k += keyOf(v[i], deep + 1) + ',';
        return k + ']';
      }
      // (a small record: what is in it)
      const proto = Object.getPrototypeOf(v);
      if (proto === Object.prototype || proto === null) {
        const ks = Object.keys(v);
        if (ks.length <= 16) {
          let k = '{';
          for (const n of ks) k += n + '=' + keyOf(v[n], deep + 1) + ';';
          return k + '}';
        }
      }
      return 'o' + idOf(v);
    }
    default:
      return '?';
  }
}
/** A close look at one call: its inputs written down. */
function hit(id, self, made, args) {
  let k =
    id +
    '|' +
    (self && typeof self === 'object' ? idOf(self) : 0) +
    '|' +
    made +
    '|' +
    K.epoch +
    '|';
  if (K.trial) k += K.trial() + '|';
  for (let i = 0; i < args.length; i++) k += keyOf(args[i]) + ',';
  const at = K.stack.length;
  K.stack.push(k, id, K.n);
  return at;
}
/** The close look's call done: how many calls it took, itself and every call inside it, and, for
 *  a repeat, that much work done again (`redone`, by function). */
function out(at) {
  const k = K.stack[at],
    id = K.stack[at + 1],
    took = K.n - K.stack[at + 2];
  K.stack.length = at;
  const s = K.seen.get(k);
  if (s === undefined) K.seen.set(k, 1);
  else {
    K.seen.set(k, s + 1);
    K.redone[id] += took;
    // (and who asked for it again: the function it was called from)
    const from = at >= 3 ? K.stack[at - 2] : -1,
      pair = id * 65536 + (from + 1);
    K.redoneFrom.set(pair, (K.redoneFrom.get(pair) ?? 0) + took);
  }
}
K.out = out;
K.hit = hit;
globalThis.__liveCalls = K;

/** The name a function goes by in the report: its own, the variable or property it is put in,
 *  its class's for a method; with its file and line. */
function nameOf(node, sf, file) {
  let n = node.name && ts.isIdentifier(node.name) ? node.name.text : null;
  if (!n && node.name) n = node.name.getText(sf);
  if (!n && node.parent) {
    const p = node.parent;
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) n = p.name.text;
    else if (ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) n = p.name.getText(sf);
    else if (ts.isBinaryExpression(p) && p.right === node) n = p.left.getText(sf).slice(0, 40);
    else if (ts.isCallExpression(p)) n = '(arg of ' + p.expression.getText(sf).slice(0, 30) + ')';
  }
  let cls = null;
  for (let q = node.parent; q; q = q.parent)
    if (ts.isClassDeclaration(q) || ts.isClassExpression(q)) {
      cls = q.name ? q.name.text : null;
      break;
    }
  if (ts.isConstructorDeclaration(node)) n = 'constructor';
  const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  return `${cls && (ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) || ts.isGetAccessor(node) || ts.isSetAccessor(node)) ? cls + '.' : ''}${n ?? '(anonymous)'} ${file}:${line}`;
}
/** Whether a function declaration sits inside another function (one made each time that one runs:
 *  never told apart from another of its makings, so never a repeat). */
function insideFunction(node) {
  for (let q = node.parent; q; q = q.parent) if (ts.isFunctionLike(q)) return true;
  return false;
}
/** Every name a parameter binds (a pattern's too). */
function bound(name, out) {
  if (ts.isIdentifier(name)) out.push(name.text);
  else for (const e of name.elements) if (!ts.isOmittedExpression(e)) bound(e.name, out);
  return out;
}
/** The file with the count line at the top of every function body: put in as text at the places
 *  the parse finds (nothing else in the file printed again). */
function rewrite(src, file) {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS),
    edits = [];
  // (an edit: text put in at `pos`; at one place, the starts of outer functions before inner ones,
  // the ends of inner ones before outer ones)
  const put = (pos, text, depth, end) => edits.push({ pos, text, depth, end });
  const DONE = ' finally { if (__lcAt >= 0) __liveCalls.out(__lcAt); }';
  const visit = (node, depth) => {
    const fn =
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isGetAccessor(node) ||
      ts.isSetAccessor(node);
    if (fn && node.body) {
      const id = K.names.length;
      K.names.push(nameOf(node, sf, file));
      K.size.push(node.body.getText(sf).length);
      const arrow = ts.isArrowFunction(node),
        closure = arrow || ts.isFunctionExpression(node),
        made = closure
          ? '__lcMade'
          : ts.isFunctionDeclaration(node) && insideFunction(node)
            ? '(__liveCalls.made++)'
            : '0',
        self = 'this',
        args = arrow
          ? '[' + node.parameters.flatMap((p) => bound(p.name, [])).join(', ') + ']'
          : 'arguments',
        head = `__liveCalls.c[${id}]++; __liveCalls.n++; const __lcAt = __liveCalls.on ? __liveCalls.hit(${id}, ${self}, ${made}, ${args}) : -1; try {`;
      // (a function made where it is used, a closure: told which making it is, `__lcMade`)
      if (closure) {
        put(node.getStart(sf), '((__lcMade) => (', depth, false);
        put(node.end, '))(__liveCalls.made++)', depth, true);
      }
      const body = node.body;
      if (ts.isConstructorDeclaration(node)) {
        // (nothing of `this` before `super(...)`: counted after it, no close look)
        const st = body.statements,
          sup = st.findIndex(
            (x) =>
              ts.isExpressionStatement(x) &&
              ts.isCallExpression(x.expression) &&
              x.expression.expression.kind === ts.SyntaxKind.SuperKeyword,
          );
        put(
          sup >= 0 ? st[sup].end : body.getStart(sf) + 1,
          ` __liveCalls.c[${id}]++; __liveCalls.n++;`,
          depth,
          false,
        );
      } else if (ts.isBlock(body)) {
        put(body.getStart(sf) + 1, ' ' + head, depth, false);
        put(body.end - 1, '}' + DONE + ' ', depth, true);
      } else {
        put(body.getStart(sf), '{ ' + head + ' return (', depth, false);
        put(body.end, '); }' + DONE + ' }', depth, true);
      }
    }
    ts.forEachChild(node, (c) => visit(c, fn ? depth + 1 : depth));
  };
  visit(sf, 0);
  edits.sort((x, y) => {
    if (x.pos !== y.pos) return y.pos - x.pos;
    // (put in last ends up first: an end goes in outer first, a start inner first)
    if (x.end !== y.end) return x.end ? -1 : 1;
    return x.end ? x.depth - y.depth : y.depth - x.depth;
  });
  let out = src;
  for (const e of edits) out = out.slice(0, e.pos) + e.text + out.slice(e.pos);
  return out;
}

/** Loads every file under `liveDir` (the build's live/ folder) through `rewrite`, from now on.
 *  Call before anything requires the engine. */
function countCalls(liveDir) {
  const root = path.resolve(liveDir) + path.sep,
    js = Module._extensions['.js'];
  Module._extensions['.js'] = function (module, filename) {
    if (!filename.startsWith(root)) return js(module, filename);
    const src = fs.readFileSync(filename, 'utf8');
    module._compile(rewrite(src, path.basename(filename)), filename);
  };
  return K;
}

module.exports = { countCalls, rewrite, K };
