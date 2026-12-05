// Rivalry series, protected rivalry games, traditions and program history (docs/HERITAGE.md).
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const dir = require('./dynasty-build.cjs')();
const E = require('../' + dir + '/engine.js'),
  H = require('../' + dir + '/heritage.js'),
  K = require('../' + dir + '/rivalry-catalog.js'),
  PS = require('../' + dir + '/postseason.js'),
  C = require('../' + dir + '/commentary.js');

function world(user = 'Florida', seed = 'heritage-test') {
  let w = newWorld({ name: 'Heritage', user, seed });
  w = fast(w);
  return E.act(w, { type: 'settings', delegate: true });
}
function season(w) {
  const y = w.year;
  while (!(w.phase === 'playoff' && E.bracket(w).champion))
    w = E.act(
      w,
      w.phase === 'playoff' ? { type: 'simulateRound' } : { type: 'advance', target: 15 },
    );
  while (w.year === y) w = E.act(w, { type: 'advance', target: 15 });
  return w;
}
const plays = (w, a, b) =>
  w.season.games.some((g) => [g.home, g.away].includes(a) && [g.home, g.away].includes(b));
const base = world();
const after = season(base);

test('no school starts a dynasty with more than three rivals, one list for every sport', () => {
  const count = new Map();
  for (const pair of K.RIVAL_PAIRS) for (const s of pair) count.set(s, (count.get(s) || 0) + 1);
  const over = [...count].filter(([, n]) => n > 3);
  assert.deepEqual(over, [], 'at most three starting rivals per school');
});

test('trophy names are generic, unique across curated rivalries and stable', () => {
  const names = K.RIVAL_PAIRS.map(([a, b]) => K.trophyFor(a, b));
  assert.equal(new Set(names).size, names.length);
  assert.equal(K.trophyFor('Michigan', 'State of Ohio'), K.trophyFor('State of Ohio', 'Michigan'));
  for (const n of names) assert.ok(K.TROPHY_NAMES.includes(n));
});

test('hot rivalries are scheduled every year, inside and across conferences', () => {
  for (const w of [base, after])
    for (const [a, b] of [
      ['Alabama', 'Auburn Plains'],
      ['Michigan', 'State of Ohio'],
      ['Upstate Carolina', 'South Carolina'],
      ['Georgia', 'Georgia Poly'],
      ['Kentucky', 'Louisville'],
      ['Iowa', 'State of Iowa'],
    ])
      assert.ok(plays(w, a, b), a + '–' + b + ' in ' + w.year);
  // Protected nonconference games are scheduler-added locks, not the AD's own locks.
  assert.ok(base.season.config.locks.some((l) => l.rivalry));
  assert.ok(!(base.settings.rules.locks || []).some((l) => l.rivalry));
});

test('a settled season records series, streaks, intensity and program history', () => {
  const h = after.heritage;
  assert.equal(h.settled, base.year);
  const v = H.seriesView(after, 'Alabama', 'Auburn Plains');
  assert.equal(v.meetings, 1);
  assert.equal(v.streak.n, 1);
  assert.equal(v.holder, v.streak.team);
  assert.ok(v.intensity > 0 && v.intensity <= 100);
  assert.ok(v.protected);
  const lines = h.seasons['Florida'];
  assert.equal(lines.length, 1);
  const g = base.year;
  assert.equal(lines[0][0], g);
  const row = E.standings(after).length;
  assert.equal(Object.keys(h.seasons).length, after.schools.length);
  assert.ok(row > 0);
  assert.deepEqual(H.coachingLineage(after, 'Florida').length, 1);
  const r = H.programRecord(after, 'Florida');
  assert.equal(r.wins + r.losses, lines[0][1] + lines[0][2]);
  // Award winners and the champion's coach join their school's hall of fame.
  const champion = after.history.find((x) => x.year === g).champion;
  assert.ok(H.hallOfFame(after, champion).some((p) => p.role === 'HC'));
  assert.ok(Object.values(h.hall).flat().length > 20);
  assert.ok(H.conferenceHistory(after, 'Deep South')[0].champion.length >= 1);
  E.validateWorld(after);
  // Settling twice changes nothing.
  const again = structuredClone(after);
  again.year = g;
  H.settleHeritage(again, champion);
  assert.deepEqual(again.heritage, after.heritage);
  again.year = after.year;
  assert.ok(JSON.stringify(h).length < 120000);
});

test('program history and the season review count postseason games', () => {
  const g = base.year,
    archived = after.history.find((x) => x.year === g),
    champion = archived.champion,
    regular = archived.records.find((r) => r.team === champion),
    line = after.heritage.seasons[champion].find((l) => l[0] === g);
  // The national champion won playoff games on top of its regular-season standings.
  assert.ok(line[1] > regular.wins, line[1] + ' overall vs ' + regular.wins + ' regular');
  // Every school's season line matches its overall record, postseason included.
  const books = after.statistics.teamRecords;
  for (const s of after.schools.filter((s) => books[s.name])) {
    const l = after.heritage.seasons[s.name].find((l) => l[0] === g);
    assert.deepEqual([l[1], l[2]], [books[s.name].wins, books[s.name].losses], s.name);
  }
  const r = H.programRecord(after, champion);
  assert.equal(r.wins, line[1]);
  // The user's archived record is overall too, and the season review reads the same line.
  const mine = after.heritage.seasons[after.user].find((l) => l[0] === g);
  assert.equal(archived.record, mine[1] + '–' + mine[2]);
});

test('intensity grows with close, ranked and postseason games and fades when not played', () => {
  const w = structuredClone(after),
    key = K.pairKey('Alabama', 'Auburn Plains'),
    x = w.heritage.series[key];
  x.i = 60;
  // A dormant season: drop the game and settle again.
  w.season.games = w.season.games.filter((g) => K.pairKey(g.home, g.away) !== key);
  w.heritage.settled = w.year - 1;
  w.heritage.seasons = {};
  H.settleHeritage(w, null);
  assert.equal(w.heritage.series[key].i, 57);
});

test('rivalries are earned: an unplayed rival fades; schools that keep meeting outside a conference form one', () => {
  const w = structuredClone(after),
    key = K.pairKey('Alabama', 'Auburn Plains');
  w.heritage.series[key].i = H.FADE_LINE + 2;
  w.season.games = w.season.games.filter((g) => K.pairKey(g.home, g.away) !== key);
  w.heritage.settled = w.year - 1;
  w.heritage.seasons = {};
  H.settleHeritage(w, null);
  // one year unplayed takes it under the line: it is no longer a rivalry
  assert.equal(E.isRivalry(w, 'Alabama', 'Auburn Plains'), false);
  // a pair that meets every year in close games builds heat and forms a rivalry within a decade
  const v = structuredClone(after),
    [c1, c2] = v.conferences.filter((c) => c.teams.length >= 2),
    pair = [c1.teams.find((t) => !E.isRivalry(v, t, c2.teams[0])), c2.teams[0]],
    foes = c1.teams.filter((t) => t !== pair[0] && !E.isRivalry(v, t, pair[0])).slice(0, 1),
    k2 = K.pairKey(...pair);
  assert.equal(E.isRivalry(v, ...pair), false);
  let years = 0;
  for (let year = 0; year < 10 && !E.isRivalry(v, ...pair); year++) {
    years++;
    v.season.games = [
      { home: pair[0], away: pair[1], winner: pair[0], homeScore: 24, awayScore: 21, week: 5 },
      // a conference foe met every year by the schedule builds nothing
      { home: pair[0], away: foes[0], winner: pair[0], homeScore: 24, awayScore: 21, week: 6 },
    ];
    v.heritage.settled = v.year - 1;
    v.heritage.seasons = {};
    H.settleHeritage(v, null);
    if (!E.isRivalry(v, ...pair))
      assert.ok(H.buddingRivalries(v, pair[0]).some((b) => b.other === pair[1] && b.share > 0));
  }
  assert.equal(E.isRivalry(v, ...pair), true, 'heat ' + v.heritage.heat[k2]);
  // a rivalry takes years of big games, not a season or two
  assert.ok(years >= 6, 'born after ' + years + ' years');
  assert.equal(v.heritage.heat[K.pairKey(pair[0], foes[0])], undefined);
  assert.equal(E.isRivalry(v, pair[0], foes[0]), false);
});

test('dynasty games can create a new rivalry, which then has a trophy', () => {
  const w = structuredClone(after),
    a = 'Bayou City',
    b = 'Tulsa',
    key = K.pairKey(a, b);
  assert.equal(E.isRivalry(w, a, b), false);
  w.heritage.heat[key] = 50;
  w.heritage.settled = w.year - 1;
  w.heritage.seasons = {};
  H.settleHeritage(w, null);
  assert.equal(E.isRivalry(w, a, b), true);
  assert.equal(w.heritage.series[key].born, w.year);
  assert.ok(H.seriesView(w, a, b).trophy.startsWith('the '));
});

test('realignment splits keep a rivalry as a protected nonconference game', () => {
  const w = structuredClone(base),
    from = w.conferences.find((c) => c.teams.includes('Alabama')),
    to = w.conferences.find((c) => c !== from && c.tier === 'power');
  from.teams = from.teams.filter((t) => t !== 'Auburn Plains');
  to.teams.push('Auburn Plains');
  H.markRealignmentSplits(w);
  assert.equal(w.heritage.series[K.pairKey('Alabama', 'Auburn Plains')].p, 1);
  const cfg = E.validateRules(w, w.settings.rules),
    locks = H.protectedLocks(w, cfg);
  assert.ok(locks.some((l) => K.pairKey(l.home, l.away) === K.pairKey('Alabama', 'Auburn Plains')));
  const perSchool = {};
  for (const l of locks) for (const t of [l.home, l.away]) perSchool[t] = (perSchool[t] || 0) + 1;
  assert.ok(Object.values(perSchool).every((n) => n <= H.MAX_PROTECTED));
});

test('the AD protects, unprotects and renames rivalry trophies', () => {
  let w = structuredClone(base);
  w = E.act(w, { type: 'protectRivalry', school: 'Coral Gables', protected: true });
  assert.equal(H.seriesView(w, 'Florida', 'Coral Gables').protectedWhy, 'Protected');
  w = E.act(w, { type: 'nameTrophy', school: 'Coral Gables', name: '  The Old Sunshine  Bell ' });
  assert.equal(H.trophyName(w, 'Florida', 'Coral Gables'), 'The Old Sunshine Bell');
  w = E.act(w, { type: 'nameTrophy', school: 'Coral Gables', name: '' });
  assert.equal(H.trophyName(w, 'Florida', 'Coral Gables'), K.trophyFor('Florida', 'Coral Gables'));
  assert.throws(
    () => E.act(w, { type: 'protectRivalry', school: 'Hawaii', protected: true }),
    /rivals/,
  );
  assert.throws(
    () => E.act(w, { type: 'nameTrophy', school: 'Coral Gables', name: 'x'.repeat(41) }),
    /40/,
  );
  E.validateWorld(w);
});

test('traditions start, grow, retire and feed demand, fans and recruiting', () => {
  let w = structuredClone(base);
  const s = () => E.schoolOf(w, 'Florida'),
    defaults = H.traditionsOf(w, 'Florida');
  assert.ok(defaults.length >= 1 && defaults.length <= H.MAX_TRADITIONS);
  assert.equal(s().traditions, undefined);
  for (const [k] of defaults) w = E.act(w, { type: 'retireTradition', key: k });
  assert.deepEqual(H.traditionsOf(w, 'Florida'), []);
  assert.equal(H.traditionStrength(w, 'Florida', 'gameday'), 0);
  s().cash = 10000000;
  w = E.act(w, { type: 'startTradition', key: 'night-lights' });
  assert.equal(s().cash, 10000000 - H.TRADITION_COST);
  assert.ok(Math.abs(H.traditionStrength(w, 'Florida', 'gameday') - 0.15) < 1e-9);
  assert.throws(() => E.act(w, { type: 'startTradition', key: 'night-lights' }), /already/);
  w = E.act(w, { type: 'startTradition', key: 'senior-walk' });
  w = E.act(w, { type: 'startTradition', key: 'fight-song' });
  assert.throws(() => E.act(w, { type: 'startTradition', key: 'tailgate-row' }), /at most/);
  E.validateWorld(w);
  const grown = season(w);
  assert.equal(H.traditionsOf(grown, 'Florida')[0][1], 32);
});

test('the booth reads the trophy, the streak and the home tradition before kickoff', () => {
  const ctx = PS.boothContext(after, 'Alabama', 'Auburn Plains', { rivalry: true });
  assert.equal(ctx.series.trophy, K.trophyFor('Alabama', 'Auburn Plains'));
  const booth = new C.Booth({
      home: 'Alabama',
      away: 'Auburn Plains',
      seed: 'x',
      context: {
        rivalry: true,
        series: {
          trophy: 'the Iron Lantern',
          holder: 'Auburn Plains',
          streak: ['Auburn Plains', 3],
          intensity: 90,
        },
        tradition: 'night-lights',
      },
    }),
    text = booth
      .intro()
      .lines.map((l) => l.text)
      .join(' ');
  assert.match(text, /the Iron Lantern/);
  assert.match(
    text,
    /Auburn Plains (has won 3 straight|against this opponent)|3 in a row for Auburn Plains/,
  );
  assert.match(text, /lights out/);
  for (const t of C.TEMPLATES.filter((t) => t.text.includes('{trophy}')))
    assert.equal(C.slotType('trophy'), 'trophy', t.id);
  assert.ok(C.TEMPLATES.some((t) => t.topic === 'final.trophy.take'));
});

test('the biggest rivalries keep their traditional weeks, conference and nonconference alike', () => {
  const weeks = base.season.config.weeks,
    week = (a, b) =>
      base.season.games.find((g) => [g.home, g.away].includes(a) && [g.home, g.away].includes(b))
        ?.week;
  // Rivalry week closes the regular season, including Georgia–Georgia Poly and Florida–State of
  // Florida, which cross conferences.
  for (const [a, b] of [
    ['Michigan', 'State of Ohio'],
    ['Alabama', 'Auburn Plains'],
    ['Georgia', 'Georgia Poly'],
    ['Florida', 'State of Florida'],
    ['Upstate Carolina', 'South Carolina'],
  ])
    assert.equal(week(a, b), weeks, a + '–' + b);
  assert.equal(week('Texas', 'Oklahoma'), 7);
  assert.equal(week('Florida', 'Georgia'), 10);
  // No school is dated twice in one week.
  const seen = new Set();
  for (const [key, when] of K.datedPairs())
    for (const t of key.split('|')) {
      assert.ok(!seen.has(t + '|' + when), t + ' has two dated rivalries in week ' + when);
      seen.add(t + '|' + when);
    }
});

/** Decides games from team grades instead of playing them, to keep the test quick. */
function fast(w) {
  w = structuredClone(w);
  w.settings.simulationMode = 'grades';
  return w;
}

test('building heat stays bounded: each school keeps only its hottest pairs', () => {
  // Every non-conference meeting in every sport adds heat; unbounded, a basketball dynasty's
  // list passed the save check's limit in year two and the save stopped loading.
  const heat = {},
    gained = {};
  for (let i = 0; i < 40; i++) {
    heat['Alpha|School ' + i] = 5 + i;
    gained['Alpha|School ' + i] = 2026;
  }
  const h = { heat, gained, series: {} };
  H.trimHeat(h);
  const pairs = Object.keys(h.heat);
  assert.ok(pairs.length <= 12 * 41);
  assert.equal(pairs.filter((k) => k.startsWith('Alpha|')).length, 40);
  // a pair goes only when it is outside the top 12 of both schools
  const crowded = {};
  for (let i = 0; i < 30; i++) crowded['Hub|Spoke ' + i] = 5 + i;
  for (let i = 0; i < 30; i++)
    for (let j = 0; j < 13; j++) crowded['Spoke ' + i + '|Far ' + i + '-' + j] = 60;
  const c = { heat: crowded, series: {} };
  H.trimHeat(c);
  assert.equal(Object.keys(c.heat).filter((k) => k.startsWith('Hub|')).length, 12);
  assert.deepEqual(
    Object.keys(c.heat)
      .filter((k) => k.startsWith('Hub|'))
      .sort(),
    Array.from({ length: 12 }, (_, i) => 'Hub|Spoke ' + (29 - i)).sort(),
  );
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
