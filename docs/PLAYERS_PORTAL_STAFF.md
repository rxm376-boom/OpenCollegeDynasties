# Player depth, the transfer portal, coordinators and scoring

Items 3, 4, 5 and 7 of the October 2026 build plan (portal, player depth, staff impact, scoring).

## Player depth

- **Position ratings that move.** Each player stores the full set of football ratings
  (`lib/dynasty/ratings.ts`), drawn when he is created from his position's job (the skills it
  asks for), his build and his own spread. His overall is that job's blend of them, from the
  same skills the game reads. When he develops, growth goes into
  the ratings unevenly: ratings his scheme weighs most grow fastest, with a little individual
  variation (`growRatings` in `lib/dynasty/planning.ts`, on the rule both sports share in
  `lib/dynasty/rating-core.ts`).
- **Development traits.** Normal, Impact, Star and Elite (`devTrait` in `lib/dynasty/program.ts`)
  multiply yearly growth by 0.9, 1.0, 1.2 and 1.4. Higher ceilings are more often Star or Elite;
  about 55% of players are Normal and 2–4% Elite. The trait is derived from the player's id and
  potential, so it costs no save space.
- **Composite ratings to two decimals.** High-school composites are now like 99.87 instead of
  rounding to 100, so the top of each class is ordered (11 recruits tied at 100 before).

## Transfer portal

The flat 4.5% roll is replaced by `lib/dynasty/portal.ts`. A player under contract for next season
decides after the season, from:

| Factor                                              | Effect                         |
| --------------------------------------------------- | ------------------------------ |
| Role: starter / rotation / backup / deep reserve    | base 1.5% / 5% / 11% / 20%     |
| As good as a starter ahead of him                   | × 1.5                          |
| Former four- or five-star who is not playing        | × 1.3                          |
| Losing season (under 35%) / winning (75% and up)    | × 1.35 / × 0.8                 |
| First-year head coach                               | × 1.3                          |
| Paid under 60% of the going rate / over 130%        | × 1.3 / × 0.8                  |
| Redshirting, first-year player                      | × 0.6, × 0.8                   |
| Degree completion (school tree)                     | × 0.5                          |
| Promised a bigger role / promise not kept last year | × 0.4 / × 1.6                  |
| Retention raise                                     | × 0.55                         |

Role comes from games started this season (counted from every played lineup) and, before any game
is played, the depth chart. After the regular season and before departures, a school can promise a
bigger role to five players a year or give a raise that must fit the player budget in every
remaining contract year (Team → Portal watch, with a decision preview). CPU schools, and delegated
users, spend their promises on the best players they might lose.

Measured on seed probe-1 (three seasons): mean risk 8–9% for players under contract, 1.5% for
starters and 19–25% for deep reserves; 250–525 players under contract enter each year, up from
about 250.

## Coordinators

- **Game day.** Each unit is coached 60% by its coordinator and 40% by the head coach, plus 2 for a
  balanced (play-caller) coordinator. The play-by-play teaching edge uses the offense's unit
  coaching against the defense's, at 0.05 per point (0.035 for the head coach alone before).
- **Teaching.** A player's growth is scaled by his side's coordinator: about ±1% per rating point
  from 72, +10% for developers and −3% for recruiters (range 0.8–1.3).
- **Systems.** A coordinator who has run the team's system speeds familiarity like a head coach
  does, more so when both have.
- **Recruiting.** Each recruiter coordinator adds 1.5 to recruiting evaluation.
- **Growth.** After each season a coordinator's rating moves up to ±2.5 by how far his unit's
  points scored or allowed beat the program's power, and the staff screen shows the unit's
  national rank.
- Staff coaching now counts 20% of team strength (17% before), and coordinators move it by 0.6 of
  their gap to the head coach (0.2 before).

## Scoring

Teams averaged about 23 points a game. The fixes target what was off against the pinned 2025
reference (`docs/GAMEPLAY_VALIDATION.md`): too few 40-yard completions, too few fourth-down tries,
a short field goal range and a slow pace.

- Fourth downs: go for it on 4th and 1 from about the own 30, 4th and 2 near midfield and 4th and
  3–4 in plus territory, moving with the plan's aggression.
- Field goal range is three yards longer for an average kicker.
- Completions break long gains more often (13% chance of a long run after the catch, from 7.5%),
  and runs reach the long-gain band slightly more often.
- Between-play runoff is 29 seconds at normal tempo (30 before) and 22 in hurry-up (24).

| Measure (each 2026 game played twice, seed g1) | Before | After |
| ---------------------------------------------- | -----: | ----: |
| Points per team-game                           |   23.2 |  26.5 |
| Yards per team-game                            |    380 |   409 |
| Upsets (favorite by strength)                  |  29.5% | 28.0% |
| Completions of 40+ yards                       |   1.9% |  3.2% |
| Punts per team-game                            |    5.4 |   4.8 |
| Fourth-down tries per team-game                |   0.47 |  1.00 |
| Red-zone touchdown rate                        |    64% |   66% |

Full seasons with the offseason (seed probe-1): 26.6, 26.9 and 27.4 points a team-game with 27.5%,
25.7% and 27.5% upsets; strength spread 5.2–5.4.
