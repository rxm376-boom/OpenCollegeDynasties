# Basketball live engine: handoff

Where the live basketball engine stood when the critique loop ended (loop 26 was the last). Read
`docs/GAME_RULES.md` (The live game) for how it is meant to behave and `docs/DESIGN_DECISIONS.md`
for why. Delete this note once its open items are done.

## Branch

- Branch: `claude/project-thread-ptlfef`, last commit: see `git log -1` on that branch (the commit
  that adds this note). Not merged to `main`, not deployed.
- The engine is `lib/dynasty/live/hoops-engine.ts` (physics, forecasts, rules), `hoops-ai.ts`
  (each man's and each staff's decisions), `hoops-ball.ts` (shot flight and make chance),
  `hoops-controls.ts` (a person's inputs and meters), `hoops-game.ts` (the game around the
  engine). `body.ts` and `run.ts` are shared with football: keep `engage`, `engagement`, `Member`,
  `Engagement` and `leverageOf`, and don't change `steer` in `run.ts`.

## Failing tests

Run with `pnpm test tests/live-hoops-ai.test.cjs tests/live-hoops-controls.test.cjs`.

`tests/live-hoops-controls.test.cjs` passes. `pnpm check` passes except for
`tests/live-hoops-seasons.test.cjs`, which ran past the quick file limit: replaying a league
member's game plays the rest of it out live, every tick, twice, so it is a whole-live-game file
like the others in the slow list and is now in `SLOW` in `scripts/test.mjs`. It has not been run
to the end under the slow limit yet.

 In `tests/live-hoops-ai.test.cjs` five fail:

- **2, "the five run the called set, and the defense plays the coverage it called"**: `man-over:
  played over in 0 of 4`. The man-over coverage is now each defender's own forecast of the screen
  (`screens` / `play` in `hoops-ai.ts`, `sc.playedBy`), and in these four screens none of them
  forecasts going over as the better play. Failing since loop 25. Cause not found: either the
  over/under forecast undervalues over, or the test's screens are ones a defender should go under.
- **3, "a zone holds its shape while the ball is on the perimeter"**: `some zone possessions`. The
  staff never comes out in a zone in the test's games. The staff defense is read from the floor
  (`staffDefense`: its own defense against one other, read a look a tick over the dead balls), and the zone never reads
  better. Failing since loop 25. Likely the same root as the first open finding below: set looks
  read pessimistically, so the defenses barely separate.
- **5, "chained stretches with nobody at the controls..."**: `the staff calls more than one set
  (four-out,five-out)`. The staff picked only `four-out` (then `weighSet`; sets are now read once a game, `callSet`). Failing since loop 25.
  Likely the same root: the set values barely separate.
- **10, "a staff calls time after a make..."**: down two with 90 seconds left, no timeout. Every
  set look of the team with the ball comes out below handing the ball back (each man's `setLook`
  between -0.41 and -0.10 in the test's floor), so its win chance hardly moves with the seconds a
  timeout saves. Same root as the first open finding.
- **12, "a shot in the air at the horn plays out and counts..."**: the horn sounds in 11 of 20
  (the test wants 17). Of the nine that end early, five are makes in the last 2 to 4.5 seconds
  (the clock stops on a make in the last minute), two are turnovers, one a whistle, one a
  shooting foul. Whether shots go up and in too fast off a late sideline inbound is not
  diagnosed.

## Open audit findings

Agreed, not yet fixed:

- **Set looks are too pessimistic.** A team's next-trip pool (`tripPool` → `setLook`) is read off
  the set's own floor, where every look is guarded at arm's length and no drive comes into the
  pool. In one sample the team without the ball valued its next trip at 0.38 points against 1.25
  for the team with it; in AI test 10's floor every set look of the team with the ball comes out
  below handing the ball back. Win chance, timeouts, the staff's set and defense choices and late
  choices all read these pools, so they barely separate. Root: a set look should include the drives and the catch-and-go the set
  actually produces, not only the catch-and-shoot at each spot.
- **A loose ball rolls slowly with few men chasing it.** Seen in the controls seed `sh` after a
  deflected inbound. Not diagnosed.

Disputed (not done, with the reason):

- **A per-tick forecast budget** (audit 26, finding 3): now built by structure, never by how busy
  the tick is. See `docs/LIVE_GAME.md`, Basketball forecast budget.
- **The call sheet's sets come from the program's style** (`callSheet` in `hoops-plays.ts`,
  audit 26 finding 8). Which sets a program carries in its book is the program's identity, not a
  decision on the floor. Which of them gets run, and which defense, is read from the floor
  (`callSet`, `staffDefense`).

## Frame cost

Measured on 2,500 ticks of a full-speed game after loop 26: mean 5.3 ms, median 4.3 ms, p99
22.7 ms, worst 43 ms, 88 ticks over the 16.7 ms frame. Before loop 26: p99 55 ms, worst 308 ms.

Where the slow ticks go:

- **The start of a possession and its first ticks.** The off-ball defenders' threat read
  (`offSpot` → `passValue`: every pass way from `planWays`, each with a full `catchShot` foresee),
  and the team's set choice (then `weighSet` → `setValue`; now read once a game, `setRead`).
- **Each man's next-trip read** (`readTrip` → `tripLook`), about 3 to 4 ms on a slow tick.
- **The cost of one pass forecast** (`passValue`): several ways, each a full catch-and-shoot.
  Cutting this per forecast is the biggest single lever left.
