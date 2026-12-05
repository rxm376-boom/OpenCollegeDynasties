# Schools and sports

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching anything that names, picks or rates a school or a sport. The same rules apply here: no names, no dates, and each rule names
the test that fails when it is broken.

- **A school always shows its logo first**: `SchoolLogo`, `SchoolName` for the logo with the
  name, or `SchoolList` for several, laid out as a wrapping list of logos and names with no
  commas. It is the only school logo; basketball-only schools get the game's badge on their
  colors.
- **A sport shows its mark** wherever more than one sport can show: `SportIcon`, or `SportName`
  for the mark with its name. Both use the shared full-color equipment artwork. A conference
  row carries no sport icon: a conference covers every sport.
- **A letter grade** is always the `Grade` badge (`rating rating-x`), colored from the
  `--grade-*` tokens. Never build a local copy. Every badge is the same width whatever its
  letter; a place may change its font size or padding, never its width.
  Checked by: `grade badges are the shared Grade`.
  Checked by: `every grade badge is the same size whatever its letter`.
- **Code badges** (a position, W or L: a list's `tag`, a recap's game dots, a table's result
  mark) are one width the same way. Only a word badge (`tag word`: Upset, New) fits its word.
  Checked by: `every position and result badge is the same size`.
- **A column per sport** is headed by `SportHead`: the sport's mark with its name under it, never
  a mark alone. With one sport a list shows a single grade.

## Picking a school

There is one school picker. Every school choice goes through `school-picker.tsx`.
Checked by: `every school choice uses the one school picker`.

- `SchoolPicker`: a scrollable grid of charcoal school tiles with search, a conference filter,
  and the school's logo, name and available grades or ratings on each tile. Sport grades use
  text labels in the picker. Use it in setup, in a `Sheet` for leagues and quick games, and in
  any school selection flow. Place Create School in the School section heading's action area.
- `SchoolField`: a school choice inside a form or filter bar. It looks like a field and opens
  `SchoolPicker` in a sheet. Never a `<select>` of schools.
- `SchoolRows`: a read-only list of schools (such as a conference's members) with grade columns.
- `SchoolHero`: the quick view of the picked school, as a neutral card (no school fill: the logo
  carries the school's colors). Logo, name, conference, a rating card per sport played, the
  budget, optional previous and next arrows and its buttons (`actions`: School Card, Edit
  School). Use it wherever a player's school is shown as their pick: setup, the league lobby, the
  versus screen. A picked conference uses it too, with its mark and its members' average
  ratings. Stadium, arena and rivals are not in the quick view.
- `SchoolCard`: the full school card in a sheet, opened by School Card in setup and by any school
  in a universe view. Its hero is the quick view; under it level-2 tabs: Program (Campus and
  Ratings, as two columns of ruled lines with the figure at each line's end, each program rating
  with its grade chip and number) and a Roster tab per sport (`RosterTable`, best players first).
  A school's roster lives only here.
- A player only ever picks their own school.

## Team strength

`sport-grade.tsx` shows a program's strength per sport.

- `SportRatingCards` on a hero: one charcoal card per sport, with the sport name and grade badge.
  Show the sport icons when the hero has more than one sport. Three `RatingDial`s show overall,
  offense and defense with white numbers and neutral rings. The national rank is secondary text
  in the footer. Side-by-side cards share the same rows, and each sport's full name fits.
- `SportGradeChip` for a compact row: mark plus badge.
- Team rating dials share white numbers and neutral rings. Get a school's cards from
  `openingStanding` so every screen shows the same numbers.

In Quick Play, the matchup uses a compact charcoal strip for OVR, OFF and DEF. All Schools
opens the shared picker over the sport’s venue. Its charcoal school cards show the logo, name
and conference above the three team rating dials. Search and conference stay in reach as the
cards scroll. A pick returns directly to the matchup.
