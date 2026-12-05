# Conference membership and strategy

The game treats a conference and its schools as separate decision makers. Conferences choose candidates that fit their strategy and protect member economics. Schools compare destination value against staying. Commissioner alignment remains a deliberate override.

## Delivery plan

1. **Implemented:** persist conference strategy, target size, annual entry limit and allowed dilution; derive starting strategies from the actual alignment.
2. **Implemented:** evaluate competition, rivalries, state borders, campus geography, new markets, audience/alumni reach and recruiting footprint. Rank a shortlist against other candidates; show grades and plain-language reasoning rather than internal points.
3. **Implemented:** open one membership window at offseason review. Issue expiring invitations, allow applications, return a recorded approval or rejection, and support acceptance/decline. Recheck all live terms at acceptance.
4. **Implemented:** give CPU conferences the same candidate evaluation and CPU schools their own financial, competitive and geographic decision. Resolve competing offers deterministically with bounded movement, cooldowns, source-size protection and one destination per school.
5. **Implemented:** integrate a membership hub into World → Conferences, surface invitations in Home decisions, preserve detailed TV move previews, and expose commissioner strategy settings in the hub and starting-alignment conference settings.
6. **Implemented:** preserve save/import/checkpoint compatibility and settled receipts; test invitation/application lifecycle, CPU decisions, stale offers, money conservation and multi-year behavior; publish and sync source.

## Rules

Strategies are balanced, regional, national reach, competitive, or stability. Defaults follow the configured membership, not conference branding. Target size is an ambition, not a forced expansion. Conferences take at most two entries per window by default, may have at most 24 schools, and do not voluntarily leave a source with fewer than six members. There are no independents: every school plays in a conference, and a removed member moves to the best-fitting conference of its own division with room (an FBS program never drops to the FCS). All voluntary movers have a three-year membership cooldown. Commissioner edits bypass competitive restrictions.

A deterministic strategic shortlist is ranked using existing school data. An economic pre-screen excludes implausible pursuits, followed by up to eight detailed assessments; proactive invitations require a credible school-side benefit as well as conference interest. Applications remain possible outside that shortlist. Fit combines geography, rivalries, competitive strength, incremental market reach and recruiting footprint; weighting follows conference strategy. Finalists must pass the actual TV contract's expansion clause and incumbent payout tolerance. National strategies can tolerate a modest explicitly configured temporary dilution; no extra money is created. School affordability is independent of conference interest.

A conference normally pursues expansion below its desired size or near a rights renewal. Exceptional candidates can prompt an opportunity outside that cycle. Stability conferences only rebuild below target. Applications receive an immediate conference decision during review; they compete with the same shortlist and limited entry capacity as unsolicited targets. An approval reserves no guaranteed price or seat. Invitations expire when review ends; live terms and eligibility are checked again on acceptance. Declines and rejections are retained and cannot be rerolled within the same window.

CPU schools choose among offers and staying using five-year net TV gain after the exit fee, competitive opportunity, geography, and persistent program strategy. The user always controls accepting their own invitation. CPU moves resolve on leaving review, before next-season TV renewal and schedule generation. No regular-season surprise moves occur. Geography and competitive opportunity are preference utilities; the travel penalty used in that comparison is not a separate booked expense.

Exit fees are charged once to the moving school and credited once to its former conference. Existing TV contract duration and partner remain in force. Settled TV payouts, games and picks stay unchanged. New membership is used by the next schedule. Valuations use the current home-game inventory as a forecast; a new schedule or renewal can change revenue.

## Scope and evidence

These are transparent game rules, not claims about NCAA bylaws or actual university votes. Invitations and application responses are deterministic; there is no stochastic approval reroll or hidden negotiation. No broadcaster renegotiation is invented on entry. Formal voting blocs, coalition/package invitations and negotiated exit-fee discounts are outside this delivery.

## Acceptance evidence

- Focused conference, TV economics and save API checks cover deterministic agendas, geographic/rivalry/market/recruiting factors, two-sided interest, applications, approvals/rejections, declines, expiry, stale offers, dilution changes, affordability, exit-fee conservation, cooldowns, source floors, commissioner overrides, migration and next-season fixtures.
- A three-season active-management career with seed `conference-governance-v32` passed roster size/position coverage, unique player identity, eligibility, funded obligations and save-size invariants. All 138 schools remained solvent in this run; snapshots grew from 6.6 MB to 8.7 MB. This is a regression sample, not a claim of complete strategic balance. Raw report: `balance/conference-career.json`.
- Real browser flow: imported a disposable offseason save; Home opened the invitation hub; Upstate Carolina applied to the SEC and received a dilution-based rejection; Upstate Carolina accepted a NAC invitation after a full financial preview. School funds fell from $22.3M to $18.6M, conference membership updated, and the accepted move remained visible. Commissioner strategy changed from balanced to regional and persisted across navigation/reload.
- Screenshot: `screenshots/conference-evaluation-v32.jpg`.
- Device-specific Safari performance and signed-in cross-device conflict handling remain existing product-level verification limits. No new claims are made about those gates.
