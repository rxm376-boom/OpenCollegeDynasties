import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
export const dynasties = sqliteTable(
  'dynasties',
  {
    ownerId: text('owner_id').notNull(),
    id: text('id').notNull(),
    name: text('name').notNull(),
    school: text('school').notNull(),
    year: integer('year').notNull(),
    revision: integer('revision').notNull(),
    snapshot: text('snapshot').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.id] })],
);
export const dynastyShares = sqliteTable(
  'dynasty_shares',
  {
    token: text('token').primaryKey(),
    ownerId: text('owner_id').notNull(),
    worldId: text('world_id').notNull(),
    snapshot: text('snapshot').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('dynasty_shares_owner').on(t.ownerId, t.worldId)],
);
// Accounts (lib/auth-api.mjs): a username (kept in profiles) and a password. The browser stretches
// the password before sending it; the server stores a salted SHA-256 of that key. Sessions store
// SHA-256 hashes of their tokens, never the tokens themselves.
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  displayName: text('display_name').notNull(),
  passwordSalt: text('password_salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at').notNull(),
});
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (t) => [index('sessions_user').on(t.userId)],
);
/** Failed sign-ins and new accounts, kept for an hour to slow down password guessing. */
export const loginAttempts = sqliteTable(
  'login_attempts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    // 'fail' (wrong password) or 'signup'
    kind: text('kind').notNull(),
    username: text('username').notNull(),
    client: text('client').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('login_attempts_username').on(t.username, t.createdAt),
    index('login_attempts_client').on(t.client, t.createdAt),
  ],
);
export const leagues = sqliteTable(
  'leagues',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    ownerId: text('owner_id').notNull(),
    visibility: text('visibility').notNull(),
    inviteCode: text('invite_code').notNull().unique(),
    status: text('status').notNull(),
    minPlayers: integer('min_players').notNull(),
    maxPlayers: integer('max_players').notNull(),
    startAt: integer('start_at'),
    // Turn timers in seconds: game weeks, recruiting and other big decisions, quick offseason stages.
    gamesSeconds: integer('games_seconds').notNull().default(300),
    decisionsSeconds: integer('decisions_seconds').notNull().default(900),
    quickSeconds: integer('quick_seconds').notNull().default(120),
    revision: integer('revision').notNull().default(0),
    snapshot: text('snapshot'),
    // The world before the latest turn, which members' devices re-play to check it.
    previousSnapshot: text('previous_snapshot'),
    stepLabel: text('step_label'),
    // Which timer the current turn runs on ('games', 'decisions' or 'quick').
    stepKind: text('step_kind').notNull().default('games'),
    deadline: integer('deadline'),
    leaseHolder: text('lease_holder'),
    leaseUntil: integer('lease_until'),
    // Times the latest turn's world was replaced by the result other members' devices agreed on.
    worldFix: integer('world_fix').notNull().default(0),
    // Members' re-plays of the latest turn, as JSON, while they decide whether it stands.
    checks: text('checks'),
    // Sports the league plays, comma separated ('football', 'mbb'); fixed at creation.
    sports: text('sports').notNull().default('football'),
    // Starting conference map: 'standard' (the game's conferences) or the league universe's alignment as JSON.
    alignment: text('alignment').notNull().default('standard'),
    // The league universe's name and fingerprint, so its cards can show it before anyone joins;
    // null for the Standard universe.
    universe: text('universe'),
    universeKey: text('universe_key'),
    // Starting football field of a custom universe, published for the league directory.
    footballField: text('football_field'),
    // Head-to-head games of the current turn, as JSON by game id: the members who started each
    // and, once both have, until when the turn waits for it.
    liveGames: text('live_games'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('leagues_open').on(t.visibility, t.status)],
);
export const leagueMembers = sqliteTable(
  'league_members',
  {
    leagueId: text('league_id').notNull(),
    userId: text('user_id').notNull(),
    coach: text('coach').notNull(),
    school: text('school').notNull(),
    ready: integer('ready').notNull().default(0),
    // Turns this member's device played that others' re-plays corrected; two stop it playing turns.
    corrections: integer('corrections').notNull().default(0),
    seenAt: integer('seen_at').notNull(),
    joinedAt: integer('joined_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.leagueId, t.userId] }),
    uniqueIndex('league_members_school').on(t.leagueId, t.school),
    index('league_members_user').on(t.userId),
  ],
);
export const leagueActions = sqliteTable(
  'league_actions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    leagueId: text('league_id').notNull(),
    userId: text('user_id').notNull(),
    revision: integer('revision').notNull(),
    school: text('school').notNull(),
    payload: text('payload').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('league_actions_league').on(t.leagueId, t.revision)],
);
export const leagueMessages = sqliteTable(
  'league_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    leagueId: text('league_id').notNull(),
    userId: text('user_id').notNull(),
    coach: text('coach').notNull(),
    school: text('school').notNull(),
    body: text('body').notNull(),
    createdAt: integer('created_at').notNull(),
    // Set when the commissioner removes a reported message.
    removed: integer('removed').notNull().default(0),
  },
  (t) => [index('league_messages_league').on(t.leagueId, t.id)],
);
/** A member's mutes: messages by `mutedId` are left out of what `userId` reads. */
export const leagueMutes = sqliteTable(
  'league_mutes',
  {
    leagueId: text('league_id').notNull(),
    userId: text('user_id').notNull(),
    mutedId: text('muted_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.leagueId, t.userId, t.mutedId] })],
);
/** Reported messages: hidden for the reporter and flagged for the commissioner. */
export const leagueReports = sqliteTable(
  'league_reports',
  {
    leagueId: text('league_id').notNull(),
    messageId: integer('message_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.leagueId, t.messageId, t.userId] })],
);
/** A member's turn-reminder choice for one league (lib/notify-api.mjs); on by default. */
export const leagueNotices = sqliteTable(
  'league_notices',
  {
    leagueId: text('league_id').notNull(),
    userId: text('user_id').notNull(),
    push: integer('push').notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.leagueId, t.userId] })],
);
/** Browsers and phones that get turn notifications. Pushes carry no payload, so only the
 * endpoint is kept. */
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    endpoint: text('endpoint').primaryKey(),
    userId: text('user_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('push_subscriptions_user').on(t.userId, t.createdAt)],
);

// Friends (lib/friends-api.mjs): a unique username per player, who has asked whom, and invites
// to a quick game or a league. Seen-at is when the player last opened their friends list.
export const profiles = sqliteTable('profiles', {
  userId: text('user_id').primaryKey(),
  username: text('username').notNull().unique(),
  seenAt: integer('seen_at').notNull(),
});
export const friends = sqliteTable(
  'friends',
  {
    userId: text('user_id').notNull(),
    friendId: text('friend_id').notNull(),
    // 'sent' (this player asked), 'received' (they asked this player) or 'friends'
    state: text('state').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.friendId] })],
);
export const gameInvites = sqliteTable(
  'game_invites',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fromUser: text('from_user').notNull(),
    toUser: text('to_user').notNull(),
    // 'game' (a quick game's code) or 'league' (a league id)
    kind: text('kind').notNull(),
    target: text('target').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('game_invites_to').on(t.toUser, t.createdAt)],
);

// Rated quick games (lib/quick-api.mjs, worker/matchmaker.ts): each player's rating, record and
// streaks, and every matched game. Only the top RANKED_SPOTS by rating hold a rank, once they
// have played their placement games. Streak is signed: wins in a row, or losses in a row below 0.
const quickRecordFields = () => ({
  userId: text('user_id').primaryKey(),
  rating: integer('rating').notNull(),
  wins: integer('wins').notNull(),
  losses: integer('losses').notNull(),
  streak: integer('streak').notNull(),
  bestStreak: integer('best_streak').notNull(),
  updatedAt: integer('updated_at').notNull(),
  // when the player last started their record over; earlier games leave their history
  resetAt: integer('reset_at'),
});

export const quickPlayers = sqliteTable('quick_players', quickRecordFields(), (t) => [
  index('quick_players_rating').on(t.rating),
  index('quick_players_wins').on(t.wins),
  index('quick_players_best').on(t.bestStreak),
]);
export const quickBasketballPlayers = sqliteTable(
  'quick_basketball_players',
  quickRecordFields(),
  (t) => [index('quick_basketball_players_rating').on(t.rating)],
);
export const quickGames = sqliteTable(
  'quick_games',
  {
    code: text('code').primaryKey(),
    sport: text('sport').notNull().default('football'),
    homeUser: text('home_user').notNull(),
    awayUser: text('away_user').notNull(),
    homeTeam: text('home_team'),
    awayTeam: text('away_team'),
    // each device's report: the final score as 'home-away', or 'left'
    homeReport: text('home_report'),
    awayReport: text('away_report'),
    reportedAt: integer('reported_at'),
    // 'playing', 'final' or 'void' (the reports disagreed, or the game never finished)
    status: text('status').notNull(),
    homeScore: integer('home_score'),
    awayScore: integer('away_score'),
    homeRating: integer('home_rating'),
    awayRating: integer('away_rating'),
    homeDelta: integer('home_delta'),
    awayDelta: integer('away_delta'),
    createdAt: integer('created_at').notNull(),
    finishedAt: integer('finished_at'),
  },
  (t) => [
    index('quick_games_home').on(t.homeUser, t.createdAt),
    index('quick_games_away').on(t.awayUser, t.createdAt),
    index('quick_games_status').on(t.status, t.createdAt),
  ],
);
