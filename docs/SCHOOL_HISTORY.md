# School history and player statistics

The default score-allocation model described below was superseded by the play-by-play engine in `GAMEPLAY_PLAN.md`. Allocation remains for abstract grade/coin simulations and sandbox-picked outcomes; current default game boxes identify `plays-v1` and retain event-derived statistics.

Tasks: GitHub #8–#11 in `project.example/cfb-studio`.

## Historical baseline

`lib/dynasty/history-baseline.json` contains program profiles for all 138 schools. Leader record books come from a universe file, keyed by school id with the same game, single-season and career categories.

Coral Gables's school-claimed FBS titles are 1983, 1987, 1989, 1991 and 2001. Its documented single-season rushing leader is Willis McGahee, 1,753 yards in 2002. The title policy is school-claimed FBS championships, distinguished from lower-division titles (notably State of North Dakota). Totals may differ from consensus/poll selector lists. Historical records and bowl totals use the through-2025 compilation where available; missing totals are not invented.

The game ships program profiles only. Statistical leader record books come from a universe file ([SCHOOL_FILES.md](SCHOOL_FILES.md)); without one, record books start with the dynasty.

## Game model

`statistics.ts` allocates deterministic player statistics to the authoritative game result. It uses active, non-redshirt players, positional ability and aggregate 2025 play-stat rates. This is a statistical allocation model, not a drive-by-drive simulation. It does not change the seeded winner model. Manually selected winners now receive coherent scores and matching statistics.

`scripts/calibrate-game-statistics.py` derives completion rate, passing/rushing yard rates, interception rate and attempt medians from the pinned sportsdataverse/cfbfastR 2025 play-stat export. `game-stat-baseline.json` records its URL, hash and observed sample (1,686 team games). This is a calibration sample, not an assertion of complete FBS coverage.

Passing and receiving yards/TD reconcile; interceptions thrown reconcile with opponent interceptions; touchdown/FG/XP/two-point/safety points reconcile to final scores. Empty rosters retain unassigned team events instead of fabricating players. Actual playoff games count; exhibition brackets do not. Manual edits replace existing contributions, and clearing or changing fixtures/picks removes stale contributions.

## Persistence and migration

Current-year boxes reset at the new season. School-specific career season totals follow player IDs across transfers and retirement while the player remains active or in the existing bounded alumni archive. Missing pre-tracking seasons are labeled partial; no old boxes are backfilled. Old playoff picks are ignored until replaced. An incomplete initial tracking season remains disclosed in affected careers after the year rolls over.

At settlement, top ten dynasty leaders per school/category/scope, cumulative milestone season counts, title years and tracked team W–L persist independently of the rolling 40-year season archive. Ties share competition ranks; additional tied entries at the retention cutoff can be omitted. Permanent leaders retain player names and years after detailed career summaries age out. Settlement is idempotent. Career record totals are split by school.

Historical and dynasty entries are combined at display time. Ranking is explicitly among documented entries. A performance below the source's historical cutoff has no exact all-time rank. Player profiles show the cutoff limitation, distance to the documented record and 1,000-yard milestones.

Cloud snapshots now allow 32 MB instead of 16 MB to accommodate player boxes and career totals. Each snapshot is one R2 object (the `SAVES` bucket) with the revision, ownership and share controls in D1. The API test exercises a 17 MB payload round trip and rejects an oversized declared request. This capacity change is not a claim about physical-device timing.

## Navigation

School → History & records; World → History → school record books / current player statistics / existing archives; Team → Statistics; player profiles → Statistics & school records; completed schedule and actual playoff games → Box score. Historical source links and model details are available in the relevant screens.
