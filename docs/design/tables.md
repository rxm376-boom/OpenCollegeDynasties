# Tables

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching any table, list or filter bar. The same rules apply here: no names, no dates, and each rule names
the test that fails when it is broken.

- **Every table is the dense table**: `<div className="table-wrap dense-table">`. That covers
  lists to compare (recruits, coaches, projects, schools) and every other table (box scores,
  ledgers, ballots). Numbers sit in `num` cells and headers so they line up on the right; a gain
  is `up`, a loss `down`.
  Checked by: `every table is the dense table, and money in it lines up on the right`.
- **One game look** from `dense-tables.css`: a charcoal scoreboard header plate (`--brand-ink`
  in both themes, display face) with the school's color along its bottom edge, every row in the
  display face and lit from its top edge, grade badges as slanted chips, alternating rows, every column ruled off from the next by a thin
  vertical line, and the hovered or picked row lit in the school's color with a marker at its
  start. No other stylesheet repaints a table header.
  Checked by: `every table wears the one game look, and Team is your own team in both sports`.
- **On a phone** the table keeps the columns that answer its question and marks the rest
  `col-wide`, which drop. A long name may take a second line. Nothing runs past the table's
  edge: a cell's facts wrap between words inside it.
  Checked by: `facts in a table wrap inside their cell instead of running off the edge`.
- **Sorting.** Every table of stats, numbers or players sorts from its headings: `useSort(rows,
  keys)` gives the sorted rows and a `head(label, key, className)` for each sortable `th`
  (`SortHeader`). Rows keep their own order until a heading is clicked; numbers sort high to low
  first, text A to Z, ranks, picks and weeks (`asc`) low to high. Never a sort `<select>` beside a
  table. A table whose order is the point (a schedule, a ledger, a bracket, a ballot, a
  season-by-season log) carries a `{/* fixed order: why */}` comment right before it.
  Checked by: `every data table sorts by its columns`.
- **Cells.** A school, conference or game result in a cell is `SchoolCell`, `ConferenceCell` or
  `ResultCell` (logo first, one line), never a logo hand-placed in the cell. Pay is a
  `ContractCell`; recruiting stars are a `StarsCell`. A cell never runs a list together with
  commas; it uses `Facts`.
  Checked by: `dense tables draw schools, conferences and results with the shared cells`.
- **Row buttons** (approve, decline, re-sign) sit in the row's last cell, `td.row-actions`, and
  use `RowAction`: the full label on a wide screen, a one-character mark (✓, ✕, ✎) on a phone.
  A decision on a row is made right in the row, never in a side panel that repeats the row, and
  an action for the whole list (Approve All) sits in the section header. Row buttons never cover
  table data: nothing pins, floats or overlaps them onto other cells, and on a phone the table
  drops `col-wide` columns until the buttons fit beside the data without scrolling.
  Checked by: `a row’s buttons never cover table data: nothing pins or floats them over the row`.
  Checked by: `a row’s buttons never cover its data, and stay in view without scrolling`.
- **A row with more to say** is `pickable` and its detail opens in `ListDetail`: a panel beside
  the table on a wide screen, a sheet below 1101px. The panel opens with the row's name, its
  facts as a `Readout`, then its main button at the bottom right. Before anything is picked the
  panel shows what the table is about (a season's champion, for one).
  Checked by: `a table whose rows can be picked shows the picked row in ListDetail`.
- **Live lineup and box score boards** show the selected player above the rows, without
  opening another sheet. The lineup uses two tables to compare the current and incoming player.
- **Money breakdowns** are a table with its total: subtotals are `tr.subtotal` in the body, the
  final total is the `tfoot` row. Never a big lone number with a sentence under it. A ledger
  lists every entry with its date, amount and the balance after it; on a phone the date column
  folds away (`col-wide`) and each entry's words wrap (`td.ledger-line`), so the amount and
  balance always stay on screen.
  Checked by: `a treasury reconciles: its ledger runs from the opening balance, dated, to the balance now`.
- **Search and filters** belong only to recruiting lists (`RecruitFilters`, with `DensityToggle`
  to switch recruits between cards and the table). Every other list shows all of its rows,
  sorted by its headers. World's Schedule and Rosters share a school picker. National player and team
  statistics sort across the whole field before paging. Standings show one conference at a time. Nothing filters to power conferences. Editors and pickers keep their own find box.
  A venue's builds filter by the part tapped on its picture (`docs/design/boards.md`).
  Checked by: `only recruiting lists carry search and filters, and nothing filters to power teams`.
- On a phone, a filter bar of more than two fields folds into a Filters button beside the search
  (`mobile-only`) that opens the same fields in a sheet; the bar itself is `desktop-only`.
- **A player roster table** holds who the player is (Player, Pos, Class, Ht, Wt when the sport
  keeps weights, Ability, Potential, Home, Contract, Status) and nothing else: no stats, no notes
  under the name. Actions on a player (redshirt, edit) live in his sheet, not in the row.
- **A prospect list reads on one scale.** A high-school recruit shows his recruiting rating; a
  transfer, who has already played, shows his Ability grade, never a number on another scale
  beside the recruits'. Every prospect row, table cell and profile uses `ProspectRating`.
  Checked by: `every prospect shows his rating through ProspectRating`.
