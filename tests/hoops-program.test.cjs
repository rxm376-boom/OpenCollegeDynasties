// Basketball program systems: summer evaluation and showcase visits, retention pitches and
// promises, the coaching carousel, money against plan (department cash without football, the
// school budget with it), the NIL split, the arena and practice facility, and commissioner money
// rules and invitations.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const CAL = require('../' + out + '/calendar.js');
const M = require('../' + out + '/management.js');
const SE = require('../' + out + '/hoops/season.js');
const PRO = require('../' + out + '/hoops/program.js');
const HO = require('../' + out + '/hoops/index.js');

/** Advance until a sport's event with this key is the current deadline. */
function toEvent(w, sport, key, limit = 200) {
  for (let i = 0; i < limit; i++) {
    if (CAL.deadlinesToday(w).includes(sport) && SE.currentEvent(w.hoops[sport]).key === key)
      return w;
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  throw Error('never reached ' + key);
}

test('a basketball-only school runs a full program year on its own books', () => {
  let w = newWorld({
    name: 'Zags',
    user: 'Washington',
    hoopsSchool: 'Spokane',
    seed: 'program',
    sports: ['mbb'],
  });
  const st0 = w.hoops.schools.find((x) => x.name === 'Spokane');
  assert.ok(st0.cash > 0, 'department cash without football');
  const seats0 = E.venueSeats(st0.venue);
  assert.ok(seats0 >= 2500 && seats0 <= 20000, 'arena sized from revenue');
  const startCash = st0.cash;

  // showcase: invite offered prospects, who then count as scouted
  w = toEvent(w, 'mbb', 'showcase');
  const s = w.hoops.mbb,
    picks = s.recruits.filter((p) => p.status === 'open').slice(0, 3);
  for (const p of picks) w = E.act(w, { type: 'hoopsBoard', sport: 'mbb', id: p.id });
  w = E.act(w, { type: 'hoopsVisits', sport: 'mbb', ids: picks.map((p) => p.id) });
  assert.throws(
    () => E.act(w, { type: 'hoopsVisits', sport: 'mbb', ids: Array(9).fill(picks[0].id) }),
    /Invite up to/,
  );
  assert.throws(
    () => E.act(w, { type: 'hoopsEvents', sport: 'mbb', regions: ['West'] }),
    /before the July/,
  );
  w = E.act(w, { type: 'advance', until: 'event' });
  for (const p of picks) {
    const x = w.hoops.mbb.recruits.find((r) => r.id === p.id);
    assert.ok(x.visited.includes('Spokane'));
    assert.ok(PRO.scouted(w.hoops.mbb, 'Spokane', x));
  }

  // facilities from department cash
  const before = w.hoops.schools.find((x) => x.name === 'Spokane'),
    deck = { type: 'venueBuild', sport: 'basketball', slot: 'east', piece: 'deck' },
    quote = E.venuePlan(w, 'basketball', 'Spokane', 'east', 'deck');
  if (before.cash < quote.cost) before.cash = quote.cost + 1_000_000;
  const cash = before.cash,
    seats = E.venueSeats(before.venue);
  w = E.act(w, deck);
  let st = w.hoops.schools.find((x) => x.name === 'Spokane');
  assert.equal(st.cash, cash - quote.cost);
  assert.equal(st.venue.build.piece, 'deck');
  assert.equal(E.venueSeats(st.venue), seats - quote.closes, 'the end below the deck is closed');
  assert.throws(() => E.act(w, { ...deck, slot: 'west' }), /already under way/);

  // NIL split: raises draw on department cash; cuts below commitments are refused
  const nil = w.hoops.mbb.programs['Spokane'].nil;
  assert.throws(
    () => E.act(w, { type: 'hoopsNil', amounts: { mbb: 0 } }),
    /commitments must remain funded/,
  );
  w = E.act(w, { type: 'hoopsNil', amounts: { mbb: nil + 50_000 } });
  assert.equal(w.hoops.mbb.programs['Spokane'].nil, nil + 50_000);

  // retention: risk report after the season, a pitch, a promise
  w = toEvent(w, 'mbb', 'retention');
  const ms = w.hoops.mbb;
  assert.ok(ms.risk && Object.keys(ms.risk).length, 'risk report for the player’s roster');
  const atRisk = ms.players
    .filter((p) => p.school === 'Spokane' && ms.risk[p.id])
    .sort((a, b) => b.ovr - a.ovr)[0];
  assert.throws(
    () =>
      E.act(w, { type: 'hoopsRetain', sport: 'mbb', id: atRisk.id, amount: 1e9, promise: false }),
    /more NIL/,
  );
  w = E.act(w, { type: 'hoopsRetain', sport: 'mbb', id: atRisk.id, amount: 0, promise: true });
  const pitched = w.hoops.mbb.players.find((p) => p.id === atRisk.id);
  assert.deepEqual(pitched.retain, { amount: 0, promise: true });
  const [portal] = PRO.retainFactor('mbb', pitched);
  assert.ok(portal < 1, 'a promise lowers the portal chance');
  E.validateWorld(w);

  // the season's books settle into department cash at the new season
  while (w.hoops.mbb.year < 2027) w = E.act(w, { type: 'advance', until: 'event' });
  st = w.hoops.schools.find((x) => x.name === 'Spokane');
  const m = w.hoops.mbb.programs['Spokane'].money[0];
  assert.equal(m.year, 2026);
  assert.ok(m.paid, 'settled');
  assert.ok(Number.isFinite(m.delta));
  const labels = st.ledger.map((x) => x.label);
  assert.ok(labels.includes('Basketball vs. plan'));
  assert.equal(st.venue.build.piece, 'deck', 'an upper deck takes two seasons to build');
  assert.equal(E.venueBuiltSeats(st.venue), seats);
  assert.notEqual(st.cash, startCash);
  E.validateWorld(w);
});

test('money stays near plan across the field, and the carousel fills every job', () => {
  let w = newWorld({
    name: 'Field',
    user: 'Washington',
    hoopsSchool: 'Spokane',
    seed: 'field',
    sports: ['mbb'],
  });
  const coaches = Object.fromEntries(
    Object.entries(w.hoops.mbb.programs).map(([t, p]) => [t, p.coach.name]),
  );
  for (let i = 0; i < 200 && w.hoops.mbb.year < 2027; i++) {
    if (CAL.deadlinesToday(w).includes('mbb'))
      w = E.act(w, { type: 'hoopsDelegate', sport: 'mbb' });
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  const s = w.hoops.mbb,
    deltas = Object.values(s.programs)
      .map((p) => p.money[0].delta)
      .sort((a, b) => a - b),
    median = deltas[deltas.length >> 1];
  // the median program lands within half a million of its real budget
  assert.ok(Math.abs(median) < 500_000, 'median delta ' + median);
  const changed = Object.entries(s.programs).filter(([t, p]) => p.coach.name !== coaches[t]);
  assert.ok(changed.length >= 10 && changed.length <= 90, changed.length + ' coaching changes');
  for (const p of Object.values(s.programs)) {
    assert.ok(p.coach && p.coach.name);
    assert.ok(!p.leaving, 'no job left open');
  }
  assert.ok(!s.candidates || !Object.keys(s.candidates).length);
});

test('with football on, basketball money runs through the school budget', () => {
  const w = newWorld({
    name: 'D',
    user: 'Durham',
    seed: 'budget',
    sports: ['football', 'mbb'],
  });
  assert.ok(HO.onFootballBudget(w, 'Durham'));
  const st = w.hoops.schools.find((x) => x.name === 'Durham');
  assert.equal(st.cash, undefined, 'no separate department cash');
  const prog = w.hoops.mbb.programs['Durham'];
  prog.money = [
    { year: 2026, rev: 1, units: 0, tv: 0, exp: 0, pay: 0, net: 1, delta: 750_000, wins: 1 },
  ];
  const f = M.finance(w, 'Durham');
  assert.equal(f.basketball, 750_000);
  PRO.markPaid(w.hoops, 'Durham');
  assert.equal(M.finance(w, 'Durham').basketball, 0);
  // moving NIL between sports keeps the collective's total
  const fb = E.schoolOf(w, 'Durham').nil,
    hoops = prog.nil;
  assert.throws(
    () => E.act(w, { type: 'hoopsNil', amounts: { football: fb, mbb: hoops + 1_000_000 } }),
    /total the same/,
  );
  const w2 = E.act(w, {
    type: 'hoopsNil',
    amounts: { football: fb - 200_000, mbb: hoops + 200_000 },
  });
  assert.equal(w2.hoops.mbb.programs['Durham'].nil, hoops + 200_000);
  assert.equal(E.schoolOf(w2, 'Durham').nil, fb - 200_000);
});

test('commissioners set TV windows and unit sharing, and invite schools', () => {
  let w = newWorld({
    name: 'Office',
    user: 'State of Kansas',
    seed: 'office-money',
    commissioner: 'c4',
    sports: ['football', 'mbb'],
  });
  // basketball follows football, so the Big 12's league is the one linked to it
  const c = w.hoops.mbb.conferences.find((x) => x.football === 'c4');
  w = E.act(w, { type: 'hoopsConference', sport: 'mbb', tv: 3, unitKeep: 0.25 });
  const c2 = w.hoops.mbb.conferences.find((x) => x.id === c.id);
  assert.equal(c2.tv, 3);
  assert.equal(c2.unitKeep, 0.25);
  assert.throws(() => E.act(w, { type: 'hoopsConference', sport: 'mbb', tv: 5 }), /0 to 3/);
  assert.throws(() => E.act(w, { type: 'hoopsConference', sport: 'mbb', unitKeep: 0.9 }));
  // a mid-major school says yes to a power conference
  const small = w.hoops.mbb.conferences
    .filter((x) => !x.power && x.id !== c.id)
    .flatMap((x) => x.teams)
    .find((t) => t);
  w = E.act(w, { type: 'hoopsInvite', sport: 'mbb', school: small });
  assert.ok(w.hoops.mbb.conferences.find((x) => x.id === c.id).joining.includes(small));
  assert.throws(() => E.act(w, { type: 'hoopsNil', amounts: {} }), /run their own/);
  E.validateWorld(w);
});

test('basketball follows football conferences and shares one media deal', () => {
  let w = newWorld({
    name: 'Follow',
    user: 'State of Kansas',
    seed: 'follow-football',
    commissioner: 'c4',
    sports: ['football', 'mbb'],
  });
  const sport = 'mbb';
  for (const fc of w.conferences.filter((c) => c.tier === 'power')) {
    const league = w.hoops[sport].conferences.find((h) => h.football === fc.id);
    assert.ok(league, fc.name + ' has a basketball league');
    for (const t of fc.teams.filter((t) => w.hoops[sport].programs[t]))
      assert.ok(league.teams.includes(t), t + ' plays basketball in the ' + fc.name);
  }
  const other = w.conferences.find((c) => c.id === 'c1').teams[0];
  assert.throws(
    () => E.act(w, { type: 'hoopsInvite', sport: 'mbb', school: other }),
    /conference office/,
  );
  assert.throws(() => E.act(w, { type: 'hoopsRights', sport: 'mbb', years: 4 }), /media agreement/);
  const TV = require('../' + out + '/media.js'),
    fc = w.conferences.find((c) => c.id === 'c4');
  fc.tv.end = w.year;
  const pick = TV.mediaProposals(w, fc)[0];
  TV.signMedia(w, fc, pick.years, pick.partner);
  const league = w.hoops.mbb.conferences.find((h) => h.football === 'c4');
  // the basketball deal covers the football deal's seasons: through its last one
  assert.equal(league.deal.through, fc.tv.end - 1);
  E.validateWorld(w);
  // A realignment reaches basketball when the membership window closes: the basketball year has
  // already turned over in June, so a season that hasn't tipped off takes it now, with a new
  // schedule, instead of a year late.
  const TVM = require('../' + out + '/media.js'),
    mover = w.conferences.find((c) => c.id === 'c1').teams.find((t) => w.hoops.mbb.programs[t]),
    from = w.conferences.find((c) => c.id === 'c1');
  TVM.applyMembership(w, mover, fc);
  assert.ok(!league.teams.includes(mover));
  HO.followRealignment(w);
  const now = w.hoops.mbb.conferences.find((h) => h.football === 'c4');
  assert.ok(now.teams.includes(mover), mover + ' plays basketball in its new conference');
  assert.ok(!w.hoops.mbb.conferences.find((h) => h.football === from.id).teams.includes(mover));
  assert.ok(
    w.hoops.mbb.games.some((g) => g.h === mover || g.a === mover),
    'the new schedule has its games',
  );
  E.validateWorld(w);
});

test('NBA early entry follows the draft board; portraits fit the game', () => {
  const V = require('../' + out + '/hoops/view.js');
  // Players leave by their place on the NBA's board: the top freshmen go one-and-done, and a whole
  // season sends dozens of underclassmen, not a handful.
  const w = newWorld({
    name: 'Draft',
    user: 'Kansas',
    seed: 'draft-board',
    sports: ['football', 'mbb'],
  });
  const s = w.hoops.mbb,
    chances = s.players.map((p) => [p, PRO.draftChance(s, p)]),
    total = chances.reduce((n, [, c]) => n + c, 0),
    freshmen = chances.filter(([p]) => p.year === 0).reduce((n, [, c]) => n + c, 0);
  assert.ok(total >= 30 && total <= 50, 'underclassmen expected to leave: ' + total.toFixed(1));
  assert.ok(freshmen >= 5 && freshmen <= 20, 'one-and-dones expected: ' + freshmen.toFixed(1));
  assert.ok(
    chances.every(([p, c]) => p.year < 3 || c === 0),
    'seniors are not early entries',
  );
  for (let i = 0; i < 40; i++) {
    const look = V.hoopsLook('m' + i);
    assert.equal(look.eyeBlack, 0);
    assert.ok(look.headwear <= 2, 'no visors or durags');
  }
  const roster = Array.from({ length: 15 }, (_, i) => ({ id: 'p' + i })),
    nums = [...V.hoopsNumbers(roster).values()];
  assert.equal(new Set(nums).size, 15, 'numbers are unique');
});

/** Like toEvent, with the player's program run by staff at every deadline on the way. */
function toEventDelegated(w, sport, key, limit = 400) {
  for (let i = 0; i < limit; i++) {
    if (CAL.deadlinesToday(w).includes(sport)) {
      if (SE.currentEvent(w.hoops[sport]).key === key) return w;
      w = E.act(w, { type: 'hoopsDelegate', sport });
    }
    w = E.act(w, { type: 'advance', until: 'event' });
  }
  throw Error('never reached ' + key);
}
/** Runs the basketball offseason from spring signing, with hooks around one of its events. */
function aroundEvent(w, key, before, after) {
  const run = SE.runEvent;
  SE.runEvent = (ctx) => {
    const hit = ctx.s.sport === 'mbb' && SE.currentEvent(ctx.s).key === key;
    if (hit) before(ctx.s);
    const out = run(ctx);
    if (hit) after(ctx.s);
    return out;
  };
  try {
    const year = w.hoops.mbb.year;
    w = E.act(w, { type: 'hoopsDelegate', sport: 'mbb' });
    while (w.hoops.mbb.year === year) w = E.act(w, { type: 'advance', until: 'event' });
  } finally {
    SE.runEvent = run;
  }
}

test('starting basketball rosters have the room recruits grow into, and growth has a league pull', () => {
  const PL = require('../' + out + '/hoops/players.js');
  let w = newWorld({ name: 'Room', user: 'Washington', seed: 'room', sports: ['mbb'] });
  const room = (year) => {
    const c = w.hoops.mbb.players.filter((p) => p.year === year);
    return c.reduce((n, p) => n + p.pot - p.ovr, 0) / c.length;
  };
  // grown recruit classes keep about 12, 10 and 8 points of room as sophomores, juniors, seniors
  assert.ok(room(2) >= 8.5, 'juniors ' + room(2));
  assert.ok(room(3) >= 6.5, 'seniors ' + room(3));
  w = toEventDelegated(w, 'mbb', 'spring');
  const gained = (lift) => {
    let was,
      gain = 0;
    aroundEvent(
      structuredClone(w),
      'development',
      (s) => {
        // a stronger league, as years of better classes would make it
        if (lift)
          for (const p of s.players) {
            p.r = p.r.map((x) => Math.min(99, x + 5));
            p.ovr = PL.overall(p.pos, p.r);
            p.pot = Math.min(99, p.pot + 5);
          }
        was = new Map(s.players.map((p) => [p.id, p.ovr]));
      },
      (s) => {
        for (const p of s.players) gain += Math.max(0, p.ovr - was.get(p.id));
      },
    );
    return gain;
  };
  const base = gained(false),
    stronger = gained(true);
  assert.ok(base > 1000, 'players grow ' + base);
  assert.ok(stronger < base * 0.8, `growth ${stronger} in a stronger league vs ${base}`);
});

test('replacement basketball coaches are built at the school’s level', () => {
  let w = newWorld({ name: 'Bench', user: 'Washington', seed: 'bench', sports: ['mbb'] });
  w = toEventDelegated(w, 'mbb', 'spring');
  let known, prestige, fresh;
  aroundEvent(
    w,
    'carousel',
    (s) => {
      known = new Set(Object.values(s.programs).map((p) => p.coach.name));
      prestige = Object.fromEntries(Object.entries(s.programs).map(([t, p]) => [t, p.prestige]));
      // a big retirement year at CPU schools
      Object.keys(s.programs)
        .filter((t, i) => t !== 'Washington' && i % 3 === 0)
        .forEach((t) => (s.programs[t].leaving = 'retire'));
    },
    (s) => (fresh = Object.entries(s.programs).filter(([, p]) => !known.has(p.coach.name))),
  );
  // a coach built for a program of this standing (makeCoach: 48 + quality × 0.45)
  const miss = fresh.reduce((n, [t, p]) => n + p.coach.rating - (48 + prestige[t] * 0.45), 0);
  assert.ok(fresh.length >= 20, fresh.length + ' new coaches');
  assert.ok(miss / fresh.length > -1.5, 'new coaches average ' + miss / fresh.length);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

test('speed: guards come out quicker than bigs, it follows overall halfway, barely grows, and runs a wide range on the floor', () => {
  const PL = require('../' + out + '/hoops/players.js'),
    T = require('../' + out + '/hoops/types.js'),
    HB = require('../' + out + '/live/hoops-body.js'),
    RC = require('../' + out + '/rating-core.js'),
    spd = T.R.SPD;
  let seed = 1;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const mean = (pos, level) => {
    let n = 0;
    for (let i = 0; i < 400; i++) n += PL.ratingsFor(pos, level, r)[spd];
    return n / 400;
  };
  const at = Object.fromEntries(['PG', 'SG', 'SF', 'PF', 'C'].map((p) => [p, mean(p, 66)]));
  assert.ok(at.PG > at.SG && at.SG > at.SF && at.SF > at.PF && at.PF > at.C, JSON.stringify(at));
  assert.ok(at.PG - at.C > 12, JSON.stringify(at));
  // twenty points of overall move speed about ten
  const up = mean('SF', 86) - mean('SF', 66);
  assert.ok(up > 6 && up < 14, `speed up ${up}`);
  // a year of college adds none to two points of speed
  for (let i = 0; i < 40; i++) {
    const p = { pos: 'SF', year: 0, dev: 'elite', r: PL.ratingsFor('SF', 60, r), pot: 90, ovr: 60 };
    const was = p.r[spd];
    PL.develop(p, 90, r);
    assert.ok(p.r[spd] - was >= 0 && p.r[spd] - was <= 2, `${was} to ${p.r[spd]}`);
  }
  assert.ok(
    RC.growRatings([50, 50], [0.5, 0.5], [0.5, 0.5], 4, r, undefined, 1, 99, [1])[1] === 50,
  );
  // on the floor: a 40 about 7.3 m/s, a 90 about 9.5
  const body = (speed) =>
    HB.physique(
      {
        height: 78,
        weight: 200,
        wingspan: 82,
        strength: 50,
        speed,
        firstStep: 50,
        agility: 50,
        lateral: 50,
        vertical: 50,
        awareness: 50,
        stamina: 50,
      },
      { unit: 1 },
    ).top;
  assert.ok(
    Math.abs(body(40) - 7.3) < 0.1 && Math.abs(body(90) - 9.55) < 0.1,
    `${body(40)} ${body(90)}`,
  );
});
