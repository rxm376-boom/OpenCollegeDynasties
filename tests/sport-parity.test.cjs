// Football and basketball run one set of player pay rules (lib/dynasty/player-pay.ts): how a
// prospect weighs money, how a staff spreads its class money, and what a retention raise does.
// These fail when either sport goes back to a copy of its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out = require('./dynasty-build.cjs')();
const PAY = require('../' + out + '/player-pay.js');
const SE = require('../' + out + '/hoops/season.js');
const PRO = require('../' + out + '/hoops/program.js');
const RC = require('../' + out + '/hoops/recruiting.js');

const lib = path.join(__dirname, '../lib/dynasty');
const read = (f) => fs.readFileSync(path.join(lib, f), 'utf8');

test('both sports read the one set of player pay rules', () => {
  const problems = [];
  for (const f of [
    'recruiting.ts',
    'portal.ts',
    'engine.ts',
    'hoops/recruiting.ts',
    'hoops/program.ts',
  ])
    if (!/from '\.{1,2}\/player-pay'/.test(read(f)))
      problems.push(f + ' does not use player-pay.ts');
  // no sport keeps its own copy of a shared rule
  const copies = [
    [/log1p\(3000000/, 'the money curve'],
    [/0\.5 \+ DM\.pow\([^)]*, 3\) \* 2/, 'the class money weight'],
    [/Math\.max\(10000, Math\.round\([^)]*0\.1\)\)/, 'the minimum raise'],
    [/retention raise', 0\.55/, 'the raise factor'],
    [/Math\.min\(1\.4, \(o\.amount/, 'money weighed against market value'],
  ];
  for (const f of [
    'recruiting.ts',
    'portal.ts',
    'engine.ts',
    'hoops/recruiting.ts',
    'hoops/program.ts',
  ])
    for (const [re, what] of copies)
      if (re.test(read(f))) problems.push(`${f} keeps its own copy of ${what}`);
  assert.deepEqual(problems, []);
});

test('a basketball prospect weighs dollars the way a football recruit does', () => {
  const s = SE.createSport('mbb', 'parity', 2026, 0),
    p = s.recruits[0],
    view = { level: 70, pct: 0.5, prestige: 50, dev: 50, depth: new Map() },
    only = {
      ...p,
      prefs: { money: 1, minutes: 0, winning: 0, home: 0, development: 0, prestige: 0 },
    },
    flat = () => 0.5;
  for (const amount of [0, 50000, 500000, 2500000]) {
    const f = RC.fit('mbb', only, 'Durham', { school: 'Durham', amount, years: 4 }, view, flat);
    // the fit adds a small fixed term for the recruiting coach and visits; the money part is
    // football's curve exactly
    const base = RC.fit(
      'mbb',
      only,
      'Durham',
      { school: 'Durham', amount: 0, years: 4 },
      view,
      flat,
    );
    assert.ok(Math.abs(f - base - PAY.payScore(amount) / 100) < 1e-9, String(amount));
  }
});

test('a basketball retention pitch is a raise on top of his pay, as in football', () => {
  const s = SE.createSport('mbb', 'parity', 2026, 0),
    school = 'Durham',
    p = s.players.filter((x) => x.school === school).sort((a, b) => b.sal - a.sal)[0],
    before = p.sal;
  assert.ok(before > 0, 'a paid player');
  s.risk = { [p.id]: [0.3, 0] };
  // the form opens on football's suggested raise, never a number under his pay
  const suggested = PAY.suggestedRaise(before, PRO.playerValue('mbb', p));
  assert.ok(suggested >= PAY.minimumRaise(before));
  assert.throws(
    () => PRO.retain(s, school, p.id, PAY.minimumRaise(before) - 1000, false),
    /at least/,
  );
  PRO.retain(s, school, p.id, suggested, false);
  assert.equal(PRO.retainFactor('mbb', p)[0], PAY.RAISE_FACTOR);
  PRO.settleRetention(s, [p]);
  assert.equal(p.sal, before + suggested, 'he keeps his pay and gets the raise');
});

const CR = require('../' + out + '/class-rank.js');
const PM = require('../' + out + '/poll-memory.js');
const HPO = require('../' + out + '/hoops/postseason.js');

test('both sports rank recruiting classes with the one class score: no class has no rank, depth decays', () => {
  for (const f of ['recruiting.ts', 'hoops/season.ts'])
    assert.match(read(f), /CR\.classPoints/, f + ' must score classes with class-rank.ts');
  const ranks = CR.rankClasses(
    new Map([
      ['Star', CR.classPoints([99])],
      ['Depth', CR.classPoints([80, 80, 80, 80, 80, 80])],
      ['None', CR.classPoints([])],
    ]),
  );
  assert.equal(ranks.get('None'), undefined, 'a school with no signings has no class rank');
  assert.ok(
    CR.classPoints([99, 70]) < CR.classPoints([99]) + CR.classPoints([70]),
    'each later signee counts for less',
  );
  const s = SE.createSport('mbb', 'cr', 2026, 0);
  assert.equal(SE.classRank(s, Object.keys(s.programs)[0]), 0, 'basketball: no class, no rank');
});

test('a bracket keeps its order in the polls: a team out of the field never passes one still alive', () => {
  // place: Georgia 1st, Alabama 2nd, Texas 3rd; Georgia went out in round 2, Alabama still alive
  const place = new Map(['Georgia', 'Alabama', 'Texas', 'Ohio State'].map((t, i) => [t, i])),
    next = PM.bracketOrder(
      place,
      ['Georgia', 'Alabama', 'Texas'],
      new Map([
        ['Georgia', 2],
        ['Texas', 1],
      ]),
    ),
    order = [...next].sort((a, b) => a[1] - b[1]).map(([t]) => t);
  assert.deepEqual(order, ['Alabama', 'Georgia', 'Texas', 'Ohio State']);
  for (const f of ['postseason.ts', 'hoops/rankings.ts'])
    assert.match(read(f), /bracketOrder/, f + ' must keep the bracket order in its poll');
});

test('a bye is not a game on the bracket board', () => {
  const g = { id: 'x', round: 0, a: 'Duke', b: null, w: 'Duke' };
  assert.equal(HPO.isBye(g), true);
  assert.equal(HPO.isBye({ ...g, b: 'UNC', g: 4, sa: 70, sb: 60 }), false);
});
