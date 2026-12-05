const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const FB = require('../' + out + '/recruiting.js');
const season = require('../' + out + '/hoops/season.js');
const hoops = require('../' + out + '/hoops/players.js');
const { startRating } = require('../' + out + '/hoops/data.js');

test('an underestimated football prospect keeps his scouting grade and his own talent draw', () => {
  const grade = FB.tierRating(2, 0.5);
  const entry = (id) => FB.incomingAbility(id, 2, () => 0.5, FB.tierQuality(2, grade));
  const gem = entry('r-2026-275');
  assert.ok(gem.ability >= 78 && gem.potential >= 94);
  assert.deepEqual(entry('r-2026-275'), gem);
  assert.deepEqual(entry('r-2026-1'), { ability: 67, potential: 85 });
  assert.equal(grade, 72);
});

test('a standout on an opening basketball roster fits the school rotation target', () => {
  const roster = season.baseRoster('mbb', 'Memphis');
  const star = roster.reduce((best, p) => (p.ovr > best.ovr ? p : best));
  assert.ok(star.year >= 2 && star.ovr >= 90);
  const target = 83.3 + startRating('mbb', 'Memphis') / season.pointsPerLevel('mbb');
  assert.ok(Math.abs(hoops.teamLevel(roster) - target) < 1);
  for (const player of roster) {
    assert.equal(hoops.overall(player.pos, player.r), player.ovr);
    assert.ok(player.pot >= player.ovr && player.pot <= 99);
  }
});

test('opening roster class averages follow the four-point progression in both sports', () => {
  const engine = require('../' + out + '/engine.js');
  engine.activateSchools([], true);
  const groups = new Map();
  function record(group, freshmanTarget, year, overall) {
    if (!groups.has(group)) {
      groups.set(
        group,
        Array.from({ length: 4 }, (_, i) => ({
          sum: 0,
          count: 0,
          target: freshmanTarget + 4 * i,
        })),
      );
    }
    const cohort = groups.get(group)[year];
    cohort.sum += overall;
    cohort.count++;
  }
  for (const conference of engine.alignments(true)) {
    const fcs = conference.tier === 'fcs';
    const powerFour = conference.tier === 'power' && conference.name !== 'Pacific Coast';
    const tier = fcs ? 'FCS' : powerFour ? 'Power Four' : 'Other FBS';
    for (const school of conference.teams) {
      for (const p of engine.baseFootballRoster(school, fcs)) {
        record(tier, fcs ? 67 : powerFour ? 75 : 71, p.year, p.ability);
      }
    }
  }
  for (const conference of season.conferencesFor('mbb')) {
    const powerFour = ['2', '7', '8', '23'].includes(conference.id);
    for (const school of conference.teams) {
      for (const p of season.baseRoster('mbb', school)) {
        record(
          powerFour ? 'Power Four basketball' : 'Other basketball',
          powerFour ? 75 : 71,
          p.year,
          p.ovr,
        );
      }
    }
  }
  assert.equal(groups.size, 5);
  for (const [group, classes] of groups) {
    for (const { sum, count, target } of classes) {
      const avg = sum / count;
      assert.ok(
        Math.abs(avg - target) <= 1,
        `${group}: average ${avg.toFixed(1)}, target ${target}`,
      );
    }
  }
});
