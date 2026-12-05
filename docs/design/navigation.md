# Navigation

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching the main menu, the sidebar, Back, advancing, to-dos or inviting. The same rules apply here: no names, no dates, and each rule names
the test that fails when it is broken.

- **The main menu** has two illustrated mode tiles. Quick Play holds solo football, solo basketball
  and an online quick game. Dynasty holds Athletic Director, Commissioner and online leagues.
  The Settings gear sits at the upper right beside Sign In, and stays there when signed in.
  Settings holds My Universes, Friends, Appearance and Sound. The full-width menu pairs muted
  football and basketball photography with slanted charcoal-and-gold `MenuTile` covers. Each
  tile has a white border at rest and a gold border on hover, keyboard focus or press.
  On phones the menu uses a single column with consistent spacing. Taller menus scroll.
  Back has a safe-area inset and its own row above the title.
  Continue resumes the latest save. On desktop, selecting a main tile reveals its options on the
  same column grid below. Selecting it again collapses the options. Other main tiles stay available.
  Phones keep separate submenu scenes with the shared Back control. Settings tiles show live preference values,
  and Dynasty lists the player's saves below the role tiles. My Universes, Friends and Appearance
  open full-screen from Settings with their cover artwork, a shared Back control and a dark
  panel for their controls. Back returns focus to the originating Settings tile.
  Choosing a sport opens a full-screen matchup over its venue. Both sports use the same
  school picker, previous and next controls, rating strip and gold Play Live button.
- **Inside a dynasty** or a running league the left panel leads with Home and the other
  destinations. On a phone it is the tab bar, docked flush to the bottom and side edges.
- **Getting out.** The sidebar's Main Menu button (house icon; in the phone header on a phone)
  opens the dynasty menu, and the header logo (`game-brand`, linking to `/`) goes to the main
  menu from every screen. Those are the only two ways out: no screen carries a "Main menu",
  "Done" or "← Dynasty" link of its own.
- **Settings** live only in the main menu's Settings and in the dynasty menu, and behind World's
  one Settings button for a dynasty's own. No loose Sound or Settings buttons in the sidebar or
  header.
- **Back.** Every main-menu screen (setup, My Universes, Leagues, a league's lobby and universe
  view, Quick Game, Sign In) opens with `BackButton` (`ui.tsx`) as its first row at the left
  edge: a chevron and "Back" in condensed caps, one level up (setup steps back a step first),
  with the screen's `PageFrame` right under it. A screen opened from inside a tab (hiring a coach
  from Team's Staff) takes over the whole screen with its own Back and frame. Back never sits
  under a frame, tabs or a card, and no screen hand-builds one.
  Checked by: `every Back button sits in the same spot: the first row of its screen, above its PageFrame`.
  Checked by: `every Back button sits in the same spot: the left edge of the screen, on its first row`.
- Calendar follows Home or Office in both the sidebar and the phone tab bar. The weekly
  deadline and next-stop links can also open it.
  Checked by: `main-menu screens open with the one Back button; inside a dynasty the left panel leads with Home`.
- The header logo's two words, COLLEGE and DYNASTIES, are the same size, beside a shield plate
  exactly as tall as both lines.
- **A to-do opens the place the player can act.** Status is a mark, not a sentence: done is a
  check, due is an alert with a count, each on a tappable chip that goes there. No "Football:
  Nothing due" lines.
  Checked by: `a to-do never leads to a dead end: the TV renewal opens the real vote`.
- A link to the player's own things opens on them: a signing day's View Class opens Recruiting's
  Players on Your Class, in both sports.
  Checked by: `View Class opens your signed class, in both sports`.
- **Advancing.** Every advance bar (the season bar on Home and the Calendar's bar) shows
  `AdvanceChecklist` (`calendar.tsx`) once the regular season is over: each thing the stop holds
  with how many wait on the player.
  Checked by: `advancing shows a checklist, never a review-your-decisions line`.
- **Inviting.** Invite is one button. It opens a sheet with the code, Copy Invite Link and
  friends to invite. Picking a username happens inside that sheet.

- **The same tabs in the same places**: World has Schedule, Rosters and Stats in both sports. The school picker
  carries across Schedule and Rosters. Stats has Players and Teams. Standings, Rankings, Postseason
  and History follow; Team has Roster, Stats, Game Plan, then the sport's own pages. In a school dynasty,
  Team's Roster Plan groups Next Season, Retention and the sport's draft history. Home and
  calendar shortcuts open the relevant view directly. School’s Scheduling tab opens during the
  sport’s offseason to plan future nonconference opponents. Commissioners use Conference → Scheduling
  to choose a member school for the same task. Both use Incoming, Outgoing and Agreements.
  Their World view is labeled National. Recruiting has Players
  (All Players, Your Board, Your Offers, Your Class, Unsigned) and Team Rankings.
  Checked by: `football and basketball tables and tabs use the same words`.

Quick Play uses its sport’s venue while the schools or live game load. Once both schools are
known, their marks and names frame the matchup. The status stays still while a separate gold
stripe moves. Reduced motion keeps the stripe still.
