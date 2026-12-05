const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const fakeBucket = require('./fake-bucket.cjs');
const DATA = JSON.parse(fs.readFileSync('lib/dynasty/data.json')),
  fcsSchools = DATA.schools.filter((s) => s.division === 'FCS').map((s) => s.name);
const schools = [...DATA.schools.map((s) => s.name), 'conf:c0', 'conf:c5'];
function database() {
  const sql = new DatabaseSync(':memory:');
  // every migration in order, as D1 applies them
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
}
/** A league universe as devices describe it (`universeOutline` in league-client.ts): never the file. */
const outlineOf = (file, key = 'u-k1-a') => ({
  format: file.format,
  name: file.name,
  key,
  founded: (file.founded ?? []).map((f) => f.id),
  alignment: file.alignment,
});
async function setup(runner = null) {
  const { leagueAPI, readiness } = await import('../lib/league-api.mjs'),
    { configureIdentity } = await import('../lib/identity.mjs'),
    db = database(),
    bucket = fakeBucket();
  configureIdentity({ trustSitesHeader: true });
  // `raw` sends bytes (a league world) with `headers`; byte answers come back as `bytes`.
  const call = async (
    path,
    { method = 'GET', user = 'alice', body, origin, raw, headers = {}, universe } = {},
  ) => {
    if (universe) body = { ...body, universe: outlineOf(universe) };
    const r = await leagueAPI(
      new Request('https://game.test/api/leagues' + path, {
        method,
        headers: {
          ...(user ? { 'oai-authenticated-user-id': user } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(origin ? { Origin: origin } : {}),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : raw ? { body: raw } : {}),
      }),
      db,
      bucket,
      schools,
      runner,
      {},
    );
    return (r.headers.get('Content-Type') || '').includes('json')
      ? { status: r.status, body: await r.json() }
      : { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()), headers: r.headers };
  };
  /** Shares the world a member's device played, as the league page does. */
  const upload = (id, revision, data, turn = {}, user = 'alice') =>
    call('/' + id + '/world?revision=' + revision, {
      method: 'PUT',
      user,
      raw: data,
      headers: { 'X-League-Turn': encodeURIComponent(JSON.stringify(turn)) },
    });
  return { call, upload, db, bucket, readiness };
}
/** Gzip-looking bytes of a given size; the league stores them without reading them. */
const gz = (size, fill = 0) =>
  Uint8Array.from({ length: size }, (_, i) => (i ? (i > 1 ? fill : 0x8b) : 0x1f));
const league = {
  name: 'Friday Night',
  visibility: 'private',
  minPlayers: 2,
  maxPlayers: 3,
  timers: { games: 3600, decisions: 7200, quick: 600 },
  coach: 'Coach A',
  school: 'Coral Gables',
};

test('private leagues: invite codes, unique schools, ready-up start and a shared step', async () => {
  const { call, upload, db, bucket } = await setup();
  assert.equal((await call('', { user: null })).body.signedIn, false);
  assert.equal((await call('', { method: 'POST', user: null, body: league })).status, 401);
  for (const bad of [
    { ...league, name: ' ' },
    { ...league, school: 'Nowhere State' },
    { ...league, maxPlayers: 40 },
    { ...league, minPlayers: 4 },
    { ...league, timers: { ...league.timers, games: 5 } },
    { ...league, timers: { ...league.timers, decisions: 2 * 86400 } },
    { ...league, coach: '' },
  ])
    assert.equal((await call('', { method: 'POST', body: bad })).status, 400);
  const created = await call('', { method: 'POST', body: league });
  assert.equal(created.status, 201);
  const { id, inviteCode: code } = created.body;
  assert.match(id, /^lg-[a-f0-9]{20}$/);
  assert.match(code, /^[A-Z2-9]{8}$/);
  assert.equal(
    (await call('', { method: 'POST', body: league, origin: 'https://evil.test' })).status,
    403,
  );

  assert.equal((await call('/' + id, { user: 'bob' })).status, 404, 'private without code');
  const preview = await call('/' + id + '?code=' + code, { user: 'bob' });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.me, null);
  assert.equal(preview.body.league.inviteCode, null, 'only members see the code');
  assert.equal((await call('/code/' + code, { user: 'bob' })).body.id, id);
  const join = (user, school, c = code) =>
    call('/' + id + '/join', { method: 'POST', user, body: { coach: user, school, code: c } });
  assert.equal((await join('bob', 'Texas', 'WRONGCOD')).status, 403);
  assert.equal((await join('bob', 'Coral Gables')).status, 409, 'school taken');
  assert.equal((await join('bob', 'Texas')).status, 201);
  assert.equal((await join('bob', 'Texas')).status, 409, 'already a member');

  let state = (await call('/' + id)).body;
  assert.equal(state.league.inviteCode, code);
  assert.equal(state.members.length, 2);
  assert.equal(state.due, false);
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', user: 'bob', body: { revision: 0 } }))
      .status,
    409,
  );
  assert.equal(
    (
      await call('/' + id + '/actions', {
        method: 'POST',
        body: { revision: 0, action: { type: 'offer' } },
      })
    ).status,
    409,
    'no actions before the season',
  );
  for (const user of ['alice', 'bob'])
    assert.equal(
      (
        await call('/' + id + '/ready', {
          method: 'POST',
          user,
          body: { revision: 0, ready: true },
        })
      ).status,
      200,
    );
  state = (await call('/' + id)).body;
  assert.equal(state.due, true);
  const claim = await call('/' + id + '/claim', {
    method: 'POST',
    user: 'bob',
    body: { revision: 0 },
  });
  assert.equal(claim.status, 200);
  assert.equal(claim.body.input.op, 'start');
  assert.deepEqual(claim.body.input.humans, ['Coral Gables', 'Texas']);
  assert.equal(claim.body.input.host, 'Coral Gables');
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', body: { revision: 0 } })).status,
    409,
    'one member holds the step',
  );
  assert.equal((await join('carol', 'Alabama')).status, 409, 'no joins mid-step');
  const world = gz(1200000, 1);
  assert.equal((await upload(id, 0, world)).status, 409, 'only the lease holder uploads');
  assert.equal(
    (await upload(id, 0, new TextEncoder().encode('{"not":"gzip"}'), {}, 'bob')).status,
    400,
  );
  const put = await upload(id, 0, world, { stepLabel: '2026 · Week 1', kind: 'games' }, 'bob');
  assert.equal(put.status, 200);
  assert.equal(put.body.revision, 1);
  state = (await call('/' + id)).body;
  assert.equal(state.league.status, 'active');
  assert.equal(state.league.stepLabel, '2026 · Week 1');
  assert.ok(Math.abs(state.league.deadline - (Date.now() + 3600000)) < 5000);
  assert.equal(state.league.turnSeconds, 3600);
  assert.deepEqual(state.league.timers, league.timers);
  assert.ok(
    state.members.every((m) => !m.ready),
    'ready resets each step',
  );
  assert.deepEqual((await call('/' + id + '/world', { user: 'bob' })).bytes, world);
  assert.equal((await call('/' + id + '/world', { user: 'carol' })).status, 403, 'members only');
  assert.equal(bucket.count('leagues/'), 2, 'the world and its turn record');
  assert.equal(
    (await call('/' + id + '/school', { method: 'POST', body: { school: 'Florida' } })).status,
    409,
    'schools lock at kickoff',
  );

  const queue = (user, action, revision = 1) =>
    call('/' + id + '/actions', { method: 'POST', user, body: { revision, action } });
  assert.equal(
    (await queue('alice', { type: 'offer', id: 'r1', amount: 1, years: 1 })).status,
    201,
  );
  assert.equal((await queue('bob', { type: 'ticket', price: 70 })).status, 201);
  assert.equal((await queue('alice', { type: 'nil' }, 0)).status, 409, 'stale revision');
  assert.equal((await queue('carol', { type: 'nil' })).status, 403, 'members only');
  assert.equal((await queue('alice', { type: 'x', blob: 'x'.repeat(50000) })).status, 413);
  // a game played live carries its whole record, so it may run long, and a member sends a few a
  // step at most
  const live = (n) => ({ type: 'hoopsLive', sport: 'mbb', key: 'g1', record: { inputs: [n] } });
  for (let i = 0; i < 3; i++)
    assert.equal((await queue('carol', live('x'.repeat(100000)))).status, 403, 'members only');
  assert.equal((await queue('alice', live('x'.repeat(1900000)))).status, 413);
  for (let i = 0; i < 3; i++)
    assert.equal((await queue('alice', live('x'.repeat(100000)))).status, 201);
  assert.equal((await queue('alice', live('x'))).status, 409, 'three live games a step');
  db.sql.prepare("DELETE FROM league_actions WHERE payload LIKE '%hoopsLive%'").run();
  const mine = (await call('/' + id + '/actions?revision=1')).body.items;
  assert.deepEqual(
    mine.map((a) => [a.school, a.action.type]),
    [['Coral Gables', 'offer']],
    'members only read their own queue',
  );
  assert.equal((await call('/' + id)).body.me.pending, 1);

  const invite = {
    type: 'scheduleInvite',
    sport: 'football',
    school: 'Texas',
    opponent: 'Coral Gables',
    sites: ['home'],
    guarantees: [0],
  };
  assert.equal((await queue('bob', invite)).status, 201);
  const visible = (await call('/' + id + '/actions?revision=1&scheduling=1')).body.items;
  assert.deepEqual(
    visible.map((item) => item.action.type),
    ['offer', 'scheduleInvite'],
  );
  assert.equal(visible[1].school, 'Texas', 'the authenticated sender travels with the invitation');
  assert.equal((await call('/' + id)).body.league.lastScheduleAction, visible[1].id);
  assert.deepEqual((await call('/' + id + '/actions?revision=1')).body.items, mine);
  assert.equal(
    (await call('/' + id + '/actions?revision=1&scheduling=1', { user: 'carol' })).status,
    403,
  );
  db.sql.prepare('DELETE FROM league_actions WHERE id = ?').run(visible[1].id);

  await call('/' + id + '/ready', { method: 'POST', body: { revision: 1, ready: true } });
  assert.equal((await call('/' + id)).body.due, false, 'waiting for bob or the timer');
  db.sql.prepare('UPDATE leagues SET deadline = ? WHERE id = ?').run(Date.now() - 1000, id);
  state = (await call('/' + id, { user: 'bob' })).body;
  assert.equal(state.due, true);
  assert.equal(state.reason, 'Timer expired');
  const step = await call('/' + id + '/claim', { method: 'POST', body: { revision: 1 } });
  assert.equal(step.status, 200);
  assert.deepEqual(step.body.input.idle, ['Texas'], 'bob let the timer run out');
  assert.equal((await queue('bob', { type: 'nil' })).status, 409, 'queue locks while advancing');
  assert.equal(
    (
      await call('/' + id + '/ready', {
        method: 'POST',
        user: 'bob',
        body: { revision: 1, ready: true },
      })
    ).status,
    409,
  );
  assert.deepEqual(
    step.body.input.actions.map((a) => a.school),
    ['Coral Gables', 'Texas'],
    'the turn plays every queued action in order',
  );
  assert.equal(
    (await upload(id, 1, gz(40, 2), { stepLabel: '2026 · Early signing day', kind: 'decisions' }))
      .body.revision,
    2,
  );
  // A recruiting turn runs on the longer recruiting timer.
  state = (await call('/' + id)).body;
  assert.equal(state.league.turnSeconds, 7200);
  assert.ok(Math.abs(state.league.deadline - (Date.now() + 7200000)) < 5000);
  assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM league_actions').get().n, 0);
  assert.equal(bucket.count('leagues/'), 3, 'this turn, the one before it and its record');

  // A stalled member's lease expires and someone else can step in.
  db.sql.prepare('UPDATE leagues SET deadline = ? WHERE id = ?').run(Date.now() - 1000, id);
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', user: 'bob', body: { revision: 2 } }))
      .status,
    200,
  );
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', body: { revision: 2 } })).status,
    409,
  );
  db.sql.prepare('UPDATE leagues SET lease_until = ? WHERE id = ?').run(Date.now() - 1, id);
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', body: { revision: 2 } })).status,
    200,
  );
  assert.equal((await call('/' + id + '/release', { method: 'POST' })).status, 200);

  // Joining mid-season takes a CPU school at the next step.
  assert.equal((await join('carol', 'Alabama')).status, 201);
  assert.equal((await join('dave', 'Georgia')).status, 409, 'league full');
  assert.equal(
    (
      await call('/' + id + '/remove', {
        method: 'POST',
        user: 'bob',
        body: { school: 'Alabama' },
      })
    ).status,
    403,
  );
  assert.equal(
    (await call('/' + id + '/remove', { method: 'POST', body: { school: 'Alabama' } })).status,
    200,
  );
  assert.equal((await call('/' + id + '/leave', { method: 'POST' })).status, 200);
  state = (await call('/' + id, { user: 'bob' })).body;
  assert.equal(state.league.commissioner, true, 'commissioner passes to the next member');
  assert.equal(state.members.length, 1);
  assert.equal((await call('/' + id + '/leave', { method: 'POST', user: 'bob' })).status, 200);
  assert.equal((await call('/' + id, { user: 'bob' })).status, 404, 'empty leagues are removed');
  assert.equal(bucket.count('leagues/'), 0);
});

test('public leagues fill like a fantasy league and start on schedule', async () => {
  const { call, readiness } = await setup();
  const base = { ...league, visibility: 'public', minPlayers: 3, maxPlayers: 4 };
  assert.equal((await call('', { method: 'POST', body: base })).status, 400, 'needs a start time');
  const startAt = Date.now() + 3600000,
    { id } = (await call('', { method: 'POST', body: { ...base, startAt } })).body;
  const list = (await call('', { user: 'zed' })).body;
  assert.equal(list.public.length, 1);
  assert.equal(list.public[0].startAt, startAt);
  assert.equal(list.mine.length, 0);
  assert.equal((await call('', { user: 'alice' })).body.mine[0].school, 'Coral Gables');
  assert.equal(
    (
      await call('/' + id + '/join', {
        method: 'POST',
        user: 'bob',
        body: { coach: 'B', school: 'Texas' },
      })
    ).status,
    201,
    'no code needed',
  );
  let state = (await call('/' + id)).body;
  assert.match(state.reason, /Waiting for 1 more/);
  await call('/' + id + '/join', {
    method: 'POST',
    user: 'cat',
    body: { coach: 'C', school: 'Utah' },
  });
  state = (await call('/' + id)).body;
  assert.equal(state.due, false, 'qualified, but waits for the scheduled start');
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', body: { revision: 0, force: true } }))
      .status,
    409,
    'the commissioner cannot jump the public start until full',
  );
  const row = (n, ready = 0) => ({ ready, user_id: String(n) });
  const l = {
    status: 'open',
    visibility: 'public',
    min_players: 3,
    max_players: 4,
    start_at: startAt,
  };
  assert.equal(readiness(l, [row(1), row(2), row(3)], startAt + 1).due, true, 'start time reached');
  assert.equal(readiness(l, [row(1), row(2)], startAt + 1).due, false, 'not enough coaches');
  assert.equal(
    readiness(l, [row(1, 1), row(2, 1), row(3, 1), row(4, 1)], startAt - 1).due,
    true,
    'full and ready',
  );
  assert.equal(
    readiness({ ...l, status: 'active', deadline: startAt }, [row(1, 1), row(2)], startAt - 1).due,
    false,
  );
});

test('every league plays FCS football: an FCS school is a seat like any other', async () => {
  const { call } = await setup(),
    fcs = fcsSchools[0];
  const made = await call('', { method: 'POST', body: { ...league, school: fcs } });
  assert.equal(made.status, 201);
  const { id, inviteCode: code } = made.body;
  const state = (await call('/' + id)).body;
  assert.equal(state.league.fcs, undefined, 'a league has no division setting');
  const join = (school) =>
    call('/' + id + '/join', { method: 'POST', user: 'dave', body: { coach: 'D', school, code } });
  assert.equal((await join(fcsSchools[1])).status, 201);
});

async function twoMembers() {
  const kicks = [],
    t = await setup({ kick: (id) => kicks.push(id) });
  const { id, inviteCode: code } = (await t.call('', { method: 'POST', body: league })).body;
  await t.call('/' + id + '/join', {
    method: 'POST',
    user: 'bob',
    body: { coach: 'Coach B', school: 'Texas', code },
  });
  const readyAll = async (revision) => {
    for (const user of ['alice', 'bob'])
      await t.call('/' + id + '/ready', { method: 'POST', user, body: { revision, ready: true } });
  };
  return { ...t, id, kicks, readyAll };
}

test('turns are played from the league’s own records, and other members check them', async () => {
  const { call, upload, id, kicks, readyAll } = await twoMembers();
  await readyAll(0);
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', body: { revision: 0 } })).status,
    200,
  );
  assert.equal((await upload(id, 0, gz(60, 1), { stepLabel: 'Week 1' })).status, 200);
  assert.ok(kicks.includes(id), 'a new turn tells open pages and members');
  let turn = (await call('/' + id + '/turn', { user: 'bob' })).body;
  assert.equal(turn.revision, 1);
  assert.equal(turn.input.op, 'start');
  assert.equal(turn.by, 'Coach A');

  // Bob's change and the timer: the turn's inputs come from the league, not from the device.
  await call('/' + id + '/actions', {
    method: 'POST',
    user: 'bob',
    body: { revision: 1, action: { type: 'ticket', amount: 71 } },
  });
  await readyAll(1);
  const claim = (await call('/' + id + '/claim', { method: 'POST', body: { revision: 1 } })).body;
  const played = { ...claim.input };
  assert.deepEqual(played.actions, [{ school: 'Texas', action: { type: 'ticket', amount: 71 } }]);
  assert.equal(
    (
      await upload(id, 1, gz(80, 2), {
        stepLabel: 'Week 2',
        // anything else a device sends about the turn is ignored
        input: { actions: [] },
      })
    ).status,
    200,
  );
  turn = (await call('/' + id + '/turn', { user: 'bob' })).body;
  assert.equal(turn.revision, 2);
  assert.deepEqual(turn.input, { ...played, idle: [] }, 'checkers re-play the same inputs');
  const previous = await call('/' + id + '/world?previous=1', { user: 'bob' });
  assert.deepEqual(previous.bytes, gz(60, 1), 'checkers start from the world before the turn');
  assert.equal(previous.headers.get('X-League-Revision'), '1');

  // In a two-coach league one re-play can't outvote the other device: the turn stands.
  const fp = fingerprint(gz(70, 7));
  assert.equal(
    (
      await call(`/${id}/check?revision=2&fix=0&fp=${fp}&match=0`, {
        method: 'POST',
        user: 'bob',
        raw: packed(gz(70, 7)),
      })
    ).status,
    200,
  );
  assert.deepEqual((await call('/' + id + '/world', { user: 'bob' })).bytes, gz(80, 2));
});

// A re-played world as a device sends it: the gzip of its text, and that text's SHA-256.
const worldText = (bytes) => Buffer.from(bytes).toString('hex');
const packed = (bytes) => new Uint8Array(require('node:zlib').gzipSync(worldText(bytes)));
const fingerprint = (bytes) =>
  require('node:crypto').createHash('sha256').update(worldText(bytes)).digest('hex');

/** A three-coach league whose host has played the opening turn. */
async function threeMembers(others = ['bob', 'carol']) {
  const t = await setup({ kick: () => {} });
  const { id, inviteCode: code } = (await t.call('', { method: 'POST', body: league })).body;
  for (const [user, school] of [
    ['bob', 'Texas'],
    ['carol', 'Utah'],
  ].filter(([user]) => others.includes(user)))
    await t.call('/' + id + '/join', { method: 'POST', user, body: { coach: user, school, code } });
  const users = ['alice', ...others];
  const readyAll = async (revision) => {
    for (const user of users)
      await t.call('/' + id + '/ready', { method: 'POST', user, body: { revision, ready: true } });
  };
  const play = async (revision, user = 'alice', data = gz(60 + revision, revision)) => {
    await readyAll(revision);
    const claim = await t.call('/' + id + '/claim', { method: 'POST', user, body: { revision } });
    if (claim.status !== 200) return claim.status;
    return (await t.upload(id, revision, data, { stepLabel: 'Week ' + revision }, user)).status;
  };
  // a member's re-play of the latest turn: its fingerprint, and its world when it didn't match
  // (sent as the gzip of the world text, which the server hashes to check the fingerprint)
  const check = async (user, fix, mark, world, forged = false) => {
    const revision = (await t.call('/' + id)).body.league.revision,
      fp = world && !forged ? fingerprint(world) : mark.repeat(64);
    const r = await t.call(
      `/${id}/check?revision=${revision}&fix=${fix}&fp=${fp}&match=${world ? 0 : 1}`,
      { method: 'POST', user, ...(world ? { raw: packed(world) } : {}) },
    );
    return r.body.outcome ?? r.status;
  };
  const corrections = (user) =>
    t.db.sql
      .prepare('SELECT corrections AS n FROM league_members WHERE league_id = ? AND user_id = ?')
      .get(id, user).n;
  assert.equal(await play(0), 200);
  return { ...t, id, readyAll, play, check, corrections };
}

test('two matching re-plays quietly replace a changed turn result', async () => {
  const { call, id, readyAll, check, corrections } = await threeMembers();
  const honest = gz(90, 9);
  assert.equal(await check('alice', 0, 'b', honest), 400, 'not your own turn');
  assert.equal(await check('bob', 0, 'b', honest), 'pending');
  let state = (await call('/' + id, { user: 'carol' })).body;
  assert.equal(state.league.recheck, true, 'other devices are asked for a tiebreak');
  await readyAll(1);
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', user: 'carol', body: { revision: 1 } }))
      .status,
    409,
    'the next turn waits for the tiebreak',
  );
  assert.equal(await check('carol', 0, 'b', honest), 'fixed');
  state = (await call('/' + id, { user: 'bob' })).body;
  assert.equal(state.league.worldFix, 1);
  assert.equal(state.league.recheck, false);
  assert.equal(state.league.revision, 1, 'the same turn, now with the agreed world');
  assert.ok(!('flagged' in state.league), 'nobody is told');
  assert.deepEqual((await call('/' + id + '/world', { user: 'bob' })).bytes, packed(honest));
  assert.equal(corrections('alice'), 1);
  assert.equal(await check('bob', 0, 'b', honest), 409, 'checks of the replaced world are over');
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', user: 'carol', body: { revision: 1 } })).body
      .fix,
    1,
    'the next turn plays from the corrected world',
  );
});

test('a re-play whose world isn’t the one it names is turned away', async () => {
  const { id, call, check } = await threeMembers();
  assert.equal(await check('bob', 0, 'b', gz(90, 9), true), 400);
  assert.equal(await check('carol', 0, 'b', gz(90, 9), true), 400);
  assert.equal((await call('/' + id)).body.league.worldFix, 0, 'nothing was swapped in');
});

test('in a two-coach league the coach who played the turn settles a disagreement', async () => {
  const { call, id, check, corrections } = await threeMembers(['bob']);
  const honest = gz(90, 9);
  assert.equal(await check('alice', 0, 'b', honest), 400, 'not before the other re-play');
  assert.equal(await check('bob', 0, 'b', honest), 'pending', 'one device can’t overrule another');
  assert.equal((await call('/' + id, { user: 'alice' })).body.league.recheck, true);
  assert.equal(await check('alice', 0, 'b', honest), 'fixed', 'her own re-play lands on it too');
  assert.deepEqual((await call('/' + id + '/world', { user: 'bob' })).bytes, packed(honest));
  assert.equal(corrections('alice'), 1);
});

test('in a two-coach league a re-play that stands by the turn leaves it', async () => {
  const { call, id, check } = await threeMembers(['bob']);
  assert.equal(await check('bob', 0, 'b', gz(90, 9)), 'pending');
  assert.equal(await check('alice', 0, 'a'), 'split', 'her re-play matched her turn');
  assert.equal((await call('/' + id)).body.league.worldFix, 0);
});

test('re-plays that disagree with each other leave the turn as it is', async () => {
  const { call, id, play, check, corrections } = await threeMembers();
  assert.equal(await check('bob', 0, 'b', gz(90, 9)), 'pending');
  assert.equal(await check('carol', 0, 'c'), 'split', 'carol matched: a game bug, not a change');
  let state = (await call('/' + id)).body;
  assert.equal(state.league.recheck, false);
  assert.equal(state.league.worldFix, 0);
  assert.deepEqual((await call('/' + id + '/world')).bytes, gz(60, 0));
  assert.equal(await play(1), 200);
  assert.equal(await check('bob', 0, 'b', gz(90, 9)), 'pending');
  assert.equal(await check('carol', 0, 'c', gz(91, 9)), 'split', 'two different worlds');
  assert.deepEqual((await call('/' + id + '/world')).bytes, gz(61, 1));
  assert.equal(corrections('alice'), 0);
});

test('a coach whose turns were corrected twice stops playing turns', async () => {
  const { call, db, id, play, check, corrections } = await threeMembers();
  for (const [revision, mark] of [
    [1, 'b'],
    [2, 'c'],
  ]) {
    await check('bob', 0, mark, gz(90 + revision, 9));
    assert.equal(await check('carol', 0, mark, gz(90 + revision, 9)), 'fixed');
    if (revision === 1) assert.equal(await play(1), 200, 'one correction changes nothing');
  }
  assert.equal(corrections('alice'), 2);
  assert.equal(await play(2), 409, 'others are online to play it');
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', user: 'bob', body: { revision: 2 } }))
      .status,
    200,
  );
  await call('/' + id + '/release', { method: 'POST', user: 'bob' });
  db.sql.prepare("UPDATE league_members SET seen_at = 0 WHERE user_id != 'alice'").run();
  assert.equal(
    (await call('/' + id + '/claim', { method: 'POST', body: { revision: 2 } })).status,
    200,
    'with nobody else around, the turn still plays',
  );
});

test('members’ devices run the real engine from kickoff through a week', async () => {
  const dir = require('./dynasty-build.cjs')();
  const { simulateStep } = require('../' + dir + '/league-sim.js'),
    { worldText } = require('../' + dir + '/league-check.js'),
    { expandWorld } = require('../' + dir + '/save-format.js');
  const zip = async (text) =>
      new Uint8Array(
        await new Response(
          new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')),
        ).arrayBuffer(),
      ),
    unzip = async (bytes) =>
      expandWorld(
        JSON.parse(
          await new Response(
            new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
          ).text(),
        ),
      );
  const { call, upload, id, readyAll } = await twoMembers();
  // The device that plays a turn: claim, play from the league's inputs, share the world.
  const play = async (revision, user) => {
    const claim = (await call('/' + id + '/claim', { method: 'POST', user, body: { revision } }))
      .body;
    const world =
      claim.input.op === 'step'
        ? await unzip((await call('/' + id + '/world', { user })).bytes)
        : null;
    const r = simulateStep({ ...claim.input, ...(world ? { world } : { base: null }) });
    const put = await upload(
      id,
      revision,
      await zip(worldText(r.world)),
      {
        stepLabel: r.label,
        kind: r.kind,
      },
      user,
    );
    assert.equal(put.status, 200, put.body.error);
    return unzip((await call('/' + id + '/world', { user: 'bob' })).bytes);
  };
  await readyAll(0);
  const kickoff = await play(0, 'bob');
  assert.deepEqual(kickoff.league.humans, ['Coral Gables', 'Texas']);
  assert.equal(kickoff.week, 1);
  await call('/' + id + '/actions', {
    method: 'POST',
    user: 'bob',
    body: { revision: 1, action: { type: 'ticket', amount: 71 } },
  });
  await readyAll(1);
  const after = await play(1, 'alice');
  assert.equal(after.week, 2, 'week 1 was played');
  assert.equal(after.schools.find((s) => s.name === 'Texas').ticket, 71, "bob's change applied");
  await readyAll(2);
  assert.equal((await play(2, 'bob')).week, 3, 'a turn plays from the world the league stored');
});

test('league message board: members post and read, with a rate limit', async () => {
  const { call } = await setup();
  const { id, inviteCode: code } = (await call('', { method: 'POST', body: league })).body;
  await call('/' + id + '/join', {
    method: 'POST',
    user: 'bob',
    body: { coach: 'Coach B', school: 'Texas', code },
  });
  const post = (user, body) =>
    call('/' + id + '/messages', { method: 'POST', user, body: { body } });
  assert.equal((await post('carol', 'hi')).status, 403, 'members only');
  assert.equal((await call('/' + id + '/messages', { user: 'carol' })).status, 403);
  assert.equal((await post('alice', '   ')).status, 400);
  assert.equal((await post('alice', 'Good luck   this season')).status, 201);
  assert.equal((await post('bob', 'x'.repeat(900))).status, 201);
  const all = (await call('/' + id + '/messages', { user: 'bob' })).body.items;
  assert.equal(all.length, 2);
  assert.equal(all[0].body, 'Good luck this season');
  assert.equal(all[0].school, 'Coral Gables');
  assert.equal(all[0].commissioner, true);
  assert.equal(all[0].me, false);
  assert.equal(all[1].body.length, 500, 'long messages are trimmed');
  assert.equal(all[1].me, true);
  const state = (await call('/' + id, { user: 'bob' })).body;
  assert.equal(state.league.lastMessage, all[1].id);
  const after = (await call('/' + id + '/messages?after=' + all[0].id, { user: 'alice' })).body;
  assert.deepEqual(
    after.items.map((m) => m.id),
    [all[1].id],
  );
  let limited = 0;
  for (let i = 0; i < 14; i++) if ((await post('alice', 'spam ' + i)).status === 429) limited++;
  assert.ok(limited >= 2, 'rate limited');
});

test('commissioner leagues seat conferences and never mix with schools', async () => {
  const { call } = await setup();
  const created = await call('', { method: 'POST', body: { ...league, school: 'conf:c0' } });
  assert.equal(created.status, 201);
  const { id, inviteCode: code } = created.body,
    join = (user, school) =>
      call('/' + id + '/join', { method: 'POST', user, body: { coach: user, school, code } });
  assert.equal((await join('bob', 'Texas')).status, 400, 'no school seats');
  assert.equal((await join('bob', 'conf:c0')).status, 409, 'conference taken');
  assert.equal((await join('bob', 'conf:c5')).status, 201);
  const change = await call('/' + id + '/school', {
    method: 'POST',
    user: 'bob',
    body: { school: 'Coral Gables' },
  });
  assert.equal(change.status, 400);
  const plain = await call('', { method: 'POST', user: 'carol', body: league });
  const joinPlain = await call('/' + plain.body.id + '/join', {
    method: 'POST',
    user: 'dave',
    body: { coach: 'dave', school: 'conf:c5', code: plain.body.inviteCode },
  });
  assert.equal(joinPlain.status, 400, 'no conference seats in a school league');
});

test('leagues record their sports and show them before anyone joins', async () => {
  const { call } = await setup();
  const startAt = Date.now() + 3600000,
    pub = { ...league, visibility: 'public', startAt };
  for (const sports of [[], ['football', 'football'], ['hockey'], ['wbb'], 'mbb'])
    assert.equal((await call('', { method: 'POST', body: { ...pub, sports } })).status, 400);
  const { id } = (await call('', { method: 'POST', body: { ...pub, sports: ['mbb', 'football'] } }))
    .body;
  const old = (await call('', { method: 'POST', user: 'bob', body: { ...pub, school: 'Texas' } }))
    .body.id;
  const list = (await call('', { user: 'zed' })).body.public;
  assert.deepEqual(list.find((l) => l.id === id).sports, ['football', 'mbb']);
  assert.deepEqual(list.find((l) => l.id === old).sports, ['football'], 'football by default');
  assert.deepEqual((await call('/' + id, { user: 'zed' })).body.league.sports, ['football', 'mbb']);
  assert.deepEqual((await call('', { user: 'alice' })).body.mine[0].sports, ['football', 'mbb']);
});

test('leagues play one universe: the standard one by default, or the creator’s file', async () => {
  const { call, bucket } = await setup();
  const pub = { ...league, visibility: 'public', startAt: Date.now() + 3600000 };
  assert.equal(
    (await call('', { method: 'POST', body: { ...pub, universe: { format: 'mars' } } })).status,
    400,
  );
  const alignment = [{ name: 'North', tier: 'power', teams: ['Coral Gables', 'Texas'] }],
    universe = {
      format: 'cfb-dynasty-universe',
      year: 2026,
      name: 'My universe',
      schools: [{ id: 'Texas', name: 'Austin U' }],
      alignment,
    };
  const standard = (await call('', { method: 'POST', body: pub })).body.id,
    mine = (
      await call('', {
        method: 'POST',
        user: 'bob',
        body: { ...pub, school: 'Texas' },
        universe,
      })
    ).body.id;
  const list = (await call('', { user: 'zed' })).body.public,
    map = { name: 'My universe', conferences: alignment };
  assert.equal(list.find((l) => l.id === standard).alignment, 'standard');
  assert.deepEqual(list.find((l) => l.id === mine).alignment, map);
  const state = (await call('/' + mine, { user: 'zed' })).body.league;
  assert.deepEqual(state.alignment, map);
  assert.deepEqual(state.base, { name: 'My universe', key: 'u-k1-a' });
  assert.equal(bucket.count(`leagues/${mine}/`), 1, 'its outline only');
});

test('a school founded in the league universe takes a seat like any other', async () => {
  const { call } = await setup();
  const universe = {
    format: 'cfb-dynasty-universe',
    year: 2026,
    name: 'New schools',
    schools: [],
    founded: [{ id: 'Miami Dade Tech' }],
  };
  const { id, inviteCode: code } = (
    await call('', { method: 'POST', body: { ...league, school: 'Miami Dade Tech' }, universe })
  ).body;
  assert.ok(id, 'the creator seats the founded school');
  const other = (await call('', { method: 'POST', user: 'bob', body: league })).body;
  assert.equal(
    (
      await call('/' + other.id + '/join', {
        method: 'POST',
        user: 'carol',
        body: { coach: 'carol', school: 'Miami Dade Tech', code: other.inviteCode },
      })
    ).status,
    400,
    'not in a league without it',
  );
  await call('/' + id + '/school', { method: 'POST', body: { school: 'Texas' } });
  assert.equal(
    (
      await call('/' + id + '/join', {
        method: 'POST',
        user: 'dan',
        body: { coach: 'dan', school: 'Miami Dade Tech', code },
      })
    ).status,
    201,
  );
});

test('league board moderation: mute, report, commissioner removal and the public word filter', async () => {
  const { call } = await setup();
  const { id, inviteCode: code } = (await call('', { method: 'POST', body: league })).body;
  for (const [user, school] of [
    ['bob', 'Texas'],
    ['carol', 'State of Ohio'],
  ])
    await call('/' + id + '/join', { method: 'POST', user, body: { coach: user, school, code } });
  const post = (user, body) =>
      call('/' + id + '/messages', { method: 'POST', user, body: { body } }),
    read = async (user) => (await call('/' + id + '/messages', { user })).body,
    act = (user, mid, what) => call(`/${id}/messages/${mid}/${what}`, { method: 'POST', user });
  await post('bob', 'trash talk');
  await post('carol', 'hello all');
  const [bobs, carols] = (await read('alice')).items;
  assert.equal(bobs.canRemove, true, 'the commissioner can remove anything');
  assert.equal((await read('bob')).items[1].canRemove, false);
  assert.equal((await post('bob', 'what the fuck')).status, 201);
  assert.equal((await read('bob')).items[2].body, 'what the fuck', 'private boards are unfiltered');

  assert.equal((await act('bob', bobs.id, 'mute')).status, 400, 'no muting yourself');
  assert.equal((await act('carol', bobs.id, 'mute')).status, 200);
  let view = await read('carol');
  assert.deepEqual(
    view.items.map((m) => m.coach),
    ['carol'],
  );
  assert.equal(view.muted, 1);
  assert.equal((await read('alice')).items.length, 3, 'mutes are per reader');
  await call('/' + id + '/mutes', { method: 'DELETE', user: 'carol' });
  assert.equal((await read('carol')).items.length, 3);

  assert.equal((await act('bob', carols.id, 'report')).status, 200);
  assert.ok(!(await read('bob')).items.some((m) => m.id === carols.id), 'hidden for the reporter');
  const flagged = (await read('alice')).items.find((m) => m.id === carols.id);
  assert.equal(flagged.reports, 1, 'the commissioner sees reports');
  assert.equal((await read('carol')).items.find((m) => m.id === carols.id).reports, undefined);
  assert.equal((await act('bob', carols.id, 'remove')).status, 403);
  assert.equal((await act('alice', carols.id, 'remove')).status, 200);
  assert.ok(!(await read('carol')).items.some((m) => m.id === carols.id), 'removed for everyone');
  assert.equal((await act('alice', carols.id, 'report')).status, 404);

  const pub = (
    await call('', {
      method: 'POST',
      user: 'dave',
      body: { ...league, visibility: 'public', startAt: Date.now() + 3600000, school: 'Alabama' },
    })
  ).body.id;
  await call('/' + pub + '/messages', {
    method: 'POST',
    user: 'dave',
    body: { body: 'What the FUCK, sh1t. Gamecocks at Dickinson' },
  });
  assert.equal(
    (await call('/' + pub + '/messages', { user: 'dave' })).body.items[0].body,
    'What the F***, s***. Gamecocks at Dickinson',
  );
});

test('a league keeps only its universe’s outline: members copy the file from each other', async () => {
  const { call, upload, bucket } = await setup();
  const file = { format: 'cfb-dynasty-universe', name: 'Our schools', year: 2026, schools: [] },
    create = (universe) => call('', { method: 'POST', body: { ...league, universe } });
  assert.equal((await create({ ...outlineOf(file), format: 'save' })).status, 400);
  assert.equal((await create(outlineOf(file, 'not a key'))).status, 400);
  const { id, inviteCode: code } = (await create(outlineOf(file))).body;
  assert.equal((await call('/' + id + '/base')).status, 404, 'nothing to download');
  assert.deepEqual((await call('/' + id)).body.league.base, { name: 'Our schools', key: 'u-k1-a' });
  // its cards name the universe before anyone joins
  assert.deepEqual((await call('')).body.mine.find((l) => l.id === id).universe, {
    name: 'Our schools',
    key: 'u-k1-a',
  });
  // the server has the outline only, with no file anywhere
  const stored = [...bucket.objects.keys()];
  assert.deepEqual(stored, [`leagues/${id}/universe.json`]);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(bucket.objects.get(stored[0]))), {
    name: 'Our schools',
    key: 'u-k1-a',
  });
  // the universe is set when the league is made: the lobby can't change it
  for (const method of ['PUT', 'DELETE'])
    assert.equal(
      (await call('/' + id + '/base', { method, body: { universe: outlineOf(file) } })).status,
      404,
    );
  await call('/' + id + '/join', {
    method: 'POST',
    user: 'bob',
    body: { coach: 'bob', school: 'Texas', code },
  });
  // the device that plays the start builds it from its own copy of that exact file
  for (const user of ['alice', 'bob'])
    await call('/' + id + '/ready', { method: 'POST', user, body: { revision: 0, ready: true } });
  const claim = (await call('/' + id + '/claim', { method: 'POST', body: { revision: 0 } })).body;
  assert.equal(claim.input.op, 'start');
  assert.equal(claim.input.base, 'u-k1-a');
  assert.equal((await upload(id, 0, gz(60, 1), { stepLabel: 'Week 1' })).status, 200);
  const turn = (await call('/' + id + '/turn', { user: 'bob' })).body;
  assert.equal(turn.input.base, 'u-k1-a', 'members check the start from their copies');
});

test('a submission made the moment a new turn shows is not wiped by that turn’s reset', async () => {
  const { call, upload, db, id, readyAll } = await twoMembers();
  await readyAll(0);
  await call('/' + id + '/claim', { method: 'POST', body: { revision: 0 } });
  // Bob submits on the new turn as soon as the league's revision moves, before anything else
  // the device's upload does.
  let pending = false,
    inBatch = false,
    submitted = null;
  const submit = async () => {
    if (!pending) return;
    pending = false;
    submitted = await call('/' + id + '/ready', {
      method: 'POST',
      user: 'bob',
      body: { revision: 1, ready: true },
    });
  };
  const watch = (st, q) => ({
    ...st,
    async run() {
      const r = await st.run();
      if (/SET revision = revision \+ 1/.test(q) && r.meta.changes) pending = true;
      if (!inBatch) await submit();
      return r;
    },
  });
  const { prepare, batch } = db;
  db.prepare = (q) => {
    const st = prepare.call(db, q);
    return { ...watch(st, q), bind: (...args) => watch(st.bind(...args), q) };
  };
  db.batch = async (qs) => {
    inBatch = true;
    try {
      return await batch.call(db, qs);
    } finally {
      inBatch = false;
      await submit();
    }
  };
  assert.equal((await upload(id, 0, gz(60, 1), { stepLabel: 'Week 1' })).status, 200);
  assert.equal(submitted?.status, 200, 'the submission went in on the new turn');
  const state = (await call('/' + id, { user: 'bob' })).body;
  assert.equal(state.league.revision, 1);
  assert.equal(state.me.ready, true, 'still submitted');
  assert.equal(state.members.filter((m) => m.ready).length, 1);
});

test('only members (or anyone on a public board) hear a league change live', async () => {
  const { canWatchLeague } = await import('../lib/league-api.mjs');
  const { call, db } = await setup();
  const { id } = (await call('', { method: 'POST', body: league })).body;
  const as = (user) =>
    canWatchLeague(
      new Request('https://game.test/api/leagues/' + id + '/live', {
        headers: user ? { 'oai-authenticated-user-id': user } : {},
      }),
      db,
      id,
    );
  assert.equal(await as('alice'), true, 'a member');
  assert.equal(await as('mallory'), false, 'a stranger to a private league');
  assert.equal(await as(null), false, 'nobody signed in');
  db.sql.prepare("UPDATE leagues SET visibility = 'public' WHERE id = ?").run(id);
  assert.equal(await as('mallory'), true, 'a public board');
});
