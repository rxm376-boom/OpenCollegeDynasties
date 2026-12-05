# Football motion inventory

No new visual confirmation, action assignment, clip removal or asset changes are part of this inventory. Existing descriptions retain their prior confidence.

## Library coverage

| Library  | Role    | Exports | Exact groups represented | Constant tracks | Median seconds | Median travel m/s | Existing bank summary                          |
| -------- | ------- | ------- | ------------------------ | --------------- | -------------- | ----------------- | ---------------------------------------------- |
| body-01  | player  | 747     | 514                      | 7               | 1.267          | 1.905             | Running, stances and falls                     |
| body-02  | player  | 357     | 347                      | 11              | 1.067          | 4.405             | Running, reaches and falls                     |
| body-03  | player  | 66      | 64                       | 0               | 1.133          | 2.733             | Standing steps and arm swings                  |
| body-04  | player  | 220     | 167                      | 16              | 1.467          | 1.556             | Falls, ground poses and recoveries             |
| body-05  | player  | 228     | 151                      | 0               | 0.867          | 1.376             | Crouched reaches, turns and falls              |
| body-06  | player  | 388     | 386                      | 0               | 1.933          | 2.016             | Falls, rolls and running steps                 |
| body-07  | player  | 112     | 112                      | 0               | 2.067          | 2.075             | Falls, running and ground recoveries           |
| body-08  | player  | 104     | 104                      | 0               | 2              | 2.12              | Falls, running and ground recoveries           |
| body-09  | player  | 110     | 110                      | 0               | 2              | 2.289             | Falls, running and ground recoveries           |
| body-10  | player  | 110     | 110                      | 0               | 1.933          | 2.014             | Falls, running and ground recoveries           |
| body-11  | player  | 128     | 122                      | 0               | 1.267          | 2.217             | Reaching and crouched movement                 |
| body-12  | player  | 38      | 32                       | 0               | 5.467          | 0.099             | Standing idles and gestures                    |
| body-13  | player  | 824     | 299                      | 0               | 0.533          | 0.149             | Running, walking and crouched movement         |
| body-14  | player  | 30      | 30                       | 0               | 1.867          | 0.493             | Standing and crouch transitions                |
| body-15  | player  | 346     | 181                      | 0               | 1.267          | 2.414             | Crouched reaching, turns and falls             |
| body-16  | player  | 102     | 59                       | 0               | 1.067          | 1.12              | Crouched steps, turns and standing transitions |
| body-17  | player  | 210     | 208                      | 0               | 1.667          | 2.557             | Falls, rolls and running transitions           |
| hands-01 | hands   | 12      | 9                        | 8               | 0.133          | 0                 | hands-01                                       |
| hands-02 | hands   | 12      | 9                        | 8               | 0.133          | 0                 | hands-02                                       |
| hands-03 | hands   | 12      | 9                        | 8               | 0.133          | 0                 | hands-03                                       |
| hands-04 | hands   | 1       | 1                        | 0               | 0.467          | 0                 | hands-04                                       |
| hands-05 | hands   | 12      | 9                        | 8               | 0.133          | 0                 | hands-05                                       |
| hands-06 | hands   | 1       | 1                        | 0               | 0.467          | 0                 | hands-06                                       |
| referee  | referee | 127     | 115                      | 0               | 3              | 0.195             | referee                                        |
| coach    | coach   | 127     | 115                      | 0               | 3              | 0.195             | coach                                          |

Exact groups can span libraries; library counts are not additive. Constant means numerically constant skeletal TRS within the documented tolerance, not unnecessary.

## Existing player descriptions

| Description category | Exports |
| -------------------- | ------- |
| locomotion           | 1698    |
| fall                 | 904     |
| transition           | 523     |
| reach                | 339     |
| pose                 | 203     |
| upper-body           | 148     |
| ground-recovery      | 142     |
| recovery             | 74      |
| idle                 | 69      |
| ground               | 11      |
| jump                 | 8       |
| gesture              | 1       |

These are existing descriptive categories, not a complete gameplay action map.

## Measured player distribution

| Measure                     | Minimum | Median | 95th percentile | Maximum |
| --------------------------- | ------- | ------ | --------------- | ------- |
| Duration (s)                | 0.033   | 1.2    | 3.133           | 13.533  |
| Horizontal travel (m)       | 0       | 2.428  | 6.762           | 12.586  |
| Mean horizontal speed (m/s) | 0       | 1.668  | 4.912           | 10.206  |
| Endpoint pose RMS (m)       | 0       | 0.357  | 0.866           | 2.371   |

128 player exports are shorter than half a second. Short duration does not establish that a clip is incomplete or dispensable.

392 player exports have close measured endpoint positions/orientations under the stated screening thresholds. This does not establish a seamless loop.

## Event information

Player clips with events: 3242. Timed events: 11222. Untimed events: 0.

All player event kinds are numeric. Their times are available, but this inventory does not assign catch, release, contact or other meanings to the codes.

## Exact duplicate examples

| Group      | Role   | Representative description | Copies | Representative key                    |
| ---------- | ------ | -------------------------- | ------ | ------------------------------------- |
| exact-2227 | player | Standing idle              | 24     | football/body-13/player/sequence_0014 |
| exact-2243 | player | Standing idle              | 23     | football/body-13/player/sequence_0035 |
| exact-2254 | player | Running stride             | 20     | football/body-13/player/sequence_0049 |
| exact-2253 | player | Crouched stance            | 17     | football/body-13/player/sequence_0048 |
| exact-2262 | player | Crouched stepping          | 14     | football/body-13/player/sequence_0061 |
| exact-2231 | player | Running stride             | 12     | football/body-13/player/sequence_0018 |
| exact-2244 | player | Walking steps              | 12     | football/body-13/player/sequence_0036 |
| exact-2246 | player | Crouched stance            | 12     | football/body-13/player/sequence_0039 |

Exact equality compares skeletal rest hierarchy and TRS tracks, including key times and interpolation. Events are retained separately; equality is not gameplay equivalence.

## Similar-motion candidates

| Role    | Representative-centered groups | Exact representatives included |
| ------- | ------------------------------ | ------------------------------ |
| player  | 65                             | 136                            |
| hands   | 2                              | 8                              |
| referee | 5                              | 10                             |
| coach   | 5                              | 10                             |

| Group        | Representative description         | Representatives in group | Representative key                    | Maximum pose RMS to representative (m) |
| ------------ | ---------------------------------- | ------------------------ | ------------------------------------- | -------------------------------------- |
| similar-0001 | Crouched stance                    | 4                        | football/body-13/player/sequence_0158 | 0.049                                  |
| similar-0004 | Standing pose                      | 3                        | football/body-01/player/sequence_0113 | 0.002                                  |
| similar-0005 | Roll on ground into prone position | 3                        | football/body-04/player/sequence_0021 | 0                                      |
| similar-0006 | Walking stride                     | 3                        | football/body-13/player/sequence_0033 | 0.032                                  |
| similar-0007 | Crouched steps                     | 3                        | football/body-13/player/sequence_0163 | 0.033                                  |
| similar-0008 | Walk to standing                   | 2                        | football/body-01/player/sequence_0049 | 0.014                                  |
| similar-0009 | Bent hand-down stance              | 2                        | football/body-01/player/sequence_0055 | 0.016                                  |
| similar-0010 | Bent hand-down stance              | 2                        | football/body-01/player/sequence_0057 | 0                                      |

These conservative numerical neighborhoods are review candidates only. No equivalence, visual acceptance or removal decision follows from membership. Every member is compared to the representative; transitive chains are not used.

## Remaining information gaps

- Suitability for specific gameplay actions remains unconfirmed.
- Short clips may be poses, transitions, partial actions or complete actions.
- Ball-event timing and partner alignment need separate confirmation on selected actions.
- Low-foot-speed windows are measurements relative to this clip, not confirmed ground contacts.
- Similarity screening does not identify every stylistic variant or redundancy.
