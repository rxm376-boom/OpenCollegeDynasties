# College season: rankings, championships, bowls and awards

`lib/dynasty/postseason.ts` runs everything around the games. It is a transparent custom model, not an official poll or committee.

## Calendar

1. **Regular season.** After each week the media poll is published. The selection committee publishes rankings from the season's halfway point. Every FBS conference has a seat and files a weekly top-25 ballot (commissioners the player runs file their own; CPU seats follow the computed order); athletic directors join through the Committee voice and Selection committee seat school-tree nodes. See `lib/dynasty/selection.ts`.
2. **Championship week** (phase `championship`, the week after the regular season). Conferences with six or more members play a title game at a neutral site. The top two by conference record meet, with head-to-head, overall record and resume score as tiebreakers. A conference with exactly two divisions sends its division winners, unless it is scheduled as pods. The user can play their title game live. Advancing simulates the rest.
3. **Selection.** Awards are announced. The committee's final ranking (title games included) seeds the playoff, and bowls are paired.
4. **Bowls & playoff** (phase `playoff`). Bowls run alongside the bracket. Simulating a playoff round also plays every bowl except the user's, which they can play live. Advancing to the offseason plays anything left, then pays bowl payouts and archives the season.

## Rankings

- **Resume score**: 0.55 × a margin-capped rating (an iterative strength-of-record solve with a 28-point cap, a 2.5-point home edge and one phantom average game for stability), plus 18 × (wins − losses) / games, minus 1.5 × (losses − 2)^1.5 for every loss past two.
- **Media poll**: blends the resume score with a preseason expectation worth two games of evidence. The preseason view comes from roster strength, program tradition and last year's final poll. Sixty-two simulated voters add their own noise and award 25 points for first place down to 1 for 25th.
- **Committee**: resume score with no preseason view, +1 per win over a top-25 team, −1.5 per loss to a team outside the top 70 and +1.5 for conference champions on selection day.
- **Final poll**: after the postseason, with bowl and playoff results included. The national champion is always first.

## Playoff

Fields of 4, 8, 12, 16 or 24 teams (World settings or setup; 24 by default for existing dynasties). Byes fill the bracket to a power of two: a 12-team field gives seeds 1–4 byes and plays 5 v 12, 6 v 11, 7 v 10 and 8 v 9. Qualification rules (all at-large, power champions plus the best other champion, or all champions) choose automatic bids. At-large teams fill the rest, and seeding follows the committee ranking. First-round games are at the higher seed's campus. Later rounds are neutral.

## Bowls

Teams with six or more wins outside the playoff, in committee order, are paired best-available-first. The pairing looks up to eight places ahead to avoid conference matchups and regular-season rematches. There are 40 generic bowls (6 at $4M per school, 10 at $2.25M and 24 at $1.1M). Bowl and award names are generic so the game ships without licensed marks.

## Awards

Announced after championship week, from season statistics (regular season and title games):

- **National Player of the Year**: offensive production plus team success (defenders count at a discount). 870 simulated voters cast 3-2-1 ballots, and the top four are finalists.
- **Position awards**: quarterback, running back, receiver, tight end, lineman (ability and team wins, since linemen have no counting stats), defensive player, defensive lineman (sacks weigh more), linebacker, defensive back (interceptions weigh more), freshman, kicker, punter and return specialist.
- **Coach of the Year**: the biggest climb from the preseason poll to the committee's top 25.
- **Coordinators of the Year**: the offensive coordinator of the best scoring offense and the defensive coordinator of the stingiest defense, by points per game with a bonus for wins (at least six games played).
- **All-America first team**: QB, 2 RB, 3 WR, TE, 5 OL, 4 DL, 3 LB, 2 CB, 2 S, K and P.

## Game balance

The play engine's unit matchup curve (`matchupEdge` in `football-execution.ts`) now widens small talent gaps instead of compressing them. With the stratified talent economy holding a strength spread of about 5.6, favorites win about 72% of FBS games (27–28% upsets over two seeded seasons, with injuries on; it was 34% before). Real FBS favorites win about 72–75%. Scoring is unchanged at about 23 points per team.

Tests: `tests/postseason.test.cjs`.
