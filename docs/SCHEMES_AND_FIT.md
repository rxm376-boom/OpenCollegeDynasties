# Shared schemes, personnel fit and practice

Implementation: `lib/dynasty/schemes.ts`; Team → Game plan & practice; `components/dynasty/game-plan.tsx`. This module provides the same team systems and player-role evaluation to the match engine and recruiting.

## Stored settings

Every school receives a deterministic modeled coach offensive/defensive background and an initial plan: balanced/pro, spread, air raid, power or option offense; even, odd or nickel defense. This is a fictional coaching identity, not a claim about actual school schemes. Coach changes update the teaching background without erasing previously learned systems.

Team settings include run tendency, tempo, fourth-down aggression, pressure tendency, coverage preference, rotation and balanced/offensive/defensive practice. Depth preferences are ordered eligible IDs by position. Inactive/redshirt/departed IDs are pruned during initialization. User edits cannot rewrite familiarity, coach background or the practice clock.

Familiarity is retained separately for each system. A change therefore uses existing knowledge of the newly chosen system; returning to a learned system does not incur a fabricated reset. Defaults use 75% for the coach's familiar systems and a seeded 35–49% for others. Familiarity advances once per calendar week, with a coaching/development teaching rate and a 98% cap. These percentages and learning rates are designed game assumptions; they are not empirically measured mastery probabilities.

## Role fit

Fit uses the existing position-specific skill identity and current role's weighting. It compares relative skill balance within a player, distinguishing a mobile quarterback from an accurate progression passer at equal overall ability. Small bounded build adjustments inform roles such as downhill RB, power OL and odd-front DL. Recruiting stars do not add a role-fit bonus. Placekicker and punter fit is shared across systems.

Role fit is 30–96 on the displayed grade scale; the evaluation is a designed suitability index, not an exact chance of successful execution. Returned explanations name the emphasized skill and any small build adjustment. Familiarity and coach alignment are separate from role fit and raw ability, allowing the resolver to use each explicitly.

## Recruiting and development

Recruiting adds the transparent `scheme` row at 10% of the prospect's **non-compensation** preference weight. Existing non-money factors are scaled by 0.9; compensation weight is preserved. All weights still sum to one, and the same signing score evaluates user and CPU bids. Financial, roster and eligibility constraints remain authoritative. CPU target valuation can additionally use the same bounded role-fit score without altering public stars or national class rankings.

Balanced practice leaves development inputs unchanged. Offensive/defensive emphasis provides a 1.08 multiplier to that side's annual development input and 0.92 to the other; specialists retain 1.0. The existing potential ceiling and random growth variation remain in force. Practice changes do not immediately alter athletic ability. Within weekly familiarity learning, the emphasis teaches one side at 1.45 and the other at 0.55 relative to balanced. These are declared tradeoff assumptions.

## Validation

Seven focused checks in `tests/schemes.test.cjs` cover deterministic all-school initialization, pure fit reads, retained knowledge across switches without instant ability changes, once-per-week practice and bounded tradeoffs, contrasting equal-ability quarterbacks, normalized recruiting weights, eligible depth ordering/pruning and malformed import/coach-change behavior. The engine's scenario and calibration checks must additionally establish the resulting impact on actual play outcomes. Expert football playtesting remains necessary to evaluate whether the decisions feel convincing.
