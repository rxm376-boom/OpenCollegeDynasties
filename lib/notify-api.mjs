// Turn reminders for online leagues. When a new step opens, and again shortly before its timer
// runs out, every member who isn't ready gets a phone or desktop notification (Web Push with VAPID
// keys, VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY), unless they turned them off for that league.
// Pushes carry no payload: the service worker
// (public/sw.js) asks /api/notify/turns what to show, so nothing needs encrypting.
import { requestUser } from './identity.mjs';

const MAX_SUBSCRIPTIONS = 10;
/** A friend's invite shows for this long. */
export const INVITE_MS = 15 * 60 * 1000;
const json = (d, s = 200) =>
  Response.json(d, {
    status: s,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
const fail = (s, m) => {
  throw Object.assign(Error(m), { status: s });
};
const enc = new TextEncoder();
const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromB64url = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// ---- Web Push (VAPID, no payload) ---------------------------------------------------------------
async function vapidKey(env) {
  const pub = fromB64url(env.VAPID_PUBLIC_KEY);
  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      d: env.VAPID_PRIVATE_KEY,
      x: b64url(pub.slice(1, 33)),
      y: b64url(pub.slice(33, 65)),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
}
/** The Authorization header for one push service. */
export async function vapidAuth(env, endpoint, now = Date.now()) {
  const head = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))),
    claims = b64url(
      enc.encode(
        JSON.stringify({
          aud: new URL(endpoint).origin,
          exp: Math.floor(now / 1000) + 12 * 3600,
          sub: env.VAPID_SUBJECT || 'mailto:notices@example.com',
        }),
      ),
    ),
    unsigned = head + '.' + claims,
    sig = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      await vapidKey(env),
      enc.encode(unsigned),
    );
  return `vapid t=${unsigned}.${b64url(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}
async function push(db, env, sub) {
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidAuth(env, sub.endpoint), TTL: '43200', Urgency: 'high' },
  });
  // The browser dropped the subscription.
  if (r.status === 404 || r.status === 410)
    await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(sub.endpoint).run();
}

// ---- Sending ------------------------------------------------------------------------------------
/**
 * Tells every member who isn't ready that a step is waiting: `kind` 'turn' when it opens,
 * 'reminder' before its timer runs out. Failures are swallowed: a reminder never blocks a step.
 */
export async function sendTurnNotices(db, env, id, kind, origin) {
  if (!db || !origin) return 0;
  const l = await db.prepare('SELECT * FROM leagues WHERE id = ?').bind(id).first();
  if (!l || l.status !== 'active') return 0;
  const rows = (
    await db
      .prepare(
        `SELECT m.user_id, COALESCE(n.push, 1) AS by_push
         FROM league_members m LEFT JOIN league_notices n ON n.league_id = m.league_id AND n.user_id = m.user_id
         WHERE m.league_id = ? AND m.ready = 0`,
      )
      .bind(id)
      .all()
  ).results;
  const jobs = [];
  for (const m of rows) {
    if (m.by_push && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
      const subs = (
        await db
          .prepare('SELECT endpoint FROM push_subscriptions WHERE user_id = ?')
          .bind(m.user_id)
          .all()
      ).results;
      for (const s of subs) jobs.push(push(db, env, s));
    }
  }
  await Promise.allSettled(jobs);
  return jobs.length;
}

/** Head-to-head games another member started this turn and `user` hasn't joined yet. */
async function liveInvites(db, user) {
  const rows = (
    await db
      .prepare(
        `SELECT l.id, l.name, l.revision, l.live_games, m.school FROM league_members m JOIN leagues l ON l.id = m.league_id
         WHERE m.user_id = ? AND l.status = 'active' AND l.live_games IS NOT NULL LIMIT 20`,
      )
      .bind(user)
      .all()
  ).results;
  const out = [];
  for (const r of rows) {
    let games = {};
    try {
      games = JSON.parse(r.live_games);
    } catch {
      // nothing live
    }
    for (const g of Object.values(games))
      if (g.revision === r.revision && g.schools.includes(r.school) && !g.users.includes(user))
        out.push({
          id: r.id,
          name: r.name,
          live: true,
          step: 'Your opponent is here. Play your online game',
        });
  }
  return out;
}

/** Tells a member on their devices that their online opponent is in the game, waiting. */
export async function sendLiveInvite(db, env, id, user) {
  if (!db || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return 0;
  const on = await db
    .prepare(
      'SELECT COALESCE(push, 1) AS push FROM league_notices WHERE league_id = ? AND user_id = ?',
    )
    .bind(id, user)
    .first();
  if (on && !on.push) return 0;
  return pushUser(db, env, user);
}
/** Wakes a player's devices; the service worker asks /api/notify/turns what to show. */
export async function pushUser(db, env, user) {
  if (!db || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return 0;
  const subs = (
    await db.prepare('SELECT endpoint FROM push_subscriptions WHERE user_id = ?').bind(user).all()
  ).results;
  await Promise.allSettled(subs.map((s) => push(db, env, s)));
  return subs.length;
}

// ---- API: /api/notify/... -----------------------------------------------------------------------
async function body(request) {
  const text = await request.text();
  if (text.length > 4000) fail(413, 'Request too large.');
  try {
    return JSON.parse(text || '{}');
  } catch {
    fail(400, 'Invalid request.');
  }
}

export async function notifyAPI(request, db, env) {
  try {
    const url = new URL(request.url),
      parts = url.pathname.split('/').filter(Boolean).slice(2),
      method = request.method;
    if (!db) fail(404, 'Not found.');
    if (
      method !== 'GET' &&
      request.headers.get('Origin') &&
      request.headers.get('Origin') !== url.origin
    )
      fail(403, 'Cross-origin writes are not allowed.');

    // The device key the browser subscribes with; null when phone notices are off.
    if (parts[0] === 'key' && method === 'GET') return json({ key: env.VAPID_PUBLIC_KEY || null });

    const user = await requestUser(request, db);
    if (!user) fail(401, 'Sign in to get league reminders.');

    // What a push notification shows: leagues waiting on this member.
    if (parts[0] === 'turns' && method === 'GET') {
      const rows = await db
        .prepare(
          `SELECT l.id, l.name, l.step_label, l.deadline FROM league_members m JOIN leagues l ON l.id = m.league_id
           WHERE m.user_id = ? AND m.ready = 0 AND l.status = 'active' ORDER BY l.deadline LIMIT 5`,
        )
        .bind(user)
        .all();
      // a friend's invite to a quick game or a league, from the last few minutes
      const invites = (
        await db
          .prepare(
            `SELECT i.kind, i.target, COALESCE(p.username, 'A friend') AS name, l.invite_code FROM game_invites i
             LEFT JOIN profiles p ON p.user_id = i.from_user
             LEFT JOIN leagues l ON i.kind = 'league' AND l.id = i.target
             WHERE i.to_user = ? AND i.created_at > ? ORDER BY i.created_at DESC LIMIT 3`,
          )
          .bind(user, Date.now() - INVITE_MS)
          .all()
      ).results;
      return json({
        items: [
          ...invites.map((i) => ({
            id: 'invite',
            name: i.name,
            live: true,
            step: i.kind === 'game' ? 'invited you to a quick game' : 'invited you to a league',
            url: i.kind === 'game' ? '/?play=' + i.target : '/leagues?join=' + i.invite_code,
          })),
          ...(await liveInvites(db, user)),
          ...rows.results.map((r) => ({
            id: r.id,
            name: r.name,
            step: r.step_label,
            deadline: r.deadline,
          })),
        ],
      });
    }

    if (parts[0] === 'subscribe' && (method === 'POST' || method === 'DELETE')) {
      const b = await body(request),
        endpoint = String(b.endpoint || '');
      if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000)
        fail(400, 'Invalid subscription.');
      if (method === 'DELETE') {
        await db
          .prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?')
          .bind(endpoint, user)
          .run();
        return json({ ok: true });
      }
      const count = await db
        .prepare('SELECT count(*) AS n FROM push_subscriptions WHERE user_id = ? AND endpoint != ?')
        .bind(user, endpoint)
        .first();
      if ((count?.n || 0) >= MAX_SUBSCRIPTIONS)
        await db
          .prepare(
            'DELETE FROM push_subscriptions WHERE endpoint IN (SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY created_at LIMIT 1)',
          )
          .bind(user)
          .run();
      await db
        .prepare(
          `INSERT INTO push_subscriptions (endpoint, user_id, created_at) VALUES (?, ?, ?)
           ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id`,
        )
        .bind(endpoint, user, Date.now())
        .run();
      return json({ ok: true });
    }

    // A member's reminder choices for one league.
    if (parts[0] === 'leagues' && parts[1]) {
      const league = parts[1],
        member = await db
          .prepare('SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?')
          .bind(league, user)
          .first();
      if (!member) fail(404, 'Not found.');
      if (method === 'PUT') {
        const b = await body(request);
        await db
          .prepare(
            `INSERT INTO league_notices (league_id, user_id, push) VALUES (?, ?, ?)
             ON CONFLICT(league_id, user_id) DO UPDATE SET push = excluded.push`,
          )
          .bind(league, user, b.push ? 1 : 0)
          .run();
      }
      const n = await db
        .prepare('SELECT push FROM league_notices WHERE league_id = ? AND user_id = ?')
        .bind(league, user)
        .first();
      return json({
        push: n ? !!n.push : true,
        hasPush: !!env.VAPID_PUBLIC_KEY,
      });
    }
    fail(404, 'Not found.');
  } catch (e) {
    const status = e?.status || 500;
    return json({ error: status === 500 ? 'Something went wrong.' : e.message }, status);
  }
}
