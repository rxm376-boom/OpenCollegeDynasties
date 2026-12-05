// Home hub quick views: top games, latest scores, the poll with movement and the standings
// snapshot, for a school, a commissioner and basketball. Nothing empty in the first week.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const HUB = require('../' + out + '/hub.js');
const SE = require('../' + out + '/hoops/season.js');
const HH = require('../' + out + '/hoops/hub.js');
const COMM = require('../' + out + '/commissioner.js');

const start = fast(newWorld({ name: 'Hub', user: 'Alabama', seed: 'home-hub-test' }));
const confOf = (w) => E.standings(w).find((r) => r.team === w.user).confId;

test('the first week has top games and a poll, but no standings or welcome filler', () => {
  const top = HUB.topGames(start);
  assert.ok(top && top.games.length > 0 && top.games.length <= 5);
  assert.ok(
    top.games.every((g) => !g.winner && !g.mine),
    'your own game is shown on its own',
  );
  assert.equal(HUB.standingsSnapshot(start, confOf(start)), null);
  const poll = HUB.pollBoard(start);
  assert.equal(poll.rows.length, 10);
  assert.ok(
    poll.rows.every((r) => r.record === '' && r.move === null),
    'no 0–0 or movement yet',
  );
  assert.ok(!start.news.some((n) => /dynasty starts here/i.test(n.title)));
  assert.ok(!E.decisionQueue(start).some((d) => d.title === 'Investment in progress'));
});

test('after a few weeks the hub shows records, movement and standings', () => {
  let w = start;
  for (let i = 0; i < 4; i++) w = E.act(w, { type: 'advance', target: w.week + 1 });
  const poll = HUB.pollBoard(w);
  assert.ok(poll.rows.some((r) => r.record));
  assert.ok(poll.rows.some((r) => r.move !== null));
  const table = HUB.standingsSnapshot(w, confOf(w));
  assert.ok(table && table.rows.some((r) => r.mine));
  const top = HUB.topGames(w);
  if (top) assert.ok(top.games.every((g) => g.week === w.week));
});

test('a commissioner sees conference games, ranked members and no recruit visit notes', () => {
  let w = newWorld({
    name: 'Office',
    user: 'Alabama',
    seed: 'home-hub-office',
    commissioner: 'c5',
  });
  const c = COMM.managed(w);
  assert.ok(c, 'commissioner world');
  w = fast(w);
  for (let i = 0; i < 3; i++) w = E.act(w, { type: 'advance', target: w.week + 1 });
  const scope = { teams: c.teams },
    top = HUB.topGames(w, scope, 6);
  for (const g of top?.games || []) {
    assert.ok(c.teams.includes(g.home.name) || c.teams.includes(g.away.name));
    assert.equal(g.mine, false);
  }
  const poll = HUB.pollBoard(w, scope);
  assert.ok(poll.extra.every((r) => c.teams.includes(r.name) && r.rank > 10));
  assert.ok(!w.news.some((n) => /visit/i.test(n.title)), 'visit notes belong to a school');
});

test('basketball hub: ranked games and a poll with movement', () => {
  const s = SE.createSport('mbb', 'home-hub-mbb', 2026, 0),
    ctx = {
      s,
      h: { user: 'Durham', schools: [] },
      seed: 'home-hub-mbb',
      human: () => false,
      delegate: true,
      budget: () => false,
    };
  while (SE.currentEvent(s).key !== 'games') SE.runEvent(ctx);
  for (let i = 0; i < 6; i++) SE.runEvent(ctx);
  const wk = Math.max(...s.games.filter((g) => g.hs !== undefined).map((g) => g.wk));
  const poll = HH.hoopsPollBoard(s, ['Durham']);
  assert.ok(poll && poll.rows.length === 10);
  const top = HH.hoopsTopGames(s, wk + 1, 'Durham');
  if (top) assert.ok(top.games.every((x) => x.away.rank || x.home.rank));
  // a commissioner's Office stage lists the members' games this week, finals included (the maintainer,
  // Nov 11: basketball's stage stayed empty all season)
  const conf = s.conferences.find((c) => c.teams.includes('Durham')),
    week = HH.hoopsMemberWeek(s, wk, conf.teams);
  assert.ok(week && week.games.length > 0 && week.games.length <= 8);
  assert.ok(
    week.games.every((g) => conf.teams.includes(g.home.name) || conf.teams.includes(g.away.name)),
  );
  assert.ok(
    week.games.some((g) => g.winner),
    'the week played so far shows its finals',
  );
});

/** Decides games from team grades instead of playing them, to keep the test quick. */
function fast(w) {
  w = structuredClone(w);
  w.settings.simulationMode = 'grades';
  return w;
}

test('an offer another school leads on at a signing stop is a to-do that opens Your offers', () => {
  let w = structuredClone(start);
  const p = w.recruits.find((r) => r.status === 'open');
  p.offers = [
    { school: 'Auburn Plains', amount: 900000, years: 3 },
    { school: w.user, amount: 1000, years: 1 },
  ];
  p.interest = ['Auburn Plains', w.user];
  // recruiting is settled at the deadlines: a lead that moves during the season is no chore
  assert.notEqual(w.phase, 'final');
  assert.ok(!E.decisionQueue(w).some((d) => /^Outbid/.test(d.title)), 'no weekly outbid chore');
  w.phase = 'final';
  const item = E.decisionQueue(w).find((d) => /^Outbid/.test(d.title));
  assert.ok(item, 'the outbid offer is on the to-do list');
  assert.equal(item.destination, 'recruiting');
  assert.equal(item.section, 'offered');
  // the alert reads the leader the board shows: a bid that takes the lead clears it
  p.offers = [p.offers[0], { school: w.user, amount: 4000000, years: 3 }];
  assert.equal(E.recruitingSummary(w, p).leaders[0], w.user, 'the board shows the lead');
  assert.ok(!E.decisionQueue(w).some((d) => /^Outbid/.test(d.title)), 'leading clears it');
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
