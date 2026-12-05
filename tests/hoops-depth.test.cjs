// Basketball depth to match football: NCAA at-large selection by résumé, recruiting standing
// and promises, staff, history and records, commissioner conferences, the football-on school
// tree, nonconference scheduling, fans and tickets, awards, and the small sim fixes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const CAL = require('../' + out + '/calendar.js');
const SE = require('../' + out + '/hoops/season.js');
const RK = require('../' + out + '/hoops/rankings.js');
const PRO = require('../' + out + '/hoops/program.js');

/** A CPU-only season run to Selection Day. */
function toSelection(sport, seed) {
  const s = SE.createSport(sport, seed, 2026, 0),
    ctx = {
      s,
      h: { user: 'Durham', schools: [] },
      seed,
      human: () => false,
      delegate: false,
      budget: () => false,
    };
  while (!s.post?.field) SE.runEvent(ctx);
  return s;
}
/** Advance until a sport's event with this key is the current deadline. */
function toEvent(w, sport, key, limit = 300) {
  for (let i = 0; i < limit; i++) {
    if (CAL.deadlinesToday(w).includes(sport) && SE.currentEvent(w.hoops[sport]).key === key)
      return w;
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  throw Error('never reached ' + key);
}
const zags = (seed) =>
  newWorld({
    name: 'Zags',
    user: 'Washington',
    hoopsSchool: 'Spokane',
    seed,
    sports: ['mbb'],
  });

test('the committee picks at-large teams by résumé, not conference', () => {
  let mids = 0;
  for (const [sport, seed] of [
    ['mbb', 'depth-sel-1'],
    ['mbb', 'depth-sel-2'],
    ['mbb', 'depth-sel-3'],
  ]) {
    const s = toSelection(sport, seed),
      // the same home-court value the committee uses
      res = RK.resumes(s, SE.calibOf(s).hca, (t) => s.prior?.[t] ?? 0),
      autos = new Set(Object.values(s.post.champions)),
      inField = new Set(s.post.field.map((f) => f.t)),
      power = new Set(s.conferences.filter((c) => c.power).flatMap((c) => c.teams)),
      atLarge = s.post.field.filter((f) => !autos.has(f.t)).map((f) => res.get(f.t));
    assert.equal(s.post.field.length, 68);
    assert.deepEqual(
      [...res.values()].filter((x) => x.net <= 30 && !inField.has(x.t)).map((x) => x.t),
      [],
      'no NET top-30 team is left out',
    );
    assert.ok(
      atLarge.every((x) => x.w > x.l),
      'no at-large team has a losing record',
    );
    if (sport === 'mbb') {
      const mid = atLarge.filter((x) => !power.has(x.t)).length;
      // some seasons have no mid-major contender beyond the champions
      assert.ok(mid <= 8, `mid-major at-large bids: ${mid}`);
      mids += mid;
    }
  }
  assert.ok(mids >= 1, 'mid-majors earn at-large bids');
});

test('recruiting shows where you stand, takes promises and opens winter visits', () => {
  let w = toEvent(zags('depth-rec'), 'mbb', 'showcase');
  const RC = require('../' + out + '/hoops/recruiting.js'),
    mine = () => w.hoops.mbb.players.filter((p) => p.school === 'Spokane');
  // room for a fourth offer, so the promise limit (not the roster) is what stops it: the
  // generated roster's open spots vary with the seed
  while (RC.openSpots(w.hoops.mbb, 'Spokane', mine()) < 4) {
    const last = mine().sort((a, b) => a.ovr - b.ovr)[0];
    w.hoops.mbb.players = w.hoops.mbb.players.filter((p) => p !== last);
  }
  const s0 = w.hoops.mbb,
    targets = s0.recruits
      .filter((p) => p.status === 'open')
      .sort((a, b) => a.rank - b.rank)
      .slice(60, 63);
  w = E.act(w, {
    type: 'hoopsOffer',
    sport: 'mbb',
    id: targets[0].id,
    amount: 50000,
    promise: true,
  });
  for (const p of targets.slice(1))
    w = E.act(w, { type: 'hoopsOffer', sport: 'mbb', id: p.id, amount: 40000, promise: true });
  assert.throws(
    () =>
      E.act(w, {
        type: 'hoopsOffer',
        sport: 'mbb',
        id: s0.recruits.find((p) => p.status === 'open' && !targets.includes(p)).id,
        amount: 10000,
        promise: true,
      }),
    /starting role to 3/,
  );
  // a game week later, the staff report where each prospect stands
  // advancing to the next deadline passes game weeks now, so step a week at a time
  for (
    let i = 0;
    SE.currentEvent(w.hoops.mbb).key !== 'games' || w.hoops.mbb.polls.length < 2;
    i++
  ) {
    assert.ok(i < 20, 'a game week with polls comes');
    w = E.act(w, { type: 'advance' });
  }
  const r = w.hoops.mbb.recruits.find((p) => p.id === targets[0].id);
  if (r.status === 'open') {
    assert.ok(r.standing?.length, 'standing refreshed');
    assert.ok(
      r.standing.some((x) => x.school === 'Spokane'),
      'your own place is kept',
    );
    const total = r.standing.reduce((n, x) => n + x.pct, 0);
    assert.ok(total <= 101);
  }
  assert.ok(r.offers.find((o) => o.school === 'Spokane').promise, 'the promise rides on the offer');
  // the winter visit window comes between early and spring signing
  w = toEvent(w, 'mbb', 'winter');
  assert.equal(PRO.visitWindow(w.hoops.mbb), 'winter');
  const open = w.hoops.mbb.recruits.filter((p) => p.status === 'open').slice(0, 2);
  w = E.act(w, { type: 'hoopsVisits', sport: 'mbb', ids: open.map((p) => p.id) });
  w = E.act(w, { type: 'advance', until: 'event' });
  for (const p of open)
    assert.ok(w.hoops.mbb.recruits.find((x) => x.id === p.id).visited?.includes('Spokane'));
  E.validateWorld(w);
});

test('assistants, extensions and a coaching change, with careers that follow coaches', () => {
  let w = zags('depth-staff');
  const STF = require('../' + out + '/hoops/staff.js');
  const prog0 = w.hoops.mbb.programs['Spokane'],
    rec0 = prog0.coach.rec;
  const pool = STF.assistantPool(w.hoops.mbb, 'Spokane', 'rec');
  assert.equal(pool.length, 3);
  assert.ok(pool[2].rating > pool[0].rating && pool[2].salary > pool[0].salary);
  w = E.act(w, { type: 'hoopsAssistant', sport: 'mbb', role: 'rec', index: 2 });
  w = E.act(w, { type: 'hoopsAssistant', sport: 'mbb', role: 'dev', index: 0 });
  const prog = w.hoops.mbb.programs['Spokane'];
  assert.equal(prog.staff.rec.name, pool[2].name);
  assert.ok(STF.recBonus(prog) > 0, 'a good recruiting coordinator helps');
  assert.equal(prog.coach.rec, rec0, 'the head coach is unchanged');
  // support departments: an elite recruiting staff hosts more visits and costs more
  const payBefore = STF.staffPay(prog),
    visitsBefore = PRO.visitLimit(w.hoops.mbb, 'Spokane', w.hoops);
  w = E.act(w, { type: 'hoopsSupport', sport: 'mbb', department: 'recruiting', level: 3 });
  const supported = w.hoops.mbb.programs['Spokane'];
  assert.equal(supported.support.recruiting, 3);
  assert.ok(PRO.visitLimit(w.hoops.mbb, 'Spokane', w.hoops) > visitsBefore);
  assert.ok(STF.staffPay(supported) > payBefore);
  assert.throws(
    () => E.act(w, { type: 'hoopsSupport', sport: 'mbb', department: 'recruiting', level: 4 }),
    /lean to elite/,
  );
  const end = prog.coach.end,
    pay = prog.coach.salary;
  w = E.act(w, { type: 'hoopsExtend', sport: 'mbb', years: 5 });
  assert.ok(w.hoops.mbb.programs['Spokane'].coach.end > end || end >= w.hoops.mbb.year + 5);
  assert.ok(w.hoops.mbb.programs['Spokane'].coach.salary >= pay);
  assert.throws(() => E.act(w, { type: 'hoopsReplaceCoach', sport: 'mbb' }), /between the end/);

  // after the season: change coaches, then hire from the short list
  w = toEvent(w, 'mbb', 'retention');
  const old = w.hoops.mbb.programs['Spokane'].coach;
  assert.ok(old.sw + old.sl > 20, 'record at this school is tracked');
  w = E.act(w, { type: 'hoopsReplaceCoach', sport: 'mbb' });
  const books = w.hoops.mbb.programs['Spokane'].money[0];
  assert.ok(books.exp > 0 && !books.paid, 'the buyout lands on this season’s open books');
  w = toEvent(w, 'mbb', 'hire');
  const list = w.hoops.mbb.candidates['Spokane'];
  assert.ok(list.length >= 2);
  const pick = list.findIndex((c) => c.from) >= 0 ? list.findIndex((c) => c.from) : 0;
  const from = list[pick].from;
  w = E.act(w, { type: 'hoopsHire', sport: 'mbb', index: pick });
  const after = w.hoops.mbb.programs['Spokane'];
  assert.equal(after.coaches.at(-1).name, old.name);
  assert.equal(after.coaches.at(-1).why, 'replaced');
  if (from) assert.equal(after.coach.stints.at(-1).school, from, 'the career comes along');
  assert.equal(after.coach.sw, 0);

  // the season left a record book, an archive of departed players and a program history
  const REC = require('../' + out + '/hoops/records.js'),
    ms = w.hoops.mbb;
  assert.ok(ms.records.season.filter((x) => x.stat === REC.PPG).length === 10);
  assert.ok(ms.records.career.length > 0, 'graduates enter the career lists');
  assert.ok(
    ms.alumni.some((a) => a.school === 'Spokane'),
    'your departed players are kept',
  );
  const hist = REC.programHistory(ms, 'Spokane');
  assert.ok(hist.real.apps >= 15, 'real tournament history since 2003');
  assert.equal(hist.dynasty.seasons, 1);
  assert.ok(hist.coaches.some((c) => c.name === old.name && c.why === 'replaced'));
  E.validateWorld(w);
});

test('a basketball commissioner runs any conference, with rights, removals and office news', () => {
  let w = newWorld({
    name: 'Big East office',
    user: 'Alabama',
    commissioner: 'c1',
    seed: 'depth-office',
    sports: ['mbb'],
    hoopsConference: 'Northeast Metro',
  });
  const HOA = require('../' + out + '/hoops/actions.js');
  const c = HOA.linkedConference(w, w.hoops.mbb);
  assert.equal(c.short, 'Northeast Metro');
  assert.ok(!w.news.some((n) => /^Welcome/.test(n.title)), 'no welcome filler in the news');
  E.validateWorld(w);
  const offer = HOA.rightsOffer(w.hoops.mbb, c, 4);
  w = E.act(w, { type: 'hoopsRights', sport: 'mbb', years: 4 });
  const deal = HOA.linkedConference(w, w.hoops.mbb).deal;
  assert.equal(deal.bonus, offer);
  // four seasons, this one included
  assert.equal(deal.through, w.hoops.mbb.year + 3);
  assert.throws(() => E.act(w, { type: 'hoopsRights', sport: 'mbb', years: 5 }), /renew/);
  const gone = c.teams[c.teams.length - 1];
  w = E.act(w, { type: 'hoopsRemove', sport: 'mbb', school: gone });
  assert.ok(HOA.linkedConference(w, w.hoops.mbb).news.length >= 2);
  assert.throws(() => E.act(w, { type: 'hoopsRemove', sport: 'mbb', school: 'Durham' }), /member/);
  assert.throws(
    () =>
      newWorld({
        name: 'x',
        user: 'Alabama',
        commissioner: 'c1',
        seed: 'x',
        sports: ['football', 'mbb'],
        hoopsConference: 'Northeast Metro',
      }),
    /football/,
  );
  for (let i = 0; w.hoops.mbb.year < 2027; i++) {
    assert.ok(i < 60, 'the next season comes');
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  const after = HOA.linkedConference(w, w.hoops.mbb);
  assert.ok(!after.teams.includes(gone), 'the removed school left at the new season');
  assert.ok(w.hoops.mbb.conferences.some((x) => x.teams.includes(gone)));
  const books = w.hoops.mbb.programs[after.teams[0]].money[0];
  assert.ok(books.tv > 0);
  E.validateWorld(w);
});

test('with football on, the school tree helps basketball', () => {
  let w = newWorld({
    name: 'Jayhawks',
    user: 'Kansas',
    seed: 'depth-link',
    sports: ['football', 'mbb'],
  });
  const TREE = require('../' + out + '/hoops/tree.js');
  const fb = w.schools.find((s) => s.name === 'Kansas');
  fb.cash = 200000000;
  w = E.act(w, { type: 'treeBuy', key: 'academic-advising' });
  w = E.act(w, { type: 'treeBuy', key: 'sponsor-sales' });
  assert.ok(TREE.has(w.hoops, 'Kansas', 'h-academic-advising'));
  assert.ok(TREE.recruitFit(w.hoops, 'Kansas') > 0, 'academics help basketball recruiting');
  assert.ok(TREE.revenueBoost(w.hoops, 'Kansas') > 1, 'brand lifts basketball revenue');
  E.validateWorld(w);
});

test('offseason requests book next season without changing played games or their series records', () => {
  let w = zags('depth-sched');
  const SCH = require('../' + out + '/hoops/schedule.js'),
    HO = require('../' + out + '/hoops/index.js'),
    RC = require('../' + out + '/hoops/recruiting.js'),
    s = w.hoops.mbb,
    games = [
      { opp: 'Kentucky', site: 'neutral' },
      { opp: 'Durham', site: 'home' },
    ],
    action = { type: 'hoopsSchedule', sport: 'mbb', games };
  assert.throws(() => E.act(w, action), /offseason/);
  const rivalry = s.games.findIndex(
    (g) => g.k === 'n' && [g.h, g.a].includes('Spokane') && [g.h, g.a].includes('Washington'),
  );
  assert.ok(rivalry >= 0, 'the protected rivalry is on the original schedule');
  SE.playOne(HO.context(w, 'mbb'), rivalry, RC.rosterOf(s), SE.calibOf(s));
  assert.throws(() => E.act(w, action), /offseason/);
  const series = s.series[SCH.seriesKey('Spokane', 'Washington')];
  assert.equal(series.w[0] + series.w[1], 1);
  assert.equal(series.m.length, 1);
  assert.equal(series.s[1], 1);

  // Start at the final offseason decision, with a played schedule and a real rollover to come.
  s.offseason = true;
  s.step = SE.events('mbb').findIndex((e) => e.key === 'rollover');
  const recurring = { games: [{ opp: 'Kentucky', site: 'neutral' }] };
  s.requests = {
    Spokane: { games: [...games, { opp: 'Arizona', site: 'away' }] },
    Kansas: recurring,
  };
  const projected = structuredClone(w);
  SE.runEvent(HO.context(projected, 'mbb'));
  const event = projected.hoops.mbb.games.find(
    (g) =>
      g.ev &&
      !projected.hoops.mbb.games.some((x) => x.ev === g.ev && [x.h, x.a].includes('Spokane')),
  ).ev;
  assert.throws(
    () =>
      E.act(w, {
        ...action,
        games: [
          {
            opp: s.conferences
              .find((c) => c.teams.includes('Spokane'))
              .teams.find((t) => t !== 'Spokane'),
            site: 'home',
          },
        ],
      }),
    /Conference opponents/,
  );
  const fiveGuests = s.conferences
    .find((c) => !c.teams.includes('Spokane') && c.teams.length >= 5)
    .teams.slice(0, 5)
    .map((opp) => ({ opp, site: 'home' }));
  assert.throws(() => E.act(w, { ...action, games: fiveGuests }), /scheduling invitation/);
  w.scheduleInvites = [
    {
      id: 'spokane-michigan',
      sport: 'mbb',
      from: 'Spokane',
      to: 'Michigan',
      status: 'accepted',
      legs: [
        { year: s.year + 1, home: 'Spokane', away: 'Michigan', neutral: false, guarantee: 50000 },
        { year: s.year + 2, home: 'Michigan', away: 'Spokane', neutral: false, guarantee: 0 },
      ],
    },
  ];
  require('../' + out + '/hoops/contracts.js').validateBasketballContract(w, w.scheduleInvites[0]);
  const previous = structuredClone(s.games);
  w = E.act(w, { ...action, event });
  assert.deepEqual(w.hoops.mbb.games, previous);
  const booking = { year: s.year + 1, games, event };
  assert.deepEqual(w.hoops.mbb.requests.Spokane, booking);
  assert.deepEqual(w.hoops.mbb.requests.Kansas, recurring);
  assert.equal(SCH.scheduleRequestForYear(booking, s.year), undefined);
  assert.deepEqual(w.hoops.mbb.series[SCH.seriesKey('Spokane', 'Washington')], series);
  SE.runEvent(HO.context(w, 'mbb'));
  assert.equal(w.hoops.mbb.year, s.year + 1);
  const mine = w.hoops.mbb.games.filter((g) => [g.h, g.a].includes('Spokane'));
  assert.ok(mine.some((g) => g.n && [g.h, g.a].includes('Kentucky') && g.k === 'n'));
  assert.ok(mine.some((g) => g.h === 'Spokane' && g.a === 'Durham'));
  assert.ok(mine.some((g) => g.ev === event));
  assert.ok(mine.length >= 28 && mine.length <= 34);
  assert.throws(() => E.act(w, action), /offseason/);

  const next = w.hoops.mbb,
    ctx = HO.context(w, 'mbb');
  assert.deepEqual(next.requests.Spokane, booking);
  const bookedGames = structuredClone(next.games);
  SE.rebuildSchedule(next, ctx.seed, ctx.rivals(), ctx.invitations);
  assert.deepEqual(
    next.games.filter((g) => g.scheduleInviteId).map((g) => [g.h, g.a]),
    [['Spokane', 'Michigan']],
  );
  assert.deepEqual(next.games, bookedGames, 'a preseason rebuild retains this season’s bookings');

  const legIndex = next.games.findIndex((g) => g.scheduleInviteId === 'spokane-michigan');
  SE.playOne(ctx, legIndex, RC.rosterOf(next), SE.calibOf(next));
  assert.equal(w.scheduleInvites[0].legs[0].paid, true, 'the final settles its own guarantee');
  assert.equal(w.scheduleInvites[0].legs[1].paid, undefined);

  next.offseason = true;
  next.step = SE.events('mbb').findIndex((e) => e.key === 'rollover');
  assert.equal(SCH.scheduleRequestForYear(next.requests.Spokane, next.year + 1), undefined);
  SE.runEvent(ctx);
  assert.equal(next.year, booking.year + 1);
  assert.deepEqual(
    next.games.filter((g) => g.scheduleInviteId).map((g) => [g.h, g.a]),
    [['Michigan', 'Spokane']],
  );
  assert.equal(next.requests.Spokane, undefined, 'both the games and the event expire');
  assert.deepEqual(
    next.requests.Kansas,
    recurring,
    'legacy recurring preferences survive rollover',
  );
  assert.ok(next.games.some((g) => g.k === 'n' && g.n && g.h === 'Kansas' && g.a === 'Kentucky'));
});

test('fans remember three seasons; attendance and ticket price', () => {
  let w = zags('depth-fans');
  assert.throws(() => E.act(w, { type: 'hoopsTicket', sport: 'mbb', price: 2 }), /70% to 140%/);
  w = E.act(w, { type: 'hoopsTicket', sport: 'mbb', price: 1.2 });
  assert.equal(w.hoops.mbb.programs['Spokane'].ticket, 1.2);
  for (let i = 0; i < 60 && !w.hoops.mbb.games.some((g) => g.h === 'Spokane' && g.att); i++)
    w = E.act(w, { type: 'advance', until: 'event' });
  const home = w.hoops.mbb.games.find((g) => g.h === 'Spokane' && g.att);
  assert.ok(home.att > 1000 && home.att <= PRO.arenaOf(w.hoops, 'Spokane'));
  const cheap = PRO.turnout({ fans: 70, ticket: 0.8 }, 50, false),
    dear = PRO.turnout({ fans: 70, ticket: 1.4 }, 50, false);
  assert.ok(cheap > dear, 'pricier tickets sell fewer seats');
  for (let i = 0; w.hoops.mbb.year < 2027; i++) {
    assert.ok(i < 60, 'the next season comes');
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  assert.equal(w.hoops.mbb.programs['Spokane'].fanScores.length, 1);
  E.validateWorld(w);
});

test('awards: positions, freshmen, conference honors; a development report', () => {
  const s = toSelection('mbb', 'depth-awards'),
    ctx = {
      s,
      h: { user: 'Durham', schools: [] },
      seed: 'depth-awards',
      human: (t) => t === 'Durham',
      delegate: true,
      budget: () => false,
    };
  while (!s.awards) SE.runEvent(ctx);
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'])
    assert.ok(s.awards.some((a) => a.id === 'pos-' + pos));
  assert.equal(s.freshmen.length, 5);
  assert.equal(Object.keys(s.confAwards).length, s.conferences.length);
  const acc = Object.values(s.confAwards)[0];
  assert.ok(acc.poy && acc.coy && acc.teams.length === 10);
  while (!s.devReport) SE.runEvent(ctx);
  assert.ok(s.devReport['Durham'].length >= 8, 'your roster’s development report');
  assert.ok(!s.devReport['North Carolina'], 'only players’ programs get one');
});

test('the press has a cost, players foul out, coaches matter, prospects test the waters', () => {
  const SIM = require('../' + out + '/hoops/sim.js');
  const s = SE.createSport('mbb', 'depth-sim', 2026, 0),
    calib = SE.calibOf(s),
    roster = (t) => s.players.filter((p) => p.school === t),
    side = (t, extra = {}) => ({
      school: t,
      players: roster(t),
      style: { pace: 68, three: 1, defense: 'man' },
      game: 70,
      ...extra,
    });
  const base = SIM.expectedMargin(calib, side('Durham'), side('Kansas')),
    coached = SIM.expectedMargin(calib, side('Durham', { game: 90 }), side('Kansas', { game: 50 }));
  assert.ok(
    coached - base > 1.5,
    `a 40-point coaching gap is worth ${(coached - base).toFixed(1)}`,
  );
  const pressing = SIM.expectedMargin(
    calib,
    side('Durham', { style: { pace: 68, three: 1, defense: 'press' } }),
    side('Kansas'),
  );
  assert.ok(pressing < base, 'the press gives up more than it takes on average');
  let fouledOut = 0;
  for (let i = 0; i < 300; i++) {
    const r = require('../' + out + '/hoops/recruiting.js').rngFor('fo' + i),
      g = SIM.playGame(calib, side('Durham'), side('Kansas'), false, r);
    for (const l of [...g.home, ...g.away]) {
      assert.ok(l.s[16] <= 5);
      if (l.s[16] === 5) fouledOut++;
    }
  }
  assert.ok(fouledOut > 5, `foul-outs happen: ${fouledOut} in 300 games`);
  // testing the waters: fringe prospects decide at departures
  const ctx = {
    s,
    h: { user: 'Durham', schools: [] },
    seed: 'depth-sim',
    human: (t) => t === 'Durham',
    delegate: true,
    budget: () => false,
  };
  while (!s.awards) SE.runEvent(ctx);
  const testers = s.players.filter((p) => p.draft === 'testing');
  assert.ok(testers.length > 0, 'some players test the waters');
  assert.ok(SE.events('mbb').find((e) => e.key === 'ncaa').deadline, 'the bracket stops the clock');
  while (!s.offseason) SE.runEvent(ctx);
  const back = testers.filter((p) => s.players.includes(p));
  assert.ok(
    back.every((p) => !p.draft),
    'those who came back are on the roster',
  );
  const rec = s.history[s.history.length - 1];
  assert.equal(rec.firstFour.length, 4);
  // the NBA draft is held at departures: two rounds of thirty, from players who left college
  const draft = s.drafts?.[0];
  assert.ok(draft, 'an NBA draft is on record');
  assert.equal(draft.year, s.year);
  assert.equal(draft.picks.length, 60);
  assert.deepEqual(
    draft.picks.map((x) => x.n),
    Array.from({ length: 60 }, (_, i) => i + 1),
  );
  assert.ok(
    draft.picks.every((x) => !s.players.some((p) => p.id === x.id)),
    'picks have left',
  );
});

test('basketball event bookings fill incomplete draws and seat same-conference entrants together', () => {
  const SCH = require('../' + out + '/hoops/schedule.js'),
    RC = require('../' + out + '/hoops/recruiting.js'),
    teams = Array.from({ length: 24 }, (_, i) => 'School ' + i),
    conferences = ['East', 'West'].map((id, i) => ({
      id,
      teams: teams.slice(12 * i, 12 * (i + 1)),
      games: 0,
    })),
    year = 2027,
    [event, secondEvent] = SCH.EVENTS,
    schedule = (requests) =>
      SCH.buildSchedule({
        sport: 'mbb',
        year,
        conferences,
        strength: () => 60,
        r: RC.rngFor('small-event-draw'),
        requests,
      }),
    requests = Object.fromEntries(teams.map((t) => [t, { year, games: [] }]));
  // Two conferences cannot fill an eight-conference draw without explicitly booked entrants.
  assert.ok(!schedule(requests).some((g) => g.ev));
  for (const t of teams.slice(0, 8)) requests[t].event = event;
  requests[teams[10]].event = secondEvent;
  requests[teams[10]].games = [{ opp: teams[18], site: 'home' }];
  const target = teams[8],
    state = { year: year - 1, offseason: true, conferences, requests, programs: { [target]: {} } },
    w = { user: target, hoops: { mbb: state } },
    HOA = require('../' + out + '/hoops/actions.js');
  assert.throws(
    () => HOA.hoopsAct(w, { type: 'hoopsSchedule', sport: 'mbb', event, games: [] }),
    /eight places/,
  );
  const games = schedule(requests),
    first = games.filter((g) => g.ev === event),
    second = games.filter((g) => g.ev === secondEvent);
  assert.equal(first.length, 12);
  assert.equal(second.length, 12);
  assert.deepEqual(new Set(first.flatMap((g) => [g.h, g.a])), new Set(teams.slice(0, 8)));
  assert.equal(second.filter((g) => [g.h, g.a].includes(teams[10])).length, 3);
  assert.ok(games.some((g) => g.k === 'n' && g.h === teams[10] && g.a === teams[18]));
  assert.equal(new Set([...first, ...second].flatMap((g) => [g.h, g.a])).size, 16);
});

test('basketball commissioners schedule their own members in the offseason, including online', () => {
  const L = require('../' + out + '/league.js'),
    sim = require('../' + out + '/league-sim.js'),
    HO = require('../' + out + '/hoops/index.js'),
    slots = ['conf:h:Northeast Metro', 'conf:h:Pacific West'];
  let { world } = sim.simulateStep({
    op: 'start',
    leagueId: 'lg-schedules',
    name: 'Schedule offices',
    host: slots[0],
    humans: slots,
    sports: ['mbb'],
  });
  const s = world.hoops.mbb,
    [first, second] = s.conferences.find((c) => c.short === 'Pacific West').teams,
    [guest] = s.conferences.find((c) => c.short === 'Northeast Metro').teams,
    event = 'Coastal Challenge',
    book = (school, opp, site) => ({
      type: 'hoopsSchedule',
      event,
      sport: 'mbb',
      school,
      games: [{ opp, site }],
    });
  assert.throws(() => E.act(world, book(guest, first, 'away')), /offseason/);
  assert.throws(
    () => L.guardMemberAction(world, slots[1], book(first, guest, 'home')),
    /offseason/,
  );
  s.offseason = true;
  assert.throws(() => E.act(world, book(undefined, first, 'home')), /member/);
  assert.throws(() => E.act(world, book(first, guest, 'home')), /member/);
  assert.throws(() => L.guardMemberAction(world, slots[1], book(guest, first, 'away')), /member/);

  assert.throws(
    () => L.applyMemberAction(world, slots[1], book(first, guest, 'home')),
    /scheduling invitation/,
  );
  s.requests = {
    [first]: { games: [{ opp: guest, site: 'home' }] },
    [second]: { games: [{ opp: guest, site: 'neutral' }] },
    [guest]: { games: [{ opp: first, site: 'away' }] },
  };
  world = L.applyMemberAction(world, slots[1], book(first, guest, 'home'));
  world = L.applyMemberAction(world, slots[1], book(second, guest, 'neutral'));
  assert.throws(
    () => L.applyMemberAction(world, slots[0], book(guest, first, 'home')),
    /scheduling invitation/,
  );
  world = L.applyMemberAction(world, slots[0], book(guest, first, 'away'));
  const next = world.hoops.mbb;
  assert.deepEqual(Object.keys(next.requests).sort(), [first, second, guest].sort());
  next.step = SE.events('mbb').findIndex((e) => e.key === 'rollover');
  SE.runEvent(HO.context(world, 'mbb'));
  const games = next.games.filter((g) => g.k === 'n');
  for (const t of [first, second, guest])
    assert.equal(next.games.filter((g) => g.ev === event && [g.h, g.a].includes(t)).length, 3);
  assert.equal(games.filter((g) => g.h === first && g.a === guest && !g.n).length, 1);
  assert.ok(games.some((g) => g.h === second && g.a === guest && g.n));
});

test('online commissioner leagues without football: each member runs a basketball conference', () => {
  const sim = require('../' + out + '/league-sim.js'),
    L = require('../' + out + '/league.js'),
    slots = ['conf:h:Northeast Metro', 'conf:h:Pacific West'];
  let { world } = sim.simulateStep({
    op: 'start',
    leagueId: 'lg-hoops-comm',
    name: 'Hoops offices',
    host: slots[0],
    humans: slots,
    sports: ['mbb'],
  });
  assert.equal(world.commissioner.hoops, 'Northeast Metro');
  assert.deepEqual(Object.values(world.league.hoopsOffices).sort(), [
    'Northeast Metro',
    'Pacific West',
  ]);
  const view = L.memberView(world, 'conf:h:Pacific West');
  assert.equal(view.commissioner.hoops, 'Pacific West');
  assert.equal(L.slotName(world, 'conf:h:Pacific West'), 'Pacific West Conference');
  assert.throws(
    () => L.viewAct(view, { type: 'commService', key: 'sports-science', on: true }),
    /runs basketball/,
  );
  world = sim.simulateStep({
    op: 'step',
    world,
    actions: [
      { school: 'conf:h:Pacific West', action: { type: 'hoopsConference', sport: 'mbb', byes: 4 } },
    ],
    humans: slots,
    idle: [],
  }).world;
  const conf = (short) => world.hoops.mbb.conferences.find((c) => c.short === short);
  assert.equal(conf('Pacific West').format.byes, 4, 'the Pacific West member set their own rules');
  assert.equal(conf('Northeast Metro').format.byes, 0);
  assert.equal(world.commissioner.hoops, 'Northeast Metro', 'the shared chair stays with the host');
  // a member joining mid-season gets an office of their own
  world = sim.simulateStep({
    op: 'step',
    world,
    actions: [],
    humans: [...slots, 'conf:h:Deep South'],
    idle: [],
  }).world;
  assert.ok(Object.values(world.league.hoopsOffices).includes('Deep South'));
  assert.equal(world.league.commissioners.length, 3);
  assert.equal(L.memberView(world, 'conf:h:Deep South').commissioner.hoops, 'Deep South');
});

test('big conference tournaments give the top four seeds byes to the quarterfinals', () => {
  const PO = require('../' + out + '/hoops/postseason.js'),
    teams = (n) => Array.from({ length: n }, (_, i) => 'T' + (i + 1)),
    startRound = (b, t) =>
      Math.min(
        ...b.games.filter((g) => g.a && g.b && (g.a === t || g.b === t)).map((g) => g.round),
      ),
    play = (b) => {
      for (let k = 0; k < PO.roundCount(b); k++)
        for (const g of b.games.filter((x) => x.round === k && PO.ready(x)))
          PO.advance(b, g, b.seeds[g.a] < b.seeds[g.b] ? g.a : g.b);
      return b;
    };
  for (const [n, rounds, single] of [
    [16, 5, ['T5', 'T6', 'T7', 'T8']],
    [15, 5, ['T5', 'T6', 'T7', 'T8', 'T9']],
    [14, 5, ['T5', 'T6', 'T7', 'T8', 'T9', 'T10']],
  ]) {
    const b = play(PO.singleElim('x', teams(n), false, 4));
    assert.equal(PO.roundCount(b), rounds);
    for (const t of ['T1', 'T2', 'T3', 'T4']) assert.equal(startRound(b, t), 2, `${n}: ${t}`);
    for (const t of single) assert.equal(startRound(b, t), 1, `${n}: ${t}`);
    assert.equal(startRound(b, 'T' + n), 0);
    // higher seed always wins: every game is reached and one champion stands
    assert.equal(b.champion, 'T1');
    assert.equal(b.games.filter((g) => g.w && g.a && g.b).length, n - 1);
    const qf = b.games.filter((g) => g.round === 2).map((g) => [b.seeds[g.a], b.seeds[g.b]]);
    assert.deepEqual(
      qf.sort((a, c) => a[0] - c[0]),
      [
        [1, 8],
        [2, 7],
        [3, 6],
        [4, 5],
      ],
    );
  }
  // small fields keep the natural byes
  assert.equal(PO.roundCount(PO.singleElim('y', teams(11), false, 0)), 4);
  const s = toSelection('mbb', 'depth-byes'),
    sec = s.conferences.find((c) => c.short === 'Deep South'),
    wcc = s.conferences.find((c) => c.short === 'Pacific West');
  assert.equal(sec.format.byes, 4);
  assert.equal(wcc.format.byes, 0);
  assert.equal(PO.roundCount(s.post.conf[sec.id]), 5);
  assert.ok(s.post.champions[sec.id]);
});

test('basketball offers past the NIL budget lapse best-first and are flagged ahead of time', () => {
  const RC = require('../' + out + '/hoops/recruiting.js'),
    s = SE.createSport('mbb', 'nil-lapse', 2026, 0),
    rosters = RC.rosterOf(s),
    school = Object.keys(s.programs).find((t) => RC.openSpots(s, t, rosters.get(t) || []) >= 3),
    roster = rosters.get(school) || [],
    room = s.programs[school].nil - RC.payroll(s, school, roster),
    amount = Math.floor(room * 0.6),
    three = s.recruits
      .filter((p) => p.status === 'open')
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 3);
  assert.ok(room > 0);
  for (const p of s.recruits) p.offers = [];
  for (const p of three) p.offers = [{ school, amount, years: 1 }];
  // Ahead of time: only the best one fits if all three say yes.
  const x = RC.offerExposure(s, school, roster);
  assert.deepEqual(x.atRisk, [three[1].name, three[2].name]);
  const lapsed = new Map(),
    signed = RC.resolve(
      s,
      three,
      'nil-lapse',
      'test',
      'spring',
      SE.teamViews(s, rosters),
      rosters,
      lapsed,
    );
  // The best prospect signs; the money is gone for the other two, so they do not.
  assert.deepEqual(
    signed.map((x) => x.p.id),
    [three[0].id],
  );
  assert.deepEqual(lapsed.get(school), [three[1].name, three[2].name]);
  assert.ok(RC.payroll(s, school, roster) <= s.programs[school].nil);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
