const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');

// Everything on screen reads: text, grades and status colors keep their contrast on every surface,
// including on the school backdrop of every school in the game. Values come from tokens.css.
const tokensCss = fs.readFileSync(
  path.join(__dirname, '../components/dynasty/styles/tokens.css'),
  'utf8',
);
const colors = require('../lib/dynasty/school-colors.json').schools;
const SC = require('../' + require('./dynasty-build.cjs')() + '/school-colors.js');

test('commissioner colors follow the managed conference across sports and membership changes', () => {
  const { commissionerIdentity, conferenceColor } = require(
    '../' + require('./dynasty-build.cjs')() + '/alignment.js',
  );
  const greatLakes = { id: 'c1', name: 'Great Lakes', teams: ['Evanston'] };
  const coast = { id: '9', name: 'Golden Coast Conference', short: 'Golden Coast', teams: [] };
  const w = {
    commissioner: { conference: 'c1' },
    conferences: [greatLakes],
    hoops: { mbb: { conferences: [coast] } },
  };
  const color = () => conferenceColor(commissionerIdentity(w));
  const original = color();
  greatLakes.teams = ['Illinois'];
  assert.equal(color(), original);
  greatLakes.color = '#347036';
  assert.equal(color(), greatLakes.color);
  w.commissioner.hoops = coast.short;
  assert.equal(color(), conferenceColor(coast));
  assert.notEqual(color(), original);
  coast.football = greatLakes.id;
  assert.equal(color(), greatLakes.color);
});

function read(css) {
  const out = {};
  for (const m of css.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
const root = tokensCss.match(/:root\s*\{([^}]*)\}/)?.[1] ?? '';
assert.match(root, /color-scheme:\s*dark;/, 'dark is the platform palette');
const tokens = read(root);

const hex = (v) => {
  const m = /^#([0-9a-f]{6})$/i.exec(v);
  assert.ok(m, 'a plain hex color: ' + v);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
};
const lum = (c) =>
  c
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => {
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const mix = (a, b, p) => a.map((v, i) => v * p + b[i] * (1 - p));

const c = (name) => hex(tokens[name]);
test('text reads on every surface', () => {
  const problems = [];
  // text, and every color the game writes words in: a rivalry's heat, a recruit's stars
  for (const fg of ['text', 'text-muted', 'heat-blaze', 'heat-hot', 'heat-cold', 'star'])
    for (const bg of ['bg', 'surface', 'surface-raised', 'surface-sunken'])
      if (ratio(c(fg), c(bg)) < 4.5)
        problems.push(`${fg} on ${bg}: ${ratio(c(fg), c(bg)).toFixed(2)}`);
  for (const [fg, bg] of [
    ['text-on-inverse', 'surface-inverse'],
    ['positive', 'positive-soft'],
    ['negative', 'negative-soft'],
    ['warning', 'warning-soft'],
    ['positive', 'surface'],
    ['negative', 'surface'],
    ['warning', 'surface'],
  ])
    if (ratio(c(fg), c(bg)) < 4.5)
      problems.push(`${fg} on ${bg}: ${ratio(c(fg), c(bg)).toFixed(2)}`);
  assert.deepEqual(problems, [], 'Darken or lighten the token until it reads (4.5:1)');
});
test('every letter grade reads on its badge', () => {
  const problems = [];
  for (const g of ['a', 'b', 'c'])
    if (ratio(c(`grade-${g}-ink`), c(`grade-${g}`)) < 4.5) problems.push(`grade ${g}`);
  for (const g of ['d', 'f'])
    if (ratio(c(`grade-${g}`), c(`grade-${g}-soft`)) < 4.5) problems.push(`grade ${g}`);
  assert.deepEqual(problems, []);
});
test('text reads on the stage of every school', () => {
  // The stage behind every dynasty screen is --school-stage (stageOn), lit by
  // at most STAGE_GLARE of --glare. Whatever sits straight on it is written in the dark palette.
  const problems = [];
  for (const [name, s] of Object.entries(colors)) {
    const stage = hex(SC.stageOn(s.primary));
    for (const lit of [stage, mix(c('glare'), stage, SC.STAGE_GLARE)])
      for (const fg of ['text', 'text-muted'])
        if (ratio(c(fg), lit) < 4.5)
          problems.push(`${name}: ${fg} ${ratio(c(fg), lit).toFixed(2)}`);
  }
  assert.deepEqual(problems, [], 'stageOn must darken the stage until the dark text reads');
});
test("the code's page and card colors are the tokens'", () => {
  assert.equal(SC.PAGE, tokens.bg);
  assert.equal(SC.SURFACE, tokens.surface);
});
