const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { E, load } = require('../scripts/football-test-build.cjs')();
const PS = load('postseason.js');
const dir = require('./dynasty-build.cjs')();
const S = require(path.resolve(dir, 'broadcast-show.js')),
  { TROPHY_NAMES } = require(path.resolve(dir, 'rivalry-catalog.js')),
  data = require('../lib/dynasty/data.json');

const schools = data.schools.map((s) => s.name),
  events = [
    ...PS.BOWL_NAMES,
    ...new Set(Object.values(data.alignments).flatMap((a) => Object.keys(a))),
  ].map((e, i) => (i < PS.BOWL_NAMES.length ? e : e + ' Championship')),
  input = { schools, trophies: TROPHY_NAMES, events },
  catalog = S.showCatalog(input),
  ids = new Set(catalog.map((l) => l.id)),
  known = { schools: new Set(schools), trophies: new Set(TROPHY_NAMES), events: new Set(events) };

function rng(seed) {
  let h = seed >>> 0;
  return () => (h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 2 ** 32;
}
const STAGES = ['regular', 'neutral', 'title', 'bowl', 'playoff', 'semifinal', 'championship'];
function randomGame(r, custom = false) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const home = custom ? 'Team Builder U' : pick(schools),
    away = pick(schools.filter((s) => s !== home)),
    stage = pick(STAGES),
    rec = () => {
      const w = Math.floor(r() * 12);
      return [w, Math.floor(r() * (12 - w))];
    },
    rivalry = r() < 0.4;
  return {
    home,
    away,
    known,
    context: {
      stage,
      event:
        stage === 'bowl' ? pick(PS.BOWL_NAMES) : stage === 'title' ? 'SEC Championship' : undefined,
      ranks: Object.fromEntries(
        [home, away].filter(() => r() < 0.5).map((t) => [t, 1 + Math.floor(r() * 25)]),
      ),
      records: r() < 0.8 ? { [home]: rec(), [away]: rec() } : undefined,
      rivalry,
      trophy:
        rivalry && r() < 0.8 ? (r() < 0.9 ? pick(TROPHY_NAMES) : 'the Custom Cup') : undefined,
      holder: rivalry && r() < 0.7 ? pick([home, away]) : undefined,
      intensity: Math.floor(r() * 100),
      renewed: r() < 0.15,
      seed: String(r()),
    },
  };
}
const randomResult = (r) => {
  const a = Math.floor(r() * 50),
    b = Math.floor(r() * 50);
  return {
    homeScore: a === b ? a + 3 : a,
    awayScore: b,
    overtime: r() < 0.1,
    deficit: Math.floor(r() * 21),
    highlights: [3, 40].slice(0, Math.floor(r() * 3)),
  };
};

test('every line the open and close can say is in the voice catalog', () => {
  const r = rng(7);
  for (let i = 0; i < 4000; i++) {
    const g = randomGame(r, i % 10 === 0);
    for (const l of [
      ...S.showLines(S.introShow(g)),
      ...S.showLines(S.outroShow(g, randomResult(r))),
    ])
      assert.ok(ids.has(l.id), 'not in the catalog: ' + l.id + ' ' + l.text);
  }
});

test('voiced lines are whole sentences with no numbers or slots to stitch', () => {
  assert.equal(ids.size, catalog.length, 'line ids are unique');
  for (const l of catalog) {
    assert.match(l.text, /^[A-Z].*[.!?]$/, l.id);
    assert.doesNotMatch(l.text, /[{}]/, l.id);
    // Digits only inside names (Big 12, Pac-12), never a score, record or rank.
    const bare = l.text.replace(/Big 12|Pac-12/g, '');
    assert.doesNotMatch(bare, /\d/, l.id);
  }
  // School, trophy and event lines are rendered for every subject.
  const perSchool = S.SHOW_LINES.filter((g) => g.kind === 'school').reduce(
    (n, g) => n + g.texts.length,
    0,
  );
  assert.equal(catalog.filter((l) => l.id.endsWith('|Alabama')).length, perSchool);
});

test('schools outside the library get the generic lines instead of their name', () => {
  const r = rng(11);
  for (let i = 0; i < 300; i++) {
    const g = randomGame(r, true);
    for (const l of [
      ...S.showLines(S.introShow(g)),
      ...S.showLines(S.outroShow(g, randomResult(r))),
    ])
      assert.doesNotMatch(l.text, /Team Builder U|Custom Cup/, l.id);
  }
});

test('scripts are short: open, stakes and kickoff; final, one highlight and the wrap-up', () => {
  const r = rng(3);
  for (let i = 0; i < 200; i++) {
    const g = randomGame(r),
      res = randomResult(r);
    assert.deepEqual(S.introShow(g), S.introShow(g));
    const intro = S.introShow(g),
      outro = S.outroShow(g, res);
    assert.equal(intro[0].cam, 'flyover');
    assert.match(intro[intro.length - 1].line.id, /^kickoff#/);
    assert.equal(intro.length, 3);
    assert.equal(outro[0].graphic, 'final');
    assert.match(outro[outro.length - 1].line.id, /^wrap/);
    assert.equal(
      outro.filter((b) => b.cam === 'highlight').length,
      Math.min(1, res.highlights.length),
    );
  }
});

test('the result line and the wrap-up fit the game', () => {
  const g = (context) => ({ home: 'Auburn Plains', away: 'Alabama', context });
  const res = (h, a, more = {}) => ({
    homeScore: h,
    awayScore: a,
    overtime: false,
    deficit: 0,
    highlights: [],
    ...more,
  });
  assert.equal(S.winKey(g({}), res(35, 29, { overtime: true })), 'win.overtime');
  assert.equal(S.winKey(g({}), res(31, 28, { deficit: 17 })), 'win.comeback');
  assert.equal(S.winKey(g({ ranks: { Alabama: 3 } }), res(24, 20)), 'win.upset');
  assert.equal(
    S.winKey(g({ ranks: { Alabama: 3, 'Auburn Plains': 8 } }), res(24, 21)),
    'win.close',
  );
  assert.equal(S.winKey(g({}), res(49, 10)), 'win.blowout');
  assert.equal(S.winKey(g({}), res(21, 0)), 'win.shutout');
  const rivalry = { rivalry: true, trophy: 'the Iron Bell', holder: 'Alabama' };
  assert.deepEqual(S.wrapKey(g(rivalry), res(20, 17)), ['wrap.take', 'Auburn Plains']);
  assert.deepEqual(S.wrapKey(g(rivalry), res(17, 20)), ['wrap.keep', 'Alabama']);
  assert.deepEqual(S.wrapKey(g({ stage: 'championship' }), res(17, 20)), [
    'wrap.champion',
    'Alabama',
  ]);
  assert.deepEqual(
    S.wrapKey(g({ records: { 'Auburn Plains': [5, 0], Alabama: [3, 2] } }), res(30, 20)),
    ['wrap.unbeaten', 'Auburn Plains'],
  );
  assert.deepEqual(
    S.wrapKey(g({ records: { 'Auburn Plains': [5, 0], Alabama: [3, 2] } }), res(20, 30)),
    ['wrap.firstloss', 'Auburn Plains'],
  );
  assert.equal(S.stateKey(undefined, [0, 0]), 'state.opener');
  assert.equal(S.stateKey(4, [6, 1]), 'state.top5');
  assert.equal(S.stateKey(undefined, [5, 0]), 'state.unbeaten');
  assert.equal(S.stateKey(undefined, [0, 3]), 'state.winless');
});

test('showContext reads records, ranks and the trophy as of kickoff', () => {
  const w = newWorld({
    name: 'Show context',
    user: 'Auburn Plains',
    seed: 'show',
  });
  const games = w.season.games
    .filter((g) => [g.home, g.away].includes('Auburn Plains'))
    .sort((a, b) => a.week - b.week);
  assert.ok(games.length >= 3);
  // Auburn wins its first two, then we look at the third game, which is also "played".
  for (const g of games.slice(0, 3)) {
    g.winner = 'Auburn Plains';
    g.homeScore = g.home === 'Auburn Plains' ? 28 : 14;
    g.awayScore = g.home === 'Auburn Plains' ? 14 : 28;
  }
  const g = games[2],
    c = PS.showContext(w, { id: g.id, year: w.year, week: g.week, home: g.home, away: g.away });
  assert.deepEqual(c.records['Auburn Plains'], [2, 0]);
  assert.equal(c.stage, g.neutral ? 'neutral' : 'regular');
  const iron = PS.showContext(w, {
    id: 'x',
    year: w.year,
    week: 13,
    home: 'Auburn Plains',
    away: 'Alabama',
  });
  assert.equal(iron.rivalry, true);
  assert.ok(TROPHY_NAMES.includes(iron.trophy));
  const past = PS.showContext(w, {
    id: 'y',
    year: w.year - 3,
    week: 5,
    home: 'Auburn Plains',
    away: 'Georgia',
  });
  assert.equal(past.records, undefined);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
