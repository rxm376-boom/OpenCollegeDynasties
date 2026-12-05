# Basketball motion inventory

No new visual confirmation, action assignment, clip removal or asset changes are part of this inventory. Existing descriptions retain their prior confidence.

## Library coverage

| Library           | Role   | Exports | Exact groups represented | Constant tracks | Median seconds | Median travel m/s | Existing bank summary |
| ----------------- | ------ | ------- | ------------------------ | --------------- | -------------- | ----------------- | --------------------- |
| bench             | player | 13      | 13                       | 6               | 0.167          | 0.006             | bench                 |
| celebrations      | player | 17      | 17                       | 0               | 1.6            | 0.224             | celebrations          |
| coaches           | player | 1       | 1                        | 0               | 2.917          | 0.227             | coaches               |
| collisions        | player | 23      | 23                       | 0               | 0.683          | 1.346             | collisions            |
| common            | player | 7       | 7                        | 1               | 0.8            | 0.212             | common                |
| cutting           | player | 233     | 141                      | 91              | 1.483          | 0.174             | cutting               |
| dunking           | player | 413     | 413                      | 0               | 0.417          | 2.67              | dunking               |
| dunking-alternate | player | 42      | 42                       | 0               | 0.367          | 1.616             | dunking-alternate     |
| jumping           | player | 143     | 108                      | 36              | 0.35           | 0.408             | jumping               |
| locomotion        | player | 206     | 158                      | 41              | 0.767          | 1.097             | locomotion            |
| passing           | player | 288     | 288                      | 0               | 0.417          | 0.831             | passing               |
| scenes            | player | 339     | 339                      | 0               | 1.283          | 1.574             | scenes                |
| shooting          | player | 387     | 371                      | 17              | 0.25           | 0.293             | shooting              |
| contextual        | player | 4       | 3                        | 2               | 1.767          | 0                 | contextual            |
| steals            | player | 40      | 40                       | 0               | 0.35           | 2.329             | steals                |
| turning           | player | 8       | 8                        | 0               | 0.496          | 0.777             | turning               |
| bench             | staff  | 13      | 13                       | 6               | 0.167          | 0.006             | bench                 |
| celebrations      | staff  | 17      | 17                       | 0               | 1.6            | 0.224             | celebrations          |
| coaches           | staff  | 1       | 1                        | 0               | 2.917          | 0.227             | coaches               |
| common            | staff  | 6       | 6                        | 1               | 0.783          | 0.212             | common                |
| locomotion        | staff  | 144     | 100                      | 41              | 0.817          | 0.72              | locomotion            |
| scenes            | staff  | 202     | 202                      | 0               | 1.2            | 1.514             | scenes                |
| turning           | staff  | 8       | 8                        | 0               | 0.496          | 0.777             | turning               |
| official-signals  | staff  | 7       | 7                        | 0               | 1.93           | 0                 | official-signals      |

Exact groups can span libraries; library counts are not additive. Constant means numerically constant skeletal TRS within the documented tolerance, not unnecessary.

## Existing player descriptions

| Description category | Exports |
| -------------------- | ------- |
| dunking              | 413     |
| shooting             | 370     |
| scenes               | 339     |
| passing              | 288     |
| pose                 | 188     |
| locomotion           | 165     |
| cutting              | 142     |
| jumping              | 107     |
| dunking-alternate    | 42      |
| steals               | 40      |
| collisions           | 23      |
| celebrations         | 17      |
| bench                | 13      |
| turning              | 8       |
| common               | 6       |
| contextual           | 2       |
| coaches              | 1       |

These are existing descriptive categories, not a complete gameplay action map.

## Measured player distribution

| Measure                     | Minimum | Median | 95th percentile | Maximum |
| --------------------------- | ------- | ------ | --------------- | ------- |
| Duration (s)                | 0.017   | 0.567  | 3.414           | 7.7     |
| Horizontal travel (m)       | 0       | 0.57   | 3.242           | 7.275   |
| Mean horizontal speed (m/s) | 0       | 1.103  | 4.446           | 6.456   |
| Endpoint pose RMS (m)       | 0       | 0.362  | 0.701           | 0.977   |

925 player exports are shorter than half a second. Short duration does not establish that a clip is incomplete or dispensable.

169 player exports have close measured endpoint positions/orientations under the stated screening thresholds. This does not establish a seamless loop.

## Event information

Player clips with events: 1976. Timed events: 0. Untimed events: 8783.

| Named-tag cue          | Player exports carrying cue |
| ---------------------- | --------------------------- |
| landing                | 291                         |
| ball-bounce-or-dribble | 174                         |
| rim-interaction        | 169                         |
| collision              | 62                          |
| catch                  | 44                          |
| fall                   | 15                          |
| block-or-backboard     | 10                          |

A clip may carry several cues. Sound-event names are classification hints; no audio files are loaded. Hand tags do not establish possession or dominant handedness. Event timestamps are absent in these exports.

## Exact duplicate examples

| Group      | Role   | Representative description              | Copies | Representative key               |
| ---------- | ------ | --------------------------------------- | ------ | -------------------------------- |
| exact-0055 | player | Static rest pose with arms extended     | 188    | basketball/common/player/17hfXZ  |
| exact-1993 | staff  | Static arms-out rest pose               | 42     | basketball/common/staff/17hfXZ   |
| exact-0118 | player | Crouched side steps with arm extended   | 2      | basketball/cutting/player/2egATd |
| exact-0127 | player | Running stride                          | 2      | basketball/cutting/player/38Az33 |
| exact-0130 | player | Low stance with weight shift            | 2      | basketball/cutting/player/3DqDwQ |
| exact-0171 | player | Standing with subtle weight shifts      | 2      | basketball/cutting/player/TyMzv  |
| exact-0231 | player | Airborne motion with both arms overhead | 2      | basketball/dunking/player/1O0yQQ |
| exact-0232 | player | Airborne with arms overhead             | 2      | basketball/dunking/player/1O0yQR |

Exact equality compares skeletal rest hierarchy and TRS tracks, including key times and interpolation. Events are retained separately; equality is not gameplay equivalence.

## Similar-motion candidates

| Role   | Representative-centered groups | Exact representatives included |
| ------ | ------------------------------ | ------------------------------ |
| player | 27                             | 54                             |
| staff  | 2                              | 4                              |

| Group        | Representative description                 | Representatives in group | Representative key                         | Maximum pose RMS to representative (m) |
| ------------ | ------------------------------------------ | ------------------------ | ------------------------------------------ | -------------------------------------- |
| similar-0001 | Standing with subtle weight shifts         | 2                        | basketball/common/player/2nflrp            | 0                                      |
| similar-0002 | Running                                    | 2                        | basketball/common/player/UNOoC             | 0.001                                  |
| similar-0003 | Airborne with one arm raised then lowering | 2                        | basketball/dunking-alternate/player/4JfjsK | 0.018                                  |
| similar-0004 | Landing and bending knees                  | 2                        | basketball/dunking-alternate/player/4JfjsL | 0.025                                  |
| similar-0005 | Airborne and extending one arm upward      | 2                        | basketball/dunking/player/1Ej5QB           | 0.053                                  |
| similar-0006 | Lowering raised arm and stepping           | 2                        | basketball/dunking/player/1Ej5QD           | 0.027                                  |
| similar-0007 | Airborne reach with one arm raised         | 2                        | basketball/dunking/player/1IzRK            | 0.021                                  |
| similar-0008 | Lowering a raised arm and stepping         | 2                        | basketball/dunking/player/1IzRL            | 0                                      |

These conservative numerical neighborhoods are review candidates only. No equivalence, visual acceptance or removal decision follows from membership. Every member is compared to the representative; transitive chains are not used.

## Remaining information gaps

- Suitability for specific gameplay actions remains unconfirmed.
- Short clips may be poses, transitions, partial actions or complete actions.
- Ball-event timing and partner alignment need separate confirmation on selected actions.
- Low-foot-speed windows are measurements relative to this clip, not confirmed ground contacts.
- Similarity screening does not identify every stylistic variant or redundancy.
