# FCS football

Dynasties can include the 128 FCS schools (the default for new single-player dynasties; online
leagues always do). FBS-only dynasties are unchanged.

## Schools and data

`lib/dynasty/data.json` lists the FCS schools with `division: 'FCS'` (FBS schools carry
`division: 'FBS'`), in 10 conferences under `alignments.fcs`. Names are the game's generic names
and match the basketball file (`hoops-data.json`); badges are drawn by the game unless a school
file brings logos ([SCHOOL_FILES.md](SCHOOL_FILES.md)). Starting grades rank the
2023-25 win rate (40%), scoring margin (40%) and EADA football spending (20%): the best FCS
programs start at C+, most between D+ and C-.

## Division follows the conference

A conference with tier `fcs` is an FCS conference (`lib/dynasty/divisions.ts`). A school's
division is its conference's, so promotion is a conference move. There are no transition years:
a school that joins an FBS conference plays for bowls and the playoff in its first FBS season.

| | FBS | FCS |
| --- | --- | --- |
| Scholarships | 85 | 63 |
| Collective, coach pay | formula | 18%, 10% of the formula |
| Donations | formula | 30% |
| Operations base | formula | $2.5M |
| TV without a deal | by tier | $300K |
| Recruits | 23 per school | 17 per school; 247Sports FCS signee mix (about half 3-star) |

## Season

- Schedules: most FBS schools buy one home game against an FCS school (88%); an FCS school plays at
  most two. The FBS school always hosts and pays a guarantee check: $650K from Power schools,
  $375K from others.
- FCS poll and awards (offense, defense, freshman, coach) on the FBS models.
- 24-team playoff: eight automatic bids (SWAC and MEAC champions go to the Celebration Bowl
  instead), sixteen at large, top eight seeds get byes, seeds host until the neutral final. The
  first round is on championship week; later rounds run alongside the FBS rounds. An FCS user
  plays its own playoff games under Postseason, FCS playoff.
- Each FCS playoff game pays both schools $150K; the Celebration Bowl pays $1M each.

## FBS vs FCS results

Upsets come from the rating gap. Win odds in FBS-FCS games fall off faster with the gap than in
FBS games (`CROSS_DIVISION_ANCHORS` in `grades.ts`), and the FBS side counts 7 extra rating points
for its 85-scholarship depth (`CROSS_DIVISION_FBS_EDGE`). Tuned to the maintainer's target: FCS teams win
about 20% against D-grade FBS teams. Measured over 660 play-by-play games (three worlds, two
seasons each), by the FBS school's grade:

| FBS grade | FCS wins | FBS margin |
| --- | --- | --- |
| A | 0% | 57 |
| B | 0% | 45 |
| C | 2% | 30 |
| D | 26% | 11 |
| All | 3% | 38 |

The grades winner model gives A 0.1%, B 0.4%, C 2%, D 24%.

## Promotion

- FBS schools cannot move down.
- Non-Power FBS conferences scout the four best-fitting FCS programs beside their usual shortlist.
  At most one FCS invitation across the FBS each offseason, so at most one school moves up a
  year.
- Media deals carry pro-rata terms: a promoted school adds one member's share to its new
  conference's pool, and incumbents accept up to 3% dilution beyond their limit.
- Moving up costs the NCAA's $5M reclassification fee. It is charged, not a gate.
- Commissioners can invite FCS schools to any conference they run.

## Tests

`tests/fcs.test.cjs` covers the data, FBS-only worlds, FCS rosters and guarantee games, a full
season with the FCS playoff, and promotion.
