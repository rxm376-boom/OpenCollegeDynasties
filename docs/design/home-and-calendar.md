# Home and Calendar

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching Home's stage or the Calendar. The same rules apply here: no names, no dates, and each rule names
the test that fails when it is broken.

- Dynasty Home and Commissioner Office share one This week panel. Put the school's decisions
  or the conference agenda beside the advance controls on desktop and above them on phones.
  In a two-sport save, both sports' tasks stay visible when switching sports. Online leagues
  keep their shared ready-up control.
  Checked by: `Home combines weekly tasks and advancing in every sport and role` and
  `basketball-only Home lists basketball and school-wide decisions`.
- Home's stage shows the school's game the same way in both sports: `MatchupHero`
  (`home-hub.tsx`), both logos with their `PollBadge` ranks, VS or AT, then the final score once
  played, on the opponent's colors. This week's game carries its own buttons, Play Live
  (`PlayButton`) then the sim, and its recap follows.
- The stage's label names the day of the game the stage shows, in both sports, so a game weeks
  ahead never reads as this week's. Without a game the label names the week.
  Checked by: `the Home stage names the day of the game it shows, in both sports`.
- The Calendar always shows every sport, has no sport filter of its own, and shows the sport
  switch greyed out.
- A game of the player's own team on the Calendar is a matchup tile in the opponent's colors:
  their logo on a light disc, vs or at, their poll rank going in, the kind of game (Rivalry,
  Conference, an event's name), and a W or L with the score once played. Text on it is the
  school's readable ink, and the tile deepens away from that ink so it only gains contrast.
- Calendar text never runs off: titles and school names wrap whole words, and a deadline is the
  alarm mark in `--warning`, not a word. A neutral-site game names its event on the tile.
- The Calendar opens on today's month, where the next deadline waits; it never reopens on a month
  the player turned to earlier. Today goes back to it.
  Checked by: `the Calendar opens on today’s month`.
- Any later square picks
  its day for Sim to Day; the sim bar then walks the days one at a time, today's square moving
  across the grid and each result popping onto its tile, with Stop on the right.
