// Rated quick games: matchmaking pairs players by rating (worker/matchmaker.ts), the two devices
// play the game online as any quick game, and each device reports the final score here.
// Matching reports count; reports that disagree void the game. A coach who leaves reports that,
// and the other device's score (their staff finished the game) counts alone. A lone score with
// no word from the other device counts once it has waited SETTLE_MS. Private games against a
// friend or the computer never come here.
import { requestUser } from './identity.mjs';
import { cleanUsername } from './friends-api.mjs';

export const START_RATING = 1000;
/** New players' ratings move faster until they have this many games. */
export const PROVISIONAL_GAMES = 10;
/** A lone score counts this long after it arrived. */
export const SETTLE_MS = 10 * 60 * 1000;
/** A matched game with no score this long after the match never finished. */
export const ABANDON_MS = 3 * 60 * 60 * 1000;
/** Only this many players hold a rank; everyone else is unranked. */
export const RANKED_SPOTS = 1000;
/** Games a player plays before they can be ranked (again, after a reset). */
export const PLACEMENT_GAMES = PROVISIONAL_GAMES;

/** Legacy requests and saved games are football. Only these keys can choose SQL tables. */
export function quickSport(value) {
  if (value == null || value === 'football') return 'football';
  return value === 'mbb' ? 'mbb' : null;
}

const playersTable = (sport) => (sport === 'mbb' ? 'quick_basketball_players' : 'quick_players');

/** The change in a player's rating after one game (Elo): score 1 for a win, 0 for a loss. */
export function ratingChange(mine, theirs, score, games) {
  const expected = 1 / (1 + 10 ** ((theirs - mine) / 400)),
    k = games < PROVISIONAL_GAMES ? 48 : 32;
  return Math.round(k * (score - expected));
}
/** Streak after a game: wins in a row count up, losses in a row count down from -1. */
export const nextStreak = (streak, won) =>
  won ? (streak > 0 ? streak + 1 : 1) : streak < 0 ? streak - 1 : -1;

/**
 * Pairs waiting players. A player matches anyone within their rating range, which starts at
 * 100 and grows by 25 for each second waited; the longest waiting go first, each with the
 * closest rating in range.
 * @template {{ id: string, user: string, rating: number, since: number }} T
 * @param {T[]} waiting
 * @param {number} now
 * @returns {[T, T][]}
 */
export function pairUp(waiting, now) {
  const range = (p) => 100 + 25 * Math.max(0, (now - p.since) / 1000),
    left = [...waiting].sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1)),
    pairs = [];
  while (left.length > 1) {
    const a = left.shift();
    let best = -1;
    for (let i = 0; i < left.length; i++) {
      const b = left[i],
        gap = Math.abs(a.rating - b.rating);
      if (b.user === a.user || gap > Math.max(range(a), range(b))) continue;
      if (best < 0 || gap < Math.abs(a.rating - left[best].rating)) best = i;
    }
    if (best >= 0) pairs.push([a, left.splice(best, 1)[0]]);
  }
  return pairs;
}

export async function playerRow(db, user, sport = 'football') {
  return (
    (await db
      .prepare(`SELECT * FROM ${playersTable(sport)} WHERE user_id = ?`)
      .bind(user)
      .first()) ?? {
      user_id: user,
      rating: START_RATING,
      wins: 0,
      losses: 0,
      streak: 0,
      best_streak: 0,
      reset_at: null,
    }
  );
}

// Ranked players in rank order: rating, then wins.
const PLACED = `(q.wins + q.losses) >= ${PLACEMENT_GAMES}`;
const RANK_ORDER = 'q.rating DESC, q.wins DESC, q.user_id ASC';

/** A player's rank (1 to RANKED_SPOTS), or null while unranked. */
export async function rankOf(db, row, sport = 'football') {
  if (row.wins + row.losses < PLACEMENT_GAMES) return null;
  const above = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM ${playersTable(sport)} q WHERE ${PLACED} AND (q.rating > ?1
         OR (q.rating = ?1 AND (q.wins > ?2 OR (q.wins = ?2 AND q.user_id < ?3))))`,
    )
    .bind(row.rating, row.wins, row.user_id)
    .first();
  const rank = above.n + 1;
  return rank <= RANKED_SPOTS ? rank : null;
}

/**
 * Starts a player's rated record over: rating back to the start, no wins, losses or streaks,
 * no rank until they play their placement games again, and their earlier rated games out of
 * their history. Opponents keep their results. Not while one of their rated games is open.
 */
export async function resetRecord(db, user, now = Date.now(), sport = 'football') {
  const open = await db
    .prepare(
      `SELECT code FROM quick_games WHERE status = 'playing' AND sport = ? AND (home_user = ? OR away_user = ?)
       LIMIT 1`,
    )
    .bind(sport, user, user)
    .first();
  if (open) return false;
  await db
    .prepare(
      `INSERT INTO ${playersTable(sport)} (user_id, rating, wins, losses, streak, best_streak, updated_at,
         reset_at) VALUES (?, ?, 0, 0, 0, 0, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET rating = excluded.rating, wins = 0, losses = 0,
         streak = 0, best_streak = 0, updated_at = excluded.updated_at, reset_at = excluded.reset_at`,
    )
    .bind(user, START_RATING, now, now)
    .run();
  return true;
}

/** A matched game, before either device has played a snap. */
export async function createMatch(db, code, home, away, now = Date.now(), sport = 'football') {
  await db
    .prepare(
      `INSERT INTO quick_games (code, home_user, away_user, status, created_at, sport)
       VALUES (?, ?, ?, 'playing', ?, ?)`,
    )
    .bind(code, home, away, now, sport)
    .run();
}

const score = (report) => {
  const m = /^(\d{1,3})-(\d{1,3})$/.exec(report || '');
  return m ? [Number(m[1]), Number(m[2])] : null;
};
async function finish(db, game, scores, now) {
  const [hs, as] = scores;
  const sport = game.sport;
  if (hs === as) return voidGame(db, game, now);
  const home = await playerRow(db, game.home_user, sport),
    away = await playerRow(db, game.away_user, sport),
    homeWon = hs > as,
    hd = ratingChange(home.rating, away.rating, homeWon ? 1 : 0, home.wins + home.losses),
    ad = ratingChange(away.rating, home.rating, homeWon ? 0 : 1, away.wins + away.losses);
  const save = (p, won, delta) => {
    const streak = nextStreak(p.streak, won);
    return db
      .prepare(
        `INSERT INTO ${playersTable(sport)} (user_id, rating, wins, losses, streak, best_streak, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET rating = excluded.rating, wins = excluded.wins,
           losses = excluded.losses, streak = excluded.streak, best_streak = excluded.best_streak,
           updated_at = excluded.updated_at`,
      )
      .bind(
        p.user_id,
        p.rating + delta,
        p.wins + (won ? 1 : 0),
        p.losses + (won ? 0 : 1),
        streak,
        Math.max(p.best_streak, streak),
        now,
      );
  };
  await db.batch([
    db
      .prepare(
        `UPDATE quick_games SET status = 'final', home_score = ?, away_score = ?, home_rating = ?,
           away_rating = ?, home_delta = ?, away_delta = ?, finished_at = ? WHERE code = ?`,
      )
      .bind(hs, as, home.rating, away.rating, hd, ad, now, game.code),
    save(home, homeWon, hd),
    save(away, !homeWon, ad),
  ]);
}
const voidGame = (db, game, now) =>
  db
    .prepare(`UPDATE quick_games SET status = 'void', finished_at = ? WHERE code = ?`)
    .bind(now, game.code)
    .run();

/** Decides a game from its reports, if they say enough. */
async function decide(db, game, now) {
  if (game.status !== 'playing') return;
  const h = game.home_report,
    a = game.away_report,
    hs = score(h),
    as = score(a);
  if (hs && as)
    return hs[0] === as[0] && hs[1] === as[1] ? finish(db, game, hs, now) : voidGame(db, game, now);
  const lone = hs ?? as;
  if (lone && (h === 'left' || a === 'left' || now - game.reported_at >= SETTLE_MS))
    return finish(db, game, lone, now);
  if (h === 'left' && a === 'left') return voidGame(db, game, now);
  if (!lone && now - game.created_at >= ABANDON_MS) return voidGame(db, game, now);
}
/** Decides every game whose wait is over. Cheap: only open games are read. */
export async function settle(db, now = Date.now()) {
  const open = (
    await db
      .prepare(
        `SELECT * FROM quick_games WHERE status = 'playing'
         AND ((reported_at IS NOT NULL AND reported_at <= ?) OR created_at <= ?) LIMIT 50`,
      )
      .bind(now - SETTLE_MS, now - ABANDON_MS)
      .all()
  ).results;
  for (const g of open) await decide(db, g, now);
}

const json = (d, s = 200) =>
  Response.json(d, {
    status: s,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
const fail = (s, m) => {
  throw Object.assign(Error(m), { status: s });
};
const card = (r) => ({
  rating: r.rating,
  wins: r.wins,
  losses: r.losses,
  streak: r.streak,
  best: r.best_streak,
});
/** A player's standing: their rank, or how many placement games they have left. */
const standing = async (db, r, sport) => ({
  ...card(r),
  rank: await rankOf(db, r, sport),
  placementLeft: Math.max(0, PLACEMENT_GAMES - r.wins - r.losses),
  placementGames: PLACEMENT_GAMES,
});

export async function quickAPI(request, db) {
  try {
    const url = new URL(request.url),
      parts = url.pathname.split('/').filter(Boolean).slice(2),
      method = request.method,
      now = Date.now();
    if (!db) fail(404, 'Not found.');
    const sport = quickSport(url.searchParams.get('sport'));
    if (!sport) fail(400, 'Choose a sport.');
    if (
      method !== 'GET' &&
      request.headers.get('Origin') &&
      request.headers.get('Origin') !== url.origin
    )
      fail(403, 'Cross-origin writes are not allowed.');
    await settle(db, now);

    // The ranked leaderboard: anyone may look.
    if (parts[0] === 'leaders' && method === 'GET') {
      const rows = (
        await db
          .prepare(
            `SELECT q.*, p.username FROM ${playersTable(sport)} q JOIN profiles p ON p.user_id = q.user_id
             WHERE ${PLACED} ORDER BY ${RANK_ORDER} LIMIT ${RANKED_SPOTS}`,
          )
          .all()
      ).results;
      const user = await requestUser(request, db);
      let me = null;
      if (user) {
        const mine = await db
          .prepare(
            `SELECT q.*, p.username FROM ${playersTable(sport)} q JOIN profiles p ON p.user_id = q.user_id
             WHERE q.user_id = ?`,
          )
          .bind(user)
          .first();
        if (mine) me = { username: mine.username, ...(await standing(db, mine, sport)) };
      }
      return json({
        spots: RANKED_SPOTS,
        leaders: rows.map((r, i) => ({ rank: i + 1, username: r.username, ...card(r) })),
        me,
      });
    }

    const user = await requestUser(request, db);
    if (!user) fail(401, 'Sign in to play rated games.');

    // This player's rating, record, streaks and recent rated games.
    if (!parts.length && method === 'GET') {
      const profile = await db
        .prepare('SELECT username FROM profiles WHERE user_id = ?')
        .bind(user)
        .first();
      const player = await playerRow(db, user, sport);
      const games = (
        await db
          .prepare(
            `SELECT g.*, ph.username AS home_name, pa.username AS away_name FROM quick_games g
             LEFT JOIN profiles ph ON ph.user_id = g.home_user
             LEFT JOIN profiles pa ON pa.user_id = g.away_user
             WHERE (g.home_user = ? OR g.away_user = ?) AND g.sport = ? AND g.status = 'final'
               AND g.finished_at > ? ORDER BY g.finished_at DESC LIMIT 50`,
          )
          .bind(user, user, sport, player.reset_at ?? -1)
          .all()
      ).results;
      return json({
        username: profile?.username ?? null,
        spots: RANKED_SPOTS,
        ...(await standing(db, player, sport)),
        games: games.map((g) => {
          const home = g.home_user === user;
          return {
            code: g.code,
            at: g.finished_at,
            opponent: (home ? g.away_name : g.home_name) ?? null,
            team: home ? g.home_team : g.away_team,
            theirTeam: home ? g.away_team : g.home_team,
            score: home ? g.home_score : g.away_score,
            theirScore: home ? g.away_score : g.home_score,
            won: home ? g.home_score > g.away_score : g.away_score > g.home_score,
            change: home ? g.home_delta : g.away_delta,
          };
        }),
      });
    }

    // Start this player's rated record over.
    if (parts[0] === 'reset' && method === 'POST') {
      if (!(await resetRecord(db, user, now, sport)))
        fail(409, 'Finish your rated game first, then reset.');
      return json({ ok: true });
    }

    // A device's report at the end of a matched game: the final score, or that its coach left.
    if (parts[0] === 'result' && method === 'POST') {
      const text = await request.text();
      if (text.length > 1000) fail(413, 'Request too large.');
      let b;
      try {
        b = JSON.parse(text || '{}');
      } catch {
        fail(400, 'Invalid request.');
      }
      const code = typeof b.code === 'string' ? b.code.toUpperCase() : '';
      const game = /^[A-HJ-NP-Z2-9]{6}$/.test(code)
        ? await db.prepare('SELECT * FROM quick_games WHERE code = ?').bind(code).first()
        : null;
      if (!game || game.sport !== sport || (game.home_user !== user && game.away_user !== user))
        fail(404, 'No such game.');
      const side = game.home_user === user ? 'home' : 'away';
      if (game.status !== 'playing' || game[side + '_report']) return json({ status: game.status });
      const valid = (n) => Number.isInteger(n) && n >= 0 && n < 1000;
      const report = b.left
        ? 'left'
        : valid(b.home) && valid(b.away)
          ? b.home + '-' + b.away
          : fail(400, 'Invalid score.');
      const team = (t) => (typeof t === 'string' && t.length <= 60 ? t : null);
      await db
        .prepare(
          `UPDATE quick_games SET ${side}_report = ?, reported_at = COALESCE(reported_at, ?),
             home_team = COALESCE(home_team, ?), away_team = COALESCE(away_team, ?) WHERE code = ?`,
        )
        .bind(report, now, team(b.homeTeam), team(b.awayTeam), code)
        .run();
      const updated = await db
        .prepare('SELECT * FROM quick_games WHERE code = ?')
        .bind(code)
        .first();
      await decide(db, updated, now);
      const after = await db
        .prepare('SELECT status FROM quick_games WHERE code = ?')
        .bind(code)
        .first();
      return json({ status: after.status });
    }
    fail(404, 'Not found.');
  } catch (e) {
    const status = e.status || 500;
    return json({ error: status === 500 ? 'Something went wrong.' : e.message }, status);
  }
}

/** Who may join the matchmaking queue, and at what rating. */
export async function queueEntry(request, db, sport = 'football') {
  const user = await requestUser(request, db);
  if (!user) return { error: 'Sign in to play rated games.', status: 401 };
  const profile = await db
    .prepare('SELECT username FROM profiles WHERE user_id = ?')
    .bind(user)
    .first();
  if (!profile || !cleanUsername(profile.username))
    return { error: 'Pick a username first.', status: 409 };
  return { user, username: profile.username, rating: (await playerRow(db, user, sport)).rating };
}
