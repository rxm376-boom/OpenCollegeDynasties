# Management balance evidence — October 27, 2026

92 simulated seasons across five distinct seeded careers, including paired before/after runs for two management policies. All completed with roster, identity, eligibility, future-budget, turnover and save-size invariants passing. These are deterministic experiments, not a claim of exhaustive statistical realism or human enjoyment.

## Long career stress runs

Recruiting delegation only: the managed school does not renew staff or actively invest. These runs exposed the weak delegation policy; they are retained as pre-correction evidence, not labeled as the final management experience.

| School | Seed | Years | Unique champions | Peak school funds | Largest save |
| --- | --- | ---: | ---: | ---: | ---: |
| Coral Gables | management-coastal | 20 | 17 | $294,286,597 | 12.58 MB |
| Akron | management-value | 20 | 18 | $286,060,952 | 12.58 MB |
| State of Ohio | management-power | 20 | 17 | $327,798,823 | 12.58 MB |

## Matched active management experiments

The active policy renews affordable staff, signs sponsorships, sets a sustainable player allocation and invests in training with reserves. Seeds and management policy are held constant within each comparison. The corrected staff target attainable prospects using the same imperfect bid estimates shown to the user, individual school fit and a bounded aggregate offer plan.

| School | Average wins before | Average wins after | Final power before / after | Final funds before / after |
| --- | ---: | ---: | --- | --- |
| Coral Gables | 5.62 | 8.62 | 67 / 80 | $175,147,931 / $128,498,609 |
| Akron | 3.25 | 6.12 | 59 / 68 | $38,758,670 / $30,928,719 |

All four eight-season experiments passed their invariants. Corrected targets improved roster competitiveness while spending more money, rather than preserving funds with missed offers and walk-ons. The old billion-dollar cash trajectory was not reproduced in these samples.

## Acceptance and limits

- Rosters remain 70–85 for CPU and delegated schools with every position covered; unique identities, four playing seasons within five college years, nonnegative reserved player budgets and original-roster turnover are asserted.
- Historical recruiting state/tier distributions remain covered by the pinned calibration regression. No new real-person data is introduced.
- Existing obligations remain payable. Negative school funds incur financing costs; targeted tests show new offers are restricted by sustainable income, closing the indefinite-debt loophole.
- Championship diversity is high in these samples. This remains a tuning consideration; broad dominance/rebuilding realism and subjective strategic engagement are not certified from these runs.
- The active policy is a reproducible automated management strategy, not a substitute for hands-on human playtesting. Physical iPhone/Safari and authenticated cross-device gates remain separate.

## Long-run talent balance — October 28, 2026

Before this change, opening rosters were built from the school grade alone and sat far above what recruiting could sustain. Elite prospects chose mostly on money and geography, so they scattered across about 80 power programs. Over four play-by-play seasons the spread of team strength fell from 9.2 to 4.6 (standard deviation), the strongest team fell from 96.9 to 83.2, and the top classes were close to random.

The fix has five parts:

- Opening rosters draw each player's entry tier from his school's historical recruiting mix, place him within the tier by program strength, and develop him for the seasons already played (see `docs/RECRUITING_MODEL.md`).
- A prospect's rating within his tier now predicts his ability.
- Program prestige is a personal recruiting factor, weighted more heavily by elite prospects.
- Development depends more on staff and facilities: about four points a year at elite programs and about one at weak ones, before individual variation.
- Prospects left without an affordable NIL deal take scholarship-only places on national signing day instead of disappearing. Before, about a quarter of blue-chip prospects went unsigned once collectives ran dry.

Measured over seven seeded careers of four to eight seasons (grade and play-by-play modes):

| Measure | Before | After |
| --- | --- | --- |
| Strength spread, season 1 → season 4 | 9.2 → 4.6 | 5.4 → 5.2 (steady through season 8) |
| Opening top-15 still top-15 after four seasons | 6 | 9–10 |
| Blue-chip prospects signed per class | about 270 after season 1 | 350–400 |
| Share of blue-chips signed by the top 10 classes | 0.35–0.49, top classes near random | 0.45–0.57, led by Alabama, South Bend, Texas, Georgia and Oregon |
| Champion's preseason strength rank | often outside the top 20 | usually top 5 |

Mean strength settles about two to three points below the opening level over the first three seasons, then holds. Upsets, where the weaker roster wins, run at about one game in three. That is a little high against real college football and is the main remaining tuning target.

`tests/long-run-balance.test.cjs` plays three full seasons with the default engine and fails if the spread, mean, upset rate, blue-chip signings, blue-chip concentration or elite-program persistence leave their ranges.

## Reproduction

Compile the engine with `node --test tests/management-depth.test.cjs`, then run:

```sh
node scripts/management-balance.cjs "Coral Gables" management-coastal-active 8 .sites-runtime/miami.json active
node scripts/management-balance.cjs "Akron" management-value-active 8 .sites-runtime/akron.json active
node scripts/management-balance.cjs "State of Ohio" management-power 20 .sites-runtime/ohio.json
```

Raw records are in `docs/balance/`. Final code includes the debt guard, corrected delegation, equivalent memoization and clearer ledger labels; the retained stress records document the iteration leading to the final policy.

## Additional CPU screening

After these calibration runs, elite CPU targeting gained a financial/fit/competition screen and withdrawal of obsolete targets. Focused tests cover remote non-power rejection, credible non-power bids and funded contracts. The retained long-run results precede that extra screen; no claim is made that all 92 seasons were rerun after it.
