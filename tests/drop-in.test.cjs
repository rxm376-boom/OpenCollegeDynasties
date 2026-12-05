// Mid-season drop-ins: a universe file can carry a real season in progress. A dynasty made from it
// replays the played games with their real scores and box scores, so standings and money come
// from them, lays the real polls on top, and hands the player the next real game.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const ST = require('../' + out + '/statistics.js');
const CAL = require('../' + out + '/calendar.js');
const CHECK = require('../' + out + '/league-check.js');
const SF = require('../' + out + '/save-format.js');

// A "real" season: another seed's schedule, with made-up final scores for its first four weeks
// (through Sunday, September 20) and a real box score for Texas's opener.
E.activateSchools([], false, undefined);
const source = newWorld({ name: 'source', user: 'Texas', seed: 'real-life', fcs: false });
const games = source.season.games.map((g, i) => {
  const x = { h: g.home, a: g.away, week: g.week };
  if (g.neutral) x.n = true;
  if (g.week <= 4) {
    x.hs = 14 + (i % 23);
    x.as = 10 + (i % 19);
    if (x.hs === x.as) x.hs += 3;
  }
  return x;
});
const opener = games
  .filter((g) => g.h === 'Texas' || g.a === 'Texas')
  .sort((a, b) => a.week - b.week)[0];
const texasSide = opener.h === 'Texas' ? 0 : 1;
// Texas won 45–3.
[opener.hs, opener.as] = texasSide ? [3, 45] : [45, 3];
const file = {
  format: 'cfb-dynasty-universe',
  year: 2026,
  name: 'Real season',
  schools: [],
  season: {
    through: '2026-09-20',
    football: {
      weeks: source.season.config.weeks,
      games,
      polls: [{ week: 4, teams: ['State of Ohio', 'Texas', 'Georgia'] }],
    },
  },
};
const played = games.filter((g) => g.hs !== undefined);
const world = newWorld({ name: 'Drop-in', user: 'Texas', seed: 'mine', universe: file });

test('replaying real scores gives the real standings and the money from those games', () => {
  assert.equal(world.phase, 'regular');
  assert.equal(world.week, 5, 'the player takes over at the first week after the results');
  const byPair = new Map(world.season.games.map((g) => [g.home + '|' + g.away + '|' + g.week, g]));
  for (const g of played) {
    const x = byPair.get(g.h + '|' + g.a + '|' + g.week);
    assert.ok(x, 'the real game is on the schedule');
    assert.equal(x.homeScore, g.hs);
    assert.equal(x.awayScore, g.as);
    assert.equal(x.winner, g.hs > g.as ? g.h : g.a);
    // home games played so far have sold their tickets
    if (!x.neutral) assert.ok(x.gate && x.gate.tickets > 0, 'a played home game has its gate');
  }
  assert.equal(world.season.games.length, games.length, 'the whole real schedule is kept');
  assert.ok(world.season.games.every((g) => g.week >= 5 === !g.winner));
  const expect = new Map();
  for (const g of played) {
    const win = g.hs > g.as ? g.h : g.a,
      lose = win === g.h ? g.a : g.h;
    (expect.get(win) ?? expect.set(win, { w: 0, l: 0 }).get(win)).w++;
    (expect.get(lose) ?? expect.set(lose, { w: 0, l: 0 }).get(lose)).l++;
  }
  for (const row of E.standings(world)) {
    const e = expect.get(row.team) ?? { w: 0, l: 0 };
    assert.deepEqual([row.w, row.l], [e.w, e.l], row.team);
  }
  // Rosters are the base ones: the box score is dealt out to them from the real score.
  const box =
    ST.initializeStatistics(world).boxes[
      byPair.get(opener.h + '|' + opener.a + '|' + opener.week).id
    ];
  assert.equal(ST.points(ST.boxTotals(box, 'Texas')), 45, 'the box adds up to the real score');
  const texas = new Set(E.roster(world, 'Texas').map((p) => p.id));
  assert.ok(
    box.lines.some((l) => l[3] === 'Texas' && texas.has(l[0])),
    'base players carry the lines',
  );
  assert.deepEqual(
    world.rankings.polls.find((p) => p.week === 4).teams,
    ['State of Ohio', 'Texas', 'Georgia'],
    'the real poll stands for its week',
  );
  assert.ok(world.rankings.anchor['State of Ohio'], 'later polls start from the real one');
  assert.ok(world.news.some((n) => n.title === 'The season is underway'));
});

test('the season goes on from the next real game after the drop-in', () => {
  const next = E.act(world, { type: 'advance' });
  assert.equal(next.week, 6);
  const week5 = next.season.games.filter((g) => g.week === 5);
  assert.ok(week5.length && week5.every((g) => g.winner && g.homeScore !== undefined));
  assert.ok(next.rankings.polls.some((p) => p.week === 5));
});

test('a universe with a season in progress loads and saves', () => {
  const parsed = E.parseUniverse(JSON.stringify(file));
  assert.equal(parsed.season.through, '2026-09-20');
  assert.equal(parsed.season.football.games.length, games.length);
  assert.throws(
    () =>
      E.validateUniverse({
        ...file,
        season: {
          ...file.season,
          football: { weeks: 14, games: [{ h: 'Texas', a: 'Texas', week: 1 }] },
        },
      }),
    /can't play itself/,
  );
  assert.throws(
    () =>
      E.validateUniverse({
        ...file,
        season: {
          ...file.season,
          football: {
            weeks: 14,
            games: [{ h: 'Texas', a: 'Oklahoma', week: 1, hs: 7, as: 7 }],
          },
        },
      }),
    /winner/,
  );
  // A new conference map leaves the season behind: it was played in its own conferences.
  assert.equal(E.withAlignment(parsed, 'Moved', E.alignments(false)).season, undefined);
  // The world it starts saves and loads exactly, packed and plain.
  E.validateWorld(world);
  const packed = JSON.parse(JSON.stringify(SF.compactWorld(world)));
  assert.equal(CHECK.worldText(E.loadWorld(packed)), CHECK.worldText(E.loadWorld(world)));
});

test('basketball drops in with its real results and poll', () => {
  E.activateSchools([], false, undefined);
  const base = newWorld({
    name: 'hoops source',
    user: 'Texas',
    hoopsSchool: 'Spokane',
    seed: 'real-hoops',
    sports: ['mbb'],
  });
  const dated = (g) =>
    new Date(+CAL.weekStart(2026, g.wk) + g.d * 864e5).toISOString().slice(0, 10);
  const hoops = base.hoops.mbb.games
    .filter((g) => 'cne'.includes(g.k))
    .map((g, i) => {
      const x = { h: g.h, a: g.a, date: dated(g) };
      if (g.n) x.n = true;
      if (x.date <= '2026-11-15') {
        x.hs = 70 + (i % 20);
        x.as = 60 + (i % 17);
        if (x.hs === x.as) x.hs++;
      }
      return x;
    });
  const w = newWorld({
    name: 'Hoops drop-in',
    user: 'Texas',
    hoopsSchool: 'Spokane',
    seed: 'mine',
    sports: ['mbb'],
    universe: {
      format: 'cfb-dynasty-universe',
      year: 2026,
      name: 'Real hoops',
      schools: [],
      season: {
        through: '2026-11-15',
        mbb: {
          games: hoops,
          polls: [
            { date: '2026-10-19', teams: ['Kansas', 'Durham', 'Spokane'] },
            { date: '2026-11-16', teams: ['Durham', 'Spokane', 'Kansas'] },
          ],
        },
      },
    },
  });
  const s = w.hoops.mbb,
    real = hoops.filter((g) => g.hs !== undefined);
  for (const g of real)
    assert.ok(
      s.games.some((x) => x.h === g.h && x.a === g.a && x.hs === g.hs && x.as === g.as),
      'the real result stands',
    );
  assert.equal(
    s.games.filter((g) => g.hs !== undefined).length,
    real.length,
    'nothing else was played before the drop-in',
  );
  assert.equal(s.polls[0].label, 'Preseason');
  assert.deepEqual(
    s.polls[0].teams.map((e) => e.t),
    ['Kansas', 'Durham', 'Spokane'],
  );
  assert.deepEqual(
    s.polls.at(-1).teams.map((e) => e.t),
    ['Durham', 'Spokane', 'Kansas'],
  );
  assert.equal(s.anchor.year, 2026);
  assert.equal(s.real, 2026, 'the real schedule is not redrawn');
  assert.throws(() => E.act(w, { type: 'hoopsSchedule', sport: 'mbb', games: [] }), /offseason/);
});

test('a file with only the real schedule starts in preseason and plays that schedule', () => {
  const DROP = require('../' + out + '/drop-in.js');
  E.activateSchools([], false, undefined);
  const fresh = newWorld({ name: 'plain', user: 'Texas', seed: 'mine', fcs: false }),
    schedule = games.map(({ h, a, week, n }) => ({ h, a, week, ...(n ? { n } : {}) })),
    file = {
      format: 'cfb-dynasty-universe',
      year: 2026,
      name: 'Real schedule',
      schools: [],
      season: {
        through: '2026-08-16',
        football: { weeks: source.season.config.weeks, games: schedule, polls: [] },
      },
    };
  assert.equal(DROP.underway(file.season), false);
  assert.match(DROP.dropInSummary(file), /^Plays the real 2026–27 schedule/);
  const w = newWorld({ name: 'Real slate', user: 'Texas', seed: 'mine', universe: file });
  assert.equal(CAL.today(w), CAL.today(fresh), 'starts on the usual first day');
  assert.ok(
    w.season.games.every((g) => !g.winner),
    'nothing is played yet',
  );
  for (const g of schedule)
    assert.ok(
      w.season.games.some(
        (x) => x.home === g.h && x.away === g.a && x.week === g.week && !!x.neutral === !!g.n,
      ),
      'the real game, week and site',
    );
  assert.ok(!w.news.some((n) => n.title === 'The season is underway'));
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
