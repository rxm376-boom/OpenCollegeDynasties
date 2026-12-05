# Motion labels

This catalog adds human-readable descriptions to the existing animation IDs.
It covers football player motions, hands and staff, plus basketball player motions
and staff suitability. Appearance, facial shape controls, hair and other editor
selections are outside this labeling pass.

Start with `index.json`. Each dataset contains stable library/clip keys and a
description of visible physical motion. Basketball keys also identify the render
rig. The original animation names, file paths and motion content remain available.
Sport catalogs link these datasets and include a `motionLabel` on each clip entry.

## Interpretation

- `name` describes the observed movement. A reach is not automatically a catch,
  interception, block or successful action.
- `category` and `tags` support searching for motion candidates.
- `verified` means the visible description was reviewed, or inherited from a
  proven identical visible motion. It does not certify a gameplay outcome.
- `provisional` preserves remaining interpretation or cross-rig uncertainty.
- `unresolved` explicitly records insufficient evidence.
- `canonical` links matching motions or actor-compatible copies. Gameplay events
  and actor suitability are not inferred from an exact visual-motion match.
- `staffSuitability` is separate from motion identity. A gesture's appearance
  alone does not establish a particular penalty or officiating command.

Several entries are static poses or short transition ingredients. Their recorded
bank categories do not establish that they are complete shooting, catching or
other gameplay actions. No animation is removed based on its label or looping flag.

## Using a label

Look up a clip by sport, library, clip name and compatible rig; a clip name alone
can recur in multiple libraries. Load `entry.file` with standard `GLTFLoader`, then
select `loaded.animations.find(clip => clip.name === entry.clip)`. `entry.motionLabel`
is display/search metadata, not an alternate animation name or executable behavior.

Gameplay still chooses the appropriate motion, transitions, timing and outcomes.
Possession, release/catch decisions, collisions and penalty enforcement require
their own validated implementation. This catalog does not establish those systems.

## Evidence

`evidence-index.json` maps storyboard IDs to clip IDs, sample times and entries in
the separate `motion-label-review-evidence.zip` reference archive. Storyboards show
six samples from two camera directions, using neutral materials. Hand motions use
their animation skeleton rather than an incompatible body mesh.

Some basketball storyboards were reviewed before coordinate normalization with an
explicit alternate-axis preview. The corrected exports reproduce those views in
ordinary Y-up playback. Independent world-transform, skinned-vertex and attachment
checks are recorded in the package's `verification.json`. Historical evidence
records retain the preview convention; current playback requires no extra rotation.

Visible descriptions remain deliberately conservative where partner motion, ball
state or original gameplay context is unavailable.
