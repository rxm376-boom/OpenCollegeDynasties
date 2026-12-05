// Online leagues. The server keeps the lobby, membership, readiness, each turn's timer, each
// member's queued actions and the shared world (gzip bytes, one R2 object per turn). It never
// runs the simulation: when a turn is due, one member's device claims a short lease, plays the
// turn with everyone's queued choices and uploads the next world, and everyone else downloads
// it. The server keeps each turn's inputs (`turnInput`, written from its own records, not the
// device's), and other members' devices re-play some turns from them and report a world that
// doesn't match (lib/dynasty/league-check.ts). World uploads and downloads pass the bytes
// through without reading them, so every request stays light.
import { requestUser } from './identity.mjs';
import { deletePrefix } from './dynasty-api.mjs';

const LEASE_MS = 4 * 60 * 1000,
  ONLINE_MS = 45 * 1000,
  MAX_WORLD = 48000000,
  MAX_ACTION = 40000,
  // a game played live carries its record (every tick's input): up to this much, under D1's row
  // limit
  MAX_LIVE_ACTION = 1800000,
  // a member's live games a step: a week holds two or three of a school's games at most
  MAX_LIVE_RECORDS = 3,
  MAX_ACTIONS = 600,
  MAX_MEMBERSHIPS = 20,
  MAX_MESSAGE = 500,
  MESSAGES_PER_MINUTE = 12,
  MESSAGE_PAGE = 60,
  CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const json = (d, s = 200) =>
  Response.json(d, {
    status: s,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
const fail = (s, m) => {
  throw Object.assign(Error(m), { status: s });
};
const randomHex = (n) =>
  [...crypto.getRandomValues(new Uint8Array(n))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
// Each kind of turn has its own timer, 1 minute to 1 day: game weeks, recruiting deadlines and
// other big decisions, and quick offseason stages (lib/dynasty/league.ts `turnKind`).
const TURN_KINDS = ['games', 'decisions', 'quick'],
  TIMER_COLUMNS = {
    games: 'games_seconds',
    decisions: 'decisions_seconds',
    quick: 'quick_seconds',
  },
  MIN_TIMER = 60,
  MAX_TIMER = 86400;
const leagueTimers = (l) => Object.fromEntries(TURN_KINDS.map((k) => [k, l[TIMER_COLUMNS[k]]]));
/** The timer of a league's turn: the current one, or the kind a step just opened. */
const turnSeconds = (l, kind = l.step_kind) =>
  l[TIMER_COLUMNS[TURN_KINDS.includes(kind) ? kind : 'games']];
/** Timers from a request; kinds it leaves out keep `current`. */
function readTimers(raw, current) {
  const timers = {};
  for (const k of TURN_KINDS) {
    const v = raw && raw[k] !== undefined ? Math.round(Number(raw[k])) : current?.[k];
    if (!Number.isInteger(v) || v < MIN_TIMER || v > MAX_TIMER)
      fail(400, 'Choose turn timers between 1 minute and 1 day.');
    timers[k] = v;
  }
  return timers;
}
const inviteCode = () =>
  [...crypto.getRandomValues(new Uint8Array(8))]
    .map((x) => CODE_ALPHABET[x % CODE_ALPHABET.length])
    .join('');
const cleanText = (v, max) =>
  (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '').slice(0, max);
async function body(request, limit = 64000) {
  if (Number(request.headers.get('Content-Length')) > limit) fail(413, 'Request is too large.');
  const raw = await request.text();
  if (raw.length > limit) fail(413, 'Request is too large.');
  try {
    return JSON.parse(raw || '{}');
  } catch {
    fail(400, 'Invalid JSON.');
  }
}
/** Sports a league can play, in display order. A league row stores them comma separated. */
const SPORTS = ['football', 'mbb'];
/**
 * A league's starting conference map: 'standard' (the game's conferences) or the universe's
 * alignment as JSON. The server never holds the universe file itself; members' devices copy it
 * from each other (lib/dynasty/universe-share.ts) and validate it before they build a world.
 */
const leagueAlignment = (l) => {
  if (!l.alignment || l.alignment === 'standard') return 'standard';
  try {
    return JSON.parse(l.alignment);
  } catch {
    return 'standard';
  }
};
const TIERS = ['power', 'non-power', 'fcs'];
const CONFERENCE_SEAT = /^conf:c\d{1,4}$/,
  HOOPS_SEAT = /^conf:h:[^\u0000-\u001f]{1,40}$/;
/**
 * Checks a league universe's outline as the device describes it (`universeOutline` in
 * lib/dynasty/league-client.ts): its name, fingerprint, founded schools and conference map.
 */
function universeOutline(outline) {
  const name = cleanText(outline?.name, 80);
  if (
    outline?.format !== 'cfb-dynasty-universe' ||
    !name ||
    typeof outline.key !== 'string' ||
    !/^u-[a-z0-9]{1,16}-[a-z0-9]{1,12}$/.test(outline.key) ||
    (outline.founded !== undefined && !Array.isArray(outline.founded))
  )
    fail(400, 'This is not a universe file.');
  const key = outline.key;
  const footballField = ['fbs', 'fcs', 'mixed'].includes(outline.footballField)
    ? outline.footballField
    : null;
  // schools the file founded: seats like any other school in the league
  const founded = (outline.founded ?? []).map((f) => cleanText(f, 40));
  if (founded.some((f) => !f) || new Set(founded).size !== founded.length)
    fail(400, 'This universe’s new schools are not readable.');
  const a = outline.alignment;
  if (a === undefined || (Array.isArray(a) && !a.length))
    return { name, key, founded, footballField, alignment: 'standard' };
  const ok =
    Array.isArray(a) &&
    a.every(
      (c) =>
        c &&
        cleanText(c.name, 60) &&
        (c.tier === undefined || TIERS.includes(c.tier)) &&
        Array.isArray(c.teams) &&
        c.teams.every((t) => typeof t === 'string' && t.length <= 60),
    );
  if (!ok) fail(400, 'This universe’s conferences are not readable.');
  return {
    name,
    key,
    founded,
    footballField,
    alignment: JSON.stringify({
      name,
      conferences: a.map((c) => ({
        name: cleanText(c.name, 60),
        ...(c.tier ? { tier: c.tier } : {}),
        teams: c.teams,
        ...(typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color)
          ? { color: c.color }
          : {}),
        ...(Array.isArray(c.groups)
          ? {
              groups: c.groups
                .filter((g) => g && cleanText(g.name, 60) && Array.isArray(g.teams))
                .map((g) => ({
                  name: cleanText(g.name, 60),
                  teams: g.teams.filter((t) => c.teams.includes(t)),
                })),
            }
          : {}),
      })),
    }),
  };
}
const leagueSports = (l) =>
  String(l.sports || 'football')
    .split(',')
    .filter((x) => SPORTS.includes(x));
const DIRECTORY_PAGE = 24;
function directoryCursor(raw) {
  if (!raw) return null;
  try {
    const cursor = JSON.parse(raw);
    if (
      Array.isArray(cursor) &&
      cursor.length === 3 &&
      ['open', 'active'].includes(cursor[0]) &&
      Number.isSafeInteger(cursor[1]) &&
      typeof cursor[2] === 'string' &&
      /^lg-[a-f0-9]{20}$/.test(cursor[2])
    )
      return cursor;
  } catch {
    // An invalid cursor cannot select a directory page.
  }
  fail(400, 'Refresh the directory and try again.');
}
const leaseActive = (l, now) => !!l.lease_holder && l.lease_until >= now;
/** How long the next turn waits for a tiebreak re-play after one didn't match. */
const CHECK_HOLD_MS = 60 * 1000;
/**
 * Whether this request may hold the league's live connection: a signed-in member, or anyone
 * signed in watching a public league's board. Everyone else keeps to the league page's polling.
 */
export async function canWatchLeague(request, db, id) {
  if (!/^lg-[a-f0-9]{20}$/.test(id)) return false;
  const user = await requestUser(request, db);
  if (!user) return false;
  const row = await db
    .prepare(
      `SELECT l.visibility AS visibility,
        EXISTS(SELECT 1 FROM league_members m WHERE m.league_id = l.id AND m.user_id = ?) AS member
       FROM leagues l WHERE l.id = ?`,
    )
    .bind(user, id)
    .first();
  return !!row && (!!row.member || row.visibility === 'public');
}
/** Re-plays of the latest turn's current world: `{ at, reports, settled }`. */
function readChecks(l) {
  const c = l.checks ? JSON.parse(l.checks) : null;
  return c && c.revision === l.revision && c.fix === l.world_fix
    ? c
    : { revision: l.revision, fix: l.world_fix, at: null, reports: [], settled: null };
}
/** A re-play didn't match and the league is waiting a moment for another one to decide. */
const checkOpen = (l, now) => {
  const c = readChecks(l);
  return !!c.at && !c.settled && now - c.at < CHECK_HOLD_MS;
};
/**
 * What the re-plays so far say: 'fixed' when two devices agree on one different world, 'split'
 * when they disagree with each other, one matched, or nobody is left to break the tie (a two-coach
 * league: one device's word can't overrule another's), so the turn stands; 'pending' while a
 * tiebreak can still come, and 'confirmed' when every one matched.
 */
function settleChecks(reports, memberCount) {
  const wrong = reports.filter((r) => !r.match);
  if (!wrong.length) return { outcome: 'confirmed' };
  if (wrong.length < reports.length || new Set(wrong.map((r) => r.fp)).size > 1)
    return { outcome: 'split' };
  if (wrong.length >= 2) return { outcome: 'fixed', fp: wrong[0].fp };
  return { outcome: reports.length >= tiebreakers(memberCount) ? 'split' : 'pending' };
}
/**
 * How many devices can re-play a turn: every member but the one who played it, and in a
 * two-member league that member too once the other's re-play disagreed. A device that plays its
 * own turn again and lands on the other world concedes it, so the two agree and the world is fixed.
 */
const tiebreakers = (memberCount) => Math.max(memberCount - 1, Math.min(memberCount, 2));
/** SHA-256 of the world text a device uploaded (gzip), the same fingerprint devices compare. */
async function worldFingerprint(gz) {
  const text = await new Response(
      new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).text(),
    digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const memberRows = (db, id) =>
  db
    .prepare(
      'SELECT user_id,coach,school,ready,corrections,seen_at,joined_at FROM league_members WHERE league_id = ? ORDER BY joined_at',
    )
    .bind(id)
    .all()
    .then((r) => r.results);
/** Whether the commissioner may advance now instead of waiting for ready-ups or the timer. */
const canForce = (l, members) =>
  l.status === 'active' ||
  (l.status === 'open' &&
    members.length >= l.min_players &&
    (l.visibility === 'private' || members.length >= l.max_players));

/** When the league may take its next step, and why. */
/** An online game between two members holds the turn this long at most once both coaches have started it. */
export const LIVE_HOLD_MS = 25 * 60 * 1000;
/** The current turn's online games (`leagues.live_games`). */
export function liveGames(l) {
  try {
    const all = JSON.parse(l.live_games || '{}');
    return Object.fromEntries(Object.entries(all).filter(([, g]) => g.revision === l.revision));
  } catch {
    return {};
  }
}
/** Whether an online game both members started is still being played. */
const liveHold = (l, now) =>
  Object.values(liveGames(l)).some((g) => g.users.length >= 2 && g.until > now);
export function readiness(l, members, now) {
  const count = members.length,
    allReady = count > 0 && members.every((m) => m.ready);
  if (l.status === 'open') {
    if (count < l.min_players)
      return { due: false, reason: `Waiting for ${l.min_players - count} more to join` };
    if (l.visibility === 'public') {
      if (count >= l.max_players && allReady) return { due: true, reason: 'League is full' };
      if (l.start_at && now >= l.start_at) return { due: true, reason: 'Start time reached' };
      return { due: false, reason: 'Starts at the scheduled time or when full and ready' };
    }
    if (allReady) return { due: true, reason: 'Everyone is ready' };
    return { due: false, reason: 'Starts when everyone is ready' };
  }
  if (l.status !== 'active') return { due: false, reason: 'League closed' };
  if (liveHold(l, now)) return { due: false, reason: 'An online game is on' };
  if (allReady) return { due: true, reason: 'Everyone is ready' };
  if (l.deadline && now >= l.deadline) return { due: true, reason: 'Timer expired' };
  return { due: false, reason: 'Waiting for ready-ups or the timer' };
}

/**
 * `runner`, when the host has one, is a league's live connection and turn notices
 * (worker/league-runner.ts): `kick(id)` tells open league pages something changed and sends
 * turn notices when a new turn opened.
 * @param {Request} request
 * @param {any} db
 * @param {string[]} schools
 * @param {{ kick(id: string): unknown, changed?(id: string): unknown } | null} [runner]
 * @param {{ mbb?: string[] }} [hoopsSchools] Division I schools by basketball
 *   sport. A league without football seats any school that plays every one of its sports.
 */
export async function leagueAPI(request, db, bucket, schools, runner = null, hoopsSchools = {}) {
  try {
    const url = new URL(request.url),
      parts = url.pathname.split('/').filter(Boolean).slice(2),
      method = request.method,
      now = Date.now(),
      known = new Set(schools),
      hoopsKnown = Object.fromEntries(
        Object.entries(hoopsSchools).map(([k, v]) => [k, new Set(v)]),
      );
    if (
      method !== 'GET' &&
      request.headers.get('Origin') &&
      request.headers.get('Origin') !== url.origin
    )
      fail(403, 'Cross-origin writes are not allowed.');
    const user = await requestUser(request, db);
    // A runner that is slow or down must not fail the request.
    const kick = async (id) => {
      if (runner) await Promise.resolve(runner.kick(id)).catch(() => {});
    };
    // Football leagues seat FBS schools; basketball-only leagues seat any Division I school
    // that plays all of the league's sports. Conference seats work either way.
    const school = (v, sports = ['football'], founded = []) => {
      if (typeof v !== 'string') fail(400, 'Choose a school.');
      if (founded.includes(v)) return v;
      // 'conf:h:<short>' seats run a basketball conference, only in leagues without football;
      // 'conf:c<n>' seats a conference of the league's map. The league's own world checks that
      // the conference exists and can be run when the league starts.
      const ok = v.startsWith('conf:h:')
        ? !sports.includes('football') && HOOPS_SEAT.test(v)
        : v.startsWith('conf:')
          ? CONFERENCE_SEAT.test(v)
          : sports.includes('football')
            ? known.has(v)
            : sports.every((sp) => hoopsKnown[sp]?.has(v));
      if (!ok) fail(400, 'Choose a school.');
      return v;
    };
    // A league is all athletic directors (school seats) or all commissioners ('conf:' seats).
    const commissionerSeat = (s) => s.startsWith('conf:');
    const seatKind = (s) => (s.startsWith('conf:h:') ? 'h' : commissionerSeat(s) ? 'c' : 's');
    const sameKind = (s, others) => {
      if (others.length && seatKind(others[0].school) !== seatKind(s))
        fail(
          400,
          commissionerSeat(others[0].school)
            ? 'This is a commissioner league. Choose a conference.'
            : 'This league is for athletic directors. Choose a school.',
        );
    };
    const coach = (v) => {
      const c = cleanText(v, 40);
      if (!c) fail(400, 'Choose a name to show other members.');
      return c;
    };

    if (!parts.length && method === 'GET') {
      const view = url.searchParams.get('view'),
        sports = url.searchParams.get('sports'),
        universe = url.searchParams.get('universe'),
        after = directoryCursor(url.searchParams.get('after'));
      if (sports && !['football', 'basketball', 'both', 'fbs-fcs', 'fbs-only'].includes(sports))
        fail(400, 'Choose a sport filter.');
      if (universe && !['standard', 'custom'].includes(universe))
        fail(400, 'Choose a universe filter.');
      const open =
        view === 'mine'
          ? []
          : (
              await db
                .prepare(
                  `WITH available AS (
                    SELECT l.id,l.name,l.status,l.min_players,l.max_players,l.start_at,l.games_seconds,
                      l.decisions_seconds,l.quick_seconds,l.step_label,l.sports,l.alignment,l.universe,
                      l.universe_key,l.football_field,COALESCE(l.start_at, l.created_at) AS browse_at,
                      (SELECT COUNT(*) FROM league_members m WHERE m.league_id = l.id) AS members
                    FROM leagues l
                    WHERE l.visibility = 'public' AND l.status IN ('open', 'active')
                      AND NOT EXISTS (
                        SELECT 1 FROM league_members m WHERE m.league_id = l.id AND m.user_id = ?
                      )
                      AND (? IS NULL
                        OR (? = 'football' AND l.sports = 'football')
                        OR (? = 'basketball' AND l.sports = 'mbb')
                        OR (? = 'both' AND l.sports = 'football,mbb')
                        OR (? = 'fbs-fcs' AND l.sports = 'football'
                          AND COALESCE(l.football_field, CASE WHEN l.universe IS NULL THEN 'mixed' END) = 'mixed')
                        OR (? = 'fbs-only' AND l.sports = 'football' AND l.football_field = 'fbs'))
                      AND (? IS NULL OR (? = 'standard' AND l.universe IS NULL)
                        OR (? = 'custom' AND l.universe IS NOT NULL))
                  )
                  SELECT * FROM available
                  WHERE members < max_players AND (
                    ? IS NULL OR status < ? OR (status = ? AND (browse_at, id) > (?, ?))
                  )
                  ORDER BY status DESC, browse_at, id LIMIT ?`,
                )
                .bind(
                  user ?? '',
                  sports,
                  sports,
                  sports,
                  sports,
                  sports,
                  sports,
                  universe,
                  universe,
                  universe,
                  after?.[0] ?? null,
                  after?.[0] ?? null,
                  after?.[0] ?? null,
                  after?.[1] ?? null,
                  after?.[2] ?? null,
                  DIRECTORY_PAGE + 1,
                )
                .all()
            ).results;
      const page = open.slice(0, DIRECTORY_PAGE),
        last = page.at(-1);
      const mine =
        user && view !== 'public'
          ? await db
              .prepare(
                `SELECT l.id,l.name,l.status,l.visibility,l.step_label,l.deadline,l.max_players,l.sports,l.alignment,l.universe,l.universe_key,m.school,m.ready,
                 (SELECT COUNT(*) FROM league_members x WHERE x.league_id = l.id) AS members
               FROM league_members m JOIN leagues l ON l.id = m.league_id
               WHERE m.user_id = ? ORDER BY l.updated_at DESC`,
              )
              .bind(user)
              .all()
          : { results: [] };
      return json({
        signedIn: !!user,
        public: page.map((l) => ({
          id: l.id,
          name: l.name,
          status: l.status,
          members: l.members,
          minPlayers: l.min_players,
          maxPlayers: l.max_players,
          startAt: l.start_at,
          timers: leagueTimers(l),
          stepLabel: l.step_label,
          sports: leagueSports(l),
          alignment: leagueAlignment(l),
          footballField: l.football_field ?? (l.universe ? null : 'mixed'),
          universe: l.universe ? { name: l.universe, key: l.universe_key } : null,
        })),
        next:
          open.length > DIRECTORY_PAGE
            ? JSON.stringify([last.status, last.browse_at, last.id])
            : null,
        mine: mine.results.map((l) => ({
          id: l.id,
          name: l.name,
          status: l.status,
          visibility: l.visibility,
          stepLabel: l.step_label,
          deadline: l.deadline,
          school: l.school,
          ready: !!l.ready,
          members: l.members,
          maxPlayers: l.max_players,
          sports: leagueSports(l),
          alignment: leagueAlignment(l),
          universe: l.universe ? { name: l.universe, key: l.universe_key } : null,
        })),
        now,
      });
    }
    if (!user) fail(401, 'Sign in to play online leagues.');

    if (parts[0] === 'code' && parts.length === 2 && method === 'GET') {
      const l = await db
        .prepare('SELECT id FROM leagues WHERE invite_code = ? AND status != ?')
        .bind(String(parts[1]).toUpperCase(), 'closed')
        .first();
      if (!l) fail(404, 'That invite code is not valid.');
      return json({ id: l.id });
    }

    if (!parts.length && method === 'POST') {
      const b = await body(request, MAX_OUTLINE),
        // the league's universe: its outline only; members copy the file from each other
        base = b.universe ? universeOutline(b.universe) : null,
        name = cleanText(b.name, 60),
        visibility = b.visibility === 'public' ? 'public' : 'private',
        maxPlayers = Math.round(Number(b.maxPlayers)),
        minPlayers = Math.round(Number(b.minPlayers)),
        timers = readTimers(b.timers),
        startAt =
          b.startAt === null || b.startAt === undefined ? null : Math.round(Number(b.startAt)),
        sports = b.sports === undefined ? ['football'] : b.sports,
        alignment = base?.alignment ?? 'standard';
      if (!name) fail(400, 'Name your league.');
      if (
        !Array.isArray(sports) ||
        !sports.length ||
        new Set(sports).size !== sports.length ||
        sports.some((x) => !SPORTS.includes(x))
      )
        fail(400, 'Choose the sports this league plays.');
      if (!Number.isInteger(maxPlayers) || maxPlayers < 2 || maxPlayers > 32)
        fail(400, 'Leagues hold 2 to 32 members.');
      if (!Number.isInteger(minPlayers) || minPlayers < 2 || minPlayers > maxPlayers)
        fail(400, 'Choose a minimum between 2 and the league size.');
      if (
        visibility === 'public' &&
        (!Number.isFinite(startAt) || startAt < now - 60000 || startAt > now + 30 * 86400000)
      )
        fail(400, 'Public leagues need a start time within 30 days.');
      const s = school(b.school, sports, base?.founded),
        c = coach(b.coach),
        joined = await db
          .prepare('SELECT COUNT(*) AS n FROM league_members WHERE user_id = ?')
          .bind(user)
          .first();
      if (joined.n >= MAX_MEMBERSHIPS) fail(400, 'Leave a league before starting another.');
      const id = 'lg-' + randomHex(10),
        code = inviteCode();
      await db.batch([
        db
          .prepare(
            `INSERT INTO leagues (id,name,owner_id,visibility,invite_code,status,min_players,max_players,start_at,games_seconds,decisions_seconds,quick_seconds,sports,alignment,universe,universe_key,football_field,revision,created_at,updated_at)
             VALUES (?,?,?,?,?,'open',?,?,?,?,?,?,?,?,?,?,?,0,?,?)`,
          )
          .bind(
            id,
            name,
            user,
            visibility,
            code,
            minPlayers,
            maxPlayers,
            visibility === 'public' ? startAt : null,
            timers.games,
            timers.decisions,
            timers.quick,
            SPORTS.filter((x) => sports.includes(x)).join(','),
            alignment,
            base?.name ?? null,
            base?.key ?? null,
            base?.footballField ?? null,
            now,
            now,
          ),
        db
          .prepare(
            'INSERT INTO league_members (league_id,user_id,coach,school,ready,seen_at,joined_at) VALUES (?,?,?,?,0,?,?)',
          )
          .bind(id, user, c, s, now, now),
      ]);
      if (base) await putBase(bucket, id, base);
      return json({ id, inviteCode: code }, 201);
    }

    const id = parts[0];
    if (!/^lg-[a-f0-9]{20}$/.test(id || '')) fail(404, 'League not found.');
    const l = await db.prepare('SELECT * FROM leagues WHERE id = ?').bind(id).first();
    if (!l) fail(404, 'League not found.');
    let members = await memberRows(db, id);
    const me = members.find((m) => m.user_id === user),
      owner = l.owner_id === user,
      action = parts[1] || '';
    const requireMember = () => {
      if (!me) fail(403, 'Join this league first.');
    };
    const requireOwner = () => {
      if (!owner) fail(403, 'Only the commissioner can do that.');
    };

    if (!action && method === 'GET') {
      if (
        !me &&
        l.visibility !== 'public' &&
        url.searchParams.get('code')?.toUpperCase() !== l.invite_code
      )
        fail(404, 'League not found.');
      if (me && now - me.seen_at > 15000) {
        await db
          .prepare('UPDATE league_members SET seen_at = ? WHERE league_id = ? AND user_id = ?')
          .bind(now, id, user)
          .run();
        me.seen_at = now;
      }
      const ready = readiness(l, members, now);
      const pending = me
        ? await db
            .prepare(
              `SELECT (SELECT COUNT(*) FROM league_actions WHERE league_id = ? AND user_id = ? AND revision = ?) AS n,
               (SELECT MAX(id) FROM league_messages WHERE league_id = ?) AS last,
               (SELECT MAX(id) FROM league_actions WHERE league_id = ? AND revision = ?
                 AND json_extract(payload, '$.type') IN ('scheduleInvite','scheduleInviteReply')) AS schedule`,
            )
            .bind(id, user, l.revision, id, id, l.revision)
            .first()
        : { n: 0, last: null };
      return json({
        league: {
          id: l.id,
          name: l.name,
          visibility: l.visibility,
          status: l.status,
          minPlayers: l.min_players,
          maxPlayers: l.max_players,
          startAt: l.start_at,
          timers: leagueTimers(l),
          turnSeconds: turnSeconds(l),
          sports: leagueSports(l),
          alignment: leagueAlignment(l),
          revision: l.revision,
          stepLabel: l.step_label,
          deadline: l.deadline,
          advancing: leaseActive(l, now),
          advancingByMe: leaseActive(l, now) && l.lease_holder === user,
          // A member's device reported a turn whose results didn't match; the commissioner sees it.
          // the latest turn's world was replaced by the result members' re-plays agreed on
          worldFix: l.world_fix,
          // a re-play didn't match: another member's device plays the turn again to decide
          recheck: checkOpen(l, now),
          inviteCode: me ? l.invite_code : null,
          base: await baseInfo(bucket, id).then((b) => b && { name: b.name, key: b.key }),
          commissioner: owner,
          lastMessage: pending.last ?? 0,
          lastScheduleAction: pending.schedule ?? 0,
          // online games started this turn: who is on the field
          live: Object.entries(liveGames(l)).map(([game, g]) => ({
            game,
            schools: g.schools,
            started: g.seats,
            playing: g.users.length >= 2 && g.until > now,
          })),
        },
        members: members.map((m) => ({
          coach: m.coach,
          school: m.school,
          ready: !!m.ready,
          online: now - m.seen_at < ONLINE_MS,
          commissioner: m.user_id === l.owner_id,
          me: m.user_id === user,
        })),
        me: me
          ? { school: me.school, coach: me.coach, ready: !!me.ready, pending: pending.n }
          : null,
        due: ready.due,
        reason: ready.reason,
        now,
      });
    }

    if (action === 'join' && method === 'POST') {
      if (me) fail(409, 'You are already in this league.');
      const b = await body(request);
      if (l.visibility !== 'public' && String(b.code || '').toUpperCase() !== l.invite_code)
        fail(403, 'This league needs its invite code.');
      if (l.status === 'closed') fail(409, 'This league has closed.');
      if (members.length >= l.max_players) fail(409, 'This league is full.');
      if (leaseActive(l, now)) fail(409, 'The league is advancing. Try again in a moment.');
      const s = school(b.school, leagueSports(l), (await baseInfo(bucket, id))?.founded),
        c = coach(b.coach);
      sameKind(s, members);
      if (members.some((m) => m.school === s)) fail(409, s + ' is already taken.');
      const joined = await db
        .prepare('SELECT COUNT(*) AS n FROM league_members WHERE user_id = ?')
        .bind(user)
        .first();
      if (joined.n >= MAX_MEMBERSHIPS) fail(400, 'Leave a league before joining another.');
      const r = await db
        .prepare(
          `INSERT INTO league_members (league_id,user_id,coach,school,ready,seen_at,joined_at)
           SELECT ?,?,?,?,0,?,? WHERE (SELECT COUNT(*) FROM league_members WHERE league_id = ?) < ?
           ON CONFLICT DO NOTHING`,
        )
        .bind(id, user, c, s, now, now, id, l.max_players)
        .run();
      if (!r.meta.changes) fail(409, 'That school or seat was just taken.');
      await kick(id);
      return json({ ok: true }, 201);
    }

    requireMember();

    if (action === 'school' && method === 'POST') {
      if (l.status !== 'open') fail(409, 'Schools are locked once the league starts.');
      const s = school(
        (await body(request)).school,
        leagueSports(l),
        (await baseInfo(bucket, id))?.founded,
      );
      sameKind(
        s,
        members.filter((m) => m.user_id !== user),
      );
      if (members.some((m) => m.school === s && m.user_id !== user))
        fail(409, s + ' is already taken.');
      await db
        .prepare(
          'UPDATE league_members SET school = ?, ready = 0 WHERE league_id = ? AND user_id = ?',
        )
        .bind(s, id, user)
        .run();
      return json({ ok: true });
    }

    if (action === 'leave' && method === 'POST') {
      await db
        .prepare('DELETE FROM league_members WHERE league_id = ? AND user_id = ?')
        .bind(id, user)
        .run();
      members = members.filter((m) => m.user_id !== user);
      if (!members.length) await removeLeague(db, bucket, id);
      else if (owner)
        await db
          .prepare('UPDATE leagues SET owner_id = ?, updated_at = ? WHERE id = ?')
          .bind(members[0].user_id, now, id)
          .run();
      if (members.length) await kick(id);
      return json({ ok: true });
    }

    if (action === 'remove' && method === 'POST') {
      requireOwner();
      const s = (await body(request)).school,
        target = members.find((m) => m.school === s);
      if (!target || target.user_id === user) fail(400, 'Choose another member.');
      await db
        .prepare('DELETE FROM league_members WHERE league_id = ? AND user_id = ?')
        .bind(id, target.user_id)
        .run();
      await kick(id);
      return json({ ok: true });
    }

    if (action === 'settings' && method === 'POST') {
      requireOwner();
      const b = await body(request),
        name = b.name === undefined ? l.name : cleanText(b.name, 60),
        timers = readTimers(b.timers, leagueTimers(l));
      if (!name) fail(400, 'Name your league.');
      let { min_players: minPlayers, max_players: maxPlayers, start_at: startAt } = l;
      if (l.status === 'open') {
        if (b.maxPlayers !== undefined) maxPlayers = Math.round(Number(b.maxPlayers));
        if (b.minPlayers !== undefined) minPlayers = Math.round(Number(b.minPlayers));
        if (b.startAt !== undefined && l.visibility === 'public')
          startAt = Math.round(Number(b.startAt));
        if (
          !Number.isInteger(maxPlayers) ||
          maxPlayers < Math.max(2, members.length) ||
          maxPlayers > 32
        )
          fail(400, 'League size must fit current members, up to 32.');
        if (!Number.isInteger(minPlayers) || minPlayers < 2 || minPlayers > maxPlayers)
          fail(400, 'Choose a minimum between 2 and the league size.');
        if (
          l.visibility === 'public' &&
          (!Number.isFinite(startAt) || startAt > now + 30 * 86400000)
        )
          fail(400, 'Choose a start time within 30 days.');
      }
      // A shorter timer applies from now; the current step never gets less than a minute.
      const deadline =
        l.status === 'active' && l.deadline
          ? Math.max(now + 60000, Math.min(l.deadline, now + timers[l.step_kind] * 1000))
          : l.deadline;
      await db
        .prepare(
          'UPDATE leagues SET name = ?, games_seconds = ?, decisions_seconds = ?, quick_seconds = ?, min_players = ?, max_players = ?, start_at = ?, deadline = ?, updated_at = ? WHERE id = ?',
        )
        .bind(
          name,
          timers.games,
          timers.decisions,
          timers.quick,
          minPlayers,
          maxPlayers,
          startAt,
          deadline,
          now,
          id,
        )
        .run();
      await kick(id);
      return json({ ok: true });
    }

    if (action === 'delete' && method === 'POST') {
      requireOwner();
      await removeLeague(db, bucket, id);
      return json({ ok: true });
    }

    if (action === 'ready' && method === 'POST') {
      const b = await body(request);
      if (b.revision !== l.revision) fail(409, 'The league moved on. Review the new week first.');
      const r = await db
        .prepare(
          `UPDATE league_members SET ready = ?, seen_at = ? WHERE league_id = ? AND user_id = ?
           AND EXISTS (SELECT 1 FROM leagues WHERE id = ? AND revision = ? AND (lease_until IS NULL OR lease_until < ?))`,
        )
        .bind(b.ready ? 1 : 0, now, id, user, id, l.revision, now)
        .run();
      if (!r.meta.changes)
        fail(409, 'The league is advancing. Your status resets for the next step.');
      if (b.ready) await kick(id);
      return json({ ok: true });
    }

    if (action === 'actions' && method === 'POST') {
      if (l.status !== 'active') fail(409, 'The league has not started.');
      const b = await body(request, MAX_LIVE_ACTION + 2000);
      if (b.revision !== l.revision)
        fail(409, 'The league moved on. Your view has been refreshed.');
      const a = b.action;
      if (
        !a ||
        typeof a !== 'object' ||
        Array.isArray(a) ||
        typeof a.type !== 'string' ||
        a.type.length > 40
      )
        fail(400, 'Invalid action.');
      const payload = JSON.stringify(a),
        live = LIVE_RECORD_ACTIONS.has(a.type);
      if (payload.length > (live ? MAX_LIVE_ACTION : MAX_ACTION)) fail(413, 'Action is too large.');
      const r = await db
        .prepare(
          `INSERT INTO league_actions (league_id,user_id,revision,school,payload,created_at)
           SELECT ?,?,?,?,?,? WHERE EXISTS (
             SELECT 1 FROM leagues WHERE id = ? AND revision = ? AND status = 'active' AND (lease_until IS NULL OR lease_until < ?)
           ) AND (SELECT COUNT(*) FROM league_actions WHERE league_id = ? AND user_id = ? AND revision = ?) < ?
           AND (? = 0 OR (SELECT COUNT(*) FROM league_actions WHERE league_id = ? AND user_id = ? AND revision = ?
             AND json_extract(payload, '$.type') IN (SELECT value FROM json_each(?))) < ?)`,
        )
        .bind(
          id,
          user,
          l.revision,
          me.school,
          payload,
          now,
          id,
          l.revision,
          now,
          id,
          user,
          l.revision,
          MAX_ACTIONS,
          live ? 1 : 0,
          id,
          user,
          l.revision,
          JSON.stringify([...LIVE_RECORD_ACTIONS]),
          MAX_LIVE_RECORDS,
        )
        .run();
      if (!r.meta.changes)
        fail(
          409,
          leaseActive(l, now)
            ? 'The league is advancing. Try again on the new step.'
            : live
              ? 'Too many live games this step.'
              : 'Too many changes this step.',
        );
      if ((a.type === 'scheduleInvite' || a.type === 'scheduleInviteReply') && runner?.changed)
        await Promise.resolve(runner.changed(id)).catch(() => {});
      return json({ ok: true }, 201);
    }

    // The league message board: members only, newest page first, then anything after a seen id.
    // A reader never sees messages the commissioner removed, messages they reported, or anyone
    // they muted. The commissioner sees how many members reported each message.
    if (action === 'messages' && method === 'GET' && !parts[2]) {
      requireMember();
      const after = Math.max(0, Math.floor(Number(url.searchParams.get('after')) || 0)),
        visible = `SELECT m.id,m.user_id,m.coach,m.school,m.body,m.created_at,
             (SELECT COUNT(*) FROM league_reports r WHERE r.league_id = m.league_id AND r.message_id = m.id) AS reports
           FROM league_messages m WHERE m.league_id = ? AND m.removed = 0
             AND m.user_id NOT IN (SELECT muted_id FROM league_mutes WHERE league_id = ? AND user_id = ?)
             AND m.id NOT IN (SELECT message_id FROM league_reports WHERE league_id = ? AND user_id = ?)`,
        seen = [id, id, user, id, user],
        rows = await db
          .prepare(
            after
              ? visible + ' AND m.id > ? ORDER BY m.id LIMIT ?'
              : `SELECT * FROM (${visible} ORDER BY m.id DESC LIMIT ?) ORDER BY id`,
          )
          .bind(...(after ? [...seen, after, MESSAGE_PAGE] : [...seen, MESSAGE_PAGE]))
          .all();
      const commissioner = user === l.owner_id,
        muted = await db
          .prepare('SELECT COUNT(*) AS n FROM league_mutes WHERE league_id = ? AND user_id = ?')
          .bind(id, user)
          .first();
      return json({
        muted: muted.n,
        items: rows.results.map((r) => ({
          id: r.id,
          coach: r.coach,
          school: r.school,
          body: r.body,
          at: r.created_at,
          me: r.user_id === user,
          commissioner: r.user_id === l.owner_id,
          canRemove: commissioner || r.user_id === user,
          ...(commissioner && r.reports ? { reports: r.reports } : {}),
        })),
      });
    }

    if (action === 'messages' && method === 'POST' && !parts[2]) {
      requireMember();
      const b = await body(request, 4000),
        text = cleanText(b.body, MAX_MESSAGE);
      if (!text) fail(400, 'Write a message first.');
      const r = await db
        .prepare(
          `INSERT INTO league_messages (league_id,user_id,coach,school,body,created_at)
           SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM league_messages WHERE league_id = ? AND user_id = ? AND created_at > ?) < ?`,
        )
        .bind(
          id,
          user,
          me.coach,
          me.school,
          // Public leagues are strangers; their board masks slurs and profanity.
          l.visibility === 'public' ? filterWords(text) : text,
          now,
          id,
          user,
          now - 60000,
          MESSAGES_PER_MINUTE,
        )
        .run();
      if (!r.meta.changes) fail(429, 'Slow down: too many messages in the last minute.');
      if (runner?.changed) await Promise.resolve(runner.changed(id)).catch(() => {});
      return json({ ok: true }, 201);
    }

    // Moderation: /messages/<id>/mute, /report or /remove (the commissioner only).
    if (action === 'messages' && method === 'POST' && parts[2]) {
      requireMember();
      const message = await db
        .prepare(
          'SELECT id,user_id FROM league_messages WHERE league_id = ? AND id = ? AND removed = 0',
        )
        .bind(id, Number(parts[2]) || 0)
        .first();
      if (!message) fail(404, 'Message not found.');
      if (parts[3] === 'mute') {
        if (message.user_id === user) fail(400, 'You cannot mute yourself.');
        await db
          .prepare('INSERT OR IGNORE INTO league_mutes (league_id,user_id,muted_id) VALUES (?,?,?)')
          .bind(id, user, message.user_id)
          .run();
      } else if (parts[3] === 'report') {
        if (message.user_id === user) fail(400, 'You cannot report your own message.');
        await db
          .prepare(
            'INSERT OR IGNORE INTO league_reports (league_id,message_id,user_id,created_at) VALUES (?,?,?,?)',
          )
          .bind(id, message.id, user, now)
          .run();
      } else if (parts[3] === 'remove') {
        if (user !== l.owner_id && message.user_id !== user)
          fail(403, 'Only the commissioner can remove messages.');
        await db.batch([
          db.prepare('UPDATE league_messages SET removed = 1 WHERE id = ?').bind(message.id),
          db
            .prepare('DELETE FROM league_reports WHERE league_id = ? AND message_id = ?')
            .bind(id, message.id),
        ]);
      } else fail(404, 'Not found.');
      return json({ ok: true });
    }

    if (action === 'mutes' && method === 'DELETE') {
      requireMember();
      await db
        .prepare('DELETE FROM league_mutes WHERE league_id = ? AND user_id = ?')
        .bind(id, user)
        .run();
      return json({ ok: true });
    }

    if (action === 'actions' && method === 'GET') {
      const revision = Number(url.searchParams.get('revision'));
      if (revision !== l.revision) fail(409, 'The league moved on.');
      const all =
          leaseActive(l, now) && l.lease_holder === user && url.searchParams.get('all') === '1',
        shared = url.searchParams.get('scheduling') === '1',
        filter = all
          ? ''
          : shared
            ? " AND (user_id = ? OR json_extract(payload, '$.type') IN ('scheduleInvite','scheduleInviteReply'))"
            : ' AND user_id = ?',
        rows = await db
          .prepare(
            `SELECT id,school,payload FROM league_actions WHERE league_id = ? AND revision = ?${filter} ORDER BY id`,
          )
          .bind(...(all ? [id, revision] : [id, revision, user]))
          .all();
      return json({
        items: rows.results.map((r) => ({
          id: r.id,
          school: r.school,
          action: JSON.parse(r.payload),
        })),
      });
    }

    // An online game between two members: each member's device says when it starts and
    // ends. Once both have started, the turn waits for the game (LIVE_HOLD_MS at most); the
    // first coach on the field sends the other a notice.
    if (action === 'live' && method === 'POST') {
      requireMember();
      if (l.status !== 'active') fail(409, 'The league is not playing games.');
      const b = await body(request),
        game = typeof b.game === 'string' && /^[\w:.-]{1,80}$/.test(b.game) ? b.game : '',
        schools = Array.isArray(b.schools) ? b.schools.map(String).slice(0, 2) : [];
      if (!game || schools.length !== 2 || !schools.includes(me.school))
        fail(400, 'Choose one of your online games.');
      const opponent = members.find((m) => m.school === schools.find((s) => s !== me.school));
      if (!opponent) fail(400, 'Online games are between two league members.');
      const all = liveGames(l),
        g = all[game] ?? { revision: l.revision, schools, users: [], seats: [], until: 0 };
      let invite = false;
      if (b.live === false) delete all[game];
      else {
        if (!g.users.includes(user)) {
          g.users.push(user);
          g.seats.push(me.school);
          invite = g.users.length === 1;
          if (g.users.length >= 2) g.until = now + LIVE_HOLD_MS;
        }
        all[game] = g;
      }
      await db
        .prepare('UPDATE leagues SET live_games = ? WHERE id = ?')
        .bind(Object.keys(all).length ? JSON.stringify(all) : null, id)
        .run();
      if (runner?.changed) await Promise.resolve(runner.changed(id)).catch(() => {});
      else await kick(id);
      if (invite && runner?.invite)
        await Promise.resolve(runner.invite(id, opponent.user_id)).catch(() => {});
      return json({ ok: true, playing: g.users.length >= 2 && b.live !== false });
    }

    if (action === 'claim' && method === 'POST') {
      requireMember();
      const b = await body(request);
      if (b.revision !== l.revision) fail(409, 'The league moved on.');
      if (leaseActive(l, now) && l.lease_holder !== user)
        fail(409, 'Another member is advancing the league.');
      if (checkOpen(l, now)) fail(409, 'The league is finishing the last turn.');
      // A member whose turns were corrected twice doesn't play turns while anyone else can.
      if (
        me.corrections >= 2 &&
        members.some((m) => m.user_id !== user && m.corrections < 2 && now - m.seen_at < ONLINE_MS)
      )
        fail(409, 'Another member is advancing the league.');
      const due = readiness(l, members, now).due,
        // The commissioner can advance without waiting for ready-ups or the timer.
        forced = owner && b.force === true && canForce(l, members);
      if (!due && !forced && l.lease_holder !== user)
        fail(
          409,
          b.force && owner && l.status === 'open'
            ? l.visibility === 'public'
              ? 'A public league can start early only once it is full.'
              : 'The league needs more members to start.'
            : 'The league is not ready to advance.',
        );
      const r = await db
        .prepare(
          `UPDATE leagues SET lease_holder = ?, lease_until = ? WHERE id = ? AND revision = ?
           AND (lease_until IS NULL OR lease_until < ? OR lease_holder = ?)`,
        )
        .bind(user, now + LEASE_MS, id, l.revision, now, user)
        .run();
      if (!r.meta.changes) fail(409, 'Another member is advancing the league.');
      return json({
        until: now + LEASE_MS,
        revision: l.revision,
        fix: l.world_fix,
        input: await turnInput(db, bucket, l, members, now),
      });
    }

    if (action === 'release' && method === 'POST') {
      await db
        .prepare(
          'UPDATE leagues SET lease_holder = NULL, lease_until = NULL WHERE id = ? AND lease_holder = ?',
        )
        .bind(id, user)
        .run();
      return json({ ok: true });
    }

    if (action === 'world' && method === 'GET') {
      requireMember();
      // the turn before, for members who re-play the latest turn to check it
      const previous = url.searchParams.get('previous') === '1',
        snapshot = previous ? l.previous_snapshot : l.snapshot;
      if (!snapshot) fail(404, 'The league has not started.');
      return worldResponse(
        await readWorld(bucket, id, snapshot),
        l.revision - (previous ? 1 : 0),
        previous ? null : l.world_fix,
      );
    }

    if (action === 'world' && method === 'PUT') {
      requireMember();
      if (!leaseActive(l, now) || l.lease_holder !== user)
        fail(409, 'Your turn to advance expired.');
      if (Number(url.searchParams.get('revision')) !== l.revision)
        fail(409, 'The league moved on.');
      let meta;
      try {
        meta = JSON.parse(decodeURIComponent(request.headers.get('X-League-Turn') || '{}'));
      } catch {
        fail(400, 'Invalid league world.');
      }
      if (Number(request.headers.get('Content-Length')) > MAX_WORLD)
        fail(413, 'The league world is too large to save.');
      // The bytes go to storage as they are: only their size and gzip header are checked.
      const data = new Uint8Array(await request.arrayBuffer());
      if (data.length > MAX_WORLD) fail(413, 'The league world is too large to save.');
      if (data.length < 18 || data[0] !== 0x1f || data[1] !== 0x8b)
        fail(400, 'Invalid league world.');
      const revision = await commitWorld(db, bucket, l, user, data, meta, members, now);
      if (revision === null) fail(409, 'The league moved on.');
      await kick(id);
      return json({ revision });
    }

    // The inputs of the latest turn, for members who re-play it.
    if (action === 'turn' && method === 'GET') {
      requireMember();
      const object = await bucket.get(turnKey(id, l.revision));
      if (!object) fail(404, 'This turn can’t be checked.');
      return json({ revision: l.revision, ...(await object.json()) });
    }

    // A member's device re-played the latest turn. When re-plays from other devices agree on a
    // different world, that world quietly replaces the shared one and the next turn plays from
    // it; nobody is told. Re-plays that disagree with each other mean a game bug, and the turn
    // stands. The device sends its world (gzip) whenever it didn't match, in case it decides.
    if (action === 'check' && method === 'POST') {
      requireMember();
      if (
        Number(url.searchParams.get('revision')) !== l.revision ||
        Number(url.searchParams.get('fix')) !== l.world_fix
      )
        fail(409, 'The league moved on.');
      const fp = url.searchParams.get('fp') || '',
        match = url.searchParams.get('match') === '1';
      if (!/^[a-f0-9]{64}$/.test(fp)) fail(400, 'Invalid check.');
      const record = await bucket.get(turnKey(id, l.revision));
      if (!record) fail(404, 'This turn can’t be checked.');
      const turn = await record.json();
      const checks = readChecks(l);
      // A member re-plays their own turn only to break a two-member tie (see tiebreakers).
      if (
        turn.user === user &&
        !(members.length === 2 && checks.reports.some((r) => !r.match && r.user !== user))
      )
        fail(400, 'Your own turn can’t be checked by you.');
      if (checks.settled) return json({ outcome: checks.settled });
      if (checks.reports.some((r) => r.user === user)) return json({ outcome: 'pending' });
      let data = null;
      if (!match) {
        if (Number(request.headers.get('Content-Length')) > MAX_WORLD)
          fail(413, 'The league world is too large to save.');
        data = new Uint8Array(await request.arrayBuffer());
        if (data.length > MAX_WORLD) fail(413, 'The league world is too large to save.');
        if (data.length < 18 || data[0] !== 0x1f || data[1] !== 0x8b)
          fail(400, 'Invalid league world.');
        // the world must be the one the report names, or a device could vouch for one world
        // and upload another
        const actual = await worldFingerprint(data).catch(() => '');
        if (actual !== fp) fail(400, 'The world doesn’t match its check.');
      }
      checks.reports.push({ user, fp, match });
      if (!match) checks.at ??= now;
      const { outcome } = settleChecks(checks.reports, members.length);
      if (outcome === 'fixed') {
        const snapshot = randomHex(12);
        await bucket.put(worldKey(id, snapshot), data);
        const swapped = await db
          .prepare(
            `UPDATE leagues SET snapshot = ?, world_fix = world_fix + 1, checks = ?
             WHERE id = ? AND revision = ? AND world_fix = ? AND snapshot = ?`,
          )
          .bind(
            snapshot,
            JSON.stringify({ ...checks, fix: l.world_fix + 1, settled: 'fixed' }),
            id,
            l.revision,
            l.world_fix,
            l.snapshot,
          )
          .run();
        if (!swapped.meta.changes) {
          await bucket.delete(worldKey(id, snapshot));
          fail(409, 'The league moved on.');
        }
        await db
          .prepare(
            'UPDATE league_members SET corrections = corrections + 1 WHERE league_id = ? AND user_id = ?',
          )
          .bind(id, turn.user)
          .run();
        await bucket.delete(worldKey(id, l.snapshot));
        await kick(id);
      } else {
        if (outcome === 'split') checks.settled = 'split';
        await db
          .prepare('UPDATE leagues SET checks = ? WHERE id = ? AND revision = ? AND world_fix = ?')
          .bind(JSON.stringify(checks), id, l.revision, l.world_fix)
          .run();
        // another member's device may be needed for a tiebreak
        if (outcome === 'pending') await kick(id);
      }
      return json({ outcome });
    }

    fail(404, 'Not found.');
  } catch (e) {
    return json(
      {
        error: e.status
          ? e.message
          : 'Online leagues are temporarily unavailable. Try again shortly.',
      },
      e.status || 503,
    );
  }
}

// Masked words on public league boards: slurs and strong profanity, matched as whole words or
// with common suffixes, after folding look-alike characters.
const BLOCKED = (
  'fuck fucker fucking motherfucker shit bullshit cunt bitch bastard asshole cock ' +
  'pussy whore slut nigger nigga faggot fag retard retarded spic chink kike wetback tranny ' +
  'dyke gook beaner'
).split(' ');
const FOLD = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
const BLOCKED_RE = new RegExp(`^(?:${BLOCKED.join('|')})(?:s|es|ed|ing|er|ers)?$`);
export function filterWords(text) {
  return text.replace(/[\p{L}\p{N}@$!]+/gu, (word) => {
    const folded = word
      .toLowerCase()
      .replace(/[013457@$!]/g, (c) => FOLD[c])
      .replace(/(.)\1+/g, '$1$1');
    return BLOCKED_RE.test(folded) || BLOCKED_RE.test(folded.replace(/(.)\1/g, '$1'))
      ? word[0] + '*'.repeat(word.length - 1)
      : word;
  });
}

// League worlds live in R2, one object per snapshot, stored as the packed text the API sends.
const worldKey = (id, snapshot) => `leagues/${id}/${snapshot}`;
// A league's universe as the server knows it: the name, the file's fingerprint and the schools it
// founded. The file itself stays on members' devices, which copy it from each other.
const baseKey = (id) => `leagues/${id}/universe.json`;
// an outline with the universe's conference map
const MAX_OUTLINE = 512 * 1024;
/** Actions that carry a live game's record, and so may run up to MAX_LIVE_ACTION. */
const LIVE_RECORD_ACTIONS = new Set(['hoopsLive', 'footballLive', 'hoopsVersus', 'footballVersus']);
async function putBase(bucket, id, { name, key, founded }) {
  await bucket.put(
    baseKey(id),
    JSON.stringify({ name, key, ...(founded?.length ? { founded } : {}) }),
  );
}
async function baseInfo(bucket, id) {
  const meta = await bucket.get(baseKey(id));
  if (!meta) return null;
  const { name, key, founded } = JSON.parse(await meta.text());
  return { name, key, ...(founded ? { founded } : {}) };
}
const turnKey = (id, revision) => `leagues/${id}/turn-${revision}.json`;
async function readWorld(bucket, id, snapshot) {
  const object = await bucket.get(worldKey(id, snapshot));
  if (!object) fail(404, 'The league world is missing.');
  return object;
}
/** A stored world as it was uploaded: gzip bytes, never cached (the latest changes each turn). */
const worldResponse = (object, revision, fix) =>
  new Response(object.body, {
    headers: {
      'Content-Type': 'application/gzip',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-League-Revision': String(revision),
      ...(fix === null ? {} : { 'X-League-Fix': String(fix) }),
    },
  });

/**
 * The inputs of a league's due turn, from the server's own records: the device that plays the
 * turn gets them with its claim, and members who check the turn re-play it from the same ones.
 * `claimAt` is when the lease began, so the idle list is the one the turn was played with.
 */
async function turnInput(db, bucket, l, members, claimAt) {
  const humans = members.map((m) => m.school);
  if (l.status === 'open')
    return {
      op: 'start',
      leagueId: l.id,
      name: l.name,
      host: (members.find((m) => m.user_id === l.owner_id) || members[0]).school,
      humans,
      sports: leagueSports(l),
      alignment: leagueAlignment(l),
      createdAt: l.created_at,
      // the league universe's fingerprint: the device uses its own copy of that exact file
      base: (await baseInfo(bucket, l.id))?.key ?? null,
    };
  const queued = await db
    .prepare(
      'SELECT school,payload FROM league_actions WHERE league_id = ? AND revision = ? ORDER BY id',
    )
    .bind(l.id, l.revision)
    .all();
  return {
    op: 'step',
    actions: queued.results.map((r) => ({ school: r.school, action: JSON.parse(r.payload) })),
    humans,
    // Members who let the timer run out get staff autopilot for this turn.
    idle:
      l.deadline && claimAt >= l.deadline
        ? members.filter((m) => !m.ready).map((m) => m.school)
        : [],
  };
}

async function removeLeague(db, bucket, id) {
  await db.batch([
    db.prepare('DELETE FROM league_actions WHERE league_id = ?').bind(id),
    db.prepare('DELETE FROM league_messages WHERE league_id = ?').bind(id),
    db.prepare('DELETE FROM league_mutes WHERE league_id = ?').bind(id),
    db.prepare('DELETE FROM league_reports WHERE league_id = ?').bind(id),
    db.prepare('DELETE FROM league_notices WHERE league_id = ?').bind(id),
    db.prepare('DELETE FROM league_members WHERE league_id = ?').bind(id),
    db.prepare('DELETE FROM leagues WHERE id = ?').bind(id),
  ]);
  await deletePrefix(bucket, `leagues/${id}/`);
}

/**
 * Stores the next world (gzip bytes) for a league whose lease `holder` holds, with the turn's
 * inputs for members who check it, starts the next turn's timer and clears readiness and the
 * queue. `meta` is what the device reports about the new turn: its label, kind (which timer),
 * the members resting through it and the sports. Returns the new revision, or null if the
 * league moved on.
 */
export async function commitWorld(db, bucket, l, holder, data, meta, members, now) {
  const id = l.id,
    turn = TURN_KINDS.includes(meta.kind) ? meta.kind : 'games',
    label = cleanText(meta.stepLabel, 60) || null,
    // a league can vote to change its sports; unknown values keep the listed ones
    list = typeof meta.sports === 'string' ? meta.sports.split(',') : [],
    sportsText =
      list.length && list.length <= 2 && list.every((x) => SPORTS.includes(x))
        ? SPORTS.filter((x) => list.includes(x)).join(',')
        : null,
    snapshot = randomHex(12),
    revision = l.revision + 1,
    input = await turnInput(db, bucket, l, members, (l.lease_until || now) - LEASE_MS),
    by = members.find((m) => m.user_id === holder)?.coach ?? null;
  await bucket.put(worldKey(id, snapshot), data);
  // `user` played the turn from the world as it stood after `fix` corrections
  await bucket.put(
    turnKey(id, revision),
    JSON.stringify({ input, by, user: holder, label: l.step_label, fix: l.world_fix }),
  );
  // Members with nothing to decide next turn (out of the playoff) start it ready.
  const rest = Array.isArray(meta.resting)
    ? meta.resting.filter((s) => typeof s === 'string').slice(0, 200)
    : [];
  // The new turn, its fresh readiness and the cleared queue land together, so a member who
  // submits the moment the new turn shows can't have that submission wiped by this reset.
  const landed = `EXISTS (SELECT 1 FROM leagues WHERE id = ? AND snapshot = ?)`,
    [committed] = await db.batch([
      db
        .prepare(
          `UPDATE leagues SET revision = revision + 1, snapshot = ?, previous_snapshot = snapshot, status = 'active', world_fix = 0, checks = NULL,
         step_label = ?, step_kind = ?, deadline = ?, sports = COALESCE(?, sports),
         lease_holder = NULL, lease_until = NULL, updated_at = ?
       WHERE id = ? AND revision = ? AND lease_holder = ?`,
        )
        .bind(
          snapshot,
          label,
          turn,
          now + turnSeconds(l, turn) * 1000,
          sportsText,
          now,
          id,
          l.revision,
          holder,
        ),
      rest.length
        ? db
            .prepare(
              `UPDATE league_members SET ready = CASE WHEN school IN (${rest.map(() => '?').join(',')}) THEN 1 ELSE 0 END WHERE league_id = ? AND ${landed}`,
            )
            .bind(...rest, id, id, snapshot)
        : db
            .prepare(`UPDATE league_members SET ready = 0 WHERE league_id = ? AND ${landed}`)
            .bind(id, id, snapshot),
      db
        .prepare(`DELETE FROM league_actions WHERE league_id = ? AND revision <= ? AND ${landed}`)
        .bind(id, l.revision, id, snapshot),
    ]);
  if (!committed.meta.changes) {
    await bucket.delete([worldKey(id, snapshot), turnKey(id, revision)]);
    return null;
  }
  // Keep this turn's world and the one before it (for checks); drop older ones.
  await bucket.delete([
    ...(l.previous_snapshot ? [worldKey(id, l.previous_snapshot)] : []),
    turnKey(id, l.revision),
  ]);
  return revision;
}
