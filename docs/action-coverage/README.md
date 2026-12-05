# Proposed action coverage

Start with [REPORT.md](REPORT.md), then [basketball.md](basketball.md) or [football.md](football.md). This is the next analysis layer over the existing motion inventory, not a compacted asset set or an executable animation controller.

Each sport has a proposed requirements list, an action-coverage matrix, small candidate shortlists, supporting evidence and explicit gaps. The requirements list is a practical starting contract; it is not an exhaustive specification of every sport rule or gameplay behavior.

## Read the statuses correctly

- **candidate-pool:** At least one existing description names the physical motion, or bank/event metadata associates a clip with the action family. Every clip still needs gameplay suitability confirmation.
- **component-pool-only:** Relevant physical material exists, but it lacks enough evidence to assign the requested action. A fall is not automatically a tackle, and an arm swing is not automatically a throw. These examples are kept separate from action-supported shortlists.
- **no-matching-evidence:** The current descriptions and interpreted metadata do not produce a sufficient match. This does not establish that the action is absent from the assets.

None of these statuses mean gameplay-ready, complete action, successful outcome or visually approved. No new visual confirmation, rendering, source investigation, clip removal or runtime changes are part of this pass. Existing description confidence is preserved.

## Evidence and ranking

[rules.json](rules.json) contains the complete screening rules and ranking preferences. Their source is `scripts/animation-action-rules.mjs`.

Evidence tiers distinguish:

1. **description:** Existing words directly describe the requested physical motion. This is not a new visual review or a claim of the complete action's gameplay purpose.
2. **context:** Named event association or bank membership, sometimes combined with measured motion. For example, a dribble event plus root travel can identify traveling dribble-tagged material. It does not identify the exact ball-bounce time.
3. **component:** Motion ingredients without sufficient action association. They cannot populate the action-supported pool.

Only clips with compatible roles enter a requirement. Reference/rest-pose copies are excluded from these action candidates, but remain in the asset collection. Constant authored stances and hand poses are permitted where appropriate. Bench/celebration/coach banks are kept out of core on-court player pools and remain available under secondary requirements.

Exact duplicates are grouped **after** matching every alias. A duplicate's different description or event tags therefore remain usable. The best-evidenced matching alias is recorded for each action; metadata from different aliases is not merged into an invented clip. Events are never transferred to a different copy as if they were identical.

Family shortlists have at most five examples; supported observed-variant shortlists have at most three. These are sampling limits for review, not a target library size or a recommendation to remove other candidates. The full matched pools remain in the JSON.

Ranking uses evidence tier first, then the documented action-specific preferences and matching context rules. Within that priority, selection samples additional measured travel, duration, lateral movement, arm elevation, description-stage hints and compatible rigs. Repeated conservative similarity neighborhoods are deprioritized when alternatives exist. Preferences favor plain running/walking descriptions and plausible upright starting material for initial passing/shooting review, while retaining other matches in the full pool. No probability of correctness or visual quality score is assigned.

## Variants and sequence stages

Measured root travel is divided at 0.15m for limited-travel versus traveling clips. This does not establish whether a whole gameplay action is stationary or moving. Lateral motion is measured relative to the initial shoulder frame when heading is reliable. It does not establish defensive purpose or a partner's position. Turn bands and hand attachment rigs are likewise observations.

Arm-elevation profiles use each hand's above-head sample fraction independently. A `both` profile means both hands exceed that threshold during the clip; it does not establish simultaneous two-hand contact.

Description-stage hints such as takeoff, airborne, landing, ground/seated or pose are literal cues from the existing text. They do not locate exact phase boundaries or establish a complete sequence. A bank can contain possible preparation, execution and recovery ingredients.

Action handedness, actual ball-contact height, takeoff/striking foot, one/two-handed finish and partner contact direction remain **unconfirmed** where the available evidence cannot bind those facts to the requested action. Generic left/right hand tags, elevated arms and foot motion do not establish them. No mirroring or automatic left/right interchange is proposed.

## Query a requirement

```sh
# Read a small evidence-backed action pool.
node scripts/query-motion-inventory.mjs --sport basketball --action dribble.traveling --unique --limit 10

# Passing-bank action candidates with little measured root travel.
node scripts/query-motion-inventory.mjs --sport basketball --action pass.general --max-travel 0.15 --limit 10

# A gap remains empty in the supported pool.
node scripts/query-motion-inventory.mjs --sport football --action throw.general --limit 10

# Inspect its physical components separately.
node scripts/query-motion-inventory.mjs --sport football --action throw.general --components --limit 10
```

`--action` selects the requirement's best-evidenced aliases, already unique by exact motion. `--unique` therefore preserves these action-specific aliases rather than reverting to the first global motion representative. `--components` requires `--action` and selects only its separate component pool. Other existing inventory filters can be combined.

The query tool filters the full pools. The report's ranked shortlists and per-variant explanations are stored in the sport JSON files. Reports link candidates using stable keys, files and clip names, so no GLB renaming is required.

## Reproduce and check

```sh
node scripts/build-action-coverage.mjs
node scripts/check-action-coverage.mjs
git diff --quiet HEAD -- public/assets/players docs/animation-inventory
```

The checker validates candidate references, compatible roles, exact-group uniqueness, preserved names/confidence, evidence traces, tier separation and the treatment of unconfirmed variants. It does not validate visual appearance or gameplay suitability. The final diff command checks that runtime assets and input inventory were not changed during this pass.

The next confirmation work can use these small, traceable lists. Until then, the files are proposals and evidence summaries, with no runtime selection or removal decisions.
