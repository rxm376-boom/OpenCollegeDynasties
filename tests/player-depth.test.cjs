// Player depth, coordinators and the playing-time portal: position ratings that move with
// development, development traits, ordered composite ratings, coordinators who call and teach
// their side of the ball, and portal decisions driven by role, results and pay.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const FB = require('../' + out + '/football.js');
const PL = require('../' + out + '/planning.js');
const PORTAL = require('../' + out + '/portal.js');
const STAFF = require('../' + out + '/staff.js');
const initial = newWorld({
  name: 'Player depth',
  user: 'Coral Gables',
  seed: 'player-depth',
});
const at = (phase) => ({ ...structuredClone(initial), phase });

test('elite recruits are ordered by a two-decimal composite instead of tying at 100', () => {
  const top = initial.recruits
    .slice()
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 12)
    .map((r) => r.rating);
  assert.ok(new Set(top).size >= 10, 'distinct top composites ' + top.join(', '));
  assert.ok(top.every((n) => n <= 100 && n >= 98));
  assert.equal(E.formatRating(99.5), '99.50');
  assert.equal(E.formatRating(84), '84');
});

test('development traits follow ceilings and set growth pace', () => {
  const counts = { normal: 0, impact: 0, star: 0, elite: 0 },
    high = { elite: 0, all: 0 };
  for (const p of initial.players) {
    const dev = E.devTrait(initial, p);
    counts[dev]++;
    if (p.potential >= 93) {
      high.all++;
      if (dev === 'elite') high.elite++;
    }
  }
  const n = initial.players.length;
  assert.ok(counts.normal / n > 0.4 && counts.normal / n < 0.75, JSON.stringify(counts));
  assert.ok(counts.elite / n < 0.08, JSON.stringify(counts));
  assert.ok(high.elite / high.all > counts.elite / n, 'high ceilings are more often elite');
  const p = initial.players.find((p) => p.year < 2 && p.potential - p.ability > 10),
    w = structuredClone(initial),
    paces = {};
  for (const dev of ['normal', 'elite']) {
    const id = Array.from({ length: 4000 }, (_, i) => 'dev-probe-' + i).find(
      (id) => E.devTrait(w, { id, potential: p.potential }) === dev,
    );
    if (!id) continue;
    paces[dev] = PL.developmentOutlook(w, { ...p, id }).max;
  }
  if (paces.normal !== undefined && paces.elite !== undefined)
    assert.ok(paces.elite >= paces.normal, JSON.stringify(paces));
});

test('position ratings start from the player and grow toward what the scheme asks', () => {
  const w = structuredClone(initial),
    p = w.players.find((p) => p.school === 'Coral Gables' && p.position === 'QB'),
    RT = require('../' + out + '/ratings.js'),
    before = E.playerIdentity(w, p);
  assert.equal(before.ratings.length, RT.RATING_COUNT);
  assert.deepEqual(
    before.traits.map((t) => t.index),
    RT.keyRatings('QB'),
  );
  assert.ok(Math.abs(before.effective - p.ability) <= 1.5, 'ratings blend into ability');
  const schemes = require('../' + out + '/schemes.js'),
    start = RT.generate('scheme-growth', 'QB', 60, p.weight);
  RT.setRatings(p, start);
  p.potential = 99;
  const averageDeepGrowth = (offense) => {
    schemes.applyScheme(w, p.school, { offense });
    let total = 0;
    for (let i = 0; i < 32; i++) {
      const sample = { ...p, id: `scheme-growth-${i}` };
      PL.growRatings(w, sample, 4);
      total += sample.ratings[RT.R.DAC] - start[RT.R.DAC];
    }
    return total / 32;
  };
  const option = averageDeepGrowth('option'),
    airRaid = averageDeepGrowth('air-raid');
  assert.ok(airRaid > option, `deep accuracy growth: air raid ${airRaid}, option ${option}`);
  schemes.applyScheme(w, p.school, { offense: 'air-raid' });
  for (let i = 0; i < 6; i++) PL.growRatings(w, p, 4);
  assert.equal(p.ability, RT.overall('QB', p.ratings), 'his overall is his ratings’ blend');
  assert.ok(p.ability >= RT.overall('QB', start) + 22, 'six years of growth raised it');
  assert.doesNotThrow(() => E.act(w, { type: 'board', id: w.recruits[0].id }));
});

test('coordinators call their unit, teach it, and move with its results', () => {
  const w = structuredClone(initial),
    staff = E.staffOf(w, 'Coral Gables'),
    g = w.season.games.find((g) => g.home === 'Coral Gables' || g.away === 'Coral Gables');
  staff.OC.rating = 95;
  staff.OC.style = 'developer';
  staff.DC.rating = 50;
  staff.DC.style = 'recruiter';
  const m = FB.startMatch(w, g),
    t = m.teams['Coral Gables'];
  assert.ok(t.offenseCoach > t.defenseCoach + 15, JSON.stringify(t));
  const qb = w.players.find((p) => p.school === 'Coral Gables' && p.position === 'QB'),
    lb = w.players.find((p) => p.school === 'Coral Gables' && p.position === 'LB');
  assert.ok(E.unitCoach(w, qb).factor > 1.15);
  assert.ok(E.unitCoach(w, lb).factor < 0.95);
  assert.equal(E.unitCoach(w, { position: 'K', school: 'Coral Gables' }).factor, 1);
  const impact = E.coordinatorImpact(w, 'Coral Gables', 'OC');
  assert.ok(impact.growth > 1.15 && impact.gameDay > 70);
  const last = {
    year: w.year - 1,
    records: w.schools.map((s) => ({ team: s.name, power: 60 })),
    games: [
      {
        home: 'Coral Gables',
        away: 'Florida',
        homeScore: 56,
        awayScore: 3,
        winner: 'Coral Gables',
      },
      { home: 'Georgia', away: 'Alabama', homeScore: 20, awayScore: 17, winner: 'Georgia' },
    ],
  };
  const units = STAFF.unitResults(w, last);
  assert.equal(units.get('Coral Gables:OC').rank, 1);
  assert.equal(units.get('Coral Gables:DC').rank, 1);
  assert.ok(units.get('Florida:OC').rank > 1);
});

test('backups leave more than starters, and promises or raises keep players', () => {
  const w = at('departures'),
    ps = E.roster(w, 'Coral Gables').filter((p) => p.end > w.year + 1 && p.year < 3),
    risks = ps.map((p) => ({ p, r: E.portalRisk(w, p) })),
    starter = risks.find((x) => x.r.role === 'starter'),
    reserve = risks.find((x) => x.r.role === 'buried' || x.r.role === 'backup');
  assert.ok(starter && reserve, 'roster has both roles');
  assert.ok(reserve.r.chance > starter.r.chance * 3, 'reserves are likelier to leave');
  const watch = E.portalWatch(w, 'Coral Gables');
  assert.ok(watch.length > 0 && watch[0].risk.chance >= watch.at(-1).risk.chance);
  const target = reserve.p,
    preview = E.previewDecision(w, { type: 'promiseRole', id: target.id });
  assert.ok(preview.canConfirm, preview.errors.join(' '));
  const promised = E.act(w, { type: 'promiseRole', id: target.id }),
    after = promised.players.find((p) => p.id === target.id);
  assert.equal(after.promised, w.year);
  assert.ok(E.portalRisk(promised, after).chance < reserve.r.chance * 0.5);
  assert.throws(() => E.act(promised, { type: 'promiseRole', id: target.id }), /already/);
  // A promise not kept costs trust the next year.
  const broken = E.portalRisk({ ...promised, year: w.year + 1 }, { ...after, end: after.end + 1 });
  assert.ok(broken.reasons.some((r) => /did not come/.test(r.label)));
  // Renewing the promise a year later does not erase the broken one, and counts for less.
  const next = { ...promised, year: w.year + 1 },
    later = { ...after, end: after.end + 1 },
    renewed = E.portalRisk(next, { ...later, ...E.promiseRole(next, later) }),
    first = E.portalRisk(next, { ...later, promised: next.year, promisedBefore: undefined });
  assert.ok(renewed.reasons.some((r) => /did not come/.test(r.label)));
  assert.ok(renewed.chance > first.chance * 1.5, renewed.chance + ' vs ' + first.chance);
  // Raises must clear the minimum and fit the budget.
  assert.throws(() => E.act(w, { type: 'retentionRaise', id: target.id, amount: 1 }), /at least/);
  const amount = E.minimumRaise(target);
  if (E.raiseRoom(w, target) >= amount) {
    const raised = E.act(w, { type: 'retentionRaise', id: target.id, amount }),
      r = raised.players.find((p) => p.id === target.id);
    assert.equal(r.salary, target.salary + amount);
    assert.ok(E.portalRisk(raised, r).chance < reserve.r.chance);
  }
  assert.throws(() => E.act(at('regular'), { type: 'promiseRole', id: target.id }), /after the/);
});

test('games started are counted for the lineup that took the field', () => {
  const w = structuredClone(initial),
    g = w.season.games.find((g) => g.home === 'Coral Gables' || g.away === 'Coral Gables'),
    m = FB.simulateMatch(FB.startMatch(w, g), 'game');
  PORTAL.recordStarts(w, m);
  const starters = E.roster(w, 'Coral Gables').filter((p) => p.starts === 1);
  assert.equal(
    starters.length,
    Object.values(PORTAL.STARTERS).reduce((a, b) => a + b, 0),
  );
  assert.ok(starters.some((p) => p.position === 'QB'));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
