# Gameplay research and validation notes

Research checked 28 October 2026. This is a source/acceptance note for the planned engine; it does not claim that every rule or listed test is implemented.

## Primary rules sources

- [NCAA playing rules hub](https://www.ncaa.org/championships/playing-rules/football-playing-rules/), linking the current [2026 NCAA Football Rules and Interpretations](https://ncaaorg.s3.amazonaws.com/championships/sports/football/rules/PRMFB_RulesBook.pdf). The downloaded official PDF identifies itself as the May 2026 edition. Local research cache: `.sites-runtime/gameplay-research/ncaa-rules.pdf` and extracted text. Rules are factual specifications; do not publish the entire copyrighted rule book.
- [Official 2026 approved changes](https://ncaaorg.s3.amazonaws.com/championships/sports/football/rules/2026PRMFB_2026RuleChanges.pdf).
- [NCAA 2024 clock changes](https://www.ncaa.org/news/media-center-technology-rules-approved-in-football/).
- [NCAA 2025 overtime-timeout change](https://www.ncaa.org/news/media-center-changes-to-injury-timeouts-approved-in-football/).
- [NCAA statistics and records hub](https://www.ncaa.org/championships/statistics-and-records/football/) and [official 2023 Football Statisticians' Manual](https://fs.ncaa.org/Docs/stats/Stats_Manuals/Football/2023.pdf). The 2023 manual is an explicitly dated statistics reference, not a substitute for the 2026 playing rules.

### Rule state to model and test

The 2026 book: Rules 3-1-3 (FR-52–53), 3-2 and 3-3 (FR-54 onward), 5 (downs), 6 (kicks), 7 (passing), 8 (scoring), 9–10 (fouls/enforcement).

Clock semantics: four 15-minute quarters; no game clock during tries/overtime. An inbounds first down generally leaves the clock running; after the Q2/Q4 two-minute timeout it stops for administration, then restarts on ready. Incompletions restart on snap. Out-of-bounds restarts on ready before that timeout and on snap afterward. A quarter boundary preserves a live possession except halftime. Track clock-stop reason, not just a boolean. [2026 rules; 2024 timing announcement.]

Overtime: first two periods give each team a series from the opponent's 25; second-period touchdowns require two-point tries. Third and later periods use alternating two-point plays from the 3. No arbitrary overtime winner draw. Timeouts: one in OT1, one in OT2, and one total from OT3 onward. A defensive score can end an extra period without an answering series. [Rule 3-1-3; 2025 announcement.]

2026 changes: offensive pass interference is 10 yards; a fair-catch kick is now available; targeting carries escalating season consequences instead of the old universal second-half carryover. Replay challenges and replay-clock treatment also changed. If these rare mechanisms are omitted, disclose the omission rather than label the engine fully NCAA-rules-complete. [Official 2026 changes.]

## Empirical calibration available now

Primary producer: [sportsdataverse/cfbfastR-data](https://github.com/sportsdataverse/cfbfastR-data); [cfbfastR documentation](https://cfbfastr.sportsdataverse.org/). The existing cached [2025 player-event CSV](https://raw.githubusercontent.com/sportsdataverse/cfbfastR-data/main/player_stats/csv/player_stats_2025.csv) has SHA-256 `74326def56d36f3d5eb07747b6696a25951673b0b598f0971373dc914d0610e9`.

Important source limitation: current producer documentation says the old `pbp/` tree is frozen through 2021. Modern full play-by-play is published through the [sportsdataverse-data releases](https://github.com/sportsdataverse/sportsdataverse-data/releases), using separate ESPN and classic CFBD pipelines. Do not treat a legacy URL as current data. The player-event export is useful for event distributions but omits many no-stat special-teams and penalty plays. It cannot establish complete-game pace, drive outcomes, punt frequency, penalties or fourth-down decision rates.

Audit of the local 2025 export: 213,202 rows and 213,202 unique `(game_id,play_id)` pairs, 1,653 games, 300 team names. A strict cohort requiring both team and opponent to exactly match this app's 138 school names contains **738 games / 1,476 team-games**, and 96,266 event rows. Aliases that do not match are excluded; this is not complete FBS coverage. This stricter cohort differs intentionally from the earlier score-allocation calibration, which filtered only the offense name.

Derived reference values (rounded for reading; complete calculation output in `.sites-runtime/gameplay-research/empirical-2025.json`):

| Event statistic | Observed cohort value | Denominator / qualification |
| --- | ---: | --- |
| Completion rate | 60.98% | 26,712 completions / 43,806 pass attempts |
| Interceptions per attempt | 2.328% | 1,020 thrown interceptions / 43,806 attempts |
| Sack rate | 5.599% | 2,598 sacks / (43,806 attempts + 2,598 sacks) |
| Rushing yards per rush event | 4.960 | 47,502 rush events; sack events are separate |
| Yards per completed pass | 11.609 | 26,712 completion events |
| Field goals made / attempts | 76.91% | 1,765 / 2,295; distance mix matters |

| Yardage distribution | p10 | p25 | p50 | p75 | p90 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Rush event | 0 | 1 | 3 | 6 | 11 | 16 | 36 |
| Completed pass | 2 | 5 | 8 | 15 | 24 | 34 | 56 |

These are calibration observations, not universal constants to enforce in every game. A model can match a mean and still have implausible explosive-play tails, negative plays, usage or score variance. Sacks must be accounted for consistently when comparing official NCAA rushing totals with rush-event averages. The event file has fumble fields, but their coverage needs auditing before treating the observed count as a complete fumble rate.

The export does not identify offensive concepts, route progressions, blocking assignments, coverage calls or blitz design. Scheme matchup coefficients must be documented as model assumptions, tested by counterfactuals and refined through football review. A realistic aggregate box score does not validate the claimed assignment-level explanation.

## Recommended acceptance tests

- Every game produces one ordered event ledger; visible play/drive/quarter/full-game sim must consume the same engine and random stream. Reload at any checkpoint must preserve the subsequent result.
- Reconstruct player lines, team totals, scoring by quarter and final winner from the ledger. Passing/receiving yards and touchdowns, thrown/defensive interceptions, scoring and possession changes must reconcile. Try events must be distinguished from ordinary scrimmage statistics. Check NCAA sack and grounding attribution against the statistics manual.
- Boundary fixtures: touchdown on an expiring-quarter play; safety and ensuing free kick; score with no remaining regulation time; halftime possession; touchback; interception/return touchdown; fumble recovered by either team; missed field goal; blocked kick; turnover on downs; first down at the two-minute boundary; OOB/incompletion clock differences; penalty replay versus loss of down/automatic first down; half-distance enforcement; untimed down; overtime reply/second-OT try/third-OT timeout.
- Matchup counterfactuals holding random seeds and overall talent constant: improve pass protection, coverage, run fits or quarterback decisions separately and verify relevant outcomes move. A blitz should change both pressure and exposure; no concept should defeat every defensive response.
- Test personnel and learning: backup participation under large leads; hurry-up's pace; unfamiliar concepts versus practiced ones; schemes cannot manufacture missing player traits; recruits' role fit and actual use agree. CPU teams use the same restrictions and player mechanics.
- Batch paired neutral/home/away matchups across comparable and mismatched talent. Compare win rate, margin distribution, offensive efficiency and upset pathways. Letters are broad summaries, not fixed football truth. Do not assert an A-over-C probability from a hard-coded grade matrix.
- Calibration report should name cohort, data hash, sample size, seed set, metric definitions, observed/simulated means and tails, and confidence intervals. Reserve a holdout cohort/season. Play selection must be checked by down/distance/clock/score and opponent rather than only global run/pass balance. Explicitly list unmeasured mechanisms and physical-device performance limits.


## Full-game scoring and pace reference

A separate primary-source reference is now pinned in `lib/dynasty/football-game-baseline.json`, reproduced with `scripts/calibrate-football-games.py`. The [SDV ESPN schedules release](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_schedules) documents one schedule row per game, and the [SDV ESPN team-box release](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_team_box) documents one box per team/game. Both identify the upstream ESPN APIs and producer code. The 2025 CSV release assets were downloaded and SHA-256 hashes are recorded in the baseline.

The cohort uses the same 738 matched-name player-event game IDs and joins them to final schedule scores. It has 738 scoring games. One final-game box pair (Hudson Military Academy–Chesapeake Naval Academy, `401762521`) has zero attempts/yardage despite nonzero first downs and a 17–16 final; that broken pair is explicitly excluded from the team-stat reference, leaving 737 games/1,474 team boxes. Includes overtime; these files do not provide period counts, so this is not a regulation-only reference. Offensive plays means pass attempts plus rushing attempts, including NCAA sack attempts, and excludes punts, field goals, tries and no-play penalties.

| Observed measure | Mean | p10 | Median | p90 |
| --- | ---: | ---: | ---: | ---: |
| Points per team | 26.108 | 10 | 24 | 44 |
| Total points per game | 52.217 | 31 | 51 | 75 |
| Absolute final margin | 16.054 | 3 | 14 | 34 |
| Offensive plays per game | 133.566 | 119 | 133 | 148 |
| Offensive plays per team | 66.783 | 55 | 67 | 79 |
| Total offensive yards per team | 376.075 | 238 | 374 | 514 |
| Accepted penalties per team | 5.996 | 2 | 6 | 10 |
| Penalty yards per team | 52.504 | 20 | 50 | 88 |
| Turnovers per team | 1.296 | 0 | 1 | 3 |

Observed absolute margins of at least 21 points occur in 32.249% of this cohort; margins of at least 35 in 9.485%. This mixture contains different teams, talent levels and styles. Its scoring/margin mean is not a target for an equal-talent fixture or an all-roster 85-versus-65 synthetic experiment. Compare a representative simulation mixture as well as paired counterfactual fixtures. Finite simulation samples require uncertainty intervals before interpreting sample win rates as underlying probabilities.

The initial smoke benchmark had excess volume (balanced ~154 offensive plays/game). The subsequent 64-per-variant tuned benchmark showed balanced ~132.28 plays/game, 61.41% completions and 12.19 yards/completion; these are closer to independently observed references (133.57, 60.98%, 11.61). That is calibration evidence, not proof of football authenticity. Scheme assignment effects and expert-player acceptance remain separate checks.
