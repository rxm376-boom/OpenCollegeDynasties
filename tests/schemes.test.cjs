const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  S = require('../' + dir + '/schemes.js'),
  R = require('../' + dir + '/recruiting.js');
const original = newWorld({
    name: 'Scheme test',
    user: 'Coral Gables',
    seed: 'scheme-fit-release',
  }),
  copy = () => structuredClone(original);
test('every school gets reproducible systems and a coach background; fit reads are immutable', () => {
  const a = copy(),
    b = copy();
  S.initializeSchemes(a);
  S.initializeSchemes(b);
  assert.deepEqual(a.football, b.football);
  assert.equal(Object.keys(a.football.teams).length, 266);
  assert.equal(S.validateTeamFootball(a), true);
  const before = JSON.stringify(a);
  S.schemeFit(a, E.roster(a)[0]);
  assert.equal(JSON.stringify(a), before);
});
test('changing systems uses retained familiarity and does not modify player ability', () => {
  const w = copy();
  S.initializeSchemes(w);
  const plan = S.teamScheme(w),
    start = structuredClone(plan),
    abilities = w.players.map((p) => p.ability),
    next = start.offense === 'option' ? 'air-raid' : 'option';
  S.applyScheme(w, w.user, { offense: next });
  assert.equal(S.teamScheme(w).familiarity[next], start.familiarity[next]);
  S.applyScheme(w, w.user, { offense: start.offense });
  assert.equal(S.teamScheme(w).familiarity[start.offense], start.familiarity[start.offense]);
  assert.deepEqual(
    w.players.map((p) => p.ability),
    abilities,
  );
});
test('weekly practice teaches selected systems once and preserves an emphasis tradeoff', () => {
  const w = copy();
  S.initializeSchemes(w);
  S.applyScheme(w, w.user, { practice: 'offense' });
  const plan = S.teamScheme(w),
    off = plan.familiarity[plan.offense],
    def = plan.familiarity[plan.defense];
  w.week++;
  S.advancePractice(w);
  const after = structuredClone(w.football);
  assert.ok(plan.familiarity[plan.offense] - off > plan.familiarity[plan.defense] - def);
  S.advancePractice(w);
  assert.deepEqual(w.football, after);
  assert.equal(
    S.practiceDevelopment(
      w,
      E.roster(w).find((p) => p.position === 'QB'),
    ),
    1.08,
  );
  assert.equal(
    S.practiceDevelopment(
      w,
      E.roster(w).find((p) => p.position === 'CB'),
    ),
    0.92,
  );
  assert.equal(
    S.practiceDevelopment(
      w,
      E.roster(w).find((p) => p.position === 'K'),
    ),
    1,
  );
});
test('equal-ability quarterbacks have different scheme roles and preferences follow relative skills', () => {
  const w = copy();
  S.initializeSchemes(w);
  const RT = require('../' + dir + '/ratings.js'),
    base = { ...E.roster(w).find((p) => p.position === 'QB'), potential: 90 },
    level = 75,
    typical = RT.typical('QB', level, base.weight);
  let mobile, passer;
  for (let i = 0; i < 250; i++) {
    const ratings = RT.generate('fit-QB-' + i, 'QB', level, base.weight),
      p = { ...base, id: 'fit-QB-' + i, ...RT.rated('QB', ratings) };
    // Clamping an extreme trait can put the resulting overall below the requested level.
    if (p.ability !== level) continue;
    const d = ratings.map((x, j) => x - typical[j]),
      // running against throwing downfield, against a typical quarterback
      legs = d[E.FR.SPD] + d[E.FR.TOR] + d[E.FR.ELU] - d[E.FR.DAC] - d[E.FR.MAC] - d[E.FR.THP];
    if (legs > 18) mobile = p;
    if (legs < -18) passer = p;
    if (mobile && passer) break;
  }
  assert.ok(mobile && passer);
  S.applyScheme(w, w.user, { offense: 'option' });
  const mo = S.schemeFit(w, mobile),
    po = S.schemeFit(w, passer);
  S.applyScheme(w, w.user, { offense: 'air-raid' });
  const ma = S.schemeFit(w, mobile),
    pa = S.schemeFit(w, passer);
  assert.ok(mo.score > ma.score);
  assert.ok(pa.score > po.score);
  assert.notEqual(mo.role, ma.role);
  assert.equal(mobile.ability, level);
  assert.equal(passer.ability, level);
});
test('recruiting fit includes a bounded transparent role factor while preserving weight total', () => {
  const w = copy();
  S.initializeSchemes(w);
  const p = w.recruits.find((p) => p.position === 'QB'),
    offer = { school: w.user, amount: 150000, years: 2 },
    before = JSON.stringify(p);
  const result = R.fitBreakdown(w, p, offer),
    row = result.rows.find((x) => x.key === 'scheme'),
    other = 1 - Math.max(0.1, Math.min(0.9, p.preferences.money)),
    // Program prestige takes its share of the non-money weight first.
    prestige = result.rows.find((x) => x.key === 'prestige')?.weight ?? 0,
    // Playing time takes its share next, by the recruit's own taste.
    minutes = result.rows.find((x) => x.key === 'playingTime')?.weight ?? 0;
  assert.ok(row);
  assert.ok(Math.abs(row.weight - (other - prestige - minutes) * 0.1) < 1e-8);
  assert.ok(Math.abs(result.rows.reduce((n, x) => n + x.weight, 0) - 1) < 1e-8);
  assert.equal(row.score, S.schemeFit(w, p, w.user).score);
  assert.equal(
    result.rows.find((x) => x.key === 'money').weight,
    Math.max(0.1, Math.min(0.9, p.preferences.money)),
  );
  assert.equal(JSON.stringify(p), before);
});
test('depth preferences reject redshirts, foreign players and duplicates and prune departed IDs', () => {
  const w = copy();
  S.initializeSchemes(w);
  const p = E.roster(w).find((p) => p.position === 'QB');
  S.applyScheme(w, w.user, { depth: { QB: [p.id] } });
  assert.throws(() => S.applyScheme(w, w.user, { depth: { QB: [p.id, p.id] } }));
  assert.throws(() =>
    S.applyScheme(w, w.user, {
      depth: { QB: [w.players.find((x) => x.school !== w.user && x.position === 'QB').id] },
    }),
  );
  p.redshirt = true;
  assert.throws(() => S.applyScheme(w, w.user, { depth: { QB: [p.id] } }));
  S.initializeSchemes(w);
  assert.deepEqual(S.teamScheme(w).depth.QB, []);
});
test('malformed tactics reject invalid imports and current coach backgrounds update deterministically', () => {
  const w = copy();
  S.initializeSchemes(w);
  assert.throws(() => S.applyScheme(w, w.user, { runRate: 101 }));
  assert.throws(() => S.applyScheme(w, w.user, { familiarity: { option: 100 } }));
  const plan = S.teamScheme(w),
    known = structuredClone(plan.familiarity);
  E.schoolOf(w).coach.name = 'New staff';
  S.initializeSchemes(w);
  assert.deepEqual(S.teamScheme(w).familiarity, known);
  assert.equal(S.teamScheme(w).coachName, 'New staff');
  w.football.teams['Coral Gables'].pressure = NaN;
  assert.throws(() => S.validateTeamFootball(w));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

test('a saved position order selects the starter in both football simulations; auto restores the default', () => {
  const w = copy(),
    qbs = S.footballDepthChart(w, 'QB'),
    promoted = qbs.at(-1),
    rb = S.footballDepthChart(w, 'RB')[0],
    g = w.season.games.find((g) => [g.home, g.away].includes(w.user)),
    oldStrength = E.strength(w, w.user),
    action = (position, ids) => ({ type: 'setFootballDepth', position, ids });
  assert.ok(promoted.ability < qbs[0].ability);
  E.act(w, action('RB', [rb.id]), true);
  E.act(w, action('QB', [promoted.id]), true);
  assert.deepEqual(
    S.footballDepthChart(w, 'QB').map((p) => p.id),
    [promoted.id, ...qbs.slice(0, -1).map((p) => p.id)],
  );
  assert.ok(E.strength(w, w.user) < oldStrength);
  const ST = require('../' + dir + '/statistics.js'),
    fb = require('../' + dir + '/football.js'),
    m = fb.simulateMatch(fb.startMatch(w, g)),
    actual = fb.matchBox(m),
    projected = ST.makeBox(w, { ...g, winner: g.home, homeScore: 27, awayScore: 17 });
  for (const box of [actual, projected]) {
    const passers = box.lines.filter((l) => l[3] === w.user && ST.stat(l[4], 'passAttempts') > 0);
    passers.sort((a, b) => ST.stat(b[4], 'passAttempts') - ST.stat(a[4], 'passAttempts'));
    assert.equal(passers[0]?.[0], promoted.id);
  }
  const restored = E.act(structuredClone(w), action('QB', []), true);
  assert.equal(S.footballDepthChart(restored, 'QB')[0].id, qbs[0].id);
  assert.deepEqual(S.teamScheme(restored).depth.RB, [rb.id]);
});

test('a position order accepts deep units, rejects ineligible players and ignores stale preferences', () => {
  const w = copy(),
    line = E.roster(w).filter((p) => p.position === 'OL' && !p.redshirt),
    other = E.roster(w).find((p) => p.position === 'QB');
  assert.ok(line.length >= 16);
  const order = line.map((p) => p.id).reverse();
  const saved = E.act(w, { type: 'setFootballDepth', position: 'OL', ids: order }, true);
  assert.deepEqual(
    S.footballDepthChart(saved, 'OL').map((p) => p.id),
    order,
  );
  assert.equal(S.validateTeamFootball(saved), true);
  assert.throws(() => S.setFootballDepth(saved, 'OL', [order[0], order[0]]));
  assert.throws(() => S.setFootballDepth(saved, 'OL', [other.id]));
  line.at(-1).redshirt = true;
  assert.throws(() => S.setFootballDepth(saved, 'OL', order));
  assert.equal(S.footballDepthChart(saved, 'OL')[0].id, order[1]);
  assert.throws(
    () =>
      E.act({ ...saved, sports: ['mbb'] }, { type: 'setFootballDepth', position: 'OL', ids: [] }),
    /does not play football/,
  );
});
