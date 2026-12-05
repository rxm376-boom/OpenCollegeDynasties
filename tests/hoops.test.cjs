// Basketball: a season measured against the real data,
// dynasties with and without football, coach actions, save checks, commissioner rules and
// basketball-only online leagues.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const CAL = require('../' + out + '/calendar.js');
const L = require('../' + out + '/league.js');
const SIM = require('../' + out + '/league-sim.js');
const SE = require('../' + out + '/hoops/season.js');
const D = require('../' + out + '/hoops/data.js');
const V = require('../' + out + '/hoops/view.js');

/** Least-squares team ratings and home edge from regular-season margins. */
function fit(games, teams) {
  const G = games.filter((g) => 'cne'.includes(g.k) && g.hs !== undefined),
    r = new Map(teams.map((t) => [t, 0]));
  let hca = 3;
  for (let it = 0; it < 80; it++) {
    const sum = new Map(teams.map((t) => [t, 0])),
      cnt = new Map(teams.map((t) => [t, 0]));
    let hs = 0,
      hn = 0;
    for (const g of G) {
      const m = g.hs - g.as,
        h = g.n ? 0 : hca;
      sum.set(g.h, sum.get(g.h) + m - h + r.get(g.a));
      cnt.set(g.h, cnt.get(g.h) + 1);
      sum.set(g.a, sum.get(g.a) - m + h + r.get(g.h));
      cnt.set(g.a, cnt.get(g.a) + 1);
      if (!g.n) {
        hs += m - (r.get(g.h) - r.get(g.a));
        hn++;
      }
    }
    for (const t of teams) r.set(t, sum.get(t) / Math.max(1, cnt.get(t)));
    const mean = [...r.values()].reduce((a, b) => a + b, 0) / teams.length;
    for (const t of teams) r.set(t, r.get(t) - mean);
    hca = hs / hn;
  }
  let rs = 0;
  for (const g of G) rs += (g.hs - g.as - (r.get(g.h) - r.get(g.a) + (g.n ? 0 : hca))) ** 2;
  return {
    sd: Math.sqrt([...r.values()].reduce((a, b) => a + b * b, 0) / teams.length),
    resid: Math.sqrt(rs / G.length),
    hca,
    ppg: G.reduce((a, g) => a + g.hs + g.as, 0) / G.length / 2,
  };
}
function season(sport) {
  const s = SE.createSport(sport, 'test-' + sport, 2026, 0),
    ctx = {
      s,
      h: { user: 'Durham', schools: [] },
      seed: 'test-' + sport,
      human: () => false,
      delegate: false,
      budget: () => false,
    };
  for (;;) {
    const ev = SE.currentEvent(s);
    SE.runEvent(ctx);
    if (ev.key === 'awards') break;
  }
  return { s, ctx };
}
const runs = {};
const played = (sport) => (runs[sport] ??= season(sport));

test('the National Tournament takes every size a league can choose', () => {
  const { s } = played('mbb'),
    PO = require('../' + out + '/hoops/postseason.js'),
    RK = require('../' + out + '/hoops/rankings.js'),
    res = RK.resumes(s, SE.calibOf(s).hca, (t) => s.prior?.[t] ?? 0),
    confOf = new Map(s.conferences.flatMap((c) => c.teams.map((t) => [t, c.id]))),
    autos = PO.automaticBids(s.conferences, s.post.champions);
  for (const size of PO.FIELD_SIZES) {
    const { field } = PO.selectField(autos, res, confOf, size),
      b = PO.ncaaBracket(field),
      playIns = b.games.filter((g) => g.round === 0);
    assert.equal(field.length, size);
    assert.equal(new Set(field.map((f) => f.t)).size, size);
    assert.equal(playIns.length, size - 64);
    // every first-round slot holds a team or waits on one play-in game
    for (const g of b.games.filter((x) => x.round === 1))
      for (const side of ['a', 'b'])
        assert.ok(
          !!g[side] !== playIns.some((p) => p.next === g.id && p.slot === side),
          size + ' ' + g.id + side,
        );
    // every automatic qualifier is in, and each region keeps sixteen seed lines
    for (const t of Object.values(autos)) assert.ok(field.some((f) => f.t === t));
    for (let r = 0; r < 4; r++)
      assert.equal(new Set(field.filter((f) => f.region === r).map((f) => f.seed)).size, 16);
    assert.equal(PO.roundNames(field)[0], 'Opening round');
  }
});

test('a season lands on its measured numbers', () => {
  const sport = 'mbb';
  const { s } = played(sport),
    real = D.facts(sport).calib,
    teams = s.conferences.flatMap((c) => c.teams),
    f = fit(s.games, teams);
  assert.equal(teams.length, 365);
  assert.ok(Math.abs(f.ppg - real.ppg) < real.ppg * 0.04, `ppg ${f.ppg} vs ${real.ppg}`);
  assert.ok(Math.abs(f.sd - real.ratingSd) < real.ratingSd * 0.2, `sd ${f.sd} vs ${real.ratingSd}`);
  assert.ok(Math.abs(f.resid - real.marginSd) < 1.5, `resid ${f.resid} vs ${real.marginSd}`);
  assert.ok(Math.abs(f.hca - real.hca) < 1.5, `hca ${f.hca} vs ${real.hca}`);
  // and the game inside the scores: every real rate over every player's season
  const { rates, nearReal } = require('./hoops-real.cjs'),
    RC = require('../' + out + '/hoops/recruiting.js');
  nearReal(
    rates(
      [...RC.rosterOf(s).values()].flatMap((list) => list.map((p) => p.st)),
      s.games.filter((g) => g.hs !== undefined).length * 2,
    ),
    real,
    ['poss', 'ppg', 's3', 'p3', 'p2', 'ftr', 'ft', 'tov', 'orb', 'ast', 'stl', 'blk', 'pf'],
    0.06,
  );
  // and the box scores' leaders: point guards set up most of the assists, and the country's best
  // rebounders and passers land where real ones do
  {
    const T = require('../' + out + '/hoops/types.js'),
      men = [...RC.rosterOf(s).values()].flat().filter((p) => p.st[T.GP] >= 20),
      per = (p, k) => p.st[k] / p.st[T.GP],
      top = (f) => Math.max(...men.map(f)),
      perMinute = (pos, k) => {
        const list = men.filter((p) => p.pos === pos);
        return list.reduce((n, p) => n + p.st[k], 0) / list.reduce((n, p) => n + p.st[T.MIN], 0);
      };
    assert.ok(perMinute('PG', T.AST) > 2.5 * perMinute('C', T.AST), 'point guards pass');
    const boards = top((p) => per(p, T.ORB) + per(p, T.DRB)),
      assists = top((p) => per(p, T.AST));
    assert.ok(boards > 10 && boards < 17, `the top rebounder's ${boards.toFixed(1)} a game`);
    assert.ok(assists > 5.5 && assists < 10, `the top passer's ${assists.toFixed(1)} a game`);
  }
  // National Tournament: 68 teams, four regions, Opening Round, one champion
  const b = s.post.ncaa;
  // every box score's minutes add up to five on the floor for the whole game
  const T = require('../' + out + '/hoops/types.js');
  for (const box of s.boxes) {
    const length = 40 + 5 * (s.games[box.game].ot || 0);
    for (const side of [box.home, box.away])
      assert.equal(
        side.reduce((n, l) => n + l.s[T.MIN], 0),
        5 * length,
        box.id,
      );
  }
  // the season is in the books as soon as its champion and awards are, not at departures
  assert.equal(s.history.length, 1);
  assert.equal(s.history[0].champion, b.champion);
  assert.equal(s.post.field.length, 68);
  assert.equal(new Set(s.post.field.map((x) => x.region)).size, 4);
  assert.equal(b.games.filter((g) => g.round === 0).length, 4);
  assert.ok(b.champion && b.seeds[b.champion] <= 16);
  assert.equal(s.post.nit, undefined, 'no second-tier tournament');
  // every conference crowned a tournament champion who got the automatic bid
  for (const c of s.conferences) {
    const champ = s.post.champions[c.id];
    assert.ok(champ && s.post.field.some((x) => x.t === champ), c.name);
  }
  // two halves, then any overtimes
  assert.ok(
    s.boxes
      .filter((x) => x.periods[0].length)
      .every((x) => x.periods[0].length === 2 + (s.games[x.game].ot || 0)),
  );
  assert.ok(s.awards.some((a) => a.id === 'poy'));
});

test('basketball carries its own calibration and recruiting data', () => {
  const f = D.facts('mbb');
  assert.equal(Object.keys(f.teams).length, 365);
  // 247 composite: the top prospect rates higher than the 100th, and five-stars exist
  assert.ok(f.recruiting.curve[0] > f.recruiting.curve[99]);
  assert.ok(f.recruiting.stars['5'] > 0);
});

test('the offseason moves classes, fills rosters and signs recruits', () => {
  const { s, ctx } = played('mbb'),
    before = new Map(s.players.map((p) => [p.id, p.year])),
    inField = new Set(s.post.field.map((f) => f.t)),
    bids = new Map(s.conferences.map((c) => [c.id, c.teams.filter((t) => inField.has(t)).length]));
  for (;;) {
    const ev = SE.currentEvent(s);
    SE.runEvent(ctx);
    if (ev.key === 'rollover') break;
  }
  // each conference's NCAA bids are kept with the members it had that season, so a school that
  // joins later doesn't change last year's count
  for (const [id, n] of bids) assert.equal(s.history[0].confChamps[id].bids, n, id);
  assert.equal(s.year, 2027);
  const moved = s.players.filter((p) => before.has(p.id));
  assert.ok(moved.every((p) => p.year === before.get(p.id) + 1 || p.red || p.rs));
  const rosters = new Map();
  for (const p of s.players) rosters.set(p.school, (rosters.get(p.school) || 0) + 1);
  assert.ok(
    [...rosters.values()].every((n) => n >= 12 && n <= 15),
    'rosters 12–15',
  );
  assert.ok(
    s.players.some((p) => p.year === 0 && p.rating),
    'freshmen signed',
  );
  assert.equal(s.history.length, 1);
});

test('basketball without football: any D-I school, its own year, deadlines and actions', () => {
  assert.throws(
    () =>
      newWorld({
        name: 'X',
        user: 'Coral Gables',
        hoopsSchool: 'Spokane',
        seed: 'x',
        sports: ['football', 'mbb'],
      }),
    /football school/,
  );
  let w = newWorld({
    name: 'Zags',
    user: 'Washington',
    hoopsSchool: 'Spokane',
    seed: 'zags',
    sports: ['mbb'],
  });
  assert.equal(w.hoops.user, 'Spokane');
  assert.ok(w.hoops.mbb.programs['Spokane']);
  const s0 = w.hoops.mbb,
    roster = s0.players.filter((p) => p.school === 'Spokane');
  // rotation and style
  w = E.act(w, { type: 'hoopsRotation', sport: 'mbb', order: roster.slice(0, 8).map((p) => p.id) });
  assert.equal(w.hoops.mbb.programs['Spokane'].rotation.length, 8);
  assert.throws(() => E.act(w, { type: 'hoopsRotation', sport: 'mbb', order: ['nobody'] }));
  w = E.act(w, { type: 'hoopsStyle', sport: 'mbb', pace: 74, three: 1.1, defense: 'zone' });
  assert.equal(w.hoops.mbb.programs['Spokane'].style.defense, 'zone');
  assert.throws(() =>
    E.act(w, { type: 'hoopsStyle', sport: 'mbb', pace: 90, three: 1, defense: 'man' }),
  );
  assert.throws(
    () => E.act(w, { type: 'hoopsOffer', sport: 'football', id: 'x', amount: 1 }),
    /doesn’t play/,
  );
  // redshirt a deep bench player before games
  const bench = w.hoops.mbb.players
    .filter((p) => p.school === 'Spokane')
    .sort((a, b) => a.ovr - b.ovr)[0];
  w = E.act(w, { type: 'hoopsRedshirt', sport: 'mbb', id: bench.id });
  assert.ok(w.hoops.mbb.players.find((p) => p.id === bench.id).red);
  // advance to the first deadline (early signing) and offer
  let stops = 0;
  while (!CAL.deadlinesToday(w).includes('mbb') && stops++ < 80)
    w = E.act(w, { type: 'advance', until: 'event' });
  assert.ok(CAL.deadlinesToday(w).includes('mbb'), 'stops for early signing');
  const prospect = w.hoops.mbb.recruits.find((p) => p.status === 'open');
  w = E.act(w, { type: 'hoopsBoard', sport: 'mbb', id: prospect.id });
  w = E.act(w, { type: 'hoopsOffer', sport: 'mbb', id: prospect.id, amount: 40000 });
  assert.equal(
    w.hoops.mbb.recruits
      .find((p) => p.id === prospect.id)
      .offers.find((o) => o.school === 'Spokane').amount,
    40000,
  );
  assert.ok(w.hoops.mbb.boards['Spokane'].includes(prospect.id));
  w = E.act(w, { type: 'hoopsWithdraw', sport: 'mbb', id: prospect.id });
  w = E.act(w, { type: 'hoopsDelegate', sport: 'mbb' });
  E.validateWorld(w);
  // a whole year without football bumps the dynasty year
  while (w.calendar.year < 2027 && stops++ < 400) w = E.act(w, { type: 'advance', until: 'event' });
  assert.equal(w.calendar.year, 2027);
  assert.equal(w.year, 2027);
  const s = w.hoops.mbb;
  assert.equal(s.history.length, 1);
  assert.ok(s.history[0].champion);
  E.validateWorld(w);
});

test('save checks reject broken basketball state', () => {
  const w = newWorld({
    name: 'S',
    user: 'Durham',
    seed: 'schema',
    sports: ['football', 'mbb'],
  });
  E.validateWorld(w);
  const bad = structuredClone(w);
  bad.hoops.mbb.players[0].year = 9;
  assert.throws(() => E.validateWorld(bad));
  const noUser = structuredClone(w);
  noUser.hoops.user = 'Nowhere State';
  assert.throws(() => E.validateWorld(noUser));
});

test('commissioners set their conference’s basketball rules, not a program', () => {
  let w = newWorld({
    name: 'Office',
    user: 'Durham',
    seed: 'office',
    commissioner: 'c3',
    sports: ['football', 'mbb'],
  });
  const conf = w.conferences.find((c) => c.id === 'c3'),
    hc = w.hoops.mbb.conferences.find((c) => c.short === conf.name || c.name === conf.name);
  assert.ok(hc, 'basketball conference linked to ' + conf.name);
  const was = { games: hc.games, size: hc.format.size, site: hc.format.site };
  w = E.act(w, { type: 'hoopsConference', sport: 'mbb', games: 18, size: 8, site: 'campus' });
  // the rules go to the members first: the office records the ballot, and the change applies
  // only when it passes
  const office = w.conferences.find((c) => c.id === 'c3').office,
    vote = office.ballots[0],
    after = w.hoops.mbb.conferences.find((c) => c.id === hc.id);
  assert.ok(vote, 'the change went to a ballot');
  if (vote.passed) {
    assert.equal(after.games, 18);
    assert.deepEqual([after.format.size, after.format.site], [8, 'campus']);
  } else
    assert.deepEqual(
      { games: after.games, size: after.format.size, site: after.format.site },
      was,
      'a vote that fails changes nothing',
    );
  assert.throws(() => E.act(w, { type: 'hoopsConference', sport: 'mbb', games: 40 }));
  assert.throws(
    () => E.act(w, { type: 'hoopsStyle', sport: 'mbb', pace: 70, three: 1, defense: 'man' }),
    /Commissioners/,
  );
});

test('basketball-only leagues seat any D-I school and act for each member', () => {
  let { world } = SIM.simulateStep({
    op: 'start',
    leagueId: 'hoops-league',
    name: 'Hoops',
    host: 'Spokane',
    humans: ['Spokane', 'Durham', 'Nashville Hill'],
    sports: ['mbb'],
  });
  const humans = world.league.humans;
  assert.ok(humans.includes('Spokane') && humans.includes('Durham'));
  assert.equal(world.hoops.user, 'Spokane');
  assert.ok(E.schoolFact(world.user), 'football stand-in is an FBS school');
  const view = L.memberView(world, 'Durham');
  assert.equal(view.hoops.user, 'Durham');
  const roster = view.hoops.mbb.players.filter((p) => p.school === 'Durham');
  world = L.applyMemberAction(world, 'Durham', {
    type: 'hoopsRotation',
    sport: 'mbb',
    order: roster.slice(0, 6).map((p) => p.id),
  });
  assert.equal(world.hoops.mbb.programs['Durham'].rotation.length, 6);
  assert.equal(world.hoops.user, 'Spokane');
  assert.throws(() =>
    L.applyMemberAction(world, 'Kansas', { type: 'hoopsDelegate', sport: 'mbb' }),
  );
  // step to the first deadline; idle members get staff offers
  let stops = 0,
    step;
  while (!CAL.deadlinesToday(world).includes('mbb') && stops++ < 80) {
    step = SIM.simulateStep({ op: 'step', world, actions: [], humans, idle: [] });
    world = step.world;
  }
  assert.deepEqual(L.autopilotActions(world), [{ type: 'hoopsDelegate', sport: 'mbb' }]);
  assert.equal(step.kind, 'decisions', 'a basketball signing deadline gets the recruiting timer');
  world = SIM.simulateStep({ op: 'step', world, actions: [], humans, idle: humans }).world;
  E.validateWorld(world);
  assert.ok(world.hoops.mbb.players.some((p) => p.school === 'Durham'));
  // football leagues still need FBS schools
  assert.throws(() =>
    SIM.simulateStep({
      op: 'start',
      leagueId: 'x',
      name: 'X',
      host: 'Coral Gables',
      humans: ['Coral Gables', 'Spokane'],
    }),
  );
});

test('a football TV deal in force at the start covers its basketball leagues too', () => {
  const FOL = require('../' + out + '/hoops/follow.js');
  const w = newWorld({
    name: 'Rights',
    user: 'Coral Gables',
    seed: 'rights',
    sports: ['football', 'mbb'],
  });
  let covered = 0;
  for (const fc of w.conferences.filter((c) => c.tv && c.tv.end > w.year)) {
    const h = FOL.leagueOf(w.hoops.mbb, fc);
    if (!h || h.football !== fc.id) continue;
    assert.ok(h.deal, fc.name + ' has its deal');
    // football's deal is in force before its end year; basketball's last season is the one before
    assert.equal(h.deal.through, fc.tv.end - 1);
    assert.ok(h.deal.bonus > 0 && h.deal.bonus < 1);
    covered++;
  }
  assert.ok(covered >= 8, 'football conferences with basketball leagues: ' + covered);
});

test('a newly signed TV bundle covers the same seasons in basketball as in football', () => {
  const HOA = require('../' + out + '/hoops/actions.js'),
    FOL = require('../' + out + '/hoops/follow.js'),
    PRO = require('../' + out + '/hoops/program.js');
  const w = newWorld({
    name: 'Bundle',
    user: 'Coral Gables',
    seed: 'bundle',
    sports: ['football', 'mbb'],
  });
  const fc = w.conferences.find((c) => c.tier === 'power');
  HOA.bundleRights(w, fc, 5);
  // a five-year football deal signed now runs while the year is before w.year + 5
  const sport = 'mbb';
  const s = w.hoops[sport],
    h = FOL.leagueOf(s, fc);
  assert.equal(h.deal.through, s.year + 4, sport);
  // TV windows pay the deal bonus in football's last covered season, not the one after
  assert.ok(PRO.tvValue(sport, h, s.year + 4) > PRO.tvValue(sport, { ...h, deal: undefined }));
  assert.equal(PRO.tvValue(sport, h, s.year + 5), PRO.tvValue(sport, { ...h, deal: undefined }));
});

/** Runs a world's basketball season up to Selection Day. */
function toSelection(w, sport) {
  const HI = require('../' + out + '/hoops/index.js'),
    ctx = HI.context(w, sport);
  while (SE.currentEvent(ctx.s).key !== 'selection') SE.runEvent(ctx);
  return () => SE.runEvent(HI.context(w, sport));
}

test('a commissioner’s Selection Day ballot moves bubble teams into the NCAA field', () => {
  const HOA = require('../' + out + '/hoops/actions.js');
  let w = newWorld({
    name: 'Committee',
    user: 'Durham',
    seed: 'committee',
    commissioner: 'c3',
    sports: ['football', 'mbb'],
  });
  toSelection(w, 'mbb');
  const s = w.hoops.mbb,
    own = new Set(HOA.linkedConference(w, s).teams),
    board = HOA.committeeBoard(s),
    { bubble } = V.projection(s),
    pick = bubble.firstOut.find((t) => !own.has(t));
  assert.ok(pick, 'a first-four-out team outside the conference');
  // the conference's own schools can sit at most five places above the computed order
  const mine = board.find((t, i) => own.has(t) && i >= 10);
  assert.throws(
    () =>
      E.act(w, {
        type: 'hoopsBallot',
        sport: 'mbb',
        teams: [mine, ...board.filter((t) => t !== mine)].slice(0, 50),
      }),
    /at most 5 places/,
  );
  w = E.act(w, {
    type: 'hoopsBallot',
    sport: 'mbb',
    teams: [pick, ...board.filter((t) => t !== pick)].slice(0, 50),
  });
  assert.equal(HOA.myBallot(w, w.hoops.mbb).teams[0], pick);
  toSelection(w, 'mbb')();
  const field = w.hoops.mbb.post.field;
  assert.equal(field.length, 68);
  assert.ok(
    field.some((f) => f.t === pick),
    pick + ' was first four out before the ballot and is in after it',
  );
  // the ballot closes once the field is set
  assert.throws(() => E.act(w, { type: 'hoopsBallot', sport: 'mbb', teams: board.slice(0, 50) }));
});

test('basketball committee seats file a weekly top 25 that makes the committee rankings', () => {
  const HOA = require('../' + out + '/hoops/actions.js'),
    COM = require('../' + out + '/hoops/committee.js'),
    HI = require('../' + out + '/hoops/index.js');
  let w = newWorld({
    name: 'Weekly',
    user: 'Durham',
    seed: 'weekly-committee',
    commissioner: 'c3',
    sports: ['football', 'mbb'],
  });
  const ctx = HI.context(w, 'mbb');
  // no ballot before conference play
  assert.ok(HOA.ballotBlocked(w, w.hoops.mbb), 'ballots wait for conference play');
  while (
    SE.currentEvent(ctx.s).key !== 'games' ||
    !COM.ballotOpen(ctx.s, SE.currentEvent(ctx.s).wk)
  )
    SE.runEvent(ctx);
  const s = w.hoops.mbb,
    wk = HOA.ballotWeek(s),
    own = new Set(HOA.linkedConference(w, s).teams),
    board = HOA.committeeBoard(s),
    pick = board.find((t, i) => i >= 15 && i < 25 && !own.has(t));
  assert.equal(s.committee.length, 0, 'the committee has not met yet');
  assert.ok(HOA.ballotDue(w, s), 'this week’s ballot is due');
  // a weekly ballot ranks 25 teams, not the Selection Day 50
  assert.throws(
    () => E.act(w, { type: 'hoopsBallot', sport: 'mbb', teams: board.slice(0, 50) }),
    /Rank 25/,
  );
  w = E.act(w, {
    type: 'hoopsBallot',
    sport: 'mbb',
    teams: [pick, ...board.filter((t) => t !== pick)].slice(0, 25),
  });
  assert.equal(HOA.myBallot(w, w.hoops.mbb).wk, wk);
  SE.runEvent(HI.context(w, 'mbb'));
  const after = w.hoops.mbb,
    poll = after.committee.at(-1);
  assert.equal(poll.wk, wk);
  assert.equal(poll.teams.length, 25);
  assert.ok(poll.teams.findIndex((e) => e.t === pick) >= 0, pick + ' is ranked by the committee');
  assert.ok(
    poll.teams.some((e) => e.first > 0),
    'first-place ballots are counted',
  );
  // next week the seat owes a new ballot
  assert.ok(HOA.ballotDue(w, after));
  assert.equal(HOA.myBallot(w, after), undefined);
});

test('athletic directors get a basketball ballot and committee voice from the school tree', () => {
  const HOA = require('../' + out + '/hoops/actions.js'),
    COM = require('../' + out + '/hoops/committee.js'),
    HI = require('../' + out + '/hoops/index.js');
  let w = newWorld({
    name: 'Seat',
    user: 'Durham',
    seed: 'seat',
    sports: ['football', 'mbb'],
  });
  toSelection(w, 'mbb');
  const s = w.hoops.mbb,
    board = HOA.committeeBoard(s);
  assert.equal(HOA.ballotVoter(w, s), undefined);
  assert.throws(
    () => E.act(w, { type: 'hoopsBallot', sport: 'mbb', teams: board.slice(0, 50) }),
    /Conference representative/,
  );
  const human = (t) => HI.isHoopsHuman(w, t);
  // the football tree's representative node counts for basketball too
  w.schools.find((x) => x.name === 'Durham').tree.nodes.push('conference-agenda', 'conference-rep');
  HI.linkTrees(w);
  assert.equal(HOA.ballotVoter(w, s), 'Durham');
  assert.ok(COM.seats(s, w.hoops, human).includes('Durham'), 'the representative has a seat');
  w = E.act(w, { type: 'hoopsBallot', sport: 'mbb', teams: board.slice(0, 50) });
  assert.equal(HOA.myBallot(w, w.hoops.mbb).by, 'Durham');
});

test('every school plays its conference’s full slate, odd-sized conferences included', () => {
  const sport = 'mbb';
  const s = SE.createSport(sport, 'slate-' + sport, 2026, 0);
  let odd = 0;
  for (const c of s.conferences) {
    if (c.teams.length % 2) odd++;
    const per = new Map(c.teams.map((t) => [t, 0]));
    for (const g of s.games.filter((g) => g.k === 'c' && per.has(g.h))) {
      per.set(g.h, per.get(g.h) + 1);
      per.set(g.a, per.get(g.a) + 1);
    }
    for (const [t, n] of per) assert.equal(n, c.games, sport + ' ' + c.name + ' ' + t);
  }
  assert.ok(odd > 0, 'some conferences have an odd count');
  // every regular-season game on any day, but never twice in a day, on back-to-back days or 3
  // times in a week; only the early-season events play on consecutive days, as real ones do
  const days = new Map();
  for (const g of s.games.filter((g) => 'cne'.includes(g.k)))
    for (const t of [g.h, g.a])
      days.set(t, [...(days.get(t) || []), { at: g.wk * 7 + g.d, e: g.k === 'e' }]);
  for (const [t, list] of days) {
    list.sort((a, b) => a.at - b.at);
    for (let i = 1; i < list.length; i++)
      assert.ok(
        list[i].at - list[i - 1].at >= 2 || (list[i].e && list[i - 1].e),
        sport + ' ' + t + ' rests between games',
      );
    const plain = list.filter((x) => !x.e);
    for (let i = 2; i < plain.length; i++)
      assert.ok(
        Math.floor(plain[i].at / 7) !== Math.floor(plain[i - 2].at / 7),
        sport + ' ' + t + ' plays at most twice a week',
      );
  }
  assert.ok(new Set(s.games.filter((g) => g.k === 'c').map((g) => g.d)).size > 2);
});

test('conference slates of any size fit: 1, 3, 9, 11, 13 and 17 schools', () => {
  const SC = require('../' + out + '/hoops/schedule.js');
  const sport = 'mbb';
  const all = SE.createSport(sport, 'sizes', 2026, 0).conferences.flatMap((c) => c.teams);
  let at = 0;
  const conferences = [1, 9, 11, 13, 17, 11, 9].map((n, i) => {
    const teams = all.slice(at, (at += n));
    return { id: 'x' + i, name: 'Size ' + n, teams, games: D.conferenceGames(sport, 'x' + i, n) };
  });
  // a three-school league that sets no conference games, and every other school
  conferences.push({
    id: 'small',
    name: 'Size 3',
    teams: all.slice(at, (at += 3)),
    games: 0,
  });
  conferences.push({ id: 'rest', name: 'Rest', teams: all.slice(at), games: 0 });
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const games = SC.buildSchedule({ sport, conferences, strength: () => 50, r, year: 2027 });
  for (const c of conferences.slice(0, 8)) {
    const per = new Map(c.teams.map((t) => [t, 0]));
    for (const g of games.filter((g) => g.k === 'c' && (per.has(g.h) || per.has(g.a)))) {
      assert.ok(per.has(g.a) && per.has(g.h), 'conference games stay in the conference');
      per.set(g.h, per.get(g.h) + 1);
      per.set(g.a, per.get(g.a) + 1);
    }
    for (const [t, n] of per) assert.equal(n, c.games, sport + ' ' + c.name + ' ' + t);
  }
  assert.equal(conferences[0].games, 0, 'a one-school conference plays no conference games');
  assert.equal(conferences[2].games, 20, 'eleven schools play everyone twice');
  // independents and a one-school conference still play a full season, rested
  for (const t of [...conferences[7].teams, ...conferences[0].teams]) {
    const days = games
      .filter((g) => g.h === t || g.a === t)
      .map((g) => g.wk * 7 + g.d)
      .sort((a, b) => a - b);
    assert.ok(days.length >= 28, sport + ' ' + t + ' plays ' + days.length);
    for (let i = 1; i < days.length; i++) assert.ok(days[i] > days[i - 1], t + ' once a day');
  }
});

test('the tournament size is a league rule set at setup and changed by a committee vote', () => {
  const LR = require('../' + out + '/league-rules.js');
  const CM = require('../' + out + '/committee.js');
  assert.throws(
    () =>
      newWorld({
        name: 'X',
        user: 'Alabama',
        seed: 'x',
        sports: ['football', 'mbb'],
        hoopsFieldSize: 70,
      }),
    /64, 68, 72 or 76/,
  );
  // an athletic director sets it in the rules offline
  let ad = newWorld({
    name: 'AD',
    user: 'Alabama',
    seed: 'size-ad',
    sports: ['football', 'mbb'],
  });
  assert.equal(ad.settings.hoopsFieldSize, undefined);
  ad = E.act(ad, { type: 'settings', hoopsFieldSize: 72 });
  assert.equal(ad.settings.hoopsFieldSize, 72);
  // with football, every football conference's office votes on it beside the playoff rules
  const fb = newWorld({
    name: 'Both',
    user: 'Alabama',
    seed: 'size-both',
    commissioner: 'c1',
    sports: ['football', 'mbb'],
  });
  assert.ok(
    CM.topicsFor(
      fb,
      fb.conferences.find((c) => c.id === 'c1'),
    ).includes('hoopsFieldSize'),
  );
  // a basketball-only office proposes; the basketball conferences vote after the tournament
  let w = newWorld({
    name: 'Office',
    user: 'Alabama',
    commissioner: 'c1',
    seed: 'size-office',
    sports: ['mbb'],
    hoopsFieldSize: 64,
  });
  assert.deepEqual(
    CM.topicsFor(
      w,
      w.conferences.find((c) => c.id === 'c1'),
    ),
    LR.VOTE_KEYS.filter((k) => LR.RULES[k].sport !== 'football'),
  );
  w = E.act(w, { type: 'commPropose', topic: 'hoopsFieldSize', value: 76 });
  const t = CM.tally(w, CM.openProposals(w)[0]);
  assert.equal(
    Object.keys(t.votes).length,
    w.hoops.mbb.conferences.filter((c) => c.teams.length >= 4).length,
  );
  let steps = 0;
  while (!w.hoops.mbb.history.length && steps++ < 800)
    w = E.act(w, { type: 'advance', until: 'event' });
  const seeded = Object.values(w.hoops.mbb.history[0].lines).filter((l) => l[4]).length;
  assert.equal(seeded, 64, 'this season was played at the old size');
  const p = w.committee.proposals.find((x) => x.topic === 'hoopsFieldSize');
  assert.ok(p.result, 'voted once the tournament is over');
  assert.equal(w.settings.hoopsFieldSize, p.result.passed ? 76 : 64);
  E.validateWorld(w);
});

test('basketball league rules: every champion in, transfer limits', () => {
  const s = SE.createSport('mbb', 'rules-mbb', 2026, 0),
    settings = {
      delegate: false,
      rules: { conferenceGames: 8, baseYear: 2026 },
      hoopsAutoBids: 'all',
      hoopsTransferLimit: 3,
      hoopsTransferRule: 'once',
    },
    ctx = {
      s,
      h: { user: 'Durham', schools: [] },
      seed: 'rules-mbb',
      human: () => false,
      delegate: false,
      budget: () => false,
      settings,
    };
  let moved;
  for (;;) {
    const ev = SE.currentEvent(s);
    // players who already transferred once stay put under the one-transfer rule
    if (ev.key === 'departures') {
      moved = new Set(s.players.filter((_, i) => i % 3 === 0).map((p) => p.id));
      for (const p of s.players) if (moved.has(p.id)) p.transfers = 1;
    }
    SE.runEvent(ctx);
    if (ev.key === 'selection') {
      assert.equal(
        s.post.field.filter((f) => f.auto).length,
        s.conferences.length,
        'every conference champion gets a bid',
      );
    }
    if (ev.key === 'departures')
      assert.ok(!s.transfers.some((x) => moved.has(x.player.id)), 'one transfer per career');
    if (ev.key === 'spring') break;
  }
  const signed = new Map();
  for (const p of s.players.filter((p) => p.transfer))
    signed.set(p.school, (signed.get(p.school) ?? 0) + 1);
  assert.ok(signed.size > 0);
  assert.ok(Math.max(...signed.values()) <= 3, 'no school signs more than three transfers');
});

test('basketball players fill out each offseason, more with strength and nutrition, and never lose ratings', () => {
  const run = (level) => {
    const s = SE.createSport('mbb', 'fill-out', 2026, 0),
      ctx = {
        s,
        h: { user: 'Durham', schools: [] },
        seed: 'fill-out',
        human: () => false,
        delegate: false,
        budget: () => false,
        facility: () => level,
      };
    let before;
    for (;;) {
      const ev = SE.currentEvent(s);
      if (ev.key === 'development')
        before = new Map(s.players.map((p) => [p.id, { wt: p.wt, ht: p.ht, ovr: p.ovr }]));
      SE.runEvent(ctx);
      if (ev.key === 'development') return { s, before };
    }
  };
  const plain = run(0),
    built = run(3);
  let gained = 0,
    extra = 0,
    taller = 0;
  for (const p of built.s.players) {
    const b = built.before.get(p.id),
      a = plain.s.players.find((x) => x.id === p.id);
    if (!b || !a) continue;
    assert.ok(p.ovr >= b.ovr - 0.5, 'no one gets worse: ' + p.name);
    assert.ok(a.ovr >= plain.before.get(p.id).ovr - 0.5, 'no one gets worse without the facility');
    assert.ok(p.wt >= b.wt, 'weight only goes up');
    assert.ok(p.ht - b.ht <= 1, 'an inch at most');
    gained += p.wt - b.wt;
    extra += p.wt - a.wt;
    taller += p.ht - b.ht;
  }
  assert.ok(gained > 0, 'players fill out');
  assert.ok(extra > 0, 'the facility adds muscle on top');
  assert.ok(taller < built.s.players.length * 0.2, 'growing an inch is rare: ' + taller);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
