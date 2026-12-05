# Live play

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching the live game's screen (`live/live-football.tsx`), its HUD
(`live/live-hud.tsx`), the phone pad (`live/touch-pad.tsx`) or `live/live.css`. The same rules
apply here: no names, no dates, and each rule names the test that fails when it is broken.

A game played live is a console game, not a screen of the app: the field fills the screen and
everything over it is drawn for a dark field, in both themes.

- **The field fills the screen.** The live stage covers the whole window at `--layer-overlay`,
  under the sheets it opens (pause, adjust). It is the one layer besides the shell's and
  the moments' that is fixed to the screen.
  Checked by: `dialogs come from overlay.tsx`.
- **Nothing on the field during a play but what the play needs.** The ring under the person's
  player, receiver icons when a throw is on, edge markers, the play clock before the snap, the
  kick gauge on a kick and the score bug. No hint lines, no button prompts.
- **The HUD reads over grass and sky.** White display type on shaded plates
  (`--text-on-color` over `--shade`), the person's school color for what is theirs, `--negative`
  for a threat or a late clock, `--trophy` for gold. Never a theme surface on the field itself.
  Checked by: `game stylesheets take every color from tokens.css`.
- **The kick gauge is the one meter.** A kick is played against it, so it is drawn: an arc that
  fills with the kick's power, a mark at the power this kick needs, and a band the needle swings
  across (gold in the middle, white either side, red past them). Its classes say gauge, never
  meter or track, and no other screen draws one.
  Checked by: `the game has no sliders and draws no data as bars`.
- **Touch targets are 44pt.** Each receiver icon is a 44pt button on a phone, and the pad's
  buttons are at least that. They are registered controls, so they size themselves in
  `live.css`.
  Checked by: `only controls.css sizes action buttons`.
- **Choices are system cards.** The call sheets, the coin toss, halftime and the final sit on a
  `--surface` card with a `--border` edge, and use the system's buttons, fields and tables. A
  table of team stats keeps the broadcast's order.
  Checked by: `cards and rows use the system surfaces and lines` and `every data table sorts by its columns`.
- **The broadcast's pieces are graphics, not facts.** A player card and the drive summary are
  school-colored plates that slide in over the shot; their lines are label-over-value pieces of
  the plate, not a Readout. A shot title (the matchup, a quarter ending, a moment) sits low and
  centered in the display face.
- **The call sheet opens on Suggested.** It shows up to three calls for the down. Level-2
  `Tabs` also reach Play Type, Formation, Recent and Favorites. A category opens one deck of
  diagram cards, with a Back control to return to its categories. Recent lists the game's
  actual calls. The star saves a play on the device without calling it. Diagrams emphasize the
  first read or run lane, with quieter blocking assignments.
  Checked by: `the call sheet opens on Suggested and shows one set of plays at a time`.
- **A flag is a choice card.** When the person's side decides on a foul, the hold keeps playing
  under a system card titled with the foul and the school, with a button for each choice that
  says what it leads to (the down and distance and the spot, a score, or the other team's ball):
  Accept and Decline, with Accept split in two (with the runoff and without, each with the clock
  it leaves) when a runoff is theirs, or just the runoff's two on a foul that is enforced. The
  better one has the focus; presses in the first moment don't count, and no skip passes it.
- **Every flag gets its call.** After any flagged snap a plate in the flagged school's colors
  names the foul and the player's number, and says whether it was enforced, accepted or declined
  and what came of it.
- **Dead balls look like television.** Holds, moments, replays and the huddle shot ease into
  shallow depth of field on the ball or the player the shot is on; the all-22 and free replay
  angles stay sharp. The moment plays the second after the play in slow motion with motion blur,
  then holds. A live play is sharp everywhere.
- **A drag leads the throw on a phone.** Pressing a receiver's icon and dragging off it leads him
  that way, up to a full lead a thumb's reach from the icon, with a mark where the lead points;
  the throw goes on the release, a touch pass if it was held. A wobble under a quarter of that
  reach is still a tap, and once dragged it stays a drag.
- **Every screen works from the pad.** Off the field (the call sheets, the toss, halftime, a
  sheet) the D-pad moves focus through the buttons in order, A presses, B backs out, and any
  button skips a presentation shot. On a phone a pause button sits in the corner whenever the
  pad isn't up.
- **A phone plays live in landscape.** The live stage asks the player to turn an upright phone.
  It attempts a landscape lock on launch where the browser supports it. Solo play waits for
  landscape. Online play continues with neutral inputs from the upright phone.
- **Motion respects the setting.** With reduced motion the gauge's tremble, the edge markers'
  flash, the cards' slide, the whip blur and slow motion's motion blur are off.
- Both sports use the same pause sheet with Settings, Game and Stats, and the Resume footer.
  Stats opens the score by period, team comparison and sortable player stats. The player stats
  view can show either school or both.
- **Quick Play edits the lineup in one roster table** for the player's school before a CPU game.
  Each player has one row. Set the football depth slot or the basketball starting spot and
  minutes from that row.
- **Live substitutions compare the current and incoming player** above the lineup and bench
  tables. Select a slot and an eligible player to compare them. The active lineup stays in slot
  order and the bench can be sorted by overall rating, stamina or the other column headings. Selecting a reserve reveals
  Sub In beside Bench. The comparison shows player portraits and numeric overall ratings.
  An assignment follows its spot on the next matching scrimmage or two-point formation. The Game
  tab offers Timeout, Instant Replay and scheduled-game sims when available. Quit and sims keep
  their confirmations. Controls and Graphics use `PauseSettingsPanel` under Settings.
  The Controls page shares Keyboard, Gamepad and Touch tabs with basketball.
- **Timeouts use the same game console.** Football opens the next-snap situation, Lineup and
  Stats. Basketball opens Game Plan, Lineup, Matchups and Stats. The menu keeps the score and
  any live decision timer in view, with Resume in the footer.
- **Camera Options keeps the field in view.** Both sports use a compact corner sheet with a
  clear backdrop and live framing updates. Football lets the player preview the Offense,
  Defense and Kicking profiles against the field before resuming play.
  Checked by: `both sports share the pause sheet and show camera options over the game`.
- **A live final opens on the shared score graphic.** School colors, marks and scores carry the
  result. Box Score opens the shared team and player stats. Continue uses the game's existing
  finish action. Highlights is available in the review when the broadcast has a package.
  Both the final and Box Score work upright on a phone.
  Checked by: `both live finals share the result graphic and Box Score review`.
- **One way to play a game.** Wherever the school's own game is offered (Home's stage, the
  schedule's rows, a bowl or playoff card) `PlayButton` gives one solid button: Play Live. A game against another league member opens online
  from the same button. A stage row sizes to its buttons (`heroCols`).
- **Online, the other person is shown, never waited on blind.** While they decide, a plate names
  their school with their time left (`WaitOn`); while they're away, a plate says so with the time
  before their staff takes over. The pause menu is the Game Menu (Back to Game in the footer),
  with no sims, no replays and a danger Leave Game behind a danger `askConfirm`.
- **Waits on the live screen** use its spinner, named for the wait: Building the Stadium, Sim to
  Halftime, Sim to End, Final Whistle while the game goes into the season.

