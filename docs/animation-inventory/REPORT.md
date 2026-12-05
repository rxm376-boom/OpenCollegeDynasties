# Character asset and motion inventory

This is an inventory of the current package using existing descriptions, stored metadata and numerical measurements. It adds no new visual confirmation and makes no selection or removal decisions.

## Asset resources

| Sport      | Model GLBs | Animation GLBs | Unique PNG files | Sport directory MiB |
| ---------- | ---------- | -------------- | ---------------- | ------------------- |
| football   | 28         | 74             | 744              | 139.272             |
| basketball | 34         | 45             | 979              | 167.827             |

Model counts include the retained modular player/hair/staff resources. Texture counts cover the selected sport directory. File size includes its metadata; these are package resources, not simultaneously rendered characters. No appearance controls were relabeled.

## Animation coverage

| Sport      | Role    | Exports | Exact motion groups | Duplicate exports | Constant skeletal tracks | Median duration (s) |
| ---------- | ------- | ------- | ------------------- | ----------------- | ------------------------ | ------------------- |
| football   | player  | 4120    | 2996                | 1124              | 34                       | 1.2                 |
| football   | hands   | 50      | 20                  | 30                | 32                       | 0.133333            |
| football   | referee | 127     | 115                 | 12                | 0                        | 3                   |
| football   | coach   | 127     | 115                 | 12                | 0                        | 3                   |
| basketball | player  | 2164    | 1961                | 203               | 194                      | 0.566667            |
| basketball | staff   | 398     | 353                 | 45                | 48                       | 1.1                 |

Exact-group counts are specific to compatible rigs and do not count authored gameplay actions. Duplicates, constant poses, short clips and similar-motion groups overlap; they cannot be added together as potential cuts.

## Findings

- Football player exports contain 1,124 exact duplicates: 4,120 exports represent 2,996 exact motion payloads.
- Basketball player exports contain 203 exact duplicates: 2,164 exports represent 1,961 exact motion payloads.
- The 188 repeated basketball player rest-pose exports are one exact group, already accounted for in the duplicate count. Other constant poses may be useful authored stances.
- Basketball named event tags narrow action candidates, but all event times in these exports are absent.
- Football has timed numeric event codes, stored loop flags, and measured ball-grip markers; the event code meanings remain unassigned here.
- Conservative similarity groups are additional investigation candidates, not a proposed compact set. Their low count does not establish that the remaining motions are all necessary.
- No asset or animation was removed or modified.

## Read and query

- [Football report](football.md) and [basketball report](basketball.md): libraries, categories, distributions, metadata cues and duplicate examples.
- [Summary JSON](summary.json): aggregate measurements and coverage.
- `football.json` and `basketball.json`: complete per-clip data, exact groups and similar-motion groups. These machine-readable files use compact JSON to reduce size; query them rather than loading the entire collection into an LLM prompt.
- [Method and query instructions](README.md).

## Verification

The inventory covers 6986 exports and 600832 sampled poses. All track targets bind to their measurement rigs. Standard GLTFLoader/AnimationMixer checks cover one clip from each of 49 libraries; the maximum world-position discrepancy after report rounding is 8.135e-7 metres. No new visual review was performed.

See [verification.json](verification.json) for the coverage and playback cases.
