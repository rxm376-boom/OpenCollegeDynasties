// Athletic director votes: the conference's own ballots, the Influence ladder in the school tree
// (Conference agenda, Conference representative) and the league committee meeting in AD mode.
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  C = require('../' + dir + '/conferences.js'),
  CV = require('../' + dir + '/conference-votes.js'),
  TV = require('../' + dir + '/media.js'),
  CM = require('../' + dir + '/committee.js'),
  L = require('../' + dir + '/league.js');

const base = newWorld({
    name: 'Votes',
    user: 'Durham',
    seed: 'conference-votes',
    sports: ['football', 'mbb'],
  }),
  fresh = () => structuredClone(base),
  school = (w) => w.schools.find((s) => s.name === w.user),
  give = (w, key) => {
    const s = school(w);
    s.tree = { ...(s.tree || { nodes: [] }), nodes: [...(s.tree?.nodes || []), key] };
  },
  everyone = (w, b, yes) => {
    for (const n of CV.members(w, b)) if (n !== b.by) b.votes[n] = yes;
  };

test('only the conference representative votes on the league committee', () => {
  const w = fresh();
  assert.equal(CM.seated(w), false);
  assert.throws(
    () => E.act(w, { type: 'commPropose', topic: 'playoffSize', value: 16 }),
    /representative/,
  );
  give(w, 'conference-rep');
  assert.ok(CM.seated(w));
  assert.equal(CM.seatOf(w, 'playoffSize'), E.conferenceOf(w, w.user).id);
  const h = CV.hoopsHome(w, w.user);
  assert.ok(h, 'Durham plays basketball');
  assert.ok(CM.seatOf(w, 'hoopsFieldSize')?.endsWith(h.id), 'the rep votes in basketball too');
  const v = E.act(w, { type: 'commPropose', topic: 'playoffSize', value: 16 });
  const p = CM.openProposals(v)[0];
  assert.equal(p.by, E.conferenceOf(v, v.user).id);
  E.act(v, { type: 'commWithdrawProposal', id: p.id });
});

test('the league committee settles its proposals in athletic director mode', () => {
  const w = fresh();
  give(w, 'conference-rep');
  const v = E.act(w, { type: 'commPropose', topic: 'playoffSize', value: 16 }),
    p = CM.openProposals(v)[0],
    passes = CM.tally(v, p).passed;
  CM.settleCommittee(v);
  assert.ok(p.result, 'the proposal is decided');
  assert.equal(p.result.passed, passes);
});

test('conference agenda puts a game count to the vote and a passed vote changes it', () => {
  let w = fresh();
  const c = E.conferenceOf(w, w.user),
    now = w.settings.rules.conferenceRules?.[c.id]?.games ?? w.settings.rules.conferenceGames,
    [lo, hi] = CV.gamesRange(w, c),
    value = now > lo ? now - 1 : now + 1;
  assert.ok(value >= lo && value <= hi);
  assert.throws(() => E.act(w, { type: 'confPropose', kind: 'games', value }), /Conference agenda/);
  give(w, 'conference-agenda');
  w = E.act(w, { type: 'confPropose', kind: 'games', value });
  assert.throws(() => E.act(w, { type: 'confPropose', kind: 'games', value }), /already/);
  const b = CV.openBallots(w)[0];
  assert.equal(b.by, w.user);
  assert.ok(CV.tally(w, b).yes.includes(w.user), 'the proposer votes for it');
  everyone(w, b, true);
  CV.settleFootball(w);
  assert.ok(b.result.passed);
  assert.equal(w.settings.rules.conferenceRules[c.id].games, value);
});

test('conference agenda puts the football title game to the vote, in both modes', () => {
  let w = fresh();
  const c = E.conferenceOf(w, w.user),
    PS = require('../' + dir + '/postseason.js'),
    now = CV.playsTitleGame(w, c),
    value = now ? 0 : 1;
  give(w, 'conference-agenda');
  assert.throws(
    () => E.act(w, { type: 'confPropose', kind: 'title', value: now ? 1 : 0 }),
    /already|has no/,
  );
  w = E.act(w, { type: 'confPropose', kind: 'title', value });
  const b = CV.openBallots(w)[0];
  everyone(w, b, true);
  CV.settleFootball(w);
  assert.ok(b.result.passed);
  const after = w.conferences.find((x) => x.id === c.id);
  assert.equal(after.titleGame, !!value);
  assert.equal(CV.playsTitleGame(w, after), !!value);
  // the new season's What's changing graphic lists it
  const MO = require('../' + dir + '/moments.js'),
    rows = MO.seasonChanges(w, w.year).conferences;
  assert.ok(
    rows.some((r) => /title game/i.test(r.text)),
    JSON.stringify(rows),
  );
  // a commissioner picks it at setup; a power conference in a 24-team playoff starts without one
  const power = w.conferences.find((x) => x.tier === 'power' && x.teams.length >= 6),
    run = (titleGame) =>
      newWorld({
        name: 'Office',
        user: power.teams[0],
        seed: 'title-setup',
        commissioner: power.id,
        ...(titleGame === undefined ? {} : { titleGame }),
      }).conferences.find((x) => x.id === power.id).office.title;
  assert.equal(run(undefined), 'none');
  assert.equal(run(true), 'auto');
  assert.ok(PS.playoffSize(w) >= 12);
});

test('a conference with a person in it brings an expiring TV deal to its members', () => {
  const w = fresh(),
    c = E.conferenceOf(w, w.user);
  w.phase = 'review';
  c.tv.end = w.year + 1;
  C.openMembershipWindow(w);
  const b = CV.openBallots(w).find((b) => b.kind === 'tv' && b.conference === c.id);
  assert.ok(b, 'the TV deal goes to the vote');
  assert.equal(b.by, CV.OFFICE_BY);
  assert.deepEqual(b.deal, TV.mediaProposal(w, c, b.deal.years, b.deal.partner));
  assert.ok(w.news.some((n) => n.school === w.user && /vote/.test(n.title)));
  assert.ok(
    w.membership.responses.every((r) => r.to !== c.id || E.isHuman(w, r.school)),
    'the office invites no computer school on its own',
  );
  everyone(w, b, true);
  b.votes[w.user] = true;
  CV.settleFootball(w);
  assert.ok(b.result.passed);
  w.year++;
  assert.equal(CV.passedDeal(w, c), b);
  // the market moves before the rollover; the deal still signs at the figure the members saw
  const voted = b.deal.annual + 1000000;
  b.deal.annual = voted;
  TV.signDeal(w, c, CV.passedDeal(w, c).deal);
  assert.equal(c.tv.annual, voted);
});

test('a member votes on the conference ballot, a commissioner world holds none', () => {
  let w = fresh();
  const c = E.conferenceOf(w, w.user);
  w.phase = 'review';
  c.tv.end = w.year + 1;
  C.openMembershipWindow(w);
  const b = CV.openBallots(w).find((b) => b.kind === 'tv');
  w = E.act(w, { type: 'confVote', id: b.id, yes: false });
  assert.equal(CV.openBallots(w).find((x) => x.id === b.id).votes[w.user], false);
  E.validateWorld(w);
  const office = newWorld({
    name: 'Office',
    user: 'Durham',
    seed: 'conference-votes',
    commissioner: c.id,
    sports: ['football', 'mbb'],
  });
  assert.equal(CV.hasVotes(office, office.user), false);
  assert.throws(() => E.act(office, { type: 'confPropose', kind: 'games', value: 8 }));
});

test('basketball conference-game increases keep both schools’ next-season bookings', () => {
  const w = fresh(),
    s = w.hoops.mbb,
    h = CV.hoopsHome(w, w.user),
    HOA = require('../' + dir + '/hoops/actions.js'),
    office = { ...w, commissioner: { hoops: h.short } },
    rule = { type: 'hoopsConference', sport: 'mbb', games: 22 },
    proposal = { type: 'confPropose', kind: 'hoopsGames', value: 22 },
    guest = s.conferences
      .filter((c) => c !== h)
      .flatMap((c) => c.teams)
      .slice(0, 8);
  h.games = 18;
  give(w, 'conference-agenda');
  CV.propose(w, proposal);
  const ballot = CV.openBallots(w)[0];
  everyone(w, ballot, true);
  s.offseason = true;
  s.requests = {
    [w.user]: { year: s.year + 1, games: guest.slice(0, 7).map((opp) => ({ opp, site: 'home' })) },
  };
  // Seven own bookings leave room for 22 conference games, but a visitor’s signed eighth does not.
  assert.doesNotThrow(() => HOA.checkConferenceRules(office, rule));
  w.scheduleInvites = office.scheduleInvites = [
    {
      id: 'signed-visitor',
      sport: 'mbb',
      from: guest[7],
      to: w.user,
      status: 'accepted',
      legs: [{ year: s.year + 1, home: w.user, away: guest[7], neutral: false, guarantee: 0 }],
    },
  ];
  const booked = structuredClone(s.requests);
  assert.throws(() => HOA.checkConferenceRules(office, rule), /8 nonconference openings/);
  assert.throws(() => HOA.hoopsAct(office, rule), /8 nonconference openings/);
  CV.settleHoops(w);
  assert.equal(ballot.result.passed, false);
  assert.equal(h.games, 18);
  assert.deepEqual(s.requests, booked);
  assert.throws(() => CV.propose(w, proposal), /8 nonconference openings/);
});

test('basketball agenda items are decided after the basketball season', () => {
  let w = fresh();
  give(w, 'conference-agenda');
  const h = CV.hoopsHome(w, w.user),
    [lo, hi] = CV.hoopsGamesRange(h),
    value = h.games > lo ? h.games - 1 : h.games + 1;
  assert.ok(value <= hi);
  w = E.act(w, { type: 'confPropose', kind: 'hoopsGames', value });
  const b = CV.openBallots(w)[0];
  assert.equal(b.sport, 'mbb');
  everyone(w, b, true);
  CV.settleFootball(w);
  assert.equal(b.result, undefined, 'football closing leaves basketball open');
  CV.settleHoops(w);
  assert.ok(b.result.passed);
  assert.equal(CV.hoopsHome(w, w.user).games, value);
});

test('league members vote and propose, but no longer sign their conference’s deals alone', () => {
  for (const t of ['confPropose', 'confVote', 'confWithdraw', 'commPropose', 'commCommitteeVote'])
    assert.ok(L.MEMBER_ACTIONS.has(t), t);
  for (const t of ['media', 'mediaRules']) assert.ok(!L.MEMBER_ACTIONS.has(t), t);
});

test('a basketball conference that folds stays on the committee record', () => {
  const w = fresh();
  give(w, 'conference-rep');
  const v = E.act(w, { type: 'commPropose', topic: 'hoopsFieldSize', value: 72 }),
    p = CM.openProposals(v)[0];
  CM.settleHoopsCommittee(v);
  assert.ok(p.result, 'the proposal is decided');
  // one basketball conference that voted later folds (all its members left): its seat is gone
  const gone = 'h:folded';
  p.result.votes[gone] = true;
  p.result.names[gone] = 'Folded League';
  p.result.shares[gone] = 1.5;
  v.committee.made = { ...v.committee.made, [gone]: 1 };
  E.validateWorld(v);
  assert.equal(CM.seatName(v, p, gone), 'Folded League', 'the record still names it');
  // open business is only before seated conferences
  v.committee.proposals.unshift({ ...p, id: 'open-' + p.id, by: gone, result: undefined });
  delete v.committee.proposals[0].result;
  assert.throws(() => E.validateWorld(v), /committee/);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
