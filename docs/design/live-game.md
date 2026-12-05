# The live game

A game a person plays fills the screen with the court. Nothing over the court decides anything;
it all reads engine frames. Pieces: `live/hoops-match.tsx` (the stage over the app),
`live/hoops-hud.tsx`, `live/hoops-sheets.tsx`, `live/touch-controls.tsx`, styled in
`styles/live-game.css`.

## Getting to the game

- The next game on Home offers Play Live as its primary action; Sim Game stays beside it as a
  secondary action. A tournament round's
  moment offers the same.
- The game opens on its own stage over the whole app (`.court-stage`, the overlay layer), and
  while the arena loads, or the final is kept, it shows one wait line on the inverse plate with
  the spinner ("Heading to the Arena", "Saving the Final"). A final that doesn't save asks with
  `askConfirm` (Try Again).
- Quick Play keeps its matchup loading screen up until the court models are prepared and the first
  frame is drawn. Online Quick Play signals readiness after the court models are prepared.

## Over the court

- Everything drawn over the picture sits on an inverse plate (`--surface-inverse`, text in
  `--text-on-inverse`) so it reads on any arena, light or dark theme.
- **The scorebug** is a single horizontal strip with color accents for the teams. It shows each
  school's abbreviation, score and timeouts, then the half and clock. The shot clock shows only
  while it is shorter than the game clock. Bonus and the possession arrow sit beside their team.
- **Live play feedback.** A made basket or free throw stamps its points in gold beside the rim
  in view, with a larger stamp for three and a sweep across the scoring school's total. A foul
  rides in below the scorebug with the call and the confirmed restart. It shares the scorebug's
  baseline height. An and-one uses that same spot in gold alongside the basket's points. Credited
  blocks and steals get violet badges at the play. All four leave controls available and respect
  reduced motion. Checked by: `basketball feedback reads confirmed events and awards`.
- **The shot meter** is the one meter in the game. It stands over the shooter, fills as he
  rises, marks the window to let go in (wider for a better, more open shooter) and its best part,
  then names the release (Perfect, Good, Early, Late, Very Early, Very Late). The timing window
  stays visible under the release cursor, and the meter and release label stay inside the court
  viewport. It times a person's release and never shows data. It fills by transform, not width.
- **The controls guide** uses the scorebug's dark backing in the upper right during play. It uses the active
  keyboard or gamepad bindings and switches between offense and defense. The On-Screen Controls
  switch in Controls is on by default and remembers the device's choice. Touch play uses its
  existing labeled controls.
- **The inbound count** is five pips by the inbounder.
- **Player markers** show a teammate's pass button while icon pass is held. A teammate off the
  picture keeps a marker at its edge, a touch target in from it.
- **A call menu** lists its options with the button, key or tap that picks each.
- **A crew caption** is one line under a crew shot: a starter's name, the call, the break.

## Sheets and moments

- The timeout console shares Pause's scoreboard, spacing and pinned Resume button. Its sections
  are Game Plan, Lineup, Matchups and Stats. The plan previews the set and the defense and
  assigns a go-to player from the five on the court.
- The subs sheet uses the same lineup board as the timeout and pause menus. A fouled-out man has
  to be replaced before Resume.
- Camera Options opens a compact corner sheet over the court without a dimmed or blurred
  backdrop. Zoom and height are `Stepper`s that read as `Pips` in `Field`s. Settings update
  the camera with the game still paused in solo play. Low Sideline follows the play from
  below Broadcast, with the ball and the controlled player in frame.
- The pause menu's footer is Quit Game (danger) and Resume (primary). Quit Game and online
  Leave Game open a confirmation inside the same pause sheet. Its Game section
  holds Sim to Halftime (first half only) and Sim to End, each behind a danger `Confirm`; its
  Settings section uses the same coaching and presentation panels as football. The Stats tab
  includes half-by-half scoring, team totals and sortable player stats.
  The shared substitution board shows the five on court beside the bench, with numeric overall ratings,
  fouls, stamina pips and queued changes. A change checks in at the next eligible stoppage.
  Before a CPU game, Quick Play puts minute controls on the same rows used to set the lineup.
  Staff Subs remains a separate toggle alongside Idle Help. Camera opens
  Camera Options. Controls and Graphics use `PauseSettingsPanel` inside the pause sheet. Controls use
  the shared Keyboard, Gamepad and Touch tabs.
- Graphics Quality, Frame Rate Limit, and Show FPS are under Graphics. Quality and frame limit
  are saved per sport. Show FPS is a shared device preference.
- While the staffs sim, the court holds still under one plate with the spinner ("Simming to
  Halftime", "Simming to the Final").
- Halftime and overtime are `GraphicStage` moments with Continue. The final uses
  `LivePostgame`, the shared result graphic with a Box Score review for both sports.
- Online there is no pause, only timeouts. The Game Menu has Camera, Controls, Graphics, Stats and a
  danger Leave Game. A plate names the other school while it decides (with its time left) and
  while it's away.
- A gamepad works every sheet and moment: the D-pad moves focus, south presses, east or Menu
  backs out, and south on a moment with nothing in focus is Continue.

## Touch

- The left stick floats to the thumb. The right thumb gets Shoot, Pick, Pass, Lob, Protect and
  a Moves stick on offense, or Block, Double, Steal, Switch and Defend on defense. Swipes on
  Moves select dribble moves. Every button is at least `--target`.
- Live play uses landscape. A phone held upright shows the rotate prompt. A solo game waits in
  place, and an online game keeps its shared clock with neutral inputs from the upright phone.
- Pause and Calls are at the top left. Timeout is at the top right.
