# Football action coverage

This is a proposed action map, not an approved animation set. No new visual confirmation or asset changes were made. Counts use distinct motion groups after matching all aliases. Families overlap.

| Action ID             | Required family                        | Priority   | Status               | Supported groups | Component-only groups |
| --------------------- | -------------------------------------- | ---------- | -------------------- | ---------------- | --------------------- |
| stance.idle           | Standing idle / ready stance           | core       | candidate-pool       | 45               | 0                     |
| stance.crouch         | Crouched ready stance                  | core       | candidate-pool       | 21               | 0                     |
| move.walk             | Walking                                | core       | candidate-pool       | 62               | 0                     |
| move.run              | Running / jogging                      | core       | candidate-pool       | 885              | 0                     |
| move.turn             | Turning footwork                       | core       | candidate-pool       | 493              | 0                     |
| move.stop             | Movement to standing / stop candidates | core       | candidate-pool       | 11               | 0                     |
| move.backpedal        | Backward locomotion                    | core       | component-pool-only  | 0                | 1                     |
| jump.takeoff          | Jump / takeoff components              | core       | candidate-pool       | 8                | 0                     |
| jump.landing          | Landing / recovery components          | core       | candidate-pool       | 1                | 0                     |
| reaction.fall         | Falling / ground reaction              | core       | candidate-pool       | 831              | 0                     |
| recovery.getup        | Getting up / ground recovery           | core       | candidate-pool       | 161              | 0                     |
| move.cut              | Cuts / changes of direction            | core       | candidate-pool       | 357              | 0                     |
| snap.general          | Snap                                   | core       | component-pool-only  | 0                | 167                   |
| handoff.general       | Handoff                                | core       | component-pool-only  | 0                | 298                   |
| throw.general         | Forward throwing                       | core       | component-pool-only  | 0                | 52                    |
| receive.general       | Receiving / ball-contact candidates    | core       | component-pool-only  | 0                | 487                   |
| block.engage          | Block engagement / sustained block     | core       | component-pool-only  | 0                | 167                   |
| block.release         | Block release / disengagement          | core       | no-matching-evidence | 0                | 0                     |
| tackle.general        | Tackle interaction                     | core       | component-pool-only  | 0                | 810                   |
| ball.loose-recovery   | Loose-ball pickup / recovery           | core       | component-pool-only  | 0                | 204                   |
| kick.general          | Place kick / kickoff                   | core       | component-pool-only  | 0                | 2                     |
| punt.general          | Punt                                   | core       | component-pool-only  | 0                | 2                     |
| stance.kneel          | Kneeling / kneel transition            | core       | candidate-pool       | 38               | 0                     |
| ball.spike            | Ball spike                             | core       | no-matching-evidence | 0                | 0                     |
| hands.open            | Open-hand attachment poses             | attachment | candidate-pool       | 11               | 0                     |
| hands.flex            | Finger curl / hand motion              | attachment | candidate-pool       | 9                | 0                     |
| staff.coach-gesture   | Coach gestures / reactions             | secondary  | candidate-pool       | 88               | 0                     |
| staff.referee-gesture | Referee gestures / movement            | secondary  | candidate-pool       | 91               | 0                     |

## Shortlists and gaps

### stance.idle — Standing idle / ready stance

candidate-pool. 45 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description                   | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | -------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0017 | Standing pose                          | description   | 1.2      | 0.064179      | Existing description names this physical movement. |
| football/body-01/player/sequence_0113 | Standing pose                          | description   | 2.266667 | 0.023577      | Existing description names this physical movement. |
| football/body-01/player/sequence_0114 | Standing pose                          | description   | 0.033333 | 0             | Existing description names this physical movement. |
| football/body-01/player/sequence_0274 | Standing pose                          | description   | 3.3      | 0.023577      | Existing description names this physical movement. |
| football/body-01/player/sequence_0608 | Standing weight shift and arm movement | description   | 4.266667 | 0.087409      | Existing description names this physical movement. |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### stance.crouch — Crouched ready stance

candidate-pool. 21 supported candidate groups; 0 component-only groups.

| Candidate key                                    | Existing description               | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------------------ | ---------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0115            | Crouched stance                    | description   | 1.625    | 0.01704       | Existing description names this physical movement. |
| football/body-05/player/sequence_0048            | Crouched stance with arms extended | description   | 0.866667 | 1.667413      | Existing description names this physical movement. |
| football/body-05/player/sequence_0108            | Crouched pose with hands forward   | description   | 1.140625 | 0.443403      | Existing description names this physical movement. |
| football/body-06/player/sequence_0048_variant_00 | Crouched stance                    | description   | 0.466667 | 0.399595      | Existing description names this physical movement. |
| football/body-01/player/sequence_0403            | Crouched stance                    | description   | 0.613542 | 0.557054      | Existing description names this physical movement. |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### move.walk — Walking

candidate-pool. 62 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | -------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-13/player/sequence_0015 | Walking stride       | description   | 0.533333 | 0.114258      | Existing description names this physical movement. |
| football/body-13/player/sequence_0027 | Walking stride       | description   | 0.533333 | 0.131104      | Existing description names this physical movement. |
| football/body-13/player/sequence_0033 | Walking stride       | description   | 0.533333 | 0.048096      | Existing description names this physical movement. |
| football/body-13/player/sequence_0063 | Walking stride       | description   | 0.533333 | 0.085449      | Existing description names this physical movement. |
| football/body-13/player/sequence_0064 | Walking steps        | description   | 1.216667 | 0.129458      | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| limited-travel    | observed-support-only | 31               |
| traveling         | observed-support-only | 31               |
| lateral-left      | unconfirmed           | 0                |
| lateral-right     | observed-support-only | 3                |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### move.run — Running / jogging

candidate-pool. 885 supported candidate groups; 0 component-only groups.

| Candidate key                                    | Existing description | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------------------ | -------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-06/player/sequence_0314_variant_05 | Running steps        | description   | 0.8      | 2.085609      | Existing description names this physical movement. |
| football/body-13/player/sequence_0002            | Running stride       | description   | 0.533333 | 0.077637      | Existing description names this physical movement. |
| football/body-13/player/sequence_0003            | Running stride       | description   | 0.533333 | 0.101074      | Existing description names this physical movement. |
| football/body-13/player/sequence_0004            | Running stride       | description   | 0.533333 | 0.20459       | Existing description names this physical movement. |
| football/body-13/player/sequence_0011            | Running stride       | description   | 0.533333 | 0.302979      | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| limited-travel    | observed-support-only | 129              |
| traveling         | observed-support-only | 756              |
| lateral-left      | observed-support-only | 134              |
| lateral-right     | observed-support-only | 201              |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### move.turn — Turning footwork

candidate-pool. 493 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description                | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | ----------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-05/player/sequence_0103 | Turning steps into low stance       | description   | 1.466667 | 3.274645      | Existing description names this physical movement. |
| football/body-02/player/sequence_0329 | Turning steps with raised-arm reach | description   | 1.6      | 5.966419      | Existing description names this physical movement. |
| football/body-01/player/sequence_0172 | Turning steps                       | description   | 0.366667 | 1.552278      | Existing description names this physical movement. |
| football/body-01/player/sequence_0477 | Turning running steps               | description   | 1.05     | 3.309241      | Existing description names this physical movement. |
| football/body-01/player/sequence_0654 | Slow turning steps                  | description   | 2.2      | 0             | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| turn-small        | observed-support-only | 126              |
| turn-large        | observed-support-only | 260              |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### move.stop — Movement to standing / stop candidates

candidate-pool. 11 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description         | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | ---------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0047 | Walk to standing             | description   | 4.266667 | 1.158525      | Existing description names this physical movement. |
| football/body-05/player/sequence_0047 | Steps into standing position | description   | 0.733333 | 1.14928       | Existing description names this physical movement. |
| football/body-05/player/sequence_0065 | Steps into standing position | description   | 0.8      | 1.078939      | Existing description names this physical movement. |
| football/body-01/player/sequence_0048 | Walk to standing             | description   | 2.266667 | 1.123011      | Existing description names this physical movement. |
| football/body-01/player/sequence_0049 | Walk to standing             | description   | 1.533333 | 0.955345      | Existing description names this physical movement. |

Still needed: whether description spans a complete stop; entry speed and deceleration; final stance.

### move.backpedal — Backward locomotion

component-pool-only. 0 supported candidate groups; 1 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description   | Why it is insufficient                                                |
| ------------------------------------- | ---------------------- | --------------------------------------------------------------------- |
| football/body-13/player/sequence_0135 | Leaning backward steps | Backward body lean with steps does not establish backward locomotion. |

| Requested variant | Evidence status | Supported groups |
| ----------------- | --------------- | ---------------- |
| limited-travel    | unconfirmed     | 0                |
| traveling         | unconfirmed     | 0                |
| lateral-left      | unconfirmed     | 0                |
| lateral-right     | unconfirmed     | 0                |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### jump.takeoff — Jump / takeoff components

candidate-pool. 8 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description                      | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | ----------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0373 | Jump with arms raised and land into steps | description   | 1.333333 | 6.168351      | Existing description names this physical movement. |
| football/body-01/player/sequence_0666 | Jump with overhead reach                  | description   | 0.939583 | 1.054117      | Existing description names this physical movement. |
| football/body-01/player/sequence_0670 | Jump with overhead reach                  | description   | 1.5      | 6.414233      | Existing description names this physical movement. |
| football/body-01/player/sequence_0674 | Jump with raised arm                      | description   | 1.05     | 0.820291      | Existing description names this physical movement. |
| football/body-01/player/sequence_0667 | Jump with overhead reach                  | description   | 0.758333 | 4.232209      | Existing description names this physical movement. |

| Requested variant  | Evidence status | Supported groups |
| ------------------ | --------------- | ---------------- |
| left-foot-takeoff  | unconfirmed     | 0                |
| right-foot-takeoff | unconfirmed     | 0                |
| two-foot-takeoff   | unconfirmed     | 0                |

Still needed: takeoff foot; takeoff/airborne/landing sequence boundaries.

### jump.landing — Landing / recovery components

candidate-pool. 1 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description                      | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | ----------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0373 | Jump with arms raised and land into steps | description   | 1.333333 | 6.168351      | Existing description names this physical movement. |

Still needed: actual foot contact time; whether landing is inside this clip; entry airborne state and recovery.

### reaction.fall — Falling / ground reaction

candidate-pool. 831 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description               | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | ---------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0005 | Fall to ground and rise            | description   | 3.919792 | 5.596679      | Existing description names this physical movement. |
| football/body-01/player/sequence_0003 | Tumble to ground                   | description   | 1.4      | 2.997381      | Existing description names this physical movement. |
| football/body-01/player/sequence_0000 | Tumble to the ground               | description   | 1.6      | 3.886668      | Existing description names this physical movement. |
| football/body-01/player/sequence_0220 | Tumble to ground                   | description   | 2        | 1.977541      | Existing description names this physical movement. |
| football/body-04/player/sequence_0021 | Roll on ground into prone position | description   | 0.7      | 0             | Existing description names this physical movement. |

| Requested variant         | Evidence status       | Supported groups |
| ------------------------- | --------------------- | ---------------- |
| fall-forward-description  | observed-support-only | 39               |
| fall-backward-description | observed-support-only | 6                |

Still needed: ground placement; whether clip also contains recovery; contact state if used in a contest.

### recovery.getup — Getting up / ground recovery

candidate-pool. 161 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description               | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | ---------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-04/player/sequence_0016 | Rise from ground into steps        | description   | 1.104167 | 1.449729      | Existing description names this physical movement. |
| football/body-04/player/sequence_0046 | Rise from ground into steps        | description   | 1.933333 | 3.771746      | Existing description names this physical movement. |
| football/body-04/player/sequence_0176 | Rise from lying to seated position | description   | 3.133333 | 0.08006       | Existing description names this physical movement. |
| football/body-01/player/sequence_0132 | Rise from kneeling                 | description   | 2.333333 | 0.63303       | Existing description names this physical movement. |
| football/body-04/player/sequence_0183 | Rise from ground to standing       | description   | 3.533333 | 1.553607      | Existing description names this physical movement. |

Still needed: whether recovery ends standing or in a low pose; ground placement; sequence boundaries.

### move.cut — Cuts / changes of direction

candidate-pool. 357 supported candidate groups; 0 component-only groups.

| Candidate key                                    | Existing description  | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------------------ | --------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0027            | Turning running steps | description   | 0.8      | 3.236681      | Existing description names this physical movement. |
| football/body-01/player/sequence_0687            | Turning running steps | description   | 1.533333 | 5.667004      | Existing description names this physical movement. |
| football/body-01/player/sequence_0477            | Turning running steps | description   | 1.05     | 3.309241      | Existing description names this physical movement. |
| football/body-01/player/sequence_0218            | Turning running steps | description   | 0.4      | 1.94374       | Existing description names this physical movement. |
| football/body-17/player/sequence_0160_variant_05 | Turning running steps | description   | 1.933333 | 6.281904      | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| limited-travel    | unconfirmed           | 0                |
| traveling         | observed-support-only | 357              |
| lateral-left      | observed-support-only | 62               |
| lateral-right     | observed-support-only | 85               |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### snap.general — Snap

component-pool-only. 0 supported candidate groups; 167 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description              | Why it is insufficient                                |
| ------------------------------------- | --------------------------------- | ----------------------------------------------------- |
| football/body-01/player/sequence_0092 | Bent stance with forward reach    | Low/crouched forward reach only; no snap association. |
| football/body-05/player/sequence_0074 | Crouched steps with arms forward  | Low/crouched forward reach only; no snap association. |
| football/body-05/player/sequence_0095 | Bent-over steps with arms forward | Low/crouched forward reach only; no snap association. |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; center/QB alignment; snap purpose and sequence.

### handoff.general — Handoff

component-pool-only. 0 supported candidate groups; 298 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description                  | Why it is insufficient                                                      |
| ------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------- |
| football/body-01/player/sequence_0092 | Bent stance with forward reach        | Forward arm reach without high overhead reach; handoff purpose unconfirmed. |
| football/body-01/player/sequence_0155 | Turning steps with forward reach      | Forward arm reach without high overhead reach; handoff purpose unconfirmed. |
| football/body-05/player/sequence_0002 | Arms-forward reach into crouched turn | Forward arm reach without high overhead reach; handoff purpose unconfirmed. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; two-player hand/ball synchronization.

### throw.general — Forward throwing

component-pool-only. 0 supported candidate groups; 52 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description            | Why it is insufficient                                     |
| ------------------------------------- | ------------------------------- | ---------------------------------------------------------- |
| football/body-01/player/sequence_0008 | Standing arm swings             | Arm swing or overhead reach only; no throwing association. |
| football/body-02/player/sequence_0267 | Jump and reach one arm overhead | Arm swing or overhead reach only; no throwing association. |
| football/body-03/player/sequence_0002 | Step and swing arms forward     | Arm swing or overhead reach only; no throwing association. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |
| limited-travel      | unconfirmed     | 0                |
| traveling           | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; throw versus other arm action.

### receive.general — Receiving / ball-contact candidates

component-pool-only. 0 supported candidate groups; 487 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description                | Why it is insufficient                                                       |
| ------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------- |
| football/body-01/player/sequence_0092 | Bent stance with forward reach      | Reach or hands-to-chest motion only; no ball-contact or possession evidence. |
| football/body-01/player/sequence_0334 | Standing overhead reach             | Reach or hands-to-chest motion only; no ball-contact or possession evidence. |
| football/body-02/player/sequence_0165 | Overhead reach into bent-over steps | Reach or hands-to-chest motion only; no ball-contact or possession evidence. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |
| high-ball-contact   | unconfirmed     | 0                |
| low-ball-contact    | unconfirmed     | 0                |
| limited-travel      | unconfirmed     | 0                |
| traveling           | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient.

### block.engage — Block engagement / sustained block

component-pool-only. 0 supported candidate groups; 167 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description              | Why it is insufficient                                          |
| ------------------------------------- | --------------------------------- | --------------------------------------------------------------- |
| football/body-01/player/sequence_0092 | Bent stance with forward reach    | Crouched forward-arm motion only; no opponent/contact evidence. |
| football/body-05/player/sequence_0074 | Crouched steps with arms forward  | Crouched forward-arm motion only; no opponent/contact evidence. |
| football/body-05/player/sequence_0095 | Bent-over steps with arms forward | Crouched forward-arm motion only; no opponent/contact evidence. |

Still needed: partner alignment and synchronization; contact time; entry and recovery states.

### block.release — Block release / disengagement

no-matching-evidence. 0 supported candidate groups; 0 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Still needed: partner alignment and synchronization; contact time; entry and recovery states.

### tackle.general — Tackle interaction

component-pool-only. 0 supported candidate groups; 810 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description    | Why it is insufficient                                                                    |
| ------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------- |
| football/body-01/player/sequence_0005 | Fall to ground and rise | Fall/ground-reaction material only; does not identify a tackle or paired attacker motion. |
| football/body-01/player/sequence_0003 | Tumble to ground        | Fall/ground-reaction material only; does not identify a tackle or paired attacker motion. |
| football/body-01/player/sequence_0000 | Tumble to the ground    | Fall/ground-reaction material only; does not identify a tackle or paired attacker motion. |

| Requested variant | Evidence status | Supported groups |
| ----------------- | --------------- | ---------------- |
| front-contact     | unconfirmed     | 0                |
| rear-contact      | unconfirmed     | 0                |
| side-contact      | unconfirmed     | 0                |

Still needed: partner alignment and synchronization; contact time; entry and recovery states; carrier/tackler roles and partner clip pairing.

### ball.loose-recovery — Loose-ball pickup / recovery

component-pool-only. 0 supported candidate groups; 204 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description                | Why it is insufficient                             |
| ------------------------------------- | ----------------------------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0092 | Bent stance with forward reach      | Low forward reach only; no ball recovery evidence. |
| football/body-02/player/sequence_0095 | Crouch into overhead reach          | Low forward reach only; no ball recovery evidence. |
| football/body-02/player/sequence_0165 | Overhead reach into bent-over steps | Low forward reach only; no ball recovery evidence. |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; ball-on-ground alignment and recovery purpose.

### kick.general — Place kick / kickoff

component-pool-only. 0 supported candidate groups; 2 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description | Why it is insufficient                                    |
| ------------------------------------- | -------------------- | --------------------------------------------------------- |
| football/body-01/player/sequence_0108 | Standing knee lifts  | Standing knee-lift material only; no kicking association. |
| football/body-01/player/sequence_0109 | Standing knee lifts  | Standing knee-lift material only; no kicking association. |

| Requested variant | Evidence status | Supported groups |
| ----------------- | --------------- | ---------------- |
| left-foot-kick    | unconfirmed     | 0                |
| right-foot-kick   | unconfirmed     | 0                |

Still needed: striking foot and ball-contact time; kick purpose and approach sequence.

### punt.general — Punt

component-pool-only. 0 supported candidate groups; 2 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                         | Existing description | Why it is insufficient                                 |
| ------------------------------------- | -------------------- | ------------------------------------------------------ |
| football/body-01/player/sequence_0108 | Standing knee lifts  | Standing knee-lift material only; no punt association. |
| football/body-01/player/sequence_0109 | Standing knee lifts  | Standing knee-lift material only; no punt association. |

| Requested variant | Evidence status | Supported groups |
| ----------------- | --------------- | ---------------- |
| left-foot-kick    | unconfirmed     | 0                |
| right-foot-kick   | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; ball drop and striking foot synchronization.

### stance.kneel — Kneeling / kneel transition

candidate-pool. 38 supported candidate groups; 0 component-only groups.

| Candidate key                                    | Existing description     | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------------------ | ------------------------ | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/body-01/player/sequence_0353            | Kneeling pose            | description   | 1.6      | 0.011119      | Existing description names this physical movement. |
| football/body-01/player/sequence_0248            | Kneeling arm movement    | description   | 1.3      | 0.243562      | Existing description names this physical movement. |
| football/body-01/player/sequence_0132            | Rise from kneeling       | description   | 2.333333 | 0.63303       | Existing description names this physical movement. |
| football/body-01/player/sequence_0326            | Kneeling arm movement    | description   | 0.475    | 0.006251      | Existing description names this physical movement. |
| football/body-06/player/sequence_0253_variant_06 | Fall to ground and kneel | description   | 4.533333 | 6.14173       | Existing description names this physical movement. |

Still needed: kneeling motion versus recovery ingredient; ball and dead-ball logic if used for a QB kneel.

### ball.spike — Ball spike

no-matching-evidence. 0 supported candidate groups; 0 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; spike purpose and release direction.

### hands.open — Open-hand attachment poses

candidate-pool. 11 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | -------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/hands-01/hands/sequence_0000 | Open hand pose       | description   | 0.133333 | 0             | Existing description names this physical movement. |
| football/hands-01/hands/sequence_0006 | Open hand pose       | description   | 5.2      | 0             | Existing description names this physical movement. |
| football/hands-02/hands/sequence_0000 | Open hand pose       | description   | 0.133333 | 0             | Existing description names this physical movement. |
| football/hands-01/hands/sequence_0005 | Open hand pose       | description   | 0.066667 | 0             | Existing description names this physical movement. |
| football/hands-02/hands/sequence_0004 | Open hand pose       | description   | 0.066667 | 0             | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| left-hand-rig     | observed-support-only | 6                |
| right-hand-rig    | observed-support-only | 5                |

Still needed: attachment skeleton and intended grip.

### hands.flex — Finger curl / hand motion

candidate-pool. 9 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description                             | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------- | ------------------------------------------------ | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/hands-04/hands/sequence_0000 | Fingers change between extended and curled poses | description   | 0.466667 | 0             | Existing description names this physical movement. |
| football/hands-02/hands/sequence_0005 | Fingers curl and extend                          | description   | 6.866667 | 0             | Existing description names this physical movement. |
| football/hands-01/hands/sequence_0004 | Fingers curl and extend                          | description   | 6.866667 | 0             | Existing description names this physical movement. |
| football/hands-01/hands/sequence_0008 | Wrist bends while fingers change position        | description   | 7.2      | 0             | Existing description names this physical movement. |
| football/hands-01/hands/sequence_0010 | Fingers curl and extend                          | description   | 6.866667 | 0             | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| left-hand-rig     | observed-support-only | 4                |
| right-hand-rig    | observed-support-only | 5                |

Still needed: attachment skeleton and grip synchronization.

### staff.coach-gesture — Coach gestures / reactions

candidate-pool. 88 supported candidate groups; 0 component-only groups.

| Candidate key                       | Existing description                                  | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ----------------------------------- | ----------------------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/coach/coach/coach_20_0005  | Standing still                                        | description   | 2        | 0.015625      | Existing description names this physical movement. |
| football/coach/coach/coach_20_0029  | Stepping and moving arms forward                      | description   | 1.466667 | 0.793872      | Existing description names this physical movement. |
| football/coach/coach/coach_20_0009  | Standing with one arm raised                          | description   | 1.3      | 0.007941      | Existing description names this physical movement. |
| football/coach/coach/coach_20_0018  | Raising both arms outward and upward                  | description   | 2.666667 | 0.051685      | Existing description names this physical movement. |
| football/coach/coach/coach_451_0000 | Extending an arm and raising both hands near the head | description   | 6.6      | 2.110343      | Existing description names this physical movement. |

Still needed: sideline use and transition suitability.

### staff.referee-gesture — Referee gestures / movement

candidate-pool. 91 supported candidate groups; 0 component-only groups.

| Candidate key                             | Existing description                                  | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ----------------------------------------- | ----------------------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| football/referee/referee/referee_20_0000  | Jogging                                               | description   | 0.683333 | 0.016667      | Existing description names this physical movement. |
| football/referee/referee/referee_454_0000 | Raising hands near the face and overhead              | description   | 6.666667 | 4.330646      | Existing description names this physical movement. |
| football/referee/referee/referee_20_0009  | Standing with one arm raised                          | description   | 1.3      | 0.007941      | Existing description names this physical movement. |
| football/referee/referee/referee_20_0018  | Raising both arms outward and upward                  | description   | 2.666667 | 0.051685      | Existing description names this physical movement. |
| football/referee/referee/referee_451_0000 | Extending an arm and raising both hands near the head | description   | 6.6      | 2.110343      | Existing description names this physical movement. |

Still needed: specific signal meaning and officiating timing remain unconfirmed.
