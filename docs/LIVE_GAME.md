# Live game

The end goal for both sports is a game you play: you control a player on the field or court
while everyone else runs the play. This file is the plan for it. The contract every part builds
against is in `lib/dynasty/live/`: `core.ts` is what both sports share, and `football.ts` and
`hoops.ts` add each sport's moves, buttons, playbook and results. The engine core runs on it:
`run.ts` is the shared runtime, `football-engine.ts` and `hoops-engine.ts` each sport's engine.
Football plays from the playbook in `lib/dynasty/plays/`; `hoops-plays.ts` holds basketball's
first sets in the contract's shape.

## Two engines, one game

- The **ratings sims** (`football.ts`, `hoops/sim.ts`) stay. CPU against CPU games, sims of
  your own games and every season need them, because they play a full game in milliseconds.
- The **live engines** play a stretch at a time on a fixed tick with every player moving.
  They run when a person plays.
- In each sport both engines read players through the same skills (`ratings.ts`,
  `hoops/skills.ts`), call from the same playbook and credit the same box score, so stats,
  standings, recaps and the broadcast don't care which engine played. Each is tuned to real
  college games, not to the other: both come out like real box scores on average, and so like
  each other.
- Both sports run on one live core: the same tick, frames, inputs, move kinds and engine
  interface. A fix to the core fixes both.

## The shared core (`core.ts`)

- **Time.** The engine moves in whole ticks, `TICK_HZ` (60) a second. The screen keeps its
  own loop on `requestAnimationFrame`: it adds real time to an accumulator and asks for one
  engine tick for each `TICK` in it (at most `MAX_CATCH_UP` a frame), then draws between the
  two newest frames. Away from online play the ticks run on the game's own worker (the live
  worker, below). The game plays the same on a 60 Hz phone and a 144 Hz monitor.
- **Positions:** x along the field or court (0 the middle), z across, y height, in the unit
  the sport's 3D scene already uses.
- **Engine to screen, every tick:** a frame with every player (spot, lift, facing, speed, their
  move with its cursor, instance and blend, its partner, ball control, controlled or not), the
  ball, the clock, plus that tick's events (with ids) for sound, crowd, captions and cameras.
- **Moves** are everything a player can be doing, and each sport's list is its animation clip
  list. A loop repeats and blends by speed. A once move plays over its ticks within its supported
  rates, so clips fit the game, never the reverse. A
  pair starts both players on the same tick once they line up. Their motion data is below.
- **Person to engine:** an `Input` each tick per side: the stick already turned into field
  terms, held buttons as bits, and a tapped player. Whole numbers, so online play sends them as a
  few bytes.
- **One stretch:** a setup in, a result out that the sport's box score already understands.
  `save()` and `restore()` let online play rewind and replay.
- **Same on every device:** whole ticks, luck only from the stretch's seed, `det-math.ts` for
  anything past + − × ÷ and square root.

## Animation and motion data

- **The engine decides, the screen shows.** Movement, collisions, the ball, possession, when
  every action happens and how it turns out belong to the engine. No animation ever triggers
  anything in the game.
- **Motion data the engine reads without models.** Every move carries its numbers: markers in
  local ticks (release, transfer, secure, contact, gather, leave, land, plant), reach and
  contact shapes with their windows, where the ball sits in the hands (named anchors with the
  hand), the root travel the move carries (a juke's sidestep) and how far it may be pushed off
  it, supported playback rates, the blend in, until when the player may cancel it, and a hold
  range for held buttons (a jumper's set point). Clips are made to match these numbers, so
  swapping box players for skinned ones never changes a result. A different timing, reach or
  travel is its own move, even if it shares a clip.
- **Root.** `y` is lift above the ground (a jump or a dive), 0 when grounded. Crouching and
  lying down are the pose. The engine applies travel and lift once; the screen never adds root
  motion from a clip.
- **Cursor and instance.** Each player publishes where he is in his move and a count that goes
  up with every new move, so markers fire once (once per cycle for loops) and the screen knows
  the phase of loops, other rates and held shots. Blends in progress are published too, with the
  outgoing move's cursor, side and instance, so the screen holds exactly the pose it left.
- **Order on one tick:** contact and cancellations, then releases and transfers, then moves
  that finish. A cancelled move's pending markers never fire. Contact can break any move.
- **Ball in hands.** Each move lists ball keyframes: at a keyframe's tick the ball is
  exactly at that anchor, and between keyframes it eases from one to the next in the player's
  own frame, so it never jumps. Before the first keyframe it eases from where it sat when the
  move began. A loop that keeps possession holds the ball at its anchor for the whole cycle.
  Every release has a keyframe on its release tick, which is the release point. A
  handoff has a keyframe on the transfer tick in both moves, and at the pair's lineup offset the
  two anchors are the same point; the contract test checks it. Anchors are for a player of
  average size and the engine scales them by height.
- **Loop timing.** Every move has `ticks`: for a loop, one cycle. A standing loop advances one
  tick a tick (a one-second cycle unless it names another). A moving loop names the speed its
  cycle was made for and advances by speed over that; past its supported rates the engine moves
  to the next loop (walk, jog, run, sprint), whose rates overlap, so feet never slide. A loop's
  cursor counts up without wrapping; its phase is the cursor modulo the cycle. The dribble runs on
  its own clock (`DRIBBLE`): a bounce takes 30 ticks in place, down to 18 at a sprint, and the
  frame publishes the last push, the bounce length and the hand.
- **One clock for the game.** Ticks count from the opening kickoff or tip and never reset; every
  snap or stretch starts on the tick the last one ended. Moves, blends and cursors carry across a
  boundary untouched.
- **Basketball restarts.** After a make, an inbound or free throws, the next stretch starts from
  the last frame: every player keeps spot, facing, move, cursor and blend. The restart decides the
  ball: it goes to the team and spot it names on a new segment, and the inbounder, shooter and
  lane players walk to their spots. The game clock follows the rule for the restart: after a
  make it keeps running, except in the last minute of the second half and of overtime, when it
  stops until the ball is touched in bounds; after a whistle it is already stopped and starts on
  the touch. After a timeout, a substitution or a new period, players start in their set spots
  and the screen cuts.
- **Ball.** Its position is the truth whether free or in hands. `holder` is who it is attached
  to, `controller` who controls it (still the dribbler while it is on its way to the floor),
  `anchor` where it sits in the hands, its velocity, and a `segment` that changes on every
  release, attachment, bounce, deflection or reset. The screen works out spin from velocity and
  segment, and never blends across a segment change.
- **Pairs and engagements** (tackles, blocks, handoffs, charges, screens, box outs) start only
  when the two players line up within the move's alignment rule; otherwise the engine picks
  another move. Both moves start on the same tick and share their contact or transfer tick,
  and each rule names the moves to exit into when contact breaks.
- **Rewind.** Save and restore carry cursors, instances, pending markers, blends, pairs and the
  ball's segment. Events carry ids that stay the same across a replay, so a rewind never plays a
  sound or a graphic twice.

## Players and animation (the model and animation contract)

What each sport's rigged players and clips must be so the screen shows exactly what the engine
decides. The contract and its check are `lib/dynasty/live/clips.ts`; the scenes' one interface is
`components/dynasty/live/players/renderer.ts`. Both read the moves as they stand, so the move
lists can grow without the contract changing.

- **Two sports, two of everything.** Football and basketball each have their own body, rig, clip
  library and binding. No clip is shared. The sports share only the scene interface and this
  contract, and the engine never names a bone.
- **The scene interface.** `draw(before, now, k)`, `opacity`, `outline`, `recolor`,
  `setHeights`, `body(slot)` and `ballMesh`. The field and the court call nothing else, so the
  box players answer it today and the rigged players replace them with no scene change; the box
  players are then deleted.
- **The binding** is the only place a rig's node names live: the movement root, pelvis, head,
  spine, feet and hands; a ball-centre helper for every anchor (a socket where the ball's centre
  sits, never the wrist bone); the points that make each move's reach; the contact points on
  both players for every pair and every engaging loop (and the partner's move for a loop); body
  capsules and limb ends; each left node's opposite; which clips are mirror-safe; every move's
  clips; a hold pose for every anchor a move ends on (the upper body over a loop's legs); and the
  sport's other overlays (basketball's dribbling arm).
- **Clips.** glTF binary (GLB), meshopt geometry and animation, KTX2 or WebP textures. One clip
  per move at least; variants share the move's timing, reach and travel. A sided move has
  authored left clips, or its right clips mirrored when every one is mirror-safe. No bone count
  is assumed: a binding supports whatever rig it is given.
- **How the screen plays them.** The movement root is pinned to the engine's root (the engine
  applies travel and lift once). The variant comes from the player's id and the move's instance
  (`pickClip`), so every device and replay shows the same one. Each AnimationMixer action's time
  is set from the cursor (`clipTime`: a loop's phase, a once move's place) and its weight from the
  blend (`blendWeight`, the ball's smoothstep). If another transition interrupts a blend, the
  renderer reconstructs all the poses that still had weight from the published frame history
  (`framePoseLayers`). This also handles several move changes on the same tick. Players and
  officials use the same history in live play and replay, and the mixer adds no time of its own.
- **Basketball finishes.** Players carry separate dunk and layup preferences. The worker picks
  the finish family from the approach, available space and reach, then fits a take to the
  gather. Preference, finishing ratings and the available hand affect that choice. The worker
  records the take and hand on the move instance for live play, rollback and replay. All takes
  in a family share its takeoff, release and landing ticks. The browser loads the recorded
  motion in separate banks and uses the same take timeline in the Player Studio.
- **Blend spaces.** A binding can mix the clips for its moving loops by the player's speed and
  the way he moves against the way he faces (`spaces`, `spaceWeights`), so speeding up or
  drifting sideways flows instead of switching clips. The engine's move still sets the phase:
  every sample plays at the same share of its cycle (`spacePhase`) and leads with the same foot.
  A blend carries the velocity the player left with, in his own frame (`Blend.vel`: forward and
  right), so a replay that starts mid-transition gets the outgoing space's weights back from the
  frame alone (`blendSpaceFrom`). The screen holds the outgoing weights from it live too, so live
  and replay show the same pose.
- **IK after the clip.** Each leg and arm is a named two-bone chain (`chains`, `twoBone`). A
  planted foot is held where it planted until the clip lifts it (`FootLock`), and the hands are
  pulled onto the ball when it is within a few centimetres of its helper (`handPull`), so small
  mismatches never show as skating feet or a ball floating off the hands.
- **Frames.** A clip is read in the player's own frame (forward, up, right) in the sport's unit at
  average size, every node relative to the movement root on the same tick. Anchors are not
  mirrored by side; reach, travel and alignment offsets are.
- **Officials.** Each sport's officials have their own move list (`OFFICIAL_MOVES`: standing,
  running with the play, the flag and each signal), their own body and rig, and their own clip
  library and binding. Each frame carries them (`officials`, the shared `OfficialFrame`: the
  same move, cursor, instance, blend and side as a player, plus `aim` for a signal that points),
  so they are picked, timed, blended and checked exactly like players: `checkClips` runs on
  their library against `OFFICIAL_MOVES`. The scenes draw them through `OfficialRenderer`.

### The clip check (`checkClips`)

Run on each sport's built library against its moves; a clip that fails never ships. Tolerances
are in metres (`TOLERANCE`).

| Check | Fails when |
| --- | --- |
| Coverage | A move has no clip, a clip plays no move, a binding name is not on the rig, an anchor has no helper, an anchor a move ends on has no hold pose, an engaging move has no contact points |
| Skinning | A skin joint is not on the rig, or a vertex is unweighted, weighted to no joint or not summing to one |
| Targets | A track aims at a node the rig doesn't have, or the pelvis isn't animated |
| Length | A clip is not its move's ticks long |
| Root, travel, lift | The movement root moves under a stick move, strays from a travel path past its slack, leaves the lift's arc between leave and land, or turns |
| Pelvis | The pelvis goes more than 0.3 m off the root across the ground (it may bob and sway) |
| Loop and feet | A loop's last pose misses its first, or a planted foot slides at the loop's speed |
| Ball | The anchor's helper is off it at a keyframe, off the eased path between, or off the last anchor after it; a loop that keeps the ball (triple threat, protecting the ball, down on the ground) leaves its anchor on any tick; a hold pose or overlay leaves its anchor |
| Reach | No reach point is inside the sphere on any tick of the window, not only at secure |
| Contact | Placed at the alignment, the contact points come apart anywhere from contact to the end, or the bodies pass through each other before contact |
| Body | A hand or foot passes into the body |
| Transition | Over a chained move's blend (chains from the engine's logs, and every broken contact's exit), the ball helper jumps or a limb passes into the body |
| Space | A blend space's samples don't cover every speed its moves run at, or a sample travels, misses its own loop, slides a planted foot at its own speed and heading, or leads with the other foot |
| Chain | An IK chain's joints aren't on the rig or aren't one chain, or a clip stretches one of its bones |
| Mirror | A clip is mirrored without being mirror-safe, its opposites don't name each other, or the mirrored copy fails any check on its own |

`tests/live-clips-contract.test.cjs` builds a reference athlete from each sport's motion data
alone (`tests/live-clips-reference.cjs`), checks that it passes over every move, and breaks one
thing at a time to show each check catches it. Each sport's own clip check runs the same function
on the built models once they exist.

## Football (`football.ts`)

- A stretch is one snap. Yards, the broadcast stadium's field coordinates. 22 players: slots
  0–10 the offense, 11–21 the defense.
- About 110 moves: stances, running, the exchange, throws, catches, carrier moves, blocks and
  rush moves, tackles paired with their falls, kicks, after the whistle.
- Buttons: snap or tackle, sprint, switch, juke, spin, stiff arm, truck, hurdle, slide, catch,
  protect or strip, receivers 1–5, throw away, power and finesse line moves (six rush moves with
  the stick), fair catch.
- Playbook (`lib/dynasty/plays/`): a formation and every player's assignment (routes with legs
  and breaks, blocks and pulls, protection slides, carries with reads, drops and progressions,
  option reads, rush gaps and twists, man technique, zones with match rules, blitzes, run fits,
  kick coverage and return lanes). Concepts are written against receiver numbers (S1 the widest
  to the strength, W1 the widest away, B the back) so one concept fits every formation that has
  the numbers it needs; formations are drawn with their strength to the right. A defensive call
  is a front, a coverage and an optional pressure; `alignAgainst` lines it up on the formation it
  faces. `playbook.ts` works out the summary the ratings sim reads from the assignments, and the
  call sheet draws each play from them (`components/dynasty/play-art.tsx`).
- Lineups are keyed by spot (QB, LT … for the offense, E, MIKE, LC … for the defense, K, P, L1 …
  for a kicking unit), so the engine knows who runs each assignment.
- Result: the same `PlayEvent` the ratings sim writes, the seconds it took and whether the
  clock stopped.

## Basketball (`hoops.ts`)

- A stretch runs from a restart (the tip, an inbound, free throws) to the next dead ball.
  Steals, rebounds and blocks change possession without stopping it. Meters, the arena scene's
  court. 10 players: slots 0–4 home, 5–9 away. The frame also carries possession, the shot
  clock, the period, the score and team fouls.
- About 100 moves: stances and slides, dribble moves, every shot type from the free throw to
  the alley-oop dunk, passes and catches, contests, blocks, steals, charges paired with the
  collision, screens paired with the man screened, rebounds and loose balls, fouls, the tip and
  dead balls.
- Buttons: shoot, pass, lob, sprint, switch, crossover, spin, step back, euro step, hesitation,
  post up, call a screen, teammates 1–4, steal, jump, take a charge, foul, hands up, timeout.
- Play sets: where the five start and the steps that follow (cuts, screens, rolls and pops,
  hand-offs, post entries), each started by a trigger or a read (under, over, switch, help).
  Defenses: man with screen and help rules, zones by spot, presses with traps.
- Result: box score credits by stat slot, the seconds used, each player's energy, and the
  next restart.

## The engine core (built)

- **Runtime (`run.ts`).** Every player is a body that steers toward where he wants to be within
  the top speed, acceleration and turning his skills give him, so a hard cut costs speed, and a
  move with its cursor, instance, blend and markers. Moving loops follow speed (walk, jog, run,
  sprint, backpedal, shuffle or slide) inside their supported rates. Bodies push apart by
  weight. The ball is held at its anchor and eases between keyframes, or flies on an exact arc
  from its release. Luck is one number in the engine's state, so `save()` and `restore()` replay
  a stretch exactly, event ids included. The screen's loop (`pace`) turns real time into ticks.
- **Football (`football-engine.ts`).** Runs each player's assignment from the play: zone and
  stalk blocks that start once blocker and defender line up, the gun snap in flight, the mesh
  where the quarterback rides the back until the exchange, the back pressing his aim point,
  reading the line for his lane and bending away from tacklers, rush gaps, zones with run fits,
  pursuit, and tackles that start from the one that fits how the two are facing. Who wins a
  block, when a defender sheds, whether a tackle holds and whether the back jukes come from
  the players' skills. A snap ends in the ratings sim's `PlayEvent` with its credits.
- **Basketball (`hoops-engine.ts`).** The inbound, the dribble on its own clock, the handler
  reading the floor (shoot, pass, drive or probe as his skills and the shot clock say), the set's
  spots off the ball, man defense with help, the contest or block rising to meet the release,
  passing lanes, rebounds off the iron and loose balls. Every shot is the shooter against the
  defender on him, decided at the release. A stretch ends at a dead ball with box score credits,
  the next restart and the last frame for a quick restart.
- **Box players (`components/dynasty/live/box-players.ts`).** The frames drawn as boxes on the
  broadcast field and in the arena. `scripts/live-sample/render.cjs` records a clip of either
  sport.
- **The person's players (`run.ts` pads).** Each side's pad lives in the engine's state: the
  player it steers, the stick and the buttons held and pressed. An input counts only on the tick
  it names and only for its own side; the stick is cut to whole numbers within ±100, buttons to
  the sport's bits, and a tapped player must be one of that side's own, so a bad input plays the
  same on every device. A side with no input stands still. Control goes with the ball: the side
  that gains it steers the new holder, the side that loses it steers its nearest player, on the
  same tick the ball changes hands; the switch button picks the nearest player on defense. The
  person only moves his player and presses buttons, and the AI never steers a controlled player,
  except basketball's idle help: a defender whose person has touched nothing for half a second.
  Scripted moments stay scripted: the quarterback through the mesh, the inbounder before the
  inbound, a receiver while the pass is on its way.
- **Moves keep their word.** A move can be left only when it loops, has finished, or is still
  before its `cancelUntil`; contact (a tackle, a broken tackle, a fall on a loose ball) is the
  only thing that cuts one short. A jump is a real arc between its leave and land markers, and a
  body knocked out of the air falls. Hands take the ball only inside the move's reach at its
  secure marker, and they take it where they meet it: the ball eases from there to the move's
  next keyframe, so a catch, a rebound or a gather never snaps it. A shot or a drive from the
  dribble brings the ball to the chest first, then up.
- **Rewind is complete.** All the setup the engine needs after the start lives in its state, and
  the clocks count whole ticks, so `save()` into a fresh engine and a rollback with other inputs
  both replay exactly. Event ids are the tick and the event's place in it, unique for the game.
- **Dead-ball rules.** Football: a ball nobody holds is loose, and the first player on it falls
  on it; a ball out of bounds goes to the offense. A carrier down in his own end zone is a
  safety, and a defender who recovers there scores. Basketball: out of bounds goes against the
  last touch, an inbound has five seconds, and whether the clock runs through a make is decided
  at the make. A stretch hands the next one its last frame and bodies (`Carry`) for a quick
  restart.
- **Not yet.** The play-by-play agreement with the ratings sims belongs to the agreement track.

## The live worker (built)

Single player and practice run the live engine off the page, so its ticks and its garbage never
cost the screen a frame.

- **One worker per live game** (`football-worker.ts`, `hoops-worker.ts`), started with the game
  and ended with it, apart from the dynasty worker: each has its own memory and garbage
  collector, so a game never waits on the dynasty's collections or the other way round.
- **Everything the engine plays runs there**: each live snap or stretch, Sim to Half and Sim to
  End, and football's warm-up (the staffs' worth tables for the next snap, then the practice snaps behind the
  pregame, so the engine's code is compiled in the worker's own context). Warm-up goes in short
  slices, newest first, and only while no snap or stretch is live.
- **The page keeps the person and the picture**: the devices (gamepads can only be read there),
  the input builders, the camera, the scene, the HUD and the sheets. It paces the ticks with
  `pace`, samples one `Input` for each tick it asks for, stamped with that tick, and sends them
  all in one message; the worker plays them as they come and sends back each tick's frame,
  events and the inputs it played. The page draws between the two newest frames by the time
  since the newest came. A press costs about one frame more than playing on the page did.
- **No press is lost.** The page never asks for more than `MAX_CATCH_UP` ticks ahead of the last
  frame back (`LiveLink.room`): a worker that falls behind slows the game rather than skipping a
  tick a press was sampled for.
- **The game state stays on the page.** Football's `LiveFootballGame` and basketball's
  `HoopsGame` stay there and apply each result; the worker gets a stretch's setup and hands back
  its end (football also the engine's saved state, which the page restores, so the game reads
  the same last frame as before). The game's jobs (`simming`, `replaying`, `finishing`) are
  generators that yield each stretch to play: on the worker through `LiveLink.drive`, on the page
  through the sport's own `drive`, the same game either way.
- **Online stays on the page.** Netplay rewinds and replays its own engine every frame; it
  moves when online play is next in scope.
- **Kept test** (`tests/live-worker.test.cjs`): a worker on the test's own thread, late by a
  frame or two, gives every frame, event, input and result that stepping on the page does, in
  both sports; the page never samples past the room; the sims and a game played again from its
  record come back the same; warm-up never touches the game and waits on a live snap.

## Football AI (built)

Every play in the book runs live with nobody at the controls: runs, play action, dropbacks,
boots and rollouts, screens, run-pass options, every option read, sneaks, kneels and spikes.

- **The read before the snap.** The offense reads only where the defense lines up, so a
  disguise fools it. The quarterback counts the deep safeties (two high or one) and each side's
  men up on the line against its blockers: a side with more is a blitz, and its hot routes
  convert and go first in the progression. A run-pass option counts the box against his
  blockers; a choose play starts on the side with fewer defenders over the receivers.
- **Protection.** The line counts the rushers together, left to right, and hands them out in
  order to the linemen (a slide looks a gap toward its side), so the man left over is on the
  far edge for a back. A lineman locked on keeps his man; one with nobody helps inside. Each
  sets at his depth across from his man and lets him come, mirroring his moves across, then
  rides him once engaged. Backs and tight ends pick up a free rusher or release into a
  check-down. Play action steps up like a run first, a boot pulls a guard to the edge, and a
  screen set gives ground and lets its man go before leading the screen. Who wins comes from
  pass blocking against pass rushing and the rush moves.
- **Routes.** A receiver runs his route's legs from his own alignment, gearing down into a sharp
  break by how good a route runner he is and turning early into a round one; a leg is done when
  he reaches its end or runs past it. Press (a man lined up on him) and two high are seen at the
  snap; man or zone he reads at the top of his stem (a defender running with him is man), and
  his route breaks the way the read says. Option routes break away from leverage. A route back
  to the passer stops at its end, one across the field settles in the grass a few yards on, and
  anything vertical keeps going. Backs check for the blitz before releasing late, and a screen
  back sells the block where he stands; either leaves his block when it is time to go.
- **The passer.** He drops or rolls to his launch point (carrying out the fake on play action)
  and sets there, or wherever he is when the drop's time is up. Then he works his reads in
  order: a full look once a route is far enough along to throw (faster with a better read of the
  field), waiting on a man still on his way, and moving on from one held up in a block. He
  throws when a man will still have room when the ball gets there: the defenders' reach to the
  catch point at their speed after a reaction, and the defenders under the throw's line who
  could get a hand on it. How far off he reads each man holds for a glance. A screen goes once
  the back is at the end of it unless a defender sits on it, and nobody is thrown to so close
  that the ball beats his hands. The need for room falls as the rush closes and as he holds it;
  past his reads he takes the best man open anywhere. He steps up or slides away from a free
  rusher, scrambles through the crease in the line he reads as most open, and once he has held
  it too long he leaves the pocket to throw it away. A sack is the passer down while looking to
  throw; at the mesh of a run it is a tackle for loss.
- **The throw.** He leads the receiver to where his route will take him when the ball arrives,
  away from the nearest defender, short past his range, and off by his accuracy at that depth,
  more with a man in his face or on the move. Arm strength sets the ball's speed and range; a
  deep ball gets more air to drop in over the coverage.
- **The catch.** The receiver runs to where the ball comes down at the speed that gets him there
  as it does, and picks the catch its height and his path need (low, chest, high, a leap, over
  the shoulder, a jump ball, a dive). Hands close only inside the move's reach. Uncontested, his
  hands decide it; with a defender there, contested catching against ball skills decides a
  catch, a pick or a breakup. A defender arriving with him swats through his hands, or up at a
  high ball. On its way the ball can be tipped or picked by any defender it passes within reach
  of (likelier if he saw it thrown), and a defender who can't get to the catch gets under the
  throw if he can. A ball knocked away stays live for anyone, the receiver it was thrown to
  included, and one caught out of bounds is no catch.
- **Coverage.** Man defenders see their man's moves a beat late (shorter the better they cover
  against the better route runner), pressing, off or trailing with help. Zone defenders drop to
  their landmarks with their eyes on the passer, carry, wall or pass off the routes their match
  rules name, sit under the route in the throwing lane, and a deep defender keeps a cushion over
  the deepest man, opening up to run when it shrinks. Everyone breaks on the ball when he sees
  it leave the hand, sooner with his eyes on the passer and better ball skills.
- **Option reads and run-pass options.** At the mesh the quarterback reads his key: a key who
  closes on the back's track means keep, otherwise give; triple and speed options read the pitch
  key next, and a shovel reads the end. A run-pass option reads its conflict defender after the
  snap (downhill means throw) or the box before it. How often he reads it right comes from his
  read of the field.
- **After the catch.** The catch makes him a runner; his side blocks for him, and the defense
  takes angles to where it meets him. An interception turns the play around: the passing side
  chases the returner, and a pick in the end zone the defense is defending is a touchback. A
  pick fumbled back to the offense is its ball with a new set of downs.
- **The result.** Completions, incompletions, sacks (a carry for the passer), scrambles,
  interceptions with their returns, spikes and kneels end in the ratings sim's `PlayEvent` with
  its credits. The play names the target even when the pass was knocked away.

## Basketball AI and referee (built)

`hoops-ai.ts` runs every player a person isn't controlling; `hoops-engine.ts` is the referee and
the physics; `hoops-plays.ts` holds the sets, the defenses and the call sheet.

- **The staff's calls.** `callSheet(style, five)` reads the program's style (pace, three-point
  lean, man, zone or press) and its five's skills: shooting teams get five-out, spread pick and
  pop and floppy; post teams get flex, UCLA and post-ups; a rim protector earns drop coverage, a
  lineup of one size switches, a slow team packs the line. A stretch carries the calls in and
  hands the next set out in `StretchResult.calls`; a zone set is called against a zone, never
  the same set twice running.
- **Running the set.** On the push the handler attacks only a man already beaten. After it, the ball goes back to the point (a pass, or a hand-off
  when he is denied), the five go to their spots mirrored to the ball's side, and each step
  starts on its trigger: the men it uses settled on their spots, a pass to a spot, a screen
  planted, or a read (help, a switch, an open man). The handler waits on a ball screen coming
  for him unless a man is wide open. Late in the clock or stalled, the set is over and the five
  play off reads: spacing, drift on a drive, back cuts, a ball screen called from the flow.
- **Decisions are values.** A shot is its quality against a bar that falls with the shot clock
  and rises in the set; a drive is the chance of getting there past his man and the bodies in
  the lane, times the finish and the foul, with the kick to the man the help left when stopped;
  a pass is the receiver's look less the risk in the lane. A man is beaten only when his
  defender is no longer between him and the rim.
- **No dice in what he does.** Every choice is a value on one scale (half points) or the
  geometry in front of him; luck only decides outcomes (a make, a strip, a call). The shot is
  the textbook one for where he is, never priced: his finish at the rim (a two-hand dunk with
  nobody near enough to get a hand to it, a reverse coming along the baseline, a finger roll in
  the open), a three behind the line, a layup in its range, a floater in the lane, a jumper set
  or a pull-up on the move; the hook and the fadeaway come from the post. A pass is picked by what the look off it is worth: chest,
  bounce, overhead, lob, no-look (the defense reads it only once it is out, and it goes wider),
  an entry into the post, an alley-oop to a man running at the rim who can meet it over the
  iron; the chance the throw is off by more than his hands reach counts in its risk. The man it
  is thrown to catches any pass that gets to him, turned to it or not, dropping one only on a
  roll of his ball security (`dropChance`, about 1 in 100); a ball the other team takes in play
  is read as their run-out (`runOut`, a point and a half), a dead ball as their trip (a point).
  The nearest man but the point guard takes it out (`takesOut`). A shooter
  set for it catches into his shot; a ball over his catch is taken in the air. While the set is
  on, a close call goes to the man it is drawn for first (its looks). The two likeliest drivers
  go to work on a set man (sizing him up first when the clock allows); the handle move reads how
  his man is on him; a post man hooks, fades or steps by him to whichever side is open.
- **How he stands.** Standing clips come from the situation: the triple threat with the dribble
  left, protecting the dribble with a man on him, hands up on a man who has used his dribble,
  fronting a post-up from the ball side, denying the lane, the jump-ball wait. A man whose dribble
  is used pivots away from his man.
- **Every move used.** Fighting over and going under screens play over the defender's steps;
  a tipped pass is a deflection; a block from
  behind is the chase-down. Rebounds by the height his hands meet the ball: a tip out of the
  crowd at the top of his jump (a tip-in at the rim for the shooting team), a putback in both
  hands, a secure at his chest, a gather off the floor, a dive when the other man would get there
  first on his feet. While the shot is up each man going after its miss picks his spot on his
  look, once a reaction (`caromFor`: the nearest point of the textbook ring), and runs to it. A passer weighs each
  way to a man by reading that man's catch-and-shoot himself, on this tick's floor (`catchShot`). A man sent
  dribbling somewhere (`dribbleTo`) stays put until the ball is out of his hands. A ball knocked
  loose that its team gets back is stamped `recover`. A fouled shooter comes down off the contact, an and-one has its moment, a
  man on the floor gets up (at a dead ball a teammate pulls him up). At dead balls: the
  free-throw routine, the scorer's moment (big for a late basket that tied it or put his team
  ahead, a celebration for a dunk or an and-one, a point to the bench for a three) and a
  teammate's high five or chest bump, jogging back after a make, walking to the bench at a
  timeout or the end of a period, and at the final horn the winners celebrating and the losers
  hanging their heads.
- **Defense.** Man with screen coverages (over, under, switch, hedge, drop, ice, trap), help by cost
  with a reaction time from basketball IQ and the low man rotating, closeouts, denial one pass
  away and the pack line; zones by area, bodying any man in the paint and playing any other man in an area from it
  (toward him by the zone's sink shares, `ZONE_SINK`, weighed by what the ball has); presses that trap at
  their spots and fall back into their half-court defense. Two men on the ball is a trap; a
  man still with his own man close by (trailing a cutter, showing on a screen) is not.
  The man on the ball plays his read of his man (hoops-ai `man`, `readFake`): the seen spot,
  or `p.lag`, which carries its own velocity: a drive read as real is the spot a reaction ahead
  going at the seen speed (he chases it with that speed); a bought fake is his own spot at rest.
  A man holding it with his dribble used gets one outlet (hoops-ai `outletOf`, `meetBall`): the
  nearest teammate, picked once a tick, steering to a short pass off him.
  A defender's call at a shot (hoops-ai `contestShot`) is engine `risesAt`: his rated ways
  (`ratedWays`: down with hands up where his closed-form run has him, or up at it when his swing's
  middle comes in time) and, for a man not on the shooter, staying home with his own, picked by
  `shotWorth` against the rest's `ratedContest`, the foul and the board he leaves (`missValue`)
  counted; nothing played forward. Staying in front (engine `stayInFront`, every tick before
  `think`): on the dribbler's first move or a change of way of `HARD_CUT` (a third of a turn) or
  more (`cutWay`), the man guarding him rolls `moveBy` (`front`); won, body `keepUp` lifts his
  slide cap to the dribbler's speed (`allowInto`, hoops-move `runOrFace`), lost, none.
- **Game-assisted ball handling.** A pass's receiver takes it in `touch` once `pulls` holds
  (within `p.arm + CATCH_PULL`, on the tick it is nearest him); `passHands` floors his depth at
  0, so a defender's hand has to be deeper. `jumpTap` keeps every other man's hands and body off
  the tip (`touch`, `bodies`); `tip` aims at the point guard's chest. The dribble's spot
  (`h.dribble.x/z`) is re-aimed every tick in `moveBall` from `pushSpot`, and there is no
  out-of-reach loss and no body hit on it. A person's `drive` (hoops-move) holds the lines
  unless the run is `HEAD_ON` to one, clamps his feet at the line after the stride, and for a
  defender cuts any closing on a man of theirs to what stops him at `CUSHION` (`cushioned`). The
  referee and `meetValue` play on any non-shooting bump that leaves the hit man's balance at or
  over `B.STUMBLE`, the referee's loose-ball contact too. A person's man's dunk release within
  `DUNK_PULL` of the ring is pulled in (`dunkPull`, in
  `releaseOf`); `shoot` stores the same pull in `s.dunkPull`, and `moveAll` adds a share of it
  each tick to the release. Off-ball defense plays `ballSpot()` (the handler's feet), `settled`
  holds a man at a quiet spot, and `K.locomotion` loosens the lines of the gait he is in
  (`HOLD_GAIT`, `GO_FROM`). A person's pass button and throw-in use `passPlan`'s move. A
  person's inbounder at his spot steers inside `boxed` (`INBOX_HALF` along, `INBOX_BACK` off
  the line, the whole end line after a make); `readyToInbound` takes any spot in it (`inBox`).
- **The referee.** Reach and shooting fouls, and-ones, blocks, charges and blocking fouls,
  moving screens; team fouls with the one-and-one at seven and two shots at ten, five fouls out;
  free throws with the lane lined up and a live last miss; five seconds to inbound, ten to cross
  half court, over and back, and the shot clock reset to 20 after a defensive foul in the front
  court. The ball is dead at the whistle and the horn; a shot already up plays out before the
  stretch ends. Steals are credited when the defense comes up with the ball. Five seconds holding
  it closely guarded in the front court, kicked balls and offensive basket interference are
  called too.
- **The staff in the game.** A staff calls time for a set play or the clock (engine
  `staffTimeout`, `deadBallTimeout`), and for its five at a dead ball (`hoops-game.ts
  staffBreak`: an unanswered run of `RUN_STOP` (8) by the other team, kept in `run`, once a run;
  its five's average energy under `GASSED` (0.65), once until back over it, `gassed`; only past
  `KEEP_LATE` (2) timeouts left, never while a media mark is due, `dueMark`; the break carries
  `why`). A team behind late fouls when the offense could run out the clock (`mustFoul`, against
  `catchUp`: mean and variance of the final margin summed per cycle in closed form). The call is
  made once a reaction of the bench's quickest man (and at once on a score, a change of ball or a
  foul); the ball's defender fouls (`fouler`, `foulIn`). Swaps and defense come from ratings the
  whole game (hoops-ai `nextCalls`: `ratedSwap`, `ratedDefense`), no last-trip reads.

## Basketball forecast budget (built)

Every decision in `hoops-ai.ts` is a forecast: what each way leaves, read off the floor the man
sees. Forecasts cost, and the engine shares the browser frame (16.7 ms at 60 fps) with the
graphics. The budget below is the contract every change and every audit finding has to fit
inside: a new forecast either fits an existing job's fan-out or replaces something in it. It
never adds work that runs for every man on one tick, and never sizes a decision by how busy
the tick is.

**The unit is one shot look** (`lookAt`): the hands that can get to the shot (`ratedContest`) and its
miss (`missValue`, the board share off the rebounders' ratings and where they stand). Everything else is counted in looks.

| Forecast | What it reads | Fan-out (looks) |
| --- | --- | --- |
| Shot look (`lookAt`, `lookFrom`, `quality`) | contest hands rated (`ratedContest`: every defender a contest reaches at the release, no count cap, each at his own call, `callOf`; his run to his `contestSpot` the legs' own, `B.runToStop`, hand from `coverOver`, block/tip from his swing's middle; no legs or flight played), the make and the foul; the miss is the ball handed over (`noBoard`), no board priced. A defender's own call to go up (`risesAt`) is the same rated ways | 1 |
| Miss (`missValue`, `missSpot`, `boardShare`) | the textbook spot his miss comes down (`missSpot`), and each team's pull on the board: every man's rebounding over how far he stands from there, the defense's with its inside edge (no race played out, no carom table) | 10 distances |
| Drive (`attackValue`: `getByChance`, `helpChance`, `finishOf`) | the rated get-by on his man, the race of the help to the paint, the finish, the kick-out by IQ | about 1 finish look |
| Drive off the catch (`catchDrive`) | the drive from where the pass meets him | as a drive, once a tick per man |
| Pass (`passValue`, `planPass`, `passWays`, `laneOf`, `passOutcome`) | each way to throw it, each nearby man's reach and legs to its line, the receiver's shot or drive off the catch | about 6 |
| A man's read (`readTrip`: `tripLook`) | his look with the ball got to him (shot or drive, through the pass); on defense his man's own last read | about 7 |
| Holding it (`goingOn`, `carryOn`; `handOver` is a flat point) | a flat point while `HOLD_FROM` seconds or more are left, down to nothing at the horn; with his dribble used, his best pass | none: arithmetic |
| Uncalled plays (`playPass`, `screenUp`) | the set's bonus (`SET_BONUS`) on the pass to a roller or popper off his ball screen, on a drive the pass to the man whose defender helped, and on the drive with a ball screen set | none: lookups |
| A set's worth (`setValue`) | each step's look when its man gets there, the passes on the way | one look per step plus its passes |
| A move on his man (`moveValue`, `stepBackValue`) | the move as his man is on him, then the drive or shot off it | about a drive |
| Defensive spots (`offSpot`, `cushionOf`, `textbook`, `meetDrive`, `helperOf`) | textbook spots: a step off a shooter (`shooter`, his own open three worth a point), the middle coverage spot, the help's first spot on the drive's line; one help rule for the defense and the driver's read | none: lookups and races |

**The structure that holds the budget:**

1. **Each man's own beat** (`deal` in `hoops-engine.ts`). Every man has a beat when his own
   reaction comes round (the time since his last over his `readEvery`, slower as his legs tire),
   and the man with the ball when his look comes due (`think`), however many that is on one
   tick: `s.beat.by[slot]`. Only men with a beat make fresh forecasts that tick. A man between
   beats plays off what he last read and weighed. The ten start spread over one reaction.
2. **Everything is read afresh on the beat** (`holdsBeat`, `due` in `hoops-ai.ts`). A beat
   carries every read he makes and every choice he has a reason to make, all on that tick's
   floor: where he plays his man (`sag`, `cushion`), whether to help, double or match up in
   transition, where he runs off the ball (`flow`), whether his cut or his post-up is still
   worth it, his lane, the entry, a set's read trigger, whether to push. Nothing waits its turn
   behind another read, and nothing read on an earlier beat is kept for this one. A choice
   among spots or moves reads every option afresh and takes the best, the one he has kept on a
   tie (`bestOf`). Sight checks that forecast nothing (a screen coming, a man left open) come on
   every beat too.
3. **The man with the ball reads his whole look on every look** (`ownLook`, `passesSeen` in
   `hoops-engine.ts`): his shot, his drive and the pass to every teammate, each read afresh. He
   weighs every move open to him (`bestMove`) only with a man near enough to reach it
   (`reachers`). Each man's look (`tripRead`: with the ball his own look; off it the pass to him,
   `safestPass`, his shot off the catch and his drive from it, no drive while a throw-in is set
   up) is read once a tick, by him, and shared by every read of it on that tick: the passes to
   him (`fromCatch`), the defense rotating to him (`rotate`), the push (`breakWorth`). `catchFor`
   reads his drive off the catch coming to him then. The inbounder reads no look of his own
   (`tripLook`). A defender out of reach of a shot makes
   no call on it (`outOfReach`, before `risesAt`; the shooter's forecast, `ratedWays`, carries
   him on as he is until `seesShotIn`, a reaction after the shot shows); a reach is a rated roll (`reachGoes`: never at a
   shot or pass signal, `reachOdds` at `AI.GO_FOR` or better; `reachOdds.ball` is the strip, the
   gap past the ball's edge shifted by what the swipe needs to beat `gripOf`, the ball off where
   he reads it by `bounceSpread` (the handler's change of way, and on a bounce still on its way
   that change carried to where it comes up, since `moveBall` steers it to his hand); one a touch,
   `swiped`; every reach stamped `reach` for the book, `bookReach`). An arm's length off a man is
   `armOff`: their two radii and the defender's arm. A block timed on a drive reads the finish's where and when only (`finishWay`); any other read of a drive takes the driver's own price of the finish, read on this floor as he reads it (`finishOf`). The inbounder reads the same way, on his beats: with no play drawn up (outside `lateGame`) he
   holds while the point guard is still coming (`MOVING`), then throws to him, or when that
   throw is one he would likely lose (`passPlan`'s `lost` at `LIKELY` or more, or no way there)
   waits on him while the count leaves another look (`late`), then throws to the best man he reads, the defense off each man out of the throw's lane (`clearOf`);
   with a late play, to the best man he sees once he has read them all, holding while a cut the
   play still has to run, timed as the play runs it (`inboundCuts`), is surer before the count; after a make, a look along the end line (`runLine`) is a
   look of its own. A defender's hand knocks a pass off its way only onto its middle
   (`TIP_DEPTH`) in play (`passHands`); the lane read (`laneOf`) makes each man's call on it with the play's own function (`laneSpotOf`, `laneGoes`).
4. **Decisions read this tick's reads.** Each man's look read on this tick (`tripRead`) is what
   every other choice on that tick reads: the push (`breakWorth`), a rotation, a double team's
   other passes. The catch-up foul call is made afresh on every tick it is asked (`mustFoul`).
5. **The staff reads nothing on the floor**: its defense and swaps are rated (`ratedDefense`,
   `ratedSwap`) at each dead ball.
6. **Memos last one tick and are shared** by every forecast made from the same eyes on that tick
   (`misses`, `looked`, `drives`); the rebound cells and maps are reused tick to tick, so a tick
   leaves little garbage behind.

**What a tick may cost.** The ten bodies, the ball and the officials, plus one beat: a read
(about 7 looks; with the ball, his look as well: his shot, his drive, one pass and the one he would throw, two moves), or
one weighing (two what-ifs). A contest is read the moment each defender sees the shot go (a reaction can't wait for a
beat), at one rise each. Nothing in the engine adds work per man per tick beyond this.

**Measured** (four chained stretches, this container, engine only): before the budget, mean
7.6 ms a tick, 1 tick in 100 over 32 ms, worst 75 ms. After: mean 3.1 ms, 1 tick in 100 over
9.8 ms, 1 tick in 1,000 over the 16.7 ms frame. Those are a single job at its widest (a
defender's two what-ifs each with a drive and a pass, the man with the ball's look), a
garbage collection landing on the tick, or the first ticks of a game while the code compiles.
What is left is the cost of one look, not the structure: cheaper looks shrink every job at
once.

## Basketball controls and camera (built)

A person plays one player at a time; the AI plays the other nine. Every action means the same on
a gamepad, a keyboard and a phone. Nothing here comes from the old broadcast viewer.

- **Input (`pad-input.ts`, `hoops-input.ts`).** Each device becomes a snapshot every drawn
  frame: the move stick and the second stick in screen terms, the controls held, a gesture, a tap.
  A press seen in any frame counts for the next tick (`Latch`). The stick and the move direction
  turn into court terms by the camera's heading, read when the push starts and held until it is
  let go or the camera has been steady for 0.4 s (`StickAngle`). One control means its partner on
  defense (Pass and Switch, Shoot and Steal, Lob and Jump, Bounce and Charge, Screen and Double).
  A person's shot is his own, from what he presses, never priced: in the post a hook, a
  fadeaway with the stick away from the rim. Anywhere else, the stick away from the rim asks for a
  fadeaway. At the rim or on an approach within a finish's gather, Shoot takes an open dunk the
  player can reach or a layup. Sprint asks for a reachable dunk through a contest. Farther out,
  the shot fits the spot.
  The second stick's flicks are the dribble moves, read against the rim; the keyboard has a key
  each and every key can be rebound; the phone swipes (a swipe's direction steers its move for
  0.2 s). Up to three dribble presses can queue in order through a catch or a previous move.
  Hand changes have distinct bounce paths. The defense reads the same bounce the ball plays, and
  the renderer follows its release and receive ticks. Player-controlled cuts brake into the plant
  before a short push-off, using the same closed-form movement in forecasts and live play. The
  renderer tracks the planted shoe from frame history. Ordinary starts and stops use authored weight
  shifts, and a defensive slide keeps its support foot through a direction change. The handler
  lowers his hips and brings the dribble tight to his body under pressure. A square drive
  collision pairs the handler's shoulder brace and defender's body-up. Each player absorbs the
  contact along its impact direction, then steps back into the current gait while preserving
  tangential movement and input.
  By default the court labels four teammate controls. Keys 1–4, LB and a face button, or a tap
  on a marker pick that teammate for a pass (including an inbound) or switch to him on defense.
  Pressing and holding on a player asks for a lob during live play. The
  D-pad opens the call menus; a button a menu, icon mode, a sheet or a crew shot used means
  nothing on the floor until it is let go. On a sheet or a moment the pad's D-pad moves focus,
  south presses and east or Menu backs out.
- **Timing (`hoops-controls.ts`).** A jump shot or a free throw holds at its set point while
  shoot is held; the release is graded against the meter (`perfect` ×1.15, `good` ×1, `early` or
  `late` ×0.85, very early or very late ×0.6 on the make chance the ratings give). Held past the
  set point, the shot goes anyway and is graded late. A tap is a pump fake. The AI's shots are
  never moved. Running finishes release at their authored cue. The gather can branch to a hop
  or euro step on a fresh directional input when there is room to take the step. The finish's
  takeoff speed leaves room to land inside the lines.
  For free throws, players walk toward their assigned spaces before turning toward the basket.
  The shooter carries the ball with both hands until he settles at the line.
- **Holds and calls.** Timeout and the intentional foul need 0.3 s held (a timeout at any dead
  ball, or with the ball in the team's hands); a held foul grabs as
  soon as he reaches the handler. Calls (`set:`, `pace:`, `go-to:`, `defense:`, `coverage:`,
  `pressure:`, inbound plays and `set:freelance`) are inputs, applied on their tick. Pass held
  after the throw sends the passer cutting; letting go throws it back (give-and-go). The opening
  tip goes to the center who jumps closest to the top of the toss.
- **The game runner (`hoops-game.ts`).** Strings the stretches: the opening tip, two halves of
  20 minutes and five-minute overtimes, media timeouts at the first stoppage (never a make) under
  16, 12, 8 and 4 minutes, team timeouts, the possession arrow (to the loser of the tip), energy on the floor (drained only, by effort and stamina: hoops-body.ts `tire`, `effortOf`) and rest on the bench, in timeouts and at the half (the only places it comes back), and
  the staff's subs at dead balls (a person approves them, and a foul-out waits on their choice).
- **The camera (`view-camera.ts`, `hoops-camera.ts`).** Four cameras: Game (behind the team with
  the ball, the default), Close, Broadcast and Low Sideline. Critically
  damped springs, a 0.5 m dead zone, a zoom that changes only on a 10% need at 6° a second but
  widens within a tenth of a second for what must stay on screen. Framing covers inbounds, transition, half court, the post,
  on-ball and help defense, the shot and the rebound. A behind camera sits back from the
  rearmost of the ball, the aim and the person's man, and flips with the ball (a 0.6 s spin round
  the play over the near side, or a cut). The person's player and the ball are always in the
  picture; live play never cuts. Sideline views pan along the floor and keep the basket and
  near corner available in a widescreen half-court view. Behind views rise clear of the baseline
  seats on inbounds.
  The free throw angle holds the shooter, ball and rim through the release and blends back
  for the rebound.
- **The broadcast crew (`hoops-show.ts`).** Dead balls only, and a press skips: the game open
  (skycam fly-in, each starter's name, the tip), the foul call, halftime and final
  pull-outs, free-throw angles, and one replay a dead ball after a dunk, a block, a steal, a
  buzzer-beater, a late tying or go-ahead basket or a perfect-release three: 4.2 s at half
  speed with the lead-up first and the peak 60% of the way in, the third of a second around it at
  a quarter, with depth of field and motion blur. The replay shot follows the recorded ball and
  featured player, with the rim in the frame for scoring plays and blocks. Timeout sheets
  use the gameplay angle.
- **The screen (`components/dynasty/live/`).** `CourtView` draws the home arena from the venue
  builder with the box players; `HoopsLiveGame` runs the game on the screen's frames at the
  engine's fixed tick; the HUD, sheets and touch controls are in `docs/design/live-game.md`.

## Basketball real games (built)

A person plays their own scheduled basketball games live: season games, the conference
tournament and the NCAA tournament. Everyone else's games, and a game the person sims from Home,
stay on the ratings sim.

- **Which games** (`hoops/live.ts`). `nextLive` names the person's next game and whether its
  week or round is up; Home shows Play Live beside Sim Game. In solo play the
  calendar first moves to the game's day, so the days before it play as usual (in a bracket, the
  round before). A commissioner doesn't play games, and a game between two people's schools is
  played online between them (Online head to head).
- **The teams.** The world builds both from the season: each staff's rotation (starters by
  spot, minute shares from `minutesFor`), numbers and style, on a seed fixed by the world, the
  season and the game, so the game is the same wherever it is built. The floor is the home
  school's arena from the venue builder, or a neutral one named for the event.
- **The record** (`hoops-record.ts`). The device keeps the person's inputs, stretch by stretch
  as packed runs (a stick turning with the camera about a byte a tick), and every choice between
  stretches (calls, subs, help, staff subs, matchups, sims) with the stretch it came in. It names
  its game (`gameId`) and where the game stood after its last stretch; a replay that comes out
  anywhere else is turned away. Choices go through the runner's own checks: only the person's
  own team, subs only at a dead ball that allows them, and a fouled-out man always replaced. The world never takes a score from a device: `hoopsLive`
  builds the game again, replays the record and keeps the result the way a simmed game's is kept
  (`playOne`, `playSlot`): the score, the box with its flow and periods, each player's season, the
  coach's record, the standings and the bracket. A record that stops early is finished by both
  staffs on the live engine, the same on every device.
- **Leagues.** A member plays their own game when it is up at the start of the turn (in a
  tournament week, the round set when the turn began); the action carries the record (up to
  1.8 MB, three a member a step) and every member's device replays it.
- **Sim to Halftime, Sim to End** (the pause sheet). Both staffs play on, headless on the live
  engine, a few stretches a frame; the record notes the stretch the sim began in.
- **Quitting.** Quit Game (or closing the page) keeps nothing: the game stays unplayed and the
  next Play Live starts it fresh. A final that doesn't reach the world can be sent again on the
  spot; let go, the game is unplayed. The world only ever holds finished games.
- **The staffs' subs** (`hoops-ai.ts staffSwap`, `hoops-game.ts staffSubs`). Over the dead
  balls each staff reads one swap a look a tick (`swapPieces`, sharing the dead ball's one look
  with its defense read): its man in turn by spot and the bench man who fits his spot best
  (`standInFit`) put in his place (engine `standIn`), both fives' looks against each other's
  defense. The verdict (`swapVerdict`) is the swap's gain in the chance of winning (`winChance`: closed form, final margin normal with mean lead ± `TRIP_WORTH`·min(1, trips) and sd √(`TRIP_SWING`·trips), trips = time left / `TRIP_SECONDS`, a tie at 0.5),
  each five's edge over a trip each way less its man's chance of fouling out (`outChance`: his fouls left to five at a college
  man's rate, `MAN_FOULS_A_SECOND`). `fouledValue` is what the rules give now (the side
  throw-in short of the bonus, the free throws in it), read only by a foul on purpose
  (`takeFoul`, the catch-up foul) and by the offense. There is no hand-check. A reach is a rated
  roll (`reachGoes`), nothing pictured; a hand on the arm is `ARM_SHARE` of
  the hand's swing (`handHit`), the shot's knock still the contact's whole speed; the
  referee's `upInto` is a defender's speed toward the man. Away from the play (`inThePlay`: a man
  who could get to the ball, or the man a pass is going to; a teammate of the man with it only as
  the receiver) contact is incidental unless it puts a man off his feet. `travelled` takes his whole way as the contact's while `forced` (the bump's slide), as the out-of-bounds check does. `heldHere` is the one
  check every way a man goes with the ball asks first (`dribbleTo`, the drive): ball still in
  his hands or dribble used, his legs stop him. `boxSpot` is a body's width in front of the man on his way (his velocity past `BOX_MOVING`, else
  toward the miss's mean spot). The holder's keep and `fromCatch` are both the
  flat trip (`carryOn`, `goingOn`). The free throw's spread is `FT_GROOVE` of his
  touch (`shotRelease`, read and play alike). `mustFoul` fouls only by more than
  `HB.PHI_PRECISION` of win chance.
  A fouled-out man always comes out; a game the chance of winning can't move goes to the bench.
- **Speed.** hoops-body `physique`: top = 5.5 + 0.045 x speed rating (m/s); backpedal and slide are shares of it. Ratings: hoops/players `SPEED_SHAPE`, `SPEED_TRACK`, `SPEED_GROWTH`.
- **Dead releases.** hoops-ball `deadFrom` (centre behind the back of the glass, `BOARD_GAP + BOARD_T`, within `BOARD_HALF + BALL_R`): `makeChance` returns 0; flown, none go in. Under the ring and under the glass's edge in front of its back the windows read it (cells from 0.1 m out, layups all the way round). engine `finishWay` mirrors the takeoff line to the floor side of the rim (`ux = sx·|ux|`); a man in front already nearer than the takeoff goes up where he is.
- **Read check additions.** tests/live-hoops-book.cjs books `catcherNow` as `{last, at}` (`at(last − 1)`, already worked out by `caughtBy`), `passReadFor` and `boardReady`, and a man row's `hands` (column 32: his move's first reach height `y + at[1]·k` and radius `·k`). tests/live-hoops-reads.cjs holds `goUpAt` against the catch-high he called (`rise`) and started: the first tick his hands are within the reach radius of `y` (`goUpAt`, s) and whether they got there (`goUpAt hands get there`); `catcherNow when`/`where` against his catch, nobody first; `passReadFor` against the line's receiver; `boardReady gets it` against his hands getting it in that move; `flyOf` from the pass's start (the passer into its move that line, `startsOn`) to the standing man's catch (it had looked for the pass stamp on the read's own line, but the stamp is the release's, so it never held one).
- **Make windows.** hoops-ball `flyWindow` flies rows `ROW_EVERY` 0.04 apart from −1.2 to 1.2 m long (`ROW_REACH`), each across ±1.2 m (`ROW_SIDE`) every 0.02 m, no rattle-out bridged; each row keeps the band's run (`pick`: from the widest run round the middle, out row by row the run touching the last nearest its middle; past the aimed piece each row's touching run or its widest), the nearest other run either side (`R_APART`), and, where the next row's run doesn't touch it, its end along its middle (`R_SHORT`/`R_LONG`, 4 halvings) and its run half way there (`R_*_HALF`). Every edge is 3 halvings. `lo`/`hi`/`aim` are the aimed piece's, which goes no farther than `AIM_REACH` 0.6 m either way (half a row on where it goes past it: a throw that far long is off the glass well over the ring and goes in only as a miss does; the rows past it still count in the chance). `sliceAt` cuts each open row in `SLICE_PARTS` 2 (half towards either neighbour): towards a touching row the edges on Catmull-Rom through the rows round them, towards an end the quadratic through the row, half way and nothing, the runs apart narrowing on a line; `alongOf`/`acrossOf` integrate the release spread over those slices (`chanceAt`), shares kept in `Float32Array` slots (`SHARE_BITS` 12, `SHARE_WIDTH` = `ROWS·SLICE_PARTS`). The table is variable length (`packWindow`: first row, row count, s16 ends/aim at 1 mm, per row `F_*` flags, centre s8 at 1 cm, sides u8 at 4 mm, runs apart as gap/width, ends at 1/255 of a row with their half-way run), offsets found once as the code loads (`windowSpans`). Over 47 random cells and spreads the read is 0.4 points under the flown makes on average (the old strip window read open bank layups 6–12 points low). `cellsOf` blends only the grid points on the release's side of the glass (`underGlass`: behind its face less `BALL_R`, within `BOARD_HALF + BALL_R`), every point when none is.
- **Swing hands.** engine `swinging(d)` (a `SWIPES` move, `block`/`block-chase`, inside its reach window; a `contest` keeps its held anchor) puts the hand at `swingHand`: from `shoulder(d)` toward the ball, `d.arm` at most (`armTo`). `gripAt` is then `arm − |shoulder→ball|`, `handOn` is `gripAt ≥ 0` (and `reachGap`), `handPointOf`/`handsOf` use that hand, and `shooting` counts an arm point within the arm (`handGap`) as a hand on it. A block's jump spot is engine `blockSpot(d, p, r)`: toward the rim from the shooter, the ball's way out in front plus the flat reach of `arm − BALL_RADIUS` at the swing's lift, at least the bodies' room; hoops-ai stores it in `rise.to` and steers there; `ratedWays` runs the block's up-way to it (`runTo`), the stay and a contest to `contestSpot`. The contest stamp's `jumps` (`jumpsAt`) lists each man at the shot: slot, call (`onShot.call`: up/stay/home/out, or `swing`), how late his hand reaches the swing's middle (s), feet from the shooter, his height, grip, hand to arm, landing gap; the game test prints a `JUMPS` line.
- **Allocation sampling.** tests/live-hoops-game.test.cjs runs the inspector's `HeapProfiler` sampling (32 KB, objects collected by minor and major GC included) over the whole game and prints `ALLOC` lines: the engine's total and the top 40 functions (compiled `live/*.js` file:line) by bytes made.
- **No step-forward reads.** Deleted: body `ahead`/`aheadTicks`/`runPath`/`stepLegs`, move `legsAhead`/`legsUntil`/`inLines`. Given instead: body `goneTo(b, t, x?, z?, speed?)` (closed-form `carry` from v toward the asked run at plant, clamped at `toward` or (x, z); into `GONE`); move `legsBy(f, p, ticks)` = `goneTo` + `keptIn` (court lines, ball clear while dribbling, half line in the front court); `coastGo` = the braking's arithmetic sum (`coastBy`); `moveRun` = the path's own displacement (`travelAt`) + the excess over the path's starting speed braked out (`coastBy`), on at the leave velocity in the air (no `each` callback). hoops-ai `timeOut` = `timeTo(p, exit, false)`. Engine `nextBounce`/`moveBall`/controls push via `legsBy`; `pushSpot(h, hand, x, z, guard)` clamps by `ballClear`; `boardReady` stick moves via `goneTo` + `keptIn`; `blockedAt` takes the run's end and solves the first touch of the straight relative path per seen body (quadratic, k in [0, 1]). Steering: `around` writes into the module's `AROUND` records and returns the count; `avoid(b, wx, wz, others, f, n, horizon)` writes `AVOIDED`; `lined(f, p, ax, az)` writes `LINED`. The game test times hoops-ai exports of 400+ chars as `ai.<name>` in spike lines.
- **Ball on its arc.** hoops-run `simulate`/`stepFlight`/`flying`: each substep `p += v·h`, `p.y −= ½gh²`, `v.y −= gh` (exact gravity, no air, no Magnus); `aim(from, to, s, g)` closed form. hoops-ball: no `AIR`/`airOf`, `throwAt` = `K.aim` over `arcTime`, `aimer` the same per offset, `shotVel` = [d/T, (h + ½gT²)/T], `shotReach` = vh/g·(2vy + S + vy²/S), S = √(vy² − 2gh) (2vh·vy/g when it never comes back down that high); no `shotVels`/`shotReaches` caches. engine `flownThrow(speed, l, dy)`: the smaller root of (g²/4)t⁴ + (g·dy − s²)t² + l² + dy² = 0, angle checked against `LINE_HIGH`/`LINE_LOW`, else `speed: Infinity` at the highest line; no `fanOf`/`FANS`/`flownThrows`/`AIMS`/`bounceAirs`. `bounceThrow` aims the floor spot with `K.aim` in `plan.t1`. hoops-shots.ts re-baked on this flight; `flyWindow` measures a row's width off the first of `ROW_AT` (0.5, 0.25, 0.75, 0.125, 0.875 of the row) whose throw goes in, never shutting a row on one rattle-out. With no drag a share of speed moves the reach farther, so hoops-odds `SPEED_ERR` 0.012 → 0.0115, `DIR_ERR` 0.027 → 0.023 and `JUMP_TIMING` 0.028 → 0.024, and `V_MAX` 12 → 11.5 (the speed of a heave from half court on the drag-free arc, `shotVel` 7.46/8.73 m/s), with `THREE_GROOVE` 0.8 → 0.77 to keep the line's three where it was under the higher effort (one pass: an open 65 three from the line 0.275, an 80 0.41, a 70 from 10 m a quarter of his line three, a three long 2.2× as far as wide, a 60 at the line 0.79 flown and 0.78 read, an 86's 8-ft pull-up 0.80).
- **No caps on the men a read weighs.** Deleted `SCAN` (a look read one teammate's pass afresh), `LANE_MATES` (a lane read took one of his own besides the catcher), `nearestBy`, Player `beat`. `deal` gives every due man his beat on the same tick.
- **Lead pass and bounce pass answered, not searched.** engine `meetOf`: `at = meet(lead)`, the ball's time to there its `air`, with `lead` the time it flies to where that has him: from `airOf(d0)` (his distance as he is now), solved on the secant to a quarter tick (`MEET_TOL`, at most `MEET_SOLVE` 6 steps). A man on the move thrown a line is there in one step (`air` = `lead`); a man standing for it who comes up its line meets it nearer the passer and sooner (the one-step read had him 0.4 m short of where play catches it once his legs' arriving read was the play's own). `bouncePlan`: the early bounce (up into his hands on its way up) thrown as hard as `throwSpeed`, its time to the floor solved by halving on "harder than his arm" (`BOUNCE_HALVINGS` 30) between `BOUNCE_T[0]` and the time it would fall to the floor; `bounceInto` writes the tries into one scratch bounce (no garbage); no 41×2 grid, no `PLANS` memo, no late bounces (`bounceChoice` takes the highest `BOUNCE_LOWER` height that comes up on its way up). Checked on 12,825 throws against the old grid: never slower, 606 more found. Found from run 70's 248 ms tick (lead-pass read) and bouncePlan being the top garbage maker (9.7%).
- **Spike lines show the machine and the functions.** tests/live-hoops-game: each SPIKE line has `cpu` (process.cpuUsage over the tick, every thread), page faults, `taken off`/`waited` (involuntary/voluntary context switches), the load average, `machine:` (`machineNow`: `host took` = /proc/stat steal over the tick, the game thread's own run and run-queue time from /proc/thread-self/schedstat, and the cpu/memory/io pressure stall totals) and `v8:` (bail-outs and compiles from V8's own log, `V8_LOG`). `SPIKES STOPPED` counts spikes where the process ran under half the time that passed, their ms, and the processor the host took in them. A CPU sampling profile (every 200 µs) and the heap sampler run through the game: each SPIKE line ends with `|| self:`/`in:` from the profile, `SPIKE SELF` sums it. `HOOPS_SAMPLERS=0` turns both samplers off. Found: with the heap sampler on (it keeps every sample, collected ones too) the slow ticks doubled through the game (33/57/129/269 ms) with thousands of page faults and full processor time, the sampler's own growth; with both off (runs 74-75) they are gone, and the only slow ticks left are the game's first look and ticks where the process barely ran while the host took the processor (run 75: 24 ms tick, 1.6 ms run, host took 30 ms). Each line's `machine:` also has the process's other threads (the collector's helpers): their run and run-queue time over the tick.
- **Play-by-play detail for shots, passes and rebounds.** Shot lines carry `move`, `at` and `line` (his spot as it starts and metres behind the three-point line, `threeGap`, less than nothing inside), `relAt`/`relLine` (where the read pictured his feet leaving the floor, `Release.up`), and `points`/`make` as the read has them (from there, not where he started). A `takeoff` line comes as his feet leave the floor: the points from where they last were, `line`, his speed, how far he went from where the shot started and the ticks since. Pass lines' `why` adds `noise` (his IQ's error), `bonus` (the play's); the read at the throw adds `v` (its worth), `caught` (the catch clean), `stolen` (a pick-off's cost) and `windup` (ticks to the release). Rebound lines, `out` lines for the man with it and a `landed` line when the man with the ball comes down with it carry his body (`bodyBook`: spot, feet height, speed each way, metres inside the nearest line, the spot his legs were taking him to) and how he got it (`got`: move, spot, speed, height). Checked by `the play-by-play gives each shot its spot and takeoff, each pass its worth at the choice and the throw, and each rebounder his body`.
- **The whole book, tick by tick.** The whole game's run also writes `live-hoops-game-book.jsonl.gz` (gzip pieces, read with `zcat`), one line per tick: the clock, shot clock, phase, the ball (spot, speed, state, who has it), the man thrown to and the last touch, and every man's spot, height, speed, facing, move, the steer he asked for, his job, mark, cover, the man he means to meet, how he plays the screen, his help and charge spots, his read of a dribble move, the jump he is timing, his call at a shot, his board and catch play, his next look, energy and balance. Each look a man took that tick (the AI player) lists every engine read it called, what it asked and what it gave (each pass option and its worth, each shot's quality, the drive, the catch, every defense read), and what he did on it. The book's own time is kept out of the game's cost per tick (`BOOK` line). Each pass line's `reads` are that throw's own lane read: every lane read of the tick is kept by passer, man and kind (`laneSeen`), never one read over another. Each man of theirs in a lane read is a row: slot, his chance of getting there (-1 left be), of taking it, his nearest to its way, how far the read has him from where he is at its best point, that share of its way and where, then where his play has him as it leaves the hand and as it gets there. A shot stamp's read hands (`seen`) give each man's cover, block, staying with his own, going up, and for going up where he leaves the floor and where his jump has him at his swing's middle.
- **Warm-up before the first tick.** engine `start`: the first stretch in a process calls `warmUp`, which plays a `structuredClone` of the setup on a throwaway engine for `WARM_TICKS` (300) through the class's own tick (`tickOf`, so the game test's tick timer never counts it), so the first look's cold code (run 76: 18.9 ms at H1 19:59 after the table fix, 4 compiles) runs there. The game test prints `STARTS` with the longest start (the warm-up's). Module memos are keyed on their inputs, so the real game plays the same. PR #332's warm-up was taken out on a wrong reading: its ticks went through the test's step wrapper, so its own first look was the one timed.
- **Made-shot table unpacked at load.** hoops-ball `WINDOW_TABLE = decode(S.WINDOWS)` at module load (character-code lookup, no `indexOf`); no lazy `table()`. Unpacking it on the first shot weighed was 9.5 ms of run 75's first look (22.6 ms at H1 19:59).
- **Flow spacing never crosses the ball.** hoops-ai `nearestOpen` skips a spot within `BALL_ROOM` (3 m) of the ball or one whose straight way there passes within it (`crossesBall`); with nothing open he keeps his spot. The stand-three-seconds rim cut's "busy" check counts teammates only (it used to count the man himself, so a man standing near the rim cut spot never cut). Found when every man took his own beat: a wing re-picked the slot across the ball and jittered against the handler and his defender. Engine decision loop's duplicate `AI.player` branch removed.
- **No averages.** `lastTouch(by, after)`: clock left − after ≤ his quickest `flyOf` pass + `CATCH_SHOOT` (memo per tick). `quickTrip` = `walkUp` + `CATCH_SHOOT`. hoops-ai walk-up pace is `ready` only. No touch history in state or `StretchSetup`.
- **Goaltending.** engine `swingsAt`: a `SWATS` move touches a shot only while `shot.apex < 0` (in `inFlight` and `onBasket`); hoops-ai `late` keeps a swing down that would peak after the top. `touchesBasket` (rebound moves, `boardReady`) reads every cursor of the reach, `r.from..r.to`, as `inReach` keeps it live.
- **The basket's ball, both teams.** `inFlight`, `onBasket`, `boardSpot` and `handOnBasket` use `HB.basketHas` for either team (Rule 9-16: the team that shot goes through `interfere`, no basket). `touch` takes nothing while `b.state === 'rim' && shot.open`, and `bodies` doesn't secure it then. The book: goaltending and interference carry `basketTouch` (move, cursor, ball state, y, vy); `shot.boxed` (box-out partners as it reaches the iron) feeds the rebound's `boxed`; `pass-uncaught` names the receiver, his move and hand gap; `recover` carries the poke kind; a block on the holder carries `set`, `into` and `mover`.
- **Steps with it held.** engine `stepsLeft` (2·(STRIDE + STRIDE_PER·gather v) − path + PIVOT, or what is left of the pivot): hoops-ai `lands` checks the run (root moves) or the stop distance (`stopIn`, in-place moves) against it when the ball is held or the move is a post step. `post` plants his legs (`plant`) after a pump fake or post step.
- **Contact from behind.** engine `behindHim`: the defender's back to the holder (> 90°) and `upInto ≤ 0` counts as legal for the holder's contact (a charge when it is the holder's run).
- **Feet in with the ball.** engine `boardReady` runs every move but `save-ball` to its `land` (or its end) and asks `stopsIn` (each line: room ≥ 0 and speed at it ≤ `B.stopSpeed(room)`).
- **Steals.** hoops-ai `GO_FOR` 0.5: `laneGoes`, the play's `goesFor` and the lane read's call alike, goes for a pass only above it.
- **Pass gate.** hoops-ai handler passes when `give ≥ keep`, `give ≥ work` and (`own` set pass, `give > playOn`, `picked` or `guardDue`). goGet bounds the carry by the half line on a front-court catch.
- **Box-out start.** hoops-ai `boxesOut`: distance to the man ≤ both radii + `BOX_REACH` (0.4 m) and level with him or ahead toward `missDown` (dot of man→boxer and man→miss ≥ 0); no facing gate (the box-out loop's `align` is the clip's pose only). hoops-controls uses it for a person's box out. `boxOutPick`: `going` = he meets him first, or the man is there first, or the defender is nearer the miss than the man and nearer the man than the man is to the miss (inside position), or `timeTo(man, g) ≤ downIn` (seconds till the miss comes down, `missNow`, the time `readShot` crashes on); own man if going; else the nearest going man whom no teammate has (his own defender, or a nearer helper whose own man isn't going).
- **Floor ball.** engine `onFloor()`: loose, or a `rim` ball whose flight has come down within `FLOOR_TOUCH` of the floor (memo per tick). `AI.holds` ends a box-out on it; `rebound` sends every man not getting back after it.
- **Quick leap.** `rebound-rise` (hoops.ts): the rebound jump with its secure at 15 (hands on the way up). In `BOARD_MOVES`/`PUTBACK_MOVES`; `boardSpot` picks it only with a man of theirs within `BOARD_FIGHT` (2 m) of the point.
- **Throw-in control.** engine `control` moves a pad on its team's inbounder to `catcherFor` (the PG, else nearest to the ball) during `set`. Once the ball is at the inbounder's disposal, `inboundTick` throws to a named teammate or to the pad's player on a regular pass, bounce or lob press. The staff's inbounder throws on his read.
- **Double inside the arc.** hoops-ai `staffDouble` calls no double while `e.isThree(h)`.
- **Half-court help.** hoops-ai `helpDefense` treats the ball as driving only with `!s.poss.early` and the handler `inFront`; a help back on his man goes through `recover` (clears his help and every teammate's `cover` on his man); a new help only with `s.helping` empty (a person's help included).
- **Person's flow.** hoops-ai `newPossession` sets `poss.flow` for a team with a pad and no person-called set; engine skips `pickInbound` for `setup.people`; `runSet` ends `early` before the flow return and calls `callScreen` for a controlled handler once (`poss.called`); a called set waiting on a controlled handler ends after `PERSON_WAIT` (2 s) once `arrivedAll` (which skips controlled men). `flow`: a man still (`STILL_SPEED`) within 1 m of `home` for `STAND_CUT` (3 s, `settled` tick) takes a basket cut to `RIM_CUT_L/R` when no teammate is cutting or near that spot.
- **Worked once a touch.** Player `worked` {got, shown, moves} (hoops-ai `workedOf`, fresh when `got` changes): `bestMove` skips a move in `shown` and any dribble move once `moves` ≥ `MOVES_A_TOUCH` (2); `create` records each started move (`worked`); the post up-and-under's pump fake and the held rip/swing through (`'protect'`) are once a touch the same way.
- **Person's throw-in call.** engine `inboundTick` returns before the inbounder's own read whenever his team has a pad (idle help is defense only, engine `idle`).
- **Off-ball contact.** engine contact judging: after `judgeNow`, a pair with neither man `onTheBall` is play on unless the hit is a flagrant (`FLAGRANT`).
- **Basket bases.** engine `moveAll`, after the apron clamp: hoops-body `wall` against each pad box (`PAD_IN` 0.8, `PAD_OUT` 3.2 past `BASE`, `PAD_HALF` 1.1), inflated by `p.radius`: out at the nearest face, speed into the face dropped (along it kept).
- **Rated contest read.** engine `lookOf` and the shot book's `seen` use `ratedContest`: per defender `ratedWays` runs him to `contestSpot` with `B.runToStop(d, spot, wait + g, wait)` (`wait` = `committed + reactionOf`: his carry through it, then `rateFar` arriving, braked onto it at `brakeSpeed`, his tired legs and load), and his hand is his own call (`callOf`, the body of `risesAt`: stay, up, or home for a helper, the least `shotWorth` with `missValue`, against the rest at their surest, `bestOn`/`onsOf`); `risesAt` is `callOf` against the same rest, so the read's call is his call in play; null when `outOfReach`; in play `handsOf` gives a man whose call is `stay` (went, on this shooter, not rising, in a move with no reach of its own) the `hands-up` reach; stays down (HANDS_UP_AT, `coverOver`, `pressOf`) or, within `AI.CONTEST_RANGE` with time to his swing's middle, goes up (`contest`/`block`/`block-chase` by `AI.BLOCK_RANGE`): block/tip for a contest from its held hand's gap to the release, for a block from his arm at full stretch from the shoulder (up by the swing's lift) from `blockSpot` (`armTo`, `blockChance`, `tipChance`), foul `callChance(speed/SHOOTER_CLEAR)` when still running into him over his hang; whichever gets more on it. Up is allowed when he can't reach his swing's middle by the release (`late` = rising − (t − wait)) while the ball, flown `late` past the release on `HB.shotVel`, is still rising; the cover at the release is then his `HANDS_UP_AT` hands at his lift by then (`cursorAt`).
- **Closed-form time to a spot.** hoops-body `timeTo`/`coverIn`/`gapIn`/`speedAt` (and the `Stop` forms): `carried` (velocity changes linearly toward `want` at the plant rate through the lag), then `rateOf` (top = top·fresh·steady·load, acc and plant capped at the footing's grip) and `setOff` into `SET` (the away component killed at the plant first, carrying him back; the across component free), the run D(t) = top·t − (top − v0)(1 − e^(−kt))/k with k = acc/top, `runTime` by Newton; arriving adds v/(2·plant). No RUNS/HOLDS tables, `readRun`, `holdOf` or `kept()`.
- **Rated what-ifs.** engine `passFake` (`fakeBite` on the receiver's man, the drive with `helper` null when he is the help, passes to the rest), `moveValue` (dribble moves: `moveBy`, the get-by logistic of `GET_BY`/`GET_BY_SPREAD`, then `attackValue` with the man beaten a reaction), `holdFor` (`passValue` now, no `aheadAsSeen`). hoops-ai `roomAt` (first of theirs' `timeTo` minus his) picks `giveAndGo`, `pullOut`, the post spot, `laneFor` outlets and `openSpot`.
- **Lane flight.** engine `laneOf` reads its heights and times off `laneFlight` given the throw's own velocity (`throwVel(from, move, [x0, from.y + y0, z0], [tx, y1, tz], air)`: even pace along the floor at its speed there, its time over the way l / that speed, gravity on its rise; a bounce pass off `bouncePick`, the play's own pick in `bounceThrow`), no `HB.fly`; the glass is `glassStops`'. `throwVel` throws a lob or an alley-oop in `seconds` (`K.aim`), the arc's time `airOf` gives it (`arcTime` from his hands at his size: rise = catch height − `by.y` − `from` × height ⁄ `AVERAGE_HEIGHT`; `meetAir` the same), so the lead's time is the flight's. `bouncePick`: `bounceChoice`, else `bounceTop` to his hands (it tops out at them), else `bounceTop` to `BOUNCE_ROLL`, else the quickest bounce to the floor at `BALL_R`.
- **No picture.** Deleted: engine `seenBy`/`seenAt`/`sees`/`view`/`real`/`actual`/`seer`/`shown`, body `trail`/`record`/`fill`/`perceive`/`seeOf`/`Seen`, state `trail`, `MOVE_CODES`. Every read takes the men themselves. Reaction: engine `shows(by, m)` = `m.signal` once `(tick − m.shownAt)·TICK ≥ reactionOf(by)`, else 0 (contest, block on a drive, zone drive pickup, pass read, reach, `reads`/`readFake`); `readShot` waits `reactionOf` after the shot's flight starts; `contestShot` times off `shownAs(sh.move)` (a pump fake is the jumper it shows). `eyes`/`thinking` stay: whose read a cached forecast is.
- **Finish takeoff.** engine `finishWay`: the takeoff `FINISH_FROM` (1.1 m) in front of the rim on his line (farther by what his speed carries him through the gather); a man in front of the rim already nearer than that goes up from where he is, on his own velocity, `start` = `wait`. The read check holds `from`/`start` against the shot event (`commitShot`: where he started the move, that tick).
- **Game 110.** engine `goUpAt` times the jump on `B.standingTakeoff` (spring × freshness × steadiness, into the one `STANDING` record), as the man steered onto his spot stopped leaves the floor (`highSpotAt`). `flyOf` = `windupOf` + `meetOf(...).air`: from the passer's own spot with the windup (`throwFrom`, `atRelease`), from a spot `l` from the man on the passer's side otherwise. hoops-ai `getRun`'s room is the nearest line from the spot (and the half line back), not the line along his heading. Floor `high` (the receiver while `catchMove` is catch-high and the ball isn't his) has hoops-move `lined` cap his run at a line with `carrySpeed(room, highHang)`. tests/live-hoops-reads.cjs holds `flyOf` by throw kind too and its worst rows carry `real` and the stamp's `flies`.
- **Repeats shared (the call counter).** tests/live-calls.cjs loads the compiled live engine through a rewrite that counts every function's calls a tick and, on one tick in `HOOPS_CALLS_EVERY` (25), writes down each call's inputs (the receiver, the closure, the what-if, the floor stretch between `think` and `moveAll`, men by their state fields, short arrays and small records by contents); tests/live-hoops-calls.test.cjs plays the whole game with it and lists each function by the calls its repeats took (with every call inside them) and who asked again, into `.sites-runtime/test-logs/live-hoops-calls.txt` (slow list). hoops-ball: a cell window's slices (`sliceAt`) are cut once and kept on the window (`cutsOf`, `Window.cuts`, `CUT_WIDTH` numbers a slice: its ends long, its run's edges across, the runs apart), and `alongOf`/`acrossOf` read them at every spread and aim. hoops-body: `timeTo` and `stopPlan` are kept in a fixed table of slots a read (`Shared`, 1,024 slots, hashed word for word) under a key of everything the read reads (`legsKey`: the read, the body's id, `SHARED.tick`, the bodies `DODGE.version` says he steers round, `FRAME`, `DODGE.from`, x, z, vx, vz, y, vy, facing, energy, balance, load, want, ask, turnIn, then the read's own inputs, `ARRIVE` for `timeTo`); `stopPlan` keeps the plan as it comes out (before any `legAt` read solves more braking) and copies it into the caller's. The engine counts `SHARED.tick` on in `play` and gives `DODGE.version` (`dodgeVersion`: 0 none to steer round, -1 none put together yet this tick and what-if, else the `DODGE.made` serial `dodgeOf` stamped on them; a read is kept under the version it has once worked out). `SHARED.check` works every kept read out afresh as well and throws on any difference.
- **The football call counter.** tests/live-football-calls.test.cjs plays the football whole game (tests/live-football-play's match, the two staffs calling it) through the same counter (tests/live-calls.cjs), counting only the game's own engine, one tick in `FOOTBALL_CALLS_EVERY` (25) looked at closely, the tick's stretches split at `think`, `settle`, `officiate`, `pickBlocks`, `collide`, `moveBall` and `bodies`; `FOOTBALL_CALLS_TICKS` stops it early for a quick look. The report goes to `.sites-runtime/test-logs/live-football-calls.txt` (slow list).
- **Game 111.** hoops-body `avoid` (the play's steering) is unchanged; it records the meeting it steered round hardest in `AVOID_MEET`. Reads get the same steering through `dodge` (body.ts): the engine points `DODGE.of` at `dodgeOf` (each man's `aroundInto` bodies, once a tick per what-if) in `play`; `stopPlan` calls `dodge` at each leg's start (bodies on at their velocity to `DODGE.from` + the leg's start, `FRAME` for `withPlan`/`runWith` frames): a bent leg runs the `AVOIDED` way and speed until `AVOID_MEET` (flag at leg field 20), a straight one ends when a body could first come into avoid's look (`DODGED[4]`, closest at both their most speed) so the next leg looks again; `PLAN_LEGS` 4, `PLAN_LEG` 21. `timeTo` (`timeRun`) walks the plan through its last bent leg and `rateTime`s from there; nothing bent, `rateTime` as before. laneOf sets `DODGE.from` = the leg's `t0` for a picture of him later (restored in a finally). `dodgeOf` gives 0 for a `controlled` man (hoops-move `drive` has no avoid). A bent leg lasts min(`AVOID_MEET[0]`, `AVOID_MEET[1]` ⁄ the bend's speed off the asked way): avoid's urgency ends once the meeting no longer touches. hoops-ai `paceTo` interpolates between its last two halvings (`loAt`, `hiAt`) instead of returning `hi`. tests/live-hoops-reads.cjs holds a `boardSpot` read made with the ball a shot (now or 15 lines back) as `caromFor` (how far out), and its where rows carry `got` and `how`. hoops-body `lineSpeed(b, d, along, hang, f)`: the most speed toward a line with `along` speed along it that `hang` s of drift and then the plant braking the whole velocity (`stopIn` share u⁄s) stop within `d` (Newton from `carrySpeed`); used by engine `stopsIn` and hoops-move `lined` (along = the other asked axis; hang = `highHang` for the floor's `high` man, else 0). engine `boardReady`, stick-root move: `runToStop` to the reach spot for the floor ticks (to the move's `leave`), then on at that velocity in the air, for both the reach check and the landing's `stopsIn`.
- **Pass read in the air.** engine `passReadFor`: the man it is thrown to (`s.receiver`) once he read the throw (`sawThrow`) or sees it in the air (`seesPass`); his eye's miss is only in `landSeen` (where `closeOut` runs him), never who it is for. `landSeen` takes its miss from `landMiss`: luck keyed on the man and the throw's number (`s.passes`, counted at the release), scaled by ball-to-eyes distance × `EYE_SHARE` × `touchOf(iq)`. The pass read's close-out (`closeFrom` `catchAt`) calls `landMiss` with `s.passes + 1`, the ball where the flight has it and his eyes on his `runToStop` onto the catch's close spot.
- **Textbook miss.** engine `missNow`/`missDown`: `missSpot` (weak side: the shooter's way out mirrored across the long axis, `REBOUND_LONG` 0.4 × shot length, at least `REBOUND_NEAR` 1.2 m), tick = release (or `plan.at`/flight start) + `arcTime` + `DROP_TIME` 0.6 s, and once off the iron (`rim` with a path) the spot is `arcAt` of its own flight at that tick; `caromFor` the nearest point of that ring, floor side, `inside`. No `caromGuess`, `caromRace`, `caromFloor`, `caromPick`.
- **Catch-up foul.** engine `fouler` (the man `guards` the ball, else the first by `timeTo`) for both the play (hoops-ai defend) and `foulIn` (`timeTo` to arm's reach + reaction, + the steal-reach contact, capped by the shot clock). No `FOUL_MEN`, `foulTime`, steering. The call (`mustFoul`) compares `catchUp` fouling and not: per cycle the foul time, free throws by bonus (one-and-one mean p + p², double 2p, their variances), or a shot-clock trip of `2 × TRIP_WORTH` with `TRIP_SWING`, then our `quickTrip`; chance = the mean of phi((mean ∓ 0.5)/sd).
- **Given dribble hand.** engine `pushHow(h, now, held)`: a controlled handler or a dribble move keeps its hand; else the hand whose top (`handTop`) is farther from `ballMan` (seen foes within `PROTECT`, guarding or doubling first, else the nearest), `guard` (pounded low) when he is within `AI.armOff`. No bounce-way reads.
- **Poke, tip, charge, catch look.** `stripValue`: the knock's `dropSpot` (closed-form fall), `outAt` → his team, else `firstTo` (min `timeTo` per team, the knocker without reaction) into `looseValue`. `tap`: the way (out-and-away, or at each teammate) with the most `roomTo` (theirs − ours `timeTo`) at its `dropSpot`, out of bounds never. `setWhenMet`: `timeTo(o, no react) + reactionOf(o) ≤ timeTo(driver, no react)`. `catchShot`: the spot (`passLead` on the move, where he stands still), three/jumper beyond `AT_RIM` else `shotsAt`, `releaseOf` there, `lookAt` at `fly + CATCH_SHOOT + t`; no `atCatch`/`asIf`.
- **Untimed person shots.** hoops-controls `jumpShot` commits a move outside `TIMED` straight away (`e.shoot(p, move)`).
- **Board rating.** hoops-odds `boardOf(p, off)`: `dreb`, or `oreb - OREB_EDGE` (8) on the other team's glass. `handSpread` for `oreb`/`dreb` (rebound hands in `touch`), `AI.getsRound` (box-out roll) and `boardShare` (the read) all go through it.
- **Box-out meet.** hoops-ai `rebound`: `meet` pushes at `p.top` toward the man's lead point (straight at him when it is under his feet), never `steer` (which brakes to stop on the point); `round` chases `boxSpot` with the man's velocity. Contact is held by hoops-move `around` (boards `into`: closing no faster than he can stop at the brace).
- **Box-out pick held.** hoops-ai `boxOutFor(e, p, g, keep)`: `shot.picks[p.slot]` once set is the pick for the shot; `rebound` passes `keep` so the play's first non-null `boxOutPick` is stored; the book's `boardMen` reads through it without storing.
- **Boxed out from a miss.** engine `boxedFrom(p, x, z)`: a man of theirs in `box-out` with `partner === p.slot` and `AI.boxesOut(q, p, x, z)`. `touch` skips such a man for a `rim` ball; `boardSpot` skips such points (not a loose ball). `rebound` books each pair's roll once a shot in `shot.rounds`, and the rebound stamp carries `rounds`, `his` (board skill, height) and each rival's skill and height.
- **Jump shot release read.** engine `releaseOf`: `stop` = [def.stop, wait] when the move waits on his plant; `moveRun(..., hold)` holds the cursor at the stop for those ticks, legs braking (`c1 <= leave`), as `advance` holds it. The shot stamp's `rel` is the read's [speed going up, seconds, off the dribble]; the contest stamp's `went` is the make chance at the release with its inputs.
- **Crashers.** hoops-ai `readShot`: of the men in time for `missDown` (or the first there), the `CRASHERS` best by `skill.oreb` go.
- **Pass read (the play's own lane call).** engine `laneOf`: men read = all five of theirs, and all of his own but the thrower and the catcher, the ball tick by tick off the throw (`laneFlight`, its share at a time `k(t)`). Each of theirs on his play's legs (`legsOf`: the man on the passer to his guarding spot, the man on the catch closing out from his read, everyone else, and the man on the catch until then, off his man from the start of the windup, `flightSpot` with the ball at its release point until it leaves the hand; only a man `flightPlan` has on nobody carried on). On each of his look beats (`s.beat.last` + `readEvery`) through the windup and the flight a man takes his spot off his man afresh, the play's own pick (hoops-ai `offPick` with `floor`: his man at `manAt`, the passer at `passerAt` in the windup and nobody after, the ball where the defense plays it from, the sag he has by then; `sagLine`), each change a leg from that beat; `offSpot` changes the sag only on a beat (a man new to him gets the middle spot at once), and `flightPlan` keeps the sag he has; in every read's steering (body.ts `dodge`) the man guarding the runner (`defWhy` 'man', 'close' with the ball still in the hands, or 'back'; not on the ball or helping) is placed by his obstacle's `go`, set by engine `followOf` as `dodgeOf` puts the tick's bodies together (who follows, what he plays and his sag, as the floor stood then; positions read live): his position now plus how far the play's spot for it (`flightSpot`, `closeSpot` at his kept cushion, `frontOf`) moves from the runner now to the runner then, going at the runner's speed (obstacles carry `slot` from hoops-move `around`; `go` returns false to leave him on as he is going). Inside a throw read (`throwRead` around `meetOf` and `laneOf`: body.ts `DODGE.throw` counts each throw read and `DODGE.throwTo` names its catcher; engine `throwing` holds the catcher, the windup and `closeStart`, the play's own start on the throw, shared with `legsOf`) only the catcher's run has his man follow: off him until his start, closing out on him from then to the release, on as he is going after it; every other man's bodies go on as they are. Once it is out of the hands each man of theirs holds his ground (body.ts Obstacle `holdAt`, engine `heldOf`) only on the man `throwing.after` gives him (the cross-over's covers and marks, set in `laneNow`) or a box-out's man; `byThrow` (body.ts `DODGE.byThrow`) keys per throw the catcher's reads and those of a man whose held man changes or who meets the passer now. A stop leg's run reads its bodies on to the leg's start (`Leg.from`, `stopOn`, body.ts `DODGE.from`). In transition the stopper is asked at every check in the windup (`stopperAt`, kept per tick from now): the passer's own man (`ownOnBall`) back in front of him on his read legs ends it, else of `stopCand` men (on nobody else's man) back in front of the passer the soonest by `timeTo` to `frontOf` him, each on his own read legs; each man's legs are worked out lazily (`legsOf` returns a `LegsRead`, `legsOn` keeps one per man, `bodyAt(t)` works his checks out only as far as `t`, so the stopper's read at a check reads the others' legs only as far as their earlier checks). A getting-back leg carries the man he gets back to (`Leg.round`, body.ts `DODGE.roundOwn`, in `dodgeKey`): the read's steering runs round him, as the play's getBack runs round him (hoops-move `ROUND_OWN`). Steering keeps the side it took round a body while the meeting lasts (body.ts `avoid`, Body `bendSlot`/`bendSide`, in `legsKey`). A read carries its own: `dodge` starts `READ_BEND` from the body at a plan's first leg, runs avoid with it and keeps what avoid leaves (the man's own restored); `planFresh` records it per leg (`PLAN_LEG` 26, fields 24-25; an arrived leg -1); `stopAt` and `runToStop` put the bend where they have him into `RUN_BEND` (his own while his reaction carries him), and engine `bodyOn` sets it on the body it makes, so the next check's leg starts from the side the read had him holding. The book's picture adds a row per man `[slot, -3, (tick from the read, spot x, z, vx, vz, body x, z, vx, vz, round) per leg]`, and each man's book row ends with his steering (Player `steered`: asked x, z, left x, z, meet time, overlap, bent round slot, braked for slot). `dodgeKey` keys the catcher's reads per throw and everyone else's in a throw apart from outside one; engine `carryMemo` keeps a man's carry apart the same three ways. Each leg going with a moving spot starts at the spot's speed as the play reads it to chase it (`Spot.vel`: off his man, the man moved on at his pace with the ball where it is, hoops-ai `offMoving`; getting back and stopping the ball, the man's own pace, `getBack`/`stopBall`; getting back at the rim's step a stop leg, getBack's steer), runs on that frame alone (`withSpot`, no drag of the spot's later way onto his body; body.ts `planFresh` runs a framed plan's first legs on the floor, `PLAN_LEG` fields 21-23: the floor ask `frame + u·ask` bent by `dodge`, across it killed at his plant and along it his run up to it, a tick at the least each, the frame's going taken off; the last leg in the frame), and is aimed again from where his legs have him at any check where the spot is not where the leg has it or goes otherwise (`drifts`), as the play re-aims its chase every tick. Whether a man getting back is back in front of his man is read at the checks on his beats and for a man new to him, held between them, starting from his own held call when he played it this tick or the last (`backHeld`, hoops-ai `backNow`, Player `backed`); his beats are checks. For the book's picture each man's checks go ahead of his legs as a row `[slot, -2, tick from the read, what he plays (-1 his man, -2 the ball, else the slot he gets back to), back (1, 0, -1 none) …]`; the man on the passer and the man closing out take their cushion afresh on their first beat at it (`cushionPick`, shared with `cushionOf`: the man on the ball from his beat in the windup, the man closing out from his first beat closing out, `closeSpot(…, gap)`, `ballGuardSpot(…, gap)`). On each of his look beats from the tick he sees it (`s.beat.last` + `readEvery`, from `passSeenIn` after the release) the read asks the play's own function where he would go for it from where his legs have him then (hoops-ai `laneSpotOf(…, speed)`: on his feet bent down or reaching every other tick, else up in the air for it, the first whose `pickChance` at the ball's speed clears `GO_FOR`, else the surest found; the catcher carried, `intoCatcher`), and the first beat it gives a spot, the play's call on it (`laneGoes`: `pickChance` at that spot's depth over `GO_FOR`). Goes: hit = `raceChance` of the most his legs have over what it takes on any point of it from that spot on (`laneSpotAt`/`highSpotAt` margin) over `raceSpread`, taken = hit × that pick. Stays (or no spot): his hands from his standing shoulder (arm + ball radius, `handGap`) against the ball every tick from when he sees it to the catch (every 4th, then each tick round the nearest), only facing it (`CATCH_FACING`, turning to it at his `turn` from when he sees it); hit = `raceChance`, pick at the depth there, square to it when it comes into his chest. A man farther from its way than his top speed, reach and jump-out get him in its time is read as no spot. A mate never runs to it: only his body where he is going on to (`carried`), radius + ball radius, and one it comes into is ours. Each row for the book: slot, call (1 goes, 0 stays, -1 no spot), hit, pick, the call's tick after the release, where the read has him then, its spread, his margin, the call's pick, the share of its way and his spot, where his play has him at the release and the catch, his own eye's error on it.
- **Hips round in the carry.** hoops-body `stride` keeps `want` (what his hips allow this tick), `ask` (allowed facing the goal his hips turn to) and `turnIn` (seconds of turn left, at `spinOf`); `carry`/`carryAt` run the carry at `want` until `turnIn` (after any air), then on from there at `ask` (`CARRY_ON`), so `goneTo`, `heldAt`, `timeTo` and every read of a turning man go as `stride` plays him. engine `meetOf` with a windup reads the throw's distance from where `goneTo(to, windup)` has him at the release, as `throwPass` does then.
- **Read against play, every pass.** The whole-game file (`laneCheck`, tests/live-hoops-book.cjs) holds each pass's read rows against each man's call in play (`laidFor`/`laidGo`/`laidPick`/`laidMargin`, also on each man's book row), and its own test (on the same game, whatever else the game's checks fail on) fails on a call that differs beyond the read's error: inside it only when the read had him within twice its spread and his eye's error of where he was on the beat of the call (a row with no spot for him keeps where the read had him on every beat, its last field, held against his own call's beat in play), and the call was close (a pick within 0.1 of `GO_FOR`, or the other side's spot only just in reach).
- **The legs and every read of them, one law.** A tick of the legs (`stride`, `legsInto`) works along the way he asks to go and across it: along it he speeds up (his first step fading by what he has going that way), brakes at his plant when faster than he asks, and kills at his plant what he has going against it; across it he kills what he has at his plant. The read's carry (`runAt`) and run (`runFar`, `setFar`) are that same law in closed form, taken a tick at a time (`STEP`: half a tick of the speed gained or lost; the speed-up's rate per tick, `Rate.k`), so a read of where his legs have him is where they do, braking, speeding up or cutting.
- **A throw reads its man at the release.** `meetOf` read before the throw pictures the man as his legs have him when it leaves the hands (`atRelease`: where, how fast, standing or on the move), which is how the throw in play reads him (`throwPass`). Thrown to, through the windup, he goes on to the spot he was going to as his steering takes him there (hoops-ai `holdCourse` steers to his `toward`; with none, on at the run he last asked his legs for), as every read of him has him (body `onCourse`).
- **One read of a throw a tick.** `passWays` keeps each throw to a man (passer, man, man left out) for the tick: the passer's choice (`passPlan`), the catcher's look at the ball coming to him (`tripLook`, `safestPass`) and the surest way (`passWay`, `safePass`) all take that one read. A man's carry going on as he is (`carried`), whole ticks on, is kept for the tick and for his body as it is (`carryMemo`), read again the moment anything his legs go on changes.
- **Hands at the deepest tick.** engine `touch`: a man whose grip on the ball is deeper next tick (`arcAt(tick+1)`) and whose hands are still out then (`outNext`) is left for next tick; so `closest` equals the grip now when he takes it.
- **Triple-threat ball.** hoops-run `carry`: a loop with ball keys (triple threat) sets `b.anchor` to its first key, eased in over `blendIn` from `grab`. `pump-fake` keys end `[18, 'triple-threat']`.
- **Transition get-back.** hoops-ai `getBack` (defense, not `back` of his `mark`): `chase` to `frontOf(man)` (`PICK_IN` 1.2 m toward the rim, the rim's `UNDER` step when nearer), at `p.top`, with the man's velocity; `steer` to stop when that is at the rim. `stopper`: with the ball's own defender not `back` of it, the uncovered defender `back` of it with the least `timeTo(frontOf(ball))`; `stopBall` chases there (live, `s.poss.early`), before `getBack`. Marks never change. The shooting team's get-back men steer to `backSpot` at `p.top`.
- **Rotation.** hoops-ai `rotate`: once one defender covers the man a helper left (`cover`), no other rotates to him (`pickUpRoller` the same), so `crossOver` never gives two defenders one man.
- **Box-out meet.** hoops-ai `rebound`: a defender ahead of or level with his `boxOutPick` man sets `p.into` to him, so `around` holds him (no stepping round) until the box out starts. While the ball is up (`Floor.boards`), `around` also lets the man a defender is going `into` skip avoiding him, so the two meet body to body from both sides.
- **Pass coast.** hoops-ai `coastsIn`: the engine `pass` refuses a staff throw (not a person's, not the inbounder's in `set`) whose `coastGo` drift takes his body over a line (engine `outside`: `radius` in) at any tick up to the move's `release` marker.
- **Box-out approach.** hoops-ai `rebound`: not yet `boxesOut`, level or ahead (dot ≥ 0) → steer at the seen man led by `dist / top` at `top` (contact starts it); behind → `boxSpot`.
- **Box-out hold.** hoops-ai `holds`: 'box-out' holds while `boxesOut(p, partner, missDown)` and nobody has the ball, at any speed (the engine's `locomotion` would otherwise swap it for a gait above 1.2 m/s the same tick it starts).
- **Fresh look.** hoops-ai `handler`: every pass, his shot and his drive are read on the look that decides (`readFloor`); the pass he throws is the one read then.
- **Where a man will be.** hoops-body `carry`/`carryAt` give a man's run carried on with his `want` on his ratings (`rateOf` capped at what he asks: `setOff`/`setFar` along it, braking at his plant when faster than he asks, what he has going across killed at his plant); `goneTo` stops it at his `toward`. `passLead`, `screenAim`, the screen read, the box-out meet, `blockedAt`, `heldBallAhead`, `dribbleAhead`, the dribble's push spot and `overAndBack` all read it; `timeOver` and `farFromStill` give the run's time over a distance and its reach from a standstill.
- **Shared reads by the man (game 128).** Body `legsKey` keys a leg read by the man's ratings record (`skill`, else the body itself) plus his slot, `into`, `top`, `plant` and `accel`, so every copy a read makes of a man (`bodyAs`, `{ ...m }`, the stopper read's copy of the passer) shares the man's `timeTo`/`stopPlan` read on that tick; every field a leg read reads is in the key (`SHARED.check` holds kept against fresh). `SHARED_BITS` 13 (8,192 slots) so a heavy tick's reads don't evict each other. Engine `think`: before the man with the ball decides, his teammates' choices go in and the tick's kept reads are dropped (`forget`) only when one of them changes a field's value (`sameValue`: a record or list made afresh with the same in it is no change).
- **Game 120 batch (on game 119's code).** hoops-ai `offPick` `side` is 0 within `MIDDLE` (1 m) of the middle line. Engine `releaseAt` takes the throw's `aim` (laneOf and glassStops pass the heading from the passer to the man now, `pass`'s `K.start` aim). `closeFrom` re-takes the cushion on each beat from its first (`pickAt`: `armOff` off `whereAt(to, bt)`, the far cushion at the arc off a non-shooter), the windup leg at the release with the gap then. Body `avoid`: `held` (the body he bent round last tick with a side) keeps `bendSide` in the miss branch; holding a side in front of the body (`bendSide` not `behind`), the across branch needs `|across|·t > m·CROSS_SWITCH` (2).
- **Pass read legs (help, cross-over, getting back, close-out).** engine `laneOf` `legsOf`: a seg per change in what `defend` has him play (`segs`), each leg from where the last has him (`add`, `bodyOn`); a steer target (help spot, close-out, the fouler at the passer) is a `stop` leg read on `runToStop` (the steering's own arrive, `aimTo`); a spot he goes with (off his man, the guarding spot, getting back, the stopper) is the play's chase read in closed form, body `runWith` (`aimWith` is `aimTo` in the spot's frame: `runToStop` there, `wx`/`wz` the spot's going, with `rateOf`'s `going`/`across` leaving what his top closes along the line to it (`withLine`, as `aimWith` asks it) while his speed-up keeps the rate it has on the floor, and `setOff` killing only what he has going away on the floor; the spot where it is and how it goes as the leg starts over hoops-ai `AHEAD`, carried on with the spot's own way), standing where the play's `settled` has him settle (`still`); a leg off his man is checked at every scan point (`parts`): where `AI.settled` on his body there against the leg's spot and its going over `AHEAD` differs from the leg's `still` (a moving leg only while the spot goes under `QUIET`), the legs are read again from that check, so a man settled at a spot that drifts starts off it and one going settles; the off-ball spot plays the ball at the passer's feet (`whereAt(from, t)`, engine ballSpot) while it is in his hands (a leg started in the windup through the release) and the ball after; every body the legs give (`bodyOn`) has its hips turned (`hipsAt`, body `hipsOn`: from the leg body's facing toward the leg's `face`, `spinOf` at his speed then, `turnIn` and `ask` set), the goal through hoops-move `runOrFace` (the `Spot`'s `face`: off his man hoops-ai `offFace`, close-out the catch inside 2 m; on the ball, help, foul and stop the passer, `toPasser`; getting back none, the way he runs); no read runs a man straight at a spot. Engine `think`: the ball man's teammates' held-aside choices (`mine`) go in before he decides, all but `BODY_KEYS` (what `stride` sets: x, y, z, vx, vy, vz, facing, turnIn, want, ask, gain, pushOff), then `forget` drops the tick's kept reads; the defense's and their bodies after. `hipsAt` asks the legs with the play's own aim at the leg's spot (body `aimTo` for a stop or settled leg, `aimWith` with the spot's going otherwise, at his top; on as he goes on a leg with none), its heading the goal when `runOrFace` gives none, and `hipsOn` sets `ask` and `want` from it as `stride` does (`keepUp` too). Body `aimTo`/`aimWith` answer into one `AIM` pair (every caller destructures it at once). Body `avoid`: A bend meeting where the body's going across the line of the closing (`across`, its velocity on the normal to `w - o.v`) times the meeting time is more than the miss bends to the side it comes from (`-sign(across)` on that normal), else off the miss as before. The defense as the ball leaves the hand: hoops-ai `helpDefense` returns in all of a throw's windup, its cancel window too (`driving && s.receiver >= 0 && e.winding(h)`), so the read simulates `crossOver` into `marks`/`covers` (`manThen`; a zone's man on nobody's man is `manOf`'s zone man). The help (`helpFrom`): planted held, else `meetDrive`/`plantFor` off `passerAt(t)` on his beats, once planted kept (`helpSet`). The man on the catch (`closeFrom`): `closeSpot` off `manAt(to, t)` in the windup, off the catch after it, kept cushion until his first beat closing out. Transition: the plain legs are scanned at seg starts, every `GETBACK_STEP` ticks and the release; only if `defend` would have him stop the ball (`stopper`) or get back (`early`, set, or behind the ball by the play's own rule, hoops-ai `behind`/`BEHIND`, `cover < 0`, not `back`) are the legs read again step by step, chasing `frontOf` the ball or his own man, a fresh leg at every check (as the play's `chase` aims him each tick). Body closed form: going faster than he asks, the run brakes at his plant down to it (`smoothFar`, `runSpeed`, `setAcc`), as `legs` and the carry (`runAt`) do, never easing down at his first step; `setFar`/`setSpeed`/`setAcc` kill what he has going away only while there is some (`t < SET[0]`), so a man already going the right way is on his run, at his speed, from its first moment. Going on as he is (`onCourse`, behind `goneTo` with no spot and engine `carried`): a man steering to a spot (`toward`) on `runToStop` to it capped at what he asks (`toward[2]`), any other on his `carry`; `heldAt` is on his course too (`onCourse`). Engine `carried`'s kept carry (`carryMemo`) is keyed on his `toward` as well (`sigOff`, no array made per look). A man farther off the throw's way than his legs at the most he goes (`max(speed, top)`), his reach and jump get him in all its time has no legs worked out (`far`; the book gets his carry). The scan reads where his legs have him only when needed (`playAt`: never covering or without a man; outside transition and the set's start only with the ball within reach of being past him, `reach * t`), his body into one look record (`bodyAs` into `look`, `manAt`'s one copy per man, `SHADOWS`). `meetOf`'s secant keeps the times either side of its answer (`lo`, `hi`), halving when a step leaves them, and answers with the nearest it met.
- **Pass time.** `meetOf` places the lead for `lead` (the flight to where he stands) and `meetAir` gives the throw's time: a line (`lineThrow`) in `hold` (`lead` to a man on the move, 0 to one standing: his hardest) (up to the `LINE_HIGH` loft, never under his arm's hardest), a lob or bounce its own; `throwPass` throws with it and `laneOf` flies it. `laneOf`'s hand reach is `reachAt` (shoulder, full arm, at the ball's height; a man going for it bends to a low one). The man on the passer (`AI.guardsBall`: the play has him on his guarding spot or closing out to it) is read going with `AI.ballGuardSpot` as the play's chase has him (`runWith`), the spot `man` and `zone` steer to. The receiver holds his course through the windup (`holdCourse`); every read of a throw starts it where `throwFrom` has the passer at release, and `throwPass` throws from his body there. After it (a no-look once he sees it) hoops-ai `goGet` fixes his run on his first tick going for it (`p.getting`, keyed on `passTick`): `getRun` gives the spot (`catchSpot`) and his pace through it (0 for a man under `CARRY_FROM`), and he chases the spot that far short of it at that pace each tick. Engine `think` fixes it first thing on the tick he goes (hoops-ai `fixGetting`, before anyone's legs move that tick) and keeps him as that tick finds him (`catchBody`). Engine `gettingTo` reads it (`runToStop` standing, `runWith` on the move; `gettingPlan` once) and `catchRun` carries it on into his catch: on the run while his catch leaves his legs free, from the tick its jump has him up (run.ts `upIn`, which `stride`, `moveLegs` and `moveAll`'s takeoff all go by) on at what he left the floor with, as high as `liftAt` at `cursorAt` with the hang his takeoff the tick before gives. `caughtBy` finds the tick he takes it with the play's own `pullsAt` (his body where his legs had him the tick before, as high as his catch has him that tick). `laneOf`'s `recvOf`/`recvAt` start from where `carried` has him the tick before `recvT0` (his catch spot `reachSpot` off `catchAt` where it is thrown, `inside`; his catch due as `catchTick` times it) for `whereAt`, `manAt` and `catcherFrom`, and every read of the throw ends at `end`, the tick `caughtBy` has him take it (`taken` in the book's pass stamp); hoops-ai `jumpLane` reads him with engine `catcherNow` (once a tick, as far as the tick he takes it), and before he is on his run, going on as he is as far as its getting there, as `laneOf`'s `lastFrom` has it. `passReadFor` is the man it is thrown to (`thrownTo`) once he has read the throw (`sawThrow`) or seen it in the air (`seesPass`), null before. For the book: hoops-ai `defend` sets `p.defWhy` (man, help, close, lane, stop, back, zone, press), `laneOf`'s legs carry `what` they play, and `pictureThrow` (the book's own time, wrapped round `readPass`) works the chosen throw's read out again with `picturing` on, each man's leg starts and his spot every `PIC_EVERY` ticks into the throw's `pics`. Each leg's run is worked out once as it starts (body `stopPlan`/`withPlan` into a `PLANS` record reused throw to throw; `stopAt`/`legAt` read it). Body `arriveFar` keeps the braking start the solve met (within 1e-7 either side) rather than the bracket's top, so `runToStop`/`onCourse` read a man at his asked speed braking from the same moment at every time. `passLead` and `atRelease` take his spot and going from one `onCourse` (no difference of two reads). `throwWay` returns its `meet`; `planWays` keeps it in the `Plan`; `readPass` stores it with the man it is for (`to`), and `throwPass` throws to that meet (`meetOf` at release only for a throw nobody read). Hoops-ai `laneSpotAt`/`highSpotAt` skip a point farther than body `coverMost` (most of `|v|` and his top over the time, plus `2·STEP·top`) before any leg read; `laneOf` pictures each defender per beat into one `beatBody` copy. `runSet` leaves the push alone while the handler is `winding`; hoops-ai `offBall` holds every man of the passer's on his course (`holdCourse`) while the passer is `winding`. Hoops-move `around` treats a defender's own man (`cover`, else `mark`) as `into`: held, never stepped round. `getRun` caps a catcher's carry at body `carrySpeed` (drift through `highHang` then stop by his plant within `inside`).
- **Pass track.** The `pass` stamp carries `lead` (`meetOf`), `aim` (after `passSpread`), `spread`, `body` (the catcher at the throw), `land`, `flies`, `catchMove` and `catchAt`. Through the flight `trackPass` notes the catcher every `TRACK_EVERY` ticks (`PassRow`: after, x, z, speed, move, `catchWhy` from hoops-ai `offBall`/`inboundOffense`, his `catchSpot`, his distance to `land`) and when his catch move starts; `pass-uncaught` and the book-only `caught` line carry it.
- **Book.** Every AI `e.pass` is preceded by `told(e, p, path, …)` (`passWhy`, kept only when the throw starts); the pass stamp carries `pictured` (`laneSeen`); a steal carries `touch` (`passTouch` from `passHands`: move, depth, need, saw, after, guards); an `up` event (at the release) and an `iron` event list every man (`boardMen`) (distance to `missDown`, move, box-out partner, a defender's `boxOutPick` and his distance to him); every board line (`up`, `flight`, `iron`) also carries `ball` (`boardBall`: x, y, z, state) and each man's distance off the ball and his `boardWhy` (hoops-ai `rebound`: `up`/`go` + board move, `box`, `meet`, `round`, `nobody`, `crash`, `back`, `unread`, `busy`, reset each tick in `player`); a rebound carries `rivals` and `boxOn` (each box out's start tick). `note()` stamps book-only lines (no `book()`, no `signal()`): `up` at the release and `flight` every `FLIGHT_EVERY` ticks (up to `FLIGHT_MOST`) while the ball is up, each a `BoardMan` list (slot, distance to the miss, move, box-out partner, pick and distance, in front, speed, mark and distance, job or `into`). Every AI shot goes through `shotFor` (`shotWhy`: path, q, keep, extras); the shot stamp carries `why`, `q`, `keep`, `also`, `clock`, `trip`, `nearest` and `guard`.
- **Box-out pick.** hoops-ai `boxOutPick`: a man is going to the glass when `timeToStop(defender, man) < timeTo(man, g)` or `timeTo(man, g) < timeTo(defender, g)` (he has the inside). `boxSpot` on a man standing on `g` goes on him from the defender's side.
- **Crashing.** `readShot` (hoops-ai) sends a man of the shooting team to the glass when `B.timeTo` him to `missDown` is within the time until the miss comes down (`missNow`), or nobody of his (as he sees them) gets there sooner, while fewer than `CRASHERS` (3) have gone; the rest get back. No crash/back weighing (`boardAdds`, `backSaves`, `runOf` are gone).
- **The box.** A man plays a game once he is on the floor; minutes are whole and add up to the
  game's (`fillMinutes`).

Checked by `tests/live-hoops-games.test.cjs`, `tests/live-hoops-game.test.cjs` and `tests/live-hoops-seasons.test.cjs`.

## Basketball tuned to real life (built)

Both basketball engines play to the real college game in the repo's data (`hoops/data.ts`
calib, Sports Reference): pace, points, three-point share and rate, two-point rate, free throw
rate and percentage, turnovers, offensive rebounds, assists, steals, blocks and fouls, and how
far apart teams finish for a gap in talent. Neither is tuned to the other.

- **The live engine's bodies at the ball** (`hoops-odds.ts`, `hoops-ball.ts`). Nothing in the
  live engine is a league rate. A shot's make is what the ball does: the shooter's release has
  an error in its speed and direction (his touch for the shot, read on one fixed rating scale,
  `touchOf`; the speed the range asks of his legs; his body's speed; a hand
  in his face and that defender's rating; going up off the dribble; a person's timing; contact
  through it), it is put at the middle of the throws that go in from there and drawn once, and
  the ball flies through the air off the iron and the glass. A free throw is the same with his
  touch at the line. A hand that goes at the ball lands off where he puts it by his own hands'
  error, drawn once for each go at it: past the middle of a shot it blocks it, short of that a
  fingertip pushes it off its line; on a handler's ball it knocks it loose when what it gets of
  the ball at the speed of the swipe beats his hold; on a pass it catches it when it gets far
  enough onto it for how hard it comes, or turns it; on a rebound the deepest hands have it and
  two onto its middle tug for it. A catch or a dribble gets away when his hands miss it by more
  than they close on. The referee calls the contact he sees. The chances the AI weighs are the
  same physics read ahead (the share of a shooter's release spread that goes in, the share of a
  hand's error that gets there), so it never rates a play differently from what the ball will
  do. The constants are of human bodies, set once; nothing is measured from the engine's games
  or anchored on the league's rates. One distance is "at the rim" (`AT_RIM`) for the shooter and
  the referee: a dunk or layup let go short of it is a runner.
- **The game around the chances.** Each staff plays its own pace (`tempo` from the style): it
  pushes when it has numbers, otherwise walks it up and runs its set before settling. A game
  decided late (ahead by twelve or more with the lead past a point for every
  twenty seconds left in the last seven minutes) goes to both benches, except a person's team
  that is behind. An assist is a pass the
  scorer shoots off within two and a half seconds, after at most two bounces.
- **The basket.** A miss off the iron or the glass is the basket's while it can still go in: on
  the ring, in the cylinder above it, or coming down at it with all of it above the ring. A hand
  on it then is goaltending (it counts) or interference or goaltending by the team that shot (no
  basket, the other team's ball), and nobody takes it there, free throws too; once it can't go in the try is over and it is anyone's.
  The glass is a slab: its face and edges are in play, and the back of it or the arm behind it
  is out of bounds, as is a ball that comes up through the ring from below. A hand at a ball in
  the air is judged at the closest the ball comes to it.
- **Defenses.** Against a zone the man with the ball drives with the man who had him playing it
  all the way, a man in the paint is fronted, and the zone's deepest man stays by the rim.
- **The ratings sim** (`hoops/sim.ts`, `season.ts calibOf`). Its own possession model of the same
  rates: each real rate is the average matchup's, and a matchup's edge over the season's average
  moves it, widened for the real spread of matchups, so a season's box scores land on them with no
  correction factor.

Checked by the run's one whole game, the scheduled game `tests/live-hoops-game.test.cjs` plays staff against staff from the tip (its box against the real
rates, wide bands: one game tells a rate that makes sense from a broken one) and the season test in `tests/hoops.test.cjs` (every player's
season: every rate within 6%), against the same real rates (`tests/hoops-real.cjs`).

## Football controls and camera (built)

A person plays a whole football game live from Quick Game (Versus the computer, Play Live). The
screen is `components/dynasty/live/live-football.tsx`; everything that decides is pure and tested
in `lib/dynasty/live/`, and the screen only wires devices, the scene and the HUD to it.

- **The game around the snaps** (`football-game.ts`). `LiveFootballGame` keeps the match: each
  snap's setup from the match and both calls (the staff's for a side nobody plays), the live
  engine to the whistle, then `applyLive` (`football.ts`) writes the result back the way the
  ratings sim's event would, with the play clock's runoff. Every snap is saved with its inputs,
  and `replaySnap` plays it again exactly, for replays and highlights. The coin toss sets who
  receives and which goal the home team attacks first (`homeFirst`).
- **The camera rig** (`football-camera.ts`). Each frame `pickShot` names the view (Line,
  Carrier, Target, Read, Trench, Kick, Return, Block) and its subjects with a weight (must,
  should, nice) at their lookahead spots, from the person's player, his role and the preset
  (Standard, Zoom, Wide, Sideline, All-22, each with five steps of height and
  distance). `fit` solves the distance so every must subject sits in the middle 80% of the frame;
  the `Rig` follows on critically damped springs (stiff for a runner, soft for a dropback), widens
  fast and tightens slow, holds its heading through a live play, whips across on a switch,
  cranes down from the huddle into the snap, and shakes a little on a big hit. What the frame
  can't hold becomes an edge marker. On kickoffs and punts the receiving view starts near the
  returner, frames nearby coverage and brings the ball into the shot as it approaches. On field goals and extra points the kicking side sees the
  uprights throughout, while the rush view pulls back to the posts after the strike. Replay
  angles frame the action using the recorded ball
  and players, and the free camera orbits the ball at its current height.
- **Controls** (`football-controls.ts`). Keyboard, gamepad and touch all end up as the same few
  controls (`Controls`), and `sample` builds each tick's `Input`: the stick read against the
  camera's heading (kept through a turn until it is let go or a second passes, past a 12% dead
  zone), taps, holds and double taps on a receiver turned into a bullet, touch or lob, a
  carrier's moves, the pre-snap menus as engine commands, and a kick's whole strike as one
  command with its power and line. The devices themselves are `components/dynasty/live/football-devices.ts`
  (keyboard, gamepad) and `touch-pad.tsx` (the phone's floating stick, swipes and buttons).
- **Flags** (`football-engine.ts`, `football-game.ts`). The engine calls false starts and
  offside at the snap, holding when a beaten blocker grabs his man, defensive holding in man
  coverage and pass interference on a contested ball, and ends the snap with `penalty`: the play
  as it stood is the result's event and `accept` is the snap with the foul enforced. A foul before
  the snap, or fouls on both sides, have no choice. `LiveFootballGame.finish(accept)` takes the
  person's choice (`flag` says when one is owed) or `staffAccepts` for a staff, and `applyLive`
  counts the team's penalties.
- **The director** (`football-director.ts`). After each snap `packageFor` decides the hold, the
  moment (touchdown, takeaway, safety, a field goal as a half ends, with the tick its slow motion
  centers on), the celebration, the
  automatic replay's angles and its decisive tick, the player card and the drive summary.
  `highlights` picks the half's or the game's biggest plays and `playerOfGame` the player of
  the game.
- **The broadcast.** The stadium open, the run-out, the coin toss, the hold,
  moments, celebrations and replays, the quarter break, halftime and the final with highlights;
  every shot skips with any button. The field is the home school's own stadium from the venue
  builder, drawn by `field-scene.ts` with the line of scrimmage, the line to gain, routes before
  the snap, the kick's aim, the ball's trail and the flag. Dead balls, moments and replays (but
  the all-22 and free angles) ease in depth of field on the ball or the player the shot is on,
  and slow motion adds motion blur (`motion-blur-pass.ts`, each frame blended with the ones
  before at the same rate whatever the refresh, started clean on a cut). The moment plays the
  snap's frames from its decisive tick on at 0.4 speed.

- **The whole game's book, tick by tick.** The whole game's run (`tests/live-football-play.test.cjs`)
  also writes `.sites-runtime/test-logs/live-football-game-book.jsonl.gz` (`tests/live-football-book.cjs`;
  gzip pieces, read with `zcat`), one line per tick: `k` the tick; `st` the snap's whole state
  (the ball, the kick, the read, the throw, the blocks, tackles, pile, flags, every lane and pick
  read kept on it); `m` every man's row, each field of his that changes while the snap plays in
  the order the first line lists (`f`: his spot, speed, facing, move, assignment, target, block
  and jam, grabs, keys and reads, his catch, energy, effort, contact, balance and the rest); `n`
  every man's build (id, name, spot, position, physique, ratings, biases) on a snap's first tick
  and whenever the men change; and `c` every call the tick made three deep under it, in order:
  its depth, its name, the man it is about, what it was asked and what it gave (each man's job,
  the reads it weighed, and what those answered), and every read that pictures another man
  however deep it was made (`ahead`, `routeSeen`, `played`, `rushClock` once a tick,
  `handsFirst`, `takesHigh`); `bl` the blocks by the men in them. A man is `#slot`, the snap's state `$s`,
  numbers to the centimetre. The book's own time is left out of the game's cost per tick
  (`[book]` line); its hooks on the engine's methods add about a millisecond a tick it can't
  leave out.

- **Every read against the play.** After the whole game, `tests/live-football-mismatch.cjs`
  holds every read in the book that pictures another man against what that man really did, and
  the game test fails on any kind off past its margin (report in
  `.sites-runtime/test-logs/live-football-read-mismatch.txt`: each kind's count, its mean miss
  and spread over the snaps, and a failing kind's worst ticks). Spot reads (`ahead`, `routeSeen`,
  `played`) against where the man got to, along his own way and across it on the side he bent
  to, half a yard; held only where their picture says it holds (while the passer has the ball;
  a route up to the release, a defender up to his reaction to the windup). Time reads (a free
  rusher's legs to the passer in `rushClock`, `handsFirst` against the tick the man's hands had
  it) a reaction's 0.15 s. Odds and yes/no reads (a block's shed odds over the next second
  against the men off it a second later, a defender's `takesHigh` against the catch the man went
  up for) one in ten. A kind fails only past its margin and three standard errors of its snaps'
  own spread (the dice and each man's read margin are in that spread), and needs eight snaps.

Checked by `tests/live-football-play.test.cjs` and the person tests in
`tests/live-controls.test.cjs`.

## Football real games (built)

The school's own scheduled games are played live: the regular season, title games, bowls, the
playoff and the FCS playoff, full length, with the season's rosters, schemes and staffs.

- **Where.** `PlayButton` (`components/dynasty/play-live.tsx`): Play Live, on Home's stage (with the sim), the schedule's rows, the bowl and
  playoff cards and the playoff board. It is the one way a game is played. A game against
  another league member is played online against them (Online head to head), and the league
  refuses `footballLive` for it.
- **The kickoff.** `liveMatch` (`engine.ts`) builds the match from the schedule as a full-length
  game; `matchNumbers` gives the lineups their numbers.
- **The record** (`football-game.ts`). `LiveFootballGame` keeps a `GameRecord` as it goes: the
  toss (heads or tails, the choice, the goal), then each step: a snap with the person's call, their
  inputs (`packInputs`: runs of the input as the engine reads it, packed in bytes as base64, about
  400 KB for a whole game on an analog stick) and their choice on a flag they owned; a timeout; a
  person leaving an online game; or a sim to halftime or the end. A
  snap never runs past the engine's `LONGEST_SNAP`, and a record holds a snap to the same bound.
  Everything else follows from
  the match: `prepare()` makes the staffs' clock decisions and, with the person on defense, the
  other sideline's offense call, once before each snap; `play(call)` checks the call fits the
  side, the moment and the school's own book (`callFits`), takes the staff's call for the other
  side and ices a late kick. `sim(to)` plays on with nobody at the controls; `simming` and
  `replaying` are the same a step at a time, so the screen runs them a slice of a frame at a time
  with its spinner up.
- **Into the season.** The `footballLive` action plays the record again from the kickoff with
  `finishGame` (`replayGame`, then both staffs finish anything unplayed) and keeps the result the
  way a simmed game is kept (`commitLive`). A league queues it as a member's action and replays
  it in the turn, so the result never comes from a device's score; the league API takes a live
  record up to `MAX_LIVE_ACTION`. A record that could not have been played throws.
- **Quitting.** Quit Game leaves the game unplayed: nothing is kept, the dynasty doesn't wait
  on it, and the next Play Live starts it fresh from the kickoff. Only a final goes into the
  season.
- **The open** bills the game: the bowl or title game's name, the playoff round or the rivalry's
  trophy, the poll ranks, at or vs.

Checked by `tests/live-football-real.test.cjs`.

## Football tuned to real life (built)

Both engines are measured against the pinned 2025 references (`football-baseline.json` for play
rates, `football-game-baseline.json` for team games) and tuned toward them on their own, never
toward each other. Each gap was traced to the behavior behind it and that was fixed.

- **Contact.** Tackles and blocks start from a reach window (`inReach`: distance, a cone in
  front, closing speed) rather than an exact lineup, and the tackler eases into the lineup over
  a few ticks (`LUNGE`). A made tackle drives the carrier on by his power against the tackle
  (`drive`) until he is down (`TACKLE_DOWN`); forward progress is where the ball is.
- **The run game.** The line run blocks from the snap on a designed run; zone blockers prefer the
  playside man; the back runs through the mesh on his track, through the spot he is reading at
  full speed, and reads the real openings at the line (the bodies there, his blockers' and
  theirs) a yard apart, reading again until he is through. Run fits play their gap only while
  the run can come to it: past it, the force and alley stay outside the ball and the rest pursue;
  the backside edge trails; the defense chases a pitch in the air.
- **The passer.** Pressure counts a rusher only once no blocker is squaring up to him; a free
  man cuts the drop short and the passer gets rid of it (a man he can hit, or away past one in the
  area); a short read under a deeper one is a high-low; a window must hold his own miss
  (`miss`: the throw's length and his accuracy, growing fast past the intermediate range).
- **Turnovers and flags.** Any tackle can knock the ball out (about one in a hundred, more on a
  strip, a big hit, a sack or a gang tackle). The officials also call personal fouls and face
  masks at the tackle (`SnapResult.after`: the play stands and `applyLateFoul` walks them off
  after it), and interference on a catchable throw that got past a receiver with his cover man
  draped on him.
- **Talent.** Block, shed and pass-rush wins lean on ratings about half as hard as before,
  tackling about two fifths less, and top speed and acceleration about half and a third less, so
  a talent gap gives margins near real ones rather than double. A tackle needs the carrier not to be pulling away (that is
  a dive).
- **The ratings sim.** Short throws complete more and long ones less, the catch-and-run tail is
  shorter, fewer runs are stuffed or pop for ten, field goals follow the real curve by distance,
  the fouls are a table of the live game's kinds (kicks draw only the ones before the snap, a
  kneel or a spike none, and a foul at the tackle comes after the play), and the schemes' run
  rates give the real run and pass mix.

Checked by `tests/football-gameplay.test.cjs` (`staff-played live games score, pass and run like
real ones`) and `tests/football-realism.test.cjs`.

## Online head to head (built)

Two people on two devices play one live game, in either sport, each device running the whole
game. It is the one way a game is played against another person: a league game between two
members (football and basketball) and a Quick Game against a friend or a rated opponent. A game
against the computer is Play Live on one device.

- **The link** (`live/link.ts`). A small room per game (`worker/game-room.ts`, a Durable Object)
  introduces the two devices, which then talk directly over WebRTC data channels found with free
  public STUN servers. Inputs go on a channel that never waits for a lost packet; everything else
  on an ordered, reliable one. Until the direct link is up, or where a network blocks it, the
  room relays the same messages. A big message (a game record for a device that catches up) goes
  in pieces. The room keeps only the game's start and clears itself out after 6 hours.
- **The seats.** A league room is named for the league, the game and both schools, and seats only
  a signed-in member whose school plays it. A quick game's room is its code; each seat belongs to
  the first device that takes it, with a token kept for the tab so a reload rejoins.
- **The start** (`live/online.ts`). The home device builds the game and hands it to the room: a
  football match with every player's number, or a basketball game's options. The away device,
  and any device that reloads, builds the same game from the room's copy. A league game is built
  from the league's shared world, seated at the home school (`versusStart` in `engine.ts`, run in
  the league worker), so whichever device builds it, and the turn that plays it again, have the
  same game.
- **Rollback** (`live/netplay.ts`). Play runs in stretches (a football snap, a basketball run of
  play to a dead ball nobody stops for). Each device plays its own person's input a few ticks
  late (`delayFor`, from the link's round trip, fixed for the stretch) and the other's as it
  arrives; a tick the other's input hasn't reached plays with their last one, and when the real
  one differs the stretch goes back (`save()`/`restore()`) and plays forward again. A device never
  runs more than `WINDOW` ticks past the other's last known input, and the one ahead holds back a
  tick now and then. A stretch ends once its result comes from known inputs only. Every `CHECK`
  ticks each device sends a hash of the frame; a mismatch is reported as the games parting.
- **The protocol** (`live/versus.ts`). Everything between stretches is a stop: the ready check, a
  coin toss, the calls before a snap, a flag's choice, a timeout or the half, a substitution. A
  stop waits for each person it needs; both devices apply the same parts in the same order. A
  call the other side mustn't see goes out sealed (a hash of the part and a secret) and is
  revealed once both have decided; a part with nothing to hide goes out open, and an open timeout
  ends a sealed stop at once. Every stop has a time to decide; past it the person's staff decides.
- **Away and leaving.** A device quiet for `DROP_MS` (3 seconds) is away and the game waits.
  Away `FILL_MS` (8 seconds) in a stretch, their player stands for the rest of it so play reaches
  its dead ball. Away `AWAY_MS` (a minute) at once or `AWAY_TOTAL_MS` (two minutes) in all, or
  leaving from the Game Menu, and their staff takes their school for the rest of the game, which
  finishes on the other device. Nobody loses by forfeit. A device that comes back or reloads says
  where it is; if anything was decided without it, the other sends the game so far at the next
  stop and it plays the record again to the same place.
- **Football** (`live/football-versus.ts`). Ready, then the toss (the visitors call it, the
  winner receives, kicks or defers and picks a goal), then each snap: both people on the field
  call at once, sealed, or call a timeout instead (the home school's timeout counts first). A
  defense that called blind on fourth down or a try picks its unit first (Defense or Special
  Teams); a defense whose call doesn't fit what the offense ran lines up its staff's call for it.
  The snap plays through rollback; a flag whose choice is a person's waits on them. The record
  is the game's own `GameRecord`.
- **Basketball** (`live/hoops-versus.ts`). Ready, then play runs on through every dead ball nobody
  stops for. A timeout, a media timeout, the half and overtime stop for both people, who make
  their calls and subs on the break's sheet and say when they're done; a person's sheet shows
  their own changes at once (`preview`) and they're applied for both, home first, when the stop
  ends. A person stops play at a dead ball for their own subs when a man fouled out, when they
  asked for the strip during play, or when their staff only suggests and has a suggestion. The
  record is the game's own `LiveRecord`.
- **The screens** (`components/dynasty/live/online-match.tsx`). The lobby is the versus screen:
  in a quick game each person picks their own school and readies up, seeing the other's pick as
  it changes, and the home device builds the game once both are ready with different schools; in
  a league game both schools are set and each person says Ready. The game is the sport's own live
  screen, with a plate while the other person decides (`WaitOn`), a plate while they are away,
  and the Game Menu (no pause online, only timeouts) with Leave Game. Replays and highlights are
  off online.
- **Into the season.** When the game ends each device queues the game's record as
  `footballVersus` or `hoopsVersus`. The turn applies these first (`liveGamesFirst`, only the
  first copy of a game counts) on the shared world the game was built from, and plays the record
  again with both people's parts, the staffs finishing anything unplayed. The first member in the
  game sends the other a notice; once both are in, the turn waits for the game (`live_games` in
  `leagues`, at most 25 minutes, see `readiness` in `lib/league-api.mjs`). A game the two never
  both play is played from both programs' plans when the week runs.
- **Quick game.** From the main menu, with Play, History and Leaderboards tabs. **Find a game**
  is rated (below). Private games: Play the computer (the person picks both schools on the versus
  screen and plays Play Live; the staff plays the other side) or Play a friend, which hosts a
  game (a code, link or invite to send) or joins one with a code. Private games are unrated;
  finished ones show in History from this device only. Every quick game is played in one fixed
  world (`quickWorld`), so the ratings a person picks from (`quickTeams`: overall, offense,
  defense) are the ones the school plays with.

Checked by `tests/live-versus.test.cjs` (both sports played to the same record on two devices
over a lossy network, a drop and a reload caught up, a person away too long taken over by their
staff) and `tests/live-football-real.test.cjs` (`a game between two league members is played
online between them and counts once`).

### Rated quick games

Matchmaking, ratings and history need the server; the game itself still plays on the two
devices like any quick game, and no universe is copied anywhere.

- **Matchmaking.** Find a game opens a socket to one `Matchmaker` Durable Object
  (`worker/matchmaker.ts`). It pairs searching players by rating (`pairUp` in
  `lib/quick-api.mjs`): each matches anyone within 100 points, plus 25 for every second waited,
  closest first. A pair gets a game code, a seat and a seat token each, and a `quick_games` row.
  An alarm checks every 2 seconds only while someone waits. Signed-in players with a username only.
- **Schools.** As in every online quick game, both people pick their own school at once in the
  lobby (above).
- **Results.** Each device reports the final score (`POST /api/quick/result`). Matching reports
  count; reports that disagree void the game. A person who leaves reports that, and the other
  device's score (their staff finished the game) counts alone. A lone score counts 10 minutes
  after it arrived; a match with no score after 3 hours is void. Ties void.
- **Rating.** Elo from 1000, K 48 for a player's first 10 games and 32 after. Streaks are signed
  (wins in a row, or losses below 0); the best win streak is kept.
- **Ranked and unranked.** Only the top `RANKED_SPOTS` (1,000) by rating hold a rank, and only
  after `PLACEMENT_GAMES` (10) rated games; everyone else is Unranked. Ties go to more wins.
- **History and leaderboard.** `GET /api/quick` is the player's card (rank or placement games
  left) and last 50 rated games; `GET /api/quick/leaders` is the ranked top players and the
  player's own row. The leaderboard is one table that sorts by any column.
- **Reset.** `POST /api/quick/reset` starts the player's record over: rating back to 1000, no
  wins, losses, streaks or rank, and earlier rated games leave their history (`reset_at`).
  Opponents keep their results, and the player plays their placement games again. Refused while
  one of their rated games is still open.

### Friends

Signed-in players pick a unique username (`lib/friends-api.mjs`, tables `profiles`, `friends`,
`game_invites`). Friends find each other by username or from shared leagues, see who has been
around in the last five minutes, and invite each other to a quick game or a league. An invite
wakes the friend's devices like a league notice and shows as a banner in the game for 15 minutes.
The game asks for the friends list once a minute while it is open; nothing stays connected.

## Tracks

Each track is its own thread, per sport unless noted. Order matters only where noted.

1. **Engine core** (first, shared). The tick loop, movement with acceleration and top speed
   from ratings, collisions and the ball in flight, on the shared core; then each sport's
   contact (tackles, shots and blocks) decided by ratings. Box players on the existing field and
   court. Proves the contract before the other tracks lean on it.
2. **Playbook** (any time). Football plays and basketball sets and defenses in the contract's
   shape. Each ratings sim switches to the summaries from it.
3. **Player AI** (after 1 and 2). Runs assignments for every player a person isn't
   controlling: football blocking, routes, coverage, pursuit and progressions; basketball
   spacing, screens, help, rotations, closeouts and rebounding.
4. **Controls and camera** (after 1, shared). Keyboard, gamepad and touch onto `Input`,
   player switching, passing to icons, each sport's play camera.
5. **Players and animation** (any time). Each sport's own rigged athlete and clip library,
   uniforms and numbers from the team colors, built to the model and animation contract above and
   passing its clip check. Swaps in for the box players through the scene interface.
6. **Tuned to real life** (after 3). Thousands of games on each engine, compared with real
   college box scores (pace, shooting, fouls, turnovers, minutes), and both engines, the live
   one and the ratings sim, tuned until each matches real games. Neither is tuned to the other.
7. **Online head to head** (after 1 and 4, shared). Built: see Online head to head above.
- **Late heave.** engine `endPoints`: null (the trip played for its points) when `winChance(margin + 3, left) − winChance(margin, now)` is under `NO_SWING` (0.01).
- **Free-throw walk in the lane.** hoops-ai `lane`: a man with a lane space in the lane (`me.x < FT_LINE`) walks to `{x: l.x, z: me.z}` while farther off his space along it than half the gap to the next space (`between`), then out to `side`.
- **Pass read, game 100.** The read flies the throw all the way to the catcher's hands (`meetOf`'s spot, where it is thrown and caught; `shares` end at 1), as play weighs a man's lane spots up to the flight's end. A man going up or bending for a pass steers under it on the tick of his call too (hoops-ai `underPass`, called from `jumpLane` and `defend`): with no legs asked of him on a tick a man doesn't move on it. The rebound read's legs in a move his legs carry him in are the play's steering onto his reach spot inside the lines (`runToStop`). The book keeps each man's call on the ball's true way beside the one his eye made (`laidSure`); the lane check counts a call his eye's miss alone made different as inside the read's error, and lists apart (`over`) a man the read calls on a beat after the pass was over in play.
