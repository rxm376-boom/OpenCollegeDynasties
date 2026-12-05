# Gameplay validation evidence

## Reproducible checks

- Broad regression pass: **159 checks, 0 failures** with the long multi-year case run separately (`.sites-runtime/gameplay-final-suite.log`).
- Dedicated dynasty suite: **25 checks, 0 failures**, including the complete 2026–2032 season loop, eligibility/retirement, roster/budget bounds, once-only finances and the actual 32 MB snapshot limit (`.sites-runtime/gameplay-dynasty-final.log`).
- Latest focused football/scheme suite: **29 checks, 0 failures** (22 football and 7 scheme checks; `.sites-runtime/gameplay-final-focused.log`). Counts overlap the broader suites; they must not be added as independent tests.
- TypeScript no-emit and whitespace validation passed. Production build/deployment is recorded in the official release issue.

The broad pass corrected three stale test assumptions exposed by the first run: the new schema file needed copying into an isolated compiler harness; the old 10 MB assertion conflicted with the existing 32 MB cloud/import capacity; and the old blanket >140 lb assertion conflicted with the measured position/tier physical model. The dedicated physical distribution tests still enforce their calibrated generation bounds. No game-accounting or eligibility assertion was removed.

The current focused cases cover serialized play/batch/drive/quarter/resume parity; 24 held-out legal full games; exact event-credit reconstruction of player/team stats and scoring; redshirts and preferred depth; real eleven-player front packages; saved-session completion once; identical weekly/interactive resolution; discarded-session isolation; halftime, turnover on downs, timeouts, untimed tries, overtime possessions and carried timeouts; actual concept familiarity; onside/two-point choices; tampered-ledger rejection; goal-line DPI/untimed-down handling; observed-tendency responses; correct victory kneels; and fourth-down goal-line/OT decisions that need a touchdown.

The seven-season/career runs preceded the last statistical and narrow coaching-policy corrections. The latest focused suite and the final comparative benchmark below verify those corrections. This is selected scenario coverage, not exhaustive NCAA officiating or expert football acceptance.

## Final comparative experiment

Command: `node scripts/football-benchmark.cjs 64 football-release-10`. Actual run: **576 complete games**, nine conditions with 64 paired seeds each, 36.032 seconds in shared compute. Raw results: football-benchmark-football-release-10.json (generated report; excluded from public source). Earlier reports are tuning history, not final-model evidence.

The experiment fixes coaching at 70, normal tempo and most plan inputs. It varies uniform player ability, offensive system/run tendency, retained familiarity and opponent pressure. Uniform 85-versus-65 personnel is a controlled stress test; it is not a mapping from displayed program letter grades. Win-rate intervals are Wilson 95% simulation intervals, not empirical NCAA forecast accuracy.

| Condition | Home wins | Mean home–away points | Home rush share | 95% home-win interval |
| --- | ---: | ---: | ---: | --- |
| equal-balanced | 36/64 | 20.50–18.00 | 54.7% | 44.1%–67.7% |
| talent-85-v-65 | 64/64 | 42.86–7.69 | 56.4% | 94.3%–100.0% |
| talent-65-v-85 | 0/64 | 9.12–41.66 | 54.7% | 0.0%–5.7% |
| equal-power | 36/64 | 19.80–17.89 | 72.2% | 44.1%–67.7% |
| equal-air-raid | 35/64 | 21.45–20.97 | 36.7% | 42.6%–66.3% |
| equal-option | 39/64 | 18.89–14.05 | 76.4% | 48.7%–71.9% |
| equal-unfamiliar-power | 13/64 | 14.34–23.22 | 69.7% | 12.3%–31.7% |
| equal-high-pressure | 36/64 | 19.36–18.16 | 56.0% | 44.1%–67.7% |
| equal-low-pressure | 37/64 | 20.36–18.02 | 55.0% | 45.6%–69.1% |

An all-wins 64-game row does not prove a guaranteed outcome. The resolver has no requested winner or target final score. Scheme conditions change both the offensive system and its run tendency; the observed effects should not be interpreted as a pure causal estimate of a scheme label.

## Independent reference comparison

Event reference: 2025 primary SportsDataverse export, strict same-name FBS cohort, 738 games / 1,476 team-games. Full-game reference: the same 738 valid-score games and 737 valid full-box games after removing the broken Hudson Military Academy–Chesapeake Naval Academy zero-attempt box pair. Sources, hashes, sample exclusions and denominators are pinned in `football-baseline.json`, `football-game-baseline.json` and `GAMEPLAY_RESEARCH.md`. Both refresh scripts reproduced their pinned outputs.

| Measure | 2025 observed reference | Controlled equal-70 benchmark |
| --- | ---: | ---: |
| Completion rate | 60.98% | 61.35% |
| INT / pass attempt | 2.33% | 2.45% |
| Sacks / dropback | 5.60% | 6.32% |
| Yards / completed pass | 11.61 | 10.83 |
| Rush-event yards (excluding sacks) | 4.96 | 5.01 |
| Rush events ≥20 yards | 3.48% | 3.01% |
| Completions ≥40 yards | 3.22% | 1.76% |
| FG made / attempts | 76.91% | 77.43% |
| Offensive plays / game | 133.57 | 127.70 |

The equal-personnel experiment is not a national league population: it removes talent variation and changes matchup/possession distributions. Means alone cannot establish realistic tails, assignments or strategy. The raw report includes intermediate/explosive gains, negative rushes, margins, specialist rates and home-offense splits for assessment.

## Whole-league and career integration

A complete 2026 generated-league run passed with **851 boxes**, including all **23** actual playoff games; all 138 school record books; once-only settlement; growing milestones; legal career identities; and annual box reset. Snapshot at settlement: **17,930,388 bytes**. Raw run: football-career-release-8.json (generated report; excluded from public source). It preceded only the final narrow victory/OT policy changes, which have targeted tests and the current comparative run above.

| Measure | Generated league season | 2025 reference cohort |
| --- | ---: | ---: |
| Points / team-game | 24.03 | 26.11 |
| Offensive plays / game | 135.39 | 133.57 |
| Yards / team-game | 384.17 | 376.07 |
| Completion rate | 61.59% | 60.98% |
| Sacks / dropback | 5.96% | 5.60% |
| Turnovers / team-game | 1.27 | 1.30 |

Scoring remains below the observed national mean, and some tail/usage differences remain. The generated league has modeled players, coaches, schemes and schedules, so these comparisons are calibration evidence, not a claim of reconstructing the real season. A two-season retention run also passed before the final tuning; its largest measured save was about 20.2 MB (`football-career-two-year-pre-final.json`). The separate seven-year test verifies the longer retention/financial/eligibility invariants and the actual 32 MB capacity.

Cloud/import capacity agrees at 32 MB. The API test round-trips a 17 MB payload through stored snapshots and checks ownership, revisions, immutable sharing and oversize rejection. Stadium forecast previews now avoid cloning the whole statistics-bearing world; representative forecasts matched the former implementation exactly and left source state unchanged.

## Browser verification

Actual desktop and 390×844 preview workflows covered editable systems, saved Power scheme/familiarity/role changes, a real selected Power right call gaining 5 yards, moving ball/down/clock and matching explanation, drive simulation, defense calls/diagrams, completed games, live/final boxes and saved-game resume after reload. Mobile document width matched its viewport (375 CSS px with the frame scrollbar); tables scroll internally. Compact mobile Next play/Sim drive/Timeout controls remain accessible above the field.

The anonymous test dynasty recorded Upstate Carolina 38–17 Dallas Methodist, advanced its league week without replaying that result, then recorded Upstate Carolina 55–17 Winston-Salem from a fresh match. The dashboard record progressed 0–1 → 1–1 → 2–1. These are test-fixture outcomes, not promised results or a physical iPhone performance test.

## Remaining acceptance limits

The explicit model boundary is in `GAMEPLAY_PLAN.md`: representative unit/role resolution, schematic routes, team/system learning, a limited accepted-penalty model, whole-yard goal-line approximations and simplified special teams. No continuous route/collision physics, full penalty/decline/replay system, injuries/weather, blocked/fake/fair-catch kicks or fractional assisted sacks is claimed. Scheme matchup coefficients and teaching/fit scales remain designed assumptions because the reference export does not label concepts or coverages. Expert football playtesting, out-of-season validation and physical-device Safari / signed-in two-device acceptance remain unverified.
