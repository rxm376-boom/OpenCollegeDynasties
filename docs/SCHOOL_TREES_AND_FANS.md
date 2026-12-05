# School trees and fan support

The game is about running a school and its conference, so long-term progression belongs to the
school, not the coach. Coaches stay as hires. There are no AD goals and no firing: poor results
cost fan support, and fan support costs money.

## School trees (`lib/dynasty/school-tree.ts`)

The program budget is the game's only currency. A node is an office, program or partnership the
school funds once from school funds. Its price is a share of the school's yearly operating budget
(`finance().recurring`), so each node costs every school the same share of what it spends:

| Tier | Share of the operating budget | Alabama (~$115M) | Toledo (~$20M) |
| --- | --- | --- | --- |
| 1 | 6% | ~$6.9M | ~$1.2M |
| 2 | 14% | ~$16M | ~$2.8M |
| 3 | 25% | ~$29M | ~$5M |

A full tree costs about 2.25 years of operating costs, so even a rich program fills it over a
decade or more, and every node competes with facilities, staff and player pay for the same money.
Building projects other than a stadium expansion are priced the same way, as shares of the operating
budget (training facility 13%, medical center 10%, academic center 11%, renovation 45% scaled by
stadium size), so a Group of Five or FCS school can keep up its buildings. CPU schools start one when
their cash covers it with the same cushion they keep for tree nodes (15% of the budget), and
projects come before tree nodes. A stadium expansion stays in dollars, since it pays back in tickets.
Five branches, three tiers each, one of two nodes per tier; a tier needs the tier above it. Picks
can change only during the offseason review; removing a node also removes deeper nodes in that
branch and returns half of what the school paid for them.

| Branch | Tier 1 | Tier 2 | Tier 3 |
| --- | --- | --- | --- |
| Facilities | Design-build office (projects finish a season sooner) · Efficient operations (upkeep −30%) | Sports science lab (training projects +50%) · Premium seating (+$6 per fan) | Capital campaign (projects −20%) · Landmark venue (ticket demand +0.04, facilities age half as fast) |
| Academics | Academic advising (academics-first recruits up to +4 fit) · Alumni relations (donations +10%) | Degree completion (half the random portal exits) · Alumni network (alumni grow 2×, donations +5%) | Scholar-athlete standard (academics scored +10) · Athletics endowment (half its price seeds the endowment; donations +15%, immune to fan slumps) |
| Brand & media | Digital content studio (market growth +50%) · Sponsorship sales team (sponsor offers +15%) | National brand campaign (viewers +6%) · Fan engagement (fan drops 35% smaller) | Audience analytics (audience +8% in weighted payouts) · Flagship partner (sponsor offers +20%) |
| NIL collective | Donor collective (35% of its price a year to player pay, scaled by fan support; donations −10%) · Retention fund (own players +4 fit) | Portal network (transfers +3 fit) · Booster match (offers valued 15% higher) | Collective expansion (20% of its price a year more) · Buyout insurance (releases cost half) |
| Conference influence | League office ties (+8 strategic fit in membership reviews) · Media committee seat (performance +8% in weighted payouts) | Negotiated exit terms (exit fee halved) · Marquee scheduling (first in line for TV windows) | Protected rivalries (rivalry games +10% viewers, more ticket demand) · TV negotiating seat (conference TV offers +3%) |

Collective money is income on the ledger ("NIL collective") and raises the player budget limit by
the same amount, so it pays for contracts without touching school funds.

CPU schools buy at the review with cash above a reserve of about two months of costs (15% of the
operating budget), along their strategy (contender: brand, collective, facilities; builder:
facilities, academics, collective; value: academics, influence, facilities), choosing between the
two nodes of a tier with a seeded coin. A delegated single-player dynasty buys for the user the
same way; league members always buy their own.

A school whose basketball keeps its own books (football off, or a basketball-only school) has a
basketball tree with the same shape, priced at the same shares of its real basketball revenue and
paid from department cash. The commissioner's conference tree is paid from the treasury, at 2%,
3.5% and 5.5% of the conference's yearly TV pool by tier.

## Fan support (`lib/dynasty/fans.ts`)

Before this change fan support could fall at most 0.3 points a year. Now each settled season gets a
score from −40 to 40:

- **Results against expectations:** `(win share − expected) × 100`. Expected win share is the
  average over the school's actual games of `0.5 + (own prior − opponent prior) × 0.02` (each game
  0.05–0.95, the season 0.12–0.90); the prior already blends strength and tradition. Because each
  game is judged against the real opponent, an FCS school is measured against its FCS schedule and
  expectations across all schools add up to the games actually won.
- **Postseason:** conference title +3, bowl win +2 (bowl loss +1), playoff berth +3, +2 per playoff
  win, +4 for the title. Programs expected to win more than 60% treat part of this as par.
- **Rivalries:** ±2 per rivalry game.
- **Against the peers:** the average score of the school's peers (power conferences, the rest of
  FBS, or FCS) is subtracted from every school's, so a bowl trip or rivalry win only counts when it
  beats what the peers had. Booster and fan asks work the same way: the peers' average ask reward is
  subtracted, so meeting more asks than the peers grows the fan base and meeting fewer lets it slip a
  little. Each group's fan support holds steady as a whole while every school moves with its results.

Fans remember three seasons (50%, 30%, 20%; missing years count as zero). The yearly change is
`memory × 0.15 + (tradition − support) × 0.08`. Recoveries below tradition are boosted by tradition
above 50. The change is capped at **±4** and support never drops below **tradition − 22** (about 70
for a blue blood, against ~52 for a low G5 program). National appeal follows at 40% of the change.
Market penetration and national appeal keep their separate, slow growth from TV exposure.

Money effects are measured from each school's starting fan support (`fans.base`), so a new
dynasty's economy is unchanged until results move the fans:

| Effect | Formula |
| --- | --- |
| Ticket demand | `+ shift / 250`, within ±0.15 (on top of the existing above-70 attendance boost) |
| Donations | `× (1 + shift × 0.006)`, 0.7–1.3 |
| Sponsorship offers (user and CPU) | `× (1 + shift × 0.005)`, 0.75–1.25 |
| TV viewers | through fan support and national appeal in `schoolDraw` |
| Collective money | `× fan support / 70`, 0.5–1.4 |

Within-season momentum (home win share in ticket demand) is unchanged. The School page has a
**Fan support** section with the five-season trend and reasons, a **School tree** section, and the
news reports fan support changes, and the first sellout and first poor crowd of
each season.

### Measured in `tests/school-tree-fans.test.cjs`

- One −40 season costs about 3 points; three in a row cost far more than one.
- Five −40 seasons at State of Pennsylvania drop support 12–20 points, ticket revenue 3–30% and donations
  5–20%. Three good seasons win back about half; five win back at least 85%. The cap is symmetric,
  so a long slump takes about as long to undo.
- Fifteen −40 seasons leave Alabama at its floor, still well above Akron.
