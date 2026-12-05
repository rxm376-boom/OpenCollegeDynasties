// League turn reminders (lib/notify-api.mjs): the choice per league, device subscriptions, and
// the pushes that go out when a step opens.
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
  };
}
const b64url = (b) => Buffer.from(b).toString('base64url');
async function vapidKeys() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', k.privateKey),
    raw = await crypto.subtle.exportKey('raw', k.publicKey);
  return { publicKey: b64url(raw), privateKey: jwk.d, verify: k.publicKey };
}
async function setup() {
  const N = await import('../lib/notify-api.mjs'),
    { configureIdentity } = await import('../lib/identity.mjs'),
    db = database(),
    keys = await vapidKeys(),
    env = {
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_KEY: keys.privateKey,
    };
  configureIdentity({ trustSitesHeader: true });
  const now = Date.now();
  db.sql.exec(`INSERT INTO leagues (id,name,owner_id,visibility,invite_code,status,min_players,
    max_players,games_seconds,revision,step_label,deadline,created_at,updated_at) VALUES
    ('lg-1','Friday Night','alice','private','ABCDEFGH','active',2,4,86400,3,'Week 2',
     ${now + 86400000},${now},${now})`);
  db.sql.exec(`INSERT INTO league_members (league_id,user_id,coach,school,ready,seen_at,joined_at)
    VALUES ('lg-1','alice','A','Coral Gables',0,${now},${now}),('lg-1','bob','B','Durham',1,${now},${now})`);
  const call = async (path, { method = 'GET', user = 'alice', body } = {}) => {
    const r = await N.notifyAPI(
      new Request('https://game.test/api/notify' + path, {
        method,
        headers: {
          ...(user ? { 'oai-authenticated-user-id': user } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      db,
      env,
    );
    return { status: r.status, body: await r.json() };
  };
  return { N, db, env, keys, call };
}

test('members choose reminders per league and register devices', async () => {
  const { call, db } = await setup();
  // Device notifications are on by default.
  assert.deepEqual((await call('/leagues/lg-1')).body, { push: true, hasPush: true });
  assert.equal((await call('/leagues/lg-1', { user: 'carol' })).status, 404, 'members only');
  const saved = await call('/leagues/lg-1', { method: 'PUT', body: { push: false } });
  assert.equal(saved.body.push, false);
  await call('/leagues/lg-1', { method: 'PUT', body: { push: true } });
  assert.equal(
    (await call('/subscribe', { method: 'POST', body: { endpoint: 'http://x' } })).status,
    400,
  );
  await call('/subscribe', { method: 'POST', body: { endpoint: 'https://push.test/a' } });
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM push_subscriptions').get().n, 1);
  assert.equal((await call('/key')).body.key.length > 80, true);
  const turns = await call('/turns');
  assert.deepEqual(
    turns.body.items.map((t) => t.name),
    ['Friday Night'],
  );
  assert.equal((await call('/turns', { user: 'bob' })).body.items.length, 0, 'bob is ready');
});

test('a new step pushes to members who are not ready, with a signed VAPID token', async () => {
  const { N, db, env, keys, call } = await setup();
  await call('/subscribe', { method: 'POST', body: { endpoint: 'https://push.test/a' } });
  await call('/subscribe', { method: 'POST', body: { endpoint: 'https://push.test/gone' } });
  const sent = [],
    real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), init });
    return new Response('', { status: String(url).endsWith('/gone') ? 410 : 201 });
  };
  try {
    assert.equal(
      await N.sendTurnNotices(db, env, 'lg-1', 'turn', 'https://game.test'),
      2,
      'two pushes for alice; bob is ready',
    );
  } finally {
    globalThis.fetch = real;
  }
  const pushed = sent.find((s) => s.url === 'https://push.test/a'),
    auth = pushed.init.headers.Authorization,
    [, jwt] = /t=([^,]+)/.exec(auth),
    [h, c, sig] = jwt.split('.');
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://push.test');
  assert.ok(
    await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      keys.verify,
      Buffer.from(sig, 'base64url'),
      new TextEncoder().encode(h + '.' + c),
    ),
  );
  assert.equal(
    db.sql.prepare('SELECT count(*) AS n FROM push_subscriptions').get().n,
    1,
    'a dropped subscription is removed',
  );
  // the reminder reaches the subscription that is left, and nothing once she turns them off
  globalThis.fetch = async () => new Response('', { status: 201 });
  try {
    assert.equal(await N.sendTurnNotices(db, env, 'lg-1', 'reminder', 'https://game.test'), 1);
    await call('/leagues/lg-1', { method: 'PUT', body: { push: false } });
    assert.equal(await N.sendTurnNotices(db, env, 'lg-1', 'reminder', 'https://game.test'), 0);
  } finally {
    globalThis.fetch = real;
  }
});
