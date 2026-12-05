const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { E, F, load } = require('../scripts/football-test-build.cjs')();
const P = load('passing-matchups.js');
const base = newWorld({
  name: 'Realism invariants',
  user: 'Coral Gables',
  seed: 'realism-tests',
});
// a match copies what it needs from the world, so each one only needs its own seed
const fresh = (seed) => {
  const w = { ...base, seed };
  return F.startMatch(w, {
    id: 'realism-game',
    home: 'Coral Gables',
    away: 'Florida',
    week: 1,
    kind: 'nonconference',
    winner: null,
  });
};
test('coverage responsibilities distinguish deep seams from flat routes, not just man and zone labels', () => {
  const c2 = E.FOOTBALL_DEFENSE.find((x) => x.coverageId === 'cover-2' && !x.pressure),
    q = E.FOOTBALL_DEFENSE.find((x) => x.coverageId === 'cover-4' && !x.pressure),
    deep = { name: 'seam', lane: 'seam', depth: 23 },
    flat = { name: 'flat', lane: 'outside', depth: 2 };
  assert.ok(P.coverageWindow(deep, c2, 25).open > P.coverageWindow(deep, q, 25).open);
  assert.ok(P.coverageWindow(flat, c2, 25).open < P.coverageWindow(flat, q, 25).open);
});
test('Slant/Flat and Stick have different actual receiver assignments', () => {
  const slant = E.FOOTBALL_PLAYS.find((x) => x.concept === 'slant-flat'),
    stick = E.FOOTBALL_PLAYS.find((x) => x.concept === 'stick');
  assert.notDeepEqual(P.routeAssignment(slant, 0, 'WR'), P.routeAssignment(stick, 0, 'WR'));
  assert.notEqual(P.routeAssignment(slant, 1, 'WR').depth, P.routeAssignment(stick, 1, 'WR').depth);
});
// Behind late, a side plays to score however far behind it is and uses its timeouts.
test('however far behind, a side late stops the clock on defense to get the ball back', () => {
  const m = fresh('blowout-sportsmanship');
  m.quarter = 4;
  m.clock = 90;
  m.homeScore = 56;
  m.awayScore = 0;
  m.phase = 'kickoff';
  m.kickTeam = m.away;
  m.possession = m.home;
  F.stepMatch(m);
  assert.equal(m.events.at(-1).type, 'kickoff');
  m.phase = 'scrimmage';
  m.clockRunning = true;
  m.possession = m.home;
  m.down = 1;
  m.distance = 10;
  m.spot = 25;
  m.twoMinute = ['4'];
  const before = m.timeouts[m.away];
  F.stepMatch(m);
  assert.equal(m.timeouts[m.away], before - 1);
});
test('both sides can use automatic late-game defensive timeouts without a user-team disadvantage', () => {
  for (const defender of ['Coral Gables', 'Florida']) {
    const m = fresh('clock-symmetry-' + defender);
    m.quarter = 4;
    m.clock = 90;
    m.twoMinute = ['4'];
    m.phase = 'scrimmage';
    m.clockRunning = true;
    m.possession = defender === m.home ? m.away : m.home;
    m.homeScore = defender === m.home ? 7 : 14;
    m.awayScore = defender === m.away ? 7 : 14;
    const before = m.timeouts[defender];
    F.stepMatch(m);
    assert.equal(m.timeouts[defender], before - 1);
  }
});
test('a comfortable second-half lead prefers clock and run management without changing the recorded score', () => {
  let runs = 0,
    neutral = 0;
  for (let i = 0; i < 80; i++)
    for (const leading of [false, true]) {
      const m = fresh('lead-strategy-' + i);
      m.quarter = 3;
      m.clock = 600;
      m.phase = 'scrimmage';
      m.possession = m.home;
      m.clockRunning = true;
      m.down = 1;
      m.distance = 10;
      m.spot = 25;
      m.homeScore = leading ? 42 : 7;
      m.awayScore = 7;
      F.stepMatch(m);
      const e = m.events.at(-1),
        call = E.FOOTBALL_PLAYS.find((x) => x.name === e.offenseCall);
      if (leading) {
        runs += Number(call?.kind === 'run');
        assert.ok(e.clock <= 564);
      } else neutral += Number(call?.kind === 'run');
    }
  assert.ok(runs > neutral + 12);
});
test('offensive play totals exclude punts and field-goal attempts and all points remain event-derived', () => {
  const m = fresh('offensive-plays-measure');
  F.simulateMatch(m, 'game');
  const b = F.matchBox(m, true);
  for (const name of [m.home, m.away]) {
    const total = E.boxTotals(b, name);
    assert.equal(
      b.summary.plays[name],
      E.stat(total, 'passAttempts') + E.stat(total, 'rushAttempts'),
    );
    assert.equal(
      m.snaps[name] - b.summary.plays[name],
      E.stat(total, 'punts') + E.stat(total, 'fieldGoalAttempts'),
    );
    assert.equal(E.points(total), name === m.home ? m.homeScore : m.awayScore);
  }
});

test('an explicit user hurry-up choice can override the coach slowing a comfortable lead', () => {
  const m = fresh('user-pace-control');
  m.quarter = 3;
  m.clock = 600;
  m.phase = 'scrimmage';
  m.possession = m.user;
  m.homeScore = 42;
  m.awayScore = 7;
  m.clockRunning = true;
  F.stepMatch(m, {
    offense: E.FOOTBALL_PLAYS.find((x) => x.concept === 'slant-flat').id,
    tempo: 'hurry',
  });
  assert.equal(m.events.at(-1).clock, 578); // 22-second hurry-up runoff
});

test('backs carry the running game: few option offenses and the feature back gets the carries', () => {
  // Only a handful of head coaches run the option, as in college football.
  const offenses = base.schools.map((s) => E.teamScheme(base, s.name).offense),
    option = offenses.filter((o) => o === 'option').length;
  assert.ok(option / offenses.length < 0.1, `${option} of ${offenses.length} run the option`);
  // Across a set of games, quarterbacks take a fraction of the carries backs do.
  const pairs = [
    ['Coral Gables', 'Florida'],
    ['Georgia', 'Alabama'],
    ['Ohio State', 'Michigan'],
    ['Texas', 'Oklahoma'],
    ['Oregon', 'Washington'],
    ['Clemson', 'South Carolina'],
  ].filter(
    ([a, b]) => base.schools.some((s) => s.name === a) && base.schools.some((s) => s.name === b),
  );
  let qb = 0,
    rb = 0,
    lead = 0;
  pairs.forEach(([home, away], i) => {
    const w = structuredClone(base);
    w.seed = 'carries-' + i;
    const m = F.startMatch(w, {
      id: 'carries-' + i,
      home,
      away,
      week: 1,
      kind: 'nonconference',
      winner: null,
    });
    F.simulateMatch(m, 'game');
    const b = F.matchBox(m, false);
    for (const side of [home, away]) {
      const backs = b.lines
        .filter((l) => l[3] === side && l[2] === 'RB')
        .map((l) => E.stat(l[4], 'rushAttempts'))
        .sort((x, y) => y - x);
      rb += backs.reduce((n, x) => n + x, 0);
      lead += backs[0] || 0;
      qb += b.lines
        .filter((l) => l[3] === side && l[2] === 'QB')
        .reduce((n, l) => n + E.stat(l[4], 'rushAttempts'), 0);
    }
  });
  assert.ok(pairs.length >= 4, 'test games ' + pairs.length);
  assert.ok(qb < rb * 0.6, `QB carries ${qb} vs RB ${rb}`);
  assert.ok(lead > rb * 0.55, `feature backs ${lead} of ${rb} RB carries`);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}

/** A season's sample of simulated games, played once and shared by the tests that read them. */
const season = () =>
  (season.games ??= base.season.games
    .filter((_, i) => i % 20 === 0)
    .map((g) =>
      F.simulateMatch(F.startMatch(structuredClone(base), { ...g, winner: null }), 'game'),
    ));

test("a season's simulated scores stay inside the real range", () => {
  const real = require('../lib/dynasty/football-game-baseline.json'),
    points = [],
    margins = [];
  let flags = 0;
  for (const m of season()) {
    flags += Object.values(m.penalties).reduce((n, p) => n + p.count, 0);
    points.push(m.homeScore, m.awayScore);
    margins.push(Math.abs(m.homeScore - m.awayScore));
  }
  const mean = (a) => a.reduce((n, x) => n + x, 0) / a.length;
  assert.ok(Math.max(...points) <= real.teamPoints.max, 'most points ' + Math.max(...points));
  assert.ok(
    Math.abs(mean(points) - real.teamPoints.mean) < 4,
    'points a team ' + mean(points).toFixed(1),
  );
  assert.ok(mean(margins) < real.absoluteMargin.mean + 3, 'margin ' + mean(margins).toFixed(1));
  assert.ok(
    margins.filter((x) => x >= 35).length / margins.length < real.blowout35Fraction + 0.05,
    'routs of 35 or more',
  );
  const perTeam = flags / (season().length * 2);
  assert.ok(Math.abs(perTeam - real.teamPenalties.mean) < 1.5, 'flags a team ' + perTeam);
});

test('a flag on a running clock starts it again on the ready signal, unless the pass fell incomplete', () => {
  // NCAA: the walk-off stops the clock, and it runs again from the referee's ready signal when the
  // down would have let it run; the next snap comes at the offense's pace from there, never with
  // the clock frozen till the snap
  const SNAPS = new Set(['run', 'completion', 'incomplete', 'interception', 'sack', 'scramble']);
  let seen = 0;
  for (const m of season())
    m.events.forEach((e, i) => {
      const was = m.events[i - 1],
        next = m.events[i + 1];
      if (
        e.type !== 'penalty' ||
        /interference/i.test(e.text) ||
        ![1, 3].includes(e.quarter) ||
        !was ||
        !['run', 'completion'].includes(was.type) ||
        was.offense !== e.offense ||
        !next ||
        !SNAPS.has(next.type) ||
        next.quarter !== e.quarter ||
        next.offense !== e.offense
      )
        return;
      seen++;
      // the up-tempo pace less the ten seconds to spot the ball, at the least
      assert.ok(e.clock - next.clock >= 14, `${e.text} at ${e.clock}, next snap at ${next.clock}`);
    });
  assert.ok(seen >= 10, 'flags on a running clock in the sample: ' + seen);
});

test('behind before the clock is in the game, a staff goes up-tempo, not the two-minute sprint', () => {
  const FV = load('live/football-value.js'),
    m = fresh('up-tempo');
  m.phase = 'scrimmage';
  m.quarter = 3;
  m.clock = 600;
  m.possession = m.away;
  m.homeScore = 24;
  m.awayScore = 3;
  const between = F.staffRunoff(m, m.away);
  assert.ok(between >= FV.TEMPO_BETWEEN.hurry, 'seconds between snaps ' + between);
});

test('no snap comes before the officials have spotted the ball, however fast the offense goes', () => {
  const m = fresh('ready-spot');
  m.phase = 'scrimmage';
  m.quarter = 4;
  m.clock = 600;
  m.clockRunning = true;
  m.twoMinute = ['4'];
  m.possession = m.away;
  m.homeScore = 35;
  m.awayScore = 7;
  m.timeouts = { [m.home]: 0, [m.away]: 0 };
  m.spot = 40;
  // four scores down with ten minutes left: no huddle, every snap
  assert.ok(F.staffRunoff(m, m.away) < 10);
  F.stepMatch(m);
  assert.equal(m.events.at(-1).clock, 590);
});

test('a throw, a catch and a kick read the man against the league average, whatever scale the ratings sit on', () => {
  // every player in the country rated 25 points lower: the same game, so the same passing
  const lower = structuredClone(base);
  for (const p of lower.players) p.ratings = p.ratings.map((x) => x - 25);
  const norms = F.leagueNorms(base),
    lowered = F.leagueNorms(lower);
  assert.ok(Math.abs(norms.QB.shortAccuracy - lowered.QB.shortAccuracy - 25) < 0.5);
  const games = base.season.games
      .filter((g) => E.footballDivision(g.home) === 'FBS' && E.footballDivision(g.away) === 'FBS')
      .slice(0, 10),
    passing = (w) => {
      let completions = 0,
        attempts = 0,
        points = 0;
      for (const g of games) {
        const m = F.simulateMatch(F.startMatch(structuredClone(w), { ...g, winner: null }), 'game');
        for (const s of [m.home, m.away]) {
          const t = F.teamTotal(m, s);
          completions += E.stat(t, 'completions');
          attempts += E.stat(t, 'passAttempts');
        }
        points += m.homeScore + m.awayScore;
      }
      return { completion: completions / attempts, points: points / games.length / 2 };
    },
    usual = passing(base),
    low = passing(lower);
  assert.ok(
    Math.abs(usual.completion - low.completion) < 0.03,
    `completions ${usual.completion.toFixed(3)} and ${low.completion.toFixed(3)}`,
  );
  assert.ok(
    Math.abs(usual.points - low.points) < 4,
    `points ${usual.points.toFixed(1)} and ${low.points.toFixed(1)}`,
  );
});
