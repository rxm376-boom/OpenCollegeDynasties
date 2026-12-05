const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const fakeBucket = require('./fake-bucket.cjs');
// An FBS-only save: FCS schools join a world only when it plays FCS too.
function fbsSchools() {
  const data = JSON.parse(fs.readFileSync('lib/dynasty/data.json')),
    fcs = new Set(Object.values(data.alignments.fcs).flat());
  return data.schools.map((s) => s.name).filter((n) => !fcs.has(n));
}
function database() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(fs.readFileSync('drizzle/0001_gifted_harpoon.sql', 'utf8'));
  const db = {
    prepare(query) {
      return {
        bind(...args) {
          return {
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
const request = (path, method = 'GET', user = 'owner', body) =>
  new Request('https://game.test/api/' + path, {
    method,
    headers: {
      ...(user ? { 'oai-authenticated-user-id': user } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
// These tests identify users the way OpenAI Sites hosting does; tests/auth-api covers sessions.
test.before(async () =>
  (await import('../lib/identity.mjs')).configureIdentity({ trustSitesHeader: true }),
);
test('dynasty snapshots save atomically; ownership, revisions, shares and revocation are enforced', async () => {
  const { dynastyAPI, PACKED_TYPE } = await import('../lib/dynasty-api.mjs'),
    zlib = require('node:zlib'),
    db = database(),
    bucket = fakeBucket();
  const world = {
    id: 'd-cloud-test',
    version: 1,
    name: 'Test',
    user: 'Coral Gables',
    year: 2026,
  };
  const put = (revision, w = world, user = 'owner') =>
    new Request('https://game.test/api/dynasties/' + world.id, {
      method: 'PUT',
      headers: {
        ...(user ? { 'oai-authenticated-user-id': user } : {}),
        'Content-Type': PACKED_TYPE,
        'X-Dynasty-Revision': String(revision),
        'X-Dynasty-Meta': encodeURIComponent(JSON.stringify(w)),
      },
      body: zlib.gzipSync(JSON.stringify(w)),
    });
  const read = async (r) => JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())));
  assert.equal((await dynastyAPI(request('dynasties', 'GET', null), db, bucket)).status, 401);
  let r = await dynastyAPI(put(0), db, bucket);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).revision, 1);
  assert.equal(
    (await dynastyAPI(request('dynasties/' + world.id, 'GET', 'other'), db, bucket)).status,
    404,
  );
  assert.deepEqual(
    await read(await dynastyAPI(request('dynasties/' + world.id), db, bucket)),
    world,
  );
  assert.equal((await dynastyAPI(put(0), db, bucket)).status, 409);
  const shared = await (
    await dynastyAPI(request('dynasties/' + world.id + '/shares', 'POST'), db, bucket)
  ).json();
  await dynastyAPI(put(1, { ...world, name: 'Updated' }), db, bucket);
  assert.equal(
    (
      await read(
        await dynastyAPI(request('dynasty-shared/' + shared.token, 'GET', null), db, bucket),
      )
    ).name,
    'Test',
  );
  assert.equal(bucket.count(`dynasties/owner/${world.id}/`), 2, 'the shared snapshot is kept');
  await dynastyAPI(
    request('dynasties/' + world.id + '/shares/' + shared.token, 'DELETE'),
    db,
    bucket,
  );
  assert.equal(bucket.count(`dynasties/owner/${world.id}/`), 1, 'an unshared old snapshot goes');
  assert.equal(
    (await dynastyAPI(request('dynasty-shared/' + shared.token, 'GET', null), db, bucket)).status,
    404,
  );
  assert.equal(
    (
      await dynastyAPI(
        request('dynasties/' + world.id, 'PUT', 'owner', { world, revision: 2 }),
        db,
        bucket,
      )
    ).status,
    415,
  );
  const oversized = put(2);
  oversized.headers.set('Content-Length', '16000001');
  assert.equal((await dynastyAPI(oversized, db, bucket)).status, 413);
  const hostile = put(2);
  hostile.headers.set('Origin', 'https://other.test');
  assert.equal((await dynastyAPI(hostile, db, bucket)).status, 403);
});

test('compressed saves round trip through storage, shares and conflicts', async () => {
  const { dynastyAPI, PACKED_TYPE } = await import('../lib/dynasty-api.mjs'),
    zlib = require('node:zlib'),
    db = database(),
    bucket = fakeBucket();
  const names = fbsSchools();
  const world = {
    id: 'd-packed-test',
    version: 1,
    name: 'Packed',
    user: 'Coral Gables',
    year: 2026,
    week: 1,
    phase: 'regular',
    revision: 0,
    seed: 'test',
    rosterLimit: 105,
    schools: names.map((name) => ({
      name,
      attributes: { coaching: 60, development: 60, appeal: 60, facilities: 60, resources: 60 },
      cash: 10000000,
      nil: 1000000,
      ticket: 50,
      capacity: 30000,
      coach: { name: 'Coach', salary: 500000, end: 2029 },
      ledger: [],
    })),
    conferences: [{ id: 'test', name: 'Test', tier: 'power', teams: names }],
    players: [],
    recruits: [],
    transfers: [],
    season: { games: [], config: {} },
    field: [],
    picks: {},
    history: [],
    news: [],
    board: [],
    // Repetitive like real saves: stored unread, so it may inflate far past its compressed size.
    payload: 'roster '.repeat(8000000),
  };
  const put = (revision, body = zlib.gzipSync(JSON.stringify(world))) =>
    new Request('https://game.test/api/dynasties/' + world.id, {
      method: 'PUT',
      headers: {
        'oai-authenticated-user-id': 'owner',
        'Content-Type': PACKED_TYPE,
        'X-Dynasty-Revision': String(revision),
        'X-Dynasty-Meta': encodeURIComponent(
          JSON.stringify({
            id: world.id,
            version: 1,
            name: world.name,
            user: 'Coral Gables',
            year: 2026,
          }),
        ),
      },
      body,
    });
  const unpack = async (r) => {
    assert.equal(r.headers.get('Content-Type'), PACKED_TYPE);
    return JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())));
  };
  let r = await dynastyAPI(put(0), db, bucket);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).revision, 1);
  assert.equal(bucket.count(`dynasties/owner/${world.id}/`), 1, 'one stored snapshot');
  r = await dynastyAPI(request('dynasties/' + world.id), db, bucket);
  assert.equal(r.headers.get('X-Dynasty-Revision'), '1');
  assert.deepEqual(await unpack(r), world);
  assert.equal((await dynastyAPI(put(0), db, bucket)).status, 409);
  const { token } = await (
    await dynastyAPI(request('dynasties/' + world.id + '/shares', 'POST'), db, bucket)
  ).json();
  assert.equal(
    (await unpack(await dynastyAPI(request('dynasty-shared/' + token, 'GET', null), db, bucket)))
      .name,
    'Packed',
  );
  assert.equal((await dynastyAPI(put(1, Buffer.from('not gzip')), db, bucket)).status, 400);
  // The size a save inflates to comes from its gzip footer, without inflating it.
  const huge = zlib.gzipSync('{}');
  huge.writeUInt32LE(170000000, huge.length - 4);
  assert.equal((await dynastyAPI(put(1, huge), db, bucket)).status, 413);
  const missing = put(1);
  missing.headers.delete('X-Dynasty-Revision');
  assert.equal((await dynastyAPI(missing, db, bucket)).status, 400);
  const unnamed = put(1);
  unnamed.headers.delete('X-Dynasty-Meta');
  assert.equal((await dynastyAPI(unnamed, db, bucket)).status, 400);
  const elsewhere = put(1);
  elsewhere.headers.set(
    'X-Dynasty-Meta',
    encodeURIComponent(
      JSON.stringify({
        id: 'd-other-world',
        version: 1,
        name: 'X',
        user: 'Coral Gables',
        year: 2026,
      }),
    ),
  );
  assert.equal((await dynastyAPI(elsewhere, db, bucket)).status, 400);
});
test('an account backs up at most 10 dynasties and keeps at most 20 share links', async () => {
  const { dynastyAPI, PACKED_TYPE } = await import('../lib/dynasty-api.mjs'),
    zlib = require('node:zlib'),
    db = database(),
    bucket = fakeBucket();
  const put = (id) => {
    const w = { id, version: 1, name: 'Cap', user: 'Coral Gables', year: 2026 };
    return new Request('https://game.test/api/dynasties/' + id, {
      method: 'PUT',
      headers: {
        'oai-authenticated-user-id': 'owner',
        'Content-Type': PACKED_TYPE,
        'X-Dynasty-Revision': '0',
        'X-Dynasty-Meta': encodeURIComponent(JSON.stringify(w)),
      },
      body: zlib.gzipSync(JSON.stringify(w)),
    });
  };
  for (let n = 0; n < 10; n++)
    assert.equal((await dynastyAPI(put('d-cap-test-' + n), db, bucket)).status, 200);
  const r = await dynastyAPI(put('d-cap-test-10'), db, bucket);
  assert.equal(r.status, 403);
  assert.match((await r.json()).error, /10 dynasties/);
  for (let n = 0; n < 20; n++)
    assert.equal(
      (
        await dynastyAPI(
          request('dynasties/d-cap-test-' + (n % 10) + '/shares', 'POST'),
          db,
          bucket,
        )
      ).status,
      201,
    );
  assert.equal(
    (await dynastyAPI(request('dynasties/d-cap-test-0/shares', 'POST'), db, bucket)).status,
    403,
  );
});
