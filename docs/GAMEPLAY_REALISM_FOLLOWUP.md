# Gameplay realism follow-up

## Authorized targets

The user specified approximate strong-team win targets of A over B 90%, A over C 95%, and A over D 99%. Close +/- grades should remain competitive. These are product calibration targets, not claims about historical college football betting odds. Target fixtures use numeric grade input values A=90, B=78, C=66, D=52, equal coaching/fit/familiarity and mirrored position groups, with balanced venues. Actual games must still resolve through plays and credited statistics. No requested winner or score ceiling is used.

## Implementation

- Shared grade and numeric-strength forecasts use 50% at no gap, then the user's 90/95/99% anchors, with interpolation for nearby grades. The optional grade model uses those odds directly. The default play resolver is measured against them; it does not sample a target winner.
- Team-wide skill gaps have diminishing matchup returns so every roster-wide advantage does not compound without bound. Individual player/position differences remain. Seeded, bounded offensive/defensive execution variation represents game-to-game form; it does not accumulate and is unrelated to fatigue. All new games still have no fatigue state. Depth rotation is retained.
- Real passing assignments distinguish slants, flats, seams, sticks, crosses, outs and clear-outs. Coverage windows depend on depth/lane, man/zone, deep help, pressure and red-zone compression. Actual assigned defenders and QB progression influence the throw. Cover 2 protects different space from Quarters. The drawings use the same offensive assignments. This remains an abstract route-window model, not continuous 22-player physics.
- Routine YAC is calibrated separately from rare breakaways. Screens have their own short-catch/YAC behavior instead of acting like renamed downfield throws.
- Comfortable second-half leads prefer runs, shorter passes, backup participation and clock use. Hopeless late deficits do not repeatedly trigger onside kicks or defensive timeouts. Both teams have symmetric automatic clock decisions.
- Offensive play totals count passes plus rushes, including sacks/kneels and excluding punts/field goals. All-scrimmage snap state remains separate.

## Correction to the prior report

Version 44 had 134.4 offensive plays/game, not 149.5. The original analysis mislabeled all scrimmage snaps (including punts and field-goal attempts) as offensive plays. The stored real-world reference is 133.6. The report, viewer and raw tables were corrected, retaining the original totals in `allScrimmageSnaps`. No broad pace reduction is justified by that original comparison. Score, turnover and player-ledger findings remain valid.

## Evidence and acceptance

The final validation uses independent seed labels after tuning, 2,048 games per target fixture, a complete generated regular-season schedule and paired before/after matchup and fixed-call matrices. Win rates need to be assessed with sampling uncertainty rather than forced to equal a decimal exactly. Special-case score caps, winner rerolls and post-hoc score adjustments are prohibited. Published evidence includes raw game/individual rows, fixed-call trials and source hashes. The earlier version-44 analysis remains separate and corrected.

Football rules/accounting checks include single-play/batch parity, deterministic resume, actual scoring credits, pass/receive/interception reconciliation, overtime, depth eligibility, fatigue absence, formation sizes, clock symmetry, lead management, distinct coverage assignments and offensive-play definitions.

## Coaching references

- Houston Texans analyst John Harris, *BWTB: Explaining coverages*: https://www.houstontexans.com/news/bwtb-explaining-coverages-14291042
- USA Football, Clayton Cason, *College Coach details Quarters coverage*: https://blogs.usafootball.com/blog/7382/college-coach-details-quarters-coverage

These sources ground coverage responsibilities, not the numerical coefficients or empirical win probabilities. Route-window coefficients and the user-specified win anchors are game-model assumptions and are reported as such.

## Rivalry adjustment (user follow-up)

Recognized historical rivalries and enabled custom rivalries reduce the favorite's expected probability by 10 percentage points, stopping at 50/50. Thus 90/95/99% become 80/85/89%; 55% becomes 50%. The underdog receives the complementary probability. Disabling a historical rivalry restores ordinary odds. Coin mode stays even.

Abstract modes use the adjusted probability directly. Play-by-play snapshots rivalry status at kickoff and inverts the shared probability curve to reduce the effective unit matchup gap. Every outcome still comes from plays, with no winner draw, reroll, score rewrite or cap. The ten-point rule is exact for the probability model; observed play-by-play rates vary with rosters, calls and sample uncertainty. Existing in-progress matches without the optional flag resume with their original context.

The main before/after study predates this requested rivalry modifier. A separate paired fresh-seed rivalry validation is included in the delivered data and report addendum; the original before/after tables are retained rather than relabeled as post-rivalry results.

Final non-rivalry controlled acceptance: A/B 90.53%, A/C 95.21%, A/D 98.73%; equal A 49.51%, A/A- 62.94%. Each uses 2,048 games. Original full generated schedule: 35+ margins fall from 19.93% to 11.23%, maximum team score 120 to 72. These are model validations, not proof of football-expert acceptance.

Prior engine checks: 80 focused/integration tests plus 25 broader dynasty regression tests passed. Rivalry additions cover exact probability arithmetic, the 50% floor, complementary odds, historical/custom overrides, coin mode, persisted game context and effective play-level gap reduction.
