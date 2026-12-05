// The athletic calendar: dates for every phase, and week-by-week stepping for dynasties that
// play more than football. Uses the grade winner model so seasons run in seconds.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const CAL = require('../' + out + '/calendar.js');
const STOP = require('../' + out + '/stops.js');

function world(extra = {}) {
  const w = newWorld({
    name: 'Calendar',
    user: 'Coral Gables',
    seed: 'calendar-test',
    ...extra,
  });
  return fast(w);
}

test('dates: week 0 holds July 1 and football week 1 is the last week of August', () => {
  const start = CAL.yearStart(2026);
  assert.equal(start.getDay(), 1);
  assert.ok(start <= new Date(2026, 6, 1, 12));
  assert.equal(CAL.weekMonth(2026, 0), 6);
  assert.equal(CAL.weekMonth(2026, CAL.footballWeek(1)), 7);
  assert.equal(CAL.weekLabel(2026, 0), 'Week of Jun 29');
  assert.deepEqual(CAL.fromAbs(CAL.abs(2027, 33)), { year: 2027, week: 33 });
});

test('a football-only dynasty keeps phase steps and reads its date from football', () => {
  const w = world();
  assert.equal(w.sports, undefined);
  assert.equal(w.calendar, undefined);
  assert.deepEqual(CAL.sportsOf(w), ['football']);
  assert.deepEqual(CAL.todayDate(w), { year: 2026, week: CAL.footballWeek(1) });
  const names = CAL.entries(w).map((e) => e.title);
  for (const t of ['Early signing day', 'National signing day', 'Fiscal year opens'])
    assert.ok(names.includes(t), t);
  assert.ok(CAL.entries(w).filter((e) => e.kind === 'game').length >= 12);
});

test('sports are validated: at least one, no repeats, only known sports', () => {
  assert.throws(() => CAL.validSports([]));
  assert.throws(() => CAL.validSports(['football', 'hockey']));
  assert.deepEqual(CAL.validSports(['mbb', 'football']), ['football', 'mbb']);
  assert.throws(() => CAL.validSports(['football', 'wbb']));
  assert.throws(() => world({ sports: ['curling'] }));
});

test('on the calendar, football plays the same regular season week by week', () => {
  const classic = world(),
    dated = world();
  CAL.startCalendar(dated);
  assert.deepEqual(dated.calendar, { year: 2026, week: CAL.footballWeek(1) - 1 });
  let a = classic,
    b = dated;
  while (a.phase === 'regular' || a.phase === 'early')
    a = E.act(a, { type: 'advance', target: a.week + 1 });
  for (let i = 0; i < 40 && (b.phase === 'regular' || b.phase === 'early'); i++)
    b = E.act(b, { type: 'advance' });
  const results = (w) =>
    w.season.games.map((g) => [g.id, g.winner, g.homeScore ?? null, g.awayScore ?? null]);
  assert.deepEqual(results(b), results(a));
  assert.equal(b.lastEarly, 2026);
  // early signing day (the first Wednesday of December) falls in championship week, and the
  // rest of that week plays on once it's settled
  assert.ok(b.calendar.week >= CAL.footballWeek(E.seasonWeeks(b)) + 1);
});

test('the early signing day stops the week until the user reviews it', () => {
  let w = world();
  CAL.startCalendar(w);
  while (w.phase === 'regular') w = E.act(w, { type: 'advance' });
  assert.equal(w.phase, 'early');
  const week = w.calendar.week;
  assert.deepEqual(CAL.deadlinesToday(w), ['football']);
  // the first Wednesday of December: championship week of a 14-week season
  assert.equal(week, CAL.footballWeek(E.seasonWeeks(w)) + 1);
  w = E.act(w, { type: 'advance' });
  assert.ok(
    w.postseason.titleGames.every((g) => g.winner),
    'the week plays its title games',
  );
  assert.ok(w.calendar.week > week);
  assert.ok(w.signingDay, 'resolving the deadline writes a signing report');
});

test('a calendar year runs football through the playoff, the offseason and a new season', () => {
  let w = world({ playoffSize: 12 });
  CAL.startCalendar(w);
  const seen = new Set(),
    weeks = [];
  for (let i = 0; i < 120 && w.year === 2026; i++) {
    seen.add(w.phase);
    weeks.push(CAL.today(w));
    w = E.act(w, { type: 'advance' });
  }
  // championship week holds early signing day, so its title games play in that same stop
  for (const p of ['regular', 'early', 'playoff', 'transfers', 'final', 'review'])
    assert.ok(seen.has(p), p);
  for (let i = 1; i < weeks.length; i++) assert.ok(weeks[i] >= weeks[i - 1], 'never goes back');
  assert.equal(w.year, 2027);
  assert.equal(w.phase, 'regular');
  assert.equal(w.week, 1);
  assert.ok(w.history.find((h) => h.year === 2026)?.champion);
  // The new season starts in July of the next athletic year.
  assert.equal(w.calendar.year, 2027);
  assert.ok(w.calendar.week <= CAL.footballWeek(1));
});

test('advancing to the next event stops at the season opener, then skips to a deadline', () => {
  let w = world();
  CAL.startCalendar(w);
  assert.match(STOP.nextStop(w).title, /Football season opens/);
  w = E.act(w, { type: 'advance', until: 'event' });
  // the preseason stop: the new schedule and members before a game is played
  assert.equal(w.phase, 'regular');
  assert.equal(w.week, 1);
  assert.equal(CAL.today(w), w.calendar.year * CAL.WEEKS + CAL.footballWeek(1));
  assert.ok(!w.season.games.some((g) => g.winner));
  assert.deepEqual(STOP.reasons(w), ['Football season opens']);
  w = E.act(w, { type: 'advance', until: 'event' });
  assert.equal(w.phase, 'early');
  assert.deepEqual(CAL.deadlinesToday(w), ['football']);
});

test('Sim Game plays the game, even from the preseason, and stops right after it', () => {
  let w = world();
  CAL.startCalendar(w);
  // a new dynasty waits in the week before the opener
  assert.equal(CAL.today(w), CAL.abs(w.year, CAL.footballWeek(1) - 1));
  const game = w.season.games.find(
    (g) => g.week === w.week && (g.home === w.user || g.away === w.user),
  );
  w = E.act(w, CAL.throughGame(CAL.abs(w.year, CAL.footballWeek(game.week)), game.day ?? 5));
  assert.ok(w.season.games.find((g) => g.id === game.id).winner, 'the game is played');
  assert.equal(w.week, 2, 'and the season moves on to the next week');
  assert.ok(!w.season.games.some((g) => g.week === 2 && g.winner), 'nothing past it plays');
});

test('sim to a date plays up to its week and stops early at a deadline', () => {
  const to = CAL.abs(2026, CAL.footballWeek(4));
  for (const dated of [false, true]) {
    let w = world();
    if (dated) CAL.startCalendar(w);
    w = E.act(w, { type: 'advance', to });
    assert.equal(CAL.today(w), to, dated ? 'calendar' : 'phases');
    assert.equal(w.week, 4);
    assert.ok(w.season.games.filter((g) => g.week === 3).every((g) => g.winner));
    assert.ok(w.season.games.filter((g) => g.week === 4).every((g) => !g.winner));
    // A date past early signing day stops there for the user's review.
    w = E.act(w, { type: 'advance', to: CAL.abs(2026, CAL.FOOTBALL_DATES.final) });
    assert.equal(w.phase, 'early');
  }
});

test('calendar dates: deadlines fall on Wednesday, games on Saturday, weekOf inverts dates', () => {
  const w = world(),
    list = CAL.entries(w);
  for (const e of list) {
    const d = CAL.entryDate(e);
    assert.equal(CAL.weekOf(d), e.at, e.title);
    if (e.kind === 'deadline') assert.equal(d.getDay(), 3, e.title);
    if (e.kind === 'game') assert.equal(d.getDay(), 6, e.title);
  }
  const fiscal = list.find((e) => e.title === 'Fiscal year opens');
  assert.equal(CAL.entryDate(fiscal).getMonth(), 6);
  assert.equal(CAL.entryDate(fiscal).getDate(), 1);
});

test('sim to a day stops before that day’s basketball games and plays the ones before it', () => {
  let w = newWorld({
    name: 'Days',
    user: 'Coral Gables',
    seed: 'calendar-days',
    sports: ['football', 'mbb'],
  });
  w = fast(w);
  const mine = (w) => {
    const u = w.hoops.user || w.user;
    return w.hoops.mbb.games.filter((g) => g.h === u || g.a === u);
  };
  // The calendar shows each game on the day the schedule (and Home) lists it.
  const u = w.hoops.user || w.user;
  const s = w.hoops.mbb;
  const entries = CAL.entries(w).filter((e) => e.sport === 'mbb' && e.kind === 'game');
  const games = s.games.filter((g) => (g.h === u || g.a === u) && g.k !== 'x' && g.k !== 't');
  assert.equal(entries.length, games.length);
  entries.forEach((e, i) => assert.equal(e.day, games[i].d, e.title));
  // A week where the user plays twice on different days.
  const weeks = new Map();
  for (const g of mine(w)) weeks.set(g.wk, [...(weeks.get(g.wk) || []), g]);
  // (a week with a deadline stops there first, so pick one without)
  const deadlines = new Set(
    CAL.entries(w)
      .filter((e) => e.kind === 'deadline')
      .map((e) => e.at),
  );
  const [wk, pair] = [...weeks].find(
    ([wk, gs]) =>
      gs.length === 2 && gs[0].d < gs[1].d && !deadlines.has(CAL.abs(w.hoops.mbb.year, wk)),
  );
  const to = CAL.abs(w.hoops.mbb.year, wk);
  for (let i = 0; i < 30 && CAL.today(w) < to; i++)
    w = E.act(w, { type: 'advance', to, day: pair[1].d });
  assert.equal(CAL.today(w), to);
  const week = mine(w).filter((g) => g.wk === wk),
    played = (g) => g.hs !== undefined && g.hs !== null;
  assert.ok(played(week[0]), 'the earlier game is played');
  assert.ok(!played(week[1]), 'the game on the stop day waits');
  assert.equal(CAL.todayDay(w), pair[1].d, 'the calendar stands on the stop day');
  // A watched sim steps a day at a time: the stop day's game plays once that day is passed.
  w = E.act(w, { type: 'advance', to, day: pair[1].d + 1 });
  assert.ok(played(mine(w).filter((g) => g.wk === wk)[1]), 'the day passed plays its game');
  assert.equal(CAL.todayDay(w), pair[1].d + 1);
  // A day already passed is never played again or stepped back to.
  w = E.act(w, { type: 'advance', to, day: pair[1].d });
  assert.equal(CAL.todayDay(w), pair[1].d + 1);
  // Advancing the week starts the next one on its Monday.
  for (let i = 0; i < 5 && CAL.today(w) <= to; i++) w = E.act(w, { type: 'advance' });
  assert.equal(CAL.todayDay(w), 0);
});

test('a Sunday stop includes that Saturday’s football games', () => {
  const to = CAL.abs(2026, CAL.footballWeek(4));
  for (const dated of [false, true]) {
    let w = world();
    if (dated) CAL.startCalendar(w);
    w = E.act(w, { type: 'advance', to, day: 6 });
    assert.ok(
      w.season.games.filter((g) => g.week === 4).every((g) => g.winner),
      String(dated),
    );
    assert.ok(w.season.games.filter((g) => g.week === 5).every((g) => !g.winner));
  }
});

test('simming a playoff round moves the calendar to that round’s week', () => {
  let w = world({ sports: ['football', 'mbb'] });
  for (let i = 0; i < 80 && w.phase !== 'playoff'; i++) w = E.act(w, { type: 'advance' });
  assert.equal(w.phase, 'playoff');
  const start = CAL.today(w);
  for (let i = 0; i < 30 && w.phase === 'playoff' && !E.bracket(w).champion; i++)
    w = E.act(w, { type: 'simulateRound' });
  assert.ok(E.bracket(w).champion, 'the playoff finishes');
  assert.ok(CAL.today(w) >= start + 4, 'the date moves with the rounds');
  assert.equal(CAL.entryDate({ at: CAL.today(w) }).getMonth(), 0, 'the title game is in January');
});

/** Decides games from team grades instead of playing them, to keep the test quick. */
function fast(w) {
  w = structuredClone(w);
  w.settings.simulationMode = 'grades';
  return w;
}

test('portal decisions fall as February begins and signing day early in February', () => {
  for (const year of [2026, 2027, 2028, 2031]) {
    const portal = CAL.weekDay(year, CAL.FOOTBALL_DATES.transfers),
      signing = new Date(+CAL.weekStart(year, CAL.FOOTBALL_DATES.final) + 2 * 864e5);
    assert.equal(portal.getUTCMonth(), portal.getUTCDate() > 20 ? 0 : 1, 'portal ' + portal);
    assert.ok(
      signing.getUTCMonth() === 1 && signing.getUTCDate() <= 14,
      'signing day ' + signing.toISOString(),
    );
  }
});

test('Sim To a playoff round runs the calendar: every sport plays up to that round’s date', () => {
  let w = world({ sports: ['football', 'mbb'] });
  for (let i = 0; i < 80 && !(w.phase === 'playoff' && w.field.length); i++)
    w = E.act(w, { type: 'advance' });
  const hoopsPlayed = (x) => x.hoops.mbb.games.filter((g) => g.hs !== undefined).length,
    before = hoopsPlayed(w),
    start = CAL.today(w);
  for (let i = 0; i < 10 && !CAL.bracketReached(w, 'fbs', 3); i++)
    w = E.act(w, { type: 'simulateTo', bracket: 'fbs', round: 3 });
  assert.ok(CAL.bracketReached(w, 'fbs', 3), 'the semifinals are set');
  assert.ok(!CAL.bracketReached(w, 'fbs', 4), 'the semifinals are not played');
  assert.ok(CAL.today(w) > start, 'the date moves');
  assert.ok(hoopsPlayed(w) > before, 'basketball played its games on the way');
  assert.throws(() => E.act(w, { type: 'simulateTo', bracket: 'fbs', round: 2 }));
  for (let i = 0; i < 10 && !E.bracket(w).champion; i++)
    w = E.act(w, { type: 'simulateTo', bracket: 'fbs', round: 'champion' });
  assert.ok(E.bracket(w).champion, 'Sim To the champion finishes the playoff');
  // basketball's tournament the same way
  for (let i = 0; i < 80 && !w.hoops.mbb.post.ncaa; i++) w = E.act(w, { type: 'advance' });
  for (let i = 0; i < 10 && !CAL.bracketReached(w, 'mbb', 5); i++)
    w = E.act(w, { type: 'simulateTo', bracket: 'mbb', round: 5 });
  assert.ok(CAL.bracketReached(w, 'mbb', 5) && !CAL.bracketReached(w, 'mbb', 6));
  assert.equal(
    CAL.entryDate({ at: CAL.today(w) }).getMonth(),
    3,
    'the national semifinals are in April',
  );
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

test('To Next Stop stops at every postseason step in both sports, as athletic director and commissioner', () => {
  // It played past football's championship week and from February straight to June, over
  // basketball's conference tournaments and the national tournament. Every postseason step on
  // the calendar is a stop of its own, in both modes. (A step's week can move once it is set,
  // as the bowls are dated, so the stops are matched by name.)
  for (const extra of [{}, { commissioner: 'c5' }]) {
    let w = world(extra);
    w = E.act(w, { type: 'setSports', sports: ['football', 'mbb'] });
    const year = w.calendar.year,
      steps = new Set(
        [...CAL.entries(w, year), ...CAL.entries(w, year + 1)]
          .filter((e) => e.kind === 'postseason' && !e.game && !e.detail && e.at > CAL.today(w))
          .filter((e) => CAL.fromAbs(e.at).year === year)
          .map((e) => CAL.SPORT_LABEL[e.sport] + ' ' + e.title.toLowerCase()),
      ),
      stopped = new Set();
    assert.ok(
      [...steps].some((t) => t.startsWith('Football')),
      'football steps',
    );
    assert.ok(
      [...steps].some((t) => t.startsWith('Basketball')),
      'basketball steps',
    );
    for (let i = 0; w.calendar.year === year && i < 200; i++) {
      for (const sp of CAL.deadlinesToday(w))
        w = E.act(
          w,
          sp === 'football' ? { type: 'delegate' } : { type: 'hoopsDelegate', sport: sp },
        );
      w = E.act(w, { type: 'advance', until: 'event' });
      for (const t of STOP.postseasonToday(w)) stopped.add(t);
    }
    for (const t of steps)
      assert.ok(stopped.has(t), (extra.commissioner ? 'commissioner: ' : 'AD: ') + t);
  }
});
