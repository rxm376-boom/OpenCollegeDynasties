# Roster life and the staff market

Injuries, the NFL draft, the coaching market, support staff, new facilities and recruiting visits. Each system lives in its own module under `lib/dynasty/` and hooks into the engine at a few points, so the season loop in `engine.ts` stays readable.

## Injuries (`injuries.ts`)

- After every play-by-play game, each dressed player carries exposure: 1.0 for a starter, 0.3 for the next layer of depth, 0.08 deeper, 0.15 for kickers, plus 0.035 per carry, catch or tackle and more for sacks. A team averages about 0.8 injuries that cost at least one game per game.
- Eleven injury types run from ankle sprains (1–2 weeks) to torn ACLs (36–48 weeks). An injury stores its year, game week and length, so availability is a pure function of the game week: `isOut(player, year, week)`. Playoff rounds use the weeks after the regular season. Injuries longer than the rest of a season carry into the next one on a 52-week calendar.
- A season-ending injury in the first four weeks is a medical hardship redshirt when the player has not used his redshirt.
- **Four-game rule.** The play-by-play engine counts each player's appearances (starters, the first reserve at each spot, and anyone with a stat line). At season settlement, a player who appeared in four or fewer games and has not used his redshirt keeps the season automatically, and the user's news lists who did. The coach can also redshirt a player at any point in the season while he has four or fewer games, and remove a redshirt that is not medical. Redshirting players sit out. About 35 players per school keep a season in a dynasty's first year, mostly deep reserves; the long-run balance test still passes.
- Lineups (`football.ts startMatch`) and team strength skip injured players, so depth charts adapt on their own.
- Sports medicine levels (0–3) lower the injury rate by 7% each and shorten long recoveries by 8% each. The performance staff adds a smaller effect.

## NFL draft (`draft.ts`)

- The draft runs when departures are processed: 7 rounds of 32 picks. The pool is every graduating player plus underclassmen three years out of high school.
- Draft value is ability, upside (heavier for underclassmen), position value (quarterbacks and linemen up, specialists down), season production as a percentile within the position, and a little scouting noise.
- Underclassmen declare by projected pick: 95% in the first round, 90% in the second, 70% in rounds 3–4, 45% for later picks and 15% just outside the draft. A contract of $1M or more keeps 40% of non-first-rounders in school, and $500K or more keeps 15%.
- `w.drafts` keeps the last six drafts. Archived players keep their overall pick.
- Recruits see a program's development as 75% staff and facilities plus 25% NFL pipeline: picks in the last three drafts on a 30–100 scale.

## Coaching market (`staff.ts`)

- `w.coaching.coaches` holds every head coach, offensive and defensive coordinator, and a pool of unattached coaches. Each has an age, rating, specialty, scheme backgrounds, contract and head coaching record. The school's `coach` field mirrors its head coach, and `attributes.coaching` stays his rating.
- Coordinators better than the head coach raise game preparation: 0.2 points per point of their average above his rating.
- After each season the carousel updates records and ages, moves ratings with results against expectation, retires older coaches, renews or fires CPU coaches (losing records over the school's patience, or expiring contracts without results), and fills openings from the most attractive job down. Successful head coaches move up, coordinators become head coaches, and the hiring school pays 25% of the salary left on a sitting coach's contract.
- Salaries follow a market curve by rating: about $1.0M at a D, $2.4M at a C, $4.2M at a B and $6.5M at an A. A school's ceiling comes from its athletics revenue and resources.
- A hot head coach (rated 74 or more, winning 70% recently) can be hired away by a job that is clearly better than yours. An extension the season before keeps him. If he leaves or his contract ends, the better coordinator becomes interim head coach.
- User actions: `hireCoach` (`id`, `role`, `years`), `extendCoach` (`role`, `years`) and `supportStaff` (`department`, `level`). In season only unattached coaches can be hired.

## Uses for money

- Support departments, lean to elite (0–3). Standard (1) costs nothing extra. Recruiting: −$0.5M, +$1M or +$2.5M a year for evaluation accuracy and visit slots. Performance: −$0.75M, +$1.5M or +$3.5M for development (+4 a level) and fewer injuries. CPU schools staff by strategy and cash.
- Facilities: a sports medicine center (three levels at $9M, $13.5M and $18M, $350K a year of upkeep each) and an academic support center (about $10M, endowed, raises academics). CPU contenders build sports medicine too.
- Coordinators' salaries count with the head coach's in staff costs.

## Recruiting visits (`visits.ts`)

- Visits are optional, one-off decisions tied to the deadlines. There is no weekly upkeep.
- Official visits ride on a home game before signing day ($15K each). The impression depends on the result, a rival or strong opponent, how full the stadium is and facilities. Campus visits ($10K) happen in the winter and resolve just before national signing day, carried by facilities and, for academics-first recruits, academics. Portal visits ($5K) resolve before the transfer deadline.
- Slots per year: 4 + 2 per recruiting level for official visits, 2 + level for campus and portal visits. A prospect takes at most five official visits.
- A completed visit adds its impression (capped at +10) to the player's fit with that school. CPU programs host visits for the blue-chip prospects they lead for.
- NIL standing turns the fit gap into money: the annual amount that would pass the current leader at the same contract length. After a visit, the real competing bids replace the estimates.
