// Accounts: username and password sign-up and sign-in, wrong-password limits, password
// changes, sessions, sign-out and account deletion.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');

function database() {
  const sql = new DatabaseSync(':memory:');
  for (const f of fs
    .readdirSync('drizzle')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    sql.exec(fs.readFileSync('drizzle/' + f, 'utf8').replaceAll('--> statement-breakpoint', ''));
  const run = (query, args) => {
    const r = sql.prepare(query).run(...args);
    return { meta: { changes: Number(r.changes) } };
  };
  const db = {
    sql,
    prepare(query) {
      return {
        bind(...args) {
          return {
            run: async () => run(query, args),
            first: async () => sql.prepare(query).get(...args) || null,
            all: async () => ({ results: sql.prepare(query).all(...args) }),
          };
        },
      };
    },
    async batch(qs) {
      sql.exec('BEGIN');
      try {
        const out = [];
        for (const q of qs) out.push(await q.run());
        sql.exec('COMMIT');
        return out;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return db;
}

const ORIGIN = 'https://game.test';
const call = (path, { method = 'GET', cookie, body, form, origin = ORIGIN, headers = {} } = {}) =>
  new Request(ORIGIN + path, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== 'GET' && origin ? { Origin: origin } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : form ? new URLSearchParams(form) : undefined,
  });
const sessionCookie = (r) =>
  r.headers
    .getSetCookie()
    .find((c) => c.startsWith('__Host-cfb_session='))
    ?.split(';')[0];

const env = { SAVES: require('./fake-bucket.cjs')() };
const key = (c) => c.repeat(64);

async function setup() {
  const A = await import('../lib/auth-api.mjs'),
    I = await import('../lib/identity.mjs'),
    db = database();
  I.configureIdentity({ trustSitesHeader: false });
  const send = async (path, opts) => {
    const r = await A.authAPI(call(path, opts), db, env);
    return { r, body: r.headers.get('Content-Type')?.includes('json') ? await r.json() : null };
  };
  return { A, I, db, send };
}

test('players create an account with a username and sign in with the same password', async () => {
  const { I, db, send } = await setup();
  const made = await send('/api/auth/signup', {
    method: 'POST',
    body: { username: 'Coach_Mimi', key: key('a') },
  });
  assert.equal(made.r.status, 201);
  const cookie = sessionCookie(made.r);
  assert.ok(cookie, 'signing up signs in');
  assert.equal(
    db.sql.prepare('SELECT username FROM profiles').get().username,
    'coach_mimi',
    'the username is the profile name, compared without case',
  );
  const row = db.sql.prepare('SELECT password_hash, password_salt FROM users').get();
  assert.notEqual(row.password_hash, key('a'), 'only a salted hash is stored');
  assert.equal(row.password_hash.length, 64);
  const me = await send('/api/session', { cookie });
  assert.deepEqual(me.body, { userId: made.body.userId, name: 'coach_mimi' });
  assert.equal(
    await I.requestUser(call('/api/x', { cookie }), db),
    made.body.userId,
    'other APIs see the same account',
  );

  const taken = await send('/api/auth/signup', {
    method: 'POST',
    body: { username: 'COACH_MIMI', key: key('b') },
  });
  assert.equal(taken.r.status, 409);
  assert.equal(
    (await send('/api/auth/signup', { method: 'POST', body: { username: 'x!', key: key('b') } })).r
      .status,
    400,
  );
  assert.equal(
    (await send('/api/auth/signup', { method: 'POST', body: { username: 'abc', key: 'short' } })).r
      .status,
    400,
  );

  const wrong = await send('/api/auth/signin', {
    method: 'POST',
    body: { username: 'coach_mimi', key: key('b') },
  });
  assert.equal(wrong.r.status, 401);
  assert.equal(sessionCookie(wrong.r), undefined);
  const nobody = await send('/api/auth/signin', {
    method: 'POST',
    body: { username: 'nobody', key: key('a') },
  });
  assert.equal(nobody.r.status, 401, 'an unknown username reads like a wrong password');
  const right = await send('/api/auth/signin', {
    method: 'POST',
    body: { username: 'Coach_Mimi', key: key('a') },
  });
  assert.equal(right.r.status, 200);
  assert.ok(sessionCookie(right.r));

  const cross = await send('/api/auth/signin', {
    method: 'POST',
    origin: 'https://evil.test',
    body: { username: 'coach_mimi', key: key('a') },
  });
  assert.equal(cross.r.status, 403);

  const out = await send('/api/auth/signout?return_to=/leagues', { method: 'POST', cookie });
  assert.equal(out.r.status, 303);
  assert.equal(new URL(out.r.headers.get('Location')).pathname, '/leagues');
  assert.equal((await send('/api/session', { cookie })).body.userId, null);
});

test('wrong passwords are limited per username, and sign-ups per network', async () => {
  const { send } = await setup();
  await send('/api/auth/signup', { method: 'POST', body: { username: 'target', key: key('a') } });
  for (let i = 0; i < 10; i++)
    assert.equal(
      (
        await send('/api/auth/signin', {
          method: 'POST',
          body: { username: 'target', key: key('b') },
        })
      ).r.status,
      401,
    );
  const locked = await send('/api/auth/signin', {
    method: 'POST',
    body: { username: 'target', key: key('a') },
  });
  assert.equal(locked.r.status, 429, 'even the right password waits out the lock');

  for (let i = 1; i < 10; i++)
    await send('/api/auth/signup', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '10.0.0.9' },
      body: { username: 'bulk' + i, key: key('a') },
    });
  const more = await send('/api/auth/signup', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '10.0.0.9' },
    body: { username: 'bulk10', key: key('a') },
  });
  assert.equal(more.r.status, 201, 'ten accounts an hour from one network');
  const over = await send('/api/auth/signup', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '10.0.0.9' },
    body: { username: 'bulk11', key: key('a') },
  });
  assert.equal(over.r.status, 429);
});

test('changing the password signs out other devices, and accounts can be deleted', async () => {
  const { db, send } = await setup();
  const made = await send('/api/auth/signup', {
      method: 'POST',
      body: { username: 'coach', key: key('a') },
    }),
    owner = made.body.userId,
    phone = sessionCookie(made.r),
    laptop = sessionCookie(
      (
        await send('/api/auth/signin', {
          method: 'POST',
          body: { username: 'coach', key: key('a') },
        })
      ).r,
    );
  const bad = await send('/api/auth/password', {
    method: 'POST',
    cookie: phone,
    body: { key: key('b'), newKey: key('c') },
  });
  assert.equal(bad.r.status, 403);
  const changed = await send('/api/auth/password', {
    method: 'POST',
    cookie: phone,
    body: { key: key('a'), newKey: key('c') },
  });
  assert.equal(changed.r.status, 200);
  assert.equal((await send('/api/session', { cookie: phone })).body.userId, owner);
  assert.equal((await send('/api/session', { cookie: laptop })).body.userId, null);
  assert.equal(
    (await send('/api/auth/signin', { method: 'POST', body: { username: 'coach', key: key('a') } }))
      .r.status,
    401,
  );
  assert.equal(
    (await send('/api/auth/signin', { method: 'POST', body: { username: 'coach', key: key('c') } }))
      .r.status,
    200,
  );

  await env.SAVES.put(`dynasties/${owner}/d-1/s`, 'packed');
  db.sql
    .prepare('INSERT INTO friends (user_id, friend_id, state, created_at) VALUES (?,?,?,?)')
    .run('someone', owner, 'friends', 1);
  assert.equal(
    (await send('/api/auth/account', { method: 'DELETE', cookie: phone, body: {} })).r.status,
    400,
    'deletion must be confirmed',
  );
  const gone = await send('/api/auth/account', {
    method: 'DELETE',
    cookie: phone,
    body: { confirm: 'DELETE' },
  });
  assert.equal(gone.r.status, 200);
  for (const t of ['users', 'sessions', 'profiles', 'friends'])
    assert.equal(db.sql.prepare(`SELECT count(*) AS n FROM ${t}`).get().n, 0, t + ' are removed');
  assert.equal(env.SAVES.count(`dynasties/${owner}/`), 0, 'stored saves are deleted');
  const again = await send('/api/auth/signup', {
    method: 'POST',
    body: { username: 'coach', key: key('d') },
  });
  assert.equal(again.r.status, 201, 'the username is free again');
});
