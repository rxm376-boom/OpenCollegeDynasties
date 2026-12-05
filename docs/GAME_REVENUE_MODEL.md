# Game revenue model

The economy is a game model, not a prediction of actual university receipts. All dollar coefficients below are simulation assumptions. The existing school reference data remain separately attributed.

## Gate and matchday income

For each scheduled home game:

- Demand = 0.18 + home fan support / 1600 + home football strength / 220 + opponent appeal / 600 + pregame win percentage × 0.10 + local interest + competition interest + rivalry premium − price penalty.
- Local interest is the maximum of an in-state bonus (0.045), border-state bonus (0.025), or a campus-distance bonus up to 0.045 tapering to zero at 650 miles. Using the maximum avoids stacking three bonuses for the same local fan base.
- Competition interest: same-conference +0.025; otherwise power vs power +0.045, mixed power +0.005, non-power vs non-power −0.015. A strong non-power opponent can still attract fans through its actual appeal and football quality.
- A curated or user-created rivalry adds 0.09. Rivalry identity survives conference realignment. It does not force the scheduling engine to add the game; protected scheduling remains a separate constraint.
- Prices above $55 reduce demand by 0.0055 per extra dollar. Demand is capped between 15% and 100%; attendance cannot exceed stadium capacity.
- Ticket receipts = rounded attendance × ticket price. Concessions and parking = $12 per attendee. These flow to the home school; away games do not grant a second gate receipt. Game guarantees, neutral-site contracts and individual broadcast-rights sales are not modeled.

Pregame results include only earlier weeks. Gate attendance, capacity and the effective ticket price are locked when the game’s week is advanced. Cash settles once after the playoff. Changing the default ticket price affects future gates. Individual upcoming home games can have their own prices.

## Television

The conference-wide contract pool, distributions, audience model, expansion clauses and CPU behavior are defined in `TV_ECONOMY.md`. Per-game TV allocations divide a school's annual conference distribution across its home games by simulated audience; they do not create extra money. Gates and TV use separate demand logic.

## Rivalries and geography

The initial set is a curated set of traditional rivalries rather than every modern protected scheduling pair. Official examples include Hudson Military Academy–Chesapeake Naval Academy (https://armynavygame.com/the-rivalry), the SEC’s traditional nonconference pairings (https://www.secsports.com/championships/2026-2029-sec-football-opponents-reveal), and Big Ten protected pairings (https://nusports.com/news/2023/10/05/big-ten-conference-unveils-football-opponents-for-next-five-seasons). Users can add/remove their school’s rivalries in School → Game revenue & rivalries. Land and river state boundaries count; corner-only contacts do not. Campus coordinates use the existing school reference dataset. Recruit hometown coordinates use https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2024.html, with explicit state-coordinate fallbacks.

## Storage

Current-season gate receipts are stored in the save and validated. Season archives retain fixtures/results and school financial totals; detailed gate receipts are not duplicated into every archived season, keeping long-running saves bounded.
