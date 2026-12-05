# Motion inventory method

Read [REPORT.md](REPORT.md), then the football or basketball report. These reports inventory the existing asset package. They do not prescribe a smaller library.

## Scope and evidence

The inventory includes 6,986 skeletal clip exports across 4,424 football and 2,562 basketball clips. It uses descriptions, bank membership, GLB metadata, and computed skeletal motion for each export. All existing clips are retained. The seven authored basketball referee motions have a separate [visual and fitting review](../gameplay-motion-library/basketball-staff-fit-review.json).

Appearance controls and modular part selections were not relabeled. Model and texture resource counts describe the existing package.

## Measurements

Animation tracks are evaluated at 60 samples per second, with both endpoints included. For a non-integral sample count, samples divide the duration equally and the sampling interval is at most 1/60 second. Interpolation uses Three.js keyframe interpolants. Input key timestamps and declared duration are retained separately; any held tail follows normal playback.

Body measurements use the matching default high-detail model hierarchy, including its existing parent transforms and scale. This matters for basketball's 0.3048 model scale and football's additional parent transform. Hand attachments use their own skeletons. A separate check compares computed world landmarks against `AnimationMixer` at four timestamps for one clip in every library. Synthetic checks cover scaled parent transforms, translation and quaternion interpolation.

Basketball staff measurements use the default coach hierarchy, recorded explicitly in each clip's `measurementModel`. They do not measure every staff model variant. Report numbers are rounded to six decimals; verification reconstructs the precise sample times from the asset catalog.

Distances are metres and speeds are metres/second after the existing hierarchy's transforms. They describe the supplied default models, not every possible body customization.

Each clip records:

- File, stable clip/library/rig keys and the existing description, category, tags and confidence.
- Duration, last keyed time, nominal rate, loop flag and event names/codes/times. Missing values remain missing.
- Ball-grip and attachment metadata where supplied.
- Track paths, interpolation, key counts and any targets absent from the measurement rig.
- Horizontal root travel, net movement in the initial body frame, mean speed and peak sampled speed.
- Pelvis height range and measured heading change.
- Head, shoulder, elbow, hand, knee, foot and ball-grip position ranges where those landmarks exist.
- Hand height relative to the pelvis, hand separation and the proportion of samples with a hand above the head.
- Low-foot-height/low-world-speed windows.
- Start/end landmark poses, endpoint position/orientation differences and nine root-trajectory samples.
- Exact motion group and up to three conservative similar-motion candidates.

Heading comes from the anatomical shoulder line projected onto the horizontal plane. Initial reliability and the proportion of reliable samples are recorded. Body similarity screening excludes unreliable initial headings or coverage below 80%. Anatomical right is +X; right crossed with up defines +Z. An unavailable heading falls back to zero for descriptive coordinates, with reliability retained explicitly.

Football travel is measured at its motion node; basketball travel at its hip root. Pelvis bobbing is reported separately where possible. Foot windows use each foot's minimum height within that clip plus a 4cm tolerance and a 0.35m/s world-speed threshold. They are **not confirmed ground contacts**: no court/field collision, applied character movement or ball simulation is evaluated.

A close-endpoint signal requires pose RMS below 4cm and maximum selected-joint orientation difference below 12 degrees, excluding constant clips. It is a screening cue, not confirmation of seamless looping or a valid transition.

## Constant poses and exact duplicates

`constantSkeletalTracks` checks every skeletal translation, rotation and scale track against its first value, with component tolerance 1e-7. Quaternions are normalized and opposite signs are treated as the same orientation. A constant clip can be a useful authored stance, grip or transition ingredient. Constant does not mean unused, corrupt or removable.

Exact grouping compares the exported skeletal rest hierarchy and complete TRS key data, including timestamps, interpolation and scale. It does not compare gameplay meaning. Events and other metadata remain available on every record. Groups are specific to compatible rigs; coach/referee or player/staff availability is not collapsed into a single export. The first encountered exact member is a lookup representative, not a preferred quality selection.

## Similar-motion screening

Only exact representatives are compared, within compatible rigs. No mirroring, retargeting or left/right substitution is performed. Nine equally spaced normalized-time samples describe root-relative landmark positions, joint orientations and root trajectory. The initial anatomical heading aligns clips while preserving their subsequent turns and left/right anatomy.

Candidate thresholds are deliberately conservative:

| Measure                               | Maximum    |
| ------------------------------------- | ---------- |
| Duration ratio                        | 1.25       |
| Difference in heading change          | 15 degrees |
| Difference in horizontal path length  | 0.25m      |
| Root-trajectory RMS                   | 0.10m      |
| Average landmark-position RMS         | 0.06m      |
| Individual landmark RMS               | 0.12m      |
| Selected-joint orientation difference | 25 degrees |

These thresholds define a numerical screen, not a validated redundancy test. Similarity groups are representative-centered: every member passes against the representative. Transitive chains are not treated as equivalent groups, and two non-representative members are not promised to pass against each other. The representative is chosen for its neighborhood coverage, not gameplay quality.

Sparse comparison samples can miss brief details. Similarity does not establish compatible ball timing, foot plants, transitions, partner alignment or interchangeable gameplay use. It can miss useful stylistic families, especially with different timing or fragment boundaries. A low number of groups does not show that all other motions are needed.

## Query without reading thousands of records

The detailed sport JSON files are compact machine-readable data. Use the query helper to produce small candidate lists. `--unique` selects one record per exact motion group, preserving compatible rigs. Filters can be combined.

```sh
# Distinct player clips carrying dribble-related event names.
node scripts/query-motion-inventory.mjs --sport basketball --role player --event Dribble --unique --limit 10

# Distinct shooting-bank candidates with limited court travel.
node scripts/query-motion-inventory.mjs --sport basketball --role player --library shooting --max-travel 0.3 --unique --limit 10

# Football locomotion descriptions with mean travel speed at least 2m/s.
node scripts/query-motion-inventory.mjs --sport football --role player --category locomotion --min-speed 2 --unique --limit 10

# Constant basketball skeletal poses, grouped exactly.
node scripts/query-motion-inventory.mjs --sport basketball --role player --constant --unique --limit 10

# Inspect a numerical similarity neighborhood.
node scripts/query-motion-inventory.mjs --sport football --similar-group similar-0001 --limit 10

# Inspect the complete record for a stable key or clip-name substring.
node scripts/query-motion-inventory.mjs --sport basketball --clip 3ywbRY --detail --limit 1
```

Additional filters: `--name`, `--category`, `--role`, `--library`, `--signal`, `--moving` (nonconstant skeletal tracks), `--min-duration`, `--max-duration`, `--min-speed`, `--max-speed`, `--min-travel`, `--max-travel`. Sort with `--sort duration|speed|travel|closure`, optionally `--descending`. Results retain their evidence basis; a metadata or measurement cue is not an action suitability claim.

## Reproduce

Install the repository's existing dependencies, then run:

```sh
node scripts/asset-motion-inventory.mjs --self-test
node scripts/asset-motion-inventory.mjs
node scripts/check-motion-inventory.mjs
node scripts/summarize-motion-inventory.mjs
git diff --quiet HEAD -- public/assets/players
```

For a small measurement sample, use `--sport basketball --limit 5 --out /tmp/motion-inventory-sample`. This writes a separate partial inventory, not a compacted asset collection. Full analysis writes only under `docs/animation-inventory`; no renderer or browser is launched. Query and report scripts read existing inventory data. Asset loaders, catalogs, GLBs, textures and platform behavior remain unchanged.
