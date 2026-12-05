# Logic loop and render loop: proposed integration contract

This specification defines how to build a gameplay simulation with temporary characters and integrate future player models and animations. It describes the simulation output, asset requirements and responsibilities of the Three.js renderer.

The goal is to let Claude build gameplay with capsules and a simple ball while the character and animation work proceeds independently. Replacing those capsules should change how the game looks while preserving its rules, decisions and authoritative state. That requires agreement on motion timing and contact geometry as well as an API for sending player positions.

[contract.ts](./contract.ts) contains proposed TypeScript interfaces. [examples.ts](./examples.ts) illustrates basketball blocks and a football paired interaction. The examples illustrate partial payloads. Their identifiers, timings and dimensions are provisional design values.

## 1. Divide responsibility at the simulation state

| Concern          | Logic loop: Claude                                                                  | Render loop and future asset work                                        |
| ---------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Player movement  | Position, velocity, facing, terrain support, jumping, collision resolution          | Display and interpolate the published root; animate the body around it   |
| Decisions        | Rules, AI, ratings, seeded randomness, action eligibility and outcomes              | Display the resulting action and reaction                                |
| Action selection | Choose semantic action, motion profile, start time, rate and interruptions          | Bind that profile to approved clips and evaluate its pose                |
| Ball             | Position, rotation, velocity, possession, attachment, release, catch and deflection | Display the authoritative ball, including attachment interpolation       |
| Contact          | Shared numeric collision shapes, swept tests, contest evaluation                    | Pose characters consistently with the approved contact data              |
| Paired actions   | Eligibility, approach, alignment, shared clock and participant roots                | Play the two approved roles on that clock                                |
| User control     | Validate commands and apply them at a simulation tick                               | A separate browser input adapter converts input into intent commands     |
| Presentation     | Publish facts and events                                                            | Models, materials, animation mixing, camera, lighting and visual effects |

Logic uses ordinary JavaScript objects and numbers. It must run without a canvas, Three.js, skeletons, DOM events or an asset loader. The renderer receives immutable snapshots and never writes simulation state. A renderer animation callback must never decide that a pass was released, a catch succeeded or a play ended.

Physical movement and collision are not optional merely because outcomes use ratings or probabilities. The simulation establishes a valid opportunity first, then evaluates the relevant contest. An animation presents that result within the agreed motion constraints.

## 2. Use one coordinate convention

- Distances are metres, time is seconds, and angles are radians.
- World coordinates are right-handed: Y is up. A character at yaw zero faces **−Z**, with anatomical right at **+X**.
- Positive yaw follows the right-hand rule about Y: positive yaw turns −Z toward −X.
- A character root is the ground reference point between the neutral feet. Its Y includes terrain elevation and any authoritative airborne lift.
- Facing and travel direction are separate. Backpedalling and strafing must not require rotating a character toward its velocity.
- Quaternions use `[x, y, z, w]`, are normalized, and represent active local-to-parent rotations. World poses use the world as their parent.
- Body/contact capsules have a Y-aligned local axis. `totalHeightM` includes both hemispherical ends. A standing body capsule is centred half its height above the ground root.

Each future model must either conform to these conventions or have one explicit import transform. Mesh-specific orientation and scale must not leak into simulation code. Football, basketball and staff may use different rig families; compatibility must be declared rather than assumed.

`bodyScale` uniformly scales the reference body, its collision dimensions and its local motion/contact curves. More substantial changes in limb proportions or reach require a corresponding body profile and compatible motion data. Appearance changes alone must not silently alter collision or reach.

## 3. Share a numeric motion profile before producing final animations

The shared unit is a **motion profile**, not a GLB filename. For example, a semantic action could be `basketball.shot`, with separate profiles for stationary and moving shots. The logic selects a profile because its timing or movement matters to gameplay. The renderer binds that profile to its eventual animation.

Each profile must describe:

| Data                        | Why logic and rendering both need it                                              |
| --------------------------- | --------------------------------------------------------------------------------- |
| Duration and once/loop mode | A common action clock and completion boundary                                     |
| Phases and markers          | Release opportunities, contact windows and recovery timing                        |
| Allowed clock rates         | A bounded way to vary timing without destroying contact alignment                 |
| Root movement policy        | Whether the movement controller or an authored trajectory supplies desired motion |
| Ball-centre anchor curves   | The same ball location while held, gathered or carried                            |
| Contact proxy curves        | Numeric hand/contact positions usable without a skinned mesh                      |
| Interruption windows        | Which requests or contacts may replace the action and when                        |
| Compatible body profiles    | Explicit assumptions about scale, reach and skeleton proportions                  |

Curves are sampled in action-local seconds. Anchor and contact transforms are relative to the character root at that instant. A root trajectory is cumulative displacement and yaw relative to the action's entry root and facing; its rotation must contain yaw only. Profile interpolation is linear position plus shortest-path quaternion slerp. More sophisticated interpolation can be introduced by changing the shared contract and both consumers together.

Use two readiness states: **provisional** while designing motion, and **approved** after the animation binding and numeric data agree. Provisional data lets Claude implement the system before models and clips are produced. Approval can require tuning the numeric data or animation; arbitrary future clips cannot be guaranteed to fit an invented duration or contact path.

Only cosmetic variation may stay entirely inside the renderer. If a variant changes hand timing, release location, reach, root travel or contact timing, it needs a distinct shared profile. A different expression or material need not affect the logic.

### A compact gameplay catalogue

Define a compact catalogue around gameplay needs, then produce sufficient profiles to cover those needs. The logic selects semantic motion profiles, and the renderer resolves their animation bindings.

| Sport      | Initial action families to specify                                                          |
| ---------- | ------------------------------------------------------------------------------------------- |
| Both       | Idle, locomotion, direction changes, airborne movement, contact reaction, fall and recovery |
| Basketball | Dribble, gather, pass, receive, shot, rebound, contest/block and ball protection            |
| Football   | Stance, snap, handoff, carry, pass, receive, blocking engagement, tackle and recovery       |

Each family may need several clips. Handedness, movement and interaction roles can require distinct profiles. Additional actions such as kicking or staff gestures should receive explicit requirements when their gameplay scope is scheduled.

The future animation library can contain more clips than the initial catalogue exposes. Unsupported actions should remain visibly unimplemented in developer diagnostics. Do not silently substitute an unrelated clip and call the action supported.

## 4. One simulation clock controls action timing

Start with a configurable fixed simulation step, initially 60 ticks per simulation second. Derive step boundaries from the integer tick index rather than accumulating display deltas. Fixed steps alone do not guarantee determinism: seeded randomness, stable input/entity/event order and consistent numerical operations are also necessary. Cross-browser bit-identical arithmetic is a separate requirement, not guaranteed here.

Actions use simulation seconds and may have important events within a tick. Their clock contains a reference time, a local time at that reference, and a rate:

```text
localSeconds(t) = localSecondsAtReference + (t − referenceTime) × rate
```

During a declared entry blend, hold the new action at local time zero; its running clock begins when entry ends. Clamp once-only profiles at their duration for pose evaluation. Looping profiles retain unwrapped local time for event counting and use modulo duration only when sampling their pose.

Changing rate requires a new clock reference that preserves the current local time. The renderer must not independently change an action's `timeScale`. For a paired action, all roles use the shared interaction clock.

Logic processes marker crossings in `(previousTime, currentTime]` exactly once. Markers at local zero are processed when the running clock begins, after entry blending if present. Loop marker identity includes action instance, marker ID and cycle number; loop marker times are in `[0, duration)` so the end and start of a cycle cannot duplicate one marker. A marker means an opportunity or scheduled boundary; it does not bypass gameplay validation. The logic may split a fixed step at a release or contact instant, integrate to that instant, apply the event, then finish the step.

For simultaneous events, define stable priority: resolve contacts and interruptions first, then valid release/attachment changes, then completion and action-start housekeeping. Use a stable sequence/actor-ID tie-break within each priority. A just-started action with no entry blend handles its zero-time markers immediately after start; an entry completion handles them when it starts the running clock. Publish the final post-event state for that instant.

Interrupting an action instance cancels all its pending markers, including any scheduled release.

## 5. Treat the ball as its own simulated object

Publish ball world pose, linear velocity and angular velocity in every state. Rules-level possession/control and physical attachment are separate:

- A dribbling player may retain legal control while the ball is physically free.
- A thrown ball is free even though the passer continues a follow-through.
- A catch can attach the ball only when logic approves the contact and possession transition.

An attached-ball constraint names the athlete, action instance and ball-centre anchor, such as `ball.left`, `ball.right` or `ball.both`. These anchors describe the **centre and orientation of the ball**, not the wrist joint. A two-handed anchor is one authored curve checked against both hands, not an arbitrary midpoint computed after the fact.

The simulation samples shared numeric curves to obtain held-ball motion and contact proxies. The renderer samples the same curves at presentation time. Future hand poses and helper sockets must meet those curves within a declared acceptance tolerance. Parenting the visible ball to whichever rendered bone happens to look closest is not an authoritative attachment system.

At release, logic supplies the launch state, using the shared anchor motion plus the chosen launch velocity. At contact, it supplies the deflection or new attachment. Probability/ratings decide eligible contests; geometry and swept contact checks establish when the contest can occur.

### A complete action still permits a block

Before release, a valid block can interrupt the shot, detach/deflect the ball and start a reaction. The pending release on that shot instance is cancelled. After release, the defender may deflect the independent ball while the shooter continues the original follow-through. Neither case requires the ball to be baked into the character animation.

The same principle applies to football: a pass can be tipped independently of the passer's throwing motion, and a carrier's action can be interrupted without a renderer callback deciding the turnover.

## 6. Logic owns root motion and shared contact corrections

For controller-driven locomotion, logic moves the root using its movement controller. The renderer blends and plays the appropriate gait at the published rate.

For trajectory-driven actions, logic samples the profile's desired root trajectory, resolves it against terrain and collisions, and publishes the accepted root. The future animation binding must remove the extracted movement root from the visual pose so displacement is not applied twice. Pelvis bob and local crouching remain skeletal pose; a jump's world lift belongs to the authoritative root rather than a second hidden vertical offset.

Entry into an action has an explicit duration and a frozen previous pose cursor. Both consumers use the same smoothstep blend for shared anchors and contacts. This first design assumes one full-body action per actor. Upper-body layering should be added only with a defined composed-anchor policy; an arbitrary full-body clip is not automatically a safe upper-body layer.

Local visual corrections may improve contact within the binding's declared tolerance. Corrections that move the gameplay root, shift a ball anchor or materially change reach must be incorporated into the shared numeric solution or the binding must be revised. Whole-body lifts hidden inside the renderer would desynchronize collision, ball and feet.

If collision prevents an action from following its approved movement envelope, logic chooses an interruption, alternative profile or permitted adjustment. The renderer must not teleport a player through an obstacle to rescue an animation.

## 7. Paired actions require coordinated roles

A tackle, blocking engagement or other paired interaction needs a definition that names both role profiles, entry offsets and facing, timing, permitted relative speed and alignment tolerances.

1. Logic checks eligibility and chooses a compatible pair definition.
2. Actors approach and align through normal collision-aware movement.
3. Logic verifies entry tolerances, starts an interaction instance and publishes its world anchor, shared clock and roles.
4. Role trajectories drive desired movement. Logic continues publishing each participant's authoritative root.
5. Both roles complete or interrupt according to the interaction rules.

The renderer plays the approved roles against those roots and the shared clock. A probability check alone does not justify snapping two characters into alignment. If alignment fails or no compatible role pair exists, logic must choose another supported behavior or cancel the attempt.

Paired motion needs validation as a pair: body sizes, entry transforms, contact timing and exit positions. Two individually plausible clips do not prove that they make a valid tackle together.

## 8. Publish frames that preserve important transitions

`RenderFrame` is a complete immutable post-state snapshot, not a collection of mesh mutations. Publish one at each tick boundary and at critical transitions such as release, attachment, deflection, action replacement and interaction changes. Coalesce changes at the same simulation time into one final post-event frame.

Frames carry a match ID, monotonically increasing sequence, simulation time, tick index, actor states, ball state, interactions and ordered events since the previous frame. A transition between tick boundaries uses the index of the last completed tick. At a tick boundary, process events and coalesce into that boundary's post-state frame. Events are presentation facts; logic has already applied their effects.

The renderer buffers the stream and displays a slightly delayed simulation time, initially one tick behind. `ClockSync` maps the simulation clock to host monotonic time for presentation scheduling only. A clock update must not jump past unconsumed critical frames. Logic never reads rendering or wall-clock time to decide an outcome.

- Interpolate continuous root transforms between bracketing frames; use shortest-path yaw interpolation. Velocity-aware interpolation can be added where it preserves contact boundaries.
- Apply action IDs, possession, attachment and interaction changes discretely at their recorded times. Never interpolate an identity or an outcome.
- Evaluate a pose from its action clock, rather than relying on accumulated render-frame deltas.
- For an attached ball, evaluate its shared anchor against the interpolated actor root. At emitted frame times this must agree with the authoritative ball pose within the shared tolerance.
- For a free ball, interpolate within one uninterrupted flight segment. A new `flightId` starts a new segment; never smooth through a bounce or deflection across that boundary. Contact resolution must issue a new segment ID even when possession is unchanged.
- Mark teleports and resets explicitly in `discontinuities`. Never blend through them.
- At a stream gap, hold the newest available state. Do not invent a release, contact or free-ball future while waiting for simulation.

Consume presentation events once in sequence when display time crosses their timestamp. Their effects may be skipped or shortened after a long display pause; their gameplay effects cannot be skipped because those already belong to logic. A new match clears interpolation buffers and event history explicitly.

Main-thread and Worker transports exchange ordinary JavaScript objects containing state and events. Start with a readable full-state stream; any later batching or packing must preserve its state semantics and event times.

## 9. Requirements for future models and clips

The asset-production handoff should require standard GLB models and animation clips with:

| Requirement        | Acceptance condition                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| Character rig      | Declared rig/body compatibility, consistent bind pose, skin weights and canonical import transform  |
| Independent actors | Separate skeleton/pose state per actor; geometry and compatible materials may be shared             |
| Movement root      | An identified motion-root node, distinct from local pelvis animation, with extraction/removal rules |
| Ball sockets       | Explicit ball-centre helpers for each supported anchor, validated against visible hands             |
| Clip binding       | Semantic profile ID mapped to clip(s), with an explicit action-time-to-clip-time map                |
| Timing             | Phase, release, contact, interruption, entry and exit behavior agrees with the shared profile       |
| Contact data       | Numeric proxy curves and declared maximum anchor/correction error in metres                         |
| Grounding          | Correct scale, root height, grounded poses, jump lift and terrain assumptions                       |
| Pair roles         | Both roles validated together over supported body sizes and clock rates                             |
| Materials          | Sport-appropriate appearance inputs kept separate from gameplay identifiers                         |

A semantic action may bind to one complete clip or to several internal segments. Sequence assembly stays inside the binding: the simulation sees one action clock, one root policy and one set of approved markers. Segment boundaries must not introduce pose, velocity or anchor jumps. Compatible crossfades and time mappings are production work, not something Three.js infers from filenames.

An `AnimationMixer` can evaluate the skeletal tracks, but the renderer must sample them from simulation-derived action time. Ordinary `InstancedMesh` is not sufficient by itself for independently animated skinned actors. Shared geometry/textures and suitable skinned rendering techniques should be considered during implementation, then checked with full lineups and representative interactions.

Establish asset budgets through full-scene measurements on target devices, considering visible quality, skeleton cost, draw calls and texture memory.

## 10. Startup and capability checks

Before a match begins, choose a motion set and prepare its declared core render bindings. Validate body/rig compatibility, required action coverage and pair definitions. Surface missing bindings as explicit developer diagnostics.

`RendererPort.prepare()` loads either an explicitly selected placeholder presentation or approved skinned bindings. It must finish before starting that presentation session. `ingest()` receives frames and clock samples; `render()` samples presentation state; `dispose()` releases presentation resources.

Placeholder mode should still sample numeric ball anchors, roots and contact proxies, so it exercises the same boundary as the future skinned renderer. It does not need visual hands to simulate their shared proxy shapes.

Loading completion and visual readiness must never modify RNG, action duration, eligibility or outcomes during a running match. If final motion approval changes timing data, update the shared profile and validate the gameplay trace deliberately. Do not hide that change in an asset loader.

## 11. Implementation and acceptance plan

### Claude: build the logic loop against placeholders

Implement fixed-step simulation, seeded decisions, command application, authoritative roots, collisions and independent ball state. Add the action lifecycle using provisional motion profiles, marker processing and cancellation. Publish the proposed frame/event stream. Use simple capsules, contact-proxy debug shapes and a ball to inspect the simulation.

Begin with a basketball pass/receive/shot/block fixture and a football snap/handoff/carry/tackle fixture. They exercise held/free ball changes, release timing, interruption and paired contact without needing a large animation catalogue. These are integration slices, not a substitute for the eventual complete rules of either sport.

### Render and asset work: build the matching presentation

Implement the renderer port, snapshot buffer, presentation clock and placeholder adapter first. Define the core semantic profiles with gameplay, then produce and approve model/clip bindings for that same small set. Add shared-root playback, ball sockets and paired-role playback before expanding the catalogue. Keep unsupported actions explicit throughout.

### Acceptance checks before calling the swap complete

| Check                              | Required result                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------ |
| Headless vs placeholder vs skinned | Same simulation trace for the same seed, commands and shared motion set                    |
| Different render schedules         | Zero, 30, 60 or 144 display frames per second do not change logic results                  |
| Pre-release block                  | Interrupted action is cancelled, ball changes state once, no subsequent release from that instance                   |
| Post-release block                 | Ball trajectory changes independently of the shooter's continuing motion                   |
| Dribble/control                    | Physical free/held transitions do not accidentally clear rules-level control               |
| Loop markers and pauses            | Each eligible marker fires once per cycle despite display-frame skips                      |
| Root motion and jumping            | World displacement/lift is applied once, with correct grounded contact                     |
| Attachment                         | Shared anchor, world ball and visible hand/socket agree within the approved tolerance      |
| Paired action                      | Entry limits are respected and both roles use the same interaction clock                   |
| Reset and discontinuity            | No interpolation across teleports, match changes or deflection boundaries                  |
| Missing capability                 | An explicit diagnostic appears; visual loading does not choose a different gameplay result |

The immediate deliverable for Claude is the shared profile data and state/event contract, not final meshes. The immediate deliverable for asset production is a small, validated set of motion bindings that matches that contract. Expansion follows demonstrated end-to-end interactions rather than an inventory of unconnected animations.
