const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  COMM = require('../' + dir + '/commissioner.js'),
  L = require('../' + dir + '/league.js'),
  mail = require('../' + dir + '/scheduling-invitations.js'),
  base = newWorld({
    name: 'League office',
    user: 'Coral Gables',
    seed: 'comm4',
    commissioner: 'c5',
  });
const fresh = () => structuredClone(base);
const office = (w) => w.conferences.find((c) => c.id === w.commissioner.conference);
// Members hand an area to the commissioner only when they trust the office (a vote at that area's
// bar): a test that needs executive decisions wins them over first, then puts their moods back.
const handOver = (w, area) => {
  const moods = { ...office(w).office.mood };
  for (const t of Object.keys(moods)) office(w).office.mood[t] = 95;
  const next = E.act(w, { type: 'commVotes', area, vote: false });
  assert.equal(office(next).office.votes[area], false, area + ' handed to the commissioner');
  Object.assign(office(next).office.mood, moods);
  return next;
};

test('a commissioner dynasty runs one conference and every school is the computer', () => {
  const c = office(base);
  assert.equal(c.name, 'Southern Coast');
  assert.equal(base.commissioner.since, base.year);
  assert.ok(c.teams.includes(base.user));
  assert.equal(base.settings.delegate, false);
  for (const s of base.schools) assert.equal(E.isHuman(base, s.name), false);
  assert.ok(E.runsConference(base, c));
  assert.ok(
    !E.runsConference(
      base,
      base.conferences.find((x) => x.id !== c.id),
    ),
  );
  assert.ok(!base.news.some((n) => /^Welcome/.test(n.title)), 'no welcome filler in the news');
});

test('a conference that does not exist cannot be run', () => {
  assert.throws(() =>
    newWorld({ name: 'x', user: 'Coral Gables', seed: 'comm', commissioner: 'nope' }),
  );
});

test('school decisions belong to the member schools', () => {
  for (const type of ['offer', 'treeBuy', 'hireCoach', 'nil', 'requestConference', 'footballLive'])
    assert.throws(() => E.act(fresh(), { type }), /Member schools run their own programs/);
  assert.throws(() => E.coachableGame(fresh()), /./);
});

test('a football office schedules a member for next season and publishes its signed fixture at rollover', () => {
  const w = fresh();
  const school = office(w).teams.find((n) => n !== w.user);
  const rival = w.conferences.find((c) => c.id !== w.commissioner.conference && c.teams.length)
    .teams[0];
  const action = {
    type: 'scheduleInvite',
    sport: 'football',
    school,
    opponent: rival,
    sites: ['away', 'home'],
    guarantees: [100000, 100000],
  };
  assert.throws(() => E.act(w, action), /offseason/);
  w.phase = 'review';
  assert.throws(() => E.act(w, { ...action, school: rival }), /manage/);
  const planned = E.act(w, action);
  const contract = planned.scheduleInvites.find(
    (invite) => invite.from === school && invite.to === rival,
  );
  assert.equal(contract.status, 'pending');
  assert.deepEqual(planned.season, w.season);
  mail.resolveScheduleMail(planned);
  assert.equal(contract.status, 'accepted');
  assert.deepEqual(planned.settings.rules.locks ?? [], []);
  assert.throws(
    () =>
      E.act(planned, {
        type: 'commSchedule',
        rule: { games: 12, structure: 'none', groups: [], playGroupAnnually: false, protected: [] },
      }),
    /too many conference|locked games/,
  );
  const next = E.act(planned, { type: 'advance' });
  const game = next.season.games.find((g) => g.scheduleInviteId === contract.id);
  assert.ok(game && game.home === rival && game.away === school && game.locked);
  assert.deepEqual(next.settings.rules.locks ?? [], []);
  next.settings.simulationMode = 'grades';
  next.week = game.week;
  next.lastEarly = next.year;
  E.advance(next, game.week + 1);
  assert.ok(game.winner);
  assert.equal(next.scheduleInvites.find((i) => i.id === contract.id).legs[0].paid, true);
  const ledger = E.schoolOf(next, school).ledger;
  assert.ok(
    ledger.some((l) => l.label === 'Football game guarantee from ' + rival && l.amount === 100000),
  );
});

test('online football scheduling requires the receiving office to accept a proposal', () => {
  const w = fresh(),
    host = office(w);
  const other = w.conferences.find((c) => c.id !== host.id && c.teams.length >= 4);
  const hostSeat = 'conf:' + host.id,
    guestSeat = 'conf:' + other.id;
  const league = L.startCommissionerLeague(w, 'football-schedule-test', [hostSeat, guestSeat]);
  const hostSchool = host.teams[1],
    guestSchool = other.teams[1];
  const action = {
    type: 'scheduleInvite',
    sport: 'football',
    school: guestSchool,
    opponent: hostSchool,
    sites: ['away', 'home'],
    guarantees: [0, 0],
  };
  assert.throws(() => L.applyMemberAction(league, guestSeat, action));
  league.phase = 'review';
  assert.throws(() => L.applyMemberAction(league, hostSeat, action));
  const sent = L.applyMemberAction(league, guestSeat, action);
  const contract = sent.scheduleInvites.find(
    (invite) => invite.from === guestSchool && invite.to === hostSchool,
  );
  assert.equal(contract.status, 'pending');
  const reply = {
    type: 'scheduleInviteReply',
    sport: 'football',
    school: hostSchool,
    id: contract.id,
    decision: 'accept',
  };
  assert.throws(() => L.applyMemberAction(sent, guestSeat, reply));
  const signed = L.applyMemberAction(sent, hostSeat, reply);
  assert.equal(signed.scheduleInvites.find((i) => i.id === contract.id).status, 'accepted');
  assert.equal(signed.commissioner.conference, host.id);
});

test('the commissioner sets scheduling rules and divisions', () => {
  const w = fresh(),
    c = office(w),
    west = c.teams.slice(0, 7),
    east = c.teams.slice(7);
  const after = E.act(w, {
    type: 'commSchedule',
    rule: {
      games: 8,
      structure: 'divisions',
      groups: [
        { name: 'West', teams: west },
        { name: 'East', teams: east },
      ],
      protected: [],
    },
  });
  const rule = after.settings.rules.conferenceRules[c.id];
  assert.equal(rule.games, 8);
  assert.equal(rule.structure, 'divisions');
  assert.deepEqual(
    office(after).groups.map((g) => g.teams),
    [west, east],
  );
  assert.throws(() =>
    E.act(fresh(), {
      type: 'commSchedule',
      rule: {
        games: 8,
        structure: 'divisions',
        groups: [
          { name: 'West', teams: west },
          { name: 'East', teams: ['Alabama'] },
        ],
        protected: [],
      },
    }),
  );
});

test('invitations wait for the offseason window', () => {
  assert.throws(() => E.act(fresh(), { type: 'commInvite', school: 'Memphis' }), /review|window/i);
});

test('prospects lead with schools that would come', () => {
  const list = COMM.prospects(base);
  assert.ok(list.length > 0);
  const rank = { Interested: 0, Undecided: 1, Unlikely: 2, Unavailable: 3 };
  for (let i = 1; i < list.length; i++)
    assert.ok(rank[list[i - 1].interest] <= rank[list[i].interest]);
  for (const p of list) assert.ok(!office(base).teams.includes(p.name));
});

// The offseason review after one full season, kept for the membership money tests below.
let seasonEnd;
test('a full season plays out, applications arrive and approved schools join', () => {
  let w = fresh(),
    steps = 0,
    classes;
  const MO = require('../' + dir + '/moments.js'),
    CAL = require('../' + dir + '/calendar.js');
  while (w.phase !== 'review' && steps++ < 60) {
    const before = w;
    w = E.act(w, { type: 'advance' });
    // a commissioner has no part in recruiting: no stop or to-do for it, only the summary
    assert.ok(!COMM.agenda(w).some((i) => /signing|portal/i.test(i.title)), w.phase);
    classes ??= MO.moments(before, w).find((m) => m.classes);
  }
  assert.equal(w.phase, 'review');
  assert.ok(
    !CAL.entries(w).some((e) => e.destination === 'recruiting' || e.destination === 'team'),
    'a commissioner’s calendar holds no program entries',
  );
  assert.ok(classes, 'national signing day brings the members’ classes');
  assert.equal(classes.title, 'National Signing Day');
  assert.deepEqual(
    classes.classes.rows.map((r) => r.name).sort(),
    office(w).teams.slice().sort(),
    'every member, once',
  );
  const ranks = classes.classes.rows.map((r) => r.rank);
  assert.deepEqual(
    ranks,
    ranks.slice().sort((a, b) => a - b),
    'best class first',
  );
  // the step that reached the review opened its window: the world on screen is the world the
  // next action reads, so a vote's count on its button is the count it gets (a 9-game schedule
  // vote showed 7 yes and came out 6-11)
  assert.equal(w.membership.window, w.year, 'the window opens with the step that reaches it');
  const rule = { games: (w.settings.rules.conferenceGames || 8) + 1 },
    shown = require('../' + dir + '/office.js').tally(w, { type: 'commSchedule', rule }),
    voted = E.act(w, { type: 'commSchedule', rule }),
    cast = office(voted).office.ballots[0];
  assert.deepEqual(cast.yes, shown.yes);
  assert.deepEqual(cast.no, shown.no);
  seasonEnd = structuredClone(w);
  const c = office(w),
    played = w.season.games.filter((g) => g.winner && c.teams.includes(g.home));
  assert.ok(played.length > 0);
  const kept = Object.values(w.statistics.boxes).filter((b) => b.plays?.length);
  assert.equal(kept.length, 0, 'games a commissioner does not coach keep no play-by-play');
  // applicants with no other conference courting them, so the approval decides where they go
  const courted = (school) =>
      w.membership.responses.some(
        (r) => r.year === w.year && r.school === school && r.to !== c.id && r.status === 'invited',
      ),
    apps = w.membership.responses
      .filter((r) => r.year === w.year && r.to === c.id && r.status === 'applied')
      .sort((a, b) => courted(a.school) - courted(b.school));
  assert.ok(apps.length > 0, 'schools apply to the conference');
  assert.equal(office(w).office.health.length, 1, 'health is scored after the season');
  assert.ok(w.news.some((n) => /treasury/.test(n.title)));
  w = handOver(w, 'membership');
  w = E.act(w, { type: 'commApplication', id: apps[0].id, approve: true });
  if (apps[1]) w = E.act(w, { type: 'commApplication', id: apps[1].id, approve: false });
  const board = COMM.membershipBoard(w);
  assert.ok(board.applications.length + board.offers.length > 0);
  const joining = apps[0].school,
    year = w.year;
  w = E.act(w, { type: 'advance' });
  assert.equal(w.year, year + 1);
  assert.ok(office(w).teams.includes(joining), joining + ' joins');
  if (apps[1]) assert.ok(!office(w).teams.includes(apps[1].school));
  assert.ok(COMM.memberTable(w).length === office(w).teams.length);
  assert.ok(COMM.agenda(w).length > 0);
});

const O = require('../' + dir + '/office.js');
const HOA = require('../' + dir + '/hoops/actions.js');
const ERA = require('../' + dir + '/era.js');

test('members’ playoff and bowl trips pay the conference treasury', () => {
  const w = structuredClone(seasonEnd),
    c = office(w),
    shares = ERA.postseasonShares(w, c),
    books = O.ledger(c, w.year),
    entry = (label) =>
      books.rows.filter((r) => r.label === label).reduce((n, r) => n + r.amount, 0),
    field = w.field.filter((t) => c.teams.includes(t)).length,
    bowls = w.postseason.bowls.filter((g) => c.teams.includes(g.home) || c.teams.includes(g.away));
  assert.ok(field + bowls.length > 0, 'members played in the postseason');
  assert.ok(shares.playoff + shares.bowls > 0);
  assert.equal(entry('Playoff shares'), shares.playoff);
  assert.equal(entry('Bowl shares'), shares.bowls);
  const power = c.tier === 'power';
  assert.ok(shares.playoff >= field * (power ? 4000000 : 2000000));
  const era = c.office.era.find((e) => e.year === w.year);
  assert.ok(Array.isArray(era.ranked) && era.wins + era.losses > 0);
});

test('entry costs are split as agreed, and invitations need the conference’s part free', () => {
  let w = structuredClone(seasonEnd);
  const c = () => office(w),
    app = w.membership.responses
      .filter((r) => r.year === w.year && r.to === c().id && r.status === 'applied')
      .find(
        (a) =>
          !w.membership.responses.some(
            (r) =>
              r.year === w.year &&
              r.school === a.school &&
              r.to !== c().id &&
              r.status === 'invited',
          ),
      ),
    cost = O.entryCost(c());
  assert.ok(cost > 0);
  w = handOver(w, 'membership');
  c().treasury = cost / 2 - 1;
  assert.throws(() => E.act(w, { type: 'commApplication', id: app.id, approve: true }), /entry/);
  const target = COMM.prospects(w).find((p) => !p.block && p.name !== app.school);
  assert.throws(() => E.act(w, { type: 'commInvite', school: target.name }), /entry/);
  // the school paying all of it needs nothing free
  const free = E.act(w, { type: 'commInvite', school: target.name, share: 0 });
  assert.equal(O.promised(free, office(free)), 0);
  assert.throws(() => E.act(w, { type: 'commInvite', school: target.name, share: 0.3 }), /entry/);
  c().treasury = 50000000;
  w = E.act(w, { type: 'commApplication', id: app.id, approve: true });
  assert.equal(O.promised(w, c()), cost / 2, 'an approved application splits the entry costs');
  const year = w.year,
    cash = E.schoolOf(w, app.school).cash;
  w = E.act(w, { type: 'advance' });
  assert.ok(c().teams.includes(app.school));
  const paid = c().office.books.find((b) => b.label === 'Entry costs for ' + app.school);
  assert.equal(paid?.amount, -cost / 2);
  assert.equal(paid?.year, year);
  assert.ok(
    E.schoolOf(w, app.school).ledger.some(
      (l) => l.label === 'Conference entry costs' && l.amount === -cost / 2 && l.year === year,
    ),
  );
  assert.ok(E.schoolOf(w, app.school).cash !== cash);
});

test('removing a member pays its buyout and sends it to another conference', () => {
  let w = structuredClone(seasonEnd);
  const c = () => office(w);
  w = handOver(w, 'membership');
  const name = c().teams.find((t) => t !== w.user) || c().teams[0],
    buyout = O.removalBuyout(w, c(), name),
    home = COMM.removalHome(w, c(), name);
  assert.ok(buyout > 0 && home && home.id !== c().id);
  c().treasury = buyout - 1;
  assert.throws(() => E.act(w, { type: 'commRemove', school: name }), /buyout/);
  c().treasury = buyout + 10000000;
  const cash = E.schoolOf(w, name).cash,
    size = c().teams.length;
  w = E.act(w, { type: 'commRemove', school: name });
  assert.equal(c().teams.length, size - 1);
  assert.ok(!c().teams.includes(name));
  assert.ok(w.conferences.find((x) => x.id === home.id).teams.includes(name));
  assert.equal(c().treasury, 10000000);
  assert.equal(E.schoolOf(w, name).cash, cash + buyout);
  assert.ok(!c().office.books.some((b) => b.label === 'Exit fee from ' + name), 'no exit fee');
  assert.ok(w.membership.responses.some((r) => r.kind === 'removal' && r.school === name));
  const other = c().teams.find((t) => t !== w.user);
  assert.throws(() => E.act(w, { type: 'commRemove', school: other }), /One removal/);
  assert.throws(() => E.act(fresh(), { type: 'commRemove', school: other }), /review/);
});

test('a revenue guarantee beats an outside offer and is paid only while the member stays', () => {
  const C = require('../' + dir + '/conferences.js'),
    TV = require('../' + dir + '/media.js');
  let w = structuredClone(seasonEnd);
  const c = () => office(w),
    [stay, leave] = c().teams.filter((t) => t !== w.user),
    other = w.conferences.find((x) => x.id !== c().id && x.tier === c().tier && x.teams.length > 6);
  for (const school of [stay, leave])
    w.membership.responses.push({
      id: 'membership-' + w.year + '-' + school + '-' + other.id,
      year: w.year,
      school,
      from: c().id,
      to: other.id,
      kind: 'invitation',
      status: 'invited',
      reason: 'Invited',
      grade: 'B',
      rank: 1,
      created: w.revision,
    });
  w = handOver(w, 'revenue');
  const treasury = c().treasury;
  w = E.act(w, { type: 'commRetain', school: stay, amount: 5000000 });
  w = E.act(w, { type: 'commRetain', school: leave, amount: 3000000 });
  assert.equal(c().treasury, treasury, 'a guarantee is paid from the TV pool, not the treasury');
  // the saved world still loads: a guarantee has no cap of its own
  E.validateWorld(structuredClone(w));
  const kept = c().office.retention;
  c().office.retention = [];
  const pull = O.loyalty(w, stay, c(), other);
  c().office.retention = kept;
  assert.equal(O.loyalty(w, stay, c(), other), pull - 5000000 * C.MOVE_SEASONS);
  assert.throws(
    () =>
      E.act(w, {
        type: 'commRetain',
        school: c().teams.find((t) => ![stay, leave].includes(t)),
        amount: 1000000,
      }),
    /no outside offer/,
  );
  assert.throws(
    () => E.act(w, { type: 'commRetain', school: stay, amount: O.guaranteeRoom(w, c(), stay) + 1 }),
    /TV pool/,
  );
  // the price to stay is what keeps it: the guarantee over the seasons the school weighs
  const price = COMM.stayPrice(w, stay),
    tempted = (x) =>
      C.schoolMoveValue(
        x,
        stay,
        x.conferences.find((y) => y.id === other.id),
      );
  if (!price) assert.equal(tempted(w).eligible, false, 'no price: the offer doesn’t tempt it');
  else if (price <= O.guaranteeRoom(w, c(), stay)) {
    assert.equal(
      tempted(E.act(w, { type: 'commRetain', school: stay, amount: price })).eligible,
      false,
    );
    if (price > 100000)
      assert.equal(
        tempted(E.act(w, { type: 'commRetain', school: stay, amount: price - 100000 })).eligible,
        true,
      );
  }
  // one member leaves anyway; only the one that stays keeps its guarantee
  c().teams = c().teams.filter((t) => t !== leave);
  other.teams.push(leave);
  O.settleRetention(w);
  assert.deepEqual(
    c().office.retention.map((b) => b.school),
    [stay],
  );
  // the next seasons pay it from the members' pool
  TV.clearMediaCache(w);
  const before = TV.contractPayouts(w, c());
  w.year++;
  TV.clearMediaCache(w);
  const after = TV.contractPayouts(w, c());
  assert.ok(after[stay] - before[stay] > 4900000, 'the member is paid its guarantee');
  assert.ok(
    c()
      .teams.filter((t) => t !== stay)
      .every((t) => after[t] <= before[t]),
    'the others pay for it',
  );
  w.year += C.MOVE_SEASONS;
  O.settleRetention(w);
  assert.deepEqual(c().office.retention, [], 'a finished guarantee drops off');
});

test('a member’s need reads what the school is, so a grant never moves it', () => {
  const w = structuredClone(base),
    c = office(w),
    t = c.teams.find((x) => x !== w.user),
    need = O.needWeight(w, t);
  E.schoolOf(w, t).cash += 25000000;
  assert.equal(O.needWeight(w, t), need);
});

test('a TV pool shows where it came from: signed, raised and moved add up to it', () => {
  const TV = require('../' + dir + '/media.js'),
    w = structuredClone(base),
    c = office(w),
    sum = (tv) => TV.poolParts(tv).reduce((n, p) => n + p.amount, 0);
  assert.equal(sum(c.tv), c.tv.annual);
  const mover = w.conferences.find((x) => x.id !== c.id && x.tier === c.tier).teams[0];
  TV.applyMembership(w, mover, c);
  assert.equal(sum(c.tv), c.tv.annual);
  assert.ok(TV.poolParts(c.tv).some((p) => p.label === 'Membership changes'));
  E.validateWorld(w);
});

test('the office opens with a starting fund, default votes and neutral title rules', () => {
  const c = office(base);
  assert.ok(c.office);
  assert.equal(c.treasury, Math.round(c.tv.annual * 0.05));
  assert.deepEqual(c.office.votes, O.DEFAULT_VOTES);
  assert.equal(c.office.title, 'auto');
  for (const t of c.teams) assert.equal(O.mood(c, t), O.MOOD_START);
  for (const x of base.conferences) if (x.id !== c.id) assert.equal(x.office, undefined);
});

test('grants and loans move money from the treasury to a member and lift its mood', () => {
  let w = fresh();
  const c = () => office(w),
    name = O.supportBoard(w)[0].name,
    start = c().treasury,
    cash = E.schoolOf(w, name).cash;
  w = E.act(w, { type: 'commGrant', school: name, kind: 'operations', amount: 1000000 });
  assert.equal(c().treasury, start - 1000000);
  assert.equal(E.schoolOf(w, name).cash, cash + 1000000);
  assert.ok(O.mood(c(), name) > O.MOOD_START);
  w = E.act(w, { type: 'commLoan', school: name, amount: 900000 });
  assert.equal(c().office.loans[0].payment, 300000);
  assert.throws(
    () => E.act(w, { type: 'commGrant', school: 'Alabama', kind: 'operations', amount: 1000000 }),
    /member/,
  );
  assert.throws(
    () => E.act(w, { type: 'commGrant', school: name, kind: 'operations', amount: 1e9 }),
    /\$250K/,
  );
  assert.throws(() => E.act(w, { type: 'commLoan', school: name, amount: 20000000 }), /Loans/);
  w = E.act(w, { type: 'commLobby', school: name });
  assert.throws(() => E.act(w, { type: 'commLobby', school: name }), /already/);
});

test('shared services give every member the school tree benefit', () => {
  const T = require('../' + dir + '/school-tree.js');
  let w = fresh();
  const name = office(w).teams[0];
  assert.equal(T.has(w, name, 'audience-analytics'), false);
  w = E.act(w, { type: 'commService', key: 'audience-analytics', on: true });
  assert.ok(office(w).teams.every((t) => T.has(w, t, 'audience-analytics')));
  assert.ok(!T.has(w, 'Alabama', 'audience-analytics'));
  w = E.act(w, { type: 'commService', key: 'audience-analytics', on: false });
  assert.ok(!T.has(w, name, 'audience-analytics'));
});

test('the office share and need sharing keep payouts summing to the pool', () => {
  let w = fresh();
  const pool = office(w).tv.annual;
  w = handOver(w, 'revenue');
  w = E.act(w, { type: 'commRevenue', cut: 0.05, need: 0.2 });
  const c = office(w),
    TV = require('../' + dir + '/media.js'),
    pay = TV.contractPayouts(w, c),
    total = Object.values(pay).reduce((a, b) => a + b, 0);
  assert.equal(total, Math.round(pool * 0.95));
  const needs = c.teams.map((t) => [O.needWeight(w, t), pay[t]]).sort((a, b) => b[0] - a[0]);
  assert.ok(needs[0][1] >= needs[needs.length - 1][1], 'the neediest member gets at least as much');
  assert.throws(() => E.act(w, { type: 'commRevenue', cut: 0.2, need: 0 }), /0–10%/);
});

test('votes decide areas handed to members; a failed vote changes nothing', () => {
  let w = fresh();
  const c = () => office(w);
  // Members dislike losing the title game, so this fails with today's mood.
  const t = O.tally(w, { type: 'commTitle', format: 'none', site: 'neutral' });
  assert.equal(t.vote, true);
  w = E.act(w, { type: 'commTitle', format: 'none', site: 'neutral' });
  assert.equal(c().office.ballots[0].area, 'title');
  assert.equal(c().office.title, t.passed ? 'none' : 'auto');
  w = handOver(w, 'title');
  w = E.act(w, { type: 'commTitle', format: 'top2', site: 'host' });
  assert.equal(c().office.title, 'top2');
  assert.equal(c().office.ballots[0].vote, false);
  assert.throws(
    () => E.act(w, { type: 'commTitle', format: 'groups', site: 'neutral' }),
    /divisions/,
  );
});

test('the same question gets the same tally however often it is shown', () => {
  let w = fresh();
  const rights = { type: 'commRights', years: 10 },
    first = O.tally(w, rights);
  // Other ballots in between used to re-roll every member's dice.
  for (let i = 0; i < 4; i++)
    office(w).office.ballots.unshift({
      id: w.year + '-c5-' + (100 + i),
      year: w.year,
      area: 'title',
      title: 'x',
      yes: [],
      no: [],
      passed: true,
      vote: true,
    });
  assert.deepEqual(O.tally(w, rights), first);
  // The vote opens its result moment: the tally, whether it passed, and nothing changed.
  const before = structuredClone(w);
  if (!first.passed) {
    w = E.act(w, rights);
    const [m] = require('../' + dir + '/moments.js').voteMoment(before, w);
    assert.equal(m.kind, 'vote');
    assert.equal(m.vote.passed, false);
    assert.deepEqual(m.vote.yes, first.yes);
    assert.equal(m.vote.need, first.need);
    assert.equal(m.line, 'Nothing changes');
    assert.ok(!(office(w).office.rights > w.year));
  }
});

test('members weigh an invitation by fit and their loss, and a make-whole offer moves them', () => {
  const w = fresh(),
    C = require('../' + dir + '/conferences.js'),
    c = office(w),
    yes = (school, cover) =>
      O.tally(w, { type: 'commInvite', school, bonus: 0, share: 1, cover }).yes.length;
  const losers = w.schools
    .map((s) => s.name)
    .filter((n) => !c.teams.includes(n) && !C.membershipBlock(w, n, c, true))
    .filter((n) => Object.values(O.memberLosses(w, c, n)).some((v) => v > 0));
  assert.ok(losers.length);
  // covering their losses moves members toward yes
  assert.ok(losers.some((n) => yes(n, 3) > yes(n, 0)));
  for (const n of losers.slice(0, 5)) assert.ok(yes(n, 3) >= yes(n, 0), n);
  const n = losers[0];
  const owed = O.coverOwed(w, c, n, 2);
  for (const [m, loss] of Object.entries(O.memberLosses(w, c, n)))
    assert.equal(owed[m] || 0, Math.round(loss * 2), m);
  assert.equal(
    O.coverCost(w, c, n, 2),
    Object.values(owed).reduce((a, b) => a + b, 0),
  );
  // the members are paid exactly what the invitation promised, not a recount at joining
  const promised = { [c.teams[0]]: 1234567 };
  c.office.bonuses = [
    { school: n, amount: 0, year: w.year, share: 1, cover: 2, covered: promised },
  ];
  c.treasury = 50000000;
  const cash = E.schoolOf(w, c.teams[0]).cash;
  O.onJoin(w, c, n, [{ name: c.teams[0], before: 10000000, change: -9000000 }]);
  assert.equal(E.schoolOf(w, c.teams[0]).cash - cash, 1234567);
});

test('money promised with an invitation is held back from every other spending', () => {
  let w = structuredClone(seasonEnd);
  w = handOver(w, 'membership');
  const c = () => office(w),
    MKT = require('../' + dir + '/market.js'),
    target = COMM.prospects(w).find((p) => !p.block && O.coverCost(w, c(), p.name, 2) > 0);
  assert.ok(target, 'a school whose members would lose');
  const cover = O.coverCost(w, c(), target.name, 2),
    entry = O.entryCost(c()),
    network = MKT.networkCost(c());
  c().treasury = cover + entry + network - 1;
  w = E.act(w, { type: 'commInvite', school: target.name, bonus: 0, share: 1, cover: 2 });
  assert.equal(O.promised(w, c()), cover + entry);
  assert.equal(O.room(w, c()), network - 1);
  // anything that would spend the promised money is refused, not quietly allowed
  assert.throws(() => E.act(w, { type: 'commNetwork' }), /promised/);
  const school = c().teams[0];
  assert.throws(
    () => E.act(w, { type: 'commGrant', school, kind: 'operations', amount: network }),
    /promised/,
  );
  // withdrawing the invitation frees the money again
  const r = w.membership.responses.find((r) => r.school === target.name && r.to === c().id);
  w = E.act(w, { type: 'commWithdraw', id: r.id });
  assert.equal(O.promised(w, c()), 0);
  w = E.act(w, { type: 'commNetwork' });
  assert.equal(c().office.books[0].amount, -network);
});

test('a shared service is billed once a season, after it, even when stopped partway', () => {
  const bills = (w) =>
    office(w).office.books.filter((b) => b.label === 'Performance lab' && b.year === w.year);
  let w = fresh();
  const cost = O.serviceCost(office(w), 'sports-science'),
    start = office(w).treasury;
  w = E.act(w, { type: 'commService', key: 'sports-science', on: true });
  assert.equal(office(w).treasury, start, 'nothing is paid when it starts');
  O.settleOffice(w);
  assert.deepEqual(
    bills(w).map((b) => b.amount),
    [-cost],
  );
  // stopped and started again in one season: one bill
  let v = fresh();
  v = E.act(v, { type: 'commService', key: 'sports-science', on: true });
  v = E.act(v, { type: 'commService', key: 'sports-science', on: false });
  v = E.act(v, { type: 'commService', key: 'sports-science', on: true });
  O.settleOffice(v);
  assert.equal(bills(v).length, 1);
  // stopped for good: the season it ran is still paid, and the next is not
  let x = fresh();
  x = E.act(x, { type: 'commService', key: 'sports-science', on: true });
  x = E.act(x, { type: 'commService', key: 'sports-science', on: false });
  O.settleOffice(x);
  assert.equal(bills(x).length, 1);
  assert.equal(office(x).office.stopped, undefined);
  E.validateWorld(x);
});

test('taking a decision away from the members is their vote; giving it back is not', () => {
  let w = fresh();
  const c = () => office(w);
  for (const t of c().teams) c().office.mood[t] = 50;
  const t = O.tally(w, { type: 'commVotes', area: 'title', vote: false });
  assert.equal(t.area, 'title');
  assert.equal(t.vote, true);
  assert.equal(t.passed, false, 'uneasy members keep their say');
  w = E.act(w, { type: 'commVotes', area: 'title', vote: false });
  assert.equal(c().office.votes.title, true);
  assert.equal(c().office.ballots[0].vote, true);
  assert.equal(c().office.ballots[0].passed, false);
  // trusted, they hand it over; handing it back needs no vote
  w = handOver(w, 'title');
  assert.equal(O.tally(w, { type: 'commVotes', area: 'title', vote: true }), undefined);
  w = E.act(w, { type: 'commVotes', area: 'title', vote: true });
  assert.equal(c().office.votes.title, true);
});

test('a make-whole pays members back for everything they count against a school', () => {
  const w = fresh(),
    C = require('../' + dir + '/conferences.js'),
    c = office(w),
    yes = (school, cover) =>
      O.tally(w, { type: 'commInvite', school, bonus: 0, share: 1, cover }).yes.length;
  // the weakest school that could be invited: members count its strength against it
  const weak = w.schools
    .map((s) => s.name)
    .filter((n) => !c.teams.includes(n) && !C.membershipBlock(w, n, c, true))
    .sort((a, b) => E.power(w, a) - E.power(w, b))[0];
  const stakes = O.joinStakes(w, c, weak);
  assert.ok(Object.values(stakes).some((s) => s.against > 0 && s.loss > 0));
  for (const [n, st] of Object.entries(stakes))
    assert.equal(O.memberLosses(w, c, weak)[n], st.loss);
  assert.ok(yes(weak, 3) > yes(weak, 0), 'three seasons of their losses wins members over');
  // paying past every season they look ahead is money on top: it buys every vote
  assert.equal(yes(weak, 6), c.teams.length);
});

test('a moving school’s row starts from the payout it has today', () => {
  const w = fresh(),
    TV = require('../' + dir + '/media.js'),
    name = office(w).teams[0],
    target = w.conferences.find((x) => x.id !== office(w).id && x.tv && x.teams.length >= 8),
    p = TV.movePreview(w, name, target),
    row = p.to.rows.find((r) => r.name === name);
  assert.ok(p.before > 0);
  assert.equal(row.before, p.before);
  assert.equal(row.change, p.gain);
});

test('member mood and its health grade read on one scale', () => {
  const w = fresh(),
    c = office(w),
    G = require('../' + dir + '/grades.js');
  const letter = (m) => {
    for (const t of c.teams) c.office.mood[t] = m;
    return G.grade(O.health(w, c).parts.mood)[0];
  };
  assert.equal(O.moodLabel(80), 'Loyal');
  assert.equal(letter(80), 'A');
  assert.equal(O.moodLabel(65), 'Content');
  assert.equal(letter(65), 'B');
  assert.equal(O.moodLabel(58), 'Uneasy');
  assert.equal(letter(58), 'C');
  assert.equal(O.moodLabel(35), 'Unhappy');
  assert.equal(letter(35), 'D');
  assert.equal(letter(10), 'F');
});

const MK = require('../' + dir + '/market.js');

test('networks take or refuse counteroffers, and an escalator starts lower', () => {
  let w = fresh();
  const c = () => office(w),
    TV = require('../' + dir + '/media.js'),
    offer = () => TV.mediaProposals(w, c()).find((p) => p.partner === 'cable' && p.years === 5);
  assert.ok(c().tv.end <= w.year, 'the starting agreement is open');
  const before = offer().annual;
  w = E.act(w, { type: 'commCounter', partner: 'cable', years: 5, ask: 0.05 });
  const m = c().office.market;
  if (m.raises['cable-5'] !== undefined) assert.ok(offer().annual > before);
  else {
    assert.ok(m.walked.includes('cable'));
    assert.ok(offer().annual < before);
  }
  assert.throws(() => E.act(w, { type: 'commCounter', partner: 'cable', years: 5, ask: 0.05 }));
  w = handOver(w, 'tv');
  const quote = offer().annual;
  w = E.act(w, { type: 'commSign', partner: 'cable', years: 5, escalator: true });
  assert.equal(c().tv.annual, Math.round(quote * MK.ESCALATOR_DISCOUNT));
  assert.equal(c().office.escalator, true);
});

test('grant of rights raises the cost of leaving', () => {
  let w = fresh();
  const TV = require('../' + dir + '/media.js'),
    name = office(w).teams[0],
    target = w.conferences.find((x) => x.name === 'Gulf & Atlantic'),
    fee = () => TV.movePreview(w, name, target).exitFee,
    before = fee();
  w = handOver(w, 'membership');
  w = E.act(w, { type: 'commRights', years: 5 });
  assert.ok(fee() > before * 5);
  w = E.act(w, { type: 'commRights', years: 0 });
  assert.equal(fee(), before);
});

test('bowl tie-ins respect conference strength and take members first', () => {
  let w = fresh();
  const c = office(w),
    options = MK.bowlOptions(w, c),
    locked = options.find((b) => !b.open),
    open = options
      .filter((b) => b.open)
      .slice(0, 2)
      .map((b) => b.name);
  w = handOver(w, 'bowls');
  if (locked) assert.throws(() => E.act(w, { type: 'commBowls', bowls: [locked.name] }), /needs/);
  assert.throws(() => E.act(w, { type: 'commBowls', bowls: options.slice(-5).map((b) => b.name) }));
  w = E.act(w, { type: 'commBowls', bowls: open });
  assert.deepEqual(office(w).office.tieIns, open);
  w = handOver(w, 'treasury');
  office(w).treasury = 1e8;
  w = E.act(w, { type: 'commNetwork' });
  assert.equal(office(w).office.network.ready, w.year + 2);
  assert.throws(() => E.act(w, { type: 'commNetwork' }), /already/);
});

const CM = require('../' + dir + '/committee.js'),
  FCSM = require('../' + dir + '/fcs.js'),
  P = require('../' + dir + '/portal.js');

test('committee weights sum to 100 and proposals need a new value', () => {
  // Exactly 100: shares rounded one by one used to add up to 100.1 and break the save check.
  // A committee's shares sum to exactly 100 over all its seats; a rule one division votes on
  // carries its seats at those same shares.
  for (const topic of ['playoffSize', 'fcsPlayoffSize', 'bidRule', 'transferRule']) {
    const tenths = CM.seats(base, topic).map((s) => Math.round(s.share * 10));
    if (!tenths.length) continue; // this world has no FCS conferences to vote
    assert.equal(
      tenths.reduce((a, b) => a + b, 0),
      1000,
      topic,
    );
  }
  assert.throws(
    () => E.act(fresh(), { type: 'commPropose', topic: 'playoffSize', value: 24 }),
    /already/,
  );
  let w = E.act(fresh(), { type: 'commPropose', topic: 'playoffSize', value: 16 });
  assert.equal(CM.openProposals(w).length, 1);
  assert.throws(() => E.act(w, { type: 'commPropose', topic: 'bidRule', value: 'all-champions' }));
  const p = CM.openProposals(w)[0];
  const today = CM.tally(w, p);
  // the two sides add up to exactly the weight that voted: here the FBS seats' committee shares
  const voted = Object.values(CM.weights(w, 'playoffSize')).reduce(
    (n, v) => n + Math.round(v * 10),
    0,
  );
  assert.equal(Math.round(today.yes * 10) + Math.round(today.no * 10), voted);
  const no = Object.entries(CM.tally(w, p).votes).find(([, v]) => !v);
  if (no) {
    const price = CM.lobbyPrice(w, p, no[0]),
      funds = CM.lobbyFunds(w);
    assert.ok(price >= CM.LOBBY_COST);
    w = E.act(w, { type: 'commCommitteeLobby', id: p.id, conference: no[0] });
    assert.deepEqual(CM.openProposals(w)[0].lobbied, [no[0]]);
    // the conference took the deal: its vote turns yes and the tally moves by its share
    const after = CM.tally(w, CM.openProposals(w)[0]);
    assert.equal(after.votes[no[0]], true);
    assert.ok(after.yes > today.yes);
    assert.equal(CM.lobbyFunds(w), funds - price);
  }
  w = E.act(w, { type: 'commWithdrawProposal', id: p.id });
  assert.equal(CM.openProposals(w).length, 0);
});

test('a proposal shows its vote date, and the proposer can call the vote early', () => {
  const MO = require('../' + dir + '/moments.js'),
    PS = require('../' + dir + '/postseason.js');
  let w = E.act(fresh(), { type: 'commPropose', topic: 'playoffSize', value: 16 });
  const p = CM.openProposals(w)[0];
  assert.match(CM.meetingDate(w, p.topic), /^[A-Z][a-z]{2} \d{1,2}$/);
  assert.match(w.news[0].detail, new RegExp(CM.meetingDate(w, p.topic)));
  const before = w,
    size = PS.playoffSize(w),
    expected = CM.tally(w, p).passed;
  w = E.act(w, { type: 'commCallVote', id: p.id });
  const decided = w.committee.proposals.find((x) => x.id === p.id);
  assert.equal(decided.result.passed, expected);
  assert.equal(decided.called, true);
  assert.equal(CM.openProposals(w).length, 0);
  // the season being played keeps its rules: a passed change waits for the meeting
  assert.equal(PS.playoffSize(w), size);
  // the result is its own moment, with every conference on its side
  const m = MO.moments(before, w).find((x) => x.id === 'committee:' + p.id);
  assert.ok(m && m.kind === 'vote' && m.vote.committee);
  assert.equal(m.vote.yes.length + m.vote.no.length, Object.keys(decided.result.votes).length);
  // the record names every seat as it voted, even one that folds afterwards
  for (const id of [decided.by, ...Object.keys(decided.result.votes)])
    assert.equal(CM.seatName(w, decided, id), CM.voterName(w, id));
  const gone = Object.keys(decided.result.votes).find((id) => id !== decided.by),
    folded = structuredClone(w);
  folded.conferences = folded.conferences.filter((c) => c.id !== gone);
  assert.equal(CM.seatName(folded, decided, gone), CM.voterName(w, gone));
  assert.throws(() => E.act(w, { type: 'commCallVote', id: p.id }), /open proposal/);
  if (expected) {
    let steps = 0;
    while (w.phase !== 'departures' && steps++ < 60) w = E.act(w, { type: 'advance' });
    assert.equal(PS.playoffSize(w), 16, 'applied when the committee meets');
  }
});

test('FBS and FCS conferences vote on their own playoff and together on transfers', () => {
  const probe = newWorld({
      name: 'probe',
      user: 'Coral Gables',
      seed: 'committee-fcs',
      fcs: true,
    }),
    fcsId = probe.conferences.find((c) => c.tier === 'fcs' && c.teams.length >= 4).id;
  let w = newWorld({
    name: 'FCS committee',
    user: 'Coral Gables',
    seed: 'committee-fcs',
    fcs: true,
    commissioner: fcsId,
  });
  const fcs = w.conferences.filter((c) => c.tier === 'fcs' && c.teams.length >= 4),
    sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  for (const c of fcs) {
    assert.equal(CM.weights(w, 'playoffSize')[c.id], undefined, c.name + ' has no FBS vote');
    assert.ok(CM.weights(w, 'fcsPlayoffSize')[c.id] > 0, c.name + ' votes on the FCS playoff');
    assert.ok(CM.weights(w, 'transferRule')[c.id] > 0, c.name + ' votes on transfers');
  }
  // each division's playoff is voted by its own seats at their football committee shares, so
  // the two divisions' playoff votes together hold the whole committee's 100
  const committee = Object.fromEntries(CM.seats(w, 'transferRule').map((s) => [s.id, s.share]));
  assert.ok(Math.abs(sum(CM.weights(w, 'transferRule')) - 100) < 1, 'transferRule');
  for (const t of ['playoffSize', 'fcsPlayoffSize'])
    for (const [id, share] of Object.entries(CM.weights(w, t)))
      assert.equal(share, committee[id], t);
  assert.ok(
    Math.abs(sum(CM.weights(w, 'playoffSize')) + sum(CM.weights(w, 'fcsPlayoffSize')) - 100) < 1,
  );
  assert.throws(() => E.act(w, { type: 'commPropose', topic: 'playoffSize', value: 16 }), /FBS/);
  w = E.act(w, { type: 'commPropose', topic: 'fcsPlayoffSize', value: 16 });
  const p = CM.openProposals(w)[0],
    passes = CM.tally(w, p).passed;
  assert.ok(Object.keys(CM.tally(w, p).votes).every((id) => fcs.some((c) => c.id === id)));
  CM.settleCommittee(w);
  assert.equal(p.result.passed, passes);
  assert.equal(FCSM.playoffSize(w), passes ? 16 : 24);
});

test('the one-transfer rule keeps a transferred player out of the portal', () => {
  const w = fresh(),
    p = w.players.find((x) => x.school === w.user && P.atRisk(w, x));
  assert.ok(p);
  p.transfers = 1;
  assert.ok(P.atRisk(w, p), 'an open portal still allows it');
  w.settings.transferRule = 'once';
  assert.ok(!P.atRisk(w, p));
  assert.ok(!P.portalWatch(w).some((x) => x.player.id === p.id));
  assert.ok(!P.portalEntries(w, new Set(), () => 0).has(p.id));
  const v = E.act(fresh(), { type: 'commPropose', topic: 'transferRule', value: 'once' });
  assert.equal(CM.openProposals(v)[0].topic, 'transferRule');
});

test('the conference tree opens in order and its nodes change the office', () => {
  let w = fresh();
  const c = () => office(w);
  assert.throws(() => E.act(w, { type: 'commTreeBuy', key: 'primetime-pact' }), /tier 1/);
  c().treasury = ERA.tierPrice(c(), 1);
  const before = O.loanLimit(c());
  w = E.act(w, { type: 'commTreeBuy', key: 'compliance-desk' });
  assert.equal(O.loanLimit(c()), before * 2);
  assert.equal(c().treasury, 0);
  assert.throws(() => E.act(w, { type: 'commTreeBuy', key: 'media-day' }), /treasury/);
  assert.equal(ERA.reportCard(w, c()).length, 6);
  assert.ok(ERA.powerRanking(w).some((r) => r.id === c().id));
});

test('happy members are harder to poach and bonuses sweeten invitations', () => {
  const w = fresh(),
    c = office(w),
    name = c.teams[0],
    other = w.conferences.find((x) => x.name === 'Gulf & Atlantic');
  c.office.mood[name] = 90;
  const happy = O.loyalty(w, name, c, other);
  c.office.mood[name] = 20;
  assert.ok(O.loyalty(w, name, c, other) > happy);
  c.office.bonuses = [{ school: 'Memphis', amount: 3000000, year: w.year, share: 1 }];
  assert.equal(O.loyalty(w, 'Memphis', other, c), 3000000);
  // paying its own entry costs makes the move less attractive for the school
  c.office.bonuses = [{ school: 'Memphis', amount: 3000000, year: w.year, share: 0 }];
  assert.equal(O.loyalty(w, 'Memphis', other, c), 3000000 - O.entryCost(c));
});

test('every league starts its world with FBS and FCS football', () => {
  const sim = require('../' + dir + '/league-sim.js'),
    start = (humans) =>
      sim.simulateStep({
        op: 'start',
        leagueId: 'lg-fbs',
        name: 'FBS',
        host: humans[0],
        humans,
      }).world;
  let world = start(['conf:c0', 'conf:c5']);
  assert.ok(world.fcs);
  assert.equal(world.schools.length, 266);
  assert.deepEqual(world.league.commissioners, ['c0', 'c5']);
  world = start(['Coral Gables', 'Texas']);
  assert.equal(world.schools.length, 266);
});

test('commissioner leagues: every member runs a conference in one shared world', () => {
  const sim = require('../' + dir + '/league-sim.js'),
    L = require('../' + dir + '/league.js'),
    slots = ['conf:c0', 'conf:c5'];
  assert.throws(() => L.startLeague(fresh(), 'lg-x', ['conf:c6', 'Coral Gables']), /all athletic/);
  let { world } = sim.simulateStep({
    op: 'start',
    leagueId: 'lg-comm',
    name: 'Office league',
    host: slots[0],
    humans: slots,
  });
  assert.deepEqual(world.league.commissioners, ['c0', 'c5']);
  assert.deepEqual(world.league.humans, []);
  assert.ok(world.conferences.find((c) => c.id === 'c5').office);
  const view = L.memberView(world, 'conf:c5');
  assert.equal(view.commissioner.conference, 'c5');
  assert.ok(world.conferences.find((c) => c.id === 'c5').teams.includes(view.user));
  // Members shape their own conference only; school decisions and other conferences are closed.
  assert.throws(() => L.viewAct(view, { type: 'scheme', patch: {} }), /Commissioners shape/);
  assert.throws(
    () => L.viewAct(view, { type: 'mediaRules', conference: 'c0', rules: {} }),
    /your own conference/,
  );
  const step = sim.simulateStep({
    op: 'step',
    world,
    actions: [
      { school: 'conf:c5', action: { type: 'commService', key: 'portal-network', on: true } },
      {
        school: 'Coral Gables',
        action: { type: 'commService', key: 'portal-network', on: true },
      },
    ],
    humans: slots,
    idle: [],
  });
  world = step.world;
  assert.equal(world.commissioner.conference, 'c0', 'the shared chair stays with the host');
  assert.deepEqual(world.conferences.find((c) => c.id === 'c5').office.services, [
    'portal-network',
  ]);
  assert.deepEqual(world.conferences.find((c) => c.id === 'c0').office.services, []);
  // A member who leaves hands the conference back to the CPU.
  world = sim.simulateStep({ op: 'step', world, actions: [], humans: ['conf:c5'], idle: [] }).world;
  assert.deepEqual(world.league.commissioners, ['c5']);
  assert.equal(world.commissioner.conference, 'c5');
});

test('commissioner leagues: no welcome filler, quiet weeks pass on their own with a recap', () => {
  const sim = require('../' + dir + '/league-sim.js'),
    L = require('../' + dir + '/league.js'),
    slots = ['conf:c0', 'conf:c5'];
  let { world } = sim.simulateStep({
    op: 'start',
    leagueId: 'lg-quiet',
    name: 'Quiet league',
    host: slots[0],
    humans: slots,
  });
  assert.ok(!world.news.some((n) => /^Welcome/.test(n.title)));
  assert.ok(COMM.officeNews(world, 'c5').every((n) => !n.conference || n.conference === 'c5'));
  // Regular-season weeks with nothing urgent start every office ready.
  let step,
    n = 0;
  do {
    step = sim.simulateStep({ op: 'step', world, actions: [], humans: slots, idle: [] });
    world = step.world;
  } while (world.phase !== 'regular' && n++ < 10);
  for (let i = 0; i < 3; i++) {
    assert.ok(L.officeQuiet(world, 'c5') === step.resting.includes('conf:c5'));
    step = sim.simulateStep({ op: 'step', world, actions: [], humans: slots, idle: [] });
    world = step.world;
  }
  const o = world.conferences.find((c) => c.id === 'c5').office;
  assert.ok(o.away && o.away.steps.length >= 1, 'quiet steps are kept for the recap');
  assert.match(o.away.steps[0], /Week/);
  // A week where the office made its own choice is not a quiet one.
  const before = o.away.steps.length,
    acted = sim.simulateStep({
      op: 'step',
      world,
      actions: [{ school: 'conf:c5', action: { type: 'commVotes', area: 'treasury', vote: true } }],
      humans: slots,
      idle: [],
    }).world,
    after = acted.conferences.find((c) => c.id === 'c5').office;
  assert.equal(after.away?.shown ? before : (after.away?.steps.length ?? 0), before);
  E.validateWorld(world);
});

test('commissioner leagues: lobbying a proposal made in the same step survives the replay', () => {
  const sim = require('../' + dir + '/league-sim.js'),
    L = require('../' + dir + '/league.js'),
    slots = ['conf:c0', 'conf:c5'];
  let { world } = sim.simulateStep({
    op: 'start',
    leagueId: 'lg-lobby',
    name: 'Lobby league',
    host: slots[0],
    humans: slots,
  });
  // c5 previews its proposal and lobby on its own view, after c0 has queued something else.
  const view = L.memberView(world, 'conf:c5'),
    proposed = L.viewAct(view, { type: 'commPropose', topic: 'playoffSize', value: 16 }),
    p = proposed.committee.proposals[0],
    target = proposed.conferences.find(
      (c) => c.id !== 'c5' && c.office === undefined && c.tier === 'power',
    ),
    lobby = { type: 'commCommitteeLobby', id: p.id, conference: target.id };
  L.viewAct(proposed, lobby);
  const step = sim.simulateStep({
    op: 'step',
    world,
    actions: [
      { school: 'conf:c0', action: { type: 'commVotes', area: 'treasury', vote: true } },
      { school: 'conf:c5', action: { type: 'commPropose', topic: 'playoffSize', value: 16 } },
      { school: 'conf:c5', action: lobby },
    ],
    humans: slots,
    idle: [],
  });
  assert.deepEqual(step.skipped, []);
  const kept = step.world.committee.proposals.find((x) => x.id === p.id);
  assert.ok(kept && kept.lobbied.includes(target.id));
});

test('commissioner leagues: a vote on a withdrawn proposal never lands on its replacement', () => {
  const sim = require('../' + dir + '/league-sim.js'),
    slots = ['conf:c0', 'conf:c5'],
    step = (world, actions) =>
      sim.simulateStep({ op: 'step', world, actions, humans: slots, idle: [] });
  let { world } = sim.simulateStep({
    op: 'start',
    leagueId: 'lg-withdraw',
    name: 'Withdraw league',
    host: slots[0],
    humans: slots,
  });
  world = step(world, [
    {
      school: 'conf:c0',
      action: { type: 'commPropose', topic: 'bidRule', value: 'all-champions' },
    },
  ]).world;
  const first = world.committee.proposals[0];
  // c0 swaps its proposal for different terms while c5's yes vote on the first one is queued.
  const next = step(world, [
    { school: 'conf:c0', action: { type: 'commWithdrawProposal', id: first.id } },
    {
      school: 'conf:c0',
      action: { type: 'commPropose', topic: 'bidRule', value: 'power-plus-one' },
    },
    { school: 'conf:c5', action: { type: 'commCommitteeVote', id: first.id, yes: true } },
  ]);
  const open = next.world.committee.proposals.filter((p) => !p.result);
  assert.equal(open.length, 1);
  assert.equal(open[0].value, 'power-plus-one');
  assert.notEqual(open[0].id, first.id);
  assert.equal(open[0].stances?.c5, undefined);
  assert.deepEqual(
    next.skipped.map((x) => x.type),
    ['commCommitteeVote'],
  );
});

test('a recruiting grant charges only what reaches the player budget', () => {
  let w = fresh();
  const c = () => office(w),
    name = c().teams[0],
    s = () => E.schoolOf(w, name),
    cap = E.shareRoom(w, name);
  // Capped: nothing fits, so nothing is charged.
  s().nil = cap;
  const start = c().treasury,
    cash = s().cash;
  assert.throws(
    () => E.act(w, { type: 'commGrant', school: name, kind: 'recruiting', amount: 1000000 }),
    /cap/,
  );
  assert.equal(c().treasury, start);
  // Partial room: the charge is what is credited.
  s().nil = cap - 1900000;
  w = E.act(w, { type: 'commGrant', school: name, kind: 'recruiting', amount: 5000000 });
  assert.equal(s().nil, cap);
  assert.equal(c().treasury, start - 1900000);
  assert.equal(s().cash, cash);
  assert.equal(c().office.support[0].amount, 1900000);
});

test('treasury ledger: every dated entry in order, reconciling opening balance to the treasury', () => {
  let w = fresh();
  const c = () => office(w);
  w = handOver(w, 'treasury');
  const before = c().treasury;
  w = E.act(w, { type: 'commGrant', school: c().teams[1], kind: 'facilities', amount: 1000000 });
  const l = O.ledger(c(), w.year);
  assert.ok(l.rows.some((r) => /Grant to/.test(r.label) && r.amount === -1000000));
  assert.ok(l.rows.some((r) => r.label === 'Starting fund'));
  assert.equal(c().treasury, before - 1000000);
  // the ledger reconciles: opening plus every entry is the treasury, line by line
  assert.equal(l.closing, c().treasury);
  assert.equal(l.opening + l.rows.reduce((n, r) => n + r.amount, 0), l.closing);
  assert.equal(l.rows.at(-1).balance, l.closing);
  if (w.calendar)
    assert.ok(
      l.rows.every((r) => Number.isInteger(r.at)),
      'every entry is dated',
    );
  // a whole season later the last season's ledger still closes on the balance this one opens on
  const end = structuredClone(seasonEnd),
    o = office(end);
  assert.equal(O.ledger(o, end.year - 1).closing, O.ledger(o, end.year).opening);
});

test('the title game host change is in the decision history', () => {
  let w = fresh();
  w = E.act(w, { type: 'commTitle', format: office(w).office.title, site: 'host' });
  assert.match(office(w).office.ballots[0].title, /higher seed hosts \(host change\)/);
});

test('odd-sized conferences still give every member the conference game target', () => {
  for (const seed of ['odd1', 'odd2']) {
    const w = newWorld({ name: 'x', user: 'Coral Gables', seed });
    const target = 8;
    for (const conf of w.conferences) {
      if (/independen/i.test(conf.name) || conf.teams.length < 3) continue;
      const n = {};
      for (const g of w.season.games)
        if (conf.teams.includes(g.home) && conf.teams.includes(g.away))
          for (const t of [g.home, g.away]) n[t] = (n[t] || 0) + 1;
      const k = Math.min(target, conf.teams.length - 1),
        counts = conf.teams.map((t) => n[t] || 0);
      assert.ok(
        counts.filter((x) => x === k).length >= conf.teams.length - 1,
        conf.name + ' (' + conf.teams.length + '): ' + counts.join(','),
      );
    }
  }
});

test('commissioner leagues: a member vote previewed on your screen comes out the same when the step runs', () => {
  const sim = require('../' + dir + '/league-sim.js'),
    L = require('../' + dir + '/league.js'),
    slots = ['conf:c0', 'conf:c5'];
  const { world } = sim.simulateStep({
    op: 'start',
    leagueId: 'lg-ballots',
    name: 'Ballot league',
    host: slots[0],
    humans: slots,
  });
  const c5 = world.conferences.find((c) => c.id === 'c5');
  c5.treasury = 50000000;
  const mine = [{ type: 'commVotes', area: 'treasury', vote: true }].concat(
    // Grants big enough to split the members, so the vote turns on each member's draw.
    c5.teams.slice(0, 3).map((school, i) => ({
      type: 'commGrant',
      school,
      kind: ['facilities', 'recruiting', 'operations'][i],
      amount: 6000000,
    })),
  );
  // c5 sees each vote on its own screen before submitting.
  let view = L.memberView(world, 'conf:c5');
  for (const a of mine) view = L.viewAct(view, a);
  const shown = view.conferences.find((c) => c.id === 'c5').office.ballots;
  // When the step runs, another member's choices go in first.
  const step = sim.simulateStep({
    op: 'step',
    world,
    actions: [
      { school: 'conf:c0', action: { type: 'commVotes', area: 'treasury', vote: true } },
      { school: 'conf:c0', action: { type: 'commVotes', area: 'tv', vote: true } },
      ...mine.map((action) => ({ school: 'conf:c5', action })),
    ],
    humans: slots,
    idle: [],
  });
  assert.deepEqual(step.skipped, []);
  const ran = step.world.conferences.find((c) => c.id === 'c5').office.ballots;
  const votes = (list) => list.map((b) => ({ title: b.title, yes: b.yes, passed: b.passed }));
  // three grant votes, after the office's own decision to put treasury choices to a vote
  assert.equal(shown.filter((b) => b.vote).length, 3);
  assert.equal(shown.length, 4);
  assert.ok(!shown.at(-1).vote && !shown.at(-1).area, 'the who-decides change is recorded too');
  assert.ok(
    shown.some((b) => b.no.length),
    'the members split',
  );
  assert.deepEqual(votes(ran.slice(0, shown.length)), votes(shown));
});

test('the FCS playoff field takes the size the FCS conferences voted for', () => {
  const probe = newWorld({
      name: 'probe',
      user: 'Coral Gables',
      seed: 'committee-fcs',
      fcs: true,
    }),
    fcsId = probe.conferences.find((c) => c.tier === 'fcs' && c.teams.length >= 4).id,
    start = newWorld({
      name: 'FCS field',
      user: 'Coral Gables',
      seed: 'fcs-field',
      fcs: true,
      commissioner: fcsId,
    });
  for (const size of [12, 16, 24]) {
    const w = structuredClone(start);
    w.settings.fcsPlayoffSize = size;
    const { seeds, automatic } = FCSM.selectField(w);
    assert.equal(seeds.length, size, size + '-team field');
    assert.equal(new Set(seeds).size, size);
    assert.ok(automatic.every((t) => seeds.includes(t)));
    w.fcs.field = [];
    FCSM.openPlayoff(w);
    assert.equal(w.fcs.field.length, size);
  }
});

test('an FCS office counts its members in the FCS playoff and its automatic bid', () => {
  const probe = newWorld({ name: 'FCS', user: 'Coral Gables', seed: 'fcs-office', fcs: true }),
    big = probe.conferences.find((c) => c.name === 'Big Country');
  const w = newWorld({
      name: 'FCS office',
      user: 'Coral Gables',
      seed: 'fcs-office',
      fcs: true,
      commissioner: big.id,
    }),
    c = office(w),
    members = c.teams.slice(0, 3);
  w.fcs.field = [...members, ...w.conferences.find((x) => x.tier === 'fcs' && x !== c).teams];
  assert.deepEqual(COMM.playoffMembers(w, c), members);
  assert.match(COMM.postseasonLine(w), / 3 playoff teams \(/);
  assert.doesNotMatch(COMM.postseasonLine(w), /bowl/);
  assert.match(COMM.bidLineFor(w, c), /automatic FCS playoff bid/);
  assert.doesNotMatch(COMM.bidLineFor(w, c), /no automatic/i);
});

test('conference health grades fairly against the same level', () => {
  const O = require('../' + dir + '/office.js'),
    power = base.conferences.filter((c) => c.tier === 'power' && c.teams.length),
    perSchool = (c) => (c.tv?.annual ?? 0) / c.teams.length,
    richest = power.reduce((a, b) => (perSchool(b) > perSchool(a) ? b : a)),
    scores = power.map((c) => O.health(base, c));
  // a power conference at the start is a sound league: no starting grade below a C+
  for (const h of scores) assert.ok(h.score >= 70, 'health ' + h.score);
  // the biggest TV pool per school is the best-paid league
  assert.equal(O.health(base, richest).parts.money, Math.max(...scores.map((h) => h.parts.money)));
  assert.ok(O.health(base, richest).parts.money >= 80);
});

test('every league rule is set at setup and goes before the committee in its sport', () => {
  const LR = require('../' + dir + '/league-rules.js');
  for (const key of LR.RULE_KEYS) {
    const value = LR.RULES[key].options.find((v) => v !== LR.RULES[key].default);
    const w = newWorld({
      name: 'Rules',
      user: 'Alabama',
      seed: 'rules-' + key,
      sports: ['football', 'mbb'],
      [key]: value,
    });
    assert.equal(LR.ruleValue(w.settings, key), value, key);
    assert.equal(E.validateWorld(w), true, key);
  }
  const w = newWorld({
      name: 'Both',
      user: 'Alabama',
      seed: 'rules-committee',
      commissioner: 'c1',
      sports: ['football', 'mbb'],
    }),
    topics = CM.topicsFor(
      w,
      w.conferences.find((c) => c.id === 'c1'),
    );
  for (const key of LR.VOTE_KEYS.filter((k) => k !== 'fcsPlayoffSize'))
    assert.ok(topics.includes(key), key);
  // realignment is the commissioner's setting, never a committee vote
  assert.ok(!topics.includes('realignment'));
  assert.throws(() => E.act(w, { type: 'commPropose', topic: 'realignment', value: 'off' }));
  // conference games and championships belong to each conference, never the whole league
  for (const k of ['conferenceGames', 'titleGames', 'hoopsConfTourneys'])
    assert.ok(!(k in LR.RULES), k);
  // a basketball conference's game count goes to its own members, like football's
  const h = HOA.linkedConference(w, w.hoops.mbb),
    games = h.games === 18 ? 20 : 18,
    t = O.tally(w, { type: 'hoopsConference', sport: 'mbb', games });
  assert.equal(t.area, 'games');
  assert.equal(t.yes.length + t.no.length, h.teams.length);
  const after = E.act(w, { type: 'hoopsConference', sport: 'mbb', games }),
    ballot = O.managedOffice(after).office.ballots[0];
  assert.equal(ballot.area, 'games');
  assert.match(ballot.title, /basketball conference games/);
  assert.equal(HOA.linkedConference(after, after.hoops.mbb).games, ballot.passed ? games : h.games);
  // a basketball rule seats the basketball conferences and passes after the basketball season
  let v = E.act(w, { type: 'commPropose', topic: 'hoopsTransferLimit', value: 5 });
  const p = CM.openProposals(v)[0];
  assert.ok(Object.keys(CM.tally(v, p).votes).some((id) => id.startsWith('h:')));
  CM.settleCommittee(v);
  assert.equal(p.result, undefined, 'football settles football rules only');
  CM.settleHoopsCommittee(v);
  assert.equal(LR.ruleValue(v.settings, 'hoopsTransferLimit'), p.result.passed ? 5 : 0);
});

test('looking at conference ballots never writes them: a commissioner save stays valid', () => {
  const w = fresh(),
    CV = require('../' + dir + '/conference-votes.js');
  // the season rollover asks every human conference whether its members voted a TV deal
  for (const c of w.conferences) CV.passedDeal(w, c);
  CV.openBallots(w);
  assert.equal(w.conferenceBallots, undefined);
  E.validateWorld(w);
  assert.throws(() => CV.bring(w, office(w), { kind: 'tv', years: 5, partner: 'cable' }));
});

test('TV offers hold between visits: only a new season, members or schedule reprice them', () => {
  let w = fresh();
  const offers = (w) => E.mediaProposals(w, office(w)).map((p) => p.annual),
    first = offers(w);
  w = E.act(w, { type: 'advance' });
  w = E.act(w, { type: 'advance' });
  assert.ok(
    w.season.games.some((g) => g.winner),
    'games were played between visits',
  );
  assert.deepEqual(offers(w), first);
  // a new season is a real event: the networks price the package again
  const TV = require('../' + dir + '/media.js'),
    next = structuredClone(w);
  next.year++;
  assert.equal(TV.marketValue(next, office(next)), TV.packageValue(next, office(next)));
  assert.equal(TV.marketValue(w, office(w)), office(w).quote.value);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

test('the Members table follows the sport switch: basketball shows basketball records and strength', () => {
  // the maintainer, Nov 11: the Members table showed football records with the Basketball switch on.
  const HV = require('../' + dir + '/hoops/view.js'),
    w = newWorld({
      name: 'Both sports office',
      user: 'Coral Gables',
      seed: 'comm4',
      commissioner: 'c5',
      sports: ['football', 'mbb'],
    }),
    s = w.hoops.mbb,
    hoops = COMM.memberTable(w, 'mbb'),
    football = COMM.memberTable(w, 'football');
  assert.equal(hoops.length, football.length);
  for (const r of hoops) {
    assert.equal(r.plays, !!s.programs[r.name]);
    if (r.plays) assert.equal(r.power, HV.abilityScale(HV.teamAbility(s, r.name)));
  }
  assert.ok(
    hoops.some((r) => r.plays && r.power !== football.find((f) => f.name === r.name).power),
    'strength is the sport’s own',
  );
});

test('a committee vote is weighted by strength and money, and its moment shows every weight', () => {
  const CM = require('../' + dir + '/committee.js'),
    M = require('../' + dir + '/moments.js');
  let w = fresh();
  // one weight in both sports: strength and media money, the shares summing to 100
  for (const topic of ['playoffSize', 'hoopsFieldSize']) {
    const seats = CM.seats(w, topic);
    if (!seats.length) continue;
    assert.equal(Math.round(seats.reduce((n, s) => n + s.share, 0) * 10), 1000, topic);
    for (const a of seats)
      for (const b of seats)
        if (a.strength > b.strength && a.pool > b.pool) assert.ok(a.share >= b.share, topic);
  }
  // a seat weighs the same in every vote of its committee: an FBS-only rule carries each FBS
  // seat at the share the Committee Weights table shows, not one scaled up among fewer seats
  const table = Object.fromEntries(CM.seats(w, 'playoffSize').map((s) => [s.id, s.share]));
  for (const [id, share] of Object.entries(CM.weights(w, 'playoffSize')))
    assert.equal(share, table[id], id);
  assert.ok(Object.keys(CM.weights(w, 'playoffSize')).length < Object.keys(table).length || !w.fcs);
  w = E.act(w, { type: 'commPropose', topic: 'bidRule', value: 'all-champions' });
  const before = structuredClone(w),
    id = w.committee.proposals[0].id;
  w = E.act(w, { type: 'commCallVote', id });
  const p = w.committee.proposals.find((x) => x.id === id),
    [m] = M.committeeMoments(before, w);
  // the result keeps the shares it was cast with, and the moment lists each side heaviest first
  assert.deepEqual(p.result.shares, CM.weights(w, 'bidRule'));
  for (const side of [m.vote.yes, m.vote.no]) {
    const shares = side.map((n) => m.vote.committee.shares[n]);
    assert.ok(shares.every((s) => typeof s === 'number'));
    assert.deepEqual(
      shares,
      [...shares].sort((a, b) => b - a),
    );
  }
  const sum = (side) => side.reduce((n, x) => n + m.vote.committee.shares[x], 0);
  assert.equal(Math.round(sum(m.vote.yes) * 10), Math.round(m.vote.committee.yes * 10));
});

test('the office agenda opens each item in its sport, and a finished football postseason leaves it', () => {
  let w = fresh(),
    steps = 0;
  while (w.phase !== 'playoff' && steps++ < 60) w = E.act(w, { type: 'advance' });
  assert.equal(w.phase, 'playoff');
  for (const i of COMM.agenda(w)) if (i.go === 'world') assert.ok(i.sport, i.id);
  const PS = require('../' + dir + '/postseason.js'),
    open = (PS.postseasonOf(w)?.bowls || []).some((g) => !g.winner) || !E.bracket(w).champion;
  if (open) assert.equal(COMM.agenda(w).find((i) => i.id === 'postseason')?.sport, 'football');
  E.playBowls(w);
  while (E.playPlayoffRound(w));
  assert.equal(w.phase, 'playoff');
  assert.ok(!COMM.agenda(w).some((i) => i.id === 'postseason'), 'nothing left to play');
});

test('the committee publishes the ballot points that set its order', () => {
  const PS = require('../' + dir + '/postseason.js'),
    polls = PS.rankingsOf(seasonEnd).committee;
  assert.ok(polls.length > 0);
  for (const p of polls) {
    for (let i = 1; i < p.points.length; i++)
      assert.ok(p.points[i - 1] >= p.points[i], p.label + ' ranks by its points');
    assert.ok(p.points[0] > 0);
    assert.ok(p.first.reduce((n, x) => n + x, 0) > 0, p.label + ' names first-place ballots');
  }
});

test('an application is approved with a make-whole, held back like an invitation’s', () => {
  let w = structuredClone(seasonEnd);
  w = handOver(w, 'membership');
  const c = () => office(w),
    app = w.membership.responses.find(
      (r) => r.year === w.year && r.to === c().id && r.status === 'applied',
    );
  assert.ok(app);
  const owed = O.coverOwed(w, c(), app.school, 2);
  c().treasury = 1e9;
  w = E.act(w, { type: 'commApplication', id: app.id, approve: true, cover: 2 });
  const promise = c().office.bonuses.find((b) => b.school === app.school);
  assert.equal(promise.cover, 2);
  assert.deepEqual(promise.covered, owed);
});
