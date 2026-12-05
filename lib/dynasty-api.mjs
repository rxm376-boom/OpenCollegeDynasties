import { requestUser } from './identity.mjs';
const json = (d, s = 200) =>
  Response.json(d, {
    status: s,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
const fail = (s, m) => {
  throw Object.assign(Error(m), { status: s });
};
// Saves travel and rest gzip-compressed: about an eighth of their JSON size. The client sends
// the compressed world with its base revision and a small header of its id, name, school and
// year. The server stores the same bytes in R2 without parsing them (a full world parsed needs
// more memory than a Worker has) and keeps only the header and the object's snapshot id in D1.
// It checks the gzip header and the size it inflates to; every client validates a world when it
// loads one.
export const PACKED_TYPE = 'application/vnd.cfb-dynasty+gzip';
const MAX_PACKED = 16000000,
  MAX_PACKED_WORLD = 160000000,
  // Per-account limits on backed-up dynasties and share links. An upload replaces the
  // dynasty's previous snapshot, so storage stays bounded by these counts.
  MAX_DYNASTIES = 10,
  MAX_SHARES = 20;
// Reads the gzip header and the inflated size from its last four bytes instead of inflating, so
// a save upload costs almost no CPU. A client still validates a world when it loads one.
function checkPacked(bytes) {
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b || bytes[2] !== 8)
    fail(400, 'Invalid compressed save.');
  const n = bytes.length,
    size = (bytes[n - 4] | (bytes[n - 3] << 8) | (bytes[n - 2] << 16) | (bytes[n - 1] << 24)) >>> 0;
  if (!size) fail(400, 'Invalid compressed save.');
  if (size > MAX_PACKED_WORLD) fail(413, 'Dynasty backup is too large.');
}
function packedHeader(request) {
  try {
    const h = JSON.parse(decodeURIComponent(request.headers.get('X-Dynasty-Meta') || ''));
    return h && typeof h === 'object' ? h : null;
  } catch {
    return null;
  }
}
/** The R2 key of one stored snapshot of a dynasty. */
export const dynastyKey = (owner, world, snapshot) => `dynasties/${owner}/${world}/${snapshot}`;
/** Deletes every object under a prefix. */
export async function deletePrefix(bucket, prefix) {
  for (let cursor; ; ) {
    const page = await bucket.list({ prefix, cursor });
    if (page.objects.length) await bucket.delete(page.objects.map((o) => o.key));
    if (!page.truncated) break;
    cursor = page.cursor;
  }
}
// A world response returns the stored packed bytes.
async function worldResponse(bucket, key, revision) {
  const object = await bucket.get(key);
  if (!object) fail(404, 'Dynasty not found.');
  return new Response(object.body, {
    headers: {
      'Content-Type': PACKED_TYPE,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(revision === undefined ? {} : { 'X-Dynasty-Revision': String(revision) }),
    },
  });
}
async function readUpload(request) {
  if (request.headers.get('Content-Type') !== PACKED_TYPE) fail(415, 'Send a packed dynasty save.');
  if (Number(request.headers.get('Content-Length')) > MAX_PACKED)
    fail(413, 'Dynasty backup is too large.');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_PACKED) fail(413, 'Dynasty backup is too large.');
  checkPacked(bytes);
  const revision = request.headers.get('X-Dynasty-Revision');
  return {
    world: packedHeader(request),
    revision: revision === null ? NaN : Number(revision),
    bytes,
  };
}
export async function dynastyAPI(request, db, bucket) {
  try {
    const url = new URL(request.url),
      parts = url.pathname.split('/').filter(Boolean).slice(1),
      user = await requestUser(request, db);
    if (
      request.method !== 'GET' &&
      request.headers.get('Origin') &&
      request.headers.get('Origin') !== url.origin
    )
      fail(403, 'Cross-origin writes are not allowed.');
    if (parts[0] === 'dynasty-shared' && request.method === 'GET') {
      if (!/^[a-f0-9]{64}$/.test(parts[1] || '')) fail(404, 'Shared dynasty not found.');
      const s = await db
        .prepare('SELECT owner_id,world_id,snapshot FROM dynasty_shares WHERE token = ?')
        .bind(parts[1])
        .first();
      if (!s) fail(404, 'This link is unavailable.');
      return worldResponse(bucket, dynastyKey(s.owner_id, s.world_id, s.snapshot));
    }
    if (!user) fail(401, 'Sign in to sync dynasties.');
    if (parts.length === 1 && request.method === 'GET') {
      const r = await db
        .prepare(
          'SELECT id,name,school,year,revision,updated_at FROM dynasties WHERE owner_id = ? ORDER BY updated_at DESC',
        )
        .bind(user)
        .all();
      return json({
        items: r.results.map((x) => ({
          id: x.id,
          name: x.name,
          user: x.school,
          year: x.year,
          revision: x.revision,
          updated: x.updated_at,
        })),
      });
    }
    const id = parts[1];
    if (!/^d-[a-zA-Z0-9-]{8,90}$/.test(id || '')) fail(400, 'Invalid dynasty.');
    const current = await db
      .prepare('SELECT revision,snapshot FROM dynasties WHERE owner_id = ? AND id = ?')
      .bind(user, id)
      .first();
    if (parts.length === 2 && request.method === 'GET') {
      if (!current) fail(404, 'Dynasty not found.');
      return worldResponse(bucket, dynastyKey(user, id, current.snapshot), current.revision);
    }
    if (parts.length === 2 && request.method === 'PUT') {
      const { world: w, revision, bytes } = await readUpload(request);
      if (
        !w ||
        w.id !== id ||
        w.version !== 1 ||
        typeof w.name !== 'string' ||
        w.name.length > 80 ||
        typeof w.user !== 'string' ||
        w.user.length > 120 ||
        !Number.isInteger(w.year) ||
        !Number.isInteger(revision) ||
        revision < 0
      )
        fail(400, 'Invalid dynasty save.');
      if ((current?.revision || 0) !== revision)
        fail(409, 'This dynasty changed on another device.');
      if (!current) {
        const owned = await db
          .prepare('SELECT count(*) AS n FROM dynasties WHERE owner_id = ?')
          .bind(user)
          .first();
        if ((owned?.n || 0) >= MAX_DYNASTIES)
          fail(
            403,
            `Your account backs up ${MAX_DYNASTIES} dynasties. Delete one from the cloud to back up this one.`,
          );
      }
      const snapshot = crypto.randomUUID(),
        queries = [];
      await bucket.put(dynastyKey(user, id, snapshot), bytes);
      if (revision === 0)
        queries.push(
          db
            .prepare(
              'INSERT INTO dynasties (owner_id,id,name,school,year,revision,snapshot,updated_at) VALUES (?,?,?,?,?,1,?,?) ON CONFLICT (owner_id,id) DO NOTHING',
            )
            .bind(user, id, w.name, w.user, w.year, snapshot, Date.now()),
        );
      else
        queries.push(
          db
            .prepare(
              'UPDATE dynasties SET name = ?, school = ?, year = ?, revision = revision + 1, snapshot = ?, updated_at = ? WHERE owner_id = ? AND id = ? AND revision = ?',
            )
            .bind(w.name, w.user, w.year, snapshot, Date.now(), user, id, revision),
        );
      const result = await db.batch(queries);
      if (!result[result.length - 1].meta.changes) {
        await bucket.delete(dynastyKey(user, id, snapshot));
        fail(409, 'This dynasty changed on another device.');
      }
      // The previous snapshot stays while a share link points at it.
      if (current) {
        const shared = await db
          .prepare(
            'SELECT 1 FROM dynasty_shares WHERE owner_id = ? AND world_id = ? AND snapshot = ?',
          )
          .bind(user, id, current.snapshot)
          .first();
        if (!shared) await bucket.delete(dynastyKey(user, id, current.snapshot));
      }
      return json({ revision: revision + 1 });
    }
    if (parts.length === 2 && request.method === 'DELETE') {
      await db.batch([
        db.prepare('DELETE FROM dynasty_shares WHERE owner_id = ? AND world_id = ?').bind(user, id),
        db.prepare('DELETE FROM dynasties WHERE owner_id = ? AND id = ?').bind(user, id),
      ]);
      await deletePrefix(bucket, `dynasties/${user}/${id}/`);
      return json({ ok: true });
    }
    if (parts[2] === 'shares' && request.method === 'POST') {
      if (!current) fail(404, 'Sync your dynasty before sharing.');
      const links = await db
        .prepare('SELECT count(*) AS n FROM dynasty_shares WHERE owner_id = ?')
        .bind(user)
        .first();
      if ((links?.n || 0) >= MAX_SHARES)
        fail(403, `You have ${MAX_SHARES} share links. Remove one to make another.`);
      const token = [...crypto.getRandomValues(new Uint8Array(32))]
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('');
      await db
        .prepare(
          'INSERT INTO dynasty_shares (token,owner_id,world_id,snapshot,created_at) VALUES (?,?,?,?,?)',
        )
        .bind(token, user, id, current.snapshot, Date.now())
        .run();
      return json({ token }, 201);
    }
    if (parts[2] === 'shares' && request.method === 'GET') {
      const r = await db
        .prepare('SELECT token,created_at FROM dynasty_shares WHERE owner_id = ? AND world_id = ?')
        .bind(user, id)
        .all();
      return json({ items: r.results });
    }
    if (parts[2] === 'shares' && parts[3] && request.method === 'DELETE') {
      const share = await db
        .prepare(
          'DELETE FROM dynasty_shares WHERE token = ? AND owner_id = ? AND world_id = ? RETURNING snapshot',
        )
        .bind(parts[3], user, id)
        .first();
      // A snapshot nothing points at any more is removed from storage.
      if (share && share.snapshot !== current?.snapshot) {
        const other = await db
          .prepare(
            'SELECT 1 FROM dynasty_shares WHERE owner_id = ? AND world_id = ? AND snapshot = ?',
          )
          .bind(user, id, share.snapshot)
          .first();
        if (!other) await bucket.delete(dynastyKey(user, id, share.snapshot));
      }
      return json({ ok: true });
    }
    fail(404, 'Not found.');
  } catch (e) {
    return json(
      {
        error: e.status
          ? e.message
          : 'Account sync is temporarily unavailable. Your device save is kept.',
      },
      e.status || 503,
    );
  }
}
