# Big moments and brackets

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching a full-screen moment, a graphic or a bracket. The same rules apply here: no names, no dates, and each rule names
the test that fails when it is broken.

Titles, recaps, signing days, votes and championships are designed full-screen moments in
`showcase.tsx` and `champion-banner.tsx`, never generic cards.

- **Every moment stands on the one stage.** `GraphicStage` (`graphic.tsx`) is the whole screen in
  the school's colors, and every moment is built on it: a week's recap, a signing day, a title, a
  vote, a bracket, the welcome. Never a dialog over the page, and never a stage built by hand.
  The stage is always drawn dark (it carries the dark palette itself), so its cards, lists and
  boards read the same in both themes. Its depth is layered: the color, lit behind the hero;
  slow stripes; a floor that darkens under the words and the rail; the school's mark, huge and
  faint, off the far edge; the lights.
  - A stage has a tone. Bad news (a loss, asks missed) plays quiet: darker, still, no lights. A
    national title plays gold. Everything else is lit. Falling paper is for trophies and titles
    only, falls behind the words, and is thicker for a national title.
  - Every stage has the same frame. The eyebrow is pinned to the top edge and the actions to the
    rail along the bottom edge, in the same place on every moment; only the middle changes.
  - The rail holds at most one other choice on the left and the one main button on the right.
    The main button is white in every state (it lifts on hover, it never greys) and reads
    Continue. Only a reveal names what it reveals. The other choice is dark glass with a light
    edge.
  Checked by: `every full-screen moment stands on GraphicStage, with one white main button that reads Continue`
  and `every stage has the same frame: the eyebrow at the top, the rail on the bottom edge`.
- **Every graphic has the same structure.** Graphics are built only from `graphic.tsx`, always in
  this order:
  1. `GraphicEyebrow`: what the graphic is and when ("2026 season in review", "Week 7 recap"),
     on one line.
  2. `GraphicTitle`: the headline, with at most one line under it. The event is the headline
     ("Conference Champions", the bowl's name, the award's name); school names come second.
     Every stage sets its headline at one size; only a national title is bigger.
  3. The hero: the school's mark on its disc, ringed in the stage's accent, with the trophy the
     moment wins standing against it; or the score card, the signing card or the bracket. A
     venue's opening stands the `CampusPicture` of the part that opened in the hero, and its main
     figure is what the piece added. The
     moment's main figure sits in it (`GraphicHeroStat`): a final score, a seed, a season's
     record, how many asks were met, an award winner's name. A matchup's hero is both schools'
     marks either side of "vs". A fact is told once: what the hero says, the headline and the
     chips don't repeat.
  4. `GraphicLine`: the other numbers as one line of figures, each value read with its words
     after it, divided by thin rules. Never a strip of label-over-value tiles, and never a
     separate row of stat cards next to a graphic. On a phone the figures stand as a column.
  5. `GraphicBadges`: trophies and honors as chips.
  6. `GraphicList`: titled lists of rows (results, the poll, the class, the asks). A list's
     title is a band across the top of its card.
  7. `GraphicActions`: the rail.

  A recap's score card is its title and hero at once, so it has no `GraphicTitle`; a round the
  school sat out has no card, so the round is its headline.
  Checked by: `every big-moment graphic is built from graphic.tsx, in one order`.
- **Type on a stage is the display face.** Every word on a stage is set in the display face:
  eyebrows, headlines, figures and their words, list rows, chips and buttons. Never the body face
  beside it. The body is drawn over the floor, the lights and the falling paper, so nothing ever
  crosses a word or a number.
  Checked by: `a stage is set in the display face, and its words stand over its lights and falling paper`.
- **A graphic fills the screen it is on.** On a desktop it is composed across the screen, never
  stacked in a middle column: the words stand left-aligned on the left and the hero stands large
  on the right, lit from behind. A recap turns it around: the score card is the hero on the
  left, the week's other games beside it. On big screens it scales up as one (`--moment-zoom`).
  On a phone it stacks, with the actions filling the rail; a hero that shares a phone with a
  list stands beside its figure so the list gets the height.
- **A moment fits the screen.** When it opens, its title, hero stat and buttons are all in view,
  and it never opens scrolled down to its button. A long list in it shows only the whole rows
  that fit and its card ends on a whole row: never a row cut off at the edge, never a scroller
  inside a graphic. `GraphicList` does this itself (`fit-rows.ts`); never hand-size a list. The
  full list lives on its own screen. Rows fade in where they stand; a row never slides.
  Checked by: `a moment fits the screen: title, hero and buttons in view, a list shows only whole rows`.
- **Every row of a list is one line.** A long name gives way with an ellipsis, and the last item
  (a school, a result) sits at the right edge. A game is always the one result row: its mark
  (Upset, W, L) in a column of its own so the schools line up, the winner or member with its
  poll rank on a plate (in a bracket game, its seed, in both sports), the score with the losing side dimmed, and the other school at the
  right edge. On a phone the other school is its mark and rank. Every row of a list keeps the
  same slots at the same widths, so marks, logos, ranks, names and scores stand in columns: a
  list with a mark on any row keeps the mark's room on every row, a school with no rank keeps
  the plate's room where others have one, and every row is the same height. Two schools yet to
  play (a first-round pairing) are the same row with "vs" for the score, and both keep their
  names at every size. A row with the player's school in it is edged in gold.
  A row's only note is where the game was played ("vs" or "at"). The event a game belongs to (a
  tournament, a round, a title game, a bowl) heads its own list, with the season's games under
  their usual title; it never sits in a row, where it would crowd the schools out.
  Checked by: `a graphic list row is one line at every size`,
  `a list of games keeps its columns: marks, names and scores line up on every row` and
  `a member result row reads both schools: its note never crowds the opponent out`, and the
  seeds by `a full season yields moments, a season review and a trophy case that keeps its hardware`
  and `a tournament game's recap numbers its schools by seed`.
- **A score card** stands both schools on the same lines: mark, name (two lines' room for a long
  one), then poll standing, so the two sides read level; the player's record stands under their
  standing. The score is between them with the losing side dimmed, and Win or Loss is stamped
  in the corner. Under it, a week of several games shows a W or L plate for each in one row; the plate in view is filled in its color.
- **A signing card** is two halves: the recruit (position plate, name, stars, where he is from)
  and his choice. The choice is face-down until its reveal, then takes the colors of the school
  he picked, with the reasons as one column of plates, all the same width. Face-down, the half
  is lit behind a large seal. Which decision this is ("3 of 40") rides in the eyebrow.
- **A graphic shows the moment and nothing else.** Every number answers the one question the
  graphic asks: no budget on a signing day, no season record on a retention banner, no stadium
  size on a welcome. It never links into a screen's tools; Continue takes the player on.
- **Never name the player's own school on their own rows.** In a class recap the player's
  signees carry no school; only a recruit who went elsewhere names where he went.
  Checked by: `a class recap names a school only for a recruit who went elsewhere`.
- **Every sport gets the same graphic.** A basketball game is the same score card as a football
  game, in the same recap when both sports play that week. The sport shows as its mark on the
  card, and the eyebrow names each sport's own week by its mark. Nothing in a graphic is
  football-only unless the moment is.
- **What's Changing** lists league rules and conference moves as `GraphicList`s. A rule row shows
  its sport, the rule and its new setting at the right; a conference row shows the school's or
  conference's mark, its name and the change at the right, on one line.
- **A conference moment** (a vote, a commissioner's signing-day summary) stands in the
  conference's colors with its mark as the hero. The signing-day summary's figure is how many
  member classes are in the top 25, and its list is every member by its class's national rank.
- **Selection Day** is the same parts as every other moment: the top seeds as four equal cards,
  then the bubble, the bids and the region's first-round games as `GraphicList`s of school rows
  and pairings. Never a panel style of its own. Each step's main button reads Reveal.

## Brackets

- Every postseason bracket is the one `BracketBoard`, drawn like a TV bracket: the football
  playoff, basketball's national tournament and every conference tournament. A column per round
  headed by its name in the accent color and its date from the calendar; each game a pair of team
  bars, each bar the seed on a dark plate, the school's logo on its disc and its name on the
  school's colors, and the score in its own box; lines carry each winner into its place in the
  next game. A seed with a bye enters in its first game, with no empty slot. A played game opens
  its box score. The bracket a trophy is played for ends with the champion's pennant in their
  colors over the sport's trophy; the pennant is grey until it's won. Basketball's tournament shows one
  part at a time (the Opening Round, each region, the National Semifinals) on level-3 tabs.
- On a page, a bracket only a little wider than its card (down to 80% of its size) is drawn
  whole, so the champion's pennant is never cut off at the edge; a far wider one keeps its size
  and scrolls, opening on the live round.
  Checked by: `every bracket is the one BracketBoard, drawn like a TV bracket, and simming one runs the calendar`.
- Simming a postseason is `SimToRound`: a `Select` of rounds and Sim, with the player's own Play
  Game after it.
- **The bracket full screen** (`bracket-stage.tsx`) is a big moment in the champion's (or the top
  seed's) colors, the board across the whole width under the eyebrow and title. Home's postseason
  card carries Full-Screen Bracket, and every bracket board opens it from its corner. It shows
  the whole field with no scrolling and nothing cut off, at every field size a league can choose:
  the board is scaled to fit the screen (`BracketBoard fit`), and a small field grows to fill it.
  On a phone the pennant stands under the bracket and each team is its seed, logo and score, like
  a phone scoreboard.
  Full screen, the columns widen until the bracket fills the board edge to edge, and names, round
  names, the pennant and the trophy are set bigger. A place nobody has won yet is the outline
  of a whole bar (seed, name, score) with no word in it, so the lines between rounds join bar to
  bar; a score box is an outline until there is a score. When a champion is crowned its bars are
  ringed in gold along its whole run; a school that lost steps back by its bar going dark, its
  mark left whole. The trophy stands in gold before it is won.
  Checked by: `every bracket is the one BracketBoard, drawn like a TV bracket, and simming one runs the calendar`.
