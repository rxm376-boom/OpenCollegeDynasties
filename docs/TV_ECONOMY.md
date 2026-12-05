# Television economy and conference governance

The TV economy uses a conference-wide annual rights pool. It is separate from stadium gate receipts. All monetary valuation coefficients and forecast grades are game assumptions, not reported university income or a forecast of actual media contracts.

## Audience inputs and source coverage

- All 138 campus coordinates are matched to Census 2024 metropolitan or micropolitan areas. Population comes from the Vintage 2024 CBSA estimates. These areas are a reach proxy; they are not Nielsen DMA boundaries, television households or counts of college-football fans.
- The baseline contains a partial sample of 206 known two-team, network-identified games from Sports Media Watch's 2024 regular-season charts, covering 116 schools. Missing networks, ambiguous/unparsed rows and unavailable audiences are excluded, not recorded as zero. Chart extraction uses Tesseract; these rounded reported samples are not a complete official school-season dataset.
- Reported per-school sample averages remain distinct from simulation estimates. A regularized log-audience model uses both teams and network exposure, anchored by strength-based priors. Team features each carry half the game's log audience; school regularization is 4 and network regularization is 0.8. This reduces opponent/window confounding and shrinks sparse schools toward their prior. It is not a causal estimate of school brand value.
- State of Ohio, Washington, Southern California and Coral Gables have rounded institutional starting alumni figures with source links. Other schools start with explicit enrollment-based alumni estimates (17 × enrollment). Alumni subsequently grow by a modeled 20% of enrollment annually. Institutions sometimes report system-wide or lower-bound totals; these are approximate starting anchors rather than a standardized alumni census. Geographic alumni migration is not yet separately modeled.
- Schools have editable A–F assessments for market reach, fan support, national appeal and growth potential. Population, alumni and the standard-window audience estimate are editable numeric inputs. Historical observed sample averages stay unchanged when game estimates are edited.

Refresh with the data refresh tools (kept with the real school data, outside the repository) (Python, NumPy and Tesseract). Raw downloads and OCR text are cached under `.sites-runtime/tv-research`; runtime clients never scrape data sources. The derived snapshot is `lib/dynasty/media-baseline.json`.

Sources:

- https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/metro/totals/cbsa-est2024-alldata.csv
- https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_cbsa_20m.zip
- https://www.sportsmediawatch.com/college-football-tv-ratings/2024-season/
- https://www.osu.edu/alumni/numbers
- https://www.washington.edu/parents/graduating-students/
- https://alumni.usc.edu/grad/
- https://go.online.miami.edu/LP_MAIA?cid=701PW00000v1eOXYAY

## Game audiences versus gates

A school's TV draw combines its adjusted audience baseline, fan support, national appeal, a limited amount of reachable local population, alumni support and current football quality. Both teams contribute to game interest. A same-market overlap discount prevents treating the entire local audience as independent support for each school. Rivalries and late-season stakes can raise interest. No direct travel-distance or state-border premium is applied to TV demand.

National prime/afternoon/noon slots are limited; western games can provide late national inventory. Other games receive cable or regional/streaming windows. Games competing in the same window compete for attention. A contract's reach changes exposure. Commissioner controls can edit future windows, with crowding still applying. Weekly advancement freezes deterministic simulated audiences, including manually selected football outcomes. Future picks do not alter pregame stakes.

Gate receipts still use stadium capacity, ticket prices, football quality, opponent appeal, fan support, pregame results, rivalries, same/border states and campus proximity. A nearby matchup can sell more tickets while a distant opponent attracts more TV viewers. Changing ticket prices or adding stadium seats does not directly increase TV audiences.

## Rights value and agreements

Standard home games belong to the host school's conference inventory, including nonconference games. A conference's market valuation aggregates forecast home-game audiences with a modest premium for marquee audiences and additional market diversity. Game forecasts are normalized for the current agreement's reach when estimating underlying package value. Power/non-power is not a fixed dollar multiplier in new valuations.

Offers include 3-, 5- and 7-year terms and national broadcast, cable/streaming and digital-first packages. Longer deals pay an upfront annual premium in exchange for reduced flexibility. Digital-first pays more with narrower reach; broadcast pays less with wider reach. Contract revenue remains one annual conference payment. Per-game TV dollars only allocate a school's distribution across its home games and are never added again to annual income.

New worlds negotiate CPU agreements immediately and give the managed conference a market-rate annual bridge while the user selects a deal. Old saves preserve existing per-school amounts multiplied by member count and preserve their expiry dates. If the managed conference reaches expiry without a chosen agreement, the next season uses a market-rate annual bridge rather than indefinitely retaining an obsolete price.

## Payout settings

Every conference can use equal, performance-based, audience-based or custom blended percentages. The three weights must total exactly 100%. Equal shares divide the pool by member count; audience and result components normalize each school's rolling contribution. Current plus up to four prior seasons smooth volatility. Unplayed current results use strength-based projections; completed results replace them. Performance includes schedule quality and playoff wins, without conference championship games.

Audience contribution comes from conference-controlled games. Two conference members share credit in proportion to their modeled draw; a non-member visitor does not receive a member distribution. Integer-dollar payouts sum exactly to the annual pool. Final distributions are frozen once, before seasonal school finances settle. Later rule edits cannot rewrite a settled season. Audience support grows gradually with sustained results, exposure and remaining growth potential, with bounded annual changes.

## Expansion and departures

A fixed-pool contract has no automatic extra payment for a new member. A value-adjustment clause recognizes an editable fraction (default 50%) of the added or lost package value. A new member may increase total rights value but still dilute incumbent distributions. Empty conferences have no paid rights inventory.

The move preview shows the moving school's contracted before/after payout, both conferences' pool changes, incumbent and remaining-member shares, and exit cost. Forecast payouts account for the destination's future exposure on unplayed games. A 10% exit fee is debited from the school and credited once to source conference reserves; reserves are separate from TV income. Commissioner alignment edits can override ordinary membership decisions and reconcile rights pools without pretending those edits are negotiated school moves.

Previews use the current fixture inventory as a planning assumption. The next generated schedule, results, audience growth and an expiring contract can change later projections. A projection is not a guaranteed payment.

## CPU behavior

Conference strategies, candidate shortlists, invitations and membership applications use the shared model described in `CONFERENCE_GOVERNANCE.md`. Candidate evaluations consider geography, rivalries, competitive fit, market overlap, audience/alumni reach and recruiting footprint. The destination protects each incumbent under its configurable dilution ceiling. Proactive invitations require a credible benefit to the school as well as the conference. CPU schools compare staying against five-year TV gain after exit costs, competitive opportunity and geography; user schools choose for themselves. Membership windows close before the next schedule and rights renewals. Commissioner alignment remains a separate override.

CPU conferences choose payout policies according to financial fragility and audience concentration, and compare agreement cash, exposure and renewal flexibility. High-upside conferences value shorter terms more. CPU OOC scheduling considers shared gate and TV value while limiting competitive mismatch; swaps preserve weekly slots, home/away counts, conference-game counts, unique matchup IDs and managed-school fixtures, and respect protected/locked fixtures. No LLM calls or future-result knowledge are used.

## Save and verification boundaries

Schema/engine 4 adds validated audience profiles, conference contracts, receipts and immutable seasonal payout snapshots. Versions 1–3 migrate without replacing rosters, offers, fixtures, picks or settled ledgers. Current receipts are not duplicated into every archived season; school financial totals remain archived. Device-specific Safari performance and full signed-in two-device acceptance remain external release gates in `PRODUCT_COMPLETION.md`.
