# Recruiting data, logic and screens

The default generator uses **11,851 matched US/DC recruiting records from the 2022–2025 classes**, derived from 247Sports Composite snapshots published by SportsDataverse. Source commit: `19b937d0c1cf90a72cd4933030eb0fd4090fa4f4` in `sportsdataverse/cfbfastR-cfb-raw`.

Source: <https://github.com/sportsdataverse/cfbfastR-cfb-raw/tree/19b937d0c1cf90a72cd4933030eb0fd4090fa4f4/cfb/recruits/json>

Producer/parser documentation: <https://github.com/sportsdataverse/cfbfastR-cfb-data/blob/main/python/cfb_data_build/recruiting.py>

| Class | Matched records |
| --- | ---: |
| 2022 | 2,624 |
| 2023 | 3,015 |
| 2024 | 3,060 |
| 2025 | 3,152 |
| Total | 11,851 |

All four manifests declare complete captures, totaling 23,365 rows. The transformation deduplicates class + source identifier and chooses signed institution before committed institution; later current institution is not substituted. Exclusions: 7,495 listings without a destination, 3,615 outside the game's school set, 252 before their destination entered FBS, and 152 non-US/unknown origins. No duplicates or unmapped positions were encountered.

The source lacks a reliable HS/JUCO distinction. This is a recruiting-class baseline, not a verified high-school-only census. Its 1,328 unrated matched records enter the modeled two-star tail. No source player identities, photos or scouting text ship; only aggregate counts and place names are retained. This is not a live 247Sports integration or endorsement.

## Generation and reproducibility

`lib/dynasty/recruiting-calibration.json` records provenance, cohort years, coverage counts and joint state × position × talent-tier counts. Edge/DT/WDE map to DL, IOL/OT/LS to OL, and ATH splits reproducibly among WR/CB/RB using source identifiers. The joint distribution preserves relationships among state, position and talent instead of independently guessing marginal weights.

Refresh with the data refresh tools (kept with the real school data, outside the repository). It validates source manifests and keeps raw cache files only under ignored `.sites-runtime/`. Numerical aggregates are rebuilt from the pinned source snapshots.

The game generates 23 prospects per school (3,174 for 138 schools). Each class samples the measured distribution with seeded annual variation. Hometowns sample aggregated place counts within the selected state. Names, portraits, physical dimensions, preferences and NIL bids are fictional.

Public recruiting evaluation differs from starting football ability. Five-star prospects enter at ability 76–85 / potential 91–99; four-stars 68–79 / 82–96; three-stars 55–71 / 71–90; the two-star/unrated tail 43–60 / 60–81. These football-ability ranges and within-tier evaluation ranges are game assumptions. Development and NFL departures use football ability. A prospect's place within his tier's evaluation band sets 60% of where he lands in the tier's ability and potential ranges, so a high three-star is usually better than a low one.

Opening rosters are built the same way. Each fictional player's entry tier is drawn from his school's historical position/tier mix (or, when a team grade is edited, the pooled mix of schools with that grade). Stronger programs signed the better prospects within each tier, and each player has already been developed by his school for the seasons he has played. Existing contracts use about 70% of the collective, weighted toward the best players. This keeps opening talent near the level the recruiting economy sustains instead of collapsing toward parity after a few seasons.

New dynasties use this baseline immediately. Existing classes and signed contracts are retained; future classes adopt it. Before any game is played or prospect signed, **Recruiting → Recruiting data & game rules → Apply baseline to this unsigned class** can replace the current class after confirmation and an automatic checkpoint. It clears unsigned offers and the board, not the schedule.

## Player decisions

There is no automatic overall-grade bonus. Each prospect has a compensation weight, geography, conference preference, security/flexibility preference and separate priorities for academics, winning, tradition, development and facilities.

- Net compensation deducts a receiving transfer's buyout amortized over the contract. Logarithmic pay utility gives diminishing returns, capped on a $3M annual reference scale.
- Compensation receives the player's personal weight, bounded between 10% and 90%.
- Remaining weight splits among school-attribute fit (50%), geography (25%), contract term (15%) and conference preference (10%). The five school-attribute priorities normalize independently for each prospect.
- Program prestige takes a personal share of the non-money weight: up to 30% for a prospect who cares most about it, scaled by stars (five-stars 1.25×, four-stars 1×, three-stars 0.6×, two-stars 0.35×). The other rows keep their proportions. Prestige ranks every program by tradition (45%), recent success (35%) and appeal (20%) and scores the rank on a steep curve, so a top-10 program reads very differently from a top-50 one.
- On national signing day, prospects left without an affordable NIL deal take the best-fitting scholarship-only place among CPU programs with room at their position. Those classes are capped at 25 signees.
- Academics evaluates academics; history evaluates tradition; development and facilities evaluate those respective grades. Winning fit combines 75% recent success and 25% current football strength.
- At signing, every future contract year, eligibility and roster capacity is rechecked. The best eligible personal-fit utility plus a small seeded variation wins. CPU and user offers use the same decision function. No agents or playing-time promises exist.

Academic and initial program-history grades are editable **game assessments**, not imported academic rankings or verified win totals. Initial recent-success grades use the program baseline until simulated results exist. After settlement, recent success becomes 65% prior grade + 35% current results. Tradition changes at 3% of current results. New conference preferences use stable IDs and actual dynasty membership.

Profiles show general priorities, matching school grades, exact user offers and estimated competing amounts. These are fictional preferences and estimates, not inferred real-player motives or actual NIL contracts.

## Connected views

- **Players:** fictional portraits, hometown, position/dimensions, stars/evaluation, national/position/state ranks, destination or bidders, preferences and editable offers.
- **Team rankings:** logos, class rank, signed count, average evaluation, star breakdown and class points. Conference and power filters stay prominent. Points are sum of squared evaluations ÷ 100, our stated method rather than 247Sports' proprietary formula.
- **Team overview:** recruiting and transfer ranks, staff context, signed players, targets and active offers, for every selectable school.

Signed-player conference/power filters use the destination school; unsigned players use current interested/bidding schools. A lost power-school bid does not keep a signed non-power player in a power-only list.


## Geographic fit, school ties and evaluation grades

Recruiting now shares the same state borders, campus locations, current conference tiers and curated rivalry pairs as the matchday model. A home-state preference strongly favors the home state, then neighboring states and proximity. A player who wants to leave home favors out-of-state options instead. Regional and nationally open preferences stay distinct. An optional childhood-school affinity gives that school an advantage and its rivals a modest fit penalty; most prospects have no such affinity. Conference and power/non-power preferences reflect the current custom alignment. These preferences are deterministic fictional traits, not observations of historical recruits. No promises, agents or playing-time guarantees are introduced.

Hometown proximity uses 2024 Census Gazetteer representative place coordinates, matched by normalized city and state. 2,370 of 2,599 baseline hometowns match unambiguously, covering 10,827 of 11,851 historical records. Unmatched cities use a representative state coordinate and are explicitly described as approximate in the prospect view. Coordinates are straight-line approximations, not travel routes. Refresh using the data refresh tools (kept with the real school data, outside the repository).

Players display stars and their individual recruiting evaluation. Team class evaluations display A/B/C/D/F without class points. The internal normalization for comparing incoming-class quality is: 98–100 maps to 85–99 (A), 90–97 to 72–84 (B), 80–89 to 60–71 (C), and 65–79 to 38–58 (F/D). Transfers use observed football ability on the platform’s grade scale. This is an editable game convention rather than a claim that a freshman evaluation equals current playing ability. Player potential remains a numerical staff estimate with uncertainty and confidence. School-fit attribute evaluations use school grades.

One incoming-class ranking includes signed recruits and signed transfers (retained portal players included), deduplicated by player identity. Internal aggregate quality rewards both grade quality and depth; the interface shows rank, signed count, average team evaluation grade and player star distribution. No class points, separate transfer ranks or separate recruit ranks are displayed. Player-type filters never change class rankings. National / position / state player ranks compare the combined incoming pool.
