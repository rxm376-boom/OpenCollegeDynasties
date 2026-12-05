// Who is making a request. Accounts sign in with a username and password (lib/auth-api.mjs) and hold
// a session cookie whose SHA-256 hash is stored in D1, so a leaked database cannot be replayed.
// Every API reads identity through requestUser, so leagues and saves agree.

export const SESSION_COOKIE = '__Host-cfb_session';
export const SESSION_DAYS = 30;
const DAY = 86400000;

// Behind OpenAI Sites the platform strips and sets this header. Anywhere else a client could
// forge it, so it is trusted only when the deployment opts in (TRUST_SITES_IDENTITY=1).
const SITES_USER_HEADER = 'oai-authenticated-user-id';
let trustSitesHeader = false;
export function configureIdentity(options = {}) {
  trustSitesHeader = !!options.trustSitesHeader;
}

export function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = 32) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
}

/** The session row for this request's cookie, or null. Extends sessions that are in use. */
export async function requestSession(request, db) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token) || !db) return null;
  const id = await sha256(token),
    now = Date.now(),
    row = await db
      .prepare(
        'SELECT s.id, s.user_id, s.expires_at, p.username FROM sessions s LEFT JOIN profiles p ON p.user_id = s.user_id WHERE s.id = ?',
      )
      .bind(id)
      .first();
  if (!row || row.expires_at <= now) return null;
  // Sliding expiry, written at most once a day per session.
  if (row.expires_at - now < (SESSION_DAYS - 1) * DAY)
    await db
      .prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
      .bind(now + SESSION_DAYS * DAY, id)
      .run();
  return { id, userId: row.user_id, name: row.username ?? null };
}

/** The signed-in user's stable id, or null. */
export async function requestUser(request, db) {
  const session = await requestSession(request, db);
  if (session) return session.userId;
  return trustSitesHeader ? request.headers.get(SITES_USER_HEADER) || null : null;
}
