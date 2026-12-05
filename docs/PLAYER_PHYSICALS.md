# Position, recruiting tier and college-age physical profiles

Height and weight are modeled jointly by **position × original recruiting stars × time in college**. Players and recruits have labeled height, weight, hometown, recruiting pedigree and position. College players also show college year and eligibility. Size appears on planning cards, roster tables, school roster tables and recruiting cards.

## Source population and matching

The anonymous calibration contains 9,667 usable 2025 college measurements, with 5,232 conservatively linked to rated 2022–2025 recruiting records (263 two-star, 4,292 three-star, 585 four-star, 92 five-star). These are not equally sized samples. The national roster extraction covers 137 schools in the game universe, with incomplete measurement coverage; Louisiana is absent. Missing measurements, unknown ages, long snappers, and generic DB entries that cannot be classified as CB/S are excluded. Missing recruiting ratings are never relabeled as two-star.

The roster/bio source is the school-published 2025–26 NCAA roster compilation maintained by Dharit13. Its commit-pinned URLs and content hashes are recorded in `player-physicals.json`, along with original school roster URLs. Ratings come from the project's pinned SportsDataverse / 247Sports Composite 2022–2025 snapshots. Matching requires a normalized full name, the same home state and one unambiguous recruit identity; ambiguous or unmatched players cannot train a star-specific cell. A rating is the **original recruiting rating**, including for transfers, not a reassessed portal rating. The source population and imperfect matching limit representativeness.

For matched players, college age comes from recruiting class year. Incoming-size observations require a new-class player also listed as a freshman. These are newly enrolled college measurements, a proxy rather than actual measured high-school recruit sizes. Mature-roster measurements are not presented as high-school measurements.

## Distribution model

Measurements remain paired to preserve within-position height/weight correlation and observed body-type mixtures. Sampling favors the requested recruiting tier and college age. Sparse groups partly pool nearby tiers; tier-specific mean shifts are estimated from observed data with shrinkage. Five-star groups are particularly sparse, and specialists often have no five-star sample. The interface exposes cell counts and pooling instead of claiming equally certain calibration. Ranges overlap; neither height nor weight increases automatically with each star. The position comparison reports modeled 10th–90th percentile ranges for that entry tier and age, not eligibility bounds.

Initial fictional rosters sample each school's historical **position-specific recruiting-tier mix**, falling back to the national mix for that position when school coverage is empty. They do not use the same national tier mix, guess stars from current body size, or infer original stars from developed current ability. Players signed in the simulation retain their actual generated entry stars.

Weight development uses a bounded, saturating cohort-derived maturation curve, estimated within recruiting-tier and source-position-family strata and partially pooled for sparse tiers. This is a game model fitted to cross-sectional college cohorts, not observed longitudinal gains or a causal estimate of strength-program effects. Height stays fixed. Original stars remain fixed while current ability develops independently; a successful former three-star is not relabeled a five-star. Build does not add a separate ability bonus. No speed, strength, wingspan or athletic tests are invented.

## Lifecycle and compatibility

The version marker upgrades the prior position-only dimensions once. Player identity, entry tier and build persist through enrollment, redshirts, development and transfers. Weight advances once with college age, even if a save is repeatedly migrated; portal snapshots synchronize to the same roster player. New walk-ons and CPU depth additions receive measurements before validation. Initial legacy rosters without entry stars receive a deterministic fictional pedigree drawn from their school's historical mix. Names, ratings, contracts, offers and results are retained.

Optional fields allow earlier saves to load; malformed supplied measurements, age, growth and role fields are rejected. Rebuild with the data refresh tools (kept with the real school data, outside the repository) after the project's recruiting source cache exists. Raw third-party identities remain in ignored caches; the deployed snapshot contains anonymous measurements and source metadata only.
