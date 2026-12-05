// College season layer: media poll, committee rankings, conference title games, playoff sizes,
// bowls and awards. Uses the grade winner model so a full season runs in seconds.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const E = require('../' + out + '/engine.js');
const PS = require('../' + out + '/postseason.js');
const C = require('../' + out + '/competition.js').default;

function world(extra = {}) {
  let w = newWorld({
    name: 'Postseason',
    user: 'Coral Gables',
    seed: 'postseason-test',
    playoffSize: 12,
    bidRule: 'power-plus-one',
    ...extra,
  });
  return fast(w);
}
const toChampionship = (w) => {
  while (['regular', 'early'].includes(w.phase)) w = E.act(w, { type: 'advance', target: 15 });
  return w;
};
const base = toChampionship(world());
const playoff = E.act(base, { type: 'advance' });

test('brackets support 4, 8, 12, 16 and 24 teams with the right byes and rounds', () => {
  for (const [n, rounds, byes] of [
    [4, 2, 0],
    [8, 3, 0],
    [12, 4, 4],
    [16, 4, 0],
    [24, 5, 8],
  ]) {
    const seeds = base.schools.slice(0, n).map((s) => s.name),
      b = C.bracket(seeds);
    assert.equal(b.rounds.length, rounds);
    assert.equal(b.rounds[0].filter((g) => g.bye).length, byes);
    assert.equal(C.roundNames(n).at(-1), 'Championship');
    const picks = C.simulateBracket(seeds, {}, E.seeded('bracket-' + n));
    assert.ok(seeds.includes(C.bracket(seeds, picks).champion));
  }
  // The 12-team layout matches the real format: 5 v 12, 6 v 11, 7 v 10, 8 v 9; 1-4 rest.
  const seeds = base.schools.slice(0, 12).map((s) => s.name),
    first = C.bracket(seeds)
      .rounds[0].filter((g) => !g.bye)
      .map((g) => [seeds.indexOf(g.a) + 1, seeds.indexOf(g.b) + 1].sort((a, b) => a - b));
  assert.deepEqual(first.map((p) => p.join('v')).sort(), ['5v12', '6v11', '7v10', '8v9'].sort());
  assert.throws(() => C.bracket(seeds.slice(0, 10)));
});

test('the media poll is published every week and the committee ranks the last weeks', () => {
  const rk = base.rankings,
    weeks = E.seasonWeeks(base);
  assert.equal(base.phase, 'championship');
  assert.equal(rk.polls[0].label, 'Preseason');
  assert.equal(rk.polls.length, weeks + 1);
  for (const p of rk.polls) {
    assert.equal(p.teams.length, 25);
    assert.equal(new Set(p.teams).size, 25);
    for (let i = 1; i < 25; i++) assert.ok(p.points[i] <= p.points[i - 1]);
    assert.equal(
      p.first.reduce((a, b) => a + b, 0),
      62,
    );
  }
  assert.ok(rk.committee.length >= 5);
  assert.ok(rk.committee.every((p) => p.week >= PS.committeeStart(base)));
  // A poll near the end of the season ranks winning teams, not preseason names.
  const last = rk.polls.at(-1);
  for (const t of last.teams) {
    const r = PS.record(base, t);
    assert.ok(r.losses <= 4, t + ' is ranked with ' + r.losses + ' losses');
  }
  const top = PS.record(base, last.teams[0]);
  assert.ok(top.losses <= 2);
});

test('conference title games match the top two of each conference at a neutral site', () => {
  const games = base.postseason.titleGames,
    // every other FBS conference of six or more plays one; power conferences skip it in a
    // playoff of 12 or more, where their top two are in anyway; FCS conferences mostly send
    // champions to the FCS playoff instead
    big = PS.playoffSize(base) >= 12,
    fbs = base.season.conferences.filter((c) => c.teams.length >= 6 && c.tier !== 'fcs');
  assert.ok(big, 'the default playoff is big');
  for (const c of fbs)
    assert.equal(
      games.filter((g) => g.conference === c.id).length,
      c.tier === 'power' ? 0 : 1,
      c.name,
    );
  // with a small playoff the title is the way in, so power conferences play one
  const small = structuredClone(base);
  small.settings.playoffSize = 8;
  PS.scheduleTitleGames(small);
  for (const c of fbs.filter((c) => c.tier === 'power'))
    assert.equal(small.postseason.titleGames.filter((g) => g.conference === c.id).length, 1);
  for (const g of games) {
    const c = base.season.conferences.find((c) => c.id === g.conference),
      rows = E.standings(base).filter((r) => r.confId === c.id);
    assert.ok(c.teams.includes(g.home) && c.teams.includes(g.away));
    assert.equal(g.neutral, true);
    assert.equal(g.week, E.seasonWeeks(base) + 1);
    // Nobody with a better conference record misses the game.
    const worst = Math.min(...[g.home, g.away].map((t) => rows.find((r) => r.team === t).cpct));
    assert.ok(rows.filter((r) => r.cpct > worst).length <= 1);
  }
});

test('selection seeds the chosen playoff size with power champions plus the best other champion', () => {
  const field = playoff.field,
    champs = PS.champions(playoff),
    tiers = new Map(playoff.season.conferences.map((c) => [c.id, c.tier])),
    order = PS.committeeOrder(playoff, true).map((r) => r.team);
  assert.equal(playoff.phase, 'playoff');
  assert.equal(field.length, 12);
  for (const g of playoff.postseason.titleGames) assert.ok(g.winner);
  for (const [id, team] of champs) {
    const g = playoff.postseason.titleGames.find((g) => g.conference === id);
    if (g) assert.equal(team, g.winner);
    if (tiers.get(id) === 'power') assert.ok(field.includes(team), team + ' champion missing');
  }
  const others = [...champs].filter(([id]) => tiers.get(id) !== 'power').map(([, t]) => t);
  assert.ok(field.includes(others.sort((a, b) => order.indexOf(a) - order.indexOf(b))[0]));
  // Straight seeding by the final committee ranking.
  for (let i = 1; i < field.length; i++)
    assert.ok(order.indexOf(field[i]) > order.indexOf(field[i - 1]));
  assert.equal(E.bracket(playoff).rounds.length, 4);
  assert.equal(playoff.rankings.committee.at(-1).label, 'Final');
});

test('bowls pair eligible teams outside the playoff, once each, avoiding conference matchups', () => {
  const bowls = playoff.postseason.bowls,
    seen = new Set(),
    conf = (t) => playoff.season.conferences.find((c) => c.teams.includes(t)).id;
  assert.ok(bowls.length >= 20 && bowls.length <= PS.BOWL_COUNT, String(bowls.length));
  let same = 0,
    fill = 0;
  for (const g of bowls) {
    for (const t of [g.home, g.away]) {
      assert.ok(!seen.has(t), t + ' in two bowls');
      seen.add(t);
      assert.ok(!playoff.field.includes(t));
      // eligible, or a 5-7 team filling a place eligible teams could not
      if (!PS.bowlEligible(playoff, t)) {
        assert.equal(PS.bowlRecord(playoff, t).wins, PS.BOWL_ELIGIBLE_WINS - 1, t);
        fill++;
      }
    }
    if (conf(g.home) === conf(g.away)) same++;
    assert.ok(g.payout > 0);
  }
  assert.ok(same <= 2, same + ' same-conference bowls');
  // the bowls take the best records: no eligible team left home has a better record than one
  // that plays (an 8-4 team was left out while a 6-6 team played)
  const pct = (t) => {
      const r = PS.bowlRecord(playoff, t);
      return r.wins / Math.max(1, r.wins + r.losses);
    },
    home = playoff.schools
      .map((s) => s.name)
      .filter((t) => !playoff.field.includes(t) && !seen.has(t) && PS.bowlEligible(playoff, t));
  for (const t of home)
    for (const x of seen) assert.ok(pct(t) <= pct(x), t + ' stayed home behind ' + x);
  if (fill)
    assert.ok(
      playoff.schools
        .map((s) => s.name)
        .filter((t) => !playoff.field.includes(t) && PS.bowlEligible(playoff, t))
        .every((t) => seen.has(t)),
      'fill teams only when every eligible team has a bowl',
    );
});

test('awards are announced after championship week with a voted player of the year', () => {
  const ps = playoff.postseason,
    ids = ps.awards.map((a) => a.id);
  for (const id of [
    'poy',
    'qb',
    'rb',
    'wr',
    'te',
    'def',
    'dl',
    'lb',
    'db',
    'ol',
    'fr',
    'k',
    'p',
    'coach',
    'oc',
    'dc',
  ])
    assert.ok(ids.includes(id), 'missing ' + id);
  const by = (id) => ps.awards.find((a) => a.id === id).winner;
  assert.equal(by('wr').position, 'WR');
  assert.equal(by('te').position, 'TE');
  assert.equal(by('dl').position, 'DL');
  assert.ok(['CB', 'S'].includes(by('db').position));
  assert.match(by('oc').detail, /points scored per game/);
  assert.match(by('dc').detail, /points allowed per game/);
  const poy = ps.awards.find((a) => a.id === 'poy');
  assert.equal(poy.finalists.length, 4);
  assert.equal(poy.winner.name, poy.finalists[0].name);
  assert.ok(poy.finalists[0].points >= poy.finalists[1].points);
  assert.ok(['QB', 'RB', 'WR', 'TE', 'DL', 'LB', 'CB', 'S'].includes(poy.winner.position));
  assert.equal(ps.allAmerica.length, 25);
  const positions = ps.allAmerica.map((a) => a[2]);
  assert.equal(positions.filter((p) => p === 'OL').length, 5);
  assert.equal(positions.filter((p) => p === 'WR').length, 3);
  assert.ok(playoff.news.some((n) => n.title.includes('player of the year')));
});

test('the season archive keeps the final poll, champions, bowls, awards and bowl payouts', () => {
  let w = playoff;
  while (!E.bracket(w).champion) w = E.act(w, { type: 'simulateRound' });
  assert.ok(w.postseason.bowls.some((g) => g.winner));
  w = E.act(w, { type: 'advance' });
  assert.equal(w.phase, 'departures');
  const h = w.history.find((h) => h.year === playoff.year);
  assert.equal(h.poll[0], h.champion);
  assert.equal(h.poll.length, 25);
  assert.equal(h.bowls.length, playoff.postseason.bowls.length);
  for (const [, winner, loser, ws, ls] of h.bowls) {
    assert.notEqual(winner, loser);
    assert.ok(ws > ls);
  }
  assert.ok(Object.keys(h.champions).length >= 10);
  assert.ok(h.awards.length >= 9);
  const bowlTeam = h.bowls[0][1],
    ledger = w.schools.find((s) => s.name === bowlTeam).ledger;
  assert.ok(ledger.some((l) => l.label === 'Bowl game payout' && l.year === playoff.year));
  // Postseason games count in all-time team records.
  const rec = w.statistics.teamRecords[bowlTeam];
  const regular = playoff.season.games.filter((g) => [g.home, g.away].includes(bowlTeam)).length;
  assert.ok(rec.wins + rec.losses > regular);
});

test('the user can play a title game live and the result feeds the championship', () => {
  const g = base.postseason.titleGames[0];
  let w = structuredClone(base);
  w.user = g.home;
  assert.equal(E.liveMatch(w, g.id).neutral, true);
  // a game the person left at the kickoff: the staffs play it all
  w = E.act(w, { type: 'footballLive', id: g.id, record: { toss: null, steps: [] } });
  const done = PS.findGame(w, g.id);
  assert.ok(done.winner);
  assert.equal(done.homeScore, w.statistics.boxes[g.id].homeScore);
  w = E.act(w, { type: 'advance' });
  assert.equal(PS.findGame(w, g.id).winner, done.winner);
  assert.equal(PS.champions(w).get(g.conference), done.winner);
});

test('invalid playoff sizes are rejected and an active bracket keeps its size', () => {
  const w = playoff;
  assert.throws(() => E.act(w, { type: 'settings', playoffSize: 10 }), /4, 8, 12, 16 or 24/);
  const next = E.act(w, { type: 'settings', playoffSize: 4 });
  assert.equal(next.settings.playoffSize, 4);
  assert.equal(next.field.length, 12, 'an active bracket keeps its size');
  assert.throws(
    () => newWorld({ name: 'Bad', user: 'Coral Gables', playoffSize: 6 }),
    /4, 8, 12, 16 or 24/,
  );
});

test('saves reject corrupt postseason data', () => {
  const bad = structuredClone(playoff);
  bad.postseason.bowls[1].home = bad.postseason.bowls[0].home;
  assert.throws(() => E.validateWorld(bad), /postseason game/);
  const poll = structuredClone(playoff);
  poll.rankings.polls[0].teams[1] = poll.rankings.polls[0].teams[0];
  assert.throws(() => E.validateWorld(poll), /poll/);
  const field = structuredClone(playoff);
  field.field = field.field.slice(0, 10);
  assert.throws(() => E.validateWorld(field), /competition/);
});

test('a 12-team bracket opens with a first round, not a round of 16', () => {
  assert.deepEqual(C.roundNames(12), [
    'First round',
    'Quarterfinals',
    'Semifinals',
    'Championship',
  ]);
  assert.deepEqual(C.roundNames(16), [
    'Round of 16',
    'Quarterfinals',
    'Semifinals',
    'Championship',
  ]);
  assert.equal(C.roundNames(24)[0], 'First round');
});

test('a playoff game is named by its round once earlier rounds are played', () => {
  const M = require('../' + out + '/moments.js');
  const w = E.act(playoff, { type: 'simulateRound' }),
    names = C.roundNames(w.field.length),
    rounds = E.bracket(w).rounds,
    next = rounds[1].find((g) => g.a && g.b && !g.winner);
  assert.ok(next, 'a quarterfinal is set');
  assert.equal(M.playoffRoundOf(w, next.id), names[1]);
  assert.equal(M.playoffRoundOf(w, rounds[0].find((g) => !g.bye).id), names[0]);
});

/** Decides games from team grades instead of playing them, to keep the test quick. */
function fast(w) {
  w = structuredClone(w);
  w.settings.simulationMode = 'grades';
  return w;
}

test('the revenue sharing cap is a league rule every school is held to', () => {
  const w = world({ revenueCap: 15000000, seed: 'low-cap' });
  assert.equal(E.revenueShareCap(w), 15000000);
  assert.ok(w.schools.every((s) => s.nil <= 15000000));
  assert.throws(() => world({ revenueCap: 18000000 }), /Revenue sharing cap/);
});

test('a tie on top of a conference names the tiebreaker that decided it', () => {
  let found = 0;
  for (const c of base.season.conferences) {
    const order = PS.conferenceOrder(base, c.id),
      rows = new Map(E.standings(base).map((r) => [r.team, r])),
      top = rows.get(order[0]),
      second = rows.get(order[1]),
      tie = PS.leaderTiebreak(base, c.id);
    if (top.cw === second.cw && top.cl === second.cl) {
      found++;
      assert.ok(tie, c.name + ' is tied on top');
      assert.equal(tie.leader, order[0]);
      assert.ok(tie.tied.includes(order[1]));
      assert.ok(PS.TIEBREAKERS.slice(2).includes(tie.rule), tie.rule);
    } else assert.equal(tie, null, c.name + ' has a clear leader');
  }
  assert.ok(found > 0, 'some conference finished tied on top');
});

const PM = require('../' + out + '/poll-memory.js');

test('a resume weighs who a team played: one loss on a good season is a small step', () => {
  // ratings in points; the bar is what a team good enough to rank high would do
  const bar = 20,
    game = (opp, won, edge = 0) => ({ opp, edge, won }),
    score = (games, rating = 20) =>
      PM.resumeRating(
        rating,
        PM.strengthOfRecord(games, bar, 7),
        games.length,
        6,
        games.filter((g) => !g.won).length,
      ),
    eightWins = Array.from({ length: 8 }, (_, i) => game(5 + i, true)),
    unbeaten = score([...eightWins, game(10, true)]),
    lostToStrong = score([...eightWins, game(28, false, -3)]),
    lostToWeak = score([...eightWins, game(0, false, 3)]);
  // a loss to a strong team on the road costs less than one to a weak team at home
  assert.ok(lostToStrong > lostToWeak);
  // and a team that has won a lot loses little for one loss
  assert.ok(unbeaten - lostToStrong < 8, 'one loss cost ' + (unbeaten - lostToStrong).toFixed(1));
});

test('a losing record isn’t ranked, however strong the schedule or the preseason view', () => {
  const bar = 20,
    game = (opp, won) => ({ opp, edge: 0, won }),
    score = (games, rating) =>
      PM.resumeRating(
        rating,
        PM.strengthOfRecord(games, bar, 7),
        games.length,
        6,
        games.filter((g) => !g.won).length,
      ),
    // 3-4 against the best teams, with a high rating
    losing = score(
      [game(0, true), game(5, true), game(8, true), ...[25, 26, 27, 28].map((o) => game(o, false))],
      22,
    ),
    // 7-1 against a soft schedule, with a lower rating
    winning = score([...Array.from({ length: 7 }, (_, i) => game(i, true)), game(10, false)], 14);
  assert.ok(winning > losing, `7-1 ${winning.toFixed(1)} vs 3-4 ${losing.toFixed(1)}`);
});

test('head to head: a loop of wins cancels out, a winner passes the teams it beat one at a time', () => {
  const season = PM.weekOf([
    ['A', 'B', 'A'],
    ['B', 'C', 'B'],
    ['C', 'A', 'C'],
    ['D', 'E', 'E'],
    ['G', 'F', 'G'],
    ['F', 'C', 'F'],
  ]);
  const order = PM.headToHead(['A', 'B', 'C', 'D', 'E', 'F', 'G'], season),
    at = (t) => order.indexOf(t);
  assert.deepEqual([...order].sort(), ['A', 'B', 'C', 'D', 'E', 'F', 'G']);
  // the loop's teams keep their carried order among themselves
  assert.ok(at('A') < at('B') && at('B') < at('C'));
  // results between neighbours hold: E over D, G over F
  assert.ok(at('E') < at('D'));
  assert.ok(at('G') < at('F'));
  // F beat C but doesn't jump D and E, who it never played
  assert.ok(at('F') > at('D') && at('F') > at('E'));
  // a winner keeps moving up while the team right ahead is one it beat, and stops at one it didn't
  const season2 = PM.weekOf([
    ['A', 'B', 'A'],
    ['A', 'C', 'A'],
    ['B', 'D', 'B'],
  ]);
  assert.deepEqual(PM.headToHead(['C', 'B', 'A'], season2), ['A', 'C', 'B']);
  assert.deepEqual(PM.headToHead(['D', 'C', 'B'], season2), ['D', 'C', 'B']);
});

test('the committee ranks through selection day, and the media poll moves through the playoff', () => {
  const rk = playoff.rankings;
  const last = rk.committee.at(-1),
    prior = rk.committee.at(-2);
  assert.ok(last.week > prior.week);
  let w = playoff;
  const selection = w.rankings.polls.length;
  w = E.act(w, { type: 'simulateRound' });
  assert.ok(w.rankings.polls.length > selection, 'a poll after the first playoff round');
  const after = w.rankings.polls.at(-1);
  assert.match(after.label, /^After the /);
  // a team knocked out of the playoff no longer sits first
  const out = E.bracket(w)
    .rounds.flat()
    .filter((g) => g.winner && !g.bye)
    .map((g) => (g.winner === g.a ? g.b : g.a));
  assert.ok(!out.includes(after.teams[0]));
  while (!E.bracket(w).champion) w = E.act(w, { type: 'simulateRound' });
  w = E.act(w, { type: 'advance' });
  const polls = w.rankings.polls,
    h = w.history.find((x) => x.year === playoff.year);
  assert.equal(polls.at(-1).label, 'Final');
  assert.equal(polls.at(-1).teams[0], h.champion);
  for (let i = 1; i < polls.length; i++) assert.ok(polls[i].week > polls[i - 1].week);
});

/** A new world, built once per engine build and copied after (tests/dynasty-build.cjs). */
function newWorld(...options) {
  return (newWorld.make ??= require('./dynasty-build.cjs').worlds(E))(...options);
}
