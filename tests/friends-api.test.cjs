const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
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
  const { friendsAPI } = await import('../lib/friends-api.mjs'),
    { configureIdentity } = await import('../lib/identity.mjs'),
    db = database();
  configureIdentity({ trustSitesHeader: true });
  const call = async (path, { method = 'GET', user = 'alice', body } = {}) => {
    const r = await friendsAPI(
      new Request('https://game.test/api/friends' + path, {
        method,
        headers: {
          'oai-authenticated-user-id': user,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      db,
    );
    return { status: r.status, body: await r.json() };
  };
  return { call, db };
}

test('friends: unique usernames, requests both ways, and invites only between friends', async () => {
  const { call } = await setup();
  assert.equal(
    (await call('/username', { method: 'PUT', body: { username: 'Mimi_1' } })).body.username,
    'mimi_1',
  );
  assert.equal(
    (await call('/username', { method: 'PUT', user: 'bob', body: { username: 'MIMI_1' } })).status,
    409,
    'usernames are unique without case',
  );
  await call('/username', { method: 'PUT', user: 'bob', body: { username: 'bobby' } });
  assert.deepEqual(
    (await call('/search?q=bo')).body.items.map((i) => i.username),
    ['bobby'],
  );
  // inviting before being friends is refused
  assert.equal(
    (await call('/invite', { method: 'POST', body: { username: 'bobby', code: 'ABCDEF' } })).status,
    403,
  );
  assert.equal(
    (await call('/request', { method: 'POST', body: { username: 'bobby' } })).body.state,
    'sent',
  );
  const bob = (await call('', { user: 'bob' })).body;
  assert.deepEqual(
    bob.friends.map((f) => [f.username, f.state]),
    [['mimi_1', 'received']],
  );
  await call('/accept', { method: 'POST', user: 'bob', body: { username: 'mimi_1' } });
  const mine = (await call('')).body;
  assert.deepEqual(
    mine.friends.map((f) => [f.username, f.state, f.around]),
    [['bobby', 'friends', true]],
  );
  assert.equal(
    (await call('/invite', { method: 'POST', body: { username: 'bobby', code: 'ABCDEF' } })).status,
    200,
  );
  const invites = (await call('', { user: 'bob' })).body.invites;
  assert.deepEqual(
    invites.map((i) => [i.from, i.kind, i.target]),
    [['mimi_1', 'game', 'ABCDEF']],
  );
  await call('/invite/' + invites[0].id, { method: 'DELETE', user: 'bob' });
  assert.equal((await call('', { user: 'bob' })).body.invites.length, 0);
  // removing a friend removes both sides
  await call('/remove', { method: 'POST', user: 'bob', body: { username: 'mimi_1' } });
  assert.equal((await call('')).body.friends.length, 0);
});

test('an online game holds the league turn only once both members have started it', async () => {
  const { readiness, LIVE_HOLD_MS } = await import('../lib/league-api.mjs'),
    now = 1_000_000,
    l = { status: 'active', revision: 4, deadline: now - 1 },
    members = [{ ready: 1 }, { ready: 1 }],
    live = (users, revision = 4, until = now + LIVE_HOLD_MS) =>
      JSON.stringify({ g1: { revision, schools: ['A', 'B'], users, seats: [], until } });
  assert.equal(readiness(l, members, now).due, true);
  assert.equal(
    readiness({ ...l, live_games: live(['u1'], 4, 0) }, members, now).due,
    true,
    'one coach waiting holds nothing',
  );
  assert.equal(
    readiness({ ...l, live_games: live(['u1', 'u2']) }, members, now).due,
    false,
    'both on the field: the turn waits',
  );
  assert.equal(
    readiness({ ...l, live_games: live(['u1', 'u2'], 3) }, members, now).due,
    true,
    'a game from an older turn holds nothing',
  );
  assert.equal(
    readiness({ ...l, live_games: live(['u1', 'u2'], 4, now - 1) }, members, now).due,
    true,
    'the hold runs out',
  );
});
