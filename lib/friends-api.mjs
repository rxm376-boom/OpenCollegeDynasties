// Friends: each signed-in player picks a unique username; friends find each other by it (or
// from the leagues they share), and invite each other to a quick game or a league. An invite
// wakes the friend's devices like a league notice (lib/notify-api.mjs) and shows as a banner in
// the game, which asks every minute or so. Nothing stays connected, so friends cost nothing to host.
import { requestUser } from './identity.mjs';
import { INVITE_MS, pushUser } from './notify-api.mjs';

/** Seen this recently counts as around. */
export const ONLINE_MS = 5 * 60 * 1000;
const MAX_FRIENDS = 200;
const json = (d, s = 200) =>
  Response.json(d, {
    status: s,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
const fail = (s, m) => {
  throw Object.assign(Error(m), { status: s });
};
async function body(request) {
  const text = await request.text();
  if (text.length > 2000) fail(413, 'Request too large.');
  try {
    return JSON.parse(text || '{}');
  } catch {
    fail(400, 'Invalid request.');
  }
}
/** Usernames: 3 to 20 letters, digits or underscores, compared without case. */
export const cleanUsername = (v) =>
  typeof v === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(v.trim()) ? v.trim().toLowerCase() : '';

/** @param {{ VAPID_PUBLIC_KEY?: string, VAPID_PRIVATE_KEY?: string }} [env] */
export async function friendsAPI(request, db, env = {}) {
  try {
    const url = new URL(request.url),
      parts = url.pathname.split('/').filter(Boolean).slice(2),
      method = request.method,
      now = Date.now();
    if (!db) fail(404, 'Not found.');
    if (
      method !== 'GET' &&
      request.headers.get('Origin') &&
      request.headers.get('Origin') !== url.origin
    )
      fail(403, 'Cross-origin writes are not allowed.');
    const user = await requestUser(request, db);
    if (!user) fail(401, 'Sign in to add friends.');
    const me = await db
      .prepare('SELECT username FROM profiles WHERE user_id = ?')
      .bind(user)
      .first();
    const byName = async (name) => {
      const n = cleanUsername(name);
      const row = n
        ? await db.prepare('SELECT user_id FROM profiles WHERE username = ?').bind(n).first()
        : null;
      if (!row || row.user_id === user) fail(404, 'No player has that username.');
      return row.user_id;
    };
    const state = async (other) =>
      (
        await db
          .prepare('SELECT state FROM friends WHERE user_id = ? AND friend_id = ?')
          .bind(user, other)
          .first()
      )?.state ?? null;
    const set = (a, b, s) =>
      db
        .prepare(
          `INSERT INTO friends (user_id, friend_id, state, created_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (user_id, friend_id) DO UPDATE SET state = excluded.state`,
        )
        .bind(a, b, s, now);

    // The friends list: friends (and whether they're around), requests, invites, and people
    // from shared leagues to add. Opening it marks this player as around.
    if (!parts.length && method === 'GET') {
      if (me)
        await db.prepare('UPDATE profiles SET seen_at = ? WHERE user_id = ?').bind(now, user).run();
      const rows = (
        await db
          .prepare(
            `SELECT f.state, p.username, p.seen_at, u.display_name FROM friends f
             JOIN profiles p ON p.user_id = f.friend_id LEFT JOIN users u ON u.id = f.friend_id
             WHERE f.user_id = ? ORDER BY p.seen_at DESC LIMIT ${MAX_FRIENDS}`,
          )
          .bind(user)
          .all()
      ).results;
      const invites = (
        await db
          .prepare(
            `SELECT i.id, i.kind, i.target, i.created_at, p.username, l.name AS league, l.invite_code FROM game_invites i
             JOIN profiles p ON p.user_id = i.from_user LEFT JOIN leagues l ON i.kind = 'league' AND l.id = i.target
             WHERE i.to_user = ? AND i.created_at > ? ORDER BY i.created_at DESC LIMIT 5`,
          )
          .bind(user, now - INVITE_MS)
          .all()
      ).results;
      const suggested = (
        await db
          .prepare(
            `SELECT DISTINCT p.username, u.display_name FROM league_members a
             JOIN league_members b ON b.league_id = a.league_id AND b.user_id != a.user_id
             JOIN profiles p ON p.user_id = b.user_id LEFT JOIN users u ON u.id = b.user_id
             WHERE a.user_id = ? AND b.user_id NOT IN (SELECT friend_id FROM friends WHERE user_id = ?)
             LIMIT 10`,
          )
          .bind(user, user)
          .all()
      ).results;
      return json({
        username: me?.username ?? null,
        friends: rows.map((r) => ({
          username: r.username,
          name: r.display_name || r.username,
          state: r.state,
          around: r.state === 'friends' && now - r.seen_at < ONLINE_MS,
        })),
        invites: invites.map((i) => ({
          id: i.id,
          from: i.username,
          kind: i.kind,
          target: i.target,
          league: i.league ?? null,
          // where the invite opens: the quick game, or the league's join screen
          url:
            i.kind === 'game'
              ? '/?play=' + i.target.replace(':mbb', '&sport=mbb')
              : '/leagues?join=' + i.invite_code,
          at: i.created_at,
        })),
        suggested: suggested.map((r) => ({
          username: r.username,
          name: r.display_name || r.username,
        })),
        now,
      });
    }

    if (parts[0] === 'username' && method === 'PUT') {
      const name = cleanUsername((await body(request)).username);
      if (!name) fail(400, 'Use 3 to 20 letters, numbers or underscores.');
      const taken = await db
        .prepare('SELECT user_id FROM profiles WHERE username = ?')
        .bind(name)
        .first();
      if (taken && taken.user_id !== user) fail(409, 'That username is taken.');
      await db
        .prepare(
          `INSERT INTO profiles (user_id, username, seen_at) VALUES (?, ?, ?)
           ON CONFLICT (user_id) DO UPDATE SET username = excluded.username`,
        )
        .bind(user, name, now)
        .run();
      return json({ username: name });
    }
    if (!me) fail(409, 'Pick a username first.');

    if (parts[0] === 'search' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (q.length < 2) return json({ items: [] });
      const rows = (
        await db
          .prepare(
            `SELECT p.username, u.display_name FROM profiles p LEFT JOIN users u ON u.id = p.user_id
             WHERE p.username LIKE ? AND p.user_id != ? ORDER BY p.username LIMIT 10`,
          )
          .bind(q + '%', user)
          .all()
      ).results;
      return json({
        items: rows.map((r) => ({ username: r.username, name: r.display_name || r.username })),
      });
    }

    // Ask to be friends; asking someone who already asked you makes you friends.
    if (parts[0] === 'request' && method === 'POST') {
      const other = await byName((await body(request)).username),
        now_ = await state(other);
      if (now_ === 'friends') return json({ state: 'friends' });
      const count = await db
        .prepare('SELECT COUNT(*) AS n FROM friends WHERE user_id = ?')
        .bind(user)
        .first();
      if (count.n >= MAX_FRIENDS) fail(409, 'Your friends list is full.');
      const next = now_ === 'received' ? 'friends' : 'sent';
      await db.batch([
        set(user, other, next),
        set(other, user, next === 'friends' ? 'friends' : 'received'),
      ]);
      return json({ state: next });
    }
    if (parts[0] === 'accept' && method === 'POST') {
      const other = await byName((await body(request)).username);
      if ((await state(other)) !== 'received') fail(409, 'There is no request from that player.');
      await db.batch([set(user, other, 'friends'), set(other, user, 'friends')]);
      return json({ state: 'friends' });
    }
    // Decline a request, take one back, or remove a friend.
    if (parts[0] === 'remove' && method === 'POST') {
      const other = await byName((await body(request)).username);
      await db
        .prepare(
          'DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)',
        )
        .bind(user, other, other, user)
        .run();
      return json({ state: null });
    }

    // Invite a friend to a quick game (its code) or to a league this player is in.
    if (parts[0] === 'invite' && method === 'POST') {
      const b = await body(request),
        other = await byName(b.username);
      if ((await state(other)) !== 'friends') fail(403, 'You can invite friends only.');
      let kind, target;
      if (typeof b.code === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(b.code)) {
        kind = 'game';
        target = b.sport === 'mbb' ? b.code + ':mbb' : b.code;
      } else if (typeof b.league === 'string' && /^lg-[a-f0-9]{20}$/.test(b.league)) {
        const member = await db
          .prepare('SELECT 1 AS ok FROM league_members WHERE league_id = ? AND user_id = ?')
          .bind(b.league, user)
          .first();
        if (!member) fail(403, 'Join that league first.');
        kind = 'league';
        target = b.league;
      } else fail(400, 'Choose a game or a league.');
      const recent = await db
        .prepare('SELECT COUNT(*) AS n FROM game_invites WHERE from_user = ? AND created_at > ?')
        .bind(user, now - 60_000)
        .first();
      if (recent.n >= 10) fail(429, 'Slow down a moment.');
      await db
        .prepare(
          'INSERT INTO game_invites (from_user, to_user, kind, target, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .bind(user, other, kind, target, now)
        .run();
      // old invites go as new ones arrive
      await db
        .prepare('DELETE FROM game_invites WHERE created_at < ?')
        .bind(now - INVITE_MS)
        .run();
      await pushUser(db, env, other).catch(() => 0);
      return json({ ok: true });
    }
    if (parts[0] === 'invite' && parts[1] && method === 'DELETE') {
      await db
        .prepare('DELETE FROM game_invites WHERE id = ? AND to_user = ?')
        .bind(Number(parts[1]) || 0, user)
        .run();
      return json({ ok: true });
    }
    fail(404, 'Not found.');
  } catch (e) {
    const status = e.status || 500;
    return json({ error: status === 500 ? 'Something went wrong.' : e.message }, status);
  }
}
