# Basketball action coverage

This is a proposed action map, not an approved animation set. No new visual confirmation or asset changes were made. Counts use distinct motion groups after matching all aliases. Families overlap.

| Action ID              | Required family                          | Priority  | Status               | Supported groups | Component-only groups |
| ---------------------- | ---------------------------------------- | --------- | -------------------- | ---------------- | --------------------- |
| stance.idle            | Standing idle / ready stance             | core      | candidate-pool       | 16               | 0                     |
| stance.crouch          | Crouched ready stance                    | core      | candidate-pool       | 74               | 0                     |
| move.walk              | Walking                                  | core      | candidate-pool       | 8                | 0                     |
| move.run               | Running / jogging                        | core      | candidate-pool       | 261              | 0                     |
| move.turn              | Turning footwork                         | core      | candidate-pool       | 122              | 0                     |
| move.stop              | Movement to standing / stop candidates   | core      | candidate-pool       | 1                | 0                     |
| move.backpedal         | Backward locomotion                      | core      | component-pool-only  | 0                | 1                     |
| jump.takeoff           | Jump / takeoff components                | core      | candidate-pool       | 116              | 0                     |
| jump.landing           | Landing / recovery components            | core      | candidate-pool       | 354              | 0                     |
| reaction.fall          | Falling / ground reaction                | core      | candidate-pool       | 23               | 0                     |
| recovery.getup         | Getting up / ground recovery             | core      | candidate-pool       | 17               | 0                     |
| move.cut               | Cuts / changes of direction              | core      | candidate-pool       | 23               | 117                   |
| defense.shuffle        | Lateral defensive-footwork candidates    | core      | candidate-pool       | 17               | 0                     |
| dribble.limited-travel | Dribble-tagged clips with limited travel | core      | candidate-pool       | 17               | 0                     |
| dribble.traveling      | Dribble-tagged clips with travel         | core      | candidate-pool       | 152              | 0                     |
| dribble.pickup         | Dribble pickup                           | core      | candidate-pool       | 1                | 168                   |
| dribble.crossover      | Crossover / change of ball hand          | core      | component-pool-only  | 0                | 169                   |
| pass.general           | Passing-bank candidates                  | core      | candidate-pool       | 288              | 0                     |
| pass.chest             | Chest pass                               | core      | component-pool-only  | 0                | 148                   |
| pass.bounce            | Bounce pass                              | core      | component-pool-only  | 0                | 288                   |
| pass.overhead          | Overhead pass                            | core      | component-pool-only  | 0                | 122                   |
| receive.general        | Catch / receiving candidates             | core      | candidate-pool       | 44               | 0                     |
| shot.general           | Shooting-bank candidates                 | core      | candidate-pool       | 370              | 0                     |
| shot.airborne          | Airborne shooting components             | core      | candidate-pool       | 166              | 0                     |
| shot.set               | Set shot / free-throw candidates         | core      | component-pool-only  | 0                | 27                    |
| shot.layup             | Layup                                    | core      | component-pool-only  | 0                | 7                     |
| finish.dunk            | Dunk / rim-interaction candidates        | core      | candidate-pool       | 457              | 0                     |
| defense.block          | Block-attempt candidates                 | core      | candidate-pool       | 7                | 3                     |
| defense.steal          | Steal-attempt candidates                 | core      | candidate-pool       | 40               | 0                     |
| rebound.general        | Rebound                                  | core      | component-pool-only  | 0                | 83                    |
| defense.boxout         | Box out                                  | core      | no-matching-evidence | 0                | 0                     |
| reaction.contact       | Collision / contact-reaction candidates  | core      | candidate-pool       | 73               | 0                     |
| secondary.bench        | Bench / seated movement                  | secondary | candidate-pool       | 13               | 0                     |
| secondary.celebration  | Celebration / reaction                   | secondary | candidate-pool       | 17               | 0                     |
| staff.gesture          | Staff gestures / reactions               | secondary | candidate-pool       | 240              | 0                     |

## Shortlists and gaps

### stance.idle — Standing idle / ready stance

candidate-pool. 16 supported candidate groups; 0 component-only groups.

| Candidate key                       | Existing description                                | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ----------------------------------- | --------------------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/common/player/1BA9gh     | Standing weight shift with arms lowered             | description   | 0.9      | 0.055788      | Existing description names this physical movement. |
| basketball/locomotion/player/2AsF8q | Standing weight shift                               | description   | 0.316667 | 0.109182      | Existing description names this physical movement. |
| basketball/shooting/player/18uDHw   | Standing with subtle weight shift and hand movement | description   | 2.483333 | 0.087823      | Existing description names this physical movement. |
| basketball/cutting/player/1p0MZd    | Standing with subtle motion                         | description   | 1.266667 | 0.017627      | Existing description names this physical movement. |
| basketball/locomotion/player/i6Uc9  | Standing weight shift                               | description   | 0.983333 | 0.008074      | Existing description names this physical movement. |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### stance.crouch — Crouched ready stance

candidate-pool. 74 supported candidate groups; 0 component-only groups.

| Candidate key                    | Existing description                         | Evidence tier | Seconds  | Root travel m | Reason                                             |
| -------------------------------- | -------------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/cutting/player/1IGqiM | Low stance with small weight shift           | description   | 0.666667 | 0.695035      | Existing description names this physical movement. |
| basketball/passing/player/1iTWS0 | Crouched stance and raising one arm          | description   | 0.233333 | 0.04016       | Existing description names this physical movement. |
| basketball/cutting/player/RV3Wf  | Crouched stance and hands near face          | description   | 2        | 0.707809      | Existing description names this physical movement. |
| basketball/steals/player/18dt4U  | Crouched stance and extending one arm        | description   | 0.333333 | 0.89182       | Existing description names this physical movement. |
| basketball/passing/player/1Dhehz | Crouched stance with arms moving across body | description   | 0.133333 | 0.165669      | Existing description names this physical movement. |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### move.walk — Walking

candidate-pool. 8 supported candidate groups; 0 component-only groups.

| Candidate key                       | Existing description                 | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ----------------------------------- | ------------------------------------ | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/cutting/player/b2YGa     | Walking steps and directional change | description   | 1        | 0.162834      | Existing description names this physical movement. |
| basketball/passing/player/4RX7Yr    | Walking and lowering arms            | description   | 0.3      | 1.042244      | Existing description names this physical movement. |
| basketball/locomotion/player/JAese  | Walking with arm gesture             | description   | 0.685714 | 0             | Existing description names this physical movement. |
| basketball/locomotion/player/4KRc5V | Walking steps and directional change | description   | 0.685714 | 1.489565      | Existing description names this physical movement. |
| basketball/locomotion/player/xWBd9  | Walking steps and directional change | description   | 0.857143 | 1.860515      | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| limited-travel    | observed-support-only | 1                |
| traveling         | observed-support-only | 7                |
| lateral-left      | unconfirmed           | 0                |
| lateral-right     | observed-support-only | 1                |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### move.run — Running / jogging

candidate-pool. 261 supported candidate groups; 0 component-only groups.

| Candidate key                    | Existing description | Evidence tier | Seconds  | Root travel m | Reason                                             |
| -------------------------------- | -------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/common/player/UNOoC   | Running              | description   | 0.783333 | 0.234366      | Existing description names this physical movement. |
| basketball/cutting/player/18bm4q | Running stride       | description   | 0.783333 | 0.111761      | Existing description names this physical movement. |
| basketball/cutting/player/38Az34 | Running stride       | description   | 1.7      | 0.266449      | Existing description names this physical movement. |
| basketball/cutting/player/2tvIGf | Running stride       | description   | 0.516667 | 0.240181      | Existing description names this physical movement. |
| basketball/cutting/player/38Az33 | Running stride       | description   | 0.816667 | 0.162672      | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| limited-travel    | observed-support-only | 12               |
| traveling         | observed-support-only | 249              |
| lateral-left      | observed-support-only | 53               |
| lateral-right     | observed-support-only | 32               |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### move.turn — Turning footwork

candidate-pool. 122 supported candidate groups; 0 component-only groups.

| Candidate key                       | Existing description                     | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ----------------------------------- | ---------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/locomotion/player/1kwIlq | Low running steps and directional change | description   | 0.716667 | 1.9833        | Existing description names this physical movement. |
| basketball/passing/player/1FZo1W    | Turning and raising hands near head      | description   | 0.2      | 0.104465      | Existing description names this physical movement. |
| basketball/scenes/player/2qfS5P     | Steps and extends arms while turning     | description   | 0.866667 | 1.644923      | Existing description names this physical movement. |
| basketball/locomotion/player/1pH5qS | Low steps and directional change         | description   | 0.6      | 3.122456      | Existing description names this physical movement. |
| basketball/locomotion/player/29gmH9 | Low steps and directional change         | description   | 0.65     | 1.66586       | Existing description names this physical movement. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| turn-small        | observed-support-only | 16               |
| turn-large        | unconfirmed           | 0                |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### move.stop — Movement to standing / stop candidates

candidate-pool. 1 supported candidate groups; 0 component-only groups.

| Candidate key                     | Existing description              | Evidence tier | Seconds  | Root travel m | Reason                                             |
| --------------------------------- | --------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/shooting/player/4KKXVi | Running steps slowing to standing | description   | 1.033333 | 1.900423      | Existing description names this physical movement. |

Still needed: whether description spans a complete stop; entry speed and deceleration; final stance.

### move.backpedal — Backward locomotion

component-pool-only. 0 supported candidate groups; 1 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                   | Existing description     | Why it is insufficient                                                |
| ------------------------------- | ------------------------ | --------------------------------------------------------------------- |
| basketball/scenes/player/2VICaP | Steps and leans backward | Backward body lean with steps does not establish backward locomotion. |

| Requested variant | Evidence status | Supported groups |
| ----------------- | --------------- | ---------------- |
| limited-travel    | unconfirmed     | 0                |
| traveling         | unconfirmed     | 0                |
| lateral-left      | unconfirmed     | 0                |
| lateral-right     | unconfirmed     | 0                |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### jump.takeoff — Jump / takeoff components

candidate-pool. 116 supported candidate groups; 0 component-only groups.

| Candidate key                              | Existing description                    | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ------------------------------------------ | --------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/dunking-alternate/player/1mRQ60 | Running into a jump with arms raised    | description   | 0.533333 | 2.157221      | Existing description names this physical movement. |
| basketball/dunking-alternate/player/4JfjsJ | Running into a jump with one arm raised | description   | 0.366667 | 1.055701      | Existing description names this physical movement. |
| basketball/dunking/player/10x91X           | Running into a raised-arm takeoff       | description   | 0.25     | 1.03756       | Existing description names this physical movement. |
| basketball/passing/player/7oG22            | Running into a jump with arms raised    | description   | 0.383333 | 0.13052       | Existing description names this physical movement. |
| basketball/dunking-alternate/player/1wc94R | Crouching into a jump with arms raised  | description   | 0.216667 | 0.328101      | Existing description names this physical movement. |

| Requested variant  | Evidence status | Supported groups |
| ------------------ | --------------- | ---------------- |
| left-foot-takeoff  | unconfirmed     | 0                |
| right-foot-takeoff | unconfirmed     | 0                |
| two-foot-takeoff   | unconfirmed     | 0                |

Still needed: takeoff foot; takeoff/airborne/landing sequence boundaries.

### jump.landing — Landing / recovery components

candidate-pool. 354 supported candidate groups; 0 component-only groups.

| Candidate key                              | Existing description                      | Evidence tier | Seconds  | Root travel m | Reason                                                                                                                       |
| ------------------------------------------ | ----------------------------------------- | ------------- | -------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| basketball/dunking/player/zubCA            | Landing and recovering to a moving stance | description   | 0.833333 | 0.935515      | Existing description names this physical movement. Named landing event associates the clip with landing; its time is absent. |
| basketball/jumping/player/19tnGg           | Lowering raised arm and landing           | description   | 0.266667 | 0.131604      | Existing description names this physical movement. Named landing event associates the clip with landing; its time is absent. |
| basketball/dunking-alternate/player/435atY | Lowering raised arms while landing        | description   | 0.383333 | 0.367183      | Existing description names this physical movement.                                                                           |
| basketball/dunking-alternate/player/4JfjsL | Landing and bending knees                 | description   | 0.25     | 0.478331      | Existing description names this physical movement.                                                                           |
| basketball/jumping/player/25EG35           | Landing and bending forward               | description   | 1.516667 | 2.527809      | Existing description names this physical movement. Named landing event associates the clip with landing; its time is absent. |

Still needed: actual foot contact time; whether landing is inside this clip; entry airborne state and recovery.

### reaction.fall — Falling / ground reaction

candidate-pool. 23 supported candidate groups; 0 component-only groups.

| Candidate key                       | Existing description                         | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ----------------------------------- | -------------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/scenes/player/2Nv7V      | Falls to the ground and rises                | description   | 2.9      | 4.093296      | Existing description names this physical movement. |
| basketball/collisions/player/7LNYc  | Rolling on the floor into seated position    | description   | 0.683333 | 0.918733      | Existing description names this physical movement. |
| basketball/scenes/player/3k9sDu     | Falls forward from raised-arm pose and rises | description   | 3.266667 | 4.24957       | Existing description names this physical movement. |
| basketball/collisions/player/1EwMnX | Falls backward from crouch to floor          | description   | 0.316667 | 1.00773       | Existing description names this physical movement. |
| basketball/collisions/player/2iujhR | Rolling backward on the floor                | description   | 0.783333 | 0.272199      | Existing description names this physical movement. |

| Requested variant         | Evidence status       | Supported groups |
| ------------------------- | --------------------- | ---------------- |
| fall-forward-description  | observed-support-only | 6                |
| fall-backward-description | observed-support-only | 11               |

Still needed: ground placement; whether clip also contains recovery; contact state if used in a contest.

### recovery.getup — Getting up / ground recovery

candidate-pool. 17 supported candidate groups; 0 component-only groups.

| Candidate key                       | Existing description                 | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ----------------------------------- | ------------------------------------ | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/collisions/player/2C6qWz | Rising from the ground               | description   | 1.333333 | 0.368723      | Existing description names this physical movement. |
| basketball/collisions/player/2iujhS | Rising from the floor                | description   | 3.216667 | 1.040568      | Existing description names this physical movement. |
| basketball/shooting/player/1CP3Zk   | Rises from kneeling and raises hands | description   | 0.616667 | 0.642784      | Existing description names this physical movement. |
| basketball/collisions/player/2z6X7Z | Rises from seated floor position     | description   | 1.05     | 0.7343        | Existing description names this physical movement. |
| basketball/collisions/player/4JMWOC | Gets up from lying on back           | description   | 1.016667 | 1.070047      | Existing description names this physical movement. |

Still needed: whether recovery ends standing or in a low pose; ground placement; sequence boundaries.

### move.cut — Cuts / changes of direction

candidate-pool. 23 supported candidate groups; 117 component-only groups.

| Candidate key                    | Existing description                   | Evidence tier | Seconds  | Root travel m | Reason                                                                                                                              |
| -------------------------------- | -------------------------------------- | ------------- | -------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| basketball/cutting/player/16mEuq | Crouched steps with directional change | context       | 1.366667 | 0.280157      | Cutting bank plus a turn or direction-change description. Cutting-bank membership without an explicit direction-change description. |
| basketball/cutting/player/20siXP | Low stepping and directional change    | context       | 0.45     | 0.194012      | Cutting bank plus a turn or direction-change description. Cutting-bank membership without an explicit direction-change description. |
| basketball/cutting/player/20sUy9 | Low stepping and directional change    | context       | 0.65     | 0.133373      | Cutting bank plus a turn or direction-change description. Cutting-bank membership without an explicit direction-change description. |
| basketball/cutting/player/1IdOlm | Low running steps and turn             | context       | 0.55     | 0.304846      | Cutting bank plus a turn or direction-change description. Cutting-bank membership without an explicit direction-change description. |
| basketball/cutting/player/1IdQHH | Low running steps and turn             | context       | 0.55     | 0.308116      | Cutting bank plus a turn or direction-change description. Cutting-bank membership without an explicit direction-change description. |

Component examples only:

| Component key                    | Existing description               | Why it is insufficient                                                    |
| -------------------------------- | ---------------------------------- | ------------------------------------------------------------------------- |
| basketball/cutting/player/1BRl9Y | Standing one-arm raised pose       | Cutting-bank membership without an explicit direction-change description. |
| basketball/cutting/player/1p0MZe | Standing with arm extended briefly | Cutting-bank membership without an explicit direction-change description. |
| basketball/cutting/player/21eAHy | Steps with hands raised overhead   | Cutting-bank membership without an explicit direction-change description. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| limited-travel    | observed-support-only | 4                |
| traveling         | observed-support-only | 19               |
| lateral-left      | unconfirmed           | 0                |
| lateral-right     | unconfirmed           | 0                |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### defense.shuffle — Lateral defensive-footwork candidates

candidate-pool. 17 supported candidate groups; 0 component-only groups.

| Candidate key                    | Existing description                   | Evidence tier | Seconds  | Root travel m | Reason                                                                                 |
| -------------------------------- | -------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------------------------------------------- |
| basketball/cutting/player/1aY43a | Low side steps with one arm extended   | context       | 0.5      | 0.220656      | Court-movement bank and a low side-step description; defensive purpose is unconfirmed. |
| basketball/cutting/player/4BoFoj | Crouched side steps with arms extended | context       | 0.433333 | 0.256075      | Court-movement bank and a low side-step description; defensive purpose is unconfirmed. |
| basketball/cutting/player/4IrxMZ | Crouched side steps with arm extended  | context       | 1.533333 | 0.515803      | Court-movement bank and a low side-step description; defensive purpose is unconfirmed. |
| basketball/cutting/player/1JCeLT | Crouched side steps with arms low      | context       | 0.533333 | 0.15967       | Court-movement bank and a low side-step description; defensive purpose is unconfirmed. |
| basketball/cutting/player/1lJBYU | Crouched side steps with arm extended  | context       | 0.516667 | 0.181983      | Court-movement bank and a low side-step description; defensive purpose is unconfirmed. |

| Requested variant | Evidence status       | Supported groups |
| ----------------- | --------------------- | ---------------- |
| lateral-left      | observed-support-only | 1                |
| lateral-right     | unconfirmed           | 0                |

Still needed: defensive stance suitability; foot contacts and facing; not a confirmed defensive assignment.

### dribble.limited-travel — Dribble-tagged clips with limited travel

candidate-pool. 17 supported candidate groups; 0 component-only groups.

| Candidate key                    | Existing description                    | Evidence tier | Seconds  | Root travel m | Reason                                                     |
| -------------------------------- | --------------------------------------- | ------------- | -------- | ------------- | ---------------------------------------------------------- |
| basketball/cutting/player/1JEpPr | Bent forward stance with arms lowering  | context       | 0.316667 | 0.064886      | Dribble/bounce event plus root path no greater than 0.15m. |
| basketball/common/player/1BA9gh  | Standing weight shift with arms lowered | context       | 0.9      | 0.055788      | Dribble/bounce event plus root path no greater than 0.15m. |
| basketball/cutting/player/1JCfqy | Low running steps with arm movement     | context       | 0.733333 | 0.133621      | Dribble/bounce event plus root path no greater than 0.15m. |
| basketball/cutting/player/20sUy9 | Low stepping and directional change     | context       | 0.65     | 0.133373      | Dribble/bounce event plus root path no greater than 0.15m. |
| basketball/cutting/player/2sSoq9 | Low steps and directional change        | context       | 0.966667 | 0.110632      | Dribble/bounce event plus root path no greater than 0.15m. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient.

### dribble.traveling — Dribble-tagged clips with travel

candidate-pool. 152 supported candidate groups; 0 component-only groups.

| Candidate key                       | Existing description                         | Evidence tier | Seconds  | Root travel m | Reason                                                  |
| ----------------------------------- | -------------------------------------------- | ------------- | -------- | ------------- | ------------------------------------------------------- |
| basketball/locomotion/player/nIPFn  | Low stance with arm movement                 | context       | 0.523077 | 0.16611       | Dribble/bounce event plus root path greater than 0.15m. |
| basketball/locomotion/player/4cpA2V | Low steps and directional change             | context       | 0.416667 | 2.133617      | Dribble/bounce event plus root path greater than 0.15m. |
| basketball/scenes/player/1XSgll     | Low running steps with directional change    | context       | 0.566667 | 1.817976      | Dribble/bounce event plus root path greater than 0.15m. |
| basketball/cutting/player/4BWFms    | Standing and crouching with hands near torso | context       | 3.166667 | 0.278623      | Dribble/bounce event plus root path greater than 0.15m. |
| basketball/scenes/player/2qfS5P     | Steps and extends arms while turning         | context       | 0.866667 | 1.644923      | Dribble/bounce event plus root path greater than 0.15m. |

| Requested variant   | Evidence status       | Supported groups |
| ------------------- | --------------------- | ---------------- |
| left-handed-action  | unconfirmed           | 0                |
| right-handed-action | unconfirmed           | 0                |
| limited-travel      | unconfirmed           | 0                |
| traveling           | observed-support-only | 152              |
| lateral-left        | observed-support-only | 38               |
| lateral-right       | observed-support-only | 22               |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient.

### dribble.pickup — Dribble pickup

candidate-pool. 1 supported candidate groups; 168 component-only groups.

| Candidate key                    | Existing description               | Evidence tier | Seconds | Root travel m | Reason                                                                                                                                 |
| -------------------------------- | ---------------------------------- | ------------- | ------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| basketball/passing/player/3o4HOX | Running and lowering extended arms | context       | 0.5     | 0.213615      | Dribble and catch cues co-occur; their order and pickup purpose remain unconfirmed. Dribble-tagged motion only; no pickup association. |

Component examples only:

| Component key                    | Existing description                         | Why it is insufficient                             |
| -------------------------------- | -------------------------------------------- | -------------------------------------------------- |
| basketball/cutting/player/1JEpPr | Bent forward stance with arms lowering       | Dribble-tagged motion only; no pickup association. |
| basketball/scenes/player/1XSgll  | Low running steps with directional change    | Dribble-tagged motion only; no pickup association. |
| basketball/cutting/player/4BWFms | Standing and crouching with hands near torso | Dribble-tagged motion only; no pickup association. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; event order and explicit pickup suitability.

### dribble.crossover — Crossover / change of ball hand

component-pool-only. 0 supported candidate groups; 169 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                    | Existing description                         | Why it is insufficient                                                |
| -------------------------------- | -------------------------------------------- | --------------------------------------------------------------------- |
| basketball/cutting/player/1JEpPr | Bent forward stance with arms lowering       | Dribble-tagged material only; two hand tags do not prove a crossover. |
| basketball/scenes/player/1XSgll  | Low running steps with directional change    | Dribble-tagged material only; two hand tags do not prove a crossover. |
| basketball/cutting/player/4BWFms | Standing and crouching with hands near torso | Dribble-tagged material only; two hand tags do not prove a crossover. |

| Requested variant    | Evidence status | Supported groups |
| -------------------- | --------------- | ---------------- |
| left-to-right-action | unconfirmed     | 0                |
| right-to-left-action | unconfirmed     | 0                |

Still needed: ordered ball-hand transfer; two generic hand tags are insufficient.

### pass.general — Passing-bank candidates

candidate-pool. 288 supported candidate groups; 0 component-only groups.

| Candidate key                    | Existing description                      | Evidence tier | Seconds  | Root travel m | Reason                                                                              |
| -------------------------------- | ----------------------------------------- | ------------- | -------- | ------------- | ----------------------------------------------------------------------------------- |
| basketball/passing/player/1A1Zob | Crouched stance with hands in front       | context       | 0.133333 | 0.041136      | Passing-bank membership associates the clip with passing, not a specific pass type. |
| basketball/passing/player/2abYNg | Crouching into a jump with one arm raised | context       | 0.533333 | 0.967542      | Passing-bank membership associates the clip with passing, not a specific pass type. |
| basketball/passing/player/2aF47g | Running and extending both arms forward   | context       | 0.133333 | 0.684769      | Passing-bank membership associates the clip with passing, not a specific pass type. |
| basketball/passing/player/1AIbhB | Lowering raised arms while airborne       | context       | 0.4      | 0.093911      | Passing-bank membership associates the clip with passing, not a specific pass type. |
| basketball/passing/player/1ugvWN | Landing and stepping                      | context       | 0.616667 | 0.67056       | Passing-bank membership associates the clip with passing, not a specific pass type. |

| Requested variant   | Evidence status       | Supported groups |
| ------------------- | --------------------- | ---------------- |
| left-handed-action  | unconfirmed           | 0                |
| right-handed-action | unconfirmed           | 0                |
| limited-travel      | observed-support-only | 79               |
| traveling           | observed-support-only | 209              |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient.

### pass.chest — Chest pass

component-pool-only. 0 supported candidate groups; 148 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                    | Existing description                         | Why it is insufficient                                          |
| -------------------------------- | -------------------------------------------- | --------------------------------------------------------------- |
| basketball/passing/player/1A1Zob | Crouched stance with hands in front          | Passing-bank arm motion; chest-pass subtype is not established. |
| basketball/passing/player/1ugvWN | Landing and stepping                         | Passing-bank arm motion; chest-pass subtype is not established. |
| basketball/passing/player/1Dhehz | Crouched stance with arms moving across body | Passing-bank arm motion; chest-pass subtype is not established. |

| Requested variant | Evidence status | Supported groups |
| ----------------- | --------------- | ---------------- |
| limited-travel    | unconfirmed     | 0                |
| traveling         | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; chest-pass subtype confirmation.

### pass.bounce — Bounce pass

component-pool-only. 0 supported candidate groups; 288 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                    | Existing description                      | Why it is insufficient                                                      |
| -------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------- |
| basketball/passing/player/1A1Zob | Crouched stance with hands in front       | Passing-bank material; a bounce event alone cannot establish a bounce pass. |
| basketball/passing/player/2abYNg | Crouching into a jump with one arm raised | Passing-bank material; a bounce event alone cannot establish a bounce pass. |
| basketball/passing/player/2aF47g | Running and extending both arms forward   | Passing-bank material; a bounce event alone cannot establish a bounce pass. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; pass-to-floor trajectory and bounce-pass subtype.

### pass.overhead — Overhead pass

component-pool-only. 0 supported candidate groups; 122 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                    | Existing description                  | Why it is insufficient                                                               |
| -------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------ |
| basketball/passing/player/1AIbhB | Lowering raised arms while airborne   | Passing bank and raised-hand measurement only; overhead-pass subtype is unconfirmed. |
| basketball/passing/player/1hJ18B | Crouched stance and extending one arm | Passing bank and raised-hand measurement only; overhead-pass subtype is unconfirmed. |
| basketball/passing/player/1Kqnq4 | Crouching and raising arms overhead   | Passing bank and raised-hand measurement only; overhead-pass subtype is unconfirmed. |

| Requested variant | Evidence status | Supported groups |
| ----------------- | --------------- | ---------------- |
| limited-travel    | unconfirmed     | 0                |
| traveling         | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; overhead-pass subtype confirmation.

### receive.general — Catch / receiving candidates

candidate-pool. 44 supported candidate groups; 0 component-only groups.

| Candidate key                      | Existing description                 | Evidence tier | Seconds  | Root travel m | Reason                                                                                   |
| ---------------------------------- | ------------------------------------ | ------------- | -------- | ------------- | ---------------------------------------------------------------------------------------- |
| basketball/collisions/player/7LNYb | Falling forward to the ground        | context       | 0.566667 | 2.640606      | Named catch event associates the clip with a catch; contact time and outcome are absent. |
| basketball/passing/player/7oG22    | Running into a jump with arms raised | context       | 0.383333 | 0.13052       | Named catch event associates the clip with a catch; contact time and outcome are absent. |
| basketball/scenes/player/2Y7tFy    | Lands from overhead reach and steps  | context       | 1.283333 | 1.580462      | Named catch event associates the clip with a catch; contact time and outcome are absent. |
| basketball/scenes/player/3Xd016    | Steps and bends forward              | context       | 0.833333 | 2.020122      | Named catch event associates the clip with a catch; contact time and outcome are absent. |
| basketball/passing/player/1A1Zob   | Crouched stance with hands in front  | context       | 0.133333 | 0.041136      | Named catch event associates the clip with a catch; contact time and outcome are absent. |

| Requested variant   | Evidence status       | Supported groups |
| ------------------- | --------------------- | ---------------- |
| left-handed-action  | unconfirmed           | 0                |
| right-handed-action | unconfirmed           | 0                |
| limited-travel      | observed-support-only | 17               |
| traveling           | observed-support-only | 27               |
| high-ball-contact   | unconfirmed           | 0                |
| low-ball-contact    | unconfirmed           | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient.

### shot.general — Shooting-bank candidates

candidate-pool. 370 supported candidate groups; 0 component-only groups.

| Candidate key                     | Existing description                       | Evidence tier | Seconds  | Root travel m | Reason                                                                     |
| --------------------------------- | ------------------------------------------ | ------------- | -------- | ------------- | -------------------------------------------------------------------------- |
| basketball/shooting/player/11OWZu | Raised hands near head in a bent-knee pose | context       | 0.05     | 0.054033      | Shooting-bank membership; complete shot versus ingredient remains unknown. |
| basketball/shooting/player/2dsCIW | Low steps and raises hands near face       | context       | 0.516667 | 0.766438      | Shooting-bank membership; complete shot versus ingredient remains unknown. |
| basketball/shooting/player/2bAaqx | Airborne with hands near face              | context       | 0.483333 | 0.071224      | Shooting-bank membership; complete shot versus ingredient remains unknown. |
| basketball/shooting/player/17mW6Z | Raises hands near head while lifting knee  | context       | 0.1      | 0.267428      | Shooting-bank membership; complete shot versus ingredient remains unknown. |
| basketball/shooting/player/18vBX8 | Standing gesture with hand near face       | context       | 3.85     | 1.250642      | Shooting-bank membership; complete shot versus ingredient remains unknown. |

| Requested variant   | Evidence status       | Supported groups |
| ------------------- | --------------------- | ---------------- |
| left-handed-action  | unconfirmed           | 0                |
| right-handed-action | unconfirmed           | 0                |
| limited-travel      | observed-support-only | 203              |
| traveling           | observed-support-only | 167              |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient.

### shot.airborne — Airborne shooting components

candidate-pool. 166 supported candidate groups; 0 component-only groups.

| Candidate key                     | Existing description                     | Evidence tier | Seconds  | Root travel m | Reason                                             |
| --------------------------------- | ---------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/shooting/player/3mXJSa | Airborne arms overhead pose              | context       | 0.05     | 0.000756      | Shooting bank and an airborne/jumping description. |
| basketball/shooting/player/1etmTg | Airborne arms raised overhead            | context       | 0.716667 | 0.335401      | Shooting bank and an airborne/jumping description. |
| basketball/shooting/player/1dTtAs | Airborne one-arm overhead reach          | context       | 0.333333 | 0.024879      | Shooting bank and an airborne/jumping description. |
| basketball/shooting/player/2bAaqx | Airborne with hands near face            | context       | 0.483333 | 0.071224      | Shooting bank and an airborne/jumping description. |
| basketball/shooting/player/3mXJSb | Airborne arms overhead with leg extended | context       | 0.183333 | 0.366387      | Shooting bank and an airborne/jumping description. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; takeoff/release/landing boundaries.

### shot.set — Set shot / free-throw candidates

component-pool-only. 0 supported candidate groups; 27 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                     | Existing description                 | Why it is insufficient                                                                 |
| --------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------- |
| basketball/shooting/player/1jqGSC | Crouched stance with subtle movement | Shooting-bank standing or bent stance; set-shot/free-throw purpose is not established. |
| basketball/shooting/player/18tJfX | Standing and moving hands forward    | Shooting-bank standing or bent stance; set-shot/free-throw purpose is not established. |
| basketball/shooting/player/2AMxuc | Raises hands from crouched stance    | Shooting-bank standing or bent stance; set-shot/free-throw purpose is not established. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; set-shot/free-throw suitability.

### shot.layup — Layup

component-pool-only. 0 supported candidate groups; 7 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                     | Existing description                     | Why it is insufficient                                           |
| --------------------------------- | ---------------------------------------- | ---------------------------------------------------------------- |
| basketball/shooting/player/1etmTg | Airborne arms raised overhead            | Moving airborne shooting material only; no layup identification. |
| basketball/shooting/player/3mXJSb | Airborne arms overhead with leg extended | Moving airborne shooting material only; no layup identification. |
| basketball/shooting/player/1Yzdd9 | Airborne with hands raised near head     | Moving airborne shooting material only; no layup identification. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |
| left-foot-takeoff   | unconfirmed     | 0                |
| right-foot-takeoff  | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; layup versus other airborne finish.

### finish.dunk — Dunk / rim-interaction candidates

candidate-pool. 457 supported candidate groups; 0 component-only groups.

| Candidate key                    | Existing description                                | Evidence tier | Seconds  | Root travel m | Reason                                                                                                                                                 |
| -------------------------------- | --------------------------------------------------- | ------------- | -------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| basketball/dunking/player/zubCA  | Landing and recovering to a moving stance           | context       | 0.833333 | 0.935515      | Named dunk/rim-release event supplies an association, not verified stage timing. Dunk-bank membership; may be approach, airborne or recovery material. |
| basketball/dunking/player/Vwh69  | Airborne with both arms overhead                    | context       | 0.233333 | 0.10741       | Named dunk/rim-release event supplies an association, not verified stage timing. Dunk-bank membership; may be approach, airborne or recovery material. |
| basketball/dunking/player/1lRcgE | Airborne with one arm raised then extended sideways | context       | 0.366667 | 1.11028       | Named dunk/rim-release event supplies an association, not verified stage timing. Dunk-bank membership; may be approach, airborne or recovery material. |
| basketball/dunking/player/1lRcqF | Stepping and raising one arm                        | context       | 0.983333 | 3.25366       | Named dunk/rim-release event supplies an association, not verified stage timing. Dunk-bank membership; may be approach, airborne or recovery material. |
| basketball/dunking/player/3HCmku | Airborne with arms overhead and legs extended       | context       | 1.6      | 2.639066      | Named dunk/rim-release event supplies an association, not verified stage timing. Dunk-bank membership; may be approach, airborne or recovery material. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |
| one-hand-finish     | unconfirmed     | 0                |
| two-hand-finish     | unconfirmed     | 0                |
| left-foot-takeoff   | unconfirmed     | 0                |
| right-foot-takeoff  | unconfirmed     | 0                |
| two-foot-takeoff    | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; rim alignment and attachment; approach/finish/release/landing boundaries.

### defense.block — Block-attempt candidates

candidate-pool. 7 supported candidate groups; 3 component-only groups.

| Candidate key                   | Existing description                         | Evidence tier | Seconds  | Root travel m | Reason                                                                        |
| ------------------------------- | -------------------------------------------- | ------------- | -------- | ------------- | ----------------------------------------------------------------------------- |
| basketball/scenes/player/2yZsv7 | Lands from raised-arm pose and bends forward | context       | 1.583333 | 4.295584      | Named block event is a classification cue; outcome and timing remain unknown. |
| basketball/scenes/player/24bF6T | Lands and lowers raised arm                  | context       | 1.466667 | 1.126618      | Named block event is a classification cue; outcome and timing remain unknown. |
| basketball/scenes/player/3T5Yr0 | Low steps and arm reach                      | context       | 1.066667 | 1.785035      | Named block event is a classification cue; outcome and timing remain unknown. |
| basketball/scenes/player/ALdsg  | Lands from one-arm reach and steps           | context       | 1.083333 | 0.762479      | Named block event is a classification cue; outcome and timing remain unknown. |
| basketball/scenes/player/3U7ykY | Lands from raised-arm pose and steps         | context       | 1.716667 | 1.346425      | Named block event is a classification cue; outcome and timing remain unknown. |

Component examples only:

| Component key                   | Existing description                | Why it is insufficient                                              |
| ------------------------------- | ----------------------------------- | ------------------------------------------------------------------- |
| basketball/dunking/player/Uq6te | Airborne with both arms overhead    | Backboard-slap cue is not sufficient to identify a defensive block. |
| basketball/dunking/player/Uq6tg | Landing and lowering arms           | Backboard-slap cue is not sufficient to identify a defensive block. |
| basketball/dunking/player/Uq6tf | Lowering raised arms while airborne | Backboard-slap cue is not sufficient to identify a defensive block. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; defensive versus other rim interaction.

### defense.steal — Steal-attempt candidates

candidate-pool. 40 supported candidate groups; 0 component-only groups.

| Candidate key                   | Existing description                    | Evidence tier | Seconds  | Root travel m | Reason                                                                 |
| ------------------------------- | --------------------------------------- | ------------- | -------- | ------------- | ---------------------------------------------------------------------- |
| basketball/steals/player/17ghQT | Airborne with arms raised then lowering | context       | 0.35     | 0.976685      | Steals-bank membership; possession success/failure is not established. |
| basketball/steals/player/3O2Y1o | Crouched stance and raising one arm     | context       | 0.666667 | 0.578308      | Steals-bank membership; possession success/failure is not established. |
| basketball/steals/player/4N1xkH | Landing and bending forward             | context       | 0.45     | 1.210939      | Steals-bank membership; possession success/failure is not established. |
| basketball/steals/player/18dt4U | Crouched stance and extending one arm   | context       | 0.333333 | 0.89182       | Steals-bank membership; possession success/failure is not established. |
| basketball/steals/player/18qVr2 | Crouching into a jump with arms raised  | context       | 0.333333 | 0.24925       | Steals-bank membership; possession success/failure is not established. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; opponent and ball alignment.

### rebound.general — Rebound

component-pool-only. 0 supported candidate groups; 83 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Component examples only:

| Component key                    | Existing description                   | Why it is insufficient                                                |
| -------------------------------- | -------------------------------------- | --------------------------------------------------------------------- |
| basketball/jumping/player/19tnGf | Airborne pose with one arm raised      | Jumping-bank raised-hand motion only; rebound purpose is unconfirmed. |
| basketball/jumping/player/35lSSz | Crouching into a jump with arms raised | Jumping-bank raised-hand motion only; rebound purpose is unconfirmed. |
| basketball/jumping/player/11U0jt | Lowering raised arm and landing        | Jumping-bank raised-hand motion only; rebound purpose is unconfirmed. |

| Requested variant   | Evidence status | Supported groups |
| ------------------- | --------------- | ---------------- |
| left-handed-action  | unconfirmed     | 0                |
| right-handed-action | unconfirmed     | 0                |
| high-ball-contact   | unconfirmed     | 0                |
| low-ball-contact    | unconfirmed     | 0                |

Still needed: ball attachment/release/contact time; action handedness; complete action versus sequence ingredient; rebound versus other jump/reach; airborne/landing sequence.

### defense.boxout — Box out

no-matching-evidence. 0 supported candidate groups; 0 component-only groups.

No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.

Still needed: partner alignment and synchronization; contact time; entry and recovery states.

### reaction.contact — Collision / contact-reaction candidates

candidate-pool. 73 supported candidate groups; 0 component-only groups.

| Candidate key                       | Existing description                      | Evidence tier | Seconds  | Root travel m | Reason                                                                                                         |
| ----------------------------------- | ----------------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| basketball/collisions/player/4JMWOC | Gets up from lying on back                | context       | 1.016667 | 1.070047      | Named collision cue; no partner pairing is supplied. Collision-bank membership; reaction stage is unconfirmed. |
| basketball/collisions/player/2iujhS | Rising from the floor                     | context       | 3.216667 | 1.040568      | Named collision cue; no partner pairing is supplied. Collision-bank membership; reaction stage is unconfirmed. |
| basketball/collisions/player/1EwMnX | Falls backward from crouch to floor       | context       | 0.316667 | 1.00773       | Named collision cue; no partner pairing is supplied. Collision-bank membership; reaction stage is unconfirmed. |
| basketball/collisions/player/2iujhR | Rolling backward on the floor             | context       | 0.783333 | 0.272199      | Named collision cue; no partner pairing is supplied. Collision-bank membership; reaction stage is unconfirmed. |
| basketball/collisions/player/1KPpjR | Stepping with arms extended then lowering | context       | 1.45     | 1.952393      | Named collision cue; no partner pairing is supplied. Collision-bank membership; reaction stage is unconfirmed. |

Still needed: partner alignment and synchronization; contact time; entry and recovery states.

### secondary.bench — Bench / seated movement

candidate-pool. 13 supported candidate groups; 0 component-only groups.

| Candidate key                  | Existing description               | Evidence tier | Seconds  | Root travel m | Reason                 |
| ------------------------------ | ---------------------------------- | ------------- | -------- | ------------- | ---------------------- |
| basketball/bench/player/1zQ0f  | Seated pose with hands near knees  | context       | 0.083333 | 0             | Bench-bank membership. |
| basketball/bench/player/4dDRQG | Seated arm gesture                 | context       | 7.433333 | 0.763036      | Bench-bank membership. |
| basketball/bench/player/2xlsye | Seated gesture with one arm raised | context       | 3.366667 | 0.103875      | Bench-bank membership. |
| basketball/bench/player/1zQ0g  | Seated pose                        | context       | 0.016667 | 0             | Bench-bank membership. |
| basketball/bench/player/1zQ0h  | Seated pose                        | context       | 0.166667 | 0             | Bench-bank membership. |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### secondary.celebration — Celebration / reaction

candidate-pool. 17 supported candidate groups; 0 component-only groups.

| Candidate key                         | Existing description                       | Evidence tier | Seconds | Root travel m | Reason                       |
| ------------------------------------- | ------------------------------------------ | ------------- | ------- | ------------- | ---------------------------- |
| basketball/celebrations/player/38qFQE | Crouching and shifting stance              | context       | 2.5     | 1.273688      | Celebration-bank membership. |
| basketball/celebrations/player/60Woj  | Standing overhead reach pose               | context       | 0.1     | 0.007186      | Celebration-bank membership. |
| basketball/celebrations/player/2LSDN8 | Standing arm gesture and weight shift      | context       | 1.25    | 0.554562      | Celebration-bank membership. |
| basketball/celebrations/player/1ZXlo3 | Standing arm gesture                       | context       | 4.6     | 0.811898      | Celebration-bank membership. |
| basketball/celebrations/player/yI6FS  | Raises both arms overhead then lowers them | context       | 1.95    | 0.210005      | Celebration-bank membership. |

Still needed: entry/exit compatibility; foot placement and root-motion policy.

### staff.gesture — Staff gestures / reactions

candidate-pool. 240 supported candidate groups; 0 component-only groups.

| Candidate key                      | Existing description               | Evidence tier | Seconds  | Root travel m | Reason                                             |
| ---------------------------------- | ---------------------------------- | ------------- | -------- | ------------- | -------------------------------------------------- |
| basketball/bench/staff/1zQ0f       | Seated pose with hands near knees  | description   | 0.083333 | 0             | Existing description names this physical movement. |
| basketball/locomotion/staff/18rJS6 | Stepping and raising both arms     | description   | 0.7      | 0.722692      | Existing description names this physical movement. |
| basketball/scenes/staff/1ERdlQ     | Raising an arm and bending forward | description   | 1.916667 | 2.827859      | Existing description names this physical movement. |
| basketball/bench/staff/2xlsye      | Seated gesture with one arm raised | description   | 3.366667 | 0.103875      | Existing description names this physical movement. |
| basketball/bench/staff/2xly4d      | Seated hand gesture                | description   | 5.366667 | 0.108745      | Existing description names this physical movement. |

Still needed: coach/referee suitability and any signal meaning remain unconfirmed.
