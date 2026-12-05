const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');

test('quick play: basketball opens a live game with both selected schools', () => {
  const root = '../' + require('./dynasty-build.cjs')();
  const E = require(root + '/engine.js'),
    {
      liveOptions,
      quickBasketballDefault,
      quickBasketballMinutes,
      quickBasketballStarter,
    } = require(root + '/hoops/live.js'),
    { teamLevel } = require(root + '/hoops/players.js'),
    { HoopsGame } = require(root + '/live/hoops-game.js');
  const home = 'Spokane', // a school without football
    away = 'Durham';
  const teams = E.quickTeams('mbb');
  const { world, live } = E.quickHoopsGame({ home, away, user: home, seed: 'quick-test' });
  const game = new HoopsGame(liveOptions(world, live));
  for (const side of [game.home, game.away]) {
    const team = teams.find((t) => t.name === side.school);
    assert.ok(team?.conference);
    assert.equal(team.overall, Math.round(teamLevel(side.roster.map(({ player }) => player))));
    assert.ok(team.offense > 0 && team.defense > 0);
  }
  assert.deepEqual(game.people, [home]);
  assert.equal(game.home.school, home);
  assert.equal(game.away.school, away);
  assert.equal(game.setup().restart, 'tip');
  assert.equal(game.floor[home].length, 5);
  assert.equal(game.floor[away].length, 5);

  const team = E.quickLineup('mbb', home).team;
  const awayTeam = E.quickLineup('mbb', away).team;
  const cards = (team) =>
    team.roster.map(({ player: { id, name, pos, ovr }, number }) => ({
      id,
      name,
      pos,
      ovr,
      number,
    }));
  assert.deepEqual(cards(team), cards(game.home));
  assert.deepEqual(cards(awayTeam), cards(game.away));
  assert.deepEqual(team.starters, game.floor[home]);
  assert.deepEqual(awayTeam.starters, game.floor[away]);
  const reserve = team.roster.find(({ player }) => !team.starters.includes(player.id)).player.id;
  let homeDraft = quickBasketballDefault(team);
  homeDraft = quickBasketballStarter(homeDraft, 0, reserve);
  homeDraft = quickBasketballMinutes(team, homeDraft, reserve, 39);
  const awayDraft = quickBasketballStarter(
    quickBasketballDefault(awayTeam),
    0,
    awayTeam.starters[1],
  );
  assert.equal(homeDraft.minutes[reserve], 39);
  assert.equal(
    Object.values(homeDraft.minutes).reduce((sum, n) => sum + n, 0),
    200,
  );
  assert.ok([...homeDraft.starters].every((id) => homeDraft.minutes[id] >= 1));
  const edited = new HoopsGame(
    liveOptions(world, { ...live, lineups: { [home]: homeDraft, [away]: awayDraft } }),
  );
  assert.deepEqual(
    edited.setup().lineups[home].map(({ player }) => player.id),
    homeDraft.starters,
  );
  assert.deepEqual(
    edited.setup().lineups[away].map(({ player }) => player.id),
    game.floor[away],
  );
  assert.deepEqual(edited.away.minutes, game.away.minutes);
  assert.equal(edited.home.followMinutes, true);
  assert.deepEqual(edited.home.minutes, homeDraft.minutes);
  assert.deepEqual(new HoopsGame(liveOptions(world, live)).floor, game.floor);
  assert.throws(
    () => liveOptions(world, { ...live, lineups: { [home]: { ...homeDraft, minutes: {} } } }),
    /eligible starters/,
  );
});

function database() {
  const sql = new DatabaseSync(':memory:');
  for (const file of fs
    .readdirSync('drizzle')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    sql.exec(fs.readFileSync('drizzle/' + file, 'utf8').replaceAll('--> statement-breakpoint', ''));
  const statement = (query, args = []) => ({
    async first() {
      return sql.prepare(query).get(...args) || null;
    },
    async all() {
      return { results: sql.prepare(query).all(...args) };
    },
    async run() {
      const r = sql.prepare(query).run(...args);
      return { meta: { changes: r.changes } };
    },
  });
  return {
    sql,
    prepare(query) {
      return { ...statement(query), bind: (...args) => statement(query, args) };
    },
    async batch(qs) {
      for (const q of qs) await q.run();
    },
  };
}
async function setup() {
  const Q = await import('../lib/quick-api.mjs'),
    { configureIdentity } = await import('../lib/identity.mjs'),
    db = database();
  configureIdentity({ trustSitesHeader: true });
  for (const [id, name] of [
    ['alice', 'alice'],
    ['bob', 'bob'],
    ['cara', 'cara'],
  ])
    db.sql
      .prepare('INSERT INTO profiles (user_id, username, seen_at) VALUES (?, ?, 0)')
      .run(id, name);
  const call = async (path, { method = 'GET', user = 'alice', body } = {}) => {
    const r = await Q.quickAPI(
      new Request('https://game.test/api/quick' + path, {
        method,
        headers: {
          ...(user ? { 'oai-authenticated-user-id': user } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      db,
    );
    return { status: r.status, body: await r.json() };
  };
  const report = (code, user, home, away) =>
    call('/result', {
      method: 'POST',
      user,
      body:
        home === 'left'
          ? { code, left: true }
          : { code, home, away, homeTeam: 'A U', awayTeam: 'B U' },
    });
  return { Q, db, call, report };
}

test('quick play: Elo moves more for upsets and for new players; streaks count both ways', async () => {
  const { Q } = await setup();
  assert.equal(Q.ratingChange(1000, 1000, 1, 20), 16);
  assert.equal(Q.ratingChange(1000, 1000, 0, 20), -16);
  assert.equal(Q.ratingChange(1000, 1000, 1, 0), 24, 'provisional players move faster');
  assert.ok(Q.ratingChange(1000, 1200, 1, 20) > Q.ratingChange(1200, 1000, 1, 20));
  assert.deepEqual(
    [true, true, false, false, false, true].reduce(
      (s, w) => [...s, Q.nextStreak(s.at(-1) ?? 0, w)],
      [],
    ),
    [1, 2, -1, -2, -3, 1],
  );
});

test('quick play: matchmaking pairs the closest rating in range, widening with the wait', async () => {
  const { Q } = await setup();
  const p = (id, rating, since, user = id) => ({ id, user, rating, since });
  // close ratings pair at once; a far one waits
  assert.deepEqual(
    Q.pairUp([p('a', 1000, 0), p('b', 1400, 0), p('c', 1050, 0)], 0).map((x) => x.map((y) => y.id)),
    [['a', 'c']],
  );
  // after a while the range covers the gap
  assert.deepEqual(
    Q.pairUp([p('a', 1000, 0), p('b', 1400, 0)], 20_000).map((x) => x.map((y) => y.id)),
    [['a', 'b']],
  );
  // the closest rating in range wins, and nobody plays themselves
  assert.deepEqual(
    Q.pairUp([p('a', 1000, 0), p('b', 1090, 0), p('c', 1020, 0)], 0).map((x) => x.map((y) => y.id)),
    [['a', 'c']],
  );
  assert.deepEqual(Q.pairUp([p('a', 1000, 0, 'u'), p('b', 1000, 0, 'u')], 0), []);
});

test('quick play: matching reports count, disagreeing ones void, a leaver leaves the other score', async () => {
  const { Q, db, call, report } = await setup();
  await Q.createMatch(db, 'AAAAAA', 'alice', 'bob');
  assert.equal((await report('AAAAAA', 'alice', 21, 14)).body.status, 'playing');
  assert.equal((await report('AAAAAA', 'bob', 21, 14)).body.status, 'final');
  let me = (await call('')).body;
  assert.deepEqual([me.rating, me.wins, me.losses, me.streak, me.best], [1024, 1, 0, 1, 1]);
  assert.equal(me.games[0].opponent, 'bob');
  assert.equal(me.games[0].won, true);
  assert.equal(me.games[0].change, 24);
  const bob = (await call('', { user: 'bob' })).body;
  assert.deepEqual([bob.rating, bob.losses, bob.streak], [976, 1, -1]);

  // a report that disagrees voids the game: nothing changes
  await Q.createMatch(db, 'BBBBBB', 'bob', 'alice');
  await report('BBBBBB', 'bob', 30, 0);
  assert.equal((await report('BBBBBB', 'alice', 0, 30 - 3)).body.status, 'void');
  me = (await call('')).body;
  assert.deepEqual([me.rating, me.wins, me.losses], [1024, 1, 0]);

  // only players in the game may report
  await Q.createMatch(db, 'CCCCCC', 'alice', 'bob');
  assert.equal((await report('CCCCCC', 'cara', 7, 0)).status, 404);
  // bob left: alice's device finished with bob's staff, and its score counts alone
  await report('CCCCCC', 'bob', 'left');
  assert.equal((await report('CCCCCC', 'alice', 7, 10)).body.status, 'final');
  me = (await call('')).body;
  assert.deepEqual([me.wins, me.losses, me.streak, me.best], [1, 1, -1, 1]);
});

test('quick play: a lone score counts once its wait is over; unplayed matches void', async () => {
  const { Q, db, report } = await setup();
  await Q.createMatch(db, 'DDDDDD', 'alice', 'bob');
  await report('DDDDDD', 'alice', 3, 0);
  const row = () => db.sql.prepare('SELECT status FROM quick_games WHERE code = ?').get('DDDDDD');
  await Q.settle(db, Date.now() + Q.SETTLE_MS - 60_000);
  assert.equal(row().status, 'playing');
  await Q.settle(db, Date.now() + Q.SETTLE_MS + 1000);
  assert.equal(row().status, 'final');
  await Q.createMatch(db, 'EEEEEE', 'alice', 'bob', 0);
  await Q.settle(db, Q.ABANDON_MS + 1);
  assert.equal(
    db.sql.prepare("SELECT status FROM quick_games WHERE code = 'EEEEEE'").get().status,
    'void',
  );
});

test('quick play: only placed players in the top spots hold a rank; the rest are unranked', async () => {
  const { Q, db, call, report } = await setup();
  let n = 0;
  const play = async (home, away, hs, as) => {
    const code =
      'G' +
      String(n++)
        .padStart(5, '0')
        .replace(/[01]/g, (d) => 'AB'[d]);
    await Q.createMatch(db, code, home, away);
    await report(code, home, hs, as);
    await report(code, away, hs, as);
  };
  // alice beats bob five times: four games each, nobody placed yet
  for (let i = 0; i < 5; i++) await play('alice', 'bob', 10, 0);
  let board = (await call('/leaders', { user: 'alice' })).body;
  assert.deepEqual(board.leaders, []);
  assert.equal(board.spots, Q.RANKED_SPOTS);
  assert.equal(board.me.rank, null);
  assert.equal(board.me.placementLeft, Q.PLACEMENT_GAMES - 5);
  // five more each: both placed, ranked by rating; cara has played none
  for (let i = 0; i < 4; i++) await play('alice', 'bob', 10, 0);
  await play('bob', 'alice', 10, 0);
  board = (await call('/leaders', { user: 'bob' })).body;
  assert.deepEqual(
    board.leaders.map((l) => [l.rank, l.username, l.wins, l.losses]),
    [
      [1, 'alice', 9, 1],
      [2, 'bob', 1, 9],
    ],
  );
  assert.equal(board.me.rank, 2);
  assert.equal(board.leaders[0].streak, -1);
  assert.equal((await call('/leaders', { user: null })).body.me, null);
  assert.equal((await call('', { user: 'alice' })).body.rank, 1);
  const cara = (await call('', { user: 'cara' })).body;
  assert.deepEqual([cara.rank, cara.placementLeft], [null, Q.PLACEMENT_GAMES]);
  // past the last ranked spot a placed player is unranked
  const fill = db.sql.prepare(
    `INSERT INTO quick_players (user_id, rating, wins, losses, streak, best_streak, updated_at)
     VALUES (?, 2000, 10, 0, 10, 10, 0)`,
  );
  const name = db.sql.prepare('INSERT INTO profiles (user_id, username, seen_at) VALUES (?, ?, 0)');
  for (let i = 0; i < Q.RANKED_SPOTS - 1; i++) {
    fill.run('top' + i);
    name.run('top' + i, 'top' + i);
  }
  assert.equal((await call('', { user: 'alice' })).body.rank, Q.RANKED_SPOTS);
  assert.equal((await call('', { user: 'bob' })).body.rank, null);
  assert.equal((await call('/leaders')).body.leaders.length, Q.RANKED_SPOTS);
});

test('quick play: a reset wipes rating, record, streaks, rank and history; opponents keep theirs', async () => {
  const { Q, db, call, report } = await setup();
  const codes = [
    'HAAAAA',
    'HBBBBB',
    'HCCCCC',
    'HDDDDD',
    'HEEEEE',
    'HFFFFF',
    'HGGGGG',
    'HHHHHH',
    'HJJJJJ',
    'HKKKKK',
  ];
  for (const code of codes) {
    await Q.createMatch(db, code, 'alice', 'bob');
    await report(code, 'alice', 7, 0);
    await report(code, 'bob', 7, 0);
  }
  let bob = (await call('', { user: 'bob' })).body;
  assert.deepEqual([bob.wins, bob.losses, bob.rank, bob.games.length], [0, 10, 2, 10]);
  // not while a rated game is open
  await Q.createMatch(db, 'PENDAA', 'bob', 'cara');
  assert.equal((await call('/reset', { method: 'POST', user: 'bob' })).status, 409);
  await report('PENDAA', 'bob', 'left');
  await report('PENDAA', 'cara', 0, 3);
  assert.equal((await call('/reset', { method: 'POST', user: 'bob' })).status, 200);
  bob = (await call('', { user: 'bob' })).body;
  assert.deepEqual(
    [
      bob.rating,
      bob.wins,
      bob.losses,
      bob.streak,
      bob.best,
      bob.rank,
      bob.placementLeft,
      bob.games,
    ],
    [Q.START_RATING, 0, 0, 0, 0, null, Q.PLACEMENT_GAMES, []],
  );
  const alice = (await call('', { user: 'alice' })).body;
  assert.deepEqual([alice.wins, alice.games.length, alice.rank], [10, 10, 1]);
  assert.deepEqual(
    (await call('/leaders')).body.leaders.map((l) => l.username),
    ['alice'],
  );
  // new games after the reset count again, with the fast new-player rating moves
  const caraBefore = (await call('', { user: 'cara' })).body.rating;
  await Q.createMatch(db, 'NEWAAA', 'bob', 'cara');
  await report('NEWAAA', 'bob', 3, 0);
  await report('NEWAAA', 'cara', 3, 0);
  bob = (await call('', { user: 'bob' })).body;
  assert.deepEqual(
    [bob.rating, bob.wins, bob.games.length],
    [Q.START_RATING + Q.ratingChange(Q.START_RATING, caraBefore, 1, 0), 1, 1],
  );
  assert.equal((await call('/reset', { method: 'POST', user: null })).status, 401);
});

test('quick play: rated games need a username to join the queue', async () => {
  const { Q, db } = await setup();
  const entry = (user) =>
    Q.queueEntry(
      new Request('https://game.test/', {
        headers: user ? { 'oai-authenticated-user-id': user } : {},
      }),
      db,
    );
  assert.equal((await entry(null)).status, 401);
  assert.equal((await entry('dana')).status, 409);
  assert.deepEqual(await entry('alice'), { user: 'alice', username: 'alice', rating: 1000 });
});

test('quick play: basketball uses a separate rating, history and leaderboard', async () => {
  const { Q, db, call } = await setup();
  const now = Date.now();
  const basketball = '?sport=mbb';
  const score = { code: 'MBBALL', home: 81, away: 75 };
  await Q.createMatch(db, score.code, 'alice', 'bob', now, 'mbb');
  assert.equal((await call('/result', { method: 'POST', body: score })).status, 404);
  await call('/result' + basketball, { method: 'POST', body: score });
  await call('/result' + basketball, { method: 'POST', user: 'bob', body: score });
  const football = (await call('')).body;
  const hoops = (await call(basketball)).body;
  assert.equal(football.wins, 0);
  assert.deepEqual(football.games, []);
  assert.equal(hoops.wins, 1);
  assert.equal(hoops.games[0].score, 81);
  assert.equal((await call('/leaders')).body.me, null);
  assert.equal((await call('/leaders' + basketball)).body.me.rating, hoops.rating);
  assert.equal((await call('/reset' + basketball, { method: 'POST' })).status, 200);
  assert.equal((await call(basketball)).body.wins, 0);
});
