# Gameplay motion library

These catalogs organize the animation library independently of the engine's move list. Each row identifies a clip and its rig, describes the motion, and exposes searchable phases and measured variants. A move added to the engine can draw from the same catalog as an existing move.

| Catalog                       | Player clips |                     Other clips | Total exports |
| ----------------------------- | -----------: | ------------------------------: | ------------: |
| [Basketball](basketball.json) |        2,164 |                       398 staff |         2,562 |
| [Football](football.json)     |        4,120 | 304 hands, coaches and referees |         4,424 |

All exports remain available. The totals include shared or repeated motion, reference poses and short transition pieces. `exactGroup` lets a search show one representative per exact motion group while retaining all file references.

## Basketball engine map

The [basketball engine map](basketball-engine-map.json) connects all 2,562 animation exports to 109 player actions, 18 staff actions, or rig reference uses. It covers all 119 player moves and nine official moves, including the official's opening-tip setup and toss. Each export keeps its file, clip name, rig compatibility, measured variant and any identified phases or close-pose exits.

- Start at `moves` for a player move. `bestFit` selects a source and identifies the specific actor for partnered moves. `markers` and `anchors` show the worker timing and ball contacts. `runtime` lists the live takes, phase windows, and sided variants.
- Start at `actions` for a basketball situation. It links to move names, overlays, scene cues or staff triggers and the measurement that supplies the fit. An inbound pass, for example, can use the same delivery as an ordinary pass. A moving dribble uses the worker’s bounce clock on the arm while the legs follow a locomotion move.
- Start at `clips` to look up one export. Labels distinguish current live playback, staged playback, measured fits, linked phases, candidate moves, components and reference poses. `components` and `motionPools` let you find additional variants without assigning an unconfirmed catch, release or foul to a pose. `compatibleExits` are measured pose matches for assembling sequences.
- `liveOfficials` maps the court's rigged crew to `HoopsFrame.officials`. It gives each signal its worker timing and hand shape, including both thumbs up on a held ball. The separate staff action map retains coach and sideline cues.

The live renderer finds each stride's plant point in the same recorded motion used for
replay and eases off it as the player turns or lifts a shoe. The ten players use their
roster heights and body builds, including after a substitution or in a replay. Hands track
the worker's published ball through holds, dribble pickups, and nearby catch and contest cues.
When a swat, tip, strip, or save actually changes the ball's path, the worker publishes the
touch point and hand separately from the pass or shot. The renderer meets that point and
eases off it during follow-through, including in replay. Airborne catches use both hands
before transitioning into a one-hand finish when the move calls for it.
Paired signals and plays use the worker's contact cue to fit the shared hand or body contact.

Rebuild the live clip pack after editing a binding or a source animation used in live play. The catalog check compares the original GLBs and the packed takes. It checks that every move has a binding with a complete timeline, including reflected tracks for sided moves, and validates event references.

```sh
node scripts/pack-basketball-live-clips.mjs
node scripts/measure-basketball-foot-plants.mjs
node scripts/author-basketball-official-signals.mjs --live
node scripts/build-basketball-engine-map.mjs --write
node scripts/build-basketball-engine-map.mjs --check
node scripts/measure-basketball-foot-plants.mjs --check
```

### Dunks and layups

The [rim finish audit](basketball-finish-candidates.json) lists the source footage considered,
the measures used to join consecutive pieces, and the sequences that reach a valid grip and
land. It records approach, takeoff foot, hand, and the timing of each ball or floor contact.
The game and Player Studio use the generated finish IDs. The binding aligns the footage to
the worker's move markers, including the catch on aerial finishes. The optional banks hold the
windowed motion and the reflected hand variants. They load when a finish is requested.

```sh
node scripts/build-basketball-rim-finishes.mjs --write
node scripts/pack-basketball-live-clips.mjs --finishes-only
node scripts/build-basketball-engine-map.mjs --write
node scripts/build-basketball-engine-map.mjs --check
```

## Live football bindings

The field plays the worker's 135 player moves and nine official moves through the rigged
football models. [The binding](../../components/dynasty/live/players/football-binding.ts) maps
each move to source windows from the full catalog. It aligns measured snap, throw, catch, kick
and paired-contact cues to the worker's ticks. The runtime banks contain those windows and the
reflected sides. The worker owns player travel, possession, ball position and outcomes. The
renderer uses the same animation clocks and selected variants in live play and replay.

Each throw, catch and punt take follows its move's release, secure or strike cue.
The snapper uses the recovered take for the actual alignment with the quarterback.
On throws from a run, the take follows the passer's direction of travel at windup.
The release uses the native cue from the selected right-handed source, including
the dedicated spike. Live play and replay preserve those selections.
Standing high catches use planted reaches. Leaping catches and jump balls also use the
airborne gathers. Walks, jogs, runs and sprints share a stride clock that advances with
distance travelled. Each take supplies its measured stride length and foot plants, which
carry through speed changes.

The recovered Football V2 engine verifies physical contact, admits both roles to an
authored action, and advances through the program's grounded cue. The current engine
aligns both selected takes when the bodies meet, advances their loading poses together as
the carrier leans into the hold, and plays the fall through its landing. A standing whistle
and a third body knocking the lead defender down each release the pair through their own
transition. Replay resolves the take from the tackler's recorded move at contact. A measured
planar curve guides the defender relative to the carrier while the worker owns possession
and the ruling. The grip releases at the authored pair cue. The landed position carries
into the rise, and measured body landmarks choose the recovery clip and starting orientation.
Fallen players can use a solo rise after the whistle when there is time to finish it.

When a block moves, the engaged player's lower body follows its forward, backward or lateral
motion. The step advances with the worker's drive and continues when the block changes leverage.

The renderer reads each supported stride's shoe contact window and finds its landing tick
in the live or replay frames. The planted foot stays on that world point while the root
follows the worker. Loops with unequal starting and ending poses crossfade over the wrap
while preserving the worker's phase. The lineup's height scales the rig and its weight adjusts the body
shape. At close contact, a bounded arm solve brings the hands to the ball, pads or legs
without changing reach, possession or outcomes.

Some bindings adapt a related action. The pump fake reverses a throw's windup and the flag
gesture uses an existing arm motion. More variations are available in the measured catalog.
If the frame puts a held ball beyond its owner's reach, the renderer keeps the published
ball position. One observed case is an overhead catch anchor retained after the receiver
is down.

```sh
node scripts/pack-football-live-clips.mjs
node scripts/measure-football-foot-plants.mjs
node scripts/measure-football-tackle-travel.mjs
node scripts/pack-football-live-clips.mjs --check
node scripts/measure-football-foot-plants.mjs --check
node scripts/measure-football-tackle-travel.mjs --check
```

## Natural action index

Use [Basketball actions](basketball-natural-actions.json) or [Football actions](football-natural-actions.json) to start from a play movement. Each index lists natural actions, ranked candidate and component keys, the required ball or partner context, and links to tested fits. It also counts every export in its motion group and measured variant. A route, for example, can use several stance, acceleration and cut clips with the play supplying its path.

| Evidence        | Meaning                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| Previewed       | The motion, prop or two-player placement was inspected in the browser.                                      |
| Adapted preview | The preview uses an explicit trajectory, lift or blend adjustment.                                          |
| Measured fit    | A sampled rig fit records the selected clips, cue windows, and any required placement, blend, or ball path. |
| Candidate       | A selected clip has a useful body action, and the action context still needs fitting.                       |
| Component       | The full pool contains ingredients for assembling the action.                                               |

Every clip has a measured `naturalProfile` and `naturalActions.group` and `variant`. The variant combines playback form, measured travel pace and direction, and entry posture. Reference poses, staff, and hand layers have their own groups. For an exact-motion duplicate, the group still supplies motion timing while the export keeps its own description and cues.

[Basketball fits](basketball-natural-fit-review.json) record paired positional fits, rim actions, and dribble hand transfers. [Football fits](football-natural-fit-review.json) record tackles, kicks, a drive-to-shed blend, and a downward spike adaptation. [Football placement leads](football-contact-placements.json) give additional front, rear, side and low-contact candidates for the full timing-paired library.

The [basketball measured fits](basketball-measured-fit-review.json) and [football measured fits](football-measured-fit-review.json) bind actions to specific clip keys and record measurements at 60 samples per second. Ball actions give grip times and paths. Movement transitions give the outgoing and incoming sample times, placement offsets, and measured pose gaps. Multi-player fits give each participant’s timing and placement. Use these values as starting placements in the renderer. Landmark clearance checks measure bone positions and leave mesh collision, animation blending at live speeds, and variation across body sizes for gameplay testing.

The [basketball staff fits](basketball-staff-fit-review.json) and [football staff fits](football-staff-fit-review.json) define 18 basketball and 12 football staff actions. They record the model, clip, gesture time, and positioning requirements for coaches and officials. Football uses dedicated coach and referee banks. Basketball uses separate coach and referee models on a shared staff rig.

Each of the 252 current action definitions has at least one fit. That includes 113 football player actions, 109 basketball player actions, and 30 staff actions. The fit selects one usable form per action. The index retains the additional clip and variant candidates for future bindings.

Rebuild the measured fits and indexes with the following commands.

```sh
node scripts/measure-natural-motion-fits.mjs --write
node scripts/gameplay-motion-library.mjs --build
```

## Playback and body-size checks

[Football playback](football-playback-review.json) and [basketball playback](basketball-playback-review.json) check the primary fit for every action at authored speed. Three.js pose samples agree at shared timestamps across 30, 60, and 120 updates per second. A separate Chromium review played representative strides, contacts, and referee signals in real time on the visible models.

Movement checks track skinned shoe surfaces. The results give repeatable support windows, short root-offset curves for keeping the active sole in place, and shoe-aligned transition samples. Apply those offsets in the entry-facing frame, with the documented blend at the ends of each support window. The football walk, jog, run, and sprint use sole-calibrated translation speeds. The basketball walk uses the travel from the selected step clip and needs a transition into its next step.

[Football body-size fits](football-body-size-review.json) and [basketball body-size fits](basketball-body-size-review.json) cover 37 contact fixtures in 148 body combinations. The files include compact, standard and large mesh profiles, tested cue shifts, root placements, and arm targets that preserve bone lengths. The large-carrier, compact-defender shoulder drive uses an alternate lower entry pose. Ball cue and transfer fits account for changes in grip height, including snaps and bounces. The contact checks measure landmarks around the cue. Continuous mesh collision and in-game blending are still part of live integration.

The [basketball staff review](basketball-staff-fit-review.json) binds 30-second and full timeouts, no score, traveling, illegal dribble, the three-point attempt, and the made three. It retains the stop-clock, closed-fist foul, and possession-direction bindings. The 60/75-second timeout begins with clasped hands and ends with both arms extended. The no-score signal begins with crossed forearms. The raised three-finger mesh is available for each hand. These poses were checked against Appendix VIII of the NCAA men's rulebook. [NCAA signal illustrations](https://ncaaorg.s3.amazonaws.com/championships/sports/basketball/rules/men/PRMBB_RulesBook.pdf#page=142)

The [basketball asset catalog](../../public/assets/players/basketball/catalog.json) exposes each signal through `officialSignals`. Load its `model` and the clip from `file`. Apply the clip’s `handMeshes.show` and `handMeshes.hide` lists during playback, then restore the default hand visibility. The signal model uses the existing staff skeleton and its neutral start and end match the standing watch pose.

Rebuild the referee bank and its fit records with `node scripts/author-basketball-official-signals.mjs` and `node scripts/review-basketball-official-signals.mjs --write`. Regenerate the basketball animation inventory if the bank changes, then rebuild the action index and timing.

Run the checks after rebuilding the fits and indexes.

```sh
node scripts/review-natural-motion-playback.mjs --write
node scripts/review-motion-body-sizes.mjs --write
```

## Staged sequences

The [sequence catalog](../../public/assets/players/sequences/catalog.json) links five complete timelines. Each contains actor tracks, clip windows, placements in metres, blends, cues, and authored camera shots.

| Sequence                      | Staging                                                                                                                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `football-between-plays`      | The ball carrier gets up after the whistle, the offense regroups and breaks its huddle, and both teams settle into their next alignment. All 22 players are in the final shot.                                              |
| `football-bench-transition`   | A player jogs to the sideline, walks to the seat, turns, sits, rises, and returns to the sideline. The sequence includes a [sit and rise GLB](../../public/assets/players/sequences/football-bench.glb) with planted boots. |
| `basketball-bench-transition` | The same sideline beats use a trimmed basketball bench clip, with its seated motion reversed for the rise.                                                                                                                  |
| `football-pregame-intro`      | Two 11-player squads jog in and fan into the final lineup.                                                                                                                                                                  |
| `basketball-pregame-intro`    | Two five-player squads enter the court and settle into the final lineup.                                                                                                                                                    |

The [sequence checks](staged-sequence-checks.json) record rig placement, foot heights, seat fit, player spacing, and final camera framing. The preview uses fixed routes and standard player models. Live integration will supply the participants, trigger times, next formation, and bench destinations.

```sh
node scripts/staged-sequence-review/author.mjs
node scripts/staged-sequence-review/check.mjs --strict --write
node scripts/basketball-animation-review/server.mjs
```

Open `http://127.0.0.1:18880/staged/viewer.html?sequence=football-between-plays`. The `sequence` parameter accepts any row in the table.

## Find a clip

1. Start with an action family or a gameplay candidate category. For instance, search `shooting` for shot phases, `dribble.traveling` for moving ball handling candidates, or `tackle.general` for potentially useful contact and fall components.
2. Narrow by phase, description tags and measured fields. Use direction, travel speed, turn angle, pelvis height change and hand elevation to find distinct variations. These describe motion under the inventory's sampling conditions. An in-place running clip may show very little measured travel. Travel direction does not establish handedness, and a hand above the head does not establish ball contact.
3. Check the evidence before assigning a binding. `description` describes a physical movement, `context` uses bank or event associations, and `component` points to an ingredient that lacks evidence for the complete action. `reviewedRoles` identifies clips already checked in the authored basketball sequence. It does not certify their timing against live gameplay.
4. Use `file` and `clip` to load the track on its `rig`. At binding time, check the entry pose and exit pose, timing, and any alignment with the ball or another participant. Group multi-player roles as one variant only after checking them together. Cosmetic variants can share an engine move when their gameplay timing and contact agree.

The `family` field gives each clip a primary category. `usage.roles` gives searchable roles, with `usage.basis` recording how they were assigned. `visual-review` follows an observed pose or sequence. `candidate-screen` follows descriptions, motion measurements, or bank context. `description` records the physical motion. `reference` and `rig-role` identify reference poses and the additional rigs. This role index includes all clip exports.

`actionCandidates` lets a clip appear in several gameplay searches. The `observed-role` tier links a visually reviewed motion to an action it could support. `physicalClues` records short geometric screening windows on a motion group's representative. Basketball `cues` lists named metadata hints. Contact `possiblePartners` links football candidates with closely timed cue samples. A close phase join or cue match is a starting point for placement and timing.

The [visual review](REVIEW.md) summarizes candidates and fit checks. The [ball-flight fits](ball-flight-review.json) give the trial release and receive samples for long snaps and the moving bounce pass. The [two-player football fits](football-fit-review.json) give the crossing handoff, sustained drive and short shed placements. `--use` accepts a role such as `throw.on-move` or a family prefix such as `throw`.

## Example searches

Run from the repository root. Queries default to the player rig. `--natural` uses the rig for the selected action. Use `--role` to browse a staff or hand rig and `--unique` to omit repeated motion in a result.

```sh
# Layup candidates, with fitted release and recovery phases first
node scripts/gameplay-motion-library.mjs basketball --natural finish.layup --timing --limit 6

# All measured refereeing motion families can be queried through the catalog
node scripts/gameplay-motion-library.mjs football --role referee --group referee.gesture

# Staff action fits on the football referee model and basketball coach model
node scripts/gameplay-motion-library.mjs football --natural official.signal-two-arms --timing
node scripts/gameplay-motion-library.mjs basketball --natural coach.bench-rise --timing

# Football rear tackle variants by candidate, then by additional component
node scripts/gameplay-motion-library.mjs football --natural tackle.from-behind --limit 8

# Previously reviewed basketball shot phases
node scripts/gameplay-motion-library.mjs basketball --family shooting --reviewed

# Reviewed basketball passing and receiving motions, including individual pose reviews
node scripts/gameplay-motion-library.mjs basketball --family passing-and-receiving --reviewed

# Other basketball dribble candidates with measurable forward travel
node scripts/gameplay-motion-library.mjs basketball --action dribble.traveling --direction forward --unique

# Basketball landing clips associated with shots
node scripts/gameplay-motion-library.mjs basketball --action shot.general --phase landing --unique

# Football running cycles, including motions authored in place
node scripts/gameplay-motion-library.mjs football --family locomotion --phase cycle --tag running --unique

# Football backward falls that could be used as the reaction half of a tackle
node scripts/gameplay-motion-library.mjs football --action tackle.general --evidence component --tag fall-backward --unique

# Visually sampled football throws in motion
node scripts/gameplay-motion-library.mjs football --use throw.on-move

# Downward pass release and recovery candidates
node scripts/gameplay-motion-library.mjs basketball --action pass.bounce --evidence observed-role

# Football snap motion used for the long-snap preview
node scripts/gameplay-motion-library.mjs football --action snap.long --evidence observed-role

# Explicit basketball bounce cues
node scripts/gameplay-motion-library.mjs basketball --cue ball-bounce

# Football clips with a contact partner lead
node scripts/gameplay-motion-library.mjs football --with-partner

# Football low rearward hand paths for snap screening
node scripts/gameplay-motion-library.mjs football --clue snap.low-backward-hand-path --unique

# Find clips with a starting pose close to the end of an overhead lift
node scripts/gameplay-motion-library.mjs basketball --joins-from basketball/passing/player/1SfbY7 --family passing-and-receiving --unique --limit 8
```

The basketball sequence already reviewed uses separate dribble, gather/receive, push pass, shot preparation, lift, extension, follow-through and landing roles. The catalog links those roles to the exact clips. The [sequence](../basketball-visual-review/sequence.json) records its trims, bridges and authored timing.

The [individual pass and receive review](basketball-pass-review.json) adds six observations as `poseReview` entries. These identify movement useful for variants and note which entry, contact or recovery still needs checking. `reviewedRoles` remains specific to the earlier authored sequence.

## Find a neighboring phase

Use `--joins-from` to search for the next clip or `--joins-into` for the previous clip. The search compares the end and start poses after removing translation and heading, within the same rig. It reports separate positional errors for body landmarks, feet and hands. Use the other catalog filters to limit the search to relevant phases or families.

The [basketball](basketball-phase-links.json) and [football](football-phase-links.json) link tables store the closest matches across the player inventory. They include one representative per exact-motion group, with whole-body positional RMS at most 1 cm and hands and feet each at most 1.5 cm. These are spatial search thresholds for the catalog. Check speed, foot plants, root trajectory, facing and contact before using a link in gameplay.

## Timing data

[Basketball timing](basketball-motion-timing.json) and [football timing](football-motion-timing.json) cover 5,553 exact groups, including player, staff and hand rigs. Each timing range stores the sample seconds and measured value at its minimum and maximum. Hand measures use the ball grip when the rig supplies it. Low-ankle heights use the clip's own minimum. Low-speed ankle windows and peak grip locations give leads for foot plants and ball events. The ball and foot contact fits give the specific times where these were tested.

## Rebuild

```sh
node scripts/screen-motion-roles.mjs
node scripts/natural-motion-timing.mjs
node scripts/gameplay-motion-library.mjs --build
```

The builder reads the [measured inventory](../animation-inventory/README.md), [action evidence](../action-coverage/README.md) and the recorded clip reviews. Asset paths are relative to `public/assets/players/<sport>/`. Measured distances and speeds are in metres and metres per second for both sports. The catalog converts the measured right/up/back frame to right/up/forward for travel directions.
