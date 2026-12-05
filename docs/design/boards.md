# Boards

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching league rules, a school tree, rivalries, headlines or dynasty setup. The same rules apply here: no names, no dates, and each rule names
the test that fails when it is broken.

- **League rules** are one `RulesBoard` wherever they show: setup, the rules settings and the
  committee. One row per rule, football beside basketball, a rule for both sports across both
  columns, and a sport the dynasty doesn't play greyed out in place.
- **Every school tree** (football, a basketball-only department, the conference) is the one
  `TreeBoard`: one row per branch with its mark and progress, then its tiers left to right.
  Options are cards bought outright; a tier's price turns red when funds fall short, and a locked
  option says what opens it. The money it is bought with sits above it as a `Readout`.
- **A venue** (the Football Stadium, the Basketball Arena) is the one `VenueBoard` in both
  sports: a `Section` named for the venue with a `CampusPicture` of the school's campus and the
  venue's facts as a `Readout`, then every piece it can build next as one dense table in
  `ListDetail`. A piece it can never build doesn't show. The picture shows the stands filled to
  the venue's real crowd, worn zones faded, and work under way. Each part of the venue in view
  carries a marker on the picture: tapping it shows only that part's builds,
  and tapping it again shows them all. Built levels (the board, the concourse, the
  lounge) read as `Pips`, as every built level does across the game (facility projects, the
  basketball program, approve cards, an opening's hero), never as "x of y" text. The picked piece's panel opens
  with a picture aimed at the part the piece goes on, as it will stand once the piece opens,
  then its facts, then how to pay.
  A campus is only ever drawn by `CampusPicture`: a still picture, with a spinner and a few words
  in its place until it lands.
  Checked by: `every venue is the one VenueBoard, drawn from the campus in 3D`.
- **Rivalries.** A rivalry is a row (rival, `HeatStatus`, a record per sport) with a Rivalry Card
  button that opens its `RivalryCard` in a `Sheet`: per sport the record, streak, longest streak
  and last games, the trophy last, and the player's buttons in the sheet's actions. Both sports
  share it (`RivalryList` in `heritage.tsx`).
- **Headlines** are a news wall, never a plain list of text. `HubNews` draws the top story large
  on the colors of the school it is about, and every other headline as a tile led by that
  school's logo plate. A headline about no one school wears the paper's mark on the home school's
  colors. The same wall serves football, basketball and the league office.
  Checked by: `headlines are a news wall led by school logo plates, never a plain list`.
- **Setup** (athletic director and commissioner alike) runs in three steps: Universe (universe,
  sports, then the alignment and its settings), School or Conference (the picker beside the quick
  view), and Review, which opens with the dynasty name. The dynasty name is never the last thing
  on a page. Standard and My Universes are equal choices (My Universes greyed out when none are
  saved), with View Universe beside Import. A universe view is `UniverseEditor` with `readOnly`
  (in a sheet: `bare`), and never has info-only tabs.

- **A status** is a `StatusFlag`. **How hot** something is (a rivalry, or one forming) is a
  `HeatStatus`: the status in words in its heat color (red hot, heated, cooling in cold blue,
  could fade, building), with an icon on the states that need a look.
