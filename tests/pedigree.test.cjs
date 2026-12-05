// Conference pedigree: every conference's seasons in each sport go into its trophy case, grades
// rank conferences by sport, and the commissioner's conference tree has five branches of picks
// fed by football and basketball seasons alike.
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  PED = require('../' + dir + '/pedigree.js'),
  ERA = require('../' + dir + '/era.js'),
  O = require('../' + dir + '/office.js'),
  CAL = require('../' + dir + '/calendar.js'),
  MK = require('../' + dir + '/market.js'),
  PRO = require('../' + dir + '/hoops/program.js'),
  COMM_agenda = (w) => require('../' + dir + '/commissioner.js').agenda(w);
const base = newWorld({
  name: 'Pedigree',
  user: 'Durham',
  seed: 'pedigree',
  commissioner: 'c3',
  sports: ['football', 'mbb'],
});
const fresh = () => structuredClone(base),
  office = (w) => w.conferences.find((c) => c.id === w.commissioner.conference);

test('a new dynasty starts with empty trophy cases but graded conferences', () => {
  const rows = PED.board(base);
  assert.equal(base.pedigree, undefined);
  assert.ok(rows.length >= 10);
  for (const r of rows) {
    assert.equal(r.points, 0);
    assert.equal(r.tier.label, 'New');
  }
  const fbs = rows.filter((r) => !r.fcs && r.scores.football !== undefined);
  assert.ok(fbs.length >= 8);
  assert.ok(
    rows.some((r) => r.scores.mbb !== undefined),
    'basketball grades',
  );
  const scores = fbs.map((r) => r.scores.football);
  assert.ok(Math.max(...scores) >= 85 && Math.min(...scores) <= 70, 'grades spread: ' + scores);
  // The run conference's basketball league shares its key.
  assert.ok(rows.find((r) => r.key === 'c3').scores.mbb !== undefined);
});

test('a full year records football and basketball for every conference', () => {
  let w = fresh(),
    stops = 0;
  const done = () =>
    w.hoops.mbb.history.length >= 1 &&
    Object.values(w.pedigree || {}).some((r) => r.lines.some((l) => l[1] === 0));
  while (!done() && stops++ < 900) w = E.act(w, { type: 'advance', until: 'event' });
  assert.ok(done(), 'both seasons finished');
  const lines = (sport) =>
    Object.values(w.pedigree).flatMap((r) => r.lines.filter((l) => l[1] === sport));
  const fb = lines(0),
    fbYear = fb[0][0],
    h = w.history.find((x) => x.year === fbYear);
  assert.equal(
    fb.filter((l) => !l[10]).reduce((n, l) => n + l[3], 0),
    1,
    'one FBS title',
  );
  assert.equal(
    fb.filter((l) => !l[10]).reduce((n, l) => n + l[6], 0),
    h.field.filter((t) =>
      w.conferences.some((c) => c.teams.includes(t) && !/independen/i.test(c.name)),
    ).length,
    'playoff berths match the field',
  );
  const mbb = lines(1);
  assert.equal(
    mbb.reduce((n, l) => n + l[3], 0),
    1,
    'one basketball title',
  );
  assert.equal(
    mbb.reduce((n, l) => n + l[4], 0),
    2,
    'two title-game teams',
  );
  assert.equal(
    mbb.reduce((n, l) => n + l[5], 0),
    4,
    'national semifinalists',
  );
  assert.ok(mbb.reduce((n, l) => n + l[6], 0) >= 60, 'NCAA bids');
  const champ = w.hoops.mbb.history[0].champion,
    key = Object.entries(w.pedigree).find(([, r]) => r.lines.some((l) => l[1] === 1 && l[3]))[0],
    row = PED.board(w).find((r) => r.key === key);
  assert.equal(row.cases.mbb.titles, 1, champ + '’s conference shows the title');
  assert.match(row.line, /basketball title/);
  assert.ok(row.points > 0 && row.tier.index >= 1);
  const sorted = PED.board(w).map((r) => r.points);
  assert.deepEqual(
    sorted,
    [...sorted].sort((a, b) => b - a),
  );
  E.validateWorld(w);
});

test('the conference tree: five branches, one pick per tier, Legacy opens with pedigree', () => {
  assert.equal(ERA.NODES.length, 30);
  for (const b of ERA.BRANCHES)
    for (const t of [1, 2, 3])
      assert.equal(ERA.NODES.filter((n) => n.branch === b.key && n.tier === t).length, 2);
  let w = fresh();
  office(w).treasury = 0;
  assert.match(ERA.blocked(w, office(w), 'media-day'), /treasury/);
  office(w).treasury = 2e9;
  const price = ERA.tierPrice(office(w), 1);
  assert.equal(price, Math.round((office(w).tv.annual * 0.02) / 50000) * 50000);
  w = E.act(w, { type: 'commTreeBuy', key: 'media-day' });
  assert.equal(office(w).treasury, 2e9 - price);
  assert.deepEqual(office(w).office.books[0], {
    year: w.year,
    label: 'Media days',
    amount: -price,
    ...(w.calendar ? { at: CAL.today(w), day: CAL.todayDay(w) } : {}),
  });
  assert.throws(() => E.act(w, { type: 'commTreeBuy', key: 'bargaining-table' }), /other node/);
  assert.throws(() => E.act(w, { type: 'commTreeBuy', key: 'trophy-room' }), /Emerging/);
  w.pedigree = { c3: { name: office(w).name, lines: [[2026, 0, 12, 0, 0, 1, 2, 1, 3, 1, 0]] } };
  assert.equal(PED.tierFor(w, 'c3').label, 'Emerging');
  w = E.act(w, { type: 'commTreeBuy', key: 'trophy-room' });
  assert.throws(() => E.act(w, { type: 'commTreeBuy', key: 'hall-of-champions' }), /Established/);
  // Media and members effects.
  const cost = MK.networkCost(office(w));
  w = E.act(w, { type: 'commTreeBuy', key: 'network-launch' });
  assert.ok(Math.abs(MK.networkCost(office(w)) - cost * 0.6) <= 1);
  w = E.act(w, { type: 'commTreeBuy', key: 'escalator-clause' });
  assert.equal(MK.escalatorOf(office(w)), 0.05);
  w = E.act(w, { type: 'commTreeBuy', key: 'grant-match' });
  w = E.act(w, { type: 'commTreeBuy', key: 'welcome-committee' });
  const c = office(w),
    newcomer = c.teams[0];
  delete c.office.mood[newcomer];
  O.syncMembers(w, c);
  assert.equal(c.office.mood[newcomer], 72);
  // Basketball nodes reach the conference's basketball league.
  const hc = w.hoops.mbb.conferences.find((x) => PED.hoopsKey(w, x) === 'c3'),
    before = PRO.tvValue('mbb', hc);
  w = E.act(w, { type: 'commTreeBuy', key: 'hoops-windows' });
  const after = w.hoops.mbb.conferences.find((x) => x.id === hc.id);
  assert.deepEqual(after.perks, ['hoops-windows']);
  assert.ok(Math.abs(PRO.tvValue('mbb', after) - before * 1.1) < 1);
  assert.ok(office(w).office.tree.nodes.length <= ERA.MAX_NODES);
  E.validateWorld(w);
});

test('basketball nodes pay the treasury and a season can bump the pedigree tier', () => {
  const w = fresh(),
    c = office(w),
    line = [2026, 1, 12, 1, 1, 2, 5, 9, 4, 0, 0];
  assert.equal(ERA.hoopsBonus(c, line), 0);
  w.pedigree = { c3: { name: c.name, lines: [line] } };
  const treasury = c.treasury || 0;
  ERA.settlePedigree(w, 'mbb', { c3: line });
  assert.equal(c.treasury || 0, treasury, 'no nodes, no bonus');
  assert.match(w.news[0].detail, /pedigree now/);
  ERA.treeOf(c).nodes.push('hoops-showcase', 'march-pedigree');
  assert.equal(ERA.hoopsBonus(c, line), 5 * ERA.BID_BONUS + 2 * ERA.FINAL_FOUR_BONUS);
  ERA.settlePedigree(w, 'mbb', { c3: line });
  assert.equal(c.treasury, treasury + 5 * ERA.BID_BONUS + 2 * ERA.FINAL_FOUR_BONUS);
});

test('save checks reject a broken trophy case', () => {
  const w = fresh();
  w.pedigree = { c3: { name: 'X', lines: [[2026, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0]] } };
  assert.throws(() => E.validateWorld(w), /pedigree/);
  w.pedigree = { c3: { name: 'X', lines: [[2026, 0, 1, 0, 0, 0, 0, 0, 0, 0]] } };
  assert.throws(() => E.validateWorld(w), /pedigree/);
});

test('selection committee: ballots from midseason move the published ranking', () => {
  const SEL = require('../' + dir + '/selection.js'),
    PS = require('../' + dir + '/postseason.js');
  let w = newWorld({ name: 'Ballots', user: 'Durham', seed: 'ballots', commissioner: 'c3' });
  assert.equal(SEL.committeeStart(w), Math.ceil(E.seasonWeeks(w) / 2));
  assert.match(SEL.ballotBlocked(w), /halfway/);
  assert.ok(!COMM_agenda(w).some((i) => i.id.startsWith('ballot-')));
  let n = 0;
  while (!SEL.ballotOpen(w) && n++ < 30) w = E.act(w, { type: 'advance' });
  assert.ok(SEL.ballotDue(w), 'a ballot is due at the halfway point');
  assert.ok(COMM_agenda(w).some((i) => i.id.startsWith('ballot-') && i.urgent));
  // the order a ballot is checked against: the committee's carried order for the ballot's week
  const computed = SEL.computedOrder(w).map((r) => r.team),
    own = new Set(w.conferences.find((c) => c.id === 'c3').teams),
    outsider = computed.find((t, i) => i >= 25 && !own.has(t)),
    mine = computed.find((t, i) => i >= 10 && own.has(t));
  // Too big a lift for a member is refused.
  if (mine) {
    const bad = [mine, ...computed.filter((t) => t !== mine)].slice(0, 25);
    assert.throws(() => E.act(w, { type: 'committeeBallot', teams: bad }), /at most 5 places/);
  }
  assert.throws(() => E.act(w, { type: 'committeeBallot', teams: computed.slice(0, 24) }), /25/);
  const ballot = [outsider, ...computed.filter((t) => t !== outsider)].slice(0, 25);
  const week = w.week;
  w = E.act(w, { type: 'committeeBallot', teams: ballot });
  assert.ok(!SEL.ballotDue(w));
  const blended = PS.committeeOrder(w, false, 'FBS', false, week).map((r) => r.team);
  assert.ok(blended.indexOf(outsider) < computed.indexOf(outsider), 'the ballot lifts ' + outsider);
  w = E.act(w, { type: 'advance' });
  const poll = w.rankings.committee.find((p) => p.week === week);
  assert.ok(poll, 'committee ranking published for the week');
  E.validateWorld(w);
});

test('school tree: conference agenda and representative are the extra Conference influence picks', () => {
  const TREE = require('../' + dir + '/school-tree.js'),
    SEL = require('../' + dir + '/selection.js');
  const voice = TREE.NODES.find((n) => n.key === 'conference-agenda'),
    seat = TREE.NODES.find((n) => n.key === 'conference-rep');
  assert.deepEqual(
    [voice.branch, voice.tier, seat.branch, seat.tier],
    ['influence', 2, 'influence', 3],
  );
  const w = newWorld({ name: 'AD', user: 'Durham', seed: 'adseat' });
  assert.equal(SEL.voterOf(w), undefined);
  E.schoolOf(w, w.user).tree.nodes.push('league-office', 'conference-agenda', 'conference-rep');
  assert.equal(SEL.voterOf(w), 'Durham');
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
