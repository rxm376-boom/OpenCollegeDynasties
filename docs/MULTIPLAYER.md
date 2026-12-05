# Online leagues

Friends play one shared dynasty from their own browsers. Each coach runs one school with the same
mechanics as single player: recruiting, the transfer portal, NIL, staff, facilities, media and
conference membership. There is no trading. Schools compete through recruiting, the portal and
games.

## How a league runs

- **Create** at `/leagues`. A league is private (invite code and link) or public (listed for
  anyone). The creator is the commissioner, picks a school, the league size (2–32, 8 by
  default), how many coaches are needed to start, and the league's pace: one timer for each kind
  of turn, 1 minute to 1 day. Game weeks (regular season, championship week, playoff rounds)
  default to 5 minutes, recruiting and big decisions (early and national signing day, the
  transfer portal, the season review, basketball deadlines) to 15, and quick stages (departures,
  development) to 2. Paces: Fast (those defaults), Relaxed (30 minutes, 2 hours, 10 minutes) and
  One turn a day. `turnKind` in `lib/dynasty/league.ts` picks a turn's timer.
- **Lobby.** Coaches join, choose an unclaimed school and ready up.
  - Private leagues start when everyone is ready and the minimum has joined, or when the
    commissioner presses Start.
  - Public leagues fill like a fantasy league: they start at the scheduled time once the
    minimum has joined, or early when the league is full and everyone is ready. The
    commissioner can only start early once it is full.
- **Season.** The league moves one step at a time: a regular-season week, early signing day,
  championship week, a playoff round (bowls finish with the last one), or an offseason stage
  (departures, transfers, development, national signing day, season review). A step runs when every coach is ready, or when that turn's timer ends.
  The timer is a shared deadline, so every device shows the same countdown. The commissioner
  can also advance immediately.
- **Your changes.** Choices apply to your view right away and are queued with the league. When
  the step runs, everyone's queued changes apply in the order they were made, then the week is
  played. A change that no longer fits (for example a prospect who already signed) is skipped
  and reported in the news.
- **Idle coaches.** A coach who lets the timer run out gets staff autopilot for that step,
  like autodraft: affordable offers before each signing deadline and walk-ons for empty depth.
- **Joining late and leaving.** A coach can join an in-season league with open seats by taking
  a CPU school; they take over at the next step. A coach who leaves (or is removed by the
  commissioner) hands their school back to the CPU. If the commissioner leaves, the next coach
  becomes commissioner.

- **Playing your own game.** Before the week runs, a member can play their game against a CPU
  school live on their own device (Play Live). The game's record is queued as `footballLive` or
  `hoopsLive`, and the turn plays it again from the same starting state, so the official score
  matches what the member saw. A member who never opens their game gets the normal simulation.
- **Games between two members** are played live online, each on their own device; see
  `docs/LIVE_GAME.md` (Online head to head) for how they link up, hold the turn and count.
- **League board.** Members post short messages (500 characters, 12 a minute) on a shared board,
  in the lobby and from the Board button on the league bar. Messages live in `league_messages`
  (`drizzle/0005_league_messages.sql`); the league status poll carries the newest id, so the
  button shows an unread dot without an extra request.

Schedule and alignment edits, rules changes and other commissioner tools
are off in leagues. Members can decide only for their own school, conference and home games.

## Architecture

- `lib/dynasty/league.ts` holds the rules: `startLeague`, `memberView`, `applyMemberAction`,
  `leagueStep` and `MEMBER_ACTIONS`. The engine treats every member school as human through
  `isHuman(w, name)`, so CPU recruiting, budgets, sponsors, staff and conference moves skip them.
  Each member's recruiting board and signing/development reports live in `world.league`.
- `lib/league-api.mjs` (routed at `/api/leagues`) stores leagues, members, readiness, the
  timers, queued actions and the shared world (gzip bytes, one object per turn in the `SAVES` R2
  bucket, passed through without being read). Tables are in `db/schema.ts`.
- **Members' devices play the turns**; nothing simulates on the server, so online play fits
  Cloudflare's free plan. When a turn is due, one member's page claims a four-minute lease: the
  member whose ready-up completed the turn plays it at once, the commissioner does when the timer
  ran out, and anyone else steps in after about 8 seconds (or right away when the commissioner is
  offline). The claim returns the turn's inputs from the server's own records (`turnInput`:
  queued actions in order, the humans, and who let the timer run out). The page runs
  `simulateStep` in `league-worker.ts` and uploads the next world; queues and ready flags lock
  while the lease is held. If nobody has the league open when its timer ends, the turn plays as
  soon as a member opens it; turn timers are short (1 minute to 1 day), so leagues are played
  while people are around.
- **Same results everywhere.** The simulation gives the same world on every browser: it uses
  `lib/dynasty/det-math.ts` instead of `Math.exp`/`log`/`pow`/`sin` and friends (engines differ
  in the last digit), a fixed alphabetical order instead of `localeCompare`, explicit number
  formats, UTC calendar dates and seeded ids. `tests/league-sync.test.cjs` plays every kind of
  turn twice, once with every one of those platform functions changed, and needs the same bytes;
  it also stops new code from calling them in `lib/dynasty`.
- **Checks.** With each turn the server keeps its inputs and who played it (`GET /turn`) and the
  world before it (`GET /world?previous=1`). About two other members' devices (every member in
  leagues of three or fewer, `checksTurn` in `lib/dynasty/league-check.ts`) re-play the turn in
  the background, compare a SHA-256 of the world text and report it (`POST /check`). Nobody is
  told about any of this. When one doesn't match, the next turn waits up to a minute and the
  other members' devices re-play it too (`recheck`). If two devices agree on a different world,
  that world (uploaded with the report) quietly replaces the shared one (`world_fix` goes up and
  pages reload it; choices already made on the new turn carry over), and the coach whose device
  played the turn gets a correction. Re-plays that disagree with each other, or a single one in a
  two-coach league with nobody to break the tie, leave the turn as it is and log
  `league_check_split` as a game bug. A coach with two corrections stops playing turns while
  anyone else is online.
- **Live updates.** Each league has a `LeagueRunner` Durable Object (`worker/league-runner.ts`):
  league pages keep a WebSocket open to it and hear "changed" instead of polling (a 30-second
  backup poll stays). When a new turn opens it sends turn notices to members who aren't ready,
  and a reminder shortly before the timer ends (`lib/notify-api.mjs`). Phone and desktop
  notifications are on by default (creating or joining a league asks once).
- `components/dynasty/use-league.ts` is the client connection; `leagues.tsx` has the hub,
  lobby and the in-season ready bar; `league-app.tsx` swaps the lobby for the full game.
- Identity comes from `requestUser(request, db)` in `lib/identity.mjs`, shared with sign-in.

## Limits to know

- A turn plays only while a member has the league open.
- In a two-coach league a changed result can't be outvoted, so it is only logged.
- New member actions added to the engine are not available in leagues until they are added to
  `MEMBER_ACTIONS` (with ownership checks in `guardMemberAction` if they can reach another
  school).
