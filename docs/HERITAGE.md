# Rivalries, traditions and program history

Rules live in `lib/dynasty/heritage.ts`, the curated lists and generic names in
`lib/dynasty/rivalry-catalog.ts`, and the screens in `components/dynasty/heritage.tsx`. Tests are
in `tests/heritage.test.cjs`.

## What existed before

Curated rival pairs with add and remove, rivalry effects on odds, ticket demand, TV viewers, fan
support and visiting recruits, the "Protected rivalries" school tree node, protected games inside
a conference when the user saved a conference rule, and the record books and season archive in
`SCHOOL_HISTORY.md`. All of that stays as it was.

## Rivalries

- **Trophies.** Every rivalry plays for a generic trophy ("the Iron Lantern"). Curated pairs never
  share a name. The AD can rename the trophy for any of their own rivalries (40 characters).
- **Series.** Each series keeps wins, ties, the current and longest streak and the last ten
  meetings, counting regular season, conference title games, bowls and the playoff. Records start
  with the dynasty; no pre-2026 series totals are invented.
- **Intensity (0–100).** Curated pairs start at 50–62, the biggest twenty at 80–86, rivalries
  born in the dynasty at 42. Each season a meeting adds: close game (7 points or fewer) +4, both
  ranked +3, postseason meeting +6, upset +3, a streak of three or more snapped +5, rivalry
  traditions up to +1.5, blowout (28+) −2, all minus a baseline of 3 and scaled by 0.7. A streak
  of six or more cools it by up to 3 a year. It is then pulled 12% back toward its starting level.
  A season without a meeting costs 3, with no floor.
- **Effects.** Rivalry effects that already existed are scaled by intensity / 60 (0.6–1.4):
  ticket demand, TV viewers, visit impressions and fan support swings. Win odds are unchanged.
- **Rivalries are earned.** Nobody adds or removes one by hand. Every meeting of two non-rivals
  builds heat: 7, close game +3, both ranked +6, postseason +8, upset +2. Regular-season games
  between conference foes build none (the schedule makes them meet), but their title games and
  other postseason meetings do. Heat keeps 70% each year. At 30 the pair becomes a rivalry
  (intensity 42) with its own trophy and a news item: about 7 years of close yearly games, 3 if
  both are ranked. A rivalry below 15 fades: a born one is removed, a curated one is switched off;
  the series record stays. The Rivalries screen shows each rivalry's heat meter with the fade line
  and the pairs still forming.
- **Protected games.** The scheduler keeps the hottest rivalries on the schedule every year:
  - Inside a conference with no saved schedule rule and no divisions: rivalries at intensity 60
    or more, at most three per school. A conference rule the user saved wins.
  - Across conferences: series played every year before 2026 (Florida–State of Florida,
    Georgia–Georgia Poly, Upstate Carolina–South Carolina, Kentucky–Louisville, Iowa–State of Iowa, South
    Bend U–Southern California/Palo Alto/Chesapeake Naval Academy, the service academies, Cincinnati–Oxford Ohio), plus any rivalry the
    AD protects and any rivalry realignment splits (intensity 40+). At most two per school, and a
    school always keeps one open nonconference date. Home alternates by year.
  - These are added as `rivalry: true` locks and derived conference rules each season, never
    saved into the user's schedule rules. If the rules leave no room, the season is built without
    them rather than failing.
- **Commentary (text).** The booth names the trophy and who holds it, a streak of two or more, a
  red-hot or renewed rivalry, and at the final whistle whether the trophy stays or changes hands
  and whether a streak was snapped. Home traditions get a pregame line.

## Traditions

Twelve generic traditions in four channels: game day (ticket demand +0.03 at full strength), fans
(fan support score +1), recruiting (the "Program history" factor +6) and rivalry (rivalry fan
swings ×1.25 and intensity growth). Schools start with one to three, one per channel, by their
tradition score, at strength 50–100. The AD can start one for $1.5M (strength 15, +17 a season)
and keep up to three, or retire one. Only schools whose AD changed them store anything.

## Program history

Settled once a season (`settleHeritage`, idempotent), after the season archive:

- **Season lines** per school: year, record, final rank, conference, head coach, flags for
  conference title, title game, bowl and bowl win, playoff and national title, bowl name and
  playoff wins. Up to 150 seasons, about 5 KB per season for all schools.
- **Coaching lineage:** head coach tenures with the school they came from; records and titles
  come from the season lines. The coaching tree lists head coaches elsewhere who came from the
  school.
- **Hall of fame:** award winners, All-Americans, top-10 draft picks and national title head
  coaches, with their honors. Up to 120 per school.
- **Conference history:** champions and members by season and who joined or left, derived from
  the season lines, so it survives renames and realignment.

Screens: School → History & records (your program), any school's profile, World → History →
Program history, Rivalries and Conference history, and School → Game revenue, rivalries &
traditions for managing rivalries and traditions.

## Save size

About 80 KB after three seasons (series, heat, season lines, tenures, hall of fame), growing by
roughly 10 KB a season.
