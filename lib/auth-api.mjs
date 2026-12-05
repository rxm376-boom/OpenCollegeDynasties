// Accounts: a username and a password, nothing else. The username is the player's profile name
// (profiles, shared with friends and quick games). The browser stretches the password with
// PBKDF2 (lib/password-key.ts) and sends only that key; the server stores a salted SHA-256 of
// it, so a copied database still costs an attacker the full stretch per guess while each sign-in
// fits the free plan's CPU budget. Wrong passwords are limited per username and per network.
import { deletePrefix } from './dynasty-api.mjs';
import { cleanUsername } from './friends-api.mjs';
import { SESSION_COOKIE, SESSION_DAYS, randomToken, requestSession, sha256 } from './identity.mjs';

const DAY = 86400000,
  WINDOW = 15 * 60000,
  /** Wrong passwords allowed per username, and per network address, in 15 minutes. */
  MAX_FAILS = 10,
  MAX_CLIENT_FAILS = 30,
  /** New accounts per network address an hour. */
  MAX_SIGNUPS = 10;
const json = (d, s = 200, headers = {}) =>
  Response.json(d, {
    status: s,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
const fail = (s, m) => {
  throw Object.assign(Error(m), { status: s });
};

/** A same-site path to return to after signing in; anything else falls back to the home page. */
export function safeReturn(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/';
  try {
    const url = new URL(value, 'https://app.local');
    if (url.origin !== 'https://app.local' || url.pathname.startsWith('/api/')) return '/';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/';
  }
}
const cookie = (name, value, maxAge) =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
const redirect = (url, path, cookies = []) => {
  const headers = new Headers({
    Location: new URL(path, url.origin).href,
    'Cache-Control': 'no-store',
  });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 303, headers });
};

async function startSession(db, userId) {
  const token = randomToken(),
    now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').bind(userId, now),
    db
      .prepare('INSERT INTO sessions (id,user_id,created_at,expires_at) VALUES (?,?,?,?)')
      .bind(await sha256(token), userId, now, now + SESSION_DAYS * DAY),
  ]);
  return cookie(SESSION_COOKIE, token, SESSION_DAYS * 86400);
}

const passwordHash = (salt, key) => sha256(salt + ':' + key);
/** Same-length strings compared without stopping at the first difference. */
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function credentials(request) {
  const text = await request.text();
  if (text.length > 1000) fail(413, 'Request too large.');
  let body = {};
  try {
    body = JSON.parse(text || '{}');
  } catch {}
  const username = cleanUsername(body.username),
    key = typeof body.key === 'string' && /^[a-f0-9]{64}$/.test(body.key) ? body.key : '';
  if (!username) fail(400, 'Usernames are 3 to 20 letters, numbers or underscores.');
  if (!key) fail(400, 'Enter your password.');
  return { username, key };
}
async function attempts(db, request, username, now) {
  const client = await sha256(request.headers.get('CF-Connecting-IP') || 'local');
  await db
    .prepare('DELETE FROM login_attempts WHERE created_at <= ?')
    .bind(now - 3600000)
    .run();
  const counts = await db
    .prepare(
      `SELECT sum(kind = 'fail' AND username = ? AND created_at > ?) AS name,
              sum(kind = 'fail' AND client = ? AND created_at > ?) AS client,
              sum(kind = 'signup' AND client = ?) AS signups
       FROM login_attempts WHERE username = ? OR client = ?`,
    )
    .bind(username, now - WINDOW, client, now - WINDOW, client, username, client)
    .first();
  const note = (kind) =>
    db
      .prepare('INSERT INTO login_attempts (kind,username,client,created_at) VALUES (?,?,?,?)')
      .bind(kind, username, client, now)
      .run();
  return { counts: counts || {}, note };
}

async function signUp(request, db) {
  const { username, key } = await credentials(request),
    now = Date.now(),
    { counts, note } = await attempts(db, request, username, now);
  if (counts.signups >= MAX_SIGNUPS)
    fail(429, 'Too many new accounts from this network. Try again in an hour.');
  const taken = await db
    .prepare('SELECT 1 FROM profiles WHERE username = ?')
    .bind(username)
    .first();
  if (taken) fail(409, 'That username is taken.');
  const id = 'u_' + randomToken(12),
    salt = randomToken(16);
  await db.batch([
    db
      .prepare(
        'INSERT INTO users (id,display_name,password_salt,password_hash,created_at) VALUES (?,?,?,?,?)',
      )
      .bind(id, username, salt, await passwordHash(salt, key), now),
    db
      .prepare('INSERT INTO profiles (user_id, username, seen_at) VALUES (?, ?, ?)')
      .bind(id, username, now),
  ]);
  await note('signup');
  return json({ userId: id, name: username }, 201, { 'Set-Cookie': await startSession(db, id) });
}

async function signIn(request, db) {
  const { username, key } = await credentials(request),
    now = Date.now(),
    { counts, note } = await attempts(db, request, username, now);
  if (counts.name >= MAX_FAILS || counts.client >= MAX_CLIENT_FAILS)
    fail(429, 'Too many wrong passwords. Try again in 15 minutes.');
  const row = await db
    .prepare(
      'SELECT u.id, u.password_salt, u.password_hash FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.username = ?',
    )
    .bind(username)
    .first();
  if (!row || !same(await passwordHash(row.password_salt, key), row.password_hash)) {
    await note('fail');
    fail(401, 'That username and password don’t match.');
  }
  return json({ userId: row.id, name: username }, 200, {
    'Set-Cookie': await startSession(db, row.id),
  });
}

/** Changing the password signs out every other device. */
async function changePassword(request, db, session) {
  const text = await request.text();
  if (text.length > 1000) fail(413, 'Request too large.');
  let body = {};
  try {
    body = JSON.parse(text || '{}');
  } catch {}
  const ok = (k) => typeof k === 'string' && /^[a-f0-9]{64}$/.test(k);
  if (!ok(body.key) || !ok(body.newKey)) fail(400, 'Enter your current and new password.');
  const row = await db
    .prepare('SELECT password_salt, password_hash FROM users WHERE id = ?')
    .bind(session.userId)
    .first();
  if (!row || !same(await passwordHash(row.password_salt, body.key), row.password_hash))
    fail(403, 'Your current password is not right.');
  const salt = randomToken(16);
  await db.batch([
    db
      .prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?')
      .bind(salt, await passwordHash(salt, body.newKey), session.userId),
    db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
      .bind(session.userId, session.id),
  ]);
  return json({ ok: true });
}

// Deleting an account removes its sessions, username, friends, saves and shares.
async function deleteAccount(request, db, userId, bucket) {
  const body = await request.json().catch(() => ({}));
  if (body.confirm !== 'DELETE') fail(400, 'Confirm account deletion.');
  await db.batch(
    [
      'DELETE FROM dynasty_shares WHERE owner_id = ?',
      'DELETE FROM dynasties WHERE owner_id = ?',
      'DELETE FROM sessions WHERE user_id = ?',
      'DELETE FROM friends WHERE user_id = ?1 OR friend_id = ?1',
      'DELETE FROM profiles WHERE user_id = ?',
      'DELETE FROM users WHERE id = ?',
    ].map((q) => db.prepare(q).bind(userId)),
  );
  await deletePrefix(bucket, `dynasties/${userId}/`);
  return json({ deleted: true }, 200, { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) });
}

export async function authAPI(request, db, env = {}) {
  const url = new URL(request.url),
    parts = url.pathname.split('/').filter(Boolean).slice(1),
    method = request.method;
  try {
    if (
      method !== 'GET' &&
      request.headers.get('Origin') &&
      request.headers.get('Origin') !== url.origin
    )
      fail(403, 'Cross-origin requests are not allowed.');
    if (parts[0] === 'session' && method === 'GET') {
      const session = await requestSession(request, db);
      return json({ userId: session?.userId || null, name: session?.name || null });
    }
    if (parts[0] !== 'auth') fail(404, 'Not found.');
    const kind = parts[1];
    if (!db) fail(404, 'Accounts aren’t available on this site.');
    if (kind === 'signup' && method === 'POST') return await signUp(request, db);
    if (kind === 'signin' && method === 'POST') return await signIn(request, db);
    if (kind === 'password' && method === 'POST') {
      const session = await requestSession(request, db);
      if (!session) fail(401, 'Sign in to change your password.');
      return await changePassword(request, db, session);
    }
    if (kind === 'signout' && method === 'POST') {
      const session = await requestSession(request, db);
      if (session) await db.prepare('DELETE FROM sessions WHERE id = ?').bind(session.id).run();
      return redirect(url, safeReturn(url.searchParams.get('return_to')), [
        cookie(SESSION_COOKIE, '', 0),
      ]);
    }
    if (kind === 'account' && method === 'DELETE') {
      const session = await requestSession(request, db);
      if (!session) fail(401, 'Sign in to delete your account.');
      return await deleteAccount(request, db, session.userId, env.SAVES);
    }
    fail(404, 'Not found.');
  } catch (e) {
    if (!e.status) console.error('auth', e);
    return json(
      { error: e.status ? e.message : 'Sign-in is temporarily unavailable. Please try again.' },
      e.status || 503,
    );
  }
}
